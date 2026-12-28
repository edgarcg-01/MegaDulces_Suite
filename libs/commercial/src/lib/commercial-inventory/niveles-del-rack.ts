import { ConflictException } from '@nestjs/common';
import type { Knex } from 'knex';

/**
 * ⭐⭐ `[ICR.Z1.3]` — **El conteo es por rack, y la captura dice en qué NIVEL.**
 *
 * Edgar, 2026-12-02: *«el inventario sí por rack, pero que el contador nos diga en qué nivel está:
 * primero se lee la etiqueta del rack con nivel, cuenta, termina y lee la etiqueta del nivel 2, y
 * cuenta, y así hasta terminar los niveles del rack»*.
 *
 * El rack sigue siendo la unidad de reparto (un dueño por rack y vuelta, `[ICR.M8]`). Los niveles
 * de un rack son sus `warehouse_bins` activos (mismo almacén, zona, pasillo y rack; `TC061` = rack
 * `TC06` nivel 1). El nivel es un ATRIBUTO de la captura (`inventory_count_scan_log.bin_id`):
 * ⛔ no entra en la identidad de la suma, el reemplazo ni el deshacer (renglón, rack, persona,
 * vuelta), así que el total por producto no cambia de grano.
 *
 * Aquí viven, sin Nest, las reglas que se prueban solas: el PLIEGUE de capturas vivas (el mismo de
 * `InventoryCountService.capturasVivas`, cruzado por una prueba), el estado de cada nivel y qué
 * falta para cerrar un rack. Las lecturas a la base que comparten la captura y el cierre, también.
 */

/** Una fila de la bitácora tal como la leen el cierre del rack y el mapa. */
export interface CapturaConNivel {
  scan_uuid: string;
  item_id: string;
  slot: string;
  aisle_id: string | null;
  applied_by: string | null;
  applied_at: string | Date;
  quantity_native: string | number | null;
  capture_kind?: string | null;
  undoes_scan_uuid?: string | null;
  bin_id?: string | null;
}

/**
 * ⭐ `[ICR.Z1.14]` **El PLIEGUE**, para todas las vueltas y renglones a la vez: `add` se agrega a lo
 * que su identidad (renglón, vuelta, rack, persona) ya tenía, `replace`/NULL deja la identidad sólo
 * con ésa, una fila `undo` saca la captura que nombra (si es de la misma persona), y una captura sin
 * cantidad no cuenta. Las filas tienen que venir en orden `(applied_at, scan_uuid)`.
 *
 * ⛔ Es la definición de «viva» que publicó F para todos (bitácora §2). Si cambia allá
 * (`capturasVivas`), cambia aquí: `niveles-del-rack.spec.ts` cruza las dos con los mismos casos.
 */
export function capturasVivasConNivel<T extends CapturaConNivel>(filas: readonly T[]): T[] {
  const deshechas = new Map<string, Set<string | null>>();
  for (const f of filas) {
    if (f.capture_kind !== 'undo' || !f.undoes_scan_uuid) continue;
    const quien = deshechas.get(f.undoes_scan_uuid) ?? new Set<string | null>();
    quien.add(f.applied_by);
    deshechas.set(f.undoes_scan_uuid, quien);
  }
  const vivas = new Map<string, T[]>();
  for (const f of filas) {
    if (f.capture_kind === 'undo') continue;
    if (f.quantity_native == null) continue;
    if (deshechas.get(f.scan_uuid)?.has(f.applied_by)) continue;
    const k = `${f.item_id}|${f.slot}|${f.aisle_id ?? '@sin-rack'}|${f.applied_by ?? '@sin-persona'}`;
    if (f.capture_kind === 'add') vivas.set(k, [...(vivas.get(k) ?? []), f]);
    else vivas.set(k, [f]);
  }
  return [...vivas.values()].flat();
}

/** Un nivel del rack, como lo publica la cola. */
export interface NivelDelRack {
  bin_id: string;
  /** La etiqueta pegada en la repisa (`TC062`). */
  code: string;
  /** `warehouse_bins.nivel`; `null` si la ubicación no lo trae. */
  nivel: number | null;
  /**
   * `contado` = tiene alguna captura viva en esta vuelta · `vacio` = se declaró vacío al cerrar ·
   * `pendiente` = ni lo uno ni lo otro. ⛔ Una captura viva gana sobre un «vacío» (se contó).
   */
  estado: 'contado' | 'vacio' | 'pendiente';
}

/** El estado de cada nivel a partir de lo visitado y lo declarado vacío. Puro. */
export function estadoDeNiveles(
  niveles: readonly { bin_id: string; code: string; nivel: number | null }[],
  visitados: ReadonlySet<string>,
  vacios: ReadonlySet<string>,
): NivelDelRack[] {
  return niveles.map((n) => ({
    ...n,
    estado: visitados.has(n.bin_id) ? 'contado' : vacios.has(n.bin_id) ? 'vacio' : 'pendiente',
  }));
}

/** Código estable del 409 de cerrar un rack con niveles sin visitar ni declarar. */
export const NIVELES_SIN_DECLARAR = 'NIVELES_SIN_DECLARAR';
/** Código estable del 409 de declarar vacío un nivel que tiene capturas vivas en esa vuelta. */
export const NIVEL_VACIO_CON_CAPTURAS = 'NIVEL_VACIO_CON_CAPTURAS';
/** `[ICR.Z1.3]` Código estable del 409: el `bin_id` no es un nivel activo del rack de la captura. */
export const NIVEL_FUERA_DEL_RACK = 'NIVEL_FUERA_DEL_RACK';
/** `[ICR.Z1.3]` Código estable del 409: la persona no tiene (ni tuvo) ese rack en esa vuelta. */
export const RACK_NO_ES_TUYO = 'RACK_NO_ES_TUYO';

/** El `WHERE` de «las ubicaciones del mismo rack físico que `r`». Exportado: la compuerta (C) lo usa. */
export const MISMO_RACK = `b.warehouse_id = r.warehouse_id
         AND b.zona IS NOT DISTINCT FROM r.zona
         AND b.pasillo IS NOT DISTINCT FROM r.pasillo
         AND b.rack = r.rack`;
/** Un nivel cuenta si la ubicación está activa y no dada de baja (la misma regla que la cola). */
export const NIVEL_ACTIVO = `b.active = true AND COALESCE(b.estado, 'activa') <> 'baja'`;

/**
 * Los niveles de un rack (`aisle_id` = el `id` que publica `v_warehouse_racks`, que es un
 * `warehouse_bins.id`), en orden de nivel. Sin rack (el montón), ninguno.
 */
export async function nivelesDelRack(
  trx: Knex | Knex.Transaction,
  aisleId: string | null,
): Promise<{ bin_id: string; code: string; nivel: number | null }[]> {
  if (!aisleId) return [];
  const { rows } = await trx.raw(
    `SELECT b.id AS bin_id, b.code, b.nivel
       FROM commercial.warehouse_bins r
       JOIN commercial.warehouse_bins b ON ${MISMO_RACK}
      WHERE r.id = ?::uuid AND r.rack IS NOT NULL AND ${NIVEL_ACTIVO}
      ORDER BY b.nivel NULLS LAST, b.code`,
    [aisleId],
  );
  return (rows as { bin_id: string; code: string; nivel: number | string | null }[]).map((f) => ({
    bin_id: f.bin_id,
    code: f.code,
    nivel: f.nivel == null ? null : Number(f.nivel),
  }));
}

/**
 * El rack (`v_warehouse_racks.id`) al que pertenece una ubicación ACTIVA de este almacén, o `null`
 * si la ubicación no existe, no es de este almacén, no está activa o no tiene rack.
 */
export async function rackDelNivel(
  trx: Knex | Knex.Transaction,
  binId: string,
  warehouseId: string,
): Promise<string | null> {
  const { rows } = await trx.raw(
    `SELECT v.id
       FROM commercial.warehouse_bins b
       JOIN commercial.warehouse_bins r ON ${MISMO_RACK}
       JOIN commercial.v_warehouse_racks v ON v.id = r.id
      WHERE b.id = ?::uuid AND b.warehouse_id = ?::uuid AND ${NIVEL_ACTIVO}
      LIMIT 1`,
    [binId, warehouseId],
  );
  return (rows as { id: string }[])[0]?.id ?? null;
}

/**
 * ⛔ `[ICR.Z1.3]` **La captura con nivel tiene que caer en el rack de la persona.** Lo llama sólo
 * `submitCount`, y sólo cuando viene `bin_id` (sin él todo funciona como hasta hoy).
 *
 *  1. El nivel es una ubicación activa de ESTE almacén. Sin rack declarado, el rack de la captura
 *     sale del nivel; con rack declarado, el nivel tiene que ser suyo → 409 `NIVEL_FUERA_DEL_RACK`.
 *  2. En las vueltas de la cola (1 y 2) la persona tiene que tener, o haber tenido, ese rack en esa
 *     vuelta (`held_by`: también vale quien se unió) → 409 `RACK_NO_ES_TUYO`. Se mira `held_by` y no
 *     el estado `taken` a propósito: una captura hecha sin red puede subir después de «Terminé»,
 *     y rechazarla por eso perdería una captura real. El desempate (`count_3`) no tiene cola.
 *
 * Devuelve el rack de la captura (el pedido, o el del nivel).
 */
export async function validarNivelDeLaCaptura(
  trx: Knex | Knex.Transaction,
  p: { countId: string; warehouseId: string; binId: string; aisleId: string | null; slot: string; uid: string; porSupervisor?: boolean },
): Promise<string> {
  const rack = await rackDelNivel(trx, p.binId, p.warehouseId);
  if (!rack || (p.aisleId && rack !== p.aisleId)) {
    throw new ConflictException({
      statusCode: 409,
      error: 'Conflict',
      code: NIVEL_FUERA_DEL_RACK,
      message: 'Esa etiqueta no es un nivel del anaquel donde estás contando. Escanea la etiqueta del nivel de este anaquel.',
      bin_id: p.binId,
      aisle_id: p.aisleId,
    });
  }
  const vuelta = p.slot === 'count_1' ? 1 : p.slot === 'count_2' ? 2 : null;
  // `[ICR.8E.1]` Cuando el supervisor decide que entre, ya no se pregunta de quién es el anaquel.
  if (vuelta != null && !p.porSupervisor) {
    const { rows } = await trx.raw(
      `SELECT 1 FROM commercial.inventory_count_rack_state
        WHERE count_id = ? AND aisle_id = ?::uuid AND pass = ? AND ?::uuid = ANY(held_by)
        LIMIT 1`,
      [p.countId, rack, vuelta, p.uid],
    );
    if (!rows.length) {
      throw new ConflictException({
        statusCode: 409,
        error: 'Conflict',
        code: RACK_NO_ES_TUYO,
        message: 'Ese anaquel no es tuyo en esta vuelta. Cuenta en el anaquel que te entregó la cola.',
        bin_id: p.binId,
        aisle_id: rack,
        pass: vuelta,
      });
    }
  }
  return rack;
}

/** Lo que el cierre del rack y la cola leen de la bitácora de UN rack y UNA vuelta. */
export async function nivelesVisitados(
  trx: Knex | Knex.Transaction,
  countId: string,
  aisleId: string,
  pass: number,
): Promise<Set<string>> {
  const filas: CapturaConNivel[] = await trx('commercial.inventory_count_scan_log')
    .where({ count_id: countId, aisle_id: aisleId, slot: `count_${pass}` })
    .orderBy('applied_at', 'asc')
    .orderBy('scan_uuid', 'asc')
    .select('scan_uuid', 'item_id', 'slot', 'aisle_id', 'applied_by', 'applied_at', 'quantity_native', 'capture_kind', 'undoes_scan_uuid', 'bin_id');
  const visitados = new Set(capturasVivasConNivel(filas).map((f) => f.bin_id).filter((b): b is string => !!b));
  // ⭐ (integración, simulación paso 6) Un nivel donde el contador encontró un producto que «lo cuenta
  // otro» también se VISITÓ: estuvo ahí, lo vio y lo dejó para otra persona. Sin esto, «Terminé» le
  // pedía declarar vacío un nivel con mercancía (409 NIVELES_SIN_DECLARAR en la simulación).
  const otros: { bin_id: string | null }[] = await trx('commercial.inventory_count_needs_other_counter')
    .where({ count_id: countId, aisle_id: aisleId, pass })
    .whereNotNull('bin_id')
    .select('bin_id');
  for (const o of otros) if (o.bin_id) visitados.add(o.bin_id);
  return visitados;
}

/** Los niveles de UN rack y UNA vuelta que ya se declararon vacíos. */
export async function nivelesDeclaradosVacios(
  trx: Knex | Knex.Transaction,
  countId: string,
  aisleId: string,
  pass: number,
): Promise<Set<string>> {
  const filas: { bin_id: string }[] = await trx('commercial.inventory_count_level_state')
    .where({ count_id: countId, aisle_id: aisleId, pass, empty: true })
    .select('bin_id');
  return new Set(filas.map((f) => f.bin_id));
}

/** Los niveles del rack con su estado en esa vuelta (lo que la cola le publica a la pantalla). */
export async function nivelesConEstado(
  trx: Knex | Knex.Transaction,
  countId: string,
  aisleId: string | null,
  pass: number,
): Promise<NivelDelRack[]> {
  if (!aisleId) return [];
  const niveles = await nivelesDelRack(trx, aisleId);
  if (!niveles.length) return [];
  return estadoDeNiveles(
    niveles,
    await nivelesVisitados(trx, countId, aisleId, pass),
    await nivelesDeclaradosVacios(trx, countId, aisleId, pass),
  );
}

/**
 * ⛔ `[ICR.Z1.3]` **Lo que falta para cerrar un rack**: los niveles que no tienen captura viva en
 * esta vuelta, no estaban declarados vacíos y no vienen declarados vacíos ahora. Puro.
 *
 * Y lo que se declara vacío teniendo capturas vivas es una contradicción (`contradicen`): el
 * servidor la rechaza igual que A rechaza un rack vacío con capturas.
 */
export function faltaParaCerrar(
  niveles: readonly { bin_id: string; code: string; nivel: number | null }[],
  visitados: ReadonlySet<string>,
  yaVacios: ReadonlySet<string>,
  declaradosAhora: ReadonlySet<string>,
): { pendientes: { bin_id: string; code: string; nivel: number | null }[]; contradicen: { bin_id: string; code: string; nivel: number | null }[]; ajenos: string[] } {
  const delRack = new Set(niveles.map((n) => n.bin_id));
  return {
    pendientes: niveles.filter((n) => !visitados.has(n.bin_id) && !yaVacios.has(n.bin_id) && !declaradosAhora.has(n.bin_id)),
    contradicen: niveles.filter((n) => declaradosAhora.has(n.bin_id) && visitados.has(n.bin_id)),
    ajenos: [...declaradosAhora].filter((b) => !delRack.has(b)),
  };
}

/**
 * ⭐ `[ICR.Z1.3]` (simulación del 2-dic) **«Lo cuenta otro».** La cola puede darle el SEGUNDO conteo
 * de un anaquel a quien contó en el primero, en otro anaquel, un producto que también vive aquí. Su
 * captura no puede entrar (el doble conteo ciego exige otra persona), pero tampoco se le bloquea
 * (decisión del PM): el par (producto, anaquel, vuelta) queda registrado para que lo cuente otra
 * persona, y la pantalla le dice «déjalo». Sólo cuando la cola le dio ESE anaquel en ESA vuelta
 * (`held_by`); fuera de la cola la segregación sigue siendo un 409.
 */
export const LO_CUENTA_OTRO =
  'Este producto lo contaste en el primer conteo: déjalo, lo cuenta otra persona.';

export async function laColaTeDioElAnaquel(
  trx: Knex | Knex.Transaction,
  countId: string,
  aisleId: string | null,
  pass: number,
  uid: string,
): Promise<boolean> {
  if (!aisleId) return false;
  const { rows } = await trx.raw(
    `SELECT 1 FROM commercial.inventory_count_rack_state
      WHERE count_id = ? AND aisle_id = ?::uuid AND pass = ? AND ?::uuid = ANY(held_by) LIMIT 1`,
    [countId, aisleId, pass, uid],
  );
  return ((rows as unknown[] | undefined) ?? []).length > 0;
}

export async function registrarLoCuentaOtro(
  trx: Knex | Knex.Transaction,
  p: { countId: string; itemId: string; productId: string | null; aisleId: string; pass: number; binId: string | null; uid: string },
): Promise<void> {
  await trx.raw(
    `INSERT INTO commercial.inventory_count_needs_other_counter
       (tenant_id, count_id, item_id, product_id, aisle_id, pass, bin_id, reported_by, created_by, updated_by)
     VALUES (public.current_tenant_id(), ?, ?, ?::uuid, ?::uuid, ?, ?::uuid, ?::uuid, ?::uuid, ?::uuid)
     ON CONFLICT (tenant_id, count_id, item_id, aisle_id, pass) DO NOTHING`,
    [p.countId, p.itemId, p.productId, p.aisleId, p.pass, p.binId, p.uid, p.uid, p.uid],
  );
}

/** Un renglón de «lo cuenta otro», como lo leen la compuerta (C) y «Atiende ahora». */
export interface LoCuentaOtro {
  item_id: string;
  product_id: string | null;
  sku: string | null;
  nombre: string | null;
  aisle_id: string;
  rack_code: string | null;
  pass: number;
  bin_id: string | null;
  bin_code: string | null;
  reported_by: string;
  reported_by_name: string | null;
  reported_at: string;
  /** ⭐ `true` = ya lo contó otra persona en ese anaquel y vuelta (captura viva): deja de estar pendiente. */
  contado_por_otro: boolean;
}

/**
 * `GET counts/:id/rack/lo-cuenta-otro` — los pares (producto, anaquel, vuelta) que alguien dejó para
 * otra persona. `contado_por_otro` sale del PLIEGUE de la bitácora (deshacer la saca).
 */
export async function leerLoCuentaOtro(trx: Knex | Knex.Transaction, countId: string): Promise<LoCuentaOtro[]> {
  const { rows } = await trx.raw(
    `SELECT o.item_id, o.product_id, p.sku, p.nombre, o.aisle_id, v.code AS rack_code, o.pass::int AS pass,
            o.bin_id, b.code AS bin_code, o.reported_by, COALESCE(u.nombre, u.username) AS reported_by_name,
            o.reported_at
       FROM commercial.inventory_count_needs_other_counter o
       LEFT JOIN public.products p ON p.id = o.product_id
       LEFT JOIN commercial.v_warehouse_racks v ON v.id = o.aisle_id
       LEFT JOIN commercial.warehouse_bins b ON b.id = o.bin_id
       LEFT JOIN identity.users u ON u.id = o.reported_by
      WHERE o.count_id = ?
      ORDER BY v.code NULLS LAST, p.nombre NULLS LAST`,
    [countId],
  );
  const filas = rows as Omit<LoCuentaOtro, 'contado_por_otro'>[];
  if (!filas.length) return [];
  const capturas: CapturaConNivel[] = await trx('commercial.inventory_count_scan_log')
    .where({ count_id: countId })
    .whereIn('item_id', [...new Set(filas.map((f) => f.item_id))])
    .orderBy('applied_at', 'asc')
    .orderBy('scan_uuid', 'asc')
    .select('scan_uuid', 'item_id', 'slot', 'aisle_id', 'applied_by', 'applied_at', 'quantity_native', 'capture_kind', 'undoes_scan_uuid', 'bin_id');
  const vivas = capturasVivasConNivel(capturas);
  return filas.map((f) => ({
    ...f,
    contado_por_otro: vivas.some((c) => c.item_id === f.item_id && c.aisle_id === f.aisle_id && c.slot === `count_${f.pass}`),
  }));
}

/** `[ICR.Z1.3]` La hora del teléfono, si es una fecha válida entre hace 30 días y mañana; si no, `null`. */
export function horaDelTelefono(v: unknown, ahora = Date.now()): string | null {
  if (typeof v !== 'string' || !v.trim()) return null;
  const t = Date.parse(v);
  if (!Number.isFinite(t)) return null;
  if (t < ahora - 30 * 86_400_000 || t > ahora + 86_400_000) return null;
  return new Date(t).toISOString();
}
