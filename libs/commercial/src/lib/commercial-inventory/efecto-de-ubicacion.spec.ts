/**
 * `[ICR.Z1.7]` El efecto de cada tipo de ubicación y la separación de lo contado para el cierre.
 * Pruebas puras: la integración contra Postgres está en `tipo-de-ubicacion.it.spec.ts`.
 */
import { INVENTORY_CLASSES, type CountedByClassPart, type InventoryClass } from '@megadulces/contracts';
import {
  causasDeMermaEnElCatalogo,
  efectoDeUbicacion,
  separarLoContado,
  tiposSinEfecto,
} from './efecto-de-ubicacion';
import { tipoDeLaCaptura, tipoDelRack } from './tipo-de-ubicacion.lectura';

const parte = (slot: string, inventory_class: InventoryClass | null, cantidad: number): CountedByClassPart => ({
  item_id: 'i1',
  product_id: 'p1',
  slot,
  inventory_class,
  efecto: inventory_class ? efectoDeUbicacion(inventory_class).clase : null,
  origen: inventory_class ? 'nivel' : 'sin_ubicacion',
  cantidad,
  capturas: 1,
});

describe('[ICR.Z1.7] efectoDeUbicacion', () => {
  it('todo tipo que ofrece la pantalla tiene efecto (y no sobra ninguno)', () => {
    expect(tiposSinEfecto()).toEqual([]);
    expect(INVENTORY_CLASSES.map((k) => k.key).sort()).toEqual(
      ['ajeno', 'anden', 'bodega', 'danado', 'devolucion', 'no_vendible', 'transito', 'venta'],
    );
  });

  it.each(['venta', 'bodega', 'anden'] as const)('%s → existencia vendible normal', (t) => {
    const e = efectoDeUbicacion(t);
    expect(e).toMatchObject({ clase: 'vendible', seCuenta: true, entraAlCuadre: true, esNuestro: true, vendible: true, causa: null, reporteAparte: null });
  });

  it.each([
    ['devolucion', 'devolucion'],
    ['danado', 'dañado'],
    ['no_vendible', 'caducado'],
  ] as const)('%s → merma conocida con causa %s, entra al cuadre y va al reporte aparte', (t, causa) => {
    const e = efectoDeUbicacion(t);
    expect(e).toMatchObject({ clase: 'merma_conocida', seCuenta: true, entraAlCuadre: true, esNuestro: true, vendible: false, causa, reporteAparte: 'merma_conocida' });
  });

  it('las causas de la merma conocida existen en el catálogo único de D', () => {
    expect(causasDeMermaEnElCatalogo()).toBe(true);
  });

  it('⛔ ajeno: se cuenta y NO entra al ajuste (no es nuestro)', () => {
    expect(efectoDeUbicacion('ajeno')).toMatchObject({ clase: 'ajeno', seCuenta: true, entraAlCuadre: false, esNuestro: false, reporteAparte: 'ajeno' });
  });

  it('⛔ en tránsito: se cuenta, se declara aparte y no se ajusta', () => {
    expect(efectoDeUbicacion('transito')).toMatchObject({ clase: 'transito', seCuenta: true, entraAlCuadre: false, esNuestro: true, reporteAparte: 'transito' });
  });

  it('un tipo desconocido LANZA: no se adivina qué entra al ajuste', () => {
    expect(() => efectoDeUbicacion('cuarentena' as InventoryClass)).toThrow(/desconocido/);
  });

  it('la frase que lee la gente dice lo mismo que el efecto', () => {
    for (const k of INVENTORY_CLASSES) {
      const e = efectoDeUbicacion(k.key);
      if (e.clase === 'vendible') expect(k.que_pasa).toMatch(/inventario normal/);
      if (e.clase === 'merma_conocida') expect(k.que_pasa).toMatch(/merma conocida/);
      if (!e.entraAlCuadre) expect(k.que_pasa).toMatch(/no (entra al ajuste|se ajusta)/);
    }
  });
});

describe('[ICR.Z1.7] separarLoContado', () => {
  it('⛔ NEGATIVA: lo contado en un anaquel ajeno sale del ajuste; lo de venta entra', () => {
    const s = separarLoContado(8, [parte('count_1', 'venta', 3), parte('count_1', 'ajeno', 5)]);
    expect(s).toEqual({
      medido: true, vuelta: 'count_1', final_qty: 8, entra_al_cuadre: 3, vendible: 3,
      merma_conocida: [], fuera_del_ajuste: { ajeno: 5, transito: 0 }, sin_tipo: 0,
    });
  });

  it('CONTROL: el mismo conteo en un anaquel de venta entra entero', () => {
    const s = separarLoContado(8, [parte('count_1', 'venta', 3), parte('count_1', 'venta', 5)]);
    expect(s).toMatchObject({ medido: true, entra_al_cuadre: 8, fuera_del_ajuste: { ajeno: 0, transito: 0 } });
  });

  it('tránsito sale del ajuste; la merma conocida se queda en el cuadre y se reporta con su causa', () => {
    const s = separarLoContado(10, [parte('count_2', 'bodega', 4), parte('count_2', 'transito', 2), parte('count_2', 'danado', 3), parte('count_2', 'no_vendible', 1)]);
    expect(s).toMatchObject({ medido: true, vuelta: 'count_2', entra_al_cuadre: 8, vendible: 4, fuera_del_ajuste: { ajeno: 0, transito: 2 } });
    if (!s.medido) throw new Error('debía medir');
    expect(s.merma_conocida).toEqual([
      { causa: 'dañado', tipo: 'danado', cantidad: 3 },
      { causa: 'caducado', tipo: 'no_vendible', cantidad: 1 },
    ]);
  });

  it('lo contado sin tipo sabido entra al cuadre (lado seguro) y se declara', () => {
    const s = separarLoContado(6, [parte('count_1', null, 6)]);
    expect(s).toMatchObject({ medido: true, entra_al_cuadre: 6, vendible: 6, sin_tipo: 6 });
  });

  it('usa la vuelta cuya suma es el número final (la última si varias)', () => {
    const s = separarLoContado(7, [parte('count_1', 'ajeno', 7), parte('count_2', 'venta', 9), parte('count_3', 'venta', 7)]);
    expect(s).toMatchObject({ medido: true, vuelta: 'count_3', entra_al_cuadre: 7 });
  });

  it('si ninguna vuelta suma el número final, NO reparte por proporción: medido false', () => {
    const s = separarLoContado(5, [parte('count_1', 'ajeno', 3), parte('count_1', 'venta', 1)]);
    expect(s.medido).toBe(false);
    if (s.medido) throw new Error('no debía medir');
    expect(s.motivo).toMatch(/Ninguna vuelta suma 5/);
  });

  it('sin capturas (pasa a cero o quedó por recuento): todo entra, nada que excluir', () => {
    expect(separarLoContado(0, [])).toMatchObject({ medido: true, vuelta: null, entra_al_cuadre: 0, fuera_del_ajuste: { ajeno: 0, transito: 0 } });
  });
});

describe('[ICR.Z1.7] de qué tipo vino una captura', () => {
  const porBin = new Map<string, { inventory_class: InventoryClass }>([['n1', { inventory_class: 'danado' }]]);
  const porRack = new Map<string, Array<{ inventory_class: InventoryClass }>>([
    ['rUniforme', [{ inventory_class: 'ajeno' }, { inventory_class: 'ajeno' }]],
    ['rMixto', [{ inventory_class: 'venta' }, { inventory_class: 'ajeno' }]],
  ]);

  it('el nivel de la captura manda sobre el rack', () => {
    expect(tipoDeLaCaptura({ aisle_id: 'rMixto', bin_id: 'n1' }, porBin, porRack)).toEqual({ inventory_class: 'danado', origen: 'nivel' });
  });
  it('sin nivel, un rack de un solo tipo lo da', () => {
    expect(tipoDeLaCaptura({ aisle_id: 'rUniforme', bin_id: null }, porBin, porRack)).toEqual({ inventory_class: 'ajeno', origen: 'rack' });
  });
  it('⛔ sin nivel en un rack mixto NO se adivina', () => {
    expect(tipoDeLaCaptura({ aisle_id: 'rMixto', bin_id: null }, porBin, porRack)).toEqual({ inventory_class: null, origen: 'rack_mixto_sin_nivel' });
  });
  it('sin rack (el montón): no se sabe', () => {
    expect(tipoDeLaCaptura({ aisle_id: null, bin_id: null }, porBin, porRack)).toEqual({ inventory_class: null, origen: 'sin_ubicacion' });
  });
  it('tipoDelRack: uno, mixto o nada', () => {
    expect(tipoDelRack([{ inventory_class: 'venta' }])).toBe('venta');
    expect(tipoDelRack([{ inventory_class: 'venta' }, { inventory_class: 'bodega' }])).toBe('mixto');
    expect(tipoDelRack([])).toBeNull();
  });
});
