/**
 * `[ICR.13+13.O4]` La bitácora del 13+13 armada con lo que el SISTEMA escribió en la base.
 *
 * ⭐ Para qué: las 8 reglas (`invariantes.ts`) leen eventos. Este módulo convierte un folio real —sus
 * anaqueles, sus niveles, sus capturas— en esos eventos, para revisar las reglas sobre lo que quedó
 * escrito y no sobre lo que el simulador cree que pasó. Sirve igual al simulador (O4) que al plan B del
 * día 8 (O8), que no tiene simulador: sólo la base.
 *
 * Dos partes, a propósito:
 *  · `leerFolio()` — sólo lectura, SQL. Lo único que toca la base.
 *  · `armarBitacora()` — puro. Se prueba sin base y no decide nada por su cuenta: copia.
 *
 * ⚠️ Lo que NO se modela, y se DECLARA en `no_modelado` (nunca se dibuja como cero):
 *  · capturas `replace` y capturas deshechas (el modelo sólo suma);
 *  · capturas fuera de un nivel (sin `bin_id`, el montón) y de una vuelta distinta de la 1;
 *  · el orden real entre anaqueles: dentro de una transacción `now()` no avanza, así que la bitácora va
 *    anaquel por anaquel (dueño → cesiones → capturas por nivel → cierre). Las reglas que se revisan
 *    con esto (1, 3, 4 y 7) son de cada anaquel; las que dependen del orden entre personas (5, 6) las
 *    traen las piezas de recuento de O6, que todavía no escriben en la base.
 */
import type { Knex } from 'knex';
import type { Evento, Persona, Sku } from './modelo';

export interface NivelLeido {
  bin_id: string;
  rack: string;
  nivel: string;
  orden: number;
}

export interface LecturaDelFolio {
  count_id: string;
  racks: { aisle_id: string | null; rack: string | null; pass: number; status: string; held_by: string[]; finished_by: string | null; closed_empty: boolean; closed_empty_by: string | null }[];
  niveles: NivelLeido[];
  duenos: { bin_id: string; owner: string; given_by: string | null; closed: boolean }[];
  vacios: { bin_id: string; declared_by: string | null; empty: boolean }[];
  capturas: { scan_uuid: string; slot: string; applied_by: string | null; quantity: number; capture_kind: string | null; undoes: string | null; bin_id: string | null; aisle_id: string | null; sku: string | null }[];
  renglones: { sku: string | null; expected_qty: number | null; count_1: number | null }[];
}

const n = (v: unknown) => (v == null ? null : Number(v));

/** Sólo lectura. La transacción y el tenant los pone quien llama (RLS). */
export async function leerFolio(db: Knex | Knex.Transaction, countId: string): Promise<LecturaDelFolio> {
  const folio = (await db('commercial.inventory_counts').where({ id: countId }).first('warehouse_id')) as { warehouse_id: string } | undefined;
  if (!folio) throw new Error(`folio ${countId} no existe`);
  const racks = (
    await db.raw(
      `SELECT r.aisle_id, v.code AS rack, r.pass, r.status, r.held_by, r.finished_by, r.closed_empty, r.closed_empty_by
         FROM commercial.inventory_count_rack_state r
         LEFT JOIN commercial.v_warehouse_racks v ON v.id = r.aisle_id
        WHERE r.count_id = ?`,
      [countId],
    )
  ).rows as LecturaDelFolio['racks'];
  const niveles = (
    await db.raw(
      `SELECT b.id AS bin_id, v.code AS rack, b.nivel::text AS nivel, COALESCE(b.nivel, 0)::int AS orden
         FROM commercial.v_warehouse_racks v
         JOIN commercial.warehouse_bins rb ON rb.id = v.id
         JOIN commercial.warehouse_bins b
           ON b.warehouse_id = rb.warehouse_id AND b.active = true
          AND b.zona IS NOT DISTINCT FROM rb.zona AND b.pasillo IS NOT DISTINCT FROM rb.pasillo AND b.rack IS NOT DISTINCT FROM rb.rack
        WHERE v.warehouse_id = ?`,
      [folio.warehouse_id],
    )
  ).rows as NivelLeido[];
  const duenos = (
    await db.raw(
      `SELECT bin_id, owner_user_id AS owner, given_by_user_id AS given_by, closed_at IS NOT NULL AS closed
         FROM commercial.inventory_count_level_owner WHERE count_id = ? AND pass = 1`,
      [countId],
    )
  ).rows as LecturaDelFolio['duenos'];
  const vacios = (
    await db.raw(`SELECT bin_id, declared_by, empty FROM commercial.inventory_count_level_state WHERE count_id = ? AND pass = 1`, [countId])
  ).rows as LecturaDelFolio['vacios'];
  const capturas = (
    await db.raw(
      `SELECT l.scan_uuid::text AS scan_uuid, l.slot, l.applied_by, l.quantity_native AS quantity, l.capture_kind, l.undoes_scan_uuid::text AS undoes,
              l.bin_id, l.aisle_id, COALESCE(i.product_sku, p.sku)::text AS sku
         FROM commercial.inventory_count_scan_log l
         JOIN commercial.inventory_count_items i ON i.id = l.item_id
         LEFT JOIN catalog.products p ON p.id = i.product_id
        WHERE l.count_id = ?`,
      [countId],
    )
  ).rows.map((r: Record<string, unknown>) => ({ ...r, quantity: Number(r['quantity']) })) as LecturaDelFolio['capturas'];
  const renglones = (
    await db.raw(
      `SELECT COALESCE(i.product_sku, p.sku)::text AS sku, i.expected_qty, i.count_1
         FROM commercial.inventory_count_items i
         LEFT JOIN catalog.products p ON p.id = i.product_id
        WHERE i.count_id = ?`,
      [countId],
    )
  ).rows.map((r: Record<string, unknown>) => ({ sku: r['sku'] as string | null, expected_qty: n(r['expected_qty']), count_1: n(r['count_1']) }));
  return { count_id: countId, racks, niveles, duenos, vacios, capturas, renglones };
}

/** Lo que el teléfono mandó (sólo el simulador lo sabe; en O8 no hay). `rechazo` = el servidor dijo que no, con su código. */
export interface EnvioDelTelefono {
  envio: string;
  scan_uuid: string;
  por: Persona;
  rack: string;
  nivel: string;
  sku: Sku;
  cantidad: number;
  rechazo: { codigo: string; mensaje: string } | null;
}

export interface OpcionesDeLaBitacora {
  /** user_id → nombre de la persona en la bitácora. Sin nombre: `uid:` + 8 caracteres. */
  persona?: (uid: string) => Persona;
  /** sku de la base → sku de la bitácora (el simulador le quita su prefijo). */
  sku?: (sku: string) => Sku;
  /** Lo que mandaron los teléfonos. Sin esto, cada captura de la base cuenta como enviada por quien la aplicó. */
  envios?: readonly EnvioDelTelefono[];
}

export interface BitacoraDeLaBase {
  bitacora: Evento[];
  /** El número de cada producto según el SISTEMA (`count_1` de su renglón; sin contar = 0). Para la regla 7. */
  finales: Record<Sku, number>;
  /** La foto de Kepler que tomó el sistema al abrir (`expected_qty`). */
  foto: Record<Sku, number>;
  no_modelado: string[];
}

export function armarBitacora(l: LecturaDelFolio, o: OpcionesDeLaBitacora = {}): BitacoraDeLaBase {
  const quien = (uid: string | null | undefined): Persona => (uid ? (o.persona?.(uid) ?? `uid:${uid.slice(0, 8)}`) : '—');
  const skuDe = (s: string | null): Sku => (s == null ? '∅sin-sku' : (o.sku?.(s) ?? s));
  const no_modelado: string[] = [];

  const foto: Record<Sku, number> = {};
  const finales: Record<Sku, number> = {};
  for (const r of l.renglones) {
    const s = skuDe(r.sku);
    if (r.expected_qty != null) foto[s] = (foto[s] ?? 0) + r.expected_qty;
    finales[s] = (finales[s] ?? 0) + (r.count_1 ?? 0);
  }

  const nivelesDe = new Map<string, NivelLeido[]>();
  const nivelDe = new Map<string, NivelLeido>();
  for (const v of l.niveles) {
    nivelesDe.set(v.rack, [...(nivelesDe.get(v.rack) ?? []), v]);
    nivelDe.set(v.bin_id, v);
  }
  for (const vs of nivelesDe.values()) vs.sort((a, b) => a.orden - b.orden || a.nivel.localeCompare(b.nivel));
  const racksOrden = [...nivelesDe.keys()].sort();

  const bitacora: Evento[] = [
    { e: 'abrir', folio: l.count_id, semilla: '', kepler: { ...foto }, anaqueles: racksOrden.map((r) => ({ id: r, niveles: nivelesDe.get(r)!.map((v) => v.nivel) })) },
  ];

  // Las capturas que el modelo sabe sumar: vuelta 1, `add`, en un nivel conocido, sin deshacer.
  const deshechas = new Set(l.capturas.filter((c) => c.undoes).map((c) => c.undoes!));
  const porNivel = new Map<string, LecturaDelFolio['capturas']>();
  for (const c of l.capturas) {
    if (c.undoes) {
      no_modelado.push(`captura que deshace ${c.undoes}`);
      continue;
    }
    if (deshechas.has(c.scan_uuid)) {
      no_modelado.push(`captura deshecha ${c.scan_uuid}`);
      continue;
    }
    if (c.slot !== 'count_1') {
      no_modelado.push(`captura en ${c.slot} (${c.scan_uuid})`);
      continue;
    }
    if ((c.capture_kind ?? 'add') !== 'add') {
      no_modelado.push(`captura ${c.capture_kind} (${c.scan_uuid})`);
      continue;
    }
    if (!c.bin_id || !nivelDe.has(c.bin_id)) {
      no_modelado.push(`captura fuera de un nivel (${c.scan_uuid}, ${skuDe(c.sku)})`);
      continue;
    }
    porNivel.set(c.bin_id, [...(porNivel.get(c.bin_id) ?? []), c]);
  }

  const enviosPorNivel = new Map<string, EnvioDelTelefono[]>();
  for (const e of o.envios ?? []) {
    const k = `${e.rack}|${e.nivel}`;
    enviosPorNivel.set(k, [...(enviosPorNivel.get(k) ?? []), e]);
  }
  const usadas = new Set<string>();
  const racks = l.racks.filter((r) => r.pass === 1);
  for (const r of l.racks) if (r.pass !== 1) no_modelado.push(`vuelta ${r.pass} de ${r.rack ?? 'montón'}`);

  for (const rack of racksOrden) {
    const fila = racks.find((x) => x.rack === rack);
    const dueno = fila?.held_by?.[0] ?? null;
    if (dueno) bitacora.push({ e: 'asignar_anaquel', anaquel: rack, a: quien(dueno), en: 0 });
    const niveles = nivelesDe.get(rack)!;
    const cedidos = new Map<string, LecturaDelFolio['duenos'][number]>();
    for (const d of l.duenos) if (nivelDe.get(d.bin_id)?.rack === rack) cedidos.set(d.bin_id, d);
    for (const v of niveles) {
      const d = cedidos.get(v.bin_id);
      if (d) bitacora.push({ e: 'ceder_nivel', anaquel: rack, nivel: v.nivel, de: quien(d.given_by ?? dueno), a: quien(d.owner), en: 0 });
    }
    for (const v of niveles) {
      const enBase = porNivel.get(v.bin_id) ?? [];
      const porUuid = new Map(enBase.map((c) => [c.scan_uuid, c]));
      let aceptadas = 0;
      if (o.envios) {
        for (const e of enviosPorNivel.get(`${rack}|${v.nivel}`) ?? []) {
          bitacora.push({ e: 'enviar', envio: e.envio, por: e.por, anaquel: rack, nivel: v.nivel, sku: e.sku, cantidad: e.cantidad });
          const c = porUuid.get(e.scan_uuid);
          // Lo aceptado es lo enviado: misma persona, producto y cantidad. Si no, la base guarda OTRA cosa
          // (más abajo entra como una captura que ningún teléfono mandó) y el envío queda sin resolver.
          if (c && quien(c.applied_by) === e.por && skuDe(c.sku) === e.sku && c.quantity === e.cantidad) {
            bitacora.push({ e: 'aceptar', envio: e.envio });
            usadas.add(c.scan_uuid);
            aceptadas++;
          } else if (!c && e.rechazo) {
            bitacora.push({ e: 'rechazar', envio: e.envio, motivo: `${e.rechazo.codigo}: ${e.rechazo.mensaje}` });
          }
        }
      }
      for (const c of enBase) {
        if (usadas.has(c.scan_uuid)) continue;
        const envio = `db:${c.scan_uuid}`;
        // Sin envíos (O8): cada captura de la base cuenta como enviada por quien la aplicó.
        if (!o.envios) bitacora.push({ e: 'enviar', envio, por: quien(c.applied_by), anaquel: rack, nivel: v.nivel, sku: skuDe(c.sku), cantidad: c.quantity });
        bitacora.push({ e: 'aceptar', envio });
        aceptadas++;
      }
      const due = cedidos.get(v.bin_id)?.owner ?? dueno;
      if (aceptadas) bitacora.push({ e: 'terminar_nivel', anaquel: rack, nivel: v.nivel, por: quien(due) });
      const vac = l.vacios.find((x) => x.bin_id === v.bin_id && x.empty);
      if (vac) bitacora.push({ e: 'declarar_vacio', anaquel: rack, nivel: v.nivel, por: quien(vac.declared_by), confirmado: true });
    }
    if (fila?.status === 'done') bitacora.push({ e: 'cerrar_anaquel', anaquel: rack, por: quien(fila.finished_by), por_subir: 0, en: 0 });
  }
  return { bitacora, finales, foto, no_modelado };
}

/**
 * La huella de un folio: lo que quedó escrito, sin ids ni horas (nombres de persona, anaquel, nivel y
 * producto). Dos corridas con la misma semilla tienen que dar la misma huella; con otra semilla, otra.
 */
export function huellaDelFolio(l: LecturaDelFolio, o: Pick<OpcionesDeLaBitacora, 'persona' | 'sku'> = {}): string[] {
  const quien = (uid: string | null | undefined) => (uid ? (o.persona?.(uid) ?? `uid:${uid.slice(0, 8)}`) : '—');
  const skuDe = (s: string | null) => (s == null ? '∅' : (o.sku?.(s) ?? s));
  const nivel = new Map(l.niveles.map((v) => [v.bin_id, `${v.rack}|${v.nivel}`]));
  const lineas: string[] = [];
  for (const r of l.racks) lineas.push(`R|${r.rack ?? 'montón'}|v${r.pass}|${r.status}|${(r.held_by ?? []).map(quien).join('+')}|${quien(r.finished_by)}|${r.closed_empty ? 'vacío' : ''}`);
  for (const d of l.duenos) lineas.push(`O|${nivel.get(d.bin_id) ?? d.bin_id}|${quien(d.owner)}|${quien(d.given_by)}|${d.closed ? 'cerrado' : 'abierto'}`);
  for (const v of l.vacios) lineas.push(`V|${nivel.get(v.bin_id) ?? v.bin_id}|${quien(v.declared_by)}|${v.empty}`);
  for (const c of l.capturas) lineas.push(`C|${c.bin_id ? (nivel.get(c.bin_id) ?? c.bin_id) : 'sin nivel'}|${skuDe(c.sku)}|${quien(c.applied_by)}|${c.quantity}|${c.slot}|${c.capture_kind ?? ''}`);
  for (const r of l.renglones) lineas.push(`I|${skuDe(r.sku)}|${r.expected_qty ?? '—'}|${r.count_1 ?? '—'}`);
  return lineas.sort();
}
