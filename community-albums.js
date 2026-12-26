// =========================================================================
// Svara Community Albums & Local Username Profile (Android + Web Shared)
// - Unlimited editable username in Settings (no login page yet)
// - User-created albums with explicit permission step before making public
// - Public albums visible to everyone with creator name & creation date
// - Interactive 1–5 star ratings with live average & voter count
// - Live Cloudflare Worker sync (/albums) with honest local-first fallback
// =========================================================================
(function (root) {
  'use strict';

  const PROFILE_KEY = 'svara_user_profile_v1';
  const ALBUMS_KEY = 'svara_community_albums_v1';
  const WORKER_BASE = 'https://svara-yt.grandhi-12103606.workers.dev';
  const MAX_ALBUM_TRACKS = 50;
  const MAX_NAME_LEN = 60;
  const MAX_DESC_LEN = 220;
  const MAX_USER_LEN = 30;
  const BAYES_PRIOR_COUNT = 3;
  const BAYES_PRIOR_AVG = 3.8;

  let remoteSyncState = 'idle'; // 'idle' | 'syncing' | 'live' | 'local'
  let communitySort = 'top';    // 'top' | 'newest' | 'most_rated'
  let lastSyncAt = 0;

  function safeReadJson(key, fallback) {
    try {
      const raw = root.localStorage && root.localStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed !== null && parsed !== undefined ? parsed : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function safeWriteJson(key, val) {
    try {
      if (root.localStorage) {
        root.localStorage.setItem(key, JSON.stringify(val));
      }
    } catch (_) {}
  }

  function esc(str) {
    if (typeof root.escapeHtml === 'function') return root.escapeHtml(str);
    return String(str || '').replace(/[<>&"']/g, c => (
      { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' }[c] || c
    ));
  }

  function sanitizeText(raw, maxLen) {
    return String(raw || '')
      .replace(/[\u0000-\u001F\u007F<>`]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, maxLen || 60);
  }

  function sanitizeUsername(raw) {
    return String(raw || '')
      .replace(/[\u0000-\u001F\u007F<>"'`]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, MAX_USER_LEN);
  }

  function safeHttpsUrl(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    if (/^https:\/\//i.test(s)) return s;
    if (/^http:\/\//i.test(s)) return s.replace(/^http:\/\//i, 'https://');
    if (/^data:image\/svg\+xml/i.test(s)) return s;
    return '';
  }

  function genUserId() {
    const rand = Math.random().toString(36).slice(2, 10);
    return `u-${Date.now().toString(36)}-${rand}`;
  }

  function genAlbumId() {
    const rand = Math.random().toString(36).slice(2, 9);
    return `pub-${Date.now().toString(36)}-${rand}`;
  }

  // ----- User Profile (unlimited username edits, no login required yet) -----
  function getProfile() {
    const saved = safeReadJson(PROFILE_KEY, null);
    if (saved && typeof saved === 'object' && saved.userId) {
      return {
        userId: String(saved.userId),
        username: sanitizeUsername(saved.username || ''),
        updatedAt: Number(saved.updatedAt) || 0
      };
    }
    const fresh = { userId: genUserId(), username: '', updatedAt: 0 };
    safeWriteJson(PROFILE_KEY, fresh);
    return fresh;
  }

  function getUsername() {
    return getProfile().username;
  }

  function setUsername(rawName) {
    const clean = sanitizeUsername(rawName);
    if (clean.length < 2) {
      return { ok: false, error: 'Username must be at least 2 characters' };
    }
    const prev = getProfile();
    const next = {
      userId: prev.userId,
      username: clean,
      updatedAt: Date.now()
    };
    safeWriteJson(PROFILE_KEY, next);

    // Update creatorName across all albums authored by this user (unlimited edits reflected everywhere)
    const list = loadLocalAlbums();
    let changed = false;
    const ownedToPatch = [];
    for (const alb of list) {
      if (alb.creatorId === next.userId && alb.creatorName !== clean) {
        alb.creatorName = clean;
        alb.updatedAt = next.updatedAt;
        changed = true;
        if (alb.isPublic) ownedToPatch.push(alb.id);
      }
    }
    if (changed) {
      safeWriteJson(ALBUMS_KEY, list);
      ownedToPatch.forEach((id) => {
        patchRemoteAlbum(id, { creatorId: next.userId, creatorName: clean }).catch(() => {});
      });
    }
    return { ok: true, profile: next };
  }

  function formatAlbumDate(ts) {
    const n = Number(ts) || Date.now();
    try {
      return new Date(n).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    } catch (_) {
      return new Date(n).toISOString().slice(0, 10);
    }
  }

  // ----- Rating Calculations (Exact Mean + Bayesian Weighted Score) -----
  function computeRatingStats(ratingsMap, fallbackAvg, fallbackCount) {
    const map = (ratingsMap && typeof ratingsMap === 'object') ? ratingsMap : null;
    const keys = map ? Object.keys(map) : [];
    let count = 0;
    let sum = 0;
    for (const k of keys) {
      const v = Number(map[k]);
      if (Number.isFinite(v) && v >= 1 && v <= 5) {
        count += 1;
        sum += Math.round(v);
      }
    }
    if (count === 0 && Number(fallbackCount) > 0 && Number(fallbackAvg) > 0) {
      count = Math.max(0, Math.round(Number(fallbackCount)));
      const avg = Math.min(5, Math.max(1, Number(fallbackAvg)));
      const bayes = ((count / (count + BAYES_PRIOR_COUNT)) * avg) + ((BAYES_PRIOR_COUNT / (count + BAYES_PRIOR_COUNT)) * BAYES_PRIOR_AVG);
      return { avg: Math.round(avg * 10) / 10, count, bayes: Math.round(bayes * 100) / 100 };
    }
    if (count === 0) {
      return { avg: 0, count: 0, bayes: 0 };
    }
    const avg = sum / count;
    const bayes = ((count / (count + BAYES_PRIOR_COUNT)) * avg) + ((BAYES_PRIOR_COUNT / (count + BAYES_PRIOR_COUNT)) * BAYES_PRIOR_AVG);
    return {
      avg: Math.round(avg * 10) / 10,
      count,
      bayes: Math.round(bayes * 100) / 100
    };
  }

  function formatRatingSummary(avg, count) {
    const c = Math.max(0, Math.round(Number(count) || 0));
    if (c === 0) return 'Not rated yet';
    const a = Number(avg) || 0;
    return `★ ${a.toFixed(1)} • ${c} ${c === 1 ? 'rating' : 'ratings'}`;
  }

  function formatPeopleRated(count) {
    const c = Math.max(0, Math.round(Number(count) || 0));
    if (c === 0) return 'No ratings yet — tap a star to rate';
    return `${c} ${c === 1 ? 'person rated' : 'people rated'}`;
  }

  // ----- Local Album Persistence & Sanitization -----
  function sanitizeTrackForAlbum(t) {
    if (!t || typeof t !== 'object' || !t.id || !t.title) return null;
    const art = safeHttpsUrl(t.art || t.remoteArt || '');
    return {
      id: String(t.id).slice(0, 80),
      title: sanitizeText(t.title, 120),
      artist: sanitizeText(t.artist || 'Unknown Artist', 120),
      album: sanitizeText(t.album || '', 120),
      language: sanitizeText(t.language || '', 40),
      year: sanitizeText(t.year || '', 12),
      durationSec: Math.max(0, Math.min(3600, Math.round(Number(t.durationSec) || 0))),
      source: sanitizeText(t.source || 'JioSaavn', 30),
      art,
      previewUrl: safeHttpsUrl(t.previewUrl || t.audioUrl || t.streamUrl || ''),
      audioUrl: safeHttpsUrl(t.audioUrl || t.previewUrl || t.streamUrl || ''),
      streamUrl: safeHttpsUrl(t.streamUrl || t.audioUrl || t.previewUrl || ''),
      videoId: /^[a-zA-Z0-9_-]{6,20}$/.test(String(t.videoId || '')) ? String(t.videoId) : '',
      isYouTube: Boolean(t.isYouTube)
    };
  }

  function normalizeAlbumRecord(raw, sourceHint) {
    if (!raw || typeof raw !== 'object' || !raw.id || !raw.name) return null;
    const tracks = Array.isArray(raw.tracks)
      ? raw.tracks.map(sanitizeTrackForAlbum).filter(Boolean).slice(0, MAX_ALBUM_TRACKS)
      : [];
    const ratings = (raw.ratings && typeof raw.ratings === 'object') ? { ...raw.ratings } : {};
    const stats = computeRatingStats(ratings, raw.ratingAvg, raw.ratingCount);
    const createdAt = Number(raw.createdAt) || Date.now();
    return {
      id: String(raw.id).slice(0, 80),
      name: sanitizeText(raw.name, MAX_NAME_LEN),
      description: sanitizeText(raw.description || '', MAX_DESC_LEN),
      query: sanitizeText(raw.query || raw.name, MAX_NAME_LEN),
      cover: safeHttpsUrl(raw.cover || (tracks[0] && tracks[0].art) || ''),
      tracks,
      isPublic: Boolean(raw.isPublic),
      creatorId: String(raw.creatorId || '').slice(0, 80),
      creatorName: sanitizeUsername(raw.creatorName || 'Listener') || 'Listener',
      createdAt,
      updatedAt: Number(raw.updatedAt) || createdAt,
      source: sourceHint || raw.source || 'local',
      ratings,
      ratingAvg: stats.avg,
      ratingCount: stats.count,
      ratingBayes: stats.bayes
    };
  }

  function loadLocalAlbums() {
    const raw = safeReadJson(ALBUMS_KEY, []);
    if (!Array.isArray(raw)) return [];
    return raw.map(a => normalizeAlbumRecord(a, a && a.source)).filter(Boolean);
  }

  function saveLocalAlbums(list) {
    const clean = (Array.isArray(list) ? list : []).map(a => normalizeAlbumRecord(a, a && a.source)).filter(Boolean);
    safeWriteJson(ALBUMS_KEY, clean);
    return clean;
  }

  function upsertLocalAlbum(album) {
    const clean = normalizeAlbumRecord(album, album && album.source);
    if (!clean) return null;
    const list = loadLocalAlbums();
    const idx = list.findIndex(a => a.id === clean.id);
    if (idx >= 0) list[idx] = clean;
    else list.unshift(clean);
    saveLocalAlbums(list);
    return clean;
  }

  function getAlbumById(id) {
    if (!id) return null;
    return loadLocalAlbums().find(a => a.id === id) || null;
  }

  function getMyRating(album) {
    if (!album) return 0;
    const uid = getProfile().userId;
    const v = album.ratings && Number(album.ratings[uid]);
    return (Number.isFinite(v) && v >= 1 && v <= 5) ? Math.round(v) : 0;
  }

  // ----- Remote Cloudflare Worker Sync (graceful local fallback) -----
  function getWorkerBase() {
    return (typeof root.WORKER_BASE === 'string' && root.WORKER_BASE.startsWith('https://'))
      ? root.WORKER_BASE
      : WORKER_BASE;
  }

  async function safeFetchJson(url, opts, timeoutMs = 4500) {
    if (typeof root.fetch !== 'function') return null;
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      const res = await root.fetch(url, {
        ...(opts || {}),
        signal: ctrl ? ctrl.signal : undefined,
        headers: { 'Content-Type': 'application/json', ...((opts && opts.headers) || {}) }
      });
      if (!res || !res.ok) return null;
      return await res.json();
    } catch (_) {
      return null;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function syncPublicAlbums(force = false) {
    const now = Date.now();
    if (!force && now - lastSyncAt < 30000 && remoteSyncState !== 'idle') {
      return { status: remoteSyncState, albums: getPublicAlbums() };
    }
    remoteSyncState = 'syncing';
    const data = await safeFetchJson(`${getWorkerBase()}/albums`, { method: 'GET' }, 4500);
    lastSyncAt = now;
    if (data && Array.isArray(data.albums)) {
      remoteSyncState = 'live';
      const local = loadLocalAlbums();
      const myUid = getProfile().userId;
      const remoteIds = new Set();
      const byId = new Map(local.map(a => [a.id, a]));
      for (const remoteRaw of data.albums) {
        const remote = normalizeAlbumRecord({ ...remoteRaw, isPublic: true }, 'remote');
        if (!remote) continue;
        remoteIds.add(remote.id);
        const existing = byId.get(remote.id);
        if (existing) {
          // Merge local user's own rating if remote hasn't reflected it yet
          const mergedRatings = { ...(remote.ratings || {}) };
          if (existing.ratings && existing.ratings[myUid] && !mergedRatings[myUid]) {
            mergedRatings[myUid] = existing.ratings[myUid];
          }
          const stats = computeRatingStats(mergedRatings, remote.ratingAvg, remote.ratingCount);
          byId.set(remote.id, {
            ...existing,
            ...remote,
            tracks: remote.tracks.length ? remote.tracks : existing.tracks,
            ratings: mergedRatings,
            ratingAvg: stats.avg,
            ratingCount: stats.count,
            ratingBayes: stats.bayes
          });
        } else {
          byId.set(remote.id, remote);
        }
      }
      // Prune previously cached remote albums from other users that were deleted or made private
      for (const [id, alb] of byId.entries()) {
        if (alb.source === 'remote' && alb.creatorId !== myUid && !remoteIds.has(id)) {
          byId.delete(id);
        }
      }
      saveLocalAlbums(Array.from(byId.values()));
    } else {
      remoteSyncState = 'local';
    }
    return { status: remoteSyncState, albums: getPublicAlbums() };
  }

  async function publishRemoteAlbum(album) {
    const data = await safeFetchJson(`${getWorkerBase()}/albums`, {
      method: 'POST',
      body: JSON.stringify(album)
    }, 5500);
    if (data && data.ok) {
      remoteSyncState = 'live';
      return true;
    }
    return false;
  }

  async function patchRemoteAlbum(albumId, patch) {
    const data = await safeFetchJson(`${getWorkerBase()}/albums/${encodeURIComponent(albumId)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch)
    }, 4500);
    return Boolean(data && data.ok);
  }

  async function deleteRemoteAlbum(albumId, creatorId) {
    const data = await safeFetchJson(`${getWorkerBase()}/albums/${encodeURIComponent(albumId)}?creatorId=${encodeURIComponent(creatorId || '')}`, {
      method: 'DELETE'
    }, 4500);
    return Boolean(data && data.ok);
  }

  async function rateRemoteAlbum(albumId, raterId, stars) {
    const data = await safeFetchJson(`${getWorkerBase()}/albums/${encodeURIComponent(albumId)}/rate`, {
      method: 'POST',
      body: JSON.stringify({ raterId, stars })
    }, 4500);
    if (data && data.ok) {
      remoteSyncState = 'live';
      return data;
    }
    return null;
  }

  // ----- Public CRUD Operations -----
  function createCommunityAlbum(opts) {
    const profile = getProfile();
    const name = sanitizeText(opts && opts.name, MAX_NAME_LEN);
    if (!name) return { ok: false, error: 'Enter an album name' };

    const isPublic = Boolean(opts && opts.isPublic);
    if (isPublic && opts.publicConsentGranted !== true) {
      return { ok: false, error: 'Public permission confirmation required' };
    }

    let creatorName = sanitizeUsername((opts && opts.creatorName) || profile.username);
    if (creatorName.length >= 2 && creatorName !== profile.username) {
      setUsername(creatorName);
    }
    if (creatorName.length < 2) {
      return { ok: false, error: 'Please pick a username (2+ characters)' };
    }

    const now = Date.now();
    const tracks = Array.isArray(opts && opts.tracks)
      ? opts.tracks.map(sanitizeTrackForAlbum).filter(Boolean).slice(0, MAX_ALBUM_TRACKS)
      : [];
    const album = normalizeAlbumRecord({
      id: (opts && opts.id) || genAlbumId(),
      name,
      description: (opts && opts.description) || '',
      query: (opts && opts.query) || name,
      cover: (opts && opts.cover) || (tracks[0] && tracks[0].art) || '',
      tracks,
      isPublic,
      creatorId: profile.userId,
      creatorName,
      createdAt: now,
      updatedAt: now,
      source: 'local',
      ratings: {},
      ratingAvg: 0,
      ratingCount: 0
    }, 'local');

    upsertLocalAlbum(album);
    if (isPublic) {
      publishRemoteAlbum(album).catch(() => {});
    }
    return { ok: true, album };
  }

  function setAlbumVisibility(albumId, makePublic, consentGranted) {
    if (makePublic && consentGranted !== true) {
      return { ok: false, error: 'Public permission confirmation required' };
    }
    const profile = getProfile();
    const alb = getAlbumById(albumId);
    if (!alb) return { ok: false, error: 'Album not found' };
    if (alb.creatorId !== profile.userId) return { ok: false, error: 'Only the creator can change visibility' };

    alb.isPublic = Boolean(makePublic);
    alb.updatedAt = Date.now();
    upsertLocalAlbum(alb);
    if (alb.isPublic) {
      publishRemoteAlbum(alb).catch(() => {});
    } else {
      patchRemoteAlbum(alb.id, { creatorId: profile.userId, isPublic: false }).catch(() => {});
    }
    return { ok: true, album: alb };
  }

  function deleteCommunityAlbum(albumId) {
    const profile = getProfile();
    const list = loadLocalAlbums();
    const target = list.find(a => a.id === albumId);
    if (!target) return { ok: false, error: 'Album not found' };
    if (target.creatorId && target.creatorId !== profile.userId) {
      return { ok: false, error: 'Only the creator can delete this album' };
    }
    saveLocalAlbums(list.filter(a => a.id !== albumId));
    if (target.isPublic) {
      deleteRemoteAlbum(albumId, profile.userId).catch(() => {});
    }
    return { ok: true };
  }

  function appendTracksToAlbum(albumId, newTracks) {
    const alb = getAlbumById(albumId);
    if (!alb) return null;
    const seen = new Set(alb.tracks.map(t => t.id));
    for (const raw of (newTracks || [])) {
      const t = sanitizeTrackForAlbum(raw);
      if (t && !seen.has(t.id) && alb.tracks.length < MAX_ALBUM_TRACKS) {
        seen.add(t.id);
        alb.tracks.push(t);
      }
    }
    if (!alb.cover && alb.tracks[0] && alb.tracks[0].art) alb.cover = alb.tracks[0].art;
    alb.updatedAt = Date.now();
    upsertLocalAlbum(alb);
    if (alb.isPublic && alb.creatorId === getProfile().userId) {
      publishRemoteAlbum(alb).catch(() => {});
    }
    return alb;
  }

  function rateAlbum(albumId, starsRaw) {
    const stars = Math.round(Number(starsRaw));
    if (!Number.isFinite(stars) || stars < 1 || stars > 5) {
      return { ok: false, error: 'Choose between 1 and 5 stars' };
    }
    const profile = getProfile();
    const alb = getAlbumById(albumId);
    if (!alb) return { ok: false, error: 'Album not found' };

    alb.ratings = alb.ratings && typeof alb.ratings === 'object' ? { ...alb.ratings } : {};
    alb.ratings[profile.userId] = stars;
    const stats = computeRatingStats(alb.ratings);
    alb.ratingAvg = stats.avg;
    alb.ratingCount = stats.count;
    alb.ratingBayes = stats.bayes;
    alb.updatedAt = Date.now();
    upsertLocalAlbum(alb);

    if (alb.isPublic) {
      rateRemoteAlbum(alb.id, profile.userId, stars).then((res) => {
        if (res && Number(res.ratingCount) > 0) {
          const cur = getAlbumById(alb.id);
          if (cur) {
            cur.ratingAvg = Number(res.ratingAvg) || cur.ratingAvg;
            cur.ratingCount = Number(res.ratingCount) || cur.ratingCount;
            cur.ratingBayes = computeRatingStats(null, cur.ratingAvg, cur.ratingCount).bayes;
            upsertLocalAlbum(cur);
          }
        }
      }).catch(() => {});
    }

    return { ok: true, album: alb, stars, ratingAvg: stats.avg, ratingCount: stats.count };
  }

  function getPublicAlbums(sortOverride) {
    const sort = sortOverride || communitySort || 'top';
    const list = loadLocalAlbums().filter(a => a.isPublic);
    list.sort((a, b) => {
      if (sort === 'newest') return (b.createdAt - a.createdAt);
      if (sort === 'most_rated') return (b.ratingCount - a.ratingCount) || (b.ratingAvg - a.ratingAvg) || (b.createdAt - a.createdAt);
      return (b.ratingBayes - a.ratingBayes) || (b.ratingCount - a.ratingCount) || (b.createdAt - a.createdAt);
    });
    return list;
  }

  function getMyAlbums() {
    const uid = getProfile().userId;
    return loadLocalAlbums()
      .filter(a => a.creatorId === uid)
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  function setCommunitySort(next) {
    if (['top', 'newest', 'most_rated'].includes(next)) {
      communitySort = next;
      if (typeof root.renderCurrentView === 'function') root.renderCurrentView();
    }
  }

  // ----- UI Helpers: Settings Username Card -----
  function renderUsernameSettingsCardHtml() {
    const profile = getProfile();
    const hasName = Boolean(profile.username);
    return `
      <div class="p-3.5 rounded-2xl subtle-bg border border-soft space-y-2.5">
        <div class="flex items-center justify-between gap-2">
          <div class="min-w-0">
            <div class="text-xs font-semibold">Your Username</div>
            <div class="text-[11px] text-mut">Shown on albums you create • Edit anytime (no login needed yet)</div>
          </div>
          <span class="text-[10px] font-semibold px-2 py-0.5 rounded-full ${hasName ? 'accent-soft-bg' : 'surface border border-soft text-mut'} shrink-0">${hasName ? esc(profile.username) : 'Not set'}</span>
        </div>
        <div class="flex items-center gap-2">
          <input
            id="svara-username-input"
            type="text"
            maxlength="${MAX_USER_LEN}"
            value="${esc(profile.username)}"
            placeholder="Pick a username (e.g. Ananya, DJ_Rohan)"
            class="flex-1 min-w-0 px-3 py-2 rounded-xl surface border border-soft text-xs focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
          />
          <button type="button" onclick="window.SvaraCommunity.saveUsernameFromSettings()" class="svara-press px-3.5 py-2 rounded-xl accent-bg text-xs font-semibold shrink-0">Save</button>
        </div>
        <div class="text-[10px] text-mut">You can change your username as many times as you want.</div>
      </div>
    `;
  }

  function saveUsernameFromSettings() {
    const doc = root.document;
    const inp = doc && doc.getElementById('svara-username-input');
    const val = inp ? inp.value : '';
    const res = setUsername(val);
    if (!res.ok) {
      if (typeof root.showToast === 'function') root.showToast(res.error);
      return;
    }
    if (typeof root.showToast === 'function') {
      root.showToast(`Username saved as "${res.profile.username}"`);
    }
    if (typeof root.renderSettingsModalBody === 'function') root.renderSettingsModalBody();
    if (typeof root.renderCurrentView === 'function') root.renderCurrentView();
  }

  // ----- UI Helpers: Star Rating Widget (Album Detail) -----
  function renderStarRatingWidgetHtml(albumOrId) {
    const alb = typeof albumOrId === 'string' ? getAlbumById(albumOrId) : albumOrId;
    if (!alb) return '';
    const myStars = getMyRating(alb);
    const activeFill = myStars || Math.round(alb.ratingAvg || 0);
    const safeId = esc(alb.id);
    const starsHtml = [1, 2, 3, 4, 5].map(n => {
      const filled = n <= myStars;
      const avgLit = !myStars && n <= activeFill;
      const color = filled ? '#F5B301' : (avgLit ? 'rgba(245,179,1,0.65)' : 'var(--text-muted)');
      return `
        <button
          type="button"
          data-star="${n}"
          aria-label="Rate ${n} star${n === 1 ? '' : 's'}"
          onclick="window.SvaraCommunity.handleRateClick('${safeId}', ${n})"
          class="svara-press p-1 rounded-lg hover:bg-[var(--bg-hover)] transition-transform"
          style="color:${color}; font-size:22px; line-height:1;"
        >${filled || avgLit ? '★' : '☆'}</button>
      `;
    }).join('');

    return `
      <div class="p-3.5 rounded-2xl subtle-bg border border-soft flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div class="min-w-0">
          <div class="flex items-center gap-2">
            <span class="text-lg font-bold tabular-nums">${alb.ratingCount > 0 ? alb.ratingAvg.toFixed(1) : '—'}</span>
            <span class="text-xs font-semibold" style="color:#F5B301;">★</span>
            <span class="text-xs text-sec">${esc(formatPeopleRated(alb.ratingCount))}</span>
          </div>
          <div class="text-[11px] text-mut mt-0.5">
            ${myStars ? `Your rating: ${myStars} star${myStars === 1 ? '' : 's'} • Tap another star to change` : 'Tap a star to rate this album'}
          </div>
        </div>
        <div class="flex items-center gap-0.5 shrink-0" role="group" aria-label="Rate this album">
          ${starsHtml}
        </div>
      </div>
    `;
  }

  function handleRateClick(albumId, stars) {
    const res = rateAlbum(albumId, stars);
    if (!res.ok) {
      if (typeof root.showToast === 'function') root.showToast(res.error);
      return;
    }
    if (typeof root.svaraHaptic === 'function') root.svaraHaptic(8);
    if (typeof root.showToast === 'function') {
      root.showToast(`Rated ${stars}★ • Avg ${res.ratingAvg.toFixed(1)} (${res.ratingCount} ${res.ratingCount === 1 ? 'person' : 'people'})`);
    }
    if (typeof root.renderCurrentView === 'function') root.renderCurrentView();
  }

  // ----- UI Helpers: Create Album Modal + Explicit Public Permission Flow -----
  let draftAlbumState = null;

  function collectCandidateTracksForPicker() {
    const st = root.state || {};
    const seen = new Set();
    const out = [];
    const pools = [st.likedTracks || [], st.recentTracks || [], st.downloads || []];
    (st.playlists || []).forEach(p => { if (p && Array.isArray(p.tracks)) pools.push(p.tracks); });
    Object.values(st.languageTracks || {}).forEach(arr => { if (Array.isArray(arr)) pools.push(arr); });
    pools.forEach(arr => {
      for (const t of arr) {
        if (t && t.id && t.title && !seen.has(t.id)) {
          seen.add(t.id);
          out.push(t);
          if (out.length >= 24) return;
        }
      }
    });
    return out;
  }

  function openCreateAlbumModal(prefill) {
    const doc = root.document;
    const modal = doc && doc.getElementById('playlist-modal');
    const titleEl = doc && doc.getElementById('pl-modal-title');
    const bodyEl = doc && doc.getElementById('pl-modal-body');
    if (!modal || !titleEl || !bodyEl) return;

    const profile = getProfile();
    const candidates = collectCandidateTracksForPicker();
    draftAlbumState = {
      name: (prefill && prefill.name) || '',
      description: (prefill && prefill.description) || '',
      query: (prefill && prefill.query) || '',
      isPublic: true,
      selectedIds: new Set((prefill && prefill.trackIds) || []),
      creatorName: profile.username || '',
      candidates
    };

    titleEl.textContent = 'Create Album';
    renderDraftFormInto(bodyEl);
    modal.classList.remove('hidden');
    setTimeout(() => doc.getElementById('comm-album-name')?.focus(), 50);
  }

  function renderDraftFormInto(bodyEl) {
    const d = draftAlbumState;
    if (!d || !bodyEl) return;
    const hasUser = Boolean(getUsername());
    const tracksHtml = d.candidates.length ? `
      <div class="space-y-1.5">
        <div class="flex items-center justify-between">
          <span class="text-[11px] font-semibold uppercase tracking-wider text-mut">Add Songs (optional)</span>
          <span class="text-[10px] text-mut tabular-nums">${d.selectedIds.size} selected</span>
        </div>
        <div class="max-h-32 overflow-y-auto rounded-xl border border-soft divide-y divide-[var(--border-soft)]">
          ${d.candidates.slice(0, 14).map(t => {
            const checked = d.selectedIds.has(t.id);
            return `
              <label class="flex items-center gap-2.5 px-2.5 py-1.5 text-xs cursor-pointer hover:bg-[var(--bg-hover)]">
                <input type="checkbox" ${checked ? 'checked' : ''} onchange="window.SvaraCommunity.toggleDraftTrack('${esc(t.id)}', this.checked)" class="accent-[var(--accent)]" />
                <span class="truncate flex-1">${esc(t.title)}</span>
                <span class="text-[10px] text-mut truncate max-w-[90px]">${esc(t.artist || '')}</span>
              </label>
            `;
          }).join('')}
        </div>
      </div>
    ` : '';

    bodyEl.innerHTML = `
      <div class="space-y-3">
        <input id="comm-album-name" type="text" maxlength="${MAX_NAME_LEN}" value="${esc(d.name)}" placeholder="Album name (e.g. Monsoon Evening)" class="w-full px-3.5 py-2.5 rounded-xl subtle-bg border border-soft text-sm focus:outline-none focus:ring-2 focus:ring-[var(--accent)]" />
        <input id="comm-album-desc" type="text" maxlength="${MAX_DESC_LEN}" value="${esc(d.description)}" placeholder="Short note about the vibe (optional)" class="w-full px-3.5 py-2 rounded-xl subtle-bg border border-soft text-xs focus:outline-none focus:ring-2 focus:ring-[var(--accent)]" />
        <input id="comm-album-query" type="text" maxlength="${MAX_NAME_LEN}" value="${esc(d.query)}" placeholder="Smart auto-match keyword (singer, mood, movie, year)" class="w-full px-3.5 py-2 rounded-xl subtle-bg border border-soft text-xs focus:outline-none focus:ring-2 focus:ring-[var(--accent)]" />

        <div class="space-y-1">
          <div class="flex items-center justify-between">
            <label for="comm-album-creator" class="text-[11px] font-semibold uppercase tracking-wider text-mut">Creator Username</label>
            <span class="text-[10px] text-mut">${hasUser ? 'Editable in Settings' : 'Required to publish'}</span>
          </div>
          <input id="comm-album-creator" type="text" maxlength="${MAX_USER_LEN}" value="${esc(d.creatorName)}" placeholder="Your username (e.g. Arjun, Priya)" class="w-full px-3.5 py-2 rounded-xl subtle-bg border border-soft text-xs focus:outline-none focus:ring-2 focus:ring-[var(--accent)]" />
        </div>

        ${tracksHtml}

        <label class="flex items-start gap-2.5 p-3 rounded-xl border border-soft surface cursor-pointer">
          <input id="comm-album-public" type="checkbox" ${d.isPublic ? 'checked' : ''} class="mt-0.5 accent-[var(--accent)]" />
          <div class="min-w-0">
            <div class="text-xs font-semibold">Make this album public?</div>
            <div class="text-[11px] text-mut leading-snug">Ask my permission to share this album so everyone can view it, play it, and give 1–5 stars (shows your username &amp; date made).</div>
          </div>
        </label>

        <div class="flex justify-end gap-2 pt-1">
          <button type="button" onclick="closePlaylistModal()" class="px-4 py-2 rounded-xl subtle-bg text-xs font-medium text-sec">Cancel</button>
          <button type="button" onclick="window.SvaraCommunity.submitDraftAlbum()" class="px-4 py-2 rounded-xl accent-bg text-xs font-semibold">Continue</button>
        </div>
      </div>
    `;
  }

  function toggleDraftTrack(trackId, checked) {
    if (!draftAlbumState) return;
    if (checked) draftAlbumState.selectedIds.add(trackId);
    else draftAlbumState.selectedIds.delete(trackId);
  }

  function submitDraftAlbum() {
    const doc = root.document;
    if (!doc || !draftAlbumState) return;
    const name = (doc.getElementById('comm-album-name')?.value || '').trim();
    const description = (doc.getElementById('comm-album-desc')?.value || '').trim();
    const query = (doc.getElementById('comm-album-query')?.value || '').trim() || name;
    const creatorName = sanitizeUsername(doc.getElementById('comm-album-creator')?.value || '');
    const isPublic = Boolean(doc.getElementById('comm-album-public')?.checked);

    if (!name) {
      if (typeof root.showToast === 'function') root.showToast('Enter an album name');
      return;
    }
    if (creatorName.length < 2) {
      if (typeof root.showToast === 'function') root.showToast('Enter a username (at least 2 characters)');
      doc.getElementById('comm-album-creator')?.focus();
      return;
    }

    draftAlbumState.name = name;
    draftAlbumState.description = description;
    draftAlbumState.query = query;
    draftAlbumState.creatorName = creatorName;
    draftAlbumState.isPublic = isPublic;

    // Save/update username immediately (unlimited edits allowed)
    setUsername(creatorName);

    if (isPublic) {
      // Explicit permission confirmation prompt before making album public!
      const titleEl = doc.getElementById('pl-modal-title');
      const bodyEl = doc.getElementById('pl-modal-body');
      if (titleEl) titleEl.textContent = 'Allow Public Album?';
      if (bodyEl) {
        const pickedCount = draftAlbumState.selectedIds.size;
        bodyEl.innerHTML = `
          <div class="space-y-3">
            <div class="p-3.5 rounded-2xl subtle-bg border border-soft space-y-1.5">
              <div class="text-sm font-semibold">${esc(name)}</div>
              ${description ? `<div class="text-xs text-sec">${esc(description)}</div>` : ''}
              <div class="text-[11px] text-mut">Made by <strong>${esc(creatorName)}</strong> • ${esc(formatAlbumDate(Date.now()))} • ${pickedCount} selected song${pickedCount === 1 ? '' : 's'}</div>
            </div>
            <p class="text-xs text-sec leading-relaxed">
              Do you give permission to make <strong>${esc(name)}</strong> public? Everyone can see this album, listen to its songs, and rate it from 1 to 5 stars. You can switch it to private or delete it anytime.
            </p>
            <div class="flex flex-wrap justify-end gap-2 pt-1">
              <button type="button" onclick="window.SvaraCommunity.finalizeDraftAlbum(false)" class="px-3.5 py-2 rounded-xl subtle-bg border border-soft text-xs font-medium text-sec">Keep Private</button>
              <button type="button" onclick="window.SvaraCommunity.finalizeDraftAlbum(true)" class="px-4 py-2 rounded-xl accent-bg text-xs font-semibold">Yes, Make Public</button>
            </div>
          </div>
        `;
      }
      return;
    }

    finalizeDraftAlbum(false);
  }

  function finalizeDraftAlbum(makePublic) {
    if (!draftAlbumState) return;
    const d = draftAlbumState;
    const picked = d.candidates.filter(t => d.selectedIds.has(t.id));

    // Also pull matching tracks from current Svara library automatically using smart keyword!
    let autoMatched = [];
    if (d.query && typeof root.collectAlbumSourceTracks === 'function') {
      try {
        const pool = root.collectAlbumSourceTracks('all').tracks || [];
        const qTokens = String(d.query).toLowerCase().split(/\s+/).filter(w => w.length >= 2);
        if (qTokens.length) {
          autoMatched = pool.filter(t => {
            const hay = `${t.title || ''} ${t.artist || ''} ${t.album || ''} ${t.language || ''} ${t.genre || ''} ${t.year || ''}`.toLowerCase();
            return qTokens.every(tok => hay.includes(tok));
          }).slice(0, 20);
        }
      } catch (_) {}
    }

    const mergedTracks = [];
    const seen = new Set();
    for (const t of [...picked, ...autoMatched]) {
      if (t && t.id && !seen.has(t.id)) {
        seen.add(t.id);
        mergedTracks.push(t);
      }
    }

    const res = createCommunityAlbum({
      name: d.name,
      description: d.description,
      query: d.query,
      tracks: mergedTracks,
      isPublic: Boolean(makePublic),
      publicConsentGranted: Boolean(makePublic),
      creatorName: d.creatorName
    });

    if (!res.ok) {
      if (typeof root.showToast === 'function') root.showToast(res.error);
      return;
    }

    draftAlbumState = null;
    if (typeof root.closePlaylistModal === 'function') root.closePlaylistModal();

    const albKey = `community:${res.album.id}`;
    if (root.state) {
      root.state.albumsTab = makePublic ? 'community' : 'more';
      root.state.activeAlbumKey = albKey;
      root.state.view = 'albums';
    }
    if (typeof root.updateNavActive === 'function') root.updateNavActive();
    if (typeof root.renderCurrentView === 'function') root.renderCurrentView();
    if (typeof root.showToast === 'function') {
      root.showToast(makePublic ? `"${res.album.name}" published publicly!` : `"${res.album.name}" saved privately`);
    }

    // Fetch live songs to enrich the album if sparse
    if (mergedTracks.length < 5 && typeof root.fetchMoreForSmartAlbum === 'function') {
      root.fetchMoreForSmartAlbum(albKey);
    }
  }

  function promptMakeAlbumPublic(albumId) {
    const alb = getAlbumById(albumId);
    const doc = root.document;
    const modal = doc && doc.getElementById('playlist-modal');
    const titleEl = doc && doc.getElementById('pl-modal-title');
    const bodyEl = doc && doc.getElementById('pl-modal-body');
    if (!alb || !modal || !titleEl || !bodyEl) return;

    const creatorName = getUsername() || alb.creatorName || 'Listener';
    titleEl.textContent = 'Make Album Public?';
    bodyEl.innerHTML = `
      <div class="space-y-3">
        <p class="text-xs text-sec leading-relaxed">
          Allow everyone to view <strong>${esc(alb.name)}</strong>, see your username (<strong>${esc(creatorName)}</strong>) and creation date (<strong>${esc(formatAlbumDate(alb.createdAt))}</strong>), and rate it with stars?
        </p>
        <div class="flex justify-end gap-2">
          <button type="button" onclick="closePlaylistModal()" class="px-4 py-2 rounded-xl subtle-bg text-xs font-medium text-sec">Cancel</button>
          <button type="button" onclick="window.SvaraCommunity.confirmToggleVisibility('${esc(alb.id)}', true)" class="px-4 py-2 rounded-xl accent-bg text-xs font-semibold">Yes, Make Public</button>
        </div>
      </div>
    `;
    modal.classList.remove('hidden');
  }

  function confirmToggleVisibility(albumId, makePublic) {
    const res = setAlbumVisibility(albumId, makePublic, Boolean(makePublic));
    if (typeof root.closePlaylistModal === 'function') root.closePlaylistModal();
    if (!res.ok) {
      if (typeof root.showToast === 'function') root.showToast(res.error);
      return;
    }
    if (typeof root.showToast === 'function') {
      root.showToast(makePublic ? 'Album is now public' : 'Album is now private');
    }
    if (typeof root.renderCurrentView === 'function') root.renderCurrentView();
  }

  function confirmDeleteAlbum(albumId) {
    const res = deleteCommunityAlbum(albumId);
    if (!res.ok) {
      if (typeof root.showToast === 'function') root.showToast(res.error);
      return;
    }
    if (root.state) root.state.activeAlbumKey = null;
    if (typeof root.renderCurrentView === 'function') root.renderCurrentView();
    if (typeof root.showToast === 'function') root.showToast('Album deleted');
  }

  const SvaraCommunity = {
    PROFILE_KEY,
    ALBUMS_KEY,
    getProfile,
    getUsername,
    setUsername,
    sanitizeUsername,
    formatAlbumDate,
    computeRatingStats,
    formatRatingSummary,
    formatPeopleRated,
    loadLocalAlbums,
    saveLocalAlbums,
    getAlbumById,
    getMyRating,
    getPublicAlbums,
    getMyAlbums,
    createCommunityAlbum,
    setAlbumVisibility,
    deleteCommunityAlbum,
    appendTracksToAlbum,
    rateAlbum,
    syncPublicAlbums,
    getSyncStatus: () => remoteSyncState,
    getSort: () => communitySort,
    setCommunitySort,
    renderUsernameSettingsCardHtml,
    saveUsernameFromSettings,
    renderStarRatingWidgetHtml,
    handleRateClick,
    openCreateAlbumModal,
    toggleDraftTrack,
    submitDraftAlbum,
    finalizeDraftAlbum,
    promptMakeAlbumPublic,
    confirmToggleVisibility,
    confirmDeleteAlbum
  };

  root.SvaraCommunity = SvaraCommunity;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { SvaraCommunity };
  }
})(typeof window !== 'undefined' ? window : globalThis);
