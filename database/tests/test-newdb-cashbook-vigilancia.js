/**
 * `[LE4.E7]` — **Los cinco controles, cada uno roto a propósito** (migración `20261206145407`).
 *
 * El entregable E7 no inventa detectores: le pone destinatario a los que ya existían. Por eso esta
 * prueba no mide que «no haya hallazgos» —eso lo cumple cualquier función que devuelva cero—, sino
 * lo contrario: **que cada detector SEPA ponerse rojo**.
 *
 * Para cada uno de los cinco:
 *   1. el control negativo: sin la condición, 0 hallazgos **y universo > 0** (miró, y no había);
 *   2. se provoca la condición y **nace el hallazgo**, con dueño derivado;
 *   3. se vuelve a correr y **no se duplica** (la idempotencia es del índice, no de un `SELECT`).
 *
 * ⛔ Un detector que pasa (1) pero no (2) es un adorno que da tranquilidad: cero por defecto y cero
 *    medido se ven igual. Ésa es la falla que este módulo ya pagó una vez.
 *
 * Todo corre en UNA transacción con rollback: cero efecto sobre la base.
 *
 * Uso: DATABASE_URL_NEW=… node database/tests/test-newdb-cashbook-vigilancia.js
 */
const crypto = require('crypto');
const knex = require('knex')(require('../knexfile-newdb.js').development);
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-cashbook-vigilancia');

const uuid = () => crypto.randomUUID();
const TT = uuid();
const [U1, U2] = [uuid(), uuid()];
const [E1, E2] = [uuid(), uuid()];
/** En el PASADO a propósito: el detector de Suspenso mide DÍAS, y con una fecha futura no mide nada. */
const DIA = '2020-01-02';

let pass = 0, fail = 0, nomedido = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };
const skip = (m) => { nomedido++; console.log('  ⃝ NO MEDIDO —', m); };

const { randomUUID } = require('node:crypto');

const L = (account, amount) => ({ account, amount_minor: String(amount) });
const asiento = (kind, lines, extra = {}) => ({
  event_kind: kind, rule_version: 'test-e7', value_at: `${DIA}T12:00:00Z`,
  actor: { kind: 'persona', user_id: U1, employee_id: E1 }, lines, ...extra,
});
const post = async (trx, p) => (await trx.raw('SELECT cashbook.post_entry(?::jsonb) AS id', [JSON.stringify(p)])).rows[0].id;
/**
 * ⛔ `apertura` está en `SIEMPRE_AUTORIZA` de `_post` (junto con ajuste, faltante y sobrante):
 *    exige cuatro ojos **siempre**, haya o no regla de umbral. Medido en el CI el 2026-12-06,
 *    corrida 47706996072: meterla con `post_entry` da `CASHBOOK_REQUIERE_AUTORIZACION` y tumba
 *    la suite en el primer asiento. Se pide y la autoriza otra persona, como en el libro.
 */
const pedir = async (trx, p) => (await trx.raw(
  `SELECT cashbook.create_request(?::jsonb, clock_timestamp() + interval '1 hour') AS id`,
  [JSON.stringify({ ...p, request_id: randomUUID() })])).rows[0].id;
const autorizar = async (trx, req, user, emp) => (await trx.raw(
  'SELECT cashbook.authorize_request(?, ?, ?) AS id', [req, user, emp])).rows[0].id;

/** Un pase completo: devuelve { detector: { universo, abiertos } }. */
async function vigilar(trx) {
  const { rows } = await trx.raw('SELECT detector, universo, abiertos FROM cashbook.vigilar()');
  return Object.fromEntries(rows.map((r) => [r.detector, { universo: Number(r.universo), abiertos: Number(r.abiertos) }]));
}
/** Cuántos hallazgos vivos hay de un origen, y si traen dueño. */
async function vivos(trx, source) {
  const { rows } = await trx.raw(
    `SELECT count(*)::int AS n, count(owner_user)::int AS con_dueno
       FROM cashbook.findings WHERE source = ? AND state = 'abierto'`, [source]);
  return rows[0];
}

const CUENTAS = [
  { code: 'CAJA', name: 'Caja', class: 'fisica', currency: 'MXN', tracks_pieces: false, allows_negative: false },
  { code: 'EGRESO', name: 'Egresos', class: 'contrapartida', currency: 'MXN', tracks_pieces: false, allows_negative: true },
  { code: 'APERTURA', name: 'Apertura', class: 'sistema', currency: 'MXN', tracks_pieces: false, allows_negative: true },
  { code: 'SUSPENSO_MXN', name: 'Suspenso', class: 'sistema', currency: 'MXN', tracks_pieces: false, allows_negative: true },
];

/** Siembra a quien responde por los hallazgos y por la caja: sin esto `dueno_de` devuelve NULL. */
async function sembrarResponsables(k, tenant) {
  await k.transaction(async (trx) => {
    await trx.raw(`SET LOCAL session_replication_role = replica`);
    for (const [id, puesto] of [[U1, 'jefe_finanzas_prueba'], [U2, 'tesoreria_prueba']]) {
      // ⛔ `status = 'invited'` no es decorativo: `identity.users` exige
      //    `password_hash IS NOT NULL OR kind = 'servicio' OR status IN ('invited','terminated')`
      //    (CHECK `users_hash_solo_falta_si_corresponde`). Un firmante de prueba nunca fija una
      //    clave, así que toma la salida que la propia restricción prevé para eso, en vez de
      //    meter un hash falso al repo. Sigue siendo `kind='interno'` y `activo=true`, que es lo
      //    que miran `cashbook._firma_de_caja` y `cashbook.dueno_de` — ninguna de las dos lee
      //    `status`. Si alguna lo empieza a leer, esta prueba se pone roja, que es lo correcto.
      await trx.raw(`INSERT INTO identity.users (id, tenant_id, username, role_name, activo, kind, status, position_code, created_at, updated_at)
        VALUES (?, ?, ?, 'e7_prueba', true, 'interno', 'invited', ?, now(), now())`, [id, tenant, `e7_${id.slice(0, 8)}`, puesto]);
    }
    for (const [puesto, clave] of [['jefe_finanzas_prueba', 'finanzas.hallazgos'], ['tesoreria_prueba', 'finanzas.caja'],
      ['tesoreria_prueba', 'finanzas.caja_firma']]) {
      await trx.raw(`INSERT INTO identity.position_responsibilities (id, tenant_id, position_code, responsibility_key, es_principal, created_at, updated_at)
        VALUES (gen_random_uuid(), ?, ?, ?, true, now(), now())`, [tenant, puesto, clave]);
    }
  });
}

(async () => {
  console.log('\n🧪 [LE4.E7] Los cinco controles, cada uno roto a propósito\n');
  const { rows: [t] } = await knex.raw(`SELECT to_regprocedure('cashbook.vigilar()') IS NOT NULL AS hay`);
  if (!t.hay) {
    skip('la migración 20261206145407 (LE4.E7) no está aplicada en esta base');
    console.log(`\n${pass} ✓ / ${fail} ✗ / ${nomedido} NO MEDIDO`);
    await knex.destroy();
    process.exit(0);
  }
  await sembrarResponsables(knex, TT);

  try {
    await knex.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TT]);
      for (const r of [
        { scope: 'cashbook', source: 'cadena_rota', owner_role: 'finanzas.hallazgos', sla_days: 0 },
        { scope: 'cashbook', source: 'sin_autorizacion', owner_role: 'finanzas.hallazgos', sla_days: 1 },
        { scope: 'cashbook', source: 'reverso_de_jornada_cerrada', owner_role: 'finanzas.hallazgos', sla_days: 2 },
        { scope: 'cashbook', source: 'hueco_externo', owner_role: 'finanzas.caja', sla_days: 1 },
        { scope: 'cashbook', source: 'suspenso_con_saldo', owner_role: 'finanzas.caja', sla_days: 3 },
      ]) {
        await trx.raw(`INSERT INTO cashbook.finding_routing (tenant_id, scope, source, owner_role, sla_days)
          VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`, [TT, r.scope, r.source, r.owner_role, r.sla_days]);
      }
      for (const c of CUENTAS) await trx.raw('SELECT cashbook.open_account(?::jsonb)', [JSON.stringify({ ...c, user_id: U1 })]);
      await trx.raw('SELECT cashbook.open_day(?, ?)', [DIA, U1]);
      // La apertura la pide U1 y la autoriza U2: cuatro ojos, que es lo que el libro exige.
      await autorizar(trx, await pedir(trx, asiento('apertura', [L('CAJA', 500000), L('APERTURA', -500000)])), U2, E2);

      // ── 0. El catálogo es DATO, y el dueño se deriva ────────────────────────────────────────
      console.log('── 0. El ruteo existe y resuelve un dueño ──');
      const { rows: [rt] } = await trx.raw(`SELECT count(*)::int AS n FROM cashbook.finding_routing WHERE tenant_id = ?`, [TT]);
      ok(rt.n === 5, `los cinco detectores tienen ruteo (${rt.n})`);
      const { rows: [d1] } = await trx.raw(`SELECT cashbook.dueno_de('cashbook','suspenso_con_saldo') AS u`);
      ok(d1.u === U2, 'dueno_de resuelve el puesto principal de finanzas.caja');
      const { rows: [d2] } = await trx.raw(`SELECT cashbook.dueno_de('cashbook','no_existe_este_origen') AS u`);
      ok(d2.u === null, 'un origen sin ruteo devuelve NULL, no un dueño inventado');

      // ── 1. El control negativo de los cinco ─────────────────────────────────────────────────
      console.log('\n── 1. Sin condición: cero hallazgos, pero MIRANDO (universo > 0) ──');
      const limpio = await vigilar(trx);
      ok(Object.values(limpio).every((v) => v.abiertos === 0), 'ningún detector abre nada sobre un libro sano');
      ok(limpio.cadena_rota.universo > 0, `cadena_rota MIRÓ el libro (universo ${limpio.cadena_rota.universo}), no devolvió 0 a ciegas`);
      ok(limpio.suspenso_con_saldo.universo > 0, `suspenso_con_saldo MIRÓ las cuentas (universo ${limpio.suspenso_con_saldo.universo})`);

      // ── 2. D-5 · Suspenso con edad ──────────────────────────────────────────────────────────
      console.log('\n── 2. D-5 · Suspenso: salió dinero y nadie dijo a dónde ──');
      await post(trx, asiento('retiro_sin_destino', [L('SUSPENSO_MXN', 123400), L('CAJA', -123400)]));
      const v2 = await vigilar(trx);
      ok(v2.suspenso_con_saldo.abiertos === 1, 'nace el hallazgo de Suspenso');
      const h2 = await vivos(trx, 'suspenso_con_saldo');
      ok(h2.n === 1 && h2.con_dueno === 1, 'y nace CON DUEÑO (no huérfano)');
      const { rows: [det] } = await trx.raw(
        `SELECT (detail->>'dias')::int AS dias, amount_minor::bigint AS monto FROM cashbook.findings WHERE source='suspenso_con_saldo'`);
      ok(Number(det.monto) === 123400, `dice el monto ($${(Number(det.monto) / 100).toFixed(2)})`);
      ok(det.dias > 0, `y dice los DÍAS (${det.dias}), que es lo que alarma — no sólo el saldo`);
      const v2bis = await vigilar(trx);
      ok(v2bis.suspenso_con_saldo.abiertos === 0 && (await vivos(trx, 'suspenso_con_saldo')).n === 1,
        'correrlo otra vez NO lo duplica');

      // ── 3. D-4 · La cola de excepciones con destinatario ────────────────────────────────────
      console.log('\n── 3. D-4 · Lo que quedó en la cola y nadie miraba ──');
      await trx.raw(`INSERT INTO cashbook.external_queue (id, tenant_id, source, event_ref, payload, reason, state, created_at, created_by, updated_at)
        VALUES (gen_random_uuid(), ?, 'kepler', 'kepler:prueba|U-A-5|1|0011', '{}'::jsonb, 'hueco de prueba', 'pendiente', now() - interval '20 hours', ?, now())`, [TT, U1]);
      const v3 = await vigilar(trx);
      ok(v3.hueco_externo.abiertos === 1, 'nace el hallazgo del renglón encolado');
      ok((await vivos(trx, 'hueco_externo')).con_dueno === 1, 'con dueño derivado de finanzas.caja');
      const { rows: [hh] } = await trx.raw(`SELECT (detail->>'horas_en_cola')::int AS h FROM cashbook.findings WHERE source='hueco_externo'`);
      ok(hh.h >= 20, `dice cuántas horas lleva esperando (${hh.h})`);

      // ⛔ El payload lleva su importe, en PESOS y como texto, igual que los de Kepler en prod.
      //    Un hallazgo de cola que publique $0.00 sobre un cobro que sí tiene importe es un cero
      //    dibujado, no medido: eso es lo que esta sección impide que vuelva.
      await trx.raw(`INSERT INTO cashbook.external_queue (id, tenant_id, source, event_ref, payload, reason, state, created_at, created_by, updated_at)
        VALUES (gen_random_uuid(), ?, 'kepler', 'kepler:prueba|U-A-5|2|0011', '{"importe":"20410.74","cobro_folio":"0000057"}'::jsonb, 'hueco con importe', 'pendiente', now() - interval '20 hours', ?, now())`, [TT, U1]);
      await trx.raw(`INSERT INTO cashbook.external_queue (id, tenant_id, source, event_ref, payload, reason, state, created_at, created_by, updated_at)
        VALUES (gen_random_uuid(), ?, 'kepler', 'kepler:prueba|U-A-5|3|0011', '{"importe":"no es un numero"}'::jsonb, 'hueco sin importe legible', 'pendiente', now() - interval '20 hours', ?, now())`, [TT, U1]);
      const v3b = await vigilar(trx);
      ok(v3b.hueco_externo.abiertos === 2, 'nacen los otros dos renglones de la cola');
      const { rows: [im] } = await trx.raw(
        `SELECT amount_minor::text AS m, detail->>'importe' AS t FROM cashbook.findings
          WHERE source='hueco_externo' AND subject_ref IS NOT NULL AND detail->>'event_ref' LIKE '%|2|%'`);
      ok(im.m === '2041074' && im.t === '20410.74',
        `el hallazgo DICE su importe en centavos y en pesos (${im.m} · ${im.t})`);
      const { rows: [nm] } = await trx.raw(
        `SELECT amount_minor::text AS m, detail->>'importe' AS t FROM cashbook.findings
          WHERE source='hueco_externo' AND subject_ref IS NOT NULL AND detail->>'event_ref' LIKE '%|3|%'`);
      ok(nm.t === 'NO MEDIDO', `un importe ilegible se DECLARA, no se dibuja como cero (${nm.t})`);

      // ── 4. D-2 · Pasó el umbral y nadie lo autorizó ─────────────────────────────────────────
      console.log('\n── 4. D-2 · Lo que DEBIÓ autorizarse y no se autorizó ──');
      const vAntes = await vigilar(trx);
      ok(vAntes.sin_autorizacion.universo === 0,
        'sin reglas escritas el universo es 0: NO está diciendo que todo esté bien, está diciendo que no miró nada');
      await trx.raw(`INSERT INTO cashbook.authorization_rules (id, tenant_id, event_kind, threshold_minor, created_at, updated_at)
        VALUES (gen_random_uuid(), ?, 'retiro_sin_destino', 1000, now(), now())`, [TT]);
      const v4 = await vigilar(trx);
      ok(v4.sin_autorizacion.universo > 0, `ahora sí mira (universo ${v4.sin_autorizacion.universo})`);
      ok(v4.sin_autorizacion.abiertos === 1, 'y nace el hallazgo del asiento sin firma');
      ok((await vivos(trx, 'sin_autorizacion')).con_dueno === 1, 'con dueño');

      // ── 5. D-3 · Reversar algo de una jornada ya sellada ────────────────────────────────────
      console.log('\n── 5. D-3 · Un reverso sobre un día que alguien ya firmó ──');
      const aReversar = await post(trx, asiento('gasto', [L('EGRESO', 5000), L('CAJA', -5000)]));
      await trx.raw('SELECT cashbook.close_day(?, ?, ?, ?, ?)', [DIA, U1, E1, U2, E2]);
      const DIA2 = '2020-01-03';
      await trx.raw('SELECT cashbook.open_day(?, ?)', [DIA2, U1]);
      // ⛔ Una reversa NO se crea con post_entry: `post_entry(p)` llama `_post(p, NULL, NULL, NULL)`
      //    y `_post` toma la reversa del ARGUMENTO, no del jsonb. El único camino que la escribe es
      //    solicitud + autorización — y lo autoriza alguien distinto de quien la pidió (B10/B43).
      const solicitud = (await trx.raw(
        `SELECT cashbook.create_request(?::jsonb, now() + interval '1 hour') AS id`,
        [JSON.stringify({
          request_id: randomUUID(),
          event_kind: 'reversa',
          reverses_entry_id: aReversar,
          reason: 'prueba E7: el original quedó dentro de una jornada ya firmada',
          actor: { kind: 'persona', user_id: U1, employee_id: E1 },
        })])).rows[0].id;
      await trx.raw('SELECT cashbook.authorize_request(?, ?, ?)', [solicitud, U2, E2]);
      const { rows: [rv] } = await trx.raw(
        `SELECT count(*)::int AS n FROM cashbook.entries WHERE tenant_id = ? AND reverses_entry_id = ?`,
        [TT, aReversar]);
      ok(rv.n === 1, 'la reversa quedó escrita de verdad (si esto falla, lo de abajo mide cero contra cero)');
      const v5 = await vigilar(trx);
      ok(v5.reverso_de_jornada_cerrada.universo > 0, 'el detector mira los reversos que hay');
      ok(v5.reverso_de_jornada_cerrada.abiertos === 1, 'nace el hallazgo del reverso sobre jornada cerrada');

      // ── 6. D-1 · La cadena rota ─────────────────────────────────────────────────────────────
      console.log('\n── 6. D-1 · El libro no coincide con su propia cadena ──');
      const { rows: [antes] } = await trx.raw(`SELECT count(*)::int AS n FROM cashbook.verify_chain()`);
      ok(antes.n === 0, 'la cadena está íntegra antes de tocarla');
      await trx.raw(`SET LOCAL session_replication_role = replica`);
      await trx.raw(`UPDATE cashbook.entries SET prev_hash = 'ROTO-A-PROPOSITO' WHERE tenant_id = ? AND seq = 3`, [TT]);
      await trx.raw(`SET LOCAL session_replication_role = origin`);
      const { rows: [despues] } = await trx.raw(`SELECT count(*)::int AS n FROM cashbook.verify_chain()`);
      ok(despues.n > 0, `verify_chain ve el eslabón roto (${despues.n} problemas)`);
      const v6 = await vigilar(trx);
      ok(v6.cadena_rota.abiertos > 0, '⭐ y el detector lo convierte en hallazgo con destinatario');
      ok((await vivos(trx, 'cadena_rota')).con_dueno >= 1, 'con dueño');

      // ── 7. Un hallazgo sin sujeto no se puede abrir ─────────────────────────────────────────
      console.log('\n── 7. Un hallazgo sin sujeto no se puede cerrar ni repetir: se rechaza ──');
      await trx.raw('SAVEPOINT sp7');
      let err = null;
      try {
        await trx.raw(`SELECT cashbook.abrir_hallazgo('cashbook','suspenso_con_saldo','', current_date, 0, '{}'::jsonb)`);
      } catch (e) { err = String(e.message); }
      await trx.raw('ROLLBACK TO SAVEPOINT sp7');
      ok(err !== null && /sujeto/i.test(err), `rechazado con su frase (${err ? err.slice(0, 60) : 'sin error'})`);

      // ── 8. Un detector que no está en el catálogo no abre un hallazgo huérfano ──────────────
      console.log('\n── 8. Un detector sin renglón en el catálogo es un error, no un hallazgo ──');
      await trx.raw('SAVEPOINT sp8');
      let err8 = null;
      try {
        await trx.raw("SELECT cashbook.abrir_hallazgo('cashbook','detector_que_nadie_ruteo','X', current_date, 0, '{}'::jsonb)");
      } catch (e) { err8 = String(e.message); }
      await trx.raw('ROLLBACK TO SAVEPOINT sp8');
      ok(err8 !== null && /ruteo/i.test(err8),
        'rechazado: sin destinatario declarado no nace un hallazgo que nadie va a mirar '
        + '(' + (err8 ? err8.slice(0, 60) : 'sin error') + ')');

      throw new Error('ROLLBACK_DE_PRUEBA');
    });
  } catch (e) {
    if (!/ROLLBACK_DE_PRUEBA/.test(e.message)) { fail++; console.log('  💥', e.message); }
  }

  await knex.transaction(async (trx) => {
    await trx.raw(`SET LOCAL session_replication_role = replica`);
    await trx.raw(`DELETE FROM identity.position_responsibilities WHERE tenant_id = ?`, [TT]);
    await trx.raw(`DELETE FROM identity.users WHERE tenant_id = ?`, [TT]);
  }).catch(() => { /* la siembra es andamio: si no se puede limpiar, no invalida la medición */ });

  console.log(`\n${pass} ✓ / ${fail} ✗ / ${nomedido} NO MEDIDO`);
  await knex.destroy();
  process.exit(fail > 0 ? 1 : 0);
})();
