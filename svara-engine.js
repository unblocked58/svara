// svara-engine.js
// Universal Music Engine for Svara:
// A: JioSaavn (Full-length, ad-free) | B: Radio Browser (Live, no keys) | C: YouTube via Cloudflare Worker

(() => {
  const YT_WORKER_URL = "https://svara-yt.grandhi-12103606.workers.dev";
  const SAAVN_API = "https://saavn.sumit.co/api/search/songs?limit=40&query=";
  const RADIO_API = "https://de1.api.radio-browser.info/json/stations/search?limit=15&hidebroken=true&order=clickcount&reverse=true&name=";

  // Shared ad-free HTML5 audio player for JioSaavn & Radio Browser
  const audio = new Audio();
  audio.crossOrigin = "anonymous";

  // A. Search full-length commercial songs via JioSaavn (no ads, no YouTube)
  async function searchJioSaavn(query) {
    try {
      const res = await fetch(SAAVN_API + encodeURIComponent(query));
      const json = await res.json();
      return (json?.data?.results || [])
        .map((track) => ({
          id: "saavn_" + track.id,
          source: "jiosaavn",
          title: track.name,
          artist: track.artists?.primary?.map((a) => a.name).join(", ") || "Unknown Artist",
          image: track.image?.[2]?.url || track.image?.[1]?.url || "",
          streamUrl: track.downloadUrl?.[track.downloadUrl.length - 1]?.url || "",
          duration: track.duration || 0,
        }))
        .filter((t) => t.streamUrl);
    } catch (err) {
      console.warn("[Svara] JioSaavn search failed:", err);
      return [];
    }
  }

  // B. Search live radio & lofi stations via Radio Browser (zero API keys)
  async function searchRadio(query) {
    try {
      const res = await fetch(RADIO_API + encodeURIComponent(query));
      const stations = await res.json();
      return (stations || [])
        .map((st) => ({
          id: "radio_" + st.stationuuid,
          source: "radio",
          title: (st.name || "Live Station").trim(),
          artist: st.country || st.tags || "Live Radio",
          image: st.favicon || "",
          streamUrl: st.url_resolved || st.url,
          duration: 0,
        }))
        .filter((s) => s.streamUrl);
    } catch (err) {
      console.warn("[Svara] Radio search failed:", err);
      return [];
    }
  }

  // C. Search YouTube via your Cloudflare Worker proxy (bypasses corporate Referer stripping)
  async function searchYouTubeProxy(query) {
    try {
      const res = await fetch(`${YT_WORKER_URL}?q=${encodeURIComponent(query)}`);
      const json = await res.json();
      return (json?.items || []).map((item) => ({
        id: "yt_" + item.id.videoId,
        source: "youtube",
        videoId: item.id.videoId,
        title: item.snippet.title,
        artist: item.snippet.channelTitle,
        image: item.snippet.thumbnails?.medium?.url || "",
        embedUrl: `https://www.youtube-nocookie.com/embed/${item.id.videoId}?autoplay=1&rel=0`,
      }));
    } catch (err) {
      console.warn("[Svara] YouTube proxy search failed:", err);
      return [];
    }
  }

  // Search all three sources in parallel
  async function searchAll(query) {
    const [saavn, radio, youtube] = await Promise.all([
      searchJioSaavn(query),
      searchRadio(query),
      searchYouTubeProxy(query),
    ]);
    return { saavn, radio, youtube };
  }

  // Play direct audio (JioSaavn or Radio)
  function playDirect(track) {
    if (!track || !track.streamUrl) return;
    audio.src = track.streamUrl;
    audio.play().catch((err) => console.error("[Svara] Playback blocked:", err));
  }

  function stopDirect() {
    audio.pause();
    audio.removeAttribute("src");
  }

  // Expose globally so index.html can call SvaraEngine.*
  window.SvaraEngine = {
    audio,
    searchJioSaavn,
    searchRadio,
    searchYouTubeProxy,
    searchAll,
    playDirect,
    stopDirect,
  };
})();
