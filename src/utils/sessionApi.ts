import type {BoothSession, FilterId} from '../types/booth';
import {compressPhotoForShare} from './photoStrip';

export type SyncMode = 'supabase' | 'backend' | 'local';

const LOCAL_PREFIX = 'other_half_session_';
const WINDOW_NAME_PREFIX = 'OTHER_HALF_SESSIONS:';
const ALPHANUM =
  'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';

function cleanEnv(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/^["']|["']$/g, '');
}

const SUPABASE_URL = cleanEnv(
  import.meta.env.VITE_SUPABASE_URL || import.meta.env.NEXT_PUBLIC_SUPABASE_URL,
).replace(/\/+$/, '');

const SUPABASE_KEY = cleanEnv(
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
    import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    import.meta.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    import.meta.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    import.meta.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY,
);

function hasSupabaseConfig(): boolean {
  return Boolean(SUPABASE_URL && SUPABASE_KEY);
}

export function generateShortSessionId(length = 7): string {
  let out = '';
  const alphabetLen = ALPHANUM.length;
  const maxValidByte = 256 - (256 % alphabetLen);
  const cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;

  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const buf = new Uint8Array(length * 2);
    while (out.length < length) {
      cryptoObj.getRandomValues(buf);
      for (let i = 0; i < buf.length && out.length < length; i++) {
        const byte = buf[i];
        if (byte < maxValidByte) {
          out += ALPHANUM[byte % alphabetLen];
        }
      }
    }
    return out;
  }

  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
    return cryptoObj.randomUUID().replace(/-/g, '').slice(0, length);
  }

  // Deterministic timestamp/counter fallback if Web Crypto is unavailable
  const fallback = Date.now().toString(36).toUpperCase();
  return fallback.padStart(length, 'X').slice(-length);
}

export function buildShortShareUrl(
  id: string,
  options?: {view?: 'final'},
): string {
  try {
    const url = new URL('/', window.location.origin);
    url.searchParams.set('s', id);
    if (options?.view === 'final') {
      url.searchParams.set('view', 'final');
    }
    url.hash = '';
    return url.toString();
  } catch {
    const viewSuffix = options?.view === 'final' ? '&view=final' : '';
    return `/?s=${encodeURIComponent(id)}${viewSuffix}`;
  }
}

export function extractSessionIdFromUrl(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get('session') || params.get('s');
    if (fromQuery && fromQuery.trim()) {
      return fromQuery.trim();
    }

    const hash = window.location.hash;
    if (hash.startsWith('#session=')) {
      return decodeURIComponent(hash.slice('#session='.length)).trim() || null;
    }
    if (hash.startsWith('#s=')) {
      const raw = hash.slice('#s='.length).split('&')[0];
      return decodeURIComponent(raw).trim() || null;
    }
  } catch {
    // Ignore malformed URL parameters
  }
  return null;
}

export function extractSessionViewFromUrl(): 'final' | null {
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('view') === 'final') return 'final';
    if (window.location.hash.includes('view=final')) return 'final';
  } catch {
    // Ignore malformed URL parameters
  }
  return null;
}

function buildSupabaseHeaders(
  extra: Record<string, string> = {},
): Record<string, string> {
  const headers: Record<string, string> = {
    apikey: SUPABASE_KEY,
    ...extra,
  };
  // Legacy anon JWT keys use Bearer; newer sb_publishable_ keys only need apikey
  if (SUPABASE_KEY.startsWith('eyJ')) {
    headers.Authorization = `Bearer ${SUPABASE_KEY}`;
  }
  return headers;
}

function saveWindowNameSession(session: BoothSession): void {
  try {
    let map: Record<string, BoothSession> = {};
    if (window.name.startsWith(WINDOW_NAME_PREFIX)) {
      map = JSON.parse(
        window.name.slice(WINDOW_NAME_PREFIX.length),
      ) as Record<string, BoothSession>;
    }
    map[session.id] = session;
    const trimmed = Object.fromEntries(Object.entries(map).slice(-5));
    window.name = WINDOW_NAME_PREFIX + JSON.stringify(trimmed);
  } catch {
    // Ignore window.name serialization errors
  }
}

function loadWindowNameSession(id: string): BoothSession | null {
  try {
    if (!window.name.startsWith(WINDOW_NAME_PREFIX)) return null;
    const map = JSON.parse(
      window.name.slice(WINDOW_NAME_PREFIX.length),
    ) as Record<string, BoothSession>;
    return map[id] ?? null;
  } catch {
    return null;
  }
}

function saveLocalSession(session: BoothSession): void {
  try {
    localStorage.setItem(`${LOCAL_PREFIX}${session.id}`, JSON.stringify(session));
  } catch {
    // Ignore storage quota errors
  }
  saveWindowNameSession(session);
}

function loadLocalSession(id: string): BoothSession | null {
  try {
    const raw = localStorage.getItem(`${LOCAL_PREFIX}${id}`);
    if (raw) return JSON.parse(raw) as BoothSession;
  } catch {
    // Continue to window.name fallback
  }
  return loadWindowNameSession(id);
}

async function createSupabaseSession(
  id: string,
  leftPhotos: string[],
  filterId: FilterId,
): Promise<{session: BoothSession | null; error?: string}> {
  if (!SUPABASE_URL || !SUPABASE_KEY) return {session: null};
  try {
    const now = new Date().toISOString();
    const record = {
      id,
      left_photos: leftPhotos,
      right_photos: null,
      filter_id: filterId,
      created_at: now,
      updated_at: now,
    };
    const res = await fetch(`${SUPABASE_URL}/rest/v1/booth_sessions`, {
      method: 'POST',
      headers: buildSupabaseHeaders({
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      }),
      body: JSON.stringify(record),
    });
    if (!res.ok) {
      let detail = res.statusText;
      try {
        const errJson = (await res.json()) as {
          message?: string;
          hint?: string;
        };
        detail = errJson.message || errJson.hint || detail;
      } catch {
        // Use statusText
      }
      return {session: null, error: `Supabase ${res.status}: ${detail}`};
    }
    return {
      session: {
        id,
        leftPhotos,
        rightPhotos: null,
        filterId,
        createdAt: now,
        updatedAt: now,
      },
    };
  } catch (err) {
    return {
      session: null,
      error:
        err instanceof Error
          ? `Supabase error: ${err.message}`
          : 'Supabase network request failed',
    };
  }
}

async function fetchSupabaseSession(id: string): Promise<BoothSession | null> {
  if (!SUPABASE_URL || !SUPABASE_KEY) return null;
  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/booth_sessions?id=eq.${encodeURIComponent(id)}&select=*`,
      {
        headers: buildSupabaseHeaders(),
      },
    );
    if (!res.ok) return null;
    const rows = (await res.json()) as Array<{
      id: string;
      left_photos: string[];
      right_photos: string[] | null;
      filter_id?: FilterId;
      created_at: string;
      updated_at: string;
    }>;
    const row = rows[0];
    if (!row || !Array.isArray(row.left_photos)) return null;
    return {
      id: row.id,
      leftPhotos: row.left_photos,
      rightPhotos: row.right_photos,
      filterId: row.filter_id ?? 'noir',
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  } catch {
    return null;
  }
}

async function completeSupabaseSession(
  id: string,
  rightPhotos: string[],
  filterId: FilterId,
): Promise<boolean> {
  if (!SUPABASE_URL || !SUPABASE_KEY) return false;
  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/booth_sessions?id=eq.${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        headers: buildSupabaseHeaders({
          'Content-Type': 'application/json',
        }),
        body: JSON.stringify({
          right_photos: rightPhotos,
          filter_id: filterId,
          updated_at: new Date().toISOString(),
        }),
      },
    );
    return res.ok;
  } catch {
    return false;
  }
}

export async function createBoothSession(
  leftPhotos: string[],
  filterId: FilterId,
): Promise<{
  session: BoothSession;
  shareUrl: string;
  syncMode: SyncMode;
  syncError?: string;
}> {
  // Resize & compress each captured photo (max width 480px, JPEG quality 0.65)
  const compressed = await Promise.all(
    leftPhotos.map((src) => compressPhotoForShare(src, 480, 0.65)),
  );
  const shortId = generateShortSessionId(7);
  let syncError: string | undefined;

  // 1. Try Supabase if configured
  if (hasSupabaseConfig()) {
    const supaResult = await createSupabaseSession(
      shortId,
      compressed,
      filterId,
    );
    if (supaResult.session) {
      saveLocalSession(supaResult.session);
      return {
        session: supaResult.session,
        shareUrl: buildShortShareUrl(supaResult.session.id),
        syncMode: 'supabase',
      };
    }
    syncError = supaResult.error;
  }

  // 2. Try Express backend endpoint (/api/sessions)
  try {
    const res = await fetch('/api/sessions', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({id: shortId, leftPhotos: compressed, filterId}),
    });
    if (res.ok) {
      const data = (await res.json()) as {id: string; session: BoothSession};
      saveLocalSession(data.session);
      return {
        session: data.session,
        shareUrl: buildShortShareUrl(data.id),
        syncMode: 'backend',
      };
    }
  } catch {
    // Fall back to local cache
  }

  // 3. Local-only fallback (keeps URL short — never emits a giant base64 string)
  const now = new Date().toISOString();
  const localSession: BoothSession = {
    id: shortId,
    leftPhotos: compressed,
    rightPhotos: null,
    filterId,
    createdAt: now,
    updatedAt: now,
  };
  saveLocalSession(localSession);

  return {
    session: localSession,
    shareUrl: buildShortShareUrl(shortId),
    syncMode: 'local',
    syncError,
  };
}

export async function fetchBoothSession(
  id: string,
): Promise<{session: BoothSession; syncMode: SyncMode} | null> {
  if (hasSupabaseConfig()) {
    const supa = await fetchSupabaseSession(id);
    if (supa) {
      saveLocalSession(supa);
      return {session: supa, syncMode: 'supabase'};
    }
  }

  try {
    const res = await fetch(`/api/sessions/${encodeURIComponent(id)}`);
    if (res.ok) {
      const data = (await res.json()) as {session: BoothSession};
      saveLocalSession(data.session);
      return {session: data.session, syncMode: 'backend'};
    }
  } catch {
    // Continue to local fallback
  }

  const local = loadLocalSession(id);
  if (local) {
    return {session: local, syncMode: 'local'};
  }

  return null;
}

export async function completeBoothSession(
  id: string,
  rightPhotos: string[],
  leftPhotos: string[],
  filterId: FilterId,
): Promise<BoothSession> {
  const [compressedRight, compressedLeft] = await Promise.all([
    Promise.all(rightPhotos.map((src) => compressPhotoForShare(src, 480, 0.65))),
    Promise.all(leftPhotos.map((src) => compressPhotoForShare(src, 480, 0.65))),
  ]);

  if (hasSupabaseConfig()) {
    await completeSupabaseSession(id, compressedRight, filterId);
  }

  try {
    const res = await fetch(`/api/sessions/${encodeURIComponent(id)}/complete`, {
      method: 'PUT',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        leftPhotos: compressedLeft,
        rightPhotos: compressedRight,
        filterId,
      }),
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
    leftPhotos: compressedLeft,
    rightPhotos: compressedRight,
    filterId,
    createdAt: now,
    updatedAt: now,
  };
  saveLocalSession(local);
  return local;
}
