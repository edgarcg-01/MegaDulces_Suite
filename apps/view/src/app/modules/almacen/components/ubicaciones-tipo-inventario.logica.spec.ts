import { describe, expect, it } from 'vitest';
import type { InventoryClass, WarehouseLocationRow } from '@megadulces/contracts';
import { cuantasCambian, cuerpoDelCambio, opcionesDeDonde, racksDelPasillo, resumenDelRack } from './ubicaciones-tipo-inventario.logica';

/** `[ICR.Z1.7]` El panel «Para el inventario» del rack: lo que dice y lo que manda guardar. */

type U = Pick<WarehouseLocationRow, 'id' | 'code' | 'zona' | 'pasillo' | 'rack' | 'nivel' | 'estado' | 'inventory_class'>;
const u = (code: string, inventory_class: InventoryClass | null, estado: WarehouseLocationRow['estado'] = 'activa'): U => ({
  id: `id-${code}`, code, zona: code[0] as 'T' | 'B', pasillo: code[1], rack: Number(code.slice(2, 4)), nivel: Number(code[4]), estado, inventory_class,
});

const TA01 = [u('TA011', 'venta'), u('TA012', 'venta'), u('TA013', 'ajeno', 'baja')];
const PASILLO = [...TA01, u('TA021', 'venta'), u('TA031', 'ajeno'), u('TB011', 'venta'), u('BA011', 'bodega')];

describe('[ICR.Z1.7] resumenDelRack', () => {
  it('un solo tipo: lo dice con lo que le pasa a lo contado (el nivel dado de baja no cuenta)', () => {
    expect(resumenDelRack(TA01)).toMatchObject({ estado: 'uno', clase: 'venta', texto: 'Piso de venta', que_pasa: 'Se cuenta y entra al inventario normal.' });
  });
  it('mezclado: dice cada nivel', () => {
    const r = resumenDelRack([u('TA011', 'venta'), u('TA012', 'danado')]);
    expect(r.estado).toBe('mixto');
    if (r.estado !== 'mixto') return;
    expect(r.partes.map((p) => [p.code, p.texto])).toEqual([['TA011', 'Piso de venta'], ['TA012', 'Dañado']]);
  });
  it('⛔ sin el dato (migración pendiente) NO se pinta como «Piso de venta»', () => {
    expect(resumenDelRack([u('TA011', null)])).toEqual({ estado: 'sin_dato' });
  });
  it('sin niveles vivos', () => {
    expect(resumenDelRack([u('TA013', 'venta', 'baja')])).toEqual({ estado: 'vacio' });
  });
});

describe('[ICR.Z1.7] dónde se aplica', () => {
  it('ofrece el rack (por omisión, primero), cada nivel vivo y el pasillo de ESA zona', () => {
    const o = opcionesDeDonde('T', 'A', 1, TA01, PASILLO);
    expect(o.map((x) => x.value)).toEqual(['rack', 'nivel:id-TA011', 'nivel:id-TA012', 'pasillo']);
    expect(o[0].label).toBe('Todo el rack TA01 (2 niveles)');
    expect(o[3].label).toBe('Todo el pasillo A de tienda (3 racks)');
  });
  it('racksDelPasillo no mezcla zonas ni pasillos', () => {
    expect(racksDelPasillo(PASILLO, 'T', 'A')).toEqual(['TA01', 'TA02', 'TA03']);
  });
  it('el cuerpo del PATCH es el que espera el servidor', () => {
    expect(cuerpoDelCambio('w1', 'ajeno', 'rack', 'T', 'A', 1, PASILLO)).toEqual({ warehouse_id: 'w1', inventory_class: 'ajeno', racks: ['TA01'] });
    expect(cuerpoDelCambio('w1', 'danado', 'nivel:id-TA012', 'T', 'A', 1, PASILLO)).toEqual({ warehouse_id: 'w1', inventory_class: 'danado', bin_ids: ['id-TA012'] });
    expect(cuerpoDelCambio('w1', 'bodega', 'pasillo', 'T', 'A', 1, PASILLO)).toEqual({ warehouse_id: 'w1', inventory_class: 'bodega', racks: ['TA01', 'TA02', 'TA03'] });
  });
  it('cuenta sólo lo que cambiaría (con 0 el botón no tiene nada que hacer)', () => {
    expect(cuantasCambian('venta', 'rack', TA01, PASILLO, 'T', 'A')).toBe(0);
    expect(cuantasCambian('ajeno', 'rack', TA01, PASILLO, 'T', 'A')).toBe(2);
    expect(cuantasCambian('ajeno', 'pasillo', TA01, PASILLO, 'T', 'A')).toBe(3);
    expect(cuantasCambian('danado', 'nivel:id-TA012', TA01, PASILLO, 'T', 'A')).toBe(1);
  });
});
