import 'reflect-metadata';
import { BadRequestException, ForbiddenException, NotFoundException, RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { PERMISSIONS_KEY, Permission } from '@megadulces/platform-core';

import { globalKepler, type GlobalCruda } from './factura-global';
import { FacturaGlobalController } from './factura-global.controller';
import { FacturaGlobalService } from './factura-global.service';
import { SQL_GLOBALES, SQL_XML_GLOBAL } from './factura-global.sql';

/**
 * `[CSU.GL.5]` R5a — El XML de una factura global con el permiso de la pestaña (D8, Edgar, 2026-12-17). La ruta no pide
 * `FISCAL_CFDI_VER`, así que lo que la frena es lo que entrega: sólo una global, sólo de una sucursal del alcance. Los folios
 * fiscales son inventados.
 */
const UUID = '1C170000-0000-4000-8000-000000000314';
const XML = '<cfdi:Comprobante Serie="04UD0601" Folio="0000314"/>';
const TODAS = { todas: true, sucursales: [] };
const SOLO_04 = { todas: false, sucursales: [{ codigo: '04', nombre: 'Yurécuaro' }] };

const svc = (alcance: unknown, filas: unknown[] = []) => {
  const raw = vi.fn(async () => ({ rows: filas }));
  return {
    raw, s: new FacturaGlobalService(
      { run: (_t: string, f: (trx: unknown) => unknown) => f({ raw }) } as never, { requireTenantId: () => 't' } as never, { alcance: async () => alcance } as never),
  };
};
const fila = (x: Partial<{ sucursal: string; serie: string; folio: string; xml: string | null }> = {}) =>
  ({ sucursal: '04', serie: '04UD0601', folio: '0000314', xml: XML, ...x });

describe('[CSU.GL.5] el XML de una global, con la llave de la pestaña', () => {
  it('es GET …/factura-global/:uuid/xml con FINANCE_CORTES_VER, no con FISCAL_CFDI_VER', () => {
    const m = (FacturaGlobalController.prototype as unknown as Record<string, object>)['xml'];
    expect(Reflect.getMetadata(PATH_METADATA, m)).toBe(':uuid/xml');
    expect(Reflect.getMetadata(METHOD_METADATA, m)).toBe(RequestMethod.GET);
    expect(Reflect.getMetadata(PERMISSIONS_KEY, m)).toEqual([Permission.FINANCE_CORTES_VER]);
  });

  it('entrega el XML tal cual, con el nombre de su serie y folio, y busca el folio fiscal en mayúsculas', async () => {
    const { s, raw } = svc(SOLO_04, [fila()]);
    expect(await s.xml(` ${UUID.toLowerCase()} `)).toEqual({ nombre: '04UD0601-0000314.xml', xml: XML });
    expect((raw.mock.calls as unknown as [string, unknown[]][])[0][1]).toEqual([UUID]);
  });

  it('un folio fiscal que no lo es → 400, y no lee', async () => {
    const { s, raw } = svc(TODAS, [fila()]);
    for (const u of [undefined, '', 'abc', `${UUID}0`, UUID.replace(/-/g, ''), "1C170000-0000-4000-8000-00000000031'"]) {
      await expect(s.xml(u)).rejects.toThrow(BadRequestException);
    }
    expect(raw).not.toHaveBeenCalled();
  });

  it('lo que no es una global → 404, aunque quien pregunta vea todas las sucursales', async () => {
    await expect(svc(TODAS, []).s.xml(UUID)).rejects.toThrow(NotFoundException);
  });

  it('una global de otra sucursal → 403, aunque su XML esté', async () => {
    await expect(svc(SOLO_04, [fila({ sucursal: '05', serie: '05UD0601' })]).s.xml(UUID)).rejects.toThrow(ForbiddenException);
    await expect(svc({ todas: false, sucursales: [] }, [fila()]).s.xml(UUID)).rejects.toThrow(ForbiddenException);
  });

  it('su XML todavía no llega → 404 que lo dice, no un documento vacío', async () => {
    await expect(svc(SOLO_04, [fila({ xml: null })]).s.xml(UUID)).rejects.toThrow(/todavía no llega/);
    await expect(svc(SOLO_04, [fila({ xml: '' })]).s.xml(UUID)).rejects.toThrow(NotFoundException);
  });

  it('la consulta sólo deja pasar una emitida, de ingreso, con la serie de una global, del tenant', () => {
    const q = SQL_XML_GLOBAL.replace(/\s+/g, ' ');
    for (const parte of ["c.rol = 'emitidas'", "c.tipo_comprobante = 'I'", "c.serie ~ '^0[1-9]UD0601$'", 'c.tenant_id = public.current_tenant_id()',
      'c.uuid = ?', 'left(c.serie, 2) AS sucursal']) {
      expect(q).toContain(parte);
    }
    expect(q.match(/\?/g)).toHaveLength(1);
  });
});

describe('[CSU.GL.5] con_xml: si el botón se ofrece', () => {
  const g = (x: Partial<GlobalCruda> = {}): GlobalCruda => ({
    sucursal: '04', folio: '0000314', fecha: '2026-12-16', total: '100.00', capturada: '2026-12-17', hora: '01:06', usuario: '07',
    uuid: UUID, total_cfdi: '100.00', con_tickets: true, ...x,
  });

  it('sólo con folio fiscal y XML en la Suite', () => {
    expect(globalKepler(g({ con_xml: true })).con_xml).toBe(true);
    expect(globalKepler(g({ con_xml: false })).con_xml).toBe(false);
    expect(globalKepler(g()).con_xml).toBe(false);
    expect(globalKepler(g({ uuid: null, con_xml: true })).con_xml).toBe(false);
  });

  it('el UUID, el total y el XML salen de UNA fila del CFDI, no de agregados por folio', () => {
    const q = SQL_GLOBALES.replace(/\s+/g, ' ');
    expect(q).toContain("DISTINCT ON (c.serie || '-' || btrim(c.folio))");
    expect(q).toContain('(c.xml IS NOT NULL) AS con_xml');
    expect(q).toContain('coalesce(x.con_xml, false) AS con_xml');
    expect(q).not.toMatch(/min\(c\.uuid|max\(c\.total/);
  });
});
