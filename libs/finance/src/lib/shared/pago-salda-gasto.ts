/**
 * ⭐⭐ `[CG.146]` — **Qué gasto pagó cada salida de efectivo.** El primitivo que une el libro de
 * Caja General (`/finanzas/caja-general`) con el trámite del gasto (`/finanzas/gastos`).
 *
 * Vive en `libs/` y no en una de las dos fases porque lo consumen LAS DOS (ADR-056): la caja, para
 * decir qué pagó un renglón; los gastos, para decir con qué salió el dinero. Dos implementaciones
 * de esta liga divergirían, y la pantalla que perdiera diría «sin pagar» sobre algo ya pagado.
 *
 * ── Por qué la liga no es directa ───────────────────────────────────────────────────────────
 *
 * El libro guarda la llave del **pago** (`NN|X-D-26|folio|0011`); el trámite conoce la del
 * **gasto** (`NN|XA1001|folio`). Quien las une es Kepler: `kdxf` dice qué documento salda a qué
 * otro, y `analytics.v_pago_salda_gasto` le pone nombre a ese hecho.
 *
 * ── ⛔ Dos viajes, no un join — y es por medición (prod, 2026-12-04) ────────────────────────
 *
 * Cruzar el libro con la vista en UNA consulta cuesta **7,023 ms**: `split_part(origen_ref,'|',3)`
 * no es indexable y Postgres termina recorriendo las 24,827 aplicaciones por cada renglón.
 * Pidiendo primero la página del libro y después SÓLO las aplicaciones de esos pagos: **104 ms**.
 * Es el mismo patrón que `[PGP.252]`, por la misma razón.
 *
 * ── Lo que mide, y lo que NO ────────────────────────────────────────────────────────────────
 *
 * Contesta **qué pagó este renglón**, nunca **cuánto falta**: el árbitro de lo que se debe sigue
 * siendo el saldo de `kdxe` (GOTCHAS §22 — el ODS no ve los DELETE de Kepler y las aplicaciones
 * se acumulan rancias; medido el mismo día: un gasto de $3,322.94 trae una aplicación por el total
 * y su cargo sigue entero). Quien pregunte «¿se debe?» va al saldo, no acá.
 */
import type { Knex } from 'knex';

/** Una aplicación: este pago saldó este gasto por este importe. Una fila por aplicación. */
export interface AplicacionPagoGasto {
  sucursal: string;
  /** El folio del `X-D-26` que pagó. */
  pago_folio: string;
  /** El folio del gasto `XA1001` que quedó saldado. */
  gasto_folio: string;
  /** Lo aplicado a ESE gasto, con impuestos (es lo que Kepler guarda en esta cuenta). */
  aplicado: number;
  fecha_aplicacion: string | null;
}

/** Lo mínimo que esta liga necesita de un renglón del libro. */
export interface RenglonDeLibro {
  sucursal: string;
  origen_ref: string | null;
}

/** Lo mínimo que necesita del otro lado: un gasto del trámite. */
export interface GastoBuscado {
  sucursal: string;
  /** El folio del `XA1001`. */
  folio: string;
}

/**
 * El folio del `X-D-26` que guarda un renglón del libro, o `null` si ese renglón no es un pago.
 *
 * ⛔ Exige la forma COMPLETA (`NN|X-D-26|folio|cuenta`). El libro guarda otras llaves con la misma
 * pinta —`NN|XA1001|folio` (la cola `[CG.145]`), `NN|U-A-5|folio|0011` (un cobro)— y tomar «la
 * tercera parte» de cualquiera de ellas devolvería un folio que no es de un pago, que después no
 * casa con nada y se lee como «este gasto no se pagó».
 */
export function folioDelPago(origenRef: string | null | undefined): string | null {
  const m = /^(\d{2})\|X-D-26\|([^|]+)\|([^|]+)$/.exec(String(origenRef ?? '').trim());
  return m ? m[2] : null;
}

/** La llave con la que se indexa una aplicación: sucursal + folio del pago. */
export function llavePago(sucursal: string, pagoFolio: string): string {
  return `${String(sucursal ?? '').trim()}|${String(pagoFolio ?? '').trim()}`;
}

/** La llave del gasto: sucursal + folio del `XA1001`. */
export function llaveGasto(sucursal: string, gastoFolio: string): string {
  return `${String(sucursal ?? '').trim()}|${String(gastoFolio ?? '').trim()}`;
}

/**
 * Viaje 2, dirección **libro → gasto**: las aplicaciones de los pagos que trae esta página.
 *
 * Se le pasan las sucursales y los folios por separado (`= ANY(...)`) en vez de los pares: es lo
 * que deja que el índice trabaje. El producto cruzado que eso admite de más se descarta al
 * indexar, y a 100 renglones no cambia el costo (medido: 44 ms).
 */
export async function aplicacionesDeLosPagos(
  trx: Knex,
  tenantId: string,
  renglones: readonly RenglonDeLibro[],
): Promise<AplicacionPagoGasto[]> {
  const pares = renglones
    .map((r) => ({ sucursal: String(r.sucursal ?? '').trim(), pago: folioDelPago(r.origen_ref) }))
    .filter((p): p is { sucursal: string; pago: string } => !!p.pago && !!p.sucursal);
  if (!pares.length) return [];
  const sucursales = [...new Set(pares.map((p) => p.sucursal))];
  const folios = [...new Set(pares.map((p) => p.pago))];
  const r = await trx('analytics.v_pago_salda_gasto as v')
    .where('v.tenant_id', tenantId)
    .whereRaw('v.sucursal = ANY(?::text[])', [sucursales])
    .whereRaw('v.pago_folio = ANY(?::text[])', [folios])
    .select('v.sucursal', 'v.pago_folio', 'v.gasto_folio', 'v.aplicado', 'v.fecha_aplicacion');
  return (r as Array<Record<string, unknown>>).map(normaliza);
}

/**
 * `[PGP.216.1]` Las aplicaciones de estos pagos `X-D-26`, dados por sucursal y folio (sin pasar por el libro de caja):
 * los cargos del banco casados a un pago. Medido el 2026-12-09 sobre los 252 pagos de los cargos con contrato: esta vista
 * (`kdxf`) y `analytics.kepler_kdm5_vigente` dicen los mismos gastos en 252 de 252.
 */
export async function aplicacionesDeEstosPagos(
  trx: Knex,
  tenantId: string,
  pagos: readonly GastoBuscado[],
): Promise<AplicacionPagoGasto[]> {
  const limpios = pagos
    .map((p) => ({ sucursal: String(p.sucursal ?? '').trim(), folio: String(p.folio ?? '').trim() }))
    .filter((p) => p.sucursal && p.folio);
  if (!limpios.length) return [];
  const sucursales = [...new Set(limpios.map((p) => p.sucursal))];
  const folios = [...new Set(limpios.map((p) => p.folio))];
  const pedidos = new Set(limpios.map((p) => llavePago(p.sucursal, p.folio)));
  const r = await trx('analytics.v_pago_salda_gasto as v')
    .where('v.tenant_id', tenantId)
    .whereRaw('v.sucursal = ANY(?::text[])', [sucursales])
    .whereRaw('v.pago_folio = ANY(?::text[])', [folios])
    .select('v.sucursal', 'v.pago_folio', 'v.gasto_folio', 'v.aplicado', 'v.fecha_aplicacion');
  // El producto cruzado de `= ANY` trae pares que nadie pidió: se descartan aquí.
  return (r as Array<Record<string, unknown>>).map(normaliza).filter((a) => pedidos.has(llavePago(a.sucursal, a.pago_folio)));
}

/**
 * Viaje 2, dirección **gasto → libro**: con qué pagos se saldaron estos gastos.
 *
 * Lo usa el trámite del gasto para decir «se pagó en caja». Devuelve la aplicación; el renglón del
 * libro lo busca después quien lo necesite, con `folioDelPago` al revés.
 */
export async function pagosDeLosGastos(
  trx: Knex,
  tenantId: string,
  gastos: readonly GastoBuscado[],
): Promise<AplicacionPagoGasto[]> {
  const limpios = gastos
    .map((g) => ({ sucursal: String(g.sucursal ?? '').trim(), folio: String(g.folio ?? '').trim() }))
    .filter((g) => g.sucursal && g.folio);
  if (!limpios.length) return [];
  const sucursales = [...new Set(limpios.map((g) => g.sucursal))];
  const folios = [...new Set(limpios.map((g) => g.folio))];
  const r = await trx('analytics.v_pago_salda_gasto as v')
    .where('v.tenant_id', tenantId)
    .whereRaw('v.sucursal = ANY(?::text[])', [sucursales])
    .whereRaw('v.gasto_folio = ANY(?::text[])', [folios])
    .select('v.sucursal', 'v.pago_folio', 'v.gasto_folio', 'v.aplicado', 'v.fecha_aplicacion');
  return (r as Array<Record<string, unknown>>).map(normaliza);
}

function normaliza(x: Record<string, unknown>): AplicacionPagoGasto {
  const f = x['fecha_aplicacion'];
  return {
    sucursal: String(x['sucursal'] ?? '').trim(),
    pago_folio: String(x['pago_folio'] ?? '').trim(),
    gasto_folio: String(x['gasto_folio'] ?? '').trim(),
    aplicado: Number(x['aplicado'] ?? 0),
    fecha_aplicacion: f instanceof Date ? f.toISOString().slice(0, 10) : (f ? String(f).slice(0, 10) : null),
  };
}

/** Las aplicaciones agrupadas por pago (`sucursal|pago_folio`). Una entrada por renglón del libro. */
export function porPago(aplicaciones: readonly AplicacionPagoGasto[]): Map<string, AplicacionPagoGasto[]> {
  const m = new Map<string, AplicacionPagoGasto[]>();
  for (const a of aplicaciones) {
    const k = llavePago(a.sucursal, a.pago_folio);
    const prev = m.get(k);
    if (prev) prev.push(a);
    else m.set(k, [a]);
  }
  // Del mayor al menor: en un pago que salda nueve gastos, el que explica el renglón va primero.
  for (const v of m.values()) v.sort((a, b) => b.aplicado - a.aplicado || a.gasto_folio.localeCompare(b.gasto_folio));
  return m;
}

/** Las aplicaciones agrupadas por gasto (`sucursal|gasto_folio`). Un gasto puede pagarse a plazos. */
export function porGasto(aplicaciones: readonly AplicacionPagoGasto[]): Map<string, AplicacionPagoGasto[]> {
  const m = new Map<string, AplicacionPagoGasto[]>();
  for (const a of aplicaciones) {
    const k = llaveGasto(a.sucursal, a.gasto_folio);
    const prev = m.get(k);
    if (prev) prev.push(a);
    else m.set(k, [a]);
  }
  for (const v of m.values()) v.sort((a, b) => String(a.fecha_aplicacion ?? '').localeCompare(String(b.fecha_aplicacion ?? '')));
  return m;
}

/**
 * Lo que la pantalla de caja pinta en un renglón: los gastos que ese pago saldó.
 *
 * ⛔ Devuelve `null`, no una lista vacía, cuando el renglón **no es un pago** (un cobro, un
 * depósito, un movimiento sin documento). «Este pago no saldó ningún gasto» y «esto no es un
 * pago» son dos respuestas distintas, y pintarlas igual afirma lo que no es (ley 0 del estándar).
 */
export function gastosDelRenglon(
  renglon: RenglonDeLibro,
  indice: ReadonlyMap<string, AplicacionPagoGasto[]>,
): AplicacionPagoGasto[] | null {
  const pago = folioDelPago(renglon.origen_ref);
  if (!pago) return null;
  return indice.get(llavePago(renglon.sucursal, pago)) ?? [];
}

/** Lo aplicado en total por un pago. Útil para enfrentarlo contra el monto del renglón. */
export function totalAplicado(aplicaciones: readonly AplicacionPagoGasto[]): number {
  return Math.round(aplicaciones.reduce((s, a) => s + (Number(a.aplicado) || 0), 0) * 100) / 100;
}
