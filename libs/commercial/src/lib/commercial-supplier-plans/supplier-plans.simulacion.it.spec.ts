/**
 * `[PAM.1.7]` R1.3 · C4 — La simulación del plan del proveedor: las tres carreras que piden dos conexiones de verdad y
 * la escala del año (ficha R1.3 de `FASE_PAM_PLAN_ANUAL_MERCADOTECNIA.md`, «Pruebas · Contra base real» y «Escala»).
 *
 * ⛔ ESCRIBE Y CONFIRMA. Por eso no usa `TP_IT_DB`: las demás pruebas contra base real trabajan dentro de una
 * transacción que se revierte, y en el CI comparten la base. Ésta corre sólo con `TP_SIM_DB` apuntando a una COPIA
 * local dedicada, con la migración de R1.3 aplicada y con «sim» en el nombre de la base. Se niega con producción, con
 * un host que no sea local y con cualquier otra base. Sin `TP_SIM_DB` lo dice (NO MEDIDO) y no corre: el CI no la tiene.
 *
 * Cómo se fuerza el orden de llegada, sin esperas a ciegas: una tercera conexión (el «retén») toma un candado de tabla
 * en modo SHARE. El primer camino llega a su primera escritura en esa tabla —ya con el candado del plan y ya
 * revisado— y ahí se queda. Entonces llega el segundo. Con el candado del plan, el segundo espera en ese candado
 * (`advisory`); al soltar el retén, el primero termina y el segundo decide con lo que dejó el primero. Sin el candado
 * del plan (los mutantes), el segundo decide con lo de antes, y la prueba lo ve en el resultado.
 *
 * Lo esperado sale de la ficha (quien llega segundo ve lo que dejó el primero) y, en la escala, de los números que
 * arma la siembra, sumados aparte del código que se mide (ley 16).
 */
import { performance } from 'node:perf_hooks';
import knexFactory, { type Knex } from 'knex';
import { HttpException } from '@nestjs/common';
import type { BandejaDePlanes, DetalleDelPlan } from '@megadulces/contracts';
import { SupplierPlansService } from './supplier-plans.service';
import { PromoAgreementsService } from '../commercial-promo-agreements/promo-agreements.service';

const URL = process.env.TP_SIM_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const JEFE = { id: '00000000-0000-0000-0000-0000000c0c19', username: 'mkt_sim_jefe' };
const AUX = { id: '00000000-0000-0000-0000-0000000a0a19', username: 'mkt_sim_aux' };
const CORRIDA = Date.now() % 1_000_000;
const MARCA = `SIM-PAM17-${CORRIDA}`;
const ANIO_CARRERAS = 2030;
/** Ficha: setenta planes sintéticos de treinta y seis renglones. */
const PLANES = 70;
const RENGLONES = 36;
/** Una consulta de más de 500 ms no funciona (regla de Edgar). */
const PRESUPUESTO_MS = 500;
const VECES = 20;

const medir = URL !== '';
if (!medir) {
  process.stderr.write(
    '[PAM.1.7] NO MEDIDO — sin TP_SIM_DB (una copia local dedicada, con la migración de R1.3) no corren las carreras ni la escala del plan del proveedor.\n',
  );
}
const suite = medir ? describe : describe.skip;
const titulo = medir
  ? '[PAM.1.7] C4 · carreras con dos conexiones y escala del año, en una copia local (escribe y confirma)'
  : '[PAM.1.7] NO MEDIDO — sin TP_SIM_DB no corren las carreras ni la escala del plan del proveedor';

type Resultado = { status: number; body: Record<string, unknown> };
async function resultado<T>(p: Promise<T>): Promise<Resultado> {
  try {
    return { status: 200, body: (await p) as unknown as Record<string, unknown> };
  } catch (e) {
    if (e instanceof HttpException) return { status: e.getStatus(), body: e.getResponse() as Record<string, unknown> };
    return { status: 500, body: { message: (e as Error).message } };
  }
}

const pdf = () => ({ buffer: Buffer.from(`%PDF-1.7\n${MARCA}\n%%EOF`), size: 40, originalname: 'aceptacion del proveedor.pdf' });
const pesos = (c: bigint) => `${c / 100n}.${String(c % 100n).padStart(2, '0')}`;
const dia = (mes: string, d: number) => `${mes}-${String(d).padStart(2, '0')}`;
/** Los doce meses del plan, de febrero a enero (D45). */
const mesesDe = (anio: number) =>
  Array.from({ length: 12 }, (_, k) => (k < 11 ? `${anio}-${String(k + 2).padStart(2, '0')}` : `${anio + 1}-01`));

suite(titulo, () => {
  let dueno: Knex;
  let retenK: Knex;
  let knexA: Knex;
  let knexB: Knex;
  let planesA: SupplierPlansService;
  let planesB: SupplierPlansService;
  let acuerdosA: PromoAgreementsService;
  let acuerdosB: PromoAgreementsService;
  let top = '';
  let folio = 0;

  const conectar = (app: string, max = 1) =>
    knexFactory({ client: 'pg', connection: { connectionString: URL, application_name: app }, pool: { min: 0, max } });

  /** Como la app: cada `run` es una transacción propia, con el tenant y el rol `app_runtime` (ley 8). */
  const comoLaApp = (k: Knex) => ({
    run: <T>(fn: (t: Knex.Transaction) => Promise<T>) =>
      k.transaction(async (t) => {
        await t.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
        await t.raw('SET LOCAL ROLE app_runtime');
        return fn(t);
      }),
  });

  /** En qué candado está esperando la conexión con ese nombre (o `null` si no espera). */
  async function esperaDe(app: string): Promise<{ locktype: string; relname: string | null } | null> {
    const { rows } = await dueno.raw(
      `SELECT l.locktype, c.relname FROM pg_locks l
         JOIN pg_stat_activity a ON a.pid = l.pid
         LEFT JOIN pg_class c ON c.oid = l.relation
        WHERE a.application_name = ? AND NOT l.granted
        LIMIT 1`,
      [app],
    );
    return (rows[0] as { locktype: string; relname: string | null } | undefined) ?? null;
  }

  async function hasta(cond: () => Promise<boolean>, ms: number): Promise<boolean> {
    const fin = Date.now() + ms;
    while (Date.now() < fin) {
      if (await cond()) return true;
      await new Promise((r) => setTimeout(r, 25));
    }
    return false;
  }

  /**
   * La carrera: el retén toma `tabla` en modo SHARE; el primero (conexión A) se detiene en su primera escritura ahí;
   * llega el segundo (conexión B); se anota en qué espera; se suelta el retén.
   */
  async function carrera(tabla: string, primero: () => Promise<unknown>, segundo: () => Promise<unknown>) {
    const reten = await retenK.transaction();
    try {
      await reten.raw(`LOCK TABLE commercial.${tabla} IN SHARE MODE`);
      const pa = resultado(primero());
      const primeroDetenido = await hasta(async () => (await esperaDe('sim_a'))?.relname === tabla, 10_000);
      let segundoTermino = false;
      const pb = resultado(segundo()).finally(() => {
        segundoTermino = true;
      });
      await hasta(async () => segundoTermino || (await esperaDe('sim_b')) !== null, 5_000);
      const esperaDelSegundo = segundoTermino ? null : await esperaDe('sim_b');
      await reten.commit();
      const [a, b] = await Promise.all([pa, pb]);
      return { a, b, primeroDetenido, esperaDelSegundo };
    } finally {
      if (!reten.isCompleted()) await reten.rollback();
    }
  }

  async function proveedor(code: string): Promise<string> {
    return String(
      (await dueno('catalog.suppliers').insert({ tenant_id: M, code: `S${CORRIDA}${code}`, name: `${MARCA} ${code}` }).returning('id'))[0].id,
    );
  }

  /** Un plan con sus renglones y la aceptación del proveedor, por el servicio de verdad; comprometido si se pide. */
  async function planListo(
    supplier: string,
    anio: number,
    renglones: Array<{ month: string; channel: string; cents: bigint }>,
    comprometer: boolean,
  ): Promise<{ plan: string; lines: Map<string, string> }> {
    const plan = String((await planesA.crearPlan({ supplier_id: supplier, plan_year: anio }, AUX)).id);
    await planesA.guardarRenglones(
      plan,
      {
        version: 1,
        lines: renglones.map((r) => ({
          month: `${r.month}-01`, activity_id: top, channel: r.channel, support_type: 'dinero', amount_mxn_before_vat: pesos(r.cents),
        })),
      },
      AUX,
    );
    await planesA.subirEvidencia(plan, pdf(), { kind: 'aceptacion' }, AUX);
    if (comprometer) await planesA.comprometer(plan, JEFE);
    const filas = (await dueno('commercial.mkt_supplier_plan_lines')
      .where({ plan_id: plan })
      .select('id', dueno.raw(`to_char(month, 'YYYY-MM') AS mes`), 'channel')) as Array<{ id: string; mes: string; channel: string }>;
    return { plan, lines: new Map(filas.map((f) => [`${f.mes}|${f.channel}`, String(f.id)])) };
  }

  /** Un acuerdo del plan (R1.2: clasificado como «plan del proveedor»), tal como queda en la base. */
  function filaAcuerdo(o: { supplier: string; desde: string; status: string; monto: number | null; line: string | null }) {
    const firmado = o.status !== 'borrador' && o.status !== 'cancelado';
    const [y, m, d] = o.desde.split('-').map(Number);
    const hastaF = new Date(Date.UTC(y, m - 1, d + 20)).toISOString().slice(0, 10);
    const cierra = o.status === 'cerrado' || o.status === 'no_cumplio' || o.status === 'cancelado';
    return {
      tenant_id: M, folio: o.status === 'borrador' ? null : `S${CORRIDA}-${++folio}`, empresa: 'Mega Dulces', proveedor: MARCA,
      supplier_id: o.supplier, apoyo: 'sell_out', fecha_negociacion: '2026-12-20', vigencia_desde: o.desde, vigencia_hasta: hastaF,
      mecanica: '2x1', presupuesto_tipo: 'topado', recurso: 'proveedor_sin_cargo', status: o.status, monto: o.monto,
      authorized_by: firmado ? JEFE.id : null, authorized_by_username: firmado ? JEFE.username : null,
      authorized_at: firmado ? dueno.fn.now() : null,
      cierre_motivo: o.status === 'no_cumplio' ? 'No entregó la nota de crédito' : o.status === 'cancelado' ? 'Se cayó' : null,
      closed_at: cierra ? dueno.fn.now() : null,
      origin: 'plan_proveedor', activity_id: top, moves: 'pull', media_none: true, classified_at: dueno.fn.now(),
      classified_by: AUX.id, created_by: AUX.id, created_by_username: AUX.username, supplier_plan_line_id: o.line,
    };
  }

  async function ponerAcuerdos(filas: Array<Parameters<typeof filaAcuerdo>[0]>): Promise<string[]> {
    return dueno.transaction(async (t) => {
      await t.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
      const ids: string[] = [];
      for (let i = 0; i < filas.length; i += 200) {
        const r = (await t('commercial.promo_agreements').insert(filas.slice(i, i + 200).map(filaAcuerdo)).returning('id')) as Array<{ id: string }>;
        ids.push(...r.map((x) => String(x.id)));
      }
      return ids;
    });
  }

  const acuerdoEnBase = async (agreementId: string) =>
    (await dueno('commercial.promo_agreements').where({ id: agreementId }).first('status', 'folio', 'supplier_plan_line_id')) as {
      status: string;
      folio: string | null;
      supplier_plan_line_id: string | null;
    };
  const renglonEnBase = async (lineId: string) =>
    ((await dueno('commercial.mkt_supplier_plan_lines').where({ id: lineId }).first('status')) as { status: string }).status;

  beforeAll(async () => {
    const host = new globalThis.URL(URL).hostname;
    if (!['localhost', '127.0.0.1', '::1'].includes(host)) throw new Error(`TP_SIM_DB apunta a ${host}: sólo una copia local.`);
    dueno = conectar('sim_dueno', 2);
    const { rows } = await dueno.raw('SELECT system_identifier::text AS id, current_database() AS db FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_SIM_DB es PRODUCCIÓN. Me niego.');
    if (!/sim/i.test(String(rows[0].db))) throw new Error(`La base ${rows[0].db} no es una copia de simulación (su nombre no dice «sim»). Me niego.`);
    if (!(await dueno.raw(`SELECT to_regclass('commercial.mkt_supplier_plans') AS r`)).rows[0].r) {
      throw new Error('La copia no tiene la migración de R1.3 (20261223193928).');
    }
    top = String((await dueno('commercial.mkt_activities').where({ tenant_id: M, code: 'top_52' }).first('id')).id);

    retenK = conectar('sim_reten');
    knexA = conectar('sim_a');
    knexB = conectar('sim_b');
    let n = 0;
    const storage = {
      putBuffer: async (_b: Buffer, _t: string, folder: string, nombre: string) => ({ key: `${folder}/${++n}-${nombre}` }),
      remove: async () => undefined,
      signedUrl: async (key: string) => `https://almacen.invalid/${key}?firmada`,
    };
    const ctx = { requireTenantId: () => M };
    const alcance = { current: async () => ({ dims: { warehouse: { mode: 'all', values: [] } } }), assertCanRead: async () => undefined };
    planesA = new SupplierPlansService(comoLaApp(knexA) as never, ctx as never, storage as never);
    planesB = new SupplierPlansService(comoLaApp(knexB) as never, ctx as never, storage as never);
    acuerdosA = new PromoAgreementsService(comoLaApp(knexA) as never, ctx as never, alcance as never, storage as never);
    acuerdosB = new PromoAgreementsService(comoLaApp(knexB) as never, ctx as never, alcance as never, storage as never);
  }, 60_000);

  afterAll(async () => {
    for (const k of [knexA, knexB, retenK, dueno]) if (k) await k.destroy();
  });

  it('dos personas abren el plan del mismo proveedor y año a la vez: las dos reciben el mismo plan, y queda uno', async () => {
    const p = await proveedor('C1');
    const r = await carrera(
      'mkt_supplier_plans',
      () => planesA.crearPlan({ supplier_id: p, plan_year: ANIO_CARRERAS }, AUX),
      () => planesB.crearPlan({ supplier_id: p, plan_year: ANIO_CARRERAS }, AUX),
    );
    expect(r.primeroDetenido, 'el retén no detuvo al primero: la carrera no se forzó').toBe(true);
    expect(r.a).toMatchObject({ status: 200, body: { created: true } });
    expect(r.b).toMatchObject({ status: 200, body: { id: r.a.body['id'], created: false } });
    const [{ n }] = (await dueno('commercial.mkt_supplier_plans').where({ supplier_id: p, plan_year: ANIO_CARRERAS }).count({ n: '*' })) as Array<{ n: string }>;
    expect(Number(n)).toBe(1);
    // Y por qué: el segundo esperó en el candado del plan, no en otra cosa.
    expect(r.esperaDelSegundo?.locktype, 'el segundo no esperó en el candado del plan').toBe('advisory');
  }, 60_000);

  it('ligar mientras otra persona cancela el renglón: quien llega segundo ve el renglón cancelado y no liga', async () => {
    const p = await proveedor('C2');
    const meses = mesesDe(ANIO_CARRERAS);
    const { plan, lines } = await planListo(p, ANIO_CARRERAS, [
      { month: meses[1], channel: 'punto_venta', cents: 100_000n },
      { month: meses[2], channel: 'punto_venta', cents: 200_000n },
    ], false);
    // Se firmó cuando el plan seguía en borrador: es «del plan, sin renglón» (D44). Después se comprometió el plan.
    const [x] = await ponerAcuerdos([{ supplier: p, desde: dia(meses[1], 5), status: 'autorizado', monto: 1000, line: null }]);
    await planesA.comprometer(plan, JEFE);
    const l1 = lines.get(`${meses[1]}|punto_venta`) as string;

    const r = await carrera(
      'mkt_supplier_plan_lines',
      () => planesA.cancelarRenglon(plan, l1, { reason: 'El proveedor quitó el mes' }, JEFE),
      () => acuerdosB.ligarAlPlan(x, { supplier_plan_line_id: l1 }, AUX),
    );
    expect(r.primeroDetenido, 'el retén no detuvo al primero: la carrera no se forzó').toBe(true);
    expect(r.a).toMatchObject({ status: 200, body: { status: 'cancelado', changed: true } });
    expect(r.b).toMatchObject({ status: 409, body: { codigo: 'renglon_cancelado' } });
    expect(await renglonEnBase(l1)).toBe('cancelado');
    // Ley 4: ningún firmado queda a cuenta de un renglón cancelado.
    expect((await acuerdoEnBase(x)).supplier_plan_line_id).toBeNull();
    // Y por qué: el segundo esperó en el candado del plan, no en otra cosa.
    expect(r.esperaDelSegundo?.locktype, 'ligar no esperó en el candado del plan').toBe('advisory');
  }, 60_000);

  it('cancelar el renglón mientras otra persona le liga un acuerdo firmado: quien llega segundo ve el firmado y no cancela', async () => {
    const p = await proveedor('C3');
    const meses = mesesDe(ANIO_CARRERAS);
    const { plan, lines } = await planListo(p, ANIO_CARRERAS, [
      { month: meses[1], channel: 'punto_venta', cents: 100_000n },
      { month: meses[2], channel: 'punto_venta', cents: 200_000n },
    ], false);
    const [x] = await ponerAcuerdos([{ supplier: p, desde: dia(meses[1], 5), status: 'autorizado', monto: 1000, line: null }]);
    await planesA.comprometer(plan, JEFE);
    const l1 = lines.get(`${meses[1]}|punto_venta`) as string;

    const r = await carrera(
      'promo_agreements',
      () => acuerdosA.ligarAlPlan(x, { supplier_plan_line_id: l1 }, AUX),
      () => planesB.cancelarRenglon(plan, l1, { reason: 'El proveedor quitó el mes' }, JEFE),
    );
    expect(r.primeroDetenido, 'el retén no detuvo al primero: la carrera no se forzó').toBe(true);
    expect(r.a).toMatchObject({ status: 200, body: { supplier_plan_line_id: l1, changed: true } });
    expect(r.b).toMatchObject({ status: 409, body: { codigo: 'con_firmados' } });
    expect(await renglonEnBase(l1)).toBe('activo');
    expect((await acuerdoEnBase(x)).supplier_plan_line_id).toBe(l1);
    // Y por qué: el segundo esperó en el candado del plan, no en otra cosa.
    expect(r.esperaDelSegundo?.locktype, 'cancelar no esperó en el candado del plan').toBe('advisory');
  }, 60_000);

  it('comprometer mientras otra persona autoriza un acuerdo del plan sin renglón: quien llega segundo ve el plan comprometido y no firma', async () => {
    const p = await proveedor('C4');
    const meses = mesesDe(ANIO_CARRERAS);
    const { plan } = await planListo(p, ANIO_CARRERAS, [{ month: meses[1], channel: 'punto_venta', cents: 100_000n }], false);
    const [y] = await ponerAcuerdos([{ supplier: p, desde: dia(meses[1], 5), status: 'borrador', monto: 1000, line: null }]);
    await dueno('commercial.promo_agreement_channels').insert({ tenant_id: M, agreement_id: y, canal: 'preventa' });
    await acuerdosA.subirArchivo(y, pdf(), { kind: 'negociacion' }, AUX);

    const r = await carrera(
      'mkt_supplier_plans',
      () => planesA.comprometer(plan, JEFE),
      () => acuerdosB.autorizar(y, JEFE),
    );
    expect(r.primeroDetenido, 'el retén no detuvo al primero: la carrera no se forzó').toBe(true);
    expect(r.a).toMatchObject({ status: 200, body: { status: 'comprometido', changed: true } });
    expect(r.b).toMatchObject({ status: 409, body: { codigo: 'sin_renglon' } });
    expect(await acuerdoEnBase(y)).toMatchObject({ status: 'borrador', folio: null, supplier_plan_line_id: null });
    // Y por qué: el segundo esperó en el candado del plan, no en otra cosa.
    expect(r.esperaDelSegundo?.locktype, 'autorizar no esperó en el candado del plan').toBe('advisory');
  }, 60_000);

  it(`la escala del año: ${PLANES} planes de ${RENGLONES} renglones; la bandeja y el detalle contestan en menos de ${PRESUPUESTO_MS} ms y cuadran con lo sembrado`, async () => {
    // Un año sin planes, para que la bandeja traiga sólo lo de esta siembra.
    let anio = 2041;
    for (;;) {
      const [{ n }] = (await dueno('commercial.mkt_supplier_plans').where({ plan_year: anio }).count({ n: '*' })) as Array<{ n: string }>;
      if (Number(n) === 0) break;
      anio++;
    }
    const meses = mesesDe(anio);
    const canales = ['punto_venta', 'rd_vecinal', 'mayoreo'];
    const ESTADOS = ['autorizado', 'vigente', 'cerrado', 'no_cumplio', 'borrador', 'cancelado'];
    const FIRMADOS = new Set(['autorizado', 'vigente', 'cerrado']);

    // Lo esperado se suma aquí, de lo que se siembra, sin pasar por el código que se mide.
    type Esperado = { comprometido: bigint; firmado: bigint; cumplido: bigint; firmados: number; sinMonto: number };
    const esperado = new Map<string, Esperado>();
    const acuerdos: Array<Parameters<typeof filaAcuerdo>[0]> = [];
    const planes: string[] = [];
    const t0 = performance.now();
    for (let i = 0; i < PLANES; i++) {
      const sup = await proveedor(`E${i}`);
      const renglones = Array.from({ length: RENGLONES }, (_, j) => ({
        month: meses[j % 12],
        channel: canales[Math.floor(j / 12)],
        cents: BigInt(100_000 + ((i * 7_919 + j * 104_729) % 900_000)),
      }));
      const { plan, lines } = await planListo(sup, anio, renglones, true);
      planes.push(plan);
      const e: Esperado = { comprometido: renglones.reduce((s, r) => s + r.cents, 0n), firmado: 0n, cumplido: 0n, firmados: 0, sinMonto: 0 };
      for (let k = 0; k < 12; k++) {
        const status = ESTADOS[k % 6];
        const monto = k % 5 === 4 ? null : 1_000 + i * 10 + k;
        acuerdos.push({ supplier: sup, desde: dia(meses[k], 5), status, monto, line: lines.get(`${meses[k]}|punto_venta`) as string });
        if (FIRMADOS.has(status)) {
          e.firmados++;
          if (monto === null) e.sinMonto++;
          else e.firmado += BigInt(monto) * 100n;
          if (status === 'cerrado' && monto !== null) e.cumplido += BigInt(monto) * 100n;
        }
      }
      // Dos del plan que todavía no tienen renglón.
      for (const k of [3, 7]) acuerdos.push({ supplier: sup, desde: dia(meses[k], 12), status: 'borrador', monto: 500, line: null });
      esperado.set(plan, e);
    }
    await ponerAcuerdos(acuerdos);
    const siembraMs = performance.now() - t0;

    const tiempos = async (fn: (i: number) => Promise<unknown>) => {
      await fn(0);
      const ms: number[] = [];
      for (let i = 0; i < VECES; i++) {
        const a = performance.now();
        await fn(i);
        ms.push(performance.now() - a);
      }
      ms.sort((x, y) => x - y);
      return { p50: ms[Math.floor(VECES * 0.5)], p95: ms[Math.ceil(VECES * 0.95) - 1], max: ms[VECES - 1] };
    };
    const bandeja = await tiempos(() => planesA.listar(anio, true));
    const detalle = await tiempos((i) => planesA.obtener(planes[(i * 7) % PLANES], true));
    const f = (x: number) => `${x.toFixed(0)} ms`;
    process.stderr.write(
      `[PAM.1.7] escala ${anio}: ${PLANES} planes × ${RENGLONES} renglones y ${acuerdos.length} acuerdos, sembrados en ${(siembraMs / 1000).toFixed(1)} s · ` +
        `bandeja p50 ${f(bandeja.p50)}, p95 ${f(bandeja.p95)}, máx ${f(bandeja.max)} · ` +
        `detalle p50 ${f(detalle.p50)}, p95 ${f(detalle.p95)}, máx ${f(detalle.max)} (${VECES} veces cada una)\n`,
    );
    expect(bandeja.p95, 'la bandeja pasa del presupuesto').toBeLessThan(PRESUPUESTO_MS);
    expect(detalle.p95, 'el detalle pasa del presupuesto').toBeLessThan(PRESUPUESTO_MS);

    // Cuadre (ley 4): cada plan contra lo sembrado, y la tira del año contra la suma de los setenta.
    const b = (await planesA.listar(anio, true)) as BandejaDePlanes;
    expect(b.plans).toHaveLength(PLANES);
    let comprometido = 0n;
    let firmado = 0n;
    let cumplido = 0n;
    for (const p of b.plans) {
      const e = esperado.get(p.id);
      expect(e, `un plan que no sembré: ${p.id}`).toBeDefined();
      if (!e) continue;
      expect(p.progress).toMatchObject({
        committed_cents: String(e.comprometido), signed_cents: String(e.firmado), fulfilled_cents: String(e.cumplido),
        agreements_signed: e.firmados, agreements_signed_without_amount: e.sinMonto, lines_active: RENGLONES,
      });
      comprometido += e.comprometido;
      firmado += e.firmado;
      cumplido += e.cumplido;
    }
    expect(b.totals).toMatchObject({
      committed_cents: String(comprometido), signed_cents: String(firmado), fulfilled_cents: String(cumplido), plans_committed: PLANES,
    });
    expect(b.agreements_without_line).toBe(PLANES * 2);
    expect(b.agreements_without_line_list).toHaveLength(PLANES * 2);

    const d = (await planesA.obtener(planes[0], true)) as DetalleDelPlan;
    expect(d.lines).toHaveLength(RENGLONES);
    expect(d.progress).toMatchObject({ committed_cents: String(esperado.get(planes[0])?.comprometido) });
    expect(d.agreements_without_line_count).toBe(2);
  }, 600_000);
});
