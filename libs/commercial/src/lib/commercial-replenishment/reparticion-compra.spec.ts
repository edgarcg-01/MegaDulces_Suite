// [CG.38.1] Sin `import ... from 'vitest'`: la config usa `globals: true`.
import {
  armarReparticion, avisoCantidad, AVISO_SIN_RENGLON, MOTIVO_ANTERIOR, MOTIVO_ORDEN_CANCELADA, MOTIVO_REQUISICION_CANCELADA,
  MOTIVO_SIN_REQUISICION, SIN_SUCURSAL,
  type EntradaReparticion, type RenglonRequisicionReparto,
} from './reparticion-compra';

/**
 * `[PQ.196]` La repartición de una compra (plan §22.6). El testigo es una compra REAL, medida en prod el
 * 2026-12-15 (sólo lectura): RQ-2026-04800 → OC 00/0007678, 83206 Palomita natural, 37 cajas repartidas
 * 13 / 10 / 13 / 1, y la orden de Kepler trae 1,850 PZA con 50 por caja.
 */
const R = (destino: string | null, cajas: number, extra: Partial<RenglonRequisicionReparto> = {}): RenglonRequisicionReparto => ({
  sku: '83206', nombre: 'PALOMITA NATURAL', cajas, destino_code: destino,
  destino_nombre: destino ? ({ '00': 'CEDIS', '01': 'Padre Hidalgo', '02': 'La Piedad', '03': '8 Esquinas', '04': 'Yurécuaro' } as Record<string, string>)[destino] ?? destino : null,
  factor_plan: 50, unidad_base: 'PZA', ...extra,
});

const maqueta = (cambios: Partial<EntradaReparticion> = {}): EntradaReparticion => ({
  requisicion: { id: 'r1', folio: 'RQ-2026-04800', recibe_code: '00', recibe_nombre: 'CEDIS' },
  orden: { sucursal: '00', folio: '0007678' },
  orden_replica: { estatus_kepler: 'N' },
  renglones: [R('01', 13), R('02', 10), R('03', 13), R('04', 1)],
  orden_renglones: [{ sku: '83206', nombre: 'PALOMITA NATURAL', cantidad: 1850, unidad: 'PZA', unidades_por_caja: 50 }],
  edicion: null,
  ...cambios,
});

/** Todas las llaves de un objeto, a cualquier profundidad. */
function llaves(o: unknown, out: string[] = []): string[] {
  if (Array.isArray(o)) o.forEach((x) => llaves(x, out));
  else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { out.push(k); llaves(v, out); }
  return out;
}

describe('[PQ.196] armarReparticion', () => {
  it('la maqueta: 37 cajas en cuatro sucursales, 1,850 PZA, cuadra con la orden', () => {
    const d = armarReparticion(maqueta());
    expect(d.estado).toBe('repartida');
    // El orden canónico del negocio (WAREHOUSE_DISPLAY_ORDER): Padre Hidalgo, 8 Esquinas, La Piedad, Yurécuaro.
    expect(d.sucursales.map((s) => s.code)).toEqual(['01', '03', '02', '04']);
    expect(d.renglones).toHaveLength(1);
    expect(d.renglones[0].cajas).toBe(37);
    expect(d.renglones[0].por_sucursal).toEqual({ '01': 13, '02': 10, '03': 13, '04': 1 });
    expect(d.renglones[0].orden_cajas).toBe(37);
    expect(d.renglones[0].aviso).toBeNull();
    expect(d.total.cajas).toBe(37);
    expect(d.total.en_unidad).toEqual([{ unidad: 'pz', cantidad: 1850 }]);
    expect(d.cuadre).toMatchObject({ medido: true, cuadra: true, sin_medir: null, solo_en_orden: [] });
  });

  it('la suma por sucursal es igual al total de cada producto y de la hoja', () => {
    const d = armarReparticion(maqueta({
      renglones: [R('01', 13), R('02', 10), R('03', 13), R('04', 1),
        R('01', 2.5, { sku: '100', nombre: 'CHICLE' }), R('00', 4, { sku: '100', nombre: 'CHICLE' })],
      orden_renglones: [],
    }));
    for (const r of d.renglones) {
      const suma = Object.values(r.por_sucursal).reduce((s, v) => s + v, 0);
      expect(suma, r.sku).toBeCloseTo(r.cajas, 6);
    }
    expect(Object.values(d.total.por_sucursal).reduce((s, v) => s + v, 0)).toBeCloseTo(d.total.cajas, 6);
    expect(d.total.cajas).toBe(43.5);
  });

  it('el control de la suma ve un renglón de más (negativa): no se puede pasar por cuadrado', () => {
    const d = armarReparticion(maqueta());
    const roto = { ...d.renglones[0], por_sucursal: { ...d.renglones[0].por_sucursal, '05': 1 } };
    const suma = Object.values(roto.por_sucursal).reduce((s, v) => s + v, 0);
    expect(suma).not.toBeCloseTo(roto.cajas, 6);
  });

  it('D52: si en Kepler cambiaron la cantidad, muestra lo pedido y avisa, sin recalcular', () => {
    const d = armarReparticion(maqueta({
      orden_renglones: [{ sku: '83206', nombre: 'PALOMITA NATURAL', cantidad: 1500, unidad: 'PZA', unidades_por_caja: 50 }],
    }));
    expect(d.renglones[0].por_sucursal).toEqual({ '01': 13, '02': 10, '03': 13, '04': 1 });
    expect(d.renglones[0].orden_cajas).toBe(30);
    expect(d.renglones[0].aviso).toBe(avisoCantidad(30, 37));
    expect(d.renglones[0].aviso).toBe('La orden trae 30 cj y la repartición suma 37 cj.');
    expect(d.cuadre.cuadra).toBe(false);
  });

  it('D52 con PQ.160: la última edición hecha desde la Suite viaja con su motivo', () => {
    const edicion = { motivo: 'El proveedor sólo tiene 30 cajas', por: 'compras1', en: '2026-12-14T18:00:00.000Z' };
    const d = armarReparticion(maqueta({
      orden_renglones: [{ sku: '83206', nombre: null, cantidad: 1500, unidad: 'PZA', unidades_por_caja: 50 }], edicion,
    }));
    expect(d.cuadre.edicion).toEqual(edicion);
  });

  it('la orden ya no trae un producto, o trae uno que no está en la repartición', () => {
    const d = armarReparticion(maqueta({
      orden_renglones: [{ sku: '999', nombre: 'OTRO', cantidad: 10, unidad: 'PZA', unidades_por_caja: 10 }],
    }));
    expect(d.renglones[0].aviso).toBe(AVISO_SIN_RENGLON);
    expect(d.renglones[0].orden_cajas).toBe(0);
    expect(d.cuadre.solo_en_orden).toEqual([{ sku: '999', nombre: 'OTRO' }]);
    expect(d.cuadre.cuadra).toBe(false);
  });

  it('orden hecha a mano en Kepler: dice que no hay repartición guardada', () => {
    const d = armarReparticion(maqueta({ requisicion: null, renglones: [] }));
    expect(d.estado).toBe('sin_reparticion');
    expect(d.motivo).toBe(MOTIVO_SIN_REQUISICION);
    expect(d.renglones).toEqual([]);
  });

  it('requisición anterior al 19-oct (sin destino guardado): no se inventa la repartición', () => {
    const d = armarReparticion(maqueta({ renglones: [R(null, 13), R(null, 24)] }));
    expect(d.estado).toBe('sin_reparticion');
    expect(d.motivo).toBe(MOTIVO_ANTERIOR);
  });

  it('compra directa (todo se queda en la que recibe): no se reparte', () => {
    const d = armarReparticion(maqueta({ renglones: [R('00', 37)] }));
    expect(d.estado).toBe('no_se_reparte');
    expect(d.motivo).toBe('Todo se queda en CEDIS.');
    expect(d.sucursales).toEqual([]);
  });

  it('si el CEDIS se queda una parte, su columna va primero y dice que es la que recibe', () => {
    const d = armarReparticion(maqueta({ renglones: [R('03', 13), R('00', 5), R('01', 19)],
      orden_renglones: [{ sku: '83206', nombre: null, cantidad: 1850, unidad: 'PZA', unidades_por_caja: 50 }] }));
    expect(d.sucursales).toEqual([
      { code: '00', nombre: 'CEDIS', recibe: true },
      { code: '01', nombre: 'Padre Hidalgo', recibe: false },
      { code: '03', nombre: '8 Esquinas', recibe: false },
    ]);
    expect(d.cuadre.cuadra).toBe(true);
  });

  it('un renglón sin destino guardado junto a otros: va en su propia columna, no en la que recibe', () => {
    const d = armarReparticion(maqueta({ renglones: [R('01', 13), R(null, 24)], orden_renglones: [] }));
    expect(d.sucursales.at(-1)).toEqual({ code: null, nombre: SIN_SUCURSAL, recibe: false });
    expect(d.renglones[0].por_sucursal).toEqual({ '01': 13, '': 24 });
  });

  it('D56: sin factor dice «sin factor», nunca 0; y no suma KG con PZA', () => {
    const d = armarReparticion(maqueta({
      renglones: [R('01', 2), R('01', 3, { sku: '200', nombre: 'AZUCAR', factor_plan: null }),
        R('02', 1, { sku: '300', nombre: 'GOMITA', factor_plan: null })],
      orden_renglones: [
        { sku: '83206', nombre: null, cantidad: 100, unidad: 'PZA', unidades_por_caja: 50 },
        { sku: '200', nombre: null, cantidad: 75, unidad: 'KG', unidades_por_caja: 25 },
        { sku: '300', nombre: null, cantidad: 4, unidad: 'PAQ', unidades_por_caja: null },
      ],
    }));
    expect(d.total.en_unidad).toEqual([{ unidad: 'pz', cantidad: 100 }, { unidad: 'kg', cantidad: 75 }]);
    expect(d.total.sin_factor).toBe(1);
    const gomita = d.renglones.find((r) => r.sku === '300')!;
    expect(gomita.factor).toBeNull();
    expect(gomita.orden_cajas).toBeNull();
    expect(d.cuadre.cuadra).toBeNull();
    expect(d.cuadre.sin_medir).toBe('1 producto no se pudo comparar: la orden no dice su caja.');
  });

  it('sin orden todavía, el factor sale del plan en la unidad base de la ficha y el cuadre dice por qué no se midió', () => {
    const d = armarReparticion(maqueta({ orden: null, orden_replica: null, orden_renglones: [] }));
    expect(d.estado).toBe('repartida');
    expect(d.renglones[0].factor).toEqual({ unidades_por_caja: 50, unidad: 'pz', fuente: 'plan' });
    expect(d.total.en_unidad).toEqual([{ unidad: 'pz', cantidad: 1850 }]);
    expect(d.cuadre).toMatchObject({ medido: false, cuadra: null, sin_medir: 'Todavía no hay orden de compra en Kepler.' });
  });

  it('auditoría: sin unidad conocida no se suma con las demás bajo un rótulo inventado (antes «u.» juntaba pz y kg)', () => {
    const d = armarReparticion(maqueta({ orden: null, orden_replica: null, orden_renglones: [],
      renglones: [R('01', 2), R('02', 3, { sku: '200', nombre: 'AZUCAR', factor_plan: 25, unidad_base: 'KGS' }),
        R('02', 4, { sku: '300', nombre: 'GOMITA', factor_plan: 10, unidad_base: '500' }),
        R('01', 1, { sku: '400', nombre: 'CHICLE', factor_plan: 20, unidad_base: null })] }));
    expect(d.total.en_unidad).toEqual([{ unidad: 'pz', cantidad: 100 }, { unidad: 'kg', cantidad: 75 }]);
    expect(d.total.sin_factor).toBe(2);
    expect(d.renglones.find((r) => r.sku === '300')!.factor).toEqual({ unidades_por_caja: 10, unidad: null, fuente: 'plan' });
  });

  it('una unidad de Kepler llamada CJA no entra al total: la hoja ya cuenta en cajas (08/0000617)', () => {
    const d = armarReparticion(maqueta({
      orden_renglones: [{ sku: '83206', nombre: null, cantidad: 444, unidad: 'CJA', unidades_por_caja: 12 }],
    }));
    expect(d.total.en_unidad).toEqual([]);
    expect(d.total.sin_factor).toBe(1);
  });

  it('orden cancelada en Kepler: no hay hoja (iría al CEDIS igual que una buena)', () => {
    const d = armarReparticion(maqueta({ orden_replica: { estatus_kepler: 'C' }, orden_renglones: [] }));
    expect(d.estado).toBe('cancelada');
    expect(d.motivo).toBe(MOTIVO_ORDEN_CANCELADA);
    expect(d.renglones).toEqual([]);
  });

  it('requisición cancelada: no hay hoja, aunque la orden siga viva en Kepler', () => {
    const d = armarReparticion(maqueta({ requisicion: { id: 'r1', folio: 'RQ-2026-04800', recibe_code: '00', recibe_nombre: 'CEDIS', cancelada: true } }));
    expect(d.estado).toBe('cancelada');
    expect(d.motivo).toBe(MOTIVO_REQUISICION_CANCELADA);
  });

  it('las sucursales van en el orden de siempre de la Suite, no por clave (Morelia Abastos antes que La Piedad)', () => {
    const d = armarReparticion(maqueta({ renglones: [R('05', 1), R('02', 1), R('08', 1)], orden_renglones: [] }));
    expect(d.sucursales.map((x) => x.code)).toEqual(['08', '02', '05']);
  });

  it('caja fraccionada: la Suite la escribe en unidad base con c58 = 1 y se lee con el factor del plan (OC 08/0000521)', () => {
    const d = armarReparticion(maqueta({
      renglones: [R('01', 0.3, { factor_plan: 100 }), R('02', 0.1, { factor_plan: 100 })],
      orden_renglones: [{ sku: '83206', nombre: null, cantidad: 40, unidad: 'PZA', unidades_por_caja: 1 }],
    }));
    expect(d.renglones[0].orden_cajas).toBe(0.4);
    expect(d.renglones[0].aviso).toBeNull();
    expect(d.renglones[0].factor).toEqual({ unidades_por_caja: 100, unidad: 'pz', fuente: 'plan' });
    expect(d.total.en_unidad).toEqual([{ unidad: 'pz', cantidad: 40 }]);
    expect(d.cuadre.cuadra).toBe(true);
  });

  it('renglón escrito en CJA con c58 = 1 ([KR.6]): la cantidad ya son cajas', () => {
    const d = armarReparticion(maqueta({
      orden_renglones: [{ sku: '83206', nombre: null, cantidad: 37, unidad: 'CJA', unidades_por_caja: 1 }],
    }));
    expect(d.renglones[0].orden_cajas).toBe(37);
    expect(d.renglones[0].factor).toEqual({ unidades_por_caja: 50, unidad: 'pz', fuente: 'plan' });
    expect(d.total.en_unidad).toEqual([{ unidad: 'pz', cantidad: 1850 }]);
    expect(d.cuadre.cuadra).toBe(true);
  });

  it('una orden que repite el SKU en dos renglones se suma antes de comparar', () => {
    const d = armarReparticion(maqueta({ orden_renglones: [
      { sku: '83206 ', nombre: null, cantidad: 1000, unidad: 'PZA', unidades_por_caja: 50 },
      { sku: '83206', nombre: null, cantidad: 850, unidad: 'PZA', unidades_por_caja: 50 },
    ] }));
    expect(d.renglones[0].orden_cajas).toBe(37);
    expect(d.cuadre.cuadra).toBe(true);
  });

  it('D51: el resultado no lleva ningún precio ni importe', () => {
    const prohibidas = /cost|costo|precio|price|importe|monto|amount|total_ci|iva|ieps/i;
    for (const e of [maqueta(), maqueta({ requisicion: null }), maqueta({ orden: null, orden_replica: null })]) {
      const malas = llaves(armarReparticion(e)).filter((k) => prohibidas.test(k));
      expect(malas).toEqual([]);
    }
    // La negativa: la misma búsqueda SÍ ve una llave de precio si alguien la agrega.
    expect(llaves({ renglones: [{ costo_caja: 1 }] }).filter((k) => prohibidas.test(k))).toEqual(['costo_caja']);
  });
});
