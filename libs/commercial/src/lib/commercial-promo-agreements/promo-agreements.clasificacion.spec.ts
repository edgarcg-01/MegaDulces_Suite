/**
 * `[PAM.1.1]` R1.2 — Las reglas de la clasificación del acuerdo. Los casos salen de la ficha R1.2
 * (sección «Pruebas · Dominio»), armados a mano: el valor esperado no lo dicta el código.
 */
import {
  revisarClasificacion,
  revisarClasificar,
  revisarClasificadoParaAutorizar,
  cambioLaClasificacion,
  normalizarMedios,
  type ClasificacionDto,
  type ContextoClasificacion,
  type ClasificacionRevisada,
} from './promo-agreements.clasificacion';

const CAMP = 'c0000000-0000-0000-0000-000000000001';
const ACT = 'a0000000-0000-0000-0000-000000000001';
const MOT = 'b0000000-0000-0000-0000-000000000001';
const M1 = 'd0000000-0000-0000-0000-000000000001';
const M2 = 'd0000000-0000-0000-0000-000000000002';

/** El contexto «todo existe y está activo»; cada caso le cambia una pieza. */
const ctx = (cambios: Partial<ContextoClasificacion> = {}): ContextoClasificacion => ({
  modo: 'alta',
  campana: { id: CAMP, status: 'activa' },
  actividad: { id: ACT, active: true, moves_default: 'pull' },
  motivo: { id: MOT, active: true },
  medios: [{ id: M1, active: true }, { id: M2, active: true }],
  actual: null,
  ...cambios,
});

const delPlan: ClasificacionDto = { origin: 'plan_proveedor', activity_id: ACT, media_ids: [M1] };

const codigo = (r: { ok: boolean; codigo?: string }): string | undefined => (r.ok ? undefined : r.codigo);

describe('[PAM.1.1] revisarClasificacion — de dónde nace', () => {
  it('sin «nace de», frena', () => {
    expect(codigo(revisarClasificacion({ ...delPlan, origin: null }, ctx()))).toBe('sin_origen');
    expect(codigo(revisarClasificacion({ ...delPlan, origin: 'otra' as never }, ctx()))).toBe('sin_origen');
    expect(codigo(revisarClasificacion(null, ctx()))).toBe('sin_origen');
  });

  it('nace de una campaña sin campaña, frena', () => {
    expect(codigo(revisarClasificacion({ ...delPlan, origin: 'campana' }, ctx()))).toBe('sin_campana');
  });

  it('nace de una campaña con su campaña, pasa y la guarda', () => {
    const r = revisarClasificacion({ ...delPlan, origin: 'campana', campaign_id: CAMP }, ctx());
    expect(r).toEqual({
      ok: true,
      valor: {
        origin: 'campana', campaign_id: CAMP, opportunity_reason_id: null, opportunity_note: null,
        activity_id: ACT, moves: 'pull', media_ids: [M1], media_none: false,
      },
    });
  });

  it('del plan del proveedor, la campaña es opcional (un acuerdo del plan puede correr en el Tianguis)', () => {
    expect(revisarClasificacion(delPlan, ctx()).ok).toBe(true);
    expect(revisarClasificacion({ ...delPlan, campaign_id: CAMP }, ctx()).ok).toBe(true);
  });

  it('una campaña que no existe para este tenant (o es de otro), frena', () => {
    expect(codigo(revisarClasificacion({ ...delPlan, origin: 'campana', campaign_id: CAMP }, ctx({ campana: null })))).toBe('campana_no_existe');
  });

  it('campaña cerrada: en el alta frena; en «Clasificar» pasa', () => {
    const dto = { ...delPlan, origin: 'campana' as const, campaign_id: CAMP };
    const cerrada = { campana: { id: CAMP, status: 'cerrada' } };
    expect(codigo(revisarClasificacion(dto, ctx(cerrada)))).toBe('campana_cerrada');
    expect(revisarClasificacion(dto, ctx({ ...cerrada, modo: 'clasificar' })).ok).toBe(true);
  });

  it('al corregir un borrador, la campaña que ya tenía se conserva aunque se haya cerrado', () => {
    const dto = { ...delPlan, origin: 'campana' as const, campaign_id: CAMP };
    const r = revisarClasificacion(dto, ctx({
      campana: { id: CAMP, status: 'cerrada' },
      actual: { campaign_id: CAMP, activity_id: ACT, opportunity_reason_id: null, media_ids: [M1] },
    }));
    expect(r.ok).toBe(true);
  });
});

describe('[PAM.1.1] revisarClasificacion — oportunidad', () => {
  const oportunidad: ClasificacionDto = { ...delPlan, origin: 'oportunidad', opportunity_reason_id: MOT };

  it('oportunidad sin motivo, frena', () => {
    expect(codigo(revisarClasificacion({ ...oportunidad, opportunity_reason_id: null }, ctx()))).toBe('sin_motivo');
  });

  it('oportunidad con campaña, frena', () => {
    expect(codigo(revisarClasificacion({ ...oportunidad, campaign_id: CAMP }, ctx()))).toBe('campana_en_oportunidad');
  });

  it('oportunidad con motivo y nota, pasa', () => {
    const r = revisarClasificacion({ ...oportunidad, opportunity_note: '  sobra en el CEDIS ' }, ctx());
    expect(r.ok && r.valor.opportunity_note).toBe('sobra en el CEDIS');
    expect(r.ok && r.valor.opportunity_reason_id).toBe(MOT);
  });

  it('un motivo que no está en la lista o ya no se usa, frena', () => {
    expect(codigo(revisarClasificacion(oportunidad, ctx({ motivo: null })))).toBe('motivo_no_existe');
    expect(codigo(revisarClasificacion(oportunidad, ctx({ motivo: { id: MOT, active: false } })))).toBe('motivo_inactivo');
  });

  it('motivo o nota sin ser oportunidad, frena', () => {
    expect(codigo(revisarClasificacion({ ...delPlan, opportunity_reason_id: MOT }, ctx()))).toBe('motivo_sin_oportunidad');
    expect(codigo(revisarClasificacion({ ...delPlan, opportunity_note: 'algo' }, ctx()))).toBe('motivo_sin_oportunidad');
  });

  it('la nota cabe en 300 letras', () => {
    expect(revisarClasificacion({ ...oportunidad, opportunity_note: 'x'.repeat(300) }, ctx()).ok).toBe(true);
    expect(codigo(revisarClasificacion({ ...oportunidad, opportunity_note: 'x'.repeat(301) }, ctx()))).toBe('nota_larga');
  });
});

describe('[PAM.1.1] revisarClasificacion — activación y «mueve»', () => {
  it('sin activación, o una que no está en el catálogo, frena', () => {
    expect(codigo(revisarClasificacion({ ...delPlan, activity_id: null }, ctx()))).toBe('sin_activacion');
    expect(codigo(revisarClasificacion(delPlan, ctx({ actividad: null })))).toBe('activacion_no_existe');
  });

  it('activación inactiva, frena; si ya era la del borrador, se conserva', () => {
    const inactiva = { actividad: { id: ACT, active: false, moves_default: 'pull' as const } };
    expect(codigo(revisarClasificacion(delPlan, ctx(inactiva)))).toBe('activacion_inactiva');
    expect(revisarClasificacion(delPlan, ctx({
      ...inactiva,
      actual: { campaign_id: null, activity_id: ACT, opportunity_reason_id: null, media_ids: [M1] },
    })).ok).toBe(true);
  });

  it('el «mueve» sale de la activación', () => {
    const r = revisarClasificacion(delPlan, ctx({ actividad: { id: ACT, active: true, moves_default: 'piso' } }));
    expect(r.ok && r.valor.moves).toBe('piso');
  });

  it('el «mueve» se puede cambiar', () => {
    const r = revisarClasificacion({ ...delPlan, moves: 'push_y_pull' }, ctx());
    expect(r.ok && r.valor.moves).toBe('push_y_pull');
  });

  it('una activación de «cualquiera de las dos vías» lo pide', () => {
    const libre = { actividad: { id: ACT, active: true, moves_default: null } };
    expect(codigo(revisarClasificacion(delPlan, ctx(libre)))).toBe('sin_mueve');
    expect(revisarClasificacion({ ...delPlan, moves: 'push' }, ctx(libre)).ok).toBe(true);
  });

  it('un «mueve» fuera de los cuatro, frena', () => {
    expect(codigo(revisarClasificacion({ ...delPlan, moves: 'lateral' as never }, ctx()))).toBe('mueve_invalido');
  });
});

describe('[PAM.1.1] revisarClasificacion — medios', () => {
  it('medios y «sin medios» a la vez, frena', () => {
    expect(codigo(revisarClasificacion({ ...delPlan, media_none: true }, ctx()))).toBe('medios_y_sin_medios');
  });

  it('ni medios ni «sin medios», frena', () => {
    expect(codigo(revisarClasificacion({ ...delPlan, media_ids: [] }, ctx()))).toBe('sin_medios');
    expect(codigo(revisarClasificacion({ ...delPlan, media_ids: null }, ctx()))).toBe('sin_medios');
  });

  it('«sin medios» solo, pasa sin medios', () => {
    const r = revisarClasificacion({ ...delPlan, media_ids: [], media_none: true }, ctx());
    expect(r.ok && r.valor).toMatchObject({ media_ids: [], media_none: true });
  });

  it('varios medios, sin repetidos', () => {
    const r = revisarClasificacion({ ...delPlan, media_ids: [M2, M1, M2, ' '] }, ctx());
    expect(r.ok && r.valor.media_ids).toEqual([M2, M1]);
  });

  it('un medio que no está en la lista, o que ya no se usa, frena', () => {
    expect(codigo(revisarClasificacion({ ...delPlan, media_ids: [M1, 'otro'] }, ctx()))).toBe('medio_no_existe');
    expect(codigo(revisarClasificacion(delPlan, ctx({ medios: [{ id: M1, active: false }] })))).toBe('medio_inactivo');
  });
});

describe('[PAM.1.1] revisarClasificar — lo de antes de R1.2', () => {
  it('autorizado, vigente, cerrado y no cumplió, pasan', () => {
    for (const status of ['autorizado', 'vigente', 'cerrado', 'no_cumplio'] as const) {
      expect(revisarClasificar({ status, clasificado: false })).toEqual({ ok: true });
    }
  });

  it('ya clasificado, frena (aunque esté vigente)', () => {
    expect(codigo(revisarClasificar({ status: 'vigente', clasificado: true }))).toBe('ya_clasificado');
  });

  it('cancelado, frena; un borrador se clasifica al corregirlo', () => {
    expect(codigo(revisarClasificar({ status: 'cancelado', clasificado: false }))).toBe('estado');
    expect(codigo(revisarClasificar({ status: 'borrador', clasificado: false }))).toBe('estado');
  });
});

describe('[PAM.1.1] revisarClasificadoParaAutorizar', () => {
  it('un borrador sin clasificar no se autoriza', () => {
    expect(codigo(revisarClasificadoParaAutorizar({ origin: null }))).toBe('sin_clasificar');
    expect(codigo(revisarClasificadoParaAutorizar({ origin: '' }))).toBe('sin_clasificar');
  });

  it('uno clasificado, sí', () => {
    expect(revisarClasificadoParaAutorizar({ origin: 'campana' })).toEqual({ ok: true });
  });
});

describe('[PAM.1.1] cambioLaClasificacion — quién y cuándo cambian sólo si cambia la clasificación', () => {
  const base: ClasificacionRevisada = {
    origin: 'plan_proveedor', campaign_id: null, opportunity_reason_id: null, opportunity_note: null,
    activity_id: ACT, moves: 'pull', media_ids: [M1, M2], media_none: false,
  };

  it('sin clasificación antes, cuenta como cambio', () => {
    expect(cambioLaClasificacion(null, base)).toBe(true);
    expect(cambioLaClasificacion({ origin: null as never }, base)).toBe(true);
  });

  it('lo mismo, con los medios en otro orden, no es cambio', () => {
    expect(cambioLaClasificacion({ ...base, media_ids: [M2, M1] }, base)).toBe(false);
  });

  it('otro «mueve», otra campaña, otro medio o «sin medios», sí', () => {
    expect(cambioLaClasificacion({ ...base, moves: 'push' }, base)).toBe(true);
    expect(cambioLaClasificacion({ ...base, campaign_id: CAMP }, base)).toBe(true);
    expect(cambioLaClasificacion({ ...base, media_ids: [M1] }, base)).toBe(true);
    expect(cambioLaClasificacion({ ...base, media_ids: [], media_none: true }, { ...base, media_ids: [], media_none: false })).toBe(true);
  });
});

describe('[PAM.1.1] normalizarMedios', () => {
  it('quita vacíos y repetidos; lo que no es lista da vacío', () => {
    expect(normalizarMedios([M1, '', null, M1, M2])).toEqual([M1, M2]);
    expect(normalizarMedios('x')).toEqual([]);
  });
});
