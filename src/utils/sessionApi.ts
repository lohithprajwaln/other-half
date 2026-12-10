import type {BoothSession, FilterId} from '../types/booth';

const LOCAL_PREFIX = 'other_half_session_';

function saveLocalSession(session: BoothSession): void {
  try {
    localStorage.setItem(`${LOCAL_PREFIX}${session.id}`, JSON.stringify(session));
  } catch {
    // Ignore storage quota errors
  }
}

function loadLocalSession(id: string): BoothSession | null {
  try {
    const raw = localStorage.getItem(`${LOCAL_PREFIX}${id}`);
    if (!raw) return null;
    return JSON.parse(raw) as BoothSession;
  } catch {
    return null;
  }
}

export async function createBoothSession(
  leftPhotos: string[],
  filterId: FilterId,
): Promise<{session: BoothSession; shareUrl: string}> {
  try {
    const res = await fetch('/api/sessions', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({leftPhotos, filterId}),
    });
    if (res.ok) {
      const data = (await res.json()) as {id: string; session: BoothSession};
      saveLocalSession(data.session);
      const url = new URL(window.location.href);
      url.search = `?s=${encodeURIComponent(data.id)}`;
      url.hash = '';
      return {session: data.session, shareUrl: url.toString()};
    }
  } catch {
    // Fall back to local/hash persistence if offline
  }

  const fallbackId = Math.random().toString(36).slice(2, 10);
  const now = new Date().toISOString();
  const session: BoothSession = {
    id: fallbackId,
    leftPhotos,
    rightPhotos: null,
    filterId,
    createdAt: now,
    updatedAt: now,
  };
  saveLocalSession(session);

  const url = new URL(window.location.href);
  url.search = `?s=${encodeURIComponent(fallbackId)}`;
  try {
    const encoded = btoa(
      unescape(encodeURIComponent(JSON.stringify({leftPhotos, filterId}))),
    );
    url.hash = `p=${encoded}`;
  } catch {
    url.hash = '';
  }

  return {session, shareUrl: url.toString()};
}

export async function fetchBoothSession(
  id: string,
): Promise<BoothSession | null> {
  try {
    const res = await fetch(`/api/sessions/${encodeURIComponent(id)}`);
    if (res.ok) {
      const data = (await res.json()) as {session: BoothSession};
      saveLocalSession(data.session);
      return data.session;
    }
  } catch {
    // Fall back to local cache
  }

  const local = loadLocalSession(id);
  if (local) return local;

  if (window.location.hash.startsWith('#p=')) {
    try {
      const raw = window.location.hash.slice(3);
      const parsed = JSON.parse(decodeURIComponent(escape(atob(raw)))) as
        | string[]
        | {leftPhotos?: string[]; filterId?: FilterId};
      const photos = Array.isArray(parsed) ? parsed : parsed.leftPhotos;
      const filterId = Array.isArray(parsed) ? 'noir' : parsed.filterId ?? 'noir';
      if (Array.isArray(photos) && photos.length === 4) {
        const now = new Date().toISOString();
        return {
          id,
          leftPhotos: photos,
          rightPhotos: null,
          filterId,
          createdAt: now,
          updatedAt: now,
        };
      }
    } catch {
      return null;
    }
  }

  return null;
}

export async function completeBoothSession(
  id: string,
  rightPhotos: string[],
  leftPhotos: string[],
  filterId: FilterId,
): Promise<BoothSession> {
  try {
    const res = await fetch(`/api/sessions/${encodeURIComponent(id)}/complete`, {
      method: 'PUT',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({rightPhotos, filterId}),
    });
    if (res.ok) {
      const data = (await res.json()) as {session: BoothSession};
      saveLocalSession(data.session);
      return data.session;
    }
  } catch {
    // Fallback local save
  }

  const now = new Date().toISOString();
  const local: BoothSession = {
    id,
    leftPhotos,
    rightPhotos,
    filterId,
    createdAt: now,
    updatedAt: now,
  };
  saveLocalSession(local);
  return local;
}
