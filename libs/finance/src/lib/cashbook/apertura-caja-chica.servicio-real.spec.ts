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
const HOY = `${2100 + Math.floor(Math.random() * 800)}-03-04`;
const SUC = { sucursal: '04', nombre_sucursal: 'Sucursal Yurecuaro' };

if (!URL) {
  // eslint-disable-next-line no-console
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
    if (hay) await svc.abrirJornada(HOY, ENCARGADA);
  });
  afterAll(async () => { await knex?.destroy(); });

  const saldo = async (code: string): Promise<bigint> => {
    const r = await knex.raw('SELECT coalesce(balance_minor, 0)::text AS b FROM cashbook.v_saldos WHERE code = ?', [code]);
    return BigInt(r.rows[0]?.b ?? '0');
  };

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
      .toEqual({ status: 422, codigo: 'cashbook_monto_invalido' });
  });

  it('un conteo sin quién lo contó tampoco', async () => {
    if (!hay) return;
    expect(await rechazo(svc.abrirCajaChica({ ...SUC, contado_en_pesos: '100.00', fecha: HOY, contado_por: '   ' },
      { id: ENCARGADA.id, username: '   ' }, randomUUID())))
      .toEqual({ status: 422, codigo: 'cashbook_sin_testigo' });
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
    const meta = (await knex.raw(`SELECT meta FROM cashbook.entries WHERE event_ref = ?`, [`apertura:${caja.code}:${HOY}`])).rows[0].meta;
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

    const asentar = async () => {
      await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
      for (const c of propuesta.cuentas) await knex.raw('SELECT cashbook.open_account(?::jsonb)', [JSON.stringify({ ...c, user_id: ENCARGADA.id })]);
      await knex.raw('SELECT cashbook.post_entry(?::jsonb)', [JSON.stringify(propuesta.asiento)]);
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
