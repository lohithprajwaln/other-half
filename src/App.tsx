import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {AnimatePresence, motion} from 'motion/react';
import {
  Box,
  Check,
  Copy,
  Download,
  Play,
  RotateCcw,
  Share2,
  Sparkles,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {Booth3DStage} from './components/Booth3DStage';
import {KineticHeadline, KineticLyric} from './components/KineticText';
import {PhotoStrip, StarMark} from './components/PhotoStrip';
import {
  FILTER_PRESETS,
  POSE_CUES,
  POSE_LYRICS,
  type BoothMode,
  type FilterId,
} from './types/booth';
import {audioEngine} from './utils/musicBoxAudio';
import {
  captureVideoFrameRaw,
  createDemoPoseFrame,
  downloadCompositeStripPng,
  processUploadedFileRaw,
} from './utils/photoStrip';
import {
  completeBoothSession,
  createBoothSession,
  fetchBoothSession,
} from './utils/sessionApi';

const EMPTY_HALVES: (string | null)[] = [null, null, null, null];

export default function App() {
  const [mode, setMode] = useState<BoothMode>('landing');
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [shareUrl, setShareUrl] = useState<string>('');
  const [leftPhotos, setLeftPhotos] = useState<(string | null)[]>([
    ...EMPTY_HALVES,
  ]);
  const [rightPhotos, setRightPhotos] = useState<(string | null)[]>([
    ...EMPTY_HALVES,
  ]);
  const [filterId, setFilterId] = useState<FilterId>('noir');
  const [showGuide, setShowGuide] = useState(true);

  const [activePoseIndex, setActivePoseIndex] = useState<number | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [flashSlot, setFlashSlot] = useState<{
    side: 'left' | 'right';
    index: number;
  } | null>(null);

  const [stream, setStream] = useState<MediaStream | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [musicPlaying, setMusicPlaying] = useState(false);
  const [copied, setCopied] = useState(false);
  const [savingSession, setSavingSession] = useState(false);
  const [show3DView, setShow3DView] = useState(false);
  const [previewPoseIndex, setPreviewPoseIndex] = useState(0);
  const [loadingSession, setLoadingSession] = useState(false);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [exportingPng, setExportingPng] = useState(false);

  const streamRef = useRef<MediaStream | null>(null);
  const countdownTimerRef = useRef<number | null>(null);
  const advanceTimerRef = useRef<number | null>(null);
  const fallbackFileRef = useRef<HTMLInputElement | null>(null);

  const leftPhotosRef = useRef(leftPhotos);
  const rightPhotosRef = useRef(rightPhotos);
  const filterIdRef = useRef(filterId);
  leftPhotosRef.current = leftPhotos;
  rightPhotosRef.current = rightPhotos;
  filterIdRef.current = filterId;

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setStream(null);
  }, []);

  const clearTimers = useCallback(() => {
    if (countdownTimerRef.current !== null) {
      window.clearTimeout(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    if (advanceTimerRef.current !== null) {
      window.clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
  }, []);

  // Load shared booth session from ?s=<id> on initial mount
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const sid = params.get('s');
    if (!sid) return;

    setLoadingSession(true);
    void fetchBoothSession(sid)
      .then((session) => {
        if (!session) {
          setSessionError('This photobooth link could not be found or expired.');
          return;
        }
        setSessionId(session.id);
        setLeftPhotos(session.leftPhotos);
        if (session.filterId) {
          setFilterId(session.filterId);
        }
        if (session.rightPhotos && session.rightPhotos.every(Boolean)) {
          setRightPhotos(session.rightPhotos);
          setMode('final');
        } else {
          setMode('partner-waiting');
        }
      })
      .finally(() => {
        setLoadingSession(false);
      });
  }, []);

  // Cleanup camera and audio on unmount
  useEffect(() => {
    return () => {
      clearTimers();
      stopCamera();
      audioEngine.stopMusic();
    };
  }, [clearTimers, stopCamera]);

  // Cycle lyrics gently on final strip view
  useEffect(() => {
    if (mode !== 'final') return;
    const id = window.setInterval(() => {
      setPreviewPoseIndex((prev) => (prev + 1) % 4);
    }, 3400);
    return () => window.clearInterval(id);
  }, [mode]);

  const ensureCamera = useCallback(async (): Promise<MediaStream | null> => {
    if (streamRef.current) return streamRef.current;
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera unavailable in this browser. Upload or use demo poses.');
      return null;
    }
    try {
      const mediaStream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: {ideal: 720},
          height: {ideal: 960},
        },
        audio: false,
      });
      streamRef.current = mediaStream;
      setStream(mediaStream);
      setCameraError(null);
      return mediaStream;
    } catch {
      setCameraError('Camera permission unavailable. Upload a photo or try demo poses.');
      return null;
    }
  }, []);

  const findVisibleVideo = (): HTMLVideoElement | null => {
    const videos = Array.from(document.querySelectorAll('video'));
    return (
      videos.find((v) => v.srcObject && v.readyState >= 2) ??
      videos[0] ??
      null
    );
  };

  const finishHalfCapture = useCallback(
    async (side: 'left' | 'right', updatedPhotos: (string | null)[]) => {
      clearTimers();
      setActivePoseIndex(null);
      setCountdown(null);
      stopCamera();

      const completed = updatedPhotos.map((p) => p ?? '');
      if (side === 'left') {
        setSavingSession(true);
        const result = await createBoothSession(completed, filterIdRef.current);
        setSessionId(result.session.id);
        setShareUrl(result.shareUrl);
        setSavingSession(false);
        setMode('share-ready');
      } else {
        setSavingSession(true);
        if (sessionId) {
          await completeBoothSession(
            sessionId,
            completed,
            leftPhotosRef.current.map((p) => p ?? ''),
            filterIdRef.current,
          );
        }
        setSavingSession(false);
        setMode('printing');
        audioEngine.playPaperFeed();
        advanceTimerRef.current = window.setTimeout(() => {
          setMode('final');
        }, 2250);
      }
    },
    [clearTimers, sessionId, stopCamera],
  );

  const runPoseCountdown = useCallback(
    (side: 'left' | 'right', index: number, singleShotOnly = false) => {
      clearTimers();
      setActivePoseIndex(index);
      setCountdown(3);
      audioEngine.playCountdownTick(false);

      let remaining = 3;
      const step = () => {
        remaining -= 1;
        if (remaining > 0) {
          setCountdown(remaining);
          audioEngine.playCountdownTick(remaining === 1);
          countdownTimerRef.current = window.setTimeout(step, 900);
          return;
        }

        setCountdown(null);
        const video = findVisibleVideo();
        const captured = video ? captureVideoFrameRaw(video, true) : null;

        if (!captured) {
          return;
        }

        audioEngine.playShutter();
        setFlashSlot({side, index});
        window.setTimeout(() => setFlashSlot(null), 380);

        if (side === 'left') {
          const next = [...leftPhotosRef.current];
          next[index] = captured;
          leftPhotosRef.current = next;
          setLeftPhotos(next);

          advanceTimerRef.current = window.setTimeout(() => {
            if (singleShotOnly) {
              const firstEmpty = next.findIndex((item) => !item);
              if (firstEmpty === -1) {
                void finishHalfCapture('left', next);
              } else {
                runPoseCountdown('left', firstEmpty, false);
              }
            } else if (index < 3) {
              const nextEmpty = next.findIndex((item, i) => i > index && !item);
              if (nextEmpty !== -1) {
                runPoseCountdown('left', nextEmpty, false);
              } else if (next.every(Boolean)) {
                void finishHalfCapture('left', next);
              }
            } else if (next.every(Boolean)) {
              void finishHalfCapture('left', next);
            }
          }, 550);
        } else {
          const next = [...rightPhotosRef.current];
          next[index] = captured;
          rightPhotosRef.current = next;
          setRightPhotos(next);

          advanceTimerRef.current = window.setTimeout(() => {
            if (singleShotOnly) {
              const firstEmpty = next.findIndex((item) => !item);
              if (firstEmpty === -1) {
                void finishHalfCapture('right', next);
              } else {
                runPoseCountdown('right', firstEmpty, false);
              }
            } else if (index < 3) {
              const nextEmpty = next.findIndex((item, i) => i > index && !item);
              if (nextEmpty !== -1) {
                runPoseCountdown('right', nextEmpty, false);
              } else if (next.every(Boolean)) {
                void finishHalfCapture('right', next);
              }
            } else if (next.every(Boolean)) {
              void finishHalfCapture('right', next);
            }
          }, 550);
        }
      };

      countdownTimerRef.current = window.setTimeout(step, 900);
    },
    [clearTimers, finishHalfCapture],
  );

  const handleStartCapture = async (side: 'left' | 'right') => {
    setSessionError(null);
    if (!musicPlaying) {
      const started = audioEngine.startMusic();
      setMusicPlaying(started);
    }
    const targetMode: BoothMode =
      side === 'left' ? 'capturing-left' : 'capturing-right';
    setMode(targetMode);

    const media = await ensureCamera();
    const list = side === 'left' ? leftPhotosRef.current : rightPhotosRef.current;
    const firstEmpty = list.findIndex((item) => !item);
    const startIdx = firstEmpty === -1 ? 0 : firstEmpty;

    if (media) {
      advanceTimerRef.current = window.setTimeout(() => {
        runPoseCountdown(side, startIdx, false);
      }, 320);
    } else {
      setActivePoseIndex(startIdx);
      setCountdown(null);
    }
  };

  const handleRetakeSlot = async (side: 'left' | 'right', index: number) => {
    clearTimers();
    if (side === 'left') {
      const next = [...leftPhotosRef.current];
      next[index] = null;
      leftPhotosRef.current = next;
      setLeftPhotos(next);
      setMode('capturing-left');
    } else {
      const next = [...rightPhotosRef.current];
      next[index] = null;
      rightPhotosRef.current = next;
      setRightPhotos(next);
      setMode('capturing-right');
    }

    const media = await ensureCamera();
    if (media) {
      advanceTimerRef.current = window.setTimeout(() => {
        runPoseCountdown(side, index, true);
      }, 280);
    } else {
      setActivePoseIndex(index);
      setCountdown(null);
    }
  };

  const commitSlotFrame = (
    side: 'left' | 'right',
    index: number,
    frameDataUrl: string,
  ) => {
    audioEngine.playShutter();
    setFlashSlot({side, index});
    window.setTimeout(() => setFlashSlot(null), 380);

    if (side === 'left') {
      const next = [...leftPhotosRef.current];
      next[index] = frameDataUrl;
      leftPhotosRef.current = next;
      setLeftPhotos(next);

      const nextEmpty = next.findIndex((item) => !item);
      if (nextEmpty === -1) {
        void finishHalfCapture('left', next);
      } else {
        setActivePoseIndex(nextEmpty);
      }
    } else {
      const next = [...rightPhotosRef.current];
      next[index] = frameDataUrl;
      rightPhotosRef.current = next;
      setRightPhotos(next);

      const nextEmpty = next.findIndex((item) => !item);
      if (nextEmpty === -1) {
        void finishHalfCapture('right', next);
      } else {
        setActivePoseIndex(nextEmpty);
      }
    }
  };

  const handleUploadSlot = async (
    side: 'left' | 'right',
    index: number,
    file: File,
  ) => {
    clearTimers();
    setCountdown(null);
    try {
      const processed = await processUploadedFileRaw(file);
      commitSlotFrame(side, index, processed);
    } catch {
      setCameraError('Could not read that image. Please choose a valid photo.');
    }
  };

  const handleUseDemoSlot = (side: 'left' | 'right', index: number) => {
    clearTimers();
    setCountdown(null);
    const demo = createDemoPoseFrame(side, index);
    if (demo) {
      commitSlotFrame(side, index, demo);
    }
  };

  const handleRetakeAllLeft = () => {
    clearTimers();
    stopCamera();
    setLeftPhotos([...EMPTY_HALVES]);
    leftPhotosRef.current = [...EMPTY_HALVES];
    setShareUrl('');
    setSessionId(null);
    setMode('landing');
  };

  const handleResetToStart = () => {
    clearTimers();
    stopCamera();
    setShow3DView(false);
    setLeftPhotos([...EMPTY_HALVES]);
    setRightPhotos([...EMPTY_HALVES]);
    leftPhotosRef.current = [...EMPTY_HALVES];
    rightPhotosRef.current = [...EMPTY_HALVES];
    setShareUrl('');
    setSessionId(null);
    setActivePoseIndex(null);
    setCountdown(null);
    setSessionError(null);
    if (window.location.search || window.location.hash) {
      window.history.replaceState({}, '', window.location.pathname);
    }
    setMode('landing');
  };

  const handleCopyOrShareLink = async () => {
    if (!shareUrl) return;
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'other half — Finish our Christmas photobooth strip',
          text: 'I took my half of 4 poses. Open this link to finish yours!',
          url: shareUrl,
        });
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2400);
        return;
      } catch {
        // Fall back to clipboard
      }
    }

    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2400);
    } catch {
      const input = document.createElement('input');
      input.value = shareUrl;
      document.body.appendChild(input);
      input.select();
      document.execCommand('copy');
      document.body.removeChild(input);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2400);
    }
  };

  const handleToggleMusic = () => {
    const playing = audioEngine.toggleMusic();
    setMusicPlaying(playing);
  };

  const handleSavePng = async () => {
    setExportingPng(true);
    try {
      await downloadCompositeStripPng(leftPhotos, rightPhotos, filterId);
    } finally {
      setExportingPng(false);
    }
  };

  const displayedLyricIndex = useMemo(() => {
    if (
      (mode === 'capturing-left' || mode === 'capturing-right') &&
      activePoseIndex !== null
    ) {
      return activePoseIndex;
    }
    return previewPoseIndex;
  }, [mode, activePoseIndex, previewPoseIndex]);

  const activeLyric = POSE_LYRICS[displayedLyricIndex];
  const activeCue = POSE_CUES[displayedLyricIndex];

  const headlineLines = useMemo(() => {
    if (loadingSession) return ['OPENING', 'YOUR BOOTH'];
    if (mode === 'share-ready') return ['YOUR HALF', 'IS READY'];
    if (mode === 'partner-waiting') return ['YOUR HALF', 'IS WAITING'];
    if (mode === 'capturing-left' || mode === 'capturing-right') {
      return [`POSE 0${(activePoseIndex ?? 0) + 1}`, 'OF 04'];
    }
    if (mode === 'printing') return ['PRINTING', 'TOGETHER'];
    if (mode === 'final') return ['BOTH HALVES', 'COMPLETE'];
    return ['4 POSES', '1 SONG', '2 CITIES'];
  }, [loadingSession, mode, activePoseIndex]);

  const leftDescription = useMemo(() => {
    if (sessionError) return sessionError;
    if (loadingSession) {
      return 'Loading the poses your friend left waiting for you.';
    }
    if (mode === 'share-ready') {
      return "Send this link to your friend. They'll see the poses you left them and finish each photo from their room.";
    }
    if (mode === 'partner-waiting') {
      return 'Your friend already took their side of every photo. Each step shows your spot so you can line up from the start.';
    }
    if (mode === 'capturing-left') {
      return cameraError
        ? cameraError
        : `${activeCue}. Hold still for the 3-2-1 flash.`;
    }
    if (mode === 'capturing-right') {
      return cameraError
        ? cameraError
        : `Line up with your friend's frame on the left. ${activeCue}.`;
    }
    if (mode === 'printing') {
      return 'Developing your 4x2 photobooth strip from the dispenser slot.';
    }
    if (mode === 'final') {
      return 'Save your high-resolution strip or inspect the printed keepsake in 3D.';
    }
    return 'Take your half of 4 cozy photos in the booth, then send the link. Your friend finishes each pose from their own room.';
  }, [sessionError, loadingSession, mode, cameraError, activeCue]);

  const activeCaptureSide: 'left' | 'right' | null =
    mode === 'capturing-left'
      ? 'left'
      : mode === 'capturing-right'
        ? 'right'
        : null;

  return (
    <div className="relative min-h-[100dvh] bg-[#F3F0EC] text-[#111111] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      {/* Subtle Paper Grain Texture Overlay */}
      <div
        aria-hidden="true"
        className="paper-grain-overlay pointer-events-none fixed inset-0 z-0 opacity-[0.075] mix-blend-multiply"
      />

      {show3DView && (
        <Booth3DStage
          leftPhotos={leftPhotos}
          rightPhotos={rightPhotos}
          filterId={filterId}
          onSavePng={handleSavePng}
          onClose={() => setShow3DView(false)}
        />
      )}

      {/* Hidden Fallback Upload Input */}
      <input
        ref={fallbackFileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file && activeCaptureSide && activePoseIndex !== null) {
            void handleUploadSlot(activeCaptureSide, activePoseIndex, file);
          }
          e.target.value = '';
        }}
      />

      {/* Mobile Compact Header */}
      <header className="relative z-10 flex items-center justify-between border-b border-[#111111]/12 px-4 py-2.5 lg:hidden">
        <div className="flex items-center gap-2">
          <StarMark className="h-5 w-5 text-[#111111]" />
          <span className="font-display text-2xl font-bold tracking-tight lowercase leading-none">
            other half
          </span>
        </div>

        <motion.button
          type="button"
          whileTap={{scale: 0.95}}
          onClick={handleToggleMusic}
          className="inline-flex min-h-[44px] items-center gap-2 border border-[#111111]/20 bg-[#FAF8F5] px-3.5 py-2 text-xs font-semibold uppercase tracking-wider text-[#111111] whitespace-nowrap shrink-0"
          aria-label={musicPlaying ? 'Mute holiday music' : 'Play holiday music'}
        >
          {musicPlaying ? (
            <>
              <span className="flex h-3 items-end gap-[2px]" aria-hidden="true">
                <span className="animate-eq-1 h-full w-[2px] bg-[#111111]" />
                <span className="animate-eq-2 h-full w-[2px] bg-[#111111]" />
                <span className="animate-eq-3 h-full w-[2px] bg-[#111111]" />
              </span>
              <Volume2 className="h-4 w-4" />
              <span>SOUND ON</span>
            </>
          ) : (
            <>
              <VolumeX className="h-4 w-4" />
              <span>SOUND OFF</span>
            </>
          )}
        </motion.button>
      </header>

      {/* Main Responsive Layout (Mobile: Lyric -> Strip -> Controls; Desktop: 3-Column Editorial Grid) */}
      <main className="relative z-10 mx-auto grid max-w-[1400px] grid-cols-1 gap-5 px-4 py-4 sm:px-8 lg:min-h-[100dvh] lg:grid-cols-[minmax(300px,1fr)_auto_minmax(280px,1fr)] lg:items-center lg:gap-10 xl:gap-14 lg:py-8">
        {/* MOBILE-ONLY TOP LYRIC BANNER */}
        <div className="order-1 text-center lg:hidden">
          <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#5A5650] tabular-nums">
            0{displayedLyricIndex + 1} / 04 · LAST CHRISTMAS
          </p>
          <KineticLyric
            text={`“${activeLyric}”`}
            poseKey={`mobile-${displayedLyricIndex}`}
            beatActive={musicPlaying}
            className="mt-1 text-2xl leading-[0.94] text-balance"
          />
        </div>

        {/* LEFT COLUMN (Desktop: Col 1; Mobile: Col/Row 3 ergonomic thumb zone) */}
        <section className="order-3 lg:order-1 flex flex-col items-start lg:max-w-[376px]">
          <div className="hidden lg:flex flex-col items-start mb-7">
            <motion.div
              whileHover={{rotate: 22, scale: 1.06}}
              transition={{type: 'spring', stiffness: 360, damping: 16}}
              className="cursor-default"
            >
              <StarMark className="h-7 w-7 text-[#111111]" />
            </motion.div>
            <span className="mt-2 font-display text-3xl font-bold tracking-tight lowercase leading-none">
              other half
            </span>
          </div>

          <KineticHeadline
            lines={headlineLines}
            className="text-[clamp(2.4rem,4.5vw,4.15rem)]"
          />

          <p className="mt-3.5 max-w-[36ch] text-[15px] leading-relaxed text-[#423F3A]">
            {leftDescription}
          </p>

          {/* Sleek Horizontal Photobooth Filter Selector Bar */}
          {mode !== 'printing' && (
            <div className="mt-5 w-full">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#5A5650]">
                  FILM FILTER
                </span>
                <span className="font-mono text-[11px] text-[#111111]">
                  {FILTER_PRESETS.find((f) => f.id === filterId)?.label}
                </span>
              </div>
              <div
                role="tablist"
                aria-label="Photobooth film filters"
                className="no-scrollbar flex w-full items-center gap-1.5 overflow-x-auto pb-1"
              >
                {FILTER_PRESETS.map((preset) => {
                  const active = filterId === preset.id;
                  return (
                    <motion.button
                      key={preset.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      whileTap={{scale: 0.95}}
                      onClick={() => setFilterId(preset.id)}
                      className={`min-h-[42px] px-3 py-1.5 text-xs font-semibold uppercase tracking-wider transition-colors whitespace-nowrap shrink-0 border ${
                        active
                          ? 'border-[#111111] bg-[#111111] text-white'
                          : 'border-[#111111]/20 bg-[#FAF8F5] text-[#111111] hover:border-[#111111]'
                      }`}
                    >
                      {preset.shortLabel}
                    </motion.button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Action Controls */}
          <div className="mt-5 flex w-full flex-col gap-2.5 sm:max-w-[340px]">
            {mode === 'landing' && (
              <motion.button
                type="button"
                whileHover={{rotate: -0.6}}
                whileTap={{scale: 0.96}}
                onClick={() => void handleStartCapture('left')}
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2.5 bg-[#111111] px-6 py-3 font-display text-xl font-bold uppercase tracking-wider text-white transition-colors hover:bg-[#262626] whitespace-nowrap shrink-0"
              >
                <span>START</span>
                <Play className="h-4 w-4 fill-current" />
              </motion.button>
            )}

            {mode === 'partner-waiting' && (
              <motion.button
                type="button"
                whileHover={{rotate: -0.6}}
                whileTap={{scale: 0.96}}
                onClick={() => void handleStartCapture('right')}
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2.5 bg-[#111111] px-6 py-3 font-display text-xl font-bold uppercase tracking-wider text-white transition-colors hover:bg-[#262626] whitespace-nowrap shrink-0"
              >
                <span>START</span>
                <Play className="h-4 w-4 fill-current" />
              </motion.button>
            )}

            {(mode === 'capturing-left' || mode === 'capturing-right') && (
              <div className="flex flex-col gap-2">
                <div className="grid grid-cols-2 gap-2">
                  <motion.button
                    type="button"
                    whileTap={{scale: 0.96}}
                    onClick={() => fallbackFileRef.current?.click()}
                    className="inline-flex min-h-[48px] items-center justify-center gap-1.5 border border-[#111111] bg-[#FAF8F5] px-3 py-2 text-xs font-semibold uppercase tracking-wider text-[#111111] transition-colors hover:bg-[#EAE5DD] whitespace-nowrap shrink-0"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>Upload Pose</span>
                  </motion.button>
                  <motion.button
                    type="button"
                    whileTap={{scale: 0.96}}
                    onClick={() => {
                      if (activeCaptureSide && activePoseIndex !== null) {
                        handleUseDemoSlot(activeCaptureSide, activePoseIndex);
                      }
                    }}
                    className="inline-flex min-h-[48px] items-center justify-center gap-1.5 border border-[#111111] bg-[#FAF8F5] px-3 py-2 text-xs font-semibold uppercase tracking-wider text-[#111111] transition-colors hover:bg-[#EAE5DD] whitespace-nowrap shrink-0"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Demo Pose</span>
                  </motion.button>
                </div>
                <motion.button
                  type="button"
                  whileTap={{scale: 0.96}}
                  onClick={handleResetToStart}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 border border-[#111111]/25 bg-transparent px-5 py-2 text-xs font-semibold uppercase tracking-wider text-[#111111] transition-colors hover:bg-[#EAE5DD] whitespace-nowrap shrink-0"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>Cancel Booth</span>
                </motion.button>
              </div>
            )}

            {mode === 'share-ready' && (
              <>
                <motion.button
                  type="button"
                  whileHover={{rotate: -0.5}}
                  whileTap={{scale: 0.96}}
                  onClick={() => void handleCopyOrShareLink()}
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 bg-[#111111] px-6 py-3 font-display text-lg font-bold uppercase tracking-wider text-white transition-colors hover:bg-[#262626] whitespace-nowrap shrink-0"
                >
                  <AnimatePresence mode="wait">
                    {copied ? (
                      <motion.span
                        key="copied"
                        initial={{scale: 0.85, opacity: 0}}
                        animate={{scale: 1, opacity: 1}}
                        exit={{opacity: 0}}
                        className="inline-flex items-center gap-2"
                      >
                        <Check className="h-4 w-4" />
                        <span>COPIED ✓</span>
                      </motion.span>
                    ) : (
                      <motion.span
                        key="send"
                        initial={{opacity: 0}}
                        animate={{opacity: 1}}
                        exit={{opacity: 0}}
                        className="inline-flex items-center gap-2"
                      >
                        <Share2 className="h-4 w-4" />
                        <span>SEND THE LINK</span>
                      </motion.span>
                    )}
                  </AnimatePresence>
                </motion.button>

                <motion.button
                  type="button"
                  whileTap={{scale: 0.96}}
                  onClick={handleRetakeAllLeft}
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 border border-[#111111] bg-transparent px-6 py-3 font-display text-lg font-bold uppercase tracking-wider text-[#111111] transition-colors hover:bg-[#EAE5DD] whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>RETAKE</span>
                </motion.button>

                {shareUrl && (
                  <button
                    type="button"
                    onClick={() => void handleCopyOrShareLink()}
                    className="mt-1 flex w-full items-center justify-between gap-2 border border-[#111111]/20 bg-[#FAF8F5] px-3 py-2.5 text-left transition-colors hover:border-[#111111]"
                    title="Copy share link"
                  >
                    <span className="truncate font-mono text-[11px] text-[#3B3833]">
                      {shareUrl}
                    </span>
                    <Copy className="h-3.5 w-3.5 shrink-0 text-[#111111]" />
                  </button>
                )}
              </>
            )}

            {mode === 'final' && (
              <div className="flex flex-col gap-2.5 lg:hidden">
                <motion.button
                  type="button"
                  whileTap={{scale: 0.96}}
                  onClick={() => void handleSavePng()}
                  disabled={exportingPng}
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 bg-[#111111] px-6 py-3 font-display text-lg font-bold uppercase tracking-wider text-white transition-colors hover:bg-[#262626] whitespace-nowrap shrink-0"
                >
                  <Download className="h-4 w-4" />
                  <span>{exportingPng ? 'PREPARING...' : 'SAVE THIS STRIP'}</span>
                </motion.button>
                <motion.button
                  type="button"
                  whileTap={{scale: 0.96}}
                  onClick={() => setShow3DView(true)}
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 border border-[#111111] bg-[#FAF8F5] px-6 py-3 font-display text-lg font-bold uppercase tracking-wider text-[#111111] transition-colors hover:bg-[#EAE5DD] whitespace-nowrap shrink-0"
                >
                  <Box className="h-4 w-4" />
                  <span>3D KEEPSAKE</span>
                </motion.button>
                <motion.button
                  type="button"
                  whileTap={{scale: 0.96}}
                  onClick={handleResetToStart}
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 border border-[#111111]/30 bg-transparent px-6 py-3 font-display text-lg font-bold uppercase tracking-wider text-[#111111] transition-colors hover:bg-[#EAE5DD] whitespace-nowrap shrink-0"
                >
                  <span>CLOSE</span>
                </motion.button>
              </div>
            )}

            {savingSession && (
              <p className="font-mono text-xs text-[#5A5650]">
                Saving frames to booth link...
              </p>
            )}
          </div>
        </section>

        {/* CENTER COLUMN: Interactive 3D-Tilting 4x2 Photobooth Strip */}
        <section className="order-2 flex flex-col items-center justify-center">
          <PhotoStrip
            mode={mode}
            leftPhotos={leftPhotos}
            rightPhotos={rightPhotos}
            filterId={filterId}
            showGuide={showGuide}
            onToggleGuide={() => setShowGuide((g) => !g)}
            activePoseIndex={activePoseIndex}
            countdown={countdown}
            flashSlot={flashSlot}
            stream={stream}
            cameraError={cameraError}
            onRetakeSlot={(side, idx) => void handleRetakeSlot(side, idx)}
            onUploadSlot={(side, idx, file) =>
              void handleUploadSlot(side, idx, file)
            }
            onUseDemoSlot={handleUseDemoSlot}
          />
        </section>

        {/* RIGHT COLUMN (Desktop): Synced Kinetic Lyrics + Final Strip Actions + Music Box Toggle */}
        <section className="order-4 lg:order-3 hidden lg:flex flex-col items-start justify-between lg:h-full lg:max-h-[680px] lg:py-4 lg:max-w-[360px]">
          <div className="flex w-full items-center justify-between border-b border-[#111111]/12 pb-3">
            <span className="font-mono text-xs uppercase tracking-[0.14em] text-[#5A5650]">
              SONG · LAST CHRISTMAS
            </span>
            <motion.button
              type="button"
              whileHover={{rotate: -0.8}}
              whileTap={{scale: 0.95}}
              onClick={handleToggleMusic}
              className="inline-flex min-h-[40px] items-center gap-2 border border-[#111111]/20 bg-[#FAF8F5] px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-[#111111] transition-colors hover:border-[#111111] whitespace-nowrap shrink-0"
            >
              {musicPlaying ? (
                <>
                  <span className="flex h-3 items-end gap-[2px]" aria-hidden="true">
                    <span className="animate-eq-1 h-full w-[2px] bg-[#111111]" />
                    <span className="animate-eq-2 h-full w-[2px] bg-[#111111]" />
                    <span className="animate-eq-3 h-full w-[2px] bg-[#111111]" />
                  </span>
                  <Volume2 className="h-3.5 w-3.5" />
                  <span>SOUND ON</span>
                </>
              ) : (
                <>
                  <VolumeX className="h-3.5 w-3.5" />
                  <span>SOUND OFF</span>
                </>
              )}
            </motion.button>
          </div>

          {mode === 'final' ? (
            <div className="flex w-full flex-col gap-3 my-auto">
              <p className="font-mono text-xs uppercase tracking-[0.16em] text-[#5A5650]">
                PRINTED STRIP · READY TO KEEP
              </p>
              <motion.button
                type="button"
                whileHover={{rotate: -0.6}}
                whileTap={{scale: 0.96}}
                onClick={() => void handleSavePng()}
                disabled={exportingPng}
                className="inline-flex min-h-[52px] w-full items-center justify-center gap-2.5 bg-[#111111] px-6 py-3 font-display text-xl font-bold uppercase tracking-wider text-white transition-colors hover:bg-[#262626] whitespace-nowrap shrink-0"
              >
                <Download className="h-4 w-4" />
                <span>{exportingPng ? 'EXPORTING...' : 'SAVE THIS STRIP'}</span>
              </motion.button>
              <motion.button
                type="button"
                whileTap={{scale: 0.96}}
                onClick={() => setShow3DView(true)}
                className="inline-flex min-h-[52px] w-full items-center justify-center gap-2.5 border border-[#111111] bg-[#FAF8F5] px-6 py-3 font-display text-xl font-bold uppercase tracking-wider text-[#111111] transition-colors hover:bg-[#EAE5DD] whitespace-nowrap shrink-0"
              >
                <Box className="h-4 w-4" />
                <span>3D KEEPSAKE VIEW</span>
              </motion.button>
              <motion.button
                type="button"
                whileTap={{scale: 0.96}}
                onClick={handleResetToStart}
                className="inline-flex min-h-[52px] w-full items-center justify-center gap-2 border border-[#111111]/30 bg-transparent px-6 py-3 font-display text-xl font-bold uppercase tracking-wider text-[#111111] transition-colors hover:bg-[#EAE5DD] whitespace-nowrap shrink-0"
              >
                <span>CLOSE</span>
              </motion.button>
            </div>
          ) : (
            <div className="flex flex-col justify-center my-auto w-full">
              <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-[0.16em] text-[#5A5650] tabular-nums">
                <span>POSE 0{displayedLyricIndex + 1}</span>
                <span aria-hidden="true">/</span>
                <span>04</span>
              </div>

              <KineticLyric
                text={activeLyric}
                poseKey={`desktop-${displayedLyricIndex}`}
                beatActive={musicPlaying}
                className="mt-3 text-[clamp(2.3rem,3.6vw,3.45rem)] leading-[0.91] text-balance"
              />

              <p className="mt-4 text-sm text-[#5A5650]">{activeCue}</p>

              {mode !== 'capturing-left' && mode !== 'capturing-right' && (
                <div className="mt-6 flex items-center gap-1.5">
                  {POSE_LYRICS.map((lyric, idx) => (
                    <motion.button
                      key={lyric}
                      type="button"
                      whileTap={{scale: 0.94}}
                      onClick={() => setPreviewPoseIndex(idx)}
                      className={`min-h-[36px] px-3 py-1 font-mono text-xs tabular-nums transition-colors ${
                        displayedLyricIndex === idx
                          ? 'bg-[#111111] text-white'
                          : 'border border-[#111111]/20 bg-[#FAF8F5] text-[#111111] hover:border-[#111111]'
                      }`}
                    >
                      0{idx + 1}
                    </motion.button>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="flex w-full items-center justify-between border-t border-[#111111]/12 pt-3 font-mono text-[11px] uppercase tracking-[0.14em] text-[#5A5650]">
            <span>{FILTER_PRESETS.find((f) => f.id === filterId)?.label.toUpperCase()} · 4×2</span>
            <span>DEC 2026</span>
          </div>
        </section>
      </main>
    </div>
  );
}
