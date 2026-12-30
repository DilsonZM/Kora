/**
 * Captura de audio real para evaluar expresión oral únicamente cuando hay audio.
 * Mide duración y energía RMS con Web Audio API y, en paralelo, transcribe con
 * speechService (Web Speech API). Si no hay micrófono, devuelve supported=false.
 */
import { requestMicPermission, speechService } from './speechService';

export interface AudioSampleResult {
  supported: boolean;
  error?: string;
  transcript: string;
  confidence?: number;
  audioDurationMs: number;
  rmsSamples: number[];
}

export interface RecordOptions {
  /** Máximo de ms a grabar (por defecto 8000). */
  maxDurationMs?: number;
  /** Silencio en ms para cortar antes (por defecto 1500). */
  silenceMs?: number;
  lang?: string;
}

export async function recordSpeakingSample(options: RecordOptions = {}): Promise<AudioSampleResult> {
  const maxDurationMs = options.maxDurationMs ?? 8000;
  const silenceMs = options.silenceMs ?? 1600;
  const lang = options.lang ?? 'en-US';

  const permission = await requestMicPermission();
  if (permission !== 'granted') {
    return {
      supported: false,
      error: permission === 'denied' ? 'microphone-denied' : 'microphone-unavailable',
      transcript: '',
      audioDurationMs: 0,
      rmsSamples: [],
    };
  }

  // Iniciar reconocimiento en paralelo (no bloquea la grabación si no está soportado).
  const listenPromise = speechService.listen({ lang, timeoutMs: maxDurationMs + 1500 }).catch(() => ({
    transcript: '',
    supported: false,
    error: 'listen-failed',
  }));

  let stream: MediaStream | null = null;
  let audioCtx: AudioContext | null = null;
  let recorder: MediaRecorder | null = null;
  const chunks: Blob[] = [];
  const rmsSamples: number[] = [];
  let startedAt = performance.now();
  let silentFor = 0;
  let lastVoiceTime = performance.now();

  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    audioCtx = new AudioContext();
    const source = audioCtx.createMediaStreamSource(stream);
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 1024;
    source.connect(analyser);
    const buffer = new Float32Array(analyser.fftSize);

    try {
      recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      recorder.start();
    } catch {
      recorder = null;
    }

    startedAt = performance.now();
    await new Promise<void>((resolve) => {
      const tick = () => {
        if (!analyser || !audioCtx) {
          resolve();
          return;
        }
        analyser.getFloatTimeDomainData(buffer);
        let sum = 0;
        for (let i = 0; i < buffer.length; i++) sum += buffer[i] * buffer[i];
        const rms = Math.sqrt(sum / buffer.length);
        rmsSamples.push(rms);
        const now = performance.now();
        if (rms > 0.02) {
          lastVoiceTime = now;
          silentFor = 0;
        } else {
          silentFor = now - lastVoiceTime;
        }
        const elapsed = now - startedAt;
        if (elapsed >= maxDurationMs || (elapsed > 1200 && silentFor >= silenceMs)) {
          resolve();
          return;
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });

    if (recorder && recorder.state !== 'inactive') {
      await new Promise<void>((resolve) => {
        recorder!.onstop = () => resolve();
        recorder!.stop();
      });
    }

    const audioDurationMs = performance.now() - startedAt;
    const listenResult = await Promise.race([
      listenPromise,
      new Promise<{ transcript: string; confidence?: number }>((resolve) =>
        setTimeout(() => resolve({ transcript: '' }), 1200),
      ),
    ]);

    return {
      supported: true,
      transcript: listenResult.transcript ?? '',
      confidence: 'confidence' in listenResult ? listenResult.confidence : undefined,
      audioDurationMs: rmsSamples.length > 0 ? audioDurationMs : 0,
      rmsSamples,
    };
  } catch (error) {
    return {
      supported: false,
      error: error instanceof Error ? error.message : 'record-failed',
      transcript: '',
      audioDurationMs: 0,
      rmsSamples: [],
    };
  } finally {
    try {
      audioCtx?.close();
    } catch {
      // noop
    }
    for (const track of stream?.getTracks() ?? []) track.stop();
  }
}
