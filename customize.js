// =========================================================================
// Svara Design Customization Controller (Web)
// Syncs App Colors + Full-Screen Player + Logo 1:1.
// =========================================================================
(function (root) {
  'use strict';

  const STORAGE_KEY = 'svara_design_prefs';
  const CUSTOM_COLORS_KEY = 'svara_custom_colors_v1';

  const DEFAULT_PREFS = {
    cardStyle: 'soft',       // 'soft' | 'flat' | 'bordered'
    corners: 'balanced',     // 'balanced' | 'rounded' | 'crisp'
    vizStyle: 'bars',        // 'bars' | 'wave' | 'dots' | 'off'
    npBackdrop: 'ambient',   // 'ambient' | 'soft' | 'minimal'
    matchCoverGlow: true,
    showSourceLabel: true
  };

  const DEFAULT_CUSTOM = { base: '#3B1F4A', secondary: '#F8E7A0', accent: '#FF4A26' };

  const CUSTOM_COMBOS = [
    { name: 'Plum / Butter / Poppy', base: '#3B1F4A', secondary: '#F8E7A0', accent: '#FF4A26' },
    { name: 'Moss / Sand / Amber',   base: '#1F3A2E', secondary: '#EFE4C8', accent: '#E09132' },
    { name: 'Espresso / Oat / Mint', base: '#2D1E17', secondary: '#EFE7DA', accent: '#5FC39B' }
  ];

  const THEME_META = {
    plum:     { label: 'Plum',     darkBg: '#180C20', lightBg: '#FBF7F0', iconBg: '#3B1F4A', iconGrad: ['#4E2A61', '#22122D'], iconFg: '#F8E7A0', dotFg: '#FF4A26' },
    basalt:   { label: 'Basalt',   darkBg: '#0D0F12', lightBg: '#F9FAFB', iconBg: '#1C2128', iconGrad: ['#262D36', '#0D0F12'], iconFg: '#E5E9F0', dotFg: '#FFB020' },
    sage:     { label: 'Sage',     darkBg: '#0C0F0E', lightBg: '#F7F5F0', iconBg: '#4A7C59', iconGrad: ['#568E67', '#2E4F42'], iconFg: '#FFFFFF' },
    midnight: { label: 'Midnight', darkBg: '#090B0A', lightBg: '#F1F4F2', iconBg: '#1A1E1C', iconGrad: ['#262C29', '#111513'], iconFg: '#6DA37D' },
    ocean:    { label: 'Ocean',    darkBg: '#0B0F13', lightBg: '#F1F5F8', iconBg: '#4B6D88', iconGrad: ['#5C83A1', '#31495D'], iconFg: '#FFFFFF' },
    cream:    { label: 'Cream',    darkBg: '#141310', lightBg: '#F7F4EC', iconBg: '#F7F5F0', iconGrad: ['#FCFBF7', '#E6E0D3'], iconFg: '#4A7C59' }
  };

  const CUSTOM_VAR_NAMES = [
    '--bg-app', '--bg-surface', '--bg-subtle', '--bg-hover',
    '--text-primary', '--text-secondary', '--text-muted', '--border-soft',
    '--accent', '--accent-hover', '--accent-fg', '--accent-soft', '--accent-text',
    '--warm', '--warm-fg', '--warm-text', '--warm-soft',
    '--theme-ambient-rgb', '--theme-ambient-sec-rgb', '--theme-peak-rgb',
    '--ambient-rgb', '--ambient-secondary-rgb',
    '--glass-bg', '--glass-strong-bg', '--glass-border', '--player-lyrics-bg'
  ];

  function normalizeHex(raw, fallback) {
    const s = String(raw || '').trim();
    if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toUpperCase();
    if (/^[0-9a-fA-F]{6}$/.test(s)) return '#' + s.toUpperCase();
    if (/^#[0-9a-fA-F]{3}$/.test(s)) {
      return ('#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3]).toUpperCase();
    }
    return fallback;
  }

  function hexToRgb(hex) {
    const h = normalizeHex(hex, '#000000').slice(1);
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }

  function rgbToHex(r, g, b) {
    const cl = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0').toUpperCase();
    return `#${cl(r)}${cl(g)}${cl(b)}`;
  }

  function mixHex(a, b, t) {
    const ra = hexToRgb(a), rb = hexToRgb(b);
    return rgbToHex(ra[0] + (rb[0] - ra[0]) * t, ra[1] + (rb[1] - ra[1]) * t, ra[2] + (rb[2] - ra[2]) * t);
  }

  function relLum(hex) {
    const c = hexToRgb(hex).map(v => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }

  function contrastRatio(hexA, hexB) {
    const l1 = relLum(hexA), l2 = relLum(hexB);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }

  function readableInk(bgHex, darkInk = '#180C20', lightInk = '#FAF7F2') {
    return contrastRatio(bgHex, darkInk) >= contrastRatio(bgHex, lightInk) ? darkInk : lightInk;
  }

  function ensureContrast(fgHex, bgHex, minRatio = 4.5) {
    let cur = normalizeHex(fgHex, '#FF4A26');
    const bgIsLight = relLum(bgHex) > 0.45;
    for (let i = 0; i < 14; i++) {
      if (contrastRatio(cur, bgHex) >= minRatio) return cur;
      cur = mixHex(cur, bgIsLight ? '#0D0910' : '#FFFFFF', 0.14);
    }
    return cur;
  }

  function loadCustomColors() {
    try {
      const raw = root.localStorage && root.localStorage.getItem(CUSTOM_COLORS_KEY);
      if (!raw) return { ...DEFAULT_CUSTOM };
      const p = JSON.parse(raw);
      return {
        base: normalizeHex(p && p.base, DEFAULT_CUSTOM.base),
        secondary: normalizeHex(p && p.secondary, DEFAULT_CUSTOM.secondary),
        accent: normalizeHex(p && p.accent, DEFAULT_CUSTOM.accent)
      };
    } catch (_) {
      return { ...DEFAULT_CUSTOM };
    }
  }

  let customColors = loadCustomColors();

  function saveCustomColors() {
    try {
      if (root.localStorage) {
        root.localStorage.setItem(CUSTOM_COLORS_KEY, JSON.stringify(customColors));
      }
    } catch (_) {}
  }

  function activeThemeMeta(style) {
    const key = validIconStyle(style);
    if (key === 'custom') {
      const { base, secondary, accent } = customColors;
      return {
        label: 'Custom',
        darkBg: mixHex(base, '#050308', 0.56),
        lightBg: mixHex(secondary, '#FFFFFF', 0.86),
        iconBg: base,
        iconGrad: [mixHex(base, '#FFFFFF', 0.14), mixHex(base, '#000000', 0.34)],
        iconFg: readableInk(base, '#180C20', secondary),
        dotFg: accent
      };
    }
    return THEME_META[key];
  }

  function getDefaultArt(style) {
    const key = validIconStyle(style || (root.state && root.state.appIcon) || (root.document && root.document.documentElement.getAttribute('data-icon-theme')) || 'plum');
    const m = activeThemeMeta(key);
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
    if (style === 'custom') return 'custom';
    if (style === 'clay' || style === 'terracotta') return 'plum';
    return THEME_META[style] ? style : 'plum';
  }

  function clearCustomVars(html) {
    if (!html || !html.style) return;
    for (const v of CUSTOM_VAR_NAMES) html.style.removeProperty(v);
  }

  function applyCustomVars(html, isDark) {
    if (!html || !html.style) return;
    const { base, secondary, accent } = customColors;
    const bRgb = hexToRgb(base).join(', ');
    const sRgb = hexToRgb(secondary).join(', ');
    const aRgb = hexToRgb(accent).join(', ');
    if (isDark) {
      const bgApp = mixHex(base, '#050308', 0.56);
      const bgSurf = mixHex(base, '#08050D', 0.38);
      const bgSub = mixHex(base, '#0A0610', 0.18);
      const accentVal = ensureContrast(secondary, bgApp, 6.2);
      const warmText = ensureContrast(accent, bgApp, 4.6);
      html.style.setProperty('--bg-app', bgApp);
      html.style.setProperty('--bg-surface', bgSurf);
      html.style.setProperty('--bg-subtle', bgSub);
      html.style.setProperty('--bg-hover', base);
      html.style.setProperty('--text-primary', mixHex(secondary, '#FFFFFF', 0.72));
      html.style.setProperty('--text-secondary', mixHex(secondary, '#FFFFFF', 0.42));
      html.style.setProperty('--text-muted', mixHex(mixHex(secondary, base, 0.48), '#FFFFFF', 0.24));
      html.style.setProperty('--border-soft', `rgba(${sRgb}, 0.16)`);
      html.style.setProperty('--accent', accentVal);
      html.style.setProperty('--accent-hover', mixHex(accentVal, '#FFFFFF', 0.18));
      html.style.setProperty('--accent-fg', readableInk(accentVal, '#140B18', '#FAF7F2'));
      html.style.setProperty('--accent-soft', `rgba(${sRgb}, 0.16)`);
      html.style.setProperty('--accent-text', accentVal);
      html.style.setProperty('--warm', accent);
      html.style.setProperty('--warm-fg', readableInk(accent, '#140B18', '#FFFFFF'));
      html.style.setProperty('--warm-text', warmText);
      html.style.setProperty('--warm-soft', `rgba(${aRgb}, 0.18)`);
      html.style.setProperty('--theme-ambient-rgb', sRgb);
      html.style.setProperty('--theme-ambient-sec-rgb', bRgb);
      html.style.setProperty('--theme-peak-rgb', aRgb);
      html.style.setProperty('--ambient-rgb', sRgb);
      html.style.setProperty('--ambient-secondary-rgb', bRgb);
      const sr = hexToRgb(bgSurf);
      const ar = hexToRgb(bgApp);
      html.style.setProperty('--glass-bg', `rgba(${sr[0]}, ${sr[1]}, ${sr[2]}, 0.74)`);
      html.style.setProperty('--glass-strong-bg', `rgba(${ar[0]}, ${ar[1]}, ${ar[2]}, 0.86)`);
      html.style.setProperty('--glass-border', `rgba(${sRgb}, 0.16)`);
      html.style.setProperty('--player-lyrics-bg', `rgba(${sr[0]}, ${sr[1]}, ${sr[2]}, 0.68)`);
    } else {
      const bgApp = mixHex(secondary, '#FFFFFF', 0.84);
      const bgSub = mixHex(secondary, '#FFFFFF', 0.56);
      const bgHov = mixHex(secondary, '#FFFFFF', 0.34);
      const deepInk = ensureContrast(base, bgApp, 7.2);
      const accentVal = ensureContrast(base, '#FFFFFF', 5.4);
      const warmText = ensureContrast(accent, '#FFFFFF', 4.6);
      html.style.setProperty('--bg-app', bgApp);
      html.style.setProperty('--bg-surface', '#FFFFFF');
      html.style.setProperty('--bg-subtle', bgSub);
      html.style.setProperty('--bg-hover', bgHov);
      html.style.setProperty('--text-primary', mixHex(deepInk, '#0E0A12', 0.42));
      html.style.setProperty('--text-secondary', deepInk);
      html.style.setProperty('--text-muted', mixHex(deepInk, '#888090', 0.34));
      html.style.setProperty('--border-soft', `rgba(${bRgb}, 0.14)`);
      html.style.setProperty('--accent', accentVal);
      html.style.setProperty('--accent-hover', mixHex(accentVal, '#000000', 0.16));
      html.style.setProperty('--accent-fg', readableInk(accentVal, '#140B18', mixHex(secondary, '#FFFFFF', 0.5)));
      html.style.setProperty('--accent-soft', `rgba(${bRgb}, 0.11)`);
      html.style.setProperty('--accent-text', accentVal);
      html.style.setProperty('--warm', accent);
      html.style.setProperty('--warm-fg', readableInk(accent, '#140B18', '#FFFFFF'));
      html.style.setProperty('--warm-text', warmText);
      html.style.setProperty('--warm-soft', `rgba(${aRgb}, 0.14)`);
      html.style.setProperty('--theme-ambient-rgb', bRgb);
      html.style.setProperty('--theme-ambient-sec-rgb', sRgb);
      html.style.setProperty('--theme-peak-rgb', aRgb);
      html.style.setProperty('--ambient-rgb', bRgb);
      html.style.setProperty('--ambient-secondary-rgb', sRgb);
      html.style.setProperty('--glass-bg', 'rgba(255, 255, 255, 0.68)');
      html.style.setProperty('--glass-strong-bg', 'rgba(255, 255, 255, 0.78)');
      html.style.setProperty('--glass-border', `rgba(${bRgb}, 0.12)`);
      html.style.setProperty('--player-lyrics-bg', 'rgba(255, 255, 255, 0.80)');
    }
  }

  function applyBrandIconSvgs(meta) {
    const doc = root.document;
    if (!doc) return;
    const fg = meta.iconFg;
    const dot = meta.dotFg || fg;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${meta.iconGrad[0]}"/><stop offset="100%" stop-color="${meta.iconGrad[1]}"/></linearGradient></defs><rect width="64" height="64" rx="16" fill="url(#g)"/><path d="M14 38C14 27 22 19 32 19C42 19 50 27 50 38" fill="none" stroke="${fg}" stroke-width="4.2" stroke-linecap="round"/><path d="M21 41C21 34 26 29 32 29C38 29 43 34 43 41" fill="none" stroke="${fg}" stroke-width="4.2" stroke-linecap="round"/><circle cx="32" cy="45" r="4" fill="${dot}"/></svg>`;
    const fav = doc.getElementById('dynamic-favicon') || doc.querySelector('link[rel="icon"]');
    if (fav) {
      fav.type = 'image/svg+xml';
      fav.href = `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
    }
    const borderColor = contrastRatio(meta.iconBg, '#FFFFFF') < 2.2 ? 'rgba(20, 24, 31, 0.22)' : 'rgba(255, 255, 255, 0.18)';
    doc.querySelectorAll('.svara-brand-icon, .svara-brand-tile').forEach(tile => {
      tile.style.background = `linear-gradient(135deg, ${meta.iconGrad[0]}, ${meta.iconGrad[1]})`;
      tile.style.border = `1px solid ${borderColor}`;
      tile.querySelectorAll('path').forEach(p => p.setAttribute('stroke', fg));
      tile.querySelectorAll('circle').forEach(c => c.setAttribute('fill', dot));
    });
  }

  function updateCustomPreviewInPlace() {
    const doc = root.document;
    if (!doc) return;
    const c = customColors;
    const meta = activeThemeMeta('custom');
    doc.querySelectorAll('[data-cz-hex]').forEach(inp => {
      const r = inp.getAttribute('data-cz-hex');
      if (r && c[r] && doc.activeElement !== inp) inp.value = c[r];
    });
    doc.querySelectorAll('[data-cz-picker]').forEach(inp => {
      const r = inp.getAttribute('data-cz-picker');
      if (r && c[r] && doc.activeElement !== inp) inp.value = c[r];
    });
    const prev = doc.getElementById('cz-custom-icon-preview');
    if (prev) {
      prev.style.background = `linear-gradient(135deg, ${meta.iconGrad[0]}, ${meta.iconGrad[1]})`;
      prev.querySelectorAll('path').forEach(p => p.setAttribute('stroke', meta.iconFg));
      prev.querySelectorAll('circle').forEach(ci => ci.setAttribute('fill', meta.dotFg || meta.iconFg));
    }
  }

  function getPrefs() {
    return { ...prefs };
  }

  function getCustomColors() {
    return { ...customColors };
  }

  function setCustomColor(role, hex, fromPicker = false) {
    if (!['base', 'secondary', 'accent'].includes(role)) return;
    customColors[role] = normalizeHex(hex, customColors[role]);
    saveCustomColors();
    if (root.state) root.state.appIcon = 'custom';
    try { if (root.localStorage) root.localStorage.setItem('svara_app_icon', 'custom'); } catch (_) {}
    applyAll('custom');
    if (fromPicker) {
      // Update hex label + preview icon in place so native color picker popup never closes mid-drag
      updateCustomPreviewInPlace();
    } else {
      refreshOpenSheets();
    }
  }

  function applyCustomCombo(base, secondary, accent) {
    customColors = {
      base: normalizeHex(base, DEFAULT_CUSTOM.base),
      secondary: normalizeHex(secondary, DEFAULT_CUSTOM.secondary),
      accent: normalizeHex(accent, DEFAULT_CUSTOM.accent)
    };
    saveCustomColors();
    if (root.state) root.state.appIcon = 'custom';
    try { if (root.localStorage) root.localStorage.setItem('svara_app_icon', 'custom'); } catch (_) {}
    applyAll('custom');
    if (typeof root.svaraHaptic === 'function') root.svaraHaptic(6);
    refreshOpenSheets();
  }

  function resetCustomToPreset(preset = 'plum') {
    const target = THEME_META[preset] ? preset : 'plum';
    if (typeof root.setSvaraAppIcon === 'function') {
      try { root.setSvaraAppIcon(target); } catch (_) {}
    } else if (root.state) {
      root.state.appIcon = target;
      try { if (root.localStorage) root.localStorage.setItem('svara_app_icon', target); } catch (_) {}
    }
    applyAll(target);
    refreshOpenSheets();
  }

  function applyAll(iconStyle) {
    const doc = root.document;
    if (!doc || !doc.documentElement) return;
    const html = doc.documentElement;
    const rawIcon = iconStyle || (root.state && root.state.appIcon) || html.getAttribute('data-icon-theme') || 'plum';
    const style = validIconStyle(rawIcon);
    // Silent migration if old clay/terracotta pref was stored
    if (rawIcon === 'clay' || rawIcon === 'terracotta') {
      if (root.state) root.state.appIcon = 'plum';
      try { if (root.localStorage) root.localStorage.setItem('svara_app_icon', 'plum'); } catch (_) {}
    }

    const isDark = html.classList.contains('dark');
    html.setAttribute('data-icon-theme', style);
    html.setAttribute('data-card-style', prefs.cardStyle);
    html.setAttribute('data-corners', prefs.corners);
    html.setAttribute('data-viz-style', prefs.vizStyle);
    html.setAttribute('data-np-backdrop', prefs.npBackdrop);
    html.setAttribute('data-np-source', prefs.showSourceLabel ? 'show' : 'hide');

    if (style === 'custom') applyCustomVars(html, isDark);
    else clearCustomVars(html);

    const metaInfo = activeThemeMeta(style);
    applyBrandIconSvgs(metaInfo);

    const meta = doc.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', isDark ? metaInfo.darkBg : metaInfo.lightBg);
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

  function renderCustomColorsPanel(activeStyle) {
    const isCustom = activeStyle === 'custom';
    const c = customColors;
    const cm = activeThemeMeta('custom');
    const slots = [
      { role: 'base', label: '60% Base' },
      { role: 'secondary', label: '30% Soft' },
      { role: 'accent', label: '10% Accent' }
    ];
    return `
      <div class="cz-custom-panel">
        <div class="flex items-center justify-between gap-2.5">
          <div class="flex items-center gap-2.5 min-w-0">
            <div id="cz-custom-icon-preview" class="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 shadow-sm" style="background:linear-gradient(135deg, ${cm.iconGrad[0]}, ${cm.iconGrad[1]}); border:1px solid rgba(255,255,255,0.18);">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M4 14C4 9.58 7.58 6 12 6C16.42 6 20 9.58 20 14" stroke="${cm.iconFg}" stroke-width="2.1" stroke-linecap="round"/>
                <path d="M7.5 15.5C7.5 12.46 9.51 10 12 10C14.49 10 16.5 12.46 16.5 15.5" stroke="${cm.iconFg}" stroke-width="2" stroke-linecap="round"/>
                <circle cx="12" cy="17" r="2" fill="${cm.dotFg || cm.iconFg}"/>
              </svg>
            </div>
            <div class="min-w-0">
              <div class="text-[11px] font-semibold uppercase tracking-wider text-mut">Custom Colors (60-30-10)</div>
              <div class="text-[10px] text-mut">Syncs in-app logo, tab icon &amp; ferrofluid live</div>
            </div>
          </div>
          ${isCustom ? `<button type="button" onclick="window.SvaraCustomize.resetCustomToPreset('plum')" class="text-[11px] font-semibold text-[var(--accent)] hover:underline whitespace-nowrap shrink-0">Reset</button>` : ''}
        </div>
        <div class="cz-color-row">
          ${slots.map(s => `
            <label class="cz-color-slot">
              <span class="text-[10px] font-medium text-sec text-center">${s.label}</span>
              <input type="color" data-cz-picker="${s.role}" value="${c[s.role]}" aria-label="${s.label} color picker" oninput="window.SvaraCustomize.setCustomColor('${s.role}', this.value, true)" onchange="window.SvaraCustomize.setCustomColor('${s.role}', this.value, false)" />
              <input type="text" data-cz-hex="${s.role}" maxlength="7" value="${c[s.role]}" aria-label="${s.label} hex code" onchange="window.SvaraCustomize.setCustomColor('${s.role}', this.value, false)" />
            </label>
          `).join('')}
        </div>
        <div class="flex flex-wrap gap-1.5">
          ${CUSTOM_COMBOS.map(combo => `
            <button type="button" onclick="window.SvaraCustomize.applyCustomCombo('${combo.base}','${combo.secondary}','${combo.accent}')" class="cz-combo-chip">
              <span class="cz-combo-dots"><i style="background:${combo.base}"></i><i style="background:${combo.secondary}"></i><i style="background:${combo.accent}"></i></span>
              <span>${combo.name}</span>
            </button>
          `).join('')}
        </div>
      </div>
    `;
  }

  function renderDesignControlsHtml(opts = {}) {
    const playerOnly = Boolean(opts.playerOnly);
    const activeIcon = validIconStyle((root.state && root.state.appIcon) || 'plum');
    const isDark = root.document && root.document.documentElement.classList.contains('dark');
    return `
      <div class="space-y-4">
        <div class="space-y-2">
          <div class="flex items-center justify-between gap-2">
            <div class="text-[11px] font-semibold uppercase tracking-wider text-mut">Color &amp; Theme</div>
            <div class="cz-theme-seg" role="group" aria-label="Appearance mode">
              <button type="button" onclick="if(!document.documentElement.classList.contains('dark')){if(typeof window.svaraToggleTheme==='function'){window.svaraToggleTheme(this,event);}else{document.getElementById('btn-theme-toggle')?.click();}setTimeout(()=>window.SvaraCustomize.refreshOpenSheets(),40);}" class="cz-theme-seg-btn ${isDark ? 'is-active' : ''}" aria-pressed="${isDark ? 'true' : 'false'}">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>
                <span>Dark</span>
              </button>
              <button type="button" onclick="if(document.documentElement.classList.contains('dark')){if(typeof window.svaraToggleTheme==='function'){window.svaraToggleTheme(this,event);}else{document.getElementById('btn-theme-toggle')?.click();}setTimeout(()=>window.SvaraCustomize.refreshOpenSheets(),40);}" class="cz-theme-seg-btn ${!isDark ? 'is-active' : ''}" aria-pressed="${!isDark ? 'true' : 'false'}">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>
                <span>Light</span>
              </button>
            </div>
          </div>
          <div class="grid grid-cols-3 gap-2">
            ${renderPaletteSwatches(activeIcon)}
          </div>
          ${playerOnly ? '' : renderCustomColorsPanel(activeIcon)}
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
    CUSTOM_COMBOS,
    THEME_META,
    getPrefs,
    getCustomColors,
    setCustomColor,
    applyCustomCombo,
    resetCustomToPreset,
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
