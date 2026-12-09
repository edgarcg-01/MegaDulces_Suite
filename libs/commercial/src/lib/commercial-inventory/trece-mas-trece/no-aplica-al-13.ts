/**
 * `[ICR.13+13.O5]` (D1) **Un folio 13+13 no sale por las puertas del método anterior.**
 *
 * El 13+13 tiene su propio camino: una sola vuelta, reparto contra Kepler, búsqueda por otra persona y un acta de
 * cinco condiciones. Las puertas del método de dos vueltas —avanzar de vuelta, «calcular diferencias», la firma del
 * acta de cobertura, el registro de recuentos «Sí está / No está», «fuera de recorrido» y la muestra por zona— no
 * miraban el método del folio: por ellas un 13+13 podía llegar a `cerrarNoContadosTrasActa`, que pone en cero todo
 * lo que nadie contó. Eso rompe la regla 2 («nada pasa a cero sin que alguien lo haya buscado») sin que el motor del
 * 13+13 se entere.
 *
 * Se cierran en el SERVIDOR: ocultar un botón no detiene a una pantalla vieja ni a una llamada directa.
 * La salida de un 13+13 es su propia firma (`[ICR.13+13.F]`, D-FIRMA: el capitán del folio o Dirección), que lo deja en
 * `ready_to_reconcile`. ⛔ Su ajuste a Kepler (O15) todavía no existe.
 */
import { ConflictException } from '@nestjs/common';
import { METODO_13_13 } from './metodo';

/** Llave estable del 409: la pantalla y las pruebas lo distinguen de los demás rechazos. */
export const FOLIO_13_13 = 'FOLIO_13_13';

/** `true` si el folio es un 13+13. Tolera la fila cruda de la base (`method` puede no venir). */
export const es1313 = (folio: { method?: string | null } | null | undefined): boolean => String(folio?.method ?? '') === METODO_13_13;

/**
 * Lanza 409 `FOLIO_13_13` si el folio es un 13+13. `que` completa la frase «En un inventario 13+13 no se puede …».
 * No hace nada con cualquier otro método.
 */
export function negarEn1313(folio: { method?: string | null } | null | undefined, que: string): void {
  if (!es1313(folio)) return;
  throw new ConflictException({
    statusCode: 409,
    error: 'Conflict',
    code: FOLIO_13_13,
    message: `En un inventario 13+13 no se puede ${que}: tiene una sola vuelta y su propia acta.`,
  });
}
