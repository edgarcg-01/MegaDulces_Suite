import type { GlobalDeMasDto, GlobalDeMasListaDto, GrupoDeNotasDto, MesDeMasDto, NotaQueCitaDto, TicketDeMasDto } from '@megadulces/contracts';
import {
  cifras, documentoLegible, faltaDeLasNotas, foliosFiscales, globalesDe, globalesDelMes, ligaFacturaGlobal, mesesDe, pasaFiltro, siguienteDe, sumaTasas,
  tasaEnPalabras, ticketsDe, ticketsDistintos,
} from './devoluciones-en-global.shared';

/** `[NCC.R1]` Qué ve cada vista de «Devoluciones en la global», sus filtros, sus cifras y su liga. Cifras inventadas, sumadas a mano. */
const tasa16 = (total: number, base: number, iva: number) => ({ iva: 16, ieps: 0, base, impuesto_ieps: 0, impuesto_iva: iva, total });
const global = (x: Partial<GlobalDeMasDto>): GlobalDeMasDto => ({
  sucursal: '02', folio: '0000457', fecha: '2026-11-10', uuid: 'AAAA', cfdi_cancelado: false, tickets: 1, importe: 0, por_tasa: [], estado: 'falta', notas: [], grupo: null, ...x,
});
const mes = (x: Partial<MesDeMasDto>): MesDeMasDto => ({ sucursal: '02', mes: '2026-11', estado: 'falta', globales: 1, tickets: 1, importe: 0, por_tasa: [], ...x });
const ticket = (x: Partial<TicketDeMasDto>): TicketDeMasDto => ({
  sucursal: '02', caja: 1, folio: '0001', fecha: '2026-11-09', notas: [], facturas: [], global: '0000457', importe: 0, importe_repetido: 0, repetido: false, ...x,
});
const nota = (x: Partial<NotaQueCitaDto>): NotaQueCitaDto => ({
  serie: '02UA2601', folio: '0000001', uuid: 'NNNN', fecha: '2026-12-20', total: 0, cita_fuera: 0, ...x,
});
const grupo = (x: Partial<GrupoDeNotasDto>): GrupoDeNotasDto => ({ id: 'NNNN', globales: 1, importe: 0, notas: 1, total: 0, falta: 0, ...x });

const datos: GlobalDeMasListaDto = {
  alcance: { todas: true, sucursales: [] },
  sucursales: ['02', '04'],
  periodo: { from: '2026-11-01', to: '2026-11-30' },
  comprobantes_al: '2026-11-30T23:59:59.000Z',
  meses: [
    mes({ importe: 70.1, globales: 2, tickets: 2 }),
    mes({ estado: 'no_alcanza', importe: 30 }),
    mes({ estado: 'cfdi_cancelado', importe: 5 }),
    mes({ estado: 'compensada', importe: 174 }),
    mes({ sucursal: '04', importe: 10 }),
  ],
  globales: [
    global({ folio: '0000457', importe: 50.05 }),
    global({ folio: '0000460', importe: 20.05, fecha: '2026-11-12', uuid: null }),
    global({ folio: '0000462', importe: 5, fecha: '2026-11-13', uuid: null, cfdi_cancelado: true, estado: 'cfdi_cancelado' }),
    global({
      folio: '0000465', importe: 30, fecha: '2026-11-15', uuid: 'CCCC', estado: 'no_alcanza', notas: [nota({ total: 1 })],
      grupo: grupo({ importe: 30, total: 1, falta: 29 }),
    }),
    global({
      folio: '0000470', importe: 174, fecha: '2026-11-20', estado: 'compensada', notas: [nota({ uuid: 'MMMM', total: 174.5 })],
      grupo: grupo({ id: 'MMMM', importe: 174, total: 174.5 }),
    }),
    global({ sucursal: '04', folio: '0000900', importe: 10 }),
  ],
  tickets: [
    ticket({ folio: '0001', global: '0000457', facturas: ['UD1201-0000105'], notas: ['UA2501-0000007'] }),
    ticket({ folio: '0002', global: '0000457', repetido: true, importe_repetido: 12 }),
    ticket({ folio: '0003', global: '0000460' }),
    ticket({ folio: '0003', global: '0000465' }),
    ticket({ folio: '0004', global: '0000470' }),
    // Lo repitió otra global: ésta no repitió nada.
    ticket({ sucursal: '04', folio: '0001', global: '0000900', repetido: true }),
  ],
};

describe('mesesDe y globalesDe: cada vista ve lo suyo', () => {
  it('«Falta compensar» ve sólo las que ninguna nota cita; la de notas que no alcanzan y la de CFDI cancelado van en su vista; «Compensadas», las otras', () => {
    expect(mesesDe(datos, 'pend', '').map((m) => [m.sucursal, m.importe])).toEqual([['02', 70.1], ['04', 10]]);
    expect(mesesDe(datos, 'corta', '').map((m) => [m.sucursal, m.importe])).toEqual([['02', 30]]);
    expect(mesesDe(datos, 'canc', '').map((m) => [m.sucursal, m.importe])).toEqual([['02', 5]]);
    expect(mesesDe(datos, 'comp', '').map((m) => [m.sucursal, m.importe])).toEqual([['02', 174]]);
    expect(globalesDe(datos, 'pend', '').map((g) => g.folio)).toEqual(['0000457', '0000460', '0000900']);
    expect(globalesDe(datos, 'corta', '').map((g) => g.folio)).toEqual(['0000465']);
    expect(globalesDe(datos, 'canc', '').map((g) => g.folio)).toEqual(['0000462']);
    expect(globalesDe(datos, 'comp', '').map((g) => g.folio)).toEqual(['0000470']);
  });

  it('la sucursal recorta las dos tablas', () => {
    expect(mesesDe(datos, 'pend', '04').map((m) => m.importe)).toEqual([10]);
    expect(globalesDe(datos, 'pend', '04').map((g) => g.folio)).toEqual(['0000900']);
  });

  it('el mes dice su nombre largo; la global, lo que repitió (no basta con que otra global repitiera su ticket)', () => {
    expect(mesesDe(datos, 'pend', '02')[0].mes_largo).toBe('noviembre de 2026');
    const [a, b] = globalesDe(datos, 'pend', '02');
    expect([a.repetido, a.con_repetido]).toEqual([12, true]);
    expect([b.repetido, b.con_repetido]).toEqual([0, false]);
    expect(globalesDe(datos, 'pend', '04')[0].con_repetido).toBe(false);
  });

  it('se busca por el folio del ticket, su factura y su devolución, como vienen y como se leen', () => {
    const [a] = globalesDe(datos, 'pend', '02');
    for (const x of ['0001', '0002', 'UD1201-0000105', 'UA2501-0000007', 'U-D-12 0000105 · caja 1', 'U-A-25 0000007 · caja 1']) expect(a.buscable_tickets).toContain(x);
  });

  it('sin datos no truena: listas vacías', () => {
    expect([mesesDe(null, 'pend', ''), globalesDe(null, 'comp', '')]).toEqual([[], []]);
  });
});

describe('pasaFiltro: lo que abre cada tarjeta sobre «Falta compensar»', () => {
  const pend = globalesDe(datos, 'pend', '');
  it('cada filtro deja sólo las suyas; sin filtro, todas', () => {
    expect(pend.filter((g) => pasaFiltro(g, 'repetidos')).map((g) => g.folio)).toEqual(['0000457']);
    expect(pend.filter((g) => pasaFiltro(g, 'sin_uuid')).map((g) => g.folio)).toEqual(['0000460']);
    expect(pend.filter((g) => pasaFiltro(g, '')).length).toBe(3);
  });

  it('una de CFDI cancelado no cuenta como «sin folio fiscal»: no es que no haya llegado', () => {
    expect(globalesDe(datos, 'canc', '').filter((g) => pasaFiltro(g, 'sin_uuid'))).toEqual([]);
  });
});

describe('ticketsDe, ticketsDistintos y globalesDelMes', () => {
  it('los tickets de una global son los de su sucursal y su folio (el mismo folio en otra sucursal es otra global)', () => {
    expect(ticketsDe(datos.tickets, { sucursal: '02', folio: '0000457' }).map((t) => t.folio)).toEqual(['0001', '0002']);
    expect(ticketsDe(datos.tickets, { sucursal: '04', folio: '0000457' })).toEqual([]);
  });

  it('un ticket repartido entre dos globales cuenta una vez; el mismo folio en otra sucursal es otro ticket', () => {
    expect(ticketsDistintos(datos.tickets, [{ sucursal: '02', folio: '0000460' }, { sucursal: '02', folio: '0000465' }])).toBe(1);
    expect(ticketsDistintos(datos.tickets, globalesDe(datos, 'pend', ''))).toBe(4);
  });

  it('las globales de un renglón del mes son las de su sucursal, su mes y su estado', () => {
    const gs = globalesDe(datos, 'pend', '');
    expect(globalesDelMes(gs, { sucursal: '02', mes: '2026-11', estado: 'falta' }).map((g) => g.folio)).toEqual(['0000457', '0000460']);
    expect(globalesDelMes(gs, { sucursal: '02', mes: '2026-11', estado: 'no_alcanza' })).toEqual([]);
    expect(globalesDelMes(globalesDe(datos, 'corta', ''), { sucursal: '02', mes: '2026-11', estado: 'no_alcanza' }).map((g) => g.folio)).toEqual(['0000465']);
    expect(globalesDelMes(gs, { sucursal: '02', mes: '2026-10', estado: 'falta' })).toEqual([]);
  });
});

describe('foliosFiscales: lo que se pega en la nota', () => {
  it('uno por renglón; las que su CFDI no ha llegado se cuentan aparte, y las de CFDI cancelado ni van ni se cuentan', () => {
    expect(foliosFiscales(globalesDe(datos, 'pend', '02'))).toEqual({ texto: 'AAAA', n: 1, sinLlegar: 1 });
    expect(foliosFiscales(globalesDe(datos, 'canc', '02'))).toEqual({ texto: '', n: 0, sinLlegar: 0 });
    expect(foliosFiscales([])).toEqual({ texto: '', n: 0, sinLlegar: 0 });
  });
});

describe('faltaDeLasNotas: lo que les falta a las notas que no alcanzan', () => {
  it('cuenta cada grupo una vez aunque cite varias globales, y no cuenta los que alcanzan ni las globales sin nota', () => {
    const corto = grupo({ id: 'XXXX,YYYY', globales: 2, notas: 2, importe: 110.25, total: 100, falta: 10.25 });
    const otro = grupo({ id: 'ZZZZ', importe: 5, total: 0, falta: 5 });
    const bueno = grupo({ id: 'WWWW', importe: 100, total: 100 });
    expect(faltaDeLasNotas([{ grupo: corto }, { grupo: corto }, { grupo: bueno }, { grupo: null }])).toEqual({ grupos: 1, notas: 2, importe: 10.25 });
    expect(faltaDeLasNotas([{ grupo: corto }, { grupo: otro }, { grupo: corto }])).toEqual({ grupos: 2, notas: 3, importe: 15.25 });
    expect(faltaDeLasNotas([])).toEqual({ grupos: 0, notas: 0, importe: 0 });
  });
});

describe('cifras: la tira de arriba', () => {
  it('lo que falta es sólo lo que va en una nota nueva; de las notas cortas, lo que les falta; sus conteos son los de cada filtro', () => {
    expect(cifras(datos, '')).toEqual({
      falta: { globales: 3, importe: 80.1, meses: 2, sinFolioFiscal: 1, repetidos: 1, repetido: 12 },
      corta: { globales: 1, grupos: 1, notas: 1, importe: 29 },
      canceladas: { globales: 1, importe: 5 },
      compensadas: { globales: 1 },
    });
  });

  it('con una sucursal, sólo la suya', () => {
    expect(cifras(datos, '04')).toEqual({
      falta: { globales: 1, importe: 10, meses: 1, sinFolioFiscal: 0, repetidos: 0, repetido: 0 },
      corta: { globales: 0, grupos: 0, notas: 0, importe: 0 },
      canceladas: { globales: 0, importe: 0 },
      compensadas: { globales: 0 },
    });
  });
});

describe('tasaEnPalabras y sumaTasas', () => {
  it('dice la tasa sin el IEPS en cero, y no adivina la que no es de la casa', () => {
    expect(tasaEnPalabras({ iva: 16, ieps: 0 })).toBe('IVA 16 %');
    expect(tasaEnPalabras({ iva: 16, ieps: 8 })).toBe('IVA 16 % · IEPS 8 %');
    expect(tasaEnPalabras({ iva: null, ieps: null })).toBe('Tasa sin reconocer');
  });

  it('el pie suma cada columna en centavos; con una tasa sin reconocer, la base y los impuestos no se suman', () => {
    expect(sumaTasas([tasa16(116, 100, 16), tasa16(0.58, 0.5, 0.08)])).toEqual({ base: 100.5, impuesto_ieps: 0, impuesto_iva: 16.08, total: 116.58 });
    const raro = { iva: null, ieps: null, base: null, impuesto_ieps: null, impuesto_iva: null, total: 5 };
    expect(sumaTasas([tasa16(116, 100, 16), raro])).toEqual({ base: null, impuesto_ieps: null, impuesto_iva: null, total: 121 });
  });
});

describe('documentoLegible y siguienteDe', () => {
  it('escribe el documento de Kepler como lo dice la gente, con su caja; lo que no tiene esa forma queda igual', () => {
    expect(documentoLegible('UD1201-0000050')).toBe('U-D-12 0000050 · caja 1');
    expect(documentoLegible('UD0503-0000012')).toBe('U-D-5 0000012 · caja 3');
    expect(documentoLegible('UA2502-0000007')).toBe('U-A-25 0000007 · caja 2');
    expect(documentoLegible('otra cosa')).toBe('otra cosa');
  });

  it('la siguiente es la que sigue en la lista; la última y la que no está no tienen siguiente', () => {
    const xs = [{ id: 'a' }, { id: 'b' }];
    expect(siguienteDe(xs, 'a')).toEqual({ id: 'b' });
    expect(siguienteDe(xs, 'b')).toBeNull();
    expect(siguienteDe(xs, 'z')).toBeNull();
  });
});

describe('ligaFacturaGlobal: la global en su pestaña, que cuenta por día de venta', () => {
  const g = { sucursal: '02', folio: '0000457', fecha: '2026-11-10' };
  it('busca su folio en las timbradas, en la semana que termina el día de la global', () => {
    expect(ligaFacturaGlobal(g, '2026-12-17')).toEqual({ vista: 'hist', sucursal: '02', q: '0000457', desde: '2026-11-04', hasta: '2026-11-10' });
    expect(ligaFacturaGlobal(g, '2026-12-17', '2026-11-08')).toMatchObject({ desde: '2026-11-04', hasta: '2026-11-10' });
  });

  it('desde el día en que se vendió su ticket más viejo, sin pasar de lo que esa pestaña deja escoger (30 días)', () => {
    expect(ligaFacturaGlobal(g, '2026-12-17', '2026-10-25')).toMatchObject({ desde: '2026-10-25', hasta: '2026-11-10' });
    expect(ligaFacturaGlobal(g, '2026-12-17', '2026-09-01')).toMatchObject({ desde: '2026-10-11', hasta: '2026-11-10' });
  });

  it('una global de hoy no puede pedir hoy: Factura global llega hasta ayer', () => {
    expect(ligaFacturaGlobal({ sucursal: '02', folio: '0000500', fecha: '2026-12-17' }, '2026-12-17')).toMatchObject({ desde: '2026-12-10', hasta: '2026-12-16' });
  });

  it('cruza el fin de mes sin voltear de día', () => {
    expect(ligaFacturaGlobal({ ...g, fecha: '2026-12-02' }, '2026-12-17')).toMatchObject({ desde: '2026-11-26', hasta: '2026-12-02' });
  });
});
