/**
 * `[MCP.71]` Abrir la caja de la ruta de punta a punta contra Postgres REAL: el servicio con el rol de la app y su RLS, las
 * migraciones reales, y el escritor real conectado con el rol `kepler_push` y SÓLO los permisos de
 * `ops/prod/kepler-grants/mcp71_apertura_caja.sql`.
 *
 * Crea su propia base en el servidor de `TP_IT_DB` (local, nunca prod) y la borra: el escritor abre sus conexiones y hace
 * COMMIT, así que una transacción revertida no sirve. Del lado de Kepler sólo existe `kdpv_folio_caja`, con 49 columnas NOT
 * NULL con valor por defecto y la llave (c1, c2, c3), como se leyó en el Kepler de la 01 el 2026-12-16. ⚠️ Los TIPOS de sus
 * columnas son los del uso medido, no una copia: contra la tabla verdadera lo prueba el ensayo con ROLLBACK.
 */
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve as ruta } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { Client, type PoolClient } from 'pg';
import type { PresaleRegisterOpenRequest, PresaleRegisterOpenResponse } from '@megadulces/contracts';
import type { Env } from '@megadulces/platform-core';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

import { CajaRutaService } from './caja-ruta.service';
import { KeplerAperturaCajaSinkAdapter } from './kepler-apertura-caja-sink.adapter';
import { KeplerAperturaCajaEnsayo } from './kepler-apertura-caja-sink.ensayo';

const { medir, URL: BASE } = baseRealDisponible('abrir la caja de la ruta no se ejerce contra base real', '[MCP.71]');
const suite = medir ? describe : describe.skip;
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000000ff';
const GER = '11111111-1111-4111-8111-111111111111';
const PORNOMBRE = '22222222-2222-4222-8222-222222222222';
const CAJERA = '33333333-3333-4333-8333-333333333333';
const RAIZ = ruta(__dirname, '../../../../../..');
type Migracion = { up: (k: Knex) => Promise<void>; down: (k: Knex) => Promise<void> };
const mig = (n: string) => createRequire(__filename)(ruta(RAIZ, 'database/migrations-newdb', n)) as Migracion;
const MCP71 = mig('20261216141304_mcp71_apertura_de_caja_de_la_ruta.js');
const ENTREGA = { sucursal: '01', caja: 4, abre: 'GER1', cajera: 'CAJ1', turno: '01', aviso: 0, maximo: 0, dia: '2026-12-17', hora: '07:01:09' };

/** El escritor real, con la hora fija y un COMMIT que se puede romper. */
class Escritor extends KeplerAperturaCajaSinkAdapter {
  falla: 'antes' | 'despues' | 'despues_y_muda' | null = null;
  muda = false;
  constructor(private readonly e: Env) { super(); }
  protected override get env(): Env { return this.e; }
  override get ahora() { return { dia: '2026-12-17', hora: '07:01:09' }; }
  override async turno(s: string, c: number, n: number) {
    if (this.muda) throw new Error('sin red');
    return super.turno(s, c, n);
  }
  protected override async confirmar(c: PoolClient): Promise<void> {
    const f = this.falla;
    this.falla = null;
    if (f === 'antes') throw new Error('se cortó antes');
    await super.confirmar(c);
    if (f) {
      this.muda = f === 'despues_y_muda';
      throw new Error('se cortó después');
    }
  }
}

suite('[MCP.71] abrir la caja de la ruta (Postgres real)', () => {
  const nombre = `mcp71_it_${process.pid}_${Date.now()}`;
  let admin: Client;
  let knex: Knex;
  let w: Escritor;
  let svc: CajaRutaService;
  let usuario = GER;
  let alcance: string[] | null = null;
  let n = 0;
  const uuid = () => `aaaaaaaa-aaaa-4aaa-8aaa-${String(++n).padStart(12, '0')}`;
  const pido = (mas: Partial<PresaleRegisterOpenRequest> = {}): PresaleRegisterOpenRequest => ({
    branch: '01', request_id: uuid(), register: 4, fund: 500, cashier_code: 'CAJ1', shift: '01', cash_warn: 50000, cash_max: 60000, ...mas,
  });
  const enKepler = async () => (await knex.raw(`SELECT * FROM md.kdpv_folio_caja WHERE c1 = '01' AND c2 = 4 ORDER BY c3`)).rows as Record<string, unknown>[];
  const libro = async () => (await knex.raw('SELECT * FROM commercial.presale_register_openings ORDER BY created_at')).rows as Record<string, unknown>[];
  const motivos = (r: PresaleRegisterOpenResponse) => ('reasons' in r ? r.reasons.join(' | ') : `(sin motivos: ${r.status})`);
  const comoApp = <T>(tenant: string, fn: (t: Knex.Transaction) => Promise<T>) => knex.transaction(async (t) => {
    await t.raw('SET LOCAL ROLE app_runtime');
    await t.raw(`SELECT set_config('app.tenant_id', ?, true)`, [tenant]);
    return fn(t);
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

    // ── La Suite: lo que el servicio toca. El interruptor y el catálogo de cajeros nacen de sus migraciones reales.
    await knex.raw(`CREATE SCHEMA commercial; CREATE SCHEMA identity; CREATE SCHEMA analytics; CREATE SCHEMA kepler_ods; CREATE SCHEMA md;
      CREATE FUNCTION public.current_tenant_id() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.tenant_id', true), '')::uuid $$;
      GRANT USAGE ON SCHEMA commercial, identity, analytics TO app_runtime;
      CREATE TABLE commercial.warehouses (id uuid, tenant_id uuid, code text, kepler_code text, deleted_at timestamptz);
      CREATE TABLE kepler_ods.kdpv_kdku (sucursal text, c1 text, c2 text);
      CREATE TABLE kepler_ods.kdpv_gerentes (sucursal text, c1 text, c2 text, c3 text);
      INSERT INTO kepler_ods.kdpv_kdku VALUES ('01','CAJ1','CAJERA UNO'), ('01','CAJ2','CAJERA DOS'), ('02','CAJ9','DE LA DOS');
      INSERT INTO kepler_ods.kdpv_gerentes VALUES ('01','01','GER1','ENCARGADA UNO'), ('01','01','GER2','ENCARGADA DOS'), ('02','02','GER9','DE LA DOS');
      CREATE TABLE identity.users (id uuid PRIMARY KEY, tenant_id uuid NOT NULL, username text);
      CREATE TABLE identity.user_kepler_logins (tenant_id uuid NOT NULL, user_id uuid NOT NULL, kepler_login text NOT NULL, deleted_at timestamptz);
      INSERT INTO identity.users VALUES ('${GER}','${M}','encargada.uno'), ('${PORNOMBRE}','${M}','ger2'), ('${CAJERA}','${M}','caj1');
      INSERT INTO identity.user_kepler_logins VALUES ('${M}','${GER}','GER1'), ('${M}','${CAJERA}','CAJ1');
      GRANT SELECT ON identity.users, identity.user_kepler_logins TO app_runtime`);
    await knex.transaction(async (t) => {
      await mig('20261028092626_pq20_interruptor_escritura_kepler.js').up(t);
      await mig('20261111093151_canon61_v_pos_cashiers.js').up(t);
      // El tipo que agrega MCP.40, cuya migración toca además las ligas de pedidos.
      await t.raw(`ALTER TABLE commercial.kepler_push_switch DROP CONSTRAINT kepler_push_switch_tipo_ck`);
      await t.raw(`ALTER TABLE commercial.kepler_push_switch ADD CONSTRAINT kepler_push_switch_tipo_ck CHECK (tipo IN ('compra','traspaso','ticket_preventa'))`);
      await t.raw(`INSERT INTO commercial.kepler_push_switch (tenant_id, sucursal, tipo, encendida) VALUES ('${M}','01','ticket_preventa',true)`);
      await mig('20261216090312_mcp64_caja_de_ruta_en_el_interruptor.js').up(t);
      await MCP71.up(t);
    });
    await knex.transaction((t) => MCP71.up(t)); // idempotente

    // ── Kepler: la tabla, y el permiso con el archivo que correrá el PM.
    const texto = new Set([1, 6, 7, 8, 10, 11, 12, 13]);
    const tipo = (i: number) => {
      if (i === 5) return `timestamp NOT NULL DEFAULT '1800-01-01'`;
      return texto.has(i) ? `varchar(30) NOT NULL DEFAULT ''` : 'numeric NOT NULL DEFAULT 0';
    };
    const columnas = Array.from({ length: 49 }, (_, i) => `c${i + 1} ${tipo(i + 1)}`).join(', ');
    await knex.raw(`CREATE TABLE md.kdpv_folio_caja (${columnas}, PRIMARY KEY (c1, c2, c3)); GRANT USAGE ON SCHEMA md TO kepler_push`);
    await knex.raw(readFileSync(ruta(RAIZ, 'ops/prod/kepler-grants/mcp71_apertura_caja.sql'), 'utf8').replace(/--.*$/gm, ''));

    const k = new globalThis.URL(u.href);
    k.searchParams.set('options', '-c role=kepler_push');
    w = new Escritor({ KEPLER_APERTURA_CAJA_ESCRITURA: 'encendida', KEPLER_PUSH_URL_01: k.href });
    svc = new CajaRutaService(
      { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => comoApp(M, fn) } as never,
      { requireTenantId: () => M, get: () => ({ userId: usuario }) } as never,
      {
        readParam: async () => alcance,
        assertCanWrite: async (_d: string, s: string) => { if (alcance && !alcance.includes(s)) throw new Error('fuera de alcance'); },
      } as never,
      w,
    );
  }, 60_000);

  afterAll(async () => {
    await w?.onModuleDestroy();
    await knex?.destroy();
    await admin?.query(`DROP DATABASE IF EXISTS ${nombre} WITH (FORCE)`).catch(() => undefined);
    await admin?.end();
  });

  beforeEach(async () => {
    usuario = GER;
    alcance = null;
    w.falla = null;
    w.muda = false;
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-17T13:01:09Z') });
    await knex.raw(`TRUNCATE commercial.presale_register_openings; TRUNCATE md.kdpv_folio_caja;
      INSERT INTO md.kdpv_folio_caja (c1,c2,c3,c4,c5,c6,c7,c8,c13,c46,c47) VALUES
        ('01',4,151,0,'2026-12-15','07:00:00','GER1','CAJ2','01',40000,50000),
        ('01',4,152,0,'2026-12-16','07:02:11','GER1','CAJ1','01',50000,60000),
        ('01',5,900,1,'2026-12-17','07:00:00','GER1','CAJ2','01',0,0);
      UPDATE commercial.kepler_push_switch SET encendida = true, tope_dia = 2, fondo = 500 WHERE tipo = 'apertura_caja_ruta' AND sucursal = '01'`);
  });
  afterEach(() => { vi.useRealTimers(); });

  it('la migración deja las sucursales APAGADAS, con $500 y tope 2', async () => {
    const { rows } = await knex.raw(`SELECT sucursal, encendida, tope_dia, fondo::float8 f FROM commercial.kepler_push_switch
      WHERE tipo = 'apertura_caja_ruta' AND sucursal <> '01' ORDER BY 1`);
    expect(rows).toEqual(['02', '04', '05', '07', '08'].map((sucursal) => ({ sucursal, encendida: false, tope_dia: 2, f: 500 })));
  });

  it('el estado propone la cajera y los límites del turno anterior, con las recientes primero', async () => {
    alcance = ['01'];
    const s = await svc.estado({});
    expect(s).toMatchObject({ branch: '01', register: 4, state: 'cerrada', opening: null, can_open: true, reasons: [] });
    expect(s.proposal).toMatchObject({ cashier_code: 'CAJ1', shift: '01', fund: 500, cash_warn: 50000, cash_max: 60000 });
    expect(s.proposal?.cashiers.map((c) => [c.code, c.recent])).toEqual([['CAJ1', true], ['CAJ2', true], ['GER2', false], ['GER1', false]]);
  });

  it('⭐ abre UN turno con las 11 columnas, a nombre de la cajera, y anota el fondo en la Suite', async () => {
    alcance = ['01'];
    expect(await svc.abrir(pido())).toEqual({ status: 'abierta', branch: '01', register: 4, opening: 153, cashier_code: 'CAJ1', opened_at: '07:01:09' });
    const filas = await enKepler();
    expect(filas).toHaveLength(3);
    expect(filas[2]).toMatchObject({
      c1: '01', c2: '4', c3: '153', c4: '1', c6: '07:01:09', c7: 'GER1', c8: 'CAJ1', c9: '0', c13: '01', c46: '50000', c47: '60000', c49: '0',
    });
    expect((await libro())[0]).toMatchObject({
      status: 'abierta', kepler_opening: 153, opener_code: 'GER1', cashier_code: 'CAJ1', fund: '500.00', created_by: GER, updated_by: GER,
    });
    expect(await svc.estado({})).toMatchObject({ state: 'abierta_hoy', can_open: false, proposal: null, opening: { number: 153, cashier_name: 'CAJERA UNO' } });
  });

  it('la misma confirmación repetida contesta lo mismo; otra confirmación no abre otra', async () => {
    const p = pido();
    const a = await svc.abrir(p);
    expect(await svc.abrir(p)).toEqual(a);
    expect(motivos(await svc.abrir(pido()))).toMatch(/ya está abierta hoy con la apertura 153/);
    expect(await enKepler()).toHaveLength(3);
  });

  it('⭐ ocho a la vez: un solo turno', async () => {
    const r = await Promise.all(Array.from({ length: 8 }, () => svc.abrir(pido())));
    expect(r.filter((x) => x.status === 'abierta')).toHaveLength(1);
    expect((await enKepler()).filter((f) => f['c4'] === '1')).toHaveLength(1);
  });

  it('dos escritores que se saltan el libro tampoco abren dos', async () => {
    const r = await Promise.all([w.abrir(ENTREGA), w.abrir(ENTREGA)]);
    expect(r.map((x) => x.estado).sort()).toEqual(['abierta', 'ya_estaba']);
  });

  it('la de otro día sin corte frena, aunque no sea el último turno', async () => {
    await knex.raw(`UPDATE md.kdpv_folio_caja SET c4 = 1 WHERE c2 = 4 AND c3 = 151`);
    expect(motivos(await svc.abrir(pido()))).toMatch(/sin corte la apertura 151 del 15\/12\/2026/);
    expect(await w.abrir(ENTREGA)).toMatchObject({ estado: 'rechazada' });
    expect(await enKepler()).toHaveLength(2);
  });

  it('después del corte se abre el segundo turno del día; el tercero topa', async () => {
    for (const numero of [153, 154]) {
      expect(await svc.abrir(pido())).toMatchObject({ status: 'abierta', opening: numero });
      await knex.raw('UPDATE md.kdpv_folio_caja SET c4 = 0 WHERE c2 = 4');
      alcance = ['01'];
      if (numero === 153) expect((await svc.estado({})).proposal?.shift).toBeNull();
    }
    expect(motivos(await svc.abrir(pido()))).toMatch(/tope del día/);
  });

  it('apagada no abre ni con la petición directa', async () => {
    await knex.raw(`UPDATE commercial.kepler_push_switch SET encendida = false WHERE tipo = 'apertura_caja_ruta'`);
    expect(motivos(await svc.abrir(pido()))).toMatch(/se abre en Kepler, como siempre/);
    expect(await libro()).toHaveLength(0);
  });

  it('la clave que ya es de otra persona no se presta por llamarse igual', async () => {
    await knex.raw(`INSERT INTO identity.user_kepler_logins VALUES ('${M}','${GER}','GER2')`);
    try {
      usuario = PORNOMBRE;
      expect(motivos(await svc.abrir(pido()))).toMatch(/no está ligado/);
    } finally {
      await knex.raw(`DELETE FROM identity.user_kepler_logins WHERE kepler_login = 'GER2'`);
    }
  });

  it('quién abre: la liga, o el usuario que es su clave; una cajera no, aunque tenga el permiso', async () => {
    usuario = CAJERA;
    expect(motivos(await svc.abrir(pido()))).toMatch(/no está ligado/);
    usuario = PORNOMBRE;
    expect(await svc.abrir(pido())).toMatchObject({ status: 'abierta' });
    expect((await enKepler())[2]['c7']).toBe('GER2');
  });

  it('una cajera de otra sucursal o un fondo distinto del registrado no pasan', async () => {
    expect(motivos(await svc.abrir(pido({ cashier_code: 'CAJ9' })))).toMatch(/Elige a la cajera/);
    expect(motivos(await svc.abrir(pido({ fund: 300 })))).toMatch(/fondo/);
    expect(await enKepler()).toHaveLength(2);
  });

  it('fuera de su alcance no pasa; sin ruta registrada, se dice', async () => {
    alcance = ['02'];
    await expect(svc.abrir(pido())).rejects.toThrow('fuera de alcance');
    expect((await svc.estado({})).reasons[0]).toMatch(/no tiene registrada/);
    alcance = null;
    expect(await svc.estado({})).toMatchObject({ branch: null, branches: ['01', '05', '07'], reasons: ['Elige la sucursal'], can_open: false });
  });

  it('se corta ANTES de guardar: se pregunta, no existe, y se puede volver a intentar', async () => {
    w.falla = 'antes';
    expect(motivos(await svc.abrir(pido()))).toMatch(/no guardó la apertura/);
    expect(await svc.abrir(pido())).toMatchObject({ status: 'abierta', opening: 153 });
  });

  it('se corta DESPUÉS de guardar: se pregunta y se dice abierta', async () => {
    w.falla = 'despues';
    expect(await svc.abrir(pido())).toMatchObject({ status: 'abierta', opening: 153 });
  });

  it('⭐ se corta y Kepler no contesta: queda en duda, y el siguiente intento la aclara sin abrir otra', async () => {
    w.falla = 'despues_y_muda';
    const p = pido();
    expect(await svc.abrir(p)).toMatchObject({ status: 'en_duda' });
    expect(await svc.abrir(pido())).toMatchObject({ status: 'en_duda' });
    w.muda = false;
    expect(await svc.abrir(p)).toMatchObject({ status: 'abierta', opening: 153 });
    expect((await libro()).map((l) => [l['status'], l['fund']])).toEqual([['abierta', '500.00']]);
    expect(await enKepler()).toHaveLength(3);
  });

  it('el proceso se cayó con la anotación a medias: al minuto se aclara y se abre', async () => {
    await knex.raw(`INSERT INTO commercial.presale_register_openings
      (tenant_id, sucursal, caja, business_date, request_id, status, kepler_opening, opener_code, cashier_code, shift, fund, cash_warn, cash_max, created_by, created_at)
      VALUES ('${M}','01',4,'2026-12-17','${uuid()}','escribiendo',153,'GER1','CAJ1','01',500,0,0,'${GER}', now() - interval '5 seconds')`);
    const enCurso = await svc.abrir(pido());
    expect(enCurso.status).toBe('en_duda'); // puede terminar abierta: no se dice que no se abrió
    expect(motivos(enCurso)).toMatch(/ya se está abriendo/);
    await knex.raw(`UPDATE commercial.presale_register_openings SET created_at = now() - interval '2 minutes'`);
    expect(await svc.abrir(pido())).toMatchObject({ status: 'abierta', opening: 153 });
    expect((await libro()).map((l) => l['status'])).toEqual(['rechazada', 'abierta']);
  });

  it('⭐ a medias, y la encargada la abrió en Kepler con la misma cajera: no se anota como nuestra', async () => {
    await knex.raw(`INSERT INTO commercial.presale_register_openings
      (tenant_id, sucursal, caja, business_date, request_id, status, kepler_opening, kepler_opened_at, opener_code, cashier_code, shift, fund, cash_warn, cash_max, created_by, created_at)
      VALUES ('${M}','01',4,'2026-12-17','${uuid()}','escribiendo',153,'07:01:09','GER1','CAJ1','01',500,0,0,'${GER}', now() - interval '2 minutes')`);
    await knex.raw(`INSERT INTO md.kdpv_folio_caja (c1,c2,c3,c4,c5,c6,c7,c8,c13) VALUES ('01',4,153,1,'2026-12-17','07:05:40','GER1','CAJ1','01')`);
    expect(motivos(await svc.abrir(pido()))).toMatch(/ya está abierta hoy/);
    expect((await libro()).map((l) => l['status'])).toEqual(['ya_estaba']);
  });

  it('la misma confirmación, con el turno ya cortado, no contesta «abierta»', async () => {
    const p = pido();
    await svc.abrir(p);
    await knex.raw('UPDATE md.kdpv_folio_caja SET c4 = 0 WHERE c2 = 4');
    const r = await svc.abrir(p);
    expect(r.status).toBe('rechazada');
    expect(motivos(r)).toMatch(/apertura 153 .*ya tiene su corte/);
    expect(await enKepler()).toHaveLength(3);
  });

  it('la abrió Kepler con otra cajera en ese instante: el libro guarda quién quedó', async () => {
    const estado = w.estado.bind(w);
    vi.spyOn(w, 'estado').mockImplementationOnce(async (s, c) => {
      const r = await estado(s, c);
      await knex.raw(`INSERT INTO md.kdpv_folio_caja (c1,c2,c3,c4,c5,c6,c7,c8,c13) VALUES ('01',4,153,1,'2026-12-17','07:01:08','GER2','CAJ2','01')`);
      return r;
    });
    const p = pido();
    expect(await svc.abrir(p)).toMatchObject({ status: 'ya_estaba', cashier_code: 'CAJ2' });
    expect(await svc.abrir(p)).toMatchObject({ status: 'ya_estaba', cashier_code: 'CAJ2' });
    expect((await libro())[0]).toMatchObject({ cashier_code: 'CAJ1', kepler_cashier_code: 'CAJ2' });
  });

  it('con uno de hoy y uno viejo abiertos, señala el viejo', async () => {
    alcance = ['01'];
    await knex.raw(`UPDATE md.kdpv_folio_caja SET c4 = 1 WHERE c2 = 4 AND c3 = 151; UPDATE md.kdpv_folio_caja SET c4 = 1, c5 = '2026-12-17' WHERE c2 = 4 AND c3 = 152`);
    expect(await svc.estado({})).toMatchObject({ state: 'abierta_otro_dia', opening: { number: 151 } });
  });

  it('sin el permiso de insertar en Kepler: no abre y lo dice', async () => {
    await knex.raw('REVOKE INSERT ON md.kdpv_folio_caja FROM kepler_push');
    try {
      expect(motivos(await svc.abrir(pido()))).toMatch(/no dejó abrir la caja/);
    } finally {
      await knex.raw('GRANT INSERT ON md.kdpv_folio_caja TO kepler_push');
    }
  });

  it('una caja sin ningún turno no se estrena desde la Suite', async () => {
    await knex.raw('DELETE FROM md.kdpv_folio_caja WHERE c2 = 4');
    expect(motivos(await svc.abrir(pido()))).toMatch(/haz la primera en Kepler/);
  });

  it('otro tenant no ve el libro, la app no puede borrarlo y la migración no tira aperturas reales', async () => {
    await svc.abrir(pido());
    const cuenta = async (t: string) => (await comoApp(t, (x) => x.raw('SELECT 1 FROM commercial.presale_register_openings'))).rows.length;
    expect([await cuenta(OTRO), await cuenta(M)]).toEqual([0, 1]);
    await expect(comoApp(M, (x) => x.raw('DELETE FROM commercial.presale_register_openings'))).rejects.toThrow(/permission denied|permiso denegado/);
    await expect(knex.transaction((x) => MCP71.down(x))).rejects.toThrow(/no se borra/);
  });

  it('el ensayo arma el renglón completo y no deja nada', async () => {
    const k = new globalThis.URL(BASE);
    k.pathname = `/${nombre}`;
    const e = new KeplerAperturaCajaEnsayo({ KEPLER_PUSH_URL_01: k.href });
    try {
      expect(await e.abrir(ENTREGA)).toMatchObject({ estado: 'abierta' });
      expect(Object.keys(e.renglon ?? {})).toHaveLength(49);
      expect(e.renglon).toMatchObject({ c3: '153', c8: 'CAJ1' });
      expect(await enKepler()).toHaveLength(2);
    } finally {
      await e.onModuleDestroy();
    }
  });

  it('la migración se deshace entera si nadie ha abierto', async () => {
    const hay = async () => (await knex.raw(`SELECT to_regclass('commercial.presale_register_openings') IS NOT NULL AS ok`)).rows[0].ok;
    await knex.transaction((t) => MCP71.down(t));
    expect(await hay()).toBe(false);
    await knex.transaction((t) => MCP71.up(t));
    expect(await hay()).toBe(true);
  });
});
