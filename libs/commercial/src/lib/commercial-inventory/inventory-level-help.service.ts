import { BadRequestException, ConflictException } from '@nestjs/common';
import type { Knex } from 'knex';
import { condicionDeReserva, leerReserva } from './reserva-por-tipo';
import {
  faltaParaCerrar,
  nivelesConEstado,
  nivelesDeclaradosVacios,
  nivelesVisitados,
  NIVEL_VACIO_CON_CAPTURAS,
  NIVELES_SIN_DECLARAR,
  type NivelDelRack,
} from './niveles-del-rack';

/**
 * ⭐⭐ `[ICR.Z1.16]` — **Ayuda automática por niveles** (decisión 22 del PM).
 *
 * Pregunta de Edgar, 2026-12-02: *«¿qué pasa cuando hay gente libre y sólo quedan anaqueles
 * tomados?»*. La persona veía «No quedan racks libres» y se quedaba parada. La regla:
 *
 *  1. Cuando a alguien no le queda anaquel libre de ninguna vuelta, la cola le asigna SOLA —sin
 *     elegir— la **mitad superior de los niveles pendientes** del anaquel tomado con más niveles por
 *     contar (mínimo 2 pendientes): «Ayuda en TC06: niveles 4 y 5 (Laura cuenta del 1 al 3)».
 *  2. Cada nivel tiene UN solo dueño. Si uno escanea el nivel del otro: «Ese nivel lo cuenta Pedro»
 *     (409 `NIVEL_DE_OTRO`; el texto lo pone la pantalla).
 *  3. Cada dueño cierra sus niveles; el anaquel se cierra cuando todos sus niveles están cerrados.
 *  4. La segregación del segundo conteo vale para los dos: quien ayuda entra en `held_by`, y la
 *     segunda vuelta de ese anaquel nunca le cae (la misma regla de la cola, sin código nuevo).
 *  5. Si no queda ningún anaquel con 2+ niveles pendientes: la persona pasa a recontador y queda en
 *     `inventory_count_waiting_counter`, que lee «Atiende ahora» del supervisor.
 *
 * ── El modelo de dueños, en una línea ───────────────────────────────────────────────────────
 * `inventory_count_level_owner` sólo tiene filas para los niveles que la cola CEDIÓ. Un nivel sin
 * fila es de **quien tiene el anaquel** (`rack_state.holder_id`), como hasta hoy. Así un anaquel que
 * nunca se partió no cambia en nada, y si el supervisor libera al dueño, quien lo retome hereda sus
 * niveles sin que nadie reescriba filas.
 *
 * Cuando el dueño del anaquel termina su parte y su ayudante sigue contando, el anaquel PASA al
 * ayudante (`holder_id`): la dueña recibe su siguiente anaquel y el ayudante, al terminar, cierra el
 * anaquel entero por el camino normal de «Terminé» (con la compuerta de niveles de H intacta).
 *
 * ⛔ Lo que este archivo NO decide: qué es «visitado» (lo decide `nivelesVisitados` de H, con el
 * pliegue de F) ni la regla de cierre de un nivel (la de `faltaParaCerrar`). Se reusan, no se copian.
 */

/** Código estable del 409: el nivel lo cuenta otra persona. La pantalla pone «Ese nivel lo cuenta {nombre}». */
export const NIVEL_DE_OTRO = 'NIVEL_DE_OTRO';

/** Lo mínimo de un nivel: su ubicación, su etiqueta y su número. */
export interface NivelMin {
  bin_id: string;
  code: string;
  nivel: number | null;
}

/** Una persona, con el nombre que la pantalla le dice a la otra. */
export interface Persona {
  user_id: string;
  nombre: string;
}

/** Una fila de `inventory_count_level_owner`, como la leen las reglas. */
export interface FilaDeDueno {
  bin_id: string;
  owner_user_id: string;
  owner_nombre: string | null;
  given_by_user_id: string | null;
  since: string | Date;
  closed_at: string | Date | null;
}

/** Lo que la cola le entrega a quien ayuda. */
export interface AyudaPorNiveles {
  aisle_id: string;
  /** El anaquel (`TC06`). */
  code: string;
  /** La vuelta del anaquel; se manda como `capture_pass`. */
  pass: number;
  /** Los niveles que le tocan a quien ayuda (abiertos), en orden. */
  mis_niveles: NivelMin[];
  /** De quién salieron. */
  dueno: Persona;
  /** Los niveles que el dueño sigue teniendo (para «Laura cuenta del 1 al 3»). */
  niveles_del_dueno: NivelMin[];
  /** Desde cuándo (ISO). */
  desde: string;
  /** La tira completa del anaquel con el estado de cada nivel (contado · vacío · pendiente). */
  niveles: NivelDelRack[];
}

/** Lo que la persona que TIENE el anaquel sabe del reparto (para el aviso «Te ayuda Pedro…»). */
export interface RepartoDelAnaquel {
  /** `false` = el anaquel nunca se partió: todos sus niveles son de quien lo tiene. */
  partido: boolean;
  /** Los `bin_id` que son míos (abiertos o no). */
  mis_niveles: string[];
  /** Quiénes más tienen niveles de este anaquel, con los suyos. */
  otros: (Persona & { niveles: NivelMin[]; desde: string; cerrado: boolean })[];
}

/** Lo que cierra «Terminé» cuando el anaquel está partido y quedan niveles de otra persona. */
export interface CierreDeMiParte {
  aisle_id: string;
  pass: number;
  /** Mis niveles al cerrar: cuántos, cuántos contados, cuántos declarados vacíos. */
  niveles: { total: number; contados: number; vacios: number };
  /** Quiénes siguen contando en este anaquel, con sus niveles abiertos. */
  sigue_contando: (Persona & { niveles: NivelMin[] })[];
  /** Si yo tenía el anaquel, a quién pasó (sigue tomado a su nombre). */
  paso_a: Persona | null;
}

/** El resultado de pedir trabajo cuando no hay anaquel libre. */
export type ResultadoDeAyuda =
  | { estado: 'ayuda'; ayuda: AyudaPorNiveles; ya_era_tuya: boolean }
  | { estado: 'recontador'; motivo: string };

/** El texto que acompaña al recontador (decisión 22). */
export const SIN_NADA_QUE_REPARTIR =
  'Ya no quedan anaqueles por repartir: ve con tu supervisor por la lista de recuento';

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Reglas puras
// ─────────────────────────────────────────────────────────────────────────────────────────────

/** Orden de los niveles: por número (sin número al final) y luego por etiqueta. */
export function ordenarNiveles<T extends NivelMin>(niveles: readonly T[]): T[] {
  return [...niveles].sort((a, b) => {
    const na = a.nivel ?? Number.POSITIVE_INFINITY;
    const nb = b.nivel ?? Number.POSITIVE_INFINITY;
    return na !== nb ? na - nb : a.code.localeCompare(b.code);
  });
}

/**
 * ⭐ **La mitad superior de los pendientes.** Con menos de 2 no se parte (`null`). Quien ayuda se lleva
 * `floor(n/2)` —los de arriba—; el dueño se queda con la mitad mayor, porque ya está parado ahí y
 * cuenta de abajo hacia arriba.
 */
export function partirMitadSuperior<T extends NivelMin>(pendientes: readonly T[]): { cede: T[]; queda: T[] } | null {
  if (pendientes.length < 2) return null;
  const orden = ordenarNiveles(pendientes);
  const k = Math.floor(orden.length / 2);
  return { cede: orden.slice(orden.length - k), queda: orden.slice(0, orden.length - k) };
}

/** Un tramo: los niveles pendientes de UN dueño en UN anaquel. Es lo que se puede partir. */
export interface Tramo {
  rack_state_id: string;
  aisle_id: string;
  code: string;
  pass: number;
  walk_sequence: number | null;
  dueno: Persona;
  pendientes: NivelMin[];
}

/**
 * El dueño de cada nivel: su fila si la tiene; si no, quien tiene el anaquel. Sólo cuentan las filas
 * abiertas para «a quién le toca contarlo»; una fila cerrada sigue diciendo de quién fue.
 */
export function duenoDelNivel(binId: string, filas: readonly FilaDeDueno[], holder: string | null): string | null {
  const f = filas.find((x) => x.bin_id === binId);
  return f ? f.owner_user_id : holder;
}

/**
 * Los tramos de un anaquel: sus niveles PENDIENTES agrupados por dueño. Un nivel cuya fila ya se cerró
 * no es de nadie por contar (su dueño ya dijo «terminé»).
 */
export function tramosDelAnaquel(
  rack: { rack_state_id: string; aisle_id: string; code: string; pass: number; walk_sequence: number | null; holder: Persona | null },
  niveles: readonly NivelDelRack[],
  filas: readonly FilaDeDueno[],
): Tramo[] {
  const porDueno = new Map<string, { persona: Persona; pendientes: NivelMin[] }>();
  for (const n of niveles) {
    if (n.estado !== 'pendiente') continue;
    const fila = filas.find((x) => x.bin_id === n.bin_id);
    if (fila?.closed_at) continue;
    const persona: Persona | null = fila
      ? { user_id: fila.owner_user_id, nombre: fila.owner_nombre ?? '—' }
      : rack.holder;
    if (!persona) continue;
    const g = porDueno.get(persona.user_id) ?? { persona, pendientes: [] };
    g.pendientes.push({ bin_id: n.bin_id, code: n.code, nivel: n.nivel });
    porDueno.set(persona.user_id, g);
  }
  return [...porDueno.values()].map((g) => ({
    rack_state_id: rack.rack_state_id,
    aisle_id: rack.aisle_id,
    code: rack.code,
    pass: rack.pass,
    walk_sequence: rack.walk_sequence,
    dueno: g.persona,
    pendientes: ordenarNiveles(g.pendientes),
  }));
}

/**
 * ⭐ **El tramo que se parte**: el de más niveles pendientes (mínimo 2), nunca uno propio. Desempate:
 * la vuelta más baja, luego el orden de recorrido, luego la etiqueta (estable).
 */
export function elegirTramo(tramos: readonly Tramo[], uid: string): Tramo | null {
  const ok = tramos.filter((t) => t.pendientes.length >= 2 && t.dueno.user_id !== uid);
  ok.sort(
    (a, b) =>
      b.pendientes.length - a.pendientes.length ||
      a.pass - b.pass ||
      (a.walk_sequence ?? Number.POSITIVE_INFINITY) - (b.walk_sequence ?? Number.POSITIVE_INFINITY) ||
      a.code.localeCompare(b.code),
  );
  return ok[0] ?? null;
}

/**
 * ⛔ **¿Ese nivel lo cuenta otra persona?** Puro. Un anaquel sin filas no está partido: no se restringe
 * nada aquí (quién puede capturar en el anaquel lo decide `validarNivelDeLaCaptura` de H). Partido: el
 * dueño es su fila o, sin fila, quien tiene el anaquel; si no soy yo, es de otro.
 */
export function nivelEsDeOtroPuro(
  binId: string,
  filas: readonly FilaDeDueno[],
  holder: string | null,
  uid: string,
): string | null {
  if (!filas.length) return null;
  const dueno = duenoDelNivel(binId, filas, holder);
  return dueno && dueno !== uid ? dueno : null;
}

/** Los niveles que ESTA persona tiene que cerrar en el anaquel (abiertos y suyos). Puro. */
export function nivelesPorCerrarPuro<T extends NivelMin>(
  niveles: readonly T[],
  filas: readonly FilaDeDueno[],
  holder: string | null,
  uid: string,
): T[] {
  return niveles.filter((n) => {
    const f = filas.find((x) => x.bin_id === n.bin_id);
    return f ? f.owner_user_id === uid && !f.closed_at : holder === uid;
  });
}

const iso = (v: string | Date): string => (v instanceof Date ? v.toISOString() : new Date(v).toISOString());

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Lecturas y escrituras (dentro de la transacción de quien llama)
// ─────────────────────────────────────────────────────────────────────────────────────────────

/**
 * `true` si la migración `20261202071719` está aplicada. Sin ella la ayuda NO ocurre y la cola se
 * comporta como antes (nunca un 500): se avisa en el log de quien llama.
 */
export async function ayudaPorNivelesLista(trx: Knex | Knex.Transaction): Promise<boolean> {
  const { rows } = await trx.raw(
    `SELECT to_regclass('commercial.inventory_count_level_owner') IS NOT NULL
        AND to_regclass('commercial.inventory_count_waiting_counter') IS NOT NULL AS ok`,
  );
  return (rows as { ok: boolean }[])[0]?.ok === true;
}

/** Las filas de dueño de UN anaquel y UNA vuelta, con el nombre de cada dueño. */
export async function leerDuenos(
  trx: Knex | Knex.Transaction,
  countId: string,
  aisleId: string,
  pass: number,
): Promise<FilaDeDueno[]> {
  const { rows } = await trx.raw(
    `SELECT o.bin_id, o.owner_user_id, COALESCE(u.nombre, u.username) AS owner_nombre,
            o.given_by_user_id, o.since, o.closed_at
       FROM commercial.inventory_count_level_owner o
       LEFT JOIN identity.users u ON u.id = o.owner_user_id
      WHERE o.count_id = ? AND o.aisle_id = ?::uuid AND o.pass = ?
      ORDER BY o.since, o.bin_id`,
    [countId, aisleId, pass],
  );
  return rows as FilaDeDueno[];
}

async function nombreDe(trx: Knex | Knex.Transaction, uid: string | null): Promise<Persona | null> {
  if (!uid) return null;
  const u = (await trx('identity.users').where({ id: uid }).first('nombre', 'username')) as
    | { nombre: string | null; username: string | null }
    | undefined;
  return { user_id: uid, nombre: u?.nombre || u?.username || '—' };
}

interface FilaDeAnaquelTomado {
  rack_state_id: string;
  aisle_id: string;
  pass: number | string;
  holder_id: string | null;
  holder_nombre: string | null;
  code: string | null;
  walk_sequence: number | string | null;
  status: string;
}

function rackDeFila(r: FilaDeAnaquelTomado): Parameters<typeof tramosDelAnaquel>[0] {
  return {
    rack_state_id: r.rack_state_id,
    aisle_id: r.aisle_id,
    code: r.code ?? '—',
    pass: Number(r.pass),
    walk_sequence: r.walk_sequence == null ? null : Number(r.walk_sequence),
    holder: r.holder_id ? { user_id: r.holder_id, nombre: r.holder_nombre ?? '—' } : null,
  };
}

const SELECT_ANAQUEL = `
  SELECT s.id AS rack_state_id, s.aisle_id, s.pass, s.holder_id, s.status,
         COALESCE(u.nombre, u.username) AS holder_nombre, a.code, a.walk_sequence
    FROM commercial.inventory_count_rack_state s
    JOIN commercial.v_warehouse_racks a ON a.id = s.aisle_id
    LEFT JOIN identity.users u ON u.id = s.holder_id`;

/** Los niveles que tiene una persona en un anaquel (su fila o, sin fila, si tiene el anaquel). */
function nivelesDe(niveles: readonly NivelDelRack[], filas: readonly FilaDeDueno[], holder: string | null, uid: string): NivelMin[] {
  return niveles
    .filter((n) => duenoDelNivel(n.bin_id, filas, holder) === uid)
    .map((n) => ({ bin_id: n.bin_id, code: n.code, nivel: n.nivel }));
}

/** Arma la ayuda de `uid` en un anaquel, leyendo el estado fresco. `null` si ya no tiene niveles abiertos ahí. */
async function armarAyuda(
  trx: Knex | Knex.Transaction,
  countId: string,
  rack: FilaDeAnaquelTomado,
  uid: string,
): Promise<AyudaPorNiveles | null> {
  const pass = Number(rack.pass);
  const filas = await leerDuenos(trx, countId, rack.aisle_id, pass);
  const mias = filas.filter((f) => f.owner_user_id === uid && !f.closed_at);
  if (!mias.length) return null;
  const niveles = await nivelesConEstado(trx, countId, rack.aisle_id, pass);
  const deQuien = mias[0].given_by_user_id ?? rack.holder_id;
  const dueno = (await nombreDe(trx, deQuien)) ?? { user_id: '', nombre: '—' };
  const set = new Set(mias.map((f) => f.bin_id));
  return {
    aisle_id: rack.aisle_id,
    code: rack.code ?? '—',
    pass,
    mis_niveles: ordenarNiveles(niveles.filter((n) => set.has(n.bin_id)).map((n) => ({ bin_id: n.bin_id, code: n.code, nivel: n.nivel }))),
    dueno,
    niveles_del_dueno: deQuien ? ordenarNiveles(nivelesDe(niveles, filas, rack.holder_id, deQuien)) : [],
    desde: iso(mias.reduce((m, f) => (new Date(f.since) > new Date(m) ? f.since : m), mias[0].since)),
    niveles,
  };
}

/**
 * La ayuda ABIERTA de esta persona: niveles suyos sin cerrar en un anaquel que no tiene ella y que no
 * se ha cerrado. `null` si no tiene. Es lo que hace idempotente «Dame el siguiente».
 */
export async function ayudaAbiertaDe(
  trx: Knex | Knex.Transaction,
  countId: string,
  uid: string,
): Promise<AyudaPorNiveles | null> {
  const { rows } = await trx.raw(
    `${SELECT_ANAQUEL}
      WHERE s.count_id = ? AND s.status <> 'done'
        AND s.holder_id IS DISTINCT FROM ?::uuid
        AND EXISTS (SELECT 1 FROM commercial.inventory_count_level_owner o
                     WHERE o.count_id = s.count_id AND o.aisle_id = s.aisle_id AND o.pass = s.pass
                       AND o.owner_user_id = ?::uuid AND o.closed_at IS NULL)
      ORDER BY s.pass, a.walk_sequence NULLS LAST, a.code
      LIMIT 1`,
    [countId, uid, uid],
  );
  const r = (rows as FilaDeAnaquelTomado[])[0];
  return r ? armarAyuda(trx, countId, r, uid) : null;
}

/**
 * ⭐⭐ **Asigna la ayuda** (o manda a recontador). Se llama cuando la cola no tiene anaquel libre para
 * esta persona. Idempotente: si ya tiene ayuda abierta, devuelve ésa.
 *
 * La carrera (dos personas libres a la vez sobre el mismo anaquel) se resuelve en la base: se elige
 * leyendo, y se parte sólo con la fila del anaquel bloqueada (`FOR UPDATE SKIP LOCKED`), releyendo
 * el estado con el candado puesto. Si otro ya la tiene, se pasa al siguiente candidato. «Terminé» del
 * dueño hace UPDATE sobre la misma fila: tampoco se cruza con un reparto a medias.
 */
export async function asignarAyudaPorNiveles(
  trx: Knex.Transaction,
  countId: string,
  uid: string,
  /** `[ICR.8E.8]` Sólo en este anaquel (lo decidió el supervisor). Si ahí no hay qué partir, no se busca otro ni se anota espera. */
  soloAnaquel?: string,
): Promise<ResultadoDeAyuda> {
  // El mismo candado por persona que `takeNext` (reentrante en la misma transacción).
  await trx.raw(`SELECT pg_advisory_xact_lock(hashtext(?))`, [`icr-m8-rack:${countId}:${uid}`]);

  const abierta = await ayudaAbiertaDe(trx, countId, uid);
  if (abierta) return { estado: 'ayuda', ayuda: abierta, ya_era_tuya: true };

  // Candidatos: anaqueles tomados por OTRA persona, con rack real, donde esta persona no contó una
  // vuelta anterior (la segregación del segundo conteo vale para quien ayuda).
  // ⭐ `[ICR.PB.2]` Y que no tengan un nivel reservado a otros: la ayuda en la bodega reservada sólo la da otra
  // persona con esa reserva.
  const reserva = condicionDeReserva('wbr', await leerReserva(trx, countId, uid));
  const { rows } = await trx.raw(
    `${SELECT_ANAQUEL}
      WHERE s.count_id = ? AND s.status = 'taken' AND s.aisle_id IS NOT NULL
        AND s.holder_id IS NOT NULL AND s.holder_id <> ?::uuid
        AND NOT EXISTS (
              SELECT 1 FROM commercial.inventory_count_rack_state p
               WHERE p.count_id = s.count_id AND p.aisle_id = s.aisle_id
                 AND p.pass < s.pass AND ?::uuid = ANY(p.held_by))
        AND NOT EXISTS (
              SELECT 1 FROM commercial.warehouse_bins wbr
               WHERE wbr.id = s.aisle_id AND NOT ${reserva.sql})
        -- [ICR.13+13.DOS] Un anaquel nunca con más de dos personas: el dueño y UN ayudante. En Yurécuaro la
        -- ayuda partió la parte del ayudante otra vez y llegó a mandar a 4 personas al mismo anaquel (Edgar, 2026-12-08).
        AND NOT EXISTS (
              SELECT 1 FROM commercial.inventory_count_level_owner o
               WHERE o.count_id = s.count_id AND o.aisle_id = s.aisle_id AND o.pass = s.pass
                 AND o.closed_at IS NULL AND o.owner_user_id <> s.holder_id)`,
    [countId, uid, uid, ...reserva.bindings],
  );
  const candidatos = (rows as FilaDeAnaquelTomado[]).filter((r) => !soloAnaquel || r.aisle_id === soloAnaquel);

  const tramos: Tramo[] = [];
  for (const r of candidatos) {
    const niveles = await nivelesConEstado(trx, countId, r.aisle_id, Number(r.pass));
    if (niveles.length < 2) continue;
    tramos.push(...tramosDelAnaquel(rackDeFila(r), niveles, await leerDuenos(trx, countId, r.aisle_id, Number(r.pass))));
  }

  const intentados = new Set<string>();
  for (;;) {
    const t = elegirTramo(tramos.filter((x) => !intentados.has(`${x.rack_state_id}|${x.dueno.user_id}`)), uid);
    if (!t) break;
    intentados.add(`${t.rack_state_id}|${t.dueno.user_id}`);

    const { rows: bloqueada } = await trx.raw(
      `SELECT id FROM commercial.inventory_count_rack_state
        WHERE id = ? AND status = 'taken' FOR UPDATE SKIP LOCKED`,
      [t.rack_state_id],
    );
    if (!(bloqueada as unknown[]).length) continue;

    // Con el candado puesto, el estado fresco: alguien pudo contar o cerrar mientras se elegía.
    const { rows: fresca } = await trx.raw(`${SELECT_ANAQUEL} WHERE s.id = ?
            -- [ICR.13+13.DOS] Un anaquel nunca con más de dos personas: el dueño y UN ayudante. En Yurécuaro la
            -- ayuda partió la parte del ayudante otra vez y llegó a mandar a 4 personas al mismo anaquel (Edgar, 2026-12-08).
            AND NOT EXISTS (
                  SELECT 1 FROM commercial.inventory_count_level_owner o
                   WHERE o.count_id = s.count_id AND o.aisle_id = s.aisle_id AND o.pass = s.pass
                     AND o.closed_at IS NULL AND o.owner_user_id <> s.holder_id)`, [t.rack_state_id]);
    const r = (fresca as FilaDeAnaquelTomado[])[0];
    if (!r || r.status !== 'taken' || !r.holder_id || r.holder_id === uid) continue;
    const pass = Number(r.pass);
    const niveles = await nivelesConEstado(trx, countId, r.aisle_id, pass);
    const tramo = tramosDelAnaquel(rackDeFila(r), niveles, await leerDuenos(trx, countId, r.aisle_id, pass)).find(
      (x) => x.dueno.user_id === t.dueno.user_id,
    );
    const parte = tramo ? partirMitadSuperior(tramo.pendientes) : null;
    if (!tramo || !parte) continue;

    for (const n of parte.cede) {
      await trx.raw(
        `INSERT INTO commercial.inventory_count_level_owner
           (tenant_id, count_id, pass, aisle_id, bin_id, owner_user_id, given_by_user_id, since, created_by, updated_by)
         VALUES (public.current_tenant_id(), ?, ?, ?::uuid, ?::uuid, ?::uuid, ?::uuid, now(), ?::uuid, ?::uuid)
         ON CONFLICT (tenant_id, count_id, bin_id, pass)
         DO UPDATE SET owner_user_id = EXCLUDED.owner_user_id, given_by_user_id = EXCLUDED.given_by_user_id,
                       since = now(), closed_at = NULL, closed_by = NULL,
                       updated_at = now(), updated_by = EXCLUDED.updated_by`,
        [countId, pass, r.aisle_id, n.bin_id, uid, tramo.dueno.user_id, uid, uid],
      );
    }
    // Quien ayuda entra en `held_by`: puede capturar ahí (`validarNivelDeLaCaptura`) y la segunda
    // vuelta de este anaquel ya no le cae. El dueño NO cambia.
    await trx.raw(
      `UPDATE commercial.inventory_count_rack_state
          SET held_by = CASE WHEN ?::uuid = ANY(held_by) THEN held_by ELSE array_append(held_by, ?::uuid) END,
              updated_at = now(), updated_by = ?::uuid
        WHERE id = ?`,
      [uid, uid, uid, r.rack_state_id],
    );
    const ayuda = await armarAyuda(trx, countId, r, uid);
    if (ayuda) return { estado: 'ayuda', ayuda, ya_era_tuya: false };
  }

  if (soloAnaquel) return { estado: 'recontador', motivo: SIN_NADA_QUE_REPARTIR };
  // Nada que partir: pasa a recontador, y el supervisor lo ve en «Atiende ahora».
  await trx.raw(
    `INSERT INTO commercial.inventory_count_waiting_counter
       (tenant_id, count_id, user_id, since, last_seen_at, created_by, updated_by)
     VALUES (public.current_tenant_id(), ?, ?::uuid, now(), now(), ?::uuid, ?::uuid)
     ON CONFLICT (tenant_id, count_id, user_id)
     DO UPDATE SET last_seen_at = now(), updated_at = now(), updated_by = EXCLUDED.updated_by`,
    [countId, uid, uid, uid],
  );
  return { estado: 'recontador', motivo: SIN_NADA_QUE_REPARTIR };
}

/**
 * ⛔ **¿Ese nivel lo cuenta otra persona?** Para `submitCount` (con `bin_id`). Devuelve el dueño, o
 * `null` si es mío o el anaquel no está partido.
 */
export async function nivelEsDeOtro(
  trx: Knex | Knex.Transaction,
  p: { countId: string; aisleId: string; binId: string; pass: number; uid: string },
): Promise<(Persona & { desde?: string | Date | null }) | null> {
  const filas = await leerDuenos(trx, p.countId, p.aisleId, p.pass);
  if (!filas.length) return null;
  const st = (await trx('commercial.inventory_count_rack_state')
    .where({ count_id: p.countId, aisle_id: p.aisleId, pass: p.pass })
    .first('holder_id')) as { holder_id: string | null } | undefined;
  const otro = nivelEsDeOtroPuro(p.binId, filas, st?.holder_id ?? null, p.uid);
  if (!otro) return null;
  const f = filas.find((x) => x.bin_id === p.binId);
  return f ? { user_id: f.owner_user_id, nombre: f.owner_nombre ?? '—', desde: f.since } : nombreDe(trx, otro);
}

/**
 * ⭐ `[ICR.8E.4]` ¿Se anotó antes de que el nivel pasara a otra persona? En 8 Esquinas 15 capturas buenas se rechazaron
 * porque subieron después del cambio. Sin hora del teléfono, o sin saber desde cuándo es del otro, no se supone: `false`. Puro.
 */
export function anotadaAntesDelCambio(capturada: unknown, desde: string | Date | null | undefined): boolean {
  if (typeof capturada !== 'string' || !capturada || !desde) return false;
  const c = Date.parse(capturada);
  const d = new Date(desde).getTime();
  return Number.isFinite(c) && Number.isFinite(d) && c < d;
}

/** El cuerpo del 409 `NIVEL_DE_OTRO` (la pantalla escribe «Ese nivel lo cuenta {dueno.nombre}»). */
export function rechazoNivelDeOtro(p: { binId: string; aisleId: string; pass: number; dueno: Persona }): ConflictException {
  return new ConflictException({
    statusCode: 409,
    error: 'Conflict',
    code: NIVEL_DE_OTRO,
    message: `Ese nivel lo cuenta ${p.dueno.nombre}.`,
    bin_id: p.binId,
    aisle_id: p.aisleId,
    pass: p.pass,
    dueno: { user_id: p.dueno.user_id, nombre: p.dueno.nombre },
  });
}

/**
 * Los niveles que ESTA persona tiene que cerrar en el anaquel, y quiénes más siguen abiertos. Sin
 * partir: todos los niveles son de quien tiene el anaquel.
 */
export async function nivelesPorCerrarDeEstaPersona(
  trx: Knex | Knex.Transaction,
  p: { countId: string; aisleId: string; pass: number; uid: string },
): Promise<{ partido: boolean; mios: NivelDelRack[]; otros_abiertos: (Persona & { niveles: NivelMin[]; since: string })[]; holder: string | null }> {
  const filas = await leerDuenos(trx, p.countId, p.aisleId, p.pass);
  const niveles = await nivelesConEstado(trx, p.countId, p.aisleId, p.pass);
  const st = (await trx('commercial.inventory_count_rack_state')
    .where({ count_id: p.countId, aisle_id: p.aisleId, pass: p.pass })
    .first('holder_id')) as { holder_id: string | null } | undefined;
  const holder = st?.holder_id ?? null;
  const otros = new Map<string, Persona & { niveles: NivelMin[]; since: string }>();
  for (const f of filas) {
    if (f.closed_at || f.owner_user_id === p.uid) continue;
    const n = niveles.find((x) => x.bin_id === f.bin_id);
    const g = otros.get(f.owner_user_id) ?? { user_id: f.owner_user_id, nombre: f.owner_nombre ?? '—', niveles: [], since: iso(f.since) };
    if (n) g.niveles.push({ bin_id: n.bin_id, code: n.code, nivel: n.nivel });
    if (iso(f.since) < g.since) g.since = iso(f.since);
    otros.set(f.owner_user_id, g);
  }
  return {
    partido: filas.length > 0,
    mios: nivelesPorCerrarPuro(niveles, filas, holder, p.uid),
    otros_abiertos: [...otros.values()].map((o) => ({ ...o, niveles: ordenarNiveles(o.niveles) })),
    holder,
  };
}

/**
 * El reparto de un anaquel visto por `uid` (lo publica la cola junto al anaquel). Sirve a la dueña
 * («Te ayuda Pedro con los niveles 4 y 5») y a quien ayuda.
 */
export async function repartoDelAnaquel(
  trx: Knex | Knex.Transaction,
  countId: string,
  aisleId: string | null,
  pass: number,
  uid: string,
): Promise<RepartoDelAnaquel> {
  if (!aisleId) return { partido: false, mis_niveles: [], otros: [] };
  const filas = await leerDuenos(trx, countId, aisleId, pass);
  if (!filas.length) return { partido: false, mis_niveles: [], otros: [] };
  const niveles = await nivelesConEstado(trx, countId, aisleId, pass);
  const st = (await trx('commercial.inventory_count_rack_state')
    .where({ count_id: countId, aisle_id: aisleId, pass })
    .first('holder_id')) as { holder_id: string | null } | undefined;
  const holder = st?.holder_id ?? null;
  const mios = nivelesDe(niveles, filas, holder, uid).map((n) => n.bin_id);
  const otros = new Map<string, Persona & { niveles: NivelMin[]; desde: string; cerrado: boolean }>();
  for (const f of filas) {
    if (f.owner_user_id === uid) continue;
    const n = niveles.find((x) => x.bin_id === f.bin_id);
    const g = otros.get(f.owner_user_id) ?? { user_id: f.owner_user_id, nombre: f.owner_nombre ?? '—', niveles: [], desde: iso(f.since), cerrado: true };
    if (n) g.niveles.push({ bin_id: n.bin_id, code: n.code, nivel: n.nivel });
    if (!f.closed_at) g.cerrado = false;
    otros.set(f.owner_user_id, g);
  }
  // Quien tiene el anaquel también es «otro» para quien ayuda (sus niveles son los que no tienen fila).
  if (holder && holder !== uid && !otros.has(holder)) {
    const delHolder = nivelesDe(niveles, filas, holder, holder);
    const p = await nombreDe(trx, holder);
    if (p && delHolder.length) otros.set(holder, { ...p, niveles: delHolder, desde: '', cerrado: false });
  }
  return { partido: true, mis_niveles: mios, otros: [...otros.values()].map((o) => ({ ...o, niveles: ordenarNiveles(o.niveles) })) };
}

/**
 * ⭐⭐ **«Terminé» en un anaquel partido: cada dueño cierra los suyos.** Se llama al principio de
 * `finish`, dentro de su transacción.
 *
 *  · Anaquel sin partir, o soy quien lo tiene y nadie más tiene niveles abiertos → `{ sigue: true }`:
 *    `finish` cierra el anaquel entero por su camino normal (con la compuerta de niveles de H).
 *  · Ayudo (no tengo el anaquel) → cierro MIS niveles: cada uno contado o declarado vacío ahora; si
 *    falta alguno, 409 `NIVELES_SIN_DECLARAR` con la lista (sólo los míos).
 *  · Tengo el anaquel y alguien más sigue → cierro los míos y el anaquel PASA a quien sigue (sigue
 *    tomado a su nombre). Yo recibo mi siguiente.
 *
 * `vacio: true` en un anaquel partido = «mi parte está vacía»: se declaran vacíos mis niveles sin
 * captura (con captura, 409 `NIVEL_VACIO_CON_CAPTURAS` como siempre).
 */
export async function cerrarMiParte(
  trx: Knex.Transaction,
  p: { countId: string; uid: string; aisleId?: string | null; declaradosAhora?: ReadonlySet<string>; vacio: boolean },
): Promise<{ sigue: true } | { sigue: false; cerrado: CierreDeMiParte }> {
  if (!(await ayudaPorNivelesLista(trx))) return { sigue: true };

  const filtroRack = p.aisleId ? `AND s.aisle_id = ?::uuid` : '';
  const args = p.aisleId ? [p.aisleId] : [];
  // ¿Tengo un anaquel tomado? ¿O niveles abiertos en el de otro?
  const { rows: tengo } = await trx.raw(
    `${SELECT_ANAQUEL} WHERE s.count_id = ? AND s.status = 'taken' AND s.holder_id = ?::uuid AND s.aisle_id IS NOT NULL ${filtroRack} LIMIT 1`,
    [p.countId, p.uid, ...args],
  );
  let rack = (tengo as FilaDeAnaquelTomado[])[0];
  const soyElDueno = !!rack;
  if (!rack) {
    const { rows: ayudo } = await trx.raw(
      `${SELECT_ANAQUEL}
        WHERE s.count_id = ? AND s.status <> 'done' ${filtroRack}
          AND EXISTS (SELECT 1 FROM commercial.inventory_count_level_owner o
                       WHERE o.count_id = s.count_id AND o.aisle_id = s.aisle_id AND o.pass = s.pass
                         AND o.owner_user_id = ?::uuid AND o.closed_at IS NULL)
        ORDER BY s.pass LIMIT 1`,
      [p.countId, ...args, p.uid],
    );
    rack = (ayudo as FilaDeAnaquelTomado[])[0];
    if (!rack) return { sigue: true }; // ni dueño ni ayudante: `finish` da su 409 de siempre.
  }
  const pass = Number(rack.pass);
  const filas = await leerDuenos(trx, p.countId, rack.aisle_id, pass);
  if (!filas.length) return { sigue: true };

  const por = await nivelesPorCerrarDeEstaPersona(trx, { countId: p.countId, aisleId: rack.aisle_id, pass, uid: p.uid });
  if (soyElDueno && !por.otros_abiertos.length) {
    await cerrarFilas(trx, p.countId, rack.aisle_id, pass, p.uid);
    return { sigue: true };
  }

  // Cerrar MIS niveles.
  const visitados = await nivelesVisitados(trx, p.countId, rack.aisle_id, pass);
  const yaVacios = await nivelesDeclaradosVacios(trx, p.countId, rack.aisle_id, pass);
  const mios = por.mios.map((n) => ({ bin_id: n.bin_id, code: n.code, nivel: n.nivel }));
  const misIds = new Set(mios.map((n) => n.bin_id));
  const ahora = new Set<string>(p.declaradosAhora ?? []);
  if (p.vacio) for (const n of mios) if (!visitados.has(n.bin_id) && !yaVacios.has(n.bin_id)) ahora.add(n.bin_id);
  for (const b of ahora) {
    if (misIds.has(b)) continue;
    const dueno = await nivelEsDeOtro(trx, { countId: p.countId, aisleId: rack.aisle_id, binId: b, pass, uid: p.uid });
    if (dueno) throw rechazoNivelDeOtro({ binId: b, aisleId: rack.aisle_id, pass, dueno });
    throw new BadRequestException('niveles_vacios trae ubicaciones que no son niveles tuyos de este anaquel.');
  }
  const { pendientes, contradicen } = faltaParaCerrar(mios, visitados, yaVacios, ahora);
  if (contradicen.length)
    throw new ConflictException({
      statusCode: 409, error: 'Conflict', code: NIVEL_VACIO_CON_CAPTURAS,
      message: `${contradicen.map((n) => n.code).join(', ')} ya tiene capturas en esta vuelta: no está vacío.`,
      aisle_id: rack.aisle_id, pass, niveles: contradicen,
    });
  if (pendientes.length)
    throw new ConflictException({
      statusCode: 409, error: 'Conflict', code: NIVELES_SIN_DECLARAR,
      message: `Faltan niveles por contar o declarar vacíos: ${pendientes.map((n) => n.code).join(', ')}.`,
      aisle_id: rack.aisle_id, pass, niveles: pendientes,
    });
  for (const binId of ahora) {
    if (yaVacios.has(binId)) continue;
    // La misma escritura que hace `finish` con los vacíos del rack entero (`[ICR.Z1.3]`).
    await trx.raw(
      `INSERT INTO commercial.inventory_count_level_state
         (tenant_id, count_id, aisle_id, pass, bin_id, empty, declared_by, declared_at, created_by, updated_by)
       VALUES (public.current_tenant_id(), ?, ?::uuid, ?, ?::uuid, true, ?::uuid, now(), ?::uuid, ?::uuid)
       ON CONFLICT (tenant_id, count_id, bin_id, pass)
       DO UPDATE SET empty = true, declared_by = EXCLUDED.declared_by, declared_at = now(),
                     updated_at = now(), updated_by = EXCLUDED.updated_by`,
      [p.countId, rack.aisle_id, pass, binId, p.uid, p.uid, p.uid],
    );
  }
  await cerrarFilas(trx, p.countId, rack.aisle_id, pass, p.uid);

  // Quiénes siguen: si tengo el anaquel, los que tienen filas abiertas; si ayudo, además quien lo
  // tiene (sus niveles son los que no tienen fila).
  const sigueContando: (Persona & { niveles: NivelMin[] })[] = soyElDueno
    ? por.otros_abiertos.map(({ user_id, nombre, niveles }) => ({ user_id, nombre, niveles }))
    : (await repartoDelAnaquel(trx, p.countId, rack.aisle_id, pass, p.uid)).otros
        .filter((o) => !o.cerrado)
        .map(({ user_id, nombre, niveles }) => ({ user_id, nombre, niveles }));

  // Si yo tenía el anaquel, pasa a quien sigue (el de más antigüedad). Sigue tomado: no se cierra.
  let pasoA: Persona | null = null;
  if (soyElDueno) {
    const sig = [...por.otros_abiertos].sort((a, b) => a.since.localeCompare(b.since))[0];
    await trx.raw(
      `UPDATE commercial.inventory_count_rack_state
          SET holder_id = ?::uuid, updated_at = now(), updated_by = ?::uuid
        WHERE id = ? AND status = 'taken' AND holder_id = ?::uuid`,
      [sig.user_id, p.uid, rack.rack_state_id, p.uid],
    );
    pasoA = { user_id: sig.user_id, nombre: sig.nombre };
  }
  const vaciosFinal = new Set([...yaVacios, ...ahora]);
  return {
    sigue: false,
    cerrado: {
      aisle_id: rack.aisle_id,
      pass,
      niveles: {
        total: mios.length,
        contados: mios.filter((n) => visitados.has(n.bin_id)).length,
        vacios: mios.filter((n) => !visitados.has(n.bin_id) && vaciosFinal.has(n.bin_id)).length,
      },
      sigue_contando: sigueContando,
      paso_a: pasoA,
    },
  };
}

async function cerrarFilas(trx: Knex.Transaction, countId: string, aisleId: string, pass: number, uid: string): Promise<void> {
  await trx.raw(
    `UPDATE commercial.inventory_count_level_owner
        SET closed_at = now(), closed_by = ?::uuid, updated_at = now(), updated_by = ?::uuid
      WHERE count_id = ? AND aisle_id = ?::uuid AND pass = ? AND owner_user_id = ?::uuid AND closed_at IS NULL`,
    [uid, uid, countId, aisleId, pass, uid],
  );
}

/** Una persona que pasó a recontador, como la ve «Atiende ahora». */
export interface PersonaEnEspera extends Persona {
  desde: string;
  ultima_vez: string;
}

/**
 * Quiénes están esperando recuento: pidieron trabajo y no había qué partir, y desde entonces no
 * tienen anaquel ni niveles abiertos (se deriva al leer: nadie tiene que «resolverlo» a mano).
 */
export async function personasEnEspera(trx: Knex | Knex.Transaction, countId: string): Promise<PersonaEnEspera[]> {
  const { rows } = await trx.raw(
    `SELECT w.user_id, COALESCE(u.nombre, u.username, '—') AS nombre, w.since AS desde, w.last_seen_at AS ultima_vez
       FROM commercial.inventory_count_waiting_counter w
       LEFT JOIN identity.users u ON u.id = w.user_id
      WHERE w.count_id = ?
        AND NOT EXISTS (SELECT 1 FROM commercial.inventory_count_rack_state s
                         WHERE s.count_id = w.count_id AND s.status = 'taken' AND s.holder_id = w.user_id)
        AND NOT EXISTS (SELECT 1 FROM commercial.inventory_count_level_owner o
                         JOIN commercial.inventory_count_rack_state s
                           ON s.count_id = o.count_id AND s.aisle_id = o.aisle_id AND s.pass = o.pass AND s.status <> 'done'
                         WHERE o.count_id = w.count_id AND o.owner_user_id = w.user_id AND o.closed_at IS NULL)
      ORDER BY w.since`,
    [countId],
  );
  return (rows as { user_id: string; nombre: string; desde: string | Date; ultima_vez: string | Date }[]).map((r) => ({
    user_id: r.user_id,
    nombre: r.nombre,
    desde: iso(r.desde),
    ultima_vez: iso(r.ultima_vez),
  }));
}
