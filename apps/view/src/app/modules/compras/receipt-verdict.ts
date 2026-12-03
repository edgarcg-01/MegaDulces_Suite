import type { ExpedienteNotasLados, ReceiptExpediente } from '@megadulces/contracts';
import { CENTAVO, cuadraDentroDeTolerancia, escalaDeLectura, TOLERANCIA_TEXTO } from '@megadulces/contracts';
import { descuentoQueExplicaTotal, type DescuentoAlPago } from '@megadulces/contracts/http/application-cost';
import { EntradaDetail, EntradaLinea, ReceiptDeposit, type MotivoDescarte } from './entradas.service';
import { money } from '../../shared/util';

/**
 * `[RE.13.2]` — El veredicto de una recepción, en llano. **Función pura y compartida**: la usa
 * la vista completa (`/compras/entradas/control/ordenes`), que desde `[RE.24]` es **la** pantalla
 * donde este texto ES el trabajo (la cabina de revisión quedó fuera de uso, pero la sigue
 * importando y por eso esto no se movió). Vivía dentro del componente de 1,826 líneas; copiarlo
 * habría garantizado que las pantallas terminaran diciendo cosas distintas del mismo expediente.
 *
 * La idea: las tres cifras comparables —lo que Kepler registró, la suma de los renglones y
 * lo que dice el papel del proveedor— no se leen solas. Un descuadre que resulta ser
 * exactamente el IVA no es un problema, y un delta crudo de $1,234.56 no le dice eso a nadie.
 */

/**
 * Dos importes son «el mismo» por debajo de esto, para las PISTAS (es el IVA, es la captura de oficinas,
 * es este ajuste). `[RE.73]` El cuadre del total NO usa esto: usa `cuadraDentroDeTolerancia`, la regla
 * del expediente.
 */
export const EPS = 1;
/** IVA estándar MX. Sirve para decir "la diferencia ES el IVA" en vez de dejar un delta crudo. */
export const IVA = 0.16;

export type VerdictTone = 'ok' | 'warn' | 'bad' | 'muted';

export interface ReceiptVerdict {
  tone: VerdictTone;
  icon: string;
  kepler: number;
  lineas: number;
  ocr: number | null;
  delta: number | null;
  ocrMeta: string;
  lineasMeta: string;
  titulo: string;
  lectura: string;
  /** RE.14 — la otra captura de la MISMA recepción (oficinas), cuando el par está vigente. */
  gemela: { folio: string; monto: number | null; delta: number | null } | null;
  /**
   * `[RE.35.6]` El CFDI de ContPAQi cuadró con Kepler y el OCR leyó otra cosa: la lectura del
   * papel quedó desmentida (la cifra se muestra, pero no se pinta como problema).
   */
  ocrDesmentido: boolean;
}

/** `[RE.35.6]` El CFDI de ContPAQi que cuadra con la entrada, si lo hay. */
export interface CfdiQueCuadra {
  uuid: string; total: number; /** La nota de crédito con que cuadra, si fue así. */ nota: number | null;
  /** `[RE.93]` Por qué cuadra cuando los dos totales no son iguales (la nota del check E1: p. ej. el descuento al pago). */
  explicacion?: string | null;
  /**
   * `[RE.94]` ¿La liga es EXACTA (UUID, RFC + folio, asignada…) o una SUGERENCIA que falta confirmar? Ausente = exacta
   * (el contrato de antes de RE.94, cuando sólo la exacta llegaba hasta acá).
   */
  exacta?: boolean;
}

/**
 * `[RE.35.6]` — **¿el CFDI de ContPAQi ya cuadra con Kepler?** Cuando se evaluó por la vía de factura y el check
 * `E1_cuadre` (CFDI contra la entrada, tolerancia R-v1) pasó. Decisión de Francisco (2026-10-06): CFDI + entrada de
 * Kepler que coinciden van para adelante; el OCR es una herramienta adicional, no el árbitro.
 *
 * `[RE.94]` **También con la liga SUGERIDA** (Francisco, 2026-12-02: *«dar preferencia al documento CFDI timbrado»*).
 * Antes sólo contaba la exacta, y con una sugerida el OCR volvía a ser el árbitro: la entrada 00/0010370 (Mondelez,
 * factura escaneada de lado) decía arriba «El documento cobra de MÁS $5,338,904.57» porque el OCR leyó $6,060,640.40,
 * mientras el expediente, justo abajo, decía «Total contra la entrada $721,735.83 contra $721,735.83 · Coincide» con el
 * CFDI timbrado del mismo emisor. Lo que la sugerida deja pendiente es la IDENTIDAD (¿es el CFDI de esta entrada?), no
 * el dinero: eso lo dice el motivo del expediente («Liga sugerida… confírmala») y el banner queda en ámbar, nunca verde.
 */
export function cfdiQueCuadra(x: ReceiptExpediente | null | undefined): CfdiQueCuadra | null {
  if (!x?.cfdi || x.via !== 'factura' || !x.liga) return null;
  const e1 = x.checks.find((c) => c.clave === 'E1_cuadre');
  return e1?.estado === 'ok'
    ? { uuid: x.cfdi.uuid, total: Number(x.cfdi.total), nota: x.nota_credito ? Number(x.nota_credito.total) : null, explicacion: e1.nota ?? null, exacta: !!x.liga.exacta }
    : null;
}

/**
 * `[RE.14.4]` — La copia de oficinas que **vale como espejo**. Un par apenas `propuesto` no se
 * usa para explicar el cuadre: si el apareo todavía no está dictaminado, apoyarse en él sería
 * justificar una factura con un documento que quizá no es de esta recepción. `status` puede venir
 * indefinido en respuestas viejas del server, donde `cedis_twins` sólo traía pares vigentes.
 */
export function gemelaVigente(d: EntradaDetail) {
  return (d.cedis_twins || []).find((t) => (t.status ?? 'auto') !== 'propuesto' && t.monto != null) || null;
}

export function lineasTotal(lineas: EntradaLinea[]): number {
  return (lineas || []).reduce((s, l) => s + (Number(l.importe) || 0), 0);
}

/** "1 renglón" / "2 renglones". Un plural mal puesto es de lo primero que se nota. */
export function plural(n: number, sing: string, plur: string): string {
  return `${n} ${n === 1 ? sing : plur}`;
}

/** `[RE.70]` Lo mínimo de un ajuste que hace falta para decidir si la pista lo nombra. */
export interface AjusteParaPista {
  monto: number | string | null;
  match?: string | null;
}

/**
 * `[RE.70]` ¿Algún ajuste puede explicar el hueco? Ligado por Kepler a la entrada (`exacto`) o de
 * la MISMA magnitud que la diferencia (dentro de `EPS`; se compara tamaño, no signo, igual que el
 * servidor en RE.21). Un `boolean` conserva el contrato viejo.
 */
export function ajustesQueExplican(ajustes: boolean | readonly AjusteParaPista[], dif: number): boolean {
  if (typeof ajustes === 'boolean') return ajustes;
  return ajustes.some((a) => a.match === 'exacto' || Math.abs(Math.abs(Number(a.monto) || 0) - Math.abs(dif)) <= EPS);
}

/** El comprobante que manda para el cuadre: el validado si lo hay, si no el más reciente. */
export function depForCuadre(d: EntradaDetail): ReceiptDeposit | null {
  const deps = d.deposits || [];
  return deps.find((x) => x.status === 'validado') ?? deps[0] ?? null;
}

/**
 * @param hayAjustes si el proveedor tiene devoluciones/notas de crédito cerca de la fecha —
 *        cambia la pista del descuadre (es la explicación más frecuente después del IVA).
 *        `[RE.70]` Con la LISTA de ajustes, la pista sólo sale si alguno está ligado por Kepler a
 *        esta entrada o su monto casa con la diferencia: «mira abajo» con un ajuste de $900 sobre
 *        un hueco de $1.25 mandaba a buscar una explicación que no estaba ahí.
 * @param cfdi `[RE.35.6]` el CFDI de ContPAQi que ya cuadra con la entrada (`cfdiQueCuadra`).
 *        Si viene, manda sobre el OCR: el papel identifica, el CFDI informa (ADR-085).
 * @param descuentos `[RE.93]` los descuentos al pago declarados para el proveedor en «Costo contra la OC»: un papel a
 *        precio de lista que × el factor da lo de Kepler cuadra (la misma regla que el expediente).
 */
export function receiptVerdict(d: EntradaDetail, hayAjustes: boolean | readonly AjusteParaPista[] = false, cfdi: CfdiQueCuadra | null = null,
  descuentos: readonly Pick<DescuentoAlPago, 'factor' | 'pct'>[] = []): ReceiptVerdict {
  const kepler = Number(d.entrada.monto) || 0;
  const lineas = lineasTotal(d.lineas);
  const dep = depForCuadre(d);
  const ocr = dep?.ocr_monto != null ? Number(dep.ocr_monto) : null;
  const delta = ocr == null ? null : Number((ocr - kepler).toFixed(2));
  const gv = gemelaVigente(d);
  const gemela = gv
    ? { folio: gv.folio, monto: gv.monto, delta: gv.monto == null ? null : Number((gv.monto - kepler).toFixed(2)) }
    : null;
  const conIva = Math.abs(lineas * (1 + IVA) - kepler) <= EPS;
  // Cómo se compone el total de Kepler: lo dice una vez, acá, y no se repite abajo.
  // `[RE.35.6]` El OCR leyó otra cifra que el CFDI que sí cuadra: se dice, sin alarma.
  const ocrDesmentido = !!dep && !!cfdi && ocr != null && Math.abs(ocr - cfdi.total) > EPS;
  const cfdiExacto = cfdi?.exacta !== false;
  // `[RE.95]` La segunda lectura con IA (sólo si se pudo hacer): corrige, confirma o contradice a la primera.
  const seg = dep?.segunda_lectura?.estado === 'leida' ? dep.segunda_lectura : null;
  const primera = seg?.primera_total != null ? money(seg.primera_total) : null;
  const ocrMeta = !dep ? 'sin remisión adjunta'
    : ocrDesmentido ? (cfdiExacto ? 'lectura del OCR descartada: manda el CFDI de ContPAQi' : 'lectura del OCR en duda: manda el CFDI timbrado')
    : seg?.resultado === 'corrige' ? `corregido por una segunda lectura con IA (la primera leyó ${primera ?? 'otro total'})`
    : seg?.resultado === 'confirma' ? 'confirmado por una segunda lectura con IA'
    : seg?.resultado === 'difiere' ? `una segunda lectura con IA leyó ${seg.total != null ? money(seg.total) : 'otro total'}`
    : seg?.resultado === 'sin_total' ? 'una segunda lectura con IA no encontró el total'
    : ocr == null ? 'el OCR no leyó el total'
    : `leído de ${dep.files?.[0]?.name || 'la hoja adjunta'}`;
  // Los renglones son el SUBTOTAL (cantidad × costo, kdm2) y el total de Kepler (c16) va con
  // impuestos, así que casi siempre difieren. Dejar la diferencia a la vista sin explicarla
  // hace dudar de un dato que está bien — y en dulcería no es solo IVA: hay IEPS, por eso no
  // se afirma "16%" salvo que el número lo confirme.
  const nLin = plural(d.lineas.length, 'renglón', 'renglones');
  const dImp = Number((kepler - lineas).toFixed(2));
  const lineasMeta =
    Math.abs(dImp) <= EPS ? `${nLin} · igual al total, sin impuestos`
    : conIva ? `${nLin} · subtotal; Kepler suma el IVA (+${money(dImp)})`
    : dImp > 0 ? `${nLin} · subtotal; Kepler suma impuestos (+${money(dImp)})`
    : `${nLin} · suman ${money(-dImp)} MÁS que el total de Kepler — revisar`;

  const base = { kepler, lineas, ocr, delta, ocrMeta, lineasMeta, gemela, ocrDesmentido };
  // `[RE.86]` Sin papel propio pero ligada (con motivo) a la factura de otra entrada: no se le pide remisión. Si cuadra
  // o no lo dice el expediente de abajo, que compara el grupo entero contra la factura.
  if (!dep && d.factura_compartida) {
    const f = d.factura_compartida;
    return { ...base, ocrMeta: 'su documento es la factura compartida', tone: 'muted', icon: 'pi-link',
      titulo: `Parte de la factura ${(f.serie ?? '').trim()}${f.folio ?? ''}`.trim(),
      lectura: `No lleva papel propio: se ligó a esa factura${f.por ? ` (${f.por}${f.fecha ? `, ${f.fecha}` : ''})` : ''} porque «${f.motivo}». `
        + 'El expediente de abajo la compara junto con las demás entradas de esa factura.' };
  }
  if (!dep) {
    return { ...base, tone: 'muted', icon: 'pi-paperclip',
      titulo: 'Falta la remisión del proveedor',
      lectura: `Kepler registró ${money(kepler)}. Sin el documento adjunto no hay contra qué compararlo — adjúntalo para cerrar la recepción.` };
  }
  // `[RE.35.6]` El CFDI ligado cuadra con Kepler: va para adelante, diga lo que diga el OCR (que puede no haber leído
  // el total, o haberlo leído mal). `[RE.94]` Con la liga SUGERIDA también manda sobre el OCR, pero en ámbar: el
  // dinero cuadra y lo que falta es confirmar que ese CFDI es el de esta entrada (lo pide el expediente de abajo).
  if (cfdi) {
    return { ...base, tone: cfdiExacto ? 'ok' : 'warn', icon: cfdiExacto ? 'pi-check-circle' : 'pi-link',
      // Habla del TOTAL: el resto (OC, fiscal, sello, firma) lo dice el expediente de abajo.
      titulo: cfdiExacto ? 'El total cuadra con el CFDI de ContPAQi' : 'El total cuadra con el CFDI sugerido de ContPAQi',
      lectura: (cfdi.nota != null
        ? `El CFDI dice ${money(cfdi.total)} menos su nota de crédito de ${money(cfdi.nota)}, y Kepler registró ${money(kepler)}.`
        // `[RE.93]` Dos totales distintos que «cuadran» se explican (el descuento al pago, en palabras del expediente).
        : `El CFDI dice ${money(cfdi.total)} y Kepler registró ${money(kepler)}.${!cuadraDentroDeTolerancia(cfdi.total - kepler, kepler) && cfdi.explicacion ? ` ${cfdi.explicacion}` : ''}`)
        + (ocrDesmentido
          ? (cfdiExacto
            ? ` El OCR leyó ${money(ocr as number)} del papel: es un error de lectura y no cuenta.`
            : ` El OCR leyó ${money(ocr as number)} del papel; manda el CFDI timbrado. Confirma abajo que ese CFDI es el de esta entrada.`)
          : '') };
  }
  if (ocr == null) {
    return { ...base, tone: 'warn', icon: 'pi-eye-slash',
      titulo: 'El documento está, pero no se pudo leer su total',
      lectura: `Kepler registró ${money(kepler)}. El OCR no encontró el total en la hoja: hay que verificarlo a ojo contra el documento de la derecha.` };
  }
  // `[RE.73]` La MISMA regla que el expediente de abajo (`E1_cuadre`): antes era ±$1 fijo, y en 40
  // entradas el panel decía «cobra de más» mientras el expediente decía «cuadra». Y «al centavo» se
  // dice sólo si lo es: lo decía con hasta $1 de diferencia (317 entradas).
  const dif = Math.abs(delta as number);
  // `[RE.95]` Si el total cuadra porque una segunda lectura corrigió a la primera, se dice: la cifra no es la que se leyó al subir.
  const corregida = seg?.resultado === 'corrige'
    ? ` Lo leyó una segunda lectura con IA; la primera había leído ${primera ?? 'otro total'}.` : '';
  if (dif < CENTAVO) {
    return { ...base, tone: 'ok', icon: 'pi-check-circle',
      titulo: 'El documento cuadra con Kepler',
      lectura: `La remisión dice ${money(ocr)} y Kepler registró ${money(kepler)}: coinciden al centavo.${corregida}` };
  }
  if (cuadraDentroDeTolerancia(dif, kepler)) {
    return { ...base, tone: 'ok', icon: 'pi-check-circle',
      titulo: 'El documento cuadra con Kepler',
      lectura: `La remisión dice ${money(ocr)} y Kepler registró ${money(kepler)}: difieren ${money(dif)}, dentro de la tolerancia (${TOLERANCIA_TEXTO}).${corregida}` };
  }
  // RE.14.4 — la MISMA recepción está capturada dos veces y los dos importes no siempre casan al
  // centavo. Si la factura coincide con la captura de oficinas, el papel del proveedor está bien:
  // lo que difiere son NUESTRAS dos capturas. Decirle "el documento cobra de más" al capturista
  // lo manda a pelearse con un proveedor que no se equivocó.
  if (gemela?.monto != null && Math.abs(ocr - gemela.monto) <= EPS) {
    return { ...base, tone: 'warn', icon: 'pi-clone',
      titulo: 'Cuadra con la captura de oficinas, no con la de la sucursal',
      lectura: `La remisión dice ${money(ocr)} y coincide con lo que oficinas capturó en su folio ${gemela.folio} (${money(gemela.monto)}). La de la sucursal dice ${money(kepler)}: la diferencia de ${money(dif)} es entre nuestras dos capturas, no con el proveedor.` };
  }
  // `[RE.44]` La misma cifra con el separador corrido (`22.50` leído por `22,500`). Es un error de
  // LECTURA, no un descuadre con el proveedor: pintarlo como «cobra de menos $22,477» lleva a
  // devolver una factura que estaba bien. No se da por cuadrado: se dice qué es y se verifica a ojo.
  const escala = escalaDeLectura(ocr, kepler);
  if (escala != null) {
    return { ...base, tone: 'warn', icon: 'pi-search',
      titulo: 'Probable error de lectura del total',
      lectura: `El OCR leyó ${money(ocr)} y Kepler registró ${money(kepler)}: es la misma cifra con el separador corrido`
        + ` (×${escala >= 1 ? escala.toLocaleString('es-MX') : `1/${Math.round(1 / escala).toLocaleString('es-MX')}`}).`
        + ' Confirma el total en el papel de la derecha: no es una diferencia con el proveedor.' };
  }
  // `[RE.93]` El papel a precio de lista y Kepler con el neto: el descuento que el proveedor toma al pagar, ya declarado
  // en «Costo contra la OC». Es un cuadre, no un cobro de más (un proveedor: 51 de 139 entradas en 60 días, al peso).
  const dap = descuentoQueExplicaTotal(ocr, kepler, descuentos);
  if (dap) {
    const pct = descuentos.find((x) => x.factor === dap.factor)?.pct ?? Math.round((1 - dap.factor) * 10000) / 100;
    return { ...base, tone: 'ok', icon: 'pi-check-circle',
      titulo: 'Cuadra con el descuento al pago',
      lectura: `La remisión dice ${money(ocr)}, a precio de lista; con el descuento que el proveedor toma al pagar (${pct.toLocaleString('es-MX')} %) queda en ${money(dap.neto)}, y Kepler registró ${money(kepler)}.` };
  }
  // `[RE.95]` Antes de decir «cobra de más/menos»: si una segunda lectura con IA no repitió el total, la cifra del
  // papel no está confirmada y el descuadre puede ser de la LECTURA. Se dice eso, en ámbar, y se verifica a ojo.
  if (seg?.resultado === 'difiere') {
    return { ...base, tone: 'warn', icon: 'pi-search',
      titulo: 'Las dos lecturas del total no coinciden',
      lectura: `La primera lectura dice ${money(ocr)}, una segunda lectura con IA dice ${seg.total != null ? money(seg.total) : 'otro total'} y Kepler registró ${money(kepler)}.`
        + ' Verifica el total a ojo en el documento de la derecha.' };
  }
  if (seg?.resultado === 'sin_total') {
    return { ...base, tone: 'warn', icon: 'pi-search',
      titulo: 'El total leído no se pudo confirmar',
      lectura: `La primera lectura dice ${money(ocr)} y Kepler registró ${money(kepler)}; una segunda lectura con IA no encontró el total en la factura del proveedor.`
        + ' Verifícalo a ojo en el documento de la derecha.' };
  }
  const sentido = (delta as number) > 0 ? 'El documento cobra de MÁS' : 'El documento cobra de MENOS';
  // Explicaciones frecuentes, en orden de probabilidad. Son pistas, no conclusiones.
  const pista = Math.abs(dif - lineas * IVA) <= EPS
    ? ' La diferencia es exactamente el IVA de los renglones — probablemente uno de los dos importes va sin impuesto.'
    : ajustesQueExplican(hayAjustes, dif)
      ? ' Hay devoluciones o notas de crédito de este proveedor cerca de la fecha; mira "¿Por qué no cuadra?" más abajo.'
      : '';
  // `[RE.95]` Dos lecturas independientes leyeron la misma cifra: la diferencia está en el papel, no en la lectura.
  const confirmada = seg?.resultado === 'confirma' ? ' Una segunda lectura con IA leyó lo mismo: la diferencia está en el papel.' : '';
  return { ...base, tone: 'bad', icon: 'pi-exclamation-triangle',
    titulo: `${sentido} ${money(dif)}`,
    lectura: `La remisión dice ${money(ocr)} y Kepler registró ${money(kepler)}.${confirmada}${pista}` };
}

/** Catálogo de motivos de rechazo (RE.13.2). Sin esto el motivo es texto libre y no se puede medir. */
export const MOTIVOS_RECHAZO: { code: string; label: string }[] = [
  { code: 'ilegible', label: 'La hoja está ilegible' },
  { code: 'no_corresponde', label: 'No corresponde a esta entrada' },
  { code: 'total_no_cuadra', label: 'El total no cuadra' },
  { code: 'falta_hoja', label: 'Falta una hoja del paquete' },
  { code: 'duplicada', label: 'Ya se había subido (duplicada)' },
  { code: 'otro', label: 'Otro (explicar)' },
];

export function motivoLabel(code?: string | null): string {
  return MOTIVOS_RECHAZO.find((m) => m.code === code)?.label || '';
}

/**
 * `[RE.20.3]` — motivos de **descarte**. Distintos de los de rechazo a propósito: devolver
 * rebota a la sucursal para que suba algo que sí existe; descartar dice que **no existe ni va a
 * existir** una factura de proveedor. Confundirlos deja a la sucursal persiguiendo un papel que
 * nadie va a emitir.
 *
 * `pista` es lo que el revisor tiene que reconocer en la fila para elegir bien.
 */
export const MOTIVOS_DESCARTE: { code: MotivoDescarte; label: string; pista: string }[] = [
  { code: 'traspaso', label: 'Traspaso entre sucursales', pista: 'El proveedor es otra sucursal (código TI…), no hay factura externa.' },
  { code: 'cancelada_erp', label: 'Cancelada o capturada por error', pista: 'El documento no debía existir; quedó en Kepler.' },
  { code: 'duplicada', label: 'Ya está capturada en otra orden', pista: 'La misma recepción entró dos veces con folios distintos.' },
  { code: 'sin_costo', label: 'Entrada sin costo ($0)', pista: 'Muestra, bonificación o corrección: no genera factura.' },
  { code: 'otro', label: 'Otro (explicar)', pista: 'Escribe por qué: el descarte saca la fila del número que se vigila.' },
];

export function motivoDescarteLabel(code?: string | null): string {
  return MOTIVOS_DESCARTE.find((m) => m.code === code)?.label || '';
}

/**
 * `[RE.63]` El texto del bloque «Notas de crédito · Kepler y CFDI» del expediente: DÓNDE está la rebaja
 * (`titulo`) y si CAMBIA lo que se paga (`consecuencia`, en netos: lo que Kepler pagará = entrada − sus
 * notas, contra lo que el proveedor factura neto = factura − sus notas). Una nota de un solo lado no
 * siempre cambia lo que se paga: si Kepler capturó la entrada ya con el descuento, aplicar la nota del
 * CFDI la descontaría dos veces (medido en prod, p. ej. una entrada del CEDIS que «pasa sola»).
 * Puro, para probarlo sin montar el panel.
 */
export function notasLadosTexto(nl: ExpedienteNotasLados): { titulo: string; consecuencia: string | null; icono: string } {
  const icono = nl.estado === 'solo_cfdi' || nl.estado === 'solo_kepler' ? 'pi-exclamation-triangle'
    : nl.estado === 'ambas' && nl.netos_cuadran ? 'pi-check' : 'pi-info-circle';
  let titulo = '';
  switch (nl.estado) {
    case 'ambas':
      titulo = nl.diferencia != null && Math.abs(nl.diferencia) > EPS
        ? `En Kepler y en el CFDI, con montos distintos: Kepler ${money(nl.kepler_total)}, CFDI ${money(nl.cfdi_total)}`
        : `En Kepler y en el CFDI, por el mismo monto (${money(nl.kepler_total)})`;
      break;
    case 'solo_cfdi': titulo = 'Sólo en el CFDI: el proveedor timbró la nota y Kepler no la aplicó'; break;
    case 'solo_kepler': titulo = 'Sólo en Kepler: Kepler ya descontó y el proveedor no ha timbrado la nota'; break;
    case 'cfdi_no_medido': titulo = `Kepler aplicó ${money(nl.kepler_total)} en notas a esta entrada`; break;
  }
  return { titulo, icono, consecuencia: consecuenciaNetos(nl) };
}

function consecuenciaNetos(nl: ExpedienteNotasLados): string | null {
  if (nl.estado === 'ninguna' || nl.estado === 'cfdi_no_medido') return null; // sin factura ligada, el renglón «CFDI» ya lo dice
  if (nl.compartida && nl.netos_cuadran == null) {
    return 'Una nota del CFDI relaciona también otras facturas: no se puede saber cuánto le toca a ésta.';
  }
  if (nl.netos_cuadran == null || nl.dif_neta == null) return null;
  if (nl.netos_cuadran) {
    return nl.estado === 'solo_cfdi'
      ? `No cambia lo que se paga: Kepler capturó la entrada ya con el descuento (${money(nl.neto_kepler)}). Aplicar la nota en Kepler la descontaría dos veces.`
      : `No cambia lo que se paga: Kepler pagará ${money(nl.neto_kepler)}, lo mismo que el proveedor factura neto.`;
  }
  const d = money(Math.abs(nl.dif_neta));
  if (nl.dif_neta > 0) {
    return `El proveedor factura neto ${d} más de lo que Kepler pagará (${money(nl.neto_kepler)})${nl.estado === 'solo_kepler' ? ': hay que pedirle el CFDI de la nota.' : '.'}`;
  }
  return `Kepler pagaría ${d} más de lo que el proveedor factura neto (${money(nl.neto_cfdi)})${nl.estado === 'solo_cfdi' ? ': hay que aplicar la nota en Kepler.' : '.'}`;
}
