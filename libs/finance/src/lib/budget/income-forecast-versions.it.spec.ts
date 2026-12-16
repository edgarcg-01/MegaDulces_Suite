/**
 * `[PU.22]` **Subir, revisar, poner vigente y regresar, contra Postgres real y como `app_runtime`.**
 *
 * Corre el servicio de verdad con un tenant inventado, así que no ve ni toca el estimado de nadie: necesita CONFIRMAR sus
 * transacciones para probar dos personas a la vez, y al terminar borra lo suyo. Montos inventados (el repo es público).
 *
 * Lo que sólo se ve aquí: el CHECK que impide dos verdades (`es_vigente` y `status`), el candado con dos conexiones, la
 * RLS con el rol de la app, y que los tres consumidores —pantalla, tope del Calendario y depósitos de terminal— lean lo
 * mismo que antes en los días que el archivo no trae.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que NO sea prod (se compara el `system_identifier`).
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import * as ExcelJS from 'exceljs';
import knexFactory, { type Knex } from 'knex';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { BudgetCapacityService } from '../payment-calendar/budget-capacity.service';
import { calendarioBancarioDe } from '../bank/depositos-terminal/depositos-terminal.query';
import { IncomeForecastVersionsService } from './income-forecast-versions.service';
import { versionVigente } from './income-forecast.sql';
import { masDias } from './income-upload';

const { medir, URL } = baseRealDisponible('subir el estimado de ingresos no se ejerce contra base real', '[PU.22]');
const suite = medir ? describe : describe.skip;
const PROD_SYSTEM_ID = '7688376744939610156';
const T = 'a22a22a2-0000-4000-8000-00000000a022';
const OTRO = 'a22a22a2-0000-4000-8000-00000000b022';
const MIG = '../../../../../database/migrations-newdb/20261215215632_pu22_income_forecast_upload.js';
const V = 'budget.income_forecasts', D = 'budget.income_forecast_days';

/** Un Excel con 1000 en bancos y 100 en caja cada día; la parte baja, 900 y 60. */
async function excel(desde: string, hasta: string, inhabiles: string[] = [], bancos = 1000): Promise<string> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Para subir');
  ws.addRow(['Fecha', 'Bancos', 'Caja general', 'Tope bancos', 'Tope caja general', 'Inhábil']);
  for (let f = desde; f <= hasta; f = masDias(f, 1)) ws.addRow([new Date(`${f}T00:00:00Z`), bancos, 100, bancos * 0.9, 60, inhabiles.includes(f) ? 'Sí' : null]);
  return Buffer.from(await wb.xlsx.writeBuffer()).toString('base64');
}
const falla = async (p: Promise<unknown>) => p.then(() => { throw new Error('tenía que fallar'); }, (e) => ({ status: e.getStatus?.(), message: e.getResponse?.().message ?? e.message, problemas: e.getResponse?.().problemas }));

suite('[PU.22] las versiones del estimado de ingresos (Postgres real)', () => {
  let knex: Knex;
  let eneAbr: string;

  const tk = (tenant: string) => ({
    run: <R>(fn: (t: Knex.Transaction) => Promise<R>) => knex.transaction(async (t) => {
      await t.raw(`SELECT set_config('app.tenant_id', ?, true)`, [tenant]);
      await t.raw('SET LOCAL ROLE app_runtime');
      return fn(t);
    }),
  });
  const ctx = (tenant: string) => ({ requireTenantId: () => tenant });
  const svc = (tenant = T) => {
    const s = new IncomeForecastVersionsService(tk(tenant) as never, ctx(tenant) as never);
    Object.assign(s as unknown as Record<string, unknown>, { hoy: () => '2026-12-15' });
    return s;
  };
  const tope = () => new BudgetCapacityService(tk(T) as never, ctx(T) as never);
  const calendario = () => tk(T).run(async (t) => calendarioBancarioDe(await versionVigente(t, T)));
  const limpiar = async () => {
    for (const t of [D, 'budget.daily_capacity', 'budget.daily_capacity_history']) await knex(t).whereIn('tenant_id', [T, OTRO]).del();
    await knex(V).whereIn('tenant_id', [T, OTRO]).del();
  };

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 4 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    if (!(await knex.schema.withSchema('budget').hasColumn('income_forecasts', 'status'))) {
      const mig = createRequire(__filename)(resolvePath(__dirname, MIG)) as { up: (k: Knex) => Promise<void> };
      await knex.transaction((t) => mig.up(t));
    }
    await limpiar();
    // La vigente de antes, como la sembró [PU.13]: sin archivo y sin parte baja, del 1 de noviembre al 31 de diciembre.
    const [v] = await knex(V).insert({
      tenant_id: T, nombre: 'La de antes', desde: '2026-11-01', hasta: '2026-12-31', metodo: 'x', status: 'active', es_vigente: true,
      parametros: JSON.stringify({ inhabiles: ['2026-11-02', '2026-11-16', '2026-12-12', '2026-12-25'] }), created_by: 'migracion',
    }).returning('id');
    const dias: Record<string, unknown>[] = [];
    for (let f = '2026-11-01'; f <= '2026-12-31'; f = masDias(f, 1)) {
      dias.push({ tenant_id: T, forecast_id: v.id, fecha: f, canal: 'bancos', monto: 500 }, { tenant_id: T, forecast_id: v.id, fecha: f, canal: 'caja_general', monto: 50 });
    }
    await knex(D).insert(dias);
    eneAbr = await excel('2027-01-01', '2027-04-30', ['2027-01-01', '2027-02-01', '2027-03-15', '2027-03-25', '2027-03-26']);
  }, 120_000);

  afterAll(async () => { if (knex) { await limpiar(); await knex.destroy(); } });

  it('un archivo con errores no guarda nada y dice cada uno', async () => {
    const e = await falla(svc().subir({ file_base64: await excel('2027-01-01', '2027-01-31'), file_name: 'a.xlsx' }, 'fin'));
    expect(e).toMatchObject({ status: 400, problemas: [{ fila: 2, motivo: expect.stringContaining('el banco no abre (Año Nuevo)') }] });
    const hueco = await falla(svc().subir({ file_base64: await excel('2027-01-04', '2027-01-31'), file_name: 'a.xlsx' }, 'fin'));
    expect(hueco.problemas[0].motivo).toContain('falta del 1-ene-2027 al 3-ene-2027');
    expect((await svc().listar('fin')).borrador).toBeNull();
  });

  it('⭐ el mismo archivo dos veces A LA VEZ deja un solo borrador', async () => {
    const r = await Promise.all([1, 2].map(() => svc().subir({ file_base64: eneAbr, file_name: 'ene-abr.xlsx', note: 'Prueba' }, 'fin')));
    expect(r[0].borrador.id).toBe(r[1].borrador.id);
    expect(r.map((x) => x.ya_existia).sort()).toEqual([false, true]);
    expect(Number((await knex(V).where({ tenant_id: T, status: 'draft' }).count({ n: '*' }))[0].n)).toBe(1);
  });

  it('el borrador trae sólo lo del archivo y dice qué conserva', async () => {
    const b = (await svc().listar('fin')).borrador;
    expect(b).toMatchObject({
      nombre: 'Estimado ene–abr 2027 (versión 2)', desde: '2026-11-01', hasta: '2027-04-30', total: 120 * 1100, total_tope: 120 * 960,
      archivo: { nombre: 'ene-abr.xlsx', desde: '2027-01-01', hasta: '2027-04-30' },
      conserva: { version: 'La de antes', dias: 61, tramos: [{ desde: '2026-11-01', hasta: '2026-12-31' }] }, bloqueado_porque: null, lo_subiste_tu: true,
    });
    expect(b?.dias).toHaveLength(120);
    expect(b?.dias.filter((x) => x.inhabil)).toHaveLength(5);
  });

  it('⛔ un borrador no mueve nada: el tope y las terminales siguen con la de antes', async () => {
    expect((await tope().proposeFromIncome('2027-01-04', '2027-01-08')).available).toBe(false);
    expect((await calendario())?.hasta).toBe('2026-12-31');
  });

  it('otro archivo con un borrador abierto: se dice de quién es', async () => {
    const e = await falla(svc().subir({ file_base64: await excel('2027-01-01', '2027-01-31', ['2027-01-01']), file_name: 'b.xlsx' }, 'otra'));
    expect(e).toMatchObject({ status: 409, message: expect.stringContaining('«ene-abr.xlsx», de fin') });
  });

  it('⛔ quien lo subió no lo pone vigente', async () => {
    const id = (await svc().listar('fin')).borrador?.id as string;
    expect(await falla(svc().activar(id, undefined, 'fin'))).toMatchObject({ status: 403 });
    expect((await calendario())?.hasta).toBe('2026-12-31');
  });

  it('⭐ dos personas lo ponen vigente a la vez: una lo hace, la otra encuentra que ya estaba', async () => {
    const antes = { tope: await tope().proposeFromIncome('2026-12-21', '2026-12-31'), cal: await calendario() };
    const id = (await svc().listar('dir')).borrador?.id as string;
    const r = await Promise.all(['dir', 'dir2'].map((q) => svc().activar(id, undefined, q)));
    expect(r.map((x) => x.ya_estaba).sort()).toEqual([false, true]);
    expect(r.find((x) => !x.ya_estaba)?.reemplazo_a).toBe('La de antes');
    expect(Number((await knex(V).where({ tenant_id: T, es_vigente: true }).count({ n: '*' }))[0].n)).toBe(1);

    // ⭐ Lo que el archivo no traía da LO MISMO: el tope de diciembre y el calendario de las terminales.
    expect((await tope().proposeFromIncome('2026-12-21', '2026-12-31')).items).toEqual(antes.tope.items);
    const cal = await calendario();
    expect(cal?.desde).toBe(antes.cal?.desde);
    for (const f of antes.cal?.inhabiles ?? []) expect(cal?.inhabiles.has(f)).toBe(true);
    expect([...(cal?.inhabiles ?? [])].filter((f) => f < '2027-01-01').sort()).toEqual([...(antes.cal?.inhabiles ?? [])].sort());
  });

  it('⭐ el tope trabaja con la parte baja y suma el fin de semana y el inhábil', async () => {
    const p = await tope().proposeFromIncome('2027-01-04', '2027-01-05');
    // Lunes 4: viernes 1 (inhábil) + sábado + domingo + lunes = 4 días de 960. Con el estimado serían 4,400.
    expect(p.items.map((i) => [i.date, i.amount])).toEqual([['2027-01-04', 3840], ['2027-01-05', 960]]);
    expect(p.note).toContain('la parte baja del estimado');
    // Se marca día por día: diciembre viene de la versión anterior, que no traía parte baja.
    const r = await tope().proposeFromIncome('2026-12-30', '2027-01-04');
    expect(r.items.map((i) => [i.date, i.parte_baja])).toEqual([['2026-12-30', false], ['2026-12-31', false], ['2027-01-04', true]]);
  });

  it('⭐ dice cuántos topes faltan, y confirmar no pisa el que ya estaba', async () => {
    // Contados a mano en el calendario: 12 de diciembre desde el 15, 20 de enero, 19 de febrero, 20 de marzo y 22 de abril.
    expect((await svc().listar('dir')).sin_tope).toEqual({ dias: 93, desde: '2026-12-15', hasta: '2027-04-30' });
    await tope().setForDate('2027-01-06', 777, 'A mano', 'dir');
    const p = await tope().propose('2027-01-04', '2027-01-08');
    expect(p.items.map((i) => i.tope_actual)).toEqual([null, null, 777, null, null]);

    const items = p.items.map((i) => ({ date: i.date, amount: i.amount }));
    expect(await tope().confirmProposed(items, undefined, 'dir', true)).toMatchObject({ written: 4, omitidos: [], ya_tenian: ['2027-01-06'] });
    expect(Number((await tope().getForDate('2027-01-06')).authorized_amount)).toBe(777);
    expect((await tope().history('2027-01-06')).map((h: { reason: string }) => h.reason)).toEqual(['A mano']);
    expect((await svc().listar('dir')).sin_tope?.dias).toBe(88);

    // Si alguien pide cambiarlos, sí se cambian (y es lo que hacía antes sin el interruptor).
    expect(await tope().confirmProposed(items, undefined, 'dir')).toMatchObject({ written: 5, ya_tenian: [] });
    expect(Number((await tope().getForDate('2027-01-06')).authorized_amount)).toBe(960);
  });

  it('regresar a la anterior pide el porqué, y queda escrito', async () => {
    const id = (await svc().listar('dir')).versiones.find((v) => v.nombre === 'La de antes')?.id as string;
    expect(await falla(svc().activar(id, ' ', 'dir'))).toMatchObject({ status: 400 });
    await svc().activar(id, 'Se subió con un error', 'dir');
    const l = await svc().listar('dir');
    expect(l.versiones.map((v) => [v.nombre, v.status, v.ultimo_cambio?.note])).toEqual([
      ['La de antes', 'active', 'Se subió con un error'],
      ['Estimado ene–abr 2027 (versión 2)', 'replaced', 'La reemplazó «La de antes»'],
    ]);
  });

  it('⛔ si la vigente cambió después de subirlo, el borrador ya no se pone vigente; se descarta con motivo', async () => {
    const b = (await svc().subir({ file_base64: await excel('2027-01-01', '2027-01-31', ['2027-01-01'], 2000), file_name: 'c.xlsx' }, 'fin')).borrador;
    const v2 = (await svc().listar('dir')).versiones.find((v) => v.status === 'replaced')?.id as string;
    await svc().activar(v2, 'Siempre sí era ésa', 'dir');
    expect(await falla(svc().activar(b.id, undefined, 'dir'))).toMatchObject({ status: 409, message: expect.stringContaining('cambió después de subir') });
    expect((await svc().listar('dir')).borrador?.bloqueado_porque).toContain('cambió después de subir');
    expect(await falla(svc().descartar(b.id, '', 'dir'))).toMatchObject({ status: 400 });
    await svc().descartar(b.id, 'Se volverá a subir', 'dir');
    // Quien lo subió lee el porqué al entrar.
    expect(await svc().listar('fin')).toMatchObject({ borrador: null, ultimo_descarte: { archivo: 'c.xlsx', by: 'dir', note: 'Se volverá a subir' } });
    expect(await falla(svc().activar(b.id, undefined, 'dir'))).toMatchObject({ status: 409, message: expect.stringContaining('ya se descartó') });
  });

  it('el archivo que ya es el vigente no se sube otra vez', async () => {
    expect(await falla(svc().subir({ file_base64: eneAbr, file_name: 'ene-abr.xlsx' }, 'fin'))).toMatchObject({ status: 409, message: expect.stringContaining('ya es el estimado vigente') });
  });

  it('⛔ la vigente no se descarta, ni una anterior: sólo un borrador', async () => {
    for (const v of (await svc().listar('dir')).versiones) {
      expect(await falla(svc().descartar(v.id, 'por error', 'dir'))).toMatchObject({ status: 409, message: expect.stringContaining('Sólo se descarta un borrador') });
    }
    expect((await calendario())?.hasta).toBe('2027-04-30');
  });

  it('⭐ un archivo que corrige sólo un mes de en medio dice los dos tramos que conserva', async () => {
    const b = (await svc().subir({ file_base64: await excel('2027-02-01', '2027-02-28', ['2027-02-01'], 3000), file_name: 'feb.xlsx' }, 'fin')).borrador;
    expect(b.conserva).toEqual({
      version: 'Estimado ene–abr 2027 (versión 2)', dias: 61 + 31 + 31 + 30,
      tramos: [{ desde: '2026-11-01', hasta: '2027-01-31' }, { desde: '2027-03-01', hasta: '2027-04-30' }],
    });
    expect((await svc().listar('fin')).ultimo_descarte).toBeNull();
    await svc().activar(b.id, undefined, 'dir');
    // Con otra vigente puesta después, el descarte ya es historia.
    expect((await svc().listar('fin')).ultimo_descarte).toBeNull();
    expect((await tope().proposeFromIncome('2027-01-29', '2027-02-02')).items.map((i) => i.amount)).toEqual([960, 960 * 2 + 2760 * 2]);
  });

  it('⛔ otro tenant no ve ni mueve las de éste', async () => {
    const id = (await svc().listar('dir')).versiones[0].id;
    expect(await svc(OTRO).listar('dir')).toEqual({ borrador: null, versiones: [], ultimo_descarte: null, sin_tope: null });
    expect(await falla(svc(OTRO).activar(id, 'x', 'dir'))).toMatchObject({ status: 404 });
  });

  it('⛔ la base no deja que es_vigente y status se contradigan, ni un tope mayor que lo estimado', async () => {
    const v = (await svc().listar('dir')).versiones[0].id;
    await expect(knex(V).where({ id: v }).update({ es_vigente: false })).rejects.toThrow(/income_forecasts_vigente_ck/);
    await expect(knex(D).where({ forecast_id: v }).update({ cap_amount: 999999 })).rejects.toThrow(/income_forecast_days_cap_ck/);
  });
});
