/**
 * All sounds are synthesised with WebAudio: no audio files, no licensing questions.
 */
let ctx: AudioContext | null = null;
let noise: AudioBuffer | null = null;
let master: GainNode | null = null;

const KEY = 'footfall:muted';
let muted = (() => {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
})();

export const isMuted = () => muted;
export const setMuted = (m: boolean) => {
  muted = m;
  try {
    localStorage.setItem(KEY, m ? '1' : '0');
  } catch {
    // storage unavailable
  }
  if (master) master.gain.value = m ? 0 : 0.8;
};

/** Must be called from a user gesture at least once (autoplay policy). */
export const unlockAudio = () => {
  if (!ctx) {
    const AC = window.AudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.8;
    master.connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') void ctx.resume();
};

const ready = (): { c: AudioContext; out: GainNode; n: AudioBuffer } | null =>
  ctx && master && noise && !muted ? { c: ctx, out: master, n: noise } : null;

const noiseBurst = (opts: {
  dur: number;
  gain: number;
  type: BiquadFilterType;
  freq: number;
  q?: number;
  delay?: number;
  freqEnd?: number;
}) => {
  const r = ready();
  if (!r) return;
  const t = r.c.currentTime + (opts.delay ?? 0);
  const src = r.c.createBufferSource();
  src.buffer = r.n;
  const f = r.c.createBiquadFilter();
  f.type = opts.type;
  f.frequency.setValueAtTime(opts.freq, t);
  if (opts.freqEnd) f.frequency.exponentialRampToValueAtTime(opts.freqEnd, t + opts.dur);
  f.Q.value = opts.q ?? 1;
  const g = r.c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(opts.gain, t + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t + opts.dur);
  src.connect(f).connect(g).connect(r.out);
  src.start(t, Math.random() * 0.5, opts.dur + 0.05);
};

const tone = (
  freq: number,
  dur: number,
  gain: number,
  delay = 0,
  type: OscillatorType = 'sine',
  freqEnd?: number
) => {
  const r = ready();
  if (!r) return;
  const t = r.c.currentTime + delay;
  const o = r.c.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (freqEnd) o.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
  const g = r.c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(r.out);
  o.start(t);
  o.stop(t + dur + 0.05);
};

let stepAlt = false;
export const sfx = {
  step: (cracked = false) => {
    stepAlt = !stepAlt;
    noiseBurst({ dur: 0.07, gain: 0.22, type: 'bandpass', freq: stepAlt ? 700 : 850, q: 1.4 });
    tone(stepAlt ? 95 : 110, 0.06, 0.12);
    if (cracked) noiseBurst({ dur: 0.05, gain: 0.08, type: 'highpass', freq: 3500, delay: 0.03 });
  },
  bump: () => {
    tone(80, 0.09, 0.25, 0, 'triangle', 55);
    navigator.vibrate?.(15);
  },
  crack: () => {
    for (let k = 0; k < 4; k++)
      noiseBurst({
        dur: 0.03,
        gain: 0.18,
        type: 'highpass',
        freq: 2500 + k * 600,
        delay: k * 0.035,
      });
  },
  collapse: () => {
    tone(75, 0.5, 0.45, 0, 'sine', 38);
    noiseBurst({ dur: 0.75, gain: 0.35, type: 'lowpass', freq: 900, freqEnd: 120 });
    noiseBurst({ dur: 0.3, gain: 0.12, type: 'bandpass', freq: 1800, q: 0.8, delay: 0.05 });
    navigator.vibrate?.([20, 30, 40]);
  },
  erode: () => {
    noiseBurst({ dur: 0.6, gain: 0.15, type: 'bandpass', freq: 500, freqEnd: 2000, q: 0.7 });
  },
  relic: () => {
    tone(880, 0.5, 0.18);
    tone(1320, 0.6, 0.14, 0.08);
    tone(1760, 0.7, 0.08, 0.16);
  },
  key: () => {
    tone(660, 0.25, 0.15, 0, 'triangle');
    tone(990, 0.35, 0.12, 0.07, 'triangle');
  },
  win: () => {
    [523, 659, 784, 1047].forEach((f, k) => tone(f, 0.6, 0.14, k * 0.11, 'triangle'));
  },
  tick: () => tone(1400, 0.03, 0.05),
  ui: () => noiseBurst({ dur: 0.04, gain: 0.08, type: 'bandpass', freq: 1200, q: 2 }),
};
