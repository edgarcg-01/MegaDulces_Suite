/** [RD.CAJA.1] Vive en `libs/ui-web/src/caja/actos-caja.ts`: la usan la caja de tienda y la de ruta. Aquí sólo se reenvía. */
export {
  MONEDA,
  actoTurnoAbierto,
  actoTurnoCerrado,
  actoRenglonQuitado,
  actoTicketCerrado,
  actoTicketCancelado,
  actoGavetaAbierta,
  actoSensorGaveta,
  actoCorte,
  actoRetiro,
} from '@megadulces/ui-web/caja';
export type {
  PagoActo,
  Piezas,
} from '@megadulces/ui-web/caja';
