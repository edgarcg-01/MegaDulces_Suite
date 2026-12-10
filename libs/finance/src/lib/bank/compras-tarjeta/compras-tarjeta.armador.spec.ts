import {
  compraDeTarjeta, CONCEPTOS_DEL_FRENTE, entregasDeLaCompra, facturasDeLasCompras, marcaDeLaCompra, proponerCompra, referenciaDeLaFactura, repartirImporte, repartoPropuesto, votos,
  type CompraTarjeta, type ConfirmacionCompra, type FacturaRecibida, type GastoAnterior, type ParteReparto,
} from './compras-tarjeta.armador';

/**
 * `[CB.111]` Las compras con la tarjeta empresarial en el idioma de Kepler. ⛔ El repo es público: comercios, RFC,
 * tarjetas, acreedores y UUID de estas pruebas son INVENTADOS; la forma es la medida en `kepler_ods` el 2026-12-07.
 */
const RENGLON = {
  id: 'l1', cuenta: '4166', fecha: '2026-11-11', entra: 0, sale: 1699.55,
  concepto: 'Compra - Disposicion por POS por (1,699.55) mxn en GASOLINERA DEL CENTRO | 10nov2026 RFC GDC 010101AB1 Tarjeta 4000000000001234 | Recibo # 1234567890123',
};
const compra = (o: Partial<CompraTarjeta> = {}): CompraTarjeta => ({
  id: 'l1', cuenta: '4166', fechaBanco: '2026-11-11', fechaCompra: '2026-11-10', fechaDe: 'concepto', importe: 1699.55,
  rfc: 'GDC010101AB1', tarjeta: '1234', comercio: 'GASOLINERA DEL CENTRO', ...o,
});
const [VENTAS, TRASPASO, , CASETAS] = CONCEPTOS_DEL_FRENTE;
const parte = (c: typeof VENTAS, importe: number, o: Partial<ParteReparto> = {}): ParteReparto => ({ ...c, proyecto: '9-50-26-02', departamento: '1-09-50-00', importe, ...o });
const UUID = 'aaaaaaaa-bbbb-4ccc-8ddd-0123456789ab';
const confirmacion = (o: Partial<ConfirmacionCompra> = {}): ConfirmacionCompra => ({
  compra: 'l1', sucursal: '00', acreedor: 'G0042', partes: [parte(TRASPASO, 1000), parte(VENTAS, 699.55)], factura: { uuid: UUID },
  confirmadaPor: 'persona-de-finanzas', confirmadaEn: '2026-12-07T18:00:00Z', ...o,
});

describe('[CB.111] compraDeTarjeta — el renglón del banco', () => {
  it('lee importe, comercio, RFC, los últimos 4 de la tarjeta y la fecha de la compra (el día antes del cargo)', () => {
    const r = compraDeTarjeta(RENGLON);
    expect(r).toEqual({ ok: true, compra: compra() });
  });

  it('nunca guarda el número completo de la tarjeta', () => {
    const r = compraDeTarjeta(RENGLON);
    expect(JSON.stringify(r)).not.toContain('4000000000001234');
  });

  it('un renglón que no es compra con tarjeta: null (no es asunto de este armador)', () => {
    expect(compraDeTarjeta({ ...RENGLON, concepto: 'SPEI RECIBIDO DE CLIENTE' })).toBeNull();
  });

  it('sin RFC: se detiene con su motivo (7 de 407 en noviembre)', () => {
    const r = compraDeTarjeta({ ...RENGLON, concepto: 'Compra - Disposicion por POS por (1,699.55) mxn en CASETA 123 Com:4567890 | Recibo # 1' });
    expect(r).toEqual({ ok: false, id: 'l1', motivo: 'el renglón no trae el RFC del comercio' });
  });

  it('si el concepto y el cargo no dicen el mismo importe, no se elige uno', () => {
    const r = compraDeTarjeta({ ...RENGLON, sale: 1699.5 });
    expect(r && !r.ok && r.motivo).toMatch(/el concepto dice 1,699.55 y el banco cargó 1699.50/);
  });

  it('una devolución no es una compra', () => {
    const r = compraDeTarjeta({ ...RENGLON, entra: 1699.55, sale: 0 });
    expect(r && !r.ok && r.motivo).toMatch(/no es un cargo/);
  });

  it('una fecha del concepto posterior al cargo, o de más de 7 días antes, no se cree: se usa la del banco y se declara', () => {
    const despues = compraDeTarjeta({ ...RENGLON, concepto: RENGLON.concepto.replace('10nov2026', '12nov2026') });
    expect(despues && despues.ok && [despues.compra.fechaCompra, despues.compra.fechaDe]).toEqual(['2026-11-11', 'banco']);
    const vieja = compraDeTarjeta({ ...RENGLON, concepto: RENGLON.concepto.replace('10nov2026', '01nov2026') });
    expect(vieja && vieja.ok && vieja.compra.fechaDe).toBe('banco');
  });
});

describe('[CB.111] votos — proponer, no decidir', () => {
  it('la moda con su evidencia', () => {
    const v = votos([{ llave: '1234', valor: '00' }, { llave: '1234', valor: '00' }, { llave: '1234', valor: '06' }]);
    expect(v.get('1234')).toEqual({ valor: '00', evidencia: 2, de: 3 });
  });
  it('un empate en la cima no propone nada', () => {
    const v = votos([{ llave: '1234', valor: '00' }, { llave: '1234', valor: '06' }]);
    expect(v.has('1234')).toBe(false);
  });
});

describe('[CB.111] facturasDeLasCompras — uno a uno', () => {
  const f = (o: Partial<FacturaRecibida> = {}): FacturaRecibida => ({ uuid: UUID, rfc: 'GDC010101AB1', total: 1699.55, fecha: '2026-11-10', ...o });
  it('la factura del mismo comercio, al centavo y ±3 días', () => {
    expect(facturasDeLasCompras([compra()], [f()]).get('l1')).toEqual({ estado: 'una', factura: f() });
  });
  it('control: un centavo de diferencia, otro RFC o 4 días después ya no es su factura', () => {
    expect(facturasDeLasCompras([compra()], [f({ total: 1699.57 }), f({ rfc: 'OTR010101AB1' }), f({ fecha: '2026-11-14' })]).get('l1')).toEqual({ estado: 'ninguna' });
  });
  it('una factura que podría ser de dos compras no es de ninguna', () => {
    const r = facturasDeLasCompras([compra(), compra({ id: 'l2' })], [f()]);
    expect(r.get('l1')?.estado).toBe('varias');
    expect(r.get('l2')?.estado).toBe('varias');
  });
});

describe('[CB.111] el reparto (DTJ5): se propone, nunca se da por bueno', () => {
  it('repartirImporte reparte al centavo y la suma da exacto', () => {
    const r = repartirImporte([679.82, 645.82, 203.95, 169.96], 1000)!;
    expect(r.reduce((s, x) => s + Math.round(x * 100), 0)).toBe(100000);
    expect(repartirImporte([1, 1, 1], 100)).toEqual([33.34, 33.33, 33.33]);
    expect(repartirImporte([1, 0], 100)).toBeNull();
  });

  const anterior = (o: Partial<GastoAnterior> = {}): GastoAnterior => ({
    sucursal: '00', folio: '0009616', fecha: '2026-11-02', tarjeta: '1234', acreedor: 'G0042', total: 200,
    partes: [parte(TRASPASO, 150), parte(VENTAS, 50)], ...o,
  });
  it('propone el reparto MÁS FRECUENTE de esa tarjeta y ese comercio, con las proporciones de su gasto más reciente', () => {
    const r = repartoPropuesto(compra({ importe: 1000 }), 'G0042', [
      anterior({ folio: '0009000', fecha: '2026-10-30', partes: [parte(TRASPASO, 100), parte(VENTAS, 100)] }),
      anterior(),
      anterior({ folio: '0009700', fecha: '2026-11-05', partes: [parte(CASETAS, 200)] }),
      anterior({ tarjeta: '9999', fecha: '2026-11-09', partes: [parte(CASETAS, 200)] }),
    ]);
    expect(r?.de).toEqual({ sucursal: '00', folio: '0009616', fecha: '2026-11-02' });
    expect(r?.partes.map((p) => [p.concepto, p.importe])).toEqual([['514', 750], ['078', 250]]);
    expect([r?.base, r?.evidencia, r?.de_total]).toEqual(['tarjeta_y_comercio', 2, 3]);
  });
  it('en empate de frecuencia gana la forma más reciente', () => {
    const r = repartoPropuesto(compra(), 'G0042', [anterior(), anterior({ folio: '0009700', fecha: '2026-11-05', partes: [parte(CASETAS, 200)] })]);
    expect(r?.partes.map((p) => p.concepto)).toEqual(['123']);
  });
  it('sin historia de la pareja, propone el de la tarjeta con otro comercio y lo dice', () => {
    const r = repartoPropuesto(compra(), 'G0042', [anterior({ acreedor: 'G0001' })]);
    expect([r?.base, r?.partes.length]).toEqual(['tarjeta', 2]);
    expect(repartoPropuesto(compra(), null, [anterior()])?.base).toBe('tarjeta');
  });
  it('sin historia de la tarjeta, no propone (la persona reparte)', () => {
    expect(repartoPropuesto(compra(), 'G0042', [anterior({ tarjeta: '9999' })])).toBeNull();
  });

  it('proponerCompra junta lo que se sabe y dice en palabras lo que falta decidir', () => {
    const p = proponerCompra(compra(), {
      sucursalDeTarjeta: votos([{ llave: '1234', valor: '00' }]),
      acreedorDeRfc: new Map(),
      factura: { estado: 'ninguna' },
      anteriores: [anterior({ tarjeta: '9999' })],
    });
    expect(p.sucursal?.valor).toBe('00');
    expect(p.acreedor).toBeNull();
    expect(p.reparto).toBeNull();
    expect(p.pendientes).toEqual([
      'el RFC del comercio no tiene acreedor en Kepler: darlo de alta o elegirlo',
      'la factura del comercio no ha llegado: esperarla o confirmar «sin factura»',
      'esta tarjeta no tiene un reparto anterior: repartir el gasto',
    ]);
  });

  it('con todo sabido, no queda nada pendiente: sólo confirmar', () => {
    const p = proponerCompra(compra(), {
      sucursalDeTarjeta: votos([{ llave: '1234', valor: '00' }]),
      acreedorDeRfc: votos([{ llave: 'GDC010101AB1', valor: 'G0042' }]),
      factura: { estado: 'una', factura: { uuid: UUID, rfc: 'GDC010101AB1', total: 1699.55, fecha: '2026-11-10' } },
      anteriores: [anterior()],
    });
    expect(p.pendientes).toEqual([]);
  });
});

describe('[CB.112] entregasDeLaCompra — las tres entregas, sólo desde una confirmación', () => {
  const FACTURA: FacturaRecibida = { uuid: UUID, rfc: 'GDC010101AB1', total: 1699.55, fecha: '2026-11-10', serie: 'B', folio: '10233' };
  const ctx = (o: Partial<Parameters<typeof entregasDeLaCompra>[2]> = {}): Parameters<typeof entregasDeLaCompra>[2] => ({
    factura: FACTURA, banco: 'BANBAJIO', capturadaEn: { fecha: '2026-12-07', hora: '18:00' }, ...o,
  });

  it('solicitud, gasto y un pago con la forma medida: sin IVA, un renglón por parte, pago «TARJETA» de la cuenta de la tarjeta', () => {
    const r = entregasDeLaCompra(compra(), confirmacion(), ctx());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const { solicitud, gasto, pagos, total, iva, llave, sucursal } = r.entregas;
    expect([llave, sucursal, total, iva]).toEqual(['l1', '00', 1699.55, 0]);
    expect(solicitud).toMatchObject({
      sucursal: '00', acreedor: 'G0042', fechaSolicitud: '2026-11-10', fechaPago: '2026-11-10', iva: 0, estado: 'A',
      comentario: 'TARJETA 1234 COMPRA 10/11/2026', solicita: 'persona-de-finanzas', formaPago: 'tarjeta', sinDocumentoQueAmpare: false,
      comprobante: { tipo: 'cfdi', folio: 'B10233', fecha: '2026-11-10', uuid: UUID },
    });
    expect(solicitud.marca).toMatch(/^SUITE SG-[0-9A-F]{8}$/);
    expect(solicitud.renglones).toEqual([
      { concepto: '514', proyecto: '9-50-26-02', departamento: '1-09-50-00', importe: 1000, descripcion: null },
      { concepto: '078', proyecto: '9-50-26-02', departamento: '1-09-50-00', importe: 699.55, descripcion: null },
    ]);
    expect(gasto).toEqual({ fecha: '2026-11-10', esperado: { total: 1699.55, acreedor: 'G0042', fecha: '2026-11-10' } });
    expect(pagos).toEqual([{ cargoId: 'l1', fecha: '2026-11-11', importe: 1699.55, referencia: 'TARJETA', cuenta: '4166', banco: 'BANBAJIO' }]);
  });

  it('la marca es la misma para la misma compra y distinta entre compras (la busca el escritor antes de escribir)', () => {
    expect(marcaDeLaCompra('l1')).toBe(marcaDeLaCompra(' l1 '));
    expect(marcaDeLaCompra('l1')).not.toBe(marcaDeLaCompra('l2'));
  });

  it('la referencia es la serie y folio de la factura; sin folio, el final del UUID; sin factura, lo dice', () => {
    expect(referenciaDeLaFactura(FACTURA)).toBe('B10233');
    expect(referenciaDeLaFactura({ uuid: UUID })).toBe('456789ab');
    expect(referenciaDeLaFactura(null)).toBe('SIN FACTURA');
  });

  it('«sin factura» confirmado: se DECLARA sin documento que ampare, y la unidad, si se dio, va al comentario', () => {
    const r = entregasDeLaCompra(compra(), confirmacion({ unidad: 'torton 12', factura: 'sin_factura' }), ctx({ factura: null }));
    expect(r.ok && [r.entregas.solicitud.comentario, r.entregas.solicitud.sinDocumentoQueAmpare, r.entregas.solicitud.comprobante])
      .toEqual(['TORTON 12', true, { tipo: 'ticket', folio: 'SIN FACTURA', fecha: null, uuid: null }]);
  });

  it('si la fecha salió del banco, el comentario dice CARGO y no afirma el día de la compra', () => {
    const r = entregasDeLaCompra(compra({ fechaCompra: '2026-11-11', fechaDe: 'banco' }), confirmacion(), ctx());
    expect(r.ok && r.entregas.solicitud.comentario).toBe('TARJETA 1234 CARGO 11/11/2026');
  });

  it('⛔ un reparto que no suma la compra no se entrega (ni por un centavo)', () => {
    const r = entregasDeLaCompra(compra(), confirmacion({ partes: [parte(TRASPASO, 1000), parte(VENTAS, 699.54)] }), ctx());
    expect(r).toEqual({ ok: false, fueraDelFrente: false, motivos: ['El reparto suma 1699.54 y la compra es de 1699.55'] });
  });

  it('⛔ lo que no es combustible ni casetas queda fuera del frente: lleva IVA y lo captura Finanzas', () => {
    const internet: ParteReparto = { concepto: '144', cuenta: '603-004', texto: 'SERVICIO DE INTERNET', proyecto: 'x', departamento: 'y', importe: 1699.55 };
    const r = entregasDeLaCompra(compra(), confirmacion({ partes: [internet] }), ctx());
    expect(!r.ok && r.fueraDelFrente).toBe(true);
  });

  it('⛔ un concepto del frente con otra cuenta tampoco pasa: concepto, cuenta y texto van juntos', () => {
    const r = entregasDeLaCompra(compra(), confirmacion({ partes: [parte({ ...VENTAS, cuenta: '514-002' }, 1699.55)] }), ctx());
    expect(!r.ok && r.fueraDelFrente).toBe(true);
  });

  it('⛔ sin quién y cuándo confirmó, no hay entregas', () => {
    const r = entregasDeLaCompra(compra(), confirmacion({ confirmadaPor: ' ', confirmadaEn: 'ayer' }), ctx());
    expect(!r.ok && r.motivos).toEqual(['La confirmación no dice quién la dio', 'La confirmación no tiene fecha válida «ayer»']);
  });

  it('⛔ la confirmación de otra compra, un acreedor que no es de gasto o una cuenta sin banco: motivos', () => {
    const r = entregasDeLaCompra(compra(), confirmacion({ compra: 'l9', acreedor: 'C0001' }), ctx({ banco: ' ' }));
    expect(!r.ok && r.motivos).toEqual([
      'La confirmación es de la compra l9 y no de l1',
      'El acreedor «C0001» no es un acreedor de gasto (G…)',
      'La cuenta de la tarjeta no dice su banco: el escritor del pago no podría resolverla',
    ]);
  });

  it('⛔ la factura confirmada tiene que existir y ser del mismo comercio y del mismo importe', () => {
    const sinEsa = entregasDeLaCompra(compra(), confirmacion(), ctx({ factura: null }));
    expect(!sinEsa.ok && sinEsa.motivos).toEqual([`La factura ${UUID} no está en las facturas recibidas`]);
    const otra = entregasDeLaCompra(compra(), confirmacion(), ctx({ factura: { ...FACTURA, rfc: 'OTR010101AB1', total: 1699.57 } }));
    expect(!otra.ok && otra.motivos).toEqual([
      `La factura ${UUID} es de otro emisor que el comercio de la compra`,
      `La factura ${UUID} es por 1699.57 y la compra por 1699.55`,
    ]);
    const noUuid = entregasDeLaCompra(compra(), confirmacion({ factura: { uuid: 'b89d-1118' } }), ctx());
    expect(!noUuid.ok && noUuid.motivos).toEqual(['La factura «b89d-1118» no es un UUID']);
  });

  it('⛔ «sin factura» con una factura en la mano es una confirmación que no corresponde', () => {
    const r = entregasDeLaCompra(compra(), confirmacion({ factura: 'sin_factura' }), ctx());
    expect(!r.ok && r.motivos).toEqual(['Se confirmó «sin factura» y sin embargo llegó una factura: la confirmación no es de esta compra']);
  });
  it('⛔ una factura que la norma fiscal frena (cancelada, S01, otro régimen) no se entrega, y el motivo es el de la norma', () => {
    const r = entregasDeLaCompra(compra(), confirmacion(), ctx({ factura: { ...FACTURA, freno: 'Es S01, sin efectos fiscales (se decide en Finanzas › Facturas fuera de norma)' } }));
    expect(!r.ok && r.motivos).toEqual([`La factura ${UUID} no se puede usar para registrar el gasto: Es S01, sin efectos fiscales (se decide en Finanzas › Facturas fuera de norma)`]);
    expect(entregasDeLaCompra(compra(), confirmacion(), ctx({ factura: { ...FACTURA, freno: null } })).ok).toBe(true);
  });
});
