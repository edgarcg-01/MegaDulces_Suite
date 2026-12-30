import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { MOTIVOS_REGRESO } from '@megadulces/contracts/pos/ruta-directa';
import { nombreUnidad } from '../caja-ruta.logica';
import { CamionRutaService } from '../camion-ruta.service';
import { VentaRutaService } from '../venta-ruta.service';
import { RutaFirmaComponent } from './ruta-firma.component';
import { TecladoNumComponent } from './teclado-num.component';

/** Lo que baja del camión: se escanea o se busca, se dice cuántos y por qué, y lo firma quien lo recibe. */
@Component({
  selector: 'app-ruta-regreso',
  standalone: true,
  imports: [RutaFirmaComponent, TecladoNumComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (v.vista() === 'firmar-regreso') {
      <app-ruta-firma class="cr-vista" boton="Recibir mercancía" sinQuien="Guardar sin quien reciba" siSinQuien="Sí, guardar sin firma" consecuencia="Queda anotado que nadie recibió esta mercancía. Después ya no se puede firmar." (firma)="c.firmar($event)" (sinFirma)="c.asentar()">
        <h2 class="cr-t2">Baja del camión</h2>
        <ul class="cr-lista">@for (r of c.regreso(); track $index) { <li class="cr-ren"><span><b>{{ r.producto }}</b><small>{{ r.motivo }}</small></span><strong>{{ r.cantidad }} {{ unidad(r.unidad, r.cantidad) }}</strong></li> }</ul>
      </app-ruta-firma>
    } @else if (c.porBajar(); as p) {
      <div class="cr-cuerpo cr-cobro">
        <h2 class="cr-t2">{{ p.producto }}</h2>
        @if (p.unidades.length > 1) {
          <div class="cr-opciones" role="group" aria-label="Unidad">@for (u of p.unidades; track u) { <button type="button" class="cr-sec" [attr.aria-pressed]="u === p.unidad" (click)="c.elegirParaBajar(p.sku, p.producto, p.unidades, u); texto.set('')">{{ unidad(u, 2) }}</button> }</div>
        }
        <div class="cr-opciones" role="group" aria-label="Por qué baja">@for (m of motivos; track m) { <button type="button" class="cr-sec" [attr.aria-pressed]="m === motivo()" (click)="motivo.set(m)">{{ m }}</button> }</div>
        <div class="cr-monto"><span>¿Cuántos bajan? <b>{{ unidad(p.unidad, 2) }}</b></span><output class="cr-num" aria-live="polite">{{ texto() || '0' }}</output></div>
        <app-teclado-num [valor]="texto()" [decimales]="p.unidad === 'KG' ? 3 : 0" (cambia)="texto.set($event)" />
      </div>
      <div class="cr-pie"><button type="button" class="cr-cta" [disabled]="!texto() || !motivo()" (click)="anotar()">Agregar al regreso</button></div>
    } @else {
      <div class="cr-cuerpo">
        <input #campo class="cr-campo" aria-label="Escanea o escribe el producto que baja" placeholder="Escanea o escribe el producto" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" (input)="v.buscar(campo.value)" (keydown.enter)="leer(campo)" />
        @if (v.textoBusqueda().trim()) {
          <ul class="cr-lista">
            @for (h of v.hallados() ?? []; track h.b.codigo) { <li><button type="button" class="cr-ren" (click)="c.elegirParaBajar(h.b.item.c, h.b.item.n, unidades(h.b.item.u), null)"><span><b>{{ h.b.item.n }}</b><small>{{ h.b.item.c }}</small></span><span class="cr-liga">Elegir</span></button></li> }
            @empty { <li class="cr-vacio">Ningún producto con ese nombre.</li> }
          </ul>
        } @else if (c.regreso().length) {
          <ul class="cr-lista">
            @for (r of c.regreso(); track $index) { <li class="cr-ren"><span><b>{{ r.producto }}</b><small>{{ r.cantidad }} {{ unidad(r.unidad, r.cantidad) }} · {{ r.motivo }}</small></span><button type="button" class="cr-sec" [attr.aria-label]="'Quitar ' + r.producto + ' del regreso'" (click)="c.quitarRegreso($index)">Quitar</button></li> }
          </ul>
        } @else { <p class="cr-vacio">Escanea lo que baja del camión. Lo que se queda arriba no se anota.</p> }
      </div>
      @if (c.regreso().length) { <div class="cr-pie"><button type="button" class="cr-cta" (click)="v.ir('firmar-regreso')">Entregar {{ c.regreso().length }} {{ c.regreso().length === 1 ? 'producto' : 'productos' }}</button></div> }
    }`,
})
export class RutaRegresoComponent {
  protected readonly c = inject(CamionRutaService);
  protected readonly v = inject(VentaRutaService);
  readonly motivos = MOTIVOS_REGRESO;
  readonly texto = signal('');
  readonly motivo = signal('');
  protected readonly unidad = nombreUnidad;
  unidades(us: { u: string }[]): string[] { return us.map((x) => x.u); }
  /** El Enter del lector: un código va directo a su producto; un nombre se queda en la búsqueda. */
  leer(el: HTMLInputElement): void { const t = el.value.trim(); if (!/\d{4,}/.test(t)) return; el.value = ''; void this.v.buscar(''); void this.c.leer(t); }
  anotar(): void {
    const no = this.c.anotarRegreso(Number(this.texto()), this.motivo());
    if (no) return this.v.avisar(no);
    this.texto.set(''); this.motivo.set(''); this.v.aviso.set(null); void this.v.buscar('');
  }
}
