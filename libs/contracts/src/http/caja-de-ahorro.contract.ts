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
  /** `[CAH.1.1b]` Lo que los envíos vivos sacaron por el banco hacia el fondo, en centavos. */
  readonly enviadoAlFondoMinor: string;
  /** El adeudo del préstamo todavía no se mide (`[CAH.1.4]`). */
  readonly adeudoDePrestamoMedido: false;
}

/** Un movimiento de la cuenta de una persona: una semana registrada, o su reversa. */
export interface MovimientoEnElLibroHttp {
  readonly entryId: string;
  readonly seq: string;
  readonly tipo: 'semana' | 'reversa';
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

// ── `[CAH.1.1b]` El envío semanal al fondo ─────────────────────────────────────────────────

/** Qué pasa con el envío de una semana. */
export type EstadoDelEnvioHttp = 'registrado' | 'propuesto' | 'varios_candidatos' | 'sin_envio' | 'nada_que_enviar';

/** Una salida del estado de cuenta que puede ser el envío de una semana. */
export interface SalidaCandidataHttp {
  readonly movimientoId: string;
  readonly fecha: string;
  /** El concepto tal como lo trae el estado de cuenta (desde noviembre, «PAGO CHEQUE EFECTIVO»). */
  readonly concepto: string;
  readonly cuentaBanco: string;
  readonly centavos: string;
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
  /** El envío registrado, si ya lo tiene. */
  readonly envio: {
    readonly entryId: string;
    readonly movimientoId: string;
    readonly centavos: string;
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
  | 'importe_distinto' | 'antes_del_pago' | 'movimiento_ya_usado' | 'movimiento_no_existe';

/** El motivo del rechazo, en palabras de Tesorería. */
export function motivoDelEnvioEnPalabras(m: MotivoDeRechazoDelEnvioHttp): string {
  switch (m) {
    case 'semana_sin_ahorro_registrado': return 'La semana no tiene ahorro registrado: primero regístrala.';
    case 'semana_ya_enviada': return 'La semana ya tiene su envío con otro movimiento del banco. Para cambiarlo, deshaz el envío.';
    case 'movimiento_no_es_salida': return 'Ese movimiento no es una salida del banco.';
    case 'importe_distinto': return 'El importe del movimiento no es el ahorro de la semana.';
    case 'antes_del_pago': return 'El movimiento es anterior al pago de la semana.';
    case 'movimiento_ya_usado': return 'Ese movimiento ya es el envío de otra semana.';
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
