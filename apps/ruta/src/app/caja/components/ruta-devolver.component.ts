import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { MOTIVOS_DEVOLUCION, pesos, r2, type RenglonDelTicket, type TicketDelTurno } from '@megadulces/ui-web/caja';
import { cantidadTexto, comoRegresa, horaDe } from '../caja-ruta.logica';
import { VentaRutaService } from '../venta-ruta.service';
import { RutaMotivosComponent } from './ruta-motivos.component';

/** Devolver un ticket completo: qué mercancía regresa, cuánto dinero y cómo. */
@Component({
  selector: 'app-ruta-devolver',
  standalone: true,
  imports: [RutaMotivosComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (v.porDevolver(); as t) {
      <div class="cr-cuerpo">
        <div><h2 class="cr-t2">{{ t.cliente?.nombre ?? 'Público en general' }}</h2><p class="cr-mini">Ticket {{ t.folio }}, a las {{ hora(t.at) }}</p></div>
        <ul class="cr-lista">
          @for (r of vivos(t); track $index) { <li><div class="cr-ren"><span><b>{{ r.nombre }}</b><small>{{ cantidad(r) }}</small></span><strong>{{ importe(r) }}</strong></div></li> }
        </ul>
        <div class="cr-entre"><span>Total, con impuestos</span><strong class="cr-total">{{ dinero(t.total) }}</strong></div>
        <p><strong>{{ regresa(t) }}</strong></p>
        <p class="cr-mini">Se devuelve el ticket completo. Lo que el cliente se quede, cóbralo en un ticket nuevo.</p>
        <app-ruta-motivos pregunta="¿Por qué se devuelve?" [motivos]="motivos" [(elegido)]="motivo" />
      </div>
      <div class="cr-pie"><button type="button" class="cr-cta cr-peligro" [disabled]="!motivo() || v.guardando()" (click)="v.devolver(motivo())">Devolver ticket</button></div>
    }`,
})
export class RutaDevolverComponent {
  protected readonly v = inject(VentaRutaService);
  readonly motivos = MOTIVOS_DEVOLUCION;
  readonly motivo = signal('');
  protected readonly dinero = pesos;
  protected readonly hora = horaDe;
  protected readonly regresa = comoRegresa;
  vivos(t: TicketDelTurno): RenglonDelTicket[] { return t.renglones.filter((r) => !r.quitado); }
  cantidad(r: RenglonDelTicket): string { return cantidadTexto({ cantidad: r.cantidad, unidad: r.unidad, granel: r.unidad.toUpperCase() === 'KG' }); }
  importe(r: RenglonDelTicket): string { return pesos(r2(r.precio_con_impuestos * r.cantidad)); }
}
