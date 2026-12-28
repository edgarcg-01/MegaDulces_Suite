import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import type { Knex } from 'knex';
import { asignarAyudaPorNiveles, ayudaAbiertaDe } from './inventory-level-help.service';
import { condicionDePreconteo } from './preconteo';
import { condicionDeReserva, leerReserva } from './reserva-por-tipo';

/**
 * ⭐ `[ICR.8E.8]` **Pasar un anaquel a otra persona, o mandarle ayuda, desde el panel del supervisor.**
 *
 * Inventario del 27-dic: para mover a alguien hubo que soltar el anaquel con una cuenta y esperar a que la cola se lo diera,
 * al azar, a quien tocara. Aquí el supervisor dice a quién:
 *  · `todo`: el anaquel cambia de dueño. Lo contado se queda y quien lo tenía sigue en `held_by` (lo que su teléfono
 *    traiga sin subir todavía entra).
 *  · `mitad`: el dueño sigue y la persona elegida cuenta la mitad de los niveles que faltan (la misma ayuda que reparte la
 *    cola; nunca más de dos personas en un anaquel).
 *
 * ⛔ No se relaja ninguna regla de la cola: una persona, un anaquel; la segunda vuelta no le toca a quien hizo la primera; la
 * bodega reservada es de quien la tiene reservada.
 */
export interface PasarAnaquelDto {
  aisle_id?: string | null;
  pass?: number;
  to_user_id?: string;
  part?: 'todo' | 'mitad';
  reason?: string;
}

export interface QuienRecibe {
  es_contador: boolean;
  /** Ya es el dueño de este anaquel. */
  ya_es_suyo: boolean;
  /** Tiene otro anaquel en la mano. */
  trae_otro: boolean;
  /** Ayuda con niveles de OTRO anaquel. */
  ayuda_en_otro: boolean;
  /** Tiene un recuento tomado. */
  recontando: boolean;
  /** La cola ya lo dio por terminado. */
  termino: boolean;
  /** Contó la vuelta anterior de este anaquel. */
  conto_la_anterior: boolean;
  /** El anaquel tiene un nivel reservado a otra persona (o, en la precaptura, no es de su reserva). */
  reservado_a_otro: boolean;
}

export type NoSePasa =
  | 'NO_ES_CONTADOR_DEL_FOLIO'
  | 'YA_ES_SUYO'
  | 'TRAE_OTRO_ANAQUEL'
  | 'AYUDA_EN_OTRO_ANAQUEL'
  | 'ESTA_RECONTANDO'
  | 'YA_TERMINO_SU_CONTEO'
  | 'HIZO_LA_VUELTA_ANTERIOR'
  | 'ANAQUEL_RESERVADO'
  | 'NADA_QUE_REPARTIR';

export const MENSAJES_NO_SE_PASA: Record<NoSePasa, string> = {
  NO_ES_CONTADOR_DEL_FOLIO: 'Esa persona no es contador de este inventario: agrégala primero en «Quién cuenta».',
  YA_ES_SUYO: 'Ese anaquel ya es de esa persona.',
  TRAE_OTRO_ANAQUEL: 'Esa persona tiene otro anaquel: que lo termine, o suéltalo primero.',
  AYUDA_EN_OTRO_ANAQUEL: 'Esa persona está ayudando en otro anaquel: que termine sus niveles primero.',
  ESTA_RECONTANDO: 'Esa persona tiene un recuento en la mano: que lo termine, o suelta su tarea primero.',
  YA_TERMINO_SU_CONTEO: 'Esa persona ya terminó su conteo y ya se sorteó su muestra: elige a otra.',
  HIZO_LA_VUELTA_ANTERIOR: 'Esa persona hizo la primera vuelta de ese anaquel: la segunda la hace otra.',
  ANAQUEL_RESERVADO: 'Ese anaquel está reservado para otra persona.',
  NADA_QUE_REPARTIR: 'No hay niveles que repartir: faltan menos de dos, o ya hay dos personas en ese anaquel.',
};

/** Por qué NO se le puede pasar; `null` = sí. `reabre` = en el flujo de diferencias, a quien ya terminó se le vuelve a dar trabajo. Pura. */
export function porQueNoSePasa(q: QuienRecibe, o: { reabre: boolean }): NoSePasa | null {
  if (!q.es_contador) return 'NO_ES_CONTADOR_DEL_FOLIO';
  if (q.ya_es_suyo) return 'YA_ES_SUYO';
  if (q.trae_otro) return 'TRAE_OTRO_ANAQUEL';
  if (q.ayuda_en_otro) return 'AYUDA_EN_OTRO_ANAQUEL';
  if (q.recontando) return 'ESTA_RECONTANDO';
  if (q.termino && !o.reabre) return 'YA_TERMINO_SU_CONTEO';
  if (q.conto_la_anterior) return 'HIZO_LA_VUELTA_ANTERIOR';
  if (q.reservado_a_otro) return 'ANAQUEL_RESERVADO';
  return null;
}

export function rechazoDePasar(code: NoSePasa): ConflictException {
  return new ConflictException({ statusCode: 409, error: 'Conflict', code, message: MENSAJES_NO_SE_PASA[code] });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function formaDePasar(dto: PasarAnaquelDto): { aisleId: string; pass: number; a: string; parte: 'todo' | 'mitad'; motivo: string } {
  const aisleId = String(dto?.aisle_id ?? '').trim();
  const a = String(dto?.to_user_id ?? '').trim();
  if (!UUID.test(aisleId)) throw new BadRequestException('aisle_id inválido');
  if (!UUID.test(a)) throw new BadRequestException('to_user_id inválido');
  const parte = dto.part ?? 'todo';
  if (parte !== 'todo' && parte !== 'mitad') throw new BadRequestException('part: todo o mitad');
  const pass = Number(dto.pass ?? 1);
  if (pass !== 1 && pass !== 2) throw new BadRequestException('pass inválido');
  return { aisleId, pass, a, parte, motivo: String(dto.reason ?? '').trim().slice(0, 200) || 'Lo pasó el supervisor' };
}

export interface AnaquelPasado {
  /** De quién era; `null` si estaba libre. */
  de: string | null;
  a: { user_id: string; nombre: string };
  /** Sólo en `mitad`: los niveles que se lleva. */
  niveles: string[] | null;
}

/** La escritura, dentro de la transacción de quien llama. Un solo candado por persona, el mismo de la cola. */
export async function pasarAnaquel(
  trx: Knex.Transaction,
  p: { countId: string; uid: string; aisleId: string; pass: number; a: string; parte: 'todo' | 'mitad'; motivo: string; flujoDiferencias: boolean; precontando: boolean },
): Promise<AnaquelPasado> {
  await trx.raw(`SELECT pg_advisory_xact_lock(hashtext(?))`, [`icr-m8-rack:${p.countId}:${p.a}`]);
  const fila = (await trx('commercial.inventory_count_rack_state')
    .where({ count_id: p.countId, aisle_id: p.aisleId, pass: p.pass })
    .forUpdate()
    .first('id', 'status', 'holder_id')) as { id: string; status: string; holder_id: string | null } | undefined;
  if (!fila) throw new NotFoundException('Ese anaquel no está en este inventario.');
  if (fila.status === 'done') throw new ConflictException({ statusCode: 409, error: 'Conflict', code: 'ANAQUEL_CERRADO', message: 'Ese anaquel ya se cerró.' });

  const reserva = await leerReserva(trx, p.countId, p.a);
  const ajeno = condicionDeReserva('wb', reserva);
  const suyo = p.precontando ? condicionDePreconteo('wb', reserva.mias) : { sql: 'true', bindings: [] as string[][] };
  const { rows } = (await trx.raw(
    `SELECT EXISTS (SELECT 1 FROM commercial.inventory_count_assignments a
                     WHERE a.count_id = s.count_id AND a.user_id = ?::uuid AND a.assignment_role = 'counter') AS es_contador,
            EXISTS (SELECT 1 FROM commercial.inventory_count_assignments a
                     WHERE a.count_id = s.count_id AND a.user_id = ?::uuid AND a.assignment_role = 'counter' AND a.work_finished_at IS NOT NULL) AS termino,
            EXISTS (SELECT 1 FROM commercial.inventory_count_rack_state o
                     WHERE o.count_id = s.count_id AND o.holder_id = ?::uuid AND o.status = 'taken' AND o.id <> s.id) AS trae_otro,
            EXISTS (SELECT 1 FROM commercial.inventory_count_recounts r
                     WHERE r.count_id = s.count_id AND r.taken_by = ?::uuid AND r.status = 'tomada') AS recontando,
            EXISTS (SELECT 1 FROM commercial.inventory_count_rack_state v
                     WHERE v.count_id = s.count_id AND v.aisle_id = s.aisle_id AND v.pass < s.pass AND ?::uuid = ANY(v.held_by)) AS conto_la_anterior,
            NOT (${ajeno.sql} AND ${suyo.sql}) AS reservado_a_otro,
            (SELECT COALESCE(u.nombre, u.username) FROM identity.users u WHERE u.id = ?::uuid) AS nombre
       FROM commercial.inventory_count_rack_state s
       LEFT JOIN commercial.warehouse_bins wb ON wb.id = s.aisle_id
      WHERE s.id = ?`,
    [p.a, p.a, p.a, p.a, p.a, ...ajeno.bindings, ...suyo.bindings, p.a, fila.id],
  )) as { rows: (Omit<QuienRecibe, 'ya_es_suyo' | 'ayuda_en_otro'> & { nombre: string | null })[] };
  const ayuda = await ayudaAbiertaDe(trx, p.countId, p.a);
  const quien: QuienRecibe = { ...rows[0], ya_es_suyo: fila.status === 'taken' && fila.holder_id === p.a, ayuda_en_otro: !!ayuda && !(ayuda.aisle_id === p.aisleId && Number(ayuda.pass) === p.pass) };
  const no = porQueNoSePasa(quien, { reabre: p.flujoDiferencias });
  if (no) throw rechazoDePasar(no);
  const a = { user_id: p.a, nombre: rows[0].nombre ?? '—' };

  // Quien ya había terminado vuelve a tener trabajo: si no, su teléfono seguiría diciendo «Terminaste».
  if (quien.termino)
    await trx('commercial.inventory_count_assignments').where({ count_id: p.countId, user_id: p.a, assignment_role: 'counter' }).update({ work_finished_at: null });

  if (p.parte === 'mitad') {
    if (fila.status !== 'taken') throw rechazoDePasar('NADA_QUE_REPARTIR');
    const r = await asignarAyudaPorNiveles(trx, p.countId, p.a, p.aisleId);
    if (r.estado !== 'ayuda' || r.ya_era_tuya) throw rechazoDePasar('NADA_QUE_REPARTIR');
    await trx('commercial.inventory_count_level_owner')
      .where({ count_id: p.countId, aisle_id: p.aisleId, pass: p.pass, owner_user_id: p.a })
      .whereNull('closed_at')
      .update({ updated_by: p.uid, updated_at: trx.fn.now() });
    return { de: fila.holder_id, a, niveles: r.ayuda.mis_niveles.map((n) => n.code) };
  }

  // Los niveles que el dueño anterior tenía a su nombre se van con el anaquel: si no, seguiría «ayudando» ahí.
  if (fila.holder_id)
    await trx('commercial.inventory_count_level_owner')
      .where({ count_id: p.countId, aisle_id: p.aisleId, pass: p.pass, owner_user_id: fila.holder_id })
      .whereNull('closed_at')
      .update({ owner_user_id: p.a, given_by_user_id: fila.holder_id, since: trx.fn.now(), updated_by: p.uid, updated_at: trx.fn.now() });
  await trx.raw(
    `UPDATE commercial.inventory_count_rack_state
        SET status = 'taken', holder_id = ?::uuid, taken_at = now(),
            held_by = CASE WHEN ?::uuid = ANY(held_by) THEN held_by ELSE array_append(held_by, ?::uuid) END,
            released_at = now(), released_by = ?::uuid, release_reason = ?,
            updated_at = now(), updated_by = ?::uuid
      WHERE id = ?`,
    [p.a, p.a, p.a, p.uid, p.motivo, p.uid, fila.id],
  );
  return { de: fila.holder_id, a, niveles: null };
}
