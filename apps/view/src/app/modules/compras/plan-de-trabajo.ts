import {
  ETIQUETA_SITUACION_PLAN,
  type AvanceDelPlan, type PlanDeTrabajo, type PlanesDeTrabajo, type SituacionPlan,
} from '@megadulces/contracts';
import { filtrarPorBusqueda } from '@megadulces/ui-web';
import { fechaMx } from './acuerdos-proveedores';
import { diaCorto } from './citas-proveedores';
import { proveedorEnPalabras } from './revision-proveedores';

/**
 * `[PQ.3.11]` Compras › Proveedores › Acuerdos › **Plan de trabajo** — lo que la pantalla dice y arma, sin Angular (se
 * prueba con vitest). A quién se le debe, la situación y el avance los calcula la API (anexo C §10.23, DC53, DC54); aquí
 * sólo se ponen en palabras.
 */

export const SEVERIDAD_PLAN: Readonly<Record<SituacionPlan, 'warn' | 'info' | 'success'>> = {
  sin_plan: 'warn',
  sin_minuta: 'warn',
  agendado: 'info',
  hecho: 'success',
};
export const etiquetaPlan = (s: SituacionPlan) => ETIQUETA_SITUACION_PLAN[s];

/** Las cifras de arriba, que filtran la lista. */
export type FiltroPlan = 'faltan' | 'sin_minuta' | 'con_vencidos' | 'agendado' | 'hecho';
export const ETIQUETA_FILTRO_PLAN: Readonly<Record<FiltroPlan, string>> = {
  faltan: 'Sin plan',
  sin_minuta: 'Pasó sin minuta',
  con_vencidos: 'Con acuerdos vencidos',
  agendado: 'Agendados',
  hecho: 'Hechos',
};

const coincide = (p: PlanDeTrabajo, f: FiltroPlan): boolean => {
  if (f === 'faltan') return p.debe_plan && p.situacion === 'sin_plan';
  if (f === 'con_vencidos') return p.avance.vencidos > 0;
  return p.situacion === f;
};

/** Los campos del buscador común (`[BU]`): nombre, clave y situación. */
const campos = (p: PlanDeTrabajo) => [p.supplier_name, p.supplier_code, ETIQUETA_SITUACION_PLAN[p.situacion]];

/** La lista, por la cifra elegida y el buscador. Conserva el orden de la API (lo que falta primero). */
export function filtrarPlanes(p: PlanesDeTrabajo, f: { filtro: FiltroPlan | null; q: string }): PlanDeTrabajo[] {
  return filtrarPorBusqueda(p.planes.filter((x) => !f.filtro || coincide(x, f.filtro)), f.q, campos);
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** La respuesta de arriba: a cuántos del 80 % les falta el plan del año, y cuántos planes traen acuerdos vencidos. */
export function respuestaPlan(p: PlanesDeTrabajo): string {
  const { deben, faltan, con_plan, con_vencidos } = p.conteos;
  let base: string;
  if (!p.peso.measured) {
    base = `No se pudo medir el 80 % de la compra: no se sabe a quién le falta el plan de trabajo ${p.anio}. `
      + (con_plan ? `Se ven los planes que ya existen (${con_plan}).` : `Todavía no hay planes de trabajo ${p.anio}.`);
  } else if (!deben) {
    base = `Ningún proveedor está en el 80 % de la compra: no se debe ningún plan de trabajo ${p.anio}.`;
  } else if (!faltan) {
    base = deben === 1
      ? `El proveedor del 80 % de la compra ya tiene su plan de trabajo ${p.anio}.`
      : `Los ${deben} proveedores del 80 % de la compra ya tienen su plan de trabajo ${p.anio}.`;
  } else {
    base = `${faltan === 1 ? 'Falta' : 'Faltan'} ${faltan} de ${deben} planes de trabajo ${p.anio} del 80 % de la compra.`;
  }
  return con_vencidos ? `${base} ${plural(con_vencidos, 'plan tiene', 'planes tienen')} acuerdos vencidos.` : base;
}

/** El avance en palabras: «2 de 3 cumplidos» (los cancelados no cuentan), o que no hay acuerdos. */
export function avanceEnPalabras(a: AvanceDelPlan): string {
  if (!a.total) return 'Sin acuerdos';
  const vivos = a.total - a.cancelados;
  if (!vivos) return plural(a.cancelados, 'acuerdo cancelado', 'acuerdos cancelados');
  return `${a.cumplidos} de ${vivos} ${vivos === 1 ? 'cumplido' : 'cumplidos'}`;
}

/** Lo que va debajo del avance: lo vencido manda; si no, lo abierto. */
export function avanceAparte(a: AvanceDelPlan): string | null {
  if (a.vencidos) return plural(a.vencidos, 'vencido', 'vencidos');
  if (a.abiertos) return plural(a.abiertos, 'abierto', 'abiertos');
  return null;
}

/** El día de la reunión que decide la situación: la hecha más reciente, la que pasó sin minuta, o la próxima agendada. */
export function situacionPlanAparte(p: Pick<PlanDeTrabajo, 'situacion' | 'reuniones' | 'debe_plan'>): string | null {
  const dia = (iso: string) => diaCorto(fechaMx(iso));
  // `reuniones` llega de la más reciente a la más vieja.
  if (p.situacion === 'hecho') {
    const r = p.reuniones.find((x) => x.situacion === 'realizada');
    return r ? `Hecho el ${dia(r.starts_at)}` : null;
  }
  if (p.situacion === 'sin_minuta') {
    const r = p.reuniones.find((x) => x.situacion === 'sin_minuta');
    return r ? `Pasó el ${dia(r.starts_at)}; falta su minuta` : null;
  }
  if (p.situacion === 'agendado') {
    const r = [...p.reuniones].reverse().find((x) => x.situacion === 'por_confirmar' || x.situacion === 'agendada' || x.situacion === 'en_curso');
    return r ? `${r.situacion === 'por_confirmar' ? 'Por confirmar' : 'Agendado'} para el ${dia(r.starts_at)}` : null;
  }
  return p.debe_plan ? 'Está en el 80 % de la compra' : null;
}

/** El peso en la compra; fuera del 80 % se dice (puede tener plan, pero no se le debe). */
export function pesoPlan(p: Pick<PlanDeTrabajo, 'compra_pct' | 'debe_plan'>): { pct: string; sub: string | null } {
  return { pct: p.compra_pct === null ? 'sin dato' : `${p.compra_pct}\u00a0%`, sub: p.debe_plan ? null : 'Fuera del 80 %' };
}

/** El enlace a Citas que abre «Agendar» con el proveedor, el tipo «plan de trabajo» y el año puestos. */
export function agendarPlan(p: Pick<PlanDeTrabajo, 'supplier_code' | 'supplier_name'>, anio: number): Record<string, string> {
  return { agendar: p.supplier_code, nombre: proveedorEnPalabras(p), tipo: 'work_plan', anio: String(anio) };
}
