/**
 * `[CSU.35]` Pruebas de la clasificación de los tickets de contado sin factura (anexo TF).
 *
 * Casos REALES de 8 Esquinas (`03`), medidos en prod el 2026-12-01 (`database/scripts/csu35-tickets-sin-factura-prod.js`)
 * y contrastados con la pantalla «Documentos previos» de Kepler (prueba P6 de Francisco):
 *  · `UD1001-0020447` (13-mar, $179.10, 2 renglones): estuvo en la global cancelada del día; se convirtió a mano en
 *    `UD1201-0000436` y se dio de baja → volvió a `A`. Ninguna factura viva lo apunta. Kepler lo muestra. Convertible.
 *  · `UD1002-0045164` (15-ago, $120.09): la global `0000374` apunta sus dos renglones, pero el ticket sigue `N`, con saldo
 *    y con `c24` pendiente. Kepler lo OCULTA. Ya facturado: convertirlo facturaría dos veces.
 *  · `UD1002-0047172` (26-ago, $120.70): su `c24` sólo marca facturado el renglón 3, pero las globales apuntan los 3.
 *    Kepler lo oculta. Ya facturado. (El caso «parcial» de abajo es sintético: hoy no hay ninguno en la red.)
 *  · `UD1002-0021459` (23-abr): sus renglones suman $462.44 y el total dice $478.21. Kepler lo muestra. No cuadra.
 *  · `UD1003-0042088` (hoy): su global todavía puede salir. Reciente.
 */
import {
  DIAS_DE_GRACIA, SQL_FACTURAS_DE_LOS_TICKETS, SQL_TICKETS_SIN_FACTURA, VENTANA_GLOBAL_DIAS, armarTicketsSinFactura,
  clasificarTicket, diasEntre, documentoDelTicket, importeDeClase, indexarFacturas, llaveTicket,
  parametrosFacturasDeLosTickets, parametrosTicketsSinFactura, resumirTicketsSinFactura,
  type ReferenciaCruda, type RenglonTicketCrudo, type TicketSinFacturaCrudo,
} from './tickets-sin-factura';

const HOY = '2026-12-01';
const ren = (...importes: number[]): RenglonTicketCrudo[] => importes.map((i, k) => ({ r: k + 1, q: 1, p: 1, i }));
const crudo = (x: Partial<TicketSinFacturaCrudo>): TicketSinFacturaCrudo => ({
  sucursal: '03', caja: '1', folio: '0000000', fecha: '2026-03-13', estado: 'A', total: '0', saldo: '0', iva: '0', ieps: '0', renglones: [], ...x,
});

const C20447 = crudo({ folio: '0020447', total: '179.10', saldo: '179.10', renglones: ren(128.58, 50.52) });
const C45164 = crudo({ caja: '2', folio: '0045164', fecha: '2026-08-15', estado: 'N', total: '120.09', saldo: '120.09', renglones: ren(62.85, 57.24) });
const CPARCIAL = crudo({
  caja: '2', folio: '0099999', fecha: '2026-08-26', estado: 'N', total: '120.70', saldo: '120.70',
  renglones: [{ r: 1, q: 1, p: 1, i: 73.95 }, { r: 2, q: 1, p: 1, i: 26.82 }, { r: 3, q: 1, p: 0, i: 19.93 }],
});
const C21459 = crudo({ caja: '2', folio: '0021459', fecha: '2026-04-23', total: '478.21', saldo: '478.21', renglones: ren(200, 162.44, 100) });
const C42088 = crudo({ caja: '3', folio: '0042088', fecha: HOY, estado: 'N', total: '120.07', saldo: '120.07', renglones: ren(120.07) });
const REFS: ReferenciaCruda[] = [
  { por: 'g', ticket: '03|2|0045164', renglon: 1 }, { por: 'g', ticket: '03|2|0045164', renglon: '2' },
  { por: 'g', ticket: '03|2|0099999', renglon: 3 },
];
const [T20447, T45164, TPARCIAL, T21459, T42088] = armarTicketsSinFactura([C20447, C45164, CPARCIAL, C21459, C42088], REFS, HOY);

describe('[CSU.35] qué se puede hacer con un ticket sin factura', () => {
  it('UD1001-0020447: ninguna factura viva lo apunta y cuadra → convertible, con su documento como en Kepler', () => {
    expect(T20447).toMatchObject({ clase: 'convertible', documento: 'UD1001-0020447', estado: 'A', dias: 263, total: 179.1, importe_sin_factura: 179.1 });
  });

  it('UD1002-0045164: la global apunta sus 2 renglones aunque el ticket diga N, saldo y c24 pendiente → ya facturado', () => {
    expect(T45164).toMatchObject({ clase: 'ya_facturado', en_factura: 2, importe_sin_factura: 0 });
    expect(importeDeClase(T45164)).toBe(120.09);
  });

  it('una U-D-5 o U-D-12 viva que nace del ticket (cabecera) cubre todos sus renglones → ya facturado', () => {
    const [t] = armarTicketsSinFactura([crudo({ folio: '0000009', total: '50', saldo: '50', renglones: ren(20, 30) })], [{ por: 'c', ticket: '03|1|0000009', renglon: null }], HOY);
    expect(t).toMatchObject({ clase: 'ya_facturado', en_factura: 2, importe_sin_factura: 0 });
  });

  it('(sintético) una global apunta 1 de 3 renglones → parcial; lo que ninguna factura cubre es $100.77', () => {
    expect(TPARCIAL).toMatchObject({ clase: 'parcial', en_factura: 1, importe_sin_factura: 100.77 });
  });

  it('Kepler dice que un renglón ya se facturó (c24 en cero) y ninguna factura viva lo apunta → no cuadra', () => {
    const [t] = armarTicketsSinFactura([crudo({ total: '50', saldo: '50', renglones: [{ r: 1, q: 1, p: 0, i: 50 }] })], [], HOY);
    expect(t.clase).toBe('no_cuadra');
  });

  it('un renglón a medias (0 < c24 < cantidad) sin factura que lo apunte → no cuadra', () => {
    const [t] = armarTicketsSinFactura([crudo({ total: '50', saldo: '50', renglones: [{ r: 1, q: 3, p: 1, i: 50 }] })], [], HOY);
    expect(t.clase).toBe('no_cuadra');
  });

  it('UD1002-0021459: los renglones no suman el total → no cuadra, se aparta', () => {
    expect(T21459).toMatchObject({ clase: 'no_cuadra', importe_renglones: 462.44 });
  });

  it('el saldo distinto del total también aparta el ticket (una nota pudo tocarlo)', () => {
    const [t] = armarTicketsSinFactura([crudo({ total: '120', saldo: '100', renglones: ren(120) })], [], HOY);
    expect(t.clase).toBe('no_cuadra');
  });

  it('UD1003-0042088 (de hoy): la global del día todavía puede salir → reciente, aunque esté limpio', () => {
    expect(T42088.clase).toBe('reciente');
  });

  it(`la gracia es de ${DIAS_DE_GRACIA} días: el 28-nov ya se propone el 1-dic, el 29-nov todavía no`, () => {
    const base = { total: 10, saldo: 10, renglones: 1, en_factura: 0, c24_cero: 0, a_medias: 0, importe_renglones: 10 };
    expect(clasificarTicket({ ...base, fecha: '2026-11-28' }, HOY)).toBe('convertible');
    expect(clasificarTicket({ ...base, fecha: '2026-11-29' }, HOY)).toBe('reciente');
  });

  it('sin renglones en la réplica no se convierte nunca: NO MEDIDO, no «nada pendiente»', () => {
    const [t] = armarTicketsSinFactura([crudo({ total: '30', saldo: '30', renglones: [] })], [], HOY);
    expect(t.clase).toBe('sin_renglones');
    expect(importeDeClase(t)).toBe(30);
  });

  it('los centavos se comparan como centavos: 0.1 + 0.2 cuadra con 0.30', () => {
    const [t] = armarTicketsSinFactura([crudo({ total: '0.30', saldo: '0.30', renglones: ren(0.1, 0.2) })], [], HOY);
    expect(t.clase).toBe('convertible');
  });

  it('los renglones pueden llegar como texto json', () => {
    const [t] = armarTicketsSinFactura([crudo({ total: '10', saldo: '10', renglones: JSON.stringify(ren(10)) })], [], HOY);
    expect(t).toMatchObject({ clase: 'convertible', renglones: 1 });
  });
});

describe('[CSU.35] el resumen', () => {
  const r = resumirTicketsSinFactura([T20447, T45164, TPARCIAL, T21459, T42088], HOY);

  it('suma por clase el dinero que pesa cada una', () => {
    expect(r.por_clase).toEqual({
      convertible: { tickets: 1, importe: 179.1 },
      ya_facturado: { tickets: 1, importe: 120.09 },
      parcial: { tickets: 1, importe: 100.77 },
      no_cuadra: { tickets: 1, importe: 462.44 },
      reciente: { tickets: 1, importe: 120.07 },
    });
    expect(r.por_sucursal['03'].convertible).toEqual({ tickets: 1, importe: 179.1 });
  });

  it('los días van de la fecha más vieja a la más nueva, sin los recientes', () => {
    expect(r.dias.map((d) => d.fecha)).toEqual(['2026-03-13', '2026-04-23', '2026-08-15', '2026-08-26']);
  });
});

describe('[CSU.35] las dos consultas', () => {
  it('la 1 lleva las sucursales una vez', () => {
    expect(parametrosTicketsSinFactura(['03', '07'])).toEqual([['03', '07']]);
    expect((SQL_TICKETS_SIN_FACTURA.match(/\?/g) ?? []).length).toBe(1);
  });

  it(`la 2 lleva los días de los tickets ±${VENTANA_GLOBAL_DIAS} y las llaves, en el orden de sus 5 \`?\``, () => {
    const [s, dias, llaves, s2, llaves2] = parametrosFacturasDeLosTickets(['03'], [C20447, CPARCIAL]);
    expect(s).toEqual(['03']);
    expect(s2).toEqual(['03']);
    expect(dias[0]).toBe('2026-03-08');
    expect(dias).toContain('2026-03-18');
    expect(dias).toContain('2026-08-31');
    expect(dias).toHaveLength(22);
    expect(llaves).toEqual(['03|1|0020447', '03|2|0099999']);
    expect(llaves2).toBe(llaves);
    expect((SQL_FACTURAS_DE_LOS_TICKETS.match(/\?/g) ?? []).length).toBe(5);
  });

  it('las dos consultas hablan del ticket con la misma llave', () => {
    expect(llaveTicket({ sucursal: '03 ', caja: '02', folio: ' 0047172' })).toBe('03|2|0047172');
    const f = indexarFacturas([{ por: 'g', ticket: '03|2|0047172', renglon: '3' }, { por: 'c', ticket: '03|1|0000009', renglon: null }]);
    expect([...f.renglones]).toEqual(['03|2|0047172|3']);
    expect([...f.tickets]).toEqual(['03|1|0000009']);
  });

  it('no usan el operador jsonb `?` (choca con los `?` de knex)', () => {
    for (const sql of [SQL_TICKETS_SIN_FACTURA, SQL_FACTURAS_DE_LOS_TICKETS]) expect(sql).not.toMatch(/\?\|| \? '|\?&/);
  });
});

describe('[CSU.35] piezas', () => {
  it('días entre dos fechas sin depender del huso', () => {
    expect(diasEntre('2026-03-13', '2026-12-01')).toBe(263);
    expect(diasEntre('2026-12-01', '2026-12-01')).toBe(0);
  });

  it('el documento se escribe como lo muestra Kepler', () => {
    expect(documentoDelTicket(2, '0047172')).toBe('UD1002-0047172');
    expect(documentoDelTicket(10, '0000009')).toBe('UD1010-0000009');
  });
});
