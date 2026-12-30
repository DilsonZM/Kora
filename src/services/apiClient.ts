import type { CefrLevel, MissingConfig, TutorTurnResult } from '../types';

/**
 * URL base del backend. `/api` en web/Vercel; configurable a URL HTTPS
 * completa (p. ej. Capacitor Android) mediante VITE_API_BASE_URL.
 */
export const API_BASE_URL: string = (() => {
  const raw = (import.meta.env?.VITE_API_BASE_URL as string | undefined) ?? '/api';
  const trimmed = raw.trim();
  if (!trimmed) return '/api';
  return trimmed.replace(/\/+$/, '');
})();

export interface HealthResponse {
  ok: boolean;
  tutorConfigured: boolean;
  tutorModel: string | null;
  missing: MissingConfig[];
}

export async function checkApiHealth(): Promise<HealthResponse | null> {
  try {
    const res = await fetch(`${API_BASE_URL}/health`, { method: 'GET' });
    if (!res.ok) return null;
    return (await res.json()) as HealthResponse;
  } catch {
    return null;
  }
}

export interface TutorApiRequest {
  message: string;
  history: { role: 'user' | 'assistant'; content: string }[];
  level: CefrLevel;
  topic: string;
  topicLabel: string;
  phase: string;
  turnCount: number;
  maxTurns: number;
  action?: 'turn' | 'opening' | 'closing';
}

export interface TutorApiResponse extends TutorTurnResult {
  configured: boolean;
  missing?: MissingConfig[];
}

/**
 * Llama al tutor en la nube. Si el backend no tiene TUTOR_API_KEY o falla,
 * devuelve null para que la UI use el motor local guiado.
 */
export async function requestTutorTurn(
  payload: TutorApiRequest,
  accessToken?: string | null,
): Promise<TutorApiResponse | null> {
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    const res = await fetch(`${API_BASE_URL}/tutor/turn`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as TutorApiResponse;
    if (!data || !data.replyEn) return null;
    return data;
  } catch {
    return null;
  }
}
