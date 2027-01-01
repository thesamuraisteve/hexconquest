export type SoundEffect =
  | 'select'
  | 'move'
  | 'capture'
  | 'attack'
  | 'bombard'
  | 'recruit'
  | 'merge'
  | 'undo'
  | 'turn'
  | 'victory'
  | 'defeat';

/**
 * Zero-dependency Web Audio synthesizer for crisp tactical SFX.
 * Gracefully degrades in headless/Node environments.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    return this.muted;
  }

  private getContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public play(sfx: SoundEffect): void {
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    switch (sfx) {
      case 'select':
        this.tone(ctx, 520, 620, 0.06, 'sine', 0.07, now);
        break;
      case 'move':
        this.tone(ctx, 210, 160, 0.09, 'triangle', 0.1, now);
        break;
      case 'capture':
        this.tone(ctx, 392, 523.25, 0.1, 'triangle', 0.11, now);
        this.tone(ctx, 523.25, 659.25, 0.14, 'triangle', 0.11, now + 0.08);
        break;
      case 'attack':
        this.tone(ctx, 180, 65, 0.14, 'sawtooth', 0.13, now);
        this.tone(ctx, 420, 140, 0.08, 'square', 0.07, now + 0.02);
        break;
      case 'bombard':
        this.tone(ctx, 140, 42, 0.28, 'sawtooth', 0.16, now);
        this.tone(ctx, 90, 32, 0.3, 'triangle', 0.15, now + 0.04);
        break;
      case 'recruit':
        this.tone(ctx, 660, 880, 0.08, 'sine', 0.09, now);
        this.tone(ctx, 880, 1046, 0.11, 'sine', 0.08, now + 0.07);
        break;
      case 'merge':
        this.tone(ctx, 330, 494, 0.12, 'triangle', 0.12, now);
        this.tone(ctx, 494, 659, 0.16, 'triangle', 0.12, now + 0.09);
        break;
      case 'undo':
        this.tone(ctx, 440, 290, 0.1, 'sine', 0.08, now);
        break;
      case 'turn':
        this.tone(ctx, 294, 392, 0.12, 'sine', 0.08, now);
        break;
      case 'victory':
        [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
          this.tone(ctx, freq, freq, 0.22, 'triangle', 0.12, now + i * 0.11);
        });
        break;
      case 'defeat':
        [392, 349.23, 311.13, 261.63].forEach((freq, i) => {
          this.tone(ctx, freq, freq * 0.96, 0.24, 'sawtooth', 0.09, now + i * 0.14);
        });
        break;
    }
  }

  private tone(
    ctx: AudioContext,
    startFreq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    startTime: number,
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, startTime);
    if (startFreq !== endFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), startTime + duration);
    }
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }
}
