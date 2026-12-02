import { listaEnPalabras, minutosConHoraDelTelefono, unidadEnPalabras, type FilaDeCola } from './inventory-supervisor-panel.logic';
import { normalizarDesglose, normalizarEnVivo, normalizarGente } from './inventory-supervisor-lectura.normalizar';

/** `[ICR.UI.S]` Lo puro de las lecturas nuevas del panel. ⚠️ Sin `import` de `vitest`. */
const fila = (o: Partial<FilaDeCola>): FilaDeCola => ({
  aisle_id: 'r1', code: 'TA01', pass: 1, status: 'taken', holder: { user_id: 'u1', name: 'Laura' }, taken_at: null,
  minutos_tomado: 50, minutos_sin_capturar: 4, productos_capturados: 3, ...o,
});
const persona = (fuente: 'telefono' | 'llegada', minutos: number) => [{ user_id: 'u1', ultima_captura: { hora: '2026-12-02T16:00:00Z', fuente, minutos } }];

describe('[ICR.UI.S] minutos sin capturar por la hora del teléfono', () => {
  it('con la hora del teléfono, manda ella (y avanza con el reloj de la pantalla)', () => {
    const [f] = minutosConHoraDelTelefono([fila({})], persona('telefono', 30), 0, 2 * 60_000);
    expect([f.minutos_sin_capturar, f.fuente_minutos]).toEqual([32, 'telefono']);
  });
  it('nunca pasa de los minutos desde que tomó el anaquel (antes estaba en otro)', () => {
    const [f] = minutosConHoraDelTelefono([fila({ minutos_tomado: 6 })], persona('telefono', 30), 0, 0);
    expect(f.minutos_sin_capturar).toBe(6);
  });
  it('⛔ con la hora de llegada, o sin dato de la persona, queda lo de la cola', () => {
    expect(minutosConHoraDelTelefono([fila({})], persona('llegada', 30), 0, 0)[0].minutos_sin_capturar).toBe(4);
    expect(minutosConHoraDelTelefono([fila({})], null, 0, 0)[0].fuente_minutos).toBeUndefined();
    expect(minutosConHoraDelTelefono([fila({ status: 'done' })], persona('telefono', 30), 0, 0)[0].minutos_sin_capturar).toBe(4);
  });
});

describe('[ICR.UI.S] unidades en palabras', () => {
  it('«CJA» → cajas, «PZA» → piezas; una sola → singular; desconocida, tal cual en minúsculas', () => {
    expect(unidadEnPalabras('CJA')).toBe('cajas');
    expect(unidadEnPalabras('PZA', 1)).toBe('pieza');
    expect(unidadEnPalabras('XYZ')).toBe('xyz');
    expect(unidadEnPalabras(null)).toBe('sin unidad');
    expect(listaEnPalabras(['cajas', 'piezas', 'cajas'])).toBe('cajas y piezas');
  });
});

describe('⛔ [ICR.UI.S] normalizar lo que llega (pm-34)', () => {
  it('sin la forma mínima → null (la sección dice «No se pudo leer…»)', () => {
    for (const x of [[], {}, null, 'x', { personas: {} }]) expect(normalizarGente(x)).toBeNull();
    for (const x of [[], {}, { vueltas: [] }, { anaquel: {} }]) expect(normalizarDesglose(x)).toBeNull();
    for (const x of [[], {}, { capturas: 3 }]) expect(normalizarEnVivo(x)).toBeNull();
  });
  it('⛔ sin el dato de ceguera, ciego; una cantidad suelta en vivo sin vuelta abierta dicha, se dice abierta', () => {
    const d = normalizarDesglose({ anaquel: { id: 'r1' }, vueltas: [{ vuelta: 1 }] });
    expect(d?.vueltas[0].ciega).toBe(true);
    expect(normalizarEnVivo({ capturas: [] })?.vueltas_abiertas).toEqual([1]);
  });
});
