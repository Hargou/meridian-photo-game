import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readExif } from '../shared/exif';
import { scoreGuess } from '../shared/scoring';
import type { ClientState, GuessInput, SessionInfo, YourPhoto } from '../shared/types';
import { jpegWithExif } from './fixtures';

process.env.MERIDIAN_NO_LISTEN = '1';
const { startServer } = await import('../server/index');

type Running = Awaited<ReturnType<typeof startServer>>;

async function request(port: number, path: string, init: RequestInit = {}) {
  const response = await fetch(`http://127.0.0.1:${port}${path}`, init);
  const text = await response.text();
  const data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  return { status: response.status, data, bytes: Buffer.from(text) };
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

function connect(port: number, session: SessionInfo) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const states: ClientState[] = [];
  const errors: string[] = [];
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
      const message = JSON.parse(String(event.data)) as { type?: string; state?: ClientState; message?: string };
      if (message.type === 'state' && message.state) {
        states.push(message.state);
        clearTimeout(timer);
        resolve();
      } else if (message.type === 'error' && message.message) {
        errors.push(message.message);
      }
    });
  });
  return {
    ws,
    states,
    errors,
    ready,
    send(message: Record<string, unknown>) {
      ws.send(JSON.stringify(message));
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

const rome = { lat: 41.8902, lng: 12.4922, year: 2016, month: 7, day: 4, hour: 18, minute: 42, placeName: 'Colosseum, Rome' };

async function upload(port: number, session: SessionInfo, meta: typeof rome) {
  const original = await jpegWithExif(meta.lat, meta.lng);
  const result = await post(port, `/api/rooms/${session.code}/photos`, { imageBase64: original.toString('base64'), meta }, session.token);
  assert.equal(result.status, 200, JSON.stringify(result.data));
  return { original, photo: result.data.photo as YourPhoto };
}

test('a room scores an exact guess, hides the photo until the round, and strips EXIF', async () => {
  const server: Running = await startServer(0);
  const sockets: WebSocket[] = [];
  try {
    const created = await post(server.port, '/api/rooms', { name: 'Ava' });
    const ava = created.data as unknown as SessionInfo;
    const joined = await post(server.port, '/api/rooms/join', { code: `https://play.example/?room=${ava.code.toLowerCase()}`, name: 'Ben' });
    assert.equal(joined.status, 200);
    const ben = joined.data as unknown as SessionInfo;
    assert.equal(ben.code, ava.code);

    const { original, photo } = await upload(server.port, ava, rome);
    const before = await readExif(original);
    assert.equal(before.year, 2016);

    const hidden = await fetch(`http://127.0.0.1:${server.port}/api/photos/${photo.id}?t=${ben.token}`);
    assert.equal(hidden.status, 404);

    const avaSock = connect(server.port, ava);
    const benSock = connect(server.port, ben);
    sockets.push(avaSock.ws, benSock.ws);
    await Promise.all([avaSock.ready, benSock.ready]);
    avaSock.send({ type: 'settings', settings: { rounds: 5, timerSec: 0, guessOwner: true } });
    await benSock.until((state) => state.settings.guessOwner && state.playablePhotos === 1);
    avaSock.send({ type: 'start' });

    const watching = await avaSock.until((state) => state.phase === 'round');
    const playing = await benSock.until((state) => state.phase === 'round' && Boolean(state.round?.youShouldGuess));
    assert.equal(watching.round?.youAreOwner, true);
    assert.equal(watching.round?.youShouldGuess, false);
    assert.equal(Object.hasOwn(watching.round ?? {}, 'truth'), false);
    assert.equal(playing.round?.youAreOwner, false);

    avaSock.send({ type: 'guess', guess: { ...rome, ownerId: ben.playerId } satisfies GuessInput });
    await avaSock.until((_state, errors) => errors.some((error) => error.includes('your photo')));
    assert.equal(avaSock.states.at(-1)?.phase, 'round');

    const exact: GuessInput = { ...rome, ownerId: ava.playerId };
    benSock.send({ type: 'guess', guess: exact });
    const reveal = await benSock.until((state) => state.phase === 'reveal', 3000);
    const scored = scoreGuess(rome, exact, { guessOwner: true, ownerId: ava.playerId });
    const benGuess = reveal.reveal?.guesses.find((guess) => guess.playerId === ben.playerId);
    assert.equal(benGuess?.total, scored.total);
    assert.equal(benGuess?.total, 11000);
    assert.equal(reveal.reveal?.truth.ownerName, 'Ava');
    assert.equal(reveal.players.find((player) => player.id === ben.playerId)?.score, 11000);
    assert.equal(reveal.players.find((player) => player.id === ava.playerId)?.score, 0);

    const image = await fetch(`http://127.0.0.1:${server.port}${playing.round?.photoUrl}`);
    assert.equal(image.status, 200);
    assert.equal(image.headers.get('content-type'), 'image/jpeg');
    const served = Buffer.from(await image.arrayBuffer());
    const leftover = await readExif(served);
    assert.equal(leftover.year, null);
    assert.equal(leftover.lat, null);

    avaSock.send({ type: 'next' });
    const final = await benSock.until((state) => state.phase === 'final');
    assert.equal(final.final?.standings[0]?.id, ben.playerId);
    assert.equal(final.final?.closestPlace?.playerId, ben.playerId);
    assert.equal(final.final?.closestTime?.playerId, ben.playerId);

    avaSock.send({ type: 'again' });
    const lobby = await avaSock.until((state) => state.phase === 'lobby');
    assert.equal(lobby.players.find((player) => player.id === ben.playerId)?.score, 0);
    assert.equal(lobby.yourPhotos.length, 1);
  } finally {
    for (const socket of sockets) socket.close();
    await server.close();
  }
});

test('a far guess scores the same curve the client shows', async () => {
  const server = await startServer(0);
  const sockets: WebSocket[] = [];
  try {
    const ava = (await post(server.port, '/api/rooms', { name: 'Ava' })).data as unknown as SessionInfo;
    const ben = (await post(server.port, '/api/rooms/join', { code: ava.code, name: 'Ben' })).data as unknown as SessionInfo;
    await upload(server.port, ava, rome);
    const avaSock = connect(server.port, ava);
    const benSock = connect(server.port, ben);
    sockets.push(avaSock.ws, benSock.ws);
    await Promise.all([avaSock.ready, benSock.ready]);
    avaSock.send({ type: 'settings', settings: { rounds: 5, timerSec: 0, guessOwner: false } });
    await benSock.until((state) => state.settings.timerSec === 0);
    avaSock.send({ type: 'start' });
    await benSock.until((state) => state.phase === 'round');
    const guess: GuessInput = { lat: -33.8688, lng: 151.2093, year: 1990, month: 1, day: 1, hour: 2, minute: 0, ownerId: null };
    benSock.send({ type: 'guess', guess });
    const reveal = await benSock.until((state) => state.phase === 'reveal', 3000);
    const expected = scoreGuess(rome, guess, { guessOwner: false, ownerId: ava.playerId });
    const got = reveal.reveal?.guesses[0];
    assert.equal(got?.locationPoints, expected.locationPoints);
    assert.equal(got?.timePoints, expected.timePoints);
    assert.ok((got?.locationPoints ?? 5000) < 500);
    assert.equal(got?.ownerPoints, 0);
  } finally {
    for (const socket of sockets) socket.close();
    await server.close();
  }
});

test('the host can end a round on the timer, and a solo player guesses their own photo', async () => {
  const server = await startServer(0);
  const sockets: WebSocket[] = [];
  try {
    const ava = (await post(server.port, '/api/rooms', { name: 'Ava' })).data as unknown as SessionInfo;
    const ben = (await post(server.port, '/api/rooms/join', { code: ava.code, name: 'Ben' })).data as unknown as SessionInfo;
    await upload(server.port, ava, rome);
    const avaSock = connect(server.port, ava);
    const benSock = connect(server.port, ben);
    sockets.push(avaSock.ws, benSock.ws);
    await Promise.all([avaSock.ready, benSock.ready]);
    avaSock.send({ type: 'start' });
    await benSock.until((state) => state.phase === 'round' && state.round?.endsAt != null);
    server.game.expireRound(ava.code);
    const reveal = await benSock.until((state) => state.phase === 'reveal');
    assert.equal(reveal.reveal?.guesses[0]?.submitted, false);
    assert.equal(reveal.reveal?.guesses[0]?.total, 0);

    const solo = (await post(server.port, '/api/rooms', { name: 'Sam' })).data as unknown as SessionInfo;
    await upload(server.port, solo, rome);
    const sock = connect(server.port, solo);
    sockets.push(sock.ws);
    await sock.ready;
    sock.send({ type: 'start' });
    const round = await sock.until((state) => state.phase === 'round');
    assert.equal(round.round?.youAreOwner, true);
    assert.equal(round.round?.youShouldGuess, true);
    const guess: GuessInput = { ...rome, ownerId: null };
    sock.send({ type: 'guess', guess });
    const done = await sock.until((state) => state.phase === 'reveal', 3000);
    assert.equal(done.reveal?.guesses[0]?.total, 5000 + 5000);
  } finally {
    for (const socket of sockets) socket.close();
    await server.close();
  }
});

test('demo starts immediately and a missing roll cannot start', async () => {
  const server = await startServer(0);
  const sockets: WebSocket[] = [];
  try {
    const guest = (await post(server.port, '/api/demo', { name: '' })).data as unknown as SessionInfo;
    assert.equal(guest.name, 'Guest');
    const sock = connect(server.port, guest);
    sockets.push(sock.ws);
    await sock.ready;
    const round = sock.states.at(-1);
    assert.equal(round?.demo, true);
    assert.equal(round?.phase, 'round');
    assert.equal(round?.round?.youShouldGuess, true);
    assert.equal(round?.round?.youAreOwner, false);
    assert.ok((round?.playablePhotos ?? 0) >= 5);
    sock.send({
      type: 'guess',
      guess: { lat: 48.85, lng: 2.35, year: 2010, month: 6, day: 15, hour: 14, minute: 0, ownerId: null } satisfies GuessInput,
    });
    await sock.until((state) => state.phase === 'reveal', 3000);

    const empty = (await post(server.port, '/api/rooms', { name: 'Ava' })).data as unknown as SessionInfo;
    const host = connect(server.port, empty);
    sockets.push(host.ws);
    await host.ready;
    host.send({ type: 'start' });
    await host.until((_state, errors) => errors.some((error) => error.includes('photo')));
    const missing = await post(server.port, '/api/rooms/join', { code: 'NOPE', name: 'Ben' });
    assert.equal(missing.status, 404);
  } finally {
    for (const socket of sockets) socket.close();
    await server.close();
  }
});
