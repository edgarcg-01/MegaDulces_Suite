/**
 * `[CB.103.1]` — **La lectura de los cobros de terminal que la Suite escribe en Kepler** (`finance/bank/cobros-terminal`).
 *
 * Plan: docs/IMPLEMENTACION/FASES/FASE_CB_ANEXO_DEPOSITOS_DE_TERMINAL.md §4 C2. Sólo lee: la escritura la hace la pasada
 * del worker con cada carga del banco, bajo un interruptor por sucursal (`KEPLER_COBRO_TERMINAL_ESCRITURA_<NN>`). Ver =
 * `FINANCE_BANK_VER`, como los traspasos. La pantalla (`[CB.104]`) se construye sobre esto: lo escrito, lo detenido con
 * su motivo, y si la escritura de cada sucursal está encendida.
 */

/** El estado de un depósito en la bitácora (`finance.bank_terminal_kepler_writes.status`). */
export type EstadoCobroTerminalDto = 'escribiendo' | 'escrito' | 'cedido' | 'rechazado' | 'en_duda' | 'apagado';

/** Por qué el detector no probó el día de venta de un grupo de depósitos (`MotivoDia` de `[CB.102]`). */
export type MotivoDiaDetenidoDto =
  | 'cajas_abiertas' | 'descarga_incompleta' | 'sin_combinacion' | 'varias_combinaciones' | 'demasiadas_combinaciones'
  | 'deposito_en_dos_dias' | 'la_tienda_ya_lo_tecleo' | 'corte_no_existe' | 'corte_debe_menos';

/** Un renglón de la bitácora: lo que la Suite hizo con un depósito. */
export interface EscrituraCobroTerminalDto {
  id: string;
  /** El renglón del banco (la llave). */
  renglon_banco: string;
  /** El movimiento del libro de Bancos (para abrirlo), si ya pasó al libro. */
  movimiento: string | null;
  sucursal: string;
  /** La clave de tesorería en Kepler (`kdm1.c45`). */
  cuenta: string;
  fecha_banco: string;
  dia_venta: string;
  /** Con impuestos: es lo que abonó el banco. */
  importe_con_impuestos: number;
  /** La referencia del cobro en Kepler (`kdm1.c11`): `SUITE-DT-…`. */
  referencia: string;
  estado: EstadoCobroTerminalDto;
  /** El `U-A-5` que cubre el depósito: el de la Suite (`escrito`) o el de la tienda (`cedido`). */
  folio: string | null;
  poliza: number | null;
  /** Qué pasó, en llano. */
  nota: string | null;
  intentos: number;
  siguiente_intento: string | null;
  escrito_en: string | null;
  actualizado_en: string;
  /** `[CB.136.1]` Con qué se probó su día de venta; lo escrito antes de la regla de calendario es `combinacion`. */
  prueba?: PruebaDelDiaDto;
}

/** `[CB.104]` Un depósito del banco que espera a que su día se pruebe (para abrir el día en la pantalla). */
export interface DepositoDetenidoDto {
  renglon_banco: string;
  movimiento: string | null;
  fecha_banco: string;
  /** La cuenta del banco, como la nombra la Suite. */
  cuenta: string;
  /** La clase de tarjeta que dice el banco (crédito, débito, …). */
  clase: string;
  /** Con impuestos: es lo que abonó el banco. */
  importe_con_impuestos: number;
}

/** Un día cuyo día de venta no se probó, con su motivo y los depósitos que esperan. */
export interface DiaDetenidoDto {
  sucursal: string;
  dia: string;
  motivo: MotivoDiaDetenidoDto;
  detalle: string;
  /** Cuántos depósitos trae el detector para ese día: los del día o los candidatos, según `renglones_son`. */
  depositos: number;
  /**
   * `[CB.104]` Qué son los `renglones`: `del_dia` = la combinación ya probada (la tienda lo tecleó, o falta o sobra el
   * corte); `candidatos` = los depósitos de los cinco días siguientes entre los que se buscó, sin éxito o con más de una
   * respuesta (los mismos depósitos son candidatos de varios días: NO se suman); `ninguno` = el día se detuvo antes de
   * buscar (cajas abiertas, falta la descarga).
   */
  renglones_son: 'del_dia' | 'candidatos' | 'ninguno';
  /** `[CB.104]` Lo que suman los depósitos del día, con impuestos. `null` si no son del día (candidatos o ninguno). */
  importe_con_impuestos: number | null;
  /** `[CB.104]` La tarjeta que registró el POS ese día (`c16 + c17` del arqueo), con impuestos: el peso del día. */
  tarjeta_del_dia_con_impuestos: number | null;
  /** `[CB.104]` Los depósitos, del más viejo al más nuevo. */
  renglones: DepositoDetenidoDto[];
}

/** La escritura de una sucursal: encendida, o qué falta para encenderla (sin intentar escribir). */
export interface ConfiguracionCobroTerminalDto {
  sucursal: string;
  encendida: boolean;
  motivos: string[];
}

/**
 * `[CB.136.1]` **El calendario del banco** (`[CB.102.3]`): los días inhábiles declarados y hasta cuándo. Fuera de
 * `desde`–`hasta` la regla no se aplica y el día sólo se prueba con el banco y el POS, sin aviso: por eso se publica.
 * `desde`/`hasta` en `null` = nadie lo declaró (no es «sin feriados»).
 */
export interface CalendarioCobroTerminalDto {
  desde: string | null;
  hasta: string | null;
  /** `YYYY-MM-DD` de lunes a viernes en que el banco no abona. */
  inhabiles: string[];
  /** Las sucursales con la regla de calendario encendida. */
  sucursales: string[];
}

/** `[CB.136.1]` Con qué se probó el día de venta de un cobro escrito. */
export type PruebaDelDiaDto = 'calendario' | 'combinacion';

/** `[CB.103.3]` Con qué se vio que la tienda volvió a cobrar un depósito: las mismas tres reglas del candado, al revés. */
export type ReglaCobroDobleDto = 'mismo_importe' | 'sumado' | 'rotulo_en_el_corte';

/** Un `U-A-5` de la tienda, en el Kepler de su sucursal. */
export interface CobroDeLaTiendaDto {
  sucursal: string;
  folio: string;
  /** Con impuestos. En el rótulo, lo que aplicó a ese corte. */
  importe_con_impuestos: number;
}

/**
 * `[CB.103.3]` **Un depósito que la Suite cobró en Kepler y que la tienda volvió a cobrar**: el corte quedó sobrecobrado
 * y alguien tiene que cancelar uno de los dos. Puede ser un aviso falso (dos importes que coinciden por azar): por eso
 * trae el cobro de la tienda con su importe, para descartarlo de un vistazo.
 */
export interface CobroDobleTerminalDto {
  renglon_banco: string;
  movimiento: string | null;
  sucursal: string;
  fecha_banco: string;
  dia_venta: string;
  /** Con impuestos: es lo que abonó el banco. */
  importe_con_impuestos: number;
  /** El `U-A-5` de la Suite. */
  folio_suite: string;
  cobros_de_la_tienda: CobroDeLaTiendaDto[];
  regla: ReglaCobroDobleDto;
  /** Qué se vio, en llano. */
  detalle: string;
}

/** `[CB.103.6]` Un documento que aplicó dinero a un corte (en el Kepler de la sucursal). */
export interface AplicacionAlCorteDto {
  /** `U-A-5`, `U-A-7`, …. */
  documento: string;
  folio: string;
  /** Con impuestos: lo que ese documento aplicó al corte. */
  aplicado_con_impuestos: number;
  /** Cómo lo rotuló quien lo tecleó (`kdm1.c11`). */
  referencia: string;
}

/**
 * `[CB.103.6]` **Un corte que quedó cobrado de más por la tarjeta que la Suite ya cobró**: la tienda le aplicó su
 * depósito de efectivo al corte completo (efectivo y tarjeta) después de que la Suite le aplicó la tarjeta. Otra caja
 * del mismo día quedó debiendo lo mismo; la tienda reasigna el sobrante en Kepler.
 */
export interface CorteCobradoDeMasDto {
  sucursal: string;
  /** El folio del corte (`U-D-23-1`). */
  corte: string;
  /** `Caja k-f`: la caja y el turno. */
  referencia: string;
  /** El día de venta del corte, por el arqueo; `null` si el arqueo no lo nombra. */
  dia_venta: string | null;
  /** Con impuestos, todos. */
  importe_con_impuestos: number;
  aplicado_con_impuestos: number;
  /** Cuánto pasa del corte, hasta la tarjeta que aplicó la Suite. */
  de_mas_con_impuestos: number;
  tarjeta_suite_con_impuestos: number;
  folios_suite: string[];
  cobros_de_la_tienda: AplicacionAlCorteDto[];
  /**
   * `[CB.103.7]` Quién lo corrige: `suite` = tiene plan y el reasignador está encendido en esa sucursal (se corrige con la
   * siguiente pasada); `tienda` = no, con el porqué en `motivo` (sin una sola caja destino con el mismo cobro, o apagado).
   */
  correccion: { por: 'suite' | 'tienda'; motivo: string | null };
}

/**
 * `[CB.103.3]` El vigía del cobro doble sobre lo que la Suite escribió en el rango. Sin bitácora, `null` en todo (NO
 * MEDIDO). `fuera_de_la_ventana` = escritos cuyo depósito no estaba en lo leído: no se vigilaron, y no cuentan como
 * limpios.
 */
export interface VigiaCobrosDoblesDto {
  vigilados: number | null;
  fuera_de_la_ventana: number | null;
  cobros_dobles: CobroDobleTerminalDto[] | null;
  /** `[CB.103.6]` Los cortes de los días de venta del rango que quedaron cobrados de más. `null` sin bitácora. */
  cortes_cobrados_de_mas: CorteCobradoDeMasDto[] | null;
}

export interface CobrosTerminalKeplerDto {
  desde: string;
  hasta: string;
  /**
   * `false` si la bitácora todavía no existe en esta base: entonces lo que hizo la Suite NO se sabe y sus cifras van
   * `null` (nunca 0: cero diría «la Suite no escribió nada»). Lo del banco y el detector sí se mide.
   */
  medido: boolean;
  motivo: string | null;
  configuracion: ConfiguracionCobroTerminalDto[];
  /** `[CB.136.1]` El calendario del banco con que se prueba el día de venta, y dónde se usa. */
  calendario?: CalendarioCobroTerminalDto;
  resumen: {
    /** Depósitos de terminal en la descarga del rango. */
    depositos: number;
    /** Con su día de venta probado por el banco y el arqueo, juntos. */
    con_dia_probado: number;
    escritos_por_la_suite: number | null;
    cedidos_a_la_tienda: number | null;
    rechazados: number | null;
    en_duda: number | null;
    /** Probados, de una sucursal encendida, que la siguiente pasada intentará. */
    por_escribir: number | null;
  };
  escrituras: EscrituraCobroTerminalDto[];
  detenidos: DiaDetenidoDto[];
  /** `[CB.103.3]` Lo que la Suite escribió y la tienda volvió a cobrar. */
  vigia: VigiaCobrosDoblesDto;
}
