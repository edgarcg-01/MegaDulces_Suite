import { MENSAJES_NO_SE_PASA, formaDePasar, porQueNoSePasa, type QuienRecibe } from './pasar-anaquel';

const LIBRE: QuienRecibe = { es_contador: true, ya_es_suyo: false, trae_otro: false, ayuda_en_otro: false, recontando: false, termino: false, conto_la_anterior: false, reservado_a_otro: false };

describe('[ICR.8E.8] pasar un anaquel a otra persona', () => {
  it.each([
    ['libre', {}, null],
    ['no está en el equipo', { es_contador: false }, 'NO_ES_CONTADOR_DEL_FOLIO'],
    ['ya es suyo', { ya_es_suyo: true }, 'YA_ES_SUYO'],
    ['trae otro anaquel', { trae_otro: true }, 'TRAE_OTRO_ANAQUEL'],
    ['ayuda en otro', { ayuda_en_otro: true }, 'AYUDA_EN_OTRO_ANAQUEL'],
    ['tiene un recuento en la mano', { recontando: true }, 'ESTA_RECONTANDO'],
    ['hizo la primera vuelta', { conto_la_anterior: true }, 'HIZO_LA_VUELTA_ANTERIOR'],
    ['es de la bodega de otro', { reservado_a_otro: true }, 'ANAQUEL_RESERVADO'],
  ])('%s', (_n, cambio, espera) => {
    expect(porQueNoSePasa({ ...LIBRE, ...cambio }, { reabre: true })).toBe(espera);
  });

  it('a quien ya terminó se le vuelve a dar trabajo sólo donde su muestra no se ha sorteado', () => {
    expect(porQueNoSePasa({ ...LIBRE, termino: true }, { reabre: true })).toBeNull();
    expect(porQueNoSePasa({ ...LIBRE, termino: true }, { reabre: false })).toBe('YA_TERMINO_SU_CONTEO');
  });

  it('todo rechazo tiene su texto', () => {
    for (const [k, t] of Object.entries(MENSAJES_NO_SE_PASA)) expect(t.length, k).toBeGreaterThan(20);
  });

  it('la forma: persona y anaquel obligatorios; el motivo, si no viene, se dice', () => {
    const id = '00000000-0000-4000-8000-000000000001';
    expect(formaDePasar({ aisle_id: id, to_user_id: id })).toEqual({ aisleId: id, pass: 1, a: id, parte: 'todo', motivo: 'Lo pasó el supervisor' });
    for (const mal of [{ to_user_id: 'x' }, { aisle_id: null }, { part: 'tercio' }, { pass: 3 }]) expect(() => formaDePasar({ aisle_id: id, to_user_id: id, ...mal } as never)).toThrow();
  });
});
