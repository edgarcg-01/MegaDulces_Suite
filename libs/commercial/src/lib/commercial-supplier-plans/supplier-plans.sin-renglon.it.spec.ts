/**
 * `[PAM.1.7]` R1.3 · C3 — La bandeja del año abre la cifra «acuerdos del plan sin renglón» a sus acuerdos, contra
 * Postgres real y con el ROL DE LA APP (`app_runtime`, bajo RLS). Ficha R1.3 de `FASE_PAM_PLAN_ANUAL_MERCADOTECNIA.md`,
 * «Ficha de pantalla · Planes del año» (toda cifra se recorre hasta sus renglones).
 *
 * Corre sólo con `TP_IT_DB` apuntando a una base LOCAL (nunca prod: se verifica el `system_identifier`). Todo pasa dentro
 * de una transacción que se revierte, y el esquema se construye con las migraciones del repo, como en
 * `supplier-plans.service.it.spec.ts`.
 *
 * Lo esperado está armado a mano en el caso: qué acuerdo entra, cuál no y por qué, no sale del código (ley 16).
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { SupplierPlansService } from './supplier-plans.service';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000e0e1c';
const JEFE = { id: '00000000-0000-0000-0000-0000000c0c1c', username: 'mkt_it_jefe' };
const AUX = { id: '00000000-0000-0000-0000-0000000a0a1c', username: 'mkt_it_aux' };
const MARCA = `IT-PAM17V-${Date.now()}`;
const DIR = '../../../../../database/migrations-newdb/';
const MIGS = [
  `${DIR}20260928120000_commercial_promo_agreements.js`,
  `${DIR}20261121090019_mkt32_promo_agreements_ciclo_proveedor.js`,
  `${DIR}20261223132102_pam_1_2_acuerdo_nace_en_el_calendario.js`,
  `${DIR}20261223193928_pam_1_7_plan_del_proveedor.js`,
];
// ⚠️ Las mismas tablas y en el mismo orden que las otras pruebas de Acuerdos y del plan contra base real: en el CI corren
// a la vez, y quien toma primero `promo_agreement_media` hace esperar a la otra en vez de trabarse con ella.
const TABLAS = [
  'promo_agreement_media', 'promo_agreement_files', 'promo_agreement_codes', 'promo_agreement_channels', 'promo_agreements',
  'mkt_supplier_plan_link_log', 'mkt_supplier_plan_files', 'mkt_supplier_plan_lines', 'mkt_supplier_plans',
  'mkt_activities', 'mkt_media', 'mkt_opportunity_reasons',
];
const FUNCIONES_R13 = ['mkt_supplier_plans_guard', 'mkt_supplier_plan_lines_guard', 'promo_agreements_plan_link_guard',
  'promo_agreements_plan_link_log'];

const base = baseRealDisponible('la prueba de los acuerdos del plan sin renglón no corre', '[PAM.1.7]');
const suite = base.medir ? describe : describe.skip;
const titulo = base.medir
  ? '[PAM.1.7] La bandeja del año lista los acuerdos del plan sin renglón, con el rol de la app (transacción revertida)'
  : '[PAM.1.7] NO MEDIDO — sin TP_IT_DB local la prueba de los acuerdos del plan sin renglón no corre';

const pdf = () => ({ buffer: Buffer.from(`%PDF-1.7\n${MARCA}\n%%EOF`), size: 40, originalname: 'correo del proveedor.pdf' });

suite(titulo, () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let svc: SupplierPlansService;
  const id: Record<string, string> = {};
  let folio = 0;

  /** Un acuerdo MKTN001 tal como queda en la base, clasificado como «plan del proveedor» (R1.2). */
  const acuerdo = (o: { supplier: string | null; desde: string; status: string; monto: number | null; line?: string | null; tenant?: string; activity?: string }) => {
    const firmado = o.status !== 'borrador' && o.status !== 'cancelado';
    const [y, m, d] = o.desde.split('-').map(Number);
    const hasta = new Date(Date.UTC(y, m - 1, d + 20)).toISOString().slice(0, 10);
    return {
      tenant_id: o.tenant ?? M, folio: o.status === 'borrador' ? null : `IT17V-${++folio}`, empresa: 'Mega Dulces',
      proveedor: `${MARCA} escrito a mano`, supplier_id: o.supplier, apoyo: 'sell_out', fecha_negociacion: '2026-12-20',
      vigencia_desde: o.desde, vigencia_hasta: hasta, mecanica: '2x1', presupuesto_tipo: 'topado', recurso: 'proveedor_sin_cargo',
      status: o.status, monto: o.monto,
      authorized_by: firmado ? JEFE.id : null, authorized_by_username: firmado ? JEFE.username : null,
      authorized_at: firmado ? trx.fn.now() : null,
      closed_at: o.status === 'cerrado' ? trx.fn.now() : null,
      origin: 'plan_proveedor', activity_id: o.activity ?? id['top'], moves: 'pull', media_none: true, classified_at: trx.fn.now(),
      classified_by: AUX.id, created_by: AUX.id, created_by_username: AUX.username, supplier_plan_line_id: o.line ?? null,
    };
  };
  const ponerAcuerdo = async (o: Parameters<typeof acuerdo>[0]): Promise<string> =>
    String((await trx('commercial.promo_agreements').insert(acuerdo(o)).returning('id'))[0].id);

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    // ⛔ Esta prueba CEDE. Otras pruebas de Acuerdos y del plan apartan estas mismas tablas, y no todas toman los candados en
    // el mismo orden (unas insertan su tenant antes de apartar las tablas, otras después). Si dos se cruzan, Postgres espera
    // un segundo (`deadlock_timeout`) y aborta a la que cerró el ciclo. Aquí cada candado se espera a lo más 300 ms: si no
    // llega, ésta suelta todo y vuelve a empezar, de modo que en un cruce la que se retira es ésta y la otra sigue.
    // Medido en la base local el 2026-12-28: sin esto, junto a base e it del servicio, deadlock en 3 de 3 corridas.
    const hasta = Date.now() + 100_000;
    for (let intento = 1; ; intento++) {
      try {
        await preparar();
        break;
      } catch (e) {
        if (trx && !trx.isCompleted()) await trx.rollback().catch(() => undefined);
        const codigo = (e as { code?: string }).code;
        if ((codigo !== '40P01' && codigo !== '55P03') || Date.now() > hasta) throw e;
        await new Promise((r) => setTimeout(r, 200 * Math.min(intento, 8) + Math.floor(Math.random() * 200)));
      }
    }
  }, 120_000);

  async function preparar(): Promise<void> {
    trx = await knex.transaction();
    await trx.raw(`SET LOCAL lock_timeout = '300ms'`);
    // Primero `identity.tenants` (la migración crea llaves foráneas a ella) y después las tablas.
    await trx.raw('LOCK TABLE identity.tenants IN SHARE ROW EXCLUSIVE MODE');
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    // El otro tenant va ANTES de la migración: el mapa de estados se siembra para los tenants que existen.
    await trx.raw(`INSERT INTO identity.tenants (id, slug, nombre) VALUES (?, 'pam17v-it-otro', 'Otro tenant (prueba)')
                   ON CONFLICT (id) DO NOTHING`, [OTRO]);
    await trx.raw('CREATE SCHEMA pam17v_it_aparte');
    for (const t of TABLAS) {
      if ((await trx.raw('SELECT to_regclass(?) AS r', [`commercial.${t}`])).rows[0].r) {
        await trx.raw(`ALTER TABLE commercial.${t} SET SCHEMA pam17v_it_aparte`);
      }
    }
    const { rows: viejos } = await trx.raw(`
      SELECT tg.tgname, c.relname FROM pg_trigger tg
        JOIN pg_class c ON c.oid = tg.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
        JOIN pg_proc p ON p.oid = tg.tgfoid JOIN pg_namespace pn ON pn.oid = p.pronamespace
       WHERE n.nspname = 'pam17v_it_aparte' AND NOT tg.tgisinternal AND pn.nspname = 'commercial' AND p.proname = ANY(?)`,
      [FUNCIONES_R13]);
    for (const v of viejos as Array<{ tgname: string; relname: string }>) {
      await trx.raw(`DROP TRIGGER ${v.tgname} ON pam17v_it_aparte.${v.relname}`);
    }
    const req = createRequire(__filename);
    for (const m of MIGS) await (req(resolvePath(__dirname, m)) as { up: (k: Knex) => Promise<void> }).up(trx);
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);

    id['top'] = String((await trx('commercial.mkt_activities').where({ tenant_id: M, code: 'top_52' }).first('id')).id);
    const sufijo = Date.now() % 100000;
    const proveedor = async (tenantId: string, code: string) =>
      String((await trx('catalog.suppliers').insert({ tenant_id: tenantId, code, name: `${MARCA} ${code}` }).returning('id'))[0].id);
    for (const k of ['pA', 'pB', 'pC']) id[k] = await proveedor(M, `IT17V${k.toUpperCase()}${sufijo}`);
    id['pOtro'] = await proveedor(OTRO, `IT17VO${sufijo}`);

    // Un acuerdo del plan sin renglón en otro tenant: para el tenant de la prueba no existe (RLS).
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [OTRO]);
    const topOtro = String((await trx('commercial.mkt_activities')
      .insert({ tenant_id: OTRO, code: 'top_52', label: 'TOP 52' }).returning('id'))[0].id);
    id['acuerdoOtro'] = await ponerAcuerdo({ tenant: OTRO, activity: topOtro, supplier: id['pOtro'], desde: '2027-03-05', status: 'borrador', monto: null });
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);

    // Lo preparado ya tiene sus candados: las pruebas esperan lo normal.
    await trx.raw('SET LOCAL lock_timeout = 0');
    // ⭐ De aquí en adelante, como la app: `app_runtime`, bajo RLS (ley 8: nunca como superusuario).
    await trx.raw('SET LOCAL ROLE app_runtime');

    const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
    const storage = {
      putBuffer: async (_b: Buffer, _t: string, folder: string, nombre: string) => ({ key: `${folder}/${nombre}` }),
      remove: async () => undefined,
      signedUrl: async (key: string) => `https://almacen.invalid/${key}?firmada`,
    };
    svc = new SupplierPlansService(tk as never, { requireTenantId: () => M } as never, storage as never);
  }

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('la lista trae los mismos acuerdos que cuenta la cifra, con su proveedor y su plan; quien sólo ve recibe el conteo', async () => {
    // pA: plan 2027 comprometido, con un renglón de marzo.
    const planA = (await svc.crearPlan({ supplier_id: id['pA'], plan_year: 2027 }, AUX)).id;
    await svc.guardarRenglones(planA, { version: 1, lines: [{ month: '2027-03-01', activity_id: id['top'], channel: 'punto_venta',
      support_type: 'dinero', amount_mxn_before_vat: '5,000.00' }] }, AUX);
    await svc.subirEvidencia(planA, pdf(), { kind: 'aceptacion' }, AUX);
    await svc.comprometer(planA, JEFE);
    const renglonA = String((await trx('commercial.mkt_supplier_plan_lines').where({ plan_id: planA }).first('id')).id);
    // pC: su plan 2027 se canceló, así que no tiene plan vigente.
    const planC = (await svc.crearPlan({ supplier_id: id['pC'], plan_year: 2027 }, AUX)).id;
    await svc.cancelar(planC, { reason: 'El proveedor no participa este año' }, JEFE);

    // Entran (plan 2027, origen «plan del proveedor», sin renglón, sin cancelar):
    const a1 = await ponerAcuerdo({ supplier: id['pA'], desde: '2027-03-10', status: 'autorizado', monto: 1234.5 }); // con plan
    const a3 = await ponerAcuerdo({ supplier: id['pB'], desde: '2027-04-01', status: 'borrador', monto: null }); // sin plan
    const a8 = await ponerAcuerdo({ supplier: id['pC'], desde: '2027-06-01', status: 'borrador', monto: null }); // plan cancelado
    const a7 = await ponerAcuerdo({ supplier: null, desde: '2027-07-01', status: 'borrador', monto: 99 }); // sin proveedor del catálogo
    const a6 = await ponerAcuerdo({ supplier: id['pA'], desde: '2028-01-15', status: 'vigente', monto: 10 }); // enero es del plan 2027
    // No entran:
    await ponerAcuerdo({ supplier: id['pA'], desde: '2027-03-12', status: 'autorizado', monto: 500, line: renglonA }); // ya tiene renglón
    await ponerAcuerdo({ supplier: id['pA'], desde: '2027-05-01', status: 'cancelado', monto: 700 }); // cancelado
    await ponerAcuerdo({ supplier: id['pA'], desde: '2027-01-20', status: 'borrador', monto: null }); // enero 2027 es del plan 2026
    await ponerAcuerdo({ supplier: id['pB'], desde: '2028-02-01', status: 'borrador', monto: null }); // plan 2028

    const conLlave = await svc.listar(2027, true);
    // Además de lo de la prueba no hay nada: las tablas se construyeron vacías y el otro tenant no se ve.
    expect(conLlave.agreements_without_line_list?.map((a) => a.id)).toEqual([a1, a3, a8, a7, a6]);
    expect(conLlave.agreements_without_line).toBe(5);
    const [l1, l3, l8, l7, l6] = conLlave.agreements_without_line_list ?? [];
    expect(l1).toMatchObject({ supplier_id: id['pA'], plan_id: planA, status: 'autorizado', vigencia_desde: '2027-03-10', amount_cents: '123450' });
    expect(l1.supplier_name).toMatch(/IT17VPA/);
    expect(l3).toMatchObject({ supplier_id: id['pB'], plan_id: null, amount_cents: null });
    expect(l8).toMatchObject({ supplier_id: id['pC'], plan_id: null });
    expect(l7).toMatchObject({ supplier_id: null, plan_id: null, supplier_name: `${MARCA} escrito a mano`, amount_cents: '9900' });
    expect(l6).toMatchObject({ plan_id: planA, vigencia_desde: '2028-01-15' });
    expect(conLlave.agreements_without_line_list?.map((a) => a.id)).not.toContain(id['acuerdoOtro']);

    const sinLlave = await svc.listar(2027, false);
    expect(sinLlave.agreements_without_line).toBe(5);
    expect(sinLlave.agreements_without_line_list).toBeNull();

    // El año siguiente sólo ve el suyo.
    expect((await svc.listar(2028, true)).agreements_without_line).toBe(1);
  });
});
