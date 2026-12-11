/**
 * `[PGP.210]` **El contrato que sustenta un cargo del banco** (anexo CR §3.1, DCR2 de Francisco: «la Suite debe llevar esos
 * contratos; todos los cargos tienen que estar sustentados por contratos»).
 *
 * Un contrato dice quién cobra, desde qué cuenta, qué días y cuánto, y si ya lo confirmó Tesorería (DCR1: «el sistema
 * propone, Tesorería confirma»). Si cobra varios conceptos (capital + interés + IVA), cada concepto es un renglón; un
 * renglón «por tabla» lleva su tabla de amortización (DCR8).
 *
 * Aquí viven el vocabulario (las listas que aceptan los CHECK de `finance.charge_contracts`, `_lines` y `_schedule`: la
 * prueba exige que sean las mismas) y las reglas puras: cómo se clasifica una serie del banco, cómo se agrupan las
 * propuestas y qué le falta a un contrato para confirmarse. La lectura y la escritura viven en `libs/finance`.
 */
import { DIA_DE_NOMINA, fechaDeLaSemana, semanasPorProvisionar, vecesEnElMes } from './provision-de-nomina.contract';

export type TipoContratoCargo =
  | 'arrendamiento' | 'credito' | 'seguro' | 'fonacot' | 'cuota_comision' | 'servicio' | 'nomina' | 'por_clasificar';
export type EstadoContratoCargo = 'propuesto' | 'confirmado' | 'terminado' | 'cancelado';
export type OrigenContratoCargo = 'historia' | 'manual';
export type CadenciaContratoCargo = 'mensual' | 'semanal';
export type ConceptoRenglonCargo = 'renta' | 'capital' | 'interes' | 'iva' | 'seguro' | 'comision' | 'otro';
export type ReglaImporteCargo = 'fijo' | 'tabla' | 'estimado';

/** `por_clasificar` sólo vive en una propuesta (o en una cancelada): para confirmar hay que decir qué es. */
export const TIPOS_CONTRATO_CARGO: readonly TipoContratoCargo[] = ['arrendamiento', 'credito', 'seguro', 'fonacot', 'cuota_comision', 'servicio', 'nomina', 'por_clasificar'];
export const ESTADOS_CONTRATO_CARGO: readonly EstadoContratoCargo[] = ['propuesto', 'confirmado', 'terminado', 'cancelado'];
export const ORIGENES_CONTRATO_CARGO: readonly OrigenContratoCargo[] = ['historia', 'manual'];
export const CADENCIAS_CONTRATO_CARGO: readonly CadenciaContratoCargo[] = ['mensual', 'semanal'];
export const CONCEPTOS_RENGLON_CARGO: readonly ConceptoRenglonCargo[] = ['renta', 'capital', 'interes', 'iva', 'seguro', 'comision', 'otro'];
export const REGLAS_IMPORTE_CARGO: readonly ReglaImporteCargo[] = ['fijo', 'tabla', 'estimado'];

export const NOMBRE_TIPO_CONTRATO_CARGO: Record<TipoContratoCargo, string> = {
  arrendamiento: 'Arrendamiento', credito: 'Crédito', seguro: 'Seguro', fonacot: 'FONACOT', cuota_comision: 'Cuota de comisión',
  servicio: 'Servicio', nomina: 'Nómina', por_clasificar: 'Por clasificar',
};

// ─── Clasificar una serie del banco (lo que propone el detector, [PGP.209]) ─────────────────────

export interface ClasificacionDeSerie { tipo: TipoContratoCargo; concepto: ConceptoRenglonCargo; porque: string }

/**
 * Reglas EXPLÍCITAS por la cabeza del concepto con que el banco cobra (medidas el 2026-11-25 sobre las 47 series
 * vigentes: 33 se clasifican, 14 quedan por clasificar). Lo que no casa con ninguna queda `por_clasificar`: el concepto
 * del banco no dice qué es (la domiciliación de una arrendadora y la de un seguro se ven iguales), y adivinarlo es lo
 * que la regla 10 prohíbe.
 */
const POR_CABEZA: readonly { re: RegExp; tipo: TipoContratoCargo; concepto: ConceptoRenglonCargo; porque: string }[] = [
  { re: /^PAGO DE CAPITAL$/, tipo: 'credito', concepto: 'capital', porque: 'el banco lo cobra como «pago de capital»' },
  { re: /^PAGO DE INTERESES$/, tipo: 'credito', concepto: 'interes', porque: 'el banco lo cobra como «pago de intereses»' },
  { re: /^INTERESES NO REALES$/, tipo: 'credito', concepto: 'interes', porque: 'el banco lo cobra como «intereses no reales» del crédito' },
  { re: /^PAGO DE IVA$/, tipo: 'credito', concepto: 'iva', porque: 'el banco lo cobra como «pago de IVA» junto con el crédito' },
  { re: /^(IVA|I V A|COBRO IVA)\b/, tipo: 'cuota_comision', concepto: 'iva', porque: 'es el IVA de una comisión del banco' },
  { re: /^(COM|COMISION|CUOTA|RENTA TERMINAL|SERV BANCA|ADMINISTRACION RENTA|FACTURACION PENALIZACION)\b/, tipo: 'cuota_comision', concepto: 'comision', porque: 'es una comisión fija del banco' },
];

export function clasificarSerie(cabeza: string, categoria: string | null): ClasificacionDeSerie {
  const c = String(cabeza ?? '').trim().toUpperCase();
  const porCabeza = POR_CABEZA.find((r) => r.re.test(c));
  if (porCabeza && porCabeza.tipo === 'credito') return { tipo: porCabeza.tipo, concepto: porCabeza.concepto, porque: porCabeza.porque };
  if (categoria === 'comision_bancaria') return { tipo: 'cuota_comision', concepto: 'comision', porque: 'Bancos la clasificó como comisión bancaria' };
  if (categoria === 'iva_acreditable') return { tipo: 'cuota_comision', concepto: 'iva', porque: 'Bancos la clasificó como IVA acreditable de una comisión' };
  if (porCabeza) return { tipo: porCabeza.tipo, concepto: porCabeza.concepto, porque: porCabeza.porque };
  return { tipo: 'por_clasificar', concepto: 'otro', porque: 'el concepto del banco no dice qué es: lo clasifica Tesorería al confirmar' };
}

/** El número del crédito en el concepto (la primera corrida de 6 dígitos o más), o `null`. */
export function numeroDeCredito(concepto: string | null | undefined): string | null {
  return /\d{6,}/.exec(String(concepto ?? ''))?.[0] ?? null;
}

/** Una serie vigente de `finance.v_recurring_bank_charges`, con lo que hace falta para proponerla. */
export interface SerieParaProponer {
  series_key: string;
  rule: 'fixed_amount' | 'variable_amount';
  bank_account_id: string;
  concept_head: string;
  latest_concept: string | null;
  category_code: string | null;
  months: number;
  charges: number;
  charges_per_month: number;
  fixed_amount: number | null;
  last_amount: number;
  min_amount: number;
  max_amount: number;
  first_charge_date: string;
  last_charge_date: string;
  min_day: number;
  max_day: number;
  movement_dates: string[];
}

export interface RenglonPropuesto {
  concepto: ConceptoRenglonCargo;
  descripcion: string;
  cabeza_banco: string;
  regla_importe: ReglaImporteCargo;
  importe_fijo: number | null;
  cargos_por_periodo: number;
  series_key: string;
}

export interface EvidenciaDeSerie {
  series_key: string;
  regla: 'fixed_amount' | 'variable_amount';
  meses: number;
  cargos: number;
  primero: string;
  ultimo: string;
  importe_fijo: number | null;
  ultimo_importe: number;
  minimo: number;
  maximo: number;
  fechas: string[];
  porque: string;
  /** `[PGP.215]` La nómina: lo que se provisiona cada viernes (el promedio de los 4 viernes cerrados, DCR7). */
  promedio?: number;
}

export interface PropuestaDeContrato {
  tipo: TipoContratoCargo;
  acreedor: string;
  bank_account_id: string;
  dia_desde: number;
  dia_hasta: number;
  inicio: string;
  renglones: RenglonPropuesto[];
  evidencia: EvidenciaDeSerie[];
}

/**
 * Las propuestas de contrato que salen de las series del banco. Una por serie, salvo el crédito: capital, interés e IVA
 * con el MISMO número de crédito en la misma cuenta son UN contrato con varios renglones (no se adivina: el número lo
 * trae el concepto del banco). El acreedor es provisional (lo corrige Tesorería al confirmar).
 */
export function agruparPropuestas(series: readonly SerieParaProponer[]): PropuestaDeContrato[] {
  const grupos = new Map<string, { clas: ClasificacionDeSerie; s: SerieParaProponer }[]>();
  for (const s of series) {
    const clas = clasificarSerie(s.concept_head, s.category_code);
    const num = clas.tipo === 'credito' ? numeroDeCredito(s.latest_concept) : null;
    const llave = num ? `${s.bank_account_id}|credito|${num}` : `serie|${s.series_key}`;
    grupos.set(llave, [...(grupos.get(llave) ?? []), { clas, s }]);
  }
  const ORDEN: Record<ConceptoRenglonCargo, number> = { capital: 1, interes: 2, iva: 3, renta: 4, seguro: 5, comision: 6, otro: 7 };
  return Array.from(grupos.entries()).map(([llave, miembros]) => {
    const m = [...miembros].sort((a, b) => ORDEN[a.clas.concepto] - ORDEN[b.clas.concepto] || a.s.concept_head.localeCompare(b.s.concept_head));
    const num = llave.includes('|credito|') ? llave.split('|')[2] : null;
    const primero = m[0];
    return {
      tipo: primero.clas.tipo,
      acreedor: num ? `Crédito ${num}` : (primero.s.latest_concept?.trim() || primero.s.concept_head).slice(0, 200),
      bank_account_id: primero.s.bank_account_id,
      dia_desde: Math.min(...m.map((x) => x.s.min_day)),
      dia_hasta: Math.max(...m.map((x) => x.s.max_day)),
      inicio: m.map((x) => x.s.first_charge_date).sort()[0],
      renglones: m.map(({ clas, s }) => ({
        concepto: clas.concepto,
        descripcion: s.concept_head,
        cabeza_banco: s.concept_head,
        regla_importe: s.rule === 'fixed_amount' ? 'fijo' as const : 'estimado' as const,
        importe_fijo: s.rule === 'fixed_amount' ? Number(s.fixed_amount) : null,
        cargos_por_periodo: s.rule === 'fixed_amount' ? Math.max(1, s.charges_per_month) : 1,
        series_key: s.series_key,
      })),
      evidencia: m.map(({ clas, s }) => ({
        series_key: s.series_key, regla: s.rule, meses: s.months, cargos: s.charges, primero: s.first_charge_date, ultimo: s.last_charge_date,
        importe_fijo: s.fixed_amount === null ? null : Number(s.fixed_amount), ultimo_importe: Number(s.last_amount),
        minimo: Number(s.min_amount), maximo: Number(s.max_amount), fechas: [...s.movement_dates], porque: clas.porque,
      })),
    };
  });
}

// ─── El cargo automático y su contrato ([PGP.212]) ─────────────────────────────────────────────

/**
 * Por qué un cargo automático del banco está (o no) sustentado por un contrato (anexo CR §3.4). Sólo `con_contrato` lo
 * sustenta; los demás son un hallazgo para Tesorería, no un gasto que se da por bueno.
 */
export type MotivoCargoAutomatico =
  | 'con_contrato' | 'sin_contrato' | 'propuesta_sin_confirmar' | 'propuesta_rechazada' | 'fuera_de_vigencia' | 'importe_distinto';
export const MOTIVOS_CARGO_AUTOMATICO: readonly MotivoCargoAutomatico[] = ['con_contrato', 'sin_contrato', 'propuesta_sin_confirmar', 'propuesta_rechazada', 'fuera_de_vigencia', 'importe_distinto'];
export const TEXTO_MOTIVO_CARGO_AUTOMATICO: Record<MotivoCargoAutomatico, string> = {
  con_contrato: 'Lo sustenta un contrato confirmado.',
  sin_contrato: 'Ningún contrato lo cita: falta su contrato.',
  propuesta_sin_confirmar: 'Hay un contrato propuesto que Tesorería no ha confirmado.',
  propuesta_rechazada: 'Tesorería rechazó la propuesta: el cargo sigue sin contrato.',
  fuera_de_vigencia: 'Su contrato no estaba vigente ese día.',
  importe_distinto: 'El banco cobró un importe distinto al del contrato.',
};

// ─── El cargo de cada mes ([PGP.211]) ──────────────────────────────────────────────────────────

/**
 * Los subtipos de `finance.financial_commitments` (= su CHECK). Los cuatro de TP.1 y los que trae el contrato. El capital
 * de un crédito es `amortizacion`; su interés y el IVA del interés, `interes`.
 */
export type SubtipoCompromiso =
  | 'factoraje' | 'interes' | 'amortizacion' | 'otro' | 'arrendamiento' | 'seguro' | 'cuota_comision' | 'servicio' | 'fonacot' | 'nomina';
export const SUBTIPOS_COMPROMISO: readonly SubtipoCompromiso[] = ['factoraje', 'interes', 'amortizacion', 'otro', 'arrendamiento', 'seguro', 'cuota_comision', 'servicio', 'fonacot', 'nomina'];

export function subtipoDelCargo(tipo: TipoContratoCargo, concepto: ConceptoRenglonCargo): SubtipoCompromiso {
  if (tipo === 'credito') return concepto === 'capital' ? 'amortizacion' : concepto === 'interes' || concepto === 'iva' ? 'interes' : 'otro';
  if (tipo === 'por_clasificar') return 'otro';
  return tipo;
}

/** El periodo (YYYY-MM) de una fecha. */
export const periodoDe = (fecha: string): string => fecha.slice(0, 7);

/** Los `meses` periodos desde el de `hoy` (el de hoy y los siguientes). */
export function periodosDelHorizonte(hoy: string, meses: number): string[] {
  const [a, m] = hoy.slice(0, 7).split('-').map(Number);
  return Array.from({ length: Math.max(0, meses) }, (_, k) => {
    const n = (m - 1) + k;
    return `${a + Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}`;
  });
}

/** El día `dia` del periodo, sin pasarse del último día del mes (el 31 de noviembre es el 30). */
export function fechaEsperadaDelPeriodo(periodo: string, dia: number): string {
  const [a, m] = periodo.split('-').map(Number);
  const ultimo = new Date(Date.UTC(a, m, 0)).getUTCDate();
  return `${periodo}-${String(Math.min(Math.max(1, dia), ultimo)).padStart(2, '0')}`;
}

/**
 * `[PGP.214]` **Cuánto cobra un contrato en un periodo**, como lo lee la pantalla: fijo × cargos del periodo; por tabla,
 * las filas de ese mes; estimado, lo último que cobró el banco por su serie × cargos del periodo (rotulado «estimado»,
 * DCR8/DCR10). Un renglón sin dato (tabla sin fila del mes, estimado sin serie) NO suma cero: se cuenta en `sin_dato`
 * (regla 11). El importe que se programa lo calcula `generarCargosDelMes`; esto es su lectura, para ordenar y mostrar.
 */
export interface ImporteDelPeriodo {
  importe: number;
  /** Algún renglón entra por estimado: el importe no es exacto. */
  estimado: boolean;
  /** Renglones sin con qué calcularse en ese periodo. */
  sin_dato: number;
}
export function importeDelPeriodo(c: {
  renglones: readonly { regla_importe: ReglaImporteCargo; importe_fijo: number | null; cargos_por_periodo: number; series_key: string | null;
    tabla: readonly { fecha: string; importe: number }[] }[];
  evidencia: readonly { series_key: string; ultimo_importe: number; promedio?: number }[];
  /** `[PGP.215]` Un contrato semanal (la nómina) cobra cada semana: en el mes, tantas veces como su día cae en él (4 o 5). */
  cadencia?: CadenciaContratoCargo;
  dia_desde?: number;
}, periodo: string): ImporteDelPeriodo {
  let importe = 0, estimado = false, sinDato = 0;
  const semanas = c.cadencia === 'semanal' ? vecesEnElMes(periodoDe(periodo), Number(c.dia_desde) || DIA_DE_NOMINA) : 1;
  for (const r of c.renglones) {
    const veces = Math.max(1, Number(r.cargos_por_periodo) || 1) * semanas;
    if (r.regla_importe === 'fijo') {
      if (Number(r.importe_fijo) > 0) importe += Number(r.importe_fijo) * veces; else sinDato++;
    } else if (r.regla_importe === 'tabla') {
      const filas = r.tabla.filter((f) => periodoDe(f.fecha) === periodo);
      if (filas.length) importe += filas.reduce((s, f) => s + Number(f.importe), 0); else sinDato++;
    } else {
      // La nómina trae su promedio (DCR7); lo demás, lo último que cobró el banco (DCR8/DCR10).
      const serie = r.series_key ? c.evidencia.find((e) => e.series_key === r.series_key) : undefined;
      const base = Number(serie?.promedio ?? serie?.ultimo_importe);
      if (serie && base > 0) { importe += base * veces; estimado = true; } else sinDato++;
    }
  }
  return { importe: Math.round(importe * 100) / 100, estimado, sin_dato: sinDato };
}

/**
 * `[PGP.214]` El día del próximo cargo de un contrato a partir de `hoy` (el mismo día que usa `generarCargosDelMes`:
 * `dia_desde` del periodo). `null` si el contrato ya terminó para entonces. `[PGP.215]` Uno semanal (la nómina): su día de
 * la semana, en la semana de hoy si su ventana no ha pasado, o en la siguiente.
 */
export function proximoCargo(c: { cadencia: CadenciaContratoCargo; dia_desde: number; dia_hasta: number; inicio: string | null; fin: string | null }, hoy: string): string | null {
  if (c.cadencia === 'semanal') {
    for (const p of semanasPorProvisionar(hoy, 60)) {
      const fecha = fechaDeLaSemana(p, c.dia_desde), cierre = fechaDeLaSemana(p, Math.max(c.dia_desde, c.dia_hasta));
      if (!fecha || !cierre || cierre < hoy) continue;
      if (c.inicio && fecha < c.inicio) continue;
      if (c.fin && fecha > c.fin) return null;
      return fecha;
    }
    return null;
  }
  for (const p of periodosDelHorizonte(hoy, 14)) {
    const fecha = fechaEsperadaDelPeriodo(p, c.dia_desde);
    // Si hoy cae dentro de la ventana de cobro, el cargo de este mes sigue en curso.
    if (fechaEsperadaDelPeriodo(p, c.dia_hasta) < hoy) continue;
    if (c.inicio && fecha < c.inicio) continue;
    if (c.fin && fecha > c.fin) return null;
    return fecha;
  }
  return null;
}

/** Quién autoriza el cargo de cada mes (DCR5: «la firma es la del contrato»): se guarda en `authorized_by`. */
export const autorizadoPorContrato = (contratoId: string): string => `contrato:${contratoId}`;

// ─── El ciclo de vida ──────────────────────────────────────────────────────────────────────────

const TRANSICIONES: Record<EstadoContratoCargo, readonly EstadoContratoCargo[]> = {
  propuesto: ['confirmado', 'cancelado'],
  confirmado: ['terminado'],
  terminado: [],
  cancelado: [],
};

/** Propuesto → confirmado o cancelado (rechazado); confirmado → terminado. Terminado y cancelado no cambian. */
export function transicionPermitida(de: EstadoContratoCargo, a: EstadoContratoCargo): boolean {
  return TRANSICIONES[de]?.includes(a) ?? false;
}

/**
 * DCR11 (Francisco, 2026-11-26): estos tipos llevan el PDF de su contrato. Una cuota de comisión no tiene contrato aparte
 * (es el de la cuenta); servicio y nómina tampoco lo llevan. Lo que no lo tiene se marca «sin PDF».
 */
export const TIPOS_CON_DOCUMENTO: readonly TipoContratoCargo[] = ['arrendamiento', 'credito', 'seguro', 'fonacot'];

/**
 * `[PGP.258]` DCR14 (Francisco, 2026-12-11; Edgar validó), que revisa DCR11: **el PDF frena sólo al alta a mano.** Lo que
 * la Suite propuso desde los cargos del banco (`historia`) se confirma sin él —su prueba son sus cargos— y su cargo entra
 * al Calendario; queda «sin PDF» hasta que se suba. Un alta a mano (`manual`) de estos tipos no se confirma sin él,
 * aunque el banco ya la cobre. La misma regla está en el CHECK `charge_contracts_document_required_ck`.
 */
export const exigeDocumentoParaConfirmar = (tipo: TipoContratoCargo, origen: OrigenContratoCargo): boolean =>
  origen === 'manual' && TIPOS_CON_DOCUMENTO.includes(tipo);

export const FALTA_DOCUMENTO = 'Falta el PDF del contrato: un arrendamiento, crédito, seguro o FONACOT dado de alta a mano lo lleva para confirmarse.';

export interface ContratoParaRevisar {
  tipo: TipoContratoCargo;
  /** `[PGP.258]` Quién lo propuso: la historia del banco o una persona (DCR14). */
  origen: OrigenContratoCargo;
  acreedor: string;
  cadencia: CadenciaContratoCargo;
  dia_desde: number;
  dia_hasta: number;
  inicio: string | null;
  fin: string | null;
  /** Ya tiene (o trae al confirmar) el PDF del contrato. */
  tiene_documento: boolean;
}
export interface RenglonParaRevisar {
  descripcion: string;
  regla_importe: ReglaImporteCargo;
  importe_fijo: number | null;
  /** Cuántas filas tiene su tabla de amortización. */
  filas_de_tabla: number;
}

/** Los días válidos: del 1 al 31 del mes (mensual) o del 1 (lunes) al 7 (domingo) de la semana (semanal). */
export function diaValido(cadencia: CadenciaContratoCargo, dia: number): boolean {
  return Number.isInteger(dia) && dia >= 1 && dia <= (cadencia === 'semanal' ? 7 : 31);
}

/**
 * Lo que le falta a un contrato para confirmarse, en llano. Vacío = se puede confirmar. Las mismas guardas que los CHECK
 * de la base, más las que la base no puede ver (que esté clasificado, que su tabla no esté vacía).
 */
export function problemasParaConfirmar(c: ContratoParaRevisar, renglones: readonly RenglonParaRevisar[]): string[] {
  const p: string[] = [];
  if (c.tipo === 'por_clasificar') p.push('Falta decir qué es: arrendamiento, crédito, seguro, FONACOT, cuota de comisión, servicio o nómina.');
  if (!String(c.acreedor ?? '').trim()) p.push('Falta el acreedor.');
  if (exigeDocumentoParaConfirmar(c.tipo, c.origen) && !c.tiene_documento) p.push(FALTA_DOCUMENTO);
  if (!diaValido(c.cadencia, c.dia_desde) || !diaValido(c.cadencia, c.dia_hasta)) {
    p.push(c.cadencia === 'semanal' ? 'Los días de cobro van del 1 (lunes) al 7 (domingo).' : 'Los días de cobro van del 1 al 31.');
  }
  if (c.inicio && c.fin && c.fin < c.inicio) p.push('El contrato termina antes de empezar.');
  if (!renglones.length) p.push('Falta al menos un concepto de cobro.');
  for (const r of renglones) {
    if (r.regla_importe === 'fijo' && !(Number(r.importe_fijo) > 0)) p.push(`«${r.descripcion}» es de importe fijo y no tiene importe.`);
    if (r.regla_importe === 'tabla' && !(r.filas_de_tabla > 0)) p.push(`«${r.descripcion}» se cobra por tabla y su tabla está vacía.`);
  }
  return p;
}

// ─── Lo que se puede cambiar, y lo que trae mal un cuerpo de la pantalla ([PGP.213]) ────────────

/**
 * Sólo una PROPUESTA se corrige (encabezado y renglones): un contrato confirmado ya programa sus cargos con la firma de
 * Tesorería (DCR5), y cambiarlo por debajo cambiaría lo ya autorizado. Si cambió el contrato real, se termina y se da de
 * alta el nuevo.
 */
export const sePuedeEditar = (estado: EstadoContratoCargo): boolean => estado === 'propuesto';

/** El PDF se sube a una propuesta (el alta a mano lo pide para confirmarse, DCR14) o a un contrato confirmado sin él. */
export const sePuedeSubirDocumento = (estado: EstadoContratoCargo): boolean => estado === 'propuesto' || estado === 'confirmado';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const fechaValida = (f: unknown): boolean => typeof f === 'string' && FECHA.test(f) && !Number.isNaN(Date.parse(`${f}T12:00:00Z`))
  && new Date(`${f}T12:00:00Z`).toISOString().slice(0, 10) === f;

/** El encabezado que manda la pantalla (sólo lo que trae se revisa). Vacío = se puede escribir. */
export function problemasDeEncabezado(h: {
  tipo?: unknown; acreedor?: unknown; cadencia?: unknown; dia_desde?: unknown; dia_hasta?: unknown; inicio?: unknown; fin?: unknown;
  sucursal?: unknown;
}): string[] {
  const p: string[] = [];
  if (h.tipo !== undefined && !TIPOS_CONTRATO_CARGO.includes(h.tipo as TipoContratoCargo)) p.push('El tipo de contrato no es uno de los que lleva la Suite.');
  if (h.acreedor !== undefined) {
    const n = String(h.acreedor ?? '').trim().length;
    if (n < 2 || n > 200) p.push('El acreedor va de 2 a 200 letras.');
  }
  if (h.sucursal !== undefined && h.sucursal !== null && !/^[0-9]{2}$/.test(String(h.sucursal))) p.push('La sucursal son dos dígitos (00, 08…).');
  if (h.cadencia !== undefined && !CADENCIAS_CONTRATO_CARGO.includes(h.cadencia as CadenciaContratoCargo)) p.push('La cadencia es mensual o semanal.');
  const cad: CadenciaContratoCargo = h.cadencia === 'semanal' ? 'semanal' : 'mensual';
  for (const [k, v] of [['desde', h.dia_desde], ['hasta', h.dia_hasta]] as const) {
    if (v !== undefined && !diaValido(cad, Number(v))) p.push(`El día ${k} no es válido: ${cad === 'semanal' ? 'del 1 (lunes) al 7 (domingo)' : 'del 1 al 31'}.`);
  }
  if (h.dia_desde !== undefined && h.dia_hasta !== undefined && Number(h.dia_hasta) < Number(h.dia_desde)) p.push('El día «hasta» va después del día «desde».');
  for (const [k, v] of [['inicio', h.inicio], ['fin', h.fin]] as const) {
    if (v !== undefined && v !== null && !fechaValida(v)) p.push(`La fecha de ${k} no es una fecha (AAAA-MM-DD).`);
  }
  if (fechaValida(h.inicio) && fechaValida(h.fin) && String(h.fin) < String(h.inicio)) p.push('El contrato termina antes de empezar.');
  return p;
}

/** Un renglón que manda la pantalla. `n` = su número en la lista, para decir cuál. Vacío = se puede escribir. */
export function problemasDeRenglon(r: {
  concepto?: unknown; descripcion?: unknown; regla_importe?: unknown; importe_fijo?: unknown; cargos_por_periodo?: unknown;
  tasa_referencia?: unknown; tasa_puntos?: unknown; base_dias?: unknown; tabla?: unknown;
}, n: number): string[] {
  const p: string[] = [];
  const cual = `Concepto ${n}`;
  if (!CONCEPTOS_RENGLON_CARGO.includes(r.concepto as ConceptoRenglonCargo)) p.push(`${cual}: no es renta, capital, interés, IVA, seguro, comisión u otro.`);
  const largo = String(r.descripcion ?? '').trim().length;
  if (largo < 2 || largo > 200) p.push(`${cual}: la descripción va de 2 a 200 letras.`);
  if (!REGLAS_IMPORTE_CARGO.includes(r.regla_importe as ReglaImporteCargo)) p.push(`${cual}: el importe es fijo, por tabla o estimado.`);
  // El importe fijo va SÓLO en un renglón «fijo» (y ahí es obligatorio): el CHECK `fixed_ck` de la base.
  const conImporte = r.importe_fijo !== undefined && r.importe_fijo !== null && r.importe_fijo !== '';
  if (r.regla_importe === 'fijo' && !(Number(r.importe_fijo) > 0)) p.push(`${cual}: es de importe fijo y el importe va mayor que cero.`);
  if (r.regla_importe !== 'fijo' && conImporte) p.push(`${cual}: sólo un importe fijo lleva importe; por tabla o estimado, va vacío.`);
  if (r.cargos_por_periodo !== undefined && !(Number.isInteger(Number(r.cargos_por_periodo)) && Number(r.cargos_por_periodo) >= 1 && Number(r.cargos_por_periodo) <= 31)) {
    p.push(`${cual}: los cargos por periodo van de 1 a 31.`);
  }
  // La tasa variable sólo en un interés, con su referencia y su base de días (DCR8/DCR10): el CHECK `rate_ck`.
  const conTasa = [r.tasa_referencia, r.tasa_puntos, r.base_dias].some((v) => v !== undefined && v !== null && v !== '');
  if (conTasa) {
    if (r.concepto !== 'interes') p.push(`${cual}: la tasa sólo va en un concepto de interés.`);
    if (String(r.tasa_referencia ?? '').trim().length < 2) p.push(`${cual}: falta la referencia de la tasa (TIIE, CETES…).`);
    if (![360, 365].includes(Number(r.base_dias))) p.push(`${cual}: la base de días es 360 o 365.`);
    if (r.tasa_puntos !== undefined && r.tasa_puntos !== null && r.tasa_puntos !== '' && !Number.isFinite(Number(r.tasa_puntos))) p.push(`${cual}: los puntos sobre la tasa van en número.`);
  }
  if (r.tabla !== undefined) {
    if (!Array.isArray(r.tabla)) p.push(`${cual}: la tabla de amortización es una lista de fechas e importes.`);
    else {
      const fechas = new Set<string>();
      r.tabla.forEach((f: { fecha?: unknown; importe?: unknown; saldo?: unknown }, i: number) => {
        if (!fechaValida(f?.fecha)) p.push(`${cual}, fila ${i + 1} de la tabla: la fecha no es una fecha (AAAA-MM-DD).`);
        else if (fechas.has(String(f.fecha))) p.push(`${cual}, fila ${i + 1} de la tabla: la fecha ${String(f.fecha)} ya está en otra fila.`);
        else fechas.add(String(f.fecha));
        if (!(Number(f?.importe) > 0)) p.push(`${cual}, fila ${i + 1} de la tabla: el importe va mayor que cero.`);
        if (f?.saldo !== undefined && f?.saldo !== null && !(Number(f.saldo) >= 0)) p.push(`${cual}, fila ${i + 1} de la tabla: el saldo no puede ser negativo.`);
      });
    }
  }
  return p;
}
