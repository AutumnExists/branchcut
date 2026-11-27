import type { AudioAssetEntry } from "@branchcut/core";

export type AssetUrlResolver = (relativePath: string) => string;

function getAudioContextCtor(): (typeof AudioContext) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

/**
 * Browser-safe audio engine handling:
 * - Autoplay policy unlock on first pointer/keyboard gesture
 * - Multi-codec fallback (`string` or `{ src: string[] }` for OGG + MP3 Safari support)
 * - BGM crossfade/switch without overlapping tracks
 * - Procedural WebAudio `synth:*` fallback cues for zero-binary-asset demos & prototyping
 */
export class StoryAudioEngine {
  private muted = false;
  private unlocked = false;
  private pendingBgm: { entry: AudioAssetEntry; fadeMs: number } | null = null;
  private currentBgmEl: HTMLAudioElement | null = null;
  private currentBgmKey: string | null = null;
  private synthCtx: AudioContext | null = null;
  private synthBgmOsc: OscillatorNode | null = null;
  private synthBgmGain: GainNode | null = null;
  private readonly resolveUrl: AssetUrlResolver;
  private readonly unlockHandler: () => void;

  constructor(resolveUrl: AssetUrlResolver = (p) => p) {
    this.resolveUrl = resolveUrl;
    this.unlockHandler = () => {
      this.unlock();
    };
    if (typeof window !== "undefined") {
      window.addEventListener("pointerdown", this.unlockHandler, { passive: true });
      window.addEventListener("keydown", this.unlockHandler, { passive: true });
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.currentBgmEl) {
      this.currentBgmEl.muted = muted;
    }
    if (this.synthBgmGain && this.synthCtx) {
      this.synthBgmGain.gain.setTargetAtTime(muted ? 0 : 0.035, this.synthCtx.currentTime, 0.05);
    }
  }

  public unlock(): void {
    if (this.unlocked) return;
    this.unlocked = true;
    if (typeof window !== "undefined") {
      window.removeEventListener("pointerdown", this.unlockHandler);
      window.removeEventListener("keydown", this.unlockHandler);
    }
    if (this.synthCtx && this.synthCtx.state === "suspended") {
      void this.synthCtx.resume().catch(() => {});
    }
    if (this.pendingBgm) {
      const { entry, fadeMs } = this.pendingBgm;
      this.pendingBgm = null;
      this.playBgm(entry, fadeMs);
    }
  }

  public playBgm(entry: AudioAssetEntry, fadeMs = 300): void {
    const key = typeof entry === "string" ? entry : entry.src.join("|");
    if (this.currentBgmKey === key) return;

    if (!this.unlocked) {
      this.pendingBgm = { entry, fadeMs };
      return;
    }

    this.stopBgm(Math.min(fadeMs, 150));
    this.currentBgmKey = key;

    if (typeof entry === "string" && entry.startsWith("synth:")) {
      this.startSynthBgm(entry.slice("synth:".length));
      return;
    }

    if (typeof Audio === "undefined") return;
    const sources = typeof entry === "string" ? [entry] : entry.src;
    const el = new Audio();
    el.loop = true;
    el.muted = this.muted;
    el.volume = 0.45;
    // Pick first playable source or fall back to first entry
    const chosen =
      sources.find((s) => {
        if (s.endsWith(".ogg")) return el.canPlayType("audio/ogg") !== "";
        if (s.endsWith(".mp3")) return el.canPlayType("audio/mpeg") !== "";
        if (s.endsWith(".webm")) return el.canPlayType("audio/webm") !== "";
        return true;
      }) ?? sources[0];

    if (!chosen) return;
    el.src = this.resolveUrl(chosen);
    this.currentBgmEl = el;
    void el.play().catch(() => {
      // Autoplay still blocked; queue for next gesture
      this.unlocked = false;
      this.pendingBgm = { entry, fadeMs };
    });
  }

  public stopBgm(_fadeMs = 200): void {
    this.pendingBgm = null;
    this.currentBgmKey = null;
    if (this.currentBgmEl) {
      try {
        this.currentBgmEl.pause();
        this.currentBgmEl.currentTime = 0;
      } catch {
        // ignore
      }
      this.currentBgmEl = null;
    }
    if (this.synthBgmOsc) {
      try {
        this.synthBgmOsc.stop();
        this.synthBgmOsc.disconnect();
      } catch {
        // ignore
      }
      this.synthBgmOsc = null;
    }
    if (this.synthBgmGain) {
      try {
        this.synthBgmGain.disconnect();
      } catch {
        // ignore
      }
      this.synthBgmGain = null;
    }
  }

  public playSfx(entry: AudioAssetEntry): void {
    if (this.muted || !this.unlocked) return;
    if (typeof entry === "string" && entry.startsWith("synth:")) {
      this.triggerSynthSfx(entry.slice("synth:".length));
      return;
    }
    if (typeof Audio === "undefined") return;
    const sources = typeof entry === "string" ? [entry] : entry.src;
    const chosen = sources[0];
    if (!chosen) return;
    const el = new Audio(this.resolveUrl(chosen));
    el.volume = 0.65;
    void el.play().catch(() => {});
  }

  private ensureSynthCtx(): AudioContext | null {
    if (this.synthCtx) return this.synthCtx;
    const Ctor = getAudioContextCtor();
    if (!Ctor) return null;
    try {
      this.synthCtx = new Ctor();
      return this.synthCtx;
    } catch {
      return null;
    }
  }

  private startSynthBgm(preset: string): void {
    const ctx = this.ensureSynthCtx();
    if (!ctx) return;
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = preset === "dawn" ? "sine" : "triangle";
      osc.frequency.value =
        preset === "alarm" ? 110 : preset === "tension" ? 82.4 : 220;
      gain.gain.value = this.muted ? 0 : 0.03;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      this.synthBgmOsc = osc;
      this.synthBgmGain = gain;
    } catch {
      // ignore audio context failures in headless environments
    }
  }

  private triggerSynthSfx(preset: string): void {
    const ctx = this.ensureSynthCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      if (preset === "snap") {
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(920, now);
        osc.frequency.exponentialRampToValueAtTime(95, now + 0.22);
        gain.gain.setValueAtTime(0.14, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      } else if (preset === "quake" || preset === "flame") {
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(68, now);
        osc.frequency.linearRampToValueAtTime(42, now + 0.45);
        gain.gain.setValueAtTime(0.16, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
      } else {
        osc.type = "sine";
        osc.frequency.setValueAtTime(523.25, now);
        osc.frequency.exponentialRampToValueAtTime(783.99, now + 0.35);
        gain.gain.setValueAtTime(0.1, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
      }

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.5);
    } catch {
      // ignore
    }
  }

  public dispose(): void {
    this.stopBgm(0);
    if (typeof window !== "undefined") {
      window.removeEventListener("pointerdown", this.unlockHandler);
      window.removeEventListener("keydown", this.unlockHandler);
    }
    if (this.synthCtx) {
      void this.synthCtx.close().catch(() => {});
      this.synthCtx = null;
    }
  }
}
