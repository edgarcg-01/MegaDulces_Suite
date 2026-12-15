import type { VisitaDeRutaPendiente } from './offline-database.service';

/**
 * `[VTK.31]` Qué petición sube cada visita de ruta guardada sin señal — la regla, sin Angular.
 *
 * Van a los MISMOS endpoints que con señal, con la hora real (`visited_at` / `ended_at`). La API la usa
 * para fechar la visita y reconoce el reintento por la hora exacta (no duplica). Un backend que todavía no
 * la lee la ignora y la visita queda con la hora de subida — como antes, nunca peor.
 */
export function peticionDeVisitaDeRuta(v: VisitaDeRutaPendiente): { ruta: string; cuerpo: Record<string, unknown> } {
  if (v.tipo === 'llegada') {
    return {
      ruta: '/commercial/vendor-routes/check-in',
      cuerpo: {
        customer_id: v.customerId,
        latitude: v.latitude,
        longitude: v.longitude,
        visited_at: v.visitedAt,
      },
    };
  }
  return {
    ruta: '/commercial/vendor-routes/visits/finish',
    cuerpo: {
      customer_id: v.customerId,
      had_order: !!v.hadOrder,
      had_ticket: !!v.hadTicket,
      no_sale_reason: v.noSaleReason,
      notes: v.notes,
      ended_at: v.endedAt,
      visited_at: v.visitedAt,
    },
  };
}

/**
 * Una visita no sube si una ANTERIOR del mismo cliente no subió en este ciclo: el cierre que llega antes
 * que su llegada crearía una visita cerrada y la llegada, después, otra abierta.
 */
export function bloqueadaPorAnterior(v: VisitaDeRutaPendiente, clientesBloqueados: ReadonlySet<string>): boolean {
  return clientesBloqueados.has(`${v.userId}|${v.customerId}`);
}
