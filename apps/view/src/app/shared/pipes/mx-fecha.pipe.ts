import { Pipe, PipeTransform } from '@angular/core';
import { horaMx, fechaHoraMx, diaMesHoraMx } from '../../core/utils/mx-date';

/** Los tres formatos de hora que pinta la suite. Cualquier otro se agrega aquí, no en la plantilla. */
export type FormatoMx = 'hora' | 'fechaHora' | 'diaMesHora';

/**
 * `[ICR.13+13.TZ]` **La hora de México, no la del reloj de quien mira.**
 *
 * ── Por qué existe ───────────────────────────────────────────────────────────────────────
 * ⛔ Medido el 2026-12-14: el pipe `date` de Angular —y `formatDate()`, que es el mismo
 * motor— **ignora un nombre de zona IANA**. `date: 'HH:mm' : 'America/Mexico_City'` sobre
 * `2026-12-08T18:30:00.000Z` pinta **12:30** en una máquina de México y **18:30** en el
 * runner del CI, que corre en UTC. Angular sólo entiende un desfase (`-0600`) o `UTC`/`GMT±n`;
 * un nombre IANA cae en silencio a la zona del sistema.
 *
 * El defecto es **invisible donde se desarrolla**: con el reloj en México el valor sale bien.
 * Lo delató una prueba del inventario 13+13 que llevaba días en rojo en el CI y verde en la
 * laptop. En la suite viva lo ve cualquiera que abra la pantalla desde otra zona.
 *
 * ⭐ `Intl.DateTimeFormat` sí respeta el nombre IANA, y es lo que usa `core/utils/mx-date`.
 * Este pipe es la única puerta de la plantilla a esos helpers: **la hora se convierte en un
 * solo lugar** (ley 2 de [ADR-134]) y un acta no dice una hora distinta según quién la abra
 * (ley 12: ninguna cifra dice algo distinto de lo que es).
 *
 * ── Por qué es puro y por qué no acepta un formato libre ─────────────────────────────────
 * Puro: no re-evalúa en cada ciclo con `OnPush` y zoneless, igual que `sucursal.pipe`. Y el
 * formato es un juego cerrado de tres nombres, no una cadena de patrón: un patrón libre invita
 * a escribir otra vez una zona en la plantilla, que es justo lo que este pipe existe para
 * impedir.
 *
 * ── Qué hace cuando no hay fecha ─────────────────────────────────────────────────────────
 * Devuelve cadena vacía. Nunca una hora inventada, nunca la del navegador, nunca `Invalid Date`.
 */
@Pipe({ name: 'mxFecha', standalone: true, pure: true })
export class MxFechaPipe implements PipeTransform {
  transform(valor: Date | string | null | undefined, formato: FormatoMx = 'fechaHora'): string {
    switch (formato) {
      case 'hora':
        return horaMx(valor);
      case 'diaMesHora':
        return diaMesHoraMx(valor);
      default:
        return fechaHoraMx(valor);
    }
  }
}
