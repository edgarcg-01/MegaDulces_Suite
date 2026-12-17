/**
 * `[MCP.64]` Cobrar en Kepler en la sucursal que Edgar abra: la compuerta lee la caja y el encendido de la sucursal, y la
 * cuenta de ventas sale del grupo del cliente en el Kepler de ESA sucursal. Puro y con un Kepler simulado (en el CI no hay
 * ERP): que el SQL corra contra el Kepler real lo mide el ensayo con ROLLBACK (`ops/prod/ensayo-ticket-preventa`).
 */
import type { PoolClient } from 'pg';
import { CATALOGO_UD12_MEDIDO } from '@megadulces/platform-core';

import { KeplerTicketPreventaSinkAdapter } from './kepler-ticket-preventa-sink.adapter';
import { motivosParaCobrar, type EstadoParaCobrar } from './ticket-kepler.compuerta';

const enLa = (sucursal: string, caja: number | null, cambios: Partial<EstadoParaCobrar> = {}): EstadoParaCobrar => ({
  pedido: { folio: 'PD-2026-02937', estado: 'confirmed', sucursal, revisadoEn: '2026-12-16T18:00:00Z' },
  ligado: null, marcaEnKepler: null, clienteKepler: '10551', vendedorKepler: '3V001',
  caja: { numero: caja, apertura: 12, abierta: true, abiertaEl: '2026-12-16' },
  hoy: '2026-12-16', granelSinPeso: [],
  interruptor: { encendida: true, tope: 1, escritosHoy: 0 }, configuracion: { encendida: true, motivos: [] }, ...cambios,
});

describe('[MCP.64] la compuerta, por sucursal', () => {
  it.each([['01', 4], ['05', 2], ['07', 4]] as const)('la %s encendida con su caja %i: se puede cobrar', (s, c) => {
    expect(motivosParaCobrar(enLa(s, c))).toEqual([]);
  });

  it('apagada: dice que se cobre en Kepler como siempre, y nada de la caja ni de la conexión', () => {
    const e = enLa('05', 2, {
      interruptor: { encendida: false, tope: 1, escritosHoy: 0 },
      caja: { numero: 2, apertura: null, abierta: false, abiertaEl: null, sinRespuesta: true },
      configuracion: { encendida: false, motivos: ['Falta KEPLER_PUSH_URL_05'] },
    });
    expect(motivosParaCobrar(e)).toEqual(['La escritura de tickets está apagada en la 05: cobra en Kepler como siempre y liga el ticket en Pedidos › Preventa']);
  });

  it('una sucursal que nadie registró (sin renglón) tampoco cobra', () => {
    expect(motivosParaCobrar(enLa('02', null, { interruptor: null })).join()).toMatch(/está apagada en la 02/);
  });

  it('encendida por error sin su caja: no cobra y dice qué falta', () => {
    expect(motivosParaCobrar(enLa('08', null))).toEqual(['La 08 no tiene registrada la caja de su ruta vecinal: avisa a Sistemas para que la registre']);
  });

  it('si no se sabe a qué cuenta va el cliente, frena antes de intentar', () => {
    expect(motivosParaCobrar(enLa('05', 2, { motivoCuenta: 'sin cuenta' }))).toEqual(['sin cuenta']);
  });
});

/** Un Kepler que contesta sólo lo de la cuenta de ventas. */
type Ficha = { grupo: string | null; cuentas: string[] | null };
class ConKepler extends KeplerTicketPreventaSinkAdapter {
  historiaPedida = 0;
  constructor(private readonly historia: string[] = []) { super(); }
  protected override async historiaDeCuentas(): Promise<string[]> { this.historiaPedida++; return this.historia; }
  cuenta(sucursal: string, puedeLeer: boolean, fichas: Ficha[]) {
    const c = { query: async (q: string) => ({ rows: /has_table_privilege/.test(q) ? [{ ok: puedeLeer }] : fichas }) } as unknown as PoolClient;
    return this.cuentaDelCliente(c, sucursal, '10551', { ...CATALOGO_UD12_MEDIDO });
  }
}

describe('[MCP.64] la cuenta de ventas, del grupo del cliente', () => {
  it.each(['05', '07'])('en la %s: la de su grupo, sin mirar la historia', async (s) => {
    const k = new ConKepler(['401-001']);
    expect(await k.cuenta(s, true, [{ grupo: '3VR01', cuentas: ['401-003'] }])).toEqual({ ok: true, cuenta: '401-003' });
    expect(k.historiaPedida).toBe(0);
  });

  it('cliente sin grupo: la del catálogo de la UD1201', async () => {
    expect(await new ConKepler().cuenta('05', true, [{ grupo: '', cuentas: null }])).toEqual({ ok: true, cuenta: '401-001' });
  });

  it.each<[string, Ficha[], RegExp]>([
    ['el grupo no está en el catálogo', [{ grupo: '3VR01', cuentas: null }], /no está en el catálogo de grupos/],
    ['el grupo está dos veces', [{ grupo: '3VR01', cuentas: ['401-003', '401-004'] }], /dos veces/],
    ['el grupo trae algo que no es cuenta', [{ grupo: '3VR01', cuentas: ['VENTAS'] }], /no trae una cuenta de ventas válida/],
    ['el cliente no existe', [], /no tiene al cliente/],
    ['dos fichas con cuentas distintas', [{ grupo: 'A', cuentas: ['401-003'] }, { grupo: 'B', cuentas: ['401-004'] }], /cuentas de ventas distintas/],
  ])('❌ %s: no se escribe', async (_n, fichas, motivo) => {
    const r = await new ConKepler().cuenta('05', true, fichas);
    expect(r.ok ? '' : r.motivo).toMatch(motivo);
  });

  it('dos fichas del cliente que dicen la misma cuenta sí pasan', async () => {
    const f = { grupo: 'A', cuentas: ['401-003'] };
    expect(await new ConKepler().cuenta('05', true, [f, f])).toEqual({ ok: true, cuenta: '401-003' });
  });

  it.each([true, false])('⛔ la 01, que ya cobra en vivo, sigue igual que hoy aunque pueda leer el catálogo de grupos (%s)', async (puede) => {
    const grupo = [{ grupo: '3VR01', cuentas: ['401-003'] }];
    expect(await new ConKepler([]).cuenta('01', puede, grupo)).toEqual({ ok: true, cuenta: '401-004' });
    expect(await new ConKepler(['401-001']).cuenta('01', puede, grupo)).toEqual({ ok: true, cuenta: '401-001' });
    // Un grupo que en la 05 no dejaría cobrar, en la 01 tampoco frena.
    expect((await new ConKepler([]).cuenta('01', puede, [{ grupo: '3VR01', cuentas: null }])).ok).toBe(true);
  });

  it('⛔ sin permiso de leer el catálogo, la 05 NO usa la cuenta de la 01', async () => {
    const k = new ConKepler([]);
    const r = await k.cuenta('05', false, []);
    expect(r.ok ? '' : r.motivo).toMatch(/falta un permiso/);
    expect(k.historiaPedida).toBe(0);
  });
});
