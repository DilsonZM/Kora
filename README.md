# Kora — Aprende a hablar inglés

PWA en español para aprender a hablar inglés: tutor con avatar 3D y voz, diagnóstico MCER, plan semanal adaptativo, juegos con repetición espaciada y seguimiento de progreso. Instalable en Android y usable en computador, con práctica offline y modo local funcional cuando faltan las credenciales en la nube.

## Stack

- **Frontend (PWA):** Vite + React + TypeScript, `vite-plugin-pwa`, Tailwind CSS, Three.js / React Three Fiber + Web Audio API para el avatar 3D.
- **Backend:** Hono (Web Standard, compatible con Vercel Functions en `/api/*`) y servidor local con Bun.
- **Nube:** Supabase Auth (correo y contraseña) + PostgreSQL con Row Level Security (`supabase/schema.sql`).
- **Offline:** IndexedDB (perfil en caché, banco de ejercicios, plan, cola de sincronización idempotente con `client_event_id`).
- **Calidad:** Bun (`bun test`) y Biome (lint y formato).

## Estructura

```
api/[[...route]].ts        Vercel Function (Edge) que enruta /api/*
server/app.ts              App Hono: /api/health y /api/tutor/turn (proxy LLM)
server/dev-server.ts       Servidor API local con Bun (puerto 8787)
src/pages/                 Auth, Diagnóstico/Onboarding, Inicio, Tutor, Juegos, Progreso, Perfil, Test
src/components/            Avatar3D (R3F + fallback SVG), ExerciseCard, Layout
src/lib/                   cefr, srs, corrections, adaptive, diagnostics, testGenerator, tutorEngine, plan
src/db/indexedDb.ts        Persistencia local y cola de sincronización
src/services/              speechService, audioCapture, apiClient, sync, supabase
src/data/                  Banco de ejercicios, temas, verbos irregulares
supabase/schema.sql        Tablas, índices, triggers, políticas RLS y RPC idempotente
scripts/                   Generadores del avatar GLB y de íconos PNG; E2E de emulación
tests/                     Pruebas automatizadas con bun test
public/models/avatar.glb   Avatar 3D generado (CC0) con blendshapes
```

## Requisitos

- [Bun](https://bun.sh) ≥ 1.1 (runtime y gestor de paquetes)
- Opcional: proyecto Supabase y clave de un proveedor LLM compatible con OpenAI Chat Completions

## Puesta en marcha en local

```bash
bun install
cp .env.example .env.local        # opcional: rellena variables si tienes credenciales
# Terminal 1 — API local (puerto 8787)
bun run dev:api
# Terminal 2 — PWA (puerto 5173, /api se proxya a 8787)
bun run dev
```

Abre http://localhost:5173.

Si faltan `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY` la app arranca en **modo local** (cuenta en IndexedDB) e indica exactamente qué variables faltan. Si falta `TUTOR_API_KEY` en el backend, el tutor usa la **práctica guiada local de 4 fases** y los juegos funcionan sin IA.

### Generar assets (opcional)

```bash
bun run gen:avatar   # public/models/avatar.glb (CC0, blendshapes)
bun run gen:icons    # public/icons/*.png
```

## Pruebas y calidad

```bash
bun test            # 40 pruebas: diagnóstico MCER, SRS, juegos, tutor 4 fases, cola idempotente, API
bun run lint        # Biome (lint + formato)
bun run typecheck   # tsc --noEmit
bun run build       # build de producción + Service Worker
```

La prueba E2E de emulación (Chromium headless + Playwright) está en `scripts/e2e-emulation.mjs`; necesita Playwright instalado fuera del proyecto y la app servida en `http://localhost:5173` o un preview en `KORA_PREVIEW_URL`:

```bash
KORA_PREVIEW_URL=http://localhost:4173 bun scripts/e2e-emulation.mjs
```

## Configuración de la nube

### Supabase

1. Crea un proyecto en Supabase.
2. En **SQL Editor**, pega y ejecuta `supabase/schema.sql` (idempotente: tablas `profiles`, `weekly_plans`, `conversation_sessions`, `conversation_turns`, `user_errors`, `game_attempts`, `test_results`, `sync_metadata`; índices; triggers `updated_at`; políticas RLS `auth.uid() = user_id`; RPC `record_game_attempt_event`).
3. En **Authentication → Providers**, activa Email/Password.
4. Copia en `.env.local`:
   ```
   VITE_SUPABASE_URL=https://<project_ref>.supabase.co
   VITE_SUPABASE_ANON_KEY=<anon key>
   ```
   (Nunca uses la `service_role` en el frontend.)

### Tutor LLM (solo backend)

Configura en Vercel (o `.env.local` para `dev:api`):

```
TUTOR_BASE_URL=https://opencode.ai/inference/openai/v1
TUTOR_MODEL=deepseek-v4.1-flash
TUTOR_API_KEY=...
```

Las llamadas externas solo se activan cuando `TUTOR_API_KEY` está configurada. Puedes apuntar `TUTOR_BASE_URL` a un servidor local compatible (p. ej. `http://localhost:11434/v1` con Ollama).

## Despliegue

### Vercel + Supabase

```bash
npm i -g vercel        # si no lo tienes
vercel login
vercel link
vercel env add VITE_SUPABASE_URL
vercel env add VITE_SUPABASE_ANON_KEY
vercel env add TUTOR_BASE_URL
vercel env add TUTOR_MODEL
vercel env add TUTOR_API_KEY
vercel --prod
```

`vercel.json` ya configura build con Bun, `rewrites` para SPA y `/api/*` hacia `api/[[...route]].ts`, y cabeceras de Service Worker/manifiesto.

### Instalar en Android por HTTPS

1. Abre la URL de producción (HTTPS) en Chrome Android.
2. Menú **⋮ → Añadir a pantalla de inicio / Instalar app**.
3. Se abre a pantalla completa (standalone) con los ejercicios descargados disponibles sin conexión (Workbox precachea la app, el avatar y el banco de ejercicios).

### Futuro APK con Capacitor

`VITE_API_BASE_URL` desacopla la URL del backend: usa `/api` en Vercel/web y una URL HTTPS completa (p. ej. `https://tu-app.vercel.app/api`) al empaquetar. El reconocimiento y la síntesis de voz están aislados en `src/services/speechService.ts` (`SpeechProvider`), de modo que se pueden sustituir por plugins nativos sin cambiar la interfaz.

## Funcionalidades implementadas

- **Cuenta, perfil y sincronización:** registro/login/logout con Supabase Auth (o cuenta local en IndexedDB), edición de perfil (nombre, meta, temas, minutos, voz/velocidad), estado de sincronización y cola offline idempotente (`client_event_id`).
- **Primera sesión y plan:** preguntas de meta/temas/minutos, conversación inicial en inglés, diagnóstico con estimación separada de comprensión y expresión oral (A1–C2) y explicación en español; si se omite el micrófono, expresión oral **pendiente**. Plan semanal local adaptativo con tareas diarias, racha y botón Empezar en Inicio.
- **Tutor con voz y gestos:** avatar 3D `.glb` con blendshapes (parpadeo, asentimiento, sonrisa, lip-sync) y fallback SVG; 4 fases (saludo fijo, pregunta de apertura, conversación activa con detección de confusión, cierre guiado); una corrección importante por turno (`go → went`), subtítulos, texto, micrófono (permiso solo al usar), "Repetir más despacio", "Explícamelo en español" e interrupción que detiene voz y boca. La pronunciación solo se evalúa con audio real (Web Audio RMS + reconocedor).
- **Juegos:** Trivia (texto y escucha), Emparejar (arrastre y dos toques, sin bloquear el scroll) y Completar oraciones; banco por nivel y tema con variantes; repetición espaciada y selección adaptativa local.
- **Tests y progreso:** test bajo demanda con variantes nuevas, guardado de resultado/errores, comparación de intentos, qué mejoró, errores recurrentes y distinción reconocimiento vs. producción oral.

## Qué se probó

- **Automatizado (`bun test`, 40 pruebas):** diagnóstico MCER, repetición espaciada, juegos y selección adaptativa, flujo de 4 fases del tutor, cola de sincronización idempotente (con `fake-indexeddb` y cliente Supabase simulado), generación de tests y API (health, 503 sin `TUTOR_API_KEY`, llamada al LLM con fetch simulado, fallback).
- **Emulación (Chromium headless, Playwright, viewport móvil 390×844 táctil y escritorio, 33/33):** recorrido completo registro → preferencias → conversación → diagnóstico → resultado → inicio → tutor (4 fases, corrección `go → went`, explicación en español, interrupción, micrófono denegado) → juegos (trivia, emparejar con dos toques, completar) → primer test → segundo test con variante nueva → progreso comparativo → perfil → modo sin conexión con Service Worker (preview de producción) → reapertura con persistencia en IndexedDB → tap táctil. Sin errores graves de consola.
- **Requiere credenciales / dispositivo real:** el flujo en la nube con Supabase real (registro confirmado por correo, RLS y sincronización entre dos dispositivos) y el tutor LLM real (`TUTOR_API_KEY`), así como el micrófono, la voz del sistema y WebGL reales de un Android físico (en emulación se simularon permisos denegados y se verificó el fallback sin voz/WebGL). La instalación como APK con Capacitor no se probó.

## Licencia del avatar

`public/models/avatar.glb` se genera proceduralmente con `scripts/generate-avatar.ts` y se publica bajo **CC0 1.0** (uso libre, sin atribución).
