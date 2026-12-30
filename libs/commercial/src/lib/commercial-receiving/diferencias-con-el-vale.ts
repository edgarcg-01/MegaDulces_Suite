import { conImpuestos, tasaImpuestos } from '@megadulces/contracts';
import { renglonesConCantidad, type RenglonDelVale } from './kepler-orden-entrada';
import type { RecibidoDelProducto } from './orden-entrada-kepler.pasada';
import { mismoSku } from './vale-de-la-oc';

/** `[PQ.112.19]` Un producto que no cuadró. Todo en la unidad base de su ficha. */
export interface DiferenciaDelProducto {
  sku: string;
  kind: 'faltante' | 'sobrante';
  /** 0: el vale no lo trae. */
  en_vale: number;
  recibido: number;
  /** Siempre positiva: cuánto faltó o cuánto sobró. */
  cuanto: number;
}

const enMilesimas = (n: number): number => Math.round(n * 1000) / 1000;

/**
 * Lo que no cuadra, por producto: el vale trae más de lo que llegó (`faltante`), o llegó más o algo que el vale no trae
 * (`sobrante`). Un producto en dos renglones del vale se compara por su suma, igual que en la pantalla del cierre.
 */
export function diferenciasPorProducto(delVale: readonly RenglonDelVale[], recibido: readonly RecibidoDelProducto[]): DiferenciaDelProducto[] {
  const por = new Map<string, { sku: string; en_vale: number; recibido: number }>();
  const de = (sku: string) => {
    const k = mismoSku(sku);
    const x = por.get(k) ?? { sku: k, en_vale: 0, recibido: 0 };
    por.set(k, x);
    return x;
  };
  for (const r of renglonesConCantidad([...delVale])) if (mismoSku(r.sku)) de(r.sku).en_vale += Number(r.cantidad);
  for (const p of recibido) de(p.sku).recibido += Number(p.cantidad);
  const out: DiferenciaDelProducto[] = [];
  for (const x of por.values()) {
    const falta = enMilesimas(x.en_vale - x.recibido);
    if (falta === 0) continue;
    out.push({ sku: x.sku, kind: falta > 0 ? 'faltante' : 'sobrante', en_vale: enMilesimas(x.en_vale), recibido: enMilesimas(x.recibido), cuanto: Math.abs(falta) });
  }
  return out;
}

/** Un renglón del vale con su dinero, como viene del ODS: `importe` sin impuestos y las tasas aparte. */
export interface CostoDelRenglon { sku: string; cantidad: number; importe: number; iva: string | number | null; ieps: string | number | null }

/**
 * Lo que cuesta cada unidad base CON impuestos, por producto (la regla de compras: se paga con impuestos). Kepler guarda el
 * renglón sin ellos; Σ importe × (1 + IVA + IEPS) es el total del vale. Sin cantidad o sin costo, el producto no aparece:
 * «sin costo» no es $0.
 */
export function costoConImpuestos(renglones: readonly CostoDelRenglon[]): Map<string, number> {
  const suma = new Map<string, { importe: number; cantidad: number }>();
  for (const r of renglones) {
    if (!(r.cantidad > 0) || !(r.importe > 0)) continue;
    const x = suma.get(mismoSku(r.sku)) ?? { importe: 0, cantidad: 0 };
    x.importe += conImpuestos(r.importe, tasaImpuestos(r.iva, r.ieps));
    x.cantidad += r.cantidad;
    suma.set(mismoSku(r.sku), x);
  }
  return new Map([...suma].map(([sku, x]) => [sku, x.importe / x.cantidad]));
}
