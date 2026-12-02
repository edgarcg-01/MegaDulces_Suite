import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputNumberModule } from 'primeng/inputnumber';
import { TableModule } from 'primeng/table';
import { ToggleSwitchModule } from 'primeng/toggleswitch';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { ConfirmationService, MessageService } from 'primeng/api';
import { warehouseName } from '@megadulces/contracts';
import type { FijarEscrituraAltaBody, SucursalEscrituraAlta, TableroEscrituraAlta } from '@megadulces/contracts';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { AltaClientesService } from '../alta-clientes.service';

/** Una sucursal con el nombre de su zona al lado: es lo que agrupa la rejilla. */
interface FilaEscritura extends SucursalEscrituraAlta {
  zona: string;
  zona_nombre: string;
}

/**
 * `[ALC.5]` **Escritura a Kepler, por zona** — qué sucursales dan de alta clientes directamente en
 * el ERP, encendido y apagado sin desplegar (Edgar, 2026-12-01: *«que se pueda ser por zona,
 * sucursales una o varias… y en un futuro poder editarlo»*).
 *
 * Las cinco preguntas (skill `diseno` §0b), contestadas antes de la plantilla:
 *  1. Al entrar: en una línea, cuántas sucursales escriben hoy y si el concentrador contesta —sin
 *     él no escribe NINGUNA—. Debajo, una zona por bloque: La Piedad, Zamora, Morelia.
 *  2. No se ve: las diez conexiones una por una (sólo se dice cuál falta), el historial de cambios,
 *     ni los otros tipos de escritura a Kepler (compras y traspasos viven en su pantalla, enlazada).
 *  3. Acceso: la sucursal por NOMBRE, nunca por clave; un interruptor por sucursal y uno por zona
 *     entera; el tope del día editable; todo alcanzable con teclado y sin depender del color.
 *  4. Ligada a: es el MISMO candado que frena «Dar de alta en Kepler» en el detalle de una
 *     solicitud; desde ahí se abre este panel, que es su lugar de arreglo.
 *  5. Le toca a esta pantalla: quien da de alta en Kepler es quien decide dónde se escribe. Ver, lo
 *     puede quien ve la bandeja (para entender el freno); cambiar, sólo la llave que escribe.
 *
 * Jerarquía: primario = cuántas escriben y si el concentrador contesta · secundario = el renglón de
 * cada sucursal · terciario = el tope, las altas de hoy y quién lo cambió.
 *
 * ⛔ «Encendida» no es «escribe»: cuando falta una conexión, el renglón lo DICE en vez de pintarse
 * como si escribiera.
 */
@Component({
  selector: 'app-alta-clientes-escritura',
  standalone: true,
  imports: [
    DatePipe, FormsModule, ButtonModule, DialogModule, InputNumberModule, TableModule, ToggleSwitchModule,
    ConfirmDialogModule, LoadStateComponent, FreshnessPillComponent, MetricStripComponent, SucursalPipe,
  ],
  providers: [ConfirmationService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog [visible]="abierto()" (visibleChange)="!$event && cerrar.emit()" [modal]="true" header="Escritura a Kepler"
              [style]="{ width: '46rem', maxWidth: '96vw' }" [draggable]="false" [dismissableMask]="true">
      <app-load-state [loading]="cargando()" [error]="error()" [isEmpty]="!filas().length" [skeletonRows]="9"
                      emptyTitle="Sin sucursales" (retry)="cargar()" class="dt-scope">

        <div class="ae-top">
          <app-metric-strip [items]="metricas()" ariaLabel="Sucursales que dan de alta clientes en Kepler" />
          <app-freshness-pill measures="fetch" [since]="leidoEn()" label="estado leído" />
        </div>
        @if (!tablero()?.concentrador?.configurado) {
          <p class="ae-alerta" role="alert">
            Sin conexión al concentrador no se escribe en ninguna sucursal, esté encendida o no.
          </p>
        }
        @if (tablero() && !tablero()!.migrada) {
          <p class="ae-alerta" role="status">El interruptor todavía no está en esta base: aquí no se puede cambiar nada.</p>
        }

        <!-- v22 ignora styleClass en p-table: las clases van en class, o el CSS es letra muerta. -->
        <p-table [value]="filas()" dataKey="sucursal" rowGroupMode="subheader" groupRowsBy="zona"
                 size="small" class="surf-table surf-table--plain" [tableStyle]="{ 'min-width': '34rem' }">
          <ng-template #header>
            <tr>
              <th scope="col">Sucursal</th>
              <th scope="col">Escritura</th>
              <th scope="col" class="comm-num">Tope por día</th>
              <th scope="col" class="comm-num">Altas hoy</th>
              <th scope="col">Último cambio</th>
            </tr>
          </ng-template>

          <ng-template #groupheader let-f>
            <tr class="ae-zona">
              <td colspan="5">
                <div class="ae-zona-fila">
                  <span class="ae-zona-nombre">{{ f.zona_nombre }}</span>
                  <span class="ae-zona-conteo">{{ encendidasDe(f.zona) }} de {{ deZona(f.zona).length }} encendidas</span>
                  @if (puedeEditar()) {
                    <button pButton type="button" size="small" class="p-button-text p-button-sm"
                            [disabled]="!!guardando()"
                            (click)="zonaEntera(f.zona, f.zona_nombre, encendidasDe(f.zona) < deZona(f.zona).length)">
                      {{ encendidasDe(f.zona) < deZona(f.zona).length ? 'Encender la zona' : 'Apagar la zona' }}
                    </button>
                  }
                </div>
              </td>
            </tr>
          </ng-template>

          <ng-template #body let-f>
            <tr>
              <td role="cell" data-label="Sucursal" class="ae-suc">{{ f.sucursal | sucursal }}</td>
              <td role="cell" data-label="Escritura">
                <div class="ae-sw">
                  <p-toggleswitch [ngModel]="f.encendida" [disabled]="!f.editable || !!guardando()"
                                  (ngModelChange)="unaSucursal(f, $event)"
                                  [ariaLabel]="'Alta de clientes en Kepler desde ' + nombre(f.sucursal)" />
                  <span [class.ae-on]="f.encendida">{{ f.encendida ? 'Escribe' : 'Apagada' }}</span>
                </div>
                @if (f.falta) { <div class="ae-falta">{{ f.encendida ? 'Rebota: ' : '' }}{{ f.falta }}</div> }
              </td>
              <td role="cell" data-label="Tope por día" class="comm-num dt-num">
                <!-- El ancho va por inputStyle, que PrimeNG aplica al input interno: perforar la
                     encapsulacion desde los estilos rompe la cascada (DESIGN.md §S). -->
                <p-inputnumber [ngModel]="f.tope_dia" [min]="1" [max]="999" [useGrouping]="false" placeholder="Sin tope"
                               [disabled]="!f.editable || !!guardando()"
                               [inputStyle]="TOPE_ESTILO"
                               [ariaLabel]="'Tope de altas por día en ' + nombre(f.sucursal)"
                               (onBlur)="topar(f, $any($event.target).value)"
                               (keydown.enter)="topar(f, $any($event.target).value)" />
              </td>
              <td role="cell" data-label="Altas hoy" class="comm-num dt-num">{{ f.altas_hoy }}</td>
              <td role="cell" data-label="Último cambio" class="ae-quien">
                @if (f.actualizado_el) {
                  {{ f.actualizado_por || 'sistema' }}
                  <span class="ae-faint">· {{ f.actualizado_el | date:'dd/MM/yy HH:mm' }}</span>
                } @else { <span class="ae-faint">—</span> }
              </td>
            </tr>
          </ng-template>
        </p-table>

        <p class="ae-pie">
          Tope vacío = sin tope. Con tope, la Suite deja de escribir altas en esa sucursal al llegar a esa cantidad en el día.
          @if (!puedeEditar()) { <b>Sólo lectura:</b> cambiarlo pide la llave «Dar de alta clientes en Kepler». }
        </p>
      </app-load-state>
    </p-dialog>
    <p-confirmdialog />
  `,
  styles: [`
    :host { display: block; }
    .ae-top { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: var(--sp-3); margin: 0 0 var(--sp-4); }
    .ae-alerta { margin: 0 0 var(--sp-3); font-size: var(--fs-sm); color: var(--bad-fg); }
    .ae-zona-fila { display: flex; align-items: center; gap: var(--sp-3); flex-wrap: wrap; }
    .ae-zona-nombre { font-weight: 600; color: var(--text-main); }
    .ae-zona-conteo { font-size: var(--fs-sm); color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .ae-suc { font-weight: 500; }
    .ae-sw { display: flex; align-items: center; gap: var(--sp-2); font-size: var(--fs-sm); color: var(--text-muted); }
    .ae-on { color: var(--text-main); font-weight: 600; }
    .ae-falta { font-size: var(--fs-xs); color: var(--bad-fg); margin-top: var(--sp-1); }
    .ae-quien { font-size: var(--fs-sm); color: var(--text-muted); }
    .ae-faint { color: var(--text-faint); }
    .ae-pie { margin: var(--sp-3) 0 0; font-size: var(--fs-xs); color: var(--text-muted); }
  `],
})
export class AltaClientesEscrituraComponent {
  /** El ancho del campo del tope, para el input interno de PrimeNG, sin perforar estilos. */
  readonly TOPE_ESTILO = { width: '6rem', textAlign: 'right', fontVariantNumeric: 'tabular-nums' };

  /** El diálogo lo abre y lo cierra la pantalla: el panel no decide cuándo se ve. */
  readonly abierto = input.required<boolean>();
  readonly cerrar = output<void>();
  /** Al cambiar algo, la pantalla vuelve a pedir el plan de Kepler de la solicitud abierta. */
  readonly cambio = output<void>();

  private readonly api = inject(AltaClientesService);
  private readonly confirm = inject(ConfirmationService);
  private readonly toast = inject(MessageService);

  readonly tablero = signal<TableroEscrituraAlta | null>(null);
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  /** La sucursal (o zona) que se está guardando: todo queda quieto hasta la respuesta. */
  readonly guardando = signal<string | null>(null);
  /** Cuándo se leyó este estado: un interruptor leído hace una hora se lee como el de ahora. */
  readonly leidoEn = signal<Date | null>(null);

  readonly filas = computed<FilaEscritura[]>(() =>
    (this.tablero()?.zonas ?? []).flatMap((z) => z.sucursales.map((s) => ({ ...s, zona: z.zona, zona_nombre: z.nombre }))));
  readonly encendidas = computed(() => this.filas().filter((f) => f.encendida).length);
  /** Q.1 — la respuesta primero: cuántas escriben, cuántas altas van hoy y si el concentrador contesta. */
  readonly metricas = computed<MetricStripItem[]>(() => [
    { label: 'Sucursales que escriben', value: `${this.encendidas()} de ${this.filas().length}` },
    { label: 'Altas escritas hoy', value: this.filas().reduce((a, f) => a + f.altas_hoy, 0), format: 'number' },
    {
      label: 'Concentrador',
      value: this.tablero()?.concentrador?.configurado ? 'Conectado' : 'Sin conexión',
      tone: this.tablero()?.concentrador?.configurado ? 'ok' : 'bad',
    },
  ]);
  readonly puedeEditar = computed(() => this.tablero()?.puede_editar === true && this.tablero()?.migrada === true);

  constructor() {
    // Se lee al abrir, no al construir: el estado tiene que ser el de este momento, no el del login.
    effect(() => { if (this.abierto()) this.cargar(); });
  }

  /** El nombre, nunca la clave: «07» no le dice a nadie que es Morelia Madero. */
  nombre(sucursal: string): string { return warehouseName(sucursal) ?? sucursal; }
  deZona(zona: string): FilaEscritura[] { return this.filas().filter((f) => f.zona === zona); }
  encendidasDe(zona: string): number { return this.deZona(zona).filter((f) => f.encendida).length; }

  cargar(): void {
    this.cargando.set(true);
    this.error.set(null);
    this.api.tableroEscritura().subscribe({
      next: (t) => { this.tablero.set(t); this.leidoEn.set(new Date()); this.cargando.set(false); },
      error: (e: HttpErrorResponse) => {
        this.error.set(e.error?.message ?? 'No se pudo leer el estado de la escritura a Kepler.');
        this.cargando.set(false);
      },
    });
  }

  unaSucursal(f: FilaEscritura, encendida: boolean): void {
    this.aplicar({ sucursales: [f.sucursal], encendida }, `${this.nombre(f.sucursal)}`, encendida, f.sucursal);
  }

  zonaEntera(zona: string, nombre: string, encendida: boolean): void {
    this.aplicar({ zonas: [zona], encendida }, `la zona ${nombre}`, encendida, zona);
  }

  topar(f: FilaEscritura, valor: string): void {
    const limpio = String(valor ?? '').replace(/[^\d]/g, '');
    const tope = limpio ? Number(limpio) : null;
    if (tope === f.tope_dia) return;
    this.aplicar({ sucursales: [f.sucursal], encendida: f.encendida, tope_dia: tope }, this.nombre(f.sucursal), false, f.sucursal);
  }

  /**
   * Encender escribe en el ERP vivo: se confirma. Apagar y topar, no — frenar nunca necesita
   * permiso, y una confirmación de más entrena a decir que sí.
   */
  private aplicar(body: FijarEscrituraAltaBody, que: string, confirmar: boolean, llave: string): void {
    const enviar = () => {
      this.guardando.set(llave);
      this.api.fijarEscritura(body).subscribe({
        next: (t) => {
          this.tablero.set(t);
          this.guardando.set(null);
          this.toast.add({ severity: 'success', summary: body.encendida ? `Escritura encendida en ${que}` : `Cambio guardado en ${que}` });
          this.cambio.emit();
        },
        error: (e: HttpErrorResponse) => {
          this.guardando.set(null);
          this.toast.add({ severity: 'error', summary: 'No se guardó', detail: e.error?.message ?? 'Intenta de nuevo.', life: 8000 });
          this.cargar();
        },
      });
    };
    if (!confirmar) return enviar();
    this.confirm.confirm({
      header: 'Encender la escritura a Kepler',
      message: `Desde ${que}, las altas que se aprueben se escribirán directamente en las bases de Kepler. Se puede apagar en cualquier momento.`,
      acceptLabel: 'Encender',
      rejectLabel: 'Cancelar',
      accept: enviar,
    });
  }
}
