import type { PhotoMeta, SessionInfo, Settings, YourPhoto } from '../../shared/types';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function request<T>(path: string, opts: { method?: string; token?: string; body?: unknown } = {}): Promise<T> {
  const response = await fetch(path, {
    method: opts.method ?? (opts.body ? 'POST' : 'GET'),
    headers: {
      ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!response.ok) {
    const message =
      data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
        ? data.error
        : 'Something went wrong.';
    throw new ApiError(response.status, message);
  }
  return data as T;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('Could not read that photo.'));
    reader.readAsDataURL(blob);
  });
}

export const api = {
  createRoom: (name: string, settings?: Settings) => request<SessionInfo>('/api/rooms', { body: { name, settings } }),
  joinRoom: (code: string, name: string) => request<SessionInfo>('/api/rooms/join', { body: { code, name } }),
  startDemo: (name: string) => request<SessionInfo>('/api/demo', { body: { name } }),
  geocode: (q: string) => request<{ results: { name: string; lat: number; lng: number }[] }>(`/api/geocode?q=${encodeURIComponent(q)}`),
  reverse: (lat: number, lng: number) => request<{ name: string }>(`/api/reverse?lat=${lat}&lng=${lng}`),
  async uploadPhoto(code: string, token: string, blob: Blob, meta: PhotoMeta, confirmNullIsland = false) {
    const imageBase64 = await blobToDataUrl(blob);
    return request<{ photo: YourPhoto }>(`/api/rooms/${code}/photos`, {
      token,
      body: { imageBase64, meta, confirmNullIsland },
    });
  },
  updatePhoto: (code: string, token: string, id: string, meta: PhotoMeta, confirmNullIsland = false) =>
    request<{ photo: YourPhoto }>(`/api/rooms/${code}/photos/${id}`, { method: 'PATCH', token, body: { meta, confirmNullIsland } }),
  removePhoto: (code: string, token: string, id: string) =>
    request<{ ok: boolean }>(`/api/rooms/${code}/photos/${id}`, { method: 'DELETE', token }),
};
