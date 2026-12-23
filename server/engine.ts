import { createHash, randomBytes } from 'node:crypto';
import type { WebSocket } from 'ws';
import { formatDistance } from '../shared/format';
import { daysInMonth, scorePartial } from '../shared/scoring';
import { yearBounds } from '../shared/years';
import { PLAYER_COLORS, REACTION_EMOJIS, TIMER_MAX_SEC, TIMER_MIN_SEC } from '../shared/types';
import type {
  Award,
  ClientState,
  Credit,
  DraftInput,
  GuessView,
  MemoryRound,
  Phase,
  PhotoMeta,
  PlayerView,
  ReactionEmoji,
  RevealTruth,
  RoundSetting,
  SessionInfo,
  Settings,
  Standing,
  YourPhoto,
} from '../shared/types';
import { loadDemoSeeds } from './demo';
import { GameError } from './errors';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_PLAYERS = 24;
const MAX_PHOTOS_PER_PLAYER = 15;
const MAX_PHOTOS_PER_ROOM = 80;
const MAX_ROOMS = 300;
const BOT_COLOR = '#4a453c';
const TIMER_GRACE_MS = 600;
const EMPTY_ROOM_MS = 2 * 60 * 60 * 1000;
const REACT_GAP_MS = 700;
const REACT_WINDOW_MS = 10_000;
const REACT_WINDOW_MAX = 8;

interface Member {
  id: string;
  token: string;
  roomCode: string;
  name: string;
  connected: boolean;
  everConnected: boolean;
  score: number;
  bot: boolean;
  color: string;
  order: number;
  activity: string | null;
  socket: WebSocket | null;
  reactAt: number[];
}

interface StoredPhoto {
  id: string;
  roomCode: string;
  ownerId: string;
  buffer: Buffer;
  hash: string;
  meta: PhotoMeta;
}

interface PlayedRound {
  index: number;
  photoId: string;
  truth: RevealTruth;
  guesses: GuessView[];
}

interface Room {
  code: string;
  hostId: string;
  demo: boolean;
  phase: Phase;
  settings: Settings;
  players: Map<string, Member>;
  photos: Map<string, StoredPhoto>;
  deck: string[];
  roundIndex: number;
  roundEndsAt: number | null;
  revealAt: number | null;
  guesses: Map<string, DraftInput>;
  drafts: Map<string, DraftInput>;
  history: PlayedRound[];
  reveal: PlayedRound | null;
  activeIds: string[];
  credits: Credit[];
  seq: number;
  emptySince: number | null;
  roundTimer?: ReturnType<typeof setTimeout>;
  revealSoon?: ReturnType<typeof setTimeout>;
}

function later(ms: number, fn: () => void) {
  const timer = setTimeout(fn, ms);
  timer.unref?.();
  return timer;
}

function shuffle<T>(items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

function makeCode(): string {
  const bytes = randomBytes(5);
  let code = '';
  for (const byte of bytes) code += ALPHABET[byte % ALPHABET.length];
  return code;
}

function cleanName(value: unknown): string {
  const name = String(value ?? '')
    .replace(/[\u0000-\u001f<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 18);
  if (!name) throw new GameError(400, 'Enter a name to play.');
  return name;
}

export function normalizeCode(value: unknown): string {
  const raw = String(value ?? '').trim().toUpperCase();
  const fromUrl = raw.match(/ROOM=([A-Z0-9]{4,6})/);
  const code = (fromUrl?.[1] ?? raw).replace(/[^A-Z0-9]/g, '');
  if (!/^[A-Z0-9]{4,6}$/.test(code)) throw new GameError(400, 'Enter a 4–6 character room code.');
  return code;
}

function asInt(value: unknown, min: number, max: number, label: string): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(n) || n < min || n > max) throw new GameError(400, `${label} is not valid.`);
  return n;
}

function asNumber(value: unknown): number {
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && value.trim() !== '') return Number(value);
  return Number.NaN;
}

function asLat(value: unknown): number {
  const n = asNumber(value);
  if (!Number.isFinite(n) || n < -90 || n > 90) throw new GameError(400, 'That pin is not on the map.');
  return n;
}

function asLng(value: unknown): number {
  const n = asNumber(value);
  if (!Number.isFinite(n) || n < -180 || n > 180) throw new GameError(400, 'That pin is not on the map.');
  return n;
}

function isNullIsland(lat: number, lng: number): boolean {
  return Math.abs(lat) < 1e-5 && Math.abs(lng) < 1e-5;
}

function parseMeta(input: unknown, confirmNullIsland = false): PhotoMeta {
  const raw = (input ?? {}) as Record<string, unknown>;
  const year = asInt(raw.year, 1850, 2035, 'Year');
  const month = asInt(raw.month, 1, 12, 'Month');
  const day = asInt(raw.day, 1, daysInMonth(year, month), 'Day');
  const hour = asInt(raw.hour, 0, 23, 'Hour');
  const minute = asInt(raw.minute, 0, 59, 'Minute');
  const placeName = String(raw.placeName ?? '')
    .replace(/[\u0000-\u001f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  const lat = asLat(raw.lat);
  const lng = asLng(raw.lng);
  if (isNullIsland(lat, lng) && !confirmNullIsland) {
    throw new GameError(400, 'That pin is at 0°, 0° in the ocean. Confirm it if that is really the place.');
  }
  return { year, month, day, hour, minute, lat, lng, placeName };
}

function photoHash(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex');
}

function parseSettings(input: unknown): Settings {
  const raw = (input ?? {}) as Record<string, unknown>;
  const rounds = raw.rounds;
  if (rounds !== 5 && rounds !== 8 && rounds !== 10 && rounds !== 'all') {
    throw new GameError(400, 'Choose 5, 8, 10, or all rounds.');
  }
  return {
    rounds: rounds as RoundSetting,
    timerSec: parseTimer(raw.timerSec),
    guessOwner: Boolean(raw.guessOwner),
  };
}

function parseTimer(value: unknown): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : Number.NaN;
  if (!Number.isInteger(n)) throw new GameError(400, 'Enter the timer in whole seconds, or turn it off.');
  if (n === 0) return 0;
  if (n < TIMER_MIN_SEC || n > TIMER_MAX_SEC) {
    throw new GameError(400, `Set the timer between ${TIMER_MIN_SEC} and ${TIMER_MAX_SEC} seconds, or turn it off.`);
  }
  return n;
}

function draftWhere(draft: DraftInput): { lat: number; lng: number } | null {
  if (draft.lat == null || draft.lng == null) return null;
  return { lat: draft.lat, lng: draft.lng };
}

function draftWhen(draft: DraftInput): { year: number; month: number; day: number; hour: number; minute: number } | null {
  if (draft.year == null || draft.month == null || draft.day == null || draft.hour == null || draft.minute == null) return null;
  return { year: draft.year, month: draft.month, day: draft.day, hour: draft.hour, minute: draft.minute };
}

function parseDraft(input: unknown, room: Room, playerId: string): DraftInput {
  const raw = (input ?? {}) as Record<string, unknown>;
  let lat: number | null = null;
  let lng: number | null = null;
  if (raw.lat != null || raw.lng != null) {
    if (raw.lat == null || raw.lng == null) throw new GameError(400, 'That pin is not on the map.');
    lat = asLat(raw.lat);
    lng = asLng(raw.lng);
  }
  let year: number | null = null;
  let month: number | null = null;
  let day: number | null = null;
  let hour: number | null = null;
  let minute: number | null = null;
  const timePresent = ['year', 'month', 'day', 'hour', 'minute'].some((key) => raw[key] != null);
  if (timePresent) {
    year = asInt(raw.year, 1850, 2035, 'Year');
    month = asInt(raw.month, 1, 12, 'Month');
    day = asInt(raw.day, 1, 31, 'Day');
    hour = asInt(raw.hour, 0, 23, 'Hour');
    minute = asInt(raw.minute, 0, 59, 'Minute');
    const maxDay = daysInMonth(year, month);
    if (day > maxDay) day = maxDay;
  }
  let ownerId: string | null = null;
  if (room.settings.guessOwner && raw.ownerId) {
    ownerId = String(raw.ownerId);
    if (ownerId === playerId) throw new GameError(400, 'You did not take this one.');
    if (!room.players.has(ownerId)) throw new GameError(400, 'Pick a player at the table.');
  }
  return { lat, lng, year, month, day, hour, minute, ownerId };
}

function assertToken(token: string) {
  if (!/^[a-f0-9]{32,80}$/i.test(token)) throw new GameError(401, 'Missing session.');
}

export class Game {
  private rooms = new Map<string, Room>();
  private photoIndex = new Map<string, StoredPhoto>();
  private sweepTimer: ReturnType<typeof setInterval>;

  constructor() {
    this.sweepTimer = setInterval(() => this.sweep(), 60 * 1000);
    this.sweepTimer.unref?.();
  }

  dispose() {
    clearInterval(this.sweepTimer);
    for (const room of this.rooms.values()) this.clearTimers(room);
    this.rooms.clear();
    this.photoIndex.clear();
  }

  createRoom(name: string, options?: { demo?: boolean; settings?: unknown }): SessionInfo {
    if (this.rooms.size >= MAX_ROOMS) {
      throw new GameError(503, 'The server is full of rooms. Try again in a little while.');
    }
    const clean = cleanName(name);
    let code = '';
    for (let attempt = 0; attempt < 8; attempt++) {
      const next = makeCode();
      if (!this.rooms.has(next)) {
        code = next;
        break;
      }
    }
    if (!code) throw new GameError(503, 'Could not open a room. Try again.');
    const player = this.makeMember(code, clean, false);
    const room: Room = {
      code,
      hostId: player.id,
      demo: Boolean(options?.demo),
      phase: 'lobby',
      settings: options?.settings == null ? { rounds: 5, timerSec: 60, guessOwner: false } : parseSettings(options.settings),
      players: new Map([[player.id, player]]),
      photos: new Map(),
      deck: [],
      roundIndex: 0,
      roundEndsAt: null,
      revealAt: null,
      guesses: new Map(),
      drafts: new Map(),
      history: [],
      reveal: null,
      activeIds: [],
      credits: [],
      seq: 1,
      emptySince: Date.now(),
    };
    player.order = room.seq++;
    this.rooms.set(code, room);
    return { code, token: player.token, playerId: player.id, name: player.name };
  }

  createDemo(name: string): SessionInfo {
    const seeds = loadDemoSeeds();
    const session = this.createRoom(String(name || '').trim() || 'Guest', {
      demo: true,
      settings: { rounds: 'all', timerSec: 60, guessOwner: false },
    });
    const room = this.must(session.code);
    const bot = this.addBot(room, 'The Archive');
    for (const seed of seeds) this.insertPhoto(room, bot, seed.buffer, seed.meta);
    room.credits = seeds.map((seed) => seed.credit);
    const human = room.players.get(session.playerId);
    if (!human) throw new GameError(500, 'Could not start the demo.');
    this.start(room, human);
    return session;
  }

  join(codeValue: unknown, name: string): SessionInfo {
    const code = normalizeCode(codeValue);
    const room = this.rooms.get(code);
    if (!room) throw new GameError(404, 'That room code doesn’t exist.');
    const humans = [...room.players.values()].filter((player) => !player.bot);
    if (humans.length >= MAX_PLAYERS) throw new GameError(403, 'This room is full.');
    const player = this.makeMember(code, cleanName(name), false);
    player.order = room.seq++;
    player.color = this.takeColor(room);
    room.players.set(player.id, player);
    return { code, token: player.token, playerId: player.id, name: player.name };
  }

  addPhoto(code: string, token: string, buffer: Buffer, metaInput: unknown, confirmNullIsland = false): YourPhoto {
    const { room, player } = this.auth(code, token);
    if (player.bot) throw new GameError(403, 'The archive does not take uploads.');
    if (room.phase !== 'lobby') throw new GameError(400, 'Photos lock once the game starts.');
    const owned = [...room.photos.values()].filter((photo) => photo.ownerId === player.id).length;
    if (owned >= MAX_PHOTOS_PER_PLAYER) {
      throw new GameError(400, `You can add up to ${MAX_PHOTOS_PER_PLAYER} photos.`);
    }
    if (room.photos.size >= MAX_PHOTOS_PER_ROOM) throw new GameError(400, 'This room’s roll is full.');
    const meta = parseMeta(metaInput, confirmNullIsland);
    const hash = photoHash(buffer);
    if ([...room.photos.values()].some((photo) => photo.hash === hash)) {
      throw new GameError(409, 'That photo is already in this room.');
    }
    const photo = this.insertPhoto(room, player, buffer, meta, hash);
    player.activity = null;
    this.broadcast(room);
    return this.yourPhoto(photo, player);
  }

  updatePhoto(code: string, token: string, photoId: string, metaInput: unknown, confirmNullIsland = false): YourPhoto {
    const { room, player } = this.auth(code, token);
    if (room.phase !== 'lobby') throw new GameError(400, 'Photos lock once the game starts.');
    const photo = room.photos.get(photoId);
    if (!photo || photo.ownerId !== player.id) throw new GameError(404, 'That photo is not on your roll.');
    photo.meta = parseMeta(metaInput, confirmNullIsland);
    this.broadcast(room);
    return this.yourPhoto(photo, player);
  }

  removePhoto(code: string, token: string, photoId: string) {
    const { room, player } = this.auth(code, token);
    if (room.phase !== 'lobby') throw new GameError(400, 'Photos lock once the game starts.');
    const photo = room.photos.get(photoId);
    if (!photo || photo.ownerId !== player.id) throw new GameError(404, 'That photo is not on your roll.');
    room.photos.delete(photoId);
    this.photoIndex.delete(photoId);
    this.broadcast(room);
  }

  readPhoto(photoId: string, token: string): Buffer | null {
    if (!/^[a-f0-9]{16,64}$/i.test(photoId)) return null;
    try {
      assertToken(token);
    } catch {
      return null;
    }
    const photo = this.photoIndex.get(photoId);
    if (!photo) return null;
    const room = this.rooms.get(photo.roomCode);
    if (!room) return null;
    const player = [...room.players.values()].find((item) => item.token === token);
    if (!player) return null;
    if (photo.ownerId === player.id) return photo.buffer;
    if (room.phase === 'lobby') return null;
    const index = room.deck.indexOf(photoId);
    if (index < 0) return null;
    if (room.phase === 'final' || index <= room.roundIndex) return photo.buffer;
    return null;
  }

  register(codeValue: unknown, token: string, socket: WebSocket): Member {
    const { room, player } = this.auth(String(codeValue ?? ''), token);
    const previous = player.socket;
    if (previous && previous !== socket) previous.close(4001, 'replaced');
    player.socket = socket;
    player.connected = true;
    player.everConnected = true;
    player.activity = null;
    this.touchPresence(room);
    this.maybeAutoReveal(room);
    this.broadcast(room);
    return player;
  }

  unregister(roomCode: string, playerId: string, socket: WebSocket) {
    const room = this.rooms.get(roomCode);
    const player = room?.players.get(playerId);
    if (!room || !player || player.socket !== socket) return;
    player.socket = null;
    player.connected = false;
    player.activity = null;
    this.touchPresence(room);
    this.maybeAutoReveal(room);
    this.broadcast(room);
  }

  handle(roomCode: string, playerId: string, message: Record<string, unknown>) {
    const room = this.rooms.get(roomCode);
    const player = room?.players.get(playerId);
    if (!room || !player) throw new GameError(400, 'Reconnect and try that again.');
    switch (message.type) {
      case 'settings':
        this.setSettings(room, player, message.settings);
        break;
      case 'start':
        this.start(room, player);
        break;
      case 'guess':
        this.guess(room, player, message.guess);
        break;
      case 'draft':
        this.draft(room, player, message.guess);
        break;
      case 'unlock':
        this.unlock(room, player);
        break;
      case 'reveal':
        this.revealEarly(room, player);
        break;
      case 'next':
        this.next(room, player);
        break;
      case 'again':
        this.again(room, player);
        break;
      case 'react':
        this.react(room, player, message.emoji);
        break;
      case 'ping':
        this.pong(player);
        break;
      case 'activity':
        player.activity = message.activity === 'adding photos' ? 'adding photos' : null;
        this.broadcast(room);
        break;
      default:
        break;
    }
  }

  expireRound(code: string) {
    const room = this.rooms.get(code);
    if (!room) throw new GameError(404, 'That room code doesn’t exist.');
    this.finishRound(room);
  }

  private start(room: Room, player: Member) {
    this.assertControl(room, player);
    if (room.phase !== 'lobby') throw new GameError(400, 'The game has already started.');
    if (room.photos.size < 1) throw new GameError(400, 'Add at least one photo with a date and a place.');
    const humans = [...room.players.values()].filter((item) => !item.bot);
    if (!humans.length) throw new GameError(400, 'Somebody has to play.');
    const deck = shuffle([...room.photos.keys()]);
    const count = room.settings.rounds === 'all' ? deck.length : Math.min(room.settings.rounds, deck.length);
    room.deck = deck.slice(0, count);
    room.roundIndex = 0;
    room.history = [];
    room.reveal = null;
    room.activeIds = humans.map((item) => item.id);
    for (const human of humans) human.score = 0;
    this.beginRound(room);
  }

  private beginRound(room: Room) {
    room.phase = 'round';
    room.guesses.clear();
    room.drafts.clear();
    room.reveal = null;
    this.armTimer(room);
    this.broadcast(room);
  }

  private setSettings(room: Room, player: Member, input: unknown) {
    if (room.phase !== 'lobby') throw new GameError(400, 'Settings lock once the game starts.');
    this.assertControl(room, player);
    room.settings = parseSettings(input);
    this.broadcast(room);
  }

  private guess(room: Room, player: Member, input: unknown) {
    if (room.phase !== 'round') throw new GameError(400, 'This round is already over.');
    const photo = this.currentPhoto(room);
    if (!photo) throw new GameError(400, 'This round is already over.');
    const guessers = this.guesserIds(room, photo);
    if (!guessers.includes(player.id)) throw new GameError(400, 'Sit this one out — it’s your photo.');
    const draft = parseDraft(input, room, player.id);
    if (!draftWhere(draft) && !draftWhen(draft)) throw new GameError(400, 'Drop a pin or set a time first.');
    room.guesses.set(player.id, draft);
    room.drafts.set(player.id, draft);
    this.broadcast(room);
    this.maybeAutoReveal(room);
  }

  private draft(room: Room, player: Member, input: unknown) {
    if (room.phase !== 'round') return;
    const photo = this.currentPhoto(room);
    if (!photo) return;
    if (!this.guesserIds(room, photo).includes(player.id)) return;
    if (room.guesses.has(player.id)) return;
    const draft = parseDraft(input, room, player.id);
    if (!draftWhere(draft) && !draftWhen(draft) && !draft.ownerId) room.drafts.delete(player.id);
    else room.drafts.set(player.id, draft);
    this.broadcast(room);
  }

  private unlock(room: Room, player: Member) {
    if (room.phase !== 'round') return;
    if (!room.guesses.has(player.id)) return;
    room.guesses.delete(player.id);
    if (room.revealSoon) {
      clearTimeout(room.revealSoon);
      room.revealSoon = undefined;
    }
    this.broadcast(room);
  }

  private revealEarly(room: Room, player: Member) {
    this.assertControl(room, player);
    if (room.phase !== 'round') throw new GameError(400, 'This round is already over.');
    this.finishRound(room);
  }

  private next(room: Room, player: Member) {
    if (room.phase !== 'reveal') throw new GameError(400, 'Nothing to advance.');
    const waited = room.revealAt != null && Date.now() - room.revealAt >= 12_000;
    if (!waited) this.assertControl(room, player);
    if (room.roundIndex + 1 >= room.deck.length) {
      room.phase = 'final';
      room.reveal = null;
      this.clearTimers(room);
      this.broadcast(room);
      return;
    }
    room.roundIndex += 1;
    this.beginRound(room);
  }

  private pong(player: Member) {
    const socket = player.socket;
    if (!socket || socket.readyState !== 1) return;
    socket.send(JSON.stringify({ type: 'pong', serverNow: Date.now() }));
  }

  private react(room: Room, player: Member, emojiValue: unknown) {
    if (room.phase !== 'reveal' && room.phase !== 'final') {
      throw new GameError(400, 'Reactions are for the reveal.');
    }
    const emoji = REACTION_EMOJIS.find((item) => item === emojiValue);
    if (!emoji) throw new GameError(400, 'Pick a reaction from the list.');
    const now = Date.now();
    player.reactAt = player.reactAt.filter((at) => now - at < REACT_WINDOW_MS);
    const last = player.reactAt.at(-1) ?? 0;
    if (now - last < REACT_GAP_MS || player.reactAt.length >= REACT_WINDOW_MAX) {
      throw new GameError(429, 'Give that reaction a moment.');
    }
    player.reactAt.push(now);
    const reaction = {
      id: randomBytes(6).toString('hex'),
      emoji: emoji as ReactionEmoji,
      playerId: player.id,
      name: player.name,
      color: player.color,
      at: now,
    };
    for (const member of room.players.values()) {
      const socket = member.socket;
      if (!socket || socket.readyState !== 1) continue;
      try {
        socket.send(JSON.stringify({ type: 'reaction', reaction }));
      } catch {
        // Close handler marks the player disconnected.
      }
    }
  }

  private again(room: Room, player: Member) {
    if (room.phase !== 'final') throw new GameError(400, 'Finish the game before playing again.');
    this.assertControl(room, player);
    room.phase = 'lobby';
    room.deck = [];
    room.history = [];
    room.reveal = null;
    room.roundIndex = 0;
    room.activeIds = [];
    room.roundEndsAt = null;
    room.revealAt = null;
    room.guesses.clear();
    room.drafts.clear();
    for (const member of room.players.values()) member.score = 0;
    this.clearTimers(room);
    this.broadcast(room);
  }

  private finishRound(room: Room) {
    if (room.phase !== 'round') return;
    this.clearTimers(room);
    const photo = this.currentPhoto(room);
    if (!photo) {
      room.phase = 'final';
      this.broadcast(room);
      return;
    }
    const views: GuessView[] = [];
    for (const id of this.guesserIds(room, photo)) {
      const guesser = room.players.get(id);
      if (!guesser) continue;
      const guess = room.guesses.get(id) ?? room.drafts.get(id);
      const where = guess ? draftWhere(guess) : null;
      const when = guess ? draftWhen(guess) : null;
      if (!guess || (!where && !when)) {
        views.push(this.blankGuess(guesser));
        continue;
      }
      const scored = scorePartial(photo.meta, { where, when, ownerId: guess.ownerId }, {
        guessOwner: room.settings.guessOwner,
        ownerId: photo.ownerId,
      });
      guesser.score += scored.total;
      const owner = guess.ownerId ? room.players.get(guess.ownerId) : undefined;
      views.push({
        playerId: guesser.id,
        name: guesser.name,
        color: guesser.color,
        submitted: true,
        lat: where?.lat ?? null,
        lng: where?.lng ?? null,
        year: when?.year ?? null,
        month: when?.month ?? null,
        day: when?.day ?? null,
        hour: when?.hour ?? null,
        minute: when?.minute ?? null,
        ownerGuessId: guess.ownerId,
        ownerGuessName: owner?.name ?? null,
        distanceKm: scored.distanceKm,
        yearDiff: scored.yearDiff,
        dayDiff: scored.dayDiff,
        minuteDiff: scored.minuteDiff,
        locationPoints: scored.locationPoints,
        timePoints: scored.timePoints,
        ownerPoints: scored.ownerPoints,
        total: scored.total,
      });
    }
    views.sort((a, b) => b.total - a.total);
    const played: PlayedRound = {
      index: room.roundIndex + 1,
      photoId: photo.id,
      truth: this.truth(room, photo),
      guesses: views,
    };
    room.history.push(played);
    room.reveal = played;
    room.phase = 'reveal';
    room.revealAt = Date.now();
    room.guesses.clear();
    room.drafts.clear();
    room.roundEndsAt = null;
    this.broadcast(room);
  }

  private maybeAutoReveal(room: Room) {
    if (room.phase !== 'round') return;
    const photo = this.currentPhoto(room);
    if (!photo) return;
    const ids = this.guesserIds(room, photo);
    const pending = ids.filter((id) => {
      const player = room.players.get(id);
      return player?.connected && !room.guesses.has(id);
    });
    const someone = ids.some((id) => room.players.get(id)?.connected);
    if (!(someone && pending.length === 0)) {
      if (room.revealSoon) {
        clearTimeout(room.revealSoon);
        room.revealSoon = undefined;
      }
      return;
    }
    if (room.revealSoon) return;
    room.revealSoon = later(700, () => {
      room.revealSoon = undefined;
      this.finishRound(room);
    });
  }

  private armTimer(room: Room) {
    this.clearTimers(room);
    if (!room.settings.timerSec) {
      room.roundEndsAt = null;
      return;
    }
    const ms = room.settings.timerSec * 1000;
    room.roundEndsAt = Date.now() + ms;
    room.roundTimer = later(ms + TIMER_GRACE_MS, () => this.finishRound(room));
  }

  private clearTimers(room: Room) {
    if (room.roundTimer) clearTimeout(room.roundTimer);
    if (room.revealSoon) clearTimeout(room.revealSoon);
    room.roundTimer = undefined;
    room.revealSoon = undefined;
  }

  private currentPhoto(room: Room): StoredPhoto | null {
    const id = room.deck[room.roundIndex];
    return id ? (room.photos.get(id) ?? null) : null;
  }

  private guesserIds(room: Room, photo: StoredPhoto): string[] {
    const humans = room.activeIds.filter((id) => {
      const player = room.players.get(id);
      return player && !player.bot;
    });
    if (humans.length <= 1) return humans;
    return humans.filter((id) => id !== photo.ownerId);
  }

  private assertControl(room: Room, player: Member) {
    if (!this.canControl(room, player)) throw new GameError(403, 'Only the host can do that.');
  }

  private canControl(room: Room, player: Member): boolean {
    if (player.bot) return false;
    const host = room.players.get(room.hostId);
    const hostAway = Boolean(host?.everConnected && !host.connected);
    if (!hostAway) {
      if (player.id !== room.hostId) return false;
      // Demo autostart runs before the host's socket exists.
      return player.connected || !player.everConnected;
    }
    const next = [...room.players.values()]
      .filter((item) => item.connected && !item.bot)
      .sort((a, b) => a.order - b.order)[0];
    return next?.id === player.id;
  }

  private truth(room: Room, photo: StoredPhoto): RevealTruth {
    const owner = room.players.get(photo.ownerId);
    return {
      ...photo.meta,
      ownerId: photo.ownerId,
      ownerName: owner?.name ?? 'Unknown',
      ownerColor: owner?.color ?? BOT_COLOR,
    };
  }

  private standings(room: Room): Standing[] {
    const humans = room.activeIds
      .map((id) => room.players.get(id))
      .filter((player): player is Member => Boolean(player && !player.bot));
    const sorted = [...humans].sort((a, b) => b.score - a.score || a.order - b.order);
    let rank = 1;
    return sorted.map((player, index) => {
      if (index > 0 && player.score < sorted[index - 1].score) rank = index + 1;
      return { id: player.id, name: player.name, score: player.score, color: player.color, rank };
    });
  }

  private highlights(room: Room): { place: ClientState['final'] extends infer T ? T extends { closestPlace: infer P } ? P : null : null; time: ClientState['final'] extends infer T ? T extends { closestTime: infer P } ? P : null : null } {
    let place: NonNullable<NonNullable<ClientState['final']>['closestPlace']> | null = null;
    let time: (NonNullable<NonNullable<ClientState['final']>['closestTime']> & { timePoints: number }) | null = null;
    for (const round of room.history) {
      for (const guess of round.guesses) {
        if (!guess.submitted) continue;
        if (guess.distanceKm != null && (!place || guess.distanceKm < place.distanceKm)) {
          place = {
            playerId: guess.playerId,
            name: guess.name,
            color: guess.color,
            roundIndex: round.index,
            distanceKm: guess.distanceKm,
          };
        }
        if (
          guess.yearDiff != null &&
          guess.dayDiff != null &&
          guess.minuteDiff != null &&
          (!time ||
            guess.timePoints > time.timePoints ||
            (guess.timePoints === time.timePoints && guess.minuteDiff < time.minuteDiff))
        ) {
          time = {
            playerId: guess.playerId,
            name: guess.name,
            color: guess.color,
            roundIndex: round.index,
            yearDiff: guess.yearDiff,
            dayDiff: guess.dayDiff,
            minuteDiff: guess.minuteDiff,
            timePoints: guess.timePoints,
          };
        }
      }
    }
    if (!time) return { place, time: null };
    const { timePoints: _points, ...closestTime } = time;
    return { place, time: closestTime };
  }

  private view(room: Room, player: Member, now = Date.now()): ClientState {
    const humans = [...room.players.values()].filter((item) => !item.bot);
    const photo = room.phase === 'round' || room.phase === 'reveal' ? this.currentPhoto(room) : null;
    const guessers = photo ? this.guesserIds(room, photo) : [];
    const yourGuess = room.guesses.get(player.id) ?? null;
    const planned =
      room.phase === 'lobby'
        ? room.settings.rounds === 'all'
          ? room.photos.size
          : Math.min(room.settings.rounds, room.photos.size)
        : room.deck.length;
    const board = this.standings(room);
    const highlights = room.phase === 'final' ? this.highlights(room) : null;
    const span = yearBounds([...room.photos.values()].map((photo) => photo.meta.year));
    return {
      code: room.code,
      demo: room.demo,
      phase: room.phase,
      settings: room.settings,
      you: { id: player.id, name: player.name, color: player.color },
      players: [...room.players.values()]
        .sort((a, b) => Number(a.bot) - Number(b.bot) || a.order - b.order)
        .map((item) => this.playerView(room, item, player)),
      yourPhotos: [...room.photos.values()]
        .filter((item) => item.ownerId === player.id)
        .map((item) => this.yourPhoto(item, player)),
      canControl: this.canControl(room, player),
      inThisGame: room.phase === 'lobby' ? humans.some((item) => item.id === player.id) : room.activeIds.includes(player.id),
      playablePhotos: room.photos.size,
      plannedRounds: planned,
      minYear: span.minYear,
      maxYear: span.maxYear,
      serverNow: now,
      round:
        room.phase === 'round' && photo
          ? {
              index: room.roundIndex + 1,
              total: room.deck.length,
              photoUrl: this.photoUrl(photo, player),
              endsAt: room.roundEndsAt,
              youAreOwner: photo.ownerId === player.id,
              youShouldGuess: guessers.includes(player.id),
              lockedIds: guessers.filter((id) => room.guesses.has(id)),
              guesserIds: guessers,
              ownerOptions: this.ownerOptions(room),
              yourGuess,
              yourDraft: room.drafts.get(player.id) ?? null,
            }
          : null,
      reveal:
        room.phase === 'reveal' && room.reveal
          ? {
              index: room.reveal.index,
              total: room.deck.length,
              photoUrl: this.photoUrl(room.photos.get(room.reveal.photoId) ?? photo!, player),
              truth: room.reveal.truth,
              guesses: room.reveal.guesses,
              leaderboard: board,
              lastRound: room.roundIndex + 1 >= room.deck.length,
              revealedAt: room.revealAt ?? now,
            }
          : null,
      final:
        room.phase === 'final'
          ? {
              standings: board,
              closestPlace: highlights?.place ?? null,
              closestTime: highlights?.time ?? null,
              memories: this.memories(room, player),
              awards: this.awards(room),
              credits: room.demo ? room.credits : [],
            }
          : null,
    };
  }

  private playerView(room: Room, item: Member, you: Member): PlayerView {
    return {
      id: item.id,
      name: item.name,
      score: item.score,
      connected: item.connected || item.bot,
      photoCount: [...room.photos.values()].filter((photo) => photo.ownerId === item.id).length,
      isHost: item.id === room.hostId,
      isYou: item.id === you.id,
      isBot: item.bot,
      color: item.color,
      activity: item.activity,
    };
  }

  private ownerOptions(room: Room) {
    if (!room.settings.guessOwner) return [];
    const ids = new Set<string>();
    for (const id of room.deck) {
      const photo = room.photos.get(id);
      if (photo) ids.add(photo.ownerId);
    }
    return [...ids].map((id) => {
      const player = room.players.get(id);
      return { id, name: player?.name ?? 'Unknown', color: player?.color ?? BOT_COLOR };
    });
  }

  private yourPhoto(photo: StoredPhoto, player: Member): YourPhoto {
    return { id: photo.id, url: this.photoUrl(photo, player), ...photo.meta };
  }

  private photoUrl(photo: StoredPhoto, player: Member): string {
    return `/api/photos/${photo.id}?t=${encodeURIComponent(player.token)}`;
  }

  private blankGuess(player: Member): GuessView {
    return {
      playerId: player.id,
      name: player.name,
      color: player.color,
      submitted: false,
      lat: null,
      lng: null,
      year: null,
      month: null,
      day: null,
      hour: null,
      minute: null,
      ownerGuessId: null,
      ownerGuessName: null,
      distanceKm: null,
      yearDiff: null,
      dayDiff: null,
      minuteDiff: null,
      locationPoints: 0,
      timePoints: 0,
      ownerPoints: 0,
      total: 0,
    };
  }

  private memories(room: Room, player: Member): MemoryRound[] {
    return room.history.map((round) => {
      const photo = room.photos.get(round.photoId);
      let closestKm: number | null = null;
      let closestName: string | null = null;
      for (const guess of round.guesses) {
        if (guess.distanceKm == null) continue;
        if (closestKm == null || guess.distanceKm < closestKm) {
          closestKm = guess.distanceKm;
          closestName = guess.name;
        }
      }
      return {
        index: round.index,
        photoUrl: photo ? this.photoUrl(photo, player) : '',
        placeName: round.truth.placeName,
        year: round.truth.year,
        month: round.truth.month,
        day: round.truth.day,
        hour: round.truth.hour,
        minute: round.truth.minute,
        ownerName: round.truth.ownerName,
        ownerColor: round.truth.ownerColor,
        closestKm,
        closestName,
      };
    });
  }

  private awards(room: Room): Award[] {
    const awards: Award[] = [];
    const standings = this.standings(room);
    const leader = standings[0];
    if (leader && leader.score > 0) {
      awards.push({
        id: 'sharpest',
        title: 'Sharpest Eye',
        playerId: leader.id,
        name: leader.name,
        color: leader.color,
        detail: `${leader.score.toLocaleString('en-US')} points`,
      });
    }
    const place = this.highlights(room).place;
    if (place) {
      awards.push({
        id: 'closest-pin',
        title: 'Closest Pin',
        playerId: place.playerId,
        name: place.name,
        color: place.color,
        detail: `${place.distanceKm < 1 ? 'On the spot' : `${formatDistance(place.distanceKm)} off`} · round ${place.roundIndex}`,
      });
    }
    const time = this.highlights(room).time;
    if (time) {
      awards.push({
        id: 'time-traveler',
        title: 'Time Traveler',
        playerId: time.playerId,
        name: time.name,
        color: time.color,
        detail: `Round ${time.roundIndex}`,
      });
    }
    return awards;
  }

  private insertPhoto(room: Room, owner: Member, buffer: Buffer, meta: PhotoMeta, hash = photoHash(buffer)): StoredPhoto {
    const photo: StoredPhoto = {
      id: randomBytes(12).toString('hex'),
      roomCode: room.code,
      ownerId: owner.id,
      buffer,
      hash,
      meta,
    };
    room.photos.set(photo.id, photo);
    this.photoIndex.set(photo.id, photo);
    return photo;
  }

  private addBot(room: Room, name: string): Member {
    const bot = this.makeMember(room.code, name, true);
    bot.order = room.seq++;
    bot.connected = true;
    bot.everConnected = true;
    bot.color = BOT_COLOR;
    room.players.set(bot.id, bot);
    return bot;
  }

  private makeMember(roomCode: string, name: string, bot: boolean): Member {
    return {
      id: randomBytes(8).toString('hex'),
      token: randomBytes(24).toString('hex'),
      roomCode,
      name,
      connected: false,
      everConnected: false,
      score: 0,
      bot,
      color: PLAYER_COLORS[0],
      order: 0,
      activity: null,
      socket: null,
      reactAt: [],
    };
  }

  private takeColor(room: Room): string {
    const used = new Set([...room.players.values()].map((player) => player.color));
    return PLAYER_COLORS.find((color) => !used.has(color)) ?? PLAYER_COLORS[room.players.size % PLAYER_COLORS.length];
  }

  private auth(codeValue: string, token: string): { room: Room; player: Member } {
    assertToken(token);
    let code = '';
    try {
      code = normalizeCode(codeValue);
    } catch {
      throw new GameError(401, 'Missing session.');
    }
    const room = this.rooms.get(code);
    if (!room) throw new GameError(401, 'That room is no longer open.');
    const player = [...room.players.values()].find((item) => item.token === token && !item.bot);
    if (!player) throw new GameError(401, 'Missing session.');
    return { room, player };
  }

  private must(code: string): Room {
    const room = this.rooms.get(code);
    if (!room) throw new GameError(404, 'That room code doesn’t exist.');
    return room;
  }

  private touchPresence(room: Room) {
    const anyone = [...room.players.values()].some((player) => !player.bot && player.connected);
    room.emptySince = anyone ? null : (room.emptySince ?? Date.now());
  }

  sweep(now = Date.now()) {
    const cutoff = now - EMPTY_ROOM_MS;
    for (const room of [...this.rooms.values()]) {
      if (room.emptySince != null && room.emptySince < cutoff) this.deleteRoom(room);
    }
  }

  private deleteRoom(room: Room) {
    this.clearTimers(room);
    for (const photo of room.photos.values()) this.photoIndex.delete(photo.id);
    this.rooms.delete(room.code);
  }

  private broadcast(room: Room) {
    const now = Date.now();
    for (const player of room.players.values()) {
      const socket = player.socket;
      if (!socket || socket.readyState !== 1) continue;
      try {
        socket.send(JSON.stringify({ type: 'state', state: this.view(room, player, now) }));
      } catch {
        // Close handler marks the player disconnected.
      }
    }
  }
}
