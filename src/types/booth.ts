export type BoothMode =
  | 'landing'
  | 'capturing-left'
  | 'capturing-together'
  | 'share-ready'
  | 'partner-waiting'
  | 'capturing-right'
  | 'printing'
  | 'final';

export type FilterId = 'noir' | 'vintage' | 'y2k' | 'sepia' | 'natural';

export interface FilterPreset {
  id: FilterId;
  label: string;
  shortLabel: string;
  cssFilter: string;
}

export const FILTER_PRESETS: readonly FilterPreset[] = [
  {
    id: 'noir',
    label: 'Classic Noir',
    shortLabel: 'NOIR',
    cssFilter: 'grayscale(100%) contrast(1.28) brightness(1.03)',
  },
  {
    id: 'vintage',
    label: 'Warm Vintage Film',
    shortLabel: 'WARM FILM',
    cssFilter: 'sepia(0.32) saturate(1.18) contrast(0.95) brightness(1.04)',
  },
  {
    id: 'y2k',
    label: 'Crisp Y2K Flash',
    shortLabel: 'Y2K FLASH',
    cssFilter: 'contrast(1.22) saturate(1.15) brightness(1.08)',
  },
  {
    id: 'sepia',
    label: 'Soft Dreamy Sepia',
    shortLabel: 'SEPIA',
    cssFilter: 'sepia(0.72) contrast(0.94) brightness(1.05) saturate(0.88)',
  },
  {
    id: 'natural',
    label: 'Natural Color',
    shortLabel: 'COLOR',
    cssFilter: 'none',
  },
] as const;

export function getFilterPreset(id: FilterId): FilterPreset {
  return FILTER_PRESETS.find((f) => f.id === id) ?? FILTER_PRESETS[0];
}

export interface BoothSession {
  id: string;
  leftPhotos: string[];
  rightPhotos: string[] | null;
  filterId?: FilterId;
  createdAt: string;
  updatedAt: string;
}

export const POSE_LYRICS: readonly string[] = [
  'LAST CHRISTMAS I GAVE U MY HEART',
  'BUT THE VERY NXT DAY U GAVE IT AWAY',
  'THIS YEAR TO SAVE ME FROM TEARS',
  'ILL GIVE IT TO SOMEONE SPECIAL',
] as const;

export const POSE_CUES: readonly string[] = [
  'Make half a heart at the center seam',
  'Playful shrug away from the center line',
  'Peace sign or cozy chin rest toward partner',
  'Point or cheer across into their frame',
] as const;

export const CELL_WIDTH = 400;
export const CELL_HEIGHT = 360;
export const DEFAULT_UPLOADED_AUDIO_URL =
  '/assets/aistudio/WhatsApp_Audio_2026-12-10_at_11.39.07_PM_b742f8d1.mpeg';
export const DEFAULT_UPLOADED_AUDIO_NAME = 'Last Christmas (Uploaded)';
