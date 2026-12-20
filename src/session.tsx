import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ClientState, PhotoMeta, SessionInfo, Settings, YourPhoto } from '../shared/types';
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
  toast: (text: string) => void;
  createRoom: (name: string, settings?: Settings) => Promise<void>;
  joinRoom: (code: string, name: string) => Promise<void>;
  startDemo: (name: string) => Promise<void>;
  leave: () => void;
  send: (message: object) => void;
  uploadPhoto: (blob: Blob, meta: PhotoMeta) => Promise<YourPhoto>;
  updatePhoto: (id: string, meta: PhotoMeta) => Promise<YourPhoto>;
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
  const sessionRef = useRef<SessionInfo | null>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const stopRef = useRef(false);
  const attemptRef = useRef(0);
  const retryRef = useRef<number | null>(null);
  const busyRef = useRef(false);

  const toast = useCallback((text: string) => {
    const id = Date.now() + Math.random();
    setToasts((current) => [...current.slice(-3), { id, text }]);
    window.setTimeout(() => setToasts((current) => current.filter((item) => item.id !== id)), 3400);
  }, []);

  const leave = useCallback((updateHistory = true) => {
    stopRef.current = true;
    if (retryRef.current) window.clearTimeout(retryRef.current);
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
    socketRef.current = socket;
    socket.onopen = () => {
      attemptRef.current = 0;
      socket.send(JSON.stringify({ type: 'hello', code: session.code, token: session.token }));
    };
    socket.onmessage = (event) => {
      const message = JSON.parse(String(event.data)) as { type?: string; state?: ClientState; message?: string };
      if (message.type === 'state' && message.state) {
        setState(message.state);
        setServerOffset(message.state.serverNow - Date.now());
        setStatus('live');
        document.title = titleFor(message.state);
        const theme = document.querySelector('meta[name="theme-color"]');
        theme?.setAttribute('content', message.state.phase === 'round' ? '#14120e' : '#efeae0');
      } else if (message.type === 'error' && message.message) {
        toast(message.message);
      }
    };
    socket.onclose = (event) => {
      if (socketRef.current !== socket) return;
      if (stopRef.current || event.code === 4001) return;
      if (event.code === 4000 || event.code === 4004) {
        localStorage.removeItem(SESSION_KEY);
        sessionRef.current = null;
        setState(null);
        setStatus('home');
        document.title = 'Meridian';
        history.pushState({}, '', '/');
        return;
      }
      setStatus((current) => (current === 'home' ? current : 'reconnecting'));
      const delay = Math.min(4000, 400 * 2 ** attemptRef.current);
      attemptRef.current += 1;
      retryRef.current = window.setTimeout(openSocket, delay);
    };
  }, [toast]);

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
      toast,
      createRoom: (name, settings) => enter(() => api.createRoom(name, settings)),
      joinRoom: (code, name) => enter(() => api.joinRoom(code, name)),
      startDemo: (name) => enter(() => api.startDemo(name || 'Guest')),
      leave: () => leave(true),
      send: (message) => {
        const socket = socketRef.current;
        if (socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
      },
      uploadPhoto: async (blob, meta) => {
        const session = sessionRef.current;
        if (!session) throw new Error('Rejoin the room and try that photo again.');
        const result = await api.uploadPhoto(session.code, session.token, blob, meta);
        return result.photo;
      },
      updatePhoto: async (id, meta) => {
        const session = sessionRef.current;
        if (!session) throw new Error('Rejoin the room and try that again.');
        const result = await api.updatePhoto(session.code, session.token, id, meta);
        return result.photo;
      },
      removePhoto: async (id) => {
        const session = sessionRef.current;
        if (!session) return;
        await api.removePhoto(session.code, session.token, id);
      },
    }),
    [status, state, serverOffset, initialCode, savedName, toasts, toast, leave, connect],
  );

  return <Ctx.Provider value={apiValue}>{children}</Ctx.Provider>;
}

export function useSession(): SessionApi {
  const value = useContext(Ctx);
  if (!value) throw new Error('Session missing');
  return value;
}
