/**
 * `[LE.E3]` — **El gasto de la sucursal entra a su caja.** La regla, pura: no lee la base ni el
 * reloj, y la base vuelve a validar todo (`cashbook._post`).
 *
 * ── ⛔ La fuente del plan NO era la fuente del dinero (medido 2026-12-06) ──────────────────────
 * El plan v4 decía que el gasto nace de un **retiro de arqueo con concepto `gasto_sucursal`**.
 * Medido contra pg-prod, ese concepto se usó **4 veces en toda la historia, $25,755.00**, en dos
 * sucursales. El dinero que esta fase promete sale por otro lado: las **salidas de la clave de
 * banco `0011`** de cada sucursal —el mismo predicado que ya corre en `consultasReposicion.docs()`—
 * que entre el 1-oct y hoy son **1,629 salidas, $16,164,495.38 con impuestos**, en las 9
 * sucursales, **ninguna sin caja**. Esta regla asienta ESAS, y por eso E4 puede ser su espejo: las
 * dos nombran el mismo hecho con el mismo `origen_ref`.
 *
 * ── Las decisiones, declaradas ────────────────────────────────────────────────────────────────
 *  1. **Sin centro, SUSPENSO, nunca un bucket inventado.** 30 de las 1,629 salidas ($523,850.21)
 *     no traen centro (`kdm1.c12`). La regla 1 del libro ya dice qué hacer con una contraparte que
 *     no se sabe: va contra Suspenso, y Suspenso ≠ 0 al cierre es un hallazgo (B46). Crear un
 *     `EGRESO:SIN_CLASIFICAR` sería inventar una cuenta para tapar un hueco que ya tiene nombre.
 *  2. ⛔ **El centro llega resuelto a NOMBRE, no como código.** Los códigos de centro **chocan
 *     entre sucursales** (el `007` de la 01 no es el de la 08): derivar el código a una cuenta
 *     global mezclaría gastos de negocios distintos. Resolverlo es trabajo del lector (C0), que es
 *     donde se puede arbitrar contra el catálogo; acá llega ya resuelto o llega nulo.
 *  3. ⛔ **Una fecha futura NO se asienta.** Medido el 2026-12-06: **14 salidas** con `fecha_valor`
 *     posterior a hoy ($89,341.46 con impuestos; 8 el 7-dic en las sucursales 07 y 08, 6 el 10-dic
 *     en la 00). Es la misma familia que los 3 cobros con fecha futura que tumban el carril de
 *     ingreso. Un gasto que todavía no ocurrió no entra al libro: sale sin regla, con su motivo.
 *  4. **Lo que llega tarde entra a la jornada viva con su fecha real** y `meta.extemporaneo`. Eso
 *     es un hallazgo, no una corrección silenciosa.
 *  5. **Sin comprobante entra igual, pero MARCADO**: ocultarlo sería peor, y lo marcado no se
 *     repone (E4).
 *
 * ⚠️ **Lo que esta regla no puede saltarse:** `CAJA:<sucursal>` es física y
 * `cashbook_cuenta_fisica_no_negativa` prohíbe que una física admita saldo negativo, así que
 * **una caja sin fondo no puede gastar** — el primer asiento rompe `cashbook_saldo_no_negativo`.
 * El fondo es un acto de Tesorería (E2, segunda mitad), no un número que el libro se invente.
 */
import {
  CUENTA,
  pesosACentavos,
  type MetaAsiento,
  type PiezasTexto,
} from '@megadulces/contracts';
import { CUENTAS_FIJAS, ReglaInvalida, armar, type Contexto, type Propuesta, type ResultadoRegla } from './reglas';

/** La clave de banco que en Kepler es el efectivo de la sucursal. */
export const CLAVE_BANCO_CAJA = '0011';

/**
 * Una salida de efectivo de la `0011`, como la devuelve `consultasReposicion.docs()`.
 *
 * ⛔ `importeEnPesos` viaja **en pesos con dos decimales y CON IMPUESTOS** —es como Kepler guarda
 * `bank_movement_legs.importe`, y es el importe realmente pagado—. La regla lo convierte a
 * centavos con el primitivo del repo; no se multiplica a mano en ningún lado.
 */
export interface SalidaDeCaja {
  sucursal: string;
  /** El nombre de la sucursal, del catálogo del ERP. Da nombre a la cuenta, no identidad. */
  nombreSucursal: string;
  docTipo: string;
  folio: string;
  /** `YYYY-MM-DD`, la fecha valor de Kepler. */
  fechaValor: string;
  importeEnPesos: string;
  /** El centro, **ya resuelto a nombre**. Nulo = no se sabe: va a Suspenso. */
  concepto: string | null;
  beneficiario?: string | null;
  /** La referencia de Kepler (`kdm1.c11`), para que una persona encuentre el documento. */
  referencia?: string | null;
  /** `true` sólo si hay comprobante verificado. Por omisión se asume que NO lo hay. */
  conComprobante?: boolean;
}

/** Lo que el libro sabe de la jornada y del día, sin que la regla mire un reloj. */
export interface Calendario {
  /** `YYYY-MM-DD` de la jornada abierta del libro. */
  jornadaAbierta: string;
  /** `YYYY-MM-DD` de hoy, en la zona de la tienda. Lo pone quien llama. */
  hoy: string;
}

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

/**
 * ⛔ **Un centro resuelto puede resolver a basura, y eso NO es un nombre.** Medido el 2026-12-07
 * sobre el catálogo `kepler_ods.kdxv` (donde el código vive en `c2` y el nombre en `c3`, no al
 * revés): de las 1,637 salidas, **15 ($152,678.64) traen un centro cuyo nombre es un punto** y
 * **2 ($31,536.01) un centro que el catálogo de su sucursal no conoce**. Un nombre sin una sola
 * letra abriría la cuenta `EGRESO:.`, que no significa nada y además mezclaría conceptos distintos
 * de varias sucursales en un solo renglón. Se exige al menos una letra; lo demás va a Suspenso,
 * que es donde el libro guarda lo que todavía no sabe.
 */
export function esNombreUtil(nombre: string | null | undefined): boolean {
  return !!nombre && /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/.test(nombre);
}

/** `sucursal|doc_tipo|folio|0011` — EXACTAMENTE el `origen_ref` que usa la reposición (E4). */
export function origenRefDeSalida(s: Pick<SalidaDeCaja, 'sucursal' | 'docTipo' | 'folio'>): string {
  return `${s.sucursal}|${s.docTipo}|${s.folio}|${CLAVE_BANCO_CAJA}`;
}

/**
 * El asiento de un gasto de sucursal: `EGRESO:<concepto>` (o Suspenso) contra `CAJA:<sucursal>`.
 * Devuelve `sinRegla` cuando el hecho no puede entrar al libro todavía, con el motivo escrito.
 */
export function gastoDeSucursal(s: SalidaDeCaja, cal: Calendario, ctx: Contexto): ResultadoRegla {
  const event_ref = origenRefDeSalida(s);
  for (const [que, v] of [['la fecha valor', s.fechaValor], ['la jornada abierta', cal.jornadaAbierta], ['hoy', cal.hoy]] as const) {
    if (!FECHA.test(v)) throw new ReglaInvalida('cashbook_fecha_invalida', `gasto de sucursal: ${que} no es YYYY-MM-DD («${v}»)`);
  }
  if (!s.sucursal.trim()) throw new ReglaInvalida('cashbook_sucursal_vacia', 'gasto de sucursal: la salida no dice de qué sucursal es');

  const monto = pesosACentavos(s.importeEnPesos);
  if (monto <= 0n) {
    throw new ReglaInvalida('cashbook_monto_invalido', `gasto de sucursal ${event_ref}: el importe es positivo (${monto})`);
  }

  // ⛔ Decisión 3: lo que todavía no pasó no se asienta. Se declara y la cola lo levanta.
  if (s.fechaValor > cal.hoy) {
    return {
      sinRegla: true, event_ref,
      motivo: `la salida dice ${s.fechaValor} y hoy es ${cal.hoy}: un gasto con fecha futura no entra al libro`,
    };
  }

  const caja = CUENTA.cajaSucursal(s.sucursal, s.nombreSucursal);
  const contraparte = esNombreUtil(s.concepto)
    ? CUENTA.egreso((s.concepto as string).trim())
    : CUENTAS_FIJAS.SUSPENSO_MXN;

  const meta: MetaAsiento = {
    origen: 'kepler',
    folio: `${s.docTipo} ${s.folio}`,
    grano: `sucursal ${s.sucursal}`,
    impuestos: 'con impuestos (el importe pagado, como lo guarda Kepler)',
    ...(s.referencia ? { referencia: s.referencia } : {}),
    ...(s.beneficiario ? { beneficiario: s.beneficiario } : {}),
    // Decisión 1: el hueco se NOMBRA, no se rellena.
    ...(contraparte === CUENTAS_FIJAS.SUSPENSO_MXN
      ? { por_clasificar: 'la salida no trae centro: la contraparte no se sabe y nadie la adivina' }
      : {}),
    // Decisión 5: entra, pero marcado; y lo marcado no se repone (E4).
    ...(s.conComprobante ? {} : { sin_comprobante: 'no se repone hasta que alguien lo compruebe' }),
    // Decisión 4: llegó tarde, y eso se dice.
    ...(s.fechaValor < cal.jornadaAbierta
      ? { extemporaneo: `la jornada viva es ${cal.jornadaAbierta} y el gasto es del ${s.fechaValor}` }
      : {}),
  };

  // `CAJA:<sucursal>` no lleva piezas a propósito (ver la fábrica): esto lo deja explícito.
  const sinPiezas: PiezasTexto | undefined = undefined;
  return armar('gasto', { ...ctx, valueAt: s.fechaValor }, [
    { cuenta: contraparte, monto, piezas: sinPiezas },
    { cuenta: caja, monto: -monto, piezas: sinPiezas },
  ], { event_ref, event_version: 1, meta });
}

/** Un gasto que salió sin regla no es un gasto perdido: es uno que la cola tiene que levantar. */
export function esGastoFuturo(r: ResultadoRegla): boolean {
  return 'sinRegla' in r && r.motivo.includes('fecha futura');
}

export type { Propuesta };
