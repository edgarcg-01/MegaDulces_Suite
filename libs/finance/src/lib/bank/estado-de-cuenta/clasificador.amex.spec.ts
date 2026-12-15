import { clasificarRenglon } from './clasificador';
import { decidirCategoria, type ContextoDelMotor, type MovimientoParaElMotor } from './motor-de-categoria';

// Conceptos con la forma del estado de cuenta real; afiliaciones e importes inventados.
const sale = (concepto: string) => clasificarRenglon({ amount_in: 0, amount_out: 10, concepto });
const CTX: ContextoDelMotor = { mapa: [['611-003', 'comision_bancaria']], hoy: '2026-12-14', hayOds: true };
const retiro = (o: Partial<MovimientoParaElMotor>): MovimientoParaElMotor =>
  ({ id: 'm', fecha: '2026-12-11', amount_in: 0, amount_out: 120, concepto: '', classified_by: 'banco', ...o });

describe('[CB.134] la comisión de las ventas AMEX es del banco', () => {
  it('«COM. VTA. NAL. AMEX» y «COM. VTA. INTL. AMEX» son comisión bancaria, por el texto del banco', () => {
    expect(sale('COM. VTA. NAL. AMEX/1000001 000123')).toEqual({ categoria: 'comision_bancaria', por: 'banco' });
    expect(sale('COM. VTA. INTL. AMEX/1000001 000123')).toEqual({ categoria: 'comision_bancaria', por: 'banco' });
  });
  it('CONTROL: la forma de siempre («COM VTAS TDC INTER») sigue siendo comisión', () => {
    expect(sale('COM VTAS TDC INTER/1000001 123').categoria).toBe('comision_bancaria');
  });
  it('su IVA sigue siendo IVA', () => {
    expect(sale('IVA COM. VTA. NAL. AMEX/1000001').categoria).toBe('iva_acreditable');
  });
  it('⛔ sin anclar al inicio, o con otra palabra, no es del banco', () => {
    expect(sale('PAGO COM. VTA. NAL. AMEX PROVEEDOR').categoria).toBe('sin_clasificar');
    expect(sale('COM VTANA DEL NORTE').categoria).toBe('sin_clasificar');
  });
  it('⭐ en el motor gana sobre un documento de Kepler que no dice su cuenta (el caso de diciembre)', () => {
    const k = { ruta: 'pareo' as const, pase: 'motor-tes', documentos: ['10-1-1@00'], renglones: [{ cuenta: '102-001', importe: 999 }] };
    const d = decidirCategoria(retiro({ concepto: 'COM. VTA. INTL. AMEX/1000001 000123', kepler: k }), CTX);
    expect('manual' in d ? 'MANUAL' : d.categoria).toBe('comision_bancaria');
  });
});
