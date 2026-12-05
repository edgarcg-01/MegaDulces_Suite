import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { ToastModule } from 'primeng/toast';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { SelectModule } from 'primeng/select';
import { ConfirmationService, MessageService } from 'primeng/api';
import type { PuestoFila, PuestoQueResponde, ResponsabilidadFila } from '@megadulces/contracts';

import { MetricStripComponent, MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { ContextHelpComponent } from '../../../shared/context-help/context-help.component';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { AdminService } from '../admin.service';

/**
 * `[AU.4]` — **De qué responde cada puesto.**
 *
 * ── ⛔ Lo que esta pantalla NO hace ─────────────────────────────────────────
 * No otorga permisos. Cuando un puesto responde de algo que su perfil no abre,
 * lo **muestra en rojo y manda a `/admin/roles`**. Que la responsabilidad
 * concediera el permiso sería un cuarto sistema de autorización — el defecto
 * que ADR-054 retiró tras medir 4 compuertas muertas por tener la autorización
 * en dos lugares.
 *
 *   el PERMISO decide si podés abrirlo · la RESPONSABILIDAD decide si es tuyo
 *
 * ⚠️ Una responsabilidad **sin `permission_keys` declaradas** no se pinta verde:
 * se declara como no juzgable. Hoy están así las dos de conciliación que agregó
 * `[SN.17]`, y mientras tanto el cruce responsabilidad × permiso no las alcanza.
 */
@Component({
  selector: 'app-admin-responsabilidades',
  standalone: true,
  imports: [
    CommonModule, FormsModule, RouterLink, ButtonModule, TableModule, TagModule, ToastModule,
    ConfirmDialogModule, SelectModule,
    MetricStripComponent, SidePeekComponent, LoadStateComponent,
    ContextHelpComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [MessageService, ConfirmationService],
  template: `
    <div class="surf-page in ar-page">
      <p-toast></p-toast>
      <p-confirmdialog></p-confirmdialog>

      <header class="surf-page-head">
        <div class="surf-page-head-text">
          <h1>Responsabilidades</h1>
          <p class="surf-page-sub">
            De qué responde cada puesto. <strong>El permiso decide si puedes abrirlo; la
            responsabilidad decide si es tuyo.</strong> Asignar acá no concede ningún permiso: si el
            perfil del puesto no abre la bandeja, lo que corresponde es arreglar el rol.
          </p>
        </div>
        <app-context-help topic="organizacion-personas" />
      </header>

      <app-metric-strip [items]="kpis()" ariaLabel="Resumen de responsabilidades"></app-metric-strip>

      @if (sinClaves().length) {
        <div class="ar-note" role="status">
          <i class="pi pi-question-circle" aria-hidden="true"></i>
          <span>
            <strong>{{ sinClaves().length }}</strong> responsabilidad(es) no declaran qué permiso las
            abre ({{ sinClaves().join(', ') }}), así que el cruce con el perfil
            <strong>no las puede juzgar</strong>. No es que estén bien: es que no se sabe.
          </span>
        </div>
      }

      <!-- [UIM.2] Apilado por campos: las 5 columnas son campos de UNA responsabilidad. -->
      <app-load-state class="dt-scope" [loading]="loading()" [error]="error()" [isEmpty]="!filas().length" [skeletonRows]="8"
                      emptyIcon="pi-flag" emptyTitle="Sin responsabilidades en el catálogo"
                      emptyHint="El catálogo se siembra con las bandejas de trabajo que la suite ya conoce."
                      (retry)="cargar()">
        <!-- [UIM.8] dt-stack va en class: p-table de PrimeNG 22 no tiene styleClass y nunca apiló. Lo que queda en
             styleClass sigue sin aplicarse (deuda de AUDITORIA, styleClass en p-table). -->
        <p-table [value]="filas()" [scrollable]="true" scrollHeight="flex"
                 class="dt-stack dt-aire" styleClass="p-datatable-sm ar-table" [rowHover]="true" dataKey="key"
                 [tableStyle]="{ 'min-width': '52rem' }">
          <ng-template #header>
            <tr>
              <th class="ar-sticky">Responsabilidad</th>
              <th>Eje de reparto</th>
              <th>Qué permiso la abre</th>
              <th class="ar-r">Puestos</th>
              <th class="ar-r">Personas directas</th>
            </tr>
          </ng-template>
          <ng-template #body let-r>
            <tr class="ar-row" [class.ar-row-sel]="sel()?.key === r.key" (click)="abrir(r)"
                tabindex="0" (keydown.enter)="abrir(r)" [attr.aria-label]="'Responsabilidad ' + r.label">
              <!-- [UIM.8] Las celdas de varias piezas van en UN elemento: apilada, la celda es flex y sin envoltura cada
                   pieza se reparte como columna aparte. En la rejilla no cambia nada. -->
              <td class="ar-sticky dt-id" role="cell"><div>
                <span class="ar-nombre">{{ r.label }}</span>
                <span class="ar-code mono">{{ r.key }}</span>
              </div></td>
              <!-- [UIM.8] En un <div>: apilada, la frase larga se parte en dos líneas y así se alinea a la derecha. -->
              <td role="cell" data-label="Eje de reparto"><div>
                @if (r.dimension) {
                  <span class="comm-code">{{ r.dimension }}</span>
                } @else {
                  <span class="ar-falta">sin eje · se reparte por responsabilidad sola</span>
                }
              </div></td>
              <td role="cell" data-label="Qué permiso la abre"><div>
                @if (r.claves_declaradas) {
                  @for (k of r.permission_keys; track k) {
                    <span class="comm-code ar-mas">{{ k }}</span>
                  }
                } @else {
                  <span class="ar-falta">sin declarar</span>
                }
              </div></td>
              <td class="ar-r comm-num dt-num" role="cell" data-label="Puestos">{{ r.puestos }}</td>
              <td class="ar-r comm-num dt-num" role="cell" data-label="Personas directas">{{ r.personas_directas }}</td>
            </tr>
          </ng-template>
        </p-table>
      </app-load-state>

      <p class="ar-foot">
        <strong>Personas directas</strong> son excepciones asignadas a alguien en particular y no a
        su puesto. Cada una lleva un motivo escrito: es lo que distingue una decisión de un descuido
        seis meses después.
      </p>

      <app-side-peek [open]="peek()" (openChange)="cerrar($event)" [width]="560"
                     [title]="sel()?.label || ''" [subtitle]="sel()?.key || ''">
        @if (peek() && sel(); as r) {
          <div class="ar-peek">
            @if (msg()) {
              <div class="ar-error" role="alert">
                <i class="pi pi-exclamation-triangle" aria-hidden="true"></i><span>{{ msg() }}</span>
              </div>
            }

            <p class="ar-desc">{{ r.descripcion || 'Sin descripción en el catálogo.' }}</p>

            <h3>Puestos que responden</h3>
            @if (cargandoPuestos()) {
              <p class="ar-vacio">Leyendo…</p>
            } @else if (!asignados().length) {
              <p class="ar-vacio">
                Nadie responde de esto. El trabajo de esta bandeja no tiene a quién dirigirse.
              </p>
            } @else {
              <ul class="ar-lista">
                @for (a of asignados(); track a.position_code) {
                  <li>
                    <span>{{ a.position_name }}</span>
                    @if (a.es_principal) {
                      <p-tag value="principal" severity="info" styleClass="ar-tag"></p-tag>
                    } @else {
                      <p-tag value="secundario" severity="secondary" styleClass="ar-tag"></p-tag>
                    }
                    @if (a.abre === false) {
                      <p-tag value="su perfil NO lo abre" severity="danger" styleClass="ar-tag"></p-tag>
                    } @else if (a.abre === null) {
                      <p-tag value="no juzgable" severity="secondary" styleClass="ar-tag"></p-tag>
                    }
                    <span class="ar-sub">{{ a.personas }} persona(s)</span>
                    @if (puedeEscribir()) {
                      <button pButton type="button" class="icon-btn-ghost-bad"
                              (click)="quitar(a)"
                              [attr.aria-label]="'Quitar ' + a.position_name">
                        <span class="pi pi-times" aria-hidden="true"></span>
                      </button>
                    }
                  </li>
                }
              </ul>
            }

            @if (hayNoAbre()) {
              <div class="ar-aviso" role="status">
                <i class="pi pi-shield" aria-hidden="true"></i>
                <div>
                  Algún puesto responde de esto y <strong>su perfil no lo abre</strong>. Esta pantalla
                  no lo repara: darle el permiso desde acá crearía una segunda verdad sobre «puede
                  ver».
                  <a class="ar-link" routerLink="/admin/roles">Arreglar el rol →</a>
                </div>
              </div>
            }

            @if (puedeEscribir()) {
              <div class="ar-asignar">
                <p-select [options]="puestoOpts()" [(ngModel)]="nuevoPuesto" optionLabel="label"
                          optionValue="value" [filter]="true" filterBy="label" appendTo="body"
                          placeholder="Agregar un puesto"></p-select>
                <p-select [options]="rangoOpts" [(ngModel)]="nuevoPrincipal" optionLabel="label"
                          optionValue="value" appendTo="body"></p-select>
                <button pButton type="button" class="p-button-sm" severity="contrast"
                        [disabled]="!nuevoPuesto" (click)="asignar()">
                  <span class="p-button-label">Asignar</span>
                </button>
                <p class="ar-hint">
                  Un solo <strong>principal</strong> por responsabilidad: con dos, «¿quién responde?»
                  tiene dos respuestas y el reparto no sabe a cuál apuntar.
                </p>
              </div>
            }

            <footer class="ar-acc">
              <button pButton type="button" class="p-button-sm p-button-text" (click)="cerrar(false)">
                <span class="p-button-label">Cerrar</span>
              </button>
            </footer>
          </div>
        }
      </app-side-peek>
    </div>
  `,
  styleUrls: ['./admin-responsabilidades.component.css'],
})
export class AdminResponsabilidadesComponent implements OnInit {
  private api = inject(AdminService);
  private perms = inject(PermissionsService);
  private toast = inject(MessageService);
  private confirm = inject(ConfirmationService);
  private destroyRef = inject(DestroyRef);

  readonly puedeEscribir = this.perms.has$(Permission.USUARIOS_GESTIONAR);

  readonly filas = signal<ResponsabilidadFila[]>([]);
  readonly puestos = signal<PuestoFila[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly sel = signal<ResponsabilidadFila | null>(null);
  readonly peek = signal(false);
  readonly msg = signal<string | null>(null);
  readonly cargandoPuestos = signal(false);

  readonly asignados = signal<PuestoQueResponde[]>([]);

  nuevoPuesto: string | null = null;
  nuevoPrincipal = false;

  readonly rangoOpts = [
    { label: 'Secundario', value: false },
    { label: 'Principal', value: true },
  ];

  readonly puestoOpts = computed(() => {
    const yaEstan = new Set(this.asignados().map((a) => a.position_code));
    return this.puestos()
      .filter((p) => !yaEstan.has(p.code))
      .map((p) => ({ label: p.name, value: p.code }));
  });

  readonly sinClaves = computed(() => this.filas().filter((r) => !r.claves_declaradas).map((r) => r.key));

  readonly hayNoAbre = computed(() => this.asignados().some((a) => a.abre === false));

  readonly kpis = computed<MetricStripItem[]>(() => {
    const f = this.filas();
    const sinPuesto = f.filter((r) => r.puestos === 0).length;
    return [
      { label: 'En el catálogo', value: f.length, format: 'number' },
      { label: 'Con responsable', value: f.length - sinPuesto, format: 'number' },
      { label: 'Sin nadie', value: sinPuesto, format: 'number', tone: sinPuesto ? 'warn' : undefined },
      { label: 'Sin eje de reparto', value: f.filter((r) => !r.dimension).length, format: 'number' },
      {
        label: 'No juzgables',
        value: this.sinClaves().length,
        format: 'number',
        sub: 'no declaran su permiso',
      },
    ];
  });

  ngOnInit(): void {
    this.cargar();
  }

  cargar(): void {
    this.loading.set(true);
    this.error.set(null);
    this.api.responsabilidades().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.filas.set(r);
        this.loading.set(false);
      },
      error: (e) => {
        this.error.set(e?.error?.message ?? 'No se pudo leer el catálogo.');
        this.loading.set(false);
      },
    });
    this.api.puestos().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (p) => this.puestos.set(p),
      error: () => this.puestos.set([]),
    });
  }

  abrir(r: ResponsabilidadFila): void {
    this.sel.set(r);
    this.msg.set(null);
    this.nuevoPuesto = null;
    this.nuevoPrincipal = false;
    this.peek.set(true);
    this.recargarAsignados(r.key);
  }

  private recargarAsignados(key: string): void {
    this.cargandoPuestos.set(true);
    this.api
      .puestosQueResponden(key)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (a) => {
          this.asignados.set(a);
          this.cargandoPuestos.set(false);
        },
        error: (e) => {
          this.asignados.set([]);
          this.cargandoPuestos.set(false);
          this.msg.set(this.mensajeDe(e));
        },
      });
  }

  cerrar(abierto: boolean): void {
    this.peek.set(abierto);
    if (!abierto) {
      this.sel.set(null);
      this.asignados.set([]);
    }
  }

  asignar(): void {
    const r = this.sel();
    if (!r || !this.nuevoPuesto) return;
    this.api
      .asignarAPuesto(this.nuevoPuesto, r.key, this.nuevoPrincipal)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.toast.add({ severity: 'success', summary: 'Asignada', detail: r.label, life: 3500 });
          this.nuevoPuesto = null;
          this.nuevoPrincipal = false;
          this.cargar();
          this.recargarAsignados(r.key);
        },
        error: (e) => this.msg.set(this.mensajeDe(e)),
      });
  }

  quitar(a: PuestoQueResponde): void {
    const r = this.sel();
    if (!r) return;
    const ultimo = this.asignados().length === 1;
    this.confirm.confirm({
      header: 'Quitar la responsabilidad',
      message: ultimo
        ? `«${a.position_name}» es el ÚNICO que responde de «${r.label}». Si lo quitas, el trabajo de esa bandeja deja de tener a quién dirigirse.`
        : `«${a.position_name}» deja de responder de «${r.label}».`,
      icon: 'pi pi-exclamation-triangle',
      acceptLabel: 'Sí, quitar',
      rejectLabel: 'Cancelar',
      acceptButtonStyleClass: 'p-button-danger p-button-sm',
      rejectButtonStyleClass: 'p-button-text p-button-sm',
      accept: () => {
        this.api
          .quitarDePuesto(a.position_code, r.key)
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe({
            next: () => {
              this.cargar();
              this.recargarAsignados(r.key);
            },
            error: (e) => this.msg.set(this.mensajeDe(e)),
          });
      },
    });
  }

  private mensajeDe(e: unknown): string {
    const err = e as { error?: { message?: string | string[] } };
    const m = err?.error?.message;
    if (Array.isArray(m)) return m.join(' · ');
    return m ?? 'No se pudo guardar. Nada cambió.';
  }
}
