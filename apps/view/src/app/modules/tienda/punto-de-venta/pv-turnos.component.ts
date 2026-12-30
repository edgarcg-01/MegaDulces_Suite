import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpParams } from '@angular/common/http';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { ToggleSwitchModule } from 'primeng/toggleswitch';
import type { PanelTurnos, TurnoDelPanel } from '@megadulces/contracts/pos/panel-caja';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { Carga, PuntoDeVentaEstado } from './pv-estado.service';
import { cuantos, diferencia, dinero, horasDelTurno, nombreCaja, quien } from './pv-textos';

/** `[PDV.PV]` DM — Turnos y efectivo: la cuenta de cada turno, de su fondo a su diferencia. Sólo efectivo. */
@Component({
  selector: 'app-pv-turnos',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, ButtonModule, TableModule, ToggleSwitchModule, LoadStateComponent],
  template: `
    <div class="pv-barra">
      <p class="pv-frase">Sólo efectivo: fondo + cobrado − devuelto − retirado es lo que debe haber.</p>
      <label class="pv-solo"><p-toggleswitch inputId="pv-dif" [ngModel]="est.soloDiferencia()" (ngModelChange)="est.soloDiferencia.set($event)" /> Sólo cortes con diferencia</label>
    </div>
    <app-load-state [loading]="c.cargando() && !c.datos()" [error]="c.error()" [isEmpty]="!!c.datos() && !filas().length" emptyIcon="pi-wallet"
      [emptyTitle]="est.soloDiferencia() ? 'Ningún corte con diferencia en este periodo' : 'Sin turnos en este periodo'"
      [emptyCta]="est.soloDiferencia() ? 'Ver todos los turnos' : null" emptyCtaIcon="pi pi-list" (cta)="est.soloDiferencia.set(false)" (retry)="est.actualizar()">
      @if (c.datos(); as r) {
        <div class="dt-scope" [class.pv-viejo]="c.cargando()" [attr.aria-busy]="c.cargando()">
          <p-table [value]="filas()" class="surf-table surf-table--plain dt-stack" size="small">
            <ng-template #header>
              <tr>
                <th scope="col">Caja</th><th scope="col">Turno</th><th scope="col" class="comm-num">Fondo</th><th scope="col" class="comm-num">+ Cobrado</th>
                <th scope="col" class="comm-num">− Devuelto</th><th scope="col" class="comm-num">− Retirado</th><th scope="col" class="comm-num">= Debe haber</th>
                <th scope="col" class="comm-num">Efectivo contado</th><th scope="col" class="comm-num">Diferencia</th>
              </tr>
            </ng-template>
            <ng-template #body let-t>
              <tr>
                <td role="cell" data-label="Caja"><button type="button" class="pv-abre" (click)="abrir(t)">{{ caja(t) }}</button></td>
                <td role="cell" data-label="Turno"><span class="pv-doble"><span>{{ horas(t) }}</span><span class="pv-u">{{ cajera(t) }}</span></span></td>
                <td role="cell" class="comm-num" data-label="Fondo">{{ dinero(t.fondo) }}</td>
                @if (t.propio) {
                  <td role="cell" class="comm-num" data-label="Cobrado"><span class="pv-u">Es tu turno</span></td>
                  <td role="cell" class="comm-num" data-label="Devuelto"><span class="pv-u">Es tu turno</span></td>
                  <td role="cell" class="comm-num" data-label="Retirado">{{ dinero(t.retirado) }}</td>
                  <td role="cell" class="comm-num" data-label="Debe haber"><span class="pv-u">Se ve al cortar</span></td>
                } @else {
                  <td role="cell" class="comm-num" data-label="Cobrado">{{ dinero(t.cobrado) }}</td>
                  <td role="cell" class="comm-num" data-label="Devuelto">{{ dinero(t.devuelto) }}</td>
                  <td role="cell" class="comm-num" data-label="Retirado">{{ dinero(t.retirado) }}</td>
                  <td role="cell" class="comm-num pv-fuerte" data-label="Debe haber">{{ dinero(t.esperado) }}</td>
                }
                <td role="cell" class="comm-num" data-label="Efectivo contado">@if (t.contado !== null) { {{ dinero(t.contado) }} } @else { <span class="pv-u">Sin contar</span> }</td>
                <td role="cell" class="comm-num" data-label="Diferencia" [class.pv-falta]="t.diferencia < 0" [class.pv-fuerte]="!!t.diferencia">
                  <span [class.pv-u]="!t.diferencia">{{ dif(t) }}</span>
                </td>
              </tr>
            </ng-template>
          </p-table>
          <div class="pv-pie">
            <span>Se ven {{ filas().length }} de {{ cuantosTurnos(r.total) }}, el más nuevo primero.</span>
            @if (filas().length < r.total) { <p-button type="button" label="Ver más" severity="secondary" [outlined]="true" [loading]="mas.cargando()" (onClick)="verMas()" /> }
            @if (mas.error(); as e) { <span class="pv-mal" role="alert">{{ e }}</span> }
          </div>
        </div>
      }
    </app-load-state>
  `,
  styles: [`
    :host { display: block; }
    .dt-scope th.comm-num, .dt-scope td.comm-num { text-align: right; }
    .comm-num .pv-u, th.comm-num { font-family: var(--font-body); }
    .pv-barra { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2) var(--sp-4); margin-bottom: var(--sp-3); }
    .pv-frase { margin: 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .pv-solo { display: inline-flex; align-items: center; gap: var(--sp-2); min-height: 44px; margin-left: auto; font-size: var(--fs-sm); cursor: pointer; }
    .pv-u { font-size: var(--fs-xs); color: var(--text-muted); font-weight: 400; }
    .pv-doble { display: grid; }
    .pv-fuerte { font-weight: 600; }
    .pv-falta { color: var(--bad-soft-fg); }
    .pv-viejo { opacity: .6; }
    .pv-abre { min-height: 36px; padding: 0; border: 0; background: none; color: inherit; font: inherit; font-weight: 600; text-align: left; cursor: pointer;
               text-decoration: underline; text-decoration-color: var(--text-faint); text-underline-offset: 4px; }
    .pv-abre:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; border-radius: var(--r-sm); }
    .pv-pie { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3); padding: var(--sp-3); font-size: var(--fs-sm); color: var(--text-muted); }
    .pv-mal { color: var(--bad-soft-fg); }
    @media (pointer: coarse) { .pv-abre { min-height: 44px; } }
    @media (max-width: 40rem) { .pv-solo { margin-left: 0; } }
  `],
})
export class PvTurnosComponent {
  private readonly http = inject(HttpClient);
  private readonly fin = inject(DestroyRef);
  protected readonly est = inject(PuntoDeVentaEstado);
  protected readonly c = new Carga<PanelTurnos>(this.http, this.fin, 'cargar los turnos');
  protected readonly mas = new Carga<PanelTurnos>(this.http, this.fin, 'traer más turnos');
  protected readonly filas = signal<TurnoDelPanel[]>([]);
  private readonly params = computed((): HttpParams => { const p = this.est.params(); return this.est.soloDiferencia() ? p.set('only_diff', 'true') : p; });

  protected readonly dinero = dinero;
  protected readonly caja = nombreCaja;
  protected readonly cajera = quien;
  protected readonly dif = diferencia;

  constructor() {
    effect(() => {
      const p = this.params();
      untracked(() => { this.mas.vaciar(); this.c.pedir('shifts', p, (r) => { this.est.llego(r); this.filas.set(r.turnos); }); });
    });
  }

  horas(t: TurnoDelPanel): string { return horasDelTurno(t, this.c.datos()!); }
  cuantosTurnos(n: number): string { return cuantos(n, 'turno', 'turnos'); }
  verMas(): void { this.mas.pedir('shifts', this.params().set('offset', this.filas().length), (r) => this.filas.update((l) => [...l, ...r.turnos])); }
  abrir(t: TurnoDelPanel): void { this.est.detalle.set({ k: 'turno', device: t.device_id, seq: t.seq }); }
}
