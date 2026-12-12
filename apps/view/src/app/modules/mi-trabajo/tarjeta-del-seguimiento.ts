/**
 * `[ICR.SEG.10]` Lo que dice la tarjeta del seguimiento en «Mi trabajo».
 *
 * La lista de una persona mezcla productos por RECONTAR (se contaron y no cuadran) y por BUSCAR (Kepler los
 * tiene y nadie los encontró). La tarjeta decía «N productos por buscar» aunque la mayoría fueran por recontar:
 * en Abastos, 113 de 135 son por recontar. Ningún rótulo dice algo distinto de lo que muestra (ley 12).
 */
export interface ResumenDelSeguimiento {
  recontar: number;
  buscar: number;
  /** El botón dice el acto que más hay en su lista; con empate, recontar (el producto sí se contó). */
  boton: 'Recontar' | 'Buscar';
}

export function resumenDelSeguimiento(tareas: readonly { kind: string }[]): ResumenDelSeguimiento {
  const buscar = tareas.filter((t) => t.kind === 'buscar').length;
  const recontar = tareas.length - buscar;
  return { recontar, buscar, boton: buscar > recontar ? 'Buscar' : 'Recontar' };
}
