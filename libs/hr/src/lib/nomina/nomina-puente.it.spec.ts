/**
 * `[NE.5.1]` D31 (firmada por Edgar el 2026-12-29) — **«Guardar ligas», contra Postgres real** (ley 6: un
 * endpoint que escribe no está probado hasta que corrió contra una base real, con el rol de la app y con
 * lo que manda la pantalla). Corre `HrNominaPuenteService` y `HrNominaColaService` de verdad, cada
 * llamada como `app_runtime` (con la RLS forzada de `hr.person_aliases`), dentro de UNA transacción que
 * se revierte: no deja nada.
 *
 * El testigo de cada caso son las reglas firmadas: guardar no pisa una liga hecha a mano, repetir no
 * duplica, y el estado que se devuelve es el que quedó en la base.
 *
 * Sólo corre con `TP_IT_DB` apuntando a una base LOCAL (el job de integración del CI la fija); nunca
 * contra prod. ⛔ Nombres INVENTADOS: el repo es público.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import knexFactory, { type Knex } from 'knex';
import { HrNominaPuenteService } from './nomina-puente.service';
import { HrNominaColaService } from './nomina-cola.service';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

const { medir, URL } = baseRealDisponible('«Guardar ligas» no se prueba contra la base', '[NE.5.1]');
const suite = medir ? describe : describe.skip;
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
/** Letras al azar: el puente compara nombres sin dígitos, así que el sello tiene que ser de letras. */
const T = Array.from(randomBytes(10), (b) => String.fromCharCode(65 + (b % 26))).join('');
const ID = { quien: randomUUID(), uno: randomUUID(), dos: randomUUID(), tres: randomUUID(), otra: randomUUID() };
const COD = { uno: `UNO${T}`, dos: `DOS${T}`, tres: `TRES${T}` };

suite('[NE.5.1] «Guardar ligas» del puente (Postgres real, como app_runtime, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let puente: HrNominaPuenteService;
  let cola: HrNominaColaService;

  const mios = <X extends { codigo: string }>(xs: X[]): X[] => xs.filter((x) => x.codigo.endsWith(T));
  const estados = (xs: Array<{ codigo: string; estado: string }>) => mios(xs).map((x) => [x.codigo.replace(T, ''), x.estado]).sort();
  const vigente = async (codigo: string) => (await trx('hr.person_aliases')
    .where({ tenant_id: M, system: 'contpaqi', external_code: codigo, is_active: true })
    .select('user_id', 'matched_by', 'created_by', 'matched_note'))[0] as Record<string, string> | undefined;

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);

    // Lo mínimo que la base necesita: `hr.person_aliases` e `identity.users` vienen de las migraciones.
    if (!(await trx.raw(`SELECT to_regclass('hr.person_aliases') AS t`)).rows[0].t) {
      throw new Error('Falta hr.person_aliases: corre las migraciones antes de esta prueba.');
    }
    await trx.raw(`CREATE SCHEMA IF NOT EXISTS contpaqi_ods`);
    await trx.raw(`GRANT USAGE ON SCHEMA contpaqi_ods TO app_runtime`);
    await trx.raw(`GRANT SELECT ON identity.users TO app_runtime`);
    // Las vistas de NomiPAQ no las crea ninguna migración (las pone el sincronizador): se siembran
    // como tablas con la forma que el servicio consulta. Si ya existen como vistas, no se puede sembrar.
    for (const [t, ddl] of [
      ['v_nomina_empleado', 'employee_code text, full_name text, status text'],
      ['v_nomina_pago_periodo', 'employee_code text, paid_on date'],
    ]) {
      const r = (await trx.raw(
        `SELECT c.relkind FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'contpaqi_ods' AND c.relname = ?`, [t],
      )).rows[0] as { relkind: string } | undefined;
      if (!r) await trx.raw(`CREATE TABLE contpaqi_ods.${t} (${ddl})`);
      else if (r.relkind !== 'r') throw new Error(`contpaqi_ods.${t} es una vista en esta base: la prueba no puede sembrarla.`);
      await trx.raw(`GRANT SELECT ON contpaqi_ods.${t} TO app_runtime`);
    }

    for (const [k, nombre] of [
      ['quien', `Neit Quien Firma ${T}`], ['uno', `Neit Uno ${T}`], ['dos', `Neit Dos ${T}`],
      ['tres', `Neit Tres ${T}`], ['otra', `Neit Otra Persona ${T}`],
    ] as Array<[keyof typeof ID, string]>) {
      await trx('identity.users').insert({
        id: ID[k], tenant_id: M, username: `neit_${T.toLowerCase()}_${k}`, role_name: 'administrativo',
        nombre, kind: 'interno', status: 'active', password_hash: 'x',
      });
    }
    const hoy = new Date().toISOString().slice(0, 10);
    await trx('contpaqi_ods.v_nomina_empleado').insert([
      { employee_code: COD.uno, full_name: `NEIT UNO ${T}`, status: 'A' },
      { employee_code: COD.dos, full_name: `NEIT DOS ${T}`, status: 'A' },
      { employee_code: COD.tres, full_name: `NEIT TRES ${T}`, status: 'A' },
    ]);
    await trx('contpaqi_ods.v_nomina_pago_periodo').insert(Object.values(COD).map((employee_code) => ({ employee_code, paid_on: hoy })));

    // `tk.run`: un SAVEPOINT por llamada, con el rol de la app y el tenant, como en prod.
    const tk = {
      run: <R>(tenant: string, fn: (t: Knex.Transaction) => Promise<R>) => trx.transaction(async (sp) => {
        await sp.raw(`SET LOCAL ROLE app_runtime`);
        await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [tenant]);
        const r = await fn(sp);
        await sp.raw(`RESET ROLE`);
        return r;
      }),
    };
    const ctx = { requireTenantId: () => M, get: () => ({ tenantId: M, userId: ID.quien, username: 'prueba' }) };
    puente = new HrNominaPuenteService(tk as never, ctx as never);
    cola = new HrNominaColaService(tk as never, ctx as never, puente);
    for (const s of [puente, cola]) (s as unknown as { logger: unknown }).logger = { log: vi.fn(), warn: vi.fn(), error: vi.fn() };
  }, 120_000);

  afterAll(async () => {
    await trx?.rollback().catch(() => undefined);
    await knex?.destroy();
  });

  it('antes de guardar: las tres ligan por nombre, ninguna está guardada, y la cola trae los dos nombres', async () => {
    expect(estados((await puente.calcula(30)).empates)).toEqual([['DOS', 'sin-guardar'], ['TRES', 'sin-guardar'], ['UNO', 'sin-guardar']]);
    const c = await cola.cola(30);
    const uno = c.ligasPorNombre.find((l) => l.codigo === COD.uno);
    expect(uno).toMatchObject({
      nombreNomina: `NEIT UNO ${T}`, pagos: 1, estado: 'sin-guardar', guardada: null,
      persona: { userId: ID.uno, nombre: `Neit Uno ${T}`, status: 'active' },
    });
    // Lo que cuenta el botón es lo que trae la lista: nadie suma por su cuenta.
    expect(c.porNombre.sinGuardar).toBe(c.ligasPorNombre.filter((l) => l.estado === 'sin-guardar').length);
  });

  it('⛔ una liga hecha a mano a otra persona, antes de guardar, no se pisa: sale «otra persona»', async () => {
    await cola.resuelve({ codigo: COD.tres, userId: ID.otra, nota: 'prueba: es la otra persona' });
    const g = await puente.registra(30);
    expect(estados(g.empates)).toEqual([['DOS', 'guardada'], ['TRES', 'otra-persona'], ['UNO', 'guardada']]);
    expect(mios(g.conflictos).map((x) => [x.userIdRegistrado === ID.otra, x.userIdCalculado === ID.tres])).toEqual([[true, true]]);
    expect(await vigente(COD.tres)).toMatchObject({ user_id: ID.otra, matched_by: 'manual' });
    // Las que sí se guardaron, por nombre y con quien las guardó.
    expect(await vigente(COD.uno)).toMatchObject({ user_id: ID.uno, matched_by: 'nombre', created_by: ID.quien });
    expect(await vigente(COD.dos)).toMatchObject({ user_id: ID.dos, matched_by: 'nombre', created_by: ID.quien });
    // La pantalla lee el porqué en palabras; la nota para auditar (item, tabla, nivel) se queda en la base.
    const dos = (await cola.cola(30)).ligasPorNombre.find((l) => l.codigo === COD.dos);
    expect(dos?.guardada?.nota).toBe('Mismo nombre en la nómina y en la Suite');
    expect(String((await vigente(COD.dos))?.['matched_note'] ?? '')).toMatch(/^\[NE\.2\.3\]/);
  });

  it('guardar otra vez no duplica: no escribe ninguna de éstas y siguen guardadas', async () => {
    const antes = Number((await trx('hr.person_aliases').where({ tenant_id: M }).whereIn('external_code', Object.values(COD)).count({ n: '*' }))[0]?.['n']);
    const g = await puente.registra(30);
    const despues = Number((await trx('hr.person_aliases').where({ tenant_id: M }).whereIn('external_code', Object.values(COD)).count({ n: '*' }))[0]?.['n']);
    expect(despues).toBe(antes);
    expect(estados(g.empates)).toEqual([['DOS', 'guardada'], ['TRES', 'otra-persona'], ['UNO', 'guardada']]);
    expect(g.porNombre.guardadas + g.porNombre.sinGuardar + g.porNombre.otraPersona).toBe(g.empates.length);
  });

  it('corregir una liga por nombre guardada la deja ligada a mano a otra persona, sin borrar la anterior', async () => {
    // Lo que manda la pantalla al corregir: a quién apunta hoy, tal como lo vio.
    await cola.resuelve({ codigo: COD.uno, userId: ID.otra, nota: 'prueba: no era esta persona', reemplazaA: ID.uno });
    const c = await cola.cola(30);
    const uno = c.ligasPorNombre.find((l) => l.codigo === COD.uno);
    expect(uno).toMatchObject({ estado: 'otra-persona', guardada: { persona: { userId: ID.otra }, nota: 'prueba: no era esta persona' } });
    // Las dos nacen en la misma transacción (misma hora): se comparan como conjunto, no por orden.
    const todas = await trx('hr.person_aliases').where({ tenant_id: M, system: 'contpaqi', external_code: COD.uno }).select('user_id', 'is_active');
    expect(todas.map((a) => [a['user_id'] === ID.uno ? 'uno' : 'otra', a['is_active']]).sort()).toEqual([['otra', true], ['uno', false]]);
    // Y guardar después no la regresa.
    await puente.registra(30);
    expect(await vigente(COD.uno)).toMatchObject({ user_id: ID.otra, matched_by: 'manual' });
  });
});
