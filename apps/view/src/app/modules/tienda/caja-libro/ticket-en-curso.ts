/** [RD.CAJA.1] Vive en `libs/ui-web/src/caja/ticket-en-curso.ts`: la usan la caja de tienda y la de ruta. Aquí sólo se reenvía. */
export {
  claveTicketEnCurso,
  hayQueGuardar,
  leerTicketEnCurso,
  asentadoEnElLibro,
  decidirRecuperacion,
} from '@megadulces/ui-web/caja';
export type {
  EstadoTicket,
  TicketEnCurso,
  Recuperacion,
} from '@megadulces/ui-web/caja';
