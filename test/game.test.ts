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

let uploadTint = 1;

async function upload(port: number, session: SessionInfo, meta: typeof rome) {
  const tint = ++uploadTint;
  const original = await jpegWithExif(meta.lat, meta.lng, tint);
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
    assert.equal(round?.minYear, 2005);
    assert.ok((round?.maxYear ?? 0) >= 2017);
    assert.ok((round?.maxYear ?? 0) >= new Date().getFullYear());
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

test('custom timers, an off switch, and partial guesses on timeout', async () => {
  const server = await startServer(0);
  const sockets: WebSocket[] = [];
  try {
    const created = await post(server.port, '/api/rooms', {
      name: 'Ava',
      settings: { rounds: 5, timerSec: 120, guessOwner: false },
    });
    assert.equal(created.status, 200);
    const ava = created.data as unknown as SessionInfo;
    const ben = (await post(server.port, '/api/rooms/join', { code: ava.code, name: 'Ben' })).data as unknown as SessionInfo;
    for (let i = 0; i < 4; i++) await upload(server.port, ava, rome);

    const avaSock = connect(server.port, ava);
    const benSock = connect(server.port, ben);
    sockets.push(avaSock.ws, benSock.ws);
    await Promise.all([avaSock.ready, benSock.ready]);
    const opened = avaSock.states.at(-1);
    assert.equal(opened?.settings.timerSec, 120);
    assert.equal(opened?.settings.rounds, 5);

    const rejected = await post(server.port, '/api/rooms', { name: 'No', settings: { rounds: 5, timerSec: 1, guessOwner: false } });
    assert.equal(rejected.status, 400);

    avaSock.send({ type: 'settings', settings: { rounds: 5, timerSec: 2, guessOwner: false } });
    await avaSock.until((_state, errors) => errors.some((error) => error.includes('5 and 600')));
    assert.equal(avaSock.states.at(-1)?.settings.timerSec, 120);

    avaSock.send({ type: 'settings', settings: { rounds: 5, timerSec: 30, guessOwner: false } });
    await benSock.until((state) => state.settings.timerSec === 30);
    avaSock.send({ type: 'start' });
    const timed = await benSock.until((state) => state.phase === 'round' && state.round?.endsAt != null);
    const span = (timed.round?.endsAt ?? 0) - timed.serverNow;
    assert.ok(span > 28_000 && span <= 30_000, `expected about 30s, got ${span}`);

    benSock.send({
      type: 'draft',
      guess: { lat: rome.lat, lng: rome.lng, year: null, month: null, day: null, hour: null, minute: null, ownerId: null },
    });
    const drafted = await benSock.until((state) => state.round?.yourDraft?.lat === rome.lat);
    assert.equal(drafted.round?.yourGuess, null);
    assert.equal(drafted.round?.lockedIds.includes(ben.playerId), false);
    server.game.expireRound(ava.code);
    const whereOnly = await benSock.until((state) => state.phase === 'reveal');
    const whereGuess = whereOnly.reveal?.guesses.find((guess) => guess.playerId === ben.playerId);
    assert.equal(whereGuess?.submitted, true);
    assert.equal(whereGuess?.locationPoints, 5000);
    assert.equal(whereGuess?.timePoints, 0);
    assert.equal(whereGuess?.year, null);
    assert.ok(whereGuess?.lat != null && Math.abs(whereGuess.lat - rome.lat) < 0.01);

    avaSock.send({ type: 'next' });
    await benSock.until((state) => state.phase === 'round' && state.round?.index === 2);
    benSock.send({
      type: 'draft',
      guess: { lat: null, lng: null, year: rome.year, month: rome.month, day: rome.day, hour: rome.hour, minute: rome.minute, ownerId: null },
    });
    await benSock.until((state) => state.round?.yourDraft?.year === rome.year);
    server.game.expireRound(ava.code);
    const whenOnly = await benSock.until((state) => state.phase === 'reveal' && state.reveal?.index === 2);
    const whenGuess = whenOnly.reveal?.guesses.find((guess) => guess.playerId === ben.playerId);
    assert.equal(whenGuess?.locationPoints, 0);
    assert.equal(whenGuess?.timePoints, 5000);
    assert.equal(whenGuess?.lat, null);
    assert.equal(whenGuess?.distanceKm, null);
    assert.equal(whenGuess?.year, 2016);

    avaSock.send({ type: 'next' });
    await benSock.until((state) => state.phase === 'round' && state.round?.index === 3);
    benSock.send({
      type: 'draft',
      guess: { lat: rome.lat, lng: rome.lng, year: rome.year, month: rome.month, day: rome.day, hour: rome.hour, minute: rome.minute, ownerId: null },
    });
    await benSock.until((state) => state.round?.yourDraft?.minute === rome.minute && state.round?.yourDraft?.lat === rome.lat);
    server.game.expireRound(ava.code);
    const both = await benSock.until((state) => state.phase === 'reveal' && state.reveal?.index === 3);
    const bothGuess = both.reveal?.guesses.find((guess) => guess.playerId === ben.playerId);
    assert.equal(bothGuess?.locationPoints, 5000);
    assert.equal(bothGuess?.timePoints, 5000);
    assert.equal(bothGuess?.total, 10000);

    avaSock.send({ type: 'next' });
    await benSock.until((state) => state.phase === 'round' && state.round?.index === 4);
    server.game.expireRound(ava.code);
    const none = await benSock.until((state) => state.phase === 'reveal' && state.reveal?.index === 4);
    const missed = none.reveal?.guesses.find((guess) => guess.playerId === ben.playerId);
    assert.equal(missed?.submitted, false);
    assert.equal(missed?.total, 0);

    const quiet = (await post(server.port, '/api/rooms', { name: 'Ava', settings: { rounds: 5, timerSec: 0, guessOwner: false } })).data as unknown as SessionInfo;
    const nia = (await post(server.port, '/api/rooms/join', { code: quiet.code, name: 'Nia' })).data as unknown as SessionInfo;
    const leo = (await post(server.port, '/api/rooms/join', { code: quiet.code, name: 'Leo' })).data as unknown as SessionInfo;
    await upload(server.port, quiet, rome);
    const host = connect(server.port, quiet);
    const niaSock = connect(server.port, nia);
    const leoSock = connect(server.port, leo);
    sockets.push(host.ws, niaSock.ws, leoSock.ws);
    await Promise.all([host.ready, niaSock.ready, leoSock.ready]);
    assert.equal(host.states.at(-1)?.settings.timerSec, 0);
    host.send({ type: 'start' });
    const untimed = await niaSock.until((state) => state.phase === 'round');
    assert.equal(untimed.round?.endsAt, null);
    niaSock.send({
      type: 'draft',
      guess: { lat: rome.lat, lng: rome.lng, year: null, month: null, day: null, hour: null, minute: null, ownerId: null },
    });
    await niaSock.until((state) => state.round?.yourDraft?.lng === rome.lng);
    await new Promise((resolve) => setTimeout(resolve, 400));
    assert.equal(niaSock.states.at(-1)?.phase, 'round');
    leoSock.send({ type: 'guess', guess: { ...rome, ownerId: null } satisfies GuessInput });
    await new Promise((resolve) => setTimeout(resolve, 900));
    assert.equal(leoSock.states.at(-1)?.phase, 'round', 'one lock should not end an untimed round while someone is still guessing');
    niaSock.send({ type: 'guess', guess: { lat: rome.lat, lng: rome.lng, year: null, month: null, day: null, hour: null, minute: null, ownerId: null } });
    const revealed = await niaSock.until((state) => state.phase === 'reveal', 3000);
    const niaGuess = revealed.reveal?.guesses.find((guess) => guess.playerId === nia.playerId);
    assert.equal(niaGuess?.locationPoints, 5000);
    assert.equal(niaGuess?.timePoints, 0);
    const leoGuess = revealed.reveal?.guesses.find((guess) => guess.playerId === leo.playerId);
    assert.equal(leoGuess?.timePoints, 5000);
    assert.equal(leoGuess?.locationPoints, 5000);
  } finally {
    for (const socket of sockets) socket.close();
    await server.close();
  }
});

test('the year range is the earliest photo in the bin', async () => {
  const server = await startServer(0);
  const sockets: WebSocket[] = [];
  try {
    const now = new Date().getFullYear();
    const created = await post(server.port, '/api/rooms', { name: 'Ava' });
    const ava = created.data as unknown as SessionInfo;
    const sock = connect(server.port, ava);
    sockets.push(sock.ws);
    await sock.ready;
    const empty = sock.states.at(-1);
    assert.equal(empty?.playablePhotos, 0);
    assert.equal(empty?.minYear, 1888);
    assert.equal(empty?.maxYear, now);

    await upload(server.port, ava, { ...rome, year: 1994 });
    await upload(server.port, ava, rome);
    const mixed = await sock.until((state) => state.playablePhotos === 2 && state.minYear === 1994);
    assert.equal(mixed.maxYear, now);
    assert.equal(mixed.yourPhotos.map((photo) => photo.year).sort().join(','), '1994,2016');

    const same = (await post(server.port, '/api/rooms', { name: 'Sam' })).data as unknown as SessionInfo;
    const sameSock = connect(server.port, same);
    sockets.push(sameSock.ws);
    await sameSock.ready;
    await upload(server.port, same, { ...rome, year: now });
    const flat = await sameSock.until((state) => state.playablePhotos === 1 && state.minYear === now);
    assert.equal(flat.minYear, flat.maxYear);

    const later = (await post(server.port, '/api/rooms', { name: 'Max' })).data as unknown as SessionInfo;
    const laterSock = connect(server.port, later);
    sockets.push(laterSock.ws);
    await laterSock.ready;
    await upload(server.port, later, { ...rome, year: 2035 });
    const future = await laterSock.until((state) => state.playablePhotos === 1 && state.minYear === 2035);
    assert.equal(future.maxYear, 2035);
  } finally {
    for (const socket of sockets) socket.close();
    await server.close();
  }
});
