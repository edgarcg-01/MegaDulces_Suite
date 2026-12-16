import { formatearDinero, warehouseName } from '@megadulces/contracts';
import type {
  HrAsignacionCostoDto, HrCeldaCostoDto, HrClaseCostoDto, HrEtiquetaCostoDto, HrPersonasCostoDto,
} from '@megadulces/contracts';
import type { ConsultaPersonasCosto } from './costo-nomina.service';

/**
 * `[NE.3.4]` R2 — Cómo se agrupa y se dice en pantalla el costo de nómina.
 *
 * Funciones puras, aparte del componente, porque son lo que puede estar mal sin que se vea: una
 * suma por sucursal que no da el total del periodo, una celda «sin asignar» revuelta con las demás,
 * un «Sin área» pintado como cero o un mes a medias leído como completo.
 *
 * El dinero llega en **centavos de MXN enteros** (la nómina no lleva IVA) y se suma en centavos;
 * sólo se convierte a pesos al escribirlo.
 */

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MES = /^\d{4}-(0[1-9]|1[0-2])$/;

export type VistaCosto = 'sucursal' | 'area';
/** `sin` = le falta la sucursal o el área; `sin_asignar` = el departamento no tiene asignación. */
export type TipoFilaCosto = 'normal' | 'sin' | 'sin_asignar';

export interface PeriodoCosto {
  /** `AAAA-MM`, las dos puntas incluidas. */
  desde: string;
  hasta: string;
}

interface Sumas {
  percepcionesCentavos: number;
  cuotasCentavos: number;
  totalCentavos: number;
  /** Centavos por mes (`AAAA-MM`); un mes sin nómina no tiene llave. */
  porMes: Record<string, number>;
}

export interface SubfilaCosto extends Sumas {
  clave: string;
  nombre: string;
  tipo: TipoFilaCosto;
  /** La celda del tablero de cada mes: lo que se abre a sus personas. */
  celdas: Record<string, HrCeldaCostoDto>;
}

export interface GrupoCosto extends Sumas {
  clave: string;
  nombre: string;
  tipo: TipoFilaCosto;
  hijos: SubfilaCosto[];
}

export interface AvisosCosto {
  /** `propuesta` = todo sale de propuestas; `parte_propuesta` = una parte. */
  asignacion: 'propuesta' | 'parte_propuesta' | null;
  /** Lo que no tiene área (incluye lo sin asignar, igual que el servidor). */
  sinAreaCentavos: number;
  /** Lo que no tiene sucursal (incluye lo sin asignar, igual que el servidor). */
  sinSucursalCentavos: number;
  sinAsignarCentavos: number;
}

// ── Dinero y porcentajes ────────────────────────────────────────────────────────────────────

/** Centavos a pesos. Lo que no llegó se dice «—», nunca «$0.00». */
export function dinero(c: number | null | undefined): string {
  if (c === null || c === undefined || !Number.isFinite(c)) return '—';
  return formatearDinero(BigInt(Math.round(c)));
}

/** La parte del total, entera. Con total cero no hay porcentaje que decir. */
export function porcentaje(parte: number, total: number): string {
  if (!Number.isFinite(parte) || !Number.isFinite(total) || total <= 0) return '—';
  const p = (parte * 100) / total;
  if (p === 0) return '0 %';
  if (p > 0 && p < 1) return 'menos de 1 %';
  return `${Math.round(p)} %`;
}

// ── Meses ───────────────────────────────────────────────────────────────────────────────────

/** `2026-03` → «marzo de 2026». */
export function mesLargo(mes: string): string {
  if (!MES.test(mes)) return mes || '—';
  return `${MESES[Number(mes.slice(5, 7)) - 1]} de ${mes.slice(0, 4)}`;
}

/** `2026-03` → «mar», o «mar 2026» si el periodo cruza de año. */
export function mesCorto(mes: string, conAnio = false): string {
  if (!MES.test(mes)) return mes || '—';
  const m = MESES_CORTOS[Number(mes.slice(5, 7)) - 1];
  return conAnio ? `${m} ${mes.slice(0, 4)}` : m;
}

/** «enero a diciembre de 2026» · «marzo de 2026» · «noviembre de 2026 a enero de 2027». */
export function rangoEnPalabras(desde: string, hasta: string): string {
  if (!MES.test(desde) || !MES.test(hasta)) return '—';
  if (desde === hasta) return mesLargo(desde);
  if (desde.slice(0, 4) === hasta.slice(0, 4)) {
    return `${MESES[Number(desde.slice(5, 7)) - 1]} a ${mesLargo(hasta)}`;
  }
  return `${mesLargo(desde)} a ${mesLargo(hasta)}`;
}

/**
 * El día hasta el que hay nómina en un mes que todavía no termina: `null` si el mes está completo
 * (o no es el último). Un mes a medias no se compara como si estuviera completo.
 */
export function diaDeCorte(mes: string, nominaHasta: string | null | undefined): number | null {
  if (!nominaHasta || !/^\d{4}-\d{2}-\d{2}$/.test(nominaHasta) || !MES.test(mes)) return null;
  if (nominaHasta.slice(0, 7) !== mes) return null;
  const [a, m] = mes.split('-').map(Number);
  const ultimo = new Date(Date.UTC(a, m, 0)).getUTCDate();
  const dia = Number(nominaHasta.slice(8, 10));
  return dia < ultimo ? dia : null;
}

/** Los meses con nómina, del más viejo al más nuevo (el servidor los manda al revés). */
export function mesesAscendentes(meses: readonly string[]): string[] {
  return [...new Set(meses.filter((m) => MES.test(m)))].sort();
}

/**
 * ⭐ El periodo con el que abre la pantalla: **el año del mes más reciente, completo hasta ese mes**.
 * Un solo mes engaña: la nómina se paga por semana (un mes con cinco viernes cuesta más que uno con
 * cuatro) y el último mes casi siempre va a medias. El año da la distribución; las columnas por mes
 * dan el cambio mes a mes.
 */
export function periodoPorOmision(meses: readonly string[]): PeriodoCosto | null {
  const asc = mesesAscendentes(meses);
  if (!asc.length) return null;
  const hasta = asc[asc.length - 1];
  const desde = asc.find((m) => m.slice(0, 4) === hasta.slice(0, 4)) ?? hasta;
  return { desde, hasta };
}

/**
 * Un periodo que sí existe en los datos: lo que no es un mes con nómina cae al de por omisión, y un
 * rango al revés se voltea (Postel: se corrige la forma, no se adivina el significado).
 */
export function normalizarPeriodo(
  meses: readonly string[], desde: string | null | undefined, hasta: string | null | undefined,
): PeriodoCosto | null {
  const asc = mesesAscendentes(meses);
  const omision = periodoPorOmision(asc);
  if (!omision) return null;
  const d = desde && asc.includes(desde) ? desde : null;
  const h = hasta && asc.includes(hasta) ? hasta : null;
  if (!d && !h) return omision;
  const a = d ?? omision.desde;
  const b = h ?? omision.hasta;
  return a <= b ? { desde: a, hasta: b } : { desde: b, hasta: a };
}

/** Los meses con nómina dentro del periodo, del más viejo al más nuevo: las columnas. */
export function mesesDelPeriodo(meses: readonly string[], p: PeriodoCosto): string[] {
  return mesesAscendentes(meses).filter((m) => m >= p.desde && m <= p.hasta);
}

export function celdasDelPeriodo(celdas: readonly HrCeldaCostoDto[], p: PeriodoCosto): HrCeldaCostoDto[] {
  return celdas.filter((c) => c.mes >= p.desde && c.mes <= p.hasta);
}

// ── Nombres ─────────────────────────────────────────────────────────────────────────────────

/** Una sucursal se nombra, nunca se numera: el mismo resolvedor de toda la app. */
export function nombreSucursal(et: HrEtiquetaCostoDto | null): string {
  if (!et) return 'Sin sucursal';
  const codigo = et.codigo.trim();
  const n = warehouseName(codigo);
  if (n && n !== codigo) return n;
  return et.nombre || codigo;
}

export function nombreArea(et: HrEtiquetaCostoDto | null): string {
  if (!et) return 'Sin área';
  return et.nombre || et.codigo;
}

export function asignacionEnPalabras(a: HrAsignacionCostoDto): string {
  if (a === 'confirmado') return 'Asignación confirmada por RH';
  if (a === 'propuesto') return 'Asignación propuesta';
  return 'Sin asignar: su departamento no tiene sucursal ni área en esa fecha';
}

/** El título de una celda abierta: «Padre Hidalgo · Ventas», o «Sin asignar». */
export function tituloCelda(c: HrCeldaCostoDto, vista: VistaCosto = 'sucursal'): string {
  if (c.asignacion === 'sin_asignar') return 'Sin asignar';
  const suc = nombreSucursal(c.sucursal);
  const area = nombreArea(c.area);
  return vista === 'area' ? `${area} · ${suc}` : `${suc} · ${area}`;
}

// ── Agrupar ─────────────────────────────────────────────────────────────────────────────────

function vacio(): Sumas {
  return { percepcionesCentavos: 0, cuotasCentavos: 0, totalCentavos: 0, porMes: {} };
}

function sumar(s: Sumas, c: HrCeldaCostoDto): void {
  s.percepcionesCentavos += c.percepcionesCentavos;
  s.cuotasCentavos += c.cuotasCentavos;
  s.totalCentavos += c.totalCentavos;
  s.porMes[c.mes] = (s.porMes[c.mes] ?? 0) + c.totalCentavos;
}

/** Lo que pide el periodo: sus totales y cuánto por mes. */
export function totalesDelPeriodo(celdas: readonly HrCeldaCostoDto[]): Sumas {
  const s = vacio();
  for (const c of celdas) sumar(s, c);
  return s;
}

const RANGO: Record<TipoFilaCosto, number> = { normal: 0, sin: 1, sin_asignar: 2 };

/** El que más cuesta primero; lo que falta asignar, siempre al final y en ese orden. */
function ordenar<T extends { tipo: TipoFilaCosto; totalCentavos: number; nombre: string }>(xs: T[]): T[] {
  return xs.sort((a, b) =>
    RANGO[a.tipo] - RANGO[b.tipo]
    || b.totalCentavos - a.totalCentavos
    || a.nombre.localeCompare(b.nombre, 'es'));
}

/**
 * ⭐ Las celdas del periodo, agrupadas por sucursal (y dentro, por área) o por área (y dentro, por
 * sucursal). Cada celda cae en UN grupo y UN renglón: la suma de los grupos es el total del periodo,
 * y la prueba lo verifica. Lo «sin asignar» es su propio grupo, nunca se revuelve con «Sin área».
 */
export function agruparCosto(
  celdas: readonly HrCeldaCostoDto[], p: PeriodoCosto, vista: VistaCosto,
): GrupoCosto[] {
  const grupos = new Map<string, GrupoCosto>();
  const hijos = new Map<string, Map<string, SubfilaCosto>>();

  for (const c of celdasDelPeriodo(celdas, p)) {
    const sinAsignar = c.asignacion === 'sin_asignar';
    const primero = vista === 'sucursal' ? c.sucursal : c.area;
    const segundo = vista === 'sucursal' ? c.area : c.sucursal;
    const nombrar = (et: HrEtiquetaCostoDto | null, deSucursal: boolean) => (deSucursal ? nombreSucursal(et) : nombreArea(et));

    const gClave = sinAsignar ? 'sin-asignar' : `${vista}:${primero?.codigo ?? ''}`;
    let g = grupos.get(gClave);
    if (!g) {
      g = {
        clave: gClave,
        nombre: sinAsignar ? 'Sin asignar' : nombrar(primero, vista === 'sucursal'),
        tipo: sinAsignar ? 'sin_asignar' : primero ? 'normal' : 'sin',
        hijos: [], ...vacio(),
      };
      grupos.set(gClave, g);
      hijos.set(gClave, new Map());
    }
    sumar(g, c);

    const sClave = sinAsignar ? 'sin-asignar|' : `${gClave}|${segundo?.codigo ?? ''}`;
    const subs = hijos.get(gClave) as Map<string, SubfilaCosto>;
    let s = subs.get(sClave);
    if (!s) {
      s = {
        clave: sClave,
        nombre: sinAsignar ? 'Sin sucursal ni área' : nombrar(segundo, vista !== 'sucursal'),
        tipo: sinAsignar ? 'sin_asignar' : segundo ? 'normal' : 'sin',
        celdas: {}, ...vacio(),
      };
      subs.set(sClave, s);
    }
    sumar(s, c);
    s.celdas[c.mes] = c;
  }

  for (const [clave, g] of grupos) g.hijos = ordenar([...(hijos.get(clave)?.values() ?? [])]);
  return ordenar([...grupos.values()]);
}

// ── Avisos ──────────────────────────────────────────────────────────────────────────────────

/**
 * Los avisos **del periodo elegido**, con la misma regla que el servidor (`nomina-costo.service`):
 * «sin área» y «sin sucursal» incluyen lo sin asignar, porque tampoco tiene área ni sucursal.
 * Se recalculan aquí porque el servidor los da para todos los meses y la pantalla mira un periodo.
 */
export function avisosDelPeriodo(celdas: readonly HrCeldaCostoDto[]): AvisosCosto {
  let propuestas = 0;
  let conAsignacion = 0;
  const r: AvisosCosto = { asignacion: null, sinAreaCentavos: 0, sinSucursalCentavos: 0, sinAsignarCentavos: 0 };
  for (const c of celdas) {
    if (c.area === null) r.sinAreaCentavos += c.totalCentavos;
    if (c.sucursal === null) r.sinSucursalCentavos += c.totalCentavos;
    if (c.asignacion === 'sin_asignar') r.sinAsignarCentavos += c.totalCentavos;
    else {
      conAsignacion++;
      if (c.asignacion === 'propuesto') propuestas++;
    }
  }
  if (propuestas > 0) r.asignacion = propuestas === conAsignacion ? 'propuesta' : 'parte_propuesta';
  return r;
}

export function textoAsignacion(a: AvisosCosto['asignacion']): string | null {
  if (a === 'propuesta') return 'Asignación propuesta: RH no la ha confirmado.';
  if (a === 'parte_propuesta') return 'Parte de la asignación es propuesta: RH no la ha confirmado.';
  return null;
}

export const TEXTO_SIN_CLASIFICAR = 'Hay cuotas patronales sin clasificar: el costo está incompleto hasta que RH las clasifique.';

/** Por qué un concepto no entró al costo, en palabras de RH. */
export function porqueAparte(clase: HrClaseCostoDto): string {
  if (clase === 'subtotal') return 'Es la suma de otras cuotas: sumarlo las contaría dos veces.';
  if (clase === 'no_es_costo') return 'No es costo de la empresa.';
  if (clase === 'cuota_patronal') return 'Cuota patronal fuera de su vigencia.';
  return 'Sin clasificar: falta que RH diga si es costo.';
}

// ── La celda abierta ────────────────────────────────────────────────────────────────────────

/** Lo que se le pide al servidor para abrir una celda: la misma llave con la que la armó. */
export function consultaDeCelda(c: HrCeldaCostoDto): ConsultaPersonasCosto {
  const sinAsignar = c.asignacion === 'sin_asignar';
  return {
    mes: c.mes,
    sucursal: sinAsignar ? null : c.sucursal?.codigo ?? null,
    area: sinAsignar ? null : c.area?.codigo ?? null,
    sinAsignar,
  };
}

/** Las personas suman lo mismo que la celda del tablero: es la misma cuenta y se comprueba. */
export function cuadraConCelda(p: HrPersonasCostoDto, c: HrCeldaCostoDto): boolean {
  const suma = p.personas.reduce((t, x) => t + x.totalCentavos, 0);
  return p.totalCentavos === c.totalCentavos && suma === c.totalCentavos;
}

/** Suma de lo que se ve (con la búsqueda puesta), para el renglón de total. */
export function sumaDe<T>(xs: readonly T[], f: (x: T) => number): number {
  return xs.reduce((t, x) => t + (f(x) || 0), 0);
}
