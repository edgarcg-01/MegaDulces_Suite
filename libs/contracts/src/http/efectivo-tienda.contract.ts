/**
 * `[CB.132.1]` — **El efectivo de las tiendas, leído por su llave** (`finance/bank/efectivo-tienda`). Sólo lee.
 *
 * Plan: docs/IMPLEMENTACION/FASES/FASE_CB_ANEXO_EFECTIVO_DE_TIENDA_2026-12-09.md §8 y §9.4 (ficha firmada por Edgar el
 * 2026-12-10: D1 pestaña nueva junto a «Cobros de tarjeta», D2 ventana de 7 días; **D7, el 2026-12-26**: siete dígitos).
 * La tienda deposita el efectivo de su venta con la referencia de siete dígitos `SSMMDDV` (sucursal, mes y día de la
 * venta, y el verificador Luhn de los seis anteriores, DEF1 a + D7). Esto lee esa llave en cada
 * renglón del banco y la contrasta con dos testigos: el efectivo del arqueo de ese día y el cobro que la tienda sigue
 * tecleando en Kepler. ⛔ No escribe nada en Kepler (eso es C2, detrás de su interruptor por sucursal).
 */

/** Cómo llegó el efectivo al banco, según el concepto del renglón. */
export type CanalEfectivoDto = 'ventanilla' | 'practicaja' | 'cajero';

/** La llave que trae el renglón del banco. */
export interface LlaveEfectivoDto {
  sucursal: string;
  dia_venta: string;
  /** Los siete dígitos tal como llegaron, verificador incluido. */
  texto: string;
}

/**
 * El testigo de un depósito con llave: el cobro (`U-A-5`) que la tienda tecleó por el mismo importe en la misma cuenta
 * (±3 días), y los días de venta de los cortes a los que lo aplicó.
 */
export interface TestigoEfectivoDto {
  sucursal: string;
  folio: string;
  /** Días de venta de los cortes que recibió el cobro (del arqueo; si no, la fecha del corte). */
  dias_venta: string[];
  /** La misma sucursal que la llave y su día está entre los del cobro. */
  coincide: boolean;
}

export interface DepositoEfectivoDto {
  /** El renglón del banco (`finance.bank_statement_lines.id`). */
  renglon_banco: string;
  /** El movimiento del libro de Bancos, si ya pasó al libro. */
  movimiento: string | null;
  banco: string;
  /** La etiqueta de la cuenta en la Suite (`account_label`). */
  cuenta: string;
  fecha_banco: string;
  /** Lo que abonó el banco: efectivo de una venta, con impuestos. */
  importe_con_impuestos: number;
  canal: CanalEfectivoDto;
  concepto: string;
  /** `null` = el renglón no trae una llave válida. */
  llave: LlaveEfectivoDto | null;
  /** `null` cuando no hay llave, o cuando no hay un solo cobro de la tienda que lo pruebe (ver `cobros_candidatos`). */
  testigo: TestigoEfectivoDto | null;
  /** Con llave: cuántos cobros de la tienda podrían ser el suyo (0 = la tienda todavía no lo tecleó; 2 o más = no se elige). */
  cobros_candidatos: number | null;
}

/** Un día de venta de una sucursal que recibió depósitos con su llave. */
export interface DiaEfectivoDto {
  sucursal: string;
  dia_venta: string;
  /** El efectivo que espera el arqueo de ese día (suma de `kdpv_folio_caja.c15`); `null` = el arqueo no tiene el día. */
  efectivo_arqueo: number | null;
  /** Lo depositado con esa llave, dentro de los renglones leídos. */
  depositado: number;
  depositos: number;
  /** `depositado − efectivo_arqueo`; `null` si el arqueo no tiene el día. */
  diferencia: number | null;
}

export interface EfectivoTiendaDto {
  /** Fechas del banco leídas (inclusive). */
  desde: string;
  hasta: string;
  /** El renglón más nuevo de la descarga entre todas las cuentas (`null` = sin descarga en el rango). */
  descarga_hasta: string | null;
  /** La ventana de la llave: el día de venta va de 0 a este número de días antes del depósito (D2). */
  ventana_dias: number;
  resumen: {
    depositos: number;
    importe: number;
    con_llave: number;
    importe_con_llave: number;
    /** Días de venta cuyo depósito no es el efectivo del arqueo (diferencia distinta de cero o arqueo sin el día). */
    dias_que_no_cuadran: number;
    /** Depósitos con llave cuyo cobro de la tienda dice otra sucursal u otro día. */
    testigos_que_no_coinciden: number;
  };
  /** Los días de venta con llave; los que no cuadran, primero. */
  dias: DiaEfectivoDto[];
  /** Todos los depósitos en efectivo del rango; los que traen llave, primero. */
  depositos: DepositoEfectivoDto[];
}

/* ───────────────────────── `[CB.132.3]` — La referencia con la que deposita la tienda ───────────────────────── */

/** Un día de venta con efectivo que la tienda puede depositar, y el número que teclea para ése. */
export interface DiaParaDepositarDto {
  /** Clave de la sucursal; la pantalla la NOMBRA (`| sucursal`), nunca la numera. */
  sucursal: string;
  dia_venta: string;
  /** La referencia `SSMMDDV` de ese día y esa tienda, armada por `referenciaDeTienda()`. */
  referencia: string;
  /**
   * El efectivo que el arqueo cuenta para ese día, con impuestos (suma de `kdpv_folio_caja.c15`).
   * `null` cuando NINGÚN corte del día cerró todavía: su cero no está medido y no se pinta como $0.00 (regla 19).
   */
  efectivo_con_impuestos: number | null;
  cortes: number;
  /** Cuántos de esos cortes siguen sin cerrar: con uno o más, lo contado todavía puede subir. */
  cortes_sin_cerrar: number;
}

export interface ReferenciasDeDepositoDto {
  /** Los días de venta ofrecidos, del más nuevo al más viejo; sólo los que tienen arqueo. */
  dias: DiaParaDepositarDto[];
  /** Las sucursales que el alcance del usuario deja ver, en orden. */
  sucursales: string[];
  /** Cuántos días atrás llega la ventana de la llave (D2): un depósito de hoy sólo prueba estos días. */
  ventana_dias: number;
  /** El día más nuevo con arqueo entre los ofrecidos (`null` = ninguno): la edad del dato. */
  arqueo_hasta: string | null;
}
