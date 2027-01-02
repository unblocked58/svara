(function (root) {
  'use strict';

  const DEFAULT_MAX = 15;
  const CAPACITY_OPTIONS = [10, 12, 15];
  const DEFAULT_PARTY_URL = 'https://svara-party-worker.grandhi-12103606.workers.dev';
  const PUBLIC_WEB_URL = 'https://unblocked58.github.io/svara/';

  if (!root.SVARA_PARTY_URL) {
    root.SVARA_PARTY_URL = DEFAULT_PARTY_URL;
  }

  const partyState = {
    active: false,
    isHost: false,
    code: '',
    hostSecret: '',
    clientId: '',
    count: 0,
    maxParticipants: DEFAULT_MAX,
    selectedCapacity: DEFAULT_MAX,
    allowGuestControl: true,
    tab: 'host',
    pendingJoinCode: '',
    lastPlayback: null,
    audioBlocked: false,
    rttMs: 0,
    connected: false,
    reconnecting: false,
    createInFlight: false,
    joinInFlight: false,
    error: ''
  };

  const RATE_LIMIT_MSG = 'Too many requests — try again in a few seconds';

  let activeSocket = null;
  let initialized = false;
  let suppressSyncBroadcast = false;
  let hostHeartbeatTimer = null;
  let pingTimer = null;
  let nudgeTimer = null;
  let reconnectTimer = null;
  let reconnectAttempts = 0;
  let clockOffsetMs = 0;
  let preloadEl = null;
  let lastPreloadUrl = '';

  function getPartyBaseUrl() {
    return String(root.SVARA_PARTY_URL || DEFAULT_PARTY_URL).replace(/\/+$/, '');
  }

  function getClientId() {
    if (partyState.clientId) return partyState.clientId;
    const bytes = new Uint8Array(8);
    if (root.crypto && typeof root.crypto.getRandomValues === 'function') {
      root.crypto.getRandomValues(bytes);
      partyState.clientId = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    } else {
      partyState.clientId = `c-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    }
    return partyState.clientId;
  }

  function clampCapacity(val) {
    const n = Number(val);
    if (!Number.isFinite(n)) return DEFAULT_MAX;
    return Math.max(10, Math.min(15, Math.floor(n)));
  }

  function formatCapacityLabel(count = partyState.count, max = partyState.maxParticipants) {
    return `${Math.max(0, Number(count) || 0)}/${clampCapacity(max)}`;
  }

  function sanitizeCode(raw) {
    return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  }

  function escHtml(str) {
    return String(str || '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }

  function parsePartyCodeFromLocation(loc = root.location) {
    if (!loc) return '';
    const hash = String(loc.hash || '');
    const hMatch = hash.match(/party=([A-Za-z0-9]{4,8})/i);
    if (hMatch) return sanitizeCode(hMatch[1]);
    const search = String(loc.search || '');
    const sMatch = search.match(/[?&]party=([A-Za-z0-9]{4,8})/i);
    if (sMatch) return sanitizeCode(sMatch[1]);
    return '';
  }

  function getInviteUrl(code = partyState.code) {
    const clean = sanitizeCode(code);
    if (!clean) return PUBLIC_WEB_URL;
    const loc = root.location;
    const isCapacitorOrLocal = !loc || loc.protocol === 'capacitor:' || loc.hostname === 'localhost' || loc.hostname === '127.0.0.1';
    const base = isCapacitorOrLocal ? PUBLIC_WEB_URL : `${loc.origin}${loc.pathname}`;
    return `${base}?party=${clean}#party=${clean}`;
  }

  function isAndroidMobileBrowser() {
    const ua = (root.navigator && root.navigator.userAgent) || '';
    const isNative = Boolean(root.Capacitor && typeof root.Capacitor.isNativePlatform === 'function' && root.Capacitor.isNativePlatform());
    return !isNative && /Android/i.test(ua);
  }

  function getAudioEl() {
    return root.audioEl || (root.document && root.document.querySelector('audio')) || null;
  }

  function preloadNextTrack(nextTrack) {
    if (!nextTrack || !nextTrack.previewUrl || nextTrack.previewUrl === lastPreloadUrl) return;
    if (typeof root.Audio !== 'function') return;
    try {
      lastPreloadUrl = nextTrack.previewUrl;
      if (!preloadEl) {
        preloadEl = new root.Audio();
        preloadEl.preload = 'auto';
      }
      preloadEl.src = nextTrack.previewUrl;
      preloadEl.load();
    } catch (_) {}
  }

  function getCompensatedPosition(pb) {
    const basePos = Number(pb && pb.positionSec) || 0;
    if (!pb || !pb.isPlaying || !pb.updatedAt) return basePos;
    const serverEstNow = Date.now() + clockOffsetMs;
    const elapsedSec = Math.max(0, Math.min(30, (serverEstNow - Number(pb.updatedAt)) / 1000));
    return basePos + elapsedSec;
  }

  function getCurrentPlayerPosition(track) {
    if (!track) return 0;
    if (track.isYouTube && typeof root.getYtPlayer === 'function') {
      const yt = root.getYtPlayer();
      if (yt && typeof yt.getCurrentTime === 'function') {
        try { return Number(yt.getCurrentTime()) || 0; } catch (_) {}
      }
    }
    if (typeof root.getNativePlaybackState === 'function') {
      const npState = root.getNativePlaybackState();
      if (npState && npState.trackId === track.id) {
        return Number(npState.currentTimeSec) || 0;
      }
    }
    const a = getAudioEl();
    return (a && Number(a.currentTime)) || 0;
  }

  function alignPlaybackPosition(pb, targetPos) {
    if (!pb || !Number.isFinite(targetPos) || targetPos < 0) return;
    if (pb.isYouTube && typeof root.getYtPlayer === 'function') {
      const yt = root.getYtPlayer();
      if (yt && typeof yt.getCurrentTime === 'function' && typeof yt.seekTo === 'function') {
        try {
          const cur = Number(yt.getCurrentTime()) || 0;
          if (Math.abs(targetPos - cur) > 2.0) yt.seekTo(targetPos, true);
        } catch (_) {}
      }
      return;
    }
    if (typeof root.getNativePlayback === 'function' && typeof root.getNativePlaybackState === 'function') {
      const np = root.getNativePlayback();
      const npState = root.getNativePlaybackState();
      if (np && typeof np.seekTo === 'function' && npState && npState.trackId === pb.trackId) {
        const cur = Number(npState.currentTimeSec) || 0;
        if (Math.abs(targetPos - cur) > 1.8) {
          np.seekTo({ positionSec: targetPos }).catch(() => {});
        }
        return;
      }
    }
    alignAudioDrift(getAudioEl(), targetPos, pb.isPlaying);
  }

  function alignAudioDrift(a, targetPos, isPlaying) {
    if (!a || !Number.isFinite(targetPos) || targetPos < 0) return;
    try {
      const cur = Number(a.currentTime) || 0;
      const diff = targetPos - cur;
      const absDiff = Math.abs(diff);
      if (nudgeTimer) {
        clearTimeout(nudgeTimer);
        nudgeTimer = null;
      }
      if (absDiff > 1.5) {
        a.playbackRate = 1;
        a.currentTime = targetPos;
      } else if (isPlaying && absDiff > 0.35) {
        a.playbackRate = diff > 0 ? 1.03 : 0.97;
        nudgeTimer = setTimeout(() => {
          try { a.playbackRate = 1; } catch (_) {}
          nudgeTimer = null;
        }, 2000);
      } else if (a.playbackRate !== 1) {
        a.playbackRate = 1;
      }
    } catch (_) {}
  }

  function renderBanner() {
    if (!root.document || !root.document.body) return;
    const statusPill = root.document.getElementById('beta-party-status-pill');
    if (statusPill) {
      statusPill.textContent = partyState.active ? `${partyState.code} • ${formatCapacityLabel()}` : 'BETA';
    }
    let banner = root.document.getElementById('svara-party-banner');
    if (!partyState.active) {
      if (banner) banner.remove();
      return;
    }
    if (!banner) {
      banner = root.document.createElement('div');
      banner.id = 'svara-party-banner';
      banner.className = 'party-banner';
      const main = root.document.getElementById('main-scroll') || root.document.body;
      main.insertBefore(banner, main.firstChild);
    }
    const modeTag = partyState.allowGuestControl ? 'Open DJ' : 'Host DJ';
    const connTag = partyState.connected ? 'Live' : (partyState.reconnecting ? 'Reconnecting…' : 'Connecting…');
    banner.innerHTML = `
      <div class="flex items-center gap-2 min-w-0">
        <button type="button" onclick="window.SvaraParty.openModal()" class="font-semibold text-[var(--accent)] hover:underline">Party ${escHtml(partyState.code)}</button>
        <span class="text-mut tabular-nums" data-party-capacity>${formatCapacityLabel()} • ${modeTag} • ${connTag}</span>
      </div>
      <div class="flex items-center gap-1.5 shrink-0">
        <button type="button" onclick="window.SvaraParty.copyCode()" class="px-2 py-1 rounded-lg subtle-bg text-xs font-medium text-sec hover:text-[var(--text-primary)]">Code</button>
        <button type="button" onclick="window.SvaraParty.copyInvite()" class="px-2 py-1 rounded-lg subtle-bg text-xs font-medium text-sec hover:text-[var(--text-primary)]">Link</button>
        <button type="button" onclick="window.SvaraParty.leaveRoom()" class="px-2 py-1 rounded-lg subtle-bg text-xs font-medium text-sec hover:text-[var(--warm)]">${partyState.isHost ? 'End' : 'Leave'}</button>
      </div>
    `;
  }

  function renderModal() {
    if (!root.document || !root.document.body) return;
    let backdrop = root.document.getElementById('svara-party-modal');
    if (!backdrop) {
      backdrop = root.document.createElement('div');
      backdrop.id = 'svara-party-modal';
      backdrop.className = 'party-modal-backdrop';
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) closeModal();
      });
      root.document.body.appendChild(backdrop);
    }

    if (partyState.active) {
      const inviteUrl = getInviteUrl();
      const pb = partyState.lastPlayback;
      const latencyLabel = partyState.rttMs > 0 ? ` • ${partyState.rttMs}ms RTT` : '';
      backdrop.innerHTML = `
        <div class="party-modal-card space-y-4" role="dialog" aria-label="Party Room">
          <div class="flex items-center justify-between">
            <div>
              <h3 class="text-base font-semibold">${partyState.isHost ? 'Hosting Party' : 'Party Room'}</h3>
              <p class="text-[11px] text-mut">${formatCapacityLabel()} listeners${latencyLabel}</p>
            </div>
            <button type="button" onclick="window.SvaraParty.closeModal()" class="p-1.5 rounded-lg subtle-bg text-sec text-xs">✕</button>
          </div>

          <div class="p-3.5 rounded-2xl subtle-bg border border-soft text-center space-y-2">
            <div class="text-[10px] font-semibold uppercase tracking-wider text-mut">Room Code</div>
            <div class="text-2xl font-bold tracking-[0.22em] text-[var(--accent)] select-all">${escHtml(partyState.code)}</div>
            <div class="flex items-center justify-center gap-2 pt-1">
              <button type="button" onclick="window.SvaraParty.copyCode()" class="px-3 py-1.5 rounded-xl surface border border-soft text-xs font-semibold hover:bg-[var(--bg-hover)]">Copy Code</button>
              <button type="button" onclick="window.SvaraParty.copyInvite()" class="px-3 py-1.5 rounded-xl accent-bg text-xs font-semibold">Copy Invite Link</button>
            </div>
            <div class="text-[10px] text-mut truncate pt-1">${escHtml(inviteUrl)}</div>
          </div>

          ${partyState.isHost ? `
            <label class="flex items-center justify-between gap-3 p-2.5 rounded-xl surface border border-soft cursor-pointer">
              <div class="min-w-0">
                <div class="text-xs font-semibold">Allow guests to control</div>
                <div class="text-[10px] text-mut">Any listener can play, pause, or switch songs</div>
              </div>
              <input type="checkbox" ${partyState.allowGuestControl ? 'checked' : ''} onchange="window.SvaraParty.setGuestControl(this.checked)" class="w-4 h-4 accent-[var(--accent)] shrink-0" />
            </label>
          ` : ''}

          <div class="p-3 rounded-xl surface border border-soft space-y-2">
            <div class="text-[10px] font-semibold uppercase tracking-wider text-mut">Now Syncing</div>
            ${pb && pb.title ? `
              <div class="flex items-center gap-2.5 min-w-0">
                ${pb.art ? `<img src="${escHtml(pb.art)}" alt="" class="w-10 h-10 rounded-lg object-cover shrink-0 bg-[var(--bg-subtle)]" />` : ''}
                <div class="min-w-0 flex-1">
                  <div class="text-xs font-semibold truncate">${escHtml(pb.title)}</div>
                  <div class="text-[11px] text-mut truncate">${escHtml(pb.artist || 'Unknown Artist')} • ${pb.isPlaying ? 'Playing' : 'Paused'}</div>
                </div>
              </div>
            ` : `<div class="text-xs text-mut">${partyState.isHost ? 'Play any song in Svara to sync it to friends.' : 'Waiting for a song to play…'}</div>`}
            ${!partyState.isHost && partyState.audioBlocked ? `
              <button type="button" onclick="window.SvaraParty.resumeGuestAudio()" class="w-full py-2 rounded-xl accent-bg text-xs font-semibold">Tap to Enable Synced Audio</button>
            ` : ''}
          </div>

          <div class="text-xs text-sec space-y-1 leading-relaxed">
            ${partyState.allowGuestControl
              ? `<p>Open DJ is <strong>ON</strong>: anyone in room <strong>${partyState.code}</strong> can play or pause songs for all listeners.</p>`
              : (partyState.isHost
                  ? `<p>1. Share the <strong>Room Code</strong> or <strong>Invite Link</strong> with up to ${partyState.maxParticipants} friends.</p><p>2. Play or pause any song — everyone hears it in sync.</p>`
                  : `<p>Connected to room <strong>${partyState.code}</strong>. Playback follows the host.</p>`)}
          </div>

          <div class="flex items-center gap-2">
            <button type="button" onclick="window.SvaraParty.closeModal()" class="flex-1 py-2 rounded-xl subtle-bg text-xs font-semibold text-sec">Minimize</button>
            <button type="button" onclick="window.SvaraParty.leaveRoom(); window.SvaraParty.closeModal();" class="flex-1 py-2 rounded-xl border border-soft text-xs font-semibold text-[var(--warm)]">${partyState.isHost ? 'End Party' : 'Leave Party'}</button>
          </div>
        </div>
      `;
      return;
    }

    const capButtons = CAPACITY_OPTIONS.map((cap) => {
      const active = partyState.selectedCapacity === cap;
      return `<button type="button" data-party-cap="${cap}" onclick="window.SvaraParty.setCapacity(${cap})" class="party-cap-btn ${active ? 'is-active' : ''}">${cap}</button>`;
    }).join('');

    backdrop.innerHTML = `
      <div class="party-modal-card space-y-4" role="dialog" aria-label="Party Mode">
        <div class="flex items-center justify-between">
          <div>
            <h3 class="text-base font-semibold">Party Mode <span class="ml-1 px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase accent-soft-bg">Beta</span></h3>
            <p class="text-[11px] text-mut">Listen together in real-time sync</p>
          </div>
          <button type="button" onclick="window.SvaraParty.closeModal()" class="p-1.5 rounded-lg subtle-bg text-sec text-xs">✕</button>
        </div>
        <div class="flex gap-2">
          <button type="button" onclick="window.SvaraParty.setTab('host')" class="flex-1 py-1.5 rounded-xl text-xs font-semibold ${partyState.tab === 'host' ? 'accent-bg' : 'subtle-bg text-sec'}">Host</button>
          <button type="button" onclick="window.SvaraParty.setTab('join')" class="flex-1 py-1.5 rounded-xl text-xs font-semibold ${partyState.tab === 'join' ? 'accent-bg' : 'subtle-bg text-sec'}">Join</button>
        </div>
        ${partyState.tab === 'host' ? `
          <div class="space-y-3">
            <div>
              <div class="text-xs font-medium text-sec mb-1.5">Max listeners (10–15)</div>
              <div class="flex items-center gap-2">${capButtons}</div>
            </div>
            <label class="flex items-center justify-between gap-3 p-2.5 rounded-xl subtle-bg border border-soft cursor-pointer">
              <div class="min-w-0">
                <div class="text-xs font-semibold">Allow guests to control</div>
                <div class="text-[10px] text-mut">Let friends change songs too</div>
              </div>
              <input type="checkbox" ${partyState.allowGuestControl ? 'checked' : ''} onchange="window.SvaraParty.setGuestControl(this.checked)" class="w-4 h-4 accent-[var(--accent)] shrink-0" />
            </label>
            <button type="button" onclick="window.SvaraParty.createRoom()" ${partyState.createInFlight ? 'disabled' : ''} class="w-full py-2.5 rounded-xl accent-bg text-xs font-semibold ${partyState.createInFlight ? 'opacity-60 cursor-not-allowed' : ''}">${partyState.createInFlight ? 'Starting…' : `Start Party (max ${partyState.selectedCapacity})`}</button>
          </div>
        ` : `
          <div class="space-y-3">
            ${(isAndroidMobileBrowser() && partyState.pendingJoinCode) ? `
              <a href="svara://party/${partyState.pendingJoinCode}" class="block w-full py-2.5 rounded-xl accent-soft-bg text-center text-xs font-semibold">Open in Svara App (${partyState.pendingJoinCode})</a>
            ` : ''}
            <p class="text-[11px] text-mut leading-relaxed">Enter a friend's 6-character room code (or open their <code class="px-1 rounded subtle-bg">#party=CODE</code> link).</p>
            <input id="party-join-code" type="text" maxlength="8" value="${partyState.pendingJoinCode || ''}" placeholder="Enter room code (e.g. FK6GBT)" class="w-full px-3 py-2 rounded-xl subtle-bg text-sm uppercase tracking-wider focus:outline-none focus:ring-2 focus:ring-[var(--accent)]" />
            <button type="button" onclick="window.SvaraParty.joinRoomFromInput()" ${partyState.joinInFlight ? 'disabled' : ''} class="w-full py-2.5 rounded-xl accent-bg text-xs font-semibold ${partyState.joinInFlight ? 'opacity-60 cursor-not-allowed' : ''}">${partyState.joinInFlight ? 'Joining…' : 'Join Party'}</button>
          </div>
        `}
        ${partyState.error ? `<div class="text-xs text-[var(--warm)]">${escHtml(partyState.error)}</div>` : ''}
      </div>
    `;
  }

  function openModal(opts = {}) {
    if (opts && opts.tab) {
      partyState.tab = opts.tab === 'join' ? 'join' : 'host';
    }
    if (opts && opts.code) {
      partyState.pendingJoinCode = sanitizeCode(opts.code);
    }
    partyState.error = '';
    renderModal();
    const el = root.document && root.document.getElementById('svara-party-modal');
    if (el) el.classList.add('is-open');
  }

  function closeModal() {
    const el = root.document && root.document.getElementById('svara-party-modal');
    if (el) el.classList.remove('is-open');
  }

  function setTab(tab) {
    partyState.tab = tab === 'join' ? 'join' : 'host';
    partyState.error = '';
    renderModal();
  }

  function setCapacity(cap) {
    partyState.selectedCapacity = clampCapacity(cap);
    renderModal();
  }

  function setGuestControl(enabled) {
    partyState.allowGuestControl = Boolean(enabled);
    if (partyState.active && partyState.isHost && activeSocket && activeSocket.readyState === 1) {
      try {
        activeSocket.send(JSON.stringify({
          type: 'SET_GUEST_CONTROL',
          allowGuestControl: partyState.allowGuestControl
        }));
      } catch (_) {}
    }
    renderBanner();
    const modal = root.document && root.document.getElementById('svara-party-modal');
    if (modal && modal.classList.contains('is-open')) renderModal();
  }

  function unlockAudioForMobile() {
    try {
      const a = getAudioEl();
      if (a && a.paused && !a.getAttribute('src')) {
        a.muted = true;
        a.src = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';
        const p = a.play();
        if (p && typeof p.then === 'function') {
          p.then(() => { a.pause(); a.removeAttribute('src'); a.muted = false; }).catch(() => { a.removeAttribute('src'); a.muted = false; });
        } else {
          a.removeAttribute('src');
          a.muted = false;
        }
      }
    } catch (_) {}
  }

  function onYtPlaying() {
    if (!partyState.active || !partyState.lastPlayback) return;
    const pb = partyState.lastPlayback;
    if (pb.senderId && pb.senderId === getClientId()) return;
    if (partyState.isHost && !partyState.allowGuestControl) return;
    if (pb.isYouTube) {
      alignPlaybackPosition(pb, getCompensatedPosition(pb));
    }
  }
  function resumeGuestAudio() {
    partyState.audioBlocked = false;
    if (partyState.lastPlayback) {
      applySyncedPlayback(partyState.lastPlayback, true);
    }
    renderModal();
  }

  function applySyncedPlayback(pb, forceReload = false) {
    if (!pb || !pb.trackId) return;
    if (!forceReload && pb.senderId && pb.senderId === getClientId()) return;
    if (!forceReload && partyState.isHost && !partyState.allowGuestControl) return;
    partyState.lastPlayback = pb;
    if (pb.nextTrack) preloadNextTrack(pb.nextTrack);
    suppressSyncBroadcast = true;
    try {
      const a = getAudioEl();
      const targetPos = getCompensatedPosition(pb);
      const curr = typeof root.getCurrentTrack === 'function' ? root.getCurrentTrack() : null;
      if (forceReload || !curr || curr.id !== pb.trackId) {
        if (!pb.previewUrl && !pb.videoId) {
          if (typeof root.showToast === 'function') {
            root.showToast(`Local-only track on sender: ${pb.title || 'Track'}`);
          }
        } else if (typeof root.playTrackList === 'function') {
          root.playTrackList([{
            id: pb.trackId,
            title: pb.title || 'Synced Track',
            artist: pb.artist || 'Party Host',
            source: pb.source || 'JioSaavn',
            previewUrl: pb.previewUrl || '',
            videoId: pb.videoId || '',
            isYouTube: Boolean(pb.isYouTube),
            art: pb.art || '',
            language: pb.language || 'Music',
            durationSec: Number(pb.durationSec) || 180
          }], 0);
          if (!pb.isPlaying && root.state && root.state.isPlaying && typeof root.togglePlayPause === 'function') {
            root.togglePlayPause();
          }
          if (typeof root.showToast === 'function') {
            root.showToast(`Party sync: ${pb.title || 'Now playing'}`);
          }
          if (targetPos > 1.2) {
            if (!pb.isYouTube && a) {
              const seekOnce = () => alignPlaybackPosition(pb, getCompensatedPosition(pb));
              if (a.readyState >= 1) seekOnce();
              else if (typeof a.addEventListener === 'function') {
                a.addEventListener('playing', seekOnce, { once: true });
              }
            } else {
              setTimeout(() => alignPlaybackPosition(pb, getCompensatedPosition(pb)), 1200);
              setTimeout(() => alignPlaybackPosition(pb, getCompensatedPosition(pb)), 2600);
            }
          }
          setTimeout(() => {
            if (pb.isPlaying && root.state && !root.state.isPlaying) {
              partyState.audioBlocked = true;
              const modal = root.document && root.document.getElementById('svara-party-modal');
              if (modal && modal.classList.contains('is-open')) renderModal();
            }
          }, 700);
        }
      } else {
        if (root.state && root.state.isPlaying) {
          partyState.audioBlocked = false;
        }
        if (root.state && Boolean(root.state.isPlaying) !== Boolean(pb.isPlaying) && !partyState.audioBlocked) {
          if (typeof root.togglePlayPause === 'function') root.togglePlayPause();
        }
        if (root.state && root.state.isPlaying) {
          alignPlaybackPosition(pb, targetPos);
        }
      }
      const modal = root.document && root.document.getElementById('svara-party-modal');
      if (modal && modal.classList.contains('is-open')) renderModal();
    } finally {
      setTimeout(() => { suppressSyncBroadcast = false; }, 600);
    }
  }

  function getNextQueueTrack() {
    if (!root.state || !Array.isArray(root.state.queue)) return null;
    const next = root.state.queue[(root.state.currentIndex || 0) + 1];
    if (!next || next.isYouTube || !next.previewUrl) return null;
    return { trackId: next.id || null, previewUrl: next.previewUrl };
  }

  function syncFromPlayer(track, positionSec = 0, isPlaying = true) {
    if (track) {
      partyState.lastPlayback = {
        trackId: track.id || null,
        title: track.title || '',
        artist: track.artist || '',
        art: track.art || '',
        isPlaying: Boolean(isPlaying)
      };
    }
    const canSend = partyState.active && (partyState.isHost || partyState.allowGuestControl);
    if (suppressSyncBroadcast || !canSend || !activeSocket) return;
    if (activeSocket.readyState !== 1 || !track) return;
    const rawUrl = String(track.previewUrl || '');
    const safeUrl = (rawUrl.includes('/__svara_download__/') || rawUrl.includes('/__svara_local__/')) ? '' : rawUrl;
    try {
      activeSocket.send(JSON.stringify({
        type: 'SYNC_PLAYBACK',
        playback: {
          trackId: track.id || null,
          title: track.title || '',
          artist: track.artist || '',
          source: track.source || '',
          previewUrl: safeUrl,
          videoId: track.videoId || '',
          isYouTube: Boolean(track.isYouTube),
          art: track.art || '',
          language: track.language || '',
          durationSec: Number(track.durationSec) || 0,
          positionSec: Number(positionSec) || 0,
          isPlaying: Boolean(isPlaying),
          nextTrack: getNextQueueTrack()
        }
      }));
    } catch (_) {}
  }

  function sendPing(ws) {
    if (!ws || ws.readyState !== 1) return;
    try { ws.send(JSON.stringify({ type: 'PING', t: Date.now() })); } catch (_) {}
  }

  function connectSocket(code, isHost) {
    if (typeof root.WebSocket !== 'function') return;
    if (activeSocket) {
      try { activeSocket.close(1000, 'Switching room'); } catch (_) {}
      activeSocket = null;
    }
    const base = getPartyBaseUrl().replace(/^http/, 'ws');
    const qs = new URLSearchParams({ clientId: getClientId() });
    if (isHost && partyState.hostSecret) qs.set('hostSecret', partyState.hostSecret);
    try {
      const ws = new root.WebSocket(`${base}/api/party/${code}/ws?${qs.toString()}`);
      activeSocket = ws;
      ws.addEventListener('open', () => {
        partyState.connected = true;
        partyState.reconnecting = false;
        reconnectAttempts = 0;
        renderBanner();
        sendPing(ws);
        if (pingTimer) clearInterval(pingTimer);
        pingTimer = setInterval(() => sendPing(ws), 15000);
        if (isHost && typeof root.getCurrentTrack === 'function') {
          const curr = root.getCurrentTrack();
          if (curr && root.state) {
            syncFromPlayer(curr, getCurrentPlayerPosition(curr), root.state.isPlaying);
          }
          if (hostHeartbeatTimer) clearInterval(hostHeartbeatTimer);
          hostHeartbeatTimer = setInterval(() => {
            if (!partyState.active || !partyState.isHost) return;
            const t = typeof root.getCurrentTrack === 'function' ? root.getCurrentTrack() : null;
            if (t && root.state && root.state.isPlaying) {
              syncFromPlayer(t, getCurrentPlayerPosition(t), true);
            }
          }, 3000);
        }
      });
      ws.addEventListener('message', (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === 'PONG' && msg.t && msg.serverNow) {
            const rtt = Math.max(0, Date.now() - Number(msg.t));
            partyState.rttMs = Math.round(rtt);
            clockOffsetMs = Number(msg.serverNow) + (rtt / 2) - Date.now();
          } else if (msg.type === 'GUEST_CONTROL') {
            partyState.allowGuestControl = Boolean(msg.allowGuestControl);
            renderBanner();
            const modal = root.document && root.document.getElementById('svara-party-modal');
            if (modal && modal.classList.contains('is-open')) renderModal();
          } else if (msg.type === 'ROOM_STATE' || msg.type === 'PARTICIPANTS') {
            partyState.count = Number(msg.count) || partyState.count;
            if (msg.maxParticipants) partyState.maxParticipants = clampCapacity(msg.maxParticipants);
            if (msg.allowGuestControl !== undefined) partyState.allowGuestControl = Boolean(msg.allowGuestControl);
            if (msg.serverNow) clockOffsetMs = Number(msg.serverNow) - Date.now();
            renderBanner();
            if (msg.playback && !partyState.isHost) applySyncedPlayback(msg.playback);
          } else if (msg.type === 'SYNC_PLAYBACK') {
            if (msg.serverNow) clockOffsetMs = Number(msg.serverNow) - Date.now();
            applySyncedPlayback(msg.playback);
          } else if (msg.type === 'ERROR') {
            partyState.error = msg.code === 'RATE_LIMITED'
              ? RATE_LIMIT_MSG
              : (msg.message || 'Could not join room');
            if (msg.code === 'ROOM_FULL') {
              partyState.active = false;
              renderBanner();
              openModal();
            } else if (msg.code === 'RATE_LIMITED' && typeof root.showToast === 'function') {
              root.showToast(RATE_LIMIT_MSG);
            }
          }
        } catch (_) {}
      });
      ws.addEventListener('close', () => {
        if (activeSocket === ws) activeSocket = null;
        if (pingTimer) { clearInterval(pingTimer); pingTimer = null; }
        partyState.connected = false;
        if (partyState.active && partyState.code) {
          partyState.reconnecting = true;
          renderBanner();
          const delay = Math.min(8000, 1000 * Math.pow(2, Math.min(3, reconnectAttempts)));
          reconnectAttempts += 1;
          if (reconnectTimer) clearTimeout(reconnectTimer);
          reconnectTimer = setTimeout(() => {
            reconnectTimer = null;
            if (partyState.active && partyState.code && !activeSocket) {
              connectSocket(partyState.code, partyState.isHost);
            }
          }, delay);
        }
      });
    } catch (_) {}
  }

  async function createRoom() {
    if (partyState.createInFlight) return null;
    const clientId = getClientId();
    const maxParticipants = partyState.selectedCapacity;
    if (typeof root.fetch !== 'function') {
      partyState.error = 'Fetch API unavailable in this browser';
      renderModal();
      return null;
    }
    partyState.createInFlight = true;
    partyState.error = '';
    renderModal();
    try {
      const res = await root.fetch(`${getPartyBaseUrl()}/api/party/create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ maxParticipants, clientId, allowGuestControl: partyState.allowGuestControl })
      });
      if (res.status === 429) {
        partyState.error = RATE_LIMIT_MSG;
        renderModal();
        return null;
      }
      const data = await res.json();
      if (!res.ok || !data || !data.code) {
        partyState.error = (data && data.error) || 'Could not start Party room';
        renderModal();
        return null;
      }
      partyState.active = true;
      partyState.isHost = true;
      partyState.code = data.code;
      partyState.hostSecret = data.hostSecret || '';
      partyState.count = Math.max(1, Number(data.count) || 1);
      partyState.maxParticipants = clampCapacity(data.maxParticipants || maxParticipants);
      partyState.error = '';
      renderModal();
      renderBanner();
      connectSocket(data.code, true);
      return { code: data.code, maxParticipants: partyState.maxParticipants };
    } catch (_) {
      partyState.error = 'Could not reach Party server — check internet connection';
      renderModal();
      return null;
    } finally {
      partyState.createInFlight = false;
      const modal = root.document && root.document.getElementById('svara-party-modal');
      if (modal && modal.classList.contains('is-open') && !partyState.active) renderModal();
    }
  }

  async function joinRoom(code, opts = {}) {
    if (partyState.joinInFlight) return false;
    const clean = sanitizeCode(code);
    if (!clean || clean.length < 4) {
      partyState.error = 'Enter a valid 4–8 character room code';
      renderModal();
      return false;
    }
    if (typeof root.fetch === 'function' && !opts.skipNetwork) {
      partyState.joinInFlight = true;
      partyState.error = '';
      renderModal();
      try {
        const infoRes = await root.fetch(`${getPartyBaseUrl()}/api/party/${clean}/info`);
        if (infoRes.status === 429) {
          openModal({ tab: 'join', code: clean });
          partyState.error = RATE_LIMIT_MSG;
          renderModal();
          return false;
        }
        if (!infoRes.ok) {
          openModal({ tab: 'join', code: clean });
          partyState.error = 'Could not verify room — try again';
          renderModal();
          return false;
        }
        const info = await infoRes.json();
        if (!info || !info.exists) {
          openModal({ tab: 'join', code: clean });
          partyState.error = `Room "${clean}" not found — check the code`;
          renderModal();
          return false;
        }
        if (info.full && !opts.isHostReconnect) {
          openModal({ tab: 'join', code: clean });
          const max = clampCapacity(info.maxParticipants || DEFAULT_MAX);
          partyState.error = `Room is full (max ${max} listeners)`;
          renderModal();
          return false;
        }
        if (info.maxParticipants) {
          opts = Object.assign({}, opts, { maxParticipants: info.maxParticipants, count: info.count });
        }
      } catch (_) {
        openModal({ tab: 'join', code: clean });
        partyState.error = 'Network error — could not reach Party server';
        renderModal();
        return false;
      } finally {
        partyState.joinInFlight = false;
        const modal = root.document && root.document.getElementById('svara-party-modal');
        if (modal && modal.classList.contains('is-open') && !partyState.active) renderModal();
      }
    }
    unlockAudioForMobile();
    const max = clampCapacity(opts.maxParticipants || DEFAULT_MAX);
    const current = Number(opts.count) || 1;
    if (current >= max && !opts.isHostReconnect) {
      partyState.error = `Room is full (max ${max} listeners)`;
      renderModal();
      return false;
    }
    partyState.active = true;
    partyState.isHost = Boolean(opts.isHostReconnect);
    partyState.code = clean;
    partyState.count = Math.min(max, current + (opts.isHostReconnect ? 0 : 1));
    partyState.maxParticipants = max;
    partyState.pendingJoinCode = '';
    partyState.error = '';
    renderModal();
    renderBanner();
    connectSocket(clean, partyState.isHost);
    return true;
  }

  function joinRoomFromInput() {
    const inp = root.document && root.document.getElementById('party-join-code');
    return joinRoom(inp ? inp.value : partyState.pendingJoinCode);
  }

  function copyCode() {
    if (!partyState.code) return '';
    if (root.navigator && root.navigator.clipboard && typeof root.navigator.clipboard.writeText === 'function') {
      root.navigator.clipboard.writeText(partyState.code).catch(() => {});
    }
    if (typeof root.showToast === 'function') root.showToast(`Room code copied: ${partyState.code}`);
    return partyState.code;
  }

  function copyInvite() {
    const url = getInviteUrl();
    if (root.navigator && root.navigator.clipboard && typeof root.navigator.clipboard.writeText === 'function') {
      root.navigator.clipboard.writeText(url).catch(() => {});
    }
    if (typeof root.showToast === 'function') root.showToast(`Invite link copied: ${partyState.code}`);
    return url;
  }

  function leaveRoom() {
    if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
    reconnectAttempts = 0;
    partyState.connected = false;
    partyState.reconnecting = false;
    if (hostHeartbeatTimer) { clearInterval(hostHeartbeatTimer); hostHeartbeatTimer = null; }
    if (pingTimer) { clearInterval(pingTimer); pingTimer = null; }
    if (nudgeTimer) { clearTimeout(nudgeTimer); nudgeTimer = null; }
    const a = getAudioEl();
    if (a) { try { a.playbackRate = 1; } catch (_) {} }
    if (activeSocket) {
      try { activeSocket.close(1000, 'Left party'); } catch (_) {}
      activeSocket = null;
    }
    partyState.active = false;
    partyState.isHost = false;
    partyState.code = '';
    partyState.hostSecret = '';
    partyState.allowGuestControl = false;
    partyState.count = 0;
    partyState.rttMs = 0;
    partyState.error = '';
    renderBanner();
  }

  function bindTriggers() {
    if (!root.document || typeof root.document.querySelectorAll !== 'function') return;
    const triggers = root.document.querySelectorAll('#btn-open-party, [data-open-party]');
    for (let i = 0; i < triggers.length; i++) {
      const el = triggers[i];
      if (!el || (el.dataset && el.dataset.partyBound === '1')) continue;
      if (el.dataset) el.dataset.partyBound = '1';
      el.addEventListener('click', (e) => {
        if (e && typeof e.preventDefault === 'function') e.preventDefault();
        openModal();
      });
    }
  }

  function handleDeepLink() {
    const deepCode = parsePartyCodeFromLocation();
    if (deepCode) {
      openModal({ tab: 'join', code: deepCode });
    }
  }

  function init() {
    bindTriggers();
    handleDeepLink();
    if (!initialized && typeof root.addEventListener === 'function') {
      initialized = true;
      root.addEventListener('hashchange', handleDeepLink);
      root.addEventListener('online', () => {
        if (partyState.active && partyState.code && (!activeSocket || activeSocket.readyState !== 1)) {
          connectSocket(partyState.code, partyState.isHost);
        }
      });
      if (root.document && typeof root.document.addEventListener === 'function') {
        root.document.addEventListener('visibilitychange', () => {
          if (!root.document.hidden && partyState.active && partyState.code && (!activeSocket || activeSocket.readyState !== 1)) {
            connectSocket(partyState.code, partyState.isHost);
          }
        });
      }
    }
  }

  function getState() {
    const copy = Object.assign({}, partyState);
    delete copy.hostSecret;
    return copy;
  }

  const SvaraParty = {
    DEFAULT_MAX,
    CAPACITY_OPTIONS,
    DEFAULT_PARTY_URL,
    clampCapacity,
    formatCapacityLabel,
    parsePartyCodeFromLocation,
    getInviteUrl,
    bindTriggers,
    init,
    openModal,
    closeModal,
    setTab,
    setCapacity,
    setGuestControl,
    createRoom,
    joinRoom,
    joinRoomFromInput,
    resumeGuestAudio,
    onYtPlaying,
    syncFromPlayer,
    copyCode,
    copyInvite,
    leaveRoom,
    getState
  };

  root.SvaraParty = SvaraParty;
  if (root.document && typeof root.document.addEventListener === 'function') {
    if (root.document.readyState === 'loading') {
      root.document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = SvaraParty;
  }
})(typeof window !== 'undefined' ? window : globalThis);
