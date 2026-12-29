import { describe, expect, it } from 'vitest';
import type { PlanEnBandeja, RenglonDelPlan } from '@megadulces/contracts';
import {
  anioDelPlanDe,
  avisoDeMes,
  estadoLeido,
  estadoSinLeer,
  etiquetaDeRenglon,
  faltaDelRenglon,
  notaDelRenglon,
  opcionesDeRenglon,
  pideDetalle,
  pideMotivoDeLiga,
  planDelProveedor,
  renglonParaMandar,
  renglonVigente,
  reparoDeLiga,
  textoDeLiga,
  type EstadoDelRenglon,
} from './mkt-liga-plan';

/**
 * `[PAM.1.7]` R1.3 · C3b — Lo puro de la liga del acuerdo a su renglón. Lo esperado está escrito a mano desde la ficha
 * (D44, D45, D50, D51) y desde las frases del servidor (`supplier-plans.liga.ts`), no desde este código.
 */

const PROV = '0b6f3a52-1c1e-4d4e-9a0b-6f5f0c8c1a11';
const OTRO = '7d1e2f30-4a5b-4c6d-8e9f-0a1b2c3d4e5f';

function renglon(p: Partial<RenglonDelPlan> & { id: string; month: string }): RenglonDelPlan {
  return {
    month_label: p.month_label ?? 'Marzo 2027',
    season_id: null,
    season_name: null,
    campaign_id: null,
    campaign_name: null,
    activity_id: 'act-1',
    activity_label: 'Folleto',
    channel: 'todos',
    support_type: 'dinero',
    description: null,
    status: 'activo',
    adjust_reason: null,
    cancel_reason: null,
    cancelled_at: null,
    cancelled_by_username: null,
    ...p,
  };
}

function plan(status: PlanEnBandeja['status'], supplierId = PROV, id = 'plan-1'): PlanEnBandeja {
  return {
    id,
    supplier: { id: supplierId, code: 'PRV001', name: 'Uno' },
    plan_year: 2027,
    status,
    version: 1,
    committed_at: null,
    committed_by_username: null,
    updated_at: null,
    progress: { agreements_signed: 0, agreements_signed_without_amount: 0, agreements_fulfilled: 0, agreements_not_fulfilled: 0, lines_active: 0, signed_pct: null, fulfilled_pct: null } as never,
  };
}

const ELEGIR: EstadoDelRenglon = {
  tipo: 'elegir',
  anio: 2027,
  planId: 'plan-1',
  status: 'comprometido',
  obligatorio: true,
  opciones: [
    { id: 'r-mar', month: '2027-03-01', label: 'Marzo 2027 · Folleto' },
    { id: 'r-abr', month: '2027-04-01', label: 'Abril 2027 · Exhibidor' },
  ],
};

describe('[PAM.1.7] el año del plan sale de la fecha de inicio (D45)', () => {
  it('febrero a diciembre son de su año; enero, del año anterior', () => {
    expect(anioDelPlanDe('2027-02-01')).toBe(2027);
    expect(anioDelPlanDe('2027-12-31')).toBe(2027);
    expect(anioDelPlanDe('2028-01-15')).toBe(2027);
  });
  it('una fecha que no existe o mal escrita no tiene año', () => {
    expect(anioDelPlanDe('2027-02-30')).toBeNull();
    expect(anioDelPlanDe('15/03/2027')).toBeNull();
    expect(anioDelPlanDe('')).toBeNull();
    expect(anioDelPlanDe(null)).toBeNull();
  });
});

describe('[PAM.1.7] los renglones que se pueden elegir', () => {
  it('sólo los activos, por mes, con el mes, la activación y la descripción', () => {
    const o = opcionesDeRenglon({
      lines: [
        renglon({ id: 'R-ABR', month: '2027-04-01', month_label: 'Abril 2027', activity_label: 'Exhibidor', description: '  Cabecera  ' }),
        renglon({ id: 'r-mar', month: '2027-03-01' }),
        renglon({ id: 'r-can', month: '2027-02-01', status: 'cancelado' }),
      ],
    });
    expect(o).toEqual([
      { id: 'r-mar', month: '2027-03-01', label: 'Marzo 2027 · Folleto' },
      { id: 'r-abr', month: '2027-04-01', label: 'Abril 2027 · Exhibidor · Cabecera' },
    ]);
  });
  it('un renglón sin activación lo dice, no queda en blanco', () => {
    expect(etiquetaDeRenglon({ month_label: 'Mayo 2027', activity_label: null, description: null })).toBe('Mayo 2027 · sin activación');
  });
});

describe('[PAM.1.7] el plan del proveedor en la bandeja de su año', () => {
  it('el vigente del proveedor, aunque el id venga en mayúsculas; un cancelado no cuenta', () => {
    const b = { plans: [plan('cancelado', PROV, 'viejo'), plan('comprometido', OTRO, 'otro'), plan('comprometido', PROV, 'bueno')] };
    expect(planDelProveedor(b, PROV.toUpperCase())?.id).toBe('bueno');
    expect(planDelProveedor({ plans: [plan('cancelado')] }, PROV)).toBeNull();
  });
  it('sólo pide el detalle si se va a elegir renglón', () => {
    expect(pideDetalle(null)).toBe(false);
    expect(pideDetalle(plan('borrador'))).toBe(false);
    expect(pideDetalle(plan('comprometido'))).toBe(true);
    expect(pideDetalle(plan('cerrado'))).toBe(true);
  });
});

describe('[PAM.1.7] dónde está la liga', () => {
  it('antes de leer: si no nace del plan no aplica; sin proveedor del catálogo (D50) o sin fecha, se dice', () => {
    expect(estadoSinLeer('campana', PROV, '2027-03-10')).toEqual({ tipo: 'no_aplica' });
    expect(estadoSinLeer('plan_proveedor', null, '2027-03-10')).toEqual({ tipo: 'sin_proveedor' });
    expect(estadoSinLeer('plan_proveedor', '  ', '2027-03-10')).toEqual({ tipo: 'sin_proveedor' });
    expect(estadoSinLeer('plan_proveedor', PROV, null)).toEqual({ tipo: 'sin_fecha' });
    expect(estadoSinLeer('plan_proveedor', PROV, '2028-01-20')).toEqual({ tipo: 'leer', anio: 2027, supplierId: PROV });
  });
  it('leído: sin plan o en borrador queda «del plan, sin renglón» (D44); comprometido obliga; cerrado no', () => {
    expect(estadoLeido(2027, null, null)).toEqual({ tipo: 'sin_plan', anio: 2027 });
    expect(estadoLeido(2027, plan('borrador'), null)).toEqual({ tipo: 'sin_comprometer', anio: 2027, planId: 'plan-1' });
    const det = { lines: [renglon({ id: 'r-mar', month: '2027-03-01' })] };
    expect(estadoLeido(2027, plan('comprometido'), det)).toEqual({
      tipo: 'elegir', anio: 2027, planId: 'plan-1', status: 'comprometido', obligatorio: true,
      opciones: [{ id: 'r-mar', month: '2027-03-01', label: 'Marzo 2027 · Folleto' }],
    });
    expect(estadoLeido(2027, plan('cerrado'), det)).toMatchObject({ tipo: 'elegir', obligatorio: false });
  });
});

describe('[PAM.1.7] lo que falta y lo que se manda', () => {
  it('con plan comprometido, falta el renglón hasta elegir uno de la lista', () => {
    expect(faltaDelRenglon(ELEGIR, null)).toBe('el renglón del plan');
    expect(faltaDelRenglon(ELEGIR, 'r-otro-anio')).toBe('el renglón del plan');
    expect(faltaDelRenglon(ELEGIR, 'R-MAR')).toBeNull();
  });
  it('comprometido sin renglones activos: lo dice, porque no hay qué elegir', () => {
    expect(faltaDelRenglon({ ...ELEGIR, opciones: [] }, null)).toBe('un renglón activo en su plan (la jefatura lo agrega con un ajuste)');
  });
  it('sin proveedor del catálogo falta; mientras lee o si falló, no se manda a ciegas', () => {
    expect(faltaDelRenglon({ tipo: 'sin_proveedor' }, null)).toBe('el proveedor del catálogo (el plan del proveedor sólo admite proveedores de la lista)');
    expect(faltaDelRenglon({ tipo: 'cargando', anio: 2027 }, null)).toBe('que termine de leer el plan del proveedor');
    expect(faltaDelRenglon({ tipo: 'error', anio: 2027, mensaje: 'x' }, null)).toBe('leer el plan del proveedor (Reintentar)');
  });
  it('sin plan, en borrador o cerrado no falta nada', () => {
    expect(faltaDelRenglon({ tipo: 'sin_plan', anio: 2027 }, null)).toBeNull();
    expect(faltaDelRenglon({ tipo: 'sin_comprometer', anio: 2027, planId: 'p' }, null)).toBeNull();
    expect(faltaDelRenglon({ ...ELEGIR, status: 'cerrado', obligatorio: false }, null)).toBeNull();
    expect(faltaDelRenglon({ tipo: 'no_aplica' }, null)).toBeNull();
  });
  it('se manda el renglón en minúsculas sólo si está en la lista; si no, null', () => {
    expect(renglonParaMandar(ELEGIR, 'R-ABR')).toBe('r-abr');
    expect(renglonParaMandar(ELEGIR, 'r-otro')).toBeNull();
    expect(renglonParaMandar({ tipo: 'sin_plan', anio: 2027 }, 'r-mar')).toBeNull();
    expect(renglonParaMandar({ tipo: 'no_aplica' }, 'r-mar')).toBeNull();
    expect(renglonVigente(ELEGIR, null)).toBe(false);
  });
  it('un borrador que ya iba a un renglón pide motivo al cambiarlo o quitarlo; uno sin renglón, no', () => {
    expect(pideMotivoDeLiga('r-mar', 'r-abr')).toBe(true);
    expect(pideMotivoDeLiga('r-mar', null)).toBe(true);
    expect(pideMotivoDeLiga('R-MAR', 'r-mar')).toBe(false);
    expect(pideMotivoDeLiga(null, 'r-abr')).toBe(false);
  });
});

describe('[PAM.1.7] lo que se dice', () => {
  it('el mes distinto avisa con la frase del servidor, sin frenar (D51)', () => {
    expect(avisoDeMes(ELEGIR, 'r-mar', '2027-04-10')).toBe('El renglón es de marzo y el acuerdo empieza en abril: cuenta completo en ese renglón.');
    expect(avisoDeMes(ELEGIR, 'r-mar', '2027-03-28')).toBeNull();
    expect(avisoDeMes(ELEGIR, null, '2027-04-10')).toBeNull();
    expect(avisoDeMes({ tipo: 'sin_plan', anio: 2027 }, 'r-mar', '2027-04-10')).toBeNull();
  });
  it('el expediente dice «A cuenta de su plan», con el mes y la activación', () => {
    expect(textoDeLiga({ plan_year: 2027, month_label: 'Marzo 2027', activity_label: 'Folleto', description: 'Edición 5' }))
      .toBe('A cuenta de su plan 2027 · Marzo 2027 · Folleto · Edición 5');
  });
  it('lo que la liga guardada ya no cumple se dice junto al renglón', () => {
    expect(reparoDeLiga({ plan_status: 'cancelado', line_status: 'activo' })).toBe('Su plan se canceló.');
    expect(reparoDeLiga({ plan_status: 'comprometido', line_status: 'cancelado' })).toBe('Ese renglón se canceló en un ajuste.');
    expect(reparoDeLiga({ plan_status: 'comprometido', line_status: 'activo' })).toBeNull();
  });
  it('sin proveedor del catálogo: en la alta dice qué hacer; en un acuerdo guardado, qué pasa', () => {
    expect(notaDelRenglon({ tipo: 'sin_proveedor' })?.texto).toBe('El plan del proveedor sólo admite proveedores del catálogo: elige el proveedor de la lista.');
    expect(notaDelRenglon({ tipo: 'sin_proveedor' }, true)?.texto).toBe('Este acuerdo se capturó sin proveedor del catálogo: no puede ir al plan del proveedor.');
    expect(notaDelRenglon({ tipo: 'sin_comprometer', anio: 2027, planId: 'p' })).toEqual({
      texto: 'Su plan 2027 sigue en borrador: el acuerdo queda «del plan, sin renglón» hasta que la jefatura lo marque comprometido.',
      falta: false,
    });
    expect(notaDelRenglon(ELEGIR)).toBeNull();
  });
});
