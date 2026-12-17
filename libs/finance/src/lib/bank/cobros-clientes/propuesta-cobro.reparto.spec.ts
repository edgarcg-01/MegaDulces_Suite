import type { FacturaQueCuadra } from '../../collection-deposits/facturas-que-cuadran';
import { peticionDeAlta } from './peticion-alta';
import { FACTURAS_MAXIMAS_POR_COBRO, repartirCobro, type EleccionDeReparto, type PropuestaCobro } from './propuesta-cobro';

/**
 * `[CAU.4.5]` Crédito reparte un depósito entre facturas y la Suite timbra un solo cobro. La forma del caso sale de lo
 * medido el 2026-12-16 (un abono redondo repartido en dos facturas, la última parcial); cuentas y facturas inventadas.
 */

const factura = (folio: string, saldo: number, doc_code = 'UD0801'): FacturaQueCuadra =>
  ({ doc_code, folio, importe: saldo, saldo, fecha: '2026-11-20', vencimiento: '2026-12-05' });

const VIVAS: FacturaQueCuadra[] = [
  factura('0000101', 6000),
  factura('0000102', 7300.5),
  factura('0000103', 2500),
  factura('0000901', 900, 'UD1201'), // no fiscal: su cobro no es CFDI
];

const aMano = (o: Partial<Extract<PropuestaCobro, { estado: 'a_mano' }>> = {}): PropuestaCobro => ({
  estado: 'a_mano', line_key: 'L1', motivo: 'sin_factura_exacta', importe: 10000, por: 'codigo', evidencia: 'C1001',
  cuentas: [{ sucursal: '06', cliente: 'C1001' }, { sucursal: '08', cliente: 'C1001' }], ...o,
});
const TEXTOS = ['DEPOSITO EFECTIVO PRACTIC/******1234 C1001 5678 FOLIO:4321'];
const eleccion = (facturas: EleccionDeReparto['facturas'], o: Partial<EleccionDeReparto> = {}): EleccionDeReparto =>
  ({ sucursal: '06', cliente: 'C1001', facturas, ...o });
const BUENA = eleccion([{ docto: 'UD0801-0000101', monto: 6000 }, { docto: 'UD0801-0000102', monto: 4000 }]);

const motivo = (r: ReturnType<typeof repartirCobro>) => (r.ok ? 'ok' : r.motivo);

describe('[CAU.4.5] repartirCobro', () => {
  it('una factura completa y la siguiente parcial: la propuesta queda lista con su reparto', () => {
    const r = repartirCobro(aMano(), TEXTOS, BUENA, VIVAS);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.propuesta).toMatchObject({ estado: 'lista', sucursal: '06', cliente: 'C1001', importe: 10000, forma_pago: '01' });
    expect(r.propuesta.factura.folio).toBe('0000101');
    expect(r.propuesta.reparto?.map((x) => [x.factura.folio, x.monto])).toEqual([['0000101', 6000], ['0000102', 4000]]);
  });

  it('los centavos se respetan: 0.10 + 0.20 es 0.30', () => {
    const vivas = [factura('0000201', 0.1), factura('0000202', 0.2)];
    const r = repartirCobro(aMano({ importe: 0.3 }), TEXTOS, eleccion([{ docto: 'UD0801-0000201', monto: 0.1 }, { docto: 'UD0801-0000202', monto: 0.2 }]), vivas);
    expect(motivo(r)).toBe('ok');
  });

  it('varias facturas exactas y varias cuentas también se reparten: el cliente está claro', () => {
    expect(motivo(repartirCobro(aMano({ motivo: 'varias_facturas_exactas' }), TEXTOS, BUENA, VIVAS))).toBe('ok');
    expect(motivo(repartirCobro(aMano({ motivo: 'varias_cuentas' }), TEXTOS, BUENA, VIVAS))).toBe('ok');
  });

  // ── Las negativas: lo que el servidor niega aunque la pantalla lo mande ──
  it('sin cliente claro, con factura no fiscal o sin forma de pago no se reparte', () => {
    for (const m of ['sin_referencia', 'rfc_no_identifica', 'codigo_desconocido', 'varios_codigos', 'factura_no_fiscal', 'forma_de_pago_desconocida'] as const) {
      expect(repartirCobro(aMano({ motivo: m }), TEXTOS, BUENA, VIVAS).ok).toBe(false);
    }
  });

  it('un depósito que ya tiene su factura exacta no se reparte', () => {
    const lista: PropuestaCobro = { estado: 'lista', line_key: 'L1', sucursal: '06', cliente: 'C1001', por: 'codigo', evidencia: 'C1001', importe: 6000, factura: VIVAS[0], forma_pago: '01' };
    expect(motivo(repartirCobro(lista, TEXTOS, BUENA, VIVAS))).toMatch(/factura exacta/);
  });

  it('la cuenta tiene que ser una de las que identifica el depósito', () => {
    expect(motivo(repartirCobro(aMano(), TEXTOS, { ...BUENA, sucursal: '01' }, VIVAS))).toMatch(/no es uno de los que identifica/);
    expect(motivo(repartirCobro(aMano(), TEXTOS, { ...BUENA, cliente: 'C9999' }, VIVAS))).toMatch(/no es uno de los que identifica/);
  });

  it('una factura que no está viva en esa cuenta, repetida o no fiscal se niega', () => {
    expect(motivo(repartirCobro(aMano(), TEXTOS, eleccion([{ docto: 'UD0801-0000777', monto: 10000 }]), VIVAS))).toMatch(/no está viva/);
    expect(motivo(repartirCobro(aMano(), TEXTOS, eleccion([{ docto: 'UD0801-0000101', monto: 5000 }, { docto: 'UD0801-0000101', monto: 5000 }]), VIVAS))).toMatch(/dos veces/);
    expect(motivo(repartirCobro(aMano({ importe: 900 }), TEXTOS, eleccion([{ docto: 'UD1201-0000901', monto: 900 }]), VIVAS))).toMatch(/no es fiscal/);
  });

  it('a una factura no se le aplica más que su saldo, ni un monto vacío o negativo', () => {
    expect(motivo(repartirCobro(aMano(), TEXTOS, eleccion([{ docto: 'UD0801-0000103', monto: 2500.01 }, { docto: 'UD0801-0000102', monto: 7499.99 }]), VIVAS))).toMatch(/le quedan 2500\.00/);
    expect(motivo(repartirCobro(aMano(), TEXTOS, eleccion([{ docto: 'UD0801-0000101', monto: 0 }]), VIVAS))).toMatch(/no es válido/);
    expect(motivo(repartirCobro(aMano(), TEXTOS, eleccion([{ docto: 'UD0801-0000101', monto: -5 }]), VIVAS))).toMatch(/no es válido/);
    expect(motivo(repartirCobro(aMano(), TEXTOS, eleccion([{ docto: 'UD0801-0000101', monto: Number.NaN }]), VIVAS))).toMatch(/no es válido/);
  });

  it('la suma es el depósito al centavo: ni falta ni sobra (D3)', () => {
    expect(motivo(repartirCobro(aMano(), TEXTOS, eleccion([{ docto: 'UD0801-0000101', monto: 6000 }, { docto: 'UD0801-0000102', monto: 3999.99 }]), VIVAS))).toBe('Faltan 0.01 por repartir');
    expect(motivo(repartirCobro(aMano(), TEXTOS, eleccion([{ docto: 'UD0801-0000101', monto: 6000 }, { docto: 'UD0801-0000102', monto: 4000.01 }]), VIVAS))).toMatch(/^Sobran 0\.01/);
  });

  it('sin facturas, o con más de las que caben en un cobro, se niega', () => {
    expect(motivo(repartirCobro(aMano(), TEXTOS, eleccion([]), VIVAS))).toMatch(/al menos una/);
    const muchas = Array.from({ length: FACTURAS_MAXIMAS_POR_COBRO + 1 }, (_, i) => ({ docto: `UD0801-${String(i).padStart(7, '0')}`, monto: 1 }));
    expect(motivo(repartirCobro(aMano(), TEXTOS, eleccion(muchas), VIVAS))).toMatch(/hasta/);
  });

  it('si el banco no dice si fue efectivo o transferencia, va a mano', () => {
    expect(motivo(repartirCobro(aMano(), ['DEPOSITO C1001'], BUENA, VIVAS))).toMatch(/efectivo o transferencia/);
  });
});

describe('[CAU.4.5] peticionDeAlta con reparto', () => {
  const AHORA = { hoy: '2026-12-16', hora: '10:31' };
  const FORMAS = { '01': 'Efectivo', '03': 'Transferencia electrónica de fondos' };

  it('una línea por factura con lo que le toca, en el orden que escogió la persona', () => {
    const r = repartirCobro(aMano(), TEXTOS, BUENA, VIVAS);
    if (!r.ok) throw new Error(r.motivo);
    const p = peticionDeAlta(r.propuesta, { fecha: '2026-12-16', hora: '09:00' }, '4', AHORA, FORMAS);
    expect(p.ok && p.valor.peticion.pagos).toEqual([{ docto: 'UD0801-0000101', monto: 6000 }, { docto: 'UD0801-0000102', monto: 4000 }]);
  });

  it('un reparto que no suma el depósito no llega a Kepler, aunque se arme a mano', () => {
    const r = repartirCobro(aMano(), TEXTOS, BUENA, VIVAS);
    if (!r.ok) throw new Error(r.motivo);
    const roto = { ...r.propuesta, reparto: [{ factura: VIVAS[0], monto: 6000 }] };
    const p = peticionDeAlta(roto, { fecha: '2026-12-16', hora: '09:00' }, '4', AHORA, FORMAS);
    expect(p.ok ? 'ok' : p.motivo).toMatch(/no es el depósito/);
  });

  it('una factura no fiscal dentro del reparto no llega a Kepler', () => {
    const r = repartirCobro(aMano(), TEXTOS, BUENA, VIVAS);
    if (!r.ok) throw new Error(r.motivo);
    const roto = { ...r.propuesta, reparto: [{ factura: VIVAS[0], monto: 9100 }, { factura: VIVAS[3], monto: 900 }] };
    const p = peticionDeAlta(roto, { fecha: '2026-12-16', hora: '09:00' }, '4', AHORA, FORMAS);
    expect(p.ok ? 'ok' : p.motivo).toMatch(/no es fiscal/);
  });
});
