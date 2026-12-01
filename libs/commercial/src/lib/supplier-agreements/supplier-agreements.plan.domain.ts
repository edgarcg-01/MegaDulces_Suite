import {
  AREAS_ACUERDO, PRIMER_ANIO_PLAN, ULTIMO_ANIO_PLAN,
  type AreaAcuerdo, type AvanceDeArea, type AvanceDelPlan, type EstadoAcuerdo, type SituacionPlan,
} from '@megadulces/contracts';
import { situacionEnElPeriodo, type ReunionDeRevision } from '../supplier-reviews/supplier-reviews.domain';
import { AcuerdosError } from './supplier-agreements.domain';

/**
 * `[PQ.3.11]` Compras › Proveedores › Acuerdos › **Plan de trabajo** — el dominio, sin base de datos (C1).
 *
 * Plan: `docs/IMPLEMENTACION/FASES/FASE_PQ_ANEXO_CALENDARIO_COMPRAS.md` §9.4 y §10.23 (DC12, DC53, DC54).
 *  - El plan de un año son las reuniones de plan de trabajo (`work_plan`) de Citas con ese año; su situación sale con la
 *    MISMA regla que la revisión de negocio (hecha manda; luego «pasó sin minuta»; luego agendada; la cancelada no cuenta).
 *  - Su avance cuenta SÓLO los acuerdos de esas reuniones (DC54): cumplidos contra el total sin cancelados.
 *  - Se le debe al 80 % de la compra (DC53): eso lo decide el repositorio con la regla de la Revisión.
 *
 * Puras: no leen el reloj (`hoy` y `ahora` llegan como argumento) ni la base.
 */

const ANIO = /^\d{4}$/;

/** El año pedido (`?anio=`); sin él, el año de `hoy`. Fuera de lo que acepta Citas, error del dominio. */
export function validarAnio(anio: unknown, hoy: string): number {
  if (anio === undefined || anio === null || anio === '') return Number(hoy.slice(0, 4));
  const t = String(anio).trim();
  const n = Number(t);
  if (!ANIO.test(t) || n < PRIMER_ANIO_PLAN || n > ULTIMO_ANIO_PLAN) {
    throw new AcuerdosError('invalido', `El año del plan va de ${PRIMER_ANIO_PLAN} a ${ULTIMO_ANIO_PLAN} (AAAA).`);
  }
  return n;
}

/** Los años que se ofrecen: el en curso, el siguiente (el plan se pacta antes de que empiece) y los que ya tienen plan. */
export function aniosDelPlan(hoy: string, conPlan: readonly number[]): number[] {
  const y = Number(hoy.slice(0, 4));
  return [...new Set([y, y + 1, ...conPlan.filter((a) => a >= PRIMER_ANIO_PLAN && a <= ULTIMO_ANIO_PLAN)])].sort((a, b) => a - b);
}

/** La ventana «de siempre»: el plan se agrupa por su AÑO de plan, no por la fecha de la reunión. */
const SIEMPRE = { desde: '0001-01-01', hasta: '9999-12-31' } as const;

/**
 * Cómo va el plan con sus reuniones de ese año: la regla de la revisión de negocio (`situacionEnElPeriodo`), sobre todas
 * ellas sin importar su fecha (el plan 2027 se pacta en diciembre de 2026).
 */
export function situacionDelPlan(reuniones: readonly ReunionDeRevision[], ahora: string): { situacion: SituacionPlan; reunion: ReunionDeRevision | null } {
  const s = situacionEnElPeriodo(reuniones, SIEMPRE, ahora);
  const situacion: SituacionPlan = s.situacion === 'hecha' ? 'hecho' : s.situacion === 'sin_minuta' ? 'sin_minuta'
    : s.situacion === 'agendada' ? 'agendado' : 'sin_plan';
  return { situacion, reunion: s.reunion };
}

/** Un acuerdo como lo cuenta el avance. */
export interface AcuerdoDelPlan {
  readonly area: AreaAcuerdo;
  readonly status: EstadoAcuerdo;
  readonly due_date: string;
}

const vacio = (): { total: number; cumplidos: number; cancelados: number; abiertos: number; vencidos: number } =>
  ({ total: 0, cumplidos: 0, cancelados: 0, abiertos: 0, vencidos: 0 });

/** El avance del plan y por área (sólo las áreas con acuerdos, en el orden de `AREAS_ACUERDO`). Vencido = abierto con fecha antes de hoy. */
export function avanceDelPlan(acuerdos: readonly AcuerdoDelPlan[], hoy: string): { avance: AvanceDelPlan; por_area: AvanceDeArea[] } {
  const total = vacio();
  const por = new Map<AreaAcuerdo, ReturnType<typeof vacio>>();
  for (const a of acuerdos) {
    const area = por.get(a.area) ?? vacio();
    for (const x of [total, area]) {
      x.total += 1;
      if (a.status === 'done') x.cumplidos += 1;
      else if (a.status === 'cancelled') x.cancelados += 1;
      else {
        x.abiertos += 1;
        if (a.due_date < hoy) x.vencidos += 1;
      }
    }
    por.set(a.area, area);
  }
  return { avance: total, por_area: AREAS_ACUERDO.filter((a) => por.has(a)).map((area) => ({ area, ...por.get(area)! })) };
}

const RANGO: Readonly<Record<SituacionPlan, number>> = { sin_plan: 0, sin_minuta: 1, agendado: 3, hecho: 4 };

/**
 * El orden de la lista: lo que FALTA primero (del 80 % sin plan, por peso); luego el plan que pasó sin minuta; luego los
 * que tienen acuerdos vencidos (más vencidos arriba); luego lo agendado y lo hecho. Dentro, lo que más pesa.
 */
export function ordenarPlanes<T extends { situacion: SituacionPlan; avance: { vencidos: number }; compra_pct: number | null; supplier_code: string }>(xs: readonly T[]): T[] {
  const rango = (x: T) => (x.situacion !== 'sin_plan' && x.situacion !== 'sin_minuta' && x.avance.vencidos > 0 ? 2 : RANGO[x.situacion]);
  return [...xs].sort((a, b) => rango(a) - rango(b)
    || b.avance.vencidos - a.avance.vencidos
    || (b.compra_pct ?? -1) - (a.compra_pct ?? -1)
    || a.supplier_code.localeCompare(b.supplier_code));
}
