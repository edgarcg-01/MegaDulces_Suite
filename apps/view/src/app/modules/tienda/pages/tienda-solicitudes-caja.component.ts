import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { firstValueFrom, timeout } from 'rxjs';
import { warehouseName } from '@megadulces/contracts';
import {
  leerContenido, type ActoADistancia, type ContenidoSolicitud, type DecisionADistancia, type EstadoSolicitud, type RespuestaContestar, type SolicitudPorContestar, type SolicitudesDeCaja,
} from '@megadulces/contracts/pos/autorizacion-a-distancia';
import { environment } from '../../../../environments/environment';
import { AuthService } from '../../../core/services/auth.service';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { AvisosTelefonoService } from '../caja-libro/avisos-telefono.service';
import { TelefonoAutorizaService, firmarRespuesta, type LlaveLocal } from '../caja-libro/telefono-autoriza';
import { pesos } from '../caja-motor';

export const ACTUALIZAR_CADA_MS = 3000;
/** Al irse una tarjeta, la de abajo sube bajo el dedo: un toque en ese instante no cuenta. */
export const GUARDA_TOQUE_MS = 700;
const RENGLONES_A_LA_VISTA = 4;

const QUE: Record<ActoADistancia, { que: string; monto: string }> = {
  apertura: { que: 'Abrir turno', monto: 'fondo que contó' },
  corte: { que: 'Hacer el corte', monto: 'efectivo que contó' },
  quitar: { que: 'Quitar un producto', monto: 'con impuestos' },
  bajar: { que: 'Quitar una pieza', monto: 'con impuestos' },
  cancelar: { que: 'Cancelar el ticket', monto: 'con impuestos' },
  devolver: { que: 'Devolver el ticket', monto: 'con impuestos' },
};
const FIN: Record<EstadoSolicitud, string> = { pendiente: 'Pendiente', autorizada: 'Autorizada', rechazada: 'Rechazada', anulada: 'La caja la anuló', vencida: 'Venció sin respuesta' };

interface Tarjeta extends SolicitudPorContestar { c: ContenidoSolicitud | null }

/**
 * `[PDV.DIS]` DL — **Solicitudes de caja**: lo que una caja pide autorizar y espera la respuesta de esta persona. Tipo
 * bandeja, en el teléfono del jefe de zona y de Dirección General.
 *
 * Prueba de la frase: «¿qué me están pidiendo autorizar ahora?».
 *
 * Cuestionario de diseño (skill diseno §0b):
 *  1. **Qué ve, en orden:** la sucursal, qué se pide y el importe; luego quién, por qué y qué productos; los dos botones.
 *  2. **Qué no ve:** la diferencia del corte (la cajera cuenta a ciegas y quien autoriza no la tiene) ni las ya cerradas, a un toque.
 *  3. **Accesibilidad:** una mano a 390 px, botones de 56 px; el estado va con palabras; el reloj no se anuncia cada segundo.
 *  4. **Ligas:** viene de la caja que está esperando; la respuesta la mueve sola y queda en el libro de autorizaciones.
 *  5. **¿Le toca?** Sí, y sólo su zona: a Dirección le llega cuando pasa un minuto sin respuesta.
 */
@Component({
  selector: 'app-tienda-solicitudes-caja',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, ButtonModule, FreshnessPillComponent, LoadStateComponent, MetricStripComponent],
  host: { '(document:visibilitychange)': 'alCambiarVista()' },
  template: `
    <section class="surf-page so">
      <header class="surf-page-head">
        <h1>Solicitudes de caja</h1>
        @if (!cargando() && !error()) { <app-freshness-pill measures="fetch" [since]="leidoEn()" [staleAfterSec]="20" label="actualizado" /> }
      </header>
      @if (!cargando() && !llave()) {
        <div class="so-mal" role="alert">
          <p>{{ soportado ? 'Este teléfono no está registrado: ves las solicitudes, pero no puedes contestarlas.' : 'Este navegador no puede firmar tu respuesta. Entra con tu teléfono.' }}</p>
          @if (soportado) { <a routerLink="/tienda/autorizar">Registrar este teléfono</a> }
        </div>
      }
      @if (sinRed()) { <p class="so-mal" role="status">Sin conexión: esta lista puede no estar al día.</p> }
      @if (aviso(); as a) { <p [class]="a.mal ? 'so-mal' : 'so-ok'" role="status">{{ a.texto }}</p> }

      @if (llave() && meLlegan().length) {
        @switch (avisos.estado()) {
          @case ('apagados') {
            <div class="so-avisos"><p>Este teléfono no suena cuando te piden autorizar.</p>
              <button pButton type="button" [outlined]="true" [disabled]="prendiendo()" (click)="prenderAvisos()">Prender avisos</button></div>
          }
          @case ('bloqueados') { <p class="so-nota">Este teléfono no suena: los avisos están bloqueados. Permítelos en los ajustes del navegador para este sitio.</p> }
          @case ('instalar') { <p class="so-nota">Para que tu iPhone suene, agrega la Suite a tu pantalla de inicio y ábrela desde ahí.</p> }
        }
      }

      <app-load-state [loading]="cargando()" [error]="error()" [isEmpty]="false" [skeletonRows]="4" (retry)="cargar()">
        @if (pendientes().length > 1) { <app-metric-strip [items]="cifras()" ariaLabel="Solicitudes que esperan" density="compact" [instant]="true" /> }
        @for (s of pendientes(); track s.id) {
          <article class="so-t" [attr.aria-label]="titulo(s)">
            @if (s.c; as c) {
              <div class="so-fila"><h2>{{ sucursal(c) }}</h2><span class="so-terc" aria-hidden="true">vence en {{ falta(s) }}</span></div>
              <p class="so-que">{{ que[c.acto].que }}</p>
              <p class="so-monto">{{ dinero(c.monto) }} <span class="so-terc">{{ que[c.acto].monto }}</span></p>
              <p>{{ c.cajera_nombre || c.cajera }}@if (c.caja) { <span class="so-terc"> · {{ c.caja }}</span> }@if (c.folio) { <span class="so-terc"> · ticket {{ c.folio }}</span> }</p>
              @if (c.motivo) { <p>{{ c.motivo }}</p> }
              @if (c.de_espera) { <p class="so-ojo">Este ticket estuvo en espera.</p> }
              @if (s.pedidas_hoy > 1) { <p class="so-terc">Es su solicitud número {{ s.pedidas_hoy }} de hoy.</p> }
              @if (c.renglones.length) {
                <ul>@for (r of aLaVista(s, c); track $index) { <li>{{ r }}</li> }</ul>
                @if (c.renglones.length + c.renglones_de_mas > aLaVista(s, c).length) {
                  @if (abierta() !== s.id) { <button type="button" class="so-mas" (click)="abierta.set(s.id)">Ver los {{ c.renglones.length + c.renglones_de_mas }} productos</button> }
                  @else { <p class="so-terc">Y {{ c.renglones_de_mas }} productos más que no caben aquí.</p> }
                }
              }
              <div class="so-botones">
                <button pButton type="button" [outlined]="true" severity="secondary" [disabled]="!llave() || ocupada() !== null" (click)="contestar(s, 'rechazar')">Rechazar</button>
                <button pButton type="button" [disabled]="!llave() || ocupada() !== null" (click)="contestar(s, 'autorizar')">{{ ocupada() === s.id ? 'Mandando…' : 'Autorizar' }}</button>
              </div>
            } @else {
              <p>Esta solicitud viene de una versión más nueva de la caja. Cierra y vuelve a abrir la Suite para verla.</p>
            }
          </article>
        } @empty {
          <div class="so-nada">
            @if (meLlegan().length) { <p class="so-que">Nadie espera tu autorización</p><p class="so-terc">Te llegan aquí solas las de {{ meLlegan().join(', ') }}.</p> }
            @else { <p class="so-que">A ti no te llegan solicitudes</p><p class="so-terc">Le llegan al jefe de zona y a Dirección, en las sucursales que ya lo tienen prendido. En la tienda autorizas con tu QR o tu PIN.</p> }
          </div>
        }

        @if (cerradas().length) {
          <button type="button" class="so-mas" [attr.aria-expanded]="verCerradas()" (click)="verCerradas.set(!verCerradas())">{{ verCerradas() ? 'Ocultar' : 'Ver' }} las cerradas de hoy ({{ cerradas().length }})</button>
          @if (verCerradas()) {
            <ul class="so-cerradas">
              @for (s of cerradas(); track s.id) {
                <li>
                  <div class="so-fila"><b>{{ s.c ? sucursal(s.c) + ' · ' + que[s.c.acto].que : 'Solicitud' }}</b><span class="so-num">{{ s.c ? dinero(s.c.monto) : '' }}</span></div>
                  <p class="so-terc">{{ hora(s.pedida_at) }} · {{ s.c?.cajera_nombre || s.c?.cajera }} · {{ fin[s.estado] }}{{ s.contesto ? ' por ' + (s.contesto.nombre || s.contesto.username) : '' }}</p>
                </li>
              }
            </ul>
          }
        }
      </app-load-state>
    </section>
  `,
  styles: [`
    :host { display: block; }
    .so { max-width: 30rem; margin-inline: auto; padding-bottom: env(safe-area-inset-bottom); }
    .so p, .so h2 { margin: 0; }
    .so-t { display: flex; flex-direction: column; gap: var(--sp-1); padding: var(--sp-4); margin-bottom: var(--sp-4); background: var(--card-bg); border: 1px solid var(--border-color); border-radius: var(--r-lg); }
    .so app-metric-strip { display: block; margin-bottom: var(--sp-4); }
    .so-fila { display: flex; justify-content: space-between; align-items: baseline; gap: var(--sp-3); }
    .so-fila h2 { font-size: var(--fs-h3); font-weight: var(--fw-bold); }
    .so-que { font-size: var(--fs-lg); font-weight: 600; }
    .so-monto { font-size: var(--fs-h2); font-weight: var(--fw-bold); font-variant-numeric: tabular-nums; }
    .so-terc { font-size: var(--fs-sm); font-weight: 400; color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .so-num { font-variant-numeric: tabular-nums; }
    .so-ojo { font-weight: 600; color: var(--warn-soft-fg); }
    .so ul { margin: var(--sp-1) 0 0; padding: 0; list-style: none; }
    .so li { padding: var(--sp-1) 0; font-size: var(--fs-sm); }
    .so-botones { display: grid; grid-template-columns: 1fr 1fr; gap: var(--sp-3); margin-top: var(--sp-3); }
    .so-botones button { min-height: 56px; justify-content: center; }
    .so-mas { min-height: 44px; padding: 0; border: 0; background: none; color: var(--text-main); font: inherit; font-weight: 600; text-align: left; text-decoration: underline; cursor: pointer; }
    .so-mas:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    .so-avisos { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-3); margin-bottom: var(--sp-4); }
    .so-avisos button { min-height: 44px; flex: none; }
    .so-nota { margin-bottom: var(--sp-4) !important; font-size: var(--fs-sm); color: var(--text-muted); }
    .so-nada { padding: var(--sp-8) 0; text-align: center; }
    .so-cerradas li { padding: var(--sp-3) 0; border-top: 1px solid var(--border-color); }
    .so-mal, .so-ok { margin-bottom: var(--sp-3) !important; padding: var(--sp-2) var(--sp-3); border-radius: var(--r-md); }
    .so-mal { color: var(--bad-soft-fg); background: var(--bad-soft-bg); }
    .so-mal a { display: inline-block; padding-block: var(--sp-3); color: inherit; font-weight: 600; }
    .so-ok { color: var(--ok-soft-fg); background: var(--ok-soft-bg); }
  `],
})
export class TiendaSolicitudesCajaComponent {
  private readonly http = inject(HttpClient);
  private readonly tel = inject(TelefonoAutorizaService);
  private readonly url = `${environment.apiUrl}/commercial/pos/remote-approvals`;
  private readonly yo = (inject(AuthService).user()?.username || '').trim().toUpperCase();

  readonly avisos = inject(AvisosTelefonoService);
  readonly prendiendo = signal(false);
  readonly soportado = this.tel.soportado();
  readonly que = QUE;
  readonly fin = FIN;
  readonly dinero = pesos;
  readonly cargando = signal(true);
  readonly error = signal<string | null>(null);
  readonly sinRed = signal(false);
  readonly llave = signal<LlaveLocal | null>(null);
  readonly aviso = signal<{ texto: string; mal: boolean } | null>(null);
  readonly ocupada = signal<string | null>(null);
  readonly abierta = signal<string | null>(null);
  readonly verCerradas = signal(false);
  readonly pendientes = signal<Tarjeta[]>([]);
  readonly cerradas = signal<Tarjeta[]>([]);
  readonly meLlegan = signal<string[]>([]);
  private readonly ahora = signal(Date.now());
  /** Cuándo llegó la lista: lo que falta se cuenta desde ahí, sin depender de la hora del teléfono. */
  readonly leidoEn = signal(Date.now());
  private seMovioEn = 0;
  private ultimo = 0;
  private pidiendo = false;
  readonly restanS = computed(() => { const pasaron = (this.ahora() - this.leidoEn()) / 1000; return (s: Tarjeta) => Math.max(0, Math.ceil(s.vence_en_s - pasaron)); });

  /** Van de la más vieja a la más nueva: la primera es la que vence antes. */
  readonly cifras = computed((): MetricStripItem[] => {
    const p = this.pendientes();
    return p.length ? [{ label: 'Esperan tu respuesta', value: p.length }, { label: 'La primera vence en', value: this.falta(p[0]) }] : [];
  });

  constructor() {
    const reloj = setInterval(() => {
      this.ahora.set(Date.now());
      if (document.visibilityState === 'visible' && !this.cargando() && Date.now() - this.ultimo >= ACTUALIZAR_CADA_MS) void this.traer();
    }, 1000);
    inject(DestroyRef).onDestroy(() => clearInterval(reloj));
    void this.cargar();
    void this.avisos.revisar();
  }

  async prenderAvisos(): Promise<void> {
    this.prendiendo.set(true); this.aviso.set(null);
    try {
      await this.avisos.prender();
      if (this.avisos.estado() === 'prendidos') this.aviso.set({ mal: false, texto: 'Listo: este teléfono suena cuando te pidan autorizar.' });
    } catch { this.aviso.set({ mal: true, texto: 'No se pudieron prender los avisos. Inténtalo otra vez; las solicitudes se ven aquí de todos modos.' }); }
    finally { this.prendiendo.set(false); }
  }

  async cargar(): Promise<void> {
    this.cargando.set(true); this.error.set(null);
    this.llave.set(await this.tel.leer(this.yo));
    await this.traer(true);
    this.cargando.set(false);
  }

  alCambiarVista(): void { if (document.visibilityState === 'visible' && !this.cargando()) void this.traer(); }

  private async traer(primera = false): Promise<void> {
    if (this.pidiendo) return;
    this.pidiendo = true;
    try {
      const r = await firstValueFrom(this.http.get<SolicitudesDeCaja>(this.url + '/inbox', { headers: { 'ngsw-bypass': 'true' } }).pipe(timeout(8000)));
      const con = (s: SolicitudPorContestar): Tarjeta => ({ ...s, c: leerContenido(s.contenido) });
      const antes = this.pendientes(), llegan = r.pendientes.map(con);
      if (antes.some((x) => !llegan.some((y) => y.id === x.id))) this.seMovioEn = Date.now();
      this.pendientes.set(llegan); this.cerradas.set(r.cerradas_hoy.map(con)); this.meLlegan.set(r.me_llegan_de.map((s) => warehouseName(s)));
      this.leidoEn.set(Date.now()); this.ahora.set(Date.now()); this.sinRed.set(false);
    } catch (e) {
      if (primera) this.error.set(motivoHttp(e as never, 'cargar las solicitudes')); else this.sinRed.set(true);
    } finally { this.pidiendo = false; this.ultimo = Date.now(); }
  }

  async contestar(s: Tarjeta, decision: DecisionADistancia): Promise<void> {
    const l = this.llave();
    if (!l || !s.c || this.ocupada() || Date.now() - this.seMovioEn < GUARDA_TOQUE_MS) return;
    this.ocupada.set(s.id); this.aviso.set(null);
    const de = sucursalDe(s.c) + ', ' + QUE[s.c.acto].que.toLowerCase();
    try {
      const r = await firstValueFrom(this.http.post<RespuestaContestar>(this.url + '/' + s.id + '/answer', await firmarRespuesta(l, s.id, decision, s.contenido)).pipe(timeout(10_000)));
      if (r.ok) this.aviso.set({ mal: false, texto: (r.estado === 'autorizada' ? 'Autorizaste: ' : 'Rechazaste: ') + de + '.' });
      else this.aviso.set({ mal: true, texto: r.contesto ? 'Ya la contestó ' + (r.contesto.nombre ?? r.contesto.username) + ': ' + FIN[r.estado ?? 'pendiente'].toLowerCase() + '.' : r.mensaje });
      if (!r.ok && r.motivo === 'sin_telefono') this.llave.set(null);
    } catch (e) {
      this.aviso.set({ mal: true, texto: motivoHttp(e as never, 'mandar tu respuesta') });
    } finally { this.ocupada.set(null); }
    await this.traer();
  }

  sucursal(c: ContenidoSolicitud): string { return sucursalDe(c); }
  titulo(s: Tarjeta): string { return s.c ? sucursalDe(s.c) + ': ' + QUE[s.c.acto].que : 'Solicitud'; }
  falta(s: Tarjeta): string { const n = this.restanS()(s); return Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0'); }
  aLaVista(s: Tarjeta, c: ContenidoSolicitud): string[] { return this.abierta() === s.id || c.renglones.length <= RENGLONES_A_LA_VISTA + 1 ? c.renglones : c.renglones.slice(0, RENGLONES_A_LA_VISTA); }
  hora(iso: string): string { return new Date(iso).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Mexico_City' }); }
}

const sucursalDe = (c: ContenidoSolicitud): string => warehouseName(c.warehouse_code);
