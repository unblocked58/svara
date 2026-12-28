(function (root) {
  'use strict';

  const DEFAULT_MAX = 15;
  const CAPACITY_OPTIONS = [10, 12, 15];

  const partyState = {
    active: false,
    isHost: false,
    code: '',
    count: 0,
    maxParticipants: DEFAULT_MAX,
    selectedCapacity: DEFAULT_MAX,
    tab: 'host',
    error: ''
  };

  function clampCapacity(val) {
    const n = Number(val);
    if (!Number.isFinite(n)) return DEFAULT_MAX;
    return Math.max(10, Math.min(15, Math.floor(n)));
  }

  function formatCapacityLabel(count = partyState.count, max = partyState.maxParticipants) {
    return `${Math.max(0, Number(count) || 0)}/${clampCapacity(max)}`;
  }

  function renderBanner() {
    if (!root.document) return;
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
      <button type="button" onclick="window.SvaraParty.leaveRoom()" class="px-2.5 py-1 rounded-lg subtle-bg text-xs font-medium text-sec hover:text-[var(--warm)]">Leave</button>
    `;
  }

  function renderModal() {
    if (!root.document) return;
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
            <input id="party-join-code" type="text" maxlength="8" placeholder="Enter room code" class="w-full px-3 py-2 rounded-xl subtle-bg text-sm uppercase tracking-wider focus:outline-none focus:ring-2 focus:ring-[var(--accent)]" />
            <button type="button" onclick="window.SvaraParty.joinRoomFromInput()" class="w-full py-2.5 rounded-xl accent-bg text-xs font-semibold">Join Party</button>
          </div>
        `}
        ${partyState.error ? `<div class="text-xs text-[var(--warm)]">${partyState.error}</div>` : ''}
      </div>
    `;
  }

  function openModal() {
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

  function createRoom() {
    const code = Math.random().toString(36).slice(2, 8).toUpperCase();
    partyState.active = true;
    partyState.isHost = true;
    partyState.code = code;
    partyState.count = 1;
    partyState.maxParticipants = partyState.selectedCapacity;
    partyState.error = '';
    closeModal();
    renderBanner();
    return { code, maxParticipants: partyState.maxParticipants };
  }

  function joinRoom(code, opts = {}) {
    const clean = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    if (!clean) {
      partyState.error = 'Enter a valid room code';
      renderModal();
      return false;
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
    partyState.error = '';
    closeModal();
    renderBanner();
    return true;
  }

  function joinRoomFromInput() {
    const inp = root.document && root.document.getElementById('party-join-code');
    return joinRoom(inp ? inp.value : '');
  }

  function leaveRoom() {
    partyState.active = false;
    partyState.isHost = false;
    partyState.code = '';
    partyState.count = 0;
    partyState.error = '';
    renderBanner();
  }

  function getState() {
    return Object.assign({}, partyState);
  }

  const SvaraParty = {
    DEFAULT_MAX,
    CAPACITY_OPTIONS,
    clampCapacity,
    formatCapacityLabel,
    openModal,
    closeModal,
    setTab,
    setCapacity,
    createRoom,
    joinRoom,
    joinRoomFromInput,
    leaveRoom,
    getState
  };

  root.SvaraParty = SvaraParty;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = SvaraParty;
  }
})(typeof window !== 'undefined' ? window : globalThis);
