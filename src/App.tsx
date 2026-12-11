import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {AnimatePresence, motion} from 'motion/react';
import {
  Box,
  Check,
  Copy,
  Download,
  Music,
  Pause,
  Play,
  RotateCcw,
  Share2,
  Sparkles,
  Upload,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {Booth3DStage} from './components/Booth3DStage';
import {KineticHeadline, KineticLyric} from './components/KineticText';
import {PhotoStrip, type SlotTargetSide} from './components/PhotoStrip';
import {OtherHalfBrandIcon, ShutterLoader} from './components/ShutterLoader';
import {
  DEFAULT_UPLOADED_AUDIO_NAME,
  DEFAULT_UPLOADED_AUDIO_URL,
  FILTER_PRESETS,
  POSE_CUES,
  POSE_LYRICS,
  type BoothMode,
  type FilterId,
} from './types/booth';
import {
  clearUploadedAudioTrack,
  loadUploadedAudioTrack,
  saveUploadedAudioTrack,
} from './utils/audioStorage';
import {
  captureTogetherFrameRaw,
  captureVideoFrameRaw,
  createDemoPoseFrame,
  createDemoPoseTogether,
  downloadCompositeStripPng,
  processUploadedFileRaw,
  processUploadedFileTogether,
  shareCompositeStripPng,
} from './utils/photoStrip';
import {
  buildShortShareUrl,
  completeBoothSession,
  createBoothSession,
  extractSessionIdFromUrl,
  extractSessionViewFromUrl,
  fetchBoothSession,
  type SyncMode,
} from './utils/sessionApi';
import {sfxEngine} from './utils/sfxAudio';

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

  const [activeSlot, setActiveSlot] = useState<{
    side: SlotTargetSide;
    index: number;
  } | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [flashSlot, setFlashSlot] = useState<{
    side: SlotTargetSide;
    index: number;
  } | null>(null);
  const [isTogetherSession, setIsTogetherSession] = useState(false);

  const [stream, setStream] = useState<MediaStream | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);

  // Real HTML5 <audio loop> state (preloaded with user's uploaded track, replaceable via UPLOAD AUDIO)
  const [audioUrl, setAudioUrl] = useState<string | null>(
    DEFAULT_UPLOADED_AUDIO_URL,
  );
  const [audioTrackName, setAudioTrackName] = useState<string>(
    DEFAULT_UPLOADED_AUDIO_NAME,
  );
  const [isAudioPlaying, setIsAudioPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(0.85);
  const [needsPlayGesture, setNeedsPlayGesture] = useState(false);

  const [copied, setCopied] = useState(false);
  const [syncMode, setSyncMode] = useState<SyncMode | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [savingSession, setSavingSession] = useState(false);
  const [show3DView, setShow3DView] = useState(false);
  const [previewPoseIndex, setPreviewPoseIndex] = useState(0);
  const [loadingSession, setLoadingSession] = useState(false);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [exportingPng, setExportingPng] = useState(false);
  const [sharingPng, setSharingPng] = useState(false);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const userPausedRef = useRef(false);

  const streamRef = useRef<MediaStream | null>(null);
  const stripSectionRef = useRef<HTMLElement | null>(null);
  const countdownTimerRef = useRef<number | null>(null);
  const advanceTimerRef = useRef<number | null>(null);
  const captureTokenRef = useRef(0);
  const fallbackFileRef = useRef<HTMLInputElement | null>(null);

  const leftPhotosRef = useRef(leftPhotos);
  const rightPhotosRef = useRef(rightPhotos);
  const filterIdRef = useRef(filterId);
  const sessionIdRef = useRef(sessionId);
  leftPhotosRef.current = leftPhotos;
  rightPhotosRef.current = rightPhotos;
  filterIdRef.current = filterId;
  sessionIdRef.current = sessionId;

  const stopAndResetAudio = useCallback((markPaused = true) => {
    const audio = audioRef.current;
    if (audio) {
      try {
        audio.pause();
        audio.currentTime = 0;
      } catch {
        // Ignore audio element pause/reset errors
      }
    }
    if (markPaused) {
      userPausedRef.current = true;
    }
    setIsAudioPlaying(false);
  }, []);

  // Immediately stop music when leaving tab, minimizing, navigating away, or unmounting
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.hidden) {
        stopAndResetAudio(true);
      }
    };
    const handlePageExit = () => {
      stopAndResetAudio(true);
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageExit);
    window.addEventListener('beforeunload', handlePageExit);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageExit);
      window.removeEventListener('beforeunload', handlePageExit);
      stopAndResetAudio(true);
      if (objectUrlRef.current) {
        try {
          URL.revokeObjectURL(objectUrlRef.current);
        } catch {
          // Ignore revoke errors
        }
        objectUrlRef.current = null;
      }
    };
  }, [stopAndResetAudio]);

  // Restore user-uploaded custom audio from IndexedDB if present
  useEffect(() => {
    let active = true;
    void loadUploadedAudioTrack().then((saved) => {
      if (!active || !saved) return;
      try {
        if (objectUrlRef.current) {
          URL.revokeObjectURL(objectUrlRef.current);
        }
        const objUrl = URL.createObjectURL(saved.blob);
        objectUrlRef.current = objUrl;
        setAudioUrl(objUrl);
        setAudioTrackName(saved.name);
      } catch {
        // Ignore object URL creation errors
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Sync HTML5 <audio> volume, mute, and auto-play attempt
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = volume;
    audio.muted = isMuted;
    sfxEngine.setMuted(isMuted);
  }, [volume, isMuted]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !audioUrl) {
      setIsAudioPlaying(false);
      return;
    }
    if (userPausedRef.current || document.hidden) return;

    const tryPlay = () => {
      void audio
        .play()
        .then(() => {
          setNeedsPlayGesture(false);
        })
        .catch(() => {
          // Browser blocked autoplay before user gesture
          setNeedsPlayGesture(true);
        });
    };
    tryPlay();
  }, [audioUrl]);

  // Unlock HTML5 audio playback cleanly on first user interaction if blocked by browser autoplay
  useEffect(() => {
    if (!needsPlayGesture || !audioUrl || userPausedRef.current) return;
    const unlock = () => {
      const audio = audioRef.current;
      if (!audio || userPausedRef.current || document.hidden) return;
      void audio
        .play()
        .then(() => {
          setNeedsPlayGesture(false);
        })
        .catch(() => {
          // Keep gesture listener until Play succeeds
        });
    };
    window.addEventListener('pointerdown', unlock, {once: true});
    return () => window.removeEventListener('pointerdown', unlock);
  }, [needsPlayGesture, audioUrl]);

  const handleUploadAudioFile = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    stopAndResetAudio(false);
    if (objectUrlRef.current) {
      try {
        URL.revokeObjectURL(objectUrlRef.current);
      } catch {
        // Ignore revoke error
      }
    }

    try {
      const objUrl = URL.createObjectURL(file);
      objectUrlRef.current = objUrl;
      userPausedRef.current = false;
      setAudioUrl(objUrl);
      setAudioTrackName(file.name);
      await saveUploadedAudioTrack(file);

      const audio = audioRef.current;
      if (audio) {
        audio.pause();
        audio.currentTime = 0;
        audio.src = objUrl;
        audio.load();
        void audio
          .play()
          .then(() => setNeedsPlayGesture(false))
          .catch(() => setNeedsPlayGesture(true));
      }
    } catch {
      setActionNotice('Could not load that audio file in this browser.');
    }
  };

  const handleTogglePlayPause = () => {
    const audio = audioRef.current;
    if (!audio || !audioUrl) {
      audioInputRef.current?.click();
      return;
    }
    if (audio.paused) {
      userPausedRef.current = false;
      void audio
        .play()
        .then(() => setNeedsPlayGesture(false))
        .catch(() => setNeedsPlayGesture(true));
    } else {
      userPausedRef.current = true;
      audio.pause();
      setIsAudioPlaying(false);
    }
  };

  const handleClearAudio = async () => {
    const audio = audioRef.current;
    if (audio) {
      try {
        audio.pause();
        audio.currentTime = 0;
        audio.removeAttribute('src');
        audio.load();
      } catch {
        // Ignore audio reset errors
      }
    }
    if (objectUrlRef.current) {
      try {
        URL.revokeObjectURL(objectUrlRef.current);
      } catch {
        // Ignore revoke error
      }
      objectUrlRef.current = null;
    }
    userPausedRef.current = false;
    setAudioUrl(null);
    setAudioTrackName('');
    setIsAudioPlaying(false);
    await clearUploadedAudioTrack();
  };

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

  // Load shared booth session from ?session=<id>, ?s=<id>, or #session=<id> on mount
  useEffect(() => {
    const sid = extractSessionIdFromUrl();
    if (!sid) return;
    const requestedView = extractSessionViewFromUrl();

    setLoadingSession(true);
    void fetchBoothSession(sid)
      .then((res) => {
        if (!res) {
          setSessionError(
            'Could not find this photobooth session. Check that the link is complete or ask your friend to share again.',
          );
          return;
        }
        const {session, syncMode: fetchedSync} = res;
        setSessionId(session.id);
        setSyncMode(fetchedSync);
        setLeftPhotos(session.leftPhotos);
        leftPhotosRef.current = session.leftPhotos;
        if (session.filterId) {
          setFilterId(session.filterId);
        }

        const hasCompleteRight = Boolean(
          session.rightPhotos && session.rightPhotos.every(Boolean),
        );
        if (session.rightPhotos) {
          setRightPhotos(session.rightPhotos);
          rightPhotosRef.current = session.rightPhotos;
        }

        if (hasCompleteRight || requestedView === 'final') {
          setShareUrl(buildShortShareUrl(session.id, {view: 'final'}));
          setMode('final');
        } else {
          setShareUrl(buildShortShareUrl(session.id));
          setMode('partner-waiting');
        }
      })
      .catch(() => {
        setSessionError(
          'Could not open this photobooth session. Check your connection and try again.',
        );
      })
      .finally(() => {
        setLoadingSession(false);
      });
  }, []);

  // Cleanup camera on unmount
  useEffect(() => {
    return () => {
      clearTimers();
      stopCamera();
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
      setCameraError(
        'Camera unavailable in this browser. Upload or use demo poses.',
      );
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
      setCameraError(
        'Camera permission unavailable. Upload a photo or try demo poses.',
      );
      return null;
    }
  }, []);

  const scrollToPhotoBooth = useCallback(
    (targetSlot?: {side: SlotTargetSide; index: number}) => {
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          if (targetSlot) {
            const box = document.querySelector<HTMLElement>(
              `[data-slot-box="${targetSlot.side}-${targetSlot.index}"]`,
            );
            if (box) {
              box.scrollIntoView({behavior: 'smooth', block: 'center'});
              return;
            }
          }
          stripSectionRef.current?.scrollIntoView({
            behavior: 'smooth',
            block: 'start',
          });
        });
      });
    },
    [],
  );

  const findSlotVideo = (
    side: SlotTargetSide,
    index: number,
  ): HTMLVideoElement | null => {
    const exact = document.querySelector<HTMLVideoElement>(
      `video[data-slot="${side}-${index}"]`,
    );
    if (exact && exact.srcObject) return exact;
    const videos = Array.from(document.querySelectorAll('video'));
    return (
      videos.find((v) => v.srcObject && v.readyState >= 2) ??
      videos.find((v) => v.srcObject) ??
      exact ??
      null
    );
  };

  const finishTogetherCapture = useCallback(
    (token: number) => {
      if (token !== captureTokenRef.current) return;
      clearTimers();
      setActiveSlot(null);
      setCountdown(null);
      stopCamera();
      setMode('printing');
      sfxEngine.playPaperFeed();
      advanceTimerRef.current = window.setTimeout(() => {
        if (token !== captureTokenRef.current) return;
        setMode('final');
      }, 2250);
    },
    [clearTimers, stopCamera],
  );

  const finishHalfCapture = useCallback(
    async (
      side: 'left' | 'right',
      updatedPhotos: (string | null)[],
      token: number,
    ) => {
      if (token !== captureTokenRef.current) return;
      clearTimers();
      setActiveSlot(null);
      setCountdown(null);
      stopCamera();

      const completed = updatedPhotos.map((p) => p ?? '');
      const rightCompleted = rightPhotosRef.current.map((p) => p ?? '');
      const leftCompleted = leftPhotosRef.current.map((p) => p ?? '');
      const bothHalvesComplete =
        side === 'right'
          ? leftPhotosRef.current.every(Boolean) && completed.every(Boolean)
          : completed.every(Boolean) && rightPhotosRef.current.every(Boolean);

      if (side === 'left' && !bothHalvesComplete) {
        setSavingSession(true);
        const result = await createBoothSession(completed, filterIdRef.current);
        if (token !== captureTokenRef.current) {
          setSavingSession(false);
          return;
        }
        setSessionId(result.session.id);
        setShareUrl(result.shareUrl);
        setSyncMode(result.syncMode);
        setSyncError(result.syncError ?? null);
        setSavingSession(false);
        setMode('share-ready');
      } else {
        setSavingSession(true);
        const activeSessionId = sessionIdRef.current;
        if (activeSessionId) {
          await completeBoothSession(
            activeSessionId,
            side === 'right' ? completed : rightCompleted,
            side === 'left' ? completed : leftCompleted,
            filterIdRef.current,
          );
          setShareUrl(buildShortShareUrl(activeSessionId, {view: 'final'}));
        }
        if (token !== captureTokenRef.current) {
          setSavingSession(false);
          return;
        }
        setSavingSession(false);
        setMode('printing');
        sfxEngine.playPaperFeed();
        advanceTimerRef.current = window.setTimeout(() => {
          if (token !== captureTokenRef.current) return;
          setMode('final');
        }, 2250);
      }
    },
    [clearTimers, stopCamera],
  );

  const runPoseCountdown = useCallback(
    (
      side: SlotTargetSide,
      index: number,
      singleShotOnly: boolean,
      token: number,
    ) => {
      if (token !== captureTokenRef.current) return;
      clearTimers();
      setActiveSlot({side, index});
      setCountdown(3);
      sfxEngine.playCountdownTick(false);

      let remaining = 3;

      const captureWhenReady = (attemptsLeft: number) => {
        if (token !== captureTokenRef.current) return;
        const video = findSlotVideo(side, index);
        if (
          (!video || video.readyState < 2 || video.videoWidth === 0) &&
          attemptsLeft > 0
        ) {
          countdownTimerRef.current = window.setTimeout(() => {
            captureWhenReady(attemptsLeft - 1);
          }, 80);
          return;
        }

        if (!video) {
          setCountdown(null);
          return;
        }

        if (side === 'together') {
          const pair = captureTogetherFrameRaw(video, true);
          if (!pair) {
            setCountdown(null);
            return;
          }

          sfxEngine.playShutter();
          setFlashSlot({side: 'together', index});
          window.setTimeout(() => setFlashSlot(null), 380);

          const nextLeft = [...leftPhotosRef.current];
          const nextRight = [...rightPhotosRef.current];
          nextLeft[index] = pair.left;
          nextRight[index] = pair.right;
          leftPhotosRef.current = nextLeft;
          rightPhotosRef.current = nextRight;
          setLeftPhotos(nextLeft);
          setRightPhotos(nextRight);

          advanceTimerRef.current = window.setTimeout(() => {
            if (token !== captureTokenRef.current) return;
            const isRowFilled = (i: number) =>
              Boolean(nextLeft[i] && nextRight[i]);
            if (singleShotOnly) {
              const firstEmpty = [0, 1, 2, 3].find((i) => !isRowFilled(i));
              if (firstEmpty === undefined) {
                finishTogetherCapture(token);
              } else {
                runPoseCountdown('together', firstEmpty, false, token);
              }
            } else if (index < 3) {
              const nextEmpty = [0, 1, 2, 3].find(
                (i) => i > index && !isRowFilled(i),
              );
              if (nextEmpty !== undefined) {
                runPoseCountdown('together', nextEmpty, false, token);
              } else if ([0, 1, 2, 3].every(isRowFilled)) {
                finishTogetherCapture(token);
              }
            } else if ([0, 1, 2, 3].every(isRowFilled)) {
              finishTogetherCapture(token);
            }
          }, 520);
          return;
        }

        const captured = captureVideoFrameRaw(video, true);
        if (!captured) {
          setCountdown(null);
          return;
        }

        sfxEngine.playShutter();
        setFlashSlot({side, index});
        window.setTimeout(() => setFlashSlot(null), 380);

        const next =
          side === 'left'
            ? [...leftPhotosRef.current]
            : [...rightPhotosRef.current];
        next[index] = captured;

        if (side === 'left') {
          leftPhotosRef.current = next;
          setLeftPhotos(next);
        } else {
          rightPhotosRef.current = next;
          setRightPhotos(next);
        }

        advanceTimerRef.current = window.setTimeout(() => {
          if (token !== captureTokenRef.current) return;
          if (singleShotOnly) {
            const firstEmpty = next.findIndex((item) => !item);
            if (firstEmpty === -1) {
              void finishHalfCapture(side, next, token);
            } else {
              runPoseCountdown(side, firstEmpty, false, token);
            }
          } else if (index < 3) {
            const nextEmpty = next.findIndex((item, i) => i > index && !item);
            if (nextEmpty !== -1) {
              runPoseCountdown(side, nextEmpty, false, token);
            } else if (next.every(Boolean)) {
              void finishHalfCapture(side, next, token);
            }
          } else if (next.every(Boolean)) {
            void finishHalfCapture(side, next, token);
          }
        }, 520);
      };

      const step = () => {
        if (token !== captureTokenRef.current) return;
        remaining -= 1;
        if (remaining > 0) {
          setCountdown(remaining);
          sfxEngine.playCountdownTick(remaining === 1);
          countdownTimerRef.current = window.setTimeout(step, 900);
          return;
        }

        setCountdown(null);
        captureWhenReady(15);
      };

      countdownTimerRef.current = window.setTimeout(step, 900);
    },
    [clearTimers, finishHalfCapture, finishTogetherCapture],
  );

  const startBoothAudioIfReady = () => {
    const audio = audioRef.current;
    if (audio && audioUrl && audio.paused && !userPausedRef.current) {
      void audio
        .play()
        .then(() => setNeedsPlayGesture(false))
        .catch(() => {});
    }
  };

  const handleStartCapture = async (side: 'left' | 'right') => {
    clearTimers();
    captureTokenRef.current += 1;
    const token = captureTokenRef.current;

    setSessionError(null);
    setCountdown(null);
    if (side === 'left') {
      setIsTogetherSession(false);
    }
    startBoothAudioIfReady();

    const list = side === 'left' ? leftPhotosRef.current : rightPhotosRef.current;
    const firstEmpty = list.findIndex((item) => !item);
    const startIdx = firstEmpty === -1 ? 0 : firstEmpty;

    setMode(side === 'left' ? 'capturing-left' : 'capturing-right');
    setActiveSlot({side, index: startIdx});
    scrollToPhotoBooth();

    const media = await ensureCamera();
    if (token !== captureTokenRef.current) return;

    if (media) {
      advanceTimerRef.current = window.setTimeout(() => {
        if (token !== captureTokenRef.current) return;
        runPoseCountdown(side, startIdx, false, token);
      }, 300);
    } else {
      setActiveSlot({side, index: startIdx});
      setCountdown(null);
    }
  };

  const handleStartTogether = async () => {
    clearTimers();
    captureTokenRef.current += 1;
    const token = captureTokenRef.current;

    setSessionError(null);
    setCountdown(null);
    setIsTogetherSession(true);
    setShareUrl('');
    setSessionId(null);
    setLeftPhotos([...EMPTY_HALVES]);
    setRightPhotos([...EMPTY_HALVES]);
    leftPhotosRef.current = [...EMPTY_HALVES];
    rightPhotosRef.current = [...EMPTY_HALVES];
    startBoothAudioIfReady();

    setMode('capturing-together');
    setActiveSlot({side: 'together', index: 0});
    scrollToPhotoBooth();

    const media = await ensureCamera();
    if (token !== captureTokenRef.current) return;

    if (media) {
      advanceTimerRef.current = window.setTimeout(() => {
        if (token !== captureTokenRef.current) return;
        runPoseCountdown('together', 0, false, token);
      }, 300);
    } else {
      setActiveSlot({side: 'together', index: 0});
      setCountdown(null);
    }
  };

  const handleRetakeSlot = async (side: SlotTargetSide, index: number) => {
    clearTimers();
    captureTokenRef.current += 1;
    const token = captureTokenRef.current;

    setCountdown(null);
    setFlashSlot(null);

    if (side === 'together') {
      const nextLeft = [...leftPhotosRef.current];
      const nextRight = [...rightPhotosRef.current];
      nextLeft[index] = null;
      nextRight[index] = null;
      leftPhotosRef.current = nextLeft;
      rightPhotosRef.current = nextRight;
      setLeftPhotos(nextLeft);
      setRightPhotos(nextRight);
      setIsTogetherSession(true);
      setMode('capturing-together');
    } else if (side === 'left') {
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

    setActiveSlot({side, index});
    scrollToPhotoBooth({side, index});

    const media = await ensureCamera();
    if (token !== captureTokenRef.current) return;

    if (media) {
      advanceTimerRef.current = window.setTimeout(() => {
        if (token !== captureTokenRef.current) return;
        runPoseCountdown(side, index, true, token);
      }, 240);
    } else {
      setActiveSlot({side, index});
      setCountdown(null);
    }
  };

  const commitTogetherRow = (
    index: number,
    leftDataUrl: string,
    rightDataUrl: string,
  ) => {
    clearTimers();
    captureTokenRef.current += 1;
    const token = captureTokenRef.current;

    sfxEngine.playShutter();
    setFlashSlot({side: 'together', index});
    window.setTimeout(() => setFlashSlot(null), 380);

    const nextLeft = [...leftPhotosRef.current];
    const nextRight = [...rightPhotosRef.current];
    nextLeft[index] = leftDataUrl;
    nextRight[index] = rightDataUrl;
    leftPhotosRef.current = nextLeft;
    rightPhotosRef.current = nextRight;
    setLeftPhotos(nextLeft);
    setRightPhotos(nextRight);

    const nextEmpty = [0, 1, 2, 3].find(
      (i) => !nextLeft[i] || !nextRight[i],
    );
    if (nextEmpty === undefined) {
      finishTogetherCapture(token);
    } else {
      setActiveSlot({side: 'together', index: nextEmpty});
    }
  };

  const commitSlotFrame = (
    side: 'left' | 'right',
    index: number,
    frameDataUrl: string,
  ) => {
    clearTimers();
    captureTokenRef.current += 1;
    const token = captureTokenRef.current;

    sfxEngine.playShutter();
    setFlashSlot({side, index});
    window.setTimeout(() => setFlashSlot(null), 380);

    if (side === 'left') {
      const next = [...leftPhotosRef.current];
      next[index] = frameDataUrl;
      leftPhotosRef.current = next;
      setLeftPhotos(next);

      const nextEmpty = next.findIndex((item) => !item);
      if (nextEmpty === -1) {
        void finishHalfCapture('left', next, token);
      } else {
        setActiveSlot({side: 'left', index: nextEmpty});
      }
    } else {
      const next = [...rightPhotosRef.current];
      next[index] = frameDataUrl;
      rightPhotosRef.current = next;
      setRightPhotos(next);

      const nextEmpty = next.findIndex((item) => !item);
      if (nextEmpty === -1) {
        void finishHalfCapture('right', next, token);
      } else {
        setActiveSlot({side: 'right', index: nextEmpty});
      }
    }
  };

  const handleUploadSlot = async (
    side: SlotTargetSide,
    index: number,
    file: File,
  ) => {
    clearTimers();
    captureTokenRef.current += 1;
    setCountdown(null);
    try {
      if (side === 'together') {
        const pair = await processUploadedFileTogether(file);
        commitTogetherRow(index, pair.left, pair.right);
      } else {
        const processed = await processUploadedFileRaw(file);
        commitSlotFrame(side, index, processed);
      }
    } catch {
      setCameraError('Could not read that image. Please choose a valid photo.');
    }
  };

  const handleUseDemoSlot = (side: SlotTargetSide, index: number) => {
    clearTimers();
    captureTokenRef.current += 1;
    setCountdown(null);
    if (side === 'together') {
      const pair = createDemoPoseTogether(index);
      commitTogetherRow(index, pair.left, pair.right);
      return;
    }
    const demo = createDemoPoseFrame(side, index);
    if (demo) {
      commitSlotFrame(side, index, demo);
    }
  };

  const handleRetakeAllLeft = () => {
    clearTimers();
    captureTokenRef.current += 1;
    stopCamera();
    setLeftPhotos([...EMPTY_HALVES]);
    leftPhotosRef.current = [...EMPTY_HALVES];
    setActiveSlot(null);
    setCountdown(null);
    setShareUrl('');
    setSessionId(null);
    setIsTogetherSession(false);
    setMode('landing');
  };

  const handleResetToStart = () => {
    clearTimers();
    captureTokenRef.current += 1;
    stopCamera();
    setShow3DView(false);
    setLeftPhotos([...EMPTY_HALVES]);
    setRightPhotos([...EMPTY_HALVES]);
    leftPhotosRef.current = [...EMPTY_HALVES];
    rightPhotosRef.current = [...EMPTY_HALVES];
    setShareUrl('');
    setSessionId(null);
    setActiveSlot(null);
    setCountdown(null);
    setSessionError(null);
    setActionNotice(null);
    setIsTogetherSession(false);
    try {
      if (window.location.search || window.location.hash) {
        window.history.replaceState({}, '', window.location.pathname || '/');
      }
    } catch {
      // Ignore history errors in restricted embedded contexts
    }
    setMode('landing');
  };

  const handleCopyOnly = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2400);
    } catch {
      try {
        const input = document.createElement('input');
        input.value = shareUrl;
        document.body.appendChild(input);
        input.select();
        document.execCommand('copy');
        document.body.removeChild(input);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2400);
      } catch {
        setActionNotice('Copy failed — select and copy the link manually.');
      }
    }
  };

  const handleCopyOrShareLink = async (isCompletedFinal = false) => {
    if (!shareUrl) return;
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: isCompletedFinal
            ? 'other half — Our finished Christmas photobooth strip'
            : 'other half — Finish our Christmas photobooth strip',
          text: isCompletedFinal
            ? 'Both halves are complete! Open this link to view and save our finished photobooth strip.'
            : 'I took my half of 4 poses. Open this link to finish yours!',
          url: shareUrl,
        });
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2400);
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        // Fall back to clipboard
      }
    }
    await handleCopyOnly();
  };

  const handleSavePng = async () => {
    setExportingPng(true);
    setActionNotice(null);
    try {
      const footerLabel = isTogetherSession
        ? '4 POSES  ·  1 SONG  ·  TOGETHER'
        : undefined;
      const ok = await downloadCompositeStripPng(
        leftPhotos,
        rightPhotos,
        filterId,
        footerLabel,
      );
      if (!ok) {
        setActionNotice(
          'Download blocked by browser — try Share / Save to Gallery.',
        );
      }
    } catch {
      setActionNotice('Could not prepare strip image. Please try again.');
    } finally {
      setExportingPng(false);
    }
  };

  const handleShareToGallery = async () => {
    setSharingPng(true);
    setActionNotice(null);
    try {
      const footerLabel = isTogetherSession
        ? '4 POSES  ·  1 SONG  ·  TOGETHER'
        : undefined;
      const outcome = await shareCompositeStripPng(
        leftPhotos,
        rightPhotos,
        filterId,
        footerLabel,
      );
      if (outcome === 'downloaded') {
        setActionNotice('Saved PNG strip directly to your downloads.');
        window.setTimeout(() => setActionNotice(null), 3000);
      }
    } catch {
      setActionNotice('Could not share strip right now. Try Save This Strip.');
    } finally {
      setSharingPng(false);
    }
  };

  const displayedLyricIndex = useMemo(() => {
    if (
      (mode === 'capturing-left' ||
        mode === 'capturing-right' ||
        mode === 'capturing-together') &&
      activeSlot !== null
    ) {
      return activeSlot.index;
    }
    return previewPoseIndex;
  }, [mode, activeSlot, previewPoseIndex]);

  const activeLyric = POSE_LYRICS[displayedLyricIndex];
  const activeCue = POSE_CUES[displayedLyricIndex];

  const headlineLines = useMemo(() => {
    if (loadingSession) return ['OPENING', 'YOUR BOOTH'];
    if (mode === 'share-ready') return ['YOUR HALF', 'IS READY'];
    if (mode === 'partner-waiting') return ['YOUR HALF', 'IS WAITING'];
    if (
      mode === 'capturing-left' ||
      mode === 'capturing-right' ||
      mode === 'capturing-together'
    ) {
      return [`POSE 0${(activeSlot?.index ?? 0) + 1}`, 'OF 04'];
    }
    if (mode === 'printing') return ['PRINTING', 'TOGETHER'];
    if (mode === 'final') return ['BOTH HALVES', 'COMPLETE'];
    return ['4 POSES', '1 SONG', '2 CITIES'];
  }, [loadingSession, mode, activeSlot]);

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
    if (mode === 'capturing-together') {
      return cameraError
        ? cameraError
        : `Stand side-by-side in one frame! ${activeCue}.`;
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
    return 'Snap your half and send the link across cities—or choose Together to take all 4 poses side-by-side on one phone.';
  }, [sessionError, loadingSession, mode, cameraError, activeCue]);

  const activeCaptureSide: SlotTargetSide | null =
    activeSlot?.side ??
    (mode === 'capturing-together'
      ? 'together'
      : mode === 'capturing-left'
        ? 'left'
        : mode === 'capturing-right'
          ? 'right'
          : null);

  const renderAudioControlBar = (compact = false) => (
    <div className="w-full border border-[#111111]/18 bg-[#FAF8F5] p-3">
      {audioUrl ? (
        <div className="flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <Music className="h-4 w-4 shrink-0 text-[#111111]" />
              <span className="truncate text-sm font-semibold text-[#111111]">
                {audioTrackName}
              </span>
            </div>
            {audioTrackName !== DEFAULT_UPLOADED_AUDIO_NAME && (
              <button
                type="button"
                onClick={() => void handleClearAudio()}
                className="text-xs font-medium uppercase tracking-wider text-[#5A5650] underline hover:text-[#111111] shrink-0"
              >
                Clear
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <motion.button
              type="button"
              whileTap={{scale: 0.95}}
              onClick={handleTogglePlayPause}
              className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 bg-[#111111] px-4 py-2 text-sm font-semibold uppercase tracking-wider text-white hover:bg-[#262626] whitespace-nowrap"
            >
              {isAudioPlaying ? (
                <>
                  <Pause className="h-4 w-4 fill-current" />
                  <span>PAUSE</span>
                </>
              ) : (
                <>
                  <Play className="h-4 w-4 fill-current" />
                  <span>PLAY</span>
                </>
              )}
            </motion.button>

            <motion.button
              type="button"
              whileTap={{scale: 0.95}}
              onClick={() => setIsMuted((m) => !m)}
              aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
              className="inline-flex min-h-[48px] items-center justify-center gap-1.5 border border-[#111111]/25 bg-white px-3.5 py-2 text-sm font-semibold uppercase tracking-wider text-[#111111] hover:border-[#111111] whitespace-nowrap"
            >
              {isMuted ? (
                <VolumeX className="h-4 w-4" />
              ) : (
                <Volume2 className="h-4 w-4" />
              )}
              <span>{isMuted ? 'MUTED' : 'MUTE'}</span>
            </motion.button>

            <motion.button
              type="button"
              whileTap={{scale: 0.95}}
              onClick={() => audioInputRef.current?.click()}
              className="inline-flex min-h-[48px] items-center justify-center gap-1.5 border border-[#111111]/25 bg-white px-3.5 py-2 text-sm font-semibold uppercase tracking-wider text-[#111111] hover:border-[#111111] whitespace-nowrap"
            >
              <Upload className="h-4 w-4" />
              <span>{compact ? 'CHANGE' : 'UPLOAD AUDIO'}</span>
            </motion.button>
          </div>

          {!compact && (
            <label className="flex items-center gap-3 pt-0.5 text-sm text-[#5A5650]">
              <span className="font-mono text-xs uppercase tracking-wider">
                VOL
              </span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={isMuted ? 0 : volume}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setVolume(val);
                  if (val > 0 && isMuted) setIsMuted(false);
                }}
                aria-label="Audio volume"
                className="h-2 w-full cursor-pointer accent-[#111111]"
              />
            </label>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium text-[#423F3A]">
            No soundtrack loaded yet. Upload your own audio track to play in the
            booth.
          </p>
          <motion.button
            type="button"
            whileTap={{scale: 0.96}}
            onClick={() => audioInputRef.current?.click()}
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 bg-[#111111] px-4 py-2 text-sm font-semibold uppercase tracking-wider text-white hover:bg-[#262626]"
          >
            <Upload className="h-4 w-4" />
            <span>UPLOAD AUDIO</span>
          </motion.button>
        </div>
      )}
    </div>
  );

  return (
    <div className="relative min-h-[100dvh] bg-[#F3F0EC] text-[#111111] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      {/* Real HTML5 Audio Element Playing the User's Uploaded Track */}
      <audio
        ref={audioRef}
        src={audioUrl ?? undefined}
        loop
        playsInline
        onPlay={() => setIsAudioPlaying(true)}
        onPause={() => setIsAudioPlaying(false)}
        onEnded={() => setIsAudioPlaying(false)}
      />

      {/* User Audio Upload File Input */}
      <input
        ref={audioInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.m4a,.ogg,.mpeg"
        className="hidden"
        onChange={(e) => void handleUploadAudioFile(e)}
      />

      {/* Hidden Fallback Photo Upload Input */}
      <input
        ref={fallbackFileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file && activeSlot) {
            void handleUploadSlot(activeSlot.side, activeSlot.index, file);
          }
          e.target.value = '';
        }}
      />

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
          footerLabel={
            isTogetherSession ? '4 POSES  ·  1 SONG  ·  TOGETHER' : undefined
          }
          onSavePng={handleSavePng}
          onClose={() => setShow3DView(false)}
        />
      )}

      {/* Mobile Compact Header */}
      <header className="relative z-10 flex items-center justify-between gap-2 border-b border-[#111111]/12 px-4 py-3 lg:hidden">
        <div className="flex items-center gap-2 shrink-0">
          <motion.div
            whileTap={{scale: 0.94}}
            className="flex items-center justify-center"
          >
            <OtherHalfBrandIcon className="h-7 w-7 text-[#111111]" />
          </motion.div>
          <span className="font-display text-2xl font-bold tracking-tight lowercase leading-none">
            other half
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <motion.button
            type="button"
            whileTap={{scale: 0.94}}
            onClick={handleTogglePlayPause}
            className="inline-flex min-h-[44px] items-center gap-1.5 border border-[#111111] bg-[#111111] px-3 py-2 text-sm font-semibold uppercase tracking-wider text-white whitespace-nowrap shrink-0"
          >
            {audioUrl ? (
              isAudioPlaying ? (
                <>
                  <Pause className="h-4 w-4 fill-current" />
                  <span>PAUSE</span>
                </>
              ) : (
                <>
                  <Play className="h-4 w-4 fill-current" />
                  <span>PLAY</span>
                </>
              )
            ) : (
              <>
                <Upload className="h-4 w-4" />
                <span>AUDIO</span>
              </>
            )}
          </motion.button>

          <motion.button
            type="button"
            whileTap={{scale: 0.94}}
            onClick={() => audioInputRef.current?.click()}
            aria-label="Upload audio file"
            className="inline-flex min-h-[44px] items-center justify-center border border-[#111111]/25 bg-[#FAF8F5] px-3 py-2 text-sm font-semibold text-[#111111] shrink-0"
          >
            <Upload className="h-4 w-4" />
          </motion.button>
        </div>
      </header>

      {/* Main Responsive Layout */}
      <main className="relative z-10 mx-auto grid max-w-[1400px] grid-cols-1 gap-6 px-4 py-5 sm:px-8 lg:min-h-[100dvh] lg:grid-cols-[minmax(300px,1fr)_auto_minmax(300px,1fr)] lg:items-center lg:gap-10 xl:gap-14 lg:py-8">
        {/* MOBILE-ONLY TOP LYRIC BANNER */}
        <div className="order-1 text-center lg:hidden">
          <p className="font-mono text-sm uppercase tracking-[0.14em] text-[#5A5650] tabular-nums">
            POSE 0{displayedLyricIndex + 1} / 04
          </p>
          <KineticLyric
            text={`“${activeLyric}”`}
            poseKey={`mobile-${displayedLyricIndex}`}
            beatActive={isAudioPlaying}
            className="mt-1 text-[clamp(1.85rem,6.8vw,2.5rem)] leading-[0.94] text-balance"
          />
        </div>

        {/* LEFT COLUMN (Desktop: Col 1; Mobile: Col/Row 3 ergonomic thumb zone) */}
        <section className="order-3 lg:order-1 flex flex-col items-start lg:max-w-[390px]">
          <div className="hidden lg:flex flex-col items-start mb-6">
            <motion.div
              whileHover={{rotate: 6, scale: 1.06}}
              className="cursor-pointer"
            >
              <OtherHalfBrandIcon className="h-9 w-9 text-[#111111]" />
            </motion.div>
            <span className="mt-2 font-display text-3xl font-bold tracking-tight lowercase leading-none">
              other half
            </span>
          </div>

          <KineticHeadline
            lines={headlineLines}
            className="text-[clamp(2.65rem,9vw,4.35rem)]"
          />

          <p className="mt-3.5 max-w-[38ch] text-[clamp(0.9375rem,3.6vw,1.0625rem)] leading-relaxed text-[#3D3A35]">
            {leftDescription}
          </p>

          {/* Horizontal Film Filter Selector Bar */}
          {mode !== 'printing' && (
            <div className="mt-5 w-full">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-mono text-sm font-medium uppercase tracking-[0.12em] text-[#5A5650]">
                  FILTER
                </span>
                <span className="font-mono text-sm font-semibold text-[#111111]">
                  {FILTER_PRESETS.find((f) => f.id === filterId)?.label}
                </span>
              </div>
              <div
                role="tablist"
                aria-label="Photobooth film filters"
                className="no-scrollbar flex w-full items-center gap-2 overflow-x-auto pb-1"
              >
                {FILTER_PRESETS.map((preset) => {
                  const active = filterId === preset.id;
                  return (
                    <motion.button
                      key={preset.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      whileTap={{scale: 0.94}}
                      onClick={() => setFilterId(preset.id)}
                      className={`min-h-[48px] px-3.5 py-2 text-sm font-semibold uppercase tracking-wider transition-colors whitespace-nowrap shrink-0 border ${
                        active
                          ? 'border-[#111111] bg-[#111111] text-white'
                          : 'border-[#111111]/25 bg-[#FAF8F5] text-[#111111] hover:border-[#111111]'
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
          <div className="mt-5 flex w-full flex-col gap-2.5 sm:max-w-[360px]">
            {mode === 'landing' && (
              <div className="flex w-full flex-col gap-2.5">
                <motion.button
                  type="button"
                  whileHover={{rotate: -0.6}}
                  whileTap={{scale: 0.96}}
                  onClick={() => void handleStartCapture('left')}
                  className="inline-flex min-h-[52px] w-full items-center justify-center gap-2.5 bg-[#111111] px-6 py-3 font-display text-xl sm:text-2xl font-bold uppercase tracking-wider text-white transition-colors hover:bg-[#262626] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>START · 2 CITIES</span>
                  <Play className="h-5 w-5 fill-current" />
                </motion.button>

                <motion.button
                  type="button"
                  whileHover={{rotate: 0.5}}
                  whileTap={{scale: 0.96}}
                  onClick={() => void handleStartTogether()}
                  className="inline-flex min-h-[52px] w-full items-center justify-center gap-2.5 border border-[#111111] bg-[#FAF8F5] px-6 py-3 font-display text-xl sm:text-2xl font-bold uppercase tracking-wider text-[#111111] transition-colors hover:bg-[#EAE5DD] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Users className="h-5 w-5" />
                  <span>TOGETHER · 1 PHONE</span>
                </motion.button>
              </div>
            )}

            {mode === 'partner-waiting' && (
              <motion.button
                type="button"
                whileHover={{rotate: -0.6}}
                whileTap={{scale: 0.96}}
                onClick={() => void handleStartCapture('right')}
                className="inline-flex min-h-[52px] w-full items-center justify-center gap-2.5 bg-[#111111] px-6 py-3 font-display text-2xl font-bold uppercase tracking-wider text-white transition-colors hover:bg-[#262626] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>START</span>
                <Play className="h-5 w-5 fill-current" />
              </motion.button>
            )}

            {(mode === 'capturing-left' ||
              mode === 'capturing-right' ||
              mode === 'capturing-together') && (
              <div className="flex flex-col gap-2">
                <div className="grid grid-cols-2 gap-2">
                  <motion.button
                    type="button"
                    whileTap={{scale: 0.95}}
                    onClick={() => fallbackFileRef.current?.click()}
                    className="inline-flex min-h-[48px] items-center justify-center gap-1.5 border border-[#111111] bg-[#FAF8F5] px-3 py-2 text-sm font-semibold uppercase tracking-wider text-[#111111] transition-colors hover:bg-[#EAE5DD] whitespace-nowrap shrink-0"
                  >
                    <Upload className="h-4 w-4" />
                    <span>Upload Pose</span>
                  </motion.button>
                  <motion.button
                    type="button"
                    whileTap={{scale: 0.95}}
                    onClick={() => {
                      const targetSide = activeSlot?.side ?? activeCaptureSide;
                      const targetIdx = activeSlot?.index ?? 0;
                      if (targetSide) {
                        handleUseDemoSlot(targetSide, targetIdx);
                      }
                    }}
                    className="inline-flex min-h-[48px] items-center justify-center gap-1.5 border border-[#111111] bg-[#FAF8F5] px-3 py-2 text-sm font-semibold uppercase tracking-wider text-[#111111] transition-colors hover:bg-[#EAE5DD] whitespace-nowrap shrink-0"
                  >
                    <Sparkles className="h-4 w-4" />
                    <span>Demo Pose</span>
                  </motion.button>
                </div>
                <motion.button
                  type="button"
                  whileTap={{scale: 0.95}}
                  onClick={handleResetToStart}
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 border border-[#111111]/25 bg-transparent px-5 py-2 text-sm font-semibold uppercase tracking-wider text-[#111111] transition-colors hover:bg-[#EAE5DD] whitespace-nowrap shrink-0"
                >
                  <X className="h-4 w-4" />
                  <span>Cancel Booth</span>
                </motion.button>
              </div>
            )}

            {mode === 'share-ready' && (
              <>
                {shareUrl && (
                  <div className="flex w-full flex-col gap-1.5 border border-[#111111]/25 bg-[#FAF8F5] p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs uppercase tracking-wider text-[#5A5650]">
                        SHORT LINK
                      </span>
                      <span className="font-mono text-xs text-[#111111]">
                        {syncMode === 'local' ? 'LOCAL ONLY' : 'CROSS-DEVICE'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-mono text-sm font-medium text-[#111111] select-all">
                        {shareUrl}
                      </span>
                      <motion.button
                        type="button"
                        whileTap={{scale: 0.94}}
                        onClick={() => void handleCopyOnly()}
                        className="inline-flex min-h-[40px] items-center gap-1.5 border border-[#111111] bg-white px-3 py-1.5 font-mono text-xs font-semibold uppercase tracking-wider text-[#111111] hover:bg-[#EAE5DD] shrink-0"
                      >
                        {copied ? (
                          <>
                            <Check className="h-3.5 w-3.5" />
                            <span>COPIED ✓</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            <span>COPY LINK</span>
                          </>
                        )}
                      </motion.button>
                    </div>
                  </div>
                )}

                <motion.button
                  type="button"
                  whileHover={{rotate: -0.5}}
                  whileTap={{scale: 0.96}}
                  onClick={() => void handleCopyOrShareLink()}
                  className="inline-flex min-h-[52px] w-full items-center justify-center gap-2 bg-[#111111] px-6 py-3 font-display text-xl font-bold uppercase tracking-wider text-white transition-colors hover:bg-[#262626] whitespace-nowrap shrink-0"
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
                        <Check className="h-5 w-5" />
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
                        <Share2 className="h-5 w-5" />
                        <span>SEND LINK</span>
                      </motion.span>
                    )}
                  </AnimatePresence>
                </motion.button>

                <motion.button
                  type="button"
                  whileTap={{scale: 0.96}}
                  onClick={handleRetakeAllLeft}
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 border border-[#111111] bg-transparent px-6 py-3 font-display text-xl font-bold uppercase tracking-wider text-[#111111] transition-colors hover:bg-[#EAE5DD] whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>RETAKE</span>
                </motion.button>

                <p className="text-sm text-[#5A5650]">
                  {syncMode === 'local'
                    ? syncError
                      ? `Remote sync failed (${syncError}) — saved locally in this browser for now.`
                      : 'Remote sync is unavailable right now — add VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY (or NEXT_PUBLIC_SUPABASE_*) and redeploy for cross-device sharing.'
                    : 'Synced across devices — send this short link to any phone or browser.'}
                </p>
              </>
            )}

            {mode === 'final' && (
              <div className="flex flex-col gap-2.5 lg:hidden">
                <motion.button
                  type="button"
                  whileTap={{scale: 0.96}}
                  onClick={() => void handleSavePng()}
                  disabled={exportingPng}
                  className="inline-flex min-h-[52px] w-full items-center justify-center gap-2 bg-[#111111] px-6 py-3 font-display text-xl font-bold uppercase tracking-wider text-white transition-colors hover:bg-[#262626] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Download className="h-5 w-5" />
                  <span>{exportingPng ? 'PREPARING...' : 'SAVE THIS STRIP'}</span>
                </motion.button>
                <motion.button
                  type="button"
                  whileTap={{scale: 0.96}}
                  onClick={() => void handleShareToGallery()}
                  disabled={sharingPng}
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 border border-[#111111] bg-white px-5 py-2.5 font-display text-lg font-bold uppercase tracking-wider text-[#111111] transition-colors hover:bg-[#EAE5DD] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Share2 className="h-4 w-4" />
                  <span>
                    {sharingPng ? 'OPENING...' : 'SHARE / SAVE TO GALLERY'}
                  </span>
                </motion.button>
                <motion.button
                  type="button"
                  whileTap={{scale: 0.96}}
                  onClick={() => setShow3DView(true)}
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 border border-[#111111] bg-[#FAF8F5] px-6 py-3 font-display text-xl font-bold uppercase tracking-wider text-[#111111] transition-colors hover:bg-[#EAE5DD] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Box className="h-5 w-5" />
                  <span>3D KEEPSAKE</span>
                </motion.button>

                {shareUrl && (
                  <div className="flex w-full flex-col gap-2 border border-[#111111]/25 bg-[#FAF8F5] p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs uppercase tracking-wider text-[#5A5650]">
                        COMPLETED STRIP LINK
                      </span>
                      <span className="font-mono text-xs text-[#111111]">
                        {syncMode === 'local' ? 'LOCAL' : 'READY TO VIEW'}
                      </span>
                    </div>
                    <span className="truncate font-mono text-xs font-medium text-[#111111] select-all">
                      {shareUrl}
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => void handleCopyOnly()}
                        className="inline-flex min-h-[42px] items-center justify-center gap-1.5 border border-[#111111] bg-white px-3 py-1.5 font-mono text-xs font-semibold uppercase tracking-wider text-[#111111] hover:bg-[#EAE5DD] cursor-pointer"
                      >
                        {copied ? (
                          <>
                            <Check className="h-3.5 w-3.5" />
                            <span>COPIED ✓</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            <span>COPY LINK</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopyOrShareLink(true)}
                        className="inline-flex min-h-[42px] items-center justify-center gap-1.5 bg-[#111111] px-3 py-1.5 font-mono text-xs font-semibold uppercase tracking-wider text-white hover:bg-[#262626] cursor-pointer"
                      >
                        <Share2 className="h-3.5 w-3.5" />
                        <span>SEND LINK</span>
                      </button>
                    </div>
                  </div>
                )}

                {actionNotice && (
                  <p className="font-mono text-xs text-[#5A5650]">
                    {actionNotice}
                  </p>
                )}

                <motion.button
                  type="button"
                  whileTap={{scale: 0.96}}
                  onClick={handleResetToStart}
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 border border-[#111111]/30 bg-transparent px-6 py-3 font-display text-xl font-bold uppercase tracking-wider text-[#111111] transition-colors hover:bg-[#EAE5DD] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>CLOSE</span>
                </motion.button>
              </div>
            )}

            {(loadingSession || savingSession) && (
              <div className="mt-1 flex items-center border border-[#111111]/15 bg-[#FAF8F5] px-3.5 py-2.5">
                <ShutterLoader
                  compact
                  label={
                    loadingSession
                      ? 'Opening booth session...'
                      : 'Saving frames to link...'
                  }
                />
              </div>
            )}

            {/* Mobile Audio Upload & Player Panel */}
            <div className="mt-2 lg:hidden">{renderAudioControlBar(true)}</div>
          </div>
        </section>

        {/* CENTER COLUMN: Interactive 3D-Tilting Seamless 4x2 Photobooth Strip */}
        <section
          ref={stripSectionRef}
          className="order-2 flex scroll-mt-3 flex-col items-center justify-center"
        >
          <PhotoStrip
            mode={mode}
            leftPhotos={leftPhotos}
            rightPhotos={rightPhotos}
            filterId={filterId}
            showGuide={showGuide}
            onToggleGuide={() => setShowGuide((g) => !g)}
            activeSlot={activeSlot}
            countdown={countdown}
            flashSlot={flashSlot}
            stream={stream}
            cameraError={cameraError}
            isTogetherSession={isTogetherSession}
            onRetakeSlot={(side, idx) => void handleRetakeSlot(side, idx)}
            onUploadSlot={(side, idx, file) =>
              void handleUploadSlot(side, idx, file)
            }
            onUseDemoSlot={handleUseDemoSlot}
          />
        </section>

        {/* RIGHT COLUMN (Desktop): Real Uploaded Audio Player + Synced Kinetic Lyrics + Final Strip Actions */}
        <section className="order-4 lg:order-3 hidden lg:flex flex-col items-start justify-between lg:h-full lg:max-h-[700px] lg:py-2 lg:max-w-[380px]">
          <div className="w-full">{renderAudioControlBar(false)}</div>

          {mode === 'final' ? (
            <div className="flex w-full flex-col gap-3 my-auto">
              <p className="font-mono text-sm uppercase tracking-[0.14em] text-[#5A5650]">
                PRINTED STRIP · READY TO KEEP
              </p>
              <motion.button
                type="button"
                whileHover={{rotate: -0.6}}
                whileTap={{scale: 0.96}}
                onClick={() => void handleSavePng()}
                disabled={exportingPng}
                className="inline-flex min-h-[52px] w-full items-center justify-center gap-2.5 bg-[#111111] px-6 py-3 font-display text-xl font-bold uppercase tracking-wider text-white transition-colors hover:bg-[#262626] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="h-5 w-5" />
                <span>{exportingPng ? 'EXPORTING...' : 'SAVE THIS STRIP'}</span>
              </motion.button>
              <motion.button
                type="button"
                whileTap={{scale: 0.96}}
                onClick={() => void handleShareToGallery()}
                disabled={sharingPng}
                className="inline-flex min-h-[52px] w-full items-center justify-center gap-2.5 border border-[#111111] bg-white px-5 py-3 font-display text-lg font-bold uppercase tracking-wider text-[#111111] transition-colors hover:bg-[#EAE5DD] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Share2 className="h-5 w-5" />
                <span>
                  {sharingPng ? 'PREPARING...' : 'SHARE / SAVE TO GALLERY'}
                </span>
              </motion.button>
              <motion.button
                type="button"
                whileTap={{scale: 0.96}}
                onClick={() => setShow3DView(true)}
                className="inline-flex min-h-[52px] w-full items-center justify-center gap-2.5 border border-[#111111] bg-[#FAF8F5] px-6 py-3 font-display text-xl font-bold uppercase tracking-wider text-[#111111] transition-colors hover:bg-[#EAE5DD] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Box className="h-5 w-5" />
                <span>3D KEEPSAKE VIEW</span>
              </motion.button>

              {shareUrl && (
                <div className="flex w-full flex-col gap-2 border border-[#111111]/25 bg-[#FAF8F5] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs uppercase tracking-wider text-[#5A5650]">
                      COMPLETED STRIP LINK
                    </span>
                    <span className="font-mono text-xs text-[#111111]">
                      {syncMode === 'local' ? 'LOCAL' : 'READY TO VIEW'}
                    </span>
                  </div>
                  <span className="truncate font-mono text-xs font-medium text-[#111111] select-all">
                    {shareUrl}
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopyOnly()}
                      className="inline-flex min-h-[42px] items-center justify-center gap-1.5 border border-[#111111] bg-white px-3 py-1.5 font-mono text-xs font-semibold uppercase tracking-wider text-[#111111] hover:bg-[#EAE5DD] cursor-pointer"
                    >
                      {copied ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          <span>COPIED ✓</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          <span>COPY LINK</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopyOrShareLink(true)}
                      className="inline-flex min-h-[42px] items-center justify-center gap-1.5 bg-[#111111] px-3 py-1.5 font-mono text-xs font-semibold uppercase tracking-wider text-white hover:bg-[#262626] cursor-pointer"
                    >
                      <Share2 className="h-3.5 w-3.5" />
                      <span>SEND LINK</span>
                    </button>
                  </div>
                </div>
              )}

              {actionNotice && (
                <p className="font-mono text-xs text-[#5A5650]">
                  {actionNotice}
                </p>
              )}

              <motion.button
                type="button"
                whileTap={{scale: 0.96}}
                onClick={handleResetToStart}
                className="inline-flex min-h-[52px] w-full items-center justify-center gap-2 border border-[#111111]/30 bg-transparent px-6 py-3 font-display text-xl font-bold uppercase tracking-wider text-[#111111] transition-colors hover:bg-[#EAE5DD] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>CLOSE</span>
              </motion.button>
            </div>
          ) : (
            <div className="flex flex-col justify-center my-auto w-full">
              <div className="flex items-center gap-2 font-mono text-sm uppercase tracking-[0.14em] text-[#5A5650] tabular-nums">
                <span>POSE 0{displayedLyricIndex + 1}</span>
                <span aria-hidden="true">/</span>
                <span>04</span>
              </div>

              <KineticLyric
                text={activeLyric}
                poseKey={`desktop-${displayedLyricIndex}`}
                beatActive={isAudioPlaying}
                className="mt-3 text-[clamp(2.35rem,3.6vw,3.45rem)] leading-[0.91] text-balance"
              />

              <p className="mt-4 text-base text-[#4D4A44]">{activeCue}</p>

              {mode !== 'capturing-left' &&
                mode !== 'capturing-right' &&
                mode !== 'capturing-together' && (
                <div className="mt-6 flex items-center gap-2">
                  {POSE_LYRICS.map((lyric, idx) => (
                    <motion.button
                      key={lyric}
                      type="button"
                      whileTap={{scale: 0.94}}
                      onClick={() => setPreviewPoseIndex(idx)}
                      className={`min-h-[44px] px-3.5 py-1.5 font-mono text-sm font-semibold tabular-nums transition-colors ${
                        displayedLyricIndex === idx
                          ? 'bg-[#111111] text-white'
                          : 'border border-[#111111]/25 bg-[#FAF8F5] text-[#111111] hover:border-[#111111]'
                      }`}
                    >
                      0{idx + 1}
                    </motion.button>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="flex w-full items-center justify-between border-t border-[#111111]/12 pt-3 font-mono text-xs uppercase tracking-[0.14em] text-[#5A5650]">
            <span>
              {FILTER_PRESETS.find((f) => f.id === filterId)?.shortLabel} · 4×2
            </span>
            <span>DEC 2026</span>
          </div>
        </section>
      </main>
    </div>
  );
}
