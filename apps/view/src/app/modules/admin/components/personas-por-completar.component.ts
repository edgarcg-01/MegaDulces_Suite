import { ChangeDetectionStrategy, Component, DestroyRef, EventEmitter, OnInit, Output, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { TableModule } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import type { PorCompletarDelPadron } from '@megadulces/contracts';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { AdminService } from '../admin.service';

/**
 * `[AU.46]` «Completar usuarios» — lo que las sucursales pre-registraron (Sucursal › Personal) y sigue sin rol.
 *
 * Las cinco preguntas (`diseno` §0b):
 *  1. Qué ve, en orden: cuántos faltan; la lista, lo más reciente primero: persona, sucursal, puesto, quién la registró
 *     y si ya checa. «Darle usuario» abre su ficha de siempre (rol, usuario y contraseña).
 *  2. Qué no: lo que RH dio de alta por su cuenta (no es un pedido de la sucursal) y lo que ya tiene rol.
 *  3. Acceso: abre ABIERTA si hay alguien (es trabajo pendiente); un clic por persona.
 *  4. Ligada a: Sucursal › Personal (de ahí vienen) y a la ficha (ahí se resuelve). Sale de la lista al tener rol.
 *  5. Le toca: a quien administra cuentas (USUARIOS_GESTIONAR). Decisión de David (2026-12-03): todos terminan con usuario.
 */
@Component({
  selector: 'app-personas-por-completar',
  standalone: true,
  imports: [CommonModule, TableModule, ButtonModule, LoadStateComponent, FreshnessPillComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="ppc">
      <button type="button" class="ppc-h" (click)="abierto.set(!abierto())" [attr.aria-expanded]="abierto()" aria-controls="ppc-cuerpo">
        <i class="pi" [class.pi-chevron-right]="!abierto()" [class.pi-chevron-down]="abierto()" aria-hidden="true"></i>
        <span class="ppc-t">Completar usuarios: los registró su sucursal</span>
        @if (datos(); as d) { <span class="ppc-n" [class.ppc-n-cero]="!d.filas.length">{{ d.filas.length }}</span> }
        <span class="ppc-sub">Ponle perfil, usuario y contraseña en su ficha; al tener perfil sale de aquí.</span>
      </button>

      @if (abierto()) {
        <div id="ppc-cuerpo" class="ppc-b">
          <app-load-state [loading]="cargando()" [error]="error()" [isEmpty]="!cargando() && !error() && !(datos()?.filas?.length)"
                          [skeletonRows]="3" emptyIcon="pi-check-circle" emptyTitle="Nadie esperando usuario"
                          emptyHint="Cuando una sucursal registre a alguien en Sucursal › Personal, aparece aquí."
                          (retry)="cargar()">
            <div class="ppc-bar">
              <app-freshness-pill measures="data" [since]="datos()?.medido_at ?? null" label="Medido"></app-freshness-pill>
            </div>
            <p-table [value]="datos()?.filas ?? []" size="small" class="surf-table" dataKey="id" [tableStyle]="{ 'min-width': '44rem' }">
              <ng-template #header>
                <tr><th>Persona</th><th>Sucursal</th><th>Puesto</th><th>La registró</th><th>Checador</th><th class="ppc-r"></th></tr>
              </ng-template>
              <ng-template #body let-f>
                <tr>
                  <td><span class="ppc-nom">{{ f.nombre || '(sin nombre)' }}</span><span class="ppc-u mono">&#64;{{ f.username }}</span></td>
                  <td>{{ f.warehouse_code || '—' }}</td>
                  <td>{{ f.position_name || 'sin puesto' }}</td>
                  <td>{{ f.registrado_por || '—' }} <span class="ppc-u">· {{ f.desde | date: 'dd/MM/yy' }}</span></td>
                  <td>@if (f.con_checador) { ya checa } @else { <span class="ppc-falta">todavía no</span> }</td>
                  <td class="ppc-r">
                    <button pButton type="button" class="p-button-sm" severity="contrast" (click)="abrir.emit(f.id)">
                      <span class="p-button-label">Darle usuario</span>
                    </button>
                  </td>
                </tr>
              </ng-template>
            </p-table>
          </app-load-state>
        </div>
      }
    </section>
  `,
  styles: [`
    :host { display: block; }
    .ppc { border: 1px solid var(--border-color); border-radius: var(--r-md); background: var(--card-bg); }
    .ppc-h { all: unset; box-sizing: border-box; width: 100%; cursor: pointer; display: flex; align-items: center; gap: var(--sp-2);
             flex-wrap: wrap; padding: var(--sp-3) var(--sp-4); }
    .ppc-h:focus-visible { outline: 2px solid var(--action); outline-offset: -2px; border-radius: var(--r-md); }
    .ppc-h .pi { font-size: var(--fs-micro); color: var(--fg-2); }
    .ppc-t { font-weight: var(--fw-bold); font-size: var(--fs-sm); }
    .ppc-n { background: var(--warn-soft-bg); color: var(--warn-soft-fg); border-radius: var(--r-pill); padding: 0 var(--sp-2);
             font-size: var(--fs-xs); font-weight: var(--fw-bold); font-variant-numeric: tabular-nums; }
    .ppc-n-cero { background: var(--surface-2); color: var(--fg-2); }
    .ppc-sub { margin-left: auto; font-size: var(--fs-xs); color: var(--fg-2); }
    .ppc-b { border-top: 1px solid var(--border-color); }
    .ppc-bar { display: flex; justify-content: flex-end; padding: var(--sp-2) var(--sp-4); }
    .ppc-nom { font-weight: var(--fw-bold); }
    .ppc-u { color: var(--fg-2); font-size: var(--fs-xs); }
    .ppc-nom + .ppc-u { margin-left: var(--sp-2); }
    .ppc-falta { color: var(--warn-soft-fg); }
    .ppc-r { text-align: right; }
  `],
})
export class PersonasPorCompletarComponent implements OnInit {
  private readonly admin = inject(AdminService);
  private readonly destroyRef = inject(DestroyRef);

  /** El id de la persona: la página la lee completa y abre su ficha. */
  @Output() readonly abrir = new EventEmitter<string>();

  readonly abierto = signal(true);
  readonly datos = signal<PorCompletarDelPadron | null>(null);
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);

  ngOnInit(): void {
    this.cargar();
  }

  cargar(): void {
    this.cargando.set(true);
    this.error.set(null);
    this.admin.porCompletar().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => { this.datos.set(d); this.cargando.set(false); if (!d.filas.length) this.abierto.set(false); },
      error: () => { this.error.set('No se pudo leer quién espera usuario.'); this.cargando.set(false); },
    });
  }
}
