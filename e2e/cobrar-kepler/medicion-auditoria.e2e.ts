import { test, expect, type Page } from '@playwright/test';
import * as fs from 'node:fs';
import { prepararSesion } from '../inventario-fisico/apoyo/servidor-falso';
import type { Persona } from '../inventario-fisico/apoyo/personas';

/**
 * `[MCP.40.4.1]` El INSTRUMENTO de la auditoría de diseño de «Cobrar en Kepler» (skill `auditoria-diseno`, nivel A sobre
 * el bundle de producción con la API simulada). No afirma nada: **mide y escribe** `.resultados/medicion.json`, que es de
 * donde salen las cifras del informe (`docs/IMPLEMENTACION/FASES/FASE_MCP_ANEXO_TK_AUDITORIA_COBRAR_EN_KEPLER_2026-12-07.md`).
 *
 * ⛔ Regla de la skill (§4): todo instrumento arranca con un CONTROL. El de contraste tiene que dar 21.00 y 4.48; si no,
 * la prueba se cae y la medición no vale.
 *
 * Correr:  npx playwright test -c e2e/cobrar-kepler/playwright.config.ts medicion-auditoria
 */

const HOY = new Date().toISOString().slice(0, 10);
const CAJERA: Persona = {
  nombre: 'Cajera con la clave', username: 'prueba.cajera', role_name: 'cajero', warehouse_code: '01',
  permissions: { PREVENTA_GUIAS_GESTIONAR: true, PREVENTA_COBRAR_EN_KEPLER: true }, porque: 'D15',
};
const pedido = (p: Record<string, unknown> = {}) => ({
  order_id: 'o-rev', code: 'PD-2026-03010', customer_name: 'ABARROTES CARMELITA', seller_name: 'Vendedor PH',
  warehouse_name: 'Padre Hidalgo', requested_delivery_date: HOY, lines: 2, total: 1430.39,
  finished: { user_id: 's1', name: 'Juan Surtidor', at: `${HOY}T15:00:00.000Z` }, pick_outcome: 'completo', state: 'revisado',
  reviewed: { user_id: 'c1', name: 'Prueba Cajera', at: `${HOY}T15:20:00.000Z` }, group_code: null, instructions: null, ...p,
});
const previa = (p: Record<string, unknown> = {}) => ({
  order_id: 'o-rev', order_code: 'PD-2026-03010', can_write: true, reasons: [], branch: '01', register: 4,
  opening: { number: 144, opened_on: HOY }, linked_document: null,
  lines: [
    { sku: '44340', description: 'PALETA PAYASO GRANDE', quantity: 48, unit: 'CJA', unit_factor: 24, amount_with_taxes: 1408.75 },
    { sku: '10449', description: 'CHICLE MOTITA', quantity: 3, unit: null, unit_factor: null, amount_with_taxes: 21.64 },
  ],
  total_with_taxes: 1430.39, ...p,
});

async function entrar(page: Page, o: { previa?: unknown; pedido?: unknown; cobroMs?: number } = {}): Promise<{ cobros: string[] }> {
  const ped = o.pedido ?? pedido();
  await prepararSesion(page, {
    persona: CAJERA,
    mocks: [
      { cuando: /\/warehouse\/presale-review(\?|$)/, cuerpo: { today: HOY, pending: 0, truncated: false, scope: 'propios', data: [ped] } },
      { cuando: '/warehouse/presale-review/o-rev', cuerpo: { order: ped, lines: [] } },
      { cuando: '/warehouse/presale/o-rev/kepler-ticket', cuerpo: o.previa ?? previa() },
    ],
    ignorar: [/\/api\/(?!warehouse\/presale)/],
  });
  const cobros: string[] = [];
  await page.route('**/api/warehouse/presale/o-rev/kepler-ticket**', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    cobros.push(route.request().url());
    if (o.cobroMs) await new Promise((r) => setTimeout(r, o.cobroMs));
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'escrito', folio_digital: '01UD1004-0004015', invoice: 'UD1201-0003464', total_with_taxes: 1430.39, reasons: [] }) });
  });
  // Cuenta lo que dicen las regiones vivas, desde antes de que exista la aplicación.
  await page.addInitScript(() => {
    const w = window as unknown as { __vivos: string[] };
    w.__vivos = [];
    const ultimo = new WeakMap<Element, string>();
    new MutationObserver(() => {
      document.querySelectorAll('app-cobrar-kepler [aria-live], app-cobrar-kepler [role=status], app-cobrar-kepler [role=alert]').forEach((el) => {
        const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (t && ultimo.get(el) !== t) { ultimo.set(el, t); w.__vivos.push(`${el.getAttribute('role') || el.getAttribute('aria-live')}: ${t.slice(0, 90)}`); }
      });
    }).observe(document, { subtree: true, childList: true, characterData: true });
  });
  await page.goto('/almacen/pedidos/revision?pedido=o-rev');
  await page.waitForLoadState('networkidle');
  await page.locator('app-cobrar-kepler .ck-veredicto').first().waitFor();
  return { cobros };
}

/** Contraste de TODO texto pintado dentro de `raiz` (color real contra su fondo real), con su control. */
async function contraste(page: Page, raiz: string): Promise<{ control: [number, number]; textos: number; bajos: Array<{ texto: string; ratio: number; px: number; peso: string; fg: string; bg: string }> }> {
  return page.evaluate((sel) => {
    const lin = (c: number) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
    const lum = (r: number[]) => 0.2126 * lin(r[0]) + 0.7152 * lin(r[1]) + 0.0722 * lin(r[2]);
    const ratio = (a: number[], b: number[]) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return +(((x + 0.05) / (y + 0.05)).toFixed(2)); };
    // El navegador normaliza cualquier color a rgb()/rgba() al pintarlo en un canvas: así no se parsea `color(srgb …)` a mano.
    const cv = document.createElement('canvas'); cv.width = cv.height = 1;
    const cx = cv.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
    const rgba = (s: string): number[] => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = s; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
    const sobre = (f: number[], b: number[]) => [0, 1, 2].map((i) => f[i] * f[3] + b[i] * (1 - f[3]));
    const fondo = (el: Element): number[] => {
      const capas: number[][] = [];
      for (let e: Element | null = el; e; e = e.parentElement) { const c = rgba(getComputedStyle(e).backgroundColor); if (c[3] > 0) capas.push(c); if (c[3] === 1) break; }
      let b = [255, 255, 255];
      for (const c of capas.reverse()) b = sobre(c, b);
      return b;
    };
    const out: Array<{ texto: string; ratio: number; px: number; peso: string; fg: string; bg: string }> = [];
    let n = 0;
    const raizEl = document.querySelector(sel);
    if (!raizEl) return { control: [0, 0] as [number, number], textos: 0, bajos: out };
    const tw = document.createTreeWalker(raizEl, NodeFilter.SHOW_TEXT);
    for (let nodo = tw.nextNode(); nodo; nodo = tw.nextNode()) {
      const t = (nodo.textContent || '').replace(/\s+/g, ' ').trim();
      const el = nodo.parentElement as HTMLElement;
      if (!t || !el) continue;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (r.width < 3 || r.height < 3 || cs.visibility === 'hidden') continue;
      n++;
      const bg = fondo(el);
      const fgc = rgba(cs.color);
      const fg = sobre([fgc[0], fgc[1], fgc[2], fgc[3] * Number(cs.opacity || 1)], bg);
      const px = parseFloat(cs.fontSize);
      const grande = px >= 24 || (px >= 18.66 && Number(cs.fontWeight) >= 700);
      const k = ratio(fg, bg);
      if (k < (grande ? 3 : 4.5)) out.push({ texto: t.slice(0, 50), ratio: k, px, peso: cs.fontWeight, fg: fg.map(Math.round).join(','), bg: bg.map(Math.round).join(',') });
    }
    return { control: [ratio([0, 0, 0], [255, 255, 255]), ratio([119, 119, 119], [255, 255, 255])] as [number, number], textos: n, bajos: out };
  }, raiz);
}

const cajas = (page: Page, sel: string) => page.evaluate((s) => Array.from(document.querySelectorAll(s)).filter((e) => (e as HTMLElement).offsetParent !== null).map((e) => {
  const r = e.getBoundingClientRect(); return { texto: (e.textContent || e.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 40), ancho: Math.round(r.width), alto: Math.round(r.height) };
}), sel);

const activo = (page: Page) => page.evaluate(() => { const a = document.activeElement as HTMLElement | null; return a ? `${a.tagName.toLowerCase()}: ${(a.textContent || a.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 40)}` : 'nada'; });

const SALIDA = `${__dirname}/.resultados/medicion.json`;
const informe: Record<string, unknown> = {};
const anotar = (k: string, v: unknown) => { informe[k] = v; };

test.describe.configure({ mode: 'serial' });
test.afterAll(() => { fs.mkdirSync(`${__dirname}/.resultados`, { recursive: true }); fs.writeFileSync(SALIDA, JSON.stringify(informe, null, 1)); });

test('M1 · contraste de lo pintado, en claro y oscuro, en cada estado', async ({ page }) => {
  const r: Record<string, unknown> = {};
  await entrar(page);
  const claro = await contraste(page, 'app-cobrar-kepler');
  expect(claro.control).toEqual([21, 4.48]); // CONTROL del instrumento
  r['listo · claro'] = claro;
  await page.evaluate(() => { document.body.classList.add('theme-monochrome'); document.documentElement.classList.add('theme-monochrome'); });
  await page.waitForTimeout(300);
  r['listo · oscuro'] = await contraste(page, 'app-cobrar-kepler');
  await page.screenshot({ path: `${__dirname}/.resultados/fotos/a1-oscuro.png`, fullPage: true });
  anotar('contraste', r);
  // CONTROL NEGATIVO: un texto gris claro sembrado TIENE que salir en la lista.
  await page.evaluate(() => { const s = document.createElement('span'); s.textContent = 'SEMBRADO'; s.style.color = '#cccccc'; document.querySelector('app-cobrar-kepler .ck-top')?.appendChild(s); document.body.classList.remove('theme-monochrome'); document.documentElement.classList.remove('theme-monochrome'); });
  const sembrado = await contraste(page, 'app-cobrar-kepler');
  expect(sembrado.bajos.some((b) => b.texto === 'SEMBRADO')).toBe(true);
});

test('M1b · contraste en «no se puede», «ya cobrado» y «respuesta perdida»', async ({ page, browser }) => {
  const r: Record<string, unknown> = {};
  await entrar(page, { previa: previa({ can_write: false, reasons: ['La caja 4 no está abierta en Kepler'], opening: null }) });
  r['no se puede'] = await contraste(page, 'app-cobrar-kepler');
  const p2 = await browser.newPage();
  await entrar(p2, { previa: previa({ can_write: false, reasons: ['x'], linked_document: '01UD1004-0004013' }) });
  r['ya cobrado'] = await contraste(p2, 'app-cobrar-kepler');
  await p2.close();
  anotar('contraste_otros', r);
});

test('M2 · el diálogo de confirmación: nombre, foco inicial, trampa, Esc y regreso del foco', async ({ page }) => {
  const { cobros } = await entrar(page);
  const boton = page.locator('app-cobrar-kepler').getByRole('button', { name: /^Cobrar en Kepler/ });
  await boton.focus();
  await page.keyboard.press('Enter'); // se abre con teclado
  const dlg = page.locator('.p-confirmdialog');
  await dlg.waitFor();
  await page.waitForTimeout(400);
  const d: Record<string, unknown> = {};
  d['abre con Enter'] = true;
  d['foco inicial'] = await activo(page);
  d['rol'] = await dlg.getAttribute('role');
  d['aria-modal'] = await dlg.getAttribute('aria-modal');
  const lb = await dlg.getAttribute('aria-labelledby');
  d['nombre accesible'] = lb ? await page.locator(`#${lb}`).innerText().catch(() => null) : await dlg.getAttribute('aria-label');
  d['botones'] = await page.evaluate(() => Array.from(document.querySelectorAll('.p-confirmdialog button')).map((b) => { const c = getComputedStyle(b); return { texto: (b.textContent || b.getAttribute('aria-label') || '').trim(), fondo: c.backgroundColor, color: c.color, alto: Math.round(b.getBoundingClientRect().height), ancho: Math.round(b.getBoundingClientRect().width) }; }));
  const recorrido: string[] = [];
  for (let i = 0; i < 6; i++) { await page.keyboard.press('Tab'); recorrido.push(await activo(page)); }
  d['Tab ×6'] = recorrido;
  d['foco sale del diálogo'] = await page.evaluate(() => !document.querySelector('.p-confirmdialog')?.contains(document.activeElement));
  await page.screenshot({ path: `${__dirname}/.resultados/fotos/a2-dialogo-foco.png` });
  await page.keyboard.press('Escape');
  await expect(dlg).toBeHidden();
  await page.waitForTimeout(300);
  d['Esc cierra'] = true;
  d['foco al cerrar'] = await activo(page);
  d['cobros tras Esc'] = cobros.length;
  anotar('dialogo', d);
});

test('M3 · anillo de foco y recorrido con teclado', async ({ page }) => {
  await entrar(page);
  const f: Record<string, unknown> = {};
  // Desde el inicio del documento, ¿cuántos Tab hasta «Cobrar en Kepler»?
  await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); window.scrollTo(0, 0); });
  let n = 0; let llego = false;
  for (; n < 60 && !llego; n++) { await page.keyboard.press('Tab'); llego = (await activo(page)).includes('Cobrar en Kepler ·'); }
  f['Tab hasta el botón'] = llego ? n : `no llegó en ${n}`;
  f['anillo'] = await page.evaluate(() => { const a = document.activeElement as HTMLElement; const c = getComputedStyle(a); return { estilo: c.outlineStyle, ancho: c.outlineWidth, color: c.outlineColor, offset: c.outlineOffset, fondoBoton: c.backgroundColor }; });
  await page.screenshot({ path: `${__dirname}/.resultados/fotos/a3-foco.png` });
  anotar('foco', f);
});

test('M4 · tamaños: jerarquía tipográfica y objetivos (mouse y táctil)', async ({ page, browser }) => {
  await entrar(page);
  const t: Record<string, unknown> = {};
  t['tipografía'] = await page.evaluate(() => {
    const de = (s: string) => { const e = document.querySelector(s) as HTMLElement | null; if (!e) return null; const c = getComputedStyle(e); return `${c.fontSize} / ${c.fontWeight}`; };
    return { 'título de página (cliente)': de('.rv-h, h1, .surf-page-head h1') , 'título del panel': de('.ck-h'), 'veredicto «Listo para cobrar»': de('.ck-listo b'), 'total': de('.ck-total'), '«con impuestos» del total': de('.ck-total small'), 'caja y apertura': de('.ck-caja'), 'renglón: producto': de('.ck-prod'), 'renglón: SKU y cantidad': de('.ck-sku'), 'renglón: importe': de('.ck-imp'), 'nota fiscal': de('.ck-nota'), 'botón': de('.ck-btn-ok') };
  });
  t['objetivos · mouse 1366'] = await cajas(page, 'app-cobrar-kepler button, .rv-top button, app-cobrar-kepler a');
  t['panel'] = await page.evaluate(() => { const p = document.querySelector('app-cobrar-kepler') as HTMLElement; const r = p.getBoundingClientRect(); const b = (document.querySelector('.ck-btn-ok') as HTMLElement).getBoundingClientRect(); return { 'panel arriba (px)': Math.round(r.top + scrollY), 'botón abajo (px)': Math.round(b.bottom + scrollY), 'alto visible': innerHeight, 'botón dentro del primer pliegue': b.bottom + scrollY <= innerHeight, 'ancho del panel': Math.round(r.width), 'ancho de la ventana': innerWidth }; });
  t['conteos'] = await page.evaluate(() => { const p = document.querySelector('app-cobrar-kepler') as HTMLElement; const txt = p.innerText; return { botones: p.querySelectorAll('button').length, 'veces que aparece el total': (txt.match(/\$1,430\.39/g) || []).length, 'veces «con impuestos»': (txt.match(/con impuestos/g) || []).length, cifras: (txt.match(/\$[\d,]+\.\d\d/g) || []).length }; });
  // Táctil: 390 px, puntero grueso.
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block', bypassCSP: true, baseURL: test.info().project.use.baseURL });
  const m = await ctx.newPage();
  await entrar(m);
  t['coarse'] = await m.evaluate(() => matchMedia('(pointer: coarse)').matches);
  t['objetivos · táctil 390'] = await cajas(m, 'app-cobrar-kepler button');
  t['reflujo 390'] = await m.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth, desborda: document.documentElement.scrollWidth > innerWidth + 1 }));
  await m.screenshot({ path: `${__dirname}/.resultados/fotos/a4-390.png`, fullPage: true });
  await m.locator('app-cobrar-kepler').getByRole('button', { name: /^Cobrar en Kepler/ }).click();
  await m.locator('.p-confirmdialog').waitFor();
  await m.waitForTimeout(300);
  t['diálogo · táctil 390'] = await cajas(m, '.p-confirmdialog button');
  t['diálogo 390 cabe'] = await m.evaluate(() => { const r = (document.querySelector('.p-confirmdialog') as HTMLElement).getBoundingClientRect(); return { izquierda: Math.round(r.left), derecha: Math.round(r.right), ancho: innerWidth }; });
  await m.screenshot({ path: `${__dirname}/.resultados/fotos/a4-390-dialogo.png` });
  await ctx.close();
  // Reflujo a 320 px CSS (zoom 400 %).
  const c2 = await browser.newContext({ viewport: { width: 320, height: 640 }, serviceWorkers: 'block', bypassCSP: true, baseURL: test.info().project.use.baseURL });
  const z = await c2.newPage();
  await entrar(z);
  t['reflujo 320'] = await z.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth, desborda: document.documentElement.scrollWidth > innerWidth + 1, panelDesborda: (() => { const p = document.querySelector('app-cobrar-kepler section') as HTMLElement; return p.scrollWidth > p.clientWidth + 1; })() }));
  await z.screenshot({ path: `${__dirname}/.resultados/fotos/a4-320.png`, fullPage: true });
  await c2.close();
  anotar('tamanos', t);
});

test('M5 · regiones vivas: cuántas veces hablan de la carga al cobro', async ({ page }) => {
  await entrar(page, { cobroMs: 600 });
  const alCargar = await page.evaluate(() => (window as unknown as { __vivos: string[] }).__vivos.slice());
  await page.locator('app-cobrar-kepler').getByRole('button', { name: /^Cobrar en Kepler/ }).click();
  await page.getByRole('button', { name: 'Sí, cobrar' }).click();
  await page.locator('app-cobrar-kepler .ck-veredicto.ck-ok').waitFor();
  await page.waitForTimeout(300);
  const todo = await page.evaluate(() => (window as unknown as { __vivos: string[] }).__vivos.slice());
  anotar('vivos', { 'al cargar': alCargar, 'hasta cobrado': todo, 'foco tras cobrar': await activo(page), 'regiones': await page.evaluate(() => document.querySelectorAll('app-cobrar-kepler [aria-live], app-cobrar-kepler [role=status], app-cobrar-kepler [role=alert]').length) });
  expect(todo.length).toBeGreaterThan(0); // CONTROL: el contador sí ve los anuncios
});

test('M6 · Alto Contraste de Windows (forced-colors) y movimiento reducido', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  await entrar(page);
  const fc: Record<string, unknown> = {};
  fc['activo'] = await page.evaluate(() => matchMedia('(forced-colors: active)').matches);
  fc['botón'] = await page.evaluate(() => { const c = getComputedStyle(document.querySelector('.ck-btn-ok') as HTMLElement); return { fondo: c.backgroundColor, color: c.color, borde: `${c.borderTopWidth} ${c.borderTopStyle} ${c.borderTopColor}` }; });
  fc['veredicto'] = await page.evaluate(() => { const c = getComputedStyle(document.querySelector('.ck-veredicto') as HTMLElement); return { borde: `${c.borderTopWidth} ${c.borderTopStyle} ${c.borderTopColor}`, fondo: c.backgroundColor }; });
  await page.locator('.ck-btn-ok').focus();
  fc['anillo'] = await page.evaluate(() => { const c = getComputedStyle(document.activeElement as HTMLElement); return `${c.outlineWidth} ${c.outlineStyle} ${c.outlineColor}`; });
  await page.screenshot({ path: `${__dirname}/.resultados/fotos/a6-forced-colors.png`, fullPage: true });
  anotar('forced_colors', fc);
});

test('M7 · casos de borde: 40 renglones, nombre de 80 caracteres, monto de 8 dígitos, 12 motivos', async ({ page, browser }) => {
  const largo = 'DISTRIBUIDORA Y COMERCIALIZADORA DE DULCES Y BOTANAS LA GUADALUPANA DEL CENTRO SA';
  const lines = Array.from({ length: 40 }, (_, i) => ({ sku: String(10000 + i), description: i === 0 ? `${largo} ${largo}` : `PRODUCTO DE PRUEBA NUMERO ${i}`, quantity: 24, unit: 'CJA', unit_factor: 24, amount_with_taxes: i === 0 ? 12345678.9 : 100 }));
  await entrar(page, { pedido: pedido({ customer_name: largo }), previa: previa({ lines, total_with_taxes: 12349578.9 }) });
  const b: Record<string, unknown> = {};
  b['40 renglones'] = await page.evaluate(() => { const p = document.querySelector('app-cobrar-kepler section') as HTMLElement; const btn = (document.querySelector('.ck-btn-ok') as HTMLElement).getBoundingClientRect(); const tot = (document.querySelector('.ck-total') as HTMLElement).getBoundingClientRect(); return { renglonesPintados: document.querySelectorAll('.ck-lineas li').length, panelDesbordaAncho: p.scrollWidth > p.clientWidth + 1, 'px del total al botón': Math.round(btn.top - tot.bottom), 'pantallas de scroll hasta el botón': +((btn.bottom + scrollY) / innerHeight).toFixed(1), puntosSuspensivos: Array.from(p.querySelectorAll('*')).filter((e) => getComputedStyle(e).textOverflow === 'ellipsis').length }; });
  await page.screenshot({ path: `${__dirname}/.resultados/fotos/a7-borde.png`, fullPage: false });
  const p2 = await browser.newPage();
  await entrar(p2, { previa: previa({ can_write: false, opening: null, reasons: Array.from({ length: 12 }, (_, i) => `Motivo de prueba número ${i + 1}: el producto 1000${i} no tiene ficha en Kepler`) }) });
  b['12 motivos'] = await p2.evaluate(() => ({ pintados: document.querySelectorAll('.ck-motivos li').length, 'botón «Volver a preguntar» abajo (pantallas)': +(((document.querySelector('app-cobrar-kepler .ck-btn') as HTMLElement).getBoundingClientRect().bottom + scrollY) / innerHeight).toFixed(1) }));
  await p2.close();
  anotar('borde', b);
});
