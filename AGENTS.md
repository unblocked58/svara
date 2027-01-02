# Svara Web PWA (`projects/svara-unblocked58/AGENTS.md`)

## Module Structure & Load Order
- **Styles**: `tokens.css` (3-layer tokens) -> `tailwind.css` (precompiled static CSS) -> `styles.css` -> `motion.css` -> `ferrofluid.css` -> `pro-features.css` -> `customize.css` -> `party-mode.css`.
- **Scripts**:
  - `catalog-data.js` (`HERO_BANNER_IMG`, `DEFAULT_ART`, `LANGUAGES`) loads **before** the main inline `<script>` in `index.html`.
  - Feature modules (`community-albums.js`, `albums.js`, `pro-features.js`, `beta-ai.js`, `customize.js`, `ferrofluid.js`, `elastic-search.js`, `smart-search.js`, `party-mode.js`) load in `<head>` or before initialization.
  - `shortcuts.js` (`toggleShortcutsModal`, `keydown` bindings) loads at the end of `<body>` after app state/player functions exist.
  - `motion.js` includes `setupDoubleTapToLike()` (double-tap heart burst on track rows/album cards) called from `initMotion()`.
- **Offline Cache (`sw.js`)**: Any new `.css` or `.js` asset added to `index.html` must be added to `SHELL_ASSETS` and `SVARA_SW_CACHE` must be bumped. Also bump the `?v=` query string on any modified CSS/JS asset in `index.html` so browsers download fresh assets instead of stale cached copies.
- **Legacy Snapshot**: Leave `i-206a3ce4a66db29f7b12f0ce/` untouched.

## Design & Performance Guardrails
- Follow the **Calm Acoustic Sanctuary** 3-layer token system (`#0C0F0E`, `#74B587`, `#D98E70`, `Plus Jakarta Sans` + `Inter` + `JetBrains Mono`) in both `index.html` and `admin.html` (also keep `projects/svara-yt-worker/admin-ui.js` aligned).
- Preserve all 5 theme presets (`plum`, `sage`, `midnight`, `ocean`, `cream`) plus custom 60-30-10 coloring and Ferrofluid Glass visuals.
- Keep `tailwind.css` static (no Play CDN), scope `lucide.createIcons({ root })`, coalesce `touchmove`/`pointermove` with `rAF`, and keep `pointerState.active` cleared on `#web-aod-bright-zone` capture/cancel.
- Do not remove inline functions in `index.html` asserted by `/home/abhishek/projects/svara-android/tests/*.test.*` (`parseGlobalAutocomplete`, `SUGGEST_DEBOUNCE_MS`, `SEARCH_DEBOUNCE_MS`, `svaraSyncPlayerMotion`).

## Mirroring to Android
- Copy shared modules byte-for-byte to `/home/abhishek/projects/svara-android/www/` (`tokens.css`, `tailwind.css`, `customize.css`, `ferrofluid.js`, `ferrofluid.css`, `albums.js`, `community-albums.js`, `pro-features.js`, `catalog-data.js`, `shortcuts.js`) and run `cd /home/abhishek/projects/svara-android && node --test tests/*.test.*`.
- **Feature Polish**: `albums.js` renders quick-play + shuffle badges (hover overlay) on `renderAlbumCardHtml` and `renderMoodAlbumCardHtml`; `motion.js` adds `setupDoubleTapToLike()` for double-tap heart burst on track rows/album cards.
- **index.html is NEVER copied byte-for-byte between Web and Android**: `projects/svara-unblocked58/index.html` and `projects/svara-android/www/index.html` are separate files. `www/index.html` contains Android-specific Capacitor/ExoPlayer bridge hooks (`svaraAnimateTrackChange`, native playback bridge) that must never be overwritten by the web `index.html`. Only apply shared cache-buster `?v=` bumps to `www/index.html` individually; never `cp` the web `index.html` over the Android one.
