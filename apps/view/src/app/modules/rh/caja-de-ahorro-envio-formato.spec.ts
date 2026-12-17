import type { BandejaDeEnviosHttp, EnvioDeLaSemanaHttp } from '@megadulces/contracts';
import {
  envioDeLaFila, envioEnUnaFrase, esperaSuEnvio, faltaElEstadoDeCuenta, porQueNoFirmoElEnvio, prestamoDeLaSemana,
  puedeFirmarDeshacerEnvio, puedePedirDeshacerEnvio, salidaEnPalabras, salidaPropuesta,
} from './caja-de-ahorro-envio-formato';

/**
 * `[CAH.1.1b]` R2 — Lo que la pantalla dice del envío al fondo. Lo que puede estar mal sin que se
 * vea: un «sin envío» que es un estado de cuenta que no llegó, un préstamo dicho como faltante y un
 * botón de firmar para quien pidió.
 */
const cand = (id: string, fecha = '2026-12-16') =>
  ({ movimientoId: id, fecha, concepto: 'PAGO CHEQUE EFECTIVO', cuentaBanco: 'STDR 2169', centavos: '35000' });
const envio = (x: Partial<EnvioDeLaSemanaHttp> = {}): EnvioDeLaSemanaHttp => ({
  semana: '2026-12-05', pagadoEl: '2026-12-11', ahorroMinor: '35000', prestamoMinor: '0',
  estado: 'sin_envio', candidatos: [], envio: null, ...x,
});
const bandeja = (hasta: string | null = '2026-12-31'): BandejaDeEnviosHttp => ({ semanas: [], estadoDeCuentaHasta: hasta, diasDeVentana: 10 });
const registrado = (x: Partial<NonNullable<EnvioDeLaSemanaHttp['envio']>> = {}) => envio({
  estado: 'registrado',
  envio: { entryId: 'e1', movimientoId: 'm1', centavos: '35000', fecha: '2026-12-14', concepto: 'PAGO CHEQUE EFECTIVO',
    cuentaBanco: 'STDR 2169', reversaPedida: false, motivo: null, pedidaPor: null, ...x },
});

describe('[CAH.1.1b] cómo se dice el envío al fondo', () => {
  it('⛔ «sin envío» sólo cuando el estado de cuenta cubre los días en que pudo salir', () => {
    expect(faltaElEstadoDeCuenta(envio(), bandeja('2026-12-21'))).toBe(false);   // pago + 10 = 21
    expect(faltaElEstadoDeCuenta(envio(), bandeja('2026-12-20'))).toBe(true);
    expect(faltaElEstadoDeCuenta(envio(), bandeja(null))).toBe(true);
    expect(envioDeLaFila(envio(), bandeja('2026-12-21'))).toBe('Sin envío');
    expect(envioDeLaFila(envio(), bandeja('2026-12-15'))).toBe('Falta estado de cuenta');
    expect(envioEnUnaFrase(envio(), bandeja('2026-12-15'))).toBe('El estado de cuenta llega hasta el 15 de diciembre: falta el que cubre el envío de esta semana.');
    expect(envioEnUnaFrase(envio(), bandeja())).toBe('No hay en el banco una salida de $350.00 entre el 11 de diciembre y el 21 de diciembre.');
  });

  it('la columna de la fila, por estado; sin semana registrada, «—»', () => {
    expect(envioDeLaFila(undefined, bandeja())).toBe('—');
    expect(envioDeLaFila(envio({ estado: 'propuesto', candidatos: [cand('a')] }), bandeja())).toBe('Por confirmar');
    expect(envioDeLaFila(envio({ estado: 'varios_candidatos', candidatos: [cand('a'), cand('b')] }), bandeja())).toBe('Elegir salida');
    expect(envioDeLaFila(envio({ estado: 'nada_que_enviar', ahorroMinor: '0' }), bandeja())).toBe('Nada que enviar');
    expect(envioDeLaFila(registrado(), bandeja())).toBe('Enviado');
    expect(envioDeLaFila(registrado({ reversaPedida: true }), bandeja())).toBe('Enviado · deshacer pedido');
  });

  it('⛔ espera su envío lo que alguien puede resolver: no lo registrado, ni lo que espera el estado de cuenta', () => {
    const b = bandeja('2026-12-31');
    expect(esperaSuEnvio(envio({ estado: 'propuesto' }), b)).toBe(true);
    expect(esperaSuEnvio(envio({ estado: 'varios_candidatos' }), b)).toBe(true);
    expect(esperaSuEnvio(envio(), b)).toBe(true);
    expect(esperaSuEnvio(envio(), bandeja('2026-12-12'))).toBe(false);
    expect(esperaSuEnvio(registrado(), b)).toBe(false);
    expect(esperaSuEnvio(envio({ estado: 'nada_que_enviar' }), b)).toBe(false);
  });

  it('⭐ se propone hecha sólo la salida única; con varias, elige la persona', () => {
    expect(salidaPropuesta(envio({ estado: 'propuesto', candidatos: [cand('a')] }))).toBe('a');
    expect(salidaPropuesta(envio({ estado: 'varios_candidatos', candidatos: [cand('a'), cand('b')] }))).toBeNull();
    expect(salidaPropuesta(envio({ estado: 'varios_candidatos', candidatos: [cand('a')] }))).toBeNull();
    expect(salidaPropuesta(null)).toBeNull();
  });

  it('⛔ el préstamo se dice «sin envío conocido», nunca como faltante; sin préstamo, nada', () => {
    expect(prestamoDeLaSemana(envio({ prestamoMinor: '5050' }))).toBe('Abonos al préstamo: $50.50, sin envío conocido.');
    expect(prestamoDeLaSemana(envio())).toBeNull();
    expect(prestamoDeLaSemana(envio({ prestamoMinor: 'x' }))).toBeNull();
  });

  it('las frases de lo registrado y de lo propuesto, con la salida completa', () => {
    expect(envioEnUnaFrase(registrado(), bandeja())).toBe('Salió el 14 de diciembre de STDR 2169: $350.00.');
    expect(envioEnUnaFrase(envio({ estado: 'varios_candidatos', candidatos: [cand('a'), cand('b')] }), bandeja()))
      .toBe('En el banco hay 2 salidas de $350.00. Elige cuál fue el envío de esta semana.');
    expect(salidaEnPalabras(cand('a'))).toBe('16 de diciembre · STDR 2169 · PAGO CHEQUE EFECTIVO · $350.00');
  });

  it('⛔ quien pidió deshacer el envío no ve «Firmar», y se le dice por qué', () => {
    const pedido = registrado({ reversaPedida: true, pedidaPor: 'Ana' });
    expect(puedePedirDeshacerEnvio(registrado(), true)).toBe(true);
    expect(puedePedirDeshacerEnvio(pedido, true)).toBe(false);
    expect(puedePedirDeshacerEnvio(registrado(), false)).toBe(false);
    expect(puedeFirmarDeshacerEnvio(pedido, true, 'ana')).toBe(false);
    expect(porQueNoFirmoElEnvio(pedido, true, 'ana')).toBe('Tú lo pediste: lo tiene que firmar otra persona.');
    expect(puedeFirmarDeshacerEnvio(pedido, true, 'luis')).toBe(true);
    expect(porQueNoFirmoElEnvio(pedido, true, 'luis')).toBeNull();
    expect(puedeFirmarDeshacerEnvio(pedido, false, 'luis')).toBe(false);
    expect(puedeFirmarDeshacerEnvio(registrado({ reversaPedida: true, pedidaPor: null }), true, 'luis')).toBe(true);
  });
});
