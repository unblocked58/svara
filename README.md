# Svara — Calm Multi-Language Music Web App

A calm, distraction-free multi-language music streaming web app built with zero third-party cookies, pure client-side personalization, Cloudflare Workers (`svara-yt` & `svara-party-worker`), and progressive offline caching ([`sw.js`](sw.js)).

## Highlights
- **16+ Languages & Smart Mixes**: English, Hindi, Telugu, Tamil, Kannada, Malayalam, Punjabi, Nepali, Korean, Chinese, Marathi, Bengali, Gujarati, Bhojpuri, Haryanvi, Odia, Assamese, Rajasthani, Urdu, and World/Calm Instrumentals, plus customizable **My Mix** (2–4 languages).
- **Mood Albums & Private Albums**:
  - Curated **Mood Albums** (`Calm`, `Focus`, `Workout`, `Late Night`, `Sad & Healing`, `Party & Dance`, `Drive / Road Trip`, `Feel Good`, `Romantic`, `Nostalgia`, `Devotional`) on Home and `Albums → Moods`, auto-populating with diverse multi-language tracks.
  - **Private Albums from Songs**: Create personal Private Albums directly from your Library, Playlists, Liked Songs, or track menus (`+ New Private Album`) with a multi-source searchable song picker (`All / Liked / Queue / Playlists / Recent / Find Live`), plus optional **Community Public Albums** backed by Cloudflare KV.
- **Discovery & Suggestions**: Time-of-day vibe windows (`Morning Calm`, `Afternoon Flow`, `Evening Drive`, `Late Night`), **Discover Something Fresh** pills, **Suggested Vibes & Moods**, artist-interleaved queues, and a zero-DB local Taste Engine.
- **Fluid UI Motion & Themes**: Circular White ↔ Black View Transitions, shared-element Mini ↔ Now Playing artwork morph, directional skip slides, dual-layer Play/Pause icon morph, dynamic cover-art ambient glow, sliding active tab indicator, blurred synced lyrics focus (`lrclib.net`), interactive seekbar time preview pills, and top loading bar.
- **Ferrofluid Visualizer & Web AOD Mode**: Optional interactive WebGL/Canvas ferrofluid glass visualizer in Beta with **Web Ferrofluid AOD** clock mode featuring an **invisible right-edge vertical brightness slider** (`Slide right edge ↕ for brightness • Double-tap to exit`).
- **Multi-Source Resilient Playback**: Direct JioSaavn proxy (pure-JS DES-ECB decryption), Audius, Live Radio Browser fallback, and official YouTube IFrame Player API playback.
- **Admin Control Center (`admin.html`)**: Real-time Cloudflare Durable Object (`TELEMETRY_DO`) active visitor tracking (`ip_stats`, `device_stats`, `live_sessions`), `/status` & `/telemetry/event` live playback heartbeats, per-IP and per-device blocking, SOC incident correlation, Cloudflare GraphQL sync, and Web/App maintenance kill switches.

## Architecture
- **Frontend**: `index.html`, `albums.js`, `community-albums.js`, `motion.js`, `motion.css`, `ferrofluid.js`, `ferrofluid.css`, `pro-features.js`, `pro-features.css`, `customize.js`, `customize.css`, `beta-ai.js`, `elastic-search.js`, `smart-search.js`, `party-mode.js`, `party-mode.css`, `styles.css`, `sw.js`, `admin.html`.
- **Workers**: Hosted on Cloudflare Workers (`svara-yt` for search/stream/albums/admin/telemetry, `svara-party-worker` for synced listening rooms).

## Verification
All core JS syntax checks, inline HTML script checks, and unit tests are maintained in the paired [`svara-android/tests`](../svara-android/tests) suite (`node --test`).
