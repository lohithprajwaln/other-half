import {CELL_HEIGHT, CELL_WIDTH, type FilterId} from '../types/booth';

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v;
}

/**
 * Applies pixel-accurate filter rendering matching each live CSS preview filter
 * so exported PNG strips and 3D textures match what users see in the booth.
 */
function applyPixelFilter(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  filterId: FilterId,
): void {
  if (filterId === 'natural') return;

  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;

  for (let i = 0; i < data.length; i += 4) {
    let r = data[i];
    let g = data[i + 1];
    let b = data[i + 2];

    if (filterId === 'noir') {
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      let n = (lum / 255 - 0.5) * 1.28 + 0.52;
      n = Math.max(0, Math.min(1, n));
      const curved = n * n * (3 - 2 * n);
      const grain = (Math.random() - 0.5) * 8;
      const val = clampByte(curved * 255 + grain);
      r = val;
      g = val;
      b = clampByte(val - 2);
    } else if (filterId === 'vintage') {
      // Soft Kodak Gold warmth, faded matte blacks, cream highlights
      const grain = (Math.random() - 0.5) * 6;
      const sr = 0.393 * r + 0.769 * g + 0.189 * b;
      const sg = 0.349 * r + 0.686 * g + 0.168 * b;
      const sb = 0.272 * r + 0.534 * g + 0.131 * b;
      r = r * 0.68 + sr * 0.32;
      g = g * 0.68 + sg * 0.32;
      b = b * 0.68 + sb * 0.32;
      // Lift shadows slightly and warm highlights
      r = clampByte(r * 0.94 + 14 + grain);
      g = clampByte(g * 0.93 + 11 + grain);
      b = clampByte(b * 0.89 + 7 + grain);
    } else if (filterId === 'y2k') {
      // Cool crisp high-clarity flash pop
      const contrast = 1.22;
      r = ((r / 255 - 0.5) * contrast + 0.54) * 255;
      g = ((g / 255 - 0.5) * contrast + 0.545) * 255;
      b = ((b / 255 - 0.5) * contrast + 0.56) * 255;
      r = clampByte(r);
      g = clampByte(g);
      b = clampByte(b);
    } else if (filterId === 'sepia') {
      // Soft dreamy warm monochrome sepia
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const soft = (lum / 255 - 0.5) * 0.94 + 0.53;
      const base = Math.max(0, Math.min(1, soft)) * 255;
      r = clampByte(base * 1.07 + 8);
      g = clampByte(base * 0.97 + 4);
      b = clampByte(base * 0.82);
    }

    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
  }

  ctx.putImageData(imageData, 0, 0);
}

function drawCover(
  ctx: CanvasRenderingContext2D,
  source: HTMLVideoElement | HTMLImageElement,
  srcW: number,
  srcH: number,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  mirror: boolean,
): void {
  const targetRatio = dw / dh;
  const srcRatio = srcW / srcH;

  let sx = 0;
  let sy = 0;
  let sw = srcW;
  let sh = srcH;

  if (srcRatio > targetRatio) {
    sw = srcH * targetRatio;
    sx = (srcW - sw) / 2;
  } else {
    sh = srcW / targetRatio;
    sy = (srcH - sh) / 2;
  }

  ctx.save();
  if (mirror) {
    ctx.translate(dx + dw, dy);
    ctx.scale(-1, 1);
    ctx.drawImage(source, sx, sy, sw, sh, 0, 0, dw, dh);
  } else {
    ctx.drawImage(source, sx, sy, sw, sh, dx, dy, dw, dh);
  }
  ctx.restore();
}

/**
 * Resizes and compresses a photo data URL to maxWidth (default 480px) at JPEG 0.65
 * so cross-device share payloads stay lightweight and fast.
 */
export async function compressPhotoForShare(
  dataUrl: string,
  maxWidth = 480,
  quality = 0.65,
): Promise<string> {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return dataUrl;
  try {
    const img = await loadImage(dataUrl);
    const srcW = img.naturalWidth || img.width || CELL_WIDTH;
    const srcH = img.naturalHeight || img.height || CELL_HEIGHT;
    const targetW = Math.min(maxWidth, srcW);
    const targetH = Math.max(1, Math.round((targetW / srcW) * srcH));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return dataUrl;

    ctx.drawImage(img, 0, 0, targetW, targetH);
    return canvas.toDataURL('image/jpeg', quality);
  } catch {
    return dataUrl;
  }
}

/**
 * Captures raw color frame from live webcam so users can freely switch filters
 * before or after snapping while keeping preview & PNG export 100% consistent.
 */
export function captureVideoFrameRaw(
  video: HTMLVideoElement,
  mirror = true,
): string | null {
  if (!video.videoWidth || !video.videoHeight) return null;
  const canvas = document.createElement('canvas');
  canvas.width = CELL_WIDTH;
  canvas.height = CELL_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  drawCover(
    ctx,
    video,
    video.videoWidth,
    video.videoHeight,
    0,
    0,
    CELL_WIDTH,
    CELL_HEIGHT,
    mirror,
  );
  return canvas.toDataURL('image/jpeg', 0.84);
}

export async function processUploadedFileRaw(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });

  const img = await loadImage(dataUrl);
  const canvas = document.createElement('canvas');
  canvas.width = CELL_WIDTH;
  canvas.height = CELL_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');

  drawCover(
    ctx,
    img,
    img.naturalWidth || img.width,
    img.naturalHeight || img.height,
    0,
    0,
    CELL_WIDTH,
    CELL_HEIGHT,
    false,
  );
  return canvas.toDataURL('image/jpeg', 0.84);
}

function splitWideCanvasIntoHalves(wideCanvas: HTMLCanvasElement): {
  left: string;
  right: string;
} {
  const leftCanvas = document.createElement('canvas');
  leftCanvas.width = CELL_WIDTH;
  leftCanvas.height = CELL_HEIGHT;
  const lCtx = leftCanvas.getContext('2d');
  if (lCtx) {
    lCtx.drawImage(
      wideCanvas,
      0,
      0,
      CELL_WIDTH,
      CELL_HEIGHT,
      0,
      0,
      CELL_WIDTH,
      CELL_HEIGHT,
    );
  }

  const rightCanvas = document.createElement('canvas');
  rightCanvas.width = CELL_WIDTH;
  rightCanvas.height = CELL_HEIGHT;
  const rCtx = rightCanvas.getContext('2d');
  if (rCtx) {
    rCtx.drawImage(
      wideCanvas,
      CELL_WIDTH,
      0,
      CELL_WIDTH,
      CELL_HEIGHT,
      0,
      0,
      CELL_WIDTH,
      CELL_HEIGHT,
    );
  }

  return {
    left: leftCanvas.toDataURL('image/jpeg', 0.88),
    right: rightCanvas.toDataURL('image/jpeg', 0.88),
  };
}

/**
 * Captures one wide (2:1 pair) live frame in Together mode and splits it cleanly
 * down the exact center seam into seamless left & right 10:9 cells.
 */
export function captureTogetherFrameRaw(
  video: HTMLVideoElement,
  mirror = true,
): {left: string; right: string} | null {
  if (!video.videoWidth || !video.videoHeight) return null;
  const wideCanvas = document.createElement('canvas');
  wideCanvas.width = CELL_WIDTH * 2;
  wideCanvas.height = CELL_HEIGHT;
  const ctx = wideCanvas.getContext('2d');
  if (!ctx) return null;

  drawCover(
    ctx,
    video,
    video.videoWidth,
    video.videoHeight,
    0,
    0,
    CELL_WIDTH * 2,
    CELL_HEIGHT,
    mirror,
  );

  return splitWideCanvasIntoHalves(wideCanvas);
}

export async function processUploadedFileTogether(
  file: File,
): Promise<{left: string; right: string}> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });

  const img = await loadImage(dataUrl);
  const wideCanvas = document.createElement('canvas');
  wideCanvas.width = CELL_WIDTH * 2;
  wideCanvas.height = CELL_HEIGHT;
  const ctx = wideCanvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');

  drawCover(
    ctx,
    img,
    img.naturalWidth || img.width,
    img.naturalHeight || img.height,
    0,
    0,
    CELL_WIDTH * 2,
    CELL_HEIGHT,
    false,
  );

  return splitWideCanvasIntoHalves(wideCanvas);
}

/**
 * Generates an editorial monochrome/color studio demo portrait frame when
 * camera hardware is unavailable or blocked in headless environments.
 */
export function createDemoPoseFrame(
  side: 'left' | 'right',
  poseIndex: number,
): string {
  const canvas = document.createElement('canvas');
  canvas.width = CELL_WIDTH;
  canvas.height = CELL_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Warm studio gradient backdrop
  const bg = ctx.createLinearGradient(0, 0, CELL_WIDTH, CELL_HEIGHT);
  bg.addColorStop(0, '#D6CFC4');
  bg.addColorStop(1, '#B5ADA0');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, CELL_WIDTH, CELL_HEIGHT);

  // Soft studio spotlight
  const cx = side === 'left' ? CELL_WIDTH * 0.6 : CELL_WIDTH * 0.4;
  const spot = ctx.createRadialGradient(cx, 150, 20, cx, 180, 220);
  spot.addColorStop(0, 'rgba(255,250,242,0.55)');
  spot.addColorStop(1, 'rgba(255,250,242,0)');
  ctx.fillStyle = spot;
  ctx.fillRect(0, 0, CELL_WIDTH, CELL_HEIGHT);

  ctx.save();
  if (side === 'right') {
    ctx.translate(CELL_WIDTH, 0);
    ctx.scale(-1, 1);
  }

  const leanX = poseIndex === 0 ? 252 : poseIndex === 1 ? 185 : 230;
  // Coat / sweater shoulders
  ctx.fillStyle = '#242321';
  ctx.beginPath();
  ctx.ellipse(leanX - 18, 355, 118, 125, 0, Math.PI, 0);
  ctx.fill();

  // Head
  ctx.fillStyle = '#33302D';
  ctx.beginPath();
  ctx.ellipse(leanX, 168, 48, 58, poseIndex === 0 ? 0.12 : -0.06, 0, Math.PI * 2);
  ctx.fill();

  // Pose-specific hand/arm silhouette
  ctx.strokeStyle = '#242321';
  ctx.lineWidth = 24;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  if (poseIndex === 0) {
    // Half heart reaching toward center seam
    ctx.moveTo(leanX + 35, 290);
    ctx.quadraticCurveTo(320, 210, 385, 175);
    ctx.quadraticCurveTo(395, 220, 385, 255);
  } else if (poseIndex === 1) {
    // Shrug hands-up
    ctx.moveTo(leanX - 75, 285);
    ctx.lineTo(leanX - 95, 210);
    ctx.moveTo(leanX + 65, 285);
    ctx.lineTo(leanX + 90, 205);
  } else if (poseIndex === 2) {
    // Cozy chin rest / peace sign
    ctx.moveTo(leanX + 45, 300);
    ctx.lineTo(leanX + 38, 224);
  } else {
    // Cheering / pointing toward partner
    ctx.moveTo(leanX + 40, 275);
    ctx.lineTo(368, 198);
  }
  ctx.stroke();

  ctx.restore();

  // Subtle pose stamp
  ctx.fillStyle = 'rgba(17, 17, 17, 0.45)';
  ctx.font = '500 13px "JetBrains Mono", monospace';
  ctx.fillText(`DEMO POSE 0${poseIndex + 1}`, 16, CELL_HEIGHT - 16);

  return canvas.toDataURL('image/jpeg', 0.84);
}

export function createDemoPoseTogether(poseIndex: number): {
  left: string;
  right: string;
} {
  return {
    left: createDemoPoseFrame('left', poseIndex),
    right: createDemoPoseFrame('right', poseIndex),
  };
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load frame image'));
    img.src = src;
  });
}

function drawEightPointStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
): void {
  ctx.beginPath();
  const points = 8;
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (i * Math.PI) / points - Math.PI / 2;
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
}

export async function renderCompositeStripCanvas(
  leftPhotos: (string | null)[],
  rightPhotos: (string | null)[],
  options: {
    scale?: number;
    paperColor?: string;
    filterId?: FilterId;
    footerLabel?: string;
  } = {},
): Promise<HTMLCanvasElement> {
  const scale = options.scale ?? 1;
  const paperColor = options.paperColor ?? '#FAF8F5';
  const filterId = options.filterId ?? 'noir';
  const footerLabel = options.footerLabel ?? '4 POSES  ·  1 SONG  ·  2 CITIES';

  const baseW = 900;
  const padX = 36;
  const padTop = 36;
  const padBottom = 136;
  const colGap = 0; // Seamless edge-to-edge attachment down the center seam
  const rowGap = 18;
  const cellW = (baseW - padX * 2 - colGap) / 2;
  const cellH = Math.round(cellW * (CELL_HEIGHT / CELL_WIDTH));
  const baseH = padTop + cellH * 4 + rowGap * 3 + padBottom;

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(baseW * scale);
  canvas.height = Math.round(baseH * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.scale(scale, scale);

  ctx.fillStyle = paperColor;
  ctx.fillRect(0, 0, baseW, baseH);

  ctx.strokeStyle = '#DFDAD1';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, baseW - 2, baseH - 2);

  const loadSlot = async (src: string | null) => {
    if (!src) return null;
    try {
      return await loadImage(src);
    } catch {
      return null;
    }
  };

  const [leftImgs, rightImgs] = await Promise.all([
    Promise.all(leftPhotos.map(loadSlot)),
    Promise.all(rightPhotos.map(loadSlot)),
  ]);

  // Offscreen cell canvas for crisp pixel-exact filter application
  const cellCanvas = document.createElement('canvas');
  cellCanvas.width = cellW;
  cellCanvas.height = cellH;
  const cellCtx = cellCanvas.getContext('2d');

  for (let row = 0; row < 4; row++) {
    const y = padTop + row * (cellH + rowGap);

    const slots: Array<{img: HTMLImageElement | null; x: number}> = [
      {img: leftImgs[row], x: padX},
      {img: rightImgs[row], x: padX + cellW},
    ];

    for (const slot of slots) {
      ctx.fillStyle = '#111111';
      ctx.fillRect(slot.x, y, cellW, cellH);

      if (slot.img && cellCtx) {
        cellCtx.clearRect(0, 0, cellW, cellH);
        drawCover(
          cellCtx,
          slot.img,
          slot.img.naturalWidth || slot.img.width,
          slot.img.naturalHeight || slot.img.height,
          0,
          0,
          cellW,
          cellH,
          false,
        );
        applyPixelFilter(cellCtx, cellW, cellH, filterId);
        ctx.drawImage(cellCanvas, slot.x, y, cellW, cellH);
      }
    }

    // Crisp outer hairline frame around the combined pair (0px divider on center seam)
    ctx.strokeStyle = 'rgba(17, 17, 17, 0.25)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(padX, y, cellW * 2, cellH);
  }

  const footerY = padTop + cellH * 4 + rowGap * 3;
  ctx.fillStyle = '#111111';
  drawEightPointStar(ctx, baseW / 2, footerY + 34, 14, 5.5);

  ctx.textAlign = 'center';
  ctx.font = '700 32px "Antonio", "Barlow Condensed", sans-serif';
  ctx.fillText('other half', baseW / 2, footerY + 78);

  ctx.fillStyle = '#5A5650';
  ctx.font = '500 13px "JetBrains Mono", monospace';
  ctx.fillText(footerLabel, baseW / 2, footerY + 106);

  return canvas;
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64] = dataUrl.split(',');
  const mimeMatch = header.match(/data:([^;]+)/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/png';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], {type: mime});
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // Ignore cleanup error
    }
  }, 30000);
}

export async function renderCompositeStripPngBlob(
  leftPhotos: (string | null)[],
  rightPhotos: (string | null)[],
  filterId: FilterId = 'noir',
  footerLabel?: string,
): Promise<Blob> {
  const canvas = await renderCompositeStripCanvas(leftPhotos, rightPhotos, {
    scale: 1.5,
    filterId,
    footerLabel,
  });

  const blob = await new Promise<Blob | null>((resolve) => {
    try {
      canvas.toBlob((b) => resolve(b), 'image/png');
    } catch {
      resolve(null);
    }
  });

  if (blob) return blob;
  const fallbackDataUrl = canvas.toDataURL('image/png');
  return dataUrlToBlob(fallbackDataUrl);
}

export async function downloadCompositeStripPng(
  leftPhotos: (string | null)[],
  rightPhotos: (string | null)[],
  filterId: FilterId = 'noir',
  footerLabel?: string,
): Promise<boolean> {
  try {
    const blob = await renderCompositeStripPngBlob(
      leftPhotos,
      rightPhotos,
      filterId,
      footerLabel,
    );
    triggerBlobDownload(blob, `other-half-christmas-${filterId}-${Date.now()}.png`);
    return true;
  } catch {
    return false;
  }
}

export async function shareCompositeStripPng(
  leftPhotos: (string | null)[],
  rightPhotos: (string | null)[],
  filterId: FilterId = 'noir',
  footerLabel?: string,
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const blob = await renderCompositeStripPngBlob(
    leftPhotos,
    rightPhotos,
    filterId,
    footerLabel,
  );
  const filename = `other-half-christmas-${filterId}-${Date.now()}.png`;

  try {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      const file = new File([blob], filename, {type: 'image/png'});
      const canShareFiles =
        typeof navigator.canShare === 'function'
          ? navigator.canShare({files: [file]})
          : true;
      if (canShareFiles) {
        await navigator.share({
          files: [file],
          title: 'other half — photobooth strip',
        });
        return 'shared';
      }
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return 'cancelled';
    }
    // Fall back to direct file download if share sheet failed
  }

  triggerBlobDownload(blob, filename);
  return 'downloaded';
}
