import { capturasDeOtraSalida, hastaElSaldo } from './hasta-el-saldo';
import type { FacturaAPagar } from './pago-kepler.armador';

/**
 * `[PGP.264]` R4b — lo que Kepler ya tiene cuenta como «parte de este pago» sólo si es la MISMA salida del banco.
 * Vectores con la forma de Damex (medido en prod el 2026-12-18): Tesorería pagó la factura el 9-nov con su propio SPEI
 * y el Calendario la volvió a pagar dentro del SPEI del 13-nov.
 */
const f = (folio: string, saldo: number, aplicado: number): FacturaAPagar => ({
  almacen: '00', tipo: 20, subtipo: 1, folio, concepto: '', referencia: '', saldo, aplicado, iva: 0, ieps: 0, total: aplicado,
});
const DAMEX = [f('0009890', 0, 36331.77), f('0009775', 42184.99, 42184.99)];

describe('[PGP.264] R4b la captura tiene que ser esta salida del banco', () => {
  it('⛔ Damex: la captura es del 9-nov y el pago salió el 13-nov → posible doble pago, no se escribe', () => {
    const r = hastaElSaldo(DAMEX, 78516.76, [{ folio: '0024281', importe: 36331.77, fecha: '2026-11-09' }], ['2026-11-13']);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.motivo).toMatch(/Posible doble pago en el banco/);
    expect(r.motivo).toContain('0024281');
  });
  it('⭐ la captura es del mismo día de la salida: es el mismo SPEI y se escribe el resto', () => {
    const r = hastaElSaldo(DAMEX, 78516.76, [{ folio: '0024281', importe: 36331.77, fecha: '2026-11-13' }], ['2026-11-13']);
    expect(r.ok).toBe(true);
  });
  it('vale cualquiera de las fechas de la salida (la del comprobante aunque el banco la registre después)', () => {
    const r = hastaElSaldo(DAMEX, 78516.76, [{ folio: 'X', importe: 36331.77, fecha: '2026-11-09' }], ['2026-11-13', '2026-11-09']);
    expect(r.ok).toBe(true);
  });
  it('la tolerancia es de 2 días y no más', () => {
    expect(capturasDeOtraSalida([{ folio: 'X', importe: 1, fecha: '2026-11-11' }], ['2026-11-13'])).toEqual([]);
    expect(capturasDeOtraSalida([{ folio: 'X', importe: 1, fecha: '2026-11-10' }], ['2026-11-13']).map((d) => d.folio)).toEqual(['X']);
  });
  it('sin fechas de la salida no compara (el ensayo no escribe en ese caso: lo decide él)', () => {
    expect(capturasDeOtraSalida([{ folio: 'X', importe: 1, fecha: '2026-01-01' }], [])).toEqual([]);
  });
});
