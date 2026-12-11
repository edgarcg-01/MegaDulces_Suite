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
 * | Lo contado | `COALESCE(final_qty, count_3, count_2, count_1)` del renglón, **salvo** que esté sin equivalencia (abajo) |
 * | Comparable | `SIN_EQUIVALENCIA` + `sinEquivalenciaPendiente` del servicio: la MISMA definición que el bloqueo del cierre |
 * | Dónde se capturó y quién | `inventory_count_scan_log`, captura VIVA por identidad `[ICR.M3]` |
 * | Dónde vive cada producto | `commercial.v_product_bin_location` |
 * | Vendió desde el último conteo | `kepler_ods.kdil.c7` (última venta) contra el último acta N-A-45 (`kdm1`), la misma regla que [A3] |
 * | Valor (sólo para ordenar) | `abs(expected_qty) × COALESCE(unit_cost, v_inventory_unit_cost.costo_unitario)`, sólo el costo `usable` (`[ICR.Z0.5]`) |
 *
 * ── El grano de «ubicación», declarado ───────────────────────────────────────────────────────
 * Hoy lo que se CIERRA es el **rack** (`inventory_count_rack_state.aisle_id` = `v_warehouse_racks.id`)
 * y la captura guarda el rack, no el nivel. Así que la condición 1 y la lista `[ICR.Z1.12]` van por
 * rack. Cuando la identidad de la captura baje al nivel (`ICR.Z1.3`), este archivo cambia de grano y
 * el primitivo no.
 *
 * ── «Cerrada» es POR VUELTA (integración, 2-dic) ──────────────────────────────────────────────
 * El acta de la vuelta N evalúa las ubicaciones de la vuelta N: una ubicación está cerrada si sus
 * filas de la cola de ESA vuelta están `done`, y «con capturas» cuenta las capturas de esa vuelta
 * (`slot = count_N`). Antes miraba todas las vueltas, y como la fila de la vuelta 2 nace al cerrar la
 * 1, el acta de la vuelta 1 no se podía firmar entre vueltas (lo encontró la simulación). Sin ninguna
 * fila de la vuelta = «nunca entregada» (no entró a la cola: el caso `[ICR.M24]`, 8 de 56 en Yurécuaro).
 * «Quién la tuvo» (para no recontar lo propio) sigue mirando TODAS las vueltas.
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
import { SIN_EQUIVALENCIA, sinEquivalenciaPendiente } from '../inventory-count.service';
// `[ICR.Z1.3]` Una definición de «nivel del rack», de «viva» y de «lo cuenta otro»: las de H.
import { joinCostoConfiable, vistaDeCostoLista } from '../costo-del-inventario';
import { MISMO_RACK, NIVEL_ACTIVO, capturasVivasConNivel, leerLoCuentaOtro, type CapturaConNivel } from '../niveles-del-rack';
// `[ICR.Z1.17]` Lo anotado sin nombre en todo el folio: bloquea la firma.
import { contarSinNombre } from '../sin-nombre/sin-nombre.sql';
import { zonaDelSupervisor } from '../supervisor/zona-del-supervisor';
import { SQL_LISTAS_SEGUIMIENTO } from '../seguimiento/seguimiento';

/**
 * Las piezas del modelo que la compuerta necesita. Cada texto es el `motivo` que se publica como
 * NO MEDIDO **mientras la pieza no exista en la base**.
 *
 * `[ICR.Z1.6]` (2026-12-02) Cuatro ya existen —recuentos, revisiones de sobrante, fuera de
 * recorrido y muestra por zona, migración `20261202000427`— y «vacía a propósito» la escribe la
 * cola (`inventory_count_rack_state.closed_empty`, `[ICR.Z1.2]`). Se leen sólo si la tabla o la
 * columna existe (`to_regclass` / `pg_attribute`): un despliegue sin la migración sigue diciendo
 * NO MEDIDO con estos motivos, nunca cero ni verde. Sólo `mapa_congelado` sigue sin pieza.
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
  /** La vuelta que evalúa la compuerta (y la que firma el acta): la actual del folio. */
  vuelta: number | null;
  /** `[ICR.Z.PRUEBA]` Folio de prueba por anaqueles: la condición 1 mide sólo sus anaqueles. */
  es_prueba: boolean;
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
  /** `[ICR.Z1.2]` Se cerró vacía a propósito. `null` = no se dijo (o la columna no existe). */
  closed_empty: boolean | null;
  holder_nombre: string | null;
  taken_at: Date | string | null;
  held_by: string[] | null;
  finished_by: string | null;
}

interface FilaCaptura {
  item_id: string;
  aisle_id: string | null;
  con_cantidad: boolean;
  /** Con cantidad en la vuelta que se evalúa (`slot = count_N`). */
  con_cantidad_vuelta: boolean;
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
  /** Contado en una unidad sin equivalencia y sin cantidad final fijada por una persona. */
  no_comparable: boolean;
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

/**
 * ⛔⛔ `[ICR.T0]` **Un renglón contado sin equivalencia NO entra con su cantidad cruda.**
 *
 * Su `count_N` guarda lo tecleado (10 CJA quedan como 10) y la foto está en piezas: compararlos
 * diría que «faltan» o «sobran» piezas que nadie midió, y un `10 < 120` lo mandaría a la lista de
 * «faltó en una ubicación» con un número inventado. Mientras haya UNO así (y nadie haya fijado su
 * cantidad final a mano, con motivo), los productos de la foto salen **NO MEDIDOS** con el motivo
 * dicho: las condiciones 2 y 3 quedan `no_medida` y la compuerta nunca da verde.
 *
 * Es el mismo criterio que la compuerta ya aplica a un producto sin foto (uno solo apaga la
 * condición), pero con su propio motivo. ⚠️ Lo fino —sacar sólo ESE renglón como no comparable y
 * seguir mostrando la lista del resto— necesita un campo nuevo en `ProductoDeLaFoto` (`compuerta.ts`).
 */
function piezaDeProductos(filas: readonly FilaProducto[], lista: ProductoDeLaFoto[]): EntradaCompuerta['productos'] {
  const noComparables = filas.filter((f) => f.no_comparable === true).length;
  if (noComparables === 0) return { medido: true, datos: lista };
  return {
    medido: false,
    motivo:
      `${noComparables === 1 ? '1 producto se contó' : `${noComparables} productos se contaron`} en caja o paquete sin ` +
      'saber cuántas piezas trae: su cantidad no se puede comparar contra la foto del corte. Que se recapture con la ' +
      'equivalencia o se fije a mano su cantidad final con motivo',
  };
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
  return (await leerCompuertaConDetalle(db, countId, reloj)).entrada;
}

/**
 * `[ICR.Z1.6]` Lo mismo que `leerEntradaCompuerta`, más el detalle que la pantalla del supervisor
 * necesita para ACTUAR sobre las listas y que la compuerta no publica: por producto, dónde buscarlo
 * (sus ubicaciones) y quiénes lo contaron (quién NO debe recontarlo). Sale aunque los productos
 * estén NO MEDIDOS (sin equivalencia): sirve para validar quién recuenta, no para juzgar.
 * ⛔ Sin cantidades: `ProductoDeLaFoto` trae foto y contado, y quien publique este detalle los
 * tiene que quitar (la lista del recontador es ciega).
 */
export interface DetalleCompuerta {
  entrada: EntradaCompuerta;
  /** Por `item_id`. Vacío si la lectura falló. */
  productos: Map<string, ProductoDeLaFoto>;
}

export async function leerCompuertaConDetalle(
  db: Knex,
  countId: string,
  reloj: () => Date = () => new Date(),
): Promise<DetalleCompuerta> {
  try {
    return await db.transaction(async (t) => leer(t, countId, reloj));
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { entrada: entradaFallida(msg, null, null), productos: new Map() };
  }
}

async function existeColumna(t: Knex, rel: string, col: string): Promise<boolean> {
  const { rows } = (await t.raw(
    `SELECT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass(?) AND attname = ? AND NOT attisdropped) AS ok`,
    [rel, col],
  )) as { rows: { ok: boolean }[] };
  return !!rows[0]?.ok;
}

/**
 * ⭐⭐ `[ICR.Z1.14]` **Las capturas VIVAS, en SQL, con el MISMO pliegue que `capturasVivas()`** del
 * servicio (agente F): por identidad (renglón, vuelta, rack, persona) y en orden
 * `(applied_at, scan_uuid)`, `add` SUMA a lo que había, `replace` —y `NULL`, lo anterior a Z1.14—
 * deja sólo esa captura, y `undo` no cuenta y saca la captura que deshace si es de la misma persona.
 * Antes esto era «la última fila por identidad» (`DISTINCT ON`): con `add` perdía lo sumado y una
 * captura deshecha seguía viva.
 *
 * Devuelve el texto de UN CTE llamado `viva` (columnas de la bitácora), con un solo `?` = el folio.
 * Sin las columnas de Z1.14 (migración `20261202000639` sin aplicar) todo es `replace`: el pliegue
 * se reduce exactamente a la regla vieja.
 */
export async function cteCapturasVivas(t: Knex): Promise<string> {
  const conPliegue =
    (await existeColumna(t, 'commercial.inventory_count_scan_log', 'capture_kind')) &&
    (await existeColumna(t, 'commercial.inventory_count_scan_log', 'undoes_scan_uuid'));
  const kind = conPliegue ? 'l.capture_kind' : 'NULL::text';
  const deshace = conPliegue ? 'l.undoes_scan_uuid' : 'NULL::uuid';
  return `log_ AS (
      SELECT l.scan_uuid, l.item_id, l.slot, l.aisle_id, l.applied_by, l.applied_at, l.quantity, l.quantity_native, l.unit,
             ${kind} AS capture_kind, ${deshace} AS undoes_scan_uuid
        FROM commercial.inventory_count_scan_log l
       WHERE l.count_id = ? AND l.item_id IS NOT NULL
    ),
    deshechas_ AS (
      SELECT undoes_scan_uuid, applied_by FROM log_ WHERE capture_kind = 'undo' AND undoes_scan_uuid IS NOT NULL
    ),
    base_ AS (
      SELECT b.* FROM log_ b
       WHERE b.capture_kind IS DISTINCT FROM 'undo' AND b.quantity_native IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM deshechas_ d WHERE d.undoes_scan_uuid = b.scan_uuid AND d.applied_by IS NOT DISTINCT FROM b.applied_by)
    ),
    reemplazo_ AS (
      SELECT DISTINCT ON (item_id, slot, aisle_id, applied_by) item_id, slot, aisle_id, applied_by, applied_at AS r_at, scan_uuid AS r_uuid
        FROM base_ WHERE capture_kind IS DISTINCT FROM 'add'
       ORDER BY item_id, slot, aisle_id, applied_by, applied_at DESC, scan_uuid DESC
    ),
    viva AS (
      SELECT b.* FROM base_ b
        LEFT JOIN reemplazo_ r
          ON r.item_id = b.item_id AND r.slot = b.slot AND r.aisle_id IS NOT DISTINCT FROM b.aisle_id
         AND r.applied_by IS NOT DISTINCT FROM b.applied_by
       WHERE r.item_id IS NULL
          OR ((b.applied_at, b.scan_uuid) >= (r.r_at, r.r_uuid) AND (b.scan_uuid = r.r_uuid OR b.capture_kind = 'add'))
    )`;
}

interface FilaRecuento {
  product_id: string;
  ubicacion_id: string | null;
  por: string;
  resultado: 'encontrado' | 'no_esta';
  en: Date | string;
  list: string;
}

interface FilaMuestra {
  zona: string;
  revisadas: number;
  fallas: number;
  de: number;
}

/** `[ICR.Z1.5]` Renglones por muestra y el máximo de diferencias con que una zona todavía se aprueba. */
export const MUESTRA_RENGLONES = 20;
export const MUESTRA_MAX_FALLAS = 2;

/**
 * `[ICR.Z1.5]` Más de 2 que no coinciden = falla (aunque no se hayan revisado todos); todos los
 * renglones de la muestra (`de`: 20, o menos si la zona no da para más) sin eso = aprobada.
 * ⛔ `de` < 1 nunca aprueba: una muestra vacía no es una muestra.
 */
export function resultadoDeMuestra(revisadas: number, fallas: number, de: number = MUESTRA_RENGLONES): 'aprobada' | 'fallo' | 'pendiente' {
  if (fallas > MUESTRA_MAX_FALLAS) return 'fallo';
  if (de >= 1 && revisadas >= Math.min(de, MUESTRA_RENGLONES)) return 'aprobada';
  return 'pendiente';
}

/** Las cuatro piezas de `[ICR.Z1.6]`: cada una medida si su tabla existe, NO MEDIDA si no. */
async function leerPiezas(
  t: Knex.Transaction,
  countId: string,
): Promise<Pick<EntradaCompuerta, 'recuentos' | 'revisiones_de_sobrante' | 'fuera_de_recorrido' | 'muestra_por_zona'>> {
  const [conRecuentos, conFuera, conMuestras] = await Promise.all([
    existe(t, 'commercial.inventory_count_recounts'),
    existe(t, 'commercial.inventory_count_out_of_route'),
    existe(t, 'commercial.inventory_count_samples'),
  ]);

  let recuentos: EntradaCompuerta['recuentos'] = { medido: false, motivo: PIEZAS_QUE_FALTAN.recuentos.motivo };
  let revisiones: EntradaCompuerta['revisiones_de_sobrante'] = { medido: false, motivo: PIEZAS_QUE_FALTAN.revisiones_de_sobrante.motivo };
  if (conRecuentos) {
    // La llave del producto es la MISMA que la de la foto: `item:<id>` cuando el renglón no tiene producto.
    const { rows } = (await t.raw(
      `SELECT COALESCE(i.product_id::text, 'item:' || i.id::text) AS product_id,
              r.bin_id::text AS ubicacion_id, r.recounted_by::text AS por, r.result AS resultado,
              r.recounted_at AS en, r.list
         FROM commercial.inventory_count_recounts r
         JOIN commercial.inventory_count_items i ON i.id = r.item_id
        WHERE r.count_id = ? AND r.list NOT IN (${SQL_LISTAS_SEGUIMIENTO})
        ORDER BY r.recounted_at`,
      [countId],
    )) as { rows: FilaRecuento[] };
    recuentos = {
      medido: true,
      datos: rows
        .filter((r) => r.list !== 'sobrante')
        .map((r) => ({ product_id: r.product_id, ubicacion_id: r.ubicacion_id, por: r.por, resultado: r.resultado, en: iso(r.en) ?? '' })),
    };
    revisiones = {
      medido: true,
      datos: rows.filter((r) => r.list === 'sobrante').map((r) => ({ product_id: r.product_id, por: r.por, en: iso(r.en) ?? '' })),
    };
  }

  let fuera: EntradaCompuerta['fuera_de_recorrido'] = { medido: false, motivo: PIEZAS_QUE_FALTAN.fuera_de_recorrido.motivo };
  if (conFuera) {
    const { rows } = (await t.raw(
      `SELECT o.kind AS tipo, COALESCE(u.nombre, u.username, o.declared_by::text) AS declarado_por,
              o.declared_at AS en, o.note AS nota, o.evidence AS evidencia
         FROM commercial.inventory_count_out_of_route o
         LEFT JOIN identity.users u ON u.id = o.declared_by
        WHERE o.count_id = ?`,
      [countId],
    )) as { rows: { tipo: 'transito' | 'camionetas' | 'terceros'; declarado_por: string; en: Date | string; nota: string; evidencia: string[] | null }[] };
    fuera = { medido: true, datos: rows.map((r) => ({ ...r, en: iso(r.en) ?? '', evidencia: r.evidencia ?? [] })) };
  }

  let muestra: EntradaCompuerta['muestra_por_zona'] = { medido: false, motivo: PIEZAS_QUE_FALTAN.muestra_por_zona.motivo };
  if (conMuestras) {
    // Por zona, sólo su ÚLTIMA ronda: una zona que falló se recuenta entera y se vuelve a muestrear.
    const { rows } = (await t.raw(
      `WITH ult AS (
         SELECT zona, max(sample_round) AS ronda FROM commercial.inventory_count_samples WHERE count_id = ? GROUP BY zona
       )
       SELECT s.zona, count(*)::int AS revisadas, count(*) FILTER (WHERE NOT s.matches)::int AS fallas,
              max(s.sample_size)::int AS de
         FROM commercial.inventory_count_samples s
         JOIN ult ON ult.zona = s.zona AND ult.ronda = s.sample_round
        WHERE s.count_id = ?
        GROUP BY s.zona`,
      [countId, countId],
    )) as { rows: FilaMuestra[] };
    muestra = {
      medido: true,
      datos: rows.map((r) => ({
        zona: r.zona,
        resultado: resultadoDeMuestra(Number(r.revisadas), Number(r.fallas), Number(r.de)),
        revisadas: Number(r.revisadas),
        de: Number(r.de),
      })),
    };
  }

  return { recuentos, revisiones_de_sobrante: revisiones, fuera_de_recorrido: fuera, muestra_por_zona: muestra };
}

async function leer(t: Knex.Transaction, countId: string, reloj: () => Date): Promise<DetalleCompuerta> {
  // ── El folio ─────────────────────────────────────────────────────────────────────────────
  const { rows: folios } = (await t.raw(
    `SELECT c.id, c.folio, c.type AS tipo, c.status, c.warehouse_id, c.created_at, w.kepler_code,
            c.current_pass::int AS vuelta,
            -- [ICR.Z.PRUEBA] por to_jsonb: la compuerta no depende de la migración 20261202105205.
            COALESCE((to_jsonb(c)->>'es_prueba')::boolean, false) AS es_prueba
       FROM commercial.inventory_counts c
       LEFT JOIN commercial.warehouses w ON w.id = c.warehouse_id AND w.tenant_id = c.tenant_id
      WHERE c.id = ?`,
    [countId],
  )) as { rows: FilaFolio[] };
  const fo = folios[0];
  if (!fo) return { entrada: entradaFallida('el folio no existe (o no es de este tenant)', iso(reloj()), null), productos: new Map() };
  const folio: FolioDeLaCompuerta = { id: fo.id, folio: fo.folio, tipo: fo.tipo, status: fo.status, warehouse_id: fo.warehouse_id };
  const vuelta = Number(fo.vuelta) || 1;

  // ── El mapa: los racks de la sucursal, con su zona ───────────────────────────────────────
  // ⚠️ Rendimiento NO MEDIDO contra prod: la vista hace DISTINCT ON + ventanas sobre la tabla
  // entera (la cola midió 463 ms con ella). Se usa igual para no hacer una tercera copia de la
  // definición de «rack» (ADR-056); el criterio < 500 ms queda para el item de C2.
  // ⭐ `[ICR.Z.PRUEBA]` En un folio de prueba el universo de la condición 1 son SUS anaqueles
  // (`test_aisle_ids`, por rack físico): el resto del mapa no es de este folio. Las demás
  // condiciones ya miran sólo lo del folio (sus productos, sus zonas). Sólo se nombra la columna
  // en un folio de prueba.
  const soloPrueba = fo.es_prueba === true;
  const { rows: racks } = (await t.raw(
    `SELECT r.id, r.code, r.walk_sequence::int AS walk_sequence, b.zona, b.pasillo, b.rack::int AS rack
       FROM commercial.v_warehouse_racks r
       JOIN commercial.warehouse_bins b ON b.id = r.id AND b.tenant_id = r.tenant_id
      WHERE r.warehouse_id = ? AND r.active
      ${soloPrueba
        ? `AND EXISTS (SELECT 1 FROM commercial.inventory_counts c
                         JOIN commercial.warehouse_bins tb ON tb.id = ANY(c.test_aisle_ids)
                        WHERE c.id = ?
                          AND tb.zona    IS NOT DISTINCT FROM b.zona
                          AND tb.pasillo IS NOT DISTINCT FROM b.pasillo
                          AND tb.rack    IS NOT DISTINCT FROM b.rack)`
        : ''}`,
    soloPrueba ? [fo.warehouse_id, countId] : [fo.warehouse_id],
  )) as { rows: FilaRack[] };
  // `[ICR.Z.PRUEBA]` Las ubicaciones sin rack del almacén no son del folio de prueba: 0, no se declaran.
  const { rows: fuera } = soloPrueba
    ? { rows: [{ n: 0 }] }
    : ((await t.raw(
      `SELECT count(*)::int AS n FROM commercial.warehouse_bins WHERE warehouse_id = ? AND active AND rack IS NULL`,
      [fo.warehouse_id],
    )) as { rows: { n: number }[] });

  // ── La cola: todas las filas de todas las vueltas ────────────────────────────────────────
  // `[ICR.Z1.2]` `closed_empty` lo escribe «Cerrar vacía»; sin la columna, NULL (NO MEDIDO).
  const conVacia = await existeColumna(t, 'commercial.inventory_count_rack_state', 'closed_empty');
  const { rows: estados } = (await t.raw(
    `SELECT s.aisle_id, s.pass::int AS pass, s.status,
            ${conVacia ? 's.closed_empty' : 'NULL::boolean'} AS closed_empty,
            COALESCE(u.nombre, u.username) AS holder_nombre, s.taken_at,
            s.held_by::text[] AS held_by, s.finished_by::text AS finished_by
       FROM commercial.inventory_count_rack_state s
       LEFT JOIN identity.users u ON u.id = s.holder_id
      WHERE s.count_id = ?`,
    [countId],
  )) as { rows: FilaEstado[] };

  // ── `[ICR.Z1.2]` Contradicción: una vuelta cerrada «vacía» con capturas vivas > 0 en ESA vuelta ─
  // La cola no lo impide con candado (carrera entre «Cerrar vacía» y una captura que llega tarde).
  const contradichas = new Map<string, number[]>();
  const VIVA = await cteCapturasVivas(t);
  if (conVacia) {
    const { rows } = (await t.raw(
      `WITH ${VIVA}
       SELECT s.aisle_id::text AS aisle_id, s.pass::int AS pass
         FROM commercial.inventory_count_rack_state s
        WHERE s.count_id = ? AND s.status = 'done' AND s.closed_empty IS TRUE AND s.aisle_id IS NOT NULL
          AND (SELECT COALESCE(sum(v.quantity_native), 0) FROM viva v
                WHERE v.aisle_id = s.aisle_id AND v.slot = 'count_' || s.pass) > 0`,
      [countId, countId],
    )) as { rows: { aisle_id: string; pass: number }[] };
    for (const r of rows) if (Number(r.pass) === vuelta) contradichas.set(r.aisle_id, [...(contradichas.get(r.aisle_id) ?? []), Number(r.pass)]);
  }

  // ── Las capturas VIVAS por (renglón, rack): el pliegue de [ICR.Z1.14] (add suma, undo saca) ─
  const { rows: capturas } = (await t.raw(
    `WITH ${VIVA}
     SELECT item_id::text AS item_id, aisle_id::text AS aisle_id,
            (sum(quantity_native) > 0) AS con_cantidad,
            COALESCE(sum(quantity_native) FILTER (WHERE slot = ?) > 0, false) AS con_cantidad_vuelta,
            array_remove(array_agg(DISTINCT applied_by::text), NULL) AS por
       FROM viva
      GROUP BY item_id, aisle_id`,
    [countId, `count_${vuelta}`],
  )) as { rows: FilaCaptura[] };

  // ── Los renglones: foto, contado y valor (sólo para ordenar) ─────────────────────────────
  // `[ICR.Z0.5]` (integración) El valor con que se ordena usa el costo CONFIABLE (sólo `usable`).
  const conCosto = await vistaDeCostoLista(t);
  const { rows: productos } = (await t.raw(
    `SELECT i.id::text AS item_id,
            COALESCE(i.product_id::text, 'item:' || i.id::text) AS product_id,
            COALESCE(p.sku, i.product_sku) AS sku, p.nombre,
            i.expected_qty::float8 AS foto,
            COALESCE(i.final_qty, i.count_3, i.count_2, i.count_1)::float8 AS contado,
            array_remove(ARRAY[i.counted_by_1::text, i.counted_by_2::text, i.counted_by_3::text], NULL) AS contadores,
            ${sinEquivalenciaPendiente('eq.sin_equivalencia')} AS no_comparable,
            ${conCosto ? `(abs(i.expected_qty) * COALESCE(i.unit_cost, uc.costo_unitario))::float8` : `abs(i.expected_qty * i.unit_cost)::float8`} AS valor
       FROM commercial.inventory_count_items i
       CROSS JOIN LATERAL (SELECT ${SIN_EQUIVALENCIA} AS sin_equivalencia) eq
       LEFT JOIN catalog.products p ON p.id = i.product_id
       ${
         conCosto
           ? joinCostoConfiable('uc', 'i.tenant_id', 'i.product_id')
           : ''
       }
      WHERE i.count_id = ?`,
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
    if (Number(e.pass) !== vuelta) continue; // la condición 1 es de ESTA vuelta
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
    if (!c.con_cantidad_vuelta) continue;
    const s = capturadosPorRack.get(c.aisle_id) ?? new Set<string>();
    s.add(c.item_id);
    capturadosPorRack.set(c.aisle_id, s);
  }

  // ── ⭐ `[ICR.Z1.3]` Los niveles de cada ubicación en ESTA vuelta, y «lo cuenta otro» sin contar ──
  // Cubierto = captura viva (pliegue) en ese nivel, o un «lo cuenta otro» en ese nivel, o declarado
  // vacío. ⛔ Sólo se exige nivel por nivel donde la vuelta trae información de nivel (alguna captura
  // con nivel, un vacío declarado o un «lo cuenta otro» con nivel): una captura sin nivel (pantalla
  // vieja) no se reinterpreta, la misma regla con que H cierra el rack. Sin la migración, nada cambia.
  const conNiveles = (await existe(t, 'commercial.inventory_count_level_state'))
    && (await existeColumna(t, 'commercial.inventory_count_scan_log', 'bin_id'));
  const nivelesSinCubrir = new Map<string, string[]>();
  const otrosPorRack = new Map<string, NonNullable<UbicacionDelMapa['lo_cuenta_otro']>>();
  if (conNiveles && racks.length) {
    const { rows: niveles } = (await t.raw(
      `SELECT r.id::text AS aisle_id, b.id::text AS bin_id, b.code
         FROM commercial.warehouse_bins r
         JOIN commercial.warehouse_bins b ON ${MISMO_RACK}
        WHERE r.id = ANY(?::uuid[]) AND r.rack IS NOT NULL AND ${NIVEL_ACTIVO}
        ORDER BY b.nivel NULLS LAST, b.code`,
      [racks.map((r) => r.id)],
    )) as { rows: { aisle_id: string; bin_id: string; code: string }[] };
    const filas: CapturaConNivel[] = await t('commercial.inventory_count_scan_log')
      .where({ count_id: countId, slot: `count_${vuelta}` })
      .orderBy('applied_at', 'asc')
      .orderBy('scan_uuid', 'asc')
      .select('scan_uuid', 'item_id', 'slot', 'aisle_id', 'applied_by', 'applied_at', 'quantity_native', 'capture_kind', 'undoes_scan_uuid', 'bin_id');
    const cubiertos = new Set<string>();
    const conInfo = new Set<string>();
    for (const c of capturasVivasConNivel(filas))
      if (c.aisle_id && c.bin_id) { cubiertos.add(`${c.aisle_id}|${c.bin_id}`); conInfo.add(c.aisle_id); }
    const otrosNivel: { aisle_id: string; bin_id: string }[] = await t('commercial.inventory_count_needs_other_counter')
      .where({ count_id: countId, pass: vuelta }).whereNotNull('bin_id').select('aisle_id', 'bin_id');
    const vacios: { aisle_id: string; bin_id: string }[] = await t('commercial.inventory_count_level_state')
      .where({ count_id: countId, pass: vuelta, empty: true }).select('aisle_id', 'bin_id');
    for (const x of [...otrosNivel, ...vacios]) { cubiertos.add(`${x.aisle_id}|${x.bin_id}`); conInfo.add(x.aisle_id); }
    for (const n of niveles) {
      if (!conInfo.has(n.aisle_id)) continue;
      const l = nivelesSinCubrir.get(n.aisle_id) ?? [];
      if (!cubiertos.has(`${n.aisle_id}|${n.bin_id}`)) l.push(n.code);
      nivelesSinCubrir.set(n.aisle_id, l);
    }
    for (const o of await leerLoCuentaOtro(t, countId)) {
      if (o.pass !== vuelta || o.contado_por_otro) continue;
      const l = otrosPorRack.get(o.aisle_id) ?? [];
      l.push({ item_id: o.item_id, product_id: o.product_id, producto: o.nombre ?? o.sku ?? 'Producto sin ficha', nivel: o.bin_code, dejado_por: o.reported_by_name });
      otrosPorRack.set(o.aisle_id, l);
    }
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
      // `[ICR.Z1.27]` La zona del supervisor es zona + pasillo (TA, TB, BA…).
      zona: zonaDelSupervisor(r.zona, r.pasillo),
      orden: num(r.walk_sequence),
      estado,
      tomada_por: estado === 'tomada' ? tomada.por : null,
      tomada_desde: estado === 'tomada' ? tomada.desde : null,
      productos_capturados: capturadosPorRack.get(r.id)?.size ?? 0,
      ...(nivelesSinCubrir.has(r.id) ? { niveles_sin_cubrir: nivelesSinCubrir.get(r.id) } : {}),
      ...(otrosPorRack.has(r.id) ? { lo_cuenta_otro: otrosPorRack.get(r.id) } : {}),
      // `[ICR.Z1.2]` Sólo un `true` explícito en una vuelta CERRADA dice «vacía a propósito». Un
      // `false` o NULL no se lee como «se declaró que no está vacía»: puede ser el valor por
      // defecto de la columna, y esa frase («hay que contarla») sería una afirmación inventada.
      vacia_a_proposito: filas.some((f) => f.status === 'done' && f.closed_empty === true) ? true : null,
      contradiccion: contradichas.has(r.id)
        ? `Se cerró vacía en la vuelta ${(contradichas.get(r.id) ?? []).join(' y ')}, pero tiene capturas en esa vuelta: revisa con quien la cerró y reábrela o corrige las capturas.`
        : null,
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
    ...(soloPrueba ? { solo_prueba: true } : {}),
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

  // ⛔ `[ICR.Z1.7]` (integración; decisión de M ratificada por el PM) Toda ubicación entra a la cobertura,
  // pero lo capturado en un anaquel AJENO o en TRÁNSITO no cubre un producto con teórico: si SÓLO
  // apareció ahí, para la compuerta sigue sin contar (va a la lista de recuento). Sin la pieza de M (o
  // si su lectura falla, en un savepoint): no se cambia nada. Import diferido: M lee el pliegue de aquí.
  const soloFuera = new Set<string>();
  try {
    const { leerLoContadoPorTipo } = await import('../tipo-de-ubicacion.lectura');
    const leido = await t.transaction((sp) => leerLoContadoPorTipo(sp, countId));
    if (leido.medido) {
      const efectos = new Map<string, Set<string>>();
      for (const p of leido.partes) efectos.set(p.item_id, (efectos.get(p.item_id) ?? new Set<string>()).add(p.efecto ?? 'sin_tipo'));
      for (const [item, ef] of efectos) if ([...ef].every((x) => x === 'ajeno' || x === 'transito')) soloFuera.add(item);
    }
  } catch {
    /* sin la pieza de M: lo contado cuenta como siempre */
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
      contado: soloFuera.has(p.item_id) && (num(p.foto) ?? 0) > 0 ? null : num(p.contado),
      contaron: [...contaron],
      vendio_desde_ultimo_conteo: ventas.has(p.product_id) ? (ventas.get(p.product_id) ?? null) : null,
      valor: num(p.valor),
      ubicaciones: ubic,
    };
  });

  const piezas = await leerPiezas(t, countId);
  return {
    entrada: {
      lectura: { ok: true, leida_en: leidaEn },
      folio,
      mapa: { medido: true, datos: mapa },
      productos: piezaDeProductos(productos, lista),
      ...piezas,
      // `[ICR.Z1.17]` Lo anotado sin nombre en todo el folio (bloquea la firma).
      sin_nombre: await contarSinNombre(t, countId),
    },
    productos: new Map(lista.map((p) => [p.item_id, p])),
  };
}
