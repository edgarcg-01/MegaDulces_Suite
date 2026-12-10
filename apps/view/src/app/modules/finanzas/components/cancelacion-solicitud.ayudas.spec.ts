import type { CancelacionDelVale } from '@megadulces/contracts';
import { botonAutorizar, botonDeCancelacion, estadoEnLaLista, lineaDeCancelacion, motivoDeFalla, sePuedeAutorizar, textoDelPlan } from './cancelacion-solicitud.ayudas';

/**
 * `[PGP.122.23]` Lo que la pantalla dice de la cancelación. Una regla para la lista, el panel y Aprobación: si una se
 * afloja, el panel ofrece cancelar algo que la lista ya da por cancelado, o al revés.
 */
const C = (over: Partial<CancelacionDelVale> = {}): CancelacionDelVale => ({
  camino: null, porque_no: null, aviso: null, pedida: null, cancelada: null, negada: null, ...over,
});

describe('[PGP.122.23] el panel del vale', () => {
  it('sin firmar: «Cancelar solicitud»; firmada: «Pedir cancelación»; sin puerta, ningún botón', () => {
    expect(botonDeCancelacion(C({ camino: 'automatica' }))).toBe('Cancelar solicitud');
    expect(botonDeCancelacion(C({ camino: 'autorizacion' }))).toBe('Pedir cancelación');
    expect(botonDeCancelacion(C())).toBeNull();
    // Servidor anterior (sin el campo): no se ofrece.
    expect(botonDeCancelacion(undefined)).toBeNull();
  });

  it('la pedida dice que espera, la negada lo dice con su nota, la cancelada quién la autorizó', () => {
    expect(lineaDeCancelacion(C({ pedida: { id: 'a', motivo: 'x', at: '2026-12-08T16:00:00Z' } }))?.texto)
      .toBe('Pediste cancelarla el 08/12/26: espera a quien autoriza gastos.');
    expect(lineaDeCancelacion(C({ negada: { nota: 'Ya se pagó', por: 'María G', at: null } })))
      .toEqual({ texto: 'No se autorizó cancelarla (María G): Ya se pagó', negada: true });
    expect(lineaDeCancelacion(C({ cancelada: { motivo: 'x', at: '2026-12-08T16:00:00Z', automatica: false, autorizo: 'María G' } }))?.texto)
      .toBe('Se canceló el 08/12/26; la autorizó María G.');
    expect(lineaDeCancelacion(C({ cancelada: { motivo: 'x', at: '2026-12-08T16:00:00Z', automatica: true, autorizo: null } }))?.texto)
      .toBe('Cancelaste esta solicitud el 08/12/26.');
    // DS76: la canceló quien autoriza, sin que nadie la pidiera (no es un rechazo: no se recaptura).
    expect(lineaDeCancelacion(C({ cancelada: { motivo: 'x', at: '2026-12-08T16:00:00Z', automatica: false, autorizo: 'María G', por_quien_autoriza: true } }))?.texto)
      .toBe('La canceló María G el 08/12/26.');
    expect(lineaDeCancelacion(C({ cancelada: { motivo: 'x', at: null, automatica: false, autorizo: null, por_quien_autoriza: true } }))?.texto)
      .toBe('La canceló quien autoriza gastos.');
  });

  it('la fecha es la de México: una de noche (UTC ya es otro día) no se corre al día siguiente', () => {
    // 2026-12-09 03:00 UTC = 2026-12-08 21:00 en México.
    expect(lineaDeCancelacion(C({ pedida: { id: 'a', motivo: 'x', at: '2026-12-09T03:00:00Z' } }))?.texto).toContain('08/12/26');
  });

  it('sin nada que decir, nada (ni una línea vacía)', () => {
    expect(lineaDeCancelacion(C({ camino: 'automatica' }))).toBeNull();
    expect(lineaDeCancelacion(null)).toBeNull();
  });
});

describe('[PGP.122.23] la lista de «Mis gastos»', () => {
  it('cancelada con su motivo; pedida; lo demás, nada', () => {
    expect(estadoEnLaLista(C({ cancelada: { motivo: 'duplicada', at: null, automatica: true, autorizo: null } }))).toEqual({ cancelada: 'duplicada' });
    expect(estadoEnLaLista(C({ pedida: { id: 'a', motivo: 'x', at: '' } }))).toEqual({ pedida: true });
    expect(estadoEnLaLista(C({ camino: 'automatica' }))).toBeNull();
  });
});

describe('[PGP.122.23] quien autoriza', () => {
  it('cada plan dice qué hace autorizar; el gasto vivo y la escritura en curso no ofrecen el botón', () => {
    expect(textoDelPlan({ accion: 'cancelar_en_kepler', folio: '0000635' })).toBe('Al autorizar se cancela en Kepler la solicitud 0000635.');
    expect(textoDelPlan({ accion: 'solo_en_la_suite' })).toMatch(/Kepler no la tiene/);
    expect(sePuedeAutorizar({ accion: 'cancelar_en_kepler', folio: '1' })).toBe(true);
    expect(sePuedeAutorizar({ accion: 'gasto_vivo', folio: '1', explicacion: 'x' })).toBe(false);
    expect(sePuedeAutorizar({ accion: 'esperar', explicacion: 'x' })).toBe(false);
  });

  it('el botón nombra qué se cancela y cuánto', () => {
    expect(botonAutorizar({ plan: { accion: 'cancelar_en_kepler', folio: '0000635' }, folio_solicitud: '0000635' }, '$1,160.00'))
      .toBe('Cancelar 0000635 · $1,160.00');
    expect(botonAutorizar({ plan: { accion: 'solo_en_la_suite' }, folio_solicitud: null }, '$10.00')).toBe('Autorizar · $10.00');
  });
});

/**
 * Hallado al probar DS76 (2026-12-08): `motivoHttp` (de bodega) convertía TODO 403 en «el permiso de inventario (asignar
 * layout o recibir)» y tapaba la regla que dijo el servidor.
 */
describe('[PGP.122.23] por qué no se pudo', () => {
  it('el 403 de la regla se dice tal cual; el del candado de permisos, en llano y sin inventario', () => {
    expect(motivoDeFalla({ status: 403, error: { message: 'Tú pediste este gasto: cancélala desde «Mis gastos».' } }, 'cancelar la solicitud'))
      .toBe('Tú pediste este gasto: cancélala desde «Mis gastos».');
    const candado = motivoDeFalla({ status: 403, error: { message: 'No tienes los permisos dinámicos necesarios.' } }, 'cancelar la solicitud');
    expect(candado).toBe('Tu usuario no tiene permiso para cancelar la solicitud. Pídeselo a un administrador.');
    expect(motivoDeFalla({ status: 403, error: null }, 'cancelar la solicitud')).not.toMatch(/inventario|layout/);
  });

  it('lo demás sigue la regla común (el 409 con su mensaje, sin respuesta no es error del servidor)', () => {
    expect(motivoDeFalla({ status: 409, error: { message: 'Ya se cerró.' } }, 'cancelar la solicitud')).toBe('Ya se cerró.');
    expect(motivoDeFalla({ status: 0 }, 'cancelar la solicitud')).toMatch(/No hubo respuesta/);
  });
});
