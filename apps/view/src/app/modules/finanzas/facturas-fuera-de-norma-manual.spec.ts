import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { NOMBRE_DE_LA_REGLA } from '@megadulces/contracts';
import { DONDE_SE_DECIDE, DONDE_SE_DECIDE_EL_REGISTRO, REGLAS_AUTORIZABLES } from '@megadulces/contracts/finance/norma-fiscal-cfdi';

import { direccionDelManual } from '../../shared/components/manual-link/manual-link.component';

/**
 * `[PGP.236]` **El manual no puede enseñar una pantalla que ya no existe** (el mismo candado que `[PQ.3.20]` le puso
 * al del Calendario de compras).
 *
 * El manual de capacitación (`assets/manuales/facturas-fuera-de-norma.html`) enseña la bandeja con sus rótulos
 * exactos. Si la pantalla cambia un rótulo y el manual no, la persona busca un botón que no encuentra. Este candado
 * saca los rótulos DE LA PANTALLA (no de una lista escrita a mano) y exige que cada uno esté en el manual:
 * - las opciones de «Por decidir / Decididas» y las cifras del encabezado (`label: '…', value:`);
 * - las columnas (`<th>`), las secciones del panel (`<h3>`), los datos de la factura (`<dt>`), los botones con texto
 *   fijo, los campos del motivo y sus textos de ayuda, los avisos fijos, los de la lista vacía y los de los toasts;
 * - las cuatro etiquetas (`VEREDICTO`) y el nombre de cada regla que se decide (`NOMBRE_DE_LA_REGLA`, con mayúscula
 *   como lo pinta `nombreRegla`);
 * - la pestaña de Pagos, y lo que dicen las OTRAS pantallas para mandar aquí (el «dónde se decide» del contrato, el
 *   aviso de la bandeja de facturas del SAT en Gastos y la etiqueta del libro de compras).
 *
 * Un rótulo NUEVO en la pantalla lo pone en rojo hasta que el manual lo enseñe (o se exime aquí, con su porqué).
 * ⚠️ No prueba que el manual explique bien cada rótulo: sólo que no enseña uno que la pantalla ya no tiene ni se
 * salta uno que tiene.
 */
const SRC = join(__dirname, '..', '..', '..');
const MANUAL = join(SRC, direccionDelManual('facturas-fuera-de-norma'));
const PANTALLA = join(__dirname, 'pages', 'finanzas-facturas-fuera-de-norma.component.ts');
const PESTANAS = join(__dirname, 'pagos-tabs.ts');
const BANDEJA_SAT = join(__dirname, 'components', 'facturas-sat-bandeja.component.ts');
const LIBRO = join(__dirname, '..', 'contabilidad', 'pages', 'libro-compras', 'movimientos-no-asociados.component.ts');

/** Espacios normales: el manual y la pantalla usan espacios que no se parten (U+00A0, `&nbsp;`). */
const plano = (t: string) => t.replace(/&nbsp;/g, ' ').replace(/[ \t\r\n\u00a0]+/g, ' ').trim();

/** El texto del manual como lo lee una persona: sin script, sin estilos, sin etiquetas. */
function textoDelManual(): string {
  const html = readFileSync(MANUAL, 'utf8')
    .replace(/<script[\s\S]*?<\/script>/g, ' ')
    .replace(/<style[\s\S]*?<\/style>/g, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ');
  return plano(html);
}

const todos = (re: RegExp, texto: string) => [...texto.matchAll(re)].map((m) => plano(m[1])).filter(Boolean);

/** El cuerpo de un `computed` de la pantalla (para leer sus textos sin leer los de todo el archivo). */
function cuerpoDe(nombre: string, p: string): string {
  const m = p.match(new RegExp(`readonly ${nombre} = computed\\(\\(\\) => \\{([\\s\\S]*?)\\n  \\}\\);`));
  if (!m) throw new Error(`no encontré el computed «${nombre}» en la pantalla`);
  return m[1];
}

/** Los rótulos fijos que la pantalla muestra, leídos de su código. */
function rotulosDeLaPantalla(): string[] {
  const p = readFileSync(PANTALLA, 'utf8');
  const pestanas = readFileSync(PESTANAS, 'utf8');
  const capitalizada = (n: string) => n.charAt(0).toUpperCase() + n.slice(1);
  return [...new Set([
    ...todos(/label: '([^']+)', value:/g, p),
    ...todos(/<th[^>]*>([^<{]+)<\/th>/g, p),
    ...todos(/<h1 class="surf-page-title">([^<]+)</g, p),
    ...todos(/<p class="surf-page-sub">([^<]+)</g, p),
    ...todos(/<h3 class="fn-p-h">([^<{]+)/g, p),
    ...todos(/<dt>([^<]+)<\/dt>/g, p),
    ...todos(/>([^<>{]+)<\/button>/g, p),
    ...todos(/class="fn-p-motivo">\s*<span>([^<]+)</g, p),
    ...todos(/placeholder="([^"]+)"/g, p),
    ...todos(/class="[^"]*\bfn-meta\b[^"]*">([^<{]+)</g, p),
    ...todos(/<p-tag value="([^"]+)"/g, p),
    ...todos(/summary: '([^']+)'/g, p),
    ...todos(/detail: '([^']+)'/g, p),
    ...todos(/'([^']+)'/g, cuerpoDe('vacio', p)).filter((t) => t.includes(' ')),   // las frases, no la vista ('por')
    ...todos(/: '([^']+)'/g, constante('VEREDICTO', p)),
    ...[...REGLAS_AUTORIZABLES].map((r) => capitalizada(NOMBRE_DE_LA_REGLA[r])),
    ...todos(/label: '([^']+)',\s*route: '\/finanzas\/facturas-fuera-de-norma'/g, pestanas),
    DONDE_SE_DECIDE,
    DONDE_SE_DECIDE_EL_REGISTRO,
    ...todos(/<h4>([^<]*norma fiscal[^<]*)<\/h4>/g, readFileSync(BANDEJA_SAT, 'utf8')),
    ...todos(/<p-tag value="([^"]*norma[^"]*)"/g, readFileSync(LIBRO, 'utf8')),
  ])].filter((t) => t.length >= 3);   // «y» (de «y 2 más») no es un rótulo: lo contiene cualquier texto
}

/** El objeto literal de una constante de la pantalla (`const VEREDICTO = { … };`). */
function constante(nombre: string, p: string): string {
  const m = p.match(new RegExp(`const ${nombre}[^=]*= \\{([\\s\\S]*?)\\};`));
  if (!m) throw new Error(`no encontré la constante «${nombre}» en la pantalla`);
  return m[1];
}

/** Rótulos de la pantalla que el manual no tiene por qué enseñar, cada uno con su porqué. */
const EXENTOS: Readonly<Record<string, string>> = {};

describe('[PGP.236] el manual de Facturas fuera de norma', () => {
  it('existe donde lo busca el botón «Manual»', () => {
    expect(existsSync(MANUAL), MANUAL).toBe(true);
  });

  it('la pantalla monta el botón que lleva a ESE manual', () => {
    expect(readFileSync(PANTALLA, 'utf8')).toContain('<app-manual-link manual="facturas-fuera-de-norma"');
  });

  it('el instrumento sabe decir que no (control): un rótulo inventado no está en el manual', () => {
    expect(textoDelManual()).not.toContain('Autorizar todas las facturas');
    expect(textoDelManual()).toContain('Facturas fuera de norma');
  });

  it('lee de la pantalla los rótulos de cada familia (si una lectura se rompe, no pasa en silencio)', () => {
    const rs = rotulosDeLaPantalla();
    for (const esperado of ['Por decidir', 'Decididas', 'importe con impuestos que espera decisión', 'Total con impuestos',
      'Qué dice la norma al pagarla', 'Decidir:', 'Régimen a nuestro nombre', 'Guardar decisión', 'Revocar esta decisión',
      'Motivo (queda para todos)', 'Por qué se usa o por qué no', 'Emisor, RFC, folio o UUID', 'Sin pago programado',
      'Basta tu firma: queda a tu nombre, con la fecha.', 'Autorizado', 'No se guardó la decisión', 'Todavía no hay decisiones.',
      'Pide decisión', 'No se paga', 'Sin medir', 'Aviso', 'Uso S01 (sin efectos fiscales)', 'Régimen distinto de 612',
      'Fuera de norma', 'No sirve para un gasto (norma fiscal)', 'Fuera de norma fiscal']) {
      expect(rs, `no leyó «${esperado}» de la pantalla`).toContain(esperado);
    }
  });

  it('cada celda de una tabla que se apila en el celular dice de qué columna es (data-label)', () => {
    const tablas = [...readFileSync(MANUAL, 'utf8').matchAll(/<table class="grid-t stack[^"]*">([\s\S]*?)<\/table>/g)];
    expect(tablas.length, 'el manual ya no tiene tablas que se apilen: ¿cambió la clase?').toBeGreaterThan(0);
    const sinRotulo = tablas.flatMap((t) => [...t[1].matchAll(/<td(?![^>]*data-label=)[^>]*>/g)].map((m) => m[0]));
    expect(sinRotulo, 'celdas sin data-label: en el celular pierden su título').toEqual([]);
  });

  it('⭐ cada rótulo de la pantalla está en el manual', () => {
    const manual = textoDelManual();
    const faltan = rotulosDeLaPantalla().filter((r) => !(r in EXENTOS) && !manual.includes(r));
    expect(faltan, `La pantalla tiene rótulos que el manual no enseña: ${faltan.join(' · ')}`).toEqual([]);
  });
});
