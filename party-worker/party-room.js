const DEFAULT_MAX_PARTICIPANTS = 15;
const HARD_MAX_PARTICIPANTS = 15;
const MIN_HOST_PARTICIPANTS = 10;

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

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type'
    }
  });
}

class PartyRoom {
  constructor(state, env) {
    this.state = state;
    this.env = env || {};
    this.sessions = new Map();
    this.roomConfig = null;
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
      if (!isOpen) continue;
      if (excludeClientId && meta && meta.clientId === excludeClientId) continue;
      count += 1;
    }
    return count;
  }

  isReconnectingHost(clientId, hostSecret) {
    if (!this.roomConfig) return false;
    if (hostSecret && this.roomConfig.hostSecret && hostSecret === this.roomConfig.hostSecret) {
      return true;
    }
    if (clientId && this.roomConfig.hostClientId && clientId === this.roomConfig.hostClientId) {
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
        }
      } catch (_) {}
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
    if (request.method === 'OPTIONS') {
      return jsonResponse({ ok: true }, 204);
    }
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === 'POST' && path.endsWith('/create')) {
      let body = {};
      try { body = await request.json(); } catch (_) {}
      const maxParticipants = resolveRoomMaxParticipants(this.env, body.maxParticipants);
      const hostSecret = String(body.hostSecret || cryptoRandomId()).slice(0, 64);
      const hostClientId = String(body.clientId || '').slice(0, 64);
      this.roomConfig = {
        code: sanitizeRoomCode(body.code || ''),
        hostSecret,
        hostClientId,
        maxParticipants,
        createdAt: Date.now(),
        playback: body.playback || null
      };
      return jsonResponse({
        ok: true,
        code: this.roomConfig.code,
        hostSecret,
        maxParticipants,
        count: this.getActiveCount()
      });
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
      });
    }

    const clientId = String(url.searchParams.get('clientId') || '').slice(0, 64);
    const hostSecret = String(url.searchParams.get('hostSecret') || '').slice(0, 64);

    if (request.headers.get('Upgrade') === 'websocket') {
      const gate = this.canAcceptParticipant({ clientId, hostSecret });
      if (!gate.allowed) {
        return jsonResponse({ error: gate.error, count: gate.count, maxParticipants: gate.max }, 429);
      }
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      server.accept();
      this.attachSocket(server, {
        clientId: clientId || cryptoRandomId(),
        isHost: this.isReconnectingHost(clientId, hostSecret)
      });
      return new Response(null, { status: 101, webSocket: client });
    }

    return jsonResponse({ error: 'Not found' }, 404);
  }

  attachSocket(ws, meta = {}) {
    const clientId = String(meta.clientId || cryptoRandomId()).slice(0, 64);
    const isHost = Boolean(meta.isHost);

    // Replace stale socket for same clientId so reconnects don't double-count
    for (const [oldWs, oldMeta] of this.sessions.entries()) {
      if (oldMeta && oldMeta.clientId === clientId && oldWs !== ws) {
        this.sessions.delete(oldWs);
        try { oldWs.close(4000, 'Replaced by reconnect'); } catch (_) {}
      }
    }

    this.sessions.set(ws, { clientId, isHost });

    const onMessage = (rawData) => {
      let msg = null;
      try {
        msg = typeof rawData === 'string' ? JSON.parse(rawData) : JSON.parse(String(rawData.data || ''));
      } catch (_) {
        return;
      }
      if (!msg || typeof msg !== 'object') return;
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
        if (!entry || !entry.isHost) return;
        if (this.roomConfig) this.roomConfig.playback = msg.playback || null;
        this.broadcast({ type: 'SYNC_PLAYBACK', playback: msg.playback || null }, ws);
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
        playback: this.roomConfig ? this.roomConfig.playback : null
      }));
    } catch (_) {}
    this.broadcastParticipantCount();
  }
}

function cryptoRandomId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

const worker = {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return jsonResponse({ ok: true }, 204);
    const url = new URL(request.url);
    const match = url.pathname.match(/^\/party\/([A-Za-z0-9]{4,8})\/(create|info|ws)$/);
    if (!match) return jsonResponse({ error: 'Not found' }, 404);
    const code = sanitizeRoomCode(match[1]);
    const id = env.PARTY_ROOMS.idFromName(code);
    const stub = env.PARTY_ROOMS.get(id);
    return stub.fetch(request);
  }
};

export {
  DEFAULT_MAX_PARTICIPANTS,
  HARD_MAX_PARTICIPANTS,
  MIN_HOST_PARTICIPANTS,
  clampEnvMaxParticipants,
  resolveRoomMaxParticipants,
  roomFullMessage,
  PartyRoom
};
export default worker;
