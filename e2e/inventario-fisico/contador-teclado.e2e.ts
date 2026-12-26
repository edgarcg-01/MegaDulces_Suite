import { test, expect, type Page, type Route } from '@playwright/test';

/**
 * Auditoría visual del PM (ronda 2, pm-41/42): **con el teclado abierto (390 x 490) y un producto
 * reconocido, la cantidad, la unidad, la cuenta y «Anotar» quedan DENTRO de la vista** — medido con
 * `getBoundingClientRect` en Chrome, no en jsdom (que no hace layout).
 *
 * ── Contra qué corre ───────────────────────────────────────────────────────────────────────
 * Necesita la pantalla del contador con el código de ESTE árbol: `CONTADOR_URL` (por defecto el
 * servidor de desarrollo del PM, `http://[::1]:4300`). El bundle de producción todavía no la trae, así
 * que este archivo NO usa el `baseURL` del config. Sin servidor, la prueba se salta y lo DICE.
 * ⛔ Toda llamada a `/api` se contesta dentro del navegador (`route.fulfill`); lo que no es el origen
 * de la pantalla se aborta. Nada sale a la red.
 *
 *   CONTADOR_URL=http://[::1]:4300 npx playwright test -c e2e/inventario-fisico/playwright.config.ts contador-teclado
 */
const ORIGEN = process.env.CONTADOR_URL || 'http://[::1]:4300';
const FOLIO = 'c0000000-0000-4000-8000-0000000000a1';
const NIVELES = [1, 2, 3, 4, 5].map((n) => ({ bin_id: `bin-tc06-${n}`, code: `TC06${n}`, nivel: n, estado: 'pendiente' }));
const RACK = { aisle_id: 'a-tc06', code: 'TC06', name: 'Tienda - Pasillo C - Rack 6', pass: 1, walk_sequence: 6, taken_at: new Date().toISOString(), niveles: NIVELES };
const FERRERO = {
  product_id: 'p-ferrero-24', sku: '010245', product_name: 'Ferrero Rocher 24P', brand_name: 'Ferrero', location: 'TC06', unit_sale: 'PZA', unit_default: 'PZA',
  units_available: [{ unit: 'PZA', factor: 1, factor_origen: 'nativa', es_nativa: true }, { unit: 'CJA', factor: 24, factor_origen: 'codigo', es_nativa: false }],
};

const KINDER = {
  product_id: 'p-kinder-delice', sku: '010311', product_name: 'Kinder Delice caramelo 10P', brand_name: 'Ferrero', location: 'TC06', unit_sale: 'PZA', unit_default: 'PZA',
  units_available: [{ unit: 'PZA', factor: 1, factor_origen: 'nativa', es_nativa: true }, { unit: 'PAQ', factor: 10, factor_origen: 'codigo', es_nativa: false }, { unit: 'CJA', factor: 24, factor_origen: 'erp', es_nativa: false }],
};
const PRODUCTOS: Record<string, unknown> = { '8000500003787': FERRERO, '8000500167106': KINDER };
/** Ronda 3 del PM: un teclado de Android real es más alto que 354 px; «Anotar» deja este margen al borde. */
const MARGEN = 24;

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64').replace(/=+$/, '');
function token(): string {
  const now = Math.floor(Date.now() / 1000);
  const p = { sub: 'u-contador-1', username: 'contador.prueba', role_name: 'auxiliar_almacen', rol: 'auxiliar_almacen', permissions: { COMMERCIAL_INVENTORY_CONTAR: true }, iat: now, exp: now + 3600 };
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(p)}.firma-falsa`;
}

async function servidorFalso(page: Page): Promise<void> {
  const origen = new URL(ORIGEN).host;
  const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  await page.context().route('**/*', async (route) => {
    const u = new URL(route.request().url());
    if (u.host !== origen || u.pathname.includes('socket.io')) return route.abort('blockedbyclient');
    if (!u.pathname.startsWith('/api/')) return route.continue();
    const p = u.pathname;
    const base = '/api/commercial/inventory/counts';
    if (p === '/api/users/me/access') return json(route, { permissions: { COMMERCIAL_INVENTORY_CONTAR: true } });
    if (p === `${base}/mine`) return json(route, [{ id: FOLIO, folio: 'INV-0042', warehouse_id: 'w-1', warehouse_name: 'Yurécuaro', type: 'full', status: 'counting', current_pass: 1, blind_double_count: true }]);
    if (p === `${base}/${FOLIO}/count-progress`) return json(route, { folio: 'INV-0042', status: 'counting', current_pass: 1, total: 100, counted: 0, remaining: 100, mine: 0 });
    if (p === `${base}/${FOLIO}/session/start`) return json(route, { ok: true, current_pass: 1, status: 'counting' });
    if (p === `${base}/${FOLIO}/rack/next`) return json(route, { estado: 'asignado', rack: RACK, libres: 3, puedes_unirte: [] });
    if (p === `${base}/resolve`) { const prod = PRODUCTOS[u.searchParams.get('barcode') ?? '']; return prod ? json(route, prod) : json(route, { statusCode: 404, message: 'Sin producto' }, 404); }
    if (route.request().method() === 'GET') return json(route, []);
    return json(route, { ok: true });
  });
  await page.context().routeWebSocket(/.*/, () => undefined);
  await page.context().addInitScript((t) => { try { localStorage.setItem('auth_token', t); } catch { /* sin almacenamiento */ } }, token());
}

interface Caja { top: number; bottom: number }
async function medir(page: Page): Promise<{ alto: number; anotar: Caja | null; unidades: Caja | null; cuenta: Caja | null; presentacionCompleta: boolean; botonesDeUnRenglon: boolean }> {
  return page.evaluate(() => {
    const caja = (sel: string) => { const e = document.querySelector(sel); if (!e) return null; const b = e.getBoundingClientRect(); return { top: b.top, bottom: b.bottom }; };
    const pres = document.querySelector('.ic-prod-linea .ic-prod-presentacion') as HTMLElement | null;
    const botones = [...document.querySelectorAll('.ic-cantidad-fila .cc-unidades > button')] as HTMLElement[];
    // Un renglón = el texto no se corta (scrollWidth) y sus cajas de línea están todas a la misma altura.
    const renglon = (e: HTMLElement) => { const r = document.createRange(); r.selectNodeContents(e); const tops = new Set([...r.getClientRects()].filter((c) => c.width > 0).map((c) => Math.round(c.top))); return e.scrollWidth <= e.clientWidth + 1 && tops.size <= 1; };
    return {
      alto: window.innerHeight, anotar: caja('.ic-submit'), unidades: caja('.ic-cantidad-fila .cc-unidades'), cuenta: caja('.ic-cantidad-fila .cc-cuenta'),
      presentacionCompleta: !!pres && pres.scrollWidth <= pres.clientWidth + 1,
      botonesDeUnRenglon: botones.length > 0 && botones.every(renglon) && new Set(botones.map((b) => Math.round(b.getBoundingClientRect().top))).size === 1,
    };
  });
}
const dentro = (c: Caja | null, alto: number) => !!c && c.top >= 0 && c.bottom <= alto;

/** Llega al producto reconocido, contando en cajas (la cuenta visible), con el teclado «abierto». */
async function productoEnCajas(page: Page, codigo = '8000500003787'): Promise<void> {
  await servidorFalso(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${ORIGEN}/almacen/inventory/count`);
  await page.getByRole('button', { name: 'Iniciar conteo' }).click();
  await page.fill('#ic-cambio-etiqueta', 'TC061');
  await page.press('#ic-cambio-etiqueta', 'Enter');
  // `[ICR.R6a]` (firmado por Edgar, 2026-12-18) El foco en el código antes de escanear: ver `enElNivel1` en apoyo/contador-falso.ts.
  await expect(page.locator('#ic-code')).toBeFocused();
  await page.fill('#ic-code', codigo);
  await page.press('#ic-code', 'Enter');
  await page.waitForSelector('.ic-submit');
  await page.fill('#ic-qty', '3');
  await page.locator('.cc-unidad', { hasText: /^Caja/ }).first().click();
  await page.setViewportSize({ width: 390, height: 490 });
  await page.focus('#ic-qty');
}

test.describe('pantalla del contador con el teclado abierto (390 x 490)', () => {
  test.beforeAll(async ({ request }) => {
    const vivo = await request.get(ORIGEN, { timeout: 3000 }).then((r) => r.ok()).catch(() => false);
    test.skip(!vivo, `NO MEDIDO: sin servidor de la pantalla en ${ORIGEN}`);
  });

  test('con producto reconocido caben la unidad, la cuenta y «Anotar»', async ({ page }) => {
    await productoEnCajas(page);
    const m = await medir(page);
    expect(dentro(m.unidades, m.alto), 'la unidad queda bajo el teclado').toBe(true);
    expect(dentro(m.cuenta, m.alto), 'la cuenta queda bajo el teclado').toBe(true);
    expect(dentro(m.anotar, m.alto), '«Anotar» queda bajo el teclado').toBe(true);
  });

  test('Kinder (Piezas · Paquetes · Cajas · Otra) en cajas: una sola fila de un renglón, la presentación completa y «Anotar» a ≥ 24 px del borde', async ({ page }) => {
    await productoEnCajas(page, '8000500167106');
    const m = await medir(page);
    expect(m.botonesDeUnRenglon, 'los rótulos de unidad se parten en dos renglones o en dos filas').toBe(true);
    expect(m.presentacionCompleta, 'la presentación («Caja de 24 piezas») se corta').toBe(true);
    expect(m.anotar && m.anotar.bottom <= m.alto - MARGEN, `«Anotar» termina a ${m.anotar ? Math.round(m.alto - m.anotar.bottom) : '—'} px del borde`).toBe(true);
  });

  test('NEGATIVA — con los rótulos largos partidos en dos renglones, el instrumento ve la fila rota y «Anotar» sin margen', async ({ page }) => {
    await productoEnCajas(page, '8000500167106');
    await page.addStyleTag({ content: '.ic-cantidad-fila .cc-unidades > button{white-space:normal!important;min-height:110px!important}.cc-pregunta{white-space:normal!important}' });
    await page.evaluate(() => document.querySelectorAll('.ic-cantidad-fila .cc-unidades > button').forEach((b) => { if (!b.classList.contains('ic-unidad-btn--otra')) b.textContent = (b.textContent ?? '') + ' de 24 piezas cada uno'; }));
    const m = await medir(page);
    expect(m.botonesDeUnRenglon).toBe(false);
    expect(!!m.anotar && m.anotar.bottom <= m.alto - MARGEN).toBe(false);
  });

  test('ronda 4: con el foco en la cantidad, «Agregar otra unidad» va DEBAJO de «Anotar» y «Anotar» queda completo', async ({ page }) => {
    await productoEnCajas(page, '8000500167106');
    const r = await page.evaluate(() => {
      const caja = (sel: string) => { const e = document.querySelector(sel); return e ? e.getBoundingClientRect() : null; };
      const anotar = caja('.ic-submit');
      const agregar = caja('.ic-mixta-agregar');
      return { alto: window.innerHeight, anotarAbajo: anotar?.bottom ?? null, agregarArriba: agregar?.top ?? null, foco: document.activeElement?.id ?? null, instruccion: !!document.querySelector('.ic-instruccion') };
    });
    expect(r.foco, 'el foco no está en la cantidad').toBe('ic-qty');
    expect(r.instruccion, 'la instrucción sigue arriba con producto en curso').toBe(false);
    expect(r.agregarArriba, 'falta «Agregar otra unidad»').not.toBeNull();
    expect((r.agregarArriba ?? 0) >= (r.anotarAbajo ?? Infinity), '«Agregar otra unidad» va arriba de «Anotar»').toBe(true);
    expect((r.anotarAbajo ?? Infinity) <= r.alto - MARGEN, `«Anotar» termina en ${r.anotarAbajo} de ${r.alto}`).toBe(true);
  });

  test('NEGATIVA — con «Agregar otra unidad» arriba de «Anotar» (como en pm-72), el instrumento ve «Anotar» fuera', async ({ page }) => {
    await productoEnCajas(page, '8000500167106');
    await page.evaluate(() => {
      const acc = document.querySelector('.ic-mixta-acciones');
      const fila = document.querySelector('.ic-cantidad-fila');
      if (acc && fila) fila.after(acc);
      const p = document.createElement('p'); p.className = 'ic-instruccion'; p.textContent = 'Escribe cuántas hay y toca Anotar';
      document.querySelector('.ic-prod-linea')?.before(p);
    });
    const m = await medir(page);
    expect(!!m.anotar && m.anotar.bottom <= m.alto - MARGEN).toBe(false);
  });

  test('NEGATIVA — con la tarjeta de producto y el ancla de antes (alto), «Anotar» se sale y el instrumento lo ve', async ({ page }) => {
    await productoEnCajas(page);
    await page.addStyleTag({ content: '.ic-prod-linea{min-height:140px!important}.ic-anaquel--compacto{flex-direction:column!important}' });
    const m = await medir(page);
    expect(dentro(m.anotar, m.alto)).toBe(false);
  });
});
