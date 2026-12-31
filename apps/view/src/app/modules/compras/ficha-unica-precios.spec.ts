import { warehouseName, type ProductPriceServerStateDto, type ProductPriceSheetDto, type ProductPriceSheetPriceDto } from '@megadulces/contracts';
import {
  aMediasTexto, bloquesDeLaCaptura, bloquesDelCambio, detalleDelPlan, fichaPorProponer, frenosEnLaTabla, hastaDelNivel, masCaros, pasosDeCaptura, ponerAlDia, porPieza,
  tambienCambia, tocada, unidadesDeHoy, type UnidadDeFicha,
} from './ficha-unica-precios';

/** `[CPK.1.8.5]` Lo esperado sale de la ficha (§4.18, con su ejemplo de $40.00) y del vocabulario, no del código. Datos inventados. */

const ESTADO = (server: string, desde2 = '10'): ProductPriceServerStateDto => ({
  server, description: 'Producto', supplier_code: 'PR1', units: ['PZA', 'CJA', 'CJA'], factors: ['1', '24', '24'], costs: ['40', '960', '960'],
  markups: ['21', '15', '15'], prices: ['48.40', '1104', '1104'], iva: '0', ieps: '0', supplier_rows: [],
  tiers: [{ unit: 'PZA', level: '1', from: desde2, to: '999999', markup: '12', price: '44.80' }, { unit: 'PZA', level: '0', from: '3', to: '9', markup: '15', price: '46.00' }],
});
const precio = (o: Partial<ProductPriceSheetPriceDto>): ProductPriceSheetPriceDto =>
  ({ origin: 'suggested', base_markup: '18.0000', exact_price: '47.20', markup: '18.7500', price: '47.50', not_rounded: null, suggested_price: null, ...o });
const SHEET: ProductPriceSheetDto = {
  rule: { mode: '50_arriba', cap_pct: '2.000' },
  units: [{ unit: 'PZA', today: { markup: '21.0000', price: '48.40' }, normal: precio({}), levels: [
    { ...precio({ base_markup: '12.0000', markup: '12.5000', price: '45.00' }), from: '3', to: '9', today: { markup: '15', price: '46.00' } },
    { ...precio({ origin: 'manual', base_markup: '9.0000', markup: '9.0000', price: '43.60', suggested_price: '44.00' }), from: '10', to: null, today: { markup: '12', price: '44.80' } },
  ] }],
  also_changes: [{ unit: 'CJA', range: null, before: '1104', after: '1127' }],
  capture_order: [{ what: 'levels', unit: 'PZA' }, { what: 'sheet', unit: null }],
};
const hoy = () => unidadesDeHoy([ESTADO('00')]);
const con = (fn: (u: UnidadDeFicha) => UnidadDeFicha) => hoy().map((u, i) => (i ? u : fn(u)));

const UNIDADES = ['PZA', 'CJA', 'CJA'];

describe('[CPK.1.8.5] lo que se teclea', () => {
  it('hoy viene puesto, de menor a mayor; una unidad repetida sale una vez; sin tocar no hay nada que proponer', () => {
    const us = hoy();
    expect(us.map((u) => [u.unidad, u.factor, u.niveles.map((x) => x.desde)])).toEqual([['PZA', null, ['3', '10']], ['CJA', 24, []]]);
    expect(us.some((u, i) => tocada(u, us[i]))).toBe(false);
    expect(fichaPorProponer(us, us)).toEqual({ sheet: null, falta: null });
  });

  it('si una sucursal tiene otra escala, manda la que tienen más, como en el servidor', () => {
    expect(unidadesDeHoy([ESTADO('00', '12'), ESTADO('01'), ESTADO('02')])[0].niveles[1].desde).toBe('10');
  });

  it('sólo viaja la unidad tocada, y sus niveles sólo si se tocó alguno', () => {
    const manda = (fn: (u: UnidadDeFicha) => UnidadDeFicha) => fichaPorProponer(con(fn), hoy()).sheet;
    expect(manda((u) => ({ ...u, normal: { campo: 'markup', valor: '18 %' } }))).toEqual([{ unit: 'PZA', markup: '18' }]);
    expect(manda((u) => ({ ...u, normal: { campo: 'precio', valor: '$47.50' } }))).toEqual([{ unit: 'PZA', price: '47.50' }]);
    expect(manda((u) => ({ ...u, redondear: true }))).toEqual([{ unit: 'PZA', round: true }]);
    // Lo tecleado manda sobre «Redondear»: el servidor no acepta los dos.
    expect(manda((u) => ({ ...u, redondear: true, normal: { campo: 'markup', valor: '18' } }))).toEqual([{ unit: 'PZA', markup: '18' }]);
    // Una cantidad cambiada dice de qué nivel de hoy viene: de ahí sale su distancia.
    expect(manda((u) => ({ ...u, niveles: [{ ...u.niveles[0], desde: '5' }, { ...u.niveles[1], tecleado: { campo: 'precio', valor: '43.60' } }] }))).toEqual([
      { unit: 'PZA', levels: [{ from: '5', to: '9', from_today: '3' }, { from: '10', to: null, price: '43.60' }] }]);
    expect(manda((u) => ({ ...u, niveles: [u.niveles[0]] }))).toEqual([{ unit: 'PZA', levels: [{ from: '3', to: null }] }]);
  });

  it('⛔ algo a medias no pide precios y dice de qué unidad es', () => {
    const falta = (fn: (u: UnidadDeFicha) => UnidadDeFicha) => fichaPorProponer(con(fn), hoy());
    expect(falta((u) => ({ ...u, normal: { campo: 'markup', valor: 'doce' } }))).toEqual({ sheet: null, falta: 'Revisa el precio normal de pieza: no es un número.' });
    for (const malo of [{ desde: '' }, { desde: '3.5' }, { tecleado: { campo: 'markup' as const, valor: 'x' } }])
      expect(falta((u) => ({ ...u, niveles: [{ ...u.niveles[0], ...malo }, u.niveles[1]] })).falta).toBe('Falta completar un nivel de pieza.');
    expect(falta((u) => ({ ...u, niveles: [...u.niveles, { clave: 9, desde: '20', tecleado: null, hoy: null }] })).falta).toBe('Falta completar un nivel de pieza.');
  });

  it('«hasta» sale del siguiente «desde», aunque se tecleen en otro orden', () => {
    const ns = [{ clave: 1, desde: '10', tecleado: null, hoy: null }, { clave: 2, desde: '3', tecleado: null, hoy: null }];
    expect(ns.map((x) => hastaDelNivel(ns, x))).toEqual([null, 9]);
  });
});

describe('[CPK.1.8.5] cómo se lee la tabla', () => {
  const us = con((u) => ({ ...u, normal: { campo: 'markup', valor: '18' }, niveles: [u.niveles[0], { ...u.niveles[1], tecleado: { campo: 'markup', valor: '9' } }] }));

  it('hoy contra nuevo, con lo sugerido y lo puesto a mano; dice qué se tecleó cuando el redondeo lo mueve', () => {
    const [pza, cja] = bloquesDeLaCaptura(us, hoy(), SHEET);
    expect(pza.renglones.map((r) => [r.rotulo, r.hoyPrecio, r.markup, r.precio, r.marca, r.nota])).toEqual([
      ['Normal', '$48.40', '18.75', '47.50', 'sugerido', null], ['3 a 9', '$46.00', '12.5', '45.00', 'sugerido', null],
      ['10 en adelante', '$44.80', '9', '43.60', 'a_mano', 'La Suite sugería $44.00']]);
    expect(pza.lineaDelMarkup).toBe('Tecleaste 18 %. Con el precio en $47.50 queda en 18.75 %.');
    // La unidad que no se tocó dice lo de hoy, y cuánto sale por pieza.
    expect([cja.titulo, cja.renglones[0].precio, cja.renglones[0].marca, cja.renglones[0].porPieza]).toEqual(['Caja de 24', '1104.00', 'igual', '$46.00 por pieza']);
  });

  it('⛔ sin respuesta del servidor no enseña un precio viejo: sólo lo que se tecleó', () => {
    const [pza] = bloquesDeLaCaptura(us, hoy(), null);
    expect(pza.renglones.map((r) => [r.markup, r.precio, r.marca])).toEqual([['18', '', 'por_calcular'], ['', '', 'por_calcular'], ['9', '', 'por_calcular']]);
    expect(pza.lineaDelMarkup).toBeNull();
  });

  it('por qué un precio se quedó sin redondear', () => {
    const nota = (not_rounded: ProductPriceSheetPriceDto['not_rounded']) =>
      bloquesDeLaCaptura(us, hoy(), { ...SHEET, units: [{ ...SHEET.units[0], normal: precio({ not_rounded }) }] })[0].renglones[0].nota;
    expect([nota('cap'), nota('tie'), nota('no_markup')]).toEqual(['Sin redondear: subiría más de 2 %', 'Sin redondear: costaría lo mismo que el renglón de arriba', 'Sin redondear: ningún markup da ese precio exacto']);
  });

  it('quien aprueba lee lo mismo, y cuántos niveles se quitan', () => {
    const [b] = bloquesDelCambio(SHEET, { scales: [{ unit: 'PZA', removed: 1, levels: [] }], published: [] }, UNIDADES);
    expect(b.renglones.map((r) => [r.rotulo, r.hoyPrecio, r.markup, r.precio, r.marca])).toEqual([
      ['Normal', '$48.40', '18.75 %', '$47.50', 'sugerido'], ['3 a 9', '$46.00', '12.5 %', '$45.00', 'sugerido'], ['10 en adelante', '$44.80', '9 %', '$43.60', 'a_mano']]);
    expect([b.lineaDelMarkup, b.seQuitan]).toEqual(['Se tecleó 18 %. Con el precio en $47.50 queda en 18.75 %.', 1]);
    const redondeado = { ...SHEET, units: [{ ...SHEET.units[0], today: { markup: '18.0000', price: '47.20' } }] };
    expect(bloquesDelCambio(redondeado, null, UNIDADES)[0].lineaDelMarkup).toBe('El markup de hoy es 18 %. Con el precio en $47.50 queda en 18.75 %.');
  });

  it('lo que Kepler mueve de paso se dice con su unidad; el precio por pieza sólo en unidades mayores', () => {
    expect(tambienCambia(SHEET)).toEqual([{ clave: 'CJA|', que: 'Caja, precio normal', antes: '$1,104.00', despues: '$1,127.00' }]);
    expect(porPieza('48.40', 1, 'PZA')).toBeNull();
    expect(porPieza('', 24, 'PZA')).toBeNull();
  });

  it('⛔ el detalle no pierde los niveles que sólo se recalculan', () => {
    const f = (row_key: string, field: string, old_value: string, new_value: string) => ({ server: '00', table: 'kdpv_prod_util' as const, row_key, field, old_value, new_value });
    const r = detalleDelPlan([{ server: '00', blockers: [], notices: [], fields: [
      f('PZA|0', 'c4', '3', '3'), f('PZA|0', 'c5', '9', '9'), f('PZA|0', 'c6', '15', '12.5'), f('PZA|0', 'c7', '46', '45'), f('CJA|1', 'c7', '1000', '1020')] }], ['PZA', 'CJA', null], {});
    expect(r.map((x) => [x.rotulo, x.antes, x.despues])).toEqual([['Tramo 1 · caja · precio', '$1,000.00', '$1,020.00'], ['Pieza', '3 a 9 · 15 % · $46.00', '3 a 9 · 12.5 % · $45.00']]);
  });
});

describe('[CPK.1.8.5] la captura en Kepler', () => {
  const VOLUMEN = { scales: [{ unit: 'PZA', removed: 0, levels: [{ from: '3', to: '9', markup: '12.5', price: '45' }, { from: '10', to: '999999', markup: '9', price: '43.6' }] }], published: [] };
  type E = 'seen' | 'missing' | 'incomplete' | 'other' | 'no_data';
  const captura = (niveles: E[], ficha: E[]) => ({ dearer: [], steps: [
    { what: 'levels' as const, unit: 'PZA', servers: niveles.map((state, i) => ({ server: `0${i}`, state })) }, { what: 'sheet' as const, unit: null, servers: ficha.map((state, i) => ({ server: `0${i}`, state })) }] });

  it('los pasos van en el orden del servidor, con cuatro decimales y el precio que debe salir', () => {
    const p = pasosDeCaptura(SHEET, VOLUMEN, captura(['missing', 'missing'], ['missing', 'missing']), UNIDADES);
    expect(p.map((x) => [x.titulo, x.avance, x.espera])).toEqual([['Precio por volumen · pieza', null, true], ['Ficha del producto', null, false]]);
    expect(p[0].teclas.map((t) => [t.desde, t.hasta, t.porcentaje, t.precio])).toEqual([['3', '9', '12.5000', '$45.00'], ['10', '999999', '9.0000', '$43.60']]);
    expect(p[1].teclas.map((t) => [t.que, t.porcentaje, t.precio])).toEqual([['Pieza', '18.7500', '$47.50']]);
  });

  it('⛔ dice en cuántas se vio y dónde falta, y sólo deja de pedir espera con todas', () => {
    const [a] = pasosDeCaptura(SHEET, VOLUMEN, captura(['seen', 'missing', 'incomplete', 'other', 'no_data'], ['missing']), UNIDADES);
    expect(a.avance).toBe(`Visto en 1 de 5: falta en ${warehouseName('01')} · incompleto en ${warehouseName('02')} · con otro valor en ${warehouseName('03')} · sin dato en ${warehouseName('04')}`);
    expect(a.espera).toBe(true);
    const [b] = pasosDeCaptura(SHEET, VOLUMEN, captura(['seen', 'seen'], ['missing', 'missing']), UNIDADES);
    expect([b.avance, b.completo, b.espera]).toEqual(['Visto en las 2', true, false]);
    expect(pasosDeCaptura(SHEET, VOLUMEN, null, UNIDADES)[0].espera).toBe(true); // sin dato no se da por visto
  });

  it('un nivel más caro que el normal se dice con la sucursal y qué hacer', () => {
    expect(masCaros({ steps: [], dearer: [{ server: '01', unit: 'PZA', from: '3', level_price: '48', normal_price: '47.5' }] }))
      .toEqual([`${warehouseName('01')}: pieza desde 3 cuesta $48.00, más que el precio normal de $47.50. Captura ahí lo que falta.`]);
  });

  it('lo mismo en varias sucursales se dice una vez; si es distinto, aparte', () => {
    const caro = (server: string, normal_price = '47.5') => ({ server, unit: 'PZA', from: '3', level_price: '48', normal_price });
    const pasos = (ss: string[]) => [{ what: 'sheet' as const, unit: null, servers: ss.map((server) => ({ server, state: 'seen' as const })) }];
    const dice = (n: string) => `pieza desde 3 cuesta $48.00, más que el precio normal de $${n}. Captura ahí lo que falta.`;
    expect(masCaros({ steps: pasos(['00', '01', '02']), dearer: ['00', '01', '02'].map((s) => caro(s)) })).toEqual([`En las 3 sucursales: ${dice('47.50')}`]);
    expect(masCaros({ steps: pasos(['00', '01', '02']), dearer: [caro('00'), caro('01'), caro('02', '47')] }))
      .toEqual([`${warehouseName('00')}, ${warehouseName('01')}: ${dice('47.50')}`, `${warehouseName('02')}: ${dice('47.00')}`]);
  });

  it('si Kepler cambió, «Hoy» se pone al día y lo tecleado se queda', () => {
    const antes = hoy(), nuevo = ESTADO('00', '12'); nuevo.markups = ['24', '16', '16']; nuevo.prices = ['49.60', '1113.60', '1113.60'];
    nuevo.tiers = nuevo.tiers.map((x) => (x.from === '3' ? { ...x, markup: '16', price: '46.40' } : x));
    const ahora = unidadesDeHoy([nuevo]);
    const [pza, cja] = antes;
    const tecleado: UnidadDeFicha = { ...pza, normal: { campo: 'markup', valor: '18' } };
    const r = ponerAlDia([tecleado, cja], antes, ahora);
    expect(r[0]).toMatchObject({ hoy: { markup: '24', precio: '49.60' }, normal: { campo: 'markup', valor: '18' } });
    expect(r[0].niveles).toBe(ahora[0].niveles);
    expect(r[1]).toBe(ahora[1]);
    // El nivel de 10 ya no existe en Kepler: queda como nuevo, con lo tecleado, y ningún renglón repite su identidad.
    const conNivel: UnidadDeFicha = { ...pza, niveles: pza.niveles.map((x) => (x.desde === '10' ? { ...x, tecleado: { campo: 'precio', valor: '44' } } : x)) };
    const s = ponerAlDia([conNivel, cja], antes, ahora)[0].niveles;
    expect(s.map((x) => [x.desde, x.hoy?.desde ?? null, x.tecleado?.valor ?? null])).toEqual([['3', '3', null], ['10', null, '44']]);
    expect(s[0].hoy).toEqual({ desde: '3', markup: '16', precio: '46.40' });
    expect(new Set(s.map((x) => x.clave)).size).toBe(2);
  });

  it('a medias se marca sólo si pasa de un día', () => {
    const ahora = Date.parse('2026-12-30T18:00:00Z');
    expect(aMediasTexto('2026-12-29T18:00:00Z', ahora)).toBeNull(); // justo un día
    expect(aMediasTexto('2026-12-29T17:59:00Z', ahora)).toBe('A medias en Kepler desde hace un día');
    expect(aMediasTexto('2026-12-27T10:00:00Z', ahora)).toBe('A medias en Kepler desde hace 3 días');
    expect(aMediasTexto(null, ahora)).toBeNull();
  });

  it('quien aprueba y quien captura ven la unidad base primero, aunque el plan venga en otro orden', () => {
    const caja = { ...SHEET.units[0], unit: 'CJA', levels: [], normal: precio({ price: '900.00' }) };
    const alReves = { ...SHEET, units: [caja, SHEET.units[0]] };
    expect(bloquesDelCambio(alReves, null, UNIDADES).map((b) => b.unidad)).toEqual(['PZA', 'CJA']);
    expect(pasosDeCaptura(alReves, VOLUMEN, null, UNIDADES).find((p) => p.clave === 'sheet|')?.teclas.map((x) => x.clave)).toEqual(['PZA', 'CJA']);
  });

  it('una sugerencia que deja el precio y el markup de hoy se lee «Como hoy»; si cambia el markup, no', () => {
    const con = (n: Record<string, unknown>) => bloquesDelCambio({ ...SHEET, units: [{ ...SHEET.units[0], normal: precio({ price: '48.40', ...n }) }] }, null, UNIDADES)[0].renglones[0].marca;
    expect(con({ markup: '21.0000' })).toBe('igual');
    expect(con({ markup: '20.0000' })).toBe('sugerido');
    expect(con({ markup: '21.0000', origin: 'manual' })).toBe('a_mano');
  });

  it('sólo el renglón incompleto dice que falta; los demás esperan', () => {
    const us = hoy().map((u, i) => (i ? u : { ...u, niveles: [...u.niveles, { clave: 9, desde: '20', tecleado: null, hoy: null }] }));
    expect(bloquesDeLaCaptura(us, hoy(), null)[0].renglones.map((r) => r.marca)).toEqual([...us[0].niveles.map(() => 'por_calcular'), 'falta']);
  });
});

describe('[CPK.1.9.4] que suelto no salga más barato que por caja', () => {
  // La caja de 24 a $1,104.00 sale a $46.00 por pieza; con 0.5 %, la pieza no puede costar menos de $46.23.
  const unidad = (extra: Partial<ProductPriceSheetDto['units'][number]['levels'][number]>): ProductPriceSheetDto['units'][number] => ({
    unit: 'PZA', today: { markup: '21.0000', price: '48.40' }, normal: precio({ origin: 'same', base_markup: '21.0000', markup: '21.0000', price: '48.40' }),
    levels: [{ ...precio({}), from: '3', to: null, today: { markup: '15', price: '46.00' }, ...extra }] });
  const freno = { unit: 'PZA', from: '3', price: '46.00', minimum: '46.23', suggested_price: '46.50', larger_unit: 'CJA', price_by_larger: '46.00', server: null };
  const subio = { origin: 'suggested' as const, markup: '16.2500', price: '46.50', raised: { before: '46.00', minimum: '46.23' } };
  const hojaCon = (extra: Parameters<typeof unidad>[0], frenos?: (typeof freno | (Omit<typeof freno, 'suggested_price' | 'server'> & { suggested_price: string | null; server: string | null }))[]): ProductPriceSheetDto =>
    ({ ...SHEET, min_unit_gap_pct: '0.500', units: [unidad(extra)], also_changes: [], ...(frenos ? { unit_gap_brakes: frenos } : {}) });
  const unNivel = () => hoy().map((u, i) => (i ? u : { ...u, niveles: [u.niveles[0]] }));

  it('lo que la Suite subió lo dice en su renglón, y quien aprueba lo lee igual', () => {
    const nota = 'Iba a quedar en $46.00: subió para que convenga comprar por caja';
    const [b] = bloquesDeLaCaptura(unNivel(), hoy(), hojaCon(subio));
    expect(b.renglones[1]).toMatchObject({ precio: '46.50', marca: 'sugerido', nota, freno: null });
    expect(bloquesDelCambio(hojaCon(subio), null, UNIDADES)[0].renglones[1].nota).toBe(nota);
    const exacto = bloquesDeLaCaptura(unNivel(), hoy(), hojaCon({ ...subio, price: '46.23', not_rounded: 'tie' }))[0].renglones[1].nota;
    expect(exacto).toBe(`${nota}. Sin redondear: costaría lo mismo que el renglón de arriba`);
  });

  it('⛔ una unidad que nadie tocó también se ve si la Suite la corrigió; sin cálculo, sigue como hoy', () => {
    const us = hoy(), [b] = bloquesDeLaCaptura(us, us, { ...SHEET, units: [{ ...unidad({}), levels: [{ ...precio(subio), from: '3', to: '9', today: null }, { ...precio({ origin: 'same', markup: '12', price: '44.80' }), from: '10', to: null, today: { markup: '12', price: '44.80' } }] }] });
    expect(b).toMatchObject({ tocada: false });
    expect(b.renglones.map((r) => [r.precio, r.marca])).toEqual([['48.40', 'igual'], ['46.50', 'sugerido'], ['44.80', 'igual']]);
    expect(bloquesDeLaCaptura(us, us, null)[0].renglones[1]).toMatchObject({ precio: '46.00', marca: 'igual', nota: null });
  });

  it('lo tecleado abajo dice cuánto debe costar, por qué y con qué se arregla', () => {
    const lee = (f: Parameters<typeof hojaCon>[1]) => bloquesDeLaCaptura(unNivel(), hoy(), hojaCon({ origin: 'manual', price: '46.00' }, f))[0].renglones.map((r) => r.freno);
    expect(lee([freno])).toEqual([null, { texto: 'Debe costar al menos $46.23: por caja sale a $46.00 por pieza, más 0.5 %', poner: '46.50' }]);
    expect(lee([{ ...freno, server: '03' }])[1]?.texto).toBe(`Debe costar al menos $46.23: por caja sale a $46.00 por pieza en ${warehouseName('03')}, más 0.5 %`);
    expect(lee([{ ...freno, from: null as never, suggested_price: null }])).toEqual([{ texto: 'Debe costar al menos $46.23: por caja sale a $46.00 por pieza, más 0.5 %', poner: null }, null]);
    expect(lee([{ ...freno, unit: 'CJA' }])).toEqual([null, null]);
  });

  it('abajo no se repite lo que se arregla en la tabla; si algo más frena, sí', () => {
    expect(frenosEnLaTabla(hojaCon({}, [freno]), 1)).toBe(1);
    expect(frenosEnLaTabla(hojaCon({}, [freno]), 2)).toBe(0);
    expect(frenosEnLaTabla(hojaCon({}, [{ ...freno, suggested_price: null }]), 1)).toBe(0);
    expect(frenosEnLaTabla(hojaCon({}), 0)).toBe(0);
    expect(frenosEnLaTabla(null, 1)).toBe(0);
  });
});
