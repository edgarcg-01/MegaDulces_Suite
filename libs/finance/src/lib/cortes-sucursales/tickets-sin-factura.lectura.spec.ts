import 'reflect-metadata';
import { BadRequestException, RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { BLOQUES_TICKETS, bloqueDeFecha, rangoDelBloque } from '@megadulces/contracts';
import { PERMISSIONS_KEY, Permission } from '@megadulces/platform-core';

import {
  SQL_CONTEO_DE_LA_BITACORA, SQL_CORTES_DE_LOS_TURNOS, SQL_COSTOS_DE_LOS_PRODUCTOS, SQL_FACTURAS_POR_RENGLON, SQL_FICHAS_DE_LOS_CLIENTES,
  SQL_RENGLONES_DE_LOS_TICKETS, SQL_TICKETS_PENDIENTES, aLoMas, contarBitacora, leerTicketsPendientes, type Consulta,
} from './tickets-sin-factura.lectura';
import { diasConConversion } from './tickets-sin-factura.pasada';
import { TicketsSinFacturaController } from './tickets-sin-factura.controller';
import { TicketsSinFacturaService } from './tickets-sin-factura.service';

/**
 * `[CSU.35b]` La lectura por bloques: que los cuatro cubran toda fecha sin repetir un día, que cada cosa se pregunte una sola
 * vez, que nunca haya más consultas a la vez que el tope, y lo que se rechaza sin tocar la base. Que traiga LO MISMO que el
 * SQL de siempre se prueba contra Postgres en `tickets-sin-factura.lectura.base-real.spec.ts`.
 */
const mas = (f: string, n: number): string => { const d = new Date(`${f}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

describe('[CSU.35b] los bloques de días', () => {
  it.each(['2026-12-29', '2027-01-01', '2027-03-02', '2028-03-01'])('contra %s: cada día cae en un bloque y sólo en uno, también uno posterior a hoy', (hoy) => {
    for (let n = -400; n <= 30; n++) {
      const f = mas(hoy, n);
      const caen = BLOQUES_TICKETS.filter((b) => { const r = rangoDelBloque(b, hoy); return (!r.desde || f >= r.desde) && (!r.hasta || f <= r.hasta); });
      expect([f, caen]).toEqual([f, [bloqueDeFecha(f, hoy)]]);
    }
  });
  it('los cortes son los que dice la pantalla: ayer y hoy; de 2 a 7; de 8 a 31; más de 31', () => {
    expect(BLOQUES_TICKETS.map((b) => rangoDelBloque(b, '2026-12-29'))).toEqual([
      { desde: '2026-12-28', hasta: null }, { desde: '2026-12-22', hasta: '2026-12-27' },
      { desde: '2026-11-28', hasta: '2026-12-21' }, { desde: null, hasta: '2026-11-27' },
    ]);
  });
});

describe('[CSU.35b] aLoMas: cuántas consultas corren a la vez', () => {
  const medidor = () => {
    let vivas = 0;
    const r = { pico: 0, orden: [] as string[] };
    const consulta: Consulta = async (sql) => {
      r.pico = Math.max(r.pico, ++vivas); r.orden.push(sql);
      await new Promise((s) => setTimeout(s, 2));
      vivas--;
      if (sql === 'truena') throw new Error('truena');
      return [sql];
    };
    return { r, consulta };
  };
  it.each([1, 2])('tope %i: nunca lo pasa, y sale en el orden en que se pidió', async (tope) => {
    const { r, consulta } = medidor();
    const q = aLoMas(tope, consulta);
    await expect(Promise.all(['a', 'b', 'c', 'd', 'e'].map((x) => q(x, [])))).resolves.toEqual([['a'], ['b'], ['c'], ['d'], ['e']]);
    expect(r).toEqual({ pico: tope, orden: ['a', 'b', 'c', 'd', 'e'] });
    // Una segunda tanda, ya con todos los lugares libres: el tope sigue siendo el mismo.
    await Promise.all(['f', 'g', 'h', 'i'].map((x) => q(x, [])));
    expect(r.pico).toBe(tope);
  });
  it('❌ una que falla no se queda con su lugar: las que esperaban corren', async () => {
    const { r, consulta } = medidor();
    const q = aLoMas(1, consulta);
    const xs = await Promise.allSettled(['truena', 'b', 'c'].map((x) => q(x, [])));
    expect(xs.map((x) => x.status)).toEqual(['rejected', 'fulfilled', 'fulfilled']);
    await expect(q('d', [])).resolves.toEqual(['d']);
    expect(r.pico).toBe(1);
  });
});

const TICKET = (o: Record<string, unknown>) => ({
  sucursal: '01', c5: '3', c6: '0000001', c80: '21', caja: 3, folio: '0000001', fecha: '2026-12-28', estado: 'A', total: '10.00', saldo: '10.00',
  iva: '0.00', ieps: '0.00', medios: ['10', '0', '0', '0', '0', '0'], cliente: null, nombre: null, ...o,
});
/** Contesta cada SQL con lo suyo y guarda lo que se preguntó. */
function base(respuestas: ReadonlyMap<string, unknown[]>) {
  const pedidas: { sql: string; p: readonly unknown[] }[] = [];
  const consulta: Consulta = async (sql, p) => {
    if (!respuestas.has(sql)) throw new Error(`consulta no esperada: ${sql.slice(0, 80)}`);
    pedidas.push({ sql, p });
    return respuestas.get(sql) as unknown[];
  };
  return { consulta, de: (sql: string) => pedidas.filter((x) => x.sql === sql).map((x) => x.p), pedidas };
}

describe('[CSU.35b] leerTicketsPendientes: cada cosa se pregunta una vez', () => {
  const dos = [TICKET({}), TICKET({ c6: '0000002', folio: '0000002' }), TICKET({ c6: '0000003', folio: '0000003', cliente: 'C01', nombre: 'Abarrotes' })];
  const b = () => base(new Map<string, unknown[]>([
    [SQL_TICKETS_PENDIENTES, dos],
    [SQL_CORTES_DE_LOS_TURNOS, [{ n: '1', cierres: [{ fecha: '2026-12-28', apertura: '21', folios: 1, folio: '0000900' }] }]],
    [SQL_RENGLONES_DE_LOS_TICKETS, [{ n: '1', renglones: [[1, 1, 1, 10, 'P1']] }, { n: '3', renglones: [[1, 1, 1, 4, 'P1'], [2, 1, 1, 6, 'P2']] }]],
    [SQL_COSTOS_DE_LOS_PRODUCTOS, [{ sucursal: '01', producto: 'P1', costo: '3.5' }]],
    [SQL_FACTURAS_POR_RENGLON, []],
    [SQL_FICHAS_DE_LOS_CLIENTES, [{ sucursal: '01', cliente: 'C01', clientes: [{ clave: 'C01' }] }]],
  ]));
  it('tres tickets del mismo turno: un corte, dos productos y un cliente; cada ticket con lo suyo', async () => {
    const x = b();
    const r = await leerTicketsPendientes(x.consulta, ['01'], ['01'], { desde: '2026-12-28', hasta: '2026-12-28' });
    expect(x.de(SQL_TICKETS_PENDIENTES)).toEqual([[['01'], '2026-12-28', '2026-12-28', ['01']]]);
    expect(x.de(SQL_CORTES_DE_LOS_TURNOS)).toEqual([[['01'], ['3'], ['21'], ['2026-12-28']]]);
    expect(x.de(SQL_COSTOS_DE_LOS_PRODUCTOS)).toEqual([[['01', '01'], ['P1', 'P2']]]);
    expect(x.de(SQL_FICHAS_DE_LOS_CLIENTES)).toEqual([[['01'], ['C01']]]);
    expect(r.contado.map((t) => [t.folio, t.renglones.map((l) => l.k), t.cierres?.[0]?.folio])).toEqual([['0000001', ['3.5'], '0000900'], ['0000002', [], '0000900']]);
    // Sin ficha de costo es `null`, no cero: la clase `sin_costo` depende de eso.
    expect(r.conNombre.map((t) => [t.folio, t.cliente, t.clientes, t.renglones.map((l) => l.k)])).toEqual([['0000003', 'C01', [{ clave: 'C01' }], ['3.5', null]]]);
  });
  it('sin tickets no pregunta nada más; sin sucursales, ni eso', async () => {
    const x = base(new Map([[SQL_TICKETS_PENDIENTES, []]]));
    await expect(leerTicketsPendientes(x.consulta, ['01'], [])).resolves.toEqual({ contado: [], conNombre: [], facturas: [] });
    await leerTicketsPendientes(x.consulta, [], []);
    expect(x.pedidas.length).toBe(1);
  });
});

describe('[CSU.35b] la bitácora contada en la base dice lo mismo que renglón por renglón', () => {
  it('lo que Kepler no trae es null (no «viva»), y sin estado es una cadena vacía', async () => {
    const fila = { sucursal: '01', ticket_date: '2026-12-11', status: 'escrito', kepler_folio: '0004139' };
    const x = base(new Map([[SQL_CONTEO_DE_LA_BITACORA, [
      { ...fila, hallada: false, estado: null, liga: false, n: 2 }, { ...fila, hallada: true, estado: 'C', liga: true, n: 60 }, { ...fila, hallada: true, estado: null, liga: true, n: 3 },
    ]]]));
    const r = await contarBitacora(x.consulta, 'T', ['01'], { desde: null, hasta: null });
    expect(r.map((c) => [c.kepler_estado, c.kepler_liga, c.n])).toEqual([[null, null, 2], ['C', true, 60], ['', true, 3]]);
    expect(diasConConversion([], r)).toEqual([
      { fecha: '2026-12-11', por_clase: {}, conversion: { escrito: 65 }, en_kepler: { sin_ver: 2, de_baja: 60, viva: 3 } }]);
  });
  it('un grupo de n cuenta como n renglones iguales', () => {
    const f = { ticket_date: '2026-12-11', status: 'escrito' as const, kepler_folio: '1', kepler_estado: 'N', kepler_liga: true };
    const p = { ticket_date: '2026-12-12', status: 'pendiente' as const, kepler_folio: null, kepler_estado: null, kepler_liga: null };
    expect(diasConConversion([], [{ ...f, n: 3 }, { ...p, n: 2 }])).toEqual(diasConConversion([], [f, f, f, p, p]));
  });
});

describe('[CSU.35b] la ruta y el servicio', () => {
  const proto = TicketsSinFacturaController.prototype as unknown as Record<string, object>;
  it('GET dias, con la llave de ver y ninguna otra', () => {
    expect(Reflect.getMetadata(PATH_METADATA, proto['dias'])).toBe('dias');
    expect(Reflect.getMetadata(METHOD_METADATA, proto['dias'])).toBe(RequestMethod.GET);
    expect(Reflect.getMetadata(PERMISSIONS_KEY, proto['dias'])).toEqual([Permission.FINANCE_CORTES_VER]);
  });

  const armar = (sucursales: string[] | null) => {
    const r = { dentro: 0, pico: 0, anidadas: 0, tickets: [] as unknown[][] };
    const trx = Object.assign(
      () => ({ where: () => ({ select: async () => [{ sucursal: '08' }] }) }),
      { raw: async (sql: string, p: unknown[]) => { if (sql === SQL_TICKETS_PENDIENTES) r.tickets.push(p); await new Promise((s) => setTimeout(s, 1)); return { rows: [] }; } });
    const run = vi.fn(async (_t: string, f: (k: unknown) => Promise<unknown>) => { r.pico = Math.max(r.pico, ++r.dentro); try { return await f(trx); } finally { r.dentro--; } });
    const cortes = { alcance: async () => (sucursales === null ? { todas: true, sucursales: [] } : { todas: false, sucursales: sucursales.map((codigo) => ({ codigo, nombre: codigo })) }) };
    const svc = new TicketsSinFacturaService({ run } as never, { requireTenantId: () => 'T' } as never, cortes as never, {} as never, {} as never);
    return { svc, run, r };
  };
  it('❌ un bloque que no existe → 400 en las dos rutas; en «dias», también sin bloque; sin tocar la base', async () => {
    const { svc, run } = armar(null);
    for (const bloque of ['ayer', "hoy' OR 1=1", '']) await expect(svc.dias({ bloque })).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.dias({})).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.estado({ sucursal: '03', bloque: 'ayer' })).rejects.toBeInstanceOf(BadRequestException);
    expect(run).not.toHaveBeenCalled();
  });
  it('❌ una tienda sólo lee y recibe la suya; sin ninguna en el alcance, nada', async () => {
    const { svc, r } = armar(['08']);
    const d = await svc.dias({ bloque: 'semana' });
    expect(d.sucursales.map((s) => s.sucursal)).toEqual(['08']);
    expect(r.tickets.map((p) => [p[0], p[3]])).toEqual([[['08'], ['08']]]);
    const nadie = armar([]);
    expect((await nadie.svc.dias({ bloque: 'semana' })).sucursales).toEqual([]);
    expect(nadie.run).not.toHaveBeenCalled();
  });
  it('con todas: las ocho tiendas aunque no tengan nada, y los de un cliente con nombre sólo donde hay interruptor', async () => {
    const { svc, r } = armar(null);
    const d = await svc.dias({ bloque: 'antes' });
    expect(d.sucursales.map((s) => s.sucursal).sort()).toEqual(['01', '02', '03', '04', '05', '06', '07', '08']);
    expect(d.sucursales.every((s) => !s.dias.length && !!s.nombre)).toBe(true);
    expect(r.tickets[0][3]).toEqual(['08']);
    expect(r.tickets[0][2]).toBe(rangoDelBloque('antes', d.hoy).hasta);
  });
  it('nunca abre más de dos transacciones a la vez (el pool es de toda la API)', async () => {
    const { svc, r } = armar(null);
    await svc.dias({ bloque: 'mes' });
    expect(r.pico).toBe(2);
  });
});
