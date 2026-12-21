import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ClientState, GuessInput, SessionInfo } from '../shared/types';
import { jpegWithExif } from './fixtures';

process.env.MERIDIAN_NO_LISTEN = '1';
const { startServer } = await import('../server/index');

type Running = Awaited<ReturnType<typeof startServer>>;

async function request(port: number, path: string, init: RequestInit = {}) {
  const response = await fetch(`http://127.0.0.1:${port}${path}`, init);
  const text = await response.text();
  const data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  return { status: response.status, data };
}

async function post(port: number, path: string, body: unknown, token?: string) {
  return request(port, path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
}

const rome = { lat: 41.8902, lng: 12.4922, year: 2016, month: 7, day: 4, hour: 18, minute: 42, placeName: 'Colosseum, Rome' };

function connect(port: number, session: SessionInfo) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const states: ClientState[] = [];
  const errors: string[] = [];
  const reactions: { emoji: string; playerId: string }[] = [];
  const pongs: number[] = [];
  const ready = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('websocket timed out')), 4000);
    ws.addEventListener('open', () => {
      ws.send(JSON.stringify({ type: 'hello', code: session.code, token: session.token }));
    });
    ws.addEventListener('error', () => {
      clearTimeout(timer);
      reject(new Error('websocket failed'));
    });
    ws.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data)) as {
        type?: string;
        state?: ClientState;
        message?: string;
        serverNow?: number;
        reaction?: { emoji: string; playerId: string };
      };
      if (message.type === 'state' && message.state) {
        states.push(message.state);
        clearTimeout(timer);
        resolve();
      } else if (message.type === 'error' && message.message) {
        errors.push(message.message);
      } else if (message.type === 'reaction' && message.reaction) {
        reactions.push(message.reaction);
      } else if (message.type === 'pong' && typeof message.serverNow === 'number') {
        pongs.push(message.serverNow);
      }
    });
  });
  return {
    ws,
    states,
    errors,
    reactions,
    pongs,
    ready,
    send(message: Record<string, unknown> | string) {
      ws.send(typeof message === 'string' ? message : JSON.stringify(message));
    },
    async until(pred: (state: ClientState, errors: string[]) => boolean, timeout = 4000) {
      const start = Date.now();
      while (Date.now() - start < timeout) {
        const latest = states.at(-1);
        if (latest && pred(latest, errors)) return latest;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      throw new Error(`timed out: ${errors.join(' | ')} phase=${states.at(-1)?.phase ?? 'none'}`);
    },
  };
}

async function uploadBytes(port: number, session: SessionInfo, bytes: Buffer, meta: typeof rome, confirm = false) {
  return post(port, `/api/rooms/${session.code}/photos`, { imageBase64: bytes.toString('base64'), meta, confirmNullIsland: confirm }, session.token);
}

test('reconnect restores a mid-round draft and keeps the score', async () => {
  const server: Running = await startServer(0);
  const sockets: WebSocket[] = [];
  try {
    const ava = (await post(server.port, '/api/rooms', { name: 'Ava' })).data as unknown as SessionInfo;
    const ben = (await post(server.port, '/api/rooms/join', { code: ava.code, name: 'Ben' })).data as unknown as SessionInfo;
    const photo = await jpegWithExif(rome.lat, rome.lng, 3);
    assert.equal((await uploadBytes(server.port, ava, photo, rome)).status, 200);
    let avaSock = connect(server.port, ava);
    const benSock = connect(server.port, ben);
    sockets.push(avaSock.ws, benSock.ws);
    await Promise.all([avaSock.ready, benSock.ready]);
    avaSock.send({ type: 'settings', settings: { rounds: 5, timerSec: 0, guessOwner: false } });
    await benSock.until((state) => state.settings.timerSec === 0 && state.playablePhotos === 1);
    avaSock.send({ type: 'start' });
    await benSock.until((state) => state.phase === 'round' && Boolean(state.round?.youShouldGuess));
    benSock.send({
      type: 'draft',
      guess: { lat: rome.lat, lng: rome.lng, year: null, month: null, day: null, hour: null, minute: null, ownerId: null },
    });
    await benSock.until((state) => state.round?.yourDraft?.lat === rome.lat);
    avaSock.ws.close();
    await benSock.until((state) => state.players.some((player) => player.id === ava.playerId && !player.connected));
    assert.equal(benSock.states.at(-1)?.canControl, true);
    avaSock = connect(server.port, ava);
    sockets.push(avaSock.ws);
    await avaSock.ready;
    const restored = await avaSock.until((state) => state.phase === 'round');
    assert.equal(restored.canControl, true);
    assert.equal(restored.players.find((player) => player.id === ava.playerId)?.connected, true);
    const benAgain = connect(server.port, ben);
    sockets.push(benAgain.ws);
    await benAgain.ready;
    const draft = await benAgain.until((state) => state.round?.yourDraft?.lng === rome.lng);
    assert.equal(draft.round?.yourDraft?.lat, rome.lat);
    assert.equal(draft.players.find((player) => player.id === ben.playerId)?.score, 0);
    benAgain.send({ type: 'guess', guess: { ...rome, ownerId: null } satisfies GuessInput });
    const reveal = await benAgain.until((state) => state.phase === 'reveal', 3000);
    assert.equal(reveal.players.find((player) => player.id === ben.playerId)?.score, 10000);
    benAgain.ws.close();
    const benBack = connect(server.port, ben);
    sockets.push(benBack.ws);
    await benBack.ready;
    const kept = await benBack.until((state) => state.phase === 'reveal');
    assert.equal(kept.players.find((player) => player.id === ben.playerId)?.score, 10000);
    assert.equal(kept.players.find((player) => player.id === ben.playerId)?.connected, true);
  } finally {
    for (const socket of sockets) socket.close();
    await server.close();
  }
});

test('a lock-in and the timer cannot score the same round twice', async () => {
  const server = await startServer(0);
  const sockets: WebSocket[] = [];
  try {
    const ava = (await post(server.port, '/api/rooms', { name: 'Ava' })).data as unknown as SessionInfo;
    const ben = (await post(server.port, '/api/rooms/join', { code: ava.code, name: 'Ben' })).data as unknown as SessionInfo;
    const photo = await jpegWithExif(rome.lat, rome.lng, 4);
    assert.equal((await uploadBytes(server.port, ava, photo, rome)).status, 200);
    const avaSock = connect(server.port, ava);
    const benSock = connect(server.port, ben);
    sockets.push(avaSock.ws, benSock.ws);
    await Promise.all([avaSock.ready, benSock.ready]);
    avaSock.send({ type: 'settings', settings: { rounds: 5, timerSec: 5, guessOwner: false } });
    await benSock.until((state) => state.settings.timerSec === 5);
    avaSock.send({ type: 'start' });
    avaSock.send({ type: 'start' });
    await avaSock.until((_state, errors) => errors.some((error) => error.includes('already started')));
    await benSock.until((state) => state.phase === 'round');
    benSock.send({
      type: 'draft',
      guess: { lat: rome.lat, lng: rome.lng, year: null, month: null, day: null, hour: null, minute: null, ownerId: null },
    });
    await benSock.until((state) => state.round?.yourDraft?.lat === rome.lat);
    benSock.send({ type: 'guess', guess: { ...rome, ownerId: null } satisfies GuessInput });
    server.game.expireRound(ava.code);
    server.game.expireRound(ava.code);
    const reveal = await benSock.until((state) => state.phase === 'reveal', 3000);
    const scored = reveal.players.find((player) => player.id === ben.playerId)?.score ?? 0;
    assert.equal(reveal.reveal?.guesses.length, 1);
    assert.ok(scored >= 5000);
    await new Promise((resolve) => setTimeout(resolve, 800));
    assert.equal(benSock.states.at(-1)?.players.find((player) => player.id === ben.playerId)?.score, scored);
    benSock.send({ type: 'next' });
    await benSock.until((_state, errors) => errors.some((error) => error.includes('host')));
  } finally {
    for (const socket of sockets) socket.close();
    await server.close();
  }
});

test('duplicate photos are rejected and deleting one recalculates the year range', async () => {
  const server = await startServer(0);
  const sockets: WebSocket[] = [];
  try {
    const ava = (await post(server.port, '/api/rooms', { name: 'Ava' })).data as unknown as SessionInfo;
    const sock = connect(server.port, ava);
    sockets.push(sock.ws);
    await sock.ready;
    const older = await jpegWithExif(41.89, 12.49, 8);
    const newer = await jpegWithExif(48.85, 2.29, 9);
    const first = await uploadBytes(server.port, ava, older, { ...rome, year: 1994 });
    assert.equal(first.status, 200);
    const again = await uploadBytes(server.port, ava, older, { ...rome, year: 1994 });
    assert.equal(again.status, 409);
    assert.match(String(again.data.error), /already in this room/);
    const second = await uploadBytes(server.port, ava, newer, rome);
    assert.equal(second.status, 200);
    const mixed = await sock.until((state) => state.playablePhotos === 2 && state.minYear === 1994);
    assert.equal(mixed.maxYear, new Date().getFullYear());
    const photoId = (first.data.photo as { id: string }).id;
    const removed = await request(server.port, `/api/rooms/${ava.code}/photos/${photoId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${ava.token}` },
    });
    assert.equal(removed.status, 200);
    const after = await sock.until((state) => state.playablePhotos === 1 && state.minYear === 2016);
    assert.equal(after.plannedRounds, 1);
    assert.equal(after.maxYear, new Date().getFullYear());
  } finally {
    for (const socket of sockets) socket.close();
    await server.close();
  }
});

test('bad tokens, bad payloads, wrong phases, and bad pins are rejected', async () => {
  const server = await startServer(0);
  const sockets: WebSocket[] = [];
  try {
    const ava = (await post(server.port, '/api/rooms', { name: 'Ava' })).data as unknown as SessionInfo;
    const missing = await post(server.port, `/api/rooms/${ava.code}/photos`, { imageBase64: 'nope', meta: rome }, '00');
    assert.equal(missing.status, 401);
    const badToken = await uploadBytes(server.port, { ...ava, token: 'ab'.repeat(16) }, await jpegWithExif(3, 4, 21), rome);
    assert.equal(badToken.status, 401);
    const malformed = await fetch(`http://127.0.0.1:${server.port}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{',
    });
    assert.equal(malformed.status, 400);
    const huge = await fetch(`http://127.0.0.1:${server.port}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: `{"name":"${'A'.repeat(70_000)}"}`,
    });
    assert.equal(huge.status, 413);

    const photo = await jpegWithExif(rome.lat, rome.lng, 11);
    const badLat = await uploadBytes(server.port, ava, photo, { ...rome, lat: 120 });
    assert.equal(badLat.status, 400);
    const badLng = await uploadBytes(server.port, ava, await jpegWithExif(1, 2, 12), { ...rome, lng: 200 });
    assert.equal(badLng.status, 400);
    const nan = await uploadBytes(server.port, ava, await jpegWithExif(1, 2, 13), { ...rome, lat: Number.NaN });
    assert.equal(nan.status, 400);
    const ocean = await uploadBytes(server.port, ava, await jpegWithExif(0, 0, 14), { ...rome, lat: 0, lng: 0 });
    assert.equal(ocean.status, 400);
    assert.match(String(ocean.data.error), /0°/);
    const confirmed = await uploadBytes(server.port, ava, await jpegWithExif(0, 0, 15), { ...rome, lat: 0, lng: 0 }, true);
    assert.equal(confirmed.status, 200);

    const sock = connect(server.port, ava);
    sockets.push(sock.ws);
    await sock.ready;
    sock.send('not-json');
    await sock.until((_state, errors) => errors.some((error) => error.includes('not valid')));
    sock.send({ type: 'guess', guess: { ...rome, ownerId: null } });
    await sock.until((_state, errors) => errors.some((error) => error.includes('already over')));
    sock.send({ type: 'next' });
    await sock.until((_state, errors) => errors.some((error) => error.includes('Nothing to advance')));
    sock.send({ type: 'again' });
    await sock.until((_state, errors) => errors.some((error) => error.includes('playing again')));
    sock.send({ type: 'ping' });
    const started = Date.now();
    while (sock.pongs.length === 0 && Date.now() - started < 2000) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.ok(sock.pongs[0] && Math.abs(sock.pongs[0] - Date.now()) < 5000);
    assert.ok(typeof sock.states.at(-1)?.serverNow === 'number');

    const stranger = new WebSocket(`ws://127.0.0.1:${server.port}/ws`);
    sockets.push(stranger);
    const closed = new Promise<number>((resolve) => stranger.addEventListener('close', (event) => resolve(event.code)));
    stranger.addEventListener('open', () => {
      stranger.send(JSON.stringify({ type: 'hello', code: ava.code, token: 'ab'.repeat(16) }));
    });
    assert.equal(await closed, 4000);
  } finally {
    for (const socket of sockets) socket.close();
    await server.close();
  }
});

test('reactions stay on the allowlist and slow down when they come too fast', async () => {
  const server = await startServer(0);
  const sockets: WebSocket[] = [];
  try {
    const ava = (await post(server.port, '/api/rooms', { name: 'Ava' })).data as unknown as SessionInfo;
    const photo = await jpegWithExif(rome.lat, rome.lng, 16);
    assert.equal((await uploadBytes(server.port, ava, photo, rome)).status, 200);
    const sock = connect(server.port, ava);
    sockets.push(sock.ws);
    await sock.ready;
    sock.send({ type: 'settings', settings: { rounds: 5, timerSec: 0, guessOwner: false } });
    await sock.until((state) => state.playablePhotos === 1 && state.settings.timerSec === 0);
    sock.send({ type: 'react', emoji: '🔥' });
    await sock.until((_state, errors) => errors.some((error) => error.includes('reveal')));
    sock.send({ type: 'start' });
    await sock.until((state) => state.phase === 'round');
    sock.send({ type: 'guess', guess: { ...rome, ownerId: null } satisfies GuessInput });
    await sock.until((state) => state.phase === 'reveal', 3000);
    sock.send({ type: 'react', emoji: '💣' });
    await sock.until((_state, errors) => errors.some((error) => error.includes('list')));
    sock.send({ type: 'react', emoji: '🔥' });
    const started = Date.now();
    while (sock.reactions.length === 0 && Date.now() - started < 2000) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.equal(sock.reactions[0]?.emoji, '🔥');
    sock.send({ type: 'react', emoji: '😂' });
    await sock.until((_state, errors) => errors.some((error) => error.includes('moment')));
  } finally {
    for (const socket of sockets) socket.close();
    await server.close();
  }
});

test('play again returns to the lobby and the final recap names the awards', async () => {
  const server = await startServer(0);
  const sockets: WebSocket[] = [];
  try {
    const ava = (await post(server.port, '/api/rooms', { name: 'Ava' })).data as unknown as SessionInfo;
    const ben = (await post(server.port, '/api/rooms/join', { code: ava.code, name: 'Ben' })).data as unknown as SessionInfo;
    const photo = await jpegWithExif(rome.lat, rome.lng, 17);
    assert.equal((await uploadBytes(server.port, ava, photo, rome)).status, 200);
    const avaSock = connect(server.port, ava);
    const benSock = connect(server.port, ben);
    sockets.push(avaSock.ws, benSock.ws);
    await Promise.all([avaSock.ready, benSock.ready]);
    avaSock.send({ type: 'settings', settings: { rounds: 5, timerSec: 0, guessOwner: false } });
    await benSock.until((state) => state.settings.timerSec === 0 && state.playablePhotos === 1);
    avaSock.send({ type: 'start' });
    await benSock.until((state) => state.phase === 'round');
    benSock.send({ type: 'guess', guess: { ...rome, ownerId: null } satisfies GuessInput });
    await benSock.until((state) => state.phase === 'reveal', 3000);
    avaSock.send({ type: 'next' });
    const final = await benSock.until((state) => state.phase === 'final');
    assert.equal(final.final?.memories.length, 1);
    assert.equal(final.final?.memories[0]?.placeName, 'Colosseum, Rome');
    assert.equal(final.final?.memories[0]?.ownerName, 'Ava');
    assert.equal(final.final?.memories[0]?.year, 2016);
    assert.ok((final.final?.memories[0]?.closestKm ?? 99) < 1);
    assert.deepEqual(
      final.final?.awards.map((award) => award.title),
      ['Sharpest Eye', 'Closest Pin', 'Time Traveler'],
    );
    assert.equal(final.final?.awards[0]?.name, 'Ben');
    const image = await fetch(`http://127.0.0.1:${server.port}${final.final?.memories[0]?.photoUrl}`);
    assert.equal(image.status, 200);

    avaSock.send({ type: 'again' });
    avaSock.send({ type: 'again' });
    const lobby = await avaSock.until((state) => state.phase === 'lobby');
    assert.equal(lobby.yourPhotos.length, 1);
    assert.equal(lobby.players.find((player) => player.id === ben.playerId)?.score, 0);
    avaSock.send({ type: 'start' });
    const replay = await benSock.until((state) => state.phase === 'round' && state.round?.index === 1);
    assert.equal(replay.round?.youShouldGuess, true);
    benSock.send({ type: 'guess', guess: { lat: 0, lng: 200, year: 2016, month: 7, day: 4, hour: 18, minute: 42, ownerId: null } });
    await benSock.until((_state, errors) => errors.some((error) => error.includes('not on the map')));
    assert.equal(benSock.states.at(-1)?.phase, 'round');
  } finally {
    for (const socket of sockets) socket.close();
    await server.close();
  }
});

test('an empty room is removed after the idle limit', async () => {
  const server = await startServer(0);
  try {
    const ava = (await post(server.port, '/api/rooms', { name: 'Ava' })).data as unknown as SessionInfo;
    server.game.sweep(Date.now() + 3 * 60 * 60 * 1000);
    const join = await post(server.port, '/api/rooms/join', { code: ava.code, name: 'Ben' });
    assert.equal(join.status, 404);
  } finally {
    await server.close();
  }
});
