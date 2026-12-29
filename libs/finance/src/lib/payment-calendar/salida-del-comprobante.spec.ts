import { motivoParaNoRebotar } from './pago-rebotado';
import { decidirSalidaDelComprobante, motivoSinSalidaDelComprobante, SQL_HAY_SALIDA_SIN_LIGAR, SQL_SALIDAS_DEL_COMPROBANTE, type SalidaCandidata } from './salida-del-comprobante';

/** `[PGP.260]` R1.4 — la salida del pago que se marcó con su comprobante y rebotó (D1–D3 de Edgar, 2026-12-29). */
const s = (id: string, otros = 0): SalidaCandidata => ({ id, fecha: '2026-12-10', importe: 10, concepto: 'PAGO SPEI', otros });

describe('[PGP.260] R1.4 cuál fue la salida del pago que se marcó con su comprobante', () => {
  it('⭐ D1: una sola, que nadie más reclama', () => {
    const d = decidirSalidaDelComprobante('cuenta', '2026-12-10', [s('a')]);
    expect(d).toEqual({ estado: 'encontrada', salida: { id: 'a', fecha: '2026-12-10', importe: 10, concepto: 'PAGO SPEI' } });
    expect(motivoSinSalidaDelComprobante(d)).toBeNull();
  });
  it('⛔ D2: varias salidas posibles', () => {
    const d = decidirSalidaDelComprobante('cuenta', '2026-12-10', [s('a'), s('b')]);
    expect(d).toEqual({ estado: 'varias', salidas: 2 });
    expect(motivoSinSalidaDelComprobante(d)).toMatch(/Hay 2 salidas por ese importe/);
  });
  it('⛔ D2: otro pago igual la puede reclamar', () => {
    expect(motivoSinSalidaDelComprobante(decidirSalidaDelComprobante('cuenta', '2026-12-10', [s('a', 1)]))).toMatch(/del 10 de diciembre también puede ser de otro pago/);
    expect(motivoSinSalidaDelComprobante(decidirSalidaDelComprobante('cuenta', '2026-12-10', [s('a', 2)]))).toMatch(/otros 2 pagos/);
  });
  it('⛔ D3: el banco no la muestra', () => {
    expect(motivoSinSalidaDelComprobante(decidirSalidaDelComprobante('cuenta', '2026-12-10', []))).toMatch(/comprobante del 10 de diciembre.*no muestra una salida/);
  });
  it('⛔ sin cuenta o sin fecha no se adivina, aunque hubiera una candidata', () => {
    expect(decidirSalidaDelComprobante(null, '2026-12-10', [s('a')]).estado).toBe('sin_cuenta');
    expect(decidirSalidaDelComprobante('cuenta', null, [s('a')]).estado).toBe('sin_fecha');
  });
  it('el porqué llega a la persona, y sin comprobante ni salida se niega como antes', () => {
    const pago = { status: 'executed', probado_por_el_banco: false, partido: false, de_contrato: false, ejercio_presupuesto: false };
    const no = { estado: 'sin_devolucion' } as const, kepler = { estado: 'sin_documento' } as const;
    expect(motivoParaNoRebotar({ ...pago, sin_salida_del_comprobante: 'porque sí' }, no, kepler)).toBe('porque sí');
    expect(motivoParaNoRebotar(pago, no, kepler)).toMatch(/no lo probó una salida del banco/);
  });
  it('⛔ los únicos «?» de las consultas son sus parámetros', () => {
    expect(SQL_SALIDAS_DEL_COMPROBANTE.match(/\?/g)).toHaveLength(7);
    expect(SQL_HAY_SALIDA_SIN_LIGAR.match(/\?/g)).toHaveLength(4);
  });
});
