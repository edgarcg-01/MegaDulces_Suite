import type { Resolucion } from '@megadulces/platform-core';

import { aMillonesimas, deMillonesimas, type RecibidoConFoto, type RecibidoDelRenglon } from './kepler-descuento-embarque';

/**
 * `[PQ.189]` — **Las reglas de la bandeja de la recepción del traspaso, puras** (DT15, anexo T.5 §10.4).
 *
 * Cerrar un vale de traspaso con su interruptor encendido encola UNA fila en `commercial.transfer_receipt_kepler_writes`,
 * en la misma transacción. La pasada del worker la toma y la lleva en tres pasos: la FOTO del pendiente del embarque en
 * el Kepler del ORIGEN (sólo lectura: frena DT13 antes de escribir nada), la recepción `U-A-50` en el Kepler del
 * DESTINO y, sólo cuando ésa ya salió, el descuento del embarque en el ORIGEN contra la foto
 * (`kepler-descuento-embarque.ts`). Lo que esto decide: qué se manda a Kepler de lo que se recibió, qué toma la pasada,
 * qué paso sigue y qué estado deja cada resultado. El servicio sólo lee, llama y guarda.
 * Modelo: `tickets-sin-factura.pasada.ts` (CSU.41), con los mismos estados.
 *
 * ── Qué se reintenta ────────────────────────────────────────────────────────────────────────
 *  · `pendiente`, `apagado` y `en_duda` (hasta `MAX_EN_DUDA`): sí, sin recibir ni descontar dos veces. La alta, porque
 *    una fila `en_duda` o `escribiendo` primero busca en el destino la `U-A-50` de la Suite (`buscar_alta`); el
 *    descuento, porque exige la foto: si el pendiente ya es foto − recibido, contesta «ya aplicado» sin escribir;
 *  · `escribiendo` que lleva más de `MINUTOS_ESCRIBIENDO` sin cambiar: el proceso murió a media escritura;
 *  · `rechazado`: no, lo ve una persona. `escrito` no se toca más.
 * A diferencia de la pantalla de Kepler, que ante un error de conexión con el origen avisa «No se Saldó el Embarque» y
 * no lo vuelve a intentar, aquí el descuento pendiente queda en la fila hasta que sale.
 */

/** El tipo del interruptor por sucursal DESTINO (`commercial.kepler_push_switch.tipo`). */
export const TIPO_INTERRUPTOR = 'recepcion_traspaso';
export const ESTADOS = ['pendiente', 'escribiendo', 'escrito', 'rechazado', 'en_duda', 'apagado'] as const;
export type EstadoRecepcionKepler = (typeof ESTADOS)[number];
export const MAX_INTENTOS = 5;
export const MAX_EN_DUDA = 10;
export const MINUTOS_ESCRIBIENDO = 10;

// ── 1. Qué se manda: lo recibido, repartido entre los renglones del embarque ─────────────────────────────────

/** Un renglón del embarque como lo trae el ODS: `kdm2.c7`, su clave y lo embarcado en unidad base (`c9`). */
export interface RenglonDelEmbarque {
  renglon: number;
  sku: string;
  embarcadoBase: string | number;
}

/** Lo recibido de una clave en el vale, en unidad base. */
export interface RecibidoDeLaClave {
  sku: string;
  recibidoBase: string | number;
}

export interface Reparto {
  /** Lo que va a Kepler: por renglón del embarque, nunca más de lo embarcado. */
  recibidos: RecibidoDelRenglon[];
  /** Lo que llegó de más de una clave que sí venía (DT13: se reporta aparte, no se escribe). */
  sobrantes: { sku: string; sobranteBase: string }[];
  /** Lo que llegó de una clave que el embarque no trae. */
  sinEmbarque: { sku: string; recibidoBase: string }[];
}

const clave = (s: string): string => String(s ?? '').trim().toUpperCase();

/**
 * Reparte lo recibido de cada clave entre sus renglones del embarque, en el orden de los renglones y llenando cada uno
 * hasta lo embarcado. El vale no guarda el renglón (`c7`): guarda la clave, y una clave puede venir en dos renglones.
 * Lo embarcado es el tope del reparto; el pendiente VIVO lo comprueba la foto en el origen antes de la alta (DT13), así
 * que un embarque que Kepler ya recibió en parte se frena ahí, sin escribir nada en el destino.
 */
export function repartirRecibido(embarque: readonly RenglonDelEmbarque[], recibidos: readonly RecibidoDeLaClave[]): Resolucion<Reparto> {
  const porClave = new Map<string, { renglon: number; cupo: bigint }[]>();
  const vistos = new Set<number>();
  for (const r of [...embarque].sort((a, b) => a.renglon - b.renglon)) {
    if (vistos.has(r.renglon)) return { ok: false, motivo: `El embarque trae dos veces el renglón ${r.renglon}` };
    vistos.add(r.renglon);
    const cupo = aMillonesimas(r.embarcadoBase);
    if (cupo == null || cupo < 0n) return { ok: false, motivo: `El renglón ${r.renglon} del embarque trae una cantidad ilegible: ${String(r.embarcadoBase)}` };
    const k = clave(r.sku);
    porClave.set(k, [...(porClave.get(k) ?? []), { renglon: r.renglon, cupo }]);
  }

  const total = new Map<string, bigint>();
  for (const r of recibidos) {
    const q = aMillonesimas(r.recibidoBase);
    if (q == null || q < 0n) return { ok: false, motivo: `Lo recibido de ${r.sku} es ilegible o negativo: ${String(r.recibidoBase)}` };
    const k = clave(r.sku);
    if (!k) return { ok: false, motivo: 'Un renglón recibido no trae clave' };
    total.set(k, (total.get(k) ?? 0n) + q);
  }

  const out: Reparto = { recibidos: [], sobrantes: [], sinEmbarque: [] };
  for (const [k, q] of total) {
    if (q === 0n) continue;
    const renglones = porClave.get(k);
    if (!renglones) {
      out.sinEmbarque.push({ sku: k, recibidoBase: deMillonesimas(q) });
      continue;
    }
    let falta = q;
    for (const r of renglones) {
      if (falta === 0n) break;
      const toma = falta < r.cupo ? falta : r.cupo;
      if (toma === 0n) continue;
      out.recibidos.push({ renglon: r.renglon, recibidoBase: deMillonesimas(toma) });
      falta -= toma;
    }
    if (falta > 0n) out.sobrantes.push({ sku: k, sobranteBase: deMillonesimas(falta) });
  }
  out.recibidos.sort((a, b) => a.renglon - b.renglon);
  return { ok: true, valor: out };
}

/**
 * ¿Se encola? Sólo si algo de lo recibido corresponde a un renglón del embarque. Si todo vino en cero o de claves que
 * el embarque no trae, no hay nada que escribir en Kepler, y la bandeja (que exige al menos un renglón) lo rechazaría
 * en la misma transacción que cierra el vale: el servicio no encola y el vale cierra igual.
 */
export function seEncola(reparto: Reparto): Resolucion<Reparto> {
  if (!reparto.recibidos.length) {
    return { ok: false, motivo: 'Nada de lo recibido corresponde a un renglón del embarque: no hay nada que escribir en Kepler' };
  }
  return { ok: true, valor: reparto };
}

// ── 2. Qué toma la pasada y qué paso sigue ──────────────────────────────────────────────────────────────────

/** Un renglón de la bandeja, como lo lee el servicio. */
export interface FilaRecepcionKepler {
  id: string;
  status: EstadoRecepcionKepler;
  attempts: number;
  /** ISO. */
  updated_at: string;
  /** ISO: cuándo se cerró el vale (el orden de la pasada). */
  closed_at: string;
  /** La foto del pendiente en el origen, tomada antes de la alta (`leerFoto`); `null` mientras no se toma. */
  pending_snapshot: RecibidoConFoto[] | null;
  /** El folio de la `U-A-50` que escribió la Suite en el destino; `null` mientras no sale. */
  receipt_folio: string | null;
  /** ISO. */
  receipt_written_at: string | null;
  /** ISO. */
  discount_written_at: string | null;
}

const minutosEntre = (a: string, b: string): number => (Date.parse(b) - Date.parse(a)) / 60_000;

/** ¿La pasada puede (re)intentar este renglón ahora? */
export function retomable(f: Pick<FilaRecepcionKepler, 'status' | 'updated_at' | 'attempts'>, ahora: string): boolean {
  switch (f.status) {
    case 'pendiente': case 'apagado': return true;
    case 'en_duda': return f.attempts < MAX_EN_DUDA;
    case 'escribiendo': return minutosEntre(f.updated_at, ahora) > MINUTOS_ESCRIBIENDO;
    default: return false;
  }
}

/** Lo que toma la pasada, del vale cerrado más viejo al más nuevo. */
export function candidatosDeLaPasada<T extends FilaRecepcionKepler>(filas: readonly T[], ahora: string): T[] {
  return filas.filter((f) => retomable(f, ahora)).sort((a, b) => a.closed_at.localeCompare(b.closed_at) || a.id.localeCompare(b.id));
}

/**
 * El paso que sigue, en el orden de DT15:
 *   1. `foto`: el pendiente vivo del origen, sólo lectura; frena DT13 antes de escribir en el destino.
 *   2. `alta`: la `U-A-50` en el destino. Si la fila quedó `en_duda` o `escribiendo` (un intento pudo llegar sin que la
 *      Suite lo guardara), primero `buscar_alta`: se busca en Kepler la `U-A-50` de la Suite para ese embarque, y sólo
 *      si no está se escribe. Repetir la alta a ciegas daría dos recepciones.
 *   3. `descuento`: en el origen, contra la foto; repetirlo no descuenta dos veces.
 * Después de aplicar lo que deja `camposDeLaBusqueda` (fila `pendiente`), el servicio vuelve a preguntar.
 */
export function siguientePaso(
  f: Pick<FilaRecepcionKepler, 'status' | 'pending_snapshot' | 'receipt_written_at' | 'discount_written_at'>,
): 'foto' | 'buscar_alta' | 'alta' | 'descuento' | null {
  if (f.receipt_written_at) return f.discount_written_at ? null : 'descuento';
  if (!f.pending_snapshot) return 'foto';
  return f.status === 'en_duda' || f.status === 'escribiendo' ? 'buscar_alta' : 'alta';
}

// ── 3. Qué estado deja cada paso ────────────────────────────────────────────────────────────────────────────

/** Los campos que el servicio escribe en la fila. Lo que no viene, no cambia (`attempts` incluido). */
export interface CamposDelResultado {
  status: EstadoRecepcionKepler;
  note: string;
  attempts?: number;
  pending_snapshot?: RecibidoConFoto[];
  receipt_folio?: string;
  receipt_written_at?: string;
  discount_written_at?: string;
  discount_state?: 'R' | 'F';
}

type Rechazo = { estado: 'rechazado'; motivo: string; reintentable: boolean };

/** Reintenta lo pasajero hasta `MAX_INTENTOS`; lo demás, a una persona. */
function rechazo(queEs: string, res: Rechazo, intento: number): CamposDelResultado {
  if (res.reintentable && intento < MAX_INTENTOS) {
    return { status: 'pendiente', attempts: intento, note: `${queEs}: ${res.motivo} (intento ${intento} de ${MAX_INTENTOS}: se reintenta en la siguiente pasada)` };
  }
  return { status: 'rechazado', attempts: intento, note: `${queEs}: ${res.motivo}` };
}

/** Lo que deja la foto (`leerFoto`). DT13, embarque cerrado, cancelado u otro destino no son pasajeros. */
export function camposDeLaFoto(
  res: { estado: 'tomada'; foto: RecibidoConFoto[] } | Rechazo, intento: number,
): CamposDelResultado {
  if (res.estado === 'rechazado') return rechazo('la foto del embarque en el origen', res, intento);
  if (!res.foto.length) return { status: 'rechazado', attempts: intento, note: 'la foto del embarque en el origen salió vacía: no hay nada que escribir' };
  return { status: 'pendiente', attempts: 0, pending_snapshot: res.foto, note: 'Pendiente del embarque leído en el origen; sigue la recepción en el destino' };
}

/**
 * Lo que deja `buscar_alta`: el folio de la `U-A-50` de la Suite para ese embarque si está en el destino (un intento
 * anterior llegó), `undefined` si no está (la fila vuelve a `pendiente` y sigue la alta) o `null` si Kepler no contestó.
 */
export function camposDeLaBusqueda(folio: string | undefined | null, intento: number, ahora: string): CamposDelResultado {
  if (folio === null) return { status: 'en_duda', attempts: intento, note: 'No se pudo preguntar al destino si un intento anterior de la recepción llegó: se vuelve a preguntar en la siguiente pasada' };
  if (folio === undefined) return { status: 'pendiente', note: 'El destino no tiene una recepción de la Suite para este embarque: se escribe' };
  if (!/^\d{7}$/.test(folio)) return { status: 'en_duda', attempts: intento, note: `El destino tiene una recepción de la Suite con un folio inválido (${folio}): lo ve una persona` };
  return { status: 'pendiente', attempts: 0, receipt_folio: folio, receipt_written_at: ahora, note: `Un intento anterior sí llegó: UA50-${folio}; falta descontar el embarque en el origen` };
}

/** Lo que devuelve una de las dos escrituras. */
export type ResultadoEscritura =
  | { estado: 'escrito'; folio?: string; estadoEmbarque?: 'R' | 'F'; yaAplicado?: boolean }
  | { estado: 'apagado'; motivo: string }
  | Rechazo;

/**
 * El estado que deja un intento de `paso`. `enKepler`, sólo en la alta: lo que se encontró al preguntar después de un
 * rechazo —el folio de la `U-A-50` de la Suite para ese embarque (un intento anterior llegó), `undefined` si no está,
 * `null` si Kepler no contestó—. El descuento no lo necesita: repetirlo contra la foto dice solo si ya salió.
 * Cada escritura tiene sus `MAX_INTENTOS`: la alta escrita devuelve el contador a cero.
 */
export function camposDelResultado(
  paso: 'alta' | 'descuento', res: ResultadoEscritura, intento: number, ahora: string, enKepler?: string | null,
): CamposDelResultado {
  if (res.estado === 'apagado') return { status: 'apagado', note: res.motivo };

  if (paso === 'alta') {
    const llego = res.estado === 'escrito' || typeof enKepler === 'string';
    if (llego) {
      const folio = res.estado === 'escrito' ? res.folio : (enKepler as string);
      if (!folio || !/^\d{7}$/.test(folio)) {
        return { status: 'en_duda', attempts: intento, note: `Kepler aceptó la recepción en el destino pero no devolvió un folio válido (${folio ?? 'vacío'}): se busca en la siguiente pasada` };
      }
      const previo = res.estado === 'escrito' ? '' : `: un intento anterior llegó (${res.motivo})`;
      return { status: 'pendiente', attempts: 0, receipt_folio: folio, receipt_written_at: ahora, note: `Recepción escrita en el destino, UA50-${folio}${previo}; falta descontar el embarque en el origen` };
    }
    if (enKepler === null) {
      return { status: 'en_duda', attempts: intento, note: `${res.motivo} — y Kepler no contestó si un intento anterior llegó: se busca en la siguiente pasada` };
    }
    return rechazo('la recepción en el destino', res, intento);
  }

  if (res.estado === 'escrito') {
    const estado = res.estadoEmbarque;
    return {
      status: 'escrito', attempts: intento, discount_written_at: ahora, ...(estado ? { discount_state: estado } : {}),
      note: `Embarque descontado en el origen${estado ? `, queda ${estado === 'R' ? 'con pendiente (R)' : 'cerrado (F)'}` : ''}${res.yaAplicado ? ' (ya lo había descontado un intento anterior)' : ''}`,
    };
  }
  return rechazo('el descuento en el origen', res, intento);
}
