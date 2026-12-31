import { decirCuantas, faltaDecirCuantas, llenarConVale, pasarCaja } from './cantidad-del-vale';
import { anotarMes, armarPedido, cabeOtraFecha, moverTotal, nuevoEnCurso, otraFecha, porFecha, unaSolaFecha, type ProductoEnCurso } from './recibir-oc';

/** `[PQ.112.13]` Con la cantidad del vale puesta, 12 cajas que vienen con dos caducidades: 8 de febrero y 4 de agosto. */
const cant = { cajas: 12, sueltas: 0, kilos: null, base: 480 };
const doce = (): ProductoEnCurso => llenarConVale(nuevoEnCurso({
  sku: 'PQ2', nombre: 'Chicle menta', caja: { unidad: 'CJA', uxc: 40 }, unidad_base: 'PZA', unidad_pedida: 'CJA', fuera_de_oc: false, liga_pendiente: false, codigo: '750111',
}, '1b4e28ba-2fa1-41d2-883f-0016d3cca427'), { folio: 'V-9', trae: cant, falta: cant }, true);
const fechas = (p: ProductoEnCurso) => { const r = armarPedido(p, '01'); return r.ok ? r.pedido.cajas.map((c) => c.caducidad) : r.motivo; };

describe('dos caducidades del mismo producto', () => {
  it('⭐ 8 con la primera y 4 con la otra, en un solo envío', () => {
    const p = otraFecha(anotarMes(doce(), '2027-02'), 8);
    expect(fechas(p)).toBe('Anota la caducidad de las cajas.');
    expect(porFecha(p)).toEqual([{ mes: '2027-02', cajas: 8 }, { mes: undefined, cajas: 4 }]);
    const listo = anotarMes(p, '2027-08');
    expect(fechas(listo)).toEqual([...Array(8).fill('2027-02-28'), ...Array(4).fill('2027-08-31')]);
    expect(porFecha(listo)).toEqual([{ mes: '2027-02', cajas: 8 }, { mes: '2027-08', cajas: 4 }]);
  });

  it('⛔ no se puede dejar sin cajas a una de las dos', () => {
    const p = anotarMes(doce(), '2027-02');
    for (const n of [0, 12, 13, 2.5, NaN]) expect(otraFecha(p, n)).toBe(p);
    expect(cabeOtraFecha(doce())).toBe(false);
  });

  it('⛔ bajar el total por debajo de las que ya tienen fecha no las quita solas', () => {
    const p = { ...anotarMes(otraFecha(anotarMes(doce(), '2027-02'), 8), '2027-08'), totalTecleado: 5 };
    expect(fechas(p)).toBe('8 cajas ya tienen su fecha: el total no puede ser menor.');
  });

  it('⭐ y si vienen tres: 6, 4 y 2', () => {
    const dos = anotarMes(otraFecha(anotarMes(doce(), '2027-02'), 6), '2027-08');
    expect(cabeOtraFecha(dos)).toBe(true);
    const tres = anotarMes(otraFecha(dos, 4), '2027-11');
    expect(fechas(tres)).toEqual([...Array(6).fill('2027-02-28'), ...Array(4).fill('2027-08-31'), ...Array(2).fill('2027-11-30')]);
  });

  it('⛔ repartir no es decir cuántas llegaron: si la pistola llevaba otras, se sigue preguntando', () => {
    const p = pasarCaja(pasarCaja(anotarMes(doce(), '2027-02')));
    expect(faltaDecirCuantas(otraFecha(p, 8))).toBe(true);
    // Contestado antes de repartir, ya no; otra caja por la pistola lo vuelve a preguntar.
    const dicho = otraFecha(decirCuantas(p, false), 8);
    expect(faltaDecirCuantas(dicho)).toBe(false);
    expect(faltaDecirCuantas(pasarCaja(dicho))).toBe(true);
  });

  it('⛔ repartidas 6 y 6, y al final eran 10: 6 y 4. Si eran 5, la fecha se vuelve a pedir', () => {
    const p = anotarMes(otraFecha(anotarMes(doce(), '2027-02'), 6), '2027-08');
    expect(fechas(decirCuantas({ ...p, escaneadas: 10 }, true))).toEqual([...Array(6).fill('2027-02-28'), ...Array(4).fill('2027-08-31')]);
    for (const n of [5, 6]) expect(fechas(decirCuantas({ ...p, escaneadas: n }, true))).toBe('Anota la caducidad de las cajas.');
  });

  it('⛔ − y + con el total escrito y cajas ya escaneadas: de uno en uno, sin brincar', () => {
    const tres: ProductoEnCurso = { ...doce(), vale: undefined, escaneadas: 0, cajas: Array(3).fill({ mes: '2027-02' }), mesPropuesto: '2027-02', totalTecleado: 0 };
    // Lo que se ve es lo que se guarda: un total menor que lo ya escaneado no se dejaba guardar.
    const guarda = (p: ProductoEnCurso) => fechas({ ...p, mesPropuesto: '2027-02' }).length;
    expect(guarda(moverTotal(tres, 1))).toBe(1);
    expect(guarda(moverTotal({ ...tres, totalTecleado: 1 }, 1))).toBe(2);
    expect(guarda(moverTotal({ ...tres, totalTecleado: 3 }, 1))).toBe(4);
    expect(guarda(moverTotal({ ...tres, totalTecleado: 5 }, -1))).toBe(4);
  });

  it('una sola fecha: todas vuelven a la primera', () => {
    const p = unaSolaFecha(otraFecha(anotarMes(doce(), '2027-02'), 8));
    expect(new Set(fechas(p))).toEqual(new Set(['2027-02-28']));
    expect(fechas(p)).toHaveLength(12);
  });
});
