import { aisleOrder, type LabelPaper, type LocationZone, type WarehouseLocationRow } from '@megadulces/contracts';
import { barrasSvg, escHtml, modulosCode128 } from '@megadulces/ui-web';

/**
 * ⭐ `[ICR.Z.P2]` **La etiqueta de un NIVEL de anaquel**, para el conteo nuevo (ICR.Z1.3): el contador dice
 * en qué nivel está escaneándola. Contrato del nivel (bitácora ICR 2026-12-02): `warehouse_bins.code` =
 * código del anaquel (zona, pasillo, dos dígitos de rack: `TC06`) + uno o dos dígitos de nivel → `TC061`.
 *
 * Lo que lleva, de arriba abajo:
 *  · en grande «TC06 · nivel 1» — lo que la persona busca con la vista;
 *  · «Tienda · pasillo C» — dónde va pegada;
 *  · el CODE128 del `code` EXACTO (`TC061`), y su texto chico para teclearlo si el lector falla.
 *
 * ⛔ El texto grande sale del MISMO `code` que las barras, nunca de otra columna: si el título y el
 * código de barras pudieran discrepar, una etiqueta mal pegada diría un nivel y el lector anotaría otro.
 *
 * Es puro (sin Angular) para que la prueba decodifique lo que de verdad se imprime.
 */

// ── Papeles ──────────────────────────────────────────────────────────────────────────────────────

export interface MedidaEtiqueta {
  papel: LabelPaper;
  /** Lo que lee la persona en el selector: la medida, que es lo que puede contrastar con el papel en la mano. */
  nombre: string;
  /** `rollo` = una etiqueta por hoja (térmica); `carta` = cuadrícula en hoja carta. */
  hoja: 'rollo' | 'carta';
  anchoMm: number;
  /** Alto del papel (rollo) o de la celda (carta). */
  altoMm: number;
  /** Alto con que se DIBUJA: en rollo 0.4 mm menos que el papel (si no, el navegador mete una hoja en blanco). */
  dibujoAltoMm: number;
  margenMm: number;
  tituloMm: number;
  dondeMm: number;
  codigoMm: number;
  barrasAltoMm: number;
  /** Ancho de un módulo del CODE128. Térmica 203 dpi: 2 puntos = 0.25 mm. */
  moduloMm: number;
  /** Sólo carta: la cuadrícula. */
  columnas?: number;
  filas?: number;
  margenSupMm?: number;
  margenIzqMm?: number;
  separacionMm?: number;
}

/** 55 × 25 es el rollo amarillo medido con regla (UB.RF.16: Kepler dice 60 × 30 y es falso). */
const BASE_55: Omit<MedidaEtiqueta, 'papel' | 'nombre'> = {
  hoja: 'rollo', anchoMm: 55, altoMm: 25, dibujoAltoMm: 24.6, margenMm: 1.5,
  tituloMm: 5, dondeMm: 2.6, codigoMm: 2.2, barrasAltoMm: 7, moduloMm: 0.25,
};

export const PAPELES_ETIQUETA: Record<Exclude<LabelPaper, 'rollo_medida'>, MedidaEtiqueta> = {
  rollo_55x25: { ...BASE_55, papel: 'rollo_55x25', nombre: 'Rollo 5.5 × 2.5 cm' },
  rollo_60x29: {
    papel: 'rollo_60x29', nombre: 'Rollo 6 × 2.9 cm', hoja: 'rollo', anchoMm: 60, altoMm: 29, dibujoAltoMm: 28.6,
    margenMm: 1.5, tituloMm: 6, dondeMm: 3, codigoMm: 2.5, barrasAltoMm: 8.5, moduloMm: 0.25,
  },
  // Cuadrícula de 3 × 10 (66.7 × 25.4 mm): la de las hojas de etiquetas carta más comunes; en papel
  // normal se recorta por la línea punteada y se pega con cinta.
  carta_30: {
    papel: 'carta_30', nombre: 'Hoja carta · 30 por hoja', hoja: 'carta', anchoMm: 66.7, altoMm: 25.4, dibujoAltoMm: 25.4,
    margenMm: 2, tituloMm: 5.5, dondeMm: 2.6, codigoMm: 2.2, barrasAltoMm: 7, moduloMm: 0.33,
    columnas: 3, filas: 10, margenSupMm: 12.7, margenIzqMm: 4.8, separacionMm: 3.2,
  },
  // 2 × 5 de 101.6 × 50.8 mm: grande, para bodega, donde se lee caminando.
  carta_10: {
    papel: 'carta_10', nombre: 'Hoja carta · 10 grandes', hoja: 'carta', anchoMm: 101.6, altoMm: 50.8, dibujoAltoMm: 50.8,
    margenMm: 3, tituloMm: 11, dondeMm: 5, codigoMm: 3.5, barrasAltoMm: 16, moduloMm: 0.5,
    columnas: 2, filas: 5, margenSupMm: 12.7, margenIzqMm: 4, separacionMm: 4.8,
  },
};

/** Límites de «Otra medida» (rollo): lo que una térmica de escritorio acepta y donde cabe el código. */
export const MEDIDA_MIN = { ancho: 40, alto: 18 } as const;
export const MEDIDA_MAX = { ancho: 110, alto: 80 } as const;

/**
 * «Otra medida» de rollo: la base de 55 × 25 escalada. El módulo sólo crece en puntos ENTEROS de 203 dpi
 * (0.25, 0.5…): con un ancho que no es múltiplo del punto, la impresora redondea cada barra distinto.
 */
export function medidaDeRollo(anchoMm: number, altoMm: number): MedidaEtiqueta | { error: string } {
  const a = Number(anchoMm);
  const h = Number(altoMm);
  if (!Number.isFinite(a) || !Number.isFinite(h)) return { error: 'Escribe el ancho y el alto en milímetros.' };
  if (a < MEDIDA_MIN.ancho || a > MEDIDA_MAX.ancho) return { error: `El ancho va de ${MEDIDA_MIN.ancho} a ${MEDIDA_MAX.ancho} mm.` };
  if (h < MEDIDA_MIN.alto || h > MEDIDA_MAX.alto) return { error: `El alto va de ${MEDIDA_MIN.alto} a ${MEDIDA_MAX.alto} mm.` };
  const k = Math.min(a / 55, h / 25);
  const r1 = (x: number) => Math.round(x * 10) / 10;
  return {
    papel: 'rollo_medida', nombre: `Rollo ${r1(a / 10)} × ${r1(h / 10)} cm`, hoja: 'rollo',
    anchoMm: a, altoMm: h, dibujoAltoMm: r1(h - 0.4), margenMm: 1.5,
    tituloMm: r1(BASE_55.tituloMm * k), dondeMm: r1(BASE_55.dondeMm * k), codigoMm: r1(BASE_55.codigoMm * k),
    barrasAltoMm: r1(BASE_55.barrasAltoMm * k), moduloMm: 0.25 * Math.max(1, Math.floor(k)),
  };
}

// ── La etiqueta ──────────────────────────────────────────────────────────────────────────────────

export interface EtiquetaNivel {
  bin_id: string;
  /** Lo que codifican las barras: el `warehouse_bins.code` tal cual. */
  code: string;
  /** El anaquel (`TC06`); `null` si el código no tiene la forma anaquel + nivel. */
  anaquel: string | null;
  nivel: number | null;
  /** «TC06 · nivel 1», o el código solo si no tiene la forma (no se inventa un nivel). */
  titulo: string;
  /** «Tienda · pasillo C»; `null` si no se sabe. */
  donde: string | null;
}

/** Zona, pasillo, dos dígitos de rack y uno o dos de nivel (el nivel no empieza en 0). */
const CODIGO_DE_NIVEL = /^([TB])([A-Z])(\d\d)([1-9]\d?)$/;

export function etiquetaDeNivel(u: Pick<WarehouseLocationRow, 'id' | 'code' | 'zona' | 'pasillo'>): EtiquetaNivel {
  const code = String(u.code ?? '').trim().toUpperCase();
  const m = CODIGO_DE_NIVEL.exec(code);
  const zona: LocationZone | null = m ? (m[1] as LocationZone) : u.zona;
  const pasillo = m ? m[2] : u.pasillo;
  const zonaTxt = zona === 'T' ? 'Tienda' : zona === 'B' ? 'Bodega' : null;
  const donde = zonaTxt ? (pasillo ? `${zonaTxt} · pasillo ${pasillo}` : zonaTxt) : pasillo ? `Pasillo ${pasillo}` : null;
  if (!m) return { bin_id: u.id, code, anaquel: null, nivel: null, titulo: code, donde };
  const anaquel = code.slice(0, 4);
  const nivel = Number(m[4]);
  return { bin_id: u.id, code, anaquel, nivel, titulo: `${anaquel} · nivel ${nivel}`, donde };
}

/** Lo que queda para el contenido, sin los dos márgenes. */
export const anchoUtil = (m: MedidaEtiqueta): number => Math.round((m.anchoMm - 2 * m.margenMm) * 100) / 100;

/**
 * Tamaño de un texto de una línea para que quepa a lo ancho: el de la medida, salvo que el texto sea
 * largo (Arial negrita mide ~0.62 em por carácter). Se achica, nunca se corta.
 */
export function tamanoQueCabe(texto: string, baseMm: number, anchoMm: number): number {
  const n = Math.max(1, texto.length);
  return Math.round(Math.min(baseMm, anchoMm / (n * 0.62)) * 100) / 100;
}

/**
 * Ancho de las barras: módulos × módulo, dejando 10 módulos de zona quieta por lado. Si no cabe, se
 * achica el módulo hasta que quepa (un código viejo largo); `null` si CODE128 no lo representa.
 */
export function anchoDeBarras(code: string, m: MedidaEtiqueta): number | null {
  const mods = modulosCode128(code);
  if (mods == null) return null;
  const modulo = Math.min(m.moduloMm, anchoUtil(m) / (mods + 20));
  return Math.round(mods * modulo * 100) / 100;
}

export function etiquetaNivelHtml(e: EtiquetaNivel, m: MedidaEtiqueta): string {
  const util = anchoUtil(m);
  const t = tamanoQueCabe(e.titulo, m.tituloMm, util);
  const d = e.donde ? tamanoQueCabe(e.donde, m.dondeMm, util) : m.dondeMm;
  return `<div class="en" data-code="${escHtml(e.code)}">`
    + `<div class="en-t" style="font-size:${t}mm">${escHtml(e.titulo)}</div>`
    + (e.donde ? `<div class="en-d" style="font-size:${d}mm">${escHtml(e.donde)}</div>` : '')
    + barrasSvg(e.code, 'en-bar', anchoDeBarras(e.code, m))
    + `<div class="en-c">${escHtml(e.code)}</div>`
    + '</div>';
}

/** Rollo: una etiqueta por hoja. Carta: hojas con la cuadrícula llena en orden de lectura. */
export function etiquetasNivelHtml(es: readonly EtiquetaNivel[], m: MedidaEtiqueta): string {
  if (m.hoja === 'rollo') return es.map((e) => etiquetaNivelHtml(e, m)).join('');
  const porHoja = (m.columnas ?? 1) * (m.filas ?? 1);
  const hojas: string[] = [];
  for (let i = 0; i < es.length; i += porHoja) {
    hojas.push(`<div class="en-hoja">${es.slice(i, i + porHoja).map((e) => etiquetaNivelHtml(e, m)).join('')}</div>`);
  }
  return hojas.join('');
}

/** La regla de página: el tamaño del papel. */
export function paginaEtiquetasNivel(m: MedidaEtiqueta): string {
  return m.hoja === 'rollo' ? `size: ${m.anchoMm}mm ${m.altoMm}mm; margin: 0;` : 'size: letter portrait; margin: 0;';
}

/** CSS del documento de impresión. En negro: es térmica directa o láser; el color lo pone el papel. */
export function cssEtiquetasNivel(m: MedidaEtiqueta): string {
  const comun = [
    'body{margin:0}',
    `.en{box-sizing:border-box;width:${m.anchoMm}mm;height:${m.dibujoAltoMm}mm;padding:${m.margenMm}mm;display:flex;flex-direction:column;align-items:center;justify-content:space-between;`,
    'color:#000;background:#fff;font-family:Arial,Helvetica,sans-serif;overflow:hidden}',
    '.en-t{max-width:100%;font-weight:900;line-height:1.05;white-space:nowrap;letter-spacing:.01em}',
    '.en-d{max-width:100%;font-weight:700;line-height:1.1;white-space:nowrap}',
    `.en-bar{display:block;height:${m.barrasAltoMm}mm;max-width:${anchoUtil(m)}mm}`,
    `.en-c{font-size:${m.codigoMm}mm;line-height:1.1;letter-spacing:.08em;font-family:'Courier New',monospace;font-weight:700}`,
  ];
  if (m.hoja === 'rollo') {
    return [...comun, '.en{break-after:page;page-break-after:always}', '.en:last-child{break-after:auto;page-break-after:auto}'].join('');
  }
  return [
    ...comun,
    // 279 y no 279.4: con la hoja exacta, el redondeo del navegador mete una hoja en blanco.
    `.en-hoja{box-sizing:border-box;width:215.9mm;height:279mm;padding:${m.margenSupMm ?? 0}mm 0 0 ${m.margenIzqMm ?? 0}mm;`,
    `display:grid;grid-template-columns:repeat(${m.columnas},${m.anchoMm}mm);grid-auto-rows:${m.altoMm}mm;column-gap:${m.separacionMm ?? 0}mm;row-gap:0;align-content:start;`,
    'overflow:hidden;break-after:page;page-break-after:always}',
    '.en-hoja:last-child{break-after:auto;page-break-after:auto}',
    // La guía de corte para papel normal, por dentro del borde para no salirse de la etiqueta precortada.
    '.en{outline:.2mm dashed #888;outline-offset:-.2mm}',
  ].join('');
}

// ── Qué se imprime ───────────────────────────────────────────────────────────────────────────────

export interface AnaquelParaEtiquetar {
  /** `TC06`. */
  clave: string;
  zona: LocationZone;
  pasillo: string;
  rack: number;
  niveles: WarehouseLocationRow[];
}

const dos = (n: number) => String(n).padStart(2, '0');

/**
 * Los anaqueles de una zona con sus niveles: sólo ubicaciones con formato (familia `ubicacion`), sin las
 * dadas de baja, en el orden en que se recorre la sucursal (pasillo, rack, nivel).
 */
export function anaquelesDeZona(ubicaciones: readonly WarehouseLocationRow[], zona: LocationZone): AnaquelParaEtiquetar[] {
  const porClave = new Map<string, AnaquelParaEtiquetar>();
  for (const u of ubicaciones) {
    if (u.familia !== 'ubicacion' || u.estado === 'baja' || u.zona !== zona || !u.pasillo || u.rack == null) continue;
    const clave = `${zona}${u.pasillo}${dos(u.rack)}`;
    const a = porClave.get(clave) ?? { clave, zona, pasillo: u.pasillo, rack: u.rack, niveles: [] };
    a.niveles.push(u);
    porClave.set(clave, a);
  }
  const out = [...porClave.values()];
  for (const a of out) a.niveles.sort((x, y) => (x.nivel ?? 0) - (y.nivel ?? 0) || x.code.localeCompare(y.code));
  return out.sort((a, b) => aisleOrder(a.pasillo) - aisleOrder(b.pasillo) || a.rack - b.rack);
}

/**
 * Las etiquetas a imprimir de los anaqueles elegidos. Con `soloFaltan`, sólo los niveles que NO están en
 * `impresas`. ⛔ Si no se sabe qué ya se imprimió (`impresas = null`), `soloFaltan` no puede filtrar:
 * devolver «todas» sería tan falso como devolver «ninguna», así que se lanza y la pantalla no lo ofrece.
 */
export function etiquetasAImprimir(
  anaqueles: readonly AnaquelParaEtiquetar[],
  impresas: ReadonlySet<string> | null,
  soloFaltan: boolean,
): EtiquetaNivel[] {
  if (soloFaltan && impresas == null) throw new Error('No se sabe qué ya se imprimió: no se puede filtrar por «sólo las que faltan».');
  return anaqueles.flatMap((a) => a.niveles)
    .filter((u) => !soloFaltan || !impresas!.has(u.id))
    .map(etiquetaDeNivel);
}
