/**
 * `[CB.131.2]` **Un SPEI que salió y el banco devolvió se explica junto con su regreso** (anexo EC,
 * `FASE_CB_ANEXO_ESCRITO_Y_CLASIFICADO_2026-12-08.md`, E1).
 *
 * Medido en prod (sólo lectura, 2026-12-08, del 1-nov al 7-dic): dos «SPEI ENVIADO» a Santander por $1.5 M y uno por
 * $340 mil estaban sin categoría, y en la misma cuenta, días después, el banco los devolvía («SPEI DEVUELTO», mismo importe,
 * la misma referencia `S11` en el segundo). El regreso ya se clasificaba (`devolucion_spei`, por su texto); la salida no:
 * $1.84 M «sin explicar» que en realidad nunca salieron.
 *
 * El testigo es el banco mismo: el depósito dice «DEVUELTO» y trae el importe al centavo. La regla casa UNO A UNO —cada
 * devolución con una sola salida, la más vieja primero— en la misma cuenta y dentro de `DIAS_PARA_DEVOLVER`. Lo que no
 * casa así queda como estaba: no se adivina.
 */

export interface MovimientoDeSpei {
  id: string;
  /** La cuenta de banco (`bank_account_id`): el par vive en la misma. */
  cuenta: string;
  /** `YYYY-MM-DD`, día del banco. */
  fecha: string;
  importe: number;
  /**
   * La salida ya casó con un documento de Kepler (un traspaso o un pago que sí ocurrió). ⛔ Nunca es la devuelta: medido
   * en prod el 2026-12-08, el mismo día salieron DOS SPEI iguales a la misma cuenta, uno con su traspaso en Kepler y otro
   * sin nada; el banco devolvió el segundo. Sin esta marca, la regla casaba el traspaso real.
   */
  conDocumento?: boolean;
  /**
   * El banco de la otra punta, como lo escribe el banco («SPEI ENVIADO SANTANDER/…», «SPEI DEVUELTOSANTANDER/…»). Si los
   * dos lo traen, tiene que ser el mismo: medido en prod, el 26-nov salieron dos SPEI de $1 M sin documento —uno a Bajío,
   * otro a Santander— y Santander devolvió el suyo.
   */
  banco?: string | null;
}

/** El banco de la otra punta en el texto de un SPEI enviado o devuelto; `null` si no lo dice. */
export function bancoDelSpei(concepto: string | null | undefined): string | null {
  const m = /^SPEI (?:ENVIADO|DEVUELTO)\s*([A-Z]+)/.exec(String(concepto ?? '').trim().toUpperCase());
  return m ? m[1] : null;
}

/** Días hábiles o no: lo medido trae el regreso entre 0 y 3 días después; 5 deja margen sin abrir la puerta a otro SPEI. */
export const DIAS_PARA_DEVOLVER = 5;
export const ES_SPEI_ENVIADO = /^SPEI ENVIADO/;
export const ES_SPEI_DEVUELTO = /^SPEI DEVUELTO/;

const cent = (n: number): number => Math.round(Number(n) * 100);
const dias = (desde: string, hasta: string): number => (Date.parse(`${hasta}T12:00:00Z`) - Date.parse(`${desde}T12:00:00Z`)) / 86400000;

/**
 * Las salidas que el banco devolvió: `id de la salida → id de su devolución`. Puro.
 * Cada devolución, en orden de fecha, toma —de las salidas SIN documento y sin par de la misma cuenta, con el mismo importe
 * al centavo, del mismo día o hasta `DIAS_PARA_DEVOLVER` antes— la MÁS CERCANA a ella. Si no hay ninguna así, no casa: lo
 * que ya tiene documento no se toca y lo dudoso no se adivina.
 */
export function salidasDevueltas(
  salidas: readonly MovimientoDeSpei[], devueltos: readonly MovimientoDeSpei[], diasMax = DIAS_PARA_DEVOLVER,
): Map<string, string> {
  const usadas = new Set<string>();
  const par = new Map<string, string>();
  for (const d of [...devueltos].sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : a.id < b.id ? -1 : 1))) {
    const candidatas = salidas
      .filter((x) => !x.conDocumento && !usadas.has(x.id) && x.cuenta === d.cuenta && cent(x.importe) === cent(d.importe)
        && dias(x.fecha, d.fecha) >= 0 && dias(x.fecha, d.fecha) <= diasMax
        && (!x.banco || !d.banco || x.banco === d.banco))
      // la más cercana a la devolución primero; en empate, el orden estable del id
      .sort((a, b) => dias(a.fecha, d.fecha) - dias(b.fecha, d.fecha) || (a.id < b.id ? -1 : 1));
    const s = candidatas[0];
    if (!s) continue;
    usadas.add(s.id);
    par.set(s.id, d.id);
  }
  return par;
}
