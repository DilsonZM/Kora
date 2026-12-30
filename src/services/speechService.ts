/**
 * speechService — aísla reconocimiento (STT) y síntesis (TTS) de voz.
 * Hoy usa Web Speech API (navegador). Para Capacitor se puede sustituir la
 * implementación sin cambiar la interfaz que consumen las pantallas.
 */
import type { MissingConfig } from '../types';

export interface SpeakOptions {
  rate?: number;
  pitch?: number;
  volume?: number;
  voice?: string;
  lang?: string;
  onBoundary?: (charIndex: number) => void;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (error: string) => void;
}

export interface ListenOptions {
  lang?: string;
  timeoutMs?: number;
}

export interface ListenResult {
  transcript: string;
  confidence?: number;
  supported: boolean;
  error?: string;
}

export interface SpeechCapabilities {
  synthesis: boolean;
  recognition: boolean;
  voices: string[];
  missing: MissingConfig[];
  engine: 'browser' | 'custom';
}

export interface SpeechProvider {
  speak(text: string, options?: SpeakOptions): Promise<void>;
  stop(): void;
  listen(options?: ListenOptions): Promise<ListenResult>;
  abort(): void;
  capabilities(): SpeechCapabilities;
  getVoices(): SpeechSynthesisVoice[];
}

const STORAGE_VOICE_KEY = 'kora-voice-prefs';

function isBrowserSpeechSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
}

function isRecognitionSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

class BrowserSpeechProvider implements SpeechProvider {
  private synth: SpeechSynthesis | null = null;
  private recognition: any = null;
  private speakBoundaryTimer: number | null = null;
  private speaking = false;
  private boundaryCallback: ((charIndex: number) => void) | null = null;
  private boundaryInterval: number | null = null;
  private abortListening = false;

  constructor() {
    if (isBrowserSpeechSupported()) {
      this.synth = window.speechSynthesis;
    }
  }

  capabilities(): SpeechCapabilities {
    const voices = this.getVoices().map((v) => v.name);
    const missing: MissingConfig[] = [];
    if (!isBrowserSpeechSupported())
      missing.push({ key: 'Web Speech Synthesis', purpose: 'Síntesis de voz del tutor (TTS)' });
    if (!isRecognitionSupported())
      missing.push({ key: 'Web Speech Recognition', purpose: 'Reconocimiento de voz (micrófono)' });
    return {
      synthesis: isBrowserSpeechSupported(),
      recognition: isRecognitionSupported(),
      voices,
      missing,
      engine: 'browser',
    };
  }

  getVoices(): SpeechSynthesisVoice[] {
    if (!this.synth) return [];
    return this.synth.getVoices().filter((v) => v.lang.toLowerCase().startsWith('en'));
  }

  speak(text: string, options: SpeakOptions = {}): Promise<void> {
    return new Promise((resolve, reject) => {
      if (!isBrowserSpeechSupported() || !this.synth) {
        options.onError?.('speech-unsupported');
        reject(new Error('speech-unsupported'));
        return;
      }
      this.stop();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = options.lang ?? 'en-US';
      utterance.rate = options.rate ?? 0.95;
      utterance.pitch = options.pitch ?? 1;
      utterance.volume = options.volume ?? 1;
      const voices = window.speechSynthesis.getVoices();
      const wanted = options.voice;
      const voice =
        (wanted && voices.find((v) => v.name === wanted)) ||
        voices.find((v) => v.lang === 'en-US') ||
        voices.find((v) => v.lang.startsWith('en'));
      if (voice) utterance.voice = voice;

      this.speaking = true;
      this.boundaryCallback = options.onBoundary ?? null;

      utterance.onstart = () => {
        options.onStart?.();
        this.startFakeBoundary(text);
      };
      utterance.onend = () => {
        this.finishSpeak();
        options.onEnd?.();
        resolve();
      };
      utterance.onerror = (event: SpeechSynthesisErrorEvent) => {
        this.finishSpeak();
        // "interrupted"/"canceled" no son errores reales.
        if (event.error === 'interrupted' || event.error === 'canceled') {
          resolve();
          return;
        }
        options.onError?.(event.error);
        reject(new Error(event.error));
      };
      utterance.onboundary = (event: SpeechSynthesisEvent) => {
        options.onBoundary?.(event.charIndex);
      };
      this.synth.speak(utterance);
    });
  }

  private startFakeBoundary(text: string) {
    this.clearBoundaryTimer();
    const words = text.split(/\s+/).filter(Boolean);
    if (words.length === 0 || !this.boundaryCallback) return;
    let index = 0;
    const step = Math.max(90, 2600 / Math.max(1, words.length * 0.9));
    this.boundaryInterval = window.setInterval(() => {
      if (!this.speaking) return;
      const pos = Math.min(text.length, index);
      this.boundaryCallback?.(pos);
      index += Math.max(3, Math.ceil(text.length / Math.max(1, words.length)));
      if (index >= text.length) this.clearBoundaryTimer();
    }, step);
  }

  private clearBoundaryTimer() {
    if (this.boundaryInterval) {
      window.clearInterval(this.boundaryInterval);
      this.boundaryInterval = null;
    }
  }

  private finishSpeak() {
    this.speaking = false;
    this.clearBoundaryTimer();
    if (this.speakBoundaryTimer) {
      window.clearTimeout(this.speakBoundaryTimer);
      this.speakBoundaryTimer = null;
    }
  }

  stop(): void {
    if (this.synth) {
      try {
        this.synth.cancel();
      } catch {
        // noop
      }
    }
    this.finishSpeak();
  }

  abort(): void {
    this.abortListening = true;
    if (this.recognition) {
      try {
        this.recognition.abort();
      } catch {
        // noop
      }
      this.recognition = null;
    }
  }

  listen(options: ListenOptions = {}): Promise<ListenResult> {
    return new Promise((resolve) => {
      if (!isRecognitionSupported()) {
        resolve({ transcript: '', supported: false, error: 'unsupported' });
        return;
      }
      const w = window as unknown as { SpeechRecognition?: any; webkitSpeechRecognition?: any };
      const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
      const recognition = new Ctor();
      this.recognition = recognition;
      this.abortListening = false;
      recognition.lang = options.lang ?? 'en-US';
      recognition.interimResults = false;
      recognition.continuous = false;
      recognition.maxAlternatives = 1;

      let settled = false;
      const finish = (result: ListenResult) => {
        if (settled) return;
        settled = true;
        if (timeout) window.clearTimeout(timeout);
        resolve(result);
      };

      const timeout = window.setTimeout(() => {
        try {
          recognition.stop();
        } catch {
          // noop
        }
        finish({ transcript: '', supported: true, error: 'timeout' });
      }, options.timeoutMs ?? 15000);

      recognition.onresult = (event: any) => {
        const transcript = event.results?.[0]?.[0]?.transcript ?? '';
        const confidence = event.results?.[0]?.[0]?.confidence;
        finish({
          transcript,
          confidence: typeof confidence === 'number' ? confidence : undefined,
          supported: true,
        });
      };
      recognition.onerror = (event: any) => {
        const error = event?.error ?? 'unknown';
        if (error === 'aborted' && this.abortListening) {
          finish({ transcript: '', supported: true, error: 'aborted' });
          return;
        }
        if (error === 'not-allowed' || error === 'service-not-allowed') {
          finish({ transcript: '', supported: true, error: 'not-allowed' });
          return;
        }
        if (error === 'no-speech') {
          finish({ transcript: '', supported: true, error: 'no-speech' });
          return;
        }
        finish({ transcript: '', supported: true, error });
      };
      recognition.onend = () => {
        finish({ transcript: '', supported: true });
      };

      try {
        recognition.start();
      } catch (err) {
        finish({ transcript: '', supported: true, error: 'start-failed' });
      }
    });
  }
}

export function getSpeechEngineLabel(): string {
  return 'Web Speech API (navegador)';
}

export function loadVoicePrefs(): { voiceName?: string; rate?: number } {
  try {
    const raw = localStorage.getItem(STORAGE_VOICE_KEY);
    if (!raw) return {};
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

export function saveVoicePrefs(prefs: { voiceName?: string; rate?: number }) {
  try {
    localStorage.setItem(STORAGE_VOICE_KEY, JSON.stringify(prefs));
  } catch {
    // noop
  }
}

export const speechService: SpeechProvider = new BrowserSpeechProvider();

/**
 * Solicita el micrófono únicamente cuando se va a usar.
 * Devuelve si fue concedido o denegado (para mostrar un mensaje claro).
 */
export async function requestMicPermission(): Promise<'granted' | 'denied' | 'unavailable'> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) return 'unavailable';
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    for (const track of stream.getTracks()) track.stop();
    return 'granted';
  } catch {
    return 'denied';
  }
}

/** Rectifica permisos del micrófono si el navegador lo permite. */
export async function getMicPermissionState(): Promise<'granted' | 'denied' | 'prompt' | 'unavailable'> {
  try {
    if (typeof navigator === 'undefined' || !(navigator as any).permissions?.query) return 'unavailable';
    const status = await (navigator as any).permissions.query({ name: 'microphone' as PermissionName });
    return status.state as 'granted' | 'denied' | 'prompt';
  } catch {
    return 'unavailable';
  }
}
