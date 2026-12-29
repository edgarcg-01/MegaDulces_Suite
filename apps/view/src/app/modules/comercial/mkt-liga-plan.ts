import type {
  BandejaDePlanes,
  DetalleDelPlan,
  EstadoPlanProveedor,
  LigaDelAcuerdoAlPlan,
  PlanEnBandeja,
  RenglonDelPlan,
} from '@megadulces/contracts';
import { nombreDeMes } from './mkt-planes';

/**
 * `[PAM.1.7]` R1.3 · C3b — Lo puro de la liga de un acuerdo a su renglón del plan, como la ven la alta, «Clasificar»,
 * «Ligar al plan» y «Corregir la liga». Ficha R1.3 de `FASE_PAM_PLAN_ANUAL_MERCADOTECNIA.md`, «A qué plan y renglón va
 * un acuerdo».
 *
 * La regla vive en el servidor (`supplier-plans.liga.ts`): aquí se adelanta lo que hace falta para pedir lo que falta
 * antes de mandar (el proveedor del catálogo, el renglón cuando el plan está comprometido) y para avisar del mes. El
 * servidor decide; si rechaza, su frase es la que ve la persona.
 */

const FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * El año del plan al que va un acuerdo, de su fecha de inicio (`YYYY-MM-DD`): «Plan 2027» va de febrero de 2027 a
 * enero de 2028 (D45), así que enero cuenta en el plan del año anterior. Igual que `anioDelPlan` del servidor.
 */
export function anioDelPlanDe(fecha: string | null | undefined): number | null {
  const m = FECHA.exec(String(fecha ?? '').trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mes = Number(m[2]);
  const dia = Number(m[3]);
  const d = new Date(Date.UTC(y, mes - 1, dia));
  if (d.getUTCFullYear() !== y || d.getUTCMonth() !== mes - 1 || d.getUTCDate() !== dia) return null;
  return mes === 1 ? y - 1 : y;
}

/** Un renglón que se puede elegir, con el texto que lo nombra en la lista. */
export interface OpcionDeRenglon {
  id: string;
  /** `YYYY-MM-01`. */
  month: string;
  label: string;
}

/** «Marzo 2027 · Folleto · Exhibidor en cabecera»: el mes, la activación y, si la tiene, la descripción. */
export function etiquetaDeRenglon(r: Pick<RenglonDelPlan, 'month_label' | 'activity_label' | 'description'>): string {
  const partes = [r.month_label, r.activity_label?.trim() || 'sin activación'];
  const d = r.description?.trim();
  if (d) partes.push(d);
  return partes.join(' · ');
}

/** Los renglones activos del plan, por mes y después por el texto: los cancelados no reciben acuerdos. */
export function opcionesDeRenglon(d: Pick<DetalleDelPlan, 'lines'>): OpcionDeRenglon[] {
  return d.lines
    .filter((r) => r.status === 'activo')
    .map((r) => ({ id: r.id.toLowerCase(), month: r.month, label: etiquetaDeRenglon(r) }))
    .sort((a, b) => a.month.localeCompare(b.month) || a.label.localeCompare(b.label, 'es'));
}

/** El plan vigente (no cancelado) del proveedor en la bandeja de su año, o `null`. */
export function planDelProveedor(b: Pick<BandejaDePlanes, 'plans'>, supplierId: string): PlanEnBandeja | null {
  const id = supplierId.trim().toLowerCase();
  return b.plans.find((p) => p.supplier.id.toLowerCase() === id && p.status !== 'cancelado') ?? null;
}

/**
 * Dónde está la liga de un acuerdo que nace del plan, como la pinta el bloque «Renglón del plan»:
 *  · `no_aplica`: no nace del plan del proveedor;
 *  · `sin_proveedor`: se escribió a mano, sin proveedor del catálogo (D50: el plan sólo admite los del catálogo);
 *  · `sin_fecha`: sin fecha de inicio no se sabe a qué plan va;
 *  · `cargando` y `error`: leyendo la bandeja y el plan de ese año;
 *  · `sin_plan`: el proveedor no tiene plan ese año, y el acuerdo queda «del plan, sin renglón» (D44);
 *  · `sin_comprometer`: su plan sigue en borrador, y queda igual sin renglón;
 *  · `elegir`: hay plan comprometido (el renglón es obligatorio) o cerrado (es opcional).
 */
export type EstadoDelRenglon =
  | { tipo: 'no_aplica' }
  | { tipo: 'sin_proveedor' }
  | { tipo: 'sin_fecha' }
  | { tipo: 'cargando'; anio: number }
  | { tipo: 'error'; anio: number; mensaje: string }
  | { tipo: 'sin_plan'; anio: number }
  | { tipo: 'sin_comprometer'; anio: number; planId: string }
  | { tipo: 'elegir'; anio: number; planId: string; status: EstadoPlanProveedor; obligatorio: boolean; opciones: OpcionDeRenglon[] };

/** Lo que se sabe sin leer nada: si aplica, si tiene proveedor del catálogo y de qué año es. */
export function estadoSinLeer(
  origin: string | null | undefined,
  supplierId: string | null | undefined,
  fecha: string | null | undefined,
): EstadoDelRenglon | { tipo: 'leer'; anio: number; supplierId: string } {
  if (origin !== 'plan_proveedor') return { tipo: 'no_aplica' };
  const proveedor = supplierId?.trim();
  if (!proveedor) return { tipo: 'sin_proveedor' };
  const anio = anioDelPlanDe(fecha);
  if (anio === null) return { tipo: 'sin_fecha' };
  return { tipo: 'leer', anio, supplierId: proveedor };
}

/** El estado con lo que se leyó: el plan del proveedor en la bandeja de su año y, si se pidió, su detalle. */
export function estadoLeido(anio: number, plan: PlanEnBandeja | null, detalle: Pick<DetalleDelPlan, 'lines'> | null): EstadoDelRenglon {
  if (!plan) return { tipo: 'sin_plan', anio };
  if (plan.status === 'borrador') return { tipo: 'sin_comprometer', anio, planId: plan.id };
  return {
    tipo: 'elegir',
    anio,
    planId: plan.id,
    status: plan.status,
    obligatorio: plan.status === 'comprometido',
    opciones: detalle ? opcionesDeRenglon(detalle) : [],
  };
}

/** ¿El estado pide leer el detalle del plan? Sólo si se va a elegir renglón (comprometido o cerrado). */
export const pideDetalle = (plan: PlanEnBandeja | null): boolean => !!plan && plan.status !== 'borrador' && plan.status !== 'cancelado';

/** ¿El renglón elegido sigue en la lista? Si no (otro año, cancelado, otro proveedor), se suelta y se dice. */
export function renglonVigente(e: EstadoDelRenglon, lineId: string | null | undefined): boolean {
  if (!lineId || e.tipo !== 'elegir') return false;
  const id = lineId.toLowerCase();
  return e.opciones.some((o) => o.id === id);
}

/** Lo que le falta a la liga para poder mandar, en el tono de la lista «Falta: …» de la alta; `null` si nada. */
export function faltaDelRenglon(e: EstadoDelRenglon, lineId: string | null | undefined): string | null {
  switch (e.tipo) {
    case 'sin_proveedor':
      return 'el proveedor del catálogo (el plan del proveedor sólo admite proveedores de la lista)';
    case 'cargando':
      return 'que termine de leer el plan del proveedor';
    case 'error':
      return 'leer el plan del proveedor (Reintentar)';
    case 'elegir':
      if (!e.obligatorio) return null;
      if (!e.opciones.length) return 'un renglón activo en su plan (la jefatura lo agrega con un ajuste)';
      return renglonVigente(e, lineId) ? null : 'el renglón del plan';
    default:
      return null;
  }
}

/** El renglón que se manda: sólo si nace del plan y el renglón está en la lista; si no, `null`. */
export function renglonParaMandar(e: EstadoDelRenglon, lineId: string | null | undefined): string | null {
  return lineId && renglonVigente(e, lineId) ? lineId.toLowerCase() : null;
}

/** ¿Cambia el renglón de un borrador que ya iba a uno? Entonces pide motivo (queda en el historial de la liga). */
export function pideMotivoDeLiga(guardado: string | null | undefined, pedido: string | null | undefined): boolean {
  const g = guardado?.toLowerCase() ?? null;
  return !!g && (pedido?.toLowerCase() ?? null) !== g;
}

/**
 * El aviso que no frena: el renglón es de otro mes que la fecha de inicio. Cuenta completo en ese renglón (D51). Misma
 * frase que el servidor, para que no diga dos cosas distintas.
 */
export function avisoDeMes(e: EstadoDelRenglon, lineId: string | null | undefined, fecha: string | null | undefined): string | null {
  if (e.tipo !== 'elegir' || !lineId) return null;
  const o = e.opciones.find((x) => x.id === lineId.toLowerCase());
  const f = String(fecha ?? '');
  if (!o || !FECHA.test(f) || o.month.slice(0, 7) === f.slice(0, 7)) return null;
  return `El renglón es de ${mesMinuscula(o.month)} y el acuerdo empieza en ${mesMinuscula(`${f.slice(0, 7)}-01`)}: cuenta completo en ese renglón.`;
}

/** «marzo» (sin año), como lo escribe el servidor. */
function mesMinuscula(mes: string): string {
  const n = nombreDeMes(mes);
  return n === '—' ? n : n.split(' ')[0].toLowerCase();
}

/** «A cuenta de su plan 2027 · Marzo 2027 · Folleto · Exhibidor», como lo dice el expediente. */
export function textoDeLiga(l: Pick<LigaDelAcuerdoAlPlan, 'plan_year' | 'month_label' | 'activity_label' | 'description'>): string {
  return `A cuenta de su plan ${l.plan_year} · ${etiquetaDeRenglon(l)}`;
}

/** Lo que la liga guardada ya no cumple, para decirlo junto al renglón; `null` si está bien. */
export function reparoDeLiga(l: Pick<LigaDelAcuerdoAlPlan, 'plan_status' | 'line_status'>): string | null {
  if (l.plan_status === 'cancelado') return 'Su plan se canceló.';
  if (l.line_status === 'cancelado') return 'Ese renglón se canceló en un ajuste.';
  return null;
}

/**
 * La línea que el bloque «Renglón del plan» dice debajo, según el estado; `null` si no hace falta decir nada.
 * `guardado`: el acuerdo ya existe (clasificar, ligar) y ahí no se cambia el proveedor; la frase dice qué pasa, no
 * qué hacer en un campo que no está.
 */
export function notaDelRenglon(e: EstadoDelRenglon, guardado = false): { texto: string; falta: boolean } | null {
  switch (e.tipo) {
    case 'sin_proveedor':
      return guardado
        ? { texto: 'Este acuerdo se capturó sin proveedor del catálogo: no puede ir al plan del proveedor.', falta: true }
        : { texto: 'El plan del proveedor sólo admite proveedores del catálogo: elige el proveedor de la lista.', falta: true };
    case 'sin_fecha':
      return guardado
        ? { texto: 'El acuerdo no tiene fecha de inicio: de ella sale a qué plan va.', falta: true }
        : { texto: 'Pon la fecha de inicio: de ella sale a qué plan va el acuerdo.', falta: false };
    case 'cargando':
      return { texto: `Leyendo el plan ${e.anio} del proveedor…`, falta: false };
    case 'error':
      return { texto: e.mensaje, falta: true };
    case 'sin_plan':
      return { texto: `Este proveedor no tiene plan ${e.anio} en la Suite: el acuerdo queda «del plan, sin renglón» hasta ligarse.`, falta: false };
    case 'sin_comprometer':
      return {
        texto: `Su plan ${e.anio} sigue en borrador: el acuerdo queda «del plan, sin renglón» hasta que la jefatura lo marque comprometido.`,
        falta: false,
      };
    case 'elegir':
      return e.opciones.length
        ? null
        : { texto: `Su plan ${e.anio} no tiene renglones activos: la jefatura agrega uno con un ajuste.`, falta: e.obligatorio };
    default:
      return null;
  }
}
