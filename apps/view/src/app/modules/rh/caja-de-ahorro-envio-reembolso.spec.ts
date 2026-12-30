import type { BandejaDeEnviosHttp, EnvioDeLaSemanaHttp, SalidaCandidataHttp } from '@megadulces/contracts';
import {
  descuentoDeLaSemana, envioDeLaFila, envioEnUnaFrase, esperaSuEnvio, salidaEnPalabras,
} from './caja-de-ahorro-envio-formato';

/**
 * `[CAH.1.4f]` — **Cómo se dice el envío cuando descuenta la deuda del fondo** (Edgar, 2026-12-29).
 *
 * Lo que puede estar mal sin que se vea: que Tesorería transfiera el ahorro entero porque la pantalla
 * no le dijo cuánto descontar; que «salió $500» cuando del banco salieron $300; y que una semana sin
 * transferencia se lea como un envío que falta.
 */
const cand = (x: Partial<SalidaCandidataHttp> = {}): SalidaCandidataHttp =>
  ({ movimientoId: 'm1', fecha: '2027-01-11', concepto: 'PAGO CHEQUE EFECTIVO', cuentaBanco: 'STDR 2169', centavos: '30000', reembolsoMinor: '20000', ...x });
const envio = (x: Partial<EnvioDeLaSemanaHttp> = {}): EnvioDeLaSemanaHttp => ({
  semana: '2027-01-02', pagadoEl: '2027-01-08', ahorroMinor: '50000', prestamoMinor: '0',
  estado: 'sin_envio', candidatos: [], reembolsoSugeridoMinor: '20000', envio: null, ...x,
});
const bandeja: BandejaDeEnviosHttp = { semanas: [], estadoDeCuentaHasta: '2027-01-31', diasDeVentana: 10, deudaDelFondoMinor: '20000' };
const registrado = (x: Partial<NonNullable<EnvioDeLaSemanaHttp['envio']>> = {}) => envio({
  estado: 'registrado', reembolsoSugeridoMinor: '0',
  envio: { entryId: 'e1', movimientoId: 'm1', centavos: '50000', salidaMinor: '30000', reembolsoMinor: '20000', fecha: '2027-01-11',
    concepto: 'PAGO CHEQUE EFECTIVO', cuentaBanco: 'STDR 2169', reversaPedida: false, motivo: null, pedidaPor: null, ...x },
});

describe('[CAH.1.4f] el envío que descuenta la deuda del fondo, en palabras', () => {
  it('⭐ antes de transferir, dice cuánto mandar y por qué', () => {
    expect(descuentoDeLaSemana(envio())).toBe('Se manda $300.00: el ahorro de $500.00 menos $200.00 que el fondo le debe a la empresa por préstamos.');
  });

  it('sin deuda, ya enviada o si no sale nada, no hay línea de descuento', () => {
    expect(descuentoDeLaSemana(envio({ reembolsoSugeridoMinor: '0' }))).toBeNull();
    expect(descuentoDeLaSemana(registrado())).toBeNull();
    expect(descuentoDeLaSemana(envio({ reembolsoSugeridoMinor: '50000', estado: 'se_descuenta_todo' }))).toBeNull();
  });

  it('⛔ registrado con descuento: dice lo que SALIÓ del banco, no lo que recibió el fondo', () => {
    expect(envioEnUnaFrase(registrado(), bandeja))
      .toBe('Salió el 11 de enero de STDR 2169: $300.00. Los otros $200.00 se descontaron de lo que el fondo le debía a la empresa.');
  });

  it('⛔ registrado sin transferencia: no dice que salió algo del banco', () => {
    const e = registrado({ movimientoId: '', salidaMinor: '0', reembolsoMinor: '50000', fecha: null, cuentaBanco: null });
    expect(envioEnUnaFrase(e, bandeja)).toBe('No salió nada del banco: los $500.00 se descontaron de lo que el fondo le debía a la empresa.');
  });

  it('la salida propuesta con descuento dice cuánto descuenta', () => {
    const e = envio({ estado: 'propuesto', candidatos: [cand()] });
    expect(envioEnUnaFrase(e, bandeja))
      .toBe('En el banco hay una salida de $300.00: el ahorro de $500.00 menos $200.00 que el fondo le debe a la empresa. Confírmala si fue el envío de esta semana.');
    expect(salidaEnPalabras(cand())).toBe('11 de enero · STDR 2169 · PAGO CHEQUE EFECTIVO · $300.00 · descuenta $200.00 de la deuda del fondo');
    expect(salidaEnPalabras(cand({ centavos: '50000', reembolsoMinor: '0' }))).toBe('11 de enero · STDR 2169 · PAGO CHEQUE EFECTIVO · $500.00');
  });

  it('⛔ «sin envío» con deuda nombra los DOS importes que se buscaron', () => {
    expect(envioEnUnaFrase(envio(), bandeja)).toBe('No hay en el banco una salida de $300.00 ni de $500.00 entre el 8 de enero y el 18 de enero.');
  });

  it('la semana que se descuenta entera espera su registro, y la fila lo dice', () => {
    const e = envio({ estado: 'se_descuenta_todo', reembolsoSugeridoMinor: '50000' });
    expect(envioDeLaFila(e, bandeja)).toBe('Sin transferencia');
    expect(esperaSuEnvio(e, bandeja)).toBe(true);
    expect(envioEnUnaFrase(e, bandeja)).toContain('no se manda nada y todo se descuenta de esa deuda');
  });
});
