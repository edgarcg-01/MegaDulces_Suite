import { test, expect, type Page, type Route, type TestInfo } from '@playwright/test';
import { writeFileSync } from 'fs';
import { prepararSesion, exigirQueNadaEscribio, type Bitacora } from './apoyo/servidor-falso';
import { CONTADOR } from './apoyo/personas';

/**
 * `[EA]` «Modo conteo»: salidas, contar sin señal y lo que trabaja mientras la pantalla está abierta.
 * Mide, en la pantalla «Contar» (`/almacen/inventory/count`), lo que el PM preguntó el 2026-12-07:
 *   1. ¿se puede salir sin querer? (atrás, recargar, 401 a media cuenta);
 *   2. ¿se puede contar sin señal, también después de una recarga? (catálogo del teléfono, código compartido);
 *   3. ¿qué trabaja con la pantalla quieta? (peticiones, temporizadores, sockets, CPU de la página).
 *
 * Igual que `ea-recorrido-s1-contar.e2e.ts`: bundle público de producción + TODA la API contestada en el navegador
 * (`route.fulfill`, no sale a la red), escrituras bloqueadas por el atrapa-todo, sockets cortados. ⚠️ Formas
 * inventadas (productos, folio, anaqueles), declaradas. ⚠️ Chrome de escritorio emulando un teléfono: NO mide
 * batería real, ni lo que hace Android con una pestaña oculta; mide cuánto trabajo PIDE la página. El service worker
 * va bloqueado por el config (la recarga sin señal simula «el SW sirvió la app»: el bundle sí baja, la API no).
 *
 * Correr:  npx playwright test -c e2e/inventario-fisico/playwright.config.ts ea-modo-conteo --output <carpeta propia>
 * Los resultados (JSON) quedan en la carpeta de salida de cada prueba (`testInfo.outputPath`).
 */

const TELEFONO = { width: 390, height: 844 };
test.use({ viewport: TELEFONO, hasTouch: true, isMobile: true });

const FOLIO = '00000000-0000-4000-8000-0000000013c9';
const BASE = '/commercial/inventory/counts';
const COMPARTIDO = '7500000000999';

type Nivel = { bin_id: string; code: string; nivel: number; estado: 'contado' | 'vacio' | 'pendiente' };
const niveles = (code: string): Nivel[] => [1, 2, 3, 4, 5].map((n) => ({ bin_id: `bin-${code}-${n}`, code: `${code}${n}`, nivel: n, estado: 'pendiente' }));
const rack = (code: string, sec: number) => ({
  aisle_id: `a-${code}`, code, name: `Tienda - Pasillo C - Rack ${sec}`, pass: 1, walk_sequence: sec,
  taken_at: new Date().toISOString(), ya_contado: [], niveles: niveles(code),
});
const RACKS = [rack('TC06', 6), rack('TC07', 7), rack('TC08', 8)];
const nativa = { unit: 'PZA', factor: 1, factor_origen: 'nativa', es_nativa: true };

type Prod = {
  product_id: string; sku: string; product_name: string; brand_name: string | null; location: string | null; unit_default: string;
  units_available: { unit: string; factor: number | null; factor_origen: string | null; es_nativa: boolean }[];
  barcodes: { barcode: string; unit: string | null }[];
};
const BASICOS: Prod[] = [
  { product_id: 'p-paleta', sku: '020101', product_name: 'Paleta de caramelo surtida 40P', brand_name: 'Marca A', location: null, unit_default: 'PZA',
    units_available: [nativa], barcodes: [{ barcode: '7500000000101', unit: 'PZA' }] },
  { product_id: 'p-chocolate', sku: '020202', product_name: 'Chocolate relleno 24P', brand_name: 'Marca B', location: null, unit_default: 'PZA',
    units_available: [nativa, { unit: 'CJA', factor: 24, factor_origen: 'erp_resuelto', es_nativa: false }],
    barcodes: [{ barcode: '7500000000202', unit: 'PZA' }, { barcode: '1750000000202', unit: 'CJA' }] },
  // Dos productos que comparten UN código (el caso de la cuchara y el tenedor del folio de Yurécuaro).
  { product_id: 'p-cuchara', sku: '030101', product_name: 'Cuchara desechable 50P', brand_name: 'Marca R', location: null, unit_default: 'PZA',
    units_available: [nativa], barcodes: [{ barcode: COMPARTIDO, unit: 'PZA' }] },
  { product_id: 'p-tenedor', sku: '030102', product_name: 'Tenedor desechable 50P', brand_name: 'Marca R', location: null, unit_default: 'PZA',
    units_available: [nativa], barcodes: [{ barcode: COMPARTIDO, unit: 'PZA' }] },
];

/** Un catálogo del tamaño de La Piedad (≈3,200 renglones de libro), con nombres, códigos y escalera realistas. */
function catalogoGrande(n: number): Prod[] {
  const out: Prod[] = [];
  const marcas = ['Marca Uno', 'Marca Dos', 'Dulces del Centro', 'Confitera Norte', 'Chocolates Sur'];
  const tipos = ['Paleta', 'Chicle', 'Gomita', 'Chocolate', 'Caramelo', 'Malvavisco', 'Galleta', 'Cacahuate'];
  for (let i = 0; i < n; i++) {
    const sku = String(100000 + i);
    const cajas = i % 10 < 6; // 6 de cada 10 con código de caja
    const paq = i % 10 < 3;   // 3 de cada 10 con paquete
    const units = [nativa as Prod['units_available'][number]];
    if (paq) units.push({ unit: 'PAQ', factor: 10, factor_origen: 'erp_resuelto', es_nativa: false });
    if (cajas) units.push({ unit: 'CJA', factor: 24 + (i % 5) * 12, factor_origen: 'erp_resuelto', es_nativa: false });
    const barcodes = [{ barcode: String(7500000000000 + i * 7), unit: 'PZA' }];
    if (cajas) barcodes.push({ barcode: String(1750000000000 + i * 7), unit: 'CJA' });
    out.push({
      product_id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, sku,
      product_name: `${tipos[i % tipos.length]} sabor surtido ${i % 97} ${10 + (i % 40)}P`,
      brand_name: marcas[i % marcas.length], location: null, unit_default: 'PZA', units_available: units, barcodes,
    });
  }
  return out;
}

interface Estado { todas: { t: number; m: string; p: string }[]; simuladas: string[]; capturas: Record<string, unknown>[]; rackIdx: number; caida: boolean; noAutorizado: boolean; catalogoBytes: number }

async function montar(page: Page, productos: Prod[]): Promise<{ b: Bitacora; e: Estado }> {
  const e: Estado = { todas: [], simuladas: [], capturas: [], rackIdx: 0, caida: false, noAutorizado: false, catalogoBytes: 0 };
  const b = await prepararSesion(page, { persona: CONTADOR, ignorar: [/\/telemetry\//, /\/uso(\/|$|\?)/] });
  await page.addInitScript(() => {
    try {
      if (!navigator.mediaDevices) Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: () => Promise.reject(new Error('sin cámara')) }, configurable: true });
    } catch { /* */ }
    // «Sin señal» que sobrevive a la recarga: la API la corta el servidor falso; aquí sólo `navigator.onLine`.
    try {
      if (sessionStorage.getItem('sin-red') === '1') Object.defineProperty(Navigator.prototype, 'onLine', { get: () => false, configurable: true });
    } catch { /* */ }
  });
  const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  const siguiente = () => {
    const r = RACKS[e.rackIdx];
    return r ? { estado: 'asignado', rack: r, libres: RACKS.length - e.rackIdx - 1, puedes_unirte: [] }
      : { estado: 'terminado', rack: null, libres: 0, puedes_unirte: [], motivo: 'Terminaste.' };
  };
  const porId = (id: string | null | undefined) => productos.find((p) => p.product_id === id);
  const porCodigo = (c: string) => productos.filter((p) => p.barcodes.some((x) => x.barcode === c));
  const resuelto = (p: Prod) => ({ product_id: p.product_id, sku: p.sku, product_name: p.product_name, brand_name: p.brand_name, location: null, unit_sale: 'PZA', unit_default: p.unit_default, units_available: p.units_available });

  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const p = u.pathname.replace(/^.*\/api/, '');
    const m = req.method();
    // ⛔ Sin señal: todo /api falla como red caída, salvo el mapa de permisos (en prod lo sirve la caché del SW).
    if (e.caida && !p.startsWith('/users/me/access')) return route.abort('internetdisconnected');
    // 401 a media cuenta (token vencido o revocado).
    if (e.noAutorizado && p.startsWith(BASE)) {
      e.todas.push({ t: Date.now(), m, p });
      return json(route, { statusCode: 401, message: 'Unauthorized' }, 401);
    }
    if (!p.startsWith(BASE)) return route.fallback();
    e.todas.push({ t: Date.now(), m, p });
    if (m !== 'GET') e.simuladas.push(`${m} ${p}`);
    if (p === `${BASE}/mine`) return json(route, [{ id: FOLIO, folio: 'INV-SIM-MODO', warehouse_id: 'w-sim', warehouse_code: '03', warehouse_name: 'Sucursal de prueba', type: 'full', status: 'counting', current_pass: 1, blind_double_count: false, method: 'trece_mas_trece' }]);
    if (p === `${BASE}/${FOLIO}/count-progress`) return json(route, { folio: 'INV-SIM-MODO', status: 'counting', current_pass: 1, total: productos.length, counted: 0, remaining: productos.length, mine: 0 });
    if (p === `${BASE}/${FOLIO}/session/start`) return json(route, { ok: true, current_pass: 1, status: 'counting' });
    if (p === `${BASE}/${FOLIO}/session/finish`) return json(route, { ok: true, pass: 1 });
    if (p === `${BASE}/${FOLIO}/rack/next`) return json(route, siguiente());
    if (p === `${BASE}/${FOLIO}/rack/reparto`) return json(route, { lista: false, rack: null, reparto: null, ayuda: null });
    if (p === `${BASE}/${FOLIO}/catalog/telefono`) {
      const body = JSON.stringify(productos);
      e.catalogoBytes = Buffer.byteLength(body);
      return route.fulfill({ status: 200, contentType: 'application/json', body });
    }
    if (p === `${BASE}/${FOLIO}/interruption`) return json(route, { recorded: true });
    if (p === `${BASE}/resolve`) {
      const id = u.searchParams.get('product_id') ?? u.searchParams.get('productId');
      const porIdX = porId(id);
      if (porIdX) return json(route, resuelto(porIdX));
      const xs = porCodigo(u.searchParams.get('barcode') ?? '');
      if (xs.length > 1) return json(route, { statusCode: 409, message: 'Ese código es de más de un producto', code: 'CODIGO_AMBIGUO', candidates: xs.map((x) => ({ product_id: x.product_id, sku: x.sku, product_name: x.product_name, barcode: COMPARTIDO })), total_candidatos: xs.length }, 409);
      if (xs.length === 1) return json(route, resuelto(xs[0]));
      return json(route, { statusCode: 404, message: 'Sin producto', code: 'CODIGO_DESCONOCIDO' }, 404);
    }
    if (p === `${BASE}/${FOLIO}/count` && m === 'POST') {
      const cuerpo = JSON.parse(req.postData() || '{}') as Record<string, unknown>;
      e.capturas.push(cuerpo);
      const x = porId(cuerpo['product_id'] as string);
      if (!x) return json(route, { statusCode: 404, message: 'Sin producto', code: 'CODIGO_DESCONOCIDO' }, 404);
      return json(route, { ok: true, item_id: `it-${x.product_id}`, slot: 'count_1', product_id: x.product_id, sku: x.sku, product_name: x.product_name, location: null, quantity: cuerpo['quantity'], capture_mode: 'first', other_captures: [], aisle_code: RACKS[e.rackIdx]?.code ?? null }, 201);
    }
    return route.fallback();
  });
  return { b, e };
}

/** Sockets: se cuentan los intentos (Socket.IO por websocket y por sondeo HTTP), sin servidor detrás. */
async function cortarSockets(page: Page) {
  const s = { ws: [] as { t: number; url: string }[], sondeo: [] as { t: number; url: string }[] };
  await page.routeWebSocket(/.*/, (ws) => { s.ws.push({ t: Date.now(), url: ws.url().replace(/\?.*$/, '') }); });
  await page.route('**/socket.io/**', (r) => { s.sondeo.push({ t: Date.now(), url: r.request().url().replace(/\?.*$/, '') }); return r.abort('blockedbyclient'); });
  return s;
}

async function escanear(page: Page, codigo: string) { await page.keyboard.type(codigo); await page.keyboard.press('Enter'); }
async function teclear(page: Page, texto: string) { await page.keyboard.type(texto, { delay: 120 }); }

async function iniciarYTomarAnaquel(page: Page) {
  await page.goto('/almacen/inventory/count');
  const iniciar = page.getByRole('button', { name: 'Iniciar conteo' });
  await expect(iniciar).toBeVisible({ timeout: 30_000 });
  await iniciar.tap();
  const etiqueta = page.locator('#ic-cambio-etiqueta');
  await expect(etiqueta).toBeVisible();
  await escanear(page, 'TC061');
  await expect(etiqueta).toBeHidden();
  await expect(page.locator('#ic-code')).toBeFocused();
}

async function anotar(page: Page, codigo: string, cantidad: string) {
  await escanear(page, codigo);
  await expect(page.locator('.ic-prod-name')).toBeVisible();
  await page.locator('#ic-qty').focus();
  await teclear(page, cantidad);
  await page.locator('button.ic-submit').tap();
  await expect(page.locator('.ic-anotado')).toBeVisible();
}

function guardar(info: TestInfo, nombre: string, datos: unknown) {
  writeFileSync(info.outputPath(nombre), JSON.stringify(datos, null, 2));
  console.log(`[modo-conteo] ${nombre}:\n${JSON.stringify(datos, null, 2)}`);
}

/** Temporizadores que la página registra (envuelve setInterval/setTimeout ANTES del bundle). */
const INSTRUMENTO = () => {
  const w = window as unknown as { __med: { intervalos: Record<string, number>; tics: Record<string, number>; timeouts: Record<string, number>; vivos: Record<number, number> } };
  w.__med = { intervalos: {}, tics: {}, timeouts: {}, vivos: {} };
  const si = window.setInterval.bind(window);
  const ci = window.clearInterval.bind(window);
  const st = window.setTimeout.bind(window);
  (window as unknown as { setInterval: unknown }).setInterval = (fn: unknown, ms?: number, ...a: unknown[]) => {
    const k = String(ms ?? 0);
    w.__med.intervalos[k] = (w.__med.intervalos[k] ?? 0) + 1;
    const id = si(((...x: unknown[]) => { w.__med.tics[k] = (w.__med.tics[k] ?? 0) + 1; if (typeof fn === 'function') (fn as (...y: unknown[]) => void)(...x); }) as TimerHandler, ms, ...a);
    w.__med.vivos[id as unknown as number] = ms ?? 0;
    return id;
  };
  (window as unknown as { clearInterval: unknown }).clearInterval = (id: number) => { delete w.__med.vivos[id]; return ci(id); };
  (window as unknown as { setTimeout: unknown }).setTimeout = (fn: unknown, ms?: number, ...a: unknown[]) => {
    const k = (ms ?? 0) < 50 ? '<50' : (ms ?? 0) < 1000 ? '<1s' : (ms ?? 0) < 10_000 ? '<10s' : '>=10s';
    w.__med.timeouts[k] = (w.__med.timeouts[k] ?? 0) + 1;
    return st(fn as TimerHandler, ms, ...a);
  };
};

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
test('modo conteo · 1. pantalla quieta con anaquel tomado: peticiones, temporizadores, sockets, CPU (y oculta)', async ({ page }, info) => {
  test.setTimeout(420_000);
  await page.addInitScript(INSTRUMENTO);
  const s = await cortarSockets(page);
  const { b, e } = await montar(page, [...BASICOS, ...catalogoGrande(3200)]);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  await iniciarYTomarAnaquel(page);
  await anotar(page, '7500000000101', '12');
  // Que termine lo del arranque (catálogo a Dexie, primera subida) antes de abrir la ventana quieta.
  await expect(page.getByText('Descargando el catálogo')).toHaveCount(0, { timeout: 60_000 });
  await page.waitForTimeout(5_000);

  const metricas = async () => Object.fromEntries(((await cdp.send('Performance.getMetrics')).metrics as { name: string; value: number }[]).map((x) => [x.name, x.value]));
  const VENTANA = 150_000;
  const m0 = await metricas();
  const t0 = Date.now();
  const ws0 = s.ws.length; const so0 = s.sondeo.length;
  await page.waitForTimeout(VENTANA);
  const m1 = await metricas();
  const t1 = Date.now();
  const quieta = e.todas.filter((x) => x.t >= t0 && x.t <= t1);
  const porRuta = (xs: typeof quieta) => xs.reduce<Record<string, number>>((a, x) => { const k = `${x.m} ${x.p.replace(FOLIO, ':id')}`; a[k] = (a[k] ?? 0) + 1; return a; }, {});
  const delta = (k: string) => Math.round(((m1[k] ?? 0) - (m0[k] ?? 0)) * 1000) / 1000;
  const animaciones = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').map((a) => {
    const t = (a.effect as KeyframeEffect | null)?.target as Element | null;
    return { nombre: (a as CSSAnimation).animationName ?? a.id, en: t ? `${t.tagName.toLowerCase()}.${String(t.className).slice(0, 60)}` : '?', infinita: (a.effect?.getTiming().iterations ?? 1) === Infinity };
  }));
  const med = await page.evaluate(() => (window as unknown as { __med: unknown }).__med);

  // ── La misma pantalla «oculta» (lo que la página cree: `visibilityState = hidden`). No es Android de verdad.
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { get: () => 'hidden', configurable: true });
    Object.defineProperty(document, 'hidden', { get: () => true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const t2 = Date.now();
  await page.waitForTimeout(60_000);
  const oculta = e.todas.filter((x) => x.t >= t2);
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { get: () => 'visible', configurable: true });
    Object.defineProperty(document, 'hidden', { get: () => false, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForTimeout(2_000);
  const alVolver = e.todas.filter((x) => x.t >= t2 + 60_000).map((x) => `${x.m} ${x.p.replace(FOLIO, ':id')}`);
  const toast = await page.locator('.p-toast-message').allInnerTexts().catch(() => []);

  guardar(info, 'quieta.json', {
    ventana_s: VENTANA / 1000,
    peticiones_api_en_la_ventana: quieta.length,
    peticiones_por_minuto: Math.round((quieta.length / (VENTANA / 60_000)) * 10) / 10,
    por_ruta: porRuta(quieta),
    sockets: { intentos_ws_en_ventana: s.ws.length - ws0, sondeos_http_en_ventana: s.sondeo.length - so0, ws_total: s.ws.map((x) => x.url), sondeo_total: s.sondeo.length },
    cdp_en_la_ventana: {
      TaskDuration_s: delta('TaskDuration'), ScriptDuration_s: delta('ScriptDuration'), LayoutDuration_s: delta('LayoutDuration'),
      RecalcStyleDuration_s: delta('RecalcStyleDuration'), LayoutCount: delta('LayoutCount'), RecalcStyleCount: delta('RecalcStyleCount'),
      JSHeapUsedSize_MB: Math.round((m1.JSHeapUsedSize ?? 0) / 1e6 * 10) / 10, Nodes: m1.Nodes, JSEventListeners: m1.JSEventListeners,
    },
    animaciones_corriendo: animaciones,
    temporizadores: med,
    oculta_60s: { peticiones: oculta.length, por_ruta: porRuta(oculta) },
    al_volver: { peticiones: alVolver, toasts: toast },
    catalogo_json_bytes: e.catalogoBytes,
  });
  // Control del instrumento: la ventana vio al menos el sondeo del reparto (cada 20 s) — si no, el contador está roto.
  expect(quieta.some((x) => x.p.endsWith('/rack/reparto'))).toBe(true);
  exigirQueNadaEscribio(b);
});

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
test('modo conteo · 2. el reloj adelantado 40 min: cuántas veces se vuelve a bajar el catálogo entero', async ({ page }, info) => {
  test.setTimeout(240_000);
  await page.clock.install();
  await cortarSockets(page);
  const { b, e } = await montar(page, [...BASICOS, ...catalogoGrande(3200)]);
  await iniciarYTomarAnaquel(page);
  await expect(page.getByText('Descargando el catálogo')).toHaveCount(0, { timeout: 60_000 });
  const t0 = Date.now();
  // `fastForward` dispara cada temporizador vencido UNA vez por salto: con saltos de 10 min, el de 10 min corre una vez
  // por salto (los de 15 y 20 s también, una vez: aquí no se cuentan, eso lo mide la prueba 1 en tiempo real).
  const descargas: number[] = [];
  for (let i = 0; i < 4; i++) {
    await page.clock.fastForward('10:00');
    await page.waitForTimeout(6_000);
    descargas.push(e.todas.filter((x) => x.t >= t0 && x.p.endsWith('/catalog/telefono')).length);
  }
  const despues = e.todas.filter((x) => x.t >= t0);
  const porRuta = despues.reduce<Record<string, number>>((a, x) => { const k = `${x.m} ${x.p.replace(FOLIO, ':id')}`; a[k] = (a[k] ?? 0) + 1; return a; }, {});
  guardar(info, 'reloj-40min.json', { minutos_simulados: 40, descargas_del_catalogo_acumuladas_por_salto: descargas, por_ruta: porRuta, catalogo_json_bytes: e.catalogoBytes });
  expect(Object.keys(porRuta).length).toBeGreaterThan(0);
  exigirQueNadaEscribio(b);
});

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
test('modo conteo · 3. sin señal: contar, recargar y volver (¿se retoma?)', async ({ page }, info) => {
  test.setTimeout(240_000);
  await cortarSockets(page);
  const { b, e } = await montar(page, [...BASICOS, ...catalogoGrande(3200)]);
  const dialogos: { tipo: string; texto: string }[] = [];
  page.on('dialog', (d) => { dialogos.push({ tipo: d.type(), texto: d.message() }); void d.accept(); });
  await iniciarYTomarAnaquel(page);
  await expect(page.getByText('Descargando el catálogo')).toHaveCount(0, { timeout: 60_000 });
  await anotar(page, '7500000000101', '12');
  await page.waitForTimeout(3_000);

  // ── Se va la señal.
  e.caida = true;
  await page.evaluate(() => {
    sessionStorage.setItem('sin-red', '1');
    Object.defineProperty(Navigator.prototype, 'onLine', { get: () => false, configurable: true });
    window.dispatchEvent(new Event('offline'));
  });
  // Un producto del catálogo grande, por su código de CAJA (la escalera sin red).
  await escanear(page, String(1750000000000 + 10 * 7));
  await expect(page.locator('.ic-prod-name')).toBeVisible();
  const sinRedNombre = await page.locator('.ic-prod-name').innerText();
  await page.locator('#ic-qty').focus();
  await teclear(page, '3');
  const conversion = await page.locator('.ic-captura, .ic-card, main').first().innerText().catch(() => '');
  await page.locator('button.ic-submit').tap();
  await expect(page.locator('.ic-anotado')).toBeVisible();
  const anotadoSinRed = (await page.locator('.ic-anotado').innerText()).replace(/\s+/g, ' ');
  await page.screenshot({ path: info.outputPath('3a-sin-red-anotado.png') });

  // ── Recarga sin señal (la app la sirvió el SW; aquí, el bundle baja y la API no contesta).
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(15_000);
  await page.screenshot({ path: info.outputPath('3b-recargada-sin-red.png') });
  const tras = (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 1200);
  const hayCampo = await page.locator('#ic-code').count();
  const hayIniciar = await page.getByRole('button', { name: 'Iniciar conteo' }).count();
  const enDexie = await page.evaluate(() => new Promise<{ capturas: number; sinSubir: number; catalogo: number }>((res) => {
    const r = indexedDB.open('TradeMarketingOfflineDB');
    r.onsuccess = () => {
      const db = r.result;
      const tx = db.transaction(['inventoryScans', 'inventoryCatalog'], 'readonly');
      const a = tx.objectStore('inventoryScans').getAll();
      const c = tx.objectStore('inventoryCatalog').count();
      tx.oncomplete = () => {
        const xs = a.result as { sincronizado?: boolean }[];
        res({ capturas: xs.length, sinSubir: xs.filter((x) => !x.sincronizado).length, catalogo: c.result });
      };
    };
    r.onerror = () => res({ capturas: -1, sinSubir: -1, catalogo: -1 });
  }));
  const anotadoLocal = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('ic-anotado:')).map((k) => [k, (JSON.parse(localStorage.getItem(k) ?? '[]') as unknown[]).length]));

  // ── Vuelve la señal: ¿se retoma sola?
  e.caida = false;
  await page.evaluate(() => {
    sessionStorage.removeItem('sin-red');
    Object.defineProperty(Navigator.prototype, 'onLine', { get: () => true, configurable: true });
    window.dispatchEvent(new Event('online'));
  });
  const reintentar = page.getByRole('button', { name: 'Reintentar' }).first();
  const tocoReintentar = (await reintentar.count()) > 0;
  if (tocoReintentar) await reintentar.tap();
  await page.waitForTimeout(8_000);
  const retomo = await page.locator('#ic-cambio-etiqueta').isVisible().catch(() => false);
  const alVolver = (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 600);
  await page.screenshot({ path: info.outputPath('3c-vuelve-la-senal.png') });
  await page.waitForTimeout(16_000);
  guardar(info, 'sin-red.json', {
    sin_red: { reconocido: sinRedNombre, cantidad_y_conversion_visible: conversion.replace(/\s+/g, ' ').slice(0, 400), anotado: anotadoSinRed },
    dialogos_al_recargar: dialogos,
    recargada_sin_red: { texto: tras, campo_de_codigo: hayCampo, boton_iniciar: hayIniciar, dexie: enDexie, anotado_en_localStorage: anotadoLocal },
    vuelve_la_senal: { toco_reintentar: tocoReintentar, ventana_del_anaquel_otra_vez: retomo, texto: alVolver },
    capturas_que_llegaron_al_servidor: e.capturas.map((c) => [c['product_id'], c['quantity'], c['unit']]),
  });
  exigirQueNadaEscribio(b);
});

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
test('modo conteo · 4. dos productos con el mismo código: ¿pregunta cuál, con y sin señal?', async ({ page }, info) => {
  test.setTimeout(120_000);
  await cortarSockets(page);
  const { b, e } = await montar(page, BASICOS);
  await iniciarYTomarAnaquel(page);
  await expect.poll(() => e.todas.some((x) => x.p.endsWith('/catalog/telefono'))).toBe(true);
  await page.waitForTimeout(2_000);
  const antes = e.todas.length;
  await escanear(page, COMPARTIDO);
  await page.waitForTimeout(2_500);
  const conSenal = {
    // [EA.1.8] Con el arreglo no hay producto reconocido: la lectura no puede esperar sin tope.
    producto_mostrado: await page.locator('.ic-prod-name').innerText({ timeout: 2_000 }).catch(() => null),
    pregunta_cual: await page.getByText(/Tenedor desechable|Cuchara desechable/).count(),
    pidio_al_servidor: e.todas.slice(antes).map((x) => `${x.m} ${x.p}`),
  };
  await page.screenshot({ path: info.outputPath('4a-codigo-compartido-con-senal.png') });
  // Control: el servidor falso SÍ contesta CODIGO_AMBIGUO para ese código si se le pregunta.
  const control = await page.evaluate(async (c) => (await fetch(`/api/commercial/inventory/counts/resolve?barcode=${c}&count_id=x`)).status, COMPARTIDO);
  const entradas = await page.evaluate((c) => new Promise<unknown[]>((res) => {
    const r = indexedDB.open('TradeMarketingOfflineDB');
    r.onsuccess = () => { const q = r.result.transaction('inventoryCatalog').objectStore('inventoryCatalog').index('barcode').getAll(c); q.onsuccess = () => res((q.result as { id: string; product_name: string }[]).map((x) => [x.id, x.product_name])); };
  }), COMPARTIDO);
  guardar(info, 'codigo-compartido.json', { con_senal: conSenal, control_servidor_status: control, entradas_en_dexie_para_ese_codigo: entradas });
  expect(control).toBe(409);
  // ⛔ [EA.1.8] (R2) El teléfono ya no adivina: no guarda la llave del código compartido y le pregunta al servidor.
  //    (Contra un bundle anterior a [EA.1.8] esto se pone rojo: así se midió el 🔴.)
  expect((entradas as unknown[][]).some(([id]) => String(id).endsWith(':' + COMPARTIDO)), 'el teléfono guardó el código compartido con un solo producto').toBe(false);
  expect(conSenal.pidio_al_servidor.some((x) => x.includes('/resolve')), 'reconoció en el teléfono sin preguntar').toBe(true);
  exigirQueNadaEscribio(b);
});

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
test('modo conteo · 5. 401 a media cuenta: qué se le pregunta y qué se borra', async ({ page }, info) => {
  test.setTimeout(150_000);
  await cortarSockets(page);
  const { b, e } = await montar(page, BASICOS);
  await iniciarYTomarAnaquel(page);
  await anotar(page, '7500000000101', '12');
  await page.waitForTimeout(3_000);
  const anotadoAntes = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('ic-anotado:')));
  // Primero se contesta «Cancelar» (quedarse) y se cuenta cuántas veces vuelve a preguntar.
  const dialogos: { t: number; tipo: string; texto: string }[] = [];
  let aceptar = false;
  page.on('dialog', (d) => { dialogos.push({ t: Date.now(), tipo: d.type(), texto: d.message() }); void (aceptar ? d.accept() : d.dismiss()); });
  e.noAutorizado = true;
  const t0 = Date.now();
  await page.waitForTimeout(45_000);
  const enCancelar = dialogos.length;
  const urlTrasCancelar = page.url();
  const tokenTrasCancelar = await page.evaluate(() => !!localStorage.getItem('auth_token'));
  // Luego «Aceptar».
  aceptar = true;
  await page.waitForTimeout(25_000);
  const urlFinal = page.url();
  await page.waitForTimeout(2_000);
  const anotadoDespues = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('ic-anotado:')));
  const bases = await page.evaluate(async () => (indexedDB.databases ? (await indexedDB.databases()).map((d) => d.name) : ['(sin indexedDB.databases)']));
  guardar(info, 'cuatrocientos-uno.json', {
    dialogos_en_45s_cancelando: enCancelar,
    primeros_dialogos: dialogos.slice(0, 3).map((d) => ({ s: Math.round((d.t - t0) / 1000), tipo: d.tipo, texto: d.texto })),
    url_tras_cancelar: urlTrasCancelar, token_tras_cancelar: tokenTrasCancelar,
    url_final: urlFinal,
    anotado_en_localStorage_antes: anotadoAntes, anotado_en_localStorage_despues: anotadoDespues,
    bases_indexeddb_despues: bases,
  });
  exigirQueNadaEscribio(b);
});

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
test('modo conteo · 6. el botón «atrás» con la jornada activa (entrando directo y entrando desde Almacén)', async ({ page }, info) => {
  test.setTimeout(150_000);
  await cortarSockets(page);
  const { b } = await montar(page, BASICOS);
  const dialogos: { tipo: string; texto: string }[] = [];
  page.on('dialog', (d) => { dialogos.push({ tipo: d.type(), texto: d.message() }); void d.dismiss(); });

  // (a) Entró directo a la pantalla (marcador, enlace, app instalada abierta en el conteo).
  await iniciarYTomarAnaquel(page);
  const enlaces = await page.evaluate(() => Array.from(document.querySelectorAll('a[href]')).filter((a) => { const r = a.getBoundingClientRect(); return r.width > 0 && r.height > 0; }).map((a) => `${(a as HTMLElement).innerText.trim().slice(0, 40)} → ${a.getAttribute('href')}`));
  await page.goBack({ waitUntil: 'commit' }).catch(() => null);
  await page.waitForTimeout(3_000);
  const directo = { url_tras_atras: page.url(), dialogos: [...dialogos] };

  // (b) Entró desde Almacén (hay historia dentro de la app): «atrás» pasa por el guard del router.
  dialogos.length = 0;
  await page.goto('/almacen/inventory/count');
  await expect(page.getByRole('button', { name: 'Iniciar conteo' })).toBeVisible({ timeout: 30_000 });
  await page.locator('button.ic-salir').tap(); // «Salir» de antes de iniciar → /almacen
  await page.waitForTimeout(3_000);
  const urlAlmacen = page.url();
  // Vuelve a entrar AL CONTEO DESDE la app (navegación del router, como un enlace interno): así «atrás» queda dentro.
  await page.evaluate(() => { history.pushState({}, '', '/almacen/inventory/count'); window.dispatchEvent(new PopStateEvent('popstate', { state: {} })); });
  await expect(page.getByRole('button', { name: 'Iniciar conteo' })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Iniciar conteo' }).tap();
  await expect(page.locator('#ic-cambio-etiqueta')).toBeVisible();
  await escanear(page, 'TC061');
  await expect(page.locator('#ic-code')).toBeFocused();
  await page.goBack({ waitUntil: 'commit' }).catch(() => null);
  await page.waitForTimeout(3_000);
  const desdeAlmacen = { url_almacen: urlAlmacen, url_tras_atras: page.url(), sigue_el_campo: await page.locator('#ic-code').count(), dialogos: [...dialogos] };
  // (c) Lo mismo, pero contestando «Aceptar» a la pregunta: ¿qué queda de la jornada?
  dialogos.length = 0;
  page.removeAllListeners('dialog');
  page.on('dialog', (d) => { dialogos.push({ tipo: d.type(), texto: d.message() }); void d.accept(); });
  await page.goBack({ waitUntil: 'commit' }).catch(() => null);
  await page.waitForTimeout(3_000);
  const aceptando = { url_tras_atras: page.url(), dialogos: [...dialogos], texto: (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 300) };
  guardar(info, 'atras.json', { enlaces_visibles_con_jornada_activa: enlaces, directo, desde_almacen: desdeAlmacen, desde_almacen_aceptando: aceptando });
  exigirQueNadaEscribio(b);
});

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
test('modo conteo · 7. cuánto ocupa el catálogo en el teléfono, y si el audio de las señales queda encendido', async ({ page }, info) => {
  test.setTimeout(180_000);
  await cortarSockets(page);
  const { b, e } = await montar(page, [...BASICOS, ...catalogoGrande(3200)]);
  const cdp = await page.context().newCDPSession(page);
  const audio: { s: number; evento: string; estado: string }[] = [];
  const t0 = Date.now();
  cdp.on('WebAudio.contextCreated', (x: { context: { contextState: string } }) => audio.push({ s: Math.round((Date.now() - t0) / 1000), evento: 'creado', estado: x.context.contextState }));
  cdp.on('WebAudio.contextChanged', (x: { context: { contextState: string } }) => audio.push({ s: Math.round((Date.now() - t0) / 1000), evento: 'cambio', estado: x.context.contextState }));
  await cdp.send('WebAudio.enable');
  await page.goto('/almacen/inventory/count');
  await expect(page.getByRole('button', { name: 'Iniciar conteo' })).toBeVisible({ timeout: 30_000 });
  const antes = await page.evaluate(async () => { if (!navigator.storage) return { usage: null, quota: null, persistido: null, nota: "navigator.storage no existe fuera de https" }; const x = await navigator.storage.estimate(); return { usage: x.usage ?? null, quota: x.quota ?? null, persistido: await navigator.storage.persisted() }; });
  const tDescarga = Date.now();
  await page.getByRole('button', { name: 'Iniciar conteo' }).tap();
  await expect(page.locator('#ic-cambio-etiqueta')).toBeVisible();
  await escanear(page, 'TC061');
  await expect(page.getByText('Descargando el catálogo')).toHaveCount(0, { timeout: 60_000 });
  const msDescargaYGuardado = Date.now() - tDescarga;
  await page.waitForTimeout(3_000);
  const despues = await page.evaluate(() => new Promise<{ entradas: number; bytes_json: number }>((res) => { const r = indexedDB.open("TradeMarketingOfflineDB"); r.onsuccess = () => { const q = r.result.transaction("inventoryCatalog").objectStore("inventoryCatalog").getAll(); q.onsuccess = () => { const xs = q.result as unknown[]; res({ entradas: xs.length, bytes_json: xs.reduce<number>((a, x) => a + JSON.stringify(x).length, 0) }); }; }; }));
  await anotar(page, '7500000000101', '5');
  const tAnotado = Math.round((Date.now() - t0) / 1000);
  await page.waitForTimeout(45_000);
  const contextos = (await cdp.send('WebAudio.getRealtimeData', { contextId: '' }).catch((err: Error) => ({ error: String(err.message).slice(0, 120) })));
  guardar(info, 'almacen-y-audio.json', {
    catalogo_json_bytes: e.catalogoBytes,
    ms_desde_iniciar_hasta_catalogo_guardado: msDescargaYGuardado,
    storage_antes: antes, storage_despues: despues,
        audio_eventos: audio, anotado_en_s: tAnotado, audio_getRealtimeData: contextos,
  });
  exigirQueNadaEscribio(b);
});
