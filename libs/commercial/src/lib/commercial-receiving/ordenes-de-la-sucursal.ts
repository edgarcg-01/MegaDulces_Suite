import type { Knex } from 'knex';
import { DIAS_DEL_CONTROL, type AvanceDeLaOrden, type DocumentoDeLaOrden, type EntradaDeLaOrden, type EstadoDeLaOrden, type LeTocaA, type MotivoDeLaOrden } from '@megadulces/contracts';
import { avanceDeLaOrden, nombreCorto } from './avance-de-la-orden';
import { estadoDeLaOrden, LE_TOCA, type HechosDeLaOrden } from './estado-de-la-orden';
import { completarFichas, leerDelVale, leerPedido, type Fichas, type ProductoPedido } from './lo-que-se-espera';
import { conCuales, conQueEntro, lasQueLlegaronAparte, leerLoEscaneado, leerLoQueEntro, marcarRepetidos, type EntradaDeOtraOrden, type LoEscaneado } from './ya-entro-con-otra';

/**
 * `[PQ.112.23]` **Todas las compras de la sucursal y en qué va cada una** (DR45 y DR46). Lo leen el control, el detalle de una
 * orden y la revisión que avisa a Compras, para que las tres digan lo mismo.
 *
 * Se leen todas las del periodo y el estado se decide aquí, una sola vez: la cuenta de cada estado y su lista no pueden
 * discrepar. Medido en prod el 2026-12-30: 1,094 órdenes del CEDIS en 30 ms (con `LATERAL` sobre `ix_ods_kdm1_xa_c39`; la misma
 * pregunta con un `GROUP BY` de los vales tardaba 1.8 s). Los productos sólo se leen de las que están a medias, que son pocas.
 */
export interface FilaOrden extends HechosDeLaOrden {
  folio: string;
  doc_date: string;
  dias: number;
  proveedor_code: string | null;
  proveedor_nombre: string | null;
  recibidos: number;
  /** El último escaneo: su instante, y quién. */
  ultimo: string | null;
  ultimo_dia: string | null;
  ultimo_por: string | null;
  ultimo_nombre: string | null;
  capturo: string | null;
  vales: DocumentoDeLaOrden[] | null;
  entradas: DocumentoDeLaOrden[] | null;
  vale_dia: string | null;
  /** El día de la entrada que se canceló, y el día en que se canceló. */
  entrada_cancelada_dia: string | null;
  entrada_cancelada_at: string | null;
  dias_de_la_entrada: number | null;
  cierre_id: string | null;
  entry_folio: string | null;
  entry_dia: string | null;
  closed_by: string | null;
  closed_at: string | null;
  received: Array<{ sku: string; cantidad: number }> | null;
}

export interface Orden extends FilaOrden {
  estado: EstadoDeLaOrden;
  motivo: MotivoDeLaOrden | null;
  /** Sólo de lo que está a medias. */
  avance: AvanceDeLaOrden | null;
  escaneado: LoEscaneado | null;
  pedido: ReadonlyMap<string, ProductoPedido> | null;
  /** Con qué orden entró cada producto, si parece la misma mercancía. */
  entro: ReadonlyMap<string, EntradaDeOtraOrden> | null;
  /** Las otras órdenes de las que habla el motivo. */
  con: string[];
  desde: string | null;
}

/** De un día sin hora se dice el mediodía de México: ningún huso lo mueve de día. */
const mediodia = (dia: string | null): string | null => (dia ? `${dia}T18:00:00.000Z` : null);

export const porFecha = (d: DocumentoDeLaOrden[] | null): DocumentoDeLaOrden[] | null =>
  d ? [...d].sort((a, b) => a.fecha.localeCompare(b.fecha) || a.folio.localeCompare(b.folio)) : null;

/** Las órdenes de entrada vivas; recién escrita por la Suite, la suya aunque Kepler aún no la regrese. */
export function entradasDe(o: FilaOrden): EntradaDeLaOrden[] {
  // Si el vale ya tenía orden de entrada, la Suite no escribe otra: guarda ese folio con quien la capturó.
  const deLaSuite = o.capturo === 'SUITE';
  const deKepler = (o.entradas ?? []).map((e) => ({ folio: e.folio, fecha: e.fecha, de_la_suite: deLaSuite && e.folio === o.entry_folio }));
  if (deKepler.length || o.hubo_entrada || o.cierre !== 'escrito' || !o.entry_folio) return deKepler;
  return [{ folio: o.entry_folio, fecha: o.entry_dia ?? o.doc_date, de_la_suite: deLaSuite }];
}

export async function leerOrdenes(trx: Knex, tenantId: string, sucursal: string, fichas: Fichas = new Map()): Promise<Orden[]> {
  const { rows } = await trx.raw(
    `SELECT o.folio, to_char(o.doc_date, 'YYYY-MM-DD') AS doc_date, (CURRENT_DATE - o.doc_date)::int AS dias,
            NULLIF(btrim(o.proveedor_code), '') AS proveedor_code, NULLIF(btrim(o.proveedor_nombre), '') AS proveedor_nombre, o.estatus,
            COALESCE(c.entrada_viva, false) AS entrada_viva, COALESCE(c.hubo_entrada, false) AS hubo_entrada, COALESCE(c.con_vale, false) AS con_vale,
            (CURRENT_DATE - c.vale_fecha)::int AS dias_del_vale, (CURRENT_DATE - c.entrada_fecha)::int AS dias_de_la_entrada, c.vales, c.entradas,
            to_char(c.vale_fecha, 'YYYY-MM-DD') AS vale_dia, to_char(c.entrada_cancelada, 'YYYY-MM-DD') AS entrada_cancelada_dia, to_char(c.entrada_cancelada_at, 'YYYY-MM-DD') AS entrada_cancelada_at,
            COALESCE(r.renglones, 0)::int AS renglones, COALESCE(r.recibidos, 0)::int AS recibidos,
            to_char(r.ultimo AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS ultimo, to_char(r.ultimo AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD') AS ultimo_dia,
            r.ultimo_por, u.nombre AS ultimo_nombre, (CURRENT_DATE - (r.ultimo AT TIME ZONE 'America/Mexico_City')::date)::int AS dias_del_escaneo,
            w.id AS cierre_id, w.status AS cierre, w.entry_captured_by AS capturo, w.entry_folio, to_char(w.entry_written_at AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD') AS entry_dia,
            w.closed_by, to_char(w.closed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS closed_at, w.received
       FROM analytics.erp_purchase_orders o
       LEFT JOIN LATERAL (
         SELECT bool_or(btrim(e.c43) <> 'C') AS entrada_viva, bool_or(e.c6 IS NOT NULL) AS hubo_entrada, bool_or(btrim(v.c43) <> 'C') AS con_vale,
                max(v.c9::date) FILTER (WHERE btrim(v.c43) <> 'C') AS vale_fecha, max(e.c9::date) FILTER (WHERE btrim(e.c43) <> 'C') AS entrada_fecha,
                max(e.c9::date) FILTER (WHERE btrim(e.c43) = 'C') AS entrada_cancelada, max(COALESCE(e.c68::date, e.c9::date)) FILTER (WHERE btrim(e.c43) = 'C') AS entrada_cancelada_at,
                jsonb_agg(DISTINCT jsonb_build_object('fecha', to_char(v.c9, 'YYYY-MM-DD'), 'folio', btrim(v.c6))) FILTER (WHERE btrim(v.c43) <> 'C') AS vales,
                jsonb_agg(DISTINCT jsonb_build_object('fecha', to_char(e.c9, 'YYYY-MM-DD'), 'folio', btrim(e.c6))) FILTER (WHERE btrim(e.c43) <> 'C') AS entradas
           FROM kepler_ods.kdm1 v
           LEFT JOIN kepler_ods.kdm1 e ON e.sucursal = v.sucursal AND e.c1 = v.c1 AND e.c2 = 'X' AND e.c3 = 'A' AND e.c4 = 40 AND e.c37 = 37 AND e.c39 = v.c6
          WHERE v.sucursal = o.sucursal AND v.c1 = o.sucursal AND v.c2 = 'X' AND v.c3 = 'A' AND v.c4 = 37 AND v.c37 = 35 AND v.c39 = o.folio) c ON true
       LEFT JOIN commercial.purchase_entry_kepler_writes w ON w.sucursal = o.sucursal AND w.oc_folio = o.folio AND w.status <> 'anulado'
       LEFT JOIN (SELECT oc_folio, count(*) AS renglones, count(DISTINCT sku) FILTER (WHERE NOT fuera_de_oc) AS recibidos, max(created_at) AS ultimo,
                         (array_agg(created_by ORDER BY created_at DESC))[1] AS ultimo_por
                    FROM commercial.receiving_scan_lines WHERE sucursal = ? AND estado = 'vigente' GROUP BY oc_folio) r ON r.oc_folio = o.folio
       LEFT JOIN LATERAL (SELECT x.nombre FROM identity.users x WHERE x.username = r.ultimo_por LIMIT 1) u ON true
      WHERE o.tenant_id = ? AND o.sucursal = ? AND o.doc_date >= CURRENT_DATE - ?::int`,
    [sucursal, tenantId, sucursal, DIAS_DEL_CONTROL],
  );
  const filas = (rows as FilaOrden[]).map((f) => ({ ...f, vales: porFecha(f.vales), entradas: porFecha(f.entradas) }));

  // ── Las que están a medias: cuánto va, y si su mercancía ya había entrado con otra ─────────────────
  const vivas = filas.filter((f) => f.estatus.trim().toUpperCase() !== 'C' || f.entrada_viva);
  const abiertas = vivas.filter((f) => f.renglones > 0 && f.cierre == null);
  const cerradas = vivas.filter((f) => f.cierre != null && f.cierre !== 'escrito' && !f.entrada_viva);
  const sinEntrada = vivas.filter((f) => f.hubo_entrada && !f.entrada_viva && f.cierre == null && !f.renglones);
  const aMedias = [...abiertas, ...cerradas, ...sinEntrada];
  const folios = (fs: readonly FilaOrden[]): string[] => fs.map((f) => f.folio);
  const hermanasDe = (f: FilaOrden): FilaOrden[] => (f.proveedor_code ? filas.filter((x) => x.proveedor_code === f.proveedor_code && x.folio !== f.folio && x.entrada_viva) : []);

  const escaneado = await leerLoEscaneado(trx, sucursal, folios([...abiertas, ...cerradas]));
  // Con vale o entrada propia, sólo si NADA de lo escaneado lo pide esta orden: entonces no hay duda de que es de otra.
  const nadaEsSuyo = (f: FilaOrden): boolean => [...(escaneado.get(f.folio)?.productos.values() ?? [])].every((p) => p.fuera_de_oc);
  const comparadas = [...abiertas.filter((f) => (!f.entrada_viva && !f.con_vale) || nadaEsSuyo(f)), ...cerradas, ...sinEntrada];
  const pedido = await leerPedido(trx, tenantId, sucursal, folios(aMedias), fichas);
  const vale = await leerDelVale(trx, sucursal, folios([...abiertas, ...cerradas].filter((f) => f.con_vale && !f.entrada_viva)));
  const entraron = await leerLoQueEntro(trx, sucursal, [...new Set([...folios(abiertas.filter((f) => f.entrada_viva)), ...comparadas.flatMap((f) => folios(hermanasDe(f)))])]);
  const aparte = await lasQueLlegaronAparte(trx, sucursal, folios(comparadas));
  await completarFichas(trx, sucursal, [...entraron.map((e) => e.sku), ...[...vale.values()].flatMap((v) => [...v.keys()])], fichas);

  const entro = new Map<string, Map<string, EntradaDeOtraOrden>>();
  for (const f of comparadas) {
    if (aparte.has(f.folio)) continue;
    const aqui = escaneado.get(f.folio);
    const pide = [...(pedido.get(f.folio)?.values() ?? [])];
    // Nadie la escaneó y su entrada se canceló: se compara lo que se pidió, si todo se puede medir.
    const productos = aqui ? [...aqui.productos.values()] : pide.every((p) => p.base != null) ? pide.map((p) => ({ sku: p.sku, base: p.base! })) : [];
    const dia = aqui?.dia ?? f.entrada_cancelada_dia;
    if (!productos.length || !dia) continue;
    const suyas = new Set(folios(hermanasDe(f)));
    const con = conQueEntro(productos, dia, entraron.filter((e) => suyas.has(e.oc)), f.cierre != null && f.con_vale);
    if (con) entro.set(f.folio, con);
  }
  await marcarRepetidos(trx, sucursal, entro);
  /** La orden abierta que comparte productos escaneados con una cerrada que ya había entrado, y con cuál. */
  const espera = new Map<string, string>();
  for (const f of cerradas) for (const e of entro.get(f.folio)?.values() ?? []) if (e.repetido_en) espera.set(e.repetido_en, f.folio);

  const deCada = new Set(folios(aMedias));
  return filas.map((f): Orden => {
    const aqui = escaneado.get(f.folio) ?? null;
    let avance: AvanceDeLaOrden | null = null;
    if (aqui) {
      const suya = f.entrada_viva ? entraron.filter((e) => e.oc === f.folio) : null;
      const esperado = suya
        ? sumar(suya)
        : vale.get(f.folio) ?? new Map([...(pedido.get(f.folio) ?? [])].map(([k, p]) => [k, p.base] as const));
      avance = avanceDeLaOrden(esperado, new Map([...aqui.productos].map(([k, p]) => [k, p.base])), fichas);
    }
    const con = entro.get(f.folio) ?? null;
    const { estado, motivo } = estadoDeLaOrden({
      ...f, ya_entro: con != null, espera_a_otra: espera.has(f.folio), todo_escaneado: !!avance && avance.productos > 0 && avance.completos === avance.productos,
    });
    return {
      ...f, estado, motivo, avance, escaneado: aqui, pedido: deCada.has(f.folio) ? pedido.get(f.folio) ?? new Map() : null, entro: con,
      con: motivo === 'espera_a_otra' ? [espera.get(f.folio)!] : con ? conCuales(con).map((c) => c.oc) : [],
      desde: desdeCuando(f, estado),
    };
  });
}

function sumar(es: readonly EntradaDeOtraOrden[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const e of es) m.set(e.sku, (m.get(e.sku) ?? 0) + e.base);
  return m;
}

function desdeCuando(f: FilaOrden, estado: EstadoDeLaOrden): string | null {
  if (estado === 'detenida') return f.closed_at ?? mediodia(f.entrada_cancelada_at) ?? mediodia(f.vale_dia);
  if (estado === 'recibiendo') return f.ultimo ?? mediodia(f.vale_dia);
  return null;
}

/** A quién le toca el siguiente paso de una orden que no ha terminado. */
export function leTocaA(o: Pick<Orden, 'estado' | 'motivo' | 'ultimo_por' | 'ultimo_nombre'>, yo: string | null): LeTocaA | null {
  if (o.estado !== 'detenida' && o.estado !== 'recibiendo') return null;
  const area = o.motivo ? LE_TOCA[o.motivo] : null;
  if (area) return { a: area, nombre: null };
  if (!o.ultimo_por) return { a: 'recepcion', nombre: null };
  return o.ultimo_por === yo ? { a: 'tu', nombre: null } : { a: 'persona', nombre: nombreCorto(o.ultimo_nombre) ?? o.ultimo_por };
}
