import { faltaParaPedir, type PedidoDeSolicitudDeComision } from '@megadulces/contracts';
import { CommissionExpenseRequestAdapter, dtoDeComision } from './commission-expense-request.adapter';

/**
 * `[RD.C2.8]` La puerta de Comisiones a Finanzas. Lo que se le pide a `crear` tiene que pasar la MISMA revisión que
 * la pantalla «Pedir» (`faltaParaPedir`), y firmar sólo ocurre si la solicitud está por firmar.
 */

const HOY = '2026-12-30';
const pedido = (p: Partial<PedidoDeSolicitudDeComision> = {}): PedidoDeSolicitudDeComision => ({
  id_cliente: '3f1c2a8e-9b7d-5c4e-8a1f-0e2d3c4b5a69', sucursal: '04', acreedor: 'GC002',
  renglones: [
    { concepto: '110', proyecto: '1-11-26-02', departamento: '1-01-10-15', importe: 3200.5 },
    { concepto: '110', proyecto: '1-11-26-02', departamento: '1-01-10-15', importe: 2100.1 },
  ],
  comentario: 'COMISIONES RD PADRE HIDALGO PERIODO 26', periodo_del: '2026-12-17', periodo_al: '2026-12-30',
  necesita_para: '2027-01-02', comprobante: { folio: 'RD2026-26-PADRE', fecha: HOY },
  recibo_pdf: 'data:application/pdf;base64,JVBERi0=',
  solicitante: { nombre: 'Alejandra Oblea', usuario: 'alejandra_oblea' },
  firmante: { nombre: 'Guillermo López', usuario: 'guillermo_lopez' },
  ...p,
});
const ARCHIVO = { role: 'comprobante_1', url: 'finance/t/expense-proofs/recibo.pdf', public_id: 'x', kind: 'pdf' };

describe('[RD.C2.8] lo que se pide pasa la revisión de Finanzas', () => {
  it('control: el pedido de una catorcena normal no tiene faltantes', () => {
    const d = dtoDeComision(pedido(), ARCHIVO);
    const faltan = faltaParaPedir({
      sucursal: d.sucursal, acreedor: d.acreedor, renglones: d.renglones, iva: d.iva, fecha_solicitud: HOY,
      comprobante: d.comprobante, forma_pago: d.forma_pago, archivos: d.files, puede_impuestos: false,
    });
    expect(faltan).toEqual([]);
    expect(d).toMatchObject({ iva: 0, forma_pago: 'efectivo', comprobante: { tipo: 'ticket' } });
  });

  it('y la misma revisión frena lo que Kepler rechazaría: un presupuesto de 2026 pedido en 2027', () => {
    const d = dtoDeComision(pedido(), ARCHIVO);
    const faltan = faltaParaPedir({
      sucursal: d.sucursal, acreedor: d.acreedor, renglones: d.renglones, iva: d.iva, fecha_solicitud: '2027-01-02',
      comprobante: { ...d.comprobante, fecha: '2027-01-02' }, forma_pago: d.forma_pago, archivos: d.files, puede_impuestos: false,
    });
    expect(faltan.map((f) => f.motivo).join(' ')).toMatch(/2026/);
  });
});

describe('[RD.C2.8] pedir y firmar', () => {
  const armar = (statusAlCrear: string) => {
    const solicitudes = { crear: vi.fn().mockResolvedValue({ id: 'vale-1', status: statusAlCrear, kepler_request_status: 'pending', total: 5300.6 }) };
    const vales = {
      uploadFile: vi.fn().mockResolvedValue(ARCHIVO),
      approve: vi.fn().mockResolvedValue({ id: 'vale-1', status: 'validada', solicitud_kepler: { status: 'written' } }),
    };
    const a = new CommissionExpenseRequestAdapter(solicitudes as never, vales as never, {} as never);
    return { a, solicitudes, vales };
  };

  it('crea a nombre de quien revisó y firma a nombre de quien autorizó', async () => {
    const { a, solicitudes, vales } = armar('recibida');
    const r = await a.pedirYFirmar(pedido());
    expect(solicitudes.crear.mock.calls[0][1]).toEqual({ nombre: 'Alejandra Oblea', usuario: 'alejandra_oblea', puede_impuestos: false });
    expect(vales.approve).toHaveBeenCalledWith('vale-1', 'Guillermo López',
      { clasificacion: 'no_comprobable', comprobacion_nota: 'COMISIONES RD PADRE HIDALGO PERIODO 26' },
      { username: 'guillermo_lopez', full_name: 'Guillermo López' });
    expect(r).toEqual({ expense_proof_id: 'vale-1', status: 'validada', kepler_request_status: 'written' });
  });

  it('si la solicitud ya estaba firmada (un reintento), no se vuelve a firmar', async () => {
    const { a, vales } = armar('validada');
    const r = await a.pedirYFirmar(pedido());
    expect(vales.approve).not.toHaveBeenCalled();
    expect(r).toEqual({ expense_proof_id: 'vale-1', status: 'validada', kepler_request_status: 'pending' });
  });
});
