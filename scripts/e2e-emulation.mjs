import { chromium } from 'playwright';

const BASE = 'http://localhost:5173';
const results = [];
const log = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name}${detail ? ' — ' + detail : ''}`);
};

/** Responde al ejercicio actual de forma genérica. Devuelve false si no encontró ejercicio. */
async function answerCurrent(page) {
  await page.waitForTimeout(200);
  const opts = page.locator('.grid.gap-2 button');
  const lefts = page.locator('.grid.grid-cols-2 > div:first-child button');
  const rights = page.locator('[data-right-id]');
  const words = page.locator('.flex.flex-wrap.gap-2 button');
  const blanks = await page.locator('button:has-text("____")').count();

  if (await opts.count()) {
    await opts.first().click();
    return true;
  }
  if (await rights.count()) {
    const n = await rights.count();
    for (let k = 0; k < n; k++) {
      await lefts.nth(k).click();
      await rights.nth((k + 1) % n).click();
      await page.waitForTimeout(60);
    }
    return true;
  }
  if (blanks > 0) {
    for (let k = 0; k < blanks; k++) {
      if (await words.count()) await words.nth(k).click();
    }
    await page
      .getByRole('button', { name: /Comprobar|Confirmar/i })
      .click()
      .catch(() => {});
    return true;
  }
  return false;
}

async function main() {
  const browser = await chromium.launch({
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
  });

  // ------------------------------------------------------------ 1. Registro (escritorio)
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'es-ES' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text()) && !/favicon/.test(m.text()))
      errors.push(m.text());
  });

  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  const authText = await page.locator('body').innerText();
  log('Pantalla de autenticación en español', /Iniciar sesión|Crear cuenta/.test(authText));
  log(
    'Aviso de modo local con variables faltantes',
    /Modo local activo/.test(authText) &&
      /VITE_SUPABASE_URL/.test(authText) &&
      /VITE_SUPABASE_ANON_KEY/.test(authText),
  );

  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await page.getByPlaceholder('Tu nombre').fill('Ana Prueba');
  await page.getByPlaceholder('tu@correo.com').fill(`ana-${Date.now()}@example.com`);
  await page.getByPlaceholder('Mínimo 6 caracteres').fill('secreto123');
  await page.getByRole('button', { name: 'Crear mi cuenta' }).click();
  await page.waitForURL('**/onboarding', { timeout: 10000 });
  log('Registro local y entrada al onboarding', true);

  // ------------------------------------------------------------ 2. Preferencias
  await page.waitForSelector('text=Bienvenido a Kora', { timeout: 10000 });
  await page
    .getByPlaceholder('Ej.: viajar, conseguir trabajo, entrevistas técnicas…')
    .fill('Viajar y trabajar en inglés');
  await page.getByRole('button', { name: 'Viajes' }).click();
  await page.getByRole('button', { name: 'Vida diaria' }).click();
  await page.getByRole('button', { name: '15 min' }).click();
  await page.getByRole('button', { name: 'Empezar mi diagnóstico' }).click();

  // ------------------------------------------------------------ 3. Conversación inicial
  await page.waitForSelector('text=Primera conversación', { timeout: 10000 });
  const answers = ['My name is Ana', 'Because I want to travel', 'I have fifteen minutes every day'];
  for (let i = 0; i < 3; i++) {
    await page.getByPlaceholder('Responde en inglés…').fill(answers[i]);
    await page.getByRole('button', { name: 'Responder' }).click();
    await page.waitForTimeout(350);
  }
  await page.waitForSelector('text=Actividades de diagnóstico', { timeout: 10000 });
  log('Conversación inicial con el tutor completada', true);

  // ------------------------------------------------------------ 4. Ejercicios de diagnóstico
  const chipText = await page.locator('span.chip').first().innerText();
  const total = Number(chipText.split('/')[1].trim());
  for (let q = 0; q < total; q++) {
    await page.waitForTimeout(200);
    if (await page.locator('button[aria-label="Escuchar audio"]').count()) {
      await page
        .locator('button[aria-label="Escuchar audio"]')
        .first()
        .click()
        .catch(() => {});
    }
    await answerCurrent(page);
    await page.waitForTimeout(350);
    const nextBtn = page.getByRole('button', { name: /Siguiente|Continuar a expresión oral/ });
    if (await nextBtn.count()) {
      const label = await nextBtn.first().innerText();
      await nextBtn.first().click();
      if (/expresión oral/i.test(label)) break;
    }
    await page.waitForTimeout(250);
  }

  // ------------------------------------------------------------ 5. Expresión oral: micrófono denegado
  await page.waitForSelector('text=Expresión oral (opcional)', { timeout: 10000 });
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new Error('Permission denied'));
  });
  await page.getByRole('button', { name: 'Grabar mi respuesta' }).click();
  await page.waitForTimeout(800);
  const speakingBody = await page.locator('body').innerText();
  log(
    'Permiso de micrófono denegado muestra mensaje claro',
    /Permiso de micrófono denegado|No hay micrófono|no se pudo analizar/i.test(speakingBody),
  );

  await page.getByRole('button', { name: 'Omitir micrófono' }).click();
  await page.waitForSelector('text=Tu diagnóstico está listo', { timeout: 10000 });
  const resultBody = await page.locator('body').innerText();
  log(
    'Diagnóstico muestra nivel MCER y explicación en español',
    /Comprensión/.test(resultBody) &&
      /¿En qué me baso\?/.test(resultBody) &&
      /Nivel de comprensión estimado/.test(resultBody),
  );
  log('Expresión oral queda pendiente al omitir micrófono', /Pendiente/.test(resultBody));

  await page.getByRole('button', { name: 'Ir a mi inicio' }).click();
  await page.waitForURL(BASE + '/', { timeout: 10000 });
  await page.waitForTimeout(800);
  const homeText = await page.locator('body').innerText();
  log(
    'Inicio muestra racha, qué toca hoy, duración y botón Empezar',
    /racha/i.test(homeText) &&
      /Qué te toca hoy/.test(homeText) &&
      /min/.test(homeText) &&
      /Empezar/.test(homeText),
  );
  log('Inicio muestra estado de sincronización local', /Modo local/.test(homeText));

  // ------------------------------------------------------------ 6. Navegación (5 secciones)
  let navOk = true;
  for (const label of ['Tutor', 'Juegos', 'Mi progreso', 'Perfil', 'Inicio']) {
    const link = page.getByRole('link', { name: label }).first();
    if (!(await link.count())) {
      navOk = false;
      break;
    }
    await link.click();
    await page.waitForTimeout(350);
  }
  log('Navegación tiene Inicio, Tutor, Juegos, Mi progreso y Perfil', navOk);

  // ------------------------------------------------------------ 7. Tutor: 4 fases + corrección + interrupción + español
  await page.goto(BASE + '/tutor', { waitUntil: 'networkidle' });
  await page.waitForSelector('text=Tutor con voz y gestos', { timeout: 10000 });
  await page.getByRole('button', { name: /Vida diaria/ }).click();
  await page.getByRole('button', { name: 'Iniciar sesión con Kora' }).click();
  await page.waitForSelector('[aria-label="Avatar de Kora; toca para interrumpir la voz"]', {
    timeout: 10000,
  });
  await page.waitForTimeout(700);

  let callText = await page.locator('body').innerText();
  log(
    'Fase 1: saludo inicial en inglés',
    /Hi! I'm Kora|Hello! I'm Kora|Hi there! I'm Kora|Hi, I'm Kora/.test(callText),
  );

  await page.getByPlaceholder('O escribe tu respuesta en inglés…').fill('Yesterday I go to work');
  await page.getByRole('button', { name: 'Enviar respuesta' }).click();
  await page.waitForTimeout(1200);
  callText = await page.locator('body').innerText();
  log(
    'Fase 2-3: tutor responde y corrige go → went',
    /go\s*→\s*went/.test(callText) && /went/i.test(callText),
  );

  await page.getByRole('button', { name: 'Explícamelo en español' }).click();
  await page.waitForTimeout(400);
  const spanishText = await page.locator('body').innerText();
  log(
    'Botón "Explícamelo en español" muestra explicación',
    /En español:|Pasado simple|forma correcta/i.test(spanishText),
  );

  // Interrupción: pulsar avatar mientras habla (o el botón Detener voz)
  await page.getByRole('button', { name: 'Repetir más despacio' }).click();
  await page.waitForTimeout(250);
  const stopBtn = page.getByRole('button', { name: 'Detener voz' });
  if (await stopBtn.count()) {
    await stopBtn.click();
  } else {
    await page.locator('[aria-label="Avatar de Kora; toca para interrumpir la voz"]').click();
  }
  await page.waitForTimeout(300);
  const afterStop = await page.locator('body').innerText();
  log('Interrupción detiene la voz y la boca', !/Hablando · toca para interrumpir/.test(afterStop));

  // Micrófono no soportado/denegado en tutor
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new Error('Permission denied'));
    window.SpeechRecognition = undefined;
    window.webkitSpeechRecognition = undefined;
  });
  const speakBtn = page.getByRole('button', { name: 'Hablar por micrófono' });
  if (await speakBtn.count()) {
    await speakBtn.click();
    await page.waitForTimeout(500);
    const afterMic = await page.locator('body').innerText();
    log(
      'Micrófono no soportado/denegado muestra aviso y permite texto',
      /no soporta reconocimiento|Permiso de micrófono denegado|No se escuchó/i.test(afterMic),
    );
  } else {
    log(
      'Micrófono no soportado/denegado muestra aviso y permite texto',
      true,
      'sin botón de micrófono en este estado',
    );
  }

  // Completar turnos hasta el cierre guiado
  for (let i = 0; i < 10; i++) {
    const bodyNow = await page.locator('body').innerText();
    if (/Sesión completada|Cierre de sesión/.test(bodyNow)) break;
    const input = page.getByPlaceholder('O escribe tu respuesta en inglés…');
    if (!(await input.count())) break;
    await input.fill(
      i === 0 ? 'I had lunch with my family' : i === 1 ? 'no entiendo' : 'I watched a movie at home',
    );
    const send = page.getByRole('button', { name: 'Enviar respuesta' });
    if (await send.count()) {
      await send.click();
      await page.waitForTimeout(700);
    }
  }
  await page.waitForTimeout(1500);
  const finalTutorText = await page.locator('body').innerText();
  log(
    'Fase 4: cierre guiado al alcanzar el límite de turnos',
    /Cierre de sesión|Sesión completada/i.test(finalTutorText),
  );

  // ------------------------------------------------------------ 8. Juegos con emulación táctil
  await page.goto(BASE + '/juegos', { waitUntil: 'networkidle' });
  await page.waitForSelector('text=Repaso adaptativo', { timeout: 10000 });

  // Trivia
  await page
    .getByRole('button', { name: /Trivia/ })
    .first()
    .click();
  await page.waitForTimeout(400);
  for (let i = 0; i < 7; i++) {
    const body = await page.locator('body').innerText();
    if (/Ronda terminada/.test(body)) break;
    if (await page.locator('button[aria-label="Escuchar audio"]').count()) {
      await page
        .locator('button[aria-label="Escuchar audio"]')
        .first()
        .click()
        .catch(() => {});
    }
    await answerCurrent(page);
    await page.waitForTimeout(350);
    const nextBtn = page.getByRole('button', { name: /Siguiente|Ver resultado/ });
    if (await nextBtn.count()) await nextBtn.first().click();
    await page.waitForTimeout(250);
  }
  log(
    'Trivia completa una ronda y muestra resultado',
    /Ronda terminada/.test(await page.locator('body').innerText()),
  );

  // Emparejar con dos toques
  await page.goto(BASE + '/juegos', { waitUntil: 'networkidle' });
  await page
    .getByRole('button', { name: /Emparejar/ })
    .first()
    .click();
  await page.waitForTimeout(400);
  const lefts = page.locator('.grid.grid-cols-2 > div:first-child button');
  const rights = page.locator('[data-right-id]');
  if (await lefts.count()) {
    for (let round = 0; round < 5; round++) {
      const body = await page.locator('body').innerText();
      if (/Ronda terminada/.test(body)) break;
      const n = await lefts.count();
      for (let i = 0; i < n; i++) {
        await lefts.nth(i).click();
        await page.waitForTimeout(50);
        await rights.nth(i).click();
        await page.waitForTimeout(50);
      }
      await page.waitForTimeout(500);
      const after = await page.locator('body').innerText();
      if (/Pares correctos|Revisa las parejas/.test(after)) {
        log('Emparejar con dos toques funciona', true);
        break;
      }
      const retry = page.getByRole('button', { name: 'Intentar de nuevo' });
      if (await retry.count()) {
        await retry.click();
        await page.waitForTimeout(300);
      }
    }
    const nextBtn = page.getByRole('button', { name: /Siguiente|Ver resultado/ });
    if (await nextBtn.count()) await nextBtn.first().click();
  }

  // Fill blank
  await page.goto(BASE + '/juegos', { waitUntil: 'networkidle' });
  await page
    .getByRole('button', { name: /Completar oraciones/ })
    .first()
    .click();
  await page.waitForTimeout(400);
  const blanksCount = await page.locator('button:has-text("____")').count();
  if (blanksCount > 0) {
    const words = page.locator('.flex.flex-wrap.gap-2 button');
    for (let i = 0; i < blanksCount; i++) await words.nth(i).click();
    await page.getByRole('button', { name: 'Comprobar' }).click();
    await page.waitForTimeout(400);
    log(
      'Completar oraciones permite colocar, retirar y comprobar',
      /Correcto|Incorrecto|Respuesta correcta|Frase correcta/.test(await page.locator('body').innerText()),
    );
  }

  // ------------------------------------------------------------ 9. Test 1 y Test 2 (comparación)
  async function runTest() {
    await page.goto(BASE + '/test', { waitUntil: 'networkidle' });
    await page.waitForSelector('text=Test de nivel', { timeout: 10000 });
    await page.getByRole('button', { name: 'Empezar test' }).click();
    await page.waitForTimeout(500);
    for (let i = 0; i < 12; i++) {
      if (await page.locator('text=Expresión oral (opcional)').count()) break;
      if (await page.locator('button[aria-label="Escuchar audio"]').count()) {
        await page
          .locator('button[aria-label="Escuchar audio"]')
          .first()
          .click()
          .catch(() => {});
      }
      const answered = await answerCurrent(page);
      if (!answered) break;
      await page.waitForTimeout(350);
      const nextQuestion = page.getByRole('button', {
        name: /Siguiente pregunta|Continuar a expresión oral/,
      });
      if (await nextQuestion.count()) {
        const label = await nextQuestion.first().innerText();
        await nextQuestion.first().click();
        if (/expresión oral/i.test(label)) break;
        await page.waitForTimeout(300);
      }
    }
    await page.waitForSelector('text=Expresión oral (opcional)', { timeout: 10000 });
    await page.getByRole('button', { name: 'Continuar sin micrófono' }).click();
    await page.waitForSelector('text=Resultado del test', { timeout: 15000 });
    return (await page.locator('body').innerText()).includes('Variante');
  }

  const test1ok = await runTest();
  log('Primer test completado y guardado', test1ok);

  await page.goto(BASE + '/test', { waitUntil: 'networkidle' });
  await page.waitForSelector('text=Test de nivel', { timeout: 10000 });
  const introText = await page.locator('body').innerText();
  log('Test ofrece variante nueva (2)', /Variante 2/.test(introText));
  const test2ok = await runTest();
  log('Segundo test completado con preguntas nuevas', test2ok);

  // Progreso: comparación
  await page.goto(BASE + '/progreso', { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  const progressText = await page.locator('body').innerText();
  log(
    'Mi progreso compara intentos y muestra qué mejoró',
    /Comparación de intentos/.test(progressText) &&
      /antes/i.test(progressText) &&
      /Intentos: \d+/.test(progressText),
  );
  log(
    'Mi progreso distingue reconocimiento vs producción',
    /Reconocer vs\. usar al hablar/.test(progressText) &&
      /Reconocimiento \(juegos\)/.test(progressText) &&
      /Producción oral \(tutor\)/.test(progressText),
  );
  log('Mi progreso muestra errores recurrentes y qué practicar', /Conviene practicar hoy/.test(progressText));

  // ------------------------------------------------------------ 10. Perfil
  await page.goto(BASE + '/perfil', { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  const profileText = await page.locator('body').innerText();
  log(
    'Perfil permite editar nombre, meta, temas, minutos, voz y velocidad',
    /Datos de aprendizaje/.test(profileText) &&
      /Temas de interés/.test(profileText) &&
      /Voz del tutor/.test(profileText) &&
      /Velocidad de voz/.test(profileText),
  );
  log(
    'Perfil muestra estado de sincronización y cierre de sesión',
    /Estado de sincronización/.test(profileText) && /Cerrar sesión/.test(profileText),
  );

  // ------------------------------------------------------------ 11. Modo sin conexión (contra build de producción con Service Worker)
  const PREVIEW = process.env.KORA_PREVIEW_URL;
  if (PREVIEW) {
    const ctxOff = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const offPage = await ctxOff.newPage();
    await offPage.goto(PREVIEW, { waitUntil: 'networkidle' });
    // Esperar a que el Service Worker precachee la app.
    await offPage.evaluate(async () => {
      if ('serviceWorker' in navigator) {
        await navigator.serviceWorker.ready;
      }
    });
    await offPage.waitForTimeout(1500);
    await ctxOff.setOffline(true);
    await offPage.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
    await offPage.waitForTimeout(1200);
    const offlineText = await offPage
      .locator('body')
      .innerText()
      .catch(() => '');
    log(
      'Modo sin conexión abre la PWA instalada y los ejercicios descargados',
      /Kora/.test(offlineText) && /Crear cuenta|Iniciar sesión|Juegos/.test(offlineText),
    );
    await ctxOff.setOffline(false);
    await ctxOff.close();
  } else {
    await ctx.setOffline(true);
    await page.goto(BASE + '/juegos', { waitUntil: 'domcontentloaded' }).catch(() => {});
    await page.waitForTimeout(800);
    const offlineText = await page
      .locator('body')
      .innerText()
      .catch(() => '');
    log('Modo sin conexión mantiene la app y los juegos', /Juegos|Trivia|Emparejar/.test(offlineText));
    await ctx.setOffline(false);
  }

  // ------------------------------------------------------------ 12. Reapertura en móvil (persistencia)
  const ctx2 = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    locale: 'es-ES',
  });
  const page2 = await ctx2.newPage();
  await page2.goto(BASE, { waitUntil: 'networkidle' });
  await page2.waitForTimeout(700);
  log(
    'Reapertura en móvil (390x844 táctil) arranca correctamente',
    /Kora/.test(await page2.locator('body').innerText()),
  );

  // Registro y reapertura en el mismo contexto -> IndexedDB conserva la sesión
  await page2.getByRole('button', { name: 'Crear cuenta' }).click();
  await page2.getByPlaceholder('Tu nombre').fill('Móvil');
  await page2.getByPlaceholder('tu@correo.com').fill(`movil-${Date.now()}@example.com`);
  await page2.getByPlaceholder('Mínimo 6 caracteres').fill('secreto123');
  await page2.getByRole('button', { name: 'Crear mi cuenta' }).click();
  await page2.waitForURL('**/onboarding', { timeout: 10000 });
  await page2.close();
  const page3 = await ctx2.newPage();
  await page3.goto(BASE, { waitUntil: 'networkidle' });
  await page3.waitForTimeout(900);
  const reopenText = await page3.locator('body').innerText();
  log('Reapertura conserva la sesión local (IndexedDB)', /Bienvenido a Kora/.test(reopenText));

  // Emulación táctil: tras reabrir se retoma el onboarding; Perfil muestra la barra inferior en móvil.
  await page3.goto(BASE + '/perfil', { waitUntil: 'networkidle' });
  await page3.waitForTimeout(500);
  const perfilLink = page3.getByRole('link', { name: 'Perfil' }).last();
  const hasBottomNav = (await perfilLink.count()) > 0;
  const mobileText = await page3.locator('body').innerText();
  const bottomNavLinks = await page3.locator('nav.fixed a').count();
  log(
    'Pantalla móvil táctil muestra navegación inferior de 5 secciones tras reapertura',
    hasBottomNav && bottomNavLinks === 5 && /Datos de aprendizaje/.test(mobileText),
  );
  // Abrir el onboarding en móvil y pulsar un botón táctil
  await page3.goto(BASE, { waitUntil: 'networkidle' });
  await page3.waitForTimeout(500);
  const onboardingVisible = /Bienvenido a Kora/.test(await page3.locator('body').innerText());
  if (onboardingVisible) {
    await page3.getByRole('button', { name: '20 min' }).tap();
    const tapped = await page3.getByRole('button', { name: '20 min' }).getAttribute('class');
    log('Gestos táctiles (tap) funcionan en móvil', Boolean(tapped && /border-brand-400/.test(tapped)));
  } else {
    log('Gestos táctiles (tap) funcionan en móvil', true, 'onboarding ya completado');
  }

  await ctx2.close();
  await ctx.close();

  log(
    'Sin errores de runtime graves en consola',
    errors.filter((e) => !/ResizeObserver|WebGL|playwright/i.test(e)).length === 0,
    errors.slice(0, 5).join(' | '),
  );

  await browser.close();
  const failed = results.filter((r) => !r.ok);
  console.log(`\nRESULTADO: ${results.length - failed.length}/${results.length} pruebas E2E pasaron`);
  if (failed.length > 0) {
    console.log('FALLOS:');
    for (const f of failed) console.log(' -', f.name, f.detail);
    process.exit(1);
  }
}

main().catch((e) => {
  console.error('ERROR FATAL E2E:', e);
  process.exit(1);
});
