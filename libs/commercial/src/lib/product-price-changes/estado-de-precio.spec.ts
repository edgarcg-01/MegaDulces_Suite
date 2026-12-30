import { armarPlanDePrecio, fichasDistintasEntreServidores, type EstadoDePrecioEnServidor } from '@megadulces/platform-core';
import { warehouseName } from '@megadulces/contracts';
import {
  armarEstados,
  casillasAFilas,
  faltantes,
  filasAPlan,
  huellaDeEstados,
  mismaCaptura,
  seAplicaSinSegundaFirma,
  sePuedeProponer,
  validarPropuesta,
  type FilaFicha,
  type FilaLista,
  type FilaTramo,
} from './estado-de-precio';

// `[CPK.1.3]` Lo que decide la API antes de guardar. Los valores esperados salen de las reglas firmadas en la ficha
// (§4.8, §4.11, D4) y del armador de `[CPK.1.2]`, que ya se probó contra el testigo de las nueve sucursales; los
// productos son sintéticos (repo público: ninguna cifra del negocio).

const MOTIVO = 'lista de precios del proveedor';

function ficha(s: string, sobre: Partial<FilaFicha> = {}): FilaFicha {
  return {
    s, k: 'X0001', descripcion: 'PRODUCTO DE PRUEBA', prov: '00010',
    u1: 'PZA', u2: null, u3: null, f2: '0.000000', f3: '0.000000',
    k1: '2.50', k2: '0.000000', k3: '0.000000', m1: '10.000000', m2: '0.000000', m3: '0.000000',
    p1: '2.750000', p2: '0.000000', p3: '0.000000', iva: '0.000000', ieps: '0.000000', ...sobre,
  };
}
const renglon = (s: string, prov = '00010', costo = '2.500000'): FilaLista =>
  ({ s, prov, costo, d1: '0.000000', d2: '0.000000', t1: costo, t2: '0.000000', t3: '0.000000' });
const tramo = (s: string): FilaTramo => ({ s, u: 'PZA', n: '0', desde: '12.000000', hasta: '0.000000', m: '5.000000', p: '2.630000' });

function red(servidores = ['01', '02'], sobre: Record<string, Partial<FilaFicha>> = {}): EstadoDePrecioEnServidor[] {
  return armarEstados(servidores.map((s) => ficha(s, sobre[s])), servidores.map((s) => renglon(s)), servidores.map((s) => tramo(s)));
}

describe('del ODS al armador [CPK.1.3]', () => {
  it('arma una base por ficha, con su lista y sus tramos; lo vacío es null y nunca cero', () => {
    const [e] = armarEstados([ficha('01', { u2: '', k1: ' ' })], [renglon('01'), renglon('02')], [tramo('01'), tramo('02')]);
    expect(e.servidor).toBe('01');
    expect(e.ficha.unidades).toEqual(['PZA', null, null]);
    expect(e.ficha.factores).toEqual(['1', '0.000000', '0.000000']);
    expect(e.ficha.costos[0]).toBeNull(); // c77 vacío no es «0»
    expect(e.lista).toHaveLength(1); // sólo la lista de su base
    expect(e.lista[0].descuentos[2]).toBeNull(); // el tercer descuento no está en el ODS
    expect(e.tramos).toEqual([{ unidad: 'PZA', nivel: '0', desde: '12.000000', hasta: '0.000000', markup: '5.000000', precio: '2.630000' }]);
  });

  it('nombra las bases que deberían tener la ficha y no la tienen', () => {
    expect(faltantes(['00', '01', '02', '03'], red(['01', '03']))).toEqual(['00', '02']);
  });
});

describe('la huella de lo leído: lo que vence una propuesta al aprobar (§4.8) [CPK.1.3]', () => {
  it('no cambia con el formato de los números, el orden de los renglones ni la descripción', () => {
    const a = red();
    const b = armarEstados(
      [ficha('02', { k1: '2.5', p1: '2.75', descripcion: 'OTRO NOMBRE' }), ficha('01', { m1: '10' })],
      [renglon('02', '00010', '2.5'), renglon('01')],
      [tramo('02'), tramo('01')],
    );
    expect(huellaDeEstados(b)).toBe(huellaDeEstados(a));
  });

  it('⛔ cambia si se mueve un centavo del costo, del precio, de la lista o de un tramo', () => {
    const h = huellaDeEstados(red());
    expect(huellaDeEstados(red(['01', '02'], { '02': { k1: '2.51' } }))).not.toBe(h);
    expect(huellaDeEstados(red(['01', '02'], { '01': { p1: '2.76' } }))).not.toBe(h);
    const lista = armarEstados([ficha('01'), ficha('02')], [renglon('01'), renglon('02', '00010', '2.49')], [tramo('01'), tramo('02')]);
    expect(huellaDeEstados(lista)).not.toBe(h);
    const tramos = armarEstados([ficha('01'), ficha('02')], [renglon('01'), renglon('02')], [tramo('01'), { ...tramo('02'), p: '2.64' }]);
    expect(huellaDeEstados(tramos)).not.toBe(h);
  });
});

describe('lo que captura quien propone [CPK.1.3]', () => {
  const costo = { product_code: 'X0001', kind: 'supplier_cost' as const, supplier_code: '00010', cost: '2.60', discounts: ['0', '0', '0'] as [string, string, string], reason: MOTIVO };

  it('un costo de lista se traduce a la propuesta del armador y guarda su base de dinero (ley 2)', () => {
    const v = validarPropuesta(costo, { exigirMotivo: true });
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.valor.propuesta).toEqual({ kind: 'supplier_cost', proveedor: '00010', costo: '2.60', descuentos: ['0', '0', '0'] });
    expect(v.valor.guardada).toMatchObject({ money: { currency: 'MXN', cost_taxes: 'excluded', price_taxes: 'as_in_ficha' } });
  });

  it('⛔ rechaza lo que sobra para el tipo: un markup no lleva costo', () => {
    const v = validarPropuesta({ product_code: 'X0001', kind: 'markup', markups: ['12', null, null], cost: '2.60', reason: MOTIVO }, { exigirMotivo: true });
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.errores.join(' ')).toMatch(/«cost» no va/);
  });

  it('⛔ el costo de una sola sucursal exige la lista o el acuerdo y la sucursal de dos dígitos', () => {
    const sin = validarPropuesta({ ...costo, kind: 'branch_cost', branch: '3' }, { exigirMotivo: true });
    expect(sin.ok).toBe(false);
    if (!sin.ok) {
      expect(sin.errores.join(' ')).toMatch(/sucursal \(dos dígitos\)/);
      expect(sin.errores.join(' ')).toMatch(/lista o el acuerdo/);
    }
    const con = validarPropuesta({ ...costo, kind: 'branch_cost', branch: '03', evidence_url: 'https://x/lista.pdf' }, { exigirMotivo: true });
    expect(con.ok && con.valor.propuesta).toEqual({ kind: 'branch_cost', servidor: '03', proveedor: '00010', costo: '2.60', descuentos: ['0', '0', '0'] });
  });

  it('⛔ proponer exige motivo (va a la bitácora de Kepler); la vista previa no', () => {
    const sinMotivo = { ...costo, reason: undefined };
    expect(validarPropuesta(sinMotivo, { exigirMotivo: true }).ok).toBe(false);
    expect(validarPropuesta(sinMotivo, { exigirMotivo: false }).ok).toBe(true);
  });

  it('⛔ números con coma, precios en cero, descuentos de 100 o un markup que no mueve nada no pasan', () => {
    for (const malo of [
      { ...costo, cost: '2,60' },
      { ...costo, cost: '0' },
      { ...costo, discounts: ['100', '0', '0'] as [string, string, string] },
      { product_code: 'X0001', kind: 'price' as const, prices: ['-1', null, null] as [string, null, null], reason: MOTIVO },
      { product_code: 'X0001', kind: 'markup' as const, markups: [null, null, null] as [null, null, null], reason: MOTIVO },
      { ...costo, product_code: 'X 0001' },
    ]) expect(validarPropuesta(malo, { exigirMotivo: true }).ok).toBe(false);
  });
});

describe('D4: quién aplica sin segunda firma [CPK.1.3]', () => {
  it('sólo el costo de la lista con su evidencia', () => {
    expect(seAplicaSinSegundaFirma({ kind: 'supplier_cost', evidencia: 'https://x/lista.pdf' })).toBe(true);
    expect(seAplicaSinSegundaFirma({ kind: 'supplier_cost', evidencia: null })).toBe(false);
    expect(seAplicaSinSegundaFirma({ kind: 'markup', evidencia: 'https://x/lista.pdf' })).toBe(false);
    expect(seAplicaSinSegundaFirma({ kind: 'price', evidencia: 'https://x/lista.pdf' })).toBe(false);
    // conserva el precio y mueve el margen: también lleva segunda firma
    expect(seAplicaSinSegundaFirma({ kind: 'branch_cost', evidencia: 'https://x/lista.pdf' })).toBe(false);
  });
});

describe('cuándo se puede guardar: R1 sólo acepta productos homogéneos (§4.11) [CPK.1.3]', () => {
  const veredicto = (estados: EstadoDePrecioEnServidor[], o: { kind?: 'supplier_cost' | 'markup' | 'branch_cost'; esperados?: string[]; motivo?: string | null; activo?: { folio: string; status: string } | null } = {}) => {
    const kind = o.kind ?? 'supplier_cost';
    const propuesta = kind === 'markup'
      ? { kind, markups: ['12', null, null] as [string, null, null] }
      : kind === 'branch_cost'
        ? { kind, servidor: '02', proveedor: '00010', costo: '2.60', descuentos: ['0', '0', '0'] as [string, string, string] }
        : { kind, proveedor: '00010', costo: '2.60', descuentos: ['0', '0', '0'] as [string, string, string] };
    const planes = armarPlanDePrecio(estados, propuesta, MOTIVO);
    return sePuedeProponer({
      kind, sucursal: kind === 'branch_cost' ? '02' : null, estados, planes,
      faltantes: faltantes(o.esperados ?? estados.map((e) => e.servidor), estados), distintos: fichasDistintasEntreServidores(estados),
      motivo: o.motivo === undefined ? MOTIVO : o.motivo, activo: o.activo ?? null,
    });
  };

  it('la misma ficha en todas las bases y algo que escribir: se puede', () => {
    const v = veredicto(red());
    expect(v.porQueNo).toEqual([]);
    expect(v.puede).toBe(true);
    expect(v.casillas).toBeGreaterThan(0);
  });

  it('⛔ una base con otro precio: no es homogéneo y no se guarda', () => {
    const v = veredicto(red(['01', '02'], { '02': { k1: '2.40', p1: '2.64' } }), { kind: 'markup' });
    expect(v.puede).toBe(false);
    expect(v.porQueNo.join(' ')).toMatch(/homogéneos/);
  });

  it('el costo de una sola sucursal no exige que las demás sean iguales: sólo mira la suya', () => {
    const v = veredicto(red(['01', '02'], { '01': { k1: '2.40', p1: '2.64' } }), { kind: 'branch_cost' });
    expect(v.porQueNo).toEqual([]);
  });

  // `[CPK.1.4]` La sucursal se dice por su nombre: el mensaje se pinta tal cual en la pantalla (regla 20 de la hoja).
  it('⛔ falta la ficha en una base que debería tenerla, y se nombra la sucursal', () => {
    expect(veredicto(red(), { esperados: ['00', '01', '02'] }).porQueNo.join(' ')).toContain(`falta la ficha en ${warehouseName('00')}`);
  });

  it('⛔ una base frenada por el armador frena todo, y dice cuál y por qué', () => {
    const v = veredicto(red(['01', '02'], { '01': { p1: '0.01' } }));
    expect(v.puede).toBe(false);
    expect(v.porQueNo.some((m) => m.startsWith(`${warehouseName('01')}: `) && /promoción/.test(m))).toBe(true);
  });

  it('[CPK.1.4] el mismo freno en todas las sucursales se dice una vez, no una por sucursal', () => {
    const v = veredicto(red(['01', '02'], { '01': { p1: '0.01' }, '02': { p1: '0.01' } }));
    expect(v.porQueNo.filter((m) => /promoción/.test(m))).toEqual([expect.stringMatching(/^En todas las sucursales: es un producto de promoción/)]);
  });

  it('[CPK.1.4] ⛔ ningún motivo deja ver un número de sucursal ni palabras de ingeniería o de proyecto', () => {
    const todos = [
      ...veredicto(red(), { esperados: ['00', '01', '02'] }).porQueNo,
      ...veredicto(red(['01', '02'], { '02': { k1: '2.40', p1: '2.64' } }), { kind: 'markup' }).porQueNo,
      ...veredicto(red(['01', '02'], { '01': { p1: '0.01' }, '02': { p1: '0.01' } })).porQueNo,
      ...veredicto(red(), { activo: { folio: 'CPK-7', status: 'proposed' } }).porQueNo,
    ];
    expect(todos.length).toBeGreaterThan(3);
    for (const m of todos) {
      expect(m).not.toMatch(/\bODS\b|\bR1\b|\bD4\b|«proposed»|\bproposed\b|\bbases?\b|peldaño|renglón|la Suite no/);
      expect(m).not.toMatch(/(^|\s)0\d(:|,|\s|$)/);
    }
  });

  it('⛔ una propuesta que no cambia nada, sin motivo o con un cambio activo no se guarda', () => {
    const igual = red(['01', '02'], { '01': { k1: '2.60', p1: '2.86' }, '02': { k1: '2.60', p1: '2.86' } });
    const iguales = armarEstados([ficha('01', { k1: '2.60', p1: '2.86' }), ficha('02', { k1: '2.60', p1: '2.86' })],
      [renglon('01', '00010', '2.60'), renglon('02', '00010', '2.60')], [{ ...tramo('01'), p: '2.73' }, { ...tramo('02'), p: '2.73' }]);
    expect(igual.length).toBe(2);
    expect(veredicto(iguales).porQueNo.join(' ')).toMatch(/no cambia/);
    expect(veredicto(red(), { motivo: null }).porQueNo).toContain('falta el motivo');
    expect(veredicto(red(), { activo: { folio: 'CPK-7', status: 'proposed' } }).porQueNo.join(' ')).toMatch(/CPK-7/);
  });
});

describe('el registro, de ida y de vuelta [CPK.1.3]', () => {
  it('las casillas del plan se guardan y se leen agrupadas por base, sin perder ninguna', () => {
    const planes = armarPlanDePrecio(red(), { kind: 'supplier_cost', proveedor: '00010', costo: '2.60', descuentos: ['0', '0', '0'] }, MOTIVO);
    const filas = casillasAFilas(planes);
    expect(filas.length).toBe(planes.reduce((n, p) => n + p.casillas.length, 0));
    const vuelta = filasAPlan(filas);
    expect(vuelta.map((p) => p.server)).toEqual(['01', '02']);
    expect(vuelta.flatMap((p) => p.fields)).toHaveLength(filas.length);
    expect(vuelta[0].fields.find((f) => f.table === 'kdii' && f.field === 'c90')).toMatchObject({ old_value: '2.750000', new_value: '2.86' });
  });

  it('dos capturas son la misma aunque Postgres reordene las llaves del JSON (el doble clic no duplica)', () => {
    expect(mismaCaptura({ kind: 'markup', markups: ['12', null, null], money: { currency: 'MXN', b: 1 } },
      { money: { b: 1, currency: 'MXN' }, markups: ['12', null, null], kind: 'markup' })).toBe(true);
    expect(mismaCaptura({ kind: 'markup', markups: ['12', null, null] }, { kind: 'markup', markups: [null, '12', null] })).toBe(false);
  });
});
