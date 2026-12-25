// =========================================================================
// Svara Media Artwork & Smart Albums Engine (Modular JS)
// Mirrors com.abhi.svara.SvaraMetadataEngine (Kotlin) so WebView rendering
// is instant (0ms) and consistent with native Android widgets & downloads.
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
    { id: 'romantic',     label: 'Romantic',   query: 'romantic love songs',         re: /\b(love|ishq|pyaar|pyar|mohabbat|dil|prem|prema|kadhal|kaadhal|priya|heart|romantic|valentine|tum|tere|tera|jaan|darling|crush|humsafar|sajna|saathiya)\b/i },
    { id: 'chill',        label: 'Chill',      query: 'chill acoustic unplugged',    re: /\b(chill|acoustic|unplugged|calm|peace|breeze|soft|ambient|rain|coffee|chai|morning|evening|unwind|soothing|gentle|melody|melodies)\b/i },
    { id: 'lofi',         label: 'Late Night', query: 'lofi late night chill',       re: /\b(lofi|lo-fi|reverb|slowed|night|midnight|sleep|dream|moon|chaand|chand|raat|insomnia|moonlight|stars)\b/i },
    { id: 'sad',          label: 'Heartbreak', query: 'sad heartbreak songs',        re: /\b(sad|alone|broken|cry|tears|miss|bewafa|judai|yaad|tanhai|pain|hurt|goodbye|dard|alvida|breakup|lonely)\b/i },
    { id: 'party',        label: 'Party',      query: 'party dance hits',            re: /\b(party|dance|club|dj|remix|beat|nach|bhangra|mass|groove|disco|bass|celebrate|banger|swag|dhamaka)\b/i },
    { id: 'devotional',   label: 'Devotional', query: 'devotional bhajan spiritual', re: /\b(bhajan|aarti|chalisa|mantra|shiv|shiva|mahadev|krishna|ram|rama|hanuman|ganesh|devi|allah|jesus|gospel|sufi|qawwali|om|devotional|stotra|bhakti)\b/i },
    { id: 'travel',       label: 'Roadtrip',   query: 'roadtrip travel songs',       re: /\b(safar|road|travel|drive|highway|journey|fly|sky|wander|mountain|ocean|ride|horizon|breeze|adventure)\b/i },
    { id: 'energy',       label: 'Workout',    query: 'workout high energy anthem',  re: /\b(workout|gym|power|beast|fire|pump|run|energy|anthem|rise|rage|motivation|tiger|war|vikram|kgf|salaar|pushpa|roar)\b/i },
    { id: 'instrumental', label: 'OST & BGM',  query: 'instrumental soundtrack ost', re: /\b(ost|bgm|score|soundtrack|instrumental|piano|flute|guitar|violin|ghibli|symphony|theme|orchestra|karaoke|lullaby)\b/i },
    { id: 'retro',        label: 'Retro',      query: '90s evergreen retro hits',    re: /\b(retro|classic|old|golden|90s|80s|70s|evergreen|vintage|nostalgia)\b/i }
  ];

  const MONOGRAM_PALETTES = [
    ['#2A4435', '#131C18'],
    ['#355644', '#18221D'],
    ['#2F483B', '#141917'],
    ['#3D5B47', '#1B241F']
  ];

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

  function cleanArtistName(raw) {
    const cleaned = decodeHtmlEntitiesFallback(raw || '')
      .replace(/\s*-\s*topic\s*$/i, '')
      .replace(/\s+vevo\s*$/i, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleaned.length < 2 || cleaned.length > 42) return '';
    if (/^\d+$/.test(cleaned)) return '';
    if (/[@_]/.test(cleaned)) return ''; // Filters Audius handles like RJ_@Rshi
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
    const cleaned = formatCleanTitle(extracted)
      .replace(/\s*\((?:original\s+motion\s+picture\s+soundtrack|soundtrack|ost|deluxe|edition|single|ep|lp)\)\s*/gi, '')
      .trim();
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
      downloadFolderLabel = 'Music/Svara',
      defaultArt = '',
      sortMode = 'count',
      dedupeTracksFn = (arr) => arr
    } = opts || {};

    const map = new Map();
    const addToAlbum = (key, meta, track) => {
      if (!key || !track) return;
      let bucket = map.get(key);
      if (!bucket) {
        bucket = {
          key,
          category: meta.category,
          categoryLabel: meta.categoryLabel || meta.category,
          title: meta.title,
          subtitle: meta.subtitle || '',
          searchQuery: meta.searchQuery || meta.title,
          isCustom: Boolean(meta.isCustom),
          customId: meta.customId || '',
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

    if (likedTracks.length) {
      likedTracks.forEach(t => addToAlbum('saved:liked', { category: 'saved', categoryLabel: 'Collection', title: 'Liked Songs', searchQuery: 'popular hits' }, t));
    }
    if (downloads.length) {
      downloads.forEach(t => addToAlbum('saved:downloads', { category: 'saved', categoryLabel: 'Offline', title: 'Downloads', subtitle: downloadFolderLabel, searchQuery: 'popular hits' }, t));
    }
    if (recentTracks.length) {
      recentTracks.forEach(t => addToAlbum('saved:recent', { category: 'saved', categoryLabel: 'History', title: 'Recently Played', searchQuery: 'popular hits' }, t));
    }
    playlists.forEach(pl => {
      if (pl && Array.isArray(pl.tracks) && pl.tracks.length) {
        pl.tracks.forEach(t => addToAlbum(`saved:pl:${pl.id}`, { category: 'saved', categoryLabel: 'Playlist', title: pl.name, searchQuery: pl.name }, t));
      }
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

    tracks.forEach(rawTrack => {
      const track = sanitizeTrack(rawTrack);
      if (!track || !track.id || !track.title) return;
      const year = extractYear(track);

      extractCleanArtists(track.artist).forEach(name => {
        const norm = compactKey(name);
        if (norm) {
          addToAlbum(`singer:${norm}`, {
            category: 'singer',
            categoryLabel: 'Singer',
            title: name,
            searchQuery: name,
            yearHint: year
          }, track);
        }
      });

      const mv = extractMovieOrAlbum(track);
      if (mv.name) {
        const norm = compactKey(mv.name);
        if (norm) {
          addToAlbum(`${mv.isCompilation ? 'compilation' : 'movie'}:${norm}`, {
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
          title: decade,
          searchQuery: decade === 'Classic Era' ? 'classic old songs' : `${decade} hits`,
          yearHint: year
        }, track);
      }

      const label = extractLabel(track);
      if (label) {
        const lKey = compactKey(label);
        if (lKey) {
          addToAlbum(`label:${lKey}`, {
            category: 'label',
            categoryLabel: 'Label',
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
          title: m.label,
          searchQuery: m.query,
          yearHint: year
        }, track);
      });
    });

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
      // Pull tracks merged into this target album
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
      }
      alb.count = alb.tracks.length;
      alb.totalSec = alb.tracks.reduce((acc, t) => acc + (Number(t.durationSec) || 0), 0);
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
      if (!alb.isCustom && alb.category !== 'saved') {
        if (alb.count < minSongs) return false;
        if (alb.category === 'singer' && showCats.singers === false) return false;
        if (alb.category === 'movie' && showCats.movies === false) return false;
        if (alb.category === 'mood' && showCats.moods === false) return false;
        if (alb.category === 'era' && showCats.eras === false) return false;
        if (alb.category === 'language' && showCats.languages === false) return false;
      }
      return alb.isCustom || alb.count > 0;
    });

    albums.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      if (effectiveSort === 'az') return a.title.localeCompare(b.title);
      if (effectiveSort === 'duration') return (b.totalSec - a.totalSec) || (b.count - a.count);
      if (effectiveSort === 'newest') return (b.maxYear - a.maxYear) || (b.count - a.count);
      return (b.count - a.count) || (b.totalSec - a.totalSec) || a.title.localeCompare(b.title);
    });

    // Assign unique display covers within each category (avoids repeated Paradise / Kaadhal Kaditham cards).
    const byCat = new Map();
    for (const alb of albums) {
      const cat = (alb.category === 'saved' || alb.category === 'custom') ? 'saved' : alb.category;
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

  function renderAlbumCardHtml(album) {
    const safeKey = escapeHtmlSafe(album.key);
    const subParts = [
      `${album.count} song${album.count === 1 ? '' : 's'}`,
      album.maxYear >= 1950 ? String(album.maxYear) : (album.totalSec > 0 ? formatDuration(album.totalSec) : '')
    ].filter(Boolean);
    return `
      <button type="button" data-album-key="${safeKey}" onclick="openSmartAlbum(this.dataset.albumKey)" class="album-card svara-press group text-left flex flex-col gap-2 min-w-0">
        <div class="w-full aspect-square rounded-2xl overflow-hidden bg-[var(--bg-subtle)] relative border border-soft">
          ${renderImgTag(album, 'w-full h-full object-cover', false)}
        </div>
        <div class="min-w-0 px-0.5">
          <div class="text-[13px] font-semibold leading-snug truncate">${escapeHtmlSafe(album.title)}</div>
          <div class="text-[11px] text-mut truncate">${escapeHtmlSafe(subParts.join(' • '))}</div>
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
    return `
      <button type="button" data-album-key="${safeKey}" onclick="openSmartAlbum(this.dataset.albumKey)" class="calm-mood-tile svara-press flex items-center justify-between gap-2.5 text-left px-3.5 py-3 rounded-2xl min-w-0">
        <div class="min-w-0 flex-1">
          <div class="text-[13px] font-semibold truncate">${escapeHtmlSafe(album.title)}</div>
          <div class="text-[11px] text-mut truncate mt-0.5">${album.count} song${album.count === 1 ? '' : 's'}</div>
        </div>
        <div class="w-10 h-10 rounded-lg overflow-hidden shrink-0 bg-[var(--bg-subtle)]">
          ${renderImgTag(album, 'w-full h-full object-cover', false)}
        </div>
      </button>
    `;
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
        const metaBits = [
          `${alb.count} song${alb.count === 1 ? '' : 's'}`,
          alb.totalSec > 0 ? formatDuration(alb.totalSec) : '',
          alb.maxYear >= 1950 ? String(alb.maxYear) : ''
        ].filter(Boolean);
        return `
          <div class="space-y-5">
            <button type="button" onclick="closeSmartAlbum()" class="svara-press inline-flex items-center gap-1 px-3 py-1.5 rounded-full subtle-bg border border-soft text-xs font-medium text-sec hover:bg-[var(--bg-hover)]">
              ${backIconSvg} Albums
            </button>
            <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4 p-4 sm:p-5 rounded-3xl surface border border-soft">
              <div class="flex items-center gap-4 min-w-0">
                <div class="w-20 h-20 sm:w-28 sm:h-28 shrink-0 ${isSinger ? 'rounded-full' : 'rounded-2xl'} overflow-hidden bg-[var(--bg-subtle)] border border-soft">
                  ${renderImgTag(alb, 'w-full h-full object-cover', isSinger)}
                </div>
                <div class="min-w-0">
                  <span class="text-[10px] font-semibold uppercase tracking-wider text-mut">${escapeHtmlSafe(alb.categoryLabel)}</span>
                  <h1 class="text-xl sm:text-2xl font-semibold mt-0.5 break-words">${escapeHtmlSafe(alb.title)}</h1>
                  <p class="text-xs text-sec mt-1">${escapeHtmlSafe(metaBits.join(' • ') || 'Album')}</p>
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
                <button type="button" data-album-key="${safeKey}" onclick="fetchMoreForSmartAlbum(this.dataset.albumKey)" ${state.albumFetchLoading ? 'disabled' : ''} class="svara-press px-3.5 py-2 rounded-full accent-soft-bg text-xs font-semibold disabled:opacity-60">
                  ${state.albumFetchLoading ? 'Loading…' : 'More Songs'}
                </button>
                ${alb.isCustom ? `
                  <button type="button" data-custom-id="${escapeHtmlSafe(alb.customId)}" onclick="deleteCustomAlbum(this.dataset.customId)" class="svara-press px-3 py-2 rounded-full subtle-bg text-xs font-medium text-[var(--warm)]">Delete</button>
                ` : ''}
                <button type="button" data-album-key="${safeKey}" onclick="window.SvaraPro&&window.SvaraPro.openAlbumOptions(this.dataset.albumKey)" title="Album options" aria-label="Album options" class="svara-press w-9 h-9 rounded-full subtle-bg border border-soft flex items-center justify-center text-sec">
                  <svg class="w-4 h-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg>
                </button>
              </div>
            </div>
            ${alb.count
              ? renderTrackRows(alb.tracks, 'smartAlbumView')
              : `<div class="p-8 text-center rounded-2xl subtle-bg space-y-2">
                   <div class="text-sm font-semibold">No songs here yet</div>
                   <p class="text-xs text-sec">Tap "More Songs" to fetch tracks for "${escapeHtmlSafe(alb.searchQuery)}".</p>
                 </div>`
            }
          </div>
        `;
      }
    }

    const simpleTabs = [
      { id: 'featured', label: 'All' },
      { id: 'singer',   label: 'Singers' },
      { id: 'movie',    label: 'Movies' },
      { id: 'more',     label: 'More' }
    ];
    const activeTab = simpleTabs.some(t => t.id === state.albumsTab) ? state.albumsTab : 'featured';
    const qRaw = String(state.albumsQuery || '').trim();
    const qNorm = normalizeKey(qRaw);
    const matchesQuery = (alb, extra = '') => !qNorm || normalizeKey(`${alb.title} ${extra}`).includes(qNorm);

    const tabsHtml = `
      <div class="calm-album-tabs" role="tablist" aria-label="Album categories">
        ${simpleTabs.map(tab => {
          const active = activeTab === tab.id;
          return `<button type="button" role="tab" aria-selected="${active}" onclick="setAlbumsTab('${tab.id}')" class="calm-album-tab ${active ? 'is-active' : ''}">${escapeHtmlSafe(tab.label)}</button>`;
        }).join('')}
      </div>
    `;

    let bodyHtml = '';
    if (activeTab === 'featured') {
      const singers = albums.filter(a => a.category === 'singer' && matchesQuery(a));
      const movies = albums.filter(a => a.category === 'movie' && matchesQuery(a));
      const moods = albums.filter(a => a.category === 'mood' && matchesQuery(a));
      const savedCustom = albums.filter(a => (a.category === 'custom' || a.category === 'saved') && matchesQuery(a));

      const topSingers = singers.slice(0, 10);
      const multiMovies = movies.filter(a => a.count >= 2);
      const topMovies = (multiMovies.length >= 4 ? multiMovies : movies).slice(0, 6);
      const topMoods = moods.slice(0, 6);

      // Deduplicate covers across the whole Featured view so sibling sections look distinct.
      const usedOnFeatured = new Set();
      assignUniqueCovers(topSingers, usedOnFeatured, ctx.defaultArt || '');
      assignUniqueCovers(topMovies, usedOnFeatured, ctx.defaultArt || '');
      assignUniqueCovers(topMoods, usedOnFeatured, ctx.defaultArt || '');

      const sections = [];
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
            <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-3.5 gap-y-5">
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
            <div class="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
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
            <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-3.5 gap-y-5">
              ${savedCustom.slice(0, 6).map(renderAlbumCardHtml).join('')}
            </div>
          </section>
        `);
      }

      bodyHtml = sections.length
        ? `<div class="space-y-6 pt-1">${sections.join('')}</div>`
        : `<div class="p-8 text-center rounded-2xl subtle-bg text-xs text-sec">Play or search a few songs to see singers, movies, and moods here.</div>`;
    } else if (activeTab === 'singer') {
      const list = albums.filter(a => a.category === 'singer' && matchesQuery(a));
      const multi = list.filter(a => a.count >= 2);
      const showAll = qNorm || state.albumsShowAllSingers || multi.length < 3;
      const visible = showAll ? list : multi;
      assignUniqueCovers(visible, new Set(), ctx.defaultArt || '');
      const hiddenCount = list.length - visible.length;

      bodyHtml = visible.length ? `
        <div class="space-y-5 pt-1">
          <div class="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-x-3 gap-y-5">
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
          <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-3.5 gap-y-5">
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
        { label: 'Saved & Custom', items: albums.filter(a => (a.category === 'custom' || a.category === 'saved') && matchesQuery(a, a.categoryLabel)) },
        { label: 'Moods', items: albums.filter(a => a.category === 'mood' && matchesQuery(a, a.categoryLabel)) },
        { label: 'Languages', items: albums.filter(a => a.category === 'language' && matchesQuery(a, a.categoryLabel)) },
        { label: 'Decades', items: albums.filter(a => a.category === 'era' && a.categoryLabel === 'Decade' && matchesQuery(a, a.categoryLabel)) },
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
                return `
                  <button type="button" data-album-key="${safeKey}" onclick="openSmartAlbum(this.dataset.albumKey)" class="svara-track-row w-full flex items-center gap-3 px-3.5 py-2.5 text-left hover:bg-[var(--bg-hover)]">
                    <div class="w-10 h-10 rounded-xl overflow-hidden shrink-0 bg-[var(--bg-subtle)]">
                      ${renderImgTag(alb, 'w-full h-full object-cover', false)}
                    </div>
                    <div class="min-w-0 flex-1">
                      <div class="text-sm font-medium truncate">${escapeHtmlSafe(alb.title)}</div>
                      <div class="text-[11px] text-mut truncate">${alb.count} song${alb.count === 1 ? '' : 's'}</div>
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

        ${(state.albumsFilterOpen || qRaw) ? `
          <input
            id="albums-filter-input"
            type="text"
            value="${escapeHtmlSafe(state.albumsQuery || '')}"
            oninput="setAlbumsQuery(this.value)"
            placeholder="Search singers, movies, moods…"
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
    cleanArtistName,
    extractCleanArtists,
    extractMovieOrAlbum,
    extractYear,
    extractLanguage,
    extractLabel,
    classifyMoods,
    sanitizeTrack,
    sanitizeTrackList,
    assignUniqueCovers,
    normalizeKey,
    compactKey,
    formatDuration,
    ALBUM_MOOD_RULES
  };

  const SvaraAlbums = {
    buildSmartAlbumsFromTracks,
    renderAlbumsView,
    renderAlbumCardHtml,
    renderSingerAvatarHtml,
    renderMoodTileHtml
  };

  root.SvaraMedia = SvaraMedia;
  root.SvaraAlbums = SvaraAlbums;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { SvaraMedia, SvaraAlbums };
  }
})(typeof window !== 'undefined' ? window : globalThis);
