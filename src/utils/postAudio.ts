type BeepStep = {
  freqHz: number;
  durationMs: number;
  pauseAfterMs: number;
  wave?: OscillatorType;
  peakGain?: number;
};

let sharedAudioCtx: AudioContext | null = null;

function playToneSequence(pattern: readonly BeepStep[], enabled: boolean): void {
  if (!enabled || pattern.length === 0) return;

  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    let offsetSec = ctx.currentTime + 0.015;
    for (const step of pattern) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = step.wave ?? 'square';
      osc.frequency.setValueAtTime(step.freqHz, offsetSec);

      const peak = step.peakGain ?? 0.055;
      const durSec = step.durationMs / 1000;
      const attackSec = Math.min(0.012, durSec * 0.2);
      const releaseStart = Math.max(attackSec + 0.01, durSec - 0.02);

      gain.gain.setValueAtTime(0.0001, offsetSec);
      gain.gain.exponentialRampToValueAtTime(peak, offsetSec + attackSec);
      gain.gain.setValueAtTime(peak, offsetSec + releaseStart);
      gain.gain.exponentialRampToValueAtTime(0.0001, offsetSec + durSec);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(offsetSec);
      osc.stop(offsetSec + durSec + 0.01);

      offsetSec += durSec + step.pauseAfterMs / 1000;
    }
  } catch {
    // Safely swallow Web Audio errors in restricted environments
  }
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return null;

  try {
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume().catch(() => {
        // Autoplay restriction — safely ignore
      });
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

function getBeepPattern(
  errorCode: string | null,
  postOk: boolean,
): BeepStep[] {
  if (postOk) {
    return [{ freqHz: 880, durationMs: 120, pauseAfterMs: 0 }];
  }

  switch (errorCode) {
    case 'no_ram':
    case 'ram_unseated':
      return [
        { freqHz: 780, durationMs: 360, pauseAfterMs: 140 },
        { freqHz: 780, durationMs: 360, pauseAfterMs: 140 },
        { freqHz: 780, durationMs: 360, pauseAfterMs: 0 },
      ];

    case 'missing_gpu_power':
    case 'gpu_unseated':
    case 'no_graphics_device':
    case 'no_video_outputs':
      return [
        { freqHz: 820, durationMs: 380, pauseAfterMs: 140 },
        { freqHz: 820, durationMs: 120, pauseAfterMs: 90 },
        { freqHz: 820, durationMs: 120, pauseAfterMs: 90 },
        { freqHz: 820, durationMs: 120, pauseAfterMs: 0 },
      ];

    case 'cpu_fan_disconnected':
    case 'cooler_unmounted':
    case 'missing_usb_keyboard':
    case 'missing_usb_mouse':
      return [
        { freqHz: 900, durationMs: 130, pauseAfterMs: 110 },
        { freqHz: 900, durationMs: 130, pauseAfterMs: 0 },
      ];

    case 'no_cooler':
      return [
        { freqHz: 980, durationMs: 130, pauseAfterMs: 70 },
        { freqHz: 660, durationMs: 130, pauseAfterMs: 70 },
        { freqHz: 980, durationMs: 130, pauseAfterMs: 70 },
        { freqHz: 660, durationMs: 130, pauseAfterMs: 0 },
      ];

    default:
      return [];
  }
}

const VICTORY_CHIME_PATTERN: readonly BeepStep[] = [
  { freqHz: 523.25, durationMs: 85, pauseAfterMs: 25, wave: 'triangle', peakGain: 0.075 },
  { freqHz: 659.25, durationMs: 85, pauseAfterMs: 25, wave: 'triangle', peakGain: 0.08 },
  { freqHz: 783.99, durationMs: 175, pauseAfterMs: 0, wave: 'triangle', peakGain: 0.085 },
];

const SAFETY_ERROR_PATTERN: readonly BeepStep[] = [
  { freqHz: 310, durationMs: 80, pauseAfterMs: 35, wave: 'sawtooth', peakGain: 0.05 },
  { freqHz: 215, durationMs: 130, pauseAfterMs: 0, wave: 'sawtooth', peakGain: 0.055 },
];

export function playPostBeepPattern(
  errorCode: string | null,
  postOk: boolean,
  enabled: boolean,
): void {
  const pattern = getBeepPattern(errorCode, postOk);
  playToneSequence(pattern, enabled);
}

/** Short warm ascending chime played once when a training fault is resolved. */
export function playFaultResolvedSound(enabled = true): void {
  playToneSequence(VICTORY_CHIME_PATTERN, enabled);
}

/** Distinct short descending error buzz played on every power-safety blocked action. */
export function playPowerSafetyErrorSound(enabled = true): void {
  playToneSequence(SAFETY_ERROR_PATTERN, enabled);
}

export function getShortPostBeepLabelRu(
  errorCode: string | null,
  postOk: boolean,
  beepCodeRu: string | null,
): string {
  if (postOk) {
    return '1 короткий';
  }
  if (!beepCodeRu) {
    return 'Тишина';
  }
  switch (errorCode) {
    case 'no_ram':
    case 'ram_unseated':
      return '3 длинных';
    case 'missing_gpu_power':
    case 'gpu_unseated':
    case 'no_graphics_device':
    case 'no_video_outputs':
      return '1 длинный + 3 коротких';
    case 'cpu_fan_disconnected':
    case 'cooler_unmounted':
    case 'missing_usb_keyboard':
    case 'missing_usb_mouse':
      return '2 коротких';
    case 'no_cooler':
      return 'Прерывистый сигнал';
    default:
      return beepCodeRu.replace(/\s*\([^)]*\)/g, '').trim() || 'Сигнал POST';
  }
}
