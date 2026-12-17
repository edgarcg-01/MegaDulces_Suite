/**
 * `[RH.1.2]` Reglas de los relojes: el nombre que acepta el equipo, el semáforo, los intentos de
 * una orden, y la llave que acepta tanto el encabezado de la Suite como el del agente de MT.
 */
import {
  esRelojDesconocido, estadoTrasIntento, nombreParaReloj, semaforoReloj, tipoParaAgente, MUDO_SEG, OK_SEG, CAIDO_SEG,
  diasCorridos, periodosFechaCorrida, type AtrasoDeLlegada,
} from './relojes';
import { llaveDelLector } from '../hr-ingest.guard';

describe('nombre para el reloj (24 bytes ASCII)', () => {
  it('quita acentos y «ñ», símbolos y espacios de más', () => {
    expect(nombreParaReloj('  Prueba   Ñandú, Ángel!! ')).toBe('Prueba Nandu Angel');
  });
  it('se corta a 23 caracteres (queda el cero final)', () => {
    expect(nombreParaReloj('A'.repeat(40))).toHaveLength(23);
  });
  it('vacío si no queda nada utilizable', () => {
    expect(nombreParaReloj('¡¿?!')).toBe('');
    expect(nombreParaReloj(null)).toBe('');
  });
});

describe('semáforo del reloj', () => {
  it('pausado gana a todo; sin señal nunca es mudo', () => {
    expect(semaforoReloj({ pendiente: true, segundosSinSenal: 5 })).toBe('pendiente');
    expect(semaforoReloj({ pendiente: false, segundosSinSenal: null })).toBe('mudo');
  });
  it('verde bajo 10 min, amarillo hasta 2 h, rojo desde 2 h', () => {
    expect(semaforoReloj({ pendiente: false, segundosSinSenal: OK_SEG - 1 })).toBe('ok');
    expect(semaforoReloj({ pendiente: false, segundosSinSenal: OK_SEG })).toBe('atrasado');
    expect(semaforoReloj({ pendiente: false, segundosSinSenal: MUDO_SEG })).toBe('mudo');
  });

  // `[RH.13.1]` El caso de PH (11-nov): el lector manda latidos con error cada pocos minutos.
  const PH = { pendiente: false, segundosSinSenal: 120, error: 'no responde en 192.0.2.10:4370' };
  it('lector vivo pero reloj caído hace 4 h 30 m: rojo, no verde', () => {
    expect(semaforoReloj({ ...PH, segundosSinLectura: 4.5 * 3600 })).toBe('mudo');
  });
  it('con error nunca es verde, aunque la última lectura buena sea reciente', () => {
    expect(semaforoReloj({ ...PH, segundosSinLectura: 30 })).toBe('atrasado');
    // [RH.31.2] Cambio pedido por David y en la ficha aprobada por Edgar (2026-12-17): con error, rojo desde 30 min, no 2 h.
    expect(semaforoReloj({ ...PH, segundosSinLectura: CAIDO_SEG - 1 })).toBe('atrasado');
    expect(semaforoReloj({ ...PH, segundosSinLectura: CAIDO_SEG })).toBe('mudo');
  });
  it('con error y sin ninguna lectura buena: rojo', () => {
    expect(semaforoReloj({ ...PH, segundosSinLectura: null })).toBe('mudo');
    expect(semaforoReloj({ ...PH })).toBe('mudo');
  });
  it('sin error, la regla de siempre (el error en blanco no cuenta)', () => {
    expect(semaforoReloj({ pendiente: false, segundosSinSenal: 120, error: '', segundosSinLectura: 9_999 })).toBe('ok');
    expect(semaforoReloj({ pendiente: false, segundosSinSenal: 120, error: '   ', segundosSinLectura: null })).toBe('ok');
    expect(semaforoReloj({ pendiente: false, segundosSinSenal: 120, error: null })).toBe('ok');
  });
  it('en pausa gana aunque haya error', () => {
    expect(semaforoReloj({ ...PH, pendiente: true, segundosSinLectura: null })).toBe('pendiente');
  });
});

describe('intentos de una orden', () => {
  it('un éxito termina; un error se reintenta y al tercero se queda en error', () => {
    expect(estadoTrasIntento('hecho', 2)).toBe('hecho');
    expect([0, 1, 2].map((n) => estadoTrasIntento('error', n))).toEqual(['pendiente', 'pendiente', 'error']);
  });
  it('el agente de Mega Talento entiende <orden>_usuario', () => {
    expect(tipoParaAgente('renombrar')).toBe('renombrar_usuario');
  });
  it('el reloj desconocido de la carga no es un equipo', () => {
    expect([esRelojDesconocido('MT-SIN-RELOJ-cedis'), esRelojDesconocido('CLXK225060395')]).toEqual([true, false]);
  });
});

describe('llave del lector', () => {
  it('acepta el encabezado de la Suite y el del agente de Mega Talento; nada más', () => {
    expect(llaveDelLector({ 'x-hr-ingest-key': 'k1' })).toBe('k1');
    expect(llaveDelLector({ 'x-agente-token': 'k2' })).toBe('k2');
    expect(llaveDelLector({ authorization: 'Bearer k3' })).toBeUndefined();
    expect(llaveDelLector({ 'x-agente-token': '' })).toBeUndefined();
  });
});

describe('[RH.26.1] fecha del reloj corrida (medida por la llegada)', () => {
  const h = (horas: number): number => Math.round(horas * 3600);
  const dia = (d: string, horas: number, checadas = 20): AtrasoDeLlegada => ({ dia: d, checadas, atrasoSeg: h(horas) });

  it('sólo un número ENTERO de días (±10 min) es fecha corrida', () => {
    expect(diasCorridos(h(24.04))).toBe(1);     // Zamora Catedral, 24-nov
    expect(diasCorridos(h(48.01))).toBe(2);     // Zamora Catedral, desde el 27-nov
    expect(diasCorridos(h(0.01))).toBe(0);      // reloj sano: segundos
    expect(diasCorridos(h(22.82))).toBe(0);     // CEDIS 29-nov: llegaron tarde, no es fecha
    expect(diasCorridos(h(1.05))).toBe(0);      // RD 30-nov: idem
    expect(diasCorridos(h(-24))).toBe(-1);      // reloj un día ADELANTE
    expect(diasCorridos(Number.NaN)).toBe(0);
  });

  it('Zamora Catedral, tal como se midió en prod: 1 día del 24 al 26-nov, 2 días desde el 27-nov y sigue', () => {
    const p = periodosFechaCorrida([
      dia('2026-11-22', 0.01), dia('2026-11-23', 0.01),
      dia('2026-11-24', 24.04), dia('2026-11-25', 24.04), dia('2026-11-26', 24.04),
      dia('2026-11-27', 48.01), dia('2026-11-28', 48.01), dia('2026-12-04', 48.0),
    ]);
    expect(p).toEqual([
      { dias: 1, desde: '2026-11-24', hasta: '2026-11-26', vigente: false },
      { dias: 2, desde: '2026-11-27', hasta: '2026-12-04', vigente: true },
    ]);
  });

  it('cuando corrigen el reloj el tramo se cierra y deja de estar vigente', () => {
    const p = periodosFechaCorrida([dia('2026-12-01', 48.01), dia('2026-12-02', 48.01), dia('2026-12-03', 0.01)]);
    expect(p).toEqual([{ dias: 2, desde: '2026-12-01', hasta: '2026-12-02', vigente: false }]);
  });

  it('un día con pocas checadas no corta el tramo ni abre uno; un reloj sano no da tramos', () => {
    expect(periodosFechaCorrida([dia('2026-11-27', 48.01), dia('2026-11-28', 0.01, 2), dia('2026-11-29', 48.01)]))
      .toEqual([{ dias: 2, desde: '2026-11-27', hasta: '2026-11-29', vigente: true }]);
    expect(periodosFechaCorrida([dia('2026-11-28', 24, 2)])).toEqual([]);
    expect(periodosFechaCorrida([dia('2026-11-29', 22.82), dia('2026-11-30', 0.01)])).toEqual([]);
    expect(periodosFechaCorrida([])).toEqual([]);
  });

  it('el orden de entrada no importa', () => {
    const p = periodosFechaCorrida([dia('2026-11-25', 24.04), dia('2026-11-24', 24.04)]);
    expect(p).toEqual([{ dias: 1, desde: '2026-11-24', hasta: '2026-11-25', vigente: true }]);
  });
});
