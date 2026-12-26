import { cuerpoCaptura, formNuevo } from './incidencia-captura';

/**
 * `[RH.33.2]` «Uso de horas extras» acepta las horas como las escribe RH: «1:30» o «1.5», igual que «Pago de horas
 * extras». Antes sólo «h:mm»: «2» o «1.5» viajaban vacíos y el servidor rechazaba la captura.
 */
const uso = (horas: string) => cuerpoCaptura({ ...formNuevo('118', '2026-12-18', 'horas_extra'), horas, reason: 'tomó la tarde', authorized_by_name: 'Jefe Prueba' }, 'cedis').minutes;

describe('[RH.33.2] Uso de horas extras: el formato de las horas', () => {
  it('«h:mm» sigue igual', () => {
    expect([uso('1:30'), uso('02:00'), uso('0:45')]).toEqual([90, 120, 45]);
  });

  it('⭐ horas en número, con punto o con coma, también', () => {
    expect([uso('2'), uso('1.5'), uso('1,5'), uso('0.25')]).toEqual([120, 90, 90, 15]);
  });

  it('⛔ lo que no es una duración no viaja (el servidor lo pide en palabras de RH)', () => {
    expect([uso(''), uso('2:75'), uso('dos'), uso('0'), uso('1.5.2')]).toEqual([undefined, undefined, undefined, undefined, undefined]);
  });
});
