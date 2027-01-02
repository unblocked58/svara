// =========================================================================
// Svara Design Customization Controller (Web)
// Syncs App Colors + Full-Screen Player + Logo 1:1.
// =========================================================================
(function (root) {
  'use strict';

  const STORAGE_KEY = 'svara_design_prefs';

  const DEFAULT_PREFS = {
    cardStyle: 'soft',       // 'soft' | 'flat' | 'bordered'
    corners: 'balanced',     // 'balanced' | 'rounded' | 'crisp'
    vizStyle: 'bars',        // 'bars' | 'wave' | 'dots' | 'off'
    npBackdrop: 'ambient',   // 'ambient' | 'soft' | 'minimal'
    matchCoverGlow: true,
    showSourceLabel: true
  };

  const THEME_META = {
    plum:       { label: 'Plum',     darkBg: '#180C20', lightBg: '#FDF6DC', iconBg: '#3B1F4A', iconGrad: ['#4E2A61', '#22122D'], iconFg: '#F8E7A0', dotFg: '#FF4A26' },
    sage:       { label: 'Sage',     darkBg: '#0C0F0E', lightBg: '#F7F5F0', iconBg: '#4A7C59', iconGrad: ['#568E67', '#2E4F42'], iconFg: '#FFFFFF' },
    midnight:   { label: 'Midnight', darkBg: '#090B0A', lightBg: '#F1F4F2', iconBg: '#1A1E1C', iconGrad: ['#262C29', '#111513'], iconFg: '#6DA37D' },
    terracotta: { label: 'Clay',     darkBg: '#120E0C', lightBg: '#F8F3EF', iconBg: '#C87A5B', iconGrad: ['#D68A6C', '#9E583E'], iconFg: '#FFF6F1' },
    ocean:      { label: 'Ocean',    darkBg: '#0B0F13', lightBg: '#F1F5F8', iconBg: '#4B6D88', iconGrad: ['#5C83A1', '#31495D'], iconFg: '#FFFFFF' },
    cream:      { label: 'Cream',    darkBg: '#141310', lightBg: '#F7F4EC', iconBg: '#F7F5F0', iconGrad: ['#FCFBF7', '#E6E0D3'], iconFg: '#4A7C59' }
  };

  function getDefaultArt(style) {
    const key = validIconStyle(style || (root.state && root.state.appIcon) || (root.document && root.document.documentElement.getAttribute('data-icon-theme')) || 'plum');
    const m = THEME_META[key];
    const [g0, g1] = m.iconGrad;
    const fg = m.iconFg;
    const dot = m.dotFg || fg;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${g0}"/><stop offset="100%" stop-color="${g1}"/></linearGradient></defs><rect width="240" height="240" fill="url(#g)"/><path d="M52 138C52 100 82 70 120 70C158 70 188 100 188 138" fill="none" stroke="${fg}" stroke-opacity="0.92" stroke-width="14" stroke-linecap="round"/><path d="M80 150C80 126 98 106 120 106C142 106 160 126 160 150" fill="none" stroke="${fg}" stroke-opacity="0.92" stroke-width="14" stroke-linecap="round"/><circle cx="120" cy="164" r="15" fill="${dot}"/></svg>`;
    return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
  }

  function isDefaultArtUrl(src) {
    const s = String(src || '');
    return !s || (s.startsWith('data:image/svg+xml') && (s.includes('M52%20138') || s.includes('M52 138') || s.includes('M14%2038') || s.includes('M14 38')));
  }

  function resolveTrackArt(rawUrl, style) {
    const s = String(rawUrl || '').trim();
    if (!s || isDefaultArtUrl(s)) return getDefaultArt(style);
    return s;
  }

  function rewriteTrackListArt(list, nextArt) {
    if (!Array.isArray(list)) return;
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      if (t && typeof t === 'object' && (!t.art || isDefaultArtUrl(t.art))) {
        t.art = nextArt;
      }
    }
  }

  function refreshPlaceholderImages(style) {
    const doc = root.document;
    const nextArt = getDefaultArt(style);
    root.DEFAULT_ART = nextArt;
    // Update cached tracks in memory so stale SVG data-URLs never persist after switching theme
    if (root.state && typeof root.state === 'object') {
      rewriteTrackListArt(root.state.recentTracks, nextArt);
      rewriteTrackListArt(root.state.likedTracks, nextArt);
      rewriteTrackListArt(root.state.queue, nextArt);
      rewriteTrackListArt(root.state.searchResults, nextArt);
      if (Array.isArray(root.state.playlists)) {
        for (const pl of root.state.playlists) {
          if (pl && Array.isArray(pl.tracks)) rewriteTrackListArt(pl.tracks, nextArt);
        }
      }
    }
    if (!doc) return;
    doc.querySelectorAll('img').forEach(img => {
      const curSrc = img.getAttribute('src') || '';
      if (isDefaultArtUrl(curSrc) || img.getAttribute('data-default-art') === '1') {
        img.setAttribute('data-default-art', '1');
        img.src = nextArt;
      }
    });
    const npBackdrop = doc.getElementById('np-backdrop');
    if (npBackdrop && npBackdrop.style) {
      const bgRaw = (npBackdrop.style.backgroundImage || '').replace(/^url\(["']?|["']?\)$/g, '');
      if (isDefaultArtUrl(bgRaw)) {
        npBackdrop.style.backgroundImage = `url("${nextArt}")`;
      }
    }
  }

  function loadPrefs() {
    try {
      const raw = root.localStorage && root.localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_PREFS };
      const parsed = JSON.parse(raw);
      return { ...DEFAULT_PREFS, ...(parsed && typeof parsed === 'object' ? parsed : {}) };
    } catch (_) {
      return { ...DEFAULT_PREFS };
    }
  }

  let prefs = loadPrefs();

  function savePrefs() {
    try {
      if (root.localStorage) {
        root.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
      }
    } catch (_) {}
  }

  function validIconStyle(style) {
    return THEME_META[style] ? style : 'plum';
  }

  function getPrefs() {
    return { ...prefs };
  }

  function applyAll(iconStyle) {
    const doc = root.document;
    if (!doc || !doc.documentElement) return;
    const html = doc.documentElement;
    const style = validIconStyle(iconStyle || (root.state && root.state.appIcon) || html.getAttribute('data-icon-theme') || 'sage');

    html.setAttribute('data-icon-theme', style);
    html.setAttribute('data-card-style', prefs.cardStyle);
    html.setAttribute('data-corners', prefs.corners);
    html.setAttribute('data-viz-style', prefs.vizStyle);
    html.setAttribute('data-np-backdrop', prefs.npBackdrop);
    html.setAttribute('data-np-source', prefs.showSourceLabel ? 'show' : 'hide');

    const meta = doc.querySelector('meta[name="theme-color"]');
    if (meta) {
      const isDark = html.classList.contains('dark');
      meta.setAttribute('content', isDark ? THEME_META[style].darkBg : THEME_META[style].lightBg);
    }

    if (typeof root.svaraRefreshAmbientTheme === 'function') {
      root.svaraRefreshAmbientTheme();
    }
    if (root.SvaraFerrofluid && typeof root.SvaraFerrofluid.syncTheme === 'function') {
      root.SvaraFerrofluid.syncTheme();
    }
    refreshPlaceholderImages(style);
  }

  function setPref(key, value) {
    if (!(key in DEFAULT_PREFS)) return;
    prefs[key] = value;
    savePrefs();
    applyAll();
    if (typeof root.svaraHaptic === 'function') root.svaraHaptic(6);
    refreshOpenSheets();
  }

  function resetDefaults() {
    prefs = { ...DEFAULT_PREFS };
    savePrefs();

    const doc = root.document;
    if (doc && doc.documentElement) {
      doc.documentElement.classList.add('dark');
      if (root.localStorage) root.localStorage.setItem('svara_theme', 'dark');
    }
    if (typeof root.setSvaraAppIcon === 'function') {
      try { root.setSvaraAppIcon('plum'); } catch (_) {}
    } else if (root.state) {
      root.state.appIcon = 'plum';
      if (root.localStorage) root.localStorage.setItem('svara_app_icon', 'plum');
    }
    if (root.SvaraPro && typeof root.SvaraPro.resetAllPrefs === 'function') {
      root.SvaraPro.resetAllPrefs();
    }
    if (typeof root.setEqPreset === 'function') {
      try { root.setEqPreset('flat'); } catch (_) {}
    }
    if (root.state && typeof root.applyPlaybackRate === 'function') {
      root.state.playbackRate = 1;
      if (root.localStorage) root.localStorage.setItem('svara_playback_rate', '1');
      try { root.applyPlaybackRate(); } catch (_) {}
    }

    applyAll('plum');
    refreshOpenSheets();
    if (typeof root.renderCurrentView === 'function') root.renderCurrentView();
    if (typeof root.showToast === 'function') {
      root.showToast('Reset to default theme & settings');
    }
  }

  function chipGroup(label, key, options) {
    const current = prefs[key];
    return `
      <div class="space-y-1.5">
        <div class="text-[11px] font-semibold uppercase tracking-wider text-mut">${label}</div>
        <div class="flex flex-wrap gap-2">
          ${options.map(opt => `
            <button type="button" onclick="window.SvaraCustomize.setPref('${key}', '${opt.id}')" class="cz-chip ${current === opt.id ? 'is-active' : ''}">${opt.label}</button>
          `).join('')}
        </div>
      </div>
    `;
  }

  function toggleRow(title, subtitle, key) {
    const on = Boolean(prefs[key]);
    return `
      <div class="flex items-center justify-between gap-3 py-1">
        <div class="min-w-0">
          <div class="text-xs font-semibold">${title}</div>
          <div class="text-[11px] text-mut">${subtitle}</div>
        </div>
        <button type="button" role="switch" aria-checked="${on}" onclick="window.SvaraCustomize.setPref('${key}', ${!on})" class="cz-toggle shrink-0 ${on ? 'is-on' : ''}"></button>
      </div>
    `;
  }

  function renderPaletteSwatches(activeStyle) {
    const active = validIconStyle(activeStyle);
    return Object.entries(THEME_META).map(([id, meta]) => `
      <button type="button" onclick="setSvaraAppIcon('${id}')" class="svara-press flex flex-col items-center gap-1.5 p-2 rounded-2xl border transition-all ${active === id ? 'border-[var(--accent)] bg-[var(--accent-soft)]' : 'border-soft subtle-bg hover:bg-[var(--bg-hover)]'}">
        <div class="w-10 h-10 rounded-2xl flex items-center justify-center shadow-sm" style="background:${meta.iconBg}; border:1px solid rgba(128,128,128,0.2);">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M4 14C4 9.58 7.58 6 12 6C16.42 6 20 9.58 20 14" stroke="${meta.iconFg}" stroke-width="2.1" stroke-linecap="round"/>
            <path d="M7.5 15.5C7.5 12.46 9.51 10 12 10C14.49 10 16.5 12.46 16.5 15.5" stroke="${meta.iconFg}" stroke-width="2" stroke-linecap="round"/>
            <circle cx="12" cy="17" r="2" fill="${meta.dotFg || meta.iconFg}"/>
          </svg>
        </div>
        <span class="text-[10px] font-medium ${active === id ? 'text-[var(--accent)]' : 'text-sec'}">${meta.label}</span>
      </button>
    `).join('');
  }

  function renderDesignControlsHtml(opts = {}) {
    const playerOnly = Boolean(opts.playerOnly);
    const activeIcon = (root.state && root.state.appIcon) || 'sage';
    const isDark = root.document && root.document.documentElement.classList.contains('dark');
    return `
      <div class="space-y-4">
        <div class="space-y-2">
          <div class="flex items-center justify-between gap-2">
            <div class="text-[11px] font-semibold uppercase tracking-wider text-mut">Color &amp; Theme</div>
            <div class="cz-theme-seg" role="group" aria-label="Appearance mode">
              <button type="button" onclick="if(!document.documentElement.classList.contains('dark')){document.getElementById('btn-theme-toggle')?.click();window.SvaraCustomize.refreshOpenSheets();}" class="cz-theme-seg-btn ${isDark ? 'is-active' : ''}" aria-pressed="${isDark ? 'true' : 'false'}">
                <svg class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>
                <span>Dark</span>
              </button>
              <button type="button" onclick="if(document.documentElement.classList.contains('dark')){document.getElementById('btn-theme-toggle')?.click();window.SvaraCustomize.refreshOpenSheets();}" class="cz-theme-seg-btn ${!isDark ? 'is-active' : ''}" aria-pressed="${!isDark ? 'true' : 'false'}">
                <svg class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>
                <span>Light</span>
              </button>
            </div>
          </div>
          <div class="grid grid-cols-3 sm:grid-cols-6 gap-2">
            ${renderPaletteSwatches(activeIcon)}
          </div>
        </div>

        ${chipGroup('Sound Waves', 'vizStyle', [
          { id: 'bars', label: 'Bars' },
          { id: 'wave', label: 'Wave' },
          { id: 'dots', label: 'Dots' },
          { id: 'off',  label: 'Off' }
        ])}

        ${chipGroup('Player Backdrop', 'npBackdrop', [
          { id: 'ambient', label: 'Ambient' },
          { id: 'soft',    label: 'Soft' },
          { id: 'minimal', label: 'Minimal' }
        ])}

        ${chipGroup('Corner Shape', 'corners', [
          { id: 'balanced', label: 'Balanced' },
          { id: 'rounded',  label: 'Rounded' },
          { id: 'crisp',    label: 'Crisp' }
        ])}

        ${playerOnly ? '' : chipGroup('Card Style', 'cardStyle', [
          { id: 'soft',     label: 'Soft' },
          { id: 'flat',     label: 'Flat' },
          { id: 'bordered', label: 'Bordered' }
        ])}

        <div class="pt-1 border-t border-soft space-y-2">
          ${toggleRow('Tint glow from cover art', 'Blend album colors softly into theme', 'matchCoverGlow')}
          ${toggleRow('Show source label', 'Full Track / Offline / Audius label', 'showSourceLabel')}
        </div>

        <div class="flex items-center justify-between pt-1">
          <div class="flex items-center gap-3">
            <button type="button" onclick="window.SvaraCustomize.resetDefaults()" class="text-xs font-medium text-mut hover:text-[var(--text-primary)]">Reset defaults</button>
            ${playerOnly ? `<button type="button" onclick="window.SvaraPro&&window.SvaraPro.openDriveMode()" class="cz-chip py-1 px-2.5 text-[11px]">Drive Mode</button>` : ''}
          </div>
          ${playerOnly ? `<button type="button" onclick="window.SvaraCustomize.closePlayerCustomize()" class="px-4 py-1.5 rounded-full accent-bg text-xs font-semibold">Done</button>` : ''}
        </div>
      </div>
    `;
  }

  function refreshOpenSheets() {
    const doc = root.document;
    if (!doc) return;
    const pBody = doc.getElementById('player-customize-body');
    const pModal = doc.getElementById('player-customize-modal');
    if (pBody && pModal && !pModal.classList.contains('hidden')) {
      pBody.innerHTML = renderDesignControlsHtml({ playerOnly: true });
    }
    const sModal = doc.getElementById('settings-modal');
    if (sModal && !sModal.classList.contains('hidden') && typeof root.renderSettingsModalBody === 'function') {
      root.renderSettingsModalBody();
    }
  }

  function openPlayerCustomize() {
    const modal = root.document && root.document.getElementById('player-customize-modal');
    const body = root.document && root.document.getElementById('player-customize-body');
    if (!modal || !body) return;
    body.innerHTML = renderDesignControlsHtml({ playerOnly: true });
    modal.classList.remove('hidden');
    if (typeof root.svaraHaptic === 'function') root.svaraHaptic(6);
  }

  function closePlayerCustomize() {
    const modal = root.document && root.document.getElementById('player-customize-modal');
    if (modal) modal.classList.add('hidden');
  }

  const SvaraCustomize = {
    DEFAULT_PREFS,
    THEME_META,
    getPrefs,
    getDefaultArt,
    isDefaultArtUrl,
    resolveTrackArt,
    refreshPlaceholderImages,
    applyAll,
    setPref,
    resetDefaults,
    renderDesignControlsHtml,
    refreshOpenSheets,
    openPlayerCustomize,
    closePlayerCustomize
  };

  root.SvaraCustomize = SvaraCustomize;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { SvaraCustomize };
  }
})(typeof window !== 'undefined' ? window : globalThis);
