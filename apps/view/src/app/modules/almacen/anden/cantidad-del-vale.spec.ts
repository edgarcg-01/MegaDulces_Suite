import type { ProductoDeLaOc } from '@megadulces/contracts';
import {
  alDia, comoElVale, contestarRevision, conVale, contraLoQueFalta, corregirCantidad, decirCuantas, empezado, faltaDecirCuantas, leidasSinVale, llenarConVale, pasarCaja,
  pendientesPrimero, textoDelProductoEnVale, type ValeDelProducto,
} from './cantidad-del-vale';
import { anotarMes, armarPedido, nuevoEnCurso, otraFecha, sumarCaja, type ProductoEnCurso } from './recibir-oc';

/**
 * `[PQ.112.13]` DR39 — la cantidad llega puesta con lo que falta del vale. Los valores esperados salen del ejemplo de Edgar
 * (el vale dice 12; se acepta, o se corrige a 11) y de la cuenta a mano: caja de 40 piezas, 12 cajas = 480.
 */
const vale = (cajas: number, sueltas = 0, trae = 480): ValeDelProducto => ({
  folio: 'V-9', trae: { cajas: trae / 40, sueltas: 0, kilos: null, base: trae }, falta: { cajas, sueltas, kilos: null, base: cajas * 40 + sueltas },
});
const nuevo = (o: Partial<ProductoEnCurso> = {}): ProductoEnCurso => ({
  ...nuevoEnCurso({
    sku: 'PQ2', nombre: 'Chicle menta', caja: { unidad: 'CJA', uxc: 40 }, unidad_base: 'PZA', unidad_pedida: 'CJA', fuera_de_oc: false,
    liga_pendiente: false, codigo: '750111',
  }, '1b4e28ba-2fa1-41d2-883f-0016d3cca427'), ...o,
});
const lleno = (v = vale(12), escaneado = true): ProductoEnCurso => llenarConVale(nuevo(), v, escaneado);
const pedidoDe = (p: ProductoEnCurso) => { const r = armarPedido(p, '01'); if (!r.ok) throw new Error(r.motivo); return r.pedido; };

describe('la cantidad del vale', () => {
  it('⭐ el vale dice 12 cajas: con sólo la caducidad se guardan 12, y dice que se aceptó la del vale', () => {
    const p = lleno();
    expect(armarPedido(p, '01')).toEqual({ ok: false, motivo: 'Anota la caducidad de las cajas.' });
    const r = pedidoDe(anotarMes(p, '2027-02'));
    expect(r.cajas).toHaveLength(12);
    expect(new Set(r.cajas.map((c) => c.caducidad))).toEqual(new Set(['2027-02-28']));
    expect(r.conteo).toBe('vale');
    expect(r.vale).toEqual({ folio: 'V-9', falta: 480 });
  });

  it('⭐ llegaron 11: se escribe encima, queda como escrita a mano y dice cuánto va de menos', () => {
    const p = anotarMes(corregirCantidad(lleno(), { totalTecleado: 11 }), '2027-02');
    expect(contraLoQueFalta(p)).toBe('1 caja menos que en el vale');
    const r = pedidoDe(p);
    expect(r.cajas).toHaveLength(11);
    expect(r.conteo).toBe('tecleado');
  });

  it('de más, y lo que no hace una caja entera, se dice en su unidad', () => {
    expect(contraLoQueFalta(corregirCantidad(lleno(), { totalTecleado: 14 }))).toBe('2 cajas más que en el vale');
    expect(contraLoQueFalta(corregirCantidad(lleno(), { sueltas: 6 }))).toBe('6 pz más que en el vale');
    expect(contraLoQueFalta(lleno())).toBeNull();
  });

  it('con una parte ya recibida se llena lo que falta, no lo que trae', () => {
    const p = lleno(vale(7));
    expect(p.totalTecleado).toBe(7);
    expect(textoDelProductoEnVale(vale(7), 'PZA')).toEqual({ trae: 'Vale: 12 cajas', falta: 'Faltan 7 cajas', completo: false });
    expect(textoDelProductoEnVale(vale(1), 'PZA').falta).toBe('Falta 1 caja');
  });

  it('⛔ ya completo no llena nada: lo que llegue de más se cuenta', () => {
    expect(conVale(nuevo({ vale: vale(0) }))).toBe(false);
    expect(textoDelProductoEnVale(vale(0), 'PZA')).toEqual({ trae: 'Vale: 12 cajas', falta: null, completo: true });
  });

  it('cajas y sueltas del vale llenan los dos campos; los kilos, el suyo', () => {
    const p = lleno(vale(3, 6));
    expect([p.totalTecleado, p.sueltas]).toEqual([3, 6]);
    const k = llenarConVale(nuevo({ unidad_base: 'KG', caja: null }), {
      folio: 'V-9', trae: { cajas: 0, sueltas: 0, kilos: 12.5, base: 12.5 }, falta: { cajas: 0, sueltas: 0, kilos: 12.5, base: 12.5 },
    }, false);
    expect(k.kilos).toBe('12.5');
    expect(pedidoDe(k)).toMatchObject({ kilos: 12.5, cajas: [], conteo: 'vale' });
  });
});

describe('quien pasa caja por caja', () => {
  const pasar = (n: number): ProductoEnCurso => { let p = lleno(); for (let i = 1; i < n; i++) p = pasarCaja(p); return p; };

  it('⭐ una lectura abre el producto; las 12 cuadran y quedan como escaneadas', () => {
    expect(faltaDecirCuantas(pasar(1))).toBe(false);
    expect(faltaDecirCuantas(pasar(12))).toBe(false);
    expect(pedidoDe(anotarMes(pasar(12), '2027-02')).conteo).toBe('escaneado');
  });

  it('⛔ pasó 10 de 12: falta decir cuántas llegaron, y la respuesta decide', () => {
    const p = anotarMes(pasar(10), '2027-02');
    expect(faltaDecirCuantas(p)).toBe(true);
    expect(pedidoDe(decirCuantas(p, true)).cajas).toHaveLength(10);
    expect(pedidoDe(decirCuantas(p, false)).cajas).toHaveLength(12);
  });

  it('⛔ las piezas sueltas del vale no pasan por el lector: contestar no las borra', () => {
    let p = lleno(vale(12, 6, 486));
    for (let i = 1; i < 10; i++) p = pasarCaja(p);
    expect(pedidoDe(anotarMes(decirCuantas(p, true), '2027-02'))).toMatchObject({ sueltas: 6 });
  });

  it('si después de contestar pasa otra, se vuelve a preguntar', () => {
    expect(faltaDecirCuantas(pasarCaja(decirCuantas(pasar(10), false)))).toBe(true);
  });
});

describe('otra persona recibió una parte mientras estaba abierto', () => {
  it('⭐ sin corregir, la cantidad se vuelve a llenar y conserva la fecha', () => {
    const { producto, aviso } = alDia(anotarMes(lleno(), '2027-02'), vale(5));
    expect(producto.totalTecleado).toBe(5);
    expect(producto.mesPropuesto).toBe('2027-02');
    expect(aviso).toBe('Cambió lo que falta: faltan 5 cajas.');
  });

  it('corregida a mano no se toca: sólo cambia lo que falta', () => {
    const { producto } = alDia(corregirCantidad(lleno(), { totalTecleado: 11 }), vale(5));
    expect(producto.totalTecleado).toBe(11);
    expect(producto.vale?.falta.base).toBe(200);
  });

  it('⛔ un envío sin respuesta se repite igual: ni la cantidad ni el vale cambian', () => {
    const p = { ...lleno(), sinRespuesta: true };
    expect(alDia(p, vale(0))).toEqual({ producto: p, aviso: null });
  });

  it('⛔ ya recibido completo: la cantidad se vacía, no se registra dos veces', () => {
    const { producto, aviso } = alDia(anotarMes(lleno(), '2027-02'), vale(0));
    expect(armarPedido(producto, '01').ok).toBe(false);
    expect(aviso).toBe('Ya se recibió completo: 12 cajas.');
  });

  it('⛔ corregida a mano y ya no cabe: no se guarda hasta decir cuántas llegaron', () => {
    const { producto } = alDia(anotarMes(corregirCantidad(lleno(), { totalTecleado: 11 }), '2027-02'), vale(5));
    expect(armarPedido(producto, '01')).toEqual({ ok: false, motivo: 'Di cuántas llegaron.' });
    expect(pedidoDe(contestarRevision(producto, 'falta')).cajas).toHaveLength(5);
    expect(pedidoDe(contestarRevision(producto, 'puesta')).cajas).toHaveLength(11);
    // Escribir otra cantidad también es contestar; si cabe, ni se pregunta.
    expect(pedidoDe(corregirCantidad(producto, { totalTecleado: 4 })).cajas).toHaveLength(4);
    expect(alDia(corregirCantidad(lleno(), { totalTecleado: 3 }), vale(5)).producto.revisar).toBe(false);
  });

  it('⛔ el vale ya no trae el producto: la cantidad no baja sola a lo de la pistola, y se pregunta antes de guardar', () => {
    const { producto, aviso } = alDia(anotarMes(lleno(), '2027-02'), null);
    expect(aviso).toBe('Ya no viene en el vale de Kepler: cuenta lo que llegó.');
    expect(producto.totalTecleado).toBe(12);
    expect(armarPedido(producto, '01')).toEqual({ ok: false, motivo: 'Di cuántas llegaron.' });
    const dicho = pedidoDe(contestarRevision(producto, 'puesta'));
    expect(dicho).toMatchObject({ vale: null, conteo: 'tecleado' });
    expect(dicho.cajas).toHaveLength(12);
    // Corregirla también es contestar.
    expect(pedidoDe(corregirCantidad(producto, { totalTecleado: 3 })).cajas).toHaveLength(3);
    // Desde que se contesta se cuenta: las que ya pasaron por la pistola van dentro del total, no encima.
    const pasadas = contestarRevision(alDia(anotarMes(pasarCaja(pasarCaja(lleno())), '2027-02'), null).producto, 'puesta');
    expect([pasadas.cajas.length, pasadas.totalTecleado]).toEqual([3, 12]);
    // Tocado en la lista y nada más: no hay nada que conservar.
    const visto = alDia(lleno(vale(12), false), null).producto;
    expect([visto.totalTecleado, visto.revisar]).toEqual([null, false]);
    // La que alguien escribió es de esa persona, no del vale: se queda.
    expect(pedidoDe(alDia(anotarMes(corregirCantidad(lleno(), { totalTecleado: 9 }), '2027-02'), null).producto).cajas).toHaveLength(9);
  });

  it('⛔ con dos vales no dice que ya no viene, ni que están abiertos (no se sabe): dice cuántos hay', () => {
    expect(alDia(anotarMes(lleno(), '2027-02'), null, 2).aviso).toBe('Esta compra tiene 2 vales en Kepler: cuenta lo que llegó.');
  });

  it('⛔ se fue el vale y se cuentan 9 con la pistola: se ofrecen las 9, y desde ahí cada caja suma', () => {
    let p = alDia(anotarMes(lleno(), '2027-02'), null).producto;
    expect(leidasSinVale(p)).toBe(null); // sólo la caja con que se abrió
    for (let i = 0; i < 8; i++) p = pasarCaja(p);
    expect([p.totalTecleado, leidasSinVale(p)]).toEqual([12, 9]);
    const nueve = contestarRevision(p, 'leidas');
    expect(pedidoDe(nueve).cajas).toHaveLength(9);
    expect(pedidoDe(sumarCaja(nueve)).cajas).toHaveLength(10);
    // Escribir otra también es contestar, aunque sea menos que las que pasaron.
    expect(pedidoDe(corregirCantidad(p, { totalTecleado: 7 })).cajas).toHaveLength(7);
  });

  it('⛔ se fue el vale y ya se había corregido a 1: no sube sola a las 2 de la pistola', () => {
    const p = alDia(anotarMes(corregirCantidad(pasarCaja(lleno(vale(4))), { totalTecleado: 1 }), '2027-02'), null).producto;
    expect([p.totalTecleado, p.revisar]).toEqual([1, false]);
    expect(pedidoDe(p).cajas).toHaveLength(1);
  });

  it('⛔ se fue el vale con la cantidad ya repartida en dos fechas: también se pregunta', () => {
    let p = alDia(anotarMes(otraFecha(anotarMes(lleno(), '2027-02'), 6), '2027-08'), null).producto;
    expect(p.revisar).toBe(true);
    expect(pedidoDe(contestarRevision(p, 'puesta')).cajas).toHaveLength(12);
    for (let i = 0; i < 7; i++) p = pasarCaja(p);
    expect(pedidoDe(contestarRevision(p, 'leidas')).cajas.map((c) => c.caducidad)).toEqual([...Array(6).fill('2027-02-28'), ...Array(2).fill('2027-08-31')]);
    // Con 5 no alcanza para las dos fechas: se vuelve a pedir, no se adivina.
    const cinco = contestarRevision({ ...p, escaneadas: 5 }, 'leidas');
    expect(armarPedido(cinco, '01')).toEqual({ ok: false, motivo: 'Anota la caducidad de la caja.' });
    expect(pedidoDe(anotarMes(cinco, '2027-08')).cajas).toHaveLength(5);
  });

  it('⭐ el vale vuelve antes de contestar: la cantidad es otra vez la suya, y lo contado por la pistola no se pierde', () => {
    let p = alDia(anotarMes(lleno(), '2027-02'), null).producto;
    for (let i = 0; i < 8; i++) p = pasarCaja(p);
    const { producto } = alDia(p, vale(12));
    expect([producto.totalTecleado, producto.escaneadas, producto.revisar]).toEqual([12, 9, false]);
    expect(faltaDecirCuantas(producto)).toBe(true);
  });

  it('⛔ con una parte ya recibida, la diferencia es contra lo que falta, no contra el vale', () => {
    expect(contraLoQueFalta(corregirCantidad(lleno(vale(5)), { totalTecleado: 7 }))).toBe('2 cajas más de lo que falta');
    expect(contraLoQueFalta(corregirCantidad(lleno(vale(5)), { totalTecleado: 4 }))).toBe('1 caja menos de lo que falta');
  });

  it('⭐ Recepción captura el vale con el producto abierto: se llena, y lo ya contado no se pierde', () => {
    const una = alDia(anotarMes(sumarCaja(nuevo()), '2027-02'), vale(12));
    expect([una.producto.totalTecleado, una.producto.mesPropuesto, una.aviso]).toEqual([12, '2027-02', 'Recepción ya capturó el vale: faltan 12 cajas.']);
    let cinco = nuevo();
    for (let i = 0; i < 5; i++) cinco = sumarCaja(cinco);
    const p = alDia(anotarMes(cinco, '2027-02'), vale(12)).producto;
    expect(contraLoQueFalta(p)).toBe('7 cajas menos que en el vale');
    expect(pedidoDe(p).cajas).toHaveLength(5);
    expect(alDia(anotarMes(cinco, '2027-02'), vale(3)).producto.revisar).toBe(true);
  });

  it('sin vale antes ni ahora no pasa nada', () => {
    const p = sumarCaja(nuevo());
    expect(alDia(p, null)).toEqual({ producto: p, aviso: null });
  });

  it('sin cambios no hace nada', () => {
    const p = lleno();
    expect(alDia(p, vale(12)).producto).toBe(p);
  });
});

describe('llegó otra cantidad y no es de cajas', () => {
  const kilos = (trae: number): ValeDelProducto => ({ folio: 'V-9', trae: { cajas: 0, sueltas: 0, kilos: trae, base: trae }, falta: { cajas: 0, sueltas: 0, kilos: trae, base: trae } });
  const piezas = (trae: number): ValeDelProducto => ({ folio: 'V-9', trae: { cajas: 0, sueltas: trae, kilos: null, base: trae }, falta: { cajas: 0, sueltas: trae, kilos: null, base: trae } });

  it('⛔ el vale dice 20 kg y llegaron 18: se guarda, y dice que la cantidad la puso la persona', () => {
    const p = corregirCantidad(llenarConVale(nuevo({ unidad_base: 'KG', caja: null }), kilos(20), true), { kilos: '18' });
    expect(pedidoDe(p)).toMatchObject({ kilos: 18, cajas: [], conteo: 'tecleado', vale: { folio: 'V-9', falta: 20 } });
  });

  it('⛔ lo mismo con lo que se cuenta por pieza', () => {
    const p = corregirCantidad(llenarConVale(nuevo({ caja: null, solo_piezas: true }), piezas(30), true), { sueltas: 28 });
    expect(pedidoDe(p)).toMatchObject({ sueltas: 28, cajas: [], conteo: 'tecleado' });
  });
});

describe('la lista', () => {
  it('tocarlo no es empezarlo; ponerle fecha, corregirlo o escanearlo, sí', () => {
    expect(empezado(lleno(vale(12), false))).toBe(false);
    expect(empezado(anotarMes(lleno(vale(12), false), null))).toBe(true);
    expect(empezado(corregirCantidad(lleno(vale(12), false), { totalTecleado: 3 }))).toBe(true);
    expect(empezado(lleno())).toBe(true);
  });

  it('lo completo va al final y lo demás conserva el orden de la compra', () => {
    const p = (sku: string, v: ValeDelProducto | null) => ({ sku, vale: v }) as unknown as ProductoDeLaOc;
    expect(pendientesPrimero([p('A', vale(0)), p('B', vale(3)), p('C', null)]).map((x) => x.sku)).toEqual(['B', 'C', 'A']);
  });

  it('volver a escribir la misma cantidad sigue siendo la del vale', () => {
    expect(comoElVale(corregirCantidad(corregirCantidad(lleno(), { totalTecleado: 1 }), { totalTecleado: 12 }))).toBe(true);
  });
});
