import { armarSolicitudKepler } from '../../expense-proofs/solicitud-kepler/solicitud-kepler.armador';
import {
  CONCEPTOS_DEL_FRENTE, entregasDeLaCompra, facturasDeLasCompras, formaPagoDeLaCuenta, marcaDeLaCompra, proponerCompra, votos,
  type CompraTarjeta, type ConfirmacionCompra, type FacturaRecibida, type ParteReparto,
} from './compras-tarjeta.armador';
import { crucesDelXml, gastoPrevioDe, gastosParecidos, nombraLaFactura, nombreDeCaseta, textoDelGastoPrevio, type DocumentoDeKepler, type UsoDeFactura } from './compras-tarjeta.facturas';

/**
 * `[CB.114]` La factura de cada compra, y si esa factura ya tiene su gasto. ⛔ El repo es público: comercios, RFC, casetas,
 * tarjetas, folios, importes y UUID son INVENTADOS; la forma es la medida en prod el 2026-12-31.
 */
const compra = (o: Partial<CompraTarjeta> = {}): CompraTarjeta => ({
  id: 'l1', cuenta: '4166', fechaBanco: '2026-11-11', fechaCompra: '2026-11-10', fechaDe: 'concepto', importe: 500,
  rfc: 'GDC010101AB1', tarjeta: '1234', comercio: 'GASOLINERA DEL CENTRO', ...o,
});
const uuid = (n: number): string => `aaaaaaaa-bbbb-4ccc-8ddd-0000000000${String(n).padStart(2, '0')}`;
const factura = (n: number, o: Partial<FacturaRecibida> = {}): FacturaRecibida => ({ uuid: uuid(n), rfc: 'GDC010101AB1', total: 500, fecha: '2026-11-10', serie: 'B', folio: `100${n}`, forma_pago: '28', ...o });
const cual = (r: ReturnType<typeof facturasDeLasCompras>, id: string): string => { const x = r.get(id); return x?.estado === 'una' ? x.factura.uuid : String(x?.estado); };

const concepto = (caseta: string, dia: string, base: string, iva: string, clave = '95111603'): string =>
  `<cfdi:Concepto ClaveProdServ="${clave}" Cantidad="1" Descripcion="CRUCE TAG 000 FECHA: ${dia}T08:15:00Z CASETA ${caseta}" Importe="${base}">`
  + `<cfdi:Impuestos><cfdi:Traslados><cfdi:Traslado Base="${base}" Impuesto="002" Importe="${iva}"/></cfdi:Traslados></cfdi:Impuestos></cfdi:Concepto>`;
const xml = (...cs: string[]): string => `<cfdi:Comprobante><cfdi:Conceptos>${cs.join('')}</cfdi:Conceptos></cfdi:Comprobante>`;

describe('[CB.114] las casetas: una factura de otra empresa, con varios cruces', () => {
  const cruces = crucesDelXml(xml(concepto('LAS LOMAS A2', '2026-11-10', '100.00', '16.00'), concepto('EL LLANO', '2026-11-12', '200.00', '32.00')));
  const F: FacturaRecibida = { uuid: uuid(1), rfc: 'CON010101AB1', total: 348, fecha: '2026-11-15', serie: 'P', folio: '900', forma_pago: '28', cruces };
  const c = compra({ comercio: 'PZA COBRO LAS LOMAS', importe: 116, rfc: 'BCO010101AB1' });

  it('lee cada cruce del XML con su caseta (sin el carril), su día y su importe CON IVA', () => {
    expect(cruces).toEqual([{ caseta: 'LAS LOMAS', dia: '2026-11-10', importe: 116 }, { caseta: 'EL LLANO', dia: '2026-11-12', importe: 232 }]);
  });
  it('⛔ lo que no es peaje, o no dice caseta y día, no es un cruce', () => {
    expect(crucesDelXml(xml(concepto('LAS LOMAS', '2026-11-10', '100.00', '16.00', '15101514')))).toEqual([]);
    expect(crucesDelXml(xml(concepto('LAS LOMAS', '2026-11-10', '100.00', '16.00').replace('CASETA', 'PLAZA')))).toEqual([]);
    expect(crucesDelXml(null)).toEqual([]);
  });
  it('el nombre del banco y el de la factura se comparan igual', () => {
    expect(['PZA COBRO LAS LOMAS', 'Plaza de cobro Las Lomas', 'LAS LOMAS AUXILIAR'].map(nombreDeCaseta)).toEqual(['LAS LOMAS', 'LAS LOMAS', 'LAS LOMAS']);
  });
  it('⭐ reconoce la factura de la caseta aunque el RFC sea otro, y dice cuál de sus cruces es', () => {
    const r = facturasDeLasCompras([c], [F]).get('l1');
    expect(r?.estado === 'una' && [r.factura.uuid, r.factura.cruce, r.factura.cruces]).toEqual([uuid(1), cruces[0], undefined]);
  });
  it('⛔ CONTROL: otra caseta, otro importe o dos días de diferencia no son su cruce', () => {
    for (const o of [{ comercio: 'PZA COBRO EL CERRO' }, { importe: 117 }, { fechaCompra: '2026-11-08' }] as Partial<CompraTarjeta>[]) {
      expect(cual(facturasDeLasCompras([{ ...c, ...o }], [F]), 'l1')).toBe('ninguna');
    }
  });
  it('⛔ dos compras del mismo cruce y un solo cruce en la factura: no se elige cuál', () => {
    const r = facturasDeLasCompras([c, { ...c, id: 'l2' }], [F]);
    expect([r.get('l1')?.estado, r.get('l2')?.estado]).toEqual(['varias', 'varias']);
  });
});

describe('[CB.114] las cargas de importe repetido', () => {
  const l1 = compra();
  const l2 = compra({ id: 'l2', fechaCompra: '2026-11-12' });
  it('⭐ dos compras iguales con DOS facturas: a cada una la de su día', () => {
    const r = facturasDeLasCompras([l1, l2], [factura(2, { fecha: '2026-11-12' }), factura(1)], { formaPago: '28' });
    expect([cual(r, 'l1'), cual(r, 'l2')]).toEqual([uuid(1), uuid(2)]);
  });
  it('⛔ si sobra una factura o falta una, no se elige ninguna', () => {
    const sobra = facturasDeLasCompras([l1, l2], [factura(1), factura(2), factura(3)], { formaPago: '28' });
    const falta = facturasDeLasCompras([l1, l2, compra({ id: 'l3' })], [factura(1), factura(2)], { formaPago: '28' });
    expect([cual(sobra, 'l1'), cual(sobra, 'l2'), cual(falta, 'l3')]).toEqual(['varias', 'varias', 'varias']);
  });
  it('⭐ la que se pagó en efectivo no es de la tarjeta: con ella fuera, cuadra', () => {
    const r = facturasDeLasCompras([l1], [factura(1), factura(2, { forma_pago: '01' })], { formaPago: '28' });
    expect(cual(r, 'l1')).toBe(uuid(1));
    expect(cual(facturasDeLasCompras([l1], [factura(1), factura(2, { forma_pago: '99' })], { formaPago: '28' }), 'l1')).toBe('varias');
  });
  it('⭐ la que la Suite ya escribió conserva su factura y deja de competir', () => {
    const r = facturasDeLasCompras([l1, compra({ id: 'l2' })], [factura(1), factura(2)], { fijas: new Map([['l1', uuid(2)]]) });
    expect([cual(r, 'l1'), cual(r, 'l2')]).toEqual([uuid(2), uuid(1)]);
  });
});

const uso = (o: Partial<UsoDeFactura> = {}): UsoDeFactura => ({ via: 'suite', sucursal: '06', gasto: '0000100', solicitud: '0000200', importe: 500, acreedor: 'G0042', marca: null, pago: null, ...o });
const MIA = marcaDeLaCompra('l1');

describe('[CB.114] ⛔⛔ el candado: una factura que ya tiene su gasto no se escribe otra vez', () => {
  const con = (...usos: UsoDeFactura[]): FacturaRecibida => factura(1, { usos });
  it('CONTROL: sin gasto previo se puede escribir', () => {
    expect(gastoPrevioDe(compra(), 'G0042', con(), MIA)).toBeNull();
  });
  it('⭐ un gasto vivo por la misma factura la frena, esté o no pagado', () => {
    expect(gastoPrevioDe(compra(), 'G0042', con(uso()), MIA)).toHaveLength(1);
    expect(gastoPrevioDe(compra(), 'G0042', con(uso({ pago: '0000300' })), MIA)).toHaveLength(1);
  });
  it('lo que escribió esta misma compra no la frena a ella, pero sí a otra', () => {
    expect(gastoPrevioDe(compra(), 'G0042', con(uso({ marca: MIA })), MIA)).toBeNull();
    expect(gastoPrevioDe(compra({ id: 'l2' }), 'G0042', con(uso({ marca: MIA })), marcaDeLaCompra('l2'))).toHaveLength(1);
  });
  it('⛔ el folio de OTRO acreedor es coincidencia; el UUID exacto no lo es', () => {
    expect(gastoPrevioDe(compra(), 'G0042', con(uso({ via: 'referencia', acreedor: 'G0099' })), MIA)).toBeNull();
    expect(gastoPrevioDe(compra(), 'G0042', con(uso({ acreedor: 'G0099' })), MIA)).toHaveLength(1);
  });
  it('⭐ en una factura de casetas los otros cruces caben; el que repite, no', () => {
    const f = factura(1, { total: 348, usos: [uso({ importe: 232 })] });
    expect(gastoPrevioDe({ importe: 116 }, 'G0042', f, MIA)).toBeNull();
    expect(gastoPrevioDe({ importe: 232 }, 'G0042', f, MIA)).toHaveLength(1);
  });
  it('dice cuál es y qué falta: su pago, no otro gasto', () => {
    expect(textoDelGastoPrevio(factura(1), [uso()])).toBe('la factura B1001 ya está en Kepler con el gasto 06-0000100: falta registrar su pago, no otro gasto');
    expect(textoDelGastoPrevio(factura(1), [uso({ pago: '0000300' })])).toMatch(/ya aparece pagada \(pago 0000300\)/);
    expect(textoDelGastoPrevio(factura(1), [uso({ gasto: null })])).toMatch(/la solicitud 06-0000200, todavía sin gasto: no se captura otro gasto/);
  });
});

describe('[CB.114] ¿este documento de Kepler nombra esta factura?', () => {
  const doc = (o: Partial<DocumentoDeKepler> = {}): DocumentoDeKepler => ({
    sucursal: '06', tipo: 10, folio: '0000100', solicitud: '0000200', acreedor: 'G0042', total: 500, fecha: '2026-11-14', referencia: 'B1001', comentario: '', marca: '', ...o,
  });
  it('por el folio, con o sin serie y como se haya tecleado', () => {
    for (const referencia of ['B1001', '1001', 'b 1001', 'B-1001']) expect(nombraLaFactura(doc({ referencia }), factura(1), 500)).toBe(true);
  });
  it('⛔ CONTROL: el folio de al lado, uno que lo contiene o una fecha fuera de ventana no la nombran', () => {
    for (const o of [{ referencia: 'B1002' }, { referencia: '91001' }, { fecha: '2027-06-01' }]) expect(nombraLaFactura(doc(o), factura(1), 500)).toBe(false);
  });
  it('un gasto sin pagar del mismo acreedor e importe es una duda, no una prueba; el que nombra otra factura no cuenta', () => {
    const d = doc({ referencia: 'GASOLINA' });
    expect(gastosParecidos(compra(), 'G0042', factura(1), [d], [factura(1), factura(2)])).toEqual([d]);
    expect(gastosParecidos(compra(), 'G0042', factura(1), [doc({ referencia: 'B1002' })], [factura(1), factura(2)])).toEqual([]);
    expect(gastosParecidos(compra(), 'G0042', factura(1), [doc({ referencia: 'GASOLINA', total: 501 })], [])).toEqual([]);
  });
});

describe('[CB.114] la propuesta y la entrega', () => {
  const [VENTAS] = CONCEPTOS_DEL_FRENTE;
  const parte: ParteReparto = { ...VENTAS, proyecto: '9-50-26-02', departamento: '1-09-50-00', importe: 500 };
  const conf: ConfirmacionCompra = { compra: 'l1', sucursal: '00', acreedor: 'G0042', partes: [parte], factura: { uuid: uuid(1) }, confirmadaPor: 'persona-de-finanzas', confirmadaEn: '2026-12-31T18:00:00Z' };
  type Ctx = Parameters<typeof entregasDeLaCompra>[2];
  const ctx = (o: Partial<Ctx> = {}): Ctx => ({ factura: factura(1), banco: 'BANBAJIO', capturadaEn: { fecha: '2026-12-31', hora: '12:00' }, tipoCuenta: 'bank', ...o });
  const saberTodo = (f: FacturaRecibida, extra: Partial<Parameters<typeof proponerCompra>[1]> = {}) => proponerCompra(compra(), {
    sucursalDeTarjeta: votos([{ llave: '1234', valor: '00' }]), acreedorDeRfc: votos([{ llave: 'GDC010101AB1', valor: 'G0042' }]), factura: { estado: 'una', factura: f },
    anteriores: [{ sucursal: '00', folio: '0000050', fecha: '2026-11-02', tarjeta: '1234', acreedor: 'G0042', total: 500, partes: [parte] }], ...extra,
  });

  it('⭐ con gasto previo la compra deja de estar completa: nunca se escribe sola', () => {
    expect(saberTodo(factura(1))).toMatchObject({ pendientes: [], gasto_previo: null });
    const p = saberTodo(factura(1, { usos: [uso()] }));
    expect(p.gasto_previo).toMatch(/ya está en Kepler con el gasto 06-0000100/);
    expect(p.pendientes[0]).toBe(p.gasto_previo);
  });
  it('⛔ la entrega se niega aunque una persona la confirme; la que ya escribió su gasto y sólo le falta el pago, sigue', () => {
    const f = factura(1, { usos: [uso()] });
    const r = entregasDeLaCompra(compra(), conf, ctx({ factura: f }));
    expect(!r.ok && r.motivos).toEqual([expect.stringMatching(/^No se escribe otro gasto: la factura B1001 ya está en Kepler/)]);
    expect(entregasDeLaCompra(compra(), conf, ctx({ factura: f, gastoYaEscrito: true })).ok).toBe(true);
    expect(entregasDeLaCompra(compra(), conf, ctx()).ok).toBe(true);
  });
  it('la factura de casetas se entrega por su cruce, no por el RFC ni el total de la factura entera', () => {
    const f = factura(1, { rfc: 'CON010101AB1', total: 900, cruces: [{ caseta: 'LAS LOMAS', dia: '2026-11-10', importe: 500 }] });
    expect(entregasDeLaCompra(compra({ comercio: 'PZA COBRO LAS LOMAS' }), conf, ctx({ factura: f })).ok).toBe(true);
    const otra = entregasDeLaCompra(compra({ comercio: 'PZA COBRO EL CERRO' }), conf, ctx({ factura: f }));
    expect(!otra.ok && otra.motivos[0]).toMatch(/no trae un cruce de esa caseta/);
  });

  it('⭐ débito con débito: la tarjeta de una cuenta de banco llega a Kepler como «28», pasando por el armador real', () => {
    const r = entregasDeLaCompra(compra(), conf, ctx());
    const a = r.ok ? armarSolicitudKepler(r.entregas.solicitud) : null;
    expect(a?.ok && a.plan.kdm1['c90']).toBe('28');
  });
  it('⛔ una cuenta de otro tipo no se adivina: no se escribe', () => {
    expect([formaPagoDeLaCuenta('bank'), formaPagoDeLaCuenta('cash'), formaPagoDeLaCuenta(null)]).toEqual(['28', null, null]);
    const r = entregasDeLaCompra(compra(), conf, ctx({ tipoCuenta: 'credito' }));
    expect(!r.ok && r.motivos).toEqual(['La cuenta 4166 es de tipo «credito»: no se sabe si su tarjeta es de débito o de crédito']);
  });
  it('⛔ un código de forma de pago que nadie decodificó no llega a Kepler', () => {
    const r = entregasDeLaCompra(compra(), conf, ctx());
    const a = r.ok ? armarSolicitudKepler({ ...r.entregas.solicitud, codigoFormaPago: '77' }) : null;
    expect(a && !a.ok && a.motivos).toEqual(['Código de forma de pago sin decodificar «77»']);
  });
});
