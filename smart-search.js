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

  return {
    parseQueryIntent,
    rankResults,
    dedupeTracks,
    buildSuggestions,
    normalizeText,
    phoneticNormalize,
    damerauLevenshtein,
  };
});
