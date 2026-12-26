import {
  causaDeLaDevolucion, devolucionDelPago, esCuentaCancelada, motivoParaNoRebotar, referenciaDeLaDevolucion, tipoYSerieDelPrefijo,
  type DevolucionCandidata, type KeplerDelPago, type MovimientoDelBanco,
} from './pago-rebotado';

/**
 * `[PGP.260]` R1. Los conceptos tienen la forma medida en prod el 2026-12-14 (dígitos y nombres cambiados): Banorte
 * escribe la causa pegada a «DEV.SPEI» y la fecha como referencia; Santander trae el rastreo de la salida original.
 */
const sal = (id: string, fecha: string, importe: number, concepto: string): MovimientoDelBanco => ({ id, fecha, importe, concepto });
const dev = (id: string, fecha: string, importe: number, concepto: string | null, reclamada_por: string | null = null): DevolucionCandidata =>
  ({ id, fecha, importe, concepto, reclamada_por });

const BANORTE_SALIDA = 'COMPRA ORDEN DE PAGO SPEI 081226 =REFERENCIA CTA/CLABE: 000000000000000000, BXI SPEI BCO:021 BENEF:Proveedor SA';
const BANORTE_DEV = 'DEV.SPEICUENTA CANCELADA REFERENCIA: 081226';

describe('[PGP.260] R1 · la devolución es de ESTA salida', () => {
  it('⭐ Banorte (8-dic): una salida, la devolución del mismo día con su fecha como referencia → devuelta, causa «CUENTA CANCELADA»', () => {
    const s = sal('s1', '2026-12-08', 1000.5, BANORTE_SALIDA);
    const r = devolucionDelPago(s, [dev('d1', '2026-12-08', 1000.5, BANORTE_DEV)], [s]);
    expect(r).toMatchObject({ estado: 'devuelta', referencia: '081226', causa: 'CUENTA CANCELADA' });
  });

  it('⭐ Banorte (11-dic): «…ESTRUCTURA INF ADIC INREFERENCIA» también se lee', () => {
    const s = sal('s1', '2026-12-11', 200, 'COMPRA ORDEN DE PAGO SPEI 111226 =REFERENCIA CTA/CLABE: 000000000000000000');
    const r = devolucionDelPago(s, [dev('d1', '2026-12-11', 200, 'DEV.SPEIESTRUCTURA INF ADIC INREFERENCIA: 111226')], [s]);
    expect(r).toMatchObject({ estado: 'devuelta', referencia: '111226', causa: 'ESTRUCTURA INF ADIC' });
  });

  it('⭐ el pago partido del 25-nov: la devolución de Santander trae el rastreo de OTRA salida del mismo importe → se niega', () => {
    const s = sal('s1', '2026-11-25', 900, 'SPEI ENVIADO CITI MEXICO/0000000001 124 0251126001');
    const traspaso = sal('s2', '2026-11-26', 900, 'SPEI ENVIADO SANTANDER/0000000002 014 0261126TRASPASO');
    const r = devolucionDelPago(s, [dev('d1', '2026-11-26', 900, 'SPEI DEVUELTOSANTANDER/0000000002 014 0261126TRASPASO A BB')], [s, traspaso]);
    expect(r).toMatchObject({ estado: 'de_otra_salida', referencia: '0000000002' });
  });

  it('Santander con dos salidas del mismo importe: el rastreo decide cuál regresó', () => {
    const a = sal('sa', '2026-10-01', 500, 'SPEI ENVIADO BBVA/0000000011 012 0011026');
    const b = sal('sb', '2026-10-01', 500, 'SPEI ENVIADO BBVA/0000000022 012 0011026');
    const d = dev('d1', '2026-10-02', 500, 'SPEI DEVUELTOSANTANDER/0000000022 012 0021026');
    expect(devolucionDelPago(b, [d], [a, b]).estado).toBe('devuelta');
    expect(devolucionDelPago(a, [d], [a, b]).estado).toBe('de_otra_salida');
  });

  it('sin referencia (BBVA «DEV. DEPOSITO ELECTRONICO») y una sola salida de ese importe → devuelta', () => {
    const s = sal('s1', '2026-10-10', 300, 'PAGO CUENTA DE TERCERO/0000000 BNET 0000000000 Proveedor');
    expect(devolucionDelPago(s, [dev('d1', '2026-10-13', 300, 'DEV. DEPOSITO ELECTRONICO')], [s]).estado).toBe('devuelta');
  });

  it('sin referencia y dos salidas del mismo importe → ambigua: no se adivina cuál', () => {
    const a = sal('sa', '2026-10-10', 300, 'PAGO CUENTA DE TERCERO/1');
    const b = sal('sb', '2026-10-11', 300, 'PAGO CUENTA DE TERCERO/2');
    expect(devolucionDelPago(a, [dev('d1', '2026-10-12', 300, 'DEV. DEPOSITO ELECTRONICO')], [a, b])).toMatchObject({ estado: 'ambigua', salidas: 2 });
  });

  it('⭐ el reenvío el mismo día, por el mismo importe y desde la misma cuenta: la referencia-fecha de Banorte no los separa → ambigua', () => {
    const original = sal('s1', '2026-12-08', 1000.5, BANORTE_SALIDA);
    const reenvio = sal('s2', '2026-12-08', 1000.5, 'COMPRA ORDEN DE PAGO SPEI 081226 =REFERENCIA CTA/CLABE: 111111111111111111');
    const d = dev('d1', '2026-12-08', 1000.5, BANORTE_DEV);
    expect(devolucionDelPago(original, [d], [original, reenvio])).toMatchObject({ estado: 'ambigua', salidas: 2 });
    expect(devolucionDelPago(reenvio, [d], [original, reenvio])).toMatchObject({ estado: 'ambigua', salidas: 2 });
  });

  it('la devolución que ya marcó otro pago no se vuelve a usar (uno a uno)', () => {
    const s = sal('s1', '2026-12-08', 1000.5, BANORTE_SALIDA);
    expect(devolucionDelPago(s, [dev('d1', '2026-12-08', 1000.5, BANORTE_DEV, 'otro-pago')], [s])).toMatchObject({ estado: 'ya_usada', pago: 'otro-pago' });
  });

  it('fuera de la ventana (antes de la salida, o más de 3 días después) o por otro importe → sin devolución', () => {
    const s = sal('s1', '2026-12-08', 1000.5, BANORTE_SALIDA);
    expect(devolucionDelPago(s, [dev('d1', '2026-12-07', 1000.5, BANORTE_DEV)], [s]).estado).toBe('sin_devolucion');
    expect(devolucionDelPago(s, [dev('d1', '2026-12-12', 1000.5, BANORTE_DEV)], [s]).estado).toBe('sin_devolucion');
    expect(devolucionDelPago(s, [dev('d1', '2026-12-09', 1000.51, BANORTE_DEV)], [s]).estado).toBe('sin_devolucion');
    expect(devolucionDelPago(s, [], [s]).estado).toBe('sin_devolucion');
  });

  it('⭐ la devolución del banco y la capturada a mano apuntan a la misma salida → gana la del banco, que trae la causa, en cualquier orden', () => {
    const s = sal('s1', '2026-12-08', 1000.5, BANORTE_SALIDA);
    for (const [banco, mano] of [['d1', 'd2'], ['d2', 'd1']]) {
      const r = devolucionDelPago(s, [dev(mano, '2026-12-08', 1000.5, 'Dev Spei Proveedor'), dev(banco, '2026-12-08', 1000.5, BANORTE_DEV)], [s]);
      expect(r).toMatchObject({ estado: 'devuelta', devolucion: { id: banco }, causa: 'CUENTA CANCELADA' });
    }
  });
});

describe('[PGP.260] R1 · lo que se lee del concepto', () => {
  it('referencia: Banorte, Santander y Bajío sí; BBVA y la captura a mano no', () => {
    expect(referenciaDeLaDevolucion(BANORTE_DEV)).toBe('081226');
    expect(referenciaDeLaDevolucion('SPEI DEVUELTOSANTANDER/0038000000 014 0261126TRASPASO A BB')).toBe('0038000000');
    expect(referenciaDeLaDevolucion('SPEI DEVUELTOBAJIO/0000000003 030 0000000000')).toBe('0000000003');
    expect(referenciaDeLaDevolucion('DEV. DEPOSITO ELECTRONICO')).toBeNull();
    expect(referenciaDeLaDevolucion('Dev Spei Proveedor')).toBeNull();
    expect(referenciaDeLaDevolucion(null)).toBeNull();
  });

  it('causa y cuenta cancelada', () => {
    expect(causaDeLaDevolucion('DEV. DEPOSITO ELECTRONICO')).toBeNull();
    expect(esCuentaCancelada(BANORTE_DEV)).toBe(true);
    expect(esCuentaCancelada('DEV.SPEIESTRUCTURA INF ADIC INREFERENCIA: 111226')).toBe(false);
  });

  it('el prefijo del documento de Kepler, como lo arma el worker', () => {
    expect(tipoYSerieDelPrefijo('XD2601')).toEqual({ tipo: 26, serie: 1 });
    expect(tipoYSerieDelPrefijo('XD2501')).toEqual({ tipo: 25, serie: 1 });
    expect(tipoYSerieDelPrefijo('CAL')).toBeNull();
    expect(tipoYSerieDelPrefijo(null)).toBeNull();
  });
});

describe('[PGP.260] R1 · cuándo se puede marcar rebotado', () => {
  const pago = { status: 'executed', probado_por_el_banco: true, partido: false, de_contrato: false, ejercio_presupuesto: false };
  const devuelta = devolucionDelPago(sal('s1', '2026-12-08', 10, BANORTE_SALIDA), [dev('d1', '2026-12-08', 10, BANORTE_DEV)], [sal('s1', '2026-12-08', 10, BANORTE_SALIDA)]);
  const cancelado: KeplerDelPago = { estado: 'cancelado', documento: 'XD2601-0000001 de la sucursal A' };

  it('⭐ D1 + D2: devuelta y con el X-D-26 cancelado (o sin documento) → se puede', () => {
    expect(motivoParaNoRebotar(pago, devuelta, cancelado)).toBeNull();
    expect(motivoParaNoRebotar(pago, devuelta, { estado: 'sin_documento' })).toBeNull();
  });

  it('⭐ D2: el X-D-26 sigue vivo en Kepler → se niega y dice cuál cancelar', () => {
    expect(motivoParaNoRebotar(pago, devuelta, { estado: 'vivo', documento: 'XD2601-0000002 de la sucursal B' })).toMatch(/sigue vivo el X-D-26 XD2601-0000002 de la sucursal B/);
    expect(motivoParaNoRebotar(pago, devuelta, { estado: 'no_se_ve', documento: 'XD2601-0000002 de la sucursal B' })).toMatch(/no encuentra/);
    expect(motivoParaNoRebotar(pago, devuelta, { estado: 'escribiendo' })).toMatch(/escribiendo/);
  });

  it('⭐ D1: sin devolución que sea de esta salida → se niega', () => {
    expect(motivoParaNoRebotar(pago, { estado: 'sin_devolucion' }, cancelado)).toMatch(/no muestra una devoluci/);
    const d = dev('d1', '2026-12-08', 10, BANORTE_DEV);
    expect(motivoParaNoRebotar(pago, { estado: 'ambigua', devolucion: d, salidas: 2 }, cancelado)).toMatch(/Hay 2 salidas de \$10\.00/);
    expect(motivoParaNoRebotar(pago, { estado: 'de_otra_salida', devolucion: d, referencia: '081226' }, cancelado)).toMatch(/es de otra salida/);
    expect(motivoParaNoRebotar(pago, { estado: 'ya_usada', devolucion: d, pago: 'x' }, cancelado)).toMatch(/ya se us/);
  });

  it('sólo un pago ejecutado, probado por una salida del banco y no partido', () => {
    expect(motivoParaNoRebotar({ ...pago, status: 'pending' }, devuelta, cancelado)).toMatch(/Sólo un pago ya pagado/);
    expect(motivoParaNoRebotar({ ...pago, probado_por_el_banco: false }, devuelta, cancelado)).toMatch(/no lo probó una salida del banco/);
    expect(motivoParaNoRebotar({ ...pago, partido: true }, devuelta, cancelado)).toMatch(/varias transferencias/);
  });

  it('⭐ lo que la Suite todavía no sabe regresar se niega, aunque la devolución y Kepler estén bien', () => {
    expect(motivoParaNoRebotar({ ...pago, de_contrato: true }, devuelta, cancelado)).toMatch(/cargo de contrato/);
    expect(motivoParaNoRebotar({ ...pago, ejercio_presupuesto: true }, devuelta, cancelado)).toMatch(/partida del presupuesto/);
  });

  it('⭐ D2 sin documento ligado: si Kepler tiene un pago vivo de esas facturas, se niega y dice cuál', () => {
    expect(motivoParaNoRebotar(pago, devuelta, { estado: 'sin_ligar', documento: 'XD2601-0000003 de la sucursal A' })).toMatch(/no ligó: XD2601-0000003 de la sucursal A/);
  });
});

describe('[PGP.260] R1.1 · el importe volvió a salir del banco', () => {
  const pago = { status: 'executed', probado_por_el_banco: true, partido: false, de_contrato: false, ejercio_presupuesto: false };
  const devuelta = { estado: 'devuelta' as const, devolucion: { id: 'd', fecha: '2026-12-11', importe: 10, concepto: 'DEV', reclamada_por: null }, referencia: null, causa: null };
  const otra = { fuente: 'el libro del banco', fecha: '2026-12-12', cuenta: 'BANCO 0001', importe: 10 };

  it('⛔ se niega y dice cuándo, de dónde y cuánto', () => {
    expect(motivoParaNoRebotar(pago, devuelta, { estado: 'sin_documento' }, otra)).toMatch(/volvió a salir el 12 de diciembre \(BANCO 0001, \$10\.00\) y no regresó.*no lo marques\./);
  });

  it('con el X-D-26 vivo no pide cancelarlo sin volver a capturarlo (antes pedía sólo cancelarlo)', () => {
    const m = motivoParaNoRebotar(pago, devuelta, { estado: 'vivo', documento: 'XD2601-0000002 de la sucursal B' }, otra);
    expect(m).toMatch(/su X-D-26 XD2601-0000002 de la sucursal B sigue vivo en Kepler: no lo canceles sin volver a capturarlo/);
    expect(m).not.toMatch(/Cancélalo primero/);
  });

  it('con el X-D-26 ya cancelado dice que falta volver a capturar el pago en Kepler', () => {
    expect(motivoParaNoRebotar(pago, devuelta, { estado: 'cancelado', documento: 'XD2601-0000002' }, otra)).toMatch(/falta volver a capturar el pago en Kepler/);
  });

  it('sin otra salida, se puede; y lo que ya se negaba se niega por lo suyo', () => {
    expect(motivoParaNoRebotar(pago, devuelta, { estado: 'sin_documento' }, null)).toBeNull();
    expect(motivoParaNoRebotar(pago, { estado: 'sin_devolucion' }, { estado: 'sin_documento' }, otra)).toMatch(/no muestra una devoluci/);
  });
});
