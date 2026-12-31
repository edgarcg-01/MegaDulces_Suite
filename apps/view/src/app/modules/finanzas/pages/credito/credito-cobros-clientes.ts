/**
 * `[CAU.8.6]` Lo que la página «Crédito › Cobros de clientes» calcula sin base: los meses que ofrece y el mes de la dirección.
 * Vive aparte del componente para probarlo sin montar nada.
 */

/** Cuántos meses ofrece el selector, contando el actual (un año: lo que Crédito revisa de cobros del banco). */
export const MESES_DEL_SELECTOR = 12;

const MES = /^(\d{4})-(\d{2})$/;
const NOMBRE = new Intl.DateTimeFormat('es-MX', { timeZone: 'UTC', month: 'long', year: 'numeric' });

/** El mes de hoy en la Ciudad de México, `YYYY-MM`. */
export function mesDeHoy(ahora: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit' }).format(ahora).slice(0, 7);
}

/** Los `n` meses hasta `hasta` (incluido), del más nuevo al más viejo, con su nombre («diciembre de 2026»). */
export function mesesHasta(hasta: string, n = MESES_DEL_SELECTOR): Array<{ value: string; label: string }> {
  const m = MES.exec(hasta);
  if (!m) return [];
  const out: Array<{ value: string; label: string }> = [];
  let y = Number(m[1]);
  let mm = Number(m[2]);
  for (let i = 0; i < n; i++) {
    const value = `${y}-${String(mm).padStart(2, '0')}`;
    out.push({ value, label: NOMBRE.format(new Date(Date.UTC(y, mm - 1, 1))) });
    mm -= 1;
    if (mm === 0) { mm = 12; y -= 1; }
  }
  return out;
}

/** El mes de la dirección (`?period=YYYY-MM`) si es uno de los que ofrece el selector; si no, el de hoy. */
export function mesDeParametros(q: { get(k: string): string | null }, hoy: string): string {
  const p = q.get('period');
  return p && mesesHasta(hoy).some((o) => o.value === p) ? p : hoy;
}
