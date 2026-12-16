import { casarComprobantesConPagos, segundaPrueba, type ComprobanteBanco, type PagoPorComprobante } from './validacion-pago.contract';

/**
 * `[PGP.261]` **Un pago que nadie preparó casa con su PDF si hay una segunda prueba** (DA5, Edgar 2026-12-15). El caso que
 * lo pidió: 5 pagos sin preparar y sus 5 PDF en la carpeta del banco; en bloque daban `sin_pago` y en su renglón ligaban.
 */
const CLABE = '072180001112223334';
const pago = (o: Partial<PagoPorComprobante> = {}): PagoPorComprobante => ({
  id: 'P1', dia: '2026-12-15', importe: 48250.75, cuenta_id: null, metodo: null, autorizado: false, con_comprobante: false,
  pruebas: { cuentas: [CLABE], folios: ['0000198553', 'F-4471'] }, ...o,
});
const comp = (o: Partial<ComprobanteBanco> = {}): ComprobanteBanco => ({
  id: 'C1', cuenta_id: 'BBVA4176', fecha: '2026-12-15', importe: 48250.75, cuenta_destino: CLABE, concepto: 'PAGO DE FACTURAS', ...o,
});
const casar = (cs: ComprobanteBanco[], ps: PagoPorComprobante[]) => casarComprobantesConPagos(cs, ps);
const uno = (c: Partial<ComprobanteBanco>, ...ps: PagoPorComprobante[]) => casar([comp(c)], ps).get('C1');

describe('[PGP.261] un pago sin preparar casa con la segunda prueba', () => {
  it('⭐ por la cuenta que recibió el dinero: casa, fija la cuenta de origen y dice qué lo reconoció', () => {
    expect(uno({}, pago())).toEqual({
      estado: 'casa', pago_id: 'P1', motivo: null, sin_autorizar: true, fija_cuenta: 'BBVA4176', prueba: { por: 'cuenta_destino', valor: CLABE },
    });
  });
  it('⭐ por un folio de factura escrito en el concepto, el de Kepler o el del proveedor', () => {
    expect(uno({ cuenta_destino: null, concepto: 'FACT 198553 198554' }, pago())).toMatchObject({ estado: 'casa', prueba: { por: 'folio', valor: '198553' } });
    expect(uno({ cuenta_destino: null, concepto: 'PAGO F4471' }, pago())).toMatchObject({ estado: 'casa', prueba: { por: 'folio', valor: '4471' } });
  });
  it('⛔ sin segunda prueba no casa: pregunta, y no dice de qué pago es', () => {
    expect(uno({ cuenta_destino: null }, pago())).toMatchObject({ estado: 'falta_prueba', pago_id: null });
    expect(uno({ cuenta_destino: '014180009998887776', concepto: 'PAGO 777888' }, pago())).toMatchObject({ estado: 'falta_prueba', pago_id: null });
    expect(uno({}, pago({ pruebas: null }))).toMatchObject({ estado: 'falta_prueba', pago_id: null });
  });
  it('⛔ la segunda prueba no afloja las otras tres: otro importe, otro día u otra cuenta preparada', () => {
    expect(uno({ importe: 48252 }, pago())!.estado).toBe('sin_pago');
    expect(uno({ fecha: '2026-12-21' }, pago())!.estado).toBe('sin_pago');
    expect(uno({}, pago({ cuenta_id: 'SANT2169' }))!.estado).toBe('sin_pago');
  });
  it('⛔ sin una cuenta nuestra de origen no casa aunque el destino coincida', () => {
    expect(uno({ cuenta_id: null }, pago())!.estado).toBe('sin_lectura');
  });
  it('⛔ el mismo importe a dos proveedores: cada PDF va al suyo, y el que no trae prueba pregunta', () => {
    const otro = pago({ id: 'P2', pruebas: { cuentas: ['014180009998887776'], folios: ['9911'] } });
    const m = casar([comp(), comp({ id: 'C2', cuenta_destino: '014180009998887776' }), comp({ id: 'C3', cuenta_destino: null })], [pago(), otro]);
    expect(m.get('C1')).toMatchObject({ estado: 'casa', pago_id: 'P1' });
    expect(m.get('C2')).toMatchObject({ estado: 'casa', pago_id: 'P2' });
    expect(m.get('C3')).toMatchObject({ estado: 'falta_prueba', pago_id: null });
  });
  it('⛔ dos pagos iguales al mismo proveedor: la cuenta no los distingue, el folio sí', () => {
    const gemelo = pago({ id: 'P2', pruebas: { cuentas: [CLABE], folios: ['198600'] } });
    expect(uno({}, pago(), gemelo)).toMatchObject({ estado: 'varios', pago_id: null });
    expect(uno({ cuenta_destino: null, concepto: 'FACT 198600' }, pago(), gemelo)).toMatchObject({ estado: 'casa', pago_id: 'P2' });
  });
  it('⛔ uno preparado con esa cuenta y otro sin preparar que también prueba ser el suyo: no se adivina', () => {
    expect(uno({}, pago(), pago({ id: 'P2', cuenta_id: 'BBVA4176' }))).toMatchObject({ estado: 'varios', pago_id: null });
  });
  it('el preparado con esa cuenta sigue casando solo si el otro no prueba nada', () => {
    expect(uno({ cuenta_destino: null }, pago(), pago({ id: 'P2', cuenta_id: 'BBVA4176' }))).toMatchObject({ estado: 'casa', pago_id: 'P2' });
  });
  it('⭐ el segundo PDF de dos pagos iguales va al que falta, aunque el primero ya tenga el suyo', () => {
    const yaLigado = pago({ cuenta_id: 'BBVA4176', con_comprobante: true });
    const falta = pago({ id: 'P2', pruebas: { cuentas: [CLABE], folios: ['198600'] } });
    expect(uno({ cuenta_destino: null, concepto: 'FACT 198600' }, yaLigado, falta)).toMatchObject({ estado: 'casa', pago_id: 'P2' });
    expect(uno({ cuenta_destino: null }, yaLigado, falta)).toMatchObject({ estado: 'falta_prueba', pago_id: null });
  });
  it('⛔ un pago sin preparar que ya tiene comprobante no recibe otro', () => {
    expect(uno({}, pago({ con_comprobante: true }))).toMatchObject({ estado: 'ya_tiene', pago_id: 'P1' });
    expect(uno({ cuenta_destino: null }, pago({ con_comprobante: true }))).toMatchObject({ estado: 'ya_tiene', pago_id: 'P1' });
  });
  it('⛔ dos PDF para el mismo pago sin preparar: ninguno casa', () => {
    const m = casar([comp(), comp({ id: 'C2' })], [pago()]);
    expect([m.get('C1')!.estado, m.get('C2')!.estado]).toEqual(['disputado', 'disputado']);
  });
  it('⛔ efectivo y cheque siguen fuera', () => {
    expect(uno({}, pago({ metodo: 'efectivo' }))!.estado).toBe('sin_pago');
    expect(uno({}, pago({ metodo: 'cheque' }))!.estado).toBe('sin_pago');
  });
});

describe('[PGP.261] segundaPrueba', () => {
  const p = { cuentas: [CLABE], folios: ['0000198553'] };
  it('un número de cuenta dentro de la CLABE es la misma cuenta (traspaso al mismo banco)', () => {
    expect(segundaPrueba({ cuenta_destino: '0111222333', concepto: null }, p)).toMatchObject({ por: 'cuenta_destino' });
  });
  it('⛔ una cuenta a medias no prueba nada', () => {
    expect(segundaPrueba({ cuenta_destino: '···3334', concepto: null }, p)).toBeNull();
    expect(segundaPrueba({ cuenta_destino: CLABE, concepto: null }, { cuentas: ['3334', ''], folios: [] })).toBeNull();
  });
  it('⛔ el folio va completo: ni su final ni un número de dos dígitos', () => {
    expect(segundaPrueba({ cuenta_destino: null, concepto: 'FACT 553' }, p)).toBeNull();
    expect(segundaPrueba({ cuenta_destino: null, concepto: 'PAGO 12' }, { cuentas: [], folios: ['12'] })).toBeNull();
  });
});
