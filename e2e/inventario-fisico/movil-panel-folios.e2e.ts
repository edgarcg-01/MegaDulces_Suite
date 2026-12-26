import { test, expect, type Page, type Locator, type Route } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'fs';
import { prepararSesion, exigirQueNadaEscribio, tokenDe, type Bitacora } from './apoyo/servidor-falso';
import { MARKETING, type Persona } from './apoyo/personas';
import * as F from './apoyo/folios';

/**
 * `[EA]` **Teléfono y tableta**: la LISTA DE FOLIOS, ABRIR FOLIO (13+13), QUIÉN CUENTA (asignaciones y reserva de
 * bodega) y el PANEL 13+13 del capitán/supervisor, en seis tamaños de pantalla, con toque (`hasTouch` + `isMobile`).
 *
 * La pregunta: el capitán camina el piso con el teléfono. ¿Cabe todo, se toca todo, se lee todo, y lo primero que ve
 * del panel es lo que falta y qué hacer?
 *
 * Por tamaño se MIDE (sobre lo pintado, no sobre la plantilla) y se afirma con `expect.soft` —para ver TODOS los rojos
 * de una pantalla y no sólo el primero—:
 *  - la página no se desplaza a lo ancho (`scrollWidth <= ancho`); si una tabla se desplaza por dentro, su columna
 *    clave (el folio) queda a la vista;
 *  - cada control mide al menos 44 × 44 px;
 *  - ningún texto recortado (puntos suspensivos u `overflow` que corta), encimado sobre otro, ni fuera de la pantalla;
 *  - los diálogos caben, se cierran, y su confirmación se ve;
 *  - el veredicto del acta (cuánto falta) y el botón de qué hacer están en la primera pantalla, ARRIBA de la barra fija
 *    de abajo;
 *  - los menús de PrimeNG (p-select / p-multiselect) se abren y se eligen con el dedo, y su lista cabe.
 *
 * ⚠️ Lo que esto NO prueba (declarado):
 *  - Corre sobre el bundle PÚBLICO de producción (`playwright.config.ts`): se mide **lo desplegado**. El árbol local
 *    trae un botón «Soltar» por anaquel en el panel que **no está en prod** y por eso aquí no aparece ni se mide.
 *  - El teclado en pantalla del teléfono NO se simula: un campo que en el teléfono real queda tapado por el teclado
 *    aquí se ve entero.
 *  - Las escrituras («Soltar» la tarea) las bloquea el servidor falso con un 403: se ve el camino de FALLA (el aviso),
 *    no el de éxito. Ninguna otra escritura se permite.
 *  - Chromium emulando un teléfono no es un teléfono: ni Safari de iPhone, ni la barra del navegador que se esconde.
 *  - Las formas de las respuestas salen de los TIPOS del front en el commit desplegado; nombres y cifras son inventados.
 *
 * Capturas y medidas: `MOVIL_CAPTURAS` o, por omisión, `.resultados/movil-panel-folios` (fuera de git).
 *
 * Correr (medido el 2026-12-07: 50 pruebas, ~2 min con 6 workers):
 *   npx playwright test -c e2e/inventario-fisico/playwright.config.ts movil-panel-folios --workers=6 --trace off --output <carpeta-propia>
 * ⚠️ `--output` propio: con otra corrida de la suite en paralelo, `.resultados/` compartido se limpia a media prueba y
 *    las trazas mueren con ENOENT (pasó dos veces). Prueba negativa del instrumento: `MOVIL_ROMPER=1` → CONTROL-2 rojo.
 */

const CAPTURAS = (process.env.MOVIL_CAPTURAS ||
  `${__dirname}/.resultados/movil-panel-folios`).replace(/\\/g, '/');

/** ⛔ Para la prueba negativa: `MOVIL_ROMPER=1` sube el mínimo de toque a 400 px, y lo que pasaba en verde TIENE que caer. */
const MIN_TOQUE = process.env.MOVIL_ROMPER ? 400 : 44;

interface Tamano { nombre: string; width: number; height: number }
const TAMANOS: Tamano[] = [
  { nombre: 'tel-360x740', width: 360, height: 740 },
  { nombre: 'tel-390x844', width: 390, height: 844 },
  { nombre: 'tel-412x915', width: 412, height: 915 },
  { nombre: 'tel-horizontal-844x390', width: 844, height: 390 },
  { nombre: 'tableta-768x1024', width: 768, height: 1024 },
  { nombre: 'tableta-1024x768', width: 1024, height: 768 },
];

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
// El instrumento
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════

export interface Medida {
  vw: number;
  vh: number;
  innerWidth: number;
  scrollWidth: number;
  /** Controles visibles con algún lado < MIN_TOQUE. */
  chicos: string[];
  /** Textos cortados por su caja (puntos suspensivos o `overflow` que esconde). */
  recortados: string[];
  /** Pares de textos que se pintan uno encima del otro. */
  encimados: string[];
  /** Textos que se salen de la pantalla a lo ancho (y no están en un contenedor que se desplace). */
  fuera: string[];
  /** Contenedores que se desplazan a lo ancho por dentro. */
  scrollInterno: string[];
  /** Textos de menos de 12 px (se reporta; no se afirma). */
  diminutos: string[];
}

/**
 * Mide lo pintado dentro de `raiz` (o del documento). `soloVista` = sólo lo que cruza la pantalla ahora.
 * Corre entero en el navegador; no toca nada.
 */
async function medir(page: Page, raiz: string | null, minToque: number, soloVista = false): Promise<Medida> {
  // ⚠️ Con `isMobile`, Chrome puede ensanchar el viewport de diseño para que quepa lo que se desborda: el ancho que
  // manda es el MENOR entre el del documento y el del tamaño configurado.
  const anchoConf = page.viewportSize()?.width ?? 99999;
  return page.evaluate(({ raiz, minToque, soloVista, anchoConf }) => {
    const W = Math.min(document.documentElement.clientWidth, anchoConf);
    const H = window.innerHeight;
    const roots = raiz ? Array.from(document.querySelectorAll(raiz)) : [document.body];
    const dentro = (el: Element) => roots.some((r) => r === el || r.contains(el));
    const nombre = (el: Element) => {
      const t = ((el.getAttribute('aria-label') || (el as HTMLElement).innerText || el.getAttribute('placeholder') || '') as string)
        .replace(/\s+/g, ' ').trim().slice(0, 50);
      const cls = (el.getAttribute('class') || '').split(/\s+/).filter(Boolean).slice(0, 2).join('.');
      return `${el.tagName.toLowerCase()}${cls ? '.' + cls : ''}«${t}»`;
    };
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect();
      if (r.width <= 2 || r.height <= 2) return false;
      if (soloVista && (r.bottom <= 0 || r.top >= H || r.right <= 0 || r.left >= W)) return false;
      for (let a: Element | null = el; a; a = a.parentElement) {
        const cs = getComputedStyle(a);
        if (cs.display === 'none' || Number(cs.opacity) < 0.05) return false;
        if (a.classList.contains('p-hidden-accessible') || a.classList.contains('sr-only')) return false;
      }
      return getComputedStyle(el).visibility !== 'hidden';
    };
    const fijo = (el: Element) => {
      for (let a: Element | null = el; a; a = a.parentElement) {
        const p = getComputedStyle(a).position;
        if (p === 'fixed' || p === 'sticky') return true;
      }
      return false;
    };
    const desplazable = (el: Element): Element | null => {
      for (let a: Element | null = el.parentElement; a && a !== document.body; a = a.parentElement) {
        const ox = getComputedStyle(a).overflowX;
        if ((ox === 'auto' || ox === 'scroll') && a.scrollWidth > a.clientWidth + 1) return a;
      }
      return null;
    };

    // ── Controles chicos
    const SEL = 'button, a[href], input:not([type=hidden]), select, textarea, summary, [role=button]:not(tr), [role=tab], [role=link], [role=checkbox], [role=switch], [role=option], .p-select, .p-multiselect, .p-toggleswitch';
    const ctrls = Array.from(document.querySelectorAll(SEL)).filter((c) => dentro(c) && visible(c))
      // El combobox interno de un p-select/p-multiselect y el input de un p-toggleswitch se miden por su contenedor.
      .filter((c) => !c.parentElement?.closest('.p-select, .p-multiselect, .p-toggleswitch, .p-checkbox') || c.matches('.p-select-option, .p-multiselect-option, [role=option], .p-multiselect-filter, .p-select-filter'))
      .filter((c) => !(c.matches('input') && c.closest('.p-checkbox, .p-toggleswitch')))
      // `[ICR.FL]` El título de una sección siempre abierta no recibe toques: es un encabezado, no un control.
      .filter((c) => !(c.matches('summary') && getComputedStyle(c).pointerEvents === 'none'));
    const chicos = ctrls
      .filter((c) => { const r = c.getBoundingClientRect(); return Math.min(r.width, r.height) < minToque; })
      .map((c) => { const r = c.getBoundingClientRect(); return `${nombre(c)} ${Math.round(r.width)}×${Math.round(r.height)}`; });

    // ── Textos
    type T = { el: Element; rects: DOMRect[]; texto: string; fijo: boolean };
    const textos: T[] = [];
    const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = tw.nextNode(); n; n = tw.nextNode()) {
      const s = (n.textContent || '').replace(/\s+/g, ' ').trim();
      const el = n.parentElement;
      if (!s || !el || !dentro(el) || !visible(el)) continue;
      if (['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(el.tagName)) continue;
      const rg = document.createRange();
      rg.selectNodeContents(n);
      const rects = Array.from(rg.getClientRects()).filter((r) => r.width > 1 && r.height > 1);
      if (!rects.length) continue;
      textos.push({ el, rects, texto: s.slice(0, 40), fijo: fijo(el) });
    }

    const recortados: string[] = [];
    const vistos = new Set<Element>();
    for (const t of textos) {
      for (let a: Element | null = t.el; a && a !== document.body; a = a.parentElement) {
        if (vistos.has(a)) break;
        const cs = getComputedStyle(a);
        const ox = cs.overflowX; const oy = cs.overflowY;
        const corta = (cs.textOverflow === 'ellipsis' || ox === 'hidden' || ox === 'clip') && a.scrollWidth > a.clientWidth + 1;
        const cortaV = (oy === 'hidden' || oy === 'clip') && a.scrollHeight > a.clientHeight + 2 && a.clientHeight > 0;
        if (corta || cortaV) {
          // Sólo cuenta si ESTE texto cae fuera de la caja que corta.
          const ra = a.getBoundingClientRect();
          const sale = t.rects.some((r) => r.right > ra.right + 1 || r.left < ra.left - 1 || r.bottom > ra.bottom + 1);
          if (sale || cs.textOverflow === 'ellipsis') { vistos.add(a); recortados.push(`«${t.texto}» en ${nombre(a)} (${a.scrollWidth}/${a.clientWidth} × ${a.scrollHeight}/${a.clientHeight})`); }
          break;
        }
      }
    }

    const encimados: string[] = [];
    const planos = textos.filter((t) => !t.fijo);
    for (let i = 0; i < planos.length; i++) {
      for (let j = i + 1; j < planos.length; j++) {
        const a = planos[i]; const b = planos[j];
        if (a.el === b.el || a.el.contains(b.el) || b.el.contains(a.el)) continue;
        const choca = a.rects.some((ra) => b.rects.some((rb) => {
          const w = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
          const h = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
          return w > 3 && h > 3;
        }));
        if (choca) encimados.push(`«${a.texto}» × «${b.texto}»`);
      }
    }

    const fuera: string[] = [];
    const scroll = new Set<Element>();
    for (const t of textos) {
      const d = desplazable(t.el);
      if (d) { scroll.add(d); continue; }
      if (t.rects.some((r) => r.right > W + 1 || r.left < -1)) fuera.push(`«${t.texto}» (x ${Math.round(t.rects[0].left)}–${Math.round(Math.max(...t.rects.map((r) => r.right)))}, pantalla ${W})`);
    }
    const scrollInterno = Array.from(scroll).map((s) => `${nombre(s).slice(0, 60)} ${s.scrollWidth}/${s.clientWidth}`);
    const diminutos = [...new Set(textos.filter((t) => parseFloat(getComputedStyle(t.el).fontSize) < 12).map((t) => `«${t.texto}» ${getComputedStyle(t.el).fontSize}`))];

    return {
      vw: W, vh: H, innerWidth: window.innerWidth,
      scrollWidth: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
      chicos, recortados, encimados, fuera, scrollInterno, diminutos,
    };
  }, { raiz, minToque, soloVista, anchoConf });
}

/** Guarda la medida y una captura (primera pantalla y, si se pide, la página entera). */
async function anotar(page: Page, tam: Tamano, paso: string, m: Medida | null, entera = false): Promise<string> {
  const dir = `${CAPTURAS}/${tam.nombre}`;
  mkdirSync(dir, { recursive: true });
  const png = `${dir}/${paso}.png`;
  await page.screenshot({ path: png, fullPage: false });
  if (entera) {
    // La suite no desplaza `window` sino un contenedor: `fullPage` sólo daría la primera pantalla. Se baja ese
    // contenedor de pantalla en pantalla y se toma una captura de cada tramo; al final se vuelve arriba.
    const tramos = await page.evaluate(() => {
      const c = Array.from(document.querySelectorAll('*')).find((e) => { const o = getComputedStyle(e).overflowY; return (o === 'auto' || o === 'scroll') && e.scrollHeight > e.clientHeight + 40 && e.clientHeight > window.innerHeight * 0.4; });
      if (!c) return 0;
      (window as unknown as { __cont: Element }).__cont = c;
      return Math.min(8, Math.ceil(c.scrollHeight / Math.max(1, c.clientHeight - 120)));
    });
    for (let i = 1; i < tramos; i++) {
      await page.evaluate((i) => { const c = (window as unknown as { __cont: Element }).__cont; c.scrollTop = i * (c.clientHeight - 120); }, i);
      await page.waitForTimeout(150);
      await page.screenshot({ path: `${dir}/${paso}-tramo${i + 1}.png` });
    }
    if (tramos) await page.evaluate(() => { (window as unknown as { __cont: Element }).__cont.scrollTop = 0; });
  }
  if (m) writeFileSync(`${dir}/${paso}.json`, JSON.stringify(m, null, 2));
  console.log(`[${tam.nombre}] ${paso}: ancho doc ${m?.scrollWidth}/${m?.vw} · chicos ${m?.chicos.length} · recortados ${m?.recortados.length} · encimados ${m?.encimados.length} · fuera ${m?.fuera.length} · scroll interno ${m?.scrollInterno.length} · <12px ${m?.diminutos.length}`);
  return png;
}

/** Las cuatro afirmaciones comunes, blandas: cada una puede salir roja sin tapar a las otras. */
function afirmar(m: Medida, donde: string): void {
  expect.soft(m.scrollWidth, `${donde}: la página se desplaza a lo ancho`).toBeLessThanOrEqual(m.vw);
  expect.soft(m.chicos, `${donde}: controles de menos de ${MIN_TOQUE} px`).toEqual([]);
  expect.soft(m.recortados, `${donde}: texto recortado`).toEqual([]);
  expect.soft(m.encimados, `${donde}: texto encimado`).toEqual([]);
  expect.soft(m.fuera, `${donde}: texto fuera de la pantalla`).toEqual([]);
}

/** Dónde empieza la barra fija de abajo de la suite (lo que queda debajo NO se ve). Sin barra, el borde. */
async function rayaDeAbajo(page: Page): Promise<number> {
  return page.evaluate(() => {
    const H = window.innerHeight;
    const W = document.documentElement.clientWidth;
    let top = H;
    for (let el = document.elementFromPoint(W / 2, H - 6) as Element | null; el && el !== document.body; el = el.parentElement) {
      const r = el.getBoundingClientRect();
      // Una BARRA: termina justo en el borde de abajo y es baja. Una sección que empieza abajo y sigue fuera de la
      // pantalla (bottom > H) no tapa nada: se descarta.
      if (r.top > H * 0.5 && Math.abs(r.bottom - H) <= 2 && r.height <= H * 0.2 && r.width > W * 0.8) top = Math.min(top, r.top);
    }
    return Math.round(top);
  });
}

/** Dónde termina lo fijo de arriba (la barra de la suite), si hay. */
async function rayaDeArriba(page: Page): Promise<number> {
  return page.evaluate(() => {
    const W = document.documentElement.clientWidth;
    let bottom = 0;
    for (let el = document.elementFromPoint(W / 2, 4) as Element | null; el && el !== document.body; el = el.parentElement) {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      if ((cs.position === 'fixed' || cs.position === 'sticky') && r.top <= 1 && r.width > W * 0.8) bottom = Math.max(bottom, r.bottom);
    }
    return Math.round(bottom);
  });
}

/** Toca la opción `n` de la lista abierta y espera a que la lista asiente (tras cada toque se reacomoda). */
async function tocarOpcion(page: Page, sel: string, opcion: { n?: number; nombre?: RegExp }) {
  await page.waitForTimeout(350);
  const ov = page.locator(sel).last();
  const o = opcion.nombre ? ov.getByRole('option', { name: opcion.nombre }) : ov.getByRole('option').nth(opcion.n ?? 0);
  await o.tap({ timeout: 8000 });
}

/**
 * Elige VARIAS opciones de un p-multiselect con el dedo, como lo haría una persona: si la lista se cierra sola después
 * de un toque, la vuelve a abrir. Devuelve cuántas veces se cerró sola (en un multiselect debería ser 0).
 */
async function elegirVarias(page: Page, disparador: Locator, ns: number[]): Promise<number> {
  let cierres = 0;
  const lista = page.locator('.p-multiselect-overlay');
  for (const n of ns) {
    // La lista tarda en irse (animación): se espera a que asiente antes de juzgar si sigue abierta.
    await page.waitForTimeout(900);
    for (let intento = 0; intento < 2; intento++) {
      if (!(await lista.count())) {
        cierres++;
        await disparador.tap();
        await expect(lista).toBeVisible();
        await page.waitForTimeout(400);
      }
      const ok = await lista.last().getByRole('option').nth(n).tap({ timeout: 3000 }).then(() => true, () => false);
      if (ok) break;
    }
  }
  // ⚠️ Que se cierre tras la ÚLTIMA (el tope de 3 anaqueles) no cuenta: ya no hay nada más que elegir.
  await page.waitForTimeout(400);
  return cierres;
}

/**
 * Cierra la lista abierta tocando FUERA de ella, como una persona: el primer rincón de la pantalla que la lista no tape
 * (en horizontal la lista tapa el encabezado del diálogo entero). Devuelve dónde tocó.
 */
async function cerrarLista(page: Page): Promise<string> {
  const ov = page.locator('.p-select-overlay, .p-multiselect-overlay').last();
  const b = await ov.boundingBox();
  const vp = page.viewportSize()!;
  const puntos: [number, number][] = [[6, vp.height / 2], [vp.width - 6, vp.height / 2], [vp.width / 2, 6], [6, 6], [vp.width - 6, vp.height - 6]];
  const libre = puntos.find(([x, y]) => !b || x < b.x || x > b.x + b.width || y < b.y || y > b.y + b.height) ?? puntos[0];
  await page.touchscreen.tap(libre[0], libre[1]);
  await page.waitForTimeout(300);
  return `${Math.round(libre[0])},${Math.round(libre[1])}`;
}

/** Baja hasta el final el contenedor que de verdad se desplaza (la suite no desplaza `window`). */
async function bajarAlFinal(page: Page, dentroDe: Locator) {
  await dentroDe.evaluate((el) => {
    for (let a: Element | null = el; a; a = a.parentElement) {
      const oy = getComputedStyle(a).overflowY;
      if ((oy === 'auto' || oy === 'scroll') && a.scrollHeight > a.clientHeight + 1) { a.scrollTop = a.scrollHeight; return; }
    }
    window.scrollTo(0, document.documentElement.scrollHeight);
  });
  await page.waitForTimeout(300);
}

async function caja(loc: Locator) {
  const b = await loc.boundingBox();
  if (!b) throw new Error('sin caja: el elemento no está pintado');
  return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), der: Math.round(b.x + b.width), abajo: Math.round(b.y + b.height) };
}

/** Un overlay de PrimeNG (lista de un p-select / p-multiselect) cabe en la pantalla y sus opciones se tocan. */
async function revisarOverlay(page: Page, tam: Tamano, paso: string, sel: string): Promise<Locator> {
  const ov = page.locator(sel).last();
  await expect(ov, `${paso}: la lista no se abrió con el dedo`).toBeVisible();
  await page.waitForTimeout(250);
  const b = await caja(ov);
  const m = await medir(page, sel, MIN_TOQUE);
  await anotar(page, tam, paso, m);
  expect.soft(b.x, `${paso}: la lista sale por la izquierda`).toBeGreaterThanOrEqual(0);
  expect.soft(b.der, `${paso}: la lista sale por la derecha`).toBeLessThanOrEqual(tam.width);
  expect.soft(b.y, `${paso}: la lista sale por arriba`).toBeGreaterThanOrEqual(0);
  expect.soft(b.abajo, `${paso}: la lista sale por abajo`).toBeLessThanOrEqual(tam.height);
  expect.soft(m.chicos, `${paso}: opciones o filtro de menos de ${MIN_TOQUE} px`).toEqual([]);
  expect.soft(m.recortados, `${paso}: opciones recortadas`).toEqual([]);
  return ov;
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
// Los datos
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════

/** El capitán de prueba: abre, asigna y supervisa (el caso «Marketing» de las personas: SUPERVISAR + ASIGNAR). */
const CAPITAN: Persona = MARKETING;
const YO = JSON.parse(Buffer.from(tokenDe(CAPITAN).split('.')[1], 'base64').toString('utf8')).sub as string;
const FOLIO13 = '00000000-0000-4000-8000-0000000013b1';
const hace = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const uuid = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** Un 13+13 en curso, con los campos que la lista lee del commit desplegado. */
const FOLIO_13 = {
  ...F.VIVO, id: FOLIO13, folio: 'INV-2026-00110', warehouse_code: '05', warehouse_name: 'Zamora Centro',
  method: 'trece_mas_trece', es_prueba: false, blind_double_count: false, current_pass: 1,
  items_total: 3120, items_counted: 1480,
};
const LISTA = [FOLIO_13, ...F.LISTA_COMPLETA.map((f) => ({ ...f, method: null, es_prueba: false, blind_double_count: true, current_pass: 1 }))];

/** 12 personas: 8 contadores, 2 recontadores de fuera, 2 supervisores (uno soy yo). Nombres largos a propósito. */
const CONTADORES = [
  'María Guadalupe Hernández Rodríguez', 'José Luis Ramírez Ochoa', 'Ana Karen Villaseñor Pérez', 'Juan Pablo Zúñiga Méndez',
  'Rosa Elena Castañeda Torres', 'Francisco Javier Medina Lua', 'Brenda Itzel Gómez Arreola', 'Luis Ángel Barajas Cervantes',
].map((nombre, i) => ({ user_id: uuid(900 + i), nombre }));
const RECONTADORES = [{ user_id: uuid(950), nombre: 'Carla Patricia Mendoza Ruiz' }, { user_id: uuid(951), nombre: 'Darío Alejandro Fuentes Solís' }];
const SUPERVISORES = [{ user_id: YO, nombre: 'Capitán de prueba' }, { user_id: uuid(960), nombre: 'Erika Supervisora de Piso' }];

const RACKS = Array.from({ length: 44 }, (_, i) => {
  const code = `${i < 32 ? 'BA' : 'BO'}${String(i + 1).padStart(3, '0')}`;
  const status = i < 20 ? 'done' : i < 34 ? 'taken' : 'free';
  const holder = status === 'taken' ? CONTADORES[i % 8] : null;
  const silencio = status === 'taken' ? [2, 27, null, 6, 41, 0, 12, 33, null, 4, 19, 8, 55, 1][i - 20] : null;
  return {
    aisle_id: uuid(100 + i), code, name: null, pass: 1, status, walk_sequence: i + 1,
    holder: holder ? { user_id: holder.user_id, name: holder.nombre } : null,
    taken_at: status === 'taken' ? hace(30 + i) : null, minutos_tomado: status === 'taken' ? 30 + i : null,
    finished_at: status === 'done' ? hace(60) : null, released_at: null, release_reason: null, personas: holder ? 1 : 0,
    productos_capturados: status === 'free' ? 0 : 14, ultima_captura: silencio == null ? null : hace(silencio),
    minutos_sin_capturar: silencio ?? null, closed_empty: status === 'done' ? false : null,
  };
});
const TABLERO = {
  folio: 'INV-2026-00110', status: 'counting', current_pass: 1, blind_double_count: false, sin_orden_de_recorrido: false, racks: RACKS,
  resumen: { libres: 10, tomados: 14, terminados: 20 },
};

const ESTADO = {
  folio: { id: FOLIO13, folio: 'INV-2026-00110', status: 'counting', sucursal: 'Zamora Centro', es_prueba: false },
  pausa: null,
  acta: {
    cumple: false,
    exactitud: { medida: false, inferior: null, verificados: 0, sin_verificar: 0, universo: 0, muestra: { aciertos: 0, revisados: 0 } },
    condiciones: [
      { numero: 1, nombre: 'Todos los anaqueles cerrados', medida: true, cumple: false, detalle: 'abiertos (24): BA021, BA022, BA023, BA024, BA025, BA026 y 18 más' },
      { numero: 2, nombre: 'Recuentos, búsquedas y terceros conteos resueltos', medida: false, cumple: false, detalle: 'no se puede medir con anaqueles abiertos' },
      { numero: 3, nombre: 'Exactitud del inventario, límite inferior ≥ 95 %', medida: false, cumple: false, detalle: 'sin muestra revisada: no medida' },
      { numero: 4, nombre: 'Nadie escalado con recuento pendiente', medida: true, cumple: false, detalle: '2 recuentos de escalados pendientes' },
      { numero: 5, nombre: 'Barrido hecho', medida: false, cumple: false, detalle: '0 de 1 barridos hechos' },
    ],
  },
  veredictos: [
    { user_id: CONTADORES[0].user_id, nombre: CONTADORES[0].nombre, ronda: 1, errores: 0, veredicto: 'aprobado' },
    { user_id: CONTADORES[1].user_id, nombre: CONTADORES[1].nombre, ronda: 2, errores: 2, veredicto: 'escalado' },
    { user_id: CONTADORES[2].user_id, nombre: CONTADORES[2].nombre, ronda: 1, errores: 1, veredicto: 'en_curso' },
    { user_id: CONTADORES[5].user_id, nombre: CONTADORES[5].nombre, ronda: 2, errores: 2, veredicto: 'escalado' },
  ],
  tareas: [
    { tipo: 'tercer_conteo', pendiente: 2, tomada: 0, hecha: 1, cancelada: 0 },
    { tipo: 'dirigido', pendiente: 6, tomada: 2, hecha: 11, cancelada: 0 },
    { tipo: 'busqueda', pendiente: 1, tomada: 0, hecha: 3, cancelada: 0 },
    { tipo: 'muestra', pendiente: 10, tomada: 1, hecha: 24, cancelada: 0 },
    { tipo: 'escalamiento', pendiente: 2, tomada: 0, hecha: 0, cancelada: 0 },
    { tipo: 'barrido', pendiente: 1, tomada: 0, hecha: 0, cancelada: 0 },
  ],
  tomadas: [
    { tarea_id: 't-carla', tipo: 'dirigido', user_id: RECONTADORES[0].user_id, nombre: RECONTADORES[0].nombre, desde: hace(38) },
    { tarea_id: 't-dario', tipo: 'muestra', user_id: RECONTADORES[1].user_id, nombre: RECONTADORES[1].nombre, desde: hace(22) },
    { tarea_id: 't-erika', tipo: 'dirigido', user_id: SUPERVISORES[1].user_id, nombre: SUPERVISORES[1].nombre, desde: hace(6) },
  ],
  contadores: CONTADORES.map((c, i) => ({ ...c, termino: i < 3 ? hace(20 + i * 7) : null })),
  recontadores: RECONTADORES,
  supervisores: SUPERVISORES,
  motor: { al_dia: true, faltan: 0, sobran: 0 },
  inconsistencias: [],
  no_modelado: [],
  capturas_vs_count_1: { renglones: 0, no_cuadran: [] },
};

/** Asignaciones del folio: la bodega reservada a dos contadores (una de ellas con otro tipo, «andén», que se conserva). */
const ASIGNACIONES = [
  ...CONTADORES.map((c, i) => ({ user_id: c.user_id, assignment_role: 'counter', username: `c${i}`, nombre: c.nombre, reserved_classes: i === 3 ? ['bodega'] : i === 6 ? ['anden', 'bodega'] : null })),
  ...RECONTADORES.map((r, i) => ({ user_id: r.user_id, assignment_role: 'recounter', username: `r${i}`, nombre: r.nombre, reserved_classes: null })),
  ...SUPERVISORES.map((s, i) => ({ user_id: s.user_id, assignment_role: 'supervisor', username: `s${i}`, nombre: s.nombre, reserved_classes: null })),
];

/** Quien se puede asignar: los 12 + 30 más de otras sucursales (las listas reales son de cientos). */
const ASIGNABLES_CONTAR = [
  ...CONTADORES.map((c, i) => ({ id: c.user_id, username: `c${i}`, nombre: c.nombre, role_name: 'almacenista', warehouse_code: '05', puede_contar: true, folio_vivo: null })),
  ...RECONTADORES.map((r, i) => ({ id: r.user_id, username: `r${i}`, nombre: r.nombre, role_name: 'auxiliar_almacen', warehouse_code: '06', puede_contar: true, folio_vivo: null })),
  ...Array.from({ length: 30 }, (_, i) => ({ id: uuid(1000 + i), username: `otro${i}`, nombre: `Persona de otra plaza número ${i + 1}`, role_name: i % 3 ? 'promotora' : 'almacenista', warehouse_code: i % 3 ? null : '01', puede_contar: !(i % 3), folio_vivo: i === 4 ? 'INV-2026-00100' : null })),
];
const ASIGNABLES_SUPERVISAR = [
  { id: YO, username: CAPITAN.username, nombre: 'Capitán de prueba', role_name: CAPITAN.role_name, warehouse_code: null },
  { id: SUPERVISORES[1].user_id, username: 's1', nombre: SUPERVISORES[1].nombre, role_name: 'supervisor', warehouse_code: null },
  ...Array.from({ length: 6 }, (_, i) => ({ id: uuid(1100 + i), username: `sup${i}`, nombre: `Supervisora de oficina ${i + 1}`, role_name: 'supervisor', warehouse_code: null })),
];
const ANAQUELES_PRUEBA = Array.from({ length: 40 }, (_, i) => ({
  id: uuid(2000 + i), code: `BA${String(i + 1).padStart(3, '0')}`, name: `Tienda - Pasillo ${String.fromCharCode(65 + (i % 8))} - Rack ${i + 1}`,
  zona: i < 32 ? 'piso' : 'bodega', walk_sequence: i + 1, niveles: 5, productos: 30 + i,
}));

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
// El servidor de estas pantallas (sólo lectura)
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════

interface Opciones { folios?: unknown; estadoLista?: number; estado13?: unknown }

async function preparar(page: Page, o: Opciones = {}): Promise<{ b: Bitacora; fallos: string[] }> {
  const b = await prepararSesion(page, { persona: CAPITAN });
  const fallos: string[] = [];
  page.on('pageerror', (e) => fallos.push(String(e?.stack ?? e).slice(0, 300)));
  const json = (route: Route, cuerpo: unknown, status = 200) =>
    route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(cuerpo) });
  // Registrada DESPUÉS del atrapa-todo: se evalúa antes. ⛔ Sólo contesta GET; lo demás cae al atrapa-todo, que lo bloquea.
  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const url = req.url();
    if (req.method() !== 'GET') return route.fallback();
    if (/\/inventory\/counts(\?|$)/.test(url)) {
      return o.estadoLista && o.estadoLista >= 400 ? json(route, { message: 'Se cayo la base' }, o.estadoLista) : json(route, o.folios ?? LISTA);
    }
    if (url.includes('/inventory/counts/assignable-users')) return json(route, url.includes('role=supervisor') ? ASIGNABLES_SUPERVISAR : ASIGNABLES_CONTAR);
    if (url.includes('/inventory/counts/test-aisles')) return json(route, ANAQUELES_PRUEBA);
    if (/\/warehouses(\?|$)/.test(url)) return json(route, F.ALMACENES);
    if (url.includes(`/counts/${FOLIO13}/assignments`)) return json(route, ASIGNACIONES);
    if (url.includes('/assignments')) return json(route, []);
    if (url.includes(`/counts/${FOLIO13}/captain`)) return json(route, { captain_user_id: YO, username: CAPITAN.username, nombre: 'Capitán de prueba' });
    if (url.includes('/captain')) return json(route, { captain_user_id: null, username: null, nombre: null });
    if (url.includes(`/counts/${FOLIO13}/trece/estado`)) return json(route, o.estado13 ?? ESTADO);
    if (url.includes(`/counts/${FOLIO13}/rack/board`)) return json(route, TABLERO);
    if (url.includes(`/counts/${FOLIO13}/products/search`)) {
      return json(route, {
        q: 'mazapan', aisle_id: null, modo: 'busqueda', total: 2, total_es_minimo: false, aproximado: false, sugerencia: null, en_el_anaquel: null,
        productos: [
          { product_id: uuid(501), nombre: 'MAZAPAN DE LA ROSA CHICO EXHIBIDOR 30 PZ', marca: null, sku: '10234', barcode: null, presentaciones: [{ unidad: 'PZA', factor: 1, es_nativa: true }], en_este_anaquel: false, por: 'nombre' },
          { product_id: uuid(502), nombre: 'MAZAPAN DE LA ROSA GIGANTE 16 PZ', marca: null, sku: '10235', barcode: null, presentaciones: [{ unidad: 'PZA', factor: 1, es_nativa: true }], en_este_anaquel: false, por: 'nombre' },
        ],
      });
    }
    return route.fallback();
  });
  return { b, fallos };
}

async function irA(page: Page, ruta: string) {
  await page.goto(ruta);
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(500);
}

function cerrarSinEscrituras(x: { b: Bitacora; fallos: string[] }, esperadas: RegExp[] = []) {
  const ajenas = x.b.escrituras.filter((e) => !/\/api\/(telemetry|uso)(\/|$|\?)/.test(e) && !esperadas.some((p) => p.test(e)));
  expect(ajenas, 'una escritura que la prueba no intentó').toEqual([]);
  expect(x.fallos, 'errores de la página').toEqual([]);
  if (!esperadas.length) exigirQueNadaEscribio(x.b);
}

const RUTA_LISTA = '/almacen/inventory/sessions';
const RUTA_PANEL = `/almacen/inventory/sessions/${FOLIO13}/trece`;

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
// CONTROL: el instrumento puede salir rojo (cada detector contra una página cuya respuesta ya se conoce)
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════

test.describe('CONTROL · el instrumento distingue lo bueno de lo malo', () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });

  const MALA = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0;font:16px sans-serif">
    <div id="r">
      <div style="width:600px;white-space:nowrap;background:#eee">una fila de 600 px que no cabe en la pantalla de un teléfono de 360</div>
      <button style="width:30px;height:30px;padding:0">x</button>
      <span style="display:inline-block;width:60px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">texto largo recortado</span>
      <div style="position:relative;height:40px"><span style="position:absolute;top:0;left:0">Encima uno</span><span style="position:absolute;top:3px;left:8px">Encima dos</span></div>
    </div></body>`;
  const BUENA = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0;font:16px sans-serif">
    <div id="r"><p>Un párrafo que cabe.</p><button style="width:120px;height:48px">Tocar</button></div></body>`;

  test('CONTROL-1 · una página mala sale roja en los cinco detectores', async ({ page }) => {
    await page.setContent(MALA);
    const m = await medir(page, '#r', 44);
    expect(m.scrollWidth).toBeGreaterThan(m.vw);
    expect(m.chicos.join()).toContain('«x»');
    expect(m.recortados.join()).toContain('texto largo recortado');
    expect(m.encimados.join()).toContain('Encima uno');
    expect(m.fuera.join()).toContain('600 px');
  });

  test('CONTROL-2 · una página buena sale limpia', async ({ page }) => {
    await page.setContent(BUENA);
    const m = await medir(page, '#r', MIN_TOQUE);
    afirmar(m, 'control bueno');
  });
});

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
// Por tamaño
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════

for (const tam of TAMANOS) {
  test.describe(`${tam.nombre}`, () => {
    test.use({ viewport: { width: tam.width, height: tam.height }, hasTouch: true, isMobile: true });
    test.setTimeout(90_000);

    // ── LISTA ────────────────────────────────────────────────────────────────────────────────────────────
    test('LISTA vacía', async ({ page }) => {
      const x = await preparar(page, { folios: [] });
      await irA(page, RUTA_LISTA);
      await expect(page.getByRole('heading', { name: 'Inventarios físicos' })).toBeVisible();
      await expect(page.getByText('No hay folios')).toBeVisible();
      const m = await medir(page, 'app-comercial-inventory-sessions', MIN_TOQUE);
      await anotar(page, tam, 'lista-vacia', m);
      afirmar(m, 'lista vacía');
      // El botón primario se ve sin bajar.
      const abrir = page.getByRole('button', { name: 'Abrir folio', exact: true });
      const b = await caja(abrir);
      expect.soft(b.abajo, '«Abrir folio» fuera de la primera pantalla').toBeLessThanOrEqual(await rayaDeAbajo(page));
      cerrarSinEscrituras(x);
    });

    test('LISTA con folios', async ({ page }) => {
      const x = await preparar(page);
      await irA(page, RUTA_LISTA);
      await expect(page.getByText('INV-2026-00110')).toBeVisible();
      const m = await medir(page, 'app-comercial-inventory-sessions', MIN_TOQUE);
      await anotar(page, tam, 'lista-con-folios', m, true);
      afirmar(m, 'lista con folios');
      // Si la tabla se desplaza por dentro, la columna clave (el folio) de CADA fila queda a la vista.
      const clave = await page.evaluate(() => {
        const cont = document.querySelector('app-comercial-inventory-sessions .p-datatable-table-container') as HTMLElement | null;
        const W = document.documentElement.clientWidth;
        const filas = Array.from(document.querySelectorAll('app-comercial-inventory-sessions tbody tr[role=button]'));
        const rc = cont?.getBoundingClientRect();
        return {
          desplaza: !!cont && cont.scrollWidth > cont.clientWidth + 1,
          ancho: cont ? `${cont.scrollWidth}/${cont.clientWidth}` : 'sin contenedor',
          ocultos: filas.map((f) => {
            const td = f.querySelector('td') as HTMLElement;
            const r = td.getBoundingClientRect();
            const izq = Math.max(0, rc?.left ?? 0); const der = Math.min(W, rc?.right ?? W);
            return r.left >= izq - 1 && r.right <= der + 1 ? null : `${td.innerText.trim()} (x ${Math.round(r.left)}–${Math.round(r.right)})`;
          }).filter(Boolean),
          filas: filas.length,
        };
      });
      console.log(`[${tam.nombre}] tabla de folios: ${clave.filas} filas · desplaza por dentro: ${clave.desplaza} (${clave.ancho})`);
      expect.soft(clave.filas, 'la tabla no pintó las seis filas').toBe(6);
      expect.soft(clave.ocultos, 'el folio (columna clave) queda fuera de la vista').toEqual([]);
      // «Asignar» (lo que el encargado viene a hacer aquí) se alcanza sin desplazar la tabla a lo ancho.
      const asignar = page.locator('tr', { hasText: 'INV-2026-00110' }).getByRole('button', { name: 'Asignar' });
      const ba = await caja(asignar);
      const borde = await page.locator('app-comercial-inventory-sessions .p-datatable-table-container').first().evaluate((c) => Math.min(c.getBoundingClientRect().right, document.documentElement.clientWidth));
      console.log(`[${tam.nombre}] «Asignar» del 13+13 a x=${ba.x}–${ba.der}; la tabla se ve hasta x=${Math.round(borde)}`);
      expect.soft(ba.der, '«Asignar» queda escondido a la derecha: hay que deslizar la tabla para verlo').toBeLessThanOrEqual(borde + 1);
      cerrarSinEscrituras(x);
    });

    test('LISTA con error de lectura', async ({ page }) => {
      const x = await preparar(page, { estadoLista: 500 });
      await irA(page, RUTA_LISTA);
      await page.waitForTimeout(400);
      const m = await medir(page, 'app-comercial-inventory-sessions', MIN_TOQUE);
      await anotar(page, tam, 'lista-error', m);
      afirmar(m, 'lista con error');
      // El aviso del error (un toast) tiene que caber en la pantalla.
      const toast = page.locator('.p-toast-message').first();
      if (await toast.count()) {
        const b = await caja(toast);
        const mt = await medir(page, '.p-toast', MIN_TOQUE);
        console.log(`[${tam.nombre}] toast de error: x ${b.x}–${b.der} (pantalla ${tam.width}) · chicos ${mt.chicos.join(' | ')}`);
        expect.soft(b.x, 'el aviso de error sale por la izquierda').toBeGreaterThanOrEqual(0);
        expect.soft(b.der, 'el aviso de error sale por la derecha').toBeLessThanOrEqual(tam.width);
        expect.soft(mt.chicos, 'el aviso de error: su botón de cerrar es chico').toEqual([]);
      }
      // ⛔ DEUDA §2 (ya conocida, `lista-de-folios.e2e.ts` SUP-D1): el error se pinta como el vacío. Aquí se re-mide en el teléfono.
      const cuerpo = await page.locator('app-comercial-inventory-sessions').innerText();
      expect.soft(cuerpo, 'el error se lee como «No hay folios» (DEUDA §2)').not.toContain('No hay folios');
      cerrarSinEscrituras(x);
    });

    // ── ABRIR FOLIO ──────────────────────────────────────────────────────────────────────────────────────
    test('ABRIR FOLIO 13+13: formulario con el dedo', async ({ page }) => {
      const x = await preparar(page);
      await irA(page, RUTA_LISTA);
      await page.getByRole('button', { name: 'Abrir folio', exact: true }).tap();
      const dlg = page.locator('.p-dialog').filter({ hasText: 'Abrir folio de inventario' });
      await expect(dlg).toBeVisible();
      await page.waitForTimeout(400);

      // Almacén: p-select con filtro, a toque.
      await page.locator('p-select[inputid="in-almacen"]').tap();
      const ovA = await revisarOverlay(page, tam, 'abrir-01-lista-almacen', '.p-select-overlay');
      await ovA.getByRole('option', { name: /La Piedad Abastos/ }).tap();
      await expect(page.locator('p-select[inputid="in-almacen"]')).toContainText('La Piedad Abastos');

      // Método: 13+13.
      await page.locator('p-select[inputid="in-metodo"]').tap();
      const ovM = await revisarOverlay(page, tam, 'abrir-02-lista-metodo', '.p-select-overlay');
      await ovM.getByRole('option', { name: /13\+13/ }).tap();
      await expect(page.locator('p-select[inputid="in-metodo"]')).toContainText('13+13');

      // Capitán: viene precargado (yo); se abre y se cierra sin cambiarlo.
      await page.locator('p-select[inputid="in-capitan"]').tap();
      await revisarOverlay(page, tam, 'abrir-03-lista-capitan', '.p-select-overlay');
      await page.locator('.p-select-overlay').last().getByRole('option', { name: /Capitán de prueba/ }).tap();

      // Folio de prueba: el interruptor, y la lista de anaqueles (multiselect).
      await page.locator('p-toggleswitch[inputid="in-prueba"]').tap();
      await expect(page.locator('p-multiselect[inputid="in-anaqueles"]')).toBeVisible();
      await page.locator('p-multiselect[inputid="in-anaqueles"]').tap();
      const ovN = await revisarOverlay(page, tam, 'abrir-04-lista-anaqueles', '.p-multiselect-overlay');
      await expect(ovN.getByRole('option')).toHaveCount(40);
      const cierres = await elegirVarias(page, page.locator('p-multiselect[inputid="in-anaqueles"]'), [0, 1, 2]);
      console.log(`[${tam.nombre}] anaqueles de prueba: la lista se cerró sola ${cierres} vez/veces al elegir 3`);
      expect.soft(cierres, 'la lista de anaqueles se cierra sola tras cada toque: hay que reabrirla para elegir el siguiente').toBe(0);
      if (await page.locator('.p-multiselect-overlay').count()) await cerrarLista(page);
      await expect(page.locator('.p-multiselect-overlay')).toHaveCount(0);
      await expect.soft(page.locator('p-multiselect[inputid="in-anaqueles"]'), 'no quedaron elegidos los 3 anaqueles').toContainText(/BA003|3 seleccionados/);

      // El diálogo con todo lleno: cabe, y «Abrir el folio» se ve sin bajar.
      const m = await medir(page, '.p-dialog', MIN_TOQUE);
      await anotar(page, tam, 'abrir-05-formulario-lleno', m);
      afirmar(m, 'diálogo Abrir folio');
      const bd = await caja(dlg);
      expect.soft(bd.x, 'el diálogo sale por la izquierda').toBeGreaterThanOrEqual(0);
      expect.soft(bd.der, 'el diálogo sale por la derecha').toBeLessThanOrEqual(tam.width);
      expect.soft(bd.y, 'el diálogo sale por arriba').toBeGreaterThanOrEqual(0);
      expect.soft(bd.abajo, 'el diálogo sale por abajo').toBeLessThanOrEqual(tam.height);
      const confirmar = dlg.getByRole('button', { name: 'Abrir el folio' });
      const bc = await caja(confirmar);
      expect.soft(bc.abajo, '«Abrir el folio» queda fuera de la pantalla').toBeLessThanOrEqual(tam.height);
      expect.soft(bc.der, '«Abrir el folio» queda fuera de la pantalla').toBeLessThanOrEqual(tam.width);
      await expect.soft(confirmar, '«Abrir el folio» sigue apagado con todo lleno').toBeEnabled();
      console.log(`[${tam.nombre}] diálogo abrir: ${bd.x},${bd.y} ${bd.w}×${bd.h} · «Abrir el folio» ${bc.w}×${bc.h} a y=${bc.y}`);

      // Cerrar: la X pide confirmar; la confirmación se ve y se toca; el diálogo se va.
      await dlg.getByRole('button', { name: 'Cerrar' }).tap();
      const descartar = dlg.getByRole('button', { name: 'Descartar' });
      await expect(descartar).toBeVisible();
      await expect(dlg.getByText('¿Descartar lo capturado?')).toBeVisible();
      const mc = await medir(page, '.p-dialog', MIN_TOQUE);
      await anotar(page, tam, 'abrir-06-confirmar-descartar', mc);
      const bdes = await caja(descartar);
      expect.soft(bdes.abajo, '«Descartar» fuera de la pantalla').toBeLessThanOrEqual(tam.height);
      expect.soft(mc.chicos, 'pie del diálogo con la confirmación: controles chicos').toEqual([]);
      expect.soft(mc.encimados, 'pie del diálogo con la confirmación: texto encimado').toEqual([]);
      await descartar.tap();
      await expect(dlg).toBeHidden();
      cerrarSinEscrituras(x);
    });

    // ── QUIÉN CUENTA (asignaciones + reserva de bodega) ─────────────────────────────────────────────────
    test('QUIÉN CUENTA: asignaciones y bodega reservada', async ({ page }) => {
      const x = await preparar(page);
      await irA(page, RUTA_LISTA);
      const fila = page.locator('tr', { hasText: 'INV-2026-00110' });
      await fila.getByRole('button', { name: 'Asignar' }).tap();
      const dlg = page.locator('.p-dialog').filter({ hasText: 'Quién cuenta' });
      await expect(dlg).toBeVisible();
      await expect(dlg.getByText('Leyendo quién está asignado')).toHaveCount(0);
      await expect(dlg.getByText('Bodega reservada para')).toBeVisible();
      await page.waitForTimeout(400);

      const m = await medir(page, '.p-dialog', MIN_TOQUE);
      await anotar(page, tam, 'asignar-01-dialogo', m);
      afirmar(m, 'diálogo Quién cuenta');
      const bd = await caja(dlg);
      expect.soft(bd.der, 'el diálogo sale por la derecha').toBeLessThanOrEqual(tam.width);
      expect.soft(bd.abajo, 'el diálogo sale por abajo').toBeLessThanOrEqual(tam.height);
      const guardar = dlg.getByRole('button', { name: 'Guardar' });
      expect.soft((await caja(guardar)).abajo, '«Guardar» fuera de la pantalla').toBeLessThanOrEqual(tam.height);

      // Contadores: la lista agrupada, con filtro, a toque; se agrega uno más.
      await dlg.locator('p-multiselect').first().tap();
      const ovC = await revisarOverlay(page, tam, 'asignar-02-lista-contadores', '.p-multiselect-overlay');
      await tocarOpcion(page, '.p-multiselect-overlay', { nombre: /Persona de otra plaza número 2 —/ });
      await page.waitForTimeout(400);
      if (await page.locator('.p-multiselect-overlay').count()) await cerrarLista(page);
      else console.log(`[${tam.nombre}] la lista de contadores se cerró sola al elegir a una persona`);
      await expect(page.locator('.p-multiselect-overlay')).toHaveCount(0);

      // Bodega reservada: se ven los dos reservados, y la lista se abre.
      await page.locator('p-multiselect[inputid="in-bodega"]').tap();
      const ovB = await revisarOverlay(page, tam, 'asignar-03-lista-bodega', '.p-multiselect-overlay');
      await expect(ovB.getByRole('option')).toHaveCount(9);
      await cerrarLista(page);

      // Capitán: se abre y se cierra SIN elegir (elegirlo lo guarda en el acto: sería un POST).
      await page.locator('p-select[inputid="in-capitan-asig"]').tap();
      await revisarOverlay(page, tam, 'asignar-04-lista-capitan', '.p-select-overlay');
      await cerrarLista(page);
      await expect(page.locator('.p-select-overlay')).toHaveCount(0);

      // El diálogo después de mover algo, bajado hasta el final de su contenido.
      await dlg.locator('.p-dialog-content').evaluate((el) => el.scrollTo(0, el.scrollHeight));
      const m2 = await medir(page, '.p-dialog', MIN_TOQUE);
      await anotar(page, tam, 'asignar-05-dialogo-abajo', m2);
      expect.soft(m2.recortados, 'al final del diálogo: texto recortado').toEqual([]);
      expect.soft(m2.encimados, 'al final del diálogo: texto encimado').toEqual([]);

      // Cerrar con cambios: pide confirmar, y se descarta.
      await dlg.getByRole('button', { name: 'Cerrar' }).tap();
      const descartar = dlg.getByRole('button', { name: 'Descartar' });
      await expect(descartar).toBeVisible();
      await anotar(page, tam, 'asignar-06-confirmar-descartar', await medir(page, '.p-dialog', MIN_TOQUE));
      expect.soft((await caja(descartar)).abajo, '«Descartar» fuera de la pantalla').toBeLessThanOrEqual(tam.height);
      await descartar.tap();
      await expect(dlg).toBeHidden();
      cerrarSinEscrituras(x);
    });

    // ── PANEL 13+13 ──────────────────────────────────────────────────────────────────────────────────────
    test('PANEL 13+13: la primera pantalla dice cuánto falta y qué hacer', async ({ page }) => {
      const x = await preparar(page);
      await irA(page, RUTA_PANEL);
      const tit = page.locator('.t13-v-tit');
      await expect(tit).toContainText(/Contando: \d+ de \d+ anaqueles cerrados/);
      await page.evaluate(() => window.scrollTo(0, 0));
      const arriba = await rayaDeArriba(page);
      const abajo = await rayaDeAbajo(page);

      const mVista = await medir(page, 'app-comercial-inventory-trece', MIN_TOQUE, true);
      await anotar(page, tam, 'panel-01-primera-pantalla', mVista);

      // Lo primario: el veredicto (cuántos van de cuántos) y el botón de qué hacer. `[ICR.FL]` Mientras se cuenta ya no
      // lleva detalle: cuáles faltan se lee en «Por anaquel».
      const bt = await caja(tit);
      const cta = page.getByRole('button', { name: /Hacer un tercer conteo/ });
      await expect(cta).toBeVisible();
      const bcta = await caja(cta);
      const tira = await caja(page.locator('app-metric-strip').first());
      console.log(`[${tam.nombre}] panel: barra arriba termina y=${arriba} · barra abajo empieza y=${abajo} · veredicto y=${bt.y}–${bt.abajo} · «Hacer un tercer conteo» y=${bcta.y}–${bcta.abajo} (${bcta.w}×${bcta.h}) · tira de cifras y=${tira.y}–${tira.abajo}`);
      expect.soft(bt.y, 'el veredicto queda debajo de lo fijo de arriba').toBeGreaterThanOrEqual(arriba);
      expect.soft(bt.abajo, 'el veredicto («Falta: …») no está en la primera pantalla').toBeLessThanOrEqual(abajo);
      expect.soft(bcta.abajo, '«Hacer un tercer conteo» no está en la primera pantalla').toBeLessThanOrEqual(abajo);
      expect.soft(tira.abajo, 'la tira «cuánto espera / anaqueles cerrados» no está en la primera pantalla').toBeLessThanOrEqual(abajo);
      cerrarSinEscrituras(x);
    });

    test('PANEL 13+13: página entera, secciones y final', async ({ page }) => {
      const x = await preparar(page);
      await irA(page, RUTA_PANEL);
      await expect(page.locator('.t13-v-tit')).toContainText(/Contando: \d+ de \d+ anaqueles cerrados/);

      // ¿A cuántas pantallas está el anaquel más callado (lo que el capitán tiene que ir a ver al piso)?
      const lejos = await page.locator('#t13-anaq').evaluate((h) => {
        let c: Element | null = h.parentElement;
        while (c && !(['auto', 'scroll'].includes(getComputedStyle(c).overflowY) && c.scrollHeight > c.clientHeight + 1)) c = c.parentElement;
        const top = h.getBoundingClientRect().top + (c ? c.scrollTop : window.scrollY);
        return { y: Math.round(top), pantallas: +(top / window.innerHeight).toFixed(1) };
      });
      console.log(`[${tam.nombre}] «Anaqueles» (el más callado primero) empieza en y=${lejos.y}: ${lejos.pantallas} pantallas hacia abajo`);

      // La página entera: nada a lo ancho, todo tocable, nada recortado ni encimado.
      const m = await medir(page, 'app-comercial-inventory-trece', MIN_TOQUE);
      await anotar(page, tam, 'panel-02-pagina', m, true);
      afirmar(m, 'panel 13+13');

      // Lo último de la página se puede subir por encima de la barra fija de abajo.
      const resumenFinal = page.locator('app-comercial-inventory-trece details.t13-det summary').last();
      await bajarAlFinal(page, resumenFinal);
      const ultimo = await caja(resumenFinal);
      const abajo2 = await rayaDeAbajo(page);
      await anotar(page, tam, 'panel-03-final', null);
      expect.soft(ultimo.abajo, 'lo último del panel queda tapado por la barra de abajo').toBeLessThanOrEqual(abajo2);

      // Secciones: las cinco a la vista, con sus datos de 12 personas, 44 anaqueles y la bodega reservada.
      for (const h of ['Lo que espera · 25', 'El acta', 'Personas', 'Anaqueles']) await expect.soft(page.getByRole('heading', { name: h })).toBeVisible();
      await expect.soft(page.getByText('10 sin tomar · 14 contándose · 20 cerrados')).toBeVisible();
      await expect.soft(page.getByText('La bodega está reservada a 2 personas')).toBeVisible();
      await expect.soft(page.getByRole('button', { name: 'Quitar reserva' })).toBeVisible();
      await expect.soft(page.getByText(CONTADORES[3].nombre).first()).toBeVisible();
      cerrarSinEscrituras(x);
    });

    test('PANEL 13+13: ayuda, «Soltar» (aviso) y el teórico, con el dedo', async ({ page }) => {
      const x = await preparar(page);
      await irA(page, RUTA_PANEL);
      await expect(page.locator('.t13-v-tit')).toBeVisible();

      // Ayuda: el cajón cabe, se lee y se cierra.
      await page.getByRole('button', { name: /Ayuda: Inventario 13\+13/ }).tap();
      const cajon = page.locator('.p-drawer').first();
      await expect(cajon).toBeVisible();
      await page.waitForTimeout(500);
      const bc = await caja(cajon);
      const mc = await medir(page, '.p-drawer', MIN_TOQUE);
      await anotar(page, tam, 'panel-04-ayuda', mc);
      expect.soft(bc.x, 'el cajón de ayuda sale por la izquierda').toBeGreaterThanOrEqual(0);
      expect.soft(bc.der, 'el cajón de ayuda sale por la derecha').toBeLessThanOrEqual(tam.width);
      expect.soft(mc.chicos, 'cajón de ayuda: controles chicos').toEqual([]);
      expect.soft(mc.recortados, 'cajón de ayuda: texto recortado').toEqual([]);
      expect.soft(mc.fuera, 'cajón de ayuda: texto fuera de la pantalla').toEqual([]);
      const cerrarAyuda = cajon.locator('button').first();
      await cerrarAyuda.tap();
      await expect(cajon).toBeHidden();

      // «Soltar» la tarea de Carla (38 min): el POST se bloquea, y el aviso de falla tiene que caber.
      const soltar = page.getByRole('button', { name: `Soltar la tarea de ${RECONTADORES[0].nombre}` });
      await soltar.scrollIntoViewIfNeeded();
      await soltar.tap();
      const toast = page.locator('.p-toast-message').first();
      await expect(toast).toBeVisible();
      await page.waitForTimeout(300);
      const bt = await caja(toast);
      const mt = await medir(page, '.p-toast', MIN_TOQUE);
      await anotar(page, tam, 'panel-05-aviso-soltar', mt);
      console.log(`[${tam.nombre}] aviso de «Soltar»: x ${bt.x}–${bt.der} y ${bt.y}–${bt.abajo} (pantalla ${tam.width}×${tam.height})`);
      expect.soft(bt.x, 'el aviso sale por la izquierda').toBeGreaterThanOrEqual(0);
      expect.soft(bt.der, 'el aviso sale por la derecha').toBeLessThanOrEqual(tam.width);
      expect.soft(mt.chicos, 'el aviso: su botón de cerrar es chico').toEqual([]);
      expect.soft(mt.recortados, 'el aviso: texto recortado').toEqual([]);

      // El teórico de un producto: abrir, tocar el campo, escribir, «Buscar».
      const teo = page.locator('summary', { hasText: 'Ver el teórico de un producto' });
      await teo.scrollIntoViewIfNeeded();
      await teo.tap();
      const campo = page.locator('#t13-q');
      await expect(campo).toBeVisible();
      await campo.tap();
      await page.keyboard.type('mazapan');
      await page.getByRole('button', { name: 'Buscar' }).tap();
      await expect(page.getByRole('button', { name: 'Ver su teórico' }).first()).toBeVisible();
      await page.locator('details.t13-det[open]').last().scrollIntoViewIfNeeded();
      const md = await medir(page, 'details.t13-det[open]', MIN_TOQUE);
      await anotar(page, tam, 'panel-06-teorico', md);
      afirmar(md, 'búsqueda del teórico');
      cerrarSinEscrituras(x, [new RegExp(`/counts/${FOLIO13}/trece/recuento/t-carla/soltar`)]);
    });
  });
}
