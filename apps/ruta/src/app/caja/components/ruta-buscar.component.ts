import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, inject, viewChild } from '@angular/core';
import { pesos } from '@megadulces/ui-web/caja';
import { nombreUnidad } from '../caja-ruta.logica';
import { VentaRutaService } from '../venta-ruta.service';

/** Buscar por nombre en los precios del equipo. Cada presentación entra con un toque. */
@Component({
  selector: 'app-ruta-buscar',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="cr-cuerpo">
      <input #campo class="cr-campo" type="search" aria-label="Nombre o código del producto" placeholder="Nombre o código" autocomplete="off" autocapitalize="none"
        spellcheck="false" enterkeyhint="search" [value]="v.textoBusqueda()" (input)="v.buscar(campo.value)" (keydown.enter)="campo.blur()" />
      @if (v.hallados(); as h) {
        @if (h.length) {
          <p class="cr-mini">Precios con impuestos</p>
          <ul class="cr-lista">
            @for (x of h; track x.b.codigo) {
              <li class="cr-hallado">
                <b>{{ x.b.item.n }}</b>
                <div class="cr-opciones">
                  @for (u of x.b.item.u; track u.u) {
                    <button type="button" class="cr-sec" (click)="v.agregar(x.b.item, u.u)"><span class="cr-oculto">Agregar </span>{{ unidad(u.u) }} {{ dinero(u.p) }}</button>
                  }
                </div>
              </li>
            }
          </ul>
        } @else if (v.textoBusqueda().trim()) { <p class="cr-vacio">Ningún producto con «{{ v.textoBusqueda().trim() }}». Prueba con otra palabra.</p> }
      } @else { <p class="cr-vacio">Este equipo no tiene precios guardados. Conéctate a internet y vuelve a abrir.</p> }
    </div>`,
})
export class RutaBuscarComponent implements AfterViewInit {
  protected readonly v = inject(VentaRutaService);
  private readonly campo = viewChild.required<ElementRef<HTMLInputElement>>('campo');
  protected readonly dinero = pesos;
  unidad(u: string): string { const n = nombreUnidad(u); return n.charAt(0).toUpperCase() + n.slice(1); }
  ngAfterViewInit(): void { if (!this.v.textoBusqueda()) this.campo().nativeElement.focus(); }
}
