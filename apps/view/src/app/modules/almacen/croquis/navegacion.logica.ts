/**
 * `[UB.PL.23]` **El orden en que las flechas recorren el croquis.**
 *
 * Vive aparte del componente porque es lo único de esta pieza que se puede equivocar en silencio: si
 * el orden no es el del dibujo, la flecha de abajo manda el foco a otra parte de la tienda y nadie lo
 * ve en una captura de pantalla — se ve recién cuando alguien intenta recorrer el almacén sin mouse.
 *
 * ⛔ El croquis **no** puede numerar con el `fi` de `Fila`: ése ordena los frentes por letra de pasillo
 * (A nones, A pares, B nones…), que es el orden de la rejilla de abajo. El croquis los acomoda por
 * fila y columna de la planta, así que los dos órdenes coinciden sólo por casualidad.
 */

/** Lo mínimo que la numeración necesita de una cara: si guarda códigos, y dónde anotar su lugar. */
export interface CaraNavegable<F> {
  /** El frente con los racks de esa cara, o `null` si el mueble no guarda códigos (una caja). */
  frente: F | null;
  /** Su posición en el recorrido, que esta función escribe. `-1` = no se recorre. */
  nav: number;
}

export interface MuebleNavegable<F> {
  caras: Array<CaraNavegable<F>>;
}

export interface RenglonNavegable<F> {
  muebles: Array<MuebleNavegable<F>>;
}

/**
 * Numera los frentes en el orden en que se dibujan —renglón de arriba abajo, mueble de izquierda a
 * derecha, y dentro del mueble sus caras— y devuelve cuántos quedaron.
 *
 * ⭐ Una cara **sin frente** recibe `-1` y **no consume un número**: si lo consumiera, las flechas
 * tendrían un escalón donde no hay nada que enfocar y el foco parecería trabarse.
 *
 * ⛔ `seRecorre` es por lo mismo, y no es teórico: una cara puede tener frente y **cero racks** (un
 * pasillo con un solo rack tiene el frente de los pares vacío), y entonces el dibujo no saca ni un
 * botón. Numerarla dejaría ahí un escalón del que las flechas no pueden salir, porque la cuenta de
 * columnas de ese frente es cero.
 */
export function numerarFrentes<F>(
  renglones: ReadonlyArray<RenglonNavegable<F>>,
  seRecorre: (frente: F) => boolean = () => true,
): number {
  let nav = 0;
  for (const renglon of renglones) {
    for (const mueble of renglon.muebles) {
      for (const cara of mueble.caras) cara.nav = cara.frente && seRecorre(cara.frente) ? nav++ : -1;
    }
  }
  return nav;
}

/** Los frentes en ese mismo orden: es la lista con la que se mueven las flechas. */
export function frentesEnOrden<F>(
  renglones: ReadonlyArray<RenglonNavegable<F>>,
  seRecorre: (frente: F) => boolean = () => true,
): F[] {
  const out: F[] = [];
  for (const renglon of renglones) {
    for (const mueble of renglon.muebles) {
      for (const cara of mueble.caras) if (cara.frente && seRecorre(cara.frente)) out.push(cara.frente);
    }
  }
  return out;
}

/**
 * A dónde va el foco con una tecla. Devuelve `null` si esa tecla no mueve nada, para que el
 * componente no le quite el comportamiento por defecto al navegador.
 *
 * `largos` es cuántos racks tiene cada frente: un anaquel de 22 y una cabecera de 2 no se recorren
 * igual, y el tope se lee **del frente al que se va**, no de un máximo global.
 */
export function moverFoco(
  tecla: string,
  foco: { fi: number; ci: number },
  largos: readonly number[],
): { fi: number; ci: number } | null {
  if (!largos.length) return null;
  let { fi, ci } = foco;
  const cols = (i: number) => largos[i] ?? 0;
  if (!cols(fi)) return null;
  switch (tecla) {
    case 'ArrowRight': ci = Math.min(cols(fi) - 1, ci + 1); break;
    case 'ArrowLeft': ci = Math.max(0, ci - 1); break;
    case 'ArrowDown': fi = Math.min(largos.length - 1, fi + 1); break;
    case 'ArrowUp': fi = Math.max(0, fi - 1); break;
    case 'Home': ci = 0; break;
    case 'End': ci = cols(fi) - 1; break;
    default: return null;
  }
  return { fi, ci: Math.min(ci, Math.max(0, cols(fi) - 1)) };
}
