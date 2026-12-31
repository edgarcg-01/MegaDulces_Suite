/**
 * `[CAU.1.4]` — **Los cobros de clientes que el banco prueba, en sombra** (`GET finance/bank/cobros-clientes`). Sólo lee.
 *
 * Plan: docs/IMPLEMENTACION/FASES/FASE_CAU_COBRANZA_AUTOMATICA.md §3 R1. Para cada depósito del rango, lo que la Suite
 * propondría (cliente, factura exacta y forma de pago, o por qué va a mano) y, al lado, lo que la persona ya tecleó en
 * Kepler: el testigo de la semana en sombra (CAU.1.5). Nada aquí escribe. Ver = `FINANCE_BANK_VER`, como los demás de
 * Bancos. Todos los importes son lo que abonó el banco: **con impuestos**.
 */

/** Por qué un depósito no tiene propuesta (`MotivoAMano` de `propuesta-cobro.ts`). */
export type MotivoCobroAManoDto =
  | 'sin_referencia' | 'varios_codigos' | 'codigo_desconocido' | 'rfc_no_identifica' | 'sin_factura_exacta'
  | 'varias_facturas_exactas' | 'varias_cuentas' | 'forma_de_pago_desconocida' | 'factura_no_fiscal' | 'importe_invalido';

/**
 * Lo que dice Kepler de una propuesta (el testigo, CAU.1.5):
 * - `coincide`: la persona registró ese cliente, esa factura y ese importe, dentro de ±5 días del depósito.
 * - `otra_factura`: la persona cobró a ese cliente ese importe, pero aplicado a otra factura.
 * - `otro_cliente`: un cobro de ese importe en esas fechas, pero a otro cliente.
 * - `otra_forma_de_pago`: ese cliente, esa factura y ese importe, pero Kepler dice otra forma de pago que la que lee la
 *   Suite del banco (2026-12-15: la persona capturó efectivo un «SPEI Recibido»). El complemento declara la forma.
 * - `sin_cobro`: todavía nadie lo registró (lo que la Suite cobraría primero).
 */
export type TestigoKeplerDto = 'coincide' | 'otra_factura' | 'otro_cliente' | 'otra_forma_de_pago' | 'sin_cobro';

/** El cobro de Kepler con el que se comparó la propuesta. */
export interface CobroKeplerDto {
  sucursal: string;
  /** Folio del U-A-7 (`kdm1.c6`). */
  folio: string;
  cliente: string;
  /** Con impuestos. */
  total: number;
  /** FechaPago del complemento (`kdfe33pagm1.c7`) o, si no tiene, la fecha del documento. */
  fecha_pago: string;
  /** Forma de pago del complemento (`01` efectivo, `03` transferencia), si lo tiene. */
  forma_pago: string | null;
  facturas: string[];
}

export interface CobroClienteDto {
  /** El renglón del banco (su llave): la llave de idempotencia de la escritura que vendrá (CAU.1.3). */
  renglon_banco: string;
  fecha_banco: string;
  /** Con impuestos: lo que abonó el banco. */
  importe: number;
  /** El texto del banco del que se leyó la referencia o el RFC, si se leyó algo. */
  evidencia: string | null;
  estado: 'lista' | 'a_mano';
  motivo: MotivoCobroAManoDto | null;
  /** Cómo se reconoció al cliente. `[CAU.8.12]` `persona`: lo asignó Crédito. */
  por: 'codigo' | 'rfc' | 'persona' | null;
  sucursal: string | null;
  cliente: string | null;
  /** El nombre del cliente en la ficha de Kepler de SU sucursal (`kdud.c3`); null = la ficha no lo tiene. */
  cliente_nombre: string | null;
  /** En `a_mano`, las cuentas candidatas que sí se reconocieron: la persona no empieza de cero. */
  cuentas: Array<{ sucursal: string; cliente: string; nombre: string | null }>;
  /** La factura que cuadra exacta (sólo en `lista`). */
  factura: { folio: string; fecha: string; saldo: number } | null;
  /** `01` efectivo · `03` transferencia (sólo en `lista`). */
  forma_pago: '01' | '03' | null;
  /** El testigo de Kepler. En `lista`, contra la propuesta; en `a_mano`, sólo `coincide` (Crédito ya lo tecleó: `[CAU.4.1]`) o `null`. */
  testigo: TestigoKeplerDto | null;
  cobro_kepler: CobroKeplerDto | null;
  /** `[CAU.1.3]` Lo que la Suite hizo con este depósito en Kepler (su bitácora); null = nada todavía. */
  registro: RegistroDeLaSuiteDto | null;
  /**
   * `[CAU.1.3]` Si se puede registrar desde aquí: lista, Kepler sin cobro, sin registro previo de la Suite, forma de pago
   * medida y la sucursal activa. Si no, `bloqueo` dice lo único que lo impide y que la persona necesita saber.
   */
  registrable: boolean;
  bloqueo: 'sucursal_inactiva' | 'forma_de_pago' | null;
  /**
   * `[CAU.4.5]` Sólo en el detalle del cliente: el depósito no cuadra con una sola factura, el cliente es esta cuenta,
   * Kepler no tiene un cobro suyo por este importe, la sucursal registra desde la Suite y el banco dice la forma de
   * pago. Entonces la persona lo reparte entre `open_invoices` y la Suite lo registra.
   */
  splittable?: boolean;
}

/** `[CAU.4.5]` Una factura fiscal viva de la cuenta, para repartir un depósito. Importes con impuestos. */
export interface OpenInvoiceDto {
  /** `doc_code-folio`, como lo pide Kepler (`UD0801-0001171`). */
  docto: string;
  folio: string;
  date: string;
  due_date: string | null;
  amount: number;
  /** Lo que le queda hoy. */
  balance: number;
  /**
   * `[CAU.4.5]` Con qué método la timbró Kepler: `PPD`, `PUE`, o `null` sin timbre. Ausente = no se leyó. Sólo una `PPD`
   * lleva complemento de pago: Kepler no acepta las demás en un cobro CFDI.
   */
  payment_method?: string | null;
}

/** `[CAU.4.5]` Lo que la persona escogió: la cuenta y cuánto va a cada factura (`docto` como en `OpenInvoiceDto`). */
export interface CobroAllocationDto {
  branch: string;
  customer: string;
  invoices: Array<{ docto: string; amount: number }>;
}

/** `[CAU.1.3]` El renglón de la bitácora del alta, como lo ve la pantalla. */
export interface RegistroDeLaSuiteDto {
  estado: 'escribiendo' | 'escrito' | 'cedido' | 'rechazado' | 'en_duda' | 'apagado';
  folio: string | null;
  nota: string | null;
}

export interface CobrosClientesDto {
  desde: string;
  hasta: string;
  /** Depósitos (abonos) del banco en el rango, ya cargados en la Suite. */
  depositos: number;
  /** Sólo los que tienen propuesta, más los a mano que sí traen algo legible (no los `sin_referencia`). */
  renglones: CobroClienteDto[];
  /** `[CAU.1.3]` Las sucursales donde hoy se puede registrar desde aquí. */
  registro_activo: string[];
  resumen: {
    listas: number;
    a_mano: Partial<Record<MotivoCobroAManoDto, number>>;
    testigo: Record<TestigoKeplerDto, number>;
  };
  /** Cuándo se recalculó la cartera de la que salen los saldos (`computed_at` más reciente). */
  cartera_al: string | null;
  /** `[CAU.1.6]` Los cobros de la Suite que Kepler no timbró, de cualquier fecha (no dependen del rango). */
  sin_timbre: CobroSinTimbreDto[];
}

/**
 * `[CAU.1.6]` Un cobro que la Suite registró en Kepler y que, pasadas las horas de `CobrosSinTimbreDto.desde_horas`,
 * sigue sin timbre: no tiene su nodo de pago (`kdfe33pagm1`) en el ODS y Kepler no lo canceló. Kepler no vuelve a timbrar
 * un cobro ya escrito: se cancela en Kepler y se registra a mano.
 */
export interface CobroSinTimbreDto {
  /** La llave del renglón del banco (la de la bandeja). */
  renglon_banco: string;
  /** Fecha del depósito, `YYYY-MM-DD`. */
  fecha_banco: string;
  sucursal: string;
  /** El folio del cobro `U-A-7` en Kepler, 7 dígitos. */
  folio: string;
  cliente: string;
  cliente_nombre: string | null;
  /** La factura que pagaba, `UD0801-0001234`. */
  factura: string;
  /** Con impuestos: lo que entró al banco. */
  importe: number;
  forma_pago: string;
  /** Cuándo la Suite lo dio de alta (ISO). */
  registrado_en: string;
  /** Horas desde el alta, enteras. */
  horas: number;
}

/**
 * `[CAU.1.7]` Los pagos del banco de UN cliente, para su detalle en Crédito (`GET finance/bank/cobros-clientes/cliente/
 * :sucursal/:cliente`): los depósitos de los últimos `dias` que traen su código o su RFC, con la misma propuesta,
 * testigo y registro que la bandeja de Bancos. Crédito trabaja en Crédito: aquí ve y registra sin cambiar de pantalla.
 */
export interface CobrosDeClienteDto {
  sucursal: string;
  cliente: string;
  desde: string;
  hasta: string;
  /** Días hacia atrás que se leyeron. */
  dias: number;
  /** Los depósitos donde esta cuenta es la propuesta o una de las candidatas. */
  renglones: CobroClienteDto[];
  /** Las sucursales donde hoy se puede registrar desde la Suite. */
  registro_activo: string[];
  /** Sus cobros de la Suite que Kepler no timbró (de cualquier fecha). */
  sin_timbre: CobroSinTimbreDto[];
  /** `[CAU.4.5]` Sus facturas fiscales vivas, de la más vieja a la más nueva: entre ellas se reparte un depósito. */
  open_invoices: OpenInvoiceDto[];
}

/** `[CAU.1.6]` Lo que contesta `GET finance/bank/cobros-clientes/sin-timbre` (la campana). */
export interface CobrosSinTimbreDto {
  cobros: CobroSinTimbreDto[];
  /** A partir de cuántas horas sin timbre se avisa. */
  desde_horas: number;
}

/**
 * `[CAU.1.3]` Lo que contesta `POST finance/bank/cobros-clientes/:line_key/registrar`. `escrito`: la Suite lo dio de alta
 * y Kepler lo timbró · `cedido`: Kepler ya lo tenía (lo tecleó una persona) · `ya_estaba`: se había registrado antes
 * (doble clic) · `rechazado`: no se escribió nada, con su motivo · `en_duda`: se mandó y la respuesta no se leyó; se
 * verifica en Kepler antes de repetir · `apagado`: el interruptor de la sucursal · `no_listo`: el depósito no tiene
 * propuesta lista · `ocupado`: otra persona lo está registrando · `ensayado`: corrió sin `DocNew`.
 */
export type EstadoRegistroCobroDto =
  | 'escrito' | 'cedido' | 'ya_estaba' | 'rechazado' | 'en_duda' | 'apagado' | 'no_listo' | 'ocupado' | 'ensayado';

export interface RegistroCobroClienteDto {
  estado: EstadoRegistroCobroDto;
  /** El folio del cobro `U-A-7` en Kepler, 7 dígitos. */
  folio: string | null;
  uuid: string | null;
  motivo: string | null;
}

/**
 * `[CAU.1.7]` Un depósito ya está en Kepler: lo tecleó la persona igual, o lo registró la Suite. Lo que Kepler dice
 * DISTINTO no cuenta. Una sola regla para el servidor (lo que espera a Crédito) y la vista (lo que sólo se cuenta).
 * `[CAU.4.1]` Un depósito a mano cuyo cobro ya tecleó Crédito en Kepler (`testigo: 'coincide'`) también ya está.
 */
export function cobroYaEnKepler(x: Pick<CobroClienteDto, 'estado' | 'testigo' | 'registro'>): boolean {
  if (x.estado === 'a_mano') return x.testigo === 'coincide';
  if (x.estado !== 'lista') return false;
  if (x.testigo === 'otra_factura' || x.testigo === 'otro_cliente' || x.testigo === 'otra_forma_de_pago') return false;
  return x.testigo === 'coincide' || x.registro?.estado === 'escrito' || x.registro?.estado === 'cedido';
}

/** `[CAU.1.7]` Un cliente con depósitos del banco que Kepler aún no tiene (o tiene distinto). */
export interface PagoPendienteDeClienteDto {
  sucursal: string;
  cliente: string;
  cliente_nombre: string | null;
  /** Depósitos listos que Kepler no tiene igual. */
  depositos: number;
  /** Con impuestos: lo que entró al banco. */
  importe: number;
  /** De ellos, en los que Kepler dice otra cosa o un intento quedó a medias. */
  revisar: number;
  /** De ellos, los que se pueden registrar desde la Suite (sucursal encendida). */
  registrables: number;
  /** `[CAU.4.5]` De ellos, los que no cuadran con una sola factura y Crédito reparte entre sus facturas vivas. */
  por_repartir?: number;
}

/**
 * `[CAU.1.7]` Los clientes con pagos del banco por registrar en Kepler (`GET finance/bank/cobros-clientes/pendientes`), para
 * la lista de Crédito: la misma bandeja de Bancos, contada por cliente. Los que van a mano no se cuentan (la Suite no sabe
 * a qué factura iban ni si ya se aplicaron).
 */
export interface PagosPendientesDto {
  desde: string;
  hasta: string;
  dias: number;
  clientes: PagoPendienteDeClienteDto[];
}

/**
 * `[CAU.1.8]` Un cobro que la Suite intentó registrar en Kepler (la bitácora), con lo que pasó. `escrito`: lo registró
 * la Suite · `cedido`: Kepler ya lo tenía · `rechazado`: no se escribió nada · `en_duda`: se mandó y no se leyó la
 * respuesta · `escribiendo`: va en camino. `timbrado` y `cancelado` los dice Kepler (el ODS), no la Suite.
 */
export interface CobroEscritoPorSuiteDto {
  renglon_banco: string;
  fecha_banco: string;
  sucursal: string;
  cliente: string;
  cliente_nombre: string | null;
  /** La factura que pagaba, `UD0801-0001234`. */
  factura: string;
  /** Con impuestos: lo que entró al banco. */
  importe: number;
  forma_pago: string;
  estado: 'escribiendo' | 'escrito' | 'cedido' | 'rechazado' | 'en_duda' | 'apagado';
  /** El folio del cobro `U-A-7` en Kepler, cuando lo hay. */
  folio: string | null;
  /** Kepler ya tiene el nodo de pago del CFDI (`kdfe33pagm1`). `null` = no aplica (sin folio). */
  timbrado: boolean | null;
  /** Kepler lo canceló. */
  cancelado: boolean;
  /** `sola`: lo registró la Suite al subir el estado de cuenta; `clic`: una persona apretó el botón. */
  origen: 'sola' | 'clic';
  /** Quién apretó el botón (sólo con `origen` = `clic`). */
  quien: string | null;
  intentos: number;
  /** Cuándo se intentó la última vez (ISO). */
  registrado_en: string;
  /** El motivo de un rechazo o lo que dijo Kepler. */
  nota: string | null;
  /**
   * Otros cobros vivos de Kepler, que NO escribió la Suite, por el mismo importe del depósito (±50 centavos), en la
   * misma sucursal y entre 3 días antes y 5 después de la fecha del banco: el posible duplicado de una persona que
   * tecleó otra vez lo que la Suite ya registró. Vacío o ausente = ninguno.
   */
  duplicados?: CobroDuplicadoEnKepler[];
}

export interface CobroDuplicadoEnKepler {
  folio: string;
  cliente: string;
  cliente_nombre: string | null;
  /** Con impuestos, como el depósito. */
  total: number;
  /** Fecha del cobro en Kepler, `YYYY-MM-DD`. */
  fecha: string;
  /** Fecha en que se capturó en Kepler, `YYYY-MM-DD`. */
  capturado: string | null;
}

/** `[CAU.1.8]` Lo que contesta `GET finance/bank/cobros-clientes/escritas?dias=`. */
export interface CobrosEscritosPorSuiteDto {
  desde: string;
  hasta: string;
  cobros: CobroEscritoPorSuiteDto[];
  /** El tope diario de lo que se registra solo y cuánto se ha usado hoy. `tope` 0 = la Suite no registra sola. */
  hoy: { tope: number; usados: number };
  /** A partir de cuántas horas un `escrito` sin timbre es un problema (el mismo umbral de la campana). */
  desde_horas: number;
}

/**
 * `[CAU.8.12]` Lo que la Suite propone para un depósito sin cliente, por su importe: la única factura viva (en la cartera
 * de todas las sucursales, con el saldo del día del depósito) que cuadra al centavo. D-A2: siempre pide un clic.
 */
export type PropuestaPorImporteDto =
  | { estado: 'una'; sucursal: string; cliente: string; cliente_nombre: string | null; docto: string; saldo: number; se_puede_registrar: boolean; por_que_no: string | null }
  | { estado: 'ninguna' }
  | { estado: 'varias'; cuantas: number };

/** `[CAU.8.12]` Un cobro de Kepler del mismo importe, entre un día antes y cinco después: quizá Crédito ya lo capturó. */
export interface CobroIgualEnKeplerDto {
  sucursal: string;
  folio: string;
  cliente: string;
  cliente_nombre: string | null;
  total: number;
  fecha: string;
}

/** `[CAU.8.12]` Un depósito sin clave ni RFC de una cuenta que recibe cobros de crédito, que nadie ha ligado ni registrado. */
export interface DepositoSinClienteDto {
  renglon_banco: string;
  fecha_banco: string;
  importe: number;
  /** Concepto y referencia del banco, como llegaron. */
  textos: string[];
  /** La cuenta del banco por su alias. */
  cuenta: string;
  propuesta: PropuestaPorImporteDto;
  /** Vacío = Kepler no tiene ningún cobro igual. Con uno o más, la pantalla avisa antes de registrar. */
  cobros_iguales: CobroIgualEnKeplerDto[];
}

/** `[CAU.8.12]` Lo que contesta `GET finance/bank/cobros-clientes/sin-cliente`. */
export interface DepositosSinClienteDto {
  desde: string;
  hasta: string;
  renglones: DepositoSinClienteDto[];
  /** Cuántas cuentas reciben hoy cobros de crédito: con 0, el grupo está vacío porque nadie las ha marcado (D-A4). */
  cuentas_marcadas: number;
  /** Las sucursales donde hoy se puede registrar desde la Suite. */
  registro_activo: string[];
  cartera_al: string | null;
}

/** `[CAU.8.12]` Una cuenta del banco y su marca de cobros de crédito (D-A4), con quién la puso y cuándo. */
export interface CuentaCobrosDeCreditoDto {
  id: string;
  cuenta: string;
  banco: string | null;
  /** Desde qué día sus depósitos sin clave entran a «Sin cliente». `null` = no recibe cobros de crédito. */
  desde: string | null;
  puesta_por: string | null;
  puesta_el: string | null;
}

/** `[CAU.8.12]` Lo que manda Crédito para poner (`since`) o quitar (`null`) la marca. */
export interface MarcaCobrosDeCreditoDto {
  since: string | null;
}

/**
 * `[CAU.3.2]` La forma de un código de cliente que cabe en una referencia: hasta dos letras y de 2 a 6 dígitos
 * (`C1001`, `25025`, `AB123`). Las que llevan espacio o guion (`AAAA 99`, `99-99`) no caben y van a mano.
 */
const CODIGO_REFERENCIABLE = /^[A-Z]{0,2}\d{2,6}$/;

/**
 * `[CAU.3.2]` `[CAU.3.7]` La referencia que se le pide al cliente al pagar (D2, D11, Edgar 2026-12-12): `MD` + sucursal
 * + código, pegados (`MD06C1001`, `MD0825025`). UNA sola definición: la usan el lector del banco (`leerCodigosDeCliente`,
 * en finance), el WhatsApp y el PDF del estado de cuenta: lo que la Suite imprime es lo que la Suite lee. `null` si la
 * sucursal o el código no caben: ese cliente no tiene referencia y no se le pide ninguna.
 */
export function referenciaDePagoDeCliente(sucursal: string | null | undefined, codigo: string | null | undefined): string | null {
  const s = String(sucursal ?? '').trim();
  const c = String(codigo ?? '').trim().toUpperCase();
  return /^\d{2}$/.test(s) && CODIGO_REFERENCIABLE.test(c) ? `MD${s}${c}` : null;
}
