import { randomUUID } from 'node:crypto';
import knexFactory, { Knex } from 'knex';
import { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import { CashLedgerService } from './cash-ledger.service';
import { BANDEJA_DE_PRUEBA as BANDEJA, comoDuenoDeLaBase, montarBandejaDePrueba } from './bandeja-de-prueba';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

/**
 * ⛔⛔ `[LE.E11.0]` **Contar distinto del documento LEVANTA el hallazgo — la llamada, no la regla.**
 *
 * La regla (`evaluarDescuadre`) ya estaba probada en `caja-lote.engine.spec.ts` y **pasaba en
 * verde** mientras el emisor era código muerto: `empujarDescuadre` existía y no lo llamaba nadie.
 * *Cifra (prod, sólo lectura, 2026-12-09): de 1,476 pares documento–movimiento, 3 diferían por más
 * de $5 y sumaban $459,458.00 con impuestos; `finance.findings` tenía 173,295 filas y **cero** de la
 * familia `caja_*_difiere`.* Y ya estaba escrito: `FASE_LE_LIBRO_DE_EFECTIVO.md:794` decía literal
 * *«`empujarDescuadre` existe y nadie la llama»*.
 *
 * ⭐ **Por eso esta prueba ejerce `create()`, no la función pura.** Probar la regla otra vez no
 * habría encontrado nada: lo que faltaba era la invocación.
 *
 *     CAJA_TEST_DB_URL=postgresql://app_runtime:app_runtime@127.0.0.1:5432/postgres_platform \
 *       npx vitest run --config libs/finance/vitest.config.ts libs/finance/src/lib/caja/cash-ledger.descuadre-real.spec.ts
 *
 * ── Lo que esta prueba NO ejerce, declarado ───────────────────────────────────────────────────
 * ⛔ **La bandeja de prod.** `finance.v_caja_movimientos_pendientes` se deriva del ODS y la base de
 * pruebas de caja no lo tiene, así que acá se monta una TABLA con el mismo nombre y las columnas
 * que `resolveMovimiento` lee. Eso ejerce el CABLEADO documento → conteo → hallazgo; **no** afirma
 * nada sobre cómo la vista real arma sus filas.
 * ⛔ **Que el sink esté ligado en prod.** Acá se inyecta un doble. Si en prod el puerto no está
 * montado, esto sigue siendo un no-op allá: eso se mide aparte y es parte de `[LE.E11.0]`.
 */
const URL = process.env.CAJA_TEST_DB_URL;
const T = '00000000-0000-0000-0000-00000000d01c';
/** Propia de esta suite: abajo recibe una llave de emergencia, y `…c1` la comparten otras del mismo job. */
const CAJERA = randomUUID();
const OTORGA = randomUUID();   // la llave no se la da uno mismo (`llave_ajena_chk`)
const CONCEPTO = 'Concepto de la prueba del descuadre';

type Empujado = { tenant: string; items: any[] };

const BASE_REAL = baseRealDisponible('no hay base contra la cual ejercer create()', '[LE.E11.0]', { variable: 'CAJA_TEST_DB_URL' });
describe.skipIf(!BASE_REAL.medir)('[LE.E11.0] create() levanta el hallazgo del descuadre', () => {
  let knex: Knex;
  let tk: TenantKnexService;
  let svc: CashLedgerService;
  let empujados: Empujado[];
  let retirarBandeja: (() => Promise<void>) | undefined;

  const sembrar = async (ref: string, monto: number, tipo: 'ingreso' | 'gasto') => tk.run(async (trx) => {
    await trx(BANDEJA).insert({
      tenant_id: T, origen_ref: ref, folio: ref.split('|')[2], doc_tipo: ref.split('|')[1],
      sucursal: '00', clave_banco: '0011', caja_nombre: 'Caja de la prueba', fecha_valor: '1985-06-01',
      tipo, origen_tipo: 'cobro', entidad_code: null, beneficiario: 'Quien entrega',
      concepto: 'Prueba del descuadre', monto, ruta: null,
    });
  });

  const capturar = (ref: string, contado: number, piezas: { denominacion: number; piezas: number }[]) => svc.create({
    tipo: 'ingreso', fecha: '1985-06-01', sucursal: '00', monto: contado, monto_contado: contado,
    origen_tipo: 'cobro', origen_ref: ref, kepler_cuenta: '101-001', kepler_concepto: '001',
    glosa: 'Captura anclada de la prueba', denominaciones: piezas, morralla: 0,
  } as any, { id: CAJERA, username: 'cajera_e110' });

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL as string, pool: { min: 0, max: 2 } });
    const ctx = { requireTenantId: () => T } as unknown as TenantContextService;
    tk = new TenantKnexService(knex, ctx);

    // La bandeja mínima, como TABLA: el servicio la consulta por nombre y `to_regclass` la encuentra
    // igual, y así la prueba no depende del ODS. La monta el dueño de la base: `app_runtime` no puede
    // crear en `finance`, y por eso esta suite nunca había llegado a correr en el CI.
    retirarBandeja = await montarBandejaDePrueba(URL as string);
    // Y el par con que captura, en el catálogo de Kepler: `create()` rechaza la cuenta que no está ahí.
    await comoDuenoDeLaBase(URL as string, [
      `INSERT INTO kepler_ods.kdco (sucursal, c3, c1, c2) VALUES ('00', '101-001', '001', '${CONCEPTO}')`]);
    // `[CGS.14]` Sin el corte de ayer hoy no se captura, y las suites que corren antes dejan jornadas sin
    // cerrar en esta misma base. El candado queda PRENDIDO: se pasa como en la caja, con una llave de
    // emergencia. Sin ella el verde dependía del orden de los archivos (solo, verde; en el CI, 423).
    await tk.run(async (trx) => {
      await trx('finance.cash_ledger_llaves').insert({
        tenant_id: T, sucursal: '00', para_usuario: CAJERA, otorgada_por: OTORGA, created_by: OTORGA,
        motivo: 'Prueba del descuadre', vence_at: trx.raw(`now() + interval '1 hour'`),
      });
    });

    empujados = [];
    const sink = { pushFindings: async (tenant: string, items: any[]) => { empujados.push({ tenant, items }); } };
    svc = new CashLedgerService(tk, ctx, sink as any);
  });

  afterAll(async () => {
    await knex?.destroy();
    if (!retirarBandeja) return;   // sólo se retira lo que montó esta suite
    await comoDuenoDeLaBase(URL as string, [`DELETE FROM kepler_ods.kdco WHERE c2 = '${CONCEPTO}'`]);
    await retirarBandeja();
  });

  // Se repone el sink ENTERO, no sólo su método: la última prueba lo deja en `undefined` a
  // propósito y reasignar una propiedad suya tiraría un TypeError en la prueba siguiente.
  beforeEach(() => {
    empujados = [];
    (svc as any).findingsSink = { pushFindings: async (tenant: string, items: any[]) => { empujados.push({ tenant, items }); } };
  });

  it('contar $900 contra un cobro de $1,000 guarda los $900 y levanta caja_entrega_difiere por $100', async () => {
    const ref = `00|X-A-10|E110A${Date.now()}|0011`;
    await sembrar(ref, 1000, 'ingreso');

    const mov = await capturar(ref, 900, [{ denominacion: 500, piezas: 1 }, { denominacion: 200, piezas: 2 }]);

    // 1 · el dinero entra por lo CONTADO: nunca se rechaza efectivo.
    expect(Number((mov as any).monto)).toBe(900);

    // 2 · y la diferencia se levanta.
    expect(empujados).toHaveLength(1);
    const [item] = empujados[0].items;
    expect(item.rule_key).toBe('caja_entrega_difiere');
    expect(item.importe).toBe(100);
    expect(item.clase).toBe('error_captura');
    expect(item.evidencia.monto_documento).toBe(1000);
    expect(item.evidencia.diferencia).toBe(-100);
  });

  // ── Las dos pruebas negativas: sin ellas esto sería una intención ───────────────────────────
  it('NEGATIVA · contar lo mismo que el documento NO levanta nada', async () => {
    const ref = `00|X-A-10|E110B${Date.now()}|0011`;
    await sembrar(ref, 700, 'ingreso');
    await capturar(ref, 700, [{ denominacion: 500, piezas: 1 }, { denominacion: 200, piezas: 1 }]);
    expect(empujados).toHaveLength(0);
  });

  it('NEGATIVA · sin conteo declarado NO levanta nada, aunque el formulario mande otra cifra', async () => {
    const ref = `00|X-A-10|E110C${Date.now()}|0011`;
    await sembrar(ref, 500, 'ingreso');
    await svc.create({
      tipo: 'ingreso', fecha: '1985-06-01', sucursal: '00', monto: 480,
      origen_tipo: 'cobro', origen_ref: ref, kepler_cuenta: '101-001', kepler_concepto: '001',
      glosa: 'Sin conteo: manda el documento', denominaciones: [], morralla: 0,
    } as any, { id: CAJERA, username: 'cajera_e110' });
    expect(empujados).toHaveLength(0);
  });

  it('NEGATIVA · si el sink no está ligado, el dinero entra igual', async () => {
    const ref = `00|X-A-10|E110D${Date.now()}|0011`;
    await sembrar(ref, 300, 'ingreso');
    (svc as any).findingsSink = undefined;
    const mov = await capturar(ref, 250, [{ denominacion: 200, piezas: 1 }, { denominacion: 50, piezas: 1 }]);
    expect(Number((mov as any).monto)).toBe(250);
  });
});
