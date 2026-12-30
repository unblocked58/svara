/* =========================================================================
 * Svara Web Motion, Theme Transition & Micro-Interaction Controller
 * ========================================================================= */
(function () {
  const SPRING_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
  let lastViewSig = '';
  let lastTrackId = '';
  let lastPlayState = null;
  let scrollObserver = null;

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
  // 2. Staggered View Transition & Scroll-Triggered Reveal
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
          { duration: 340, delay: (batch++ % 6) * 24, easing: SPRING_EASE, fill: 'both' }
        );
      });
    }, { root: root || null, rootMargin: '0px 0px 48px 0px', threshold: 0.04 });
  }

  window.svaraAnimateViewEnter = function (container, sig) {
    if (!container) return;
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

  // -------------------------------------------------------------------------
  // 3. Player Micro-Interactions (Art Crossfade, Play Bounce, Ripples)
  // -------------------------------------------------------------------------
  window.svaraSyncPlayerMotion = function (track, isPlaying) {
    const playing = Boolean(isPlaying);
    const np = document.getElementById('now-playing-modal');
    const bar = document.querySelector('footer');
    if (np) {
      np.classList.toggle('is-playing', playing);
      np.classList.toggle('is-paused', !playing);
    }
    if (bar) bar.classList.toggle('is-playing', playing);

    if (lastPlayState !== playing) {
      lastPlayState = playing;
      ['btn-play-pause', 'btn-np-play-pause'].forEach((id) => {
        const b = document.getElementById(id);
        if (b) {
          runWaapi(
            b,
            [
              { transform: 'scale(0.88)' },
              { transform: 'scale(1.08)' },
              { transform: 'scale(1)' }
            ],
            { duration: 280, easing: SPRING_EASE }
          );
        }
      });
    }

    const nextId = track && track.id ? String(track.id) : '';
    if (nextId && nextId !== lastTrackId) {
      lastTrackId = nextId;
      ['player-art', 'np-art'].forEach((id) => {
        const img = document.getElementById(id);
        if (!img) return;
        img.classList.add('is-swapping');
        requestAnimationFrame(() => setTimeout(() => img.classList.remove('is-swapping'), 190));
      });
    }
  };

  function setupInteractiveRipples() {
    const selector = 'button, .album-card, .svara-carousel-card, .svara-track-row, .svara-search-album-card, .svara-artist-chip, .svara-chip-btn';
    document.addEventListener('pointerdown', (e) => {
      if (prefersReducedMotion()) return;
      const host = e.target && e.target.closest ? e.target.closest(selector) : null;
      if (!host || host.disabled) return;
      const rect = host.getBoundingClientRect();
      if (rect.width < 18 || rect.height < 18) return;

      const pos = getComputedStyle(host).position;
      if (pos === 'static') host.classList.add('svara-ripple-host');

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
        runWaapi(
          inp,
          [{ transform: 'scale(0.994)' }, { transform: 'scale(1)' }],
          { duration: 220, easing: SPRING_EASE }
        );
      });
    }
  }

  function setupNowPlayingSwipeDismiss() {
    const np = document.getElementById('now-playing-modal');
    const body = document.getElementById('np-body');
    if (!np || !body) return;

    let startY = 0;
    let startX = 0;
    let startTime = 0;
    let lastDy = 0;
    let eligible = false;
    let dragging = false;

    np.addEventListener('touchstart', (e) => {
      if (!np.classList.contains('is-open') || e.touches.length !== 1) return;
      if (e.target.closest('input[type="range"], #np-lyrics-scroll, button')) {
        eligible = false;
        return;
      }
      const inHeader = Boolean(e.target.closest('#np-header'));
      eligible = inHeader || body.scrollTop <= 2;
      if (!eligible) return;
      startY = e.touches[0].clientY;
      startX = e.touches[0].clientX;
      startTime = performance.now();
      lastDy = 0;
      dragging = false;
    }, { passive: true });

    np.addEventListener('touchmove', (e) => {
      if (!eligible || e.touches.length !== 1) return;
      const dy = e.touches[0].clientY - startY;
      const dx = e.touches[0].clientX - startX;
      if (!dragging) {
        if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 10) {
          eligible = false;
          return;
        }
        if (dy > 8) dragging = true;
        else return;
      }
      if (dy < 0) return;
      lastDy = dy;
      if (e.cancelable) e.preventDefault();
      const vh = window.innerHeight || 800;
      const progress = Math.min(1, dy / vh);
      np.classList.add('is-dragging');
      np.style.transform = `translate3d(0, ${dy}px, 0) scale(${1 - progress * 0.045})`;
      np.style.opacity = String(Math.max(0.45, 1 - progress * 0.55));
    }, { passive: false });

    const finishDismiss = () => {
      if (!eligible) return;
      eligible = false;
      const dt = Math.max(16, performance.now() - startTime);
      const velocity = lastDy / dt;
      if (!dragging) return;
      dragging = false;
      np.classList.remove('is-dragging');
      np.style.transform = '';
      np.style.opacity = '';
      if (lastDy > 110 || velocity > 0.45) {
        if (typeof window.closeNowPlaying === 'function') window.closeNowPlaying();
      }
    };

    np.addEventListener('touchend', finishDismiss, { passive: true });
    np.addEventListener('touchcancel', finishDismiss, { passive: true });
  }

  function initMotion() {
    setupScrollReveal();
    setupInteractiveRipples();
    setupSearchBarMotion();
    setupNowPlayingSwipeDismiss();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initMotion);
  } else {
    initMotion();
  }
})();
