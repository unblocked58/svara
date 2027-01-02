const DEFAULT_MAX_PARTICIPANTS = 15;
const HARD_MAX_PARTICIPANTS = 15;
const MIN_HOST_PARTICIPANTS = 10;

const ALLOWED_ORIGINS = new Set([
  'https://unblocked58.github.io',
  'https://localhost',
  'capacitor://localhost',
  'http://localhost',
  'http://127.0.0.1',
  'http://localhost:3000',
  'http://localhost:5173',
  'http://localhost:8080',
  'http://127.0.0.1:8080'
]);

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const WS_MAX_MESSAGE_BYTES = 4096;
const HTTP_RATE_LIMITS = {
  create: { max: 5, windowMs: 60 * 1000 },
  health: { max: 30, windowMs: 60 * 1000 },
  info: { max: 30, windowMs: 60 * 1000 }
};
const WS_RATE_LIMITS = {
  reaction: { max: 5, windowMs: 2 * 1000 },
  control: { max: 10, windowMs: 5 * 1000 },
  timeSync: { max: 4, windowMs: 10 * 1000 }
};
const httpRateBuckets = new Map();
const textEncoder = new TextEncoder();

function checkSlidingWindow(buckets, key, max, windowMs, now = Date.now()) {
  const safeKey = String(key || 'unknown');
  if (buckets.size > 1000) {
    for (const [k, arr] of buckets) {
      const fresh = arr.filter((ts) => now - ts < windowMs);
      if (fresh.length === 0) buckets.delete(k);
      else buckets.set(k, fresh);
    }
  }
  const prev = buckets.get(safeKey) || [];
  const active = prev.filter((ts) => now - ts < windowMs);
  if (active.length >= max) {
    buckets.set(safeKey, active);
    const oldest = active[0];
    const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
    return { allowed: false, retryAfterSec };
  }
  active.push(now);
  buckets.set(safeKey, active);
  return { allowed: true, retryAfterSec: 0 };
}

function getClientIp(request) {
  return (
    request.headers.get('CF-Connecting-IP') ||
    (request.headers.get('X-Forwarded-For') || '').split(',')[0].trim() ||
    'unknown'
  );
}

function resetHttpRateLimits() {
  httpRateBuckets.clear();
}

function getWsMessageBucket(type) {
  if (type === 'REACTION' || type === 'EMOJI') return 'reaction';
  if (type === 'TIME_SYNC' || type === 'PING') return 'timeSync';
  if (
    type === 'SYNC_PLAYBACK' ||
    type === 'SET_GUEST_CONTROL' ||
    type === 'QUEUE_ADD' ||
    type === 'QUEUE_REMOVE' ||
    type === 'QUEUE_REORDER' ||
    type === 'QUEUE_EDIT' ||
    type === 'PLAYBACK_CONTROL'
  ) {
    return 'control';
  }
  return null;
}

function clampEnvMaxParticipants(env) {
  const raw = env && env.MAX_PARTICIPANTS !== undefined ? Number(env.MAX_PARTICIPANTS) : DEFAULT_MAX_PARTICIPANTS;
  if (!Number.isFinite(raw)) return DEFAULT_MAX_PARTICIPANTS;
  return Math.max(1, Math.min(HARD_MAX_PARTICIPANTS, Math.floor(raw)));
}

function resolveRoomMaxParticipants(env, requestedMax) {
  const envCap = clampEnvMaxParticipants(env);
  if (requestedMax === undefined || requestedMax === null || requestedMax === '') {
    return envCap;
  }
  const n = Number(requestedMax);
  if (!Number.isFinite(n)) return envCap;
  const minAllowed = Math.min(MIN_HOST_PARTICIPANTS, envCap);
  return Math.max(minAllowed, Math.min(envCap, Math.floor(n)));
}

function roomFullMessage(maxParticipants) {
  return `Room is full (max ${maxParticipants} listeners)`;
}

function sanitizeRoomCode(raw) {
  return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

function generateRoomCode(length = 6) {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return out;
}

function generateSecret(byteLen = 24) {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length || ab.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) {
    diff |= ab[i] ^ bb[i];
  }
  return diff === 0;
}

function isOriginAllowed(origin) {
  if (!origin) return true;
  return ALLOWED_ORIGINS.has(origin);
}

function corsHeaders(origin) {
  const headers = {
    'Content-Type': 'application/json',
    'Vary': 'Origin',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
  };
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

function emptyResponse(status = 204, origin = '') {
  return new Response(null, {
    status,
    headers: corsHeaders(origin)
  });
}

function jsonResponse(data, status = 200, origin = '', extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: Object.assign(corsHeaders(origin), extraHeaders)
  });
}

function rateLimitResponse(retryAfterSec, origin = '') {
  return jsonResponse(
    { error: 'Rate limit exceeded' },
    429,
    origin,
    { 'Retry-After': String(Math.max(1, Number(retryAfterSec) || 1)) }
  );
}

class PartyRoom {
  constructor(state, env) {
    this.state = state;
    this.env = env || {};
    this.sessions = new Map();
    this.roomConfig = null;
    this._configLoaded = false;
  }

  async ensureRoomConfig() {
    if (this._configLoaded || this.roomConfig) return this.roomConfig;
    this._configLoaded = true;
    if (this.state && this.state.storage && typeof this.state.storage.get === 'function') {
      try {
        const saved = await this.state.storage.get('roomConfig');
        if (saved && typeof saved === 'object') this.roomConfig = saved;
      } catch (_) {}
    }
    return this.roomConfig;
  }

  async saveRoomConfig() {
    if (this.state && this.state.storage && typeof this.state.storage.put === 'function' && this.roomConfig) {
      try {
        await this.state.storage.put('roomConfig', this.roomConfig);
      } catch (_) {}
    }
  }

  getMaxParticipants() {
    if (this.roomConfig && Number.isFinite(this.roomConfig.maxParticipants)) {
      return resolveRoomMaxParticipants(this.env, this.roomConfig.maxParticipants);
    }
    return clampEnvMaxParticipants(this.env);
  }

  getActiveCount(opts = {}) {
    const excludeClientId = opts.excludeClientId ? String(opts.excludeClientId) : '';
    let count = 0;
    for (const [ws, meta] of this.sessions.entries()) {
      const isOpen = ws && (ws.readyState === undefined || ws.readyState === 1);
      if (!isOpen) {
        this.sessions.delete(ws);
        continue;
      }
      if (excludeClientId && meta && meta.clientId === excludeClientId) continue;
      count += 1;
    }
    return count;
  }

  isReconnectingHost(clientId, hostSecret) {
    if (!this.roomConfig) return false;
    if (hostSecret && this.roomConfig.hostSecret && timingSafeEqual(hostSecret, this.roomConfig.hostSecret)) {
      return true;
    }
    if (clientId && this.roomConfig.hostClientId && timingSafeEqual(clientId, this.roomConfig.hostClientId)) {
      return true;
    }
    return false;
  }

  isReconnectingClient(clientId) {
    if (!clientId) return false;
    for (const [, meta] of this.sessions.entries()) {
      if (meta && meta.clientId === clientId) return true;
    }
    return false;
  }

  canAcceptParticipant({ clientId = '', hostSecret = '' } = {}) {
    const max = this.getMaxParticipants();
    if (this.isReconnectingHost(clientId, hostSecret) || this.isReconnectingClient(clientId)) {
      return { allowed: true, count: this.getActiveCount(), max };
    }
    const count = this.getActiveCount();
    if (count >= max) {
      return { allowed: false, count, max, error: roomFullMessage(max) };
    }
    return { allowed: true, count, max };
  }

  broadcast(payload, exceptWs = null) {
    const raw = typeof payload === 'string' ? payload : JSON.stringify(payload);
    for (const [ws] of this.sessions.entries()) {
      if (ws === exceptWs) continue;
      try {
        if (ws.readyState === undefined || ws.readyState === 1) {
          ws.send(raw);
        } else {
          this.sessions.delete(ws);
        }
      } catch (_) {
        this.sessions.delete(ws);
      }
    }
  }

  broadcastParticipantCount() {
    this.broadcast({
      type: 'PARTICIPANTS',
      count: this.getActiveCount(),
      maxParticipants: this.getMaxParticipants()
    });
  }

  async fetch(request) {
    await this.ensureRoomConfig();
    const origin = request.headers.get('Origin') || '';
    if (!isOriginAllowed(origin)) {
      return jsonResponse({ error: 'Origin not allowed' }, 403, origin);
    }
    if (request.method === 'OPTIONS') {
      return emptyResponse(204, origin);
    }
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === 'POST' && path.endsWith('/create')) {
      let body = {};
      try { body = await request.json(); } catch (_) {}
      const maxParticipants = resolveRoomMaxParticipants(this.env, body.maxParticipants);
      const hostSecret = generateSecret(24);
      const hostClientId = String(body.clientId || generateSecret(8)).slice(0, 64);
      const code = sanitizeRoomCode(body.code || '') || generateRoomCode(6);
      this.roomConfig = {
        code,
        hostSecret,
        hostClientId,
        maxParticipants,
        allowGuestControl: body.allowGuestControl !== undefined ? Boolean(body.allowGuestControl) : true,
        createdAt: Date.now(),
        playback: body.playback || null
      };
      await this.saveRoomConfig();
      return jsonResponse({
        ok: true,
        code: this.roomConfig.code,
        hostSecret,
        maxParticipants,
        count: this.getActiveCount()
      }, 201, origin);
    }

    if (request.method === 'GET' && path.endsWith('/info')) {
      const max = this.getMaxParticipants();
      const count = this.getActiveCount();
      return jsonResponse({
        ok: true,
        exists: Boolean(this.roomConfig),
        count,
        maxParticipants: max,
        full: count >= max
      }, 200, origin);
    }

    const clientId = String(url.searchParams.get('clientId') || '').slice(0, 64);
    const hostSecret = String(url.searchParams.get('hostSecret') || '').slice(0, 64);

    if (request.headers.get('Upgrade') === 'websocket') {
      if (!this.roomConfig) {
        return jsonResponse({ error: 'Room not found' }, 404, origin);
      }
      const gate = this.canAcceptParticipant({ clientId, hostSecret });
      if (!gate.allowed) {
        return jsonResponse({ error: gate.error, count: gate.count, maxParticipants: gate.max }, 429, origin);
      }
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      server.accept();
      this.attachSocket(server, {
        clientId: clientId || generateSecret(8),
        isHost: this.isReconnectingHost(clientId, hostSecret)
      });
      return new Response(null, { status: 101, webSocket: client });
    }

    return jsonResponse({ error: 'Not found' }, 404, origin);
  }

  attachSocket(ws, meta = {}) {
    const clientId = String(meta.clientId || generateSecret(8)).slice(0, 64);
    const isHost = Boolean(meta.isHost);

    for (const [oldWs, oldMeta] of this.sessions.entries()) {
      if (oldMeta && oldMeta.clientId === clientId && oldWs !== ws) {
        this.sessions.delete(oldWs);
        try { oldWs.close(4000, 'Replaced by reconnect'); } catch (_) {}
      }
    }

    this.sessions.set(ws, { clientId, isHost, wsRateBuckets: new Map() });

    const onMessage = (rawData) => {
      const rawText = typeof rawData === 'string'
        ? rawData
        : (rawData && rawData.data !== undefined ? String(rawData.data) : '');
      if (textEncoder.encode(rawText).byteLength > WS_MAX_MESSAGE_BYTES) {
        try {
          ws.send(JSON.stringify({ type: 'ERROR', code: 'PAYLOAD_TOO_LARGE', message: 'Message too large (max 4 KB)' }));
        } catch (_) {}
        return;
      }
      let msg = null;
      try {
        msg = JSON.parse(rawText);
      } catch (_) {
        return;
      }
      if (!msg || typeof msg !== 'object') return;
      const bucketName = getWsMessageBucket(msg.type);
      if (bucketName) {
        const entry = this.sessions.get(ws);
        const cfg = WS_RATE_LIMITS[bucketName];
        if (entry && entry.wsRateBuckets && cfg) {
          const check = checkSlidingWindow(entry.wsRateBuckets, bucketName, cfg.max, cfg.windowMs);
          if (!check.allowed) {
            try {
              ws.send(JSON.stringify({
                type: 'ERROR',
                code: 'RATE_LIMITED',
                bucket: bucketName,
                retryAfter: check.retryAfterSec,
                message: 'Too many requests — slow down slightly'
              }));
            } catch (_) {}
            return;
          }
        }
      }
      if (msg.type === 'PING') {
        try {
          ws.send(JSON.stringify({ type: 'PONG', t: Number(msg.t) || 0, serverNow: Date.now() }));
        } catch (_) {}
        return;
      }
      if (msg.type === 'TIME_SYNC') {
        try {
          ws.send(JSON.stringify({ type: 'TIME_SYNC', t: Number(msg.t) || 0, serverNow: Date.now() }));
        } catch (_) {}
        return;
      }
      if (msg.type === 'REACTION' || msg.type === 'EMOJI') {
        const emoji = String(msg.emoji || msg.reaction || '').slice(0, 16);
        if (!emoji) return;
        this.broadcast({ type: msg.type, emoji, senderId: clientId }, ws);
        return;
      }
      if (msg.type === 'SET_GUEST_CONTROL') {
        const entry = this.sessions.get(ws);
        if (!entry || !entry.isHost || !this.roomConfig) return;
        this.roomConfig.allowGuestControl = Boolean(msg.allowGuestControl);
        this.saveRoomConfig();
        this.broadcast({ type: 'GUEST_CONTROL', allowGuestControl: this.roomConfig.allowGuestControl });
        return;
      }
      if (msg.type === 'JOIN') {
        const joinClientId = String(msg.clientId || clientId).slice(0, 64);
        const joinSecret = String(msg.hostSecret || '').slice(0, 64);
        const gate = this.canAcceptParticipant({ clientId: joinClientId, hostSecret: joinSecret });
        if (!gate.allowed) {
          try {
            ws.send(JSON.stringify({ type: 'ERROR', code: 'ROOM_FULL', message: gate.error }));
            ws.close(4029, gate.error);
          } catch (_) {}
          this.sessions.delete(ws);
          return;
        }
        const entry = this.sessions.get(ws);
        if (entry) {
          entry.clientId = joinClientId;
          entry.isHost = this.isReconnectingHost(joinClientId, joinSecret);
        }
        this.broadcastParticipantCount();
      } else if (msg.type === 'SYNC_PLAYBACK') {
        const entry = this.sessions.get(ws);
        const canControl = Boolean(entry && (entry.isHost || (this.roomConfig && this.roomConfig.allowGuestControl)));
        if (!canControl) return;
        const rawNext = msg.playback && msg.playback.nextTrack && typeof msg.playback.nextTrack === 'object'
          ? {
              trackId: msg.playback.nextTrack.trackId || null,
              previewUrl: String(msg.playback.nextTrack.previewUrl || '').slice(0, 512)
            }
          : null;
        const now = Date.now();
        const safePlayback = msg.playback && typeof msg.playback === 'object'
          ? {
              trackId: msg.playback.trackId || null,
              title: String(msg.playback.title || '').slice(0, 140),
              artist: String(msg.playback.artist || '').slice(0, 140),
              source: String(msg.playback.source || '').slice(0, 32),
              previewUrl: String(msg.playback.previewUrl || '').slice(0, 512),
              videoId: String(msg.playback.videoId || '').slice(0, 32),
              isYouTube: Boolean(msg.playback.isYouTube),
              art: String(msg.playback.art || '').slice(0, 512),
              language: String(msg.playback.language || '').slice(0, 32),
              durationSec: Number(msg.playback.durationSec) || 0,
              positionSec: Number(msg.playback.positionSec) || 0,
              isPlaying: Boolean(msg.playback.isPlaying),
              nextTrack: rawNext,
              senderId: entry.clientId,
              updatedAt: now
            }
          : null;
        if (this.roomConfig) {
          this.roomConfig.playback = safePlayback;
          this.saveRoomConfig();
        }
        this.broadcast({ type: 'SYNC_PLAYBACK', playback: safePlayback, serverNow: now }, ws);
      }
    };

    const onClose = () => {
      this.sessions.delete(ws);
      this.broadcastParticipantCount();
    };

    if (typeof ws.addEventListener === 'function') {
      ws.addEventListener('message', onMessage);
      ws.addEventListener('close', onClose);
      ws.addEventListener('error', onClose);
    }

    try {
      ws.send(JSON.stringify({
        type: 'ROOM_STATE',
        count: this.getActiveCount(),
        maxParticipants: this.getMaxParticipants(),
        allowGuestControl: Boolean(this.roomConfig && this.roomConfig.allowGuestControl),
        serverNow: Date.now(),
        playback: this.roomConfig ? this.roomConfig.playback : null
      }));
    } catch (_) {}
    this.broadcastParticipantCount();
  }
}

const worker = {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    try {
      if (!isOriginAllowed(origin)) {
        return jsonResponse({ error: 'Origin not allowed' }, 403, origin);
      }
      if (request.method === 'OPTIONS') {
        return emptyResponse(204, origin);
      }
      const url = new URL(request.url);
      const ip = getClientIp(request);
      if (request.method === 'GET' && url.pathname === '/api/party/health') {
        const rl = checkSlidingWindow(httpRateBuckets, `health:${ip}`, HTTP_RATE_LIMITS.health.max, HTTP_RATE_LIMITS.health.windowMs);
        if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec, origin);
        return jsonResponse({ ok: true }, 200, origin);
      }
      if (request.method === 'POST' && url.pathname === '/api/party/create') {
        const rl = checkSlidingWindow(httpRateBuckets, `create:${ip}`, HTTP_RATE_LIMITS.create.max, HTTP_RATE_LIMITS.create.windowMs);
        if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec, origin);
        let body = {};
        try { body = await request.json(); } catch (_) {}
        const code = sanitizeRoomCode(body.code || '') || generateRoomCode(6);
        const id = env.PARTY_ROOMS.idFromName(code);
        const stub = env.PARTY_ROOMS.get(id);
        const forwardReq = new Request(new URL(`/api/party/${code}/create`, url.origin), {
          method: 'POST',
          headers: request.headers,
          body: JSON.stringify(Object.assign({}, body, { code }))
        });
        return await stub.fetch(forwardReq);
      }
      const match = url.pathname.match(/^\/(?:api\/)?party\/([A-Za-z0-9]{4,8})\/(create|info|ws)$/);
      if (!match) return jsonResponse({ error: 'Not found' }, 404, origin);
      if (match[2] === 'info') {
        const rl = checkSlidingWindow(httpRateBuckets, `info:${ip}`, HTTP_RATE_LIMITS.info.max, HTTP_RATE_LIMITS.info.windowMs);
        if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec, origin);
      }
      if (match[2] === 'create' && request.method === 'POST') {
        const rl = checkSlidingWindow(httpRateBuckets, `create:${ip}`, HTTP_RATE_LIMITS.create.max, HTTP_RATE_LIMITS.create.windowMs);
        if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec, origin);
      }
      const code = sanitizeRoomCode(match[1]);
      const id = env.PARTY_ROOMS.idFromName(code);
      const stub = env.PARTY_ROOMS.get(id);
      return await stub.fetch(request);
    } catch (err) {
      return jsonResponse({ error: 'Party service unavailable' }, 500, origin);
    }
  }
};

export {
  ALLOWED_ORIGINS,
  DEFAULT_MAX_PARTICIPANTS,
  HARD_MAX_PARTICIPANTS,
  MIN_HOST_PARTICIPANTS,
  WS_MAX_MESSAGE_BYTES,
  HTTP_RATE_LIMITS,
  WS_RATE_LIMITS,
  checkSlidingWindow,
  resetHttpRateLimits,
  clampEnvMaxParticipants,
  resolveRoomMaxParticipants,
  roomFullMessage,
  isOriginAllowed,
  timingSafeEqual,
  generateRoomCode,
  PartyRoom
};
export default worker;
