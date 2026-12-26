/**
 * El catálogo de la prueba: la «copia de precios» que la caja baja de `/api/kp/precios-todos` (formato 6, con tasas).
 *
 * ⛔ Los valores esperados NO salen del código de la caja: se calculan aquí, a mano, con la regla del negocio
 * (precio al público CON impuestos, redondeo a centavos del importe de cada renglón). Si la caja y esta hoja no
 * coinciden, la prueba lo dice.
 */
import { createHash } from 'node:crypto';

/** La sucursal de la prueba. `warehouseName('04')` = Yurécuaro (WAREHOUSE_DISPLAY_ORDER). */
export const SUC = '04';
export const SUC_NOMBRE = 'Yurécuaro';

/** Redondeo a centavos, mitad hacia arriba (el de una calculadora). */
export const cent = (n: number): number => Math.round((n + 1e-9) * 100) / 100;
/** `$1,234.50`, como lo escribe la pantalla (es-MX). */
export const mx = (n: number): string => '$' + cent(n).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export interface Producto {
  clave: string;
  nombre: string;
  /** Códigos de barras y la unidad de cada uno. */
  barras: { codigo: string; unidad: string }[];
  unidades: { u: string; precio: number; factor: number }[];
  /** IVA e IEPS en por ciento. */
  iva: number;
  ieps: number;
  /** Escalones de mayoreo de la unidad base: desde N piezas, a este precio con impuestos. */
  mayoreo?: { desde: number; precio: number }[];
}

export const PALETA: Producto = {
  clave: '10001', nombre: 'PALETA FRESA E2E', barras: [{ codigo: '7501000000017', unidad: 'PZA' }],
  unidades: [{ u: 'PZA', precio: 7.5, factor: 1 }], iva: 16, ieps: 8,
};
export const CHICLE: Producto = {
  clave: '10002', nombre: 'CHICLE MENTA E2E',
  barras: [{ codigo: '7501000000024', unidad: 'PZA' }, { codigo: '7501000000031', unidad: 'PAQ' }],
  unidades: [{ u: 'PZA', precio: 2.5, factor: 1 }, { u: 'PAQ', precio: 23.48, factor: 10 }], iva: 16, ieps: 8,
  mayoreo: [{ desde: 10, precio: 2.2 }],
};
export const CACAHUATE: Producto = {
  clave: '10003', nombre: 'CACAHUATE GRANEL E2E', barras: [],
  unidades: [{ u: 'KG', precio: 89.9, factor: 1 }], iva: 0, ieps: 0,
};
export const AGUA: Producto = {
  clave: '10004', nombre: 'AGUA NATURAL E2E 1L', barras: [{ codigo: '7501000000048', unidad: 'PZA' }],
  unidades: [{ u: 'PZA', precio: 12, factor: 1 }], iva: 0, ieps: 0,
};
export const SERVILLETA: Producto = {
  clave: '10005', nombre: 'SERVILLETA DOBLE HOJA E2E', barras: [{ codigo: '7501000000055', unidad: 'PZA' }],
  unidades: [{ u: 'PZA', precio: 18.9, factor: 1 }], iva: 16, ieps: 0,
};

export const PRODUCTOS = [PALETA, CHICLE, CACAHUATE, AGUA, SERVILLETA];

/** Un renglón del respaldo en el formato compacto del contrato (`VerificadorSnapshotItem`, formato 7). */
function item(p: Producto) {
  return {
    c: p.clave,
    b: p.barras.map((b) => b.codigo),
    bu: p.barras.map((b) => b.unidad),
    n: p.nombre,
    u: p.unidades.map((x) => ({ u: x.u, p: x.precio, s: cent(x.precio / (1 + p.iva / 100) / (1 + p.ieps / 100)), f: x.factor })),
    m: (p.mayoreo ?? []).map((t) => ({
      e: 'mayoreo', d: t.desde, w: 'piezas', p: t.precio, au: cent(p.unidades[0].precio - t.precio),
      am: cent((p.unidades[0].precio - t.precio) * t.desde), pc: 12, r: 0 as const, a: 0 as const, um: 'c/u', un: p.unidades[0].u,
    })),
    t: [p.iva, p.ieps] as [number, number],
  };
}

export function copiaDePrecios(generado: string) {
  return { v: 7, total: PRODUCTOS.length, sucursal: SUC, generado, productos: PRODUCTOS.map(item), pr: [] as string[] };
}

/** Los clientes dados de alta (`GET commercial/pos/customers`). */
export const CLIENTES = [
  { id: '11111111-1111-4111-8111-111111111111', clave: 'C0457', nombre: 'ABARROTES LA ESQUINA E2E', nombre_comercial: 'LA ESQUINA', rfc: 'AES010101AB1' },
  { id: '22222222-2222-4222-8222-222222222222', clave: null, nombre: 'DULCERIA SIN CLAVE E2E', nombre_comercial: null, rfc: 'DSC020202CD2' },
];

/**
 * F5 por celular (`GET commercial/pos/customers/phone-prints`): la huella del celular de LA ESQUINA, calculada aquí con
 * node (SHA-256 de «celular-v1:» + los 10 dígitos), no con el código de la caja.
 */
export const CELULAR_ESQUINA = '3531234567';
export const CELULARES = [
  { huella: createHash('sha256').update(`celular-v1:${CELULAR_ESQUINA}`, 'utf8').digest('hex'), id: CLIENTES[0].id },
];

/**
 * Los impuestos incluidos en un importe, como manda la ley: el IEPS se calcula sobre el precio sin impuestos y el IVA
 * sobre el precio + IEPS (LIVA art. 18). Con las dos tasas, base = importe / (1 + iva) / (1 + ieps).
 */
export function impuestosDe(importe: number, iva: number, ieps: number): { iva: number; ieps: number; base: number } {
  const base = importe / (1 + iva / 100) / (1 + ieps / 100);
  return { base, ieps: base * (ieps / 100), iva: base * (1 + ieps / 100) * (iva / 100) };
}
