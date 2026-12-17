import type { ReparticionCompraDto } from '@megadulces/contracts';
import { cj, modeloReparticionPdf, textoEnUnidad, textoFactorUno, textoPorCaja, textoSinUnidad } from './reparticion-pdf';

/**
 * `[PQ.196]` La hoja de repartición (plan §22.6). El testigo es la compra real de la maqueta, medida en prod el
 * 2026-12-15: OC 0007678 · RQ-2026-04800, 37 cajas en Padre Hidalgo, La Piedad, 8 Esquinas y Yurécuaro.
 */
const base = (): ReparticionCompraDto => ({
  estado: 'repartida', motivo: null,
  requisicion: { id: 'r1', folio: 'RQ-2026-04800', recibe: { code: '00', nombre: 'CEDIS' } },
  orden: { sucursal: '00', folio: '0007678', estatus_kepler: 'N' },
  sucursales: [
    { code: '01', nombre: 'Padre Hidalgo', recibe: false }, { code: '02', nombre: 'La Piedad', recibe: false },
    { code: '03', nombre: '8 Esquinas', recibe: false }, { code: '04', nombre: 'Yurécuaro', recibe: false },
  ],
  renglones: [{
    sku: '83206', nombre: 'PALOMITA NATURAL', cajas: 37, por_sucursal: { '01': 13, '02': 10, '03': 13, '04': 1 },
    factor: { unidades_por_caja: 50, unidad: 'pz', fuente: 'orden' }, orden_cajas: 37, aviso: null,
  }],
  total: { cajas: 37, por_sucursal: { '01': 13, '02': 10, '03': 13, '04': 1 }, en_unidad: [{ unidad: 'pz', cantidad: 1850 }], sin_factor: 0 },
  cuadre: { medido: true, cuadra: true, sin_medir: null, solo_en_orden: [], edicion: null },
});
const emitido = new Date(2026, 11, 15, 15, 30);

describe('[PQ.196] modeloReparticionPdf', () => {
  it('la maqueta: una columna por sucursal, con su nombre, y el total igual a la orden', () => {
    const m = modeloReparticionPdf(base(), emitido);
    // «Pedido», no «Llega»: si la orden de Kepler cambia, lo que llega es otra cifra (auditoría).
    expect(m.head).toEqual(['Producto', 'Por caja', 'Pedido', 'Padre Hidalgo', 'La Piedad', '8 Esquinas', 'Yurécuaro']);
    expect(m.body).toEqual([['83206 · PALOMITA NATURAL', '50 pz', '37 cj', '13 cj', '10 cj', '13 cj', '1 cj']]);
    // D56: las piezas van en el renglón de total, debajo de las cajas. `[PQ.196.2]` «Por caja» va VACÍA ahí: no
    // hay un factor único, y 1,850 / 37 sería un promedio disfrazado de dato.
    expect(m.foot).toEqual(['Total', '', '37 cj\n1,850 pz', '13 cj', '10 cj', '13 cj', '1 cj']);
    // `[PQ.196.2]` La cifra del pie se recorre hasta su renglón: 37 cj × 50 pz = 1,850 pz (ley 12).
    expect(Number(m.body[0][1].split(' ')[0]) * Number(m.body[0][2].split(' ')[0])).toBe(1850);
    // Cuando cuadra, se dice con palabras.
    expect(m.notas).toEqual(['Cuadra con la orden de Kepler.']);
    expect(m.orden).toBe('OC 0007678');
    expect(m.requisicion).toBe('RQ-2026-04800');
    expect(m.recibe).toBe('CEDIS');
    expect(m.archivo).toBe('REPARTICION-OC-0007678-CEDIS-2026-12-15-15-30.pdf');
    expect(m.horizontal).toBe(false);
  });

  it('D51: la hoja no lleva ningún precio, importe ni signo de pesos', () => {
    const d = base();
    d.cuadre = { ...d.cuadre, cuadra: false, edicion: { motivo: 'El proveedor sólo tiene 30', por: 'compras1', en: '2026-12-14T18:00:00.000Z' } };
    d.renglones[0].aviso = 'La orden trae 30 cj y la repartición suma 37 cj.';
    const m = modeloReparticionPdf(d, emitido);
    const texto = JSON.stringify([m.head, m.body, m.foot, m.notas]);
    expect(texto).not.toMatch(/\$|costo|precio|importe|IVA/i);
    // Negativa: la misma búsqueda sí ve un precio si alguien lo agrega a una celda.
    expect(JSON.stringify([...m.body, ['$1,234.00']])).toMatch(/\$/);
  });

  it('D52: si la orden no suma lo mismo, se imprime lo pedido y la nota lo dice por producto, con el motivo de la edición', () => {
    const d = base();
    d.renglones[0].aviso = 'La orden trae 30 cj y la repartición suma 37 cj.';
    d.cuadre = { ...d.cuadre, cuadra: false, solo_en_orden: [{ sku: '999', nombre: 'OTRO' }],
      edicion: { motivo: 'El proveedor sólo tiene 30', por: 'compras1', en: '2026-12-14T18:00:00.000Z' } };
    const m = modeloReparticionPdf(d, emitido);
    expect(m.body[0][2]).toBe('37 cj');   // `[PQ.196.2]` «Pedido» corrió a 2: Producto · Por caja · Pedido.
    expect(m.notas[0]).toBe('La orden de Kepler no suma lo mismo que esta repartición. Se imprime lo que se pidió:');
    expect(m.notas[1]).toBe('  83206 PALOMITA NATURAL: La orden trae 30 cj y la repartición suma 37 cj.');
    expect(m.notas[2]).toBe('  999 OTRO: la orden lo trae y no está en la repartición.');
    expect(m.notas[3]).toMatch(/^ {2}La orden se cambió el .*: El proveedor sólo tiene 30$/);
    expect(m.notas.join(' ')).not.toContain('compras1');
  });

  it('lo que no se pudo comparar se imprime también junto al aviso de que no cuadra (auditoría)', () => {
    const d = base();
    d.renglones[0].aviso = 'La orden trae 30 cj y la repartición suma 37 cj.';
    d.cuadre = { ...d.cuadre, cuadra: false, sin_medir: '1 producto no se pudo comparar: la orden no dice su caja.' };
    expect(modeloReparticionPdf(d, emitido).notas.at(-1)).toBe('1 producto no se pudo comparar: la orden no dice su caja.');
    const e = base();
    e.cuadre = { ...e.cuadre, cuadra: null, sin_medir: '1 producto no se pudo comparar: la orden no dice su caja.' };
    const n = modeloReparticionPdf(e, emitido).notas;
    expect(n).toEqual(['1 producto no se pudo comparar: la orden no dice su caja.']);
  });

  it('lo que se queda en la sucursal que recibe se nombra, y una celda sin cajas va vacía', () => {
    const d = base();
    d.sucursales = [{ code: '00', nombre: 'CEDIS', recibe: true }, { code: '01', nombre: 'Padre Hidalgo', recibe: false }];
    d.renglones[0].por_sucursal = { '00': 37 };
    d.total.por_sucursal = { '00': 37 };
    const m = modeloReparticionPdf(d, emitido);
    // `[PQ.196.2]` Las columnas de sucursal arrancan en 3: Producto · Por caja · Pedido.
    expect(m.head.slice(3)).toEqual(['CEDIS (se queda)', 'Padre Hidalgo']);
    expect(m.body[0].slice(3)).toEqual(['37 cj', '']);
    expect(m.foot.slice(3)).toEqual(['37 cj', '0 cj']);
  });

  it('sin orden todavía: lo dice en la hoja', () => {
    const d = base();
    d.orden = null;
    d.cuadre = { medido: false, cuadra: null, sin_medir: 'Todavía no hay orden de compra en Kepler.', solo_en_orden: [], edicion: null };
    const m = modeloReparticionPdf(d, emitido);
    expect(m.orden).toBe('Sin orden de compra');
    expect(m.notas).toContain('Todavía no hay orden de compra en Kepler. No se comparó con Kepler.');
    expect(m.archivo).toBe('REPARTICION-RQ-2026-04800-CEDIS-2026-12-15-15-30.pdf');
  });

  it('más de cuatro sucursales: hoja horizontal', () => {
    const d = base();
    d.sucursales = ['01', '02', '03', '04', '05'].map((c) => ({ code: c, nombre: c, recibe: false }));
    expect(modeloReparticionPdf(d, emitido).horizontal).toBe(true);
  });

  it('D56: la cantidad en la unidad de Kepler no suma kg con pz, y dice cuántos productos quedan fuera', () => {
    const t = { total: { cajas: 3, por_sucursal: {}, en_unidad: [{ unidad: 'pz', cantidad: 100 }, { unidad: 'kg', cantidad: 75 }], sin_factor: 1 } };
    expect(textoEnUnidad(t)).toBe('100 pz · 75 kg');
    expect(textoSinUnidad(t)).toBe('1 producto sin su cantidad en la unidad de Kepler');
    expect(textoSinUnidad({ total: { ...t.total, sin_factor: 3 } })).toBe('3 productos sin su cantidad en la unidad de Kepler');
    const d = base();
    d.total = { ...d.total, sin_factor: 2 };
    expect(modeloReparticionPdf(d, emitido).notas[0]).toBe('El total en la unidad de Kepler no cuenta 2 productos: Kepler no dice su unidad.');
    expect(cj(0.4)).toBe('0.4');
    expect(cj(1850)).toBe('1,850');
  });

  it('`[PQ.196.2]` «Por caja»: el factor de CADA producto, y lo que no se sabe se dice, no se deja en blanco', () => {
    expect(textoPorCaja({ factor: { unidades_por_caja: 50, unidad: 'pz', fuente: 'orden' } })).toBe('50 pz');
    // El plan es fuente válida y se pinta igual: a quien reparte le sirve el número, no de dónde salió.
    expect(textoPorCaja({ factor: { unidades_por_caja: 14, unidad: 'paq', fuente: 'plan' } })).toBe('14 paq');
    // Sin unidad conocida va el número solo; la nota del pie ya dice por qué no entra en el total (D56).
    expect(textoPorCaja({ factor: { unidades_por_caja: 12, unidad: null, fuente: 'orden' } })).toBe('12');
    // ⛔ Sin factor NO va vacío: vacío se lee como cero o como «no aplica» (ley 12).
    expect(textoPorCaja({ factor: null })).toBe('sin dato');
    expect(textoPorCaja({ factor: { unidades_por_caja: 1850, unidad: 'pz', fuente: 'orden' } })).toBe('1,850 pz');
  });

  it('`[PQ.196.2]` un producto sin factor sale «sin dato» en la hoja, y el total NO inventa un factor único', () => {
    const d = base();
    // Dos productos con factores DISTINTOS: es el caso real (OC 0007698, 400 cj y 5,510 paq, ninguno a 13.775).
    d.renglones = [
      { ...d.renglones[0], factor: { unidades_por_caja: 14, unidad: 'paq', fuente: 'orden' } },
      { sku: '90001', nombre: 'SIN FICHA', cajas: 3, por_sucursal: { '01': 3 },
        factor: null, orden_cajas: null, aviso: null },
    ];
    const m = modeloReparticionPdf(d, emitido);
    expect(m.body.map((f) => f[1])).toEqual(['14 paq', 'sin dato']);
    expect(m.body[1][1]).not.toBe('');
    // El pie deja «Por caja» vacía: un promedio ahí se leería como el factor de todos.
    expect(m.foot[1]).toBe('');
    expect(m.foot[0]).toBe('Total');
    // Negativa: si alguien pusiera un promedio en el pie, esta prueba lo ve.
    expect(['Total', '13.775', '40 cj'][1]).not.toBe(m.foot[1]);
  });

  it('`[PQ.196.2]` el factor 1 se muestra pero se EXPLICA: no es una caja de una pieza', () => {
    const d = base();
    d.renglones = [
      { ...d.renglones[0], factor: { unidades_por_caja: 1, unidad: 'pz', fuente: 'orden' } },
      { ...d.renglones[0], sku: '90002', factor: { unidades_por_caja: 1, unidad: 'pz', fuente: 'plan' } },
      { ...d.renglones[0], sku: '90003', factor: { unidades_por_caja: 50, unidad: 'pz', fuente: 'orden' } },
    ];
    const m = modeloReparticionPdf(d, emitido);
    // La celda sigue mostrando el 1: el total de D56 se suma con él y la cifra tiene que ser recorrible (ley 12).
    expect(m.body.map((f) => f[1])).toEqual(['1 pz', '1 pz', '50 pz']);
    // Y la nota, PRIMERA, dice qué significa ese 1 — si no, se lee «la caja trae una pieza».
    expect(m.notas[0]).toBe('2 productos salen a 1 por caja: Kepler no tiene capturada su caja.');
    expect(textoFactorUno({ renglones: [d.renglones[0]] })).toBe('1 producto sale a 1 por caja: Kepler no tiene capturada su caja.');
    // ⛔ Negativa: sin ningún factor 1 la nota NO aparece (si saliera siempre, no mediría nada).
    expect(textoFactorUno({ renglones: [d.renglones[2]] })).toBe('');
    expect(modeloReparticionPdf(base(), emitido).notas[0]).toBe('Cuadra con la orden de Kepler.');
    // Y un producto sin factor no cuenta como factor 1: son dos cosas distintas.
    expect(textoFactorUno({ renglones: [{ ...d.renglones[0], factor: null }] })).toBe('');
  });
});
