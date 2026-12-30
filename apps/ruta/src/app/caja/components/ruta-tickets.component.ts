import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { coincideBusqueda } from '@megadulces/ui-web';
import { formaPorCodigo, pesos, type TicketDelTurno } from '@megadulces/ui-web/caja';
import { horaDe } from '../caja-ruta.logica';
import { VentaRutaService } from '../venta-ruta.service';

/** Los tickets cobrados del día abierto, del más nuevo al más viejo. Tocar uno lo abre: para dar otra copia o devolverlo. */
@Component({
  selector: 'app-ruta-tickets',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="cr-cuerpo">
      <p class="cr-mini" role="status"><i class="pi" [class.pi-check]="v.respaldo.aviso().tono === 'bien'" [class.pi-cloud-upload]="v.respaldo.aviso().tono !== 'bien'" aria-hidden="true"></i> {{ v.respaldo.aviso().texto }}</p>
      @if (v.tickets().length) {
        <input #campo class="cr-campo" aria-label="Busca por folio o cliente" placeholder="Folio o cliente" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" (input)="texto.set(campo.value)" (keydown.enter)="campo.blur()" />
        <p class="cr-mini" role="status">{{ cuantos() }}</p>
        <ul class="cr-lista">
          @for (t of visibles(); track t.ticket_id) {
            <li>
              @if (t.devuelto; as d) {
                <button type="button" class="cr-ren cr-quitado" [attr.aria-label]="'Ver comprobante de ' + t.folio" (click)="v.verComprobante(t)"><span><b>{{ quien(t) }}</b><small>{{ t.folio }} · Devuelto: {{ d.motivo }}</small></span><strong>{{ dinero(t.total) }}</strong></button>
              } @else {
                <button type="button" class="cr-ren" (click)="v.verTicket(t)"><span><b>{{ quien(t) }}</b><small>{{ t.folio }} · {{ hora(t.at) }} · {{ forma(t) }}</small></span><strong>{{ dinero(t.total) }}</strong></button>
              }
            </li>
          }
        </ul>
      } @else { <p class="cr-vacio">Todavía no hay ventas cobradas en este día.</p> }
    </div>`,
})
export class RutaTicketsComponent {
  protected readonly v = inject(VentaRutaService);
  readonly texto = signal('');
  readonly visibles = computed(() => { const q = this.texto().trim(); return q ? this.v.tickets().filter((t) => coincideBusqueda(q, t.folio, this.quien(t))) : this.v.tickets(); });
  readonly cuantos = computed(() => {
    const n = this.v.tickets().length, m = this.visibles().length;
    if (!m) return 'Ningún ticket con «' + this.texto().trim() + '».';
    return (m === n ? n : m + ' de ' + n) + (n === 1 ? ' ticket' : ' tickets') + ', con impuestos. Toca uno para verlo.';
  });
  protected readonly dinero = pesos;
  protected readonly hora = horaDe;
  quien(t: TicketDelTurno): string { return t.cliente?.nombre ?? 'Público en general'; }
  forma(t: TicketDelTurno): string { return t.pagos.map((p) => formaPorCodigo(p.forma)?.etiqueta ?? p.forma).join(' y '); }
}
