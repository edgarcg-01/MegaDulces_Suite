import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { nombreUnidad } from '../caja-ruta.logica';
import { CamionRutaService } from '../camion-ruta.service';
import { VentaRutaService } from '../venta-ruta.service';
import { TecladoNumComponent } from './teclado-num.component';

/** Contar lo que sube, un producto a la vez y sin ver cuánto dice el traspaso. */
@Component({
  selector: 'app-ruta-carga',
  standalone: true,
  imports: [TecladoNumComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (c.carga(); as x) { @if (c.actual(); as r) {
      <div class="cr-cuerpo cr-cobro">
        <p class="cr-mini" role="status">{{ c.contados() }} de {{ x.embarque.renglones.length }} contados. Escanea para ir a un producto.</p>
        <div><h2 class="cr-t2">{{ r.producto }}</h2><p class="cr-mini">{{ r.sku }}</p></div>
        <div class="cr-monto"><span>¿Cuántos suben? <b>{{ unidad(r.unidad) }}</b></span><output class="cr-num" aria-live="polite">{{ texto() || '0' }}</output></div>
        <app-teclado-num [valor]="texto()" [decimales]="r.unidad === 'KG' ? 3 : 0" (cambia)="texto.set($event)" />
      </div>
      <div class="cr-pie">
        <button type="button" class="cr-cta" [disabled]="!texto()" (click)="guardar(texto())">Guardar conteo</button>
        <div class="cr-escaneo"><button type="button" class="cr-sec cr-ancho" (click)="guardar('0')">No subió ninguno</button><button type="button" class="cr-sec cr-ancho" (click)="c.despues()">Después</button></div>
      </div>
    } }`,
})
export class RutaCargaComponent {
  protected readonly c = inject(CamionRutaService);
  private readonly v = inject(VentaRutaService);
  readonly texto = signal('');
  private readonly i = computed(() => this.c.carga()?.i);
  constructor() { effect(() => { this.i(); untracked(() => this.texto.set('')); }); }
  /** «Paquete», «Pieza» o la presentación tal cual viene en el traspaso («500»). */
  unidad(u: string): string { const n = nombreUnidad(u, 2); return n === u ? 'de ' + u : n; }
  guardar(t: string): void {
    this.v.aviso.set(null);
    const no = this.c.contar(t);
    this.texto.set('');
    if (no) this.v.avisar(no, 'aviso');
  }
}
