/**
 * `[CSU.51]` R1 — **Depósitos por identificar**: de cada depósito del banco, de qué tienda y día, de qué cliente, o que no
 * es venta. Se dice UNA vez, en la Suite, en lugar del libro del banco en Drive (ficha firmada: anexo FB de CSU §17).
 *
 * ⛔ Nada de aquí trae el saldo de una cuenta (D15 de BFU): la persona ve sus depósitos, no cuánto hay en el banco.
 */

/**
 * En qué lista está (D10, firmada 2026-12-16): la gestora, las tiendas; telemarketing, los clientes; Tesorería, el resto.
 * Crédito y Cobranza identifica a los clientes que no son de telemarketing **en la misma lista**: el depósito no dice de
 * cuál de las dos áreas es el cliente, así que separarlas sería adivinar.
 */
export const COLAS_DE_DEPOSITO = ['tiendas', 'telemarketing', 'tesoreria'] as const;
export type ColaDeDeposito = (typeof COLAS_DE_DEPOSITO)[number];

/** Cómo entró el dinero, por lo que escribió el banco. */
export type CanalDeDeposito = 'tarjeta' | 'efectivo' | 'transferencia' | 'otro';

/** Con qué se supo. `persona` = alguien lo dijo aquí; lo demás lo resolvió la Suite. */
export type FuenteDeIdentificacion = 'kepler' | 'terminal' | 'referencia' | 'banco' | 'persona';

/** Una parte de la venta de una tienda: casi siempre una; dos o más cuando el depósito junta varios días. */
export interface ParteDeTienda {
  sucursal: string;
  /** El día de la VENTA, no el del depósito. `null` = todavía no se sabe (la tarjeta de fin de semana). */
  dia_venta: string | null;
  /** Con impuestos, en pesos. Las partes suman el depósito al centavo. */
  importe: number;
}

export type DestinoDelDeposito =
  | {
      tipo: 'tienda';
      partes: ParteDeTienda[];
      /** Sólo cuando el día no se sabe: entre qué días de venta está (`YYYY-MM-DD`, en orden). */
      dias_posibles: string[];
    }
  | { tipo: 'cliente'; sucursal: string; cliente: string }
  /** `categoria` es un código de `finance.movement_categories` (traspaso, devolución, préstamo…). */
  | { tipo: 'no_es_venta'; categoria: string };

/** Lo que una persona puede contestar cuando un depósito no es venta: códigos de `finance.movement_categories`, con su nombre en pantalla. */
export const MOTIVOS_NO_ES_VENTA = {
  traspaso_entre_cuentas: 'Traspaso entre cuentas',
  prestamo_recibido: 'Préstamo',
  ingreso_devolucion: 'Devolución de un proveedor',
  devolucion_spei: 'SPEI devuelto',
  otro_abono_del_banco: 'Otro abono del banco',
} as const;
export type MotivoNoEsVenta = keyof typeof MOTIVOS_NO_ES_VENTA;

/** Hasta cuántos días se leen de una vez, y cuántos se piden si nadie dice otra cosa. */
export const MAX_DIAS_DE_DEPOSITOS = 62;

/** Cuántos depósitos se contestan o se pasan con un clic. */
export const MAX_DEPOSITOS_POR_CLIC = 200;

/** Cuántos trae una búsqueda (clientes, o depósitos por su importe). Si llega al tope, la pantalla lo dice. */
export const MAX_POR_BUSQUEDA = 20;

/** Una cuenta de cliente de Kepler. El nombre puede faltar en su ficha. */
export interface ClienteDeKepler {
  sucursal: string;
  cliente: string;
  nombre: string | null;
}

/** Lo que el banco dice de un depósito, ya leído: lo que la persona compara contra su ficha. */
export interface DepositoDelBancoDto {
  /** El renglón de la descarga (`finance.bank_statement_lines.id`). */
  id: string;
  banco: string;
  cuenta: string;
  /** El día que entró al banco, `YYYY-MM-DD`. */
  fecha: string;
  /** Con impuestos, en pesos. */
  importe: number;
  /** «Efectivo en ventanilla», «Transferencia de Banamex»… */
  como_entro: string;
  /** El folio que imprime la ficha o el comprobante. `null` = el banco no lo trae. */
  referencia: string | null;
  /** Lo que escribió quien depositó o transfirió. */
  dice: string | null;
  /** El texto del banco, completo. */
  texto: string;
}

export interface DepositoPorIdentificarDto extends DepositoDelBancoDto {
  cola: ColaDeDeposito;
  /** La cuenta recibe de sucursales y de clientes: puede no ser de esta lista. */
  puede_ser_de_otro: boolean;
  /** La clave que tecleó quien depositó, cuando no alcanza para resolverlo solo, y de qué clientes es. */
  pista: { texto: string; clientes: ClienteDeKepler[] } | null;
  /** Alguien lo pasó a esta lista. */
  pasado: { por: string; en: string; nota: string | null } | null;
}

/** Un clic de una persona: uno o varios depósitos con la misma respuesta, o pasados a la misma lista. */
export interface RespuestaRecienteDto {
  act_id: string;
  ids: string[];
  importe: number;
  /** `null` = no dijo de quién son: los pasó a `pasado_a`. */
  destino: DestinoDelDeposito | null;
  pasado_a: ColaDeDeposito | null;
  cliente_nombre: string | null;
  en: string;
}

/** Una cuenta cuyo estado de cuenta no llega hasta donde ya debería: sus depósitos de después no están en la lista. */
export interface CuentaAtrasadaDto {
  banco: string;
  cuenta: string;
  /** El último día que cubre lo subido. `null` = nunca se ha subido. */
  hasta: string | null;
}

/**
 * `[CSU.51]` R1.1 — Días del rango en que el saldo de una cuenta no sigue de un archivo al otro (el cuadre de Bancos): le
 * faltan movimientos, y sus depósitos de esos días no están en la lista. `desde` = `hasta` cuando es un solo día.
 */
export interface HuecoDelEstadoDeCuentaDto {
  banco: string;
  cuenta: string;
  desde: string;
  hasta: string;
}

export interface DepositosPorIdentificarDto {
  desde: string;
  hasta: string;
  /**
   * Hasta qué día del rango hay estado de cuenta de las cuentas de esta lista (lo que cubre el archivo, no el último depósito).
   * `null` = de esos días no hay nada subido, y «no falta ninguno» sería falso.
   */
  descarga_hasta: string | null;
  /** Las cuentas de esta lista a las que les falta el estado de cuenta más nuevo. */
  atrasadas: CuentaAtrasadaDto[];
  /** `[CSU.51]` R1.1 — Días en medio de lo subido en que le faltan movimientos a una cuenta de esta lista. */
  huecos?: HuecoDelEstadoDeCuentaDto[];
  /** Las listas que puede ver quien pregunta, con lo que falta en cada una. */
  colas: { cola: ColaDeDeposito; faltan: number }[];
  cola: ColaDeDeposito;
  depositos: DepositoPorIdentificarDto[];
  /** De esta lista y este rango: cuántos no necesitaron a nadie (los resolvió la Suite o ya estaban capturados en Kepler) y cuántos identificó alguien. */
  solos: number;
  por_persona: number;
  /** Las sucursales que existen, para elegir. */
  sucursales: string[];
  /** Lo último que identificó o pasó quien pregunta, en cualquiera de sus listas, y que todavía se puede deshacer. */
  ultimos: RespuestaRecienteDto[];
}

/**
 * Contra Kepler. `coincide` y `distinto`: los dos lo saben · `falta`: aquí se sabe y allá no está capturado ·
 * `capturado`: sólo lo sabe Kepler (aquí nadie lo dijo y el banco no lo dice) · `sin_dato`: la cuenta no se concilia con
 * Kepler todavía, así que nadie ha buscado su documento. ⛔ No es «falta»: no se sabe.
 */
export type EstadoEnKepler = 'coincide' | 'distinto' | 'falta' | 'capturado' | 'sin_dato';

export interface DepositoIdentificadoDto extends DepositoDelBancoDto {
  cola: ColaDeDeposito;
  /** `null` = Kepler lo tiene casado con un documento que no dice de qué es. */
  destino: DestinoDelDeposito | null;
  cliente_nombre: string | null;
  fuente: FuenteDeIdentificacion;
  /** Con qué se supo: la terminal, la referencia, el folio de Kepler o quién lo dijo. */
  evidencia: string | null;
  /** Sólo si lo dijo una persona. */
  persona: { act_id: string; por: string; en: string } | null;
  en_kepler: EstadoEnKepler;
  kepler: { documento: string; folio: string; destino: DestinoDelDeposito | null; cliente_nombre: string | null } | null;
  /** Kepler lo tiene en un día de venta posterior al depósito: su documento está mal fechado o casado con otro. */
  dia_imposible: boolean;
}

export interface DepositosIdentificadosDto {
  desde: string;
  hasta: string;
  /** Como en la otra lista, de todas las de quien pregunta: con `null`, «ninguno» sería falso. */
  descarga_hasta: string | null;
  colas: ColaDeDeposito[];
  depositos: DepositoIdentificadoDto[];
  sucursales: string[];
}

/** Lo que contesta una persona. Con varios depósitos a la vez, la venta es de un solo día y entera. */
export type RespuestaDePersona =
  | { tipo: 'tienda'; sucursal: string; dias: { dia_venta: string; importe?: number | null }[] }
  | { tipo: 'cliente'; sucursal: string; cliente: string }
  | { tipo: 'no_es_venta'; categoria: string };

export interface IdentificarDepositosDto {
  ids: string[];
  respuesta: RespuestaDePersona;
  /** Al corregir UN depósito: el `act_id` de la respuesta que se ve en pantalla, o `null` si lo vigente no lo dijo una persona. */
  corrige?: string | null;
}

export type MotivoNoGuardado = 'ya_identificado' | 'invalido' | 'no_existe';

export interface DepositoNoGuardadoDto {
  id: string;
  motivo: MotivoNoGuardado;
  /** En palabras, para la pantalla. */
  detalle: string;
  /** Con `ya_identificado`: quién ganó y qué dijo. */
  actual: { act_id: string; por: string; en: string; destino: DestinoDelDeposito; cliente_nombre: string | null } | null;
}

/** Uno por uno: lo que no se pudo no detiene a los demás. */
export interface ResultadoDeIdentificarDto {
  /** `null` = no se guardó ninguno. */
  act_id: string | null;
  guardados: string[];
  no_guardados: DepositoNoGuardadoDto[];
}

export interface PasarDepositosDto {
  ids: string[];
  a: ColaDeDeposito;
  nota?: string | null;
}

export interface DeshacerIdentificacionDto {
  act_id: string;
  /** Sin esto se deshace el clic completo. */
  ids?: string[];
}

export interface ResultadoDeDeshacerDto {
  /** Los depósitos que volvieron a su lista. Vacío = otra persona ya los había deshecho o corregido. */
  deshechos: string[];
}

/** `search?amount=`: los que nadie ha identificado con ese importe exacto, en una lista que no es la de quien busca. */
export interface DepositosPorImporteDto {
  importe: number;
  /** Cuántos hay con ese importe. Vienen los primeros `MAX_POR_BUSQUEDA`. */
  total: number;
  depositos: DepositoPorIdentificarDto[];
}
