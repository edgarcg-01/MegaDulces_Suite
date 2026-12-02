import type { DecisionCostoGuardada, RenglonCostoAplicado } from '@megadulces/contracts/http/application-cost';
import {
  descuentoQueExplicaRenglon, descuentoQueExplicaTotal, descuentosDeclarados, factorDeCosto, maximoReclamable, mismoCosto, redondear2,
  TOL_FACTOR_DESCUENTO, validarDecision, yaDecididoAntes,
} from './application-cost.domain';

/** Un renglón que SUBE: la OC a $21.60, aplicado a $23.00, 24 piezas → $33.60 de diferencia. */
const sube: RenglonCostoAplicado = {
  sucursal: '03', subtipo: '1', folio: '0001139', renglon: 1, fecha_aplicacion: '2026-11-25',
  supplier_code: 'PRV1', sku: '59019', unit: 'PAQ', quantity: 24, applied_price: 23, oc_price: 21.6, cost_state: 'sube',
};
const baja: RenglonCostoAplicado = { ...sube, renglon: 2, applied_price: 20, cost_state: 'baja' };
const MOTIVO = 'El proveedor subió su lista el 1-nov';

describe('[PQ.157] mismoCosto — el corte de la vista C0', () => {
  it('a un centavo o a 0.5 % es el mismo costo', () => {
    expect(mismoCosto(10, 10.01)).toBe(true);
    expect(mismoCosto(1000, 1004.9)).toBe(true);
  });
  it('control: fuera de los dos cortes no es el mismo', () => {
    // 10.02 sí sería «igual»: 2 centavos, pero 0.2 %. A 10.06 son 6 centavos y 0.6 %.
    expect(mismoCosto(10, 10.02)).toBe(true);
    expect(mismoCosto(10, 10.06)).toBe(false);
    expect(mismoCosto(1000, 1005.1)).toBe(false);
  });
  it('sin precio no hay comparación', () => {
    expect(mismoCosto(0, 0)).toBe(false);
    expect(mismoCosto(-1, -1)).toBe(false);
  });
});

describe('[PQ.157] maximoReclamable', () => {
  it('la diferencia contra la OC por la cantidad, redondeada al centavo', () => {
    expect(maximoReclamable(sube)).toBe(33.6);
  });
  it('cero si el costo bajó o no hay OC', () => {
    expect(maximoReclamable(baja)).toBe(0);
    expect(maximoReclamable({ ...sube, oc_price: null })).toBe(0);
  });
  it('redondear2 no se come el centavo de 1.005', () => {
    expect(redondear2(1.005)).toBe(1.01);
  });
});

describe('[PQ.157] validarDecision', () => {
  it('aceptar con motivo se puede, suba o baje', () => {
    expect(validarDecision(sube, { decision: 'accept', reason: MOTIVO })).toEqual([]);
    expect(validarDecision(baja, { decision: 'accept', reason: MOTIVO })).toEqual([]);
  });

  it('sólo se decide lo que difiere de la OC', () => {
    for (const cost_state of ['igual', 'sin_oc', 'sin_precio', 'otra_escala_ambigua']) {
      expect(validarDecision({ ...sube, cost_state }, { decision: 'accept', reason: MOTIVO })[0]).toMatch(/no hay nada que decidir/);
    }
    expect(validarDecision({ ...sube, oc_price: null }, { decision: 'accept', reason: MOTIVO })[0]).toMatch(/no hay nada que decidir/);
  });

  it('una decisión fuera de la lista no pasa', () => {
    expect(validarDecision(sube, { decision: 'borrar' as never, reason: MOTIVO })[0]).toMatch(/desconocida/);
  });

  it('el motivo pide al menos 10 letras sin contar espacios de las orillas', () => {
    expect(validarDecision(sube, { decision: 'accept', reason: '   ok      ' })).toEqual(['Escribe por qué, con al menos 10 letras.']);
    expect(validarDecision(sube, { decision: 'accept', reason: '0123456789' })).toEqual([]);
  });

  it('las letras se cuentan como Postgres: 5 emoji son 5 letras, no 10 (si no, la base rechazaba lo que aquí pasaba)', () => {
    const cinco = '\u{1F4E6}'.repeat(5);
    expect(cinco.length).toBe(10); // CONTROL: en UTF-16 suman 10 y la regla ingenua las dejaba pasar
    expect(validarDecision(sube, { decision: 'accept', reason: cinco })).toEqual(['Escribe por qué, con al menos 10 letras.']);
    expect(validarDecision(sube, { decision: 'accept', reason: '\u{1F4E6}'.repeat(10) })).toEqual([]);
  });

  it('sin cantidad o sin precio no se decide (la tabla lo rechazaría)', () => {
    expect(validarDecision({ ...sube, quantity: 0 }, { decision: 'accept', reason: MOTIVO })[0]).toMatch(/no tiene cantidad o precio/);
    expect(validarDecision({ ...sube, quantity: 0.00004 }, { decision: 'accept', reason: MOTIVO })[0]).toMatch(/no tiene cantidad o precio/);
  });

  describe('reclamar', () => {
    it('la diferencia completa o una parte', () => {
      expect(validarDecision(sube, { decision: 'claim', reason: MOTIVO, claim_amount: 33.6 })).toEqual([]);
      expect(validarDecision(sube, { decision: 'claim', reason: MOTIVO, claim_amount: 10 })).toEqual([]);
      // Un centavo de holgura por el redondeo de la base.
      expect(validarDecision(sube, { decision: 'claim', reason: MOTIVO, claim_amount: 33.61 })).toEqual([]);
    });
    it('nunca más que la diferencia', () => {
      expect(validarDecision(sube, { decision: 'claim', reason: MOTIVO, claim_amount: 33.62 })[0]).toMatch(/más que la diferencia contra la OC \(\$33\.60\)/);
    });
    it('el tope sale de la cantidad y los precios COMO LOS GUARDA la tabla (4 y 6 decimales)', () => {
      // 0.00015 KG se guarda como 0.0002 (numeric(16,4)): el CHECK calcula 999 × 0.0002 = 0.1998 → 0.20, mientras que la
      // cuenta con la cantidad cruda daba 999 × 0.00015 = 0.15 y rechazaba un reclamo que la base sí acepta.
      const kg = { ...sube, quantity: 0.00015, applied_price: 1000, oc_price: 1 };
      expect(maximoReclamable(kg)).toBe(0.2);
    });

    it('un monto que al centavo es cero no pasa (0.004 se guardaría como 0.00)', () => {
      expect(validarDecision(sube, { decision: 'claim', reason: MOTIVO, claim_amount: 0.004 })[0]).toMatch(/cuánto esperas/);
    });

    it('sin monto, en cero o negativo no pasa', () => {
      for (const claim_amount of [undefined, null, 0, -5, Number.NaN]) {
        expect(validarDecision(sube, { decision: 'claim', reason: MOTIVO, claim_amount })[0]).toMatch(/cuánto esperas/);
      }
    });
    it('si el costo bajó no hay nota que pedir', () => {
      expect(validarDecision(baja, { decision: 'claim', reason: MOTIVO, claim_amount: 5 })[0]).toMatch(/Sólo se reclama cuando el costo sube/);
    });
    it('el monto no va en otra decisión', () => {
      expect(validarDecision(sube, { decision: 'accept', reason: MOTIVO, claim_amount: 5 })).toEqual(['El monto de la nota sólo va al reclamar.']);
    });
  });

  describe('promoción', () => {
    it('con fecha de fin vigente el día de la aplicación', () => {
      expect(validarDecision(baja, { decision: 'promotion', reason: MOTIVO, valid_until: '2026-12-31' })).toEqual([]);
      expect(validarDecision(baja, { decision: 'promotion', reason: MOTIVO, valid_until: '2026-11-25' })).toEqual([]);
    });
    it('sin fecha, con fecha imposible o vencida antes de aplicar no pasa', () => {
      expect(validarDecision(baja, { decision: 'promotion', reason: MOTIVO })[0]).toMatch(/hasta cuándo/);
      expect(validarDecision(baja, { decision: 'promotion', reason: MOTIVO, valid_until: '2026-02-30' })[0]).toMatch(/hasta cuándo/);
      expect(validarDecision(baja, { decision: 'promotion', reason: MOTIVO, valid_until: '31/12/2026' })[0]).toMatch(/hasta cuándo/);
      expect(validarDecision(baja, { decision: 'promotion', reason: MOTIVO, valid_until: '2026-11-24' })[0]).toMatch(/vigente el día de la aplicación/);
    });
    it('la fecha de fin no va en otra decisión', () => {
      expect(validarDecision(baja, { decision: 'accept', reason: MOTIVO, valid_until: '2026-12-31' })).toEqual(['La fecha de fin sólo va en una promoción.']);
    });
  });
});

describe('[PQ.157] yaDecididoAntes — «ya se aceptó antes»', () => {
  const guardada = (o: Partial<DecisionCostoGuardada>): DecisionCostoGuardada => ({
    id: 'x', sucursal: '08', subtipo: '1', folio: '0000500', renglon: 3, supplier_code: 'PRV1', sku: '59019', unit: 'PAQ',
    quantity: 10, applied_price: 23, oc_price: 21.6, cost_state: 'sube', decision: 'accept', reason: MOTIVO,
    claim_amount: null, valid_until: null, created_by: 'compras', created_at: '2026-11-10T16:00:00.000Z',
    superseded_by: null, superseded_at: null, ...o,
  });

  it('encuentra la aceptación del mismo costo en otro renglón (aunque sea otra sucursal)', () => {
    const p = guardada({});
    expect(yaDecididoAntes([p], sube)).toBe(p);
  });

  it('a medio centavo y a 0.4 % sigue siendo el mismo costo', () => {
    expect(yaDecididoAntes([guardada({ applied_price: 23.005 })], sube)).not.toBeNull();
    expect(yaDecididoAntes([guardada({ applied_price: 23.09 })], sube)).not.toBeNull();
  });

  it('la más reciente gana', () => {
    const vieja = guardada({ id: 'vieja', created_at: '2026-10-01T16:00:00.000Z' });
    const nueva = guardada({ id: 'nueva', created_at: '2026-11-20T16:00:00.000Z' });
    expect(yaDecididoAntes([vieja, nueva], sube)?.id).toBe('nueva');
  });

  it('controles: otro costo, proveedor, producto o unidad no cuentan', () => {
    expect(yaDecididoAntes([guardada({ applied_price: 24 })], sube)).toBeNull();
    expect(yaDecididoAntes([guardada({ supplier_code: 'OTRO' })], sube)).toBeNull();
    expect(yaDecididoAntes([guardada({ sku: '59250' })], sube)).toBeNull();
    expect(yaDecididoAntes([guardada({ unit: 'CJA' })], sube)).toBeNull();
  });

  it('no cuenta el mismo renglón, una reemplazada ni un reclamo', () => {
    expect(yaDecididoAntes([guardada({ sucursal: '03', folio: '0001139', renglon: 1 })], sube)).toBeNull();
    expect(yaDecididoAntes([guardada({ superseded_at: '2026-11-11T00:00:00Z', superseded_by: 'compras' })], sube)).toBeNull();
    expect(yaDecididoAntes([guardada({ decision: 'claim', claim_amount: 14 })], sube)).toBeNull();
  });

  it('una promoción cuenta sólo si seguía vigente el día de esta aplicación', () => {
    expect(yaDecididoAntes([guardada({ decision: 'promotion', valid_until: '2026-11-30' })], sube)).not.toBeNull();
    expect(yaDecididoAntes([guardada({ decision: 'promotion', valid_until: '2026-11-24' })], sube)).toBeNull();
  });

  it('no distingue mayúsculas ni espacios en las claves', () => {
    expect(yaDecididoAntes([guardada({ supplier_code: ' prv1 ', unit: 'paq' })], sube)).not.toBeNull();
  });
});

// ── `[RE.93]` El descuento al pago ──────────────────────────────────────────────────────────────────────────────────
// Montos sintéticos (el repo es público). El factor es el medido en prod el 2026-12-01: 3 % de pronto pago y 2 %
// comercial en cascada = 0.97 × 0.98 = 0.9506 (105 de 115 renglones que bajaban de ese proveedor, exactos).
describe('[RE.93] descuento al pago', () => {
  // OC a $40.00, aplicado a $38.024 (= 40 × 0.9506).
  const rosa: RenglonCostoAplicado = {
    sucursal: '06', subtipo: '1', folio: 'T-0001', renglon: 1, fecha_aplicacion: '2026-11-30',
    supplier_code: 'PRV-DAP', sku: 'SKU-1', unit: 'CJA', quantity: 100, applied_price: 38.024, oc_price: 40, cost_state: 'baja',
  };
  const declarada = (o: Partial<DecisionCostoGuardada> = {}): DecisionCostoGuardada => ({
    id: 'd1', sucursal: '06', subtipo: '1', folio: 'T-0001', renglon: 1, supplier_code: 'PRV-DAP', sku: 'SKU-1', unit: 'CJA',
    quantity: 100, applied_price: 38.024, oc_price: 40, cost_state: 'baja', decision: 'payment_discount',
    reason: 'Descuentos tomados al pagar: 3 % pronto pago, 2 % comercial', claim_amount: null, valid_until: null,
    created_by: 'compras_prueba', created_at: '2026-12-01T17:00:00.000Z', superseded_by: null, superseded_at: null, ...o,
  });

  it('validarDecision: se declara sobre lo que BAJA, con motivo; nunca sobre lo que sube', () => {
    expect(validarDecision(rosa, { decision: 'payment_discount', reason: 'Descuentos tomados al pagar' })).toEqual([]);
    expect(validarDecision(sube, { decision: 'payment_discount', reason: 'Descuentos tomados al pagar' })[0]).toMatch(/BAJA/);
    expect(validarDecision(rosa, { decision: 'payment_discount', reason: 'al pago' })).toEqual(['Escribe por qué, con al menos 10 letras.']);
    // No lleva monto de nota ni fecha de fin.
    expect(validarDecision(rosa, { decision: 'payment_discount', reason: 'Descuentos tomados al pagar', claim_amount: 5 })[0]).toMatch(/sólo va al reclamar/);
    expect(validarDecision(rosa, { decision: 'payment_discount', reason: 'Descuentos tomados al pagar', valid_until: '2026-12-31' })[0]).toMatch(/sólo va en una promoción/);
  });

  it('factorDeCosto: aplicado ÷ OC a 6 decimales (0.97 × 0.98)', () => {
    expect(factorDeCosto(38.024, 40)).toBe(0.9506);
    // Un precio unitario con 6 decimales, como los guarda Kepler, da el mismo factor.
    expect(factorDeCosto(39.269286, 41.31)).toBe(0.9506);
    expect(factorDeCosto(0, 40)).toBeNull();
    expect(factorDeCosto(39, null)).toBeNull();
  });

  it('descuentosDeclarados: uno por factor, el más nuevo; sólo decisiones vivas «payment_discount»', () => {
    const vieja = declarada({ id: 'v', created_at: '2026-11-01T00:00:00.000Z', reason: 'la vieja' });
    const nueva = declarada({ id: 'n', renglon: 2, applied_price: 19.012, oc_price: 20 });
    const otra = declarada({ id: 'o', renglon: 3, applied_price: 97, oc_price: 100, reason: '3 % de pronto pago, otra línea' });
    const ds = descuentosDeclarados([vieja, nueva, otra,
      declarada({ id: 'acc', decision: 'accept', applied_price: 90, oc_price: 100 }),
      declarada({ id: 'rep', superseded_at: '2026-12-01T18:00:00.000Z', superseded_by: 'x', applied_price: 80, oc_price: 100 })]);
    expect(ds.map((d) => d.factor)).toEqual([0.9506, 0.97]);
    expect(ds[0]).toMatchObject({ supplier_code: 'PRV-DAP', pct: 4.94, created_by: 'compras_prueba', sucursal: '06', folio: 'T-0001' });
    expect(ds[0].reason).not.toBe('la vieja');
  });

  it('descuentoQueExplicaRenglon: a menos de 0.00013 (el redondeo medido en prod) entra; a 0.00115 no', () => {
    const ds = descuentosDeclarados([declarada()]);
    expect(descuentoQueExplicaRenglon({ ...rosa, applied_price: 47.0547, oc_price: 49.5 }, ds)?.factor).toBe(0.9506);
    expect(descuentoQueExplicaRenglon({ ...rosa, applied_price: 0.95073 * 40, oc_price: 40 }, ds)).not.toBeNull();
    // CONTROL: 0.00115 de distancia (el siguiente renglón medido) ya no lo es, y uno 6.6 % abajo tampoco.
    expect(descuentoQueExplicaRenglon({ ...rosa, applied_price: (0.9506 - 0.00115) * 40, oc_price: 40 }, ds)).toBeNull();
    expect(descuentoQueExplicaRenglon({ ...rosa, applied_price: (0.9506 - 0.066) * 40, oc_price: 40 }, ds)).toBeNull();
    expect(TOL_FACTOR_DESCUENTO).toBe(0.0005);
  });

  it('descuentoQueExplicaRenglon: controles — otro proveedor, lo que sube, sin OC', () => {
    const ds = descuentosDeclarados([declarada()]);
    expect(descuentoQueExplicaRenglon({ ...rosa, supplier_code: 'OTRO' }, ds)).toBeNull();
    expect(descuentoQueExplicaRenglon({ ...rosa, cost_state: 'sube' }, ds)).toBeNull();
    expect(descuentoQueExplicaRenglon({ ...rosa, oc_price: null }, ds)).toBeNull();
    expect(descuentoQueExplicaRenglon({ ...rosa, supplier_code: ' prv-dap ' }, ds)).not.toBeNull();
  });

  it('descuentoQueExplicaTotal: la factura a lista × 0.9506 es lo de Kepler', () => {
    const ds = descuentosDeclarados([declarada()]);
    expect(descuentoQueExplicaTotal(50000, 47530, ds)).toEqual({ factor: 0.9506, neto: 47530, diferencia: 0 });
    // Con el centavo del redondeo de Kepler.
    expect(descuentoQueExplicaTotal(10000, 9505.99, ds)?.diferencia).toBe(0.01);
  });

  it('descuentoQueExplicaTotal: controles — cuadra directo, factura menor, otra diferencia, sin declarar', () => {
    const ds = descuentosDeclarados([declarada()]);
    expect(descuentoQueExplicaTotal(47530, 47530, ds)).toBeNull();
    expect(descuentoQueExplicaTotal(40000, 47530, ds)).toBeNull();
    expect(descuentoQueExplicaTotal(49000, 47530, ds)).toBeNull();
    expect(descuentoQueExplicaTotal(50000, 47530, [])).toBeNull();
    expect(descuentoQueExplicaTotal(null, 47530, ds)).toBeNull();
  });
});
