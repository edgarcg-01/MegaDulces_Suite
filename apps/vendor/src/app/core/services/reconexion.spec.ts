import { alCambiarRed, alTerminarSubida, crearEstadoReconexion } from './reconexion';

/**
 * `[VTK.32]` Cuándo una pantalla se pone al corriente sola al volver la señal.
 * Negativas: con señal todo el tiempo NO refresca; terminar una subida sin haber estado sin señal NO
 * refresca; refrescar tras la subida ocurre UNA vez, no en cada ciclo.
 */
describe('reconexión', () => {
  it('⭐ de sin señal a con señal: refresca, y queda esperando la subida', () => {
    const r = alCambiarRed(crearEstadoReconexion(false), true);
    expect(r.refrescar).toBe(true);
    expect(r.estado).toEqual({ sinRed: false, esperandoSubida: true });
  });

  it('NEGATIVA: con señal todo el tiempo no refresca nada', () => {
    let e = crearEstadoReconexion(true);
    for (let i = 0; i < 3; i++) {
      const r = alCambiarRed(e, true);
      expect(r.refrescar).toBe(false);
      e = r.estado;
    }
    expect(alTerminarSubida(e).refrescar).toBe(false);
  });

  it('⭐ al terminar la subida tras volver la señal: refresca UNA vez', () => {
    const vuelta = alCambiarRed(crearEstadoReconexion(false), true).estado;
    const primera = alTerminarSubida(vuelta);
    expect(primera.refrescar).toBe(true);
    expect(alTerminarSubida(primera.estado).refrescar).toBe(false);
  });

  it('perder la señal: no refresca, y la siguiente vuelta sí', () => {
    const sin = alCambiarRed(crearEstadoReconexion(true), false);
    expect(sin.refrescar).toBe(false);
    expect(alCambiarRed(sin.estado, true).refrescar).toBe(true);
  });

  it('NEGATIVA: si la subida termina estando sin señal otra vez, no refresca', () => {
    const vuelta = alCambiarRed(crearEstadoReconexion(false), true).estado;
    const otraVezSin = alCambiarRed(vuelta, false).estado;
    expect(alTerminarSubida(otraVezSin).refrescar).toBe(false);
  });
});
