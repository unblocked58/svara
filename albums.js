// =========================================================================
// Svara Media Artwork & Complex Smart Albums Engine (Spotify / JioSaavn Style)
// Mirrors com.abhi.svara.SvaraMetadataEngine (Kotlin) so WebView rendering
// is instant (0ms) and consistent with native Android widgets & downloads.
//
// Features:
//   - Canonical release resolution (edition/OST stripping + fuzzy dedupe)
//   - 12-D acoustic/musical DNA vector + cosine similarity
//   - Multi-pass agglomerative clustering for auto-generated Smart Mix albums
//   - Release type classification: Album (LP) / EP / OST / Single / Smart Mix / Community
//   - 6-axis Album Quality Score (0–100): coherence, purity, focus, diversity,
//     completeness, and listener affinity
//   - Energy-arc tracklist flow sequencing (hook -> build -> peak -> outro)
//   - 2x2 Spotify/JioSaavn mosaic artwork + creator name, date & star ratings
// =========================================================================
(function (root) {
  'use strict';

  const PLACEHOLDER_ALBUMS = new Set([
    'single', 'untitled', 'youtube', 'youtube music', 'live radio', 'full track',
    'unknown', 'unknown album', 'music', 'audio', 'independent', 'original'
  ]);

  const GENRE_ALBUMS = new Set([
    'chill', 'pop', 'rock', 'hiphop', 'hip hop', 'rap', 'hiphoprap', 'hip hop rap',
    'electronic', 'edm', 'experimental', 'ambient', 'lofi', 'lo fi', 'indie',
    'alternative', 'rnb', 'rb', 'soul', 'rbsoul', 'rnbsoul', 'jazz', 'blues',
    'classical', 'folk', 'country', 'metal', 'punk', 'reggae', 'dance', 'house',
    'techno', 'trance', 'dubstep', 'trap', 'disco', 'funk', 'acoustic', 'instrumental',
    'soundtrack', 'world', 'latin', 'afrobeat', 'afrobeats', 'kpop', 'jpop', 'devotional',
    'spoken word', 'podcast', 'audiobook', 'comedy', 'kids', 'sleep', 'study', 'workout',
    'melody', 'romantic', 'sad', 'party', 'global', 'remix', 'cover', 'karaoke',
    'bollywood', 'kollywood', 'tollywood', 'sandalwood', 'mollywood', 'punjabi'
  ]);

  const KNOWN_LABELS = new Set([
    't series', 'tseries', 'sony music', 'sony music south', 'sony music india',
    'think music', 'think indie', 'aditya music', 'saregama', 'saregama tamil',
    'saregama telugu', 'saregama hindi', 'yrf music', 'yash raj music', 'zee music',
    'zee music company', 'lahari music', 'anand audio', 'mango music', 'times music',
    'shemaroo', 'manorama music', 'dharma', 'red chillies', 'svf', 'geet mp3',
    'desi melodies', 'ishtar', 'venus', 'white hill', 'jass records', 'saga music',
    'sun pictures', 'tips', 'tips official', 'junglee music', 'muzik247', 'divo'
  ]);

  const COMPILATION_TERMS = [
    'best of', 'greatest hits', 'superhits', 'super hits', 'jukebox', 'non stop',
    'nonstop', 'mashup', 'birthday special', 'special music treat', 'valentine special',
    'valentines special', 'top 10', 'top 20', 'top 50', 'collection', 'compilation',
    'evergreen hits', 'mega hits', 'party hits', 'romantic hits', 'sad hits',
    'love songs', 'romantic songs', 'sad songs', 'party songs', 'devotional songs',
    'flashback', 'anthology', 'back to back', 'all time hits', 'playlist',
    'essentials', 'golden hits', 'musical hits', 'hits', 'melody instrumental',
    'instrumental'
  ];
  const COMPILATION_SET_RE = /\b(?:set|vol\.?|volume|disc|pt\.?)\s*\d+\b/i;

  const GENERIC_ARTISTS = new Set([
    'unknown artist', 'unknown', 'various artists', 'various', 'direct link',
    'live stream', 'youtube', 'independent artist', 'svara', 'music', 'audio',
    'official', 'artist', 'singer', 'radio', 'admin'
  ]);

  const ALBUM_MOOD_RULES = [
    { id: 'chill',        label: 'Chill',      subtitle: 'Soft acoustics, calm melodies & easy flow',     accent: '#4A7C59', query: 'chill acoustic unplugged',    re: /\b(chill|acoustic|unplugged|calm|peace|breeze|soft|ambient|rain|coffee|chai|morning|evening|unwind|soothing|gentle|melody|melodies)\b/i },
    { id: 'lofi',         label: 'Late Night', subtitle: 'Midnight lofi, soft reverb & dreamy vocals',   accent: '#5A6D8C', query: 'lofi late night chill',       re: /\b(lofi|lo-fi|reverb|slowed|night|midnight|sleep|dream|moon|chaand|chand|raat|insomnia|moonlight|stars)\b/i },
    { id: 'romantic',     label: 'Romantic',   subtitle: 'Warm love duets, heartfelt strings & ballads', accent: '#C87A5B', query: 'romantic love songs',         re: /\b(love|ishq|pyaar|pyar|mohabbat|dil|prem|prema|kadhal|kaadhal|priya|heart|romantic|valentine|tum|tere|tera|jaan|darling|crush|humsafar|sajna|saathiya)\b/i },
    { id: 'sad',          label: 'Heartbreak', subtitle: 'Soulful healing tracks & quiet emotion',       accent: '#6B7280', query: 'sad heartbreak songs',        re: /\b(sad|alone|broken|cry|tears|miss|bewafa|judai|yaad|tanhai|pain|hurt|goodbye|dard|alvida|breakup|lonely)\b/i },
    { id: 'energy',       label: 'Workout',    subtitle: 'High-tempo anthems & bass-driven momentum',    accent: '#B45309', query: 'workout high energy anthem',  re: /\b(workout|gym|power|beast|fire|pump|run|energy|anthem|rise|rage|motivation|tiger|war|vikram|kgf|salaar|pushpa|roar)\b/i },
    { id: 'party',        label: 'Party',      subtitle: 'Dancefloor bangers, club hooks & celebrations', accent: '#9D4EDD', query: 'party dance hits',            re: /\b(party|dance|club|dj|remix|beat|nach|bhangra|mass|groove|disco|bass|celebrate|banger|swag|dhamaka)\b/i },
    { id: 'travel',       label: 'Roadtrip',   subtitle: 'Open-highway grooves & breezy singalongs',     accent: '#0F766E', query: 'roadtrip travel songs',       re: /\b(safar|road|travel|drive|highway|journey|fly|sky|wander|mountain|ocean|ride|horizon|breeze|adventure)\b/i },
    { id: 'instrumental', label: 'OST & BGM',  subtitle: 'Focus scores, piano themes & instrumentals',   accent: '#4B6D88', query: 'instrumental soundtrack ost', re: /\b(ost|bgm|score|soundtrack|instrumental|piano|flute|guitar|violin|ghibli|symphony|theme|orchestra|karaoke|lullaby)\b/i },
    { id: 'retro',        label: 'Retro',      subtitle: '90s evergreen classics & timeless nostalgia',  accent: '#8C6D53', query: '90s evergreen retro hits',    re: /\b(retro|classic|old|golden|90s|80s|70s|evergreen|vintage|nostalgia)\b/i },
    { id: 'devotional',   label: 'Devotional', subtitle: 'Sacred chants, sufi soul & peaceful hymns',    accent: '#9A6B3B', query: 'devotional bhajan spiritual', re: /\b(bhajan|aarti|chalisa|mantra|shiv|shiva|mahadev|krishna|hanuman|ganesh|ganpati|sufi|qawwali|gospel|devotional|stotra|bhakti|kirtan|jai\s+mata|mata\s+di|maa\s+durga|sri\s+rama|raghupati|govinda|venkateswara|narayana|sai\s+baba|allah\s+hu)\b/i }
  ];

  const EDITION_SUFFIX_RE = /\s*[\(\[\-–—]\s*(?:original\s+motion\s+picture\s+soundtrack|motion\s+picture\s+soundtrack|soundtrack|ost|deluxe(?:\s+edition)?|expanded(?:\s+edition)?|special\s+edition|anniversary\s+edition|collector'?s?\s+edition|remastered(?:\s+\d{4})?|bonus\s+track\s+version|single|ep|lp|version\s+\d+|side\s+[ab])\s*[\)\]]?\s*$/gi;

  const NOISE_VERSION_RE = /\b(remix|mashup|slowed|reverb|karaoke|8d|ringtone|dj\s+mix|cover\s+version|sped\s+up|nightcore|status|whatsapp|lyrics?\s+video|jukebox|full\s+album)\b/i;

  const MONOGRAM_PALETTES = [
    ['#2A4435', '#131C18'],
    ['#355644', '#18221D'],
    ['#2F483B', '#141917'],
    ['#3D5B47', '#1B241F'],
    ['#4E3B33', '#1D1512'],
    ['#2F4354', '#121B22']
  ];

  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  function decodeHtmlEntitiesFallback(str) {
    if (typeof root.decodeHtmlEntities === 'function') {
      return root.decodeHtmlEntities(str);
    }
    return String(str || '')
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#039;/g, "'")
      .replace(/&apos;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>');
  }

  function normalizeKey(raw) {
    return decodeHtmlEntitiesFallback(raw)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function compactKey(raw) {
    return normalizeKey(raw).replace(/\s+/g, '');
  }

  function hashString(str) {
    let h = 0;
    const s = String(str || 'S');
    for (let i = 0; i < s.length; i += 1) {
      h = ((h << 5) - h) + s.charCodeAt(i);
      h |= 0;
    }
    return Math.abs(h);
  }

  function getInitials(label) {
    const words = String(label || 'S')
      .trim()
      .split(/[\s,&]+/)
      .map(w => w.trim())
      .filter(w => w && /[a-z0-9]/i.test(w[0]));
    if (!words.length) return 'S';
    if (words.length === 1) return words[0][0].toUpperCase();
    return (words[0][0] + words[1][0]).toUpperCase();
  }

  function escapeSvgText(s) {
    return String(s || '').replace(/[<>&"']/g, c => (
      { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' }[c] || c
    ));
  }

  const monogramCache = new Map();

  function makeMonogramArt(title, circular = false) {
    const safeTitle = String(title || 'Svara').trim() || 'Svara';
    const key = `${circular ? 'c' : 's'}:${safeTitle.toLowerCase()}`;
    if (monogramCache.has(key)) return monogramCache.get(key);

    const initials = escapeSvgText(getInitials(safeTitle));
    const [c1, c2] = MONOGRAM_PALETTES[hashString(safeTitle) % MONOGRAM_PALETTES.length];
    const rx = circular ? 120 : 28;
    const fontSize = initials.length === 1 ? 94 : 74;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/></linearGradient></defs><rect width="240" height="240" rx="${rx}" fill="url(#g)"/><circle cx="120" cy="120" r="82" fill="none" stroke="rgba(255,255,255,0.16)" stroke-width="4"/><text x="120" y="120" dy="0.35em" text-anchor="middle" fill="rgba(243,245,242,0.92)" font-family="Inter,system-ui,-apple-system,sans-serif" font-size="${fontSize}" font-weight="700">${initials}</text></svg>`;
    const uri = `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
    if (monogramCache.size > 160) {
      monogramCache.delete(monogramCache.keys().next().value);
    }
    monogramCache.set(key, uri);
    return uri;
  }

  function upgradeArtworkUrl(raw) {
    const url = String(raw || '').trim();
    if (!url || url.startsWith('data:')) return '';
    if (/^https?:\/\/(localhost|127\.0\.0\.1)\b/i.test(url)) return url;
    if (!/^https?:\/\//i.test(url)) return '';

    let out = url.replace(/^http:\/\//i, 'https://');
    if (/saavncdn\.com|c\.saavn/i.test(out)) {
      out = out.replace(/([_-])(?:50x50|150x150)(\.[a-zA-Z0-9]+)(\?.*)?$/, (_, sep, ext, q = '') => `${sep}500x500${ext}${q}`);
    } else if (/audius|creatornode/i.test(out)) {
      out = out.replace(/\/150x150\.(jpg|jpeg|png|webp)(\?.*)?$/i, (_, ext, q = '') => `/480x480.${ext}${q}`);
    }
    return out;
  }

  function applyImgFallback(imgEl, title, fallbackUrl, circular = false) {
    if (!imgEl) return;
    const step = imgEl.dataset.fbStep || '0';
    if (step === '0' && fallbackUrl && imgEl.src !== fallbackUrl) {
      imgEl.dataset.fbStep = '1';
      imgEl.src = fallbackUrl;
      return;
    }
    imgEl.onerror = null;
    imgEl.dataset.fbStep = 'done';
    imgEl.src = makeMonogramArt(title || 'Svara', circular);
  }

  function isCompilationAlbum(albumName) {
    const raw = String(albumName || '').trim();
    if (raw && COMPILATION_SET_RE.test(raw)) return true;
    const norm = normalizeKey(raw);
    if (!norm) return false;
    return COMPILATION_TERMS.some(term => (
      norm === term ||
      norm.includes(` ${term} `) ||
      norm.startsWith(`${term} `) ||
      norm.endsWith(` ${term}`)
    ));
  }

  function isGenreOrLabelAlbum(albumName, label = '', source = '') {
    const norm = normalizeKey(albumName);
    const compact = norm.replace(/\s+/g, '');
    if (!norm || !compact) return true;
    if (PLACEHOLDER_ALBUMS.has(norm)) return true;
    if (GENRE_ALBUMS.has(norm) || GENRE_ALBUMS.has(compact)) return true;
    if (KNOWN_LABELS.has(norm) || KNOWN_LABELS.has(compact)) return true;
    if (isCompilationAlbum(albumName)) return true;

    const raw = String(albumName || '').trim();
    const isAudius = String(source || '').toLowerCase() === 'audius';
    if (isAudius && raw.includes('/')) return true;
    if (isAudius) {
      const parts = raw.split(/[\/&]/).map(normalizeKey).filter(Boolean);
      if (parts.length > 0 && parts.every(p => GENRE_ALBUMS.has(p) || GENRE_ALBUMS.has(p.replace(/\s+/g, '')))) {
        return true;
      }
    }

    const labelNorm = normalizeKey(label);
    if (labelNorm && (norm === labelNorm || labelNorm.startsWith(`${norm} `) || norm.startsWith(`${labelNorm} `))) {
      return true;
    }
    return false;
  }

  function cleanRawAlbum(rawAlbum, label = '', source = '') {
    const decoded = decodeHtmlEntitiesFallback(rawAlbum || '').trim();
    if (!decoded || isGenreOrLabelAlbum(decoded, label, source)) return '';
    return decoded;
  }

  function canonicalReleaseTitle(raw) {
    let s = decodeHtmlEntitiesFallback(raw || '').trim();
    for (let i = 0; i < 3; i += 1) {
      const next = s.replace(EDITION_SUFFIX_RE, '').trim();
      if (next === s) break;
      s = next;
    }
    return s.replace(/\s*\(\s*\d{4}\s*\)\s*$/g, '').replace(/\s+/g, ' ').trim();
  }

  function canonicalAlbumKey(raw) {
    return compactKey(canonicalReleaseTitle(raw));
  }

  function damerauLevenshtein(a, b) {
    const s1 = String(a || '');
    const s2 = String(b || '');
    const m = s1.length;
    const n = s2.length;
    if (!m) return n;
    if (!n) return m;
    if (Math.abs(m - n) > 3) return Math.abs(m - n) + 4;
    const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
    for (let i = 0; i <= m; i += 1) dp[i][0] = i;
    for (let j = 0; j <= n; j += 1) dp[0][j] = j;
    for (let i = 1; i <= m; i += 1) {
      for (let j = 1; j <= n; j += 1) {
        const cost = s1[i - 1] === s2[j - 1] ? 0 : 1;
        dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
        if (i > 1 && j > 1 && s1[i - 1] === s2[j - 2] && s1[i - 2] === s2[j - 1]) {
          dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
        }
      }
    }
    return dp[m][n];
  }

  function tokenJaccard(a, b) {
    const sa = new Set(normalizeKey(a).split(' ').filter(Boolean));
    const sb = new Set(normalizeKey(b).split(' ').filter(Boolean));
    if (!sa.size || !sb.size) return 0;
    let inter = 0;
    for (const w of sa) if (sb.has(w)) inter += 1;
    return inter / (sa.size + sb.size - inter);
  }

  function cleanArtistName(raw) {
    const cleaned = decodeHtmlEntitiesFallback(raw || '')
      .replace(/\s*-\s*topic\s*$/i, '')
      .replace(/\s+vevo\s*$/i, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleaned.length < 2 || cleaned.length > 42) return '';
    if (/^\d+$/.test(cleaned)) return '';
    if (/[@_]/.test(cleaned)) return '';
    if (GENERIC_ARTISTS.has(cleaned.toLowerCase())) return '';
    if (/\b(official|records|entertainment|tv|channel|music label|pictures|studios|productions|vevo)\b/i.test(cleaned)) return '';
    const norm = normalizeKey(cleaned);
    if (KNOWN_LABELS.has(norm) || KNOWN_LABELS.has(norm.replace(/\s+/g, ''))) return '';
    return cleaned;
  }

  function extractCleanArtists(rawArtist) {
    if (!rawArtist) return [];
    const seen = new Set();
    const out = [];
    const parts = decodeHtmlEntitiesFallback(rawArtist)
      .split(/\s*(?:,|&|;|\||\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|\sx\s)\s*/i);
    for (const part of parts) {
      const clean = cleanArtistName(part);
      const key = compactKey(clean);
      if (clean && key && !seen.has(key)) {
        seen.add(key);
        out.push(clean);
      }
    }
    return out;
  }

  function formatCleanTitle(raw) {
    if (typeof root.formatDisplayTitle === 'function') {
      return root.formatDisplayTitle(raw);
    }
    return decodeHtmlEntitiesFallback(raw || '').replace(/\s+/g, ' ').trim();
  }

  function extractMovieOrAlbum(track) {
    if (!track) return { name: '', isCompilation: false, fromTitle: false };
    const title = decodeHtmlEntitiesFallback(track.title || '');
    const source = String(track.source || (track.isYouTube ? 'YouTube' : '')).trim();
    const label = String(track.label || '').trim();
    const isAudius = source.toLowerCase() === 'audius' || String(track.id || '').startsWith('aud-');
    const isNonAlbumSource = isAudius || source.toLowerCase() === 'youtube' || source.toLowerCase() === 'radio' || Boolean(track.isYouTube);

    let extracted = '';
    let fromTitle = false;
    const parenMatch = title.match(/[\(\[]\s*from\s+["'“”]?([^"'“”\)\]]+?)["'“”]?\s*[\)\]]/i);
    if (parenMatch && parenMatch[1]) {
      extracted = parenMatch[1].trim();
      fromTitle = true;
    } else {
      const dashMatch = title.match(/\s*-\s*from\s+["'“”]?([^"'“”\)\]|]+?)(?:\s*$|\s*[\(\[|])/i);
      if (dashMatch && dashMatch[1]) {
        extracted = dashMatch[1].trim();
        fromTitle = true;
      }
    }

    const rawAlbum = decodeHtmlEntitiesFallback(track.album || '').trim();
    if (!extracted && !isNonAlbumSource && rawAlbum) {
      if (isCompilationAlbum(rawAlbum)) {
        return { name: formatCleanTitle(rawAlbum), isCompilation: true, fromTitle: false };
      }
      const albumNorm = normalizeKey(rawAlbum);
      const titleNorm = normalizeKey(title);
      if (albumNorm && albumNorm !== titleNorm && !isGenreOrLabelAlbum(rawAlbum, label, source)) {
        extracted = rawAlbum;
      }
    }

    if (!extracted) return { name: '', isCompilation: false, fromTitle: false };
    const cleaned = canonicalReleaseTitle(formatCleanTitle(extracted));
    if (cleaned.length < 2) return { name: '', isCompilation: false, fromTitle: false };
    if (isCompilationAlbum(cleaned)) return { name: cleaned, isCompilation: true, fromTitle };
    if (isGenreOrLabelAlbum(cleaned, label, isAudius ? 'Audius' : source)) {
      return { name: '', isCompilation: false, fromTitle: false };
    }
    return { name: cleaned, isCompilation: false, fromTitle };
  }

  function extractYear(track) {
    if (!track) return 0;
    const maxYear = new Date().getFullYear() + 1;
    const candidates = [track.year, track.releaseDate, track.publishedAt, track.album];
    for (const c of candidates) {
      const m = String(c || '').match(/\b(19\d\d|20\d\d)\b/);
      if (m) {
        const y = Number(m[1]);
        if (y >= 1940 && y <= maxYear) return y;
      }
    }
    return 0;
  }

  function extractLanguage(track) {
    const raw = String((track && track.language) || '').trim();
    if (!raw) return '';
    const low = raw.toLowerCase();
    if (['global', 'world mix', 'music', 'all', 'unknown'].includes(low)) return '';
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  }

  function extractLabel(track) {
    if (!track) return '';
    let raw = decodeHtmlEntitiesFallback(track.label || '').trim();
    if (raw) {
      raw = raw
        .replace(/^(?:\(p\)|\(c\)|©|℗)\s*\d{4}\s*/i, '')
        .replace(/\s*(?:pvt\.?\s*ltd\.?|private\s+limited|entertainment|inc\.?|llc\.?)\s*$/i, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (/^t[\s-]*series/i.test(raw)) return 'T-Series';
      if (/^sony\s+music/i.test(raw)) return 'Sony Music';
      if (/^aditya\s+music/i.test(raw)) return 'Aditya Music';
      if (/^saregama/i.test(raw)) return 'Saregama';
      if (/^think\s+(music|indie)/i.test(raw)) return 'Think Music';
      if (/^yrf|^yash\s+raj/i.test(raw)) return 'YRF Music';
      if (/^zee\s+music/i.test(raw)) return 'Zee Music';
      if (/^lahari/i.test(raw)) return 'Lahari Music';
      if (raw.length >= 2 && raw.length <= 48) return raw;
    }
    if (track.isYouTube && track.artist) {
      const ch = decodeHtmlEntitiesFallback(track.artist).trim();
      if (/(music|records|vevo|studio|films|t-series|sony|saregama|aditya|lahari|think|zee)/i.test(ch) && !/-\s*topic$/i.test(ch)) {
        return ch.replace(/\s+vevo$/i, '').trim();
      }
    }
    return '';
  }

  function classifyMoods(track, year) {
    const hay = decodeHtmlEntitiesFallback(`${track.title || ''} ${track.genre || ''} ${track.album || ''} ${track.artist || ''} ${track.label || ''}`);
    const out = [];
    for (const rule of ALBUM_MOOD_RULES) {
      if (rule.id === 'retro' && year >= 1950 && year <= 1999) out.push(rule);
      else if (rule.re.test(hay)) out.push(rule);
    }
    return out;
  }

  // =========================================================================
  // 12-D ACOUSTIC & MUSICAL DNA VECTOR + COMPLEX CLUSTERING ALGORITHM
  // =========================================================================
  const DNA_DIMS = [
    'energy', 'valence', 'acousticness', 'danceability',
    'nocturnal', 'cinematic', 'devotional', 'vocalIntensity',
    'tempoNorm', 'eraNorm', 'durationNorm', 'affinity'
  ];

  function extractTrackDNA(track, affinitySet) {
    const hay = decodeHtmlEntitiesFallback(`${track.title || ''} ${track.genre || ''} ${track.album || ''} ${track.artist || ''} ${track.label || ''}`).toLowerCase();
    const year = extractYear(track) || 2022;
    const dur = Number(track.durationSec) || 210;

    let energy = 0.52;
    let valence = 0.52;
    let acousticness = 0.34;
    let danceability = 0.45;
    let nocturnal = 0.25;
    let cinematic = 0.32;
    let devotional = 0.05;
    let vocalIntensity = 0.55;
    let tempoNorm = 0.50;

    if (/\b(party|dance|club|dj|remix|beat|nach|bhangra|mass|groove|disco|bass|workout|gym|power|beast|fire|anthem|roar|dhamaka|banger)\b/.test(hay)) {
      energy += 0.36; danceability += 0.38; tempoNorm += 0.30; valence += 0.16; acousticness -= 0.18;
    }
    if (/\b(sad|alone|broken|cry|tears|miss|bewafa|judai|yaad|tanhai|pain|hurt|goodbye|dard|alvida|breakup|lonely)\b/.test(hay)) {
      energy -= 0.22; valence -= 0.36; nocturnal += 0.28; tempoNorm -= 0.18; acousticness += 0.18; vocalIntensity += 0.18;
    }
    if (/\b(love|ishq|pyaar|pyar|mohabbat|dil|prem|prema|kadhal|kaadhal|romantic|heart|tum|tere|humsafar|saathiya)\b/.test(hay)) {
      valence += 0.24; vocalIntensity += 0.15; cinematic += 0.14; acousticness += 0.10;
    }
    if (/\b(chill|acoustic|unplugged|calm|peace|breeze|soft|ambient|rain|coffee|chai|morning|unwind|soothing|gentle|melody)\b/.test(hay)) {
      energy -= 0.24; acousticness += 0.42; tempoNorm -= 0.20; danceability -= 0.20;
    }
    if (/\b(lofi|lo-fi|reverb|slowed|night|midnight|sleep|dream|moon|chaand|raat|insomnia|stars)\b/.test(hay)) {
      nocturnal += 0.55; energy -= 0.28; tempoNorm -= 0.26; acousticness += 0.22;
    }
    if (/\b(ost|bgm|score|soundtrack|theme|orchestra|symphony|suite|from |movie|film)\b/.test(hay)) {
      cinematic += 0.48;
    }
    if (/\b(bhajan|aarti|chalisa|mantra|shiv|shiva|mahadev|krishna|ram|hanuman|ganesh|devi|sufi|qawwali|devotional|bhakti|stotra)\b/.test(hay)) {
      devotional += 0.78; acousticness += 0.22; danceability -= 0.25;
    }
    if (/\b(piano|flute|guitar|violin|instrumental|karaoke)\b/.test(hay)) {
      acousticness += 0.34; vocalIntensity -= 0.35;
    }

    // Duration & era normalization
    const eraNorm = clamp((year - 1950) / 80, 0, 1);
    const durationNorm = clamp(dur / 420, 0.1, 1);
    const affinity = affinitySet && affinitySet.has(track.id) ? 0.92 : 0.45;
    if (dur > 280) tempoNorm -= 0.08;
    if (dur < 165) energy += 0.08;

    return [
      clamp(energy, 0.05, 1),
      clamp(valence, 0.05, 1),
      clamp(acousticness, 0.05, 1),
      clamp(danceability, 0.05, 1),
      clamp(nocturnal, 0.05, 1),
      clamp(cinematic, 0.05, 1),
      clamp(devotional, 0.05, 1),
      clamp(vocalIntensity, 0.05, 1),
      clamp(tempoNorm, 0.05, 1),
      eraNorm,
      durationNorm,
      affinity
    ];
  }

  function cosineSim(a, b) {
    if (!a || !b || a.length !== b.length) return 0;
    let dot = 0;
    let na = 0;
    let nb = 0;
    for (let i = 0; i < a.length; i += 1) {
      dot += a[i] * b[i];
      na += a[i] * a[i];
      nb += b[i] * b[i];
    }
    if (!na || !nb) return 0;
    return dot / (Math.sqrt(na) * Math.sqrt(nb));
  }

  function computeCentroid(vecs) {
    if (!vecs.length) return new Array(DNA_DIMS.length).fill(0.5);
    const out = new Array(DNA_DIMS.length).fill(0);
    for (const v of vecs) {
      for (let i = 0; i < out.length; i += 1) out[i] += v[i];
    }
    return out.map(x => x / vecs.length);
  }

  function describeClusterLabel(centroid) {
    const [energy, valence, acoustic, dance, nocturnal, cinematic, devotional] = centroid;
    if (devotional > 0.42) return { title: 'Sacred & Soulful', tagline: 'Spiritual chants & devotional harmony' };
    if (nocturnal > 0.46) return { title: 'Midnight Drift', tagline: 'Late-night atmosphere & slow resonance' };
    if (dance > 0.65 && energy > 0.68) return { title: 'High-Voltage Groove', tagline: 'Beat-forward anthems sequenced to peak' };
    if (acoustic > 0.56 && energy < 0.48) return { title: 'Velvet Unplugged', tagline: 'Intimate acoustic warmth & calm tones' };
    if (valence < 0.36 && nocturnal > 0.34) return { title: 'Blue Hour Reflections', tagline: 'Emotional ballads with gentle phrasing' };
    if (cinematic > 0.56 && energy > 0.54) return { title: 'Widescreen Cinema', tagline: 'Big-screen soundtracks & dramatic arcs' };
    if (valence > 0.62) return { title: 'Golden Sunshine Mix', tagline: 'Uplifting hooks & radiant melodies' };
    return { title: 'Curated Flow Edition', tagline: 'Balanced multi-feature listening arc' };
  }

  // Deterministic Spotify/DJ-style tracklist sequencing (Hook -> Build -> Peak -> Smooth Outro)
  function sequenceTracksByArc(tracks, dnaMap) {
    if (!Array.isArray(tracks) || tracks.length <= 2) return (tracks || []).slice();
    const pool = tracks.slice();
    const getDna = (t) => (dnaMap && dnaMap.get(t.id)) || extractTrackDNA(t);

    // Choose strongest opening hook (clean studio track, balanced energy ~0.58, high affinity)
    pool.sort((a, b) => {
      const da = getDna(a);
      const db = getDna(b);
      const sa = da[11] * 0.6 - Math.abs(da[0] - 0.58) * 0.5 - (NOISE_VERSION_RE.test(a.title || '') ? 0.5 : 0);
      const sb = db[11] * 0.6 - Math.abs(db[0] - 0.58) * 0.5 - (NOISE_VERSION_RE.test(b.title || '') ? 0.5 : 0);
      return sb - sa;
    });

    const ordered = [pool.shift()];
    const total = tracks.length;
    while (pool.length) {
      const prev = ordered[ordered.length - 1];
      const prevDna = getDna(prev);
      const prevArtists = new Set(extractCleanArtists(prev.artist).map(compactKey));
      const pos = ordered.length / Math.max(1, total - 1);
      // Smooth energy arc: starts moderate (~0.55), peaks around 60% (~0.80), gently resolves (~0.45)
      const targetEnergy = 0.45 + 0.36 * Math.sin(pos * Math.PI);

      let bestIdx = 0;
      let bestCost = Infinity;
      for (let i = 0; i < pool.length; i += 1) {
        const cand = pool[i];
        const cd = getDna(cand);
        const sim = cosineSim(prevDna, cd);
        const energyErr = Math.abs(cd[0] - targetEnergy);
        const tempoDelta = Math.abs(cd[8] - prevDna[8]);
        const langJump = (prev.language && cand.language && prev.language.toLowerCase() !== cand.language.toLowerCase()) ? 0.25 : 0;
        const candArtists = extractCleanArtists(cand.artist).map(compactKey);
        const artistRepeat = candArtists.some(k => prevArtists.has(k)) ? 0.65 : 0;
        const cost = energyErr * 1.4 + tempoDelta * 0.9 + langJump + artistRepeat - sim * 0.6;
        if (cost < bestCost) {
          bestCost = cost;
          bestIdx = i;
        }
      }
      ordered.push(pool.splice(bestIdx, 1)[0]);
    }
    return ordered;
  }

  // Multi-pass greedy cosine clustering over 12-D DNA vectors to discover cohesive Smart Mix albums
  function buildAutoSmartClusters(tracks, dnaMap, defaultArt) {
    if (!Array.isArray(tracks) || tracks.length < 6) return [];
    const usable = tracks.filter(t => t && t.id && !NOISE_VERSION_RE.test(t.title || ''));
    if (usable.length < 6) return [];

    // Seed selection: maximize spread across feature space (k-means++ inspired farthest-first)
    const maxClusters = Math.min(4, Math.floor(usable.length / 4));
    const seeds = [usable[0]];
    while (seeds.length < maxClusters) {
      let bestTrack = null;
      let lowestMaxSim = Infinity;
      for (const cand of usable) {
        if (seeds.some(s => s.id === cand.id)) continue;
        const cd = dnaMap.get(cand.id);
        const maxSim = Math.max(...seeds.map(s => cosineSim(cd, dnaMap.get(s.id))));
        if (maxSim < lowestMaxSim) {
          lowestMaxSim = maxSim;
          bestTrack = cand;
        }
      }
      if (!bestTrack || lowestMaxSim > 0.985) break;
      seeds.push(bestTrack);
    }

    // Assign each track to its closest centroid (2 Lloyd refinement passes)
    let centroids = seeds.map(s => dnaMap.get(s.id));
    let buckets = [];
    for (let iter = 0; iter < 2; iter += 1) {
      buckets = seeds.map(() => []);
      for (const tr of usable) {
        const vec = dnaMap.get(tr.id);
        let bestC = 0;
        let bestSim = -1;
        for (let c = 0; c < centroids.length; c += 1) {
          const sim = cosineSim(vec, centroids[c]);
          if (sim > bestSim) {
            bestSim = sim;
            bestC = c;
          }
        }
        if (bestSim >= 0.78) buckets[bestC].push(tr);
      }
      centroids = buckets.map((b, idx) => (b.length ? computeCentroid(b.map(t => dnaMap.get(t.id))) : centroids[idx]));
    }

    const usedLabels = new Set();
    const results = [];
    for (let i = 0; i < buckets.length; i += 1) {
      const grp = buckets[i].slice(0, 18);
      if (grp.length < 3) continue;
      const centroid = centroids[i];
      const coherence = grp.reduce((acc, t) => acc + cosineSim(dnaMap.get(t.id), centroid), 0) / grp.length;
      if (coherence < 0.80) continue;

      const meta = describeClusterLabel(centroid);
      // Compute true majority language (only prefix language when >= 60% share it)
      const langCounts = new Map();
      for (const t of grp) {
        const l = extractLanguage(t);
        if (l) langCounts.set(l, (langCounts.get(l) || 0) + 1);
      }
      let topLang = '';
      let topLangCount = 0;
      for (const [l, c] of langCounts.entries()) {
        if (c > topLangCount) { topLang = l; topLangCount = c; }
      }
      const hasStrongLang = topLang && (topLangCount / grp.length) >= 0.6;
      let label = meta.title;
      if (usedLabels.has(label)) {
        label = hasStrongLang ? `${topLang} ${meta.title}` : `Global ${meta.title}`;
      }
      if (usedLabels.has(label)) {
        label = `Flow Edition ${results.length + 1}`;
      }
      if (usedLabels.has(label)) continue;
      usedLabels.add(label);

      const sequenced = sequenceTracksByArc(grp, dnaMap);
      const covers = [];
      const seenCov = new Set();
      for (const t of sequenced) {
        const u = upgradeArtworkUrl(t.art);
        if (isUsableCover(u, defaultArt) && !seenCov.has(u)) {
          seenCov.add(u);
          covers.push(u);
          if (covers.length >= 4) break;
        }
      }
      results.push({
        key: `smartmix:${compactKey(label)}`,
        category: 'smartmix',
        categoryLabel: 'Smart Mix',
        releaseType: 'SMART MIX',
        title: label,
        subtitle: meta.tagline,
        tagline: meta.tagline,
        searchQuery: sequenced[0] ? `${extractCleanArtists(sequenced[0].artist)[0] || ''} ${meta.title}`.trim() : meta.title,
        coherence: Math.round(coherence * 100),
        tracks: sequenced,
        trackIds: new Set(sequenced.map(t => t.id)),
        covers,
        heroCover: covers[0] || ''
      });
    }
    return results;
  }

  function classifyReleaseType(alb) {
    if (alb.releaseType) return alb.releaseType;
    if (alb.category === 'community') return alb.isPublic ? 'PUBLIC' : 'PRIVATE';
    if (alb.category === 'smartmix') return 'SMART MIX';
    if (alb.category === 'saved') return 'COLLECTION';
    if (alb.category === 'custom') return 'CUSTOM';
    if (alb.category === 'compilation') return 'COMPILATION';
    if (alb.category === 'mood') return 'MOOD MIX';
    if (alb.category === 'era') return 'ERA MIX';
    if (alb.category === 'language') return 'REGIONAL';
    if (alb.category === 'singer') return 'ARTIST';
    if (alb.category === 'label') return 'LABEL';
    if (alb.category === 'movie') {
      const artists = new Set();
      let hasFrom = false;
      for (const t of (alb.tracks || [])) {
        extractCleanArtists(t.artist).forEach(a => artists.add(compactKey(a)));
        if (/\bfrom\b/i.test(t.title || '') || /\bost|soundtrack\b/i.test(t.album || '')) hasFrom = true;
      }
      if (hasFrom || (alb.categoryLabel === 'Movie' && artists.size >= 2)) return 'OST';
      if (alb.count >= 7 || alb.totalSec >= 1500) return 'ALBUM';
      if (alb.count >= 4) return 'EP';
      return 'SINGLE';
    }
    return 'ALBUM';
  }

  function scoreAlbumQuality(alb, dnaMap, affinitySet) {
    const tracks = alb.tracks || [];
    if (!tracks.length) return { score: 0, coherence: 0 };
    const vecs = tracks.map(t => (dnaMap && dnaMap.get(t.id)) || extractTrackDNA(t, affinitySet));
    const centroid = computeCentroid(vecs);
    const coherence = vecs.reduce((acc, v) => acc + cosineSim(v, centroid), 0) / vecs.length;

    // Release purity: penalize remixes, karaoke, covers, mashups inside canonical albums
    const cleanCount = tracks.filter(t => !NOISE_VERSION_RE.test(t.title || '')).length;
    const releasePurity = cleanCount / tracks.length;

    // Artist focus (Herfindahl index) — high for singer/OST, balanced diversity for editorial mixes
    const artistCounts = new Map();
    for (const t of tracks) {
      const primary = extractCleanArtists(t.artist)[0] || 'unknown';
      const k = compactKey(primary);
      artistCounts.set(k, (artistCounts.get(k) || 0) + 1);
    }
    let hhi = 0;
    for (const c of artistCounts.values()) {
      const p = c / tracks.length;
      hhi += p * p;
    }
    const artistFocus = (alb.category === 'singer' || alb.category === 'movie') ? hhi : (1 - Math.max(0, hhi - 0.35));

    // Title uniqueness (dedupe richness)
    const uniqTitles = new Set(tracks.map(t => normalizeKey(t.title)));
    const diversity = uniqTitles.size / tracks.length;

    // Completeness (artwork + year + runtime + ideal length)
    const hasArt = tracks.some(t => isUsableCover(upgradeArtworkUrl(t.art), ''));
    const hasYear = tracks.some(t => extractYear(t) >= 1950);
    const lenFit = tracks.length >= 5 && tracks.length <= 20 ? 1 : clamp(tracks.length / 5, 0.2, 0.85);
    const completeness = (hasArt ? 0.35 : 0) + (hasYear ? 0.25 : 0) + lenFit * 0.4;

    // Listener affinity boost
    const likedHits = affinitySet ? tracks.filter(t => affinitySet.has(t.id)).length : 0;
    const affinity = clamp(likedHits / Math.max(1, Math.min(tracks.length, 6)), 0, 1);

    const score = Math.round(clamp(
      coherence * 28 +
      releasePurity * 22 +
      artistFocus * 16 +
      diversity * 14 +
      completeness * 12 +
      affinity * 8,
      10,
      100
    ));
    return { score, coherence: Math.round(coherence * 100) };
  }

  function sanitizeTrack(track) {
    if (!track || typeof track !== 'object') return track;
    const isAudius = String(track.source || '').toLowerCase() === 'audius' || String(track.id || '').startsWith('aud-');
    const next = { ...track };
    if (isAudius && next.album && isGenreOrLabelAlbum(next.album, next.label, 'Audius')) {
      if (!next.genre) next.genre = next.album;
      next.album = '';
    }
    if (next.art && typeof next.art === 'string' && !next.art.startsWith('data:')) {
      const up = upgradeArtworkUrl(next.art);
      if (up) next.art = up;
    }
    if (next.remoteArt && typeof next.remoteArt === 'string') {
      const upR = upgradeArtworkUrl(next.remoteArt);
      if (upR) next.remoteArt = upR;
    }
    return next;
  }

  function sanitizeTrackList(list) {
    if (!Array.isArray(list)) return [];
    return list.map(sanitizeTrack);
  }

  function isUsableCover(url, defaultArt) {
    const u = String(url || '').trim();
    return Boolean(u && u !== defaultArt && !u.startsWith('data:image/svg'));
  }

  function assignUniqueCovers(albums, usedSet, defaultArt) {
    const used = usedSet || new Set();
    for (const alb of albums) {
      const candidates = (alb.covers || []).filter(u => isUsableCover(u, defaultArt));
      const pick = candidates.find(u => !used.has(u)) || candidates[0] || '';
      if (pick) used.add(pick);
      alb.heroCover = pick;
    }
    return albums;
  }

  function formatDuration(totalSec) {
    const s = Math.max(0, Math.round(Number(totalSec) || 0));
    if (!s) return '0 min';
    const hrs = Math.floor(s / 3600);
    const mins = Math.max(1, Math.round((s % 3600) / 60));
    if (hrs > 0) return `${hrs} hr ${mins} min`;
    return `${Math.max(1, Math.round(s / 60))} min`;
  }

  function escapeHtmlSafe(str) {
    if (typeof root.escapeHtml === 'function') return root.escapeHtml(str);
    return escapeSvgText(str);
  }

  function buildSmartAlbumsFromTracks(opts) {
    const {
      tracks = [],
      likedTracks = [],
      recentTracks = [],
      downloads = [],
      playlists = [],
      customAlbums = [],
      customAlbumTracks = {},
      communityAlbums = null,
      downloadFolderLabel = 'Music/Svara',
      defaultArt = '',
      sortMode = 'count',
      dedupeTracksFn = (arr) => arr
    } = opts || {};

    const affinitySet = new Set([
      ...likedTracks.map(t => t && t.id).filter(Boolean),
      ...recentTracks.map(t => t && t.id).filter(Boolean),
      ...downloads.map(t => t && t.id).filter(Boolean)
    ]);

    const dnaMap = new Map();
    const map = new Map();
    const movieKeyIndex = []; // for fuzzy canonical release merging

    const addToAlbum = (key, meta, track) => {
      if (!key || !track) return;
      let bucket = map.get(key);
      if (!bucket) {
        bucket = {
          key,
          category: meta.category,
          categoryLabel: meta.categoryLabel || meta.category,
          releaseType: meta.releaseType || '',
          title: meta.title,
          subtitle: meta.subtitle || '',
          tagline: meta.tagline || '',
          searchQuery: meta.searchQuery || meta.title,
          isCustom: Boolean(meta.isCustom),
          customId: meta.customId || '',
          communityId: meta.communityId || '',
          isCommunity: Boolean(meta.isCommunity),
          isPublic: Boolean(meta.isPublic),
          creatorId: meta.creatorId || '',
          creatorName: meta.creatorName || '',
          createdAt: Number(meta.createdAt) || 0,
          ratingAvg: Number(meta.ratingAvg) || 0,
          ratingCount: Number(meta.ratingCount) || 0,
          ratingBayes: Number(meta.ratingBayes) || 0,
          yearHint: Number(meta.yearHint) || 0,
          tracks: [],
          trackIds: new Set()
        };
        map.set(key, bucket);
      }
      if (!bucket.trackIds.has(track.id)) {
        bucket.trackIds.add(track.id);
        bucket.tracks.push(track);
      }
    };

    const resolveMovieBucketKey = (rawName, isCompilation) => {
      const prefix = isCompilation ? 'compilation' : 'movie';
      const base = canonicalAlbumKey(rawName) || compactKey(rawName);
      if (!base) return '';
      if (isCompilation) return `${prefix}:${base}`;
      const fullKey = `${prefix}:${base}`;
      if (map.has(fullKey)) return fullKey;
      // Fuzzy merge near-identical release titles (e.g. slight spelling or subtitle variation)
      for (const entry of movieKeyIndex) {
        if (Math.abs(entry.base.length - base.length) <= 2 && base.length >= 6) {
          if (damerauLevenshtein(entry.base, base) <= 1 || tokenJaccard(entry.title, rawName) >= 0.85) {
            return entry.key;
          }
        }
      }
      movieKeyIndex.push({ base, title: rawName, key: fullKey });
      return fullKey;
    };

    if (likedTracks.length) {
      likedTracks.forEach(t => addToAlbum('saved:liked', { category: 'saved', categoryLabel: 'Collection', releaseType: 'COLLECTION', title: 'Liked Songs', searchQuery: 'popular hits' }, t));
    }
    if (downloads.length) {
      downloads.forEach(t => addToAlbum('saved:downloads', { category: 'saved', categoryLabel: 'Offline', releaseType: 'OFFLINE', title: 'Downloads', subtitle: downloadFolderLabel, searchQuery: 'popular hits' }, t));
    }
    if (recentTracks.length) {
      recentTracks.forEach(t => addToAlbum('saved:recent', { category: 'saved', categoryLabel: 'History', releaseType: 'HISTORY', title: 'Recently Played', searchQuery: 'popular hits' }, t));
    }
    playlists.forEach(pl => {
      if (pl && Array.isArray(pl.tracks) && pl.tracks.length) {
        pl.tracks.forEach(t => addToAlbum(`saved:pl:${pl.id}`, { category: 'saved', categoryLabel: 'Playlist', releaseType: 'PLAYLIST', title: pl.name, searchQuery: pl.name }, t));
      }
    });

    // User-created Community Albums (public & private)
    const commSource = Array.isArray(communityAlbums)
      ? communityAlbums
      : (root.SvaraCommunity && typeof root.SvaraCommunity.loadLocalAlbums === 'function'
          ? root.SvaraCommunity.loadLocalAlbums()
          : []);
    commSource.forEach(ca => {
      if (!ca || !ca.id || !ca.name) return;
      const key = `community:${ca.id}`;
      const q = String(ca.query || ca.name).trim();
      map.set(key, {
        key,
        category: 'community',
        categoryLabel: ca.isPublic ? 'Public Album' : 'Private Album',
        releaseType: ca.isPublic ? 'PUBLIC' : 'PRIVATE',
        title: ca.name,
        subtitle: ca.description || `Curated by ${ca.creatorName || 'Listener'}`,
        tagline: ca.description || '',
        searchQuery: q,
        isCommunity: true,
        communityId: ca.id,
        isPublic: Boolean(ca.isPublic),
        creatorId: ca.creatorId || '',
        creatorName: ca.creatorName || 'Listener',
        createdAt: Number(ca.createdAt) || Date.now(),
        ratingAvg: Number(ca.ratingAvg) || 0,
        ratingCount: Number(ca.ratingCount) || 0,
        ratingBayes: Number(ca.ratingBayes) || 0,
        yearHint: new Date(Number(ca.createdAt) || Date.now()).getFullYear(),
        tracks: [],
        trackIds: new Set()
      });
      const existingTracks = Array.isArray(ca.tracks) ? ca.tracks : [];
      existingTracks.forEach(t => addToAlbum(key, map.get(key), sanitizeTrack(t)));
    });

    customAlbums.forEach(ca => {
      if (!ca || !ca.id || !ca.name) return;
      const key = `custom:${ca.id}`;
      const q = String(ca.query || ca.name).trim();
      const qTokens = normalizeKey(q).split(' ').filter(w => w.length >= 2);
      const manual = customAlbumTracks[key] || [];
      map.set(key, {
        key,
        category: 'custom',
        categoryLabel: 'Custom',
        releaseType: 'CUSTOM',
        title: ca.name,
        subtitle: `Smart match: ${q}`,
        searchQuery: q,
        isCustom: true,
        customId: ca.id,
        yearHint: 0,
        tracks: [],
        trackIds: new Set()
      });
      manual.forEach(t => addToAlbum(key, { category: 'custom', categoryLabel: 'Custom', title: ca.name, searchQuery: q, isCustom: true, customId: ca.id }, t));
      if (qTokens.length) {
        tracks.forEach(t => {
          const hay = normalizeKey(`${t.title || ''} ${t.artist || ''} ${t.album || ''} ${t.genre || ''} ${t.language || ''} ${t.label || ''} ${t.year || ''}`);
          if (qTokens.every(tok => hay.includes(tok))) {
            addToAlbum(key, { category: 'custom', categoryLabel: 'Custom', title: ca.name, searchQuery: q, isCustom: true, customId: ca.id }, t);
          }
        });
      }
    });

    const sanitizedTracks = [];
    tracks.forEach(rawTrack => {
      const track = sanitizeTrack(rawTrack);
      if (!track || !track.id || !track.title) return;
      sanitizedTracks.push(track);
      dnaMap.set(track.id, extractTrackDNA(track, affinitySet));
      const year = extractYear(track);

      extractCleanArtists(track.artist).forEach(name => {
        const norm = compactKey(name);
        if (norm) {
          addToAlbum(`singer:${norm}`, {
            category: 'singer',
            categoryLabel: 'Singer',
            releaseType: 'ARTIST',
            title: name,
            searchQuery: name,
            yearHint: year
          }, track);
        }
      });

      const mv = extractMovieOrAlbum(track);
      if (mv.name) {
        const mKey = resolveMovieBucketKey(mv.name, mv.isCompilation);
        if (mKey) {
          addToAlbum(mKey, {
            category: mv.isCompilation ? 'compilation' : 'movie',
            categoryLabel: mv.isCompilation ? 'Compilation' : (mv.fromTitle ? 'Movie' : 'Album'),
            title: mv.name,
            searchQuery: `${mv.name} songs`,
            yearHint: year
          }, track);
        }
      }

      const lang = extractLanguage(track);
      if (lang) {
        addToAlbum(`language:${lang.toLowerCase()}`, {
          category: 'language',
          categoryLabel: 'Language',
          releaseType: 'REGIONAL',
          title: lang,
          searchQuery: `${lang} songs`,
          yearHint: year
        }, track);
      }

      if (year >= 1940) {
        const decade = year >= 2020 ? '2020s'
          : year >= 2010 ? '2010s'
          : year >= 2000 ? '2000s'
          : year >= 1990 ? '1990s'
          : year >= 1980 ? '1980s'
          : 'Classic Era';
        addToAlbum(`era:dec:${decade}`, {
          category: 'era',
          categoryLabel: 'Decade',
          releaseType: 'ERA MIX',
          title: decade,
          searchQuery: decade === 'Classic Era' ? 'classic old songs' : `${decade} hits`,
          yearHint: year
        }, track);
        if (lang) {
          addToAlbum(`era:lang:${decade}:${lang.toLowerCase()}`, {
            category: 'era',
            categoryLabel: 'Era Edition',
            releaseType: 'EDITION',
            title: `${decade} ${lang}`,
            searchQuery: `${decade} ${lang} hits`,
            yearHint: year
          }, track);
        }
      }

      const label = extractLabel(track);
      if (label) {
        const lKey = compactKey(label);
        if (lKey) {
          addToAlbum(`label:${lKey}`, {
            category: 'label',
            categoryLabel: 'Label',
            releaseType: 'LABEL',
            title: label,
            searchQuery: `${label} hits`,
            yearHint: year
          }, track);
        }
      }

      classifyMoods(track, year).forEach(m => {
        addToAlbum(`mood:${m.id}`, {
          category: 'mood',
          categoryLabel: 'Mood',
          releaseType: 'MOOD MIX',
          title: m.label,
          searchQuery: m.query,
          yearHint: year
        }, track);
      });
    });

    // Pre-register curated Mood Album shells so Mood Albums always appear & populate cleanly
    for (const rule of ALBUM_MOOD_RULES) {
      const mKey = `mood:${rule.id}`;
      if (!map.has(mKey)) {
        map.set(mKey, {
          key: mKey,
          category: 'mood',
          categoryLabel: 'Mood',
          releaseType: 'MOOD MIX',
          title: rule.label,
          subtitle: rule.subtitle || '',
          tagline: rule.subtitle || '',
          accentColor: rule.accent || '#4A7C59',
          searchQuery: rule.query,
          isCuratedMood: true,
          tracks: [],
          trackIds: new Set()
        });
      }
    }

    // Add complex 12-D DNA auto-clustered Smart Mix albums
    const autoClusters = buildAutoSmartClusters(sanitizedTracks, dnaMap, defaultArt);
    for (const sm of autoClusters) {
      if (!map.has(sm.key)) map.set(sm.key, sm);
    }

    Object.entries(customAlbumTracks).forEach(([key, extra]) => {
      const album = map.get(key);
      if (album && Array.isArray(extra)) {
        extra.forEach(t => addToAlbum(key, album, sanitizeTrack(t)));
      }
    });

    const prefs = (root.SvaraPro && typeof root.SvaraPro.getAlbumPrefs === 'function')
      ? root.SvaraPro.getAlbumPrefs()
      : {};
    const hiddenSet = new Set(Array.isArray(prefs.hiddenKeys) ? prefs.hiddenKeys : []);
    const pinnedSet = new Set(Array.isArray(prefs.pinnedKeys) ? prefs.pinnedKeys : []);
    const renamedMap = (prefs.renamedMap && typeof prefs.renamedMap === 'object') ? prefs.renamedMap : {};
    const mergedMap = (prefs.mergedMap && typeof prefs.mergedMap === 'object') ? prefs.mergedMap : {};
    const coverOverrides = (prefs.coverOverrides && typeof prefs.coverOverrides === 'object') ? prefs.coverOverrides : {};
    const minSongs = Math.max(1, Number(prefs.minSongs) || 1);
    const trackSort = prefs.trackSort || 'default';
    const effectiveSort = sortMode || prefs.sortMode || 'count';
    const showCats = (prefs.showCategories && typeof prefs.showCategories === 'object') ? prefs.showCategories : {};

    const albums = Array.from(map.values()).map(alb => {
      if (mergedMap[alb.key] && map.has(mergedMap[alb.key])) return null;
      Object.entries(mergedMap).forEach(([fromKey, toKey]) => {
        if (toKey === alb.key && map.has(fromKey)) {
          const donor = map.get(fromKey);
          donor.tracks.forEach(tr => {
            if (!alb.trackIds.has(tr.id)) {
              alb.trackIds.add(tr.id);
              alb.tracks.push(tr);
            }
          });
        }
      });
      if (renamedMap[alb.key]) alb.title = String(renamedMap[alb.key]).trim() || alb.title;
      alb.pinned = pinnedSet.has(alb.key);
      alb.hidden = hiddenSet.has(alb.key);
      alb.tracks = dedupeTracksFn(alb.tracks);
      if (trackSort === 'az') {
        alb.tracks.sort((a, b) => String(a.title || '').localeCompare(String(b.title || '')));
      } else if (trackSort === 'newest') {
        alb.tracks.sort((a, b) => (extractYear(b) - extractYear(a)) || String(a.title || '').localeCompare(String(b.title || '')));
      } else if (alb.category === 'mood' || alb.category === 'era' || alb.category === 'smartmix') {
        alb.tracks = sequenceTracksByArc(alb.tracks, dnaMap);
      }

      alb.count = alb.tracks.length;
      alb.totalSec = alb.tracks.reduce((acc, t) => acc + (Number(t.durationSec) || 0), 0);
      const qStats = scoreAlbumQuality(alb, dnaMap, affinitySet);
      alb.qualityScore = qStats.score;
      alb.coherence = alb.coherence || qStats.coherence;
      alb.releaseType = classifyReleaseType(alb);

      const covers = [];
      if (coverOverrides[alb.key] && isUsableCover(coverOverrides[alb.key], defaultArt)) {
        covers.push(coverOverrides[alb.key]);
      }
      const seenCover = new Set(covers);
      for (const t of alb.tracks) {
        const u = upgradeArtworkUrl(t.art) || (t.art && /^https?:\/\/(localhost|127\.0\.0\.1)/i.test(t.art) ? t.art : '');
        if (isUsableCover(u, defaultArt) && !seenCover.has(u)) {
          seenCover.add(u);
          covers.push(u);
          if (covers.length >= 12) break;
        }
      }
      alb.covers = covers;
      alb.heroCover = covers[0] || '';
      alb.maxYear = Math.max(alb.yearHint || 0, ...alb.tracks.map(extractYear));
      return alb;
    }).filter(Boolean).filter(alb => {
      if (alb.hidden) return false;
      if (alb.isCommunity || alb.isCustom || alb.category === 'saved' || alb.category === 'mood') return alb.category === 'mood' ? showCats.moods !== false : true;
      if (alb.category === 'era' && alb.categoryLabel === 'Era Edition' && alb.count < 3) return false;
      if (alb.count < minSongs) return false;
      if (alb.category === 'singer' && showCats.singers === false) return false;
      if (alb.category === 'movie' && showCats.movies === false) return false;
      if (alb.category === 'era' && showCats.eras === false) return false;
      if (alb.category === 'language' && showCats.languages === false) return false;
      return alb.count > 0;
    });

    albums.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      if (effectiveSort === 'az') return a.title.localeCompare(b.title);
      if (effectiveSort === 'duration') return (b.totalSec - a.totalSec) || (b.count - a.count);
      if (effectiveSort === 'newest') return (b.maxYear - a.maxYear) || (b.count - a.count);
      if (effectiveSort === 'quality') return (b.qualityScore - a.qualityScore) || (b.count - a.count);
      return (b.count - a.count) || (b.qualityScore - a.qualityScore) || (b.totalSec - a.totalSec) || a.title.localeCompare(b.title);
    });

    const byCat = new Map();
    for (const alb of albums) {
      const cat = (alb.category === 'saved' || alb.category === 'custom' || alb.category === 'community') ? 'saved' : alb.category;
      const arr = byCat.get(cat) || [];
      arr.push(alb);
      byCat.set(cat, arr);
    }
    byCat.forEach(list => assignUniqueCovers(list, new Set(), defaultArt));

    return albums;
  }

  function coverFor(alb, circular = false) {
    return (alb && alb.heroCover) || makeMonogramArt(alb && alb.title, circular);
  }

  function renderImgTag(alb, className, circular = false) {
    const src = escapeHtmlSafe(coverFor(alb, circular));
    const safeTitle = escapeHtmlSafe((alb && alb.title) || 'Svara');
    const fallbackAttr = `onerror="window.SvaraMedia&&window.SvaraMedia.applyImgFallback(this,this.dataset.title,'',${circular ? 'true' : 'false'})"`;
    return `<img src="${src}" data-title="${safeTitle}" ${fallbackAttr} alt="" class="${className}" loading="lazy" />`;
  }

  function renderMosaicOrImgHtml(alb, className, circular = false) {
    const useMosaic = !circular && alb && ['smartmix', 'mood', 'era', 'community', 'saved'].includes(alb.category) && Array.isArray(alb.covers) && alb.covers.length >= 4;
    if (!useMosaic) return renderImgTag(alb, className, circular);
    return `
      <div class="grid grid-cols-2 grid-rows-2 w-full h-full">
        ${alb.covers.slice(0, 4).map(u => `<img src="${escapeHtmlSafe(u)}" alt="" class="w-full h-full object-cover" loading="lazy" onerror="this.style.visibility='hidden'" />`).join('')}
      </div>
    `;
  }

  function formatDateSafe(ts) {
    if (root.SvaraCommunity && typeof root.SvaraCommunity.formatAlbumDate === 'function') {
      return root.SvaraCommunity.formatAlbumDate(ts);
    }
    const n = Number(ts) || Date.now();
    try { return new Date(n).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); }
    catch (_) { return new Date(n).toISOString().slice(0, 10); }
  }

  function formatRatingShort(avg, count) {
    if (root.SvaraCommunity && typeof root.SvaraCommunity.formatRatingSummary === 'function') {
      return root.SvaraCommunity.formatRatingSummary(avg, count);
    }
    return count > 0 ? `★ ${Number(avg).toFixed(1)} • ${count}` : 'Not rated yet';
  }

  function getAlbumPrimaryArtist(album) {
    if (!album || !Array.isArray(album.tracks) || !album.tracks.length) return '';
    if (album.category === 'singer' || album.category === 'mood' || album.category === 'language' || album.category === 'era' || album.isCommunity) return '';
    const counts = new Map();
    album.tracks.forEach(t => {
      extractCleanArtists(t && t.artist).forEach(name => {
        counts.set(name, (counts.get(name) || 0) + 1);
      });
    });
    if (!counts.size) return '';
    const sorted = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
    return sorted.length > 2 ? `${sorted[0][0]} & others` : sorted.map(x => x[0]).join(', ');
  }

  function renderAlbumCardHtml(album) {
    const safeKey = escapeHtmlSafe(album.key);
    const badge = album.isCommunity
      ? (album.isPublic ? 'PUBLIC' : 'PRIVATE')
      : (album.releaseType && ['ALBUM', 'EP', 'OST', 'SINGLE', 'SMART MIX'].includes(album.releaseType) ? album.releaseType : '');

    const primaryArtist = getAlbumPrimaryArtist(album);
    const subLine = album.isCommunity
      ? `by ${album.creatorName || 'Listener'} • ${formatDateSafe(album.createdAt)}`
      : [
          primaryArtist,
          `${album.count} song${album.count === 1 ? '' : 's'}`,
          album.maxYear >= 1950 ? String(album.maxYear) : (album.totalSec > 0 ? formatDuration(album.totalSec) : '')
        ].filter(Boolean).join(' • ');

    const ratingLine = album.isCommunity && album.isPublic
      ? `<div class="text-[10px] font-semibold mt-0.5 truncate" style="color:${album.ratingCount > 0 ? '#F5B301' : 'var(--text-muted)'};">${escapeHtmlSafe(formatRatingShort(album.ratingAvg, album.ratingCount))}</div>`
      : '';

    return `
      <button type="button" data-album-key="${safeKey}" onclick="openSmartAlbum(this.dataset.albumKey)" class="album-card svara-press group text-left flex flex-col gap-2 min-w-0">
        <div class="w-full aspect-square rounded-2xl overflow-hidden bg-[var(--bg-subtle)] relative border border-soft group-focus-within:outline-none">
          ${renderMosaicOrImgHtml(album, 'w-full h-full object-cover', false)}
          ${badge ? `<span class="absolute top-2 left-2 px-1.5 py-0.5 rounded-full text-[9px] font-bold tracking-wide bg-black/65 text-white backdrop-blur-sm">${escapeHtmlSafe(badge)}</span>` : ''}
          ${!album.isCommunity && album.qualityScore >= 78 ? `<span class="absolute bottom-2 right-2 px-1.5 py-0.5 rounded-full text-[9px] font-semibold font-mono tabular-nums bg-black/60 text-white backdrop-blur-sm">${album.qualityScore}</span>` : ''}
          <div class="absolute inset-0 flex items-end justify-end p-2 opacity-0 group-hover:opacity-100 transition-opacity duration-200 ease-out">
            <button type="button" onclick="event.stopPropagation(); playSmartAlbum('${safeKey}')" class="svara-press w-8 h-8 rounded-full accent-bg text-[var(--accent-ink,#0D1610)] flex items-center justify-center text-xs shadow-lg hover:scale-110 transition-transform" aria-label="Play ${escapeHtmlSafe(album.title)}" title="Play"><i data-lucide="play" class="w-3.5 h-3.5"></i></button>
            <button type="button" onclick="event.stopPropagation(); shuffleSmartAlbum('${safeKey}')" class="svara-press w-8 h-8 rounded-full subtle-bg border border-soft text-sec flex items-center justify-center text-xs ml-1.5 shadow-lg hover:scale-110 transition-transform" aria-label="Shuffle ${escapeHtmlSafe(album.title)}" title="Shuffle"><i data-lucide="shuffle" class="w-3.5 h-3.5"></i></button>
          </div>
        </div>
        <div class="min-w-0 px-0.5">
          <div class="text-[13px] font-semibold font-display leading-snug truncate">${escapeHtmlSafe(album.title)}</div>
          <div class="text-[11px] text-mut truncate">${escapeHtmlSafe(subLine)}</div>
          ${ratingLine}
        </div>
      </button>
    `;
  }

  function renderSingerAvatarHtml(album, compact = false) {
    const safeKey = escapeHtmlSafe(album.key);
    const sizeCls = compact ? 'w-[72px] h-[72px]' : 'w-full aspect-square max-w-[104px] mx-auto';
    return `
      <button type="button" data-album-key="${safeKey}" onclick="openSmartAlbum(this.dataset.albumKey)" class="svara-press flex flex-col items-center gap-2 text-center ${compact ? 'w-[76px] shrink-0' : 'min-w-0'}">
        <div class="${sizeCls} calm-artist-avatar rounded-full overflow-hidden bg-[var(--bg-subtle)]">
          ${renderImgTag(album, 'w-full h-full object-cover', true)}
        </div>
        <div class="w-full min-w-0">
          <div class="text-xs font-medium leading-tight truncate">${escapeHtmlSafe(album.title)}</div>
          ${compact ? '' : `<div class="text-[10px] text-mut truncate mt-0.5">${album.count} song${album.count === 1 ? '' : 's'}</div>`}
        </div>
      </button>
    `;
  }

  function renderMoodTileHtml(album) {
    const safeKey = escapeHtmlSafe(album.key);
    const countTxt = album.count > 0 ? `${album.count} song${album.count === 1 ? '' : 's'}` : 'Tap to load mix';
    return `
      <button type="button" data-album-key="${safeKey}" onclick="openSmartAlbum(this.dataset.albumKey)" class="calm-mood-tile svara-press flex items-center justify-between gap-2.5 text-left px-3.5 py-3 rounded-2xl min-w-0">
        <div class="min-w-0 flex-1">
          <div class="text-[13px] font-semibold truncate">${escapeHtmlSafe(album.title)}</div>
          <div class="text-[11px] text-mut truncate mt-0.5">${escapeHtmlSafe(countTxt)}</div>
        </div>
        <div class="w-10 h-10 rounded-lg overflow-hidden shrink-0 bg-[var(--bg-subtle)]">
          ${renderImgTag(album, 'w-full h-full object-cover', false)}
        </div>
      </button>
    `;
  }

  function renderMoodAlbumCardHtml(album) {
    const safeKey = escapeHtmlSafe(album.key);
    const countTxt = album.count > 0 ? `${album.count} songs` : 'Curated Mood';
    const tint = album.accentColor || '#4A7C59';
    return `
      <div class="album-card group surface border border-soft rounded-2xl p-2.5 flex flex-col gap-2 min-w-0">
        <button type="button" data-album-key="${safeKey}" onclick="openSmartAlbum(this.dataset.albumKey)" class="svara-press w-full text-left space-y-2">
          <div class="w-full aspect-square rounded-xl overflow-hidden bg-[var(--bg-subtle)] relative border border-soft" style="background:linear-gradient(135deg, ${tint}33, rgba(16,20,18,0.85));">
            ${album.count >= 4 ? renderMosaicOrImgHtml(album, 'w-full h-full object-cover', false) : renderImgTag(album, 'w-full h-full object-cover', false)}
            <span class="absolute top-2 left-2 px-1.5 py-0.5 rounded-full text-[9px] font-bold tracking-wide bg-black/65 text-white backdrop-blur-sm">MOOD</span>
            <span class="absolute bottom-2 right-2 px-1.5 py-0.5 rounded-full text-[9px] font-semibold bg-black/60 text-white backdrop-blur-sm">${escapeHtmlSafe(countTxt)}</span>
            <div class="absolute inset-0 flex items-end justify-end p-2 opacity-0 group-hover:opacity-100 transition-opacity duration-200 ease-out">
              <button type="button" onclick="event.stopPropagation(); playSmartAlbum('${safeKey}')" class="svara-press w-8 h-8 rounded-full accent-bg text-[var(--accent-ink,#0D1610)] flex items-center justify-center text-xs shadow-lg hover:scale-110 transition-transform" aria-label="Play ${escapeHtmlSafe(album.title)}" title="Play"><i data-lucide="play" class="w-3.5 h-3.5"></i></button>
              <button type="button" onclick="event.stopPropagation(); shuffleSmartAlbum('${safeKey}')" class="svara-press w-8 h-8 rounded-full subtle-bg border border-soft text-sec flex items-center justify-center text-xs ml-1.5 shadow-lg hover:scale-110 transition-transform" aria-label="Shuffle ${escapeHtmlSafe(album.title)}" title="Shuffle"><i data-lucide="shuffle" class="w-3.5 h-3.5"></i></button>
            </div>
          </div>
          <div class="min-w-0 px-0.5">
            <div class="text-[13px] font-semibold leading-snug truncate">${escapeHtmlSafe(album.title)}</div>
            <div class="text-[11px] text-mut truncate">${escapeHtmlSafe(album.subtitle || album.searchQuery || 'Mood mix')}</div>
          </div>
        </button>
      </div>
    `;
  }

  function getHomeMoodAlbums(albums, hour = new Date().getHours()) {
    const moodList = (Array.isArray(albums) ? albums : []).filter(a => a && a.category === 'mood');
    const timeOrder = hour < 11
      ? ['chill', 'devotional', 'instrumental', 'romantic', 'travel', 'retro', 'lofi', 'party', 'energy', 'sad']
      : (hour < 17
        ? ['instrumental', 'chill', 'travel', 'energy', 'romantic', 'retro', 'party', 'lofi', 'devotional', 'sad']
        : (hour < 21
          ? ['romantic', 'travel', 'party', 'chill', 'retro', 'energy', 'lofi', 'sad', 'instrumental', 'devotional']
          : ['lofi', 'chill', 'sad', 'romantic', 'instrumental', 'retro', 'travel', 'devotional', 'party', 'energy']));
    const rankMap = new Map(timeOrder.map((id, idx) => [`mood:${id}`, idx]));
    return moodList.slice().sort((a, b) => {
      const ra = rankMap.has(a.key) ? rankMap.get(a.key) : 99;
      const rb = rankMap.has(b.key) ? rankMap.get(b.key) : 99;
      return ra - rb;
    });
  }

  function renderAlbumsView(ctx) {
    const { state, albums, renderTrackRows, backIconSvg, playIconSvg } = ctx;

    // Detail View
    if (state.activeAlbumKey) {
      const alb = root._smartAlbumsMap && root._smartAlbumsMap.get(state.activeAlbumKey);
      if (!alb) {
        state.activeAlbumKey = null;
      } else {
        const safeKey = escapeHtmlSafe(alb.key);
        const isSinger = alb.category === 'singer';
        const isCommunity = Boolean(alb.isCommunity);
        const myProfile = (root.SvaraCommunity && typeof root.SvaraCommunity.getProfile === 'function')
          ? root.SvaraCommunity.getProfile()
          : { userId: '' };
        const isOwner = isCommunity && alb.creatorId && alb.creatorId === myProfile.userId;

        const primaryArtist = getAlbumPrimaryArtist(alb);
        const metaBits = isCommunity
          ? [
              `Made by ${alb.creatorName || 'Listener'}`,
              formatDateSafe(alb.createdAt),
              `${alb.count} song${alb.count === 1 ? '' : 's'}`,
              alb.totalSec > 0 ? formatDuration(alb.totalSec) : ''
            ].filter(Boolean)
          : [
              primaryArtist,
              `${alb.count} song${alb.count === 1 ? '' : 's'}`,
              alb.totalSec > 0 ? formatDuration(alb.totalSec) : '',
              alb.maxYear >= 1950 ? String(alb.maxYear) : '',
              alb.coherence ? `${alb.coherence}% cohesion` : ''
            ].filter(Boolean);
        const isNumberedRelease = ['movie', 'compilation'].includes(alb.category);

        const ratingWidgetHtml = (isCommunity && root.SvaraCommunity && typeof root.SvaraCommunity.renderStarRatingWidgetHtml === 'function')
          ? root.SvaraCommunity.renderStarRatingWidgetHtml(alb.communityId)
          : '';

        return `
          <div class="space-y-5">
            <button type="button" onclick="closeSmartAlbum()" class="svara-press inline-flex items-center gap-1 px-3 py-1.5 rounded-full subtle-bg border border-soft text-xs font-medium text-sec hover:bg-[var(--bg-hover)]">
              ${backIconSvg} Albums
            </button>
            <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4 p-4 sm:p-5 rounded-3xl surface border border-soft">
              <div class="flex items-center gap-4 min-w-0">
                <div class="w-20 h-20 sm:w-28 sm:h-28 shrink-0 ${isSinger ? 'rounded-full' : 'rounded-2xl'} overflow-hidden bg-[var(--bg-subtle)] border border-soft shadow-sm">
                  ${renderMosaicOrImgHtml(alb, 'w-full h-full object-cover', isSinger)}
                </div>
                <div class="min-w-0">
                  <div class="flex flex-wrap items-center gap-1.5">
                    <span class="px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider ${isCommunity && alb.isPublic ? 'accent-bg' : 'accent-soft-bg'}">${escapeHtmlSafe(alb.releaseType || alb.categoryLabel)}</span>
                    ${!isCommunity && alb.qualityScore ? `<span class="text-[10px] font-semibold text-mut">Score ${alb.qualityScore}/100</span>` : ''}
                  </div>
                  <h1 class="text-xl sm:text-2xl font-semibold font-display mt-1 break-words">${escapeHtmlSafe(alb.title)}</h1>
                  ${alb.tagline ? `<p class="text-xs text-sec mt-0.5 break-words">${escapeHtmlSafe(alb.tagline)}</p>` : ''}
                  <p class="text-[11px] text-mut font-mono tabular-nums mt-1">${escapeHtmlSafe(metaBits.join(' • ') || 'Album')}</p>
                </div>
              </div>
              <div class="flex flex-wrap items-center gap-2 shrink-0">
                ${alb.count ? `
                  <button type="button" data-album-key="${safeKey}" onclick="playSmartAlbum(this.dataset.albumKey)" class="svara-press px-4 py-2 rounded-full accent-bg text-xs font-medium flex items-center gap-1.5">
                    ${playIconSvg} Play
                  </button>
                  <button type="button" data-album-key="${safeKey}" onclick="shuffleSmartAlbum(this.dataset.albumKey)" class="svara-press px-3.5 py-2 rounded-full subtle-bg border border-soft text-xs font-medium text-sec">Shuffle</button>
                  <button type="button" data-album-key="${safeKey}" onclick="saveSmartAlbumAsPlaylist(this.dataset.albumKey)" class="svara-press px-3.5 py-2 rounded-full subtle-bg border border-soft text-xs font-medium text-sec">Save</button>
                ` : ''}
                ${isOwner ? `
                  <button type="button" onclick="window.SvaraCommunity.openAddSongsToAlbumModal('${escapeHtmlSafe(alb.communityId)}')" class="svara-press px-3.5 py-2 rounded-full accent-soft-bg text-xs font-semibold">+ Add Songs</button>
                ` : ''}
                <button type="button" data-album-key="${safeKey}" onclick="fetchMoreForSmartAlbum(this.dataset.albumKey)" ${state.albumFetchLoading ? 'disabled' : ''} class="svara-press px-3.5 py-2 rounded-full subtle-bg border border-soft text-xs font-semibold text-sec disabled:opacity-60">
                  ${state.albumFetchLoading ? 'Loading…' : (alb.category === 'mood' ? 'Refresh Mood' : 'More Songs')}
                </button>
                ${isOwner ? (
                  alb.isPublic
                    ? `<button type="button" onclick="window.SvaraCommunity.confirmToggleVisibility('${escapeHtmlSafe(alb.communityId)}', false)" class="svara-press px-3 py-2 rounded-full subtle-bg border border-soft text-xs font-medium text-sec">Make Private</button>`
                    : `<button type="button" onclick="window.SvaraCommunity.promptMakeAlbumPublic('${escapeHtmlSafe(alb.communityId)}')" class="svara-press px-3 py-2 rounded-full accent-soft-bg text-xs font-semibold">Make Public</button>`
                ) : ''}
                ${isOwner ? `
                  <button type="button" onclick="window.SvaraCommunity.confirmDeleteAlbum('${escapeHtmlSafe(alb.communityId)}')" class="svara-press px-3 py-2 rounded-full subtle-bg text-xs font-medium text-[var(--warm)]">Delete</button>
                ` : ''}
                ${alb.isCustom ? `
                  <button type="button" data-custom-id="${escapeHtmlSafe(alb.customId)}" onclick="deleteCustomAlbum(this.dataset.customId)" class="svara-press px-3 py-2 rounded-full subtle-bg text-xs font-medium text-[var(--warm)]">Delete</button>
                ` : ''}
                <button type="button" data-album-key="${safeKey}" onclick="window.SvaraPro&&window.SvaraPro.openAlbumOptions(this.dataset.albumKey)" title="Album options" aria-label="Album options" class="svara-press w-9 h-9 rounded-full subtle-bg border border-soft flex items-center justify-center text-sec">
                  <svg class="w-4 h-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg>
                </button>
              </div>
            </div>

            ${ratingWidgetHtml}

            ${alb.count
              ? renderTrackRows(alb.tracks, 'smartAlbumView', isNumberedRelease ? { variant: 'album' } : undefined)
              : `<div class="p-8 text-center rounded-2xl subtle-bg space-y-2">
                   <div class="text-sm font-semibold">${alb.category === 'mood' ? 'Loading mood mix…' : 'No songs here yet'}</div>
                   <p class="text-xs text-sec">${isOwner ? 'Tap "+ Add Songs" to pick tracks from your library or search live.' : `Tap "More Songs" to fetch tracks for "${escapeHtmlSafe(alb.searchQuery)}".`}</p>
                   ${isOwner ? `<button type="button" onclick="window.SvaraCommunity.openAddSongsToAlbumModal('${escapeHtmlSafe(alb.communityId)}')" class="svara-press mt-2 px-4 py-2 rounded-full accent-bg text-xs font-semibold">+ Add Songs</button>` : ''}
                 </div>`
            }
          </div>
        `;
      }
    }

    const simpleTabs = [
      { id: 'featured',  label: 'All' },
      { id: 'mood',      label: 'Moods' },
      { id: 'private',   label: 'Private' },
      { id: 'community', label: 'Public' },
      { id: 'singer',    label: 'Singers' },
      { id: 'movie',     label: 'Movies' },
      { id: 'more',      label: 'More' }
    ];
    const activeTab = simpleTabs.some(t => t.id === state.albumsTab) ? state.albumsTab : 'featured';
    const qRaw = String(state.albumsQuery || '').trim();
    const qNorm = normalizeKey(qRaw);
    const matchesQuery = (alb, extra = '') => !qNorm || normalizeKey(`${alb.title} ${alb.creatorName || ''} ${extra}`).includes(qNorm);

    const tabsHtml = `
      <div class="calm-album-tabs" role="tablist" aria-label="Album categories">
        ${simpleTabs.map(tab => {
          const active = activeTab === tab.id;
          return `<button type="button" role="tab" aria-selected="${active}" onclick="setAlbumsTab('${tab.id}')" class="calm-album-tab ${active ? 'is-active' : ''}">${escapeHtmlSafe(tab.label)}</button>`;
        }).join('')}
      </div>
    `;

    const myUser = (root.SvaraCommunity && typeof root.SvaraCommunity.getUsername === 'function')
      ? root.SvaraCommunity.getUsername()
      : '';
    const createInviteHtml = `
      <div class="p-3.5 sm:p-4 rounded-2xl surface border border-soft flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div class="min-w-0">
          <div class="text-xs font-semibold">Make your own album &amp; share it</div>
          <div class="text-[11px] text-mut mt-0.5">${myUser ? `Creating as ${escapeHtmlSafe(myUser)} • Ask permission before making public` : 'Pick a username in Settings or while creating • Collect 1–5 star ratings'}</div>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          ${!myUser ? `<button type="button" onclick="openSettingsModal()" class="svara-press px-3 py-1.5 rounded-full subtle-bg border border-soft text-xs font-medium text-sec">Set Username</button>` : ''}
          <button type="button" onclick="openCreateCustomAlbumModal()" class="svara-press px-3.5 py-1.5 rounded-full accent-bg text-xs font-semibold">Create Album</button>
        </div>
      </div>
    `;

    let bodyHtml = '';
    if (activeTab === 'community') {
      const sortMode = (root.SvaraCommunity && typeof root.SvaraCommunity.getSort === 'function')
        ? root.SvaraCommunity.getSort()
        : 'top';
      const pubAlbums = albums
        .filter(a => a.isCommunity && a.isPublic && matchesQuery(a, a.subtitle))
        .slice()
        .sort((a, b) => {
          if (sortMode === 'newest') return (b.createdAt - a.createdAt);
          if (sortMode === 'most_rated') return (b.ratingCount - a.ratingCount) || (b.ratingAvg - a.ratingAvg) || (b.createdAt - a.createdAt);
          return (b.ratingBayes - a.ratingBayes) || (b.ratingCount - a.ratingCount) || (b.createdAt - a.createdAt);
        });
      const sortChips = [
        ['top', 'Top Rated'],
        ['newest', 'Newest'],
        ['most_rated', 'Most Rated']
      ].map(([id, lbl]) => `
        <button type="button" onclick="window.SvaraCommunity&&window.SvaraCommunity.setCommunitySort('${id}')" class="cz-chip py-1 px-3 text-[11px] ${sortMode === id ? 'is-active' : ''}">${lbl}</button>
      `).join('');

      const syncNote = (root.SvaraCommunity && root.SvaraCommunity.getSyncStatus && root.SvaraCommunity.getSyncStatus() === 'live')
        ? 'Synced live with everyone'
        : 'Saved locally on device (auto-syncs when cloud is enabled)';

      bodyHtml = `
        <div class="space-y-4 pt-1">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-1.5">${sortChips}</div>
            <span class="text-[10px] text-mut">${escapeHtmlSafe(syncNote)}</span>
          </div>
          ${pubAlbums.length ? `
            <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-x-3.5 gap-y-5">
              ${pubAlbums.map(renderAlbumCardHtml).join('')}
            </div>
          ` : `
            <div class="p-8 text-center rounded-2xl subtle-bg space-y-2">
              <div class="text-sm font-semibold">No public albums yet</div>
              <p class="text-xs text-sec">Be the first to make an album, allow public sharing, and let everyone rate it with stars.</p>
              <button type="button" onclick="openCreateCustomAlbumModal()" class="svara-press mt-2 px-4 py-2 rounded-full accent-bg text-xs font-semibold">Create First Public Album</button>
            </div>
          `}
        </div>
      `;
    } else if (activeTab === 'mood') {
      const moodAlbums = getHomeMoodAlbums(albums.filter(a => a.category === 'mood' && matchesQuery(a, a.subtitle)));
      assignUniqueCovers(moodAlbums, new Set(), ctx.defaultArt || '');
      bodyHtml = moodAlbums.length ? `
        <div class="space-y-4 pt-1">
          <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-x-3.5 gap-y-5">
            ${moodAlbums.map(renderMoodAlbumCardHtml).join('')}
          </div>
        </div>
      ` : `<div class="p-8 text-center rounded-2xl subtle-bg text-xs text-sec">No matching mood albums.</div>`;
    } else if (activeTab === 'private') {
      const privAlbums = albums.filter(a => ((a.isCommunity && !a.isPublic) || a.isCustom) && matchesQuery(a, a.subtitle));
      assignUniqueCovers(privAlbums, new Set(), ctx.defaultArt || '');
      bodyHtml = `
        <div class="space-y-4 pt-1">
          <div class="flex flex-wrap items-center justify-between gap-2 p-3.5 rounded-2xl subtle-bg border border-soft">
            <div class="min-w-0">
              <div class="text-xs font-semibold">Private Albums (Only on your device)</div>
              <div class="text-[11px] text-mut">Build personal albums from Liked Songs, Playlists, Queue, or live search</div>
            </div>
            <div class="flex items-center gap-2 shrink-0">
              <button type="button" onclick="window.SvaraCommunity&&window.SvaraCommunity.openCreateAlbumModal({isPublic:false})" class="svara-press px-3.5 py-1.5 rounded-full accent-bg text-xs font-semibold">+ Private Album</button>
              <button type="button" onclick="window.makePrivateAlbumFromLiked&&window.makePrivateAlbumFromLiked()" class="svara-press px-3 py-1.5 rounded-full surface border border-soft text-xs font-medium text-sec">From Liked</button>
            </div>
          </div>
          ${privAlbums.length ? `
            <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-x-3.5 gap-y-5">
              ${privAlbums.map(renderAlbumCardHtml).join('')}
            </div>
          ` : `
            <div class="p-8 text-center rounded-2xl subtle-bg space-y-2">
              <div class="text-sm font-semibold">No private albums yet</div>
              <p class="text-xs text-sec">Pick songs from your library or live search to make your own private album.</p>
              <button type="button" onclick="window.SvaraCommunity&&window.SvaraCommunity.openCreateAlbumModal({isPublic:false})" class="svara-press mt-2 px-4 py-2 rounded-full accent-bg text-xs font-semibold">Create Private Album</button>
            </div>
          `}
        </div>
      `;
    } else if (activeTab === 'featured') {
      const publicTop = albums.filter(a => a.isCommunity && a.isPublic && matchesQuery(a)).slice(0, 4);
      const privateTop = albums.filter(a => a.isCommunity && !a.isPublic && matchesQuery(a)).slice(0, 4);
      const rawSmartMixes = albums.filter(a => a.category === 'smartmix' && matchesQuery(a));
      const smartMixLimit = rawSmartMixes.length >= 4 ? 4 : (rawSmartMixes.length >= 2 ? 2 : rawSmartMixes.length);
      const smartMixes = rawSmartMixes.slice(0, smartMixLimit);
      const singers = albums.filter(a => a.category === 'singer' && matchesQuery(a));
      const movies = albums.filter(a => a.category === 'movie' && matchesQuery(a));
      const moods = getHomeMoodAlbums(albums.filter(a => a.category === 'mood' && matchesQuery(a)));
      const savedCustom = albums.filter(a => (a.category === 'custom' || a.category === 'saved') && matchesQuery(a));

      const topSingers = singers.slice(0, 10);
      const multiMovies = movies.filter(a => a.count >= 2);
      const topMovies = (multiMovies.length >= 4 ? multiMovies : movies).slice(0, 6);
      const topMoods = moods.slice(0, 6);

      const usedOnFeatured = new Set();
      assignUniqueCovers(topSingers, usedOnFeatured, ctx.defaultArt || '');
      assignUniqueCovers(topMovies, usedOnFeatured, ctx.defaultArt || '');
      assignUniqueCovers(topMoods, usedOnFeatured, ctx.defaultArt || '');

      const sections = [];
      if (privateTop.length) {
        sections.push(`
          <section class="space-y-3">
            <div class="flex items-center justify-between px-0.5">
              <h2 class="text-sm font-semibold">Your Private Albums</h2>
              <button type="button" onclick="setAlbumsTab('private')" class="text-xs font-medium text-[var(--accent)]">See all</button>
            </div>
            <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-x-3.5 gap-y-5">
              ${privateTop.map(renderAlbumCardHtml).join('')}
            </div>
          </section>
        `);
      }
      if (publicTop.length) {
        sections.push(`
          <section class="space-y-3">
            <div class="flex items-center justify-between px-0.5">
              <h2 class="text-sm font-semibold">Public Community Albums</h2>
              <button type="button" onclick="setAlbumsTab('community')" class="text-xs font-medium text-[var(--accent)]">See all</button>
            </div>
            <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-x-3.5 gap-y-5">
              ${publicTop.map(renderAlbumCardHtml).join('')}
            </div>
          </section>
        `);
      }
      if (smartMixes.length) {
        sections.push(`
          <section class="space-y-3">
            <div class="flex items-center justify-between px-0.5">
              <h2 class="text-sm font-semibold">Smart Mix Editions</h2>
              <span class="text-[10px] font-medium text-mut">Auto-curated</span>
            </div>
            <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-x-3.5 gap-y-5">
              ${smartMixes.map(renderAlbumCardHtml).join('')}
            </div>
          </section>
        `);
      }
      if (topSingers.length) {
        sections.push(`
          <section class="space-y-3">
            <div class="flex items-center justify-between px-0.5">
              <h2 class="text-sm font-semibold">Singers</h2>
              ${singers.length > topSingers.length ? `<button type="button" onclick="setAlbumsTab('singer')" class="text-xs font-medium text-[var(--accent)]">See all</button>` : ''}
            </div>
            <div class="svara-carousel flex overflow-x-auto no-scrollbar gap-3.5 pb-1 -mx-1 px-1">
              ${topSingers.map(a => renderSingerAvatarHtml(a, true)).join('')}
            </div>
          </section>
        `);
      }
      if (topMovies.length) {
        sections.push(`
          <section class="space-y-3">
            <div class="flex items-center justify-between px-0.5">
              <h2 class="text-sm font-semibold">Movies &amp; Albums</h2>
              ${movies.length > topMovies.length ? `<button type="button" onclick="setAlbumsTab('movie')" class="text-xs font-medium text-[var(--accent)]">See all</button>` : ''}
            </div>
            <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-x-3.5 gap-y-5">
              ${topMovies.map(renderAlbumCardHtml).join('')}
            </div>
          </section>
        `);
      }
      if (topMoods.length) {
        sections.push(`
          <section class="space-y-3">
            <div class="flex items-center justify-between px-0.5">
              <h2 class="text-sm font-semibold">Moods</h2>
              <button type="button" onclick="setAlbumsTab('more')" class="text-xs font-medium text-[var(--accent)]">More</button>
            </div>
            <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-2.5">
              ${topMoods.map(renderMoodTileHtml).join('')}
            </div>
          </section>
        `);
      }
      if (!sections.length && savedCustom.length) {
        assignUniqueCovers(savedCustom, new Set(), ctx.defaultArt || '');
        sections.push(`
          <section class="space-y-3">
            <h2 class="text-sm font-semibold px-0.5">Your Collections</h2>
            <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-x-3.5 gap-y-5">
              ${savedCustom.slice(0, 6).map(renderAlbumCardHtml).join('')}
            </div>
          </section>
        `);
      }

      bodyHtml = sections.length
        ? `<div class="space-y-6 pt-1">${sections.join('')}</div>`
        : `<div class="p-8 text-center rounded-2xl subtle-bg text-xs text-sec">Play or search a few songs to see smart albums, singers, movies, and moods here.</div>`;
    } else if (activeTab === 'singer') {
      const list = albums.filter(a => a.category === 'singer' && matchesQuery(a));
      const multi = list.filter(a => a.count >= 2);
      const showAll = qNorm || state.albumsShowAllSingers || multi.length < 3;
      const visible = showAll ? list : multi;
      assignUniqueCovers(visible, new Set(), ctx.defaultArt || '');
      const hiddenCount = list.length - visible.length;

      bodyHtml = visible.length ? `
        <div class="space-y-5 pt-1">
          <div class="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 xl:grid-cols-8 2xl:grid-cols-10 gap-x-3 gap-y-5">
            ${visible.map(a => renderSingerAvatarHtml(a, false)).join('')}
          </div>
          ${hiddenCount > 0 ? `
            <div class="flex justify-center">
              <button type="button" onclick="state.albumsShowAllSingers = true; renderCurrentView();" class="svara-press px-4 py-2 rounded-full subtle-bg border border-soft text-xs font-medium text-sec hover:bg-[var(--bg-hover)]">
                Show ${hiddenCount} more
              </button>
            </div>
          ` : ''}
        </div>
      ` : `<div class="p-8 text-center rounded-2xl subtle-bg text-xs text-sec">No singers found yet. Play or search a few songs first.</div>`;
    } else if (activeTab === 'movie') {
      const list = albums.filter(a => a.category === 'movie' && matchesQuery(a));
      const multi = list.filter(a => a.count >= 2);
      const showAll = qNorm || state.albumsShowAllSingers || multi.length < 2;
      const visible = showAll ? list : multi;
      assignUniqueCovers(visible, new Set(), ctx.defaultArt || '');
      const hiddenCount = list.length - visible.length;

      bodyHtml = visible.length ? `
        <div class="space-y-5 pt-1">
          <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-x-3.5 gap-y-5">
            ${visible.map(renderAlbumCardHtml).join('')}
          </div>
          ${hiddenCount > 0 ? `
            <div class="flex justify-center">
              <button type="button" onclick="state.albumsShowAllSingers = true; renderCurrentView();" class="svara-press px-4 py-2 rounded-full subtle-bg border border-soft text-xs font-medium text-sec hover:bg-[var(--bg-hover)]">
                Show ${hiddenCount} more
              </button>
            </div>
          ` : ''}
        </div>
      ` : `<div class="p-8 text-center rounded-2xl subtle-bg text-xs text-sec">No movies or albums found yet. Play or search a few songs first.</div>`;
    } else {
      const moreGroups = [
        { label: 'Your Created Albums', items: albums.filter(a => a.isCommunity && matchesQuery(a, a.creatorName)) },
        { label: 'Smart Mix Editions', items: albums.filter(a => a.category === 'smartmix' && matchesQuery(a, a.tagline)) },
        { label: 'Saved & Custom', items: albums.filter(a => (a.category === 'custom' || a.category === 'saved') && matchesQuery(a, a.categoryLabel)) },
        { label: 'Moods', items: albums.filter(a => a.category === 'mood' && matchesQuery(a, a.categoryLabel)) },
        { label: 'Languages', items: albums.filter(a => a.category === 'language' && matchesQuery(a, a.categoryLabel)) },
        { label: 'Decades & Era Editions', items: albums.filter(a => a.category === 'era' && matchesQuery(a, a.categoryLabel)) },
        { label: 'Labels', items: albums.filter(a => a.category === 'label' && matchesQuery(a, a.categoryLabel)) }
      ];
      const usedMore = new Set();
      const sections = [];
      for (const grp of moreGroups) {
        if (!grp.items.length) continue;
        assignUniqueCovers(grp.items, usedMore, ctx.defaultArt || '');
        sections.push(`
          <section class="space-y-2">
            <h2 class="text-[11px] font-semibold uppercase tracking-wider text-mut px-1">${escapeHtmlSafe(grp.label)}</h2>
            <div class="divide-y divide-[var(--border-soft)] surface border border-soft rounded-2xl overflow-hidden">
              ${grp.items.map(alb => {
                const safeKey = escapeHtmlSafe(alb.key);
                const subMeta = alb.isCommunity
                  ? `${alb.isPublic ? 'Public' : 'Private'} • by ${alb.creatorName} • ${formatDateSafe(alb.createdAt)}`
                  : `${alb.count} song${alb.count === 1 ? '' : 's'}${alb.releaseType ? ` • ${alb.releaseType}` : ''}`;
                return `
                  <button type="button" data-album-key="${safeKey}" onclick="openSmartAlbum(this.dataset.albumKey)" class="svara-track-row w-full flex items-center gap-3 px-3.5 py-2.5 text-left hover:bg-[var(--bg-hover)]">
                    <div class="w-10 h-10 rounded-xl overflow-hidden shrink-0 bg-[var(--bg-subtle)]">
                      ${renderMosaicOrImgHtml(alb, 'w-full h-full object-cover', false)}
                    </div>
                    <div class="min-w-0 flex-1">
                      <div class="text-sm font-medium truncate">${escapeHtmlSafe(alb.title)}</div>
                      <div class="text-[11px] text-mut truncate">${escapeHtmlSafe(subMeta)}</div>
                    </div>
                    <span class="text-sm text-mut shrink-0">›</span>
                  </button>
                `;
              }).join('')}
            </div>
          </section>
        `);
      }
      bodyHtml = sections.length
        ? `<div class="space-y-5 pt-1">${sections.join('')}</div>`
        : `<div class="p-8 text-center rounded-2xl subtle-bg text-xs text-sec">No matching collections.</div>`;
    }

    return `
      <div class="space-y-4">
        <div class="flex items-center justify-between gap-2">
          <h1 class="text-2xl font-semibold tracking-tight">Albums</h1>
          <div class="flex items-center gap-2 shrink-0">
            <button type="button" onclick="toggleAlbumsFilter()" title="Filter albums" aria-label="Filter albums" class="svara-press w-9 h-9 rounded-full subtle-bg border border-soft flex items-center justify-center text-sec">
              <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
            </button>
            <button type="button" onclick="window.SvaraPro&&window.SvaraPro.openAlbumSettings()" title="Album settings" aria-label="Album settings" class="svara-press w-9 h-9 rounded-full subtle-bg border border-soft flex items-center justify-center text-sec">
              <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="18" x2="20" y2="18"/><circle cx="8" cy="6" r="2" fill="var(--bg-surface)"/><circle cx="16" cy="12" r="2" fill="var(--bg-surface)"/><circle cx="10" cy="18" r="2" fill="var(--bg-surface)"/></svg>
            </button>
            <button type="button" onclick="openCreateCustomAlbumModal()" title="Create album" aria-label="Create album" class="svara-press px-3 h-9 rounded-full accent-bg text-xs font-medium flex items-center gap-1">+ New</button>
          </div>
        </div>

        ${createInviteHtml}

        ${(state.albumsFilterOpen || qRaw) ? `
          <input
            id="albums-filter-input"
            type="text"
            value="${escapeHtmlSafe(state.albumsQuery || '')}"
            oninput="setAlbumsQuery(this.value)"
            placeholder="Search albums, creators, singers, movies, moods…"
            class="w-full px-3.5 py-2 rounded-full subtle-bg border border-soft text-xs focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
          />
        ` : ''}

        ${tabsHtml}
        ${bodyHtml}
      </div>
    `;
  }

  const SvaraMedia = {
    upgradeArtworkUrl,
    makeMonogramArt,
    applyImgFallback,
    isCompilationAlbum,
    isGenreOrLabelAlbum,
    cleanRawAlbum,
    canonicalReleaseTitle,
    canonicalAlbumKey,
    damerauLevenshtein,
    tokenJaccard,
    cleanArtistName,
    extractCleanArtists,
    extractMovieOrAlbum,
    extractYear,
    extractLanguage,
    extractLabel,
    classifyMoods,
    extractTrackDNA,
    cosineSim,
    computeCentroid,
    sequenceTracksByArc,
    buildAutoSmartClusters,
    classifyReleaseType,
    scoreAlbumQuality,
    sanitizeTrack,
    sanitizeTrackList,
    assignUniqueCovers,
    normalizeKey,
    compactKey,
    formatDuration,
    ALBUM_MOOD_RULES,
    DNA_DIMS
  };

  const SvaraAlbums = {
    buildSmartAlbumsFromTracks,
    renderAlbumsView,
    renderAlbumCardHtml,
    renderSingerAvatarHtml,
    renderMoodTileHtml,
    renderMoodAlbumCardHtml,
    getHomeMoodAlbums
  };

  root.SvaraMedia = SvaraMedia;
  root.SvaraAlbums = SvaraAlbums;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { SvaraMedia, SvaraAlbums };
  }
})(typeof window !== 'undefined' ? window : globalThis);
