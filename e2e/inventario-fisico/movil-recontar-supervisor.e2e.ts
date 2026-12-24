import { test, expect, type Locator, type Page, type Route } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'fs';
import { prepararSesion, exigirQueNadaEscribio, tokenDe, type Bitacora } from './apoyo/servidor-falso';
import { SUPERVISOR, type Persona } from './apoyo/personas';
import * as F from './apoyo/folios';

/**
 * Inventario 13+13 en CELULAR y TABLET: ¿las pantallas del RECONTADOR (`/almacen/inventory/recuento`) y de la HOJA DEL
 * SUPERVISOR (la lista de folios `/almacen/inventory/sessions` y el panel `/sessions/:id/trece`) caben, se leen y se
 * tocan en 360×740, 390×844, 412×915, 844×390 (horizontal) y 768×1024 (tablet), con y sin teclado?
 *
 * Corre contra el bundle de PRODUCCIÓN (baseURL del config) y contesta TODA la API dentro del navegador
 * (`apoyo/servidor-falso.ts`). ⛔ Nada sale a la red: las POST del recuento (`siguiente`, `hacer`, `soltar`) las contesta
 * el piso simulado de abajo con `route.fulfill` —igual que `ea-recorrido-s2-recontar.e2e.ts`—; cualquier otra escritura
 * cae al atrapa-todo, que la bloquea y tumba la prueba. El panel del supervisor se recorre SÓLO con GET: «Soltar»,
 * «Ver su teórico» y «Hacer un tercer conteo» se miden y NO se ejecutan (el primer toque de «Ver su teórico» con un solo
 * supervisor sólo pide confirmar, no escribe).
 *
 * Qué mide, por viewport y por estado de la pantalla (cada medición es un `expect.soft`, así el recorrido sigue y junta
 * todos los defectos; la prueba sale roja si alguno falla):
 *  1. sin scroll horizontal (`scrollWidth <= innerWidth`), con los culpables;
 *  2. accionables visibles ≥ 44×44 px (lado corto);
 *  3. texto recortado (desborda su contenedor con overflow oculto, o se sale de la pantalla) o encimado (dos textos
 *     pintados uno sobre otro);
 *  4. botón principal alcanzable sin desplazar con el teclado abierto (alto reducido + campo enfocado), y no tapado;
 *  5. tablas: desborde, columna clave a la vista;
 *  6. diálogos/hojas: caben, se cierran con un toque, el botón de confirmar queda a la vista;
 *  7. ⛔ la hoja del supervisor NO muestra teórico ni existencias (ni lo pinta, ni lo pide a la API).
 *
 * El teclado se SIMULA reduciendo el alto: la suite declara `interactive-widget=resizes-content`, así que en Chrome de
 * Android el teclado encoge el layout viewport y esto es fiel. ⚠️ En iOS Safari NO (ignora esa clave): NO MEDIDO ahí.
 * Alturas de teclado supuestas (declaradas, no medidas en un equipo): 330 px en teléfono vertical, 210 px en
 * horizontal, 320 px en tablet.
 *
 * Capturas: `MOVIL_SALIDA` o, por omisión, `.resultados/movil-recontar-supervisor` (fuera de git).
 *
 * Prueba negativa: `ROMPER=ancho,tactil,recorte,encimado,teclado,teorico,tabla,dialogo` (o `ROMPER=todo`) inyecta en la
 * página un defecto de cada clase antes de medir; cada medición correspondiente tiene que salir roja.
 */
const SALIDA = process.env.MOVIL_SALIDA
  || `${__dirname}/.resultados/movil-recontar-supervisor`;
const ROMPER = new Set((process.env.ROMPER || '').split(',').map((s) => s.trim()).filter(Boolean));
const rompe = (k: string) => ROMPER.has(k) || ROMPER.has('todo');

interface Vista { nombre: string; width: number; height: number; teclado: number }
const VISTAS: Vista[] = [
  { nombre: 'tel-360x740', width: 360, height: 740, teclado: 330 },
  { nombre: 'tel-390x844', width: 390, height: 844, teclado: 330 },
  { nombre: 'tel-412x915', width: 412, height: 915, teclado: 330 },
  { nombre: 'horiz-844x390', width: 844, height: 390, teclado: 210 },
  { nombre: 'tablet-768x1024', width: 768, height: 1024, teclado: 320 },
];

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
// El instrumento
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
interface Medida {
  vista: string;
  paso: string;
  innerWidth: number;
  innerHeight: number;
  scrollWidth: number;
  culpablesDeAncho: string[];
  chicos: string[];
  recortados: string[];
  encimados: string[];
  tiras?: string[];
  puntero: string;
  captura: string;
}
const BITACORA: Medida[] = [];

/** Lo que se mide en el navegador. Una sola función, sin dependencias, para `page.evaluate`. */
function medirEnLaPagina() {
  const W = window.innerWidth;
  const H = window.innerHeight;
  const de = (el: Element) => {
    const h = el as HTMLElement;
    const t = (h.getAttribute('aria-label') || h.innerText || h.getAttribute('placeholder') || h.getAttribute('title') || h.tagName).replace(/\s+/g, ' ').trim();
    const cls = typeof h.className === 'string' ? h.className.split(/\s+/).filter(Boolean).slice(0, 2).join('.') : '';
    return `${h.tagName.toLowerCase()}${cls ? '.' + cls : ''} «${t.slice(0, 40)}»`;
  };
  const oculto = (el: Element) => {
    if (el.closest('[aria-hidden="true"], [inert], .sr-only, .p-hidden-accessible')) return true;
    const det = el.closest('details:not([open])');
    if (det && det !== el && !el.closest('summary')) return true;
    for (let x: Element | null = el; x; x = x.parentElement) {
      const cs = getComputedStyle(x);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.05) return true;
    }
    return false;
  };
  const pintado = (el: Element) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.right > 0 && r.left < W && !oculto(el);
  };
  const fijo = (el: Element) => {
    for (let x: Element | null = el; x; x = x.parentElement) {
      const p = getComputedStyle(x).position;
      if (p === 'fixed' || p === 'sticky') return true;
    }
    return false;
  };

  // 1 · Ancho: los elementos pintados que salen de la pantalla por la derecha o la izquierda. La cáscara de la suite
  //     desplaza un panel con overflow-x OCULTO, así que un desborde no da scroll: se CORTA. Por eso no basta con
  //     scrollWidth: cuenta todo lo que sale, salvo lo que vive en una tira desplazable a propósito (overflow-x auto/scroll).
  const culpables: string[] = [];
  const sale = (r: DOMRect) => r.right > W + 1 || r.left < -1;
  for (const el of Array.from(document.body.querySelectorAll('*'))) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0 || !sale(r) || oculto(el)) continue;
    let enTiraDesplazable = false;
    for (let x = el.parentElement; x && x !== document.body; x = x.parentElement) {
      const ox = getComputedStyle(x).overflowX;
      if (ox === 'auto' || ox === 'scroll') { enTiraDesplazable = true; break; }
    }
    if (enTiraDesplazable) continue;
    // Sólo el más externo de cada rama: si el padre ya sale, el hijo no se repite.
    if (el.parentElement && el.parentElement !== document.body && sale(el.parentElement.getBoundingClientRect())) continue;
    culpables.push(`${de(el)} x ${Math.round(r.left)}–${Math.round(r.right)}`);
  }

  // 2 · Accionables chicos.
  const sel = 'button, a[href], input:not([type=hidden]), select, textarea, summary, [role=button], [role=tab], [role=link], [role=checkbox], [role=switch], [role=combobox], [role=option], [tabindex]:not([tabindex="-1"])';
  const chicos: string[] = [];
  for (const c of Array.from(document.querySelectorAll(sel))) {
    if (!pintado(c)) continue;
    const r = c.getBoundingClientRect();
    // Un input que PrimeNG pinta encima de su caja (checkbox, switch) se mide por la caja que se toca.
    const deLaCascara = !c.closest('app-comercial-inventory-recuento, app-comercial-inventory-trece, app-comercial-inventory-sessions, .p-drawer, .p-dialog');
    if (r.width < 44 || r.height < 44) chicos.push(`${deLaCascara ? 'CÁSCARA ' : ''}${de(c)} ${Math.round(r.width)}×${Math.round(r.height)} @y=${Math.round(r.top + window.scrollY)}`);
  }

  // 3a · Texto recortado: por su contenedor con overflow oculto, o por el borde de la pantalla.
  const recortados: string[] = [];
  const tiras: string[] = [];
  const rangos: { el: Element; r: DOMRect; t: string; fijo: boolean }[] = [];
  const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = tw.nextNode(); n; n = tw.nextNode()) {
    const s = (n.textContent || '').replace(/\s+/g, ' ').trim();
    const el = n.parentElement;
    if (!s || !el || ['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(el.tagName) || el.closest('.sr-only, .p-hidden-accessible') || !pintado(el)) continue;
    const rg = document.createRange();
    rg.selectNodeContents(n);
    const rects = Array.from(rg.getClientRects()).filter((x) => x.width > 0.5 && x.height > 0.5);
    if (!rects.length) continue;
    const esFijo = fijo(el);
    // El rectángulo que de verdad se pinta: recortado por cada ancestro con overflow ≠ visible y por la pantalla.
    const recorte = (r: DOMRect) => {
      let L = Math.max(r.left, 0), T = Math.max(r.top, 0), R = Math.min(r.right, W), B = Math.min(r.bottom, H);
      for (let x: Element | null = el.parentElement; x && x !== document.documentElement; x = x.parentElement) {
        const cs = getComputedStyle(x);
        if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
        const rx = x.getBoundingClientRect();
        if (cs.overflowX !== 'visible') { L = Math.max(L, rx.left); R = Math.min(R, rx.right); }
        if (cs.overflowY !== 'visible') { T = Math.max(T, rx.top); B = Math.min(B, rx.bottom); }
      }
      return R - L > 0.5 && B - T > 0.5 ? new DOMRect(L, T, R - L, B - T) : null;
    };
    for (const r of rects) { const v = recorte(r); if (v) rangos.push({ el, r: v, t: s.slice(0, 40), fijo: esFijo }); }
    const union = rg.getBoundingClientRect();
    let motivo = '';
    // Por eje: lo que queda fuera de un contenedor DESPLAZABLE (auto/scroll) se alcanza desplazando; no es recorte.
    // Un recorte de ≤ 2 px es el interlineado, no la letra.
    const corta = (v: string) => v === 'hidden' || v === 'clip';
    const desplaza = (v: string) => v === 'auto' || v === 'scroll';
    let xLibre = true, yLibre = true, enTira = false;
    for (let x: Element | null = el; x && x !== document.body; x = x.parentElement) {
      const cs = getComputedStyle(x);
      const rx = x.getBoundingClientRect();
      if (xLibre && corta(cs.overflowX) && (union.right > rx.right + 2 || union.left < rx.left - 2)) { motivo = `cortado a lo ancho por ${de(x)}`; break; }
      if (yLibre && corta(cs.overflowY) && rx.height > 0 && (union.bottom > rx.bottom + 2 || union.top < rx.top - 2)) { motivo = `cortado a lo alto por ${de(x)} (${Math.round(Math.max(union.bottom - rx.bottom, rx.top - union.top))} px)`; break; }
      if (desplaza(cs.overflowX)) { xLibre = false; enTira = true; }
      if (desplaza(cs.overflowY)) yLibre = false;
    }
    if (!motivo && !enTira && (union.right > W + 1 || union.left < -1)) motivo = `sale de la pantalla (x ${Math.round(union.left)}–${Math.round(union.right)})`;
    if (!motivo && enTira && (union.right > W + 1 || union.left < -1)) tiras.push(`«${s.slice(0, 30)}» (x ${Math.round(union.left)}–${Math.round(union.right)})`);
    if (!motivo) {
      const cs = getComputedStyle(el);
      if (cs.textOverflow === 'ellipsis' && (el as HTMLElement).scrollWidth > (el as HTMLElement).clientWidth + 1) motivo = 'puntos suspensivos (text-overflow)';
    }
    if (motivo) recortados.push(`«${s.slice(0, 50)}» ${motivo}`);
  }

  // 3b · Texto encimado: dos renglones de texto de elementos distintos (ninguno contiene al otro) que se pisan más de
  //      3 px en los dos ejes. Lo fijo (barras) contra lo que se desplaza bajo ellas no cuenta: eso es desplazamiento.
  const encimados: string[] = [];
  for (let i = 0; i < rangos.length; i++) {
    for (let j = i + 1; j < rangos.length; j++) {
      const a = rangos[i]; const b = rangos[j];
      if (a.el === b.el || a.el.contains(b.el) || b.el.contains(a.el) || a.fijo !== b.fijo) continue;
      const dx = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
      const dy = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      if (dx > 3 && dy > 3) encimados.push(`«${a.t}» sobre «${b.t}» (${Math.round(dx)}×${Math.round(dy)} px @y=${Math.round(a.r.top + window.scrollY)})`);
    }
  }

  return {
    innerWidth: W,
    innerHeight: H,
    scrollWidth: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
    culpablesDeAncho: culpables.slice(0, 12),
    chicos: [...new Set(chicos)],
    recortados: [...new Set(recortados)],
    tiras: [...new Set(tiras)],
    encimados: [...new Set(encimados)].slice(0, 20),
    puntero: matchMedia('(pointer: coarse)').matches ? 'coarse' : 'fine',
  };
}

/** Defectos inyectados a propósito (prueba negativa), uno por clase de medición. */
async function inyectar(page: Page): Promise<void> {
  if (!ROMPER.size) return;
  await page.evaluate((r: string[]) => {
    const todo = r.includes('todo');
    const k = (x: string) => todo || r.includes(x);
    if (document.getElementById('romper-inyectado')) return;
    const caja = document.createElement('div');
    caja.id = 'romper-inyectado';
    caja.style.cssText = 'position:relative;';
    if (k('ancho')) { const d = document.createElement('div'); d.style.cssText = 'width:150vw;height:4px;background:red;'; caja.appendChild(d); }
    if (k('tactil')) { const b = document.createElement('button'); b.textContent = 'x'; b.style.cssText = 'width:20px;height:20px;padding:0;'; caja.appendChild(b); }
    if (k('recorte')) { const d = document.createElement('div'); d.style.cssText = 'width:60px;overflow:hidden;white-space:nowrap;'; d.textContent = 'Texto largo que no cabe en sesenta pixeles'; caja.appendChild(d); }
    if (k('encimado')) {
      const d = document.createElement('div'); d.style.cssText = 'position:relative;height:30px;';
      d.innerHTML = '<span style="position:absolute;left:0;top:0">Encimado uno</span><span style="position:absolute;left:4px;top:2px">Encimado dos</span>';
      caja.appendChild(d);
    }
    if (k('teorico')) {
      const d = document.createElement('p'); d.textContent = 'Teórico: 120 PZA · Existencia 45'; caja.appendChild(d);
      // Y una lectura de teórico: la contesta el servidor falso en el navegador (GET a /api), no sale a la red.
      void fetch('/api/commercial/inventory/counts/romper/trece/teorico').catch(() => undefined);
    }
    const destino = document.querySelector('.rc-page, .t13, .surf-page') || document.body;
    destino.prepend(caja);
  }, [...ROMPER]);
}

let consecutivo = 0;
async function capturar(page: Page, v: Vista, paso: string, completa = false): Promise<string> {
  const n = String(++consecutivo).padStart(2, '0');
  const base = `${SALIDA}/${v.nombre}/${n}-${paso.replace(/[^a-z0-9áéíóúñ]+/gi, '-').toLowerCase().slice(0, 60)}`;
  if (!completa) { await page.screenshot({ path: `${base}.png` }); return `${base}.png`; }
  // «Completa»: la cáscara de la suite fija el documento al alto de la pantalla y desplaza un panel interior, así que
  // fullPage no ve más abajo. Se baja el panel por tramos y se toma una captura de cada uno.
  const tramos = await page.evaluate(() => {
    const p = Array.from(document.querySelectorAll('section.pane, main, [class*="overflow-y-auto"]')).find((x) => (x as HTMLElement).scrollHeight > (x as HTMLElement).clientHeight + 4) as HTMLElement | undefined;
    if (!p) return 1;
    (window as unknown as { __pane: HTMLElement }).__pane = p;
    return Math.min(6, Math.ceil(p.scrollHeight / Math.max(1, p.clientHeight - 60)));
  });
  const inicio = await page.evaluate(() => (window as unknown as { __pane?: HTMLElement }).__pane?.scrollTop ?? 0);
  for (let i = 0; i < tramos; i++) {
    await page.evaluate((k) => { const p = (window as unknown as { __pane?: HTMLElement }).__pane; if (p) p.scrollTop = k * (p.clientHeight - 60); }, i);
    await page.waitForTimeout(120);
    await page.screenshot({ path: `${base}-tramo${i + 1}.png` });
  }
  await page.evaluate((y) => { const p = (window as unknown as { __pane?: HTMLElement }).__pane; if (p) p.scrollTop = y; }, inicio);
  return `${base}-tramo1..${tramos}.png`;
}

/**
 * Mide la pantalla tal como está (TODO el documento, no sólo la primera vista) y afirma 1, 2 y 3. `tolerarChicos`
 * excluye por regex controles que no son de la pantalla bajo prueba (la cáscara de la suite se mide aparte).
 */
async function medir(page: Page, v: Vista, paso: string, opts: { completa?: boolean } = {}): Promise<Medida> {
  await inyectar(page);
  const m = await page.evaluate(medirEnLaPagina);
  const captura = await capturar(page, v, paso, opts.completa);
  const medida: Medida = { vista: v.nombre, paso, ...m, captura };
  BITACORA.push(medida);
  expect.soft(m.scrollWidth, `[${v.nombre}] ${paso}: scroll horizontal (scrollWidth ${m.scrollWidth} > innerWidth ${m.innerWidth}); culpables: ${m.culpablesDeAncho.join(' | ')}`).toBeLessThanOrEqual(m.innerWidth);
  expect.soft(m.culpablesDeAncho, `[${v.nombre}] ${paso}: contenido que sale del ancho de la pantalla (cortado o con scroll)`).toEqual([]);
  expect.soft(m.chicos.filter((c) => !c.startsWith('CÁSCARA')), `[${v.nombre}] ${paso}: accionables DE LA PANTALLA bajo 44×44 px`).toEqual([]);
  expect.soft(m.chicos.filter((c) => c.startsWith('CÁSCARA')), `[${v.nombre}] ${paso}: accionables DE LA CÁSCARA (barra de arriba, migas, barra de abajo) bajo 44×44 px`).toEqual([]);
  expect.soft(m.recortados, `[${v.nombre}] ${paso}: texto recortado`).toEqual([]);
  expect.soft(m.encimados, `[${v.nombre}] ${paso}: texto encimado`).toEqual([]);
  return medida;
}

/** ¿Está el control entero dentro de la pantalla y es lo que recibe el toque en su centro (nada lo tapa)? */
async function alcanzable(loc: Locator): Promise<{ ok: boolean; detalle: string }> {
  return loc.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const H = window.innerHeight; const W = window.innerWidth;
    const dentro = r.top >= -1 && r.bottom <= H + 1 && r.left >= -1 && r.right <= W + 1 && r.height > 0;
    const enc = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    const libre = !!enc && (enc === el || el.contains(enc) || enc.contains(el));
    const tapa = enc && !libre ? `${enc.tagName.toLowerCase()}.${String((enc as HTMLElement).className).split(/\s+/)[0]} «${((enc as HTMLElement).innerText || '').replace(/\s+/g, ' ').trim().slice(0, 30)}»` : '';
    return { ok: dentro && libre, detalle: `y ${Math.round(r.top)}–${Math.round(r.bottom)} de ${H}${dentro ? '' : ' (FUERA de la vista)'}${libre ? '' : `; lo tapa ${tapa}`}` };
  });
}

/**
 * El teclado: enfoca el campo con un toque, encoge el alto lo que mide un teclado, deja que el navegador lleve el campo a
 * la vista (lo que hace Chrome al abrir el teclado) y afirma que el campo y el botón principal se ven y se pueden tocar
 * SIN desplazar. Después restaura el alto.
 */
async function conTeclado(page: Page, v: Vista, paso: string, campo: Locator, principal: Locator, rotulo: string): Promise<string> {
  await campo.tap();
  await page.setViewportSize({ width: v.width, height: v.height - v.teclado });
  await page.waitForTimeout(250);
  const centrado = await campo.evaluate((el) => {
    const r = el.getBoundingClientRect();
    if (r.top >= 0 && r.bottom <= window.innerHeight) return false;
    el.scrollIntoView({ block: 'center', inline: 'nearest' });
    return true;
  });
  await page.waitForTimeout(150);
  if (rompe('teclado')) await principal.evaluate((el) => { (el as HTMLElement).style.position = 'relative'; (el as HTMLElement).style.top = '3000px'; });
  const c = await alcanzable(campo);
  const p = await alcanzable(principal);
  const enfocado = await campo.evaluate((el) => el === document.activeElement);
  const captura = await capturar(page, v, `${paso}-teclado`);
  BITACORA.push({ vista: v.nombre, paso: `${paso} [teclado ${v.width}×${v.height - v.teclado}${centrado ? ', el navegador centró el campo' : ', el campo ya estaba a la vista: no se desplazó'}] campo: ${c.detalle} · ${rotulo}: ${p.detalle} · foco ${enfocado}`, innerWidth: v.width, innerHeight: v.height - v.teclado, scrollWidth: 0, culpablesDeAncho: [], chicos: [], recortados: [], encimados: [], puntero: '', captura });
  expect.soft(c.ok, `[${v.nombre}] ${paso} con teclado: el campo enfocado no se ve — ${c.detalle}`).toBe(true);
  expect.soft(p.ok, `[${v.nombre}] ${paso} con teclado: «${rotulo}» no se alcanza sin desplazar — ${p.detalle}`).toBe(true);
  if (rompe('teclado')) await principal.evaluate((el) => { (el as HTMLElement).style.position = ''; (el as HTMLElement).style.top = ''; });
  await page.setViewportSize({ width: v.width, height: v.height });
  await page.waitForTimeout(150);
  return captura;
}

/** Un diálogo u hoja: cabe en la pantalla, su confirmar se ve y se puede tocar, su cerrar mide un dedo. */
async function medirDialogo(page: Page, v: Vista, paso: string, caja: Locator, confirmar: Locator | null, cerrarCtl: Locator | null) {
  if (rompe('dialogo')) await caja.evaluate((el) => { (el as HTMLElement).style.width = '200vw'; });
  const r = await caja.boundingBox();
  const W = v.width; const H = (page.viewportSize()?.height ?? v.height);
  const cabe = !!r && r.x >= -1 && r.y >= -1 && r.x + r.width <= W + 1 && r.y + r.height <= H + 1;
  const conf = confirmar ? await alcanzable(confirmar) : { ok: true, detalle: '(sin confirmar)' };
  const cbb = cerrarCtl ? await cerrarCtl.boundingBox() : null;
  const cerrarOk = !cerrarCtl || (!!cbb && cbb.width >= 44 && cbb.height >= 44);
  const captura = await capturar(page, v, paso);
  BITACORA.push({ vista: v.nombre, paso: `${paso} [diálogo] caja ${r ? `${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}×${Math.round(r.height)}` : 'sin caja'} · confirmar: ${conf.detalle} · cerrar: ${cbb ? `${Math.round(cbb.width)}×${Math.round(cbb.height)}` : 'n/a'}`, innerWidth: W, innerHeight: H, scrollWidth: 0, culpablesDeAncho: [], chicos: [], recortados: [], encimados: [], puntero: '', captura });
  expect.soft(cabe, `[${v.nombre}] ${paso}: el diálogo no cabe en ${W}×${H} (${JSON.stringify(r)})`).toBe(true);
  expect.soft(conf.ok, `[${v.nombre}] ${paso}: el botón de confirmar no queda a la vista — ${conf.detalle}`).toBe(true);
  expect.soft(cerrarOk, `[${v.nombre}] ${paso}: el control para cerrar mide ${cbb ? `${Math.round(cbb.width)}×${Math.round(cbb.height)}` : 'nada'} (< 44×44)`).toBe(true);
  if (rompe('dialogo')) await caja.evaluate((el) => { (el as HTMLElement).style.width = ''; });
}

function guardar(v: Vista, quien: string) {
  mkdirSync(`${SALIDA}/${v.nombre}`, { recursive: true });
  writeFileSync(`${SALIDA}/${v.nombre}/${quien}.json`, JSON.stringify(BITACORA.filter((m) => m.vista === v.nombre), null, 2));
}

async function vigilar(page: Page): Promise<string[]> {
  const fallos: string[] = [];
  page.on('pageerror', (e) => fallos.push(`pageerror: ${String(e?.message ?? e).slice(0, 300)}`));
  await page.route('**/socket.io/**', (r) => r.abort('blockedbyclient'));
  await page.routeWebSocket(/.*/, () => undefined);
  return fallos;
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
// (a) El recontador: el piso simulado (formas de `trece-mas-trece.api.ts`; mensajes literales de recuento13.service.ts)
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
const BASE = '/api/commercial/inventory/counts';
const FOLIO_R = '00000000-0000-4000-8000-000000000313';
const FOLIO_R2 = '00000000-0000-4000-8000-000000000314';
type Lugar = { id: string; codigo: string | null };
const lugar = (codigo: string): Lugar => ({ id: `id-${codigo}`, codigo });
const prod = (n: number, nombre: string, sku: string, unidad: string | null) => ({ item_id: `item-${n}`, product_id: `prod-${n}`, sku, nombre, unidad });
const tarea = (id: string, t: Record<string, unknown>) => ({
  tarea_id: `00000000-0000-4000-8000-00000000${id}`,
  producto: null, anaquel: null, nivel: null, donde_se_anoto: [], donde_lo_vio_el_barrido: [], niveles: [], tomada_desde: new Date().toISOString(),
  ...t,
}) as { tarea_id: string; pide: string; niveles: Lugar[]; [k: string]: unknown };
/** El nombre más largo plausible (de la ficha S2): es el que empuja el campo y «Listo» hacia abajo. */
const LARGO = tarea('0101', { tipo: 'dirigido', pide: 'cantidad', producto: prod(8, 'Paleta de caramelo macizo con chile enchilado sabor mango, bolsa con 40 piezas de 12 g', 'PRB-008-LARGO', 'PZA'), donde_se_anoto: [lugar('BA01'), lugar('BA04'), lugar('BA10')], donde_lo_vio_el_barrido: [lugar('BA14')] });
const BUSQ = tarea('0102', { tipo: 'busqueda', pide: 'encontrado', producto: prod(2, 'Galleta de prueba surtida', 'PRB-002', 'CJA') });
const BARR = tarea('0103', { tipo: 'barrido', pide: 'vistos', anaquel: lugar('BA09'), niveles: ['BA091', 'BA092', 'BA093', 'BA094', 'BA095', 'BA096'].map(lugar) });
const cand = (n: number, nombre: string, sku: string) => ({
  product_id: `prod-b${n}`, nombre, marca: null, sku, barcode: `75010000000${n}`, presentaciones: [{ unidad: 'PZA', factor: 1, es_nativa: true }, { unidad: 'CJA', factor: 24, es_nativa: false }], en_este_anaquel: n % 2 === 0, por: 'nombre',
});
const BUSQUEDAS: Record<string, unknown[]> = {
  galleta: [cand(11, 'Galleta de prueba con chispas de chocolate y relleno sabor vainilla 30 g', 'PRB-011'), cand(12, 'Galleta de prueba rellena fresa 40 g', 'PRB-012'), cand(16, 'Galleta de prueba María 170 g', 'PRB-016')],
};

class Piso {
  fila: ReturnType<typeof tarea>[];
  actual: ReturnType<typeof tarea> | null = null;
  hechas: unknown[] = [];
  constructor(fila: ReturnType<typeof tarea>[]) { this.fila = [...fila]; }
  siguienteCuerpo() {
    if (this.actual) return { estado: 'ya_era_tuya', tarea: this.actual, motivo: null, rechazos: {} };
    const t = this.fila.shift();
    if (t) { this.actual = t; return { estado: 'asignada', tarea: t, motivo: null, rechazos: {} }; }
    // Copia literal de `motivoSinTareas` con 2 ajenas (recuento13.service.ts).
    return { estado: 'sin_tareas', tarea: null, motivo: 'Quedan 2 recuento(s) y ninguno puede ser tuyo (1: el tercer conteo lo hace un supervisor del folio; 1: viste el teórico de ese producto: ya no puedes recontarlo (regla 6)).', rechazos: { NO_ES_SUPERVISOR: 1, RECONTADOR_VIO_EL_TEORICO: 1 } };
  }
  hacer(id: string, dto: unknown) {
    if (!this.actual || this.actual.tarea_id !== id) return { status: 409, body: { statusCode: 409, code: 'TAREA_NO_ES_TUYA', message: 'Esa tarea no está tomada por ti.' } };
    const t = this.actual;
    this.hechas.push(dto);
    this.actual = null;
    return { status: 200, body: { hecho: { tarea_id: id, tipo: t['tipo'] }, motor: 'al_dia', siguiente: this.siguienteCuerpo() } };
  }
  soltar(id: string) {
    if (!this.actual || this.actual.tarea_id !== id) return { status: 409, body: { statusCode: 409, code: 'TAREA_NO_TOMADA', message: 'Esa tarea no está tomada por nadie.' } };
    this.fila.unshift(this.actual);
    this.actual = null;
    return { status: 200, body: { soltada: true, tarea_id: id } };
  }
}

const RECONTADOR: Persona = {
  nombre: 'Recontador de fuera', username: 'prueba.recontador', role_name: 'promotor', permissions: {},
  porque: 'recuenta sin ninguna llave del módulo: la llave es la asignación en el folio (O12).',
};

async function montarRecuento(page: Page, piso: Piso): Promise<Bitacora> {
  const b = await prepararSesion(page, { persona: RECONTADOR });
  const json = (route: Route, r: { status: number; body: unknown }) => route.fulfill({ status: r.status, contentType: 'application/json', body: JSON.stringify(r.body) });
  // Registrada DESPUÉS del atrapa-todo: se evalúa primero. Contesta en el navegador; nada sale a la red.
  await page.route(`**${BASE}/**`, async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const p = u.pathname;
    if (p === `${BASE}/trece/mios`) {
      return json(route, { status: 200, body: [
        { id: FOLIO_R, folio: 'INV-2026-00313', status: 'counting', sucursal: 'La Piedad Abastos', es_prueba: false, papeles: ['recounter'] },
        { id: FOLIO_R2, folio: 'INV-2026-00314', status: 'counting', sucursal: 'Morelia Madero (32)', es_prueba: true, papeles: ['recounter'] },
      ] });
    }
    if (/\/trece\/recuento\/siguiente$/.test(p)) return json(route, { status: 200, body: piso.siguienteCuerpo() });
    let m = p.match(/\/trece\/recuento\/([^/]+)\/hacer$/);
    if (m) return json(route, piso.hacer(m[1], JSON.parse(req.postData() || '{}')));
    m = p.match(/\/trece\/recuento\/([^/]+)\/soltar$/);
    if (m) return json(route, piso.soltar(m[1]));
    if (p.endsWith('/products/search')) {
      const q = (u.searchParams.get('q') || '').trim().toLowerCase();
      const productos = BUSQUEDAS[q] ?? [];
      return json(route, { status: 200, body: { q, aisle_id: u.searchParams.get('aisle_id'), modo: 'busqueda', productos, total: productos.length, total_es_minimo: false, aproximado: false, sugerencia: null, en_el_anaquel: null } });
    }
    return route.fallback();
  });
  return b;
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
// (b) El supervisor: panel 13+13 (formas de `Estado13` e `InventoryRackBoard`, como `ea-recorrido-s3-panel.e2e.ts`)
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
const FOLIO_S = '00000000-0000-4000-8000-0000000013b5';
const YO = JSON.parse(Buffer.from(tokenDe(SUPERVISOR).split('.')[1], 'base64').toString('utf8')).sub as string;
const hace = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const uuid = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** Media mañana del 13+13: es el estado con MÁS piezas a la vez (tercer conteo, tomadas viejas, anaqueles callados). */
const ESTADO = {
  folio: { id: FOLIO_S, folio: 'INV-2026-00013', status: 'counting', sucursal: 'La Piedad Abastos', es_prueba: false },
  pausa: null,
  acta: {
    cumple: false,
    exactitud: { medida: false, inferior: null, verificados: 0, sin_verificar: 0, universo: 0, muestra: { aciertos: 0, revisados: 0 } },
    condiciones: [
      { numero: 1, nombre: 'Todos los anaqueles cerrados', medida: true, cumple: false, detalle: 'abiertos: BA08, BA09, BA10, BA11, BA12' },
      { numero: 2, nombre: 'Recuentos, búsquedas y terceros conteos resueltos', medida: false, cumple: false, detalle: 'no se puede medir con anaqueles abiertos' },
      { numero: 3, nombre: 'Exactitud del inventario, límite inferior ≥ 95 %', medida: false, cumple: false, detalle: 'sin muestra revisada: no medida' },
      { numero: 4, nombre: 'Nadie escalado con recuento pendiente', medida: false, cumple: false, detalle: 'sin veredicto de muestra: Ana Contadora, Beto Contador, Fito Contador' },
      { numero: 5, nombre: 'Barrido hecho', medida: false, cumple: false, detalle: '0 de 1 barridos hechos' },
    ],
  },
  veredictos: [
    { user_id: 'c-ana', nombre: 'Ana Contadora', ronda: 1, errores: 0, veredicto: 'en_curso' },
    { user_id: 'c-beto', nombre: 'Beto Contador', ronda: 2, errores: 1, veredicto: 'en_curso' },
    { user_id: 'c-elsa', nombre: 'Elsa Contadora', ronda: 1, errores: 0, veredicto: 'aprobado' },
  ],
  tareas: [
    { tipo: 'barrido', pendiente: 1, tomada: 0, hecha: 0, cancelada: 0 },
    { tipo: 'dirigido', pendiente: 3, tomada: 1, hecha: 4, cancelada: 0 },
    { tipo: 'muestra', pendiente: 8, tomada: 1, hecha: 12, cancelada: 0 },
    { tipo: 'tercer_conteo', pendiente: 1, tomada: 0, hecha: 0, cancelada: 0 },
  ],
  tomadas: [
    { tarea_id: 't-carla', tipo: 'dirigido', user_id: 'r-carla', nombre: 'Carla Guadalupe Hernández Villaseñor', desde: hace(32) },
    { tarea_id: 't-dario', tipo: 'muestra', user_id: 'r-dario', nombre: 'Dario Recontador', desde: hace(18) },
  ],
  contadores: [
    { user_id: 'c-ana', nombre: 'Ana Contadora', termino: null },
    { user_id: 'c-beto', nombre: 'Beto Contador', termino: null },
    { user_id: 'c-elsa', nombre: 'Elsa Contadora', termino: hace(50) },
    { user_id: 'c-fito', nombre: 'Fito Contador', termino: null },
  ],
  recontadores: [{ user_id: 'r-carla', nombre: 'Carla Guadalupe Hernández Villaseñor' }, { user_id: 'r-dario', nombre: 'Dario Recontador' }],
  supervisores: [{ user_id: YO, nombre: 'Supervisor de prueba' }],
  motor: { al_dia: true, faltan: 0, sobran: 0 },
  inconsistencias: [], no_modelado: [], capturas_vs_count_1: { renglones: 0, no_cuadran: [] },
};
const rack = (i: number, code: string, status: 'free' | 'taken' | 'done', holder?: string, silencio?: number | null, tomado = 30) => ({
  aisle_id: uuid(100 + i), code, name: null, pass: 1, status, walk_sequence: i + 1,
  holder: holder ? { user_id: `h-${holder}`, name: holder } : null,
  taken_at: status === 'taken' ? hace(tomado) : null, minutos_tomado: status === 'taken' ? tomado : null,
  finished_at: status === 'done' ? hace(60) : null, released_at: null, release_reason: null, personas: holder ? 1 : 0,
  productos_capturados: status === 'free' ? 0 : 12, ultima_captura: silencio == null ? null : hace(silencio),
  minutos_sin_capturar: silencio ?? null, closed_empty: status === 'done' ? false : null,
});
const TABLERO = {
  folio: 'INV-2026-00013', status: 'counting', current_pass: 1, blind_double_count: false, sin_orden_de_recorrido: false,
  racks: [
    ...Array.from({ length: 7 }, (_, i) => rack(i, `BA0${i + 1}`, 'done')),
    rack(7, 'BA08', 'taken', 'Ana Contadora', 2, 40),
    rack(8, 'BA09', 'taken', 'Fito Contador', 27, 55),
    rack(9, 'BA10', 'taken', 'Beto Contador', null, 6),
    rack(10, 'BA11', 'free'),
    rack(11, 'BA12', 'free'),
  ],
  resumen: { libres: 2, tomados: 3, terminados: 7 },
};
const BUSQUEDA_PANEL = {
  q: 'mazapan', aisle_id: null, modo: 'busqueda', total: 2, total_es_minimo: false, aproximado: false, sugerencia: null, en_el_anaquel: null,
  productos: [
    { product_id: uuid(501), nombre: 'MAZAPAN CHICO 30 PZ', marca: null, sku: '10234', barcode: null, presentaciones: [{ unidad: 'PZA', factor: 1, es_nativa: true }], en_este_anaquel: false, por: 'nombre' },
    { product_id: uuid(502), nombre: 'MAZAPAN GRANDE 16 PZ', marca: null, sku: '10235', barcode: null, presentaciones: [{ unidad: 'PZA', factor: 1, es_nativa: true }], en_este_anaquel: false, por: 'nombre' },
  ],
};
/** El 13+13 en la lista de folios (forma de `listCounts` + `method`). */
const TRECE_FILA = {
  ...F.VIVO, id: FOLIO_S, folio: 'INV-2026-00013', warehouse_id: '88888888-8888-8888-8888-888888888888', warehouse_code: '02',
  warehouse_name: 'La Piedad Abastos', method: 'trece_mas_trece', blind_double_count: false, current_pass: 1, es_prueba: false,
  items_total: 1500, items_counted: 610,
};

async function montarSupervisor(page: Page): Promise<Bitacora> {
  const b = await prepararSesion(page, {
    persona: SUPERVISOR,
    mocks: [
      { cuando: /\/commercial\/inventory\/counts(\?|$)/, cuerpo: [TRECE_FILA, F.ABANDONADO, F.SIN_CONTEOS, F.CANCELADO] },
      { cuando: '/commercial/warehouses', cuerpo: F.ALMACENES },
    ],
  });
  // ⛔ Sólo GET. Lo demás cae al atrapa-todo, que lo bloquea y lo anota como escritura.
  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const url = req.url();
    if (req.method() !== 'GET') return route.fallback();
    const ok = (cuerpo: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(cuerpo) });
    if (url.includes(`/counts/${FOLIO_S}/trece/estado`)) return ok(ESTADO);
    if (url.includes(`/counts/${FOLIO_S}/rack/board`)) return ok(TABLERO);
    if (url.includes(`/counts/${FOLIO_S}/assignments`)) return ok([]);
    if (url.includes(`/counts/${FOLIO_S}/products/search`)) return ok(BUSQUEDA_PANEL);
    return route.fallback();
  });
  return b;
}

/**
 * ⛔ Regla de negocio: la hoja del supervisor NO muestra teórico ni existencias. Se afirma en dos lados:
 *  - lo PINTADO: ningún texto visible con un número de teórico/existencia/esperado/stock;
 *  - lo PEDIDO: ninguna lectura a la API de teórico, existencia o stock (lo que no se pide no se puede pintar).
 * El rótulo del desplegable «Ver el teórico de un producto» y su aviso son texto, no un teórico: se permiten.
 */
async function sinTeorico(page: Page, b: Bitacora, v: Vista, paso: string) {
  const vistos = await page.evaluate(() => {
    const out: string[] = [];
    const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = tw.nextNode(); n; n = tw.nextNode()) {
      const el = n.parentElement;
      if (!el) continue;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (r.width === 0 || r.height === 0 || cs.visibility === 'hidden' || cs.display === 'none') continue;
      // Un `<details>` cerrado no pinta su contenido (salvo el summary).
      const det = el.closest('details');
      if (det && !(det as HTMLDetailsElement).open && !el.closest('summary')) continue;
      out.push((el.closest('li, p, div, td, span') as HTMLElement | null)?.innerText?.replace(/\s+/g, ' ').trim() || '');
    }
    return [...new Set(out)];
  });
  const NUMERO_DE_TEORICO = /(te[oó]ric[oa]s?|existencias?|esperad[oa]s?|stock|en sistema|kepler dice)\b[^.\n]{0,25}\d/i;
  const pintados = vistos.filter((t) => NUMERO_DE_TEORICO.test(t));
  const pedidos = b.todas.filter((u) => /\/(teorico|theoretical|stock|existencia|existencias|on-hand|kardex|expected)(\/|\?|$)/i.test(u.replace(/^\w+ /, '')));
  BITACORA.push({ vista: v.nombre, paso: `${paso} [teórico] pintados=${JSON.stringify(pintados)} pedidos=${JSON.stringify(pedidos)}`, innerWidth: 0, innerHeight: 0, scrollWidth: 0, culpablesDeAncho: [], chicos: [], recortados: [], encimados: [], puntero: '', captura: '' });
  expect.soft(pintados, `[${v.nombre}] ${paso}: ⛔ la hoja del supervisor pinta teórico/existencias`).toEqual([]);
  expect.soft(pedidos, `[${v.nombre}] ${paso}: ⛔ la hoja del supervisor pidió teórico/existencias a la API`).toEqual([]);
}

/** Tablas: desborde y columna clave. Con `.dt-stack` la tabla se apila en tarjetas: entonces se mide la tarjeta. */
async function medirTablas(page: Page, v: Vista, paso: string, clave: string) {
  // Las celdas corridas 800 px a la derecha: la columna clave y las demás quedan fuera de la vista.
  const estiloRoto = rompe('tabla') ? await page.addStyleTag({ content: 'table tbody td { position: relative !important; left: 800px !important; }' }) : null;
  const t = await page.evaluate((claveTxt) => {
    const W = window.innerWidth;
    return Array.from(document.querySelectorAll('table')).filter((x) => x.getBoundingClientRect().height > 0).map((tab) => {
      const r = tab.getBoundingClientRect();
      let cont: HTMLElement | null = tab.parentElement;
      while (cont && !['auto', 'scroll'].includes(getComputedStyle(cont).overflowX)) cont = cont.parentElement;
      const thead = tab.querySelector('thead');
      const cabezaVisible = !!thead && thead.getBoundingClientRect().height > 0 && getComputedStyle(thead).display !== 'none';
      const ths = Array.from(tab.querySelectorAll('thead th')).map((x) => (x as HTMLElement).innerText.trim());
      const idx = ths.findIndex((x) => x === claveTxt);
      const filas = Array.from(tab.querySelectorAll('tbody tr')).filter((x) => x.getBoundingClientRect().height > 0);
      const celdas = filas.map((f) => {
        const c = (f.querySelector(`td[data-label="${claveTxt}"]`) as HTMLElement | null) || (idx >= 0 ? f.children[idx] as HTMLElement : null);
        if (!c) return { txt: '(sin celda)', dentro: false, fs: 0 };
        const cr = c.getBoundingClientRect();
        return { txt: c.innerText.trim().slice(0, 30), dentro: cr.left >= -1 && cr.right <= W + 1 && cr.width > 0, fs: parseFloat(getComputedStyle(c).fontSize) };
      });
      // ¿Hay columnas que se salen del ancho visible (y obligan a desplazar la tabla)?
      const fuera = Array.from(tab.querySelectorAll('tbody tr:first-child > td')).filter((c) => {
        const cr = c.getBoundingClientRect();
        return cr.width > 0 && cr.right > W + 1;
      }).map((c) => (c as HTMLElement).getAttribute('data-label') || (c as HTMLElement).innerText.trim().slice(0, 20));
      return {
        ancho: Math.round(r.width), derecha: Math.round(r.right), W,
        conScrollPropio: !!cont, scrollDelContenedor: cont ? `${cont.scrollWidth}/${cont.clientWidth}` : null,
        apilada: !cabezaVisible, columnas: ths, celdasClave: celdas, columnasFuera: fuera,
      };
    });
  }, clave);
  const captura = await capturar(page, v, `${paso}-tabla`, true);
  BITACORA.push({ vista: v.nombre, paso: `${paso} [tablas] ${JSON.stringify(t)}`, innerWidth: v.width, innerHeight: v.height, scrollWidth: 0, culpablesDeAncho: [], chicos: [], recortados: [], encimados: [], puntero: '', captura });
  expect.soft(t.length, `[${v.nombre}] ${paso}: no hay tabla que medir`).toBeGreaterThan(0);
  for (const tab of t) {
    expect.soft(tab.columnasFuera, `[${v.nombre}] ${paso}: columnas fuera del ancho visible (hay que desplazar la tabla)`).toEqual([]);
    expect.soft(tab.celdasClave.filter((c) => !c.dentro), `[${v.nombre}] ${paso}: la columna clave «${clave}» no se ve entera`).toEqual([]);
    expect.soft(tab.celdasClave.filter((c) => c.fs < 12), `[${v.nombre}] ${paso}: la columna clave con letra < 12 px`).toEqual([]);
  }
  if (estiloRoto) await estiloRoto.evaluate((e) => e.remove());
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
// Las pruebas, una tanda por viewport
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
for (const v of VISTAS) {
  test.describe(`${v.nombre}`, () => {
    test.use({ viewport: { width: v.width, height: v.height }, hasTouch: true, isMobile: true });

    test(`(a) recontador: folio, tarea dirigida, búsqueda, barrido, soltar, sin tareas · ${v.nombre}`, async ({ page }) => {
      test.setTimeout(150_000);
      mkdirSync(`${SALIDA}/${v.nombre}`, { recursive: true });
      const fallos = await vigilar(page);
      const piso = new Piso([LARGO, BUSQ, BARR]);
      const b = await montarRecuento(page, piso);
      await page.goto('/almacen/inventory/recuento');

      // 1 · Dos folios: elegir.
      const elegirFolio = page.getByRole('button', { name: /INV-2026-00313/ });
      await expect(elegirFolio).toBeVisible({ timeout: 20_000 });
      await page.waitForTimeout(300);
      await medir(page, v, 'r01 elegir folio');
      await elegirFolio.tap();

      // 2 · Tarea dirigida de nombre largo.
      const campo = page.locator('input.rc-num').first();
      const listo = page.locator('button.rc-listo');
      await expect(page.getByRole('heading', { name: /Paleta de caramelo macizo/ })).toBeVisible();
      await page.waitForTimeout(250);
      await medir(page, v, 'r02 dirigido nombre largo');
      const listoSinTeclado = await alcanzable(listo);
      expect.soft(listoSinTeclado.ok, `[${v.nombre}] r02: «Listo» no se ve en la primera vista — ${listoSinTeclado.detalle}`).toBe(true);
      await conTeclado(page, v, 'r02 dirigido', campo, listo, 'Listo');
      await campo.fill('12');
      await listo.tap();

      // 3 · Búsqueda (encontrado).
      await expect(page.getByRole('heading', { name: 'Galleta de prueba surtida' })).toBeVisible();
      await page.waitForTimeout(250);
      await medir(page, v, 'r03 busqueda');
      await conTeclado(page, v, 'r03 busqueda', campo, listo, 'Listo');
      await campo.fill('0');
      await listo.tap();

      // 4 · Barrido: niveles, buscador, candidatos, cantidad, anotar.
      await expect(page.getByText('Barrido del anaquel', { exact: true })).toBeVisible();
      await page.waitForTimeout(250);
      await medir(page, v, 'r04 barrido llega');
      const buscador = page.locator('input.rc-texto');
      await conTeclado(page, v, 'r04 barrido buscador', buscador, page.getByRole('button', { name: 'Buscar' }), 'Buscar');
      await buscador.fill('galleta');
      await page.getByRole('button', { name: 'Buscar' }).tap();
      await expect(page.locator('button.rc-candidato').first()).toBeVisible();
      await page.waitForTimeout(200);
      await medir(page, v, 'r05 barrido candidatos', { completa: true });
      await page.locator('button.rc-candidato').first().tap();
      const campoVisto = page.locator('.rc-elegido ~ label input.rc-num');
      await expect(campoVisto).toBeVisible();
      await page.waitForTimeout(150);
      await medir(page, v, 'r06 barrido elegido');
      await conTeclado(page, v, 'r06 barrido cantidad', campoVisto, page.getByRole('button', { name: 'Anotar' }), 'Anotar');
      await campoVisto.fill('6');
      await page.getByRole('button', { name: 'Anotar' }).tap();
      await expect(page.locator('.rc-vistos li')).toHaveCount(1);
      await page.waitForTimeout(150);
      await medir(page, v, 'r07 barrido anotado');

      // 5 · «Soltar» con algo anotado: la confirmación (una hoja dentro de la barra).
      await page.getByRole('button', { name: 'Soltar', exact: true }).tap();
      const conf = page.locator('.rc-confirmar');
      await expect(conf).toBeVisible();
      await page.waitForTimeout(150);
      await medir(page, v, 'r08 soltar confirmacion');
      await medirDialogo(page, v, 'r08 soltar confirmacion', conf, page.getByRole('button', { name: 'Sí, soltarla' }), page.getByRole('button', { name: 'No, seguir' }));
      await page.getByRole('button', { name: 'No, seguir' }).tap();
      await expect(conf).toHaveCount(0);

      // 6 · Terminar el barrido → sin tareas, con el motivo.
      await listo.tap();
      await expect(page.getByText(/Quedan 2 recuento/)).toBeVisible();
      await page.waitForTimeout(200);
      await medir(page, v, 'r09 sin tareas');
      const otraVez = await alcanzable(page.locator('button.rc-listo'));
      expect.soft(otraVez.ok, `[${v.nombre}] r09: «Buscar otra vez» no se alcanza — ${otraVez.detalle}`).toBe(true);

      guardar(v, 'recontador');
      console.log(`[${v.nombre}] recontador · fallos de página: ${fallos.join(' | ') || '(ninguno)'} · GET sin simular: ${[...new Set(b.sinSimular.map((u) => u.replace(/\?.*$/, '').replace(/^GET https?:\/\/[^/]+/, '')))].join(' ') || '(ninguno)'}`);
      expect(fallos.filter((f) => f.startsWith('pageerror')), 'excepciones de la página').toEqual([]);
      await expect(page.getByText('Algo falló en esta pantalla')).toHaveCount(0);
      exigirQueNadaEscribio(b);
      expect(piso.hechas.length, 'tres tareas hechas (dirigido, búsqueda, barrido)').toBe(3);
    });

    test(`(b) supervisor: lista de folios y panel del 13+13 (pendientes, acciones, ayuda, teórico) · ${v.nombre}`, async ({ page }) => {
      test.setTimeout(150_000);
      mkdirSync(`${SALIDA}/${v.nombre}`, { recursive: true });
      const fallos = await vigilar(page);
      const b = await montarSupervisor(page);

      // 1 · La lista de folios: la tabla.
      await page.goto('/almacen/inventory/sessions');
      await expect(page.getByText('INV-2026-00013').first()).toBeVisible({ timeout: 20_000 });
      await page.waitForTimeout(400);
      await medir(page, v, 's01 lista de folios');
      await medirTablas(page, v, 's01 lista de folios', 'Folio');
      await sinTeorico(page, b, v, 's01 lista de folios');

      // 2 · El panel del 13+13 (lo que la persona ve al llegar, y la página entera).
      await page.goto(`/almacen/inventory/sessions/${FOLIO_S}/trece`);
      await expect(page.locator('.t13-v-tit')).toContainText(/Contando: \d+ de \d+ anaqueles cerrados/, { timeout: 20_000 });
      await page.waitForTimeout(600);
      await medir(page, v, 's02 panel primera vista');
      await capturar(page, v, 's02 panel', true);
      await sinTeorico(page, b, v, 's02 panel');
      // Para el supervisor del folio no hay «Detalle del folio» (llevaría al teórico y a un 403).
      expect.soft(await page.getByRole('link', { name: 'Detalle del folio' }).count(), `[${v.nombre}] s02: el supervisor ve «Detalle del folio»`).toBe(0);

      // 3 · El botón principal: «Hacer un tercer conteo» (se mide, no se toca: sale a Recontar con un POST).
      const tercer = page.getByRole('button', { name: /Hacer un tercer conteo/ });
      await expect(tercer).toBeVisible();
      const t3 = await alcanzable(tercer);
      expect.soft(t3.ok, `[${v.nombre}] s02: «Hacer un tercer conteo» no está en la primera vista — ${t3.detalle}`).toBe(true);
      BITACORA.push({ vista: v.nombre, paso: `s02 «Hacer un tercer conteo»: ${t3.detalle}`, innerWidth: v.width, innerHeight: v.height, scrollWidth: 0, culpablesDeAncho: [], chicos: [], recortados: [], encimados: [], puntero: '', captura: '' });

      // 4 · Lo que espera y las tomadas viejas, con «Soltar».
      const soltarTarea = page.getByRole('button', { name: /Soltar la tarea de Carla/ });
      await soltarTarea.scrollIntoViewIfNeeded();
      await page.waitForTimeout(200);
      await medir(page, v, 's03 lo que espera y tomadas');
      const st = await alcanzable(soltarTarea);
      expect.soft(st.ok, `[${v.nombre}] s03: «Soltar» de la tarea vieja tapado — ${st.detalle}`).toBe(true);

      // 5 · Anaqueles: «Soltar» un anaquel → los motivos (una hoja en línea) → «No, déjalo».
      const filaBA09 = page.locator('section[aria-labelledby="t13-anaq"] li', { hasText: 'BA09' });
      await filaBA09.first().scrollIntoViewIfNeeded();
      await page.waitForTimeout(200);
      await medir(page, v, 's04 anaqueles');
      const soltarAnaq = filaBA09.getByRole('button', { name: /Soltar/ });
      const haySoltarAnaquel = (await soltarAnaq.count()) > 0;
      BITACORA.push({ vista: v.nombre, paso: `s04 «Soltar» un anaquel en el bundle de prod: ${haySoltarAnaquel ? 'SÍ' : 'NO EXISTE'}`, innerWidth: 0, innerHeight: 0, scrollWidth: 0, culpablesDeAncho: [], chicos: [], recortados: [], encimados: [], puntero: '', captura: '' });
      if (haySoltarAnaquel) {
        await soltarAnaq.first().tap();
        const motivos = page.locator('.t13-motivos');
        await expect(motivos).toBeVisible();
        await motivos.scrollIntoViewIfNeeded();
        await page.waitForTimeout(200);
        await medir(page, v, 's05 motivos para soltar');
        const primerMotivo = motivos.locator('button').first();
        await medirDialogo(page, v, 's05 motivos para soltar', motivos, primerMotivo, page.getByRole('button', { name: 'No, déjalo' }));
        await page.getByRole('button', { name: 'No, déjalo' }).tap();
        await expect(motivos).toHaveCount(0);
      }

      // 6 · La ayuda (cajón): cabe, y se cierra con un toque (en el teléfono no hay Escape).
      await page.evaluate(() => window.scrollTo(0, 0));
      const ayuda = page.getByRole('button', { name: /Ayuda: Inventario 13\+13/ });
      await ayuda.tap();
      const cajon = page.locator('.p-drawer').first();
      await expect(cajon).toBeVisible();
      await page.waitForTimeout(500);
      const cerrarAyuda = cajon.locator('button[aria-label*="errar" i], button.p-drawer-close-button, .p-drawer-header button').first();
      await medir(page, v, 's06 ayuda abierta');
      await medirDialogo(page, v, 's06 ayuda', cajon, null, cerrarAyuda);
      if (await cerrarAyuda.count()) await cerrarAyuda.tap();
      await page.waitForTimeout(500);
      const sigueAbierta = await cajon.isVisible().catch(() => false);
      expect.soft(sigueAbierta, `[${v.nombre}] s06: la ayuda no se cierra con un toque`).toBe(false);
      if (sigueAbierta) await page.keyboard.press('Escape');

      // 7 · «Ver el teórico de un producto»: abrir, buscar con teclado, primer toque = confirmar (no escribe).
      const teo = page.locator('summary', { hasText: 'Ver el teórico de un producto' });
      await teo.scrollIntoViewIfNeeded();
      await teo.tap();
      const q = page.locator('#t13-q');
      await expect(q).toBeVisible();
      await conTeclado(page, v, 's07 teorico buscar', q, page.getByRole('button', { name: 'Buscar' }), 'Buscar');
      await q.fill('mazapan');
      await page.getByRole('button', { name: 'Buscar' }).tap();
      const ver = page.getByRole('button', { name: 'Ver su teórico' }).first();
      await expect(ver).toBeVisible();
      await ver.scrollIntoViewIfNeeded();
      await page.waitForTimeout(200);
      await medir(page, v, 's08 teorico candidatos');
      await ver.tap();
      const siVerlo = page.getByRole('button', { name: 'Sí, verlo' });
      await expect(siVerlo).toBeVisible();
      const sv = await alcanzable(siVerlo);
      expect.soft(sv.ok, `[${v.nombre}] s08: «Sí, verlo» (confirmar) tapado — ${sv.detalle}`).toBe(true);
      await capturar(page, v, 's08 confirmar ver teorico');
      await sinTeorico(page, b, v, 's08 tras buscar (sin confirmar)');

      guardar(v, 'supervisor');
      console.log(`[${v.nombre}] supervisor · fallos de página: ${fallos.join(' | ') || '(ninguno)'} · escrituras bloqueadas: ${b.escrituras.join(' | ') || '(ninguna)'}`);
      expect(fallos.filter((f) => f.startsWith('pageerror')), 'excepciones de la página').toEqual([]);
      await expect(page.getByText('Algo falló en esta pantalla')).toHaveCount(0);
      exigirQueNadaEscribio(b);
    });
  });
}
