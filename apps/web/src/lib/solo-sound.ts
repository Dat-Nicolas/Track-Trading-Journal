const SOLO_SOUND_MUTED_KEY = 'tdt_solo_muted';

export type SoloSoundCue =
  | 'orderFilled'
  | 'tpHit'
  | 'slHit'
  | 'manualClose'
  | 'matchWin'
  | 'matchEnd'
  | 'error';

interface ToneSpec {
  freq: number;
  offset: number;
  duration: number;
  gain: number;
  type?: OscillatorType;
}

const SOUND_PATTERNS: Record<SoloSoundCue, ToneSpec[]> = {
  orderFilled: [
    { freq: 660, offset: 0, duration: 0.055, gain: 0.06, type: 'sine' },
    { freq: 880, offset: 0.045, duration: 0.07, gain: 0.065, type: 'sine' },
  ],
  tpHit: [
    { freq: 523.25, offset: 0, duration: 0.08, gain: 0.06, type: 'sine' },
    { freq: 659.25, offset: 0.065, duration: 0.085, gain: 0.065, type: 'sine' },
    { freq: 783.99, offset: 0.13, duration: 0.13, gain: 0.07, type: 'sine' },
  ],
  slHit: [
    { freq: 311.13, offset: 0, duration: 0.085, gain: 0.06, type: 'triangle' },
    { freq: 220, offset: 0.075, duration: 0.11, gain: 0.06, type: 'triangle' },
  ],
  manualClose: [{ freq: 520, offset: 0, duration: 0.07, gain: 0.055, type: 'sine' }],
  matchWin: [
    { freq: 523.25, offset: 0, duration: 0.08, gain: 0.065, type: 'sine' },
    { freq: 659.25, offset: 0.075, duration: 0.08, gain: 0.065, type: 'sine' },
    { freq: 783.99, offset: 0.15, duration: 0.09, gain: 0.07, type: 'sine' },
    { freq: 1046.5, offset: 0.23, duration: 0.18, gain: 0.075, type: 'sine' },
  ],
  matchEnd: [
    { freq: 440, offset: 0, duration: 0.09, gain: 0.055, type: 'sine' },
    { freq: 554.37, offset: 0.085, duration: 0.14, gain: 0.055, type: 'sine' },
  ],
  error: [{ freq: 185, offset: 0, duration: 0.085, gain: 0.055, type: 'triangle' }],
};

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (sharedAudioCtx && sharedAudioCtx.state !== 'closed') return sharedAudioCtx;
  sharedAudioCtx = null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    sharedAudioCtx = new Ctor();
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export function getSoloSoundMuted(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(SOLO_SOUND_MUTED_KEY) === '1';
  } catch {
    return false;
  }
}

export function setSoloSoundMuted(muted: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(SOLO_SOUND_MUTED_KEY, muted ? '1' : '0');
  } catch {
    // ignore storage errors in restricted contexts
  }
}

function schedulePattern(ctx: AudioContext, notes: ToneSpec[]): void {
  const base = ctx.currentTime + 0.005;
  for (const n of notes) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = n.type ?? 'sine';
    osc.frequency.setValueAtTime(n.freq, base + n.offset);

    const start = base + n.offset;
    const attackEnd = start + Math.min(0.01, n.duration * 0.25);
    const end = start + n.duration;

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(n.gain, attackEnd);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(end + 0.015);
  }
}

/** Phát âm thanh tổng hợp nhẹ bằng Web Audio API thuần (tôn trọng mute & autoplay policy). */
export function playSoloSound(cue: SoloSoundCue): void {
  if (getSoloSoundMuted()) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const notes = SOUND_PATTERNS[cue];
  try {
    if (ctx.state === 'suspended') {
      const requestedAt = Date.now();
      void ctx
        .resume()
        .then(() => {
          // Chặn phát dồn âm cũ khi resume chậm sau autoplay block hoặc khi user vừa bấm Mute
          if (getSoloSoundMuted() || ctx.state !== 'running' || Date.now() - requestedAt > 300) {
            return;
          }
          schedulePattern(ctx, notes);
        })
        .catch(() => undefined);
      return;
    }
    schedulePattern(ctx, notes);
  } catch {
    // ignore autoplay / audio hardware errors
  }
}

export function triggerSoloHaptic(ms = 10): void {
  if (typeof navigator === 'undefined') return;
  try {
    navigator.vibrate?.(ms);
  } catch {
    // unsupported on iOS Safari / desktop
  }
}
