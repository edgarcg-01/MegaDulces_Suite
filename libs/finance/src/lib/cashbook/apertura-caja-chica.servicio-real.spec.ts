import { randomUUID } from 'node:crypto';
import knexFactory, { Knex } from 'knex';
import { HttpException } from '@nestjs/common';
import { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import { CUENTA, type AperturaDeCajaChica } from '@megadulces/contracts';
import { CashbookService } from './cashbook.service';
import { gastoDeSucursal } from './gasto-de-sucursal';

/**
 * `[LE.E2]` — **Abrir la caja chica de una sucursal, contra Postgres, con el payload de la
 * pantalla** (regla 13: un endpoint que ESCRIBE no está probado hasta que una prueba lo ejerció
 * contra una base real).
 *
 * ⭐⭐ Lo que esta prueba demuestra no es que el endpoint responde: es **que la apertura destraba el
 * gasto**. `CAJA_CHICA:0X` es física y `cashbook_cuenta_fisica_no_negativa` le prohíbe el saldo
 * negativo, así que una caja en cero NO puede gastar. El caso final lo ejerce en los dos sentidos:
 * el mismo gasto **falla** antes de abrir y **entra** después. Sin eso, E3 no puede asentar un peso.
 *
 * ⛔ Nunca contra prod: pide `CAJA_TEST_DB_URL`, y usa un tenant al azar por corrida.
 */
const URL = process.env['CAJA_TEST_DB_URL'];
const T = randomUUID();
const ENCARGADA = { id: randomUUID(), username: 'encargada_prueba' };
const TESORERIA = { id: randomUUID(), username: 'tesoreria_prueba' };
/**
 * ⛔ La fecha de la corrida va en el PASADO, nunca en el futuro: el libro rechaza todo asiento con
 * `value_at > clock_timestamp() + 5 min` (`cashbook_fecha_futura`, `post_entry` de `[LE.1]`). Esta
 * prueba nació con un año al azar entre 2100 y 2900 —para que dos corridas no se pisaran— y eso
 * dejó **5 de sus 6 casos en rojo desde que se escribió**: la apertura quedaba `por_autorizar` y
 * la firma de Tesorería, que es la que asienta, moría con la fecha. Lo que aísla una corrida de
 * otra es el TENANT, que ya es al azar; el año sólo tiene que ser viejo y estable.
 */
const HOY = `${1990 + Math.floor(Math.random() * 30)}-03-04`;
const SUC = { sucursal: '04', nombre_sucursal: 'Sucursal Yurecuaro' };

if (!URL) {
  console.warn('[LE.E2] NO MEDIDO: sin CAJA_TEST_DB_URL no se ejerce la apertura contra una base real.');
}

async function rechazo(p: Promise<unknown>): Promise<{ status: number; codigo: string }> {
  try { await p; } catch (e) {
    if (e instanceof HttpException) return { status: e.getStatus(), codigo: (e.getResponse() as { codigo: string }).codigo };
    throw e;
  }
  return { status: 200, codigo: 'sin error' };
}

describe.skipIf(!URL)('[LE.E2] abrir la caja chica de una sucursal', () => {
  let knex: Knex;
  let svc: CashbookService;
  let hay = false;

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL as string, pool: { min: 0, max: 4 } });
    hay = (await knex.raw(`SELECT to_regprocedure('cashbook.create_request(jsonb, timestamptz)') IS NOT NULL AS ok`)).rows[0].ok;
    const ctx = { requireTenantId: () => T } as unknown as TenantContextService;
    svc = new CashbookService(new TenantKnexService(knex, ctx), ctx);
    // ⛔ Sin el libro, cada caso sale por su `if (!hay) return` y la suite queda VERDE sin medir
    // nada. Eso no se calla: un salto silencioso es indistinguible de una prueba que pasó.
    if (!hay) console.warn('[LE.E2] NO MEDIDO: la base de CAJA_TEST_DB_URL no tiene las migraciones del libro; los 6 casos se saltan.');
    if (hay) {
      await darleLaFirmaATesoreria();
      await svc.abrirJornada(HOY, ENCARGADA);
    }
  });

  /**
   * `[LE.4.9]` En la caja firma un PUESTO, no una persona: el trigger `cashbook.firma_por_puesto`
   * exige que quien decide una solicitud tenga la responsabilidad `finanzas.caja_firma`. Sin esto,
   * la firma de Tesorería sale **403** y la prueba estaría midiendo el padrón de puestos en vez de
   * la apertura. ⛔ A ENCARGADA NO se le da: el caso «nadie abre su propia caja solo» tiene que
   * seguir rebotando.
   */
  async function darleLaFirmaATesoreria(): Promise<void> {
    await knex.raw(
      `INSERT INTO identity.users (id, tenant_id, username, nombre, position_code, activo, kind)
       VALUES (?, ?::uuid, ?, 'Tesorería de prueba', 'tesoreria', true, 'interno') ON CONFLICT DO NOTHING`,
      [TESORERIA.id, T, TESORERIA.username]);
    await knex.raw(
      `INSERT INTO identity.position_responsibilities (id, tenant_id, position_code, responsibility_key, es_principal)
       VALUES (gen_random_uuid(), ?::uuid, 'tesoreria', 'finanzas.caja_firma', true) ON CONFLICT DO NOTHING`, [T]);
    // El control del arranque: si la base tiene la regla, Tesorería tiene que poder firmar AHORA.
    // Un arranque que no se comprueba es el que deja 5 de 6 casos en rojo sin que nadie lo note.
    const reglaHay = (await knex.raw(
      `SELECT to_regprocedure('cashbook._firma_de_caja(uuid, uuid)') IS NOT NULL AS ok`)).rows[0].ok;
    if (!reglaHay) return;
    const firma = (await knex.raw('SELECT cashbook._firma_de_caja(?::uuid, ?::uuid) AS f', [T, TESORERIA.id])).rows[0].f;
    if (firma !== 'principal') throw new Error(`[LE.E2] el arranque no dejó a Tesorería como firmante (devolvió ${String(firma)})`);
  }

  afterAll(async () => { await knex?.destroy(); });

  /**
   * ⛔ El saldo se lee DENTRO de una transacción con el tenant puesto. `cashbook.v_saldos` filtra
   * por `current_tenant_id()`, y `set_config(…, true)` es local a la transacción: leído suelto, la
   * vista no devuelve ni una fila y el `?? '0'` la convierte en **cero**. Así, este ayudante no
   * podía devolver un resultado distinto de 0 — y los `toBe(0n)` de esta prueba pasaban vacíos.
   */
  const saldo = async (code: string): Promise<bigint> =>
    knex.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
      const r = await trx.raw('SELECT coalesce(balance_minor, 0)::text AS b FROM cashbook.v_saldos WHERE code = ?', [code]);
      return BigInt(r.rows[0]?.b ?? '0');
    });

  it('contar CERO no produce asiento, y se dice por qué', async () => {
    if (!hay) { console.warn('[LE.E2] NO MEDIDO: la base no tiene las migraciones del libro'); return; }
    const cero: AperturaDeCajaChica = { ...SUC, contado_en_pesos: '0.00', fecha: HOY };
    const r = await svc.abrirCajaChica(cero, ENCARGADA, randomUUID());
    expect(r.estado).toBe('contada_en_cero');
    // ⛔ El motivo no es decorativo: «contada en cero» y «nunca contada» NO son lo mismo.
    if (r.estado === 'contada_en_cero') expect(r.motivo).toMatch(/se contó en cero/);
    expect(await saldo(CUENTA.cajaSucursal(SUC.sucursal, SUC.nombre_sucursal).code)).toBe(0n);
  });

  it('un conteo negativo no es un conteo', async () => {
    if (!hay) return;
    expect(await rechazo(svc.abrirCajaChica({ ...SUC, contado_en_pesos: '-100.00', fecha: HOY }, ENCARGADA, randomUUID())))
      // ⚠️ 400 y no 422 a propósito: esta regla la caza TypeScript (`DineroInvalido`), y
      // `traducirErrorDelLibro` manda a 400 todo lo que atrapa antes de la base, mientras que la
      // MISMA familia de rechazos cazada por un CHECK de Postgres sale 422. La inconsistencia es
      // del traductor, no de esta prueba; acá se fija lo que el endpoint contesta hoy.
      .toEqual({ status: 400, codigo: 'cashbook_monto_invalido' });
  });

  it('un conteo sin quién lo contó tampoco', async () => {
    if (!hay) return;
    expect(await rechazo(svc.abrirCajaChica({ ...SUC, contado_en_pesos: '100.00', fecha: HOY, contado_por: '   ' },
      { id: ENCARGADA.id, username: '   ' }, randomUUID())))
      // 400, por lo mismo que arriba: `ReglaInvalida` la tira TypeScript, no un CHECK de la base.
      .toEqual({ status: 400, codigo: 'cashbook_sin_testigo' });
  });

  it('abrir con lo contado: queda POR AUTORIZAR, nunca asentado — nadie abre su propia caja solo', async () => {
    if (!hay) return;
    const caja = CUENTA.cajaSucursal(SUC.sucursal, SUC.nombre_sucursal);
    const payload: AperturaDeCajaChica = {
      ...SUC, contado_en_pesos: '8450.50', fecha: HOY, piezas: { '500': 16, '200': 2, '50': 1, '0.50': 1 },
    };
    const r = await svc.abrirCajaChica(payload, ENCARGADA, randomUUID());
    expect(r.estado).toBe('por_autorizar');
    if (r.estado !== 'por_autorizar') return;
    expect(r.contado_minor).toBe('845050');
    // Todavía NO movió el libro: lo que existe es una solicitud.
    expect(await saldo(caja.code)).toBe(0n);

    // ⛔ La firma es de OTRA persona: la base rechaza la propia (B9).
    expect(await rechazo(svc.autorizar(r.request_id, ENCARGADA))).toMatchObject({ status: 422 });
    await svc.autorizar(r.request_id, TESORERIA);
    expect(await saldo(caja.code)).toBe(845050n);

    // El desglose se guardó: es la única medición que existe del efectivo de esa sucursal.
    // Con el tenant puesto, por lo mismo que `saldo()`: `cashbook.entries` lo filtra por RLS.
    const meta = await knex.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
      const r = await trx.raw(`SELECT meta FROM cashbook.entries WHERE event_ref = ?`, [`apertura:${caja.code}:${HOY}`]);
      if (!r.rows[0]) throw new Error(`[LE.E2] no quedó asiento con event_ref apertura:${caja.code}:${HOY}`);
      return r.rows[0].meta as { piezas?: unknown; que?: unknown };
    });
    expect(String(meta.piezas)).toContain('500×16');
    expect(String(meta.que)).toMatch(/No es un sobrante/);
  });

  it('⛔ una caja se abre UNA vez: la segunda apertura no entra', async () => {
    if (!hay) return;
    const caja = CUENTA.cajaSucursal(SUC.sucursal, SUC.nombre_sucursal);
    const antes = await saldo(caja.code);
    const r = await svc.abrirCajaChica({ ...SUC, contado_en_pesos: '3000.00', fecha: HOY }, ENCARGADA, randomUUID());
    expect(r.estado).toBe('ya_abierta');
    // El control que importa: el saldo NO se movió. Un libro que cuadra no ve una fila de MÁS.
    expect(await saldo(caja.code)).toBe(antes);
  });

  it('⭐⭐ la apertura es lo que DESTRABA el gasto: el mismo gasto falla antes y entra después', async () => {
    if (!hay) return;
    const otra = { sucursal: '05', nombre_sucursal: 'Sucursal Zamora Centro' };
    const caja = CUENTA.cajaSucursal(otra.sucursal, otra.nombre_sucursal);
    const ctx = { actor: { kind: 'persona' as const, user_id: ENCARGADA.id }, valueAt: HOY, requestId: randomUUID() };
    const salida = {
      sucursal: otra.sucursal, nombreSucursal: otra.nombre_sucursal, docTipo: 'X-D-26', folio: '90001',
      fechaValor: HOY, importeEnPesos: '1250.00', concepto: 'Mantenimiento', conComprobante: true,
    };
    const propuesta = gastoDeSucursal(salida, { jornadaAbierta: HOY, hoy: HOY }, ctx);
    if ('sinRegla' in propuesta) throw new Error('la regla no debía salir sin regla: ' + propuesta.motivo);

    // ⛔ Las tres consultas van en UNA transacción, y no sueltas: `set_config(…, true)` es LOCAL a
    // la transacción, así que fuera de una se evapora antes de la consulta siguiente y la base
    // contesta `CASHBOOK_SIN_TENANT` — un error de arranque que se lee igual que «la regla no
    // existe». Así es como lo hace el servicio real (`TenantKnexService.run`).
    const asentar = async (): Promise<void> => {
      await knex.transaction(async (trx) => {
        await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
        for (const c of propuesta.cuentas) await trx.raw('SELECT cashbook.open_account(?::jsonb)', [JSON.stringify({ ...c, user_id: ENCARGADA.id })]);
        await trx.raw('SELECT cashbook.post_entry(?::jsonb)', [JSON.stringify(propuesta.asiento)]);
      });
    };

    // ANTES: la caja está en cero y es física. El gasto la dejaría en negativo, y la base lo impide.
    await expect(asentar()).rejects.toThrow(/saldo_no_negativo|no_negativa/);
    expect(await saldo(caja.code)).toBe(0n);

    // La apertura pone el fondo: el billete que la tienda siempre tuvo.
    const ap = await svc.abrirCajaChica({ sucursal: otra.sucursal, nombre_sucursal: otra.nombre_sucursal,
      contado_en_pesos: '5000.00', fecha: HOY }, ENCARGADA, randomUUID());
    if (ap.estado !== 'por_autorizar') throw new Error('la apertura debía quedar por autorizar: ' + ap.estado);
    await svc.autorizar(ap.request_id, TESORERIA);

    // DESPUÉS: el MISMO gasto entra, y la caja queda con lo que le sobra del fondo.
    await asentar();
    expect(await saldo(caja.code)).toBe(500000n - 125000n);
  });
});
