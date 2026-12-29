/**
 * `[MKT.37]` `[MKT.38]` Regla 13: el ciclo de la promoción ESCRIBE (alta, archivos, folio, cierre) y no
 * está probado hasta que una prueba lo ejerce contra un Postgres real. Esto ejerce el SERVICIO REAL
 * (`PromoAgreementsService`) sobre las cuatro tablas de verdad, con la migración `[MKT.32]` aplicada:
 * CHECKs, la UNIQUE de canal + sucursal, el folio con candado, `FOR UPDATE`.
 *
 * El payload es el CONTRATO que mandará la pantalla de `[MKT.41]`/`[MKT.42]` (C3, todavía no
 * construida): JSON para la alta y el ciclo; FormData para el archivo (`file` + `kind`/`nota` como
 * texto). La pantalla de hoy (`mkt-acuerdos`) no da de alta nada. Cuando exista C3, esta prueba se
 * contrasta con lo que mande de verdad.
 *
 * Se sustituye sólo lo que no es base: el alcance (Mercadotecnia, todas las plazas) y el bucket (un
 * doble que cuenta lo que se sube y lo que se borra).
 *
 * ⚠️ No cubre la capa HTTP (multer, guard, `design:paramtypes`): se declara aparte.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que NO sea prod (`system_identifier`). Sin la
 * variable se salta y lo DICE en el título. TODO en una transacción que se revierte.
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
const JEFE = { id: '00000000-0000-0000-0000-0000000c0c0c', username: 'mkt_it_jefe' };
const MARCA = `IT-MKT37-${Date.now()}`;
const MIGS = [
  '../../../../../database/migrations-newdb/20260928120000_commercial_promo_agreements.js',
  '../../../../../database/migrations-newdb/20261121090019_mkt32_promo_agreements_ciclo_proveedor.js',
  // [PAM.1.1] R1.2: la clasificación del acuerdo (listas, columnas, medios y la vista de campañas).
  '../../../../../database/migrations-newdb/20261223132102_pam_1_2_acuerdo_nace_en_el_calendario.js',
  // [PAM.1.7] R1.3: el plan del proveedor y la liga del acuerdo a su renglón.
  '../../../../../database/migrations-newdb/20261223193928_pam_1_7_plan_del_proveedor.js',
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

const base = baseRealDisponible("la prueba de integración del ciclo no corre", "[MKT.37/38]");
const suite = base.medir ? describe : describe.skip;
const titulo = base.medir
  ? '[MKT.37/38] Ciclo de la promoción contra Postgres real (transacción revertida)'
  : '[MKT.37/38] NO MEDIDO — sin TP_IT_DB local la prueba de integración del ciclo no corre';

const dia = (n: number): string => {
  const [y, m, d] = todayMx().split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

/**
 * `[PAM.1.1]` R1.2: desde la clasificación obligatoria, el alta la trae. La mínima: nace del plan del
 * proveedor, TOP 52 y el flyer; las ids salen de la siembra de la migración (`beforeAll`).
 */
let CLASIFICACION: Partial<CrearAcuerdoDto> = {};

/** Lo que manda el alta: proveedor, vigencia, mecánica y canales (D2: canal + sucursal). */
const alta = (desde: number, hasta: number, extra: Partial<CrearAcuerdoDto> = {}): CrearAcuerdoDto => ({
  empresa: 'Mega Dulces',
  proveedor: MARCA,
  fecha_negociacion: dia(desde - 5),
  vigencia_desde: dia(desde),
  vigencia_hasta: dia(hasta),
  mecanica: '2x1 en la presentación de 12',
  recurso: 'proveedor_sin_cargo',
  canales: [{ canal: 'mostrador', warehouse_code: '01' }, { canal: 'preventa' }],
  ...CLASIFICACION,
  ...extra,
});

const pdf = (nombre = 'aprobacion.pdf'): ArchivoSubidoMkt => {
  const buffer = Buffer.from(`%PDF-1.7\n${MARCA}\n%%EOF`);
  return { buffer, size: buffer.length, originalname: nombre, mimetype: 'application/pdf' };
};
const exeDisfrazado = (): ArchivoSubidoMkt => {
  const buffer = Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]);
  return { buffer, size: buffer.length, originalname: 'nota.pdf', mimetype: 'application/pdf' };
};

/** El status HTTP y el cuerpo de un rechazo, o 200 si no lo hubo. */
async function resultado<T>(p: Promise<T>): Promise<{ status: number; body: Record<string, unknown> | T }> {
  try {
    return { status: 200, body: await p };
  } catch (e) {
    if (e instanceof HttpException) return { status: e.getStatus(), body: e.getResponse() as Record<string, unknown> };
    throw e;
  }
}

suite(titulo, () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let svc: PromoAgreementsService;
  const subidas: string[] = [];
  const borradas: string[] = [];
  let falloAlRegistrar = false;

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    // El esquema que se prueba es el del REPO (el que tienen prod y el CI), no el que tenga esta
    // base: una base local puede venir de un borrador viejo de [MKT.1] (medido 2026-11-23: le
    // faltaba `cajas_can` y traía candados que el repo no tiene). Las tablas que haya se apartan a
    // otro esquema y se construyen las del repo con sus migraciones. Todo dentro de la transacción
    // que se revierte: al terminar, la base queda como estaba.
    await trx.raw('CREATE SCHEMA mkt_it_aparte');
    for (const t of TABLAS) {
      if ((await trx.raw('SELECT to_regclass(?) AS r', [`commercial.${t}`])).rows[0].r) {
        await trx.raw(`ALTER TABLE commercial.${t} SET SCHEMA mkt_it_aparte`);
      }
    }
    const { rows: viejos } = await trx.raw(`
      SELECT tg.tgname, c.relname FROM pg_trigger tg
        JOIN pg_class c ON c.oid = tg.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
        JOIN pg_proc p ON p.oid = tg.tgfoid JOIN pg_namespace pn ON pn.oid = p.pronamespace
       WHERE n.nspname = 'mkt_it_aparte' AND NOT tg.tgisinternal AND pn.nspname = 'commercial' AND p.proname = ANY(?)`,
      [FUNCIONES_R13]);
    for (const v of viejos as Array<{ tgname: string; relname: string }>) {
      await trx.raw(`DROP TRIGGER ${v.tgname} ON mkt_it_aparte.${v.relname}`);
    }
    const req = createRequire(__filename);
    for (const m of MIGS) await (req(resolvePath(__dirname, m)) as { up: (k: Knex) => Promise<void> }).up(trx);
    // [PAM.1.1] Las ids de la clasificación mínima del ayudante `alta`, de lo que sembró la migración.
    const top = await trx('commercial.mkt_activities').where({ tenant_id: M, code: 'top_52' }).first('id');
    const flyer = await trx('commercial.mkt_media').where({ tenant_id: M, code: 'flyer_top' }).first('id');
    // [PAM.1.7] D50: lo que nace del plan del proveedor lleva su proveedor del catálogo (sin plan comprometido no pide renglón).
    const proveedor = await trx('catalog.suppliers')
      .insert({ tenant_id: M, code: `IT-MKT-${Date.now() % 1_000_000}`, name: `${MARCA} proveedor` }).returning('id');
    CLASIFICACION = { origin: 'plan_proveedor', supplier_id: String(proveedor[0].id), activity_id: String(top.id), media_ids: [String(flyer.id)] };

    const tk = {
      run: async <T>(fn: (t: Knex.Transaction) => Promise<T>): Promise<T> => {
        if (falloAlRegistrar && fn.toString().includes('storage_key: key')) {
          falloAlRegistrar = false;
          throw new Error('registro falló (simulado)');
        }
        // Cada llamada en su SAVEPOINT, como cada petición en su transacción: un rechazo de la base
        // no deja abortada la transacción de toda la prueba.
        return trx.transaction((sp) => fn(sp));
      },
    };
    svc = new PromoAgreementsService(
      tk as never,
      { requireTenantId: () => M } as never,
      { current: async () => ({ dims: { warehouse: { mode: 'all', values: [] } } }), assertCanRead: async () => undefined } as never,
      {
        putBuffer: async (_b: Buffer, _t: string, folder: string, nombre: string) => {
          const key = `${folder}/${subidas.length + 1}-${nombre}`;
          subidas.push(key);
          return { key };
        },
        remove: async (key: string) => { borradas.push(key); },
        signedUrl: async (key: string) => `https://bucket.local/${key}?firma=it`,
      } as never,
    );
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  const fila = (id: string) => trx('commercial.promo_agreements').where({ id }).first();

  let A = ''; // vigencia ya terminada: recorre todo el ciclo hasta cerrar

  it('alta: nace en borrador, sin folio, con canal + sucursal (mostrador 01 y toda la preventa)', async () => {
    const r = await svc.crear(alta(-20, -2), JEFE);
    A = String(r['id']);
    expect(await fila(A)).toMatchObject({ status: 'borrador', folio: null, proveedor: MARCA });
    const canales = await trx('commercial.promo_agreement_channels').where({ agreement_id: A }).orderBy('canal');
    expect(canales.map((c: { canal: string; warehouse_code: string | null }) => [c.canal, c.warehouse_code])).toEqual([
      ['mostrador', '01'],
      ['preventa', null],
    ]);
  });

  it('⛔ autorizar SIN la aprobación del proveedor → 409 y sigue en borrador', async () => {
    const r = await resultado(svc.autorizar(A, JEFE));
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ codigo: 'sin_aprobacion' });
    expect((await fila(A)).status).toBe('borrador');
  });

  it('⛔ un .exe renombrado a .pdf se rechaza por contenido y no llega al bucket', async () => {
    const antes = subidas.length;
    const r = await resultado(svc.subirArchivo(A, exeDisfrazado(), { kind: 'negociacion' }, JEFE));
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ codigo: 'tipo_no_permitido' });
    expect(subidas.length).toBe(antes);
  });

  it('⛔ la prueba de cumplimiento no se sube a un borrador (antes de tocar el bucket)', async () => {
    const antes = subidas.length;
    const r = await resultado(svc.subirArchivo(A, pdf('nc.pdf'), { kind: 'cumplimiento' }, JEFE));
    expect(r.status).toBe(409);
    expect(subidas.length).toBe(antes);
  });

  it('si el registro falla después de subir, el objeto se borra del bucket (no queda huérfano)', async () => {
    falloAlRegistrar = true;
    await expect(svc.subirArchivo(A, pdf(), { kind: 'negociacion' }, JEFE)).rejects.toThrow('simulado');
    expect(borradas).toEqual([subidas[subidas.length - 1]]);
    expect(Number((await trx('commercial.promo_agreement_files').where({ agreement_id: A }).count({ n: '*' }))[0].n)).toBe(0);
  });

  it('se sube la aprobación (FormData: file + kind) → fila con storage_key, sin enlace', async () => {
    const r = await svc.subirArchivo(A, pdf(), { kind: 'negociacion', nota: 'mensaje del proveedor' }, JEFE);
    expect(r).toMatchObject({ kind: 'negociacion', file_name: 'aprobacion.pdf', file_url: null, subido: true });
    const f = await trx('commercial.promo_agreement_files').where({ id: r.id }).first();
    expect(f.storage_key).toMatch(new RegExp(`^mkt/acuerdos/${A}/`));
    expect(f).toMatchObject({ mime_type: 'application/pdf', uploaded_by_username: JEFE.username, channel_id: null });
    const url = await svc.urlArchivo(r.id);
    expect(url).toMatchObject({ expira_en_s: 600 });
    expect(url.url).toContain('firma=it');
  });

  it('autorizar con la aprobación → folio MKT-NNNN propio; el contador de pedidos NO se mueve', async () => {
    const seqAntes = await trx('commercial.order_sequences').where({ tenant_id: M }).select('year', 'current_value').orderBy('year');
    const maxAntes = (await trx.raw(
      `SELECT coalesce(max(substring(folio from '^MKT-([0-9]+)$')::int), 0) AS n FROM commercial.promo_agreements WHERE tenant_id = ?`, [M],
    )).rows[0].n;
    const r = await svc.autorizar(A, JEFE);
    const esperado = `MKT-${String(Number(maxAntes) + 1).padStart(4, '0')}`;
    expect(r['folio']).toBe(esperado);
    expect(await fila(A)).toMatchObject({ status: 'autorizado', folio: esperado, authorized_by_username: JEFE.username });
    const seqDespues = await trx('commercial.order_sequences').where({ tenant_id: M }).select('year', 'current_value').orderBy('year');
    expect(seqDespues).toEqual(seqAntes);
  });

  it('⛔ autorizar otra vez → 409 (no saca un segundo folio)', async () => {
    expect((await resultado(svc.autorizar(A, JEFE))).status).toBe(409);
  });

  it('la etapa sale de la vigencia: terminó antier → «esperando al proveedor», 2 días', async () => {
    const d = await svc.obtener(A, true);
    expect(d.etapa).toBe('esperando_proveedor');
    expect(d.dias_esperando).toBe(2);
    expect(d['vigencia_desde']).toBe(dia(-20)); // la fecha llega como texto, no «Mon Oct 05»
  });

  it('⛔ cerrar SIN prueba de cumplimiento → 409; tampoco por el endpoint viejo de estado', async () => {
    const r = await resultado(svc.cerrar(A, JEFE));
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ codigo: 'sin_cumplimiento' });
    expect((await resultado(svc.cambiarEstado(A, 'cerrado', JEFE))).status).toBe(409);
    expect((await resultado(svc.cambiarEstado(A, 'vigente', JEFE))).status).toBe(409);
    expect((await fila(A)).status).toBe('autorizado');
  });

  let B = ''; // un borrador de otro proveedor, para el cruce de códigos

  it('código de Kepler: hereda la vigencia; el mismo código en fechas que se pisan → 409 con los cruces', async () => {
    const code = `${MARCA}-C`;
    const c1 = await svc.agregarCodigo(A, { code });
    expect(c1).toMatchObject({ code, vigencia_desde: dia(-20), vigencia_hasta: dia(-2), cruces: [] });

    expect((await resultado(svc.agregarCodigo(A, { code }))).body).toMatchObject({ codigo: 'repetido' });

    B = String((await svc.crear(alta(-5, 10, { proveedor: `${MARCA}-B` }), JEFE))['id']);
    const cruce = await resultado(svc.agregarCodigo(B, { code }));
    expect(cruce.status).toBe(409);
    expect(cruce.body).toMatchObject({ codigo: 'cruce' });
    expect((cruce.body as { cruces: unknown[] }).cruces).toHaveLength(1);

    const aceptado = await svc.agregarCodigo(B, { code, aceptar_cruce: true });
    expect(aceptado.cruces).toHaveLength(1);

    // Kepler reutiliza: el mismo código en fechas que NO se pisan entra limpio.
    const libre = await svc.agregarCodigo(B, { code, vigencia_desde: dia(30), vigencia_hasta: dia(40) });
    expect(libre.cruces).toEqual([]);
  });

  it('cerrar CON la prueba de cumplimiento → cerrada, con quién y cuándo', async () => {
    await svc.subirArchivo(A, pdf('nota-credito.pdf'), { kind: 'cumplimiento' }, JEFE);
    const r = await svc.cerrar(A, JEFE);
    expect(r['status']).toBe('cerrado');
    const f = await fila(A);
    expect(f.closed_at).not.toBeNull();
    expect(f.closed_by_username).toBe(JEFE.username);
  });

  it('⛔ cerrada: no se le sube nada, no se cierra otra vez, no se le anotan códigos', async () => {
    const antes = subidas.length;
    expect((await resultado(svc.subirArchivo(A, pdf(), { kind: 'negociacion' }, JEFE))).status).toBe(409);
    expect(subidas.length).toBe(antes);
    expect((await resultado(svc.cerrar(A, JEFE))).body).toMatchObject({ codigo: 'terminada' });
    expect((await resultado(svc.agregarCodigo(A, { code: 'X1' }))).body).toMatchObject({ codigo: 'terminada' });
  });

  it('«no cumplió» (D13): sin motivo → 409; con motivo → guardado con su motivo y nota', async () => {
    const C = String((await svc.crear(alta(-15, -1, { proveedor: `${MARCA}-C` }), JEFE))['id']);
    await svc.subirArchivo(C, pdf(), { kind: 'negociacion' }, JEFE);
    await svc.autorizar(C, JEFE);
    expect((await resultado(svc.cancelar(C, { motivo: 'Se retractó' }, JEFE))).body).toMatchObject({ codigo: 'ya_empezo' });
    expect((await resultado(svc.noCumplio(C, { motivo: '  ' }, JEFE))).body).toMatchObject({ codigo: 'sin_motivo' });
    await svc.noCumplio(C, { motivo: 'Ya no responde', nota: 'tres correos sin respuesta' }, JEFE);
    expect(await fila(C)).toMatchObject({ status: 'no_cumplio', cierre_motivo: 'Ya no responde', cierre_nota: 'tres correos sin respuesta' });
  });

  it('cancelar: sólo la que todavía no empieza, con motivo', async () => {
    const D = String((await svc.crear(alta(10, 20, { proveedor: `${MARCA}-D` }), JEFE))['id']);
    await svc.subirArchivo(D, pdf(), { kind: 'negociacion' }, JEFE);
    await svc.autorizar(D, JEFE);
    expect((await svc.obtener(D, false)).etapa).toBe('por_iniciar');
    expect((await resultado(svc.noCumplio(D, { motivo: 'x' }, JEFE))).body).toMatchObject({ codigo: 'no_ha_empezado' });
    await svc.cancelar(D, { motivo: 'Se retractó' }, JEFE);
    expect(await fila(D)).toMatchObject({ status: 'cancelado', cierre_motivo: 'Se retractó' });
  });

  it('borrador: se edita y se descarta; lo autorizado no', async () => {
    const editado = await svc.editarBorrador(B, alta(-5, 12, { proveedor: `${MARCA}-B2` }));
    expect(editado['proveedor']).toBe(`${MARCA}-B2`);
    await svc.descartarBorrador(B);
    expect((await trx('commercial.promo_agreements').where({ id: B }).first()).deleted_at).not.toBeNull();
    expect((await resultado(svc.descartarBorrador(A))).status).toBe(409);
    expect((await resultado(svc.editarBorrador(A, alta(-20, -2)))).status).toBe(409);
  });

  it('⛔ canales: mostrador sin sucursal, canal repetido o sucursal inexistente → 400 con su nombre', async () => {
    const r1 = await resultado(svc.crear(alta(1, 5, { canales: [{ canal: 'mostrador' }] }), JEFE));
    expect(r1.status).toBe(400);
    const r2 = await resultado(svc.crear(alta(1, 5, { canales: [{ canal: 'preventa' }, { canal: 'preventa' }] }), JEFE));
    expect(r2.status).toBe(400);
    const r3 = await resultado(svc.crear(alta(1, 5, { canales: [{ canal: 'mayoreo', warehouse_code: 'NO-EXISTE' }] }), JEFE));
    expect(r3.status).toBe(400);
  });

  it('[MKT.41] buscador de proveedores: sin acentos, por palabras; con menos de 2 letras no busca', async () => {
    const code = `IT-${Date.now() % 1_000_000}`;
    await trx('catalog.suppliers').insert({ tenant_id: M, code, name: `${MARCA} Gelatinas Señorial` });
    const r = await svc.buscarProveedores(`senorial ${MARCA}`);
    expect(r.map((p) => p.code)).toContain(code);
    expect(await svc.buscarProveedores('s')).toEqual([]);
    expect((await svc.buscarProveedores('a')).length).toBe(0);
  });

  it('[MKT.41] el cuerpo EXACTO que manda la alta del formato MKTN001 se guarda y se lee igual', async () => {
    // Copiado del POST que mandó la pantalla en el recorrido del 2026-11-24 (con datos inventados):
    // 8 sucursales + Mayoreo y Ruta diaria SIN sucursal (LP/CAN/MOR) + Ruta vecinal, con cargo por canal.
    const sucursales = ['01', '03', '02', '04', '08', '07', '06', '05'];
    const dto: CrearAcuerdoDto = {
      empresa: 'Mega Dulces De Los Altos', proveedor: `${MARCA}-F`, supplier_id: null, agente_ventas: 'Agente de prueba',
      fecha_negociacion: dia(-1), periodo: 12, vigencia_desde: dia(7), vigencia_hasta: dia(12), vigencia_hasta_texto: null,
      mecanica: '1. 2x1 en gelatinas mini 800 g\n2. 8% de descuento en gelatinas 120 g',
      oferta_negociada: 'Cobrar con el código de promoción.', recurso: 'cedis_nota_credito', recurso_otros: null,
      presupuesto_tipo: 'topado', presupuesto_detalle: null, presupuesto_fecha: dia(12),
      conceptos: 'Reporte de lo vendido y regalado; lo paga con nota de crédito.', monto: null,
      distribucion_producto: 'Gelatina mini 800 g (prueba)', distribucion_codigo: '99011', distribucion_cargo: null,
      canales: [
        ...sucursales.map((c, i) => ({ canal: 'mostrador' as const, warehouse_code: c, cajas_texto: i === 0 ? '10 cajas' : null, con_cargo: true })),
        { canal: 'mayoreo', warehouse_code: null, cajas_lp: 5, cajas_can: 3, cajas_mor: null, con_cargo: true },
        { canal: 'ruta', warehouse_code: null, cajas_lp: null, cajas_can: null, cajas_mor: null, con_cargo: false },
        { canal: 'preventa', warehouse_code: null, cajas_texto: null, con_cargo: true },
      ],
      // [PAM.1.1] desde R1.2 la alta también manda «En el plan del año» (de dónde nace, activación y medios).
      ...CLASIFICACION,
    };
    const r = await resultado(svc.crear(dto, JEFE));
    expect(r.status).toBe(200);
    const id = String((r.body as Record<string, unknown>)['id']);
    const d = await svc.obtener(id, true);
    expect(d).toMatchObject({ periodo: 12, distribucion_codigo: '99011', conceptos: expect.stringContaining('nota de crédito') });
    const canales = d.canales.map((c) => `${c.canal}|${c.warehouse_code ?? '-'}|${c.con_cargo}|${c.cajas_texto ?? ''}|${c.cajas_lp ?? ''}`);
    expect(canales).toHaveLength(11);
    expect(canales).toContain('mayoreo|-|true||5');
    expect(canales).toContain('ruta|-|false||');
    expect(canales).toContain('mostrador|01|true|10 cajas|');
  });

  it('el listado trae la etapa derivada de cada promoción de esta corrida', async () => {
    const lista = (await svc.listar({ verDinero: true })).filter((a) => a.proveedor.startsWith(MARCA));
    const porProveedor = Object.fromEntries(lista.map((a) => [a.proveedor, a.etapa]));
    expect(porProveedor).toMatchObject({
      [MARCA]: 'cerrada',
      [`${MARCA}-C`]: 'no_cumplio',
      [`${MARCA}-D`]: 'cancelada',
    });
  });
});
