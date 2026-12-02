import {
  INVENTORY_CLASSES,
  inventoryClassLabel,
  type InventoryClass,
  type LocationZone,
  type SetInventoryClassBody,
  type WarehouseLocationRow,
} from '@megadulces/contracts';

/**
 * `[ICR.Z1.7]` Lo que decide el panel «Para el inventario» del rack, sin Angular (se prueba solo).
 *
 * Un rack se cambia entero con un toque; un nivel suelto o todo el pasillo, eligiendo «dónde».
 * Los niveles dados de baja no cuentan: no se recorren ni se cambian.
 */

type Nivel = Pick<WarehouseLocationRow, 'id' | 'code' | 'nivel' | 'estado' | 'inventory_class'>;

export type ResumenDelRack =
  | { estado: 'sin_dato' }
  | { estado: 'vacio' }
  | { estado: 'uno'; clase: InventoryClass; texto: string; que_pasa: string }
  | { estado: 'mixto'; texto: string; partes: Array<{ nivel: number | null; code: string; clase: InventoryClass; texto: string }> };

const vivos = <T extends Pick<Nivel, 'estado'>>(n: readonly T[]): T[] => n.filter((x) => x.estado !== 'baja');

export function quePasa(c: InventoryClass): string {
  return INVENTORY_CLASSES.find((k) => k.key === c)?.que_pasa ?? '';
}

/**
 * Qué es el rack para el inventario. `sin_dato` = la base no tiene el tipo (migración pendiente):
 * se dice, nunca se pinta como «Piso de venta».
 */
export function resumenDelRack(niveles: readonly Nivel[]): ResumenDelRack {
  const v = vivos(niveles);
  if (!v.length) return { estado: 'vacio' };
  if (v.some((n) => n.inventory_class == null)) return { estado: 'sin_dato' };
  const clases = new Set(v.map((n) => n.inventory_class as InventoryClass));
  if (clases.size === 1) {
    const clase = [...clases][0];
    return { estado: 'uno', clase, texto: inventoryClassLabel(clase), que_pasa: quePasa(clase) };
  }
  return {
    estado: 'mixto',
    texto: 'Mezclado: cada nivel dice lo suyo',
    partes: v.map((n) => ({ nivel: n.nivel, code: n.code, clase: n.inventory_class as InventoryClass, texto: inventoryClassLabel(n.inventory_class) })),
  };
}

/** `rack` = todo el rack · `pasillo` = todo el pasillo de esta zona · `nivel:<id>` = un nivel. */
export type Donde = 'rack' | 'pasillo' | `nivel:${string}`;

export interface OpcionDonde {
  value: Donde;
  label: string;
}

const dos = (n: number) => String(n).padStart(2, '0');
const nombreZona = (z: LocationZone) => (z === 'B' ? 'bodega' : 'tienda');

/** Los códigos de rack (`TA01`) vivos de un pasillo de esta zona. */
export function racksDelPasillo(delPasillo: ReadonlyArray<Pick<WarehouseLocationRow, 'zona' | 'pasillo' | 'rack' | 'estado'>>, zona: LocationZone, pasillo: string): string[] {
  const r = new Set<number>();
  for (const u of delPasillo) if (u.zona === zona && u.pasillo === pasillo && u.rack != null && u.estado !== 'baja') r.add(u.rack);
  return [...r].sort((a, b) => a - b).map((n) => `${zona}${pasillo}${dos(n)}`);
}

export function opcionesDeDonde(
  zona: LocationZone,
  pasillo: string,
  rack: number,
  niveles: readonly Nivel[],
  delPasillo: ReadonlyArray<Pick<WarehouseLocationRow, 'zona' | 'pasillo' | 'rack' | 'estado'>>,
): OpcionDonde[] {
  const v = vivos(niveles);
  const codigo = `${zona}${pasillo}${dos(rack)}`;
  const o: OpcionDonde[] = [{ value: 'rack', label: `Todo el rack ${codigo} (${v.length} ${v.length === 1 ? 'nivel' : 'niveles'})` }];
  if (v.length > 1) for (const n of v) o.push({ value: `nivel:${n.id}`, label: `Sólo el nivel ${n.nivel ?? '?'} (${n.code})` });
  const racks = racksDelPasillo(delPasillo, zona, pasillo);
  if (racks.length > 1) o.push({ value: 'pasillo', label: `Todo el pasillo ${pasillo} de ${nombreZona(zona)} (${racks.length} racks)` });
  return o;
}

/** El cuerpo del PATCH para lo elegido. */
export function cuerpoDelCambio(
  warehouseId: string,
  clase: InventoryClass,
  donde: Donde,
  zona: LocationZone,
  pasillo: string,
  rack: number,
  delPasillo: ReadonlyArray<Pick<WarehouseLocationRow, 'zona' | 'pasillo' | 'rack' | 'estado'>>,
): SetInventoryClassBody {
  if (donde === 'pasillo') return { warehouse_id: warehouseId, inventory_class: clase, racks: racksDelPasillo(delPasillo, zona, pasillo) };
  if (donde === 'rack') return { warehouse_id: warehouseId, inventory_class: clase, racks: [`${zona}${pasillo}${dos(rack)}`] };
  return { warehouse_id: warehouseId, inventory_class: clase, bin_ids: [donde.slice('nivel:'.length)] };
}

/**
 * Cuántas ubicaciones CAMBIARÍAN (las que ya tienen el tipo no cuentan). Con 0, «Guardar» no tiene
 * nada que hacer y se dice. `delPasillo` trae las ubicaciones del pasillo con su tipo.
 */
export function cuantasCambian(
  clase: InventoryClass,
  donde: Donde,
  niveles: readonly Nivel[],
  delPasillo: ReadonlyArray<Pick<WarehouseLocationRow, 'zona' | 'pasillo' | 'rack' | 'estado' | 'inventory_class'>>,
  zona: LocationZone,
  pasillo: string,
): number {
  if (donde === 'pasillo') {
    return delPasillo.filter((u) => u.zona === zona && u.pasillo === pasillo && u.rack != null && u.estado !== 'baja' && u.inventory_class !== clase).length;
  }
  const v = vivos(niveles);
  if (donde === 'rack') return v.filter((n) => n.inventory_class !== clase).length;
  const id = donde.slice('nivel:'.length);
  return v.filter((n) => n.id === id && n.inventory_class !== clase).length;
}
