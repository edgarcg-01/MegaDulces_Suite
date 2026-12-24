import { describe, expect, it } from 'vitest';
import { sugerirPareja, type RenglonSuite } from './comisiones-solicitudes.logic';

const r = (route_code: string, monto: number): RenglonSuite =>
  ({ route_code, persona: `P${route_code}`, monto, genera: true, porQueNo: null });
const t = (proof_id: string, ...montos: number[]) =>
  ({ proof_id, renglones: montos.map((amount, i) => ({ line_no: i + 1, amount })) });

describe('[RD.C3.18] sugerirPareja', () => {
  const suite = { renglones: [r('1', 100.1), r('2', 200.2), r('3', 300.3)] };

  it('propone la tecleada con más renglones iguales al centavo', () => {
    expect(sugerirPareja(suite, [t('a', 100.1, 9), t('b', 100.1, 200.2, 9)])).toEqual({ proof_id: 'b', coinciden: 2 });
  });

  it('con una sola coincidencia no propone: un monto igual puede ser casualidad', () => {
    expect(sugerirPareja(suite, [t('a', 100.1, 9, 8)])).toBeNull();
  });

  it('si dos empatan no elige por la persona', () => {
    expect(sugerirPareja(suite, [t('a', 100.1, 200.2), t('b', 200.2, 300.3)])).toBeNull();
  });

  it('un centavo es redondeo (regla de emparejar); dos centavos ya son otra cifra', () => {
    expect(sugerirPareja(suite, [t('a', 100.11, 200.21)])).toEqual({ proof_id: 'a', coinciden: 2 });
    expect(sugerirPareja(suite, [t('a', 100.12, 200.22)])).toBeNull();
  });

  it('sin tecleadas no hay propuesta', () => {
    expect(sugerirPareja(suite, [])).toBeNull();
  });
});
