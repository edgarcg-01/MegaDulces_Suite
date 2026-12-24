import { test, expect, request, type Locator, type Page, type APIRequestContext, type Request } from '@playwright/test';
import { readFileSync } from 'node:fs';

/**
 * `[RD.103.5]` — e2e de /comercial/comisiones: el tabulador por familia y el alta en «Quién cobra».
 *
 * Lo que defiende, con su porqué:
 *   1. ⛔ **El riesgo que cerró RD.103.5**: el editor tomaba «la vigente» de TODAS las familias.
 *      Con la versión vecinal en la lista habría estrenado una versión de Ruta Directa con
 *      escalones de markup. Aquí: el editor de Ruta Directa parte de la vigente DE RUTA DIRECTA
 *      (cruzado contra la API) y su estreno manda `familia: 'ruta_directa'`.
 *   2. La vecinal: sin versión, la regla del Excel sólo entra al borrador si la persona la pide
 *      (D-V1) y va en % de markup; no se ofrece simular (y se dice por qué) y el estreno manda
 *      familia, `gate_field: 'markup'`, piso y parte del supervisor.
 *   3. «Quién cobra»: un código vecinal no se deja guardar sin decir con qué tabulador cobra.
 *
 * ⭐ El principio de las suites hermanas: lo que pinta la pantalla se cruza contra lo que responde
 * la API, no contra una cifra escrita a mano.
 *
 * ⛔ SÓLO LECTURA. Los dos `POST` que escriben se interceptan (`page.route`) y se responden aquí;
 * la simulación (`/scales/simulate`) sí va al servidor porque no escribe nada (es permiso VER).
 * Cualquier otro POST/PATCH/PUT/DELETE se ABORTA y la prueba falla.
 */

const RUTA = '/comercial/comisiones';
const API = '/api/commercial/commissions';

const token = (() => {
  const f = process.env.MD_TOKEN_FILE;
  if (!f) return null;
  try { return readFileSync(f, 'utf8').replace(/^"|"$/g, '').trim(); } catch { return null; }
})();

test.skip(!token, 'NO MEDIDO: sin MD_TOKEN_FILE no hay sesión (la suite corre contra prod con un usuario real)');

// ── Tipos mínimos de lo que responde la API ─────────────────────────────────────────────
interface Tier { min_amount: string | number; max_amount: string | number | null; pct: string | number }
interface Escala {
  id: string; code: string; vigente: boolean; familia?: string; gate_field: string;
  share_supervisor_pct: string | number; piso_chofer_venta?: string | number | null; tiers: Tier[];
}
interface Escalas { escalas: Escala[]; piso_editable: string | null; hoy: string }

let api: APIRequestContext;
test.beforeAll(async ({ baseURL }) => {
  api = await request.newContext({ baseURL, extraHTTPHeaders: { Authorization: `Bearer ${token}` } });
});
test.afterAll(async () => { await api?.dispose(); });

/** Con el limitador de la API (200/min) un 429 no es «la API falla»: se espera su ventana. */
const getEscalas = async (): Promise<Escalas> => {
  for (let intento = 1; ; intento++) {
    const r = await api.get(`${API}/scales`);
    if (r.status() === 429 && intento < 4) { await new Promise((ok) => setTimeout(ok, 11_000)); continue; }
    expect(r.status(), 'GET /scales').toBe(200);
    return r.json();
  }
};
const familiaDe = (e: Escala) => e.familia ?? 'ruta_directa';
const vigenteDe = (d: Escalas, familia: string) =>
  d.escalas.filter((e) => familiaDe(e) === familia).find((e) => e.vigente)
  ?? d.escalas.filter((e) => familiaDe(e) === familia)[0] ?? null;

/** Lo que la pantalla quiso escribir, capturado sin dejarlo pasar. */
interface Capturas { estreno: Record<string, unknown>[]; alta: Record<string, unknown>[]; abortadas: string[] }

/**
 * ⛔ La red de seguridad. Se instala ANTES de abrir la pantalla:
 *  · POST /scales (estrenar) y POST /routes (alta) → se capturan y se responden aquí.
 *  · POST /scales/simulate → pasa: no escribe.
 *  · cualquier otra escritura → se aborta y queda anotada (la prueba la exige vacía).
 */
async function blindar(page: Page): Promise<Capturas> {
  const cap: Capturas = { estreno: [], alta: [], abortadas: [] };
  await page.route('**/api/**', async (route) => {
    const req: Request = route.request();
    const m = req.method();
    const url = req.url();
    if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return route.continue();
    if (m === 'POST' && /\/commissions\/scales\/simulate(\?|$)/.test(url)) return route.continue();
    // La telemetría de la app no es una escritura de negocio: se contesta aquí y no sale.
    if (/\/api\/telemetry\//.test(url)) return route.fulfill({ status: 204, body: '' });
    if (m === 'POST' && /\/commissions\/scales(\?|$)/.test(url)) {
      const body = req.postDataJSON() as Record<string, unknown>;
      cap.estreno.push(body);
      return route.fulfill({
        status: 201, contentType: 'application/json',
        body: JSON.stringify({ id: 'e2e-no-escrito', valid_from: body.valid_from, cerro_a: null,
          escalones: Array.isArray(body.tiers) ? body.tiers.length : 0, bonos_heredados: 0 }),
      });
    }
    if (m === 'POST' && /\/commissions\/routes(\?|$)/.test(url)) {
      const body = req.postDataJSON() as Record<string, unknown>;
      cap.alta.push(body);
      return route.fulfill({
        status: 201, contentType: 'application/json',
        body: JSON.stringify({ id: 'e2e-no-escrito', route_code: body.route_code, scale_id: 'e2e',
          familia: body.familia ?? 'ruta_directa', zona: null, chofer_nombre: null, supervisor_nombre: null,
          nomina_banco: body.nomina_banco, activo: true, notes: null, activo_desde: body.activo_desde,
          activo_hasta: null, updated_at: null, updated_by: null, quincenas_pagadas: 0, pagado_historico: 0 }),
      });
    }
    cap.abortadas.push(`${m} ${url}`);
    return route.abort();
  });
  return cap;
}

async function abrir(page: Page, vista: 'Tabulador' | 'Quién cobra', opts: { esperarEscalas?: boolean } = {}) {
  await page.addInitScript((t) => { try { localStorage.setItem('auth_token', t as string); } catch { /* */ } }, token);
  // El limitador de la API (200/min) puede contestar 429 al GET /scales de la página si la suite
  // va pegada: se espera su ventana y se recarga, para que la prueba mida la pantalla y no el límite.
  for (let intento = 1; ; intento++) {
    const escalas = opts.esperarEscalas === false ? null
      : page.waitForResponse((r) => /\/commissions\/scales$/.test(r.url()) && r.request().method() === 'GET');
    // [RD.C3.1] Desde el corte por acto cada vista tiene su dirección: ya no hay un selector
    // «Qué se está viendo» en /comercial/comisiones que lleve al tabulador o a quién cobra.
    await (intento === 1 ? page.goto(`${RUTA}/${VISTA_RUTA[vista]}`) : page.reload());
    const r = await escalas;
    if (!r || r.status() !== 429 || intento === 3) break;
    await page.waitForTimeout(11_000);
  }
  await expect(page.locator(`app-comisiones-${VISTA_RUTA[vista]}`)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('heading', { level: 1, name: VISTA_TITULO[vista] })).toBeVisible({ timeout: 20_000 });
}
const VISTA_RUTA = { 'Tabulador': 'tabulador', 'Quién cobra': 'quien-cobra' } as const;
const VISTA_TITULO = { 'Tabulador': 'Tabulador de comisión', 'Quién cobra': 'Quién cobra comisión' } as const;

/** Los campos de PrimeNG guardan lo tecleado al salir del campo. La fecha va como la escribe la gente: dd/mm/aaaa. */
async function teclear(campo: Locator, valor: string) { await campo.fill(valor); await campo.press('Tab'); }
async function ponerFecha(page: Page, id: string, iso: string) {
  const campo = page.locator(`#${id}`);
  // Tecla por tecla: el calendario de PrimeNG ignora un valor puesto de golpe (fill), y una persona teclea.
  await campo.click();
  await campo.pressSequentially(iso.split('-').reverse().join('/'));
  await campo.press('Escape'); // cierra el calendario: abierto tapa el botón
  await campo.press('Tab');
}

/** Quita la versión vecinal de lo que lee la pantalla: así se ejerce el primer estreno aunque ya haya una. */
async function sinVersionVecinal(page: Page) {
  const d = await getEscalas();
  await page.route('**/commissions/scales', (r) => (r.request().method() === 'GET'
    ? r.fulfill({ status: 200, contentType: 'application/json',
      body: JSON.stringify({ ...d, escalas: d.escalas.filter((e) => familiaDe(e) !== 'vecinal') }) })
    : r.fallback()));
  return d;
}

async function familia(page: Page, nombre: 'Ruta Directa' | 'Vecinal') {
  await page.getByRole('radiogroup', { name: 'De qué familia es el tabulador' })
    .getByRole('radio', { name: nombre }).click();
}

/** Los escalones del borrador, leídos de los campos (`$189,999.99`, `12.01 %`, `-100.00 %`). */
async function escalonesEnPantalla(page: Page) {
  const filas = page.locator('p-table.surf-table').filter({ has: page.getByRole('columnheader', { name: /^Desde/ }) })
    .locator('tbody tr');
  const n = await filas.count();
  const out: { min: number; max: number | null; pct: number; minTexto: string }[] = [];
  const num = (s: string) => (s.trim() === '' ? null : Number(s.replace(/[^0-9.-]/g, '')));
  for (let i = 0; i < n; i++) {
    const ins = filas.nth(i).locator('input');
    const [a, b, c] = [await ins.nth(0).inputValue(), await ins.nth(1).inputValue(), await ins.nth(2).inputValue()];
    out.push({ min: num(a) as number, max: num(b), pct: num(c) as number, minTexto: a });
  }
  return out;
}

const puedeGestionar = async (page: Page) =>
  (await page.getByRole('button', { name: 'Descartar cambios' }).count()) > 0;

// ════════════════════════════════════════════════════════════════════════════════════
test.describe('el blindaje — antes de confiar en él, se prueba', () => {
  test('ningún service worker controla la página y un POST de alta NO sale al servidor', async ({ page }) => {
    const cap = await blindar(page);
    await abrir(page, 'Quién cobra');
    expect(await page.evaluate(() => !!navigator.serviceWorker?.controller),
      'con un service worker activo, page.route no ve sus peticiones (medido 2026-11-04)').toBe(false);
    // Sin token a propósito: si el blindaje fallara, el servidor contestaría 401 y no escribiría.
    const status = await page.evaluate(async () => (await fetch('/api/commercial/commissions/routes', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ route_code: 'E2E-BLINDAJE', nomina_banco: 0, activo_desde: '2099-01-01' }),
    })).status);
    expect(status, 'lo contestó la intercepción (201 falso), no el servidor').toBe(201);
    expect(cap.alta.map((b) => b.route_code)).toEqual(['E2E-BLINDAJE']);
  });
});

test.describe('tabulador por familia — lectura', () => {
  test('Ruta Directa: el editor parte de la vigente DE RUTA DIRECTA (cruzado con la API)', async ({ page }) => {
    const cap = await blindar(page);
    const d = await getEscalas();
    const rd = vigenteDe(d, 'ruta_directa');
    expect(rd, 'hay una versión de Ruta Directa').not.toBeNull();
    await abrir(page, 'Tabulador');
    await familia(page, 'Ruta Directa');

    await expect(page.getByRole('columnheader', { name: 'Desde esta venta' })).toBeVisible();
    // Los escalones llegan con GET /scales: se espera el primero antes de leerlos.
    await expect(page.getByRole('spinbutton', { name: 'Escalón 1, desde' })).toBeVisible();
    const t = await escalonesEnPantalla(page);
    expect(t.length, 'tantos escalones como la vigente RD').toBe(rd!.tiers.length);
    rd!.tiers.forEach((x, i) => {
      expect(t[i].min, `escalón ${i + 1}: desde`).toBeCloseTo(Number(x.min_amount), 2);
      expect(t[i].pct, `escalón ${i + 1}: %`).toBeCloseTo(Number(x.pct), 4);
    });
    // ⭐ Control negativo: si hay versión vecinal, sus escalones (en %) NO son los que se ven aquí.
    const vec = vigenteDe(d, 'vecinal');
    if (vec) expect(t.map((x) => x.min)).not.toEqual(vec.tiers.map((x) => Number(x.min_amount)));
    await expect(page.getByText('Debajo del primero no se cobra nada.')).toBeVisible();
    expect(cap.abortadas, 'ninguna escritura fuera de las interceptadas').toEqual([]);
  });

  test('Vecinal: dice si hay versión y no ofrece simular', async ({ page }) => {
    const cap = await blindar(page);
    const d = await getEscalas();
    const vec = vigenteDe(d, 'vecinal');
    await abrir(page, 'Tabulador');
    await familia(page, 'Vecinal');

    await expect(page.getByRole('columnheader', { name: 'Desde este markup' })).toBeVisible();
    if (vec) {
      await expect(page.getByText(/Rige desde el/)).toBeVisible();
      await expect(page.getByRole('spinbutton', { name: 'Escalón 1, desde' })).toBeVisible();
      expect((await escalonesEnPantalla(page)).length).toBe(vec.tiers.length);
    } else {
      await expect(page.getByText('No hay tabulador vecinal.')).toBeVisible();
      expect((await escalonesEnPantalla(page)).length, 'sin versión, el borrador arranca vacío — no con los de RD').toBe(0);
    }
    await expect(page.getByRole('button', { name: 'Ver qué pasaría' }), 'vecinal: no hay contra qué simular').toHaveCount(0);
    await expect(page.getByText('Debajo del primero no se cobra nada.')).toHaveCount(0);
    // El motivo sale cuando hay algo que simular: al cambiar un escalón.
    if (vec && await puedeGestionar(page)) {
      await expect(page.getByText('No se puede simular:')).toHaveCount(0);
      await teclear(page.getByRole('spinbutton', { name: 'Escalón 1, porcentaje sobre el subtotal' }), '2.5');
      await expect(page.getByText('No se puede simular:')).toBeVisible();
    }
    expect(cap.abortadas).toEqual([]);
  });

  test('Vecinal con el tabulador SIN cargar: no afirma que no hay versión ni deja estrenar (error ≠ vacío)', async ({ page }) => {
    const cap = await blindar(page);
    // Se simula la caída de GET /scales (medido 2026-11-04 con un 429 real del limitador).
    await page.route('**/commissions/scales', (r) => (r.request().method() === 'GET'
      ? r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'caído (e2e)' }) })
      : r.fallback()));
    await abrir(page, 'Tabulador', { esperarEscalas: false });
    await familia(page, 'Vecinal');
    await expect(page.getByText('caído (e2e)')).toBeVisible();
    await expect(page.getByText('No hay tabulador vecinal.'), 'sin dato no se afirma «no hay»').toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Reintentar' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Estrenar esta versión' }),
      'sin saber qué versión rige, no se estrena').toHaveCount(0);
    expect(cap.abortadas).toEqual([]);
  });
});

// ════════════════════════════════════════════════════════════════════════════════════
test.describe('tabulador por familia — lo que la pantalla MANDA al estrenar (interceptado)', () => {
  test('Vecinal sin versión: la regla del Excel entra en % y el estreno manda familia, markup, piso y 20 %', async ({ page }) => {
    const cap = await blindar(page);
    const { piso_editable: min } = await sinVersionVecinal(page);
    await abrir(page, 'Tabulador');
    await familia(page, 'Vecinal');
    await expect(page.getByText('No hay tabulador vecinal.')).toBeVisible();
    test.skip(!(await puedeGestionar(page)), 'NO MEDIDO: el usuario de MD_TOKEN_FILE no tiene COMMERCIAL_COMMISSIONS_GESTIONAR');

    await page.getByRole('button', { name: 'Llenar con la regla del Excel de Comercial' }).click();
    const t = await escalonesEnPantalla(page);
    expect(t.map((x) => [x.min, x.max, x.pct])).toEqual([
      [-100, 12.01, 2.73], [12.01, 13.01, 2.95], [13.01, 15.01, 3.13], [15.01, 18.01, 3.41], [18.01, null, 4],
    ]);
    expect(t[0].minTexto, 'el escalón vecinal se escribe en %, no en pesos').toContain('%');
    expect(t[0].minTexto).not.toContain('$');

    const estrenar = page.getByRole('button', { name: 'Estrenar esta versión' });
    await expect(estrenar, 'sin «Rige desde» no se deja estrenar').toBeDisabled();
    expect(min, 'el piso de fechas viene del tabulador, nunca «undefined»').toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const desde = min! > '2026-10-22' ? min! : '2026-10-22';
    await ponerFecha(page, 'tb-desde-v', desde);
    await expect(estrenar).toBeEnabled();
    await estrenar.click();

    // La confirmación nombra lo que decide, en palabras — y que no se pudo simular.
    const dialogo = page.getByRole('alertdialog', { name: 'Estrenar el tabulador vecinal' });
    await expect(dialogo).toContainText('No se pudo simular');
    await expect(dialogo).toContainText('129,999.99');
    await dialogo.getByRole('button', { name: 'Estrenar' }).click();

    await expect.poll(() => cap.estreno.length).toBe(1);
    const b = cap.estreno[0];
    expect(b.familia).toBe('vecinal');
    expect(b.gate_field).toBe('markup');
    expect(b.piso_chofer_venta).toBe(129999.99);
    expect(b.share_supervisor_pct).toBe(20);
    expect(b.valid_from).toBe(desde);
    expect((b.tiers as Tier[]).length).toBe(5);
    expect((b.tiers as Tier[])[4].max_amount, 'el último escalón va sin techo').toBeNull();
    await expect(page.getByText('Tabulador vecinal estrenado')).toBeVisible();
    expect(cap.abortadas).toEqual([]);
  });

  test('⛔ Ruta Directa: el estreno manda familia ruta_directa y los escalones de RD (el riesgo de RD.103.5)', async ({ page }) => {
    const cap = await blindar(page);
    const escalas = await getEscalas();
    const rd = vigenteDe(escalas, 'ruta_directa');
    await abrir(page, 'Tabulador');
    // Se pasa primero por Vecinal y se vuelve: el borrador tiene que volver a ser el de RD.
    await familia(page, 'Vecinal');
    await familia(page, 'Ruta Directa');
    test.skip(!(await puedeGestionar(page)), 'NO MEDIDO: el usuario de MD_TOKEN_FILE no tiene COMMERCIAL_COMMISSIONS_GESTIONAR');

    // Sin cambios no hay nada que simular: se mueve el porcentaje del primer escalón.
    await expect(page.getByRole('button', { name: 'Ver qué pasaría' })).toBeDisabled();
    await teclear(page.getByRole('spinbutton', { name: 'Escalón 1, porcentaje sobre el subtotal' }), '3.5');
    // La simulación SÍ va al servidor: no escribe (permiso VER) y es obligatoria antes de estrenar en RD.
    // ⚠️ El limitador de la API (200/min) responde 429 si la suite va pegada: se espera su ventana
    // y se reintenta, en vez de leer un 429 como «la simulación no funciona».
    for (let intento = 1; ; intento++) {
      const resp = page.waitForResponse((r) => /\/commissions\/scales\/simulate/.test(r.url()));
      await page.getByRole('button', { name: 'Ver qué pasaría' }).click();
      const r = await resp;
      if (r.status() !== 429 || intento === 3) { expect(r.status(), 'la simulación responde').toBeLessThan(300); break; }
      await page.waitForTimeout(11_000);
    }
    await expect(page.getByText(/la última pagada/)).toBeVisible({ timeout: 30_000 });
    // El piso es el último día ya pagado: la versión nueva empieza, como pronto, al día siguiente.
    const piso = new Date(`${escalas.piso_editable ?? '2026-11-04'}T12:00:00Z`);
    piso.setUTCDate(piso.getUTCDate() + 1);
    const desde = piso.toISOString().slice(0, 10);
    await ponerFecha(page, 'tb-desde', desde);
    await page.getByRole('button', { name: 'Estrenar esta versión' }).click();
    await page.getByRole('alertdialog', { name: 'Estrenar el tabulador' })
      .getByRole('button', { name: 'Estrenar' }).click();

    await expect.poll(() => cap.estreno.length).toBe(1);
    const b = cap.estreno[0];
    expect(b.familia, 'la familia viaja SIEMPRE').toBe('ruta_directa');
    expect(b.valid_from).toBe(desde);
    expect(b.gate_field, 'RD no cambia cómo escalona').toBeUndefined();
    expect(b.piso_chofer_venta, 'RD no tiene piso del chofer').toBeUndefined();
    expect(Number((b.tiers as Tier[])[0].pct), 'manda lo que se cambió').toBe(3.5);
    expect((b.tiers as Tier[]).map((x) => Number(x.min_amount)))
      .toEqual(rd!.tiers.map((x) => Number(x.min_amount)));
    expect(cap.abortadas).toEqual([]);
  });
});

// ════════════════════════════════════════════════════════════════════════════════════
test.describe('«Quién cobra» — el alta de un código vecinal (interceptado)', () => {
  async function abrirAlta(page: Page) {
    await abrir(page, 'Quién cobra');
    const boton = page.getByRole('button', { name: 'Dar de alta una ruta' });
    test.skip((await boton.count()) === 0, 'NO MEDIDO: el usuario no puede dar de alta (sin GESTIONAR)');
    await boton.click();
    const d = page.getByRole('dialog', { name: 'Dar de alta una ruta' });
    await expect(d).toBeVisible();
    return d;
  }

  test('un código vecinal no se deja guardar sin decir con qué tabulador cobra; eligiéndolo, manda la familia', async ({ page }) => {
    const cap = await blindar(page);
    const d = await abrirAlta(page);
    await teclear(d.locator('p-select[name="route_code"] input'), '2V003');
    await teclear(d.locator('p-inputnumber[name="nomina"] input'), '0');
    await ponerFecha(page, 'q-desde', '2026-10-22');
    const guardar = d.getByRole('button', { name: 'Guardar ruta' });

    await expect(guardar, 'poka-yoke: sin familia no se envía').toBeDisabled();
    await expect(d.getByText(/La 2V003 es vecinal/)).toBeVisible();

    await d.getByRole('radiogroup', { name: 'Con qué tabulador cobra' }).getByRole('radio', { name: 'Vecinal' }).click();
    await expect(d.getByText(/es vecinal: di con cuál/)).toHaveCount(0);
    await expect(guardar).toBeEnabled();
    await guardar.click();

    await expect.poll(() => cap.alta.length).toBe(1);
    expect(cap.alta[0]).toMatchObject({ route_code: '2V003', familia: 'vecinal', nomina_banco: 0, activo_desde: '2026-10-22' });
    expect(cap.abortadas).toEqual([]);
  });

  test('control: un código de Ruta Directa se guarda sin elegir familia (lo de siempre)', async ({ page }) => {
    const cap = await blindar(page);
    const d = await abrirAlta(page);
    await teclear(d.locator('p-select[name="route_code"] input'), 'E2E999');
    await teclear(d.locator('p-inputnumber[name="nomina"] input'), '0');
    await ponerFecha(page, 'q-desde', '2026-10-22');
    await expect(d.getByText(/es vecinal: di con cuál/)).toHaveCount(0);
    const guardar = d.getByRole('button', { name: 'Guardar ruta' });
    await expect(guardar).toBeEnabled();
    await guardar.click();

    await expect.poll(() => cap.alta.length).toBe(1);
    expect(cap.alta[0].familia, 'sin elegir, no se manda: el servidor pone Ruta Directa').toBeUndefined();
    expect(cap.abortadas).toEqual([]);
  });
});
