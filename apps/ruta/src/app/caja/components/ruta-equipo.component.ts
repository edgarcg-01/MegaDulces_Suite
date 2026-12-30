import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { WAREHOUSE_DISPLAY_ORDER } from '@megadulces/contracts';
import { queHacer } from '../respaldo-ruta.service';
import { VentaRutaService } from '../venta-ruta.service';

/** Registrar el equipo, una sola vez, al entregarlo: de qué sucursal sale y qué ruta es. Lo hace quien tiene ese permiso. */
@Component({
  selector: 'app-ruta-equipo',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="cr-cuerpo">
      @if (rutas(); as rs) {
        <h2 class="cr-t2">¿Qué ruta lleva este equipo?</h2>
        <ul class="cr-lista" role="radiogroup" aria-label="Ruta del equipo">
          @for (r of rs; track r) {
            <li><button type="button" class="cr-ren" role="radio" [attr.aria-checked]="ruta() === r" (click)="ruta.set(r)"><span><b>Ruta {{ r }}</b></span>@if (ruta() === r) { <i class="pi pi-check" aria-hidden="true"></i> }</button></li>
          }
        </ul>
        <button type="button" class="cr-sec cr-ancho" (click)="rutas.set(null); ruta.set('')">Cambiar de sucursal</button>
      } @else {
        <h2 class="cr-t2">¿De qué sucursal sale esta ruta?</h2>
        <ul class="cr-lista" role="radiogroup" aria-label="Sucursal del equipo">
          @for (s of sucursales; track s.codigo) {
            <li><button type="button" class="cr-ren" role="radio" [attr.aria-checked]="elegida() === s.codigo" (click)="elegida.set(s.codigo)"><span><b>{{ s.nombre }}</b></span>@if (elegida() === s.codigo) { <i class="pi pi-check" aria-hidden="true"></i> }</button></li>
          }
        </ul>
      }
    </div>
    <div class="cr-pie">
      <p class="cr-mini">El equipo queda ligado a esa ruta. Para cambiarlo hay que darlo de baja.</p>
      @if (rutas()) { <button type="button" class="cr-cta" [disabled]="!ruta() || v.guardando()" (click)="v.registrarEquipo(elegida(), ruta())">Registrar equipo</button> }
      @else { <button type="button" class="cr-cta" [disabled]="!elegida() || leyendo()" (click)="verRutas()">Elegir la ruta</button> }
    </div>`,
})
export class RutaEquipoComponent {
  protected readonly v = inject(VentaRutaService);
  readonly sucursales = WAREHOUSE_DISPLAY_ORDER.flatMap((w) => w.codes.filter((c) => /^0[1-8]$/.test(c)).map((codigo) => ({ codigo, nombre: w.name })));
  readonly elegida = signal(this.v.sucursal()?.codigo ?? '');
  readonly rutas = signal<string[] | null>(null);
  readonly ruta = signal('');
  readonly leyendo = signal(false);

  async verRutas(): Promise<void> {
    this.leyendo.set(true);
    this.v.aviso.set(null);
    try {
      const rs = await this.v.respaldo.rutas(this.elegida());
      if (rs.length) this.rutas.set(rs); else this.v.avisar('Esa sucursal no tiene camionetas de Ruta Directa.');
    } catch (e) { this.v.avisar('No se pudieron leer las rutas. ' + queHacer(e)); } finally { this.leyendo.set(false); }
  }
}
