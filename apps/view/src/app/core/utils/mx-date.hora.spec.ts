import { describe, it, expect } from 'vitest';
import { formatDate, registerLocaleData } from '@angular/common';
import localeEsMx from '@angular/common/locales/es-MX';
import { horaMx, fechaHoraMx, diaMesHoraMx } from './mx-date';

/**
 * `[ICR.13+13.TZ]` **La hora del negocio no depende del reloj de quien mira.**
 *
 * ⛔ El defecto que estas pruebas cierran, medido el 2026-12-14: el pipe `date` de Angular
 * **ignora** un nombre de zona IANA como `America/Mexico_City` y cae a la zona del sistema. La
 * misma excepción del inventario 13+13 se leía «12:30» en una máquina de México y «18:30» en el
 * runner del CI, que corre en UTC — y un acta dice quién autorizó qué **y a qué hora**.
 *
 * ⭐ Por eso estas pruebas fijan la zona del proceso a mano, en los dos extremos: el valor tiene
 * que salir idéntico. Una prueba que sólo corriera en la zona de México no podría dar rojo nunca.
 */

/** Corre `fn` con el reloj del proceso puesto en `tz`, y lo deja como estaba. */
function conReloj<T>(tz: string, fn: () => T): T {
  const antes = process.env.TZ;
  process.env.TZ = tz;
  try {
    return fn();
  } finally {
    if (antes === undefined) delete process.env.TZ;
    else process.env.TZ = antes;
  }
}

const EN_MEXICO = 'America/Mexico_City';
const LEJOS = ['UTC', 'Asia/Tokyo', 'America/Los_Angeles'];

describe('[ICR.13+13.TZ] horaMx da la hora de México, no la del reloj de la máquina', () => {
  it('18:30 UTC son las 12:30 en México', () => {
    expect(horaMx('2026-12-08T18:30:00.000Z')).toBe('12:30');
  });

  it('⛔ da lo MISMO con el reloj en México que en UTC, Tokio o California', () => {
    const esperado = conReloj(EN_MEXICO, () => horaMx('2026-12-08T18:30:00.000Z'));
    expect(esperado).toBe('12:30');
    for (const tz of LEJOS) {
      expect(conReloj(tz, () => horaMx('2026-12-08T18:30:00.000Z'))).toBe(esperado);
    }
  });

  it('acepta un Date igual que una cadena', () => {
    expect(horaMx(new Date('2026-12-08T18:30:00.000Z'))).toBe('12:30');
  });

  it('la medianoche de México se dice 00:00, nunca 24:00', () => {
    // 06:00 UTC del 9-dic son las 00:00 del 9-dic en México (UTC-6).
    expect(horaMx('2026-12-09T06:00:00.000Z')).toBe('00:00');
  });

  it('⛔ sin fecha o con basura devuelve vacío, nunca una hora inventada', () => {
    expect(horaMx(null)).toBe('');
    expect(horaMx(undefined)).toBe('');
    expect(horaMx('')).toBe('');
    expect(horaMx('no es una fecha')).toBe('');
    expect(horaMx(new Date('x'))).toBe('');
  });
});

describe('[ICR.13+13.TZ] fechaHoraMx', () => {
  it('da dd/MM/yyyy HH:mm en hora de México', () => {
    expect(fechaHoraMx('2026-12-08T18:30:00.000Z')).toBe('08/12/2026 12:30');
  });

  it('⛔ el DÍA también es el de México: 03:00 UTC del 9 es todavía el 8 allá', () => {
    expect(fechaHoraMx('2026-12-09T03:00:00.000Z')).toBe('08/12/2026 21:00');
  });

  it('⛔ da lo MISMO con el reloj lejos, día incluido', () => {
    const esperado = conReloj(EN_MEXICO, () => fechaHoraMx('2026-12-09T03:00:00.000Z'));
    for (const tz of LEJOS) {
      expect(conReloj(tz, () => fechaHoraMx('2026-12-09T03:00:00.000Z'))).toBe(esperado);
    }
  });

  it('sin fecha devuelve vacío', () => {
    expect(fechaHoraMx(null)).toBe('');
    expect(fechaHoraMx('no es una fecha')).toBe('');
  });
});

describe('[ICR.13+13.TZ] diaMesHoraMx', () => {
  it('⭐ da el MISMO texto que pintaba Angular, arbitrado contra formatDate con DESFASE', () => {
    // El testigo no es otra implementación mía: es el propio Angular, con la única forma de zona
    // que sí respeta (`-0600`, medido). México no tiene horario de verano desde 2022, así que
    // para un instante concreto el desfase fijo y el nombre IANA coinciden.
    registerLocaleData(localeEsMx);
    const v = '2026-12-08T18:30:00.000Z';
    const testigo = formatDate(v, 'd MMM y, HH:mm', 'es-MX', '-0600').replace(/\./g, '');
    expect(diaMesHoraMx(v)).toBe(testigo);
    expect(diaMesHoraMx(v)).toBe('8 dic 2026, 12:30');
  });

  it('⛔ da lo MISMO con el reloj lejos', () => {
    const esperado = conReloj(EN_MEXICO, () => diaMesHoraMx('2026-12-09T03:00:00.000Z'));
    expect(esperado).toBe('8 dic 2026, 21:00');
    for (const tz of LEJOS) {
      expect(conReloj(tz, () => diaMesHoraMx('2026-12-09T03:00:00.000Z'))).toBe(esperado);
    }
  });

  it('sin fecha devuelve vacío', () => {
    expect(diaMesHoraMx(null)).toBe('');
    expect(diaMesHoraMx('no es una fecha')).toBe('');
  });
});
