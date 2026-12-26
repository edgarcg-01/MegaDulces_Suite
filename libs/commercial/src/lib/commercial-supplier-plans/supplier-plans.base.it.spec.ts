/**
 * `[PAM.1.7]` R1.3 · C0 — El plan del proveedor contra Postgres real, con el ROL DE LA APP (`app_runtime`, bajo
 * RLS). Ficha R1.3 de `FASE_PAM_PLAN_ANUAL_MERCADOTECNIA.md`, «Pruebas · Contra base real» y «Cuadre».
 *
 * Esta prueba es de la capa de datos: lo que la base frena sola, por cualquier camino que escriba. Lo que pide el
 * servicio (dos `crearPlan` a la vez, «otra persona cambió este plan», el candado por proveedor y año, si falla un
 * renglón no queda ninguno) llega con C2 y su propia prueba contra base real.
 *
 * Corre sólo con `TP_IT_DB` apuntando a una base LOCAL (nunca prod: se verifica el `system_identifier`). Todo pasa
 * dentro de una transacción que se revierte. Los valores esperados del avance están sumados a mano en el comentario
 * de cada caso, no salen del código que se prueba (ley 16).
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000e0e17';
const JEFE = { id: '00000000-0000-0000-0000-0000000c0c17', username: 'mkt_it_jefe' };
const AUX = { id: '00000000-0000-0000-0000-0000000a0a17', username: 'mkt_it_aux' };
const MARCA = `IT-PAM17-${Date.now()}`;
const DIR = '../../../../../database/migrations-newdb/';
const MIG_R13 = `${DIR}20261223193928_pam_1_7_plan_del_proveedor.js`;
const MIGS = [
  `${DIR}20260928120000_commercial_promo_agreements.js`,
  `${DIR}20261121090019_mkt32_promo_agreements_ciclo_proveedor.js`,
  `${DIR}20261223132102_pam_1_2_acuerdo_nace_en_el_calendario.js`,
  MIG_R13,
];
// ⚠️ Empieza por las mismas tablas y en el mismo orden que las otras pruebas de Acuerdos contra base real: en el CI
// corren a la vez, y quien toma primero `promo_agreement_media` hace esperar a la otra en vez de trabarse con ella.
const TABLAS = [
  'promo_agreement_media', 'promo_agreement_files', 'promo_agreement_codes', 'promo_agreement_channels', 'promo_agreements',
  'mkt_supplier_plan_link_log', 'mkt_supplier_plan_files', 'mkt_supplier_plan_lines', 'mkt_supplier_plans',
  'mkt_activities', 'mkt_media', 'mkt_opportunity_reasons',
];
const FUNCIONES_R13 = ['mkt_supplier_plans_guard', 'mkt_supplier_plan_lines_guard', 'promo_agreements_plan_link_guard',
  'promo_agreements_plan_link_log'];
const NUEVAS = ['mkt_supplier_plans', 'mkt_supplier_plan_lines', 'mkt_supplier_plan_files', 'mkt_supplier_plan_link_log'];

const base = baseRealDisponible('la prueba de base del plan del proveedor no corre', '[PAM.1.7]');
const suite = base.medir ? describe : describe.skip;
const titulo = base.medir
  ? '[PAM.1.7] Plan del proveedor contra Postgres real, con el rol de la app (transacción revertida)'
  : '[PAM.1.7] NO MEDIDO — sin TP_IT_DB local la prueba de base del plan del proveedor no corre';

/** Una huella del esquema que deja la migración, para comparar dos corridas. */
async function huella(k: Knex): Promise<string> {
  const { rows } = await k.raw(
    `
    SELECT json_build_object(
      'tablas', (SELECT string_agg(c.relname || ':' || c.relrowsecurity || '/' || c.relforcerowsecurity, ',' ORDER BY c.relname)
                   FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                  WHERE n.nspname = 'commercial' AND c.relkind = 'r' AND c.relname = ANY(?)),
      'restricciones', (SELECT string_agg(conrelid::regclass::text || '.' || conname, ',' ORDER BY conrelid::regclass::text, conname)
                          FROM pg_constraint
                         WHERE conrelid IN (SELECT ('commercial.' || t)::regclass FROM unnest(?::text[]) t)
                            OR (conrelid = 'commercial.promo_agreements'::regclass AND conname LIKE '%plan%')),
      'indices', (SELECT string_agg(indexname, ',' ORDER BY indexname) FROM pg_indexes
                   WHERE schemaname = 'commercial' AND (tablename = ANY(?) OR indexname LIKE '%supplier_plan%')),
      'disparadores', (SELECT string_agg(tgrelid::regclass::text || '.' || tgname, ',' ORDER BY tgrelid::regclass::text, tgname) FROM pg_trigger
                        WHERE NOT tgisinternal AND (tgname LIKE 'trg_m%supplier_plan%' OR tgname LIKE 'trg_msp%'
                              OR tgname LIKE 'trg_promo_agreements_plan%')),
      'politicas', (SELECT count(*) FROM pg_policies WHERE schemaname = 'commercial' AND tablename = ANY(?)),
      'mapa', (SELECT string_agg(machine || ':' || coalesce(from_status, '-') || '>' || to_status, ','
                                  ORDER BY machine, coalesce(from_status, '-'), to_status)
                 FROM analytics.state_machine_transitions WHERE tenant_id = ? AND machine LIKE 'mkt_supplier_plan%'),
      'vista', (SELECT string_agg(array_to_string(c.reloptions, ';'), ',') FROM pg_class c
                 WHERE c.oid = to_regclass('commercial.v_mkt_supplier_plan_progress')),
      'llave', (SELECT string_agg(role_name || '=' || coalesce(permissions -> 'MKT_SUPPLIER_PLANS_AUTORIZAR', 'null'::jsonb)::text, ','
                                  ORDER BY role_name)
                  FROM identity.role_permissions WHERE role_name IN ('jefe_marketing', 'marketing') AND deleted_at IS NULL),
      'privilegios', (SELECT string_agg(table_name || ':' || privilege_type, ',' ORDER BY table_name, privilege_type)
                        FROM information_schema.role_table_grants
                       WHERE grantee = 'app_runtime' AND table_schema = 'commercial'
                         AND (table_name = ANY(?) OR table_name = 'v_mkt_supplier_plan_progress'))
    )::text AS h`,
    [NUEVAS, NUEVAS, NUEVAS, NUEVAS, M, NUEVAS],
  );
  return rows[0].h;
}

suite(titulo, () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let huella1 = '';
  let huella2 = '';
  const id: Record<string, string> = {};
  let folio = 0;

  /** Corre `fn` en un savepoint y devuelve el error de la base; si no falla, la prueba se cae. */
  async function falla(fn: (sp: Knex.Transaction) => Promise<unknown>): Promise<{ code: string; message: string }> {
    try {
      await trx.transaction(async (sp) => {
        await fn(sp);
      });
    } catch (e) {
      const err = e as { code?: string; message: string };
      return { code: err.code ?? '', message: err.message };
    }
    throw new Error('se esperaba que la base lo frenara y lo dejó pasar');
  }

  const plan = async (supplier: string, year = 2027): Promise<string> =>
    String((await trx('commercial.mkt_supplier_plans')
      .insert({ tenant_id: M, supplier_id: supplier, plan_year: year, created_by: AUX.id }).returning('id'))[0].id);

  const comprometer = (k: Knex | Knex.Transaction, planId: string) =>
    k('commercial.mkt_supplier_plans').where({ id: planId }).update({
      status: 'comprometido', committed_by: JEFE.id, committed_by_username: JEFE.username,
      committed_at: k.fn.now(), version: k.raw('version + 1'),
    });

  const renglon = (planId: string, o: Record<string, unknown> = {}) => ({
    tenant_id: M, plan_id: planId, plan_year: 2027, month: '2027-03-01', activity_id: id['top'], channel: 'punto_venta',
    support_type: 'dinero', amount_mxn_before_vat: 1000, created_by: AUX.id, ...o,
  });
  const ponerRenglon = async (k: Knex | Knex.Transaction, planId: string, o: Record<string, unknown> = {}): Promise<string> =>
    String((await k('commercial.mkt_supplier_plan_lines').insert(renglon(planId, o)).returning('id'))[0].id);

  /** Un acuerdo MKTN001 tal como queda en la base, ya clasificado como «plan del proveedor» (R1.2). */
  const acuerdo = (o: {
    supplier: string | null; desde: string; status?: string; monto?: number | null; line?: string | null;
    origin?: string; agotar?: boolean; descartado?: boolean;
  }) => {
    const status = o.status ?? 'autorizado';
    const firmado = status !== 'borrador' && status !== 'cancelado';
    const [y, m, d] = o.desde.split('-').map(Number);
    const hasta = new Date(Date.UTC(y, m - 1, d + 20)).toISOString().slice(0, 10);
    return {
      tenant_id: M, folio: status === 'borrador' ? null : `IT17-${++folio}`, empresa: 'Mega Dulces', proveedor: MARCA,
      supplier_id: o.supplier, apoyo: 'sell_out', fecha_negociacion: '2026-12-20', vigencia_desde: o.desde,
      vigencia_hasta: o.agotar ? null : hasta, vigencia_hasta_texto: o.agotar ? 'hasta agotar' : null,
      mecanica: '2x1', presupuesto_tipo: 'topado', recurso: 'proveedor_sin_cargo', status,
      monto: o.monto === undefined ? 1000 : o.monto,
      authorized_by: firmado ? JEFE.id : null, authorized_by_username: firmado ? JEFE.username : null,
      authorized_at: firmado ? trx.fn.now() : null,
      cierre_motivo: status === 'no_cumplio' ? 'No entregó la nota de crédito' : null,
      closed_at: status === 'cerrado' || status === 'no_cumplio' ? trx.fn.now() : null,
      origin: o.origin ?? 'plan_proveedor', activity_id: id['top'], moves: 'pull', classified_at: trx.fn.now(),
      classified_by: AUX.id, created_by: AUX.id, created_by_username: AUX.username,
      campaign_id: o.origin === 'campana' ? id['camp'] : null,
      supplier_plan_line_id: o.line ?? null, deleted_at: o.descartado ? trx.fn.now() : null,
    };
  };
  const ponerAcuerdo = async (k: Knex | Knex.Transaction, o: Parameters<typeof acuerdo>[0]): Promise<string> =>
    String((await k('commercial.promo_agreements').insert(acuerdo(o)).returning('id'))[0].id);

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    // El otro tenant va ANTES de la migración: el mapa de estados se siembra para los tenants que existen.
    await trx.raw(`INSERT INTO identity.tenants (id, slug, nombre) VALUES (?, 'pam17-it-otro', 'Otro tenant (prueba)')
                   ON CONFLICT (id) DO NOTHING`, [OTRO]);
    // Los dos puestos de Mercadotecnia tienen que existir ANTES de la migración para que la prueba de la llave mida las
    // dos cosas: que la jefatura la recibe y que `marketing` no. La base del CI no trae a `marketing`, y la prueba
    // fallaba por la fila que faltaba, no por la llave. Se crean si faltan, o se reviven si estaban borrados (la llave
    // única también cuenta los borrados), dentro de la transacción que se revierte.
    for (const puesto of ['jefe_marketing', 'marketing']) {
      await trx.raw(`INSERT INTO identity.role_permissions (tenant_id, role_name, permissions) VALUES (?, ?, '{}'::jsonb)
                     ON CONFLICT (tenant_id, role_name) DO UPDATE SET deleted_at = NULL
                      WHERE identity.role_permissions.deleted_at IS NOT NULL`, [M, puesto]);
    }
    // El esquema que se prueba es el del repo: lo que haya en esta base se aparta y se construye con las
    // migraciones (como en promo-agreements.clasificacion.it.spec.ts). Todo se revierte al final.
    await trx.raw('CREATE SCHEMA pam17_it_aparte');
    for (const t of TABLAS) {
      if ((await trx.raw('SELECT to_regclass(?) AS r', [`commercial.${t}`])).rows[0].r) {
        await trx.raw(`ALTER TABLE commercial.${t} SET SCHEMA pam17_it_aparte`);
      }
    }
    // Donde la migración ya estaba aplicada (el CI), lo apartado se lleva sus disparadores de R1.3: se quitan, para que
    // la prueba arme y deshaga sus propias piezas y el `down` pueda borrar las funciones.
    const { rows: viejos } = await trx.raw(`
      SELECT tg.tgname, c.relname FROM pg_trigger tg
        JOIN pg_class c ON c.oid = tg.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
        JOIN pg_proc p ON p.oid = tg.tgfoid JOIN pg_namespace pn ON pn.oid = p.pronamespace
       WHERE n.nspname = 'pam17_it_aparte' AND NOT tg.tgisinternal AND pn.nspname = 'commercial' AND p.proname = ANY(?)`,
      [FUNCIONES_R13]);
    for (const v of viejos as Array<{ tgname: string; relname: string }>) {
      await trx.raw(`DROP TRIGGER ${v.tgname} ON pam17_it_aparte.${v.relname}`);
    }
    const req = createRequire(__filename);
    const up = (m: string) => (req(resolvePath(__dirname, m)) as { up: (k: Knex) => Promise<void> }).up(trx);
    for (const m of MIGS) await up(m);
    huella1 = await huella(trx);
    await up(MIG_R13); // la segunda corrida: tiene que dejar lo mismo
    huella2 = await huella(trx);
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);

    id['top'] = String((await trx('commercial.mkt_activities').where({ tenant_id: M, code: 'top_52' }).first('id')).id);
    const proveedor = async (tenant: string, code: string) =>
      String((await trx('catalog.suppliers').insert({ tenant_id: tenant, code, name: `${MARCA} ${code}` }).returning('id'))[0].id);
    id['p1'] = await proveedor(M, `IT17A${Date.now() % 100000}`);
    id['p2'] = await proveedor(M, `IT17B${Date.now() % 100000}`);
    id['temporada'] = String((await trx('catalog.seasons')
      .insert({ tenant_id: M, key: `it17_${Date.now() % 100000}`, name: `${MARCA} temporada`, date_rule: 'fija', sort_order: 999 })
      .returning('id'))[0].id);
    id['camp'] = String((await trx('budget.campaigns').insert({ tenant_id: M, name: `${MARCA} Tianguis`,
      campaign_type: 'promociones', status: 'activa', start_date: '2027-02-01', end_date: '2027-03-31' }).returning('id'))[0].id);

    // ⭐ De aquí en adelante, como la app: `app_runtime`, bajo RLS (ley 8: nunca como superusuario).
    await trx.raw('SET LOCAL ROLE app_runtime');
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('la migración corre dos veces y deja lo mismo: 4 tablas con RLS forzado, el mapa de las dos máquinas y la llave sólo para la jefatura', () => {
    expect(huella2).toBe(huella1);
    const h = JSON.parse(huella1);
    expect(h.tablas).toBe('mkt_supplier_plan_files:true/true,mkt_supplier_plan_lines:true/true,mkt_supplier_plan_link_log:true/true,mkt_supplier_plans:true/true');
    expect(h.politicas).toBe(4);
    expect(h.mapa).toBe([
      'mkt_supplier_plan:->borrador', 'mkt_supplier_plan:borrador>cancelado', 'mkt_supplier_plan:borrador>comprometido',
      'mkt_supplier_plan:comprometido>cancelado', 'mkt_supplier_plan:comprometido>cerrado',
      'mkt_supplier_plan_line:->activo', 'mkt_supplier_plan_line:activo>cancelado',
    ].join(','));
    expect(h.vista).toContain('security_invoker=true');
    expect(h.llave).toBe('jefe_marketing=true,marketing=null');
    const priv = String(h.privilegios).split(',');
    // El plan, su evidencia y el historial de ligas nunca se borran; el historial tampoco se reescribe.
    expect(priv.filter((p) => /^(mkt_supplier_plans|mkt_supplier_plan_files|mkt_supplier_plan_link_log):(DELETE|TRUNCATE)$/.test(p))).toEqual([]);
    expect(priv).not.toContain('mkt_supplier_plan_link_log:UPDATE');
    expect(priv).toContain('mkt_supplier_plan_lines:DELETE');
    expect(priv).toContain('v_mkt_supplier_plan_progress:SELECT');
  });

  it('el año del plan sale de la fecha de inicio: febrero abre el año y enero cierra el anterior (D45)', async () => {
    const { rows } = await trx.raw(`
      SELECT commercial.mkt_plan_year('2027-02-01') AS feb, commercial.mkt_plan_year('2027-01-31') AS ene,
             commercial.mkt_plan_year('2027-12-31') AS dic, commercial.mkt_plan_year('2028-01-31') AS ene_sig`);
    expect(rows[0]).toEqual({ feb: 2027, ene: 2026, dic: 2027, ene_sig: 2027 });
  });

  it('uno vigente por proveedor y año; un plan cancelado no ocupa el lugar', async () => {
    const primero = await plan(id['p1']);
    const doble = await falla((sp) => sp('commercial.mkt_supplier_plans')
      .insert({ tenant_id: M, supplier_id: id['p1'], plan_year: 2027, created_by: AUX.id }));
    expect(doble.code).toBe('23505');
    expect(doble.message).toContain('ux_mkt_supplier_plans_vigente');

    const sinMotivo = await falla((sp) => sp('commercial.mkt_supplier_plans').where({ id: primero })
      .update({ status: 'cancelado', cancelled_by: JEFE.id, cancelled_at: sp.fn.now() }));
    expect(sinMotivo.message).toContain('mkt_supplier_plans_motivo_chk');

    await trx('commercial.mkt_supplier_plans').where({ id: primero }).update({
      status: 'cancelado', cancelled_by: JEFE.id, cancelled_by_username: JEFE.username, cancelled_at: trx.fn.now(),
      cancel_reason: 'El proveedor mandó otro plan',
    });
    id['planA'] = await plan(id['p1']);
    expect(id['planA']).not.toBe(primero);
    // El rastro del estado lo deja la máquina compartida, con su motivo.
    const rastro = await trx('analytics.state_transitions')
      .where({ machine: 'mkt_supplier_plan', entity_id: primero }).orderBy('changed_at').select('from_status', 'to_status', 'reason');
    expect(rastro).toEqual([
      { from_status: null, to_status: 'borrador', reason: null },
      { from_status: 'borrador', to_status: 'cancelado', reason: 'El proveedor mandó otro plan' },
    ]);
  });

  it('el estado pasa sólo por el mapa, y el proveedor, el año y quién comprometió no se reescriben', async () => {
    const directo = await falla((sp) => sp('commercial.mkt_supplier_plans').insert({
      tenant_id: M, supplier_id: id['p2'], plan_year: 2028, created_by: AUX.id, status: 'comprometido',
      committed_by: JEFE.id, committed_at: sp.fn.now(),
    }));
    expect(directo.message).toContain('FUERA_DEL_MAPA');

    const otroProveedor = await falla((sp) => sp('commercial.mkt_supplier_plans').where({ id: id['planA'] })
      .update({ supplier_id: id['p2'] }));
    expect(otroProveedor.message).toContain('PLAN_IDENTIDAD_FIJA');

    const sinQuien = await falla((sp) => sp('commercial.mkt_supplier_plans').where({ id: id['planA'] })
      .update({ status: 'comprometido', committed_at: sp.fn.now() }));
    expect(sinQuien.message).toContain('mkt_supplier_plans_estado_chk');
  });

  it('los renglones: doce meses de febrero a enero, valor mayor a cero, temporada o campaña, y lo que no es dinero se describe', async () => {
    const A = id['planA'];
    id['L1'] = await ponerRenglon(trx, A, { month: '2027-03-01', campaign_id: id['camp'], amount_mxn_before_vat: 10000 });
    id['L2'] = await ponerRenglon(trx, A, {
      month: '2028-01-01', season_id: id['temporada'], support_type: 'producto',
      description: 'Exhibidor con producto surtido', amount_mxn_before_vat: 5000,
    });
    id['L3'] = await ponerRenglon(trx, A, { month: '2027-06-01', support_type: 'promocional', description: 'Playeras', amount_mxn_before_vat: 2000 });
    const quitar = await ponerRenglon(trx, A, { month: '2027-09-01' });
    // En borrador se quita sin rastro de negocio: todavía no es una promesa.
    expect(await trx('commercial.mkt_supplier_plan_lines').where({ id: quitar }).del()).toBe(1);

    const frenos: Array<[Record<string, unknown>, string]> = [
      [{ month: '2027-01-01' }, 'mkt_supplier_plan_lines_month_chk'],
      [{ month: '2028-02-01' }, 'mkt_supplier_plan_lines_month_chk'],
      [{ month: '2027-03-15' }, 'mkt_supplier_plan_lines_month_chk'],
      [{ amount_mxn_before_vat: 0 }, 'mkt_supplier_plan_lines_amount_chk'],
      [{ amount_mxn_before_vat: -50 }, 'mkt_supplier_plan_lines_amount_chk'],
      [{ support_type: 'producto' }, 'mkt_supplier_plan_lines_description_chk'],
      [{ description: '   ' }, 'mkt_supplier_plan_lines_description_chk'],
      [{ season_id: id['temporada'], campaign_id: id['camp'] }, 'mkt_supplier_plan_lines_temporada_chk'],
      [{ channel: 'mostrador' }, 'mkt_supplier_plan_lines_channel_chk'],
    ];
    for (const [o, restriccion] of frenos) {
      const r = await falla((sp) => ponerRenglon(sp, A, o));
      expect({ o, msg: r.message.includes(restriccion) }).toEqual({ o, msg: true });
    }
    // El año viaja en la llave: un renglón que dice 2028 no cabe en un plan 2027.
    const otroAnio = await falla((sp) => ponerRenglon(sp, A, { plan_year: 2028, month: '2028-03-01' }));
    expect(otroAnio.code).toBe('23503');
  });

  it('un plan comprometido no se edita, se ajusta con motivo y llave; repetir el ajuste no duplica (D47, ley 6)', async () => {
    const A = id['planA'];
    await comprometer(trx, A);
    // «Si ya estaba comprometido, no cambia quién ni cuándo».
    const reescribir = await falla((sp) => sp('commercial.mkt_supplier_plans').where({ id: A }).update({ committed_by: AUX.id }));
    expect(reescribir.message).toContain('PLAN_SELLADO');
    const regresar = await falla((sp) => sp('commercial.mkt_supplier_plans').where({ id: A }).update({
      status: 'borrador', committed_by: null, committed_by_username: null, committed_at: null,
    }));
    expect(regresar.message).toMatch(/PLAN_SELLADO|FUERA_DEL_MAPA/);

    expect((await falla((sp) => sp('commercial.mkt_supplier_plan_lines').where({ id: id['L1'] })
      .update({ amount_mxn_before_vat: 12000 }))).message).toContain('RENGLON_ASENTADO');
    expect((await falla((sp) => sp('commercial.mkt_supplier_plan_lines').where({ id: id['L1'] }).del())).message)
      .toContain('RENGLON_ASENTADO');
    expect((await falla((sp) => ponerRenglon(sp, A, { month: '2027-08-01' }))).message).toContain('RENGLON_AJUSTE');

    const llave = '00000000-0000-4000-8000-000000000017';
    id['L5'] = await ponerRenglon(trx, A, { month: '2027-08-01', adjust_reason: 'Se sumó la feria de julio', idempotency_key: llave });
    const repetido = await falla((sp) => ponerRenglon(sp, A, { month: '2027-08-01', adjust_reason: 'Se sumó la feria de julio', idempotency_key: llave }));
    expect(repetido.code).toBe('23505');
    expect(repetido.message).toContain('ux_mkt_supplier_plan_lines_idempotency');

    // Cancelar un renglón sí: con quién, cuándo y por qué; y un cancelado no vuelve.
    await trx('commercial.mkt_supplier_plan_lines').where({ id: id['L3'] }).update({
      status: 'cancelado', cancelled_by: JEFE.id, cancelled_by_username: JEFE.username, cancelled_at: trx.fn.now(),
      cancel_reason: 'El proveedor ya no da playeras',
    });
    const revivir = await falla((sp) => sp('commercial.mkt_supplier_plan_lines').where({ id: id['L3'] }).update({
      status: 'activo', cancelled_by: null, cancelled_by_username: null, cancelled_at: null, cancel_reason: null,
    }));
    expect(revivir.message).toContain('FUERA_DEL_MAPA');
  });

  it('la liga del acuerdo: mismo proveedor y mismo año por la fecha de inicio, también «hasta agotar» y cruzando a enero', async () => {
    id['aAut'] = await ponerAcuerdo(trx, { supplier: id['p1'], desde: '2027-03-10', monto: 3000, line: id['L1'] });
    const log = await trx('commercial.mkt_supplier_plan_link_log').where({ agreement_id: id['aAut'] })
      .select('from_line_id', 'to_line_id', 'reason', 'actor', 'actor_source');
    expect(log).toEqual([{ from_line_id: null, to_line_id: id['L1'], reason: null, actor: AUX.id, actor_source: 'created_by' }]);

    // Enero de 2028 es del plan 2027: liga sin freno, aunque el acuerdo diga «hasta agotar».
    id['aVig'] = await ponerAcuerdo(trx, { supplier: id['p1'], desde: '2028-01-15', status: 'vigente', monto: 2000, line: id['L2'], agotar: true });

    const frenos: Array<[Parameters<typeof acuerdo>[0], string]> = [
      [{ supplier: id['p2'], desde: '2027-03-10', line: id['L1'] }, 'PLAN_LIGA_OTRO_PROVEEDOR'],
      [{ supplier: id['p1'], desde: '2027-01-20', line: id['L1'] }, 'PLAN_LIGA_OTRO_ANIO'],
      [{ supplier: id['p1'], desde: '2028-02-01', line: id['L1'] }, 'PLAN_LIGA_OTRO_ANIO'],
      [{ supplier: null, desde: '2027-03-10', line: id['L1'] }, 'PLAN_LIGA_SIN_PROVEEDOR'],
      [{ supplier: id['p1'], desde: '2027-03-10', line: id['L1'], origin: 'campana' }, 'promo_agreements_plan_link_chk'],
      [{ supplier: id['p1'], desde: '2027-06-10', line: id['L3'] }, 'PLAN_LIGA_RENGLON_CANCELADO'],
    ];
    for (const [o, codigo] of frenos) {
      const r = await falla((sp) => ponerAcuerdo(sp, o));
      expect({ o: codigo, msg: r.message.includes(codigo) }).toEqual({ o: codigo, msg: true });
    }
  });

  it('una edición que deja la liga sin sentido se frena, y corregirla pide motivo y deja quién, de cuál a cuál y por qué', async () => {
    expect((await falla((sp) => sp('commercial.promo_agreements').where({ id: id['aAut'] })
      .update({ vigencia_desde: '2027-01-05', vigencia_hasta: '2027-01-25' }))).message).toContain('PLAN_LIGA_OTRO_ANIO');
    expect((await falla((sp) => sp('commercial.promo_agreements').where({ id: id['aAut'] })
      .update({ supplier_id: id['p2'] }))).message).toContain('PLAN_LIGA_OTRO_PROVEEDOR');

    id['aBorr'] = await ponerAcuerdo(trx, { supplier: id['p1'], desde: '2027-03-12', status: 'borrador', monto: 9999, line: id['L1'] });
    expect((await falla((sp) => sp('commercial.promo_agreements').where({ id: id['aBorr'] })
      .update({ supplier_plan_line_id: id['L5'] }))).message).toContain('PLAN_LIGA_SIN_MOTIVO');

    await trx.transaction(async (sp) => {
      await sp.raw(`SELECT set_config('app.actor', ?, true), set_config('app.reason', ?, true)`,
        [JEFE.id, 'Era la feria de julio, no el Tianguis']);
      await sp('commercial.promo_agreements').where({ id: id['aBorr'] }).update({ supplier_plan_line_id: id['L5'] });
      await sp.raw(`SELECT set_config('app.actor', '', true), set_config('app.reason', '', true)`);
    });
    const log = await trx('commercial.mkt_supplier_plan_link_log').where({ agreement_id: id['aBorr'] })
      .orderBy('changed_at').orderBy('from_line_id', 'desc').select('from_line_id', 'to_line_id', 'reason', 'actor', 'actor_source');
    expect(log).toEqual([
      { from_line_id: null, to_line_id: id['L1'], reason: null, actor: AUX.id, actor_source: 'created_by' },
      { from_line_id: id['L1'], to_line_id: id['L5'], reason: 'Era la feria de julio, no el Tianguis', actor: JEFE.id, actor_source: 'app.actor' },
    ]);
  });

  it('el avance para Compras: conteos y porcentajes sumados a mano, sin un solo monto (D49)', async () => {
    // Comprometido del plan A = L1 10,000 + L2 5,000 + L5 1,000 = 16,000 (L3, 2,000, cancelado: no entra).
    // Firmado = aAut 3,000 (autorizado) + aVig 2,000 (vigente) + 1,500 (cerrado) + uno autorizado SIN monto, que
    //   se cuenta aparte = 6,500 en 4 acuerdos. No entran: aBorr 9,999 (borrador), 8,888 (cancelado),
    //   7,777 (autorizado pero descartado) ni 1,000 (no cumplió, aparte).
    // signed_pct = 6,500 / 16,000 = 40.625 % → 40.6 · fulfilled_pct = 1,500 / 16,000 = 9.375 % → 9.4
    await ponerAcuerdo(trx, { supplier: id['p1'], desde: '2027-03-20', status: 'cerrado', monto: 1500, line: id['L1'] });
    await ponerAcuerdo(trx, { supplier: id['p1'], desde: '2027-08-05', status: 'no_cumplio', monto: 1000, line: id['L5'] });
    await ponerAcuerdo(trx, { supplier: id['p1'], desde: '2027-08-06', monto: null, line: id['L5'] });
    await ponerAcuerdo(trx, { supplier: id['p1'], desde: '2027-03-21', status: 'cancelado', monto: 8888, line: id['L1'] });
    await ponerAcuerdo(trx, { supplier: id['p1'], desde: '2027-03-22', monto: 7777, line: id['L1'], descartado: true });
    // Un plan en borrador de otro proveedor: se ve, pero sin porcentaje («por comprometer»).
    const B = await plan(id['p2']);
    await ponerRenglon(trx, B, { amount_mxn_before_vat: 4000 });

    const filas = await trx('commercial.v_mkt_supplier_plan_progress').whereIn('plan_id', [id['planA'], B]).orderBy('status', 'desc');
    expect(filas.map((f) => ({ ...f, signed_pct: f.signed_pct === null ? null : Number(f.signed_pct),
      fulfilled_pct: f.fulfilled_pct === null ? null : Number(f.fulfilled_pct) }))).toEqual([
      { tenant_id: M, plan_id: id['planA'], supplier_id: id['p1'], plan_year: 2027, status: 'comprometido', lines_active: 3,
        agreements_signed: 4, agreements_signed_without_amount: 1, agreements_fulfilled: 1, agreements_not_fulfilled: 1,
        signed_pct: 40.6, fulfilled_pct: 9.4 },
      { tenant_id: M, plan_id: B, supplier_id: id['p2'], plan_year: 2027, status: 'borrador', lines_active: 1,
        agreements_signed: 0, agreements_signed_without_amount: 0, agreements_fulfilled: 0, agreements_not_fulfilled: 0,
        signed_pct: null, fulfilled_pct: null },
    ]);
    // Ninguna columna de la vista es dinero (la ve Compras): los únicos números con decimales son los porcentajes.
    const { rows } = await trx.raw(`SELECT column_name, data_type FROM information_schema.columns
                                     WHERE table_schema = 'commercial' AND table_name = 'v_mkt_supplier_plan_progress'
                                       AND data_type NOT IN ('uuid', 'integer', 'smallint', 'character varying', 'text')
                                     ORDER BY ordinal_position`);
    expect(rows).toEqual([
      { column_name: 'signed_pct', data_type: 'numeric' },
      { column_name: 'fulfilled_pct', data_type: 'numeric' },
    ]);
  });

  it('otro tenant no ve nada, ni por la tabla ni por la vista, y no puede escribir en el de Mega Dulces (ley 8)', async () => {
    await trx.transaction(async (sp) => {
      await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [OTRO]);
      expect(await sp('commercial.mkt_supplier_plans').count('* as n').first()).toEqual({ n: '0' });
      expect(await sp('commercial.mkt_supplier_plan_lines').count('* as n').first()).toEqual({ n: '0' });
      expect(await sp('commercial.v_mkt_supplier_plan_progress').count('* as n').first()).toEqual({ n: '0' });
      expect(await sp('commercial.mkt_supplier_plan_link_log').count('* as n').first()).toEqual({ n: '0' });
      await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    });
    const ajeno = await falla(async (sp) => {
      await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [OTRO]);
      await sp('commercial.mkt_supplier_plans').insert({ tenant_id: M, supplier_id: id['p2'], plan_year: 2029, created_by: AUX.id });
    });
    expect(ajeno.code).toBe('42501');
  });

  it('la app no borra planes, evidencia ni historial de ligas, ni reescribe el historial', async () => {
    expect((await falla((sp) => sp('commercial.mkt_supplier_plans').where({ id: id['planA'] }).del())).code).toBe('42501');
    expect((await falla((sp) => sp('commercial.mkt_supplier_plan_files').where({ plan_id: id['planA'] }).del())).code).toBe('42501');
    expect((await falla((sp) => sp('commercial.mkt_supplier_plan_link_log').where({ agreement_id: id['aBorr'] })
      .update({ reason: 'otro' }))).code).toBe('42501');
  });

  it('el down deshace exactamente lo que hizo el up: sin tablas, columna, disparadores, mapa ni llave (el rastro se queda)', async () => {
    await trx.raw('RESET ROLE');
    const rastroAntes = (await trx('analytics.state_transitions').where('machine', 'like', 'mkt_supplier_plan%').count('* as n').first())?.n;
    const req = createRequire(__filename);
    await (req(resolvePath(__dirname, MIG_R13)) as { down: (k: Knex) => Promise<void> }).down(trx);
    const { rows } = await trx.raw(`
      SELECT (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
               WHERE n.nspname = 'commercial' AND (c.relname LIKE 'mkt_supplier_plan%' OR c.relname = 'v_mkt_supplier_plan_progress'))::int AS objetos,
             (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'commercial'
               AND table_name = 'promo_agreements' AND column_name = 'supplier_plan_line_id')::int AS columna,
             (SELECT count(*) FROM pg_trigger tg JOIN pg_class c ON c.oid = tg.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
               WHERE NOT tg.tgisinternal AND n.nspname = 'commercial' AND tg.tgname LIKE 'trg_promo_agreements_plan%')::int AS disparadores,
             (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
               WHERE n.nspname = 'commercial' AND (p.proname LIKE 'mkt_supplier_plan%' OR p.proname LIKE 'promo_agreements_plan_link%'
                     OR p.proname = 'mkt_plan_year'))::int AS funciones,
             (SELECT count(*) FROM analytics.state_machine_transitions WHERE machine LIKE 'mkt_supplier_plan%')::int AS mapa,
             (SELECT count(*) FROM identity.role_permissions WHERE permissions -> 'MKT_SUPPLIER_PLANS_AUTORIZAR' IS NOT NULL)::int AS llave`);
    expect(rows[0]).toEqual({ objetos: 0, columna: 0, disparadores: 0, funciones: 0, mapa: 0, llave: 0 });
    expect((await trx('analytics.state_transitions').where('machine', 'like', 'mkt_supplier_plan%').count('* as n').first())?.n)
      .toBe(rastroAntes);
  });
});
