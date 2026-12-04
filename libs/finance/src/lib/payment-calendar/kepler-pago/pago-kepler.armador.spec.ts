import {
  MOTIVO_SIN_AUTORIZAR_SOLO_COMPROBANTE, armarPagoKepler, armarPagosKepler, conceptoDeFactura, escrituraDePagoEncendida, ivaProporcional, motivosParaNoEscribir, sucursalesConPagoEnEfectivo,
  type FacturaAPagar, type PagoKeplerEntrada, type PagoSuite,
} from './pago-kepler.armador';

/**
 * `[PGP.71]` El armador del `X-D-26`. Los casos que importan son los negativos: cada uno es una
 * forma de escribir en el ERP un pago que se ve bien y significa otra cosa.
 */
const factura = (o: Partial<FacturaAPagar> = {}): FacturaAPagar => ({
  almacen: '00', tipo: 20, subtipo: 1, folio: '0009469', concepto: 'C-001', referencia: '0-F9760',
  saldo: 1160, aplicado: 1160, iva: 160, ieps: 0, total: 1160, ...o,
});
const entrada = (o: Partial<PagoKeplerEntrada> = {}): PagoKeplerEntrada => ({
  sucursal: '00', fecha: '2026-11-05', hora: '10:30', referencia: 'PG-0001', importe: 1160,
  cuentaTesoreria: '4176', destino: 'BBVA · CLABE 012180001234567899',
  proveedor: { codigo: 'CA041', rfc: 'DAY060209FI2', nombre: 'DISTRIBUCIONES AYARI', domicilio: ['CAMINO 1', 'MEXICO', ''], dias: 30 },
  facturas: [factura()], ...o,
});

describe('[PGP.71] armarPagoKepler', () => {
  it('un pago de una factura: cabecera, CxP, aplicación y saldo', () => {
    const r = armarPagoKepler(entrada());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.plan.kdm1).toMatchObject({ c10: 'CA041', c11: 'PG-0001', c12: 'C-001', c48: 'CEDIS', c16: 1160, c42: 1160, c45: '4176', c17: 30, c67: 'SUITE', c85: '012', c86: '' });
    expect(r.plan.kdxe).toMatchObject({ c11: 1160, c17: 1160, c20: 0, c22: '4176', c16: 'PG-0001', c18: 'C-001' });
    expect(r.plan.kdxf).toEqual([{ c1: '00', c2: 'CA041', c3: '2026-11-05', c4: 26, c5: 1, c7: 20, c8: 1, c9: '0009469', c10: 1160, c11: 1160 }]);
    expect(r.plan.saldos).toEqual([{ almacen: '00', acreedor: 'CA041', tipo: 20, subtipo: 1, folio: '0009469', menos: 1160 }]);
  });

  it('dos facturas: una aplicación por factura y el IVA proporcional a lo aplicado', () => {
    const r = armarPagoKepler(entrada({
      importe: 1580,
      facturas: [factura(), factura({ folio: '0009470', saldo: 1000, aplicado: 420, iva: 0, ieps: 80, total: 1080 })],
    }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.plan.kdxf.map((f) => f['c10'])).toEqual([1160, 420]);
    // 1160 × 160/1160 = 160 de IVA; 420 × 80/1080 = 31.111… de IEPS
    expect(r.plan.kdm1).toMatchObject({ c81: 160, c84: 31.11 });
  });

  it('sin CLABE válida, el código de banco queda vacío: no se adivina', () => {
    const r = armarPagoKepler(entrada({ destino: 'BBVA cuenta 1234' }));
    expect(r.ok && r.plan.kdm1['c85']).toBe('');
  });

  it('sin días de crédito conocidos, c17 se queda como lo trae la plantilla', () => {
    const r = armarPagoKepler(entrada({ proveedor: { ...entrada().proveedor, dias: null } }));
    expect(r.ok && 'c17' in r.plan.kdm1).toBe(false);
  });

  // ── Lo que NO se escribe ─────────────────────────────────────────────────────────────────
  const rechaza = (e: PagoKeplerEntrada, texto: RegExp) => {
    const r = armarPagoKepler(e);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.motivos.join(' | ')).toMatch(texto);
  };

  it('rechaza aplicar más de lo que Kepler dice que se debe', () => {
    rechaza(entrada({ facturas: [factura({ saldo: 1000 })] }), /debe 1000\.00 en Kepler/);
  });
  it('[PGP.179] el nombre largo: completo en el documento, sus primeras 40 letras en la póliza (como Kepler)', () => {
    const nombre = 'COMERCIALIZADORA DE PRODUCTOS DEL BAJIO SA DE CV'; // 48 letras, como CC010
    const r = armarPagoKepler(entrada({ proveedor: { codigo: 'CC010', rfc: 'X', nombre, domicilio: ['', '', ''], dias: 30 } }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.plan.kdm1['c32']).toBe(nombre);
    expect(r.plan.poliza.renglones.every((x) => x['c6'] === nombre.slice(0, 40))).toBe(true);
    // ⛔ control: un nombre de 40 o menos pasa entero
    const corto = armarPagoKepler(entrada());
    expect(corto.ok && corto.plan.poliza.renglones.every((x) => x['c6'] === 'DISTRIBUCIONES AYARI')).toBe(true);
  });
  it('rechaza un importe que no es la suma de lo aplicado', () => {
    rechaza(entrada({ importe: 1200 }), /no es la suma/);
  });
  it('rechaza facturas con conceptos distintos (Kepler pide uno)', () => {
    rechaza(entrada({ importe: 2320, facturas: [factura(), factura({ folio: '2', concepto: 'C-010' })] }), /conceptos distintos/);
  });
  it('rechaza el efectivo de Caja General (D1)', () => {
    rechaza(entrada({ cuentaTesoreria: '0011' }), /Caja General/);
  });
  it('[PGP.254] el efectivo pasa SÓLO con permiso explícito de quien llama', () => {
    const r = armarPagoKepler(entrada({ cuentaTesoreria: '0011', permiteEfectivo: true }));
    expect(r.ok).toBe(true);
    expect(r.ok && r.plan.kdm1['c45']).toBe('0011');
    // ⛔ control negativo: el MISMO pago sin el permiso —y con el permiso en false— sigue rechazado.
    rechaza(entrada({ cuentaTesoreria: '0011' }), /Caja General/);
    rechaza(entrada({ cuentaTesoreria: '0011', permiteEfectivo: false }), /Caja General/);
    // ⛔ y el permiso NO afloja ninguna otra regla: con él puesto, un importe que no cuadra se rechaza igual.
    rechaza(entrada({ cuentaTesoreria: '0011', permiteEfectivo: true, importe: 1200 }), /no es la suma/);
  });
  it('rechaza un acreedor que no es de compra (C…) ni de gasto (G…)', () => {
    rechaza(entrada({ proveedor: { ...entrada().proveedor, codigo: 'AB003' } }), /no es un proveedor de compra \(C…\) ni un acreedor de gasto/);
  });
  it('[PGP.180] el acreedor de gasto sólo se paga contra gastos X-A-10: contra una factura de compra, no', () => {
    rechaza(entrada({ proveedor: { ...entrada().proveedor, codigo: 'GB001', conceptoUltimoPago: '012' } }), /sólo se paga contra gastos \(X-A-10\)/);
  });
  it('rechaza una factura de otro almacén que el servidor', () => {
    rechaza(entrada({ facturas: [factura({ almacen: '01' })] }), /almacén 01/);
  });
  it('rechaza un pago sin facturas o sin cuenta de tesorería', () => {
    rechaza(entrada({ facturas: [], importe: 0 }), /ninguna factura/);
    rechaza(entrada({ cuentaTesoreria: ' ' }), /cuenta de tesorería/);
  });
});

describe('[PGP.71] ivaProporcional', () => {
  it('una factura sin total no aporta (no divide entre cero)', () => {
    expect(ivaProporcional([{ aplicado: 100, iva: 16, ieps: 0, total: 0 }])).toEqual({ c81: 0, c82: 0, c84: 0 });
  });
  it('c82 va sin redondear y c81 a centavos', () => {
    const r = ivaProporcional([{ aplicado: 100, iva: 1, ieps: 0, total: 3 }]);
    expect(r.c81).toBe(33.33);
    expect(r.c82).toBeCloseTo(33.3333333, 6);
  });
});

describe('[PGP.71] E3.3 motivosParaNoEscribir', () => {
  const pago = (o: Partial<PagoSuite> = {}): PagoSuite => ({
    status: 'executed', payment_method: 'transferencia', origen_kind: 'bank', kepler_payment_folio: null,
    lot_status: 'released', items: [{ obligation_source: 'kepler_payable', branch_code: '00' }], validacion_estado: 'validado', ...o,
  });
  it('autorizado, pagado, por transferencia y sin ligar: se puede', () => {
    expect(motivosParaNoEscribir(pago())).toEqual([]);
  });
  it('⛔ un pago sin marcar pagado NO se escribe', () => {
    expect(motivosParaNoEscribir(pago({ status: 'pending' }))).toContain('El pago no está marcado como pagado');
  });
  // `[PGP.104]` F2: marcado pagado no basta; lo prueban el banco Y el comprobante.
  it('⛔ [PGP.104] sin validar con banco y comprobante NO se escribe, aunque esté marcado pagado', () => {
    for (const e of ['falta_comprobante', 'esperando_banco', 'discrepa', 'sin_cuenta', null]) {
      expect(motivosParaNoEscribir(pago({ validacion_estado: e }))).toContain('El pago no está validado con el estado de cuenta y su comprobante');
    }
  });
  it('⛔ un día sin autorizar NO se escribe', () => {
    expect(motivosParaNoEscribir(pago({ lot_status: 'in_prep' }))).toContain('El día no está autorizado');
  });
  // `[PGP.130]` D1: el comprobante prueba el pago igual que el banco (su autorización se exigió al casarlo).
  it('[PGP.130] probado por su comprobante: se escribe aunque el día no esté firmado y sin la validación con el banco', () => {
    expect(motivosParaNoEscribir(pago({ lot_status: 'in_prep', validacion_estado: null, probado_por_comprobante: true }))).toEqual([]);
  });
  it('⛔ [PGP.130] el comprobante no salta lo demás: sin marcar pagado, ya ligado o en efectivo, no', () => {
    expect(motivosParaNoEscribir(pago({ probado_por_comprobante: true, status: 'pending' }))).toContain('El pago no está marcado como pagado');
    expect(motivosParaNoEscribir(pago({ probado_por_comprobante: true, kepler_payment_folio: '0024276' })).join(' ')).toMatch(/duplicaría/);
    expect(motivosParaNoEscribir(pago({ probado_por_comprobante: true, payment_method: 'efectivo' })).length).toBeGreaterThan(0);
  });
  // `[PGP.232]` Edgar, 2026-11-27: el comprobante escribe en Kepler; el banco re-afirma después. Ya no se retiene.
  it('[PGP.232] sin autorizar y probado SÓLO por su comprobante: se escribe ya (antes esperaba al banco, [PGP.192])', () => {
    const solo = pago({ lot_status: 'in_prep', validacion_estado: null, probado_por_comprobante: true, autorizado: false });
    expect(motivosParaNoEscribir(solo)).toEqual([]);
    expect(motivosParaNoEscribir(solo)).not.toContain(MOTIVO_SIN_AUTORIZAR_SOLO_COMPROBANTE);
    expect(motivosParaNoEscribir({ ...solo, probado_por_el_banco: true })).toEqual([]);
  });
  it('⛔ [PGP.232] sin autorizar, sin comprobante y sin banco: sigue sin escribirse (nada probó la salida)', () => {
    expect(motivosParaNoEscribir(pago({ lot_status: 'in_prep', validacion_estado: null, autorizado: false })).length).toBeGreaterThan(0);
  });
  it('[PGP.192] autorizado, o sin saberlo (llamadores de antes): el comprobante solo basta, como en [PGP.130]', () => {
    const base = { lot_status: 'in_prep', validacion_estado: null, probado_por_comprobante: true };
    expect(motivosParaNoEscribir(pago({ ...base, autorizado: true }))).toEqual([]);
    expect(motivosParaNoEscribir(pago(base))).toEqual([]);
  });
  it('[PGP.192] el resguardo es del comprobante: lo que probó el banco sin autorizar se escribe (D6)', () => {
    expect(motivosParaNoEscribir(pago({ lot_status: 'in_prep', validacion_estado: null, probado_por_el_banco: true, autorizado: false }))).toEqual([]);
  });
  it('⛔ uno ya ligado a un X-D-26 no se vuelve a escribir (sería un pago doble)', () => {
    expect(motivosParaNoEscribir(pago({ kepler_payment_folio: '0023969' })).join(' ')).toMatch(/duplicaría/);
  });
  it('⛔ efectivo, factoraje, renglones que no son de Kepler, dos sucursales o factura saldada: no', () => {
    expect(motivosParaNoEscribir(pago({ payment_method: 'efectivo' })).length).toBeGreaterThan(0);
    expect(motivosParaNoEscribir(pago({ origen_kind: 'factoraje' })).length).toBeGreaterThan(0);
    expect(motivosParaNoEscribir(pago({ items: [{ obligation_source: 'budget_expense', branch_code: null }] })).length).toBeGreaterThan(0);
    expect(motivosParaNoEscribir(pago({ items: [{ obligation_source: 'kepler_payable', branch_code: '00' }, { obligation_source: 'kepler_payable', branch_code: '01' }] })).length).toBeGreaterThan(0);
    expect(motivosParaNoEscribir(pago({ items: [{ obligation_source: 'kepler_payable', branch_code: '00', kepler_saldada: true }] })).length).toBeGreaterThan(0);
  });
});

describe('[PGP.71] E3.5 el interruptor', () => {
  it('apagado por default, con la variable vacía o mal escrita', () => {
    expect(escrituraDePagoEncendida({})).toBe(false);
    expect(escrituraDePagoEncendida({ KEPLER_PAGO_ESCRITURA: '' })).toBe(false);
    expect(escrituraDePagoEncendida({ KEPLER_PAGO_ESCRITURA: 'true' })).toBe(false);
    expect(escrituraDePagoEncendida({ KEPLER_PAGO_ESCRITURA: 'encendido' })).toBe(false);
  });
  it('encendido sólo con la palabra exacta', () => {
    expect(escrituraDePagoEncendida({ KEPLER_PAGO_ESCRITURA: 'encendida' })).toBe(true);
  });
});

describe('[PGP.111] P7 y P8: un X-D-26 por concepto, y el gasto con 007', () => {
  it('⭐ P7: facturas de dos sucursales salen como DOS X-D-26, cada uno con el importe de las suyas', () => {
    const r = armarPagosKepler(entrada({ importe: 2320, facturas: [factura(), factura({ folio: '2', concepto: 'C-010' })] }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.planes.map((p) => [p.concepto, p.importe, p.facturas.length])).toEqual([['C-001', 1160, 1], ['C-010', 1160, 1]]);
    expect(r.planes[1].plan.kdm1['c12']).toBe('C-010');
    expect(r.planes[1].plan.kdm1['c48']).toBe('MORELIA ABASTOS');
    expect(r.planes.every((p) => p.plan.kdm1['c11'] === entrada().referencia)).toBe(true);
  });
  it('con un solo concepto es exactamente armarPagoKepler', () => {
    const r = armarPagosKepler(entrada());
    const uno = armarPagoKepler(entrada());
    expect(r.ok && uno.ok && r.planes.length === 1 && JSON.stringify(r.planes[0].plan) === JSON.stringify(uno.plan)).toBe(true);
  });
  it('⛔ si una parte no se puede armar, no se arma ninguna (no se escribe medio pago)', () => {
    const r = armarPagosKepler(entrada({ importe: 2320, facturas: [factura(), factura({ folio: '2', concepto: 'C-010', saldo: 100 })] }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.motivos.join(' ')).toMatch(/C-010: La factura 20-1-2 debe 100.00/);
  });
  it('⛔ el importe del pago tiene que ser la suma de lo aplicado, también partido', () => {
    expect(armarPagosKepler(entrada({ importe: 2000, facturas: [factura(), factura({ folio: '2', concepto: 'C-010' })] })).ok).toBe(false);
  });
  it('⭐ P8: la factura de gasto (10-1) sin concepto se paga con 007; una de compra sin concepto se sigue rechazando', () => {
    expect(conceptoDeFactura({ tipo: 10, concepto: '' })).toBe('007');
    expect(conceptoDeFactura({ tipo: 10, concepto: ' C-002 ' })).toBe('C-002');
    expect(conceptoDeFactura({ tipo: 20, concepto: '' })).toBe('');
    const r = armarPagoKepler(entrada({ facturas: [factura({ tipo: 10, concepto: '' })] }));
    expect(r.ok && r.plan.kdm1['c12']).toBe('007');
    const sin = armarPagoKepler(entrada({ facturas: [factura({ concepto: '' })] }));
    expect(sin.ok).toBe(false);
    if (!sin.ok) expect(sin.motivos.join(' ')).toMatch(/no trae concepto/);
  });
});

/**
 * `[PGP.106]` Las cuatro escrituras que faltaban, contra un pago REAL de oficinas: `X-D-26 00/1/0024254` del
 * 9-nov-2026, dos facturas de CC016 (leído de `kepler_ods`: su `kdm5`, su póliza `E 227` en `kdc22611`).
 */
describe('[PGP.106] kdm5, póliza E y acumulados — contra el pago real 0024254', () => {
  const real = () => armarPagoKepler(entrada({
    referencia: '09/11/2026', fecha: '2026-11-09', importe: 244537.92,
    proveedor: { codigo: 'CC016', rfc: 'X', nombre: 'COMER. PEPSICO MEXICO S DE R L DE CV', domicilio: ['', '', ''], dias: 30 },
    facturas: [
      factura({ folio: '0009750', referencia: '0-F9760', saldo: 225850.19, aplicado: 225850.19, total: 225850.19, iva: 0 }),
      factura({ folio: '0009755', referencia: '0-F9761', saldo: 18687.73, aplicado: 18687.73, total: 18687.73, iva: 0 }),
    ],
  }));

  it('⭐ kdm5: un renglón por factura, como los que capturó Tesorería', () => {
    const r = real();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.plan.kdm5).toEqual([
      { c1: '00', c2: 'X', c3: 'D', c4: 26, c5: 1, c7: 1, c8: 'A', c9: 20, c10: 1, c11: '0009750', c12: 225850.19, c13: 225850.19, c14: '0-F9760' },
      { c1: '00', c2: 'X', c3: 'D', c4: 26, c5: 1, c7: 2, c8: 'A', c9: 20, c10: 1, c11: '0009755', c12: 18687.73, c13: 18687.73, c14: '0-F9761' },
    ]);
  });

  it('⭐ la póliza: cargo 201 por factura (renglones 1 y 2) y abono 102 por el total (renglón 3), como la E 227', () => {
    const r = real();
    if (!r.ok) throw new Error(r.motivos.join());
    expect(r.plan.poliza.tipo).toBe('E');
    expect(r.plan.poliza.fecha).toBe('2026-11-09');
    expect(r.plan.poliza.renglones.map((x) => [x['c10'], x['c3'], x['c4'], x['c5'], x['c9']])).toEqual([
      [1, '201', 'C', 225850.19, 225850.19],
      [2, '201', 'C', 18687.73, 18687.73],
      [3, '102', 'A', 244537.92, 244537.92],
    ]);
    expect(r.plan.poliza.renglones.every((x) => x['c6'] === 'COMER. PEPSICO MEXICO S DE R L DE CV' && x['c7'] === '09/11/2026' && x['c14'] === '00' && x['c23'] === '0')).toBe(true);
  });

  it('⭐ los acumulados: abono del acreedor en noviembre; 201 al cargo y 102 al abono por el total', () => {
    const r = real();
    if (!r.ok) throw new Error(r.motivos.join());
    expect(r.plan.acumulados).toEqual({
      anio: 2026, mes: 11, acreedor: 'CC016', abonoAcreedor: 244537.92,
      cuentas: [{ cuenta: '102', cargo: 0, abono: 244537.92 }, { cuenta: '201', cargo: 244537.92, abono: 0 }],
    });
  });

  it('⛔ la póliza cuadra (cargos = abonos) aunque lo aplicado traiga milésimas', () => {
    const facturas = [factura(), factura({ folio: '2', saldo: 420.01, aplicado: 420.004, total: 420 })];
    const r = armarPagoKepler(entrada({ importe: 1580, facturas }));
    if (!r.ok) throw new Error(r.motivos.join());
    const c = r.plan.acumulados.cuentas.reduce((s, m) => s + m.cargo, 0);
    const a = r.plan.acumulados.cuentas.reduce((s, m) => s + m.abono, 0);
    expect(Math.round(c * 100)).toBe(Math.round(a * 100));
  });

  it('⛔ si los centavos de cada factura no suman el total, no se arma (la póliza quedaría descuadrada)', () => {
    // 0.005 + 0.005 redondea a 0.01 + 0.01 = 0.02 en los cargos, y el total 0.01 en el abono.
    const r = armarPagoKepler(entrada({ importe: 0.01, facturas: [factura({ saldo: 1, aplicado: 0.005 }), factura({ folio: '2', saldo: 1, aplicado: 0.005 })] }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.motivos.join(' ')).toMatch(/descuadrada/);
  });

  it('P7: cada X-D-26 lleva su propia póliza con sólo sus facturas', () => {
    const r = armarPagosKepler(entrada({ importe: 2320, facturas: [factura(), factura({ folio: '2', concepto: 'C-010' })] }));
    if (!r.ok) throw new Error(r.motivos.join());
    expect(r.planes.map((p) => p.plan.poliza.renglones.length)).toEqual([2, 2]);
    expect(r.planes.map((p) => p.plan.acumulados.abonoAcreedor)).toEqual([1160, 1160]);
  });
});

describe('[PGP.180] el pago a un acreedor de gasto (G…)', () => {
  const gasto = (o: Partial<FacturaAPagar> = {}): FacturaAPagar =>
    factura({ tipo: 10, subtipo: 1, folio: '0009851', concepto: '', referencia: 'GNF-Z2', saldo: 280, aplicado: 280, iva: 0, total: 280, ...o });
  const acreedor = (conceptoUltimoPago: string | null) =>
    ({ codigo: 'GG008', rfc: 'XAXX010101000', nombre: 'GASTOS GENERALES', domicilio: ['', '', ''] as [string, string, string], dias: 0, conceptoUltimoPago });
  const motivos = (e: PagoKeplerEntrada): string[] => { const r = armarPagoKepler(e); return r.ok ? [] : r.motivos; };

  it('el mismo X-D-26 que a un proveedor, contra su gasto X-A-10, con el concepto de su último pago', () => {
    const r = armarPagoKepler(entrada({ importe: 280, proveedor: acreedor('012'), facturas: [gasto()] }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.plan.kdm1).toMatchObject({ c10: 'GG008', c12: '012', c16: 280, c31: 'Tra' });
    expect(r.plan.kdxf).toEqual([{ c1: '00', c2: 'GG008', c3: '2026-11-05', c4: 26, c5: 1, c7: 10, c8: 1, c9: '0009851', c10: 280, c11: 280 }]);
    expect(r.plan.poliza.renglones.map((x) => [x['c3'], x['c4'], x['c5']])).toEqual([['201', 'C', 280], ['102', 'A', 280]]);
  });

  it('sin un pago anterior no hay concepto: no se escribe (no se adivina el 007)', () => {
    expect(motivos(entrada({ importe: 280, proveedor: acreedor(null), facturas: [gasto()] })).join()).toMatch(/no tiene un pago anterior en Kepler/);
  });

  it('si el gasto sí trae concepto, manda el gasto; varios gastos del mismo acreedor son UN pago', () => {
    expect(conceptoDeFactura({ tipo: 10, concepto: '009' }, acreedor('012'))).toBe('009');
    const r = armarPagosKepler(entrada({ importe: 380, proveedor: acreedor('012'), facturas: [gasto(), gasto({ folio: '0009852', saldo: 100, aplicado: 100, total: 100 })] }));
    expect(r.ok && r.planes.map((x) => x.concepto)).toEqual(['012']);
  });

  it('⛔ control: el gasto de un proveedor de COMPRA sigue con el 007 de P8, aunque su último pago traiga otro concepto', () => {
    expect(conceptoDeFactura({ tipo: 10, concepto: '' }, { codigo: 'CA041', conceptoUltimoPago: 'C-010' })).toBe('007');
    expect(conceptoDeFactura({ tipo: 10, concepto: '' })).toBe('007');
  });
});

describe('[PGP.254] el dial del efectivo, por sucursal', () => {
  it('nace vacío: sin la variable, NINGUNA sucursal puede pagar en efectivo', () => {
    expect(sucursalesConPagoEnEfectivo({})).toEqual([]);
    expect(sucursalesConPagoEnEfectivo({ KEPLER_PAGO_EFECTIVO_SUCURSALES: '' })).toEqual([]);
    expect(sucursalesConPagoEnEfectivo({ KEPLER_PAGO_EFECTIVO_SUCURSALES: '   ' })).toEqual([]);
  });

  it('enciende SÓLO las sucursales que nombra, con dos dígitos', () => {
    expect(sucursalesConPagoEnEfectivo({ KEPLER_PAGO_EFECTIVO_SUCURSALES: '04, 05' })).toEqual(['04', '05']);
    // ⛔ Controles: nada de comodines, ni sucursales de un dígito, ni palabras.
    expect(sucursalesConPagoEnEfectivo({ KEPLER_PAGO_EFECTIVO_SUCURSALES: '*' })).toEqual([]);
    expect(sucursalesConPagoEnEfectivo({ KEPLER_PAGO_EFECTIVO_SUCURSALES: 'todas' })).toEqual([]);
    expect(sucursalesConPagoEnEfectivo({ KEPLER_PAGO_EFECTIVO_SUCURSALES: '4,005' })).toEqual([]);
  });

  it('⛔ es un candado APARTE: encender la escritura de pagos no enciende el efectivo', () => {
    const env = { KEPLER_PAGO_ESCRITURA: 'encendida' };
    expect(escrituraDePagoEncendida(env)).toBe(true);
    expect(sucursalesConPagoEnEfectivo(env)).toEqual([]);
  });
});
