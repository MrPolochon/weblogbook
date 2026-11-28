// Fréquences audio OACI officielles SELCAL (Hz) — Annexe 10 Vol. II
const SELCAL_TONES_HZ: Record<string, number> = {
  A: 312.6,
  B: 346.7,
  C: 384.6,
  D: 426.6,
  E: 473.2,
  F: 524.8,
  G: 582.1,
  H: 645.7,
  J: 716.1,
  K: 794.3,
  L: 881.0,
  M: 977.2,
  P: 1083.9,
  Q: 1202.3,
  R: 1333.5,
  S: 1479.1,
};

let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedCtx) sharedCtx = new AudioCtx();
  if (sharedCtx.state === 'suspended') {
    void sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

export function playSelcalChime(code: string): boolean {
  const letters = code.toUpperCase().replace(/[^A-Z]/g, '');
  if (letters.length !== 4) return false;
  const freqs = letters.split('').map(ch => SELCAL_TONES_HZ[ch]);
  if (freqs.some(f => !f)) return false;

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('cpdlc:selcal', { detail: { code: `${letters.slice(0, 2)}-${letters.slice(2, 4)}` } }));
  }

  const ctx = getAudioContext();
  if (!ctx) return false;

  const now = ctx.currentTime + 0.03;
  // Paire 1 : 1.0 s (lettres 1 & 2), pause 0.2 s, Paire 2 : 1.0 s (lettres 3 & 4)
  const bursts: Array<{ f1: number; f2: number; start: number; duration: number }> = [
    { f1: freqs[0], f2: freqs[1], start: now, duration: 1.0 },
    { f1: freqs[2], f2: freqs[3], start: now + 1.2, duration: 1.0 },
  ];

  for (const burst of bursts) {
    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, burst.start);
    masterGain.gain.exponentialRampToValueAtTime(0.42, burst.start + 0.025);
    masterGain.gain.setValueAtTime(0.42, burst.start + burst.duration - 0.03);
    masterGain.gain.exponentialRampToValueAtTime(0.0001, burst.start + burst.duration);
    masterGain.connect(ctx.destination);

    for (const freq of [burst.f1, burst.f2]) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, burst.start);
      osc.connect(masterGain);
      osc.start(burst.start);
      osc.stop(burst.start + burst.duration + 0.01);
    }
  }

  return true;
}
