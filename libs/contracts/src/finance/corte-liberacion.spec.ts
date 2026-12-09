/**
 * `[PGP.257]` La regla para liberar a mano una factura «por confirmar» sin que la misma deuda se pague dos veces.
 *
 * Vectores SINTÉTICOS (el repo es público): la FORMA del caso medido en prod —una factura de sucursal cuya copia en
 * Oficinas, con la serie y el folio de la sucursal, sigue sin pagar— y sus variantes, sin nombres ni montos reales.
 */
import {
  copiasABloquear, diaYMes, leerLlaveDeObligacion, liberacionQueLaBloquea, limpiarMotivo, motivoNoLiberable, motivoValido,
  pideConfirmarOtraFactura, textoConfirmacion, type CopiaEnOficinas, type CorteLiberacionRow,
} from './corte-liberacion.contract';

const copia = (x: Partial<CopiaEnOficinas> = {}): CopiaEnOficinas => ({
  entity_ref: 'oblig:00|20|1|0009999', folio: '0009999', referencia: '10-123', importe: 1000, saldo: 1000,
  de_otra_factura: false, en_calendario: null, ...x,
});
const base = { pendiente: 1000, copias: [] as CopiaEnOficinas[], pagos_en_oficinas: [], notas: [], liberada: null };

describe('[PGP.257] leerLlaveDeObligacion', () => {
  it('lee la llave de la lista por partes', () => {
    expect(leerLlaveDeObligacion('oblig:01|20|1|0000123')).toEqual({ sucursal: '01', tipo: '20', subtipo: '1', folio: '0000123' });
    expect(leerLlaveDeObligacion('  oblig:06|20|1|0000057 ')?.folio).toBe('0000057');
  });
  it('⛔ cualquier otra forma no se lee', () => {
    for (const x of ['', null, undefined, 'oblig:1|20|1|9', 'oblig:01|20|1|', 'oblig:01|20|1|a b', 'x:01|20|1|9', 'oblig:01|20|1|9|extra']) {
      expect(leerLlaveDeObligacion(x as string)).toBeNull();
    }
  });
});

describe('[PGP.257] copiasABloquear', () => {
  it('bloquea la copia de verdad que sigue con saldo', () => {
    expect(copiasABloquear({ copias: [copia()] }).map((c) => c.folio)).toEqual(['0009999']);
  });
  it('⛔ no bloquea la factura de OTRA sucursal ni una copia ya pagada', () => {
    const r = copiasABloquear({ copias: [copia({ de_otra_factura: true }), copia({ folio: 'P', saldo: 0 }), copia({ folio: 'C', saldo: 0.004 })] });
    expect(r).toEqual([]);
  });
});

describe('[PGP.257] pideConfirmarOtraFactura', () => {
  it('sin señal de pago en Oficinas, no pide confirmar (la copia sin pagar se bloquea, no se confirma)', () => {
    expect(pideConfirmarOtraFactura({ ...base, copias: [copia()] })).toBe(false);
    expect(pideConfirmarOtraFactura({ ...base, notas: [{ tipo: 55, folio: '1', aplicado: 1000, cancelada: true }] })).toBe(false);
  });
  it('pide confirmar con un pago de Oficinas, una copia ya saldada o una nota viva', () => {
    expect(pideConfirmarOtraFactura({ ...base, pagos_en_oficinas: [{ folio: '1', tipo: 26, importe: 1000, fecha: null }] })).toBe(true);
    expect(pideConfirmarOtraFactura({ ...base, copias: [copia({ saldo: 0 })] })).toBe(true);
    expect(pideConfirmarOtraFactura({ ...base, notas: [{ tipo: 55, folio: '1', aplicado: 1000, cancelada: false }] })).toBe(true);
  });
  it('una copia saldada de OTRA factura no cuenta', () => {
    expect(pideConfirmarOtraFactura({ ...base, copias: [copia({ saldo: 0, de_otra_factura: true })] })).toBe(false);
  });
});

describe('[PGP.257] motivoNoLiberable', () => {
  it('la factura con su copia sin pagar se puede liberar', () => {
    expect(motivoNoLiberable({ ...base, copias: [copia()] })).toBeNull();
  });
  it('⛔ ya liberada, sin deuda, o con su copia ya en un pago del Calendario', () => {
    const lib: CorteLiberacionRow = { entity_ref: 'oblig:01|20|1|1', bloquea: [], motivo: 'm'.repeat(10), por: 'ana', cuando: '2099-01-02T10:00:00.000Z' };
    expect(motivoNoLiberable({ ...base, liberada: lib })).toBe('Ya la desbloqueó ana el 2 ene.');
    expect(motivoNoLiberable({ ...base, pendiente: 0 })).toMatch(/ya no la debe/);
    expect(motivoNoLiberable({ ...base, copias: [copia({ en_calendario: '2099-01-05' })] })).toMatch(/0009999 ya está en el pago del 5 ene: se está pagando por ahí. Quítala de ese pago antes de desbloquear ésta./);
  });
  it('una copia ya pagada que está en el Calendario no estorba (no se bloquea: se confirma)', () => {
    expect(motivoNoLiberable({ ...base, copias: [copia({ saldo: 0, en_calendario: '2099-01-05' })] })).toBeNull();
  });
});

describe('[PGP.257] el motivo', () => {
  it('se limpia y mide de 10 a 500 letras', () => {
    expect(limpiarMotivo('  revisé   con\nContabilidad ')).toBe('revisé con Contabilidad');
    expect(motivoValido('corta')).toBe(false);
    expect(motivoValido('   ' + 'x'.repeat(9) + '   ')).toBe(false);
    expect(motivoValido('x'.repeat(10))).toBe(true);
    expect(motivoValido('x'.repeat(500))).toBe(true);
    expect(motivoValido('x'.repeat(501))).toBe(false);
    expect(motivoValido(null)).toBe(false);
  });
});

describe('[PGP.257] liberacionQueLaBloquea', () => {
  const lib: CorteLiberacionRow = { entity_ref: 'oblig:01|20|1|1', bloquea: ['oblig:00|20|1|9'], motivo: 'x'.repeat(10), por: 'ana', cuando: '2099-01-02T10:00:00.000Z' };
  it('encuentra la liberación que bloquea una copia', () => {
    expect(liberacionQueLaBloquea('oblig:00|20|1|9', [lib])?.entity_ref).toBe('oblig:01|20|1|1');
  });
  it('⛔ nada para otra obligación, sin lista o sin llave', () => {
    expect(liberacionQueLaBloquea('oblig:00|20|1|8', [lib])).toBeNull();
    expect(liberacionQueLaBloquea('oblig:00|20|1|9', null)).toBeNull();
    expect(liberacionQueLaBloquea('', [lib])).toBeNull();
  });
});

describe('[PGP.257] diaYMes', () => {
  it('dice el día como la pantalla («8 dic»), con la fecha de México para un ISO completo', () => {
    expect(diaYMes('2026-12-08')).toBe('8 dic');
    expect(diaYMes('2026-01-15')).toBe('15 ene');
    expect(diaYMes('2026-12-09T03:00:00.000Z')).toBe('8 dic');   // 21:00 del 8 en México
    expect(diaYMes('no es fecha')).toBe('no es fecha');
  });
});

describe('[PGP.257] textoConfirmacion', () => {
  it('nombra lo que de verdad hay', () => {
    const pago = { folio: '0000900', tipo: 26, importe: 1000, fecha: null };
    expect(textoConfirmacion({ copias: [], pagos_en_oficinas: [pago], notas: [] }))
      .toBe('Revisé lo de arriba: esta factura sigue sin pagarse (el pago de Oficinas 0000900 es de otra).');
    expect(textoConfirmacion({ copias: [copia({ saldo: 0 })], pagos_en_oficinas: [pago], notas: [{ tipo: 55, folio: 'N1', aplicado: 1, cancelada: false }] }))
      .toBe('Revisé lo de arriba: esta factura sigue sin pagarse (el pago de Oficinas 0000900, la copia pagada 0009999 y la nota N1 son de otra).');
  });
  it('no nombra la nota cancelada ni la copia de otra factura', () => {
    expect(textoConfirmacion({ copias: [copia({ saldo: 0, de_otra_factura: true })], pagos_en_oficinas: [{ folio: 'P', tipo: 26, importe: 1, fecha: null }], notas: [{ tipo: 55, folio: 'N', aplicado: 1, cancelada: true }] }))
      .toBe('Revisé lo de arriba: esta factura sigue sin pagarse (el pago de Oficinas P es de otra).');
  });
});
