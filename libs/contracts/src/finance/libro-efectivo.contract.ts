/**
 * `[LE.2.2]` — El contrato del libro de efectivo de partida doble (Fase LE, ADR-102/103).
 *
 * Lo que la API manda a `cashbook.post_entry` / `create_request`, las cuentas que un asiento
 * necesita y el catálogo de eventos. Puro y sin dependencias: lo comparten la API, el trabajador de
 * hechos externos y la pantalla.
 *
 * ⚠️ Los montos viajan como TEXTO de centavos enteros (`'123450'`), nunca como pesos ni `number`
 *    (B6). El primitivo es `libs/contracts/src/money/centavos.ts`.
 */
import type { Moneda } from '../money/centavos';

export type ClaseCuenta =
  | 'fisica' | 'custodia' | 'por_rendir' | 'transito' | 'contrapartida' | 'diferencia' | 'puente' | 'sistema';

export type TitularCuenta = 'ninguno' | 'empleado' | 'ruta' | 'concepto' | 'sucursal';

/** Lo que `cashbook.open_account` recibe. Pedirla otra vez con la misma forma es inofensivo. */
export interface CuentaPropuesta {
  code: string;
  name: string;
  class: ClaseCuenta;
  currency: Moneda;
  tracks_pieces: boolean;
  allows_negative: boolean;
  holder_kind: TitularCuenta;
  holder_ref?: string;
  witness?: string;
}

/** Piezas con signo por llave de denominación, como TEXTO entero (`{ '500': '-50' }`). */
export type PiezasTexto = Record<string, string>;

export interface LineaAsiento {
  account: string;
  amount_minor: string;
  pieces?: PiezasTexto;
}

export type ActorAsiento =
  | { kind: 'persona'; user_id: string; employee_id?: string }
  | { kind: 'servicio'; service: string };

/** Datos que firman el asiento y no son líneas: tipo de cambio, folio de un cheque, el origen. */
export interface MetaAsiento {
  tipo_de_cambio?: string;
  tc_fuente?: string;
  tc_fijado_por?: string;
  folio?: string;
  origen?: string;
  grano?: string;
  motivo?: string;
  [extra: string]: string | undefined;
}

export interface AsientoPropuesto {
  event_kind: EventoLibro;
  event_ref?: string;
  event_version?: number;
  event_hash?: string;
  request_id?: string;
  rule_version: string;
  value_at: string;
  reason?: string;
  meta?: MetaAsiento;
  actor: ActorAsiento;
  lines: LineaAsiento[];
}

/**
 * Los eventos del catálogo §5 del plan. `faltante`, `sobrante`, `apertura` y `ajuste` SIEMPRE los
 * autoriza otra persona (lo hace cumplir la base, `cashbook._post`).
 */
export const EVENTOS_LIBRO = [
  'cobranza_ruta', 'deposito_caos', 'retiro_caos', 'clasificar_suspenso', 'entrega_ruta',
  'retiro_a_custodia', 'gasto', 'regreso_custodia', 'deposito_caja_caos', 'cambio',
  'envio_a_banco', 'deposito_banco', 'cobro_usd', 'cheque_recibido', 'cheque_depositado',
  'cheque_devuelto', 'otro_ingreso', 'faltante', 'sobrante', 'ajuste', 'apertura',
  // [CAH.1.2] La semana de caja de ahorro: derivada del recibo, no capturada (D1).
  'caja_ahorro_semana',
  // [CAH.1.1b] El envío semanal al fondo: el pasivo se salda contra el banco, y el estado de
  // cuenta del Santander lo atestigua (D5). Sin esto, FONDO_CAJA_AHORRO crece para siempre.
  'envio_fondo_ahorro',
  // [CAH.1.1c] La entrega a quien se da de baja. ⛔ La paga el FONDO, no Mega Dulces: este
  // asiento registra que la persona dejó de tener saldo, y NO tiene testigo bancario nuestro.
  'entrega_caja_ahorro',
  // [CAH.1.4c] La entrega de un préstamo: la empresa transfiere desde SU cuenta y el fondo queda
  // debiéndole ese importe (Edgar, 2026-12-28). El testigo es el estado de cuenta de esa cuenta.
  'prestamo_caja_ahorro',
  // [CAH.1.4e] La caja de efectivo de la caja de ahorro, APARTE de Caja General (Edgar, 2026-12-28):
  // se surte cobrando un cheque de la cuenta de la empresa sólo por préstamos autorizados, y lo que
  // no se entregó regresa al banco; la caja cierra el día en cero. El préstamo en efectivo usa
  // `prestamo_caja_ahorro` con la MISMA llave que la transferencia: un préstamo sale una sola vez.
  'fondeo_caja_ahorro', 'devolucion_caja_ahorro',
  // [CAH.1.1c] La liquidación de quien se da de baja (Edgar, 2026-12-29): su ahorro paga primero su
  // préstamo y el resto se le transfiere desde la cuenta de la empresa; el fondo le debe ese importe.
  'retiro_caja_ahorro',
  // [CAH.1.5] El cierre del ciclo (Edgar, 2026-12-29): el rendimiento repartido a cada socio, el regreso
  // del fondo a la cuenta de la empresa en una transferencia, y la entrega a cada socio.
  'cierre_caja_ahorro', 'regreso_fondo_ahorro', 'entrega_cierre_ahorro',
] as const;
export type EventoLibro = (typeof EVENTOS_LIBRO)[number];

export const EVENTOS_SIEMPRE_AUTORIZADOS: readonly EventoLibro[] = ['ajuste', 'faltante', 'sobrante', 'apertura'];

/** Las cuentas fijas que siembra la migración `20261027111930`. */
export const CUENTA_FIJA = {
  CAJA_MXN: 'CAJA_MXN',
  CAJA_USD: 'CAJA_USD',
  CAJA_DOC: 'CAJA_DOC',
  BOVEDA_CAOS: 'BOVEDA_CAOS',
  TRANSITO_BANCO: 'TRANSITO_BANCO',
  COBRANZA_KEPLER: 'COBRANZA_KEPLER',
  PUENTE_MXN: 'PUENTE_MXN',
  PUENTE_USD: 'PUENTE_USD',
  APERTURA_MXN: 'APERTURA_MXN',
  APERTURA_USD: 'APERTURA_USD',
  SUSPENSO_MXN: 'SUSPENSO_MXN',
  SUSPENSO_USD: 'SUSPENSO_USD',
} as const;

/**
 * Una parte de código de cuenta: MAYÚSCULAS, sin acentos, lo demás a `_`. La base exige
 * `^[A-Z][A-Z0-9_:.-]*$`; una parte vacía revienta (una cuenta sin titular no existe).
 */
export function parteDeCodigo(texto: string): string {
  const limpio = String(texto)
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toUpperCase().replace(/[^A-Z0-9.-]+/g, '_').replace(/^_+|_+$/g, '');
  if (!limpio) throw new Error(`«${texto}» no sirve como parte de un código de cuenta`);
  return limpio;
}

/** Las cuentas que se abren al usarse, con titular. La forma es fija: pedirla dos veces no cambia nada. */
export const CUENTA = {
  porRendirRuta: (ruta: string): CuentaPropuesta => ({
    code: `POR_RENDIR:RUTA:${parteDeCodigo(ruta.replace(/^0+(?=\d)/, ''))}`, name: `Por rendir · ruta ${ruta.replace(/^0+(?=\d)/, '')}`,
    class: 'por_rendir', currency: 'MXN', tracks_pieces: false, allows_negative: true,
    holder_kind: 'ruta', holder_ref: ruta.replace(/^0+(?=\d)/, ''), witness: 'cobranza de Kepler',
  }),
  porRendirVecinal: (): CuentaPropuesta => ({
    code: 'POR_RENDIR:VECINAL', name: 'Por rendir · vecinal', class: 'por_rendir', currency: 'MXN',
    tracks_pieces: false, allows_negative: true, holder_kind: 'ruta', holder_ref: 'vecinal', witness: 'cobranza de Kepler',
  }),
  /**
   * `[LE · D15]` El depósito que sólo nombra la plaza (Canindo, Morelia) abona a la PLAZA: el texto
   * es exacto a ese nivel y elegir una de sus rutas sería inventar. Sus rutas siguen debiendo cada
   * una lo suyo; la plaza neta contra ellas cuando se mida qué rutas son de cuál plaza.
   */
  porRendirPlaza: (plaza: string): CuentaPropuesta => ({
    code: `POR_RENDIR:PLAZA:${parteDeCodigo(plaza)}`, name: `Por rendir · plaza ${plaza}`, class: 'por_rendir', currency: 'MXN',
    tracks_pieces: false, allows_negative: true, holder_kind: 'ruta', holder_ref: `plaza:${plaza.toLowerCase()}`, witness: 'cobranza de Kepler',
  }),
  /**
   * `[LE · D16]` Las monedas que la caja recibe o entrega SIN contarlas por pieza (la «morralla» de
   * la captura vieja). Física y nunca negativa, pero sin desglose: un importe tecleado no ensucia el
   * cajón, que se cuenta por pieza. Su testigo es la morralla del corte.
   */
  morralla: (): CuentaPropuesta => ({
    code: 'MORRALLA_MXN', name: 'Morralla sin desglose', class: 'fisica', currency: 'MXN',
    tracks_pieces: false, allows_negative: false, holder_kind: 'ninguno', witness: 'morralla del corte',
  }),
  /**
   * `[LE.E3]` El fondo fijo de UNA sucursal: la caja chica desde donde la tienda gasta efectivo.
   * La siembra la hace la migración `20261206233950` derivándolas del catálogo del ERP; esta
   * fábrica tiene que decir LA MISMA forma (prueba de paridad), porque `open_account` rechaza una
   * cuenta que ya existe con otra.
   *
   * ⛔ **`tracks_pieces` es false, y es una afirmación, no un descuido**: la Suite
   * nunca toca los billetes de una sucursal. El gasto que la mueve sale de Kepler y **no trae
   * desglose por denominación**; exigirle piezas obligaría a inventarlas. El desglose de un
   * arqueo sigue viviendo donde se midió (`reconciliation.blind_counts`) y viaja en `meta`.
   *
   * ⚠️ `allows_negative` es false porque la base lo exige para toda cuenta física
   * (`cashbook_cuenta_fisica_no_negativa`). Consecuencia medida: **una caja sin fondo no puede
   * gastar** — el primer asiento rompería `cashbook_saldo_no_negativo`. El fondo es un acto de
   * Tesorería, no un número que el libro se invente.
   */
  cajaSucursal: (sucursal: string, nombre: string): CuentaPropuesta => ({
    code: `CAJA_CHICA:${parteDeCodigo(sucursal)}`, name: `Caja chica · ${nombre}`, class: 'fisica', currency: 'MXN',
    tracks_pieces: false, allows_negative: false, holder_kind: 'sucursal', holder_ref: sucursal,
    witness: 'arqueo ciego',
  }),
  custodia: (empleado: string, nombre: string): CuentaPropuesta => ({
    code: `CUSTODIA:${parteDeCodigo(empleado)}`, name: `En custodia · ${nombre}`, class: 'custodia', currency: 'MXN',
    tracks_pieces: false, allows_negative: false, holder_kind: 'empleado', holder_ref: empleado, witness: 'rendición con comprobantes',
  }),
  /**
   * `[CAH.0.3]` **El ahorro de una persona en la caja de ahorro.** La empresa guarda dinero que es
   * del empleado: custodia, y por eso **nunca negativa** — lo exige
   * `cashbook_cuenta_fisica_no_negativa`, que para `custodia` obliga `allows_negative = false`, y lo
   * vuelve a exigir `cashbook_saldo_no_negativo` sobre el saldo.
   *
   * ⛔ **No es `CUSTODIA:`**, aunque compartan clase. Esa cuenta dice «este empleado tiene efectivo
   * de la empresa y lo tiene que rendir»; ésta dice lo contrario: «la empresa guarda dinero del
   * empleado». Signo económico opuesto y testigo distinto. Mezclarlas en un saldo sería sumar dos
   * cosas que no son la misma.
   *
   * Su testigo es el documento donde el descuento ocurre: la línea del recibo de nómina con el
   * concepto `056`, publicada por `contpaqi_ods.v_nomina_detalle_concepto` (`[CAH.0.1]`).
   */
  cajaDeAhorro: (empleado: string, nombre: string): CuentaPropuesta => ({
    code: `AHORRO:${parteDeCodigo(empleado)}`, name: `Caja de ahorro · ${nombre}`, class: 'custodia', currency: 'MXN',
    tracks_pieces: false, allows_negative: false, holder_kind: 'empleado', holder_ref: empleado,
    witness: 'recibo de nómina, concepto 056',
  }),
  /**
   * `[CAH.0.3]` **Lo que una persona debe a la caja de ahorro por un préstamo.** Va aparte del
   * ahorro, y no por gusto: un préstamo deja a la persona DEBIENDO, y una cuenta `custodia` no
   * puede tener saldo negativo. Si ahorro y préstamo compartieran cuenta, el primer préstamo mayor
   * al ahorrado violaría el CHECK y el asiento se caería.
   *
   * Y además son dos cosas distintas: el ahorro es un pasivo con la persona, el préstamo es un
   * derecho de cobro. Netearlos escondería cuánto se prestó. Por eso `por_rendir`, igual que una
   * ruta que tiene dinero nuestro y lo tiene que rendir — con el mismo signo: positivo = debe.
   *
   * Su testigo es el concepto `057` del recibo.
   */
  prestamoDeCajaDeAhorro: (empleado: string, nombre: string): CuentaPropuesta => ({
    code: `PRESTAMO_AHORRO:${parteDeCodigo(empleado)}`, name: `Préstamo caja de ahorro · ${nombre}`, class: 'por_rendir', currency: 'MXN',
    tracks_pieces: false, allows_negative: true, holder_kind: 'empleado', holder_ref: empleado,
    witness: 'recibo de nómina, concepto 057',
  }),
  /**
   * `[CAH.1.2]` **El fondo de la caja de ahorro: la contrapartida de todo lo que se retiene.**
   *
   * El descuento semanal NO mueve efectivo: la empresa retiene de la nómina y queda debiéndole a
   * la caja. Por eso el asiento es «la cuenta de la persona crece, el fondo baja», igual que
   * `COBRANZA_KEPLER` hace con una ruta. Su saldo es el **negativo** de lo que el fondo debe a
   * todos: por eso `allows_negative`.
   *
   * No es una cuenta fija sembrada por migración: se abre al usarse, como `EGRESO:`. Así no hay
   * una fila esperando en prod por un acto que todavía no existe.
   *
   * Su testigo es la cuenta del pasivo en ContPAQi (`2140290000`), contra la que ya se cuadró el
   * descuento (`[CAH.0.1b]`).
   */
  fondoDeCajaAhorro: (): CuentaPropuesta => ({
    code: 'FONDO_CAJA_AHORRO', name: 'Fondo de la caja de ahorro', class: 'contrapartida', currency: 'MXN',
    tracks_pieces: false, allows_negative: true, holder_kind: 'concepto', holder_ref: 'CAJA_DE_AHORRO',
    witness: 'pasivo de caja de ahorro en ContPAQi (2140290000)',
  }),
  /**
   * `[CAH.1.4c]` **Lo que el fondo de la caja de ahorro le debe a la empresa por los préstamos que
   * ella adelantó.** Decisión de Edgar, 2026-12-28: el préstamo lo pone el fondo, pero la
   * transferencia sale de la cuenta de la EMPRESA; cada entrega deja al fondo debiéndole ese importe
   * hasta que se lo reembolse.
   *
   * Va aparte de `FONDO_CAJA_AHORRO`, que dice lo contrario (lo que la empresa le debe al fondo por
   * lo que retuvo). Netearlas escondería cuánto adelantó la empresa. Mismo signo que una ruta que
   * debe: positivo = el fondo debe. Nunca negativa: un reembolso de más no se esconde aquí.
   *
   * Su testigo es el estado de cuenta de la cuenta de la empresa desde la que se transfirió.
   */
  deudaDelFondoDeCajaAhorro: (): CuentaPropuesta => ({
    code: 'FONDO_CAJA_AHORRO_DEBE', name: 'El fondo de la caja de ahorro le debe a la empresa', class: 'por_rendir', currency: 'MXN',
    tracks_pieces: false, allows_negative: false, holder_kind: 'concepto', holder_ref: 'CAJA_DE_AHORRO_PRESTAMOS',
    witness: 'estado de cuenta de la cuenta de la empresa (transferencia del préstamo)',
  }),
  /**
   * `[CAH.1.5]` **Lo que el fondo regresó a la empresa para entregar en el cierre** (Edgar, 2026-12-29:
   * el fondo regresa en UNA transferencia y Tesorería dispersa). El regreso la deja en negativo (la
   * empresa tiene dinero del fondo) y cada entrega la sube. Al terminar el cierre queda en lo que la
   * empresa había retenido y no le mandó: ese dinero ya salió hacia los socios de su propio banco.
   *
   * Su testigo es la entrada de la transferencia en el estado de cuenta de la empresa.
   */
  regresoDelFondoDeCajaAhorro: (): CuentaPropuesta => ({
    code: 'FONDO_CAJA_AHORRO_REGRESO', name: 'El fondo de la caja de ahorro regresó para entregar', class: 'contrapartida', currency: 'MXN',
    tracks_pieces: false, allows_negative: true, holder_kind: 'concepto', holder_ref: 'CAJA_DE_AHORRO_CIERRE',
    witness: 'estado de cuenta de la cuenta de la empresa (transferencia de regreso del fondo)',
  }),
  /**
   * `[CAH.1.4e]` **La caja de efectivo de la caja de ahorro.** Edgar, 2026-12-28: *«deben ser cajas
   * diferentes»* — no es Caja General. La guarda Tesorería, se cuenta por pieza, no admite saldo
   * negativo y cierra el día en cero, arqueada con un testigo de Servicios al Personal.
   */
  efectivoDeCajaAhorro: (): CuentaPropuesta => ({
    code: 'CAJA_AHORRO_MXN', name: 'Caja de ahorro · efectivo', class: 'fisica', currency: 'MXN',
    tracks_pieces: true, allows_negative: false, holder_kind: 'concepto', holder_ref: 'CAJA_DE_AHORRO',
    witness: 'arqueo ciego con testigo de Servicios al Personal; cierra el día en cero',
  }),
  egreso: (concepto: string): CuentaPropuesta => ({
    code: `EGRESO:${parteDeCodigo(concepto)}`, name: `Egresos · ${concepto}`, class: 'contrapartida', currency: 'MXN',
    tracks_pieces: false, allows_negative: true, holder_kind: 'concepto', holder_ref: parteDeCodigo(concepto), witness: 'comprobante / egreso de Kepler',
  }),
  otrosIngresos: (concepto: string): CuentaPropuesta => ({
    code: `OTROS_INGRESOS:${parteDeCodigo(concepto)}`, name: `Otros ingresos · ${concepto}`, class: 'contrapartida', currency: 'MXN',
    tracks_pieces: false, allows_negative: true, holder_kind: 'concepto', holder_ref: parteDeCodigo(concepto), witness: 'documento soporte',
  }),
  faltante: (empleado: string, nombre: string): CuentaPropuesta => ({
    code: `FALTANTE:${parteDeCodigo(empleado)}`, name: `Faltante · ${nombre}`, class: 'diferencia', currency: 'MXN',
    tracks_pieces: false, allows_negative: true, holder_kind: 'empleado', holder_ref: empleado, witness: 'cierre firmado',
  }),
  sobrante: (empleado: string, nombre: string): CuentaPropuesta => ({
    code: `SOBRANTE:${parteDeCodigo(empleado)}`, name: `Sobrante · ${nombre}`, class: 'diferencia', currency: 'MXN',
    tracks_pieces: false, allows_negative: true, holder_kind: 'empleado', holder_ref: empleado, witness: 'cierre firmado',
  }),
  banco: (cuenta: string): CuentaPropuesta => ({
    code: `BANCO:${parteDeCodigo(cuenta)}`, name: `Banco · ${cuenta}`, class: 'contrapartida', currency: 'MXN',
    tracks_pieces: false, allows_negative: true, holder_kind: 'concepto', holder_ref: parteDeCodigo(cuenta), witness: 'estado de cuenta',
  }),
  /**
   * `[LE · D26]` Lo que se paga de más o de menos al llevar un pago al medio peso (nunca más de 25
   * centavos por pago). Declarado, nunca absorbido: cada peso tiene su explicación.
   */
  redondeo: (): CuentaPropuesta => ({
    code: 'REDONDEO_MXN', name: 'Redondeo al medio peso', class: 'diferencia', currency: 'MXN',
    tracks_pieces: false, allows_negative: true, holder_kind: 'ninguno', witness: 'D26: el documento contra lo pagado',
  }),
  /**
   * `[LE.2.11]` El otro lado de un cambio de monedas por billetes (el banco, un proveedor): puente y
   * sin piezas, porque las piezas cambian de forma y no se conservan. Queda en cero en el mismo acto.
   */
  cambioDeEfectivo: (conQuien: string): CuentaPropuesta => ({
    code: `CAMBIO_EFECTIVO:${parteDeCodigo(conQuien)}`, name: `Cambio de monedas · ${conQuien}`, class: 'puente', currency: 'MXN',
    tracks_pieces: false, allows_negative: true, holder_kind: 'concepto', holder_ref: parteDeCodigo(conQuien), witness: 'el comprobante del cambio',
  }),
};

// ── `[LE.4]` Lo que la API recibe y devuelve ────────────────────────────────────────────────────

/** Una contraparte con nombre: la persona que se lleva o rinde el dinero. */
export interface PersonaDeCaja {
  empleado: string;
  nombre: string;
}

/**
 * Un hecho que registra una PERSONA. El asiento lo arma la regla del servidor (`libs/finance`,
 * `reglas.ts`): la pantalla dice QUÉ pasó, nunca qué cuentas mover.
 */
export type HechoDePersona =
  | { tipo: 'entrega_ruta'; ruta: string; piezas: PiezasTexto }
  | { tipo: 'gasto'; concepto: string; desde: { tipo: 'cajon'; piezas: PiezasTexto } | ({ tipo: 'custodia'; monto_minor: string } & PersonaDeCaja) }
  | ({ tipo: 'regreso_custodia'; piezas: PiezasTexto } & PersonaDeCaja)
  | ({ tipo: 'faltante'; de: OrigenDiferencia } & PersonaDeCaja)
  | ({ tipo: 'sobrante'; en: OrigenDiferencia } & PersonaDeCaja)
  | { tipo: 'cobro_usd'; ruta: string; piezas_usd: PiezasTexto; tipo_de_cambio: string; fuente: string }
  | { tipo: 'cheque_recibido'; ruta: string; folio: string; monto_minor: string }
  | { tipo: 'cheque_depositado'; folio: string; monto_minor: string }
  | { tipo: 'cheque_devuelto'; ruta: string; folio: string; monto_minor: string; cuenta_banco?: string }
  | { tipo: 'deposito_banco'; cuenta_banco: string; monto_minor: string; referencia: string }
  | { tipo: 'otro_ingreso'; concepto: string; piezas: PiezasTexto }
  | { tipo: 'clasificar_suspenso'; event_ref_original: string; monto_minor: string; esta_en: 'debe' | 'haber'; hacia: DestinoDeSuspenso; piezas?: PiezasTexto }
  | { tipo: 'apertura'; moneda: Moneda; fecha: string; conteos: { cuenta: 'CAJA_MXN' | 'CAJA_USD' | 'BOVEDA_CAOS'; piezas: PiezasTexto }[] };

export type OrigenDiferencia =
  | { tipo: 'ruta'; ruta: string; monto_minor: string }
  | ({ tipo: 'custodia'; monto_minor: string } & PersonaDeCaja)
  | { tipo: 'cajon'; piezas: PiezasTexto };

export type DestinoDeSuspenso =
  | { tipo: 'cajon' }
  | { tipo: 'transito' }
  | { tipo: 'ruta'; ruta: string }
  | ({ tipo: 'custodia' } & PersonaDeCaja);

/** Qué pasó con un hecho: entró al libro, o espera la firma de otra persona. */
export type ResultadoHecho =
  | { estado: 'asentado'; entry_id: string }
  | { estado: 'por_autorizar'; request_id: string; motivo: string };

export interface ConteoDeCaja {
  cuenta: 'CAJA_MXN' | 'CAJA_USD' | 'BOVEDA_CAOS';
  tipo: 'cierre' | 'sorpresa' | 'relevo';
  piezas: PiezasTexto;
  /** Obligatorio en un arqueo sorpresa: otra persona presente. */
  testigo?: string;
  contado_en: string;
}

/**
 * Lo que vuelve de un conteo. En un arqueo SORPRESA no vuelve ni el esperado ni la diferencia:
 * quien cuenta no los ve (arqueo ciego, B11); los ve quien concilia en los hallazgos.
 */
export type ResultadoConteo =
  | { ciego: false; count_id: string; total_minor: string; esperado_minor: string; diferencia_minor: string; hallazgo_id: string | null }
  | { ciego: true; count_id: string; total_minor: string };

export interface SaldoDeCuenta {
  code: string;
  name: string;
  class: ClaseCuenta;
  currency: Moneda;
  balance_minor: string;
  last_seq: string;
  /** Sólo para quien autoriza: el desglose es el esperado de un arqueo. */
  piezas?: PiezasTexto;
}

export interface SaldosDelLibro {
  cuentas: SaldoDeCuenta[];
  ultimo_asiento: string;
  jornada_abierta: string | null;
  /** La cadena recorrida al momento de responder (B2): vacía = íntegra. */
  integridad: { integra: boolean; problemas: { seq: string; problema: string }[] };
}

// ── `[LE.4.10]` La Ventanilla: pagar un documento de Kepler en un solo acto ────────────────────

/** Lo que manda la Ventanilla al pagar. El importe NO viaja: el servidor lo relee del documento. */
export interface PagoEnVentanilla {
  /** `sucursal|X-D-26|folio|0011`. */
  origen_ref: string;
  /** La cuenta de Kepler con que se asienta el egreso (`EGRESO:<cuenta>`). */
  cuenta_kepler: string;
  /** El vale de `/finanzas/aprobacion-gastos` que ampara el pago (D18). Sin él, firma Tesorería. */
  vale_id?: string;
  /** Las piezas que salen del cajón: deben sumar exactamente lo que el plan dice del cajón. */
  piezas_cajon?: PiezasTexto;
  /** Quien recibe el dinero (V5: con nombre). */
  recibe: { nombre: string; empleado?: string };
}

/** Lo que el servidor calcula antes de pagar (el mismo motor que usa al pagar). */
export interface PlanDePagoVentanilla {
  origen_ref: string;
  folio: string;
  beneficiario: string;
  importe_minor: string;
  pagable_minor: string;
  redondeo_minor: string;
  maquina_minor: string;
  cajon_minor: string;
  requiere_firma: boolean;
  motivo_firma: string | null;
  bloqueo: string | null;
  motivo_bloqueo: string | null;
}

/**
 * `[LE.2.13]` El veredicto de una fila de «Por pagar hoy», pedido por lote (`GET pagos/veredictos`).
 * Lo que respalda el pago lo dice Kepler: `gasto` (con el vale de su solicitud), `compra` (sus
 * entradas) o `ninguno` (firma Tesorería). `no_medido` = no hay ODS de Kepler en esa base: la
 * pantalla no afirma nada sobre el respaldo.
 */
export interface VeredictoDePago {
  origen_ref: string;
  respaldo: 'gasto' | 'compra' | 'ninguno' | 'no_medido';
  /** `true` = se puede pagar ya (con o sin la firma de Tesorería). */
  puede: boolean;
  requiere_firma: boolean;
  /** El código del bloqueo (`gasto_sin_aprobar`, `ya_ordenado`…) o `null`. */
  bloqueo: string | null;
  /** La frase para la fila: por qué no sale, o por qué firma Tesorería. */
  motivo: string | null;
  /** Dónde se arregla lo detenido; `null` = no se arregla aprobando. */
  arreglo: 'aprobacion_gastos' | null;
  /** Qué paga, renglón por renglón: los gastos con su vale, o las entradas de la compra. */
  detalle: Array<{ tipo: 'gasto' | 'entrada'; folio: string; aplicado_minor: string; vale_folio: string | null; aprobado: boolean | null }>;
}

/**
 * Qué pasó al pagar. `pagado`: la máquina entrega `maquina_minor` con `codigo` (null si todo sale
 * del cajón) y lo del cajón ya quedó asentado. `por_firmar`: Tesorería firma antes de que salga un peso.
 */
export type ResultadoPago =
  | { estado: 'pagado'; orden_id: string; codigo: string | null; maquina_minor: string; cajon_minor: string;
    redondeo_minor: string; entry_id: string | null; vence: string }
  | { estado: 'por_firmar'; orden_id: string; motivo: string };

// ── `[LE.6.7]` La Ventanilla: recibir un cobro de Kepler (U-A-5 de la 0011) ──────────────────

/**
 * Lo que manda la Ventanilla al recibir un cobro. El importe que se esperaba NO viaja: el servidor
 * lo relee del documento. Lo que viaja es lo CONTADO, por pieza (V7): eso es lo que entra al cajón.
 */
export interface CobroEnVentanilla {
  /** `almacen|U-A-5|folio|0011` (el de la cola de Kepler). */
  origen_ref: string;
  /** Billetes y monedas que entrega la ruta o la sucursal, por pieza. */
  piezas: PiezasTexto;
  /** Quién entrega el dinero (V5: con nombre). */
  entrega: { nombre: string };
}

/**
 * Cómo está un cobro de la cola (`GET cobros/estado`, por lote). `ruta`: lo debe una ruta y se
 * recibe contra lo que le falta rendir (E-04). `sucursal`: cobro de una sucursal que no es ruta
 * (D17, otro ingreso). `detenido`: no se recibe aquí, y `motivo` dice por qué.
 */
export interface EstadoDeCobro {
  origen_ref: string;
  tipo: 'ruta' | 'sucursal' | 'detenido';
  ruta: string | null;
  /** Lo que Kepler dice que se cobró, en centavos; `null` si no se pudo leer. */
  esperado_minor: string | null;
  /** Ya está en el libro nuevo. */
  recibido: boolean;
  motivo: string | null;
}

/** Lo que se contó contra lo que Kepler esperaba. La diferencia se DECLARA, nunca se ajusta sola. */
export interface CuentaDelCobro {
  tipo: 'ruta' | 'sucursal';
  ruta: string | null;
  contado_minor: string;
  esperado_minor: string;
  /** contado − esperado: negativo = faltó, positivo = sobró. En una ruta queda en lo que debe rendir. */
  diferencia_minor: string;
  /**
   * La diferencia es de menos de 50 centavos: los centavos que no se cuentan en monedas (D26). Medido
   * el 2026-11-04: 11 de 138 cobros capturados en 14 días no cuadraban al centavo con Kepler, todos de
   * sucursal; los 8 vistos iban de 5 centavos a $1.20.
   */
  es_redondeo: boolean;
}

/**
 * Qué pasó al recibir. `recibido`: ya está en el libro. `por_autorizar`: pasó el umbral y lo autoriza
 * otra persona antes de entrar (el dinero ya está en el cajón; el asiento espera la firma).
 */
export type ResultadoCobro =
  | ({ estado: 'recibido'; entry_id: string } & CuentaDelCobro)
  | ({ estado: 'por_autorizar'; request_id: string; motivo: string } & CuentaDelCobro);

// ── `[LE.6.7]` Suspenso: lo que la máquina hizo y nadie explicó (V2) ─────────────────────────

/**
 * Un movimiento de la máquina que el libro dejó en Suspenso. `haber` = entró dinero sin decir de
 * quién (un depósito sin ruta); `debe` = salió sin orden (un retiro sin código, un vaciado sin
 * destino). El importe y la dirección los lee el servidor del libro: nunca viajan desde la pantalla.
 */
export interface PartidaEnSuspenso {
  /** `caos:<equipo>:<movimiento>`. */
  event_ref: string;
  entry_id: string;
  esta_en: 'debe' | 'haber';
  monto_minor: string;
  fecha: string;
  /** El movimiento de la máquina (`Deposito`, `Dispensar`…) y el texto que se tecleó en ella. */
  movimiento: string | null;
  texto: string | null;
  /** El usuario de la máquina. */
  usuario_maquina: string | null;
  /** `[LE.1.15]` La persona que es ese usuario, según el catálogo firmado; `null` = sin asignar. */
  persona?: string | null;
  motivo: string | null;
}

/** A dónde fue lo que estaba en Suspenso. La custodia llega con LE.6.5. */
export type DestinoDeExplicacion = { tipo: 'ruta'; ruta: string } | { tipo: 'cajon' } | { tipo: 'transito' };

export interface ExplicarSuspenso {
  event_ref: string;
  hacia: DestinoDeExplicacion;
}

// ── `[LE.6.8]` La reposición en la Ventanilla (§5.5): una hoja, una firma, un código ─────────

/** Un pago de la sucursal que va en la hoja (o que no, con su motivo). */
export interface PagoDeReposicion {
  origen_ref: string;
  sucursal: string;
  folio: string;
  fecha_pago: string;
  beneficiario: string | null;
  importe_minor: string;
  motivo?: string;
}

/**
 * La hoja de una zona, lista para pedir. Lo anterior a la apertura del libro NO entra: se cuenta en
 * `anteriores` y lo reconstruye E3 (D-R2). Sin apertura, `sin_arranque` y la hoja va vacía.
 */
export interface HojaDeReposicion {
  zona: string;
  nombre: string;
  sin_arranque: boolean;
  renglones: PagoDeReposicion[];
  total_minor: string;
  /** Lo que da la máquina (billetes) y lo que pone el cajón, en piezas, para llegar al total. */
  maquina_minor: string;
  cajon_minor: string;
  /** Lo que no se repone (nómina, apoyo de proveedores, compras, comisiones), con su motivo. */
  fuera: PagoDeReposicion[];
  /**
   * `[LE.6.18]` Lo que sí se repone pero hoy no puede salir (gasto sin aprobar o rechazado, respaldo que no
   * cuadra), con su motivo: entra a la hoja cuando se arregla donde se autoriza (D27, D29).
   */
  detenidos: PagoDeReposicion[];
  /**
   * `[LE.6.18]` `null` = cada pago trae su autorización (la compra o el gasto aprobado por una persona,
   * D27) y pedirla da el código sin otra firma. Si no, por qué la firma Tesorería.
   */
  motivo_firma: string | null;
  anteriores: { n: number; monto_minor: string };
}

/** Quién puede llevar el depósito: la responsabilidad `finanzas.caja_deposito` dada a la persona (D35). */
export interface QuienLlevaDeposito { usuario_id: string; nombre: string }

/**
 * Lo que manda la Ventanilla para pedir una reposición. Los documentos van para comprobar que la
 * hoja no cambió entre que se vio y se pidió; el importe lo arma el servidor.
 */
export interface PedirReposicion {
  zona: string;
  documentos: string[];
  /** El `usuario_id` de quien lleva el depósito (de `reposiciones/quien-lleva`). */
  lleva: string;
  piezas_cajon?: PiezasTexto;
}

// ── `[LE.6.5]` Custodias: dinero a cargo de una persona, hasta que rinde (V6) ──────────────────

/** Una reposición ya pagada que espera su depósito en el banco para cerrarse (§5.5). */
export interface ReposicionPorConfirmar {
  orden_id: string;
  zona: string;
  total_minor: string;
  documentos: number;
  dia: string;
}

/** Lo que una persona tiene a su cargo. Sin plazo que castigue (D3): la antigüedad se ve, no se cobra sola. */
export interface CustodiaAbierta {
  /** `holder_ref` de la cuenta: el usuario de la persona. */
  persona: string;
  nombre: string;
  saldo_minor: string;
  /** Desde cuándo tiene algo a su cargo sin volver a cero. */
  desde: string | null;
  reposiciones: ReposicionPorConfirmar[];
}

/** Sacar dinero para algo que todavía no tiene documento (V6): de la máquina con código, o del cajón por pieza. */
export interface RetiroACustodia {
  /** El usuario de quien se lo lleva. */
  persona: string;
  para: string;
  desde: { tipo: 'maquina'; monto_minor: string } | { tipo: 'cajon'; piezas: PiezasTexto };
}

/** Rendir: los documentos de Kepler que pagó con ese dinero, y lo que regresa al cajón (por pieza). */
export interface RendirCustodia {
  persona: string;
  documentos?: Array<{ origen_ref: string; cuenta_kepler: string }>;
  regresa?: PiezasTexto;
}

export interface ResultadoRendicion {
  asientos: string[];
  /** Lo que le queda a cargo después de rendir. */
  saldo_minor: string;
}

/** Una persona que puede tener dinero a su cargo (usuario activo de la Suite). */
export interface PersonaDeCustodia { usuario_id: string; nombre: string }

// ── `[LE.1.15]` Catálogos firmados de la Ventanilla ─────────────────────────────────────────

/** El tope del cajón vigente (D20). `null` = nadie lo ha fijado: la regla del tope no se aplica y se dice. */
export interface TopeDelCajon { monto_minor: string | null; fijado_por: string | null; fijado_at: string | null }

/** Un usuario de la máquina y la persona que es (B43). `persona` null = sin asignar. */
export interface UsuarioDeMaquina {
  device: string;
  user_external: string;
  ultimo_uso: string | null;
  movimientos: number;
  persona: string | null;
  nombre: string | null;
}

export interface AsignarUsuarioDeMaquina { device: string; user_external: string; persona: string | null }

/** Una orden que espera la firma de Tesorería, con todo lo que hace falta para decidir. */
export interface OrdenPorFirmar {
  id: string;
  kind: string;
  origen_ref: string | null;
  beneficiario: string | null;
  maquina_minor: string;
  cajon_minor: string;
  redondeo_minor: string;
  recibe: string | null;
  motivo_firma: string | null;
  pedida_por: string;
  pedida_at: string;
  vence: string;
}

// ── `[LE.E2]` Abrir la caja chica de una sucursal ───────────────────────────────────────────────

/**
 * ⛔⛔ **La PRIMERA cuenta de una caja la ABRE; no acusa a nadie.** El libro dice que
 * `CAJA_CHICA:0X` tiene cero **porque nunca la miró**, no porque falte el dinero. Si ese conteo
 * entrara como arqueo, E6 lo convertiría —con razón, según su propia regla— en un sobrante a
 * nombre de una persona. Por eso la apertura es un acto distinto y va **antes** del primer arqueo.
 *
 * ⭐ **Y es lo que destraba el gasto (E3):** `CAJA_CHICA:0X` es física, y
 * `cashbook_cuenta_fisica_no_negativa` impide que una física quede en negativo, así que **una caja
 * en cero no puede gastar**. El fondo no es un número que alguien elija: es el billete que hay en
 * el cajón, contado.
 */
export interface AperturaDeCajaChica {
  /** La clave de sucursal (`01`…`08`, `00`). */
  sucursal: string;
  /** El nombre de la sucursal: da nombre a la cuenta, no identidad. */
  nombre_sucursal: string;
  /** Lo contado, en PESOS con dos decimales. ⛔ Es el billete: no lleva impuestos. */
  contado_en_pesos: string;
  /** El desglose por denominación, si se capturó. Su ausencia se declara, no se inventa. */
  piezas?: Record<string, number>;
  /** `YYYY-MM-DD` del conteo. */
  fecha: string;
  /** Quién contó, si no es quien registra. */
  contado_por?: string;
}

/**
 * Lo que vuelve de abrir una caja. ⛔ **Nunca dice «asentado»**: `apertura` está en
 * `EVENTOS_SIEMPRE_AUTORIZADOS`, así que *nadie abre su propia caja solo* — siempre queda como
 * solicitud que firma otra persona.
 */
export type ResultadoApertura =
  | { estado: 'por_autorizar'; request_id: string; contado_minor: string; motivo: string }
  /** Contar cero es un resultado legítimo y **no** produce asiento: el libro ya dice cero. */
  | { estado: 'contada_en_cero'; motivo: string }
  /** Ya tenía apertura: una caja se abre UNA vez, y volver a abrirla duplicaría su fondo. */
  | { estado: 'ya_abierta'; abierta_el: string; motivo: string };

/** Una caja chica y su estado, para la pantalla que la abre y para el reporte de Dirección. */
export interface CajaChica {
  code: string;
  name: string;
  /** La clave de sucursal (`holder_ref`). */
  sucursal: string;
  /** El saldo del libro, en centavos. Es efectivo contado: no lleva impuestos. */
  saldo_minor: string;
  /** `null` = **nunca se abrió**, que no es lo mismo que estar en cero. */
  abierta_el: string | null;
  /** El fondo fijo vigente, en centavos. `null` = **NO MEDIDO**: nadie lo ha declarado. */
  fondo_minor: string | null;
  /** `YYYY-MM-DD` del último arqueo. `null` = nunca se arqueó. */
  ultimo_arqueo: string | null;
}

// ── `[LE.E3]` El gasto de la sucursal que todavía no entró al libro ─────────────────────────────

/** Lo que espera entrar en la caja de una sucursal, leído de Kepler. */
export interface GastoPorEntrar {
  sucursal: string;
  /** Cuántas salidas de efectivo de esa sucursal no están en el libro. */
  salidas: number;
  /** El total, en centavos. ⛔ **Con impuestos**: es el importe realmente pagado. */
  monto_minor: string;
  /** Cuántas no traen un centro con nombre: van a Suspenso con su causa, no a una cuenta inventada. */
  a_suspenso: number;
  /** Cuántas tienen fecha posterior a hoy. ⛔ No se asientan: lo que no pasó no entra. */
  futuras: number;
}

/** Lo que devuelve asentar el gasto de una sucursal. Cada renglón cae en uno de los cuatro. */
export interface ResultadoAsentarGastos {
  asentados: number;
  /** En centavos, con impuestos: lo que efectivamente entró al libro. */
  monto_minor: string;
  /** No entraron porque la regla lo dice (fecha futura), y el motivo viaja. */
  sin_regla: { event_ref: string; motivo: string }[];
  /** La base los rechazó por una regla del libro: quedan en la cola con su causa. */
  a_la_cola: number;
  /** Ya estaban, con la misma huella. No es un error ni un trabajo. */
  ya_estaban: number;
}
