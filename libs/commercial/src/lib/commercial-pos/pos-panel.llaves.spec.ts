import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { ANY_PERMISSIONS_KEY, Permission, PERMISSIONS_KEY } from '@megadulces/platform-core';
import { PosPanelController, PosPanelService, enteroDe, filtroDeTickets } from './pos-panel.controller';
import * as panel from './pos-panel';

/** `[PDV.PV]` DM — quién ve «Punto de venta», con qué alcance y con qué filtros. La lectura la prueba `pos-panel.it.spec.ts`. */
vi.mock('./pos-panel', () => ({
  detalleDeTicket: vi.fn(async () => null), detalleDeTurno: vi.fn(async () => null), resumenDelPanel: vi.fn(async () => ({})), soloHaySimulacion: vi.fn(async () => true), sucursalesConCaja: vi.fn(async () => ['04']),
  ticketsDelPanel: vi.fn(async () => ({})), turnosDelPanel: vi.fn(async () => ({})), ultimoRecibido: vi.fn(async () => null), ventasDelPanel: vi.fn(async () => ({})),
}));

const T = '00000000-0000-0000-0000-00000000d01c';
const PEDIDO = { desde: '2026-12-15', hasta: '2026-12-15', sucs: null, alcance: null };
const servicio = (username?: string) => new PosPanelService(
  { run: async (_t: string, f: (trx: unknown) => unknown) => f({}) } as never, { requireTenantId: () => T, get: () => ({ username }) } as never);
/** El alcance de quien pregunta es 04 y 05: pedir la 01 no la da. */
const scope = { readParam: vi.fn(async (q: Record<string, unknown>) => (q['warehouse'] ? [q['warehouse']].filter((s) => ['04', '05'].includes(s as string)) : ['04', '05'])) };

describe('[PDV.PV] Punto de venta — llave, alcance y filtros', () => {
  it('todos sus endpoints piden sólo STORE_POS_PANEL_VER', () => {
    const metodos = ['resumen', 'tickets', 'ticket', 'turnos', 'turno', 'ventas'] as const;
    for (const m of metodos) {
      expect(Reflect.getMetadata(PERMISSIONS_KEY, PosPanelController.prototype[m] as object), m).toEqual([Permission.STORE_POS_PANEL_VER]);
      expect(Reflect.getMetadata(ANY_PERMISSIONS_KEY, PosPanelController.prototype[m] as object), m).toBeUndefined();
    }
    // Un endpoint nuevo sin llave no pasa inadvertido.
    const conRuta = Object.getOwnPropertyNames(PosPanelController.prototype).filter((k) => Reflect.hasMetadata('path', (PosPanelController.prototype as never)[k]) && k !== 'constructor');
    expect(conRuta.sort()).toEqual([...metodos].sort());
  });

  it('cada lectura va recortada al alcance, y el selector sale del alcance entero', async () => {
    const c = new PosPanelController(servicio('ana'), scope as never);
    await c.resumen({ warehouse: '04', from: '2026-12-15' });
    const [, f] = vi.mocked(panel.resumenDelPanel).mock.calls[0];
    expect(f).toEqual({ tenantId: T, yo: 'ANA', desde: '2026-12-15', hasta: '2026-12-15', sucs: ['04'], practica: true });
    expect(vi.mocked(panel.sucursalesConCaja).mock.calls[0][2]).toEqual(['04', '05']);
    await c.tickets({ warehouse: '01' });
    expect(vi.mocked(panel.ticketsDelPanel).mock.calls[0][1].sucs).toEqual([]);
    await expect(c.ticket(T, 'T1')).rejects.toThrow(NotFoundException);
    expect(vi.mocked(panel.detalleDeTicket).mock.calls[0][1].sucs).toEqual(['04', '05']);
    await expect(c.turno(T, 3)).rejects.toThrow(NotFoundException);
    expect(vi.mocked(panel.detalleDeTurno).mock.calls[0][1]).toMatchObject({ sucs: ['04', '05'], yo: 'ANA' });
  });

  it('NEGATIVA: sin saber quién pregunta no se lee nada, porque no se podría tapar su propio turno', async () => {
    await expect(servicio(undefined).ventas(PEDIDO)).rejects.toThrow(ForbiddenException);
    expect(panel.ventasDelPanel).not.toHaveBeenCalled();
  });

  it('sin libro, la edad es desconocida, no fresca', async () => {
    const r = await servicio('ana').ventas(PEDIDO);
    expect([r.freshness.status, r.practica]).toEqual(['unknown', true]);
  });

  it('filtros de tickets: los buenos pasan y uno raro es 400, no una lista sin filtrar', () => {
    expect(filtroDeTickets({})).toEqual({ q: undefined, producto: undefined, forma: undefined, estado: undefined, hora: undefined, offset: 0 });
    expect(filtroDeTickets({ q: 'mazapán', product: '222', method: 'tarjeta_debito', status: 'no_vendido', hour: '0', offset: '50' }))
      .toEqual({ q: 'mazapán', producto: '222', forma: 'tarjeta_debito', estado: 'no_vendido', hora: 0, offset: 50 });
    for (const malo of [{ status: 'vendido' }, { method: "x' OR 1=1" }, { hour: '24' }, { hour: '-1' }, { offset: '1.5' }, { q: 'x'.repeat(81) }, { q: ['a', 'b'] }]) {
      expect(() => filtroDeTickets(malo), JSON.stringify(malo)).toThrow(BadRequestException);
    }
    expect(enteroDe('', 'x', 5)).toBeUndefined();
  });
});
