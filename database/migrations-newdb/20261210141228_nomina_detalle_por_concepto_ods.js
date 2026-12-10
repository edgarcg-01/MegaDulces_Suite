/**
 * `[CAH.0.1]` — El desglose de la nómina, por persona y por concepto, sale del ODS por VISTA.
 *
 * ─── POR QUÉ ─────────────────────────────────────────────────────────────────────────────────
 *
 * El frente de Caja de Ahorro (`FASE_RH_FRENTE_CAH_CAJA_DE_AHORRO.md`) necesita el descuento
 * semanal **por persona**, y hasta hoy se daba por inexistente: el libro de Excel lo imputa en vez
 * de registrarlo, y la contabilidad lo lleva en total (36–50 líneas de póliza al mes para ~188
 * personas, `concepto` vacío en las 927 líneas de 2025-2026).
 *
 * ⭐ **Medido el 2026-12-10 en pg-prod (sólo lectura, clúster 7688376744939610156): el dato SÍ
 * existe.** `contpaqi_nom.add_nomina_detalle` tiene 2,060,165 filas con `clave`, `concepto` e
 * `importe` por recibo, y `contpaqi_nom.add_nomina` tiene la cabecera con `numempleadorec` y las
 * fechas del periodo. Lo que faltaba no era el dato: era la **vista** que lo publique (ley 1 —
 * todo sale del ODS por vista, sin importers).
 *
 * ─── DECISIONES, Y SU PORQUÉ ─────────────────────────────────────────────────────────────────
 *
 * 1. ⛔⛔ **El join va por `(guiddocument, _repo)`, no por `guiddocument` solo.** Las dos PK del
 *    ODS incluyen `_repo` (`add_nomina_pkey (guiddocument, _repo)`,
 *    `add_nomina_detalle_pkey (iddetalle, _repo)`), o sea que el ODS trae **más de un repositorio
 *    de ContPAQi**. Unir sólo por el guid duplicaría cada recibo que exista en dos repos.
 *
 * 2. ⭐ **`source_repo` se expone a propósito.** Las dos vistas hermanas (`v_nomina_empleado`,
 *    `v_nomina_pago_periodo`) **no lo exponen**, así que desde ellas no se puede saber si están
 *    mezclando empresas. Acá sí se puede: quien sume, agrupa o filtra por `source_repo` y lo
 *    declara. (Ese posible defecto de las vistas hermanas queda **NO MEDIDO**: la cuenta de sólo
 *    lectura no puede leer `contpaqi_nom.*` para contarlo.)
 *
 * 3. **Sin `security_invoker`, igual que sus dos hermanas.** La ley 8 lo pide por defecto, pero
 *    acá el propósito de la vista es exactamente publicar un recorte de un schema que el rol de la
 *    app NO puede leer (`contpaqi_nom` tiene `acl={postgres=UC/postgres}`). Con `security_invoker`
 *    la vista fallaría para `app_runtime`. Se copia el molde ya probado: dueño `postgres`,
 *    `GRANT SELECT` a `app_runtime` y `dev_ro`.
 *
 * 4. ⚠️ **Esta vista es CARA de recorrer entera y eso es deliberado no esconderlo.**
 *    `add_nomina_detalle` son 590 MB y **no tiene índice por `guiddocument`** (su PK es
 *    `(iddetalle, _repo)`), así que un recorrido completo es un seq scan. El índice que lo
 *    arreglaría es `CREATE INDEX CONCURRENTLY` sobre 590 MB: **no entra en una migración**, porque
 *    el aplicador fija `lock_timeout` y dejaría un índice `INVALID` (skill `entrega` §5). Va como
 *    item aparte, fuera de horario hábil. Mientras tanto, quien consulte filtra por fecha.
 *
 * ⛔ La vista NO decide nada ni filtra por concepto: publica el desglose tal como está, con su
 * procedencia. Quién es "caja de ahorro" lo decide el consumidor, como la regla `[CAH.0.0]` hace
 * con el banco.
 */

const VISTA = 'contpaqi_ods.v_nomina_detalle_concepto';

/** @param {import('knex').Knex} knex */
exports.up = async function up(knex) {
  // El ODS de nómina puede no estar presente en una base de pruebas: si no está, no hay nada que
  // publicar y la migración no debe romper. Se declara en el log, no se finge que corrió.
  const hay = await knex.raw(`
    select count(*)::int n
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'contpaqi_nom'
       and c.relname in ('add_nomina', 'add_nomina_detalle')`);
  if (Number(hay.rows[0].n) < 2) {
    console.log('[CAH.0.1] contpaqi_nom.add_nomina(_detalle) no existe en esta base: la vista NO se crea');
    return;
  }

  await knex.raw(`
    create or replace view ${VISTA} as
    select
      d._repo                                   as source_repo,
      n.numempleadorec                          as employee_code,
      n.guiddocument                            as payroll_doc,
      n.fechapago                               as paid_on,
      n.fechainicialpago                        as period_from,
      n.fechafinalpago                          as period_to,
      n.tiponomina                              as payroll_type,
      n.periodicidadpago                        as periodicity,
      d.tipodetalle                             as detail_kind,
      d.tipodetalledesc                         as detail_kind_desc,
      d.clave                                   as concept_code,
      d.concepto                                as concept,
      d.importe                                 as amount,
      d.importegravado                          as amount_taxed,
      d.importeexento                           as amount_exempt,
      d._synced_at                              as synced_at
    from contpaqi_nom.add_nomina_detalle d
    join contpaqi_nom.add_nomina n
      on n.guiddocument = d.guiddocument
     and n._repo        = d._repo`);

  await knex.raw(`comment on view ${VISTA} is
    '[CAH.0.1] Desglose del recibo de nomina por persona y concepto (percepciones, deducciones y otros pagos). Importes en MXN, SIN impuestos aparte: amount es el total de la linea y amount_taxed/amount_exempt lo parten. Union por (guiddocument,_repo): el ODS trae mas de un repositorio de ContPAQi, y source_repo se expone para que una suma pueda declarar que empresa cubre. Recorrerla entera es un seq scan de 590 MB: filtrar por fecha.'`);

  // El molde de las vistas hermanas: SELECT para app_runtime y dev_ro. Si un rol no existe en
  // esta base (una copia de pruebas), se dice y se sigue: la vista vale igual.
  for (const rol of ['app_runtime', 'dev_ro']) {
    const existe = await knex.raw(`select 1 from pg_roles where rolname = ?`, [rol]);
    if (existe.rows.length) await knex.raw(`grant select on ${VISTA} to ${rol}`);
    else console.log(`[CAH.0.1] el rol ${rol} no existe en esta base: GRANT omitido`);
  }

  // ⚠️ El conteo se acota a UN mes a propósito. Recorrer la vista entera es un seq scan de
  // 590 MB (ver decisión 4) y esto corre en horario hábil: lo que se necesita acá es la prueba
  // de que la vista responde y trae filas, no un censo.
  const n = await knex.raw(`
    select count(*)::bigint lineas, count(distinct employee_code)::int personas
      from ${VISTA}
     where paid_on >= date '2026-11-01' and paid_on < date '2026-12-01'`);
  const r = n.rows[0];
  console.log(`[CAH.0.1] ${VISTA} publicada · nov-2026: ${r.lineas} lineas de recibo, ${r.personas} personas`);
};

/** @param {import('knex').Knex} knex */
exports.down = async function down(knex) {
  await knex.raw(`drop view if exists ${VISTA}`);
};
