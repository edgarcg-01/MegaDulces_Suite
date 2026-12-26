import type { TareaCiega13 } from '../components/trece-mas-trece.api';
import { noEsRepetido, sinTareasEnPalabras, textoDeHecho } from './recuento-13.logic';

/**
 * `[ICR.RD.M2]` `[ICR.RD.M4]` Lo que Recontar dice al mandar y cuando ya no hay tareas. Sin DOM.
 *
 * ⚠️ Sin `import` de `vitest`: el runner inyecta los globales.
 */
const tarea = (extra: Partial<TareaCiega13> = {}): TareaCiega13 => ({
  tarea_id: 't1',
  tipo: 'diferencia',
  pide: 'cantidad',
  producto: { item_id: 'i1', product_id: 'p1', sku: '7501', nombre: 'Chocolate', unidad: 'CJA' },
  anaquel: { id: 'a1', codigo: 'TE04' },
  nivel: { id: 'n3', codigo: 'N3' },
  donde_se_anoto: [],
  niveles: [],
  tomada_desde: null,
  ...extra,
});

describe('[ICR.RD.M2] «Listo:» dice lo que se mandó y dónde', () => {
  it('la cantidad en la unidad nativa, con su lugar', () => {
    expect(textoDeHecho(tarea(), { cantidad: 2 })).toBe('2 cajas en TE04 · N3');
  });
  it('en otra unidad dice esa unidad, no la nativa', () => {
    expect(textoDeHecho(tarea(), { cantidad: 5, unidad: 'PZA' })).toBe('5 piezas en TE04 · N3');
  });
  it('«No hay» no inventa un número', () => {
    expect(textoDeHecho(tarea(), { none_found: true })).toBe('no había en TE04 · N3');
  });
  it('el barrido cuenta productos anotados', () => {
    expect(textoDeHecho(tarea({ tipo: 'barrido', pide: 'vistos' }), { vistos: [] })).toBe('nada que anotar en TE04');
  });
  it('sin lugar, no dice «en»', () => {
    expect(textoDeHecho(tarea({ anaquel: null, nivel: null }), { cantidad: 1 })).not.toContain(' en ');
  });
});

describe('[ICR.FL.RD2] «No es repetido»', () => {
  const t = { tipo: 'diferencia' as const, producto: { item_id: 'i', product_id: 'p', sku: '1', nombre: 'X', unidad: 'PZA' } };
  it('se dice cuando el servidor confirma que no lo contó quien recuenta', () => expect(noEsRepetido({ ...t, counted_by_me: false })).toContain('no lo contaste tú'));
  it('⛔ si lo contó (excepción autorizada) o el servidor no lo dice, no se afirma', () => {
    expect(noEsRepetido({ ...t, counted_by_me: true })).toBeNull();
    expect(noEsRepetido(t)).toBeNull();
  });
});

describe('[ICR.RD.M4] sin tareas, en palabras y con lo que sigue', () => {
  it('un solo motivo: cuántos quedan y quién los hace, sin códigos', () => {
    const s = sinTareasEnPalabras({ motivo: 'x', rechazos: { RECONTADOR_YA_LO_CONTO: 4 } });
    expect(s).toEqual({ titulo: 'No hay más recuentos para ti', detalle: 'Quedan 4 recuentos de lo que tú contaste: los hace otra persona.', sigue: 'Avísale a tu supervisor que terminaste.' });
  });
  it('en singular', () => {
    expect(sinTareasEnPalabras({ motivo: 'x', rechazos: { RECONTADOR_YA_LO_CONTO: 1 } }).detalle).toBe('Queda 1 recuento de lo que tú contaste: lo hace otra persona.');
  });
  it('varios motivos: ninguno se dice con su código', () => {
    const s = sinTareasEnPalabras({ motivo: 'x', rechazos: { RECONTADOR_YA_LO_CONTO: 3, TAREA_NO_DISPONIBLE: 1 } });
    expect(s.detalle).toBe('Quedan 4 recuentos y ninguno te toca: 3 de lo que tú contaste y 1 que ya tomó otra persona.');
    expect(s.detalle).not.toMatch(/[A-Z]{3,}_/);
  });
  it('⛔ [ICR.FL.RD2] con anaqueles por cerrar no se le dice que terminó: después pueden salir más', () => {
    const s = sinTareasEnPalabras({ motivo: 'x', rechazos: { RECONTADOR_YA_LO_CONTO: 4 }, racks_open: true });
    expect(s.titulo).toBe('Por ahora no hay recuentos para ti');
    expect(s.sigue).not.toContain('terminaste');
  });
  it('quien sigue contando: primero lo suyo', () => {
    expect(sinTareasEnPalabras({ motivo: 'x', rechazos: { CONTADOR_SIGUE_CONTANDO: 2 } }).titulo).toBe('Primero termina de contar tus anaqueles');
  });
  it('sin motivos contados, el texto del servidor', () => {
    expect(sinTareasEnPalabras({ motivo: 'No hay recuentos pendientes.', rechazos: {} }).detalle).toBe('No hay recuentos pendientes.');
  });
});
