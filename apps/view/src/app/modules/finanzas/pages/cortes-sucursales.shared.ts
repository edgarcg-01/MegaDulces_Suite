import type { CorteCobro, CorteRow, FacturaContado } from '@megadulces/contracts';
import { money, dmy } from './finanzas-format';

/**
 * `[CSU.32]` Lo que comparten las dos pestañas de Cortes que hablan del dinero de un corte: **Cortes / Sucursales**
 * (CSU.31) y **Facturas de contado** (CSU.32). Vivía dentro del componente de Cortes; salió aquí cuando la segunda
 * pantalla lo necesitó, para que las dos pinten el MISMO estado con la MISMA regla (ADR-056: un primitivo, no dos).
 * El componente de Cortes lo vuelve a exportar, así que quien lo importaba de ahí sigue igual.
 */

export type Sev = 'success' | 'info' | 'warn' | 'danger' | 'secondary';

export const plural = (n: number, uno: string, varios: string): string => `${n.toLocaleString('es-MX')} ${n === 1 ? uno : varios}`;

/** `[CSU.21]` Días entre dos fechas 'YYYY-MM-DD'. */
export function diasEntre(desde: string, hasta: string): number {
  return Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000);
}

/** `[CSU.21]` Hoy en la hora de la tienda, 'YYYY-MM-DD'. */
export const hoyMx = (): string => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });

/**
 * `[CSU.13]` Cómo se ESCRIBE un folio de Kepler a mano, medido en lo que reportó el PM: «au501-00076» para
 * el cobro `UA0501-0000076`. Tres diferencias contra el folio real, las tres comunes:
 *   · las letras al revés (`AU` por `UA`: el documento es U-A-5-1),
 *   · el tipo sin su cero (`501` por `0501`, o hasta `51`),
 *   · el folio con otra cantidad de ceros (`00076` por `0000076`).
 * Como la búsqueda compara FRAGMENTOS de texto, ninguna de esas formas encontraba nada. La regla: un folio
 * se compara por NÚMERO, no por texto. El documento publica sus variantes cortas (folio sin ceros) y la
 * consulta se lleva a esa misma forma corta con `consultaDeCortes`.
 */
export function variantesDeFolio(prefijo: string | null | undefined, folio: string | null | undefined): string[] {
  const m = (prefijo ?? '').toUpperCase().match(/^([A-Z])([A-Z])(\d{2})(\d{2})$/);
  if (!m || !folio || !/^\d+$/.test(folio)) return [];
  const [, a, b, tipo, serie] = m;
  const n = String(Number(folio));
  const tipos = [...new Set([`${tipo}${serie}`, `${Number(tipo)}${serie}`, `${Number(tipo)}${Number(serie)}`])];
  // `#` cierra el número: sin él, `ua0501-76` sería fragmento de `ua0501-761` y el folio 76 traería el 761.
  return [`${a}${b}`, `${b}${a}`].flatMap((letras) => tipos.map((t) => `${letras}${t}-${n}#`));
}

/** Lleva cada palabra con forma de folio (`au501-00076`, `UA0501-0000076`) a su forma corta (`au501-76#`). */
export function consultaDeCortes(q: string | null | undefined): string {
  return (q ?? '').split(/\s+/).map((t) => t.replace(/^([a-z]{2}\d{1,4})-0*(\d+)$/i, '$1-$2#')).join(' ');
}

/** Lo que necesitan las frases de la llegada: el corte de la lista o el de una factura (`FacturaCorte`, CSU.30). */
export type CorteConLlegada = Pick<CorteRow, 'fecha' | 'monto' | 'cobros' | 'llegada'>;

/**
 * `[CSU.31]` ¿Llegó el dinero del corte?, como se pinta en la lista y en el detalle. `null` = no se midió: la celda
 * cae al estado de cobro de siempre (nunca «no llegó»). Color (CSU.UI.7): «llegó» y «por saber» neutros; ámbar lo
 * que lleva más del plazo sin depósito y lo aplicado sin testigo.
 */
export function celdaLlegada(c: CorteConLlegada, hoy: string, plazo: number): { label: string; sev: Sev } | null {
  const l = c.llegada ?? null;
  if (!l) return null;
  const edad = l.edad_dias ?? diasEntre(c.fecha, hoy);
  switch (l.estado) {
    // Revisión: un corte saldado SÓLO con devoluciones o ajustes (cuenta puente) queda «llegó» con $0 llegado: nada
    // falta, pero tampoco llegó dinero. Se dice lo que es (y así no choca con «Con dinero que ya llegó»).
    case 'llego': return l.llego < 0.005 && l.puente > 0.005 ? { label: 'Saldado con devoluciones o ajustes', sev: 'secondary' } : { label: 'Llegó', sev: 'secondary' };
    case 'por_saber': return { label: `Por saber ${money(l.por_saber)}`, sev: 'secondary' };
    case 'sin_conciliar': return { label: `Sin conciliar ${money(l.sin_conciliar)}`, sev: 'warn' };
    case 'parcial': return { label: `Falta depositar ${money(l.sin_deposito)}`, sev: edad > plazo ? 'warn' : 'secondary' };
    case 'sin_deposito': return { label: `Sin depósito · ${plural(edad, 'día', 'días')}`, sev: edad > plazo ? 'warn' : 'secondary' };
  }
}

/** `[CSU.31]` La respuesta del corte, arriba del detalle (Q.1): dónde está su dinero, en una o dos frases. */
export function fraseDelCorte(c: CorteConLlegada): string | null {
  const l = c.llegada ?? null;
  if (!l) return null;
  const fechas = c.cobros.map((b) => b.fecha).filter((f): f is string => !!f).sort();
  const cuando = !fechas.length ? '' : fechas[0] === fechas[fechas.length - 1] ? ` el ${dmy(fechas[0])}` : ` del ${dmy(fechas[0])} al ${dmy(fechas[fechas.length - 1])}`;
  const cuentas = cuentasDelCorte(c);
  const a = cuentas.length ? ` a ${cuentas.length > 2 ? `${cuentas.length} cuentas` : cuentas.join(' y ')}` : '';
  const tambien = l.llego > 0.005 ? ` ${money(l.llego)} sí llegaron.` : '';
  switch (l.estado) {
    case 'llego':
      if (l.llego < 0.005 && l.puente > 0.005) return `Kepler saldó el corte con devoluciones o ajustes por ${money(l.puente)}: ese dinero no viaja al banco.`;
      return `El dinero del corte llegó: ${money(l.llego)} en ${plural(c.cobros.length, 'depósito', 'depósitos')}${cuando}${a}.`;
    case 'por_saber': return `${money(l.por_saber)} están en una cuenta cuyo estado de cuenta Bancos todavía no tiene completo para esa fecha: no se puede saber si llegaron.${tambien}`;
    // Revisión: «sin conciliar» es que falta el TESTIGO, no que falte el dinero: se dice eso.
    case 'sin_conciliar': return `${money(l.sin_conciliar)} que Kepler aplicó a este corte no tienen renglón del banco ni entrada de Caja General que los respalde: Bancos no los ha conciliado.${tambien}`;
    case 'parcial': return `Falta depositar ${money(l.sin_deposito)} de ${money(c.monto)}.${tambien}`;
    case 'sin_deposito': return `Kepler no le ha aplicado ningún depósito${l.edad_dias != null ? `; el corte tiene ${plural(l.edad_dias, 'día', 'días')}` : ''}.`;
  }
}

/**
 * `[CSU.32]` Las cuentas a las que Kepler aplicó los depósitos de un corte (la de Bancos cuando se conoce), sin
 * repetir. ⛔ Kepler liga el depósito al CORTE, no al ticket ni a la factura: con dos o más cuentas no se sabe en cuál
 * quedó una factura (medido 1–28 nov: 41 % de las facturas de contado están en un corte repartido).
 */
export function cuentasDelCorte(c: Pick<CorteRow, 'cobros'>): string[] {
  return [...new Set(c.cobros.map((b) => b.llegada?.cuenta_bancos ?? b.cuenta_tesoreria).filter((x): x is string => !!x))];
}

/**
 * `[CSU.32]` La llave de una factura de contado en la URL y en la lista: tipo y folio. El folio solo no basta: medido
 * 1–28 nov, 159 folios se repiten entre «TK Contado» y «Cont No Fiscal» dentro de la misma sucursal.
 */
export const llaveFactura = (f: Pick<FacturaContado, 'tipo' | 'folio'>): string => `${f.tipo}-${f.folio}`;

/** `[CSU.32]` El detalle de un corte → el rastro de una de sus facturas (en el mes de la factura, que puede ser otro). */
export function ligaAlRastro(f: Pick<FacturaContado, 'tipo' | 'folio' | 'fecha' | 'sucursal'>): Record<string, string> {
  return { month: f.fecha.slice(0, 7), sucursal: f.sucursal, factura: llaveFactura(f) };
}

/** `[CSU.32]` El rastro de una factura → su corte abierto en Cortes / Sucursales (en el mes del corte). */
export function ligaAlCorte(c: Pick<CorteRow, 'clave' | 'fecha' | 'sucursal'>): Record<string, string> {
  return { month: c.fecha.slice(0, 7), sucursal: c.sucursal, corte: c.clave };
}

/** `[CSU.31]` Dónde llegó UN depósito, en palabras. `alerta` = lo aplicado no tiene testigo. */
export function llegadaDelCobro(b: CorteCobro): { titulo: string; alerta: boolean } {
  const l = b.llegada ?? null;
  if (!l) return { titulo: 'No se pudo medir si llegó.', alerta: false };
  const cuenta = l.cuenta_bancos ?? b.cuenta_tesoreria ?? l.cuenta;
  switch (l.estado) {
    case 'en_banco': return { titulo: l.renglones.some((r) => r.debil) ? 'En el banco (probable: lo ligó un pase débil de la conciliación)' : 'En el banco', alerta: false };
    case 'en_caja_general': return { titulo: 'En Caja General', alerta: false };
    case 'caja_sin_asiento': return { titulo: 'Falta su entrada en Caja General', alerta: true };
    case 'banco_sin_libro': {
      // El último día del estado de cuenta suele venir cortado (CSU.26): si llega justo al día del depósito, se dice.
      const mismoDia = !!l.libro_hasta && !!b.fecha && l.libro_hasta >= b.fecha ? ', el mismo día del depósito, y ese último día suele venir incompleto' : '';
      return { titulo: `Todavía no se puede saber: el estado de cuenta de ${cuenta ?? 'esa cuenta'} en Bancos llega al ${l.libro_hasta ? dmy(l.libro_hasta) : '—'}${mismoDia}`, alerta: false };
    }
    case 'sin_conciliar': return { titulo: `Sin conciliar en Bancos${cuenta ? ` (${cuenta}${l.libro_hasta ? `, su estado de cuenta llega al ${dmy(l.libro_hasta)}` : ''})` : ''}`, alerta: true };
    case 'puente': return { titulo: 'No viaja a un banco: devolución, ajuste o traspaso', alerta: false };
    case 'sin_cuenta': return { titulo: 'Sin cuenta de tesorería en Kepler', alerta: true };
  }
}
