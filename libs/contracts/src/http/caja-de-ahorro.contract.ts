/**
 * `[CAH.1.2]` — El contrato de la semana de caja de ahorro entre la API y la pantalla.
 *
 * ⛔ **Por qué vive acá y no en `apps/api`:** `apps/view` sólo puede depender de `scope:shared` y
 * `scope:platform` (`eslint.config.js`). Si estos tipos se quedaran en el módulo de la API, la
 * pantalla tendría que redeclararlos, y dos declaraciones de la misma forma se separan.
 *
 * ⭐ El servicio de la API declara **estos mismos tipos** como su valor de retorno, así que si la
 * derivación de `libs/hr` cambia de forma, la API no compila. Ése es el amarre: no hay una prueba
 * que lo vigile porque no hace falta, lo vigila el compilador.
 *
 * ── El dinero ──────────────────────────────────────────────────────────────────────────────
 * Todo importe viaja en **centavos, como texto**. Ni `number` (pierde centavos al sumar miles de
 * renglones) ni `numeric` crudo de Postgres (llega como texto con seis decimales y se formatea mal).
 * El monto es **sin impuestos**: un descuento de nómina no los lleva.
 */

/** Los dos conceptos del recibo que son caja de ahorro. La pantalla los dice en palabras. */
export type ConceptoDeAhorro = '056' | '057';

/** Por qué una semana no puede entrar al libro. */
export type MotivoDeConflictoDeAhorro =
  | 'importe_distinto' | 'recibos_distintos' | 'repo_ajeno' | 'concepto_ajeno' | 'dato_invalido';

export interface ConflictoDeAhorro {
  employeeCode: string;
  semana: string;
  concepto: string;
  codigo: MotivoDeConflictoDeAhorro;
  /** En palabras, listo para mostrar: ya explica qué pasa y por qué no se adivina. */
  motivo: string;
  documentos: string[];
}

/** Una línea de lo que se asentaría: una persona, un concepto, una semana. */
export interface AsientoDeAhorro {
  employeeCode: string;
  nombre: string;
  semana: string;
  concepto: ConceptoDeAhorro;
  /** Centavos, como texto. */
  centavos: string;
  periodFrom: string;
  periodTo: string;
  paidOn: string;
  documentos: string[];
}

/** El detalle de una semana: lo que se asentaría y lo que lo detiene. */
export interface SemanaDeAhorroHttp {
  /** El sábado que nombra la semana. ⛔ No es `period_from`: ésos se solapan. */
  semana: string;
  asientos: AsientoDeAhorro[];
  conflictos: ConflictoDeAhorro[];
  /** Renglones que eran copia del mismo recibo y no se contaron dos veces. */
  copiasDescartadas: number;
  /** `false` si hay un conflicto **o** alguien sin inscribir (`sinInscribir`). */
  puedeAsentarse: boolean;
  totales: { ahorro: string; prestamo: string };
  /** Cuántos renglones se leyeron: el universo de la cifra. */
  renglonesLeidos: number;
  /**
   * `[CAH.1.2b]` A quién le descontó el recibo sin ser socio el día del pago. Si hay alguno, la
   * semana **no entra**: registrar le abriría una cuenta inmutable del libro a quien RH no inscribió.
   */
  sinInscribir: SinInscribirEnLaSemana[];
}

/** `[CAH.1.2b]` Una persona que el recibo descontó esa semana y que no era socia el día del pago. */
export interface SinInscribirEnLaSemana {
  employeeCode: string;
  nombre: string;
  /** Lo que se le descontó esa semana, ahorro y préstamo juntos. Centavos, como texto. */
  centavos: string;
  /** El día que se le pagó (y se le descontó). */
  paidOn: string;
}

/** Cómo está una semana, visto desde la bandeja. */
export type EstadoDeSemanaDeAhorro = 'lista' | 'detenida' | 'asentada' | 'parcial';

export interface SemanaEnLaBandejaHttp {
  semana: string;
  personas: number;
  ahorro: string;
  prestamo: string;
  conflictos: number;
  /** `[CAH.1.2b]` Cuántas personas le descontó el recibo sin ser socias: si hay, la semana está detenida. */
  sinInscribir: number;
  asentados: number;
  deberia: number;
  estado: EstadoDeSemanaDeAhorro;
}

export interface BandejaDeSemanasHttp {
  semanas: SemanaEnLaBandejaHttp[];
  /** El sábado desde el que se leyó: sin esto, «no hay semanas» no se puede interpretar. */
  desde: string;
  /**
   * La última semana que TIENE dato y cuándo llegó.
   *
   * ⛔ Sin estos dos campos, una semana sin renglones se lee como «nadie ahorró» cuando lo que
   * pasa es que el recibo todavía no llegó. Es la diferencia entre un cero y un «sin dato».
   */
  ultimaSemanaConDato: string | null;
  datoRecibidoEl: string | null;
}

export interface ResultadoDeSemanaHttp {
  semana: string;
  asentados: number;
  yaEstaban: number;
  entradas: Array<{ empleado: string; concepto: string; centavos: string; entryId: string; nuevo: boolean }>;
}

/**
 * Cómo se dice cada concepto en pantalla. ⛔ El código del recibo (`056`, `057`) **no se muestra**:
 * la hoja de reglas prohíbe los códigos internos en la interfaz.
 */
export function conceptoDeAhorroEnPalabras(c: string): string {
  return c === '057' ? 'Préstamo' : c === '056' ? 'Ahorro' : c;
}

/** El estado de una semana, en palabras de quien la opera. */
export function estadoDeSemanaEnPalabras(e: EstadoDeSemanaDeAhorro): string {
  switch (e) {
    case 'detenida': return 'Detenida';
    case 'asentada': return 'Registrada';
    case 'parcial': return 'A medias';
    default: return 'Lista';
  }
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// `[CAH.1.3]` — deshacer una semana asentada.
//
// ⭐ El reverso **no lo inventa este módulo**: lo hace el libro (`reverses_entry_id`, `_espejo`,
// `create_request`/`authorize_request`), y la base obliga a que **dos personas distintas** lo
// firmen. Lo que viaja por acá es sólo el estado y el lote, nunca los importes contrarios.
// ─────────────────────────────────────────────────────────────────────────────────────────────

/** `mixta` se nombra en vez de promediarse: alguien pudo revertir un asiento suelto en el libro. */
export type EstadoDelReversoHttp = 'sin_asentar' | 'asentada' | 'reversa_pedida' | 'revertida' | 'mixta';

export interface AsientoRevertibleHttp {
  readonly entryId: string;
  readonly empleado: string;
  readonly nombre: string;
  readonly concepto: ConceptoDeAhorro;
  /** Centavos de MXN, positivos, **sin impuestos**: un descuento de nómina no los lleva. */
  readonly centavos: string;
  readonly yaRevertido: boolean;
  readonly reversaPedida: boolean;
}

export interface ReversoDeSemanaHttp {
  readonly semana: string;
  readonly estado: EstadoDelReversoHttp;
  readonly asientos: readonly AsientoRevertibleHttp[];
  readonly porPedir: number;
  readonly porAutorizar: number;
  readonly yaRevertidos: number;
  /** Lo que se devolvería si se pidiera y se firmara todo lo pendiente. Sin impuestos. */
  readonly centavosPorRevertir: string;
  /** Lo que ya se devolvió. Sin impuestos. */
  readonly centavosRevertidos: string;
  /** El motivo de la reversa viva, si la hay. Es lo que quien firma tiene que leer. */
  readonly motivo: string | null;
  /**
   * Quién la pidió. ⭐ Va en el contrato porque **quien pidió no puede firmar** (lo impide la
   * base): sin este dato, la pantalla ofrecería un botón que siempre falla para esa persona.
   */
  readonly pedidaPor: string | null;
}

export interface ResultadoDeReversoHttp {
  readonly semana: string;
  /** Solicitudes creadas en esta llamada. */
  readonly pedidas: number;
  /** Las que ya existían: pedir dos veces no crea dos. */
  readonly yaEstaban: number;
  /** Asientos contrarios firmados en esta llamada (sólo al autorizar). */
  readonly autorizadas: number;
}

/** El estado del reverso, en palabras de quien lo opera. ⛔ Sin códigos internos (ley 18). */
export function estadoDelReversoEnPalabras(e: EstadoDelReversoHttp): string {
  switch (e) {
    case 'sin_asentar': return 'Sin registrar';
    case 'reversa_pedida': return 'Espera otra firma';
    case 'revertida': return 'Deshecha';
    case 'mixta': return 'A medias';
    default: return 'Registrada';
  }
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// `[CAH.1.1]` El ahorrador: lo que el recibo descontó, por persona.
//
// ⛔⛔ NINGÚN campo de acá se llama «saldo», y es a propósito. Medido en prod el 2026-12-12:
//  · El recibo sólo ve ENTRAR. `056` y `057` son los dos deducciones (`detail_kind` 004); no
//    existe un concepto de devolución, así que a quien ya retiró su ahorro el recibo lo sigue
//    contando como si lo tuviera. La suma es lo DESCONTADO en nueve años, no lo que tiene.
//  · La entrega la hace el fondo, que es externo a Mega Dulces, y ningún libro nuestro la
//    atestigua. Por eso `entregadoConocido` es `false` y no hay un campo que lo niegue.
//  · `057` es el ABONO semanal al préstamo, nunca el adeudo. El otorgamiento no está en el
//    recibo (0 renglones) y la cuenta contable global lleva 3,095 movimientos con 20
//    referencias distintas, así que tampoco se puede repartir por persona. Sumar `057` dice
//    cuánto PAGÓ alguien, jamás cuánto debe — y por eso acá no hay ningún campo de deuda.
// ─────────────────────────────────────────────────────────────────────────────────────────────

/** Dónde está una persona respecto de su ahorro, derivado de cuándo fue su último descuento. */
export type EstadoDeAhorradorHttp = 'ahorrando' | 'pausado' | 'inactivo';

/** Una persona en la lista. Trae sólo lo que el agregado puede sostener; el resto, en su detalle. */
export interface AhorradorEnPadronHttp {
  readonly employeeCode: string;
  readonly nombre: string;
  readonly estado: EstadoDeAhorradorHttp;
  /** Días entre su último descuento de ahorro y el corte del repositorio. */
  readonly diasSinDescuento: number;
  /** Centavos. ⛔ Lo DESCONTADO por el recibo, sin impuestos; no es lo que la persona tiene. */
  readonly descontado: string;
  /** Centavos. Lo que abonó a su préstamo. ⛔ No es lo que debe. */
  readonly abonadoAlPrestamo: string;
  /** Semanas distintas con descuento de ahorro. Una semana recargada cuenta UNA vez. */
  readonly semanas: number;
  readonly desde: string | null;
  readonly hasta: string | null;
  /** Centavos del descuento más reciente. `null` si nunca tuvo uno. */
  readonly cuotaVigente: string | null;
  /** Cuántos importes distintos usó. 1 = cuota fija; más = la cambió. */
  readonly cuotasDistintas: number;
}

/** La lista entera, con hasta dónde llegó el dato que la sostiene. */
export interface PadronDeAhorradoresHttp {
  readonly ahorradores: readonly AhorradorEnPadronHttp[];
  /** El día de pago más reciente del repositorio vigente: el corte contra el que se midió el estado. */
  readonly corte: string | null;
  /** Cuándo llegó ese dato a la Suite. ⛔ Si está viejo, TODA la lista está vieja. */
  readonly datoRecibidoEl: string | null;
  /** ⛔ Siempre `false`: nadie registra las entregas del fondo (ver el aviso de arriba). */
  readonly entregadoConocido: false;
}

/** Un movimiento del recibo, para que cada cifra se pueda recorrer hasta su documento (ley 12). */
export interface MovimientoDeAhorradorHttp {
  readonly semana: string;
  readonly paidOn: string;
  readonly concepto: '056' | '057';
  /** Centavos, sin impuestos. */
  readonly centavos: string;
  readonly documento: string;
}

/** Una persona, con sus movimientos. */
export interface AhorradorHttp extends AhorradorEnPadronHttp {
  /** Desde cuándo repite el mismo importe sin cambiarlo. */
  readonly cuotaDesde: string | null;
  readonly corte: string | null;
  readonly datoRecibidoEl: string | null;
  readonly entregadoConocido: false;
  /** Del más nuevo al más viejo. */
  readonly movimientos: readonly MovimientoDeAhorradorHttp[];
  /** Renglones que no se pudieron leer: se declaran, no se descartan en silencio. */
  readonly renglonesIlegibles: number;
}

/** El estado del ahorrador, en palabras de quien lo opera. ⛔ Sin códigos internos (ley 18). */
export function estadoDeAhorradorEnPalabras(e: EstadoDeAhorradorHttp): string {
  switch (e) {
    case 'ahorrando': return 'Ahorrando';
    case 'pausado': return 'Sin descuento reciente';
    default: return 'Dejó de ahorrar';
  }
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// `[CAH.1.0a-d]` EL PADRÓN — lo que el fondo DICTA, no lo que el recibo contó
// ─────────────────────────────────────────────────────────────────────────────────────────────
//
// ⭐⭐ Todo lo de arriba es DERIVADO del recibo y contesta «qué pasó». Lo de acá abajo es lo que
// una persona DECIDE: a quién se inscribe, con qué cuota y en qué estado. Son dos universos
// distintos y la pantalla no los puede mezclar: `AhorradorEnPadronHttp` sale de la nómina y
// `SocioHttp` sale del padrón del fondo. Que una persona esté en uno y no en el otro **es** el
// hallazgo, no un error de la consulta.

/** Los dos estados que puede tener un socio DENTRO de su membresía. La baja no es un estado. */
export type EstadoDeSocioHttp = 'activo' | 'suspendido';

/** Una persona inscrita en el fondo. */
export interface SocioHttp {
  readonly employeeCode: string;
  readonly nombre: string;
  /** El `No.` del libro. No se repite ni se reutiliza. */
  readonly memberNo: number;
  readonly joinedOn: string;
  /** `null` = sigue siendo socio. */
  readonly leftOn: string | null;
  readonly leftReason: string | null;
  /** El estado vigente hoy. `null` cuando ya salió del fondo. */
  readonly estado: EstadoDeSocioHttp | null;
  /** Por qué está suspendido, si lo está. */
  readonly motivoDelEstado: string | null;
  /** La cuota vigente hoy, en centavos. Es una RETENCIÓN NETA: no lleva impuestos. */
  readonly cuotaMinor: string | null;
  readonly cuotaDesde: string | null;
  readonly autoridad: string;
}

/** El padrón del fondo, que NO es el padrón derivado del recibo. */
export interface PadronDelFondoHttp {
  readonly socios: readonly SocioHttp[];
  /** Cuántos siguen siendo socios (sin `leftOn`). */
  readonly activos: number;
  /** Cuántos están suspendidos hoy. */
  readonly suspendidos: number;
  /** Cuántos salieron del fondo. */
  readonly dadosDeBaja: number;
  /**
   * ⭐⭐ Cuántas personas el recibo les descontó caja de ahorro **dentro de `ventana`** y **no están
   * inscritas**: es `porInscribir.length`. A cada una, asentar la semana le abre una cuenta
   * INMUTABLE del libro sin que nadie la haya autorizado.
   * `[CAH.1.0a-d]` Hasta el 2026-12-14 contaba toda la historia del recibo, cinco veces más que las
   * últimas cuatro semanas: el aviso decía un número que no era el trabajo.
   */
  readonly descuentanSinSerSocios: number;
  /** Las cuatro semanas del recibo que se miraron (de la última con descuento hacia atrás). null si el recibo no trae ninguna. */
  readonly ventana: VentanaDelReciboHttp | null;
  /** Quiénes son, ordenados por nombre: la lista de trabajo de RH. */
  readonly porInscribir: readonly PorInscribirHttp[];
  /**
   * `[CAH.1.0e]` Todas las personas que trabajan hoy aquí según la nómina y **no** son socias:
   * de aquí escoge Servicios al Personal a quien llenó su inscripción (Edgar, 2026-12-23:
   * «se parte de la lista de nómina para poder inscribirse»). Incluye a las de `porInscribir`.
   * Opcional sólo para que la pantalla no truene contra una API anterior a `[CAH.1.0e]`.
   */
  readonly nominaSinInscribir?: readonly PersonaDeNominaHttp[];
}

/** Una persona vigente en la nómina (activa o de reingreso), por su nombre. */
export interface PersonaDeNominaHttp {
  readonly employeeCode: string;
  readonly nombre: string;
}

/** El periodo del recibo que se miró, en fechas AAAA-MM-DD. */
export interface VentanaDelReciboHttp {
  /** Inicio de la primera semana de la ventana. */
  readonly desde: string;
  /** Fin de la última semana con descuento de caja de ahorro. */
  readonly hasta: string;
}

/** Una persona a la que el recibo le descuenta caja de ahorro y que no está inscrita en el fondo. */
export interface PorInscribirHttp {
  readonly employeeCode: string;
  readonly nombre: string;
  /** Fin (AAAA-MM-DD) de la semana de su último descuento. */
  readonly ultimaSemana: string;
  /**
   * Centavos de su último descuento: se propone como cuota al inscribirla. Retención neta del
   * recibo, sin impuestos. null si el importe no se puede leer en centavos.
   */
  readonly ultimoDescuentoMinor: string | null;
}

/** Qué dice el contraste entre lo que el fondo dictó y lo que el recibo descontó. */
export type MarcaDelReciboHttp =
  | 'cuadra' | 'importe_distinto' | 'sin_descuento'
  | 'descuento_en_suspension' | 'no_es_socio' | 'sin_cuota_dictada';

/** Una semana de una persona, contrastada contra lo que el fondo dictó. */
export interface ContrasteHttp {
  readonly employeeCode: string;
  readonly nombre: string;
  readonly semana: string;
  readonly marca: MarcaDelReciboHttp;
  /** Centavos que el fondo dictó; `null` cuando no hay cuota que rija. */
  readonly dictado: string | null;
  /** Centavos que el recibo descontó; `null` cuando no descontó nada. */
  readonly descontado: string | null;
  /** En palabras, listo para mostrar: ya dice los dos importes. */
  readonly explicacion: string;
}

/** El contraste de una semana entera. */
export interface ContrasteDeSemanaHttp {
  readonly semana: string;
  readonly marcas: readonly ContrasteHttp[];
  /** Cuántas cuadraron. No se listan: lo que es trabajo son las marcas. */
  readonly cuadran: number;
  /** El universo: cuántas personas se contrastaron en total. */
  readonly personas: number;
}

/** Lo que devuelve cualquiera de los cuatro actos del padrón. */
export interface ResultadoDelPadronHttp {
  readonly socio: SocioHttp;
  /** Qué se escribió, en palabras, para que quede en el aviso de la pantalla. */
  readonly hecho: string;
}

// ── `[CAH.1.4r]` Las REGLAS del préstamo: la tasa de cada plazo y el tope por persona ────────────
// Cada regla rige desde una fecha y se cierra el día antes de la siguiente: nunca se edita ni se
// borra, y nunca se fija hacia atrás. Las decide Dirección; la Suite guarda quién y desde cuándo.

/** A quién aplica una tasa. */
export type CondicionDelSolicitanteHttp = 'socio' | 'no_socio';
/** Cómo está escrita la tasa: por semana o por todo el plazo. */
export type BaseDeLaTasaHttp = 'semanal' | 'del_plazo';
/** Dónde está una regla en el tiempo, visto desde hoy. */
export type MomentoDeLaReglaHttp = 'vigente' | 'programada' | 'cerrada';

export interface TasaDelPrestamoHttp {
  readonly id: string;
  readonly condicion: CondicionDelSolicitanteHttp;
  readonly semanas: number;
  /** La tasa como se fijó, en por ciento: `'0.4000'`. */
  readonly tasaPct: string;
  readonly base: BaseDeLaTasaHttp | 'anual';
  /** La tasa de TODO el plazo, en por ciento con cuatro decimales; `null` si su base no se convierte. */
  readonly tasaDelPlazoPct: string | null;
  readonly desde: string;
  readonly hasta: string | null;
  readonly momento: MomentoDeLaReglaHttp;
  readonly autoridad: string;
  readonly referencia: string | null;
}

export interface TopeDelPrestamoHttp {
  readonly id: string;
  /** Lo más que se le presta a una persona, en centavos: el importe que se entrega, sin interés ni cargos. */
  readonly maximoMinor: string;
  readonly desde: string;
  readonly hasta: string | null;
  readonly momento: MomentoDeLaReglaHttp;
  readonly autoridad: string;
  readonly referencia: string | null;
}

export interface ReglasDelPrestamoHttp {
  /** El día desde el que se mide qué rige, zona de México. */
  readonly hoy: string;
  readonly tasas: readonly TasaDelPrestamoHttp[];
  readonly topes: readonly TopeDelPrestamoHttp[];
  /** `[CAH.1.4p]` El último sábado con descuento de cada ciclo, del más nuevo al más viejo. */
  readonly cierres: readonly CierreDelCicloHttp[];
  /** Lo que falta para poder prestar hoy, en palabras. Vacío = se puede prestar. */
  readonly faltaParaPrestar: readonly string[];
}

/** `[CAH.1.4p]` El cierre de un ciclo: ningún préstamo termina después. Lo fija Finanzas. */
export interface CierreDelCicloHttp {
  readonly id: string;
  readonly year: number;
  /** El sábado de la última semana con descuento (AAAA-MM-DD). */
  readonly ultimoSabado: string;
  readonly autoridad: string;
  readonly referencia: string | null;
  /** Si ya lo usa un préstamo: entonces ya no se mueve. */
  readonly enUso: boolean;
}

export interface ResultadoDeReglaHttp {
  readonly reglas: ReglasDelPrestamoHttp;
  /** Qué se escribió, en palabras, para el aviso de la pantalla. */
  readonly hecho: string;
}

// ── `[CAH.1.4p]` PEDIR un préstamo ────────────────────────────────────────────────────────────
//
// Pedir no entrega dinero: deja el préstamo «por autorizar» con su cálculo fijado, el aval firmado y
// quién lo pidió. El fondo se revisa al autorizar. Todo importe va en centavos de MXN, como texto;
// son préstamos entre personas: no llevan impuestos ni los causan.

export type EstadoDelPrestamoHttp = 'por_autorizar' | 'autorizado' | 'entregado' | 'saldado' | 'cancelado' | 'vencido';

/** Una persona vigente en la nómina, como la ve quien pide: si es socia y si ya debe. */
export interface PersonaParaPrestamoHttp {
  readonly employeeCode: string;
  readonly nombre: string;
  readonly socio: boolean;
  /** Socio suspendido (incapacidad): su recibo no descuenta y no pide préstamo. */
  readonly suspendido: boolean;
  /** El folio de su préstamo sin saldar, si tiene uno. */
  readonly prestamoVivo: string | null;
}

/** Un plazo que hoy se puede pedir. */
export interface PlazoParaPedirHttp {
  readonly condicion: CondicionDelSolicitanteHttp;
  readonly semanas: number;
  /** La tasa de todo el plazo, en por ciento, 4 decimales. */
  readonly tasaDelPlazoPct: string;
}

/** Un préstamo pedido, como lo ve la pantalla. */
export interface PrestamoHttp {
  readonly folio: string;
  readonly estado: EstadoDelPrestamoHttp;
  readonly employeeCode: string;
  readonly nombre: string;
  readonly condicion: CondicionDelSolicitanteHttp;
  readonly avalCode: string;
  readonly avalNombre: string;
  readonly semanas: number;
  readonly tasaDelPlazoPct: string;
  readonly importeMinor: string;
  readonly interesMinor: string;
  readonly cargoMinor: string;
  readonly totalMinor: string;
  /** El abono semanal; los primeros `abonosConCentavo` llevan un centavo más, para sumar el total exacto. */
  readonly abonoMinor: string;
  readonly abonosConCentavo: number;
  readonly primerAbono: string;
  readonly ultimoAbono: string;
  /** Cuándo se pidió (ISO, UTC). */
  readonly pedidoEl: string;
  /** `true` si lo pidió quien está viendo la pantalla. */
  readonly pedidoPorMi: boolean;
  readonly motivoDeCancelacion: string | null;
  /** `[CAH.1.4a]` Quién lo pidió (usuario de la Suite). */
  readonly pedidoPor: string | null;
  /** `[CAH.1.4a]` Cuándo se autorizó y hasta cuándo vale la autorización (ISO, UTC), o `null`. */
  readonly autorizadoEl: string | null;
  readonly autorizacionVence: string | null;
  readonly autorizadoPor: string | null;
  /** `[CAH.1.4b]` `true` si lo autorizó quien está viendo la pantalla: no lo puede entregar. */
  readonly autorizadoPorMi: boolean;
}

/** Lo que la pantalla necesita para pedir. NO escribe. */
export interface ParaPedirPrestamoHttp {
  readonly hoy: string;
  /** El sábado que se propone para el primer abono (entre 7 y 13 días después de hoy). */
  readonly primerAbonoPropuesto: string;
  /** El cierre del ciclo abierto, o `null` si Finanzas no lo ha fijado. */
  readonly cierreDelCiclo: { readonly year: number; readonly ultimoSabado: string } | null;
  /** El tope por persona vigente, en centavos, o `null` si Dirección no lo ha fijado. */
  readonly topeMinor: string | null;
  readonly plazos: readonly PlazoParaPedirHttp[];
  /** El cargo por préstamo, en centavos. `fijado: false` = Tesorería no lo ha decidido y va en cero. */
  readonly cargo: { readonly minor: string; readonly fijado: boolean };
  readonly personas: readonly PersonaParaPrestamoHttp[];
  /** Lo que falta para poder pedir, en palabras. Vacío = se puede pedir. */
  readonly faltaParaPedir: readonly string[];
  /** Los préstamos por autorizar, y los cancelados de los últimos 30 días. Del más nuevo al más viejo. */
  readonly prestamos: readonly PrestamoHttp[];
}

/** Lo que costaría un préstamo, sin escribir nada. */
export type CotizacionDePrestamoHttp =
  | {
    readonly ok: true;
    readonly condicion: CondicionDelSolicitanteHttp;
    readonly semanas: number;
    readonly tasaDelPlazoPct: string;
    readonly importeMinor: string;
    readonly interesMinor: string;
    readonly cargoMinor: string;
    readonly totalMinor: string;
    /** El abono semanal; los primeros `abonosConCentavo` llevan un centavo más, para sumar el total exacto. */
    readonly abonoMinor: string;
    readonly abonosConCentavo: number;
    readonly ultimoAbono: string;
  }
  | { readonly ok: false; readonly motivo: string; readonly razon: string };

export interface ResultadoDePrestamoHttp {
  readonly prestamo: PrestamoHttp;
  readonly paraPedir: ParaPedirPrestamoHttp;
  /** Qué se escribió, en palabras, para el aviso de la pantalla. */
  readonly hecho: string;
}

// ── `[CAH.1.4a]` Autorizar: lo firma Finanzas, nunca quien pidió, y nunca más de lo que hay ──────

/**
 * Lo que hay en el fondo para prestar, medido con el LIBRO de la Suite en el ciclo abierto.
 * ⚠️ No es el estado de cuenta del fondo: la Suite no lo lee. Puede ser negativo.
 */
export interface FondoParaPrestarHttp {
  /** Lo ahorrado en el libro (cuentas de ahorro de los socios), en centavos. */
  readonly ahorradoMinor: string;
  /** Lo que la nómina abonó a préstamos en el ciclo, en centavos. Trae el interés. */
  readonly abonadoMinor: string;
  /** Lo ya prestado o autorizado en el ciclo (importe entregado o por entregar), en centavos. */
  readonly prestadoMinor: string;
  readonly disponibleMinor: string;
  /** Desde qué sábado cuenta lo abonado: el primero del ciclo abierto. `null` sin ciclo. */
  readonly desde: string | null;
}

/** La bandeja de quien autoriza: lo que espera su firma, lo que ya firmó y lo que hay para prestar. */
export interface BandejaDePrestamosHttp {
  readonly hoy: string;
  readonly fondo: FondoParaPrestarHttp;
  /** Por autorizar, del más viejo al más nuevo: el que más espera, primero. */
  readonly porAutorizar: readonly PrestamoHttp[];
  /** Autorizados que todavía no se entregan, del que vence primero al último. */
  readonly autorizados: readonly PrestamoHttp[];
  /** Cuántos días vale una autorización. */
  readonly vigenciaDias: number;
}

export interface ResultadoDeAutorizacionHttp {
  readonly prestamo: PrestamoHttp;
  readonly bandeja: BandejaDePrestamosHttp;
  readonly hecho: string;
}

// ── `[CAH.1.4b]` Entregar por transferencia y ligar al banco (opción A, Edgar 2026-12-27) ─────────
//
// Tesorería marca la transferencia al hacerla; el movimiento del estado de cuenta se liga después,
// cuando llega la descarga. Mientras no se liga, la entrega dice POR QUÉ (`liga`).

/** Una cuenta de la empresa de la que puede salir una transferencia, y hasta qué día llega su estado de cuenta. */
export interface CuentaDeLaEmpresaHttp {
  readonly id: string;
  readonly nombre: string;
  /** El último día que trae la descarga de esa cuenta, o `null` si no hay ninguna. */
  readonly estadoDeCuentaHasta: string | null;
}

/** `ligada` · `esperando_estado_de_cuenta` (la descarga no llega a esas fechas) · `por_ligar` (hay movimientos para escoger) · `no_aparece` (alarma). */
export type EstadoDeLaLigaHttp = 'ligada' | 'esperando_estado_de_cuenta' | 'por_ligar' | 'no_aparece';

/** Un movimiento del estado de cuenta que puede ser la transferencia, o el que ya se ligó. */
export interface MovimientoDelBancoHttp {
  readonly movimientoId: string;
  readonly fecha: string;
  readonly concepto: string;
  /** La salida, en centavos de MXN. */
  readonly centavos: string;
}

/** Un préstamo ya entregado, con su transferencia y su confirmación en el banco. */
export interface PrestamoEntregadoHttp extends PrestamoHttp {
  /** Cuándo se marcó la entrega (ISO, UTC) y quién. */
  readonly entregadoEl: string;
  readonly entregadoPor: string | null;
  readonly medio: 'transferencia' | 'efectivo';
  readonly cuentaId: string | null;
  readonly cuentaNombre: string | null;
  /** La referencia del banco, como se guardó. */
  readonly referencia: string | null;
  readonly liga: EstadoDeLaLigaHttp;
  /** Entre qué días se busca la transferencia en el estado de cuenta. */
  readonly ventana: { readonly desde: string; readonly hasta: string };
  readonly estadoDeCuentaHasta: string | null;
  readonly movimiento: MovimientoDelBancoHttp | null;
  readonly ligadoPor: string | null;
  readonly ligadoEl: string | null;
  /** Los movimientos que pueden ser la transferencia. Vacío si ya está ligada. */
  readonly candidatos: readonly MovimientoDelBancoHttp[];
}

// ── `[CAH.1.4e]` La caja de efectivo de la caja de ahorro, aparte de Caja General ─────────────────

/** Una persona que puede ser testigo: tiene la llave de testigo (o es administradora de la plataforma). */
export interface TestigoHttp { readonly id: string; readonly nombre: string }

/** Un movimiento de la caja de efectivo, del libro. */
export interface MovimientoDeLaCajaHttp {
  readonly el: string;
  /** `[CAH.1.7]` `baja` y `cierre`: una baja o lo de un socio en el cierre, entregados en efectivo. */
  readonly que: 'cheque' | 'entrega' | 'devolucion' | 'baja' | 'cierre';
  /** El número del cheque, la ficha del depósito, o el folio del préstamo, la baja o el cierre entregado. */
  readonly referencia: string;
  /** `[CAH.1.7]` En un cierre: el número de empleado a quien se le entregó. */
  readonly empleado?: string | null;
  readonly por: string | null;
}

/**
 * `[CAH.1.7]` Una baja o lo de un socio en el cierre que se puede entregar en efectivo desde la caja.
 * `clave` es como la caja la reconoce: `baja:<folio>` o `cierre:<folio>|<empleado>`.
 */
export interface LiquidacionParaLaCajaHttp {
  readonly clave: string;
  readonly tipo: 'baja' | 'cierre';
  readonly folio: string;
  readonly employeeCode: string;
  readonly nombre: string;
  /** Lo que se le entrega hoy, en centavos. En una baja se calcula en vivo hasta entregarla. */
  readonly importeMinor: string;
  /** Por qué todavía no se puede entregar (ni cobrar su cheque), o `null`. */
  readonly razon: string | null;
  /** ¿Su efectivo ya está en la caja? Entonces se entrega desde la caja. */
  readonly conEfectivo: boolean;
}

/** La caja de efectivo de la caja de ahorro como la lee el libro. */
export interface CajaDeEfectivoHttp {
  /**
   * Lo que tiene, en centavos de MXN. Es lo que suman sus préstamos con efectivo: la pantalla no lo pinta.
   * ⛔ Las piezas que dice el libro y lo que esperaba el arqueo NO viajan: el arqueo es a ciegas.
   */
  readonly saldo: string;
  /** El valor de cada denominación, en centavos (del catálogo del libro). */
  readonly valores: Readonly<Record<string, number>>;
  readonly ultimoMovimientoEl: string | null;
  readonly ultimoArqueo: {
    readonly el: string; readonly contado: string; readonly diferencia: string;
    readonly por: string | null; readonly testigo: string | null;
  } | null;
  /** Por qué no se puede cobrar otro cheque (efectivo de otro día, o sin arqueo). `null` = se puede. */
  readonly loQueFalta: string | null;
  /**
   * Lo que tiene su efectivo en la caja: entró con su cheque y no se ha entregado ni regresado. Cada peso
   * de la caja es de uno de ellos: lo que suman es lo que la caja debe tener. `folio` es el del préstamo,
   * o la clave de una baja o de un cierre (`[CAH.1.7]`).
   */
  readonly conEfectivo: readonly {
    readonly folio: string; readonly importeMinor: string;
    readonly tipo: 'prestamo' | 'baja' | 'cierre'; readonly nombre: string;
  }[];
  /** `[CAH.1.7]` Las bajas y lo de cada socio en un cierre que se pueden entregar en efectivo. */
  readonly liquidaciones: readonly LiquidacionParaLaCajaHttp[];
  /** Los movimientos de hoy, del más nuevo al más viejo. */
  readonly hoy: readonly MovimientoDeLaCajaHttp[];
  /** Quién puede ser testigo (sin contar a quien opera). */
  readonly testigos: readonly TestigoHttp[];
}

/** Un préstamo entregado en efectivo. */
export interface PrestamoEntregadoEnEfectivoHttp extends PrestamoHttp {
  readonly entregadoEl: string;
  readonly entregadoPor: string | null;
  readonly motivo: string;
  readonly testigo: string | null;
}

/** La bandeja de quien entrega. */
export interface BandejaDeEntregaHttp {
  /** `[CAH.1.4e]` La caja de efectivo de la caja de ahorro. */
  readonly caja: CajaDeEfectivoHttp;
  /** `[CAH.1.4e]` Entregados en efectivo en los últimos `diasDeRecientes` días, del más nuevo al más viejo. */
  readonly enEfectivo: readonly PrestamoEntregadoEnEfectivoHttp[];
  readonly hoy: string;
  /** Autorizados con la autorización vigente: del que vence primero al último. */
  readonly porEntregar: readonly PrestamoHttp[];
  /** Autorizados cuya autorización ya venció sin entregarse: se marcan vencidos. */
  readonly vencidos: readonly PrestamoHttp[];
  /** Entregados por transferencia que todavía no se ligan con el banco, del más viejo al más nuevo. */
  readonly sinConfirmar: readonly PrestamoEntregadoHttp[];
  /** Entregados ya ligados con el banco en los últimos `diasDeRecientes` días, del más nuevo al más viejo. */
  readonly confirmados: readonly PrestamoEntregadoHttp[];
  readonly diasDeRecientes: number;
  readonly cuentas: readonly CuentaDeLaEmpresaHttp[];
  readonly diasParaHallar: number;
  /** `[CAH.1.8]` Bajas y cierres transferidos que todavía no se ligan con el banco, de la más vieja a la más nueva. */
  readonly liquidacionesSinConfirmar: readonly TransferenciaDeLiquidacionHttp[];
  /** `[CAH.1.8]` Bajas y cierres ya ligados con el banco en los últimos `diasDeRecientes` días, de la más nueva a la más vieja. */
  readonly liquidacionesConfirmadas: readonly TransferenciaDeLiquidacionHttp[];
}

/**
 * `[CAH.1.8]` La transferencia de una baja o de lo de un socio en el cierre, para confirmarla en el banco
 * igual que la de un préstamo. `clave`: `baja:<folio>` o `cierre:<folio>|<empleado>`.
 */
export interface TransferenciaDeLiquidacionHttp {
  readonly clave: string;
  readonly tipo: 'baja' | 'cierre';
  readonly folio: string;
  readonly employeeCode: string;
  readonly nombre: string;
  /** Lo transferido, en centavos de MXN. */
  readonly importeMinor: string;
  readonly entregadoEl: string;
  readonly entregadoPor: string | null;
  readonly cuentaId: string | null;
  readonly cuentaNombre: string | null;
  readonly referencia: string | null;
  readonly liga: EstadoDeLaLigaHttp;
  readonly ventana: { readonly desde: string; readonly hasta: string };
  readonly estadoDeCuentaHasta: string | null;
  readonly movimiento: MovimientoDelBancoHttp | null;
  readonly ligadoPor: string | null;
  readonly ligadoEl: string | null;
  readonly candidatos: readonly MovimientoDelBancoHttp[];
}

export interface ResultadoDeEntregaHttp {
  readonly bandeja: BandejaDeEntregaHttp;
  readonly hecho: string;
}

// ── `[CAH.1.4d]` Los abonos por nómina: lo esperado contra lo que el recibo cobró ────────────────

export type SenalDelAbonoHttp = 'completo' | 'no_cobrado' | 'de_menos' | 'de_mas' | 'fuera_de_calendario' | 'conflicto' | 'sin_dato';

/** Una semana de un préstamo. `cobradoMinor: null` = sin dato todavía, o la semana trae un conflicto. */
export interface SemanaDeAbonoHttp {
  readonly sabado: string;
  /** El número del abono en el calendario; `null` si es un cobro fuera de él. */
  readonly n: number | null;
  readonly esperadoMinor: string;
  readonly cobradoMinor: string | null;
  readonly senal: SenalDelAbonoHttp;
  readonly conflicto: string | null;
}

/** Un préstamo que se está cobrando (o que ya se saldó), con su cuenta contra el recibo. */
export interface PrestamoEnCobroHttp extends PrestamoHttp {
  readonly entregadoEl: string | null;
  /** Lo que el recibo cobró (`057`) desde el primer abono; nunca lo que se supone. */
  readonly abonadoMinor: string;
  readonly pendienteMinor: string;
  readonly sobrepagoMinor: string;
  /** Lo que el calendario esperaba cobrado hasta el último dato del recibo. */
  readonly esperadoMinor: string;
  readonly atrasoMinor: string;
  readonly abonosRestantes: number;
  /** La semana del recibo en que lo cobrado alcanzó el total, o `null`. */
  readonly saldadoEnLaSemana: string | null;
  readonly proximoAbono: { readonly n: number; readonly sabado: string; readonly importeMinor: string } | null;
  /** Semana por semana, desde el primer abono: lo que el calendario esperaba contra lo que el recibo cobró. */
  readonly cobroPorSemana: readonly SemanaDeAbonoHttp[];
  /** Descuentos `057` antes del primer abono: no son de este préstamo. */
  readonly antesDelPrimerAbono: readonly { readonly sabado: string; readonly cobradoMinor: string }[];
  readonly semanasConConflicto: number;
  /** Si ya se dio por saldado: cuándo, quién y con qué semana del recibo. */
  readonly saldadoEl: string | null;
  readonly saldadoPor: string | null;
  readonly semanaSaldada: string | null;
  /** `[CAH.1.1c]` Lo que se cobró de su ahorro al darse de baja (cuenta como abonado), o `null`. */
  readonly compensadoConAhorro?: { readonly sabado: string; readonly importeMinor: string } | null;
}

/** Lo que Nóminas captura en ContPAQi una semana: el abono del calendario de cada préstamo. */
export interface DescuentoDeLaSemanaHttp {
  readonly folio: string;
  readonly employeeCode: string;
  readonly nombre: string;
  readonly n: number;
  readonly de: number;
  readonly importeMinor: string;
}

export interface BandejaDeAbonosHttp {
  readonly hoy: string;
  /** El sábado de la nómina cuyos descuentos se listan. */
  readonly semana: string;
  /** Hasta dónde llegó la carga del recibo: después de ella, «sin dato», no «no cobrado». */
  readonly ultimaSemanaConDato: string | null;
  readonly datoRecibidoEl: string | null;
  readonly descuentos: readonly DescuentoDeLaSemanaHttp[];
  /** Entregados sin saldar: primero los que el recibo ya cubrió, luego los atrasados, luego el resto. */
  readonly enCobro: readonly PrestamoEnCobroHttp[];
  /** Saldados en los últimos `diasDeRecientes` días, del más nuevo al más viejo. */
  readonly saldados: readonly PrestamoEnCobroHttp[];
  readonly diasDeRecientes: number;
}

export interface ResultadoDeAbonosHttp {
  readonly bandeja: BandejaDeAbonosHttp;
  readonly hecho: string;
}

// ── `[CAH.2.4]` Cuánto lleva cada socio en el LIBRO, y si cuadra ───────────────────────────────
//
// ⛔ Ningún campo se llama «saldo»: es lo REGISTRADO en el libro de la Suite. El libro todavía no ve
// la entrega (`[CAH.1.1c]`), ni el rendimiento, ni el otorgamiento del préstamo (`[CAH.1.4]`), ni el
// envío al banco (`[CAH.1.1b]`). Esas tres ausencias viajan como constantes `false` para que la
// pantalla las DIGA, no para que las adivine.

/** Un control de la ley 4. `cuadra: null` = no aplica, y `explicacion` dice por qué. */
export interface ControlDelLibroHttp {
  readonly cuadra: boolean | null;
  /** En centavos, con signo. */
  readonly diferenciaMinor: string;
  readonly explicacion: string;
}

/** Una persona con cuentas en el libro (las abre la inscripción, así que puede estar en cero). */
export interface PersonaEnElLibroHttp {
  readonly employeeCode: string;
  readonly nombre: string;
  /** Ahorro registrado (`056`), en centavos. NO es su saldo en el fondo. */
  readonly ahorradoMinor: string;
  /** Lo abonado al préstamo (`057`), en centavos. ⛔ NO es lo que debe: el otorgamiento no se registra todavía. */
  readonly abonadoAlPrestamoMinor: string;
  /** Semanas con asiento vivo. */
  readonly semanas: number;
  readonly ultimaSemana: string | null;
  /** Lo que el recibo descontó en esas mismas semanas y conceptos, en centavos. */
  readonly enReciboMinor: string;
  readonly cuadraConRecibo: boolean;
  /** Lo registrado menos lo que descontó el recibo. Positivo = el libro tiene de más. */
  readonly diferenciaConReciboMinor: string;
  /** Que su cuenta diga lo mismo que la suma de sus asientos vivos. */
  readonly cuadraConAsientos: boolean;
}

export interface LibroDeCajaDeAhorroHttp {
  readonly personas: readonly PersonaEnElLibroHttp[];
  readonly ahorradoMinor: string;
  readonly abonadoAlPrestamoMinor: string;
  /** Lo retenido de la nómina que el libro no ve enviado al banco, en centavos. */
  readonly retenidoNoEnviadoMinor: string;
  readonly asientosVivos: number;
  readonly semanasRegistradas: number;
  readonly ultimaSemana: string | null;
  readonly controles: {
    readonly cuentasContraAsientos: ControlDelLibroHttp;
    readonly sumaCero: ControlDelLibroHttp;
    readonly reciboContraLibro: ControlDelLibroHttp;
  };
  /**
   * `[CAH.1.1b]` Si hay al menos un envío al fondo registrado. `false` = no hay ninguno, y lo
   * enviado al banco se dice «Sin dato», no «$0.00».
   */
  readonly envioAlBancoRegistrado: boolean;
  /**
   * `[CAH.1.1b]` Lo que el fondo recibió por los envíos vivos, en centavos: lo que salió del banco más
   * lo que se descontó de su deuda con la empresa (`[CAH.1.4f]`).
   */
  readonly enviadoAlFondoMinor: string;
  /** `[CAH.1.4f]` De lo enviado, lo que no salió del banco: se descontó de la deuda del fondo con la empresa. */
  readonly reembolsadoMinor: string;
  /**
   * `[CAH.1.4f]` Lo que el fondo le debe HOY a la empresa por los préstamos que ella adelantó (saldo de
   * `FONDO_CAJA_AHORRO_DEBE`), en centavos. Se descuenta de los siguientes envíos.
   */
  readonly deudaDelFondoMinor: string;
  /**
   * `[CAH.1.1c]` Lo que se les entregó a quienes se dieron de baja (por transferencia desde la cuenta
   * de la empresa), en centavos. Optativo para las respuestas de antes.
   */
  readonly pagadoEnBajasMinor?: string;
  /** El adeudo del préstamo todavía no se mide (`[CAH.1.4]`). */
  readonly adeudoDePrestamoMedido: false;
}

/** Un movimiento de la cuenta de una persona: una semana registrada, o su reversa. */
export interface MovimientoEnElLibroHttp {
  readonly entryId: string;
  readonly seq: string;
  /**
   * `[CAH.1.1c]` `baja`: la liquidación de su baja (folio en `folioDeBaja`).
   * `[CAH.1.6]` `reparto`: su parte del rendimiento del cierre; `cierre`: lo que se le entregó en el cierre
   * (folio en `folioDeCierre`); `otro`: un asiento sin forma conocida, que se muestra como tal y nunca como semana.
   */
  readonly tipo: 'semana' | 'reversa' | 'baja' | 'reparto' | 'cierre' | 'otro';
  readonly folioDeBaja?: string | null;
  readonly folioDeCierre?: string | null;
  /** El sábado de la semana del recibo (también en una reversa: la de la semana que deshace). */
  readonly semana: string | null;
  readonly concepto: ConceptoDeAhorro | null;
  readonly cuenta: 'ahorro' | 'prestamo';
  /** Lo que movió en la cuenta de la persona, en centavos, con signo (una reversa resta). */
  readonly centavos: string;
  /** Cómo quedó esa cuenta después de este movimiento, en centavos. */
  readonly acumuladoMinor: string;
  /** La jornada del libro en que se registró (no la semana). */
  readonly registradoEl: string;
  /** El asiento que la deshizo, si se deshizo. */
  readonly deshechoPor: string | null;
  /** En una reversa, el asiento que deshace. */
  readonly deshaceA: string | null;
  /** En una reversa, por qué. */
  readonly motivo: string | null;
  /** Los documentos del recibo de nómina de los que salió (en una reversa, los de la semana que deshace). */
  readonly recibos: readonly string[];
}

export interface LibroDelAhorradorHttp {
  readonly employeeCode: string;
  readonly nombre: string;
  /** `false` = nunca se inscribió: no tiene cuentas en el libro. */
  readonly tieneCuentas: boolean;
  readonly ahorradoMinor: string;
  readonly abonadoAlPrestamoMinor: string;
  /** Del más viejo al más nuevo: así el acumulado se lee hacia abajo. */
  readonly movimientos: readonly MovimientoEnElLibroHttp[];
  readonly adeudoDePrestamoMedido: false;
}

// ── `[CAH.1.6]` El estado de cuenta del ahorrador ────────────────────────────────────────────

/**
 * Un movimiento de su ahorro, como lo lee el socio. `correccion` es una semana que se deshizo (dice por
 * qué); la semana deshecha sigue en la lista con `corregido: true`.
 */
export interface MovimientoDelEstadoDeCuentaHttp {
  readonly tipo: 'ahorro' | 'correccion' | 'reparto' | 'cierre' | 'baja' | 'otro';
  /** El sábado de la semana del recibo (en `ahorro` y `correccion`). */
  readonly semana: string | null;
  /** El folio del cierre o de la baja. */
  readonly folio: string | null;
  readonly registradoEl: string;
  /** Con signo: lo que sale de su ahorro resta. */
  readonly centavos: string;
  /** Cómo quedó su ahorro después de este movimiento. */
  readonly acumuladoMinor: string;
  readonly corregido: boolean;
  readonly motivo: string | null;
}

/** Un préstamo suyo. `pagando`: entregado y en cobro por nómina. */
export interface PrestamoDelEstadoDeCuentaHttp {
  readonly folio: string;
  readonly estado: 'por_autorizar' | 'autorizado' | 'pagando' | 'saldado';
  readonly prestadoMinor: string;
  /** Lo que paga en total: lo prestado, su interés y su cargo. */
  readonly totalMinor: string;
  /** Lo cobrado por nómina (y de su ahorro, si se compensó). `null` = todavía no se entrega. */
  readonly pagadoMinor: string | null;
  readonly faltaMinor: string | null;
  readonly semanas: number;
  readonly abonoMinor: string;
  readonly abonosRestantes: number | null;
  readonly proximoAbono: { readonly sabado: string; readonly importeMinor: string } | null;
  /** Lo que ya debía estar cobrado y no está. `'0'` = al corriente. */
  readonly atrasoMinor: string | null;
  readonly aval: { readonly codigo: string; readonly nombre: string };
  readonly entregadoEl: string | null;
  readonly saldadoEl: string | null;
}

/** Un préstamo de otra persona del que este socio es aval: si ella no paga, la diferencia se le descuenta a él. */
export interface AvalDelEstadoDeCuentaHttp {
  readonly folio: string;
  readonly deudorCodigo: string;
  readonly deudorNombre: string;
  readonly totalMinor: string;
  readonly faltaMinor: string;
  readonly atrasoMinor: string;
}

/** Lo que ve el socio en su teléfono (la liga) y lo que imprime Servicios al Personal: lo mismo. */
export interface EstadoDeCuentaHttp {
  /** El día en que se leyó, AAAA-MM-DD (hora de México). */
  readonly hoy: string;
  readonly employeeCode: string;
  readonly nombre: string;
  /** `null`: nunca se inscribió. */
  readonly socio: { readonly numero: number; readonly desde: string; readonly bajaEl: string | null; readonly cuotaMinor: string | null } | null;
  readonly ahorradoMinor: string;
  /** La última semana registrada en su cuenta; `null` si ninguna. */
  readonly registradoHasta: string | null;
  /** La última semana con dato del recibo de nómina: lo posterior todavía no se ve. */
  readonly reciboHasta: string | null;
  /** Del más nuevo al más viejo. */
  readonly movimientos: readonly MovimientoDelEstadoDeCuentaHttp[];
  readonly prestamos: readonly PrestamoDelEstadoDeCuentaHttp[];
  readonly avalDe: readonly AvalDelEstadoDeCuentaHttp[];
}

/** El estado de cuenta como lo ve Servicios al Personal: además, su liga viva. */
export interface EstadoDeCuentaRhHttp extends EstadoDeCuentaHttp {
  readonly liga: { readonly venceEl: string; readonly creadaEl: string; readonly vecesAbierta: number; readonly ultimaVez: string | null } | null;
}

/** La liga recién generada. ⛔ El token se ve UNA vez: el servidor sólo guarda su huella. */
export interface LigaDelEstadoDeCuentaHttp {
  readonly token: string;
  /** La liga completa que se le da al socio (QR o WhatsApp): `APP_PUBLIC_URL` o el origen de quien la pidió. */
  readonly url: string;
  readonly venceEl: string;
}

// ── `[CAH.1.1b]` El envío semanal al fondo ─────────────────────────────────────────────────

/** Qué pasa con el envío de una semana. */
export type EstadoDelEnvioHttp = 'registrado' | 'propuesto' | 'varios_candidatos' | 'sin_envio' | 'se_descuenta_todo' | 'nada_que_enviar';

/** Una salida del estado de cuenta que puede ser el envío de una semana. */
export interface SalidaCandidataHttp {
  readonly movimientoId: string;
  readonly fecha: string;
  /** El concepto tal como lo trae el estado de cuenta (desde noviembre, «PAGO CHEQUE EFECTIVO»). */
  readonly concepto: string;
  readonly cuentaBanco: string;
  readonly centavos: string;
  /** `[CAH.1.4f]` Si ésta fue el envío, lo que se descuenta de la deuda del fondo (ahorro − salida). `'0'` = envío completo. */
  readonly reembolsoMinor: string;
}

export interface EnvioDeLaSemanaHttp {
  readonly semana: string;
  /** El día de pago del recibo. */
  readonly pagadoEl: string | null;
  /** El ahorro (056) registrado de la semana: lo que tiene que salir al fondo, en centavos. */
  readonly ahorroMinor: string;
  /**
   * Lo abonado al préstamo (057) registrado. ⚠️ No se busca en el banco: a quién se le debe es la
   * D1, abierta. Se dice «sin envío conocido», nunca diferencia.
   */
  readonly prestamoMinor: string;
  readonly estado: EstadoDelEnvioHttp;
  readonly candidatos: readonly SalidaCandidataHttp[];
  /**
   * `[CAH.1.4f]` Si la semana no se ha enviado: lo que se descuenta por la deuda del fondo con la
   * empresa (el ahorro o la deuda, lo menor). Lo que hay que mandar al fondo es `ahorroMinor` menos esto.
   */
  readonly reembolsoSugeridoMinor: string;
  /** El envío registrado, si ya lo tiene. */
  readonly envio: {
    readonly entryId: string;
    /** `''` = no salió nada del banco: todo el ahorro se descontó de la deuda del fondo (`[CAH.1.4f]`). */
    readonly movimientoId: string;
    /** Lo que recibió el fondo: todo el ahorro de la semana. */
    readonly centavos: string;
    /** `[CAH.1.4f]` Lo que salió del banco. */
    readonly salidaMinor: string;
    /** `[CAH.1.4f]` Lo que se descontó de la deuda del fondo con la empresa. */
    readonly reembolsoMinor: string;
    readonly fecha: string | null;
    readonly concepto: string | null;
    readonly cuentaBanco: string | null;
    /** Si se pidió deshacerlo y espera la firma de otra persona. */
    readonly reversaPedida: boolean;
    /** Por qué se pidió deshacerlo, si se pidió. */
    readonly motivo: string | null;
    /** El usuario que lo pidió: quien lo pidió no lo firma, y la pantalla no le ofrece firmar. */
    readonly pedidaPor: string | null;
  } | null;
}

export interface BandejaDeEnviosHttp {
  readonly semanas: readonly EnvioDeLaSemanaHttp[];
  /** Hasta qué día llega el estado de cuenta cargado: sin él, «sin envío» puede ser «no ha llegado». */
  readonly estadoDeCuentaHasta: string | null;
  /** Cuántos días después del pago se buscan salidas para proponer. */
  readonly diasDeVentana: number;
  /** `[CAH.1.4f]` Lo que el fondo le debe hoy a la empresa por préstamos adelantados, en centavos. */
  readonly deudaDelFondoMinor: string;
}

export interface ResultadoDeEnvioHttp {
  readonly semana: string;
  readonly entryId: string;
  /** `false` = ya estaba registrado con ese mismo movimiento: repetir no duplica. */
  readonly nuevo: boolean;
}

/** Por qué no se pudo registrar un envío. La pantalla lo dice con estas palabras. */
export type MotivoDeRechazoDelEnvioHttp =
  | 'semana_sin_ahorro_registrado' | 'semana_ya_enviada' | 'movimiento_no_es_salida'
  | 'importe_distinto' | 'antes_del_pago' | 'movimiento_ya_usado' | 'movimiento_no_existe'
  | 'reembolso_mayor_que_la_deuda' | 'deuda_menor_que_el_ahorro';

/** El motivo del rechazo, en palabras de Tesorería. */
export function motivoDelEnvioEnPalabras(m: MotivoDeRechazoDelEnvioHttp): string {
  switch (m) {
    case 'semana_sin_ahorro_registrado': return 'La semana no tiene ahorro registrado: primero regístrala.';
    case 'semana_ya_enviada': return 'La semana ya tiene su envío con otro movimiento del banco. Para cambiarlo, deshaz el envío.';
    case 'movimiento_no_es_salida': return 'Ese movimiento no es una salida del banco.';
    case 'importe_distinto': return 'El importe del movimiento no es el ahorro de la semana.';
    case 'antes_del_pago': return 'El movimiento es anterior al pago de la semana.';
    case 'movimiento_ya_usado': return 'Ese movimiento ya es el envío de otra semana.';
    case 'reembolso_mayor_que_la_deuda': return 'Salió menos que el ahorro de la semana, y la diferencia es más de lo que el fondo le debe a la empresa.';
    case 'deuda_menor_que_el_ahorro': return 'Lo que el fondo le debe a la empresa no cubre todo el ahorro de la semana: una parte tiene que salir del banco.';
    default: return 'No se encontró ese movimiento en el estado de cuenta.';
  }
}

/** El estado de un socio, en palabras de quien lo opera. ⛔ Sin códigos internos. */
export function estadoDeSocioEnPalabras(e: EstadoDeSocioHttp | null, leftOn: string | null): string {
  if (leftOn) return 'Dado de baja';
  if (e === 'suspendido') return 'Suspendido';
  if (e === 'activo') return 'Activo';
  return 'Sin estado registrado';
}

/** La marca del contraste, en palabras. La que más importa es la de quien no es socio. */
export function marcaDelReciboEnPalabras(m: MarcaDelReciboHttp): string {
  switch (m) {
    case 'cuadra': return 'Cuadra';
    case 'importe_distinto': return 'Descontó otro importe';
    case 'sin_descuento': return 'No se le descontó';
    case 'descuento_en_suspension': return 'Se le descontó estando suspendido';
    case 'no_es_socio': return 'No está inscrito en el fondo';
    default: return 'El fondo no tenía cuota dictada';
  }
}

// ── [CAH.1.1c] La liquidación de quien se da de baja ────────────────────────────────────────

export type EstadoDeLaBajaHttp = 'por_entregar' | 'entregado' | 'cancelado';

/** Centavos, sin impuestos. En vivo mientras está por entregar; fijada al entregar. */
export interface LiquidacionDeBajaHttp {
  /** Lo que su cuenta de ahorro tiene. Sin intereses: los reparte el cierre entre quienes siguen. */
  readonly ahorroMinor: string;
  /** Lo que todavía debe de su préstamo (0 si no tiene). */
  readonly pendienteMinor: string;
  /** Lo que se cobra de su ahorro para el préstamo. */
  readonly compensadoMinor: string;
  /** Lo que se le transfiere. */
  readonly aEntregarMinor: string;
  /** Lo que su ahorro no alcanzó: lo descuenta Nóminas del finiquito y, si no alcanza, al aval. */
  readonly faltaMinor: string;
}

export interface BajaHttp {
  readonly folio: string;
  readonly employeeCode: string;
  readonly nombre: string;
  readonly leftOn: string;
  readonly motivoDeLaBaja: string | null;
  readonly estado: EstadoDeLaBajaHttp;
  /** La última semana de nómina que se le pagó como socio: la que hay que esperar para liquidar. */
  readonly semanaDeLaBaja: string;
  readonly prestamo: { readonly folio: string; readonly avalCodigo: string; readonly avalNombre: string } | null;
  /** `null` si no se puede calcular (dos préstamos vivos, o semanas del recibo por aclarar). */
  readonly liquidacion: LiquidacionDeBajaHttp | null;
  /** Por qué todavía no se entrega; `null` si ya se puede. */
  readonly bloqueo: { readonly motivo: string; readonly razon: string } | null;
  /** La última semana de ahorro registrada en su cuenta. */
  readonly ahorroRegistradoHasta: string | null;
  readonly abiertaPor: string | null;
  readonly abiertaEl: string | null;
  readonly entregadaPor: string | null;
  readonly entregadaEl: string | null;
  readonly medio: 'transferencia' | 'efectivo' | 'sin_dinero' | null;
  readonly cuentaNombre: string | null;
  readonly referencia: string | null;
  /** `[CAH.1.7]` ¿Su efectivo ya está en la caja de la caja de ahorro? Entonces no se transfiere ni se cancela: se entrega desde la caja. */
  readonly efectivoEnLaCaja: boolean;
  /** `[CAH.1.7]` En efectivo: por qué, y quién atestiguó. */
  readonly motivoDelEfectivo: string | null;
  readonly testigo: string | null;
  /** `[CAH.1.8]` Por transferencia: el día del movimiento del banco que la confirma, o `null` si todavía no se confirma. */
  readonly confirmadaEnElBanco: string | null;
  readonly canceladaPor: string | null;
  readonly canceladaEl: string | null;
  readonly motivoDeCancelacion: string | null;
  /** Quien registró la baja no la entrega. */
  readonly puedoEntregar: boolean;
}

export interface BandejaDeBajasHttp {
  readonly hoy: string;
  readonly ultimaSemanaConDato: string | null;
  readonly porEntregar: readonly BajaHttp[];
  /** Entregadas o canceladas en los últimos `diasDeRecientes` días. */
  readonly recientes: readonly BajaHttp[];
  readonly cuentas: readonly CuentaDeLaEmpresaHttp[];
  readonly diasDeRecientes: number;
}

export interface ResultadoDeBajaHttp {
  readonly bandeja: BandejaDeBajasHttp;
  readonly hecho: string;
}

// ── [CAH.1.5] El cierre del ciclo ──────────────────────────────────────────────────────────────

export type EstadoDelCierreHttp = 'por_autorizar' | 'autorizado' | 'regresado' | 'entregado' | 'cancelado';

/** Lo que el fondo tiene, lo que debe y lo que rindió, en centavos (string). */
export interface RendimientoDelCierreHttp {
  /** El saldo del estado de cuenta del fondo al corte, como lo capturó Tesorería. */
  readonly saldoDelBancoMinor: string;
  /** Lo que la empresa retuvo y no le mandó al fondo. */
  readonly retenidoMinor: string;
  /** Lo que el fondo le debe a la empresa por lo que ella adelantó. */
  readonly deudaDelFondoMinor: string;
  /** Lo que los socios deben de préstamo y su ahorro cubre: se cobra en el cierre. */
  readonly cobrableMinor: string;
  readonly tieneMinor: string;
  readonly ahorradoMinor: string;
  /** Lo que los socios deben más allá de su ahorro: no se reparte hasta cobrarse. */
  readonly noRepartibleMinor: string;
  readonly rendimientoMinor: string;
  /** El interés y los cargos de los préstamos del ciclo. */
  readonly explicadoMinor: string;
  /** Lo que el banco dio de más o cobró: rendimiento + no repartible − explicado. */
  readonly diferenciaMinor: string;
}

/** Lo de un socio en el cierre. Antes de autorizar es una vista previa; después, lo fijado. */
export interface RenglonDelCierreHttp {
  readonly employeeCode: string;
  readonly nombre: string;
  readonly ahorroMinor: string;
  readonly parteMinor: string;
  readonly pendienteMinor: string;
  readonly prestamo: { readonly folio: string; readonly avalCodigo: string; readonly avalNombre: string } | null;
  readonly compensadoMinor: string;
  readonly aEntregarMinor: string;
  readonly faltaMinor: string;
  /** `null` mientras el cierre no se autoriza. */
  readonly estado: 'por_entregar' | 'entregado' | null;
  /** Según la lista de cheques de nómina: no cobra por banco, y lo suyo se entrega en efectivo desde la caja (`[CAH.1.7]`). */
  readonly noCobraPorBanco: boolean;
  readonly medio: 'transferencia' | 'efectivo' | 'sin_dinero' | null;
  readonly cuentaNombre: string | null;
  readonly referencia: string | null;
  readonly entregadoPor: string | null;
  readonly entregadoEl: string | null;
  /** `[CAH.1.7]` ¿Su efectivo ya está en la caja de la caja de ahorro? Entonces no se transfiere: se entrega desde la caja. */
  readonly efectivoEnLaCaja: boolean;
  /** `[CAH.1.7]` En efectivo: por qué, y quién atestiguó. */
  readonly motivoDelEfectivo: string | null;
  readonly testigo: string | null;
  /** `[CAH.1.8]` Por transferencia: el día del movimiento del banco que la confirma, o `null` si todavía no se confirma. */
  readonly confirmadaEnElBanco: string | null;
}

export interface CierreHttp {
  readonly folio: string;
  readonly estado: EstadoDelCierreHttp;
  readonly anio: number;
  readonly fechaDelEstadoDeCuenta: string;
  readonly referenciaDelEstadoDeCuenta: string;
  /** Lo calculado al abrir: lo que se autoriza. */
  readonly rendimiento: RendimientoDelCierreHttp;
  readonly socios: number;
  readonly aEntregarMinor: string;
  readonly compensadoMinor: string;
  /** Lo que el fondo tiene que regresar a la cuenta de la empresa. */
  readonly regresoMinor: string;
  /** Por autorizar: `true` si lo de hoy ya no es lo que se abrió (hay que cancelar y abrir otro). */
  readonly cambioDesdeQueSeAbrio: boolean;
  readonly renglones: readonly RenglonDelCierreHttp[];
  readonly porEntregar: number;
  readonly abiertoPor: string | null;
  readonly abiertoEl: string | null;
  readonly autorizadoPor: string | null;
  readonly autorizadoEl: string | null;
  readonly regresoCuentaNombre: string | null;
  readonly regresoReferencia: string | null;
  readonly regresoPor: string | null;
  readonly regresoEl: string | null;
  readonly terminadoEl: string | null;
  readonly canceladoPor: string | null;
  readonly canceladoEl: string | null;
  readonly motivoDeCancelacion: string | null;
  /** Quien lo abrió no lo autoriza. */
  readonly puedoAutorizar: boolean;
  /** Quien lo autorizó no entrega. */
  readonly puedoEntregar: boolean;
}

export interface VistaDelCierreHttp {
  readonly hoy: string;
  /** El ciclo abierto (sin cierre vivo) o el que se está cerrando; `null` si no hay ninguno registrado. */
  readonly ciclo: { readonly anio: number; readonly ultimaSemana: string; readonly pagoDeLaUltima: string } | null;
  /** Por qué todavía no se puede abrir el cierre; `null` si ya se puede. */
  readonly bloqueo: { readonly motivo: string; readonly razon: string } | null;
  /** Lo que se sabe hoy, antes de capturar el banco. */
  readonly antesDelBanco: {
    readonly socios: number;
    readonly ahorradoMinor: string;
    readonly retenidoMinor: string;
    readonly deudaDelFondoMinor: string;
    readonly cobrableMinor: string;
    readonly noRepartibleMinor: string;
    readonly explicadoMinor: string;
  };
  readonly cierre: CierreHttp | null;
  /** Los cierres cancelados de este ciclo, del más nuevo al más viejo. */
  readonly cancelados: readonly CierreHttp[];
  readonly cuentas: readonly CuentaDeLaEmpresaHttp[];
}

export interface ResultadoDelCierreHttp {
  readonly vista: VistaDelCierreHttp;
  readonly hecho: string;
}
