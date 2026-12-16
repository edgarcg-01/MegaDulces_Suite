/**
 * `[PQ.112.6]` E4d — la pasada de la orden de entrada contra Postgres REAL, con el rol de la app y la RLS forzada:
 * reclamo, interruptor, tope del día, esperar el vale sin gastar intentos, dos pasadas a la vez y la firma del oyente
 * (que junta la bandeja con `kepler_ods.kdm1` como la app). El Kepler vivo NO se toca: el adaptador es un doble que
 * contesta lo que cada caso necesita y cuenta cuántas veces lo llamaron.
 *
 * Base desechable copiada de la del CI (`TP_IT_DB`); sin la variable se SALTA y lo dice.
 */
import type { Knex } from 'knex';
import { todayMx } from '@megadulces/platform-core';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { crearBaseDesechable, type BaseDesechable } from '../commercial-inventory/trece-mas-trece/base-desechable.arnes-it';
import { MAX_INTENTOS, type IntentoDeOrden } from './orden-entrada-kepler.pasada';
import { OrdenEntradaKeplerService } from './orden-entrada-kepler.service';
import { OrdenEntradaKeplerAvisoService } from './orden-entrada-kepler.aviso.service';

const URL = process.env.TP_IT_DB ?? '';
const suite = baseRealDisponible('la pasada de la orden de entrada no se ejerce', '[PQ.112.6]').medir ? describe : describe.skip;
const T = '00000000-0000-0000-0000-00000000d01c';
/** El tope cuenta lo escrito hoy en México: la prueba usa el día real en que corre. */
const HOY = todayMx();

suite('[PQ.112.6] E4d — la pasada de la orden de entrada (rol de la app, base desechable)', { timeout: 60_000 }, () => {
  let base: BaseDesechable;
  let respuestas: Map<string, () => Promise<IntentoDeOrden>>;
  let llamadas: string[];
  /** El freno con que la pasada llamó al escritor, por OC. */
  let frenos: Map<string, boolean>;
  let pasada: OrdenEntradaKeplerService;

  const comoApp = <R>(fn: (trx: Knex.Transaction) => Promise<R>) =>
    base.knex.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
      await trx.raw('SET LOCAL ROLE app_runtime');
      return fn(trx);
    });
  const tk = () => ({
    run: <R>(a: string | ((t: Knex.Transaction) => Promise<R>), b?: (t: Knex.Transaction) => Promise<R>) => {
      if (typeof a === 'string' && a !== T) throw new Error(`tenant inesperado ${a}`);
      return comoApp(typeof a === 'string' ? b! : a);
    },
    get global() { return base.knex; },
  });
  const kepler = {
    escribir: async (sucursal: string, oc: string, _recibido: unknown, opciones?: { frenoPorMes: boolean }): Promise<IntentoDeOrden> => {
      llamadas.push(`${sucursal}/${oc}`);
      frenos.set(oc, opciones?.frenoPorMes ?? true);
      const r = respuestas.get(oc);
      if (!r) throw new Error(`el doble no sabe qué contestar para la OC ${oc}`);
      return r();
    },
  };
  const escrita = (vale: string, orden: string): (() => Promise<IntentoDeOrden>) => async () =>
    ({ tipo: 'vale', vale: { serie: 1, folio: vale, estado: 'N' }, res: { ok: true, folio: orden, yaExistia: false, capturo: 'SUITE', existencia: [] } });

  const encolar = (sucursal: string, oc: string, minutos: number, extra: Record<string, unknown> = {}) =>
    base.knex('commercial.purchase_entry_kepler_writes').insert({
      tenant_id: T, sucursal, oc_folio: oc, received: JSON.stringify([{ sku: 'A1', cantidad: 30 }]), status: 'pendiente', attempts: 0,
      closed_by: 'prueba', closed_at: base.knex.raw(`now() - (? || ' minutes')::interval`, [minutos]), ...extra,
    });
  const fila = async (oc: string) =>
    (await base.knex('commercial.purchase_entry_kepler_writes').where({ oc_folio: oc }).first('status', 'attempts', 'note', 'entry_folio', 'voucher_folio', 'entry_captured_by')) as
      { status: string; attempts: number; note: string | null; entry_folio: string | null; voucher_folio: string | null; entry_captured_by: string | null };
  const interruptor = (sucursal: string, encendida: boolean, tope_dia: number | null, reinicia_acumulados = true) =>
    base.knex('commercial.kepler_push_switch').insert({ tenant_id: T, sucursal, tipo: 'orden_entrada', encendida, tope_dia, reinicia_acumulados })
      .onConflict(['tenant_id', 'sucursal', 'tipo']).merge(['encendida', 'tope_dia', 'reinicia_acumulados']);

  beforeAll(async () => {
    base = await crearBaseDesechable(URL, 'oe4d');
    const ocupado = await base.knex('commercial.purchase_entry_kepler_writes').whereIn('sucursal', ['83', '84', '85', '86']).first();
    if (ocupado) throw new Error('La base ya tiene recepciones cerradas de 83-86: esta prueba necesita esos códigos libres.');
    pasada = new OrdenEntradaKeplerService(tk() as never, kepler as never);
  });

  beforeEach(() => {
    llamadas = [];
    frenos = new Map();
    // La OC de la 85 que espera su vale sigue en cada pasada desde que se encola: siempre contesta «esperar».
    respuestas = new Map([['8500001', async (): Promise<IntentoDeOrden> => ({ tipo: 'sin_vale', caso: 'esperar', motivo: 'Recepción todavía no captura el vale de esta OC en Kepler: se escribe cuando esté' })]]);
  });

  afterAll(async () => {
    await base?.destruir();
  }, 60_000);

  it('con el interruptor apagado no reclama nada ni llama a Kepler', async () => {
    await interruptor('86', false, 1);
    await encolar('86', '8600001', 30);
    const r = await pasada.pasada(T, HOY);
    expect(llamadas).toEqual([]);
    expect(r.detenidas).toEqual(['86: la escritura de la orden de entrada está apagada']);
    expect(await fila('8600001')).toMatchObject({ status: 'pendiente', attempts: 0 });
  });

  it('encendida con tope 1: escribe la más vieja, la segunda espera a mañana; la fila cumple los CHECK de escrita', async () => {
    await interruptor('86', true, 1);
    await encolar('86', '8600002', 10);
    respuestas.set('8600001', escrita('0001300', '0001100'));
    respuestas.set('8600002', escrita('0001301', '0001101'));
    const r = await pasada.pasada(T, HOY);
    expect(llamadas).toEqual(['86/8600001']);
    expect(r.escritas).toBe(1);
    expect(r.detenidas).toEqual(['86: llegó a su tope de hoy (1); sigue mañana']);
    expect(await fila('8600001')).toMatchObject({ status: 'escrito', attempts: 1, entry_folio: '0001100', voucher_folio: '0001300', entry_captured_by: 'SUITE' });
    expect(await fila('8600002')).toMatchObject({ status: 'pendiente', attempts: 0 });
  });

  it('el tope cuenta lo escrito HOY en México: otro día, la segunda sí sale', async () => {
    const r = await pasada.pasada(T, '2099-01-01');
    expect(llamadas).toEqual(['86/8600002']);
    expect(r.escritas).toBe(1);
  });

  it('sin vale capturado sigue pendiente sin gastar el intento; con dos vales, a mano', async () => {
    await interruptor('85', true, null);
    await encolar('85', '8500001', 20);
    await encolar('85', '8500002', 10);
    respuestas.set('8500002', async () => ({ tipo: 'sin_vale', caso: 'a_mano', motivo: 'La OC tiene 2 vales abiertos (0001, 0002): la Suite no elige, se captura a mano' }));
    for (let i = 0; i < 3; i++) await pasada.pasada(T, HOY);
    expect(await fila('8500001')).toMatchObject({ status: 'pendiente', attempts: 0 });
    expect(await fila('8500002')).toMatchObject({ status: 'a_mano', attempts: 1 });
    expect(llamadas.filter((x) => x === '85/8500002')).toHaveLength(1);
  });

  it('Kepler no contesta: detiene la sucursal, gasta el intento y al quinto la da por rechazada', async () => {
    await interruptor('84', true, null);
    await encolar('84', '8400001', 20);
    await encolar('84', '8400002', 10);
    respuestas.set('8400001', async () => ({ tipo: 'no_conecta', motivo: 'Kepler (sucursal 84) no responde: ECONNREFUSED', reintentable: true }));
    respuestas.set('8400002', escrita('0001400', '0001200'));
    const r = await pasada.pasada(T, HOY);
    expect(llamadas.filter((x) => x.startsWith('84/'))).toEqual(['84/8400001']);
    expect(r.detenidas).toContain('84: Kepler no contesta; sigue en la siguiente');
    expect(await fila('8400001')).toMatchObject({ status: 'pendiente', attempts: 1 });
    for (let i = 1; i < MAX_INTENTOS; i++) await pasada.pasada(T, HOY);
    expect(await fila('8400001')).toMatchObject({ status: 'rechazado', attempts: MAX_INTENTOS });
    expect(await fila('8400002')).toMatchObject({ status: 'pendiente', attempts: 0 });
    // Con la primera fuera de la pasada (rechazada: la ve una persona), la segunda sale en la siguiente vuelta.
    await pasada.pasada(T, HOY);
    expect(await fila('8400002')).toMatchObject({ status: 'escrito', entry_folio: '0001200' });
  });

  it('si el escritor lanza, queda en duda y se retoma; dos pasadas a la vez llaman a Kepler UNA vez por fila', async () => {
    await encolar('84', '8400003', 5);
    respuestas.set('8400003', async () => ({ tipo: 'vale', vale: { serie: 1, folio: '0001401', estado: 'N' }, res: { lanzo: 'Connection terminated' } }));
    await pasada.pasada(T, HOY);
    expect(await fila('8400003')).toMatchObject({ status: 'en_duda', attempts: 1, voucher_folio: '0001401' });

    llamadas = [];
    let soltar!: () => void;
    const espera = new Promise<void>((ok) => { soltar = ok; });
    respuestas.set('8400003', async () => { await espera; return escrita('0001401', '0001201')(); });
    const a = pasada.pasada(T, HOY);
    const b = pasada.pasada(T, HOY);
    await new Promise((ok) => setTimeout(ok, 300));
    soltar();
    await Promise.all([a, b]);
    expect(llamadas.filter((x) => x.startsWith('84/'))).toEqual(['84/8400003']);
    expect(await fila('8400003')).toMatchObject({ status: 'escrito', attempts: 2, entry_folio: '0001201' });
  });

  it('sucursal medida sin reinicio: sin freno por mes si el acumulado cuadra con su kardex; si no cuadra, a mano sin llamar a Kepler', async () => {
    await interruptor('83', true, null, false);
    // Lo que el ODS trae de Kepler: el acumulado de entradas del producto y su kardex, que hoy suman lo mismo (anexo R §3g).
    await base.knex('kepler_ods.kdik').insert({ sucursal: '83', c1: '83', c2: 'A1', c5: 30 });
    await base.knex('kepler_ods.kdij').insert({
      sucursal: '83', c1: '83', c2: 1, c3: 'A1', c4: 'X', c5: 'A', c6: 40, c7: 1, c8: '0000001', c9: 1, c10: '2026-12-01', c11: 30, c30: 'E',
    });
    await encolar('83', '8300001', 20);
    respuestas.set('8300001', escrita('0001600', '0001300'));
    await pasada.pasada(T, HOY);
    expect(frenos.get('8300001')).toBe(false);
    expect(await fila('8300001')).toMatchObject({ status: 'escrito', entry_folio: '0001300' });

    // Kepler reinició el acumulado (quedó por debajo de su kardex): la OC va a mano y el escritor ni se llama.
    await base.knex('kepler_ods.kdik').where({ sucursal: '83', c2: 'A1' }).update({ c5: 10 });
    await encolar('83', '8300002', 10);
    respuestas.set('8300002', escrita('0001601', '0001301'));
    await pasada.pasada(T, HOY);
    expect(llamadas).not.toContain('83/8300002');
    const f = await fila('8300002');
    expect(f.status).toBe('a_mano');
    expect(f.note).toContain('A1: sus entradas acumuladas no son la suma de su kardex');
  });

  it('con el dato por defecto (la sucursal puede reiniciar), el escritor frena por mes', async () => {
    await interruptor('86', true, null);
    await encolar('86', '8600003', 5);
    respuestas.set('8600003', escrita('0001302', '0001102'));
    await pasada.pasada(T, '2099-01-02');
    expect(frenos.get('8600003')).toBe(true);
  });

  it('la firma del oyente cambia cuando el ODS trae el vale de una OC pendiente, y no cambia sin nada nuevo', async () => {
    const aviso = new OrdenEntradaKeplerAvisoService(tk() as never, pasada, {} as never);
    const f1 = await aviso.firma();
    expect(f1).toMatch(/:pendiente:0:0:/);
    expect(await aviso.firma()).toBe(f1);
    await base.knex('kepler_ods.kdm1').insert({ sucursal: '85', c1: '85', c2: 'X', c3: 'A', c4: 37, c5: 1, c6: '0001500', c43: 'N', c37: 35, c38: 1, c39: '8500001' });
    expect(await aviso.firma()).not.toBe(f1);
  });
});
