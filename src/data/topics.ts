export interface TopicDef {
  id: string;
  label: string;
  description: string;
  emoji: string;
}

export const TOPICS: TopicDef[] = [
  { id: 'daily_life', label: 'Vida diaria', description: 'Rutinas, casa, compras y planes.', emoji: '🏠' },
  {
    id: 'travel',
    label: 'Viajes',
    description: 'Aeropuertos, hoteles, direcciones y transporte.',
    emoji: '✈️',
  },
  {
    id: 'interviews',
    label: 'Entrevistas',
    description: 'Trabajo, experiencia y preguntas comunes.',
    emoji: '💼',
  },
  {
    id: 'tech_english',
    label: 'Inglés técnico',
    description: 'Software, reuniones y soporte técnico.',
    emoji: '💻',
  },
];

export const TOPIC_MAP: Record<string, TopicDef> = Object.fromEntries(TOPICS.map((t) => [t.id, t]));

export function topicLabel(topic: string): string {
  return TOPIC_MAP[topic]?.label ?? 'Tema libre';
}

export const INTEREST_OPTIONS = [
  { id: 'daily_life', label: 'Vida diaria' },
  { id: 'travel', label: 'Viajes' },
  { id: 'interviews', label: 'Entrevistas de trabajo' },
  { id: 'tech_english', label: 'Inglés técnico' },
  { id: 'business', label: 'Negocios' },
  { id: 'culture', label: 'Cultura y películas' },
  { id: 'food', label: 'Comida y restaurantes' },
  { id: 'health', label: 'Salud y bienestar' },
];
