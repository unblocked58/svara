/**
 * SvaraElastic — Standalone, zero-dependency, Elasticsearch-inspired
 * JavaScript search engine designed for music catalogs.
 * Works in both browser/WebView (window.SvaraElastic) and Node.js (module.exports).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (typeof window !== 'undefined') {
    window.SvaraElastic = api;
  } else if (root) {
    root.SvaraElastic = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const DEFAULT_STOPWORDS = new Set([
    'mp3',
    'download',
    'official',
    'lyrics',
    '4k',
    'full',
    'song',
    'video',
    'audio',
  ]);

  const DEFAULT_FIELDS = {
    title: 3.0,
    artist: 2.0,
    album: 2.2,
    language: 1.0,
    tags: 1.5,
  };

  const DEFAULT_BM25_K1 = 1.2;
  const DEFAULT_BM25_B = 0.75;
  const DEFAULT_MIN_NGRAM = 2;
  const DEFAULT_MAX_NGRAM = 12;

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
   * Indian romanized phonetic normalization:
   * - ph -> f, sh -> s
   * - bh/dh/kh/gh/th -> b/d/k/g/t
   * - w -> v
   * - collapse repeated characters (aa->a, ee->e, oo->o, tt->t, nn->n, etc.)
   * @param {string} token
   * @returns {string}
   */
  function phoneticNormalize(token) {
    if (!token) return '';
    return token
      .replace(/ph/g, 'f')
      .replace(/sh/g, 's')
      .replace(/bh/g, 'b')
      .replace(/dh/g, 'd')
      .replace(/kh/g, 'k')
      .replace(/gh/g, 'g')
      .replace(/th/g, 't')
      .replace(/w/g, 'v')
      .replace(/(.)\1+/g, '$1');
  }

  /**
   * Custom text analyzer pipeline:
   * lowercase -> diacritic strip -> punctuation cleanup -> stopword removal -> optional phonetic norm.
   * @param {string|string[]} input
   * @param {object} [options]
   * @param {Set<string>} [options.stopwords]
   * @param {boolean} [options.phonetic=true]
   * @returns {string[]}
   */
  function analyze(input, options) {
    const stopwords = (options && options.stopwords) || DEFAULT_STOPWORDS;
    const usePhonetic = !options || options.phonetic !== false;

    const raw = Array.isArray(input) ? input.join(' ') : String(input || '');
    const cleaned = normalizeText(raw);
    if (!cleaned) return [];

    const parts = cleaned.split(' ');
    const tokens = [];
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (!part || stopwords.has(part)) continue;
      tokens.push(usePhonetic ? phoneticNormalize(part) : part);
    }
    return tokens;
  }

  /**
   * Edge n-gram tokenizer (default 2 to 12 chars) for prefix/type-ahead matching.
   * @param {string} token
   * @param {number} [minGram=2]
   * @param {number} [maxGram=12]
   * @returns {string[]}
   */
  function edgeNgrams(token, minGram = DEFAULT_MIN_NGRAM, maxGram = DEFAULT_MAX_NGRAM) {
    const grams = [];
    if (!token || token.length < minGram) return grams;
    const upper = Math.min(token.length, maxGram);
    for (let len = minGram; len <= upper; len++) {
      grams.push(token.slice(0, len));
    }
    return grams;
  }

  /**
   * Optimal String Alignment / Damerau-Levenshtein distance with early exit.
   * @param {string} a
   * @param {string} b
   * @param {number} maxDist
   * @returns {number} Distance if <= maxDist, otherwise maxDist + 1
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
    for (let j = 0; j <= blen; j++) {
      dp[0][j] = j;
    }

    for (let i = 1; i <= alen; i++) {
      let rowMin = maxDist + 1;
      const ai = a.charCodeAt(i - 1);
      for (let j = 1; j <= blen; j++) {
        const bj = b.charCodeAt(j - 1);
        const cost = ai === bj ? 0 : 1;
        let val = dp[i - 1][j - 1] + cost;
        const del = dp[i - 1][j] + 1;
        const ins = dp[i][j - 1] + 1;
        if (del < val) val = del;
        if (ins < val) val = ins;

        if (
          i > 1 &&
          j > 1 &&
          ai === b.charCodeAt(j - 2) &&
          a.charCodeAt(i - 2) === bj
        ) {
          const trans = dp[i - 2][j - 2] + 1;
          if (trans < val) val = trans;
        }

        dp[i][j] = val;
        if (val < rowMin) rowMin = val;
      }
      if (rowMin > maxDist) return maxDist + 1;
    }

    return dp[alen][blen];
  }

  /**
   * Max allowed fuzzy edit distance for a query term length.
   * 0 for <4 chars, 1 for 4-6 chars, 2 for 7+ chars.
   * @param {string} term
   * @returns {number}
   */
  function maxFuzzyDistance(term) {
    const len = term.length;
    if (len >= 7) return 2;
    if (len >= 4) return 1;
    return 0;
  }

  /**
   * Create a new music catalog search index.
   * @param {object} [options]
   */
  function createIndex(options = {}) {
    const fieldsConfig = Object.assign({}, DEFAULT_FIELDS, options.fields || {});
    const fieldNames = Object.keys(fieldsConfig);
    const stopwords = options.stopwords ? new Set(options.stopwords) : DEFAULT_STOPWORDS;
    const k1 = typeof options.k1 === 'number' ? options.k1 : DEFAULT_BM25_K1;
    const b = typeof options.b === 'number' ? options.b : DEFAULT_BM25_B;
    const minNgram = options.minNgram || DEFAULT_MIN_NGRAM;
    const maxNgram = options.maxNgram || DEFAULT_MAX_NGRAM;

    /** @type {Map<string|number, object>} */
    const docs = new Map();
    /** @type {Map<string, Map<string, number>>} field -> docId -> tokenCount */
    const fieldLengths = new Map();
    /** @type {Map<string, number>} field -> sum of lengths */
    const fieldTotalLengths = new Map();
    /** @type {Map<string, Map<string, Map<string|number, number>>>} field -> term -> (docId -> tf) */
    const invertedIndex = new Map();
    /** @type {Set<string>} unique phonetic terms across all fields (for fuzzy lookup) */
    const vocabulary = new Set();
    /** @type {Map<string, Map<string|number, number>>} ngram -> (docId -> weight) */
    const ngramIndex = new Map();
    /** @type {Map<string|number, { terms: Array<[string, string]>, ngrams: string[], lengths: Record<string, number> }>} */
    const docMeta = new Map();

    function initFieldMaps() {
      for (const field of fieldNames) {
        fieldLengths.set(field, new Map());
        fieldTotalLengths.set(field, 0);
        invertedIndex.set(field, new Map());
      }
    }

    initFieldMaps();

    /**
     * Add or update an array of track documents.
     * @param {object[]} tracks
     */
    function addDocuments(tracks) {
      if (!Array.isArray(tracks)) return;

      for (let t = 0; t < tracks.length; t++) {
        const doc = tracks[t];
        if (!doc || doc.id === undefined || doc.id === null) continue;
        const id = doc.id;

        if (docs.has(id)) {
          removeDocument(id);
        }

        docs.set(id, doc);
        const termEntries = [];
        const ngramSet = new Set();
        const lengths = {};

        for (let f = 0; f < fieldNames.length; f++) {
          const field = fieldNames[f];
          const boost = fieldsConfig[field];
          const value = doc[field];
          if (value == null) continue;

          const tokens = analyze(value, { stopwords, phonetic: true });
          if (tokens.length === 0) continue;

          // Index adjacent-token bigrams concatenated (helps "buttabomma" -> "Butta Bomma")
          const allTokens = tokens.slice();
          for (let i = 0; i < tokens.length - 1; i++) {
            allTokens.push(tokens[i] + tokens[i + 1]);
          }

          lengths[field] = tokens.length;
          fieldLengths.get(field).set(id, tokens.length);
          fieldTotalLengths.set(field, fieldTotalLengths.get(field) + tokens.length);

          const fieldIndex = invertedIndex.get(field);
          for (let i = 0; i < allTokens.length; i++) {
            const term = allTokens[i];
            vocabulary.add(term);

            let postings = fieldIndex.get(term);
            if (!postings) {
              postings = new Map();
              fieldIndex.set(term, postings);
            }
            postings.set(id, (postings.get(id) || 0) + 1);
            termEntries.push([field, term]);
          }

          // Edge n-grams for suggest/type-ahead
          if (field === 'title' || field === 'artist' || field === 'album') {
            for (let i = 0; i < allTokens.length; i++) {
              const grams = edgeNgrams(allTokens[i], minNgram, maxNgram);
              for (let g = 0; g < grams.length; g++) {
                const gram = grams[g];
                ngramSet.add(gram);
                let gPostings = ngramIndex.get(gram);
                if (!gPostings) {
                  gPostings = new Map();
                  ngramIndex.set(gram, gPostings);
                }
                const prev = gPostings.get(id) || 0;
                if (boost > prev) gPostings.set(id, boost);
              }
            }
          }
        }

        docMeta.set(id, {
          terms: termEntries,
          ngrams: Array.from(ngramSet),
          lengths,
        });
      }
    }

    /**
     * Remove a document by id from the index.
     * @param {string|number} id
     * @returns {boolean} True if removed
     */
    function removeDocument(id) {
      if (!docs.has(id)) return false;

      const meta = docMeta.get(id);
      if (meta) {
        for (const field of fieldNames) {
          const len = meta.lengths[field];
          if (len) {
            fieldLengths.get(field).delete(id);
            fieldTotalLengths.set(field, Math.max(0, fieldTotalLengths.get(field) - len));
          }
        }

        for (let i = 0; i < meta.terms.length; i++) {
          const [field, term] = meta.terms[i];
          const fieldIndex = invertedIndex.get(field);
          const postings = fieldIndex && fieldIndex.get(term);
          if (postings) {
            postings.delete(id);
            if (postings.size === 0) {
              fieldIndex.delete(term);
            }
          }
        }

        for (let i = 0; i < meta.ngrams.length; i++) {
          const gram = meta.ngrams[i];
          const gPostings = ngramIndex.get(gram);
          if (gPostings) {
            gPostings.delete(id);
            if (gPostings.size === 0) {
              ngramIndex.delete(gram);
            }
          }
        }
      }

      docMeta.delete(id);
      docs.delete(id);
      return true;
    }

    /**
     * Check if a document matches the provided exact-match filters.
     * @param {object} doc
     * @param {object|undefined} filters
     * @returns {boolean}
     */
    function matchesFilters(doc, filters) {
      if (!filters) return true;
      const keys = Object.keys(filters);
      for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        const expected = filters[key];
        if (expected === undefined || expected === null) continue;
        const actual = doc[key];
        if (Array.isArray(actual)) {
          const normExp = normalizeText(expected);
          let found = false;
          for (let j = 0; j < actual.length; j++) {
            if (normalizeText(actual[j]) === normExp) {
              found = true;
              break;
            }
          }
          if (!found) return false;
        } else if (normalizeText(actual) !== normalizeText(expected)) {
          return false;
        }
      }
      return true;
    }

    /**
     * Find fuzzy-matching vocabulary terms for a given query term.
     * @param {string} term
     * @returns {Array<{ term: string, weight: number }>}
     */
    function findFuzzyMatches(term) {
      const maxDist = maxFuzzyDistance(term);
      if (maxDist === 0) return [];
      const matches = [];
      for (const candidate of vocabulary) {
        if (candidate === term) continue;
        if (Math.abs(candidate.length - term.length) > maxDist) continue;
        const dist = damerauLevenshtein(term, candidate, maxDist);
        if (dist <= maxDist) {
          // Slight penalty proportional to edit distance
          matches.push({ term: candidate, weight: 1 / (1 + dist * 0.5) });
        }
      }
      return matches;
    }

    /**
     * Search the index using BM25 + multi-field boosts + optional fuzzy matching.
     * @param {string} query
     * @param {object} [searchOptions]
     * @param {number} [searchOptions.limit=20]
     * @param {object} [searchOptions.filters]
     * @param {boolean} [searchOptions.fuzzy=true]
     * @returns {Array<{ id: string|number, score: number, doc: object }>}
     */
    function search(query, searchOptions = {}) {
      const limit = typeof searchOptions.limit === 'number' ? searchOptions.limit : 20;
      const filters = searchOptions.filters;
      const allowFuzzy = searchOptions.fuzzy !== false;

      const totalDocs = docs.size;
      if (totalDocs === 0) return [];

      const queryTokens = analyze(query, { stopwords, phonetic: true });
      if (queryTokens.length === 0) return [];

      /** @type {Map<string|number, number>} */
      const scores = new Map();

      function scorePosting(field, term, boost, termWeight) {
        const fieldIndex = invertedIndex.get(field);
        const postings = fieldIndex.get(term);
        if (!postings || postings.size === 0) return 0;

        const df = postings.size;
        const idf = Math.log(1 + (totalDocs - df + 0.5) / (df + 0.5));
        const fLenMap = fieldLengths.get(field);
        const avgdl = fieldTotalLengths.get(field) / totalDocs || 1;

        for (const [docId, tf] of postings) {
          const doc = docs.get(docId);
          if (!doc || !matchesFilters(doc, filters)) continue;
          const dl = fLenMap.get(docId) || 1;
          const denom = tf + k1 * (1 - b + b * (dl / avgdl));
          const bm25 = idf * ((tf * (k1 + 1)) / denom);
          const weighted = bm25 * boost * termWeight;
          scores.set(docId, (scores.get(docId) || 0) + weighted);
        }
        return postings.size;
      }

      for (let i = 0; i < queryTokens.length; i++) {
        const qTerm = queryTokens[i];
        let exactHits = 0;

        for (let f = 0; f < fieldNames.length; f++) {
          const field = fieldNames[f];
          exactHits += scorePosting(field, qTerm, fieldsConfig[field], 1.0);
        }

        // Prefix fallback via edge n-gram if exact hits are sparse
        if (exactHits === 0 && qTerm.length >= minNgram) {
          const gPostings = ngramIndex.get(qTerm);
          if (gPostings) {
            for (const [docId, boost] of gPostings) {
              const doc = docs.get(docId);
              if (!doc || !matchesFilters(doc, filters)) continue;
              scores.set(docId, (scores.get(docId) || 0) + boost * 0.4);
            }
          }
        }

        // Fuzzy term matching when enabled and exact hits are missing
        if (allowFuzzy && exactHits === 0) {
          const fuzzyTerms = findFuzzyMatches(qTerm);
          for (let m = 0; m < fuzzyTerms.length; m++) {
            const { term: cand, weight } = fuzzyTerms[m];
            for (let f = 0; f < fieldNames.length; f++) {
              const field = fieldNames[f];
              scorePosting(field, cand, fieldsConfig[field], weight);
            }
          }
        }
      }

      const results = [];
      for (const [id, score] of scores) {
        results.push({ id, score, doc: docs.get(id) });
      }
      results.sort((a, b) => b.score - a.score);
      return limit > 0 ? results.slice(0, limit) : results;
    }

    /**
     * Fast prefix/type-ahead suggestions via the edge n-gram index.
     * @param {string} prefix
     * @param {number} [limit=10]
     * @returns {Array<{ id: string|number, score: number, doc: object }>}
     */
    function suggest(prefix, limit = 10) {
      const tokens = analyze(prefix, { stopwords, phonetic: true });
      if (tokens.length === 0) return [];

      const last = tokens[tokens.length - 1];
      const gram = last.length > maxNgram ? last.slice(0, maxNgram) : last;
      const gPostings = ngramIndex.get(gram);
      if (!gPostings) return [];

      const results = [];
      for (const [id, score] of gPostings) {
        results.push({ id, score, doc: docs.get(id) });
      }
      results.sort((a, b) => b.score - a.score);
      return limit > 0 ? results.slice(0, limit) : results;
    }

    /**
     * Clear all indexed documents and postings.
     */
    function clear() {
      docs.clear();
      docMeta.clear();
      vocabulary.clear();
      ngramIndex.clear();
      initFieldMaps();
    }

    return {
      addDocuments,
      removeDocument,
      search,
      suggest,
      clear,
      size: () => docs.size,
    };
  }

  return {
    createIndex,
    analyze,
    phoneticNormalize,
    edgeNgrams,
    damerauLevenshtein,
  };
});
