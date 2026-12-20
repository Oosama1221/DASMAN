// Lightweight Web Audio API sound effects for Discord-like voice chimes (zero external assets required)
let sharedAudioCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

function playTone(freq: number, startOffset: number, duration: number, volume = 0.08, type: OscillatorType = 'sine') {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(volume, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export function playVoiceJoinSound(enabled = true): void {
  if (!enabled) return;
  playTone(523.25, 0, 0.11, 0.07); // C5
  playTone(659.25, 0.08, 0.14, 0.08); // E5
}

export function playVoiceLeaveSound(enabled = true): void {
  if (!enabled) return;
  playTone(587.33, 0, 0.11, 0.07); // D5
  playTone(440.0, 0.08, 0.16, 0.07); // A4
}

export function playMuteSound(muted: boolean, enabled = true): void {
  if (!enabled) return;
  if (muted) {
    playTone(392.0, 0, 0.08, 0.06);
    playTone(293.66, 0.06, 0.1, 0.06);
  } else {
    playTone(392.0, 0, 0.08, 0.06);
    playTone(523.25, 0.06, 0.1, 0.06);
  }
}

export function playRingSound(enabled = true): void {
  if (!enabled) return;
  playTone(659.25, 0, 0.18, 0.08, 'triangle');
  playTone(783.99, 0.2, 0.22, 0.08, 'triangle');
}

export function playMessagePingSound(enabled = true): void {
  if (!enabled) return;
  playTone(740, 0, 0.09, 0.045);
}
