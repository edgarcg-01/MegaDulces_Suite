/**
 * `[PAM.1.7]` R1.3 — A qué plan y renglón va un acuerdo. Los casos salen de la ficha R1.3 («A qué plan y
 * renglón va un acuerdo» y «Pruebas · Dominio»), armados a mano.
 */
import {
  revisarLiga,
  revisarLigarAlPlan,
  revisarCorregirLiga,
  type AcuerdoParaLiga,
  type AcuerdoLigado,
  type ContextoLiga,
  type ModoLiga,
  type RenglonParaLiga,
} from './supplier-plans.liga';

const P1 = 'f0000000-0000-0000-0000-000000000001';
const P2 = 'f0000000-0000-0000-0000-000000000002';
const PLAN = '20000000-0000-0000-0000-000000000001';
const R = '10000000-0000-0000-0000-000000000001';
const OTRO = '10000000-0000-0000-0000-000000000002';

/** El renglón de marzo del plan 2027 comprometido de P1; cada caso le cambia una pieza. */
const renglon = (cambios: Partial<RenglonParaLiga> = {}): RenglonParaLiga => ({
  id: R,
  status: 'activo',
  month: '2027-03-01',
  plan_id: PLAN,
  plan_year: 2027,
  plan_status: 'comprometido',
  supplier_id: P1,
  ...cambios,
});

const acuerdo = (cambios: Partial<AcuerdoParaLiga> = {}): AcuerdoParaLiga => ({
  origin: 'plan_proveedor',
  supplier_id: P1,
  vigencia_desde: '2027-03-10',
  supplier_plan_line_id: R,
  ...cambios,
});

const ctx = (cambios: Partial<ContextoLiga> = {}): ContextoLiga => ({
  modo: 'alta',
  planDelAnio: { id: PLAN, status: 'comprometido' },
  renglon: renglon(),
  ligaActual: null,
  ...cambios,
});

const MODOS: ModoLiga[] = ['alta', 'editar', 'autorizar', 'clasificar'];

const codigo = (r: { ok: boolean; codigo?: string }): string | undefined => (r.ok ? undefined : r.codigo);

describe('[PAM.1.7] revisarLiga — de dónde nace', () => {
  it('sólo un acuerdo del plan va a un renglón', () => {
    expect(codigo(revisarLiga(acuerdo({ origin: 'campana' }), ctx()))).toBe('liga_sin_plan');
    expect(revisarLiga(acuerdo({ origin: 'campana', supplier_plan_line_id: null }), ctx())).toEqual({ ok: true, supplier_plan_line_id: null, avisos: [] });
    expect(revisarLiga(acuerdo({ origin: null, supplier_plan_line_id: null }), ctx())).toEqual({ ok: true, supplier_plan_line_id: null, avisos: [] });
  });

  it('un acuerdo del plan sin proveedor del catálogo frena, en los cuatro caminos (D50)', () => {
    for (const modo of MODOS) {
      expect(codigo(revisarLiga(acuerdo({ supplier_id: null, supplier_plan_line_id: null }), ctx({ modo, planDelAnio: null })))).toBe('sin_proveedor');
    }
  });

  it('sin fecha de inicio no hay a qué plan ir', () => {
    expect(codigo(revisarLiga(acuerdo({ vigencia_desde: null }), ctx()))).toBe('sin_fecha');
    expect(codigo(revisarLiga(acuerdo({ vigencia_desde: '2027-02-30' }), ctx()))).toBe('sin_fecha');
  });
});

describe('[PAM.1.7] revisarLiga — ¿es obligatoria? (D44)', () => {
  it('con plan comprometido y sin renglón frena: en el alta, la edición, al autorizar y al clasificar', () => {
    for (const modo of MODOS) {
      expect(codigo(revisarLiga(acuerdo({ supplier_plan_line_id: null }), ctx({ modo })))).toBe('sin_renglon');
    }
  });

  it('con el plan en borrador o sin plan queda «del plan, sin renglón», con aviso', () => {
    const borrador = revisarLiga(acuerdo({ supplier_plan_line_id: null }), ctx({ planDelAnio: { id: PLAN, status: 'borrador' } }));
    expect(borrador).toMatchObject({ ok: true, supplier_plan_line_id: null, avisos: [{ codigo: 'del_plan_sin_renglon' }] });
    expect(borrador.ok && borrador.avisos[0].mensaje).toMatch(/borrador/);
    const sinPlan = revisarLiga(acuerdo({ supplier_plan_line_id: null }), ctx({ planDelAnio: null }));
    expect(sinPlan.ok && sinPlan.avisos[0].mensaje).toMatch(/no tiene plan 2027/);
  });
});

describe('[PAM.1.7] revisarLiga — el renglón', () => {
  it('un renglón del mismo proveedor y año, activo y de un plan comprometido, pasa sin avisos', () => {
    expect(revisarLiga(acuerdo(), ctx())).toEqual({ ok: true, supplier_plan_line_id: R, avisos: [] });
  });

  it('de otro proveedor, de otro año, que no existe o cancelado, frena', () => {
    expect(codigo(revisarLiga(acuerdo(), ctx({ renglon: renglon({ supplier_id: P2 }) })))).toBe('renglon_otro_proveedor');
    expect(codigo(revisarLiga(acuerdo(), ctx({ renglon: renglon({ plan_year: 2026, month: '2026-03-01' }) })))).toBe('renglon_otro_anio');
    expect(codigo(revisarLiga(acuerdo(), ctx({ renglon: null })))).toBe('renglon_no_existe');
    expect(codigo(revisarLiga(acuerdo(), ctx({ renglon: renglon({ id: OTRO }) })))).toBe('renglon_no_existe');
    expect(codigo(revisarLiga(acuerdo(), ctx({ renglon: renglon({ status: 'cancelado' }) })))).toBe('renglon_cancelado');
  });

  it('de un plan en borrador o cancelado, frena; de un plan cerrado, pasa', () => {
    expect(codigo(revisarLiga(acuerdo(), ctx({ renglon: renglon({ plan_status: 'borrador' }) })))).toBe('plan_sin_comprometer');
    expect(codigo(revisarLiga(acuerdo(), ctx({ renglon: renglon({ plan_status: 'cancelado' }) })))).toBe('plan_sin_comprometer');
    expect(revisarLiga(acuerdo(), ctx({ renglon: renglon({ plan_status: 'cerrado' }) })).ok).toBe(true);
  });

  it('al editar, la liga que ya estaba se conserva aunque el renglón se haya cancelado; al autorizar, no', () => {
    const cancelado = renglon({ status: 'cancelado' });
    expect(revisarLiga(acuerdo(), ctx({ modo: 'editar', ligaActual: R, renglon: cancelado })).ok).toBe(true);
    expect(codigo(revisarLiga(acuerdo(), ctx({ modo: 'autorizar', ligaActual: R, renglon: cancelado })))).toBe('renglon_cancelado');
    expect(codigo(revisarLiga(acuerdo(), ctx({ modo: 'editar', ligaActual: OTRO, renglon: cancelado })))).toBe('renglon_cancelado');
  });

  it('si el mes del renglón no es el del inicio, avisa sin frenar', () => {
    const r = revisarLiga(acuerdo({ vigencia_desde: '2027-05-10' }), ctx());
    expect(r).toMatchObject({ ok: true, supplier_plan_line_id: R, avisos: [{ codigo: 'mes_distinto' }] });
    expect(r.ok && r.avisos[0].mensaje).toBe('El renglón es de marzo de 2027 y el acuerdo empieza en mayo de 2027: cuenta completo en ese renglón.');
  });
});

describe('[PAM.1.7] el año sale de la fecha de inicio, siempre (D45)', () => {
  it('«hasta agotar» desde el 20 de enero de 2028 va al plan 2027', () => {
    const dic = renglon({ month: '2027-12-01' });
    const r = revisarLiga(acuerdo({ vigencia_desde: '2028-01-20' }), ctx({ renglon: dic }));
    expect(r).toMatchObject({ ok: true, supplier_plan_line_id: R, avisos: [{ codigo: 'mes_distinto' }] });
  });

  it('un acuerdo que empieza el 25 de enero de 2027 y cruza a febrero va al plan 2026, no al 2027', () => {
    expect(codigo(revisarLiga(acuerdo({ vigencia_desde: '2027-01-25' }), ctx()))).toBe('renglon_otro_anio');
    const sinPlan2026 = revisarLiga(acuerdo({ vigencia_desde: '2027-01-25', supplier_plan_line_id: null }), ctx({ planDelAnio: null }));
    expect(sinPlan2026.ok && sinPlan2026.avisos[0].mensaje).toMatch(/no tiene plan 2026/);
  });
});

describe('[PAM.1.7] una edición que deja la liga sin sentido frena', () => {
  const editar = ctx({ modo: 'editar', ligaActual: R });

  it('cambia el proveedor, la fecha a otro año o el origen', () => {
    expect(codigo(revisarLiga(acuerdo({ supplier_id: P2 }), editar))).toBe('renglon_otro_proveedor');
    expect(codigo(revisarLiga(acuerdo({ vigencia_desde: '2028-03-01' }), editar))).toBe('renglon_otro_anio');
    expect(codigo(revisarLiga(acuerdo({ origin: 'oportunidad' }), editar))).toBe('liga_sin_plan');
  });

  it('quita el renglón con el plan comprometido', () => {
    expect(codigo(revisarLiga(acuerdo({ supplier_plan_line_id: null }), editar))).toBe('sin_renglon');
  });
});

/** Un acuerdo del plan, autorizado y sin renglón. */
const ligado = (cambios: Partial<AcuerdoLigado> = {}): AcuerdoLigado => ({
  status: 'autorizado',
  origin: 'plan_proveedor',
  supplier_id: P1,
  vigencia_desde: '2027-03-10',
  supplier_plan_line_id: null,
  ...cambios,
});

describe('[PAM.1.7] ligar al plan un acuerdo que quedó sin renglón', () => {
  it('liga; repetir la misma liga no hace nada; cambiar una liga que existe da 409', () => {
    expect(revisarLigarAlPlan(ligado(), R, renglon())).toEqual({ ok: true, sinCambio: false, avisos: [] });
    expect(revisarLigarAlPlan(ligado({ supplier_plan_line_id: R }), R, renglon())).toEqual({ ok: true, sinCambio: true, avisos: [] });
    expect(codigo(revisarLigarAlPlan(ligado({ supplier_plan_line_id: OTRO }), R, renglon()))).toBe('ya_ligado');
  });

  it('también un acuerdo ya cerrado o «no cumplió»: cuenta en su plan; no uno cancelado', () => {
    expect(revisarLigarAlPlan(ligado({ status: 'cerrado' }), R, renglon()).ok).toBe(true);
    expect(revisarLigarAlPlan(ligado({ status: 'no_cumplio' }), R, renglon()).ok).toBe(true);
    expect(codigo(revisarLigarAlPlan(ligado({ status: 'cancelado' }), R, renglon()))).toBe('estado');
  });

  it('las mismas reglas del renglón', () => {
    expect(codigo(revisarLigarAlPlan(ligado(), null, renglon()))).toBe('sin_renglon');
    expect(codigo(revisarLigarAlPlan(ligado({ origin: 'campana' }), R, renglon()))).toBe('liga_sin_plan');
    expect(codigo(revisarLigarAlPlan(ligado({ supplier_id: null }), R, renglon()))).toBe('sin_proveedor');
    expect(codigo(revisarLigarAlPlan(ligado(), R, renglon({ status: 'cancelado' })))).toBe('renglon_cancelado');
    expect(codigo(revisarLigarAlPlan(ligado(), R, renglon({ plan_status: 'borrador' })))).toBe('plan_sin_comprometer');
    expect(codigo(revisarLigarAlPlan(ligado(), R, renglon({ supplier_id: P2 })))).toBe('renglon_otro_proveedor');
  });
});

describe('[PAM.1.7] corregir la liga (jefatura)', () => {
  const conLiga = ligado({ supplier_plan_line_id: OTRO });

  it('cambia el renglón con motivo; repetirla no hace nada', () => {
    expect(revisarCorregirLiga(conLiga, R, 'Era el de marzo', renglon())).toEqual({ ok: true, sinCambio: false, avisos: [] });
    expect(revisarCorregirLiga(ligado({ supplier_plan_line_id: R }), R, null, renglon())).toEqual({ ok: true, sinCambio: true, avisos: [] });
  });

  it('sin liga, sin motivo o con un motivo largo, frena', () => {
    expect(codigo(revisarCorregirLiga(ligado(), R, 'x', renglon()))).toBe('sin_liga');
    expect(codigo(revisarCorregirLiga(conLiga, R, '  ', renglon()))).toBe('sin_motivo');
    expect(codigo(revisarCorregirLiga(conLiga, R, 'x'.repeat(301), renglon()))).toBe('motivo_largo');
    expect(codigo(revisarCorregirLiga(conLiga, null, 'x', renglon()))).toBe('sin_renglon');
  });

  it('el renglón nuevo cumple las mismas reglas; un acuerdo cancelado no se corrige', () => {
    expect(codigo(revisarCorregirLiga(conLiga, R, 'x', renglon({ supplier_id: P2 })))).toBe('renglon_otro_proveedor');
    expect(codigo(revisarCorregirLiga(conLiga, R, 'x', renglon({ status: 'cancelado' })))).toBe('renglon_cancelado');
    expect(codigo(revisarCorregirLiga(ligado({ status: 'cancelado', supplier_plan_line_id: OTRO }), R, 'x', renglon()))).toBe('estado');
  });
});
