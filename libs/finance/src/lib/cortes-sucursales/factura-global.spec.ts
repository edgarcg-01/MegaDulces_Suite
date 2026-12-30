import 'reflect-metadata';
import { BadRequestException, ForbiddenException, RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { PERMISSIONS_KEY, Permission } from '@megadulces/platform-core';

import {
  armarCajas, armarDias, decidir, estadoDelDia, ticketFacturaGlobal, type GlobalCruda, type HechosFacturaGlobal, type HechosTicketFacturaGlobal,
} from './factura-global';
import { FacturaGlobalController } from './factura-global.controller';
import { FinanceFacturaGlobalModule } from './factura-global.module';
import { FacturaGlobalService } from './factura-global.service';

/**
 * `[CSU.GL.1]` La regla de D2 y D3 (firmadas el 2026-12-14), caso por caso. Los casos salen de lo medido en prod del
 * 16-nov al 14-dic, con cifras inventadas: la devolución de caja, el ticket partido entre su factura y la global, el día con
 * dos globales, el que quedó fuera y la caja sin cerrar.
 */
const DIA = '2026-12-10';
const CORTE = JSON.stringify([{ fecha: DIA, apertura: '25', folios: 1, folio: '0000098' }]);
const h = (p: Partial<HechosFacturaGlobal> = {}): HechosFacturaGlobal => ({
  sucursal: '04', fecha: DIA, caja: 1, apertura: '25', facturado: false, devuelto: false, globales: [], tickets: 1, total: '100.00',
  cubierto: '0', tomado: '0', exceso: '0', falta: '100.00', cierres: CORTE, ...p,
});
/** Lo que entró completo en la global. */
const tomado = (p: Partial<HechosFacturaGlobal> = {}) => h({ globales: ['0000311'], tomado: p.total ?? '100.00', falta: '0', ...p });
const global = (folio: string, total = '100.00'): GlobalCruda => ({
  sucursal: '04', folio, fecha: DIA, total, capturada: '2026-12-11', hora: '16:40', usuario: '07', uuid: 'U-1', total_cfdi: null, con_tickets: true,
});

describe('[CSU.GL.1] qué ticket debe entrar (D2)', () => {
  it('el de un corte cerrado sin otra factura entra; el de una caja abierta espera', () => {
    expect(decidir(h())).toMatchObject({ fuera: null, corte_cerrado: true, de_menos: true });
    for (const cierres of [null, '[]', JSON.stringify([{ fecha: DIA, apertura: '25', folios: 0, folio: null }])]) {
      expect(decidir(h({ cierres }))).toMatchObject({ fuera: 'sin_corte', corte_cerrado: false, de_menos: false });
    }
  });
  it('el que ya tiene factura queda fuera aunque su caja siga abierta, y el devuelto lo dice', () => {
    const f = { facturado: true, cubierto: '100.00', falta: '0' };
    expect(decidir(h({ ...f, cierres: null })).fuera).toBe('facturado');
    expect(decidir(h({ ...f, devuelto: true })).fuera).toBe('devuelto');
  });
  it('si su factura cubre sólo una parte, entra el resto', () => {
    expect(decidir(h({ facturado: true, cubierto: '30.00', falta: '70.00' }))).toMatchObject({ fuera: null, de_menos: true, de_mas: false });
  });
  it('el que una global ya tomó completo no espera a su corte; si tomó una parte, sí', () => {
    expect(decidir(tomado({ cierres: null }))).toMatchObject({ fuera: null, corte_cerrado: false, de_menos: false });
    expect(decidir(tomado({ cierres: null, tomado: '40.00', falta: '60.00' })).fuera).toBe('sin_corte');
  });
  it('un centavo de redondeo no es de más ni de menos', () => {
    expect(decidir(tomado({ exceso: '0.004', falta: '0.004' }))).toMatchObject({ de_mas: false, de_menos: false });
  });
});

describe('[CSU.GL.1] el día (D3)', () => {
  const uno = (grupos: HechosFacturaGlobal[], gs = [global('0000311')]) => armarDias(grupos, gs)[0];

  it('cuadra: la global tomó lo que debía, y lo facturado aparte queda fuera', () => {
    const d = uno([tomado({ tickets: 4, total: '400.00' }), h({ facturado: true, cubierto: '100.00', falta: '0' })], [{ ...global('0000311', '400.00'), total_cfdi: '400.03' }]);
    expect(d).toMatchObject({
      estado: 'cuadra', vendidos: { tickets: 5, importe: 500 }, deben: { tickets: 4, importe: 400 }, fuera: { tickets: 1, importe: 100 },
      tomados: { tickets: 4, importe: 400 }, de_mas: { tickets: 0, importe: 0 }, de_menos: { tickets: 0, importe: 0 }, cortes: { cerrados: 1, total: 1 },
      esperan: { tickets: 0, importe: 0 }, difiere: 0,
    });
    expect(d.globales).toEqual([{ folio: '0000311', fecha: DIA, total: 400, capturada: '2026-12-11', hora: '16:40', usuario: '07', uuid: 'U-1', total_cfdi: 400.03, con_xml: false }]);
  });
  it('⛔ de más: la global tomó un ticket devuelto, que ya lo cubría su factura', () => {
    const d = uno([tomado(), tomado({ facturado: true, devuelto: true, cubierto: '100.00', exceso: '100.00' })]);
    expect(d).toMatchObject({ estado: 'de_mas', de_mas: { tickets: 1, importe: 100 }, deben: { tickets: 1, importe: 100 }, tomados: { tickets: 2, importe: 200 } });
  });
  it('⛔ el ticket partido entre su factura y la global NO está facturado dos veces', () => {
    const d = uno([tomado({ total: '1000.00', facturado: true, cubierto: '240.00', tomado: '760.00' })], [global('0000311', '760.00')]);
    expect(d).toMatchObject({
      estado: 'cuadra', deben: { tickets: 1, importe: 760 }, fuera: { tickets: 1, importe: 240 }, partidos: 1, vendidos: { tickets: 1, importe: 1000 }, tomados: { tickets: 1, importe: 760 }, de_mas: { tickets: 0 },
    });
  });
  it('de menos: debía entrar, el día ya tiene global y ninguna lo tomó', () => {
    expect(uno([tomado(), h()])).toMatchObject({ estado: 'de_menos', de_menos: { tickets: 1, importe: 100 } });
  });
  it('lo que sobra en un ticket no tapa lo que falta en otro', () => {
    const d = uno([tomado({ facturado: true, cubierto: '100.00', exceso: '100.00' }), h()]);
    expect(d).toMatchObject({ estado: 'de_mas', de_mas: { tickets: 1 }, de_menos: { tickets: 1 } });
  });
  it('sin global no falta nada: está por timbrar, o espera el corte de una caja', () => {
    expect(uno([h()], [])).toMatchObject({ estado: 'por_timbrar', de_menos: { tickets: 0, importe: 0 }, deben: { tickets: 1 }, globales: [] });
    expect(uno([h(), h({ caja: 2, apertura: '9', cierres: null })], [])).toMatchObject({
      estado: 'falta_corte', cortes: { cerrados: 1, total: 2 }, deben: { tickets: 1 }, esperan: { tickets: 1, importe: 100 }, fuera: { tickets: 0 },
    });
    expect(uno([h({ facturado: true, cubierto: '100.00', falta: '0' })], [])).toMatchObject({ estado: 'sin_venta' });
  });
  it('con global y una caja sin cerrar: lo que espera su corte no es de menos, y el día no cuadra todavía', () => {
    expect(uno([tomado(), h({ caja: 2, apertura: '9', cierres: null })])).toMatchObject({
      estado: 'falta_corte', esperan: { tickets: 1, importe: 100 }, de_menos: { tickets: 0 }, de_mas: { tickets: 0 },
    });
  });
  it('⛔ la factura que no suma lo que llevan sus tickets del día no «cuadra»; el redondeo de impuestos sí', () => {
    expect(uno([tomado()], [global('0000311', '340.00')])).toMatchObject({ estado: 'difiere', difiere: 240 });
    expect(uno([tomado()], [global('0000311', '101.00')])).toMatchObject({ estado: 'cuadra', difiere: 0 });
    expect(uno([tomado()], [global('0000311', '101.01')])).toMatchObject({ estado: 'difiere', difiere: 1.01 });
    expect(uno([tomado({ tickets: 100, total: '10000.00' })], [global('0000311', '10005.00')])).toMatchObject({ estado: 'cuadra' });
    expect(uno([tomado()], [{ ...global('0000311'), total_cfdi: '90.00' }])).toMatchObject({ estado: 'difiere', difiere: -10 });
  });
  it('⛔ una global viva de ese día cuyos renglones no han llegado: el día no dice «por timbrar»', () => {
    const suelta = { ...global('0000311'), con_tickets: false };
    expect(uno([h()], [suelta])).toMatchObject({ estado: 'difiere', difiere: 100, globales: [{ folio: '0000311' }], de_menos: { tickets: 0 } });
    expect(uno([h()], [{ ...suelta, con_tickets: true }])).toMatchObject({ estado: 'por_timbrar', globales: [] });
  });
  it('dos globales en un día salen las dos, sin repetir', () => {
    const d = uno([tomado(), tomado({ globales: ['0000312', '0000311'] }), tomado({ globales: ['0000312'] })], [global('0000311'), global('0000312')]);
    expect(d.globales.map((g) => g.folio)).toEqual(['0000311', '0000312']);
  });
  it('una global cuya cabecera no llegó se dice con su folio y sin total, no en cero', () => {
    const d = uno([tomado()], []);
    expect(d.globales[0]).toMatchObject({ folio: '0000311', total: null, total_cfdi: null });
    expect(d).toMatchObject({ difiere: null, estado: 'difiere' });
  });
  it('un renglón por sucursal y día, lo más nuevo primero; el folio de otra sucursal no se mezcla', () => {
    const ds = armarDias([tomado(), tomado({ sucursal: '05' }), h({ fecha: '2026-12-11' })], [global('0000311', '500.00'), { ...global('0000311'), sucursal: '05', total: '7.00' }]);
    expect(ds.map((d) => `${d.fecha} ${d.sucursal} ${d.globales[0]?.total ?? '-'}`)).toEqual(['2026-12-11 04 -', '2026-12-10 04 500', '2026-12-10 05 7']);
  });
  it('vendido = debe entrar + espera + ya con factura, en centavos; y en tickets, menos los que están en los dos', () => {
    const p = { total: '99.99', facturado: true, cubierto: '33.33', falta: '66.66' };
    const [d] = armarDias([tomado({ total: '0.10', tickets: 3 }), tomado({ total: '0.20' }), h(p), h({ ...p, cierres: null })], []);
    expect(d).toMatchObject({ partidos: 2, vendidos: { tickets: 6, importe: 200.28 }, deben: { tickets: 5, importe: 66.96 }, esperan: { tickets: 1, importe: 66.66 }, fuera: { tickets: 2, importe: 66.66 } });
  });
  it('con algo de más y algo de menos, el estado dice de más', () => {
    const c = (n: number) => ({ tickets: n, importe: n });
    expect(estadoDelDia({ globales: [{} as never], cortes: { cerrados: 1, total: 1 }, deben: c(1), esperan: c(1), de_mas: c(1), de_menos: c(1), difiere: 9 })).toBe('de_mas');
  });
});

describe('[CSU.GL.1] el detalle', () => {
  const t = (p: Partial<HechosTicketFacturaGlobal> = {}): HechosTicketFacturaGlobal => ({ ...h(), folio: '0004512', facturas: null, notas: null, ...p });
  it('cada ticket con su documento, sus facturas y lo que decide la regla', () => {
    expect(ticketFacturaGlobal(t(), true)).toEqual({
      caja: 1, folio: '0004512', documento: 'UD1001-0004512', total: 100, fuera: null, facturas: [], devoluciones: [], globales: [],
      cubierto: 0, tomado: 0, de_mas: 0, de_menos: 100,
    });
    expect(ticketFacturaGlobal(t(), false).de_menos).toBe(0);
    expect(ticketFacturaGlobal(t({ facturado: true, devuelto: true, cubierto: '100', tomado: '100', exceso: '100', falta: '0', globales: ['0000311'], facturas: ['UD0501-1'], notas: ['UA2501-9'] }), true))
      .toMatchObject({ fuera: 'devuelto', facturas: ['UD0501-1'], devoluciones: ['UA2501-9'], de_mas: 100, de_menos: 0 });
  });
  it('las cajas: su corte y lo que debe entrar de cada una', () => {
    expect(armarCajas([t(), t({ caja: 2, apertura: '9', cierres: null }), t({ total: '50.00', falta: '50.00' })])).toEqual([
      { caja: 1, apertura: '25', cerrada: true, deben: { tickets: 2, importe: 150 }, esperan: { tickets: 0, importe: 0 } },
      { caja: 2, apertura: '9', cerrada: false, deben: { tickets: 0, importe: 0 }, esperan: { tickets: 1, importe: 100 } },
    ]);
  });
});

describe('[CSU.GL.1] la API: sólo lee, acotada al alcance', () => {
  const svc = (alcance: unknown, raw = vi.fn(async () => ({ rows: [] }))) => ({
    raw, s: new FacturaGlobalService(
      { run: (_t: string, f: (trx: unknown) => unknown) => f({ raw }) } as never, { requireTenantId: () => 't' } as never, { alcance: async () => alcance } as never),
  });
  const TODAS = { todas: true, sucursales: [] };
  const SOLO_04 = { todas: false, sucursales: [{ codigo: '04', nombre: 'Yurécuaro' }, { codigo: '00', nombre: 'CEDIS' }] };

  it('tres rutas GET con la llave de Cortes (la del XML, CSU.GL.5), y el módulo las declara', () => {
    const proto = FacturaGlobalController.prototype as unknown as Record<string, object>;
    const metodos = Object.getOwnPropertyNames(FacturaGlobalController.prototype).filter((m) => m !== 'constructor');
    expect(Reflect.getMetadata(PATH_METADATA, FacturaGlobalController)).toBe('finance/cortes-sucursales/factura-global');
    expect(metodos.sort()).toEqual(['dia', 'lista', 'xml']);
    for (const m of metodos) {
      expect(Reflect.getMetadata(METHOD_METADATA, proto[m])).toBe(RequestMethod.GET);
      expect(Reflect.getMetadata(PERMISSIONS_KEY, proto[m])).toEqual([Permission.FINANCE_CORTES_VER]);
    }
    expect(Reflect.getMetadata('controllers', FinanceFacturaGlobalModule)).toEqual([FacturaGlobalController]);
    expect(Reflect.getMetadata('providers', FinanceFacturaGlobalModule)).toEqual([FacturaGlobalService]);
    expect(FacturaGlobalService.length).toBe(3);
  });
  it('sin rango: 7 días que terminan ayer; y rechaza el rango al revés, largo o que no existe', () => {
    const { s } = svc(TODAS);
    const p = s.periodo({});
    expect((Date.parse(p.to) - Date.parse(p.from)) / 86_400_000).toBe(6);
    expect(p.to < new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' })).toBe(true);
    expect(s.periodo({ from: '2026-10-01', to: '2026-10-31' })).toEqual({ from: '2026-10-01', to: '2026-10-31' });
    for (const q of [{ from: '2026-10-02', to: '2026-10-01' }, { from: '2026-09-30', to: '2026-10-31' }, { from: '2026-02-31', to: '2026-03-02' }, { to: 'ayer' }]) {
      expect(() => s.periodo(q)).toThrow(BadRequestException);
    }
  });
  it('hoy no se lee: con los turnos de la mañana cerrados parecería listo para timbrar (D3)', async () => {
    const { s, raw } = svc(TODAS);
    const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
    expect(() => s.periodo({ to: hoy })).toThrow(/hasta ayer/);
    await expect(s.dia({ sucursal: '04', fecha: hoy })).rejects.toThrow(/hasta ayer/);
    expect(raw).not.toHaveBeenCalled();
  });
  it('lee sólo las sucursales del alcance (el CEDIS no tiene caja), y sin ninguna no lee', async () => {
    const a = svc(SOLO_04);
    await a.s.lista({});
    // [CSU.GL.6.3] La tercera lectura es la periodicidad de la sucursal (si timbra por semana), del mismo alcance. Cambio con el visto del dev en turno (ley 16).
    expect((a.raw.mock.calls as unknown as [string, unknown[]][]).map(([, p]) => p.find(Array.isArray))).toEqual([['04'], ['04'], ['04']]);
    const b = svc(TODAS);
    await b.s.lista({});
    expect([...((b.raw.mock.calls as unknown as [string, unknown[]][])[0][1][0] as string[])].sort()).toEqual(['01', '02', '03', '04', '05', '06', '07', '08']);
    const c = svc({ todas: false, sucursales: [] });
    expect((await c.s.lista({})).dias).toEqual([]);
    expect(c.raw).not.toHaveBeenCalled();
  });
  it('un día: la sucursal ajena es 403, la que no existe o la fecha falsa es 400, y ninguna lee', async () => {
    const { s, raw } = svc(SOLO_04);
    await expect(s.dia({ sucursal: '05', fecha: DIA })).rejects.toThrow(ForbiddenException);
    for (const q of [{ fecha: DIA }, { sucursal: '00', fecha: DIA }, { sucursal: '04' }, { sucursal: '04', fecha: '2026-02-31' }]) {
      await expect(s.dia(q)).rejects.toThrow(BadRequestException);
    }
    expect(raw).not.toHaveBeenCalled();
    expect(await s.dia({ sucursal: '04', fecha: DIA })).toEqual({ nombre: 'Yurécuaro', dia: null, cajas: [], tickets: [] });
  });
});
