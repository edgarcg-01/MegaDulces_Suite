/**
 * `[PGP.263]` D5: un pago en efectivo no sale del banco, así que «no aparece en el banco» no prueba que no se entregó. A la
 * semana no se libera solo: su factura volvería a «por pagar» y se podría pagar otra vez. Vectores sintéticos.
 */
import { decidirVencido, type PagoPendienteVencido } from './pago-vencido.contract';
import type { CierreKeplerPago, EstadoCierreKepler, EstadoFacturaCierre } from './cierre-kepler.contract';

const cierre = (estado: EstadoCierreKepler, f: Partial<Record<EstadoFacturaCierre, number>>): CierreKeplerPago => ({
  estado, desfase_dias: null, pagado: 0, pagos: [],
  facturas: { pagada: 0, saldada_sin_dinero: 0, en_parte: 0, sin_pagar: 0, sin_medir: 0, ...f },
});
const p = (o: Partial<PagoPendienteVencido> = {}): PagoPendienteVencido => ({
  lotDate: '2026-12-01', cierre: cierre('sin_pagar', { sin_pagar: 1 }), salidaDeBanco: false, ligado: false, chequeEmitido: false, enEfectivo: true, ...o,
});

describe('[PGP.263] decidirVencido con un pago en efectivo', () => {
  it('a la semana se conserva y dice por qué, diga lo que diga el banco', () => {
    for (const salidaDeBanco of [false, true, null] as const) {
      expect(decidirVencido(p({ salidaDeBanco }), '2026-12-17')).toEqual({ accion: 'conservar', dias: 16, motivo: 'efectivo' });
    }
  });

  it('CONTROL: el mismo pago en transferencia sí se libera; sin el dato, la regla de siempre', () => {
    expect(decidirVencido(p({ enEfectivo: false }), '2026-12-17')).toEqual({ accion: 'liberar', dias: 16 });
    expect(decidirVencido(p({ enEfectivo: undefined }), '2026-12-17')).toEqual({ accion: 'liberar', dias: 16 });
  });

  it('Kepler manda: si ya pagó su factura, o una parte, el motivo es ése', () => {
    expect(decidirVencido(p({ cierre: cierre('pagado', { pagada: 1 }) }), '2026-12-17')).toMatchObject({ motivo: 'kepler_pagado' });
    expect(decidirVencido(p({ cierre: cierre('en_parte', { en_parte: 1 }) }), '2026-12-17')).toMatchObject({ motivo: 'kepler_en_parte' });
  });

  it('antes de la semana espera, como cualquier pago', () => {
    expect(decidirVencido(p(), '2026-12-05')).toEqual({ accion: 'esperar', dias: 4 });
  });
});
