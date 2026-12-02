import { ConflictException, NotFoundException } from '@nestjs/common';
import type { Knex } from 'knex';
import type { AssignmentRole, ProductPresentation } from '@megadulces/contracts';
import { escalerasDeClaves } from '../warehouse-locations/warehouse-locations-assign.service';
import { capturasVivasConNivel, type CapturaConNivel } from './niveles-del-rack';

/**
 * ⭐⭐ `[ICR.Z0.8]` — **El conteo completa el mapa solo.**
 *
 * Decisión del PM (plan §18.3, principio 2: automatizar todo): cada producto contado en un NIVEL
 * donde no estaba asignado se AGREGA a `commercial.bin_assignments` con su origen
 * («encontrado_en_conteo» + el folio), y cada asignación cuyo producto no apareció en ese nivel en
 * ninguna vuelta se PROPONE para quitar —nunca se quita sola: la mercancía pudo estar agotada— y la
 * aprueba el supervisor de un toque por rack. Yurécuaro (2026-12-01): 487 de 2,029 productos con
 * existencia (24 %) no tienen ubicación; con un conteo total por nivel el mapa sale casi completo.
 *
 * ── Las reglas de UB que se respetan (las mismas de `WarehouseLocationsAssignService.create`) ──
 *  · El PAPEL sale de la zona de la ubicación: tienda (`T`) → `exhibicion_tienda` (puede repetirse);
 *    bodega (`B`) → `surtido_fijo` si esa presentación no tiene uno, si no `reserva_preferida` si no
 *    tiene, y si ya tiene los dos **no se agrega**: se dice (`bodega_ya_tiene_surtido_y_reserva`).
 *  · La PRESENTACIÓN es el peldaño de la escalera de Kepler de ESA sucursal cuyo rótulo es la unidad
 *    en que se contó (sin unidad declarada = la base, peldaño 1). ⛔ Una unidad que no es ningún
 *    peldaño no se adivina: no se agrega (`unidad_sin_presentacion`). Sin ficha de Kepler tampoco
 *    (`sin_ficha_kepler`), igual que UB.
 *  · La ubicación tiene que estar `activa` (UB no asigna a una bloqueada).
 *  · «Ya estaba» = el producto ya tiene una asignación viva en esa ubicación (cualquier papel o
 *    presentación): no se duplica.
 *
 * ── Cuándo una asignación se propone para quitar ────────────────────────────────────────────
 *  Sólo en un folio TOTAL (en uno cíclico se cuenta una lista y lo demás no se buscó). Para la
 *  asignación (producto P, nivel B del rack R):
 *   1. si P tiene una captura viva en R SIN nivel → no se sabe en qué nivel estaba: no se propone;
 *   2. si B se MIDIÓ (alguien capturó en B, se declaró vacío, o el rack entero se cerró vacío) y P no
 *      tiene captura viva en B en ninguna vuelta → se propone (`medido: 'nivel'`);
 *   3. si R se contó sin niveles (pantalla vieja: ni capturas con nivel ni niveles declarados), R se
 *      cerró en alguna vuelta y P no aparece en R → se propone (`medido: 'rack'`);
 *   4. si no, no se propone: lo que no se midió no se afirma (regla 11).
 */

/** Origen que escribe el conteo en `bin_assignments.origin`. */
export const ORIGEN_ENCONTRADO_EN_CONTEO = 'encontrado_en_conteo';
/** 409 estable: el mapa sólo se completa desde un folio total. */
export const MAPA_SOLO_FOLIO_TOTAL = 'MAPA_SOLO_FOLIO_TOTAL';
/** 409 estable: el mapa se escribe con el conteo terminado (revisión o reconciliado), no a media vuelta. */
export const MAPA_CONTEO_ABIERTO = 'MAPA_CONTEO_ABIERTO';

export type MotivoNoAgregable =
  | 'sin_ficha_kepler'
  | 'unidad_sin_presentacion'
  | 'bodega_ya_tiene_surtido_y_reserva'
  | 'ubicacion_bloqueada'
  | 'zona_sin_papel';

/** Una ubicación del almacén, con su rack (el `id` de `v_warehouse_racks`). */
export interface UbicacionDelMapa {
  bin_id: string;
  code: string;
  zona: string | null;
  estado: string | null;
  aisle_id: string;
  rack_code: string;
}

/** Una asignación viva de `bin_assignments`. */
export interface AsignacionViva {
  id: string;
  product_id: string;
  bin_id: string;
  presentacion: number;
  papel: string;
}

/** Una captura de la bitácora con el producto de su renglón y la unidad en que se contó. */
export interface CapturaDelMapa extends CapturaConNivel {
  product_id: string | null;
  unit: string | null;
  /** El factor con que se normalizó (1 = unidad nativa; `null` = sin equivalencia). */
  unit_factor: string | number | null;
}

export interface EstadoDeRackDelFolio {
  aisle_id: string | null;
  pass: number;
  status: string;
  closed_empty: boolean | null;
}

export interface Agregar {
  product_id: string;
  bin_id: string;
  bin_code: string;
  aisle_id: string;
  rack_code: string;
  papel: AssignmentRole;
  presentacion: 1 | 2 | 3;
  presentacion_rotulo: string | null;
}

export interface NoAgregable {
  product_id: string;
  bin_id: string;
  bin_code: string;
  motivo: MotivoNoAgregable;
  /** La unidad que no casó con ningún peldaño, cuando ése es el motivo. */
  unidad?: string | null;
}

export interface Quitar {
  assignment_id: string;
  product_id: string;
  bin_id: string;
  bin_code: string;
  aisle_id: string;
  rack_code: string;
  papel: string;
  presentacion: number;
  medido: 'nivel' | 'rack';
}

export interface PlanDelMapa {
  agregar: Agregar[];
  ya_estaban: number;
  no_agregables: NoAgregable[];
  quitar: Quitar[];
}

/**
 * La presentación (peldaño) en que se contó, contra la escalera de Kepler. Puro.
 *  · factor 1 o sin unidad → la base (peldaño 1): la captura no se convirtió, está en la unidad
 *    nativa del folio, que es la base de la escalera.
 *  · si no, el peldaño cuyo rótulo es la unidad; si ninguno, el peldaño con ESE factor.
 *  · ⛔ si nada casa (o la captura quedó sin equivalencia y el rótulo no es ningún peldaño): `null`.
 */
export function presentacionDeLaCaptura(
  escalera: readonly ProductPresentation[],
  unit: string | null,
  factor: number | null,
): ProductPresentation | null {
  if (!unit || factor === 1) return escalera.find((x) => x.peldano === 1) ?? null;
  const porRotulo = escalera.find((x) => (x.rotulo ?? '').trim().toUpperCase() === unit.trim().toUpperCase());
  if (porRotulo) return porRotulo;
  if (factor != null) return escalera.find((x) => x.factor != null && x.peldano !== 1 && Number(x.factor) === factor) ?? null;
  return null;
}

/**
 * ⭐ El plan, PURO: qué se agrega, qué ya estaba, qué no se puede agregar (y por qué) y qué se propone
 * quitar. `escaleras`: por `product_id`, las presentaciones de Kepler de esa sucursal (`undefined` =
 * sin ficha).
 */
export function planDelMapa(e: {
  capturas: readonly CapturaDelMapa[];
  ubicaciones: readonly UbicacionDelMapa[];
  asignaciones: readonly AsignacionViva[];
  racks: readonly EstadoDeRackDelFolio[];
  nivelesVacios: readonly { bin_id: string }[];
  escaleras: ReadonlyMap<string, readonly ProductPresentation[]>;
}): PlanDelMapa {
  const ubic = new Map(e.ubicaciones.map((u) => [u.bin_id, u]));
  const vivas = capturasVivasConNivel(e.capturas).filter((c) => !!c.product_id);

  // ── Lo encontrado: (producto, nivel) con las unidades en que se contó ─────────────────────
  const encontrado = new Map<string, { product_id: string; bin_id: string; unidades: Map<string, { unit: string | null; factor: number | null }> }>();
  for (const c of vivas) {
    if (!c.bin_id) continue;
    const k = `${c.product_id}|${c.bin_id}`;
    const f = encontrado.get(k) ?? { product_id: c.product_id as string, bin_id: c.bin_id, unidades: new Map() };
    const unit = c.unit ? c.unit.trim().toUpperCase() : null;
    const factor = c.unit_factor == null ? null : Number(c.unit_factor);
    f.unidades.set(`${unit}|${factor}`, { unit, factor });
    encontrado.set(k, f);
  }
  const asignadoEn = new Set(e.asignaciones.map((a) => `${a.product_id}|${a.bin_id}`));
  // Los papeles únicos de bodega ya ocupados: (producto, presentación, papel). Crece con lo que se planea.
  const unicoOcupado = new Set(
    e.asignaciones.filter((a) => a.papel === 'surtido_fijo' || a.papel === 'reserva_preferida').map((a) => `${a.product_id}|${a.presentacion}|${a.papel}`),
  );

  const agregar: Agregar[] = [];
  const noAgregables: NoAgregable[] = [];
  let yaEstaban = 0;
  for (const f of [...encontrado.values()].sort((a, b) => (ubic.get(a.bin_id)?.code ?? '').localeCompare(ubic.get(b.bin_id)?.code ?? '') || a.product_id.localeCompare(b.product_id))) {
    const u = ubic.get(f.bin_id);
    if (!u) continue; // una ubicación fuera de este almacén no llega aquí (el servidor la valida al capturar)
    if (asignadoEn.has(`${f.product_id}|${f.bin_id}`)) { yaEstaban++; continue; }
    const base = { product_id: f.product_id, bin_id: f.bin_id, bin_code: u.code };
    if (u.estado !== 'activa') { noAgregables.push({ ...base, motivo: 'ubicacion_bloqueada' }); continue; }
    if (u.zona !== 'T' && u.zona !== 'B') { noAgregables.push({ ...base, motivo: 'zona_sin_papel' }); continue; }
    const esc = e.escaleras.get(f.product_id);
    if (!esc || !esc.length) { noAgregables.push({ ...base, motivo: 'sin_ficha_kepler' }); continue; }
    const peldanos = new Map<number, ProductPresentation>();
    for (const u0 of f.unidades.values()) {
      const p = presentacionDeLaCaptura(esc, u0.unit, u0.factor);
      if (!p) { noAgregables.push({ ...base, motivo: 'unidad_sin_presentacion', unidad: u0.unit }); continue; }
      peldanos.set(p.peldano, p);
    }
    for (const p of [...peldanos.values()].sort((a, b) => a.peldano - b.peldano)) {
      let papel: AssignmentRole | null;
      if (u.zona === 'T') papel = 'exhibicion_tienda';
      else if (!unicoOcupado.has(`${f.product_id}|${p.peldano}|surtido_fijo`)) papel = 'surtido_fijo';
      else if (!unicoOcupado.has(`${f.product_id}|${p.peldano}|reserva_preferida`)) papel = 'reserva_preferida';
      else papel = null;
      if (!papel) { noAgregables.push({ ...base, motivo: 'bodega_ya_tiene_surtido_y_reserva' }); continue; }
      if (papel !== 'exhibicion_tienda') unicoOcupado.add(`${f.product_id}|${p.peldano}|${papel}`);
      agregar.push({
        ...base, aisle_id: u.aisle_id, rack_code: u.rack_code, papel,
        presentacion: p.peldano, presentacion_rotulo: p.rotulo ? p.rotulo.slice(0, 12) : null,
      });
    }
  }

  // ── Lo que se propone quitar ─────────────────────────────────────────────────────────────
  const enNivel = new Set<string>(); // producto|nivel con captura viva
  const sinNivelEnRack = new Set<string>(); // producto|rack con captura viva SIN nivel
  const enRack = new Set<string>(); // producto|rack con cualquier captura viva
  const nivelesMedidos = new Set<string>(); // niveles con alguna captura viva (de quien sea)
  const racksConNiveles = new Set<string>(); // racks donde se contó por nivel (captura con nivel o nivel declarado)
  for (const c of vivas) {
    if (!c.aisle_id) continue;
    enRack.add(`${c.product_id}|${c.aisle_id}`);
    if (c.bin_id) {
      enNivel.add(`${c.product_id}|${c.bin_id}`);
      nivelesMedidos.add(c.bin_id);
      racksConNiveles.add(c.aisle_id);
    } else {
      sinNivelEnRack.add(`${c.product_id}|${c.aisle_id}`);
    }
  }
  for (const v of e.nivelesVacios) {
    nivelesMedidos.add(v.bin_id);
    const u = ubic.get(v.bin_id);
    if (u) racksConNiveles.add(u.aisle_id);
  }
  const rackVacio = new Set(e.racks.filter((r) => r.aisle_id && r.closed_empty === true).map((r) => r.aisle_id as string));
  const rackCerrado = new Set(e.racks.filter((r) => r.aisle_id && r.status === 'done').map((r) => r.aisle_id as string));

  const quitar: Quitar[] = [];
  for (const a of e.asignaciones) {
    const u = ubic.get(a.bin_id);
    if (!u) continue;
    const rack = u.aisle_id;
    if (sinNivelEnRack.has(`${a.product_id}|${rack}`)) continue; // (1) se encontró en el rack sin decir nivel
    let medido: 'nivel' | 'rack' | null = null;
    if (nivelesMedidos.has(a.bin_id) || rackVacio.has(rack)) {
      if (!enNivel.has(`${a.product_id}|${a.bin_id}`)) medido = 'nivel'; // (2)
    } else if (!racksConNiveles.has(rack) && rackCerrado.has(rack) && !enRack.has(`${a.product_id}|${rack}`)) {
      medido = 'rack'; // (3)
    }
    if (!medido) continue;
    quitar.push({
      assignment_id: a.id, product_id: a.product_id, bin_id: a.bin_id, bin_code: u.code,
      aisle_id: rack, rack_code: u.rack_code, papel: a.papel, presentacion: a.presentacion, medido,
    });
  }
  quitar.sort((x, y) => x.rack_code.localeCompare(y.rack_code) || x.bin_code.localeCompare(y.bin_code) || x.product_id.localeCompare(y.product_id));

  return { agregar, ya_estaban: yaEstaban, no_agregables: noAgregables, quitar };
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Lo que se lee de la base y lo que se escribe
// ─────────────────────────────────────────────────────────────────────────────────────────────

/** Lo que publica `GET counts/:id/map`. Sin cantidades: el mapa dice DÓNDE, nunca CUÁNTO. */
export interface MapaDelConteo {
  folio: string;
  status: string;
  /** `true` = el conteo terminó (revisión o reconciliado) y el supervisor ya puede aplicar y quitar. */
  puede_escribir: boolean;
  /** Por qué todavía no (`MAPA_CONTEO_ABIERTO`), si no puede. */
  motivo: string | null;
  agregar: (Agregar & { sku: string | null; nombre: string | null })[];
  ya_estaban: number;
  no_agregables: (NoAgregable & { sku: string | null; nombre: string | null })[];
  /** Agrupado por rack: el supervisor aprueba de un toque por rack. */
  quitar: { aisle_id: string; rack_code: string; asignaciones: (Quitar & { sku: string | null; nombre: string | null })[] }[];
  /** Lo que este folio ya escribió en el mapa (con su origen): agregadas y quitadas. */
  agregadas_por_este_folio: number;
  quitadas_por_este_folio: number;
}

interface FolioDelMapa { id: string; folio: string; status: string; type: string | null; warehouse_id: string }

async function folioDelMapa(trx: Knex.Transaction, countId: string): Promise<FolioDelMapa> {
  const f = await trx('commercial.inventory_counts').where({ id: countId }).first('id', 'folio', 'status', 'type', 'warehouse_id');
  if (!f) throw new NotFoundException('Folio no encontrado');
  if (f.type !== 'full')
    throw new ConflictException({
      statusCode: 409, error: 'Conflict', code: MAPA_SOLO_FOLIO_TOTAL,
      message: 'El mapa sólo se completa desde un conteo total: en uno cíclico no se buscó lo que no estaba en la lista.',
    });
  return f as FolioDelMapa;
}

const PUEDE_ESCRIBIR = new Set(['review', 'reconciled']);

async function leerYPlanear(trx: Knex.Transaction, f: FolioDelMapa): Promise<{ plan: PlanDelMapa; productos: Map<string, { sku: string | null; nombre: string | null }> }> {
  const capturas: CapturaDelMapa[] = (await trx.raw(
    `SELECT l.scan_uuid, l.item_id, l.slot, l.aisle_id, l.applied_by, l.applied_at, l.quantity_native,
            l.capture_kind, l.undoes_scan_uuid, l.bin_id, l.unit, l.unit_factor, i.product_id
       FROM commercial.inventory_count_scan_log l
       JOIN commercial.inventory_count_items i ON i.id = l.item_id
      WHERE l.count_id = ?
      ORDER BY l.applied_at ASC, l.scan_uuid ASC`,
    [f.id],
  )).rows;
  const ubicaciones: UbicacionDelMapa[] = (await trx.raw(
    `SELECT b.id AS bin_id, b.code, b.zona, b.estado, v.id AS aisle_id, v.code AS rack_code
       FROM commercial.warehouse_bins b
       JOIN commercial.warehouse_bins rb
         ON rb.warehouse_id = b.warehouse_id AND rb.zona IS NOT DISTINCT FROM b.zona
        AND rb.pasillo IS NOT DISTINCT FROM b.pasillo AND rb.rack = b.rack
       JOIN commercial.v_warehouse_racks v ON v.id = rb.id
      WHERE b.warehouse_id = ?::uuid`,
    [f.warehouse_id],
  )).rows;
  const asignaciones: AsignacionViva[] = (await trx.raw(
    `SELECT a.id, a.product_id, a.bin_id, a.presentacion::int AS presentacion, a.papel
       FROM commercial.bin_assignments a
       JOIN commercial.warehouse_bins b ON b.tenant_id = a.tenant_id AND b.id = a.bin_id
      WHERE a.warehouse_id = ?::uuid AND a.deleted_at IS NULL AND b.estado <> 'baja'`,
    [f.warehouse_id],
  )).rows;
  const racks: EstadoDeRackDelFolio[] = (await trx('commercial.inventory_count_rack_state')
    .where({ count_id: f.id })
    .select('aisle_id', 'pass', 'status', 'closed_empty'))
    .map((r: { aisle_id: string | null; pass: number | string; status: string; closed_empty: boolean | null }) => ({ ...r, pass: Number(r.pass) }));
  const nivelesVacios: { bin_id: string }[] = await trx('commercial.inventory_count_level_state')
    .where({ count_id: f.id, empty: true })
    .select('bin_id');

  // Los productos que hacen falta para nombrar y para la escalera.
  const ids = [...new Set([...capturas.map((c) => c.product_id), ...asignaciones.map((a) => a.product_id)].filter((x): x is string => !!x))];
  const productos = new Map<string, { sku: string | null; nombre: string | null }>();
  if (ids.length) {
    const filas: { id: string; sku: string | null; nombre: string | null }[] = await trx('public.products').whereIn('id', ids).select('id', 'sku', 'nombre');
    for (const p of filas) productos.set(p.id, { sku: p.sku ?? null, nombre: p.nombre ?? null });
  }
  // La escalera de Kepler sólo de lo encontrado con nivel (lo que se puede agregar).
  const escaleras = new Map<string, ProductPresentation[]>();
  const wh = await trx('commercial.warehouses').where({ id: f.warehouse_id }).first('kepler_code');
  const conNivel = [...new Set(capturas.filter((c) => c.bin_id && c.product_id).map((c) => c.product_id as string))];
  const skus = conNivel.map((id) => String(productos.get(id)?.sku ?? '').trim()).filter(Boolean);
  if (wh?.kepler_code && skus.length) {
    const porSku = await escalerasDeClaves(trx, String(wh.kepler_code).trim(), [...new Set(skus)]);
    for (const id of conNivel) {
      const sku = String(productos.get(id)?.sku ?? '').trim();
      const esc = porSku.get(sku);
      if (esc) escaleras.set(id, esc.presentaciones);
    }
  }
  return { plan: planDelMapa({ capturas, ubicaciones, asignaciones, racks, nivelesVacios, escaleras }), productos };
}

/** `GET counts/:id/map` — lo que el conteo agrega y lo que propone quitar, por rack. */
export async function leerMapaDelConteo(trx: Knex.Transaction, countId: string): Promise<MapaDelConteo> {
  const f = await folioDelMapa(trx, countId);
  const { plan, productos } = await leerYPlanear(trx, f);
  const nombre = (id: string) => productos.get(id) ?? { sku: null, nombre: null };
  const porRack = new Map<string, MapaDelConteo['quitar'][number]>();
  for (const q of plan.quitar) {
    const g = porRack.get(q.aisle_id) ?? { aisle_id: q.aisle_id, rack_code: q.rack_code, asignaciones: [] };
    g.asignaciones.push({ ...q, ...nombre(q.product_id) });
    porRack.set(q.aisle_id, g);
  }
  const [{ agregadas, quitadas }] = (await trx.raw(
    `SELECT count(*) FILTER (WHERE origin_count_id = ?::uuid)::int AS agregadas,
            count(*) FILTER (WHERE removed_by_count_id = ?::uuid)::int AS quitadas
       FROM commercial.bin_assignments WHERE warehouse_id = ?::uuid`,
    [f.id, f.id, f.warehouse_id],
  )).rows;
  const puede = PUEDE_ESCRIBIR.has(f.status);
  return {
    folio: f.folio,
    status: f.status,
    puede_escribir: puede,
    motivo: puede ? null : MAPA_CONTEO_ABIERTO,
    agregar: plan.agregar.map((a) => ({ ...a, ...nombre(a.product_id) })),
    ya_estaban: plan.ya_estaban,
    no_agregables: plan.no_agregables.map((n) => ({ ...n, ...nombre(n.product_id) })),
    quitar: [...porRack.values()],
    agregadas_por_este_folio: Number(agregadas) || 0,
    quitadas_por_este_folio: Number(quitadas) || 0,
  };
}

function exigirConteoTerminado(f: FolioDelMapa): void {
  if (!PUEDE_ESCRIBIR.has(f.status))
    throw new ConflictException({
      statusCode: 409, error: 'Conflict', code: MAPA_CONTEO_ABIERTO,
      message: `El folio está en '${f.status}': el mapa se escribe cuando el conteo terminó (revisión o reconciliado).`,
    });
}

/**
 * `POST counts/:id/map/apply` — agrega al mapa TODO lo encontrado donde no estaba. Idempotente: una
 * segunda vez lo encuentra como «ya estaba». `ON CONFLICT DO NOTHING` cubre la carrera con otra
 * persona asignando a mano en UB (los dos índices únicos de `bin_assignments`).
 */
export async function aplicarEncontrados(trx: Knex.Transaction, countId: string, uid: string): Promise<{ agregadas: number; ya_estaban: number; no_agregables: number }> {
  const f = await folioDelMapa(trx, countId);
  exigirConteoTerminado(f);
  await trx.raw(`SELECT pg_advisory_xact_lock(hashtext(?))`, [`icr-z08-mapa:${f.warehouse_id}`]);
  const { plan } = await leerYPlanear(trx, f);
  let agregadas = 0;
  for (const a of plan.agregar) {
    const r = await trx.raw(
      `INSERT INTO commercial.bin_assignments
         (tenant_id, warehouse_id, product_id, bin_id, presentacion, presentacion_rotulo, papel,
          origin, origin_count_id, created_by, updated_by)
       VALUES (public.current_tenant_id(), ?::uuid, ?::uuid, ?::uuid, ?, ?, ?, ?, ?::uuid, ?::uuid, ?::uuid)
       ON CONFLICT DO NOTHING`,
      [f.warehouse_id, a.product_id, a.bin_id, a.presentacion, a.presentacion_rotulo, a.papel,
        ORIGEN_ENCONTRADO_EN_CONTEO, f.id, uid, uid],
    );
    agregadas += Number(r.rowCount) || 0;
  }
  return { agregadas, ya_estaban: plan.ya_estaban + (plan.agregar.length - agregadas), no_agregables: plan.no_agregables.length };
}

/**
 * `POST counts/:id/map/remove` — el supervisor aprueba quitar lo propuesto en UN rack (un toque).
 * `assignment_ids` opcional: aprueba sólo esas (las demás siguen propuestas). ⛔ Sólo se quita lo
 * que el plan PROPONE en ese momento: un id que ya no está propuesto (alguien lo contó, o ya se
 * quitó) no se toca. No se borra: `deleted_at` + quién + el folio (`removed_by_count_id`).
 */
export async function quitarPropuestasDelRack(
  trx: Knex.Transaction,
  countId: string,
  uid: string,
  aisleId: string,
  assignmentIds?: readonly string[] | null,
): Promise<{ quitadas: number; siguen_propuestas: number }> {
  const f = await folioDelMapa(trx, countId);
  exigirConteoTerminado(f);
  await trx.raw(`SELECT pg_advisory_xact_lock(hashtext(?))`, [`icr-z08-mapa:${f.warehouse_id}`]);
  const { plan } = await leerYPlanear(trx, f);
  const delRack = plan.quitar.filter((q) => q.aisle_id === aisleId);
  const elegidas = assignmentIds && assignmentIds.length ? delRack.filter((q) => assignmentIds.includes(q.assignment_id)) : delRack;
  if (!elegidas.length) return { quitadas: 0, siguen_propuestas: delRack.length };
  const n = await trx('commercial.bin_assignments')
    .whereIn('id', elegidas.map((q) => q.assignment_id))
    .whereNull('deleted_at')
    .update({ deleted_at: trx.fn.now(), deleted_by: uid, removed_by_count_id: f.id, updated_at: trx.fn.now(), updated_by: uid });
  return { quitadas: Number(n) || 0, siguen_propuestas: delRack.length - (Number(n) || 0) };
}
