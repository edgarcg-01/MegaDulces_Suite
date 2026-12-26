import {
  ESTADO_DEL_BORRADO, ESTADO_QUE_SE_BORRA, MOTIVO_BORRADO_MINIMO,
  esValeBorrado, faltaMotivoDeBorrado, normalizarMotivo, porQueNoSeBorra, porQueNoSeRestaura, sePuedeBorrar,
} from './borrar-vale.contract';

/** `[GX.115]` Borrar un vale repetido: muerto como el rechazado, más quién, cuándo y por qué. No un DELETE. */
const RECIBIDA = { status: 'recibida', deleted_at: null, origen: null, kepler_expense_status: null, ligado_a_pago_de_viaje: false };
const BORRADO = { status: 'rechazada', deleted_at: '2026-12-10T17:00:00Z' };

describe('[GX.115] el estado del borrado', () => {
  it('se borra desde recibida y queda como rechazada: todo lo que ya trata al rechazado como muerto lo cubre', () => {
    expect(ESTADO_QUE_SE_BORRA).toBe('recibida');
    expect(ESTADO_DEL_BORRADO).toBe('rechazada');
  });
  it('lo que lo distingue de un rechazo es deleted_at', () => {
    expect(esValeBorrado(BORRADO)).toBe(true);
    expect(esValeBorrado({ deleted_at: new Date() })).toBe(true);
    expect(esValeBorrado({ deleted_at: null })).toBe(false);
    expect(esValeBorrado({ deleted_at: '' })).toBe(false);
    expect(esValeBorrado({})).toBe(false);
    expect(esValeBorrado(null)).toBe(false);
  });
});

describe('[GX.115] porQueNoSeBorra', () => {
  it('un vale recibido, capturado por folio y sin nada en Kepler: se borra', () => {
    expect(porQueNoSeBorra(RECIBIDA)).toBeNull();
    expect(sePuedeBorrar(RECIBIDA)).toBe(true);
  });
  it.each(['aprobada', 'revision', 'validada', 'rechazada'])('en %s no: ya se decidió algo', (status) => {
    expect(porQueNoSeBorra({ ...RECIBIDA, status })).toMatch(/nadie ha revisado/);
  });
  it('uno ya borrado no se borra dos veces (aunque alguien lo hubiera devuelto a recibida a mano)', () => {
    expect(porQueNoSeBorra(BORRADO)).toMatch(/ya está borrado/);
    expect(porQueNoSeBorra({ ...RECIBIDA, deleted_at: '2026-12-10' })).toMatch(/ya está borrado/);
  });
  it('la solicitud que nació en la Suite no se borra: se escribe en Kepler', () => {
    expect(porQueNoSeBorra({ ...RECIBIDA, origen: 'solicitud' })).toMatch(/nació en la Suite/);
  });
  it.each(['writing', 'in_doubt', 'written', 'seen_in_ods'])('con su gasto %s en Kepler no', (k) => {
    expect(porQueNoSeBorra({ ...RECIBIDA, kepler_expense_status: k })).toMatch(/Kepler/);
  });
  it.each(['cancelled', 'pending', null])('con la escritura del gasto en %s sí', (k) => {
    expect(porQueNoSeBorra({ ...RECIBIDA, kepler_expense_status: k })).toBeNull();
  });
  it('si un pago de viaje lo usa, no', () => {
    expect(porQueNoSeBorra({ ...RECIBIDA, ligado_a_pago_de_viaje: true })).toMatch(/pago de viaje/);
  });
  it('sin vale: lo dice, no truena', () => {
    expect(porQueNoSeBorra(null)).toMatch(/No encuentro/);
    expect(sePuedeBorrar(undefined)).toBe(false);
  });
});

describe('[GX.115] faltaMotivoDeBorrado', () => {
  it.each([null, undefined, '', '   ', 'repetido'])('«%s» no alcanza', (m) => expect(faltaMotivoDeBorrado(m)).toMatch(/por qué/));
  it('una frase alcanza', () => expect(faltaMotivoDeBorrado('Está repetido con el 10570')).toBeNull());
  it('se cuentan letras, no espacios de relleno', () => {
    expect(faltaMotivoDeBorrado(`a${' '.repeat(20)}b`)).not.toBeNull();
    expect(faltaMotivoDeBorrado('x'.repeat(MOTIVO_BORRADO_MINIMO - 1))).not.toBeNull();
    expect(faltaMotivoDeBorrado('x'.repeat(MOTIVO_BORRADO_MINIMO))).toBeNull();
  });
  it('normaliza espacios', () => expect(normalizarMotivo('  dos   vales\n iguales ')).toBe('dos vales iguales'));
});

describe('[GX.115] porQueNoSeRestaura', () => {
  it('borrado y sin otro vivo: se restaura', () => expect(porQueNoSeRestaura(BORRADO, false)).toBeNull());
  it('si ya hay otro vivo de la misma solicitud, no: volvería a estar repetido', () => {
    expect(porQueNoSeRestaura(BORRADO, true)).toMatch(/otro vale vivo/);
  });
  it('un rechazo normal (sin deleted_at) no se «restaura»: se recaptura', () => {
    expect(porQueNoSeRestaura({ deleted_at: null }, false)).toMatch(/no está borrado/);
  });
  it('sin vale: lo dice', () => expect(porQueNoSeRestaura(null, false)).toMatch(/No encuentro/));
});
