// Short tactile photobooth SFX only (countdown beep, shutter click, dispenser paper feed).
// Music playback is strictly handled by the user's real HTML5 <audio> track.

class BoothSfxEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private muted = false;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined' || this.muted) return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as {webkitAudioContext?: typeof AudioContext})
        .webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.25;
      this.masterGain.connect(this.ctx.destination);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  private playTone(
    freq: number,
    duration: number,
    startTime: number,
    volume: number,
    type: OscillatorType = 'sine',
    attack = 0.008,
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

  playCountdownTick(final = false): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.playTone(final ? 1046.5 : 659.25, final ? 0.16 : 0.1, now, 0.14, 'sine', 0.004);
  }

  playShutter(): void {
    const ctx = this.ensureContext();
    const master = this.masterGain;
    if (!ctx || !master) return;

    const now = ctx.currentTime;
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
    gain.gain.setValueAtTime(0.5, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    noise.start(now);

    this.playTone(140, 0.08, now, 0.16, 'triangle', 0.002);
  }

  playPaperFeed(): void {
    const ctx = this.ensureContext();
    const master = this.masterGain;
    if (!ctx || !master) return;

    const now = ctx.currentTime;
    const dur = 1.65;
    const bufferSize = Math.floor(ctx.sampleRate * dur);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      const t = i / bufferSize;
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

    this.playTone(110, dur * 0.88, now, 0.065, 'triangle', 0.08);
    this.playTone(880, 0.26, now + dur - 0.05, 0.08, 'sine', 0.008);
  }
}

export const sfxEngine = new BoothSfxEngine();
