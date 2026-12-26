import type { FacturaQueCuadra } from '../../collection-deposits/facturas-que-cuadran';
import type { HechosCobrosClientes } from './cobros-clientes.query';
import { facturasDeLaCuenta, facturasParaRepartir } from './cobros-clientes.armado';
import { repartirCobro, type EleccionDeReparto, type PropuestaCobro } from './propuesta-cobro';

/**
 * `[CAU.4.5]` Kepler no acepta en el cobro CFDI una factura timbrada PUE ni una sin timbre: sólo la PPD lleva complemento
 * de pago (medido el 2026-12-18, el primer reparto automático se rechazó por una PUE). El reparto a mano lo dice antes
 * de escribir. Cuentas y facturas inventadas.
 */

const factura = (folio: string, saldo: number, metodo_pago?: string | null): FacturaQueCuadra => ({
  doc_code: 'UD0801', folio, importe: saldo, saldo, fecha: '2026-11-20', vencimiento: '2026-12-05',
  ...(metodo_pago !== undefined ? { metodo_pago } : {}),
});

const aMano: PropuestaCobro = {
  estado: 'a_mano', line_key: 'L1', motivo: 'sin_factura_exacta', importe: 10000, por: 'codigo', evidencia: 'C1001',
  cuentas: [{ sucursal: '06', cliente: 'C1001' }],
};
const TEXTOS = ['DEPOSITO EFECTIVO PRACTIC/******1234 C1001 5678 FOLIO:4321'];
const DOS: EleccionDeReparto = {
  sucursal: '06', cliente: 'C1001',
  facturas: [{ docto: 'UD0801-0000101', monto: 6000 }, { docto: 'UD0801-0000102', monto: 4000 }],
};
const motivo = (r: ReturnType<typeof repartirCobro>) => (r.ok ? 'ok' : r.motivo);

describe('[CAU.4.5] el reparto a mano no acepta una factura sin complemento de pago', () => {
  it('las dos PPD: se reparte', () => {
    expect(motivo(repartirCobro(aMano, TEXTOS, DOS, [factura('0000101', 6000, 'PPD'), factura('0000102', 7000, 'PPD')]))).toBe('ok');
  });

  it('una PUE entre las escogidas: se niega y dice cuál y por qué', () => {
    const r = repartirCobro(aMano, TEXTOS, DOS, [factura('0000101', 6000, 'PPD'), factura('0000102', 7000, 'PUE')]);
    expect(motivo(r)).toBe('La factura UD0801-0000102 se timbró PUE: no lleva complemento de pago. Se cobra en Kepler');
  });

  it('una sin timbre (método null): se niega', () => {
    const r = repartirCobro(aMano, TEXTOS, DOS, [factura('0000101', 6000, null), factura('0000102', 7000, 'PPD')]);
    expect(motivo(r)).toBe('La factura UD0801-0000101 no tiene timbre: no lleva complemento de pago. Se cobra en Kepler');
  });

  it('si el método no se leyó, no se afirma nada: se reparte', () => {
    expect(motivo(repartirCobro(aMano, TEXTOS, DOS, [factura('0000101', 6000), factura('0000102', 7000)]))).toBe('ok');
  });

  it('una PUE de la cuenta que NO se escogió no estorba', () => {
    const vivas = [factura('0000101', 6000, 'PPD'), factura('0000102', 7000, 'PPD'), factura('0000103', 500, 'PUE')];
    expect(motivo(repartirCobro(aMano, TEXTOS, DOS, vivas))).toBe('ok');
  });
});

describe('[CAU.4.5] el método de pago viaja de la cartera al reparto', () => {
  const fila = (folio: string, metodo_pago?: string | null) => ({
    sucursal: '06', cliente: 'C1001', doc_code: 'UD0801', folio, importe: 100, saldo: 100,
    fecha: '2026-11-20', vencimiento: '2026-12-05', ...(metodo_pago !== undefined ? { metodo_pago } : {}),
  });
  const hechos = { facturas: [fila('0000101', 'PPD'), fila('0000102', 'PUE'), fila('0000103', null), fila('0000104')] } as unknown as HechosCobrosClientes;

  it('la lista que ve la persona lo trae, y no lo inventa si no se leyó', () => {
    const m = facturasParaRepartir(hechos, '06', 'C1001').map((f) => [f.folio, 'payment_method' in f ? f.payment_method : 'ausente']);
    expect(m).toEqual([['0000101', 'PPD'], ['0000102', 'PUE'], ['0000103', null], ['0000104', 'ausente']]);
  });

  it('la que valida el servidor también', () => {
    const m = facturasDeLaCuenta(hechos, '06', 'C1001').map((f) => [f.folio, 'metodo_pago' in f ? f.metodo_pago : 'ausente']);
    expect(m).toEqual([['0000101', 'PPD'], ['0000102', 'PUE'], ['0000103', null], ['0000104', 'ausente']]);
  });
});
