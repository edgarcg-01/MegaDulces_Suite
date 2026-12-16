import * as ExcelJS from 'exceljs';
import { COLUMNAS_DEL_ESTIMADO, type IncomeUploadDay, type IncomeUploadProblem } from '@megadulces/contracts';
import { inhabilesEntreSemana } from '@megadulces/contracts';
import { aCentavos } from '../bank/estado-de-cuenta/lectores';

/**
 * `[PU.22]` **Del Excel de Finanzas a los días del estimado.** Puro salvo `leerLibro`, que abre el archivo.
 *
 * ⛔ No corrige ni adivina: un día repetido, uno que falta o un monto con texto rechazan el archivo completo, con su
 * renglón. De aquí sale cuánto se puede pagar cada día; un estimado con un hueco pone tope cero donde nadie lo decidió.
 *
 * Lo único que se tolera es la forma: encabezados sin acento o en mayúsculas, títulos arriba de la tabla, renglones en
 * blanco y un renglón «Total» al final, que además se usa como control: si no da lo mismo que los días, se rechaza.
 */

type Columna = keyof typeof COLUMNAS_DEL_ESTIMADO;
const COLUMNAS = Object.keys(COLUMNAS_DEL_ESTIMADO) as Columna[];
const MONTOS = ['bancos', 'caja_general', 'tope_bancos', 'tope_caja_general'] as const;

/** Hasta qué renglón se busca el encabezado: arriba suele haber título y subtítulo. */
const FILAS_DE_ENCABEZADO = 15;
/** Más de un año de una vez no es un estimado: es otro archivo. */
const MAX_DIAS = 400;

export type LecturaDelEstimado =
  | { ok: true; desde: string; hasta: string; dias: IncomeUploadDay[]; inhabiles: string[]; avisos: string[] }
  | { ok: false; problemas: IncomeUploadProblem[] };

const normal = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

/** El valor que se VE en la celda. exceljs entrega fórmulas, texto con formato y errores como objetos. */
function valor(v: unknown): unknown {
  if (v === null || v === undefined || v instanceof Date || typeof v !== 'object') return v ?? null;
  const o = v as { formula?: unknown; sharedFormula?: unknown; result?: unknown; error?: unknown; text?: unknown; richText?: { text: string }[] };
  if (o.formula !== undefined || o.sharedFormula !== undefined) {
    return o.result === undefined || o.result === null ? { sinResultado: true } : valor(o.result);
  }
  if (Array.isArray(o.richText)) return o.richText.map((r) => r.text).join('');
  if (o.error !== undefined) return String(o.error);
  return o.text !== undefined ? valor(o.text) : String(v);
}
const sinResultado = (v: unknown) => typeof v === 'object' && v !== null && 'sinResultado' in v;
const vacio = (v: unknown) => v === null || (typeof v === 'string' && v.trim() === '');

/**
 * Fecha de Excel o texto `AAAA-MM-DD`. ⛔ «03/04/2027» no se acepta: puede ser 3 de abril o 4 de marzo, y adivinar
 * movería el tope de otro día.
 */
function fecha(v: unknown): string | null {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v ?? '').trim());
  if (!m) return null;
  const d = new Date(`${m[0]}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === m[0] ? m[0] : null;
}

const SI = ['si', 'x', '1', 'true', 'verdadero', 'inhabil'];
const NO = ['', 'no', '0', 'false', 'falso'];
function inhabil(v: unknown): boolean | null {
  const t = normal(String(v ?? ''));
  return SI.includes(t) ? true : NO.includes(t) ? false : null;
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
/** `2027-01-04` → «4-ene-2027». */
export const corta = (f: string) => `${Number(f.slice(8))}-${MESES[Number(f.slice(5, 7)) - 1]}-${f.slice(0, 4)}`;
export const masDias = (f: string, n: number) => new Date(Date.parse(`${f}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const pesos = (cent: number) => (cent / 100).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** «4-ene-2027» o «4-ene-2027 al 6-ene-2027», a lo más cinco tramos. */
function tramos(fs: string[]): string {
  const t: [string, string][] = [];
  for (const f of fs) {
    const u = t[t.length - 1];
    if (u && masDias(u[1], 1) === f) u[1] = f; else t.push([f, f]);
  }
  const txt = t.slice(0, 5).map(([a, b]) => (a === b ? corta(a) : `${corta(a)} al ${corta(b)}`)).join(', ');
  return t.length > 5 ? `${txt} y ${t.length - 5} tramos más` : txt;
}

/** En qué renglón están las seis columnas, y en qué posición cada una. `null` = esta hoja no es la del estimado. */
function encabezado(tabla: unknown[][]): { fila: number; col: Record<Columna, number> } | null {
  for (let i = 0; i < Math.min(tabla.length, FILAS_DE_ENCABEZADO); i++) {
    const enc = (tabla[i] ?? []).map((c) => normal(String(valor(c) ?? '')));
    const col = Object.fromEntries(COLUMNAS.map((k) => [k, enc.indexOf(normal(COLUMNAS_DEL_ESTIMADO[k]))])) as Record<Columna, number>;
    if (COLUMNAS.every((k) => col[k] >= 0)) return { fila: i, col };
  }
  return null;
}

/** `hoy` = `AAAA-MM-DD` en México. Revisa la tabla completa y junta todos los problemas, no sólo el primero. */
export function leerTabla(tabla: unknown[][], hoy: string): LecturaDelEstimado {
  const enc = encabezado(tabla);
  if (!enc) return { ok: false, problemas: [{ fila: null, motivo: faltanColumnas() }] };
  const problemas: IncomeUploadProblem[] = [];
  const dias = new Map<string, IncomeUploadDay & { fila: number }>();
  let total: { fila: number; cent: Partial<Record<(typeof MONTOS)[number], number>> } | null = null;

  for (let i = enc.fila + 1; i < tabla.length; i++) {
    const fila = i + 1;
    const c = Object.fromEntries(COLUMNAS.map((k) => [k, valor((tabla[i] ?? [])[enc.col[k]])])) as Record<Columna, unknown>;
    if (COLUMNAS.every((k) => vacio(c[k]))) continue;

    if (typeof c.fecha === 'string' && normal(c.fecha).startsWith('total')) {
      total = { fila, cent: {} };
      for (const k of MONTOS) if (!vacio(c[k]) && !sinResultado(c[k])) total.cent[k] = aCentavos(c[k]) ?? undefined;
      continue;
    }
    const f = fecha(c.fecha);
    if (!f) {
      problemas.push({ fila, motivo: vacio(c.fecha) ? 'trae montos y no trae fecha' : `«${String(c.fecha)}» no es una fecha. Tiene que ser una fecha de Excel o AAAA-MM-DD` });
      continue;
    }
    const antes = dias.get(f);
    if (antes) { problemas.push({ fila, motivo: `el ${corta(f)} está repetido (también en el renglón ${antes.fila})` }); continue; }

    const cent = {} as Record<(typeof MONTOS)[number], number>;
    // Sin ningún monto es un solo error, no cuatro: una plantilla a medio llenar se lee por renglones.
    const sinMontos = MONTOS.every((k) => vacio(c[k]));
    if (sinMontos) problemas.push({ fila, motivo: `el ${corta(f)} no trae montos. Si ese día no entra nada, escribe 0` });
    let mal = sinMontos;
    for (const k of sinMontos ? [] : MONTOS) {
      const n = vacio(c[k]) || sinResultado(c[k]) ? null : aCentavos(c[k]);
      if (n !== null && n >= 0) { cent[k] = n; continue; }
      mal = true;
      const col = `«${COLUMNAS_DEL_ESTIMADO[k]}»`;
      problemas.push({ fila, motivo: sinResultado(c[k]) ? `${col} es una fórmula sin resultado: abre el archivo en Excel y guárdalo`
        : vacio(c[k]) ? `${col} está vacío. Si ese día no entra nada, escribe 0`
          : n === null ? `${col} dice «${String(c[k])}» y tiene que ser un número` : `${col} es negativo` });
    }
    const inh = inhabil(c.inhabil);
    if (inh === null) { mal = true; problemas.push({ fila, motivo: `«Inhábil» dice «${String(c.inhabil)}». Escribe Sí, o déjalo vacío` }); }
    for (const [t, e] of [['tope_bancos', 'bancos'], ['tope_caja_general', 'caja_general']] as const) {
      if (!mal && cent[t] > cent[e]) {
        mal = true;
        problemas.push({ fila, motivo: `«${COLUMNAS_DEL_ESTIMADO[t]}» (${pesos(cent[t])}) es mayor que «${COLUMNAS_DEL_ESTIMADO[e]}» (${pesos(cent[e])})` });
      }
    }
    // El día mal leído también se registra: si no, además saldría como «falta».
    dias.set(f, {
      fecha: f, inhabil: inh === true, fila,
      estimado: { bancos: (cent.bancos ?? 0) / 100, caja_general: (cent.caja_general ?? 0) / 100 },
      tope: { bancos: (cent.tope_bancos ?? 0) / 100, caja_general: (cent.tope_caja_general ?? 0) / 100 },
    });
  }

  const orden = [...dias.values()].sort((a, b) => (a.fecha < b.fecha ? -1 : 1));
  if (!orden.length) return { ok: false, problemas: problemas.length ? problemas : [{ fila: null, motivo: 'No trae ningún día debajo de los encabezados' }] };
  const desde = orden[0].fecha, hasta = orden[orden.length - 1].fecha;

  if (desde < hoy) {
    const n = orden.filter((d) => d.fecha < hoy).length;
    problemas.push({ fila: orden[0].fila, motivo: `trae ${n === 1 ? 'un día que ya pasó' : `${n} días que ya pasaron`} (desde el ${corta(desde)}). Se estima de hoy en adelante: borra esos renglones` });
  }
  const abarca = Math.round((Date.parse(hasta) - Date.parse(desde)) / 86_400_000) + 1;
  if (abarca > MAX_DIAS) {
    problemas.push({ fila: null, motivo: `Va del ${corta(desde)} al ${corta(hasta)}: son ${abarca} días y el máximo es ${MAX_DIAS}. Revisa el año de las fechas` });
  } else {
    const faltan: string[] = [];
    for (let f = desde; f < hasta; f = masDias(f, 1)) if (!dias.has(f)) faltan.push(f);
    if (faltan.length) problemas.push({ fila: null, motivo: `Falta${faltan.length === 1 ? '' : 'n'} ${faltan.length} día${faltan.length === 1 ? '' : 's'}: ${tramos(faltan)}. Van todos, también sábados y domingos` });
    const sinMarcar = inhabilesEntreSemana(desde, hasta).filter((x) => dias.has(x.fecha) && !dias.get(x.fecha)?.inhabil);
    for (const x of sinMarcar) problemas.push({ fila: dias.get(x.fecha)?.fila ?? null, motivo: `el ${corta(x.fecha)} el banco no abre (${x.motivo}): marca «Inhábil» con Sí` });
  }

  const suma = (k: (typeof MONTOS)[number]) => orden.reduce((t, d) => {
    const [g, canal] = k.startsWith('tope_') ? [d.tope, k.slice(5)] : [d.estimado, k];
    return t + Math.round(g[canal as 'bancos' | 'caja_general'] * 100);
  }, 0);
  if (!problemas.length && suma('bancos') + suma('caja_general') === 0) problemas.push({ fila: null, motivo: 'Todos los montos están en cero' });
  // El renglón «Total» es el control del propio archivo. Se tolera un peso: los días pueden venir redondeados.
  if (!problemas.length && total) {
    for (const k of MONTOS) {
      const dice = total.cent[k];
      if (dice !== undefined && Math.abs(dice - suma(k)) > 100) {
        problemas.push({ fila: total.fila, motivo: `el total de «${COLUMNAS_DEL_ESTIMADO[k]}» dice ${pesos(dice)} y los días suman ${pesos(suma(k))}` });
      }
    }
  }
  if (problemas.length) return { ok: false, problemas: problemas.sort((a, b) => (a.fila ?? 0) - (b.fila ?? 0)) };

  const oficiales = new Set(inhabilesEntreSemana(desde, hasta).map((x) => x.fecha));
  const deMas = orden.filter((d) => d.inhabil && !oficiales.has(d.fecha) && ![0, 6].includes(new Date(`${d.fecha}T12:00:00Z`).getUTCDay()));
  return {
    ok: true, desde, hasta,
    dias: orden.map(({ fila: _fila, ...d }) => d),
    inhabiles: orden.filter((d) => d.inhabil).map((d) => d.fecha),
    avisos: deMas.map((d) => `El ${corta(d.fecha)} viene como inhábil y no está en la lista de la CNBV: ese día no tendrá tope de pago`),
  };
}

function faltanColumnas(): string {
  return `No encontré la tabla. Una hoja tiene que traer estas columnas: ${COLUMNAS.map((k) => COLUMNAS_DEL_ESTIMADO[k]).join(', ')}. Descarga la plantilla`;
}

/** Abre el `.xlsx` y lee la única hoja que trae las seis columnas. El libro puede traer más hojas. */
export async function leerLibro(archivo: Buffer, hoy: string): Promise<LecturaDelEstimado> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(archivo as unknown as ArrayBuffer);
  } catch {
    return { ok: false, problemas: [{ fila: null, motivo: 'No se pudo abrir. Tiene que ser un archivo de Excel (.xlsx)' }] };
  }
  const conTabla = wb.worksheets
    .filter((ws) => ws.rowCount <= 5000)
    .map((ws) => {
      const tabla: unknown[][] = [];
      ws.eachRow({ includeEmpty: true }, (row, n) => {
        const fila: unknown[] = [];
        // ⛔ El resultado de una fórmula se toma de `result`: `value` lo pierde cuando es 0 (exceljs copia sólo lo que no es
        // falso), y la caja de los domingos es 0. *Cifra: el Excel de Finanzas salió rechazado por 19 días buenos.*
        row.eachCell({ includeEmpty: true }, (c, k) => { fila[k - 1] = c.type === ExcelJS.ValueType.Formula ? { formula: true, result: c.result } : c.value; });
        tabla[n - 1] = fila;
      });
      return { hoja: ws.name, tabla: Array.from(tabla, (r) => r ?? []) };
    })
    .filter((h) => encabezado(h.tabla));
  if (conTabla.length > 1) {
    return { ok: false, problemas: [{ fila: null, motivo: `Hay ${conTabla.length} hojas con esas columnas (${conTabla.map((h) => h.hoja).join(', ')}): deja sólo una` }] };
  }
  return leerTabla(conTabla[0]?.tabla ?? [], hoy);
}
