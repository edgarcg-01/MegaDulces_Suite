import * as path from 'node:path';
import knexLib, { type Knex } from 'knex';
import { BLOQUES_TICKETS } from '@megadulces/contracts';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { todayMx } from '@megadulces/platform-core';

import { TicketsSinFacturaService } from './tickets-sin-factura.service';
import { armarTicketsConNombre } from './tickets-con-nombre';
import {
  SQL_FACTURAS_DE_LOS_TICKETS, SQL_TICKETS_CON_NOMBRE_SIN_FACTURA, SQL_TICKETS_SIN_FACTURA, armarTicketsSinFactura, llaveTicket,
  parametrosFacturasDeLosTickets, parametrosTicketsSinFactura, resumirTicketsSinFactura, type ReferenciaCruda, type TicketSinFactura, type TicketSinFacturaCrudo,
} from './tickets-sin-factura';
import type { TicketConNombreCrudo } from './tickets-con-nombre';
import { leerTicketsPendientes } from './tickets-sin-factura.lectura';

/**
 * `[CSU.35b]` **La lectura rápida trae lo mismo que el SQL de siempre, contra un Postgres real** (con el rol de la app y RLS).
 * El testigo es el SQL anterior, sin tocar (`SQL_TICKETS_SIN_FACTURA`, `SQL_TICKETS_CON_NOMBRE_SIN_FACTURA`,
 * `SQL_FACTURAS_DE_LOS_TICKETS`), y además cada caso trae escrita a mano la clase que le toca.
 *
 * ⛔ Sólo corre con `CSU_TEST_DB_URL` (un superusuario de una base de PRUEBA con `commercial.kepler_push_switch` y la bitácora
 * de CSU.41). Todo va en una transacción que se revierte: el `kepler_ods` que haya se aparta y se arma uno mínimo.
 */
const URL_PRUEBA = process.env.CSU_TEST_DB_URL ?? '';
const PROD = '7688376744939610156';
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const ROLLBACK = new Error('rollback a propósito');
const MIG = path.resolve(__dirname, '../../../../../database/migrations-newdb');
const migracion = (archivo: string): { up: (k: Knex) => Promise<void> } => require(path.join(MIG, archivo));
const HOY = todayMx();
const hace = (n: number): string => { const d = new Date(`${HOY}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };

/** La apertura del turno: una por día, para que dos días seguidos no compartan corte. */
const apertura = (c: { dias: number; sinCorte?: true }): string => String((c.sinCorte ? 900 : 100) + c.dias);

const TABLAS = `
  CREATE TABLE kepler_ods.kdm1 (sucursal text, c1 text, c2 text, c3 text, c4 numeric, c5 numeric, c6 text, c9 timestamp, c10 text, c14 numeric, c15 numeric,
    c16 numeric, c32 text, c36 text, c37 numeric, c38 numeric, c39 text, c42 numeric, c43 text, c80 text, c83 text, c84 text, c85 text, c86 text, c87 text, c88 text);
  CREATE TABLE kepler_ods.kdm2 (sucursal text, c1 text, c2 text, c3 text, c4 numeric, c5 numeric, c6 text, c7 numeric, c8 text, c9 numeric, c13 numeric,
    c19 text, c20 numeric, c21 numeric, c22 text, c23 numeric, c24 numeric);
  CREATE TABLE kepler_ods.kdii (sucursal text, c1 text, c77 text);
  CREATE TABLE kepler_ods.kdue (sucursal text, c1 text, c2 text, c4 numeric, c5 numeric, c6 text, c7 timestamp, c16 text, c29 text);
  CREATE TABLE kepler_ods.kdpv_folio_caja (sucursal text, c1 text, c2 text, c3 text, c4 text, c5 timestamp, c10 timestamp);
  CREATE TABLE kepler_ods.kdud (sucursal text, c2 text, c3 text, c10 text, c13 text);
  CREATE TABLE kepler_ods.kduj (sucursal text, c1 text, c3 text);
  CREATE TABLE kepler_ods.kdmm (sucursal text, c1 text, c2 text, c3 numeric, c4 numeric, c7 text, c19 text, c20 text, c21 text, c22 text);`;

/** Cada ticket: caja 3, dos renglones de P1 y P2 salvo lo que diga, el turno de su día (cerrado con su corte) y la clase que le toca. */
const CASOS: { s: string; folio: string; dias: number; cliente?: string; sinCorte?: true; productos?: string[]; clase: string }[] = [
  { s: '01', folio: '0000001', dias: 0, clase: 'convertible' },
  { s: '01', folio: '0000002', dias: 1, clase: 'ya_facturado' }, //              sus dos renglones, en una global
  { s: '01', folio: '0000003', dias: 1, clase: 'parcial' }, //                   un renglón, en una global
  { s: '01', folio: '0000004', dias: 3, clase: 'ya_facturado' }, //              una factura fechada 200 días ANTES que el ticket
  { s: '01', folio: '0000005', dias: 7, clase: 'convertible' }, //               su factura está cancelada
  { s: '01', folio: '0000006', dias: 8, productos: ['P1', 'P9'], clase: 'sin_costo' }, // P9 no tiene ficha
  { s: '01', folio: '0000007', dias: 31, clase: 'convertible' },
  { s: '01', folio: '0000013', dias: 31, sinCorte: true, clase: 'sin_corte' }, // mismo día y caja, otro turno, sin cerrar
  { s: '01', folio: '0000008', dias: 32, clase: 'ya_facturado' }, //             una factura no fiscal de la Suite
  { s: '01', folio: '0000009', dias: 200, clase: 'convertible' },
  { s: '01', folio: '0000010', dias: -2, clase: 'reciente' }, //                 fechado después de hoy
  { s: '08', folio: '0000001', dias: 0, clase: 'convertible' }, //               el mismo folio de la 01, en otra tienda
  { s: '08', folio: '0000011', dias: 2, cliente: 'C01', clase: 'convertible' }, // con nombre, y la 08 los ve
  { s: '01', folio: '0000012', dias: 2, cliente: 'C01', clase: 'no sale' }, //   con nombre, y la 01 no los ve
];

async function ejercer() {
  const knex = knexLib({ client: 'pg', connection: URL_PRUEBA });
  const r = { viejo: [] as TicketSinFactura[], nuevo: [] as TicketSinFactura[], porBloque: {} as Record<string, unknown[]>, completa: [] as unknown[], dia: [] as string[] };
  try {
    if ((await knex.raw('SELECT system_identifier::text AS s FROM pg_control_system()')).rows[0].s === PROD) throw new Error('CSU_TEST_DB_URL apunta a PROD: esta prueba no corre ahí');
    await knex.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
      if (!(await trx.schema.withSchema('finance').hasTable('ticket_invoice_kepler_writes'))) await migracion('20261201195541_csu41_bitacora_factura_no_fiscal.js').up(trx);
      await migracion('20261205235340_csu44_corte_confirmado_ticket_no_fiscal.js').up(trx);
      await migracion('20261211021924_csu46_tickets_con_nombre_cola_e_interruptor.js').up(trx);
      if ((await trx.raw(`SELECT 1 FROM pg_namespace WHERE nspname = 'kepler_ods'`)).rows.length) await trx.raw('ALTER SCHEMA kepler_ods RENAME TO kepler_ods_apartado');
      await trx.raw('CREATE SCHEMA kepler_ods');
      await trx.raw(TABLAS);
      const T = (tabla: string) => trx(`kepler_ods.${tabla}`);
      for (const c of CASOS) {
        await T('kdm1').insert({ sucursal: c.s, c1: c.s, c2: 'U', c3: 'D', c4: 10, c5: 3, c6: c.folio, c9: hace(c.dias), c10: c.cliente ?? 'CONTADO', c14: 1, c15: 0,
          c16: 10, c32: c.cliente ? 'ABARROTES' : null, c42: 10, c43: 'A', c80: apertura(c), c83: '10', c84: '0', c85: '0', c86: '0', c87: '0', c88: '0' });
        await T('kdm2').insert((c.productos ?? ['P1', 'P2']).map((p, i) => ({ sucursal: c.s, c1: c.s, c2: 'U', c3: 'D', c4: 10, c5: 3, c6: c.folio, c7: i + 1, c8: p, c9: 1, c13: 5, c24: 1 })));
      }
      await T('kdii').insert(['01', '08'].flatMap((s) => [{ sucursal: s, c1: 'P1', c77: '2.5' }, { sucursal: s, c1: 'P2', c77: '3' }]));
      await T('kdud').insert({ sucursal: '08', c2: 'C01', c3: 'ABARROTES DE PRUEBA', c10: 'XAXX010101000', c13: 'G1' });
      await T('kduj').insert({ sucursal: '08', c1: 'G1', c3: '401-002' });
      // Las facturas: [tipo, folio, fecha, estado, ticket, renglones del ticket que toma]
      const facturas: [number, string, number, string, string, number[]][] = [
        [6, '0000100', 1, 'N', '0000002', [1, 2]], [6, '0000101', 0, 'N', '0000003', [2]],
        [5, '0000200', 203, 'N', '0000004', [1, 2]], [5, '0000201', 7, 'C', '0000005', [1, 2]], [12, '0000300', 30, 'N', '0000008', [1, 2]],
      ];
      for (const [c4, c6, dias, c43, ticket, renglones] of facturas) {
        await T('kdm1').insert({ sucursal: '01', c1: '01', c2: 'U', c3: 'D', c4, c5: 1, c6, c9: hace(dias), c10: 'CONTADO', c43, ...(c4 === 6 ? {} : { c36: 'D', c37: 10, c38: 3, c39: ticket }) });
        await T('kdm2').insert(renglones.map((n) => ({ sucursal: '01', c1: '01', c2: 'U', c3: 'D', c4, c5: 1, c6, c7: n, c8: 'P1', c9: 1, c13: 5, c19: 'D', c20: 10, c21: 3, c22: ticket, c23: n, c24: 0 })));
      }
      // Un turno por tienda y día, y su corte (salvo el que se deja sin cerrar).
      const turnos = new Map(CASOS.map((c) => [`${c.s}|${apertura(c)}`, c]));
      let folio = 900;
      for (const c of turnos.values()) {
        const c6 = String(++folio).padStart(7, '0');
        await T('kdpv_folio_caja').insert({ sucursal: c.s, c1: c.s, c2: '3', c3: apertura(c), c4: '0', c5: hace(c.dias), c10: hace(c.dias) });
        if (c.sinCorte) continue;
        await T('kdue').insert({ sucursal: c.s, c1: c.s, c2: 'CONTADO', c4: 23, c5: 1, c6, c7: hace(c.dias), c16: `Caja 3-${apertura(c)}`, c29: 'C' });
        await T('kdm1').insert({ sucursal: c.s, c1: c.s, c2: 'U', c3: 'D', c4: 23, c5: 1, c6, c43: 'N' });
      }

      await trx('commercial.kepler_push_switch').where({ tenant_id: TENANT, tipo: 'factura_no_fiscal_con_nombre' }).del();
      await trx('commercial.kepler_push_switch').insert({ tenant_id: TENANT, sucursal: '08', tipo: 'factura_no_fiscal_con_nombre', encendida: false });
      await trx.raw('GRANT USAGE ON SCHEMA kepler_ods, commercial, finance TO app_runtime');
      await trx.raw('GRANT SELECT ON ALL TABLES IN SCHEMA kepler_ods TO app_runtime');
      await trx.raw('GRANT SELECT ON commercial.kepler_push_switch, finance.ticket_invoice_kepler_writes TO app_runtime');
      await trx.raw('SET LOCAL ROLE app_runtime');

      const consulta = async (sql: string, p: readonly unknown[]) => (await trx.raw(sql, p as never)).rows as unknown[];
      const armar = (con: TicketSinFacturaCrudo[], nom: TicketConNombreCrudo[], refs: ReferenciaCruda[]): TicketSinFactura[] =>
        [...armarTicketsSinFactura(con, refs, HOY), ...armarTicketsConNombre(nom, refs, HOY)].sort((a, b) => llaveTicket(a).localeCompare(llaveTicket(b)));
      const con = await consulta(SQL_TICKETS_SIN_FACTURA, parametrosTicketsSinFactura(['01', '08'])) as TicketSinFacturaCrudo[];
      const nom = await consulta(SQL_TICKETS_CON_NOMBRE_SIN_FACTURA, parametrosTicketsSinFactura(['08'])) as TicketConNombreCrudo[];
      r.viejo = armar(con, nom, await consulta(SQL_FACTURAS_DE_LOS_TICKETS, parametrosFacturasDeLosTickets(['01', '08'], [...con, ...nom])) as ReferenciaCruda[]);
      const n = await leerTicketsPendientes(consulta, ['01', '08'], ['08']);
      r.nuevo = armar(n.contado, n.conNombre, n.facturas);

      const servicio = new (TicketsSinFacturaService as unknown as new (...a: unknown[]) => TicketsSinFacturaService)(
        { run: <X>(_t: string, fn: (k: Knex.Transaction) => Promise<X>) => fn(trx) }, { requireTenantId: () => TENANT },
        { alcance: async () => ({ todas: true, sucursales: [] }) }, { configuracion: () => ({ encendida: false, motivos: [] }) }, {});
      for (const b of BLOQUES_TICKETS) r.porBloque[b] = (await servicio.dias({ bloque: b })).sucursales.find((s) => s.sucursal === '01')?.dias.map((d) => d.fecha) ?? [];
      r.completa = (await servicio.estado({ sucursal: '01' })).dias.map((d) => d.fecha);
      r.dia = (await servicio.dia({ sucursal: '01', fecha: hace(1) })).tickets.map((t) => t.folio).sort();
      throw ROLLBACK;
    }).catch((e) => { if (e !== ROLLBACK) throw e; });
  } finally {
    await knex.destroy();
  }
  return r;
}

let una: ReturnType<typeof ejercer> | null = null;
const ejercida = () => (una ??= ejercer());

const BASE_REAL = baseRealDisponible('la lectura rápida contra el SQL de siempre no se ejerce contra base real', '[CSU.35b]', { variable: 'CSU_TEST_DB_URL' });
describe.skipIf(!BASE_REAL.medir)('[CSU.35b] la lectura por bloques contra un Postgres real (ROLLBACK)', () => {
  it('cada ticket cae en su clase, igual con el SQL de siempre que con el nuevo, y todo lo demás del ticket también es igual', async () => {
    const r = await ejercida();
    const esperado = CASOS.filter((c) => c.clase !== 'no sale').map((c) => [llaveTicket({ sucursal: c.s, caja: 3, folio: c.folio }), c.clase]).sort();
    expect(r.nuevo.map((t) => [llaveTicket(t), t.clase]).sort()).toEqual(esperado);
    expect(r.nuevo).toEqual(r.viejo);
    // Control: cada quien trae el corte de SU turno; si no, «igual» podría ser igual de vacío.
    expect(r.nuevo.find((t) => t.folio === '0000007')?.corte).toMatchObject({ caja: 3, apertura: '131', fecha: hace(31) });
    expect(r.nuevo.find((t) => t.folio === '0000013')?.corte ?? null).toBeNull();
  }, 60_000);

  it('los cuatro bloques juntos dan los días de la sucursal, cada uno en el suyo; abrir un día trae sólo ese día', async () => {
    const r = await ejercida();
    expect(r.porBloque).toEqual({ hoy: [hace(1), hace(0)], semana: [hace(7), hace(3)], mes: [hace(31), hace(8)], antes: [hace(200), hace(32)] });
    expect([...BLOQUES_TICKETS].reverse().flatMap((b) => r.porBloque[b])).toEqual(r.completa);
    expect(r.completa).toEqual(resumirTicketsSinFactura(r.viejo.filter((t) => t.sucursal === '01'), HOY).dias.map((d) => d.fecha));
    expect(r.dia).toEqual(['0000002', '0000003']);
  }, 60_000);
});
