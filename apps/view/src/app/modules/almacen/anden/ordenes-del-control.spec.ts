import { describe, expect, it } from 'vitest';
import type { AvanceDeLaOrden, OcParaRecibir } from '@megadulces/contracts';
import { CARRETA_VACIA, aTexto, foliosSinGuardar, llaveDeCarreta, llaveDeOrdenAbierta, poner } from './carreta-de-recepcion';
import { nuevoEnCurso, sumarCaja } from './recibir-oc';
import {
  avanceEnPalabras, comoLlego, cuandoFue, datoDeLaOrden, desdeCuando, mesDeCaducidad, motivoEnPalabras, pieDeLaOrden, porDia, porEstado, porProveedor, porQueSalio,
  proveedorCorto, queSigue, quienSigue, suEntrada,
  cajasPedidasYLlegadas, enUnidades, sueltosEnPalabras,
} from './ordenes-del-control';

const AHORA = Date.parse('2026-12-31T16:00:00Z');
const avance = (completos: number, productos: number, escaneados: number, cajas: [number, number] | null = null): AvanceDeLaOrden =>
  ({ completos, productos, escaneados, de_mas: 0, cajas: cajas && { van: cajas[0], de: cajas[1] } });
const orden = (x: Partial<OcParaRecibir>): OcParaRecibir =>
  ({ folio: '0001342', doc_date: '2026-12-28', proveedor_nombre: 'ROMPOPE', productos: 2, recibidos: 0, dias: 2, motivo: null, ...x });

// Los textos esperados son los de la maqueta que Edgar aprobó el 2026-12-31, con los casos medidos ese día.
describe('[PQ.112.23] Qué pasó con cada orden, en palabras', () => {
  it('⭐ una detenida dice qué pasó, y distingue lo escaneado de lo que nadie escaneó', () => {
    expect(motivoEnPalabras(orden({ estado: 'detenida', motivo: 'entro_con_otra', con: ['0001169', '0001279'], avance: avance(12, 26, 22) })))
      .toBe('Lo que se escaneó parece haber entrado ya, con otras 2 órdenes.');
    expect(motivoEnPalabras(orden({ estado: 'detenida', motivo: 'entro_con_otra', con: ['0001328'], avance: null })))
      .toBe('Su mercancía ya entró con la OC 0001328. Falta que Compras cancele ésta en Kepler.');
  });

  it('⭐ una que se está recibiendo dice qué le falta; con 12 de 80 cajas no va «1 de 4»', () => {
    const r = (x: Partial<OcParaRecibir>) => motivoEnPalabras(orden({ estado: 'recibiendo', ...x }));
    expect(r({ avance: avance(0, 4, 1, [12, 80]) })).toBe('Van 12 de 80 cajas; ningún producto está completo. Falta que Compras capture su vale.');
    expect(r({ avance: avance(0, 1, 1, [1, 138]) })).toBe('Va 1 de 138 cajas. Falta que Compras capture su vale.');
    expect(r({ motivo: 'falta_escanear', avance: avance(1, 3, 1) })).toBe('Ya entró a Kepler. Aquí faltan 2 productos por escanear.');
    expect(r({ motivo: 'cambiar_de_orden', con: ['0001265'], avance: avance(0, 3, 4), le_toca: { a: 'tu', nombre: null } }))
      .toBe('Los 4 productos que escaneaste entraron con la OC 0001265. Pásalos a esa orden.');
    // De otra persona no se dice «escaneaste».
    expect(r({ motivo: 'cambiar_de_orden', con: ['0001308'], avance: avance(0, 1, 1), le_toca: { a: 'persona', nombre: 'Juan Carlos P.' } }))
      .toBe('Lo que se escaneó entró con la OC 0001308. Falta pasarlo a esa orden.');
    expect(r({ motivo: 'espera_a_otra', con: ['0000922'], avance: avance(4, 15, 6) }))
      .toBe('Ya entró a Kepler. Espera a la OC 0000922, detenida: parece la misma mercancía.');
    expect(r({ motivo: 'con_vale' })).toBe('Ya tiene vale en Kepler. Falta recibirla aquí.');
  });

  it('las que cerraron la recepción dicen quién sigue, y todo motivo tiene sus palabras', () => {
    for (const motivo of ['sin_vale', 'por_escribir', 'a_mano', 'vale_sin_entrada', 'entrada_cancelada', 'falta_cerrar'] as const) {
      expect(motivoEnPalabras(orden({ estado: 'detenida', motivo })), motivo).toMatch(/Kepler|recepción/);
    }
    expect(motivoEnPalabras(orden({ estado: 'por_llegar' }))).toBeNull();
    // El servidor anterior no manda estado: no se inventa que se empezó a escanear.
    expect(motivoEnPalabras(orden({ estado: undefined }))).toBeNull();
  });

  it('a quién le toca; Compras «ya tiene el aviso» sólo si lo tiene', () => {
    expect(quienSigue({ a: 'tu', nombre: null }, undefined)).toBe('Te toca a ti');
    expect(quienSigue({ a: 'persona', nombre: 'Rosa D.' }, undefined)).toBe('Le toca a Rosa D.');
    expect(quienSigue({ a: 'compras', nombre: null }, true)).toBe('Compras ya tiene el aviso');
    expect(quienSigue({ a: 'compras', nombre: null }, false)).toBe('Le toca a Compras');
    expect(quienSigue(undefined, undefined)).toBeNull();
  });

  it('desde cuándo: la de hoy con su hora; la que no se mueve, marcada', () => {
    const d = (x: Partial<OcParaRecibir>) => desdeCuando(orden(x), AHORA);
    expect(d({ estado: 'detenida', desde: '2026-12-28T19:06:11Z' })).toEqual({ texto: 'Detenida hace 3 días', vieja: false });
    expect(d({ estado: 'recibiendo', desde: '2026-12-31T14:28:00Z', avance: avance(1, 3, 1) })).toEqual({ texto: 'Escaneada hoy 08:28', vieja: false });
    expect(d({ estado: 'recibiendo', desde: '2026-12-30T18:28:16Z', avance: avance(1, 3, 1) })).toEqual({ texto: 'Escaneada ayer 12:28', vieja: false });
    expect(d({ estado: 'recibiendo', desde: '2026-12-26T17:48:30Z', avance: avance(0, 4, 1) })).toEqual({ texto: 'Sin moverse hace 5 días', vieja: true });
    // De noche en México ya es mañana en UTC.
    expect(d({ estado: 'recibiendo', desde: '2026-12-31T04:30:00Z', avance: avance(0, 4, 1) })?.texto).toBe('Escaneada ayer 22:30');
    expect(d({ estado: 'recibiendo', motivo: 'con_vale', desde: '2026-12-31T18:00:00Z', avance: null })?.texto).toBe('Con vale desde hoy');
    expect(d({ estado: 'recibiendo', desde: null })).toBeNull();
  });

  it('⭐ qué se abre: lo que está detenido enseña qué pasó; lo que hay en este equipo se termina primero', () => {
    expect(queSigue(orden({ estado: 'detenida', motivo: 'entro_con_otra' }))).toEqual({ va: 'detenida', boton: 'Ver qué pasó' });
    expect(queSigue(orden({ estado: 'recibiendo', motivo: 'cambiar_de_orden' }))).toEqual({ va: 'detenida', boton: 'Cambiar de orden' });
    expect(queSigue(orden({ estado: 'recibiendo', avance: avance(0, 4, 1) }))).toEqual({ va: 'recibir', boton: 'Seguir recibiendo' });
    expect(queSigue(orden({ estado: 'por_llegar' }))).toEqual({ va: 'recibir', boton: 'Recibir' });
    expect(queSigue(orden({ estado: 'completada' })).va).toBe('hecha');
    expect(queSigue(orden({ estado: 'completada' }), true)).toEqual({ va: 'recibir', boton: 'Seguir recibiendo' });
    expect(queSigue(orden({ estado: 'cancelada' }), true).va).toBe('hecha');
  });

  it('a la derecha va el avance o cuántos productos son; sin estado contesta como antes', () => {
    expect(datoDeLaOrden(orden({ estado: 'recibiendo', avance: avance(0, 1, 1) }))).toBe('0 de 1 producto');
    expect(datoDeLaOrden(orden({ estado: 'por_llegar', productos: 30 }))).toBe('30 productos');
    expect(datoDeLaOrden(orden({ estado: 'por_llegar', productos: 0 }))).toBe('Sin productos');
    expect(datoDeLaOrden(orden({ estado: 'completada', contra_lo_pedido: { llegaron: 9, pedidos: 12, de_menos: 3, de_mas: 1, sin_comparar: 0 } }))).toBe('9 de 12 productos');
    expect(datoDeLaOrden(orden({ estado: undefined, recibidos: 0 }))).toBe('Sin recibir');
    expect(datoDeLaOrden(orden({ estado: undefined, recibidos: 2, productos: 5 }))).toBe('2 de 5 productos');
  });

  it('⛔ los días dicen de qué son; la que lleva más de un mes se marca', () => {
    expect(pieDeLaOrden(orden({ estado: 'por_llegar', dias: 0 }))).toEqual({ pedida: 'pedida hoy', vieja: false, pista: null });
    expect(pieDeLaOrden(orden({ estado: 'por_llegar', dias: 30 })).vieja).toBe(false);
    expect(pieDeLaOrden(orden({ estado: 'por_llegar', dias: 75, productos: 0 }))).toEqual({ pedida: 'pedida hace 75 días', vieja: true, pista: 'En Kepler no dice qué pide' });
    expect(pieDeLaOrden(orden({ estado: 'por_llegar', dias: undefined })).pedida).toBe('pedida el 28 dic');
  });

  it('⛔ «completa» sólo si todo se pudo comparar y nada faltó ni sobró', () => {
    const c = (x: object) => comoLlego({ llegaron: 9, pedidos: 9, de_menos: 0, de_mas: 0, sin_comparar: 0, ...x });
    expect(c({})).toEqual({ texto: 'Llegó completa', distinta: false });
    expect(c({ de_menos: 3, de_mas: 1 })).toEqual({ texto: 'Llegó de menos y de más', distinta: true });
    expect(c({ sin_comparar: 1 })).toEqual({ texto: '1 producto sin comparar', distinta: false });
    expect(comoLlego(null)).toEqual({ texto: 'Ya entró a Kepler', distinta: false });
  });

  it('⭐ al buscar un folio se dice de qué documento es: el mismo número es de una compra y de la entrada de otra', () => {
    const p = (x: Partial<OcParaRecibir>) => { const r = porQueSalio(orden(x)); return r && r.antes + r.documento + r.despues; };
    expect(p({ coincide: { con: 'compra', texto: '', folio: '0001106' } })).toBe('Salió porque su OC es la 0001106');
    expect(p({ coincide: { con: 'entrada', texto: '', folio: '0001106' }, entradas: 4 })).toBe('Salió porque una de sus entradas es la 0001106');
    expect(p({ coincide: { con: 'producto', texto: 'Trae Bombón' } })).toBe('Trae Bombón');
    expect(p({ coincide: null })).toBeNull();
    expect(suEntrada({ entradas: 4, entrada: { folio: '0001106', fecha: '2026-12-18', de_la_suite: false } })).toBe('en 4 entradas');
    expect(suEntrada({ entradas: 1, entrada: { folio: '0001165', fecha: '2026-12-30', de_la_suite: true } })).toBe('entrada 0001165');
    // Al buscar salen de cualquier día: cada una dice cuándo entró.
    expect(suEntrada({ entradas: 4, entrada: { folio: '0001106', fecha: '2026-12-18', de_la_suite: false } }, true)).toBe('entró el 18 dic, en 4 entradas');
  });

  it('⭐ las de un mismo proveedor van juntas aunque no vengan seguidas; las demás, sin título', () => {
    const o = (folio: string, proveedor_code: string) => orden({ folio, proveedor_code, proveedor_nombre: `${proveedor_code} S.A. DE C.V.`, estado: 'por_llegar' });
    const g = porProveedor([o('1', 'POLI'), o('2', 'MARA'), o('3', 'POLI'), o('4', 'LEVI'), o('5', 'DART')]);
    expect(g.map((x) => [x.titulo, x.ordenes.map((y) => y.folio).join()])).toEqual([['POLI', '1,3'], [null, '2,4,5']]);
  });

  it('lo encontrado va por estado y lo completado por el día en que entró', () => {
    expect(porEstado([orden({ estado: 'por_llegar' }), orden({ estado: 'completada' })]).map((x) => x.titulo)).toEqual(['Por llegar', 'Completadas']);
    expect(porEstado([orden({ estado: undefined })]).map((x) => x.titulo)).toEqual([null]);
    const e = (fecha: string) => orden({ estado: 'completada', entrada: { folio: '1', fecha, de_la_suite: true } });
    expect(porDia([e('2026-12-31'), e('2026-12-31'), e('2026-12-30'), e('2026-12-29')], AHORA).map((x) => [x.titulo, x.ordenes.length])).toEqual([['Hoy', 2], ['Ayer', 1], ['29 dic', 1]]);
  });

  it('el proveedor, sin su razón social', () => {
    expect(['MONTES Y CIA S.A. DE C.V.', 'BOLSAS DE LOS ALTOS S. DE R.L. DE C.V.', 'COMERCIALIZADORA GALFRA S.P.R. DE R.L.', 'DART DE MEXICO S DE RL DE CV', 'FEMSA', ''].map(proveedorCorto))
      .toEqual(['MONTES Y CIA', 'BOLSAS DE LOS ALTOS', 'COMERCIALIZADORA GALFRA', 'DART DE MEXICO', 'FEMSA', 'Sin proveedor']);
  });

  it('fechas y avances', () => {
    expect(mesDeCaducidad('2030-04-30')).toBe('abr 2030');
    expect(cuandoFue('2026-12-31T14:51:00Z', AHORA)).toBe('hoy a las 08:51');
    expect(cuandoFue('2026-12-29T17:17:00Z', AHORA)).toBe('el 29 dic a las 11:17');
    expect(avanceEnPalabras(avance(2, 7, 2, [25, 159]))).toBe('Van 25 de 159 cajas; faltan 5 productos.');
    expect(avanceEnPalabras(avance(1, 3, 1))).toBe('Faltan 2 productos.');
    expect(avanceEnPalabras(avance(0, 3, 0))).toBeNull();
  });
});

describe('Lo que quedó sin guardar en este equipo', () => {
  it('⭐ dice de qué órdenes es, y sólo las de esa persona y sucursal', () => {
    const producto = nuevoEnCurso({ sku: 'PQ1', nombre: 'BOMBON', caja: { unidad: 'CJA', uxc: 12 }, unidad_base: 'PZA', unidad_pedida: 'CJA', fuera_de_oc: false, liga_pendiente: false, codigo: '7501' }, 'k1');
    const m = new Map<string, string>([
      [llaveDeCarreta('ana', '01', '0001350'), aTexto(poner(CARRETA_VACIA, sumarCaja(producto)))],
      [llaveDeCarreta('ana', '01', '0001351'), aTexto(poner(CARRETA_VACIA, producto))],
      [llaveDeCarreta('ana', '08', '0001352'), aTexto(poner(CARRETA_VACIA, sumarCaja(producto)))],
      [llaveDeCarreta('beto', '01', '0001353'), aTexto(poner(CARRETA_VACIA, sumarCaja(producto)))],
      [llaveDeOrdenAbierta('ana'), '{}'],
      ['otra-cosa', 'x'],
    ]);
    const equipo = { length: m.size, key: (i: number) => [...m.keys()][i] ?? null, getItem: (k: string) => m.get(k) ?? null };
    expect([...foliosSinGuardar(equipo, 'ana', '01')]).toEqual(['0001350']);
  });
});

describe('Cantidades en palabras', () => {
  it('la unidad se nombra; ⛔ una que la ficha trae mal no se escribe como unidad', () => {
    expect([enUnidades(170, 'PAQ'), enUnidades(1, 'PZA'), enUnidades(10.5, 'KG'), enUnidades(1200, 'PZA')]).toEqual(['170 paquetes', '1 pieza', '10.5 kg', '1,200 piezas']);
    expect(enUnidades(200, '500')).not.toContain('500');
    expect(enUnidades(7, null)).toBe('7 unidades');
    expect([sueltosEnPalabras(7, 'PAQ'), sueltosEnPalabras(1, 'PZA')]).toEqual(['7 sueltos', '1 suelta']);
  });

  it('⭐ lo pedido y lo que llegó se suman en cajas; ⛔ si algo no va en cajas completas, no se suma a medias', () => {
    const en = (cajas: number, sueltas = 0) => ({ cajas, sueltas, kilos: null, base: cajas * 10 + sueltas });
    const p = (sku: string, cajas: number, sueltas = 0) => ({ sku, nombre: sku, cantidad: en(cajas, sueltas), base: 1, unidad_base: 'PAQ', caducidades: [] });
    const c = { llegaron: 2, pedidos: 3, de_menos: 1, de_mas: 0, sin_comparar: 0 };
    const menos = [{ sku: 'B', nombre: 'B', unidad_base: 'PAQ', pedido: 200, llego: 80, pedido_en: en(20), llego_en: en(8), en_vale: 80 }];
    expect(cajasPedidasYLlegadas({ productos: [p('A', 10), p('B', 8)], de_menos: menos, de_mas: [], contra_lo_pedido: c })).toEqual({ pedidas: 30, llegadas: 18 });
    expect(cajasPedidasYLlegadas({ productos: [p('A', 10, 3)], de_menos: [], de_mas: [], contra_lo_pedido: c })).toBeNull();
    expect(cajasPedidasYLlegadas({ productos: [p('A', 10)], de_menos: [], de_mas: [], contra_lo_pedido: { ...c, sin_comparar: 1 } })).toBeNull();
  });
});
