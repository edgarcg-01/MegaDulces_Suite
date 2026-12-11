/**
 * `[PGP.215]` **La nómina provisionada** (anexo CR §3.5; DCR3, DCR7, DCR12) — las reglas puras. La escritura vive en
 * `libs/finance/src/lib/charge-contracts/provision-de-nomina.sql.ts`; aquí no hay base ni reloj: `hoy` llega de fuera.
 *
 * Lo medido en prod (C0, 2026-11-30, del 1-oct al 28-nov) y que fija estas reglas:
 *  · El gasto de nómina es el `X-A-10` del acreedor de nómina, y su texto dice la semana: «NOM SEM: 47 (2026)» es la
 *    semana ISO 47, la del viernes 20-nov (199 de 225 gastos, 93 % del importe). Sin ese texto, «el viernes en o antes
 *    de su fecha» acierta en 193 de 199.
 *  · El gasto se pasa el viernes, el sábado o el martes siguiente: NUNCA antes del día de pago.
 *  · El banco paga la nómina de lunes a viernes (los cheques se cobran días después): la semana del banco va del sábado
 *    al viernes. La categoría «nómina» de la descarga llega con el pago de Kepler casado, así que el viernes de hace
 *    menos de 7 días todavía no está completo: para estimar sólo cuentan los viernes «cerrados».
 */
// `sumarDias` y `diaIso` ya existían en contracts (Existencia histórica y el Calendario de compras): se REUSAN (ADR-056).
// La semana ISO no existía como primitivo compartido (sólo un método privado de la analítica semanal): nace aquí.
import { diaIso } from '../http/purchase-calendar.contract';
import { sumarDias } from '../http/existencia-historico.contract';

/** El día de pago de la nómina: el viernes (ISO 5). */
export const DIA_DE_NOMINA = 5;
/** DCR7: la provisión se estima con lo pagado los últimos 4 viernes. */
export const VIERNES_PARA_ESTIMAR = 4;
/** Un viernes cuenta para estimar cuando ya pasaron 7 días: antes, el banco todavía no lo categoriza entero. */
export const DIAS_PARA_CERRAR_UN_VIERNES = 7;
/** Cuántas semanas se provisionan por adelantado: la de hoy y la siguiente. */
export const SEMANAS_POR_PROVISIONAR = 2;
/** El destino que se escribe en la transferencia de la provisión: la dispersión la hace Tesorería fuera del Calendario. */
export const DESTINO_DE_LA_NOMINA = 'Dispersión de nómina';

const DIA_MS = 86_400_000;
const dos = (n: number): string => String(n).padStart(2, '0');
const redondo = (n: number): number => Math.round(n * 100) / 100;

/** La semana ISO de una fecha, como periodo: `2026-W48`. El año es el del jueves de esa semana. */
export function semanaIso(fecha: string): string {
  const jueves = sumarDias(fecha, 4 - diaIso(fecha));
  const anio = Number(jueves.slice(0, 4));
  const semana = Math.floor((Date.parse(`${jueves}T00:00:00Z`) - Date.UTC(anio, 0, 1)) / DIA_MS / 7) + 1;
  return `${anio}-W${dos(semana)}`;
}

/** ¿Es un periodo semanal (`YYYY-Www`, de la 01 a la 53)? El mismo patrón que el CHECK de la base. */
export function esPeriodoSemanal(periodo: string): boolean {
  return /^[0-9]{4}-W(0[1-9]|[1-4][0-9]|5[0-3])$/.test(periodo);
}

/** El día `dia` (1 lunes … 7 domingo) de una semana ISO. `null` si la semana no existe (la 53 de un año que no la tiene). */
export function fechaDeLaSemana(periodo: string, dia: number): string | null {
  if (!esPeriodoSemanal(periodo) || !(dia >= 1 && dia <= 7)) return null;
  const [anio, sem] = [Number(periodo.slice(0, 4)), Number(periodo.slice(6))];
  const cuatroDeEnero = `${anio}-01-04`;
  const lunesDeLaPrimera = sumarDias(cuatroDeEnero, 1 - diaIso(cuatroDeEnero));
  const fecha = sumarDias(lunesDeLaPrimera, (sem - 1) * 7 + (dia - 1));
  return semanaIso(fecha) === periodo ? fecha : null;
}

/** El viernes de la semana del banco (sábado → viernes) en que cae una fecha: el viernes en o después de ella. */
export function viernesDelBanco(fecha: string): string {
  return sumarDias(fecha, (DIA_DE_NOMINA - diaIso(fecha) + 7) % 7);
}

/** El viernes en o antes de una fecha: el de un gasto que no dice su semana (nunca se pasa antes del viernes). */
export function viernesEnOAntes(fecha: string): string {
  return sumarDias(fecha, -((diaIso(fecha) - DIA_DE_NOMINA + 7) % 7));
}

/** DCR7: los viernes con los que se estima, del más reciente al más viejo. Sólo los de hace 7 días o más. */
export function viernesCerrados(hoy: string, n: number = VIERNES_PARA_ESTIMAR): string[] {
  const primero = viernesEnOAntes(sumarDias(hoy, -DIAS_PARA_CERRAR_UN_VIERNES));
  return Array.from({ length: Math.max(0, n) }, (_, k) => sumarDias(primero, -7 * k));
}

/** Las semanas que se provisionan desde `hoy`: la de hoy y las siguientes. */
export function semanasPorProvisionar(hoy: string, semanas: number = SEMANAS_POR_PROVISIONAR): string[] {
  return Array.from({ length: Math.max(0, semanas) }, (_, k) => semanaIso(sumarDias(hoy, 7 * k)));
}

/**
 * Los días de pago que se provisionan desde `hoy`, con `dia` el de la nómina (1 lunes … 7 domingo): el de esta semana si
 * todavía no pasa, y el de la siguiente. Un día inválido no da ninguno. Es la regla del servidor
 * (`programarProvisionesDeNomina`) y la del texto de «al confirmar»: un sábado sólo entra la semana que viene.
 */
export function provisionesPorProgramar(hoy: string, dia: number, semanas: number = SEMANAS_POR_PROVISIONAR): { periodo: string; fecha: string }[] {
  const out: { periodo: string; fecha: string }[] = [];
  for (const periodo of semanasPorProvisionar(hoy, semanas)) {
    const fecha = fechaDeLaSemana(periodo, dia);
    if (fecha && fecha >= hoy) out.push({ periodo, fecha });
  }
  return out;
}

/** Cuántas veces cae el día `dia` (1 lunes … 7 domingo) en un mes (`YYYY-MM`): 4 o 5. */
export function vecesEnElMes(mes: string, dia: number): number {
  const [a, m] = mes.split('-').map(Number);
  const ultimo = new Date(Date.UTC(a, m, 0)).getUTCDate();
  let n = 0;
  for (let d = 1; d <= ultimo; d++) if (diaIso(`${mes}-${dos(d)}`) === dia) n++;
  return n;
}

// ─── La semana de un gasto de Kepler ─────────────────────────────────────────────────────────────

export interface SemanaDelGasto {
  /** La semana ISO (`2026-W47`). */
  periodo: string;
  /** Su viernes. */
  viernes: string;
  /** De dónde salió: el texto del gasto («NOM SEM: 47 (2026)») o, si no lo dice, su fecha. */
  por: 'texto' | 'fecha';
}

const SEMANA_EN_EL_TEXTO = /SEM\s*:?\s*(\d{1,2})\s*\(\s*(\d{4})\s*\)/i;

/**
 * A qué semana de nómina corresponde un gasto: la que dice su texto; si no la dice, la del viernes en o antes de su fecha.
 * ⛔ El texto se toma SÓLO si su viernes no cae después de la fecha del gasto: la nómina nunca se pasa antes del día de
 * pago (C0 del anexo CR §3.5). Hasta 2026 la numeración de Kepler y la semana ISO coinciden, así que el C0 no las distingue;
 * en un año cuyo 1-ene es viernes (2027) una numeración «semana 1 = la del 1-ene» va una semana ADELANTE de la ISO, y
 * tomarla daría por cubierta con el gasto la provisión de la semana siguiente, todo el año (revisión del PR, 2026-12-10).
 */
export function semanaDelGasto(texto: string | null | undefined, fecha: string): SemanaDelGasto {
  const m = SEMANA_EN_EL_TEXTO.exec(String(texto ?? ''));
  if (m) {
    const periodo = `${m[2]}-W${dos(Number(m[1]))}`;
    const viernes = fechaDeLaSemana(periodo, DIA_DE_NOMINA);
    if (viernes && viernes <= fecha) return { periodo, viernes, por: 'texto' };
  }
  const viernes = viernesEnOAntes(fecha);
  return { periodo: semanaIso(viernes), viernes, por: 'fecha' };
}

/**
 * Qué sucursales se espera que pasen el gasto de una semana: las que lo pasaron en alguna de las 4 semanas anteriores.
 * Se deriva de los datos, no se escribe a mano (hoy son las 9). `semanasConGasto`: periodo → sucursales con gasto.
 */
export function sucursalesEsperadas(periodo: string, semanasConGasto: ReadonlyMap<string, ReadonlySet<string>>): string[] {
  const viernes = fechaDeLaSemana(periodo, DIA_DE_NOMINA);
  if (!viernes) return [];
  const out = new Set<string>();
  for (let k = 1; k <= VIERNES_PARA_ESTIMAR; k++) {
    for (const s of semanasConGasto.get(semanaIso(sumarDias(viernes, -7 * k))) ?? []) out.add(s);
  }
  return [...out].sort();
}

// ─── DCR7: la estimación ─────────────────────────────────────────────────────────────────────────

export interface NominaDelViernes { viernes: string; importe: number }
export interface EstimadoDeNomina {
  /** La suma de los viernes cerrados entre cuántos son: un viernes sin nómina cuenta como cero (DCR7 tal cual). */
  importe: number;
  viernes: NominaDelViernes[];
}

export function estimarProvision(pagos: readonly NominaDelViernes[], cerrados: readonly string[]): EstimadoDeNomina {
  const viernes = cerrados.map((v) => ({ viernes: v, importe: redondo(pagos.filter((p) => p.viernes === v).reduce((s, p) => s + Number(p.importe), 0)) }));
  const total = viernes.reduce((s, v) => s + v.importe, 0);
  return { importe: cerrados.length ? redondo(total / cerrados.length) : 0, viernes };
}

/** ¿La cuenta paga nómina cada viernes? Sólo así se propone su contrato: las ocasionales yerran de 90 % a 13,000 % (C0). */
export function pagaNominaCadaViernes(pagos: readonly NominaDelViernes[], cerrados: readonly string[]): boolean {
  return cerrados.length === VIERNES_PARA_ESTIMAR && cerrados.every((v) => pagos.some((p) => p.viernes === v && Number(p.importe) > 0));
}

/** Cómo paga la cuenta su nómina: en cheques si más de la mitad del importe salió en cheques; si no, transferencias. */
export function metodoDeLaNomina(cheques: number, total: number): 'cheque' | 'transferencia' {
  return total > 0 && cheques / total > 0.5 ? 'cheque' : 'transferencia';
}

// ─── DCR3 + DCR12: qué hacer con la provisión de una semana ──────────────────────────────────────

export type AccionDeProvision = 'apartar' | 'pagada_por_el_banco' | 'cubierta_por_el_gasto' | 'cubierta_por_lo_programado';
export interface DecisionDeProvision {
  /**
   * `apartar` = sigue viva con `importe`. Las demás la RETIRAN: una provisión no es un pago (2026-11-30: Tesorería programa y
   * marca pagada en el Calendario la nómina real, y las salidas del banco son de esos pagos).
   */
  accion: AccionDeProvision;
  /** Lo que se aparta (`apartar`) o lo que pagó el banco (`pagada_por_el_banco`); 0 si la cubre el gasto o lo programado. */
  importe: number;
  /** Las sucursales que todavía no pasan su gasto de esa semana. */
  faltan: string[];
  /** `false` si no hay con qué medir el gasto (sin acreedor de Kepler o sin historia): nunca se da por cubierta. */
  gasto_medido: boolean;
}

/**
 * DCR12, «con lo primero»:
 *  1. Si el banco ya pagó nómina de esa semana desde la cuenta y el viernes ya pasó (o ya pagó al menos lo estimado),
 *     la provisión queda **pagada con lo que salió del banco**. Si falta el gasto de alguna sucursal, se dice cuál.
 *  2. Si no, y todas las sucursales esperadas ya pasaron su gasto (DCR3), la provisión **desaparece**: los documentos
 *     reales ya están en Kepler.
 *  3. Si no, y la nómina REAL de la semana que Tesorería ya programó en el Calendario desde esa cuenta, más lo que el
 *     banco ya pagó, cubre lo estimado, también se retira: ya no queda nada que apartar.
 *  4. Si no, se **aparta** lo estimado menos lo que el banco ya pagó (los cheques que ya se cobraron) y menos lo programado
 *     (eso ya cuenta como pago con cuenta en el aviso de saldo). Pasado el viernes sin pago ni gasto, se queda (vencida):
 *     nunca se borra sola.
 */
export function decidirProvision(p: {
  hoy: string; viernes: string; estimado: number; pagado: number;
  /** La nómina real de la semana ya programada en el Calendario desde esa cuenta (pendiente o pagada). */
  programado?: number;
  esperadas: readonly string[] | null; conGasto: readonly string[];
}): DecisionDeProvision {
  const gasto_medido = !!p.esperadas && p.esperadas.length > 0;
  const faltan = gasto_medido ? (p.esperadas as readonly string[]).filter((s) => !p.conGasto.includes(s)).sort() : [];
  const pagado = redondo(Math.max(0, Number(p.pagado) || 0));
  const programado = redondo(Math.max(0, Number(p.programado) || 0));
  const estimado = redondo(Math.max(0, Number(p.estimado) || 0));
  if (pagado > 0 && (p.hoy > p.viernes || pagado >= estimado - 0.005)) return { accion: 'pagada_por_el_banco', importe: pagado, faltan, gasto_medido };
  if (gasto_medido && !faltan.length) return { accion: 'cubierta_por_el_gasto', importe: 0, faltan, gasto_medido };
  const falta = redondo(estimado - pagado - programado);
  if (falta <= 0.005) return { accion: 'cubierta_por_lo_programado', importe: 0, faltan, gasto_medido };
  return { accion: 'apartar', importe: falta, faltan, gasto_medido };
}

/** La llave de la «serie» de nómina de una cuenta: el renglón del contrato la cita, y así una rechazada no se vuelve a proponer. */
export const serieDeNomina = (cuentaId: string): string => `nomina|${cuentaId}`;

/** La nota de la provisión en el Calendario, en llano. */
export function notaDeProvision(d: { viernes_usados: readonly NominaDelViernes[]; metodo: 'cheque' | 'transferencia' }): string {
  const usados = d.viernes_usados.map((v) => v.viernes.slice(5).split('-').reverse().join('/')).join(', ');
  const partes = [
    `Provisión de nómina estimada con lo que pagó el banco los viernes ${usados} (DCR7).`,
    'Se cierra sola con lo que pague el banco o cuando las sucursales pasen su gasto (DCR3, DCR12).',
  ];
  if (d.metodo === 'cheque') partes.push('La cuenta paga su nómina sobre todo en cheques.');
  return partes.join(' ');
}
