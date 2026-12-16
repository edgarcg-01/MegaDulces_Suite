/**
 * `[NE.3.4]` R1 · C1 — **EL COSTO DE NÓMINA POR SUCURSAL Y ÁREA**, armado de los movimientos de
 * NomiPAQ (`contpaqi_ods.v_nomipaq_movimiento_periodo`) y de las dos tablas que lleva RH
 * (`hr.payroll_department_map`, `hr.payroll_cost_concepts`; migración
 * `20261215141859_ne34_costo_de_nomina.js`).
 *
 * Las decisiones que aplica (Edgar, 2026-12-15):
 *  · **D1** costo = percepciones (todo concepto «P») + cuotas patronales (los «O» que RH clasifica
 *    `cuota_patronal`). Un «O» `subtotal` o `no_es_costo` NO suma y se reporta aparte; un «O» SIN
 *    clasificar tampoco suma y se DECLARA — nunca se adivina si es costo.
 *  · **D2** la persona cuenta en el departamento de su recibo de esa semana; si no hay recibo, en
 *    su departamento de hoy, y la celda lo dice.
 *  · **D3** el departamento se carga a la sucursal y el área que diga la vigencia de RH en la fecha
 *    del movimiento. Lo `propuesto` se marca: una propuesta no es una asignación confirmada.
 *
 * ⭐ **Invariante (ley 4):** la suma de las celdas es el total, al centavo. Lo que no tiene
 * asignación vive en una celda propia (`asignacion: 'sin_asignar'`), no se pierde ni se reparte.
 * El dinero viaja en centavos `bigint` (`aCentavos`, el de la semana de ahorro: ley 9, una sola
 * pieza en la lib), nunca por `number`.
 */
import { aCentavos } from '../caja-de-ahorro/semana-de-ahorro';

export type ClaseDeCosto = 'cuota_patronal' | 'subtotal' | 'no_es_costo';
export type ProcedenciaDeAsignacion = 'propuesto' | 'confirmado';
/** De qué asignación sale la celda. `sin_asignar` = el departamento no tiene vigencia en esa fecha. */
export type EstadoDeAsignacion = ProcedenciaDeAsignacion | 'sin_asignar';

export interface MovimientoDeCosto {
  readonly employeeCode: string;
  /** Fecha del movimiento: la de pago, o el fin del periodo si NomiPAQ no la guardó. `YYYY-MM-DD`. */
  readonly fecha: string;
  /** El departamento de esa semana (D2). `null` = no se sabe. */
  readonly department: string | null;
  /** De dónde salió el departamento: el recibo de esa semana o el padrón de hoy. */
  readonly departmentSource: 'recibo' | 'actual';
  readonly conceptNumber: number;
  readonly conceptKind: 'P' | 'O';
  readonly concept: string;
  /** Pesos MXN con hasta dos decimales, como texto (`'1234.50'`). La nómina no lleva IVA. */
  readonly amount: string;
}

export interface Vigencia {
  readonly validFrom: string;
  readonly validTo: string | null;
}

export interface AsignacionDeDepartamento extends Vigencia {
  readonly departmentName: string;
  readonly branchCode: string | null;
  readonly areaCode: string | null;
  readonly source: ProcedenciaDeAsignacion;
}

export interface ConceptoClasificado extends Vigencia {
  readonly conceptNumber: number;
  readonly costClass: ClaseDeCosto;
  readonly source: ProcedenciaDeAsignacion;
}

export interface CeldaDeCosto {
  /** `YYYY-MM`, por la fecha del movimiento. */
  readonly mes: string;
  readonly branchCode: string | null;
  readonly areaCode: string | null;
  readonly asignacion: EstadoDeAsignacion;
  readonly percepciones: bigint;
  readonly cuotas: bigint;
  readonly total: bigint;
  readonly personas: number;
  /** Los departamentos del recibo que cayeron aquí, para recorrer la cifra hasta su origen. */
  readonly departamentos: readonly string[];
  /** Cuántas personas se ubicaron con el departamento de HOY porque no hubo recibo esa semana. */
  readonly personasSinRecibo: number;
}

export interface ConceptoAparte {
  readonly conceptNumber: number;
  readonly concept: string;
  /** `null` = sin clasificar: no se sabe si es costo y por eso no se sumó. */
  readonly costClass: ClaseDeCosto | null;
  readonly importe: bigint;
}

export interface CostoDeNomina {
  readonly celdas: readonly CeldaDeCosto[];
  readonly percepciones: bigint;
  readonly cuotas: bigint;
  readonly total: bigint;
  /** ⭐ Lo que NO entró al costo, con su porqué: subtotales, no-costo y sin clasificar. */
  readonly aparte: readonly ConceptoAparte[];
  /** ⛔ `true` si algún «O» no está clasificado: el total está incompleto y la pantalla lo dice. */
  readonly hayConceptosSinClasificar: boolean;
  /** ⛔ `true` si alguna celda sale de una propuesta que RH no ha confirmado. */
  readonly usaPropuestas: boolean;
}

export class CostoInvalido extends Error {}

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

/** La vigencia contiene la fecha (las dos puntas incluidas, como el `daterange '[]'` de la tabla). */
export function vigenteEn(v: Vigencia, fecha: string): boolean {
  return v.validFrom <= fecha && (v.validTo === null || fecha <= v.validTo);
}

/**
 * La vigencia que manda en una fecha. La base impide que dos se toquen (`…_sin_solape`); si aun
 * así llegan dos, es un dato roto y se revienta: elegir una sería decidir por RH.
 */
function unaVigente<T extends Vigencia>(xs: readonly T[] | undefined, fecha: string, que: string): T | null {
  const v = (xs ?? []).filter((x) => vigenteEn(x, fecha));
  if (v.length > 1) throw new CostoInvalido(`${que}: ${v.length} vigencias el ${fecha}; la base no debía permitirlo`);
  return v[0] ?? null;
}

function agrupar<T, K>(xs: readonly T[], llave: (x: T) => K): Map<K, T[]> {
  const m = new Map<K, T[]>();
  for (const x of xs) {
    const k = llave(x);
    const l = m.get(k);
    if (l) l.push(x); else m.set(k, [x]);
  }
  return m;
}

/** Dónde cae un movimiento: la ÚNICA regla, que usan el tablero y el detalle por persona (ley 9). */
export type UbicacionDeMovimiento =
  | {
      readonly entra: true;
      readonly clase: 'percepcion' | 'cuota';
      readonly importe: bigint;
      readonly mes: string;
      readonly branchCode: string | null;
      readonly areaCode: string | null;
      readonly asignacion: EstadoDeAsignacion;
      /** La celda del tablero: mes, sucursal, área y si tiene asignación. */
      readonly llave: string;
    }
  | {
      readonly entra: false;
      readonly importe: bigint;
      /** `null` = sin clasificar. */
      readonly costClass: ClaseDeCosto | null;
    };

/** La llave de una celda. Una propuesta y una confirmada comparten celda; «sin asignar» va aparte. */
export function llaveDeCelda(mes: string, branchCode: string | null, areaCode: string | null, sinAsignar: boolean): string {
  return `${mes}|${branchCode ?? ''}|${areaCode ?? ''}|${sinAsignar ? 's' : 'a'}`;
}

/** Prepara el catálogo una vez y devuelve la función que ubica cada movimiento. */
export function ubicador(
  asignaciones: readonly AsignacionDeDepartamento[],
  conceptos: readonly ConceptoClasificado[],
): (m: MovimientoDeCosto) => UbicacionDeMovimiento {
  const porDepto = agrupar(asignaciones, (a) => a.departmentName);
  const porConcepto = agrupar(conceptos, (c) => c.conceptNumber);
  return (m) => {
    if (!FECHA.test(m.fecha)) throw new CostoInvalido(`fecha inválida en ${m.employeeCode}: «${m.fecha}»`);
    if (m.conceptKind !== 'P' && m.conceptKind !== 'O') {
      throw new CostoInvalido(`concepto ${m.conceptNumber} de tipo «${String(m.conceptKind)}»: sólo entran P y O`);
    }
    if (typeof m.amount !== 'string') throw new CostoInvalido(`importe de ${m.employeeCode}: se esperaba texto, llegó ${typeof m.amount}`);
    const importe = aCentavos(m.amount);
    if (importe === null) throw new CostoInvalido(`importe de ${m.employeeCode}: «${m.amount}» no es un monto con hasta dos decimales`);

    if (m.conceptKind === 'O') {
      const c = unaVigente(porConcepto.get(m.conceptNumber), m.fecha, `concepto ${m.conceptNumber}`);
      if (!c || c.costClass !== 'cuota_patronal') return { entra: false, importe, costClass: c ? c.costClass : null };
    }
    const asig = m.department === null
      ? null
      : unaVigente(porDepto.get(m.department), m.fecha, `departamento «${m.department}»`);
    const mes = m.fecha.slice(0, 7);
    const branchCode = asig ? asig.branchCode : null;
    const areaCode = asig ? asig.areaCode : null;
    const asignacion: EstadoDeAsignacion = asig ? asig.source : 'sin_asignar';
    return {
      entra: true,
      clase: m.conceptKind === 'O' ? 'cuota' : 'percepcion',
      importe, mes, branchCode, areaCode, asignacion,
      llave: llaveDeCelda(mes, branchCode, areaCode, asignacion === 'sin_asignar'),
    };
  };
}

interface Acumulador {
  mes: string;
  branchCode: string | null;
  areaCode: string | null;
  asignacion: EstadoDeAsignacion;
  percepciones: bigint;
  cuotas: bigint;
  personas: Set<string>;
  sinRecibo: Set<string>;
  departamentos: Set<string>;
}

export function costoDeNomina(
  movimientos: readonly MovimientoDeCosto[],
  asignaciones: readonly AsignacionDeDepartamento[],
  conceptos: readonly ConceptoClasificado[],
): CostoDeNomina {
  const ubicar = ubicador(asignaciones, conceptos);
  const celdas = new Map<string, Acumulador>();
  const aparte = new Map<string, { conceptNumber: number; concept: string; costClass: ClaseDeCosto | null; importe: bigint }>();

  for (const m of movimientos) {
    const u = ubicar(m);
    if (!u.entra) {
      const k = `${m.conceptNumber}|${u.costClass ?? ''}`;
      const a = aparte.get(k);
      if (a) a.importe += u.importe;
      else aparte.set(k, { conceptNumber: m.conceptNumber, concept: m.concept, costClass: u.costClass, importe: u.importe });
      continue;
    }
    let celda = celdas.get(u.llave);
    if (!celda) {
      celda = {
        mes: u.mes, branchCode: u.branchCode, areaCode: u.areaCode, asignacion: u.asignacion,
        percepciones: 0n, cuotas: 0n,
        personas: new Set(), sinRecibo: new Set(), departamentos: new Set(),
      };
      celdas.set(u.llave, celda);
    }
    // Una celda con una sola fila propuesta ya no es confirmada.
    if (celda.asignacion === 'confirmado' && u.asignacion === 'propuesto') celda.asignacion = 'propuesto';
    if (u.clase === 'cuota') celda.cuotas += u.importe; else celda.percepciones += u.importe;
    celda.personas.add(m.employeeCode);
    if (m.departmentSource === 'actual') celda.sinRecibo.add(m.employeeCode);
    celda.departamentos.add(m.department ?? '(sin departamento)');
  }

  const lista: CeldaDeCosto[] = [...celdas.values()]
    .map((c) => ({
      mes: c.mes,
      branchCode: c.branchCode,
      areaCode: c.areaCode,
      asignacion: c.asignacion,
      percepciones: c.percepciones,
      cuotas: c.cuotas,
      total: c.percepciones + c.cuotas,
      personas: c.personas.size,
      departamentos: [...c.departamentos].sort(),
      personasSinRecibo: c.sinRecibo.size,
    }))
    .sort((a, b) =>
      a.mes.localeCompare(b.mes)
      || (a.asignacion === 'sin_asignar' ? 1 : 0) - (b.asignacion === 'sin_asignar' ? 1 : 0)
      || (a.branchCode ?? '~').localeCompare(b.branchCode ?? '~')
      || (a.areaCode ?? '~').localeCompare(b.areaCode ?? '~'));

  const percepciones = lista.reduce((s, c) => s + c.percepciones, 0n);
  const cuotas = lista.reduce((s, c) => s + c.cuotas, 0n);
  const fuera = [...aparte.values()].sort((a, b) => a.conceptNumber - b.conceptNumber);
  return {
    celdas: lista,
    percepciones,
    cuotas,
    total: percepciones + cuotas,
    aparte: fuera,
    hayConceptosSinClasificar: fuera.some((a) => a.costClass === null),
    usaPropuestas: lista.some((c) => c.asignacion === 'propuesto'),
  };
}

/** Lo que trae cada movimiento además de lo que pide `costoDeNomina`, para el detalle por persona. */
export interface MovimientoConRecibo extends MovimientoDeCosto {
  /** Los `guiddocument` de los recibos timbrados de esa semana; vacío si no hubo. */
  readonly recibos: readonly string[];
}

export interface SemanaDePersona {
  readonly fecha: string;
  readonly department: string | null;
  readonly departmentSource: 'recibo' | 'actual';
  readonly percepciones: bigint;
  readonly cuotas: bigint;
  readonly total: bigint;
  readonly recibos: readonly string[];
}

export interface PersonaDeCelda {
  readonly employeeCode: string;
  readonly percepciones: bigint;
  readonly cuotas: bigint;
  readonly total: bigint;
  readonly semanas: readonly SemanaDePersona[];
}

/**
 * ⭐ Las personas de UNA celda del tablero, con sus semanas: la cifra de la celda se recorre hasta
 * la persona, la semana y el recibo (ley 12). Usa el MISMO `ubicador`, así que la suma de las
 * personas es, por construcción, la celda — y la prueba lo verifica.
 */
export function personasDeCelda(
  movimientos: readonly MovimientoConRecibo[],
  asignaciones: readonly AsignacionDeDepartamento[],
  conceptos: readonly ConceptoClasificado[],
  llave: string,
): PersonaDeCelda[] {
  const ubicar = ubicador(asignaciones, conceptos);
  const porPersona = new Map<string, Map<string, { m: MovimientoConRecibo; p: bigint; c: bigint; recibos: Set<string> }>>();
  for (const m of movimientos) {
    const u = ubicar(m);
    if (!u.entra || u.llave !== llave) continue;
    let semanas = porPersona.get(m.employeeCode);
    if (!semanas) { semanas = new Map(); porPersona.set(m.employeeCode, semanas); }
    let s = semanas.get(m.fecha);
    if (!s) { s = { m, p: 0n, c: 0n, recibos: new Set() }; semanas.set(m.fecha, s); }
    if (u.clase === 'cuota') s.c += u.importe; else s.p += u.importe;
    for (const r of m.recibos) s.recibos.add(r);
  }
  return [...porPersona].map(([employeeCode, semanas]) => {
    const lista: SemanaDePersona[] = [...semanas.values()]
      .map((s) => ({
        fecha: s.m.fecha,
        department: s.m.department,
        departmentSource: s.m.departmentSource,
        percepciones: s.p,
        cuotas: s.c,
        total: s.p + s.c,
        recibos: [...s.recibos].sort(),
      }))
      .sort((a, b) => a.fecha.localeCompare(b.fecha));
    const percepciones = lista.reduce((t, s) => t + s.percepciones, 0n);
    const cuotas = lista.reduce((t, s) => t + s.cuotas, 0n);
    return { employeeCode, percepciones, cuotas, total: percepciones + cuotas, semanas: lista };
  }).sort((a, b) => (a.total === b.total ? a.employeeCode.localeCompare(b.employeeCode) : a.total > b.total ? -1 : 1));
}
