import type { Knex } from 'knex';
// `[CB.62.11b]` Sólo el TIPO: `terminar-gasto-de-finanzas` importa de acá, y un import de valor haría ciclo.
import type { GastoDeFinanzas } from './terminar-gasto-de-finanzas';
import {
  armarComisionesKepler, bloquesDeTarjeta, cruzarConGastos, cruzarConKepler, gruposPorDiaDeVenta, resolverBloque, terminalesConocidas, CUENTA_COMISION, MOTIVO_SIN_DEPOSITO,
  type CargoTarjeta, type DepositoKepler, type OrigenDelDia, type PagoKeplerCapturado, type PlanComisionesKepler, type PlantillaComisiones, type RenglonDescarga, type RenglonGastoCapturado,
  type TerminalConocida,
} from './comisiones-kepler.armador';
// `[CB.62.38]` El corte, desde su pieza propia: la consulta lo necesita para saber si el documento de
// Finanzas de esa fecha todavia frena el dia o ya es una anomalia que se reporta.
import { dialDeD3Cierra } from './comisiones-kepler.corte';

/**
 * `[CB.62]` C2 (sólo lectura) — **La propuesta del día: qué comisiones de la descarga del banco irían a Kepler.**
 *
 * La misma consulta la usan el servicio (`GET finance/bank/comisiones-kepler`) y la sombra
 * (`ops/prod/sombra-comisiones-kepler`), para que lo que se mide contra prod sea lo que corre. NO escribe.
 *
 * Cada día de venta sale en uno de cuatro estados:
 *  - `lista`: armada y ningún cargo suyo tiene pago en Kepler;
 *  - `ya_en_kepler`: Finanzas ya capturó todos sus pagos a mano (el candado: no se escribe);
 *  - `parcial`: Finanzas capturó una parte: no se escribe, se revisa;
 *  - `rechazada`: el armador dice por qué no (IVA que no es el 16 %, plantilla incompleta…).
 * Y aparte, lo que no llega a un día: los bloques sin su depósito en Kepler y los cargos huérfanos.
 *
 * Sin ODS (CI, desarrollo) no hay Kepler que leer: `medido: false` con su motivo, nunca una lista vacía que
 * parezca «no hay comisiones» (ADR-056).
 */

export type EstadoDia = 'lista' | 'ya_en_kepler' | 'parcial' | 'rechazada';

export interface CargoPropuesta {
  id: string;
  cuenta: string;
  /** El texto ORIGINAL del renglón en la descarga del banco (el libro lo reescribe; éste no). */
  concepto: string;
  fecha: string;
  importe: number;
  tipo: 'comision' | 'iva';
  /** El `X-D-26` que Finanzas ya capturó para este cargo, si lo hay, y en qué sucursal. */
  kepler_pago: string | null;
  kepler_sucursal: string | null;
  /** Cuántos centavos capturó Finanzas de más (+) o de menos (−) contra el banco; 0 = exacto, null = sin pago. */
  kepler_ajuste_centavos: number | null;
  /** La solicitud o el gasto donde ya está esta comisión como renglón 611-003, si lo hay. */
  kepler_gasto: string | null;
  /**
   * `[CB.62.48]` **De quién es ese documento**: `true` lo escribió la Suite, `false` Finanzas,
   * `null` no hay documento. Es el mismo dato que `[CB.62.36c]` le dio al candado 3 y que a éste le
   * faltaba, con la misma razón: **decirle «de Finanzas» a lo nuestro es afirmar lo que no es** (Ley 0).
   */
  kepler_gasto_propio: boolean | null;
  /**
   * `[CB.62.9]` La terminal y la clase de tarjeta (`CREDITO`, `DEBITO`, `INTER`, `AMEX_NAL`, `AMEX_INTL`, `BTE`)
   * del bloque al que pertenece el cargo. `null` sólo en un cargo huérfano, que por definición no tiene bloque.
   * Salen del mismo lector que forma los bloques; la pantalla NO vuelve a leer el texto del banco.
   */
  terminal: string | null;
  clase: string | null;
  /**
   * `[CB.62.9]` Con qué documento de Kepler quedó CASADO este cargo en la conciliación (`X-D-26 0000250`), y
   * si ese documento es el pago que la Suite escribió para él. `null` = todavía no está casado.
   *
   * ⛔ Escribir el pago y que el banco lo reconozca son dos cosas distintas, y hasta `[CB.62.7]` solían no
   * coincidir: medido el 2026-11-30, de 78 pagos escritos por la Suite el motor había casado 28 con su renglón,
   * 5 con un documento ajeno y 45 con ninguno. Por eso se publica el documento, no un simple «sí».
   */
  conciliado_con: string | null;
  /** `true` sólo si el cargo está casado con SU pago. `false` = casado con otro documento. `null` = sin casar. */
  conciliado_con_su_pago: boolean | null;
  /**
   * `[CB.62.18]` El `finance.bank_movements.id` de este renglón en el libro, para poder **abrirlo** sin buscarlo.
   * ⛔ `null` = el renglón de la descarga todavía no pasó al libro: no hay a dónde ir, y se dice.
   */
  movimiento_id: string | null;
}

export interface DiaPropuesta {
  sucursal: string;
  dia_venta: string;
  /**
   * `[CB.62.33]` **De dónde salió `dia_venta`.** `deposito`: del `U-A-5` de la sucursal, y entonces ES el día de
   * venta. `terminal`: la sucursal la dijo la terminal y la fecha es **la del cargo en el banco** — el día de
   * venta no se conoce y el documento no lo afirma. Se publica para que la pantalla no muestre como medido lo
   * que se derivó.
   */
  origen: OrigenDelDia;
  acreedor: string;
  /** El banco de la cuenta de sus cargos, por nombre (`finance.bank_accounts.bank`), no el código del acreedor. */
  banco: string;
  estado: EstadoDia;
  motivos: string[];
  total: number;
  iva: number;
  /**
   * `[CB.62.9]` La venta con tarjeta de ese día: lo que el banco DEPOSITÓ por las terminales cuyos cargos forman
   * el día. Con ella la comisión deja de ser un importe suelto y se puede leer como lo que es, un porcentaje de
   * una venta. `null` = no se pudo medir (ningún cargo del día trae su depósito), nunca cero.
   */
  venta: number | null;
  cargos: CargoPropuesta[];
  /** Lo que se escribiría: sólo cuando está `lista` (o, para medir, con `armarTodo`). */
  plan: PlanComisionesKepler | null;
  /**
   * `[CB.62.25]` **La solicitud de Finanzas que este día ya tiene**, cuando la hay (`solicitudQueSeContinua`).
   * `null` es el caso normal: el día nace entero y su solicitud la escribe la Suite.
   *
   * ⭐⭐ `[CB.62.36]` **Cambió de sentido el 2026-12-04, con D1 y D2 firmadas.** Antes decía «adoptá este
   * folio en vez de escribir el tuyo». Hoy dice **«ese día tiene además un documento ajeno»**: la Suite
   * escribe igual el suyo, con su plantilla, y el folio viaja para dos cosas que no son adoptarlo —
   * levantar el candado del armado (`esLaQueSeContinua`) y **nombrarlo** en la bitácora, para que no quede
   * una provisión abierta en silencio.
   */
  continuar: { folio: string; propia?: true } | null;

  /**
   * `[CB.62.38]` **Los documentos que Finanzas tiene de esa fecha y que no casan con estos cargos.**
   * `null` es el caso normal. Cuando los hay y el día es ANTERIOR al corte de su cuenta, frenan el día
   * (siguen siendo atraso de Finanzas); cuando es POSTERIOR, el día se escribe igual y estos folios son
   * **la anomalía que se reporta**, con nombre, en la bitácora — no un silencio.
   *
   * ⛔ `[CB.62.36c]` **Lleva SÓLO lo que no escribió la Suite** (sin marca `SUITE SG-` en `kdm1.c26`). Un
   * documento nuestro de un intento anterior frena el día igual que antes, pero no se publica acá: decirle
   * «Finanzas capturó» a un folio propio es afirmar lo que no es.
   */
  ajenos_del_dia: string[] | null;
  /**
   * `[CB.62.4]` La plantilla que se copió del último gasto real de esa sucursal con ese banco (acreedor,
   * proyecto, departamento, referencia…). Se PUBLICA porque el escritor la necesita entera.
   *
   * ⛔ No se deduce del plan deshaciendo sus textos: el primer intento sacaba el nombre de la sucursal del
   * comentario con una expresión regular y en la `06` —cuya plantilla no trae nombre— devolvió «VTA
   * 11/11/2026», así que el gasto habría nacido comentado «COMISION TARJETA VTA 11/11/2026 VTAS 11/11/2026».
   * Lo que se midió aquí se entrega aquí.
   */
  plantilla: PlantillaComisiones | null;
}

export interface BloquePorRevisar {
  deposito: { id: string; cuenta: string; banco: string; fecha: string; importe: number };
  cargos: CargoPropuesta[];
  motivo: string;
  /**
   * La sucursal todavía no captura el depósito y es reciente (≤ `DIAS_DE_ESPERA`): no es un problema, es una
   * espera. Medido en octubre: la sucursal captura su `U-A-5` con una mediana de 0 a 5 días según la sucursal
   * (el 90 % dentro de 1 a 10). Pasado eso, sí se revisa.
   */
  espera: boolean;
}

/** Hasta cuántos días un depósito sin capturar se espera en vez de revisarse (p90 de la sucursal más lenta). */
export const DIAS_DE_ESPERA = 10;

/**
 * `[CB.62.9]` ¿El documento con el que la conciliación casó este cargo es **el pago que la Suite le escribió**?
 *
 * Los dos lados vienen con forma distinta: la conciliación publica `X-D-26 0000760` y el pago propio llega como
 * `pago 0000760` (así lo arma `cruzarConKepler`). Se compara el FOLIO, y la sucursal cuando ambos la traen —el
 * folio reinicia por plaza y por año (`[CB.51]`)—.
 *
 * ⛔ El tipo se recorta ANTES de quedarse con los dígitos. Sin eso, `X-D-26 0000760` da `260000760`, no casa
 * nunca con `0000760` y **todo** sale «casado con otro documento». Pasó: la primera versión del instrumento con
 * el que se miró la pantalla decía 0 de 32 bien casados, y eran 9 de 32.
 */
export function esElMismoPago(
  documentoCasado: string | null | undefined,
  pagoPropio: string | null | undefined,
  sucursalCasada?: string | null,
  sucursalDelPago?: string | null,
): boolean {
  const soloFolio = (s: string): string => s.trim().replace(/^\S+\s+/, '').replace(/\D+/g, '');
  const propio = String(pagoPropio ?? '').replace(/\D+/g, '');
  const casado = soloFolio(String(documentoCasado ?? ''));
  if (!propio || !casado || propio !== casado) return false;
  const a = String(sucursalDelPago ?? '').trim();
  const b = String(sucursalCasada ?? '').trim();
  return !a || !b || a === b;
}

export interface PropuestaComisiones {
  medido: boolean;
  motivo: string | null;
  desde: string;
  hasta: string;
  /** La edad del dato: hasta qué día trae la descarga y cuándo se subió el último archivo. */
  descarga: { hasta: string | null; subida_en: string | null };
  dias: DiaPropuesta[];
  por_revisar: BloquePorRevisar[];
  huerfanos: CargoPropuesta[];
  /**
   * Cinco montones que no se enciman y suman `cargos`: listos · con su pago ya en Kepler · en un día cuyo gasto
   * Finanzas ya capturó pero sin este pago · esperando a la sucursal · por revisar.
   */
  resumen: {
    cargos: number; listos: number; ya_en_kepler: number; gasto_capturado_sin_pago: number;
    esperando_sucursal: number; por_revisar: number; monto_listo: number;
  };
}

type Db = Knex | Knex.Transaction;

/**
 * ⛔ **Los tres candados contra duplicados, en orden.** Un día sólo puede quedar `lista` si los tres lo dejan pasar;
 * si no, se dice por qué y NO se escribe. Pura, para probarla sola.
 *   1. todos sus cargos tienen su `X-D-26` capturado → `ya_en_kepler`;
 *   2. alguno tiene su pago, o alguna comisión ya es renglón 611-003 de una solicitud o gasto de Finanzas → `parcial`;
 *   3. Finanzas tiene CUALQUIER solicitud o gasto a un banco de esa sucursal fechado ese día, aunque no case → `parcial`.
 * `null` = ningún candado lo frena.
 */
export interface CapturaDelDia {
  /** Cómo se nombra el documento en un motivo o en la bitácora: `solicitud 0000334 ($745.30)`. */
  etiqueta: string;
  /** `[CB.62.36c]` `true` si lo escribió la Suite (marca `SUITE SG-` en `kdm1.c26`). Lo que no lleva marca es de Finanzas. */
  propia: boolean;
}

export function candadosDelDia(
  cargos: readonly Pick<CargoPropuesta, 'tipo' | 'kepler_pago' | 'kepler_gasto' | 'kepler_gasto_propio'>[], capturasDelDia: readonly CapturaDelDia[],
): { estado: 'ya_en_kepler' | 'parcial'; motivos: string[]; soloPorFecha?: true } | null {
  const capturados = cargos.filter((c) => c.kepler_pago).length;
  const comisiones = cargos.filter((c) => c.tipo === 'comision');
  const enGasto = comisiones.filter((c) => c.kepler_gasto).length;
  if (cargos.length && capturados === cargos.length) return { estado: 'ya_en_kepler', motivos: ['Finanzas ya capturó estos pagos en Kepler'] };
  if (capturados > 0 || enGasto > 0) {
    // ⛔⛔ `[CB.62.48]` **Cada folio con su DUEÑO.** Este motivo decía «Finanzas ya capturó» de TODO documento,
    // y medido en prod el 2026-12-07 eso era falso en **5 de los 13 días** frenados: el gasto lo había escrito la
    // Suite. Un cargo sin dueño conocido (sólo en pruebas: en prod el renglón siempre lo trae) **no se atribuye**.
    const deQuien = (quien: boolean | null) => comisiones.filter((c) => c.kepler_gasto && c.kepler_gasto_propio === quien);
    const folios = (quien: boolean | null) => [...new Set(deQuien(quien).map((c) => c.kepler_gasto))].join(', ');
    const nAjenos = deQuien(false).length, nPropios = deQuien(true).length, nSinDueno = deQuien(null).length;
    return {
      estado: 'parcial',
      motivos: [
        ...(nAjenos ? [`Finanzas ya capturó ${nAjenos} de ${comisiones.length} comisiones en Kepler (${folios(false)})`] : []),
        ...(nPropios ? [`la Suite ya escribió ${nPropios} de ${comisiones.length} comisiones en Kepler (${folios(true)})`] : []),
        ...(nSinDueno ? [`ya hay ${nSinDueno} de ${comisiones.length} comisiones en Kepler (${folios(null)}), sin saber quién las escribió`] : []),
        `${capturados ? `${capturados} de ${cargos.length} pagos capturados` : 'ningún pago capturado todavía'}: no se escribe encima`,
      ],
    };
  }
  // ⭐⭐ `[CB.62.38]` **Éste es el único de los tres que cambia de sentido con el corte.** Los dos de arriba
  // frenan porque escribir DUPLICARÍA un pago o un gasto, y eso vale siempre. Éste frena sólo porque Finanzas
  // tiene *algún* documento de esa fecha que ni siquiera casa en importe — y después del corte eso ya no es
  // «el día está tomado», es **una anomalía que se reporta** (D3: «finanzas ya no se encarga de esto, sólo
  // observa»). Por eso sale marcado: quien conozca la fecha de corte de la cuenta decide si frena.
  if (capturasDelDia.length) {
    // ⛔⛔ `[CB.62.36c]` **El documento de ese día puede ser NUESTRO, y decirle «de Finanzas» es afirmar lo
    // que no es** (Ley 0). Pasa en el único camino que reintenta: la Suite escribe la solicitud, el gasto
    // falla, y al siguiente intento su propia solicitud aparece en esta lista. *Medido en prod el
    // 2026-12-05: la 02 del 31-oct lleva 3 documentos `GB004` de esa fecha —`gasto 0000276` y
    // `solicitud 0000334` de Finanzas, y `solicitud 0000398` ($586.13) de la **Suite**— y ese día sigue en
    // `reintento` esperando el GRANT: el día que entre, el motivo y la nota habrían nombrado la nuestra
    // como de Finanzas.* El freno NO cambia (quien tenga documentos de ese día frena igual, propios o no);
    // lo que cambia es que cada folio se atribuye a quien lo escribió.
    const ajenas = capturasDelDia.filter((c) => !c.propia).map((c) => c.etiqueta);
    const propias = capturasDelDia.filter((c) => c.propia).map((c) => c.etiqueta);
    const partes = [
      ajenas.length ? `Finanzas ya tiene de ese día ${ajenas.join(', ')} con otros importes` : null,
      propias.length ? `la Suite ya escribió de ese día ${propias.join(', ')}` : null,
    ].filter((x): x is string => Boolean(x));
    return { estado: 'parcial', soloPorFecha: true, motivos: [`${partes.join(' · ')}: se revisa, no se escribe encima`] };
  }
  return null;
}

/** `[CB.135]` Lo que la bitácora dice del grupo `deposito` de un día: su estado, su gasto y los cargos que pagó. */
export interface EscritoDelDia {
  estado: string;
  gasto_folio: string | null;
  cargos: ReadonlySet<string>;
}

/**
 * ⭐⭐ `[CB.135]` **Los cargos que van al complemento de un día, o `null` si ese día no se complementa.**
 *
 * Medido en prod el 2026-12-14: 5 días desde el 23-nov (la 06 y la 07) quedaron `parcial` con «la Suite ya escribió
 * N de M comisiones». Los cargos llegan todos en el mismo archivo del banco; lo que llega después es la UBICACIÓN de
 * sus bloques, cuando la tienda captura el depósito. El día ya estaba escrito y el candado lo frenaba para siempre.
 *
 * ⛔ Fail-closed. Sólo se complementa si TODO lo que hay del día es de la Suite:
 *  - el grupo `deposito` está `escrito` en la bitácora, con su gasto y los cargos que pagó;
 *  - esos cargos siguen siendo de este día (si el día cambió de forma, no se adivina);
 *  - ningún documento de Finanzas de esa fecha (`capturas` ajenas);
 *  - ninguna comisión en un gasto ajeno o de dueño desconocido, y ningún pago que no haya escrito la Suite.
 * Lo que queda fuera del gasto escrito es el complemento.
 */
export function cargosDelComplemento(
  cargos: readonly Pick<CargoPropuesta, 'id' | 'kepler_pago' | 'kepler_gasto' | 'kepler_gasto_propio'>[],
  escrito: EscritoDelDia | null,
  capturas: readonly CapturaDelDia[],
  pagosDeLaSuite: { has(cargo: string): boolean },
): string[] | null {
  if (!escrito || escrito.estado !== 'escrito' || !String(escrito.gasto_folio ?? '').trim() || !escrito.cargos.size) return null;
  const delDia = new Set(cargos.map((c) => c.id));
  if ([...escrito.cargos].some((id) => !delDia.has(id))) return null;
  if (capturas.some((c) => !c.propia)) return null;
  if (cargos.some((c) => c.kepler_gasto && c.kepler_gasto_propio !== true)) return null;
  if (cargos.some((c) => c.kepler_pago && !pagosDeLaSuite.has(c.id))) return null;
  const resto = cargos.filter((c) => !escrito.cargos.has(c.id)).map((c) => c.id);
  return resto.length ? resto : null;
}

/**
 * `[CB.62.25]` **La solicitud de Finanzas que hay de ese día, y que no lo frena.**
 *
 * ⭐ Es el único caso en que «ya hay un documento de Finanzas» no significa «no se escribe encima». Una
 * solicitud `X-A-15` es una **provisión abierta**: no es un gasto, así que no compite con el nuestro.
 *
 * ⭐⭐ `[CB.62.36]` **Lo que se hace con ese folio cambió el 2026-12-04 (D1 y D2).** Hasta entonces se
 * **adoptaba**: el escritor se saltaba el paso 1 y le escribía el gasto a la solicitud ajena. Eso resultó ser
 * la causa de dos esperas —medido en prod: de los 4 días detenidos, **3 esperaban a una solicitud que no es
 * nuestra**, una con un renglón sin proyecto ni departamento y dos que cambiaron en Kepler después de que la
 * Suite las leyera—. Con D1 nadie captura comisiones, así que **la Suite escribe la suya** y el folio ajeno
 * sólo sirve para no matar el día en el armado y para **nombrarlo** en la bitácora.
 *
 * Cuatro condiciones, y si falla UNA devuelve `null` (cerrado por defecto):
 *   1. **ningún** cargo del día tiene su `X-D-26` — si ya hay pagos, el día no está intacto;
 *   2. **ninguna** referencia es un GASTO (`c4 = 10`): un gasto ya consumió su solicitud, y ahí sí se escribiría encima;
 *   3. **una sola** solicitud cubre el día — con dos no se elige a dedo cuál continuar;
 *   4. **todas** las comisiones del día apuntan a esa solicitud: si cubre la mitad, no es el documento de este día.
 *
 * *Medido el 2026-12-04 con la ventana de 75 días: de los 44 días que el candado frenaba, **16 son esto**
 * — $7,926.53 en solicitudes correctas que nadie convirtió en gasto, el montón más grande y el único en el
 * que no hay nada mal.* No confunde «incompleto» con «equivocado»: borrarlas destruiría trabajo bueno.
 */
/**
 * `[CB.136]` ¿La solicitud que se continúa la escribió la Suite? Pasa cuando la Suite escribió la solicitud y su gasto
 * falló (el tope diario del servidor, por ejemplo): al reintentar, su propia solicitud aparece como la del día. Sólo
 * `true` si TODAS las comisiones del día dicen que su documento es de la Suite; uno ajeno o sin dueño, `false`.
 */
/**
 * `[CB.136]` Los cargos de un día cuyo gasto ya está en Kepler y a los que les falta su pago. ⛔ Sin los días `lista`:
 * el que continúa una solicitud trae `kepler_gasto` en sus comisiones y ya se cuenta en `listos`. Medido en prod el
 * 2026-12-14: 20 cargos contados dos veces, y «por revisar» daba −20.
 */
export function cargosConGastoSinPago(
  dias: readonly { estado: DiaPropuesta['estado']; cargos: readonly Pick<CargoPropuesta, 'kepler_pago' | 'kepler_gasto'>[] }[],
): number {
  return dias
    .filter((d) => d.estado !== 'lista' && d.cargos.some((c) => c.kepler_gasto))
    .reduce((s, d) => s + d.cargos.filter((c) => !c.kepler_pago).length, 0);
}

export function solicitudPropia(cargos: readonly Pick<CargoPropuesta, 'tipo' | 'kepler_gasto_propio'>[]): boolean {
  const comisiones = cargos.filter((c) => c.tipo === 'comision');
  return comisiones.length > 0 && comisiones.every((c) => c.kepler_gasto_propio === true);
}

export function solicitudQueSeContinua(
  cargos: readonly Pick<CargoPropuesta, 'tipo' | 'kepler_pago' | 'kepler_gasto'>[],
): { folio: string; comisiones: number } | null {
  if (!cargos.length) return null;
  // 1 · el día tiene que estar intacto: un solo pago capturado y ya no es «sólo una provisión abierta».
  if (cargos.some((c) => c.kepler_pago)) return null;

  const comisiones = cargos.filter((c) => c.tipo === 'comision');
  if (!comisiones.length) return null;

  const refs = comisiones.map((c) => String(c.kepler_gasto ?? '').trim()).filter(Boolean);
  // 2 · cualquier referencia que no sea una solicitud (un gasto, o algo que no sabemos leer) cierra la puerta.
  if (refs.some((r) => !r.startsWith('solicitud '))) return null;
  // 4 · todas las comisiones del día apuntan a un documento, no sólo algunas.
  if (refs.length !== comisiones.length) return null;
  // 3 · y es UNA sola.
  const folios = [...new Set(refs.map((r) => r.slice('solicitud '.length).trim()))];
  if (folios.length !== 1 || !folios[0]) return null;

  return { folio: folios[0], comisiones: comisiones.length };
}

/** La póliza vive en una tabla por mes (`kdc2AAMM`); el nombre sale de una fecha validada, no de texto libre. */
export function tablaPoliza(fecha: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) throw new Error(`fecha inválida para la póliza: ${fecha}`);
  return `kepler_ods.kdc2${fecha.slice(2, 4)}${fecha.slice(5, 7)}`;
}

const t = (v: unknown): string => String(v ?? '').trim();
const cent = (n: number): number => Math.round(n * 100);

/**
 * Plantilla de cada sucursal × banco, copiada de lo que esa sucursal captura con ese banco en los últimos 120 días.
 *
 * ⛔ **Lo que se copia es lo MÁS FRECUENTE, no lo más reciente** (`[CB.62.4]`, 2026-11-26). Tomar el último
 * documento es una moneda al aire: estos campos son texto que una persona teclea y están llenos de dedazos. Medido
 * en los pagos `X-D-26` a un banco de oct–nov: la `01` escribe «PADRE HIDALGO» 323 veces y además «PADRE HIDALFO»,
 * «PADERE HIDALGO», «PADREHIDALGO», «PÁDRE HIDALGO», «PADRE HIDALGOB», «PADRE HIDALGOV», «PADXRE HIDALGO» y una
 * vacía; la `03` escribe «8 ESQ» 266 veces y también «8 ES Q»; la `07`, «MADERO» 339 y una vez «GB004».
 * **Y le tocaba a la `06`**: su último pago traía `c48` vacío (2 de 192), así que la plantilla salía sin nombre de
 * sucursal y el comentario del gasto habría nacido «COMISION TARJETA  VTAS 11/11/2026». Con la moda: «CANINDO»
 * (186 de 192). `NULLIF(…,'')` deja fuera las vacías: una vacía frecuente no gana por ser mayoría de la nada.
 *
 * La fecha y el folio del gasto sí son los del ÚLTIMO: se usan para ir a leer su póliza real (`cuentaAcreedor`),
 * y una póliza se lee de un documento que existe, no de una moda.
 */
async function plantillas(db: Db, pares: { sucursal: string; acreedor: string }[], hasta: string): Promise<Map<string, PlantillaComisiones>> {
  const out = new Map<string, PlantillaComisiones>();
  const moda = (col: string): string => `mode() WITHIN GROUP (ORDER BY NULLIF(btrim(${col}), ''))`;
  for (const { sucursal, acreedor } of pares) {
    const gas = (await db.raw(`
      SELECT (array_agg(btrim(m.c6) ORDER BY m.c9 DESC, m.c6 DESC))[1] AS c6,
             (array_agg(to_char(m.c9, 'YYYY-MM-DD') ORDER BY m.c9 DESC, m.c6 DESC))[1] AS fecha,
             ${moda('m.c11')} AS c11, ${moda('m.c30')} AS c30, ${moda('d.c13')} AS c13, ${moda('d.c16')} AS c16
        FROM kepler_ods.kdm1 m
        JOIN kepler_ods.kdm6 d ON d.sucursal = m.sucursal AND d.c2 = m.c2 AND d.c3 = m.c3 AND d.c4 = m.c4 AND d.c5 = m.c5 AND d.c6 = m.c6
       WHERE m.sucursal = ? AND m.c2 = 'X' AND m.c3 = 'A' AND m.c4 = 10 AND m.c43 <> 'C' AND btrim(m.c10) = ?
         AND m.c9 >= ?::date - 120 AND btrim(d.c8) = '611-003'
      HAVING count(*) > 0`, [sucursal, acreedor, hasta])).rows[0];
    const pag = (await db.raw(`
      SELECT ${moda('c12')} AS c12, ${moda('c32')} AS c32, ${moda('c33')} AS c33, ${moda('c34')} AS c34,
             ${moda('c35')} AS c35, ${moda('c48')} AS c48
        FROM kepler_ods.kdm1
       WHERE sucursal = ? AND c2 = 'X' AND c3 = 'D' AND c4 = 26 AND c43 <> 'C' AND btrim(c10) = ? AND c9 >= ?::date - 120
      HAVING count(*) > 0`, [sucursal, acreedor, hasta])).rows[0];
    if (!gas || !pag) continue;
    let cuentaAcreedor = '';
    // La tabla del mes puede no existir en un ODS que no la replica: sin ella, la plantilla queda incompleta
    // y el armador lo dice; no se inventa la cuenta.
    if ((await db.raw('SELECT to_regclass(?) AS r', [tablaPoliza(gas.fecha)])).rows[0]?.r) {
      cuentaAcreedor = t((await db.raw(`SELECT btrim(c3) AS c3 FROM ${tablaPoliza(gas.fecha)}
        WHERE sucursal = ? AND btrim(c15) = 'X' AND btrim(c16) = 'A' AND c17 = 10 AND btrim(c19) = ? AND btrim(c4) = 'A' LIMIT 1`, [sucursal, t(gas.c6)])).rows[0]?.c3);
    }
    out.set(`${sucursal}|${acreedor}`, {
      acreedor, nombre: t(pag.c32), domicilio: [t(pag.c33), t(pag.c34), t(pag.c35)], referenciaGasto: t(gas.c11), areaGasto: t(gas.c30),
      proyecto: t(gas.c13), departamento: t(gas.c16), conceptoPago: t(pag.c12), sucursalTexto: t(pag.c48), sucursalNombre: t(pag.c48), cuentaAcreedor,
    });
  }
  return out;
}

/**
 * El banco como acreedor de cada cuenta de tesorería: voto de sus `X-D-26` a bancos (`GB…`) de los últimos 120 días.
 * Lo usan la propuesta de comisiones y el mapa de terminales; `[CB.103.1]` lo saca de `leerPropuesta` para que la
 * pasada de los cobros de terminal derive el mismo mapa sin copiar la consulta (ADR-056).
 */
export async function acreedoresDeLasCuentas(db: Db, cuentas: readonly string[], hasta: string): Promise<Map<string, string>> {
  if (!cuentas.length) return new Map();
  return new Map<string, string>((await db.raw(`
    SELECT DISTINCT ON (cta) cta, acr FROM (
      SELECT btrim(c45) AS cta, btrim(c10) AS acr, count(*) AS n FROM kepler_ods.kdm1
       WHERE c2 = 'X' AND c3 = 'D' AND c4 = 26 AND c43 <> 'C' AND btrim(c10) LIKE 'GB%' AND btrim(c45) = ANY(?) AND c9 >= ?::date - 120
       GROUP BY 1, 2) x ORDER BY cta, n DESC`, [[...cuentas], hasta])).rows.map((r: { cta: string; acr: string }) => [r.cta, r.acr]));
}

/** Cuántos días atrás se mira para saber de qué sucursal es cada terminal. */
export const DIAS_DE_TERMINALES = 120;

/**
 * Cuánto vale el mapa antes de volver a medirlo. Es memoria del proceso, no una tabla: lo que guarda es
 * **derivable** y se vuelve a derivar solo. *Medido el 2026-12-04 contra prod: derivarlo cuesta 1,748 ms —
 * demasiado para colgárselo a cada apertura de la pantalla—, y una terminal cambia de plaza en años.*
 */
export const VIDA_DEL_MAPA_MS = 60 * 60 * 1000;
const mapaGuardado = new Map<string, { en: number; mapa: Map<string, TerminalConocida> }>();

/** Para las pruebas y para un ops que quiera forzar la próxima medición. */
export function olvidarTerminales(): void { mapaGuardado.clear(); }

/**
 * `[CB.62.33]` **Qué sucursal es cada terminal**, derivado de los bloques que su propio depósito ya resolvió en
 * una ventana ANCHA, no en el periodo que la pantalla esté mirando.
 *
 * ⛔ No se deriva del periodo consultado: un mes corto deja terminales con dos o tres casos, y entonces la
 * pantalla y el automatismo —que mira 180 días— decidirían distinto sobre el mismo cargo. La ventana es del
 * dato, no de lo que el usuario abrió.
 *
 * ⛔ Y no se guarda en una tabla: es un hecho derivable del ODS y de la descarga, y una copia es una cosa más
 * que mantener (regla principal del proyecto).
 */
export async function terminalesDeLaVentana(
  db: Db, tenantId: string, cuentas: readonly string[], hasta: string, acreedorDe: ReadonlyMap<string, string>,
  dias: number = DIAS_DE_TERMINALES,
): Promise<Map<string, TerminalConocida>> {
  if (!cuentas.length) return new Map();
  const llave = `${tenantId}|${hasta}|${dias}|${[...cuentas].sort().join(',')}`;
  const guardado = mapaGuardado.get(llave);
  if (guardado && Date.now() - guardado.en < VIDA_DEL_MAPA_MS) return guardado.mapa;
  const lineas: RenglonDescarga[] = (await db.raw(`
    SELECT l.id::text AS id, ba.account_label AS cuenta, to_char(l.movement_date, 'YYYY-MM-DD') AS fecha, l.seq,
           l.concept AS concepto, l.amount_in::float AS entra, l.amount_out::float AS sale
      FROM finance.bank_statement_lines l JOIN finance.bank_accounts ba ON ba.id = l.bank_account_id
     WHERE l.tenant_id = ? AND ba.account_label = ANY(?) AND l.movement_date BETWEEN ?::date - ?::int AND ?::date`,
  [tenantId, [...cuentas], hasta, dias, hasta])).rows
    .map((r: RenglonDescarga) => ({ ...r, seq: Number(r.seq), entra: Number(r.entra), sale: Number(r.sale) }));
  if (!lineas.length) return new Map();
  const depositos: DepositoKepler[] = (await db.raw(`
    SELECT sucursal, folio, account_label AS cuenta, importe::float AS importe, to_char(fecha_valor, 'YYYY-MM-DD') AS fecha, coalesce(concepto, '') AS concepto
      FROM analytics.kepler_bank_movements
     WHERE doc_tipo = 'U-A-5' AND signo > 0 AND account_label = ANY(?) AND fecha_valor BETWEEN ?::date - ?::int AND ?::date + 3`,
  [[...cuentas], hasta, dias + 3, hasta])).rows
    .map((r: DepositoKepler) => ({ ...r, importe: Number(r.importe) }));
  const { bloques } = bloquesDeTarjeta(lineas);
  const votos: { cuenta: string; terminal: string; sucursal: string }[] = [];
  for (const b of bloques) {
    // Sin terminales: el mapa se deriva SÓLO de lo que el depósito de la sucursal probó. Alimentarlo con sus
    // propias conclusiones lo volvería un eco (el denominador saldría del numerador).
    const r = resolverBloque(b, depositos, acreedorDe);
    if ('motivo' in r || r.origen !== 'deposito') continue;
    votos.push({ cuenta: b.deposito.cuenta, terminal: b.deposito.terminal, sucursal: r.sucursal });
  }
  const mapa = terminalesConocidas(votos);
  mapaGuardado.set(llave, { en: Date.now(), mapa });
  return mapa;
}

/**
 * `armarTodo` es para la sombra: arma también los días que Finanzas ya capturó (sin cambiarles el estado) para
 * compararlos con lo que capturó. El servicio no lo usa.
 */
export async function leerPropuesta(db: Db, tenantId: string, desde: string, hasta: string, opciones: { armarTodo?: boolean } = {}): Promise<PropuestaComisiones> {
  const vacia = (medido: boolean, motivo: string | null, descarga: PropuestaComisiones['descarga'] = { hasta: null, subida_en: null }): PropuestaComisiones => ({
    medido, motivo, desde, hasta, descarga, dias: [], por_revisar: [], huerfanos: [], resumen: { cargos: 0, listos: 0, ya_en_kepler: 0, gasto_capturado_sin_pago: 0, esperando_sucursal: 0, por_revisar: 0, monto_listo: 0 },
  });
  const ods = (await db.raw(`SELECT to_regclass('kepler_ods.kdm1') AS kdm1, to_regclass('kepler_ods.kdm6') AS kdm6, to_regclass('analytics.kepler_bank_movements') AS kbm`)).rows[0];
  if (!ods?.kdm1 || !ods?.kdm6 || !ods?.kbm) return vacia(false, 'Sin el ODS de Kepler en esta base: no se puede saber qué está capturado.');

  const filas: (RenglonDescarga & { banco: string; corte: string | null })[] = (await db.raw(`
    SELECT l.id::text AS id, ba.account_label AS cuenta, ba.bank AS banco, to_char(l.movement_date, 'YYYY-MM-DD') AS fecha, l.seq,
           l.concept AS concepto, l.amount_in::float AS entra, l.amount_out::float AS sale,
           to_char(ba.comisiones_kepler_desde, 'YYYY-MM-DD') AS corte
      FROM finance.bank_statement_lines l JOIN finance.bank_accounts ba ON ba.id = l.bank_account_id
     WHERE l.tenant_id = ? AND l.movement_date BETWEEN ?::date AND ?::date AND ba.account_label IS NOT NULL`, [tenantId, desde, hasta])).rows
    .map((r: RenglonDescarga & { banco: string; corte: string | null }) => ({ ...r, seq: Number(r.seq), entra: Number(r.entra), sale: Number(r.sale) }));
  const lineas: RenglonDescarga[] = filas;
  const bancoDe = new Map(filas.map((r) => [r.cuenta, t(r.banco) || r.cuenta]));
  // ⭐⭐ `[CB.62.38]` La fecha de corte de cada cuenta, para que el candado de «Finanzas tiene un documento de
  // ese día» deje de frenar después de ella. ⛔ Sale del SQL como **texto** a propósito: leída como columna
  // `date`, `pg` la entrega como objeto `Date` y compararla con `'2026-11-17' < String(fecha)` da `'2' < 'T'`
  // — exactamente el defecto que `fechaDelDial` documenta y que dejó a TODA cuenta sin poder escribir.
  const diales = new Map(filas.map((r) => [r.cuenta, { account_label: r.cuenta, comisiones_kepler_desde: r.corte ?? null }]));
  const conceptoDe = new Map(filas.map((r) => [r.id, t(r.concepto)]));
  const subida = (await db.raw(`SELECT to_char(max(created_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS en FROM finance.bank_statement_files WHERE tenant_id = ?`, [tenantId])).rows[0]?.en ?? null;
  const descarga = { hasta: filas.length ? filas.map((r) => r.fecha).sort().at(-1)! : null, subida_en: subida };
  const { bloques, huerfanos } = bloquesDeTarjeta(lineas);
  const todos: CargoTarjeta[] = [...bloques.flatMap((b) => b.cargos), ...huerfanos];
  if (!todos.length) return vacia(true, null, descarga);

  const cuentas = [...new Set(todos.map((c) => c.cuenta))];
  const fechas = todos.map((c) => c.fecha).sort();
  const [f0, f1] = [fechas[0], fechas[fechas.length - 1]];

  // `[CB.62.9]` ¿El cargo ya quedó casado en la conciliación, y contra qué documento? Escribir el pago en Kepler
  // y que el banco lo reconozca son DOS cosas: entre una y otra corre el motor (`[CB.53]`, por evento). La
  // pantalla lo dice en vez de dejar suponer que escribir cierra el lazo.
  // ⛔ La liga con el libro es exacta —`client_uuid = 'banco:' || line_key`, como lo alimenta `alimentarDelBanco`—,
  // no por importe. Medida el 2026-11-30: 1:1, sin repetidos, resuelve el 94.5 % de los renglones de noviembre.
  const conciliadoDe = new Map<string, { suc: string | null; doc: string; por: string }>(
    ((await db.raw(`
      SELECT l.id, r.kepler_sucursal AS suc,
             btrim(r.kepler_doc_tipo) || ' ' || btrim(r.kepler_doc_folio) AS doc, r.matched_by AS por
        FROM finance.bank_statement_lines l
        JOIN finance.bank_movements bm ON bm.client_uuid = 'banco:' || l.line_key AND bm.deleted_at IS NULL
        JOIN finance.bank_recon_matches r ON r.bank_movement_id = bm.id
       WHERE l.id = ANY(?)`, [todos.map((c) => c.id)])).rows as { id: string; suc: string | null; doc: string; por: string }[])
      .map((r) => [r.id, { suc: r.suc, doc: t(r.doc), por: t(r.por) }]));

  /**
   * `[CB.62.18]` **El renglón del banco, en el libro.** Es la misma liga exacta de arriba, pero SIN pasar por el
   * pareo: un cargo existe en el libro aunque todavía no esté casado, y es justo ése el que hay que poder mirar.
   * Con esto la pantalla ofrece el acceso directo al movimiento en vez de pedir que alguien lo busque por importe.
   *
   * ⛔ Va aparte y no como `LEFT JOIN` de `conciliadoDe`: ahí el `JOIN` con el pareo es lo que define «casado», y
   * aflojarlo convertiría «sin casar» en «casado con null». Son dos preguntas distintas y se preguntan distinto.
   *
   * Medido el 2026-12-01 en prod: de los **1,170** cargos que la pantalla publica, **1,170** tienen su movimiento
   * en el libro. `null` se publica igual, porque un renglón que todavía no pasó al libro no tiene a dónde llevar.
   */
  const movimientoDe = new Map<string, string>(
    ((await db.raw(`
      SELECT l.id, bm.id AS movimiento
        FROM finance.bank_statement_lines l
        JOIN finance.bank_movements bm ON bm.client_uuid = 'banco:' || l.line_key AND bm.deleted_at IS NULL
       WHERE l.id = ANY(?)`, [todos.map((c) => c.id)])).rows as { id: string; movimiento: string }[])
      .map((r) => [r.id, r.movimiento]));

  const acreedorDe = await acreedoresDeLasCuentas(db, cuentas, f1);

  const depositos: DepositoKepler[] = (await db.raw(`
    SELECT sucursal, folio, account_label AS cuenta, importe::float AS importe, to_char(fecha_valor, 'YYYY-MM-DD') AS fecha, coalesce(concepto, '') AS concepto
      FROM analytics.kepler_bank_movements
     WHERE doc_tipo = 'U-A-5' AND signo > 0 AND account_label = ANY(?) AND fecha_valor BETWEEN ?::date - 3 AND ?::date + 3`, [cuentas, f0, f1])).rows
    .map((r: DepositoKepler) => ({ ...r, importe: Number(r.importe) }));

  const pagos: PagoKeplerCapturado[] = (await db.raw(`
    SELECT sucursal, btrim(c6) AS folio, btrim(c45) AS cuenta, c16::float AS importe, to_char(c9, 'YYYY-MM-DD') AS fecha
      FROM kepler_ods.kdm1
     WHERE c2 = 'X' AND c3 = 'D' AND c4 = 26 AND c43 <> 'C' AND btrim(c10) LIKE 'GB%' AND btrim(c45) = ANY(?)
       AND c9 BETWEEN ?::date - 3 AND ?::date + 3`, [cuentas, f0, f1])).rows
    .map((r: PagoKeplerCapturado) => ({ ...r, importe: Number(r.importe) }));

  const terminales = await terminalesDeLaVentana(db, tenantId, cuentas, f1, acreedorDe);
  const { grupos, sinResolver } = gruposPorDiaDeVenta(bloques, (b) => resolverBloque(b, depositos, acreedorDe, terminales));
  const sucursalDe = new Map<string, string>();
  for (const g of grupos) for (const c of g.cargos) sucursalDe.set(c.id, g.sucursal);
  const enKepler = cruzarConKepler(todos.map((c) => ({ ...c, sucursal: sucursalDe.get(c.id) })), pagos);

  // El segundo candado: las comisiones que Finanzas ya puso como renglón 611-003 de una solicitud o un gasto de esa
  // sucursal, aunque todavía no capture sus pagos. Y el tercero: CUALQUIER solicitud o gasto a un banco de esa
  // sucursal fechado ese día de venta, aunque sus importes no casen (Yurécuaro 4-nov: la Suite suma $17.83 y
  // Finanzas tiene un gasto de ese día por $17.32) o el ODS no traiga sus renglones (`kdm6`): se revisa, no se escribe.
  const diasVenta = grupos.map((g) => g.diaVenta).sort();
  const capturas: { sucursal: string; folio: string; fecha: string; total: number; cuenta: string | null; importe: number | null; acreedor: string; marca: string }[] = !grupos.length ? [] : (await db.raw(`
    SELECT m.sucursal, (CASE m.c4 WHEN 10 THEN 'gasto ' ELSE 'solicitud ' END) || btrim(m.c6) AS folio,
           to_char(m.c9, 'YYYY-MM-DD') AS fecha, m.c16::float AS total, btrim(d.c8) AS cuenta, d.c11::float AS importe,
           btrim(m.c10) AS acreedor, coalesce(btrim(m.c26), '') AS marca
      FROM kepler_ods.kdm1 m
      LEFT JOIN kepler_ods.kdm6 d ON d.sucursal = m.sucursal AND d.c2 = m.c2 AND d.c3 = m.c3 AND d.c4 = m.c4 AND d.c5 = m.c5 AND d.c6 = m.c6
     WHERE m.c2 = 'X' AND m.c3 = 'A' AND m.c4 IN (10, 15) AND m.c43 <> 'C' AND btrim(m.c10) LIKE 'GB%'
       AND m.sucursal = ANY(?) AND m.c9 BETWEEN ?::date - 7 AND ?::date + 7`,
  [[...new Set(grupos.map((g) => g.sucursal))], diasVenta[0], diasVenta[diasVenta.length - 1]])).rows;
  const renglones: RenglonGastoCapturado[] = capturas.filter((r) => r.cuenta === CUENTA_COMISION)
    // `[CB.62.48]` El dueño viaja con el renglón, con el MISMO predicado que usa el candado 3 más abajo.
    .map((r) => ({ sucursal: r.sucursal, folio: r.folio, fecha: r.fecha, importe: Number(r.importe), propio: /SUITE SG-/i.test(r.marca ?? '') }));
  // `[CB.62.26]` ⛔⛔ La llave lleva el ACREEDOR, no sólo sucursal y fecha. Sin él, el documento de un banco
  // frenaba los cargos de OTRO: medido el 2026-12-04, los 6 días de la 08 cuyos cargos de la cuenta 4176
  // (`GB004`) estaban bloqueados por las solicitudes 0000543/0000545/0000546/0000547/0000549/0000550 — que son
  // de la cuenta 7744, acreedor `GB001`, y cuyo propio día ya estaba `lista`. **$12,150.81 frenados por
  // documentos que no podían ser su duplicado**: la cuenta por pagar es POR ACREEDOR, así que un gasto a
  // `GB001` no puede duplicar uno a `GB004`. La consulta ya filtraba `c10 LIKE 'GB%'`; sólo no lo proyectaba.
  // `[CB.62.36c]` La etiqueta va con su DUEÑO: lo que lleva la marca `SUITE SG-` lo escribió la Suite, y
  // llamarle «de Finanzas» sería una afirmación falsa. El mapa guarda etiqueta → propia para no perder esa
  // distinción entre la consulta y el motivo (y, de ahí, la nota de la bitácora).
  const delDia = new Map<string, Map<string, boolean>>();
  for (const r of capturas) {
    const k = `${r.sucursal}|${r.fecha}|${r.acreedor}`;
    (delDia.get(k) ?? delDia.set(k, new Map()).get(k)!).set(`${r.folio} ($${Number(r.total).toFixed(2)})`, /SUITE SG-/i.test(r.marca ?? ''));
  }
  // Primero los gastos y luego las solicitudes: que una comisión quede ligada al gasto si existe.
  renglones.sort((a, b) => Number(b.folio.startsWith('gasto')) - Number(a.folio.startsWith('gasto')));
  // ⭐⭐ `[CB.62.50]` Lo que la Suite ya escribió, por IDENTIDAD del cargo. Se lee de su propia bitácora:
  // el `pagos` de cada grupo guarda `{cargo, folio}` con el `id` exacto de la línea del banco. ⛔ Si la tabla no
  // está (una base de prueba sin el módulo), queda vacío y el cruce se comporta como antes — no se inventa nada.
  const yaEscritos = new Map<string, string>();
  // `[CB.135]` Y, del grupo `deposito` de cada día, qué cargos cubrió el gasto que la Suite ya escribió.
  const escritoDelDia = new Map<string, EscritoDelDia>();
  if ((await db.raw(`SELECT to_regclass('finance.bank_commission_kepler_days') AS t`)).rows[0]?.t) {
    const filas = (await db.raw(`
      SELECT gasto_folio, pagos, sucursal, to_char(dia_venta, 'YYYY-MM-DD') AS dia, acreedor, origen, estado
        FROM finance.bank_commission_kepler_days
       WHERE tenant_id = ? AND gasto_folio IS NOT NULL AND pagos IS NOT NULL
         AND dia_venta BETWEEN ?::date - 7 AND ?::date + 7`, [tenantId, desde, hasta])).rows as
      { gasto_folio: string; pagos: ReadonlyArray<{ cargo?: string }> | null; sucursal: string; dia: string; acreedor: string; origen: string; estado: string }[];
    for (const f of filas) {
      for (const p of f.pagos ?? []) if (p?.cargo) yaEscritos.set(String(p.cargo), String(f.gasto_folio).trim());
      if (t(f.origen) === 'deposito') {
        escritoDelDia.set(`${t(f.sucursal)}|${t(f.dia)}|${t(f.acreedor)}`, {
          estado: t(f.estado), gasto_folio: t(f.gasto_folio), cargos: new Set((f.pagos ?? []).map((p) => String(p?.cargo ?? '')).filter(Boolean)),
        });
      }
    }
  }
  const enGasto = cruzarConGastos(grupos.flatMap((g) => g.cargos.filter((c) => c.tipo === 'comision')
    .map((c) => ({ id: c.id, importe: c.importe, sucursal: g.sucursal, diaVenta: g.diaVenta }))), renglones);

  // `[CB.62.9]` **De qué venta salió cada comisión.** El bloque lo sabe —lo abre el depósito de su terminal— y
  // hasta ahora se tiraba al agrupar por día de venta: la pantalla mostraba importes sin decir de qué terminal
  // eran ni contra cuánta venta se cobraron. No se vuelve a leer el texto del banco: se toma del mismo bloque
  // que ya lo leyó (`bloquesDeTarjeta`), que es quien decide a qué depósito pertenece cada cargo.
  const origenDe = new Map<string, { terminal: string; clase: string; deposito_id: string; venta: number }>();
  for (const b of bloques) {
    for (const c of b.cargos) {
      origenDe.set(c.id, { terminal: b.deposito.terminal, clase: b.deposito.clase, deposito_id: b.deposito.id, venta: b.deposito.importe });
    }
  }

  /**
   * Qué dice la conciliación de este cargo. El pago propio llega como «pago 0000250» (así lo publica
   * `cruzarConKepler`) y el match como «X-D-26 0000250»: se compara por el folio y la sucursal, no por el texto.
   */
  const conciliacionDe = (id: string, pagoPropio: string | null, sucursalPago: string | null): Pick<CargoPropuesta, 'conciliado_con' | 'conciliado_con_su_pago'> => {
    const m = conciliadoDe.get(id);
    if (!m) return { conciliado_con: null, conciliado_con_su_pago: null };
    return { conciliado_con: m.doc, conciliado_con_su_pago: esElMismoPago(m.doc, pagoPropio, m.suc, sucursalPago) };
  };

  const vista = (c: CargoTarjeta): CargoPropuesta => ({
    id: c.id, cuenta: c.cuenta, concepto: conceptoDe.get(c.id) ?? '', fecha: c.fecha, importe: c.importe, tipo: c.tipo,
    kepler_pago: enKepler.get(c.id)?.folio ?? null, kepler_sucursal: enKepler.get(c.id)?.sucursal ?? null, kepler_ajuste_centavos: enKepler.get(c.id)?.ajusteCentavos ?? null, kepler_gasto: enGasto.get(c.id)?.folio ?? null, kepler_gasto_propio: enGasto.get(c.id)?.propio ?? null,
    terminal: origenDe.get(c.id)?.terminal ?? null, clase: origenDe.get(c.id)?.clase ?? null,
    ...conciliacionDe(c.id, enKepler.get(c.id)?.folio ?? null, enKepler.get(c.id)?.sucursal ?? null),
    movimiento_id: movimientoDe.get(c.id) ?? null,
  });


  /**
   * La venta con tarjeta de un día: la suma de los depósitos DISTINTOS que abren sus bloques (un depósito paga
   * varios cargos —su comisión y su IVA—, así que sumarlo por cargo lo contaría dos veces).
   * `null` cuando ningún cargo del día tiene su depósito: no se publica un cero que parecería «no vendió».
   */
  const ventaDelDia = (cargos: readonly CargoTarjeta[]): number | null => {
    const vistos = new Map<string, number>();
    for (const c of cargos) {
      const o = origenDe.get(c.id);
      if (o) vistos.set(o.deposito_id, o.venta);
    }
    if (!vistos.size) return null;
    return Array.from(vistos.values()).reduce((s, v) => s + cent(v), 0) / 100;
  };

  const pl = await plantillas(db, [...new Map(grupos.map((g) => [`${g.sucursal}|${g.acreedor}`, { sucursal: g.sucursal, acreedor: g.acreedor }])).values()], hasta);
  // `[CB.135]` `soloAjenas`: el complemento no se frena por los documentos de la propia Suite de ese día (son el
  // gasto que ya escribió); uno de Finanzas sí lo frena, y por eso ni siquiera se arma (`cargosDelComplemento`).
  const armarDia = (g: (typeof grupos)[number], soloAjenas = false): DiaPropuesta => {
    const cargos = g.cargos.map(vista);
    const capturados = cargos.filter((c) => c.kepler_pago).length;
    const suma = (tipo?: 'iva') => cargos.filter((c) => !tipo || c.tipo === tipo).reduce((s, c) => s + cent(c.importe), 0) / 100;
    const p = pl.get(`${g.sucursal}|${g.acreedor}`);
    // `[CB.62.25]` ⛔ Se calcula ANTES del candado y se publica siempre, aunque el día termine frenado: es lo
    // que distingue «incompleto» de «equivocado», y la pantalla lo necesita para no ofrecer borrar lo que está bien.
    const continuar = solicitudQueSeContinua(cargos);
    // `[CB.62.38]` Los documentos que Finanzas tiene de esa fecha y que NO casan con estos cargos. Se publican
    // siempre, frenen o no: después del corte el día se escribe igual, y entonces son la anomalía que se reporta.
    const capturas: CapturaDelDia[] = [...(delDia.get(`${g.sucursal}|${g.diaVenta}|${g.acreedor}`) ?? [])].map(([etiqueta, propia]) => ({ etiqueta, propia }))
      .filter((c) => !soloAjenas || !c.propia);
    // ⛔ `[CB.62.36c]` Lo que se PUBLICA como ajeno es sólo lo de Finanzas: una solicitud nuestra de un
    // intento anterior frena igual (abajo), pero no se reporta como anomalía de nadie más.
    const ajenosDeFinanzas = capturas.filter((c) => !c.propia).map((c) => c.etiqueta);
    const base: Omit<DiaPropuesta, 'estado' | 'motivos' | 'plan'> = { sucursal: g.sucursal, dia_venta: g.diaVenta, origen: g.origen, acreedor: g.acreedor, banco: bancoDe.get(g.cargos[0]?.cuenta ?? '') ?? g.acreedor, total: suma(), iva: suma('iva'), venta: ventaDelDia(g.cargos), cargos, plantilla: p ?? null, continuar: continuar ? { folio: continuar.folio, ...(solicitudPropia(cargos) ? { propia: true as const } : {}) } : null, ajenos_del_dia: ajenosDeFinanzas.length ? ajenosDeFinanzas : null };
    const paraMedir = (): PlanComisionesKepler | null => {
      if (!opciones.armarTodo || !p) return null;
      const r = armarComisionesKepler(g, p);
      return r.ok ? r.plan : null;
    };
    const candado = candadosDelDia(cargos, capturas);
    // ⭐⭐ `[CB.62.38]` **El corte cambia de sentido, y acá es donde se nota.** Hasta hoy, que Finanzas tuviera
    // CUALQUIER documento de esa fecha frenaba el día para siempre, antes y después del cambio de manos. Con D3
    // firmada («finanzas ya no se encarga de esto, sólo observa») eso se invierte: **después del corte de su
    // cuenta, un documento de Finanzas no frena** — el motor escribe lo que falta y la anomalía se reporta con
    // su folio. ⛔ Sólo se levanta ESTE candado (`soloPorFecha`): los otros dos frenan porque escribir
    // duplicaría un pago o un gasto, y eso vale antes y después del corte.
    //
    // ⭐ La prueba negativa no hace falta inventarla: un día ANTERIOR al corte pasa por acá y después lo apaga
    // `dialDeD3Cierra` en el escritor, con el motivo «son atraso de Finanzas». El candado se mueve, no se quita.
    const trasElCorte = !dialDeD3Cierra(cargos, diales);
    const frena = candado && !(candado.soloPorFecha && trasElCorte);
    // `[CB.62.25]` Y el otro candado que se levanta: una solicitud de Finanzas abierta, sin un solo pago y sin
    // gasto. Desde `[CB.62.36]` eso NO lleva a adoptarla: lleva a escribir la nuestra y a nombrar la suya.
    if (frena && !continuar) return { ...base, ...candado, plan: paraMedir() };
    if (!p) return { ...base, estado: 'rechazada', motivos: ['Sin un gasto de comisiones anterior de esta sucursal y banco del cual copiar la plantilla'], plan: null };
    const r = armarComisionesKepler(g, p);
    return r.ok ? { ...base, estado: 'lista', motivos: [], plan: r.plan } : { ...base, estado: 'rechazada', motivos: r.motivos, plan: null };
  };
  // ⭐⭐ `[CB.135]` **El complemento de un día que la Suite ya escribió completo.** La Suite escribe un día con los
  // bloques que ya puede ubicar; los demás se ubican después, cuando la tienda captura su depósito, y entonces el día
  // queda `parcial` para siempre: «no se escribe encima». Si lo ya escrito es todo de la Suite —su gasto, cada pago,
  // ningún documento de Finanzas—, lo que falta se separa en su propio grupo, `complemento`, con su llave y su marca.
  const dias: DiaPropuesta[] = grupos.flatMap((g) => {
    const dia = armarDia(g);
    if (g.origen !== 'deposito' || dia.estado !== 'parcial') return [dia];
    const k = `${g.sucursal}|${g.diaVenta}|${g.acreedor}`;
    const capturas: CapturaDelDia[] = [...(delDia.get(k) ?? [])].map(([etiqueta, propia]) => ({ etiqueta, propia }));
    const ids = cargosDelComplemento(dia.cargos, escritoDelDia.get(k) ?? null, capturas, yaEscritos);
    if (!ids) return [dia];
    const sel = new Set(ids);
    return [
      armarDia({ ...g, cargos: g.cargos.filter((c) => !sel.has(c.id)) }),
      armarDia({ ...g, origen: 'complemento', cargos: g.cargos.filter((c) => sel.has(c.id)) }, true),
    ];
  });
  const antiguedad =(f: string): number => (Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${f}T00:00:00Z`)) / 86_400_000;
  const por_revisar: BloquePorRevisar[] = sinResolver.map(({ bloque, motivo }) => {
    const cargos = bloque.cargos.map(vista);
    const espera = motivo === MOTIVO_SIN_DEPOSITO && antiguedad(bloque.deposito.fecha) <= DIAS_DE_ESPERA && !cargos.some((c) => c.kepler_pago);
    return {
      deposito: { id: bloque.deposito.id, cuenta: bloque.deposito.cuenta, banco: bancoDe.get(bloque.deposito.cuenta) ?? bloque.deposito.cuenta, fecha: bloque.deposito.fecha, importe: bloque.deposito.importe },
      cargos, espera,
      motivo: espera ? 'la sucursal aún no captura este depósito en Kepler (suele tardar de 0 a 5 días)'
        : motivo === MOTIVO_SIN_DEPOSITO ? `${motivo} después de ${Math.round(antiguedad(bloque.deposito.fecha))} días` : motivo,
    };
  });
  const listos = dias.filter((d) => d.estado === 'lista');
  // Cinco montones que no se enciman y suman el total: un día `lista` no tiene ningún cargo capturado (ni pago
  // ni renglón de gasto), y un bloque en espera tampoco.
  const nListos = listos.reduce((s, d) => s + d.cargos.length, 0);
  const nKepler = todos.filter((c) => enKepler.has(c.id)).length;
  const nGastoSinPago = cargosConGastoSinPago(dias);
  const nEspera = por_revisar.filter((b) => b.espera).reduce((s, b) => s + b.cargos.length, 0);
  return {
    medido: true, motivo: null, desde, hasta, descarga, dias, por_revisar, huerfanos: huerfanos.map(vista),
    resumen: {
      cargos: todos.length, listos: nListos, ya_en_kepler: nKepler, gasto_capturado_sin_pago: nGastoSinPago, esperando_sucursal: nEspera,
      por_revisar: todos.length - nListos - nKepler - nGastoSinPago - nEspera,
      monto_listo: listos.reduce((s, d) => s + cent(d.total), 0) / 100,
    },
  };
}

/**
 * `[CB.62.11b]` **El gasto que Finanzas capturó, tal como está vivo en Kepler**, para poder decidir qué pagos
 * le faltan (`pagosQueFaltan`).
 *
 * ⛔ Tres fuentes y ninguna sustituye a la otra:
 *  · `kdm1` — la cabecera: fecha y acreedor. `c43 <> 'C'`, un gasto cancelado no se paga.
 *  · `kdxe` — la cuenta por pagar: `c11` el cargo original, **`c20` el saldo vivo**, `c13` el IVA.
 *    ⭐ El IVA vive ACÁ, no en `kdm6`: medido, los gastos de comisión sólo traen renglones `611-003`.
 *    Y el saldo es el hecho de «sigue sin pagarse»; **nunca** se deriva sumando `kdxf`.
 *  · `kdm6` — los renglones de comisión (`c8 = '611-003'`), con su número y su importe.
 *
 * Devuelve `null` si no hay CxP viva para ese folio: no hay nada que terminar.
 */
export async function leerGastoDeFinanzas(
  db: Db, sucursal: string, folio: string,
): Promise<GastoDeFinanzas | null> {
  const cab = (await db.raw(
    `SELECT to_char(m.c9, 'YYYY-MM-DD') AS fecha, btrim(m.c10) AS acreedor,
            e.c13::float AS iva, e.c11::float AS cargo, e.c20::float AS saldo
       FROM kepler_ods.kdm1 m
       JOIN kepler_ods.kdxe e ON e.sucursal = m.sucursal AND e.c2 = btrim(m.c10)
                             AND e.c3 = 'A' AND e.c4 = 10 AND e.c6 = btrim(m.c6)
      WHERE m.sucursal = ? AND m.c2 = 'X' AND m.c3 = 'A' AND m.c4 = 10
        AND m.c43 <> 'C' AND btrim(m.c6) = ?
      LIMIT 2`, [sucursal, folio])).rows as { fecha: string; acreedor: string; iva: number; cargo: number; saldo: number }[];
  // ⛔ Dos filas para un folio significaría que la llave no identifica: no se adivina cuál.
  if (cab.length !== 1) return null;

  const renglones = ((await db.raw(
    `SELECT d.c7::int AS numero, d.c11::float AS importe
       FROM kepler_ods.kdm6 d
      WHERE d.sucursal = ? AND d.c2 = 'X' AND d.c3 = 'A' AND d.c4 = 10
        AND btrim(d.c6) = ? AND btrim(d.c8) = '611-003' AND d.c9 IS NOT NULL
      ORDER BY d.c7`, [sucursal, folio])).rows as { numero: number; importe: number }[])
    .map((r) => ({ numero: Number(r.numero), importe: Number(r.importe) }));

  const c = cab[0];
  return {
    sucursal, folio, fecha: t(c.fecha), acreedor: t(c.acreedor),
    renglones, iva: Number(c.iva), cargo: Number(c.cargo), saldo: Number(c.saldo),
  };
}
