import { test, expect, type Page, type Route, type Locator, type TestInfo } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'fs';
import { prepararSesion, exigirQueNadaEscribio, type Bitacora } from './apoyo/servidor-falso';
import { CONTADOR } from './apoyo/personas';

/**
 * La PANTALLA DEL CONTADOR (`/almacen/inventory/count`) en CELULAR: ¿cabe, se toca y se lee?
 *
 * Recorre el flujo del contador en un folio 13+13 —pedir anaquel, elegir nivel, escanear y teclear, unidad,
 * cantidad, anotar, deshacer, niveles vacíos, cerrar anaquel, el siguiente, anaquel entero vacío, salir— y los
 * estados de error (500 al pedir anaquel, código desconocido, red caída), en cuatro tamaños de teléfono y con el
 * teclado en pantalla simulado (alto reducido: la app declara `interactive-widget=resizes-content`, así que el
 * teclado SÍ encoge el viewport de diseño y reducir el alto es fiel).
 *
 * En cada paso MIDE y AFIRMA (con `expect.soft`, para que un rojo no esconda los demás):
 *  1. sin scroll horizontal (`scrollWidth <= ancho del teléfono`);
 *  2. todo lo accionable mide ≥ 44×44 px;
 *  3. ningún texto recortado por su caja (ni fuera de la pantalla), ni encimado con otro texto, ni dos controles
 *     encimados;
 *  4. lo que la persona tiene que tocar AHORA está a la vista sin desplazarse y nada lo tapa (`elementFromPoint`);
 *  5. elementos fijos/pegados (barras, toasts) encima del campo o del botón.
 * Todo con TOQUES (`locator.tap()`); el teclado sólo para lo que en la vida real es teclado (el lector, que es un
 * teclado físico, y los dígitos de la cantidad).
 *
 * ⛔ Igual que `ea-recorrido-s1-contar.e2e.ts`: bundle público de producción + TODA la API contestada en el navegador
 * (`route.fulfill`, no sale a la red); el atrapa-todo de `prepararSesion` bloquea cualquier escritura que no sea del
 * contador, y las del contador también se contestan aquí. ⚠️ Formas inventadas (folio, anaqueles, productos).
 * ⚠️ Chrome de escritorio emulando un teléfono: no mide un Android real (densidad, fuentes del sistema, teclado real).
 *
 * Correr:   npx playwright test -c e2e/inventario-fisico/playwright.config.ts movil-contador
 * Salida:   capturas y `medidas.json` por tamaño en `MOVIL_SALIDA` (por defecto `.resultados/movil-contador/`).
 * Rojo a propósito: `MOVIL_SOLO_ROTO=1` corre sólo un «teléfono» de 200 px de ancho (las aserciones tienen que caer);
 * el control `aserciones: cada detector ve su defecto` lo prueba en cada corrida sobre una página fabricada.
 */

const SALIDA = process.env.MOVIL_SALIDA || `${__dirname}/.resultados/movil-contador`;

interface Tamano { nombre: string; vp: { width: number; height: number }; conTeclado: { width: number; height: number } }
/** El alto con teclado es el del teléfono menos un teclado de Android con su barra de sugerencias (declarado, no medido en un aparato). */
const TAMANOS: Tamano[] = process.env.MOVIL_SOLO_ROTO
  ? [{ nombre: 'ROTO-200x740', vp: { width: 200, height: 740 }, conTeclado: { width: 200, height: 420 } }]
  : [
      { nombre: '360x740', vp: { width: 360, height: 740 }, conTeclado: { width: 360, height: 420 } },
      { nombre: '390x844', vp: { width: 390, height: 844 }, conTeclado: { width: 390, height: 450 } },
      { nombre: '412x915', vp: { width: 412, height: 915 }, conTeclado: { width: 412, height: 540 } },
      { nombre: '844x390-horizontal', vp: { width: 844, height: 390 }, conTeclado: { width: 844, height: 190 } },
    ];

// ─────────────────────────────────────────────────────────────────────────────────────────────
// El servidor falso del contador (mismas formas que ea-recorrido-s1-contar.e2e.ts)
// ─────────────────────────────────────────────────────────────────────────────────────────────
const FOLIO = '00000000-0000-4000-8000-0000000a0b11';
const BASE = '/commercial/inventory/counts';
type Nivel = { bin_id: string; code: string; nivel: number; estado: 'contado' | 'vacio' | 'pendiente' };
const niveles = (code: string): Nivel[] => [1, 2, 3, 4, 5].map((n) => ({ bin_id: `bin-${code}-${n}`, code: `${code}${n}`, nivel: n, estado: 'pendiente' }));
const rack = (code: string, sec: number) => ({
  aisle_id: `a-${code}`, code, name: `Tienda - Pasillo C - Rack ${sec}`, pass: 1, walk_sequence: sec,
  taken_at: new Date().toISOString(), ya_contado: [], niveles: niveles(code),
});
const RACKS = [rack('TC06', 6), rack('TC07', 7), rack('TC08', 8), rack('TC09', 9)];
const nativa = { unit: 'PZA', factor: 1, factor_origen: 'nativa', es_nativa: true };
const PRODUCTOS = [
  { product_id: 'p-paleta', sku: '020101', product_name: 'Paleta de caramelo surtida 40P', brand_name: 'Marca A', location: null, unit_default: 'PZA',
    units_available: [nativa], barcodes: [{ barcode: '7500000000101', unit: 'PZA' }] },
  { product_id: 'p-chocolate', sku: '020202', product_name: 'Chocolate relleno de avellana con cacahuate garapiñado 24P', brand_name: 'Marca B', location: null, unit_default: 'PZA',
    units_available: [nativa, { unit: 'CJA', factor: 24, factor_origen: 'codigo', es_nativa: false }],
    barcodes: [{ barcode: '7500000000202', unit: 'PZA' }, { barcode: '1750000000202', unit: 'CJA' }] },
  { product_id: 'p-galleta', sku: '020303', product_name: 'Galleta rellena de fresa 10P', brand_name: 'Marca C', location: null, unit_default: 'PZA',
    units_available: [nativa, { unit: 'PAQ', factor: 10, factor_origen: 'codigo', es_nativa: false }, { unit: 'CJA', factor: 120, factor_origen: 'codigo', es_nativa: false }],
    barcodes: [{ barcode: '7500000000303', unit: 'PZA' }] },
  { product_id: 'p-mazapan', sku: '020404', product_name: 'Mazapán de cacahuate 30P', brand_name: 'Marca D', location: null, unit_default: 'PZA',
    units_available: [nativa], barcodes: [{ barcode: '7500000000404', unit: 'PZA' }] },
];
const DESCONOCIDO = '7509999999995';

interface Estado { todas: string[]; simuladas: string[]; capturas: Record<string, unknown>[]; rackIdx: number; caida: boolean; rack500: number }

async function montar(page: Page, opts: { rack500?: number } = {}): Promise<{ b: Bitacora; e: Estado }> {
  const e: Estado = { todas: [], simuladas: [], capturas: [], rackIdx: 0, caida: false, rack500: opts.rack500 ?? 0 };
  const b = await prepararSesion(page, { persona: CONTADOR, ignorar: [/\/telemetry\//, /\/uso(\/|$|\?)/] });
  // El teléfono tiene cámara (el dominio público es https); sin esto el botón de cámara no se pinta.
  await page.addInitScript(() => {
    try {
      if (!navigator.mediaDevices) Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: () => Promise.reject(new Error('sin cámara en la prueba')) }, configurable: true });
    } catch { /* sin cámara */ }
  });
  await page.routeWebSocket(/.*/, () => undefined);
  await page.route('**/socket.io/**', (r) => r.abort('blockedbyclient'));
  const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  const siguiente = () => {
    const r = RACKS[e.rackIdx];
    return r ? { estado: 'asignado', rack: r, libres: RACKS.length - e.rackIdx - 1, puedes_unirte: [] }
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
    // Red caída: toda la API falla como sin señal (menos el mapa de permisos, que en prod sirve la caché).
    if (e.caida && !p.startsWith('/users/me/access')) return route.abort('internetdisconnected');
    if (!p.startsWith(BASE)) return route.fallback();
    e.todas.push(m + ' ' + p);
    if (m !== 'GET') e.simuladas.push(`${m} ${p}`);
    if (p === `${BASE}/mine`) return json(route, [{ id: FOLIO, folio: 'INV-SIM-MOVIL', warehouse_id: 'w-sim', warehouse_code: '03', warehouse_name: 'Sucursal de prueba', type: 'full', status: 'counting', current_pass: 1, blind_double_count: false, method: 'trece_mas_trece' }]);
    if (p === `${BASE}/${FOLIO}/count-progress`) {
      const mios = new Set(e.capturas.filter((c) => c['product_id']).map((c) => c['product_id'])).size;
      return json(route, { folio: 'INV-SIM-MOVIL', status: 'counting', current_pass: 1, total: 400, counted: 37 + mios, remaining: 363 - mios, mine: mios });
    }
    if (p === `${BASE}/${FOLIO}/session/start`) return json(route, { ok: true, current_pass: 1, status: 'counting' });
    if (p === `${BASE}/${FOLIO}/session/finish`) return json(route, { ok: true, pass: 1 });
    if (p === `${BASE}/${FOLIO}/interruption`) return json(route, { recorded: true });
    if (p === `${BASE}/${FOLIO}/rack/next`) {
      if (e.rack500 > 0) { e.rack500--; return json(route, { statusCode: 500, message: 'Internal server error' }, 500); }
      return json(route, siguiente());
    }
    if (p === `${BASE}/${FOLIO}/rack/finish`) {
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
      const x = porId(u.searchParams.get('product_id') ?? u.searchParams.get('productId')) ?? porCodigo(u.searchParams.get('barcode') ?? '');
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

function vigilar(page: Page): string[] {
  const errores: string[] = [];
  page.on('pageerror', (err) => errores.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => { if (msg.type() === 'error') errores.push(`console: ${msg.text().slice(0, 200)}`); });
  return errores;
}

/** El lector de códigos es un teclado físico: teclea de golpe y manda Enter. */
async function escanear(page: Page, codigo: string) {
  await page.keyboard.type(codigo);
  await page.keyboard.press('Enter');
}
/** Los dígitos de la cantidad, a ritmo de persona (más de 35 ms entre teclas: si no, la pantalla cree que es un lector). */
async function teclear(page: Page, texto: string) {
  await page.keyboard.type(texto, { delay: 120 });
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// El instrumento: mide la pantalla tal como está pintada
// ─────────────────────────────────────────────────────────────────────────────────────────────
interface Objetivo { nombre: string; sel: string; /** si es lo que se tiene que tocar/ver AHORA: a la vista y sin tapar, o rojo */ requerido?: boolean }
interface ResObjetivo { nombre: string; sel: string; requerido: boolean; existe: boolean; rect: number[] | null; enVista: boolean; tapadoPor: string | null; fijosEncima: string[] }
interface Medida {
  paso: string;
  vp: { w: number; h: number };
  innerW: number; innerH: number; scrollW: number; scrollY: number;
  chicos: { quien: string; w: number; h: number; y: number }[];
  recortados: { quien: string; texto: string; por: string; exceso: number }[];
  scrollInterno: { quien: string; sw: number; cw: number }[];
  textosEncimados: { a: string; b: string; area: number }[];
  controlesEncimados: { a: string; b: string; area: number }[];
  fijos: { quien: string; pos: string; rect: number[] }[];
  objetivos: ResObjetivo[];
  capaModal: string | null;
}

/** Corre DENTRO del navegador. Sin dependencias: todo lo que usa está aquí adentro. */
function medirEnPagina(arg: { objetivos: Objetivo[] }) {
  const W = window.innerWidth;
  const H = window.innerHeight;
  const ACC = 'button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab], [role=checkbox], [role=radio], [role=switch], [role=option], [role=combobox]';
  const describir = (el: Element | null): string => {
    if (!el) return '(nada)';
    const cls = Array.from(el.classList).filter((c) => /^(ic|bp|p)-/.test(c)).slice(0, 2).join('.');
    const id = el.id ? '#' + el.id : '';
    const txt = ((el.getAttribute('aria-label') || (el as HTMLElement).innerText || el.getAttribute('placeholder') || '') + '').replace(/\s+/g, ' ').trim().slice(0, 40);
    return `${el.tagName.toLowerCase()}${id}${cls ? '.' + cls : ''}${txt ? ' «' + txt + '»' : ''}`;
  };
  const modal = document.querySelector('dialog:modal');
  const raiz: Element = modal ?? document.body;
  const enCapaActiva = (el: Element) => raiz.contains(el);
  const visible = (el: Element) => {
    const r = el.getBoundingClientRect();
    if (r.width <= 2 || r.height <= 2) return false;
    const cv = (el as HTMLElement & { checkVisibility?: (o: object) => boolean }).checkVisibility;
    if (cv && !cv.call(el, { checkOpacity: true, checkVisibilityCSS: true })) return false;
    // recortado a nada por un ancestro con overflow hidden/clip (POR EJE: «hidden» en x con «auto» en y desplaza, no recorta en y)
    const v = recorteDe(el, r);
    return v.right - v.left > 2 && v.bottom - v.top > 2;
  };
  /** El rectángulo que de verdad se pinta: `r` recortado por cada ancestro que recorta, eje por eje. */
  // ⚠️ Pasado un contenedor con scroll en un eje, lo de más arriba ya no «recorta» en ese eje: lo de abajo se alcanza
  // desplazando (el layout pone `overflow-hidden` en <main> y el scroll en un hijo; sin esto, todo lo que está bajo
  // el pliegue parecería recortado o inexistente).
  function recorteDe(el: Element, r: DOMRect | { left: number; right: number; top: number; bottom: number }, propio = false) {
    let { left, right, top, bottom } = r;
    let sx = false, sy = false;
    for (let a = propio ? el : el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
      const cs = getComputedStyle(a);
      const cx = !sx && /(hidden|clip)/.test(cs.overflowX), cy = !sy && /(hidden|clip)/.test(cs.overflowY);
      if (cx || cy) {
        const ra = a.getBoundingClientRect();
        if (cx) { left = Math.max(left, ra.left); right = Math.min(right, ra.right); }
        if (cy) { top = Math.max(top, ra.top); bottom = Math.min(bottom, ra.bottom); }
      }
      if (/(auto|scroll)/.test(cs.overflowX)) sx = true;
      if (/(auto|scroll)/.test(cs.overflowY)) sy = true;
    }
    return { left, right, top, bottom };
  }
  const capaDe = (el: Element): Element | null => {
    for (let a: Element | null = el; a; a = a.parentElement) {
      if (a === modal) return a;
      const pos = getComputedStyle(a).position;
      if (pos === 'fixed' || pos === 'sticky') return a;
    }
    return null;
  };
  const inter = (a: DOMRect, b: DOMRect) => {
    const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
    const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    return w > 2 && h > 2 ? w * h : 0;
  };

  // 1) Controles
  const controles = Array.from(document.querySelectorAll(ACC)).filter((c) => enCapaActiva(c) && visible(c) && !c.closest('[aria-hidden="true"]'));
  const chicos = controles
    .map((c) => ({ c, r: c.getBoundingClientRect() }))
    .filter(({ r }) => r.width < 44 - 0.5 || r.height < 44 - 0.5)
    .map(({ c, r }) => ({ quien: describir(c), w: Math.round(r.width), h: Math.round(r.height), y: Math.round(r.top) }));
  const controlesEncimados: Medida['controlesEncimados'] = [];
  for (let i = 0; i < controles.length; i++) {
    for (let j = i + 1; j < controles.length; j++) {
      const a = controles[i], b = controles[j];
      if (a.contains(b) || b.contains(a)) continue;
      if (capaDe(a) !== capaDe(b)) continue;
      const area = inter(a.getBoundingClientRect(), b.getBoundingClientRect());
      if (area > 4) controlesEncimados.push({ a: describir(a), b: describir(b), area: Math.round(area) });
    }
  }

  // 2) Textos: recortados por su caja (o un ancestro que recorta), fuera de pantalla, encimados
  const recortados: Medida['recortados'] = [];
  const scrollInterno: Medida['scrollInterno'] = [];
  const lineas: { el: Element; r: DOMRect; capa: Element | null; t: string }[] = [];
  const tw = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT);
  const vistosRec = new Set<Element>();
  for (let n = tw.nextNode(); n; n = tw.nextNode()) {
    const t = (n.textContent || '').replace(/\s+/g, ' ').trim();
    const el = n.parentElement;
    if (!t || !el || ['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'OPTION'].includes(el.tagName) || !visible(el)) continue;
    const rango = document.createRange();
    rango.selectNodeContents(n);
    const rt = rango.getBoundingClientRect();
    if (rt.width < 1 || rt.height < 1) continue;
    // Para encimados se usa lo PINTADO (cada renglón recortado por sus ancestros), no lo que el texto ocuparía.
    for (const r of Array.from(rango.getClientRects())) {
      if (r.width < 1 || r.height < 1) continue;
      const c = recorteDe(el, r, true);
      if (c.right - c.left >= 1 && c.bottom - c.top >= 1) lineas.push({ el, r: new DOMRect(c.left, c.top, c.right - c.left, c.bottom - c.top), capa: capaDe(el), t });
    }
    if (vistosRec.has(el)) continue;
    // Recortado por su caja o un ancestro: a lo ancho, cualquier píxel (es texto que no se lee); a lo alto, más de un
    // cuarto del renglón (la caja del renglón con line-height < 1.2 se come 1–2 px del área de la letra, y eso no se ve).
    const altoRenglon = Math.min(...Array.from(rango.getClientRects()).map((x) => x.height).filter((h) => h >= 1), rt.height);
    let recortado = false;
    let sx = false, sy = false;
    for (let a: Element | null = el; a && a !== document.documentElement; a = a.parentElement) {
      const cs = getComputedStyle(a);
      const cx = !sx && /(hidden|clip)/.test(cs.overflowX), cy = !sy && /(hidden|clip)/.test(cs.overflowY);
      if (/(auto|scroll)/.test(cs.overflowX)) sx = true;
      if (/(auto|scroll)/.test(cs.overflowY)) sy = true;
      if (!cx && !cy) continue;
      const ra = a.getBoundingClientRect();
      const exX = cx ? Math.max(rt.right - ra.right, ra.left - rt.left) : 0;
      const exY = cy ? Math.max(rt.bottom - ra.bottom, ra.top - rt.top) : 0;
      if (exX > 1.5 || exY > Math.max(3, altoRenglon * 0.25)) {
        recortados.push({ quien: describir(el), texto: t.slice(0, 60), por: `${describir(a).slice(0, 50)} (${exX > 1.5 ? 'ancho' : 'alto'}${cs.textOverflow === 'ellipsis' ? ', «…»' : ''})`, exceso: Math.round(Math.max(exX, exY)) });
        vistosRec.add(el);
        recortado = true;
        break;
      }
    }
    // Fuera de la pantalla a lo ancho (lo que se pinta, ya recortado)
    if (!recortado) {
      const c = recorteDe(el, rt);
      if (c.right > W + 1.5 || c.left < -1.5) { recortados.push({ quien: describir(el), texto: t.slice(0, 60), por: 'fuera de la pantalla', exceso: Math.round(Math.max(c.right - W, -c.left)) }); vistosRec.add(el); }
    }
  }
  for (const el of Array.from(raiz.querySelectorAll('*'))) {
    const cs = getComputedStyle(el);
    if (/(auto|scroll)/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 1 && visible(el)) scrollInterno.push({ quien: describir(el), sw: el.scrollWidth, cw: el.clientWidth });
  }
  const textosEncimados: Medida['textosEncimados'] = [];
  const parVisto = new Set<string>();
  for (let i = 0; i < lineas.length; i++) {
    for (let j = i + 1; j < lineas.length; j++) {
      const a = lineas[i], b = lineas[j];
      if (a.el === b.el || a.capa !== b.capa) continue;
      // Encimado de verdad: se cruzan al menos el 40 % del renglón más bajo (el área de la letra rebasa la caja del
      // renglón cuando line-height < 1.2, y dos renglones apilados se «tocan» 3–5 px sin que nada se vea encimado).
      const sw = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
      const sh = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      if (sw < 3 || sh < 0.4 * Math.min(a.r.height, b.r.height)) continue;
      const area = sw * sh;
      const k = describir(a.el) + '|' + describir(b.el);
      if (parVisto.has(k)) continue;
      parVisto.add(k);
      textosEncimados.push({ a: `${describir(a.el)} «${a.t.slice(0, 30)}»`, b: `${describir(b.el)} «${b.t.slice(0, 30)}»`, area: Math.round(area) });
    }
  }

  // 3) Lo fijo/pegado que está en pantalla
  const fijosEls = Array.from(document.querySelectorAll('body *')).filter((el) => {
    const pos = getComputedStyle(el).position;
    if (pos !== 'fixed' && pos !== 'sticky') return false;
    if (el === modal || (modal && el.contains(modal))) return false;
    // Con una ventana modal abierta, lo de atrás queda DEBAJO de la capa superior: no tapa nada.
    if (modal && !modal.contains(el)) return false;
    const r = el.getBoundingClientRect();
    return visible(el) && r.bottom > 0 && r.top < H && r.right > 0 && r.left < W;
  });
  const fijos = fijosEls.map((el) => { const r = el.getBoundingClientRect(); return { quien: describir(el), pos: getComputedStyle(el).position, rect: [r.left, r.top, r.width, r.height].map(Math.round) }; });

  // 4) Los objetivos: ¿a la vista sin desplazarse? ¿algo encima?
  const objetivos: ResObjetivo[] = arg.objetivos.map((o) => {
    const el = Array.from(document.querySelectorAll(o.sel)).find((x) => visible(x)) ?? null;
    if (!el) return { nombre: o.nombre, sel: o.sel, requerido: !!o.requerido, existe: false, rect: null, enVista: false, tapadoPor: null, fijosEncima: [] };
    const r = el.getBoundingClientRect();
    const enVista = r.top >= -0.5 && r.bottom <= H + 0.5 && r.left >= -0.5 && r.right <= W + 0.5;
    let tapadoPor: string | null = null;
    const puntos = [[0.5, 0.5], [0.15, 0.3], [0.85, 0.3], [0.15, 0.7], [0.85, 0.7]];
    for (const [fx, fy] of puntos) {
      const x = r.left + r.width * fx, y = r.top + r.height * fy;
      if (x < 0 || y < 0 || x > W || y > H) continue;
      const hit = document.elementFromPoint(x, y);
      if (hit && hit !== el && !el.contains(hit) && !hit.contains(el)) { tapadoPor = describir(hit); break; }
    }
    const fijosEncima = fijosEls.filter((f) => !f.contains(el) && !el.contains(f) && inter(f.getBoundingClientRect(), r) > 4).map((f) => describir(f));
    return { nombre: o.nombre, sel: o.sel, requerido: !!o.requerido, existe: true, rect: [r.left, r.top, r.width, r.height].map(Math.round), enVista, tapadoPor, fijosEncima };
  });

  return {
    innerW: W, innerH: H, scrollW: document.documentElement.scrollWidth, scrollY: Math.round(window.scrollY),
    chicos, recortados, scrollInterno, textosEncimados, controlesEncimados, fijos, objetivos,
    capaModal: modal ? describir(modal) : null,
  };
}

/** Una corrida: mide, toma captura, afirma (suave) y guarda. */
class Movil {
  readonly medidas: Medida[] = [];
  private n = 0;
  private readonly dir: string;
  constructor(private readonly page: Page, readonly t: Tamano, readonly corrida: string) {
    this.dir = `${SALIDA}/${t.nombre}`;
    mkdirSync(this.dir, { recursive: true });
  }
  async paso(nombre: string, objetivos: Objetivo[] = []): Promise<Medida> {
    this.n++;
    await this.page.waitForTimeout(250); // que termine la animación de entrada (toasts, diálogos)
    const vp = this.page.viewportSize() ?? { width: 0, height: 0 };
    const crudo = await this.page.evaluate(medirEnPagina, { objetivos });
    const m: Medida = { paso: `${this.corrida}-${String(this.n).padStart(2, '0')}-${nombre}`, vp: { w: vp.width, h: vp.height }, ...crudo };
    const archivo = `${this.dir}/${m.paso}.png`;
    await this.page.screenshot({ path: archivo });
    this.medidas.push(m);
    revisar(m, archivo);
    return m;
  }
  guardar() {
    writeFileSync(`${this.dir}/${this.corrida}-medidas.json`, JSON.stringify(this.medidas, null, 2));
  }
}

/** Las comprobaciones, como datos: `revisar` las afirma y el control prueba que cada una puede salir roja. */
type Comprobacion = { regla: string; ok: boolean; mensaje: string; recibido: unknown };
function comprobar(m: Medida): Comprobacion[] {
  const c: Comprobacion[] = [
    { regla: 'sin-scroll-horizontal', ok: m.scrollW <= m.vp.w, mensaje: `scroll horizontal: el documento mide ${m.scrollW} px en un teléfono de ${m.vp.w}`, recibido: m.scrollW },
    { regla: 'vista-sin-ensanchar', ok: m.innerW === m.vp.w, mensaje: `el navegador ensanchó la vista a ${m.innerW} px (contenido más ancho que el teléfono)`, recibido: m.innerW },
    { regla: 'controles-44', ok: m.chicos.length === 0, mensaje: `${m.chicos.length} control(es) bajo 44×44 px`, recibido: m.chicos },
    { regla: 'texto-sin-recortar', ok: m.recortados.length === 0, mensaje: `${m.recortados.length} texto(s) recortado(s)`, recibido: m.recortados },
    { regla: 'sin-scroll-interno', ok: m.scrollInterno.length === 0, mensaje: `${m.scrollInterno.length} caja(s) con scroll horizontal interno`, recibido: m.scrollInterno },
    { regla: 'textos-sin-encimar', ok: m.textosEncimados.length === 0, mensaje: `${m.textosEncimados.length} par(es) de textos encimados`, recibido: m.textosEncimados },
    { regla: 'controles-sin-encimar', ok: m.controlesEncimados.length === 0, mensaje: `${m.controlesEncimados.length} par(es) de controles encimados`, recibido: m.controlesEncimados },
  ];
  for (const o of m.objetivos.filter((x) => x.requerido)) {
    c.push({ regla: 'objetivo-existe', ok: o.existe, mensaje: `«${o.nombre}» (${o.sel}) no está en pantalla`, recibido: o });
    if (!o.existe) continue;
    c.push({ regla: 'objetivo-en-vista', ok: o.enVista, mensaje: `«${o.nombre}» fuera de la primera vista: rect ${JSON.stringify(o.rect)} con alto visible ${m.innerH}`, recibido: o.rect });
    c.push({ regla: 'objetivo-sin-tapar', ok: o.tapadoPor === null, mensaje: `«${o.nombre}» tapado por ${o.tapadoPor}`, recibido: o.tapadoPor });
    c.push({ regla: 'objetivo-sin-fijo-encima', ok: o.fijosEncima.length === 0, mensaje: `«${o.nombre}» con un elemento fijo/pegado encima: ${o.fijosEncima.join(', ')}`, recibido: o.fijosEncima });
  }
  return c;
}

/** Las aserciones. Suaves: el recorrido sigue y el reporte junta TODOS los rojos. */
function revisar(m: Medida, captura: string) {
  const donde = `[${m.paso} @ ${m.vp.w}x${m.vp.h}] (${captura})`;
  for (const x of comprobar(m)) expect.soft(x.ok, `${donde} ${x.regla}: ${x.mensaje}\n${JSON.stringify(x.recibido, null, 1).slice(0, 1500)}`).toBe(true);
}

/** Teclado en pantalla: encoge la vista (resizes-content) y, como Android, trae el campo enfocado a la vista. */
async function abrirTeclado(page: Page, t: Tamano, campo: Locator) {
  // Como en el teléfono: se TOCA el campo con la pantalla completa, y DESPUÉS sube el teclado y encoge la vista;
  // Android trae el campo enfocado a la vista (lo mínimo: `nearest`).
  if (!(await campo.evaluate((el) => el === document.activeElement))) await campo.tap();
  await expect(campo).toBeFocused();
  await page.setViewportSize(t.conTeclado);
  await campo.evaluate((el) => el.scrollIntoView({ block: 'nearest' }));
  await expect(campo).toBeFocused();
}
async function cerrarTeclado(page: Page, t: Tamano) {
  await page.setViewportSize(t.vp);
}

/**
 * Un toque con el teclado abierto. Si no se puede (el control no tiene lugar o algo lo tapa), es un DEFECTO que se
 * anota en rojo, y la persona haría lo único que le queda: cerrar el teclado y tocar de nuevo. Así el recorrido sigue.
 */
async function tocarConTeclado(page: Page, t: Tamano, objetivo: Locator, nombre: string) {
  try {
    await objetivo.tap({ timeout: 4_000 });
  } catch {
    expect.soft(false, `[${t.nombre} @ ${t.conTeclado.width}x${t.conTeclado.height}] no se pudo TOCAR «${nombre}» con el teclado abierto (Playwright: no visible/estable o algo encima); hubo que cerrar el teclado`).toBe(true);
    await cerrarTeclado(page, t);
    await objetivo.tap();
  }
}

/** ¿El siguiente disparo del lector cae en el campo del código? (el lector es un teclado: teclea donde esté el foco) */
async function focoEnElLector(page: Page, t: Tamano, despuesDe: string) {
  const foco = await page.waitForFunction(() => document.activeElement?.id === 'ic-code', undefined, { timeout: 2_000 }).then(() => 'ic-code').catch(() => page.evaluate(() => {
    const a = document.activeElement;
    return a ? `${a.tagName.toLowerCase()}${a.id ? '#' + a.id : ''}.${Array.from(a.classList).slice(0, 2).join('.')}` : '(nada)';
  }));
  expect.soft(foco, `[${t.nombre}] después de ${despuesDe} el foco quedó en ${foco}: el siguiente escaneo del lector NO entra al campo del código`).toBe('ic-code');
  return foco;
}

function resumen(info: TestInfo, mv: Movil, extra: string[] = []) {
  const lineas = mv.medidas.map((m) => {
    const req = m.objetivos.filter((o) => o.requerido && (!o.existe || !o.enVista || o.tapadoPor || o.fijosEncima.length));
    return `${m.paso}: scrollW ${m.scrollW}/${m.vp.w} · chicos ${m.chicos.length} · recortados ${m.recortados.length} · encimados ${m.textosEncimados.length}+${m.controlesEncimados.length} · objetivo mal ${req.length}`;
  });
  console.log(`[movil ${mv.t.nombre} ${mv.corrida}]\n  ` + [...lineas, ...extra].join('\n  '));
  void info;
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Las pruebas, por tamaño
// ─────────────────────────────────────────────────────────────────────────────────────────────
for (const t of TAMANOS) {
  test.describe(`contador en celular ${t.nombre}`, () => {
    test.use({ viewport: t.vp, hasTouch: true, isMobile: true });

    test('flujo completo con toques: anaquel, nivel, escanear, unidad, cantidad con teclado, anotar, deshacer, buscar, niveles vacíos, siguiente, anaquel vacío, salir', async ({ page }, info) => {
      test.setTimeout(180_000);
      const errores = vigilar(page);
      const { b, e } = await montar(page);
      const mv = new Movil(page, t, 'flujo');

      await page.goto('/almacen/inventory/count');
      const iniciar = page.locator('button.ic-start-btn');
      await expect(iniciar).toBeVisible({ timeout: 30_000 });
      await mv.paso('entrar', [{ nombre: 'Iniciar conteo', sel: 'button.ic-start-btn', requerido: true }]);
      await iniciar.tap();

      // Pedir anaquel → la ventana «Tu anaquel ahora es TC06»
      await expect(page.locator('#ic-cambio-etiqueta')).toBeVisible();
      await mv.paso('ventana-anaquel-TC06', [{ nombre: 'Ya estoy ahí', sel: 'button.ic-cambio-ok', requerido: true }, { nombre: 'campo etiqueta', sel: '#ic-cambio-etiqueta', requerido: true }]);
      await page.locator('button.ic-cambio-ok').tap();
      await expect(page.locator('#ic-cambio-etiqueta')).toBeHidden();
      await focoEnElLector(page, t, 'tocar «Ya estoy ahí»');
      await expect.poll(() => e.todas.some((x) => x.includes('/catalog/telefono'))).toBe(true);
      await mv.paso('nivel1-esperando-escaneo', [
        { nombre: 'anaquel TC06', sel: '.ic-anaquel', requerido: true },
        { nombre: 'tira de niveles', sel: '.ic-niveles', requerido: true },
        { nombre: 'Buscar', sel: 'button.ic-buscar-btn', requerido: true },
        { nombre: 'Terminé el anaquel', sel: 'button.ic-rack-listo' },
      ]);

      // Elegir el nivel 2 con un toque
      const nivel2 = page.locator('button.ic-nivel').nth(1);
      await nivel2.tap();
      await expect(nivel2).toHaveAttribute('aria-pressed', 'true');
      await focoEnElLector(page, t, 'tocar el nivel 2 en la tira');
      await mv.paso('nivel2-elegido', [{ nombre: 'nivel 2', sel: 'button.ic-nivel--actual', requerido: true }]);

      // Escanear (lector) en piezas; elegir CAJAS con un toque
      await page.locator('#ic-code').focus();
      await escanear(page, '7500000000202');
      await expect(page.locator('.ic-prod-name')).toContainText('Chocolate relleno');
      const caja = page.locator('button.cc-unidad').filter({ hasText: /Caja/ }).first();
      await mv.paso('producto-reconocido', [
        { nombre: 'nombre del producto', sel: '.ic-prod-name', requerido: true },
        { nombre: 'unidad Caja', sel: 'button.cc-unidad', requerido: true },
        { nombre: 'cantidad', sel: '#ic-qty', requerido: true },
        { nombre: 'Anotar', sel: 'button.ic-submit', requerido: true },
      ]);
      await caja.tap();
      await expect(caja).toHaveAttribute('aria-pressed', 'true');

      // Cantidad con el teclado abierto
      await abrirTeclado(page, t, page.locator('#ic-qty'));
      await teclear(page, '3');
      await mv.paso('cantidad-TECLADO-ABIERTO', [
        { nombre: 'cantidad (enfocada)', sel: '#ic-qty', requerido: true },
        { nombre: 'Anotar', sel: 'button.ic-submit', requerido: true },
        { nombre: 'anaquel', sel: '.ic-anaquel', requerido: true },
        { nombre: 'nombre del producto', sel: '.ic-prod-name', requerido: true },
        { nombre: 'unidad elegida', sel: 'button.cc-unidad--sel', requerido: true },
      ]);
      await tocarConTeclado(page, t, page.locator('button.ic-submit'), 'Anotar');
      await expect(page.locator('.ic-anotado')).toBeVisible();
      await focoEnElLector(page, t, 'tocar «Anotar»');
      await mv.paso('anotado-TECLADO-ABIERTO', [{ nombre: 'tarjeta Anotado', sel: '.ic-anotado', requerido: true }]);
      await cerrarTeclado(page, t);
      await mv.paso('anotado', [{ nombre: 'Deshacer esta captura', sel: 'button.ic-anotado-deshacer', requerido: true }]);

      // Deshacer con un toque
      await page.locator('button.ic-anotado-deshacer').tap();
      await expect(page.locator('.p-toast-message').filter({ hasText: /Deshecho/ })).toBeVisible();
      await focoEnElLector(page, t, 'tocar «Deshacer esta captura»');
      // La prueba de fuego: lo que hace el lector justo después (sin tocar nada). ¿Se reconoce el producto?
      await escanear(page, '7500000000101');
      const tomado = await page.locator('.ic-prod-name').filter({ hasText: 'Paleta' }).isVisible({ timeout: 2_000 }).catch(() => false)
        || await expect(page.locator('.ic-prod-name').filter({ hasText: 'Paleta' })).toBeVisible({ timeout: 2_000 }).then(() => true).catch(() => false);
      expect.soft(tomado, `[${t.nombre}] un escaneo con el lector justo después de «Deshacer» se PERDIÓ (no se reconoció el producto)`).toBe(true);
      if (tomado) { await page.locator('button.ic-codigo-cambiar').tap(); await expect(page.locator('dialog.bp-hoja')).toBeVisible(); await page.locator('dialog.bp-hoja').press('Escape'); }
      await mv.paso('deshecho-con-toast', [
        { nombre: 'Buscar', sel: 'button.ic-buscar-btn', requerido: true },
        { nombre: 'anaquel', sel: '.ic-anaquel', requerido: true },
      ]);

      // Teclear a mano: «Buscar» por nombre (con el teclado abierto)
      await page.locator('button.ic-buscar-btn').tap();
      const hoja = page.locator('dialog.bp-hoja');
      await expect(hoja).toBeVisible();
      await abrirTeclado(page, t, hoja.locator('input.bp-input'));
      await teclear(page, 'mazap');
      const renglon = hoja.locator('.bp-renglon', { hasText: 'Mazapán' }).first();
      await expect(renglon).toBeVisible();
      await mv.paso('buscar-TECLADO-ABIERTO', [
        { nombre: 'campo de búsqueda (enfocado)', sel: 'dialog.bp-hoja input.bp-input', requerido: true },
        { nombre: 'resultado Mazapán', sel: 'dialog.bp-hoja .bp-renglon', requerido: true },
      ]);
      await tocarConTeclado(page, t, renglon, 'el resultado Mazapán de la búsqueda');
      await expect(page.locator('.ic-prod-name')).toHaveText('Mazapán de cacahuate 30P');
      await abrirTeclado(page, t, page.locator('#ic-qty'));
      await teclear(page, '12');
      await mv.paso('cantidad-por-nombre-TECLADO-ABIERTO', [
        { nombre: 'cantidad (enfocada)', sel: '#ic-qty', requerido: true },
        { nombre: 'Anotar', sel: 'button.ic-submit', requerido: true },
        { nombre: 'nombre del producto', sel: '.ic-prod-name', requerido: true },
      ]);
      await tocarConTeclado(page, t, page.locator('button.ic-submit'), 'Anotar');
      await expect(page.locator('.ic-anotado')).toBeVisible();
      await cerrarTeclado(page, t);

      // Cerrar el anaquel con niveles sin contar: cada «Vacío» con un toque
      await page.locator('button.ic-rack-listo').tap();
      const dlg = page.locator('dialog.ic-niveles-dlg');
      await expect(dlg).toBeVisible();
      await mv.paso('ventana-niveles-sin-contar', [
        { nombre: 'primer «Vacío»', sel: 'dialog.ic-niveles-dlg .ic-niveles-botones button', requerido: true },
        { nombre: 'Volver', sel: 'dialog.ic-niveles-dlg button.ic-niveles-volver' },
      ]);
      const filas = dlg.locator('li.ic-niveles-fila');
      const nFilas = await filas.count();
      // Uno por uno: con el primero marcado aparece el botón que nombra los niveles; marcar el ÚLTIMO cierra solo.
      await filas.nth(0).getByRole('button', { name: 'Vacío' }).tap();
      const confirmar = dlg.locator('button.ic-niveles-confirmar');
      if (await confirmar.isVisible()) await mv.paso('un-nivel-marcado-vacio', [{ nombre: 'confirmar vacíos', sel: 'dialog.ic-niveles-dlg button.ic-niveles-confirmar', requerido: true }]);
      for (let i = 1; i < nFilas; i++) await filas.nth(i).getByRole('button', { name: 'Vacío' }).tap();
      if (await confirmar.isVisible()) await confirmar.tap();

      // El siguiente anaquel llega solo
      await expect(page.locator('#ic-cambio-etiqueta')).toBeVisible();
      await mv.paso('ventana-anaquel-TC07', [{ nombre: 'Ya estoy ahí', sel: 'button.ic-cambio-ok', requerido: true }]);
      await page.locator('button.ic-cambio-ok').tap();
      await expect(page.locator('#ic-cambio-etiqueta')).toBeHidden();

      // Anaquel entero vacío
      const vacio = page.locator('button.ic-vacio-btn');
      await expect(vacio).toBeVisible();
      await mv.paso('TC07-esperando', [{ nombre: 'El anaquel está vacío', sel: 'button.ic-vacio-btn' }, { nombre: 'anaquel', sel: '.ic-anaquel', requerido: true }]);
      await vacio.tap();
      await expect(page.locator('button.ic-vacio-si')).toBeVisible();
      await mv.paso('anaquel-vacio-confirmar', [{ nombre: 'Sí, está vacío', sel: 'button.ic-vacio-si', requerido: true }]);
      await page.locator('button.ic-vacio-si').tap();
      await expect(page.locator('#ic-cambio-etiqueta')).toBeVisible();
      await page.locator('button.ic-cambio-ok').tap();
      await expect(page.locator('#ic-cambio-etiqueta')).toBeHidden();
      await focoEnElLector(page, t, 'cerrar TC07 vacío y tocar «Ya estoy ahí» en TC08');

      // Salir del conteo
      const salir = page.locator('button.ic-salir-btn');
      await mv.paso('TC08-antes-de-salir', [{ nombre: 'Salir del conteo', sel: 'button.ic-salir-btn' }]);
      await salir.tap();
      const si = page.getByRole('button', { name: 'Sí, salir' });
      await expect(si).toBeVisible();
      await mv.paso('confirmar-salir');
      await si.tap();
      await expect(page.getByText(/terminado$/)).toBeVisible();
      await mv.paso('conteo-terminado');

      mv.guardar();
      resumen(info, mv, [`capturas: ${e.capturas.length} · escrituras simuladas: ${e.simuladas.length}`, `errores: ${errores.join(' | ') || '(ninguno)'}`]);
      expect(e.capturas.filter((c) => !c['undo_of']).map((c) => [c['product_id'], c['quantity'], c['unit']])).toEqual([
        ['p-chocolate', 3, 'CJA'],
        ['p-mazapan', 12, 'PZA'],
      ]);
      await expect(page.getByText('Algo falló en esta pantalla')).toHaveCount(0);
      exigirQueNadaEscribio(b);
    });

    test('estados de error con toques: 500 al pedir anaquel, código desconocido, red caída', async ({ page, context }, info) => {
      test.setTimeout(150_000);
      const errores = vigilar(page);
      const { b, e } = await montar(page, { rack500: 1 });
      const mv = new Movil(page, t, 'errores');

      await page.goto('/almacen/inventory/count');
      await page.locator('button.ic-start-btn').tap();
      // 500 al pedir el anaquel: se tiene que poder reintentar con un toque
      const reintentar = page.locator('button.ic-rack-reintentar');
      await expect(reintentar).toBeVisible({ timeout: 40_000 });
      await mv.paso('pedir-anaquel-500', [{ nombre: 'Reintentar', sel: 'button.ic-rack-reintentar', requerido: true }]);
      await reintentar.tap();
      await expect(page.locator('#ic-cambio-etiqueta')).toBeVisible();
      await page.locator('button.ic-cambio-ok').tap();
      await expect(page.locator('#ic-cambio-etiqueta')).toBeHidden();
      await focoEnElLector(page, t, 'Reintentar y «Ya estoy ahí»');
      await expect.poll(() => e.todas.some((x) => x.includes('/catalog/telefono'))).toBe(true);

      // Código desconocido: la hoja se abre sola
      await page.locator('#ic-code').focus();
      await escanear(page, DESCONOCIDO);
      const hoja = page.locator('dialog.bp-hoja');
      await expect(hoja).toBeVisible();
      await mv.paso('codigo-desconocido-hoja', [{ nombre: 'anotar sin nombre', sel: 'dialog.bp-hoja button.bp-sin-nombre', requerido: true }]);
      await hoja.locator('button.bp-sin-nombre').tap();
      await expect(page.locator('.ic-sin-nombre-unidad')).toBeVisible();
      await abrirTeclado(page, t, page.locator('#ic-qty'));
      await teclear(page, '6');
      await mv.paso('sin-nombre-TECLADO-ABIERTO', [
        { nombre: 'cantidad (enfocada)', sel: '#ic-qty', requerido: true },
        { nombre: 'Anotar', sel: 'button.ic-submit', requerido: true },
        { nombre: 'aviso «Sin nombre: cuenta en piezas»', sel: '.ic-sin-nombre-unidad', requerido: true },
      ]);
      await tocarConTeclado(page, t, page.locator('button.ic-submit'), 'Anotar (sin nombre)');
      await cerrarTeclado(page, t);
      await expect(page.locator('.ic-anotado')).toBeVisible();

      // Red caída
      e.caida = true;
      await context.setOffline(true);
      await page.evaluate(() => window.dispatchEvent(new Event('offline')));
      await page.locator('#ic-code').focus();
      await escanear(page, '7500000000101');
      await expect(page.locator('.ic-prod-name')).toHaveText('Paleta de caramelo surtida 40P');
      await abrirTeclado(page, t, page.locator('#ic-qty'));
      await teclear(page, '9');
      await mv.paso('sin-red-TECLADO-ABIERTO', [
        { nombre: 'cantidad (enfocada)', sel: '#ic-qty', requerido: true },
        { nombre: 'Anotar', sel: 'button.ic-submit', requerido: true },
        { nombre: 'aviso sin señal', sel: '.ic-nube', requerido: true },
      ]);
      await tocarConTeclado(page, t, page.locator('button.ic-submit'), 'Anotar (sin red)');
      await cerrarTeclado(page, t);
      await expect(page.locator('.ic-anotado')).toBeVisible();
      await mv.paso('sin-red-anotado', [{ nombre: 'aviso sin señal', sel: '.ic-nube', requerido: true }, { nombre: 'Terminé', sel: 'button.ic-rack-listo', requerido: true }]);
      await page.locator('button.ic-rack-listo').tap();
      await expect(page.locator('.ic-aviso-cierre')).toBeVisible();
      await mv.paso('sin-red-termine', [{ nombre: 'aviso al cerrar', sel: '.ic-aviso-cierre', requerido: true }]);
      e.caida = false;
      await context.setOffline(false);
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
      await expect(page.locator('.ic-nube')).toHaveCount(0, { timeout: 30_000 });
      await mv.paso('volvio-la-red');

      mv.guardar();
      resumen(info, mv, [`errores: ${errores.join(' | ') || '(ninguno)'}`]);
      await expect(page.getByText('Algo falló en esta pantalla')).toHaveCount(0);
      exigirQueNadaEscribio(b);
    });
  });
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// ⛔ Control: cada detector VE su defecto (y una página sana sale limpia). Sin red: `setContent`.
// ─────────────────────────────────────────────────────────────────────────────────────────────
test.describe('aserciones', () => {
  test.use({ viewport: { width: 360, height: 400 }, hasTouch: true, isMobile: true });
  const medida = (crudo: Omit<Medida, 'paso' | 'vp'>): Medida => ({ paso: 'control', vp: { w: 360, h: 400 }, ...crudo });
  const rojas = (m: Medida) => comprobar(m).filter((x) => !x.ok).map((x) => x.regla);

  test('cada comprobación ve su defecto, y una página sana sale limpia', async ({ page }) => {
    // Sana: ninguna comprobación roja.
    await page.setContent(`<!doctype html><meta name=viewport content="width=device-width,initial-scale=1"><body style="margin:0;font:16px sans-serif">
      <p style="margin:8px">Texto corto</p><button id="ok" style="width:120px;height:48px;margin:8px">Anotar</button></body>`);
    const sana = medida(await page.evaluate(medirEnPagina, { objetivos: [{ nombre: 'Anotar', sel: '#ok', requerido: true }] }));
    expect(rojas(sana)).toEqual([]);

    // Ancha: 600 px en un teléfono de 360.
    await page.setContent(`<!doctype html><meta name=viewport content="width=device-width,initial-scale=1"><body style="margin:0"><div style="width:600px;height:10px"></div></body>`);
    const ancha = medida(await page.evaluate(medirEnPagina, { objetivos: [] }));
    expect(rojas(ancha)).toEqual(expect.arrayContaining(['sin-scroll-horizontal', 'vista-sin-ensanchar']));

    // Rota: un defecto por comprobación.
    await page.setContent(`<!doctype html><meta name=viewport content="width=device-width,initial-scale=1"><body style="margin:0;font:16px sans-serif">
      <button id="chico" style="width:20px;height:20px;padding:0">x</button>
      <div style="width:100px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">Chocolate relleno de avellana con cacahuate</div>
      <div style="position:relative;height:30px"><span style="position:absolute;left:0">Uno uno</span><span style="position:absolute;left:10px">Dos dos</span></div>
      <div style="position:relative;height:50px"><button style="position:absolute;left:0;width:60px;height:48px">A</button><button style="position:absolute;left:30px;width:60px;height:48px">B</button></div>
      <div style="width:200px;overflow-x:auto"><div style="width:500px">tabla ancha</div></div>
      <div style="height:150px"></div>
      <button id="tapado" style="width:200px;height:48px">Anotar</button>
      <div style="position:fixed;left:0;right:0;bottom:0;height:120px;background:#000;color:#fff">barra fija</div>
      <div style="height:400px"></div><button id="abajo" style="width:200px;height:48px">Cerrar</button></body>`);
    const rota = medida(await page.evaluate(medirEnPagina, { objetivos: [{ nombre: 'Anotar', sel: '#tapado', requerido: true }, { nombre: 'Cerrar', sel: '#abajo', requerido: true }, { nombre: 'No existe', sel: '#nada', requerido: true }] }));
    console.log('[control] rojas con la página rota: ' + rojas(rota).join(', '));
    expect(rota.chicos.map((c) => c.quien).join()).toContain('button#chico');
    expect(rota.recortados.map((r) => r.texto).join()).toContain('Chocolate relleno');
    expect(rota.objetivos[0].tapadoPor).toContain('barra fija');
    expect(rota.objetivos[1].enVista).toBe(false);
    expect([...new Set(rojas(rota))].sort()).toEqual([
      'controles-44', 'controles-sin-encimar', 'objetivo-en-vista', 'objetivo-existe', 'objetivo-sin-fijo-encima',
      'objetivo-sin-tapar', 'sin-scroll-interno', 'texto-sin-recortar', 'textos-sin-encimar',
    ]);
  });
});
