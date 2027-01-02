/**
 * SvaraSmartSearch — Standalone, zero-dependency Smart Music Search & Ranking
 * module for Svara Web and Android WebView. Works independently or on top of
 * live API results (JioSaavn, Audius, Radio, YouTube).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (typeof window !== 'undefined') {
    window.SvaraSmartSearch = api;
  } else if (root) {
    root.SvaraSmartSearch = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const NOISE_WORDS = new Set([
    'mp3',
    'download',
    'official',
    'lyrics',
    'lyric',
    '4k',
    'hd',
    'full',
    'song',
    'songs',
    'video',
    'audio',
    'music',
    'track',
    'free',
  ]);

  const VARIANT_KEYWORDS = [
    'remix',
    'slowed',
    'reverb',
    'lofi',
    'lo-fi',
    'unplugged',
    'acoustic',
    'karaoke',
    'jukebox',
    'live',
    '8d',
    'ringtone',
    'status',
    'mashup',
    'cover',
    'instrumental',
    'sped up',
  ];

  const UNWANTED_VARIANTS = [
    'remix',
    'slowed',
    '8d',
    'ringtone',
    'status',
    'jukebox',
    'mashup',
    'cover',
  ];

  const LANGUAGE_HINTS = [
    'telugu',
    'hindi',
    'tamil',
    'malayalam',
    'kannada',
    'punjabi',
    'marathi',
    'bengali',
    'gujarati',
    'bhojpuri',
    'urdu',
    'english',
  ];

  const MOOD_OR_STYLE_HINTS = [
    'acoustic',
    'unplugged',
    'lofi',
    'retro',
    'classic',
    'romantic',
    'sad',
    'party',
    'dance',
    'devotional',
    'bhakti',
    'melody',
    'mass',
  ];

  const SOURCE_PRIORITY = {
    jiosaavn: 3,
    audius: 2.5,
    radio: 2,
    youtube: 1,
  };

  /**
   * Lowercase, strip diacritics, and clean punctuation.
   * @param {string} text
   * @returns {string}
   */
  function normalizeText(text) {
    if (text == null) return '';
    return String(text)
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /**
   * Indian romanized phonetic normalization.
   * @param {string} text
   * @returns {string}
   */
  function phoneticNormalize(text) {
    if (!text) return '';
    return String(text)
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/ph/g, 'f')
      .replace(/sh/g, 's')
      .replace(/bh/g, 'b')
      .replace(/dh/g, 'd')
      .replace(/kh/g, 'k')
      .replace(/gh/g, 'g')
      .replace(/th/g, 't')
      .replace(/w/g, 'v')
      .replace(/(.)\1+/g, '$1')
      .trim();
  }

  /**
   * Compact compound form (removes spaces) for matching "buttabomma" <-> "Butta Bomma".
   * @param {string} text
   * @returns {string}
   */
  function compactPhonetic(text) {
    return phoneticNormalize(normalizeText(text)).replace(/\s+/g, '');
  }

  /**
   * Damerau-Levenshtein distance with early exit.
   * @param {string} a
   * @param {string} b
   * @param {number} maxDist
   * @returns {number}
   */
  function damerauLevenshtein(a, b, maxDist) {
    const alen = a.length;
    const blen = b.length;
    if (a === b) return 0;
    if (Math.abs(alen - blen) > maxDist) return maxDist + 1;

    const dp = new Array(alen + 1);
    for (let i = 0; i <= alen; i++) {
      dp[i] = new Int32Array(blen + 1);
      dp[i][0] = i;
    }
    for (let j = 0; j <= blen; j++) dp[0][j] = j;

    for (let i = 1; i <= alen; i++) {
      let rowMin = maxDist + 1;
      const ai = a.charCodeAt(i - 1);
      for (let j = 1; j <= blen; j++) {
        const bj = b.charCodeAt(j - 1);
        const cost = ai === bj ? 0 : 1;
        let val = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
        if (
          i > 1 &&
          j > 1 &&
          ai === b.charCodeAt(j - 2) &&
          a.charCodeAt(i - 2) === bj
        ) {
          val = Math.min(val, dp[i - 2][j - 2] + 1);
        }
        dp[i][j] = val;
        if (val < rowMin) rowMin = val;
      }
      if (rowMin > maxDist) return maxDist + 1;
    }
    return dp[alen][blen];
  }

  /**
   * Parse query intent: clean noise words, detect explicit variant intent,
   * detect language/era/style hints, and generate relaxed fallback queries.
   * @param {string} rawQuery
   */
  function parseQueryIntent(rawQuery) {
    const normalized = normalizeText(rawQuery);
    const rawTokens = normalized ? normalized.split(' ') : [];

    const variants = [];
    for (const v of VARIANT_KEYWORDS) {
      const nv = normalizeText(v);
      if (nv && normalized.includes(nv)) {
        variants.push(nv === 'lo fi' ? 'lofi' : nv);
      }
    }

    const languages = [];
    for (const lang of LANGUAGE_HINTS) {
      if (rawTokens.includes(lang)) languages.push(lang);
    }

    const eras = [];
    for (const tok of rawTokens) {
      if (/^(19|20)\d{2}$/.test(tok) || /^(60|70|80|90|00|10|20)s$/.test(tok)) {
        eras.push(tok);
      }
    }

    const styles = [];
    for (const st of MOOD_OR_STYLE_HINTS) {
      if (rawTokens.includes(st)) styles.push(st);
    }

    const cleanedTokens = rawTokens.filter((t) => t && !NOISE_WORDS.has(t));
    const cleanedQuery = cleanedTokens.join(' ');

    // Generate relaxed fallback queries for 3+ word zero-result searches
    const fallbackQueries = [];
    if (cleanedTokens.length >= 3) {
      // Drop the last word
      fallbackQueries.push(cleanedTokens.slice(0, -1).join(' '));
      // Keep first two meaningful words
      const coreTokens = cleanedTokens.filter(
        (t) => !variants.includes(t) && !eras.includes(t) && !languages.includes(t)
      );
      if (coreTokens.length >= 2 && coreTokens.join(' ') !== cleanedQuery) {
        fallbackQueries.push(coreTokens.join(' '));
      } else if (coreTokens.length === 1 && coreTokens[0] !== cleanedQuery) {
        fallbackQueries.push(coreTokens[0]);
      }
      // Drop the first word
      fallbackQueries.push(cleanedTokens.slice(1).join(' '));
    }

    return {
      raw: String(rawQuery || ''),
      cleanedQuery,
      tokens: cleanedTokens,
      phoneticTokens: cleanedTokens.map(phoneticNormalize),
      variants: Array.from(new Set(variants)),
      languages,
      eras,
      styles,
      fallbackQueries: Array.from(new Set(fallbackQueries.filter(Boolean))),
    };
  }

  /**
   * Extract primary artist name (before comma, feat., &, etc.).
   * @param {string} artist
   * @returns {string}
   */
  function getPrimaryArtist(artist) {
    if (!artist) return '';
    return String(artist)
      .split(/,|&|\bfeat\.?\b|\bft\.?\b|\bx\b/i)[0]
      .trim();
  }

  /**
   * Strip bracketed variant tags from a title to get its base title for deduplication.
   * @param {string} title
   * @returns {string}
   */
  function getBaseTitle(title) {
    if (!title) return '';
    return String(title)
      .replace(/\(.*?\)|\[.*?\]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /**
   * Normalize source name to lowercase key.
   * @param {object} track
   * @returns {string}
   */
  function getSourceKey(track) {
    return String(track.source || track.provider || '').toLowerCase().trim();
  }

  /**
   * Convert duration (seconds) to number or null.
   * @param {object} track
   * @returns {number|null}
   */
  function getDurationSeconds(track) {
    const d = track.duration ?? track.durationSec ?? track.durationSeconds;
    return typeof d === 'number' && Number.isFinite(d) && d > 0 ? d : null;
  }

  /**
   * Score how well query tokens match a single text field (exact, prefix, phonetic, fuzzy).
   * @param {string[]} qTokens
   * @param {string[]} qPhonetic
   * @param {string} compactQ
   * @param {string} fieldText
   * @returns {number}
   */
  function scoreFieldMatch(qTokens, qPhonetic, compactQ, fieldText) {
    if (!fieldText || qTokens.length === 0) return 0;
    const normField = normalizeText(fieldText);
    const phonField = phoneticNormalize(normField);
    const compactField = normField.replace(/\s+/g, '');
    const compactPhonField = phonField.replace(/\s+/g, '');
    const fieldTokens = normField.split(' ').filter(Boolean);
    const phonFieldTokens = fieldTokens.map(phoneticNormalize);

    let score = 0;

    // Exact phrase or compact match (handles "buttabomma" -> "Butta Bomma")
    const normQ = qTokens.join(' ');
    if (normField === normQ) {
      score += 40;
    } else if (normField.startsWith(normQ)) {
      score += 26;
    } else if (normField.includes(normQ)) {
      score += 18;
    } else if (compactQ.length >= 4 && (compactField.includes(compactQ) || compactPhonField.includes(compactQ))) {
      score += 22;
    }

    // Token coverage scoring
    let matched = 0;
    for (let i = 0; i < qTokens.length; i++) {
      const qt = qTokens[i];
      const qp = qPhonetic[i];
      let hit = 0;

      for (let j = 0; j < fieldTokens.length; j++) {
        const ft = fieldTokens[j];
        const fp = phonFieldTokens[j];
        if (ft === qt) {
          hit = Math.max(hit, 1.0);
        } else if (fp === qp) {
          hit = Math.max(hit, 0.92);
        } else if (ft.startsWith(qt) || fp.startsWith(qp)) {
          hit = Math.max(hit, 0.72);
        } else if (qt.length >= 4) {
          const maxDist = qt.length >= 7 ? 2 : 1;
          const dist = damerauLevenshtein(qp, fp, maxDist);
          if (dist <= maxDist) {
            hit = Math.max(hit, dist === 1 ? 0.65 : 0.48);
          }
        }
      }

      if (hit > 0) {
        matched++;
        score += hit * 10;
      }
    }

    // Coverage bonus
    if (qTokens.length > 0 && matched === qTokens.length) {
      score += 12;
    }
    return score;
  }

  /**
   * Smart re-ranker for live API or local catalog results.
   * @param {string} query
   * @param {object[]} tracks
   * @param {object} [options]
   * @param {string[]} [options.recentArtists]
   * @param {string[]} [options.recentLanguages]
   * @param {number} [options.limit]
   * @returns {object[]} Sorted tracks with `_smartScore` attached on shallow copies
   */
  function rankResults(query, tracks, options = {}) {
    if (!Array.isArray(tracks) || tracks.length === 0) return [];
    const intent = parseQueryIntent(query);
    const compactQ = compactPhonetic(intent.cleanedQuery);
    const recentArtists = new Set(
      (options.recentArtists || []).map((a) => phoneticNormalize(normalizeText(a)))
    );
    const recentLanguages = new Set(
      (options.recentLanguages || []).map((l) => normalizeText(l))
    );

    const scored = tracks.map((track, idx) => {
      const title = track.title || track.name || '';
      const artist = track.artist || track.artists || '';
      const album = track.album || track.movie || '';
      const language = track.language || '';
      const normTitle = normalizeText(title);
      const normArtist = normalizeText(artist);
      const normLang = normalizeText(language);
      const sourceKey = getSourceKey(track);
      const duration = getDurationSeconds(track);

      let score = 0;

      // Field matching with strong movie/album boost
      score += scoreFieldMatch(intent.tokens, intent.phoneticTokens, compactQ, title) * 1.4;
      score += scoreFieldMatch(intent.tokens, intent.phoneticTokens, compactQ, album) * 1.25;
      score += scoreFieldMatch(intent.tokens, intent.phoneticTokens, compactQ, artist) * 1.0;

      // Language hint boost
      if (intent.languages.length > 0 && intent.languages.includes(normLang)) {
        score += 10;
      }

      // Variant penalty unless explicitly requested in the query
      for (const variant of UNWANTED_VARIANTS) {
        const inTitle = normTitle.includes(variant);
        if (!inTitle) continue;
        if (intent.variants.includes(variant)) {
          score += 18;
        } else {
          score -= 22;
        }
      }

      // Explicit requested variant boost for variants not in UNWANTED_VARIANTS (e.g., lofi, unplugged, live)
      for (const variant of intent.variants) {
        if (!UNWANTED_VARIANTS.includes(variant) && normTitle.includes(variant)) {
          score += 16;
        }
      }

      // Gently demote unofficial flips/lofi/slowed variants when not explicitly requested
      const SOFT_VARIANT_TERMS = ['lofi', 'lo fi', 'flip', 'mashup', 'slowed', 'reverb', 'sped up', '8d'];
      for (const sv of SOFT_VARIANT_TERMS) {
        if (normTitle.includes(sv) && !intent.cleanedQuery.includes(sv) && !intent.variants.includes(sv.replace(/\s+/g, ''))) {
          score -= 10;
          break;
        }
      }

      // Popularity tie-breaker so iconic tracks win exact-title collisions
      const rawPlayCount = Number(track.playCount !== undefined ? track.playCount : track.play_count) || 0;
      if (rawPlayCount > 0) {
        score += Math.min(18, Math.log10(rawPlayCount + 1) * 2.8);
      }

      // Standard song-length preference (90s - 480s)
      if (duration !== null) {
        if (duration >= 90 && duration <= 480) {
          score += 8;
        } else if (duration < 60 || duration > 600) {
          score -= 8;
        }
      }

      // Direct playable audio boost (JioSaavn/Audius > Radio > YouTube)
      const srcPriority = SOURCE_PRIORITY[sourceKey] || 0.5;
      score += srcPriority * 4;

      // Optional lightweight on-device boost from recent artists/languages (zero cookies)
      if (recentArtists.size > 0) {
        const pArtist = phoneticNormalize(normArtist);
        for (const ra of recentArtists) {
          if (ra && pArtist.includes(ra)) {
            score += 6;
            break;
          }
        }
      }
      if (recentLanguages.size > 0 && recentLanguages.has(normLang)) {
        score += 4;
      }

      // Tiny tie-breaker preserving original order
      score -= idx * 0.001;

      return Object.assign({}, track, { _smartScore: Math.round(score * 100) / 100 });
    });

    scored.sort((a, b) => b._smartScore - a._smartScore);
    return typeof options.limit === 'number' && options.limit > 0
      ? scored.slice(0, options.limit)
      : scored;
  }

  /**
   * Choose the better playable track between two duplicates.
   * @param {object} a
   * @param {object} b
   * @returns {object}
   */
  function pickBetterTrack(a, b) {
    const pA = SOURCE_PRIORITY[getSourceKey(a)] || 0;
    const pB = SOURCE_PRIORITY[getSourceKey(b)] || 0;
    if (pA !== pB) return pA > pB ? a : b;
    const sA = typeof a._smartScore === 'number' ? a._smartScore : 0;
    const sB = typeof b._smartScore === 'number' ? b._smartScore : 0;
    return sB > sA ? b : a;
  }

  /**
   * Cross-source deduplicator collapsing duplicate songs across JioSaavn, Audius,
   * and YouTube using phonetic base title + primary artist (+ duration within 6s).
   * @param {object[]} tracks
   * @returns {object[]}
   */
  function dedupeTracks(tracks) {
    if (!Array.isArray(tracks) || tracks.length === 0) return [];
    const buckets = new Map();
    const result = [];

    for (let i = 0; i < tracks.length; i++) {
      const track = tracks[i];
      if (!track) continue;

      const baseTitle = compactPhonetic(getBaseTitle(track.title || track.name || ''));
      const primaryArtist = compactPhonetic(getPrimaryArtist(track.artist || track.artists || ''));
      const key = `${baseTitle}|${primaryArtist}`;
      const dur = getDurationSeconds(track);

      if (!baseTitle) {
        result.push(track);
        continue;
      }

      const existingIndices = buckets.get(key);
      if (!existingIndices) {
        buckets.set(key, [result.length]);
        result.push(track);
        continue;
      }

      let merged = false;
      for (let j = 0; j < existingIndices.length; j++) {
        const resIdx = existingIndices[j];
        const existing = result[resIdx];
        const exDur = getDurationSeconds(existing);
        const durMatches = dur === null || exDur === null || Math.abs(dur - exDur) <= 6;
        if (durMatches) {
          result[resIdx] = pickBetterTrack(existing, track);
          merged = true;
          break;
        }
      }

      if (!merged) {
        existingIndices.push(result.length);
        result.push(track);
      }
    }

    return result;
  }

  /**
   * Type-ahead suggestion builder merging recent searches, cached queries,
   * local tracks, and quick picks.
   * @param {string} prefix
   * @param {object} [sources]
   * @param {string[]} [sources.recent]
   * @param {string[]} [sources.cached]
   * @param {object[]} [sources.localTracks]
   * @param {string[]} [sources.quickPicks]
   * @param {number} [limit=8]
   * @returns {string[]}
   */
  function buildSuggestions(prefix, sources = {}, limit = 8) {
    const normPrefix = normalizeText(prefix);
    const phonPrefix = phoneticNormalize(normPrefix);
    const seen = new Set();
    const out = [];

    function tryAdd(label) {
      if (!label || out.length >= limit) return;
      const text = String(label).trim();
      const norm = normalizeText(text);
      if (!norm || seen.has(norm)) return;
      if (normPrefix) {
        const phon = phoneticNormalize(norm);
        if (!norm.includes(normPrefix) && !phon.includes(phonPrefix)) return;
      }
      seen.add(norm);
      out.push(text);
    }

    for (const item of sources.recent || []) tryAdd(item);
    for (const item of sources.cached || []) tryAdd(item);
    for (const track of sources.localTracks || []) {
      tryAdd(track && (track.title || track.name));
    }
    for (const item of sources.quickPicks || []) tryAdd(item);

    return out;
  }

  // ============================================================================
  // Session Vibe Scorer & "Up Next" Autoplay Engine
  // ============================================================================

  const VIBE_MOOD_KEYWORDS = new Set([
    'romantic',
    'sad',
    'chill',
    'lofi',
    'acoustic',
    'unplugged',
    'party',
    'dance',
    'club',
    'mass',
    'folk',
    'workout',
    'gym',
    'energetic',
    'devotional',
    'bhakti',
    'retro',
    'classic',
    'instrumental',
    'bgm',
    'rain',
    'travel',
    'drive',
    'focus',
    'study',
    'melody',
  ]);

  const VIBE_UNWANTED_VARIANTS = [
    'remix',
    'slowed',
    'reverb',
    '8d',
    'ringtone',
    'status',
    'jukebox',
    'mashup',
    'karaoke',
    'cover',
  ];

  const ERA_BUCKETS = ['classic', '1990s', '2000s', '2010s', '2020s'];

  /**
   * Safely extract a trimmed string ID from heterogeneous track objects.
   * @param {object} track
   * @returns {string|null}
   */
  function getTrackId(track) {
    if (!track || typeof track !== 'object') return null;
    const raw = track.id ?? track.videoId ?? track.trackId;
    if (raw == null) return null;
    const str = String(raw).trim();
    return str || null;
  }

  /**
   * Safely extract an array of artist names from heterogeneous track fields.
   * @param {object} track
   * @returns {string[]}
   */
  function extractArtistList(track) {
    if (!track || typeof track !== 'object') return [];
    const raw = track.artist ?? track.artists ?? track.subtitle ?? '';
    const out = [];

    function pushSplit(val) {
      if (!val) return;
      const parts = String(val).split(/,|&|\bfeat\.?\b|\bft\.?\b|\bx\b/i);
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i].trim();
        if (p) out.push(p);
      }
    }

    if (Array.isArray(raw)) {
      for (let i = 0; i < raw.length; i++) {
        const item = raw[i];
        if (typeof item === 'string') {
          pushSplit(item);
        } else if (item && typeof item === 'object' && item.name) {
          pushSplit(item.name);
        }
      }
    } else if (typeof raw === 'string') {
      pushSplit(raw);
    }

    return out;
  }

  /**
   * Parse a 4-digit year from year/releaseYear/album/subtitle into an era bucket.
   * @param {object} track
   * @returns {string|null}
   */
  function parseEraBucket(track) {
    if (!track || typeof track !== 'object') return null;
    const candidates = [track.year, track.releaseYear, track.album, track.movie, track.subtitle];
    let year = null;

    for (let i = 0; i < candidates.length; i++) {
      const val = candidates[i];
      if (val == null) continue;
      if (typeof val === 'number' && Number.isFinite(val)) {
        const y = Math.floor(val);
        if (y >= 1900 && y <= 2029) {
          year = y;
          break;
        }
      } else {
        const match = String(val).match(/\b(19\d{2}|20[0-2]\d)\b/);
        if (match) {
          year = parseInt(match[1], 10);
          break;
        }
      }
    }

    if (year === null) return null;
    if (year < 1990) return 'classic';
    if (year < 2000) return '1990s';
    if (year < 2010) return '2000s';
    if (year < 2020) return '2010s';
    return '2020s';
  }

  /**
   * Extract normalized metadata & sparse TF feature vector for a track.
   * @param {object} track
   * @returns {object}
   */
  function extractTrackFeatures(track) {
    const safeTrack = track && typeof track === 'object' ? track : {};
    const id = getTrackId(safeTrack);
    const title = safeTrack.title ?? safeTrack.name ?? '';
    const album = safeTrack.album ?? safeTrack.movie ?? '';
    const subtitle = safeTrack.subtitle ?? '';
    const genre = Array.isArray(safeTrack.genre)
      ? safeTrack.genre.join(' ')
      : safeTrack.genre ?? '';
    const tags = Array.isArray(safeTrack.tags)
      ? safeTrack.tags.join(' ')
      : safeTrack.tags ?? '';
    const rawLang = safeTrack.language ?? safeTrack.lang ?? '';
    const normLang = normalizeText(rawLang) || null;
    const era = parseEraBucket(safeTrack);

    const artistList = extractArtistList(safeTrack);
    const primaryArtistRaw = artistList.length > 0 ? artistList[0] : getPrimaryArtist(safeTrack.artist || '');
    const primaryArtist = phoneticNormalize(normalizeText(primaryArtistRaw));
    const secondaryArtists = [];
    const seenArtists = new Set(primaryArtist ? [primaryArtist] : []);
    for (let i = 1; i < artistList.length; i++) {
      const pa = phoneticNormalize(normalizeText(artistList[i]));
      if (pa && !seenArtists.has(pa)) {
        seenArtists.add(pa);
        secondaryArtists.push(pa);
      }
    }

    const normTitle = normalizeText(title);
    const normAlbum = normalizeText(album);
    const combinedText = normalizeText(`${title} ${album} ${subtitle} ${genre} ${tags}`)
      .replace(/\blo fi\b/g, 'lofi');
    const rawTokens = combinedText ? combinedText.split(' ') : [];

    const moods = [];
    const moodSet = new Set();
    const vector = Object.create(null);

    for (let i = 0; i < rawTokens.length; i++) {
      const tok = rawTokens[i];
      if (!tok || NOISE_WORDS.has(tok)) continue;
      if (VIBE_MOOD_KEYWORDS.has(tok) && !moodSet.has(tok)) {
        moodSet.add(tok);
        moods.push(tok);
      }
      if (tok.length > 1) {
        const weight = VIBE_MOOD_KEYWORDS.has(tok) ? 1.5 : 1.0;
        vector[tok] = (vector[tok] || 0) + weight;
      }
    }

    let normSq = 0;
    const keys = Object.keys(vector);
    for (let i = 0; i < keys.length; i++) {
      const v = vector[keys[i]];
      normSq += v * v;
    }

    return {
      id,
      normTitle,
      normAlbum,
      language: normLang,
      era,
      primaryArtist,
      secondaryArtists,
      moods,
      moodSet,
      vector,
      magnitude: Math.sqrt(normSq),
      duration: getDurationSeconds(safeTrack),
      source: getSourceKey(safeTrack),
    };
  }

  /**
   * Compute cosine similarity between two sparse vectors or feature objects.
   * Never divides by zero (returns 0 when either vector has zero magnitude).
   * @param {object} a
   * @param {object} b
   * @returns {number}
   */
  function cosineSimilarity(a, b) {
    if (!a || !b) return 0;
    const vecA = a.vector || a;
    const vecB = b.vector || b;
    if (typeof vecA !== 'object' || typeof vecB !== 'object') return 0;

    let magA = typeof a.magnitude === 'number' ? a.magnitude : null;
    let magB = typeof b.magnitude === 'number' ? b.magnitude : null;

    const keysA = Object.keys(vecA);
    const keysB = Object.keys(vecB);
    if (keysA.length === 0 || keysB.length === 0) return 0;

    if (magA === null) {
      let s = 0;
      for (let i = 0; i < keysA.length; i++) {
        const v = Number(vecA[keysA[i]]) || 0;
        s += v * v;
      }
      magA = Math.sqrt(s);
    }
    if (magB === null) {
      let s = 0;
      for (let i = 0; i < keysB.length; i++) {
        const v = Number(vecB[keysB[i]]) || 0;
        s += v * v;
      }
      magB = Math.sqrt(s);
    }

    if (!Number.isFinite(magA) || !Number.isFinite(magB) || magA <= 0 || magB <= 0) {
      return 0;
    }

    let dot = 0;
    const smaller = keysA.length <= keysB.length ? keysA : keysB;
    const other = keysA.length <= keysB.length ? vecB : vecA;
    const primary = keysA.length <= keysB.length ? vecA : vecB;
    for (let i = 0; i < smaller.length; i++) {
      const k = smaller[i];
      if (other[k]) {
        dot += (Number(primary[k]) || 0) * (Number(other[k]) || 0);
      }
    }

    const sim = dot / (magA * magB);
    return Number.isFinite(sim) ? sim : 0;
  }

  /**
   * Lightweight on-device Co-Play transition graph (zero cookies, no Worker KV).
   * @param {object} [options]
   */
  function createCoPlayStore(options = {}) {
    const storageKey = options.storageKey || 'svara_coplay_v1';
    const maxSeeds = Math.max(1, Math.floor(Number(options.maxSeeds) || 200));
    const maxEdgesPerSeed = Math.max(1, Math.floor(Number(options.maxEdgesPerSeed) || 20));

    let storage = options.storage ?? null;
    if (storage === null) {
      try {
        if (typeof localStorage !== 'undefined') {
          storage = localStorage;
        }
      } catch (_err) {
        storage = null;
      }
    }

    // Map<seedId, Map<nextId, count>> preserving insertion/recency order
    const graph = new Map();

    function persist() {
      if (!storage || typeof storage.setItem !== 'function') return;
      try {
        storage.setItem(storageKey, JSON.stringify(toJSON()));
      } catch (_err) {
        // Ignore storage quota or Incognito errors
      }
    }

    function pruneSeedEdges(edgeMap) {
      while (edgeMap.size > maxEdgesPerSeed) {
        let minKey = null;
        let minVal = Infinity;
        for (const [k, v] of edgeMap.entries()) {
          if (v < minVal) {
            minVal = v;
            minKey = k;
          }
        }
        if (minKey !== null) {
          edgeMap.delete(minKey);
        } else {
          break;
        }
      }
    }

    function pruneSeeds() {
      while (graph.size > maxSeeds) {
        const oldestKey = graph.keys().next().value;
        if (oldestKey !== undefined) {
          graph.delete(oldestKey);
        } else {
          break;
        }
      }
    }

    function load(data) {
      graph.clear();
      if (!data || typeof data !== 'object') return;
      const seedKeys = Object.keys(data);
      for (let i = 0; i < seedKeys.length; i++) {
        const seedId = String(seedKeys[i]).trim();
        const rawEdges = data[seedKeys[i]];
        if (!seedId || !rawEdges || typeof rawEdges !== 'object') continue;
        const edgeMap = new Map();
        const nextKeys = Object.keys(rawEdges);
        for (let j = 0; j < nextKeys.length; j++) {
          const nextId = String(nextKeys[j]).trim();
          const count = Number(rawEdges[nextKeys[j]]);
          if (nextId && nextId !== seedId && Number.isFinite(count) && count > 0) {
            edgeMap.set(nextId, count);
          }
        }
        if (edgeMap.size > 0) {
          pruneSeedEdges(edgeMap);
          graph.set(seedId, edgeMap);
        }
      }
      pruneSeeds();
    }

    function toJSON() {
      const out = {};
      for (const [seedId, edgeMap] of graph.entries()) {
        const edges = {};
        for (const [nextId, count] of edgeMap.entries()) {
          edges[nextId] = count;
        }
        out[seedId] = edges;
      }
      return out;
    }

    function recordTransition(seedId, nextId, meta = {}) {
      const sId = seedId == null ? '' : String(seedId).trim();
      const nId = nextId == null ? '' : String(nextId).trim();
      if (!sId || !nId || sId === nId) return false;

      const completed = Boolean(meta.completed);
      const skipped = Boolean(meta.skipped);
      const listenedSec = Number(meta.listenedSec) || 0;
      const durationSec = Number(meta.durationSec) || 0;
      const minThreshold = durationSec > 0 ? Math.min(30, durationSec * 0.5) : 30;

      if (skipped || (!completed && listenedSec < minThreshold)) {
        return false;
      }

      let edgeMap = graph.get(sId);
      if (edgeMap) {
        // Refresh seed recency
        graph.delete(sId);
      } else {
        edgeMap = new Map();
      }
      const prev = edgeMap.get(nId) || 0;
      edgeMap.delete(nId);
      edgeMap.set(nId, prev + 1);
      pruneSeedEdges(edgeMap);
      graph.set(sId, edgeMap);
      pruneSeeds();
      persist();
      return true;
    }

    function getScore(seedId, candidateId, scoreOpts = {}) {
      const sId = seedId == null ? '' : String(seedId).trim();
      const cId = candidateId == null ? '' : String(candidateId).trim();
      if (!sId || !cId) return 0;
      const edgeMap = graph.get(sId);
      if (!edgeMap) return 0;
      const count = edgeMap.get(cId) || 0;
      if (count <= 0) return 0;
      const weight = typeof scoreOpts.weight === 'number' ? scoreOpts.weight : 6;
      const maxBoost = typeof scoreOpts.maxBoost === 'number' ? scoreOpts.maxBoost : 18;
      return Math.min(maxBoost, Math.log1p(count) * weight);
    }

    function getTopNext(seedId, limit = 10) {
      const sId = seedId == null ? '' : String(seedId).trim();
      if (!sId) return [];
      const edgeMap = graph.get(sId);
      if (!edgeMap) return [];
      const items = [];
      for (const [id, count] of edgeMap.entries()) {
        items.push({ id, count, score: getScore(sId, id) });
      }
      items.sort((a, b) => (b.count !== a.count ? b.count - a.count : a.id.localeCompare(b.id)));
      return items.slice(0, Math.max(0, limit));
    }

    function clear() {
      graph.clear();
      if (storage && typeof storage.removeItem === 'function') {
        try {
          storage.removeItem(storageKey);
        } catch (_err) {
          // Ignore storage errors
        }
      }
    }

    // Initial load from storage
    if (storage && typeof storage.getItem === 'function') {
      try {
        const raw = storage.getItem(storageKey);
        if (raw) {
          load(JSON.parse(raw));
        }
      } catch (_err) {
        // Ignore corrupted or blocked storage
      }
    }

    return {
      recordTransition,
      getScore,
      getTopNext,
      toJSON,
      load,
      clear,
    };
  }

  /**
   * Ephemeral RAM-only session feedback with 30-second skip penalty.
   * @param {object} [options]
   */
  function createVibeSession(options = {}) {
    const maxRecent = Math.max(1, Math.floor(Number(options.maxRecent) || 15));
    const decay =
      typeof options.decay === 'number' && options.decay > 0 && options.decay <= 1
        ? options.decay
        : 0.7;

    let recentTracks = [];
    let trackPenalties = Object.create(null);
    let artistPenalties = Object.create(null);
    let tagPenalties = Object.create(null);

    function recordPlay(track, meta = {}) {
      if (!track || typeof track !== 'object') return;
      const features = extractTrackFeatures(track);
      const skipped = Boolean(meta.skipped);
      const liked = Boolean(meta.liked);
      const listenedSec = Number(meta.listenedSec) || 0;
      const metaDur = Number(meta.durationSec);
      const durationSec =
        Number.isFinite(metaDur) && metaDur > 0 ? metaDur : features.duration || 0;
      const skipThreshold = durationSec > 0 ? Math.min(30, durationSec * 0.6) : 30;

      if (skipped && listenedSec < skipThreshold) {
        if (features.id) {
          trackPenalties[features.id] = Math.min(80, (trackPenalties[features.id] || 0) + 45);
        }
        if (features.primaryArtist) {
          artistPenalties[features.primaryArtist] = Math.min(
            28,
            (artistPenalties[features.primaryArtist] || 0) + 14
          );
        }
        for (let i = 0; i < features.moods.length; i++) {
          const tag = features.moods[i];
          tagPenalties[tag] = Math.min(12, (tagPenalties[tag] || 0) + 4);
        }
        return;
      }

      recentTracks.unshift({
        track: Object.assign({}, track),
        features,
        weight: liked ? 1.35 : 1.0,
        liked,
      });
      if (recentTracks.length > maxRecent) {
        recentTracks = recentTracks.slice(0, maxRecent);
      }
    }

    function getState() {
      const snapshotRecent = recentTracks.map((entry, age) => ({
        track: Object.assign({}, entry.track),
        features: entry.features,
        weight: entry.weight,
        recencyWeight: entry.weight * Math.pow(decay, age),
        liked: entry.liked,
      }));
      return {
        decay,
        recentTracks: snapshotRecent,
        penalties: {
          trackIds: Object.assign({}, trackPenalties),
          artists: Object.assign({}, artistPenalties),
          tags: Object.assign({}, tagPenalties),
        },
      };
    }

    function reset() {
      recentTracks = [];
      trackPenalties = Object.create(null);
      artistPenalties = Object.create(null);
      tagPenalties = Object.create(null);
    }

    return {
      recordPlay,
      getState,
      reset,
    };
  }

  /**
   * Build normalized reference list from seedTrack and optional sessionState.
   * @param {object} seedTrack
   * @param {object|null} sessionState
   * @returns {Array<{features: object, weight: number}>}
   */
  function buildVibeReferences(seedTrack, sessionState) {
    const refs = [];
    const seedFeatures = seedTrack ? extractTrackFeatures(seedTrack) : null;
    if (seedFeatures) {
      refs.push({ features: seedFeatures, weight: 1.0 });
    }

    if (sessionState && Array.isArray(sessionState.recentTracks)) {
      const decay =
        typeof sessionState.decay === 'number' && sessionState.decay > 0
          ? sessionState.decay
          : 0.7;
      let ageOffset = seedFeatures ? 1 : 0;
      for (let i = 0; i < sessionState.recentTracks.length; i++) {
        const entry = sessionState.recentTracks[i];
        if (!entry) continue;
        const feat = entry.features || (entry.track ? extractTrackFeatures(entry.track) : null);
        if (!feat) continue;
        if (seedFeatures && seedFeatures.id && feat.id === seedFeatures.id && i === 0) {
          continue;
        }
        const baseW = typeof entry.weight === 'number' ? entry.weight : 1.0;
        refs.push({ features: feat, weight: baseW * Math.pow(decay, ageOffset) });
        ageOffset++;
      }
    }

    return refs;
  }

  /**
   * Score a single candidate track against a seed track and optional session/co-play context.
   * @param {object} candidate
   * @param {object} seedTrack
   * @param {object} [options]
   * @returns {number}
   */
  function scoreVibeTrack(candidate, seedTrack, options = {}) {
    if (!candidate || typeof candidate !== 'object') return 0;
    const candFeat = options._candFeatures || extractTrackFeatures(candidate);
    const refs = options._refs || buildVibeReferences(seedTrack, options.sessionState || null);
    const seedFeat =
      options._seedFeatures || (seedTrack ? extractTrackFeatures(seedTrack) : null);

    let simTotal = 0;
    let weightTotal = 0;

    for (let i = 0; i < refs.length; i++) {
      const refFeat = refs[i].features;
      const w = refs[i].weight;
      let refScore = 0;

      // Token & mood cosine similarity
      refScore += cosineSimilarity(refFeat, candFeat) * 28;

      // Mood/keyword overlap
      if (refFeat.moods.length > 0 && candFeat.moods.length > 0) {
        let overlap = 0;
        for (let m = 0; m < candFeat.moods.length; m++) {
          if (refFeat.moodSet.has(candFeat.moods[m])) overlap++;
        }
        refScore += Math.min(3, overlap) * 6;
      }

      // Language match
      if (refFeat.language && candFeat.language) {
        refScore += refFeat.language === candFeat.language ? 14 : -4;
      }

      // Era bucket adjacency
      if (refFeat.era && candFeat.era) {
        const idxA = ERA_BUCKETS.indexOf(refFeat.era);
        const idxB = ERA_BUCKETS.indexOf(candFeat.era);
        const diff = Math.abs(idxA - idxB);
        if (diff === 0) refScore += 10;
        else if (diff === 1) refScore += 5;
        else if (diff >= 3) refScore -= 3;
      }

      // Album / movie match
      if (refFeat.normAlbum && candFeat.normAlbum && refFeat.normAlbum === candFeat.normAlbum) {
        refScore += 12;
      }

      // Artist adjacency
      if (refFeat.primaryArtist && candFeat.primaryArtist) {
        if (refFeat.primaryArtist === candFeat.primaryArtist) {
          refScore += 10;
        } else if (
          refFeat.secondaryArtists.includes(candFeat.primaryArtist) ||
          candFeat.secondaryArtists.includes(refFeat.primaryArtist)
        ) {
          refScore += 6;
        }
      }

      simTotal += refScore * w;
      weightTotal += w;
    }

    let score = weightTotal > 0 ? simTotal / weightTotal : 0;

    // Co-play transition boost
    const coPlayStore = options.coPlayStore;
    if (
      coPlayStore &&
      typeof coPlayStore.getScore === 'function' &&
      seedFeat &&
      seedFeat.id &&
      candFeat.id
    ) {
      score += coPlayStore.getScore(seedFeat.id, candFeat.id);
    }

    // Session skip penalties
    const penalties = options.sessionState && options.sessionState.penalties;
    if (penalties) {
      if (candFeat.id && penalties.trackIds && penalties.trackIds[candFeat.id]) {
        score -= penalties.trackIds[candFeat.id];
      }
      if (candFeat.primaryArtist && penalties.artists && penalties.artists[candFeat.primaryArtist]) {
        score -= penalties.artists[candFeat.primaryArtist];
      }
      if (penalties.tags && candFeat.moods.length > 0) {
        let tagPen = 0;
        for (let i = 0; i < candFeat.moods.length; i++) {
          tagPen += penalties.tags[candFeat.moods[i]] || 0;
        }
        score -= Math.min(15, tagPen);
      }
    }

    // Variant mismatch penalty (unless seed itself has that variant)
    const seedTitle = seedFeat ? seedFeat.normTitle : '';
    for (let i = 0; i < VIBE_UNWANTED_VARIANTS.length; i++) {
      const variant = VIBE_UNWANTED_VARIANTS[i];
      if (!candFeat.normTitle.includes(variant)) continue;
      if (seedTitle.includes(variant)) {
        score += 10;
      } else {
        score -= 24;
      }
    }

    // Standard song-length preference (90s - 480s)
    if (candFeat.duration !== null) {
      if (candFeat.duration >= 90 && candFeat.duration <= 480) {
        score += 6;
      } else if (candFeat.duration < 60 || candFeat.duration > 600) {
        score -= 8;
      }
    }

    // Source priority from preferredSources
    const preferredSources = Array.isArray(options.preferredSources)
      ? options.preferredSources
      : ['jiosaavn', 'audius', 'radio', 'youtube'];
    const srcIdx = preferredSources.indexOf(candFeat.source);
    if (srcIdx !== -1) {
      score += (preferredSources.length - srcIdx) * 2.5;
    }

    return Number.isFinite(score) ? score : 0;
  }

  /**
   * Rank "Up Next" autoplay candidates with diversity cap and deduplication.
   * @param {object} seedTrack
   * @param {object[]} candidates
   * @param {object} [options]
   * @returns {object[]}
   */
  function rankUpNext(seedTrack, candidates, options = {}) {
    if (!Array.isArray(candidates) || candidates.length === 0) return [];
    const limit =
      typeof options.limit === 'number' && options.limit > 0 ? Math.floor(options.limit) : 20;
    const includeScores = Boolean(options.includeScores);
    const allowLiveRadio = Boolean(options.allowLiveRadio);
    const maxConsecutiveArtist = Math.max(
      1,
      Math.floor(Number(options.maxConsecutiveArtist) || 2)
    );

    const seedFeat = seedTrack ? extractTrackFeatures(seedTrack) : null;
    const seedId = seedFeat ? seedFeat.id : null;
    const refs = buildVibeReferences(seedTrack, options.sessionState || null);

    const excludeSet = new Set();
    if (seedId) excludeSet.add(seedId);
    if (Array.isArray(options.excludeIds)) {
      for (let i = 0; i < options.excludeIds.length; i++) {
        const eid = options.excludeIds[i];
        if (eid != null) {
          const s = String(eid).trim();
          if (s) excludeSet.add(s);
        }
      }
    }

    const filtered = [];
    for (let i = 0; i < candidates.length; i++) {
      const cand = candidates[i];
      if (!cand || typeof cand !== 'object') continue;
      const cid = getTrackId(cand);
      if (cid && excludeSet.has(cid)) continue;
      const src = getSourceKey(cand);
      if (!allowLiveRadio && (src === 'radio' || cand.isLive === true || cand.live === true)) {
        continue;
      }
      filtered.push(cand);
    }

    const scoredPreDedupe = filtered.map((track, idx) => {
      const candFeat = extractTrackFeatures(track);
      const rawScore = scoreVibeTrack(track, seedTrack, {
        sessionState: options.sessionState || null,
        coPlayStore: options.coPlayStore || null,
        preferredSources: options.preferredSources,
        _candFeatures: candFeat,
        _refs: refs,
        _seedFeatures: seedFeat,
      });
      const rounded = Math.round(rawScore * 100) / 100;
      return Object.assign({}, track, {
        _smartScore: Number.isFinite(rounded) ? rounded : 0,
        _vibeOrigIdx: idx,
        _vibePrimaryArtist: candFeat.primaryArtist,
      });
    });

    const deduped = dedupeTracks(scoredPreDedupe);
    if (deduped.length === 0) return [];

    const scored = deduped.map((item) => ({
      track: item,
      primaryArtist: item._vibePrimaryArtist || '',
      score: item._smartScore,
      idx: item._vibeOrigIdx,
    }));

    scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.idx - b.idx));

    // Compute trailing consecutive artist count from recentArtists
    let lastArtist = '';
    let consecutiveCount = 0;
    if (Array.isArray(options.recentArtists) && options.recentArtists.length > 0) {
      for (let i = options.recentArtists.length - 1; i >= 0; i--) {
        const normA = phoneticNormalize(normalizeText(options.recentArtists[i]));
        if (!normA) break;
        if (lastArtist === '') {
          lastArtist = normA;
          consecutiveCount = 1;
        } else if (normA === lastArtist) {
          consecutiveCount++;
        } else {
          break;
        }
      }
    }

    const remaining = scored.slice();
    const out = [];

    while (remaining.length > 0 && out.length < limit) {
      let chosenIdx = -1;
      for (let i = 0; i < remaining.length; i++) {
        const artist = remaining[i].primaryArtist;
        if (!artist || artist !== lastArtist || consecutiveCount < maxConsecutiveArtist) {
          chosenIdx = i;
          break;
        }
      }
      // Graceful fallback if all remaining candidates share the capped artist
      if (chosenIdx === -1) chosenIdx = 0;

      const picked = remaining.splice(chosenIdx, 1)[0];
      if (picked.primaryArtist && picked.primaryArtist === lastArtist) {
        consecutiveCount++;
      } else {
        lastArtist = picked.primaryArtist;
        consecutiveCount = picked.primaryArtist ? 1 : 0;
      }

      const cleanTrack = Object.assign({}, picked.track);
      delete cleanTrack._smartScore;
      delete cleanTrack._vibeOrigIdx;
      delete cleanTrack._vibePrimaryArtist;
      if (includeScores) {
        cleanTrack._vibeScore = picked.score;
      }
      out.push(cleanTrack);
    }

    return out;
  }

  return {
    parseQueryIntent,
    rankResults,
    dedupeTracks,
    buildSuggestions,
    normalizeText,
    phoneticNormalize,
    damerauLevenshtein,
    extractTrackFeatures,
    cosineSimilarity,
    createCoPlayStore,
    createVibeSession,
    scoreVibeTrack,
    rankUpNext,
  };
});
