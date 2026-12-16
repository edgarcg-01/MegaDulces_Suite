import {
  armarReparticion, skusSinReflejar, textoSinReflejar,
  type CambioOrdenReparto, type EntradaReparticion, type RenglonOrdenReparto, type RenglonRequisicionReparto,
} from './reparticion-compra';

/**
 * `[PQ.196.1]` La repartición justo después de editar cantidades desde la Suite (`[PQ.160]`). La edición se escribe en
 * Kepler al momento y la copia que lee la Suite tarda: en ese rato la copia trae la cantidad de ANTES, que es la que
 * se pidió, y la hoja decía «Cuadra» de una orden que ya no cuadra. Vectores inventados.
 */
const R = (destino: string, cajas: number, sku = '70001', nombre = 'PALETA DE PRUEBA'): RenglonRequisicionReparto => ({
  sku, nombre, cajas, destino_code: destino, destino_nombre: `Sucursal ${destino}`, factor_plan: 50, unidad_base: 'PZA',
});
/** 50 piezas por caja: `cantidad` va en piezas, como la guarda Kepler. */
const L = (renglon: number | null, cajas: number, sku = '70001'): RenglonOrdenReparto => ({
  renglon, sku, nombre: null, cantidad: cajas * 50, unidad: 'PZA', unidades_por_caja: 50,
});
const cambio = (antes: number, despues: number, renglon = 1, sku = '70001'): CambioOrdenReparto => ({ renglon, sku, antes, despues });
const EDICION = { motivo: 'El proveedor sólo tiene 30', por: 'compras1', en: '2026-12-14T18:00:00.000Z' };

const armar = (orden: RenglonOrdenReparto[], ediciones: CambioOrdenReparto[][], renglones = [R('01', 20), R('02', 17)]) => {
  const e: EntradaReparticion = {
    requisicion: { id: 'r1', folio: 'RQ-2026-00001', recibe_code: '00', recibe_nombre: 'CEDIS' },
    orden: { sucursal: '00', folio: '0000001' },
    orden_replica: { estatus_kepler: 'N' },
    renglones, orden_renglones: orden,
    edicion: ediciones.length ? EDICION : null,
    cambios_ediciones: ediciones,
  };
  return armarReparticion(e);
};

describe('[PQ.196.1] la orden se editó desde la Suite', () => {
  it('CONTROL: sin edición, 37 pedidas y 37 en la orden cuadran', () => {
    const d = armar([L(1, 37)], []);
    expect(d.cuadre).toMatchObject({ cuadra: true, sin_medir: null, edicion_sin_reflejar: false });
  });

  it('la copia de Kepler aún trae la cantidad de antes: NO dice que cuadra y lo avisa', () => {
    const d = armar([L(1, 37)], [[cambio(37, 30)]]);
    expect(d.cuadre.cuadra).toBeNull();
    expect(d.cuadre.edicion_sin_reflejar).toBe(true);
    expect(d.cuadre.sin_medir).toBe('Kepler aún muestra la cantidad anterior de 1 producto.');
    expect(d.renglones[0].orden_cajas).toBeNull();
    // Lo que se pidió no cambia (D52).
    expect(d.renglones[0].por_sucursal).toEqual({ '01': 20, '02': 17 });
    expect(d.total.cajas).toBe(37);
  });

  it('cuando la copia ya trae la cantidad nueva, se compara como siempre', () => {
    const d = armar([L(1, 30)], [[cambio(37, 30)]]);
    expect(d.cuadre).toMatchObject({ cuadra: false, edicion_sin_reflejar: false, sin_medir: null });
    expect(d.renglones[0].aviso).toBe('La orden trae 30 cj y la repartición suma 37 cj.');
  });

  it('una edición que la deja igual que lo pedido cuadra en cuanto llega, y antes no acusa una diferencia', () => {
    expect(armar([L(1, 30)], [[cambio(30, 37)]]).cuadre).toMatchObject({ cuadra: null, edicion_sin_reflejar: true });
    expect(armar([L(1, 37)], [[cambio(30, 37)]]).cuadre).toMatchObject({ cuadra: true, edicion_sin_reflejar: false });
  });

  it('dos ediciones seguidas: cualquiera de las cantidades anteriores está en camino, sólo la última ya llegó', () => {
    const eds = [[cambio(30, 25)], [cambio(37, 30)]]; // de la más nueva a la más vieja
    expect(armar([L(1, 37)], eds).cuadre.edicion_sin_reflejar).toBe(true);
    expect(armar([L(1, 30)], eds).cuadre.edicion_sin_reflejar).toBe(true);
    const ya = armar([L(1, 25)], eds);
    expect(ya.cuadre).toMatchObject({ cuadra: false, edicion_sin_reflejar: false });
    expect(ya.renglones[0].aviso).toBe('La orden trae 25 cj y la repartición suma 37 cj.');
  });

  it('ida y vuelta (37 → 30 → 37): con 37 en la copia ya está al día y cuadra', () => {
    const d = armar([L(1, 37)], [[cambio(30, 37)], [cambio(37, 30)]]);
    expect(d.cuadre).toMatchObject({ cuadra: true, edicion_sin_reflejar: false });
  });

  it('si después la cambiaron en Kepler a otra cantidad, no se queda «en camino» para siempre: se compara', () => {
    const d = armar([L(1, 33)], [[cambio(37, 30)]]);
    expect(d.cuadre).toMatchObject({ cuadra: false, edicion_sin_reflejar: false });
    expect(d.renglones[0].orden_cajas).toBe(33);
  });

  it('un producto en camino no tapa a otro que de verdad no cuadra', () => {
    const d = armar([L(1, 37), L(2, 8, '70002')], [[cambio(37, 30)]],
      [R('01', 37), R('01', 10, '70002', 'CHICLE DE PRUEBA')]);
    expect(d.cuadre.cuadra).toBe(false);
    expect(d.cuadre.edicion_sin_reflejar).toBe(true);
    expect(d.renglones.find((r) => r.sku === '70002')!.aviso).toBe('La orden trae 8 cj y la repartición suma 10 cj.');
    expect(d.renglones.find((r) => r.sku === '70001')!.aviso).toBeNull();
  });

  it('cajas fraccionadas escritas en unidad base (empaque 1): se comparan en la misma presentación que la edición', () => {
    const base: RenglonOrdenReparto = { renglon: 1, sku: '70001', nombre: null, cantidad: 1850, unidad: 'PZA', unidades_por_caja: 1 };
    expect([...skusSinReflejar([base], [[cambio(1850, 1500)]])]).toEqual(['70001']);
    expect([...skusSinReflejar([{ ...base, cantidad: 1500 }], [[cambio(1850, 1500)]])]).toEqual([]);
  });

  it('se empareja por renglón Y producto: sin renglón, o con otro producto en ese renglón, no se supone nada', () => {
    expect(skusSinReflejar([L(null, 37)], [[cambio(37, 30)]]).size).toBe(0);
    expect(skusSinReflejar([L(2, 37)], [[cambio(37, 30)]]).size).toBe(0);
    expect(skusSinReflejar([L(1, 37, '99999')], [[cambio(37, 30)]]).size).toBe(0);
    // El mismo vector con su renglón y su producto sí se ve.
    expect(skusSinReflejar([L(1, 37)], [[cambio(37, 30)]]).size).toBe(1);
  });

  it('el aviso concuerda en número', () => {
    expect(textoSinReflejar(1)).toBe('Kepler aún muestra la cantidad anterior de 1 producto.');
    expect(textoSinReflejar(3)).toBe('Kepler aún muestra la cantidad anterior de 3 productos.');
  });
});
