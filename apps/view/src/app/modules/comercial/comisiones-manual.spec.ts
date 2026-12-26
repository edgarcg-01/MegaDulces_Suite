import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';

import { direccionDelManual } from '../../shared/components/manual-link/manual-link.component';

/**
 * `[RD.C3.20]` **El manual no puede enseñar una pantalla que ya no existe** (el mismo candado que `[PQ.3.20]` y
 * `[PGP.236]`, con una diferencia: este manual sirve a SEIS pantallas y cada una lo abre en su paso).
 *
 * Mira en los dos sentidos:
 * - de la pantalla al manual: el título de cada pantalla, sus pestañas y sus botones con texto fijo están en el manual;
 * - del manual a la pantalla: cada botón que el manual manda tocar (`[[…]]`, sin comillas: con ellas es una lista de capturas) y cada aviso de su buscador existe en el
 *   código de comisiones, el de la pantalla, el del servidor o el de sus disparadores en la base.
 * ⚠️ No prueba que el manual explique bien, ni que una captura siga pareciéndose a su pantalla.
 */
const SRC = join(__dirname, '..', '..', '..');
const PAGES = join(__dirname, 'pages');
const RAIZ = join(SRC, '..', '..', '..');
const MANUAL = join(SRC, direccionDelManual('comisiones'));
const CAPTURAS = join(SRC, 'assets', 'manuales', 'comisiones');

/** Cada pantalla, el ancla con que abre el manual y el título del paso al que tiene que caer. */
const PANTALLAS: readonly (readonly [archivo: string, ancla: string, paso: string])[] = [
  ['comercial-comisiones.component.ts', '', 'Entra y ubica la catorcena'],
  ['comisiones-solicitudes.component.ts', 'paso-8', 'Decide a dónde va cada solicitud'],
  ['comercial-comisiones-objetivo.component.ts', 'paso-19', 'Consulta el bono del mes'],
  ['comisiones-quien-cobra.component.ts', 'paso-2', 'Captura la nómina de los supervisores'],
  ['comisiones-bonos.component.ts', 'paso-16', 'Crea o cambia un bono'],
  ['comisiones-tabulador.component.ts', 'paso-17', 'Cambia el tabulador de Ruta Directa'],
];

const plano = (t: string) => t.replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
const lee = (f: string) => readFileSync(f, 'utf8');
const todos = (re: RegExp, texto: string) => [...texto.matchAll(re)].map((m) => plano(m[1])).filter(Boolean);
const html = () => lee(MANUAL);
/** Los datos del manual (pasos, avisos) viven en su script, así que se compara contra el archivo entero. */
const manual = () => plano(html());

/** Un texto con huecos («Ruta … no tiene chofer») se busca por sus tramos fijos. */
const tramos = (t: string) => t.split('…').map((x) => plano(x).toLowerCase()).filter((x) => x.length > 3);

function codigoDeComisiones(): string {
  const de = (dir: string, re: RegExp) => readdirSync(dir).filter((f) => re.test(f) && !f.includes('.spec.')).map((f) => lee(join(dir, f)));
  const crudo = [
    ...de(PAGES, /comisiones.*\.ts$/),
    ...de(join(RAIZ, 'libs', 'commercial', 'src', 'lib', 'commercial-commissions'), /\.ts$/),
    // Un aviso puede salir de un disparador de la base: «Esta catorcena ya generó … solicitud(es)».
    ...de(join(RAIZ, 'database', 'migrations-newdb'), /_rd_commission_.*\.js$/),
  ].join('\n');
  // Con y sin etiquetas: un rótulo puede venir partido por un <strong>, y un genérico `<T>` no es una etiqueta.
  return plano(crudo).toLowerCase() + ' ' + plano(crudo.replace(/<\/?[a-zA-Z][^<>]*>/g, '')).toLowerCase();
}
const existe = (texto: string, codigo: string) => tramos(texto).every((x) => codigo.includes(x));

const botonesDelManual = () => [...new Set(todos(/\[\[([^"[\]]+)\]\]/g, html()))];
/** `["id","tipo","momento","texto de la pantalla", …]` */
const avisosDelManual = () => todos(/^\["[a-z]+","(?:e|a|i|ok)","[a-z]+","((?:[^"\\]|\\.)+)"/gm, html());
const pasosDelManual = () => todos(/^\{f:\d,r:\[[^\]]*\],t:"([^"]+)"/gm, html());

/** Botones con texto fijo que el manual no tiene por qué enseñar, cada uno con su porqué. */
const EXENTOS: Readonly<Record<string, string>> = {
  'Cancelar': 'cierra una ventana sin guardar, como en toda la Suite',
  'Quitar la búsqueda': 'sólo sale cuando la búsqueda no encuentra nada, y su texto ya lo dice',
  'Llenar con la regla del Excel de Comercial': 'sólo sale si no hay ningún tabulador vecinal, y hay uno desde octubre de 2026',
};

describe('[RD.C3.20] el manual de Comisiones RD', () => {
  it('existe donde lo busca el botón «Manual»', () => {
    expect(existsSync(MANUAL), MANUAL).toBe(true);
  });

  it.each(PANTALLAS)('%s abre el manual en su paso', (archivo, ancla, paso) => {
    const p = lee(join(PAGES, archivo));
    const boton = /<app-manual-link manual="comisiones" titulo="[^"]+"(?: ancla="([^"]+)")? \/>/.exec(p);
    expect(boton, 'la pantalla no monta el botón').not.toBeNull();
    expect(boton?.[1] ?? '').toBe(ancla);
    const n = ancla ? Number(ancla.replace('paso-', '')) : 1;
    expect(pasosDelManual()[n - 1]).toBe(paso);
  });

  it('el instrumento sabe decir que no (control): lo inventado no existe ni en el manual ni en el código', () => {
    const codigo = codigoDeComisiones();
    expect(existe('La ruta morada no existe', codigo)).toBe(false);
    expect(existe('Dar visto bueno', codigo)).toBe(true);
    expect(manual()).not.toContain('Pagar todas las catorcenas');
    expect(botonesDelManual().length).toBeGreaterThan(20);
    expect(avisosDelManual().length).toBeGreaterThan(40);
    expect(pasosDelManual()).toHaveLength(19);
  });

  it('⭐ el título, las pestañas y los botones de cada pantalla están en el manual', () => {
    const rotulos = [...new Set([
      ...PANTALLAS.flatMap(([f]) => {
        const p = lee(join(PAGES, f));
        return [...todos(/<h1>([^<{]+)<\/h1>/g, p), ...todos(/>\s*([^<>{}@]+?)\s*<\/button>/g, p)];
      }),
      ...todos(/label: '([^']+)'/g, lee(join(PAGES, 'comisiones-tabs.ts'))),
    ])].filter((t) => /[a-záéíóú]{3}/i.test(t));
    expect(rotulos.length).toBeGreaterThan(15);
    const m = manual();
    const faltan = rotulos.filter((r) => !(r in EXENTOS) && !m.includes(r));
    expect(faltan, `La pantalla tiene rótulos que el manual no enseña: ${faltan.join(' · ')}`).toEqual([]);
  });

  it('⭐ cada botón y cada aviso que enseña el manual existe en el código', () => {
    const codigo = codigoDeComisiones();
    const sobran = [...botonesDelManual(), ...avisosDelManual()].filter((t) => !existe(t, codigo));
    expect(sobran, `El manual enseña textos que ya no existen: ${sobran.join(' · ')}`).toEqual([]);
  });

  it('cada captura existe, y su huella es la del archivo (nginx las guarda un año)', () => {
    const capturas = [...html().matchAll(/([a-z]+):\[\d+,\d+,"([0-9a-f]{8})"\]/g)];
    const huella = (n: string) => createHash('sha1').update(readFileSync(join(CAPTURAS, `${n}.webp`))).digest('hex').slice(0, 8);
    expect(capturas.map(([, n]) => `${n}.webp`).sort()).toEqual(readdirSync(CAPTURAS).sort());
    for (const [, n, h] of capturas) expect(huella(n), `cambió ${n}.webp y no su huella en el manual`).toBe(h);
  });
});
