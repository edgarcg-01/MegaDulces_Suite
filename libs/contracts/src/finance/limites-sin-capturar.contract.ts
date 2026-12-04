/**
 * `[GP.A.3.e]` **Los clientes de crédito a los que les falta el límite en Kepler.**
 *
 * Por qué existe: la condición 1 de `decidirAutorizacion` manda a bandeja todo pedido cuyo cliente no
 * tenga límite, así que **ninguno de sus pedidos puede pasar solo**. Mientras eso no se capture, el
 * motor automático le dice que no a esa gente, por correcta que sea su cartera.
 *
 * ⛔ **El 0 de `kdud.c15` NO siempre es un hueco.** Un cliente de contado legítimamente no tiene
 * límite. El discriminador es el **plazo** (`kdud.c16`): quien tiene plazo opera a crédito, y si
 * además tiene límite 0, le falta el dato.
 *
 * *Medido en prod el 2026-12-04, TELEMARK de 30 días, sin cancelados:* de **332** clientes con
 * pedido, **215** tienen límite, **64** no tienen ni límite ni plazo (son de contado: su 0 está
 * **bien** y no se listan), y **52** tienen plazo con límite 0 — ésos son el hueco real.
 *
 * ⭐ **El control que valida el discriminador:** de los 215 **con** límite, **213 tienen plazo
 * (99.1 %)**. Límite y plazo van juntos, así que «plazo sin límite» es una anomalía, no un diseño.
 *
 * ⛔ **Y la salida fácil está descartada:** ninguno de los 52 tiene el límite capturado en otra
 * sucursal, así que **no se arregla propagando** — hay que decidir un monto, y eso es de Crédito.
 *
 * ⛔⛔ **La Suite NO escribe `kdud`** (D1-b, de Edgar). Esta lista **señala**, no captura: dice a
 * quién le falta para que Crédito lo ponga en Kepler. Prometer el acto de capturar sería afirmar lo
 * que el sistema no puede hacer.
 */

import type { Freshness } from '../http/provenance.contract';

/** Un cliente de crédito (tiene plazo) cuyo límite en Kepler es 0, en UNA sucursal. */
export interface ClienteSinLimite {
  /** Código de la sucursal. ⛔ En pantalla se muestra su NOMBRE, nunca el número. */
  sucursal: string;
  /** `kdud.c2`, la clave con la que se busca en Kepler. */
  cliente: string;
  /** `kdud.c3`. null = la ficha no tiene nombre. */
  nombre: string | null;
  /** `kdud.c16`, días de plazo. Es la prueba de que opera a crédito. */
  plazo_dias: number;
  /** Pedidos TELEMARK no cancelados de los últimos 30 días. Es el orden de la lista. */
  pedidos_30d: number;
  /** Fecha del último pedido, ISO. */
  ultimo_pedido: string | null;
}

/** El veredicto de arriba: lo que la persona tiene que saber sin desplazarse. */
export interface ResumenSinLimite {
  /** Clientes distintos a los que les falta el límite. */
  clientes: number;
  /** Pares sucursal-cliente: un mismo cliente puede faltar en más de una sucursal. */
  pares: number;
  /** Pedidos de los últimos 30 días que esos clientes hicieron y que no pueden pasar solos. */
  pedidos_frenados: number;
  /**
   * Clientes de contado que NO se listan porque su límite 0 es correcto. Se declara para que nadie
   * crea que la lista se quedó corta (ADR-056: el universo se dice, no se esconde).
   */
  de_contado_excluidos: number;
}

export interface LimitesSinCapturar {
  resumen: ResumenSinLimite;
  filas: ClienteSinLimite[];
  /**
   * Cuándo se leyó el ERP. ⛔ Va porque el dato es VOLÁTIL y sin su edad una lista vieja se lee
   * como «al día» (DESIGN.md §9). Es la MISMA frescura que usa la bandeja, no una medida propia:
   * dos medidas distintas del mismo ERP se contradicen en cuanto una se retrasa.
   */
  freshness: Freshness;
}

/**
 * El texto del veredicto, en llano (Q.2: explicar el número, no sólo mostrarlo).
 * Se escribe acá y no en la plantilla para que la prueba lo pueda ejercer.
 */
export function veredictoSinLimite(r: ResumenSinLimite): string {
  if (r.clientes === 0) return 'Todos los clientes de crédito con pedidos recientes tienen su límite capturado.';
  const quien = r.clientes === 1 ? 'Un cliente de crédito no tiene' : `${r.clientes} clientes de crédito no tienen`;
  const ped = r.pedidos_frenados === 1 ? '1 pedido suyo' : `${r.pedidos_frenados} pedidos suyos`;
  return `${quien} límite en Kepler, así que ${ped} de los últimos 30 días no pueden autorizarse solos.`;
}

/** La nota del universo: qué quedó fuera y por qué. Vacía si no hay nada que declarar. */
export function universoSinLimite(r: ResumenSinLimite): string {
  if (r.de_contado_excluidos <= 0) return '';
  const n = r.de_contado_excluidos;
  return n === 1
    ? 'No se cuenta 1 cliente de contado: no usa crédito, así que su límite en cero es correcto.'
    : `No se cuentan ${n} clientes de contado: no usan crédito, así que su límite en cero es correcto.`;
}
