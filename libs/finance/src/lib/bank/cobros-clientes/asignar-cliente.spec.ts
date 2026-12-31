import type { FacturaQueCuadra } from '../../collection-deposits/facturas-que-cuadran';
import { armarSinCliente, asignarCliente, cobrosIgualesEnKepler, entraASinCliente, porQueNoSeAsigna, propuestaPorImporte } from './asignar-cliente';
import type { CuentaDelRenglon } from './asignar-cliente.query';
import type { FacturaDeCartera, HechosCobrosClientes } from './cobros-clientes.query';
import type { EleccionDeReparto, PropuestaCobro } from './propuesta-cobro';
import type { CobroKepler } from './sombra-cobro';

/**
 * `[CAU.8.12]` Cobros › Asignar cliente. La forma de cada caso sale de lo medido en diciembre (R1, §8.12); cuentas,
 * facturas e importes inventados. Cada prueba de una falla lleva al lado su control sin la falla.
 */

const sinClave = (o: Partial<Extract<PropuestaCobro, { estado: 'a_mano' }>> = {}): PropuestaCobro => ({
  estado: 'a_mano', line_key: 'L1', motivo: 'sin_referencia', importe: 4500, por: null, evidencia: null, cuentas: [], ...o,
});
const TEXTOS = ['SPEI RECIBIDO BANCO 0001 PAGO'];
const factura = (folio: string, saldo: number, o: Partial<FacturaQueCuadra> = {}): FacturaQueCuadra =>
  ({ doc_code: 'UD0801', folio, importe: saldo, saldo, fecha: '2026-11-20', vencimiento: '2026-12-05', metodo_pago: 'PPD', ...o });
const eleccion = (facturas: EleccionDeReparto['facturas'], o: Partial<EleccionDeReparto> = {}): EleccionDeReparto =>
  ({ sucursal: '06', cliente: 'C1001', facturas, ...o });
const motivo = (r: ReturnType<typeof asignarCliente>) => (r.ok ? 'ok' : r.motivo);

describe('[CAU.8.12] entraASinCliente (D-A1)', () => {
  const base = { propuesta: sinClave(), fecha: '2026-12-10', cuenta: { desde: '2026-12-01' }, ligadoPorLaConciliacion: false, registradoPorLaSuite: false };

  it('un depósito sin clave de una cuenta marcada, sin ligar y sin registrar, entra', () => {
    expect(entraASinCliente(base)).toBe(true);
  });

  it('la cuenta sin marca, o marcada después del depósito, no entra (control: marcada antes, sí)', () => {
    expect(entraASinCliente({ ...base, cuenta: { desde: null } })).toBe(false);
    expect(entraASinCliente({ ...base, cuenta: null })).toBe(false);
    expect(entraASinCliente({ ...base, cuenta: { desde: '2026-12-11' } })).toBe(false);
    expect(entraASinCliente({ ...base, cuenta: { desde: '2026-12-10' } })).toBe(true);
  });

  it('un depósito de contado que la conciliación ya ligó no entra', () => {
    expect(entraASinCliente({ ...base, ligadoPorLaConciliacion: true })).toBe(false);
  });

  it('lo que la Suite ya registró no entra', () => {
    expect(entraASinCliente({ ...base, registradoPorLaSuite: true })).toBe(false);
  });

  it('un depósito que ya dice su cliente no es «sin cliente»', () => {
    expect(entraASinCliente({ ...base, propuesta: sinClave({ motivo: 'sin_factura_exacta', cuentas: [{ sucursal: '06', cliente: 'C1001' }] }) })).toBe(false);
  });
});

describe('[CAU.8.12] asignarCliente', () => {
  const VIVAS = [factura('0000101', 4500), factura('0000102', 3000), factura('0000103', 1500)];

  it('el cliente que eligió Crédito con su factura exacta: queda lista, reconocida por persona', () => {
    const r = asignarCliente(sinClave(), TEXTOS, eleccion([{ docto: 'UD0801-0000101', monto: 4500 }]), VIVAS);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.propuesta).toMatchObject({ estado: 'lista', sucursal: '06', cliente: 'C1001', importe: 4500, forma_pago: '03', por: 'persona' });
  });

  it('sin factura de ese importe pasa al reparto: dos facturas suman el depósito', () => {
    expect(motivo(asignarCliente(sinClave(), TEXTOS, eleccion([{ docto: 'UD0801-0000102', monto: 3000 }, { docto: 'UD0801-0000103', monto: 1500 }]), VIVAS))).toBe('ok');
  });

  it('una factura de otro cliente no se acepta (control: la del cliente elegido, sí)', () => {
    expect(motivo(asignarCliente(sinClave(), TEXTOS, eleccion([{ docto: 'UD0801-0000999', monto: 4500 }]), VIVAS))).toMatch(/no está viva en la cartera/);
  });

  it('factura no fiscal o PUE: se niega antes de abrir Kepler', () => {
    expect(motivo(asignarCliente(sinClave(), TEXTOS, eleccion([{ docto: 'UD1201-0000101', monto: 4500 }]), [factura('0000101', 4500, { doc_code: 'UD1201' })]))).toMatch(/no es fiscal/);
    expect(motivo(asignarCliente(sinClave(), TEXTOS, eleccion([{ docto: 'UD0801-0000101', monto: 4500 }]), [factura('0000101', 4500, { metodo_pago: 'PUE' })]))).toMatch(/PUE/);
  });

  it('un depósito que ya dice su cliente no se asigna: se registra desde su renglón', () => {
    const conCliente = sinClave({ motivo: 'sin_factura_exacta', cuentas: [{ sucursal: '08', cliente: 'C2002' }], por: 'codigo', evidencia: 'C2002' });
    expect(motivo(asignarCliente(conCliente, TEXTOS, eleccion([{ docto: 'UD0801-0000101', monto: 4500 }]), VIVAS))).toMatch(/ya dice de qué cliente es/);
  });

  it('sin sucursal de dos dígitos o sin cliente, no hay a quién', () => {
    expect(motivo(asignarCliente(sinClave(), TEXTOS, eleccion([{ docto: 'UD0801-0000101', monto: 4500 }], { sucursal: '6' }), VIVAS))).toMatch(/Escoge la sucursal/);
    expect(motivo(asignarCliente(sinClave(), TEXTOS, eleccion([{ docto: 'UD0801-0000101', monto: 4500 }], { cliente: ' ' }), VIVAS))).toMatch(/Escoge la sucursal/);
  });

  it('lo que falta o sobra sigue negándose al centavo', () => {
    expect(motivo(asignarCliente(sinClave(), TEXTOS, eleccion([{ docto: 'UD0801-0000102', monto: 3000 }]), VIVAS))).toMatch(/Faltan 1500.00/);
  });
});

describe('[CAU.8.12] propuestaPorImporte (D-A2: se propone, no se registra sola)', () => {
  const cartera = (o: Partial<FacturaDeCartera>): FacturaDeCartera => ({
    sucursal: '06', cliente: 'C1001', folio: '0000101', doc_code: 'UD0801', importe: 4500, saldo: 4500, fecha: '2026-11-20',
    vencimiento: '2026-12-20', aplicaciones: [], metodo_pago: 'PPD', ...o,
  });
  const DEP = { importe: 4500, fecha: '2026-12-10' };

  it('una sola factura viva del mismo importe: la propone, lista para registrar', () => {
    expect(propuestaPorImporte(DEP, [cartera({}), cartera({ folio: '0000102', saldo: 1200 })]))
      .toEqual({ estado: 'una', sucursal: '06', cliente: 'C1001', docto: 'UD0801-0000101', saldo: 4500, se_puede_registrar: true, por_que_no: null });
  });

  it('dos que cuadran no se escogen (control: una sola, sí)', () => {
    expect(propuestaPorImporte(DEP, [cartera({}), cartera({ sucursal: '08', cliente: 'C2002' })])).toEqual({ estado: 'varias', cuantas: 2 });
  });

  it('ninguna que cuadre', () => {
    expect(propuestaPorImporte(DEP, [cartera({ saldo: 4499.99 })])).toEqual({ estado: 'ninguna' });
  });

  it('usa el saldo del día del depósito: una factura que Kepler ya saldó después sigue cuadrando, pero no se registra', () => {
    const saldada = cartera({ saldo: 0, aplicaciones: [{ fecha: '2026-12-11', monto: 4500 }] });
    expect(propuestaPorImporte(DEP, [saldada])).toMatchObject({ estado: 'una', se_puede_registrar: false, por_que_no: expect.stringMatching(/ya se saldó/) });
  });

  it('una factura emitida después del depósito no existía', () => {
    expect(propuestaPorImporte(DEP, [cartera({ fecha: '2026-12-11' })])).toEqual({ estado: 'ninguna' });
  });

  it('una factura no fiscal o PUE se propone pero no se registra desde aquí', () => {
    expect(propuestaPorImporte(DEP, [cartera({ doc_code: 'UD1201' })])).toMatchObject({ se_puede_registrar: false, por_que_no: expect.stringMatching(/no es fiscal/) });
    expect(propuestaPorImporte(DEP, [cartera({ metodo_pago: 'PUE' })])).toMatchObject({ se_puede_registrar: false, por_que_no: expect.stringMatching(/PUE/) });
  });
});

describe('[CAU.8.12] porQueNoSeAsigna — lo que revisa el servidor, no sólo la pantalla', () => {
  const cuenta = (o: Partial<CuentaDelRenglon> = {}): CuentaDelRenglon => ({ line_key: 'L1', cuenta_id: 'x', cuenta: 'Cuenta A', desde: '2026-12-01', ligado: false, ...o });
  const caso = { base: sinClave(), fecha: '2026-12-10', origen: 'clic' as const, cuenta: cuenta() };

  it('con clic, cuenta marcada y sin ligar: se puede seguir', () => {
    expect(porQueNoSeAsigna(caso)).toBeNull();
  });

  it('⛔ nunca solo (D-A2): sin clic se niega', () => {
    expect(porQueNoSeAsigna({ ...caso, origen: 'sin_clic' })).toMatch(/clic de una persona/);
  });

  it('⛔ un depósito de contado ya ligado por la conciliación se niega', () => {
    expect(porQueNoSeAsigna({ ...caso, cuenta: cuenta({ ligado: true }) })).toMatch(/ya ligó/);
  });

  it('⛔ la cuenta sin marca, o sin cuenta, se niega', () => {
    expect(porQueNoSeAsigna({ ...caso, cuenta: cuenta({ desde: null }) })).toMatch(/no recibe cobros de crédito/);
    expect(porQueNoSeAsigna({ ...caso, cuenta: null })).toMatch(/no recibe cobros de crédito/);
  });
});

describe('[CAU.8.12] armarSinCliente', () => {
  const hechos = (o: Partial<HechosCobrosClientes> = {}): HechosCobrosClientes => ({
    depositos: [
      { line_key: 'A', fecha: '2026-12-10', importe: 4500, textos: ['SPEI RECIBIDO PAGO'], rfc_ordenante: null },
      { line_key: 'B', fecha: '2026-12-12', importe: 777, textos: ['SPEI RECIBIDO PAGO'], rfc_ordenante: null },
      { line_key: 'C', fecha: '2026-12-11', importe: 4500, textos: ['SPEI RECIBIDO MD06C1001'], rfc_ordenante: null },
      { line_key: 'D', fecha: '2026-12-11', importe: 900, textos: ['DEPOSITO EFECTIVO'], rfc_ordenante: null },
    ],
    clientes: [{ sucursal: '06', codigo: 'C1001', rfc: null, nombre: 'Dulcería La Tarasca' }],
    facturas: [{ sucursal: '06', cliente: 'C1001', folio: '0000101', doc_code: 'UD0801', importe: 4500, saldo: 4500, fecha: '2026-11-20', vencimiento: null, aplicaciones: [], metodo_pago: 'PPD' }],
    cobros: [{ sucursal: '06', folio: '0000600', cliente: 'C1001', total: 777, fecha_pago: '2026-12-13', forma_pago: '03', facturas: [] }],
    cartera_al: null,
    ...o,
  });
  const cuentas = new Map<string, CuentaDelRenglon>([
    ['A', { line_key: 'A', cuenta_id: 'x', cuenta: 'Cuenta A', desde: '2026-12-01', ligado: false }],
    ['B', { line_key: 'B', cuenta_id: 'x', cuenta: 'Cuenta A', desde: '2026-12-01', ligado: false }],
    ['C', { line_key: 'C', cuenta_id: 'x', cuenta: 'Cuenta A', desde: '2026-12-01', ligado: false }],
    ['D', { line_key: 'D', cuenta_id: 'x', cuenta: 'Cuenta A', desde: '2026-12-01', ligado: true }],
  ]);

  it('sólo los sin clave sin ligar; primero el que tiene propuesta de un clic; con nombre del cliente y el cobro igual de Kepler', () => {
    const r = armarSinCliente(hechos(), cuentas, new Set());
    expect(r.map((x) => x.renglon_banco)).toEqual(['A', 'B']); // C trae su clave; D ya lo ligó la conciliación
    expect(r[0].propuesta).toMatchObject({ estado: 'una', cliente: 'C1001', cliente_nombre: 'Dulcería La Tarasca', se_puede_registrar: true });
    expect(r[1].propuesta).toEqual({ estado: 'ninguna' });
    expect(r[1].cobros_iguales).toEqual([{ sucursal: '06', folio: '0000600', cliente: 'C1001', cliente_nombre: 'Dulcería La Tarasca', total: 777, fecha: '2026-12-13' }]);
  });

  it('lo que la Suite ya registró sale del grupo', () => {
    expect(armarSinCliente(hechos(), cuentas, new Set(['A'])).map((x) => x.renglon_banco)).toEqual(['B']);
  });

  it('un depósito de una cuenta sin marca no está en el mapa de cuentas y no sale', () => {
    expect(armarSinCliente(hechos(), new Map([...cuentas].filter(([k]) => k !== 'A')), new Set()).map((x) => x.renglon_banco)).toEqual(['B']);
  });
});

describe('[CAU.8.12] cobrosIgualesEnKepler', () => {
  const cobro = (o: Partial<CobroKepler>): CobroKepler =>
    ({ sucursal: '06', folio: '0000500', cliente: 'C1001', total: 4500, fecha_pago: '2026-12-12', forma_pago: '03', facturas: [], ...o });
  const DEP = { importe: 4500, fecha: '2026-12-10' };

  it('un cobro del mismo importe entre un día antes y cinco después, de cualquier cliente', () => {
    const r = cobrosIgualesEnKepler(DEP, [cobro({}), cobro({ folio: '0000501', cliente: 'C2002', fecha_pago: '2026-12-09' }), cobro({ folio: '0000502', fecha_pago: '2026-12-15' })]);
    expect(r.map((k) => k.folio)).toEqual(['0000500', '0000501', '0000502']);
  });

  it('fuera de la ventana, o un centavo distinto, no cuenta', () => {
    expect(cobrosIgualesEnKepler(DEP, [cobro({ fecha_pago: '2026-12-08' }), cobro({ fecha_pago: '2026-12-16' }), cobro({ total: 4500.01 })])).toEqual([]);
  });
});
