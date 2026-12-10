import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import {createServer as createViteServer} from 'vite';

interface BoothSession {
  id: string;
  leftPhotos: string[];
  rightPhotos: string[] | null;
  filterId: string;
  createdAt: string;
  updatedAt: string;
}

const VALID_FILTERS = new Set(['noir', 'vintage', 'y2k', 'sepia', 'natural']);
function sanitizeFilterId(value: unknown): string {
  return typeof value === 'string' && VALID_FILTERS.has(value) ? value : 'noir';
}

const PORT = Number(process.env.PORT || 3000);
const DATA_FILE = path.join(os.tmpdir(), 'other-half-sessions.json');
const MAX_PHOTO_LENGTH = 550_000;

const sessions = new Map<string, BoothSession>();

function loadSessionsFromDisk(): void {
  try {
    if (!fs.existsSync(DATA_FILE)) return;
    const raw = fs.readFileSync(DATA_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Record<string, BoothSession>;
    for (const [id, session] of Object.entries(parsed)) {
      if (session && Array.isArray(session.leftPhotos)) {
        sessions.set(id, {
          ...session,
          filterId: sanitizeFilterId(session.filterId),
        });
      }
    }
  } catch {
    // Ignore corrupt or missing cache file
  }
}

function saveSessionsToDisk(): void {
  try {
    const entries = Array.from(sessions.entries()).slice(-250);
    const obj = Object.fromEntries(entries);
    fs.writeFileSync(DATA_FILE, JSON.stringify(obj), 'utf-8');
  } catch {
    // Non-fatal if disk write fails
  }
}

function isValidPhotoArray(arr: unknown): arr is string[] {
  if (!Array.isArray(arr) || arr.length !== 4) return false;
  return arr.every(
    (item) =>
      typeof item === 'string' &&
      item.startsWith('data:image/') &&
      item.length <= MAX_PHOTO_LENGTH,
  );
}

const ALPHANUM =
  'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
function generateShortId(length = 7): string {
  let out = '';
  for (let i = 0; i < length; i++) {
    out += ALPHANUM[crypto.randomInt(0, ALPHANUM.length)];
  }
  return out;
}

loadSessionsFromDisk();

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({limit: '6mb'}));

  app.get('/api/health', (_req, res) => {
    res.json({ok: true});
  });

  app.post('/api/sessions', (req, res) => {
    const body = req.body as {
      id?: unknown;
      leftPhotos?: unknown;
      filterId?: unknown;
    };
    if (!isValidPhotoArray(body?.leftPhotos)) {
      res.status(400).json({error: 'Expected 4 valid image data URLs.'});
      return;
    }

    const requestedId =
      typeof body.id === 'string' && /^[A-Za-z0-9]{6,12}$/.test(body.id)
        ? body.id
        : null;
    const id =
      requestedId && !sessions.has(requestedId)
        ? requestedId
        : generateShortId(7);
    const now = new Date().toISOString();
    const session: BoothSession = {
      id,
      leftPhotos: body.leftPhotos,
      rightPhotos: null,
      filterId: sanitizeFilterId(body.filterId),
      createdAt: now,
      updatedAt: now,
    };
    sessions.set(id, session);
    saveSessionsToDisk();

    res.status(201).json({id, session});
  });

  app.get('/api/sessions/:id', (req, res) => {
    const id = req.params.id;
    const session = sessions.get(id);
    if (!session) {
      res.status(404).json({error: 'Booth session not found.'});
      return;
    }
    res.json({session});
  });

  app.put('/api/sessions/:id/complete', (req, res) => {
    const id = req.params.id;
    const existing = sessions.get(id);
    if (!existing) {
      res.status(404).json({error: 'Booth session not found.'});
      return;
    }
    const body = req.body as {
      leftPhotos?: unknown;
      rightPhotos?: unknown;
      filterId?: unknown;
    };
    if (!isValidPhotoArray(body?.rightPhotos)) {
      res.status(400).json({error: 'Expected 4 valid image data URLs.'});
      return;
    }
    if (isValidPhotoArray(body?.leftPhotos)) {
      existing.leftPhotos = body.leftPhotos;
    }
    existing.rightPhotos = body.rightPhotos;
    if (body.filterId) {
      existing.filterId = sanitizeFilterId(body.filterId);
    }
    existing.updatedAt = new Date().toISOString();
    sessions.set(id, existing);
    saveSessionsToDisk();

    res.json({session: existing});
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`other half server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
