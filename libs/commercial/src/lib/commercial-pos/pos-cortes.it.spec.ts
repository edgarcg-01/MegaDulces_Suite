/**
 * `[PDV.AUT]` AUT.2 R2 — Prueba de INTEGRACIÓN de los cortes de la caja por cajera. Contra Postgres real, como
 * `app_runtime`, en una transacción que se revierte. Los eventos entran por el mismo camino que los sube la caja
 * (`ingerirLoteCaja`), con el payload que arma `actoCorte` (`apps/view/.../caja-libro/actos-caja.ts`).
 *
 * Los valores esperados están hechos a mano con los importes sembrados. La sucursal es inventada por corrida.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que NO sea prod (se compara el `system_identifier`).
 */
import { randomBytes, randomUUID } from 'node:crypto';
import knexFactory, { type Knex } from 'knex';
import { PROTOCOLO_CAJA_VERSION, textoParaHuella, type EventoCaja, type EventoSinHuella, type TipoEventoCaja } from '@megadulces/contracts/pos/protocolo-caja';
import { huellaDe, ingerirLoteCaja, registrarDispositivo } from './pos-libro';
import { cortesDeCaja, cortesPorCajera } from './pos-cortes';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const SUC = `IT${randomBytes(3).toString('hex')}`;
const OTRA = `IT${randomBytes(3).toString('hex')}`;
const USR = `pdvaut_${randomBytes(3).toString('hex')}`;
const ANA = USR.toUpperCase();

const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[PDV.AUT] NO MEDIDO: sin TP_IT_DB los cortes de la caja no corren contra la base.');

/** El payload de `actoCorte`: la diferencia que manda la caja es contado − esperado. */
const corte = (cajera: string, contado: number, esperado: number | null, practica = true) => ({
  ...(practica ? { practica: true } : {}), moneda: 'MXN', turno_seq: 1, cajera, contado,
  ...(esperado === null ? {} : { esperado, diferencia: Math.round((contado - esperado) * 100) / 100 }),
  denominations: {},
});

suite('[PDV.AUT] cortes de la caja contra Postgres real (transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;

  async function subir(suc: string, actos: Array<{ kind: TipoEventoCaja; actor: string; payload: Record<string, unknown>; at: string }>) {
    const deviceId = randomUUID();
    await registrarDispositivo(trx, { tenantId: M, deviceId, warehouseCode: suc, label: 'Caja IT', registradoPor: 'ENCARGADA' });
    const eventos: EventoCaja[] = [];
    let prev: string | null = null;
    actos.forEach((a, i) => {
      const e: EventoSinHuella = {
        v: PROTOCOLO_CAJA_VERSION, event_id: randomUUID(), device_id: deviceId, seq: i + 1, kind: a.kind,
        occurred_at: a.at, warehouse_code: suc, actor: a.actor, authorized_by: null, payload: a.payload, prev_hash: prev,
      };
      const h = huellaDe(textoParaHuella(e));
      eventos.push({ ...e, hash: h });
      prev = h;
    });
    const r = await ingerirLoteCaja(trx, { tenantId: M, deviceId, eventos, subidoPor: 'IT' });
    expect(r.resultados.every((x) => x.estado === 'nuevo')).toBe(true);
  }

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    await trx('identity.users').insert({ tenant_id: M, username: USR, nombre: 'Ana Prueba', password_hash: 'x', role_name: 'admin' });
    await trx.raw('SET LOCAL ROLE app_runtime');
    await subir(SUC, [
      // Ana: faltan $30 en uno, sobran $12.50 en otro (no se netean), y uno cuadrado.
      { kind: 'corte', actor: ANA, payload: corte(ANA, 1050, 1080), at: '2026-12-15T14:00:00-06:00' },
      { kind: 'corte', actor: ANA, payload: corte(ANA, 512.5, 500), at: '2026-12-15T18:00:00-06:00' },
      // Lo contó la supervisora, pero el turno es de Ana: se le atribuye a Ana.
      { kind: 'corte', actor: 'SUPER', payload: corte(ANA, 700, 700), at: '2026-12-15T21:00:00-06:00' },
      // Beto: un corte sin lo esperado; no se puede decir que cuadró.
      { kind: 'corte', actor: 'BETO', payload: corte('BETO', 300, null), at: '2026-12-15T20:00:00-06:00' },
      // Un corte viejo (sin `cajera` en el payload): cae en quien contó.
      { kind: 'corte', actor: 'CARLA', payload: { practica: true, moneda: 'MXN', contado: 100, esperado: 110, denominations: {} }, at: '2026-12-15T19:00:00-06:00' },
      // 23:30 del 14 en México: no es del 15.
      { kind: 'corte', actor: ANA, payload: corte(ANA, 1, 999), at: '2026-12-14T23:30:00-06:00' },
      // Otros actos no son cortes.
      { kind: 'retiro', actor: ANA, payload: { practica: true, moneda: 'MXN', folio: 'R-1', monto: 200, denominations: {} }, at: '2026-12-15T15:00:00-06:00' },
    ]);
    // Uno real (sin `practica`) no se suma con los de práctica.
    await subir(SUC, [{ kind: 'corte', actor: ANA, payload: corte(ANA, 90, 100, false), at: '2026-12-15T22:00:00-06:00' }]);
    await subir(OTRA, [{ kind: 'corte', actor: ANA, payload: corte(ANA, 50, 57), at: '2026-12-15T12:00:00-06:00' }]);
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  const f15 = (codes: string[] | null) => ({ desde: '2026-12-15', hasta: '2026-12-15', warehouse_codes: codes });

  it('por cajera del turno, con faltante y sobrante por separado; práctica y real separados', async () => {
    const { cajeras, ultimo_recibido } = await cortesPorCajera(trx, M, f15([SUC]));
    expect(cajeras.map(({ ultimo_corte: _u, ...c }) => c)).toEqual([
      { warehouse_code: SUC, actor: ANA, nombre: 'Ana Prueba', practica: false, cortes: 1, cortes_con_diferencia: 1, cortes_sin_esperado: 0, faltante: 10, sobrante: 0 },
      { warehouse_code: SUC, actor: ANA, nombre: 'Ana Prueba', practica: true, cortes: 3, cortes_con_diferencia: 2, cortes_sin_esperado: 0, faltante: 30, sobrante: 12.5 },
      { warehouse_code: SUC, actor: 'CARLA', nombre: null, practica: true, cortes: 1, cortes_con_diferencia: 1, cortes_sin_esperado: 0, faltante: 10, sobrante: 0 },
      { warehouse_code: SUC, actor: 'BETO', nombre: null, practica: true, cortes: 1, cortes_con_diferencia: 0, cortes_sin_esperado: 1, faltante: 0, sobrante: 0 },
    ]);
    expect(cajeras[1].ultimo_corte).toBe(new Date('2026-12-15T21:00:00-06:00').toISOString());
    expect(ultimo_recibido).not.toBeNull();
  });

  it('el detalle: cada corte con quién contó y su diferencia, del más nuevo al más viejo', async () => {
    const { cortes, completos } = await cortesDeCaja(trx, M, f15([SUC]), 500);
    expect(completos).toBe(true);
    expect(cortes.map((c) => [c.actor, c.contado_por, c.practica, c.contado, c.esperado, c.diferencia])).toEqual([
      [ANA, ANA, false, 90, 100, -10],
      [ANA, 'SUPER', true, 700, 700, 0],
      ['BETO', 'BETO', true, 300, null, null],
      ['CARLA', 'CARLA', true, 100, 110, -10],
      [ANA, ANA, true, 512.5, 500, 12.5],
      [ANA, ANA, true, 1050, 1080, -30],
    ]);
  });

  it('por cajera, sus cifras suman lo mismo que sus cortes (el control: hay cortes con diferencia)', async () => {
    const { cajeras } = await cortesPorCajera(trx, M, f15([SUC]));
    const { cortes } = await cortesDeCaja(trx, M, f15([SUC]), 500);
    const clave = (x: { warehouse_code: string; actor: string; practica: boolean }) => `${x.warehouse_code}|${x.actor}|${x.practica}`;
    let conDiferencia = 0;
    for (const c of cajeras) {
      const suyos = cortes.filter((x) => clave(x) === clave(c));
      expect(suyos.length).toBe(c.cortes);
      const falt = suyos.reduce((a, x) => a + (x.diferencia !== null && x.diferencia < 0 ? -x.diferencia : 0), 0);
      const sobr = suyos.reduce((a, x) => a + (x.diferencia !== null && x.diferencia > 0 ? x.diferencia : 0), 0);
      expect(Math.round(falt * 100) / 100).toBe(c.faltante);
      expect(Math.round(sobr * 100) / 100).toBe(c.sobrante);
      conDiferencia += c.cortes_con_diferencia;
    }
    expect(conDiferencia).toBeGreaterThan(0);
  });

  it('el día y el alcance recortan; con tope dice que no están todos', async () => {
    const d14 = await cortesPorCajera(trx, M, { desde: '2026-12-14', hasta: '2026-12-14', warehouse_codes: [SUC] });
    expect(d14.cajeras.map((c) => [c.actor, c.faltante])).toEqual([[ANA, 998]]);
    expect((await cortesPorCajera(trx, M, f15([OTRA]))).cajeras.map((c) => [c.warehouse_code, c.faltante])).toEqual([[OTRA, 7]]);
    expect(await cortesPorCajera(trx, M, f15([]))).toEqual({ cajeras: [], ultimo_recibido: null });
    const r = await cortesDeCaja(trx, M, f15([SUC]), 2);
    expect([r.cortes.length, r.completos]).toEqual([2, false]);
    expect((await cortesDeCaja(trx, M, f15([SUC]), 6)).completos).toBe(true);
  });

  it('NEGATIVA: con la sesión de otro tenant, la política de la tabla no deja ver ninguno', async () => {
    await trx.transaction(async (sp) => {
      await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [randomUUID()]);
      expect((await cortesPorCajera(sp, M, f15([SUC]))).cajeras).toEqual([]);
      await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
      expect((await cortesPorCajera(sp, M, f15([SUC]))).cajeras.length).toBe(4); // el control
    });
  });
});
