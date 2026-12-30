export type CefrLevel = 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';
export type SkillId = 'listening' | 'vocabulary' | 'grammar' | 'speaking';
export type GameType = 'trivia' | 'matching' | 'fill_blank';
export type SyncStatus = 'online' | 'pending' | 'local';
export type TutorPhase = 'greeting' | 'opening_question' | 'active' | 'closing' | 'finished';

export interface UserPreferences {
  voiceName?: string;
  speechRate?: number;
  autoSpeak?: boolean;
  theme?: 'dark' | 'light';
}

export interface UserProfile {
  userId: string;
  displayName: string;
  learningGoal: string;
  interests: string[];
  dailyMinutes: number;
  comprehensionLevel: CefrLevel;
  speakingLevel: CefrLevel | null;
  speakingAssessed: boolean;
  diagnosticCompleted: boolean;
  streak: number;
  lastPracticeDate: string | null;
  preferences: UserPreferences;
  createdAt?: string;
  updatedAt?: string;
}

export type PlanTaskType = 'tutor' | 'game' | 'review' | 'test';

export interface PlanTask {
  id: string;
  dayIndex: number;
  date: string; // YYYY-MM-DD
  type: PlanTaskType;
  title: string;
  description: string;
  durationMin: number;
  status: 'pending' | 'done' | 'skipped';
  meta: {
    topic?: string;
    level?: CefrLevel;
    gameType?: GameType;
    errorKeys?: string[];
    focus?: string;
    productionPrompt?: string;
  };
}

export interface WeeklyPlan {
  id?: string;
  userId: string;
  weekStart: string; // YYYY-MM-DD (lunes)
  goal: string;
  tasks: PlanTask[];
  isActive: boolean;
  updatedAt?: string;
}

export interface SrsState {
  next_review_at: string | null;
  interval_days: number;
  ease: number;
  reps: number;
  lapses: number;
  successes: number;
  failures: number;
  mastered: boolean;
}

export type ErrorDomain = 'recognition' | 'production';

export interface UserError {
  id?: string;
  errorKey: string;
  wrong: string;
  right: string;
  originalSentence: string;
  correctedSentence: string;
  ruleEs: string;
  category: string;
  recognition: SrsState;
  production: SrsState;
  occurrenceCount: number;
  lastSeenAt: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface Correction {
  wrong: string;
  right: string;
  ruleEs: string;
  original: string;
  corrected: string;
  category: string;
  errorKey: string;
}

export interface ConversationTurn {
  id: string;
  turnIndex: number;
  role: 'tutor' | 'user' | 'system';
  phase: TutorPhase;
  textEn: string;
  textOriginal?: string;
  translationEs?: string;
  correction?: Correction | null;
  pronunciationScore?: number | null;
  createdAt: string;
}

export interface ConversationSession {
  id?: string;
  clientSessionId: string;
  topic: string;
  topicLabel: string;
  level: CefrLevel;
  levelMode: 'auto' | 'manual';
  phase: TutorPhase;
  status: 'in_progress' | 'completed' | 'abandoned';
  summary: string;
  turns: ConversationTurn[];
  startedAt: string;
  endedAt?: string;
}

export interface ExerciseBase {
  id: string;
  type: GameType;
  level: CefrLevel;
  topic: string;
  skill: SkillId;
  explanationEs: string;
  errorKey?: string;
}

export interface TriviaExercise extends ExerciseBase {
  type: 'trivia';
  mode: 'text' | 'listening';
  question: string;
  audioText?: string;
  options: string[];
  correctIndex: number;
}

export interface MatchingPair {
  id: string;
  es: string;
  en: string;
}

export interface MatchingExercise extends ExerciseBase {
  type: 'matching';
  pairs: MatchingPair[];
}

export interface FillBlankBlank {
  answers: string[];
  hintEs?: string;
}

export interface FillBlankExercise extends ExerciseBase {
  type: 'fill_blank';
  /** Longitud = blanks.length + 1 */
  sentenceParts: string[];
  blanks: FillBlankBlank[];
  words: string[];
}

export type Exercise = TriviaExercise | MatchingExercise | FillBlankExercise;

export interface GameAttempt {
  clientEventId: string;
  gameId?: string;
  gameType: GameType;
  exerciseId: string;
  cefrLevel: CefrLevel;
  topic: string;
  prompt: string;
  userAnswer: string;
  correctAnswer: string;
  isCorrect: boolean;
  timeMs: number;
  errorKey?: string | null;
  skill?: SkillId;
  occurredAt: string;
}

export interface SkillScores {
  listening: number;
  vocabulary: number;
  grammar: number;
  speaking: number | null;
}

export interface TestAnswerDetail {
  exerciseId: string;
  level: CefrLevel;
  skill: SkillId;
  prompt: string;
  userAnswer: string;
  correctAnswer: string;
  isCorrect: boolean;
  errorKey?: string | null;
}

export interface TestResult {
  clientEventId: string;
  takenAt: string;
  estimatedLevel: CefrLevel;
  comprehensionLevel: CefrLevel;
  speakingLevel: CefrLevel | null;
  scores: SkillScores;
  recurringErrors: string[];
  details: {
    answers: TestAnswerDetail[];
    speakingNotes?: string;
    explanationEs?: string;
    variant?: number;
  };
}

export interface TutorTurnResult {
  replyEn: string;
  translationEs: string;
  correction: Correction | null;
  phase: TutorPhase;
  finished: boolean;
  confusionDetected: boolean;
  nextQuestionEs?: string;
  source: 'local' | 'cloud';
}

export interface LocalAccount {
  userId: string;
  email: string;
  displayName: string;
  passwordHash: string;
  createdAt: string;
}

export interface SyncQueueItem {
  id?: number;
  clientEventId: string;
  entity: 'profile' | 'plan' | 'session' | 'turn' | 'error' | 'attempt' | 'test';
  payload: unknown;
  createdAt: string;
  attempts: number;
  lastError?: string;
}

export interface MissingConfig {
  key: string;
  purpose: string;
}
