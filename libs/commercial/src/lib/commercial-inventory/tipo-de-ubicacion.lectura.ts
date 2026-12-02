/**
 * `[ICR.Z1.7]` — **Lo que el conteo lee del tipo de ubicación.** Sólo LEE; no escribe nada.
 *
 * Dos lecturas, las dos con la conexión que ya trae el tenant (`tk.run`: `warehouse_bins` y la
 * bitácora tienen RLS forzado):
 *
 *  1. `leerTiposDelAlmacen` — el tipo de cada rack y nivel vivo del almacén del folio. Sin
 *     cantidades. El rack es el de la cola: `v_warehouse_racks.id` (el `aisle_id` de la bitácora).
 *  2. `leerLoContadoPorTipo` — qué parte de lo contado vino de cada tipo, por renglón y vuelta.
 *     Deriva de la bitácora (sin tocar `submitCount` ni copiar nada): las capturas VIVAS con el
 *     MISMO pliegue de `[ICR.Z1.14]` (`cteCapturasVivas` de la compuerta, no una segunda copia), su
 *     nivel (`scan_log.bin_id`, `[ICR.Z1.3]`) y su rack (`aisle_id`), cruzados con el tipo.
 *
 * Sin la columna `warehouse_bins.inventory_class` (migración `20261202072156`) las dos devuelven
 * `medido: false` con el motivo — nunca «todo es venta».
 */
import type { Knex } from 'knex';
import type {
  CountedByClass,
  CountedByClassPart,
  CountedByClassTotals,
  InventoryClass,
  InventoryClassLevel,
  InventoryClassOrigin,
  InventoryClassRack,
  InventoryLocationClasses,
} from '@megadulces/contracts';
import { INVENTORY_CLASSES } from '@megadulces/contracts';
import { cteCapturasVivas } from './compuerta/compuerta.sql';
import { efectoDeUbicacion } from './efecto-de-ubicacion';

export const MOTIVO_SIN_MIGRACION =
  'Falta la migración 20261202072156 (tipo de ubicación para el inventario): no se sabe qué ubicaciones son especiales.';

async function existeColumna(t: Knex, rel: string, col: string): Promise<boolean> {
  const { rows } = (await t.raw(
    `SELECT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass(?) AND attname = ? AND NOT attisdropped) AS ok`,
    [rel, col],
  )) as { rows: { ok: boolean }[] };
  return !!rows[0]?.ok;
}

/** ¿La base ya tiene el tipo de ubicación? Lo usan también las escrituras (UB) para no dar 500. */
export function tipoDeUbicacionExiste(t: Knex): Promise<boolean> {
  return existeColumna(t, 'commercial.warehouse_bins', 'inventory_class');
}

interface FilaNivel {
  bin_id: string;
  code: string;
  nivel: number | null;
  inventory_class: InventoryClass;
  activa: boolean;
  rack_id: string | null;
  rack_code: string | null;
  set_at: string | null;
  despues: boolean;
}

interface Mapa {
  niveles: FilaNivel[];
  porBin: Map<string, FilaNivel>;
  /** rack id → niveles VIVOS (si el rack no tiene vivos, todos). */
  porRack: Map<string, FilaNivel[]>;
}

/**
 * El mapa de tipos del almacén. `corte` = la hora contra la que se marca «cambiado después del
 * corte» (`null` = no se marca). Incluye niveles dados de baja (una captura vieja puede apuntarlos),
 * pero el tipo de un rack se decide con sus niveles vivos.
 */
async function leerMapa(t: Knex, warehouseId: string, corte: string | null): Promise<Mapa> {
  const { rows } = (await t.raw(
    `SELECT b.id AS bin_id, b.code, b.nivel, b.inventory_class, b.active AS activa,
            r.id AS rack_id, r.code AS rack_code,
            to_char(b.inventory_class_set_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS set_at,
            (?::timestamptz IS NOT NULL AND b.inventory_class_set_at > ?::timestamptz) AS despues
       FROM commercial.warehouse_bins b
       LEFT JOIN commercial.v_warehouse_racks r
         ON r.warehouse_id = b.warehouse_id AND b.rack IS NOT NULL
        AND r.code = COALESCE(b.zona, chr(63)) || COALESCE(b.pasillo, chr(63)) || lpad(COALESCE(b.rack, 0)::text, 2, '0')
      WHERE b.warehouse_id = ?
      ORDER BY b.pick_sequence NULLS LAST, b.code`,
    [corte, corte, warehouseId],
  )) as { rows: FilaNivel[] };
  const porBin = new Map<string, FilaNivel>();
  const porRack = new Map<string, FilaNivel[]>();
  for (const f of rows) {
    porBin.set(f.bin_id, f);
    if (f.rack_id) porRack.set(f.rack_id, [...(porRack.get(f.rack_id) ?? []), f]);
  }
  for (const [k, lista] of porRack) {
    const vivas = lista.filter((x) => x.activa);
    porRack.set(k, vivas.length ? vivas : lista);
  }
  return { niveles: rows, porBin, porRack };
}

/** El tipo de un rack: el de todos sus niveles, o `mixto`. */
export function tipoDelRack(niveles: ReadonlyArray<{ inventory_class: InventoryClass }>): InventoryClass | 'mixto' | null {
  const tipos = new Set(niveles.map((n) => n.inventory_class));
  if (tipos.size === 0) return null;
  return tipos.size === 1 ? [...tipos][0] : 'mixto';
}

interface FolioMin {
  id: string;
  warehouse_id: string;
  corte: string | null;
}

async function leerFolio(t: Knex, countId: string): Promise<FolioMin | null> {
  const conCorte = await existeColumna(t, 'commercial.inventory_counts', 'cut_at');
  const corte = conCorte ? 'COALESCE(c.cut_at, c.started_at)' : 'c.started_at';
  const { rows } = (await t.raw(
    `SELECT c.id, c.warehouse_id,
            to_char(${corte} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS corte
       FROM commercial.inventory_counts c WHERE c.id = ?`,
    [countId],
  )) as { rows: FolioMin[] };
  return rows[0] ?? null;
}

/** El folio no existe (o no es de este tenant): quien llama decide el 404. */
export class FolioNoEncontrado extends Error {
  constructor(readonly countId: string) {
    super(`Folio ${countId} no encontrado.`);
  }
}

/** `GET counts/:id/location-classes` — el tipo de cada rack y nivel del almacén del folio. */
export async function leerTiposDelAlmacen(t: Knex, countId: string): Promise<InventoryLocationClasses> {
  const folio = await leerFolio(t, countId);
  if (!folio) throw new FolioNoEncontrado(countId);
  if (!(await tipoDeUbicacionExiste(t))) {
    return { medido: false, count_id: countId, warehouse_id: folio.warehouse_id, motivo: MOTIVO_SIN_MIGRACION };
  }
  const mapa = await leerMapa(t, folio.warehouse_id, folio.corte);
  const resumen = Object.fromEntries(INVENTORY_CLASSES.map((k) => [k.key, 0])) as Record<InventoryClass, number>;
  for (const n of mapa.niveles) if (n.activa) resumen[n.inventory_class]++;

  const racks: InventoryClassRack[] = [];
  for (const [aisleId, niveles] of mapa.porRack) {
    const vivos = niveles.filter((n) => n.activa);
    if (!vivos.length) continue; // un rack sin niveles vivos no está en la cola
    const lv: InventoryClassLevel[] = vivos.map((n) => ({
      bin_id: n.bin_id,
      code: n.code,
      nivel: n.nivel == null ? null : Number(n.nivel),
      inventory_class: n.inventory_class,
      efecto: efectoDeUbicacion(n.inventory_class).clase,
      cambiado_despues_del_corte: !!n.despues,
    }));
    racks.push({ aisle_id: aisleId, code: vivos[0].rack_code ?? '', inventory_class: tipoDelRack(vivos) ?? 'mixto', niveles: lv });
  }
  return { medido: true, count_id: countId, warehouse_id: folio.warehouse_id, racks, resumen };
}

interface FilaViva {
  item_id: string;
  product_id: string | null;
  slot: string;
  aisle_id: string | null;
  bin_id: string | null;
  cantidad: string | number;
}

/** De qué tipo vino UNA captura viva. Pura: la prueba de unidad la ejerce sin base. */
export function tipoDeLaCaptura(
  c: { aisle_id: string | null; bin_id: string | null },
  porBin: ReadonlyMap<string, { inventory_class: InventoryClass }>,
  porRack: ReadonlyMap<string, ReadonlyArray<{ inventory_class: InventoryClass }>>,
): { inventory_class: InventoryClass | null; origen: InventoryClassOrigin } {
  const nivel = c.bin_id ? porBin.get(c.bin_id) : undefined;
  if (nivel) return { inventory_class: nivel.inventory_class, origen: 'nivel' };
  if (!c.aisle_id) return { inventory_class: null, origen: 'sin_ubicacion' };
  const delRack = tipoDelRack(porRack.get(c.aisle_id) ?? []);
  if (delRack && delRack !== 'mixto') return { inventory_class: delRack, origen: 'rack' };
  // Rack mixto sin nivel, o un rack que ya no está en el mapa: no se sabe.
  return { inventory_class: null, origen: delRack === 'mixto' ? 'rack_mixto_sin_nivel' : 'sin_ubicacion' };
}

const r3 = (n: number): number => +n.toFixed(3);

/**
 * ⭐ `GET counts/:id/counted-by-class` — qué parte de lo contado vino de cada tipo.
 * El cierre (reconcile) lo llama DENTRO de su transacción y pasa cada renglón por
 * `separarLoContado(final_qty, partes del renglón)`.
 */
export async function leerLoContadoPorTipo(t: Knex, countId: string): Promise<CountedByClass> {
  const folio = await leerFolio(t, countId);
  if (!folio) throw new FolioNoEncontrado(countId);
  if (!(await tipoDeUbicacionExiste(t))) return { medido: false, count_id: countId, motivo: MOTIVO_SIN_MIGRACION };

  const mapa = await leerMapa(t, folio.warehouse_id, folio.corte);
  const conNivel = await existeColumna(t, 'commercial.inventory_count_scan_log', 'bin_id');
  const cte = await cteCapturasVivas(t);
  // El nivel no está en las columnas del pliegue: se recupera por la llave de la bitácora
  // (tenant, folio, scan_uuid), sin cambiar el pliegue que comparten la compuerta y el servicio.
  const { rows } = (await t.raw(
    `WITH ${cte}
     SELECT v.item_id, i.product_id, v.slot, v.aisle_id,
            ${conNivel ? 's.bin_id' : 'NULL::uuid'} AS bin_id,
            v.quantity_native AS cantidad
       FROM viva v
       JOIN commercial.inventory_count_items i ON i.id = v.item_id
       ${conNivel ? 'LEFT JOIN commercial.inventory_count_scan_log s ON s.count_id = ? AND s.scan_uuid = v.scan_uuid' : ''}`,
    conNivel ? [countId, countId] : [countId],
  )) as { rows: FilaViva[] };

  const agrupado = new Map<string, CountedByClassPart>();
  for (const f of rows) {
    const { inventory_class, origen } = tipoDeLaCaptura(f, mapa.porBin, mapa.porRack);
    const k = `${f.item_id}|${f.slot}|${inventory_class ?? '-'}|${origen}`;
    const p = agrupado.get(k) ?? {
      item_id: f.item_id,
      product_id: f.product_id,
      slot: f.slot,
      inventory_class,
      efecto: inventory_class ? efectoDeUbicacion(inventory_class).clase : null,
      origen,
      cantidad: 0,
      capturas: 0,
    };
    p.cantidad = r3(p.cantidad + Number(f.cantidad));
    p.capturas++;
    agrupado.set(k, p);
  }
  const partes = [...agrupado.values()].sort((a, b) => a.item_id.localeCompare(b.item_id) || a.slot.localeCompare(b.slot));

  const porSlot = new Map<string, CountedByClassTotals>();
  for (const p of partes) {
    const s = porSlot.get(p.slot) ?? { slot: p.slot, vendible: 0, merma_conocida: 0, ajeno: 0, transito: 0, sin_tipo: 0 };
    if (p.efecto == null) s.sin_tipo = r3(s.sin_tipo + p.cantidad);
    else s[p.efecto] = r3(s[p.efecto] + p.cantidad);
    porSlot.set(p.slot, s);
  }

  const cambiados = mapa.niveles
    .filter((n) => n.despues && n.set_at)
    .map((n) => ({ bin_id: n.bin_id, code: n.code, inventory_class: n.inventory_class, set_at: n.set_at as string }));

  return {
    medido: true,
    count_id: countId,
    partes,
    totales: [...porSlot.values()].sort((a, b) => a.slot.localeCompare(b.slot)),
    cambiados_despues_del_corte: cambiados,
  };
}
