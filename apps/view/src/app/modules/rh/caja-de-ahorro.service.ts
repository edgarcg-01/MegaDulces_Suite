import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import type {
  BandejaDeSemanasHttp, ResultadoDeReversoHttp, ResultadoDeSemanaHttp,
  ReversoDeSemanaHttp, SemanaDeAhorroHttp,
  PadronDelFondoHttp, ResultadoDelPadronHttp, EstadoDeSocioHttp, ContrasteDeSemanaHttp,
  LibroDeCajaDeAhorroHttp, LibroDelAhorradorHttp,
  BandejaDeEnviosHttp, ResultadoDeEnvioHttp,
  BaseDeLaTasaHttp, CondicionDelSolicitanteHttp, ReglasDelPrestamoHttp, ResultadoDeReglaHttp,
  CotizacionDePrestamoHttp, ParaPedirPrestamoHttp, ResultadoDePrestamoHttp,
  BandejaDePrestamosHttp, ResultadoDeAutorizacionHttp,
  BandejaDeEntregaHttp, ResultadoDeEntregaHttp, BandejaDeBajasHttp, ResultadoDeBajaHttp,
  BandejaDeAbonosHttp, ResultadoDeAbonosHttp,
  VistaDelCierreHttp, ResultadoDelCierreHttp,
  EstadoDeCuentaRhHttp, LigaDelEstadoDeCuentaHttp,
} from '@megadulces/contracts';
import { environment } from '../../../environments/environment';

/**
 * `[CAH.1.2]` — La semana de caja de ahorro.
 *
 * La bandeja, el detalle de una semana y registrarla; y de `[CAH.1.3]`, en qué estado está su
 * reverso, pedirlo y firmarlo. Las dos lecturas no escriben nada.
 *
 * ⭐ **Pedir no deshace.** `pedirReversa` deja una solicitud por asiento y no mueve un peso;
 * `firmarReversa` es la que escribe los asientos contrarios, y la base la rechaza si la firma
 * quien la pidió. Por eso son dos llamadas y dos llaves, no un botón con dos modos.
 */
@Injectable({ providedIn: 'root' })
export class CajaDeAhorroService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/rh/caja-de-ahorro`;

  /** Las semanas de la ventana. `desde` es un sábado; sin él, el servidor usa su ventana. */
  bandeja(desde?: string): Observable<BandejaDeSemanasHttp> {
    const params = desde ? new HttpParams().set('desde', desde) : undefined;
    return this.http.get<BandejaDeSemanasHttp>(`${this.base}/semanas`, { params });
  }

  /** Lo que se registraría de una semana, persona por persona. No escribe. */
  semana(sabado: string): Observable<SemanaDeAhorroHttp> {
    return this.http.get<SemanaDeAhorroHttp>(`${this.base}/semana/${sabado}`);
  }

  /** Registra la semana en el libro. Repetirlo no duplica: el libro lo impide. */
  registrar(sabado: string): Observable<ResultadoDeSemanaHttp> {
    return this.http.post<ResultadoDeSemanaHttp>(`${this.base}/semana/${sabado}/asentar`, {});
  }

  /** En qué estado está el reverso de la semana. No escribe; pide la misma llave que mirar. */
  reverso(sabado: string): Observable<ReversoDeSemanaHttp> {
    return this.http.get<ReversoDeSemanaHttp>(`${this.base}/semana/${sabado}/reverso`);
  }

  /** PIDE deshacer la semana. ⭐ No revierte nada: deja la solicitud esperando otra firma. */
  pedirReversa(sabado: string, motivo: string): Observable<ResultadoDeReversoHttp> {
    return this.http.post<ResultadoDeReversoHttp>(`${this.base}/semana/${sabado}/reversa`, { motivo });
  }

  /** FIRMA lo pedido: acá sí se escriben los asientos contrarios. La base rechaza al que pidió. */
  firmarReversa(sabado: string): Observable<ResultadoDeReversoHttp> {
    return this.http.post<ResultadoDeReversoHttp>(`${this.base}/semana/${sabado}/reversa/autorizar`, {});
  }

  // ── `[CAH.1.0a-d]` El PADRÓN del fondo ─────────────────────────────────────────────────────
  // ⛔ No es `ahorradores`: aquello sale del recibo y dice lo que PASÓ; esto es lo que una
  // persona DECIDIÓ. Las dos lecturas no escriben; los cuatro actos sí, y piden otra llave.

  /** Quién está inscrito, con qué cuota y en qué estado. No escribe. */
  padron(): Observable<PadronDelFondoHttp> {
    return this.http.get<PadronDelFondoHttp>(`${this.base}/padron`);
  }

  /** Inscribe a una persona. El número de socio lo asigna el servidor; abre sus dos cuentas del libro dentro del alta. */
  inscribir(datos: { empleado: string; desde: string; cuotaMinor: string; autoridad: string }): Observable<ResultadoDelPadronHttp> {
    return this.http.post<ResultadoDelPadronHttp>(`${this.base}/padron/inscribir`, datos);
  }

  /** Cambia la cuota desde una fecha. La semana ya registrada conserva la que regía ese día. */
  cambiarCuota(empleado: string, datos: { desde: string; cuotaMinor: string; autoridad: string }): Observable<ResultadoDelPadronHttp> {
    return this.http.post<ResultadoDelPadronHttp>(`${this.base}/padron/${empleado}/cuota`, datos);
  }

  /** Suspende o reanuda. Sigue siendo socia; el fondo deja de esperarle descuento. */
  cambiarEstado(empleado: string, datos: { desde: string; estado: EstadoDeSocioHttp; motivo?: string; autoridad: string }): Observable<ResultadoDelPadronHttp> {
    return this.http.post<ResultadoDelPadronHttp>(`${this.base}/padron/${empleado}/estado`, datos);
  }

  /** Da de baja. ⛔ No entrega el ahorro: eso lo hace el fondo y la Suite no lo atestigua. */
  darDeBaja(empleado: string, datos: { el: string; motivo: string }): Observable<ResultadoDelPadronHttp> {
    return this.http.post<ResultadoDelPadronHttp>(`${this.base}/padron/${empleado}/baja`, datos);
  }

  /** Qué descontó el recibo contra lo que el fondo dictó, esa semana. No escribe. */
  contraste(sabado: string): Observable<ContrasteDeSemanaHttp> {
    return this.http.get<ContrasteDeSemanaHttp>(`${this.base}/padron/contraste/${sabado}`);
  }

  // ── `[CAH.2.4]` Lo que la Suite tiene REGISTRADO de cada socio ─────────────────────────────
  // ⛔ No es su saldo en el fondo: la entrega del ahorro y el otorgamiento del préstamo no se
  // registran todavía. Las dos lecturas no escriben y piden la misma llave que mirar.

  /** Lo registrado de todos los socios, el total y los tres controles del cuadre. No escribe. */
  verLibro(): Observable<LibroDeCajaDeAhorroHttp> {
    return this.http.get<LibroDeCajaDeAhorroHttp>(`${this.base}/libro`);
  }

  /** Los movimientos de un socio, semana por semana, con lo que se deshizo. No escribe. */
  verLibroDelAhorrador(empleado: string): Observable<LibroDelAhorradorHttp> {
    return this.http.get<LibroDelAhorradorHttp>(`${this.base}/libro/${encodeURIComponent(empleado)}`);
  }

  // ── `[CAH.1.1b]` El envío semanal al fondo ────────────────────────────────────────────────
  // La Suite propone la salida del banco y una persona la confirma: nunca se une sola.
  // Deshacerla pide dos personas, igual que deshacer una semana.

  /** Cada semana registrada con su envío o sus salidas candidatas. No escribe. */
  envios(): Observable<BandejaDeEnviosHttp> {
    return this.http.get<BandejaDeEnviosHttp>(`${this.base}/envios`);
  }

  /** Une la semana con la salida del banco elegida. Repetirlo con la misma salida no duplica. */
  registrarEnvio(sabado: string, movimiento: string): Observable<ResultadoDeEnvioHttp> {
    return this.http.post<ResultadoDeEnvioHttp>(`${this.base}/semana/${sabado}/envio`, { movimiento });
  }

  /**
   * `[CAH.1.4f]` Registra la semana sin transferencia: lo que el fondo le debe a la empresa cubre todo
   * su ahorro. Repetirlo no duplica.
   */
  registrarEnvioSinTransferencia(sabado: string): Observable<ResultadoDeEnvioHttp> {
    return this.http.post<ResultadoDeEnvioHttp>(`${this.base}/semana/${sabado}/envio/sin-transferencia`, {});
  }

  /** Pide deshacer el envío. No mueve nada: espera la firma de otra persona. */
  pedirReversaDeEnvio(sabado: string, motivo: string): Observable<{ semana: string; pedida: boolean }> {
    return this.http.post<{ semana: string; pedida: boolean }>(`${this.base}/semana/${sabado}/envio/reversa`, { motivo });
  }

  /** Firma la reversa del envío. La base la rechaza si la firma quien la pidió. */
  firmarReversaDeEnvio(sabado: string): Observable<{ semana: string; autorizada: boolean }> {
    return this.http.post<{ semana: string; autorizada: boolean }>(`${this.base}/semana/${sabado}/envio/reversa/autorizar`, {});
  }

  // ── `[CAH.1.4r]` Las reglas del préstamo: la tasa de cada plazo y el tope por persona ──────────
  // Ninguna se edita ni se borra: se fija otra desde una fecha y la anterior se cierra el día antes.

  /** Las tasas, los topes y lo que falta para poder prestar. No escribe. */
  reglas(): Observable<ReglasDelPrestamoHttp> {
    return this.http.get<ReglasDelPrestamoHttp>(`${this.base}/reglas`);
  }

  /** Fija la tasa de un plazo desde hoy o después. Es también como se agrega un plazo. */
  fijarTasa(datos: {
    condicion: CondicionDelSolicitanteHttp; semanas: number; tasaPct: string; base: BaseDeLaTasaHttp;
    desde: string; autoridad: string; referencia?: string;
  }): Observable<ResultadoDeReglaHttp> {
    return this.http.post<ResultadoDeReglaHttp>(`${this.base}/reglas/tasa`, datos);
  }

  /** Deja de ofrecer un plazo desde una fecha. No borra nada: su tasa se cierra el día antes. */
  dejarDeOfrecer(datos: { condicion: CondicionDelSolicitanteHttp; semanas: number; desde: string }): Observable<ResultadoDeReglaHttp> {
    return this.http.post<ResultadoDeReglaHttp>(`${this.base}/reglas/tasa/dejar-de-ofrecer`, datos);
  }

  /** Fija el tope por persona, en centavos, desde hoy o después. */
  fijarTope(datos: { maximoMinor: string; desde: string; autoridad: string; referencia?: string }): Observable<ResultadoDeReglaHttp> {
    return this.http.post<ResultadoDeReglaHttp>(`${this.base}/reglas/tope`, datos);
  }

  /** Fija el último sábado con descuento del ciclo de un año. Se corrige mientras ningún préstamo lo use. */
  fijarCierre(datos: { year: number; ultimoSabado: string; autoridad: string; referencia?: string }): Observable<ResultadoDeReglaHttp> {
    return this.http.post<ResultadoDeReglaHttp>(`${this.base}/reglas/cierre`, datos);
  }

  // ── `[CAH.1.4p]` Pedir un préstamo ─────────────────────────────────────────────────────────
  // Pedir no entrega dinero: deja el préstamo por autorizar. Autorizar y entregar son de otras dos personas.

  /** Las reglas vigentes, la nómina y lo ya pedido. No escribe. */
  paraPedir(): Observable<ParaPedirPrestamoHttp> {
    return this.http.get<ParaPedirPrestamoHttp>(`${this.base}/prestamos/para-pedir`);
  }

  /** Lo que costaría, sin escribir nada. */
  cotizar(datos: { empleado: string; aval: string | null; importeMinor: string; semanas: number; primerAbono: string }): Observable<CotizacionDePrestamoHttp> {
    return this.http.post<CotizacionDePrestamoHttp>(`${this.base}/prestamos/cotizar`, datos);
  }

  /** Pide el préstamo. Repetirlo con el mismo `clientUuid` devuelve el mismo préstamo. */
  pedir(datos: {
    clientUuid: string; empleado: string; aval: string; importeMinor: string; semanas: number; primerAbono: string; firmaAval: string;
    /** El total del texto que firmó el aval: si el servidor calcula otro, rechaza y pide firmar otra vez. */
    totalAceptadoMinor: string;
  }): Observable<ResultadoDePrestamoHttp> {
    return this.http.post<ResultadoDePrestamoHttp>(`${this.base}/prestamos`, datos);
  }

  // ── `[CAH.1.4a]` Autorizar un préstamo ─────────────────────────────────────────────────────
  // Autorizar compromete el dinero del fondo unos días; NO lo entrega. Quien pidió no autoriza.

  /** Lo que espera autorización, lo autorizado sin entregar y lo que hay en el fondo. No escribe. */
  bandejaDePrestamos(): Observable<BandejaDePrestamosHttp> {
    return this.http.get<BandejaDePrestamosHttp>(`${this.base}/prestamos/bandeja`);
  }

  /** Autoriza un préstamo si cabe en el fondo. */
  autorizarPrestamo(folio: string): Observable<ResultadoDeAutorizacionHttp> {
    return this.http.post<ResultadoDeAutorizacionHttp>(`${this.base}/prestamos/${encodeURIComponent(folio)}/autorizar`, {});
  }

  /** No autoriza un préstamo: queda cancelado con el motivo. */
  rechazarPrestamo(folio: string, motivo: string): Observable<ResultadoDeAutorizacionHttp> {
    return this.http.post<ResultadoDeAutorizacionHttp>(`${this.base}/prestamos/${encodeURIComponent(folio)}/rechazar`, { motivo });
  }

  // ── `[CAH.1.4b]` Entregar por transferencia y ligar al banco ──
  // Tesorería marca la transferencia al hacerla; el movimiento del estado de cuenta se liga después.

  /** Lo autorizado por entregar, lo vencido y las transferencias sin confirmar en el banco. No escribe. */
  bandejaDeEntrega(): Observable<BandejaDeEntregaHttp> {
    return this.http.get<BandejaDeEntregaHttp>(`${this.base}/prestamos/entregas`);
  }

  /** Marca la transferencia: de qué cuenta de la empresa salió y con qué referencia del banco. */
  entregarPrestamo(folio: string, cuentaId: string, referencia: string): Observable<ResultadoDeEntregaHttp> {
    return this.http.post<ResultadoDeEntregaHttp>(`${this.base}/prestamos/${encodeURIComponent(folio)}/entregar`, { cuentaId, referencia });
  }

  /** `[CAH.1.8]` Liga la transferencia de una baja o de un socio en el cierre (por su clave) con su movimiento del banco. */
  confirmarTransferencia(clave: string, movimientoId: string): Observable<ResultadoDeEntregaHttp> {
    return this.http.post<ResultadoDeEntregaHttp>(`${this.base}/prestamos/transferencias/confirmar`, { clave, movimientoId });
  }

  /** Liga la transferencia con su movimiento del estado de cuenta. */
  ligarPrestamo(folio: string, movimientoId: string): Observable<ResultadoDeEntregaHttp> {
    return this.http.post<ResultadoDeEntregaHttp>(`${this.base}/prestamos/${encodeURIComponent(folio)}/ligar`, { movimientoId });
  }

  /** Marca vencido un préstamo cuya autorización caducó sin entregarse. */
  vencerPrestamo(folio: string): Observable<ResultadoDeEntregaHttp> {
    return this.http.post<ResultadoDeEntregaHttp>(`${this.base}/prestamos/${encodeURIComponent(folio)}/vencer`, {});
  }

  // ── `[CAH.1.1c]` La liquidación de quien se da de baja ──

  /** Las bajas por entregar, con su liquidación en vivo, y las de los últimos días. No escribe. */
  bandejaDeBajas(): Observable<BandejaDeBajasHttp> {
    return this.http.get<BandejaDeBajasHttp>(`${this.base}/bajas`);
  }

  /** Entrega la liquidación: si sale dinero, de qué cuenta de la empresa y con qué referencia del banco. */
  entregarBaja(folio: string, cuentaId: string | null, referencia: string): Observable<ResultadoDeBajaHttp> {
    return this.http.post<ResultadoDeBajaHttp>(`${this.base}/bajas/${encodeURIComponent(folio)}/entregar`, { cuentaId, referencia });
  }

  /** Cancela una liquidación por entregar, con motivo. No sale dinero. */
  cancelarBaja(folio: string, motivo: string): Observable<ResultadoDeBajaHttp> {
    return this.http.post<ResultadoDeBajaHttp>(`${this.base}/bajas/${encodeURIComponent(folio)}/cancelar`, { motivo });
  }

  // ── `[CAH.1.4e]` La caja de efectivo de la caja de ahorro ──

  /** Entra a la caja el efectivo de un cheque de la cuenta de la empresa, sólo por esos préstamos autorizados. */
  cobrarCheque(x: { clave: string; folios: string[]; cuentaId: string; referencia: string; piezas: Record<string, number> }): Observable<ResultadoDeEntregaHttp> {
    return this.http.post<ResultadoDeEntregaHttp>(`${this.base}/prestamos/efectivo/cheque`, x);
  }

  /** Entrega un préstamo en efectivo desde la caja: motivo, conteo, firma de quien recibe y testigo. */
  entregarEnEfectivo(folio: string, x: { motivo: string; piezas: Record<string, number>; firmaDeQuienRecibe: string; testigoId: string; firmaDelTestigo: string }): Observable<ResultadoDeEntregaHttp> {
    return this.http.post<ResultadoDeEntregaHttp>(`${this.base}/prestamos/${encodeURIComponent(folio)}/entregar-efectivo`, x);
  }

  /**
   * `[CAH.1.7]` Entrega en efectivo desde la caja la liquidación de una baja (`baja:<folio>`) o lo de un socio en
   * el cierre (`cierre:<folio>|<empleado>`): motivo, conteo, firma de quien recibe y testigo.
   */
  entregarLiquidacionEnEfectivo(x: {
    clave: string; motivo: string; piezas: Record<string, number>; firmaDeQuienRecibe: string; testigoId: string; firmaDelTestigo: string;
  }): Observable<ResultadoDeEntregaHttp> {
    return this.http.post<ResultadoDeEntregaHttp>(`${this.base}/prestamos/efectivo/entrega`, x);
  }

  /** Regresa al banco el efectivo de esos préstamos, contado, con la ficha del depósito. */
  devolverAlBanco(x: { clave: string; folios: string[]; cuentaId: string; referencia: string; piezas: Record<string, number> }): Observable<ResultadoDeEntregaHttp> {
    return this.http.post<ResultadoDeEntregaHttp>(`${this.base}/prestamos/efectivo/devolucion`, x);
  }

  /** Arquea la caja a ciegas, con testigo. */
  arquearCaja(x: { clave: string; piezas: Record<string, number>; testigoId: string }): Observable<ResultadoDeEntregaHttp> {
    return this.http.post<ResultadoDeEntregaHttp>(`${this.base}/prestamos/efectivo/arqueo`, x);
  }

  // ── `[CAH.1.4d]` El cobro por nómina ──
  // Nóminas captura en ContPAQi el abono del calendario; el recibo dice lo que se cobró.

  /** Los abonos de la semana (por omisión, la de hoy) y cada préstamo contra lo que el recibo cobró. No escribe. */
  bandejaDeAbonos(semana?: string): Observable<BandejaDeAbonosHttp> {
    const params = semana ? new HttpParams().set('semana', semana) : undefined;
    return this.http.get<BandejaDeAbonosHttp>(`${this.base}/prestamos/abonos`, { params });
  }

  /** Da por saldado un préstamo cuyo total ya cobró el recibo. */
  saldarPrestamo(folio: string): Observable<ResultadoDeAbonosHttp> {
    return this.http.post<ResultadoDeAbonosHttp>(`${this.base}/prestamos/${encodeURIComponent(folio)}/saldar`, {});
  }

  /** Cancela un préstamo que sigue por autorizar. Pide motivo. */
  cancelarPrestamo(folio: string, motivo: string): Observable<ResultadoDePrestamoHttp> {
    return this.http.post<ResultadoDePrestamoHttp>(`${this.base}/prestamos/${encodeURIComponent(folio)}/cancelar`, { motivo });
  }

  // ── `[CAH.1.5]` El cierre del ciclo ──

  /** El ciclo por cerrar, lo que frena, lo que se sabe antes del banco y el cierre vivo. No escribe. */
  verCierre(): Observable<VistaDelCierreHttp> {
    return this.http.get<VistaDelCierreHttp>(`${this.base}/cierre`);
  }

  /** Abre el cierre con el saldo del estado de cuenta del fondo al corte (centavos), su fecha y de dónde sale. */
  abrirCierre(saldoDelBancoMinor: string, fecha: string, referencia: string): Observable<ResultadoDelCierreHttp> {
    return this.http.post<ResultadoDelCierreHttp>(`${this.base}/cierre/abrir`, { saldoDelBancoMinor, fecha, referencia });
  }

  /** Autoriza el cierre: el servidor lo vuelve a calcular y, si cambió, lo rechaza. */
  autorizarCierre(folio: string): Observable<ResultadoDelCierreHttp> {
    return this.http.post<ResultadoDelCierreHttp>(`${this.base}/cierre/${encodeURIComponent(folio)}/autorizar`, {});
  }

  /** Registra la transferencia con que el fondo regresó el dinero a la cuenta de la empresa. */
  regresoDelCierre(folio: string, cuentaId: string | null, referencia: string, centavos: string): Observable<ResultadoDelCierreHttp> {
    return this.http.post<ResultadoDelCierreHttp>(`${this.base}/cierre/${encodeURIComponent(folio)}/regreso`, { cuentaId, referencia, centavos });
  }

  /** Entrega a un socio lo suyo del cierre: si sale dinero, de qué cuenta y con qué referencia. */
  entregarEnCierre(folio: string, empleado: string, cuentaId: string | null, referencia: string): Observable<ResultadoDelCierreHttp> {
    return this.http.post<ResultadoDelCierreHttp>(
      `${this.base}/cierre/${encodeURIComponent(folio)}/socios/${encodeURIComponent(empleado)}/entregar`, { cuentaId, referencia });
  }

  /** Cancela un cierre por autorizar, con motivo. No se había asentado nada. */
  cancelarCierre(folio: string, motivo: string): Observable<ResultadoDelCierreHttp> {
    return this.http.post<ResultadoDelCierreHttp>(`${this.base}/cierre/${encodeURIComponent(folio)}/cancelar`, { motivo });
  }

  // ── `[CAH.1.6]` El estado de cuenta del ahorrador y su liga ──

  /** El estado de cuenta de un socio y su liga viva. */
  verEstadoDeCuenta(empleado: string): Observable<EstadoDeCuentaRhHttp> {
    return this.http.get<EstadoDeCuentaRhHttp>(`${this.base}/estado-de-cuenta/${encodeURIComponent(empleado)}`);
  }

  /** Genera la liga del socio (revoca la anterior). El token llega UNA vez. */
  generarLigaDelEstadoDeCuenta(empleado: string): Observable<LigaDelEstadoDeCuentaHttp> {
    return this.http.post<LigaDelEstadoDeCuentaHttp>(`${this.base}/estado-de-cuenta/${encodeURIComponent(empleado)}/liga`, {});
  }

  /** Revoca la liga viva del socio, con motivo. */
  revocarLigaDelEstadoDeCuenta(empleado: string, motivo: string): Observable<{ hecho: true }> {
    return this.http.post<{ hecho: true }>(`${this.base}/estado-de-cuenta/${encodeURIComponent(empleado)}/liga/revocar`, { motivo });
  }
}
