export type Phase = 'lobby' | 'round' | 'reveal' | 'final';
export type RoundSetting = 5 | 8 | 10 | 'all';
/** 0 turns the countdown off. Any other value is the round length in whole seconds. */
export type TimerSetting = number;

export const TIMER_MIN_SEC = 5;
export const TIMER_MAX_SEC = 600;
export const TIMER_PRESETS = [30, 45, 60, 90, 120, 180] as const;
export const REACTION_EMOJIS = ['🔥', '😂', '🤯', '❤️', '👏'] as const;
export type ReactionEmoji = (typeof REACTION_EMOJIS)[number];

export interface Settings {
  rounds: RoundSetting;
  timerSec: TimerSetting;
  guessOwner: boolean;
}

export interface PhotoMeta {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  lat: number;
  lng: number;
  placeName: string;
}

export interface YourPhoto extends PhotoMeta {
  id: string;
  url: string;
}

export interface PlayerView {
  id: string;
  name: string;
  score: number;
  connected: boolean;
  photoCount: number;
  isHost: boolean;
  isYou: boolean;
  isBot: boolean;
  color: string;
  activity: string | null;
}

export interface GuessView {
  playerId: string;
  name: string;
  color: string;
  submitted: boolean;
  lat: number | null;
  lng: number | null;
  year: number | null;
  month: number | null;
  day: number | null;
  hour: number | null;
  minute: number | null;
  ownerGuessId: string | null;
  ownerGuessName: string | null;
  distanceKm: number | null;
  yearDiff: number | null;
  dayDiff: number | null;
  minuteDiff: number | null;
  locationPoints: number;
  timePoints: number;
  ownerPoints: number;
  total: number;
}

export interface RevealTruth {
  lat: number;
  lng: number;
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  placeName: string;
  ownerId: string;
  ownerName: string;
  ownerColor: string;
}

export interface Standing {
  id: string;
  name: string;
  score: number;
  color: string;
  rank: number;
}

export interface Credit {
  title: string;
  author: string;
  license: string;
  source: string;
}

export interface ClientState {
  code: string;
  demo: boolean;
  phase: Phase;
  settings: Settings;
  you: { id: string; name: string; color: string };
  players: PlayerView[];
  yourPhotos: YourPhoto[];
  canControl: boolean;
  inThisGame: boolean;
  playablePhotos: number;
  plannedRounds: number;
  /** Earliest photo year in the room bin. A fixed floor only when the bin is empty. */
  minYear: number;
  /** At least the current year, and at least the newest photo year. */
  maxYear: number;
  serverNow: number;
  round: null | {
    index: number;
    total: number;
    photoUrl: string;
    endsAt: number | null;
    youAreOwner: boolean;
    youShouldGuess: boolean;
    lockedIds: string[];
    guesserIds: string[];
    ownerOptions: { id: string; name: string; color: string }[];
    yourGuess: null | DraftInput;
    yourDraft: null | DraftInput;
  };
  reveal: null | {
    index: number;
    total: number;
    photoUrl: string;
    truth: RevealTruth;
    guesses: GuessView[];
    leaderboard: Standing[];
    lastRound: boolean;
    revealedAt: number;
  };
  final: null | {
    standings: Standing[];
    closestPlace: null | {
      playerId: string;
      name: string;
      color: string;
      roundIndex: number;
      distanceKm: number;
    };
    closestTime: null | {
      playerId: string;
      name: string;
      color: string;
      roundIndex: number;
      yearDiff: number;
      dayDiff: number;
      minuteDiff: number;
    };
    memories: MemoryRound[];
    awards: Award[];
    credits: Credit[];
  };
}

export interface MemoryRound {
  index: number;
  photoUrl: string;
  placeName: string;
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  ownerName: string;
  ownerColor: string;
  closestKm: number | null;
  closestName: string | null;
}

export interface Award {
  id: 'sharpest' | 'closest-pin' | 'time-traveler';
  title: string;
  playerId: string;
  name: string;
  color: string;
  detail: string;
}

export interface ReactionEvent {
  id: string;
  emoji: ReactionEmoji;
  playerId: string;
  name: string;
  color: string;
  at: number;
}

export interface GuessInput {
  lat: number;
  lng: number;
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  ownerId: string | null;
}

/** A live guess. Null fields were never touched, so they must not be scored. */
export interface DraftInput {
  lat: number | null;
  lng: number | null;
  year: number | null;
  month: number | null;
  day: number | null;
  hour: number | null;
  minute: number | null;
  ownerId: string | null;
}

export interface SessionInfo {
  code: string;
  token: string;
  playerId: string;
  name: string;
}

export const PLAYER_COLORS = [
  '#c8372d',
  '#1f7a4d',
  '#1f4e89',
  '#8a4b12',
  '#5c3d8a',
  '#0f6e78',
  '#a12f55',
  '#3d681f',
  '#9a3d6a',
  '#2c4a3e',
  '#8a3d2f',
  '#243044',
  '#6d4c1a',
  '#1d4d6e',
  '#6b2d46',
  '#345c3a',
  '#4a3f72',
  '#7a3b1e',
  '#1e5550',
  '#5a3a22',
  '#2f3d5c',
  '#7d2e2e',
  '#3e5528',
  '#4c3b55',
];
