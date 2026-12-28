import {
  armarPlanDePrecio, armarPlanDePrecioEnServidor, comoKepler, despejarMarkup, EstadoDePrecioEnServidor, fichasDistintasEntreServidores, PropuestaDePrecio,
  peldanosQueNoReproducen, precioKepler, redondearDecimal, totalesDeLista, totalesSinRedondear, tramoAUnCentavo, tramoCumple,
} from './precio-producto.armador';

// `[CPK.1.2]` El valor esperado NO sale de este código: sale de cómo guardó Kepler las fichas reales (testigo sobre
// las nueve sucursales, prod en sólo lectura, 2026-12-20) y del código de sus formas. Los casos son sintéticos y
// reproducen esos hechos: la mitad exacta que Kepler sube (2.825 → 2.83) y el binario no, el IEPS incluido, el
// total de la lista sin redondear que usa la forma del Concentrador para los tramos.

const MOTIVO = 'lista de precios del proveedor';

/** Una base con un producto de un solo peldaño: costo 2.50, markup 10 → 2.75; un tramo con markup 5 → 2.63. */
function base(sobre: Partial<EstadoDePrecioEnServidor['ficha']> = {}, servidor = '01'): EstadoDePrecioEnServidor {
  return {
    servidor,
    ficha: {
      clave: 'X0001', descripcion: 'PRODUCTO DE PRUEBA', proveedor: '00010',
      unidades: ['PZA', null, null], factores: ['1', '0.00', '0.00'],
      costos: ['2.50', '0.00', '0.00'], markups: ['10.0000', '0.0000', '0.0000'], precios: ['2.75', '0.00', '0.00'],
      iva: '0.0000', ieps: '0.0000', ...sobre,
    },
    lista: [
      { proveedor: '00010', costo: '2.50', descuentos: ['0.00', '0.00', null], totales: ['2.50', '0.00', '0.00'] },
      { proveedor: '00020', costo: '2.40', descuentos: ['0.00', '0.00', null], totales: ['2.40', '0.00', '0.00'] },
    ],
    tramos: [{ unidad: 'PZA', nivel: '0', markup: '5.0000', precio: '2.63' }],
  };
}
const casilla = (plan: { casillas: { tabla: string; campo: string; renglon: string; anterior: string | null; nuevo: string }[] }, tabla: string, campo: string) =>
  plan.casillas.find((c) => c.tabla === tabla && c.campo === campo);

describe('la aritmética de Kepler [CPK.1.2]', () => {
  it('redondea el texto decimal con la mitad lejos del cero, como numeric de Postgres', () => {
    expect(redondearDecimal('2.825', 2)).toBe('2.83');
    expect(redondearDecimal('-2.825', 2)).toBe('-2.83');
    expect(redondearDecimal('9.995', 2)).toBe('10.00');
    expect(redondearDecimal('2.8249', 2)).toBe('2.82');
    expect(redondearDecimal('1.2e-7', 4)).toBe('0.0000');
    expect(redondearDecimal('-0.00001', 2)).toBe('0.00');
    expect(() => redondearDecimal('abc', 2)).toThrow();
  });

  it('pasa el double a texto con 6 decimales antes de redondear: la mitad exacta sube, como en Kepler', () => {
    const x = 2.5 * 1.13; // 2.8249999999999997 en binario
    expect(x.toFixed(2)).toBe('2.82'); // el redondeo del binario exacto, que NO es el de Kepler
    expect(redondearDecimal(String(x), 2)).toBe('2.82'); // ni el del texto más corto
    expect(comoKepler(x, 2)).toBe('2.83');
    const y = 172.5 * 1.15 * 1.08; // 214.24499999999998
    expect(Math.round(y * 100) / 100).toBe(214.24); // ni el de multiplicar por 100 y redondear
    expect(comoKepler(y, 2)).toBe('214.25');
    expect(() => comoKepler(Infinity, 2)).toThrow();
  });

  it('el precio aplica el markup y luego los impuestos incluidos (negativos): IEPS y después IVA', () => {
    expect(precioKepler('2.50', '13.0000', '0.0000', '0.0000').guardado).toBe('2.83');
    expect(precioKepler('10.00', '20.0000', '0.0000', '-8.0000').guardado).toBe('12.96');
    expect(precioKepler('10.00', '20.0000', '-16.0000', '-8.0000').guardado).toBe('15.03');
    expect(precioKepler('172.50', '15.0000', '0.0000', '-8.0000').guardado).toBe('214.25'); // 214.24499… en double
    expect(precioKepler('10.00', '20.0000', '16.0000', '8.0000').guardado).toBe('12.00'); // positivos: no incluidos
    expect(precioKepler('2.50', '13.0000', '0', '0').bitacora).toBe('2.8250');
  });

  it('la lista: costo de la unidad mayor por los descuentos en cadena; los peldaños menores con los factores', () => {
    expect(totalesDeLista('729.06', ['0.00', '0.00', null], ['1', '18.00', '0.00'])).toEqual(['40.50', '729.06', '0.00']);
    expect(totalesDeLista('100.00', ['10.00', '5.00', '0.00'], ['1', '6.00', '12.00'])).toEqual(['7.13', '42.75', '85.50']);
    expect(totalesDeLista('10.00', ['2.50', '1.50', null], ['1', null, null])).toEqual(['9.60', '0.00', '0.00']);
    expect(totalesSinRedondear('10.00', ['2.50', '1.50', null], ['1', null, null])[0]).toBeCloseTo(9.60375, 10);
  });

  it('despeja el markup de 4 decimales que da el precio, o dice que no hay ninguno', () => {
    expect(despejarMarkup('2.83', '2.50', '0', '0')).toBe('13.2000');
    const m = despejarMarkup('12.96', '10.00', '0', '-8') as string;
    expect(precioKepler('10.00', m, '0', '-8').guardado).toBe('12.96');
    expect(despejarMarkup('50000.02', '50000.00', '0', '0')).toBeNull(); // un paso de markup mueve 5 centavos
    expect(despejarMarkup('3.00', '0.00', '0', '0')).toBeNull();
  });
});

describe('lo que frena el plan [CPK.1.2]', () => {
  it('una ficha con el IEPS dentro del costo no reproduce su precio (D10, AUD-DAT.47) y no se escribe', () => {
    const e = base({ costos: ['10.80', '0.00', '0.00'], markups: ['20.0000', '0.0000', '0.0000'], precios: ['12.96', '0.00', '0.00'], ieps: '-8.0000' });
    expect(peldanosQueNoReproducen(e.ficha)).toEqual([1]);
    const [plan] = armarPlanDePrecio([e], { kind: 'markup', markups: ['25', null, null] }, MOTIVO);
    expect(plan.casillas).toEqual([]);
    expect(plan.motivos.join(' ')).toMatch(/el precio de la ficha por pieza no sale de su costo y su markup/);
  });

  it('la promoción, la escalera corrida, el producto sin lista y el tramo viejo frenan con su motivo', () => {
    const promo = armarPlanDePrecioEnServidor(base({ precios: ['0.01', '0.00', '0.00'], markups: ['-99.6000', '0', '0'] }), { kind: 'markup', markups: ['12', null, null] }, MOTIVO);
    expect(promo.motivos.join(' ')).toMatch(/promoción/);
    const corrida = armarPlanDePrecioEnServidor(base({ unidades: ['PZA', 'CJA', null], factores: ['1', null, null] }), { kind: 'markup', markups: ['12', null, null] }, MOTIVO);
    expect(corrida.motivos.join(' ')).toMatch(/las unidades de la ficha están corridas/);
    const sinLista = armarPlanDePrecioEnServidor({ ...base(), lista: [] }, { kind: 'markup', markups: ['12', null, null] }, MOTIVO);
    expect(sinLista.motivos.join(' ')).toMatch(/no tiene proveedor en la lista de proveedores/);
    const viejo = armarPlanDePrecioEnServidor({ ...base(), tramos: [{ unidad: 'PZA', nivel: '1', markup: '5.0000', precio: '2.99' }] }, { kind: 'markup', markups: ['12', null, null] }, MOTIVO);
    expect(viejo.motivos.join(' ')).toMatch(/un precio por volumen no sale de su costo y su markup/);
    for (const p of [promo, corrida, sinLista, viejo]) expect(p.casillas).toEqual([]);
  });

  it('un tramo en cero no cumple: la forma de la ficha lo llenaría y la Suite no lo enciende en silencio', () => {
    const e = { ...base(), tramos: [{ unidad: 'PZA', nivel: '2', markup: '3.0000', precio: '0.00' }] };
    expect(tramoCumple(e.tramos[0], e.ficha, e.lista[0])).toBe(false);
    expect(armarPlanDePrecioEnServidor(e, { kind: 'markup', markups: ['12', null, null] }, MOTIVO).motivos.join(' ')).toMatch(/precio por volumen/);
  });

  it('el tramo cumple por cualquiera de los dos caminos de Kepler; el huérfano no se mira', () => {
    // lista 10.00 −2.5 % −1.5 % = 9.60375 → la ficha guarda 9.60. Tramo con markup 50:
    const e = base({ costos: ['9.60', '0.00', '0.00'], markups: ['20.0000', '0', '0'], precios: ['11.52', '0.00', '0.00'] });
    const primero = { proveedor: '00010', costo: '10.00', descuentos: ['2.50', '1.50', null] as [string, string, null], totales: ['9.60', '0.00', '0.00'] as [string, string, string] };
    const t = (precio: string, unidad = 'PZA') => ({ unidad, nivel: '0', markup: '50.0000', precio });
    expect(tramoCumple(t('14.40'), e.ficha, primero)).toBe(true); // forma de la ficha: 9.60 × 1.5
    expect(tramoCumple(t('14.41'), e.ficha, primero)).toBe(true); // forma del Concentrador: 9.60375 × 1.5 = 14.405625
    expect(tramoCumple(t('14.42'), e.ficha, primero)).toBe(false);
    expect(tramoCumple(t('99.00', 'CJA'), e.ficha, primero)).toBeNull();
  });

  // D11, validada por Edgar el 2026-12-23. El centavo se mide contra la forma de la ficha, como en la medición del
  // 2026-12-20 (5,546 tramos a un centavo, 3,813 producto × sucursal frenados sólo por ellos).
  it('D11: el tramo a un centavo de la forma de la ficha se recalcula; dos centavos, otro camino o cero siguen frenando', () => {
    const e = base({ costos: ['9.60', '0.00', '0.00'], markups: ['20.0000', '0', '0'], precios: ['11.52', '0.00', '0.00'] });
    const t = (precio: string, unidad = 'PZA') => ({ unidad, nivel: '0', markup: '50.0000', precio });
    expect(tramoAUnCentavo(t('14.39'), e.ficha)).toBe(true); // forma de la ficha: 9.60 × 1.5 = 14.40
    expect(tramoAUnCentavo(t('14.41'), e.ficha)).toBe(true);
    expect(tramoAUnCentavo(t('14.42'), e.ficha)).toBe(false); // a un centavo del camino del Concentrador no basta
    expect(tramoAUnCentavo(t('14.38'), e.ficha)).toBe(false);
    expect(tramoAUnCentavo(t('0.00'), e.ficha)).toBe(false);
    expect(tramoAUnCentavo(t('99.00', 'CJA'), e.ficha)).toBe(false); // huérfano
  });

  it('D11: con un tramo a un centavo el producto ya no frena, y el plan lo regresa a la fórmula con su aviso', () => {
    // base(): costo 2.50; el tramo de markup 5 da 2.50 × 1.05 = 2.625 → Kepler guarda 2.63. Uno quedó en 2.64.
    const e = { ...base(), tramos: [{ unidad: 'PZA', nivel: '0', markup: '5.0000', precio: '2.63' }, { unidad: 'PZA', nivel: '1', markup: '5.0000', precio: '2.64' }] };
    const plan = armarPlanDePrecioEnServidor(e, { kind: 'markup', markups: ['12', null, null] }, MOTIVO);
    expect(plan.motivos).toEqual([]);
    expect(casilla(plan, 'kdii', 'c90')).toMatchObject({ anterior: '2.75', nuevo: '2.80' }); // 2.50 × 1.12
    const tramos = plan.casillas.filter((c) => c.tabla === 'kdpv_prod_util');
    expect(tramos).toEqual([expect.objectContaining({ renglon: 'PZA|1', campo: 'c7', anterior: '2.64', nuevo: '2.63' })]);
    expect(plan.avisos.join(' ')).toMatch(/un precio por volumen difería un centavo de su costo y su markup: se recalcula, como lo haría Kepler al guardar la ficha/);
  });

  it('D11: si junto al tramo a un centavo hay otro que no sale de la fórmula, el producto sigue frenado y el motivo cuenta sólo ése', () => {
    const e = { ...base(), tramos: [{ unidad: 'PZA', nivel: '1', markup: '5.0000', precio: '2.62' }, { unidad: 'PZA', nivel: '2', markup: '5.0000', precio: '2.65' }] };
    const plan = armarPlanDePrecioEnServidor(e, { kind: 'markup', markups: ['12', null, null] }, MOTIVO);
    expect(plan.motivos).toEqual(['un precio por volumen no sale de su costo y su markup: este producto todavía no se cambia desde aquí']);
    expect(plan.casillas).toEqual([]);
  });

  it('D11: proponer lo que ya está, con un tramo a un centavo, no escribe nada ni avisa de un recálculo que no ocurre', () => {
    const e = { ...base(), tramos: [{ unidad: 'PZA', nivel: '1', markup: '5.0000', precio: '2.64' }] };
    const [plan] = armarPlanDePrecio([e], { kind: 'markup', markups: e.ficha.markups }, MOTIVO);
    expect(plan.casillas).toEqual([]);
    expect(plan.avisos.join(' ')).toMatch(/no hay nada que escribir/);
    expect(plan.avisos.join(' ')).not.toMatch(/se recalcula/);
  });

  it('D11 con D3: en el costo de una sucursal el tramo a un centavo conserva su precio y su markup absorbe', () => {
    const e = { ...base({}, '03'), tramos: [{ unidad: 'PZA', nivel: '1', markup: '5.0000', precio: '2.64' }] };
    const [plan] = armarPlanDePrecio([e], { kind: 'branch_cost', servidor: '03', proveedor: '00010', costo: '2.60', descuentos: ['0', '0', '0'] }, MOTIVO);
    expect(plan.motivos).toEqual([]);
    expect(casilla(plan, 'kdpv_prod_util', 'c7')).toBeUndefined();
    const m = casilla(plan, 'kdpv_prod_util', 'c6');
    expect(m).toMatchObject({ renglon: 'PZA|1', anterior: '5.0000' });
    expect(precioKepler('2.60', m?.nuevo ?? '', '0', '0').guardado).toBe('2.64');
    expect(plan.avisos.join(' ')).not.toMatch(/se recalcula/);
  });

  it('el renglón que no sale de su costo y sus descuentos (un tercer descuento que el ODS no lee) frena el costo', () => {
    const e = base();
    e.lista[0] = { ...e.lista[0], totales: ['2.38', '0.00', '0.00'] }; // 2.50 con un 5 % escondido
    const plan = armarPlanDePrecioEnServidor(e, { kind: 'supplier_cost', proveedor: '00010', costo: '3.00', descuentos: ['0', '0', '0'] }, MOTIVO);
    expect(plan.motivos.join(' ')).toMatch(/tercer descuento/);
    expect(plan.casillas).toEqual([]);
  });

  it('sin motivo no hay plan', () => {
    expect(() => armarPlanDePrecio([base()], { kind: 'markup', markups: ['12', null, null] }, ' ')).toThrow(/motivo/);
  });
});

describe('el plan, casilla por casilla [CPK.1.2]', () => {
  it('cambiar el markup: markup, precio, bitácora al centavo y los tramos desde el costo guardado', () => {
    const [plan] = armarPlanDePrecio([base()], { kind: 'markup', markups: ['13', null, null] }, MOTIVO);
    expect(plan.motivos).toEqual([]);
    expect(casilla(plan, 'kdii', 'c87')).toMatchObject({ anterior: '10.0000', nuevo: '13.0000' });
    expect(casilla(plan, 'kdii', 'c90')).toMatchObject({ anterior: '2.75', nuevo: '2.83' });
    expect(casilla(plan, 'kdii', 'c77')).toBeUndefined(); // el costo no cambia
    expect(casilla(plan, 'kdpv_bitacora_precios', 'c6')).toMatchObject({ renglon: 'PZA', nuevo: '2.7500' });
    expect(casilla(plan, 'kdpv_bitacora_precios', 'c7')).toMatchObject({ nuevo: '2.8250' });
    expect(casilla(plan, 'kdpv_bitacora_precios', 'c8')).toMatchObject({ nuevo: '0.0750' });
    expect(casilla(plan, 'kdpv_bitacora_precios', 'c9')).toMatchObject({ nuevo: MOTIVO });
    expect(casilla(plan, 'kdpv_prod_util', 'c7')).toBeUndefined(); // mismo costo y mismo markup del tramo
    expect(plan.casillas).toHaveLength(6);
  });

  it('un markup que no mueve el centavo no deja bitácora', () => {
    const [plan] = armarPlanDePrecio([base()], { kind: 'markup', markups: ['10.1', null, null] }, MOTIVO); // 2.7525 → 2.75
    expect(casilla(plan, 'kdii', 'c87')).toMatchObject({ nuevo: '10.1000' });
    expect(casilla(plan, 'kdii', 'c90')).toBeUndefined();
    expect(plan.casillas.some((c) => c.tabla === 'kdpv_bitacora_precios')).toBe(false);
  });

  it('cambiar el precio: despeja el markup que lo da exacto', () => {
    const [plan] = armarPlanDePrecio([base()], { kind: 'price', precios: ['2.99', null, null] }, MOTIVO);
    expect(casilla(plan, 'kdii', 'c87')).toMatchObject({ nuevo: '19.6000' });
    expect(casilla(plan, 'kdii', 'c90')).toMatchObject({ nuevo: '2.99' });
  });

  it('el costo del primer proveedor: lista, proveedor de la ficha, costo, precio, bitácora y tramos por la forma del Concentrador', () => {
    const e = base({ proveedor: '00020' });
    const [plan] = armarPlanDePrecio([e], { kind: 'supplier_cost', proveedor: '00010', costo: '3.00', descuentos: ['0', '0', '0'] }, MOTIVO);
    expect(plan.motivos).toEqual([]);
    expect(casilla(plan, 'kdpv_prov_prod', 'c4')).toMatchObject({ renglon: '00010', anterior: '2.50', nuevo: '3.00' });
    expect(casilla(plan, 'kdpv_prov_prod', 'c7')).toMatchObject({ anterior: null, nuevo: '0.00' }); // no se sabe: se escribe
    expect(casilla(plan, 'kdpv_prov_prod', 'c8')).toMatchObject({ anterior: '2.50', nuevo: '3.00' });
    expect(casilla(plan, 'kdii', 'c8')).toMatchObject({ anterior: '00020', nuevo: '00010' });
    expect(casilla(plan, 'kdii', 'c77')).toMatchObject({ anterior: '2.50', nuevo: '3.00' });
    expect(casilla(plan, 'kdii', 'c90')).toMatchObject({ anterior: '2.75', nuevo: '3.30' });
    expect(casilla(plan, 'kdpv_prod_util', 'c7')).toMatchObject({ renglon: 'PZA|0', anterior: '2.63', nuevo: '3.15' });
  });

  it('el costo de un proveedor que no es el primero: cambia su renglón y nada más (desviación declarada)', () => {
    const [plan] = armarPlanDePrecio([base()], { kind: 'supplier_cost', proveedor: '00020', costo: '2.60', descuentos: ['0', '0', '0'] }, MOTIVO);
    expect(plan.avisos.join(' ')).toMatch(/el primer proveedor de la lista es otro \(00010\)/);
    expect(plan.casillas.every((c) => c.tabla === 'kdpv_prov_prod' || (c.tabla === 'kdii' && c.campo === 'c8'))).toBe(true);
    expect(casilla(plan, 'kdpv_prov_prod', 'c4')).toMatchObject({ renglon: '00020', nuevo: '2.60' });
  });

  it('el costo de una sucursal sólo arma su base y conserva su precio y su volumen: los markups absorben (§4.10, D3)', () => {
    const planes = armarPlanDePrecio([base({}, '01'), base({}, '03')], { kind: 'branch_cost', servidor: '03', proveedor: '00010', costo: '2.60', descuentos: ['0', '0', '0'] }, MOTIVO);
    expect(planes.map((p) => p.servidor)).toEqual(['03']);
    const [p03] = planes;
    expect(casilla(p03, 'kdii', 'c77')).toMatchObject({ nuevo: '2.60' });
    expect(casilla(p03, 'kdii', 'c90')).toBeUndefined();
    expect(precioKepler('2.60', casilla(p03, 'kdii', 'c87')?.nuevo ?? '', '0', '0').guardado).toBe('2.75');
    // el volumen tampoco se mueve (D3): el markup del tramo absorbe y su precio no se escribe
    expect(casilla(p03, 'kdpv_prod_util', 'c7')).toBeUndefined();
    expect(casilla(p03, 'kdpv_prod_util', 'c6')).toMatchObject({ renglon: 'PZA|0', anterior: '5.0000', nuevo: '1.1538' });
    expect(precioKepler('2.60', '1.1538', '0', '0').guardado).toBe('2.63');
    expect(p03.casillas.some((c) => c.tabla === 'kdpv_bitacora_precios')).toBe(false);
  });

  it('proponer lo que ya está no escribe nada, aunque un tramo se moviera un centavo por el camino de cálculo', () => {
    const e = base({ costos: ['9.60', '0.00', '0.00'], markups: ['20.0000', '0', '0'], precios: ['11.52', '0.00', '0.00'] });
    e.lista = [{ proveedor: '00010', costo: '10.00', descuentos: ['2.50', '1.50', null], totales: ['9.60', '0.00', '0.00'] }];
    e.tramos = [{ unidad: 'PZA', nivel: '0', markup: '50.0000', precio: '14.41' }]; // lo guardó la forma del Concentrador
    const [plan] = armarPlanDePrecio([e], { kind: 'markup', markups: e.ficha.markups }, MOTIVO);
    expect(plan.casillas).toEqual([]);
    expect(plan.avisos.join(' ')).toMatch(/no hay nada que escribir/);
  });

  it('la ficha desalineada con su lista se avisa: Kepler copia el costo al guardar y el precio se mueve', () => {
    const e = base({ costos: ['2.40', '0.00', '0.00'], precios: ['2.64', '0.00', '0.00'] }); // 2.40 × 1.10
    const [plan] = armarPlanDePrecio([e], { kind: 'markup', markups: ['10.0000', null, null] }, MOTIVO);
    expect(plan.avisos.join(' ')).toMatch(/el costo de la ficha por pieza no es el de la lista del proveedor/);
    expect(casilla(plan, 'kdii', 'c77')).toMatchObject({ anterior: '2.40', nuevo: '2.50' });
    expect(casilla(plan, 'kdii', 'c90')).toMatchObject({ anterior: '2.64', nuevo: '2.75' });
  });

  // 2026-12-23: con el testigo del 2026-12-20, 15 producto × sucursal habilitados tenían una unidad sin costo en la
  // lista; cualquier propuesta habría bajado su precio de la ficha a 0. Francisco pidió frenarlos.
  it('una unidad de la ficha sin costo en la lista frena: Kepler dejaría su precio en 0 al guardar', () => {
    // La caja tiene factor, costo y precio en la ficha (25.00 × 1.10 = 27.50), pero el renglón de la lista no trae su costo.
    const ficha = { unidades: ['PZA', 'CJA', null] as [string, string, null], factores: ['1', '10', '0.00'] as [string, string, string],
      costos: ['2.50', '25.00', '0.00'] as [string, string, string], markups: ['10.0000', '10.0000', '0.0000'] as [string, string, string],
      precios: ['2.75', '27.50', '0.00'] as [string, string, string] };
    const propuestas: PropuestaDePrecio[] = [{ kind: 'markup', markups: ['12', null, null] }, { kind: 'price', precios: ['2.80', null, null] }];
    for (const totalDeLaCaja of ['0.00', null]) {
      const e = base(ficha);
      e.lista[0] = { ...e.lista[0], totales: ['2.50', totalDeLaCaja, '0.00'] };
      for (const propuesta of propuestas) {
        const [plan] = armarPlanDePrecio([e], propuesta, MOTIVO);
        expect(plan.motivos).toEqual(['la lista del proveedor no trae costo por caja: al guardar, Kepler dejaría ese precio en 0; corrige la lista en Kepler antes de proponer']);
        expect(plan.casillas).toEqual([]);
      }
    }
    // Con el costo en la lista, la misma ficha sí se propone.
    const bien = base(ficha);
    bien.lista[0] = { ...bien.lista[0], totales: ['2.50', '25.00', '0.00'] };
    expect(armarPlanDePrecio([bien], propuestas[0], MOTIVO)[0].motivos).toEqual([]);
  });

  it('el motivo nombra las unidades como frase y sin repetir un nombre', () => {
    const lista = (e: EstadoDePrecioEnServidor) => { e.lista[0] = { ...e.lista[0], totales: [null, null, null] }; return e; };
    const tres = lista(base({ unidades: ['PZA', 'PAQ', 'CJA'], factores: ['1', '10', '100'], costos: ['2.50', '25.00', '250.00'],
      markups: ['10.0000', '10.0000', '10.0000'], precios: ['2.75', '27.50', '275.00'] }));
    expect(armarPlanDePrecio([tres], { kind: 'markup', markups: ['12', null, null] }, MOTIVO)[0].motivos.join(' '))
      .toMatch(/no trae costo por pieza, paquete y caja:/);
    const repetida = lista(base({ unidades: ['PZA', 'PZA', 'CJA'], factores: ['1', '10', '100'], costos: ['2.50', '25.00', '250.00'],
      markups: ['10.0000', '10.0000', '10.0000'], precios: ['2.75', '27.50', '275.00'] }));
    expect(armarPlanDePrecio([repetida], { kind: 'markup', markups: ['12', null, null] }, MOTIVO)[0].motivos.join(' '))
      .toMatch(/no trae costo por pieza y caja:/);
  });
});

describe('fichasDistintasEntreServidores [CPK.1.2]', () => {
  it('compara números como números', () => {
    expect(fichasDistintasEntreServidores([base({}, '01'), base({ costos: ['2.5', '0', '0'] }, '02')])).toEqual([]);
    expect(fichasDistintasEntreServidores([base({}, '01'), base({ precios: ['2.80', '0.00', '0.00'] }, '02')])).toEqual(['precios']);
    expect(fichasDistintasEntreServidores([base()])).toEqual([]);
  });
});

describe('una ficha que repite la unidad (paquete, paquete y caja)', () => {
  // Costo 40 y 320 (factor 8), IEPS 8 % incluido. A mano: 40 × 1.22 × 1.08 = 52.704; 320 × 1.13 × 1.08 = 390.528.
  const repetida = () => {
    const e = base({
      unidades: ['PAQ', 'PAQ', 'CJA'], factores: ['1', '1.00', '8.00'], costos: ['40', '40.00', '320.00'],
      markups: ['21.0000', '21.0000', '12.0000'], precios: ['52.27', '52.27', '387.07'], ieps: '-8.0000',
    });
    e.lista = [{ proveedor: '00010', costo: '320.00', descuentos: ['0.00', '0.00', null], totales: ['40.00', '40.00', '320.00'] }];
    e.tramos = [];
    return e;
  };
  it('mueve las dos casillas de la ficha y deja un solo renglón del historial por unidad', () => {
    const p = armarPlanDePrecioEnServidor(repetida(), { kind: 'markup', markups: ['22', '22', '13'] }, MOTIVO);
    expect(p.motivos).toEqual([]);
    expect(['c90', 'c91', 'c92'].map((c) => casilla(p, 'kdii', c)?.nuevo)).toEqual(['52.70', '52.70', '390.53']);
    expect(p.casillas.filter((c) => c.tabla === 'kdpv_bitacora_precios').map((c) => `${c.renglon} ${c.campo}`))
      .toEqual(['PAQ c6', 'PAQ c7', 'PAQ c8', 'PAQ c9', 'CJA c6', 'CJA c7', 'CJA c8', 'CJA c9']);
  });
  it('ninguna casilla sale dos veces: el registro no admite dos iguales', () => {
    const p = armarPlanDePrecioEnServidor(repetida(), { kind: 'markup', markups: ['22', '22', '13'] }, MOTIVO);
    const llaves = p.casillas.map((c) => [c.servidor, c.tabla, c.renglon, c.campo].join('|'));
    expect(new Set(llaves).size).toBe(llaves.length);
  });
  it('si sólo cambia la segunda, su renglón sí queda', () => {
    const p = armarPlanDePrecioEnServidor(repetida(), { kind: 'markup', markups: [null, '22', null] }, MOTIVO);
    expect(p.casillas.filter((c) => c.tabla === 'kdpv_bitacora_precios').map((c) => c.campo)).toEqual(['c6', 'c7', 'c8', 'c9']);
  });
});
