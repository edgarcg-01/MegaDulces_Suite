import { MOTIVO_RETENCION_LABEL, traslapesDeTripulacion } from './cierre-viaje.contract';
import type { VentanaDelViaje } from './cierre-viaje.contract';

// [CML.P5] Una persona no puede ir en dos viajes a la misma hora. Los casos salen de las hojas de
// comisiones de nov-2026 (mismo chofer, misma salida y llegada, dos o más notas).

const CHOFER = { id: 'c1', nombre: 'Chofer A' };
const AYUDANTE = { id: 'a1', nombre: 'Ayudante B' };

const v = (clave: string, salida: string | null, llegada: string | null, extra: Partial<VentanaDelViaje> = {}): VentanaDelViaje => ({
  clave: `01|${clave}`, guia: clave, fecha: '2026-11-20', salida, llegada, overnight: false,
  personas: [CHOFER], mismo_viaje: [], ...extra,
});

describe('[CML.P5] traslapesDeTripulacion', () => {
  it('dos viajes del mismo chofer con la misma ventana se retienen los dos', () => {
    const r = traslapesDeTripulacion([v('100', '08:00', '14:00'), v('101', '08:00', '14:00')]);
    expect(r.size).toBe(2);
    expect(r.get('01|100')).toMatchObject({ motivo: 'traslape', en_bandeja: true });
    expect(r.get('01|100')?.detalle).toContain('guía 101 (08:00–14:00)');
    expect(r.get('01|101')?.detalle).toContain('guía 100');
  });

  it('un cruce parcial también retiene', () => {
    expect(traslapesDeTripulacion([v('100', '08:00', '12:00'), v('101', '11:30', '15:00')]).size).toBe(2);
  });

  it('tocarse en el borde no es cruce: uno llega 12:00 y el otro sale 12:00', () => {
    expect(traslapesDeTripulacion([v('100', '08:00', '12:00'), v('101', '12:00', '15:00')]).size).toBe(0);
  });

  it('los viajes ligados como el mismo viaje no se retienen entre sí', () => {
    const r = traslapesDeTripulacion([
      v('100', '08:00', '14:00', { mismo_viaje: ['01|101'] }),
      v('101', '08:00', '14:00', { mismo_viaje: ['01|100'] }),
    ]);
    expect(r.size).toBe(0);
  });

  it('basta con que la liga esté de un solo lado', () => {
    expect(traslapesDeTripulacion([v('100', '08:00', '14:00', { mismo_viaje: ['01|101'] }), v('101', '08:00', '14:00')]).size).toBe(0);
  });

  it('personas distintas a la misma hora no se cruzan', () => {
    expect(traslapesDeTripulacion([v('100', '08:00', '14:00'), v('101', '08:00', '14:00', { personas: [AYUDANTE] })]).size).toBe(0);
  });

  it('el ayudante también cuenta, aunque los choferes sean distintos', () => {
    const r = traslapesDeTripulacion([
      v('100', '08:00', '14:00', { personas: [CHOFER, AYUDANTE] }),
      v('101', '09:00', '10:00', { personas: [{ id: 'c2', nombre: 'Chofer C' }, AYUDANTE] }),
    ]);
    expect(r.size).toBe(2);
    expect(r.get('01|100')?.detalle).toContain('Ayudante B también va en la guía 101');
  });

  it('días distintos no se cruzan', () => {
    expect(traslapesDeTripulacion([v('100', '08:00', '14:00'), v('101', '08:00', '14:00', { fecha: '2026-11-21' })]).size).toBe(0);
  });

  it('el viaje que regresa al otro día se cruza con uno de la madrugada siguiente', () => {
    const r = traslapesDeTripulacion([
      v('100', '20:00', '06:00'),
      v('101', '05:00', '09:00', { fecha: '2026-11-21' }),
    ]);
    expect(r.size).toBe(2);
  });

  it('overnight marcado con llegada mayor que la salida también se extiende al otro día', () => {
    const r = traslapesDeTripulacion([
      v('100', '08:00', '10:00', { overnight: true }),
      v('101', '09:00', '11:00', { fecha: '2026-11-21' }),
    ]);
    expect(r.size).toBe(2);
  });

  it('sin horario no se puede medir: no retiene (lo pide la bandeja de faltantes)', () => {
    expect(traslapesDeTripulacion([v('100', null, null), v('101', '08:00', '14:00')]).size).toBe(0);
    expect(traslapesDeTripulacion([v('100', '8 am', '14:00'), v('101', '08:00', '14:00')]).size).toBe(0);
  });

  it('cinco notas en la misma ventana: cada una nombra a las otras cuatro', () => {
    const r = traslapesDeTripulacion(['1', '2', '3', '4', '5'].map((g) => v(g, '07:00', '18:00')));
    expect(r.size).toBe(5);
    expect(r.get('01|1')?.detalle.match(/también va en/g)?.length).toBe(4);
  });

  it('la misma persona repetida en un viaje no se cruza consigo misma', () => {
    expect(traslapesDeTripulacion([v('100', '08:00', '14:00', { personas: [CHOFER, CHOFER] })]).size).toBe(0);
  });

  it('el motivo tiene rótulo para la bandeja', () => {
    expect(MOTIVO_RETENCION_LABEL.traslape).toBe('En dos viajes a la misma hora');
  });
});
