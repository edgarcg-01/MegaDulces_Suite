/**
 * `[PAM.1.7]` R1.3 — Cómo se cuenta el avance de un plan (D49), PURO.
 *
 * | Cifra        | Qué suma                                                      | Qué no entra                          |
 * |--------------|---------------------------------------------------------------|---------------------------------------|
 * | Comprometido | el valor de los renglones activos del plan comprometido; un   | renglones cancelados; un plan en      |
 * |              | plan cerrado conserva su comprometido                         | borrador va aparte, «por comprometer» |
 * | Firmado      | el monto de los acuerdos ligados autorizados, vigentes o      | borradores y cancelados; los que no   |
 * |              | cerrados                                                      | tienen monto se cuentan aparte        |
 * | Cumplido     | lo de los acuerdos cerrados (con prueba: NC, cajas o pago)    | —                                     |
 * | No cumplió   | aparte, el monto de los cerrados como «no cumplió»            | no entra en firmado ni en cumplido    |
 *
 * Lo ejecutado en sucursal (R2) y lo cobrado cuadrado (R4) no están en R1.3: es un recorte por escrito.
 *
 *  · Dinero en centavos `bigint` (`@megadulces/contracts`, ADR-103): nunca `float`.
 *  · Un acuerdo cuenta UNA vez aunque llegue repetido (por ejemplo, cruzado con sus canales): la ley 4 pide
 *    recorrerlo acuerdo por acuerdo, no multiplicarlo.
 *  · Un acuerdo sin monto nunca suma cero: se cuenta aparte.
 *  · El porcentaje se redondea a un decimal, mitad lejos del cero, igual que `round(…, 1)` en la vista
 *    `commercial.v_mkt_supplier_plan_progress`: la API y la vista dicen el mismo número.
 */
import { pesosACentavos } from '@megadulces/contracts';
import type { AgreementStatus } from '../commercial-promo-agreements/promo-agreements.mapper';
import type { EstadoPlan, EstadoRenglon } from './supplier-plans.reglas';

/** Lo que el servicio lee de cada renglón. El valor llega de la base como texto (`numeric(14,2)`). */
export interface RenglonParaAvance {
  id: string;
  status: EstadoRenglon;
  amount_mxn_before_vat: string;
}

/** Lo que el servicio lee de cada acuerdo ligado. `monto` es antes de IVA (D41) o `null` si no se pactó. */
export interface AcuerdoParaAvance {
  id: string;
  supplier_plan_line_id: string | null;
  status: AgreementStatus;
  monto: string | null;
}

export interface Cifras {
  /** `null` si el plan no está comprometido ni cerrado, o el renglón está cancelado: no se pinta como cero. */
  comprometido: bigint | null;
  firmado: bigint;
  cumplido: bigint;
  no_cumplio: bigint;
  acuerdos_firmados: number;
  firmados_sin_monto: number;
  acuerdos_cumplidos: number;
  cumplidos_sin_monto: number;
  acuerdos_no_cumplidos: number;
  no_cumplidos_sin_monto: number;
  /** Firmado / comprometido × 100, a un decimal; `null` sin comprometido. */
  porcentaje_firmado: number | null;
  porcentaje_cumplido: number | null;
}

export interface AvanceRenglon extends Cifras {
  id: string;
  /**
   * Un renglón cancelado no suma a lo comprometido. Sus acuerdos sí cuentan en el plan, igual que en la
   * vista: nada firmado desaparece del total (y por las reglas, un renglón con firmados no se cancela).
   */
  cuenta: boolean;
}

export interface AvancePlan extends Cifras {
  estado: EstadoPlan;
  /** El valor de los renglones de un plan en borrador, aparte: todavía no es comprometido. */
  por_comprometer: bigint | null;
  renglones_activos: number;
  renglones: AvanceRenglon[];
  /** Acuerdos que llegaron con un renglón que no es de este plan: no cuentan, pero no desaparecen. */
  fuera: number;
}

const FIRMADOS: readonly AgreementStatus[] = ['autorizado', 'vigente', 'cerrado'];

const cuentaElPlan = (estado: EstadoPlan): boolean => estado === 'comprometido' || estado === 'cerrado';

/**
 * `parte / total × 100` a un decimal, mitad lejos del cero, en enteros: sin `float` en el camino.
 * `null` si no hay total.
 */
export function porcentaje(parte: bigint, total: bigint | null): number | null {
  if (total === null || total <= 0n) return null;
  const negativo = parte < 0n;
  const p = negativo ? -parte : parte;
  const decimas = (2000n * p + total) / (2n * total);
  return (negativo ? -Number(decimas) : Number(decimas)) / 10;
}

function vacias(comprometido: bigint | null): Cifras {
  return {
    comprometido,
    firmado: 0n,
    cumplido: 0n,
    no_cumplio: 0n,
    acuerdos_firmados: 0,
    firmados_sin_monto: 0,
    acuerdos_cumplidos: 0,
    cumplidos_sin_monto: 0,
    acuerdos_no_cumplidos: 0,
    no_cumplidos_sin_monto: 0,
    porcentaje_firmado: null,
    porcentaje_cumplido: null,
  };
}

function sumarAcuerdo(c: Cifras, a: AcuerdoParaAvance): void {
  const monto = a.monto === null || a.monto === undefined ? null : pesosACentavos(a.monto);
  if (FIRMADOS.includes(a.status)) {
    c.acuerdos_firmados += 1;
    if (monto === null) c.firmados_sin_monto += 1;
    else c.firmado += monto;
  }
  if (a.status === 'cerrado') {
    c.acuerdos_cumplidos += 1;
    if (monto === null) c.cumplidos_sin_monto += 1;
    else c.cumplido += monto;
  }
  if (a.status === 'no_cumplio') {
    c.acuerdos_no_cumplidos += 1;
    if (monto === null) c.no_cumplidos_sin_monto += 1;
    else c.no_cumplio += monto;
  }
}

function sumarCifras(destino: Cifras, x: Cifras): void {
  destino.firmado += x.firmado;
  destino.cumplido += x.cumplido;
  destino.no_cumplio += x.no_cumplio;
  destino.acuerdos_firmados += x.acuerdos_firmados;
  destino.firmados_sin_monto += x.firmados_sin_monto;
  destino.acuerdos_cumplidos += x.acuerdos_cumplidos;
  destino.cumplidos_sin_monto += x.cumplidos_sin_monto;
  destino.acuerdos_no_cumplidos += x.acuerdos_no_cumplidos;
  destino.no_cumplidos_sin_monto += x.no_cumplidos_sin_monto;
}

function cerrarPorcentajes(c: Cifras): void {
  c.porcentaje_firmado = porcentaje(c.firmado, c.comprometido);
  c.porcentaje_cumplido = porcentaje(c.cumplido, c.comprometido);
}

/** El avance de un plan y de cada uno de sus renglones. */
export function calcularAvance(
  plan: { status: EstadoPlan },
  renglones: readonly RenglonParaAvance[],
  acuerdos: readonly AcuerdoParaAvance[],
): AvancePlan {
  const cuenta = cuentaElPlan(plan.status);

  // Un acuerdo, una vez: el primero que llega manda.
  const unicos = new Map<string, AcuerdoParaAvance>();
  for (const a of acuerdos) if (!unicos.has(a.id)) unicos.set(a.id, a);

  const porRenglon = new Map<string, AvanceRenglon>();
  let comprometido = 0n;
  let borrador = 0n;
  let activos = 0;
  for (const r of renglones) {
    if (porRenglon.has(r.id)) continue;
    const valor = pesosACentavos(r.amount_mxn_before_vat);
    const activo = r.status === 'activo';
    if (activo) {
      activos += 1;
      comprometido += valor;
      borrador += valor;
    }
    porRenglon.set(r.id, { id: r.id, cuenta: activo, ...vacias(activo && cuenta ? valor : null) });
  }

  let fuera = 0;
  for (const a of unicos.values()) {
    const r = a.supplier_plan_line_id ? porRenglon.get(a.supplier_plan_line_id) : undefined;
    if (!r) {
      fuera += 1;
      continue;
    }
    sumarAcuerdo(r, a);
  }

  const total: AvancePlan = {
    estado: plan.status,
    por_comprometer: plan.status === 'borrador' ? borrador : null,
    renglones_activos: activos,
    renglones: [...porRenglon.values()],
    fuera,
    ...vacias(cuenta ? comprometido : null),
  };
  for (const r of total.renglones) {
    cerrarPorcentajes(r);
    sumarCifras(total, r);
  }
  cerrarPorcentajes(total);
  return total;
}

export interface TotalesDelAnio extends Cifras {
  /** Lo de los planes en borrador, aparte. */
  por_comprometer: bigint;
  planes_comprometidos: number;
  planes_cerrados: number;
  planes_en_borrador: number;
}

/**
 * La tira de la bandeja: lo comprometido, firmado y cumplido de todos los planes del año. Los planes en
 * borrador sólo suman a «por comprometer»; los cancelados no suman.
 */
export function sumarAvances(planes: readonly AvancePlan[]): TotalesDelAnio {
  const t: TotalesDelAnio = {
    ...vacias(null),
    por_comprometer: 0n,
    planes_comprometidos: 0,
    planes_cerrados: 0,
    planes_en_borrador: 0,
  };
  let comprometido = 0n;
  let hay = false;
  for (const p of planes) {
    if (p.estado === 'borrador') {
      t.planes_en_borrador += 1;
      t.por_comprometer += p.por_comprometer ?? 0n;
      continue;
    }
    if (!cuentaElPlan(p.estado)) continue;
    if (p.estado === 'comprometido') t.planes_comprometidos += 1;
    else t.planes_cerrados += 1;
    hay = true;
    comprometido += p.comprometido ?? 0n;
    sumarCifras(t, p);
  }
  t.comprometido = hay ? comprometido : null;
  cerrarPorcentajes(t);
  return t;
}

/** Lo que ve quien no tiene la llave de gestionar Acuerdos, y lo que lee Compras (D40): conteos y porcentajes, sin montos. */
export interface AvanceSinMontos {
  estado: EstadoPlan;
  renglones_activos: number;
  acuerdos_firmados: number;
  firmados_sin_monto: number;
  acuerdos_cumplidos: number;
  acuerdos_no_cumplidos: number;
  porcentaje_firmado: number | null;
  porcentaje_cumplido: number | null;
}

export function avanceSinMontos(a: AvancePlan): AvanceSinMontos {
  return {
    estado: a.estado,
    renglones_activos: a.renglones_activos,
    acuerdos_firmados: a.acuerdos_firmados,
    firmados_sin_monto: a.firmados_sin_monto,
    acuerdos_cumplidos: a.acuerdos_cumplidos,
    acuerdos_no_cumplidos: a.acuerdos_no_cumplidos,
    porcentaje_firmado: a.porcentaje_firmado,
    porcentaje_cumplido: a.porcentaje_cumplido,
  };
}
