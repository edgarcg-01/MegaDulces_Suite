import { MINUTOS_DE_KEPLER_AL_DIA, puntosDePreparacion, type LoLeido } from './preparacion';

/** `[ICR.8E.24]` Qué le falta a una sucursal para contarse: el estado, lo medido y quién lo resuelve. */
const lista: LoLeido = {
  mapa: { anaqueles: 56, niveles: 324, de_bodega: 9, con_producto: 1600, apagados: [], niveles_sin_anaquel: 0 },
  sin_lugar: { con_existencia: 1445, sin_lugar: 0 },
  entradas: { productos: 0, piezas: 0, vales: 0, desde: null },
  traspasos: { productos: 0, embarques: 0, desde: null },
  kepler: { aplica: true, status: 'ok', minutos: 2 },
  folios: { real: null, prueba: null },
  real: 'encendido',
};
const de = (cambio: Partial<LoLeido>, clave: string) => puntosDePreparacion({ ...lista, ...cambio }).find((p) => p.clave === clave);

describe('[ICR.8E.24] la revisión del día anterior', () => {
  it('CONTROL: con todo en orden los nueve puntos salen listos y ninguno pide nada', () => {
    const p = puntosDePreparacion(lista);
    expect(p).toHaveLength(9);
    expect(p.every((x) => x.estado === 'listo' && x.resuelve === null)).toBe(true);
  });

  it('⛔ sin anaqueles en el mapa falta el mapa, y no se habla de bodega ni de apagados', () => {
    const p = puntosDePreparacion({ ...lista, mapa: { anaqueles: 0, niveles: 0, de_bodega: 0, con_producto: 0, apagados: [], niveles_sin_anaquel: 0 } });
    expect(p[0]).toMatchObject({ clave: 'mapa', estado: 'falta' });
    expect(p[0].resuelve).toContain('Ubicaciones');
    expect(p.map((x) => x.clave)).not.toContain('bodega');
    expect(p.map((x) => x.clave)).not.toContain('apagados');
  });

  it('⛔ lo que no se pudo leer nunca sale listo', () => {
    const p = puntosDePreparacion({ mapa: null, sin_lugar: null, entradas: null, traspasos: null, kepler: null, folios: null, real: null });
    expect(p).toHaveLength(7);
    expect(p.every((x) => x.estado === 'no_medido' && !!x.resuelve)).toBe(true);
    expect(de({ real: 'sin_tabla' }, 'real')?.estado).toBe('no_medido');
    expect(de({ sin_lugar: { con_existencia: 0, sin_lugar: 0 } }, 'sin_lugar')?.estado, 'cero existencia no es «todo ubicado»').toBe('no_medido');
    expect(de({ kepler: { aplica: true, status: null, minutos: null } }, 'kepler')?.estado).toBe('no_medido');
  });

  it('el inventario real apagado y un folio real abierto faltan; el de prueba sólo se revisa', () => {
    expect(de({ real: 'apagado' }, 'real')).toMatchObject({ estado: 'falta' });
    expect(de({ folios: { real: 'INV-1', prueba: 'INV-2' } }, 'folio')).toMatchObject({ estado: 'falta', detalle: expect.stringContaining('INV-1') });
    expect(de({ folios: { real: null, prueba: 'INV-2' } }, 'folio')).toMatchObject({ estado: 'revisar', detalle: expect.stringContaining('INV-2') });
  });

  it('una entrada sin aplicar con piezas falta; con los vales en cero sólo se revisa', () => {
    const e = de({ entradas: { productos: 18, piezas: 988, vales: 1, desde: '2026-12-26' } }, 'entradas');
    expect(e).toMatchObject({ estado: 'falta', detalle: '1 vale de compra sin su orden de entrada, con 18 productos. Lo que ya está en el piso saldría como sobrante. El más viejo es del 26/12/2026.' });
    expect(de({ entradas: { productos: 6, piezas: 0, vales: 3, desde: null } }, 'entradas')?.estado).toBe('revisar');
  });

  it('Kepler atrasado falta, justo en el límite todavía no', () => {
    expect(de({ kepler: { aplica: true, status: 'ok', minutos: MINUTOS_DE_KEPLER_AL_DIA } }, 'kepler')?.estado).toBe('listo');
    expect(de({ kepler: { aplica: true, status: 'ok', minutos: MINUTOS_DE_KEPLER_AL_DIA + 1 } }, 'kepler')?.estado).toBe('falta');
    expect(de({ kepler: { aplica: true, status: 'error', minutos: 1 } }, 'kepler')?.estado).toBe('falta');
  });

  it('un almacén que no es sucursal de Kepler no pide servidor ni interruptor', () => {
    const c = puntosDePreparacion({ ...lista, kepler: { aplica: false, status: null, minutos: null }, real: 'no_aplica' }).map((x) => x.clave);
    expect(c).not.toContain('kepler');
    expect(c).not.toContain('real');
  });

  it('los anaqueles apagados se nombran, y si son muchos se dice cuántos faltan de nombrar', () => {
    const m = lista.mapa!;
    expect(de({ mapa: { ...m, apagados: ['TA01', 'TA02'], niveles_sin_anaquel: 1 } }, 'apagados')).toMatchObject({ estado: 'revisar', detalle: '2 anaqueles apagados: TA01, TA02. 1 nivel sin anaquel.' });
    const diez = Array.from({ length: 10 }, (_, i) => `TB${i}`);
    expect(de({ mapa: { ...m, apagados: diez } }, 'apagados')?.detalle).toContain('y 2 más');
  });

  it('primero lo que falta, luego lo que se revisa, lo no medido y al final lo listo', () => {
    const o = puntosDePreparacion({ ...lista, real: 'apagado', sin_lugar: { con_existencia: 10, sin_lugar: 3 }, traspasos: null }).map((x) => x.estado);
    expect(o.slice(0, 3)).toEqual(['falta', 'revisar', 'no_medido']);
    expect(o.slice(3).every((x) => x === 'listo')).toBe(true);
  });
});
