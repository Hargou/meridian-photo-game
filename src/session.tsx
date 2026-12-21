import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ClientState, PhotoMeta, ReactionEvent, SessionInfo, Settings, YourPhoto } from '../shared/types';
import { REACTION_EMOJIS } from '../shared/types';
import { api } from './lib/api';

const SESSION_KEY = 'meridian.session';
const NAME_KEY = 'meridian.name';

interface Toast {
  id: number;
  text: string;
}

interface SessionApi {
  status: 'home' | 'connecting' | 'live' | 'reconnecting';
  state: ClientState | null;
  serverOffset: number;
  initialCode: string;
  savedName: string;
  toasts: Toast[];
  reactions: ReactionEvent[];
  toast: (text: string) => void;
  react: (emoji: string) => void;
  createRoom: (name: string, settings?: Settings) => Promise<void>;
  joinRoom: (code: string, name: string) => Promise<void>;
  startDemo: (name: string) => Promise<void>;
  leave: () => void;
  send: (message: object) => void;
  uploadPhoto: (blob: Blob, meta: PhotoMeta, confirmNullIsland?: boolean) => Promise<YourPhoto>;
  updatePhoto: (id: string, meta: PhotoMeta, confirmNullIsland?: boolean) => Promise<YourPhoto>;
  removePhoto: (id: string) => Promise<void>;
}

const Ctx = createContext<SessionApi | null>(null);

function loadSession(): SessionInfo | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SessionInfo;
    if (!parsed?.code || !parsed.token) return null;
    return parsed;
  } catch {
    return null;
  }
}

function titleFor(state: ClientState): string {
  if (state.phase === 'round' && state.round) return `Round ${state.round.index} · Meridian`;
  if (state.phase === 'reveal') return `Reveal · Meridian`;
  if (state.phase === 'final') return `Results · Meridian`;
  return `Room ${state.code} · Meridian`;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const initialCode = useMemo(() => new URLSearchParams(location.search).get('room')?.toUpperCase() ?? '', []);
  const [savedName, setSavedName] = useState(() => localStorage.getItem(NAME_KEY) ?? '');
  const [status, setStatus] = useState<SessionApi['status']>('home');
  const [state, setState] = useState<ClientState | null>(null);
  const [serverOffset, setServerOffset] = useState(0);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [reactions, setReactions] = useState<ReactionEvent[]>([]);
  const sessionRef = useRef<SessionInfo | null>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const stopRef = useRef(false);
  const attemptRef = useRef(0);
  const retryRef = useRef<number | null>(null);
  const busyRef = useRef(false);
  const beatRef = useRef<number | null>(null);
  const heardRef = useRef(Date.now());
  const queueRef = useRef<object[]>([]);
  const liveRef = useRef(false);

  const transmit = useCallback((message: object) => {
    const socket = socketRef.current;
    if (liveRef.current && socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(message));
      return;
    }
    if (!sessionRef.current || stopRef.current) return;
    const type = 'type' in message ? String((message as { type?: unknown }).type ?? '') : '';
    if (type === 'draft') queueRef.current = queueRef.current.filter((item) => !('type' in item) || (item as { type?: unknown }).type !== 'draft');
    if (queueRef.current.length < 24) queueRef.current.push(message);
  }, []);

  const toast = useCallback((text: string) => {
    const id = Date.now() + Math.random();
    setToasts((current) => [...current.slice(-3), { id, text }]);
    window.setTimeout(() => setToasts((current) => current.filter((item) => item.id !== id)), 3400);
  }, []);

  const leave = useCallback((updateHistory = true) => {
    stopRef.current = true;
    liveRef.current = false;
    queueRef.current = [];
    if (retryRef.current) window.clearTimeout(retryRef.current);
    if (beatRef.current) window.clearInterval(beatRef.current);
    socketRef.current?.close();
    socketRef.current = null;
    sessionRef.current = null;
    localStorage.removeItem(SESSION_KEY);
    setState(null);
    setStatus('home');
    document.title = 'Meridian';
    if (updateHistory) history.pushState({}, '', '/');
  }, []);

  const openSocket = useCallback(() => {
    const session = sessionRef.current;
    if (!session || stopRef.current) return;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(`${proto}//${location.host}/ws`);
    const previous = socketRef.current;
    socketRef.current = socket;
    liveRef.current = false;
    if (previous && previous !== socket && previous.readyState < WebSocket.CLOSING) previous.close();
    socket.onopen = () => {
      if (socketRef.current !== socket) return;
      attemptRef.current = 0;
      heardRef.current = Date.now();
      socket.send(JSON.stringify({ type: 'hello', code: session.code, token: session.token }));
      if (beatRef.current) window.clearInterval(beatRef.current);
      beatRef.current = window.setInterval(() => {
        if (socket.readyState !== WebSocket.OPEN) return;
        if (Date.now() - heardRef.current > 45_000) {
          socket.close();
          return;
        }
        socket.send(JSON.stringify({ type: 'ping' }));
      }, 15_000);
    };
    socket.onmessage = (event) => {
      if (socketRef.current !== socket) return;
      heardRef.current = Date.now();
      let message: { type?: string; state?: ClientState; message?: string; serverNow?: number; reaction?: ReactionEvent };
      try {
        message = JSON.parse(String(event.data)) as typeof message;
      } catch {
        return;
      }
      if (message.type === 'state' && message.state) {
        setState(message.state);
        setServerOffset(message.state.serverNow - Date.now());
        setStatus('live');
        liveRef.current = true;
        const pending = queueRef.current;
        queueRef.current = [];
        for (const item of pending) {
          if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(item));
        }
        document.title = titleFor(message.state);
        const theme = document.querySelector('meta[name="theme-color"]');
        theme?.setAttribute('content', message.state.phase === 'round' ? '#14120e' : '#efeae0');
      } else if (message.type === 'pong' && typeof message.serverNow === 'number') {
        setServerOffset(message.serverNow - Date.now());
      } else if (message.type === 'reaction' && message.reaction && REACTION_EMOJIS.includes(message.reaction.emoji)) {
        const reaction = message.reaction;
        setReactions((current) => [...current.slice(-11), reaction]);
        window.setTimeout(() => setReactions((current) => current.filter((item) => item.id !== reaction.id)), 2600);
      } else if (message.type === 'error' && message.message) {
        toast(message.message);
      }
    };
    socket.onclose = (event) => {
      if (socketRef.current !== socket) return;
      liveRef.current = false;
      if (beatRef.current) window.clearInterval(beatRef.current);
      beatRef.current = null;
      if (stopRef.current || event.code === 4001) return;
      if (event.code === 4000 || event.code === 4004) {
        queueRef.current = [];
        localStorage.removeItem(SESSION_KEY);
        sessionRef.current = null;
        setState(null);
        setStatus('home');
        document.title = 'Meridian';
        history.pushState({}, '', '/');
        return;
      }
      setStatus((current) => (current === 'home' ? current : 'reconnecting'));
      const delay = Math.min(8000, 400 * 2 ** attemptRef.current);
      attemptRef.current += 1;
      retryRef.current = window.setTimeout(openSocket, delay);
    };
  }, [toast]);

  useEffect(() => {
    const wake = () => {
      if (document.visibilityState === 'hidden' || stopRef.current || !sessionRef.current) return;
      const socket = socketRef.current;
      if (!socket || socket.readyState === WebSocket.CLOSED || socket.readyState === WebSocket.CLOSING) {
        if (retryRef.current) window.clearTimeout(retryRef.current);
        setStatus((current) => (current === 'home' ? current : 'reconnecting'));
        openSocket();
        return;
      }
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'ping' }));
    };
    const drop = () => {
      if (stopRef.current || !sessionRef.current) return;
      setStatus((current) => (current === 'home' ? current : 'reconnecting'));
      socketRef.current?.close();
    };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', wake);
    window.addEventListener('offline', drop);
    window.addEventListener('pageshow', wake);
    return () => {
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', wake);
      window.removeEventListener('offline', drop);
      window.removeEventListener('pageshow', wake);
    };
  }, [openSocket]);

  const connect = useCallback(
    (session: SessionInfo) => {
      stopRef.current = false;
      sessionRef.current = session;
      localStorage.setItem(SESSION_KEY, JSON.stringify(session));
      localStorage.setItem(NAME_KEY, session.name);
      setSavedName(session.name);
      const url = `/?room=${session.code}`;
      if (location.search !== `?room=${session.code}`) history.pushState({}, '', url);
      setStatus('connecting');
      openSocket();
    },
    [openSocket],
  );

  useEffect(() => {
    const room = new URLSearchParams(location.search).get('room')?.toUpperCase() ?? '';
    const saved = loadSession();
    if (saved && room && saved.code === room) connect(saved);
    const onPop = () => {
      if (!new URLSearchParams(location.search).get('room')) leave(false);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [connect, leave]);

  async function enter(run: () => Promise<SessionInfo>) {
    if (busyRef.current) return;
    busyRef.current = true;
    setStatus('connecting');
    try {
      connect(await run());
    } catch (error) {
      setStatus('home');
      throw error;
    } finally {
      busyRef.current = false;
    }
  }

  const apiValue = useMemo<SessionApi>(
    () => ({
      status,
      state,
      serverOffset,
      initialCode,
      savedName,
      toasts,
      reactions,
      toast,
      react: (emoji) => transmit({ type: 'react', emoji }),
      createRoom: (name, settings) => enter(() => api.createRoom(name, settings)),
      joinRoom: (code, name) => enter(() => api.joinRoom(code, name)),
      startDemo: (name) => enter(() => api.startDemo(name || 'Guest')),
      leave: () => leave(true),
      send: (message) => transmit(message),
      uploadPhoto: async (blob, meta, confirmNullIsland = false) => {
        const session = sessionRef.current;
        if (!session) throw new Error('Rejoin the room and try that photo again.');
        const result = await api.uploadPhoto(session.code, session.token, blob, meta, confirmNullIsland);
        return result.photo;
      },
      updatePhoto: async (id, meta, confirmNullIsland = false) => {
        const session = sessionRef.current;
        if (!session) throw new Error('Rejoin the room and try that again.');
        const result = await api.updatePhoto(session.code, session.token, id, meta, confirmNullIsland);
        return result.photo;
      },
      removePhoto: async (id) => {
        const session = sessionRef.current;
        if (!session) return;
        await api.removePhoto(session.code, session.token, id);
      },
    }),
    [status, state, serverOffset, initialCode, savedName, toasts, reactions, toast, leave, connect, transmit],
  );

  return <Ctx.Provider value={apiValue}>{children}</Ctx.Provider>;
}

export function useSession(): SessionApi {
  const value = useContext(Ctx);
  if (!value) throw new Error('Session missing');
  return value;
}
