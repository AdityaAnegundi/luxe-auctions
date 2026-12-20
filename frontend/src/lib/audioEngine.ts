/**
 * LuxeAuctions zero-dependency procedural Web Audio synthesizer.
 * Refined, restrained acoustics inspired by a quiet Geneva/London saleroom:
 * - Soft tactile glass click (HUD & theme toggles)
 * - Acoustic shimmer/whoosh (X-Ray, Explode, Labels inspection modes)
 * - Warm crystal/brass chime (accepted bids & incoming WS bids)
 * - Muted two-tone alert (outbid)
 * - Mechanical watch-tick pulse (final 10 seconds)
 * - Soft harmonic swell (anti-sniping soft-close clock extension)
 * - Crisp wooden auctioneer gavel double-strike (lot closed / won)
 */

const STORAGE_MUTED = "luxe_audio_muted";
const STORAGE_VOLUME = "luxe_audio_volume";

class LuxeAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted: boolean;
  private volume: number;

  constructor() {
    const store = typeof window !== "undefined" && window.localStorage ? window.localStorage : null;
    this.muted = store ? store.getItem(STORAGE_MUTED) === "true" : false;
    const storedVol = store ? Number(store.getItem(STORAGE_VOLUME)) : 0.45;
    this.volume = Number.isFinite(storedVol) && storedVol >= 0 && storedVol <= 1 ? storedVol : 0.45;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public getVolume(): number {
    return this.volume;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(STORAGE_MUTED, String(muted));
    }
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : this.volume, this.ctx.currentTime, 0.02);
    }
  }

  public setVolume(volume: number): void {
    this.volume = Math.min(1, Math.max(0, volume));
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(STORAGE_VOLUME, String(this.volume));
    }
    if (this.masterGain && this.ctx && !this.muted) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.02);
    }
  }

  /** Must be triggered from a user interaction to satisfy browser autoplay policies. */
  public unlock(): void {
    if (typeof window === "undefined") return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;
      this.masterGain.connect(this.ctx.destination);
      this.noiseBuffer = this.createNoiseBuffer(this.ctx);
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
  }

  private ready(): { ctx: AudioContext; out: GainNode } | null {
    if (this.muted || this.volume <= 0.001) return null;
    if (!this.ctx) this.unlock();
    if (!this.ctx || !this.masterGain || this.ctx.state !== "running") return null;
    return { ctx: this.ctx, out: this.masterGain };
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * 0.45);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  /** Crisp glass-slide harmonic shimmer when swapping lots inside the 3D Vitrine dock. */
  public lotSwitch(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, out } = r;
    const now = ctx.currentTime;

    [523.25, 659.25, 783.99].forEach((freq, i) => {
      const t = now + i * 0.032;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.03, t + 0.22);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.055 / (i + 1), t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
      osc.connect(gain);
      gain.connect(out);
      osc.start(t);
      osc.stop(t + 0.3);
    });
  }

  /** Soft tactile glass click for HUD controls & theme switch. */
  public click(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, out } = r;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(1680, now);
    osc.frequency.exponentialRampToValueAtTime(620, now + 0.032);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.09, now + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.048);

    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  /** Ultra-delicate crystalline tick when hovering a lot pin on the interactive map. */
  public mapHover(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, out } = r;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(1420, now);
    osc.frequency.exponentialRampToValueAtTime(1920, now + 0.045);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.028, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);

    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  /** Subtle architectural slide tone when switching Floorplan vs Global Vaults view. */
  public mapSwitch(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, out } = r;
    const now = ctx.currentTime;

    [440, 587.33].forEach((freq, i) => {
      const t = now + i * 0.04;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.06, t + 0.16);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.04, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      osc.connect(gain);
      gain.connect(out);
      osc.start(t);
      osc.stop(t + 0.24);
    });
  }

  /** Subtle acoustic shimmer/whoosh when toggling X-Ray, Explode, or Labels. */
  public modeToggle(kind: "xray" | "explode" | "labels", active: boolean): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, out } = r;
    const now = ctx.currentTime;

    // Filtered air sweep
    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      const startFreq = active ? (kind === "xray" ? 900 : 420) : 1800;
      const endFreq = active ? (kind === "xray" ? 2800 : 1900) : 520;
      filter.frequency.setValueAtTime(startFreq, now);
      filter.frequency.exponentialRampToValueAtTime(endFreq, now + 0.24);
      filter.Q.value = kind === "labels" ? 4.5 : 2.2;

      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.0001, now);
      ng.gain.linearRampToValueAtTime(0.075, now + 0.06);
      ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);

      src.connect(filter);
      filter.connect(ng);
      ng.connect(out);
      src.start(now);
      src.stop(now + 0.3);
    }

    // Subtle glassy harmonic undertone
    const osc = ctx.createOscillator();
    const og = ctx.createGain();
    osc.type = "triangle";
    const base = kind === "xray" ? 740 : kind === "explode" ? 392 : 988;
    osc.frequency.setValueAtTime(active ? base : base * 1.12, now);
    osc.frequency.exponentialRampToValueAtTime(active ? base * 1.25 : base * 0.85, now + 0.22);

    og.gain.setValueAtTime(0.0001, now);
    og.gain.linearRampToValueAtTime(0.055, now + 0.02);
    og.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);

    osc.connect(og);
    og.connect(out);
    osc.start(now);
    osc.stop(now + 0.3);
  }

  /** Warm crystal/brass chime on accepted bids and incoming WS bids. */
  public bidChime(isOwn = true): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, out } = r;
    const now = ctx.currentTime;

    const notes = isOwn ? [587.33, 880.0, 1174.66] : [523.25, 783.99];
    notes.forEach((freq, idx) => {
      const start = now + idx * 0.045;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = idx === 2 ? "sine" : "triangle";
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(isOwn ? 0.13 / (idx + 1) : 0.07 / (idx + 1), start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.65);

      osc.connect(gain);
      gain.connect(out);
      osc.start(start);
      osc.stop(start + 0.7);
    });
  }

  /** Distinct muted two-tone descending alert when outbid. */
  public outbidAlert(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, out } = r;
    const now = ctx.currentTime;

    [440, 349.23].forEach((freq, idx) => {
      const start = now + idx * 0.11;
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, start);
      filter.type = "lowpass";
      filter.frequency.value = 1100;

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.11, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.28);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(out);
      osc.start(start);
      osc.stop(start + 0.32);
    });
  }

  /** Low-volume crisp mechanical watch escapement tick during final 10 seconds. */
  public watchTick(accent = false): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, out } = r;
    const now = ctx.currentTime;

    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = "highpass";
      filter.frequency.value = accent ? 3600 : 2800;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(accent ? 0.065 : 0.04, now + 0.0015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.018);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(out);
      src.start(now);
      src.stop(now + 0.024);
    }
  }

  /** Soft harmonic swell when anti-sniping soft close extends the timer by +2 min. */
  public softCloseSwell(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, out } = r;
    const now = ctx.currentTime;

    [293.66, 440.0, 554.37, 659.25].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.06 / (1 + i * 0.25), now + 0.25);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.45);

      osc.connect(gain);
      gain.connect(out);
      osc.start(now);
      osc.stop(now + 1.5);
    });
  }

  /** Crisp wooden auctioneer gavel double-strike when a lot closes or is won. */
  public gavelClose(won = false): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, out } = r;
    const now = ctx.currentTime;

    const strike = (offset: number, strength: number) => {
      const t = now + offset;
      // Wooden body resonance
      const body = ctx.createOscillator();
      const bg = ctx.createGain();
      body.type = "triangle";
      body.frequency.setValueAtTime(210, t);
      body.frequency.exponentialRampToValueAtTime(78, t + 0.09);

      bg.gain.setValueAtTime(0.0001, t);
      bg.gain.linearRampToValueAtTime(0.28 * strength, t + 0.003);
      bg.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);

      body.connect(bg);
      bg.connect(out);
      body.start(t);
      body.stop(t + 0.16);

      // Sharp crack transient
      if (this.noiseBuffer) {
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = "bandpass";
        bp.frequency.value = 1450;
        bp.Q.value = 1.6;
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0.0001, t);
        ng.gain.linearRampToValueAtTime(0.22 * strength, t + 0.002);
        ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.065);
        src.connect(bp);
        bp.connect(ng);
        ng.connect(out);
        src.start(t);
        src.stop(t + 0.08);
      }
    };

    strike(0, 0.78);
    strike(0.18, 1.0);

    if (won) {
      // Celebratory restrained champagne chord tail
      [587.33, 739.99, 880.0].forEach((freq, i) => {
        const t = now + 0.32 + i * 0.03;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.075, t + 0.04);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
        osc.connect(g);
        g.connect(out);
        osc.start(t);
        osc.stop(t + 1.15);
      });
    }
  }

  /** Saleroom bell & escalating cadence cues for Evening Sale auctioneer calls. */
  public auctioneerCall(
    stage: "on_the_block" | "going_once" | "going_twice" | "fair_warning" | "hammer_down" | "passed"
  ): void {
    if (stage === "hammer_down") {
      this.gavelClose(true);
      return;
    }
    const r = this.ready();
    if (!r) return;
    const { ctx, out } = r;
    const now = ctx.currentTime;

    const chime = (freqs: number[], step = 0.09, duration = 0.65, peak = 0.085) => {
      freqs.forEach((freq, idx) => {
        const t = now + idx * step;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(peak, t + 0.014);
        g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
        osc.connect(g);
        g.connect(out);
        osc.start(t);
        osc.stop(t + duration + 0.04);
      });
    };

    if (stage === "on_the_block") {
      chime([587.33, 880.0], 0.06, 0.5, 0.07);
    } else if (stage === "going_once") {
      chime([440.0, 659.25], 0.1, 0.6, 0.085);
    } else if (stage === "going_twice") {
      chime([493.88, 659.25, 783.99], 0.085, 0.65, 0.095);
    } else if (stage === "fair_warning") {
      chime([587.33, 739.99, 880.0, 1174.66], 0.07, 0.85, 0.1);
    } else if (stage === "passed") {
      chime([392.0, 293.66], 0.12, 0.6, 0.075);
    }
  }
}

export const audioEngine = new LuxeAudioEngine();
