import {
  ReglaInvalida, devolucionDeCajaDeAhorro, entregaDelCierreDeCajaDeAhorro, fondeoDeCajaDeAhorro, retiroDeCajaDeAhorro,
  type Contexto, type Propuesta,
} from './reglas';

/**
 * `[CAH.1.7]` — **La baja y el cierre también se entregan en efectivo** (Edgar, 2026-12-29: a quien no
 * cobra por banco, desde la caja de la caja de ahorro, que no es Caja General).
 *
 * Lo que defienden estos casos:
 *  · el cheque y el depósito dicen también de qué bajas y cierres es el efectivo, con su importe;
 *  · la baja en efectivo sale de la caja, por pieza, y el fondo le queda debiendo a la empresa igual
 *    que por transferencia; el cierre en efectivo gasta lo que el fondo regresó;
 *  · las piezas suman exactamente lo entregado, y no se entrega por los dos medios a la vez;
 *  · la llave es la misma que por transferencia: una baja, o lo de un socio en un cierre, sale una vez.
 */
const TESORERIA: Contexto = { actor: { kind: 'persona', user_id: 'u-tesoreria' }, valueAt: '2027-03-10T12:00:00-06:00' };
const CLAVE = '3f0c2a52-8b1e-4d7a-9c55-0a1b2c3d4e5f';
// 3 × $100 + 1 × $50 = $350.00
const PIEZAS = { '100': '3', '50': '1' };
const linea = (p: Propuesta, code: string) => p.asiento.lines.find((l) => l.account === code);
const suma = (p: Propuesta) => p.asiento.lines.reduce((a, l) => a + BigInt(l.amount_minor), 0n);
const falla = (f: () => unknown, codigo: string) => {
  try { f(); } catch (e) { expect(e).toBeInstanceOf(ReglaInvalida); expect((e as ReglaInvalida).codigo).toBe(codigo); return; }
  throw new Error(`esperaba ${codigo}`);
};
const baja = { folio: 'BCA-2027-0001', empleado: '1234', nombre: 'Persona de prueba' };
const cierre = { folio: 'CCA-2027-0001', empleado: '1234', nombre: 'Persona de prueba' };
const cheque = { clave: CLAVE, cuentaBanco: 'STDR 2169', referencia: 'CH 1', piezas: PIEZAS, folios: [] as string[] };

describe('[CAH.1.7] el cheque y el depósito por bajas y cierres', () => {
  it('el cheque dice de qué bajas y cierres es, con su importe, ordenado', () => {
    const p = fondeoDeCajaDeAhorro({
      ...cheque, liquidaciones: [{ clave: 'cierre:CCA-2027-0001|1234', centavos: '20000' }, { clave: 'baja:BCA-2027-0001', centavos: 15000n }],
    }, TESORERIA);
    expect(p.asiento.meta).toMatchObject({ liquidaciones: 'baja:BCA-2027-0001=15000,cierre:CCA-2027-0001|1234=20000' });
    expect(p.asiento.meta).not.toHaveProperty('prestamos');
    expect(linea(p, 'CAJA_AHORRO_MXN')).toMatchObject({ amount_minor: '35000', pieces: PIEZAS });
    expect(suma(p)).toBe(0n);
  });

  it('mezcla préstamos y bajas en el mismo cheque', () => {
    const p = fondeoDeCajaDeAhorro({ ...cheque, folios: ['CAH-PR-000007'], liquidaciones: [{ clave: 'baja:BCA-2027-0001', centavos: '15000' }] }, TESORERIA);
    expect(p.asiento.meta).toMatchObject({ prestamos: 'CAH-PR-000007', liquidaciones: 'baja:BCA-2027-0001=15000' });
  });

  it('el depósito dice de cuáles regresa', () => {
    const p = devolucionDeCajaDeAhorro({ ...cheque, referencia: 'FICHA 9', liquidaciones: [{ clave: 'baja:BCA-2027-0001', centavos: '35000' }] }, TESORERIA);
    expect(p.asiento.meta).toMatchObject({ origen: 'devolucion', liquidaciones: 'baja:BCA-2027-0001=35000' });
    expect(linea(p, 'CAJA_AHORRO_MXN')?.amount_minor).toBe('-35000');
  });

  it('⛔ sin nada que cubrir, con una clave que no es baja ni cierre, repetida o sin importe, no hay cheque', () => {
    falla(() => fondeoDeCajaDeAhorro({ ...cheque, liquidaciones: [] }, TESORERIA), 'cashbook_evento_invalido');
    falla(() => devolucionDeCajaDeAhorro({ ...cheque, liquidaciones: [] }, TESORERIA), 'cashbook_evento_invalido');
    falla(() => fondeoDeCajaDeAhorro({ ...cheque, liquidaciones: [{ clave: 'BCA-2027-0001', centavos: '1' }] }, TESORERIA), 'cashbook_evento_invalido');
    falla(() => fondeoDeCajaDeAhorro({ ...cheque, liquidaciones: [{ clave: 'baja:A=1', centavos: '1' }] }, TESORERIA), 'cashbook_evento_invalido');
    falla(() => fondeoDeCajaDeAhorro({ ...cheque, liquidaciones: [{ clave: 'cierre:CCA-1', centavos: '1' }] }, TESORERIA), 'cashbook_evento_invalido');
    falla(() => fondeoDeCajaDeAhorro({
      ...cheque, liquidaciones: [{ clave: 'baja:BCA-1', centavos: '1' }, { clave: 'baja:BCA-1', centavos: '2' }],
    }, TESORERIA), 'cashbook_evento_invalido');
    falla(() => fondeoDeCajaDeAhorro({ ...cheque, liquidaciones: [{ clave: 'baja:BCA-1', centavos: '0' }] }, TESORERIA), 'cashbook_monto_invalido');
  });
});

describe('[CAH.1.7] la baja en efectivo', () => {
  it('sale de la caja por pieza y el fondo le queda debiendo a la empresa, sin tocar el banco', () => {
    const p = retiroDeCajaDeAhorro({ ...baja, compensado: '5000', entregado: '35000', efectivo: PIEZAS }, TESORERIA);
    expect(linea(p, 'AHORRO:1234')?.amount_minor).toBe('-40000');
    expect(linea(p, 'PRESTAMO_AHORRO:1234')?.amount_minor).toBe('5000');
    expect(linea(p, 'FONDO_CAJA_AHORRO')?.amount_minor).toBe('35000');
    expect(linea(p, 'CAJA_AHORRO_MXN')).toMatchObject({ amount_minor: '-35000', pieces: { '100': '-3', '50': '-1' } });
    expect(linea(p, 'FONDO_CAJA_AHORRO_DEBE')?.amount_minor).toBe('35000');
    expect(p.asiento.lines.some((l) => l.account.startsWith('BANCO:'))).toBe(false);
    expect(suma(p)).toBe(0n);
    // La misma llave que por transferencia: la baja sale una vez, por cualquier medio.
    expect(p.asiento.event_ref).toBe('cah:retiro:BCA-2027-0001');
    expect(p.asiento.meta).toMatchObject({ folio: 'efectivo', entregado: '35000' });
  });

  it('⛔ las piezas suman lo entregado; no por los dos medios; sin dinero, sin piezas', () => {
    falla(() => retiroDeCajaDeAhorro({ ...baja, compensado: '0', entregado: '30000', efectivo: PIEZAS }, TESORERIA), 'cashbook_piezas_no_suman');
    falla(() => retiroDeCajaDeAhorro({
      ...baja, compensado: '0', entregado: '35000', efectivo: PIEZAS, cuentaBanco: 'STDR 2169', referencia: 'R1',
    }, TESORERIA), 'cashbook_evento_invalido');
    falla(() => retiroDeCajaDeAhorro({ ...baja, compensado: '0', entregado: '35000', efectivo: { '100': '-3' } }, TESORERIA), 'cashbook_monto_invalido');
    falla(() => retiroDeCajaDeAhorro({ ...baja, compensado: '0', entregado: '35000', efectivo: {} }, TESORERIA), 'cashbook_cuenta_exige_piezas');
    falla(() => retiroDeCajaDeAhorro({ ...baja, compensado: '5000', entregado: '0', efectivo: PIEZAS }, TESORERIA), 'cashbook_evento_invalido');
    // Y sin efectivo sigue pidiendo la cuenta y la referencia de la transferencia.
    falla(() => retiroDeCajaDeAhorro({ ...baja, compensado: '0', entregado: '35000' }, TESORERIA), 'cashbook_evento_invalido');
  });
});

describe('[CAH.1.7] el cierre en efectivo', () => {
  it('sale de la caja por pieza y gasta lo que el fondo regresó', () => {
    const p = entregaDelCierreDeCajaDeAhorro({ ...cierre, compensado: '0', entregado: '35000', efectivo: PIEZAS }, TESORERIA);
    expect(linea(p, 'AHORRO:1234')?.amount_minor).toBe('-35000');
    expect(linea(p, 'FONDO_CAJA_AHORRO')?.amount_minor).toBe('35000');
    expect(linea(p, 'CAJA_AHORRO_MXN')?.amount_minor).toBe('-35000');
    expect(linea(p, 'FONDO_CAJA_AHORRO_REGRESO')?.amount_minor).toBe('35000');
    expect(linea(p, 'FONDO_CAJA_AHORRO_DEBE')).toBeUndefined();
    expect(suma(p)).toBe(0n);
    expect(p.asiento.event_ref).toBe('cah:cierre:CCA-2027-0001:1234');
  });

  it('⛔ las piezas suman lo entregado', () => {
    falla(() => entregaDelCierreDeCajaDeAhorro({ ...cierre, compensado: '0', entregado: '35100', efectivo: PIEZAS }, TESORERIA), 'cashbook_piezas_no_suman');
  });
});
