/**
 * ⭐⭐ `[ICR.Z1.7]` — **El efecto de una ubicación especial en el inventario.** Fuente ÚNICA: la
 * cola, la compuerta, el cierre (reconcile) y el informe preguntan aquí, no repiten la tabla.
 *
 * Por qué importa (anexo de investigación, «Qué documentación defiende una merma»): con cuadre a
 * cero, lo contado se vuelve la existencia. Si en lo contado va mercancía que no es nuestra
 * (consignación) o que no está aquí de verdad (tránsito), el ajuste inventa un sobrante; y si el
 * caducado o dañado desaparece sin papel antes del conteo, sale como **merma desconocida** —
 * exactamente lo que el SAT presume ingreso y el auditor busca. Por eso:
 *
 *  · `venta`, `bodega`, `anden` → existencia vendible normal.
 *  · `devolucion`, `danado`, `no_vendible` → se cuentan, **entran al cuadre** (existen, son
 *    nuestros) y se reportan APARTE como merma conocida con su causa del catálogo de D. La baja NO
 *    es parte del ajuste del cuadre: se hace al destruir o donar, con sus avisos (RLISR 107-109).
 *    Decisión de diseño tomada aquí (inferencia del anexo: «se segrega, se cuenta aparte como no
 *    vendible y se destruye después con sus avisos»); si el PM quiere darlos de baja en el mismo
 *    ajuste, se cambia `entraAlCuadre`/`causa` en ESTA tabla y nada más.
 *  · `ajeno` → se cuenta (el auditor lo pide identificado: ISA 501 A4) y se **EXCLUYE** del ajuste.
 *  · `transito` → se cuenta, se declara aparte y **no se ajusta**.
 *
 * ⛔ Lo que no se sabe NO sale del ajuste: una captura sin tipo conocido (montón sin rack, rack
 * mixto sin nivel) entra al cuadre como vendible —la regla de antes— y se declara `sin_tipo`.
 * Un ajeno sin evidencia nunca puede esconder un faltante.
 */
import {
  INVENTORY_CLASSES,
  type CountedByClassPart,
  type InventoryClass,
  type InventoryEffectClass,
} from '@megadulces/contracts';
import { CODIGOS_DE_CAUSA } from './cuadre-a-cero';

/** La causa del catálogo único de D (`CAUSAS_DE_DIFERENCIA`) con que se reporta la merma conocida. */
export type CausaDeMermaConocida = 'devolucion' | 'dañado' | 'caducado';

export interface EfectoDeUbicacion {
  tipo: InventoryClass;
  clase: InventoryEffectClass;
  /** Toda ubicación se cuenta: la cobertura es de todas, sea del tipo que sea. */
  seCuenta: true;
  /** Lo contado aquí suma a lo que se compara contra la foto del corte (y por lo tanto al ajuste). */
  entraAlCuadre: boolean;
  /** Es mercancía de la empresa. */
  esNuestro: boolean;
  /** Se puede vender tal como está. */
  vendible: boolean;
  /** Causa del catálogo de D para el reporte de merma conocida; `null` si no es merma conocida. */
  causa: CausaDeMermaConocida | null;
  /** Reporte aparte en que aparece; `null` = inventario normal. */
  reporteAparte: 'merma_conocida' | 'ajeno' | 'transito' | null;
}

const VENDIBLE = { clase: 'vendible', seCuenta: true, entraAlCuadre: true, esNuestro: true, vendible: true, causa: null, reporteAparte: null } as const;
const MERMA = { clase: 'merma_conocida', seCuenta: true, entraAlCuadre: true, esNuestro: true, vendible: false, reporteAparte: 'merma_conocida' } as const;

const EFECTOS: Readonly<Record<InventoryClass, Omit<EfectoDeUbicacion, 'tipo'>>> = {
  venta: VENDIBLE,
  bodega: VENDIBLE,
  anden: VENDIBLE,
  devolucion: { ...MERMA, causa: 'devolucion' },
  danado: { ...MERMA, causa: 'dañado' },
  no_vendible: { ...MERMA, causa: 'caducado' },
  ajeno: { clase: 'ajeno', seCuenta: true, entraAlCuadre: false, esNuestro: false, vendible: false, causa: null, reporteAparte: 'ajeno' },
  transito: { clase: 'transito', seCuenta: true, entraAlCuadre: false, esNuestro: true, vendible: false, causa: null, reporteAparte: 'transito' },
};

/**
 * El efecto de un tipo. Un valor desconocido (una base con un tipo que este código no sabe) LANZA:
 * adivinar el efecto de un tipo nuevo es decidir sin dato qué entra al ajuste.
 */
export function efectoDeUbicacion(tipo: InventoryClass): EfectoDeUbicacion {
  const e = EFECTOS[tipo];
  if (!e) throw new Error(`[ICR.Z1.7] Tipo de ubicación desconocido: ${String(tipo)}`);
  return { tipo, ...e };
}

/** Las causas de merma conocida existen en el catálogo único de D (lo fija una prueba). */
export function causasDeMermaEnElCatalogo(): boolean {
  return (['devolucion', 'dañado', 'caducado'] as const).every((c) => CODIGOS_DE_CAUSA.includes(c));
}

/** Los tipos que conoce la pantalla (contrato) y los que conoce el efecto son los mismos. */
export function tiposSinEfecto(): string[] {
  return INVENTORY_CLASSES.map((k) => k.key).filter((k) => !EFECTOS[k]);
}

// ═══════════════════════════════════════════════════════════════════════════════════════════════
// Lo que el cierre usa de un renglón
// ═══════════════════════════════════════════════════════════════════════════════════════════════

export interface MermaConocidaDelRenglon {
  causa: CausaDeMermaConocida;
  tipo: InventoryClass;
  cantidad: number;
}

/**
 * Cómo se separa lo contado de UN renglón para el cierre.
 *  · `entra_al_cuadre` — lo que se compara contra la foto: `final_qty` menos ajeno y tránsito.
 *  · `merma_conocida` — parte de `entra_al_cuadre` que va al reporte aparte con su causa.
 *  · `fuera_del_ajuste` — ajeno y tránsito: se contaron y NO entran al ajuste.
 *  · `sin_tipo` — contado sin tipo sabido: ya va dentro de `entra_al_cuadre` (lado seguro).
 */
export type SeparacionDelRenglon =
  | {
      medido: true;
      vuelta: string | null;
      final_qty: number;
      entra_al_cuadre: number;
      vendible: number;
      merma_conocida: MermaConocidaDelRenglon[];
      fuera_del_ajuste: { ajeno: number; transito: number };
      sin_tipo: number;
    }
  | { medido: false; final_qty: number; motivo: string };

const r3 = (n: number): number => +n.toFixed(3);

/**
 * ⭐ Separa el `final_qty` de un renglón según de qué ubicaciones vino.
 *
 * `partes` = las del renglón (todas sus vueltas) del desglose `leerLoContadoPorTipo`. Se usa la
 * vuelta cuya suma es IGUAL a `final_qty` (la última, si varias): es la que decidió el número. Si
 * ninguna coincide (fijado a mano, recuento fuera de la bitácora), NO se reparte por proporción:
 * `medido: false` con su motivo, y el cierre trata todo como entra-al-cuadre (la regla de antes).
 *
 * Sin ninguna parte (nadie lo contó: pasa a cero o quedó en lo que dijo un recuento) → todo entra
 * al cuadre y no hay nada que excluir: `medido: true`, `vuelta: null`.
 */
export function separarLoContado(finalQty: number, partes: readonly CountedByClassPart[]): SeparacionDelRenglon {
  const total = r3(Number(finalQty) || 0);
  if (!partes.length) {
    return { medido: true, vuelta: null, final_qty: total, entra_al_cuadre: total, vendible: total, merma_conocida: [], fuera_del_ajuste: { ajeno: 0, transito: 0 }, sin_tipo: 0 };
  }
  const porVuelta = new Map<string, CountedByClassPart[]>();
  for (const p of partes) porVuelta.set(p.slot, [...(porVuelta.get(p.slot) ?? []), p]);
  const vueltas = [...porVuelta.keys()].sort().reverse(); // count_3 → count_1: la última que decide gana
  const vuelta = vueltas.find((v) => r3(porVuelta.get(v)!.reduce((s, p) => s + p.cantidad, 0)) === total);
  if (!vuelta) {
    return {
      medido: false,
      final_qty: total,
      motivo: `Ninguna vuelta suma ${total} (vueltas: ${vueltas.map((v) => `${v}=${r3(porVuelta.get(v)!.reduce((s, p) => s + p.cantidad, 0))}`).join(', ')}): el número final no salió de la bitácora, así que no se sabe de qué ubicaciones vino. Todo entra al cuadre.`,
    };
  }
  let vendible = 0, ajeno = 0, transito = 0, sinTipo = 0;
  const merma = new Map<string, MermaConocidaDelRenglon>();
  for (const p of porVuelta.get(vuelta)!) {
    if (p.inventory_class == null) { sinTipo += p.cantidad; continue; }
    // La tabla de efectos decide (una sola fuente): lo que NO entra al cuadre sale del ajuste.
    const e = efectoDeUbicacion(p.inventory_class);
    if (!e.entraAlCuadre) {
      if (e.clase === 'transito') transito += p.cantidad;
      else ajeno += p.cantidad;
    } else if (e.clase === 'vendible') vendible += p.cantidad;
    else if (e.causa) {
      const m = merma.get(p.inventory_class) ?? { causa: e.causa, tipo: p.inventory_class, cantidad: 0 };
      m.cantidad = r3(m.cantidad + p.cantidad);
      merma.set(p.inventory_class, m);
    }
  }
  return {
    medido: true,
    vuelta,
    final_qty: total,
    entra_al_cuadre: r3(total - ajeno - transito), // = vendible + merma conocida + sin tipo
    vendible: r3(vendible + sinTipo),
    merma_conocida: [...merma.values()].filter((m) => m.cantidad !== 0),
    fuera_del_ajuste: { ajeno: r3(ajeno), transito: r3(transito) },
    sin_tipo: r3(sinTipo),
  };
}
