# AOD & Basalt Drop-In Assets (Optional Higgsfield Slots)

The connected Higgsfield MCP workspace currently has **0 credits (`Plan: free`)**.
The redesigned 3-style OLED AOD (`Orbital Halo`, `Editorial Clock + Lyric Whisper`, `Acoustic Horizon`) and the `Basalt & Saffron` 60:30:10 preset run cleanly using pure CSS/SVG/Canvas with zero external assets.

When credits are available, generate and drop optional backdrops into this folder:

- `web-aod.webp` (`16:9`, pure `#000000` base with ultra-sparse Basalt `#0D0F12`, Pearl `#E5E9F0`, Saffron `#FFB020` sonic filaments; 80%+ true black pixels)
- `android-aod.webp` (`9:16`, vertical OLED-safe counterpart with open center breathing room for the clock, ferrofluid ring, and progress arc)
- `basalt-saffron-concept.webp` (`16:9`, reference moodboard only)

No layout changes are required to wire `web-aod.webp` — CSS slot `#svara-web-aod .web-aod-backdrop-slot` stays empty (`opacity: 0`) until activated.
