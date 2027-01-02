import test from 'node:test';
import assert from 'node:assert/strict';
import worker, {
  DEFAULT_MAX_PARTICIPANTS,
  HARD_MAX_PARTICIPANTS,
  WS_MAX_MESSAGE_BYTES,
  resetHttpRateLimits,
  clampEnvMaxParticipants,
  resolveRoomMaxParticipants,
  roomFullMessage,
  isOriginAllowed,
  timingSafeEqual,
  generateRoomCode,
  PartyRoom
} from './party-room.js';

function createMockSocket() {
  const sent = [];
  const listeners = new Map();
  return {
    readyState: 1,
    sent,
    closed: null,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    send(data) {
      sent.push(JSON.parse(data));
    },
    close(code, reason) {
      this.readyState = 3;
      this.closed = { code, reason };
      for (const fn of listeners.get('close') || []) fn();
    },
    emitMessage(obj) {
      for (const fn of listeners.get('message') || []) {
        fn({ data: JSON.stringify(obj) });
      }
    }
  };
}

test('PartyRoom capacity defaults to 15 and clamps env override strictly to 1..15', () => {
  assert.equal(DEFAULT_MAX_PARTICIPANTS, 15);
  assert.equal(HARD_MAX_PARTICIPANTS, 15);
  assert.equal(clampEnvMaxParticipants({}), 15);
  assert.equal(clampEnvMaxParticipants({ MAX_PARTICIPANTS: '50' }), 15);
  assert.equal(clampEnvMaxParticipants({ MAX_PARTICIPANTS: '12' }), 12);
  assert.equal(clampEnvMaxParticipants({ MAX_PARTICIPANTS: '0' }), 1);

  assert.equal(resolveRoomMaxParticipants({}, undefined), 15);
  assert.equal(resolveRoomMaxParticipants({}, 10), 10);
  assert.equal(resolveRoomMaxParticipants({}, 12), 12);
  assert.equal(resolveRoomMaxParticipants({}, 25), 15);
  assert.equal(resolveRoomMaxParticipants({}, 5), 10);
});

test('Origin allowlist, timingSafeEqual, and crypto room code generation', async () => {
  assert.equal(isOriginAllowed('https://unblocked58.github.io'), true);
  assert.equal(isOriginAllowed('https://localhost'), true);
  assert.equal(isOriginAllowed('capacitor://localhost'), true);
  assert.equal(isOriginAllowed('https://unblocked58.github.io.evil.com'), false);
  assert.equal(isOriginAllowed('https://evil.example'), false);

  assert.equal(timingSafeEqual('abc123', 'abc123'), true);
  assert.equal(timingSafeEqual('abc123', 'abc124'), false);
  assert.equal(timingSafeEqual('abc123', 'abc1234'), false);
  assert.equal(timingSafeEqual('', ''), false);

  const code = generateRoomCode(6);
  assert.match(code, /^[A-Z0-9]{6}$/);

  const healthRes = await worker.fetch(new Request('https://party.local/api/party/health'), {});
  assert.equal(healthRes.status, 200);
  assert.deepEqual(await healthRes.json(), { ok: true });

  const optRes = await worker.fetch(new Request('https://party.local/api/party/create', {
    method: 'OPTIONS',
    headers: { Origin: 'https://unblocked58.github.io', 'Access-Control-Request-Method': 'POST' }
  }), {});
  assert.equal(optRes.status, 204);
  assert.equal(optRes.headers.get('Access-Control-Allow-Origin'), 'https://unblocked58.github.io');

  const evilRes = await worker.fetch(new Request('https://party.local/api/party/health', {
    headers: { Origin: 'https://unblocked58.github.io.evil.com' }
  }), {});
  assert.equal(evilRes.status, 403);
});

test('PartyRoom rejects joins above capacity with sanitized message and allows reconnecting host', async () => {
  const room = new PartyRoom({}, { MAX_PARTICIPANTS: '15' });
  const createRes = await room.fetch(new Request('https://party.local/api/party/ABCD12/create', {
    method: 'POST',
    body: JSON.stringify({ code: 'ABCD12', maxParticipants: 10, clientId: 'host-1' })
  }));
  assert.equal(createRes.status, 201);
  const created = await createRes.json();
  assert.equal(created.maxParticipants, 10);
  assert.ok(created.hostSecret && created.hostSecret.length >= 16);

  const hostWs = createMockSocket();
  room.attachSocket(hostWs, { clientId: 'host-1', isHost: true });
  for (let i = 1; i <= 9; i++) {
    const ws = createMockSocket();
    room.attachSocket(ws, { clientId: `guest-${i}`, isHost: false });
  }
  assert.equal(room.getActiveCount(), 10);

  const rejRes = await room.fetch(new Request('https://party.local/api/party/ABCD12/ws?clientId=guest-10', {
    headers: { Upgrade: 'websocket' }
  }));
  assert.equal(rejRes.status, 429);
  const rejBody = await rejRes.json();
  assert.equal(rejBody.error, roomFullMessage(10));
  assert.equal(rejBody.error, 'Room is full (max 10 listeners)');

  const gateHostSecret = room.canAcceptParticipant({ clientId: 'host-new-tab', hostSecret: created.hostSecret });
  assert.equal(gateHostSecret.allowed, true);
  const gateSameHostId = room.canAcceptParticipant({ clientId: 'host-1' });
  assert.equal(gateSameHostId.allowed, true);

  // Guest control toggle & PING/PONG
  hostWs.emitMessage({ type: 'PING', t: 12345 });
  const pong = hostWs.sent.find((m) => m.type === 'PONG');
  assert.equal(pong.t, 12345);
  assert.equal(typeof pong.serverNow, 'number');

  hostWs.emitMessage({ type: 'SET_GUEST_CONTROL', allowGuestControl: true });
  assert.equal(room.roomConfig.allowGuestControl, true);
});

test('HTTP per-IP sliding-window rate limits return 429 with Retry-After on create and health bursts', async () => {
  resetHttpRateLimits();
  const mockEnv = {
    PARTY_ROOMS: {
      idFromName(code) { return code; },
      get() {
        return {
          async fetch(req) {
            return new Response(JSON.stringify({ ok: true, code: 'ABC123' }), {
              status: 201,
              headers: { 'Content-Type': 'application/json' }
            });
          }
        };
      }
    }
  };

  for (let i = 0; i < 5; i++) {
    const res = await worker.fetch(new Request('https://party.local/api/party/create', {
      method: 'POST',
      headers: { 'CF-Connecting-IP': '1.2.3.4', Origin: 'https://unblocked58.github.io' },
      body: JSON.stringify({ maxParticipants: 10 })
    }), mockEnv);
    assert.equal(res.status, 201);
  }
  const blockedCreate = await worker.fetch(new Request('https://party.local/api/party/create', {
    method: 'POST',
    headers: { 'CF-Connecting-IP': '1.2.3.4', Origin: 'https://unblocked58.github.io' },
    body: JSON.stringify({ maxParticipants: 10 })
  }), mockEnv);
  assert.equal(blockedCreate.status, 429);
  assert.ok(Number(blockedCreate.headers.get('Retry-After')) >= 1);
  assert.deepEqual(await blockedCreate.json(), { error: 'Rate limit exceeded' });

  // Different IP is unaffected
  const otherIpRes = await worker.fetch(new Request('https://party.local/api/party/create', {
    method: 'POST',
    headers: { 'CF-Connecting-IP': '5.6.7.8', Origin: 'https://unblocked58.github.io' },
    body: JSON.stringify({ maxParticipants: 10 })
  }), mockEnv);
  assert.equal(otherIpRes.status, 201);

  // Health endpoint allows 30/min per IP then returns 429
  for (let i = 0; i < 30; i++) {
    const hRes = await worker.fetch(new Request('https://party.local/api/party/health', {
      headers: { 'CF-Connecting-IP': '9.9.9.9' }
    }), mockEnv);
    assert.equal(hRes.status, 200);
  }
  const blockedHealth = await worker.fetch(new Request('https://party.local/api/party/health', {
    headers: { 'CF-Connecting-IP': '9.9.9.9' }
  }), mockEnv);
  assert.equal(blockedHealth.status, 429);
  assert.ok(Number(blockedHealth.headers.get('Retry-After')) >= 1);
  assert.deepEqual(await blockedHealth.json(), { error: 'Rate limit exceeded' });
});

test('PartyRoom throttles per-socket WS bursts and drops oversized frames without closing sockets', async () => {
  const room = new PartyRoom({}, { MAX_PARTICIPANTS: '15' });
  await room.fetch(new Request('https://party.local/api/party/TEST99/create', {
    method: 'POST',
    body: JSON.stringify({ code: 'TEST99', maxParticipants: 10, clientId: 'host-ws' })
  }));

  const hostWs = createMockSocket();
  const guestWs = createMockSocket();
  room.attachSocket(hostWs, { clientId: 'host-ws', isHost: true });
  room.attachSocket(guestWs, { clientId: 'guest-ws', isHost: false });

  // Oversized message (> 4 KB) is dropped cleanly, socket stays open
  guestWs.emitMessage({ type: 'REACTION', emoji: 'x'.repeat(WS_MAX_MESSAGE_BYTES + 100) });
  assert.equal(guestWs.closed, null);
  assert.ok(guestWs.sent.some((m) => m.type === 'ERROR' && m.code === 'PAYLOAD_TOO_LARGE'));

  // Reactions: max 5 per 2s
  for (let i = 0; i < 7; i++) {
    guestWs.emitMessage({ type: 'REACTION', emoji: '🔥' });
  }
  assert.equal(guestWs.closed, null);
  const deliveredReactions = hostWs.sent.filter((m) => m.type === 'REACTION');
  assert.equal(deliveredReactions.length, 5);
  assert.ok(guestWs.sent.some((m) => m.type === 'ERROR' && m.code === 'RATE_LIMITED' && m.bucket === 'reaction'));

  // Playback/queue controls: max 10 per 5s
  for (let i = 0; i < 12; i++) {
    hostWs.emitMessage({ type: 'SYNC_PLAYBACK', playback: { trackId: `t-${i}`, title: 'Song', isPlaying: true } });
  }
  assert.equal(hostWs.closed, null);
  const deliveredSyncs = guestWs.sent.filter((m) => m.type === 'SYNC_PLAYBACK');
  assert.equal(deliveredSyncs.length, 10);
  assert.ok(hostWs.sent.some((m) => m.type === 'ERROR' && m.code === 'RATE_LIMITED' && m.bucket === 'control'));

  // TIME_SYNC: max 4 per 10s
  for (let i = 0; i < 6; i++) {
    guestWs.emitMessage({ type: 'TIME_SYNC', t: i });
  }
  assert.equal(guestWs.closed, null);
  const timeSyncReplies = guestWs.sent.filter((m) => m.type === 'TIME_SYNC');
  assert.equal(timeSyncReplies.length, 4);
  assert.ok(guestWs.sent.some((m) => m.type === 'ERROR' && m.code === 'RATE_LIMITED' && m.bucket === 'timeSync'));
});
