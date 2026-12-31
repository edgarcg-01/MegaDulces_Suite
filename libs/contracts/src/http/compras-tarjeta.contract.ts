/**
 * `[CB.113]` Las compras con la tarjeta empresarial (`finance/bank/compras-tarjeta`, `[CB.112]`): lo que la Suite propone
 * para cada una, lo que escribió en Kepler y lo que espera a una persona. La misma forma que arma el servidor
 * (`libs/finance/src/lib/bank/compras-tarjeta/compras-tarjeta.motor.ts` → `leerEstado`): el controlador declara este
 * tipo, así que si el servidor cambia y esto no, el chequeo de tipos lo dice.
 */

/** Un renglón del reparto del gasto: concepto, cuenta y texto de Kepler, proyecto, departamento e importe con IVA. */
export interface ParteRepartoDto {
  concepto: string;
  cuenta: string;
  texto: string;
  proyecto: string;
  departamento: string;
  importe: number;
}

/** Lo que sugiere la historia (la sucursal de la tarjeta, el acreedor del comercio) y con cuánta evidencia. */
export interface VotoDto { valor: string; evidencia: number; de: number }

/** Una factura recibida del comercio. `freno`: lo que la norma fiscal dice que impide usarla (sólo al confirmar). */
export interface FacturaRecibidaDto {
  uuid: string;
  rfc: string;
  total: number;
  fecha: string;
  serie?: string;
  folio?: string;
  freno?: string | null;
  /** La forma de pago SAT que trae la factura («28» débito, «04» crédito). */
  forma_pago?: string | null;
  /** `[CB.114]` Si es de casetas: cuál de sus cruces es esta compra. `total` es el de la factura entera, con todos sus cruces. */
  cruce?: { caseta: string; dia: string; importe: number };
}

export type FacturaDeLaCompraDto =
  | { estado: 'una'; factura: FacturaRecibidaDto }
  | { estado: 'ninguna' }
  | { estado: 'varias'; candidatas: FacturaRecibidaDto[] };

/** La compra, leída del renglón del banco. `tarjeta`: sólo los últimos 4 dígitos. */
export interface CompraTarjetaDto {
  id: string;
  cuenta: string;
  fechaBanco: string;
  fechaCompra: string;
  /** De dónde salió la fecha de la compra: del concepto del banco o, si no la traía, del día del cargo. */
  fechaDe: 'concepto' | 'banco';
  importe: number;
  rfc: string;
  tarjeta: string;
  comercio: string;
}

export interface RepartoPropuestoDto {
  partes: ParteRepartoDto[];
  de: { sucursal: string; folio: string; fecha: string };
  base: 'tarjeta_y_comercio' | 'tarjeta';
  evidencia: number;
  de_total: number;
}

export interface PropuestaCompraDto {
  compra: CompraTarjetaDto;
  sucursal: VotoDto | null;
  acreedor: VotoDto | null;
  factura: FacturaDeLaCompraDto;
  reparto: RepartoPropuestoDto | null;
  /** En palabras: lo que la Suite no sabe. Vacío = se escribe sola. */
  pendientes: string[];
  /**
   * `[CB.114]` La factura ya tiene su gasto en Kepler: cuál es y qué falta (casi siempre, su pago). `null` = no. Confirmarla
   * escribiría el gasto dos veces, así que no se ofrece: el servidor la rechazaría.
   */
  gasto_previo?: string | null;
  /**
   * `[CB.116]` A ese gasto sólo le falta el pago y la Suite lo registra sola con la siguiente carga del estado de cuenta (si
   * `no_se_escribe_sola` es `null`). `null` = no: lo resuelve una persona en Kepler.
   */
  pago_de_gasto?: { sucursal: string; solicitud: string; gasto: string } | null;
}

export type EstadoEscrituraCompraDto =
  | 'confirmada' | 'escribiendo' | 'escrito' | 'en_duda' | 'rechazado' | 'reintento' | 'declarado' | 'cedido';

/** Lo que se confirmó de una compra y lo que pasó al escribirla. */
export interface EscrituraCompraDto {
  id: string;
  estado: EstadoEscrituraCompraDto;
  sucursal: string;
  acreedor: string;
  partes: ParteRepartoDto[];
  factura: string | null;
  sin_factura: boolean;
  unidad: string | null;
  /** Quién confirmó: una persona, o «SUITE (automático)» si la escribió sola. */
  confirmado_por: string;
  confirmado_en: string;
  solicitud: string | null;
  gasto: string | null;
  pagos: string[];
  intentos: number;
  proximo_intento: string | null;
  nota: string | null;
  escrito_en: string | null;
}

/**
 * - `ya_en_kepler`: ya está en Kepler; no se escribe.
 * - `detenida`: el renglón no se deja leer (sin RFC, sin tarjeta); la captura Finanzas.
 * - `fuera_del_frente`: no es combustible ni casetas; la captura Finanzas.
 * - `por_confirmar`: la Suite la armó; si no le falta nada, se escribe sola.
 * - `confirmada`: tiene confirmación (de una persona o de la Suite).
 */
export type EstadoCompraTarjetaDto = 'ya_en_kepler' | 'detenida' | 'fuera_del_frente' | 'por_confirmar' | 'confirmada';

/** Una forma de reparto ya usada en la sucursal, escalada al importe de la compra. */
export interface OpcionRepartoDto {
  partes: ParteRepartoDto[];
  /** Cuántos gastos de esa sucursal usaron esa forma en la historia (con cualquier tarjeta). */
  veces: number;
  /** La sucursal donde se usó esa forma. */
  sucursal: string;
  /** Cuántas formas distintas tiene esa sucursal: «las N más usadas de M». */
  formas_en_sucursal: number;
}

/**
 * Por qué una compra sin confirmar no se escribiría sola en la siguiente carga (`null` = sí se escribe sola, o cuando una
 * persona resuelva lo que le falta). `sucursal_apagada`, `cuenta_de_finanzas` y `antes_del_cambio` (también en las
 * incompletas) las captura Finanzas; `apagada` y `vieja` las confirma una persona; `factura_frenada` se decide en
 * Facturas fuera de norma; `no_pasa`: no pasa la entrega que hace el escritor.
 */
export type PorQueNoSeEscribeSolaDto = 'apagada' | 'sucursal_apagada' | 'cuenta_de_finanzas' | 'antes_del_cambio' | 'vieja' | 'factura_frenada' | 'no_pasa';

export interface CompraTarjetaConEscrituraDto {
  /** El renglón de la descarga del banco. */
  id: string;
  cuenta: string;
  banco: string;
  /** El tipo de la cuenta de la tarjeta («bank» = débito). */
  tipo_cuenta?: string | null;
  fecha_banco: string;
  /** Con IVA: lo que cobró el banco. */
  importe: number;
  estado: EstadoCompraTarjetaDto;
  motivo: string | null;
  kepler_pago: { sucursal: string | null; doc: string } | null;
  compra: CompraTarjetaDto | null;
  /** `[CB.118]` Qué era la tarjeta el día de la compra y quién la traía (`nombre: null` = se queda en la sucursal). `null` = nadie lo ha confirmado. */
  asignacion?: { uso: string; sucursal: string; nombre: string | null } | null;
  /**
   * La factura del comercio que casa con la compra (mismo RFC, importe al centavo, ±3 días), **se proponga o no la
   * compra**: una que Kepler ya tiene no lleva propuesta y su factura se perdía. `propuesta.factura` es esta misma.
   */
  factura: FacturaDeLaCompraDto;
  propuesta: PropuestaCompraDto | null;
  escritura: EscrituraCompraDto | null;
  opciones_reparto: OpcionRepartoDto[];
  /** En las compras sin confirmar: por qué no se escribiría sola. `null` = se escribe sola (o al resolverse lo que falta). */
  no_se_escribe_sola: PorQueNoSeEscribeSolaDto | null;
}

export interface ComprasTarjetaDto {
  /** `false` = no se pudo medir: la lista vacía NO significa «nada pendiente». */
  medido: boolean;
  motivo: string | null;
  desde: string;
  hasta: string;
  compras: CompraTarjetaConEscrituraDto[];
  /** Cuántas y cuánto (con IVA) por estado. */
  resumen: Record<EstadoCompraTarjetaDto, { compras: number; importe_con_iva: number }>;
  historia: { gastos: number; desde: string };
  configuracion: {
    /** El freno global: sin él no se escribe nada. */
    encendida: boolean;
    /** La propuesta completa se escribe sola, sin confirmación. */
    automatico: boolean;
    sucursales_encendidas: string[];
    /** Las cuentas que ya escribe la Suite, y desde cuándo. */
    cuentas: { cuenta: string; desde: string }[];
  };
  /** Cuántas hay en la bitácora de la ventana, por estado. */
  escrituras: Partial<Record<EstadoEscrituraCompraDto, number>>;
}

/** Lo que manda la pantalla al confirmar (o corregir) una compra. */
export interface ConfirmarCompraTarjetaBody {
  statement_line_id: string;
  kepler_branch: string;
  creditor: string;
  parts: ParteRepartoDto[];
  /** La factura que ampara la compra; `null` sólo con `without_invoice: true`. */
  invoice_uuid: string | null;
  without_invoice?: boolean;
  unit?: string | null;
}

export type ConfirmarCompraTarjetaDto = { ok: true; escritura: EscrituraCompraDto } | { ok: false; motivos: string[] };
