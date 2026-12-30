import { CUENTA, EVENTOS_LIBRO } from '@megadulces/contracts';
import {
  ReglaInvalida, devolucionDeCajaDeAhorro, fondeoDeCajaDeAhorro, prestamoDeCajaDeAhorro, prestamoEnEfectivoDeCajaDeAhorro,
  type Contexto, type Propuesta,
} from './reglas';

/**
 * `[CAH.1.4e]` — **La caja de efectivo de la caja de ahorro, aparte de Caja General.**
 *
 * Decisiones de Edgar (2026-12-28): «deben ser cajas diferentes»; la guarda Tesorería con testigo de
 * Servicios al Personal; sin fondo fijo: se cobra un cheque de la cuenta de la empresa sólo por
 * préstamos autorizados y la caja cierra el día en cero. Lo que defienden estos casos:
 *  · la caja es su propia cuenta, por pieza, sin negativo, y NO es Caja General;
 *  · el signo y la conservación: el cheque sale del banco y entra a la caja; la entrega sale de la
 *    caja y deja al fondo debiendo; lo que sobra regresa al banco;
 *  · un préstamo sale UNA vez: en efectivo usa la misma llave que la transferencia;
 *  · lo contado tiene que ser exactamente el importe del préstamo.
 */

const TESORERIA: Contexto = { actor: { kind: 'persona', user_id: 'u-tesoreria' }, valueAt: '2026-12-28T12:00:00-06:00' };
const CLAVE = '3f0c2a52-8b1e-4d7a-9c55-0a1b2c3d4e5f';
// 2 × $1,000 + 3 × $500 + 4 × $100 + 2 × $50 = $4,000.00
const PIEZAS = { '1000': '2', '500': '3', '100': '4', '50': '2' };
const linea = (p: Propuesta, code: string) => p.asiento.lines.find((l) => l.account === code);
const suma = (p: Propuesta) => p.asiento.lines.reduce((a, l) => a + BigInt(l.amount_minor), 0n);
const falla = (f: () => unknown, codigo: string) => {
  try { f(); } catch (e) { expect(e).toBeInstanceOf(ReglaInvalida); expect((e as ReglaInvalida).codigo).toBe(codigo); return; }
  throw new Error(`esperaba ${codigo}`);
};
const fondeo = { clave: CLAVE, cuentaBanco: 'STDR 2169', referencia: 'CH 004512', piezas: PIEZAS, folios: ['CAH-PR-000009', 'CAH-PR-000007'] };
const entrega = { folio: 'CAH-PR-000007', empleado: '0412', centavos: '400000', piezas: PIEZAS };

describe('[CAH.1.4e] la caja de efectivo de la caja de ahorro', () => {
  it('es su propia cuenta física, por pieza, sin negativo, y no es Caja General', () => {
    const c = CUENTA.efectivoDeCajaAhorro();
    expect(c).toMatchObject({ code: 'CAJA_AHORRO_MXN', class: 'fisica', tracks_pieces: true, allows_negative: false, currency: 'MXN' });
    expect(c.code).not.toBe('CAJA_MXN');
    expect(EVENTOS_LIBRO).toEqual(expect.arrayContaining(['fondeo_caja_ahorro', 'devolucion_caja_ahorro', 'prestamo_caja_ahorro']));
  });

  it('cobrar el cheque: sale del banco de la empresa y entra a la caja, contado por pieza', () => {
    const p = fondeoDeCajaDeAhorro(fondeo, TESORERIA);
    expect(p.asiento.event_kind).toBe('fondeo_caja_ahorro');
    expect(linea(p, 'BANCO:STDR_2169')?.amount_minor).toBe('-400000');
    expect(linea(p, 'CAJA_AHORRO_MXN')).toMatchObject({ amount_minor: '400000', pieces: PIEZAS });
    expect(suma(p)).toBe(0n);
    expect(p.asiento.lines.map((l) => l.account)).not.toContain('FONDO_CAJA_AHORRO_DEBE');
    expect(p.asiento.event_ref).toBe(`cah:fondeo:${CLAVE}`);
    expect(p.asiento.meta).toMatchObject({ origen: 'fondeo', folio: 'CH 004512', prestamos: 'CAH-PR-000007,CAH-PR-000009' });
  });

  it('⛔ no se cobra un cheque sin préstamos, sin número, sin cuenta, sin piezas o con llave que no es uuid', () => {
    falla(() => fondeoDeCajaDeAhorro({ ...fondeo, folios: [] }, TESORERIA), 'cashbook_evento_invalido');
    falla(() => fondeoDeCajaDeAhorro({ ...fondeo, referencia: ' ' }, TESORERIA), 'cashbook_evento_invalido');
    falla(() => fondeoDeCajaDeAhorro({ ...fondeo, cuentaBanco: '' }, TESORERIA), 'cashbook_evento_invalido');
    falla(() => fondeoDeCajaDeAhorro({ ...fondeo, piezas: {} }, TESORERIA), 'cashbook_cuenta_exige_piezas');
    falla(() => fondeoDeCajaDeAhorro({ ...fondeo, piezas: { '500': '-2' } }, TESORERIA), 'cashbook_monto_invalido');
    falla(() => fondeoDeCajaDeAhorro({ ...fondeo, clave: 'doble-clic' }, TESORERIA), 'cashbook_evento_invalido');
  });

  it('el mismo acto repetido da la misma llave y huella; otras piezas con la misma llave son otro hecho', () => {
    const a = fondeoDeCajaDeAhorro(fondeo, TESORERIA).asiento;
    const b = fondeoDeCajaDeAhorro({ ...fondeo, piezas: { '500': '3', '1000': '2', '50': '2', '100': '4' } }, TESORERIA).asiento;
    expect([b.event_ref, b.event_hash]).toEqual([a.event_ref, a.event_hash]);
    const c = fondeoDeCajaDeAhorro({ ...fondeo, piezas: { '1000': '4' } }, TESORERIA).asiento;
    expect(c.event_ref).toBe(a.event_ref);
    expect(c.event_hash).not.toBe(a.event_hash);
  });

  it('entregar en efectivo: sale de la caja por pieza y el fondo le queda debiendo a la empresa', () => {
    const p = prestamoEnEfectivoDeCajaDeAhorro(entrega, TESORERIA);
    expect(p.asiento.event_kind).toBe('prestamo_caja_ahorro');
    expect(linea(p, 'CAJA_AHORRO_MXN')).toMatchObject({ amount_minor: '-400000', pieces: { '1000': '-2', '500': '-3', '100': '-4', '50': '-2' } });
    expect(linea(p, 'FONDO_CAJA_AHORRO_DEBE')?.amount_minor).toBe('400000');
    expect(suma(p)).toBe(0n);
    expect(p.asiento.lines.some((l) => l.account.startsWith('BANCO:') || l.account === 'CAJA_MXN')).toBe(false);
  });

  it('⛔ un préstamo sale UNA vez: en efectivo tiene la misma llave que por transferencia, y otra huella', () => {
    const efe = prestamoEnEfectivoDeCajaDeAhorro(entrega, TESORERIA).asiento;
    const trf = prestamoDeCajaDeAhorro({ folio: 'CAH-PR-000007', empleado: '0412', cuentaBanco: 'STDR 2169', centavos: '400000', referencia: 'TRF 1' }, TESORERIA).asiento;
    expect(efe.event_ref).toBe(trf.event_ref);
    expect(efe.event_hash).not.toBe(trf.event_hash);
  });

  it('⛔ lo contado tiene que ser exactamente el importe del préstamo', () => {
    falla(() => prestamoEnEfectivoDeCajaDeAhorro({ ...entrega, centavos: '400050' }, TESORERIA), 'cashbook_piezas_no_suman');
    falla(() => prestamoEnEfectivoDeCajaDeAhorro({ ...entrega, piezas: { '1000': '3' } }, TESORERIA), 'cashbook_piezas_no_suman');
    falla(() => prestamoEnEfectivoDeCajaDeAhorro({ ...entrega, piezas: {} }, TESORERIA), 'cashbook_cuenta_exige_piezas');
    falla(() => prestamoEnEfectivoDeCajaDeAhorro({ ...entrega, piezas: { '1000': '5', '500': '-2' } }, TESORERIA), 'cashbook_monto_invalido');
  });

  it('lo que no se entregó regresa al banco: sale de la caja por pieza y entra a la cuenta de la empresa', () => {
    const p = devolucionDeCajaDeAhorro({ clave: CLAVE, cuentaBanco: 'STDR 2169', referencia: 'FICHA 77', piezas: { '500': '2' }, folios: ['CAH-PR-000009'] }, TESORERIA);
    expect(p.asiento.event_kind).toBe('devolucion_caja_ahorro');
    expect(linea(p, 'CAJA_AHORRO_MXN')).toMatchObject({ amount_minor: '-100000', pieces: { '500': '-2' } });
    expect(linea(p, 'BANCO:STDR_2169')?.amount_minor).toBe('100000');
    expect(suma(p)).toBe(0n);
    expect(p.asiento.event_ref).toBe(`cah:devolucion:${CLAVE}`);
    expect(p.asiento.meta).toMatchObject({ origen: 'devolucion', folio: 'FICHA 77', prestamos: 'CAH-PR-000009' });
    falla(() => devolucionDeCajaDeAhorro({ clave: CLAVE, cuentaBanco: 'STDR 2169', referencia: '', piezas: { '500': '2' }, folios: ['CAH-PR-000009'] }, TESORERIA), 'cashbook_evento_invalido');
    falla(() => devolucionDeCajaDeAhorro({ clave: CLAVE, cuentaBanco: 'STDR 2169', referencia: 'FICHA 77', piezas: { '500': '2' }, folios: [] }, TESORERIA), 'cashbook_evento_invalido');
  });

  it('cobrar y entregar todo deja la caja en cero y al fondo debiendo lo entregado', () => {
    const asientos = [fondeoDeCajaDeAhorro(fondeo, TESORERIA), prestamoEnEfectivoDeCajaDeAhorro(entrega, TESORERIA)];
    const saldo = (code: string) => asientos.flatMap((p) => p.asiento.lines).filter((l) => l.account === code)
      .reduce((a, l) => a + BigInt(l.amount_minor), 0n);
    expect(saldo('CAJA_AHORRO_MXN')).toBe(0n);
    expect(saldo('FONDO_CAJA_AHORRO_DEBE')).toBe(400000n);
    expect(saldo('BANCO:STDR_2169')).toBe(-400000n);
  });
});
