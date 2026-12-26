/**
 * `[UB.CR.5.1]` **La altura de cada mueble, derivada.**
 *
 * El croquis plano dibuja dónde está cada mueble. Para dibujarlo **en volumen** hace falta una
 * tercera cifra —qué tan alto es— y el anexo del croquis (`FASE_UB_ANEXO_CROQUIS_DEL_ALMACEN`, C5)
 * ya dejó medido que **esa cifra no hay que capturarla**: sale sola del código de ubicación, porque
 * cada (zona, pasillo, rack) sabe cuántos niveles tiene.
 *
 * ⛔ **Y no sale de `warehouse_fixtures.niveles`, aunque esa columna exista y esté llena.** Medido
 * en prod el 2026-12-14: de los **22 muebles** dados de alta, **10 declaran una altura distinta de
 * la que tienen sus ubicaciones** — `01/T/B` dice 8 y tiene 9, `02/B/A` dice 1 y tiene 3, y
 * **cuatro pasillos de Padre Hidalgo (H, I, J, K) declaran entre 4 y 6 niveles sin tener ni una
 * sola ubicación**. Dibujar un mueble de seis pisos donde no hay nada es justo lo que la ley 12
 * prohíbe: la cifra se deriva del dato que la sostiene, y donde no hay dato se declara.
 *
 * ⭐ **Ninguna petición nueva.** `Celda.niveles` ya viaja en el mapa que la pantalla tiene cargado
 * (`armarPasillos`), así que todo esto es aritmética sobre lo que ya está en memoria. El anexo lo
 * puso como techo del frente: el croquis plano ya tarda 553 ms contra un presupuesto de 500, y un
 * volumen que agregue una petición empeora un número que ya está en rojo.
 */

/**
 * Lo mínimo que esta lógica necesita de un frente de pasillo. Se declara acá, estructural, para
 * **no importar del componente del mapa**: la lógica no depende de la pantalla, la pantalla depende
 * de la lógica. `Fila` de `almacen-ubicaciones-mapa.component.ts` encaja sin cambios.
 */
export interface FrenteParaVolumen {
  readonly celdas: ReadonlyArray<{ readonly rack: number; readonly niveles: ReadonlyArray<unknown> }>;
}

/** La altura de una cara del croquis, derivada de los racks que esa cara dibuja. */
export interface AlturaDeCara {
  /** Niveles del rack **más alto** de la cara. Es lo que da la altura del dibujo. */
  readonly niveles: number;
  /** Niveles del rack más bajo **que tiene alguno**. 0 si ninguno tiene. */
  readonly nivelesMin: number;
  /** Cuántos racks de esta cara tienen al menos una ubicación. */
  readonly racksConUbicaciones: number;
  /** Cuántos racks dibuja la cara en total. */
  readonly racks: number;
  /** `true` si todos los racks con ubicaciones tienen la misma altura: el mueble es parejo. */
  readonly pareja: boolean;
  /**
   * ⛔ `true` cuando **no hay de dónde derivar la altura**: la cara no dibuja racks, o ninguno de
   * sus racks tiene una sola ubicación. No se dibuja alto y se declara — nunca se dibuja en cero
   * como si fuera un mueble raso, ni se rellena con la columna `niveles` del mueble.
   */
  readonly sinMedir: boolean;
}

/** Una cara sin nada de dónde derivar: el único valor que se publica cuando no se pudo medir. */
const SIN_MEDIR: AlturaDeCara = {
  niveles: 0,
  nivelesMin: 0,
  racksConUbicaciones: 0,
  racks: 0,
  pareja: true,
  sinMedir: true,
};

/**
 * `[UB.CR.5.1]` La altura de una cara, derivada de sus racks.
 *
 * Un frente `null` es un mueble que **no guarda códigos** (`racks_modo: 'ninguno'`), y un frente con
 * racks pero sin ubicaciones es un mueble dibujado sobre un pasillo vacío: los dos se declaran
 * `sinMedir`, porque de los dos se sabe lo mismo, que es nada.
 */
export function alturaDeCara(frente: FrenteParaVolumen | null | undefined): AlturaDeCara {
  const celdas = frente?.celdas ?? [];
  if (!celdas.length) return SIN_MEDIR;

  const alturas = celdas.map((c) => c.niveles.length).filter((n) => n > 0);
  if (!alturas.length) return { ...SIN_MEDIR, racks: celdas.length };

  const max = Math.max(...alturas);
  const min = Math.min(...alturas);
  return {
    niveles: max,
    nivelesMin: min,
    racksConUbicaciones: alturas.length,
    racks: celdas.length,
    pareja: max === min && alturas.length === celdas.length,
    sinMedir: false,
  };
}

/**
 * Cuántos pisos de alto dibuja el volumen como máximo. Es el techo contra el que se normaliza cada
 * mueble, para que dos muebles de la misma altura se vean iguales **en toda la pantalla** y no sólo
 * dentro de su renglón.
 *
 * Devuelve `0` cuando ninguna cara se pudo medir: con eso la pantalla sabe que **no hay volumen que
 * dibujar** y ofrece el plano, en vez de dibujar una tienda de un piso que nadie midió.
 */
export function techoDeVolumen(caras: ReadonlyArray<AlturaDeCara>): number {
  const medidas = caras.filter((c) => !c.sinMedir).map((c) => c.niveles);
  return medidas.length ? Math.max(...medidas) : 0;
}

/**
 * Qué fracción de la altura máxima ocupa esta cara, entre 0 y 1, para dibujarla.
 *
 * ⛔ Una cara sin medir devuelve `null`, no `0`: el dibujo tiene que poder distinguir «es un mueble
 * bajo» de «no sé qué tan alto es», y un cero los vuelve iguales.
 */
export function fraccionDeAlto(cara: AlturaDeCara, techo: number): number | null {
  if (cara.sinMedir || techo <= 0) return null;
  return Math.min(1, cara.niveles / techo);
}

/**
 * `[UB.RC.1]` **Cuántos rieles portaetiqueta dibuja un mueble: uno por nivel.**
 *
 * ⛔ El defecto que corrige, medido el 2026-12-18 sobre el CSS de `[UB.CR.5.2]`: la pared se
 * pintaba con un `repeating-linear-gradient` de paso **fijo** (una raya cada `.48rem`), así que el
 * número de rayas salía del **alto dibujado**, no de los niveles. Medido contra prod el mismo día:
 * de las 6 caras colocadas, el techo son los **9 niveles de TB**, así que TA y TC —**6 niveles**,
 * 22 y 21 racks— medían `6/9 × 2.6rem = 1.73rem` de pared y les tocaban **3.6 rayas para 6 pisos**.
 * El dibujo decía cuatro pisos de un mueble que tiene seis. En el plano eso no se nota; en
 * volumen el mueble **es** su dibujo, y contar pisos es justo para lo que alguien lo mira (ley 12).
 *
 * Devuelve `0` cuando la cara no se pudo medir, y entonces no se dibuja ningún riel: la pantalla ya
 * marca esa cara con el punteado de `.ub-sin-alto`. **Nunca se rellena con un número inventado.**
 */
export function rielesDelMueble(cara: AlturaDeCara): number {
  return cara.sinMedir ? 0 : cara.niveles;
}

/** Lo que hay que decir de un volumen antes de que alguien lo crea. */
export interface AvisoDelVolumen {
  /** Cuántas caras se dibujan con su altura derivada. */
  readonly medidas: number;
  /** Cuántas no se pudieron medir y por lo tanto **no se dibujan altas**. */
  readonly sinMedir: number;
  /** Cuántas de las medidas tienen racks de alturas distintas (el mueble no es parejo). */
  readonly desparejas: number;
  /** El texto que va en pantalla. Vacío si no hay nada que declarar. */
  readonly frase: string;
}

/**
 * `[UB.CR.5.1]` El aviso del volumen: **qué se dibujó derivado y qué no se pudo medir**.
 *
 * ⭐ Se devuelve siempre, también cuando todo salió bien, para que la pantalla no tenga que decidir
 * si hay algo que decir: si `frase` viene vacía, no hay nada que declarar.
 */
export function avisoDelVolumen(caras: ReadonlyArray<AlturaDeCara>): AvisoDelVolumen {
  const sinMedir = caras.filter((c) => c.sinMedir).length;
  const medidas = caras.length - sinMedir;
  const desparejas = caras.filter((c) => !c.sinMedir && !c.pareja).length;

  const partes: string[] = [];
  if (sinMedir > 0) {
    partes.push(
      sinMedir === 1
        ? '1 mueble no se dibuja alto: no tiene ubicaciones de dónde sacar su altura'
        : sinMedir + ' muebles no se dibujan altos: no tienen ubicaciones de dónde sacar su altura',
    );
  }
  if (desparejas > 0) {
    partes.push(
      desparejas === 1
        ? '1 se dibuja con la altura de su rack más alto, porque sus racks no son parejos'
        : desparejas + ' se dibujan con la altura de su rack más alto, porque sus racks no son parejos',
    );
  }
  return { medidas, sinMedir, desparejas, frase: partes.join('; ') };
}

/**
 * `[UB.CR.5.3]` **La orientación se ve propuesta, no medida.**
 *
 * A dónde mira un mueble es la tercera pieza del volumen y es la única que **no se deriva**: hoy
 * hay **6 caras de 35** con `mira` guardada, todas en Padre Hidalgo, y el resto se asume por
 * convención (nones arriba, pares abajo). En el plano la convención no se nota —un cuadro es un
 * cuadro—; en volumen, un mueble mirando al lado equivocado **afirma algo falso sobre la tienda**.
 *
 * Por eso el volumen dibuja igual y lo rotula, con el mismo marco punteado que `[UB.CR.3.7]` usa
 * para el acomodo propuesto. ⛔ Devuelve `null` cuando no hay nada que advertir: con todas las
 * caras medidas, un aviso de «es una propuesta» sería falso al revés.
 */
export function avisoDeOrientacion(carasConMira: number, carasTotales: number): string | null {
  if (carasTotales <= 0 || carasConMira >= carasTotales) return null;
  const faltan = carasTotales - carasConMira;
  const cuales = faltan === 1 ? '1 mueble' : faltan + ' muebles';
  return 'A dónde mira ' + cuales + ' es una propuesta, no una medición: se asume que los racks nones dan a un lado del pasillo y los pares al otro.';
}
