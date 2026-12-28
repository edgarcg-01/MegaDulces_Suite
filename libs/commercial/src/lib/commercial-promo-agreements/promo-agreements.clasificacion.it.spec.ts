/**
 * `[PAM.1.1]` R1.2 — La clasificación del acuerdo contra Postgres real, con el ROL DE LA APP
 * (`app_runtime`, bajo RLS) y el cuerpo que manda la pantalla (ley 6). Ficha R1.2, «Pruebas · Contra
 * base real».
 *
 * Corre sólo con `TP_IT_DB` apuntando a una base LOCAL (nunca prod: se verifica el
 * `system_identifier`). Todo pasa dentro de una transacción que se revierte: la base queda como
 * estaba. Lo que esta prueba NO mide, y se declara: dos conexiones a la vez (la serialización de
 * «Clasificar» la da el `FOR UPDATE`, el mismo candado de autorizar); dentro de una transacción no
 * hay dos conexiones.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { HttpException } from '@nestjs/common';
import { todayMx } from '@megadulces/platform-core';
import { PromoAgreementsService, type CrearAcuerdoDto, type ArchivoSubidoMkt } from './promo-agreements.service';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000e0e0e';
const JEFE = { id: '00000000-0000-0000-0000-0000000c0c0c', username: 'mkt_it_jefe' };
const AUX = { id: '00000000-0000-0000-0000-0000000a0a0a', username: 'mkt_it_aux' };
const MARCA = `IT-PAM12-${Date.now()}`;
const MIG_R12 = '../../../../../database/migrations-newdb/20261223132102_pam_1_2_acuerdo_nace_en_el_calendario.js';
// [PAM.1.7] R1.3: el plan del proveedor y la liga. Corre después de la doble corrida de R1.2, para no mover su huella.
const MIG_R13 = '../../../../../database/migrations-newdb/20261223193928_pam_1_7_plan_del_proveedor.js';
const MIGS = [
  '../../../../../database/migrations-newdb/20260928120000_commercial_promo_agreements.js',
  '../../../../../database/migrations-newdb/20261121090019_mkt32_promo_agreements_ciclo_proveedor.js',
  MIG_R12,
];
// [PAM.1.7] Las mismas tablas y en el mismo orden que las demás pruebas de Acuerdos y del plan contra base real: en el CI
// corren a la vez, y quien toma primero `promo_agreement_media` hace esperar a la otra en vez de trabarse con ella.
const TABLAS = [
  'promo_agreement_media', 'promo_agreement_files', 'promo_agreement_codes', 'promo_agreement_channels', 'promo_agreements',
  'mkt_supplier_plan_link_log', 'mkt_supplier_plan_files', 'mkt_supplier_plan_lines', 'mkt_supplier_plans',
  'mkt_activities', 'mkt_media', 'mkt_opportunity_reasons',
];
/** Los disparadores de R1.3 que viajan con las tablas apartadas: se quitan para que no sigan vigilando lo apartado. */
const FUNCIONES_R13 = ['mkt_supplier_plans_guard', 'mkt_supplier_plan_lines_guard', 'promo_agreements_plan_link_guard',
  'promo_agreements_plan_link_log'];

const base = baseRealDisponible('la prueba de integración de la clasificación no corre', '[PAM.1.1]');
const suite = base.medir ? describe : describe.skip;
const titulo = base.medir
  ? '[PAM.1.1] Clasificación del acuerdo contra Postgres real, con el rol de la app (transacción revertida)'
  : '[PAM.1.1] NO MEDIDO — sin TP_IT_DB local la prueba de integración de la clasificación no corre';

const dia = (n: number): string => {
  const [y, m, d] = todayMx().split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

const pdf = (): ArchivoSubidoMkt => {
  const buffer = Buffer.from(`%PDF-1.7\n${MARCA}\n%%EOF`);
  return { buffer, size: buffer.length, originalname: 'aprobacion.pdf', mimetype: 'application/pdf' };
};

async function resultado<T>(p: Promise<T>): Promise<{ status: number; body: Record<string, unknown> | T }> {
  try {
    return { status: 200, body: await p };
  } catch (e) {
    if (e instanceof HttpException) return { status: e.getStatus(), body: e.getResponse() as Record<string, unknown> };
    return { status: 500, body: { message: (e as Error).message } };
  }
}

/** Una huella del esquema que crea la migración, para comparar dos corridas. */
async function huella(k: Knex): Promise<string> {
  const { rows } = await k.raw(`
    SELECT json_build_object(
      'columnas', (SELECT count(*) FROM information_schema.columns
                    WHERE table_schema = 'commercial' AND table_name = 'promo_agreements'),
      'restricciones', (SELECT string_agg(conname, ',' ORDER BY conname) FROM pg_constraint
                         WHERE conrelid = 'commercial.promo_agreements'::regclass AND conname LIKE 'promo_agreements_%'),
      'politicas', (SELECT count(*) FROM pg_policies WHERE schemaname = 'commercial'
                     AND tablename IN ('mkt_activities','mkt_media','mkt_opportunity_reasons','promo_agreement_media')),
      'activaciones', (SELECT count(*) FROM commercial.mkt_activities WHERE tenant_id = ?),
      'medios', (SELECT count(*) FROM commercial.mkt_media WHERE tenant_id = ?),
      'motivos', (SELECT count(*) FROM commercial.mkt_opportunity_reasons WHERE tenant_id = ?),
      'vista', (SELECT count(*) FROM pg_views WHERE schemaname = 'budget' AND viewname = 'v_campaign_options')
    )::text AS h`, [M, M, M]);
  return rows[0].h;
}

suite(titulo, () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let svc: PromoAgreementsService;
  let huella1 = '';
  let huella2 = '';
  const id: Record<string, string> = {};

  /** El alta tal como la manda la pantalla con el bloque «En el plan del año». */
  const alta = (extra: Partial<CrearAcuerdoDto> = {}): CrearAcuerdoDto => ({
    empresa: 'Mega Dulces',
    proveedor: MARCA,
    fecha_negociacion: dia(-3),
    vigencia_desde: dia(2),
    vigencia_hasta: dia(20),
    mecanica: '2x1 en la presentación de 12',
    recurso: 'proveedor_sin_cargo',
    canales: [{ canal: 'preventa' }],
    origin: 'plan_proveedor',
    supplier_id: id['proveedor'],
    activity_id: id['top'],
    moves: null,
    media_ids: [id['flyer']],
    media_none: false,
    ...extra,
  });

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    // El esquema que se prueba es el del repo: lo que haya en esta base se aparta y se construye con
    // las migraciones (como en promo-agreements.it.spec.ts). Todo se revierte al final.
    await trx.raw('CREATE SCHEMA pam12_it_aparte');
    for (const t of TABLAS) {
      if ((await trx.raw('SELECT to_regclass(?) AS r', [`commercial.${t}`])).rows[0].r) {
        await trx.raw(`ALTER TABLE commercial.${t} SET SCHEMA pam12_it_aparte`);
      }
    }
    const { rows: viejos } = await trx.raw(`
      SELECT tg.tgname, c.relname FROM pg_trigger tg
        JOIN pg_class c ON c.oid = tg.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
        JOIN pg_proc p ON p.oid = tg.tgfoid JOIN pg_namespace pn ON pn.oid = p.pronamespace
       WHERE n.nspname = 'pam12_it_aparte' AND NOT tg.tgisinternal AND pn.nspname = 'commercial' AND p.proname = ANY(?)`,
      [FUNCIONES_R13]);
    for (const v of viejos as Array<{ tgname: string; relname: string }>) {
      await trx.raw(`DROP TRIGGER ${v.tgname} ON pam12_it_aparte.${v.relname}`);
    }
    const req = createRequire(__filename);
    const up = (m: string) => (req(resolvePath(__dirname, m)) as { up: (k: Knex) => Promise<void> }).up(trx);
    for (const m of MIGS) await up(m);
    huella1 = await huella(trx);
    await up(MIG_R12); // la segunda corrida: tiene que dejar lo mismo
    huella2 = await huella(trx);
    await up(MIG_R13);
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);

    const de = async (tabla: string, code: string) => String((await trx(tabla).where({ tenant_id: M, code }).first('id')).id);
    id['top'] = await de('commercial.mkt_activities', 'top_52');
    id['cabecera'] = await de('commercial.mkt_activities', 'cabecera');
    id['flyer'] = await de('commercial.mkt_media', 'flyer_top');
    id['whatsapp'] = await de('commercial.mkt_media', 'whatsapp');
    id['caducidad'] = await de('commercial.mkt_opportunity_reasons', 'caducidad');

    // Las campañas que da de alta Dirección en Presupuesto: una activa, una cerrada y una de OTRO tenant.
    await trx.raw(`INSERT INTO identity.tenants (id, slug, nombre) VALUES (?, 'pam12-it-otro', 'Otro tenant (prueba)')
                   ON CONFLICT (id) DO NOTHING`, [OTRO]);
    const campana = async (tenant: string, name: string, status: string) =>
      String((await trx('budget.campaigns').insert({ tenant_id: tenant, name, campaign_type: 'promociones', status,
        start_date: dia(0), end_date: dia(30) }).returning('id'))[0].id);
    id['camp'] = await campana(M, `${MARCA} Tianguis`, 'activa');
    id['cerrada'] = await campana(M, `${MARCA} Aniversario`, 'cerrada');
    id['otro'] = await campana(OTRO, `${MARCA} De otro`, 'activa');

    // Un medio «envenenado»: existe y está activo, pero su inserción en el acuerdo falla en la base.
    id['veneno'] = String((await trx('commercial.mkt_media').insert({ tenant_id: M, code: 'it_veneno', label: 'IT veneno', sort_order: 999 })
      .returning('id'))[0].id);
    await trx.raw(`CREATE FUNCTION pam12_it_aparte.veneno() RETURNS trigger LANGUAGE plpgsql AS $$
                   BEGIN IF NEW.medium_id = '${id['veneno']}'::uuid THEN RAISE EXCEPTION 'medio envenenado (prueba)'; END IF;
                   RETURN NEW; END $$`);
    await trx.raw(`CREATE TRIGGER pam12_it_veneno BEFORE INSERT ON commercial.promo_agreement_media
                   FOR EACH ROW EXECUTE FUNCTION pam12_it_aparte.veneno()`);

    // Lo capturado ANTES de R1.2: autorizado y cancelado, sin clasificación.
    const viejo = async (status: string, folio: string) =>
      String((await trx('commercial.promo_agreements').insert({
        tenant_id: M, folio, empresa: 'Mega Dulces', proveedor: `${MARCA}-viejo`, apoyo: 'sell_out',
        fecha_negociacion: dia(-40), vigencia_desde: dia(-30), vigencia_hasta: dia(-1), mecanica: '3x2',
        presupuesto_tipo: 'topado', recurso: 'proveedor_sin_cargo', status,
        authorized_by: JEFE.id, authorized_by_username: JEFE.username, authorized_at: trx.fn.now(),
      }).returning('id'))[0].id);
    id['viejo'] = await viejo('autorizado', 'MKT-IT-V1');
    id['viejoCancelado'] = await viejo('cancelado', 'MKT-IT-V2');

    // [PAM.1.7] D50: lo que nace del plan del proveedor lleva su proveedor del catálogo (sin plan comprometido no pide renglón).
    id['proveedor'] = String((await trx('catalog.suppliers')
      .insert({ tenant_id: M, code: `IT-PAM12-${Date.now() % 1_000_000}`, name: `${MARCA} proveedor` }).returning('id'))[0].id);

    // ⭐ De aquí en adelante, como la app: `app_runtime`, bajo RLS (ley 8: nunca como superusuario).
    await trx.raw('SET LOCAL ROLE app_runtime');

    const tk = { run: async <T>(fn: (t: Knex.Transaction) => Promise<T>): Promise<T> => trx.transaction((sp) => fn(sp)) };
    svc = new PromoAgreementsService(
      tk as never,
      { requireTenantId: () => M } as never,
      { current: async () => ({ dims: { warehouse: { mode: 'all', values: [] } } }), assertCanRead: async () => undefined } as never,
      {
        putBuffer: async (_b: Buffer, _t: string, folder: string, nombre: string) => ({ key: `${folder}/${nombre}` }),
        remove: async () => undefined,
        signedUrl: async (key: string) => `https://bucket.local/${key}`,
      } as never,
    );
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  const fila = (agreementId: string) => trx('commercial.promo_agreements').where({ id: agreementId }).first();

  it('la migración corre dos veces y deja lo mismo (listas sembradas: 20 activaciones, 5 medios, 4 motivos)', () => {
    expect(huella2).toBe(huella1);
    expect(JSON.parse(huella1)).toMatchObject({ activaciones: 20, medios: 5, motivos: 4, vista: 1, politicas: 4 });
  });

  it('alta completa: nace de una campaña, con dos medios; el expediente y la lista la leen con sus nombres, una fila por acuerdo', async () => {
    const r = await svc.crear(alta({ origin: 'campana', campaign_id: id['camp'], media_ids: [id['flyer'], id['whatsapp']] }), AUX);
    const nuevo = String(r['id']);
    const d = await svc.obtener(nuevo, true);
    expect(d.clasificacion).toMatchObject({
      origin: 'campana',
      campaign: { id: id['camp'], name: `${MARCA} Tianguis`, status: 'activa' },
      activity: { id: id['top'], label: 'TOP 52' },
      moves: 'pull', // de la activación (D24)
      media_none: false,
      classified_by_username: AUX.username,
    });
    expect(d.clasificacion?.media.map((m) => m.label)).toEqual(['Flyer del TOP', 'WhatsApp']);

    const lista = (await svc.listar({ verDinero: false })).filter((a) => a.id === nuevo);
    expect(lista).toHaveLength(1); // dos medios no duplican la fila
    expect(lista[0].clasificacion?.media).toHaveLength(2);
  });

  it('la vista de la sucursal no trae la clasificación (D18)', async () => {
    const r = await svc.crear(alta({ proveedor: `${MARCA}-plaza`, canales: [{ canal: 'mostrador', warehouse_code: '01' }] }), AUX);
    // Sin autorizar no aparece en la plaza: se autoriza con su aprobación.
    await svc.subirArchivo(String(r['id']), pdf(), { kind: 'negociacion' }, JEFE);
    await svc.autorizar(String(r['id']), JEFE);
    const plaza = (await svc.listarPorSucursal('01')).find((a) => a.id === String(r['id']));
    expect(plaza).toBeDefined();
    expect(plaza && 'clasificacion' in plaza).toBe(false);
  });

  it('la campaña de otro tenant no se ve en las listas ni se liga (400)', async () => {
    const cat = await svc.catalogos();
    const ids = cat.campaigns.map((c) => c.id);
    expect(ids).toContain(id['camp']);
    expect(ids).not.toContain(id['otro']);
    expect(cat.activities.find((a) => a.code === 'cabecera')?.moves_default).toBe('piso');
    const r = await resultado(svc.crear(alta({ origin: 'campana', campaign_id: id['otro'] }), AUX));
    expect(r.status).toBe(400);
    expect((r.body as Record<string, unknown>)['codigo']).toBe('campana_no_existe');
  });

  it('campaña cerrada: el alta la rechaza (400)', async () => {
    const r = await resultado(svc.crear(alta({ origin: 'campana', campaign_id: id['cerrada'] }), AUX));
    expect(r.status).toBe(400);
    expect((r.body as Record<string, unknown>)['codigo']).toBe('campana_cerrada');
  });

  it('sin clasificación, el alta es 400 y no queda nada', async () => {
    const r = await resultado(svc.crear(alta({ proveedor: `${MARCA}-sin`, origin: null }), AUX));
    expect(r.status).toBe(400);
    expect(await trx('commercial.promo_agreements').where({ proveedor: `${MARCA}-sin` }).count({ n: '*' })).toEqual([{ n: '0' }]);
  });

  it('si falla el segundo medio en la base, no queda el acuerdo', async () => {
    const r = await resultado(svc.crear(alta({ proveedor: `${MARCA}-veneno`, media_ids: [id['flyer'], id['veneno']] }), AUX));
    expect(r.status).toBe(500);
    expect(String((r.body as Record<string, unknown>)['message'])).toContain('envenenado');
    expect(await trx('commercial.promo_agreements').where({ proveedor: `${MARCA}-veneno` }).count({ n: '*' })).toEqual([{ n: '0' }]);
  });

  it('una oportunidad guarda su motivo y su nota', async () => {
    const r = await svc.crear(alta({
      proveedor: `${MARCA}-op`, origin: 'oportunidad', opportunity_reason_id: id['caducidad'],
      opportunity_note: 'vence en marzo', media_ids: [], media_none: true, activity_id: id['cabecera'],
    }), AUX);
    const d = await svc.obtener(String(r['id']), false);
    expect(d.clasificacion).toMatchObject({
      origin: 'oportunidad', campaign: null, opportunity_reason: { label: 'Caducidad' },
      opportunity_note: 'vence en marzo', moves: 'piso', media: [], media_none: true,
    });
  });

  it('corregir la mecánica no cambia quién clasificó; cambiar los medios sí', async () => {
    const r = await svc.crear(alta({ proveedor: `${MARCA}-edit` }), AUX);
    const b = String(r['id']);
    await svc.editarBorrador(b, alta({ proveedor: `${MARCA}-edit`, mecanica: '3x2 en la de 24' }), JEFE);
    expect(await fila(b)).toMatchObject({ mecanica: '3x2 en la de 24', classified_by_username: AUX.username });
    await svc.editarBorrador(b, alta({ proveedor: `${MARCA}-edit`, media_ids: [id['whatsapp']] }), JEFE);
    expect(await fila(b)).toMatchObject({ classified_by_username: JEFE.username });
    const medios = await trx('commercial.promo_agreement_media').where({ agreement_id: b }).select('medium_id');
    expect(medios.map((m: { medium_id: string }) => m.medium_id)).toEqual([id['whatsapp']]);
  });

  it('un borrador sin clasificar no se autoriza (409); al corregirlo con su clasificación, sí', async () => {
    const r = await svc.crear(alta({ proveedor: `${MARCA}-aut` }), AUX);
    const b = String(r['id']);
    // Como uno de antes de R1.2: sin clasificación.
    await trx('commercial.promo_agreement_media').where({ agreement_id: b }).del();
    await trx('commercial.promo_agreements').where({ id: b }).update({
      origin: null, activity_id: null, moves: null, campaign_id: null, media_none: false,
      classified_at: null, classified_by: null, classified_by_username: null,
    });
    await svc.subirArchivo(b, pdf(), { kind: 'negociacion' }, JEFE);
    const no = await resultado(svc.autorizar(b, JEFE));
    expect(no.status).toBe(409);
    expect((no.body as Record<string, unknown>)['codigo']).toBe('sin_clasificar');
    expect(await fila(b)).toMatchObject({ status: 'borrador', folio: null });

    await svc.editarBorrador(b, alta({ proveedor: `${MARCA}-aut` }), AUX);
    const si = await svc.autorizar(b, JEFE);
    expect(si['status']).toBe('autorizado');
  });

  it('«Clasificar» lo de antes: con campaña cerrada pasa; repetirlo da 409 sin cambiar quién lo clasificó', async () => {
    const r = await svc.clasificar(id['viejo'], {
      origin: 'campana', campaign_id: id['cerrada'], activity_id: id['top'], media_none: true,
    }, AUX);
    expect(r.clasificacion).toMatchObject({ origin: 'campana', campaign: { id: id['cerrada'] }, media_none: true });
    const antes = await fila(id['viejo']);
    expect(antes).toMatchObject({ classified_by_username: AUX.username, status: 'autorizado' });

    const otra = await resultado(svc.clasificar(id['viejo'], { origin: 'plan_proveedor', activity_id: id['cabecera'], media_none: true }, JEFE));
    expect(otra.status).toBe(409);
    expect((otra.body as Record<string, unknown>)['codigo']).toBe('ya_clasificado');
    const despues = await fila(id['viejo']);
    expect(despues).toMatchObject({ origin: 'campana', classified_by_username: AUX.username, activity_id: id['top'] });
    expect(String(despues.classified_at)).toBe(String(antes.classified_at));
  });

  it('«Clasificar»: un cancelado no (409); un borrador tampoco, se clasifica al corregirlo', async () => {
    const c = await resultado(svc.clasificar(id['viejoCancelado'], { origin: 'plan_proveedor', activity_id: id['top'], media_none: true }, AUX));
    expect(c.status).toBe(409);
    const borrador = String((await svc.crear(alta({ proveedor: `${MARCA}-b` }), AUX))['id']);
    const b = await resultado(svc.clasificar(borrador, { origin: 'plan_proveedor', activity_id: id['top'], media_none: true }, AUX));
    expect(b.status).toBe(409);
  });
});
