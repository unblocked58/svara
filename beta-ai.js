// =========================================================================
// Svara Smart AI Beta 2.0 — Original Local-First Hybrid Music Intelligence
// Zero API keys • Zero cookies • Zero proprietary algorithms • HTTPS-only
//
// Pipeline ("Svara Hybrid Ranker"):
//   1. Intent & Query Parser (lyric / mood / similar / artist / fuzzy / radio)
//   2. Indic-aware Phonetic Skeleton + Damerau-Levenshtein + N-gram Dice
//   3. Pool-relative Field-Weighted BM25
//   4. 8-Dim Local Vibe Vector + Cosine Similarity (metadata-only, zero tracking)
//   5. Multi-source Free API Fusion (Local, JioSaavn, Audius, LRCLIB, iTunes,
//      MusicBrainz w/ polite 1.1s rate guard) via Reciprocal Rank Fusion (RRF)
//   6. MMR-lite Diversity Re-ranking + RAM-only Session Vibe Feedback
// =========================================================================
(function (root) {
  'use strict';

  const ALLOWED_HOSTS = new Set([
    'lrclib.net',
    'itunes.apple.com',
    'musicbrainz.org'
  ]);

  const MAX_QUERY_LEN = 120;
  const MB_MIN_INTERVAL_MS = 1100;
  let lastMusicBrainzAt = 0;

  const VIBE_DIMS = [
    'romantic', 'chill', 'energetic', 'melancholic',
    'devotional', 'retro', 'acoustic', 'cinematic'
  ];

  const VIBE_KEYWORDS = {
    romantic:    /\b(love|ishq|pyaar|pyar|mohabbat|dil|prem|prema|kadhal|kaadhal|priya|heart|romantic|tum|tere|tera|jaan|humsafar|sajna|saathiya|crush|valentine|neenu|naa)\b/i,
    chill:       /\b(chill|calm|peace|breeze|soft|ambient|rain|coffee|chai|morning|evening|unwind|soothing|gentle|relax|sleep|lofi|lo-fi|slowed|reverb|study|focus)\b/i,
    energetic:   /\b(party|dance|club|dj|remix|beat|nach|bhangra|mass|groove|disco|bass|workout|gym|power|beast|fire|pump|run|energy|anthem|rise|rage|motivation|dhamaka|banger)\b/i,
    melancholic: /\b(sad|alone|broken|cry|tears|miss|bewafa|judai|yaad|tanhai|pain|hurt|goodbye|dard|alvida|breakup|lonely|heartbreak|unrequited|grief|memories)\b/i,
    devotional:  /\b(bhajan|aarti|chalisa|mantra|shiv|shiva|mahadev|krishna|ram|rama|hanuman|ganesh|devi|allah|jesus|gospel|sufi|qawwali|om|devotional|stotra|bhakti|prayer|temple)\b/i,
    retro:       /\b(retro|classic|old|golden|90s|80s|70s|60s|evergreen|vintage|nostalgia|flashback)\b/i,
    acoustic:    /\b(acoustic|unplugged|piano|flute|guitar|violin|vocal|stripped|live|indie|folk|instrumental|melody|melodies)\b/i,
    cinematic:   /\b(ost|bgm|score|soundtrack|theme|orchestra|symphony|trailer|epic|suite|movie|film|from)\b/i
  };

  const LANG_PATTERNS = [
    { id: 'Hindi',     re: /\b(hindi|bollywood|desh)\b/i },
    { id: 'Telugu',    re: /\b(telugu|tollywood)\b/i },
    { id: 'Tamil',     re: /\b(tamil|kollywood)\b/i },
    { id: 'Kannada',   re: /\b(kannada|sandalwood)\b/i },
    { id: 'Malayalam', re: /\b(malayalam|mollywood)\b/i },
    { id: 'Punjabi',   re: /\b(punjabi|bhangra)\b/i },
    { id: 'Bengali',   re: /\b(bengali|bangla)\b/i },
    { id: 'Marathi',   re: /\b(marathi)\b/i },
    { id: 'English',   re: /\b(english|pop|global)\b/i },
    { id: 'Korean',    re: /\b(korean|kpop|k-pop)\b/i },
    { id: 'Japanese',  re: /\b(japanese|jpop|anime)\b/i }
  ];

  const STOP_WORDS = new Set([
    'a', 'an', 'the', 'of', 'in', 'on', 'to', 'for', 'and', 'or', 'me', 'my',
    'find', 'play', 'song', 'songs', 'music', 'track', 'tracks', 'give', 'some',
    'best', 'top', 'like', 'similar', 'with', 'from', 'by', 'is', 'are', 'that',
    'this', 'it', 'please', 'want', 'hear', 'listen'
  ]);

  // ----- Strict Security Helpers -----
  function sanitizeQuery(raw) {
    return String(raw || '')
      .replace(/[\u0000-\u001F\u007F<>`]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, MAX_QUERY_LEN);
  }

  function escapeSafe(str) {
    if (typeof root.escapeHtml === 'function') return root.escapeHtml(str);
    return String(str || '').replace(/[<>&"']/g, c => (
      { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' }[c] || c
    ));
  }

  function isSafeHttpsUrl(raw) {
    try {
      const u = new URL(String(raw || ''));
      return u.protocol === 'https:' && ALLOWED_HOSTS.has(u.hostname.toLowerCase());
    } catch (_) {
      return false;
    }
  }

  function makeTimeoutSignal(externalSignal, timeoutMs = 4800) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const onAbort = () => ctrl.abort();
    if (externalSignal) {
      if (externalSignal.aborted) ctrl.abort();
      else externalSignal.addEventListener('abort', onAbort, { once: true });
    }
    return {
      signal: ctrl.signal,
      cleanup: () => {
        clearTimeout(timer);
        if (externalSignal) externalSignal.removeEventListener('abort', onAbort);
      }
    };
  }

  async function safeJsonFetch(url, externalSignal, timeoutMs = 4800, headers = {}) {
    if (!isSafeHttpsUrl(url)) throw new Error('Blocked unsafe host');
    const linked = makeTimeoutSignal(externalSignal, timeoutMs);
    try {
      const res = await fetch(url, {
        signal: linked.signal,
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        headers
      });
      if (!res.ok) return null;
      const text = await res.text();
      if (text.length > 1024 * 1024) return null; // 1 MB safety cap
      return JSON.parse(text);
    } catch (_) {
      return null;
    } finally {
      linked.cleanup();
    }
  }

  // ----- Text Normalization & Indic-Aware Phonetic Skeleton -----
  function stripDiacritics(raw) {
    return String(raw || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }

  function normalizeText(raw) {
    return stripDiacritics(raw)
      .toLowerCase()
      .replace(/[^a-z0-9\s]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function phoneticWord(word) {
    let s = normalizeText(word).replace(/\s+/g, '');
    if (!s) return '';
    // Fold common South Asian & English romanization variants
    s = s
      .replace(/ph/g, 'f')
      .replace(/bh/g, 'b')
      .replace(/dh/g, 'd')
      .replace(/th/g, 't')
      .replace(/kh/g, 'k')
      .replace(/gh/g, 'g')
      .replace(/jh/g, 'j')
      .replace(/sh/g, 's')
      .replace(/ch/g, 'c')
      .replace(/aa+/g, 'a')
      .replace(/ee+|ii+/g, 'i')
      .replace(/oo+|uu+/g, 'u')
      .replace(/w/g, 'v')
      .replace(/q/g, 'k')
      .replace(/z/g, 'j')
      .replace(/x/g, 'ks')
      .replace(/([a-z0-9])\1+/g, '$1');
    // Preserve first character + consonant-heavy skeleton for tight fuzzy matching
    if (s.length >= 5) {
      const head = s[0];
      const tail = s.slice(1).replace(/[aeiou]/g, '');
      if (tail.length >= 3) return head + tail;
    }
    return s;
  }

  function phoneticKey(raw) {
    const words = normalizeText(raw).split(' ').filter(Boolean);
    return words.map(phoneticWord).join('');
  }

  function tokenize(raw, dropStops = false) {
    const words = normalizeText(raw).split(' ').filter(Boolean);
    if (!dropStops) return words;
    const filtered = words.filter(w => !STOP_WORDS.has(w) && w.length >= 2);
    return filtered.length ? filtered : words;
  }

  function charNgrams(raw, n = 3) {
    const clean = phoneticKey(raw);
    if (!clean) return new Set();
    if (clean.length < n) return new Set([clean]);
    const padded = ` ${clean} `;
    const out = new Set();
    for (let i = 0; i <= padded.length - n; i += 1) {
      out.add(padded.slice(i, i + n));
    }
    return out;
  }

  function diceSimilarity(a, b, n = 3) {
    const ga = charNgrams(a, n);
    const gb = charNgrams(b, n);
    if (!ga.size || !gb.size) return 0;
    let shared = 0;
    ga.forEach(g => { if (gb.has(g)) shared += 1; });
    return (2 * shared) / (ga.size + gb.size);
  }

  // Optimal string alignment (Damerau-Levenshtein) catches adjacent swaps ("kesryia" <-> "kesariya")
  function damerauDistance(a, b, maxDist = 4) {
    const s = String(a || '');
    const t = String(b || '');
    const m = s.length;
    const n = t.length;
    if (Math.abs(m - n) > maxDist) return maxDist + 1;
    if (!m) return n;
    if (!n) return m;
    const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
    for (let i = 0; i <= m; i += 1) dp[i][0] = i;
    for (let j = 0; j <= n; j += 1) dp[0][j] = j;
    for (let i = 1; i <= m; i += 1) {
      let rowMin = maxDist + 1;
      for (let j = 1; j <= n; j += 1) {
        const cost = s[i - 1] === t[j - 1] ? 0 : 1;
        let v = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
        if (i > 1 && j > 1 && s[i - 1] === t[j - 2] && s[i - 2] === t[j - 1]) {
          v = Math.min(v, dp[i - 2][j - 2] + 1);
        }
        dp[i][j] = v;
        if (v < rowMin) rowMin = v;
      }
      if (rowMin > maxDist) return maxDist + 1;
    }
    return dp[m][n];
  }

  function hybridStringSim(a, b) {
    const na = normalizeText(a).replace(/\s+/g, '');
    const nb = normalizeText(b).replace(/\s+/g, '');
    if (!na || !nb) return 0;
    if (na === nb) return 1;
    const pa = phoneticKey(a);
    const pb = phoneticKey(b);
    if (pa && pb && pa === pb) return 0.96;
    const tri = diceSimilarity(a, b, 3);
    const bi = Math.max(na.length, nb.length) <= 14 ? diceSimilarity(a, b, 2) * 0.88 : 0;
    const maxLen = Math.max(pa.length, pb.length);
    let dlSim = 0;
    if (maxLen > 0 && maxLen <= 28) {
      const dist = damerauDistance(pa, pb, 4);
      if (dist <= 4) dlSim = 1 - (dist / maxLen);
    }
    return Math.max(tri, bi, dlSim * 0.94);
  }

  // ----- 8-Dimensional Local Vibe Vector & Cosine Similarity -----
  function buildVibeVector(textOrTrack) {
    const isObj = textOrTrack && typeof textOrTrack === 'object';
    const hay = isObj
      ? `${textOrTrack.title || ''} ${textOrTrack.album || ''} ${textOrTrack.genre || ''} ${textOrTrack.artist || ''} ${textOrTrack.label || ''}`
      : String(textOrTrack || '');
    const yearRaw = isObj ? String(textOrTrack.year || textOrTrack.releaseDate || '') : hay;
    const yearMatch = yearRaw.match(/\b(19\d\d|20\d\d)\b/);
    const year = yearMatch ? Number(yearMatch[1]) : 0;

    const vec = VIBE_DIMS.map(dim => {
      const re = VIBE_KEYWORDS[dim];
      const matches = re.test(hay) ? 1 : 0;
      let val = matches;
      if (dim === 'retro' && year >= 1950 && year <= 1999) val = 1;
      if (dim === 'chill' && isObj && Number(textOrTrack.durationSec) >= 240 && !VIBE_KEYWORDS.energetic.test(hay)) {
        val = Math.max(val, 0.35);
      }
      if (dim === 'acoustic' && isObj && String(textOrTrack.source || '').toLowerCase() === 'audius') {
        val = Math.max(val, 0.25);
      }
      return val;
    });
    return vec;
  }

  function cosineSim(vecA, vecB) {
    if (!vecA || !vecB || vecA.length !== vecB.length) return 0;
    let dot = 0;
    let na = 0;
    let nb = 0;
    for (let i = 0; i < vecA.length; i += 1) {
      dot += vecA[i] * vecB[i];
      na += vecA[i] * vecA[i];
      nb += vecB[i] * vecB[i];
    }
    if (!na || !nb) return 0;
    return dot / (Math.sqrt(na) * Math.sqrt(nb));
  }

  function topVibeLabels(vec, maxCount = 2) {
    if (!vec) return [];
    return VIBE_DIMS
      .map((dim, i) => ({ dim, score: vec[i] || 0 }))
      .filter(x => x.score > 0.2)
      .sort((a, b) => b.score - a.score)
      .slice(0, maxCount)
      .map(x => x.dim.charAt(0).toUpperCase() + x.dim.slice(1));
  }

  // ----- Intent Classifier -----
  function parseIntent(rawQuery) {
    const query = sanitizeQuery(rawQuery);
    const low = query.toLowerCase();
    const words = tokenize(query, false);
    const keywords = tokenize(query, true);
    const vibeVec = buildVibeVector(query);
    const vibeHits = VIBE_DIMS.filter((d, i) => vibeVec[i] > 0);
    const langHit = LANG_PATTERNS.find(l => l.re.test(query));
    const eraMatch = low.match(/\b(60s|70s|80s|90s|2000s|2010s|2020s|19\d\d|20\d\d|latest|new)\b/i);

    const similarMatch = query.match(/(?:songs?\s+)?(?:like|similar\s+to|vibes?\s+like|more\s+like)\s+(.+)/i);
    if (similarMatch && similarMatch[1]) {
      const seed = sanitizeQuery(similarMatch[1]);
      return {
        type: 'similar',
        label: 'Similar Vibe',
        query,
        seed,
        searchTerms: seed,
        language: langHit ? langHit.id : '',
        era: eraMatch ? eraMatch[1] : '',
        vibes: vibeHits,
        vibeVec,
        checkLyrics: false
      };
    }

    if (/\blive\s+radio\b|\bradio\s+station\b/i.test(low)) {
      return {
        type: 'radio',
        label: 'Live Radio',
        query,
        seed: query.replace(/\blive\s+radio\b|\bradio\b/gi, '').trim(),
        searchTerms: query,
        language: langHit ? langHit.id : '',
        era: '',
        vibes: vibeHits,
        vibeVec,
        checkLyrics: false
      };
    }

    if ((vibeHits.length > 0 && (words.length <= 5 || langHit || eraMatch)) || (eraMatch && words.length <= 3)) {
      return {
        type: 'mood',
        label: 'Mood Mix',
        query,
        seed: '',
        searchTerms: query,
        language: langHit ? langHit.id : '',
        era: eraMatch ? eraMatch[1] : '',
        vibes: vibeHits,
        vibeVec,
        checkLyrics: false
      };
    }

    const quoted = /^["'“”].+["'“”]$/.test(query);
    if (quoted || words.length >= 4) {
      return {
        type: 'lyric',
        label: 'Lyric Finder',
        query: query.replace(/^["'“”]+|["'“”]+$/g, ''),
        seed: '',
        searchTerms: keywords.slice(0, 6).join(' ') || query,
        language: langHit ? langHit.id : '',
        era: eraMatch ? eraMatch[1] : '',
        vibes: vibeHits,
        vibeVec,
        checkLyrics: true
      };
    }

    return {
      type: 'fuzzy',
      label: 'Smart Match',
      query,
      seed: '',
      searchTerms: query,
      language: langHit ? langHit.id : '',
      era: eraMatch ? eraMatch[1] : '',
      vibes: vibeHits,
      vibeVec,
      checkLyrics: words.length >= 2 || query.length >= 6
    };
  }

  // ----- Field-Weighted BM25 over Candidate Pool -----
  function computeBM25Scores(query, candidates, k1 = 1.4, b = 0.72) {
    const qTokens = tokenize(query, true);
    if (!qTokens.length || !candidates.length) return candidates.map(() => 0);

    const docs = candidates.map(c => {
      const t = tokenize(c.title || '', false);
      const a = tokenize(c.artist || '', false);
      const al = tokenize(c.album || '', false);
      const m = tokenize(`${c.language || ''} ${c.genre || ''} ${c.year || ''}`, false);
      return { t, a, al, m, len: t.length * 3.2 + a.length * 2.1 + al.length * 1.6 + m.length * 1.1 };
    });

    const N = docs.length;
    const avgdl = docs.reduce((acc, d) => acc + Math.max(1, d.len), 0) / Math.max(1, N);
    const idf = new Map();

    for (const q of new Set(qTokens)) {
      const pq = phoneticWord(q);
      let df = 0;
      for (const d of docs) {
        const hit = [...d.t, ...d.a, ...d.al, ...d.m].some(w => w === q || phoneticWord(w) === pq || w.startsWith(q));
        if (hit) df += 1;
      }
      idf.set(q, Math.log(1 + (N - df + 0.5) / (df + 0.5)));
    }

    return docs.map(d => {
      let score = 0;
      const dlNorm = 1 - b + b * (Math.max(1, d.len) / avgdl);
      for (const q of qTokens) {
        const pq = phoneticWord(q);
        const countIn = (arr) => arr.reduce((n, w) => n + ((w === q || phoneticWord(w) === pq) ? 1 : (w.startsWith(q) && q.length >= 3 ? 0.65 : 0)), 0);
        const tf = countIn(d.t) * 3.2 + countIn(d.a) * 2.1 + countIn(d.al) * 1.6 + countIn(d.m) * 1.1;
        if (tf > 0) {
          score += (idf.get(q) || 0) * ((tf * (k1 + 1)) / (tf + k1 * dlNorm));
        }
      }
      return score;
    });
  }

  // ----- Free Open Public APIs (Zero Key, HTTPS-Only, CORS-Friendly) -----
  async function searchItunesMeta(query, externalSignal = null, limit = 6) {
    const q = sanitizeQuery(query);
    if (q.length < 2) return [];
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&entity=song&limit=${Math.min(10, limit)}`;
    const json = await safeJsonFetch(url, externalSignal, 4200);
    if (!json || !Array.isArray(json.results)) return [];
    const seen = new Set();
    const out = [];
    for (const r of json.results) {
      if (!r || !r.trackName || !r.artistName) continue;
      const key = `${phoneticKey(r.trackName)}:${phoneticKey(r.artistName.split(/,|&/)[0])}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        source: 'iTunes',
        title: String(r.trackName).trim(),
        artist: String(r.artistName).trim(),
        album: String(r.collectionName || '').trim(),
        year: r.releaseDate ? String(r.releaseDate).slice(0, 4) : '',
        genre: String(r.primaryGenreName || '').trim()
      });
    }
    return out;
  }

  async function searchMusicBrainzMeta(query, externalSignal = null, limit = 5) {
    const q = sanitizeQuery(query);
    if (q.length < 3) return [];
    const now = Date.now();
    if (now - lastMusicBrainzAt < MB_MIN_INTERVAL_MS) {
      return []; // Respect MusicBrainz 1 req/sec policy without slowing search
    }
    lastMusicBrainzAt = now;
    const url = `https://musicbrainz.org/ws/2/recording/?query=${encodeURIComponent(q)}&fmt=json&limit=${Math.min(8, limit)}`;
    const json = await safeJsonFetch(url, externalSignal, 4200, {
      Accept: 'application/json'
    });
    if (!json || !Array.isArray(json.recordings)) return [];
    const seen = new Set();
    const out = [];
    for (const r of json.recordings) {
      if (!r || !r.title) continue;
      const artist = Array.isArray(r['artist-credit'])
        ? r['artist-credit'].map(ac => ac && ac.name).filter(Boolean).join(', ')
        : '';
      if (!artist) continue;
      const rel = Array.isArray(r.releases) && r.releases[0] ? r.releases[0] : null;
      const key = `${phoneticKey(r.title)}:${phoneticKey(artist.split(/,|&/)[0])}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        source: 'MusicBrainz',
        title: String(r.title).trim(),
        artist: artist.trim(),
        album: rel && rel.title ? String(rel.title).trim() : '',
        year: rel && rel.date ? String(rel.date).slice(0, 4) : ''
      });
    }
    return out;
  }

  function extractSnippet(lyricsText, query) {
    const raw = String(lyricsText || '').replace(/\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]/g, '').trim();
    if (!raw) return '';
    const lines = raw.split(/\r?\n/).map(l => l.trim()).filter(l => l.length >= 4 && l.length <= 140);
    if (!lines.length) return '';
    const qKey = phoneticKey(query);
    const qToks = tokenize(query, true);
    let bestLine = lines[0];
    let bestScore = -1;
    for (const line of lines) {
      const lKey = phoneticKey(line);
      const lNorm = normalizeText(line);
      let s = 0;
      if (qKey.length >= 5 && lKey.includes(qKey)) s += 90;
      qToks.forEach(tok => {
        if (lNorm.includes(tok) || (lKey.includes(phoneticWord(tok)) && tok.length >= 3)) s += 15;
      });
      s += hybridStringSim(line, query) * 20;
      if (s > bestScore) {
        bestScore = s;
        bestLine = line;
      }
    }
    return bestLine.length > 88 ? `${bestLine.slice(0, 85).trim()}…` : bestLine;
  }

  async function searchLrclibMulti(query, externalSignal = null) {
    const q = sanitizeQuery(query);
    if (q.length < 4) return [];
    const attempts = [q];
    const reduced = tokenize(q, true).slice(0, 4).join(' ');
    if (reduced && reduced.length >= 4 && reduced.toLowerCase() !== q.toLowerCase()) {
      attempts.push(reduced);
    }

    for (const attempt of attempts) {
      const url = `https://lrclib.net/api/search?q=${encodeURIComponent(attempt)}`;
      const rows = await safeJsonFetch(url, externalSignal, 5000);
      if (!Array.isArray(rows) || !rows.length) continue;
      const qKey = phoneticKey(q);
      const qToks = tokenize(q, true);
      const seen = new Set();
      const scored = [];
      for (const r of rows) {
        if (!r || !r.trackName) continue;
        const artist = String(r.artistName || '').trim();
        const key = `${phoneticKey(r.trackName)}:${phoneticKey(artist.split(/,|&/)[0])}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const body = `${r.plainLyrics || ''} ${r.syncedLyrics || ''}`;
        const bodyKey = phoneticKey(body);
        const bodyNorm = normalizeText(body);
        let score = hybridStringSim(r.trackName, q) * 35;
        if (qKey.length >= 5 && bodyKey.includes(qKey)) score += 65;
        if (qToks.length) {
          const hits = qToks.filter(tok => bodyNorm.includes(tok)).length;
          score += (hits / qToks.length) * 40;
        }
        scored.push({
          source: 'LRCLIB',
          trackName: String(r.trackName).trim(),
          artistName: artist,
          albumName: String(r.albumName || '').trim(),
          snippet: extractSnippet(body, q),
          score
        });
      }
      if (scored.length) {
        return scored.sort((a, b) => b.score - a.score).slice(0, 4);
      }
    }
    return [];
  }

  // Detect exact seed repeats & remix/lofi clones for "songs like X" recommendations
  function isSeedClone(title, seed) {
    const sKey = phoneticKey(seed || '');
    if (!sKey || sKey.length < 3) return false;
    const tRaw = normalizeText(title || '');
    const sRaw = normalizeText(seed || '');
    if (!tRaw || !sRaw) return false;
    if (phoneticKey(tRaw) === sKey) return true;
    // Strip trailing remix/version parentheticals or suffixes
    const stripped = tRaw
      .replace(/\b(remix|mix|dance mix|lofi|lo fi|flip|slowed|reverb|unplugged|acoustic|cover|version|reprise|instrumental|extended|radio edit|edit|live|female|male|sad|duet|from|ost|bgm|title track)\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (stripped && phoneticKey(stripped) === sKey) return true;
    if (tRaw.startsWith(`${sRaw} `) && /\b(remix|mix|lofi|lo fi|flip|slowed|reverb|unplugged|acoustic|cover|version|reprise|instrumental|edit|live|female|male|sad|duet)\b/.test(tRaw)) {
      return true;
    }
    return hybridStringSim(stripped || tRaw, seed) >= 0.90;
  }

  // ----- Reciprocal Rank Fusion + MMR-lite Diversity Re-ranking -----
  function fuseAndRank({ intent, rankedLists, seedVector = null, seedTrack = null, sessionBoostFn = null, maxResults = 12 }) {
    const K = 60;
    const pool = new Map();

    const trackKey = (track) => {
      const a0 = String((track && track.artist) || '').split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0] || '';
      return `${phoneticKey((track && track.title) || '')}:${phoneticKey(a0)}`;
    };

    for (const listObj of rankedLists) {
      const weight = Number(listObj.weight) || 1;
      const sourceTag = listObj.source || 'Catalog';
      const items = listObj.items || [];
      items.forEach((entry, rankIdx) => {
        const track = entry.track || entry;
        if (!track || !track.id || !track.title) return;
        const key = trackKey(track);
        if (!key || key === ':') return;
        let rec = pool.get(key);
        if (!rec) {
          rec = {
            track,
            rrf: 0,
            sources: new Set(),
            snippet: '',
            isLyric: false,
            metaVerified: false
          };
          pool.set(key, rec);
        }
        // Prefer playable JioSaavn full track over other duplicates when available
        if (rec.track.source !== 'JioSaavn' && track.source === 'JioSaavn') {
          rec.track = track;
        }
        rec.rrf += weight * (1 / (K + rankIdx + 1));
        rec.sources.add(sourceTag);
        if (entry.isLyric) rec.isLyric = true;
        if (entry.metaVerified) rec.metaVerified = true;
        if (entry.snippet && !rec.snippet) rec.snippet = entry.snippet;
      });
    }

    let candidates = Array.from(pool.values());
    if (!candidates.length) return [];

    // For "songs like X", exclude exact seed clones & remix flips when enough distinct songs exist
    if (intent.type === 'similar' && intent.seed) {
      const nonClones = candidates.filter(rec => !isSeedClone(rec.track.title || '', intent.seed));
      if (nonClones.length >= 4) candidates = nonClones;
    }

    const seedArtists = new Set(
      seedTrack
        ? String(seedTrack.artist || '').split(/,|&|\bfeat\.?\b|\bft\.?\b/i).map(s => phoneticKey(s)).filter(Boolean)
        : []
    );
    const seedLang = seedTrack ? String(seedTrack.language || '').toLowerCase() : '';
    const seedAlbumKey = seedTrack ? phoneticKey(seedTrack.album || '') : '';
    const seedYearMatch = seedTrack ? String(seedTrack.year || seedTrack.releaseDate || '').match(/\b(19\d\d|20\d\d)\b/) : null;
    const seedYear = seedYearMatch ? Number(seedYearMatch[1]) : 0;

    const bm25Scores = computeBM25Scores(intent.searchTerms || intent.query, candidates.map(c => c.track));
    const maxBm25 = Math.max(0.001, ...bm25Scores);
    const activeVibeVec = seedVector || (intent.vibes && intent.vibes.length ? intent.vibeVec : null);

    candidates.forEach((rec, i) => {
      const t = rec.track;
      const bm25Norm = bm25Scores[i] / maxBm25;
      const simTitle = hybridStringSim(t.title || '', intent.seed || intent.query);
      const simArtist = hybridStringSim(t.artist || '', intent.seed || intent.query);
      const simAlbum = hybridStringSim(t.album || '', intent.seed || intent.query);
      const bestSim = Math.max(simTitle, simArtist * 0.92, simAlbum * 0.85);
      const vec = buildVibeVector(t);
      const vibeSim = activeVibeVec ? cosineSim(activeVibeVec, vec) : 0;
      const taste = sessionBoostFn ? Number(sessionBoostFn(t)) || 0 : 0;
      const trackLang = String(t.language || '').toLowerCase();
      const langBonus = (intent.language && trackLang.includes(intent.language.toLowerCase()))
        ? 0.18
        : (intent.type === 'similar' && seedLang && trackLang && trackLang === seedLang ? 0.20 : 0);
      const playableBonus = t.source === 'JioSaavn' ? 0.10 : (t.source === 'Audius' ? 0.03 : 0);

      let affinityBonus = 0;
      if (intent.type === 'similar' && seedTrack) {
        const tArtists = String(t.artist || '').split(/,|&|\bfeat\.?\b|\bft\.?\b/i).map(s => phoneticKey(s)).filter(Boolean);
        const sharesArtist = tArtists.some(a => seedArtists.has(a));
        if (sharesArtist) affinityBonus += 0.22;
        const tAlbumKey = phoneticKey(t.album || '');
        if (seedAlbumKey && tAlbumKey && tAlbumKey !== seedAlbumKey) affinityBonus += 0.08;
        const ym = String(t.year || t.releaseDate || '').match(/\b(19\d\d|20\d\d)\b/);
        if (seedYear && ym) {
          const diff = Math.abs(Number(ym[1]) - seedYear);
          if (diff <= 5) affinityBonus += 0.14;
          else if (diff <= 10) affinityBonus += 0.07;
        }
      }

      // Reduce literal title-echo tracks during mood discovery (e.g., 4 tracks all titled "Late Night Chill")
      const moodEchoPenalty = (intent.type === 'mood' && simTitle >= 0.88 && t.source !== 'JioSaavn') ? 0.22 : 0;

      rec.sim = bestSim;
      rec.vibeSim = vibeSim;
      rec.vec = vec;
      const multiBonus = rec.sources.size >= 2 ? 0.20 : (rec.metaVerified ? 0.12 : 0);
      const simWeight = intent.type === 'similar' ? 0.0 : 0.48;
      const bm25Weight = intent.type === 'similar' ? 0.08 : 0.45;
      const vibeWeight = (intent.type === 'mood' || intent.type === 'similar') ? 0.60 : 0.15;
      rec.total = (rec.rrf * 28) + multiBonus + (bm25Norm * bm25Weight) + (bestSim * simWeight) + (vibeSim * vibeWeight) + langBonus + affinityBonus + playableBonus + (taste * 0.035) - moodEchoPenalty;

      if (rec.isLyric) {
        rec.badge = 'Lyric match';
      } else if (rec.sources.size >= 2) {
        rec.badge = 'Multi-source';
      } else if (rec.metaVerified) {
        rec.badge = 'Verified';
      } else if (intent.type === 'similar' && (vibeSim >= 0.35 || affinityBonus >= 0.20)) {
        rec.badge = 'Similar vibe';
      } else if (intent.type === 'mood' && vibeSim >= 0.30) {
        rec.badge = 'Mood match';
      } else if (bestSim >= 0.85 && intent.type !== 'similar') {
        rec.badge = `${Math.min(99, Math.round(bestSim * 100))}% match`;
      } else if (bestSim >= 0.45 && intent.type !== 'similar') {
        rec.badge = 'Phonetic fix';
      } else {
        rec.badge = 'Smart pick';
      }
    });

    // MMR-lite diversity re-ranking so 1 artist doesn't dominate Mood/Similar results
    const maxPerArtist = (intent.type === 'mood' || intent.type === 'similar') ? 2 : 4;
    const remaining = candidates.sort((a, b) => b.total - a.total);
    const selected = [];
    const artistCount = new Map();

    while (remaining.length && selected.length < maxResults) {
      let pickIdx = 0;
      if (selected.length >= 1) {
        let bestAdj = -Infinity;
        for (let i = 0; i < Math.min(remaining.length, 15); i += 1) {
          const item = remaining[i];
          const aKey = phoneticKey(String(item.track.artist || '').split(/,|&/)[0] || '');
          const cnt = artistCount.get(aKey) || 0;
          const penalty = cnt >= maxPerArtist ? 0.45 : cnt * 0.08;
          const adj = item.total - penalty;
          if (adj > bestAdj) {
            bestAdj = adj;
            pickIdx = i;
          }
        }
      }
      const chosen = remaining.splice(pickIdx, 1)[0];
      const aKey = phoneticKey(String(chosen.track.artist || '').split(/,|&/)[0] || '');
      artistCount.set(aKey, (artistCount.get(aKey) || 0) + 1);
      selected.push({
        track: chosen.track,
        isLyric: chosen.isLyric,
        badge: chosen.badge,
        snippet: chosen.snippet,
        sources: Array.from(chosen.sources),
        score: chosen.total,
        sim: chosen.sim,
        vibeSim: chosen.vibeSim
      });
    }
    return selected;
  }

  const VERSION_RE = /\b(remix|mix|dance mix|lofi|lo fi|flip|slowed|reverb|unplugged|acoustic|cover|version|reprise|instrumental|extended|radio edit|edit|live|female|male|sad|duet|karaoke|8d|sped up|mashup)\b/gi;

  function isRemixOrCover(title) {
    const t = normalizeText(title || '');
    return VERSION_RE.test(t) ? (VERSION_RE.lastIndex = 0, true) : false;
  }

  function stripVersionSuffix(title) {
    return normalizeText(title || '')
      .replace(VERSION_RE, ' ')
      .replace(/\b(from|ost|bgm|title track)\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  // Collapse Remix/Lofi/Slowed/Unplugged copies into 1 primary card with a .versions[] list
  function collapseDuplicateVersions(tracks) {
    if (!Array.isArray(tracks) || tracks.length <= 1) return Array.isArray(tracks) ? tracks : [];
    const groups = new Map();
    const order = [];
    for (const track of tracks) {
      if (!track || !track.title) continue;
      const base = stripVersionSuffix(track.title) || normalizeText(track.title);
      const a0 = String(track.artist || '').split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0] || '';
      const key = `${phoneticKey(base)}:${phoneticKey(a0).slice(0, 6)}`;
      if (!key || key === ':') {
        order.push({ solo: true, track });
        continue;
      }
      if (!groups.has(key)) {
        groups.set(key, []);
        order.push({ solo: false, key });
      }
      groups.get(key).push(track);
    }

    const out = [];
    for (const slot of order) {
      if (slot.solo) {
        out.push(slot.track);
        continue;
      }
      const list = groups.get(slot.key);
      if (list.length === 1) {
        out.push(list[0]);
        continue;
      }
      // Prefer full original non-remix track (JioSaavn > Audius > others)
      const ranked = list.slice().sort((a, b) => {
        const ra = (isRemixOrCover(a.title) ? 1 : 0) * 10 + (a.source === 'JioSaavn' ? 0 : (a.source === 'Audius' ? 2 : 5));
        const rb = (isRemixOrCover(b.title) ? 1 : 0) * 10 + (b.source === 'JioSaavn' ? 0 : (b.source === 'Audius' ? 2 : 5));
        return ra - rb;
      });
      const primary = { ...ranked[0], _versions: ranked.slice(1) };
      out.push(primary);
    }
    return out;
  }

  function detectPreferredLanguage(tracks) {
    if (!Array.isArray(tracks) || !tracks.length) return '';
    const counts = new Map();
    const skip = new Set(['', 'music', 'search', 'smart ai', 'local', 'all', 'global']);
    for (const t of tracks.slice(0, 40)) {
      const lang = String((t && t.language) || '').trim();
      if (!lang || skip.has(lang.toLowerCase())) continue;
      counts.set(lang, (counts.get(lang) || 0) + 1);
    }
    let best = '';
    let max = 0;
    counts.forEach((n, l) => {
      if (n > max) { max = n; best = l; }
    });
    return max >= 2 ? best : '';
  }

  function expandMoodQuery(intent, preferredLang = '') {
    const lang = intent.language || preferredLang || '';
    const vibes = Array.isArray(intent.vibes) ? intent.vibes : [];
    const base = sanitizeQuery(intent.searchTerms || intent.query || '');
    if (vibes.includes('chill') && /\blate\s+night\b/i.test(base)) {
      return sanitizeQuery(`${lang} soothing midnight acoustic melody songs`.trim());
    }
    if (vibes.includes('romantic')) return sanitizeQuery(`${lang} ${base} love melody songs`.trim());
    if (vibes.includes('energetic')) return sanitizeQuery(`${lang} ${base} upbeat hits`.trim());
    if (vibes.includes('melancholic')) return sanitizeQuery(`${lang} ${base} soulful sad songs`.trim());
    if (vibes.includes('devotional')) return sanitizeQuery(`${lang} ${base} bhakti songs`.trim());
    return sanitizeQuery(`${lang} ${base} songs`.trim());
  }

  // Daily local "Forgotten Gems" mix: liked/older tracks not played recently
  function buildForgottenGems(likedTracks, recentTracks, blockedSet = null, maxCount = 15) {
    const liked = Array.isArray(likedTracks) ? likedTracks : [];
    const recent = Array.isArray(recentTracks) ? recentTracks : [];
    const recentTopIds = new Set(recent.slice(0, 10).map(t => t && t.id).filter(Boolean));
    const seen = new Set();
    const pool = [];
    for (const t of [...liked, ...recent.slice(10)]) {
      if (!t || !t.id || seen.has(t.id) || recentTopIds.has(t.id)) continue;
      if (blockedSet && blockedSet.has(t.id)) continue;
      if (t.source === 'Radio') continue;
      seen.add(t.id);
      pool.push(t);
    }
    // Deterministic daily rotate so today's Forgotten Gems stays stable within the day
    const daySeed = Math.floor(Date.now() / 86_400_000);
    return pool
      .map((t, i) => ({ t, k: ((i + 1) * 2654435761 + daySeed * 1597334677) >>> 0 }))
      .sort((a, b) => a.k - b.k)
      .slice(0, maxCount)
      .map(x => x.t);
  }

  // Smart Vibe Shuffle: orders tracks closest to seedTrack's 8-dim vibe vector
  function sortByVibeAffinity(seedTrack, tracks) {
    if (!seedTrack || !Array.isArray(tracks) || tracks.length <= 1) return Array.isArray(tracks) ? tracks.slice() : [];
    const seedVec = buildVibeVector(seedTrack);
    const seedLang = String(seedTrack.language || '').toLowerCase();
    return tracks.slice().sort((a, b) => {
      if (a.id === seedTrack.id) return -1;
      if (b.id === seedTrack.id) return 1;
      const sa = cosineSim(seedVec, buildVibeVector(a)) + (seedLang && String(a.language || '').toLowerCase() === seedLang ? 0.25 : 0);
      const sb = cosineSim(seedVec, buildVibeVector(b)) + (seedLang && String(b.language || '').toLowerCase() === seedLang ? 0.25 : 0);
      return sb - sa;
    });
  }

  // ----- Per-Device Private Taste Graph (Zero Cloud, Unique Per Listener) -----
  const TASTE_KEY = 'svara_taste_profile_v1';

  function generateDeviceSeed() {
    try {
      if (root.crypto && typeof root.crypto.getRandomValues === 'function') {
        const arr = new Uint32Array(1);
        root.crypto.getRandomValues(arr);
        return arr[0] >>> 0;
      }
    } catch (_) {}
    return ((Date.now() ^ Math.floor(Math.random() * 0xFFFFFFFF)) >>> 0) || 1337;
  }

  function getTimeBucket(dateObj) {
    const h = (dateObj || new Date()).getHours();
    if (h >= 5 && h < 12) return 'morning';
    if (h >= 12 && h < 17) return 'afternoon';
    if (h >= 17 && h < 22) return 'evening';
    return 'night';
  }

  function loadTasteProfile() {
    try {
      const raw = root.localStorage && root.localStorage.getItem(TASTE_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        if (p && typeof p === 'object' && p.deviceSeed) return p;
      }
    } catch (_) {}
    const fresh = {
      deviceSeed: generateDeviceSeed(),
      artists: {},
      languages: {},
      songs: {},
      vibeSum: new Array(VIBE_DIMS.length).fill(0),
      vibeCount: 0,
      timeBuckets: { morning: {}, afternoon: {}, evening: {}, night: {} },
      totalPlays: 0
    };
    saveTasteProfile(fresh);
    return fresh;
  }

  function saveTasteProfile(profile) {
    try {
      if (root.localStorage) root.localStorage.setItem(TASTE_KEY, JSON.stringify(profile));
    } catch (_) {}
  }

  function pruneMap(mapObj, maxEntries = 60) {
    const entries = Object.entries(mapObj || {});
    if (entries.length <= maxEntries) return mapObj;
    entries.sort((a, b) => (b[1].last || 0) - (a[1].last || 0));
    const out = {};
    entries.slice(0, maxEntries).forEach(([k, v]) => { out[k] = v; });
    return out;
  }

  // event: 'play' | 'complete' | 'skip' | 'like'
  function recordListenEvent(track, event = 'play') {
    if (!track || !track.id || track.source === 'Radio') return null;
    const p = loadTasteProfile();
    const now = Date.now();
    const weight = event === 'like' ? 2.4 : (event === 'complete' ? 1.5 : (event === 'skip' ? -0.75 : 0.6));
    const primaryArtist = String(track.artist || '').split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0].trim();
    const artistKey = phoneticKey(primaryArtist);
    const langRaw = String(track.language || '').trim().toLowerCase();
    const langSkip = new Set(['', 'search', 'global', 'music', 'smart ai', 'all', 'local']);

    if (artistKey) {
      const cur = p.artists[artistKey] || { label: primaryArtist, score: 0, plays: 0, last: 0 };
      cur.score = Math.max(-5, Math.min(40, cur.score + weight));
      if (event === 'play') cur.plays += 1;
      cur.last = now;
      p.artists[artistKey] = cur;
      p.artists = pruneMap(p.artists, 50);
    }

    if (langRaw && !langSkip.has(langRaw)) {
      const curL = p.languages[langRaw] || { label: track.language, score: 0, last: 0 };
      curL.score = Math.max(-3, Math.min(40, curL.score + weight));
      curL.last = now;
      p.languages[langRaw] = curL;
    }

    const sCur = p.songs[track.id] || { title: track.title, artist: primaryArtist, plays: 0, skips: 0, score: 0, last: 0 };
    if (event === 'play') {
      sCur.plays += 1;
      p.totalPlays = (p.totalPlays || 0) + 1;
    }
    if (event === 'skip') sCur.skips += 1;
    sCur.score = Math.max(-4, Math.min(30, sCur.score + weight));
    sCur.last = now;
    p.songs[track.id] = sCur;
    p.songs = pruneMap(p.songs, 120);

    if (event === 'complete' || event === 'like') {
      const vec = buildVibeVector(track);
      if (vec.some(x => x > 0)) {
        const mult = event === 'like' ? 1.5 : 1;
        for (let i = 0; i < VIBE_DIMS.length; i += 1) {
          p.vibeSum[i] = (p.vibeSum[i] || 0) + vec[i] * mult;
        }
        p.vibeCount = (p.vibeCount || 0) + mult;
      }
      const bucket = getTimeBucket(new Date(now));
      p.timeBuckets[bucket] = p.timeBuckets[bucket] || {};
      if (artistKey) {
        p.timeBuckets[bucket][artistKey] = (p.timeBuckets[bucket][artistKey] || 0) + mult;
      }
    }

    saveTasteProfile(p);
    return p;
  }

  function getPersonalSeeds(profile = null) {
    const p = profile || loadTasteProfile();
    const bucket = getTimeBucket();
    const bucketMap = (p.timeBuckets && p.timeBuckets[bucket]) || {};
    const now = Date.now();
    const topArtists = Object.entries(p.artists || {})
      .map(([k, v]) => {
        const ageDays = Math.max(0, (now - (v.last || 0)) / 86_400_000);
        const recency = Math.exp(-ageDays / 21);
        const timeBonus = (bucketMap[k] || 0) * 0.6;
        return { key: k, label: v.label, score: v.score * recency + timeBonus };
      })
      .filter(x => x.score > 0.3 && x.label)
      .sort((a, b) => b.score - a.score)
      .slice(0, 4);

    const topLangs = Object.entries(p.languages || {})
      .filter(([, v]) => v && v.score > 0.3)
      .sort((a, b) => b[1].score - a[1].score)
      .slice(0, 2)
      .map(([k, v]) => ({ id: k, label: v.label || k }));

    const vibeCentroid = p.vibeCount > 0 ? p.vibeSum.map(x => x / p.vibeCount) : null;
    return {
      deviceSeed: p.deviceSeed || 1337,
      totalPlays: p.totalPlays || 0,
      timeBucket: bucket,
      topArtists,
      topLangs,
      topVibes: vibeCentroid ? topVibeLabels(vibeCentroid, 2) : [],
      vibeCentroid
    };
  }

  function seedHash(str, deviceSeed) {
    let h = (Number(deviceSeed) || 1337) >>> 0;
    for (let i = 0; i < str.length; i += 1) {
      h = Math.imul(h ^ str.charCodeAt(i), 16777619) >>> 0;
    }
    return (h % 1000) / 1000;
  }

  function rankPersonalized(tracks, profile = null, blockedSet = null, maxResults = 16) {
    if (!Array.isArray(tracks) || !tracks.length) return [];
    const p = profile || loadTasteProfile();
    const seeds = getPersonalSeeds(p);
    const now = Date.now();
    const scored = [];
    const seen = new Set();

    for (const t of tracks) {
      if (!t || !t.id || !t.title || seen.has(t.id) || t.source === 'Radio') continue;
      if (blockedSet && blockedSet.has(t.id)) continue;
      seen.add(t.id);
      const a0 = String(t.artist || '').split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0].trim();
      const aKey = phoneticKey(a0);
      const langKey = String(t.language || '').trim().toLowerCase();
      const sInfo = p.songs[t.id];
      const aInfo = p.artists[aKey];
      const lInfo = p.languages[langKey];

      let score = 0;
      if (aInfo) score += Math.min(2.5, aInfo.score * 0.25);
      if (lInfo) score += Math.min(1.6, lInfo.score * 0.18);
      if (seeds.vibeCentroid) score += cosineSim(seeds.vibeCentroid, buildVibeVector(t)) * 1.4;
      if (sInfo && sInfo.skips > 0) score -= sInfo.skips * 0.8;
      if (sInfo && sInfo.last && (now - sInfo.last) < 6 * 3600_000) score -= 1.2; // keep fresh
      // Anonymous device-unique tie-breaker so two listeners never get identical ordering
      score += seedHash(`${t.id}:${new Date().toDateString()}`, seeds.deviceSeed) * 0.75;
      scored.push({ track: t, aKey, score });
    }

    scored.sort((a, b) => b.score - a.score);
    const picked = [];
    const artistCap = new Map();
    for (const item of scored) {
      const cnt = artistCap.get(item.aKey) || 0;
      if (cnt >= 2 && scored.length > maxResults) continue;
      artistCap.set(item.aKey, cnt + 1);
      picked.push(item.track);
      if (picked.length >= maxResults) break;
    }
    return picked;
  }

  function computeSessionVibeCentroid(recentTracks) {
    if (!Array.isArray(recentTracks) || !recentTracks.length) return null;
    const sum = new Array(VIBE_DIMS.length).fill(0);
    let n = 0;
    for (const t of recentTracks.slice(0, 12)) {
      const v = buildVibeVector(t);
      if (v.some(x => x > 0)) {
        for (let i = 0; i < VIBE_DIMS.length; i += 1) sum[i] += v[i];
        n += 1;
      }
    }
    return n ? sum.map(x => x / n) : null;
  }

  const SvaraBetaAI = {
    ALLOWED_HOSTS,
    VIBE_DIMS,
    sanitizeQuery,
    escapeSafe,
    isSafeHttpsUrl,
    phoneticWord,
    phoneticKey,
    diceSimilarity,
    damerauDistance,
    hybridStringSim,
    buildVibeVector,
    cosineSim,
    topVibeLabels,
    parseIntent,
    computeBM25Scores,
    searchItunesMeta,
    searchMusicBrainzMeta,
    searchLrclibMulti,
    extractSnippet,
    isSeedClone,
    isRemixOrCover,
    stripVersionSuffix,
    collapseDuplicateVersions,
    detectPreferredLanguage,
    expandMoodQuery,
    buildForgottenGems,
    sortByVibeAffinity,
    loadTasteProfile,
    recordListenEvent,
    getPersonalSeeds,
    rankPersonalized,
    fuseAndRank,
    computeSessionVibeCentroid
  };

  root.SvaraBetaAI = SvaraBetaAI;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { SvaraBetaAI };
  }
})(typeof window !== 'undefined' ? window : globalThis);
