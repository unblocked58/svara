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
    tab: 'host',
    pendingJoinCode: '',
    error: ''
  };

  let activeSocket = null;
  let initialized = false;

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
    return `${base}#party=${clean}`;
  }

  function renderBanner() {
    if (!root.document || !root.document.body) return;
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
    banner.innerHTML = `
      <div class="flex items-center gap-2 min-w-0">
        <span class="font-semibold text-[var(--accent)]">Party ${partyState.code}</span>
        <span class="text-mut tabular-nums" data-party-capacity>${formatCapacityLabel()} listeners</span>
      </div>
      <div class="flex items-center gap-1.5 shrink-0">
        <button type="button" onclick="window.SvaraParty.copyInvite()" class="px-2.5 py-1 rounded-lg subtle-bg text-xs font-medium text-sec hover:text-[var(--text-primary)]">Invite</button>
        <button type="button" onclick="window.SvaraParty.leaveRoom()" class="px-2.5 py-1 rounded-lg subtle-bg text-xs font-medium text-sec hover:text-[var(--warm)]">Leave</button>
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
    const capButtons = CAPACITY_OPTIONS.map((cap) => {
      const active = partyState.selectedCapacity === cap;
      return `<button type="button" data-party-cap="${cap}" onclick="window.SvaraParty.setCapacity(${cap})" class="party-cap-btn ${active ? 'is-active' : ''}">${cap}</button>`;
    }).join('');

    backdrop.innerHTML = `
      <div class="party-modal-card space-y-4" role="dialog" aria-label="Party Mode">
        <div class="flex items-center justify-between">
          <h3 class="text-base font-semibold">Party Mode</h3>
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
            <button type="button" onclick="window.SvaraParty.createRoom()" class="w-full py-2.5 rounded-xl accent-bg text-xs font-semibold">Start Party (max ${partyState.selectedCapacity})</button>
          </div>
        ` : `
          <div class="space-y-3">
            <input id="party-join-code" type="text" maxlength="8" value="${partyState.pendingJoinCode || ''}" placeholder="Enter room code" class="w-full px-3 py-2 rounded-xl subtle-bg text-sm uppercase tracking-wider focus:outline-none focus:ring-2 focus:ring-[var(--accent)]" />
            <button type="button" onclick="window.SvaraParty.joinRoomFromInput()" class="w-full py-2.5 rounded-xl accent-bg text-xs font-semibold">Join Party</button>
          </div>
        `}
        ${partyState.error ? `<div class="text-xs text-[var(--warm)]">${partyState.error}</div>` : ''}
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
      ws.addEventListener('message', (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === 'ROOM_STATE' || msg.type === 'PARTICIPANTS') {
            partyState.count = Number(msg.count) || partyState.count;
            if (msg.maxParticipants) partyState.maxParticipants = clampCapacity(msg.maxParticipants);
            renderBanner();
          } else if (msg.type === 'ERROR') {
            partyState.error = msg.message || 'Could not join room';
            if (msg.code === 'ROOM_FULL') {
              partyState.active = false;
              renderBanner();
              openModal();
            }
          }
        } catch (_) {}
      });
      ws.addEventListener('close', () => {
        if (activeSocket === ws) activeSocket = null;
      });
    } catch (_) {}
  }

  async function createRoom() {
    const clientId = getClientId();
    const maxParticipants = partyState.selectedCapacity;
    if (typeof root.fetch === 'function') {
      try {
        const res = await root.fetch(`${getPartyBaseUrl()}/api/party/create`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ maxParticipants, clientId })
        });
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
        closeModal();
        renderBanner();
        connectSocket(data.code, true);
        return { code: data.code, maxParticipants: partyState.maxParticipants };
      } catch (_) {}
    }
    const code = Math.random().toString(36).slice(2, 8).toUpperCase();
    partyState.active = true;
    partyState.isHost = true;
    partyState.code = code;
    partyState.count = 1;
    partyState.maxParticipants = maxParticipants;
    partyState.error = '';
    closeModal();
    renderBanner();
    return { code, maxParticipants };
  }

  async function joinRoom(code, opts = {}) {
    const clean = sanitizeCode(code);
    if (!clean) {
      partyState.error = 'Enter a valid room code';
      renderModal();
      return false;
    }
    if (typeof root.fetch === 'function' && !opts.skipNetwork) {
      try {
        const infoRes = await root.fetch(`${getPartyBaseUrl()}/api/party/${clean}/info`);
        if (infoRes.ok) {
          const info = await infoRes.json();
          if (info && info.full && !opts.isHostReconnect) {
            const max = clampCapacity(info.maxParticipants || DEFAULT_MAX);
            partyState.error = `Room is full (max ${max} listeners)`;
            renderModal();
            return false;
          }
          if (info && info.maxParticipants) {
            opts = Object.assign({}, opts, { maxParticipants: info.maxParticipants, count: info.count });
          }
        }
      } catch (_) {}
    }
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
    closeModal();
    renderBanner();
    connectSocket(clean, partyState.isHost);
    return true;
  }

  function joinRoomFromInput() {
    const inp = root.document && root.document.getElementById('party-join-code');
    return joinRoom(inp ? inp.value : partyState.pendingJoinCode);
  }

  function copyInvite() {
    const url = getInviteUrl();
    if (root.navigator && root.navigator.clipboard && typeof root.navigator.clipboard.writeText === 'function') {
      root.navigator.clipboard.writeText(url).catch(() => {});
    }
    if (typeof root.showToast === 'function') root.showToast(`Party link copied: ${partyState.code}`);
    return url;
  }

  function leaveRoom() {
    if (activeSocket) {
      try { activeSocket.close(1000, 'Left party'); } catch (_) {}
      activeSocket = null;
    }
    partyState.active = false;
    partyState.isHost = false;
    partyState.code = '';
    partyState.hostSecret = '';
    partyState.count = 0;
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
    createRoom,
    joinRoom,
    joinRoomFromInput,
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
