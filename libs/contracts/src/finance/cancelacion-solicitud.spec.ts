import {
  CANCELACION_MOTIVO_MAX, CANCELACION_MOTIVO_MIN, caminoDeCancelacion, motivoDeCancelacion, pidioElGasto, planDeCancelacion,
  puedeDecidirCancelacion, sinDocumentoEnKepler, type ValeParaCancelar,
  CANCELADA_ANTES_DE_KEPLER, CANCELADA_EN_KEPLER_DESDE_LA_SUITE, CANCELADA_POR_QUIEN_LA_PIDIO, CANCELADA_YA_EN_KEPLER,
  CANCELADA_POR_QUIEN_AUTORIZA, cancelacionDesdeAprobacion,
  PREFIJOS_DE_CANCELACION, avisoAlPedirCancelacion, esMotivoDeCancelacion, motivoSinPrefijo, sqlEsCancelada,
} from './cancelacion-solicitud.contract';

const yo = { username: 'ana_perez', full_name: 'Ana Pérez' };
const otra = { username: 'maria_gutierrez', full_name: 'María Gutiérrez' };

/** La solicitud recién pedida en la Suite: así nacen las 23 medidas en prod el 2026-12-08. */
const sinFirmar = (o: Partial<ValeParaCancelar> = {}): ValeParaCancelar => ({
  status: 'recibida', origen: 'solicitud', folio_solicitud: null, kepler_request_status: 'pending', created_by: 'Ana Pérez', ...o,
});
/** Firmada y ya escrita en Kepler. */
const firmada = (o: Partial<ValeParaCancelar> = {}): ValeParaCancelar => ({
  status: 'validada', origen: 'solicitud', folio_solicitud: '0010989', kepler_request_status: 'seen_in_ods', created_by: 'Ana Pérez', ...o,
});

describe('[PGP.122.23] ¿quién pidió el gasto?', () => {
  it('por nombre completo o por usuario, sin importar mayúsculas ni espacios', () => {
    expect(pidioElGasto('Ana Pérez', yo)).toBe(true);
    expect(pidioElGasto('  ana_perez ', yo)).toBe(true);
    expect(pidioElGasto('link:Ana Pérez', yo)).toBe(true);
  });
  it('otra persona no, y un vale sin dueño no es de nadie', () => {
    expect(pidioElGasto('Ana Pérez', otra)).toBe(false);
    expect(pidioElGasto('', yo)).toBe(false);
    expect(pidioElGasto(null, { username: '', full_name: '' })).toBe(false);
  });
});

describe('[PGP.122.23] las dos puertas', () => {
  it('sin firmar y sin documento en Kepler: automática', () => {
    expect(caminoDeCancelacion(sinFirmar(), yo)).toEqual({ puede: true, camino: 'automatica' });
    expect(caminoDeCancelacion(sinFirmar({ kepler_request_status: null }), yo)).toEqual({ puede: true, camino: 'automatica' });
  });
  it.each(['aprobada', 'revision', 'validada'])('firmada (%s): pide autorización', (status) => {
    expect(caminoDeCancelacion(firmada({ status }), yo)).toEqual({ puede: true, camino: 'autorizacion' });
  });
  it('firmada pero Kepler nunca la recibió: también pide autorización (ya la firmaron)', () => {
    expect(caminoDeCancelacion(firmada({ folio_solicitud: null, kepler_request_status: 'retry' }), yo)).toEqual({ puede: true, camino: 'autorizacion' });
  });
  it('⛔ reabierta (espera firma pero YA tiene folio en Kepler): no es automática', () => {
    const r = caminoDeCancelacion(sinFirmar({ folio_solicitud: '0010989', kepler_request_status: 'seen_in_ods' }), yo);
    expect(r).toMatchObject({ puede: false, motivo: 'reabierta' });
  });
  it('lo que cierra el caso va primero: rechazada, aunque no sea tuya', () => {
    expect(caminoDeCancelacion(firmada({ status: 'rechazada' }), otra)).toMatchObject({ puede: false, motivo: 'ya_cerrada' });
  });
  it('capturada en Kepler: no entra (se cancela en Kepler)', () => {
    expect(caminoDeCancelacion(firmada({ origen: 'interno' }), yo)).toMatchObject({ puede: false, motivo: 'no_nacio_en_la_suite' });
  });
  it('de otra persona: no', () => {
    expect(caminoDeCancelacion(sinFirmar(), otra)).toMatchObject({ puede: false, motivo: 'no_es_tuyo' });
  });
  it('ya pedida: no se pide dos veces', () => {
    expect(caminoDeCancelacion(firmada(), yo, true)).toMatchObject({ puede: false, motivo: 'ya_pedida' });
  });
  it('cada negativa trae una frase para la persona, no un código', () => {
    const r = caminoDeCancelacion(firmada({ origen: 'interno' }), yo);
    expect(r.puede).toBe(false);
    if (!r.puede) expect(r.explicacion).toMatch(/Kepler/);
  });
  it('PRUEBA NEGATIVA: si «sin documento» ignorara el folio, la reabierta se cancelaría sola', () => {
    const reabierta = sinFirmar({ folio_solicitud: '0010989', kepler_request_status: 'seen_in_ods' });
    expect(sinDocumentoEnKepler(reabierta)).toBe(false);
    expect(sinDocumentoEnKepler({ ...reabierta, folio_solicitud: null, kepler_request_status: 'pending' })).toBe(true);
  });
});

describe('[PGP.122.23] lo que hace autorizar', () => {
  it('escrita en Kepler y sin gasto de la Suite: se cancela en Kepler con su folio', () => {
    expect(planDeCancelacion(firmada())).toEqual({ accion: 'cancelar_en_kepler', folio: '0010989' });
    expect(planDeCancelacion(firmada({ kepler_request_status: 'written' }))).toEqual({ accion: 'cancelar_en_kepler', folio: '0010989' });
  });
  it('con el gasto X-A-10 vivo que escribió la Suite: no se intenta, y dice qué hacer', () => {
    const p = planDeCancelacion(firmada({ kepler_expense_status: 'seen_in_ods', kepler_expense_folio: '0010009' }));
    expect(p).toMatchObject({ accion: 'gasto_vivo', folio: '0010009' });
    if (p.accion === 'gasto_vivo') {
      expect(p.explicacion).toMatch(/cancela primero el gasto en Kepler/);
      // Vocabulario de pantalla: lo que la app no hace se dice con qué hacer ahora, nunca «todavía no».
      expect(p.explicacion).not.toMatch(/todavía|por ahora/i);
    }
  });
  it('quien PIDE la cancelación de una con comprobación viva lo sabe antes de pedirla; sin gasto vivo, nada', () => {
    expect(avisoAlPedirCancelacion(firmada({ kepler_expense_status: 'seen_in_ods', kepler_expense_folio: '0010009' })))
      .toBe('Ya tiene su comprobación 0010009 en Kepler: quien autorice tendrá que cancelarla primero en Kepler.');
    expect(avisoAlPedirCancelacion(firmada())).toBeNull();
    expect(avisoAlPedirCancelacion(sinFirmar())).toBeNull();
  });
  it('con su gasto cancelado: sí se intenta (el candado de Kepler vivo decide)', () => {
    expect(planDeCancelacion(firmada({ kepler_expense_status: 'cancelled', kepler_expense_folio: '0010009' })).accion).toBe('cancelar_en_kepler');
  });
  it.each(['pending', 'retry', 'stuck', 'rejected_by_kepler'])('firmada que Kepler nunca recibió (%s): sólo en la Suite', (krs) => {
    expect(planDeCancelacion(firmada({ folio_solicitud: null, kepler_request_status: krs }))).toEqual({ accion: 'solo_en_la_suite' });
  });
  it('sin firmar y sin documento: sólo en la Suite', () => {
    expect(planDeCancelacion(sinFirmar())).toEqual({ accion: 'solo_en_la_suite' });
  });
  it('Kepler ya la canceló: sólo cerrar el vale', () => {
    expect(planDeCancelacion(firmada({ kepler_request_status: 'cancelled' }))).toEqual({ accion: 'cerrar_en_la_suite' });
  });
  it.each(['writing', 'in_doubt'])('⛔ escribiéndose (%s): esperar, nunca a ciegas', (krs) => {
    expect(planDeCancelacion(firmada({ kepler_request_status: krs })).accion).toBe('esperar');
  });
  it('⛔ con folio pero una nota que no se conoce: esperar, no cancelar', () => {
    expect(planDeCancelacion(firmada({ kepler_request_status: 'algo_nuevo' })).accion).toBe('esperar');
  });
  it('ya rechazada: la petición se da por resuelta', () => {
    expect(planDeCancelacion(firmada({ status: 'rechazada' }))).toEqual({ accion: 'ya_cerrada' });
  });
  it('PRUEBA NEGATIVA: una solicitud con folio en Kepler nunca cae en «sólo en la Suite»', () => {
    for (const krs of ['pending', 'retry', 'stuck', 'rejected_by_kepler', null]) {
      expect(planDeCancelacion(firmada({ kepler_request_status: krs })).accion).not.toBe('solo_en_la_suite');
    }
  });
});

describe('[PGP.122.23] quién decide y el motivo', () => {
  it('quien pidió el gasto no autoriza su propia cancelación', () => {
    expect(puedeDecidirCancelacion('Ana Pérez', yo).puede).toBe(false);
    expect(puedeDecidirCancelacion('Ana Pérez', otra).puede).toBe(true);
  });
  it(`el motivo pide al menos ${CANCELACION_MOTIVO_MIN} caracteres, sin contar espacios de sobra`, () => {
    expect(motivoDeCancelacion('   ya   no   ').ok).toBe(false);
    expect(motivoDeCancelacion('El proveedor ya no surtió')).toEqual({ ok: true, motivo: 'El proveedor ya no surtió' });
    expect(motivoDeCancelacion(undefined).ok).toBe(false);
  });
  it('un motivo larguísimo se corta, no se rechaza', () => {
    const r = motivoDeCancelacion('x'.repeat(CANCELACION_MOTIVO_MAX + 50));
    expect(r.ok && r.motivo.length).toBe(CANCELACION_MOTIVO_MAX);
  });
});

describe('[PGP.122.23] la cancelada se reconoce por el inicio de su motivo', () => {
  it('los cinco inicios son cancelación; un rechazo de quien firma no', () => {
    for (const p of [CANCELADA_POR_QUIEN_LA_PIDIO, CANCELADA_EN_KEPLER_DESDE_LA_SUITE, CANCELADA_ANTES_DE_KEPLER, CANCELADA_YA_EN_KEPLER, CANCELADA_POR_QUIEN_AUTORIZA]) {
      expect(esMotivoDeCancelacion(`${p}: ya no va`)).toBe(true);
    }
    expect(PREFIJOS_DE_CANCELACION).toHaveLength(5);
    expect(esMotivoDeCancelacion('Falta la factura')).toBe(false);
    expect(esMotivoDeCancelacion(null)).toBe(false);
  });
  it('sin los dos puntos no cuenta (un motivo que sólo MENCIONA la cancelación no es una)', () => {
    expect(esMotivoDeCancelacion(`${CANCELADA_POR_QUIEN_LA_PIDIO} pero luego no`)).toBe(false);
    expect(esMotivoDeCancelacion(`Rechazo: ${CANCELADA_POR_QUIEN_LA_PIDIO}: x`)).toBe(false);
  });
  it('el motivo se muestra sin el inicio fijo; uno sin inicio, tal cual', () => {
    expect(motivoSinPrefijo(`${CANCELADA_EN_KEPLER_DESDE_LA_SUITE}: duplicada`)).toBe('duplicada');
    expect(motivoSinPrefijo('Falta la factura')).toBe('Falta la factura');
  });
  it('el filtro SQL lleva los cinco inicios, anclado al principio y con los dos puntos', () => {
    const sql = sqlEsCancelada('p.motivo_rechazo');
    expect(sql.startsWith("(coalesce(p.motivo_rechazo, '') ~ '^(")).toBe(true);
    expect(sql.endsWith("):')")).toBe(true);
    for (const p of PREFIJOS_DE_CANCELACION) expect(sql).toContain(p);
  });
  it('las comillas del filtro SQL cierran (número par)', () => {
    expect(sqlEsCancelada("x").split("'").length % 2).toBe(1);
  });
});

describe('[PGP.122.23] DS76: quien autoriza la cancela desde el vale, en Aprobación', () => {
  it('sin firmar y sin Kepler: puede, y se cierra aquí (firmada = false)', () => {
    expect(cancelacionDesdeAprobacion(sinFirmar(), otra)).toEqual({ puede: true, firmada: false });
  });
  it.each(['aprobada', 'revision', 'validada'])('firmada (%s): puede, en el acto (firmada = true)', (status) => {
    expect(cancelacionDesdeAprobacion(firmada({ status }), otra)).toEqual({ puede: true, firmada: true });
  });
  it('⛔ la propia no: quien la pidió va a «Mis gastos» (y la firmada propia la autoriza otra persona)', () => {
    const v = cancelacionDesdeAprobacion(sinFirmar(), yo);
    expect(v.puede).toBe(false);
    expect(v.puede === false && v.motivo).toBe('es_tuya');
    expect(v.puede === false && v.explicacion).toMatch(/Mis gastos/);
    // La firmada propia tampoco, aunque entre con otro usuario: el nombre completo la delata.
    expect(cancelacionDesdeAprobacion(firmada(), { username: 'otro_usuario', full_name: 'Ana Pérez' }).puede).toBe(false);
  });
  it('la capturada en Kepler no (tiene su «Cancelar en Kepler…»), la cerrada tampoco', () => {
    expect(cancelacionDesdeAprobacion(sinFirmar({ origen: 'kepler' }), otra)).toMatchObject({ puede: false, motivo: 'no_nacio_en_la_suite' });
    expect(cancelacionDesdeAprobacion(firmada({ status: 'rechazada' }), otra)).toMatchObject({ puede: false, motivo: 'ya_cerrada' });
    expect(cancelacionDesdeAprobacion(null, otra)).toMatchObject({ puede: false, motivo: 'ya_cerrada' });
  });
  it('la reabierta (espera firma pero ya está en Kepler) no: no es «sin firmar»', () => {
    expect(cancelacionDesdeAprobacion(firmada({ status: 'recibida' }), otra)).toMatchObject({ puede: false, motivo: 'reabierta' });
  });
  it('lo que cierra el caso va primero: la propia ya rechazada dice «cerrada», no «es tuya»', () => {
    expect(cancelacionDesdeAprobacion(firmada({ status: 'rechazada' }), yo)).toMatchObject({ motivo: 'ya_cerrada' });
  });
  it('PRUEBA NEGATIVA: si la regla no mirara quién pidió el gasto, la propia pasaría (la comprobación de arriba sí mira)', () => {
    const sinMirarDueno = (v: ValeParaCancelar) => cancelacionDesdeAprobacion({ ...v, created_by: null }, yo);
    expect(sinMirarDueno(sinFirmar()).puede).toBe(true);
    expect(cancelacionDesdeAprobacion(sinFirmar(), yo).puede).toBe(false);
  });
});
