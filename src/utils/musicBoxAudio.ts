// Web Audio API festive chime synthesizer + photobooth shutter SFX
// Zero external MP3/audio dependencies so playback never breaks offline or due to CORS.

class FestiveAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private loopTimer: number | null = null;
  private isPlaying = false;
  private stepIndex = 0;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as {webkitAudioContext?: typeof AudioContext})
        .webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.28;
      this.masterGain.connect(this.ctx.destination);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private playTone(
    freq: number,
    duration: number,
    startTime: number,
    volume: number,
    type: OscillatorType = 'sine',
    attack = 0.015,
  ): void {
    const ctx = this.ctx;
    const master = this.masterGain;
    if (!ctx || !master) return;

    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);

    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(volume, startTime + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(env);
    env.connect(master);

    osc.start(startTime);
    osc.stop(startTime + duration + 0.03);
  }

  // Nostalgic winter holiday progression inspired by "Last Christmas" (C - Am - Dm - G)
  // 16-step eighth-note cycle at ~108 BPM (278ms per eighth note)
  private scheduleStep(): void {
    const ctx = this.ctx;
    if (!ctx || !this.isPlaying) return;

    const now = ctx.currentTime + 0.03;
    const step = this.stepIndex % 32;

    // Warm electric piano chords every 8 steps (1 bar each: Cmaj7, Am7, Dm7, G9sus4)
    const chords: Record<number, number[]> = {
      0: [261.63, 329.63, 392.0, 493.88], // Cmaj7
      8: [220.0, 261.63, 329.63, 392.0], // Am7
      16: [293.66, 349.23, 440.0, 523.25], // Dm7
      24: [196.0, 293.66, 349.23, 440.0], // G9sus4
    };

    if (chords[step]) {
      for (const note of chords[step]) {
        this.playTone(note, 1.85, now, 0.09, 'triangle', 0.04);
      }
    }

    // Gentle celesta / music-box melody motif
    const melody: Record<number, number> = {
      0: 659.25, // E5 ("Last")
      2: 659.25, // E5 ("Christ-")
      4: 587.33, // D5 ("-mas")
      6: 440.0, // A4 ("I")
      8: 659.25, // E5 ("gave")
      10: 659.25, // E5 ("you")
      11: 698.46, // F5 ("my")
      12: 587.33, // D5 ("heart")
      16: 587.33, // D5 ("But the")
      18: 587.33, // D5 ("ver-")
      20: 523.25, // C5 ("-y")
      22: 587.33, // D5 ("next")
      24: 659.25, // E5 ("day")
      27: 587.33, // D5 ("you")
      29: 523.25, // C5 ("gave it a-")
      31: 493.88, // B4 ("-way")
    };

    if (melody[step]) {
      // Fundamental bell + subtle octave shimmer
      this.playTone(melody[step], 0.58, now, 0.16, 'sine', 0.008);
      this.playTone(melody[step] * 2, 0.3, now, 0.04, 'sine', 0.006);
    }

    this.stepIndex = (this.stepIndex + 1) % 32;
  }

  startMusic(): boolean {
    const ctx = this.ensureContext();
    if (!ctx) return false;
    if (this.isPlaying) return true;

    this.isPlaying = true;
    this.scheduleStep();
    this.loopTimer = window.setInterval(() => {
      this.scheduleStep();
    }, 278);
    return true;
  }

  stopMusic(): void {
    this.isPlaying = false;
    if (this.loopTimer !== null) {
      window.clearInterval(this.loopTimer);
      this.loopTimer = null;
    }
  }

  toggleMusic(): boolean {
    if (this.isPlaying) {
      this.stopMusic();
      return false;
    }
    return this.startMusic();
  }

  getPlaying(): boolean {
    return this.isPlaying;
  }

  playCountdownTick(final = false): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.playTone(final ? 1046.5 : 659.25, final ? 0.18 : 0.11, now, 0.14, 'sine', 0.005);
  }

  playShutter(): void {
    const ctx = this.ensureContext();
    const master = this.masterGain;
    if (!ctx || !master) return;

    const now = ctx.currentTime;
    // Crisp mechanical shutter click using short filtered white noise + low thump
    const bufferSize = Math.floor(ctx.sampleRate * 0.065);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.25));
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2200, now);
    filter.Q.setValueAtTime(1.2, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.55, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    noise.start(now);

    this.playTone(140, 0.08, now, 0.18, 'triangle', 0.002);
  }

  playPaperFeed(): void {
    const ctx = this.ensureContext();
    const master = this.masterGain;
    if (!ctx || !master) return;

    const now = ctx.currentTime;
    const dur = 1.65;

    // Gentle tactile paper-sliding rustle (bandpass filtered noise)
    const bufferSize = Math.floor(ctx.sampleRate * dur);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      const t = i / bufferSize;
      // Subtle stepper roller pulses every ~160ms
      const pulse = 0.65 + 0.35 * Math.sin(t * Math.PI * 18);
      data[i] = (Math.random() * 2 - 1) * pulse;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1450, now);
    filter.frequency.linearRampToValueAtTime(980, now + dur);
    filter.Q.setValueAtTime(1.5, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.22, now + 0.12);
    gain.gain.setValueAtTime(0.18, now + dur - 0.35);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + dur);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    noise.start(now);

    // Subtle warm motor hum
    this.playTone(110, dur * 0.88, now, 0.065, 'triangle', 0.08);
    // Final crisp cut-off chime when strip clears the slot
    this.playTone(880, 0.28, now + dur - 0.05, 0.09, 'sine', 0.008);
  }
}

export const audioEngine = new FestiveAudioEngine();
