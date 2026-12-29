import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { terminaEn, type ClienteRuta } from '../caja-ruta.logica';
import { VentaRutaService } from '../venta-ruta.service';

/** A quién se le vende y si recibe su ticket por WhatsApp. El permiso se pregunta una sola vez. */
@Component({
  selector: 'app-ruta-cliente',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (pregunta(); as c) {
      <div class="cr-cuerpo">
        <h2 class="cr-t2">{{ c.nombre }}</h2>
        <p class="cr-pregunta">¿Quiere recibir sus tickets en el WhatsApp que termina en {{ termina(c) }}?</p>
      </div>
      <div class="cr-pie">
        <button type="button" class="cr-cta" (click)="v.responderPermiso(c, true)">Sí quiere</button>
        <button type="button" class="cr-sec cr-ancho" (click)="v.responderPermiso(c, false)">No quiere</button>
      </div>
    } @else if (nuevo()) {
      <form class="cr-form" (submit)="guardar($event, nombre.value, cel.value, permiso.checked)">
        <div class="cr-cuerpo">
          <label class="cr-et">Nombre del negocio<input #nombre class="cr-campo" autocomplete="off" enterkeyhint="next" /></label>
          <label class="cr-et">WhatsApp, 10 dígitos<input #cel class="cr-campo" inputmode="tel" autocomplete="off" enterkeyhint="done" /></label>
          <label class="cr-casilla"><input #permiso type="checkbox" /><span>Quiere recibir sus tickets por WhatsApp</span></label>
        </div>
        <div class="cr-pie"><button type="submit" class="cr-cta">Usar cliente</button></div>
      </form>
    } @else {
      <div class="cr-cuerpo">
        <input #q class="cr-campo" type="search" aria-label="Nombre o clave del cliente" placeholder="Nombre o clave" autocomplete="off" enterkeyhint="search" (input)="texto.set(q.value)" (keydown.enter)="q.blur()" />
        <div class="cr-opciones">
          <button type="button" class="cr-sec" (click)="v.elegirCliente(null)">Público en general</button>
          <button type="button" class="cr-sec" (click)="nuevo.set(true); v.aviso.set(null)">Cliente nuevo</button>
        </div>
        @if (v.clientesFallo()) {
          <p class="cr-vacio">No se pudieron cargar los clientes de la ruta.</p>
          <button type="button" class="cr-sec cr-ancho" (click)="v.cargarClientes()">Reintentar</button>
        } @else if (!lista().length) {
          <p class="cr-vacio">{{ texto().trim() ? 'Ningún cliente con «' + texto().trim() + '».' : 'Esta ruta no tiene clientes asignados.' }}</p>
        } @else {
          <p class="cr-mini">{{ lista().length }} de {{ v.clientesTotal() }} clientes de la ruta</p>
          <ul class="cr-lista">
            @for (c of lista(); track c.id) {
              <li><button type="button" class="cr-ren" (click)="elegir(c)"><span><b>{{ c.nombre }}</b><small>{{ estado(c) }}</small></span></button></li>
            }
          </ul>
        }
      </div>
    }`,
})
export class RutaClienteComponent {
  protected readonly v = inject(VentaRutaService);
  readonly texto = signal('');
  readonly nuevo = signal(false);
  readonly pregunta = signal<ClienteRuta | null>(null);
  readonly lista = computed(() => this.v.buscarClientes(this.texto()));
  termina(c: ClienteRuta): string { return terminaEn(c.whatsapp) ?? ''; }
  estado(c: ClienteRuta): string {
    const t = terminaEn(c.whatsapp);
    if (!t) return 'Sin WhatsApp registrado';
    return c.permiso ? 'Ticket por WhatsApp, termina en ' + t : c.permiso === false ? 'No quiere tickets por WhatsApp' : 'Falta preguntarle por el WhatsApp';
  }
  elegir(c: ClienteRuta): void { if (terminaEn(c.whatsapp) && c.permiso === null) this.pregunta.set(c); else this.v.elegirCliente(c); }
  guardar(e: Event, nombre: string, cel: string, permiso: boolean): void {
    e.preventDefault();
    const err = this.v.clienteNuevo(nombre, cel, permiso);
    if (err) this.v.avisar(err);
  }
}
