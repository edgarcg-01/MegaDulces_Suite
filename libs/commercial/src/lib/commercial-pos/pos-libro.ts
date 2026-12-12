/**
 * `[PDV.R0]` La entrada de la central al libro de la caja: registrar un dispositivo y recibir un lote de sus eventos.
 *
 * Funciones que reciben la transacción (como `lotes-declarados.ts`): quien llama ya fijó el tenant
 * (`app.tenant_id`) y el rol de la app. El endpoint HTTP que las envuelve es `pos-caja.controller.ts` (R0b), con sus
 * dos llaves: `STORE_POS_CAJA_REGISTRAR` (dar de alta y de baja una caja) y `STORE_POS_LIBRO_SUBIR` (subir su libro).
 *
 * El protocolo (qué es un evento, su texto canónico, la marca de agua) vive en
 * `@megadulces/contracts/pos/protocolo-caja`, que comparte con la caja. Aquí sólo lo que pide la base:
 *  · al menos una vez + idempotente: un `event_id` ya guardado con la misma huella es `duplicado`, nunca error;
 *  · la cadena se verifica contra los VECINOS guardados (seq − 1 y seq + 1), así que un lote puede llegar
 *    desordenado o con huecos y la cadena igual se cierra cuando llegan los que faltan;
 *  · cada evento entra en su propio SAVEPOINT: uno rechazado no tumba al resto del lote;
 *  · un candado por dispositivo serializa a la caja y al nodo de la sucursal (R2) cuando suben lo mismo a la vez.
 *    ⚠️ Sólo sirve en READ COMMITTED (con otro aislamiento la foto se toma antes del candado): se verifica al entrar.
 *
 * Un rechazo NO se reintenta en silencio: la respuesta lo nombra y la caja lo conserva (ver `MotivoRechazoCaja`).
 */
import { createHash } from 'node:crypto';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import type { Knex } from 'knex';
import {
  LARGOS_CAJA, LOTE_CAJA_MAX, problemasDelEvento, textoParaHuella,
  type EventoCaja, type RespuestaLoteCaja, type ResultadoEventoCaja,
} from '@megadulces/contracts/pos/protocolo-caja';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HUECOS_TOPE = 100;

export const huellaDe = (texto: string): string => createHash('sha256').update(texto, 'utf8').digest('hex');

export interface RegistroDispositivo {
  tenantId: string;
  deviceId: string;
  warehouseCode: string;
  label: string;
  registradoPor: string;
}

function exigirTexto(v: string, nombre: string, max: number): string {
  const t = (v || '').trim();
  if (!t) throw new BadRequestException(`Falta ${nombre}.`);
  if (t.length > max) throw new BadRequestException(`${nombre} pasa de ${max} caracteres.`);
  return t;
}

/**
 * Registra una caja. Idempotente: registrar dos veces la misma caja en la misma sucursal no hace nada. La misma caja
 * en OTRA sucursal se rechaza (409): una caja que se muda es otra caja, con su propia numeración. Una caja dada de baja
 * no se revive registrándola otra vez (409).
 */
export async function registrarDispositivo(trx: Knex.Transaction, r: RegistroDispositivo): Promise<{ nuevo: boolean }> {
  if (!UUID.test(r.deviceId)) throw new BadRequestException('El id de la caja no es un UUID.');
  const suc = exigirTexto(r.warehouseCode, 'la sucursal', LARGOS_CAJA.sucursal);
  const label = exigirTexto(r.label, 'el nombre de la caja', LARGOS_CAJA.usuario);
  const quien = exigirTexto(r.registradoPor, 'quién registra', LARGOS_CAJA.usuario);
  const ins = await trx.raw(
    `INSERT INTO commercial.pos_devices (tenant_id, id, warehouse_code, label, registered_by)
     VALUES (?, ?, ?, ?, ?) ON CONFLICT (tenant_id, id) DO NOTHING RETURNING id`,
    [r.tenantId, r.deviceId, suc, label, quien],
  );
  if (ins.rows.length) return { nuevo: true };
  const ya = await trx('commercial.pos_devices').where({ tenant_id: r.tenantId, id: r.deviceId }).first('warehouse_code', 'retired_at');
  if (ya && String(ya.warehouse_code).trim() !== suc) {
    throw new ConflictException(`Esa caja ya está registrada en la sucursal ${String(ya.warehouse_code).trim()}.`);
  }
  if (ya?.retired_at) throw new ConflictException('Esa caja está dada de baja: una caja nueva se registra con otro id.');
  return { nuevo: false };
}

/**
 * `[PDV.R0b]` Da de baja una caja. La baja es definitiva (una caja nueva se registra con otro id) y no borra nada: lo que
 * la caja hizo ANTES de la baja, aunque llegue después (se hizo sin red), sigue entrando al libro. Lo único que
 * `app_runtime` puede cambiar de una caja son estas tres columnas, y el CHECK de la tabla exige las tres juntas.
 */
export async function darDeBajaDispositivo(
  trx: Knex.Transaction,
  b: { tenantId: string; deviceId: string; motivo: string; porQuien: string },
): Promise<{ retired_at: string }> {
  if (!UUID.test(b.deviceId)) throw new BadRequestException('El id de la caja no es un UUID.');
  const motivo = exigirTexto(b.motivo, 'el motivo de la baja', 300);
  const quien = exigirTexto(b.porQuien, 'quién da de baja', LARGOS_CAJA.usuario);
  const r = await trx.raw(
    `UPDATE commercial.pos_devices SET retired_at = now(), retired_by = ?, retired_reason = ?
      WHERE tenant_id = ? AND id = ? AND retired_at IS NULL RETURNING retired_at`,
    [quien, motivo, b.tenantId, b.deviceId],
  );
  if (r.rows.length) return { retired_at: new Date(r.rows[0].retired_at).toISOString() };
  const ya = await trx('commercial.pos_devices').where({ tenant_id: b.tenantId, id: b.deviceId }).first('retired_at');
  if (!ya) throw new NotFoundException('Esa caja no está registrada.');
  throw new ConflictException('Esa caja ya estaba dada de baja.');
}

/** La sucursal de una caja registrada, o null. La usa el endpoint para verificar el alcance ANTES de tocar el libro. */
export async function sucursalDeCaja(trx: Knex.Transaction, tenantId: string, deviceId: string): Promise<string | null> {
  if (!UUID.test(deviceId)) throw new BadRequestException('El id de la caja no es un UUID.');
  const f = await trx('commercial.pos_devices').where({ tenant_id: tenantId, id: deviceId }).first('warehouse_code');
  return f ? String(f.warehouse_code).trim() : null;
}

export interface CajaDeSucursal {
  device_id: string;
  label: string;
  registered_by: string;
  registered_at: string;
  retired_at: string | null;
  retired_by: string | null;
  retired_reason: string | null;
  /** Eventos guardados de esa caja (todos, sin tope: es un conteo, no una lista). */
  eventos: number;
  /** El consecutivo más alto guardado; 0 si la caja nunca subió nada. */
  max: number;
  /** Cuándo pasó el último evento guardado (la hora de la caja), o null si nunca subió nada. */
  ultimo_evento_at: string | null;
  /** Cuándo llegó a la central el último evento, o null. Dice si la caja está subiendo, no sólo si vendió. */
  ultima_llegada_at: string | null;
}

/**
 * Las cajas de una sucursal, vivas y dadas de baja, con lo que llevan subido. La marca de agua y los huecos de cada una
 * se leen con `estadoDeCaja` (por caja), no aquí: esta lista es para elegir, no para conciliar.
 */
export async function listarDispositivos(trx: Knex.Transaction, tenantId: string, warehouseCode: string): Promise<CajaDeSucursal[]> {
  const suc = exigirTexto(warehouseCode, 'la sucursal', LARGOS_CAJA.sucursal);
  const r = await trx.raw(
    `SELECT d.id AS device_id, d.label, d.registered_by, d.registered_at, d.retired_at, d.retired_by, d.retired_reason,
            COALESCE(e.n, 0)::bigint AS eventos, COALESCE(e.max, 0)::bigint AS max, e.ultimo AS ultimo_evento_at,
            e.llegada AS ultima_llegada_at
       FROM commercial.pos_devices d
       LEFT JOIN LATERAL (
         SELECT count(*) AS n, max(seq) AS max, max(occurred_at) AS ultimo, max(received_at) AS llegada
           FROM commercial.pos_events ev WHERE ev.tenant_id = d.tenant_id AND ev.device_id = d.id) e ON true
      WHERE d.tenant_id = ? AND d.warehouse_code = ?
      ORDER BY d.retired_at IS NOT NULL, d.label, d.registered_at`,
    [tenantId, suc],
  );
  const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
  return r.rows.map((x: Record<string, unknown>) => ({
    device_id: String(x.device_id), label: String(x.label), registered_by: String(x.registered_by),
    registered_at: iso(x.registered_at) as string, retired_at: iso(x.retired_at),
    retired_by: (x.retired_by as string) ?? null, retired_reason: (x.retired_reason as string) ?? null,
    eventos: Number(x.eventos), max: Number(x.max), ultimo_evento_at: iso(x.ultimo_evento_at), ultima_llegada_at: iso(x.ultima_llegada_at),
  }));
}

interface Guardado { event_id: string; seq: number; hash: string; prev_hash: string | null }

/** Recibe un lote de eventos de UNA caja y dice, por evento, qué pasó; además, hasta dónde puede borrar la caja. */
export async function ingerirLoteCaja(
  trx: Knex.Transaction,
  a: { tenantId: string; deviceId: string; eventos: unknown[]; subidoPor: string },
): Promise<RespuestaLoteCaja> {
  if (!UUID.test(a.deviceId)) throw new BadRequestException('El id de la caja no es un UUID.');
  if (!Array.isArray(a.eventos) || !a.eventos.length) throw new BadRequestException('El lote viene vacío.');
  if (a.eventos.length > LOTE_CAJA_MAX) throw new BadRequestException(`El lote pasa de ${LOTE_CAJA_MAX} eventos: pártelo.`);
  const subidoPor = exigirTexto(a.subidoPor, 'quién sube el lote', LARGOS_CAJA.usuario);

  const aisl = (await trx.raw('SHOW transaction_isolation')).rows[0]?.transaction_isolation;
  if (aisl !== 'read committed') throw new Error(`ingerirLoteCaja necesita READ COMMITTED (el candado no protege en ${aisl}).`);
  // La llave en minúsculas: la caja y el nodo pueden mandar el mismo UUID con otra capitalización.
  await trx.raw('SELECT pg_advisory_xact_lock(hashtextextended(?, 0))', [`pos:${a.tenantId}:${a.deviceId}`.toLowerCase()]);
  const caja = await trx('commercial.pos_devices').where({ tenant_id: a.tenantId, id: a.deviceId }).first('warehouse_code', 'retired_at');
  const antes = await estadoDeCaja(trx, a.tenantId, a.deviceId);

  const resultados: ResultadoEventoCaja[] = [];
  const rechazar = (e: Partial<EventoCaja>, motivo: ResultadoEventoCaja['motivo'], detalle?: string) =>
    resultados.push({ event_id: String(e?.event_id ?? ''), seq: Number(e?.seq ?? 0), estado: 'rechazado', motivo, ...(detalle ? { detalle } : {}) });

  // 1 · Lo que se decide sin la base: forma, dispositivo, sucursal y huella.
  const validos: { e: EventoCaja; canonical: string }[] = [];
  for (const crudo of a.eventos) {
    const e = (crudo ?? {}) as EventoCaja;
    if (!caja) { rechazar(e, 'dispositivo_no_registrado'); continue; }
    const p = problemasDelEvento(crudo);
    if (p.length) { rechazar(e, 'mal_formado', p.join('; ')); continue; }
    if (e.device_id.toLowerCase() !== a.deviceId.toLowerCase()) { rechazar(e, 'lote_de_varios_dispositivos'); continue; }
    if (e.warehouse_code.trim() !== String(caja.warehouse_code).trim()) {
      rechazar(e, 'sucursal_distinta', `la caja es de ${String(caja.warehouse_code).trim()}`);
      continue;
    }
    const canonical = textoParaHuella(e);
    if (huellaDe(canonical) !== e.hash) { rechazar(e, 'huella_no_coincide'); continue; }
    validos.push({ e, canonical });
  }

  // 2 · Lo que se decide contra lo guardado: duplicado, baja, rango, consecutivo ocupado y cadena con los vecinos.
  if (validos.length) {
    validos.sort((x, y) => x.e.seq - y.e.seq);
    const seqs = [...new Set(validos.flatMap(({ e }) => [e.seq - 1, e.seq, e.seq + 1]))];
    const ids = validos.map(({ e }) => e.event_id);
    const filas: Guardado[] = await trx('commercial.pos_events')
      .where({ tenant_id: a.tenantId, device_id: a.deviceId })
      .andWhere((q) => q.whereIn('seq', seqs).orWhereIn('event_id', ids))
      .select('event_id', 'seq', 'hash', 'prev_hash');
    const porSeq = new Map<number, Guardado>();
    const porId = new Map<string, Guardado>();
    const guardar = (g: Guardado) => { porSeq.set(Number(g.seq), g); porId.set(String(g.event_id).toLowerCase(), g); };
    filas.forEach(guardar);
    const baja = caja?.retired_at ? new Date(caja.retired_at).getTime() : null;
    // Un consecutivo más allá de lo guardado + un lote no puede ser de esta caja: envenenaría la marca y los huecos.
    const techo = antes.max + LOTE_CAJA_MAX;

    for (const { e, canonical } of validos) {
      const mismo = porId.get(e.event_id.toLowerCase());
      if (mismo) {
        if (mismo.hash === e.hash) resultados.push({ event_id: e.event_id, seq: e.seq, estado: 'duplicado' });
        else rechazar(e, 'mismo_id_otro_contenido');
        continue;
      }
      // Dada de baja: lo hecho ANTES de la baja (sin red) sigue entrando; lo de después, no.
      if (baja !== null && Date.parse(e.occurred_at) > baja) { rechazar(e, 'dispositivo_dado_de_baja'); continue; }
      if (e.seq > techo) { rechazar(e, 'seq_fuera_de_rango', `lo guardado llega a ${antes.max}`); continue; }
      if (porSeq.has(e.seq)) { rechazar(e, 'seq_ocupado', `el ${e.seq} ya es otro evento`); continue; }
      const previo = porSeq.get(e.seq - 1);
      if (previo && previo.hash !== e.prev_hash) { rechazar(e, 'cadena_rota', `no sigue al ${e.seq - 1} guardado`); continue; }
      const despues = porSeq.get(e.seq + 1);
      if (despues && despues.prev_hash !== e.hash) { rechazar(e, 'cadena_rota', `el ${e.seq + 1} guardado no lo sigue`); continue; }
      try {
        await trx.transaction(async (sp) => {
          await sp('commercial.pos_events').insert({
            tenant_id: a.tenantId, event_id: e.event_id, device_id: a.deviceId, seq: e.seq, kind: e.kind,
            occurred_at: e.occurred_at, warehouse_code: e.warehouse_code.trim(), actor: e.actor.trim(),
            authorized_by: e.authorized_by?.trim() || null, payload: JSON.stringify(e.payload), canonical,
            prev_hash: e.prev_hash, hash: e.hash, protocol_version: e.v, submitted_by: subidoPor,
          });
        });
      } catch (err) {
        const x = err as { code?: string; message?: string };
        rechazar(e, 'base_rechazo', `${x.code ?? ''} ${x.message ?? ''}`.trim().slice(0, 300));
        continue;
      }
      guardar({ event_id: e.event_id, seq: e.seq, hash: e.hash, prev_hash: e.prev_hash });
      resultados.push({ event_id: e.event_id, seq: e.seq, estado: 'nuevo' });
    }
  }

  return { device_id: a.deviceId, ...(await estadoDeCaja(trx, a.tenantId, a.deviceId)), resultados };
}

/**
 * La marca de agua, el más alto y los huecos de una caja, leídos de la base. Es la versión en SQL de `marcaDeAgua` y
 * `huecos` del protocolo (la prueba de integración compara las dos). Los huecos salen como RANGOS entre un guardado y el
 * siguiente (`lead`), con un 0 centinela para el hueco inicial, y se expanden aquí hasta el tope: nunca se genera la
 * serie entera.
 * ⚠️ Recorre los eventos de la caja con el índice único: O(eventos de la caja). Del orden de mil al día por caja; si
 * se mide lento, la marca se guarda en `pos_devices` (deuda con nombre, no se adelanta).
 */
export async function estadoDeCaja(trx: Knex.Transaction, tenantId: string, deviceId: string): Promise<{ marca: number; max: number; huecos: number[] }> {
  const r = await trx.raw(
    `WITH ev AS (SELECT seq FROM commercial.pos_events WHERE tenant_id = ? AND device_id = ?),
          g AS (SELECT seq, lead(seq) OVER (ORDER BY seq) AS nxt FROM (SELECT 0::bigint AS seq UNION ALL SELECT seq FROM ev) x)
     SELECT (SELECT COALESCE(max(seq), 0) FROM ev)::bigint AS max,
            (SELECT min(seq) FROM g WHERE nxt IS NULL OR nxt > seq + 1)::bigint AS marca,
            (SELECT COALESCE(json_agg(json_build_array(desde, hasta) ORDER BY desde), '[]'::json)
               FROM (SELECT seq + 1 AS desde, nxt - 1 AS hasta FROM g WHERE nxt > seq + 1 ORDER BY seq LIMIT ${HUECOS_TOPE}) h) AS rangos`,
    [tenantId, deviceId],
  );
  const f = r.rows[0];
  const huecos: number[] = [];
  for (const [desde, hasta] of f.rangos as [number | string, number | string][]) {
    for (let n = Number(desde); n <= Number(hasta) && huecos.length < HUECOS_TOPE; n++) huecos.push(n);
    if (huecos.length >= HUECOS_TOPE) break;
  }
  return { marca: Number(f.marca), max: Number(f.max), huecos };
}
