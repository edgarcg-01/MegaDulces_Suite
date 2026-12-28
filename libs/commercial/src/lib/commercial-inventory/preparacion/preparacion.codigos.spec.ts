import { puntosDePreparacion, type LoLeido } from './preparacion';

/** `[ICR.8E.26]` Los códigos que nadie reconoció en un inventario se resuelven antes del siguiente. */
const nada: LoLeido = { mapa: null, sin_lugar: null, entradas: null, traspasos: null, kepler: null, folios: null, real: null };
const de = (codigos: LoLeido['codigos']) => puntosDePreparacion({ ...nada, codigos }).find((p) => p.clave === 'codigos');

describe('[ICR.8E.26] códigos sin producto', () => {
  it('dice cuántos son, cuántos de esta sucursal y cuántos van a volver a salir', () => {
    expect(de({ total: 125, de_aqui: 38, en_varias: 4 })).toMatchObject({
      estado: 'revisar',
      detalle: '125 códigos leídos en inventarios anteriores siguen sin producto. De esta sucursal: 38. En más de una sucursal: 4.',
      resuelve: expect.stringContaining('Kepler'),
    });
    expect(de({ total: 1, de_aqui: 0, en_varias: 0 })?.detalle).toBe('1 código leído en inventarios anteriores sigue sin producto.');
  });

  it('sin ninguno está listo; sin poder leerlos, no', () => {
    expect(de({ total: 0, de_aqui: 0, en_varias: 0 })).toMatchObject({ estado: 'listo', resuelve: null });
    expect(de(null)?.estado).toBe('no_medido');
  });
});
