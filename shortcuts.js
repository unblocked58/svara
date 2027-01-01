// Shared Svara Global Keyboard Shortcuts & Shortcuts Modal Controller
(function (root) {
  function toggleShortcutsModal() {
    const modal = document.getElementById('shortcuts-modal');
    if (modal) modal.classList.toggle('hidden');
  }
  root.toggleShortcutsModal = toggleShortcutsModal;

  ['btn-open-shortcuts', 'btn-open-shortcuts-side', 'btn-close-shortcuts'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('click', toggleShortcutsModal);
  });

  document.addEventListener('keydown', (e) => {
    if (typeof state !== 'undefined' && 'siteUnlocked' in state && !state.siteUnlocked) return;
    const tag = (e.target && e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || (e.target && e.target.isContentEditable)) {
      if (e.key === 'Escape') e.target.blur();
      return;
    }

    if (e.key === ' ') {
      e.preventDefault();
      if (typeof togglePlayPause === 'function') togglePlayPause();
    } else if (e.key === '/' || (e.key.toLowerCase() === 'k' && (e.ctrlKey || e.metaKey))) {
      e.preventDefault();
      const inp = document.getElementById('global-search-input');
      if (inp) inp.focus();
    } else if (e.key.toLowerCase() === 'n') {
      e.preventDefault();
      if (typeof playNext === 'function') playNext();
    } else if (e.key.toLowerCase() === 'p') {
      e.preventDefault();
      if (typeof playPrev === 'function') playPrev();
    } else if (e.key === '?') {
      toggleShortcutsModal();
    } else if (e.key === 'Escape') {
      document.getElementById('shortcuts-modal')?.classList.add('hidden');
      document.getElementById('mixer-modal')?.classList.add('hidden');
      document.getElementById('timer-modal')?.classList.add('hidden');
      if (typeof state !== 'undefined' && state.sidebarOpen && typeof toggleLeftSidebar === 'function') toggleLeftSidebar(false);
      if (typeof state !== 'undefined' && state.aiOpen && typeof toggleAiDrawer === 'function') toggleAiDrawer(false, { skipBtnAnim: true });
      if (root.SvaraFerrofluid && typeof root.SvaraFerrofluid.closeWebAod === 'function') {
        root.SvaraFerrofluid.closeWebAod();
      }
      if (typeof closeNowPlaying === 'function') closeNowPlaying();
      if (typeof closePlaylistModal === 'function') closePlaylistModal();
    } else if (e.key.toLowerCase() === 'j' || e.key === 'ArrowLeft') {
      if (typeof playPrev === 'function') playPrev();
    } else if (e.key.toLowerCase() === 'k' || e.key === 'ArrowRight') {
      if (typeof playNext === 'function') playNext();
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      if (typeof state !== 'undefined') {
        const delta = e.key === 'ArrowUp' ? 5 : -5;
        state.isMuted = false;
        state.volume = Math.max(0, Math.min(100, (Number(state.volume) || 0) + delta));
        if (typeof applyVolume === 'function') applyVolume();
        if (typeof updatePlayerUI === 'function') updatePlayerUI();
        if (typeof showToast === 'function') showToast(`Volume ${state.volume}%`);
      }
    } else if (e.key.toLowerCase() === 'f') {
      const np = document.getElementById('now-playing-modal');
      if (np && np.classList.contains('is-open') && typeof closeNowPlaying === 'function') closeNowPlaying();
      else if (typeof openNowPlaying === 'function') openNowPlaying();
    } else if (e.key.toLowerCase() === 'a') {
      if (root.SvaraFerrofluid) {
        const aodEl = document.getElementById('svara-web-aod');
        if (aodEl && aodEl.classList.contains('is-open') && typeof root.SvaraFerrofluid.closeWebAod === 'function') {
          root.SvaraFerrofluid.closeWebAod();
        } else if (typeof root.SvaraFerrofluid.openWebAod === 'function') {
          root.SvaraFerrofluid.openWebAod();
        }
      }
    } else if (e.key.toLowerCase() === 'l') {
      if (typeof toggleLike === 'function' && typeof getCurrentTrack === 'function') toggleLike(getCurrentTrack());
    } else if (e.key.toLowerCase() === 'm') {
      if (typeof state !== 'undefined') {
        state.isMuted = !state.isMuted;
        if (typeof applyVolume === 'function') applyVolume();
        if (typeof updatePlayerUI === 'function') updatePlayerUI();
      }
    } else if (e.key.toLowerCase() === 's') {
      if (typeof state !== 'undefined') {
        state.isShuffle = !state.isShuffle;
        if (typeof syncNativePlaybackModes === 'function') syncNativePlaybackModes();
        if (typeof updatePlayerUI === 'function') updatePlayerUI();
        if (typeof showToast === 'function') showToast(state.isShuffle ? 'Shuffle On' : 'Shuffle Off');
      }
    } else if (e.key.toLowerCase() === 'r') {
      if (typeof state !== 'undefined') {
        const modes = ['none', 'all', 'one'];
        state.repeatMode = modes[(modes.indexOf(state.repeatMode) + 1) % modes.length];
        if (typeof syncNativePlaybackModes === 'function') syncNativePlaybackModes();
        if (typeof updatePlayerUI === 'function') updatePlayerUI();
        if (typeof showToast === 'function') showToast(`Repeat: ${state.repeatMode}`);
      }
    } else if (e.key.toLowerCase() === 'q') {
      if (typeof toggleQueueDrawer === 'function') toggleQueueDrawer();
    } else if (/^[0-9]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const dur = (typeof getEffectiveDuration === 'function' && typeof getCurrentTrack === 'function'
        ? getEffectiveDuration(getCurrentTrack())
        : 0) || (typeof audioEl !== 'undefined' && audioEl && Number.isFinite(audioEl.duration) ? audioEl.duration : 0);
      if (dur > 0) {
        const target = (Number(e.key) / 10) * dur;
        if (typeof seekToSeconds === 'function') seekToSeconds(target);
        else if (typeof audioEl !== 'undefined' && audioEl && Number.isFinite(audioEl.duration)) audioEl.currentTime = target;
      }
    } else if (['h', 'g', 'b'].includes(e.key.toLowerCase())) {
      if (typeof state !== 'undefined') {
        const map = { h: 'home', g: 'languages', b: 'library' };
        state.view = map[e.key.toLowerCase()];
        if (typeof updateNavActive === 'function') updateNavActive();
        if (typeof renderCurrentView === 'function') renderCurrentView();
      }
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
