import { ForbiddenException, NotFoundException } from '@nestjs/common';

import { globalKepler, type GlobalCruda } from './factura-global';
import { FacturaGlobalService } from './factura-global.service';
import { SQL_GLOBALES, SQL_XML_DEL_PEDIDO, SQL_XML_GLOBAL } from './factura-global.sql';

/**
 * `[CSU.GL.5.2]` R5b — Recién timbrada desde la Suite, su XML se imprime y se baja con el que se guardó en su pedido, hasta que
 * llega el de ContPAQi; cuando llega, manda ése. Folios fiscales inventados.
 */
const UUID = '1C170000-0000-4000-8000-000000000314';
const DE_CONTPAQI = '<cfdi:Comprobante Serie="04UD0601" Folio="0000314" Origen="ContPAQi"/>';
const DEL_PEDIDO = '<?xml version="1.0" encoding="UTF-8"?><cfdi:Comprobante Serie="04UD0601" Folio="0000314" Origen="Kepler"/>';
const TODAS = { todas: true, sucursales: [] };
const SOLO_04 = { todas: false, sucursales: [{ codigo: '04', nombre: 'Yurécuaro' }] };

type Fila = { sucursal: string; serie: string; folio: string; xml: string | null };
const fila = (x: Partial<Fila> = {}): Fila => ({ sucursal: '04', serie: '04UD0601', folio: '0000314', xml: DE_CONTPAQI, ...x });

/** `cfdis`: lo que contesta `SQL_XML_GLOBAL`; `pedido`: lo que contesta `SQL_XML_DEL_PEDIDO`. */
const svc = (alcance: unknown, cfdis: Fila[], pedido: Fila[]) => {
  const raw = vi.fn(async (sql: string) => ({ rows: sql === SQL_XML_GLOBAL ? cfdis : sql === SQL_XML_DEL_PEDIDO ? pedido : [] }));
  return {
    raw, s: new FacturaGlobalService(
      { run: (_t: string, f: (trx: unknown) => unknown) => f({ raw }) } as never, { requireTenantId: () => 't' } as never, { alcance: async () => alcance } as never),
  };
};
const consultas = (raw: ReturnType<typeof svc>['raw']): string[] => (raw.mock.calls as unknown as [string, unknown[]][]).map(([q]) => (q === SQL_XML_GLOBAL ? 'cfdis' : q === SQL_XML_DEL_PEDIDO ? 'pedido' : '?'));

describe('[CSU.GL.5.2] el XML: el de ContPAQi manda; mientras no llega, el de su pedido', () => {
  it('con el de ContPAQi en la Suite, ni se pregunta por el del pedido', async () => {
    const { s, raw } = svc(SOLO_04, [fila()], [fila({ xml: DEL_PEDIDO })]);
    expect(await s.xml(UUID)).toEqual({ nombre: '04UD0601-0000314.xml', xml: DE_CONTPAQI });
    expect(consultas(raw)).toEqual(['cfdis']);
  });

  it('recién timbrada (ContPAQi todavía no la trae): la del pedido, buscada por el folio fiscal en mayúsculas', async () => {
    const { s, raw } = svc(SOLO_04, [], [fila({ xml: DEL_PEDIDO })]);
    expect(await s.xml(UUID.toLowerCase())).toEqual({ nombre: '04UD0601-0000314.xml', xml: DEL_PEDIDO });
    expect(consultas(raw)).toEqual(['cfdis', 'pedido']);
    expect((raw.mock.calls as unknown as [string, unknown[]][])[1][1]).toEqual([UUID]);
  });

  it('ContPAQi trajo la cabecera sin el XML: también la del pedido', async () => {
    expect((await svc(SOLO_04, [fila({ xml: null })], [fila({ xml: DEL_PEDIDO })]).s.xml(UUID)).xml).toBe(DEL_PEDIDO);
  });

  it('⛔ la del pedido de otra sucursal → 403, aunque su XML esté', async () => {
    await expect(svc(SOLO_04, [], [fila({ sucursal: '05', serie: '05UD0601', xml: DEL_PEDIDO })]).s.xml(UUID)).rejects.toThrow(ForbiddenException);
  });

  it('ni en ContPAQi ni en un pedido → 404 «no es una global»; con la cabecera y sin XML en ningún lado → 404 «todavía no llega»', async () => {
    await expect(svc(TODAS, [], []).s.xml(UUID)).rejects.toThrow(/no es una global/);
    await expect(svc(TODAS, [fila({ xml: null })], []).s.xml(UUID)).rejects.toThrow(/todavía no llega/);
    await expect(svc(TODAS, [fila({ xml: null })], []).s.xml(UUID)).rejects.toThrow(NotFoundException);
  });

  it('la consulta del pedido: sólo uno escrito, con su XML, del tenant, por su folio fiscal', () => {
    const q = SQL_XML_DEL_PEDIDO.replace(/\s+/g, ' ');
    for (const parte of ['FROM finance.global_invoice_kepler_writes p', 'p.tenant_id = public.current_tenant_id()', 'upper(p.kepler_uuid) = ?',
      "p.status = 'escrito'", 'p.kepler_cfdi_xml IS NOT NULL', "p.sucursal || 'UD0601' AS serie"]) {
      expect(q).toContain(parte);
    }
    expect(q.match(/\?/g)).toHaveLength(1);
  });
});

describe('[CSU.GL.5.2] el botón: se ofrece con el XML de su pedido mientras el de ContPAQi no llega', () => {
  const g = (x: Partial<GlobalCruda> = {}): GlobalCruda => ({
    sucursal: '04', folio: '0000314', fecha: '2026-12-16', total: '100.00', capturada: '2026-12-17', hora: '01:06', usuario: '07',
    uuid: null, total_cfdi: null, con_xml: false, con_tickets: true, ...x,
  });

  it('sin CFDI en la Suite y con el XML en su pedido: su folio fiscal y el botón; el total del XML sigue sin medirse', () => {
    expect(globalKepler(g({ uuid_pedido: UUID }))).toMatchObject({ uuid: UUID, con_xml: true, total_cfdi: null });
  });

  it('ya llegó el mismo CFDI sin su XML: el botón, con el del pedido', () => {
    expect(globalKepler(g({ uuid: UUID.toLowerCase(), total_cfdi: '100.00', uuid_pedido: UUID }))).toMatchObject({ uuid: UUID.toLowerCase(), con_xml: true, total_cfdi: 100 });
  });

  it('⛔ en la Suite hay otro CFDI con ese folio: manda ése, y el pedido no lo cambia', () => {
    const otro = '1C170000-0000-4000-8000-000000000999';
    expect(globalKepler(g({ uuid: otro, con_xml: false, uuid_pedido: UUID }))).toMatchObject({ uuid: otro, con_xml: false });
    expect(globalKepler(g({ uuid: otro, con_xml: true, uuid_pedido: UUID }))).toMatchObject({ uuid: otro, con_xml: true });
  });

  it('sin pedido con XML, todo igual que antes', () => {
    expect(globalKepler(g())).toMatchObject({ uuid: null, con_xml: false });
    expect(globalKepler(g({ uuid_pedido: null }))).toMatchObject({ uuid: null, con_xml: false });
  });

  it('la consulta sólo toma pedidos escritos con su XML y su UUID, sin leer el XML', () => {
    const q = SQL_GLOBALES.replace(/\s+/g, ' ');
    for (const parte of ['FROM finance.global_invoice_kepler_writes p', 'p.tenant_id = public.current_tenant_id()', "p.status = 'escrito'",
      'p.kepler_cfdi_xml IS NOT NULL AND p.kepler_uuid IS NOT NULL', 'w.uuid AS uuid_pedido', 'LEFT JOIN w ON w.sucursal = h.sucursal AND w.folio = btrim(h.c6)']) {
      expect(q).toContain(parte);
    }
    expect(q).not.toMatch(/p\.kepler_cfdi_xml AS|w\.xml|kepler_cfdi_xml,/);
  });
});
