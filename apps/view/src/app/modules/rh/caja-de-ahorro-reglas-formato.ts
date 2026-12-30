/**
 * `[CAH.1.4r]` Reglas del préstamo — lo que la pantalla dice, puro y probado aparte.
 *
 * Nada aquí habla con el servidor ni con el reloj: recibe lo leído y devuelve filas y palabras.
 */
import type {
  BaseDeLaTasaHttp, CierreDelCicloHttp, CondicionDelSolicitanteHttp, ReglasDelPrestamoHttp, TasaDelPrestamoHttp, TopeDelPrestamoHttp,
} from '@megadulces/contracts';
import { pesos } from './caja-de-ahorro-formato';
import { centavosDePesos } from './caja-de-ahorro-padron-formato';

/** Lo que rige hoy de una condición en un plazo, y lo que ya está programado para después. */
export interface CeldaDeTasa {
  readonly vigente: TasaDelPrestamoHttp | null;
  readonly programada: TasaDelPrestamoHttp | null;
}

/** Un plazo, con su tasa para socios y para quien no es socio. */
export interface FilaDePlazo {
  readonly semanas: number;
  readonly socio: CeldaDeTasa;
  readonly noSocio: CeldaDeTasa;
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto',
  'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** `2026-12-29` → «29 de diciembre de 2026». Sin hora: una regla rige por días. */
export function fechaLarga(iso: string | null | undefined): string {
  if (!iso) return '—';
  const [a, m, d] = iso.split('-').map(Number);
  if (!a || !m || !d) return '—';
  return `${d} de ${MESES[m - 1]} de ${a}`;
}

/** `'4.0000'` → «4 %», `'0.4000'` → «0.4 %». Sin ceros de relleno. */
export function porciento(pct: string | null | undefined): string {
  if (pct === null || pct === undefined || pct === '') return '—';
  const limpio = String(pct).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
  return `${limpio} %`;
}

/** La tasa como se lee en la tabla: la de todo el plazo, que es la que cobra el préstamo. */
export function tasaEnPalabras(t: TasaDelPrestamoHttp): string {
  return t.tasaDelPlazoPct === null ? '—' : `${porciento(t.tasaDelPlazoPct)} del plazo`;
}

/** Cómo se fijó, si fue por semana: «0.4 % por semana». Si se fijó por plazo, no se repite. */
export function comoSeFijo(t: TasaDelPrestamoHttp): string {
  return t.base === 'semanal' ? `${porciento(t.tasaPct)} por semana` : '';
}

const celda = (tasas: readonly TasaDelPrestamoHttp[], semanas: number, condicion: CondicionDelSolicitanteHttp): CeldaDeTasa => {
  const de = tasas.filter((t) => t.semanas === semanas && t.condicion === condicion);
  const programadas = de.filter((t) => t.momento === 'programada').sort((a, b) => a.desde.localeCompare(b.desde));
  return { vigente: de.find((t) => t.momento === 'vigente') ?? null, programada: programadas[0] ?? null };
};

/** Un renglón por plazo que rige hoy o está programado, ordenado de corto a largo. Lo cerrado va al historial. */
export function filasDePlazos(r: ReglasDelPrestamoHttp | null): FilaDePlazo[] {
  if (!r) return [];
  const vivos = r.tasas.filter((t) => t.momento !== 'cerrada');
  const semanas = [...new Set(vivos.map((t) => t.semanas))].sort((a, b) => a - b);
  return semanas.map((s) => ({ semanas: s, socio: celda(vivos, s, 'socio'), noSocio: celda(vivos, s, 'no_socio') }));
}

export function topeVigente(r: ReglasDelPrestamoHttp | null): TopeDelPrestamoHttp | null {
  return r?.topes.find((t) => t.momento === 'vigente') ?? null;
}

export function topeProgramado(r: ReglasDelPrestamoHttp | null): TopeDelPrestamoHttp | null {
  return r?.topes.filter((t) => t.momento === 'programada').sort((a, b) => a.desde.localeCompare(b.desde))[0] ?? null;
}

/** El tope en palabras, con su base: es lo que se entrega, sin interés ni cargos. */
export function topeEnPalabras(t: TopeDelPrestamoHttp | null): string {
  return t ? `${pesos(t.maximoMinor)} por persona` : 'Sin tope';
}

/** Un renglón del historial: una regla que ya no rige. */
export interface ReglaPasada {
  readonly id: string;
  readonly que: string;
  readonly valor: string;
  readonly desde: string;
  readonly hasta: string;
  readonly autoridad: string;
}

/** Lo que ya no rige, lo más reciente primero. */
export function historial(r: ReglasDelPrestamoHttp | null): ReglaPasada[] {
  if (!r) return [];
  const para = (c: CondicionDelSolicitanteHttp) => (c === 'socio' ? 'socios' : 'quien no es socio');
  const tasas = r.tasas.filter((t) => t.momento === 'cerrada').map((t): ReglaPasada & { orden: string } => ({
    id: t.id, que: `Tasa a ${t.semanas} semanas, ${para(t.condicion)}`, valor: tasaEnPalabras(t),
    desde: t.desde, hasta: t.hasta ?? '', autoridad: t.autoridad, orden: t.hasta ?? '',
  }));
  const topes = r.topes.filter((t) => t.momento === 'cerrada').map((t): ReglaPasada & { orden: string } => ({
    id: t.id, que: 'Tope por persona', valor: pesos(t.maximoMinor),
    desde: t.desde, hasta: t.hasta ?? '', autoridad: t.autoridad, orden: t.hasta ?? '',
  }));
  return [...tasas, ...topes].sort((a, b) => b.orden.localeCompare(a.orden)).map(({ orden: _o, ...x }) => x);
}

/** Lo que falta para prestar, en una línea; vacío si no falta nada. */
export function faltaEnPalabras(r: ReglasDelPrestamoHttp | null): string {
  if (!r || !r.faltaParaPrestar.length) return '';
  const f = r.faltaParaPrestar;
  const lista = f.length === 1 ? f[0] : `${f.slice(0, -1).join(', ')} y ${f[f.length - 1]}`;
  return `Todavía no se puede prestar: falta ${lista}.`;
}

// ── Los formularios ──────────────────────────────────────────────────────────────────────────

export interface FormaDeTasa {
  readonly condicion: CondicionDelSolicitanteHttp;
  readonly semanas: string;
  readonly tasa: string;
  readonly base: BaseDeLaTasaHttp;
  readonly desde: string;
  readonly autoridad: string;
}

/** `'0.4'` o `'0.40 %'` → `'0.4'`; `null` si no es un porcentaje con hasta cuatro decimales. */
export function tasaTecleada(texto: string): string | null {
  const limpio = (texto ?? '').replace(/[%\s]/g, '').replace(',', '.');
  return /^\d{1,3}(\.\d{1,4})?$/.test(limpio) ? limpio : null;
}

/** Las semanas del plazo; `null` si no es un entero de 1 a 52. */
export function semanasTecleadas(texto: string): number | null {
  const n = Number((texto ?? '').trim());
  return Number.isInteger(n) && n >= 1 && n <= 52 ? n : null;
}

/** La tasa de todo el plazo que resulta de lo tecleado, para verla antes de guardar. */
export function tasaDelPlazoPrevia(f: FormaDeTasa): string {
  const t = tasaTecleada(f.tasa);
  const s = semanasTecleadas(f.semanas);
  if (t === null || s === null) return '';
  const [ent, dec = ''] = t.split('.');
  const ppm = BigInt(ent) * 10_000n + BigInt((dec + '0000').slice(0, 4));
  const delPlazo = f.base === 'semanal' ? ppm * BigInt(s) : ppm;
  const texto = `${delPlazo / 10_000n}.${String(delPlazo % 10_000n).padStart(4, '0')}`;
  return `${porciento(texto)} de todo el plazo`;
}

export function queLeFaltaALaTasa(f: FormaDeTasa): string {
  if (semanasTecleadas(f.semanas) === null) return 'Escribe el plazo en semanas, de 1 a 52.';
  if (tasaTecleada(f.tasa) === null) return 'Escribe la tasa, como 0.4.';
  if (!f.desde) return 'Escribe desde qué día rige.';
  if (!f.autoridad.trim()) return 'Escribe quién la dictó.';
  return '';
}

export interface FormaDeTope {
  readonly monto: string;
  readonly desde: string;
  readonly autoridad: string;
}

export function queLeFaltaAlTope(f: FormaDeTope): string {
  if (!centavosDePesos(f.monto)) return 'Escribe el monto por persona.';
  if (!f.desde) return 'Escribe desde qué día rige.';
  if (!f.autoridad.trim()) return 'Escribe quién lo dictó.';
  return '';
}

// ── `[CAH.1.4p]` El cierre del ciclo ─────────────────────────────────────────────────────────

/** El ciclo abierto: el primer cierre que todavía no pasa. Es el que limita el último abono de un préstamo. */
export function cierreAbierto(r: ReglasDelPrestamoHttp | null): CierreDelCicloHttp | null {
  if (!r) return null;
  return [...r.cierres].filter((c) => c.ultimoSabado >= r.hoy).sort((a, b) => a.ultimoSabado.localeCompare(b.ultimoSabado))[0] ?? null;
}

export interface FormaDeCierre {
  readonly year: string;
  readonly ultimoSabado: string;
  readonly autoridad: string;
}

export function queLeFaltaAlCierre(f: FormaDeCierre): string {
  const y = Number(f.year);
  if (!/^\d{4}$/.test(f.year.trim())) return 'Escribe el año del ciclo.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.ultimoSabado)) return 'Escribe el último sábado con descuento.';
  if (new Date(`${f.ultimoSabado}T12:00:00Z`).getUTCDay() !== 6) return 'El último descuento cae en sábado.';
  if (Number(f.ultimoSabado.slice(0, 4)) !== y) return 'El sábado tiene que ser del mismo año del ciclo.';
  if (!f.autoridad.trim()) return 'Escribe quién lo dictó.';
  return '';
}

/** El id del primer campo vacío, para darle el foco al abrir (regla 7). */
export function primerCampoDeLaTasa(f: FormaDeTasa): string {
  if (semanasTecleadas(f.semanas) === null) return 'rg-semanas';
  if (tasaTecleada(f.tasa) === null) return 'rg-tasa';
  if (!f.desde) return 'rg-desde';
  if (!f.autoridad.trim()) return 'rg-autoridad';
  return 'rg-guardar-tasa';
}
