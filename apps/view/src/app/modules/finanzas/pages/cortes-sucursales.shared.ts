import type { CobroRenglonBanco, CorteCobro, CorteRow, CortesLlegadaAnexo, CortesSucursalesResponse, FacturaContado } from '@megadulces/contracts';
import { diasHabiles } from '@megadulces/contracts';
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

/** `[CSU.49]` La antigüedad de un corte, siempre con su unidad: «8 días hábiles». */
export const diasHabilesTexto = (n: number): string => plural(n, 'día hábil', 'días hábiles');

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

/**
 * `[CSU.33]` Cuelga el anexo (`GET …/llegada`) de la lista pedida con `llegada=aparte`: es el inverso de
 * `anexoDeLaRespuesta` del servidor, y juntos dan la MISMA respuesta que la lista de siempre (verificado contra prod).
 * Devuelve una respuesta NUEVA (los cortes y cobros nuevos, para que la pantalla vuelva a calcular) y sin la bandera.
 * Un corte o un depósito que el anexo no trae queda en `null`: no se midió, nunca «no llegó».
 */
export function aplicarAnexo(resp: CortesSucursalesResponse, anexo: CortesLlegadaAnexo): CortesSucursalesResponse {
  const out: CortesSucursalesResponse = {
    ...resp,
    llegada: anexo.llegada,
    venta_sin_forma_de_pago: anexo.venta_sin_forma_de_pago,
    cortes: resp.cortes.map((c) => {
      const a = anexo.cortes[c.clave];
      return {
        ...c,
        llegada: a?.llegada ?? null,
        venta_turno: a?.venta_turno ?? null,
        venta_sin_forma_de_pago: a?.venta_sin_forma_de_pago ?? null,
        cobros: c.cobros.map((b) => ({ ...b, llegada: a?.cobros[`${b.doc_prefix}|${b.folio}`] ?? null })),
      };
    }),
  };
  delete out.llegada_aparte;
  return out;
}

/** Lo que necesitan las frases de la llegada: el corte de la lista o el de una factura (`FacturaCorte`, CSU.30). */
export type CorteConLlegada = Pick<CorteRow, 'fecha' | 'monto' | 'cobros' | 'llegada'>;

/**
 * `[CSU.31]` ¿Llegó el dinero del corte?, como se pinta en la lista y en el detalle. `null` = no se midió: la celda
 * cae al estado de cobro de siempre (nunca «no llegó»). Color (CSU.UI.7): «llegó» y «por saber» neutros; ámbar lo
 * que pasó el plazo sin capturarse y lo aplicado sin testigo.
 *
 * `[CSU.49]` «Sin capturar en Kepler», no «Sin depósito»: lo que falta es el cobro en Kepler, y eso no dice si el dinero
 * llegó. Medido en oct–nov: el 76 % del dinero marcado ya estaba en el banco. La edad y el plazo van en días hábiles.
 */
export function celdaLlegada(c: CorteConLlegada, hoy: string, plazo: number): { label: string; sev: Sev } | null {
  const l = c.llegada ?? null;
  if (!l) return null;
  const edad = l.edad_dias ?? diasHabiles(c.fecha, hoy);
  switch (l.estado) {
    // Revisión: un corte saldado SÓLO con devoluciones o ajustes (cuenta puente) queda «llegó» con $0 llegado: nada
    // falta, pero tampoco llegó dinero. Se dice lo que es (y así no choca con «Con dinero que ya llegó»).
    case 'llego': return l.llego < 0.005 && l.puente > 0.005 ? { label: 'Saldado con devoluciones o ajustes', sev: 'secondary' } : { label: 'Llegó', sev: 'secondary' };
    case 'por_saber': return { label: `Por saber ${money(l.por_saber)}`, sev: 'secondary' };
    case 'sin_conciliar': return { label: `Sin conciliar ${money(l.sin_conciliar)}`, sev: 'warn' };
    case 'parcial': return { label: `Falta capturar ${money(l.sin_deposito)}`, sev: edad > plazo ? 'warn' : 'secondary' };
    case 'sin_deposito': return { label: `Sin capturar en Kepler · ${diasHabilesTexto(edad)}`, sev: edad > plazo ? 'warn' : 'secondary' };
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
    case 'parcial': return `Falta capturar en Kepler ${money(l.sin_deposito)} de ${money(c.monto)}.${tambien}`;
    case 'sin_deposito': return `Kepler no le ha aplicado ningún depósito${l.edad_dias != null ? `; el corte tiene ${diasHabilesTexto(l.edad_dias)}` : ''}.`;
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

/**
 * `[CSU.34]` Hasta cuánto pueden diferir el banco y el depósito cuando la conciliación los casó como el MISMO
 * depósito: medido en prod (noviembre, 2026-11-30), los pareos con tolerancia, cruzados y de dos partes llegan a $1.00
 * como máximo. Más que eso ya no es redondeo ni comisión, y la pantalla no lo explica: dice los dos montos.
 */
export const CENTAVOS_DE_DIFERENCIA = 1;

/** Los pareos de la conciliación que casan UN abono del banco con VARIOS depósitos de Kepler (por lote o agrupados). */
const PAREO_DE_VARIOS = /group|lote/;

/** `[CSU.34]` Otro corte al que Kepler aplicó parte del MISMO depósito, con lo que le aplicó. */
export interface OtroCorteDelDeposito {
  clave: string;
  folio: string;
  fecha: string;
  aplicado: number;
}

/** Lo que necesita `otrosCortesDelDeposito` de un corte: el de la lista o el de una factura (`FacturaCorte`). */
type CorteConCobros = Pick<CorteRow, 'clave' | 'sucursal' | 'folio' | 'fecha' | 'cobros'>;

/**
 * `[CSU.34]` A qué otros cortes fue el resto de un depósito repartido, buscando en los cortes ya cargados (mismo
 * documento, mismo folio, misma sucursal). Los que caen fuera del periodo no están: `notasDelDeposito` dice cuánto falta.
 */
export function otrosCortesDelDeposito(
  cortes: Iterable<CorteConCobros>, c: Pick<CorteRow, 'clave' | 'sucursal'>, b: Pick<CorteCobro, 'doc_prefix' | 'folio'>,
): OtroCorteDelDeposito[] {
  const otros: OtroCorteDelDeposito[] = [];
  for (const k of cortes) {
    if (k.clave === c.clave || k.sucursal !== c.sucursal) continue;
    const aplicado = k.cobros.filter((x) => x.doc_prefix === b.doc_prefix && x.folio === b.folio).reduce((s, x) => s + x.monto, 0);
    if (aplicado >= 0.005) otros.push({ clave: k.clave, folio: k.folio, fecha: k.fecha, aplicado: Math.round(aplicado * 100) / 100 });
  }
  return otros.sort((x, y) => x.fecha.localeCompare(y.fecha) || x.folio.localeCompare(y.folio));
}

export type TipoNotaDeposito = 'repartido' | 'varios' | 'centavos' | 'distinto';

/**
 * Una nota bajo el depósito. `cortes` sólo en «repartido»: los otros cortes que se encontraron (la pantalla los liga).
 * `fuera`: lo que del resto NO está en los cortes cargados (otro periodo u otra sucursal fuera del alcance).
 */
export interface NotaDeposito {
  tipo: TipoNotaDeposito;
  texto: string;
  cortes?: OtroCorteDelDeposito[];
  fuera?: number;
}

/**
 * `[CSU.34]` Qué decir de UN depósito cuando su dinero y el renglón del banco no se ven iguales. Arregla CSU.UI.15:
 * antes la pantalla comparaba el banco contra lo APLICADO A ESTE CORTE y decía «un abono que cubre este y otros
 * depósitos» — en noviembre, 588 veces, cierto en 14. Ahora se compara contra el TOTAL del depósito:
 *  · repartido — el depósito pasa lo aplicado a este corte: Kepler lo repartió; se nombra a qué otros cortes;
 *  · varios    — la conciliación casó el abono por lote o grupo: ése sí cubre otros depósitos;
 *  · centavos  — banco y depósito difieren hasta `CENTAVOS_DE_DIFERENCIA` (redondeo o comisión);
 *  · distinto  — otra diferencia: los dos montos, sin explicación inventada.
 * Sin el total del depósito (no se midió) no se afirma nada sobre el banco.
 */
export function notasDelDeposito(b: CorteCobro, otros: readonly OtroCorteDelDeposito[] = []): NotaDeposito[] {
  const l = b.llegada ?? null;
  if (!l) return [];
  const notas: NotaDeposito[] = [];
  const total = l.total_deposito ?? null;
  if (total != null && total - b.monto >= 0.01) {
    const resto = Math.round((total - b.monto) * 100) / 100;
    const enOtros = Math.round(otros.reduce((s, o) => s + o.aplicado, 0) * 100) / 100;
    const fuera = Math.round((resto - enOtros) * 100) / 100;
    // Sin el otro corte a la vista no se afirma que fue a un corte: Kepler también aplica depósitos a otros cargos.
    notas.push(otros.length
      ? { tipo: 'repartido', texto: `El depósito es de ${money(total)}; ${money(resto)} se aplicaron ${otros.length === 1 ? 'al corte' : 'a los cortes'}`, cortes: [...otros], ...(fuera >= 0.01 ? { fuera } : {}) }
      : { tipo: 'repartido', texto: `El depósito es de ${money(total)}; Kepler aplicó ${money(resto)} fuera de este corte`, cortes: [] });
  }
  if (!l.renglones.length || total == null) return notas;
  if (l.renglones.some((r) => PAREO_DE_VARIOS.test(r.pareo))) {
    notas.push({ tipo: 'varios', texto: 'Un abono del banco que cubre este y otros depósitos' });
    return notas;
  }
  const banco = Math.round(l.renglones.reduce((s, r) => s + r.monto, 0) * 100) / 100;
  const dif = Math.round((banco - total) * 100) / 100;
  if (Math.abs(dif) < 0.01) return notas;
  notas.push(Math.abs(dif) <= CENTAVOS_DE_DIFERENCIA
    ? { tipo: 'centavos', texto: `El banco registró ${money(banco)}: ${money(Math.abs(dif))} ${dif < 0 ? 'menos' : 'más'} que el depósito` }
    : { tipo: 'distinto', texto: `El banco registró ${money(banco)} y el depósito es de ${money(total)}` });
  return notas;
}

/** `[CSU.34]` Cuándo casó Bancos el depósito con ese renglón: el momento en que el corte se une con el banco. */
export function ligadoPorBancos(r: Pick<CobroRenglonBanco, 'ligado_en'>): string | null {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(r.ligado_en ?? '');
  return m ? `Bancos lo ligó el ${dmy(m[1])} a las ${m[2]}` : null;
}

/** `[CSU.31]` Dónde llegó UN depósito, en palabras. `alerta` = lo aplicado no tiene testigo. */
export function llegadaDelCobro(b: CorteCobro, midiendo = false): { titulo: string; alerta: boolean } {
  const l = b.llegada ?? null;
  // [CSU.33] Con la llegada pedida aparte, un null es «todavía no llega la respuesta», no «no se pudo medir».
  if (!l) return { titulo: midiendo ? 'Midiendo si llegó…' : 'No se pudo medir si llegó.', alerta: false };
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
