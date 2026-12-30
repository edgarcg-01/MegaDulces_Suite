/**
 * `[LE.2.3]` — Las reglas de registro: qué asiento produce cada hecho (Fase LE, catálogo §5;
 * ADR-102). Puras: no leen la base ni el reloj. La base vuelve a validar TODO (`cashbook._post`);
 * estas reglas fallan antes y con el mismo nombre, para que un error de forma no llegue a la base.
 *
 * ── Tres decisiones, declaradas ─────────────────────────────────────────────────────────────
 *  1. Lo que la MÁQUINA hace se asienta siempre, en el momento: la bóveda del libro es igual a la
 *     máquina en todo momento (su testigo, B17). Si la contraparte no se sabe todavía —un retiro
 *     sin clasificar, un depósito sin ruta, un «Dotar» cuyo origen no está confirmado— va contra
 *     SUSPENSO, y Suspenso distinto de cero al cierre es un hallazgo (B46). Nunca se adivina.
 *  2. «Por rendir» es por RUTA, no por día: el depósito que dice «ruta 27» abona a la ruta 27 y el
 *     saldo de la ruta es lo que falta. No hay reparto por antigüedad (B19): el texto declara la
 *     ruta (`atribuirDeposito`, CG.58.6) o el depósito queda en Suspenso.
 *  3. Sin regla sólo lo que no mueve efectivo comprobable: «Fin de Día» (es una lectura del
 *     contenido, un testigo — E3), «Contenido Modificado» (sin piezas) y un «Cambio» cuya
 *     dirección nadie confirmó. Eso va a la cola de excepciones con hallazgo, no al libro.
 */
import {
  CUENTA,
  CUENTA_FIJA,
  centavos,
  centavosATexto,
  convertirMoneda,
  pesosACentavos,
  valorDePiezas,
  type ActorAsiento,
  type AsientoPropuesto,
  type CuentaPropuesta,
  type EventoLibro,
  type LineaAsiento,
  type MetaAsiento,
  type Moneda,
  type PiezasTexto,
} from '@megadulces/contracts';
import { atribuirDeposito, esVecinal } from '../caos/caos-deposito-grano';
import { efectoDeTipo } from '../caos/caos-saldo';
import { identidadDeCaos, identidadDeCobroKepler, identidadDeSemanaDeAhorro, identidadDeEnvioAlFondo, identidadDeEntregaDeAhorro, identidadDePrestamoDeCajaAhorro, identidadDeRetiroDeCajaAhorro, identidadDeEfectivoDeCajaAhorro, identidadDeCierreDeCajaAhorro, identidadDeRegresoDelFondo, identidadDeEntregaDelCierre, piezasQueEntranALaMaquina, type MovimientoCaos } from './identidad';

/** Cambia cada vez que cambie QUÉ asiento produce un hecho. Va en cada asiento (B22). */
export const REGLAS_VERSION = 'le2-2026-10-27.2';

export class ReglaInvalida extends Error {
  constructor(readonly codigo: string, mensaje: string) {
    super(mensaje);
    this.name = 'ReglaInvalida';
  }
}

export interface Propuesta {
  asiento: AsientoPropuesto;
  /** Las cuentas que el asiento toca: la API las asegura (`open_account`, idempotente) antes. */
  cuentas: CuentaPropuesta[];
}

export interface SinRegla {
  sinRegla: true;
  motivo: string;
  event_ref: string;
}

export type ResultadoRegla = Propuesta | SinRegla;

export const esSinRegla = (r: ResultadoRegla): r is SinRegla => 'sinRegla' in r;

/** Quién, cuándo y con qué petición. El reloj lo pone quien llama, nunca la regla. */
export interface Contexto {
  actor: ActorAsiento;
  valueAt: string;
  requestId?: string;
  reason?: string;
}

const fija = (code: keyof typeof CUENTA_FIJA, name: string, clase: CuentaPropuesta['class'], currency: Moneda,
  tracks: boolean, negativo: boolean, witness: string): CuentaPropuesta =>
  ({ code: CUENTA_FIJA[code], name, class: clase, currency, tracks_pieces: tracks, allows_negative: negativo, holder_kind: 'ninguno', witness });

/** Las cuentas fijas, con la MISMA forma que siembra la migración (prueba de paridad). */
export const CUENTAS_FIJAS: Readonly<Record<keyof typeof CUENTA_FIJA, CuentaPropuesta>> = {
  CAJA_MXN: fija('CAJA_MXN', 'Caja General · pesos', 'fisica', 'MXN', true, false, 'arqueo ciego'),
  CAJA_USD: fija('CAJA_USD', 'Caja General · dólares', 'fisica', 'USD', true, false, 'arqueo ciego'),
  CAJA_DOC: fija('CAJA_DOC', 'Caja General · documentos (cheques)', 'fisica', 'MXN', false, false, 'arqueo de documentos'),
  BOVEDA_CAOS: fija('BOVEDA_CAOS', 'Bóveda CAOS', 'fisica', 'MXN', true, false, 'conteo de la máquina'),
  TRANSITO_BANCO: fija('TRANSITO_BANCO', 'Valores en tránsito · banco', 'transito', 'MXN', false, false, 'estado de cuenta'),
  COBRANZA_KEPLER: fija('COBRANZA_KEPLER', 'Cobranza reconocida (Kepler)', 'contrapartida', 'MXN', false, true, 'cobranza de Kepler'),
  PUENTE_MXN: fija('PUENTE_MXN', 'Cambio de divisas · MXN', 'puente', 'MXN', false, true, 'tipo de cambio guardado'),
  PUENTE_USD: fija('PUENTE_USD', 'Cambio de divisas · USD', 'puente', 'USD', false, true, 'tipo de cambio guardado'),
  APERTURA_MXN: fija('APERTURA_MXN', 'Apertura · pesos', 'sistema', 'MXN', false, true, 'conteos de la fecha de apertura'),
  APERTURA_USD: fija('APERTURA_USD', 'Apertura · dólares', 'sistema', 'USD', false, true, 'conteos de la fecha de apertura'),
  SUSPENSO_MXN: fija('SUSPENSO_MXN', 'Suspenso · pesos', 'sistema', 'MXN', false, true, 'debe ser 0 al cierre'),
  SUSPENSO_USD: fija('SUSPENSO_USD', 'Suspenso · dólares', 'sistema', 'USD', false, true, 'debe ser 0 al cierre'),
};
const F = CUENTAS_FIJAS;

// ── Utilidades de piezas ──────────────────────────────────────────────────────────────────────

const aNumeros = (p: PiezasTexto): Record<string, number> =>
  Object.fromEntries(Object.entries(p).map(([k, v]) => [k, Number(centavos(v))]));

export function negarPiezas(p: PiezasTexto): PiezasTexto {
  return Object.fromEntries(Object.entries(p).map(([k, v]) => [k, (-centavos(v)).toString()]));
}

function piezasValidas(p: PiezasTexto | undefined, que: string): PiezasTexto {
  if (!p || Object.keys(p).length === 0) throw new ReglaInvalida('cashbook_cuenta_exige_piezas', `${que}: un importe sin piezas no es un conteo (B16)`);
  return p;
}

/** Parte unas piezas con signo mixto (un cambio) en lo que entra y lo que sale. */
function porSigno(p: PiezasTexto): { entra: PiezasTexto; sale: PiezasTexto } {
  const entra: PiezasTexto = {};
  const sale: PiezasTexto = {};
  for (const [k, v] of Object.entries(p)) (centavos(v) > 0n ? entra : sale)[k] = v;
  return { entra, sale };
}

// ── El armado: lo que la base exigirá, verificado antes ──────────────────────────────────────

/** Una línea del asiento, antes de armarla: la cuenta, el monto con signo y sus piezas. */
export type Pierna = { cuenta: CuentaPropuesta; monto: bigint; piezas?: PiezasTexto };

/**
 * ⭐ El ÚNICO armador del libro (ADR-056): cuadre por moneda, conservación de piezas y la forma
 * que la base vuelve a exigir. Una regla nueva lo usa; no escribe su propio asiento.
 */
export function armar(kind: EventoLibro, ctx: Contexto, piernas: Pierna[],
  extra: { event_ref?: string; event_version?: number; event_hash?: string; meta?: MetaAsiento } = {}): Propuesta {
  if (piernas.length < 2) throw new ReglaInvalida('cashbook_asiento_minimo', `${kind}: un asiento lleva al menos dos líneas`);
  const porMoneda = new Map<Moneda, bigint>();
  const piezasConservadas = new Map<string, bigint>();
  const todasConPiezas = piernas.every((p) => p.cuenta.tracks_pieces);
  const lines: LineaAsiento[] = piernas.map(({ cuenta, monto, piezas }) => {
    if (monto === 0n) throw new ReglaInvalida('cashbook_linea_no_cero', `${kind}: ${cuenta.code} en cero`);
    if (cuenta.tracks_pieces) {
      const p = piezasValidas(piezas, `${kind} · ${cuenta.code}`);
      const valor = valorDePiezas(aNumeros(p), cuenta.currency);
      if (valor !== monto) throw new ReglaInvalida('cashbook_piezas_no_suman', `${kind} · ${cuenta.code}: piezas ${valor} ≠ línea ${monto}`);
      for (const [k, v] of Object.entries(p)) {
        const llave = `${cuenta.currency}|${k}`;
        piezasConservadas.set(llave, (piezasConservadas.get(llave) ?? 0n) + centavos(v));
      }
    } else if (piezas && Object.keys(piezas).length > 0) {
      throw new ReglaInvalida('cashbook_cuenta_sin_desglose', `${kind}: ${cuenta.code} no lleva piezas`);
    }
    porMoneda.set(cuenta.currency, (porMoneda.get(cuenta.currency) ?? 0n) + monto);
    return { account: cuenta.code, amount_minor: centavosATexto(monto), ...(cuenta.tracks_pieces ? { pieces: piezas } : {}) };
  });
  for (const [moneda, suma] of porMoneda) {
    if (suma !== 0n) throw new ReglaInvalida('cashbook_no_cuadra', `${kind}: ${moneda} suma ${suma}`);
  }
  if (todasConPiezas) {
    for (const [llave, n] of piezasConservadas) {
      if (n !== 0n) throw new ReglaInvalida('cashbook_piezas_no_cuadran', `${kind}: ${llave} no se conserva (${n})`);
    }
  }
  const cuentas = [...new Map(piernas.map((p) => [p.cuenta.code, p.cuenta])).values()];
  const asiento: AsientoPropuesto = {
    event_kind: kind,
    rule_version: REGLAS_VERSION,
    value_at: ctx.valueAt,
    actor: ctx.actor,
    lines,
    ...(ctx.requestId ? { request_id: ctx.requestId } : {}),
    ...(ctx.reason ? { reason: ctx.reason } : {}),
    ...(extra.event_ref ? { event_ref: extra.event_ref, event_version: extra.event_version ?? 1 } : {}),
    ...(extra.event_hash ? { event_hash: extra.event_hash } : {}),
    ...(extra.meta ? { meta: extra.meta } : {}),
  };
  return { asiento, cuentas };
}

const positivo = (monto: string | bigint, que: string): bigint => {
  const c = centavos(monto);
  if (c <= 0n) throw new ReglaInvalida('cashbook_monto_invalido', `${que}: el monto es positivo (${c})`);
  return c;
};

/** El monto de unas piezas que ENTRAN (todas positivas). */
const montoDe = (p: PiezasTexto, moneda: Moneda = 'MXN'): bigint => valorDePiezas(aNumeros(p), moneda);

/**
 * `[LE · D16]` El efectivo que entra (signo +1) o sale (−1) de la caja: las piezas al cajón y la
 * morralla sin desglose a su propia cuenta física. Devuelve las piernas y el total con signo. Al
 * menos una de las dos tiene que mover dinero.
 */
function efectivoDeCaja(signo: 1n | -1n, piezas: PiezasTexto | undefined, morralla: string | undefined, que: string): { piernas: Pierna[]; total: bigint } {
  const mor = morralla === undefined || morralla === '' ? 0n : centavos(morralla);
  if (mor < 0n) throw new ReglaInvalida('cashbook_monto_invalido', `${que}: la morralla es un importe, no negativo`);
  const hayPiezas = !!piezas && Object.keys(piezas).length > 0;
  if (!hayPiezas && mor === 0n) piezasValidas(piezas, que);
  const mp = hayPiezas ? montoDe(piezas as PiezasTexto) : 0n;
  if (mp === 0n && mor === 0n) throw new ReglaInvalida('cashbook_linea_no_cero', `${que}: el efectivo suma cero`);
  const piernas: Pierna[] = [];
  if (mp !== 0n) piernas.push({ cuenta: F.CAJA_MXN, monto: signo * mp, piezas: signo > 0n ? piezas : negarPiezas(piezas as PiezasTexto) });
  if (mor !== 0n) piernas.push({ cuenta: CUENTA.morralla(), monto: signo * mor });
  return { piernas, total: signo * (mp + mor) };
}

// ── E-01 · Kepler reconoce la cobranza de una ruta ────────────────────────────────────────────

export function cobranzaRuta(h: { ruta: string; origenRef: string; monto: string; fecha: string; version?: number }, ctx: Contexto): Propuesta {
  const m = positivo(h.monto, 'cobranza_ruta');
  const id = identidadDeCobroKepler({ origen_ref: h.origenRef, monto: h.monto, fecha: h.fecha, ruta: h.ruta });
  return armar('cobranza_ruta', ctx, [
    { cuenta: CUENTA.porRendirRuta(h.ruta), monto: m },
    { cuenta: F.COBRANZA_KEPLER, monto: -m },
  ], { ...id, event_version: h.version ?? 1, meta: { origen: 'kepler', folio: h.origenRef } });
}

// ── E-22 · [CAH.1.2] La semana de caja de ahorro, derivada del recibo ─────────────────────────

/**
 * `[CAH.1.2]` **El descuento de una persona en una semana, asentado.**
 *
 * Qué mueve: la cuenta de la persona crece y el fondo baja. Nada de efectivo cambia de manos —
 * la empresa retiene de la nómina y queda debiéndole a la caja. Es la misma forma que
 * `cobranza_ruta`: una cuenta con titular contra una contrapartida.
 *
 * El concepto decide a qué cuenta de la persona va (`[CAH.0.3]`, medido contra el CHECK de la
 * base): `056` al **ahorro** (`custodia`, nunca negativa) y `057` al **préstamo**
 * (`por_rendir`, donde positivo = debe, así que abonar lo acerca a cero).
 *
 * ⚠️ **La fecha de la semana NO es la del asiento.** Medido en `cashbook._post`: el
 * `business_date` es SIEMPRE la jornada abierta, y mandar otra falla con
 * `cashbook_jornada_cerrada`. La semana viaja en `value_at` (fecha valor), en el `event_ref`
 * y en `meta.grano`. Quien busque «la semana del 13 de junio» la encuentra por ahí, no por el día
 * en que alguien la registró.
 *
 * Quién lo registra lo decide el llamador (`ctx.actor`): por **D4** (firmada el 2026-12-11) el
 * acto es de Tesorería, o sea una persona, no un proceso anónimo.
 */
export function semanaDeCajaDeAhorro(
  h: { empleado: string; nombre: string; semana: string; concepto: string; centavos: string | bigint; documentos?: string[]; version?: number },
  ctx: Contexto,
): Propuesta {
  const m = positivo(h.centavos, 'caja_ahorro_semana');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(h.semana)) {
    throw new ReglaInvalida('cashbook_evento_invalido', `caja_ahorro_semana: «${h.semana}» no es una fecha de semana (YYYY-MM-DD)`);
  }
  if (h.concepto !== '056' && h.concepto !== '057') {
    throw new ReglaInvalida('cashbook_evento_invalido', `caja_ahorro_semana: el concepto ${h.concepto} no es de caja de ahorro (056 ahorro, 057 préstamo)`);
  }
  const cuenta = h.concepto === '056'
    ? CUENTA.cajaDeAhorro(h.empleado, h.nombre)
    : CUENTA.prestamoDeCajaDeAhorro(h.empleado, h.nombre);
  const id = identidadDeSemanaDeAhorro({ empleado: h.empleado, semana: h.semana, concepto: h.concepto, centavos: centavosATexto(m) });
  return armar('caja_ahorro_semana', ctx, [
    { cuenta, monto: m },
    { cuenta: CUENTA.fondoDeCajaAhorro(), monto: -m },
  ], {
    ...id,
    event_version: h.version ?? 1,
    meta: {
      origen: 'nomina',
      grano: `${h.empleado}|${h.semana}|${h.concepto}`,
      ...(h.documentos?.length ? { folio: h.documentos.join(',') } : {}),
    },
  });
}

// ── `[CAH.1.1b]` · El envío semanal al fondo: el único paso con testigo bancario propio ───────

/**
 * **La empresa le manda al fondo lo que retuvo.** El descuento semanal no mueve efectivo: deja a
 * `FONDO_CAJA_AHORRO` debiendo. Este asiento lo salda contra la cuenta de banco por la que el
 * dinero sale de verdad.
 *
 * Medido en prod el 2026-12-12 sobre `STDR 2169`, la cuenta que la Suite ya liga a `1020100000`:
 * **34 movimientos** en 2026, **todos de salida**, y cada concepto lleva el número de nómina
 * («NOM 2 CAJA DE AHORRO RH», «N14 CAJA DE AHORRO RRHH»). En enero los cuatro suman **$238,340.70
 * contra $238,340.70 descontados: diferencia exacta de $0.00**. Ése es el testigo de D5.
 *
 * ⛔ **Sin este asiento, `FONDO_CAJA_AHORRO` crece para siempre** y el cuadre de tres vías nunca
 * cierra: el recibo dice qué se retuvo, el libro qué se le debe a cada quien, y este paso qué
 * salió. Faltando el tercero, los otros dos no se pueden arbitrar.
 *
 * La cuenta de banco **viaja en el acto**, no es una constante del código (ley 5): quien registra
 * el envío dice de cuál salió, y el estado de cuenta de ÉSA es el testigo.
 *
 * `[CAH.1.4f]` **El envío descuenta lo que el fondo le debe a la empresa** (Edgar, 2026-12-29). El
 * fondo recibe igual todo el ahorro de la semana (`centavos`): una parte sale del banco y la otra
 * (`reembolso`) se la cobra la empresa contra `FONDO_CAJA_AHORRO_DEBE`, los préstamos que adelantó.
 * Un solo asiento: deshacer el envío deshace también el descuento. Si el descuento cubre todo, no
 * hay línea de banco ni movimiento. La deuda nunca queda negativa: la cuenta no lo admite.
 */
export function envioAlFondoDeCajaAhorro(
  h: { semana: string; cuentaBanco: string; centavos: string | bigint; referencia?: string; movimiento?: string; reembolso?: string | bigint; version?: number },
  ctx: Contexto,
): Propuesta {
  const m = positivo(h.centavos, 'envio_fondo_ahorro');
  const r = h.reembolso === undefined ? 0n : centavos(h.reembolso);
  if (r < 0n || r > m) {
    throw new ReglaInvalida('cashbook_monto_invalido', `envio_fondo_ahorro: lo que se descuenta de la deuda (${r}) no cabe en el ahorro de la semana (${m})`);
  }
  const salio = m - r;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(h.semana)) {
    throw new ReglaInvalida('cashbook_evento_invalido', `envio_fondo_ahorro: «${h.semana}» no es una fecha de semana (YYYY-MM-DD)`);
  }
  if (salio > 0n && !h.cuentaBanco?.trim()) {
    throw new ReglaInvalida('cashbook_evento_invalido', 'envio_fondo_ahorro: el envío no dice de qué cuenta de banco salió, y sin eso no tiene testigo');
  }
  if (salio > 0n && r > 0n && !h.movimiento) {
    throw new ReglaInvalida('cashbook_evento_invalido', 'envio_fondo_ahorro: un envío con descuento dice qué salida del banco fue, y sin eso no tiene testigo');
  }
  const id = identidadDeEnvioAlFondo({
    semana: h.semana, centavos: centavosATexto(m), ...(h.movimiento ? { movimiento: h.movimiento } : {}),
    ...(r > 0n ? { reembolso: centavosATexto(r) } : {}),
  });
  return armar('envio_fondo_ahorro', ctx, [
    { cuenta: CUENTA.fondoDeCajaAhorro(), monto: m },
    ...(salio > 0n ? [{ cuenta: CUENTA.banco(h.cuentaBanco), monto: -salio }] : []),
    ...(r > 0n ? [{ cuenta: CUENTA.deudaDelFondoDeCajaAhorro(), monto: -r }] : []),
  ], {
    ...id,
    event_version: h.version ?? 1,
    meta: {
      origen: salio > 0n ? 'banco' : 'reembolso', grano: `${h.semana}|${salio > 0n ? h.cuentaBanco : CUENTA.deudaDelFondoDeCajaAhorro().code}`,
      ...(r > 0n ? { reembolso: centavosATexto(r) } : {}),
      ...(h.referencia ? { folio: h.referencia } : {}),
      // `[CAH.1.1b]` R1 · el movimiento del estado de cuenta que lo atestigua: una salida del banco
      // se une a UNA sola semana, y quien lo verifica lo busca por aquí.
      ...(h.movimiento ? { movimiento: h.movimiento } : {}),
    },
  });
}

// ── `[CAH.1.1c]` · La entrega a quien se da de baja: SIN testigo nuestro, y se declara ────────

/**
 * **La persona deja de tener saldo en la caja.**
 *
 * ⛔⛔ Lo que este asiento **no** prueba: que el dinero le llegó. Medido el 2026-12-12, la entrega
 * la hace **el fondo**, con dinero que ya salió de Mega Dulces por el envío semanal; no pasa por
 * ninguna cuenta nuestra y **ningún estado de cuenta nuestro la atestigua**. Por eso este asiento
 * registra el hecho contable —la custodia se vacía y el fondo deja de deberle— y quien lo muestre
 * tiene que decir, con todas sus letras, que el pago lo confirma el fondo y no la Suite.
 *
 * El importe es **lo que el libro tiene asentado**, no lo que el recibo descontó en nueve años.
 * Hoy el libro tiene 0 asientos de caja de ahorro: a quien lleva ocho años ahorrando, esto le
 * entregaría cero — y decirlo es correcto, inventar la cifra del recibo no lo sería.
 *
 * ⛔ El préstamo **no se toca acá**. `PRESTAMO_AHORRO:` admite negativo y el acto que lo otorga
 * (`[CAH.1.4]`) todavía no existe, así que el signo de una deuda viva **no está medido**. Quien
 * decide la baja frena si esa cuenta tiene saldo; esta regla no adivina qué hacer con él.
 */
export function entregaDeCajaDeAhorro(
  h: { empleado: string; nombre: string; fecha: string; centavos: string | bigint; version?: number },
  ctx: Contexto,
): Propuesta {
  const m = positivo(h.centavos, 'entrega_caja_ahorro');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(h.fecha)) {
    throw new ReglaInvalida('cashbook_evento_invalido', `entrega_caja_ahorro: «${h.fecha}» no es una fecha (YYYY-MM-DD)`);
  }
  const id = identidadDeEntregaDeAhorro({ empleado: h.empleado, fecha: h.fecha, centavos: centavosATexto(m) });
  return armar('entrega_caja_ahorro', ctx, [
    { cuenta: CUENTA.cajaDeAhorro(h.empleado, h.nombre), monto: -m },
    { cuenta: CUENTA.fondoDeCajaAhorro(), monto: m },
  ], {
    ...id,
    event_version: h.version ?? 1,
    meta: { origen: 'baja', grano: `${h.empleado}|${h.fecha}` },
  });
}
// ── `[CAH.1.4c]` · La entrega de un préstamo: la empresa adelanta y el fondo le queda debiendo ──

/**
 * **La empresa transfiere el préstamo desde su cuenta, y el fondo le queda debiendo ese importe**
 * (Edgar, 2026-12-28). Sale del banco (negativo, como en `envioAlFondoDeCajaAhorro`) y entra a lo que
 * el fondo debe a la empresa (positivo = debe).
 *
 * ⛔ Lo que este asiento **no** toca: las cuentas de la persona. `PRESTAMO_AHORRO:` acumula lo que el
 * recibo RETUVO por el concepto `057` (`semanaDeCajaDeAhorro`); meterle el importe prestado
 * mezclaría lo prestado con lo abonado. Cuánto debe cada persona lo lleva su préstamo
 * (`hr.savings_loans`), que es el documento.
 *
 * El movimiento del estado de cuenta se liga después (opción A, 2026-12-27) y vive en el préstamo:
 * un asiento no se edita, y esperar la descarga para asentar dejaría al fondo prestando dos veces.
 */
export function prestamoDeCajaDeAhorro(
  h: { folio: string; empleado: string; cuentaBanco: string; centavos: string | bigint; referencia: string },
  ctx: Contexto,
): Propuesta {
  const m = positivo(h.centavos, 'prestamo_caja_ahorro');
  if (!h.folio?.trim()) throw new ReglaInvalida('cashbook_evento_invalido', 'prestamo_caja_ahorro: sin folio no hay préstamo');
  if (!h.cuentaBanco?.trim()) {
    throw new ReglaInvalida('cashbook_evento_invalido', 'prestamo_caja_ahorro: la entrega no dice de qué cuenta de la empresa salió, y sin eso no tiene testigo');
  }
  if (!h.referencia?.trim()) {
    throw new ReglaInvalida('cashbook_evento_invalido', 'prestamo_caja_ahorro: la transferencia no trae su referencia del banco');
  }
  const id = identidadDePrestamoDeCajaAhorro({ folio: h.folio, cuentaBanco: h.cuentaBanco, centavos: centavosATexto(m) });
  return armar('prestamo_caja_ahorro', ctx, [
    { cuenta: CUENTA.deudaDelFondoDeCajaAhorro(), monto: m },
    { cuenta: CUENTA.banco(h.cuentaBanco), monto: -m },
  ], {
    ...id,
    event_version: 1,
    meta: { origen: 'prestamo', grano: h.folio, folio: h.referencia, empleado: h.empleado },
  });
}

// ── `[CAH.1.4e]` · La caja de efectivo de la caja de ahorro: aparte de Caja General ─────────────

/**
 * `[CAH.1.1c]` **La liquidación de quien se da de baja** (Edgar, 2026-12-29), en UN asiento:
 *
 * - lo que se cobró de su ahorro para su préstamo: sale de `AHORRO:` y entra a `PRESTAMO_AHORRO:`
 *   como un abono más (no mueve dinero: su ahorro paga su deuda);
 * - lo que se le transfiere: sale de `AHORRO:` contra el fondo (como `entregaDeCajaDeAhorro`), y el
 *   dinero sale de la cuenta de la EMPRESA, así que el fondo le queda debiendo ese importe (como
 *   `prestamoDeCajaDeAhorro`), y se descuenta del siguiente envío.
 *
 * Sin intereses: quien sale antes del cierre recibe sólo lo ahorrado. Lo que su ahorro no alcanzó a
 * cubrir NO se asienta aquí: lo descuenta Nóminas del finiquito (y, si no alcanza, al aval), y llega
 * por el recibo como cualquier abono.
 */
export function retiroDeCajaDeAhorro(
  h: {
    folio: string; empleado: string; nombre: string;
    compensado: string | bigint; entregado: string | bigint;
    cuentaBanco?: string; referencia?: string;
    /** `[CAH.1.7]` En efectivo: lo que sale de la caja de la caja de ahorro, contado por pieza (en lugar del banco). */
    efectivo?: PiezasTexto;
  },
  ctx: Contexto,
): Propuesta {
  const c = centavos(h.compensado);
  const e = centavos(h.entregado);
  if (c < 0n || e < 0n) throw new ReglaInvalida('cashbook_monto_invalido', 'retiro_caja_ahorro: lo cobrado y lo entregado no pueden ser negativos');
  if (c + e === 0n) throw new ReglaInvalida('cashbook_monto_invalido', 'retiro_caja_ahorro: sin ahorro no hay nada que asentar');
  if (!h.folio?.trim()) throw new ReglaInvalida('cashbook_evento_invalido', 'retiro_caja_ahorro: sin folio no hay baja');
  const salida = salidaDeLaEntrega('retiro_caja_ahorro', e, h);
  const lineas: Pierna[] = [
    { cuenta: CUENTA.cajaDeAhorro(h.empleado, h.nombre), monto: -(c + e) },
  ];
  if (c > 0n) lineas.push({ cuenta: CUENTA.prestamoDeCajaDeAhorro(h.empleado, h.nombre), monto: c });
  if (salida) {
    lineas.push(
      { cuenta: CUENTA.fondoDeCajaAhorro(), monto: e },
      salida.pierna,
      { cuenta: CUENTA.deudaDelFondoDeCajaAhorro(), monto: e },
    );
  }
  const id = identidadDeRetiroDeCajaAhorro({
    folio: h.folio, cuentaBanco: salida?.cuenta ?? '', compensado: centavosATexto(c), entregado: centavosATexto(e),
  });
  return armar('retiro_caja_ahorro', ctx, lineas, {
    ...id,
    event_version: 1,
    meta: { origen: 'baja', grano: h.folio, ...(salida ? { folio: salida.folio } : {}), empleado: h.empleado, compensado: centavosATexto(c), entregado: centavosATexto(e) },
  });
}

/**
 * `[CAH.1.7]` **De dónde sale lo que se le entrega a un socio** al darse de baja o en el cierre: del banco
 * de la empresa (transferencia, con su cuenta y su referencia) o de la caja de la caja de ahorro (efectivo,
 * contado por pieza, que tiene que sumar exactamente lo entregado). `null` si no se entrega dinero.
 */
function salidaDeLaEntrega(
  kind: string, e: bigint, h: { cuentaBanco?: string; referencia?: string; efectivo?: PiezasTexto },
): { pierna: Pierna; cuenta: string; folio: string } | null {
  if (e === 0n) {
    if (h.efectivo && Object.keys(h.efectivo).length) throw new ReglaInvalida('cashbook_evento_invalido', `${kind}: no se entrega dinero, y sin dinero no salen piezas`);
    return null;
  }
  if (h.efectivo) {
    if (h.cuentaBanco?.trim() || h.referencia?.trim()) {
      throw new ReglaInvalida('cashbook_evento_invalido', `${kind}: se entrega en efectivo o por transferencia, no por los dos`);
    }
    const piezas = piezasValidas(h.efectivo, kind);
    for (const v of Object.values(piezas)) {
      if (centavos(v) < 0n) throw new ReglaInvalida('cashbook_monto_invalido', `${kind}: se cuentan piezas, no negativas`);
    }
    const contado = montoDe(piezas);
    if (contado !== e) throw new ReglaInvalida('cashbook_piezas_no_suman', `${kind}: lo contado (${contado}) no es lo que se entrega (${e})`);
    const caja = CUENTA.efectivoDeCajaAhorro();
    return { pierna: { cuenta: caja, monto: -e, piezas: negarPiezas(piezas) }, cuenta: caja.code, folio: 'efectivo' };
  }
  if (!h.cuentaBanco?.trim()) {
    throw new ReglaInvalida('cashbook_evento_invalido', `${kind}: la entrega no dice de qué cuenta de la empresa salió, y sin eso no tiene testigo`);
  }
  if (!h.referencia?.trim()) throw new ReglaInvalida('cashbook_evento_invalido', `${kind}: la transferencia no trae su referencia del banco`);
  return { pierna: { cuenta: CUENTA.banco(h.cuentaBanco), monto: -e }, cuenta: h.cuentaBanco, folio: h.referencia };
}

// ── `[CAH.1.5]` · El cierre del ciclo: reparto, regreso del fondo y entrega ─────────────────────

/**
 * `[CAH.1.5]` **El rendimiento del ciclo entra a la cuenta de cada socio** (Edgar, 2026-12-29: lo
 * que se reparte lo manda el banco del fondo). Su parte sube su `AHORRO:` y el fondo, que es el espejo
 * de todas las personas, baja lo mismo: la suma cero del libro sigue valiendo sin excepción.
 *
 * Un solo asiento por ciclo, con una línea por socio que recibe algo. Las partes las calcula
 * `calcularCierre` (residuo mayor, al centavo); aquí sólo se exige que no haya negativos ni repetidos.
 */
export function cierreDeCajaDeAhorro(
  h: { folio: string; partes: readonly { empleado: string; nombre: string; parte: string | bigint }[] }, ctx: Contexto,
): Propuesta {
  if (!h.folio?.trim()) throw new ReglaInvalida('cashbook_evento_invalido', 'cierre_caja_ahorro: sin folio no hay cierre');
  const vistos = new Set<string>();
  const lineas: Pierna[] = [];
  let total = 0n;
  for (const p of h.partes) {
    if (vistos.has(p.empleado)) throw new ReglaInvalida('cashbook_evento_invalido', `cierre_caja_ahorro: ${p.empleado} viene dos veces`);
    vistos.add(p.empleado);
    const m = centavos(p.parte);
    if (m < 0n) throw new ReglaInvalida('cashbook_monto_invalido', `cierre_caja_ahorro: la parte de ${p.empleado} es negativa`);
    if (m === 0n) continue;
    total += m;
    lineas.push({ cuenta: CUENTA.cajaDeAhorro(p.empleado, p.nombre), monto: m });
  }
  if (total === 0n) throw new ReglaInvalida('cashbook_monto_invalido', 'cierre_caja_ahorro: no hay rendimiento que asentar');
  lineas.push({ cuenta: CUENTA.fondoDeCajaAhorro(), monto: -total });
  const partes = [...h.partes].filter((p) => centavos(p.parte) > 0n)
    .map((p) => `${p.empleado}=${centavosATexto(centavos(p.parte))}`).sort().join(',');
  return armar('cierre_caja_ahorro', ctx, lineas, {
    ...identidadDeCierreDeCajaAhorro({ folio: h.folio, partes }),
    event_version: 1,
    meta: { origen: 'cierre', grano: h.folio, repartido: centavosATexto(total) },
  });
}

/**
 * `[CAH.1.5]` **El fondo regresa a la cuenta de la empresa lo que hay que entregar** (Edgar, 2026-12-29),
 * en UNA transferencia que nuestro estado de cuenta atestigua. Con ella el fondo también le paga lo
 * que le debía por préstamos y bajas adelantados (`FONDO_CAJA_AHORRO_DEBE` baja a cero), y el resto
 * queda como dinero del fondo en manos de la empresa (`FONDO_CAJA_AHORRO_REGRESO`), que cada entrega va
 * gastando. El fondo (el espejo de las personas) no se toca: no cambió lo que se le debe a nadie.
 */
export function regresoDelFondoDeCajaAhorro(
  h: { folio: string; cuentaBanco: string; centavos: string | bigint; deuda: string | bigint; referencia: string }, ctx: Contexto,
): Propuesta {
  const m = centavos(h.centavos);
  const d = centavos(h.deuda);
  if (m < 0n || d < 0n) throw new ReglaInvalida('cashbook_monto_invalido', `regreso_fondo_ahorro: lo que regresa (${m}) y lo que el fondo debe (${d}) no pueden ser negativos`);
  if (m + d === 0n) throw new ReglaInvalida('cashbook_monto_invalido', 'regreso_fondo_ahorro: sin regreso ni deuda no hay nada que asentar');
  if (!h.folio?.trim()) throw new ReglaInvalida('cashbook_evento_invalido', 'regreso_fondo_ahorro: sin folio no hay cierre');
  if (m > 0n && !h.cuentaBanco?.trim()) throw new ReglaInvalida('cashbook_evento_invalido', 'regreso_fondo_ahorro: no dice a qué cuenta de la empresa llegó, y sin eso no tiene testigo');
  if (m > 0n && !h.referencia?.trim()) throw new ReglaInvalida('cashbook_evento_invalido', 'regreso_fondo_ahorro: la transferencia no trae su referencia del banco');
  // Lo que el fondo debe se salda completo. Si la empresa le retuvo más de lo que hay que entregar, el
  // fondo regresa MENOS que su deuda: la diferencia la cubre lo retenido, y REGRESO queda a favor del fondo
  // hasta que las entregas la consuman.
  const lineas: Pierna[] = [];
  if (m > 0n) lineas.push({ cuenta: CUENTA.banco(h.cuentaBanco), monto: m });
  if (d > 0n) lineas.push({ cuenta: CUENTA.deudaDelFondoDeCajaAhorro(), monto: -d });
  if (m !== d) lineas.push({ cuenta: CUENTA.regresoDelFondoDeCajaAhorro(), monto: -(m - d) });
  return armar('regreso_fondo_ahorro', ctx, lineas, {
    ...identidadDeRegresoDelFondo({ folio: h.folio, cuentaBanco: h.cuentaBanco, centavos: centavosATexto(m), deuda: centavosATexto(d) }),
    event_version: 1,
    meta: { origen: 'cierre', grano: h.folio, folio: h.referencia.trim(), deuda: centavosATexto(d) },
  });
}

/**
 * `[CAH.1.5]` **Lo que se le entrega a un socio en el cierre**, como la baja pero sin deuda del fondo
 * con la empresa: el dinero ya lo regresó el fondo. Lo que se cobra de su cuenta para su préstamo pasa a
 * `PRESTAMO_AHORRO:`; lo que se le transfiere sale del banco de la empresa y gasta lo que el fondo regresó.
 */
export function entregaDelCierreDeCajaDeAhorro(
  h: {
    folio: string; empleado: string; nombre: string; compensado: string | bigint; entregado: string | bigint; cuentaBanco?: string; referencia?: string;
    /** `[CAH.1.7]` En efectivo: lo que sale de la caja de la caja de ahorro, contado por pieza (en lugar del banco). */
    efectivo?: PiezasTexto;
  },
  ctx: Contexto,
): Propuesta {
  const c = centavos(h.compensado);
  const e = centavos(h.entregado);
  if (c < 0n || e < 0n) throw new ReglaInvalida('cashbook_monto_invalido', 'entrega_cierre_ahorro: lo cobrado y lo entregado no pueden ser negativos');
  if (c + e === 0n) throw new ReglaInvalida('cashbook_monto_invalido', 'entrega_cierre_ahorro: sin ahorro no hay nada que asentar');
  if (!h.folio?.trim()) throw new ReglaInvalida('cashbook_evento_invalido', 'entrega_cierre_ahorro: sin folio no hay cierre');
  const salida = salidaDeLaEntrega('entrega_cierre_ahorro', e, h);
  const lineas: Pierna[] = [{ cuenta: CUENTA.cajaDeAhorro(h.empleado, h.nombre), monto: -(c + e) }];
  if (c > 0n) lineas.push({ cuenta: CUENTA.prestamoDeCajaDeAhorro(h.empleado, h.nombre), monto: c });
  if (salida) {
    lineas.push(
      { cuenta: CUENTA.fondoDeCajaAhorro(), monto: e },
      salida.pierna,
      { cuenta: CUENTA.regresoDelFondoDeCajaAhorro(), monto: e },
    );
  }
  return armar('entrega_cierre_ahorro', ctx, lineas, {
    ...identidadDeEntregaDelCierre({
      folio: h.folio, empleado: h.empleado, cuentaBanco: salida?.cuenta ?? '', compensado: centavosATexto(c), entregado: centavosATexto(e),
    }),
    event_version: 1,
    meta: {
      origen: 'cierre', grano: `${h.folio}|${h.empleado}`, ...(salida ? { folio: salida.folio } : {}),
      empleado: h.empleado, compensado: centavosATexto(c), entregado: centavosATexto(e),
    },
  });
}

const CLAVE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * `[CAH.1.7]` Lo que no es un préstamo y también se entrega en efectivo: una baja (`baja:<folio>`) o lo de un
 * socio en el cierre (`cierre:<folio>|<empleado>`), con el importe que cubre el cheque. A diferencia del
 * préstamo, su importe no vive fijo en otra tabla hasta entregarse, así que el cheque lo guarda.
 */
export type LiquidacionEnEfectivo = { clave: string; centavos: string | bigint };

const CLAVE_DE_LIQUIDACION = /^(baja:[^,=|]+|cierre:[^,=|]+\|[^,=|]+)$/;

function liquidacionesDelMeta(kind: string, xs: readonly LiquidacionEnEfectivo[] | undefined): string | null {
  if (!xs?.length) return null;
  const vistas = new Set<string>();
  const partes = xs.map((x) => {
    const clave = String(x.clave ?? '').trim();
    if (!CLAVE_DE_LIQUIDACION.test(clave)) throw new ReglaInvalida('cashbook_evento_invalido', `${kind}: «${clave}» no es una baja ni un cierre`);
    if (vistas.has(clave)) throw new ReglaInvalida('cashbook_evento_invalido', `${kind}: ${clave} viene dos veces`);
    vistas.add(clave);
    const m = centavos(x.centavos);
    if (m <= 0n) throw new ReglaInvalida('cashbook_monto_invalido', `${kind}: lo de ${clave} no es positivo`);
    return `${clave}=${centavosATexto(m)}`;
  });
  return partes.sort().join(',');
}

function efectivoPorBanco(
  acto: 'fondeo' | 'devolucion',
  h: { clave: string; cuentaBanco: string; referencia: string; piezas: PiezasTexto; folios?: string[]; liquidaciones?: readonly LiquidacionEnEfectivo[] },
  ctx: Contexto,
): Propuesta {
  const kind = acto === 'fondeo' ? 'fondeo_caja_ahorro' : 'devolucion_caja_ahorro';
  if (!CLAVE_UUID.test(h.clave ?? '')) throw new ReglaInvalida('cashbook_evento_invalido', `${kind}: la llave del acto es un uuid`);
  if (!h.cuentaBanco?.trim()) throw new ReglaInvalida('cashbook_evento_invalido', `${kind}: no dice de qué cuenta de la empresa, y sin eso no tiene testigo`);
  if (!h.referencia?.trim()) {
    throw new ReglaInvalida('cashbook_evento_invalido', acto === 'fondeo'
      ? `${kind}: el cheque no trae su número` : `${kind}: el depósito no trae su ficha`);
  }
  const piezas = piezasValidas(h.piezas, kind);
  for (const v of Object.values(piezas)) {
    if (centavos(v) < 0n) throw new ReglaInvalida('cashbook_monto_invalido', `${kind}: se cuentan piezas, no negativas`);
  }
  const m = montoDe(piezas);
  if (m <= 0n) throw new ReglaInvalida('cashbook_monto_invalido', `${kind}: el efectivo suma cero`);
  const signo = acto === 'fondeo' ? 1n : -1n;
  const liquidaciones = liquidacionesDelMeta(kind, h.liquidaciones);
  const id = identidadDeEfectivoDeCajaAhorro({ acto, clave: h.clave, cuentaBanco: h.cuentaBanco, referencia: h.referencia.trim(), piezas });
  return armar(kind, ctx, [
    { cuenta: CUENTA.efectivoDeCajaAhorro(), monto: signo * m, piezas: signo > 0n ? piezas : negarPiezas(piezas) },
    { cuenta: CUENTA.banco(h.cuentaBanco), monto: -signo * m },
  ], {
    ...id,
    event_version: 1,
    meta: {
      origen: acto, grano: h.clave, folio: h.referencia.trim(),
      ...(h.folios?.length ? { prestamos: [...h.folios].sort().join(',') } : {}),
      ...(liquidaciones ? { liquidaciones } : {}),
    },
  });
}

/**
 * **Tesorería cobra un cheque de la cuenta de la empresa y el efectivo entra a la caja de la caja de
 * ahorro** (Edgar, 2026-12-28: sin fondo fijo, sólo por préstamos ya autorizados). Sale del banco y
 * entra a la caja, contado por pieza. El fondo todavía no debe nada: lo debe cuando el efectivo se
 * le entrega a la persona (`prestamoEnEfectivoDeCajaDeAhorro`); lo que no se entrega regresa al banco.
 */
export function fondeoDeCajaDeAhorro(
  h: { clave: string; cuentaBanco: string; referencia: string; piezas: PiezasTexto; folios: string[]; liquidaciones?: readonly LiquidacionEnEfectivo[] }, ctx: Contexto,
): Propuesta {
  if (!h.folios?.length && !h.liquidaciones?.length) {
    throw new ReglaInvalida('cashbook_evento_invalido', 'fondeo_caja_ahorro: se cobra un cheque sólo por préstamos autorizados, bajas o cierres por entregar');
  }
  return efectivoPorBanco('fondeo', h, ctx);
}

/**
 * **Lo que no se entregó regresa al banco**, contado por pieza y diciendo de qué préstamos es: la caja
 * cierra el día en cero.
 */
export function devolucionDeCajaDeAhorro(
  h: { clave: string; cuentaBanco: string; referencia: string; piezas: PiezasTexto; folios: string[]; liquidaciones?: readonly LiquidacionEnEfectivo[] }, ctx: Contexto,
): Propuesta {
  if (!h.folios?.length && !h.liquidaciones?.length) {
    throw new ReglaInvalida('cashbook_evento_invalido', 'devolucion_caja_ahorro: dice de qué préstamos, bajas o cierres es el efectivo que regresa');
  }
  return efectivoPorBanco('devolucion', h, ctx);
}

/**
 * **El préstamo se entrega en efectivo desde la caja de la caja de ahorro**: sale de la caja, contado
 * por pieza, y el fondo le queda debiendo ese importe a la empresa, igual que por transferencia. La
 * llave es la MISMA (`cah:prestamo:<folio>`): un préstamo no puede salir dos veces, ni por los dos medios.
 * Las piezas tienen que sumar exactamente el importe del préstamo.
 */
export function prestamoEnEfectivoDeCajaDeAhorro(
  h: { folio: string; empleado: string; centavos: string | bigint; piezas: PiezasTexto }, ctx: Contexto,
): Propuesta {
  const m = positivo(h.centavos, 'prestamo_caja_ahorro');
  if (!h.folio?.trim()) throw new ReglaInvalida('cashbook_evento_invalido', 'prestamo_caja_ahorro: sin folio no hay préstamo');
  const piezas = piezasValidas(h.piezas, 'prestamo_caja_ahorro');
  for (const v of Object.values(piezas)) {
    if (centavos(v) < 0n) throw new ReglaInvalida('cashbook_monto_invalido', 'prestamo_caja_ahorro: se cuentan piezas, no negativas');
  }
  const contado = montoDe(piezas);
  if (contado !== m) {
    throw new ReglaInvalida('cashbook_piezas_no_suman', `prestamo_caja_ahorro: lo contado (${contado}) no es el importe del préstamo (${m})`);
  }
  const caja = CUENTA.efectivoDeCajaAhorro();
  const id = identidadDePrestamoDeCajaAhorro({ folio: h.folio, cuentaBanco: caja.code, centavos: centavosATexto(m) });
  return armar('prestamo_caja_ahorro', ctx, [
    { cuenta: CUENTA.deudaDelFondoDeCajaAhorro(), monto: m },
    { cuenta: caja, monto: -m, piezas: negarPiezas(piezas) },
  ], {
    ...id,
    event_version: 1,
    meta: { origen: 'prestamo', grano: h.folio, folio: 'efectivo', empleado: h.empleado },
  });
}

// ── E-02, E-07, E-08, E-13, E-14, E-15, E-17 · Lo que hace la máquina ─────────────────────────

/** Qué dijo una PERSONA de un movimiento de la máquina. Sin esto, la contraparte es Suspenso. */
export type ClasificacionCaos =
  | { tipo: 'cajon' }
  | { tipo: 'custodia'; empleado: string; nombre: string }
  | { tipo: 'banco' }
  /** `[LE.2.9]` El retiro paga un documento de Kepler (X-D-26): sale de la bóveda directo al egreso. */
  | { tipo: 'pago'; concepto: string; documento: string };

export function movimientoCaos(m: MovimientoCaos, ctx: Contexto, clasificacion?: ClasificacionCaos): ResultadoRegla {
  const id = identidadDeCaos(m);
  const efecto = efectoDeTipo(m.type_id);
  const piezas = piezasQueEntranALaMaquina(m);
  if (!piezas) return { sinRegla: true, motivo: `${m.type_label}: ${efecto.motivo}`, event_ref: id.event_ref };
  const neto = valorDePiezas(aNumeros(piezas), 'MXN');
  const total = pesosACentavos(String(m.total));
  if (neto !== total * BigInt(efecto.signo || 1) && m.type_id !== 7) {
    return { sinRegla: true, motivo: `${m.type_label}: el total (${total}) no coincide con su desglose (${neto})`, event_ref: id.event_ref };
  }
  const extra = { ...id, meta: { origen: 'caos', motivo: m.type_label } as MetaAsiento };

  if (m.type_id === 7) {
    // La máquina recibe billetes grandes y entrega chicos (dirección probada en LE.3.4). Quién
    // estuvo del otro lado lo dice una persona (el cajón); mientras no lo diga, Suspenso.
    const { entra, sale } = porSigno(piezas);
    if (!Object.keys(entra).length || !Object.keys(sale).length) {
      return { sinRegla: true, motivo: `${m.type_label}: un cambio sin una de sus dos mitades`, event_ref: id.event_ref };
    }
    const vEntra = montoDe(entra);
    const vSale = -montoDe(sale);
    const otro = clasificacion?.tipo === 'cajon' ? F.CAJA_MXN : F.SUSPENSO_MXN;
    const piezasDelOtro = (p: PiezasTexto) => (otro.tracks_pieces ? { piezas: negarPiezas(p) } : {});
    return armar('cambio', ctx, [
      { cuenta: F.BOVEDA_CAOS, monto: vEntra, piezas: entra },
      { cuenta: otro, monto: -vEntra, ...piezasDelOtro(entra) },
      { cuenta: F.BOVEDA_CAOS, monto: -vSale, piezas: sale },
      { cuenta: otro, monto: vSale, ...piezasDelOtro(sale) },
    ], otro === F.SUSPENSO_MXN ? { ...extra, meta: { ...extra.meta, motivo: 'cambio: falta quién estuvo del otro lado' } } : extra);
  }

  // La pierna de la máquina: entra (+) o sale (−) con sus piezas.
  const maquina: Pierna = { cuenta: F.BOVEDA_CAOS, monto: neto, piezas };
  const espejo = (cuenta: CuentaPropuesta): Pierna =>
    ({ cuenta, monto: -neto, ...(cuenta.tracks_pieces ? { piezas: negarPiezas(piezas) } : {}) });

  if (m.type_id === 0) {
    if (clasificacion?.tipo === 'cajon') return armar('deposito_caja_caos', ctx, [maquina, espejo(F.CAJA_MXN)], extra);
    if (clasificacion?.tipo === 'custodia') {
      return armar('regreso_custodia', ctx, [maquina, espejo(CUENTA.custodia(clasificacion.empleado, clasificacion.nombre))], extra);
    }
    if (esVecinal(m.ref)) return armar('deposito_caos', ctx, [maquina, espejo(CUENTA.porRendirVecinal())], { ...extra, meta: { ...extra.meta, grano: 'vecinal' } });
    const a = atribuirDeposito(m.ref, m.occurred_at);
    if ((a.grano === 'ruta' || a.grano === 'ruta_dia') && a.ruta) {
      return armar('deposito_caos', ctx, [maquina, espejo(CUENTA.porRendirRuta(a.ruta))], { ...extra, meta: { ...extra.meta, grano: a.grano } });
    }
    // D15 (PM, 2026-10-27): la plaza sin ruta abona a la plaza, no a Suspenso ni a una ruta elegida.
    if (a.grano === 'plaza' && a.plaza) {
      return armar('deposito_caos', ctx, [maquina, espejo(CUENTA.porRendirPlaza(a.plaza))], { ...extra, meta: { ...extra.meta, grano: a.grano } });
    }
    return armar('deposito_caos', ctx, [maquina, espejo(F.SUSPENSO_MXN)], { ...extra, meta: { ...extra.meta, grano: a.grano, motivo: a.motivo } });
  }
  if (m.type_id === 4) {
    if (clasificacion?.tipo === 'cajon') return armar('retiro_caos', ctx, [maquina, espejo(F.CAJA_MXN)], extra);
    if (clasificacion?.tipo === 'custodia') {
      return armar('retiro_a_custodia', ctx, [maquina, espejo(CUENTA.custodia(clasificacion.empleado, clasificacion.nombre))], extra);
    }
    // `[LE.2.9]` Pagar es registrar: el retiro con el código de un pago ES el gasto de su documento.
    if (clasificacion?.tipo === 'pago') {
      return armar('gasto', ctx, [maquina, espejo(CUENTA.egreso(clasificacion.concepto))],
        { ...extra, meta: { ...extra.meta, documento: clasificacion.documento } });
    }
    return armar('retiro_caos', ctx, [maquina, espejo(F.SUSPENSO_MXN)], { ...extra, meta: { ...extra.meta, motivo: 'retiro sin clasificar' } });
  }
  if (m.type_id === 8 || m.type_id === 5) {
    if (clasificacion?.tipo === 'cajon') return armar(m.type_id === 8 ? 'deposito_caja_caos' : 'retiro_caos', ctx, [maquina, espejo(F.CAJA_MXN)], extra);
    if (clasificacion?.tipo === 'banco' && m.type_id === 5) return armar('envio_a_banco', ctx, [maquina, espejo(F.TRANSITO_BANCO)], extra);
    return armar(m.type_id === 8 ? 'deposito_caja_caos' : 'retiro_caos', ctx, [maquina, espejo(F.SUSPENSO_MXN)],
      { ...extra, meta: { ...extra.meta, motivo: `${m.type_label}: origen/destino sin confirmar (LE.0.2)` } });
  }
  return { sinRegla: true, motivo: `${m.type_label}: tipo sin regla`, event_ref: id.event_ref };
}

// ── E-03 · Sacar algo de Suspenso cuando una persona lo explica ───────────────────────────────

/**
 * `estaEn` dice de qué lado quedó en Suspenso: `'debe'` si Suspenso RECIBIÓ (un retiro sin
 * clasificar, un vaciado sin destino) y `'haber'` si Suspenso ENTREGÓ (un depósito sin ruta, un
 * dotar sin origen). La explicación es un hecho propio: una por hecho original.
 */
export function clasificarSuspenso(h: { eventRefOriginal: string; monto: string; estaEn: 'debe' | 'haber'; hacia: CuentaPropuesta; piezas?: PiezasTexto },
  ctx: Contexto): Propuesta {
  const m = positivo(h.monto, 'clasificar_suspenso');
  const signo = h.estaEn === 'debe' ? 1n : -1n;
  return armar('clasificar_suspenso', ctx, [
    { cuenta: F.SUSPENSO_MXN, monto: -signo * m },
    { cuenta: h.hacia, monto: signo * m, ...(h.hacia.tracks_pieces ? { piezas: signo > 0n ? piezasValidas(h.piezas, 'clasificar') : negarPiezas(piezasValidas(h.piezas, 'clasificar')) } : {}) },
  ], { event_ref: `clasifica:${h.eventRefOriginal}` });
}

// ── E-04 · La ruta entrega efectivo al cajón, contado por pieza ───────────────────────────────

export function entregaRuta(h: { ruta: string; piezas: PiezasTexto; morralla?: string }, ctx: Contexto,
  extra: { event_ref?: string; meta?: MetaAsiento } = {}): Propuesta {
  const e = efectivoDeCaja(1n, h.piezas, h.morralla, 'entrega_ruta');
  return armar('entrega_ruta', ctx, [...e.piernas, { cuenta: CUENTA.porRendirRuta(h.ruta), monto: -e.total }], extra);
}

// ── E-09, E-10, E-24 · Un gasto: sale del cajón (con piezas) o de una custodia ───────────────

export function gasto(h: { concepto: string; desde: { tipo: 'cajon'; piezas: PiezasTexto; morralla?: string } | { tipo: 'custodia'; empleado: string; nombre: string; monto: string } },
  ctx: Contexto, extra: { event_ref?: string; meta?: MetaAsiento } = {}): Propuesta {
  if (h.desde.tipo === 'cajon') {
    const e = efectivoDeCaja(-1n, h.desde.piezas, h.desde.morralla, 'gasto');
    return armar('gasto', ctx, [{ cuenta: CUENTA.egreso(h.concepto), monto: -e.total }, ...e.piernas], extra);
  }
  const m = positivo(h.desde.monto, 'gasto');
  return armar('gasto', ctx, [
    { cuenta: CUENTA.egreso(h.concepto), monto: m },
    { cuenta: CUENTA.custodia(h.desde.empleado, h.desde.nombre), monto: -m },
  ], extra);
}

// ── E-09b · `[LE.2.9]` La parte del CAJÓN de un pago en la Ventanilla, con el redondeo declarado ─

/**
 * Un pago sale en dos partes: los billetes de la máquina (los asienta el carril de CAOS contra la
 * orden, `movimientoCaos` con `{ tipo: 'pago' }`) y lo de menos de $20, del cajón por pieza. Ésta es la
 * segunda, y lleva el redondeo de D26: el egreso queda al importe EXACTO del documento.
 *
 *   máquina (carril) ............ EGRESO +maquina · BÓVEDA −maquina
 *   cajón (aquí) ................ EGRESO +(cajon − redondeo) · REDONDEO +redondeo · CAJA −cajon
 *   ⇒ EGRESO suma el importe del documento; REDONDEO dice cuánto se pagó de más (+) o de menos (−).
 *
 * Devuelve `null` si no hay nada que asentar (todo de la máquina y sin redondeo).
 */
export function pagoDelCajon(h: { concepto: string; documento: string; orden: string; piezas?: PiezasTexto; redondeo: bigint; recibe: string },
  ctx: Contexto, extra: { meta?: MetaAsiento } = {}): Propuesta | null {
  const hayPiezas = !!h.piezas && Object.keys(h.piezas).length > 0;
  const cajon = hayPiezas ? montoDe(h.piezas as PiezasTexto) : 0n;
  if (cajon < 0n) throw new ReglaInvalida('cashbook_monto_invalido', 'pago: las piezas del cajón salen, se cuentan en positivo');
  if (cajon === 0n && h.redondeo === 0n) return null;
  const piernas: Pierna[] = [];
  if (cajon - h.redondeo !== 0n) piernas.push({ cuenta: CUENTA.egreso(h.concepto), monto: cajon - h.redondeo });
  if (h.redondeo !== 0n) piernas.push({ cuenta: CUENTA.redondeo(), monto: h.redondeo });
  if (cajon !== 0n) piernas.push({ cuenta: F.CAJA_MXN, monto: -cajon, piezas: negarPiezas(h.piezas as PiezasTexto) });
  return armar('gasto', ctx, piernas, {
    // Por ORDEN, no por documento: si una orden vence a medias, el segundo intento no se confunde con el primero.
    event_ref: `pago:${h.orden}`,
    meta: { ...extra.meta, documento: h.documento, orden: h.orden, recibe: h.recibe, redondeo: centavosATexto(h.redondeo) },
  });
}

// ── E-11 · Lo que sobró de una custodia regresa al cajón ──────────────────────────────────────

export function regresoCustodiaAlCajon(h: { empleado: string; nombre: string; piezas: PiezasTexto }, ctx: Contexto,
  extra: { event_ref?: string; meta?: MetaAsiento } = {}): Propuesta {
  const m = montoDe(piezasValidas(h.piezas, 'regreso_custodia'));
  return armar('regreso_custodia', ctx, [
    { cuenta: F.CAJA_MXN, monto: m, piezas: h.piezas },
    { cuenta: CUENTA.custodia(h.empleado, h.nombre), monto: -m },
  ], extra);
}

// ── E-29 · `[LE.2.11]` Monedas por billetes con alguien de fuera, en el acto ──────────────────

/**
 * Salen monedas por pieza, entran billetes por pieza, y la comisión (si el banco cobra) se declara
 * como gasto: nunca se absorbe. Cuadre exacto: lo que sale = lo que entra + la comisión.
 *
 *   CAJA −salen · CAMBIO(con quién) +salen · CAMBIO −(entran + comisión) · CAJA +entran · EGRESO +comisión
 *
 * La cuenta del cambio es puente y queda en cero: las piezas no se conservan (cambian de forma), por
 * eso no puede ser un traspaso entre dos cuentas que cuentan piezas.
 */
export function cambioDeMonedas(h: { conQuien: string; salen: PiezasTexto; entran: PiezasTexto; comision?: string },
  ctx: Contexto, extra: { event_ref?: string; meta?: MetaAsiento } = {}): Propuesta {
  const salen = piezasValidas(h.salen, 'cambio · lo que sale');
  const entran = piezasValidas(h.entran, 'cambio · lo que entra');
  const repetidas = Object.keys(salen).filter((k) => k in entran);
  if (repetidas.length) {
    throw new ReglaInvalida('cashbook_cambio_misma_pieza', `cambio: ${repetidas.join(', ')} sale y entra a la vez; eso no es un cambio`);
  }
  const vSale = positivo(montoDe(salen), 'cambio · lo que sale');
  const vEntra = positivo(montoDe(entran), 'cambio · lo que entra');
  const comision = h.comision === undefined || h.comision === '' ? 0n : centavos(h.comision);
  if (comision < 0n) throw new ReglaInvalida('cashbook_monto_invalido', 'cambio: la comisión es un importe, no negativo');
  if (vSale !== vEntra + comision) {
    throw new ReglaInvalida('cashbook_cambio_no_cuadra',
      `cambio: salen ${centavosATexto(vSale)} y entran ${centavosATexto(vEntra)} + comisión ${centavosATexto(comision)}; difieren ${centavosATexto(vSale - vEntra - comision)}`);
  }
  const otro = CUENTA.cambioDeEfectivo(h.conQuien);
  const piernas: Pierna[] = [
    { cuenta: F.CAJA_MXN, monto: -vSale, piezas: negarPiezas(salen) },
    { cuenta: otro, monto: vSale },
    { cuenta: otro, monto: -(vEntra + comision) },
    { cuenta: F.CAJA_MXN, monto: vEntra, piezas: entran },
  ];
  if (comision > 0n) piernas.push({ cuenta: CUENTA.egreso('Comisión por cambio de monedas'), monto: comision });
  return armar('cambio', ctx, piernas, { ...extra, meta: { ...extra.meta, motivo: 'cambio de monedas', con_quien: h.conQuien } });
}

/**
 * `[LE.2.11]` «Se las lleva una persona»: las monedas salen del cajón a SU custodia, por pieza, hasta
 * que regresa con los billetes (`regresoCustodiaAlCajon`) y, si hubo, la comisión como gasto desde su
 * custodia (`gasto`). Mientras tanto la custodia dice a nombre de quién está el dinero.
 */
export function aCustodiaDesdeCajon(h: { empleado: string; nombre: string; piezas: PiezasTexto; para: string },
  ctx: Contexto, extra: { event_ref?: string; meta?: MetaAsiento } = {}): Propuesta {
  const m = positivo(montoDe(piezasValidas(h.piezas, 'a_custodia')), 'a_custodia');
  return armar('retiro_a_custodia', ctx, [
    { cuenta: F.CAJA_MXN, monto: -m, piezas: negarPiezas(h.piezas) },
    { cuenta: CUENTA.custodia(h.empleado, h.nombre), monto: m },
  ], { ...extra, meta: { motivo: h.para, ...extra.meta } });
}

// ── E-05, E-12, E-20 · Faltante y sobrante: SIEMPRE con nombre, SIEMPRE autorizados ───────────

type Origen = { tipo: 'ruta'; ruta: string; monto: string } | { tipo: 'custodia'; empleado: string; nombre: string; monto: string } | { tipo: 'cajon'; piezas: PiezasTexto };

function piernaOrigen(o: Origen, signo: bigint): Pierna {
  if (o.tipo === 'cajon') {
    const m = montoDe(piezasValidas(o.piezas, 'diferencia'));
    return { cuenta: F.CAJA_MXN, monto: signo * m, piezas: signo > 0n ? o.piezas : negarPiezas(o.piezas) };
  }
  const m = positivo(o.monto, 'diferencia');
  return { cuenta: o.tipo === 'ruta' ? CUENTA.porRendirRuta(o.ruta) : CUENTA.custodia(o.empleado, o.nombre), monto: signo * m };
}

/** Faltó dinero: sale de donde debía estar y queda a cargo de una persona con nombre. */
export function faltante(h: { de: Origen; empleado: string; nombre: string }, ctx: Contexto): Propuesta {
  const sale = piernaOrigen(h.de, -1n);
  return armar('faltante', ctx, [{ cuenta: CUENTA.faltante(h.empleado, h.nombre), monto: -sale.monto }, sale], { meta: { origen: h.de.tipo } });
}

/** Sobró dinero: entra a donde está y queda registrado a nombre de quien lo entregó. */
export function sobrante(h: { en: Origen; empleado: string; nombre: string }, ctx: Contexto): Propuesta {
  const entra = piernaOrigen(h.en, 1n);
  return armar('sobrante', ctx, [entra, { cuenta: CUENTA.sobrante(h.empleado, h.nombre), monto: -entra.monto }], { meta: { origen: h.en.tipo } });
}

// ── E-16 · El banco confirma el depósito que iba en tránsito ──────────────────────────────────

export function depositoEnBanco(h: { cuentaBanco: string; monto: string; referencia: string }, ctx: Contexto): Propuesta {
  const m = positivo(h.monto, 'deposito_banco');
  return armar('deposito_banco', ctx, [
    { cuenta: CUENTA.banco(h.cuentaBanco), monto: m },
    { cuenta: F.TRANSITO_BANCO, monto: -m },
  ], { event_ref: `banco:${h.cuentaBanco}:${h.referencia}` });
}

// ── E-21 · Un cobro en dólares: por los puentes, con el tipo de cambio guardado (B44) ─────────

export function cobroEnDolares(h: { ruta: string; piezasUsd: PiezasTexto; tipoDeCambio: string; fuente: string; fijadoPor: string }, ctx: Contexto): Propuesta {
  const usd = montoDe(piezasValidas(h.piezasUsd, 'cobro_usd'), 'USD');
  const mxn = convertirMoneda(usd, h.tipoDeCambio);
  return armar('cobro_usd', ctx, [
    { cuenta: F.CAJA_USD, monto: usd, piezas: h.piezasUsd },
    { cuenta: F.PUENTE_USD, monto: -usd },
    { cuenta: F.PUENTE_MXN, monto: mxn },
    { cuenta: CUENTA.porRendirRuta(h.ruta), monto: -mxn },
  ], { meta: { tipo_de_cambio: h.tipoDeCambio, tc_fuente: h.fuente, tc_fijado_por: h.fijadoPor } });
}

// ── E-22 · Cheques: cada uno con su folio ─────────────────────────────────────────────────────

export function chequeRecibido(h: { ruta: string; folio: string; monto: string }, ctx: Contexto): Propuesta {
  const m = positivo(h.monto, 'cheque_recibido');
  return armar('cheque_recibido', ctx, [
    { cuenta: F.CAJA_DOC, monto: m },
    { cuenta: CUENTA.porRendirRuta(h.ruta), monto: -m },
  ], { event_ref: `cheque:${h.folio}`, meta: { folio: h.folio } });
}

export function chequeDepositado(h: { folio: string; monto: string }, ctx: Contexto): Propuesta {
  const m = positivo(h.monto, 'cheque_depositado');
  return armar('cheque_depositado', ctx, [
    { cuenta: F.TRANSITO_BANCO, monto: m },
    { cuenta: F.CAJA_DOC, monto: -m },
  ], { event_ref: `cheque-deposito:${h.folio}`, meta: { folio: h.folio } });
}

/** El banco devolvió el cheque: la ruta lo vuelve a deber. Sale de tránsito o del banco, según dónde iba. */
export function chequeDevuelto(h: { ruta: string; folio: string; monto: string; desde: { tipo: 'transito' } | { tipo: 'banco'; cuentaBanco: string } },
  ctx: Contexto): Propuesta {
  const m = positivo(h.monto, 'cheque_devuelto');
  return armar('cheque_devuelto', ctx, [
    { cuenta: CUENTA.porRendirRuta(h.ruta), monto: m },
    { cuenta: h.desde.tipo === 'transito' ? F.TRANSITO_BANCO : CUENTA.banco(h.desde.cuentaBanco), monto: -m },
  ], { event_ref: `cheque-devuelto:${h.folio}`, meta: { folio: h.folio } });
}

// ── E-23 · Un ingreso que no es cobro de ruta ─────────────────────────────────────────────────

export function otroIngreso(h: { concepto: string; piezas: PiezasTexto; morralla?: string }, ctx: Contexto,
  extra: { event_ref?: string; meta?: MetaAsiento } = {}): Propuesta {
  const e = efectivoDeCaja(1n, h.piezas, h.morralla, 'otro_ingreso');
  return armar('otro_ingreso', ctx, [...e.piernas, { cuenta: CUENTA.otrosIngresos(h.concepto), monto: -e.total }], extra);
}

// ── E-27 · Apertura: lo contado en cada cuenta física, contra Apertura ────────────────────────

/** UNA moneda por asiento de apertura: dos monedas no se convierten, cada una cuadra contra su apertura. */
export function apertura(h: { moneda: Moneda; conteos: { cuenta: 'CAJA_MXN' | 'CAJA_USD' | 'BOVEDA_CAOS'; piezas: PiezasTexto }[]; fecha: string },
  ctx: Contexto): Propuesta {
  const piernas: Pierna[] = [];
  let total = 0n;
  for (const c of h.conteos) {
    const cuenta = F[c.cuenta];
    if (cuenta.currency !== h.moneda) throw new ReglaInvalida('cashbook_divisas_sin_puente', `apertura en ${h.moneda}: ${c.cuenta} es ${cuenta.currency}`);
    const m = montoDe(piezasValidas(c.piezas, `apertura ${c.cuenta}`), cuenta.currency);
    piernas.push({ cuenta, monto: m, piezas: c.piezas });
    total += m;
  }
  piernas.push({ cuenta: h.moneda === 'USD' ? F.APERTURA_USD : F.APERTURA_MXN, monto: -total });
  return armar('apertura', ctx, piernas, { event_ref: `apertura:${h.fecha}:${h.moneda}` });
}

// ── E-27b · `[LE.E3]` La PRIMERA cuenta de una caja chica la ABRE; no acusa a nadie ────────────

/**
 * ⛔⛔ **Sin esta regla, el primer arqueo de una sucursal publica una diferencia enorme a nombre de
 * una persona.** El libro dice que `CAJA_CHICA:0X` tiene cero **porque nunca la miró**, no porque
 * falte el dinero; y E6 dice, con razón, que una diferencia *«nace como hallazgo con dueño»*. Las
 * dos cosas juntas convierten el efectivo que la tienda siempre tuvo en un sobrante con nombre y
 * apellido. La apertura es un acto distinto del arqueo y va **antes**.
 *
 * Abre la caja con lo contado, contra Apertura. `apertura` está en `EVENTOS_SIEMPRE_AUTORIZADOS`,
 * así que el servicio lo convierte en solicitud: **nadie abre su propia caja solo**.
 *
 * ⭐ El desglose viaja en `meta`, no en la pierna: la cuenta **no lleva piezas a propósito** —el
 * gasto que la mueve viene de Kepler y no trae denominaciones— pero lo que se contó se contó, y
 * perderlo sería tirar la única medición que existe del efectivo de esa sucursal.
 */
export function aperturaDeCajaChica(h: {
  sucursal: string;
  nombreSucursal: string;
  /** Lo contado, en PESOS con dos decimales. Es efectivo: no lleva impuestos, es el billete. */
  contadoEnPesos: string;
  /** El desglose tal como se contó, para dejarlo dicho. Opcional: su ausencia se declara. */
  piezas?: Record<string, number>;
  /** `YYYY-MM-DD` del conteo. */
  fecha: string;
  /** Quién contó. Quién lo autoriza lo pone el carril de autorización, no esta regla. */
  contadoPor: string;
}, ctx: Contexto): ResultadoRegla {
  const caja = CUENTA.cajaSucursal(h.sucursal, h.nombreSucursal);
  const event_ref = `apertura:${caja.code}:${h.fecha}`;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(h.fecha)) {
    throw new ReglaInvalida('cashbook_fecha_invalida', `apertura de ${caja.code}: la fecha no es YYYY-MM-DD («${h.fecha}»)`);
  }
  if (!h.contadoPor.trim()) {
    throw new ReglaInvalida('cashbook_sin_testigo', `apertura de ${caja.code}: un conteo sin quién lo contó no es un conteo`);
  }

  const monto = pesosACentavos(h.contadoEnPesos);
  if (monto < 0n) {
    throw new ReglaInvalida('cashbook_monto_invalido', `apertura de ${caja.code}: lo contado no puede ser negativo (${monto})`);
  }
  // ⛔ Contar cero es un resultado LEGÍTIMO, y no produce asiento: el libro ya dice cero. Pero
  // «contada en cero» y «nunca contada» NO son lo mismo, y el libro solo no las distingue — eso
  // vive en el registro del conteo, no acá. Se declara en vez de fabricar un asiento de cero.
  if (monto === 0n) {
    return { sinRegla: true, event_ref, motivo: `${caja.code} se contó en cero: el libro ya dice cero y un asiento en cero no existe. Que SE CONTÓ se registra en el conteo, no en el libro` };
  }

  const desglose = h.piezas && Object.keys(h.piezas).length > 0
    ? Object.entries(h.piezas).filter(([, n]) => n > 0).map(([k, n]) => `${k}×${n}`).join(' ')
    : '';
  return armar('apertura', { ...ctx, valueAt: h.fecha }, [
    { cuenta: caja, monto },
    { cuenta: F.APERTURA_MXN, monto: -monto },
  ], {
    event_ref,
    meta: {
      origen: 'conteo',
      grano: `sucursal ${h.sucursal}`,
      contado_por: h.contadoPor,
      piezas: desglose || 'NO MEDIDO: se contó el total, sin desglose por denominación',
      impuestos: 'es efectivo contado, no un importe facturado',
      que: 'primera cuenta de esta caja: ABRE el fondo. No es un sobrante ni una diferencia de nadie',
    },
  });
}
