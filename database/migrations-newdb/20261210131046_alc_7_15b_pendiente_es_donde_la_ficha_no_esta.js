'use strict';
/**
 * `[ALC.7.15]` — **«La Suite no la escribió aquí» NO es «la ficha falta aquí».** Corrige la vista
 * de pendientes de `20261210124227` para que lo pendiente sea lo que de verdad falta.
 *
 * ── El defecto, medido antes de dibujar la pantalla (prod, 2026-12-10) ──────────────────────
 * La vista anterior derivaba los pendientes **sólo de la bitácora de la Suite**, así que daba
 * **27** (3 solicitudes × 9 sucursales). Cruzado contra el maestro, el trabajo real es **UNO**:
 *
 *   · SAFER JOURNEYS          → la ficha está en 9 de 9. Falta de verdad en: ninguna.
 *   · EXHIBIDORA MEXICANA …   → la ficha está en 9 de 9. Falta de verdad en: ninguna.
 *   · INSTITUTO MIGUEL DE …   → la ficha está en 8 de 9. **Falta en la 02.**
 *
 * **26 de 27 eran ruido**, y una bandeja así no la mira nadie (ley 11). Peor: decir «falta en
 * Zamora» de una ficha que SÍ está en Zamora es un rótulo que afirma lo que no es (ley 12).
 * Las dos que ya están completas no necesitan escritura: necesitan **ligarse** — que es el mismo
 * hecho que D24, la doble captura, visto por solicitud.
 *
 * ── Lo que la vista dice ahora, separando dos hechos que no son el mismo ────────────────────
 *  · `ficha_en_kepler`  — ¿existe esa ficha en esa sucursal? Sale del maestro (`kdud.c10`, el RFC).
 *  · `escrita_por_suite`— ¿la escribimos nosotros? Sale de la bitácora.
 *  Pendiente = `ficha_en_kepler IS NOT TRUE`. Lo que está pero no escribimos **no es pendiente**:
 *  es doble captura, y se cuenta aparte en vez de disfrazarse de trabajo.
 *
 * ⚠️ **Lo que NO se puede medir se declara, no se rellena:** con el RFC genérico (`XAXX010101000`)
 * el maestro no identifica a nadie —21 fichas lo comparten— así que `ficha_en_kepler` queda en
 * `NULL` («no se sabe») y la fila **sí** entra a la bandeja, para que una persona la revise. Nunca
 * se da por presente ni por ausente. Medido hoy: **0 de las 3 en vuelo** traen el genérico.
 *
 * Idempotente: sólo reemplaza una vista. No toca la bitácora ni sus datos.
 *
 * @param { import("knex").Knex } knex
 */
const TAG = '[alc_7_15b_pendiente_real]';
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const SOLICITUDES = 'customer_onboarding_requests';
const INTENTOS = 'customer_kepler_attempts';
const VISTA = 'v_customer_kepler_pendientes';
const SUCURSALES = ['00', '01', '02', '03', '04', '05', '06', '07', '08'];
/** El RFC que no identifica a nadie: con él, la pregunta no se puede contestar. */
const GENERICO = 'XAXX010101000';
const lista = (xs) => xs.map((x) => `'${String(x).replace(/'/g, "''")}'`).join(',');
/** ⚠️ `btrim()` no quita el retorno de carro: se limpia todo lo que no sea alfanumérico. */
const LIMPIA = (col) => `upper(regexp_replace(coalesce(${col}, ''), '[^A-Za-z0-9&]', '', 'g'))`;

const DEF = `
  WITH servidor AS (
    SELECT s.id AS request_id, s.tenant_id, s.folio_num, s.branch, s.status, s.rfc,
           s.kepler_request_status, s.kepler_request_mark, s.kepler_request_next_at,
           COALESCE(NULLIF(btrim(s.fiscal_name), ''), NULLIF(btrim(s.trade_name), '')) AS nombre,
           x.server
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
  ), maestro AS (
    SELECT DISTINCT sucursal, ${LIMPIA('c10')} AS rfc
      FROM kepler_ods.kdud
     WHERE ${LIMPIA('c10')} <> '' AND ${LIMPIA('c10')} <> '${GENERICO}'
  )
  SELECT v.tenant_id, v.request_id, v.folio_num, v.branch, v.status, v.nombre,
         v.kepler_request_status, v.kepler_request_mark, v.kepler_request_next_at,
         v.server,
         -- ¿está la ficha? NULL = con el RFC genérico no se puede saber, y se dice.
         CASE WHEN ${LIMPIA('v.rfc')} IN ('', '${GENERICO}') THEN NULL
              ELSE (m.sucursal IS NOT NULL) END                      AS ficha_en_kepler,
         -- ¿la escribimos nosotros? Es otra pregunta, y se guarda aparte a propósito.
         COALESCE(u.result IN ('escrito','ya_estaba'), false)         AS escrita_por_suite,
         u.result        AS ultimo_resultado,
         u.note          AS ultimo_motivo,
         u.created_at    AS ultimo_intento_at,
         (u.result IS NULL) AS nunca_intentado
    FROM servidor v
    LEFT JOIN ultimo  u ON u.tenant_id = v.tenant_id AND u.request_id = v.request_id AND u.server = v.server
    LEFT JOIN maestro m ON m.sucursal = v.server AND m.rfc = ${LIMPIA('v.rfc')}
   WHERE CASE WHEN ${LIMPIA('v.rfc')} IN ('', '${GENERICO}') THEN NULL
              ELSE (m.sucursal IS NOT NULL) END IS NOT TRUE`;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);

  const { rows: [antes] } = await knex.raw(`SELECT count(*)::int n FROM commercial.${VISTA}`);
  // La vista cambia de columnas: `CREATE OR REPLACE` no alcanza.
  await knex.raw(`DROP VIEW IF EXISTS commercial.${VISTA}`);
  await knex.raw(`CREATE VIEW commercial.${VISTA} WITH (security_invoker = true) AS ${DEF}`);
  await knex.raw(`GRANT SELECT ON commercial.${VISTA} TO app_runtime`);

  // ── Controles, con la respuesta ya conocida ────────────────────────────────────────────
  const { rows: [c] } = await knex.raw(`
    SELECT count(*)::int pendientes,
           count(DISTINCT request_id)::int fichas,
           count(*) FILTER (WHERE ficha_en_kepler IS NULL)::int sin_poder_saber,
           count(*) FILTER (WHERE escrita_por_suite)::int escritas_por_nosotros
      FROM commercial.${VISTA}`);
  if (c.escritas_por_nosotros !== 0) {
    throw new Error(`${TAG} hay ${c.escritas_por_nosotros} fila(s) pendientes que la Suite dice haber escrito: o el cruce miente, o la ficha se borró en Kepler`);
  }
  // El instrumento tiene que poder dar un número DISTINTO del anterior; si no, no está cruzando nada.
  if (c.pendientes === antes.n) {
    throw new Error(`${TAG} la vista sigue dando ${antes.n} pendientes: el cruce contra el maestro no está filtrando nada`);
  }
  // Y tiene que seguir viendo algo: un cero redondo aquí sería el maestro mal leído, no un maestro completo.
  const { rows: [m] } = await knex.raw(`SELECT count(DISTINCT sucursal)::int s FROM kepler_ods.kdud WHERE ${LIMPIA('c10')} <> ''`);
  if (m.s !== SUCURSALES.length) {
    throw new Error(`${TAG} el maestro sólo responde por ${m.s} sucursal(es) de ${SUCURSALES.length}: el cruce estaría declarando «falta» donde en realidad no hay dato`);
  }
  console.log(`  ${TAG} pendientes: ${antes.n} → ${c.pendientes} (en ${c.fichas} ficha(s)); ${c.sin_poder_saber} sin poder saber (RFC genérico)`);
  console.log(`  ${TAG} el maestro responde por las ${m.s} sucursales; ninguna fila pendiente dice estar escrita por nosotros`);
};

/** Vuelve a la vista anterior (la de `20261210124227`), que deriva sólo de la bitácora. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`DROP VIEW IF EXISTS commercial.${VISTA}`);
  await knex.raw(`
    CREATE VIEW commercial.${VISTA} WITH (security_invoker = true) AS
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
           v.kepler_request_status, v.kepler_request_mark, v.kepler_request_next_at, v.server,
           u.result AS ultimo_resultado, u.note AS ultimo_motivo, u.created_at AS ultimo_intento_at,
           (u.result IS NULL) AS nunca_intentado
      FROM servidor v
      LEFT JOIN ultimo u ON u.tenant_id = v.tenant_id AND u.request_id = v.request_id AND u.server = v.server
     WHERE u.result IS NULL OR u.result NOT IN ('escrito','ya_estaba')`);
  await knex.raw(`GRANT SELECT ON commercial.${VISTA} TO app_runtime`);
};
