import type { EnCursoTemporada, LuzEnCurso, LuzSucursalEnCurso, TotalesEnCurso } from '@megadulces/contracts';
import {
  avisosEnCurso, cantidadConUnidad, cantidadDe, cuentasPorLuz, dineroCorto, filasDeLaLuz, fraseEnCurso, ligaAPedido, lineaDeLaTemporada,
  lucesDeLaTira, luzInicial, ofreceEnCurso, porDinero, rematePorSucursal, resumenDeLuz, seCuentanEnOtra, sucursalesDeLaTemporada,
  totalDeFilas,
} from './temporadas-en-curso';

/**
 * `[PQ.97]` R1 C3 — Las reglas de la pantalla «En curso». Productos, cifras y totales inventados (el repo es público);
 * cada valor esperado está escrito a mano en el comentario de su caso, no copiado de lo que devuelve el código.
 * Nombres de sucursal: 01 Padre Hidalgo, 05 Zamora Centro, 08 Morelia Abastos, 00 CEDIS.
 */

const suc = (almacen: string, x: Partial<LuzSucursalEnCurso> = {}): LuzSucursalEnCurso => ({
  almacen, tipo: almacen === '00' ? 'cedis' : 'tienda', existencia: 0, en_camino: 0, demanda_resto: 0, falta: 0, sobra: 0, remate: 0,
  envia: 0, recibe: 0, del_cedis: 0, falta_dinero: 0, sobra_dinero: 0, remate_dinero: 0, envia_dinero: 0, ...x,
});

const prod = (sku: string, x: Partial<LuzEnCurso> = {}): LuzEnCurso => ({
  sku, nombre: `Producto ${sku}`, grupo: 'confirmado', medido: true, motivo: null, existencia: 0, en_camino: 0, venta_u14: 0,
  demanda_resto: 0, demanda_cola: 0, precio: 10, costo: 6, costo_de_lo_que_viene: false, falta: 0, sobra: 0, remate: 0, movible: 0,
  falta_dinero: 0, sobra_dinero: 0, remate_dinero: 0, movible_dinero: 0, existencia_dinero: 0, se_cuenta_en: null,
  unidad_mezclada: false, unidad: 'pieza', sucursales: [], ...x,
});

// A: le faltan 300 pz a $10 = $3,000 (Padre Hidalgo 100 = $1,000; Morelia Abastos 200 = $2,000).
// B: le faltan 0.4 pz = $4 (menos de una pieza: queda a un clic).
// C: sobran 500 pz a $6 = $3,000 y 200 van a remate = $1,200, todo en Zamora Centro.
// D: por kilo; sobran 12.5 kg a $40 = $500 y los mismos 12.5 kg a remate, en el CEDIS.
// E: se mueven 30 pz de Zamora Centro a Morelia Abastos, a $6 = $180.
// F y G: por decidir, con $600 y $5,000 de existencia a costo. H: confirmado sin existencia leída (sin medir).
// I: le faltan 50 pz, pero se cuenta en San Valentín 2027 (D12): no suma aquí. J: sobran 10 pz sin costo.
const A = prod('A', { falta: 300, falta_dinero: 3000, venta_u14: 120, sucursales: [
  suc('01', { falta: 100, falta_dinero: 1000 }), suc('08', { falta: 200, falta_dinero: 2000 }), suc('00', { existencia: 0 }),
] });
const B = prod('B', { falta: 0.4, falta_dinero: 4, sucursales: [suc('01', { falta: 0.4, falta_dinero: 4 })] });
const C = prod('C', { sobra: 500, sobra_dinero: 3000, remate: 200, remate_dinero: 1200, sucursales: [
  suc('05', { sobra: 500, sobra_dinero: 3000, remate: 200, remate_dinero: 1200 }),
] });
const D = prod('D', { unidad: 'kilo', costo: 40, sobra: 12.5, sobra_dinero: 500, remate: 12.5, remate_dinero: 500, sucursales: [
  suc('00', { sobra: 12.5, sobra_dinero: 500, remate: 12.5, remate_dinero: 500 }),
] });
const E = prod('E', { movible: 30, movible_dinero: 180, sucursales: [
  suc('05', { envia: 30, envia_dinero: 180 }), suc('08', { recibe: 30 }),
] });
const F = prod('F', { grupo: 'por_decidir', existencia: 100, existencia_dinero: 600, sucursales: [suc('01', { existencia: 100 })] });
const G = prod('G', { grupo: 'por_decidir', existencia: 800, existencia_dinero: 5000, sucursales: [suc('05', { existencia: 800 })] });
const H = prod('H', { medido: false, motivo: 'sin_existencia', existencia: null, existencia_dinero: null, falta: null, sobra: null,
  remate: null, movible: null, falta_dinero: null, sobra_dinero: null, remate_dinero: null, movible_dinero: null, venta_u14: 9 });
const I = prod('I', { falta: 50, falta_dinero: 500, se_cuenta_en: { season_date_id: 'sd-sv', temporada: 'San Valentín', year: 2027 },
  sucursales: [suc('08', { falta: 50, falta_dinero: 500 })] });
const J = prod('J', { costo: null, sobra: 10, sobra_dinero: null, sucursales: [suc('01', { sobra: 10, sobra_dinero: null })] });
const PS = [A, B, C, D, E, F, G, H, I, J];
const skus = (fs: readonly { sku: string }[]): string[] => fs.map((f) => f.sku);

describe('qué producto va en cada lista', () => {
  it('cuenta los productos de cada luz sin los que se cuentan en otra temporada (D12)', () => {
    // Falta A y B (I no) · Por decidir F y G · Movible E · Sobra C, D y J · Remate C y D · Sin medir H.
    expect(cuentasPorLuz(PS)).toEqual({ falta: 2, por_decidir: 2, movible: 1, sobra: 3, remate: 2, sin_medir: 1 });
  });

  it('Falta en la red: dónde falta, de la sucursal que más a la que menos; menos de una pieza queda a un clic (D7)', () => {
    const fs = filasDeLaLuz(PS, 'falta');
    expect(skus(fs)).toEqual(['A', 'B']);
    expect(fs[0]).toMatchObject({ cantidad: 300, dinero: 3000, donde: 'Morelia Abastos 200 pz · Padre Hidalgo 100 pz', menor: false });
    expect(fs[1].menor).toBe(true);
  });

  it('D7: una falta de menos de una pieza queda a un clic aunque valga más de $1,000', () => {
    // 0.5 pz de un producto de $3,000 = $1,500: por dinero no es menor; por ser menos de una pieza, sí.
    const caro = prod('Z', { precio: 3000, falta: 0.5, falta_dinero: 1500, sucursales: [suc('01', { falta: 0.5, falta_dinero: 1500 })] });
    expect(filasDeLaLuz([caro], 'falta')[0].menor).toBe(true);
  });

  it('con una sucursal elegida, la cantidad y el dinero son los de esa sucursal', () => {
    // Morelia Abastos: sólo A, con 200 pz y $2,000 (I se cuenta en otra temporada).
    expect(filasDeLaLuz(PS, 'falta', '08').map((f) => [f.sku, f.cantidad, f.dinero, f.donde])).toEqual([['A', 200, 2000, '']]);
  });

  it('Sobra por dinero: lo que no tiene costo va al final y el pie lo cuenta aparte', () => {
    // C $3,000 · D $500 · J sin costo. Total $3,500, con 1 sin dinero.
    const fs = filasDeLaLuz(PS, 'sobra').sort(porDinero);
    expect(skus(fs)).toEqual(['C', 'D', 'J']);
    expect(fs.map((f) => f.menor)).toEqual([false, true, false]);
    expect(totalDeFilas(fs)).toEqual({ dinero: 3500, sinDinero: 1 });
  });

  it('el pie sin ninguna fila con dinero dice null, no $0', () => {
    expect(totalDeFilas(filasDeLaLuz([J], 'sobra'))).toEqual({ dinero: null, sinDinero: 1 });
  });

  it('Movible dice de dónde a dónde; con la sucursal que manda, lo que sale de ella', () => {
    expect(filasDeLaLuz(PS, 'movible')[0].donde).toBe('De Zamora Centro a Morelia Abastos');
    expect(filasDeLaLuz(PS, 'movible', '05').map((f) => [f.sku, f.cantidad, f.dinero])).toEqual([['E', 30, 180]]);
    expect(filasDeLaLuz(PS, 'movible', '08')).toEqual([]);
  });

  it('Por decidir es de toda la red: la sucursal no la filtra; la existencia a costo ordena y la menor de $1,000 queda a un clic', () => {
    const fs = filasDeLaLuz(PS, 'por_decidir', '08').sort(porDinero);
    expect(fs.map((f) => [f.sku, f.cantidad, f.dinero, f.menor])).toEqual([['G', 800, 5000, false], ['F', 100, 600, true]]);
  });

  it('Sin dato dice su estado (regla 19), sin cifra inventada', () => {
    expect(filasDeLaLuz(PS, 'sin_medir').map((f) => [f.sku, f.cantidad, f.dinero, f.menor, f.donde]))
      .toEqual([['H', null, null, false, 'Sin existencia leída']]);
  });

  it('los que se cuentan en otra temporada van aparte, con su nombre', () => {
    expect(seCuentanEnOtra(PS)).toEqual([{ sku: 'I', nombre: 'Producto I', donde: 'San Valentín 2027' }]);
  });

  it('las sucursales del filtro, por nombre', () => {
    // CEDIS, Morelia Abastos, Padre Hidalgo, Zamora Centro.
    expect(sucursalesDeLaTemporada(PS)).toEqual(['00', '08', '01', '05']);
  });
});

describe('cantidades con su unidad (ley 2)', () => {
  it('piezas sin decimales salvo menos de una, kilos con uno; sin unidad conocida, lo dice (regla 21)', () => {
    expect([cantidadConUnidad(1234.4, 'pieza'), cantidadConUnidad(0.4, 'pieza'), cantidadConUnidad(12.5, 'kilo'),
      cantidadConUnidad(7, null), cantidadConUnidad(null, 'pieza')]).toEqual(['1,234 pz', '0.4 pz', '12.5 kg', '7 (sin unidad)', '—']);
  });

  it('vendido por pieza y por kilo: la suma no se muestra ni ordena (I9)', () => {
    expect(cantidadDe(120, null, true)).toBe('— (pz y kg)');
    expect(cantidadDe(120, 'pieza', false)).toBe('120 pz');
    const m = prod('M', { unidad: null, unidad_mezclada: true, falta: 5, falta_dinero: 5000, sucursales: [suc('01', { falta: 5, falta_dinero: 5000 })] });
    expect(filasDeLaLuz([m], 'falta')[0]).toMatchObject({ cantidad: null, dinero: 5000, mezclada: true });
  });
});

describe('la tira cuenta lo mismo que la tabla (B1)', () => {
  it('toda la red: la lista entera de la luz, menores incluidos y sin lo de otra temporada', () => {
    // Falta = A ($3,000) + B ($4, menor); I no suma (D12).
    expect(resumenDeLuz(PS, 'falta')).toEqual({ dinero: 3004, productos: 2, sinDinero: 0 });
    expect(resumenDeLuz(PS, 'por_decidir')).toEqual({ dinero: 5600, productos: 2, sinDinero: 0 });
  });

  it('con una sucursal: sólo lo de esa sucursal, con su dinero (Padre Hidalgo: A $1,000 y B $4)', () => {
    expect(resumenDeLuz(PS, 'falta', '01')).toEqual({ dinero: 1004, productos: 2, sinDinero: 0 });
    expect(resumenDeLuz(PS, 'falta', '08')).toEqual({ dinero: 2000, productos: 1, sinDinero: 0 });
    // «Por decidir» es de toda la red: la sucursal no la recorta.
    expect(resumenDeLuz(PS, 'por_decidir', '01')).toEqual({ dinero: 5600, productos: 2, sinDinero: 0 });
  });

  it('sin costo es null, no $0; una sucursal sin nada en la luz es $0; sin nada medido es null', () => {
    expect(resumenDeLuz(PS, 'sobra', '01')).toEqual({ dinero: null, productos: 1, sinDinero: 1 });
    expect(resumenDeLuz(PS, 'sobra', '06')).toEqual({ dinero: 0, productos: 0, sinDinero: 0 });
    expect(resumenDeLuz([H], 'falta')).toEqual({ dinero: null, productos: 0, sinDinero: 0 });
    expect(resumenDeLuz([H, I], 'por_decidir')).toEqual({ dinero: 0, productos: 0, sinDinero: 0 });
  });

  it('el total con menores de la tabla es la cifra de la tira', () => {
    expect(totalDeFilas(filasDeLaLuz(PS, 'falta', '01')).dinero).toBe(resumenDeLuz(PS, 'falta', '01').dinero);
  });
});

describe('remate por sucursal', () => {
  it('suma lo que se queda en cada almacén, de más a menos; lo que no tiene costo se cuenta aparte', () => {
    // Zamora Centro: C ($1,200) y K sin costo → 2 productos, $1,200, 1 sin costo. CEDIS: D, $500.
    const K = prod('K', { costo: null, remate: 3, remate_dinero: null, sucursales: [suc('05', { remate: 3, remate_dinero: null })] });
    expect(rematePorSucursal([...PS, K])).toEqual([
      { almacen: '05', productos: 2, dinero: 1200, sinCosto: 1 },
      { almacen: '00', productos: 1, dinero: 500, sinCosto: 0 },
    ]);
  });

  it('una sucursal donde nada tiene costo dice null, no $0', () => {
    const K = prod('K', { costo: null, remate: 3, remate_dinero: null, sucursales: [suc('01', { remate: 3, remate_dinero: null })] });
    expect(rematePorSucursal([K])).toEqual([{ almacen: '01', productos: 1, dinero: null, sinCosto: 1 }]);
  });
});

const TOT: TotalesEnCurso = {
  confirmados: 7, no_medidos: 1, falta_dinero: 423_922, falta_dinero_desde_una_pieza: 423_918, sobra_dinero: 1_500_000,
  remate_dinero: 1_080_000, movible_dinero: 180, sin_costo: 1, por_decidir: 2, por_decidir_existencia_dinero: 5600, por_decidir_sin_valor: 0,
};
const vista = (x: Partial<EnCursoTemporada> = {}): EnCursoTemporada => ({
  season_date_id: 'sd-nav', season_id: 's-nav', temporada: 'Navidad', year: 2026, hoy: '2026-12-23',
  sale_from: '2026-10-20', sale_to: '2026-12-24', clearance_from: '2026-12-26', cola_hasta: '2027-02-23',
  estado: 'listo', corte: '2026-12-21', corte_lo_fija: '08', con_anterior: true, factores: { resto: 0.1, cola: 0.2 },
  ventanas: null, mismas_sucursales: ['01', '08'], totales: TOT, productos: PS, calculado_at: '2026-12-23T18:00:00Z', calculo_ms: 400,
  ...x,
});

describe('la frase de arriba', () => {
  it('antes del cierre: primero lo que falta (la luz con que abre), luego lo que sobra y, de eso, lo que iría a remate', () => {
    expect(fraseEnCurso(vista())).toBe(
      'Faltan $424 mil a precio de venta con impuestos en 2 productos. Pueden sobrar $1.50 M a costo sin impuestos al cierre; de eso, $1.08 M irían a remate.');
  });

  it('lo no medido se dice así, no como $0', () => {
    const t = { ...TOT, sobra_dinero: null, remate_dinero: null, falta_dinero: null };
    expect(fraseEnCurso(vista({ totales: t }))).toBe('Falta: sin dato. Sobra: sin dato.');
    expect(fraseEnCurso(vista({ totales: { ...TOT, remate_dinero: null } }))).toBe(
      'Faltan $424 mil a precio de venta con impuestos en 2 productos. Pueden sobrar $1.50 M a costo sin impuestos al cierre; remate: sin dato.');
  });

  it('sin faltas, lo dice', () => {
    expect(fraseEnCurso(vista({ productos: [C] }))).toBe('No falta nada. Pueden sobrar $1.50 M a costo sin impuestos al cierre; de eso, $1.08 M irían a remate.');
    expect(fraseEnCurso(vista({ productos: [A] }))).toBe('Faltan $424 mil a precio de venta con impuestos en 1 producto. No sobra nada.');
  });

  it('desde el cierre es la lista de remate', () => {
    expect(fraseEnCurso(vista({ hoy: '2026-12-27' }))).toBe(
      'Quedan $1.08 M a costo sin impuestos para remate en 2 productos. El precio lo pone Mercadotecnia.');
  });

  it('sin corte y terminada', () => {
    expect(fraseEnCurso(vista({ estado: 'sin_corte', totales: null })))
      .toBe('Ninguna sucursal vendió esta temporada en los últimos 14 días: todavía no hay ritmo con qué medirla.');
    expect(fraseEnCurso(vista({ estado: 'terminada', totales: null }))).toBe('La temporada terminó: su remate se siguió hasta el 23-feb.');
  });

  it('los avisos: sin año anterior y los sin costo, una línea cada uno (los sin dato van en su botón)', () => {
    expect(avisosEnCurso(vista({ con_anterior: false }))).toEqual([
      'No hay fechas de esta temporada el año anterior: las cifras salen sin dato.',
      '1 producto sin costo: su dinero no está en las sumas.',
    ]);
    expect(avisosEnCurso(vista({ totales: { ...TOT, sin_costo: 2 } }))).toEqual(['2 productos sin costo: su dinero no está en las sumas.']);
    expect(avisosEnCurso(vista({ totales: { ...TOT, no_medidos: 0, sin_costo: 0 } }))).toEqual([]);
  });

  it('dinero corto', () => {
    expect([dineroCorto(1_500_000), dineroCorto(423_922), dineroCorto(950)]).toEqual(['$1.50 M', '$424 mil', '$950']);
  });
});

describe('fechas y a dónde lleva', () => {
  it('la línea de la temporada: cuántos días quedan, con hoy; desde el cierre, el remate y su cola', () => {
    // Regla 16: diez palabras o menos.
    expect(lineaDeLaTemporada(vista())).toBe('Venta hasta el 24-dic · quedan 2 días');
    expect(lineaDeLaTemporada(vista({ hoy: '2026-12-24' }))).toBe('Venta hasta el 24-dic · hoy es el último día');
    expect(lineaDeLaTemporada(vista({ hoy: '2026-12-27' }))).toBe('En remate desde el 26-dic, hasta el 23-feb');
    expect(lineaDeLaTemporada(vista({ hoy: '2026-12-27', clearance_from: null }))).toBe('En remate desde el 25-dic, hasta el 23-feb');
  });

  it('regla 4: la tira, de 1 a 4 según el momento; desde el cierre, primero el remate', () => {
    expect(lucesDeLaTira(vista())).toEqual(['falta', 'sobra', 'remate', 'movible']);
    expect(lucesDeLaTira(vista({ hoy: '2026-12-25' }))).toEqual(['remate', 'sobra']);
  });

  it('abre en Falta antes del cierre y en Remate desde el cierre', () => {
    expect([luzInicial(vista()), luzInicial(vista({ hoy: '2026-12-25' }))]).toEqual(['falta', 'remate']);
  });

  it('el calendario ofrece «En curso» mientras se vende y hasta el último día de la cola (D14)', () => {
    // Remate desde el 26-dic + 59 días = 23-feb.
    const f = { sale_to: '2026-12-24', clearance_from: '2026-12-26' };
    expect([
      ofreceEnCurso({ ...f, momento: 'en_venta' }, '2026-12-23'),
      ofreceEnCurso({ ...f, momento: 'terminada' }, '2027-02-23'),
      ofreceEnCurso({ ...f, momento: 'terminada' }, '2027-02-24'),
      ofreceEnCurso({ ...f, momento: 'por_iniciar' }, '2026-10-01'),
      ofreceEnCurso(null, '2026-12-23'),
    ]).toEqual([true, true, false, false, false]);
  });

  it('Pedido con el producto y las sucursales que lo piden; con una sucursal elegida, sólo ésa', () => {
    const [a] = filasDeLaLuz(PS, 'falta');
    expect(ligaAPedido(a, 'falta', null)).toEqual({ path: '/compras/pedido', query: { search: 'A', warehouse_ids: '01,08' } });
    expect(ligaAPedido(a, 'falta', '08')).toEqual({ path: '/compras/pedido', query: { search: 'A', warehouse_ids: '08' } });
  });
});
