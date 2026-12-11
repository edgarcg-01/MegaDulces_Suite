'use strict';
/**
 * `[ALC.7.15]` — **La bandeja de pendientes de la ficha de cliente: «las nueve o ninguna» deja de ser
 * una frase.** Plan: `docs/IMPLEMENTACION/FASES/FASE_ALC_ANEXO_CONCENTRADOR_2026-12-03.md` §7.3 (I3)
 * y §7.6 (R2).
 *
 * ── Por qué existe ───────────────────────────────────────────────────────────────────────────
 * `kepler-cliente-sink` escribe **por servidor, en su propia transacción**, y no hay transacción
 * entre servidores (a propósito: Kepler son nueve bases separadas). Hoy, si la quinta base no
 * contesta, **cuatro ya quedaron escritas y nada registra que faltan cinco**. El invariante I3 no
 * lo sostiene ninguna pieza: lo sostiene un comentario.
 *
 * ── No se inventa el primitivo: se copia el que YA corre ─────────────────────────────────────
 * `finance.expense_request_kepler_attempts` (`[PGP.122.6]`, 991 intentos en prod al 2026-12-10)
 * resuelve exactamente esto para el vale de gasto: reclamo atómico antes de hablar con Kepler,
 * marca idempotente, bitácora por servidor, huérfano a los 10 min, escalera de reintentos. Esta
 * tabla usa **los mismos nombres de columna, los mismos estados y el mismo CHECK**, para que la
 * extracción a `libs/` (ADR-056, ley 9) sea mecánica y no una traducción.
 * ⚠️ **Deuda con nombre**: son dos tablas con la misma forma. Se unifican en `[ALC.7.16]`; NO se
 * generaliza la de `finance` en esta migración, porque tiene 991 filas vivas de Tesorería.
 *
 * ── La diferencia con el gasto, y por qué cambia el diseño ───────────────────────────────────
 * Un vale va a UN servidor; una ficha de cliente va a los NUEVE. Por eso el estado vigente por
 * servidor **no se materializa**: se deriva del log con `v_customer_kepler_pendientes` (ley 2, se
 * deriva o se extiende). Un servidor está pendiente si su último intento no es `escrito` ni
 * `ya_estaba`. Así no hay dos lugares que puedan discrepar.
 *
 * ⚠️ **Diez servidores se registran, nueve se exigen.** El sink intenta `SC` (el concentrador) y las
 * nueve sucursales. La bitácora admite los diez; la bandeja de pendientes recorre sólo las nueve,
 * porque desde `[ALC.7.1b]` el concentrador es opcional y su `omitida` no deja el alta incompleta.
 *
 * ── Lo medido antes (prod, sólo lectura, system_identifier 7688376744939610156, 2026-12-10) ──
 *  · 116 solicitudes · 98 `ligada` · 15 `cancelada` · 3 `lista_para_kepler`.
 *  · **0 con `kepler_write_started_at`**: el motor nunca se intentó, ni una vez.
 *  · Las 3 vivas YA existen en Kepler (RFC en `kdud.c10`): CINEPOLIS en 9 bases, SAFER JOURNEYS
 *    en 9, Instituto Cervantes en 8 — capturadas a mano. Por eso esta tabla nace VACÍA y eso es
 *    lo correcto: no hay nada pendiente porque nunca hubo nada que escribir.
 *  · `kepler_push_switch` tipo `cliente`: 9 renglones, los 9 encendidos, tope 10/día.
 *
 * Idempotente. No escribe en Kepler ni toca `finance`.
 *
 * @param { import("knex").Knex } knex
 */
const TAG = '[alc_7_15_bandeja_cliente]';
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const SOLICITUDES = 'customer_onboarding_requests';
const INTENTOS = 'customer_kepler_attempts';
const VISTA = 'v_customer_kepler_pendientes';
/**
 * Las nueve sucursales donde se FACTURA: son las que definen si la ficha está completa, y las
 * únicas que entran a la bandeja de pendientes.
 */
const SUCURSALES = ['00', '01', '02', '03', '04', '05', '06', '07', '08'];
/**
 * ⚠️ Los servidores que el sink INTENTA son DIEZ: `SERVIDORES_CLIENTE` lleva `SC` (el concentrador)
 * **primero**, y es el que decide si se sigue con el resto. La bitácora tiene que poder registrarlo
 * —si el CHECK lo rechaza, el INSERT revienta justo en el servidor que se intenta primero—, pero
 * `SC` **no** entra a los pendientes: desde `[ALC.7.1b]` el concentrador es opcional y un `omitida`
 * suyo NO impide que el alta esté completa (la ficha quedó en las nueve, que es donde se factura).
 * Por eso el CHECK admite diez y la vista recorre nueve, a propósito.
 */
const SERVIDORES = ['SC', ...SUCURSALES];
/** Idénticos a `finance.expense_proofs.kepler_request_status` (`[PGP.122.6]`): se unifican, no se traducen. */
const ESTADOS = ['pending', 'writing', 'written', 'seen_in_ods', 'retry', 'stuck', 'rejected_by_kepler', 'in_doubt', 'cancelled'];
/** Idénticos a `expense_request_kepler_attempts_result_ck`. */
const RESULTADOS = ['escrito', 'ya_estaba', 'apagado', 'rechazado', 'en_duda'];
const DISPAROS = ['alta', 'cron', 'reintento', 'cambio', 'baja'];
const lista = (xs) => xs.map((x) => `'${String(x).replace(/'/g, "''")}'`).join(',');

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  // ── 1. El estado de la escritura, en la solicitud ───────────────────────────────────────
  // `kepler_write_*` (lo que ya existe) es el intento AGREGADO. Esto es la máquina: qué sigue y cuándo.
  const columnas = [
    ['kepler_request_status', (t) => t.text('kepler_request_status')],
    ['kepler_request_mark', (t) => t.text('kepler_request_mark')],     // SUITE AC-<8>, la marca idempotente
    ['kepler_request_attempts', (t) => t.integer('kepler_request_attempts').notNullable().defaultTo(0)],
    ['kepler_request_next_at', (t) => t.timestamp('kepler_request_next_at', { useTz: true })],
    ['kepler_request_note', (t) => t.text('kepler_request_note')],
  ];
  for (const [col, def] of columnas) {
    if (!(await knex.schema.withSchema('commercial').hasColumn(SOLICITUDES, col))) {
      await knex.schema.withSchema('commercial').alterTable(SOLICITUDES, def);
    }
  }
  await knex.raw(`ALTER TABLE commercial.${SOLICITUDES} DROP CONSTRAINT IF EXISTS ${SOLICITUDES}_kepler_request_status_ck`);
  await knex.raw(`ALTER TABLE commercial.${SOLICITUDES} ADD CONSTRAINT ${SOLICITUDES}_kepler_request_status_ck
                    CHECK (kepler_request_status IS NULL OR kepler_request_status IN (${lista(ESTADOS)}))`);
  // La marca es única por tenant: es lo que hace que repetir no duplique (I4).
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_${SOLICITUDES}_marca_kepler
                    ON commercial.${SOLICITUDES} (tenant_id, kepler_request_mark) WHERE kepler_request_mark IS NOT NULL`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_${SOLICITUDES}_kepler_pendiente
                    ON commercial.${SOLICITUDES} (tenant_id, kepler_request_next_at)
                    WHERE kepler_request_status IN ('pending','retry','in_doubt')`);

  // ── 2. La bitácora por SERVIDOR (sólo inserción) ────────────────────────────────────────
  if (!(await knex.schema.withSchema('commercial').hasTable(INTENTOS))) {
    await knex.schema.withSchema('commercial').createTable(INTENTOS, (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      t.uuid('request_id').notNullable().references('id').inTable(`commercial.${SOLICITUDES}`);
      t.text('trigger').notNullable();           // alta | cron | reintento | cambio | baja
      t.text('server').notNullable();            // SC (concentrador) o la sucursal 00…08
      t.text('mark').notNullable();              // SUITE AC-<8>
      t.text('result').notNullable();            // escrito | ya_estaba | apagado | rechazado | en_duda
      t.text('kepler_code');                     // la clave que quedó (kdud.c2)
      t.boolean('retryable');
      t.text('note');
      t.jsonb('plan');                           // las casillas que se mandaron (sin credenciales)
      t.text('plan_hash');
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.text('created_by');
    });
  }
  await knex.raw(`ALTER TABLE commercial.${INTENTOS} DROP CONSTRAINT IF EXISTS ${INTENTOS}_result_ck`);
  await knex.raw(`ALTER TABLE commercial.${INTENTOS} ADD CONSTRAINT ${INTENTOS}_result_ck CHECK (result IN (${lista(RESULTADOS)}))`);
  await knex.raw(`ALTER TABLE commercial.${INTENTOS} DROP CONSTRAINT IF EXISTS ${INTENTOS}_trigger_ck`);
  await knex.raw(`ALTER TABLE commercial.${INTENTOS} ADD CONSTRAINT ${INTENTOS}_trigger_ck CHECK (trigger IN (${lista(DISPAROS)}))`);
  await knex.raw(`ALTER TABLE commercial.${INTENTOS} DROP CONSTRAINT IF EXISTS ${INTENTOS}_server_ck`);
  await knex.raw(`ALTER TABLE commercial.${INTENTOS} ADD CONSTRAINT ${INTENTOS}_server_ck CHECK (server IN (${lista(SERVIDORES)}))`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_${INTENTOS}_request ON commercial.${INTENTOS} (tenant_id, request_id, created_at DESC)`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_${INTENTOS}_servidor ON commercial.${INTENTOS} (tenant_id, request_id, server, created_at DESC)`);
  await knex.raw(`ALTER TABLE commercial.${INTENTOS} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE commercial.${INTENTOS} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS ${INTENTOS}_tenant ON commercial.${INTENTOS}`);
  await knex.raw(`CREATE POLICY ${INTENTOS}_tenant ON commercial.${INTENTOS} USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id())`);
  await knex.raw(`GRANT SELECT, INSERT ON commercial.${INTENTOS} TO app_runtime`);

  // ── 3. Los pendientes se DERIVAN, no se materializan (ley 2) ────────────────────────────
  // Una fila por (solicitud, servidor que todavía NO tiene la ficha). El servidor sin ningún
  // intento también aparece: «nunca se intentó» y «se intentó y falló» son los dos pendientes,
  // y el primero es el que hoy no ve nadie.
  // ⚠️ Una solicitud 'ligada' NO entra: su clave la puso una persona en Kepler, no es una
  // escritura a medias. Medido en el ensayo del 2026-12-10: incluirlas daba 909 pendientes
  // cuando lo pendiente son 27 (3 × 9) — 882 falsos, y una bandeja así no la mira nadie.
  // Sí entra si la Suite llegó a intentar algo: ahí la escritura pudo quedar partida.
  await knex.raw(`
    CREATE OR REPLACE VIEW commercial.${VISTA}
    WITH (security_invoker = true) AS
    WITH servidor AS (
      SELECT s.id AS request_id, s.tenant_id, s.folio_num, s.branch, s.status, s.kepler_request_status,
             s.kepler_request_mark, s.kepler_request_next_at, x.server
        FROM commercial.${SOLICITUDES} s
        CROSS JOIN unnest(ARRAY[${lista(SUCURSALES)}]) AS x(server)
       WHERE s.deleted_at IS NULL
         AND (s.status NOT IN ('ligada','cancelada')
              OR EXISTS (SELECT 1 FROM commercial.${INTENTOS} a2
                          WHERE a2.tenant_id = s.tenant_id AND a2.request_id = s.id))
    ), ultimo AS (
      SELECT DISTINCT ON (a.tenant_id, a.request_id, a.server)
             a.tenant_id, a.request_id, a.server, a.result, a.kepler_code, a.note, a.created_at
        FROM commercial.${INTENTOS} a
       ORDER BY a.tenant_id, a.request_id, a.server, a.created_at DESC
    )
    SELECT v.tenant_id, v.request_id, v.folio_num, v.branch, v.status,
           v.kepler_request_status, v.kepler_request_mark, v.kepler_request_next_at,
           v.server,
           u.result        AS ultimo_resultado,
           u.note          AS ultimo_motivo,
           u.created_at    AS ultimo_intento_at,
           (u.result IS NULL) AS nunca_intentado
      FROM servidor v
      LEFT JOIN ultimo u ON u.tenant_id = v.tenant_id AND u.request_id = v.request_id AND u.server = v.server
     WHERE u.result IS NULL OR u.result NOT IN ('escrito','ya_estaba')`);
  await knex.raw(`GRANT SELECT ON commercial.${VISTA} TO app_runtime`);

  // ── 4. Controles: una cifra que ya conozco, y una que no puede ser cualquier cosa ───────
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
  const { rows: [c] } = await knex.raw(`
    SELECT (SELECT count(*)::int FROM commercial.${INTENTOS}) AS intentos,
           (SELECT count(*)::int FROM commercial.${SOLICITUDES} WHERE deleted_at IS NULL AND status NOT IN ('ligada','cancelada')) AS en_vuelo,
           (SELECT count(*)::int FROM commercial.${VISTA}) AS pendientes,
           (SELECT count(DISTINCT request_id)::int FROM commercial.${VISTA}) AS solicitudes_pendientes`);
  if (c.intentos !== 0) throw new Error(`${TAG} la bitácora nace con ${c.intentos} intento(s) y se esperaban 0: alguien ya escribió aquí`);
  // Control del CHECK, con la respuesta ya conocida: 'SC' tiene que pasar y '77' tiene que rebotar.
  const admitidos = [...(await knex.raw(
    `SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE conrelid = 'commercial.${INTENTOS}'::regclass AND conname = '${INTENTOS}_server_ck'`
  )).rows[0].d.matchAll(/'([^']+)'::text/g)].map((m) => m[1]);
  for (const s of SERVIDORES) {
    if (!admitidos.includes(s)) throw new Error(`${TAG} el CHECK de servidor no admite '${s}', y el sink lo intenta: el INSERT de la bitácora reventaría ahí`);
  }
  if (admitidos.includes('77')) throw new Error(`${TAG} el CHECK admite un servidor inventado: no está restringiendo nada`);
  if (c.pendientes !== c.en_vuelo * SUCURSALES.length) {
    throw new Error(`${TAG} con la bitácora vacía los pendientes tienen que ser ${c.en_vuelo} × ${SUCURSALES.length} = ${c.en_vuelo * SUCURSALES.length}, y son ${c.pendientes}: la vista no está contando lo que dice`);
  }
  console.log(`  ${TAG} commercial.${INTENTOS} (bitácora por servidor) · ${columnas.length} columnas de estado en ${SOLICITUDES}`);
  console.log(`  ${TAG} commercial.${VISTA}: ${c.pendientes} pendiente(s) en ${c.solicitudes_pendientes} solicitud(es) en vuelo × ${SUCURSALES.length} servidores`);
  console.log(`  ${TAG} los ${c.pendientes} son TODOS 'nunca_intentado': el motor no ha escrito una sola vez (medido 2026-12-10)`);
};

/**
 * Deshace lo que hizo el `up`. La bitácora se conserva si ya tiene datos (regla 5): un intento
 * contra Kepler es el único rastro de quién escribió y cuándo, y Kepler no lo guarda.
 */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`DROP VIEW IF EXISTS commercial.${VISTA}`);
  await knex.raw(`DROP INDEX IF EXISTS commercial.ix_${SOLICITUDES}_kepler_pendiente`);
  await knex.raw(`DROP INDEX IF EXISTS commercial.ux_${SOLICITUDES}_marca_kepler`);
  await knex.raw(`ALTER TABLE commercial.${SOLICITUDES} DROP CONSTRAINT IF EXISTS ${SOLICITUDES}_kepler_request_status_ck`);
  const { rows: [n] } = await knex.raw(`SELECT count(*)::int n FROM commercial.${INTENTOS}`).catch(() => ({ rows: [{ n: 0 }] }));
  if (n.n === 0) await knex.raw(`DROP TABLE IF EXISTS commercial.${INTENTOS}`);
  else console.log(`  ${TAG} commercial.${INTENTOS} tiene ${n.n} renglón(es): se conserva`);
  const { rows: [s] } = await knex.raw(`SELECT count(*)::int n FROM commercial.${SOLICITUDES} WHERE kepler_request_status IS NOT NULL`);
  if (s.n > 0) console.log(`  ${TAG} ${s.n} solicitud(es) con estado de escritura: las columnas se conservan`);
};
