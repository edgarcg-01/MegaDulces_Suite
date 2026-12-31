import { describe, expect, it } from 'vitest';
import type { OcParaRecibir, OcsParaRecibirResponse } from '@megadulces/contracts';
import { foliosSinGuardar } from './carreta-de-recepcion';
import { ORDENES_EN_EL_EQUIPO, buscarSinSenal, conLoQueFalta, guardarLista, guardarOrden, leerLista, leerOrden, leerSinSenal, productoSinSenal, type OrdenEnElEquipo } from './copia-en-equipo';

function equipo(tope = Infinity) {
  const m = new Map<string, string>();
  return {
    get length() { return m.size; }, key: (i: number) => [...m.keys()][i] ?? null, getItem: (k: string) => m.get(k) ?? null, removeItem: (k: string) => { m.delete(k); },
    setItem: (k: string, v: string) => { if (v.length > tope) throw new Error('QuotaExceededError'); m.set(k, v); }, m,
  };
}
const H = 3600_000;
const lista = { sucursal: '01', ocs: [], tope: 50, has_more: false } as OcsParaRecibirResponse;
const oc = { detalle: { folio: 'x' }, recibido: {}, lecturas: [] } as unknown as OrdenEnElEquipo;
const lectura = (sku: string, ...codigos: string[]) => ({ codigos, producto: { tipo: 'producto', sku } }) as unknown as OrdenEnElEquipo['lecturas'][number];

describe('[PQ.112.23] Seguir sin señal con lo que hay en el equipo', () => {
  it('⭐ la lista vuelve con su hora; la de ayer no se enseña, ni la de otra sucursal', () => {
    const e = equipo();
    guardarLista(e, 'ana', '01', lista, 1000);
    expect(leerLista(e, 'ana', '01', 1000 + H)).toEqual({ at: 1000, dato: lista });
    expect(leerLista(e, 'ana', '01', 1000 + 25 * H)).toBeNull();
    expect(leerLista(e, 'ana', '08', 1000)).toBeNull();
    expect(leerLista(e, 'luis', '01', 1000)).toBeNull();
  });

  it('⛔ sólo se quedan las últimas órdenes, y ninguna se confunde con lo escaneado sin guardar', () => {
    const e = equipo();
    for (let i = 1; i <= 8; i++) guardarOrden(e, 'ana', '01', `000${i}`, oc, i);
    expect(e.m.size).toBe(ORDENES_EN_EL_EQUIPO);
    expect(leerOrden(e, 'ana', '01', '0003', 9)).toBeNull();
    expect(leerOrden(e, 'ana', '01', '0004', 9)?.at).toBe(4);
    // Volver a guardar una que ya está no saca a otra.
    guardarOrden(e, 'ana', '01', '0004', oc, 10);
    expect(e.m.size).toBe(ORDENES_EN_EL_EQUIPO);
    expect(foliosSinGuardar(e, 'ana', '01').size).toBe(0);
  });

  it('sin espacio en el equipo no truena: sólo no hay copia', () => {
    const e = equipo(5);
    guardarLista(e, 'ana', '01', lista);
    guardarOrden(e, 'ana', '01', '0001', oc);
    expect(leerLista(e, 'ana', '01')).toBeNull();
    e.m.set('md.recibir-compra.copia.v1.ana.01.lista', '{roto');
    expect(leerLista(e, 'ana', '01')).toBeNull();
  });

  it('⭐ un código se reconoce sin preguntar; ⛔ si es de dos productos, no se escoge', () => {
    const l = [lectura('A', '7501', 'aq1'), lectura('B', '7502', '7509'), lectura('C', '7509')];
    expect(leerSinSenal(l, ' AQ1 ')?.sku).toBe('A');
    expect(leerSinSenal(l, '7509')).toBeNull();
    expect(leerSinSenal(l, '999')).toBeNull();
    expect(productoSinSenal(l, 'c')?.sku).toBe('C');
  });

  it('⛔ lo leído de la copia trae lo que falta de su vale, menos lo guardado aquí sin enviar; nunca menos de cero', () => {
    const r = { tipo: 'producto', sku: 'A', caja: { unidad: 'CJA', uxc: 40 } } as unknown as Parameters<typeof conLoQueFalta>[0];
    const c = (base: number) => ({ cajas: base / 40, sueltas: 0, kilos: null, base });
    const d = { vale: { folio: 'V-9' }, productos: [{ sku: 'a', vale: { trae: c(480), falta: c(480) } }], fuera_de_oc: [] } as unknown as Parameters<typeof conLoQueFalta>[1];
    expect(conLoQueFalta(r, d, 0).vale).toMatchObject({ folio: 'V-9', falta: { cajas: 12, base: 480 } });
    expect(conLoQueFalta(r, d, 410).vale?.falta).toEqual({ cajas: 1, sueltas: 30, kilos: null, base: 70 });
    expect(conLoQueFalta(r, d, 900).vale?.falta.base).toBe(0);
    expect(conLoQueFalta({ ...r, sku: 'Z' }, d, 0).vale).toBeNull();
    expect(conLoQueFalta(r, { ...d, vale: null }, 0).vale).toBeNull();
  });

  it('sin señal se busca por folio y por proveedor, con o sin acentos', () => {
    const os = [{ folio: '0001333', proveedor_nombre: 'PIÑATAS TOÑO' }, { folio: '0001070', proveedor_nombre: 'GRUPO LÉVI' }, { folio: '0000900', proveedor_nombre: null }] as OcParaRecibir[];
    expect(buscarSinSenal(os, 'levi').map((o) => o.folio)).toEqual(['0001070']);
    expect(buscarSinSenal(os, '1333').map((o) => o.folio)).toEqual(['0001333']);
    expect(buscarSinSenal(os, ' ')).toEqual([]);
  });
});
