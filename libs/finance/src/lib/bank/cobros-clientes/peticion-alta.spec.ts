import { peticionDeAlta } from './peticion-alta';
import type { PropuestaCobro } from './propuesta-cobro';

/** `[CAU.1.3]` De la propuesta lista a la petición de alta. Cuentas y facturas inventadas. */

const lista = (o: Partial<Extract<PropuestaCobro, { estado: 'lista' }>> = {}): PropuestaCobro => ({
  estado: 'lista', line_key: 'L1', sucursal: '08', cliente: 'C2023', por: 'codigo', evidencia: 'C2023', importe: 1160,
  factura: { doc_code: 'UD0801', folio: '0000951', importe: 1160, saldo: 1160, fecha: '2026-12-01', vencimiento: null },
  forma_pago: '01', ...o,
});
const AHORA = { hoy: '2026-12-14', hora: '10:31' };
/** Un tramo del catálogo de formas de pago de Kepler (`kepler_ods.kdfe33satfopg`), con su texto tal cual. */
const FORMAS = { '01': 'Efectivo', '03': 'Transferencia electrónica de fondos' };

describe('peticionDeAlta', () => {
  it('arma la petición con la factura, el banco y la hora del banco', () => {
    const r = peticionDeAlta(lista(), { fecha: '2026-12-13', hora: '09:16' }, ' 4 ', AHORA, FORMAS);
    expect(r).toEqual({
      ok: true,
      valor: {
        hora_de: 'banco',
        peticion: {
          sucursal: '08', cliente: 'C2023', fecha: '2026-12-13', banco: '4',
          pagos: [{ docto: 'UD0801-0000951', monto: 1160 }],
          pago: { fecha: '2026-12-13', hora: '09:16', formaPago: { clave: '01', descripcion: 'Efectivo' } },
        },
      },
    });
  });

  it('sin hora del banco usa la hora del alta y lo dice', () => {
    const r = peticionDeAlta(lista(), { fecha: '2026-12-14', hora: null }, '4', AHORA, FORMAS);
    expect(r.ok && r.valor.hora_de).toBe('alta');
    expect(r.ok && r.valor.peticion.pago.hora).toBe('10:31');
  });

  it('un depósito de más de tres días se cobra hoy, y el pago conserva su fecha', () => {
    const r = peticionDeAlta(lista(), { fecha: '2026-12-09', hora: '12:00' }, '4', AHORA, FORMAS);
    expect(r.ok && [r.valor.peticion.fecha, r.valor.peticion.pago.fecha]).toEqual(['2026-12-14', '2026-12-09']);
  });

  it('tres días atrás todavía se cobra con la fecha del depósito', () => {
    const r = peticionDeAlta(lista(), { fecha: '2026-12-11', hora: null }, '4', AHORA, FORMAS);
    expect(r.ok && r.valor.peticion.fecha).toBe('2026-12-11');
  });

  it.each([
    ['una propuesta a mano', { estado: 'a_mano', line_key: 'L1', motivo: 'sin_referencia', cuentas: [], por: null, evidencia: null, importe: 5 } as PropuestaCobro, '4', '2026-12-13', /a mano/],
    ['una forma de pago que no está en el catálogo', lista({ forma_pago: '28' }), '4', '2026-12-13', /forma de pago 28 no está en el catálogo/],
    ['una factura no fiscal', lista({ factura: { doc_code: 'UD1301', folio: '0000951', importe: 1160, saldo: 1160, fecha: '2026-12-01', vencimiento: null } }), '4', '2026-12-13', /UD1301-0000951 no es fiscal/],
    ['una forma de pago vacía', lista({ forma_pago: '' }), '4', '2026-12-13', /forma de pago \(vacía\)/],
    ['una cuenta sin clave de Kepler', lista(), null, '2026-12-13', /no tiene su clave/],
    ['una cuenta con clave en blanco', lista(), '  ', '2026-12-13', /no tiene su clave/],
    ['un depósito con fecha futura', lista(), '4', '2026-12-15', /futura/],
  ])('niega %s', (_n, p, banco, fecha, motivo) => {
    const r = peticionDeAlta(p, { fecha, hora: null }, banco, AHORA, FORMAS);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.motivo).toMatch(motivo);
  });

  it('[CAU.1.3] la transferencia lleva la descripción del catálogo de Kepler', () => {
    const r = peticionDeAlta(lista({ forma_pago: '03' }), { fecha: '2026-12-13', hora: null }, '4', AHORA, FORMAS);
    expect(r.ok && r.valor.peticion.pago.formaPago).toEqual({ clave: '03', descripcion: 'Transferencia electrónica de fondos' });
  });

  it('[CAU.1.3] con el catálogo vacío no se registra nada: ni el efectivo', () => {
    const r = peticionDeAlta(lista(), { fecha: '2026-12-13', hora: null }, '4', AHORA, {});
    expect(!r.ok && r.motivo).toMatch(/forma de pago 01 no está en el catálogo/);
  });

  it('una hora del banco mal formada no se usa: va la del alta', () => {
    const r = peticionDeAlta(lista(), { fecha: '2026-12-14', hora: '25:99' }, '4', AHORA, FORMAS);
    expect(r.ok && r.valor.hora_de).toBe('alta');
  });
});
