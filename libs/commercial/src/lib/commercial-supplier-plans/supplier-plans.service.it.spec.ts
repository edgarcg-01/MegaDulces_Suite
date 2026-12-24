/**
 * `[PAM.1.7]` R1.3 · C2a — El servicio del plan del proveedor contra Postgres real, con el ROL DE LA APP
 * (`app_runtime`, bajo RLS) y con lo que manda la pantalla (ley 6). Ficha R1.3 de
 * `FASE_PAM_PLAN_ANUAL_MERCADOTECNIA.md`, «Pruebas · Contra base real» y «Cuadre».
 *
 * Corre sólo con `TP_IT_DB` apuntando a una base LOCAL (nunca prod: se verifica el `system_identifier`). Todo pasa
 * dentro de una transacción que se revierte, y el esquema es el del repo: lo que haya en esa base se aparta y se
 * construye con las migraciones, como en `supplier-plans.base.it.spec.ts`.
 *
 * ⚠️ NO MEDIDO aquí: «dos `crearPlan` a la vez dejan uno» necesita dos conexiones, y en el CI estas pruebas corren a
 * la vez sobre la misma base mientras otras apartan tablas con candados exclusivos. Esa prueba va con la simulación
 * de escala en una copia local (C4). Lo que sí se mide: el candado se toma, y un plan vigente se devuelve en vez de
 * abrir otro.
 *
 * Los valores esperados del avance están sumados a mano en el comentario de su caso, no salen del código (ley 16).
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import { randomUUID } from 'node:crypto';
import knexFactory, { type Knex } from 'knex';
import { HttpException } from '@nestjs/common';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { SupplierPlansService } from './supplier-plans.service';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000e0e18';
const JEFE = { id: '00000000-0000-0000-0000-0000000c0c18', username: 'mkt_it_jefe' };
const AUX = { id: '00000000-0000-0000-0000-0000000a0a18', username: 'mkt_it_aux' };
const MARCA = `IT-PAM17S-${Date.now()}`;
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

const base = baseRealDisponible('la prueba del servicio del plan del proveedor no corre', '[PAM.1.7]');
const suite = base.medir ? describe : describe.skip;
const titulo = base.medir
  ? '[PAM.1.7] Servicio del plan del proveedor contra Postgres real, con el rol de la app (transacción revertida)'
  : '[PAM.1.7] NO MEDIDO — sin TP_IT_DB local la prueba del servicio del plan del proveedor no corre';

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
  let svc: SupplierPlansService;
  let tenant = M;
  const id: Record<string, string> = {};
  const subidos: string[] = [];
  const borrados: string[] = [];
  /** Lo que pasa «mientras sube el archivo»: otra persona que cambia el plan entre la revisión y el registro. */
  let mientrasSube: (() => Promise<void>) | null = null;
  let folio = 0;

  /** Un acuerdo MKTN001 tal como queda en la base, clasificado como «plan del proveedor» (R1.2). */
  const acuerdo = (o: { supplier: string; desde: string; status: string; monto: number | null; line: string | null }) => {
    const firmado = o.status !== 'borrador' && o.status !== 'cancelado';
    const [y, m, d] = o.desde.split('-').map(Number);
    const hasta = new Date(Date.UTC(y, m - 1, d + 20)).toISOString().slice(0, 10);
    return {
      tenant_id: M, folio: o.status === 'borrador' ? null : `IT17S-${++folio}`, empresa: 'Mega Dulces', proveedor: MARCA,
      supplier_id: o.supplier, apoyo: 'sell_out', fecha_negociacion: '2026-12-20', vigencia_desde: o.desde,
      vigencia_hasta: hasta, mecanica: '2x1', presupuesto_tipo: 'topado', recurso: 'proveedor_sin_cargo', status: o.status,
      monto: o.monto,
      authorized_by: firmado ? JEFE.id : null, authorized_by_username: firmado ? JEFE.username : null,
      authorized_at: firmado ? trx.fn.now() : null,
      cierre_motivo: o.status === 'no_cumplio' ? 'No entregó la nota de crédito' : null,
      closed_at: o.status === 'cerrado' || o.status === 'no_cumplio' ? trx.fn.now() : null,
      origin: 'plan_proveedor', activity_id: id['top'], moves: 'pull', classified_at: trx.fn.now(),
      classified_by: AUX.id, created_by: AUX.id, created_by_username: AUX.username, supplier_plan_line_id: o.line,
    };
  };
  const ponerAcuerdo = async (o: Parameters<typeof acuerdo>[0]): Promise<string> =>
    String((await trx('commercial.promo_agreements').insert(acuerdo(o)).returning('id'))[0].id);

  const renglon = (o: Record<string, unknown> = {}) => ({
    month: '2027-03-01', activity_id: id['top'], channel: 'punto_venta', support_type: 'dinero', amount_mxn_before_vat: '1,000.00', ...o,
  });

  /** Abre un plan, le guarda un renglón, sube la aceptación y lo compromete. */
  async function planComprometido(supplier: string, monto = '2,000.00'): Promise<string> {
    const p = (await svc.crearPlan({ supplier_id: supplier, plan_year: 2027 }, AUX)).id;
    await svc.guardarRenglones(p, { version: 1, lines: [renglon({ amount_mxn_before_vat: monto })] }, AUX);
    await svc.subirEvidencia(p, pdf(), { kind: 'aceptacion' }, AUX);
    await svc.comprometer(p, JEFE);
    return p;
  }

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    // El otro tenant va ANTES de la migración: el mapa de estados se siembra para los tenants que existen.
    await trx.raw(`INSERT INTO identity.tenants (id, slug, nombre) VALUES (?, 'pam17s-it-otro', 'Otro tenant (prueba)')
                   ON CONFLICT (id) DO NOTHING`, [OTRO]);
    await trx.raw('CREATE SCHEMA pam17s_it_aparte');
    for (const t of TABLAS) {
      if ((await trx.raw('SELECT to_regclass(?) AS r', [`commercial.${t}`])).rows[0].r) {
        await trx.raw(`ALTER TABLE commercial.${t} SET SCHEMA pam17s_it_aparte`);
      }
    }
    const { rows: viejos } = await trx.raw(`
      SELECT tg.tgname, c.relname FROM pg_trigger tg
        JOIN pg_class c ON c.oid = tg.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
        JOIN pg_proc p ON p.oid = tg.tgfoid JOIN pg_namespace pn ON pn.oid = p.pronamespace
       WHERE n.nspname = 'pam17s_it_aparte' AND NOT tg.tgisinternal AND pn.nspname = 'commercial' AND p.proname = ANY(?)`,
      [FUNCIONES_R13]);
    for (const v of viejos as Array<{ tgname: string; relname: string }>) {
      await trx.raw(`DROP TRIGGER ${v.tgname} ON pam17s_it_aparte.${v.relname}`);
    }
    const req = createRequire(__filename);
    for (const m of MIGS) await (req(resolvePath(__dirname, m)) as { up: (k: Knex) => Promise<void> }).up(trx);
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);

    id['top'] = String((await trx('commercial.mkt_activities').where({ tenant_id: M, code: 'top_52' }).first('id')).id);
    const sufijo = Date.now() % 100000;
    const proveedor = async (tenantId: string, code: string) =>
      String((await trx('catalog.suppliers').insert({ tenant_id: tenantId, code, name: `${MARCA} ${code}` }).returning('id'))[0].id);
    id['p1'] = await proveedor(M, `IT17SA${sufijo}`);
    id['p2'] = await proveedor(M, `IT17SB${sufijo}`);
    id['p3'] = await proveedor(M, `IT17SC${sufijo}`);
    id['pOtro'] = await proveedor(OTRO, `IT17SO${sufijo}`);
    id['temporada'] = String((await trx('catalog.seasons')
      .insert({ tenant_id: M, key: `it17s_${sufijo}`, name: `${MARCA} temporada`, date_rule: 'fija', sort_order: 999 })
      .returning('id'))[0].id);
    id['camp'] = String((await trx('budget.campaigns').insert({ tenant_id: M, name: `${MARCA} Tianguis`,
      campaign_type: 'promociones', status: 'activa', start_date: '2027-02-01', end_date: '2027-03-31' }).returning('id'))[0].id);

    // ⭐ De aquí en adelante, como la app: `app_runtime`, bajo RLS (ley 8: nunca como superusuario).
    await trx.raw('SET LOCAL ROLE app_runtime');

    // El servicio de verdad, con la transacción de la prueba en lugar de la del request (cada `run` es un savepoint).
    const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
    const storage = {
      putBuffer: async (_b: Buffer, _t: string, folder: string, nombre: string) => {
        const key = `${folder}/${subidos.length}-${nombre}`;
        subidos.push(key);
        if (mientrasSube) await mientrasSube();
        return { key };
      },
      remove: async (key: string) => {
        borrados.push(key);
      },
      signedUrl: async (key: string) => `https://almacen.invalid/${key}?firmada`,
    };
    svc = new SupplierPlansService(tk as never, { requireTenantId: () => tenant } as never, storage as never);
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('abrir el plan: uno vigente por proveedor y año; abrirlo otra vez devuelve el mismo; un proveedor de otro tenant no existe', async () => {
    const a = await svc.crearPlan({ supplier_id: id['p1'], plan_year: 2027 }, AUX);
    expect(a.created).toBe(true);
    id['plan1'] = a.id;
    expect(await svc.crearPlan({ supplier_id: id['p1'].toUpperCase(), plan_year: 2027 }, AUX)).toEqual({ id: a.id, created: false });
    const fila = await trx('commercial.mkt_supplier_plans').where({ id: a.id }).first('status', 'version', 'created_by');
    expect(fila).toEqual({ status: 'borrador', version: 1, created_by: AUX.id });

    const ajeno = await resultado(svc.crearPlan({ supplier_id: id['pOtro'], plan_year: 2027 }, AUX));
    expect(ajeno).toMatchObject({ status: 400, body: { codigo: 'sin_proveedor' } });
    expect((await resultado(svc.crearPlan({ supplier_id: randomUUID(), plan_year: 2027 }, AUX))).body).toMatchObject({ codigo: 'sin_proveedor' });
    expect((await resultado(svc.crearPlan({ supplier_id: id['p1'], plan_year: 2019 }, AUX))).body).toMatchObject({ codigo: 'anio_invalido' });
    // El nacimiento del plan quedó en el rastro, a nombre de quien lo abrió.
    const nacio = await trx('analytics.state_transitions').where({ entity_id: a.id }).select('from_status', 'to_status', 'actor');
    expect(nacio).toEqual([{ from_status: null, to_status: 'borrador', actor: AUX.id }]);
  });

  it('el candado por proveedor y año se toma al abrir y al escribir el plan, aunque el plan no haya nacido por crearPlan', async () => {
    /** ¿Esta conexión tiene el candado de ese proveedor y año? Un candado de 64 bits viaja partido en `classid` y `objid`. */
    const tiene = async (proveedor: string, anio: number): Promise<boolean> => {
      const { rows } = await trx.raw(
        `SELECT count(*)::int AS n FROM pg_locks
          WHERE locktype = 'advisory' AND pid = pg_backend_pid() AND granted
            AND ((classid::bigint << 32) | objid::bigint) = hashtextextended(?, 0)`,
        [`mkt_supplier_plan:${M}:${proveedor}:${anio}`]);
      return rows[0].n === 1;
    };
    expect(await tiene(id['p1'], 2027)).toBe(true); // lo tomó crearPlan en el caso anterior
    expect(await tiene(id['p1'], 2028)).toBe(false); // el control: otro año, otro candado

    const pid = String((await trx('commercial.mkt_supplier_plans')
      .insert({ tenant_id: M, supplier_id: id['p3'], plan_year: 2028, created_by: AUX.id }).returning('id'))[0].id);
    expect(await tiene(id['p3'], 2028)).toBe(false);
    await svc.guardarRenglones(pid, { version: 1, lines: [renglon({ month: '2028-03-01' })] }, AUX);
    expect(await tiene(id['p3'], 2028)).toBe(true);
  });

  it('guardar el borrador: agrega, cambia y quita de una vez; la versión vieja recibe «recarga»; si un renglón no pasa, no queda ninguno', async () => {
    const p = id['plan1'];
    const r1 = await svc.guardarRenglones(p, {
      version: 1,
      lines: [
        renglon({ month: '2027-03-01', season_id: id['temporada'], amount_mxn_before_vat: '$12,500.50' }),
        renglon({ month: '2027-02-01', campaign_id: id['camp'], support_type: 'producto', description: 'Exhibidor con producto a costo', amount_mxn_before_vat: 800 }),
      ],
    }, AUX);
    expect(r1).toEqual({ id: p, version: 2, lines_added: 2, lines_updated: 0, lines_removed: 0 });

    // Otra persona guardó antes: la versión 1 ya no es la de la base.
    const vieja = await resultado(svc.guardarRenglones(p, { version: 1, lines: [] }, AUX));
    expect(vieja).toMatchObject({ status: 409, body: { codigo: 'version' } });
    expect(String(vieja.body['message'])).toContain('recarga');

    // Un renglón en cero envenena el lote: no se guarda ninguno y la versión no avanza.
    const veneno = await resultado(svc.guardarRenglones(p, { version: 2, lines: [renglon(), renglon({ amount_mxn_before_vat: '0' })] }, AUX));
    expect(veneno).toMatchObject({ status: 400, body: { codigo: 'valor_no_positivo', indice: 1 } });
    expect(await trx('commercial.mkt_supplier_plan_lines').where({ plan_id: p }).count('* as n').first()).toEqual({ n: '2' });
    expect((await trx('commercial.mkt_supplier_plans').where({ id: p }).first('version')).version).toBe(2);

    // Cambiar el de marzo, quitar el de febrero y agregar uno de abril.
    const guardados = await trx('commercial.mkt_supplier_plan_lines').where({ plan_id: p }).orderBy('month').select('id', 'month');
    const marzo = String(guardados[1].id);
    const r2 = await svc.guardarRenglones(p, {
      version: 2,
      lines: [
        renglon({ id: marzo, month: '2027-03-01', amount_mxn_before_vat: '15000' }),
        renglon({ month: '2027-04-01', support_type: 'promocional', description: 'Playeras con la marca', amount_mxn_before_vat: '3,000' }),
      ],
    }, AUX);
    expect(r2).toEqual({ id: p, version: 3, lines_added: 1, lines_updated: 1, lines_removed: 1 });
    const quedan = await trx('commercial.mkt_supplier_plan_lines').where({ plan_id: p }).orderBy('month')
      .select('id', 'amount_mxn_before_vat', 'support_type', 'season_id');
    expect(quedan.map((x: Record<string, unknown>) => [x['amount_mxn_before_vat'], x['support_type']])).toEqual([['15000.00', 'dinero'], ['3000.00', 'promocional']]);
    // Guardar sin temporada se la quita: el borrador entero es lo que manda la pantalla.
    expect(quedan[0]['season_id']).toBeNull();
    id['marzo'] = marzo;
    id['abril'] = String(quedan[1]['id']);

    // Un renglón que no es de este plan no se cuela por su id.
    const ajeno = await resultado(svc.guardarRenglones(p, { version: 3, lines: [renglon({ id: randomUUID() })] }, AUX));
    expect(ajeno).toMatchObject({ status: 409, body: { codigo: 'renglon_no_es_del_plan' } });
  });

  it('comprometer exige la aceptación del proveedor; repetirlo no cambia quién ni cuándo; el borrador ya no se guarda', async () => {
    const p = id['plan1'];
    expect(await resultado(svc.comprometer(p, JEFE))).toMatchObject({ status: 409, body: { codigo: 'sin_evidencia' } });
    expect(await resultado(svc.comprometer(p, { username: 'sin id' }))).toMatchObject({ status: 400, body: { codigo: 'sin_usuario' } });

    // El respaldo de un ajuste no entra en borrador, y como se revisa antes de subir, no llega al almacén.
    const antes = subidos.length;
    expect(await resultado(svc.subirEvidencia(p, pdf(), { kind: 'ajuste' }, AUX))).toMatchObject({ status: 409, body: { codigo: 'ajuste_sin_comprometer' } });
    expect(await resultado(svc.subirEvidencia(p, { buffer: Buffer.from('hola'), size: 4, originalname: 'x.pdf' }, { kind: 'aceptacion' }, AUX)))
      .toMatchObject({ status: 400 });
    expect(subidos.length).toBe(antes);

    const f = await svc.subirEvidencia(p, pdf(), { kind: 'aceptacion', note: 'Correo del 20 de enero' }, AUX);
    expect(f).toMatchObject({ kind: 'aceptacion', line_id: null, note: 'Correo del 20 de enero', mime_type: 'application/pdf', uploaded_by_username: AUX.username });
    id['archivo'] = String(f['id']);
    expect(String((await trx('commercial.mkt_supplier_plan_files').where({ id: f['id'] }).first('storage_key')).storage_key)).toMatch(new RegExp(`^mkt/planes/${p}/`));

    expect(await svc.comprometer(p, JEFE)).toEqual({ id: p, status: 'comprometido', version: 4, changed: true });
    const sello = await trx('commercial.mkt_supplier_plans').where({ id: p }).first('committed_at', 'committed_by', 'committed_by_username');
    expect(sello.committed_by).toBe(JEFE.id);
    expect(await svc.comprometer(p, { id: AUX.id, username: AUX.username })).toEqual({ id: p, status: 'comprometido', version: 4, changed: false });
    expect(await trx('commercial.mkt_supplier_plans').where({ id: p }).first('committed_at', 'committed_by', 'committed_by_username')).toEqual(sello);

    const paso = await trx('analytics.state_transitions').where({ entity_id: p, to_status: 'comprometido' }).select('from_status', 'actor');
    expect(paso).toEqual([{ from_status: 'borrador', actor: JEFE.id }]);
    expect(await resultado(svc.guardarRenglones(p, { version: 4, lines: [] }, AUX))).toMatchObject({ status: 409, body: { codigo: 'estado' } });
  });

  it('ajustar con llave: repetirla no duplica; la misma llave en otro plan choca; sin motivo no entra', async () => {
    const p = id['plan1'];
    const llave = randomUUID();
    const dto = { renglon: renglon({ month: '2027-05-01', amount_mxn_before_vat: '4,500' }), adjust_reason: 'El proveedor sumó mayo en la feria', idempotency_key: llave };
    const a = await svc.agregarEnAjuste(p, dto, JEFE);
    expect(a).toMatchObject({ id: p, version: 5, created: true });
    expect(await svc.agregarEnAjuste(p, dto, JEFE)).toEqual({ id: p, line_id: a.line_id, version: 5, created: false });
    expect(await trx('commercial.mkt_supplier_plan_lines').where({ idempotency_key: llave }).count('* as n').first()).toEqual({ n: '1' });
    id['mayo'] = a.line_id;

    expect(await resultado(svc.agregarEnAjuste(p, { ...dto, adjust_reason: '  ', idempotency_key: randomUUID() }, JEFE)))
      .toMatchObject({ status: 400, body: { codigo: 'sin_motivo' } });

    id['plan2'] = await planComprometido(id['p2']);
    expect(await resultado(svc.agregarEnAjuste(id['plan2'], dto, JEFE))).toMatchObject({ status: 409, body: { codigo: 'llave_de_otro_plan' } });
  });

  it('la evidencia de un ajuste puede nombrar su renglón, si es del plan; la URL sale firmada', async () => {
    const f = await svc.subirEvidencia(id['plan1'], pdf(), { kind: 'ajuste', line_id: id['mayo'] }, JEFE);
    expect(f).toMatchObject({ kind: 'ajuste', line_id: id['mayo'] });
    const renglonDelOtro = String((await trx('commercial.mkt_supplier_plan_lines').where({ plan_id: id['plan2'] }).first('id')).id);
    expect(await resultado(svc.subirEvidencia(id['plan1'], pdf(), { kind: 'ajuste', line_id: renglonDelOtro }, JEFE)))
      .toMatchObject({ status: 409, body: { codigo: 'renglon_no_es_del_plan' } });
    expect((await svc.urlEvidencia(id['archivo'])).url).toContain(`mkt/planes/${id['plan1']}/`);
    expect(await resultado(svc.urlEvidencia(randomUUID()))).toMatchObject({ status: 404 });
  });

  it('si el plan cambia mientras sube el archivo, no se registra y el objeto subido se borra', async () => {
    const p = (await svc.crearPlan({ supplier_id: id['p3'], plan_year: 2027 }, AUX)).id;
    mientrasSube = async () => {
      await trx('commercial.mkt_supplier_plans').where({ id: p }).update({
        status: 'cancelado', cancelled_at: trx.fn.now(), cancelled_by: JEFE.id, cancel_reason: 'Otra persona lo canceló',
      });
    };
    try {
      expect(await resultado(svc.subirEvidencia(p, pdf(), { kind: 'aceptacion' }, AUX))).toMatchObject({ status: 409, body: { codigo: 'estado' } });
    } finally {
      mientrasSube = null;
    }
    expect(borrados).toEqual([subidos[subidos.length - 1]]);
    expect(await trx('commercial.mkt_supplier_plan_files').where({ plan_id: p }).count('* as n').first()).toEqual({ n: '0' });
  });

  it('cancelar un renglón: no con firmados, no el último, sí con motivo; repetirlo no cambia nada', async () => {
    id['A1'] = await ponerAcuerdo({ supplier: id['p1'], desde: '2027-03-05', status: 'autorizado', monto: 5000, line: id['marzo'] });
    expect(await resultado(svc.cancelarRenglon(id['plan1'], id['marzo'], { reason: 'Ya no va' }, JEFE)))
      .toMatchObject({ status: 409, body: { codigo: 'con_firmados' } });
    expect(await resultado(svc.cancelarRenglon(id['plan1'], id['abril'], { reason: '' }, JEFE)))
      .toMatchObject({ status: 400, body: { codigo: 'sin_motivo' } });

    const c = await svc.cancelarRenglon(id['plan1'], id['abril'], { reason: 'El proveedor quitó las playeras' }, JEFE);
    expect(c).toMatchObject({ line_id: id['abril'], status: 'cancelado', changed: true });
    expect(await svc.cancelarRenglon(id['plan1'], id['abril'], { reason: 'otra vez' }, JEFE)).toMatchObject({ changed: false });
    const fila = await trx('commercial.mkt_supplier_plan_lines').where({ id: id['abril'] }).first('status', 'cancel_reason', 'cancelled_by');
    expect(fila).toEqual({ status: 'cancelado', cancel_reason: 'El proveedor quitó las playeras', cancelled_by: JEFE.id });
    const paso = await trx('analytics.state_transitions').where({ entity_id: id['abril'], to_status: 'cancelado' }).select('actor', 'reason');
    expect(paso).toEqual([{ actor: JEFE.id, reason: 'El proveedor quitó las playeras' }]);

    expect(await resultado(svc.cancelarRenglon(id['plan2'], String((await trx('commercial.mkt_supplier_plan_lines')
      .where({ plan_id: id['plan2'] }).first('id')).id), { reason: 'x' }, JEFE))).toMatchObject({ status: 409, body: { codigo: 'ultimo_renglon' } });
    expect(await resultado(svc.cancelarRenglon(id['plan1'], randomUUID(), { reason: 'x' }, JEFE))).toMatchObject({ status: 404 });
  });

  it('cerrar antes de que termine el año no; cancelar con firmados no; sin firmados sí, y deja libre el lugar', async () => {
    expect(await resultado(svc.cerrar(id['plan1'], JEFE))).toMatchObject({ status: 409, body: { codigo: 'antes_del_fin' } });
    expect(await resultado(svc.cancelar(id['plan1'], { reason: 'Se cayó' }, JEFE))).toMatchObject({ status: 409, body: { codigo: 'con_firmados' } });

    expect(await svc.cancelar(id['plan2'], { reason: 'El proveedor no invierte este año' }, JEFE)).toMatchObject({ status: 'cancelado', changed: true });
    expect(await svc.cancelar(id['plan2'], { reason: 'otra vez' }, JEFE)).toMatchObject({ changed: false });
    const paso = await trx('analytics.state_transitions').where({ entity_id: id['plan2'], to_status: 'cancelado' }).select('from_status', 'actor', 'reason');
    expect(paso).toEqual([{ from_status: 'comprometido', actor: JEFE.id, reason: 'El proveedor no invierte este año' }]);
    const otro = await svc.crearPlan({ supplier_id: id['p2'], plan_year: 2027 }, AUX);
    expect(otro.created).toBe(true);
    expect(otro.id).not.toBe(id['plan2']);
  });

  it('cuadre: el avance de la API es el sumado a mano y el de la vista, renglón por renglón y en la tira del año', async () => {
    // Plan 1, sumado a mano:
    //   renglones activos: marzo 15,000.00 + mayo 4,500.00 = 19,500.00 (abril, 3,000.00, está cancelado).
    //   acuerdos: A1 autorizado 5,000 (marzo) · A2 cerrado 2,000 (marzo) · A3 no cumplió 1,000 (mayo) · A4 vigente sin monto (mayo).
    //   firmado = 5,000 + 2,000 = 7,000 (A1, A2 y A4: tres firmados, uno sin monto); cumplido = 2,000; no cumplió = 1,000.
    //   % firmado = 7,000 / 19,500 = 35.897… → 35.9 · % cumplido = 2,000 / 19,500 = 10.256… → 10.3.
    //   Marzo: comprometido 15,000; firmado 7,000 → 46.666… → 46.7; cumplido 2,000 → 13.333… → 13.3.
    await ponerAcuerdo({ supplier: id['p1'], desde: '2027-03-10', status: 'cerrado', monto: 2000, line: id['marzo'] });
    await ponerAcuerdo({ supplier: id['p1'], desde: '2027-05-02', status: 'no_cumplio', monto: 1000, line: id['mayo'] });
    await ponerAcuerdo({ supplier: id['p1'], desde: '2027-05-03', status: 'vigente', monto: null, line: id['mayo'] });
    // Del plan y sin renglón: cuenta uno (el de junio); el cancelado y el de enero de 2027 (plan 2026) no.
    await ponerAcuerdo({ supplier: id['p1'], desde: '2027-06-01', status: 'borrador', monto: 900, line: null });
    await ponerAcuerdo({ supplier: id['p1'], desde: '2027-06-02', status: 'cancelado', monto: 900, line: null });
    await ponerAcuerdo({ supplier: id['p1'], desde: '2027-01-15', status: 'borrador', monto: 900, line: null });

    const d = await svc.obtener(id['plan1'], true);
    expect(d.money).toEqual({ currency: 'MXN', before_vat: true, unit: 'centavos' });
    expect(d.progress).toMatchObject({
      committed_cents: '1950000', signed_cents: '700000', fulfilled_cents: '200000', not_fulfilled_cents: '100000',
      agreements_signed: 3, agreements_signed_without_amount: 1, agreements_fulfilled: 1, agreements_not_fulfilled: 1,
      signed_pct: 35.9, fulfilled_pct: 10.3, lines_active: 2, pending_commit_cents: null,
    });
    const marzo = d.lines.find((l) => l.id === id['marzo']);
    // Las fechas no dependen de la zona del proceso: el CI corre en UTC y antes leía el 1 de marzo como 28 de febrero.
    expect(marzo).toMatchObject({ month: '2027-03-01', month_label: 'marzo de 2027', amount_cents: '1500000' });
    expect(marzo?.agreements?.map((a) => a.vigencia_desde).sort()).toEqual(['2027-03-05', '2027-03-10']);
    expect(marzo?.progress).toMatchObject({ committed_cents: '1500000', signed_cents: '700000', signed_pct: 46.7, fulfilled_pct: 13.3 });
    expect(marzo?.agreements?.length).toBe(2);
    expect(d.lines.find((l) => l.id === id['abril'])?.progress).toMatchObject({ committed_cents: null });
    expect(d.agreements_without_line_count).toBe(1);
    // Mismo instante (la misma transacción): el orden entre ellos no se compara.
    expect(d.files?.map((f) => f.kind).sort()).toEqual(['aceptacion', 'ajuste']);
    expect(d.history.cambios.map((c) => c.a).sort()).toEqual(['borrador', 'comprometido']);

    const vista = await trx('commercial.v_mkt_supplier_plan_progress').where({ plan_id: id['plan1'] }).first();
    expect(vista).toMatchObject({ lines_active: 2, agreements_signed: 3, agreements_signed_without_amount: 1, agreements_fulfilled: 1, agreements_not_fulfilled: 1 });
    expect([Number(vista.signed_pct), Number(vista.fulfilled_pct)]).toEqual([d.progress.signed_pct, d.progress.fulfilled_pct]);

    // La tira del año: sólo el plan 1 está comprometido (el 2 se canceló); el nuevo del proveedor 2 está en borrador, sin renglones.
    const b = await svc.listar('2027', true);
    expect(b.totals).toMatchObject({ committed_cents: '1950000', signed_cents: '700000', signed_pct: 35.9, plans_committed: 1, plans_draft: 1, plans_closed: 0, pending_commit_cents: '0' });
    expect(b.agreements_without_line).toBe(1);
    expect(b.plans.map((p) => p.status).sort()).toEqual(['borrador', 'cancelado', 'cancelado', 'comprometido']);
  });

  it('sin la llave de gestionar: conteos y porcentajes, ni un monto, ni acuerdos, ni evidencia (D40)', async () => {
    const d = await svc.obtener(id['plan1'], false);
    const b = await svc.listar(2027, false);
    for (const json of [JSON.stringify(d), JSON.stringify(b)]) {
      expect(json).not.toMatch(/_cents"|"amount|monto|storage_key|folio|"money":\{/);
    }
    expect(d).toMatchObject({ money: null, files: null, agreements_without_line: null, agreements_without_line_count: 1 });
    expect(d.progress).toMatchObject({ signed_pct: 35.9, agreements_signed: 3 });
    expect(b.totals).toMatchObject({ signed_pct: 35.9, plans_committed: 1 });
  });

  it('las listas de captura traen la temporada y la campaña de la prueba, y los canales y apoyos de la base', async () => {
    const c = await svc.catalogos();
    expect(c.seasons.map((s) => s.id)).toContain(id['temporada']);
    expect(c.campaigns.find((s) => s.id === id['camp'])).toMatchObject({ start_date: '2027-02-01', end_date: '2027-03-31' });
    expect(c.activities.map((a) => a.id)).toContain(id['top']);
    expect(c.channels).toEqual(['punto_venta', 'rd_vecinal', 'mayoreo', 'todos']);
    expect(c.support_types).toEqual(['dinero', 'producto', 'promocional']);
  });

  it('otro tenant no ve nada: ni la bandeja, ni el plan, ni puede ajustarlo', async () => {
    tenant = OTRO;
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [OTRO]);
    try {
      const b = await svc.listar(2027, true);
      expect(b.plans).toEqual([]);
      expect(b.totals).toMatchObject({ committed_cents: null, plans_committed: 0 });
      expect(await resultado(svc.obtener(id['plan1'], true))).toMatchObject({ status: 404 });
      expect(await resultado(svc.cancelarRenglon(id['plan1'], id['mayo'], { reason: 'x' }, JEFE))).toMatchObject({ status: 404 });
    } finally {
      tenant = M;
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    }
  });
});
