import { test, expect, type Page, type Route, type Locator } from '@playwright/test';
import { prepararSesion, exigirQueNadaEscribio, type Bitacora } from './apoyo/servidor-falso';
import { CONTADOR } from './apoyo/personas';
import { Recorrido } from './apoyo/recorrido';

/**
 * `[EA.1.2]` S1 «Contar» — el recorrido clic a clic del teléfono del CONTADOR en un folio 13+13 (Fase EA).
 *
 * Carga el **bundle público de producción** (baseURL del config) y contesta TODA la API dentro del navegador:
 *  - `prepararSesion` siembra la sesión (persona `CONTADOR`) y pone el atrapa-todo de `/api` (lo que no se simula
 *    se contesta vacío y queda en `sinSimular`; una escritura que llegue ahí se BLOQUEA y tumba la prueba);
 *  - las rutas del contador se contestan aquí con `route.fulfill()`, que **no sale a la red** — también las
 *    escrituras del flujo (iniciar jornada, pedir anaquel, anotar, cerrar): se contestan en el navegador y se
 *    anotan en `simuladas` para afirmarlas. Nada llega a producción;
 *  - Socket.IO se corta (`routeWebSocket` sin servidor) y su sondeo HTTP se aborta.
 *
 * ⚠️ FORMAS INVENTADAS (declaradas): las respuestas salen de los tipos del front (`comercial.service.ts`:
 * `InventoryCount`, `TomarSiguienteRackRespuesta`, `CerrarRackRespuesta`, `InventoryCounterProgress`,
 * `InventoryCountResult`, `BuscadorDelFolioRespuesta`; `inventory-offline.service.ts`: `CatalogoDelTelefono`) y de
 * las formas que ya usa `apoyo/contador-falso.ts`. Los productos, códigos, anaqueles y el folio son de mentira.
 * El mapa producto → anaquel va VACÍO (`location: null`, búsqueda por anaquel sin productos): la sucursal del 8 no
 * tiene mapa (especificación 13+13, §7). El teléfono se simula CON cámara (`navigator.mediaDevices`): el bundle se
 * sirve aquí por http y Chrome la esconde fuera de https; en el dominio público sí existe.
 *
 * Correr:  npx playwright test -c e2e/inventario-fisico/playwright.config.ts ea-recorrido-s1
 * Salida:  `.resultados/ea/s1-contar/` (tarea básica) y `.resultados/ea/s1-contar-casos/` (los casos del 8).
 */

const TELEFONO = { width: 390, height: 844 };
const CON_TECLADO = { width: 390, height: 490 };
test.use({ viewport: TELEFONO, hasTouch: true, isMobile: true });

const FOLIO = '00000000-0000-4000-8000-0000000013c1';
const BASE = '/commercial/inventory/counts';

type Nivel = { bin_id: string; code: string; nivel: number; estado: 'contado' | 'vacio' | 'pendiente' };
const niveles = (code: string): Nivel[] => [1, 2, 3, 4, 5].map((n) => ({ bin_id: `bin-${code}-${n}`, code: `${code}${n}`, nivel: n, estado: 'pendiente' }));
const rack = (code: string, sec: number, pasillo: string) => ({
  aisle_id: `a-${code}`, code, name: `Tienda - Pasillo ${pasillo} - Rack ${sec}`, pass: 1, walk_sequence: sec,
  taken_at: new Date().toISOString(), ya_contado: [], niveles: niveles(code),
});
const RACKS = [rack('TC06', 6, 'C'), rack('TC07', 7, 'C'), rack('TC08', 8, 'C')];

const nativa = { unit: 'PZA', factor: 1, factor_origen: 'nativa', es_nativa: true };
const PRODUCTOS = [
  { product_id: 'p-paleta', sku: '020101', product_name: 'Paleta de caramelo surtida 40P', brand_name: 'Marca A', location: null, unit_default: 'PZA',
    units_available: [nativa], barcodes: [{ barcode: '7500000000101', unit: 'PZA' }] },
  { product_id: 'p-chocolate', sku: '020202', product_name: 'Chocolate relleno 24P', brand_name: 'Marca B', location: null, unit_default: 'PZA',
    units_available: [nativa, { unit: 'CJA', factor: 24, factor_origen: 'codigo', es_nativa: false }],
    barcodes: [{ barcode: '7500000000202', unit: 'PZA' }, { barcode: '1750000000202', unit: 'CJA' }] },
  { product_id: 'p-galleta', sku: '020303', product_name: 'Galleta rellena de fresa 10P', brand_name: 'Marca C', location: null, unit_default: 'PZA',
    units_available: [nativa, { unit: 'PAQ', factor: 10, factor_origen: 'codigo', es_nativa: false }, { unit: 'CJA', factor: null, factor_origen: null, es_nativa: false }],
    barcodes: [{ barcode: '7500000000303', unit: 'PZA' }] },
  // Sólo se encuentra por NOMBRE (la etiqueta del producto no escanea).
  { product_id: 'p-mazapan', sku: '020404', product_name: 'Mazapán de cacahuate 30P', brand_name: 'Marca D', location: null, unit_default: 'PZA',
    units_available: [nativa], barcodes: [{ barcode: '7500000000404', unit: 'PZA' }] },
];
const DESCONOCIDO = '7509999999995';

interface Estado {
  /** Todo lo que contestó este servidor falso (GET incluidos). */
  todas: string[];
  simuladas: string[];
  capturas: Record<string, unknown>[];
  rackIdx: number;
  /** ms de espera en `rack/next` y `rack/finish` (red lenta). */
  lentoRack: number;
}

/** Instala la API del contador. Devuelve la bitácora del atrapa-todo y el estado del servidor falso. */
async function montar(page: Page, opts: { colgarFolios?: boolean } = {}): Promise<{ b: Bitacora; e: Estado }> {
  const e: Estado = { todas: [], simuladas: [], capturas: [], rackIdx: 0, lentoRack: 0 };
  const b = await prepararSesion(page, {
    persona: CONTADOR,
    ignorar: [/\/telemetry\//, /\/uso(\/|$|\?)/],
  });
  // El teléfono tiene cámara (en https). Sin esto el botón de cámara no se pinta y la primera vista no es la real.
  await page.addInitScript(() => {
    try {
      if (!navigator.mediaDevices) Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: () => Promise.reject(new Error('sin cámara en la prueba')) }, configurable: true });
    } catch { /* sin cámara */ }
  });
  await page.routeWebSocket(/.*/, () => undefined);
  await page.route('**/socket.io/**', (r) => r.abort('blockedbyclient'));

  const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const siguiente = () => {
    const r = RACKS[e.rackIdx];
    return r
      ? { estado: 'asignado', rack: r, libres: RACKS.length - e.rackIdx - 1, puedes_unirte: [] }
      : { estado: 'terminado', rack: null, libres: 0, puedes_unirte: [], motivo: 'Terminaste: ya no queda anaquel ni nivel para ti. Avisa a tu supervisor.' };
  };
  const porId = (id: string | null | undefined) => PRODUCTOS.find((p) => p.product_id === id);
  const porCodigo = (c: string) => PRODUCTOS.find((p) => p.barcodes.some((x) => x.barcode === c));
  const resuelto = (p: (typeof PRODUCTOS)[number]) => ({ product_id: p.product_id, sku: p.sku, product_name: p.product_name, brand_name: p.brand_name, location: p.location, unit_sale: 'PZA', unit_default: p.unit_default, units_available: p.units_available });

  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const p = u.pathname.replace(/^.*\/api/, '');
    const m = req.method();
    if (!p.startsWith(BASE)) return route.fallback();
    e.todas.push(m + ' ' + p);
    if (m !== 'GET') e.simuladas.push(`${m} ${p}`);

    if (p === `${BASE}/mine`) {
      if (opts.colgarFolios) return new Promise<void>(() => { /* nunca contesta: el estado «cargando» */ });
      return json(route, [{ id: FOLIO, folio: 'INV-SIM-1313', warehouse_id: 'w-sim', warehouse_code: '03', warehouse_name: 'Sucursal de prueba', type: 'full', status: 'counting', current_pass: 1, blind_double_count: false, method: 'trece_mas_trece' }]);
    }
    if (p === `${BASE}/${FOLIO}/count-progress`) {
      const mios = new Set(e.capturas.filter((c) => c['product_id']).map((c) => c['product_id'])).size;
      return json(route, { folio: 'INV-SIM-1313', status: 'counting', current_pass: 1, total: 400, counted: 37 + mios, remaining: 363 - mios, mine: mios });
    }
    if (p === `${BASE}/${FOLIO}/session/start`) return json(route, { ok: true, current_pass: 1, status: 'counting' });
    if (p === `${BASE}/${FOLIO}/session/finish`) return json(route, { ok: true, pass: 1 });
    if (p === `${BASE}/${FOLIO}/rack/next`) {
      if (e.lentoRack) await espera(e.lentoRack);
      return json(route, siguiente());
    }
    if (p === `${BASE}/${FOLIO}/rack/finish`) {
      if (e.lentoRack) await espera(e.lentoRack);
      const cuerpo = JSON.parse(req.postData() || '{}') as { niveles_vacios?: string[]; vacio?: boolean };
      const cerrado = RACKS[e.rackIdx];
      const vacios = cuerpo.vacio ? 5 : (cuerpo.niveles_vacios ?? []).length;
      e.rackIdx++;
      return json(route, { ok: true, cerrado: { aisle_id: cerrado?.aisle_id ?? null, pass: 1, faltan_del_catalogo: null, vacio: !!cuerpo.vacio, niveles: { total: 5, contados: 5 - vacios, vacios } }, siguiente: siguiente() });
    }
    if (p === `${BASE}/${FOLIO}/rack/reparto`) return json(route, { partido: false, mis_niveles: [], otros: [] });
    if (p === `${BASE}/${FOLIO}/catalog/telefono`) return json(route, PRODUCTOS);
    if (p === `${BASE}/${FOLIO}/products/search`) {
      const q = (u.searchParams.get('q') ?? '').trim();
      if (!q) return json(route, { q, aisle_id: u.searchParams.get('aisle_id'), modo: 'anaquel', productos: [], total: 0, total_es_minimo: false, aproximado: false, sugerencia: null, en_el_anaquel: 0 });
      const hall = PRODUCTOS.filter((x) => x.product_name.toLowerCase().includes(q.toLowerCase()) || x.sku === q || x.barcodes.some((c) => c.barcode === q));
      const productos = hall.map((x) => ({ product_id: x.product_id, nombre: x.product_name, marca: x.brand_name, sku: x.sku, barcode: x.barcodes[0].barcode, presentaciones: x.units_available.map((un) => ({ unidad: un.unit, factor: un.factor, es_nativa: un.es_nativa })), en_este_anaquel: false, por: 'nombre' }));
      return json(route, { q, aisle_id: u.searchParams.get('aisle_id'), modo: 'busqueda', productos, total: productos.length, total_es_minimo: false, aproximado: false, sugerencia: null, en_el_anaquel: null });
    }
    if (p === `${BASE}/resolve`) {
      const id = u.searchParams.get('product_id') ?? u.searchParams.get('productId');
      const x = porId(id) ?? porCodigo(u.searchParams.get('barcode') ?? '');
      if (x) return json(route, resuelto(x));
      return json(route, { statusCode: 404, message: `Sin producto para el código '${u.searchParams.get('barcode')}'`, code: 'CODIGO_DESCONOCIDO' }, 404);
    }
    if (p === `${BASE}/${FOLIO}/count` && m === 'POST') {
      const cuerpo = JSON.parse(req.postData() || '{}') as Record<string, unknown>;
      e.capturas.push(cuerpo);
      const x = porId(cuerpo['product_id'] as string);
      if (!x) return json(route, { statusCode: 404, message: `Sin producto para el código '${String(cuerpo['barcode'])}'`, code: 'CODIGO_DESCONOCIDO' }, 404);
      return json(route, { ok: true, item_id: `it-${x.product_id}`, slot: 'count_1', product_id: x.product_id, sku: x.sku, product_name: x.product_name, location: null, quantity: cuerpo['quantity'], capture_mode: 'first', other_captures: [], aisle_code: RACKS[e.rackIdx]?.code ?? null }, 201);
    }
    return route.fallback();
  });
  return { b, e };
}

/** Errores de la página y de la consola: si sale «Algo falló en esta pantalla», el hueco es de esta simulación. */
function vigilar(page: Page): string[] {
  const errores: string[] = [];
  page.on('pageerror', (err) => errores.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => { if (msg.type() === 'error') errores.push(`console: ${msg.text().slice(0, 300)}`); });
  return errores;
}

/** El lector de códigos: teclea de golpe (menos de 10 ms por tecla) y manda Enter. */
async function escanear(page: Page, codigo: string) {
  await page.keyboard.type(codigo);
  await page.keyboard.press('Enter');
}
/** Una persona tecleando la cantidad (más de 35 ms entre teclas: si no, la pantalla la toma por un lector). */
async function teclear(page: Page, texto: string) {
  await page.keyboard.type(texto, { delay: 120 });
}
const anotar = (page: Page): Locator => page.locator('button.ic-submit');
/** Toca «Anotar» y mide cuánto tarda el foco en volver al campo del lector (un disparo antes de eso se pierde). */
const focoDeVuelta: number[] = [];
async function tocarAnotar(page: Page) {
  await anotar(page).tap();
  const t0 = Date.now();
  await expect(page.locator('#ic-code')).toBeFocused({ timeout: 5_000 });
  focoDeVuelta.push(Date.now() - t0);
}

async function entrarYTomarElAnaquel(page: Page, r: Recorrido) {
  await page.goto('/almacen/inventory/count');
  const iniciar = page.getByRole('button', { name: 'Iniciar conteo' });
  await expect(iniciar).toBeVisible();
  await r.antes('entrar: la pantalla al abrir, con un solo folio', iniciar);
  await iniciar.tap();
  const etiqueta = page.locator('#ic-cambio-etiqueta');
  await expect(etiqueta).toBeVisible();
  await expect(etiqueta).toBeFocused();
  await r.antes('la ventana «Tu anaquel ahora es» (escanear la etiqueta del nivel 1)', etiqueta);
  await escanear(page, 'TC061');
  await expect(etiqueta).toBeHidden();
}

test('S1 · la tarea básica: un anaquel de 5 niveles con 3 productos, y tomar el siguiente', async ({ page }) => {
  test.setTimeout(120_000);
  const errores = vigilar(page);
  const { b, e } = await montar(page);
  const r = new Recorrido(page, 's1-contar');

  await entrarYTomarElAnaquel(page, r);
  const codigo = page.locator('#ic-code');
  await expect(codigo).toBeFocused();
  // El catálogo del teléfono ya bajó (si no, el escaneo va al servidor; los dos caminos están simulados).
  await expect.poll(() => e.todas.some((t) => t.includes('/catalog/telefono'))).toBe(true);

  // ── Nivel 1: una paleta, en piezas.
  await r.antes('nivel 1: esperando el escaneo', codigo);
  await escanear(page, '7500000000101');
  await expect(page.locator('.ic-prod-name')).toHaveText('Paleta de caramelo surtida 40P');
  await page.setViewportSize(CON_TECLADO);
  await r.antes('producto reconocido, por teclear la cantidad (teclado abierto)', page.locator('#ic-qty'));
  await expect(page.locator('#ic-qty')).toBeFocused();
  await teclear(page, '18');
  await r.antes('cantidad tecleada: tocar «Anotar» (teclado abierto)', anotar(page));
  await tocarAnotar(page);
  await expect(page.locator('.ic-anotado')).toBeVisible();
  await page.setViewportSize(TELEFONO);
  await r.antes('anotado; ahora la etiqueta del nivel 2', codigo);

  // ── Nivel 2: chocolate, escaneando el código de la CAJA.
  await escanear(page, 'TC062');
  await r.antes('nivel 2: esperando el escaneo', codigo);
  await escanear(page, '1750000000202');
  await expect(page.locator('.ic-prod-name')).toHaveText('Chocolate relleno 24P');
  await page.setViewportSize(CON_TECLADO);
  await r.antes('reconocido por el código de la caja (teclado abierto)', page.locator('#ic-qty'));
  await teclear(page, '3');
  await r.antes('3 cajas tecleadas: la cuenta y «Anotar» (teclado abierto)', anotar(page));
  await tocarAnotar(page);
  await expect(page.locator('.ic-anotado')).toBeVisible();
  await page.setViewportSize(TELEFONO);

  // ── Nivel 3: galleta, contada en PAQUETES (la unidad se elige).
  await escanear(page, 'TC063');
  await escanear(page, '7500000000303');
  await expect(page.locator('.ic-prod-name')).toHaveText('Galleta rellena de fresa 10P');
  const paq = page.locator('.ic-unidades button').filter({ hasText: /^Paq/ });
  await r.antes('nivel 3: reconocido en piezas; contó paquetes: elegir la unidad', paq);
  await paq.tap();
  // Tocar la unidad devuelve el foco a la cantidad (`saltarACantidad`): no hace falta otro toque.
  await expect(page.locator('#ic-qty')).toBeFocused();
  await page.setViewportSize(CON_TECLADO);
  await teclear(page, '7');
  await r.antes('7 paquetes tecleados (teclado abierto)', anotar(page));
  await tocarAnotar(page);
  await expect(page.locator('.ic-anotado')).toBeVisible();
  await page.setViewportSize(TELEFONO);

  // ── Niveles 4 y 5 vacíos: «Terminé».
  const termine = page.locator('button.ic-rack-listo');
  await r.antes('niveles 4 y 5 vacíos: tocar «Terminé el anaquel»', termine);
  await termine.tap();
  const dlg = page.locator('dialog.ic-niveles-dlg');
  await expect(dlg).toBeVisible();
  const todos = dlg.getByRole('button', { name: 'Todos están vacíos' });
  await r.antes('la ventana «TC06: 2 niveles sin contar»', todos);
  await todos.tap();
  const confirmar = dlg.locator('button.ic-niveles-confirmar');
  await expect(confirmar).toBeVisible();
  await r.antes('marcados: el botón que nombra los niveles', confirmar);
  await confirmar.tap();

  // ── El siguiente anaquel llega solo.
  const etiqueta = page.locator('#ic-cambio-etiqueta');
  await expect(etiqueta).toBeVisible();
  await r.antes('el siguiente: «Tu anaquel ahora es TC07»', etiqueta);
  await escanear(page, 'TC071');
  await expect(etiqueta).toBeHidden();
  await r.antes('en TC07, nivel 1: esperando el escaneo', codigo);

  // ── Fuera de la tarea: la tarjeta «Anotado» de TC06 sigue a la vista en TC07, con su «Deshacer».
  const deshacer = page.locator('.ic-anotado-deshacer');
  await expect(page.locator('.ic-anotado')).toContainText('en TC06');
  await r.antes('(fuera de la tarea) en TC07 sigue «Anotado … en TC06» con «Deshacer esta captura»', deshacer);
  await deshacer.tap();
  await expect.poll(() => e.capturas.length).toBe(4);
  await r.antes('tras tocar «Deshacer esta captura» estando en TC07');
  r.guardar();
  const deshecha = e.capturas[3];
  console.log('[S1] lo que viajó al tocar «Deshacer» en TC07: ' + JSON.stringify(deshecha));
  // La captura que se deshace es la del anaquel YA CERRADO (TC06), no la del anaquel actual.
  expect(deshecha['aisle_id']).toBe('a-TC06');
  expect(deshecha['undo_of']).toBeTruthy();

  // Lo que el servidor falso recibió: 3 capturas, en el nivel correcto, una vuelta, sólo SUMA.
  expect(e.capturas.slice(0, 3).map((c) => [c['product_id'], c['quantity'], c['unit'], c['bin_id'], c['capture_pass'], c['capture_kind']])).toEqual([
    ['p-paleta', 18, 'PZA', 'bin-TC06-1', 1, 'add'],
    ['p-chocolate', 3, 'CJA', 'bin-TC06-2', 1, 'add'],
    ['p-galleta', 7, 'PAQ', 'bin-TC06-3', 1, 'add'],
  ]);
  expect(e.simuladas.filter((s) => s.includes('/rack/finish'))).toHaveLength(1);
  console.log('[S1] escrituras simuladas (contestadas en el navegador):\n  ' + e.simuladas.join('\n  '));
  console.log('[S1] sin simular:\n  ' + [...new Set(b.sinSimular.map((s) => s.replace(/\?.*$/, '')))].join('\n  '));
  console.log('[S1] ms hasta que el foco vuelve al lector tras «Anotar»: ' + focoDeVuelta.join(', '));
  console.log('[S1] errores:\n  ' + errores.join('\n  '));
  await expect(page.getByText('Algo falló en esta pantalla')).toHaveCount(0);
  exigirQueNadaEscribio(b);
});

test('S1 · los casos del 8: sin nombre, por nombre, código desconocido, cantidad grande, doble toque, sin red, red lenta, salir', async ({ page, context }) => {
  test.setTimeout(180_000);
  const errores = vigilar(page);
  const { b, e } = await montar(page);
  const r = new Recorrido(page, 's1-contar-casos');
  e.lentoRack = 2_500;
  await page.goto('/almacen/inventory/count');
  const iniciar = page.getByRole('button', { name: 'Iniciar conteo' });
  await iniciar.tap();
  // Red lenta al pedir el anaquel.
  await expect(page.getByText('Pidiendo tu siguiente anaquel…')).toBeVisible();
  await r.antes('red lenta: pidiendo el anaquel');
  const etiqueta = page.locator('#ic-cambio-etiqueta');
  await expect(etiqueta).toBeVisible();
  e.lentoRack = 0;
  // La etiqueta equivocada (un producto) en la ventana.
  await escanear(page, '7500000000101');
  await r.antes('en la ventana se escaneó un producto, no la etiqueta', page.getByRole('button', { name: 'Ya estoy ahí' }));
  await page.getByRole('button', { name: 'Ya estoy ahí' }).tap();
  const codigo = page.locator('#ic-code');
  await expect(codigo).toBeFocused();
  await expect.poll(() => e.todas.some((t) => t.includes('/catalog/telefono'))).toBe(true);

  // ── El producto no escanea: «Buscar» por nombre.
  const buscar = page.locator('button.ic-buscar-btn');
  await r.antes('la etiqueta del producto no escanea: tocar «Buscar»', buscar);
  await buscar.tap();
  const hoja = page.locator('dialog.bp-hoja');
  await expect(hoja).toBeVisible();
  await r.antes('la hoja «Buscar producto», vacía (sin mapa)', hoja.locator('input.bp-input'));
  // Primero algo que no está en el folio: «No lo encuentro: anótalo sin nombre», SIN código escaneado.
  await hoja.locator('input.bp-input').focus();
  await teclear(page, 'turron');
  await expect(hoja.getByText(/No encontré/)).toBeVisible();
  const sinNombreSinCodigo = hoja.locator('button.bp-sin-nombre');
  await r.antes('«turron» no está: «No lo encuentro: anótalo sin nombre» sin código escaneado', sinNombreSinCodigo);
  await sinNombreSinCodigo.tap();
  await expect(hoja).toBeHidden();
  await page.waitForTimeout(500);
  const hayCantidad = await page.locator('#ic-qty').count();
  await r.antes(`después de tocarlo: ¿hay campo de cantidad? ${hayCantidad ? 'sí' : 'NO'}`);
  console.log(`[S1 casos] «anótalo sin nombre» sin código → campo de cantidad: ${hayCantidad ? 'sí' : 'NO'}`);
  await buscar.tap();
  await expect(hoja).toBeVisible();
  await hoja.locator('input.bp-input').focus();
  await teclear(page, 'mazap');
  const renglon = hoja.locator('.bp-renglon', { hasText: 'Mazapán' }).first();
  await expect(renglon).toBeVisible();
  await r.antes('resultados de «mazap»', renglon);
  await renglon.tap();
  await expect(page.locator('.ic-prod-name')).toHaveText('Mazapán de cacahuate 30P');
  await page.locator('#ic-qty').focus();
  await page.setViewportSize(CON_TECLADO);
  // Cantidad grande.
  await teclear(page, '1500');
  await r.antes('cantidad grande (1500) tecleada (teclado abierto)', anotar(page));
  await tocarAnotar(page);
  await expect(page.locator('.ic-anotado')).toBeVisible();
  await page.setViewportSize(TELEFONO);
  await r.antes('anotado 1500 por nombre', codigo);

  // ── Código desconocido: la hoja «¿Qué producto es?» se abre sola.
  await escanear(page, DESCONOCIDO);
  await expect(hoja).toBeVisible();
  const sinNombre = hoja.locator('button.bp-sin-nombre');
  await r.antes('código desconocido: la hoja «¿Qué producto es?»', sinNombre);
  await sinNombre.tap();
  await expect(page.locator('.ic-sin-nombre-unidad')).toBeVisible();
  await page.locator('#ic-qty').focus();
  await page.setViewportSize(CON_TECLADO);
  await teclear(page, '6');
  await r.antes('sin nombre, 6 piezas (teclado abierto)', anotar(page));
  await tocarAnotar(page);
  await page.setViewportSize(TELEFONO);
  await expect(page.locator('.ic-anotado')).toBeVisible();
  await r.antes('anotado sin nombre (el servidor contesta 404 y queda por identificar)', codigo);
  // El servidor de verdad GUARDA el código desconocido como «sin nombre» y contesta 404 (controller, `[ICR.Z1.17]`).
  const chip = page.locator('button.ic-falta-chip');
  await expect(chip).toBeVisible({ timeout: 20_000 });
  await chip.scrollIntoViewIfNeeded();
  await r.antes('tras subir el «sin nombre»: el chip «Falta que hagas algo»', chip);
  await chip.tap();
  await r.antes('lo que dice la bandeja del «sin nombre»');
  await chip.tap();
  await codigo.focus();

  // ── Un código en la cantidad (el lector disparó con el foco en la cantidad).
  await escanear(page, '7500000000101');
  await expect(page.locator('.ic-prod-name')).toHaveText('Paleta de caramelo surtida 40P');
  await escanear(page, '7500000000202');
  await r.antes('el lector disparó otro código en la cantidad', anotar(page));
  // ── Doble toque: la misma cantidad dos veces seguidas.
  await page.locator('#ic-qty').focus();
  await page.keyboard.press('Control+A');
  await page.keyboard.press('Backspace');
  await teclear(page, '4');
  await tocarAnotar(page);
  await expect(page.locator('.ic-anotado')).toBeVisible();
  await escanear(page, '7500000000101');
  await page.locator('#ic-qty').focus();
  await teclear(page, '4');
  await anotar(page).tap();
  const doble = page.locator('dialog.ic-doble-dlg');
  await expect(doble).toBeVisible();
  await r.antes('doble toque: «¿Otra vez 4…?»', doble.getByRole('button', { name: 'Era el mismo' }));
  await doble.getByRole('button', { name: 'Era el mismo' }).tap();
  await expect(codigo).toBeFocused();

  // ── Sin red.
  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await escanear(page, '7500000000303');
  await expect(page.locator('.ic-prod-name')).toHaveText('Galleta rellena de fresa 10P');
  await page.locator('#ic-qty').focus();
  await teclear(page, '9');
  await r.antes('sin red: producto reconocido del catálogo del teléfono', anotar(page));
  await anotar(page).tap();
  await expect(page.locator('.ic-anotado')).toBeVisible();
  await r.antes('sin red: anotado, por subir', page.locator('button.ic-rack-listo'));
  await page.locator('button.ic-rack-listo').tap();
  await expect(page.locator('.ic-aviso-cierre')).toBeVisible();
  await r.antes('sin red: «Terminé» con capturas por subir', page.locator('.ic-aviso-cierre'));
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.locator('.ic-nube')).toHaveCount(0, { timeout: 30_000 });

  // ── Salir del conteo.
  const salir = page.locator('button.ic-salir-btn');
  await salir.scrollIntoViewIfNeeded();
  await r.antes('«Salir del conteo» (al pie)', salir);
  await salir.tap();
  const si = page.getByRole('button', { name: 'Sí, salir' });
  await r.antes('la confirmación de salir', si);
  await si.tap();
  await expect(page.getByText(/terminado$/)).toBeVisible();
  await r.antes('la tarjeta «Primer conteo terminado»');
  r.guardar();
  console.log('[S1 casos] escrituras simuladas:\n  ' + e.simuladas.join('\n  '));
  console.log('[S1 casos] capturas:\n  ' + e.capturas.map((c) => JSON.stringify(c)).join('\n  '));
  console.log('[S1 casos] sin simular:\n  ' + [...new Set(b.sinSimular.map((s) => s.replace(/\?.*$/, '')))].join('\n  '));
  console.log('[S1 casos] errores:\n  ' + errores.join('\n  '));
  await expect(page.getByText('Algo falló en esta pantalla')).toHaveCount(0);
  exigirQueNadaEscribio(b);
});

test('S1 · EA-C3: la lista de folios todavía no contesta', async ({ page }) => {
  const errores = vigilar(page);
  const { b } = await montar(page, { colgarFolios: true });
  const r = new Recorrido(page, 's1-contar-cargando');
  await page.goto('/almacen/inventory/count');
  await page.waitForTimeout(3_000);
  const p = await r.antes('3 s después de entrar, sin respuesta de la lista de folios');
  r.guardar();
  console.log('[EA-C3] textos: ' + p.textos.map((t) => t.texto).join(' | '));
  console.log('[EA-C3] errores: ' + errores.join(' | '));
  exigirQueNadaEscribio(b);
});
