/**
 * `[PAM.1.7]` R1.3 — Las reglas del plan del proveedor y sus renglones. Los casos salen de la ficha R1.3
 * (sección «Pruebas · Dominio»), armados a mano: el valor esperado no lo dicta el código.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  anioDelPlan,
  mesesDelPlan,
  finDelPlan,
  normalizarMes,
  leerPesos,
  centavosANumeric,
  nombreDelMes,
  impideCancelar,
  revisarRenglon,
  revisarCrearPlan,
  revisarGuardarRenglones,
  revisarComprometer,
  revisarAgregarEnAjuste,
  revisarCancelarRenglon,
  revisarCerrarPlan,
  revisarCancelarPlan,
  CANALES,
  TIPOS_DE_APOYO,
  type CatalogosRenglon,
  type PlanEnRegla,
  type RenglonDto,
  type RenglonGuardado,
} from './supplier-plans.reglas';

const PROV = 'f0000000-0000-0000-0000-000000000001';
const ACT = 'a0000000-0000-0000-0000-000000000001';
const ACT_VIEJA = 'a0000000-0000-0000-0000-000000000002';
const TEMP = 'e0000000-0000-0000-0000-000000000001';
const TEMP_VIEJA = 'e0000000-0000-0000-0000-000000000002';
const CAMP = 'c0000000-0000-0000-0000-000000000001';
const CAMP_CERRADA = 'c0000000-0000-0000-0000-000000000002';
const R1 = '10000000-0000-0000-0000-000000000001';
const R2 = '10000000-0000-0000-0000-000000000002';
const LLAVE = '7b1e3c2a-9d4f-4e1a-8b2c-3d4e5f6a7b8c';

const catalogos: CatalogosRenglon = {
  actividades: new Map([[ACT, { active: true }], [ACT_VIEJA, { active: false }]]),
  temporadas: new Map([[TEMP, { active: true }], [TEMP_VIEJA, { active: false }]]),
  campanas: new Map([[CAMP, { status: 'activa' }], [CAMP_CERRADA, { status: 'cerrada' }]]),
};

/** Un renglón de dinero completo del plan 2027; cada caso le cambia una pieza. */
const dinero: RenglonDto = {
  month: '2027-03',
  activity_id: ACT,
  channel: 'punto_venta',
  support_type: 'dinero',
  amount_mxn_before_vat: '16000',
};

const plan = (cambios: Partial<PlanEnRegla> = {}): PlanEnRegla => ({ status: 'borrador', plan_year: 2027, version: 3, ...cambios });

const codigo = (r: { ok: boolean; codigo?: string }): string | undefined => (r.ok ? undefined : r.codigo);

describe('[PAM.1.7] el año del plan va de febrero a enero (D45)', () => {
  it('febrero a diciembre son del mismo año; enero, del año anterior', () => {
    expect(anioDelPlan('2027-02-01')).toBe(2027);
    expect(anioDelPlan('2027-12-31')).toBe(2027);
    expect(anioDelPlan('2028-01-31')).toBe(2027);
    expect(anioDelPlan('2027-01-31')).toBe(2026);
    expect(anioDelPlan('2024-02-29')).toBe(2024);
  });

  it('lo que no es una fecha que exista no tiene año', () => {
    expect(anioDelPlan('2023-02-29')).toBeNull();
    expect(anioDelPlan('2027-13-01')).toBeNull();
    expect(anioDelPlan('2027-2-1')).toBeNull();
    expect(anioDelPlan('')).toBeNull();
    expect(anioDelPlan(null)).toBeNull();
  });

  it('los doce meses del plan 2027 y el día en que termina', () => {
    expect(mesesDelPlan(2027)).toEqual([
      '2027-02-01', '2027-03-01', '2027-04-01', '2027-05-01', '2027-06-01', '2027-07-01',
      '2027-08-01', '2027-09-01', '2027-10-01', '2027-11-01', '2027-12-01', '2028-01-01',
    ]);
    expect(finDelPlan(2027)).toBe('2028-02-01');
  });

  it('el mes se guarda en su día 1; el día que llega se ignora si existe', () => {
    expect(normalizarMes('2027-03')).toBe('2027-03-01');
    expect(normalizarMes('2027-03-15')).toBe('2027-03-01');
    expect(normalizarMes('2027-02-30')).toBeNull();
    expect(normalizarMes('marzo')).toBeNull();
    expect(nombreDelMes('2028-01-01')).toBe('enero de 2028');
  });
});

describe('[PAM.1.7] el valor en pesos: centavos enteros, tolerante con la forma, nunca adivina', () => {
  it('lee lo que manda la pantalla', () => {
    expect(leerPesos('12500.00')).toBe(1_250_000n);
    expect(leerPesos('$12,500.5')).toBe(1_250_050n);
    expect(leerPesos(' 1,250,000 ')).toBe(125_000_000n);
    expect(leerPesos(12500.5)).toBe(1_250_050n);
    expect(leerPesos('-5')).toBe(-500n);
  });

  it('no adivina: una coma que no separa miles, tres decimales, notación científica o un float sucio', () => {
    expect(leerPesos('1,25')).toBeNull();
    expect(leerPesos('12.345')).toBeNull();
    expect(leerPesos('1e3')).toBeNull();
    expect(leerPesos(0.1 + 0.2)).toBeNull();
    expect(leerPesos(Number.NaN)).toBeNull();
    expect(leerPesos(null)).toBeNull();
    expect(leerPesos(true)).toBeNull();
  });

  it('se guarda como lo pide numeric(14,2)', () => {
    expect(centavosANumeric(1_250_050n)).toBe('12500.50');
    expect(centavosANumeric(5n)).toBe('0.05');
    expect(centavosANumeric(0n)).toBe('0.00');
  });
});

describe('[PAM.1.7] revisarRenglon', () => {
  it('un renglón de dinero completo pasa y queda listo para guardarse', () => {
    expect(revisarRenglon(dinero, 2027, catalogos)).toEqual({
      ok: true,
      valor: {
        id: null, month: '2027-03-01', season_id: null, campaign_id: null, activity_id: ACT,
        channel: 'punto_venta', support_type: 'dinero', description: null,
        centavos: 1_600_000n, amount_mxn_before_vat: '16000.00',
      },
    });
  });

  it('sin valor, en cero o negativo, frena', () => {
    expect(codigo(revisarRenglon({ ...dinero, amount_mxn_before_vat: null }, 2027, catalogos))).toBe('sin_valor');
    expect(codigo(revisarRenglon({ ...dinero, amount_mxn_before_vat: '  ' }, 2027, catalogos))).toBe('sin_valor');
    expect(codigo(revisarRenglon({ ...dinero, amount_mxn_before_vat: '0' }, 2027, catalogos))).toBe('valor_no_positivo');
    expect(codigo(revisarRenglon({ ...dinero, amount_mxn_before_vat: '-100' }, 2027, catalogos))).toBe('valor_no_positivo');
    expect(codigo(revisarRenglon({ ...dinero, amount_mxn_before_vat: 'mil' }, 2027, catalogos))).toBe('valor_invalido');
    expect(codigo(revisarRenglon({ ...dinero, amount_mxn_before_vat: '12.345' }, 2027, catalogos))).toBe('valor_invalido');
  });

  it('el valor cabe en numeric(14,2): doce enteros', () => {
    expect(codigo(revisarRenglon({ ...dinero, amount_mxn_before_vat: '1000000000000' }, 2027, catalogos))).toBe('valor_muy_grande');
    expect(revisarRenglon({ ...dinero, amount_mxn_before_vat: '999999999999.99' }, 2027, catalogos).ok).toBe(true);
  });

  it('un mes fuera del año del plan frena: enero de 2027 es del plan 2026', () => {
    expect(codigo(revisarRenglon({ ...dinero, month: '2027-01' }, 2027, catalogos))).toBe('mes_fuera_del_anio');
    expect(codigo(revisarRenglon({ ...dinero, month: '2028-02' }, 2027, catalogos))).toBe('mes_fuera_del_anio');
    expect(codigo(revisarRenglon({ ...dinero, month: null }, 2027, catalogos))).toBe('sin_mes');
    expect(revisarRenglon({ ...dinero, month: '2028-01' }, 2027, catalogos).ok).toBe(true);
    expect(revisarRenglon({ ...dinero, month: '2027-02-01' }, 2027, catalogos).ok).toBe(true);
  });

  it('temporada o campaña, no las dos; las dos son opcionales', () => {
    expect(codigo(revisarRenglon({ ...dinero, season_id: TEMP, campaign_id: CAMP }, 2027, catalogos))).toBe('temporada_y_campana');
    expect(revisarRenglon({ ...dinero, season_id: TEMP }, 2027, catalogos).ok).toBe(true);
    expect(revisarRenglon({ ...dinero, campaign_id: CAMP }, 2027, catalogos).ok).toBe(true);
  });

  it('lo que no existe frena; lo que ya no se usa frena en uno nuevo y se conserva en uno guardado', () => {
    const otra = 'ffffffff-0000-0000-0000-000000000009';
    expect(codigo(revisarRenglon({ ...dinero, season_id: otra }, 2027, catalogos))).toBe('temporada_no_existe');
    expect(codigo(revisarRenglon({ ...dinero, campaign_id: otra }, 2027, catalogos))).toBe('campana_no_existe');
    expect(codigo(revisarRenglon({ ...dinero, activity_id: otra }, 2027, catalogos))).toBe('activacion_no_existe');
    expect(codigo(revisarRenglon({ ...dinero, activity_id: null }, 2027, catalogos))).toBe('sin_activacion');

    expect(codigo(revisarRenglon({ ...dinero, season_id: TEMP_VIEJA }, 2027, catalogos))).toBe('temporada_inactiva');
    expect(codigo(revisarRenglon({ ...dinero, campaign_id: CAMP_CERRADA }, 2027, catalogos))).toBe('campana_cerrada');
    expect(codigo(revisarRenglon({ ...dinero, activity_id: ACT_VIEJA }, 2027, catalogos))).toBe('activacion_inactiva');

    const guardado: RenglonGuardado = { activity_id: ACT_VIEJA, season_id: TEMP_VIEJA, campaign_id: null };
    expect(revisarRenglon({ ...dinero, activity_id: ACT_VIEJA, season_id: TEMP_VIEJA }, 2027, catalogos, guardado).ok).toBe(true);
    expect(revisarRenglon({ ...dinero, campaign_id: CAMP_CERRADA }, 2027, catalogos, { ...guardado, season_id: null, campaign_id: CAMP_CERRADA, activity_id: ACT }).ok).toBe(true);
  });

  it('canal y tipo de apoyo de la lista', () => {
    expect(codigo(revisarRenglon({ ...dinero, channel: 'tienda' }, 2027, catalogos))).toBe('canal_invalido');
    expect(codigo(revisarRenglon({ ...dinero, support_type: 'otro' }, 2027, catalogos))).toBe('apoyo_invalido');
  });

  it('producto y promocional se describen (D43); dinero no hace falta', () => {
    expect(codigo(revisarRenglon({ ...dinero, support_type: 'producto' }, 2027, catalogos))).toBe('sin_descripcion');
    expect(codigo(revisarRenglon({ ...dinero, support_type: 'promocional', description: '   ' }, 2027, catalogos))).toBe('sin_descripcion');
    const r = revisarRenglon({ ...dinero, support_type: 'producto', description: '  Paletas para degustación  ' }, 2027, catalogos);
    expect(r.ok && r.valor.description).toBe('Paletas para degustación');
    expect(codigo(revisarRenglon({ ...dinero, description: 'x'.repeat(301) }, 2027, catalogos))).toBe('descripcion_larga');
    expect(revisarRenglon({ ...dinero, description: 'x'.repeat(300) }, 2027, catalogos).ok).toBe(true);
  });
});

describe('[PAM.1.7] el plan', () => {
  it('se abre con un proveedor del catálogo y un año que la base acepta', () => {
    expect(revisarCrearPlan({ supplier_id: PROV, plan_year: 2027 })).toEqual({ ok: true });
    expect(codigo(revisarCrearPlan({ supplier_id: 'CD012', plan_year: 2027 }))).toBe('sin_proveedor');
    expect(codigo(revisarCrearPlan({ supplier_id: PROV, plan_year: 2019 }))).toBe('anio_invalido');
    expect(codigo(revisarCrearPlan({ supplier_id: PROV, plan_year: 2027.5 }))).toBe('anio_invalido');
    expect(codigo(revisarCrearPlan({ supplier_id: PROV, plan_year: '2027' }))).toBe('anio_invalido');
  });

  describe('guardar el borrador', () => {
    const ctx = { catalogos, guardados: new Map<string, RenglonGuardado>([[R1, { activity_id: ACT, season_id: null, campaign_id: null }]]) };

    it('sólo en borrador: un renglón comprometido no se edita', () => {
      expect(codigo(revisarGuardarRenglones(plan({ status: 'comprometido' }), 3, [dinero], ctx))).toBe('estado');
      expect(codigo(revisarGuardarRenglones(plan({ status: 'cerrado' }), 99, [dinero], ctx))).toBe('estado');
    });

    it('si otra persona guardó antes, pide recargar', () => {
      const r = revisarGuardarRenglones(plan(), 2, [dinero], ctx);
      expect(codigo(r)).toBe('version');
      expect(r.ok ? '' : r.motivo).toMatch(/recarga/);
    });

    it('agrega, cambia y quita: guarda la lista entera, también vacía', () => {
      const r = revisarGuardarRenglones(plan(), 3, [{ ...dinero, id: R1 }, { ...dinero, month: '2027-05' }], ctx);
      expect(r.ok && r.valor.map((x) => [x.id, x.month])).toEqual([[R1, '2027-03-01'], [null, '2027-05-01']]);
      expect(revisarGuardarRenglones(plan(), 3, [], ctx)).toEqual({ ok: true, valor: [] });
    });

    it('un renglón de otro plan, repetido o con error frena, y dice cuál', () => {
      expect(codigo(revisarGuardarRenglones(plan(), 3, [{ ...dinero, id: R2 }], ctx))).toBe('renglon_no_es_del_plan');
      expect(codigo(revisarGuardarRenglones(plan(), 3, [{ ...dinero, id: R1 }, { ...dinero, id: R1 }], ctx))).toBe('renglon_repetido');
      const r = revisarGuardarRenglones(plan(), 3, [dinero, { ...dinero, amount_mxn_before_vat: '0' }], ctx);
      expect(r).toMatchObject({ ok: false, codigo: 'valor_no_positivo', indice: 1 });
      expect(r.ok ? '' : r.motivo).toMatch(/^Renglón 2: /);
      expect(codigo(revisarGuardarRenglones(plan(), 3, 'no', ctx))).toBe('renglones_invalidos');
    });
  });

  describe('marcar comprometido (D48)', () => {
    it('sin renglones o sin la evidencia del proveedor, frena', () => {
      expect(codigo(revisarComprometer(plan(), { renglones_activos: 0, evidencias_aceptacion: 1 }))).toBe('sin_renglones');
      expect(codigo(revisarComprometer(plan(), { renglones_activos: 3, evidencias_aceptacion: 0 }))).toBe('sin_evidencia');
    });

    it('con renglones y evidencia pasa; si ya estaba comprometido no cambia quién ni cuándo', () => {
      expect(revisarComprometer(plan(), { renglones_activos: 3, evidencias_aceptacion: 1 })).toEqual({ ok: true, yaEstaba: false });
      expect(revisarComprometer(plan({ status: 'comprometido' }), { renglones_activos: 0, evidencias_aceptacion: 0 })).toEqual({ ok: true, yaEstaba: true });
    });

    it('un plan cerrado o cancelado ya no se compromete', () => {
      expect(codigo(revisarComprometer(plan({ status: 'cerrado' }), { renglones_activos: 3, evidencias_aceptacion: 1 }))).toBe('estado');
      expect(codigo(revisarComprometer(plan({ status: 'cancelado' }), { renglones_activos: 3, evidencias_aceptacion: 1 }))).toBe('estado');
    });
  });

  describe('ajustar un plan comprometido (D47, D52)', () => {
    const comprometido = plan({ status: 'comprometido' });

    it('agregar un renglón pide motivo y llave; la evidencia es opcional', () => {
      const r = revisarAgregarEnAjuste(comprometido, { renglon: { ...dinero, id: R1 }, adjust_reason: '  Feria de julio  ', idempotency_key: LLAVE.toUpperCase() }, catalogos);
      expect(r).toMatchObject({ ok: true, valor: { id: null, adjust_reason: 'Feria de julio', idempotency_key: LLAVE, centavos: 1_600_000n } });
      expect(codigo(revisarAgregarEnAjuste(comprometido, { renglon: dinero, idempotency_key: LLAVE }, catalogos))).toBe('sin_motivo');
      expect(codigo(revisarAgregarEnAjuste(comprometido, { renglon: dinero, adjust_reason: 'x'.repeat(301), idempotency_key: LLAVE }, catalogos))).toBe('motivo_largo');
      expect(codigo(revisarAgregarEnAjuste(comprometido, { renglon: dinero, adjust_reason: 'Feria' }, catalogos))).toBe('sin_llave');
      expect(codigo(revisarAgregarEnAjuste(comprometido, { renglon: dinero, adjust_reason: 'Feria', idempotency_key: 'abc' }, catalogos))).toBe('sin_llave');
      expect(codigo(revisarAgregarEnAjuste(comprometido, { renglon: { ...dinero, month: '2027-01' }, adjust_reason: 'Feria', idempotency_key: LLAVE }, catalogos))).toBe('mes_fuera_del_anio');
    });

    it('sólo en un plan comprometido', () => {
      for (const status of ['borrador', 'cerrado', 'cancelado'] as const) {
        expect(codigo(revisarAgregarEnAjuste(plan({ status }), { renglon: dinero, adjust_reason: 'Feria', idempotency_key: LLAVE }, catalogos))).toBe('estado');
      }
    });

    it('cancelar un renglón: con motivo y sin acuerdos firmados; el último no se cancela', () => {
      const activo = { status: 'activo' as const };
      expect(revisarCancelarRenglon(comprometido, activo, { firmados: 0, renglones_activos: 2, motivo: 'No va' })).toEqual({ ok: true, yaEstaba: false });
      expect(codigo(revisarCancelarRenglon(comprometido, activo, { firmados: 1, renglones_activos: 2, motivo: 'No va' }))).toBe('con_firmados');
      expect(codigo(revisarCancelarRenglon(comprometido, activo, { firmados: 0, renglones_activos: 1, motivo: 'No va' }))).toBe('ultimo_renglon');
      expect(codigo(revisarCancelarRenglon(comprometido, activo, { firmados: 0, renglones_activos: 2, motivo: ' ' }))).toBe('sin_motivo');
      expect(codigo(revisarCancelarRenglon(plan(), activo, { firmados: 0, renglones_activos: 2, motivo: 'No va' }))).toBe('estado');
      expect(revisarCancelarRenglon(comprometido, { status: 'cancelado' }, { firmados: 5, renglones_activos: 0, motivo: null })).toEqual({ ok: true, yaEstaba: true });
    });
  });

  describe('cerrar y cancelar', () => {
    it('se cierra cuando termina su año, a partir del 1 de febrero siguiente', () => {
      const comprometido = plan({ status: 'comprometido' });
      expect(codigo(revisarCerrarPlan(comprometido, '2028-01-31'))).toBe('antes_del_fin');
      expect(revisarCerrarPlan(comprometido, '2028-02-01')).toEqual({ ok: true, yaEstaba: false });
      expect(revisarCerrarPlan(plan({ status: 'cerrado' }), '2027-05-01')).toEqual({ ok: true, yaEstaba: true });
      expect(codigo(revisarCerrarPlan(plan(), '2029-01-01'))).toBe('estado');
    });

    it('se cancela con motivo y sólo sin acuerdos firmados', () => {
      expect(revisarCancelarPlan(plan(), { firmados: 0, motivo: 'El proveedor no participa' })).toEqual({ ok: true, yaEstaba: false });
      expect(revisarCancelarPlan(plan({ status: 'comprometido' }), { firmados: 0, motivo: 'No participa' })).toEqual({ ok: true, yaEstaba: false });
      expect(codigo(revisarCancelarPlan(plan({ status: 'comprometido' }), { firmados: 2, motivo: 'No participa' }))).toBe('con_firmados');
      expect(codigo(revisarCancelarPlan(plan(), { firmados: 0, motivo: '' }))).toBe('sin_motivo');
      expect(codigo(revisarCancelarPlan(plan({ status: 'cerrado' }), { firmados: 0, motivo: 'x' }))).toBe('estado');
      expect(revisarCancelarPlan(plan({ status: 'cancelado' }), { firmados: 0, motivo: null })).toEqual({ ok: true, yaEstaba: true });
    });

    it('cuentan como firmados los que alguna vez se firmaron, también «no cumplió»', () => {
      expect(['autorizado', 'vigente', 'cerrado', 'no_cumplio'].every((s) => impideCancelar(s as never))).toBe(true);
      expect(impideCancelar('borrador')).toBe(false);
      expect(impideCancelar('cancelado')).toBe(false);
    });
  });
});

describe('[PAM.1.7] las listas de acá son las de la migración', () => {
  const mig = readFileSync(
    join(__dirname, '../../../../../database/migrations-newdb/20261223193928_pam_1_7_plan_del_proveedor.js'),
    'utf8',
  );
  const lista = (nombre: string): string[] => {
    const m = new RegExp(`const ${nombre} = \\[([^\\]]*)\\]`).exec(mig);
    if (!m) throw new Error(`no encontré ${nombre} en la migración`);
    return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
  };

  it('canales y tipos de apoyo', () => {
    expect([...CANALES]).toEqual(lista('CANALES'));
    expect([...TIPOS_DE_APOYO]).toEqual(lista('APOYOS'));
  });
});
