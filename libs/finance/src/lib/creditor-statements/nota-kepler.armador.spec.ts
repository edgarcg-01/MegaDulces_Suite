import { movimientosDePoliza } from '../shared/kepler-contable';
import {
  POLIZA_FORMA_A, armarNotaKepler, fechaDeLaNota, observacionesDeNota, referenciaDeNota, repartirNota, uuidDeObservaciones,
  type FacturaANotar, type NotaKeplerEntrada,
} from './nota-kepler.armador';

/**
 * `[ECA.11]` R0 — el armador de la `X-D-55`. El valor esperado sale de las 380 capturadas a mano en la `00` (anexo
 * §8.7): contra ellas el armador dio la misma nota, columna por columna, en 370 de 370 armadas, salvo errores del
 * propio Kepler. Aquí se fija la regla con datos inventados; los negativos son las formas de escribir en el ERP una
 * nota que se ve bien y significa otra cosa.
 */
const UUID = '1a2b3c4d-0000-4000-8000-00000000abcd';
const factura = (o: Partial<FacturaANotar> = {}): FacturaANotar => ({
  almacen: '00', tipo: 20, subtipo: 1, folio: '0009469', referencia: '0-F9760', saldo: 5000, aplicado: 1080, ...o,
});
const entrada = (o: Partial<NotaKeplerEntrada> = {}): NotaKeplerEntrada => ({
  sucursal: '00', fecha: '2026-12-09', capturado: '2026-12-11', hora: '10:30', concepto: 'D-004',
  nota: { uuid: UUID, rfcEmisor: 'AAA010101AAA', serie: 'NC', folio: '110956', tipoRelacion: '01', vigente: true, moneda: 'MXN', total: 1080, iva: 0, ieps: 80 },
  proveedor: { codigo: 'CC022', rfc: 'AAA010101AAA', nombre: 'PROVEEDOR DE PRUEBA SA DE CV', domicilio: ['CALLE 1', 'CIUDAD', ''], dias: 30 },
  facturas: [factura()], ...o,
});
const ok = (e: NotaKeplerEntrada) => {
  const r = armarNotaKepler(e);
  if (!r.ok) throw new Error(r.motivos.join(' | '));
  return r.plan;
};
const rechaza = (e: NotaKeplerEntrada, texto: RegExp) => {
  const r = armarNotaKepler(e);
  expect(r.ok).toBe(false);
  if (!r.ok) expect(r.motivos.join(' | ')).toMatch(texto);
};

describe('[ECA.11] armarNotaKepler', () => {
  it('una nota con IEPS sobre una factura: documento, CxP, aplicación, saldo y renglón kdm5', () => {
    const p = ok(entrada());
    expect(p.tipo).toBe(55);
    expect(p.kdm1).toMatchObject({
      c9: '2026-12-09', c68: '2026-12-11', c69: '10:30', c67: 'SUITE', c10: 'CC022', c22: 'AAA010101AAA',
      c11: 'NC110956', c12: 'D-004', c16: 1080, c42: 1080, c14: 0, c15: 80, c31: 'Not', c43: 'N', c45: '', c48: '',
      c17: 30, c81: '', c82: 0, c84: '', c85: '', c86: '', c24: `UUID ${UUID.toUpperCase()}`,
    });
    expect(p.kdxe).toEqual({ c2: 'CC022', c7: '2026-12-09', c9: 30, c11: 1080, c17: 1080, c13: 0, c14: 80, c16: 'NC110956', c18: 'D-004', c20: 0, c22: '' });
    expect(p.kdxf).toEqual([{ c1: '00', c2: 'CC022', c3: '2026-12-09', c4: 55, c5: 1, c7: 20, c8: 1, c9: '0009469', c10: 1080, c11: 1080 }]);
    expect(p.saldos).toEqual([{ almacen: '00', acreedor: 'CC022', tipo: 20, subtipo: 1, folio: '0009469', menos: 1080 }]);
    expect(p.kdm5).toEqual([{ c1: '00', c2: 'X', c3: 'D', c4: 55, c5: 1, c7: 1, c8: 'A', c9: 20, c10: 1, c11: '0009469', c12: 1080, c13: 1080, c14: '0-F9760' }]);
  });

  it('⭐ la póliza es D, forma A: 201 cargo, IEPS ABONO a 122-002 y 513 abono por el resto, con fecha de captura', () => {
    const p = ok(entrada());
    expect(p.poliza.tipo).toBe('D');
    expect(p.poliza.fecha).toBe('2026-12-11');
    expect(p.poliza.renglones.map((r) => `${r['c10']} ${r['c3']} ${r['c4']} ${r['c5']}`)).toEqual(['1 201 C 1080', '2 122-002 A 80', '3 513 A 1000']);
    for (const r of p.poliza.renglones) expect(r).toMatchObject({ ...POLIZA_FORMA_A, c7: 'NC110956', c14: '00', c6: 'PROVEEDOR DE PRUEBA SA DE CV' });
    expect(p.acumulados).toMatchObject({ anio: 2026, mes: 12, acreedor: 'CC022', abonoAcreedor: 1080 });
  });

  it('varias facturas: un cargo 201 por factura y una aplicación por factura; la póliza cuadra', () => {
    const p = ok(entrada({ facturas: [factura({ aplicado: 700.5 }), factura({ folio: '0009470', referencia: '0-F9761', aplicado: 379.5 })] }));
    expect(p.kdxf.map((f) => [f['c9'], f['c10']])).toEqual([['0009469', 700.5], ['0009470', 379.5]]);
    expect(p.kdm5.map((k) => [k['c7'], k['c14']])).toEqual([[1, '0-F9760'], [2, '0-F9761']]);
    expect(p.poliza.renglones.map((r) => `${r['c3']}${r['c4']}${r['c5']}`)).toEqual(['201C700.5', '201C379.5', '122-002A80', '513A1000']);
  });

  it('sin IEPS no hay renglón 122-002 (como las 114 de la forma B sin IEPS) y se avisa', () => {
    const p = ok(entrada({ nota: { ...entrada().nota, ieps: 0 } }));
    expect(p.poliza.renglones.map((r) => `${r['c3']}${r['c4']}`)).toEqual(['201C', '513A']);
    expect(p.avisos.join(' ')).toMatch(/sin IEPS/i);
  });

  it('con IVA: abono a 122-001 antes del IEPS; c82 es el IVA sin redondear y c81 va vacío (las 385 de la 00)', () => {
    const p = ok(entrada({ nota: { ...entrada().nota, total: 1260, iva: 160.0004, ieps: 80 }, facturas: [factura({ aplicado: 1260 })] }));
    expect(p.poliza.renglones.map((r) => `${r['c3']}${r['c4']}${r['c5']}`)).toEqual(['201C1260', '122-001A160', '122-002A80', '513A1020']);
    expect(p.kdm1).toMatchObject({ c14: 160, c81: '', c82: 160.0004 });
    expect(p.avisos.join(' ')).toMatch(/IVA/);
  });

  it('la póliza cuadra a centavos en cualquier reparto (cargos = abonos = total)', () => {
    for (let i = 1; i <= 60; i++) {
      const total = Math.round((137.13 * i + 0.07 * (i % 7)) * 100) / 100;
      const ieps = Math.round(total * 0.0741 * 100) / 100, iva = i % 3 === 0 ? Math.round(total * 0.1379 * 100) / 100 : 0;
      const a = Math.round(total * 0.37 * 100) / 100;
      const p = ok(entrada({
        nota: { ...entrada().nota, total, ieps, iva },
        facturas: [factura({ aplicado: a, saldo: total }), factura({ folio: '0009470', aplicado: Math.round((total - a) * 100) / 100, saldo: total })],
      }));
      const m = movimientosDePoliza(p.poliza);
      const cargos = Math.round(m.reduce((s, x) => s + x.cargo, 0) * 100), abonos = Math.round(m.reduce((s, x) => s + x.abono, 0) * 100);
      expect([cargos, abonos]).toEqual([Math.round(total * 100), Math.round(total * 100)]);
    }
  });

  it('sin referencia del SAT, el cargo 201 lleva la de su factura y los abonos van vacíos (las 25 medidas)', () => {
    const p = ok(entrada({ nota: { ...entrada().nota, serie: null, folio: null } }));
    expect(p.kdm1['c11']).toBe('');
    expect(p.poliza.renglones.map((r) => r['c7'])).toEqual(['0-F9760', '', '']);
  });

  it('D5: aplicada a otra factura, las observaciones nombran la original sin pasar de 60', () => {
    const p = ok(entrada({ facturaOriginal: '0009001' }));
    expect(p.kdm1['c24']).toBe(`UUID ${UUID.toUpperCase()} FAC 0009001`);
    expect(String(p.kdm1['c24']).length).toBeLessThanOrEqual(60);
    expect(uuidDeObservaciones(String(p.kdm1['c24']))).toBe(UUID.toUpperCase());
  });

  // ── Lo que NO se escribe ───────────────────────────────────────────────────────────────────────────────────
  it('una devolución (relación 03) no es una X-D-55: va por R5', () => {
    rechaza(entrada({ nota: { ...entrada().nota, tipoRelacion: '03' } }), /devoluci[oó]n.*X-D-40/i);
  });
  it('otra relación (07, anticipo) no se escribe', () => {
    rechaza(entrada({ nota: { ...entrada().nota, tipoRelacion: '07' } }), /sólo se escribe la nota de crédito/);
  });
  it('una nota cancelada en el SAT no se aplica', () => {
    rechaza(entrada({ nota: { ...entrada().nota, vigente: false } }), /cancelada/);
  });
  it('una nota en dólares no se escribe: no se midió', () => {
    rechaza(entrada({ nota: { ...entrada().nota, moneda: 'USD' } }), /USD/);
  });
  it('un UUID mal formado no sirve de llave', () => {
    rechaza(entrada({ nota: { ...entrada().nota, uuid: 'NC110956' } }), /UUID/);
  });
  it('el RFC de Kepler distinto del de la nota: es otro proveedor', () => {
    rechaza(entrada({ proveedor: { ...entrada().proveedor, rfc: 'BBB020202BBB' } }), /RFC/);
  });
  it('el RFC vacío en Kepler no frena (134 de 380 lo traen vacío): se escribe el del SAT', () => {
    const p = ok(entrada({ proveedor: { ...entrada().proveedor, rfc: '' } }));
    expect(p.kdm1['c22']).toBe('AAA010101AAA');
  });
  it('un acreedor de gasto (G…) no recibe X-D-55 de la Suite', () => {
    rechaza(entrada({ proveedor: { ...entrada().proveedor, codigo: 'GAF001' } }), /proveedor de compra/);
  });
  it('sin concepto no se escribe: lo elige la persona (D1)', () => {
    rechaza(entrada({ concepto: '  ' }), /concepto/i);
  });
  it('D6: no se aplica más que el saldo de la factura', () => {
    rechaza(entrada({ facturas: [factura({ saldo: 1000 })] }), /D6/);
  });
  it('D5: lo aplicado tiene que ser el total; lo que no cabe espera', () => {
    rechaza(entrada({ facturas: [factura({ aplicado: 1000 })] }), /no es el total/);
  });
  it('una factura de otro almacén no se toca desde este servidor', () => {
    rechaza(entrada({ facturas: [factura({ almacen: '01' })] }), /almacén 01/);
  });
  it('la misma factura dos veces', () => {
    rechaza(entrada({ facturas: [factura({ aplicado: 540 }), factura({ aplicado: 540 })] }), /dos veces/);
  });
  it('un documento que no es factura de compra ni de gasto', () => {
    rechaza(entrada({ facturas: [factura({ tipo: 26 })] }), /no es una factura/);
  });
  it('impuestos que no caben en el total', () => {
    rechaza(entrada({ nota: { ...entrada().nota, iva: 1000, ieps: 80 } }), /no caben/);
  });
  it('documento y captura en meses distintos: la póliza quedaría en otro mes', () => {
    rechaza(entrada({ fecha: '2026-11-28' }), /otro mes/);
  });
});

describe('[ECA.11] piezas de la nota', () => {
  it('la referencia: serie y folio en 20; si no caben, el folio; si tampoco, su final', () => {
    expect(referenciaDeNota('NC', '110956')).toBe('NC110956');
    expect(referenciaDeNota(null, null)).toBe('');
    expect(referenciaDeNota('SERIE-MUY-LARGA', '1234567890')).toBe('1234567890');
    expect(referenciaDeNota('X', '123456789012345678901234')).toBe('56789012345678901234');
  });
  it('las observaciones caben en 60 y el UUID se recupera de ellas (en mayúsculas)', () => {
    const o = observacionesDeNota(UUID);
    expect(o).toBe(`UUID ${UUID.toUpperCase()}`);
    expect(o.length).toBe(41);
    expect(uuidDeObservaciones(o)).toBe(UUID.toUpperCase());
    expect(uuidDeObservaciones('DESCUENTO PRONTO PAGO')).toBeNull();
    expect(uuidDeObservaciones(null)).toBeNull();
  });
  it('D4: el timbrado si su periodo está abierto y es de este mes; si no, hoy', () => {
    expect(fechaDeLaNota('2026-12-03', '2026-12-11', '2026-12-01')).toBe('2026-12-03');
    expect(fechaDeLaNota('2026-11-28', '2026-12-11', '2026-11-01')).toBe('2026-12-11');
    expect(fechaDeLaNota('2026-12-03', '2026-12-11', '2026-12-05')).toBe('2026-12-11');
    expect(fechaDeLaNota('2026-12-20', '2026-12-11', '2026-12-01')).toBe('2026-12-11');
    expect(fechaDeLaNota('2026-12-03', '2026-12-11', null)).toBe('2026-12-11');
  });
  it('D6 + D5: reparte hasta el saldo de cada factura, en orden, y dice lo que sobra', () => {
    const r = repartirNota(1500, [{ folio: 'A', saldo: 0 }, { folio: 'B', saldo: 1000.004 }, { folio: 'C', saldo: 300 }]);
    expect(r.aplicaciones.map((a) => [a.folio, a.aplicado])).toEqual([['B', 1000], ['C', 300]]);
    expect(r.sobrante).toBe(200);
    expect(repartirNota(0.3, [{ saldo: 0.1 }, { saldo: 0.2 }]).sobrante).toBe(0);
  });
});

describe('[ECA.11] R0 — los acumulados que mueve la nota (medidos en el ODS de la 00 el 2026-12-13)', () => {
  it('kdxg: el ABONO del acreedor en el mes de la fecha del DOCUMENTO, y sube c4 y c6 (no c7, la del último pago)', () => {
    const p = ok(entrada());
    // Diciembre: c34 + 12 = c46 (553 de 553 acreedor-mes casan sumando la nota en el abono por la fecha del documento).
    expect(p.acumulados.kdxg).toEqual({ columna: 'c46', fecha: '2026-12-09', fechas: ['c4', 'c6'] });
    const ene = ok(entrada({ fecha: '2026-01-15', capturado: '2026-01-20' }));
    expect(ene.acumulados.kdxg.columna).toBe('c35');
  });

  it('kdc126: cada cuenta de la póliza Y su mayor (122-002 suma también a 122); 201 y 513 no tienen mayor aparte', () => {
    const p = ok(entrada({ nota: { ...entrada().nota, total: 1260, iva: 160, ieps: 80 }, facturas: [factura({ aplicado: 1260 })] }));
    const por = Object.fromEntries(p.acumulados.cuentas.map((m) => [m.cuenta, [m.cargo, m.abono]]));
    expect(por).toEqual({ '201': [1260, 0], '122-001': [0, 160], '122-002': [0, 80], '122': [0, 240], '513': [0, 1020] });
  });

  it('negativa: sin las subcuentas no hay mayor que sumar, y lo medido ya no se avisa como «no medido»', () => {
    const p = ok(entrada({ nota: { ...entrada().nota, ieps: 0 } }));
    expect(p.acumulados.cuentas.map((m) => m.cuenta).sort()).toEqual(['201', '513']);
    expect(p.avisos.join(' ')).not.toMatch(/kdxg|kdc126|no se midió/);
  });
});

describe('[ECA.11] R0 — lo que encontró el ensayo en la copia de la 00 (2026-12-13; medido en las 385 X-D-55 desde agosto)', () => {
  it('c25 y c26 (observaciones de quien captura) van vacíos: la Suite no hereda el texto de la plantilla', () => {
    const p = ok(entrada());
    expect(p.kdm1).toMatchObject({ c25: '', c26: '' });
  });

  it('c81 y c84 van VACÍOS, no en cero: son texto y Kepler los deja en «» en 385 de 385', () => {
    const p = ok(entrada());
    expect(p.kdm1['c81']).toBe('');
    expect(p.kdm1['c84']).toBe('');
    // c82 sí es el IVA sin redondear: «0» en las 383 sin IVA.
    expect(p.kdm1['c82']).toBe(0);
  });

  it('kdxe.c9 lleva los días de crédito, igual que kdm1.c17 (385 de 385); sin días, ninguno de los dos se pisa', () => {
    const p = ok(entrada());
    expect(p.kdxe['c9']).toBe(30);
    expect(p.kdxe['c9']).toBe(p.kdm1['c17']);
    const sin = ok(entrada({ proveedor: { ...entrada().proveedor, dias: null } }));
    expect('c9' in sin.kdxe).toBe(false);
    expect('c17' in sin.kdm1).toBe(false);
  });

  it('kdxf.c3 es la MAYOR entre la fecha de la nota y la de la factura (565 de 565); kdxe.c7 sigue siendo la de la nota', () => {
    const p = ok(entrada({
      facturas: [factura({ fecha: '2026-12-10', aplicado: 700 }), factura({ folio: '0009470', fecha: '2026-11-20', aplicado: 380 })],
    }));
    expect(p.kdxf.map((f) => f['c3'])).toEqual(['2026-12-10', '2026-12-09']);
    expect(p.kdxe['c7']).toBe('2026-12-09');
    // Sin la fecha de la factura (o inválida), la de la nota.
    expect(ok(entrada({ facturas: [factura({ fecha: null })] })).kdxf[0]['c3']).toBe('2026-12-09');
    expect(ok(entrada({ facturas: [factura({ fecha: '10/12/2026' })] })).kdxf[0]['c3']).toBe('2026-12-09');
  });
});
