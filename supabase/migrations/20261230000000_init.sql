-- ============================================================================
-- Kora — Esquema de base de datos para Supabase (PostgreSQL)
-- Pega este archivo completo en el SQL Editor de tu proyecto Supabase.
-- Es idempotente: puede ejecutarse varias veces sin errores.
-- ============================================================================

-- Extensiones necesarias
create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- 1. profiles — perfil de aprendizaje del usuario
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Estudiante',
  learning_goal text not null default '',
  interests text[] not null default '{}',
  daily_minutes integer not null default 15 check (daily_minutes between 5 and 180),
  comprehension_level text not null default 'A1' check (comprehension_level in ('A1','A2','B1','B2','C1','C2')),
  speaking_level text check (speaking_level is null or speaking_level in ('A1','A2','B1','B2','C1','C2')),
  speaking_assessed boolean not null default false,
  diagnostic_completed boolean not null default false,
  streak integer not null default 0,
  last_practice_date date,
  preferences jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 2. weekly_plans — plan semanal vigente y tareas diarias
-- ---------------------------------------------------------------------------
create table if not exists public.weekly_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  week_start date not null,
  goal text not null default '',
  tasks jsonb not null default '[]'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, week_start)
);
create index if not exists idx_weekly_plans_user on public.weekly_plans(user_id, week_start desc);

-- ---------------------------------------------------------------------------
-- 3. conversation_sessions — sesiones con el tutor
-- ---------------------------------------------------------------------------
create table if not exists public.conversation_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  client_session_id text,
  topic text not null default 'daily_life',
  topic_label text not null default '',
  cefr_level text not null default 'A1' check (cefr_level in ('A1','A2','B1','B2','C1','C2')),
  level_mode text not null default 'auto' check (level_mode in ('auto','manual')),
  phase text not null default 'greeting' check (phase in ('greeting','opening_question','active','closing','finished')),
  status text not null default 'in_progress' check (status in ('in_progress','completed','abandoned')),
  summary text not null default '',
  turn_count integer not null default 0,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, client_session_id)
);
create index if not exists idx_conv_sessions_user on public.conversation_sessions(user_id, started_at desc);

-- ---------------------------------------------------------------------------
-- 4. conversation_turns — turnos de cada sesión
-- ---------------------------------------------------------------------------
create table if not exists public.conversation_turns (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null references public.conversation_sessions(id) on delete cascade,
  client_turn_id text,
  turn_index integer not null default 0,
  role text not null check (role in ('tutor','user','system')),
  phase text not null default 'active',
  text_en text not null default '',
  text_original text not null default '',
  translation_es text not null default '',
  correction jsonb,
  pronunciation_score numeric(5,2),
  created_at timestamptz not null default now(),
  unique (session_id, client_turn_id)
);
create index if not exists idx_conv_turns_session on public.conversation_turns(session_id, turn_index);

-- ---------------------------------------------------------------------------
-- 5. user_errors — banco de errores con repetición espaciada
-- ---------------------------------------------------------------------------
create table if not exists public.user_errors (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  error_key text not null,
  wrong text not null default '',
  right text not null default '',
  original_sentence text not null default '',
  corrected_sentence text not null default '',
  rule_es text not null default '',
  category text not null default 'grammar',
  recognition_state jsonb not null default '{"next_review_at":null,"interval_days":0,"ease":2.5,"reps":0,"lapses":0,"successes":0,"failures":0,"mastered":false}'::jsonb,
  production_state jsonb not null default '{"next_review_at":null,"interval_days":0,"ease":2.5,"reps":0,"lapses":0,"successes":0,"failures":0,"mastered":false}'::jsonb,
  occurrence_count integer not null default 1,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, error_key)
);
create index if not exists idx_user_errors_user on public.user_errors(user_id, last_seen_at desc);

-- ---------------------------------------------------------------------------
-- 6. game_attempts — intentos de juegos (idempotencia por client_event_id)
-- ---------------------------------------------------------------------------
create table if not exists public.game_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  client_event_id text not null,
  game_type text not null check (game_type in ('trivia','matching','fill_blank')),
  exercise_id text not null default '',
  cefr_level text not null default 'A1',
  topic text not null default 'daily_life',
  prompt text not null default '',
  user_answer text not null default '',
  correct_answer text not null default '',
  is_correct boolean not null default false,
  time_ms integer not null default 0,
  error_key text,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (user_id, client_event_id)
);
create index if not exists idx_game_attempts_user on public.game_attempts(user_id, occurred_at desc);
create index if not exists idx_game_attempts_event on public.game_attempts(client_event_id);

-- ---------------------------------------------------------------------------
-- 7. test_results — resultados de tests de nivel
-- ---------------------------------------------------------------------------
create table if not exists public.test_results (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  client_event_id text,
  taken_at timestamptz not null default now(),
  estimated_level text not null default 'A1' check (estimated_level in ('A1','A2','B1','B2','C1','C2')),
  comprehension_level text not null default 'A1',
  speaking_level text,
  listening_score numeric(5,2) not null default 0,
  vocabulary_score numeric(5,2) not null default 0,
  grammar_score numeric(5,2) not null default 0,
  speaking_score numeric(5,2),
  recurring_errors jsonb not null default '[]'::jsonb,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (user_id, client_event_id)
);
create index if not exists idx_test_results_user on public.test_results(user_id, taken_at desc);

-- ---------------------------------------------------------------------------
-- 8. sync_state — metadatos de sincronización del cliente (opcional)
-- ---------------------------------------------------------------------------
create table if not exists public.sync_metadata (
  user_id uuid primary key references auth.users(id) on delete cascade,
  last_synced_at timestamptz not null default now(),
  client_version text not null default ''
);

-- ---------------------------------------------------------------------------
-- Trigger updated_at genérico
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['profiles','weekly_plans','conversation_sessions','user_errors']
  loop
    execute format('drop trigger if exists trg_%1$s_updated on public.%1$s;', t);
    execute format('create trigger trg_%1$s_updated before update on public.%1$s for each row execute function public.set_updated_at();', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Row Level Security: cada usuario solo accede a sus propias filas
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.weekly_plans enable row level security;
alter table public.conversation_sessions enable row level security;
alter table public.conversation_turns enable row level security;
alter table public.user_errors enable row level security;
alter table public.game_attempts enable row level security;
alter table public.test_results enable row level security;
alter table public.sync_metadata enable row level security;

-- profiles
drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles for select using (auth.uid() = user_id);
drop policy if exists profiles_insert_own on public.profiles;
create policy profiles_insert_own on public.profiles for insert with check (auth.uid() = user_id);
drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists profiles_delete_own on public.profiles;
create policy profiles_delete_own on public.profiles for delete using (auth.uid() = user_id);

-- weekly_plans
drop policy if exists weekly_plans_own on public.weekly_plans;
create policy weekly_plans_own on public.weekly_plans for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- conversation_sessions
drop policy if exists conv_sessions_own on public.conversation_sessions;
create policy conv_sessions_own on public.conversation_sessions for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- conversation_turns
drop policy if exists conv_turns_own on public.conversation_turns;
create policy conv_turns_own on public.conversation_turns for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- user_errors
drop policy if exists user_errors_own on public.user_errors;
create policy user_errors_own on public.user_errors for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- game_attempts
drop policy if exists game_attempts_own on public.game_attempts;
create policy game_attempts_own on public.game_attempts for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- test_results
drop policy if exists test_results_own on public.test_results;
create policy test_results_own on public.test_results for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- sync_metadata
drop policy if exists sync_metadata_own on public.sync_metadata;
create policy sync_metadata_own on public.sync_metadata for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- Función RPC opcional: upsert idempotente de intentos de juego
-- ---------------------------------------------------------------------------
create or replace function public.record_game_attempt_event(p_payload jsonb)
returns uuid language plpgsql security invoker as $$
declare new_id uuid;
begin
  insert into public.game_attempts (
    user_id, client_event_id, game_type, exercise_id, cefr_level, topic,
    prompt, user_answer, correct_answer, is_correct, time_ms, error_key, occurred_at
  ) values (
    auth.uid(),
    p_payload->>'client_event_id',
    p_payload->>'game_type',
    coalesce(p_payload->>'exercise_id',''),
    coalesce(p_payload->>'cefr_level','A1'),
    coalesce(p_payload->>'topic','daily_life'),
    coalesce(p_payload->>'prompt',''),
    coalesce(p_payload->>'user_answer',''),
    coalesce(p_payload->>'correct_answer',''),
    coalesce((p_payload->>'is_correct')::boolean, false),
    coalesce((p_payload->>'time_ms')::integer, 0),
    p_payload->>'error_key',
    coalesce((p_payload->>'occurred_at')::timestamptz, now())
  )
  on conflict (user_id, client_event_id) do update
    set occurred_at = least(public.game_attempts.occurred_at, excluded.occurred_at)
  returning id into new_id;
  return new_id;
end;
$$;

grant execute on function public.record_game_attempt_event(jsonb) to authenticated;
