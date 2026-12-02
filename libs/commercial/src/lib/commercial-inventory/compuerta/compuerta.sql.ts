/**
 * `[ICR.Z1.C]` — **Lo que la compuerta lee de la base**, armado como `EntradaCompuerta`.
 *
 * Sólo LEE. Cada pieza sale de donde ya vive (regla 1, nada se copia):
 *
 * | Pieza | Fuente |
 * |---|---|
 * | El folio y su almacén | `commercial.inventory_counts` + `commercial.warehouses` |
 * | El mapa (universo de la condición 1) | `commercial.v_warehouse_racks` (+ `warehouse_bins` para la zona) |
 * | Estado de cada ubicación | `commercial.inventory_count_rack_state` (todas las vueltas) |
 * | Foto del corte | `inventory_count_items.expected_qty` (hoy, el teórico al abrir) |
 * | Lo contado | `COALESCE(final_qty, count_3, count_2, count_1)` del renglón |
 * | Dónde se capturó y quién | `inventory_count_scan_log`, captura VIVA por identidad `[ICR.M3]` |
 * | Dónde vive cada producto | `commercial.v_product_bin_location` |
 * | Vendió desde el último conteo | `kepler_ods.kdil.c7` (última venta) contra el último acta N-A-45 (`kdm1`), la misma regla que [A3] |
 * | Valor (sólo para ordenar) | `abs(expected_qty) × COALESCE(unit_cost, v_erp_unit_cost.costo_unitario)`, el resolvedor `[KE.3]` del servicio |
 *
 * ── El grano de «ubicación», declarado ───────────────────────────────────────────────────────
 * Hoy lo que se CIERRA es el **rack** (`inventory_count_rack_state.aisle_id` = `v_warehouse_racks.id`)
 * y la captura guarda el rack, no el nivel. Así que la condición 1 y la lista `[ICR.Z1.12]` van por
 * rack. Cuando la identidad de la captura baje al nivel (`ICR.Z1.3`), este archivo cambia de grano y
 * el primitivo no.
 *
 * ── «Cerrada» con varias vueltas ─────────────────────────────────────────────────────────────
 * Una ubicación está cerrada si TODAS sus filas de la cola (todas las vueltas que existen) están
 * `done`. Una segunda vuelta libre o tomada es trabajo abierto en esa ubicación. Sin ninguna fila =
 * «nunca entregada» (no entró a la cola: el caso `[ICR.M24]`, 8 de 56 en Yurécuaro).
 *
 * ── «Quién lo contó» ─────────────────────────────────────────────────────────────────────────
 * Los autores de sus capturas vivas, `counted_by_N` del renglón, y quienes tuvieron (`held_by`) o
 * cerraron (`finished_by`) las ubicaciones donde vive. Un producto que nadie capturó también tiene
 * «quien lo contó»: la persona que recorrió su rack y no lo vio. Que esa misma persona sea su
 * recuento sería confirmar su propio salto.
 *
 * ── Lo que el modelo de hoy NO tiene, y sale como NO MEDIDO (no se inventa) ──────────────────
 * Ver `PIEZAS_QUE_FALTAN`: cierre vacío a propósito, recuento dirigido, revisión de sobrante,
 * declaración de fuera de recorrido, muestra por zona y mapa congelado.
 *
 * ⛔ Quien llama pasa la conexión **con el tenant ya puesto** (`tk.run`): las tablas tienen RLS
 * forzado y las vistas son `security_invoker`. Todo se lee dentro de UN savepoint/transacción, y una
 * falla devuelve `lectura: { ok: false }` — la compuerta la convierte en «no se pudo leer», nunca en
 * un verde.
 */
import type { Knex } from 'knex';
import type {
  EntradaCompuerta,
  EstadoDeUbicacion,
  FolioDeLaCompuerta,
  MapaDeLaCompuerta,
  ProductoDeLaFoto,
  UbicacionDelMapa,
  UbicacionDelProducto,
} from './compuerta';

/**
 * Las piezas del modelo que la compuerta necesita y HOY no existen. Cada texto es el `motivo` que
 * se publica como NO MEDIDO, y la propuesta es para que el PM decida (no se crea nada aquí).
 */
export const PIEZAS_QUE_FALTAN = {
  vacia_a_proposito: {
    motivo: 'la Suite todavía no registra el cierre de una ubicación vacía a propósito',
    propuesta:
      'inventory_count_rack_state: closed_empty boolean NULL (NULL = no se dijo) + closed_empty_by uuid; lo escribe «Cerrar vacía» (ICR.Z1, G4).',
  },
  recuentos: {
    motivo: 'la Suite todavía no registra el recuento dirigido de «pasan a cero»',
    propuesta:
      'tabla commercial.inventory_count_recounts (tenant_id, count_id, product_id, bin_id NULL = toda la tienda, assigned_to, assigned_by, result encontrado|no_esta NULL, recounted_by, recounted_at, list pasan_a_cero|falto_en_una_ubicacion + audit); CHECK recounted_by NO está entre los capturistas (lo valida el servicio, la compuerta lo revalida).',
  },
  revisiones_de_sobrante: {
    motivo: 'la Suite todavía no registra la revisión de un sobrante',
    propuesta:
      'la misma tabla de recuentos con list = sobrante (un sobrante revisado = alguien distinto fue y lo confirmó), en vez de una tabla aparte.',
  },
  fuera_de_recorrido: {
    motivo: 'la Suite todavía no registra la declaración de lo que está fuera del recorrido',
    propuesta:
      'tabla commercial.inventory_count_out_of_route (tenant_id, count_id, kind transito|camionetas|terceros, note NOT NULL, evidence text[], declared_by, declared_at + audit), UNIQUE (count_id, kind). Tránsito y camionetas se pre-llenan del corte (analytics.v_inventory_cut_documents, que necesita la hora de corte del evento: ICR.Z0) y del conteo de camión.',
  },
  muestra_por_zona: {
    motivo: 'la Suite todavía no registra la muestra en dos sentidos por zona',
    propuesta:
      'tabla commercial.inventory_count_samples (tenant_id, count_id, zona, direction anaquel_a_captura|captura_a_anaquel, bin_id, product_id, chosen_by azar|dirigida, result ok|falla NULL, checked_by, checked_at + audit); la zona se aprueba cuando su muestra está completa sin fallas.',
  },
  mapa_congelado: {
    motivo: 'no hay mapa aprobado: el universo es el mapa vigente al leer',
    propuesta: 'la fecha de aprobación del mapa vive en el evento (F2, cuenta física del capitán, ICR.Z0).',
  },
} as const;

interface FilaFolio {
  id: string;
  folio: string;
  tipo: string;
  status: string;
  warehouse_id: string;
  created_at: Date | string;
  kepler_code: string | null;
}

interface FilaRack {
  id: string;
  code: string;
  walk_sequence: number | null;
  zona: string | null;
  pasillo: string | null;
  rack: number | null;
}

interface FilaEstado {
  aisle_id: string | null;
  pass: number;
  status: string;
  holder_nombre: string | null;
  taken_at: Date | string | null;
  held_by: string[] | null;
  finished_by: string | null;
}

interface FilaCaptura {
  item_id: string;
  aisle_id: string | null;
  con_cantidad: boolean;
  por: string[] | null;
}

interface FilaProducto {
  item_id: string;
  product_id: string;
  sku: string | null;
  nombre: string | null;
  foto: number | null;
  contado: number | null;
  contadores: string[] | null;
  valor: number | null;
}

interface FilaVenta {
  product_id: string;
  vendio: boolean | null;
}

interface FilaAsignacion {
  product_id: string;
  zona: string | null;
  pasillo: string | null;
  rack: number | null;
}

const llaveRack = (zona: string | null, pasillo: string | null, rack: number | null): string => `${zona ?? ''}|${pasillo ?? ''}|${rack ?? ''}`;
const iso = (v: Date | string | null): string | null => (v == null ? null : v instanceof Date ? v.toISOString() : String(v));
const num = (v: unknown): number | null => (v == null ? null : Number(v));

/** Estado de una ubicación a partir de TODAS sus filas de la cola (todas las vueltas). */
export function estadoDeFilas(filas: readonly Pick<FilaEstado, 'status'>[]): EstadoDeUbicacion {
  if (filas.length === 0) return 'nunca_entregada';
  if (filas.some((f) => f.status === 'taken')) return 'tomada';
  if (filas.some((f) => f.status !== 'done')) return 'libre';
  return 'cerrada';
}

async function existe(t: Knex, rel: string): Promise<boolean> {
  const { rows } = (await t.raw(`SELECT to_regclass(?) IS NOT NULL AS ok`, [rel])) as { rows: { ok: boolean }[] };
  return !!rows[0]?.ok;
}

/** La entrada que se devuelve cuando la lectura falla: todo NO MEDIDO, nada en cero. */
function entradaFallida(error: string, leidaEn: string | null, folio: FolioDeLaCompuerta | null): EntradaCompuerta {
  const motivo = `no se pudo leer: ${error}`;
  return {
    lectura: { ok: false, error, leida_en: leidaEn },
    folio,
    mapa: { medido: false, motivo },
    productos: { medido: false, motivo },
    recuentos: { medido: false, motivo },
    revisiones_de_sobrante: { medido: false, motivo },
    fuera_de_recorrido: { medido: false, motivo },
    muestra_por_zona: { medido: false, motivo },
  };
}

/**
 * Lee todo lo que la compuerta necesita de un folio. Nunca lanza: una falla sale como
 * `lectura.ok = false`. `reloj` existe para las pruebas (la hora de la lectura).
 */
export async function leerEntradaCompuerta(
  db: Knex,
  countId: string,
  reloj: () => Date = () => new Date(),
): Promise<EntradaCompuerta> {
  try {
    return await db.transaction(async (t) => leer(t, countId, reloj));
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return entradaFallida(msg, null, null);
  }
}

async function leer(t: Knex.Transaction, countId: string, reloj: () => Date): Promise<EntradaCompuerta> {
  // ── El folio ─────────────────────────────────────────────────────────────────────────────
  const { rows: folios } = (await t.raw(
    `SELECT c.id, c.folio, c.type AS tipo, c.status, c.warehouse_id, c.created_at, w.kepler_code
       FROM commercial.inventory_counts c
       LEFT JOIN commercial.warehouses w ON w.id = c.warehouse_id AND w.tenant_id = c.tenant_id
      WHERE c.id = ?`,
    [countId],
  )) as { rows: FilaFolio[] };
  const fo = folios[0];
  if (!fo) return entradaFallida('el folio no existe (o no es de este tenant)', iso(reloj()), null);
  const folio: FolioDeLaCompuerta = { id: fo.id, folio: fo.folio, tipo: fo.tipo, status: fo.status, warehouse_id: fo.warehouse_id };

  // ── El mapa: los racks de la sucursal, con su zona ───────────────────────────────────────
  // ⚠️ Rendimiento NO MEDIDO contra prod: la vista hace DISTINCT ON + ventanas sobre la tabla
  // entera (la cola midió 463 ms con ella). Se usa igual para no hacer una tercera copia de la
  // definición de «rack» (ADR-056); el criterio < 500 ms queda para el item de C2.
  const { rows: racks } = (await t.raw(
    `SELECT r.id, r.code, r.walk_sequence::int AS walk_sequence, b.zona, b.pasillo, b.rack::int AS rack
       FROM commercial.v_warehouse_racks r
       JOIN commercial.warehouse_bins b ON b.id = r.id AND b.tenant_id = r.tenant_id
      WHERE r.warehouse_id = ? AND r.active`,
    [fo.warehouse_id],
  )) as { rows: FilaRack[] };
  const { rows: fuera } = (await t.raw(
    `SELECT count(*)::int AS n FROM commercial.warehouse_bins WHERE warehouse_id = ? AND active AND rack IS NULL`,
    [fo.warehouse_id],
  )) as { rows: { n: number }[] };

  // ── La cola: todas las filas de todas las vueltas ────────────────────────────────────────
  const { rows: estados } = (await t.raw(
    `SELECT s.aisle_id, s.pass::int AS pass, s.status,
            COALESCE(u.nombre, u.username) AS holder_nombre, s.taken_at,
            s.held_by::text[] AS held_by, s.finished_by::text AS finished_by
       FROM commercial.inventory_count_rack_state s
       LEFT JOIN identity.users u ON u.id = s.holder_id
      WHERE s.count_id = ?`,
    [countId],
  )) as { rows: FilaEstado[] };

  // ── Las capturas VIVAS por (renglón, rack): la identidad de [ICR.M3], gana la más reciente ─
  const { rows: capturas } = (await t.raw(
    `WITH viva AS (
       SELECT DISTINCT ON (l.item_id, l.slot, l.aisle_id, l.applied_by)
              l.item_id, l.aisle_id, l.applied_by, l.quantity_native
         FROM commercial.inventory_count_scan_log l
        WHERE l.count_id = ? AND l.item_id IS NOT NULL AND l.quantity_native IS NOT NULL
        ORDER BY l.item_id, l.slot, l.aisle_id, l.applied_by, l.applied_at DESC, l.scan_uuid DESC
     )
     SELECT item_id::text AS item_id, aisle_id::text AS aisle_id,
            bool_or(quantity_native > 0) AS con_cantidad,
            array_remove(array_agg(DISTINCT applied_by::text), NULL) AS por
       FROM viva
      GROUP BY item_id, aisle_id`,
    [countId],
  )) as { rows: FilaCaptura[] };

  // ── Los renglones: foto, contado y valor (sólo para ordenar) ─────────────────────────────
  const conCosto = await existe(t, 'analytics.v_erp_unit_cost');
  const { rows: productos } = (await t.raw(
    `SELECT it.id::text AS item_id,
            COALESCE(it.product_id::text, 'item:' || it.id::text) AS product_id,
            COALESCE(p.sku, it.product_sku) AS sku, p.nombre,
            it.expected_qty::float8 AS foto,
            COALESCE(it.final_qty, it.count_3, it.count_2, it.count_1)::float8 AS contado,
            array_remove(ARRAY[it.counted_by_1::text, it.counted_by_2::text, it.counted_by_3::text], NULL) AS contadores,
            ${conCosto ? `(abs(it.expected_qty) * COALESCE(it.unit_cost, uc.costo_unitario))::float8` : `abs(it.expected_qty * it.unit_cost)::float8`} AS valor
       FROM commercial.inventory_count_items it
       LEFT JOIN catalog.products p ON p.id = it.product_id
       ${
         conCosto
           ? `LEFT JOIN analytics.v_erp_unit_cost uc
                ON uc.tenant_id = it.tenant_id AND uc.product_id = it.product_id AND uc.warehouse_id = ?`
           : ''
       }
      WHERE it.count_id = ?`,
    conCosto ? [fo.warehouse_id, countId] : [countId],
  )) as { rows: FilaProducto[] };

  // ── Vendió desde el último conteo: la regla de [A3] (kdil.c7 contra el último acta N-A-45) ─
  const ventas = new Map<string, boolean | null>();
  if (fo.kepler_code && (await existe(t, 'kepler_ods.kdil')) && (await existe(t, 'kepler_ods.kdm1'))) {
    const { rows } = (await t.raw(
      `WITH ult AS (
         SELECT max(m.c9::date) AS fecha
           FROM kepler_ods.kdm1 m
          WHERE m.sucursal = ? AND m.c1 = m.sucursal
            AND m.c2 = 'N' AND m.c3 = 'A' AND m.c4 = 45 AND m.c43 = 'N'
            AND m.c9::date <= (?::timestamptz AT TIME ZONE 'America/Mexico_City')::date
       )
       SELECT it.product_id::text AS product_id,
              CASE WHEN ult.fecha IS NULL OR count(l.c3) = 0 THEN NULL
                   ELSE COALESCE(bool_or(l.c7::date >= ult.fecha), false) END AS vendio
         FROM commercial.inventory_count_items it
         JOIN catalog.products p ON p.id = it.product_id
         CROSS JOIN ult
         LEFT JOIN kepler_ods.kdil l
           ON l.sucursal = ? AND l.c1 = l.sucursal AND btrim(l.c3) = p.sku
        WHERE it.count_id = ?
        GROUP BY it.product_id, ult.fecha`,
      [fo.kepler_code, iso(fo.created_at), fo.kepler_code, countId],
    )) as { rows: FilaVenta[] };
    for (const r of rows) ventas.set(r.product_id, r.vendio);
  }

  // ── Dónde vive cada producto del folio ───────────────────────────────────────────────────
  const { rows: asignaciones } = (await t.raw(
    `SELECT DISTINCT v.product_id::text AS product_id, v.zona, v.pasillo, v.rack::int AS rack
       FROM commercial.v_product_bin_location v
       JOIN commercial.inventory_count_items it ON it.product_id = v.product_id AND it.count_id = ?
      WHERE v.warehouse_id = ? AND v.rack IS NOT NULL`,
    [countId, fo.warehouse_id],
  )) as { rows: FilaAsignacion[] };

  const leidaEn = reloj().toISOString();

  // ── Ensamblado ───────────────────────────────────────────────────────────────────────────
  const estadosPorRack = new Map<string | null, FilaEstado[]>();
  for (const e of estados) {
    const k = e.aisle_id ?? null;
    const l = estadosPorRack.get(k) ?? [];
    l.push(e);
    estadosPorRack.set(k, l);
  }
  const rackPorLlave = new Map<string, FilaRack>();
  for (const r of racks) rackPorLlave.set(llaveRack(r.zona, r.pasillo, r.rack), r);

  const capturadosPorRack = new Map<string, Set<string>>();
  const capturaPorItemRack = new Set<string>();
  const autoresPorItem = new Map<string, Set<string>>();
  for (const c of capturas) {
    const autores = autoresPorItem.get(c.item_id) ?? new Set<string>();
    for (const a of c.por ?? []) autores.add(a);
    autoresPorItem.set(c.item_id, autores);
    if (!c.con_cantidad || !c.aisle_id) continue;
    capturaPorItemRack.add(`${c.item_id}|${c.aisle_id}`);
    const s = capturadosPorRack.get(c.aisle_id) ?? new Set<string>();
    s.add(c.item_id);
    capturadosPorRack.set(c.aisle_id, s);
  }

  const tomadaDe = (filas: FilaEstado[]): { por: string | null; desde: string | null } => {
    const f = filas.find((x) => x.status === 'taken');
    return { por: f?.holder_nombre ?? null, desde: iso(f?.taken_at ?? null) };
  };

  const ubicaciones: UbicacionDelMapa[] = racks.map((r) => {
    const filas = estadosPorRack.get(r.id) ?? [];
    const estado = estadoDeFilas(filas);
    const tomada = tomadaDe(filas);
    return {
      id: r.id,
      codigo: r.code,
      zona: r.zona,
      orden: num(r.walk_sequence),
      estado,
      tomada_por: estado === 'tomada' ? tomada.por : null,
      tomada_desde: estado === 'tomada' ? tomada.desde : null,
      productos_capturados: capturadosPorRack.get(r.id)?.size ?? 0,
      // ⛔ NO MEDIDO: la pieza no existe (PIEZAS_QUE_FALTAN.vacia_a_proposito).
      vacia_a_proposito: null,
    };
  });
  const filasSinRack = estadosPorRack.get(null) ?? [];
  const mapa: MapaDeLaCompuerta = {
    ubicaciones,
    sin_rack: filasSinRack.length
      ? { estado: estadoDeFilas(filasSinRack), tomada_por: tomadaDe(filasSinRack).por }
      : null,
    congelado_en: null,
    fuera_del_universo: Number(fuera[0]?.n ?? 0),
  };

  // Quienes tuvieron o cerraron cada rack (todas las vueltas).
  const quienesPorRack = new Map<string, Set<string>>();
  for (const e of estados) {
    if (!e.aisle_id) continue;
    const s = quienesPorRack.get(e.aisle_id) ?? new Set<string>();
    for (const h of e.held_by ?? []) s.add(h);
    if (e.finished_by) s.add(e.finished_by);
    quienesPorRack.set(e.aisle_id, s);
  }

  const racksPorProducto = new Map<string, FilaRack[]>();
  for (const a of asignaciones) {
    const r = rackPorLlave.get(llaveRack(a.zona, a.pasillo, a.rack));
    if (!r) continue;
    const l = racksPorProducto.get(a.product_id) ?? [];
    if (!l.some((x) => x.id === r.id)) l.push(r);
    racksPorProducto.set(a.product_id, l);
  }

  const lista: ProductoDeLaFoto[] = productos.map((p) => {
    const susRacks = racksPorProducto.get(p.product_id) ?? [];
    const contaron = new Set<string>([...(p.contadores ?? []), ...(autoresPorItem.get(p.item_id) ?? [])]);
    for (const r of susRacks) for (const q of quienesPorRack.get(r.id) ?? []) contaron.add(q);
    const ubic: UbicacionDelProducto[] = susRacks.map((r) => ({
      ubicacion_id: r.id,
      codigo: r.code,
      capturado_aqui: capturaPorItemRack.has(`${p.item_id}|${r.id}`),
    }));
    return {
      product_id: p.product_id,
      item_id: p.item_id,
      sku: p.sku,
      nombre: p.nombre,
      foto: num(p.foto),
      contado: num(p.contado),
      contaron: [...contaron],
      vendio_desde_ultimo_conteo: ventas.has(p.product_id) ? (ventas.get(p.product_id) ?? null) : null,
      valor: num(p.valor),
      ubicaciones: ubic,
    };
  });

  return {
    lectura: { ok: true, leida_en: leidaEn },
    folio,
    mapa: { medido: true, datos: mapa },
    productos: { medido: true, datos: lista },
    recuentos: { medido: false, motivo: PIEZAS_QUE_FALTAN.recuentos.motivo },
    revisiones_de_sobrante: { medido: false, motivo: PIEZAS_QUE_FALTAN.revisiones_de_sobrante.motivo },
    fuera_de_recorrido: { medido: false, motivo: PIEZAS_QUE_FALTAN.fuera_de_recorrido.motivo },
    muestra_por_zona: { medido: false, motivo: PIEZAS_QUE_FALTAN.muestra_por_zona.motivo },
  };
}
