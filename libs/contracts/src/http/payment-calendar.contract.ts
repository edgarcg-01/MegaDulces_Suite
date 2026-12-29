/**
 * `[TP.16]` Calendario de Pagos — vista semanal y «Ordenar y pagar».
 *
 * Forma de lo que ya devolvían `days/:date/summary` y `days/:date/allocations` (TP.1), ahora con
 * nombre en contratos, más la semana completa y las cuentas de ORIGEN (`finance.bank_accounts`).
 */
import type { CierreKeplerPago } from '../finance/cierre-kepler.contract';
import type { ValidacionPago } from '../finance/validacion-pago.contract';
import type { CfdiDeLaFactura } from '../finance/cfdi-factura.contract';
import type { CuentaGastoDelPago, PolizaEgresoDelPago } from '../finance/momento-poliza.contract';

/**
 * `[TP.18]` `kepler_payable` es la deuda viva de Kepler que NO pasó por Entregas de Compras
 * (servicios, fletes, toda factura sin capturar). No tiene tabla propia: se deriva de
 * `analytics.v_supplier_payables` y su `obligation_id` es un uuid determinístico (ADR-094).
 */
export type PaymentObligationSource = 'budget_expense' | 'financial_commitment' | 'supplier_payable' | 'kepler_payable';
export type PaymentMethod = 'transferencia' | 'cheque' | 'efectivo' | 'cargo_automatico';

/**
 * `[PGP.91]` **Por qué el proveedor concede un descuento AL PAGAR.** Lista cerrada: la misma que
 * el CHECK `ck_pai_discount_reason` de `finance.payment_allocation_items`. Kepler lo formaliza
 * después con una nota de crédito (`X-D-55/56`) o una bonificación (`45`).
 */
export type DiscountReason = 'pronto_pago' | 'volumen' | 'otro' | 'anticipo';
/**
 * Los motivos que se capturan A MANO (el selector del diálogo y el cuerpo de un solo descuento).
 * ⛔ `anticipo` NO está aquí a propósito (`[PGP.120]`): sólo entra como renglón de la lista y con su
 * documento (`anticipo: { sucursal, folio }`), porque un anticipo sin documento no se puede verificar.
 */
export const DISCOUNT_REASONS: readonly DiscountReason[] = ['pronto_pago', 'volumen', 'otro'];
/** `[PGP.91]` El rótulo de cada motivo. Lo comparten la pantalla, el PDF y la ficha: uno solo. */
export const DISCOUNT_REASON_LABEL: Record<DiscountReason, string> = {
  pronto_pago: 'Pronto pago', volumen: 'Volumen', otro: 'Otro', anticipo: 'Anticipo',
};
/**
 * `[PGP.120]` El anticipo (`X-D-60` de Kepler) que se aplica contra una factura del pago: sucursal y
 * folio del documento. Sólo se aplica en SU sucursal (Kepler aplica abono y factura en la misma base:
 * 115 de 115 aplicaciones de 12 meses, medido el 2026-11-13).
 */
export interface AnticipoRef {
  sucursal: string;
  folio: string;
}
/**
 * `[PGP.101]` **Un renglón del descuento al pagar.** Una factura puede llevar VARIOS (pronto pago 3 % +
 * volumen 2 %; pedido de Edgar, 2026-11-09). Cada % va sobre lo que el pago cubre de la factura, con
 * IVA; un descuento en cascada (2 % sobre lo ya descontado) se captura en pesos.
 */
export interface PaymentCalendarDiscountLine {
  reason: DiscountReason;
  amount: number;
  /** Fracción (0.03 = 3 %) sólo si se capturó en %; null si en pesos. */
  rate: number | null;
  note: string | null;
  /** `[PGP.120]` Sólo con `reason = 'anticipo'`: el documento que se aplica. */
  anticipo?: AnticipoRef | null;
}
/**
 * `[PGP.91]` `POST allocations/:id/items/:itemId/descuento` — fija el descuento de una factura ya puesta; 0 lo quita.
 * `[PGP.101]` Con `discounts` se mandan TODOS los renglones (reemplazan a los que había; `[]` lo quita) y
 * los cuatro campos sueltos se ignoran. Sin `discounts`, los campos sueltos son un renglón (el cuerpo de antes).
 */
export interface PaymentCalendarItemDiscountBody {
  discount_amount?: number;
  discount_reason?: DiscountReason | null;
  discount_rate?: number | null;
  discount_note?: string | null;
  discounts?: { discount_amount: number; discount_reason: DiscountReason; discount_rate?: number | null; discount_note?: string | null; anticipo?: AnticipoRef | null }[];
}
/** `[PGP.91]` Lo que devuelve fijar el descuento: el neto nuevo de la factura y el total nuevo del pago. */
export interface PaymentCalendarItemDiscountResult {
  allocation_id: string;
  item_id: string;
  applied_amount: number;
  discount_amount: number;
  amount_assigned: number;
}

/**
 * `[PGP.148]` `POST allocations/:id/ajustar-al-saldo` — baja cada factura del pago a lo que debe HOY en Kepler (nunca
 * sube). Sólo en un pago pendiente, sin autorizar, que no haya salido del banco. Lo que no se ajusta dice por qué.
 */
export interface PaymentCalendarAjusteAlSaldo {
  allocation_id: string;
  /** El total del pago antes y después. */
  antes: number;
  amount_assigned: number;
  ajustadas: { item_id: string; factura: string; antes: number; despues: number }[];
  omitidas: { item_id: string; factura: string; motivo: string }[];
}

/**
 * `[PGP.184]` Lo que devuelve `POST allocations/:id/reprogramar`: el pago nuevo (la fila completa; aquí lo que la
 * pantalla lee) y lo que se hizo si alguna de sus facturas ya debe menos en Kepler (una nota o devolución la bajó):
 * `ajuste_al_saldo` null = nada de más · con `ajustadas` = bajó solo (a un día por venir, D19 b) · sólo `omitidas` =
 * lleva de más y NO se bajó solo (a hoy o a un día pasado, o venía autorizado), con el motivo: lo decide una persona.
 */
/**
 * `[PGP.199]` Lo mínimo que tiene que explicar quien sigue aunque el banco diga que el dinero ya salió. Vive acá, y no
 * del lado del servidor, porque `[PGP.262]` lo pide también la pantalla: el botón se habilita con la MISMA cuenta con
 * la que el servidor acepta, y no con un 10 copiado que puede quedarse viejo.
 */
export const MIN_MOTIVO_AUNQUE_SALIO = 10;

export interface PaymentCalendarReprogramado {
  id: string;
  amount_assigned: number;
  ajuste_al_saldo: PaymentCalendarAjusteAlSaldo | null;
  /** `[PGP.260]` El banco lo devolvió por cuenta cancelada, o se había mandado a otra cuenta (R1.3): el pago movido va sin cuenta destino y hay que prepararlo. */
  cuenta_destino_quitada?: true;
  /**
   * `[PGP.262]` El pago se movió, pero el banco tiene una salida por su importe que **otros pagos pendientes también
   * pueden reclamar**: no se sabe de cuál es, así que no frena y se avisa. `null`/ausente = nada que avisar.
   */
  aviso_salida_ambigua?: string | null;
}

/**
 * `[PGP.260]` R1 — `GET allocations/:id/rebote`: lo que la Suite ve antes de marcar que un pago YA PAGADO rebotó.
 * `puede` = la devolución del banco es de ESTA salida (D1: misma cuenta e importe, hasta 3 días después, y su referencia
 * o la única salida de ese importe) y el documento de pago de Kepler ya está cancelado o no existe (D2). Si no,
 * `motivo_no` dice por qué en palabras de Tesorería. Marcarlo es `POST allocations/:id/fallo` con `reason` (obligatorio).
 */
export interface PaymentCalendarRebote {
  puede: boolean;
  motivo_no: string | null;
  /** R1.4: el pago se marcó con su comprobante y ésta es la salida que se encontró en el banco; null si ya estaba ligada o no hay. */
  salida_del_comprobante?: { fecha: string; importe: number; concepto: string | null } | null;
  /** La devolución que se encontró (también cuando no alcanza: para decir cuál). */
  devolucion: { fecha: string; importe: number; concepto: string | null; referencia: string | null; causa: string | null } | null;
  /** `documento`: los `X-D-26` del pago (puede ser más de uno). `sin_ligar`: un pago vivo de sus facturas que la Suite no ligó. */
  kepler: { estado: 'sin_documento' | 'escribiendo' | 'cancelado' | 'vivo' | 'no_se_ve' | 'sin_ligar'; documento: string | null };
  /** La devolución dice CUENTA CANCELADA: al moverlo, el pago nuevo va sin cuenta destino (`cuenta_destino_quitada`). */
  cuenta_cancelada: boolean;
  /**
   * R1.3: el banco no marcó una devolución, pero hay abonos de ese importe exacto en esa cuenta: se pagó a otra cuenta y lo
   * devolvieron. Lo elige una persona (`deposito_id` en `POST …/fallo`, con un motivo de `MIN_MOTIVO_AUNQUE_SALIO` letras) y el
   * pago movido va sin cuenta destino. `puede`/`motivo_no`: si lo demás (Kepler, reenvío, contrato…) lo deja. Null = ninguno.
   */
  deposito: { puede: boolean; motivo_no: string | null; opciones: PaymentCalendarDepositoDevuelto[] } | null;
}

/** `[PGP.260]` R1.3 — un abono del estado de cuenta que puede ser el dinero que regresó. `contraparte`: quién lo mandó. */
export interface PaymentCalendarDepositoDevuelto { id: string; fecha: string; importe: number; concepto: string | null; contraparte: string | null }

/**
 * `[PGP.263]` R3 (D6) — `GET allocations/:id/no-era-esta-salida`: lo que la Suite ve antes de regresar a pendiente un
 * pago que el banco dio por pagado con una salida que NO era la suya (una comisión del banco o una compra con tarjeta).
 * `puede` = la salida es de esas dos clases, el pago no es el cargo de un contrato y Kepler no tiene un pago vivo de sus
 * facturas. Si no, `motivo_no` dice por qué en palabras de Tesorería. Regresarlo es `POST` al mismo camino con `reason`.
 */
export interface PaymentCalendarNoEraEstaSalida {
  puede: boolean;
  motivo_no: string | null;
  /** La salida que lo marcó pagado; `clase` null = es una transferencia u otra salida que sí pudo ser la suya. */
  salida: { fecha: string; importe: number; concepto: string | null; clase: 'comision' | 'tarjeta' | null } | null;
  kepler: PaymentCalendarRebote['kepler'];
}

/**
 * `[PGP.190]` Preparar un pago que sale en varias transferencias (`POST allocations/:id/preparar-en-transferencias`):
 * UNA cuenta destino (la del catálogo o la CLABE escrita) y, por transferencia, su importe y su cuenta de ORIGEN. Los
 * importes suman exactamente el pago. Cada transferencia se vuelve un pago del mismo día, ya preparado.
 */
export interface PaymentCalendarPrepararEnTransferencias {
  supplier_payment_account_id?: string | null;
  destination_account_text?: string | null;
  transferencias: { amount: number; bank_account_id: string }[];
}

/** `[PGP.190]` Lo que regresa partir: el pago original (es la 1ª parte) y cada parte con su importe y su origen. */
export interface PaymentCalendarPartido {
  original: string;
  /**
   * `[PGP.234]` `payment_method`: cómo sale cada parte (transferencia, cheque o `[PGP.263]` efectivo). Ausente en respuestas
   * de antes. En efectivo `bank_account_id` es null: no sale de ninguna cuenta nuestra.
   */
  partes: { id: string; parte: number; de: number; amount_assigned: number; bank_account_id: string | null; payment_method?: string }[];
}

/**
 * `[PGP.234]` `POST allocations/:id/preparar-en-partes`: el pago sale en varias partes, cada una con su método. La
 * cuenta destino (de las transferencias) es una; un cheque lleva su número y a nombre de quién va; `[PGP.263]` lo que sale
 * en efectivo lleva su caja de salida en vez de una cuenta de origen, y no se busca en el banco.
 */
export interface PrepararEnPartesBody {
  supplier_payment_account_id?: string | null;
  destination_account_text?: string | null;
  partes: {
    payment_method: 'transferencia' | 'cheque' | 'efectivo';
    amount: number;
    /** De qué cuenta nuestra sale (transferencia y cheque; en efectivo no va). */
    bank_account_id?: string | null;
    /** `[PGP.263]` De qué caja sale (sólo efectivo). */
    cash_register_text?: string | null;
    /** El número del cheque (sólo cheque). */
    reference_text?: string | null;
    /** A nombre de quién va el cheque (sólo cheque; de 2 a 60 letras). */
    payee_name_text?: string | null;
  }[];
}

/** `[PGP.190]` «Transferencia k de n» de un pago partido; `grupo` es el id del pago original. */
export interface PaymentCalendarTransferenciaDe {
  grupo: string;
  parte: number;
  de: number;
}

export interface PaymentCalendarDaySummary {
  date: string;
  /** `false` = Presupuestos no fijó capacidad ese día (distinto de capacidad CERO). */
  capacity_defined: boolean;
  authorized_amount: number | null;
  assigned_amount: number;
  remaining_amount: number | null;
  executed_amount: number;
  pending_execution_amount: number;
  exceeded: boolean;
  /** `draft | scheduled | in_prep | released | executing | closed`, o null sin pagos. */
  lot_status: string | null;
}

export interface PaymentCalendarAllocationItem {
  id: string;
  obligation_source: PaymentObligationSource;
  obligation_id: string;
  applied_amount: number;
  beneficiary: string;
  concept: string;
  supplier_id: string | null;
  /** `[TP.16.3]` Sucursal (centro de costo) de la factura; null fuera de facturas de proveedor. */
  branch_code: string | null;
  /**
   * `[PGP.120]` El código del acreedor en Kepler (`kdxe.c2`). Con la sucursal, es la llave para ofrecer
   * sus anticipos sin aplicar. Sólo en facturas derivadas de Kepler vivas; null en las demás.
   */
  payee_code?: string | null;
  /**
   * `[PGP.126]` Es el pago de un anticipo pedido en la Suite (`[PGP.119]`): se paga completo, así que
   * la pantalla no ofrece descuento (el servidor lo rechaza igual). Opcional: quien no lo mande dice «no».
   */
  es_anticipo?: boolean;
  /**
   * `[PGP.58]` La llave del documento (`oblig:<sucursal>|<tipo>|<subtipo>|<folio>`): abre la ficha
   * y pide su evidencia (PDF o foto del comprobante). Sólo el origen derivado (`kepler_payable`)
   * la trae; null en los demás. Opcional para no romper a quien no la mande todavía.
   */
  entity_ref?: string | null;
  /**
   * `[PGP.58]` La referencia que tecleó quien capturó la factura en Kepler (`kdxe.c16`). Captura
   * LIBRE: se rotula «Referencia», nunca «Factura» (`[PGP.12]`). Medido el 2026-11-04: 178 de 182
   * facturas vivas de los pagos pendientes la traen.
   */
  doc_ref?: string | null;
  /**
   * `[PGP.35]` **El ERP ya no debe esta factura.** Sólo puede ser `true` en origen derivado
   * (`kepler_payable`): su etiqueta se rearma desde `analytics.v_supplier_payables`, que filtra
   * `pendiente > 0.005`, así que un documento ausente está saldado — pagado por fuera, o con
   * nota de crédito. Medido 2026-10-29: **27 de 54 líneas** de los pagos vivos.
   *
   * ⛔ Cuando es `true`, `beneficiary` y `concept` vienen en «—»: no hay de dónde sacarlos.
   * La pantalla NO debe leer ese «—» como «beneficiario desconocido».
   */
  kepler_saldada: boolean;
  /**
   * `[PGP.147]` Lo que la factura debe HOY en Kepler (`v_supplier_payables.pendiente`). 0 si está saldada; null si
   * no es factura de Kepler o la API es anterior (NO MEDIDO).
   */
  kepler_debe?: number | null;

  /**
   * `[PGP.36]` **Por qué esta factura está en el día**, con la ventana de pronto pago que ya
   * publica `pronto-pago-ventana.contract.ts`. Sólo el origen derivado (`kepler_payable`) los
   * trae: los demás no tienen factura del ERP detrás.
   *
   * ⚠️ `pronto_estado = null` significa **no aplica** (origen sin factura del ERP). Es distinto
   * de `'sin_medir'`, que significa **no sabemos**, que a su vez es distinto de «no da
   * descuento». Las tres se dicen diferente en pantalla, a propósito.
   *
   * ⚠️ La ventana es **observada, no pactada**. Medido 2026-10-29: la mediana global **no
   * discrimina** (25 días con descuento contra 13 sin él), pero **por proveedor sí** — va de 4
   * días a 68. Por eso se deriva por acreedor y nunca con un promedio general.
   */
  vence: string | null;
  pronto_fecha_limite: string | null;
  pronto_tasa: number | null;
  pronto_beneficio: number | null;
  pronto_estado: 'capturable' | 'por_vencer' | 'fuera_de_ventana' | 'sin_medir' | null;
  /**
   * `[PGP.91]` **El descuento que el proveedor dio AL PAGAR esta factura.**
   *
   * ⭐ `applied_amount` es el NETO que sale del banco; lo que la factura queda **cubierta** es
   * `applied_amount + discount_amount`, y eso es lo que deja de ofrecerse mientras la nota de
   * crédito de Kepler no llega. `discount_amount = 0` y `discount_reason = null` = sin descuento.
   * `discount_rate` es la fracción (0.03 = 3 %) sólo si se capturó en %; null si en pesos.
   */
  discount_amount: number;
  /** `[PGP.101]` Con varios renglones, el motivo del MAYOR; la tasa y la nota sólo con uno (el detalle está en `discount_lines`). */
  discount_reason: DiscountReason | null;
  discount_rate: number | null;
  discount_note: string | null;
  /**
   * `[PGP.101]` Los renglones del descuento, el mayor primero; suman `discount_amount`. `[]` = sin
   * descuento. Un descuento capturado antes de que hubiera varios llega como UN renglón (lo arma el servidor).
   */
  discount_lines: PaymentCalendarDiscountLine[];
  /**
   * `[PGP.108]` La factura con su CFDI (documento de Kepler + RFC + total ±$1 + fecha ±45 días) y si es
   * PUE o PPD: decide la póliza de egreso. Null en gastos y compromisos (no tienen documento de Kepler).
   */
  cfdi?: CfdiDeLaFactura | null;
}

/**
 * `[PGP.41]` **Qué hay que pagar, dicho por el sistema.** Un renglón por acreedor con ventana
 * de pronto pago abierta que cierra dentro de 7 días y beneficio medido.
 *
 * Nace de un pedido de Edgar (2026-10-31): *«te pedí 100 % de automatización, ya el mismo
 * sistema me debe decir qué pago»*. Hasta entonces el Calendario sabía todo esto y **no lo
 * decía solo**: había que abrir el día y apretar «proponer», y la propuesta ordenaba por la
 * factura más vieja, que nunca llega a lo que gana descuento.
 *
 * ⚠️ El descuento es la ventana **OBSERVADA** —lo que de hecho se cobró con ese proveedor—,
 * no una condición pactada: ese dato no existe en ningún sistema. Guía medida, no promesa.
 */
export interface PagoSugerido {
  proveedor_code: string;
  proveedor_nombre: string;
  facturas: number;
  /** Lo que hay que pagarle para capturar el descuento. */
  importe: number;
  /** Lo que se gana si sale dentro de la ventana. */
  gana: number;
  /** Tasa observada (0–1); null si no se pudo medir. */
  tasa: number | null;
  /** Último día en que, históricamente, ese proveedor dio el descuento. */
  cierra: string;
  dias_restantes: number;
  vence_la_mas_vieja: string | null;
  /** Pesos de descuento por peso adelantado. Es lo que hace comparables dos acreedores. */
  rendimiento: number | null;
  /** De `v_supplier_account_proposal`: si su REP timbrado trae una CLABE verificable. */
  cuenta_estado: string;
  /** ⛔ `false` NO es «no se le puede pagar»: es «no se puede preparar una transferencia hoy». */
  se_puede_preparar_hoy: boolean;
  /**
   * `[PGP.53]` La evidencia del descuento, de `mv_supplier_prompt_discount` (12 meses de Kepler):
   * cuántos pagos lo obtuvieron, a cuántos días de la factura (mediana) y cuánto se ganó.
   * `null` si la matvista no tiene al proveedor (no debería: la vista exige ≥ 3 observaciones).
   */
  pagos_con_descuento?: number | null;
  dias_tipicos?: number | null;
  ganado_12m?: number | null;
}

/**
 * `[PGP.48]` Un día YA PASADO que todavía tiene pagos pendientes. Cada pago pendiente aparta el
 * saldo de sus facturas, y la lista de deuda sólo trae lo que tiene saldo libre: esas facturas
 * **desaparecen** de «Agregar facturas» y de la propuesta mientras el pago siga ahí. Medido el
 * 2026-11-03: 23 pagos, $5,696,319.13, en 5 días del 19 al 29-oct, ninguno preparado.
 */
export interface PagosAtrasadosDia {
  date: string;
  /**
   * `[PGP.95]` Los pendientes que Kepler **todavía no** salda: éstos sí están atrasados. Antes
   * contaba todos los pendientes, y 30 de 71 ($6.05 M, medido 2026-11-06) ya estaban pagados.
   */
  pagos: number;
  monto: number;
  /** `[PGP.95]` Los pendientes que Kepler ya saldó por completo: no faltan, se dicen aparte. */
  conciliados: number;
  conciliados_monto: number;
  /**
   * `[PGP.146]` Los pendientes que la descarga del banco ya muestra salidos (y Kepler todavía no salda): tampoco
   * «siguen» por pagar. Auditoría del 2026-11-18: el aviso contaba 65 y 20 ya habían salido. Ausente = API anterior.
   */
  salidos?: number;
  salidos_monto?: number;
}

/**
 * `[PGP.146]` **Lo que dice la descarga del propio banco de un pago pendiente cuyo día ya llegó.** Se LEE de
 * la descarga que Finanzas sube a diario, uno a uno (±$1, ±3 días, la misma regla que marca pagado por el
 * banco); no marca pagado ni escribe en Kepler. Existe porque el estado de cuenta del Calendario sólo recibe
 * la descarga cuando la cuenta «usa el banco»: sin esto, un pago que ya salió se veía «por preparar».
 * - `salio`: la salida está, en una sola cuenta y sin otro pago que la reclame.
 * - `sin_salida`: no está en lo revisado; `sin_cubrir` nombra las cuentas cuya descarga no llega a esos días
 *   (ahí no se puede afirmar nada: puede haber salido de una de ellas).
 * - `no_decide`: el banco no lo decide solo (dos cuentas, dos salidas, otro pago la reclama, cheque o efectivo).
 */
export type SalidaSegunLaDescarga =
  | { estado: 'salio'; fecha: string; cuenta_id: string; cuenta: string; importe: number }
  | { estado: 'sin_salida'; revisadas: number; sin_cubrir: { cuenta: string; hasta: string | null }[] }
  | { estado: 'no_decide'; motivo: string };

/** `[PGP.147]` Un abono que Kepler aplicó a la factura: pago, nota de crédito, devolución o anticipo. */
export interface AbonoQueBajoElSaldo {
  /** `55-0001512`: tipo y folio en Kepler. */
  doc: string;
  clase: string;
  fecha: string | null;
  monto: number;
}

/** `[PGP.147]` Una factura del pago que hoy debe MENOS de lo que el pago le lleva. */
export interface FacturaQueDebeMenos {
  item_id: string;
  factura: string;
  programado: number;
  debe: number;
  de_mas: number;
  /** Lo que Kepler le aplicó, el más nuevo primero: lo que explica por qué debe menos. */
  abonos: AbonoQueBajoElSaldo[];
}

/**
 * `[PGP.147]` **El pago lleva más de lo que se debe** (caso Mondelez, 13-nov: una nota de crédito de $120,000
 * aplicada el 12 y el pago salió completo). Sólo en pagos pendientes; la factura saldada por completo va aparte
 * (`kepler_saldadas`).
 */
export interface DebeMenosDelPago {
  de_mas: number;
  facturas: FacturaQueDebeMenos[];
}

export interface PaymentCalendarAllocation {
  id: string;
  classification: string;
  priority_rank: number | null;
  amount_assigned: number;
  status: string;
  payment_method: PaymentMethod | null;
  /** Cuenta de ORIGEN (la nuestra, de donde sale el dinero). */
  bank_account_id: string | null;
  /** `[TP.16]` Alias legible de la cuenta de origen (p. ej. «BBVA 6721»); null si no se eligió. */
  bank_account_label: string | null;
  /**
   * `[PGP.33]` Clase de la cuenta de origen (`bank` · `cash` · `factoraje`); null si no se eligió.
   * De ella depende **quién ejecuta**: banco y factoraje los dispersa Tesorería, la caja la
   * dispersa Caja General. Medido 2026-10-29: $404,105,108 (87.3 %) salen de banco.
   */
  bank_account_kind: string | null;
  /** Cuenta DESTINO: snapshot del catálogo del proveedor, o texto capturado. */
  destination_account_text: string | null;
  cash_register_text: string | null;
  reference_text: string | null;
  notes: string | null;
  failure_reason: string | null;
  folio: string | null;
  supplier_payment_account_id: string | null;
  /**
   * `[PGP.35]` Cuántas facturas de este pago ya no las debe el ERP, y por cuánto. Un pago con
   * `kepler_saldadas > 0` **fallaría al ejecutarse** (`execute()` revalida el saldo), así que
   * su importe no es deuda viva aunque siga sumando al total del día.
   * Medido 2026-10-29: **11 de 27 pagos, $2,506,811.31 de $6,683,082.26**.
   */
  kepler_saldadas: number;
  kepler_saldadas_importe: number;
  /**
   * `[PGP.36]` **La cuenta de resultados del pago.** `pronto_captura` es el descuento que se
   * gana si se paga hoy; `pronto_deja_pasar`, el de las facturas cuya ventana observada ya pasó.
   *
   * ⛔ «Deja pasar» y no «pierde»: `fuera_de_ventana` significa que se pasó la **mediana de lo
   * que históricamente funcionó**, no que el proveedor lo haya negado. Llamarlo perdido haría que
   * Tesorería dejara de intentarlo.
   */
  pronto_captura: number;
  pronto_deja_pasar: number;
  /**
   * `[PGP.91]` Suma de `discount_amount` de sus facturas: lo que el proveedor descontó al pagar.
   * `amount_assigned` ya es NETO (lo que sale del banco); lo cubierto es la suma de ambos.
   */
  discount_total: number;
  /**
   * `[PGP.94]` **Lo que Kepler hizo con este pago**: si sus facturas quedaron saldadas, con qué
   * documento (folio, fecha, cuenta) y su comprobante PDF. Lo deriva el servidor al leer el día;
   * no se guarda. `null` sólo si el servidor no lo calculó (respuesta vieja): NO MEDIDO.
   */
  kepler_cierre: CierreKeplerPago | null;
  /**
   * `[PGP.104]` Lo que prueba que se pagó (F2, Edgar 2026-11-09): la salida del estado de cuenta + su
   * comprobante (`validarPagos`, `[PGP.103]`). Null en un día por venir (no se ha pagado) o si la API es anterior.
   */
  validacion?: ValidacionPago | null;
  /**
   * `[PGP.146]` Sólo en un pago PENDIENTE cuyo día ya llegó: qué dice la descarga del banco. Null en los
   * demás; ausente = API anterior (NO MEDIDO, no «sin salida»).
   */
  banco_descarga?: SalidaSegunLaDescarga | null;
  /** `[PGP.147]` Sólo en un pago PENDIENTE: lo que lleva de más contra el saldo de hoy en Kepler. Null = nada; ausente = API anterior. */
  debe_menos?: DebeMenosDelPago | null;
  /** `[PGP.190]` Parte de un pago partido en transferencias («transferencia 1 de 2»). Null = pago sin partir; ausente = API anterior. */
  transferencia?: PaymentCalendarTransferenciaDe | null;
  /** `[PGP.234]` A nombre de quién va el cheque (sólo cheque). Null = el nombre de la factura; ausente = API anterior. */
  payee_name_text?: string | null;
  /** `[PGP.107]` La evidencia guardada al marcar Pagado (null = sin marcar, efectivo, o anterior a PGP.107). */
  paid_bank_movement_id?: string | null;
  paid_proof_id?: string | null;
  paid_bank_date?: string | null;
  paid_bank_amount?: number | string | null;
  paid_validated_at?: string | null;
  /**
   * `[PGP.263]` R3: sólo en un pago ya pagado por el banco, qué es la salida que lo marcó pagado — una comisión o una
   * compra con tarjeta, que no pagan a nadie. Null = una salida que sí pudo ser la suya; ausente = API anterior.
   */
  salida_clase?: 'comision' | 'tarjeta' | null;
  /** `[PGP.109]` La póliza de egreso de un pago ya «Pagado»: PUE al pagar, PPD cuando llega el REP. Null si no está pagado. */
  poliza?: PolizaEgresoDelPago | null;
  /** `[PGP.111b]` Sólo pagos de GASTO: la cuenta 52 que Contabilidad ya usó con ese proveedor, o por qué no hay. */
  cuenta_gasto?: CuentaGastoDelPago | null;
  /**
   * `[PGP.113]` **Se autoriza el PAGO, no el día** (Edgar, 2026-11-10: «haremos una a una»). Quién y
   * cuándo; null = sin autorizar. `autorizado` también es true si su día se autorizó completo con la
   * regla vieja. Ausente = API anterior a PGP.113 (NO MEDIDO, no «sin autorizar»).
   */
  authorized_by?: string | null;
  authorized_at?: string | null;
  autorizado?: boolean;
  /** `[PGP.113]` El día en que se programó (AAAA-MM-DD): la bandeja junta pagos de varios días. */
  lot_date?: string;
  /** Quién armó el pago (para que quien autoriza vea si es otra persona). */
  created_by?: string | null;
  items: PaymentCalendarAllocationItem[];
}

/**
 * `[PGP.113]` **La bandeja**: cada pago en su etapa, de todos los días — pendientes y rebotados de
 * cualquier día (los de días pasados son el atraso) y pagados desde `pagados_desde`. Los renglones
 * son los MISMOS que los del día.
 */
export interface PaymentCalendarBandeja {
  pagos: PaymentCalendarAllocation[];
  pagados_desde: string;
  generado: string;
}

/**
 * `[TP.21.1]` **Lo que el libro de Tesorería dice de ESE día.**
 *
 * El Calendario y el *Programa de pagos* no son dos temas: son **la misma línea de tiempo** —el
 * día en que sale el dinero— cortada en dos, con el pasado en un Excel y el futuro en el sistema.
 * Medido el 2026-10-20: el libro llega hasta el **2026-08-28** y el calendario empieza el
 * **2026-10-16**; **0 días en común** y **53 días** en medio de los que ninguna de las dos
 * pantallas dice nada.
 *
 * ⛔ Esto **no casa renglones**: el libro no guarda el folio del pago de Kepler, y casar por
 * monto+mes es lo que produjo los $273 M indefendibles de `[PP.4]`. Acá sólo se **suma por
 * fecha**, que es la única llave que las dos comparten de verdad.
 */
export interface PaymentCalendarDayBook {
  /**
   * Lo que el **ERP** registra que salió ese día. `[PGP.9]` cambió la fuente: era el Excel de
   * Tesorería y pasó a `analytics.erp_supplier_payments`.
   *
   * ⭐ El motivo, medido el 2026-10-24: el Excel llevaba **77 días sin cargarse**, y cuando
   * estaba vivo ya cubría un tercio —agosto: **157 pagos / $17.9 M** en el libro contra
   * **530 / $45.2 M** en el ERP—. Un testigo que alguien carga a mano no es un testigo.
   */
  monto: number;
  n: number;
  /**
   * ⚠️ Cuándo se recalculó por última vez el espejo del ERP, en ISO. **Sin esto, un `0` no se
   * puede leer**: con el espejo fresco significa «no se pagó» (un sábado); con el espejo viejo
   * significa «no sabemos». Es la misma lección que la bandera anterior —`mes_cargado`— movida
   * al eje que corresponde ahora que la fuente llega sola. `null` = no hay con qué fecharlo.
   */
  data_as_of: string | null;
}

export interface PaymentCalendarWeekDay {
  date: string;
  summary: PaymentCalendarDaySummary;
  allocations: PaymentCalendarAllocation[];
  lot_folio: string | null;
  /** `[TP.21.1]` El pasado de este mismo día, según el libro. `null` = no se pudo medir. */
  libro?: PaymentCalendarDayBook | null;
}

export interface PaymentCalendarWeek {
  /** Lunes de la semana (YYYY-MM-DD). */
  from: string;
  /** Domingo de la semana (YYYY-MM-DD). */
  to: string;
  days: PaymentCalendarWeekDay[];
}

/** `[TP.16]` Cuenta de origen elegible para un pago (activa, banco o factoraje; nunca la caja). */
export interface PaymentOriginAccount {
  id: string;
  bank: string;
  account_label: string;
  alias: string | null;
  kind: string;
}

/**
 * `[PGP.19]` La MEJOR prueba documental de un documento por pagar, salga de donde salga.
 *
 * No es un carril: es el resultado de puntuar todos los candidatos (papel adjunto en Compras +
 * CFDI recibido) por cuántas de las 5 señales coinciden —importe, fecha, folio, referencia,
 * RFC— exigiendo siempre un ancla (importe o RFC) y un puntaje mínimo de 3.
 *
 * Medido contra prod el 2026-10-27 sobre 2,917 documentos exigibles: 774 con PDF del proveedor,
 * 367 con sólo UUID fiscal, 1,776 sin nada. Placebo del umbral 3 = 0 (precisión 100%); bajar a
 * umbral 2 sube la cobertura a 59.7% pero el placebo salta a 958, o sea 45% de precisión.
 */
export interface PayableEvidenceRow {
  /**
   * `oblig:<sucursal>|<doc_tipo>|<doc_sub>|<folio>` — la MISMA llave que trae cada obligación en
   * su `entity_ref`. Es lo que deja pegar la evidencia al renglón sin rearmar la clave natural.
   */
  entity_ref: string;
  sucursal: string;
  doc_tipo: string;
  doc_sub: string;
  folio: string;
  proveedor: string;
  pendiente: number;
  /** `pdf` = el documento de verdad · `uuid` = sólo el identificador fiscal, sin archivo. */
  evidencia: 'pdf' | 'uuid' | 'ninguna';
  /** Id del comprobante en `finance.goods_receipt_proofs` (pdf) o UUID del CFDI (uuid). */
  ref_evidencia: string | null;
  /** 3 a 5. Cuántas señales independientes coincidieron. */
  puntaje: number;
  /** Las señales que coincidieron, para poder explicar en pantalla POR QUÉ es ésta. */
  senales: string[];
  /** Por qué no hay evidencia. `null` cuando sí la hay. Nunca se deja el hueco mudo (ADR-056). */
  motivo: string | null;
  /**
   * `[PGP.27]` El RFC del acreedor con el que se buscó, y **de dónde salió**.
   *
   * ⛔ No es cosmético: `nombre` quiere decir que Kepler **no** lo tiene (o lo tiene mal
   * escrito) y lo resolvió un cruce del nombre normalizado contra ContPAQi y los CFDI
   * recibidos. Son 166 documentos por $10,415,534 que antes no encontraban su factura, y la
   * pantalla no puede presentarlos como si el dato viniera del ERP (ADR-056).
   */
  rfc: string | null;
  rfc_fuente: 'kepler' | 'nombre' | 'ninguna';
  /**
   * `[PGP.32]` (ADR-108) **Lo que Kepler tiene capturado, cuando CONTRADICE al comprobante
   * timbrado.** `null` es el caso normal — y también cuando Kepler simplemente no lo tiene o lo
   * tiene mal escrito, que es otra cosa y ya la dice `rfc_fuente`.
   *
   * ⛔ Sin esta columna, `rfc_fuente === 'nombre'` tapaba dos situaciones distintas y el rótulo
   * de la pantalla afirmaba la equivocada: desde `[PGP.31]` el nombre también gana cuando Kepler
   * SÍ tiene un RFC bien formado. Son **18 acreedores · 91 documentos**, J&F y MONDELEZ entre
   * ellos. Decir «Kepler no tiene un RFC utilizable» ahí sería falso.
   */
  rfc_discrepa: string | null;
}

/**
 * `[PGP.231]` Cuántos documentos acepta UNA consulta de evidencia; el servidor recorta en este número. No se pide en
 * tandas más chicas: cada consulta cuesta ~2.2–2.5 s fijos (el hash sobre los CFDI recibidos), así que partirla
 * multiplicaría la espera.
 */
export const EVIDENCIA_REFS_POR_CONSULTA = 200;

/**
 * `[PGP.231]` El cuerpo de `POST finance/payment-calendar/evidencia/consulta`: las llaves `oblig:…` van en el CUERPO.
 *
 * ⛔ Por qué no en la URL (`GET …/evidencia?refs=`): 200 llaves son ~5.7 KB de URL, y el token de sesión lleva los
 * permisos concedidos — el de `superadmin` pesa ~11 KB (239 permisos, medido en prod el 2026-11-26). Juntos pasan los
 * 16 KB de cabeceras de Node y la API contesta **431** sin llegar al controlador: el Calendario se quedaba sin la
 * evidencia de un día de muchas facturas justo para quien más lo usa. El cuerpo no tiene ese límite.
 */
export interface PayableEvidenceQuery {
  refs: string[];
}

/**
 * `[PGP.21]` Un archivo de evidencia, ya firmado y listo para abrir.
 *
 * ⛔ Lo sirve el módulo de Pagos con `FINANCE_PAYMENTS_VER`, NO el de Compras. Medido el
 * 2026-10-27: de los 32 roles que ven Pagos, 3 no tienen `COMPRAS_ENTRADAS_VER`
 * (`finanzas_operativo`, `contabilidad`, `auditor_externo`) — y el primero es Tesorería.
 * Enlazar al endpoint de Compras les habría dado 403 justo a quien paga.
 */
export interface PayableEvidenceFile {
  /** URL prefirmada, de vida corta. No se guarda ni se comparte: se vuelve a pedir. */
  url: string;
  name: string | null;
  /** `factura`, `orden_entrada`, `remision`… — el papel que es. */
  role: string | null;
  kind: string | null;
}

/**
 * `[PGP.30]` **Con qué se le suele pagar a este acreedor.** Propone, no decide.
 *
 * El Calendario pedía método y cuenta de origen a mano, pago por pago. Medido contra prod el
 * 2026-10-28 sobre 4,881 pagos de 316 acreedores: el método es **transferencia en el 92.6 %**,
 * **288 de 316 acreedores (91.1 %)** tienen uno estable, y **250 de 282 (88.7 %)** repiten el del
 * pago anterior.
 *
 * ⛔ **Nada se aplica solo.** La propuesta llega precargada y editable, y viaja con su evidencia
 * (`veces` de `de`, y cuándo fue la última) para que quien paga pueda contradecirla de un vistazo.
 * Un número sin con qué discutirlo no es una propuesta, es una orden disfrazada.
 */
export interface SupplierPaymentHabit {
  /** `catalog.suppliers.id` — la llave con la que el Calendario nombra al beneficiario. */
  supplier_id: string;
  proveedor_code: string;

  /**
   * `estable` trae `metodo_sugerido`; `variable` y `sin_historial` NO proponen.
   *
   * ⛔ Nunca vale `efectivo` ni `cargo_automatico`: Kepler (`kdm1.c31`) no los distingue, así que
   * **la ausencia de propuesta no es evidencia de que no se usen**.
   */
  metodo_estado: 'estable' | 'variable' | 'sin_historial';
  metodo_sugerido: PaymentMethod | null;
  metodo_veces: number | null;
  metodo_de: number | null;
  metodo_ultima_vez: string | null;

  /**
   * `estable` trae `cuenta_origen_id`. Los otros tres explican por qué no, y cada uno dice algo
   * distinto:
   *
   * - ⛔ `caja_general` — **RETIRADO en `[PGP.33]`** (migración `20261029134018`). Existía porque
   *   el selector de origen excluía la caja; esa premisa está medida y es falsa (2,771 pagos,
   *   $54,897,784, salieron de CAJA GENERAL y el propio Kepler los clasifica `tipo_cuenta='caja'`).
   *   Las **116** filas que retenía pasaron a `estable` (111) y `variable` (5), medido contra prod:
   *   las propuestas de cuenta van de **43 a 154**. El valor queda en la unión porque un cliente
   *   viejo puede seguir recibiéndolo del caché de su pestaña; la vista ya no lo emite.
   * - `no_resuelve` — la cuenta existe en Kepler pero no casa con ninguna del catálogo propio
   *   (13 acreedores; `BAJIO 6506` y `BAJIO 5854` difieren en un dígito de las nuestras).
   * - `variable` — paga desde varias y ninguna llega al piso.
   */
  cuenta_estado: 'estable' | 'variable' | 'caja_general' | 'no_resuelve' | 'sin_historial';
  cuenta_origen_id: string | null;
  cuenta_origen_nombre: string | null;
  cuenta_veces: number | null;
  cuenta_de: number | null;

  /**
   * `[PGP.75]` La CLABE destino que traen los comprobantes de pago del propio proveedor (OCR de
   * `finance.supplier_payment_proofs`, ligados a su pago de Kepler). `unica` trae `clabe_sugerida`;
   * `varias` NO propone (es decisión de persona) y dice cuántas son. Ausente = sin comprobantes con
   * CLABE, que no es lo mismo que «no tiene cuenta». Opcional: un backend anterior no lo manda.
   */
  clabe_estado?: 'unica' | 'varias';
  clabe_sugerida?: string | null;
  /** El banco como lo leyó el OCR (texto de la persona/banco, no resolución del código). */
  clabe_banco?: string | null;
  clabe_comprobantes?: number | null;
  clabe_ultima_vez?: string | null;
  clabes_distintas?: number | null;
}

/**
 * `[PGP.125]` **Si la Suite escribe sola el `X-D-26` en Kepler, y dónde.** Antes la pantalla lo decía fijo
 * («la escritura automática está apagada») y desde el 2026-11-14 era falso. Sale de la misma llave que lee el
 * worker que escribe (`KEPLER_PAGO_ESCRITURA`, mismo secreto en la API y en el worker) y de lo que ya escribió.
 */
export interface PaymentCalendarEscrituraKepler {
  /** `KEPLER_PAGO_ESCRITURA=encendida` en el servidor. */
  encendida: boolean;
  /** Servidores de Kepler (`00`…`08`) con pago plantilla: ahí escribe. En los demás se captura a mano. */
  servidores: string[];
  /** El último `X-D-26` que escribió la Suite, o null si todavía ninguno. */
  ultimo: { sucursal: string; folio: string; at: string } | null;
}

/**
 * `[PGP.105]` **El ensayo del pago en Kepler**: el `X-D-26` EXACTO que la Suite escribiría para este
 * pago (armado con el mismo código que escribe, `armarPagoKepler`, con lo que trae la réplica
 * `kepler_ods`), o por qué no se escribiría. No toca Kepler. Si Tesorería ya capturó ese pago a mano,
 * se compara campo por campo: es lo que decide cuándo el ensayo está «en verde» (F3, Edgar 2026-11-09:
 * dos semanas en verde antes de escribir de verdad).
 */
export interface PaymentCalendarEnsayoKepler {
  allocation_id: string;
  /** `listo`: se escribiría tal cual · `bloqueado`: no, y `motivos` dice por qué. */
  estado: 'listo' | 'bloqueado';
  motivos: string[];
  /** El servidor de Kepler donde se escribiría (la sucursal de las facturas, `00`…`08`). */
  servidor: string | null;
  /** `[PGP.111]` Avisos que NO detienen (p. ej. el concepto 007 de un gasto, pendiente de Contabilidad). */
  avisos: string[];
  /**
   * `[PGP.111]` P7: uno o varios `X-D-26` —uno por concepto (sucursal)— para la MISMA transferencia. Vacío si no se
   * pudo armar (ver `motivos`).
   */
  documentos: {
    fecha: string;
    acreedor: string;
    acreedor_nombre: string;
    rfc: string;
    importe: number;
    /** `kdm1.c45`: la cuenta de tesorería de Kepler por la que sale. */
    cuenta_tesoreria: string;
    cuenta_nombre: string | null;
    concepto: string;
    referencia: string;
    iva: number;
    ieps: number;
    aplicaciones: { factura: string; aplicado: number; saldo_antes: number; saldo_despues: number }[];
  }[];
  /** El `X-D-26` que Tesorería capturó a mano para este pago, si ya existe, y si coincide. */
  captura: null | { folio: string; coincide: boolean; diferencias: string[] };
  /** Lo que el adaptador todavía NO escribe (se declara: el ensayo no lo cubre). */
  no_cubierto: string[];
}

/**
 * `[PGP.233]` **Por qué un pago vencido sigue en el Calendario.** La pasada de `[PGP.117]` ya decide esto cada
 * día con `decidirVencido`, pero su resultado sólo existía en el log del worker: en la pantalla, un pago
 * conservado por un testigo (Kepler le abonó, el cheque sigue en tránsito, la descarga no cubre sus días) se veía
 * igual que un descuido. Esto publica la MISMA decisión, sin escribir nada.
 *
 * Medido en prod el 2026-11-27: de 42 pendientes con su día pasado ($8,420,410), 15 ya cumplían la semana y
 * **10 ($1,921,748) estaban retenidos por una sola cuenta** cuya descarga llevaba 8 días sin subirse.
 */
export interface MotivoDeVencidos {
  /** `MotivoConservar` de `pago-vencido.contract` (`banco_sin_medir`, `kepler_pagado`, `cheque_emitido`…). */
  motivo: string;
  pagos: number;
  monto: number;
}

/** Una cuenta de banco cuya descarga atrasada impide afirmar que un pago no salió, con lo que detiene. */
export interface CuentaQueFrena {
  cuenta: string;
  /** Último día que cubre su descarga; `null` = nunca se ha subido. */
  hasta: string | null;
  pagos: number;
  monto: number;
}

export interface VencidosConMotivo {
  hoy: string;
  /** Los días que espera la regla antes de liberar (`DIAS_PARA_LIBERAR`). */
  dias_para_liberar: number;
  /** Cuántos pagos vencidos revisó la regla (los que ya cumplieron la espera). */
  revisados: number;
  /** Por qué se conserva cada uno, agrupado. Vacío = no hay vencidos que decidir. */
  retenidos: MotivoDeVencidos[];
  /** Las cuentas cuya descarga detiene la medición, de la más atrasada a la menos. */
  cuentas_que_frenan: CuentaQueFrena[];
  /** Los que la regla SÍ liberaría en la próxima pasada (debería ser 0 casi siempre: corre con cada aviso). */
  liberables: { pagos: number; monto: number };
}
