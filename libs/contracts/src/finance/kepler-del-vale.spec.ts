import { explicacionKepler, lecturaKepler, solicitudKepler, type KeplerDelVale } from './ejercicio.contract';

const k = (estado: KeplerDelVale['estado'], suite: KeplerDelVale['suite'] = null): KeplerDelVale =>
  ({ solicitud: 'XA1501-0010750', estado, suite });
const suite = (resultado: 'escrito' | 'ya_estaba' | 'no_escrito'): KeplerDelVale['suite'] =>
  ({ resultado, at: '2026-11-06T21:00:00Z', nota: null, firmo: 'Ana' });

describe('[PGP.79] solicitudKepler — para ubicarla, en cualquier estado', () => {
  it('XA1501-<folio> aunque esté en N; null sin folio', () => {
    expect(solicitudKepler('0010750')).toBe('XA1501-0010750');
    expect(solicitudKepler('  ')).toBeNull();
    expect(solicitudKepler(null)).toBeNull();
  });
});

describe('[PGP.79] lecturaKepler — lo que dice la pastilla del renglón', () => {
  it('autorizada por la Suite se distingue de la que autorizaron en Kepler', () => {
    expect(lecturaKepler(k('A', suite('escrito')), 'validada')).toEqual({ texto: 'Kepler: autorizada por la Suite', tono: 'ok' });
    expect(lecturaKepler(k('A', suite('ya_estaba')), 'validada')).toEqual({ texto: 'Kepler: autorizada', tono: 'ok' });
    expect(lecturaKepler(k('A'), 'recibida')).toEqual({ texto: 'Kepler: autorizada', tono: 'ok' });
  });
  it('aplicada (el dinero salió) es verde', () => {
    expect(lecturaKepler(k('F'), 'validada').tono).toBe('ok');
  });
  it('⛔ lo que la Suite no pudo escribir manda: rojo, aunque Kepler siga en N', () => {
    expect(lecturaKepler(k('N', suite('no_escrito')), 'validada')).toEqual({ texto: 'Kepler: no se pudo autorizar', tono: 'bad' });
  });
  it('si después la autorizaron allá, el «no se pudo» ya no es lo que importa', () => {
    expect(lecturaKepler(k('A', suite('no_escrito')), 'validada').tono).toBe('ok');
  });
  it('N: neutro mientras espera firma; aviso si ya se aprobó aquí y no llegó a Kepler', () => {
    expect(lecturaKepler(k('N'), 'recibida').tono).toBe('neutro');
    expect(lecturaKepler(k('N'), 'aprobada').tono).toBe('warn');
  });
  it('cancelada en Kepler es rojo', () => {
    expect(lecturaKepler(k('C'), 'recibida')).toEqual({ texto: 'Kepler: cancelada', tono: 'bad' });
  });
  it('el detalle dice quién y cuándo cuando la autorizó la Suite, y qué hacer cuando no pudo', () => {
    expect(explicacionKepler(k('A', suite('escrito')), 'validada', '06/11/26 15:00')).toBe('La Suite la autorizó en Kepler al aprobar el 06/11/26 15:00 · firmó Ana.');
    const fallo = { ...k('N'), suite: { resultado: 'no_escrito' as const, at: null, nota: 'Kepler (00) no respondió', firmo: 'Ana' } };
    expect(explicacionKepler(fallo, 'validada', null)).toMatch(/no pudo autorizarla en Kepler: Kepler \(00\) no respondió\. Autorízala en Kepler/);
    expect(explicacionKepler({ ...k('A'), suite: { resultado: 'ya_estaba', at: null, nota: 'Kepler ya la tenía en F', firmo: null } }, 'validada', null)).toMatch(/ya la tenía aplicada/);
    expect(explicacionKepler(k('N'), 'recibida', null)).toBe('Al aprobar, la Suite la autoriza en Kepler.');
    expect(explicacionKepler(k('C'), 'recibida', null)).toMatch(/aprobar aquí no la autoriza allá/);
    expect(explicacionKepler(k(null), 'recibida', null)).toMatch(/no se puede decir/);
  });
  it('⛔ fuera de la vista NO se dice «sin autorizar»: se dice sin medir', () => {
    expect(lecturaKepler(k(null), 'recibida')).toEqual({ texto: 'Kepler: sin medir', tono: 'neutro' });
    expect(lecturaKepler(null, 'recibida').texto).toBe('Kepler: sin folio');
  });
});

describe('[PGP.122] la solicitud que NACE en la Suite — su pastilla y su explicación', () => {
  const nace = (status: string | null, estado: KeplerDelVale['estado'] = null, nota: string | null = null): KeplerDelVale =>
    ({ solicitud: status === 'written' ? 'XA1501-0000081' : null, estado, suite: null, nace_en_la_suite: { status, nota, siguiente: null, intentos: 1 } });

  it('antes de firmarla no es «sin folio»: se dice que al firmarla se escribe', () => {
    expect(lecturaKepler(nace('pending'), 'recibida')).toEqual({ texto: 'Nace en la Suite: al firmarla se escribe en Kepler', tono: 'neutro' });
    expect(explicacionKepler(nace('pending'), 'recibida', null)).toMatch(/todavía no existe en Kepler/);
  });
  it('firmada: el estado de su escritura, con el tono que pide atención', () => {
    expect(lecturaKepler(nace('written'), 'validada')).toEqual({ texto: 'Kepler: escrita por la Suite', tono: 'ok' });
    expect(lecturaKepler(nace('retry'), 'validada').tono).toBe('warn');
    expect(lecturaKepler(nace('in_doubt'), 'validada').tono).toBe('warn');
    expect(lecturaKepler(nace('stuck'), 'validada').tono).toBe('bad');
    expect(lecturaKepler(nace('rejected_by_kepler'), 'validada')).toEqual({ texto: 'Kepler: no la aceptó', tono: 'bad' });
    expect(lecturaKepler(nace('cancelled'), 'rechazada').tono).toBe('neutro');
  });
  it('la explicación dice qué hacer cuando no se pudo, con la nota del intento', () => {
    expect(explicacionKepler(nace('rejected_by_kepler', null, 'el concepto 999 no tiene cuenta'), 'validada', null)).toMatch(/concepto 999.*Reintentar en Kepler/);
    expect(explicacionKepler(nace('written'), 'validada', null)).toMatch(/XA1501-0000081/);
  });
  it('⛔ [PGP.122.24] la que frenó la Suite por su proyecto: ni «Kepler no la aceptó» ni «Reintentar», sino «Corregir proyecto»', () => {
    const nota = 'Renglón 3: el proyecto 1-44-25-12 es de 2025 y la solicitud de 2026: elige el presupuesto de 2026';
    for (const st of ['rejected_by_kepler', 'stuck']) {
      expect(explicacionKepler(nace(st, null, nota), 'validada', null), st)
        .toBe(`La Suite no la escribió en Kepler. ${nota}. Se corrige con «Corregir proyecto» en Aprobación › Esperan a Kepler.`);
    }
    expect(lecturaKepler(nace('rejected_by_kepler', null, nota), 'validada')).toEqual({ texto: 'Kepler: la Suite no la escribió (proyecto)', tono: 'bad' });
    expect(explicacionKepler(nace('stuck', null, 'el acreedor GP001 está suspendido'), 'validada', null)).toMatch(/^No se pudo escribir.*suspendido.*Reintentar en Kepler/);
  });
  it('⛔ si Kepler la canceló, eso manda (rojo), aunque la Suite la haya escrito', () => {
    expect(lecturaKepler(nace('written', 'C'), 'validada')).toEqual({ texto: 'Kepler: cancelada', tono: 'bad' });
  });
  it('⛔ un vale que NO nació en la Suite se lee como siempre', () => {
    expect(lecturaKepler(k('A', suite('escrito')), 'validada').texto).toBe('Kepler: autorizada por la Suite');
    expect(lecturaKepler(null, 'recibida').texto).toBe('Kepler: sin folio');
  });
});
