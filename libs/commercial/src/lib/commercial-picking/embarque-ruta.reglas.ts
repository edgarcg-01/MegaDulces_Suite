import type { ParadaMetodo } from '@megadulces/contracts';

/**
 * `[GP.ST.12]` El plan de carga de una unidad (`FASE_GP_ANEXO_SURTIDO_TLMK_2026-12-09.md` §9).
 *
 * Lo pidió Telemarketing: «el primer cliente, pegado a la puerta (se carga al último); el último, al
 * fondo (se carga primero)». Todo lo de este archivo es PURO (sin base ni reloj) para probarlo por
 * unidad; el servicio lee la parada de `analytics.erp_order_stops` y los bultos del checado.
 */

/** Lo mínimo de un pedido para acomodarlo en el camión. */
export interface PedidoParaCargar {
  order_code: string;
  sucursal: string;
  ruta: string | null;
  parada: number | null;
  bultos: number | null;
  parada_metodo?: ParadaMetodo;
}

export interface PedidoEnPlan<T extends PedidoParaCargar> {
  pedido: T;
  /** 1 = se carga primero (al fondo). */
  secuencia: number;
  sin_parada: boolean;
  empate: boolean;
}

export interface PlanDeCarga<T extends PedidoParaCargar> {
  orden: PedidoEnPlan<T>[];
  sin_parada: string[];
  empates: string[][];
  rutas: string[];
  bultos_medidos: number;
  pedidos_sin_bultos: number;
  avisos: string[];
}

const conParada = (p: PedidoParaCargar): boolean => p.parada != null && Number.isFinite(Number(p.parada));

const porCodigo = (a: PedidoParaCargar, b: PedidoParaCargar): number =>
  a.order_code.localeCompare(b.order_code) || a.sucursal.localeCompare(b.sucursal);

/**
 * Ordena los pedidos de UNA unidad para cargarlos: parada MAYOR primero (la última visita va al
 * fondo), y la parada menor al final, pegada a la puerta.
 *
 *  · **Sin parada** → al final de la carga (quedan junto a la puerta, a la mano) y se declaran en
 *    `sin_parada` y en un aviso. Nunca se les inventa un lugar en la ruta.
 *  · **Empate** (misma ruta y misma parada: el mismo cliente con dos pedidos, o dos domicilios con la
 *    misma clave de orden) → van juntos, por folio, y se marcan: Kepler no dice cuál va primero.
 *  · **Varias rutas** en la misma unidad → se ordena por parada igual, pero se avisa: la clave de
 *    orden de una ruta no se compara con la de otra (`kdm_rutas2.c4` es por ruta).
 *  · **Unidad sin pedidos** → plan vacío con su aviso, no un error.
 *  · Bultos `null` (sin checado en la Suite) no suman 0: se cuentan en `pedidos_sin_bultos`.
 */
export function planDeCarga<T extends PedidoParaCargar>(pedidos: readonly T[]): PlanDeCarga<T> {
  const con = pedidos.filter(conParada);
  const sin = pedidos.filter((p) => !conParada(p)).sort(porCodigo);

  con.sort(
    (a, b) =>
      Number(b.parada) - Number(a.parada) ||
      (a.ruta ?? '').localeCompare(b.ruta ?? '') ||
      porCodigo(a, b),
  );

  const llave = (p: PedidoParaCargar) => `${p.ruta ?? ''}|${Number(p.parada)}`;
  const grupos = new Map<string, string[]>();
  for (const p of con) grupos.set(llave(p), [...(grupos.get(llave(p)) ?? []), p.order_code]);
  const empates = [...grupos.values()].filter((g) => g.length > 1);
  const empatados = new Set(empates.flat());

  const orden: PedidoEnPlan<T>[] = [
    ...con.map((p) => ({ pedido: p, sin_parada: false, empate: empatados.has(p.order_code) })),
    ...sin.map((p) => ({ pedido: p, sin_parada: true, empate: false })),
  ].map((x, i) => ({ ...x, secuencia: i + 1 }));

  const rutas = [...new Set(pedidos.map((p) => p.ruta).filter((r): r is string => !!r))].sort();
  const medidos = pedidos.filter((p) => p.bultos != null && Number.isFinite(Number(p.bultos)));
  const bultos_medidos = medidos.reduce((s, p) => s + Number(p.bultos), 0);
  const pedidos_sin_bultos = pedidos.length - medidos.length;

  const avisos: string[] = [];
  if (!pedidos.length) avisos.push('La unidad no tiene pedidos por cargar.');
  if (rutas.length > 1) {
    avisos.push(`La unidad lleva ${rutas.length} rutas (${rutas.join(', ')}): Kepler no dice cuál se visita primero; el orden es por parada dentro de cada ruta.`);
  }
  if (sin.length) {
    avisos.push(`${sin.length === 1 ? '1 pedido no tiene parada y va' : `${sin.length} pedidos no tienen parada y van`} al final, junto a la puerta: ${sin.map((p) => p.order_code).join(', ')}.`);
  }
  if (empates.length) {
    avisos.push(`${empates.length === 1 ? 'Un grupo de pedidos comparte' : `${empates.length} grupos de pedidos comparten`} parada: van juntos, en cualquier orden.`);
  }
  if (pedidos_sin_bultos) {
    avisos.push(`${pedidos_sin_bultos === 1 ? '1 pedido no tiene' : `${pedidos_sin_bultos} pedidos no tienen`} bultos contados en la Suite: el total de bultos está incompleto.`);
  }

  return { orden, sin_parada: sin.map((p) => p.order_code), empates, rutas, bultos_medidos, pedidos_sin_bultos, avisos };
}

/** Llave Kepler de un `order_code` (`UD4001-0002781` → serie 1, folio `0002781`). `null` si no es de un `U-D-40`. */
export function llaveDeOrderCode(code: string): { serie: number; folio: string } | null {
  const m = /^UD40(\d{2})-(\d{1,10})$/.exec(String(code ?? '').trim().toUpperCase());
  if (!m) return null;
  return { serie: Number(m[1]), folio: m[2].padStart(7, '0') };
}

/** `YYYY-MM-DD` menos `dias` días de calendario (sin reloj ni zona: la fecha ya viene en hora de México). */
export function restarDias(fecha: string, dias: number): string {
  const d = new Date(`${fecha}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || Number.isNaN(d.getTime())) throw new Error(`Fecha inválida: ${fecha}`);
  d.setUTCDate(d.getUTCDate() - Math.trunc(dias));
  return d.toISOString().slice(0, 10);
}

/** Una parada de Kepler (`numeric` que llega como string) a número; vacío o basura = `null`. */
export function aParada(x: unknown): number | null {
  if (x == null || x === '') return null;
  const n = Number(x);
  return Number.isFinite(n) ? n : null;
}
