/**
 * [RD.CAJA.1] El enchufe vive en `libs/ui-web/src/caja/terminal-de-pago.ts`: lo usan la caja de tienda y la de ruta.
 * Aquí queda sólo el token de Angular, que es de la app.
 */
import { InjectionToken } from '@angular/core';
import { SIN_TERMINAL, type TerminalDePago } from '@megadulces/ui-web/caja';

export {
  SIN_TERMINAL,
  pagoDesdeTerminal,
} from '@megadulces/ui-web/caja';
export type {
  CobroEnTerminal,
  DatosTerminal,
  RespuestaTerminal,
  TerminalDePago,
} from '@megadulces/ui-web/caja';

export const TERMINAL_DE_PAGO = new InjectionToken<TerminalDePago>('TERMINAL_DE_PAGO', { providedIn: 'root', factory: () => SIN_TERMINAL });
