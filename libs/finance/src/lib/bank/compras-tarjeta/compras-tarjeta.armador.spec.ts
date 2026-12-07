import {
  armarCompraTarjeta, compraDeTarjeta, CONCEPTOS_DEL_FRENTE, facturasDeLasCompras, proponerCompra, repartirImporte, repartoPropuesto, votos,
  type CompraTarjeta, type ConfirmacionCompra, type FacturaRecibida, type GastoAnterior, type ParteReparto, type PlantillaCompraTarjeta,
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
const plantilla = (o: Partial<PlantillaCompraTarjeta> = {}): PlantillaCompraTarjeta => ({
  acreedor: 'G0042', nombre: 'GASOLINERA DEL CENTRO SA DE CV', domicilio: ['AV SIEMPRE VIVA 1', 'COL CENTRO', 'MORELIA MICH'], cuentaAcreedor: '203',
  areaGasto: 'FINANZAS', textoGasto: 'USUARIO_A', textoPago: 'USUARIO A', claseGasto: '01', conceptoPago: '008', bancoPago: '030', ...o,
});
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
  it('propone el ÚLTIMO reparto de esa tarjeta y ese comercio, llevado al importe', () => {
    const r = repartoPropuesto(compra({ importe: 1000 }), 'G0042', [
      anterior({ folio: '0009000', fecha: '2026-10-30', partes: [parte(CASETAS, 200)] }),
      anterior(),
      anterior({ tarjeta: '9999', fecha: '2026-11-09', partes: [parte(CASETAS, 200)] }),
    ]);
    expect(r?.de).toEqual({ sucursal: '00', folio: '0009616', fecha: '2026-11-02' });
    expect(r?.partes.map((p) => [p.concepto, p.importe])).toEqual([['514', 750], ['078', 250]]);
  });
  it('sin historia de la pareja, no propone (la persona reparte)', () => {
    expect(repartoPropuesto(compra(), 'G0042', [anterior({ acreedor: 'G0001' })])).toBeNull();
  });

  it('proponerCompra junta lo que se sabe y dice en palabras lo que falta decidir', () => {
    const p = proponerCompra(compra(), {
      sucursalDeTarjeta: votos([{ llave: '1234', valor: '00' }]),
      acreedorDeRfc: new Map(),
      factura: { estado: 'ninguna' },
      anteriores: [anterior()],
    });
    expect(p.sucursal?.valor).toBe('00');
    expect(p.acreedor).toBeNull();
    expect(p.reparto).toBeNull();
    expect(p.pendientes).toEqual([
      'el RFC del comercio no tiene acreedor en Kepler: darlo de alta o elegirlo',
      'la factura del comercio no ha llegado: esperarla o confirmar «sin factura»',
      'esta tarjeta y este comercio no tienen un reparto anterior: repartir el gasto',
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

describe('[CB.111] armarCompraTarjeta — la cadena que Finanzas captura a mano', () => {
  it('solicitud, gasto y pago con la forma medida: sin IVA, un renglón por parte, pago «TARJETA» de la cuenta de la tarjeta', () => {
    const r = armarCompraTarjeta(compra(), confirmacion(), plantilla());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const { solicitud, gasto, pagos, total, iva } = r.plan;
    expect([total, iva]).toEqual([1699.55, 0]);
    expect(gasto.kdm1).toMatchObject({ c9: '2026-11-10', c10: 'G0042', c11: '456789ab', c14: 0, c16: 1699.55, c22: 'GDC010101AB1', c31: 'Gas', c37: 15, c42: 1699.55, c43: 'N', c90: '01', c67: 'SUITE' });
    expect(gasto.kdm1.c24).toBe('TARJETA 1234 COMPRA 10/11/2026');
    expect(solicitud.kdm1).toMatchObject({ c31: 'Sol', c43: 'F', c16: 1699.55 });
    expect(gasto.kdm6.map((x) => [x.c8, x.c12, x.c11])).toEqual([['514-002', '514', 1000], ['611-006', '078', 699.55]]);
    expect(gasto.kdm6.reduce((s, x) => s + Math.round(Number(x.c11) * 100), 0)).toBe(169955);
    // Póliza D: abono al acreedor por el total, un cargo por parte con su departamento, concepto y proyecto; cuadra.
    const pol = gasto.poliza.renglones;
    expect(pol.map((x) => [x.c3, x.c4, x.c5])).toEqual([['203', 'A', 1699.55], ['514-002', 'C', 1000], ['611-006', 'C', 699.55]]);
    expect(pol[1]).toMatchObject({ c13: '1-09-50-00', c20: '514', c21: '9-50-26-02' });
    const lado = (l: string): number => pol.filter((x) => x.c4 === l).reduce((s, x) => s + Math.round(Number(x.c5) * 100), 0);
    expect(lado('C')).toBe(lado('A'));
    // Un pago, con la fecha del cargo, de la cuenta de la tarjeta; póliza E 201/102 aunque el gasto abone 203.
    expect(pagos).toHaveLength(1);
    expect(pagos[0].cargo).toBe('l1');
    expect(pagos[0].kdm1).toMatchObject({ c9: '2026-11-11', c11: 'TARJETA', c12: '008', c16: 1699.55, c31: 'Tra', c45: '4166', c85: '030', c81: 0, c82: 0 });
    expect(pagos[0].kdxf).toMatchObject({ c1: '00', c2: 'G0042', c7: 10, c10: 1699.55 });
    expect(pagos[0].poliza.renglones.map((x) => [x.c3, x.c4])).toEqual([['201', 'C'], ['102', 'A']]);
  });

  it('la unidad, si la persona la dio, va al comentario; sin factura, la referencia lo dice', () => {
    const r = armarCompraTarjeta(compra(), confirmacion({ unidad: 'torton 12', factura: 'sin_factura' }), plantilla());
    expect(r.ok && [r.plan.gasto.kdm1.c24, r.plan.gasto.kdm1.c11]).toEqual(['TORTON 12', 'SIN FACTURA']);
  });

  it('si la fecha salió del banco, el comentario dice CARGO y no afirma el día de la compra', () => {
    const r = armarCompraTarjeta(compra({ fechaCompra: '2026-11-11', fechaDe: 'banco' }), confirmacion(), plantilla());
    expect(r.ok && r.plan.gasto.kdm1.c24).toBe('TARJETA 1234 CARGO 11/11/2026');
  });

  it('⛔ un reparto que no suma la compra no se arma (ni por un centavo)', () => {
    const r = armarCompraTarjeta(compra(), confirmacion({ partes: [parte(TRASPASO, 1000), parte(VENTAS, 699.54)] }), plantilla());
    expect(r).toEqual({ ok: false, fueraDelFrente: false, motivos: ['El reparto suma 1699.54 y la compra es de 1699.55'] });
  });

  it('⛔ lo que no es combustible ni casetas queda fuera del frente: lleva IVA y lo captura Finanzas', () => {
    const internet: ParteReparto = { concepto: '144', cuenta: '603-004', texto: 'SERVICIO DE INTERNET', proyecto: 'x', departamento: 'y', importe: 1699.55 };
    const r = armarCompraTarjeta(compra(), confirmacion({ partes: [internet] }), plantilla());
    expect(r.ok).toBe(false);
    expect(!r.ok && r.fueraDelFrente).toBe(true);
  });

  it('⛔ un concepto del frente con otra cuenta tampoco pasa: concepto, cuenta y texto van juntos', () => {
    const r = armarCompraTarjeta(compra(), confirmacion({ partes: [parte({ ...VENTAS, cuenta: '514-002' }, 1699.55)] }), plantilla());
    expect(!r.ok && r.fueraDelFrente).toBe(true);
  });

  it('⛔ sin quién y cuándo confirmó, no hay plan', () => {
    const r = armarCompraTarjeta(compra(), confirmacion({ confirmadaPor: ' ', confirmadaEn: 'ayer' }), plantilla());
    expect(!r.ok && r.motivos).toEqual(['La confirmación no dice quién la dio', 'La confirmación no tiene fecha válida «ayer»']);
  });

  it('⛔ la confirmación de otra compra, otro acreedor que la plantilla, o una plantilla incompleta: motivos, no plan', () => {
    const r = armarCompraTarjeta(compra(), confirmacion({ compra: 'l9', acreedor: 'G0001' }), plantilla({ conceptoPago: '', cuentaAcreedor: '102' }));
    expect(!r.ok && r.motivos).toEqual([
      'La confirmación es de la compra l9 y no de l1',
      'La plantilla es del acreedor G0042 y la compra se confirmó a G0001',
      'La plantilla del acreedor no trae conceptoPago: no se copia de otro',
      'La cuenta del acreedor «102» no es 201 ni 203',
    ]);
  });

  it('⛔ una factura que no es un UUID no se liga', () => {
    const r = armarCompraTarjeta(compra(), confirmacion({ factura: { uuid: 'b89d-1118' } }), plantilla());
    expect(!r.ok && r.motivos).toEqual(['La factura «b89d-1118» no es un UUID']);
  });
});
