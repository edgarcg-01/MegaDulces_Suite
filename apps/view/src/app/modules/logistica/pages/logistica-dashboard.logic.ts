import type { KeplerTripsCount, KpiCoverage, PendingByRouteRow } from '../logistica.service';

/**
 * `[FCO.R.1]` **Qué puede afirmar el Dashboard de Logística, y qué tiene que declarar.**
 *
 * Medido el 2026-12-04 en prod: la Suite **nunca** ha cerrado un embarque (0 en entregado o
 * cerrado, 0 renglones de gasto) y la página de entrada publicaba margen, flete, volumen y costo en
 * **$0**, a 42 px, a dirección, jefatura de CEDIS, coordinación de embarques y supervisión. En los
 * mismos 30 días Kepler registró 1,058 viajes. Un cero ahí no es «no hubo operación»: es «la Suite
 * no la ve» (ADR-056).
 *
 * Aquí vive la decisión, pura, para que una prueba la fije sin navegador.
 */

/** Una cifra del tablero: se publica entera, se publica con su cobertura o se declara sin calcular. */
export interface LecturaCifra {
  /** `false` → la tarjeta NO publica el número: dice por qué no lo hay. */
  medida: boolean;
  /** Cobertura cuando sólo una parte de los embarques la trae («gasto en 3 de 10»); si no, `null`. */
  parcial: string | null;
}

export interface LecturaTablero {
  cerrados: number;
  flete: LecturaCifra;
  gasto: LecturaCifra;
  margen: LecturaCifra;
}

const n = (v: number) => v.toLocaleString('es-MX');

/**
 * Lee la cobertura que manda `/logistics/analytics/kpi-cards`. `freight_revenue` y `total_cost`
 * nacen en 0 por DEFAULT, así que un embarque cerrado sin flete o sin gasto capturado no cuesta
 * «cero»: no se sabe cuánto costó. Sin ninguno, la cifra no se publica; con algunos, se publica
 * diciendo cuántos la traen. El margen necesita las dos.
 */
export function leerTablero(c: KpiCoverage): LecturaTablero {
  const total = c.realized;
  const cifra = (con: number, que: string): LecturaCifra => ({
    medida: total > 0 && con > 0,
    parcial: total > 0 && con > 0 && con < total ? `${que} en ${n(con)} de ${n(total)}` : null,
  });
  const flete = cifra(c.with_revenue, 'flete');
  const gasto = cifra(c.with_expenses, 'gasto');
  const medida = flete.medida && gasto.medida;
  const partes = [flete.parcial, gasto.parcial].filter((p): p is string => !!p);
  return {
    cerrados: total,
    flete,
    gasto,
    margen: { medida, parcial: medida && partes.length ? partes.join(' · ') : null },
  };
}

/** «del 5 nov al 4 dic» de dos fechas `YYYY-MM-DD`, sin correrlas de zona horaria. */
export function rangoLegible(from: string, to: string): string {
  const fecha = (iso: string, conAnio: boolean) => {
    const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
    return new Intl.DateTimeFormat('es-MX', {
      day: 'numeric', month: 'short', timeZone: 'UTC', ...(conAnio ? { year: 'numeric' } : {}),
    }).format(new Date(Date.UTC(y, m - 1, d)));
  };
  const otroAnio = from.slice(0, 4) !== to.slice(0, 4);
  return `del ${fecha(from, otroAnio)} al ${fecha(to, otroAnio)}`;
}

/** Dónde está la operación de verdad: los viajes de Kepler del mismo rango. */
export function textoKepler(k: KeplerTripsCount | null | undefined): string {
  if (!k) return 'Los viajes de Kepler del periodo no se pudieron contar.';
  if (k.count === 0) return 'Kepler tampoco registró viajes en el periodo.';
  const viajes = k.count === 1 ? '1 viaje' : `${n(k.count)} viajes`;
  return `Kepler registró ${viajes} en el mismo periodo, ${n(k.with_vehicle)} con unidad de Flotilla.`;
}

/** Título y explicación cuando ningún embarque de la Suite se cerró en el rango. */
export function sinCerrados(range: { from: string; to: string }, k: KeplerTripsCount | null | undefined) {
  return {
    titulo: `Ningún embarque de la Suite se cerró ${rangoLegible(range.from, range.to)}`,
    pista:
      'Margen, flete y costo salen de los embarques entregados o cerrados y de su gasto capturado; ' +
      `sin ellos no hay cifra que mostrar. ${textoKepler(k)}`,
  };
}

/**
 * Lo que la lista de pedidos NO sabe. La consulta toma los pedidos confirmados sin embarque en la
 * Suite, y los viajes se arman en Kepler: un pedido sigue en la lista aunque ya haya salido.
 * Medido el 2026-12-04: 2,727 pedidos `confirmed` contra 7 `fulfilled` en toda la historia, y
 * sólo 14 ligados a su documento de Kepler. `null` cuando la lista está vacía.
 */
export function limitePedidos(rows: readonly PendingByRouteRow[]): string | null {
  const total = rows.reduce((a, r) => a + r.orders_count, 0);
  if (!total) return null;
  const ligados = rows.reduce((a, r) => a + (r.orders_linked_kepler || 0), 0);
  const base = 'Un pedido sigue aquí mientras no tenga embarque en la Suite, aunque ya haya salido en un viaje de Kepler';
  // Aun ligado, la lista no cruza el documento con los viajes: el límite se dice igual.
  if (ligados >= total) return `${base}. Los ${n(total)} están ligados a su documento de Kepler, pero la lista todavía no lo cruza con los viajes.`;
  const cuantos = ligados === 0
    ? `ninguno de los ${n(total)} está ligado`
    : `sólo ${n(ligados)} de ${n(total)} están ligados`;
  return `${base}: ${cuantos} a su documento de Kepler.`;
}
