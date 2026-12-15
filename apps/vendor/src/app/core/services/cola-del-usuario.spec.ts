import { avisoPendientesAjenos, delUsuario, deOtrasPersonas } from './cola-del-usuario';

/** `[VTK.23]` De la cola sin señal, sólo lo de quien tiene la sesión. */
describe('delUsuario', () => {
  const filas = [
    { id: 'a', userId: 'u1' },
    { id: 'b', userId: 'u2' },
    { id: 'c', userId: '' },
    { id: 'd' },
  ];

  it('deja sólo las filas de esa persona', () => {
    expect(delUsuario(filas, 'u1').map((f) => f.id)).toEqual(['a']);
  });

  it('⛔ [negativa] sin sesión no devuelve nada (no hay a quién atribuirlo)', () => {
    expect(delUsuario(filas, null)).toEqual([]);
    expect(delUsuario(filas, undefined)).toEqual([]);
    expect(delUsuario(filas, '')).toEqual([]);
  });

  it('⛔ [negativa] una fila sin dueño no se le atribuye a nadie', () => {
    expect(delUsuario(filas, 'u2').map((f) => f.id)).toEqual(['b']);
  });
});

/** `[VTK.26]` Lo que otra persona dejó sin subir en el teléfono, y cómo se le dice a quien sí está. */
describe('deOtrasPersonas', () => {
  const filas = [
    { id: 'a', userId: 'u1' },
    { id: 'b', userId: 'u2' },
    { id: 'c', userId: '' },
    { id: 'd' },
  ];

  it('sólo lo que tiene otra dueña', () => {
    expect(deOtrasPersonas(filas, 'u1').map((f) => f.id)).toEqual(['b']);
  });

  it('⛔ [negativa] lo mío y lo que no tiene dueña no cuenta; sin sesión, nada', () => {
    expect(deOtrasPersonas(filas, 'u2').map((f) => f.id)).toEqual(['a']);
    expect(deOtrasPersonas(filas, null)).toEqual([]);
  });
});

describe('avisoPendientesAjenos', () => {
  const nada = { pedidos: 0, tickets: 0, visitas: 0, clientes: 0, personas: 0 };

  it('una persona, varias cosas', () => {
    expect(avisoPendientesAjenos({ ...nada, pedidos: 3, tickets: 1, personas: 1 })).toBe(
      'En este teléfono hay 3 pedidos y 1 ticket de ruta sin subir de otra persona. Se suben cuando esa persona entre aquí con su usuario.',
    );
  });

  it('varias personas, todas las colas, con singular y plural', () => {
    expect(avisoPendientesAjenos({ pedidos: 1, tickets: 2, visitas: 1, clientes: 2, personas: 2 })).toBe(
      'En este teléfono hay 1 pedido, 2 tickets de ruta, 1 visita y 2 clientes nuevos sin subir de otras 2 personas. Se suben cuando cada una entre aquí con su usuario.',
    );
  });

  it('⛔ [negativa] sin nada de nadie más, no hay aviso', () => {
    expect(avisoPendientesAjenos(nada)).toBeNull();
  });
});
