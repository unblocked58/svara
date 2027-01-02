// =========================================================================
// Svara Pro Features — Calm Progressive Disclosure Bundle
// Driving Mode, Song/Album Sheets, Long-Press Shortcuts, Crossfade,
// Volume Leveling, A-B Loop, Lyrics Offset, Share Card, Local Backup,
// Storage Manager, Voice Search, Search Filters & Version Collapsing.
// =========================================================================
(function (root) {
  'use strict';

  const PRO_KEY = 'svara_pro_prefs';
  const ALBUM_PREFS_KEY = 'svara_album_prefs';
  const SONG_OVERRIDES_KEY = 'svara_song_overrides';
  const BLOCKED_KEY = 'svara_blocked_ids';
  const LYRIC_OFFSET_KEY = 'svara_lyrics_offsets';
  const MAX_BACKUP_BYTES = 2 * 1024 * 1024;

  const DEFAULT_PRO = {
    crossfadeSec: 0,         // 0 | 2 | 4 | 6
    normalizeAudio: false,
    wifiOnlyDownload: false,
    storageCapMb: 0,         // 0 = unlimited | 512 | 1024 | 2048
    searchSubFilter: 'all',  // 'all' | 'no-remix' | 'full' | 'offline'
    easyMode: false
  };

  const DEFAULT_ALBUM_PREFS = {
    hiddenKeys: [],
    pinnedKeys: [],
    renamedMap: {},
    mergedMap: {},
    coverOverrides: {},
    minSongs: 1,
    sortMode: 'count',
    trackSort: 'default',
    showCategories: { singers: true, movies: true, moods: true, eras: true, languages: true }
  };

  function readJson(key, fallback) {
    try {
      const raw = root.localStorage && root.localStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function writeJson(key, val) {
    try {
      if (root.localStorage) root.localStorage.setItem(key, JSON.stringify(val));
    } catch (_) {}
  }

  function esc(str) {
    if (typeof root.escapeHtml === 'function') return root.escapeHtml(str);
    return String(str || '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }

  function fmtBytes(bytes) {
    const b = Number(bytes) || 0;
    if (b >= 1073741824) return `${(b / 1073741824).toFixed(2)} GB`;
    if (b >= 1048576) return `${(b / 1048576).toFixed(1)} MB`;
    if (b >= 1024) return `${Math.round(b / 1024)} KB`;
    return `${b} B`;
  }

  function toast(msg) {
    if (typeof root.showToast === 'function') root.showToast(msg);
  }

  function haptic(ms = 8) {
    if (typeof root.svaraHaptic === 'function') root.svaraHaptic(ms);
  }

  function getNative() {
    return typeof root.getSvaraNative === 'function'
      ? root.getSvaraNative()
      : (root.Capacitor && root.Capacitor.Plugins && root.Capacitor.Plugins.SvaraNative) || null;
  }

  let proPrefs = { ...DEFAULT_PRO, ...readJson(PRO_KEY, {}) };
  let albumPrefs = {
    ...DEFAULT_ALBUM_PREFS,
    ...readJson(ALBUM_PREFS_KEY, {}),
    showCategories: { ...DEFAULT_ALBUM_PREFS.showCategories, ...(readJson(ALBUM_PREFS_KEY, {}).showCategories || {}) }
  };
  let songOverrides = readJson(SONG_OVERRIDES_KEY, {});
  let blockedIds = Array.isArray(readJson(BLOCKED_KEY, [])) ? readJson(BLOCKED_KEY, []) : [];
  let lyricOffsets = readJson(LYRIC_OFFSET_KEY, {});

  // Ephemeral runtime state
  let stopAfterTrack = false;
  let abLoop = { trackId: '', a: null, b: null };
  let driveOpen = false;
  let crossfadeTriggeredFor = '';
  let localDeviceTracks = [];
  let storageSummary = { count: 0, totalBytes: 0, cacheBytes: 0 };
  let activeSheetTrack = null;
  let expandedVersions = new Set();

  function getProPrefs() { return { ...proPrefs }; }
  function getAlbumPrefs() {
    return {
      ...albumPrefs,
      hiddenKeys: albumPrefs.hiddenKeys.slice(),
      pinnedKeys: albumPrefs.pinnedKeys.slice(),
      showCategories: { ...albumPrefs.showCategories }
    };
  }

  function setProPref(key, val) {
    if (!(key in DEFAULT_PRO)) return;
    proPrefs[key] = val;
    writeJson(PRO_KEY, proPrefs);
    haptic(6);
    if (key === 'normalizeAudio' && typeof root.svaraApplyAudioLeveling === 'function') {
      root.svaraApplyAudioLeveling(Boolean(val));
    }
    if (key === 'easyMode') {
      applyEasyMode(Boolean(val));
    }
    if (key === 'searchSubFilter' && typeof root.renderCurrentView === 'function') {
      root.renderCurrentView();
    }
    if (typeof root.renderSettingsModalBody === 'function') {
      const m = root.document && root.document.getElementById('settings-modal');
      if (m && !m.classList.contains('hidden')) root.renderSettingsModalBody();
    }
  }

  function isStopAfterTrack() { return stopAfterTrack; }
  function setStopAfterTrack(v) { stopAfterTrack = Boolean(v); }
  function toggleStopAfterTrack() {
    stopAfterTrack = !stopAfterTrack;
    haptic(10);
    toast(stopAfterTrack ? 'Will stop after this song' : 'Stop-after-song cleared');
    updateStatusIndicators();
    return stopAfterTrack;
  }

  function getAbLoop() { return { ...abLoop }; }
  function stepAbLoop(trackId, currentSec) {
    const t = Math.max(0, Number(currentSec) || 0);
    if (!trackId) return;
    if (abLoop.trackId !== trackId || abLoop.a === null) {
      abLoop = { trackId, a: t, b: null };
      toast(`Loop A set at ${fmtSec(t)} — long-press Repeat again for B`);
    } else if (abLoop.b === null) {
      if (t <= abLoop.a + 1) {
        abLoop = { trackId: '', a: null, b: null };
        toast('A–B Loop cleared (B must be after A)');
      } else {
        abLoop = { trackId, a: abLoop.a, b: t };
        toast(`A–B Loop active: ${fmtSec(abLoop.a)} – ${fmtSec(t)}`);
      }
    } else {
      abLoop = { trackId: '', a: null, b: null };
      toast('A–B Loop cleared');
    }
    haptic(10);
    updateStatusIndicators();
  }

  function clearAbLoop() {
    abLoop = { trackId: '', a: null, b: null };
    updateStatusIndicators();
  }

  function fmtSec(s) {
    const n = Math.max(0, Math.floor(Number(s) || 0));
    return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
  }

  function getLyricOffset(trackId) {
    if (!trackId) return 0;
    return Number(lyricOffsets[trackId]) || 0;
  }

  function adjustLyricOffset(trackId, delta) {
    if (!trackId) return 0;
    const next = Math.max(-10, Math.min(10, Math.round((getLyricOffset(trackId) + delta) * 10) / 10));
    if (next === 0) delete lyricOffsets[trackId];
    else lyricOffsets[trackId] = next;
    writeJson(LYRIC_OFFSET_KEY, lyricOffsets);
    haptic(6);
    toast(next === 0 ? 'Lyrics sync reset' : `Lyrics sync: ${next > 0 ? '+' : ''}${next.toFixed(1)}s`);
    updateLyricOffsetLabel();
    return next;
  }

  function updateLyricOffsetLabel() {
    const curr = typeof root.getCurrentTrack === 'function' ? root.getCurrentTrack() : null;
    const off = curr ? getLyricOffset(curr.id) : 0;
    const text = off === 0 ? '0.0s' : `${off > 0 ? '+' : ''}${off.toFixed(1)}s`;
    root.document && root.document.querySelectorAll('.pro-lyric-offset-val').forEach(el => {
      el.textContent = text;
    });
  }

  function updateStatusIndicators() {
    const doc = root.document;
    if (!doc) return;
    const existing = doc.getElementById('np-pro-status-row');
    if (!existing) return;
    const bits = [];
    if (stopAfterTrack) bits.push('<span class="pro-ab-pill">Stops after song</span>');
    if (abLoop.a !== null) {
      bits.push(`<button type="button" onclick="window.SvaraPro.clearAbLoop()" class="pro-ab-pill">${abLoop.b !== null ? `Loop ${fmtSec(abLoop.a)}–${fmtSec(abLoop.b)} ×` : `Point A ${fmtSec(abLoop.a)}`}</button>`);
    }
    existing.innerHTML = bits.join(' ');
    existing.classList.toggle('hidden', bits.length === 0);
  }

  // ----- Song Overrides & Block List -----
  function getBlockedSet() {
    return new Set(blockedIds);
  }

  function applySongOverride(track) {
    if (!track || !track.id || !songOverrides[track.id]) return track;
    const ov = songOverrides[track.id];
    return {
      ...track,
      title: ov.title || track.title,
      artist: ov.artist || track.artist,
      album: ov.album !== undefined ? ov.album : track.album,
      year: ov.year || track.year
    };
  }

  function applyOverridesToList(tracks) {
    if (!Array.isArray(tracks)) return [];
    const blocked = getBlockedSet();
    return tracks.filter(t => t && !blocked.has(t.id)).map(applySongOverride);
  }

  function blockTrack(track) {
    if (!track || !track.id) return;
    if (!blockedIds.includes(track.id)) {
      blockedIds.push(track.id);
      writeJson(BLOCKED_KEY, blockedIds);
    }
    closeSheet();
    toast(`Hidden from mixes: ${track.title || 'Song'}`);
    if (typeof root.renderCurrentView === 'function') root.renderCurrentView();
  }

  function unblockTrack(trackId) {
    blockedIds = blockedIds.filter(id => id !== trackId);
    writeJson(BLOCKED_KEY, blockedIds);
    toast('Song restored');
    openAlbumSettings();
    if (typeof root.renderCurrentView === 'function') root.renderCurrentView();
  }

  // ----- Search Filter & Duplicate Version Collapsing -----
  function applySearchSubFilter(tracks) {
    if (!Array.isArray(tracks)) return [];
    const cleaned = applyOverridesToList(tracks);
    const mode = proPrefs.searchSubFilter || 'all';
    const AI = root.SvaraBetaAI;
    const dlIds = new Set(((root.state && root.state.downloads) || []).map(d => d && d.id).filter(Boolean));
    let filtered = cleaned;
    if (mode === 'no-remix' && AI && typeof AI.isRemixOrCover === 'function') {
      filtered = cleaned.filter(t => !AI.isRemixOrCover(t.title || ''));
    } else if (mode === 'full') {
      filtered = cleaned.filter(t => t.source === 'JioSaavn');
    } else if (mode === 'offline') {
      filtered = cleaned.filter(t => dlIds.has(t.id) || t.source === 'Local');
    }
    if (AI && typeof AI.collapseDuplicateVersions === 'function' && mode !== 'offline') {
      return AI.collapseDuplicateVersions(filtered);
    }
    return filtered;
  }

  const FALLBACK_ART_SVG = "data:image/svg+xml;charset=UTF-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%20240%20240%22%3E%3Cdefs%3E%3ClinearGradient%20id%3D%22g%22%20x1%3D%220%22%20y1%3D%220%22%20x2%3D%221%22%20y2%3D%221%22%3E%3Cstop%20offset%3D%220%25%22%20stop-color%3D%22%234A7C59%22%2F%3E%3Cstop%20offset%3D%22100%25%22%20stop-color%3D%22%232E4F42%22%2F%3E%3C%2FlinearGradient%3E%3C%2Fdefs%3E%3Crect%20width%3D%22240%22%20height%3D%22240%22%20fill%3D%22url(%23g)%22%2F%3E%3Cpath%20d%3D%22M52%20138C52%20100%2082%2070%20120%2070C158%2070%20188%20100%20188%20138%22%20fill%3D%22none%22%20stroke%3D%22rgba(255%2C255%2C255%2C0.9)%22%20stroke-width%3D%2214%22%20stroke-linecap%3D%22round%22%2F%3E%3Cpath%20d%3D%22M80%20150C80%20126%2098%20106%20120%20106C142%20106%20160%20126%20160%20150%22%20fill%3D%22none%22%20stroke%3D%22rgba(255%2C255%2C255%2C0.9)%22%20stroke-width%3D%2214%22%20stroke-linecap%3D%22round%22%2F%3E%3Ccircle%20cx%3D%22120%22%20cy%3D%22164%22%20r%3D%2215%22%20fill%3D%22white%22%2F%3E%3C%2Fsvg%3E";

  function safeDefaultArt() {
    if (root.SvaraCustomize && typeof root.SvaraCustomize.getDefaultArt === 'function') {
      return root.SvaraCustomize.getDefaultArt();
    }
    return root.DEFAULT_ART || FALLBACK_ART_SVG;
  }

  function triggerLikeAnimation(selectorsOrEl, isAdding = true) {
    const doc = root.document;
    if (!doc || !doc.body) return;
    const targets = [];
    if (typeof selectorsOrEl === 'string') {
      doc.querySelectorAll(selectorsOrEl).forEach(el => targets.push(el));
    } else if (selectorsOrEl && selectorsOrEl.classList) {
      targets.push(selectorsOrEl);
    }
    const cls = isAdding ? 'svara-like-pop' : 'svara-like-unpop';
    let fxSpawned = false;
    targets.forEach(el => {
      const rect = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : null;
      const visible = rect && rect.width > 0 && rect.height > 0;
      el.classList.remove('svara-like-pop', 'svara-like-unpop');
      void el.offsetWidth;
      el.classList.add(cls);
      setTimeout(() => el.classList.remove(cls), 540);

      // Web Animations API spring fallback (immune to CSS cache/override issues)
      if (typeof el.animate === 'function') {
        try {
          el.animate(
            isAdding
              ? [
                  { transform: 'scale(1)' },
                  { transform: 'scale(1.52)' },
                  { transform: 'scale(0.84)' },
                  { transform: 'scale(1.12)' },
                  { transform: 'scale(1)' }
                ]
              : [
                  { transform: 'scale(1)' },
                  { transform: 'scale(0.72)' },
                  { transform: 'scale(1)' }
                ],
            { duration: isAdding ? 460 : 280, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
          );
        } catch (_) {}
      }

      // Spawn viewport-level ring + rising micro-hearts (inline styled so it works even with stale CSS)
      if (isAdding && visible && !fxSpawned) {
        fxSpawned = true;
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const warmColor = (root.getComputedStyle && root.getComputedStyle(doc.documentElement).getPropertyValue('--warm').trim()) || '#D98E70';
        const fx = doc.createElement('div');
        fx.className = 'svara-like-fx';
        fx.style.cssText = `position:fixed;left:${cx}px;top:${cy}px;width:0;height:0;z-index:99999;pointer-events:none;`;

        const ring = doc.createElement('span');
        ring.className = 'svara-like-fx-ring';
        ring.style.cssText = `position:absolute;left:-22px;top:-22px;width:44px;height:44px;border-radius:999px;border:2.5px solid ${warmColor};box-sizing:border-box;`;
        fx.appendChild(ring);
        if (typeof ring.animate === 'function') {
          try {
            ring.animate(
              [
                { transform: 'scale(0.35)', opacity: 0.95 },
                { transform: 'scale(1.65)', opacity: 0 }
              ],
              { duration: 500, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' }
            );
          } catch (_) {}
        }

        const heartSvg = '<svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>';
        [[-16, -30, 0], [0, -40, 45], [16, -28, 90]].forEach(([dx, dy, delay]) => {
          const h = doc.createElement('span');
          h.className = 'svara-like-fx-heart';
          h.style.cssText = `position:absolute;left:-8px;top:-8px;width:16px;height:16px;color:${warmColor};--fx-x:${dx}px;--fx-y:${dy}px;`;
          h.innerHTML = heartSvg;
          fx.appendChild(h);
          if (typeof h.animate === 'function') {
            try {
              h.animate(
                [
                  { transform: 'translate3d(0,0,0) scale(0.45)', opacity: 0 },
                  { transform: `translate3d(${dx * 0.35}px,${dy * 0.35}px,0) scale(1.0)`, opacity: 0.95, offset: 0.25 },
                  { transform: `translate3d(${dx}px,${dy}px,0) scale(1.05)`, opacity: 0 }
                ],
                { duration: 540, delay, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' }
              );
            } catch (_) {}
          }
        });
        doc.body.appendChild(fx);
        setTimeout(() => fx.remove(), 680);
      }
    });
    haptic(isAdding ? 12 : 6);
  }

  function renderSearchSubFilterHtml() {
    const cur = proPrefs.searchSubFilter || 'all';
    const items = [
      { id: 'no-remix', label: 'No remixes' },
      { id: 'full', label: 'Full only' },
      { id: 'offline', label: 'Offline' }
    ];
    return items.map(it => {
      const next = cur === it.id ? 'all' : it.id;
      return `<button type="button" onclick="window.SvaraPro.setProPref('searchSubFilter','${next}')" class="pro-chip shrink-0 ${cur === it.id ? 'is-active' : ''}">${it.label}</button>`;
    }).join('');
  }

  function toggleVersions(trackId, ev) {
    if (ev) ev.stopPropagation();
    if (expandedVersions.has(trackId)) expandedVersions.delete(trackId);
    else expandedVersions.add(trackId);
    if (typeof root.renderCurrentView === 'function') root.renderCurrentView();
  }

  function isVersionsExpanded(trackId) {
    return expandedVersions.has(trackId);
  }

  // ----- Download Guard (Wi-Fi-only + Storage Cap) -----
  async function canStartDownload(estimatedBytes = 0) {
    const native = getNative();
    if (proPrefs.wifiOnlyDownload && native && typeof native.isWifiConnected === 'function') {
      try {
        const net = await native.isWifiConnected();
        if (!net || !net.wifi) {
          toast('Wi-Fi only downloads is ON — connect to Wi-Fi or turn it off in Settings');
          return false;
        }
      } catch (_) {}
    }
    if (proPrefs.storageCapMb > 0) {
      const capBytes = proPrefs.storageCapMb * 1024 * 1024;
      const used = Number(storageSummary.totalBytes) || ((root.state && Array.isArray(root.state.downloads))
        ? root.state.downloads.reduce((s, d) => s + (Number(d.bytes) || 0), 0)
        : 0);
      if (used + estimatedBytes >= capBytes) {
        toast(`Offline storage cap reached (${proPrefs.storageCapMb >= 1024 ? `${proPrefs.storageCapMb / 1024} GB` : `${proPrefs.storageCapMb} MB`})`);
        return false;
      }
    }
    return true;
  }

  async function refreshStorageSummary() {
    const native = getNative();
    if (native && typeof native.getStorageSummary === 'function') {
      try {
        const res = await native.getStorageSummary();
        if (res && typeof res === 'object') storageSummary = res;
      } catch (_) {}
    } else if (root.state && Array.isArray(root.state.downloads)) {
      storageSummary = {
        count: root.state.downloads.length,
        totalBytes: root.state.downloads.reduce((s, d) => s + (Number(d.bytes) || 0), 0),
        cacheBytes: 0
      };
    }
    const lbl = root.document && root.document.getElementById('pro-storage-label');
    if (lbl) {
      lbl.textContent = `${fmtBytes(storageSummary.totalBytes)}${storageSummary.cacheBytes ? ` • ${fmtBytes(storageSummary.cacheBytes)} cache` : ''}`;
    }
    return storageSummary;
  }

  function resetAllPrefs() {
    proPrefs = { ...DEFAULT_PRO };
    writeJson(PRO_KEY, proPrefs);
    albumPrefs = { ...DEFAULT_ALBUM_PREFS, showCategories: { ...DEFAULT_ALBUM_PREFS.showCategories } };
    writeJson(ALBUM_PREFS_KEY, albumPrefs);
    if (typeof root.svaraApplyAudioLeveling === 'function') {
      root.svaraApplyAudioLeveling(false);
    }
    if (root.state) root.state.albumsSort = 'count';
  }

  async function clearCacheNow() {
    const native = getNative();
    if (native && typeof native.clearAppCache === 'function') {
      try {
        const res = await native.clearAppCache();
        storageSummary = {
          count: storageSummary.count || 0,
          totalBytes: storageSummary.totalBytes || 0,
          cacheBytes: Number(res && res.remainingBytes) || 0
        };
        toast(`Cache cleared (${fmtBytes(res && res.freedBytes)})`);
      } catch (_) {
        toast('Could not clear cache');
      }
    } else {
      try {
        if (root.caches && typeof root.caches.keys === 'function') {
          const keys = await root.caches.keys();
          await Promise.all(keys.map(k => root.caches.delete(k)));
        }
      } catch (_) {}
      toast('App cache cleared');
    }
    const lbl = root.document && root.document.getElementById('pro-storage-label');
    if (lbl) {
      lbl.textContent = `${fmtBytes(storageSummary.totalBytes)}${storageSummary.cacheBytes ? ` • ${fmtBytes(storageSummary.cacheBytes)} cache` : ' • 0 B cache'}`;
    }
    if (typeof root.renderSettingsModalBody === 'function') root.renderSettingsModalBody();
  }

  // ----- Crossfade Tick (single-deck smooth transition, zero MediaSession conflict) -----
  function checkAudioTick(audioEl, track, curSec, totalDur) {
    if (!track || !audioEl) return false;
    // A-B Loop jump
    if (abLoop.trackId === track.id && abLoop.a !== null && abLoop.b !== null && curSec >= abLoop.b) {
      if (typeof audioEl.setTime === 'function') audioEl.setTime(abLoop.a);
      else audioEl.currentTime = abLoop.a;
      return true;
    }
    // Crossfade transition near end of track
    const fade = Number(proPrefs.crossfadeSec) || 0;
    if (fade > 0 && !stopAfterTrack && track.source !== 'Radio' && Number.isFinite(totalDur) && totalDur > fade + 12) {
      const remaining = totalDur - curSec;
      if (remaining <= fade && crossfadeTriggeredFor !== track.id && root.state && root.state.queue && root.state.queue.length > 1) {
        crossfadeTriggeredFor = track.id;
        const startVol = audioEl.volume;
        const applyFadeVol = (v) => {
          if (typeof audioEl.setVolume === 'function') audioEl.setVolume(v);
          else audioEl.volume = v;
        };
        const steps = 12;
        let step = 0;
        const timer = setInterval(() => {
          step += 1;
          if (step >= steps || audioEl.paused) {
            clearInterval(timer);
            if (!audioEl.paused && typeof root.handleTrackEnded === 'function') {
              root.handleTrackEnded();
              setTimeout(() => { applyFadeVol(startVol > 0.05 ? startVol : 1); }, 450);
            }
            return;
          }
          applyFadeVol(Math.max(0.05, startVol * (1 - step / steps)));
        }, Math.max(60, Math.round((fade * 450) / steps)));
      }
    }
    return false;
  }

  function onTrackStart(trackId) {
    crossfadeTriggeredFor = '';
    if (abLoop.trackId && abLoop.trackId !== trackId) clearAbLoop();
    updateStatusIndicators();
    updateLyricOffsetLabel();
    if (driveOpen) syncDriveUI();
  }

  // ----- Queue Reorder & Save as Playlist -----
  function moveQueueItem(idx, delta) {
    const st = root.state;
    if (!st || !Array.isArray(st.queue)) return;
    const to = idx + delta;
    if (to < 0 || to >= st.queue.length) return;
    const [item] = st.queue.splice(idx, 1);
    st.queue.splice(to, 0, item);
    if (st.currentIndex === idx) st.currentIndex = to;
    else if (idx < st.currentIndex && to >= st.currentIndex) st.currentIndex -= 1;
    else if (idx > st.currentIndex && to <= st.currentIndex) st.currentIndex += 1;
    haptic(6);
    if (typeof root.renderQueue === 'function') root.renderQueue();
    if (typeof root.syncNativeQueueNow === 'function') root.syncNativeQueueNow();
  }

  function saveQueueAsPlaylist() {
    const st = root.state;
    if (!st || !Array.isArray(st.queue) || !st.queue.length) {
      toast('Queue is empty');
      return;
    }
    const name = `Queue Mix ${new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
    st.playlists = Array.isArray(st.playlists) ? st.playlists : [];
    st.playlists.unshift({ id: `pl-${Date.now()}`, name, tracks: st.queue.slice(), createdAt: Date.now() });
    if (typeof root.saveStorage === 'function') root.saveStorage('svara_playlists', st.playlists);
    toast(`Saved "${name}" (${st.queue.length} songs)`);
    if (typeof root.renderLeftSidebar === 'function') root.renderLeftSidebar();
  }

  // ----- Voice Search & Local Device Music Scanner -----
  async function startVoiceSearch(intoDrive = false) {
    const native = getNative();
    let spoken = '';
    if (native && typeof native.startVoiceSearch === 'function') {
      try {
        const res = await native.startVoiceSearch();
        spoken = (res && res.text) ? String(res.text).trim() : '';
        if (!spoken && res && res.error === 'unavailable') {
          toast('Voice input unavailable on this device');
          return;
        }
      } catch (_) {
        toast('Voice input cancelled');
        return;
      }
    } else if (root.SpeechRecognition || root.webkitSpeechRecognition) {
      spoken = await new Promise((resolve) => {
        try {
          const SR = root.SpeechRecognition || root.webkitSpeechRecognition;
          const rec = new SR();
          rec.lang = 'en-IN';
          rec.interimResults = false;
          rec.maxAlternatives = 1;
          rec.onresult = (e) => resolve((e.results[0] && e.results[0][0] && e.results[0][0].transcript) || '');
          rec.onerror = () => resolve('');
          rec.onend = () => resolve('');
          rec.start();
        } catch (_) { resolve(''); }
      });
    } else {
      toast('Voice search works on Android app');
      return;
    }
    if (!spoken) return;
    haptic(10);
    toast(`Heard: "${spoken}"`);
    if (intoDrive) closeDriveMode();
    if (typeof root.toggleAiDrawer === 'function' && typeof root.applyAiPrompt === 'function') {
      root.toggleAiDrawer(true);
      root.applyAiPrompt(spoken);
    } else if (typeof root.runSearch === 'function') {
      root.runSearch(spoken, { immediate: true, force: true });
    }
  }

  async function scanLocalDeviceMusic() {
    const native = getNative();
    if (!native || typeof native.scanLocalAudio !== 'function') {
      toast('Local music scan works in the Android app');
      return;
    }
    toast('Scanning device audio…');
    try {
      const res = await native.scanLocalAudio();
      if (res && res.permissionDenied) {
        toast('Allow Audio permission to scan local music');
        return;
      }
      localDeviceTracks = Array.isArray(res && res.tracks) ? res.tracks : [];
      if (root.state) root.state.localDeviceTracks = localDeviceTracks;
      if (!localDeviceTracks.length) {
        toast('No MP3/FLAC/M4A files found in Music storage');
        return;
      }
      toast(`Found ${localDeviceTracks.length} local song${localDeviceTracks.length === 1 ? '' : 's'}`);
      openLocalMusicSheet();
    } catch (_) {
      toast('Could not scan device music');
    }
  }

  function openLocalMusicSheet() {
    const body = `
      <div class="space-y-3">
        <div class="flex items-center justify-between">
          <div>
            <h3 class="text-base font-semibold">On Your Device</h3>
            <p class="text-[11px] text-mut">${localDeviceTracks.length} audio file${localDeviceTracks.length === 1 ? '' : 's'}</p>
          </div>
          <button type="button" onclick="window.SvaraPro.playAllLocal()" class="px-3.5 py-1.5 rounded-full accent-bg text-xs font-semibold">Play All</button>
        </div>
        <div class="divide-y divide-[var(--border-soft)] rounded-2xl border border-soft overflow-hidden">
          ${localDeviceTracks.slice(0, 60).map((t, i) => `
            <button type="button" onclick="window.SvaraPro.playLocalAt(${i})" class="w-full flex items-center gap-3 px-3 py-2.5 text-left hover:bg-[var(--bg-hover)]">
              <div class="w-9 h-9 rounded-lg accent-soft-bg flex items-center justify-center text-xs font-semibold shrink-0">${esc((t.title || '♪').charAt(0).toUpperCase())}</div>
              <div class="min-w-0 flex-1">
                <div class="text-xs font-semibold truncate">${esc(t.title)}</div>
                <div class="text-[11px] text-mut truncate">${esc(t.artist)}${t.album ? ` • ${esc(t.album)}` : ''}</div>
              </div>
              <span class="text-[10px] text-mut tabular-nums shrink-0">${fmtSec(t.durationSec)}</span>
            </button>
          `).join('')}
        </div>
      </div>
    `;
    openSheet(body);
  }

  function playAllLocal() {
    if (!localDeviceTracks.length) return;
    closeSheet();
    if (typeof root.playTrackList === 'function') root.playTrackList(localDeviceTracks, 0);
  }

  function playLocalAt(idx) {
    if (!localDeviceTracks[idx]) return;
    closeSheet();
    if (typeof root.playTrackList === 'function') root.playTrackList(localDeviceTracks, idx);
  }

  // ----- Forgotten Gems Mix -----
  function playForgottenGems() {
    const AI = root.SvaraBetaAI;
    const st = root.state;
    if (!AI || !st) {
      toast('Forgotten Gems is still loading — try again in a moment');
      return;
    }
    const gems = AI.buildForgottenGems(st.likedTracks || [], st.recentTracks || [], getBlockedSet(), 18);
    if (!gems.length) {
      toast('Like or listen to a few more songs to unlock Forgotten Gems');
      return;
    }
    if (typeof root.playTrackList === 'function') {
      root.playTrackList(gems, 0);
      toast(`Playing Forgotten Gems (${gems.length} songs)`);
    }
  }

  // ----- Full Backup Export / Import (JSON, 2 MB cap) -----
  function exportBackupJson() {
    const keys = [
      'svara_playlists', 'svara_liked_tracks', 'svara_recent_tracks',
      'svara_custom_albums', 'svara_app_icon', 'svara_design_prefs',
      'svara_eq_preset', 'svara_playback_rate', 'svara_theme',
      PRO_KEY, ALBUM_PREFS_KEY, SONG_OVERRIDES_KEY, BLOCKED_KEY, LYRIC_OFFSET_KEY
    ];
    const data = {};
    keys.forEach(k => {
      try {
        const v = root.localStorage && root.localStorage.getItem(k);
        if (v !== null && v !== undefined) data[k] = v;
      } catch (_) {}
    });
    const payload = JSON.stringify({ app: 'Svara', schemaVersion: 1, exportedAt: new Date().toISOString(), data }, null, 2);
    const filename = `svara-backup-${new Date().toISOString().slice(0, 10)}.json`;
    const native = getNative();
    if (native && typeof native.shareCard === 'function' && payload.length < 250000) {
      native.shareCard({ title: filename, text: payload }).catch(() => downloadTextFallback(filename, payload));
    } else {
      downloadTextFallback(filename, payload);
    }
    toast('Backup ready to save');
  }

  function downloadTextFallback(filename, content) {
    try {
      const blob = new Blob([content], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = root.document.createElement('a');
      a.href = url;
      a.download = filename;
      root.document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (_) {
      toast('Export failed');
    }
  }

  function triggerBackupImport() {
    let inp = root.document.getElementById('svara-backup-import-input');
    if (!inp) {
      inp = root.document.createElement('input');
      inp.id = 'svara-backup-import-input';
      inp.type = 'file';
      inp.accept = '.json,application/json';
      inp.className = 'hidden';
      inp.addEventListener('change', (e) => {
        const file = e.target.files && e.target.files[0];
        inp.value = '';
        if (!file) return;
        if (file.size > MAX_BACKUP_BYTES) {
          toast('Backup file too large (max 2 MB)');
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const parsed = JSON.parse(String(reader.result || '{}'));
            if (!parsed || parsed.app !== 'Svara' || !parsed.data || typeof parsed.data !== 'object') {
              toast('Invalid Svara backup file');
              return;
            }
            const allowed = new Set([
              'svara_playlists', 'svara_liked_tracks', 'svara_recent_tracks',
              'svara_custom_albums', 'svara_app_icon', 'svara_design_prefs',
              'svara_eq_preset', 'svara_playback_rate', 'svara_theme',
              PRO_KEY, ALBUM_PREFS_KEY, SONG_OVERRIDES_KEY, BLOCKED_KEY, LYRIC_OFFSET_KEY
            ]);
            Object.entries(parsed.data).forEach(([k, v]) => {
              if (allowed.has(k) && typeof v === 'string') {
                root.localStorage.setItem(k, v);
              }
            });
            toast('Backup restored — reloading Svara…');
            setTimeout(() => root.location.reload(), 650);
          } catch (_) {
            toast('Could not read backup JSON');
          }
        };
        reader.readAsText(file);
      });
      root.document.body.appendChild(inp);
    }
    inp.click();
  }

  // ----- Minimal Share Card Canvas Generator -----
  async function shareSongCard(track) {
    if (!track) return;
    closeSheet();
    const doc = root.document;
    const cs = getComputedStyle(doc.documentElement);
    const bgMain = cs.getPropertyValue('--bg-app').trim() || '#0C0F0E';
    const accent = cs.getPropertyValue('--accent').trim() || '#74B587';
    const fg = cs.getPropertyValue('--text-primary').trim() || '#F4F7F5';
    const sec = cs.getPropertyValue('--text-secondary').trim() || '#9EB0A6';
    const activeLyric = (typeof root.getActiveLyricText === 'function') ? root.getActiveLyricText(track.id) : '';
    const shareText = `${track.title} — ${track.artist || 'Svara'}${activeLyric ? `\n“${activeLyric}”` : ''}`;

    let dataUrl = '';
    try {
      const c = doc.createElement('canvas');
      c.width = 720;
      c.height = 960;
      const g = c.getContext('2d');
      const grad = g.createLinearGradient(0, 0, 720, 960);
      grad.addColorStop(0, bgMain);
      grad.addColorStop(1, '#121917');
      g.fillStyle = grad;
      g.fillRect(0, 0, 720, 960);
      g.fillStyle = accent;
      g.globalAlpha = 0.16;
      g.beginPath();
      g.arc(620, 140, 260, 0, Math.PI * 2);
      g.fill();
      g.globalAlpha = 1;

      const artUrl = (root.SvaraMedia && track.art) ? (root.SvaraMedia.upgradeArtworkUrl(track.art) || track.art) : (track.art || '');
      if (artUrl) {
        try {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          await new Promise((res, rej) => {
            const tm = setTimeout(() => rej(new Error('timeout')), 3000);
            img.onload = () => { clearTimeout(tm); res(); };
            img.onerror = () => { clearTimeout(tm); rej(new Error('img')); };
            img.src = artUrl;
          });
          g.save();
          g.beginPath();
          if (g.roundRect) g.roundRect(110, 120, 500, 500, 44);
          else g.rect(110, 120, 500, 500);
          g.clip();
          g.drawImage(img, 110, 120, 500, 500);
          g.restore();
        } catch (_) {}
      }

      g.fillStyle = fg;
      g.font = 'bold 42px system-ui, -apple-system, sans-serif';
      g.fillText(String(track.title || 'Svara').slice(0, 28), 72, 700);
      g.fillStyle = sec;
      g.font = '28px system-ui, -apple-system, sans-serif';
      g.fillText(String(track.artist || '').slice(0, 36), 72, 748);
      if (activeLyric) {
        g.fillStyle = accent;
        g.font = 'italic 24px system-ui, -apple-system, sans-serif';
        g.fillText(`“${String(activeLyric).slice(0, 44)}”`, 72, 818);
      }
      g.fillStyle = sec;
      g.font = '20px system-ui, -apple-system, sans-serif';
      g.fillText('Svara', 72, 902);
      dataUrl = c.toDataURL('image/png');
    } catch (_) {}

    const native = getNative();
    if (native && typeof native.shareCard === 'function') {
      try {
        await native.shareCard({ title: track.title || 'Svara', text: shareText, imageBase64: dataUrl });
        return;
      } catch (_) {}
    }
    if (root.navigator && root.navigator.share) {
      root.navigator.share({ title: track.title, text: shareText }).catch(() => {});
    } else if (root.navigator && root.navigator.clipboard) {
      root.navigator.clipboard.writeText(shareText).then(() => toast('Song info copied to share')).catch(() => {});
    } else {
      toast(shareText);
    }
  }

  // ----- Shared Bottom Sheet -----
  function ensureSheetEl() {
    let el = root.document && root.document.getElementById('svara-pro-sheet');
    if (el) return el;
    el = root.document.createElement('div');
    el.id = 'svara-pro-sheet';
    el.innerHTML = `<div class="pro-sheet-card"><div class="pro-sheet-handle"></div><div id="svara-pro-sheet-body"></div></div>`;
    el.addEventListener('click', (e) => {
      if (e.target === el) closeSheet();
    });
    root.document.body.appendChild(el);
    return el;
  }

  function openSheet(html) {
    const el = ensureSheetEl();
    const body = root.document.getElementById('svara-pro-sheet-body');
    if (body) body.innerHTML = html;
    requestAnimationFrame(() => el.classList.add('is-open'));
    haptic(6);
  }

  function closeSheet() {
    const el = root.document && root.document.getElementById('svara-pro-sheet');
    if (el) el.classList.remove('is-open');
  }

  // ----- Unified Song ⋮ Menu -----
  function openTrackMenu(track) {
    if (!track) return;
    activeSheetTrack = track;
    const t = applySongOverride(track);
    const art = esc(t.art || safeDefaultArt());
    const primaryArtist = String(t.artist || '').split(/,|&/)[0].trim();
    const albName = String(t.album || '').trim();
    const canDownload = t.source !== 'Radio' && t.source !== 'Local';

    openSheet(`
      <div class="space-y-2">
        <div class="flex items-center gap-3 pb-2 border-b border-soft">
          <img src="${art}" onerror="this.onerror=null;this.src=window.DEFAULT_ART||''" alt="" class="w-12 h-12 rounded-xl object-cover shrink-0 subtle-bg" />
          <div class="min-w-0 flex-1">
            <div class="text-sm font-semibold truncate">${esc(t.title)}</div>
            <div class="text-xs text-sec truncate">${esc(t.artist || 'Unknown Artist')}</div>
          </div>
          <button type="button" onclick="window.SvaraPro.closeSheet()" class="p-1.5 rounded-full subtle-bg text-sec text-xs">✕</button>
        </div>
        <button type="button" class="pro-action-row" onclick="window.SvaraPro.sheetAction('next')">Play Next</button>
        <button type="button" class="pro-action-row" onclick="window.SvaraPro.sheetAction('queue')">Add to Queue</button>
        <button type="button" class="pro-action-row" onclick="window.SvaraPro.sheetAction('playlist')">Add to Playlist / Private Album</button>
        ${canDownload ? `<button type="button" class="pro-action-row" onclick="window.SvaraPro.sheetAction('download')">Download Offline</button>` : ''}
        <button type="button" class="pro-action-row" onclick="window.SvaraPro.sheetAction('similar')">Find Similar (Beta AI)</button>
        ${primaryArtist ? `<button type="button" class="pro-action-row" onclick="window.SvaraPro.sheetAction('artist')">Go to ${esc(primaryArtist)}</button>` : ''}
        ${albName ? `<button type="button" class="pro-action-row" onclick="window.SvaraPro.sheetAction('album')">Go to Movie / Album</button>` : ''}
        <button type="button" class="pro-action-row" onclick="window.SvaraPro.sheetAction('edit')">Edit Song Info (local)</button>
        <button type="button" class="pro-action-row" onclick="window.SvaraPro.sheetAction('share')">Share Song Card</button>
        <button type="button" class="pro-action-row is-danger" onclick="window.SvaraPro.sheetAction('block')">Never Recommend This Song</button>
      </div>
    `);
  }

  function openTrackMenuByList(listName, idx) {
    const list = root._renderedLists && root._renderedLists[listName];
    if (list && list[idx]) openTrackMenu(list[idx]);
  }

  function sheetAction(kind) {
    const t = activeSheetTrack;
    if (!t) return;
    if (kind === 'next') {
      closeSheet();
      if (typeof root.playNextInQueue === 'function') root.playNextInQueue(t);
    } else if (kind === 'queue') {
      closeSheet();
      if (root.state && Array.isArray(root.state.queue)) {
        root.state.queue.push(t);
        if (typeof root.renderQueue === 'function') root.renderQueue();
        toast(`Added to queue: ${t.title}`);
      }
    } else if (kind === 'playlist') {
      closeSheet();
      if (typeof root.openAddToPlaylistForTrack === 'function') root.openAddToPlaylistForTrack(t);
      else if (typeof root.openAddToPlaylistModal === 'function') {
        root._renderedLists = root._renderedLists || {};
        root._renderedLists.__proTmp = [t];
        root.openAddToPlaylistModal('__proTmp', 0);
      }
    } else if (kind === 'download') {
      closeSheet();
      if (typeof root.downloadTrackObject === 'function') root.downloadTrackObject(t);
    } else if (kind === 'similar') {
      closeSheet();
      if (typeof root.toggleAiDrawer === 'function' && typeof root.applyAiPrompt === 'function') {
        root.toggleAiDrawer(true);
        root.applyAiPrompt(`songs like ${t.title}`);
      }
    } else if (kind === 'artist') {
      closeSheet();
      const a0 = String(t.artist || '').split(/,|&/)[0].trim();
      jumpToEntityAlbum(a0, 'singer');
    } else if (kind === 'album') {
      closeSheet();
      jumpToEntityAlbum(t.album || '', 'movie');
    } else if (kind === 'edit') {
      openEditSongInfoSheet(t);
    } else if (kind === 'share') {
      shareSongCard(t);
    } else if (kind === 'block') {
      blockTrack(t);
    }
  }

  function jumpToEntityAlbum(query, tab = 'singer') {
    if (!query || !root.state) return;
    root.state.view = 'albums';
    root.state.albumsTab = tab;
    root.state.activeAlbumKey = null;
    root.state.albumsFilterOpen = true;
    root.state.albumsQuery = query;
    if (typeof root.updateNavActive === 'function') root.updateNavActive();
    if (typeof root.renderCurrentView === 'function') root.renderCurrentView();
    const map = root._smartAlbumsMap;
    if (map && typeof map.values === 'function') {
      const needle = query.toLowerCase();
      for (const alb of map.values()) {
        if (alb.title && alb.title.toLowerCase() === needle) {
          if (typeof root.openSmartAlbum === 'function') root.openSmartAlbum(alb.key);
          return;
        }
      }
    }
  }

  function openEditSongInfoSheet(track) {
    const t = applySongOverride(track);
    openSheet(`
      <div class="space-y-3">
        <div class="text-sm font-semibold">Edit Song Info</div>
        <input id="pro-ov-title" type="text" value="${esc(t.title)}" placeholder="Title" class="w-full px-3.5 py-2.5 rounded-xl subtle-bg border border-soft text-sm focus:outline-none focus:ring-2 focus:ring-[var(--accent)]" />
        <input id="pro-ov-artist" type="text" value="${esc(t.artist || '')}" placeholder="Artist" class="w-full px-3.5 py-2.5 rounded-xl subtle-bg border border-soft text-sm focus:outline-none focus:ring-2 focus:ring-[var(--accent)]" />
        <input id="pro-ov-album" type="text" value="${esc(t.album || '')}" placeholder="Movie / Album" class="w-full px-3.5 py-2.5 rounded-xl subtle-bg border border-soft text-sm focus:outline-none focus:ring-2 focus:ring-[var(--accent)]" />
        <input id="pro-ov-year" type="text" value="${esc(t.year || '')}" placeholder="Year" class="w-full px-3.5 py-2.5 rounded-xl subtle-bg border border-soft text-sm focus:outline-none focus:ring-2 focus:ring-[var(--accent)]" />
        <p class="text-[11px] text-mut">Saved locally only — fixes how this song groups in Albums.</p>
        <div class="flex justify-end gap-2">
          <button type="button" onclick="window.SvaraPro.closeSheet()" class="px-4 py-2 rounded-xl subtle-bg text-xs font-medium text-sec">Cancel</button>
          <button type="button" onclick="window.SvaraPro.saveSongOverride('${esc(track.id)}')" class="px-4 py-2 rounded-xl accent-bg text-xs font-semibold">Save</button>
        </div>
      </div>
    `);
  }

  function saveSongOverride(id) {
    if (!id) return;
    const title = (root.document.getElementById('pro-ov-title')?.value || '').trim();
    const artist = (root.document.getElementById('pro-ov-artist')?.value || '').trim();
    const album = (root.document.getElementById('pro-ov-album')?.value || '').trim();
    const year = (root.document.getElementById('pro-ov-year')?.value || '').trim();
    songOverrides[id] = { title, artist, album, year };
    writeJson(SONG_OVERRIDES_KEY, songOverrides);
    closeSheet();
    toast('Song info updated');
    if (typeof root.renderCurrentView === 'function') root.renderCurrentView();
  }

  // ----- Quick Combo Sheet (long-press Heart) -----
  function openQuickComboSheet() {
    const t = typeof root.getCurrentTrack === 'function' ? root.getCurrentTrack() : null;
    if (!t) return;
    activeSheetTrack = t;
    const liked = typeof root.isLiked === 'function' && root.isLiked(t.id);
    openSheet(`
      <div class="space-y-2">
        <div class="text-sm font-semibold pb-1">${esc(t.title)}</div>
        <button type="button" class="pro-action-row" onclick="window.SvaraPro.runQuickCombo()">Like + Add to Playlist + Download</button>
        <button type="button" class="pro-action-row" onclick="window.SvaraPro.closeSheet();document.getElementById('btn-player-like')?.click()">${liked ? 'Remove Like' : 'Like Song'}</button>
        <button type="button" class="pro-action-row" onclick="window.SvaraPro.sheetAction('playlist')">Add to Playlist</button>
        <button type="button" class="pro-action-row" onclick="window.SvaraPro.sheetAction('download')">Download Offline</button>
      </div>
    `);
  }

  function runQuickCombo() {
    const t = activeSheetTrack;
    if (!t) return;
    if (typeof root.isLiked === 'function' && !root.isLiked(t.id)) {
      root.document.getElementById('btn-player-like')?.click();
    }
    if (typeof root.downloadTrackObject === 'function' && t.source !== 'Radio') {
      root.downloadTrackObject(t);
    }
    closeSheet();
    if (typeof root.openAddToPlaylistForTrack === 'function') root.openAddToPlaylistForTrack(t);
    else root.document.getElementById('btn-player-add-pl')?.click();
  }

  // ----- Album Options & Settings Sheets -----
  function openAlbumOptions(key) {
    const alb = root._smartAlbumsMap && root._smartAlbumsMap.get(key);
    if (!alb) return;
    const safeKey = esc(key);
    const isPinned = albumPrefs.pinnedKeys.includes(key);
    openSheet(`
      <div class="space-y-1.5">
        <div class="pb-2 border-b border-soft">
          <div class="text-sm font-semibold truncate">${esc(alb.title)}</div>
          <div class="text-[11px] text-mut">${alb.count} song${alb.count === 1 ? '' : 's'}</div>
        </div>
        <button type="button" class="pro-action-row" onclick="window.SvaraPro.togglePinAlbum('${safeKey}')">${isPinned ? 'Unpin from Top' : 'Pin to Top'}</button>
        <button type="button" class="pro-action-row" onclick="window.SvaraPro.renameAlbumPrompt('${safeKey}')">Rename Album</button>
        <button type="button" class="pro-action-row" onclick="window.SvaraPro.openCoverPicker('${safeKey}')">Choose Cover Art</button>
        <button type="button" class="pro-action-row" onclick="window.SvaraPro.downloadWholeAlbum('${safeKey}')">Download Album Offline</button>
        <button type="button" class="pro-action-row" onclick="window.SvaraPro.queueWholeAlbum('${safeKey}', true)">Play Album Next</button>
        <button type="button" class="pro-action-row" onclick="window.SvaraPro.queueWholeAlbum('${safeKey}', false)">Add Album to Queue</button>
        <button type="button" class="pro-action-row" onclick="window.SvaraPro.closeSheet();saveSmartAlbumAsPlaylist('${safeKey}')">Save as Playlist</button>
        <button type="button" class="pro-action-row is-danger" onclick="window.SvaraPro.toggleHideAlbum('${safeKey}')">Hide Album</button>
      </div>
    `);
  }

  function togglePinAlbum(key) {
    const idx = albumPrefs.pinnedKeys.indexOf(key);
    if (idx >= 0) albumPrefs.pinnedKeys.splice(idx, 1);
    else albumPrefs.pinnedKeys.unshift(key);
    writeJson(ALBUM_PREFS_KEY, albumPrefs);
    closeSheet();
    toast(idx >= 0 ? 'Album unpinned' : 'Album pinned to top');
    if (typeof root.renderCurrentView === 'function') root.renderCurrentView();
  }

  function toggleHideAlbum(key) {
    const idx = albumPrefs.hiddenKeys.indexOf(key);
    if (idx >= 0) albumPrefs.hiddenKeys.splice(idx, 1);
    else albumPrefs.hiddenKeys.push(key);
    writeJson(ALBUM_PREFS_KEY, albumPrefs);
    if (idx < 0 && root.state && root.state.activeAlbumKey === key) root.state.activeAlbumKey = null;
    closeSheet();
    toast(idx >= 0 ? 'Album restored' : 'Album hidden (restore in Album Settings)');
    if (typeof root.renderCurrentView === 'function') root.renderCurrentView();
  }

  function renameAlbumPrompt(key) {
    const alb = root._smartAlbumsMap && root._smartAlbumsMap.get(key);
    if (!alb) return;
    openSheet(`
      <div class="space-y-3">
        <div class="text-sm font-semibold">Rename Album</div>
        <input id="pro-alb-rename-input" type="text" value="${esc(alb.title)}" class="w-full px-3.5 py-2.5 rounded-xl subtle-bg border border-soft text-sm focus:outline-none focus:ring-2 focus:ring-[var(--accent)]" />
        <div class="flex justify-end gap-2">
          <button type="button" onclick="window.SvaraPro.closeSheet()" class="px-4 py-2 rounded-xl subtle-bg text-xs font-medium text-sec">Cancel</button>
          <button type="button" onclick="window.SvaraPro.saveAlbumRename('${esc(key)}')" class="px-4 py-2 rounded-xl accent-bg text-xs font-semibold">Save</button>
        </div>
      </div>
    `);
  }

  function saveAlbumRename(key) {
    const name = (root.document.getElementById('pro-alb-rename-input')?.value || '').trim();
    if (!name) return;
    albumPrefs.renamedMap[key] = name;
    writeJson(ALBUM_PREFS_KEY, albumPrefs);
    closeSheet();
    toast('Album renamed');
    if (typeof root.renderCurrentView === 'function') root.renderCurrentView();
  }

  function openCoverPicker(key) {
    const alb = root._smartAlbumsMap && root._smartAlbumsMap.get(key);
    if (!alb) return;
    const covers = (alb.tracks || []).map(t => t.art).filter((u, i, arr) => u && arr.indexOf(u) === i).slice(0, 9);
    openSheet(`
      <div class="space-y-3">
        <div class="text-sm font-semibold">Choose Cover Art</div>
        <div class="grid grid-cols-3 gap-2">
          ${covers.map(u => `<button type="button" data-art="${esc(u)}" onclick="window.SvaraPro.setAlbumCover('${esc(key)}',this.dataset.art)" class="aspect-square rounded-xl overflow-hidden border border-soft"><img src="${esc(u)}" class="w-full h-full object-cover" alt=""/></button>`).join('')}
        </div>
        <button type="button" onclick="window.SvaraPro.setAlbumCover('${esc(key)}','')" class="text-xs text-mut hover:text-[var(--text-primary)]">Reset to auto cover</button>
      </div>
    `);
  }

  function setAlbumCover(key, url) {
    if (url) albumPrefs.coverOverrides[key] = url;
    else delete albumPrefs.coverOverrides[key];
    writeJson(ALBUM_PREFS_KEY, albumPrefs);
    closeSheet();
    toast('Cover updated');
    if (typeof root.renderCurrentView === 'function') root.renderCurrentView();
  }

  async function downloadWholeAlbum(key) {
    const alb = root._smartAlbumsMap && root._smartAlbumsMap.get(key);
    if (!alb || !alb.tracks || !alb.tracks.length) return;
    closeSheet();
    if (!(await canStartDownload(alb.tracks.length * 4 * 1024 * 1024))) return;
    let started = 0;
    for (const t of alb.tracks.slice(0, 25)) {
      if (t.source !== 'Radio' && typeof root.downloadTrackObject === 'function') {
        root.downloadTrackObject(t);
        started += 1;
      }
    }
    toast(`Downloading ${started} track${started === 1 ? '' : 's'}…`);
  }

  function queueWholeAlbum(key, next = false) {
    const alb = root._smartAlbumsMap && root._smartAlbumsMap.get(key);
    if (!alb || !alb.tracks || !alb.tracks.length || !root.state) return;
    closeSheet();
    if (next) {
      const insertAt = Math.min(root.state.queue.length, root.state.currentIndex + 1);
      root.state.queue.splice(insertAt, 0, ...alb.tracks);
      toast(`Queued ${alb.tracks.length} songs next`);
    } else {
      root.state.queue.push(...alb.tracks);
      toast(`Added ${alb.tracks.length} songs to queue`);
    }
    if (typeof root.renderQueue === 'function') root.renderQueue();
  }

  function setAlbumPref(field, value) {
    albumPrefs[field] = value;
    writeJson(ALBUM_PREFS_KEY, albumPrefs);
    if (field === 'sortMode' && root.state) root.state.albumsSort = value;
    haptic(6);
    openAlbumSettings();
    if (typeof root.renderCurrentView === 'function') root.renderCurrentView();
  }

  function toggleAlbumCategory(cat) {
    albumPrefs.showCategories[cat] = albumPrefs.showCategories[cat] === false;
    writeJson(ALBUM_PREFS_KEY, albumPrefs);
    haptic(6);
    openAlbumSettings();
    if (typeof root.renderCurrentView === 'function') root.renderCurrentView();
  }

  function openAlbumSettings() {
    const hidden = albumPrefs.hiddenKeys;
    const catEntries = [
      ['singers', 'Singers'], ['movies', 'Movies'], ['moods', 'Moods'],
      ['eras', 'Decades'], ['languages', 'Languages']
    ];
    openSheet(`
      <div class="space-y-4">
        <div class="flex items-center justify-between">
          <h3 class="text-base font-semibold">Album Settings</h3>
          <button type="button" onclick="window.SvaraPro.closeSheet()" class="text-xs font-semibold text-[var(--accent)]">Done</button>
        </div>

        <div class="space-y-1.5">
          <div class="text-[11px] font-semibold uppercase tracking-wider text-mut">Sort Albums</div>
          <div class="flex flex-wrap gap-2">
            ${[['count', 'Most songs'], ['az', 'A–Z'], ['newest', 'Newest'], ['duration', 'Longest']].map(([id, label]) => `<button type="button" onclick="window.SvaraPro.setAlbumPref('sortMode','${id}')" class="pro-chip ${albumPrefs.sortMode === id ? 'is-active' : ''}">${label}</button>`).join('')}
          </div>
        </div>

        <div class="space-y-1.5">
          <div class="text-[11px] font-semibold uppercase tracking-wider text-mut">Songs Inside Album</div>
          <div class="flex flex-wrap gap-2">
            ${[['default', 'Default'], ['az', 'A–Z'], ['newest', 'Newest']].map(([id, label]) => `<button type="button" onclick="window.SvaraPro.setAlbumPref('trackSort','${id}')" class="pro-chip ${albumPrefs.trackSort === id ? 'is-active' : ''}">${label}</button>`).join('')}
          </div>
        </div>

        <div class="space-y-1.5">
          <div class="text-[11px] font-semibold uppercase tracking-wider text-mut">Minimum Songs per Album</div>
          <div class="flex gap-2">
            ${[1, 2, 3, 5].map(n => `<button type="button" onclick="window.SvaraPro.setAlbumPref('minSongs',${n})" class="pro-chip ${Number(albumPrefs.minSongs) === n ? 'is-active' : ''}">${n}+</button>`).join('')}
          </div>
        </div>

        <div class="space-y-1.5">
          <div class="text-[11px] font-semibold uppercase tracking-wider text-mut">Visible Categories</div>
          <div class="flex flex-wrap gap-2">
            ${catEntries.map(([k, lbl]) => `<button type="button" onclick="window.SvaraPro.toggleAlbumCategory('${k}')" class="pro-chip ${albumPrefs.showCategories[k] !== false ? 'is-active' : ''}">${lbl}</button>`).join('')}
          </div>
        </div>

        ${hidden.length ? `
          <div class="space-y-1.5 pt-1 border-t border-soft">
            <div class="text-[11px] font-semibold uppercase tracking-wider text-mut">Hidden Albums (${hidden.length})</div>
            <div class="space-y-1">
              ${hidden.map(k => `<div class="flex items-center justify-between text-xs"><span class="truncate text-sec">${esc(k.replace(/^[a-z]+:/, ''))}</span><button type="button" onclick="window.SvaraPro.toggleHideAlbum('${esc(k)}')" class="text-[var(--accent)] font-medium">Restore</button></div>`).join('')}
            </div>
          </div>
        ` : ''}

        ${blockedIds.length ? `
          <div class="space-y-1.5 pt-1 border-t border-soft">
            <div class="text-[11px] font-semibold uppercase tracking-wider text-mut">Hidden Songs (${blockedIds.length})</div>
            <button type="button" onclick="window.SvaraPro.unblockAllSongs()" class="text-xs font-medium text-[var(--accent)]">Restore all hidden songs</button>
          </div>
        ` : ''}
      </div>
    `);
  }

  function unblockAllSongs() {
    blockedIds = [];
    writeJson(BLOCKED_KEY, blockedIds);
    toast('All hidden songs restored');
    openAlbumSettings();
    if (typeof root.renderCurrentView === 'function') root.renderCurrentView();
  }

  // ----- Driving Mode (Night default + Day/Light toggle + AOD button) -----
  let driveTheme = 'night';

  function setDriveTheme(mode) {
    driveTheme = mode === 'day' ? 'day' : 'night';
    const el = root.document && root.document.getElementById('svara-drive-modal');
    if (el) {
      el.setAttribute('data-drive-theme', driveTheme);
      const nBtn = el.querySelector('#drive-mode-night');
      const dBtn = el.querySelector('#drive-mode-day');
      if (nBtn) nBtn.classList.toggle('is-active', driveTheme === 'night');
      if (dBtn) dBtn.classList.toggle('is-active', driveTheme === 'day');
    }
    try { if (root.localStorage) root.localStorage.setItem('svara_drive_theme', driveTheme); } catch (_) {}
  }

  function ensureDriveModal() {
    let el = root.document && root.document.getElementById('svara-drive-modal');
    if (el) return el;
    try {
      const saved = root.localStorage && root.localStorage.getItem('svara_drive_theme');
      if (saved === 'day' || saved === 'night') driveTheme = saved;
    } catch (_) {}
    el = root.document.createElement('div');
    el.id = 'svara-drive-modal';
    el.setAttribute('data-drive-theme', driveTheme);
    el.innerHTML = `
      <canvas id="drive-ferrofluid-canvas" class="drive-ferrofluid-canvas" aria-hidden="true"></canvas>
      <div class="drive-ui-layer flex items-center justify-between gap-2">
        <div class="flex items-center gap-2 min-w-0">
          <span class="text-xs font-semibold uppercase tracking-widest opacity-70 truncate">Drive</span>
          <div class="drive-theme-seg" role="group" aria-label="Driving theme">
            <button id="drive-mode-night" type="button" class="${driveTheme === 'night' ? 'is-active' : ''}" onclick="window.SvaraPro.setDriveTheme('night')">Night</button>
            <button id="drive-mode-day" type="button" class="${driveTheme === 'day' ? 'is-active' : ''}" onclick="window.SvaraPro.setDriveTheme('day')">Day</button>
          </div>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <button type="button" onclick="window.SvaraFerrofluid&&window.SvaraFerrofluid.openWebAod&&window.SvaraFerrofluid.openWebAod()" class="drive-pill">AOD</button>
          <button type="button" onclick="window.SvaraPro.closeDriveMode()" class="drive-pill">Exit</button>
        </div>
      </div>
      <div id="drive-swipe-stage" class="drive-ui-layer flex-1 flex flex-col items-center justify-center gap-4 py-3 text-center">
        <img id="drive-art" class="drive-art" alt="" />
        <div class="w-full max-w-sm space-y-1 px-2">
          <div id="drive-title" class="text-2xl font-bold truncate">Ready to play</div>
          <div id="drive-artist" class="text-base opacity-75 truncate">Pick a song in Svara</div>
        </div>
        <div class="w-full max-w-sm space-y-2">
          <div class="drive-progress-track"><div id="drive-progress-fill" class="drive-progress-fill"></div></div>
          <div class="flex justify-between text-xs opacity-70 tabular-nums">
            <span id="drive-time-cur">0:00</span>
            <span id="drive-time-tot">0:00</span>
          </div>
        </div>
      </div>
      <div class="drive-ui-layer space-y-4">
        <div class="flex items-center justify-center gap-6">
          <button type="button" onclick="playPrev()" class="drive-skip-btn" aria-label="Previous">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor"><path d="M6 6h2v12H6zm3.5 6l8.5 6V6z"/></svg>
          </button>
          <button type="button" onclick="togglePlayPause()" id="drive-play-btn" class="drive-play-btn" aria-label="Play or Pause">
            <svg id="drive-play-icon" width="36" height="36" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
          </button>
          <button type="button" onclick="playNext()" class="drive-skip-btn" aria-label="Next">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor"><path d="M16 6h2v12h-2zM6 18l8.5-6L6 6z"/></svg>
          </button>
        </div>
        <div class="flex items-center justify-around max-w-sm mx-auto gap-3">
          <button id="drive-like-btn" type="button" onclick="window.SvaraPro.toggleDriveLike(this)" class="drive-pill px-5">Like</button>
          <button type="button" onclick="window.SvaraPro.startVoiceSearch(true)" class="drive-pill px-5">Voice AI</button>
        </div>
      </div>
    `;
    let sx = 0, sy = 0;
    const stage = el.querySelector('#drive-swipe-stage');
    stage.addEventListener('touchstart', (e) => {
      if (e.touches && e.touches[0]) { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }
    }, { passive: true });
    stage.addEventListener('touchend', (e) => {
      if (!e.changedTouches || !e.changedTouches[0]) return;
      const dx = e.changedTouches[0].clientX - sx;
      const dy = e.changedTouches[0].clientY - sy;
      if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        if (dx < 0 && typeof root.playNext === 'function') root.playNext();
        else if (dx > 0 && typeof root.playPrev === 'function') root.playPrev();
        haptic(8);
      }
    }, { passive: true });
    root.document.body.appendChild(el);
    return el;
  }

  function isEasyMode() {
    return Boolean(proPrefs.easyMode);
  }

  function applyEasyMode(enabled) {
    const docEl = root.document && root.document.documentElement;
    if (!docEl) return;
    if (enabled) {
      docEl.setAttribute('data-easy-mode', '1');
      if (typeof root.setNowPlayingTab === 'function') root.setNowPlayingTab('cover');
    } else {
      docEl.removeAttribute('data-easy-mode');
    }
  }

  function setEasyMode(enabled) {
    setProPref('easyMode', Boolean(enabled));
    toast(enabled ? 'Easy Mode enabled — open Edit to switch back' : 'Easy Mode off');
    if (root.SvaraCustomize && typeof root.SvaraCustomize.refreshOpenSheets === 'function') {
      root.SvaraCustomize.refreshOpenSheets();
    }
  }

  function toggleEasyMode() {
    setEasyMode(!isEasyMode());
    return isEasyMode();
  }

  function openDriveMode() {
    closeSheet();
    if (root.SvaraCustomize && typeof root.SvaraCustomize.closePlayerCustomize === 'function') {
      root.SvaraCustomize.closePlayerCustomize();
    }
    if (typeof root.closeSettingsModal === 'function') root.closeSettingsModal();
    const el = ensureDriveModal();
    driveOpen = true;
    syncDriveUI();
    requestAnimationFrame(() => {
      el.classList.add('is-open');
      if (root.SvaraFerrofluid && typeof root.SvaraFerrofluid.syncOverlays === 'function') {
        root.SvaraFerrofluid.syncOverlays();
      }
    });
    const native = getNative();
    if (native && typeof native.setKeepScreenOn === 'function') {
      native.setKeepScreenOn({ enabled: true }).catch(() => {});
    }
    haptic(10);
  }

  function closeDriveMode() {
    driveOpen = false;
    const el = root.document && root.document.getElementById('svara-drive-modal');
    if (el) el.classList.remove('is-open');
    if (root.SvaraFerrofluid && typeof root.SvaraFerrofluid.syncOverlays === 'function') {
      root.SvaraFerrofluid.syncOverlays();
    }
    const native = getNative();
    if (native && typeof native.setKeepScreenOn === 'function') {
      native.setKeepScreenOn({ enabled: false }).catch(() => {});
    }
  }

  function toggleDriveLike(btn) {
    const curr = typeof root.getCurrentTrack === 'function' ? root.getCurrentTrack() : null;
    if (!curr) return;
    const willAdd = !(typeof root.isLiked === 'function' && root.isLiked(curr.id));
    root.document.getElementById('btn-player-like')?.click();
    if (btn) triggerLikeAnimation(btn, willAdd);
    syncDriveUI();
  }

  function syncDriveUI() {
    if (!driveOpen) return;
    const doc = root.document;
    const track = typeof root.getCurrentTrack === 'function' ? root.getCurrentTrack() : null;
    const playing = Boolean(root.state && root.state.isPlaying);
    const liked = Boolean(track && typeof root.isLiked === 'function' && root.isLiked(track.id));
    const dLike = doc.getElementById('drive-like-btn');
    if (dLike) {
      dLike.textContent = liked ? '♥ Liked' : '♡ Like';
      dLike.style.color = liked ? 'var(--drive-progress, var(--warm, #FF4A26))' : '';
    }
    const art = doc.getElementById('drive-art');
    if (art) {
      art.src = (track && track.art) || safeDefaultArt();
      art.onerror = () => { art.onerror = null; art.src = safeDefaultArt(); };
      art.classList.toggle('is-paused', !playing);
    }
    const title = doc.getElementById('drive-title');
    if (title) title.textContent = (track && track.title) || 'Ready to play';
    const artist = doc.getElementById('drive-artist');
    if (artist) artist.textContent = (track && track.artist) || 'Pick a song in Svara';
    const icon = doc.getElementById('drive-play-icon');
    if (icon) {
      icon.innerHTML = playing
        ? '<rect x="6" y="5" width="4.5" height="14" rx="1"/><rect x="13.5" y="5" width="4.5" height="14" rx="1"/>'
        : '<path d="M8 5v14l11-7z"/>';
    }
  }

  function syncDriveProgress(curSec, totalDur) {
    if (!driveOpen) return;
    const doc = root.document;
    const pct = totalDur > 0 ? Math.min(1, Math.max(0, curSec / totalDur)) : 0;
    const fill = doc.getElementById('drive-progress-fill');
    if (fill) fill.style.transform = `scaleX(${pct})`;
    const cEl = doc.getElementById('drive-time-cur');
    if (cEl) cEl.textContent = fmtSec(curSec);
    const tEl = doc.getElementById('drive-time-tot');
    if (tEl) tEl.textContent = fmtSec(totalDur);
  }

  // ----- Settings Modal Additions (clean, calm grouped cards) -----
  function renderSettingsExtrasHtml() {
    refreshStorageSummary();
    setTimeout(refreshBatteryStatus, 60);
    return `
      <div class="p-3.5 rounded-2xl subtle-bg border border-soft space-y-3">
        <div class="flex items-center justify-between">
          <span class="text-xs font-semibold">Driving Mode &amp; Mixes</span>
          <button type="button" onclick="window.SvaraPro.openDriveMode()" class="px-3 py-1 rounded-full accent-bg text-[11px] font-semibold">Open Drive</button>
        </div>
        <div class="flex flex-wrap gap-2">
          <button type="button" onclick="closeSettingsModal();window.SvaraPro.playForgottenGems()" class="pro-chip">Forgotten Gems</button>
          <button type="button" onclick="closeSettingsModal();window.SvaraPro.openAlbumSettings()" class="pro-chip">Album Settings</button>
          <button type="button" onclick="window.SvaraPro.syncLauncherIconNow()" class="pro-chip">Apply Icon Now</button>
        </div>
      </div>

      <div class="p-3.5 rounded-2xl subtle-bg border border-soft space-y-3">
        <span class="text-xs font-semibold">Audio &amp; Playback</span>
        <div class="space-y-1.5">
          <div class="text-[11px] text-mut">Crossfade</div>
          <div class="flex gap-2">
            ${[0, 2, 4, 6].map(s => `<button type="button" onclick="window.SvaraPro.setProPref('crossfadeSec',${s})" class="pro-chip ${Number(proPrefs.crossfadeSec) === s ? 'is-active' : ''}">${s === 0 ? 'Off' : `${s}s`}</button>`).join('')}
          </div>
        </div>
        <div class="flex items-center justify-between gap-3">
          <div>
            <div class="text-xs font-semibold">Volume Leveling</div>
            <div class="text-[11px] text-mut">Balances loud and quiet tracks gently</div>
          </div>
          <button type="button" onclick="window.SvaraPro.setProPref('normalizeAudio',${!proPrefs.normalizeAudio})" class="px-3 py-1 rounded-full text-xs font-semibold ${proPrefs.normalizeAudio ? 'accent-bg' : 'surface border border-soft text-sec'}">${proPrefs.normalizeAudio ? 'ON' : 'OFF'}</button>
        </div>
      </div>

      <div class="p-3.5 rounded-2xl subtle-bg border border-soft space-y-3">
        <div class="flex items-center justify-between">
          <span class="text-xs font-semibold">Offline &amp; Storage</span>
          <span id="pro-storage-label" class="text-[11px] text-mut tabular-nums">${fmtBytes(storageSummary.totalBytes)}${storageSummary.cacheBytes ? ` • ${fmtBytes(storageSummary.cacheBytes)} cache` : ''}</span>
        </div>
        <div class="flex items-center justify-between gap-3">
          <div class="text-xs font-medium">Wi-Fi only downloads</div>
          <button type="button" onclick="window.SvaraPro.setProPref('wifiOnlyDownload',${!proPrefs.wifiOnlyDownload})" class="px-3 py-1 rounded-full text-xs font-semibold ${proPrefs.wifiOnlyDownload ? 'accent-bg' : 'surface border border-soft text-sec'}">${proPrefs.wifiOnlyDownload ? 'ON' : 'OFF'}</button>
        </div>
        <div class="flex flex-wrap gap-1.5">
          ${[[0, 'Unlimited'], [512, '512 MB'], [1024, '1 GB'], [2048, '2 GB']].map(([mb, lbl]) => `<button type="button" onclick="window.SvaraPro.setProPref('storageCapMb',${mb})" class="pro-chip ${Number(proPrefs.storageCapMb) === mb ? 'is-active' : ''}">${lbl}</button>`).join('')}
        </div>
        <div class="flex flex-wrap gap-2">
          <button type="button" onclick="window.SvaraPro.scanLocalDeviceMusic()" class="pro-chip">Scan Local Music</button>
          <button type="button" onclick="window.SvaraPro.clearCacheNow()" class="pro-chip">Clear Cache</button>
        </div>
      </div>

      ${getNative() ? `
      <div class="p-3.5 rounded-2xl subtle-bg border border-soft space-y-2.5">
        <div class="flex items-center justify-between gap-2">
          <span class="text-xs font-semibold">Driving &amp; RoadSync Connection</span>
          <span class="text-[10px] font-semibold px-2 py-0.5 rounded-full accent-bg">Media3 ExoPlayer</span>
        </div>
        <div id="pro-battery-status" class="text-[11px] text-sec leading-relaxed">Checking background battery mode…</div>
        <div class="flex flex-wrap gap-2">
          <button type="button" onclick="window.SvaraPro.requestUnrestrictedBattery()" class="pro-chip">Allow Unrestricted Battery</button>
        </div>
        <div class="text-[11px] text-mut leading-relaxed">Tip for Honda RoadSync: keep Unrestricted Battery on and start Svara before riding. Handlebar Play/Next/Prev connect via standard Android Media3 &amp; MediaBrowserService.</div>
      </div>
      <div class="p-3.5 rounded-2xl subtle-bg border border-soft space-y-2">
        <div class="text-xs font-semibold">Gemini &amp; Assistant Shortcuts</div>
        <div class="text-[11px] text-sec leading-relaxed">Say <em>“Hey Google, play Arijit Singh on Svara”</em> or long-press the Svara app icon for <strong>Made For You</strong>, <strong>Driving Mode</strong>, <strong>Smart AI</strong>, and <strong>Forgotten Gems</strong>.</div>
      </div>` : ''}
    `;
  }

  function refreshBatteryStatus() {
    const np = root.Capacitor && root.Capacitor.Plugins && root.Capacitor.Plugins.SvaraPlayback;
    if (!np || typeof np.isBatteryOptimizationIgnored !== 'function') return;
    np.isBatteryOptimizationIgnored().then((res) => {
      const el = root.document && root.document.getElementById('pro-battery-status');
      if (!el) return;
      el.textContent = res && res.ignored
        ? 'Battery optimization: Unrestricted (safe for screen-off driving with Google Maps & RoadSync).'
        : 'Battery optimization: Restricted — tap below so Android does not interrupt audio while driving.';
    }).catch(() => {});
  }

  function requestUnrestrictedBattery() {
    const np = root.Capacitor && root.Capacitor.Plugins && root.Capacitor.Plugins.SvaraPlayback;
    if (!np || typeof np.requestIgnoreBatteryOptimization !== 'function') {
      toast('Battery setting is available on Android');
      return;
    }
    np.requestIgnoreBatteryOptimization().then(() => {
      setTimeout(refreshBatteryStatus, 1200);
    }).catch(() => toast('Could not open battery settings'));
  }

  async function syncLauncherIconNow() {
    const native = getNative();
    const style = (root.state && root.state.appIcon) || 'sage';
    if (!native || typeof native.setAppIcon !== 'function') {
      toast('Launcher icon sync runs on Android');
      return;
    }
    try {
      await native.setAppIcon({ style, immediate: false });
      toast('Launcher icon will update when you return home');
    } catch (_) {
      toast('Could not sync launcher icon');
    }
  }

  // ----- Zero-Clutter Long-Press & Double-Tap Gesture Engine -----
  function attachLongPress(el, handler) {
    if (!el || el.dataset.proLp === '1') return;
    el.dataset.proLp = '1';
    let timer = null;
    let sx = 0, sy = 0;
    let fired = false;
    const cancel = () => { if (timer) { clearTimeout(timer); timer = null; } };
    el.addEventListener('touchstart', (e) => {
      fired = false;
      if (e.touches && e.touches[0]) { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }
      timer = setTimeout(() => {
        fired = true;
        haptic(14);
        handler();
      }, 500);
    }, { passive: true });
    el.addEventListener('touchmove', (e) => {
      if (!timer || !e.touches || !e.touches[0]) return;
      if (Math.hypot(e.touches[0].clientX - sx, e.touches[0].clientY - sy) > 10) cancel();
    }, { passive: true });
    el.addEventListener('touchend', cancel, { passive: true });
    el.addEventListener('touchcancel', cancel, { passive: true });
    el.addEventListener('click', (e) => {
      if (fired) {
        fired = false;
        e.preventDefault();
        e.stopPropagation();
      }
    }, true);
  }

  function initGestures() {
    const doc = root.document;
    if (!doc) return;
    const byId = id => doc.getElementById(id);

    // Mini-player Add to Playlist long-press -> Download current track offline
    attachLongPress(byId('btn-player-add-pl'), () => {
      const t = typeof root.getCurrentTrack === 'function' ? root.getCurrentTrack() : null;
      if (t && t.source !== 'Radio' && typeof root.downloadTrackObject === 'function') {
        root.downloadTrackObject(t);
        toast(`Downloading ${t.title}…`);
      }
    });

    // Prev / Next long-press -> -15s / +15s seek
    const seekBy = (delta) => {
      const audio = byId('audio-el') || root.audioEl;
      if (!audio || !Number.isFinite(audio.duration)) return;
      audio.currentTime = Math.max(0, Math.min(audio.duration - 0.5, audio.currentTime + delta));
      toast(delta > 0 ? `+${delta}s` : `${delta}s`);
    };
    attachLongPress(byId('np-btn-prev'), () => seekBy(-15));
    attachLongPress(byId('np-btn-next'), () => seekBy(15));
    attachLongPress(byId('btn-prev'), () => seekBy(-15));
    attachLongPress(byId('btn-next'), () => seekBy(15));

    // Play/Pause long-press -> Stop after this song
    attachLongPress(byId('btn-np-play-pause'), () => toggleStopAfterTrack());
    attachLongPress(byId('btn-play-pause'), () => toggleStopAfterTrack());

    // Shuffle long-press -> Smart Vibe Shuffle queue
    const runVibeShuffle = () => {
      const AI = root.SvaraBetaAI;
      const st = root.state;
      const curr = typeof root.getCurrentTrack === 'function' ? root.getCurrentTrack() : null;
      if (!AI || !st || !curr || !Array.isArray(st.queue) || st.queue.length < 2) {
        toast('Play a playlist or queue of 2+ songs first');
        return;
      }
      st.queue = AI.sortByVibeAffinity(curr, st.queue);
      st.currentIndex = Math.max(0, st.queue.findIndex(t => t.id === curr.id));
      if (typeof root.renderQueue === 'function') root.renderQueue();
      toast('Queue ordered by Smart Vibe Shuffle');
    };
    attachLongPress(byId('btn-np-shuffle'), runVibeShuffle);
    attachLongPress(byId('btn-shuffle'), runVibeShuffle);

    // Repeat long-press -> A-B Loop
    const stepLoop = () => {
      const curr = typeof root.getCurrentTrack === 'function' ? root.getCurrentTrack() : null;
      const audio = root.audioEl || doc.querySelector('audio');
      if (!curr || !audio) return;
      stepAbLoop(curr.id, audio.currentTime || 0);
    };
    attachLongPress(byId('btn-np-repeat'), stepLoop);
    attachLongPress(byId('btn-repeat'), stepLoop);

    // Heart long-press -> Quick Combo sheet
    attachLongPress(byId('btn-np-like'), () => openQuickComboSheet());
    attachLongPress(byId('btn-player-like'), () => openQuickComboSheet());

    // Double-tap album cover -> Like with heart burst
    const frame = byId('np-art-frame');
    if (frame && frame.dataset.proDbl !== '1') {
      frame.dataset.proDbl = '1';
      let lastTap = 0;
      frame.addEventListener('touchend', () => {
        const now = Date.now();
        if (now - lastTap < 280) {
          lastTap = 0;
          const curr = typeof root.getCurrentTrack === 'function' ? root.getCurrentTrack() : null;
          if (curr) {
            if (typeof root.isLiked === 'function' && !root.isLiked(curr.id)) {
              doc.getElementById('btn-player-like')?.click();
            }
            const burst = doc.createElement('div');
            burst.className = 'np-heart-burst';
            burst.innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor" width="84" height="84"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>';
            frame.appendChild(burst);
            haptic(12);
            setTimeout(() => burst.remove(), 680);
          }
        } else {
          lastTap = now;
        }
      }, { passive: true });
    }

    // Tap artist name in full-screen player -> jump straight to Singer Album page
    const npArtist = byId('np-artist');
    if (npArtist && npArtist.dataset.proTap !== '1') {
      npArtist.dataset.proTap = '1';
      npArtist.style.cursor = 'pointer';
      npArtist.addEventListener('click', () => {
        const curr = typeof root.getCurrentTrack === 'function' ? root.getCurrentTrack() : null;
        if (!curr) return;
        const a0 = String(curr.artist || '').split(/,|&/)[0].trim();
        if (!a0) return;
        if (typeof root.closeNowPlaying === 'function') root.closeNowPlaying();
        else doc.getElementById('now-playing-modal')?.classList.remove('is-open');
        jumpToEntityAlbum(a0, 'singer');
      });
    }

    // Native Bluetooth / headphone unplug auto-pause listener (legacy WebView fallback only)
    root.addEventListener('svaraBecomingNoisy', () => {
      if (root.Capacitor && root.Capacitor.Plugins && root.Capacitor.Plugins.SvaraPlayback) return;
      if (root.state && root.state.isPlaying && typeof root.togglePlayPause === 'function') {
        root.togglePlayPause();
        toast('Paused — audio output disconnected');
      }
    });
  }

  const SvaraPro = {
    getProPrefs,
    getAlbumPrefs,
    setProPref,
    isStopAfterTrack,
    setStopAfterTrack,
    toggleStopAfterTrack,
    getAbLoop,
    stepAbLoop,
    clearAbLoop,
    getLyricOffset,
    adjustLyricOffset,
    updateLyricOffsetLabel,
    updateStatusIndicators,
    getBlockedSet,
    applySongOverride,
    applyOverridesToList,
    blockTrack,
    unblockTrack,
    unblockAllSongs,
    applySearchSubFilter,
    renderSearchSubFilterHtml,
    toggleVersions,
    isVersionsExpanded,
    canStartDownload,
    refreshStorageSummary,
    clearCacheNow,
    resetAllPrefs,
    checkAudioTick,
    onTrackStart,
    moveQueueItem,
    saveQueueAsPlaylist,
    startVoiceSearch,
    scanLocalDeviceMusic,
    playAllLocal,
    playLocalAt,
    playForgottenGems,
    exportBackupJson,
    triggerBackupImport,
    shareSongCard,
    openSheet,
    closeSheet,
    openTrackMenu,
    openTrackMenuByList,
    sheetAction,
    openQuickComboSheet,
    runQuickCombo,
    openAlbumOptions,
    togglePinAlbum,
    toggleHideAlbum,
    renameAlbumPrompt,
    saveAlbumRename,
    openCoverPicker,
    setAlbumCover,
    downloadWholeAlbum,
    queueWholeAlbum,
    setAlbumPref,
    toggleAlbumCategory,
    openAlbumSettings,
    setDriveTheme,
    openDriveMode,
    closeDriveMode,
    isEasyMode,
    setEasyMode,
    toggleEasyMode,
    syncDriveUI,
    toggleDriveLike,
    syncDriveProgress,
    triggerLikeAnimation,
    renderSettingsExtrasHtml,
    syncLauncherIconNow,
    requestUnrestrictedBattery,
    refreshBatteryStatus,
    initGestures
  };

  root.SvaraPro = SvaraPro;
  if (root.document) {
    applyEasyMode(isEasyMode());
    if (root.document.readyState === 'loading') {
      root.document.addEventListener('DOMContentLoaded', () => {
        applyEasyMode(isEasyMode());
        initGestures();
      }, { once: true });
    } else {
      setTimeout(initGestures, 0);
    }
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { SvaraPro };
  }
})(typeof window !== 'undefined' ? window : globalThis);
