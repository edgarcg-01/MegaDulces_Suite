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
 *  · `UD1003-0042088` (hoy): hasta CSU.45 esperaba su global (reciente); sin espera se clasifica como cualquier otro.
 */
import {
  DIAS_DE_GRACIA, SQL_FACTURAS_DE_LOS_TICKETS, SQL_TICKETS_SIN_FACTURA, VENTANA_GLOBAL, armarTicketsSinFactura,
  clasificarTicket, costoUtil, diasEntre, documentoDelTicket, importeDeClase, indexarFacturas, llaveTicket,
  parametrosFacturasDeLosTickets, parametrosTicketsSinFactura, resumirTicketsSinFactura,
  type ReferenciaCruda, type RenglonTicketCrudo, type TicketSinFacturaCrudo,
} from './tickets-sin-factura';

const HOY = '2026-12-01';
/** Renglones con producto y costo estándar en la ficha (lo normal: 0 de 2,264 convertibles sin costo fuera de los 6 de CSU.35c). */
const ren = (...importes: number[]): RenglonTicketCrudo[] => importes.map((i, k) => ({ r: k + 1, q: 1, p: 1, i, s: `9000${k + 1}`, k: '10.5' }));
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

  it('[CSU.45] UD1003-0042088 (de hoy): ya no espera su global → convertible, como cualquier otro limpio', () => {
    expect(T42088).toMatchObject({ clase: 'convertible', dias: 0 });
  });

  it('[CSU.45] sin espera (gracia 0): hoy se propone; sólo una fecha posterior a hoy queda aparte', () => {
    expect(DIAS_DE_GRACIA).toBe(0);
    const base = { total: 10, saldo: 10, renglones: 1, en_factura: 0, c24_cero: 0, a_medias: 0, importe_renglones: 10, sin_costo: [] };
    expect(clasificarTicket({ ...base, fecha: HOY }, HOY)).toBe('convertible');
    expect(clasificarTicket({ ...base, fecha: '2026-11-30' }, HOY)).toBe('convertible');
    expect(clasificarTicket({ ...base, fecha: '2026-12-02' }, HOY)).toBe('reciente');
    // La regla de antes sigue a mano por parámetro: con 3 días, el 28-nov se propone y el 29-nov no.
    expect(clasificarTicket({ ...base, fecha: '2026-11-28' }, HOY, 3)).toBe('convertible');
    expect(clasificarTicket({ ...base, fecha: '2026-11-29' }, HOY, 3)).toBe('reciente');
  });

  it('[CSU.45] un ticket de hoy pagado en efectivo: con su corte cerrado se convierte; con el corte abierto espera', () => {
    const medios = ['120.07', '0', '0', '', '0', '0'];
    const cerrado = [{ fecha: HOY, apertura: '41', folios: 1, folio: '0000512' }];
    const [conCorte, abierto, sinCierre, ajeno] = armarTicketsSinFactura([
      { ...C42088, medios, cierres: cerrado },
      { ...C42088, folio: '0042089', medios, cierres: [] },
      { ...C42088, folio: '0042090', medios, cierres: null },
      { ...C42088, folio: '0042091', medios: ['100', '20.07', '0', '', '0', '0'], cierres: cerrado },
    ], [], HOY);
    expect(conCorte).toMatchObject({ clase: 'convertible', dias: 0, corte: { clave: `corte:3:${HOY}:41:0000512`, folio: '0000512' } });
    expect([abierto.clase, sinCierre.clase]).toEqual(['sin_corte', 'sin_corte']);
    expect(ajeno.clase).toBe('no_efectivo');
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
    expect(t).toMatchObject({ clase: 'convertible', renglones: 1, sin_costo: [] });
  });
});

/**
 * `[CSU.35c]` Casos REALES de la 03, medidos en prod el 2026-12-04 (`kdii` del ODS, la ficha de la sucursal):
 *  · `UD1001-0033139` (26-abr, $23.14): el `40216` no tiene ficha en ninguna sucursal; el `95785` sí (c77 12.57).
 *  · `UD1003-0013874` (25-abr, $368.10, 12 renglones): el `17178` sólo tiene ficha en la 07; en la 03, ninguna.
 * El escritor los rechazaba DESPUÉS de confirmar («no tiene costo estándar (kdii.c77)»); ahora se ven antes, con su causa.
 */
describe('[CSU.35c] un producto sin costo estándar en la ficha de la sucursal', () => {
  const C33139 = crudo({
    folio: '0033139', fecha: '2026-04-26', total: '23.14', saldo: '23.14',
    renglones: [{ r: 1, q: 1, p: 1, i: 5.89, s: '40216', k: null }, { r: 2, q: 1, p: 1, i: 17.25, s: '95785', k: '12.57' }],
  });
  const C13874 = crudo({
    caja: '3', folio: '0013874', fecha: '2026-04-25', total: '368.10', saldo: '368.10',
    renglones: [
      { r: 1, q: 1, p: 1, i: 34.41, s: '92014', k: '24.27' }, { r: 2, q: 2, p: 2, i: 40.98, s: '27028', k: '15.88' },
      { r: 3, q: 1, p: 1, i: 33.78, s: '27117', k: '25.81' }, { r: 4, q: 1, p: 1, i: 21.37, s: '99125', k: '17.05' },
      { r: 5, q: 1, p: 1, i: 25.5, s: '44028', k: '22.54' }, { r: 6, q: 1, p: 1, i: 35.45, s: '99728', k: '27.35' },
      { r: 7, q: 1, p: 1, i: 43.55, s: '17128', k: '29.31' }, { r: 8, q: 1, p: 1, i: 45.88, s: '17178', k: null },
      { r: 9, q: 1, p: 1, i: 51.96, s: '17120', k: '27.59' }, { r: 10, q: 3, p: 3, i: 16.32, s: '83401', k: '5' },
      { r: 11, q: 1, p: 1, i: 5, s: '27031', k: '4' }, { r: 12, q: 2, p: 2, i: 13.9, s: '27029', k: '7.2' },
    ],
  });
  const [T33139, T13874] = armarTicketsSinFactura([C33139, C13874], [], HOY);

  it('UD1001-0033139: cuadra y ninguna factura lo cubre, pero el 40216 no tiene ficha → sin costo, nombrando el producto', () => {
    expect(T33139).toMatchObject({ clase: 'sin_costo', sin_costo: ['40216'], en_factura: 0, importe_sin_factura: 23.14 });
    expect(importeDeClase(T33139)).toBe(23.14);
  });

  it('UD1003-0013874: 11 de 12 renglones con costo; el 17178 sin ficha en la 03 (sólo en la 07) basta para apartarlo', () => {
    expect(T13874).toMatchObject({ clase: 'sin_costo', sin_costo: ['17178'], renglones: 12, importe_renglones: 368.1 });
  });

  it('el mismo ticket con la ficha del 40216 completa → convertible (la clase depende sólo del costo)', () => {
    const [t] = armarTicketsSinFactura([{ ...C33139, renglones: [{ r: 1, q: 1, p: 1, i: 5.89, s: '40216', k: '4.1' }, { r: 2, q: 1, p: 1, i: 17.25, s: '95785', k: '12.57' }] }], [], HOY);
    expect(t).toMatchObject({ clase: 'convertible', sin_costo: [] });
  });

  it('un c77 vacío, en cero, negativo o que no es número no sirve; «.01» sí (así lo guarda el ODS: 219 fichas de la 03)', () => {
    for (const k of ['', '  ', '0', '0.00', '-3', 'abc', null, undefined]) {
      const [t] = armarTicketsSinFactura([crudo({ total: '10', saldo: '10', renglones: [{ r: 1, q: 1, p: 1, i: 10, s: '11111', k }] })], [], HOY);
      expect([k, t.clase, t.sin_costo]).toEqual([k, 'sin_costo', ['11111']]);
    }
    const [t] = armarTicketsSinFactura([crudo({ total: '10', saldo: '10', renglones: [{ r: 1, q: 1, p: 1, i: 10, s: '11111', k: '.01' }] })], [], HOY);
    expect(t.clase).toBe('convertible');
    expect(costoUtil(' 31.9 ')).toBe(true);
    expect(costoUtil(4.1)).toBe(true);
  });

  it('los productos se nombran una vez y en orden; un renglón sin producto se nombra por su número', () => {
    const [t] = armarTicketsSinFactura([crudo({
      total: '30', saldo: '30',
      renglones: [{ r: 1, q: 1, p: 1, i: 10, s: '50000', k: null }, { r: 2, q: 1, p: 1, i: 10, s: '40000', k: '0' }, { r: 3, q: 1, p: 1, i: 5, s: '50000', k: null }, { r: 4, q: 1, p: 1, i: 5, k: null }],
    })], [], HOY);
    expect(t.sin_costo).toEqual(['40000', '50000', 'renglón 4']);
  });

  it('sólo aparta lo que se convertiría: ya facturado, que no cuadra o reciente se quedan en su clase', () => {
    const malo = [{ r: 1, q: 1, p: 1, i: 10, s: '40216', k: null }];
    const [ya] = armarTicketsSinFactura([crudo({ folio: '0000001', total: '10', saldo: '10', renglones: malo })], [{ por: 'c', ticket: '03|1|0000001', renglon: null }], HOY);
    const [noCuadra] = armarTicketsSinFactura([crudo({ total: '12', saldo: '12', renglones: malo })], [], HOY);
    // [CSU.45] Sin espera, lo único «reciente» es una fecha posterior a hoy.
    const [rec] = armarTicketsSinFactura([crudo({ fecha: '2026-12-02', total: '10', saldo: '10', renglones: malo })], [], HOY);
    expect([ya.clase, noCuadra.clase, rec.clase]).toEqual(['ya_facturado', 'no_cuadra', 'reciente']);
    expect(ya.sin_costo).toEqual(['40216']);
  });

  it('el resumen los cuenta aparte, con lo que ninguna factura cubre', () => {
    const r = resumirTicketsSinFactura([T20447, T33139, T13874], HOY);
    expect(r.por_clase).toEqual({ convertible: { tickets: 1, importe: 179.1 }, sin_costo: { tickets: 2, importe: 391.24 } });
    expect(r.dias.map((d) => [d.fecha, Object.keys(d.por_clase)])).toEqual([['2026-03-13', ['convertible']], ['2026-04-25', ['sin_costo']], ['2026-04-26', ['sin_costo']]]);
  });
});

describe('[CSU.35] el resumen', () => {
  // [CSU.45] El de hoy (T42088) ya entra como día; lo único aparte es uno con fecha posterior a hoy.
  const [TFUTURO] = armarTicketsSinFactura([crudo({ caja: '3', folio: '0042999', fecha: '2026-12-02', estado: 'N', total: '50', saldo: '50', renglones: ren(50) })], [], HOY);
  const r = resumirTicketsSinFactura([T20447, T45164, TPARCIAL, T21459, T42088, TFUTURO], HOY);

  it('suma por clase el dinero que pesa cada una', () => {
    expect(r.por_clase).toEqual({
      convertible: { tickets: 2, importe: 299.17 },
      ya_facturado: { tickets: 1, importe: 120.09 },
      parcial: { tickets: 1, importe: 100.77 },
      no_cuadra: { tickets: 1, importe: 462.44 },
      reciente: { tickets: 1, importe: 50 },
    });
    expect(r.por_sucursal['03'].convertible).toEqual({ tickets: 2, importe: 299.17 });
  });

  it('los días van de la fecha más vieja a la más nueva, con el de hoy y sin la fecha posterior a hoy', () => {
    expect(r.dias.map((d) => d.fecha)).toEqual(['2026-03-13', '2026-04-23', '2026-08-15', '2026-08-26', HOY]);
  });
});

describe('[CSU.35] las dos consultas', () => {
  it('la 1 lleva las sucursales una vez', () => {
    expect(parametrosTicketsSinFactura(['03', '07'])).toEqual([['03', '07']]);
    expect((SQL_TICKETS_SIN_FACTURA.match(/\?/g) ?? []).length).toBe(1);
  });

  // `[CSU.GL.6.2]` 5 días antes y 15 después: una global semanal lleva la fecha de su domingo (D17) y se pide hasta dos días después.
  it(`la 2 lleva los días de los tickets −${VENTANA_GLOBAL.antes}/+${VENTANA_GLOBAL.despues} y las llaves, en el orden de sus 5 \`?\``, () => {
    const [s, dias, llaves, s2, llaves2] = parametrosFacturasDeLosTickets(['03'], [C20447, CPARCIAL]);
    expect(s).toEqual(['03']);
    expect(s2).toEqual(['03']);
    expect(dias[0]).toBe('2026-03-08');
    expect(dias).toContain('2026-03-18');
    expect(dias).toContain('2026-08-31');
    expect(dias).toContain('2026-03-28');
    expect(dias).not.toContain('2026-03-29');
    expect(dias).toContain('2026-09-10');
    expect(dias).toHaveLength(42);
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

  it('[CSU.35c] la 1 trae de cada renglón su producto y el costo estándar de la ficha de ESA sucursal (por la llave de kdii)', () => {
    expect(SQL_TICKETS_SIN_FACTURA).toMatch(/'s', btrim\(l\.c8\), 'k', i\.c77/);
    expect(SQL_TICKETS_SIN_FACTURA).toMatch(/LEFT JOIN kepler_ods\.kdii i ON i\.sucursal = l\.sucursal AND i\.c1 = btrim\(l\.c8\)/);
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
