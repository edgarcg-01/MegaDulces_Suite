/**
 * `[PU.22]` **Los días que el banco no abre, por año.** Son los que la CNBV publica cada diciembre en el Diario Oficial
 * («días del año en que las entidades financieras deberán cerrar sus puertas»), que siguen siempre la misma regla.
 *
 * Sirve para REVISAR lo que alguien declara, no para sustituirlo: un estimado de ingresos que no marca un inhábil
 * pondría tope de pago en un día sin banco y le quitaría ese día al calendario de los depósitos de terminal
 * (`[CB.102.3]`). Si un año la CNBV cambia la lista, se corrige aquí.
 *
 * ⛔ No son los festivos de las tiendas ni los del área de pagos: sólo el banco.
 */
export interface InhabilBancario { fecha: string; motivo: string }

const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const DIA = 86_400_000;

/** El n-ésimo lunes del mes (`mes` de 1 a 12). */
function lunes(anio: number, mes: number, n: number): string {
  const d1 = Date.UTC(anio, mes - 1, 1);
  const falta = (8 - new Date(d1).getUTCDay()) % 7; // 0 = domingo
  return iso(d1 + (falta + 7 * (n - 1)) * DIA);
}

/** Domingo de Pascua (calendario gregoriano, algoritmo de Meeus). */
function pascua(anio: number): number {
  const a = anio % 19, b = Math.floor(anio / 100), c = anio % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  return Date.UTC(anio, mes - 1, dia);
}

/** Los inhábiles bancarios del año, en orden. Incluye los que caen en fin de semana. */
export function inhabilesBancarios(anio: number): InhabilBancario[] {
  const p = pascua(anio);
  return [
    { fecha: `${anio}-01-01`, motivo: 'Año Nuevo' },
    { fecha: lunes(anio, 2, 1), motivo: 'Día de la Constitución' },
    { fecha: lunes(anio, 3, 3), motivo: 'Natalicio de Benito Juárez' },
    { fecha: iso(p - 3 * DIA), motivo: 'Jueves Santo' },
    { fecha: iso(p - 2 * DIA), motivo: 'Viernes Santo' },
    { fecha: `${anio}-05-01`, motivo: 'Día del Trabajo' },
    { fecha: `${anio}-09-16`, motivo: 'Independencia' },
    { fecha: `${anio}-11-02`, motivo: 'Día de Muertos' },
    { fecha: lunes(anio, 11, 3), motivo: 'Revolución' },
    { fecha: `${anio}-12-12`, motivo: 'Día del empleado bancario' },
    { fecha: `${anio}-12-25`, motivo: 'Navidad' },
  ].sort((x, y) => (x.fecha < y.fecha ? -1 : 1));
}

/** Los que caen de lunes a viernes dentro de `[desde, hasta]` (`AAAA-MM-DD`): los que sí cierran un día de banco. */
export function inhabilesEntreSemana(desde: string, hasta: string): InhabilBancario[] {
  const out: InhabilBancario[] = [];
  for (let a = Number(desde.slice(0, 4)); a <= Number(hasta.slice(0, 4)); a++) {
    for (const x of inhabilesBancarios(a)) {
      const dow = new Date(`${x.fecha}T12:00:00Z`).getUTCDay();
      if (x.fecha >= desde && x.fecha <= hasta && dow !== 0 && dow !== 6) out.push(x);
    }
  }
  return out;
}
