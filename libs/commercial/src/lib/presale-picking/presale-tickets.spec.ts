import 'reflect-metadata';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { NotFoundException } from '@nestjs/common';
import { Permission, RequireAuthGuard, RolesGuard } from '@megadulces/platform-core';
import { folioDeTicketKepler } from '@megadulces/contracts';
import { PresaleTicketsController } from './presale-tickets.controller';
import { PresaleTicketsService } from './presale-tickets.service';

/** `[MCP.94]` Sin base: la clave que pide, el recorte de sucursal antes de consultar y qué contesta cada caso. */
const LIGA = {
  folio_digital: '01UD1004-0004013', sucursal: '01', cobrado_aqui: true, linked_at: new Date('2026-12-30T17:00:00Z'), dia_liga: '2026-12-30',
  payment_method: 'cash', code: 'PD-2026-00138', customer_name: 'CLIENTE',
};
const DOC = { id: LIGA.folio_digital, fecha: '2026-12-30', lineas: [{}], cuadra: true, cascada: { total: 384.28 } };

function servicio(sucursales: string[] | null, liga: unknown = LIGA, detalle: () => Promise<unknown> = async () => DOC) {
  const filtros: unknown[][] = [];
  const qb: Record<string, unknown> = {};
  for (const m of ['join', 'leftJoin', 'whereNull', 'whereNotNull', 'select', 'where', 'whereRaw']) qb[m] = () => qb;
  qb['whereIn'] = (...a: unknown[]) => { filtros.push(a); return qb; };
  qb['first'] = async () => liga;
  const trx = Object.assign(() => qb, { raw: (s: string) => s });
  const run = vi.fn(async (f: (t: unknown) => unknown) => f(trx));
  const det = vi.fn(detalle);
  const svc = new PresaleTicketsService({ run } as never, { readParam: async () => sucursales } as never, { detalle: det } as never);
  return { svc, run, det, filtros };
}
const estado = async (p: Promise<unknown>): Promise<number> => { try { await p; return 200; } catch (e) { return (e as { getStatus?: () => number }).getStatus?.() ?? -1; } };

describe('[MCP.94] la clave', () => {
  it('las dos rutas piden PREVENTA_GUIAS_GESTIONAR con sesión, y ninguna pide Tickets de venta', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, PresaleTicketsController)).toEqual([RequireAuthGuard, RolesGuard]);
    for (const m of ['list', 'one'] as const) {
      const f = PresaleTicketsController.prototype[m];
      const claves = Reflect.getMetadataKeys(f).flatMap((k) => Reflect.getMetadata(k, f)).filter((v) => Object.values(Permission).includes(v));
      expect(claves).toEqual([Permission.PREVENTA_GUIAS_GESTIONAR]);
    }
  });
});

describe('[MCP.94] el ticket para imprimir', () => {
  it('⭐ recorta por la sucursal de quien pregunta y pide el detalle sólo de la suya', async () => {
    const { svc, det, filtros } = servicio(['01']);
    const r = await svc.one('01ud1004-0004013');
    expect(filtros).toEqual([['d.sucursal', ['01']]]);
    expect(det).toHaveBeenCalledWith('01UD1004-0004013', ['01']);
    expect(r.document).toBe(DOC);
    expect(r.row).toEqual({
      ticket: '01UD1004-0004013', order_code: 'PD-2026-00138', customer_name: 'CLIENTE', branch: '01', date: '2026-12-30',
      charged_at: '2026-12-30T17:00:00.000Z', total_with_taxes: 384.28, payment_method: 'cash',
    });
  });
  it('⛔ inexistente, de mostrador o de otra sucursal: 404, y no se lee el documento', async () => {
    const { svc, det } = servicio(['01'], null);
    expect(await estado(svc.one('02UD1001-0000001'))).toBe(404);
    expect(det).not.toHaveBeenCalled();
  });
  it('sin sucursal 403, y lo que no es un folio de ticket 400, sin tocar la base', async () => {
    const a = servicio([]);
    expect(await estado(a.svc.one('01UD1004-0004013'))).toBe(403);
    expect(await estado(a.svc.one('PD-2026-00138'))).toBe(400);
    expect(a.run).not.toHaveBeenCalled();
  });
  it('sin llegar de Kepler, sin renglones o sin cuadrar: 409 con qué hacer, nunca un papel a medias', async () => {
    expect(await estado(servicio(null, LIGA, async () => { throw new NotFoundException(); }).svc.one(LIGA.folio_digital))).toBe(409);
    await expect(servicio(null, LIGA, async () => ({ ...DOC, lineas: [] })).svc.one(LIGA.folio_digital)).rejects.toThrow(/todavía no llega/);
    await expect(servicio(null, LIGA, async () => ({ ...DOC, cuadra: false })).svc.one(LIGA.folio_digital)).rejects.toThrow(/Reimprímelo en Kepler/);
    await expect(servicio(null, LIGA, async () => { throw new Error('base caída'); }).svc.one(LIGA.folio_digital)).rejects.toThrow('base caída');
  });
});

describe('[MCP.94] la lista', () => {
  it('sin sucursal: vacía y declarada, sin consultar', async () => {
    const { svc, run } = servicio([]);
    expect(await svc.list({})).toMatchObject({ scope: 'ninguno', data: [] });
    expect(run).not.toHaveBeenCalled();
  });
  it('una fecha que no existe o una letra suelta: 400', async () => {
    expect(await estado(servicio(['01']).svc.list({ date: '2026-02-31' }))).toBe(400);
    expect(await estado(servicio(['01']).svc.list({ q: 'a' }))).toBe(400);
  });
});

it('[MCP.94] el folio de un ticket, como lo lea el lector', () => {
  for (const t of ['01UD1004-0004013', '01ud10040004013', "01UD1004'0004013", ' 01UD1004-4013 ']) expect(folioDeTicketKepler(t)).toBe('01UD1004-0004013');
  for (const t of ['', null, '0004013', 'PD-2026-00138', '01UD1004-', '01UD1004-00040131']) expect(folioDeTicketKepler(t)).toBeNull();
});
