type BeepStep = { freqHz: number; durationMs: number; pauseAfterMs: number };

let sharedAudioCtx: AudioContext | null = null;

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

export function playPostBeepPattern(
  errorCode: string | null,
  postOk: boolean,
  enabled: boolean,
): void {
  if (!enabled) return;
  const pattern = getBeepPattern(errorCode, postOk);
  if (pattern.length === 0) return;

  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    let offsetSec = ctx.currentTime + 0.02;
    for (const step of pattern) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(step.freqHz, offsetSec);

      const durSec = step.durationMs / 1000;
      gain.gain.setValueAtTime(0.0001, offsetSec);
      gain.gain.exponentialRampToValueAtTime(0.055, offsetSec + 0.01);
      gain.gain.setValueAtTime(0.055, offsetSec + Math.max(0.02, durSec - 0.015));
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
