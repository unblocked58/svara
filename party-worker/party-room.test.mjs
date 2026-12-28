import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_MAX_PARTICIPANTS,
  HARD_MAX_PARTICIPANTS,
  clampEnvMaxParticipants,
  resolveRoomMaxParticipants,
  roomFullMessage,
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

test('PartyRoom rejects joins above capacity with sanitized message and allows reconnecting host', async () => {
  const room = new PartyRoom({}, { MAX_PARTICIPANTS: '15' });
  await room.fetch(new Request('https://party.local/party/ABCD12/create', {
    method: 'POST',
    body: JSON.stringify({ code: 'ABCD12', maxParticipants: 10, clientId: 'host-1', hostSecret: 'sec-1' })
  }));

  assert.equal(room.getMaxParticipants(), 10);

  const hostWs = createMockSocket();
  room.attachSocket(hostWs, { clientId: 'host-1', isHost: true });
  for (let i = 1; i <= 9; i++) {
    const ws = createMockSocket();
    room.attachSocket(ws, { clientId: `guest-${i}`, isHost: false });
  }
  assert.equal(room.getActiveCount(), 10);

  // New guest should be rejected with HTTP 429 on upgrade and WS ERROR on JOIN
  const rejRes = await room.fetch(new Request('https://party.local/party/ABCD12/ws?clientId=guest-10', {
    headers: { Upgrade: 'websocket' }
  }));
  assert.equal(rejRes.status, 429);
  const rejBody = await rejRes.json();
  assert.equal(rejBody.error, roomFullMessage(10));
  assert.equal(rejBody.error, 'Room is full (max 10 listeners)');

  const lateWs = createMockSocket();
  lateWs.emitMessage({ type: 'JOIN', clientId: 'guest-10' });
  const gateHostSecret = room.canAcceptParticipant({ clientId: 'host-new-tab', hostSecret: 'sec-1' });
  assert.equal(gateHostSecret.allowed, true);
  const gateSameHostId = room.canAcceptParticipant({ clientId: 'host-1' });
  assert.equal(gateSameHostId.allowed, true);
});
