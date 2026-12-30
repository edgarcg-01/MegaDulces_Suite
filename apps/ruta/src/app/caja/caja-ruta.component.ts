import { ChangeDetectionStrategy, Component, ElementRef, OnDestroy, OnInit, computed, effect, inject, untracked, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { RutaBuscarComponent } from './components/ruta-buscar.component';
import { RutaCamionComponent } from './components/ruta-camion.component';
import { RutaCantidadComponent } from './components/ruta-cantidad.component';
import { RutaCargaComponent } from './components/ruta-carga.component';
import { RutaClienteComponent } from './components/ruta-cliente.component';
import { RutaCobradoComponent } from './components/ruta-cobrado.component';
import { RutaCobrarComponent } from './components/ruta-cobrar.component';
import { RutaComprobanteComponent } from './components/ruta-comprobante.component';
import { RutaCorteComponent } from './components/ruta-corte.component';
import { RutaDevolverComponent } from './components/ruta-devolver.component';
import { RutaEmpezarComponent } from './components/ruta-empezar.component';
import { RutaEquipoComponent } from './components/ruta-equipo.component';
import { RutaFirmarCargaComponent } from './components/ruta-firmar-carga.component';
import { RutaQuitarComponent } from './components/ruta-quitar.component';
import { RutaRecibirComponent } from './components/ruta-recibir.component';
import { RutaRegresoComponent } from './components/ruta-regreso.component';
import { RutaTicketComponent } from './components/ruta-ticket.component';
import { RutaTicketsComponent } from './components/ruta-tickets.component';
import { RutaVenderComponent } from './components/ruta-vender.component';
import { AtrasService } from '../atras.service';
import { CamionRutaService } from './camion-ruta.service';
import { RespaldoRutaService } from './respaldo-ruta.service';
import { VentaRutaService, type Vista } from './venta-ruta.service';

const TITULOS: Partial<Record<Vista, string>> = { buscar: 'Buscar producto', cantidad: 'Cantidad', cliente: 'Elegir cliente', cobrar: 'Cobrar', quitar: 'Quitar producto', tickets: 'Tickets del día', ticket: 'Ticket cobrado', devolver: 'Devolver ticket', corte: 'Cerrar el día', entregar: 'Entregar el corte', recibir: 'Recibir el corte', comprobante: 'Devolución', equipo: 'Registrar equipo', carga: 'Contar la carga', 'firmar-carga': 'Firmar la carga', regreso: 'Regresar mercancía', 'firmar-regreso': 'Entregar mercancía' };
/** A dónde regresa cada pantalla; las demás, a la venta. */
const ATRAS: Partial<Record<Vista, Vista>> = { ticket: 'tickets', devolver: 'ticket', entregar: 'corte', recibir: 'entregar', comprobante: 'tickets', carga: 'camion', 'firmar-carga': 'camion', regreso: 'camion', 'firmar-regreso': 'regreso' };
/** Las cuatro secciones de abajo. Fuera de ellas no hay barra: ahí se termina o se regresa. */
const SECCIONES: readonly Vista[] = ['vender', 'tickets', 'camion', 'corte'];
/** El lector manda sus teclas en unos milisegundos; una persona no. */
const RAFAGA_MS = 60;

/**
 * `[RD.CAJA.2]` `[RD.CAJA.3]` La caja de la ruta en el handheld (N60: 393 de ancho, 706 de alto), en práctica. App propia desde `[RD.CAJA.9]`.
 *
 * Ficha de pantalla (tipo `piso`):
 * 1. Ve, en orden: a quién le vende, el producto que acaba de entrar, lo demás del ticket y el total con «Cobrar».
 *    Abajo, cuatro secciones: vender, los tickets del día (para dar otra copia o devolver), el camión (lo que sube y lo que baja) y cerrar el día.
 * 2. No ve: cuánto dinero debería traer (el corte es a ciegas), cuánto dice el traspaso mientras cuenta, cuánto queda en el camión (no se sabe hasta contarlo), costos ni reportes.
 * 3. Alcance: el lector siempre cae en el ticket; sin teclado encima; sin señal vende igual.
 * 4. Ligas: precios del checador, clientes de su ruta y el libro de la caja. El corte lo recibirá Caja General cuando deje de ser práctica.
 * 5. Le toca: sí, es quien cobra en la calle.
 */
@Component({
  selector: 'app-caja-ruta',
  standalone: true,
  imports: [RouterLink, RutaBuscarComponent, RutaCamionComponent, RutaCantidadComponent, RutaCargaComponent, RutaClienteComponent, RutaCobradoComponent, RutaCobrarComponent, RutaComprobanteComponent, RutaCorteComponent, RutaDevolverComponent, RutaEmpezarComponent, RutaEquipoComponent, RutaFirmarCargaComponent, RutaQuitarComponent, RutaRecibirComponent, RutaRegresoComponent, RutaTicketComponent, RutaTicketsComponent, RutaVenderComponent],
  providers: [RespaldoRutaService, VentaRutaService, CamionRutaService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'cr', '(document:keydown)': 'alTeclear($event)' },
  template: `
    <header class="cr-cab">
      @if (titulo(); as t) {
        <button type="button" class="cr-volver" aria-label="Volver" [disabled]="v.guardando()" (click)="atras()"><i class="pi pi-arrow-left" aria-hidden="true"></i></button><h1>{{ t }}</h1>
      } @else if (v.vista() === 'cobrado') {
        <h1><i class="pi pi-check" aria-hidden="true"></i> Ticket {{ v.cobrada()?.folio }} cobrado</h1>
      } @else {
        <a class="cr-volver" routerLink="/cuenta" aria-label="Tu cuenta"><i class="pi pi-user" aria-hidden="true"></i></a>
        <div class="cr-donde"><h1>{{ v.ruta() }}</h1>@if (v.sucursal(); as s) { <small>{{ s.nombre }}</small> }</div>
      }
      <span class="cr-chip">Práctica</span>
      @if (v.sinSenal()) { <span class="cr-chip cr-warn"><i class="pi pi-wifi" aria-hidden="true"></i> Sin señal</span> }
    </header>
    @if (v.aviso(); as a) {
      <div class="cr-aviso" [class.cr-malo]="a.tipo === 'error'" [attr.role]="a.tipo === 'error' ? 'alert' : 'status'">
        <span>{{ a.texto }}</span><button type="button" aria-label="Quitar aviso" (click)="v.aviso.set(null)"><i class="pi pi-times" aria-hidden="true"></i></button>
      </div>
    }
    @switch (v.vista()) {
      @case ('abriendo') { <div class="cr-cuerpo" role="status"><p class="cr-vacio">{{ v.bajandoPrecios() ? 'Guardando los precios en este equipo…' : 'Abriendo la caja…' }}</p></div> }
      @case ('detenida') { <div class="cr-cuerpo" role="alert"><h2 class="cr-t2">No se puede vender aquí</h2><p>{{ v.motivoDetenida() }}</p></div>
        <div class="cr-pie">
          @if (v.puedeRegistrar()) { <button type="button" class="cr-cta" (click)="v.ir('equipo')">Registrar este equipo</button> }
          @else if (!v.diaDeOtra()) { <button type="button" class="cr-cta" (click)="v.reintentar()">Reintentar</button> }
          <a [class]="v.diaDeOtra() ? 'cr-cta' : 'cr-sec cr-ancho cr-otro'" routerLink="/entrar">Entrar con otro usuario</a>
        </div> }
      @case ('empezar') { <app-ruta-empezar class="cr-vista" /> }
      @case ('equipo') { <app-ruta-equipo class="cr-vista" /> }
      @case ('vender') {
        <app-ruta-vender class="cr-vista">
          <div class="cr-escaneo">
            <input #campo class="cr-campo" aria-label="Escanea el producto" placeholder="Escanea el producto" inputmode="none" autocomplete="off" autocapitalize="off" spellcheck="false" />
            <button type="button" class="cr-sec" (click)="abrirBusqueda()">Buscar</button>
          </div>
          <!-- Van debajo del producto que acaba de entrar: si sale uno, los botones de cantidad no se mueven. -->
          <div avisos class="cr-fijos">
          @if (v.preciosDe(); as p) { @if (!p.esDeHoy) { <p class="cr-aviso cr-fijo" role="status">Precios de {{ p.texto }}. Conéctate a internet para actualizarlos.</p> } }
          @if (v.diaViejo(); as d) { <p class="cr-aviso cr-fijo" role="status">Sigue abierto el día {{ d }}. Entrega su corte antes de vender lo de hoy.</p> }
          @if (v.respaldo.aviso(); as r) { @if (r.tono === 'mal') { <p class="cr-aviso cr-fijo" role="status"><span>{{ r.texto }}</span>@if (v.respaldo.estado().causa === 'sin_sesion' && !v.sinSenal()) { <a class="cr-sec cr-otro" routerLink="/entrar">Entrar</a> }</p> } }
          @if (!v.lineas().length) { <p class="cr-vacio">{{ v.guardadas() ? v.guardadas() + (v.guardadas() === 1 ? ' venta guardada' : ' ventas guardadas') + ' en este equipo' : 'Escanea el primer producto.' }}</p> }
          </div>
        </app-ruta-vender>
      }
      @case ('buscar') { <app-ruta-buscar class="cr-vista" /> }
      @case ('cantidad') { <app-ruta-cantidad class="cr-vista" /> }
      @case ('cliente') { <app-ruta-cliente class="cr-vista" /> }
      @case ('cobrar') { <app-ruta-cobrar class="cr-vista" /> }
      @case ('cobrado') { <app-ruta-cobrado class="cr-vista" /> }
      @case ('quitar') { <app-ruta-quitar class="cr-vista" /> }
      @case ('tickets') { <app-ruta-tickets class="cr-vista" /> }
      @case ('ticket') { <app-ruta-ticket class="cr-vista" /> }
      @case ('devolver') { <app-ruta-devolver class="cr-vista" /> }
      @case ('comprobante') { <app-ruta-comprobante class="cr-vista" /> }
      @case ('recibir') { <app-ruta-recibir class="cr-vista" /> }
      @case ('camion') { <app-ruta-camion class="cr-vista" /> }
      @case ('carga') { <app-ruta-carga class="cr-vista" /> }
      @case ('firmar-carga') { <app-ruta-firmar-carga class="cr-vista" /> }
      @case ('regreso') { <app-ruta-regreso class="cr-vista" /> }
      @case ('firmar-regreso') { <app-ruta-regreso class="cr-vista" /> }
      @default { <app-ruta-corte class="cr-vista" /> }
    }
    @if (conSecciones()) {
      <nav class="cr-nav" aria-label="Secciones de la caja">
        <button type="button" [attr.aria-current]="v.vista() === 'vender' ? 'page' : null" (click)="v.ir('vender')"><i class="pi pi-shopping-cart" aria-hidden="true"></i>Vender</button>
        <button type="button" [attr.aria-current]="v.vista() === 'tickets' ? 'page' : null" (click)="v.verTickets()"><i class="pi pi-receipt" aria-hidden="true"></i>Tickets</button>
        @if (v.numeroDeRuta()) { <button type="button" [attr.aria-current]="v.vista() === 'camion' ? 'page' : null" (click)="camion.abrir()"><i class="pi pi-truck" aria-hidden="true"></i>Camión</button> }
        <button type="button" [attr.aria-current]="v.vista() === 'corte' ? 'page' : null" (click)="v.abrirCorte()"><i class="pi pi-wallet" aria-hidden="true"></i>Cerrar día</button>
      </nav>
    }`,
})
export class CajaRutaComponent implements OnInit, OnDestroy {
  protected readonly v = inject(VentaRutaService);
  protected readonly camion = inject(CamionRutaService);
  private readonly campo = viewChild<ElementRef<HTMLInputElement>>('campo');
  readonly titulo = computed(() => (this.v.vista() === 'quitar' && this.v.porQuitar()?.que === 'ticket' ? 'Cancelar ticket' : this.camionSinDia() ? 'Camión' : TITULOS[this.v.vista()] ?? null));
  /** El camión con el día cerrado: se carga y se descarga, pero no hay venta a dónde ir. */
  private readonly camionSinDia = computed(() => this.v.vista() === 'camion' && !this.v.turno());
  readonly conSecciones = computed(() => SECCIONES.includes(this.v.vista()) && !this.camionSinDia());
  private readonly atrasDelEquipo = inject(AtrasService);
  private lectura = '';
  private ultimaTecla = 0;

  constructor() { effect(() => { const c = this.campo(); if (c) untracked(() => c.nativeElement.focus()); }); }
  ngOnInit(): void { this.atrasDelEquipo.pantalla = () => !this.puedeSalir(); void this.v.iniciar().then(() => this.camion.recuperar()); }

  ngOnDestroy(): void { this.atrasDelEquipo.pantalla = null; }

  abrirBusqueda(): void { const t = this.tomarCampo(); this.v.ir('buscar'); void this.v.buscar(t); }

  /**
   * El lector escribe como teclado y remata con Enter. Al vender, todo cae en el ticket aunque el foco haya quedado en un
   * botón; en las pantallas sin campo, el Enter del lector no aprieta el botón que tenga el foco.
   */
  alTeclear(e: KeyboardEvent): void {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const vista = this.v.vista(), campo = this.campo()?.nativeElement;
    if (vista === 'vender' && campo) {
      if (e.key === 'Enter') { const t = campo.value; if (t.trim() || e.target === campo) { e.preventDefault(); this.tomarCampo(); void this.v.leer(t); } }
      else if (e.key.length === 1 && e.key !== ' ' && e.target !== campo) { e.preventDefault(); campo.focus(); campo.value += e.key; }
      return;
    }
    if ((e.target as HTMLElement | null)?.tagName === 'INPUT') return;
    const ahora = e.timeStamp || performance.now(), seguida = ahora - this.ultimaTecla <= RAFAGA_MS;
    if (e.key.length === 1) { this.lectura = seguida ? this.lectura + e.key : e.key; this.ultimaTecla = ahora; return; }
    if (e.key !== 'Enter' || !seguida || this.lectura.length < 4) return;
    e.preventDefault();
    const t = this.lectura;
    this.lectura = '';
    if (vista === 'recibir') void this.v.recibirCorte(t);
    else if (vista === 'firmar-carga' || vista === 'firmar-regreso') void this.camion.firmar(t);
    else if (vista === 'carga' || vista === 'regreso') void this.camion.leer(t);
    else if (vista === 'cobrado') { this.v.siguienteVenta(); void this.v.leer(t); }
    else if (!this.v.turno()) this.v.avisar('Se escaneó un producto y no entró: el día no está abierto.', 'aviso');
    else this.v.avisar('Se escaneó un producto aquí y no entró. Vuelve a la venta para agregarlo.', 'aviso');
  }

  /** Vacía también el campo de la pantalla: si no, el siguiente código se pega al anterior. */
  private tomarCampo(): string { const c = this.campo()?.nativeElement, t = c?.value ?? ''; if (c) c.value = ''; return t; }

  atras(): void { this.v.ir(this.v.vista() === 'equipo' ? (this.v.motivoDetenida() ? 'detenida' : 'empezar') : ATRAS[this.v.vista()] ?? (this.v.turno() ? 'vender' : 'empezar')); }

  /** El botón «atrás» del equipo regresa a la venta antes que salir de la caja. */
  puedeSalir(): boolean {
    const vista = this.v.vista();
    if (vista === 'cobrado') { this.v.siguienteVenta(); return false; }
    if (this.v.guardando()) return false;
    if (this.titulo()) { this.atras(); return false; }
    return true;
  }
}
