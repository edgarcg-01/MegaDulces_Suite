import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import type {
  BandejaDeSemanasHttp, ResultadoDeReversoHttp, ResultadoDeSemanaHttp,
  ReversoDeSemanaHttp, SemanaDeAhorroHttp,
  PadronDelFondoHttp, ResultadoDelPadronHttp, EstadoDeSocioHttp, ContrasteDeSemanaHttp,
  LibroDeCajaDeAhorroHttp, LibroDelAhorradorHttp,
  BandejaDeEnviosHttp, ResultadoDeEnvioHttp,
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

  /** Pide deshacer el envío. No mueve nada: espera la firma de otra persona. */
  pedirReversaDeEnvio(sabado: string, motivo: string): Observable<{ semana: string; pedida: boolean }> {
    return this.http.post<{ semana: string; pedida: boolean }>(`${this.base}/semana/${sabado}/envio/reversa`, { motivo });
  }

  /** Firma la reversa del envío. La base la rechaza si la firma quien la pidió. */
  firmarReversaDeEnvio(sabado: string): Observable<{ semana: string; autorizada: boolean }> {
    return this.http.post<{ semana: string; autorizada: boolean }>(`${this.base}/semana/${sabado}/envio/reversa/autorizar`, {});
  }
}
