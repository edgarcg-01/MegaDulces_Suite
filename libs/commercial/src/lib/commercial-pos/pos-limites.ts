import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import type { Knex } from 'knex';
import type {
  EstadoReglaGaveta, LimiteGaveta, LimiteGavetaGuardado, LimitesGavetaRespuesta, ReglaGaveta,
} from '@megadulces/contracts/pos/protocolo-caja';

/**
 * `[PDV.AUT]` AUT.3 R1 — El límite de la gaveta que rige un día para un equipo, leído de `commercial.pos_cash_limits`
 * (ley 5: dato con dueño y vigencia; sin Kepler, decisión DI).
 *
 *  · **DL1:** la regla del equipo gana sobre la de su sucursal; si el equipo no tiene, rige la de la sucursal.
 *  · **Vigencia:** `valid_from` inclusivo, `valid_to` exclusivo. El `EXCLUDE` de la tabla garantiza que para cada
 *    alcance haya a lo más una regla vigente: el `LIMIT 1` no está escogiendo entre dos.
 *  · La sucursal es la del EQUIPO registrado, nunca la que diga quien pregunta.
 *  · Una regla ANULADA (R2: se cambió el mismo día en que empezó) no cuenta: nunca rigió sola.
 *
 * Devuelve null si el equipo no está registrado; `limite: null` si nadie ha fijado una regla (DL3: la caja lo dice).
 */
export async function limiteVigente(
  trx: Knex.Transaction, tenantId: string, deviceId: string, fecha: string,
): Promise<{ warehouse_code: string; limite: LimiteGaveta | null } | null> {
  const { rows } = await trx.raw(
    `SELECT d.warehouse_code, l.id, l.warn_at, l.max_at, l.currency, l.device_id,
            to_char(l.valid_from, 'YYYY-MM-DD') AS valid_from, to_char(l.valid_to, 'YYYY-MM-DD') AS valid_to
       FROM commercial.pos_devices d
       LEFT JOIN LATERAL (
         SELECT l.* FROM commercial.pos_cash_limits l
          WHERE l.tenant_id = d.tenant_id AND l.warehouse_code = d.warehouse_code
            AND (l.device_id = d.id OR l.device_id IS NULL)
            AND l.cancelled_at IS NULL
            AND l.valid_from <= ?::date AND (l.valid_to IS NULL OR l.valid_to > ?::date)
          ORDER BY (l.device_id IS NULL), l.valid_from DESC
          LIMIT 1
       ) l ON true
      WHERE d.tenant_id = ? AND d.id = ?`,
    [fecha, fecha, tenantId, deviceId],
  );
  const r = rows[0];
  if (!r) return null;
  const warehouse_code = String(r.warehouse_code).trim();
  if (!r.id) return { warehouse_code, limite: null };
  return {
    warehouse_code,
    limite: {
      id: r.id,
      aviso: Number(r.warn_at),
      maximo: Number(r.max_at),
      moneda: 'MXN',
      alcance: r.device_id ? 'caja' : 'sucursal',
      vigente_desde: r.valid_from,
      vigente_hasta: r.valid_to ?? null,
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// `[PDV.AUT]` AUT.3 R2 — Fijar y quitar una regla (DL2: lo hace quien supervisa, con su llave).
//
// ⛔ Ley 3: una regla no se edita. Cambiarla es fijar otra DESDE HOY; la que regía termina hoy (`valid_to` es exclusivo,
// así que desde hoy rige la nueva) o, si había empezado hoy mismo, se ANULA: nunca rigió sola un día. Cada turno guardó
// la que regía al abrir (DL4), así que terminar o anular una regla no le cambia el límite a un turno ya abierto.
//
// La base lo sostiene sola: el `EXCLUDE` frena dos reglas vivas encimadas, y un trigger frena editar el aviso, el
// máximo o el dueño, y rehacer un cierre o una anulación. La app sólo tiene INSERT y UPDATE de las columnas del cierre.
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Lo que cabe en numeric(12,2). */
const TOPE_PESOS = 9_999_999_999.99;

/** Pesos con centavos exactos; lo demás no es un monto que la gaveta pueda contar. */
function pesosValidos(v: unknown, nombre: string): number {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(/[$,\s]/g, ''));
  if (!Number.isFinite(n) || n <= 0) throw new BadRequestException(`El ${nombre} tiene que ser mayor a cero.`);
  if (n > TOPE_PESOS) throw new BadRequestException(`El ${nombre} es demasiado grande.`);
  if (Math.abs(Math.round(n * 100) - n * 100) > 1e-6) throw new BadRequestException(`El ${nombre} lleva a lo más dos decimales.`);
  return Math.round(n * 100) / 100;
}

function textoValido(v: unknown, que: string, max: number): string {
  const t = String(v ?? '').trim();
  if (!t) throw new BadRequestException(`Falta ${que}.`);
  if (t.length > max) throw new BadRequestException(`${que[0].toUpperCase()}${que.slice(1)} pasa de ${max} caracteres.`);
  return t;
}

interface FilaRegla {
  id: string; warehouse_code: string; device_id: string | null; caja: string | null;
  warn_at: string; max_at: string; valid_from: string; valid_to: string | null;
  set_by: string; reason: string; created_at: Date | string;
  closed_by: string | null; cancelled_by: string | null; cancel_reason: string | null; cancelled_at: Date | string | null;
}

const SELECT_REGLA = `
  SELECT l.id, btrim(l.warehouse_code) AS warehouse_code, l.device_id, d.label AS caja, l.warn_at, l.max_at,
         to_char(l.valid_from, 'YYYY-MM-DD') AS valid_from, to_char(l.valid_to, 'YYYY-MM-DD') AS valid_to,
         l.set_by, l.reason, l.created_at, l.closed_by, l.cancelled_by, l.cancel_reason, l.cancelled_at
    FROM commercial.pos_cash_limits l
    LEFT JOIN commercial.pos_devices d ON d.tenant_id = l.tenant_id AND d.id = l.device_id`;

/** El estado de una regla el día `hoy` (México). Las que empiezan después no las crea esta pantalla. */
export function estadoDeRegla(r: { valid_from: string; valid_to: string | null; cancelled_at: unknown }, hoy: string): EstadoReglaGaveta | 'programada' {
  if (r.cancelled_at) return 'anulada';
  if (r.valid_to && r.valid_to <= hoy) return 'termino';
  if (r.valid_from > hoy) return 'programada';
  return 'rige';
}

function aRegla(r: FilaRegla, hoy: string): ReglaGaveta {
  const e = estadoDeRegla(r, hoy);
  return {
    id: r.id, device_id: r.device_id, caja: r.device_id ? (r.caja ?? null) : null,
    aviso: Number(r.warn_at), maximo: Number(r.max_at), moneda: 'MXN',
    vigente_desde: r.valid_from, vigente_hasta: r.valid_to ?? null,
    // Una regla futura no existe en R2 (todas empiezan hoy); si apareciera, se muestra como la que va a regir.
    estado: e === 'programada' ? 'rige' : e,
    fijada_por: r.set_by, motivo: r.reason, fijada_el: new Date(r.created_at).toISOString(),
    terminada_por: r.closed_by ?? null, anulada_por: r.cancelled_by ?? null, motivo_anulacion: r.cancel_reason ?? null,
  };
}

/** Las reglas y las cajas vivas de las sucursales pedidas (ya recortadas al alcance por quien llama). */
export async function reglasDeSucursales(
  trx: Knex.Transaction, tenantId: string, sucursales: Array<{ value: string; label: string }>, hoy: string,
): Promise<LimitesGavetaRespuesta> {
  const codigos = sucursales.map((s) => s.value);
  if (!codigos.length) return { fecha: hoy, sucursales: [] };
  const { rows: reglas } = await trx.raw(
    `${SELECT_REGLA} WHERE l.tenant_id = ? AND btrim(l.warehouse_code) = ANY(?::text[])
      ORDER BY l.created_at DESC, l.id`, [tenantId, codigos]);
  const { rows: cajas } = await trx.raw(
    `SELECT d.id AS device_id, d.label, btrim(d.warehouse_code) AS warehouse_code FROM commercial.pos_devices d
      WHERE d.tenant_id = ? AND d.retired_at IS NULL AND btrim(d.warehouse_code) = ANY(?::text[])
      ORDER BY d.label, d.id`, [tenantId, codigos]);
  return {
    fecha: hoy,
    sucursales: sucursales.map((s) => ({
      warehouse_code: s.value,
      nombre: s.label,
      cajas: (cajas as Array<{ device_id: string; label: string; warehouse_code: string }>)
        .filter((c) => c.warehouse_code === s.value).map((c) => ({ device_id: c.device_id, label: c.label })),
      reglas: (reglas as FilaRegla[]).filter((r) => r.warehouse_code === s.value).map((r) => aRegla(r, hoy)),
    })),
  };
}

/** La sucursal de una regla, para verificar el alcance antes de tocarla. null si no existe (o es de otro tenant). */
export async function sucursalDeRegla(trx: Knex.Transaction, tenantId: string, id: string): Promise<string | null> {
  if (!UUID.test(String(id ?? ''))) return null;
  const r = await trx('commercial.pos_cash_limits').where({ tenant_id: tenantId, id }).first('warehouse_code');
  return r ? String(r.warehouse_code).trim() : null;
}

/** Termina hoy, o anula si empezó hoy, la regla `r` que rige. Devuelve cómo quedó. */
async function cerrarRegla(
  trx: Knex.Transaction, tenantId: string, r: FilaRegla, hoy: string, quien: string, porQue: string,
): Promise<'termino' | 'anulada'> {
  if (r.valid_from < hoy) {
    await trx.raw(
      `UPDATE commercial.pos_cash_limits SET valid_to = ?::date, closed_by = ?, closed_at = now()
        WHERE tenant_id = ? AND id = ?`, [hoy, quien, tenantId, r.id]);
    return 'termino';
  }
  await trx.raw(
    `UPDATE commercial.pos_cash_limits SET cancelled_at = now(), cancelled_by = ?, cancel_reason = ?
      WHERE tenant_id = ? AND id = ?`, [quien, porQue, tenantId, r.id]);
  return 'anulada';
}

/** La regla viva (que rige o empieza después) del alcance, bloqueada para esta transacción. */
async function vivasDelAlcance(
  trx: Knex.Transaction, tenantId: string, warehouseCode: string, deviceId: string | null, hoy: string,
): Promise<FilaRegla[]> {
  const { rows } = await trx.raw(
    `SELECT l.id, btrim(l.warehouse_code) AS warehouse_code, l.device_id, NULL::text AS caja, l.warn_at, l.max_at,
            to_char(l.valid_from, 'YYYY-MM-DD') AS valid_from, to_char(l.valid_to, 'YYYY-MM-DD') AS valid_to,
            l.set_by, l.reason, l.created_at, l.closed_by, l.cancelled_by, l.cancel_reason, l.cancelled_at
       FROM commercial.pos_cash_limits l
      WHERE l.tenant_id = ? AND btrim(l.warehouse_code) = ? AND l.device_id IS NOT DISTINCT FROM ?::uuid
        AND l.cancelled_at IS NULL AND (l.valid_to IS NULL OR l.valid_to > ?::date)
      ORDER BY l.valid_from
      FOR UPDATE OF l`, [tenantId, warehouseCode, deviceId, hoy]);
  return rows as FilaRegla[];
}

/** Dos personas fijaron el mismo alcance a la vez: el `EXCLUDE` dejó entrar a una. */
function siChoco(e: unknown): never {
  if ((e as { code?: string })?.code === '23P01') {
    throw new ConflictException('Otra persona acaba de cambiar ese límite. Vuelve a cargar y revisa.');
  }
  throw e;
}

export interface PedidoFijar {
  tenantId: string; id: unknown; warehouseCode: string; deviceId: unknown;
  aviso: unknown; maximo: unknown; motivo: unknown; quien: string; hoy: string;
}

/**
 * Fija una regla desde `hoy` para la sucursal o para una de sus cajas vivas. La que regía para el mismo alcance termina
 * hoy, o se anula si empezó hoy. Idempotente por `id`: el mismo envío devuelve lo que ya se guardó.
 */
export async function fijarLimite(trx: Knex.Transaction, p: PedidoFijar): Promise<LimiteGavetaGuardado> {
  const id = String(p.id ?? '');
  if (!UUID.test(id)) throw new BadRequestException('Falta el identificador del envío: vuelve a abrir la ventana.');
  const suc = String(p.warehouseCode ?? '').trim();
  if (!suc) throw new BadRequestException('Falta la sucursal.');
  const deviceId = p.deviceId === null || p.deviceId === undefined || p.deviceId === '' ? null : String(p.deviceId);
  if (deviceId && !UUID.test(deviceId)) throw new BadRequestException('Esa caja no está registrada.');
  const aviso = pesosValidos(p.aviso, 'aviso');
  const maximo = pesosValidos(p.maximo, 'máximo');
  if (maximo <= aviso) throw new BadRequestException('El máximo tiene que ser mayor que el aviso.');
  const motivo = textoValido(p.motivo, 'el motivo', 500);

  // Idempotencia: el mismo envío otra vez devuelve lo que ya se guardó; el mismo id con otros datos es un error.
  const { rows: [ya] } = await trx.raw(`${SELECT_REGLA} WHERE l.tenant_id = ? AND l.id = ?`, [p.tenantId, id]);
  if (ya) {
    const igual = (ya as FilaRegla).warehouse_code === suc && ((ya as FilaRegla).device_id ?? null) === deviceId
      && Number((ya as FilaRegla).warn_at) === aviso && Number((ya as FilaRegla).max_at) === maximo;
    if (!igual) throw new ConflictException('Ese envío ya se guardó con otros datos. Vuelve a abrir la ventana.');
    return { regla: aRegla(ya as FilaRegla, p.hoy), reemplazo: null, nuevo: false };
  }

  if (deviceId) {
    const d = await trx('commercial.pos_devices').where({ tenant_id: p.tenantId, id: deviceId }).first('warehouse_code', 'retired_at');
    if (!d || String(d.warehouse_code).trim() !== suc) throw new BadRequestException('Esa caja no es de esa sucursal.');
    if (d.retired_at) throw new ConflictException('Esa caja está dada de baja.');
  }

  const vivas = await vivasDelAlcance(trx, p.tenantId, suc, deviceId, p.hoy);
  if (vivas.some((r) => r.valid_from > p.hoy)) {
    throw new ConflictException('Ya hay un límite que empieza otro día para ese mismo lugar. Quítalo primero.');
  }
  const actual = vivas[0] ?? null;
  if (actual && Number(actual.warn_at) === aviso && Number(actual.max_at) === maximo) {
    throw new ConflictException('Ese límite ya es el que rige.');
  }
  try {
    const reemplazo = actual
      ? { id: actual.id, estado: await cerrarRegla(trx, p.tenantId, actual, p.hoy, p.quien, `Se cambió el mismo día: ${motivo}`) }
      : null;
    await trx.raw(
      `INSERT INTO commercial.pos_cash_limits
         (tenant_id, id, warehouse_code, device_id, warn_at, max_at, currency, valid_from, set_by, reason)
       VALUES (?, ?, ?, ?, ?, ?, 'MXN', ?::date, ?, ?)`,
      [p.tenantId, id, suc, deviceId, aviso, maximo, p.hoy, p.quien, motivo]);
    const { rows: [nueva] } = await trx.raw(`${SELECT_REGLA} WHERE l.tenant_id = ? AND l.id = ?`, [p.tenantId, id]);
    return { regla: aRegla(nueva as FilaRegla, p.hoy), reemplazo, nuevo: true };
  } catch (e) {
    return siChoco(e);
  }
}

/** Quita una regla que rige: termina hoy o, si empezó hoy, se anula. La caja vuelve a la de su sucursal o a ninguna. */
export async function quitarLimite(
  trx: Knex.Transaction, p: { tenantId: string; id: string; motivo: unknown; quien: string; hoy: string },
): Promise<LimiteGavetaGuardado> {
  const motivo = textoValido(p.motivo, 'el motivo', 500);
  const { rows: [r] } = await trx.raw(
    `${SELECT_REGLA} WHERE l.tenant_id = ? AND l.id = ? FOR UPDATE OF l`, [p.tenantId, p.id]);
  if (!r) throw new NotFoundException('Ese límite no existe.');
  if (estadoDeRegla(r as FilaRegla, p.hoy) !== 'rige') throw new ConflictException('Ese límite ya no rige.');
  const estado = await cerrarRegla(trx, p.tenantId, r as FilaRegla, p.hoy, p.quien, motivo);
  return { regla: null, reemplazo: { id: (r as FilaRegla).id, estado }, nuevo: true };
}
