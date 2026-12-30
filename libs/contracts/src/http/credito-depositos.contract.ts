import type { CobroLlegadaEstado, CobroRenglonBanco } from './cortes-sucursales.contract';
import type { Freshness } from './provenance.contract';

/**
 * `[CAU.8.3]` R-D1 — **Depósitos**: qué cobro de crédito todavía no está en el banco. Ficha y D20–D24 firmadas por Edgar el
 * 2026-12-21 (`FASE_CAU_COBRANZA_AUTOMATICA.md` §8.7). Sólo lee: no escribe en la Suite ni en Kepler.
 *
 * El cobro es el U-A-7 de Kepler no cancelado (`analytics.erp_collections`, `doc_prefix = 'UA0701'`). Que llegó al banco lo
 * dice la conciliación de Bancos (`finance.bank_recon_matches`), con la MISMA pieza que usa Cortes (`[CSU.26]`
 * `SQL_LLEGADA` + `clasificarLlegada`): aquí no hay un segundo buscador.
 */

/**
 * La clase que ve Crédito, derivada de `CobroLlegadaEstado`:
 *  · `en_banco`         la conciliación lo ligó con un renglón del banco.
 *  · `falta_depositar`  el banco ya está cargado DESPUÉS de la fecha del cobro y la conciliación no lo ligó.
 *  · `no_se_sabe`       el banco no está cargado hasta esa fecha, o Bancos no concilia la cuenta de Kepler: todavía no se
 *                       puede decir. ⛔ Nunca se cuenta como «falta».
 *  · `otro`             el cobro se capturó a una cuenta que no es de banco (caja, Caja General, cuenta puente o una cuenta
 *                       sin clase): la conciliación de bancos no lo sigue. ⛔ No cuenta como «en el banco» (auditoría del
 *                       2026-12-21, hallazgo 3: un cobro en Caja General decía «En el banco»).
 */
/**
 * `falta_ligar`: Bancos no lo ligó, pero en el banco hay un depósito del mismo importe y cerca de la fecha que Bancos tampoco ligó a
 * nada. Es un POSIBLE, no una prueba (el importe solo no identifica a nadie): por eso no cuenta como «en el banco» ni como «falta».
 */
export type DepositoClase = 'en_banco' | 'falta_depositar' | 'falta_ligar' | 'no_se_sabe' | 'otro';

/** Un depósito del banco sin ligar, del mismo importe y cerca de la fecha del cobro. */
export interface DepositoPosible {
  /** Alias en Bancos. */
  cuenta: string;
  fecha: string;
  /** Pesos MXN, lo que entró al banco. */
  monto: number;
  concepto: string | null;
}

/** Por qué un cobro cae en `no_se_sabe` (para decirlo en palabras, no con un código). */
/** `sin_documento`: la conciliación no encontró el cobro en Kepler (no hay con qué compararlo). */
export type DepositoMotivoNoSeSabe = 'banco_sin_cargar' | 'cuenta_sin_bancos' | 'sin_documento';

/** Una cuenta y su importe: cuántos cobros y cuánto suman (con impuestos, como el CFDI de pago). */
export interface DepositoCifra {
  cobros: number;
  /** Pesos MXN con impuestos (el U-A-7 es el CFDI de pago: el importe que pagó el cliente). */
  monto: number;
}

export interface DepositoCobro {
  sucursal: string;
  /** Folio del U-A-7 en Kepler. */
  folio: string;
  /** `YYYY-MM-DD` del pago (la fecha del complemento; si no tiene, la del documento). */
  fecha: string;
  /** `YYYY-MM-DD` del documento en Kepler (`kdm1.c9`), la que compara la conciliación contra el libro del banco. */
  fecha_documento: string | null;
  /** Días desde la fecha del pago hasta hoy (hora de México). */
  dias: number;
  cliente_code: string | null;
  cliente_nombre: string | null;
  /** Vendedor del cliente en esa sucursal (`kdud.c12`); `null` si el maestro no lo trae. */
  vendedor_code: string | null;
  vendedor_nombre: string | null;
  /** Pesos MXN con impuestos. */
  monto: number;
  /** Cuenta de tesorería que registró Kepler (`kdm1.c45`, ej. `3660`). */
  cuenta: string | null;
  /** Nombre de esa cuenta en Kepler (`kdb1.c2`, ej. `BAJIO 3660`). */
  cuenta_nombre: string | null;
  /** La cuenta de Bancos que concilia esa cuenta de Kepler (`BB 3660`); `null` si Bancos no la concilia. */
  cuenta_bancos: string | null;
  /** Hasta qué día está cargado el libro de esa cuenta en Bancos (`YYYY-MM-DD`). */
  libro_hasta: string | null;
  clase: DepositoClase;
  /** El estado tal como lo da `clasificarLlegada` (la pieza de Cortes), para quien quiera el detalle. */
  estado: CobroLlegadaEstado;
  motivo: DepositoMotivoNoSeSabe | null;
  /** Los renglones del banco con los que la conciliación lo ligó (vacío si no está en el banco). */
  renglones: CobroRenglonBanco[];
  /** Sólo en `falta_ligar`: los depósitos sin ligar que podrían ser este cobro. */
  posibles: DepositoPosible[];
  /** `true` si el pago es anterior al rango pedido: está aquí porque D22 lo sube arriba siempre. */
  antes_del_rango: boolean;
  /**
   * `[CAU.8.6]` Quién escribió este cobro en Kepler: `suite` si está en la bitácora de altas de la Suite
   * (`finance.bank_customer_payment_kepler_writes`, `escrito`), `mano` si no. «A mano» y no «Crédito»: Kepler no dice quién lo
   * capturó. `null` (o ausente) si la bitácora no se pudo leer: la pantalla dice «Sin dato», nunca «a mano».
   */
  escrito_por?: 'suite' | 'mano' | null;
  /**
   * `[CAU.8.6]` Sólo en un cobro capturado a mano: el folio del cobro de la Suite que podría estar repitiendo (misma sucursal,
   * mismo importe ±50 centavos, de 3 días antes a 5 después del depósito; la regla de `[CAU.1.9]`). Es un POSIBLE duplicado:
   * el importe solo no identifica a nadie. `null` si no hay.
   */
  duplica_a?: string | null;
}

export interface DepositoSucursal {
  sucursal: string;
  en_banco: DepositoCifra;
  falta_depositar: DepositoCifra;
  falta_ligar: DepositoCifra;
  no_se_sabe: DepositoCifra;
  otro: DepositoCifra;
  total: DepositoCifra;
}

/** Una cuenta que recibe cobros de crédito y cuyo libro en Bancos no está al día. */
export interface DepositoCuentaSinDescarga {
  /** Alias en Bancos (`BB 3660`). */
  cuenta_bancos: string;
  libro_hasta: string;
  /** Días hábiles (lunes a viernes) desde `libro_hasta` hasta hoy. */
  dias_habiles: number;
  sucursales: string[];
  /** Los cobros de esa cuenta que hoy no se pueden revisar (en el rango y antes). */
  sin_revisar: DepositoCifra;
}

export interface DepositosRespuesta {
  /** `YYYY-MM-DD`, hora de México. */
  hoy: string;
  desde: string;
  hasta: string;
  /**
   * Desde qué día Bancos concilia los cobros de crédito: antes de esa fecha no se puede decir si un cobro llegó. Medido el
   * 2026-12-21: julio 2 % de los cobros ligados, agosto 96 %.
   */
  conciliacion_desde: string;
  /** Lo de más de este número de días va arriba siempre, aunque quede fuera del rango (D22). */
  dias_viejo: number;
  /** Cuándo se calculó (ISO, con zona). */
  calculado_en: string;
  /** La edad de los cobros de Kepler en la Suite (la tabla del documento). Si no se pudo medir, `unknown`: nunca «al día». */
  freshness: Freshness;
  /** Los cobros del rango, por clase. Control: la suma de las cinco clases da `total`. */
  rango: {
    en_banco: DepositoCifra;
    falta_depositar: DepositoCifra;
    falta_ligar: DepositoCifra;
    no_se_sabe: DepositoCifra;
    otro: DepositoCifra;
    total: DepositoCifra;
  };
  /** Los cobros ANTERIORES al rango (desde `conciliacion_desde`) que no están confirmados en el banco. */
  antes_del_rango: {
    falta_depositar: DepositoCifra;
    falta_ligar: DepositoCifra;
    no_se_sabe: DepositoCifra;
    otro: DepositoCifra;
  };
  /**
   * Las lecturas secundarias que fallaron. Con `vendedores`, ningún renglón trae vendedor (no es que no tenga); con `posibles`,
   * no se buscaron depósitos del mismo importe y algunos «falta depositar» podrían ser «falta ligar»; con `escritos`, no se
   * leyó la bitácora de la Suite y ningún cobro dice quién lo escribió en Kepler. Vacío si todo se leyó.
   */
  no_medido: Array<'vendedores' | 'posibles' | 'escritos'>;
  sucursales: DepositoSucursal[];
  cuentas_sin_descarga: DepositoCuentaSinDescarga[];
  /** Todos los cobros del rango y los de antes del rango que no están confirmados en el banco. */
  cobros: DepositoCobro[];
}
