import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { FormBuilder, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { CardModule } from 'primeng/card';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { TextareaModule } from 'primeng/textarea';
import { InputNumberModule } from 'primeng/inputnumber';
import { ToggleSwitchModule } from 'primeng/toggleswitch';
import { IconFieldModule } from 'primeng/iconfield';
import { InputIconModule } from 'primeng/inputicon';
import { SelectModule } from 'primeng/select';
import { ToastModule } from 'primeng/toast';
import { TooltipModule } from 'primeng/tooltip';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { MessageService, ConfirmationService } from 'primeng/api';
import { ComercialService, Customer, Store } from '../comercial.service';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import type {
  CasillaAntesDelCambio,
  CasillaPedida,
  FichaClienteMaestro,
  HallazgoCambioFicha,
  HallazgoEstadoCliente,
  ResultadoCambioFicha,
  ResumenDeCartera,
  VistaDelMaestro,
} from '@megadulces/contracts';
import { warehouseName } from '@megadulces/contracts';
import { LogisticaService, Route } from '../../logistica/logistica.service';
import { makeLazyLoad, makeDebouncedSearch } from '../../../shared/util';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { CustomerFormDialogComponent } from '../components/customer-form-dialog.component';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { Customer360PanelComponent } from '../../../shared/components/customer-360-panel/customer-360-panel.component';
import { CountUpDirective } from '../../../shared/directives/count-up.directive';
import { PageTabsComponent } from '../../../shared/components/page-tabs/page-tabs.component';
import { CUSTOMERS_TABS } from '../customers-tabs';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';

/**
 * `[ALC.7.14]` + **D26 (a)** — una fila de esta pantalla es una **clave del maestro**, no una ficha
 * de la Suite. Trae lo que la ficha guarda cuando existe (1,539 de 3,177) y, cuando no, sólo lo que
 * Kepler sabe: por eso `id` puede venir vacío y editar o dar acceso al portal se apagan ahí.
 */
type FilaMaestro = Customer & {
  clave: string;
  bases: number;
  sucursalesTexto: string;
  nombres_distintos: number;
  fichas_en_la_suite: number;
  estadoLibro: 'activo' | 'baja';
  motivoLibro: string | null;
};


/**
 * Una clave del maestro, en la forma que la tabla ya sabe pintar. Lo que la Suite no tiene se deja
 * en `undefined` —no en cero ni en cadena vacía— para que la celda muestre «—» y no un dato falso.
 */
function aFila(m: FichaClienteMaestro): FilaMaestro {
  const s = m.suite;
  return {
    id: s?.id ?? '',
    clave: m.clave,
    code: s?.code ?? m.clave,
    name: s?.nombre ?? m.nombre ?? m.clave,
    rfc: m.rfc ?? undefined,
    email: s?.email ?? undefined,
    phone: s?.telefono ?? m.telefono ?? undefined,
    sales_route: s?.ruta ?? undefined,
    route_id: s?.route_id ?? undefined,
    store_id: s?.store_id ?? undefined,
    credit_limit: s?.credito_mxn ?? undefined,
    payment_terms_days: s?.dias_plazo ?? undefined,
    active: s ? s.activa : undefined,
    portal_username: s?.portal_usuario ?? undefined,
    bases: m.bases,
    sucursalesTexto: m.sucursales.map((b) => warehouseName(b)).join(', '),
    nombres_distintos: m.nombres_distintos,
    fichas_en_la_suite: m.fichas_en_la_suite,
    estadoLibro: m.estado,
    motivoLibro: m.motivo,
  };
}

@Component({
  selector: 'app-comercial-customers',
  standalone: true,
  imports: [
    CommonModule,
    RouterLink,
    FormsModule,
    ReactiveFormsModule,
    ButtonModule,
    CardModule,
    TableModule,
    TagModule,
    DialogModule,
    InputTextModule,
    SucursalPipe,

    TextareaModule,
    InputNumberModule,
    ToggleSwitchModule,
    IconFieldModule,
    InputIconModule,
    SelectModule,
    ToastModule,
    TooltipModule,
    ConfirmDialogModule,
    CustomerFormDialogComponent,
    SidePeekComponent,
    Customer360PanelComponent,
    CountUpDirective,
    PageTabsComponent,
  ],
  providers: [MessageService, ConfirmationService],
  template: `
    <div class="surf-page cu">
      <p-toast></p-toast>
      <p-confirmdialog></p-confirmdialog>
      <app-page-tabs [tabs]="customerTabs" />
    
      <!-- PAGE HEAD edge-to-edge -->
      <header class="surf-page-head">
        <div class="surf-page-head-text">
          <h1>Clientes B2B</h1>
          <p class="surf-page-sub">
            <b>{{ total() }}</b> cliente{{ total() === 1 ? '' : 's' }} registrado{{ total() === 1 ? '' : 's' }}
          </p>
        </div>
        <div class="cu-head-actions">
          <button pButton [text]="true" severity="secondary" size="small" (click)="load()" [loading]="loading()" pTooltip="Refrescar"><span class="p-button-icon p-button-icon-left pi pi-refresh" aria-hidden="true"></span></button>
          @if (puedeGestionar()) {
            <button pButton size="small" severity="contrast" (click)="openCreate()"><span class="p-button-icon p-button-icon-left pi pi-plus" aria-hidden="true"></span><span class="p-button-label">Nuevo cliente</span></button>
          }
        </div>
      </header>
    
      <!-- [AUD-UI.10] KPI STRIP — lo cuenta el SERVIDOR sobre TODAS las fichas, no sobre una página -->
      @if (resumenCargando()) {
        <div class="sheet cols-12">
          <article class="cell cell-span-12 is-flush">
            <span class="cell-sub">Contando la cartera…</span>
          </article>
        </div>
      } @else if (resumenNoCargo()) {
        <div class="sheet cols-12">
          <article class="cell cell-span-12 is-flush">
            <span class="cell-sub cu-cifra-sin">{{ resumenNoCargo() }} Las cifras de arriba no se pueden mostrar.</span>
          </article>
        </div>
      } @else if (resumen(); as r) {
        <div class="sheet cols-12">
          <article class="cell cell-span-3">
            <span class="cell-icon" aria-hidden="true"><i class="pi pi-users"></i></span>
            <span class="cell-label">Activos</span>
            <span class="cell-value is-headline" [appCountUp]="r.activas" countUpFormat="int"></span>
            <span class="cell-sub">de {{ r.fichas }} fichas · altas por día, 30 días</span>
            @if (newBars(); as b) {
              <div class="cu-minibars" aria-hidden="true">
                <svg [attr.viewBox]="'0 0 ' + b.W + ' ' + b.H" preserveAspectRatio="none">
                  @for (rect of b.rects; track rect) {
                    <rect [attr.x]="rect.x" [attr.y]="rect.y" [attr.width]="rect.w" [attr.height]="rect.h"></rect>
                  }
                </svg>
              </div>
            }
          </article>
          <article class="cell cell-span-3">
            <span class="cell-icon" aria-hidden="true"><i class="pi pi-directions"></i></span>
            <span class="cell-label">Con ruta</span>
            <span class="cell-value" [appCountUp]="r.con_ruta.valor" countUpFormat="int"></span>
            <span class="cell-sub">de {{ r.con_ruta.de }} activos, con reparto</span>
            @if (routeRatio(); as pct) {
              <div class="cu-ratio" [attr.aria-label]="pct + '% de los activos tiene ruta'">
                <div class="cu-ratio-track"><div class="cu-ratio-fill" [style.width.%]="pct"></div></div>
                <span class="cu-ratio-pct">{{ pct }}%</span>
              </div>
            }
          </article>
          <article class="cell cell-span-3">
            <span class="cell-icon" aria-hidden="true"><i class="pi pi-map-marker"></i></span>
            <span class="cell-label">Tienda enlazada</span>
            <span class="cell-value" [appCountUp]="r.con_tienda.valor" countUpFormat="int"></span>
            <span class="cell-sub">de {{ r.con_tienda.de }} activos, visibles en Trade</span>
            @if (storeRatio(); as pct) {
              <div class="cu-ratio" [attr.aria-label]="pct + '% de los activos tiene tienda'">
                <div class="cu-ratio-track"><div class="cu-ratio-fill" [style.width.%]="pct"></div></div>
                <span class="cu-ratio-pct">{{ pct }}%</span>
              </div>
            }
          </article>
          <article class="cell cell-span-3">
            <span class="cell-icon" aria-hidden="true"><i class="pi pi-wallet"></i></span>
            <span class="cell-label">Crédito asignado</span>
            <!-- Un monto con el que se decide no se anima: un valor intermedio es un monto que no existe. -->
            <span class="cell-value">{{ r.credito_asignado | currency:r.credito_moneda:'symbol-narrow':'1.0-0' }}</span>
            <span class="cell-sub">suma de límites de {{ r.activas }} activos, sin impuestos</span>
          </article>
        </div>
      }
    
      <!-- FILTERS toolbar densa -->
      <div class="sheet cols-12">
        <article class="cell cell-span-12 is-flush cu-filters-cell">
          <div class="cu-toolbar">
            <!-- Search -->
            <div class="cu-search">
              <i class="pi pi-search cu-search-icon" aria-hidden="true"></i>
              <input
                type="search"
                [value]="searchTerm()"
                (input)="onSearchChange($any($event.target).value)"
                placeholder="Buscar por nombre, código, RFC o email…"
                inputmode="search"
                enterkeyhint="search"
                autocomplete="off"
                autocapitalize="none"
                spellcheck="false"
                aria-label="Buscar clientes"
                />
                @if (searchTerm()) {
                  <button
                    type="button"
                    class="cu-search-clear"
                    (click)="clearSearch()"
                    aria-label="Limpiar búsqueda"
                    >
                    <i class="pi pi-times" aria-hidden="true"></i>
                  </button>
                }
              </div>
    
              <!-- Spacer -->
              <div class="cu-toolbar-spacer"></div>
    
              <!--
                [AUD-UI.12] Cada vista es un trabajo, no un adorno: sin ellas, las claves que no
                cuadran sólo se encontraban recorriendo 128 páginas de 25. El conteo va en el botón
                para que se vea cuánto hay detrás ANTES de entrar.
              -->
              <div class="cu-segment" role="group" aria-label="Qué claves se muestran">
                @for (v of vistas; track v.valor) {
                  <button
                    type="button"
                    class="cu-seg-btn"
                    [class.active]="vista() === v.valor"
                    [attr.aria-pressed]="vista() === v.valor"
                    (click)="setVista(v.valor)"
                  >{{ v.etiqueta }}
                    @if (conteos(); as c) {
                      <span class="cu-seg-n comm-num">{{ c[v.valor] | number }}</span>
                    }
                  </button>
                }
              </div>
            </div>

            <!--
              [AUD-UI.12] El filtro mira nombre y RFC, que es lo que el maestro sabe decir de una
              clave. La divergencia completa (teléfono, dirección, correo, CP) vive en su bandeja, y
              es MÁS: decirlo acá evita leer 243 como si fueran todas.
            -->
            @if (vista() === 'no_coinciden') {
              <p class="cu-aclara">
                Esto mira el nombre y el RFC.
                <a routerLink="/comercial/fichas-que-no-coinciden">Ver todas las diferencias</a>,
                incluidas teléfono, dirección, correo y código postal.
              </p>
            }
          </article>
        </div>
    
        <!-- TABLA flush -->
        <div class="sheet cols-12">
          <article class="cell cell-span-12 is-flush dt-scope">
            <p-table
              [value]="rows()"
              [loading]="loading()"
              [lazy]="true"
              [paginator]="true"
              [rows]="pageSize()"
              [totalRecords]="total()"
              [first]="(page() - 1) * pageSize()"
              [rowsPerPageOptions]="[25, 50, 100, 200]"
              (onLazyLoad)="onLazyLoad($event)"
             
              class="dt-stack"
              styleClass="p-datatable-sm surf-table surf-table--sticky surf-table--frozen-first"
              >
              <ng-template #header>
                <tr>
                  <th scope="col">Código</th>
                  <th scope="col">Cliente</th>
                  <th scope="col">Tienda enlazada</th>
                  <th scope="col">Ruta</th>
                  <th scope="col" class="comm-num">Crédito</th>
                  <th scope="col">En Kepler</th>
                  <th scope="col">Estado</th>
                  <th scope="col"><span class="sr-only">Acciones</span></th>
                </tr>
              </ng-template>
              <ng-template #body let-c>
                <tr (click)="abrir360(c)" (keydown.enter)="abrir360(c)" (keydown.space)="abrir360(c, $event)"
                  [attr.tabindex]="puedeVer360() ? 0 : null" [attr.role]="puedeVer360() ? 'button' : null"
                  [attr.aria-label]="puedeVer360() ? 'Ver 360° de ' + c.name : null"
                  [class.comm-row-clickable]="puedeVer360()">
                  <td class="dt-id" data-label="Código" role="cell"><code class="comm-code">{{ c.code }}</code></td>
                  <td data-label="Cliente" role="cell">
                    <div class="comm-cell-strong">{{ c.name }}</div>
                    <div class="cu-cell-meta">
                      @if (c.legal_name) {
                        <span>{{ c.legal_name }}</span>
                      }
                      @if (c.rfc) {
                        <span><i class="pi pi-id-card" aria-hidden="true"></i>{{ c.rfc }}</span>
                      }
                      @if (c.email) {
                        <span><i class="pi pi-envelope" aria-hidden="true"></i>{{ c.email }}</span>
                      }
                      @if (c.phone) {
                        <span><i class="pi pi-phone" aria-hidden="true"></i>{{ c.phone }}</span>
                      }
                      @if (c.whatsapp) {
                        <span><i class="pi pi-whatsapp" aria-hidden="true"></i>{{ c.whatsapp }}</span>
                      }
                      @if (c.portal_username) {
                        <span class="cu-portal-chip" pTooltip="Acceso al Portal B2B"><i class="pi pi-key" aria-hidden="true"></i>{{ c.portal_username }}</span>
                      }
                    </div>
                  </td>
                  <td class="cu-link-cell" data-label="Tienda enlazada" role="cell">
                    @if (c.store_id) {
                      <span class="cu-store-chip" pTooltip="Vínculo 1:1 fijado al alta de la tienda">
                        <i class="pi pi-map-marker" aria-hidden="true"></i>
                        <span>{{ storeName(c.store_id) }}</span>
                      </span>
                    }
                    @if (!c.store_id) {
                      <span class="comm-muted is-small">—</span>
                    }
                  </td>
                  <td class="cu-link-cell" data-label="Ruta" role="cell">
                    @if (c.sales_route) {
                      <span class="cu-store-chip">
                        <i class="pi pi-directions" aria-hidden="true"></i>
                        <span>{{ c.sales_route }}</span>
                      </span>
                    }
                    @if (!c.sales_route) {
                      <span class="comm-muted is-small">—</span>
                    }
                  </td>
                  <td class="comm-num dt-num" data-label="Crédito" role="cell">
                    <div class="comm-cell-strong">{{ c.credit_limit || 0 | currency:'MXN':'symbol-narrow':'1.0-2' }}</div>
                    <div class="comm-muted is-small">{{ c.payment_terms_days ?? 0 }}d pago</div>
                  </td>
                  <td class="cu-link-cell" data-label="En Kepler" role="cell">
                    @if (c.bases > 0) {
                      <span class="cu-store-chip" [pTooltip]="c.sucursalesTexto">
                        <i class="pi pi-building" aria-hidden="true"></i>
                        <span>{{ c.bases }} de 9</span>
                      </span>
                    } @else {
                      <span class="comm-muted is-small">Sin ficha en Kepler</span>
                    }
                    @if (c.nombres_distintos > 1) {
                      <div class="comm-muted is-small">Se llama distinto según la sucursal</div>
                    }
                  </td>
                  <td data-label="Estado" role="cell">
                    <span class="cu-status" [class.is-on]="c.estadoLibro === 'activo'">
                      <span class="cu-status-dot" aria-hidden="true"></span>
                      {{ c.estadoLibro === 'activo' ? 'Activo' : 'Dado de baja' }}
                    </span>
                    @if (c.motivoLibro) {
                      <div class="comm-muted is-small">{{ c.motivoLibro }}</div>
                    }
                    @if (!c.id) {
                      <div class="comm-muted is-small">Sólo en Kepler</div>
                    }
                    @if (c.fichas_en_la_suite > 1) {
                      <div class="comm-muted is-small">{{ c.fichas_en_la_suite }} fichas con esta clave</div>
                    }
                  </td>
                  <td class="comm-actions dt-actions" data-label="Acciones" role="cell" (click)="$event.stopPropagation()">
                    @if (puedeGestionar()) {
                      <button pButton size="small" severity="secondary" [text]="true" [disabled]="!c.id" (click)="openEdit(c)" [pTooltip]="c.id ? 'Editar' : 'Esta clave sólo vive en Kepler: no hay ficha que editar'"><span class="p-button-icon p-button-icon-left pi pi-pencil" aria-hidden="true"></span></button>
                      @if (c.id && c.active !== false) {
                        @if (c.portal_username) {
                          <button pButton size="small" severity="secondary" [text]="true" [disabled]="creatingAccessId() === c.id" (click)="resetPortalAccess(c)" [pTooltip]="'Resetear contraseña de ' + c.portal_username"><span class="p-button-icon p-button-icon-left pi pi-refresh" aria-hidden="true"></span></button>
                        } @else {
                          <button pButton size="small" severity="secondary" [text]="true" [disabled]="creatingAccessId() === c.id" (click)="createPortalAccess(c)" pTooltip="Crear acceso Portal B2B"><span class="p-button-icon p-button-icon-left pi pi-key" aria-hidden="true"></span></button>
                        }
                      }
                    }
                    @if (puedeCorregir()) {
                      <button pButton size="small" severity="secondary" [text]="true" (click)="pedirCorregir(c)" pTooltip="Corregir ficha"><span class="p-button-icon pi pi-id-card"></span></button>
                    }
                    @if (puedeDarDeBaja()) {
                      @if (c.estadoLibro === 'activo') {
                        <button pButton size="small" severity="secondary" [text]="true" (click)="pedirBaja(c)" pTooltip="Dar de baja"><span class="p-button-icon p-button-icon-left pi pi-ban" aria-hidden="true"></span></button>
                      } @else {
                        <button pButton size="small" severity="secondary" [text]="true" (click)="pedirReactivacion(c)" pTooltip="Reactivar"><span class="p-button-icon p-button-icon-left pi pi-undo" aria-hidden="true"></span></button>
                      }
                    }
                    @if (!puedeAlgunaAccion()) {
                      <span class="comm-muted is-small">Sólo lectura</span>
                    }
                  </td>
                </tr>
              </ng-template>
              <ng-template #emptymessage>
                <tr>
                  <td colspan="8" class="comm-empty-cell">
                    <div class="comm-empty">
                      <div class="comm-empty-icon"><i class="pi pi-users" aria-hidden="true"></i></div>
                      <h3>Sin clientes</h3>
                      <p>{{ searchTerm() ? 'No encontramos clientes con esa búsqueda.' : 'Aún no hay clientes registrados.' }}</p>
                      @if (searchTerm()) {
                        <button type="button" pButton severity="secondary" [outlined]="true" size="small" (click)="clearSearch()"><span class="p-button-icon p-button-icon-left pi pi-refresh" aria-hidden="true"></span><span class="p-button-label">Limpiar búsqueda</span></button>
                      }
                    </div>
                  </td>
                </tr>
              </ng-template>
            </p-table>
          </article>
        </div>
      </div>
    
      <app-customer-form-dialog
        [visible]="dialogVisible"
        (visibleChange)="dialogVisible = $event"
        [form]="form"
        [editing]="editing()"
        [saving]="saving()"
        [routes]="routes()"
        [editingStoreName]="editingStoreName()"
        (save)="save()"
        (cancel)="closeDialog()"
      ></app-customer-form-dialog>
    
      <!-- J.6.3: dialog que muestra password temporal UNA SOLA VEZ -->
      <p-dialog
        [(visible)]="accessDialogVisible"
        [modal]="true"
        [closable]="true"
        [draggable]="false"
        [style]="{ width: '460px' }"
        [header]="accessMode() === 'reset' ? 'Contraseña Portal B2B reseteada' : 'Acceso Portal B2B creado'"
        (onHide)="onCloseAccessDialog()"
        >
        @if (lastAccess(); as a) {
          <div class="access-result">
            <div class="warn-banner">
              <i class="pi pi-exclamation-triangle"></i>
              <span><strong>Cópialo ahora.</strong> El password no se mostrará otra vez.</span>
            </div>
            <div class="access-field">
              <label>Usuario</label>
              <div class="access-value">
                <code class="comm-code">{{ a.username }}</code>
                <button pButton size="small" severity="secondary" [text]="true" (click)="copyToClipboard(a.username, 'Usuario copiado')"><span class="p-button-icon p-button-icon-left pi pi-copy" aria-hidden="true"></span></button>
              </div>
            </div>
            <div class="access-field">
              <label>Password temporal</label>
              <div class="access-value">
                <code class="comm-code pwd">{{ a.temporary_password }}</code>
                <button pButton size="small" severity="secondary" [text]="true" (click)="copyToClipboard(a.temporary_password, 'Password copiado')"><span class="p-button-icon p-button-icon-left pi pi-copy" aria-hidden="true"></span></button>
              </div>
            </div>
            <p class="comm-muted is-small">
              El cliente entra al Portal B2B con tenant_slug <code class="comm-code">mega_dulces</code>.
              Cuando se loguee, debería cambiar el password desde su perfil.
            </p>
          </div>
        }
        <ng-template #footer>
          <button pButton (click)="accessDialogVisible = false"><span class="p-button-icon p-button-icon-left pi pi-check" aria-hidden="true"></span><span class="p-button-label">Cerrar</span></button>
        </ng-template>
      </p-dialog>
    
      <!-- Side-peek: drill-down 360° del cliente (DESIGN.md regla #8) -->
      <app-side-peek
        [open]="peekOpen()"
        (openChange)="peekOpen.set($event)"
        [title]="peekRow()?.name || 'Cliente'"
        [subtitle]="peekRow()?.code || null"
        >
        <app-customer-360-panel [customerId]="peekRow()?.id || null" />
      </app-side-peek>

      <!-- [ALC.7.13] + D26 (a) · El acto de baja y su reversa. El motivo es obligatorio: el libro
           rechaza una fila sin él, así que se pide aquí en vez de dejar que el servidor lo niegue. -->
      <p-dialog
        [(visible)]="bajaVisible"
        [modal]="true"
        [draggable]="false"
        [style]="{ width: '34rem' }"
        [header]="bajaAccion() === 'baja' ? 'Dar de baja' : 'Reactivar'"
      >
        @if (bajaFila(); as f) {
          <div class="cu-baja">
            <p class="cu-baja-quien"><b>{{ f.name }}</b> · clave {{ f.clave }}</p>
            @if (bajaAccion() === 'baja') {
              <p class="cu-baja-alcance">
                En Kepler el cliente <b>sigue pudiendo comprar</b>. Esta baja asienta el acto en la
                Suite y apaga su ficha y su acceso al portal.
              </p>
            } @else {
              <p class="cu-baja-alcance">
                Devuelve la ficha. <b>No</b> reabre el acceso al portal: esa llave se da aparte.
              </p>
            }

            <label class="cu-baja-label" for="cu-motivo">Motivo</label>
            <textarea
              pTextarea
              id="cu-motivo"
              rows="3"
              [(ngModel)]="motivo"
              [disabled]="bajaEnCurso()"
              placeholder="Por qué, en una línea"
            ></textarea>

            @if (bajaAvisos().length) {
              <ul class="cu-baja-avisos">
                @for (a of bajaAvisos(); track a.campo) {
                  <li [class.es-bloqueo]="a.gravedad === 'bloquea'">{{ a.mensaje }}</li>
                }
              </ul>
            }
          </div>
        }
        <ng-template #footer>
          <button pButton severity="secondary" [text]="true" (click)="bajaVisible = false" [disabled]="bajaEnCurso()">Cancelar</button>
          <button
            pButton
            [severity]="bajaAccion() === 'baja' ? 'danger' : 'primary'"
            [disabled]="bajaEnCurso() || bajaBloqueada()"
            (click)="confirmarCambioEstado()"
          >{{ etiquetaConfirmar() }}</button>
        </ng-template>
      </p-dialog>

      <!-- [ALC.7.2] Corregir la identidad de una ficha. Regla 8: se corrige en la misma pantalla. -->
      <p-dialog
        [(visible)]="corregirVisible"
        [modal]="true"
        [draggable]="false"
        [style]="{ width: '40rem' }"
        header="Corregir ficha"
      >
        @if (corregirFila(); as f) {
          <div class="cu-fix">
            <p class="cu-fix-quien"><b>{{ f.name }}</b> · clave {{ f.clave }}</p>

            @if (corregirCargando()) {
              <p class="cu-fix-nota">Cargando lo que dice cada sucursal…</p>
            } @else if (corregirNoCargo()) {
              <p class="cu-fix-nota es-bloqueo">{{ corregirNoCargo() }}</p>
            } @else if (!casillas().length || !casillas()[0].sucursales.length) {
              <p class="cu-fix-nota">Esta clave no está en ninguna sucursal, así que no hay ficha que corregir.</p>
            } @else {
              <p class="cu-fix-alcance">
                Está en {{ sucursalesDeLaFicha() }}.
                @if (casillasQueDiscrepan().length === 1) {
                  <b>1 dato</b> dice cosas distintas según la sucursal: elige cuál queda.
                } @else if (casillasQueDiscrepan().length) {
                  <b>{{ casillasQueDiscrepan().length }} datos</b> dicen cosas distintas según la
                  sucursal: elige cuál queda en cada uno.
                }
              </p>

              <div class="cu-fix-campos">
                @for (c of casillasOrdenadas(); track c.campo) {
                  <div class="cu-fix-campo" [class.es-distinta]="c.divergente">
                    <label class="cu-fix-label" [for]="'cu-f-' + c.campo">{{ c.rotulo }}</label>
                    <input
                      pInputText
                      [id]="'cu-f-' + c.campo"
                      [ngModel]="valorDe(c.campo)"
                      (ngModelChange)="ponerValor(c.campo, $any($event))"
                      [ngModelOptions]="{ standalone: true }"
                      [disabled]="corrigiendo()"
                      [attr.inputmode]="tecladoDe(c.campo)"
                      [attr.autocomplete]="'off'"
                    />
                    @if (c.divergente) {
                      <button
                        pButton
                        size="small"
                        severity="secondary"
                        [text]="true"
                        type="button"
                        (click)="verDesglose(c.campo)"
                      >{{ desgloseAbierto().includes(c.campo) ? 'Ocultar' : queDicenLasDemas(c) }}</button>
                      @if (desgloseAbierto().includes(c.campo)) {
                        <ul class="cu-fix-desglose">
                          @for (s of c.sucursales; track s.branch) {
                            <li>
                              <span>{{ s.branch | sucursal }}</span>
                              <button
                                type="button"
                                class="cu-fix-elige"
                                [class.es-elegido]="valorDe(c.campo) === (s.valor || '')"
                                [attr.aria-pressed]="valorDe(c.campo) === (s.valor || '')"
                                [attr.aria-label]="'Dejar lo que dice ' + (s.branch | sucursal) + ': ' + (s.valor || 'sin dato')"
                                [disabled]="corrigiendo() || !s.valor"
                                (click)="ponerValor(c.campo, s.valor || '')"
                              >{{ s.valor || 'Sin dato' }}</button>
                            </li>
                          }
                        </ul>
                      }
                    }
                    @for (h of avisosDe(c.campo); track h.mensaje) {
                      <p class="cu-fix-nota" [class.es-bloqueo]="h.gravedad === 'bloquea'">{{ h.mensaje }}</p>
                    }
                  </div>
                }
              </div>

              <label class="cu-fix-label" for="cu-fix-motivo">Motivo</label>
              <textarea
                pTextarea
                id="cu-fix-motivo"
                rows="2"
                [(ngModel)]="motivoFix"
                (ngModelChange)="alTocarMotivo()"
                [ngModelOptions]="{ standalone: true }"
                [disabled]="corrigiendo()"
                placeholder="Por qué, en una línea"
              ></textarea>

              @if (avisosSinCampo().length) {
                <ul class="cu-baja-avisos">
                  @for (a of avisosSinCampo(); track a.mensaje) {
                    <li [class.es-bloqueo]="a.gravedad === 'bloquea'">{{ a.mensaje }}</li>
                  }
                </ul>
              }

              <p class="cu-fix-nota">
                Esto deja anotada la corrección. En Kepler la ficha sigue diciendo lo de antes:
                corrígela ahí también.
              </p>
            }
          </div>
        }
        <ng-template #footer>
          <button pButton severity="secondary" [text]="true" (click)="corregirVisible = false" [disabled]="corrigiendo()">Cancelar</button>
          <button
            pButton
            [disabled]="corrigiendo() || corregirCargando() || !hayQueCorregir() || corregirBloqueado()"
            (click)="confirmarCorreccion()"
          >{{ etiquetaCorregir() }}</button>
        </ng-template>
      </p-dialog>
    `,
  styles: [`
    :host { display:block; }

    /* [ALC.7.2] Corregir ficha. Lo que discrepa pesa mas; lo demas es neutro (regla 9). */
    .cu-fix { display:flex; flex-direction:column; gap: var(--sp-3); }
    .cu-fix-quien { margin:0; font-size: var(--fs-sm); color: var(--c-text-1); }
    .cu-fix-alcance { margin:0; font-size: var(--fs-xs); color: var(--c-text-2); }
    .cu-fix-nota { margin:0; font-size: var(--fs-xs); color: var(--c-text-3); }
    .cu-fix-nota.es-bloqueo { color: var(--bad-fg); }
    .cu-fix-campos { display:grid; grid-template-columns: 1fr 1fr; gap: var(--sp-3); }
    .cu-fix-campo { display:flex; flex-direction:column; gap: var(--sp-1); min-width:0; }
    .cu-fix-campo input { width:100%; }
    /* La casilla que discrepa se marca con un borde, no con color de fondo. */
    .cu-fix-campo.es-distinta {
      border-left: 2px solid var(--c-warn);
      padding-left: var(--sp-2);
      margin-left: calc(var(--sp-2) * -1);
    }
    .cu-fix-label { font-size: var(--fs-micro); color: var(--c-text-2); font-weight: var(--fw-medium); }
    .cu-fix-desglose {
      list-style:none; margin: var(--sp-1) 0 0; padding: var(--sp-2);
      background: var(--c-surface-2); border-radius: var(--r-sm);
      display:flex; flex-direction:column; gap: var(--sp-1);
    }
    .cu-fix-desglose li {
      display:flex; justify-content:space-between; gap: var(--sp-2);
      font-size: var(--fs-micro); color: var(--c-text-2);
    }
    /* Cada valor del desglose se elige: no hay voto, elige la persona. */
    .cu-fix-elige {
      background:none; border:1px solid transparent; border-radius: var(--r-sm);
      padding: var(--sp-1) var(--sp-2); cursor:pointer; text-align:right;
      color: var(--c-text-1); font: inherit; font-weight: var(--fw-medium);
      min-height: 2rem;
    }
    .cu-fix-elige:hover:not(:disabled) { background: var(--overlay-hover); }
    .cu-fix-elige:disabled { cursor:default; color: var(--c-text-3); font-weight: var(--fw-regular); }
    .cu-fix-elige.es-elegido { border-color: var(--action); background: var(--overlay-selected); }
    /* En telefono, una sola columna: nada se corta ni se desplaza (regla 11, M.4). */
    @media (max-width: 40rem) {
      .cu-fix-campos { grid-template-columns: 1fr; }
    }

    /* [AUD-UI.10] Cuando no se pudo contar, se dice: pintar ceros afirmaria una cartera vacia. */
    .cu-cifra-sin { color: var(--bad-fg); }
    .cu-head-actions { display:flex; gap:.5rem; align-items:center; }

    /* ── [ALC.7.13] el diálogo del acto ── */
    .cu-baja { display: flex; flex-direction: column; gap: .5rem; }
    .cu-baja-quien { margin: 0; font-size: var(--fs-sm); color: var(--c-text-1); }
    .cu-baja-alcance { margin: 0; font-size: var(--fs-xs); color: var(--c-text-2); }
    .cu-baja-label { font-size: var(--fs-xs); font-weight: var(--fw-bold); color: var(--c-text-2); }
    .cu-baja textarea { width: 100%; resize: vertical; }
    .cu-baja-avisos { margin: .25rem 0 0; padding-left: 1.1rem; font-size: var(--fs-xs); color: var(--c-text-2); }
    .cu-baja-avisos li.es-bloqueo { color: var(--bad-fg); font-weight: var(--fw-bold); }
    .surf-page-sub b { font-weight: var(--fw-bold); color: var(--c-text-1); }

    /* ── FILTERS TOOLBAR — densa, 32px alturas alineadas ── */
    .cu-filters-cell { display: flex; flex-direction: column; }
    .cu-toolbar {
      display: flex;
      align-items: center;
      gap: .5rem;
      padding: .625rem .875rem;
      flex-wrap: wrap;
    }
    .cu-toolbar-spacer { flex: 1; min-width: 0; }

    .cu-search {
      display: inline-flex;
      align-items: center;
      height: 32px;
      width: 320px;
      max-width: 100%;
      flex: 1;
      min-width: 220px;
      background: var(--c-surface-1);
      border: 1px solid var(--c-divider);
      border-radius: 8px;
      padding: 0 .5rem;
      gap: .35rem;
      transition: border-color 120ms var(--ease-standard);
    }
    .cu-search:focus-within {
      border-color: var(--action);
      box-shadow: 0 0 0 3px var(--action-ring);
    }
    .cu-search-icon { color: var(--c-text-3); font-size: var(--fs-sm); flex-shrink: 0; }
    .cu-search input {
      flex: 1;
      border: none !important;
      background: transparent;
      outline: none !important;
      box-shadow: none !important;
      font-size: var(--fs-sm);
      color: var(--c-text-1);
      min-width: 0;
      padding: 0;
      height: 28px;
    }
      .cu-search input:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
    .cu-search input::placeholder { color: var(--c-text-3); }
    .cu-search-clear {
      background: transparent;
      border: none;
      width: 22px;
      height: 22px;
      border-radius: 4px;
      color: var(--c-text-3);
      cursor: pointer;
      display: grid;
      place-items: center;
      flex-shrink: 0;
      font-size: var(--fs-xs);
    }
    .cu-search-clear:hover { color: var(--c-text-1); background: var(--c-surface-2); }

    .cu-segment {
      display: inline-flex;
      align-items: stretch;
      height: 32px;
      background: var(--c-surface-2);
      border: 1px solid var(--c-divider);
      border-radius: 8px;
      padding: 2px;
      gap: 2px;
    }
    .cu-seg-btn {
      background: transparent;
      border: none;
      padding: 0 .75rem;
      font-size: var(--fs-xs);
      font-weight: var(--fw-medium);
      color: var(--c-text-2);
      cursor: pointer;
      border-radius: 6px;
      transition: all 100ms var(--ease-standard);
      white-space: nowrap;
    }
    .cu-seg-btn:hover { color: var(--c-text-1); }
    /* [AUD-UI.12] El conteo es terciario: acompaña a la etiqueta, no compite con ella. */
    .cu-seg-n {
      margin-left: .375rem;
      color: var(--c-text-3);
      font-weight: var(--fw-regular);
      font-variant-numeric: tabular-nums;
    }
    .cu-seg-btn.active .cu-seg-n { color: inherit; opacity: .75; }
    .cu-aclara {
      margin: .5rem 0 0;
      font-size: var(--fs-xs);
      color: var(--c-text-2);
    }
    .cu-aclara a { color: var(--action); text-decoration: underline; }
    .cu-seg-btn.active {
      background: var(--c-surface-1);
      color: var(--c-text-1);
      box-shadow: 0 1px 2px rgba(0,0,0,.08);
      font-weight: var(--fw-bold);
    }

    /* ── Sub-meta debajo del nombre del cliente ── */
    .cu-cell-meta {
      display: flex;
      flex-wrap: wrap;
      gap: .75rem;
      margin-top: .15rem;
      font-size: var(--fs-xs);
      color: var(--c-text-3);
    }
    .cu-cell-meta span {
      display: inline-flex;
      align-items: center;
      gap: .3rem;
    }
    .cu-cell-meta i { font-size: var(--fs-nano); color: var(--c-text-3); }
    /* Username del Portal B2B: chip con leve acento para distinguir "tiene acceso". */
    .cu-portal-chip {
      font-family: var(--font-mono, monospace);
      color: var(--action, var(--c-text-1));
      font-weight: 600;
    }
    .cu-portal-chip i { color: var(--action, var(--c-text-3)) !important; }

    /* ── CHIP de tienda/ruta en la lista (solo lectura) ── */
    .cu-link-cell { min-width: 160px; }
    .cu-store-chip { display: inline-flex; align-items: center; gap: .35rem; font-size: var(--fs-sm); color: var(--c-text-1); }
    .cu-store-chip i { color: var(--c-text-3); font-size: var(--fs-xs); }

    /* ── MICRO-VIZ del KPI strip: cada card según su tipo de dato ──
       Activos = mini-barras (altas/día, serie real). Cobertura = barra de ratio. */
    .cu-minibars { margin-top: auto; padding-top: .75rem; width: 100%; height: 28px; }
    .cu-minibars svg { width: 100%; height: 100%; display: block; }
    .cu-minibars rect { fill: var(--c-text-3, var(--neutral-400)); }
    .cu-minibars rect:last-of-type { fill: var(--action); }

    .cu-ratio { display: flex; align-items: center; gap: .5rem; margin-top: auto; padding-top: .75rem; }
    .cu-ratio-track {
      flex: 1; height: 6px; border-radius: 999px;
      background: var(--c-surface-2); overflow: hidden;
    }
    .cu-ratio-fill {
      height: 100%; border-radius: 999px; background: var(--action);
      /* [DS.1] duracion al techo de DESIGN.md. La propiedad sigue siendo width: convertirla
         a scaleX pide tocar la plantilla, y queda declarado, no disimulado. */
      transition: width var(--dur-standard, 250ms) var(--ease-out, cubic-bezier(.23,1,.32,1));
    }
    .cu-ratio-pct {
      font-family: var(--font-mono); font-variant-numeric: tabular-nums;
      font-size: var(--fs-xs); font-weight: var(--fw-bold); color: var(--c-text-2);
      min-width: 34px; text-align: right;
    }
    @media (prefers-reduced-motion: reduce) { .cu-ratio-fill { transition: none; } }

    /* ── ESTADO dot + label (sin pill llena) ── */
    .cu-status {
      display: inline-flex;
      align-items: center;
      gap: .4rem;
      font-size: var(--fs-sm);
      color: var(--c-text-3);
    }
    .cu-status-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--c-text-3);
    }
    .cu-status.is-on { color: var(--c-text-1); }
    .cu-status.is-on .cu-status-dot { background: var(--c-ok); }

    /* ── DIALOG B2B access ── */
    .access-result { display: flex; flex-direction: column; gap: 1rem; }
    .warn-banner {
      display: flex;
      align-items: flex-start;
      gap: .5rem;
      background: var(--warn-soft-bg);
      color: var(--warn-soft-fg, var(--c-warn));
      padding: .6rem .8rem;
      border-radius: 8px;
      font-size: var(--fs-sm);
      border: 1px solid var(--warn-border, var(--c-divider));
    }
    .warn-banner i { margin-top: .15rem; }
    .access-field { display: flex; flex-direction: column; gap: .35rem; }
    .access-field label {
      font-size: var(--fs-micro);
      color: var(--c-text-2);
      text-transform: uppercase;
      letter-spacing: .06em;
      font-weight: var(--fw-bold);
    }
    .access-value {
      display: flex;
      align-items: center;
      gap: .5rem;
      background: var(--c-surface-2);
      padding: .4rem .65rem;
      border-radius: 8px;
      border: 1px solid var(--c-divider);
    }
    .access-value code {
      font-size: var(--fs-body);
      padding: 0;
      background: transparent;
      flex: 1;
    }
    .access-value code.pwd {
      font-family: var(--font-mono);
      font-weight: var(--fw-bold);
      letter-spacing: .05em;
      color: var(--c-accent-fg);
    }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ComercialCustomersComponent {
  readonly customerTabs = CUSTOMERS_TABS;
  private readonly api = inject(ComercialService);
  private readonly logistica = inject(LogisticaService);
  private readonly perms = inject(PermissionsService);
  private readonly fb = inject(FormBuilder);
  private readonly toast = inject(MessageService);
  private readonly confirm = inject(ConfirmationService);
  private readonly destroyRef = inject(DestroyRef);

  /**
   * `[AUD-UI.11]` — Una llave por ACTO, con el nombre del acto y no el de la llave.
   *
   * El controlador protege sus actos con cuatro llaves distintas y la pantalla pintaba
   * los siete botones sin consultar ninguna. Medido en prod el 2026-12-12 (tres vías,
   * sin `superadmin`): **82** personas entran aquí; de ellas **28** no pueden usar
   * **ninguno** de los cinco botones de fila —en una página de 25 son 125 botones que
   * devuelven 403— y **76** no pueden dar de baja ni corregir. Esconder lo que no se
   * puede ejercer es la ley 2 de interfaz; deshabilitarlo sin decir por qué es peor.
   *
   * ⛔ Esto NO reemplaza al permiso del servidor: es lo que evita prometer el acto.
   */
  readonly puedeGestionar = this.perms.has$(Permission.COMMERCIAL_CUSTOMERS_GESTIONAR);
  readonly puedeDarDeBaja = this.perms.has$(Permission.COMMERCIAL_CUSTOMERS_BAJA);
  readonly puedeCorregir = this.perms.has$(Permission.COMMERCIAL_CUSTOMERS_CORREGIR);
  /**
   * La FILA entera es clicable y lleva al 360°, que vive tras su propia llave: medido el
   * 2026-12-12, **66 de las 82** que entran aquí no la tienen y el guard las rebota. Sin
   * esto la fila es un botón que no lleva a ningún lado para cuatro de cada cinco.
   */
  readonly puedeVer360 = this.perms.has$(Permission.COMMERCIAL_CUSTOMERS360_VER);
  /** ¿Hay AL MENOS un acto de escritura a su alcance? Decide si la columna de acciones dice algo. */
  readonly puedeAlgunaAccion = computed(
    () => this.puedeGestionar() || this.puedeDarDeBaja() || this.puedeCorregir(),
  );

  readonly page = signal(1);
  readonly pageSize = signal(25);
  readonly searchTerm = signal('');

  // Listado principal (lectura reactiva): recarga solo al cambiar filtro/página.
  // D26 (a): la fuente es el MAESTRO (3,177 claves), no `commercial.customers` (1,539). El filtro
  // «Activos» pasa a significar «no dados de baja», que es lo que dice el libro de [ALC.7.13].
  private readonly listRes = rxResource({
    params: () => ({
      page: this.page(),
      pageSize: this.pageSize(),
      q: this.searchTerm() || undefined,
      vista: this.vista(),
    }),
    stream: ({ params }) => this.api.buscarEnMaestro(params),
  });
  readonly rows = computed<FilaMaestro[]>(() =>
    (this.listRes.value()?.items ?? []).map((m) => aFila(m)),
  );
  readonly total = computed(() => this.listRes.value()?.total ?? 0);
  /** `true` = la lista está cortada. Se dice, no se esconde. */
  readonly hayMas = computed(() => this.listRes.value()?.hay_mas === true);

  // ── [AUD-UI.12] Las cuatro vistas del maestro ────────────────────────────────────────
  /** Las etiquetas dicen qué contiene cada vista, no cómo se llama el predicado. */
  readonly vistas: ReadonlyArray<{ valor: VistaDelMaestro; etiqueta: string }> = [
    { valor: 'todas', etiqueta: 'Todas' },
    { valor: 'no_coinciden', etiqueta: 'No coinciden' },
    { valor: 'sin_ficha', etiqueta: 'Sin ficha' },
    { valor: 'bajas', etiqueta: 'Dadas de baja' },
  ];
  readonly vista = signal<VistaDelMaestro>('todas');
  /**
   * Los conteos los cuenta el SERVIDOR sobre el universo entero, no la página. `null` mientras no
   * contestó: un conteo en cero que en realidad no se midió sería dibujar un cero (ley 12).
   */
  readonly conteos = computed(() => this.listRes.value()?.conteos ?? null);
  readonly loading = computed(() => this.listRes.isLoading());

  // Side-peek: drill-down 360° (contenido en Customer360PanelComponent)
  readonly peekOpen = signal(false);
  readonly peekRow = signal<Customer | null>(null);

  readonly editing = signal<Customer | null>(null);
  readonly saving = signal(false);
  dialogVisible = false;
  readonly editingStoreName = computed(() => {
    const e = this.editing();
    return e?.store_id ? this.storeName(e.store_id) : null;
  });

  // J.6.3 — Portal B2B access
  readonly creatingAccessId = signal<string | null>(null);
  readonly lastAccess = signal<{ username: string; temporary_password: string; user_id: string } | null>(null);
  /** Modo del diálogo de revelado: acceso recién creado vs password reseteado. */
  readonly accessMode = signal<'created' | 'reset'>('created');
  accessDialogVisible = false;

  /** `[AUD-UI.10]` El resumen que cuenta el servidor sobre TODAS las fichas, con sus tres estados. */
  readonly resumen = signal<ResumenDeCartera | null>(null);
  readonly resumenCargando = signal(false);
  readonly resumenNoCargo = signal<string | null>(null);

  /** Altas de clientes/día (serie real) → mini-barras de la card "Activos". */
  readonly newSeries = signal<number[]>([]);
  readonly newBars = computed(() => this.bars(this.newSeries()));

  /**
   * El porcentaje sale de la cifra y de SU universo, los dos del servidor. `null` cuando no hay
   * sobre qué calcular: una barra en 0 % afirmaría que ninguna ficha tiene ruta.
   */
  readonly routeRatio = computed(() => {
    const r = this.resumen();
    return r && r.con_ruta.de > 0 ? Math.round((r.con_ruta.valor / r.con_ruta.de) * 100) : null;
  });
  readonly storeRatio = computed(() => {
    const r = this.resumen();
    return r && r.con_tienda.de > 0 ? Math.round((r.con_tienda.valor / r.con_tienda.de) * 100) : null;
  });

  /** Geometría de un mini-bar chart. viewBox 100×28, stretch. */
  private bars(values: number[]) {
    const n = values.length;
    if (n < 2) return null;
    const W = 100;
    const H = 28;
    const gap = 1.2;
    const max = Math.max(...values, 1);
    const barW = (W - gap * (n - 1)) / n;
    const rects = values.map((v, i) => {
      const h = max > 0 ? (v / max) * H : 0;
      return { x: i * (barW + gap), y: H - h, w: barW, h };
    });
    return { W, H, rects };
  }

  // Tiendas de Trade Marketing — cache compartido para dropdown + lookup en lista.
  // Se carga una sola vez al montar el componente; el endpoint /api/stores
  // devuelve todas las activas del tenant en una sola llamada.
  readonly stores = signal<Store[]>([]);
  private readonly storesById = new Map<string, Store>();

  // Rutas logísticas — cache compartido para dropdown + lookup inline.
  // Asignar la ruta al cliente hace que los pedidos nuevos hereden esa ruta
  // automáticamente (snapshot a commercial.orders.route_id).
  readonly routes = signal<Route[]>([]);
  private readonly routesById = new Map<string, Route>();

  form: FormGroup = this.fb.group({
    code: ['', [Validators.required, Validators.pattern(/^[A-Z0-9_-]{2,50}$/)]],
    name: ['', Validators.required],
    legal_name: [''],
    rfc: [''],
    // FE.5 — datos fiscales del receptor (habilitan la auto-factura nominativa).
    regimen_fiscal: [null],
    uso_cfdi: [null],
    billing_zip: ['', Validators.pattern(/^\d{5}$/)],
    email: ['', Validators.email],
    phone: [''],
    credit_limit: [0],
    payment_terms_days: [0],
    whatsapp: [''],
    route_id: [null],
    notes: [''],
  });

  constructor() {
    this.loadStores();
    this.loadRoutes();
    this.loadSummary();
    // El listado principal se auto-carga por el rxResource. Toast en error (= catch viejo).
    effect(() => {
      if (this.listRes.error()) {
        this.toast.add({ severity: 'error', summary: 'Error', detail: 'No se pudieron cargar clientes' });
      }
    });
  }

  /**
   * `[AUD-UI.10]` Las cifras las cuenta el SERVIDOR, sobre todas las fichas.
   *
   * ⛔ Antes se pedía `listCustomers({ pageSize: 9999 })` y se sumaba en el navegador. El listado
   * topa en 200 filas, así que la tira publicaba 200 de 2,050 fichas y un crédito de $20,000
   * donde la cartera suma $315,000 (medido en prod el 2026-12-12). Y el error se leía como cero.
   */
  private loadSummary(): void {
    this.resumenCargando.set(true);
    this.resumenNoCargo.set(null);
    this.api.resumenDeCartera().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => { this.resumen.set(r); this.resumenCargando.set(false); },
      error: (e) => {
        this.resumen.set(null);
        this.resumenCargando.set(false);
        // Lo que no se pudo medir se dice; pintar ceros sería afirmar una cartera vacía.
        this.resumenNoCargo.set(motivoHttp(e, 'No se pudieron contar los clientes.'));
      },
    });
    this.api.newCustomersDaily(30).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (rows) => this.newSeries.set((rows || []).map((r) => r.altas)),
      error: () => this.newSeries.set([]),
    });
  }

  fmtMoneyShort(n: number | undefined | null): string {
    if (n === null || n === undefined) return '—';
    const v = Number(n);
    if (Math.abs(v) >= 1e6) return '$' + (v / 1e6).toFixed(2) + 'M';
    if (Math.abs(v) >= 1e3) return '$' + (v / 1e3).toFixed(2) + 'K';
    return '$' + v.toFixed(0);
  }

  clearSearch(): void {
    this.searchTerm.set('');
    this.page.set(1);
  }

  setVista(v: VistaDelMaestro): void {
    if (this.vista() === v) return;
    this.vista.set(v);
    // Volver a la 1: quedarse en la página 7 de una vista que tiene 3 muestra una lista vacía que
    // parece «no hay nada» cuando sí lo hay.
    this.page.set(1);
  }

  private loadRoutes(): void {
    this.logistica.listRoutes({ active: true }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (list) => {
        const sorted = [...list].sort((a, b) => a.name.localeCompare(b.name, 'es'));
        this.routes.set(sorted);
        this.routesById.clear();
        for (const r of sorted) this.routesById.set(r.id, r);
      },
      error: () => this.routes.set([]),
    });
  }

  private loadStores(): void {
    this.api.listStores().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (list) => {
        const sorted = [...list].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
        this.stores.set(sorted);
        this.storesById.clear();
        for (const s of sorted) this.storesById.set(s.id, s);
      },
      error: () => {
        // No bloqueante: si no hay stores, el select queda vacío pero el form sigue funcional.
        this.stores.set([]);
      },
    });
  }

  storeName(id: string | null | undefined): string {
    if (!id) return '—';
    return this.storesById.get(id)?.nombre || 'Tienda no encontrada';
  }

  /** Fuerza recarga del listado (tras guardar/eliminar); filtros/página reaccionan solos. */
  load(): void {
    this.listRes.reload();
  }

  // El evento lazy solo actualiza page/pageSize (señales); el rxResource reacciona → no-op.
  readonly onLazyLoad = makeLazyLoad(this.page, this.pageSize, () => {});

  readonly onSearchChange = makeDebouncedSearch((v) => {
    this.searchTerm.set(v.trim());
    this.page.set(1);
  });

  /** Abre el side-peek con el 360° del cliente (clic en fila). */
  /**
   * `[AUD-UI.11]` — La fila lleva al 360°, que vive tras su propia llave. Sin este
   * guardia la fila es un botón que rebota a **66 de las 82** personas que entran aquí.
   * El `preventDefault` sólo se llama cuando de verdad se va a abrir: la barra
   * espaciadora tiene que seguir desplazando la página para quien no tiene la llave.
   */
  abrir360(c: Customer, ev?: Event): void {
    if (!this.puedeVer360()) return;
    ev?.preventDefault();
    this.openCustomer(c);
  }

  openCustomer(c: Customer): void {
    this.peekRow.set(c);
    this.peekOpen.set(true);
  }

  openCreate(): void {
    this.editing.set(null);
    this.form.reset({
      code: '', name: '', legal_name: '', rfc: '',
      regimen_fiscal: null, uso_cfdi: null, billing_zip: '',
      email: '', phone: '',
      credit_limit: 0, payment_terms_days: 0, whatsapp: '', route_id: null, notes: '',
    });
    this.form.get('code')?.enable();
    this.dialogVisible = true;
  }

  openEdit(c: Customer): void {
    this.editing.set(c);
    this.form.reset({
      code: c.code,
      name: c.name,
      legal_name: c.legal_name || '',
      rfc: c.rfc || '',
      regimen_fiscal: c.regimen_fiscal || null,
      uso_cfdi: c.uso_cfdi || null,
      billing_zip: c.billing_address?.zip || '',
      email: c.email || '',
      phone: c.phone || '',
      credit_limit: c.credit_limit || 0,
      payment_terms_days: c.payment_terms_days ?? 0,
      whatsapp: c.whatsapp || '',
      route_id: c.route_id || null,
      notes: c.notes || '',
    });
    this.form.get('code')?.disable();
    this.dialogVisible = true;
  }

  closeDialog(): void {
    this.dialogVisible = false;
  }

  save(): void {
    if (this.form.invalid) return;
    this.saving.set(true);
    const editing = this.editing();
    const { billing_zip, ...raw } = this.form.getRawValue();
    // El CP fiscal se persiste dentro del JSONB billing_address; mergeamos con el
    // domicilio existente para no pisar street/colonia/etc. si ya estaban capturados.
    const zip = (billing_zip || '').trim();
    const existingAddr = editing?.billing_address || undefined;
    const billing_address = zip
      ? { ...(existingAddr || {}), zip }
      : existingAddr;
    const payload = {
      ...raw,
      rfc: raw.rfc?.trim().toUpperCase() || undefined,
      regimen_fiscal: raw.regimen_fiscal || undefined,
      uso_cfdi: raw.uso_cfdi || undefined,
      email: raw.email?.trim().toLowerCase() || undefined,
      route_id: raw.route_id || null,
      ...(billing_address ? { billing_address } : {}),
    };
    const obs = editing
      ? this.api.updateCustomer(editing.id, payload)
      : this.api.createCustomer(payload);
    obs.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.saving.set(false);
        this.dialogVisible = false;
        this.toast.add({ severity: 'success', summary: editing ? 'Cliente actualizado' : 'Cliente creado' });
        this.load();
        this.loadSummary();
      },
      error: (err) => {
        this.saving.set(false);
        const detail = err?.error?.message || 'No se pudo guardar el cliente';
        this.toast.add({ severity: 'error', summary: 'Error', detail });
      },
    });
  }

  // ── [ALC.7.13] + D26 (a) · dar de baja y reactivar una CLAVE del maestro ────────────────
  // Va por `erp_customer_code`, no por el id de la ficha: 9 claves tienen dos fichas vivas, y
  // apagar una dejaría viva a su gemela.

  bajaVisible = false;
  motivo = '';
  readonly bajaFila = signal<FilaMaestro | null>(null);
  readonly bajaAccion = signal<'baja' | 'reactivacion'>('baja');
  readonly bajaAvisos = signal<HallazgoEstadoCliente[]>([]);
  readonly bajaEnCurso = signal(false);
  /** Un `bloquea` no se acusa: no hay botón que lo pase. */
  readonly bajaBloqueada = computed(() => this.bajaAvisos().some((h) => h.gravedad === 'bloquea'));
  readonly etiquetaConfirmar = computed(() => {
    const baja = this.bajaAccion() === 'baja';
    if (this.bajaAvisos().length && !this.bajaBloqueada()) return baja ? 'Dar de baja de todos modos' : 'Reactivar de todos modos';
    return baja ? 'Dar de baja' : 'Reactivar';
  });

  // ── [ALC.7.2] Corregir la identidad de una ficha ────────────────────────────────────────
  // Lo que el sistema ya sabe no se pregunta (regla 7): las once casillas llegan llenas con lo que
  // dice Kepler. Y no se muestran las nueve sucursales en columnas —el 81 % de las claves vive en
  // las nueve, serían 99 celdas—: se deriva un valor y el desglose queda a un clic, sólo donde
  // las sucursales discrepan (458 claves de 3,187, medido el 2026-12-12).

  corregirVisible = false;
  motivoFix = '';
  readonly corregirFila = signal<FilaMaestro | null>(null);
  readonly casillas = signal<CasillaAntesDelCambio[]>([]);
  readonly valores = signal<Record<string, string>>({});
  readonly corregirCargando = signal(false);
  readonly corregirNoCargo = signal<string | null>(null);
  readonly corrigiendo = signal(false);
  readonly corregirAvisos = signal<HallazgoCambioFicha[]>([]);
  readonly desgloseAbierto = signal<string[]>([]);

  readonly casillasQueDiscrepan = computed(() => this.casillas().filter((c) => c.divergente));

  /** Lo que discrepa primero: es el trabajo. El resto conserva el orden de la ficha. */
  readonly casillasOrdenadas = computed(() => {
    const cs = this.casillas();
    return [...cs.filter((c) => c.divergente), ...cs.filter((c) => !c.divergente)];
  });

  /** Las sucursales donde vive la ficha, por nombre (ley 17), no por número. */
  readonly sucursalesDeLaFicha = computed(() => {
    const cs = this.casillas();
    const n = cs[0]?.sucursales.length ?? 0;
    if (!n) return 'ninguna sucursal';
    if (n === 1) return warehouseName(cs[0].sucursales[0].branch);
    return `${n} sucursales`;
  });

  readonly hayQueCorregir = computed(() => this.cambiosPedidos().length > 0);
  readonly corregirBloqueado = computed(() => this.corregirAvisos().some((h) => h.gravedad === 'bloquea'));
  readonly etiquetaCorregir = computed(() =>
    this.corregirAvisos().length && !this.corregirBloqueado() ? 'Guardar de todos modos' : 'Guardar ficha');

  valorDe(campo: string): string {
    return this.valores()[campo] ?? '';
  }

  ponerValor(campo: string, v: string): void {
    this.valores.update((m) => ({ ...m, [campo]: v ?? '' }));
    // Un aviso viejo no juzga lo que se acaba de teclear.
    if (this.corregirAvisos().length) this.corregirAvisos.set([]);
  }

  /**
   * ⛔ Sin esto, pedir el motivo era un callejón: el aviso «escribe por qué» apagaba el botón y
   * sólo se limpiaba al teclear en una de las once casillas, nunca al escribir el motivo que el
   * propio aviso pedía. La única salida era cancelar y recapturar todo.
   */
  alTocarMotivo(): void {
    if (this.corregirAvisos().length) this.corregirAvisos.set([]);
  }

  /** El hallazgo se pinta pegado a su casilla; sin eso hay que adivinar cuál de las once falló. */
  avisosDe(campo: string): HallazgoCambioFicha[] {
    return this.corregirAvisos().filter((h) => h.campo === campo);
  }

  /** Los que no son de una casilla (el motivo, un rechazo general) van al pie. */
  readonly avisosSinCampo = computed(() => this.corregirAvisos().filter((h) => !h.campo));

  /** El teclado correcto por casilla (regla 11). */
  tecladoDe(campo: string): string {
    if (campo === 'c7' || campo === 'c8' || campo === 'c9') return 'tel';
    if (campo === 'c27') return 'numeric';
    if (campo === 'c11') return 'email';
    return 'text';
  }

  verDesglose(campo: string): void {
    const a = this.desgloseAbierto();
    this.desgloseAbierto.set(a.includes(campo) ? a.filter((x) => x !== campo) : [...a, campo]);
  }

  /** «3 sucursales dicen otra cosa» — el conteo, no la lista, que va en el desglose. */
  queDicenLasDemas(c: CasillaAntesDelCambio): string {
    const mayoria = this.mayoritario(c);
    const otras = c.sucursales.filter((s) => (s.valor ?? '') !== mayoria).length;
    return otras === 1 ? '1 sucursal dice otra cosa' : `${otras} sucursales dicen otra cosa`;
  }

  /**
   * Lo que dice la mayoría de las sucursales. ⛔ **No se precarga en el campo**: elegir por
   * votación es tirar una moneda al aire sobre la identidad de un cliente, y el servidor se
   * niega a hacerlo a propósito. Sólo sirve para decir «lo dicen N de M» y ordenar el desglose.
   */
  private mayoritario(c: CasillaAntesDelCambio): string {
    const cuenta = new Map<string, number>();
    for (const s of c.sucursales) {
      const v = s.valor ?? '';
      cuenta.set(v, (cuenta.get(v) ?? 0) + 1);
    }
    let mejor = '';
    let max = -1;
    for (const [v, n] of cuenta) if (n > max) { max = n; mejor = v; }
    return mejor;
  }

  /**
   * Lo que la casilla dice hoy, cuando dice UNA sola cosa. Si las sucursales discrepan no hay
   * valor de origen: nadie puede decir cuál de los dos es el bueno, así que el campo nace vacío
   * y la persona elige. Es la diferencia entre proponer y decidir por ella.
   */
  private valorDeOrigen(c: CasillaAntesDelCambio): string {
    return c.divergente ? '' : (c.sucursales[0]?.valor ?? '');
  }

  /**
   * Lo que viaja: **sólo lo que la persona escribió o eligió**, y sólo si dice algo distinto de
   * lo que la casilla ya decía. Un campo que quedó vacío no se manda: vaciarlo no es el acto, y
   * mandar lo que nadie tocó asentaría una identidad que nadie eligió.
   */
  private cambiosPedidos(): CasillaPedida[] {
    const v = this.valores();
    return this.casillas()
      .map((c) => ({ campo: c.campo, valor: (v[c.campo] ?? '').trim(), origen: this.valorDeOrigen(c) }))
      .filter((x) => x.valor !== '' && x.valor !== x.origen)
      .map(({ campo, valor }) => ({ campo, valor }));
  }

  pedirCorregir(c: FilaMaestro): void {
    // Cerrar sin guardar no tira lo tecleado: al volver al MISMO cliente sigue ahí. Las casillas
    // sí se releen de Kepler, porque entre una vuelta y otra la ficha pudo cambiar allá.
    const mismaFicha = this.corregirFila()?.clave === c.clave;
    this.corregirFila.set(c);
    if (!mismaFicha) {
      this.motivoFix = '';
      this.valores.set({});
    }
    this.casillas.set([]);
    this.corregirAvisos.set([]);
    this.desgloseAbierto.set([]);
    this.corregirNoCargo.set(null);
    this.corregirCargando.set(true);
    this.corregirVisible = true;
    this.api.casillasDeFicha(c.clave).subscribe({
      next: (cs) => {
        this.casillas.set(cs);
        const previo = mismaFicha ? this.valores() : {};
        const m: Record<string, string> = {};
        for (const x of cs) m[x.campo] = previo[x.campo] ?? this.valorDeOrigen(x);
        this.valores.set(m);
        // La casilla que discrepa abre su desglose sola: es lo que hay que leer para elegir.
        this.desgloseAbierto.set(cs.filter((x) => x.divergente).map((x) => x.campo));
        this.corregirCargando.set(false);
      },
      error: (e) => {
        this.corregirCargando.set(false);
        this.corregirNoCargo.set(motivoHttp(e, 'No se pudo cargar la ficha. Reintenta.'));
      },
    });
  }

  confirmarCorreccion(): void {
    const f = this.corregirFila();
    const cambios = this.cambiosPedidos();
    if (!f || !cambios.length || this.corrigiendo()) return;
    if (this.motivoFix.trim().length < 3) {
      this.corregirAvisos.set([{ campo: '', gravedad: 'bloquea', mensaje: 'Escribe por qué se corrige la ficha.' }]);
      return;
    }
    // El segundo clic reconoce los avisos que el primero trajo.
    const confirmar = this.corregirAvisos().length > 0;
    this.corrigiendo.set(true);
    this.api.corregirFicha(f.clave, cambios, this.motivoFix.trim(), confirmar).subscribe({
      next: (r) => {
        this.corrigiendo.set(false);
        if (r.resultado === 'rechazado') {
          this.corregirAvisos.set(r.hallazgos);
          return;
        }
        this.corregirVisible = false;
        this.toast.add({
          severity: 'success',
          summary: 'Ficha corregida',
          detail: this.loQueQuedo(r),
          life: 6000,
        });
        this.listRes.reload();
      },
      error: (e) => {
        this.corrigiendo.set(false);
        this.toast.add({
          severity: 'error',
          summary: 'No se guardó la ficha',
          detail: motivoHttp(e, 'Reintenta.'),
        });
      },
    });
  }

  /** Qué quedó, en palabras: cuántas casillas y en cuántas sucursales. */
  private loQueQuedo(r: ResultadoCambioFicha): string {
    if (!r.resultados.length) return 'La ficha ya decía eso en todas sus sucursales.';
    const casillas = new Set(r.resultados.map((x) => x.campo)).size;
    const sucursales = new Set(r.resultados.map((x) => x.branch)).size;
    const c = casillas === 1 ? '1 dato' : `${casillas} datos`;
    const s = sucursales === 1 ? '1 sucursal' : `${sucursales} sucursales`;
    // ⛔ «Quedó anotado», no «quedó corregido»: toda fila nace pendiente mientras Kepler no
    // acepte la escritura, y decir lo segundo sería pintar de verde algo que no pasó.
    return r.kepler_pendiente
      ? `${c} en ${s}, anotados. En Kepler corrígela también.`
      : `${c} en ${s}, corregidos.`;
  }

  pedirBaja(c: FilaMaestro): void {
    this.abrirCambioEstado(c, 'baja');
  }

  pedirReactivacion(c: FilaMaestro): void {
    this.abrirCambioEstado(c, 'reactivacion');
  }

  private abrirCambioEstado(c: FilaMaestro, accion: 'baja' | 'reactivacion'): void {
    this.bajaFila.set(c);
    this.bajaAccion.set(accion);
    this.bajaAvisos.set([]);
    this.motivo = '';
    this.bajaVisible = true;
  }

  confirmarCambioEstado(): void {
    const f = this.bajaFila();
    if (!f || this.bajaEnCurso() || this.bajaBloqueada()) return;
    const motivo = this.motivo.trim();
    if (motivo.length < 3) {
      this.toast.add({ severity: 'warn', summary: 'Falta el motivo', detail: 'Escribe por qué, en una línea' });
      return;
    }
    // Segundo clic con avisos en pantalla = la persona ya los leyó.
    const confirmar = this.bajaAvisos().length > 0;
    const esBaja = this.bajaAccion() === 'baja';
    this.bajaEnCurso.set(true);
    const llamada = esBaja
      ? this.api.darDeBajaClave(f.clave, motivo, confirmar)
      : this.api.reactivarClave(f.clave, motivo, confirmar);
    llamada.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.bajaEnCurso.set(false);
        if (r.resultado === 'rechazado') {
          this.bajaAvisos.set(r.hallazgos);
          return;
        }
        this.bajaVisible = false;
        if (r.resultado === 'ya_estaba') {
          this.toast.add({ severity: 'info', summary: esBaja ? 'Ya estaba de baja' : 'Ya estaba activo', detail: 'No se asentó nada nuevo' });
        } else {
          this.toast.add({ severity: 'success', summary: esBaja ? 'Cliente dado de baja' : 'Cliente reactivado', detail: this.detalleDelEfecto(r.efecto_en_la_suite, r.kepler_pendiente, esBaja) });
        }
        this.load();
        this.loadSummary();
      },
      error: (err) => {
        this.bajaEnCurso.set(false);
        this.toast.add({ severity: 'error', summary: 'Error', detail: motivoHttp(err, esBaja ? 'dar de baja' : 'reactivar') });
      },
    });
  }

  /** Dice lo que de verdad se movió, incluido lo que NO: en Kepler el cliente sigue comprando. */
  private detalleDelEfecto(
    efecto: { ficha_movida: boolean; accesos_apagados: number } | null,
    keplerPendiente: boolean,
    esBaja: boolean,
  ): string {
    const partes: string[] = [];
    if (!efecto) partes.push('vive sólo en Kepler: no hay ficha que mover');
    else {
      if (efecto.ficha_movida) partes.push(esBaja ? 'ficha apagada' : 'ficha devuelta');
      if (efecto.accesos_apagados > 0) partes.push(`${efecto.accesos_apagados} acceso(s) al portal cerrados`);
    }
    if (keplerPendiente && esBaja) partes.push('en Kepler sigue pudiendo comprar');
    return partes.join(' · ');
  }

  /**
   * J.6.3 — Crea user Portal B2B para el customer. El password se devuelve
   * en el response UNA SOLA VEZ; lo mostramos en un dialog con copy-to-clipboard.
   */
  createPortalAccess(c: Customer): void {
    if (this.creatingAccessId() === c.id) return;
    this.confirm.confirm({
      message: `¿Crear acceso al Portal B2B para "${c.name}"? Se generará un usuario y password temporal. El password solo se mostrará una vez — cópialo y entrégalo al cliente.`,
      header: 'Crear acceso Portal B2B',
      icon: 'pi pi-key',
      acceptLabel: 'Sí, crear acceso',
      rejectLabel: 'Cancelar',
      acceptButtonStyleClass: 'p-button-success',
      accept: () => {
        this.accessMode.set('created');
        this.creatingAccessId.set(c.id);
        this.api.createPortalAccess(c.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
          next: (res) => {
            this.creatingAccessId.set(null);
            this.lastAccess.set({
              user_id: res.user_id,
              username: res.username,
              temporary_password: res.temporary_password,
            });
            this.accessDialogVisible = true;
          },
          error: (err) => {
            this.creatingAccessId.set(null);
            this.toast.add({
              severity: 'error',
              summary: 'No se pudo crear acceso',
              detail: err?.error?.message || 'Error desconocido',
              life: 8000,
            });
          },
        });
      },
    });
  }

  /**
   * J.6.3b — Resetea la contraseña del acceso Portal B2B existente. Reusa el
   * mismo dialog one-time-reveal que createPortalAccess (modo 'reset').
   */
  resetPortalAccess(c: Customer): void {
    if (this.creatingAccessId() === c.id) return;
    this.confirm.confirm({
      message: `¿Resetear la contraseña del Portal B2B de "${c.name}" (usuario ${c.portal_username})? La contraseña anterior dejará de funcionar y la nueva se mostrará una sola vez.`,
      header: 'Resetear contraseña Portal B2B',
      icon: 'pi pi-refresh',
      acceptLabel: 'Sí, resetear',
      rejectLabel: 'Cancelar',
      acceptButtonStyleClass: 'p-button-warning',
      accept: () => {
        this.accessMode.set('reset');
        this.creatingAccessId.set(c.id);
        this.api.resetPortalAccess(c.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
          next: (res) => {
            this.creatingAccessId.set(null);
            this.lastAccess.set({
              user_id: res.user_id,
              username: res.username,
              temporary_password: res.temporary_password,
            });
            this.accessDialogVisible = true;
          },
          error: (err) => {
            this.creatingAccessId.set(null);
            this.toast.add({
              severity: 'error',
              summary: 'No se pudo resetear',
              detail: err?.error?.message || 'Error desconocido',
              life: 8000,
            });
          },
        });
      },
    });
  }

  onCloseAccessDialog(): void {
    // Limpia el password de memoria al cerrar — el admin ya lo copió (o lo perdió).
    this.lastAccess.set(null);
  }

  copyToClipboard(text: string, successMsg: string): void {
    if (!navigator.clipboard) {
      this.toast.add({ severity: 'warn', summary: 'Copy manual', detail: 'Tu navegador no soporta clipboard API. Seleccionar y copiar a mano.' });
      return;
    }
    navigator.clipboard.writeText(text).then(
      () => this.toast.add({ severity: 'success', summary: successMsg, life: 2000 }),
      () => this.toast.add({ severity: 'error', summary: 'Error', detail: 'No se pudo copiar' }),
    );
  }
}
