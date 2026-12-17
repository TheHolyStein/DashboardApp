import type { SoundPrefs } from '../manifest.js';

type Kind = SoundPrefs['kind'];
type Ctx = AudioContext;

let ctx: Ctx | undefined;
let lastTickSec = -1;

/** The shared AudioContext, created on first use. Undefined where Web Audio is missing (jsdom, old browsers). */
function audio(): Ctx | undefined {
  if (ctx) return ctx;
  const Ctor = (globalThis as { AudioContext?: typeof AudioContext }).AudioContext;
  if (!Ctor) return undefined;
  try {
    ctx = new Ctor();
  } catch {
    return undefined;
  }
  return ctx;
}

/** Call from a click handler: browsers only allow sound after a user gesture, so this prepares the context early. */
export function unlockAudio(): void {
  const c = audio();
  if (c && c.state === 'suspended') void c.resume().catch(() => undefined);
}

/** One enveloped tone: starts at `at` seconds from now, fades in over `attack`, out to silence at `at + length`. */
function tone(c: Ctx, type: OscillatorType, freq: number, at: number, length: number, peak: number, attack = 0.01): void {
  const osc = c.createOscillator();
  const gain = c.createGain();
  const t0 = c.currentTime + at;
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.linearRampToValueAtTime(Math.max(0.0001, peak), t0 + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + length);
  osc.connect(gain).connect(c.destination);
  osc.start(t0);
  osc.stop(t0 + length + 0.05);
}

/** Plays the end-of-phase chime. A no-op for 'none', zero volume or when Web Audio is missing. */
export function playChime(kind: Kind, volume: number): void {
  if (kind === 'none' || volume <= 0) return;
  const c = audio();
  if (!c) return;
  const v = Math.min(100, volume) / 100;
  try {
    if (kind === 'bell') {
      tone(c, 'sine', 880, 0, 1.6, 0.5 * v);
      tone(c, 'sine', 1760, 0, 1.0, 0.2 * v);
      tone(c, 'sine', 2640, 0, 0.6, 0.1 * v);
    } else if (kind === 'soft') {
      [523.25, 659.25, 783.99].forEach((f, i) => tone(c, 'sine', f, i * 0.35, 0.9, 0.35 * v, 0.12));
    } else {
      [0, 0.2, 0.4].forEach((at) => tone(c, 'square', 1000, at, 0.12, 0.15 * v));
    }
  } catch {
    // A failing audio device must never break the timer.
  }
}

/** A short tick; at most one per wall-clock second, so a tile and a detail pane that are both open do not double it. */
export function playTick(volume: number, nowMs: number): void {
  const sec = Math.floor(nowMs / 1000);
  if (volume <= 0 || sec === lastTickSec) return;
  const c = audio();
  if (!c) return;
  lastTickSec = sec;
  try {
    tone(c, 'triangle', 1200, 0, 0.04, 0.12 * (Math.min(100, volume) / 100), 0.002);
  } catch {
    // ignore
  }
}

let lastChimeKey = '';
/** Plays the chime once per snapshot (`key`), however many components watch the same data. */
export function chimeOnce(key: string, prefs: SoundPrefs): void {
  if (key === lastChimeKey) return;
  lastChimeKey = key;
  playChime(prefs.kind, prefs.volume);
}
