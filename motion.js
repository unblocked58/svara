/* =========================================================================
 * Svara Web Motion, Theme Transition, FLIP Morph & Gesture Controller
 * ========================================================================= */
(function () {
  const SPRING_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
  const ambientCache = new Map();
  let lastAmbientUrl = '';
  let lastViewSig = '';
  let lastTrackId = '';
  let lastPlayState = null;
  let pendingSkipDir = 0; // -1 prev, +1 next, 0 neutral
  let scrollObserver = null;

  const DEFAULT_DARK_RGB = [116, 181, 135];
  const DEFAULT_LIGHT_RGB = [74, 124, 89];

  function prefersReducedMotion() {
    try {
      return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (_) {
      return false;
    }
  }

  function runWaapi(el, keyframes, opts) {
    if (!el || typeof el.animate !== 'function' || prefersReducedMotion()) return null;
    try {
      return el.animate(keyframes, opts);
    } catch (_) {
      return null;
    }
  }

  // -------------------------------------------------------------------------
  // 1. Signature Light <-> Dark Circular View Transition + Icon Morph
  // -------------------------------------------------------------------------
  window.svaraRunThemeTransition = function (applyChangeFn, sourceEl, ev) {
    const toggleBtn = document.getElementById('btn-theme-toggle');
    const anchor = (sourceEl && sourceEl.getBoundingClientRect) ? sourceEl : toggleBtn;

    let x = window.innerWidth - 96;
    let y = 32;
    if (ev && typeof ev.clientX === 'number' && typeof ev.clientY === 'number' && (ev.clientX !== 0 || ev.clientY !== 0)) {
      x = ev.clientX;
      y = ev.clientY;
    } else if (anchor) {
      const r = anchor.getBoundingClientRect();
      if (r.width > 0 || r.height > 0) {
        x = r.left + r.width / 2;
        y = r.top + r.height / 2;
      }
    }

    if (toggleBtn) {
      toggleBtn.classList.remove('is-switching');
      void toggleBtn.offsetWidth;
      toggleBtn.classList.add('is-switching');
      clearTimeout(window._svaraThemeIconTimer);
      window._svaraThemeIconTimer = setTimeout(() => {
        toggleBtn.classList.remove('is-switching');
      }, 600);
    }

    const canViewTransition =
      typeof document.startViewTransition === 'function' &&
      !prefersReducedMotion();

    if (!canViewTransition) {
      document.documentElement.classList.add('theme-transitioning');
      if (typeof applyChangeFn === 'function') applyChangeFn();
      clearTimeout(window._svaraThemeFallbackTimer);
      window._svaraThemeFallbackTimer = setTimeout(() => {
        document.documentElement.classList.remove('theme-transitioning');
      }, 480);
      return;
    }

    const endRadius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y)
    );

    let vt;
    try {
      vt = document.startViewTransition(() => {
        if (typeof applyChangeFn === 'function') applyChangeFn();
      });
    } catch (_) {
      if (typeof applyChangeFn === 'function') applyChangeFn();
      return;
    }

    if (vt && vt.ready && typeof document.documentElement.animate === 'function') {
      vt.ready.then(() => {
        document.documentElement.animate(
          {
            clipPath: [
              `circle(0px at ${x}px ${y}px)`,
              `circle(${Math.ceil(endRadius)}px at ${x}px ${y}px)`
            ]
          },
          {
            duration: 540,
            easing: SPRING_EASE,
            pseudoElement: '::view-transition-new(root)'
          }
        );
      }).catch(() => {});
    }
  };

  // -------------------------------------------------------------------------
  // 2. Dynamic Cover-Art Ambient Color Extraction
  // -------------------------------------------------------------------------
  function rgbToStr(rgb) {
    return `${Math.round(rgb[0])}, ${Math.round(rgb[1])}, ${Math.round(rgb[2])}`;
  }

  function applyAmbientRgb(rgb) {
    const dark = document.documentElement.classList.contains('dark');
    const base = dark ? DEFAULT_DARK_RGB : DEFAULT_LIGHT_RGB;
    const t = 0.42;
    const mixed = [
      base[0] + (rgb[0] - base[0]) * t,
      base[1] + (rgb[1] - base[1]) * t,
      base[2] + (rgb[2] - base[2]) * t
    ];
    document.documentElement.style.setProperty('--ambient-rgb', rgbToStr(mixed));
    if (window.SvaraFerrofluid && typeof window.SvaraFerrofluid.syncTheme === 'function') {
      window.SvaraFerrofluid.syncTheme();
    }
  }

  function resetAmbientRgb() {
    const dark = document.documentElement.classList.contains('dark');
    document.documentElement.style.setProperty('--ambient-rgb', rgbToStr(dark ? DEFAULT_DARK_RGB : DEFAULT_LIGHT_RGB));
    if (window.SvaraFerrofluid && typeof window.SvaraFerrofluid.syncTheme === 'function') {
      window.SvaraFerrofluid.syncTheme();
    }
  }

  window.svaraSyncAmbient = function (track, isPlaying) {
    const np = document.getElementById('now-playing-modal');
    const bar = document.querySelector('footer');
    const playing = Boolean(isPlaying);
    if (np) {
      np.classList.toggle('is-playing', playing);
      np.classList.toggle('is-paused', !playing);
    }
    if (bar) bar.classList.toggle('is-playing', playing);

    const artUrl = (track && track.art && !String(track.art).startsWith('data:image/svg'))
      ? String(track.art)
      : '';
    if (!artUrl) {
      lastAmbientUrl = '';
      resetAmbientRgb();
      return;
    }
    if (artUrl === lastAmbientUrl) return;
    lastAmbientUrl = artUrl;

    const cached = ambientCache.get(artUrl);
    if (cached) {
      applyAmbientRgb(cached);
      return;
    }

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 20;
        canvas.height = 20;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, 20, 20);
        const d = ctx.getImageData(0, 0, 20, 20).data;
        let best = null;
        let bestScore = -1;
        let rS = 0, gS = 0, bS = 0, n = 0;
        for (let i = 0; i < d.length; i += 4) {
          if (d[i + 3] < 180) continue;
          const r = d[i], g = d[i + 1], b = d[i + 2];
          rS += r; gS += g; bS += b; n += 1;
          const max = Math.max(r, g, b), min = Math.min(r, g, b);
          const score = (max - min) * (1 - Math.abs(((max + min) / 510) - 0.5));
          if (score > bestScore && max > 35 && min < 225) {
            bestScore = score;
            best = [r, g, b];
          }
        }
        if (n) {
          const picked = best || [rS / n, gS / n, bS / n];
          ambientCache.set(artUrl, picked);
          if (ambientCache.size > 40) ambientCache.delete(ambientCache.keys().next().value);
          if (lastAmbientUrl === artUrl) applyAmbientRgb(picked);
        }
      } catch (_) {}
    };
    img.src = artUrl;
  };

  // -------------------------------------------------------------------------
  // 3. Shared-Element Album Art Morph (Mini Player <-> Now Playing)
  // -------------------------------------------------------------------------
  window.svaraMorphArtToNowPlaying = function (opening) {
    if (prefersReducedMotion()) return;
    const mini = document.getElementById('player-art');
    const full = document.getElementById('np-art');
    if (!mini || !full || !mini.src) return;
    const srcEl = opening ? mini : full;
    const dstEl = opening ? full : mini;
    const modal = document.getElementById('now-playing-modal');
    const sRect = srcEl.getBoundingClientRect();
    const dRect = dstEl.getBoundingClientRect();
    if (!sRect.width || !sRect.height || !dRect.width || !dRect.height) return;

    const modalOffsetY = (opening && modal) ? Math.max(0, modal.getBoundingClientRect().top) : 0;
    const finalDstTop = dRect.top - modalOffsetY;

    const ghost = document.createElement('img');
    ghost.src = full.src || mini.src;
    ghost.alt = '';
    ghost.className = 'svara-art-morph-ghost';
    ghost.style.left = `${sRect.left}px`;
    ghost.style.top = `${sRect.top}px`;
    ghost.style.width = `${sRect.width}px`;
    ghost.style.height = `${sRect.height}px`;
    ghost.style.borderRadius = opening ? '12px' : '24px';
    document.body.appendChild(ghost);

    const dx = (dRect.left + dRect.width / 2) - (sRect.left + sRect.width / 2);
    const dy = (finalDstTop + dRect.height / 2) - (sRect.top + sRect.height / 2);
    const sx = dRect.width / sRect.width;
    const sy = dRect.height / sRect.height;

    const anim = runWaapi(
      ghost,
      [
        { transform: 'translate3d(0, 0, 0) scale(1, 1)', borderRadius: opening ? '12px' : '24px', opacity: 0.96 },
        { transform: `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`, borderRadius: opening ? '24px' : '12px', opacity: 0.15 }
      ],
      { duration: 390, easing: SPRING_EASE, fill: 'forwards' }
    );
    if (anim) anim.onfinish = () => ghost.remove();
    else ghost.remove();
  };

  // -------------------------------------------------------------------------
  // 4. Song-Switch Directional Slide & Play/Pause Dual-Icon Morph
  // -------------------------------------------------------------------------
  window.svaraSetSkipDirection = function (dir) {
    pendingSkipDir = dir > 0 ? 1 : (dir < 0 ? -1 : 0);
  };

  window.svaraSetPlayPauseMorph = function (isPlaying) {
    const playing = Boolean(isPlaying);
    ['btn-play-pause', 'btn-np-play-pause'].forEach((id) => {
      const btn = document.getElementById(id);
      if (!btn) return;
      btn.setAttribute('data-playing', playing ? 'true' : 'false');
      btn.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    });
  };

  window.svaraSyncPlayerMotion = function (track, isPlaying) {
    const playing = Boolean(isPlaying);
    window.svaraSetPlayPauseMorph(playing);
    window.svaraSyncAmbient(track, playing);

    if (lastPlayState !== playing) {
      lastPlayState = playing;
      ['btn-play-pause', 'btn-np-play-pause'].forEach((id) => {
        const b = document.getElementById(id);
        if (b) {
          runWaapi(
            b,
            [{ transform: 'scale(0.88)' }, { transform: 'scale(1.08)' }, { transform: 'scale(1)' }],
            { duration: 280, easing: SPRING_EASE }
          );
        }
      });
    }

    const nextId = track && track.id ? String(track.id) : '';
    if (nextId && nextId !== lastTrackId) {
      lastTrackId = nextId;
      const offsetPx = pendingSkipDir < 0 ? -24 : (pendingSkipDir > 0 ? 24 : 0);
      pendingSkipDir = 0;

      ['player-art', 'np-art'].forEach((id) => {
        const img = document.getElementById(id);
        if (!img) return;
        img.classList.add('is-swapping');
        requestAnimationFrame(() => setTimeout(() => img.classList.remove('is-swapping'), 180));
      });

      if (offsetPx !== 0) {
        ['player-title', 'player-artist', 'np-title', 'np-artist'].forEach((id) => {
          const el = document.getElementById(id);
          if (el) {
            runWaapi(
              el,
              [
                { opacity: 0.25, transform: `translate3d(${offsetPx}px, 0, 0)` },
                { opacity: 1, transform: 'translate3d(0, 0, 0)' }
              ],
              { duration: 280, easing: SPRING_EASE }
            );
          }
        });
      }
    }
  };

  // -------------------------------------------------------------------------
  // 5. Synced Lyrics Focus + Sliding Tab Indicator + Top Progress Bar
  // -------------------------------------------------------------------------
  window.svaraUpdateLyricFocus = function (idx) {
    document.querySelectorAll('#lyrics-scroll, #np-lyrics-scroll').forEach((scroller) => {
      scroller.classList.toggle('has-active-lyric', idx >= 0);
      scroller.querySelectorAll('.lyric-line').forEach((el) => {
        const i = Number(el.dataset.idx);
        const near = idx >= 0 && Math.abs(i - idx) === 1;
        el.classList.toggle('is-near', near);
      });
    });
  };

  window.svaraSetTopLoading = function (active) {
    let bar = document.getElementById('svara-top-progress');
    if (!bar && active) {
      bar = document.createElement('div');
      bar.id = 'svara-top-progress';
      bar.setAttribute('aria-hidden', 'true');
      document.body.appendChild(bar);
    }
    if (bar) bar.classList.toggle('is-active', Boolean(active));
  };

  // FLIP slide transition when active nav/tab/chip shifts
  const prevTabRects = new Map();
  window.svaraTrackActiveFlip = function (groupKey, activeEl) {
    if (!activeEl || prefersReducedMotion()) return;
    if (activeEl.matches && activeEl.matches('.bnav-btn, .nav-btn, .nav-btn-mobile')) return;
    if (typeof activeEl.getAnimations === 'function') {
      activeEl.getAnimations().forEach(a => { try { a.cancel(); } catch (_) {} });
    }
    const nextRect = activeEl.getBoundingClientRect();
    if (!nextRect.width) return;
    const prev = prevTabRects.get(groupKey);
    prevTabRects.set(groupKey, nextRect);
    if (!prev || prev === nextRect) return;
    runWaapi(
      activeEl,
      [
        { opacity: 0.72, transform: 'scale(0.97)' },
        { opacity: 1, transform: 'scale(1)' }
      ],
      { duration: 220, easing: SPRING_EASE }
    );
  };

  // -------------------------------------------------------------------------
  // 6. Staggered View Entrance, Scroll Reveal, Ripples, Seekbar Pill & 3D Tilt
  // -------------------------------------------------------------------------
  function setupScrollReveal() {
    if (prefersReducedMotion() || typeof IntersectionObserver === 'undefined') return;
    const root = document.getElementById('main-scroll');
    scrollObserver = new IntersectionObserver((entries) => {
      let batch = 0;
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const el = entry.target;
        scrollObserver.unobserve(el);
        el.classList.remove('svara-scroll-reveal');
        runWaapi(
          el,
          [
            { opacity: 0, transform: 'translate3d(0, 14px, 0) scale(0.985)' },
            { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' }
          ],
          { duration: 340, delay: (batch++ % 6) * 22, easing: SPRING_EASE, fill: 'both' }
        );
      });
    }, { root: root || null, rootMargin: '0px 0px 48px 0px', threshold: 0.04 });
  }

  window.svaraAnimateViewEnter = function (container, sig) {
    if (!container) return;
    const activeTab = container.querySelector('.calm-album-tab.is-active');
    if (activeTab) window.svaraTrackActiveFlip('album-tab', activeTab);

    const key = String(sig || '');
    if (key && key === lastViewSig) return;
    lastViewSig = key;

    if (prefersReducedMotion()) return;

    const candidates = container.querySelectorAll(
      'section, .svara-carousel-card, .album-card, .svara-search-album-card, .svara-artist-chip, .svara-track-row'
    );
    let idx = 0;
    candidates.forEach((el) => {
      if (idx <= 16) {
        el.classList.remove('svara-scroll-reveal');
        runWaapi(
          el,
          [
            { opacity: 0, transform: 'translate3d(0, 14px, 0) scale(0.985)' },
            { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' }
          ],
          { duration: 360, delay: idx * 20, easing: SPRING_EASE, fill: 'both' }
        );
      } else if (scrollObserver) {
        el.classList.add('svara-scroll-reveal');
        scrollObserver.observe(el);
      }
      idx += 1;
    });
  };

  window.svaraAnimateInsert = function (target, opts = {}) {
    if (!target || prefersReducedMotion()) return;
    const selector = opts.selector || '.svara-search-album-card, .svara-artist-chip, .svara-track-row, .svara-chip-btn';
    const items = (target.matches && target.matches(selector))
      ? [target]
      : Array.from(target.querySelectorAll(selector));
    const list = items.length ? items : [target];
    const step = Number(opts.stepMs) || 24;
    const duration = Number(opts.durationMs) || 320;
    list.slice(0, 18).forEach((el, idx) => {
      runWaapi(
        el,
        [
          { opacity: 0, transform: 'translate3d(0, 12px, 0) scale(0.975)' },
          { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' }
        ],
        { duration, delay: idx * step, easing: SPRING_EASE, fill: 'both' }
      );
    });
  };

  window.svaraAnimateRemove = function (target, opts = {}) {
    if (!target || prefersReducedMotion()) return;
    const selector = opts.selector || '.svara-search-album-card, .svara-artist-chip, .svara-track-row, .svara-chip-btn';
    const items = (target.matches && target.matches(selector))
      ? [target]
      : Array.from(target.querySelectorAll(selector));
    const list = items.length ? items : [target];
    const duration = Number(opts.durationMs) || 220;
    list.forEach((el) => {
      runWaapi(
        el,
        [
          { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
          { opacity: 0, transform: 'translate3d(0, 12px, 0) scale(0.975)' }
        ],
        { duration, easing: SPRING_EASE }
      );
    });
  };

  function setupSearchInteractions() {
    const inp = document.getElementById('global-search-input');
    const results = document.getElementById('search-suggestions');
    if (!inp) return;
    let debounceTimer = null;
    inp.addEventListener('input', (e) => {
      const val = e.target.value;
      clearTimeout(debounceTimer);
      if (!val) {
        if (results) results.classList.add('hidden');
        return;
      }
      debounceTimer = setTimeout(() => {
        if (typeof window.runSearch === 'function') {
          window.runSearch(val, { recordHistory: false });
        }
        if (results) results.classList.remove('hidden');
      }, 300);
    }, { passive: true });
  }

  function setupInteractiveRipples() {
    const selector = 'button, .album-card, .svara-carousel-card, .svara-track-row, .svara-search-album-card, .svara-artist-chip, .svara-chip-btn';
    const posStaticCache = new WeakMap();
    document.addEventListener('pointerdown', (e) => {
      if (prefersReducedMotion()) return;
      const host = e.target && e.target.closest ? e.target.closest(selector) : null;
      if (!host || host.disabled) return;
      const rect = host.getBoundingClientRect();
      if (rect.width < 18 || rect.height < 18) return;

      let needsHost = posStaticCache.get(host);
      if (needsHost === undefined) {
        needsHost = getComputedStyle(host).position === 'static';
        posStaticCache.set(host, needsHost);
      }
      if (needsHost) host.classList.add('svara-ripple-host');

      const ripple = document.createElement('span');
      ripple.className = 'svara-ripple';
      const size = Math.max(rect.width, rect.height) * 1.4;
      ripple.style.width = `${size}px`;
      ripple.style.height = `${size}px`;
      ripple.style.left = `${e.clientX - rect.left}px`;
      ripple.style.top = `${e.clientY - rect.top}px`;
      host.appendChild(ripple);

      const anim = runWaapi(
        ripple,
        [
          { transform: 'translate(-50%, -50%) scale(0)', opacity: 0.85 },
          { transform: 'translate(-50%, -50%) scale(1.08)', opacity: 0 }
        ],
        { duration: 460, easing: SPRING_EASE, fill: 'forwards' }
      );
      if (anim) anim.onfinish = () => ripple.remove();
      else setTimeout(() => ripple.remove(), 480);
    }, { passive: true });
  }

  function setupDesktopCardTilt() {
    if (prefersReducedMotion() || !window.matchMedia || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    let activeCard = null;
    let tiltRaf = null;
    let lastEv = null;
    document.addEventListener('pointermove', (e) => {
      lastEv = e;
      if (tiltRaf) return;
      tiltRaf = requestAnimationFrame(() => {
        tiltRaf = null;
        const ev = lastEv;
        if (!ev) return;
        const card = ev.target && ev.target.closest ? ev.target.closest('.svara-carousel-card, .album-card') : null;
        if (activeCard && activeCard !== card) {
          activeCard.style.transform = '';
          activeCard = null;
        }
        if (!card) return;
        activeCard = card;
        const r = card.getBoundingClientRect();
        if (!r.width || !r.height) return;
        const px = (ev.clientX - r.left) / r.width - 0.5;
        const py = (ev.clientY - r.top) / r.height - 0.5;
        card.style.transform = `perspective(700px) translate3d(0, -3px, 0) rotateX(${(-py * 6).toFixed(2)}deg) rotateY(${(px * 6).toFixed(2)}deg)`;
      });
    }, { passive: true });
    document.addEventListener('pointerout', (e) => {
      if (activeCard && !activeCard.contains(e.relatedTarget)) {
        activeCard.style.transform = '';
        activeCard = null;
      }
    }, { passive: true });
  }

  function setupSeekbarPreview(sliderId, previewId) {
    const slider = document.getElementById(sliderId);
    if (!slider) return;
    let preview = document.getElementById(previewId);
    if (!preview && slider.parentElement) {
      slider.parentElement.classList.add(sliderId === 'seek-slider' ? 'mini-seek-wrap' : 'np-seek-wrap');
      preview = document.createElement('div');
      preview.id = previewId;
      preview.textContent = '0:00';
      slider.parentElement.appendChild(preview);
    }
    if (!preview) return;

    let cachedW = 200;
    let cachedPillW = 42;
    let cachedLeft = 0;
    const measureLayout = () => {
      cachedW = slider.offsetWidth || 200;
      cachedPillW = preview.offsetWidth || 42;
      cachedLeft = slider.offsetLeft || 0;
    };

    const update = (rawPct) => {
      const pct = Math.max(0, Math.min(100, Number(rawPct) || 0));
      const track = (typeof window.getCurrentTrack === 'function') ? window.getCurrentTrack() : null;
      const aEl = typeof window.audioEl !== 'undefined' ? window.audioEl : null;
      const total = (track && Number(track.durationSec) > 0)
        ? Number(track.durationSec)
        : (aEl && Number.isFinite(aEl.duration) ? aEl.duration : 0);
      const sec = total > 0 ? (pct / 100) * total : 0;
      const mins = Math.floor(sec / 60);
      const secs = Math.floor(sec % 60);
      preview.textContent = `${mins}:${String(secs).padStart(2, '0')}`;
      const x = cachedLeft + Math.max(0, Math.min(cachedW - cachedPillW, (pct / 100) * cachedW - cachedPillW / 2));
      preview.style.setProperty('--seek-x', `${x.toFixed(1)}px`);
    };

    const show = () => {
      slider.classList.add('is-scrubbing');
      preview.classList.add('is-visible');
      measureLayout();
      update(slider.value);
    };
    const hide = () => {
      slider.classList.remove('is-scrubbing');
      preview.classList.remove('is-visible');
    };
    slider.addEventListener('pointerdown', show, { passive: true });
    slider.addEventListener('touchstart', show, { passive: true });
    slider.addEventListener('input', () => { preview.classList.add('is-visible'); update(slider.value); }, { passive: true });
    slider.addEventListener('pointerup', hide, { passive: true });
    slider.addEventListener('pointercancel', hide, { passive: true });
    slider.addEventListener('touchend', hide, { passive: true });
  }

  // -------------------------------------------------------------------------
  // 7. Double-Tap to Like on Track Rows & Album Art (GPU-composited heart burst)
  // -------------------------------------------------------------------------
  function setupDoubleTapToLike() {
    const lastTap = new Map();
    const heartLayer = document.createElement('div');
    heartLayer.id = 'svara-heart-burst';
    heartLayer.style.cssText = 'position:fixed;pointer-events:none;z-index:60;inset:0;';
    document.body.appendChild(heartLayer);

    function burstHeart(cx, cy) {
      const heart = document.createElement('div');
      heart.textContent = '♥';
      heart.style.cssText = 'position:fixed;left:' + cx + 'px;top:' + cy + 'px;font-size:32px;line-height:1;color:var(--warm,#D98E70);filter:drop-shadow(0 2px 6px rgba(0,0,0,0.45));will-change:transform,opacity;user-select:none;';
      heartLayer.appendChild(heart);
      const anim = runWaapi(
        heart,
        [
          { transform: 'translate3d(-50%,-50%,0) scale(0.6)', opacity: 0.95 },
          { transform: 'translate3d(-50%,-110px,0) scale(1.35)', opacity: 0 }
        ],
        { duration: 560, easing: 'cubic-bezier(0.22,1,0.36,1)' }
      );
      if (anim) anim.onfinish = () => heart.remove();
      else setTimeout(() => heart.remove(), 580);
    }

    document.addEventListener('touchend', (e) => {
      if (e.touches.length > 0) return;
      const host = e.target && e.target.closest ? e.target.closest('.svara-track-row, .album-card, .svara-carousel-card') : null;
      if (!host) return;
      const now = performance.now();
      const prev = lastTap.get(host) || 0;
      if (now - prev < 320) {
        lastTap.delete(host);
        burstHeart(e.changedTouches[0].clientX, e.changedTouches[0].clientY);
        const likeBtn = host.querySelector('button[data-like-track-id], [data-like-track-id]');
        if (likeBtn && typeof likeBtn.click === 'function') likeBtn.click();
        else {
          const anyLike = host.querySelector('button[title="Like"]');
          if (anyLike && typeof anyLike.click === 'function') anyLike.click();
        }
        e.preventDefault();
        return;
      }
      lastTap.set(host, now);
      setTimeout(() => lastTap.delete(host), 400);
    }, { passive: false });
  }

  function setupBottomPlayerSwipe() {
    const bar = document.querySelector('footer');
    if (!bar) return;
    let sx = 0, sy = 0, st = 0, ldx = 0, ldy = 0, axis = '', drag = false, moveRaf = null, pendingTransform = '';
    bar.addEventListener('touchstart', (e) => {
      if (e.target.closest('button, input, a') || e.touches.length !== 1) return;
      sx = e.touches[0].clientX;
      sy = e.touches[0].clientY;
      st = performance.now();
      ldx = 0; ldy = 0; axis = ''; drag = false; pendingTransform = '';
    }, { passive: true });
    bar.addEventListener('touchmove', (e) => {
      if (!st || e.touches.length !== 1) return;
      const dx = e.touches[0].clientX - sx;
      const dy = e.touches[0].clientY - sy;
      if (!axis) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      }
      if (axis === 'x') {
        drag = true; ldx = dx;
        pendingTransform = `translate3d(${Math.max(-72, Math.min(72, dx * 0.6))}px, 0, 0)`;
      } else if (dy < -10) {
        drag = true; ldy = dy;
        pendingTransform = `translate3d(0, ${Math.max(-44, dy * 0.4)}px, 0)`;
      } else {
        return;
      }
      if (!moveRaf) {
        moveRaf = requestAnimationFrame(() => {
          moveRaf = null;
          if (drag && pendingTransform) bar.style.transform = pendingTransform;
        });
      }
    }, { passive: true });
    const end = () => {
      if (moveRaf) { cancelAnimationFrame(moveRaf); moveRaf = null; }
      if (!st) return;
      const dt = Math.max(16, performance.now() - st);
      st = 0;
      if (!drag) return;
      drag = false;
      pendingTransform = '';
      bar.style.transform = '';
      if (axis === 'x' && (Math.abs(ldx) > 54 || Math.abs(ldx) / dt > 0.4)) {
        if (ldx < 0 && typeof window.playNext === 'function') window.playNext();
        else if (ldx > 0 && typeof window.playPrev === 'function') window.playPrev();
      } else if (axis === 'y' && (-ldy > 46 || (-ldy / dt) > 0.38)) {
        if (typeof window.openNowPlaying === 'function') window.openNowPlaying();
      }
    };
    bar.addEventListener('touchend', end, { passive: true });
    bar.addEventListener('touchcancel', end, { passive: true });
  }

  function setupSearchBarMotion() {
    const inp = document.getElementById('global-search-input');
    const clr = document.getElementById('btn-clear-search');
    if (clr && typeof MutationObserver !== 'undefined') {
      let wasHidden = clr.classList.contains('hidden');
      const mo = new MutationObserver(() => {
        const isHidden = clr.classList.contains('hidden');
        if (wasHidden && !isHidden) {
          runWaapi(
            clr,
            [
              { opacity: 0, transform: 'translateY(-50%) scale(0.55) rotate(-35deg)' },
              { opacity: 1, transform: 'translateY(-50%) scale(1) rotate(0deg)' }
            ],
            { duration: 240, easing: SPRING_EASE }
          );
        }
        wasHidden = isHidden;
      });
      mo.observe(clr, { attributes: true, attributeFilter: ['class'] });
    }
    if (inp) {
      inp.addEventListener('focus', () => {
        runWaapi(inp, [{ transform: 'scale(0.994)' }, { transform: 'scale(1)' }], { duration: 220, easing: SPRING_EASE });
      });
    }
  }

  function setupNowPlayingSwipeDismiss() {
    const np = document.getElementById('now-playing-modal');
    const body = document.getElementById('np-body');
    if (!np || !body) return;
    let startY = 0, startX = 0, startTime = 0, lastDy = 0, eligible = false, dragging = false, npMoveRaf = null, cachedVh = 800;
    np.addEventListener('touchstart', (e) => {
      if (!np.classList.contains('is-open') || e.touches.length !== 1) return;
      if (e.target.closest('input[type="range"], #np-lyrics-scroll, button')) { eligible = false; return; }
      const inHeader = Boolean(e.target.closest('#np-header'));
      eligible = inHeader || body.scrollTop <= 2;
      if (!eligible) return;
      startY = e.touches[0].clientY; startX = e.touches[0].clientX;
      startTime = performance.now(); lastDy = 0; dragging = false;
      cachedVh = window.innerHeight || 800;
    }, { passive: true });
    np.addEventListener('touchmove', (e) => {
      if (!eligible || e.touches.length !== 1) return;
      const dy = e.touches[0].clientY - startY;
      const dx = e.touches[0].clientX - startX;
      if (!dragging) {
        if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 10) { eligible = false; return; }
        if (dy > 8) dragging = true; else return;
      }
      if (dy < 0) return;
      lastDy = dy;
      if (e.cancelable) e.preventDefault();
      if (!npMoveRaf) {
        npMoveRaf = requestAnimationFrame(() => {
          npMoveRaf = null;
          if (!dragging) return;
          const progress = Math.min(1, lastDy / cachedVh);
          np.classList.add('is-dragging');
          np.style.transform = `translate3d(0, ${lastDy}px, 0) scale(${1 - progress * 0.045})`;
          np.style.opacity = String(Math.max(0.45, 1 - progress * 0.55));
        });
      }
    }, { passive: false });
    const finishDismiss = () => {
      if (npMoveRaf) { cancelAnimationFrame(npMoveRaf); npMoveRaf = null; }
      if (!eligible) return;
      eligible = false;
      const dt = Math.max(16, performance.now() - startTime);
      if (!dragging) return;
      dragging = false;
      np.classList.remove('is-dragging');
      np.style.transform = '';
      np.style.opacity = '';
      if (lastDy > 110 || lastDy / dt > 0.45) {
        if (typeof window.closeNowPlaying === 'function') window.closeNowPlaying();
      }
    };
    np.addEventListener('touchend', finishDismiss, { passive: true });
    np.addEventListener('touchcancel', finishDismiss, { passive: true });
  }

  function setupNowPlayingHorizontalSwipe() {
    const np = document.getElementById('now-playing-modal');
    if (!np) return;
    let startX = 0, startY = 0, startTime = 0, lastDx = 0, eligible = false, swiping = false, hRaf = null;
    const getTargetEl = () => np.querySelector('#np-art-wrap, .np-art-wrap, #np-cover-img, .np-cover-stage') || document.getElementById('np-body');
    let targetEl = null;

    np.addEventListener('touchstart', (e) => {
      if (!np.classList.contains('is-open') || e.touches.length !== 1) return;
      if (e.target.closest('input[type="range"], button, #np-lyrics-scroll, #np-queue-list, #np-header')) {
        eligible = false;
        return;
      }
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      startTime = performance.now();
      lastDx = 0;
      swiping = false;
      eligible = true;
      targetEl = getTargetEl();
    }, { passive: true });

    np.addEventListener('touchmove', (e) => {
      if (!eligible || e.touches.length !== 1) return;
      const dx = e.touches[0].clientX - startX;
      const dy = e.touches[0].clientY - startY;
      if (!swiping) {
        if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 10) {
          eligible = false;
          return;
        }
        if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.2) {
          swiping = true;
        } else {
          return;
        }
      }
      lastDx = dx;
      if (e.cancelable) e.preventDefault();
      if (!hRaf && targetEl) {
        hRaf = requestAnimationFrame(() => {
          hRaf = null;
          if (!swiping || !targetEl) return;
          const clamped = Math.max(-140, Math.min(140, lastDx * 0.65));
          targetEl.style.transition = 'none';
          targetEl.style.transform = `translate3d(${clamped}px, 0, 0)`;
          targetEl.style.opacity = String(Math.max(0.55, 1 - Math.abs(clamped) / 320));
        });
      }
    }, { passive: false });

    const finishSwipe = () => {
      if (hRaf) { cancelAnimationFrame(hRaf); hRaf = null; }
      if (!eligible) return;
      eligible = false;
      const dt = Math.max(16, performance.now() - startTime);
      const velocity = lastDx / dt;
      if (targetEl) {
        targetEl.style.transition = 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease';
        targetEl.style.transform = '';
        targetEl.style.opacity = '';
      }
      if (!swiping) return;
      swiping = false;
      if (lastDx < -65 || velocity < -0.4) {
        try { if (navigator.vibrate) navigator.vibrate(10); } catch (_) {}
        if (typeof window.playNext === 'function') window.playNext();
      } else if (lastDx > 65 || velocity > 0.4) {
        try { if (navigator.vibrate) navigator.vibrate(10); } catch (_) {}
        if (typeof window.playPrev === 'function') window.playPrev();
      }
    };

    np.addEventListener('touchend', finishSwipe, { passive: true });
    np.addEventListener('touchcancel', finishSwipe, { passive: true });
  }

  function initMotion() {
    resetAmbientRgb();
    setupScrollReveal();
    setupInteractiveRipples();
    setupDesktopCardTilt();
    setupDoubleTapToLike();
    setupSearchInteractions();
    setupSearchBarMotion();
    setupSeekbarPreview('np-seek-slider', 'np-seek-preview');
    setupSeekbarPreview('seek-slider', 'seek-preview');
    setupBottomPlayerSwipe();
    setupNowPlayingSwipeDismiss();
    setupNowPlayingHorizontalSwipe();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initMotion);
  } else {
    initMotion();
  }
})();
