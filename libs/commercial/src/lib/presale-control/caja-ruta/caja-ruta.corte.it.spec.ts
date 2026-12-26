/**
 * `[MCP.71] F2b` Ver el corte de la caja de la ruta de punta a punta contra Postgres REAL (anexo TK §22): el servicio con el
 * rol de la app y su RLS, las migraciones reales de la Suite (interruptor, catálogo de cajeros, aperturas y el conteo ciego
 * del Arqueo), y el lector real conectado con el rol `kepler_push` y sólo SELECT sobre lo que lee.
 *
 * Crea su propia base en el servidor de `TP_IT_DB` (local, nunca prod) y la borra. Del lado de Kepler existen
 * `kdpv_folio_caja` (como en el spec de abrir) y las columnas de `kdm1` que lee el programa de corte. ⚠️ Los TIPOS de esas
 * columnas son una suposición declarada: la apertura (`c80`) se guarda como texto sucio a propósito, para probar que la
 * comparación es numérica y no truena con lo que no es número.
 */
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve as ruta } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { Client } from 'pg';
import type { Env } from '@megadulces/platform-core';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

import { CajaRutaService } from './caja-ruta.service';
import { SIN_CONTEO, SIN_TICKETS } from './caja-ruta.corte';
import { KeplerAperturaCajaSinkAdapter } from './kepler-apertura-caja-sink.adapter';

const { medir, URL: BASE } = baseRealDisponible('ver el corte de la caja de la ruta no se ejerce contra base real', '[MCP.71]');
const suite = medir ? describe : describe.skip;
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000000ff';
const GER = '11111111-1111-4111-8111-111111111111';
const RAIZ = ruta(__dirname, '../../../../../..');
type Migracion = { up: (k: Knex) => Promise<void> };
const mig = (n: string) => createRequire(__filename)(ruta(RAIZ, 'database/migrations-newdb', n)) as Migracion;

/** El lector real, con el día fijo y una red que se puede cortar. */
class Lector extends KeplerAperturaCajaSinkAdapter {
  muda = false;
  constructor(private readonly e: Env) { super(); }
  protected override get env(): Env { return this.e; }
  override get ahora() { return { dia: '2026-12-17', hora: '19:30:00' }; }
  override async paraElCorte(s: string, c: number, n: number) {
    if (this.muda) throw new Error('sin red');
    return super.paraElCorte(s, c, n);
  }
}

suite('[MCP.71] F2b ver el corte de la caja de la ruta (Postgres real)', () => {
  const nombre = `mcp71c_it_${process.pid}_${Date.now()}`;
  let admin: Client;
  let knex: Knex;
  let k: Lector;
  let svc: CajaRutaService;
  let alcance: string[] | null = null;
  const comoApp = <T>(tenant: string, fn: (t: Knex.Transaction) => Promise<T>) => knex.transaction(async (t) => {
    await t.raw('SET LOCAL ROLE app_runtime');
    await t.raw(`SELECT set_config('app.tenant_id', ?, true)`, [tenant]);
    return fn(t);
  });
  const foto = async () => (await knex.raw(`SELECT
      (SELECT md5(string_agg(f::text, '|' ORDER BY f::text)) FROM md.kdpv_folio_caja f) AS cajas,
      (SELECT md5(string_agg(d::text, '|' ORDER BY d::text)) FROM md.kdm1 d) AS documentos,
      (SELECT md5(coalesce(string_agg(b::text, '|' ORDER BY b::text), '')) FROM reconciliation.blind_counts b) AS conteos,
      (SELECT md5(coalesce(string_agg(o::text, '|' ORDER BY o::text), '')) FROM commercial.presale_register_openings o) AS aperturas`)).rows[0];
  const contar = (cajon: number, mas: Record<string, unknown> = {}) => knex('reconciliation.blind_counts').insert({
    tenant_id: M, warehouse_code: '01', caja: '4', business_date: '2026-12-17', tipo: 'cierre', cash_cut_folio: '153',
    cajero_code: 'CAJ1', total_contado: cajon, medios: JSON.stringify({ tarjeta: 500 }), captured_by: 'caj1',
    captured_at: '2026-12-17T20:01:00Z', ...mas,
  });

  beforeAll(async () => {
    admin = new Client({ connectionString: BASE });
    await admin.connect();
    if ((await admin.query('SELECT system_identifier::text AS id FROM pg_control_system()')).rows[0].id === PROD_SYSTEM_ID) {
      throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    }
    for (const r of ['app_runtime', 'kepler_push']) {
      if (!(await admin.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [r])).rowCount) await admin.query(`CREATE ROLE ${r} NOLOGIN`);
    }
    await admin.query(`CREATE DATABASE ${nombre}`);
    const u = new globalThis.URL(BASE);
    u.pathname = `/${nombre}`;
    knex = knexFactory({ client: 'pg', connection: u.href, pool: { min: 0, max: 8 } });

    // ── La Suite. Igual que el spec de abrir, más el conteo ciego del Arqueo con sus migraciones reales.
    await knex.raw(`CREATE SCHEMA commercial; CREATE SCHEMA identity; CREATE SCHEMA analytics; CREATE SCHEMA kepler_ods; CREATE SCHEMA md;
      CREATE FUNCTION public.current_tenant_id() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.tenant_id', true), '')::uuid $$;
      GRANT USAGE ON SCHEMA commercial, identity, analytics TO app_runtime;
      CREATE TABLE commercial.warehouses (id uuid, tenant_id uuid, code text, kepler_code text, deleted_at timestamptz);
      CREATE TABLE kepler_ods.kdpv_kdku (sucursal text, c1 text, c2 text);
      CREATE TABLE kepler_ods.kdpv_gerentes (sucursal text, c1 text, c2 text, c3 text);
      INSERT INTO kepler_ods.kdpv_kdku VALUES ('01','CAJ1','CAJERA UNO');
      INSERT INTO kepler_ods.kdpv_gerentes VALUES ('01','01','GER1','ENCARGADA UNO');
      CREATE TABLE identity.users (id uuid PRIMARY KEY, tenant_id uuid NOT NULL, username text);
      CREATE TABLE identity.user_kepler_logins (tenant_id uuid NOT NULL, user_id uuid NOT NULL, kepler_login text NOT NULL, deleted_at timestamptz);
      INSERT INTO identity.users VALUES ('${GER}','${M}','encargada.uno');
      INSERT INTO identity.user_kepler_logins VALUES ('${M}','${GER}','GER1');
      GRANT SELECT ON identity.users, identity.user_kepler_logins TO app_runtime`);
    await knex.transaction(async (t) => {
      await mig('20261028092626_pq20_interruptor_escritura_kepler.js').up(t);
      await mig('20261111093151_canon61_v_pos_cashiers.js').up(t);
      await t.raw(`ALTER TABLE commercial.kepler_push_switch DROP CONSTRAINT kepler_push_switch_tipo_ck`);
      await t.raw(`ALTER TABLE commercial.kepler_push_switch ADD CONSTRAINT kepler_push_switch_tipo_ck CHECK (tipo IN ('compra','traspaso','ticket_preventa'))`);
      await t.raw(`INSERT INTO commercial.kepler_push_switch (tenant_id, sucursal, tipo, encendida) VALUES ('${M}','01','ticket_preventa',true)`);
      await mig('20261216090312_mcp64_caja_de_ruta_en_el_interruptor.js').up(t);
      await mig('20261216141304_mcp71_apertura_de_caja_de_la_ruta.js').up(t);
      for (const m of [
        '20260708180000_reconciliation_blind_counts.js', '20260708200000_blind_counts_relevo.js',
        '20260829140000_blind_counts_turno_validacion.js', '20260903170000_blind_counts_tipo_retiro.js',
        '20260903190000_blind_counts_medios.js', '20260920120000_blind_counts_tipo_ruta.js',
        '20261005190000_blind_counts_retiro_secuencia.js',
      ]) await mig(m).up(t);
    });

    // ── Kepler: la caja como en el spec de abrir, y las columnas de kdm1 que suma el corte.
    const texto = new Set([1, 6, 7, 8, 10, 11, 12, 13]);
    const tipo = (i: number) => {
      if (i === 5) return `timestamp NOT NULL DEFAULT '1800-01-01'`;
      return texto.has(i) ? `varchar(30) NOT NULL DEFAULT ''` : 'numeric NOT NULL DEFAULT 0';
    };
    const columnas = Array.from({ length: 49 }, (_, i) => `c${i + 1} ${tipo(i + 1)}`).join(', ');
    await knex.raw(`CREATE TABLE md.kdpv_folio_caja (${columnas}, PRIMARY KEY (c1, c2, c3));
      CREATE TABLE md.kdm1 (c1 varchar(4), c2 varchar(2), c3 varchar(2), c4 numeric, c5 numeric, c6 varchar(20), c16 numeric,
        c43 varchar(2), c80 varchar(20), c81 numeric, c83 numeric DEFAULT 0, c84 numeric DEFAULT 0, c85 numeric DEFAULT 0,
        c86 numeric DEFAULT 0, c87 numeric DEFAULT 0, c88 numeric DEFAULT 0);
      GRANT USAGE ON SCHEMA md TO kepler_push`);
    await knex.raw(readFileSync(ruta(RAIZ, 'ops/prod/kepler-grants/mcp71_apertura_caja.sql'), 'utf8').replace(/--.*$/gm, ''));
    // En prod este SELECT ya lo da `mcp40_ticket_preventa.sql` (con el INSERT del ticket). Aquí sólo el SELECT: el corte no escribe.
    await knex.raw('GRANT SELECT ON md.kdm1 TO kepler_push');

    const kp = new globalThis.URL(u.href);
    kp.searchParams.set('options', '-c role=kepler_push');
    k = new Lector({ KEPLER_PUSH_URL_01: kp.href });
    svc = new CajaRutaService(
      { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => comoApp(M, fn) } as never,
      { requireTenantId: () => M, get: () => ({ userId: GER }) } as never,
      { readParam: async () => alcance } as never,
      k,
    );
  }, 90_000);

  afterAll(async () => {
    await k?.onModuleDestroy();
    await knex?.destroy();
    await admin?.query(`DROP DATABASE IF EXISTS ${nombre} WITH (FORCE)`).catch(() => undefined);
    await admin?.end();
  });

  beforeEach(async () => {
    alcance = ['01'];
    k.muda = false;
    await knex.raw(`TRUNCATE commercial.presale_register_openings; TRUNCATE md.kdpv_folio_caja; TRUNCATE md.kdm1; DELETE FROM reconciliation.blind_counts;
      UPDATE commercial.kepler_push_switch SET encendida = true, tope_dia = 2, fondo = 500 WHERE tipo = 'apertura_caja_ruta' AND sucursal = '01';
      INSERT INTO md.kdpv_folio_caja (c1,c2,c3,c4,c5,c6,c7,c8,c9,c13,c46,c47,c48) VALUES
        ('01',4,152,0,'2026-12-16','07:02:11','GER1','CAJ1',0,'01',50000,60000,0),
        ('01',4,153,1,'2026-12-17','07:01:09','GER1','CAJ1',0,'01',50000,60000,600),
        ('01',5,900,1,'2026-12-17','07:00:00','GER1','CAJ1',0,'01',0,0,0);
      INSERT INTO md.kdm1 (c1,c2,c3,c4,c5,c6,c16,c43,c80,c81,c83,c84,c85) VALUES
        ('01','U','D',10,4,'0000001',1000,'N','153',0,1000,0,0),
        ('01','U','D',10,4,'0000002', 300,'N',' 153 ',0,0,300,0),
        ('01','U','D',10,4,'0000003', 200,'F','153.00',0,0,0,200),
        ('01','U','D',10,4,'0000005', 999,'N','152',0,999,0,0),
        ('01','U','D',10,5,'0000006', 999,'N','153',0,999,0,0),
        ('01','U','D',10,4,'0000007',   0,'N','153',0,0,0,0),
        ('01','U','D',10,4,'0000008',   0,'C','153',0,500,0,0),
        ('01','U','D',10,4,'0000009', 999,'N','X',0,999,0,0),
        ('01','U','A',21,1,'0000010',  50,'N','153',4,0,0,0),
        ('01','U','A',25,1,'0000011',  70,'C','153',4,0,0,0),
        ('01','U','A',21,1,'0000012',  80,'N','153',5,0,0,0)`);
  });

  it('⭐ antes de que la cajera cuente: lo esperado de Kepler, sin diferencia y diciendo por qué', async () => {
    const c = await svc.corte({});
    expect(c).toMatchObject({
      branch: '01', register: 4, state: 'abierta_hoy',
      opening: { number: 153, opened_on: '2026-12-17', opened_at: '07:01:09', cashier_code: 'CAJ1', cashier_name: 'CAJERA UNO', shift: '01' },
      // Sólo los tres del turno 153 de la caja 4 con importe: ni el de otro turno, ni el de otra caja, ni el cancelado (Kepler
      // le pone importe 0), ni el que no tiene apertura legible.
      tickets: { count: 3, total: 1500, without_form: 0, cancelled: 0 },
      credit_notes: { count: 1, total: 50 },
      withdrawals: { kepler: 600, counted: 0, unverified: 600 },
      count: null, kepler_cut_amount: null,
      verdict: { measured: false, difference: null, reason: SIN_CONTEO },
      fund: { amount: 500, source: 'branch' },
    });
    expect(c.lines).toEqual([
      { form: 'cash', expected: 1000, counted: null, difference: null },
      { form: 'card', expected: 500, counted: null, difference: null },
    ]);
    expect(c.reasons).toEqual(['Haz el corte en Kepler', SIN_CONTEO]);
  });

  it('con el conteo de la cajera: cuadra con sus retiros, y sólo toma el conteo de SU turno, de SU día y de SU empresa', async () => {
    await contar(400);
    await knex('reconciliation.blind_counts').insert([
      // La sangría de la tarde, contada en Arqueo.
      { tenant_id: M, warehouse_code: '01', caja: '4', business_date: '2026-12-17', tipo: 'retiro', cajero_code: 'CAJ1', total_contado: 600, captured_by: 'caj1' },
      // El mismo folio de otro día (Kepler reusa folios) y el de otra empresa con la misma llave: ninguno es de este turno.
      { tenant_id: M, warehouse_code: '01', caja: '4', business_date: '2026-11-02', tipo: 'cierre', cash_cut_folio: '153', cajero_code: 'CAJ1', total_contado: 7777, captured_by: 'caj1' },
      { tenant_id: OTRO, warehouse_code: '01', caja: '4', business_date: '2026-12-17', tipo: 'cierre', cash_cut_folio: '153', cajero_code: 'CAJ1', total_contado: 99999, captured_by: 'otra' },
      { tenant_id: OTRO, warehouse_code: '01', caja: '4', business_date: '2026-12-17', tipo: 'retiro', cajero_code: 'CAJ1', total_contado: 88888, captured_by: 'otra' },
    ]);
    const c = await svc.corte({});
    expect(c.count).toEqual({ captured_at: '2026-12-17T20:01:00Z', captured_by: 'caj1', drawer: 400 });
    expect(c.lines).toEqual([
      { form: 'cash', expected: 1000, counted: 1000, difference: 0 },
      { form: 'card', expected: 500, counted: 500, difference: 0 },
    ]);
    expect(c.withdrawals).toEqual({ kepler: 600, counted: 600, unverified: 0 });
    expect(c.verdict).toEqual({ measured: true, difference: 0, reason: null });
    // Lo contado ($1,500) menos la nota viva de $50.
    expect(c.kepler_cut_amount).toBe(1450);
    expect(c.reasons).toEqual(['Haz el corte en Kepler']);
  });

  it('faltan $20 en el cajón: la diferencia sale negativa', async () => {
    await contar(380, { medios: JSON.stringify({ tarjeta: 500 }) });
    await knex('reconciliation.blind_counts').insert({
      tenant_id: M, warehouse_code: '01', caja: '4', business_date: '2026-12-17', tipo: 'retiro', cajero_code: 'caj1', total_contado: 600, captured_by: 'caj1',
    });
    const c = await svc.corte({});
    expect(c.verdict).toEqual({ measured: true, difference: -20, reason: null });
    expect(c.lines[0]).toEqual({ form: 'cash', expected: 1000, counted: 980, difference: -20 });
  });

  it('el fondo es el que se entregó al abrir ese turno desde la Suite; si no lo abrió la Suite, el de la sucursal', async () => {
    await knex('commercial.presale_register_openings').insert({
      tenant_id: M, sucursal: '01', caja: 4, business_date: '2026-12-17', request_id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000001', status: 'abierta',
      kepler_opening: 153, opener_code: 'GER1', cashier_code: 'CAJ1', shift: '01', fund: 650, cash_warn: 50000, cash_max: 60000,
      kepler_opened_at: '07:01:09', created_by: GER,
    });
    expect((await svc.corte({})).fund).toEqual({ amount: 650, source: 'opening' });
  });

  it('si Kepler no contesta por los tickets, no inventa lo esperado', async () => {
    k.muda = true;
    const c = await svc.corte({});
    expect(c).toMatchObject({ opening: { number: 153 }, lines: [], tickets: null, verdict: { measured: false, difference: null, reason: SIN_TICKETS } });
  });

  it('sin turno abierto no hay corte pendiente', async () => {
    await knex.raw(`UPDATE md.kdpv_folio_caja SET c4 = 0 WHERE c2 = 4`);
    const c = await svc.corte({});
    expect(c).toMatchObject({ branch: '01', register: 4, state: 'cerrada', opening: null, lines: [], reasons: ['La caja no tiene un turno abierto: no hay corte pendiente'] });
  });

  it('fuera de su alcance no ve ninguna caja', async () => {
    alcance = ['02'];
    expect(await svc.corte({})).toMatchObject({ branch: null, branches: [], state: 'sin_caja', opening: null });
  });

  it('⭐ ver el corte no escribe nada, ni en Kepler ni en la Suite', async () => {
    await contar(400);
    const antes = await foto();
    await svc.corte({});
    expect(await foto()).toEqual(antes);
  });
});
