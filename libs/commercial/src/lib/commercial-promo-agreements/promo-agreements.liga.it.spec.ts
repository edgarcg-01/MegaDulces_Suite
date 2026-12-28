/**
 * `[PAM.1.7]` R1.3 · C2b — La liga del acuerdo MKTN001 a un renglón del plan del proveedor, contra Postgres real, con el
 * ROL DE LA APP (`app_runtime`, bajo RLS) y con lo que manda la pantalla (ley 6). Ficha R1.3 de
 * `FASE_PAM_PLAN_ANUAL_MERCADOTECNIA.md`, «A qué plan y renglón va un acuerdo», «Por dónde pasa cada camino que
 * escribe» y «Pruebas».
 *
 * Corre sólo con `TP_IT_DB` apuntando a una base LOCAL (nunca prod: se verifica el `system_identifier`). Todo pasa
 * dentro de una transacción que se revierte, y el esquema es el del repo: lo que haya en esa base se aparta y se
 * construye con las migraciones, como en `supplier-plans.service.it.spec.ts`.
 *
 * ⚠️ NO MEDIDO aquí: «ligar mientras otro cancela el renglón» y «comprometer mientras se autoriza un acuerdo sin renglón»
 * se serializan por el candado, pero verlo esperar necesita dos conexiones, y el esquema de esta prueba no existe
 * fuera de su transacción. Va con la simulación de C4. Lo que sí se mide: cada camino toma el candado de su proveedor y
 * año, y sin él no lo tendría (el último caso).
 *
 * Los montos del avance están sumados a mano en el comentario de su caso, no salen del código (ley 16).
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import { randomUUID } from 'node:crypto';
import knexFactory, { type Knex } from 'knex';
import { HttpException } from '@nestjs/common';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { SupplierPlansService } from '../commercial-supplier-plans/supplier-plans.service';
import { PromoAgreementsService, type CrearAcuerdoDto } from './promo-agreements.service';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000e0e1b';
const JEFE = { id: '00000000-0000-0000-0000-0000000c0c1b', username: 'mkt_it_jefe' };
const AUX = { id: '00000000-0000-0000-0000-0000000a0a1b', username: 'mkt_it_aux' };
const MARCA = `IT-PAM17L-${Date.now()}`;
const DIR = '../../../../../database/migrations-newdb/';
const MIGS = [
  `${DIR}20260928120000_commercial_promo_agreements.js`,
  `${DIR}20261121090019_mkt32_promo_agreements_ciclo_proveedor.js`,
  `${DIR}20261223132102_pam_1_2_acuerdo_nace_en_el_calendario.js`,
  `${DIR}20261223193928_pam_1_7_plan_del_proveedor.js`,
];
// ⚠️ Las mismas tablas y en el mismo orden que las otras pruebas de Acuerdos contra base real: en el CI corren a la
// vez, y quien toma primero `promo_agreement_media` hace esperar a la otra en vez de trabarse con ella.
const TABLAS = [
  'promo_agreement_media', 'promo_agreement_files', 'promo_agreement_codes', 'promo_agreement_channels', 'promo_agreements',
  'mkt_supplier_plan_link_log', 'mkt_supplier_plan_files', 'mkt_supplier_plan_lines', 'mkt_supplier_plans',
  'mkt_activities', 'mkt_media', 'mkt_opportunity_reasons',
];
const FUNCIONES_R13 = ['mkt_supplier_plans_guard', 'mkt_supplier_plan_lines_guard', 'promo_agreements_plan_link_guard',
  'promo_agreements_plan_link_log'];

const base = baseRealDisponible('la prueba de la liga del acuerdo al plan no corre', '[PAM.1.7]');
const suite = base.medir ? describe : describe.skip;
const titulo = base.medir
  ? '[PAM.1.7] La liga del acuerdo a su renglón del plan, contra Postgres real, con el rol de la app (transacción revertida)'
  : '[PAM.1.7] NO MEDIDO — sin TP_IT_DB local la prueba de la liga del acuerdo al plan no corre';

async function resultado<T>(p: Promise<T>): Promise<{ status: number; body: Record<string, unknown> }> {
  try {
    return { status: 200, body: (await p) as unknown as Record<string, unknown> };
  } catch (e) {
    if (e instanceof HttpException) return { status: e.getStatus(), body: e.getResponse() as Record<string, unknown> };
    return { status: 500, body: { message: (e as Error).message } };
  }
}

const pdf = () => ({ buffer: Buffer.from(`%PDF-1.7\n${MARCA}\n%%EOF`), size: 40, originalname: 'correo del proveedor.pdf' });

suite(titulo, () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let planes: SupplierPlansService;
  let acuerdos: PromoAgreementsService;
  const id: Record<string, string> = {};
  /** Los renglones de cada plan por mes (`YYYY-MM`). */
  const renglones: Record<string, Record<string, string>> = {};
  let folio = 0;

  /** El alta tal como la manda la pantalla: nace del plan del proveedor, con su proveedor del catálogo. */
  const alta = (extra: Partial<CrearAcuerdoDto> = {}): CrearAcuerdoDto => ({
    empresa: 'Mega Dulces',
    proveedor: MARCA,
    supplier_id: id['pA'],
    fecha_negociacion: '2026-12-20',
    vigencia_desde: '2027-03-05',
    vigencia_hasta: '2027-03-25',
    mecanica: '2x1 en la presentación de 12',
    recurso: 'proveedor_sin_cargo',
    monto: 1000,
    canales: [{ canal: 'preventa' }],
    origin: 'plan_proveedor',
    activity_id: id['top'],
    moves: 'pull',
    media_none: true,
    ...extra,
  });

  const renglon = (o: Record<string, unknown> = {}) => ({
    month: '2027-03-01', activity_id: id['top'], channel: 'punto_venta', support_type: 'dinero', amount_mxn_before_vat: '5,000.00', ...o,
  });

  /** Abre el plan 2027 del proveedor con un renglón por mes; si `comprometer`, sube la aceptación y lo compromete. */
  async function plan(clave: string, supplier: string, meses: string[], comprometer = true): Promise<string> {
    const p = (await planes.crearPlan({ supplier_id: supplier, plan_year: 2027 }, AUX)).id;
    await planes.guardarRenglones(p, { version: 1, lines: meses.map((m) => renglon({ month: `${m}-01` })) }, AUX);
    if (comprometer) {
      await planes.subirEvidencia(p, pdf(), { kind: 'aceptacion' }, AUX);
      await planes.comprometer(p, JEFE);
    }
    const filas = (await trx('commercial.mkt_supplier_plan_lines').where({ plan_id: p })
      .select('id', trx.raw(`to_char(month, 'YYYY-MM') AS m`))) as Array<{ id: string; m: string }>;
    renglones[clave] = Object.fromEntries(filas.map((f) => [f.m, String(f.id)]));
    return p;
  }

  /** Un acuerdo tal como queda en la base, sin pasar por el servicio (lo de antes de R1.2 o de C2b). */
  const ponerAcuerdo = async (o: {
    supplier: string | null; desde: string; status: string; origin?: string | null; line?: string | null; monto?: number | null;
  }): Promise<string> => {
    const firmado = o.status !== 'borrador' && o.status !== 'cancelado';
    const clasificado = o.origin !== null && o.origin !== undefined;
    const [y, m, d] = o.desde.split('-').map(Number);
    const hasta = new Date(Date.UTC(y, m - 1, d + 20)).toISOString().slice(0, 10);
    return String((await trx('commercial.promo_agreements').insert({
      tenant_id: M, folio: o.status === 'borrador' ? null : `IT17L-${++folio}`, empresa: 'Mega Dulces', proveedor: MARCA,
      supplier_id: o.supplier, apoyo: 'sell_out', fecha_negociacion: '2026-12-20', vigencia_desde: o.desde, vigencia_hasta: hasta,
      mecanica: '2x1', presupuesto_tipo: 'topado', recurso: 'proveedor_sin_cargo', status: o.status,
      monto: o.monto === undefined ? 1000 : o.monto,
      authorized_by: firmado ? JEFE.id : null, authorized_by_username: firmado ? JEFE.username : null,
      authorized_at: firmado ? trx.fn.now() : null,
      cierre_motivo: o.status === 'cancelado' ? 'Se cayó' : null, closed_at: o.status === 'cancelado' ? trx.fn.now() : null,
      origin: clasificado ? o.origin : null, activity_id: clasificado ? id['top'] : null, moves: clasificado ? 'pull' : null,
      media_none: clasificado, classified_at: clasificado ? trx.fn.now() : null, classified_by: clasificado ? AUX.id : null,
      campaign_id: o.origin === 'campana' ? id['camp'] : null,
      created_by: AUX.id, created_by_username: AUX.username, supplier_plan_line_id: o.line ?? null,
    }).returning('id'))[0].id);
  };

  /** El historial de la liga de un acuerdo (dentro de la transacción `now()` no cambia: se compara sin orden). */
  const historial = async (agreementId: string) =>
    (await trx('commercial.mkt_supplier_plan_link_log').where({ agreement_id: agreementId })
      .select('from_line_id', 'to_line_id', 'reason', 'actor', 'actor_source')) as Array<Record<string, unknown>>;

  const ligaGuardada = async (agreementId: string): Promise<string | null> =>
    ((await trx('commercial.promo_agreements').where({ id: agreementId }).first('supplier_plan_line_id')) as { supplier_plan_line_id: string | null })
      .supplier_plan_line_id;

  /** ¿Esta conexión tiene el candado de ese proveedor y año? Un candado de 64 bits viaja partido en `classid` y `objid`. */
  const tiene = async (proveedor: string, anio: number): Promise<boolean> => {
    const { rows } = await trx.raw(
      `SELECT count(*)::int AS n FROM pg_locks
        WHERE locktype = 'advisory' AND pid = pg_backend_pid() AND granted
          AND ((classid::bigint << 32) | objid::bigint) = hashtextextended(?, 0)`,
      [`mkt_supplier_plan:${M}:${proveedor}:${anio}`]);
    return rows[0].n === 1;
  };

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    // El otro tenant va ANTES de la migración: el mapa de estados se siembra para los tenants que existen.
    await trx.raw(`INSERT INTO identity.tenants (id, slug, nombre) VALUES (?, 'pam17l-it-otro', 'Otro tenant (prueba)')
                   ON CONFLICT (id) DO NOTHING`, [OTRO]);
    await trx.raw('CREATE SCHEMA pam17l_it_aparte');
    for (const t of TABLAS) {
      if ((await trx.raw('SELECT to_regclass(?) AS r', [`commercial.${t}`])).rows[0].r) {
        await trx.raw(`ALTER TABLE commercial.${t} SET SCHEMA pam17l_it_aparte`);
      }
    }
    const { rows: viejos } = await trx.raw(`
      SELECT tg.tgname, c.relname FROM pg_trigger tg
        JOIN pg_class c ON c.oid = tg.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
        JOIN pg_proc p ON p.oid = tg.tgfoid JOIN pg_namespace pn ON pn.oid = p.pronamespace
       WHERE n.nspname = 'pam17l_it_aparte' AND NOT tg.tgisinternal AND pn.nspname = 'commercial' AND p.proname = ANY(?)`,
      [FUNCIONES_R13]);
    for (const v of viejos as Array<{ tgname: string; relname: string }>) {
      await trx.raw(`DROP TRIGGER ${v.tgname} ON pam17l_it_aparte.${v.relname}`);
    }
    const req = createRequire(__filename);
    for (const m of MIGS) await (req(resolvePath(__dirname, m)) as { up: (k: Knex) => Promise<void> }).up(trx);
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);

    id['top'] = String((await trx('commercial.mkt_activities').where({ tenant_id: M, code: 'top_52' }).first('id')).id);
    const sufijo = Date.now() % 100000;
    const proveedor = async (tenantId: string, code: string) =>
      String((await trx('catalog.suppliers').insert({ tenant_id: tenantId, code, name: `${MARCA} ${code}` }).returning('id'))[0].id);
    for (const k of ['pA', 'pB', 'pC', 'pD', 'pNo', 'pK']) id[k] = await proveedor(M, `IT17L${k.toUpperCase()}${sufijo}`);
    id['pOtro'] = await proveedor(OTRO, `IT17LO${sufijo}`);
    id['camp'] = String((await trx('budget.campaigns').insert({ tenant_id: M, name: `${MARCA} Tianguis`,
      campaign_type: 'promociones', status: 'activa', start_date: '2027-02-01', end_date: '2027-03-31' }).returning('id'))[0].id);
    // El plan de otro tenant, con su renglón: para el tenant de la prueba no existe.
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [OTRO]);
    // La lista sólo se siembra para Mega Dulces: el otro tenant necesita su propia actividad (la FK es por tenant).
    const topOtro = String((await trx('commercial.mkt_activities')
      .insert({ tenant_id: OTRO, code: 'top_52', label: 'TOP 52' }).returning('id'))[0].id);
    const planOtro = String((await trx('commercial.mkt_supplier_plans')
      .insert({ tenant_id: OTRO, supplier_id: id['pOtro'], plan_year: 2027, created_by: AUX.id }).returning('id'))[0].id);
    id['renglonOtro'] = String((await trx('commercial.mkt_supplier_plan_lines').insert({
      tenant_id: OTRO, plan_id: planOtro, plan_year: 2027, month: '2027-03-01', activity_id: topOtro, channel: 'punto_venta',
      support_type: 'dinero', amount_mxn_before_vat: 1000, created_by: AUX.id,
    }).returning('id'))[0].id);
    id['acuerdoOtro'] = String((await trx('commercial.promo_agreements').insert({
      tenant_id: OTRO, empresa: 'Otra', proveedor: MARCA, supplier_id: id['pOtro'], apoyo: 'sell_out', fecha_negociacion: '2026-12-20',
      vigencia_desde: '2027-03-05', vigencia_hasta: '2027-03-25', mecanica: '2x1', presupuesto_tipo: 'topado',
      recurso: 'proveedor_sin_cargo', status: 'borrador', origin: 'plan_proveedor', activity_id: topOtro, moves: 'pull',
      media_none: true, classified_at: trx.fn.now(), classified_by: AUX.id, created_by: AUX.id, created_by_username: AUX.username,
    }).returning('id'))[0].id);
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);

    // ⭐ De aquí en adelante, como la app: `app_runtime`, bajo RLS (ley 8: nunca como superusuario).
    await trx.raw('SET LOCAL ROLE app_runtime');

    // Los servicios de verdad, con la transacción de la prueba en lugar de la del request (cada `run` es un savepoint).
    const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
    let n = 0;
    const storage = {
      putBuffer: async (_b: Buffer, _t: string, folder: string, nombre: string) => ({ key: `${folder}/${++n}-${nombre}` }),
      remove: async () => undefined,
      signedUrl: async (key: string) => `https://almacen.invalid/${key}?firmada`,
    };
    const ctx = { requireTenantId: () => M };
    const alcance = { current: async () => ({ dims: { warehouse: { mode: 'all', values: [] } } }), assertCanRead: async () => undefined };
    planes = new SupplierPlansService(tk as never, ctx as never, storage as never);
    acuerdos = new PromoAgreementsService(tk as never, ctx as never, alcance as never, storage as never);

    id['planA'] = await plan('A', id['pA'], ['2027-03', '2027-04', '2028-01']);
    id['planB'] = await plan('B', id['pB'], ['2027-03'], false);
    id['planC'] = await plan('C', id['pC'], ['2027-03']);
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('alta: un acuerdo del plan lleva el proveedor del catálogo (D50); sin plan, o con el plan en borrador, queda «del plan, sin renglón» y lo avisa (D44)', async () => {
    const sinProveedor = await resultado(acuerdos.crear(alta({ supplier_id: null }), AUX));
    expect(sinProveedor).toMatchObject({ status: 400, body: { codigo: 'sin_proveedor' } });
    expect(await trx('commercial.promo_agreements').where({ proveedor: MARCA }).count('* as n').first()).toEqual({ n: '0' });

    const sinPlan = await acuerdos.crear(alta({ supplier_id: id['pNo'] }), AUX);
    expect(sinPlan.supplier_plan_line_id).toBeNull();
    expect(sinPlan.plan_link_warnings).toEqual([{ code: 'del_plan_sin_renglon', message: expect.stringContaining('no tiene plan 2027') }]);
    id['borradorSinPlan'] = String(sinPlan['id']);

    const enBorrador = await acuerdos.crear(alta({ supplier_id: id['pB'] }), AUX);
    expect(enBorrador.plan_link_warnings[0]?.message).toContain('sigue en borrador');
    id['borradorPlanB'] = String(enBorrador['id']);
    const contraBorrador = await resultado(acuerdos.crear(alta({ supplier_id: id['pB'], supplier_plan_line_id: renglones['B']['2027-03'] }), AUX));
    expect(contraBorrador).toMatchObject({ status: 409, body: { codigo: 'plan_sin_comprometer' } });

    // El año del plan sale de la fecha de inicio (D45): el 20 de enero de 2027 es del plan 2026, que este proveedor no tiene.
    const enero = await acuerdos.crear(alta({ vigencia_desde: '2027-01-20', vigencia_hasta: '2027-02-10' }), AUX);
    expect(enero.plan_link_warnings).toEqual([{ code: 'del_plan_sin_renglon', message: expect.stringContaining('no tiene plan 2026') }]);
  });

  it('alta con el plan comprometido: el renglón es obligatorio, tiene que ser suyo y de su año, y la base anota quién ligó', async () => {
    const A = renglones['A'];
    expect(await resultado(acuerdos.crear(alta(), AUX))).toMatchObject({ status: 400, body: { codigo: 'sin_renglon' } });
    const ajeno = await resultado(acuerdos.crear(alta({ supplier_plan_line_id: renglones['C']['2027-03'] }), AUX));
    expect(ajeno).toMatchObject({ status: 400, body: { codigo: 'renglon_otro_proveedor' } });
    const otroAnio = await resultado(acuerdos.crear(alta({ vigencia_desde: '2028-03-05', vigencia_hasta: '2028-03-25', supplier_plan_line_id: A['2027-03'] }), AUX));
    expect(otroAnio).toMatchObject({ status: 400, body: { codigo: 'renglon_otro_anio' } });
    expect((await resultado(acuerdos.crear(alta({ supplier_plan_line_id: id['renglonOtro'] }), AUX))).body).toMatchObject({ codigo: 'renglon_no_existe' });
    expect((await resultado(acuerdos.crear(alta({ supplier_plan_line_id: 'no-es-un-id' }), AUX))).body).toMatchObject({ codigo: 'renglon_no_existe' });
    const campana = await resultado(acuerdos.crear(alta({ origin: 'campana', campaign_id: id['camp'], supplier_plan_line_id: A['2027-03'] }), AUX));
    expect(campana).toMatchObject({ status: 400, body: { codigo: 'liga_sin_plan' } });

    // El id puede llegar en mayúsculas: es el mismo renglón.
    const ligado = await acuerdos.crear(alta({ supplier_plan_line_id: A['2027-03'].toUpperCase() }), AUX);
    expect(ligado).toMatchObject({ supplier_plan_line_id: A['2027-03'], plan_link_warnings: [] });
    id['ligado'] = String(ligado['id']);
    expect(await ligaGuardada(id['ligado'])).toBe(A['2027-03']);
    expect(await historial(id['ligado'])).toEqual([
      { from_line_id: null, to_line_id: A['2027-03'], reason: null, actor: AUX.id, actor_source: 'app.actor' },
    ]);

    // Otro mes: cuenta completo en el renglón elegido y lo avisa sin frenar.
    const abril = await acuerdos.crear(alta({ vigencia_desde: '2027-04-02', vigencia_hasta: '2027-04-20', supplier_plan_line_id: A['2027-03'] }), AUX);
    expect(abril.plan_link_warnings).toEqual([{ code: 'mes_distinto', message: expect.stringMatching(/marzo de 2027.*abril de 2027/) }]);
    // Enero de 2028 es del plan 2027 (febrero a enero).
    const enero = await acuerdos.crear(alta({ vigencia_desde: '2028-01-10', vigencia_hasta: '2028-01-30', supplier_plan_line_id: A['2028-01'] }), AUX);
    expect(enero).toMatchObject({ supplier_plan_line_id: A['2028-01'], plan_link_warnings: [] });
  });

  it('editar el borrador: lo que no viene se conserva; cambiar el renglón pide motivo y queda en el historial; un cambio que deja la liga sin sentido se frena', async () => {
    const A = renglones['A'];
    const b = id['ligado'];
    const conservado = await acuerdos.editarBorrador(b, alta({ mecanica: '3x2' }), AUX);
    expect(conservado.supplier_plan_line_id).toBe(A['2027-03']);
    expect(await historial(b)).toHaveLength(1);

    const sinMotivo = await resultado(acuerdos.editarBorrador(b, alta({ supplier_plan_line_id: A['2027-04'] }), AUX));
    expect(sinMotivo).toMatchObject({ status: 400, body: { codigo: 'sin_motivo' } });
    expect(await ligaGuardada(b)).toBe(A['2027-03']);

    await acuerdos.editarBorrador(b, alta({ supplier_plan_line_id: A['2027-04'], plan_link_reason: 'Se pactó para abril' }), AUX);
    expect(await ligaGuardada(b)).toBe(A['2027-04']);
    expect(await historial(b)).toContainEqual(
      { from_line_id: A['2027-03'], to_line_id: A['2027-04'], reason: 'Se pactó para abril', actor: AUX.id, actor_source: 'app.actor' });

    // Cambiar de proveedor dejando el renglón: ese renglón ya no es suyo. No se escribe nada.
    const otroProveedor = await resultado(acuerdos.editarBorrador(b, alta({ supplier_id: id['pC'] }), AUX));
    expect(otroProveedor).toMatchObject({ status: 400, body: { codigo: 'renglon_otro_proveedor' } });
    expect(await trx('commercial.promo_agreements').where({ id: b }).first('supplier_id', 'supplier_plan_line_id'))
      .toEqual({ supplier_id: id['pA'], supplier_plan_line_id: A['2027-04'] });

    // Deja de nacer del plan: se quita el renglón, con motivo.
    await acuerdos.editarBorrador(b, alta({
      origin: 'campana', campaign_id: id['camp'], supplier_plan_line_id: null, plan_link_reason: 'No venía en su plan',
    }), AUX);
    expect(await trx('commercial.promo_agreements').where({ id: b }).first('origin', 'supplier_plan_line_id'))
      .toEqual({ origin: 'campana', supplier_plan_line_id: null });
    expect(await historial(b)).toHaveLength(3);
    expect(await historial(b)).toContainEqual(
      { from_line_id: A['2027-04'], to_line_id: null, reason: 'No venía en su plan', actor: AUX.id, actor_source: 'app.actor' });

    // Un borrador sin renglón que pasa a un proveedor con plan comprometido tiene que elegirlo.
    const aComprometido = await resultado(acuerdos.editarBorrador(id['borradorSinPlan'], alta(), AUX));
    expect(aComprometido).toMatchObject({ status: 400, body: { codigo: 'sin_renglon' } });
  });

  it('autorizar revisa la liga otra vez: con el plan ya comprometido no se firma sin renglón, ni contra un renglón cancelado, ni sin proveedor del catálogo', async () => {
    // Se capturó cuando el plan seguía en borrador; después la jefatura lo comprometió.
    id['planD'] = await plan('D', id['pD'], ['2027-03', '2027-04'], false);
    const D = renglones['D'];
    const temprano = String((await acuerdos.crear(alta({ supplier_id: id['pD'] }), AUX))['id']);
    await acuerdos.subirArchivo(temprano, pdf(), { kind: 'negociacion' }, AUX);
    await planes.subirEvidencia(id['planD'], pdf(), { kind: 'aceptacion' }, AUX);
    await planes.comprometer(id['planD'], JEFE);
    const sinRenglon = await resultado(acuerdos.autorizar(temprano, JEFE));
    expect(sinRenglon).toMatchObject({ status: 409, body: { codigo: 'sin_renglon' } });
    expect(await trx('commercial.promo_agreements').where({ id: temprano }).first('status', 'folio')).toEqual({ status: 'borrador', folio: null });
    expect(await acuerdos.ligarAlPlan(temprano, { supplier_plan_line_id: D['2027-03'] }, AUX))
      .toEqual({ id: temprano, supplier_plan_line_id: D['2027-03'], changed: true, warnings: [] });
    expect((await acuerdos.autorizar(temprano, JEFE))['status']).toBe('autorizado');
    id['firmadoD'] = temprano;

    // Ligado a abril; la jefatura cancela ese renglón (todavía sin firmados) y ya no se firma contra él.
    const abril = String((await acuerdos.crear(alta({ supplier_id: id['pD'], supplier_plan_line_id: D['2027-04'] }), AUX))['id']);
    await acuerdos.subirArchivo(abril, pdf(), { kind: 'negociacion' }, AUX);
    await planes.cancelarRenglon(id['planD'], D['2027-04'], { reason: 'El proveedor lo quitó' }, JEFE);
    expect((await resultado(acuerdos.autorizar(abril, JEFE))).body).toMatchObject({ codigo: 'renglon_cancelado' });
    // Al editar, la liga que ya estaba se conserva aunque su renglón se haya cancelado (C1).
    expect((await acuerdos.editarBorrador(abril, alta({ supplier_id: id['pD'], mecanica: '3x2' }), AUX)).supplier_plan_line_id).toBe(D['2027-04']);
    await acuerdos.corregirLiga(abril, { supplier_plan_line_id: D['2027-03'], reason: 'Su renglón se canceló' }, JEFE);
    expect((await acuerdos.autorizar(abril, JEFE))['status']).toBe('autorizado');

    // Un borrador del plan sin proveedor del catálogo, de antes de C2b: no se firma hasta que lo traiga.
    const viejo = String((await acuerdos.crear(alta({ supplier_id: id['pNo'] }), AUX))['id']);
    await acuerdos.subirArchivo(viejo, pdf(), { kind: 'negociacion' }, AUX);
    await trx('commercial.promo_agreements').where({ id: viejo }).update({ supplier_id: null });
    expect(await resultado(acuerdos.autorizar(viejo, JEFE))).toMatchObject({ status: 409, body: { codigo: 'sin_proveedor' } });
  });

  it('clasificar lo de antes: si nace del plan y el plan está comprometido, el renglón va en la misma transacción', async () => {
    const A = renglones['A'];
    // Monto pactado: $1,234.56 → 123456 centavos.
    id['viejoA'] = await ponerAcuerdo({ supplier: id['pA'], desde: '2027-03-10', status: 'autorizado', monto: 1234.56 });
    const sinRenglon = await resultado(acuerdos.clasificar(id['viejoA'], { origin: 'plan_proveedor', activity_id: id['top'], moves: 'pull', media_none: true }, AUX));
    expect(sinRenglon).toMatchObject({ status: 400, body: { codigo: 'sin_renglon' } });
    expect((await trx('commercial.promo_agreements').where({ id: id['viejoA'] }).first('origin')).origin).toBeNull();

    const r = await acuerdos.clasificar(id['viejoA'], {
      origin: 'plan_proveedor', activity_id: id['top'], moves: 'pull', media_none: true, supplier_plan_line_id: A['2027-03'],
    }, AUX);
    expect(r).toMatchObject({ id: id['viejoA'], clasificacion: { origin: 'plan_proveedor' }, plan_link_warnings: [] });
    expect(await ligaGuardada(id['viejoA'])).toBe(A['2027-03']);
    expect(await historial(id['viejoA'])).toEqual([
      { from_line_id: null, to_line_id: A['2027-03'], reason: null, actor: AUX.id, actor_source: 'app.actor' },
    ]);

    // Sin proveedor del catálogo no nace del plan; como campaña, sí se clasifica.
    const sinProveedor = await ponerAcuerdo({ supplier: null, desde: '2027-03-10', status: 'autorizado' });
    expect((await resultado(acuerdos.clasificar(sinProveedor, { origin: 'plan_proveedor', activity_id: id['top'], moves: 'pull', media_none: true }, AUX))).body)
      .toMatchObject({ codigo: 'sin_proveedor' });
    const comoCampana = await acuerdos.clasificar(sinProveedor, { origin: 'campana', campaign_id: id['camp'], activity_id: id['top'], moves: 'pull', media_none: true }, AUX);
    expect(comoCampana.plan_link_warnings).toEqual([]);
  });

  it('ligar al plan: repetir no escribe; cambiar es corregir (409); un cancelado, uno que no nace del plan o un plan en borrador no se ligan', async () => {
    const D = renglones['D'];
    const f = id['firmadoD'];
    const antes = (await historial(f)).length;
    expect(await acuerdos.ligarAlPlan(f, { supplier_plan_line_id: D['2027-03'] }, AUX)).toMatchObject({ changed: false });
    expect(await historial(f)).toHaveLength(antes);
    expect(await resultado(acuerdos.ligarAlPlan(f, { supplier_plan_line_id: renglones['A']['2027-04'] }, AUX)))
      .toMatchObject({ status: 409, body: { codigo: 'ya_ligado' } });

    const cancelado = await ponerAcuerdo({ supplier: id['pA'], desde: '2027-03-10', status: 'cancelado', origin: 'plan_proveedor' });
    expect(await resultado(acuerdos.ligarAlPlan(cancelado, { supplier_plan_line_id: renglones['A']['2027-03'] }, AUX)))
      .toMatchObject({ status: 409, body: { codigo: 'estado' } });
    expect(await resultado(acuerdos.ligarAlPlan(id['ligado'], { supplier_plan_line_id: renglones['A']['2027-03'] }, AUX)))
      .toMatchObject({ status: 409, body: { codigo: 'liga_sin_plan' } });
    expect(await resultado(acuerdos.ligarAlPlan(id['borradorPlanB'], { supplier_plan_line_id: renglones['B']['2027-03'] }, AUX)))
      .toMatchObject({ status: 409, body: { codigo: 'plan_sin_comprometer' } });
    expect(await resultado(acuerdos.ligarAlPlan(id['borradorPlanB'], {}, AUX))).toMatchObject({ status: 400, body: { codigo: 'sin_renglon' } });
  });

  it('corregir la liga (jefatura): con motivo queda quién y por qué; el firmado se mueve de renglón y el plan sigue cuadrando (ley 4)', async () => {
    const A = renglones['A'];
    const v = id['viejoA'];
    const linea = async (mes: string) =>
      (await planes.obtener(id['planA'], true)).lines.find((l) => l.id === A[mes])?.progress;
    // Firmado del plan A, a mano: sólo `viejoA` está autorizado y ligado (marzo), $1,234.56 = 123456 centavos.
    // Los demás ligados a A son borradores y no cuentan.
    expect(await linea('2027-03')).toMatchObject({ signed_cents: '123456', agreements_signed: 1 });
    expect(await linea('2027-04')).toMatchObject({ signed_cents: '0', agreements_signed: 0 });

    expect(await resultado(acuerdos.corregirLiga(v, { supplier_plan_line_id: A['2027-04'] }, JEFE)))
      .toMatchObject({ status: 400, body: { codigo: 'sin_motivo' } });
    expect(await acuerdos.corregirLiga(v, { supplier_plan_line_id: A['2027-04'], reason: 'Se firmó para abril' }, JEFE))
      .toEqual({ id: v, supplier_plan_line_id: A['2027-04'], changed: true, warnings: [
        { code: 'mes_distinto', message: expect.stringContaining('abril de 2027') },
      ] });
    expect(await historial(v)).toContainEqual(
      { from_line_id: A['2027-03'], to_line_id: A['2027-04'], reason: 'Se firmó para abril', actor: JEFE.id, actor_source: 'app.actor' });

    // Se movió de renglón, no se duplicó: marzo 0, abril 123456, y el plan sigue en 123456.
    expect(await linea('2027-03')).toMatchObject({ signed_cents: '0' });
    expect(await linea('2027-04')).toMatchObject({ signed_cents: '123456' });
    expect((await planes.obtener(id['planA'], true)).progress).toMatchObject({ signed_cents: '123456', agreements_signed: 1 });

    expect(await acuerdos.corregirLiga(v, { supplier_plan_line_id: A['2027-04'], reason: 'otra vez' }, JEFE)).toMatchObject({ changed: false });
    expect(await historial(v)).toHaveLength(2);
    expect(await resultado(acuerdos.corregirLiga(id['borradorSinPlan'], { supplier_plan_line_id: A['2027-03'], reason: 'x' }, JEFE)))
      .toMatchObject({ status: 409, body: { codigo: 'sin_liga' } });
  });

  it('el expediente dice «a cuenta de su plan» con el mes y la actividad, sólo a quien gestiona Acuerdos', async () => {
    const d = await acuerdos.obtener(id['viejoA'], true);
    expect(d.liga_plan).toEqual({
      line_id: renglones['A']['2027-04'], plan_id: id['planA'], plan_year: 2027, plan_status: 'comprometido',
      month: '2027-04-01', month_label: 'abril de 2027', activity_label: 'TOP 52', description: null, line_status: 'activo',
    });
    expect('liga_plan' in (await acuerdos.obtener(id['viejoA'], false))).toBe(false);
    expect((await acuerdos.obtener(id['borradorSinPlan'], true)).liga_plan).toBeNull();
  });

  it('cada camino toma el candado de su proveedor y año antes de escribir la liga', async () => {
    const K = id['pK'];
    // Alta.
    expect(await tiene(K, 2031)).toBe(false);
    await acuerdos.crear(alta({ supplier_id: K, vigencia_desde: '2031-03-05', vigencia_hasta: '2031-03-25' }), AUX);
    expect(await tiene(K, 2031)).toBe(true);
    expect(await tiene(K, 2039)).toBe(false); // el control: otro año, otro candado

    // Edición: el del plan al que iba y el del plan al que va.
    const b = await ponerAcuerdo({ supplier: K, desde: '2032-03-05', status: 'borrador', origin: 'plan_proveedor' });
    expect([await tiene(K, 2032), await tiene(K, 2033)]).toEqual([false, false]);
    await acuerdos.editarBorrador(b, alta({ supplier_id: K, vigencia_desde: '2033-03-05', vigencia_hasta: '2033-03-25' }), AUX);
    expect([await tiene(K, 2032), await tiene(K, 2033)]).toEqual([true, true]);

    // Autorizar.
    const porFirmar = await ponerAcuerdo({ supplier: K, desde: '2034-03-05', status: 'borrador', origin: 'plan_proveedor' });
    await trx('commercial.promo_agreement_channels').insert({ tenant_id: M, agreement_id: porFirmar, canal: 'preventa' });
    await acuerdos.subirArchivo(porFirmar, pdf(), { kind: 'negociacion' }, AUX);
    expect(await tiene(K, 2034)).toBe(false);
    await acuerdos.autorizar(porFirmar, JEFE);
    expect(await tiene(K, 2034)).toBe(true);

    // Clasificar.
    const viejo = await ponerAcuerdo({ supplier: K, desde: '2035-03-05', status: 'autorizado' });
    expect(await tiene(K, 2035)).toBe(false);
    await acuerdos.clasificar(viejo, { origin: 'plan_proveedor', activity_id: id['top'], moves: 'pull', media_none: true }, AUX);
    expect(await tiene(K, 2035)).toBe(true);

    // Ligar y corregir: el plan se arma directo en la base, que no toma el candado.
    const planDirecto = async (anio: number): Promise<string[]> => {
      const p = String((await trx('commercial.mkt_supplier_plans')
        .insert({ tenant_id: M, supplier_id: K, plan_year: anio, created_by: AUX.id }).returning('id'))[0].id);
      const lineas: string[] = [];
      for (const mes of ['03', '04']) {
        lineas.push(String((await trx('commercial.mkt_supplier_plan_lines').insert({
          tenant_id: M, plan_id: p, plan_year: anio, month: `${anio}-${mes}-01`, activity_id: id['top'], channel: 'punto_venta',
          support_type: 'dinero', amount_mxn_before_vat: 1000, created_by: AUX.id,
        }).returning('id'))[0].id));
      }
      await trx('commercial.mkt_supplier_plans').where({ id: p }).update({
        status: 'comprometido', committed_by: JEFE.id, committed_by_username: JEFE.username, committed_at: trx.fn.now(), version: trx.raw('version + 1'),
      });
      return lineas;
    };
    const l36 = await planDirecto(2036);
    const sinLiga = await ponerAcuerdo({ supplier: K, desde: '2036-03-05', status: 'autorizado', origin: 'plan_proveedor' });
    expect(await tiene(K, 2036)).toBe(false);
    await acuerdos.ligarAlPlan(sinLiga, { supplier_plan_line_id: l36[0] }, AUX);
    expect(await tiene(K, 2036)).toBe(true);

    const l37 = await planDirecto(2037);
    const conLiga = await ponerAcuerdo({ supplier: K, desde: '2037-03-05', status: 'autorizado', origin: 'plan_proveedor', line: l37[0] });
    expect(await tiene(K, 2037)).toBe(false);
    await acuerdos.corregirLiga(conLiga, { supplier_plan_line_id: l37[1], reason: 'Era de abril' }, JEFE);
    expect(await tiene(K, 2037)).toBe(true);
  });

  it('un id de acuerdo que no existe es 404, y uno de otro tenant también', async () => {
    expect((await resultado(acuerdos.ligarAlPlan(randomUUID(), { supplier_plan_line_id: renglones['A']['2027-03'] }, AUX))).status).toBe(404);
    expect((await resultado(acuerdos.corregirLiga(randomUUID(), { supplier_plan_line_id: renglones['A']['2027-03'], reason: 'x' }, JEFE))).status).toBe(404);
    // El acuerdo del otro tenant existe en la base, pero bajo RLS no se ve: tampoco se liga ni se corrige.
    expect((await resultado(acuerdos.ligarAlPlan(id['acuerdoOtro'], { supplier_plan_line_id: id['renglonOtro'] }, AUX))).status).toBe(404);
    expect((await resultado(acuerdos.corregirLiga(id['acuerdoOtro'], { supplier_plan_line_id: id['renglonOtro'], reason: 'x' }, JEFE))).status).toBe(404);
    expect((await resultado(acuerdos.editarBorrador(id['acuerdoOtro'], alta(), AUX))).status).toBe(404);
  });
});
