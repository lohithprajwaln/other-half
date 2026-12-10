import React, {useEffect, useRef} from 'react';
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from 'motion/react';
import {Camera, Eye, EyeOff, RotateCcw, Sparkles, Upload} from 'lucide-react';
import {getFilterPreset, type BoothMode, type FilterId} from '../types/booth';
import {PoseGuideOverlay} from './PoseGuideOverlay';

interface PhotoStripProps {
  mode: BoothMode;
  leftPhotos: (string | null)[];
  rightPhotos: (string | null)[];
  filterId: FilterId;
  showGuide: boolean;
  onToggleGuide: () => void;
  activePoseIndex: number | null;
  countdown: number | null;
  flashSlot: {side: 'left' | 'right'; index: number} | null;
  stream: MediaStream | null;
  cameraError: string | null;
  onRetakeSlot: (side: 'left' | 'right', index: number) => void;
  onUploadSlot: (side: 'left' | 'right', index: number, file: File) => void;
  onUseDemoSlot: (side: 'left' | 'right', index: number) => void;
}

export const StarMark: React.FC<{className?: string}> = ({
  className = 'w-6 h-6',
}) => (
  <svg
    viewBox="0 0 32 32"
    fill="currentColor"
    aria-hidden="true"
    className={className}
  >
    <path d="M16 1L18.9 10.6L28.5 7.5L21.9 15.2L30.5 20.5L20.5 21.1L22.2 30.8L16 23.1L9.8 30.8L11.5 21.1L1.5 20.5L10.1 15.2L3.5 7.5L13.1 10.6L16 1Z" />
  </svg>
);

export const PhotoStrip: React.FC<PhotoStripProps> = ({
  mode,
  leftPhotos,
  rightPhotos,
  filterId,
  showGuide,
  onToggleGuide,
  activePoseIndex,
  countdown,
  flashSlot,
  stream,
  cameraError,
  onRetakeSlot,
  onUploadSlot,
  onUseDemoSlot,
}) => {
  const prefersReduced = useReducedMotion();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const stripWrapRef = useRef<HTMLDivElement | null>(null);
  const pointerActiveRef = useRef(false);
  const uploadTargetRef = useRef<{side: 'left' | 'right'; index: number} | null>(
    null,
  );

  // Tactile 3D tilt physics (active on both mobile & desktop)
  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const springConfig = {stiffness: 190, damping: 22, mass: 0.6};
  const smoothX = useSpring(rawX, springConfig);
  const smoothY = useSpring(rawY, springConfig);
  const rotateY = useTransform(smoothX, [-1, 1], [-8, 8]);
  const rotateX = useTransform(smoothY, [-1, 1], [6.5, -6.5]);
  const shadowX = useTransform(smoothX, [-1, 1], [14, -14]);
  const shadowY = useTransform(smoothY, [-1, 1], [18, 8]);
  const boxShadow = useTransform(
    [shadowX, shadowY],
    ([sx, sy]: number[]) =>
      `${sx}px ${sy}px 36px rgba(17, 17, 17, 0.14), 0 2px 6px rgba(17, 17, 17, 0.06)`,
  );

  const isCapturing =
    mode === 'capturing-left' || mode === 'capturing-right';
  const isPrinting = mode === 'printing';

  // Keep strip flat & steady during camera capture or printing
  useEffect(() => {
    if (isCapturing || isPrinting) {
      rawX.set(0);
      rawY.set(0);
    }
  }, [isCapturing, isPrinting, rawX, rawY]);

  // Continuous gentle ambient 3D sway on mobile & desktop when not actively dragging or capturing
  useEffect(() => {
    if (isCapturing || isPrinting || prefersReduced) return;
    let rafId = 0;
    const start = performance.now();
    const animate = (now: number) => {
      if (!pointerActiveRef.current) {
        const t = (now - start) * 0.0011;
        rawX.set(Math.sin(t) * 0.34);
        rawY.set(Math.cos(t * 0.85) * 0.28);
      }
      rafId = requestAnimationFrame(animate);
    };
    rafId = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(rafId);
  }, [isCapturing, isPrinting, prefersReduced, rawX, rawY]);

  // Device orientation enhancement when supported
  useEffect(() => {
    if (isCapturing || isPrinting || prefersReduced) return;
    const onOrientation = (e: DeviceOrientationEvent) => {
      if (e.gamma === null || e.beta === null) return;
      pointerActiveRef.current = true;
      const nx = Math.max(-1, Math.min(1, e.gamma / 28));
      const ny = Math.max(-1, Math.min(1, (e.beta - 42) / 28));
      rawX.set(nx * 0.75);
      rawY.set(ny * 0.75);
    };
    window.addEventListener('deviceorientation', onOrientation, {passive: true});
    return () => window.removeEventListener('deviceorientation', onOrientation);
  }, [isCapturing, isPrinting, prefersReduced, rawX, rawY]);

  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl) return;
    if (stream) {
      videoEl.srcObject = stream;
      void videoEl.play().catch(() => {
        // Autoplay policy handled via muted playsInline
      });
    } else {
      videoEl.srcObject = null;
    }
  }, [stream, activePoseIndex, mode]);

  const activeSide: 'left' | 'right' | null =
    mode === 'capturing-left'
      ? 'left'
      : mode === 'capturing-right'
        ? 'right'
        : null;

  const activeCssFilter = getFilterPreset(filterId).cssFilter;

  const updateTiltFromClientXY = (clientX: number, clientY: number) => {
    if (isCapturing || isPrinting) return;
    const rect = stripWrapRef.current?.getBoundingClientRect();
    if (!rect) return;
    pointerActiveRef.current = true;
    const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ny = ((clientY - rect.top) / rect.height) * 2 - 1;
    rawX.set(Math.max(-1, Math.min(1, nx)));
    rawY.set(Math.max(-1, Math.min(1, ny)));
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    updateTiltFromClientXY(e.clientX, e.clientY);
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches[0]) {
      updateTiltFromClientXY(e.touches[0].clientX, e.touches[0].clientY);
    }
  };

  const handlePointerLeave = () => {
    pointerActiveRef.current = false;
    rawX.set(0);
    rawY.set(0);
  };

  const triggerUploadForSlot = (side: 'left' | 'right', index: number) => {
    uploadTargetRef.current = {side, index};
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const target = uploadTargetRef.current;
    if (file && target) {
      onUploadSlot(target.side, target.index, file);
    }
  };

  const renderSlot = (side: 'left' | 'right', rowIndex: number) => {
    const photo = side === 'left' ? leftPhotos[rowIndex] : rightPhotos[rowIndex];
    const isActiveCapture =
      activeSide === side && activePoseIndex === rowIndex;
    const isFlashing =
      flashSlot?.side === side && flashSlot?.index === rowIndex;

    const canRetake =
      Boolean(photo) &&
      ((side === 'left' &&
        (mode === 'capturing-left' || mode === 'share-ready')) ||
        (side === 'right' &&
          (mode === 'capturing-right' || mode === 'final')));

    const isDarkWaiting =
      side === 'right' &&
      !photo &&
      !isActiveCapture &&
      (mode === 'share-ready' ||
        mode === 'partner-waiting' ||
        mode === 'capturing-right');

    const slotNumber = `0${rowIndex + 1}`;
    // Zero center-seam border so left & right photos attach flush edge-to-edge
    const seamBorderClass =
      side === 'left' ? 'border-y border-l border-r-0' : 'border-y border-r border-l-0';

    return (
      <div
        key={`${side}-${rowIndex}`}
        className={`relative aspect-[10/9] w-full overflow-hidden transition-colors duration-200 ${seamBorderClass} ${
          isActiveCapture
            ? 'border-[#111111] ring-2 ring-inset ring-[#111111]'
            : 'border-[#111111]/18'
        } ${isDarkWaiting ? 'bg-[#111111]' : 'bg-[#EAE6DF]'}`}
      >
        {isActiveCapture ? (
          <>
            {stream && !cameraError ? (
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                style={{filter: activeCssFilter}}
                className="h-full w-full -scale-x-100 object-cover"
              />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center bg-[#181818] p-2 text-center text-white">
                <Camera className="mb-1 h-5 w-5 text-white/80" />
                <span className="text-xs font-medium leading-tight text-white/85">
                  {cameraError ? 'Camera off' : 'Starting...'}
                </span>
                <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5">
                  <motion.button
                    type="button"
                    whileTap={{scale: 0.94}}
                    onClick={() => triggerUploadForSlot(side, rowIndex)}
                    className="inline-flex min-h-[36px] items-center gap-1 bg-white px-2.5 py-1 text-xs font-semibold uppercase tracking-wider text-[#111111] hover:bg-[#EAE5DD]"
                  >
                    <Upload className="h-3 w-3" />
                    <span>Upload</span>
                  </motion.button>
                  <motion.button
                    type="button"
                    whileTap={{scale: 0.94}}
                    onClick={() => onUseDemoSlot(side, rowIndex)}
                    className="inline-flex min-h-[36px] items-center gap-1 border border-white/50 bg-white/15 px-2.5 py-1 text-xs font-semibold uppercase tracking-wider text-white hover:bg-white/25"
                  >
                    <Sparkles className="h-3 w-3" />
                    <span>Demo</span>
                  </motion.button>
                </div>
              </div>
            )}

            {/* Automatic SVG Pose Guide Silhouette Overlay */}
            {showGuide && (
              <PoseGuideOverlay poseIndex={rowIndex} side={side} />
            )}

            {/* Elastic Kinetic Countdown Digits (3, 2, 1) */}
            <AnimatePresence mode="wait">
              {countdown !== null && (
                <motion.div
                  key={`cd-${rowIndex}-${countdown}`}
                  initial={{opacity: 0}}
                  animate={{opacity: 1}}
                  exit={{opacity: 0}}
                  className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/22"
                >
                  <motion.span
                    initial={{scale: 1.9, rotate: -10, opacity: 0}}
                    animate={{scale: 1, rotate: 0, opacity: 1}}
                    exit={{scale: 0.65, rotate: 6, opacity: 0}}
                    transition={{type: 'spring', stiffness: 440, damping: 18}}
                    className="font-display text-[clamp(3.5rem,13vw,4.75rem)] font-bold leading-none text-white drop-shadow-[0_3px_14px_rgba(0,0,0,0.8)] tabular-nums"
                  >
                    {countdown}
                  </motion.span>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Quick Upload Option when camera is live */}
            {stream && !cameraError && (
              <motion.button
                type="button"
                whileTap={{scale: 0.94}}
                onClick={() => triggerUploadForSlot(side, rowIndex)}
                title="Upload a photo instead"
                aria-label={`Upload photo for pose ${rowIndex + 1}`}
                className="absolute bottom-1.5 right-1.5 inline-flex min-h-[34px] items-center gap-1 bg-[#111111]/85 px-2.5 py-1 text-xs font-semibold uppercase tracking-wider text-white hover:bg-[#111111]"
              >
                <Upload className="h-3 w-3" />
                <span>File</span>
              </motion.button>
            )}
          </>
        ) : photo ? (
          <>
            <img
              src={photo}
              alt={`${side === 'left' ? 'First person' : 'Partner'} pose ${rowIndex + 1}`}
              referrerPolicy="no-referrer"
              style={{filter: activeCssFilter}}
              className="h-full w-full object-cover"
            />
            {canRetake && (
              <motion.button
                type="button"
                whileTap={{scale: 0.94}}
                onClick={() => onRetakeSlot(side, rowIndex)}
                className="absolute bottom-1.5 right-1.5 inline-flex min-h-[36px] items-center gap-1 bg-[#111111]/88 px-2.5 py-1 text-xs font-semibold uppercase tracking-wider text-white transition-colors hover:bg-[#111111]"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Retake</span>
              </motion.button>
            )}
          </>
        ) : (
          <div
            className={`flex h-full w-full flex-col items-center justify-center ${
              isDarkWaiting ? 'text-white/35' : 'text-[#111111]/35'
            }`}
          >
            <span className="font-mono text-sm font-medium tracking-widest tabular-nums">
              {slotNumber}
            </span>
          </div>
        )}

        {isFlashing && (
          <div className="animate-shutter-flash pointer-events-none absolute inset-0 bg-white" />
        )}
      </div>
    );
  };

  return (
    <div
      ref={stripWrapRef}
      onPointerMove={handlePointerMove}
      onTouchMove={handleTouchMove}
      onPointerLeave={handlePointerLeave}
      onTouchEnd={handlePointerLeave}
      style={{perspective: '1100px'}}
      className="relative mx-auto w-full max-w-[356px] sm:max-w-[380px]"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleFileChange}
      />

      {/* Guide Toggle during live capture */}
      {isCapturing && (
        <div className="mb-2.5 flex items-center justify-between px-0.5">
          <span className="font-mono text-sm font-medium uppercase tracking-wider text-[#5A5650] tabular-nums">
            {activeSide === 'left' ? 'LEFT HALF' : 'RIGHT HALF'}
          </span>
          <motion.button
            type="button"
            whileTap={{scale: 0.95}}
            onClick={onToggleGuide}
            className={`inline-flex min-h-[44px] items-center gap-2 border px-3.5 py-1.5 font-mono text-sm font-semibold uppercase tracking-wider transition-colors ${
              showGuide
                ? 'border-[#111111] bg-[#111111] text-white'
                : 'border-[#111111]/25 bg-[#FAF8F5] text-[#111111]'
            }`}
          >
            {showGuide ? (
              <Eye className="h-4 w-4" />
            ) : (
              <EyeOff className="h-4 w-4" />
            )}
            <span>GUIDE {showGuide ? 'ON' : 'OFF'}</span>
          </motion.button>
        </div>
      )}

      {/* Realistic 3D Metallic/Matte Photobooth Dispenser Slot (Active during Printing) */}
      <AnimatePresence>
        {isPrinting && (
          <motion.div
            initial={{opacity: 0, y: -14}}
            animate={{opacity: 1, y: 0}}
            exit={{opacity: 0, y: -10}}
            transition={{duration: 0.28}}
            aria-hidden="true"
            className="relative z-20 mx-auto w-[106%] -ml-[3%] border border-[#111111]/30 bg-gradient-to-b from-[#F9F7F3] via-[#DFDBD2] to-[#C2BDB2] px-4 pt-3 pb-3 shadow-[0_12px_28px_rgba(17,17,17,0.18)]"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full border border-[#111111]/40 bg-[#9C978E]" />
                <span className="font-mono text-xs font-medium uppercase tracking-[0.16em] text-[#3A3732]">
                  BOOTH DISPENSER · 04×02
                </span>
              </div>
              <span className="font-mono text-xs font-semibold uppercase tracking-widest text-[#111111]">
                PRINTING
              </span>
            </div>
            <div className="mt-2.5 h-3 w-full border border-[#111111]/40 bg-gradient-to-b from-[#0C0C0C] to-[#232220] shadow-[inset_0_3px_6px_rgba(0,0,0,0.8)]" />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Strip Chute Mask + 3D-Tilting & Extruding Photo Strip (ZERO horizontal gap!) */}
      <div
        className={isPrinting ? 'overflow-hidden pt-0' : ''}
        style={{perspective: '1100px'}}
      >
        <motion.div
          key={isPrinting ? 'printing-strip' : 'steady-strip'}
          initial={
            isPrinting
              ? {y: '-96%', rotateX: 16, scale: 0.96, opacity: 0.9}
              : false
          }
          animate={
            isPrinting
              ? {y: '0%', rotateX: 0, scale: 1, opacity: 1}
              : {y: '0%', opacity: 1}
          }
          transition={
            isPrinting
              ? {duration: 2.0, ease: [0.22, 1, 0.36, 1]}
              : {duration: 0.25}
          }
          style={{
            rotateX: isCapturing || isPrinting ? 0 : rotateX,
            rotateY: isCapturing || isPrinting ? 0 : rotateY,
            boxShadow: isCapturing || isPrinting ? undefined : boxShadow,
            transformOrigin: 'top center',
            transformStyle: 'preserve-3d',
          }}
          className="bg-[#FAF8F5] border border-[#DFDAD1] p-3 sm:p-3.5 shadow-[0_16px_40px_rgba(17,17,17,0.1)] will-change-transform"
        >
          {/* CRITICAL: gap-x-0 so left & right partner photos meet flush edge-to-edge */}
          <div className="grid grid-cols-2 gap-x-0 gap-y-2">
            {[0, 1, 2, 3].map((rowIndex) => (
              <React.Fragment key={rowIndex}>
                {renderSlot('left', rowIndex)}
                {renderSlot('right', rowIndex)}
              </React.Fragment>
            ))}
          </div>

          {/* Editorial Strip Footing */}
          <div className="mt-3 flex flex-col items-center border-t border-[#111111]/10 pt-2.5 text-center">
            <StarMark className="h-4 w-4 text-[#111111]" />
            <span className="mt-0.5 font-display text-lg font-bold tracking-tight text-[#111111] leading-none">
              other half
            </span>
            <span className="mt-1 font-mono text-xs tracking-[0.14em] text-[#5A5650]">
              4 POSES · 1 SONG · 2 CITIES
            </span>
          </div>
        </motion.div>
      </div>
    </div>
  );
};
