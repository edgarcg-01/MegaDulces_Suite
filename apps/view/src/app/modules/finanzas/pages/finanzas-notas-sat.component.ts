import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import type { Subscription } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { TextareaModule } from 'primeng/textarea';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { ToastModule } from 'primeng/toast';
import { MessageService } from 'primeng/api';
import { coincideBusqueda } from '@megadulces/ui-web';
import {
  warehouseName,
  type NotaSat, type NotaSatClase, type NotaSatClaseTotal, type NotaSatGrupo, type NotaSatRevision, type NotaSatRevisionEstado, type NotasSatResponse,
} from '@megadulces/contracts';
import { Permission } from '../../../core/constants/permissions';
import { PermissionsService } from '../../../core/services/permissions.service';
import { environment } from '../../../../environments/environment';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { PageTabsComponent } from '../../../shared/components/page-tabs/page-tabs.component';
import { SegmentedComponent, type SegOption } from '../../../shared/components/segmented/segmented.component';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { ContextHelpComponent } from '../../../shared/context-help/context-help.component';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { DEUDA_PROVEEDORES_TABS } from '../deuda-proveedores-tabs';

type Filtro = 'por_marcar' | 'marcadas' | 'todas';

const CLASE: Record<NotaSatClase, { txt: string; sev: 'warn' | 'danger' | 'info' | 'secondary' | 'success' }> = {
  C1: { txt: 'Sigue debiendo la nota', sev: 'warn' },
  C2: { txt: 'Se pagó completa', sev: 'danger' },
  C3: { txt: 'Una parte ya se pagó', sev: 'warn' },
  C4: { txt: 'Anula la factura y se pagó', sev: 'danger' },
  B: { txt: 'Probablemente en Kepler', sev: 'info' },
  D0: { txt: 'El proveedor no está en Kepler con ese RFC', sev: 'secondary' },
  D1: { txt: 'La nota no dice qué factura rebaja', sev: 'secondary' },
  D2: { txt: 'Relaciona algo que no es una factura', sev: 'secondary' },
  D3: { txt: 'No tenemos el CFDI de su factura', sev: 'secondary' },
  D4: { txt: 'Su factura no tiene pareja en Kepler', sev: 'secondary' },
  A1: { txt: 'Aplicada en Kepler', sev: 'success' },
  A2: { txt: 'Kepler capturó la factura por el neto', sev: 'success' },
  A3: { txt: 'En Kepler (nota y neto)', sev: 'success' },
  N: { txt: 'Anula una factura que Kepler no registró', sev: 'success' },
  E: { txt: 'Kepler rebajó más', sev: 'success' },
};
const ESTADO: Record<NotaSatRevisionEstado, string> = {
  capturada_en_kepler: 'Capturada en Kepler',
  reclamada_al_proveedor: 'Reclamada al proveedor',
  no_aplica: 'No aplica',
};
const FORMA: Record<string, string> = {
  total: 'casó por importe',
  neto: 'casó por el neto (Kepler ya la descontó al capturarla)',
  folio: 'casó por el folio en la referencia',
  factor: 'casó por el factor con que Kepler captura a este proveedor',
};

/**
 * `[ECA.10.3]` **Notas del SAT sin Kepler** — pestaña de *Deuda con proveedores* (anexo NS de ECA).
 *
 * Contesta UNA pregunta: *¿qué nota de crédito del SAT no ha descontado Kepler?* Y deja marcar qué se hizo con cada una
 * (capturada en Kepler, reclamada al proveedor o no aplica). Los doce pasos del diseño están en el anexo §5 «C3».
 * Primario = el veredicto y lo que sigue en facturas abiertas; secundario = la lista de lo que falta; terciario = los
 * folios, la marca de ContPAQi y lo que no se puede decir.
 *
 * ⛔ Todo importe es con impuestos (el total del CFDI). ⛔ Lo que no se pudo clasificar (D*) se lista con su porqué,
 * nunca como «todo en orden». La marca se guarda sin recargar: la fila cambia al instante.
 */
@Component({
  selector: 'app-finanzas-notas-sat',
  standalone: true,
  imports: [FormsModule, RouterLink, ButtonModule, InputTextModule, TextareaModule, TableModule, TagModule, ToastModule,
    MetricStripComponent, LoadStateComponent, FreshnessPillComponent, PageTabsComponent, SegmentedComponent, SidePeekComponent,
    ContextHelpComponent, SucursalPipe],
  providers: [MessageService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-toast />
    <div class="surf-page ns-page">
      <header class="surf-page-head">
        <div class="surf-page-head-text">
          <h1 class="surf-page-title">Notas del SAT sin Kepler <app-context-help topic="notas-sat-sin-kepler" /></h1>
          <p class="surf-page-sub">Las notas de crédito que el proveedor timbró ante el SAT y que Kepler no descontó de su factura.</p>
        </div>
        <div class="ns-head-actions">
          <app-freshness-pill measures="data" [since]="cargadoEn()" />
          <button pButton type="button" class="p-button-sm p-button-text" [disabled]="loading()" (click)="cargar(true)" aria-label="Volver a leer Kepler y el SAT">
            <span class="p-button-icon pi pi-refresh" aria-hidden="true"></span>
          </button>
        </div>
      </header>
      <app-page-tabs [tabs]="apartadoTabs" />

      <section class="ns-body">
        <app-load-state [loading]="loading()" [error]="error()" [skeletonRows]="8" [isEmpty]="!loading() && !error() && !data()?.universo?.notas"
          errorTitle="No se pudieron leer las notas del SAT" emptyTitle="Sin notas de crédito en el periodo"
          emptyHint="No hay notas de crédito recibidas del SAT en el último año." (retry)="cargar()"></app-load-state>

        @if (data(); as d) {
          @if (!loading() && !error() && d.universo.notas) {
            <p class="ns-veredicto">{{ veredicto() }}</p>
            <app-metric-strip [items]="kpis()" [instant]="true" ariaLabel="Notas del SAT que Kepler no descontó" />

            <div class="ns-filtros">
              <label class="sr-only" for="ns-q">Buscar nota</label>
              <input id="ns-q" pInputText type="search" enterkeyhint="search" autocomplete="off" class="ns-q"
                placeholder="Buscar proveedor, folio o UUID" [ngModel]="q()" (ngModelChange)="q.set($event)" />
              <app-segmented [options]="opciones()" [value]="filtro()" (valueChange)="filtro.set($any($event))" ariaLabel="Qué notas ver" />
            </div>

            <h2 class="ns-h2">Kepler no las tiene <span class="ns-count">{{ visibles().length }} · falta {{ money(sumaFalta(visibles())) }} (con impuestos)</span></h2>
            <p class="ns-help">Primero las que siguen en facturas abiertas (todavía se pueden descontar antes de pagar), luego por lo que falta. Abre una para ver sus facturas y marcar qué se hizo.</p>
            <div class="dt-scope">
              <p-table [value]="visibles()" size="small" class="dt-stack surf-table surf-table--plain surf-table--sticky ns-table" [rowHover]="true"
                selectionMode="single" [selection]="selGrupo()" (selectionChange)="abrir($event)" dataKey="id">
                <ng-template #header>
                  <tr><th>Proveedor</th><th>Nota del SAT</th><th>Su factura en Kepler</th><th>Qué pasó</th><th class="comm-num">Falta (con impuestos)</th><th>Marca</th></tr>
                </ng-template>
                <ng-template #body let-g>
                  <tr [pSelectableRow]="g">
                    <td role="cell" data-label="Proveedor"><div class="ns-strong">{{ g.nombre }}</div><div class="ns-muted ns-mono">{{ g.acreedores.join(', ') }}</div></td>
                    <td role="cell" data-label="Nota del SAT">
                      <div>{{ folio(g.notas[0]) }} · {{ fecha(g.notas[0].fecha) }}@if (g.notas.length > 1) { <span class="ns-muted"> y {{ g.notas.length - 1 }} más</span> }</div>
                      <div class="ns-muted">{{ contpaqi(g) }}</div>
                    </td>
                    <td role="cell" data-label="Su factura en Kepler">
                      @for (k of g.facturas_kepler; track k.cfdi_uuid) {
                        <div>{{ k.sucursal | sucursal }} · {{ docKepler(k.tipo) }} {{ k.folio }}</div>
                        <div class="ns-muted">{{ k.saldo > 0.005 ? 'debe ' + money2(k.saldo) : 'pagada' }}</div>
                      }
                    </td>
                    <td role="cell" data-label="Qué pasó"><p-tag [value]="claseTxt(g.clase)" [severity]="claseSev(g.clase)" /></td>
                    <td role="cell" data-label="Falta (con impuestos)" class="comm-num">
                      <div class="ns-strong">{{ money2(g.falta) }}</div>
                      @if ((g.en_saldo_abierto ?? 0) > 0.005) { <div class="ns-muted">{{ money2(g.en_saldo_abierto) }} en factura abierta</div> }
                    </td>
                    <td role="cell" data-label="Marca">
                      @if (marcadas(g) === g.notas.length) { <p-tag [value]="marcaTxt(g)" severity="secondary" /> }
                      @else if (marcadas(g)) { <span class="ns-muted ns-nowrap">{{ marcadas(g) }} de {{ g.notas.length }} marcadas</span> }
                      @else { <span class="ns-muted ns-nowrap">Por marcar</span> }
                    </td>
                  </tr>
                </ng-template>
                <ng-template #emptymessage>
                  <tr><td colspan="6" class="ns-empty">{{ q() ? 'Ninguna coincide con la búsqueda.' : filtro() === 'por_marcar' ? 'Todas están marcadas.' : 'Ninguna.' }}</td></tr>
                </ng-template>
              </p-table>
            </div>

            @if (probables().length) {
              <h2 class="ns-h2">Probablemente en Kepler <span class="ns-count">{{ probables().length }} · {{ money(sumaNotas(probables())) }}</span></h2>
              <p class="ns-help">Kepler tiene una nota de crédito suelta del mismo importe, aplicada a otra factura o sin aplicar. Confírmala en el estado de cuenta del proveedor.</p>
              <div class="dt-scope">
                <p-table [value]="probables()" size="small" class="dt-stack surf-table surf-table--plain ns-table" [rowHover]="true"
                  selectionMode="single" [selection]="selGrupo()" (selectionChange)="abrir($event)" dataKey="id">
                  <ng-template #header><tr><th>Proveedor</th><th>Nota del SAT</th><th>La de Kepler</th><th class="comm-num">Importe (con impuestos)</th></tr></ng-template>
                  <ng-template #body let-g>
                    <tr [pSelectableRow]="g">
                      <td role="cell" data-label="Proveedor"><div class="ns-strong">{{ g.nombre }}</div><div class="ns-muted ns-mono">{{ g.acreedores.join(', ') }}</div></td>
                      <td role="cell" data-label="Nota del SAT">{{ folio(g.notas[0]) }} · {{ fecha(g.notas[0].fecha) }}@if (g.notas.length > 1) { <span class="ns-muted"> y {{ g.notas.length - 1 }} más</span> }</td>
                      <td role="cell" data-label="La de Kepler">{{ notaKepler(g.nota_kepler) }}</td>
                      <td role="cell" data-label="Importe (con impuestos)" class="comm-num">{{ money2(g.notas_sat) }}</td>
                    </tr>
                  </ng-template>
                </p-table>
              </div>
            }

            @if (sinDecir().length) {
              <h2 class="ns-h2">No se puede decir <span class="ns-count">{{ sinDecir().length }} · {{ money(sumaNotas(sinDecir())) }}</span></h2>
              <p class="ns-help">La Suite no pudo seguir estas notas hasta una factura de Kepler. No quiere decir que estén bien: dice por qué no se pudo revisar.</p>
              <div class="dt-scope">
                <p-table [value]="sinDecir()" size="small" class="dt-stack surf-table surf-table--plain ns-table" [rowHover]="true"
                  selectionMode="single" [selection]="selGrupo()" (selectionChange)="abrir($event)" dataKey="id">
                  <ng-template #header><tr><th>Proveedor</th><th>Nota del SAT</th><th>Por qué no se puede decir</th><th class="comm-num">Importe (con impuestos)</th></tr></ng-template>
                  <ng-template #body let-g>
                    <tr [pSelectableRow]="g">
                      <td role="cell" data-label="Proveedor"><div class="ns-strong">{{ g.nombre }}</div><div class="ns-muted ns-mono">{{ g.acreedores.length ? g.acreedores.join(', ') : 'RFC ' + g.rfc }}</div></td>
                      <td role="cell" data-label="Nota del SAT">{{ folio(g.notas[0]) }} · {{ fecha(g.notas[0].fecha) }}@if (g.notas.length > 1) { <span class="ns-muted"> y {{ g.notas.length - 1 }} más</span> }</td>
                      <td role="cell" data-label="Por qué no se puede decir">{{ claseTxt(g.clase) }}</td>
                      <td role="cell" data-label="Importe (con impuestos)" class="comm-num">{{ money2(g.notas_sat) }}</td>
                    </tr>
                  </ng-template>
                </p-table>
              </div>
            }

            <p class="ns-help ns-pie">{{ pie() }}</p>
            <details class="ns-nomedido">
              <summary>Lo que esta pantalla no dice (4)</summary>
              <ul>
                <li>Si lo que Kepler dice «pagado completo» salió así del banco, o Tesorería pagó por el neto y Kepler no lo registró: falta cruzarlo con el banco.</li>
                <li>El PDF o el XML de la nota: aquí no hay visor. Se ubica por su UUID y su folio en el portal del SAT o en ContPAQi.</li>
                <li>Las notas timbradas hace más de un año (se revisa desde el {{ fecha(d.desde) }}).</li>
                <li>La lectura de Kepler y del SAT se guarda 3 minutos; las marcas se ven al instante.</li>
              </ul>
            </details>
          }
        }
      </section>
    </div>

    <app-side-peek [open]="!!peek()" (openChange)="!$event && cerrar()" [title]="peek()?.nombre ?? ''"
      [subtitle]="peek() ? claseTxt(peek()!.clase) : null" [sucio]="!!pidiendo()?.motivo?.trim()">
      @if (peek(); as g) {
        <div class="ns-peek">
          <p class="ns-explica">{{ explicacion(g) }}</p>

          <h3 class="ns-h3">{{ g.notas.length === 1 ? 'La nota del SAT' : 'Las notas del SAT (' + g.notas.length + ')' }}</h3>
          @for (n of g.notas; track n.uuid) {
            <div class="ns-nota">
              <div class="ns-fila"><span class="ns-strong">{{ folio(n) }}</span><span class="ns-num">{{ money2(n.total) }} <span class="ns-muted">con impuestos</span></span></div>
              <div class="ns-muted">Timbrada el {{ fecha(n.fecha) }} · {{ n.en_contpaqi ? 'ya está en una póliza de ContPAQi' : 'no está en ninguna póliza de ContPAQi' }}</div>
              <div class="ns-uuid"><span class="ns-mono">{{ n.uuid }}</span>
                <button pButton type="button" class="p-button-sm p-button-text" (click)="copiar(n.uuid)" [attr.aria-label]="'Copiar el UUID de ' + folio(n)"><span class="p-button-icon pi pi-copy" aria-hidden="true"></span></button>
              </div>
              @if (esFaltante(g.clase)) {
                @if (n.revision; as r) {
                  <p class="ns-marca"><p-tag [value]="estadoTxt(r.estado)" severity="secondary" />
                    <span class="ns-muted">{{ r.por }} · {{ fechaHora(r.el) }}@if (r.motivo) { · {{ r.motivo }} }</span></p>
                  @if (r.estado === 'capturada_en_kepler') {
                    <p class="ns-muted">Cuando Kepler la refleje en la factura, la nota sale sola de esta lista.</p>
                  }
                }
                @if (puedeMarcar()) {
                  @if (pidiendo()?.uuid === n.uuid) {
                    <div class="ns-motivo">
                      <label class="ns-label" [for]="'ns-m-' + n.uuid">Por qué no aplica</label>
                      <textarea pTextarea [id]="'ns-m-' + n.uuid" rows="2" maxlength="300" class="ns-textarea"
                        [ngModel]="pidiendo()!.motivo" (ngModelChange)="pidiendo.set({ uuid: n.uuid, motivo: $event })"></textarea>
                      <div class="ns-acciones">
                        <button pButton type="button" class="p-button-sm" [disabled]="guardando() || (pidiendo()!.motivo.trim().length < 3)"
                          (click)="marcar(n, 'no_aplica', pidiendo()!.motivo)">Guardar «no aplica»</button>
                        <button pButton type="button" class="p-button-sm p-button-text" [disabled]="guardando()" (click)="pidiendo.set(null)">Cancelar</button>
                      </div>
                    </div>
                  } @else {
                    <div class="ns-acciones">
                      <button pButton type="button" class="p-button-sm p-button-outlined" [disabled]="guardando() || n.revision?.estado === 'capturada_en_kepler'"
                        (click)="marcar(n, 'capturada_en_kepler')">Capturada en Kepler</button>
                      <button pButton type="button" class="p-button-sm p-button-outlined" [disabled]="guardando() || n.revision?.estado === 'reclamada_al_proveedor'"
                        (click)="marcar(n, 'reclamada_al_proveedor')">Reclamada al proveedor</button>
                      <button pButton type="button" class="p-button-sm p-button-outlined" [disabled]="guardando()"
                        (click)="pidiendo.set({ uuid: n.uuid, motivo: n.revision?.estado === 'no_aplica' ? (n.revision?.motivo ?? '') : '' })">No aplica…</button>
                      @if (n.revision) {
                        <button pButton type="button" class="p-button-sm p-button-text ns-quitar" [disabled]="guardando()" (click)="quitar(n)">Quitar la marca</button>
                      }
                    </div>
                  }
                } @else if (!n.revision) {
                  <p class="ns-muted">La marca la pone quien prepara pagos.</p>
                }
              }
            </div>
          }

          @if (g.facturas_cfdi.length) {
            <h3 class="ns-h3">{{ g.facturas_cfdi.length === 1 ? 'La factura que rebaja' : 'Las facturas que rebaja (' + g.facturas_cfdi.length + ')' }}</h3>
            @for (f of g.facturas_cfdi; track f.uuid) {
              <div class="ns-nota">
                <div class="ns-fila"><span>Factura {{ folio(f) }} del {{ fecha(f.fecha) }}</span><span class="ns-num">{{ money2(f.total) }}</span></div>
                @if (keplerDe(g, f.uuid); as k) {
                  <dl class="ns-dl">
                    <div><dt>En Kepler</dt><dd>{{ k.sucursal | sucursal }} · {{ docKepler(k.tipo) }} {{ k.folio }} del {{ fecha(k.fecha) }}@if (k.referencia) { · ref. {{ k.referencia }} }</dd></div>
                    <div><dt>Importe</dt><dd class="ns-num">{{ money2(k.importe) }}</dd></div>
                    <div><dt>Notas aplicadas</dt><dd class="ns-num">{{ money2(k.notas_aplicadas) }}</dd></div>
                    <div><dt>Pagado con dinero</dt><dd class="ns-num">{{ money2(k.pagado_con_dinero) }}</dd></div>
                    <div><dt>Debe hoy</dt><dd class="ns-num ns-strong">{{ money2(k.saldo) }}</dd></div>
                  </dl>
                  <div class="ns-muted">{{ formaTxt(k.forma) }}</div>
                } @else {
                  <div class="ns-muted">Sin pareja en Kepler: ninguna factura del proveedor con ese importe o folio cerca de esa fecha.</div>
                }
              </div>
            }
          }

          @if (g.nota_kepler) { <p class="ns-help">La nota de Kepler del mismo importe: {{ notaKepler(g.nota_kepler) }}.</p> }

          @if (proveedorDe(g); as p) {
            <h3 class="ns-h3">Este proveedor</h3>
            <dl class="ns-dl">
              <div><dt>Le falta a Kepler</dt><dd class="ns-num">{{ money2(p.falta) }} en {{ p.grupos }} {{ p.grupos === 1 ? 'grupo' : 'grupos' }}</dd></div>
              <div><dt>Kepler le rebajó de más en otras facturas</dt><dd class="ns-num">{{ money2(p.rebajado_de_mas) }}</dd></div>
              <div><dt>Neto</dt><dd class="ns-num ns-strong">{{ money2(p.neto) }}</dd></div>
            </dl>
          }
          @if (g.acreedores.length) {
            <p class="ns-liga"><a [routerLink]="'/finanzas/estado-cuenta-acreedores'" [queryParams]="{ acreedor: g.acreedores[0] }">Ver su estado de cuenta en Kepler</a></p>
          }
        </div>
      }
    </app-side-peek>
  `,
  styles: [`
    :host { display: block; }
    .ns-page { display: block; }
    .ns-head-actions { display: flex; align-items: center; gap: var(--sp-2); flex-wrap: wrap; }
    .ns-body { padding: var(--sp-3) 1.5rem var(--sp-8); display: block; }
    .ns-veredicto { font-size: var(--fs-lg); font-weight: 600; color: var(--text-main); margin: 0 0 var(--sp-3); max-width: 72rem; }
    app-metric-strip { display: block; margin: 0 0 var(--sp-4); }
    .ns-filtros { display: flex; align-items: center; gap: var(--sp-3); flex-wrap: wrap; margin: 0 0 var(--sp-2); }
    .ns-q { width: 100%; max-width: 28rem; }
    .ns-h2 { font-size: var(--fs-md); font-weight: 600; color: var(--text-main); margin: var(--sp-6) 0 var(--sp-1); display: flex; gap: var(--sp-2); align-items: baseline; flex-wrap: wrap; }
    .ns-h3 { font-size: var(--fs-sm); font-weight: 600; color: var(--text-main); margin: var(--sp-4) 0 var(--sp-2); }
    .ns-count { font-size: var(--fs-sm); font-weight: 400; color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .ns-help { font-size: var(--fs-sm); color: var(--text-muted); margin: 0 0 var(--sp-2); max-width: 72rem; }
    .ns-pie { margin-top: var(--sp-6); }
    .ns-empty { font-size: var(--fs-sm); color: var(--text-muted); padding: var(--sp-3); }
    .ns-strong { font-weight: 600; color: var(--text-main); }
    .ns-muted { font-size: var(--fs-xs); color: var(--text-muted); }
    .ns-mono { font-family: var(--font-mono); }
    .ns-num { font-variant-numeric: tabular-nums; white-space: nowrap; }
    .ns-table { display: block; margin-bottom: var(--sp-2); }
    .ns-nomedido { margin-top: var(--sp-2); font-size: var(--fs-sm); color: var(--text-muted); }
    .ns-nomedido summary { cursor: pointer; font-weight: 600; color: var(--text-main); }
    .ns-nomedido summary:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    .ns-nomedido ul { margin: var(--sp-2) 0 0; padding-left: var(--sp-5); }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    .ns-peek { display: block; padding: 0 0 var(--sp-6); }
    .ns-explica { font-size: var(--fs-md); color: var(--text-main); margin: 0 0 var(--sp-2); }
    .ns-nota { border-top: 1px solid var(--border-color); padding: var(--sp-3) 0; display: flex; flex-direction: column; gap: var(--sp-1); }
    .ns-fila { display: flex; justify-content: space-between; gap: var(--sp-3); align-items: baseline; flex-wrap: wrap; }
    .ns-uuid { display: flex; align-items: center; gap: var(--sp-1); font-size: var(--fs-xs); color: var(--text-muted); word-break: break-all; }
    .ns-marca { display: flex; align-items: center; gap: var(--sp-2); flex-wrap: wrap; margin: var(--sp-1) 0 0; }
    .ns-acciones { display: flex; gap: var(--sp-2); flex-wrap: wrap; margin-top: var(--sp-2); }
    /* Al dedo, 44 px (--tap-min vale 0 con mouse y 44px con puntero grueso). */
    .ns-acciones button, .ns-uuid button { min-height: var(--tap-min); min-width: var(--tap-min); }
    .ns-quitar { margin-left: auto; }
    .ns-motivo { display: flex; flex-direction: column; gap: var(--sp-1); margin-top: var(--sp-2); }
    .ns-label { font-size: var(--fs-sm); font-weight: 600; color: var(--text-main); }
    .ns-textarea { width: 100%; }
    /* La etiqueta se parte antes que la cifra: con max-content, la etiqueta larga empujaba la cifra fuera del cajón a 390 px. */
    .ns-dl { display: grid; grid-template-columns: minmax(0, 45%) minmax(0, 1fr); gap: var(--sp-1) var(--sp-3); margin: var(--sp-1) 0; font-size: var(--fs-sm); }
    .ns-dl > div { display: contents; }
    .ns-dl dt { color: var(--text-muted); min-width: 0; }
    .ns-dl dd { margin: 0; color: var(--text-main); min-width: 0; overflow-wrap: anywhere; }
    .ns-dl .ns-num { white-space: normal; }
    .ns-nowrap { white-space: nowrap; }
    .ns-liga { font-size: var(--fs-sm); margin: var(--sp-3) 0 0; }
    @container (max-width: 48rem) { .ns-body { padding: var(--sp-2) 1rem var(--sp-6); } }
  `],
})
export class FinanzasNotasSatComponent implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly toast = inject(MessageService);
  private readonly perms = inject(PermissionsService);
  private readonly base = `${environment.apiUrl}/finance/sat-credit-notes`;
  private peticion?: Subscription;

  readonly apartadoTabs = DEUDA_PROVEEDORES_TABS;
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly data = signal<NotasSatResponse | null>(null);
  readonly cargadoEn = signal<Date | null>(null);
  readonly q = signal('');
  readonly filtro = signal<Filtro>('por_marcar');
  /** El grupo abierto en el detalle (por id: así ve las marcas recién puestas). */
  readonly selId = signal<string | null>(null);
  readonly guardando = signal(false);
  /** «No aplica» pide su motivo antes de guardarse. */
  readonly pidiendo = signal<{ uuid: string; motivo: string } | null>(null);
  readonly puedeMarcar = computed(() => this.perms.has(Permission.FINANCE_PAYMENTS_GESTIONAR));

  /**
   * Los totales de una clase; la que no viene cuenta como cero. La vista y la API se despliegan como imágenes distintas:
   * por unos segundos esta vista puede hablar con la API anterior (sin D3), y leer `clases.D3.monto` tumbaba la pantalla.
   */
  clase(d: NotasSatResponse, c: NotaSatClase): NotaSatClaseTotal { return d.clases[c] ?? { grupos: 0, notas: 0, monto: 0, falta: 0 }; }
  esFaltante(c: NotaSatClase): boolean { return c === 'C1' || c === 'C2' || c === 'C3' || c === 'C4'; }
  marcadas(g: NotaSatGrupo): number { return g.notas.filter((n) => n.revision).length; }

  private readonly grupos = computed<NotaSatGrupo[]>(() => this.data()?.grupos ?? []);
  private readonly busca = (g: NotaSatGrupo): boolean => coincideBusqueda(this.q(), g.nombre, g.emisor, g.rfc, ...g.acreedores,
    ...g.notas.flatMap((n) => [n.uuid, n.folio, `${n.serie ?? ''}${n.folio ?? ''}`]), ...g.facturas_cfdi.flatMap((f) => [f.uuid, f.folio]),
    ...g.facturas_kepler.flatMap((k) => [k.folio, warehouseName(k.sucursal)]));

  /** Lo que falta en Kepler (C*), sin filtrar: las cifras de arriba son del universo. */
  private readonly faltantes = computed(() => this.grupos().filter((g) => this.esFaltante(g.clase)));
  readonly visibles = computed(() => {
    const f = this.filtro();
    return this.faltantes()
      .filter((g) => f === 'todas' || (f === 'marcadas' ? this.marcadas(g) === g.notas.length : this.marcadas(g) < g.notas.length))
      .filter(this.busca)
      .sort((a, b) => (b.en_saldo_abierto ?? 0) - (a.en_saldo_abierto ?? 0) || (b.falta ?? 0) - (a.falta ?? 0) || a.id.localeCompare(b.id));
  });
  readonly probables = computed(() => this.grupos().filter((g) => g.clase === 'B').filter(this.busca));
  readonly sinDecir = computed(() => this.grupos().filter((g) => g.clase.startsWith('D')).filter(this.busca)
    .sort((a, b) => b.notas_sat - a.notas_sat || a.id.localeCompare(b.id)));

  readonly opciones = computed<SegOption[]>(() => {
    const fs = this.faltantes();
    const marcadas = fs.filter((g) => this.marcadas(g) === g.notas.length).length;
    return [
      { label: 'Por marcar', value: 'por_marcar', count: fs.length - marcadas },
      { label: 'Marcadas', value: 'marcadas', count: marcadas },
      { label: 'Todas', value: 'todas', count: fs.length },
    ];
  });

  private readonly abierto = computed(() => this.faltantes().reduce((s, g) => s + (g.en_saldo_abierto ?? 0), 0));
  private readonly falta = computed(() => this.sumaFalta(this.faltantes()));
  private readonly notasFaltantes = computed(() => this.faltantes().reduce((s, g) => s + g.notas.length, 0));
  private readonly notasMarcadas = computed(() => this.faltantes().reduce((s, g) => s + this.marcadas(g), 0));
  private readonly proveedores = computed(() => new Set(this.faltantes().map((g) => g.acreedores[0] ?? g.rfc)).size);

  readonly veredicto = computed(() => {
    const n = this.notasFaltantes();
    if (!n) return 'Kepler tiene todas las notas de crédito del SAT que se pudieron revisar en el periodo.';
    const p = this.proveedores();
    return `Kepler no descontó ${n} ${n === 1 ? 'nota de crédito' : 'notas de crédito'} por ${this.money(this.falta())} (con impuestos) de ${p} ${p === 1 ? 'proveedor' : 'proveedores'}; `
      + `${this.money(this.abierto())} siguen en facturas abiertas y se pueden descontar antes de pagar. Marcadas: ${this.notasMarcadas()} de ${n}.`;
  });

  readonly kpis = computed<MetricStripItem[]>(() => {
    const d = this.data();
    const fs = this.faltantes();
    const abiertas = fs.filter((g) => (g.en_saldo_abierto ?? 0) > 0.005);
    const dMonto = d ? (['D0', 'D1', 'D2', 'D3', 'D4'] as NotaSatClase[]).reduce((s, c) => s + this.clase(d, c).monto, 0) : 0;
    const dNotas = d ? (['D0', 'D1', 'D2', 'D3', 'D4'] as NotaSatClase[]).reduce((s, c) => s + this.clase(d, c).notas, 0) : 0;
    const pct = d && d.universo.monto ? Math.round((dMonto / d.universo.monto) * 100) : 0;
    return [
      { label: 'En facturas abiertas', value: this.abierto(), format: 'currency-short', tone: abiertas.length ? 'brand' : 'default',
        sub: `${abiertas.length} ${abiertas.length === 1 ? 'grupo' : 'grupos'}: descontar antes de pagar` },
      { label: 'Ya pagadas completas', value: this.falta() - this.abierto(), format: 'currency-short', tone: 'warn',
        sub: 'cobrar al proveedor o aplicar en la siguiente' },
      { label: 'Notas por marcar', value: this.notasFaltantes() - this.notasMarcadas(), format: 'number', tone: 'default',
        sub: `de ${this.notasFaltantes()}` },
      { label: 'No se puede decir', value: dMonto, format: 'currency-short', tone: 'muted', sub: `${dNotas} notas, ${pct} % del dinero del periodo` },
    ];
  });

  readonly pie = computed(() => {
    const d = this.data();
    if (!d) return '';
    const sum = (cs: NotaSatClase[]) => cs.reduce((a, c) => ({ g: a.g + this.clase(d, c).grupos, m: a.m + this.clase(d, c).monto }), { g: 0, m: 0 });
    const si = sum(['A1', 'A2', 'A3']);
    const nada = sum(['N', 'E']);
    return `Del ${this.fecha(d.desde)} a hoy se revisaron ${d.universo.notas} notas de crédito del SAT por ${this.money(d.universo.monto)}. `
      + `Sí están en Kepler: ${si.g} grupos (${this.money(si.m)}). Sin efecto en la deuda: ${nada.g} (${this.money(nada.m)}: anulan facturas que Kepler nunca registró, o Kepler rebajó todavía más).`;
  });

  readonly peek = computed<NotaSatGrupo | null>(() => {
    const id = this.selId();
    return id ? this.grupos().find((g) => g.id === id) ?? null : null;
  });
  readonly selGrupo = computed(() => this.peek());

  ngOnInit(): void { this.cargar(); }

  /** `releer` = el botón «Volver a leer»: el servidor tira su lectura guardada (3 min) y vuelve a leer Kepler y el SAT. */
  cargar(releer = false): void {
    this.peticion?.unsubscribe();
    this.loading.set(true);
    this.error.set(null);
    this.peticion = this.http.get<NotasSatResponse>(this.base, releer ? { params: { refresh: '1' } } : {}).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => { this.data.set(r); this.cargadoEn.set(new Date(r.al)); this.loading.set(false); },
      error: (e) => { this.error.set(e?.error?.message || 'Intenta de nuevo en un momento.'); this.loading.set(false); },
    });
  }

  abrir(g: NotaSatGrupo | null): void { this.pidiendo.set(null); this.selId.set(g?.id ?? null); }
  cerrar(): void { this.pidiendo.set(null); this.selId.set(null); }

  marcar(n: NotaSat, estado: NotaSatRevisionEstado, motivo = ''): void {
    if (this.guardando()) return;
    this.guardando.set(true); // síncrono: el doble clic no manda dos
    this.http.put<{ uuid: string; revision: NotaSatRevision }>(`${this.base}/${n.uuid}/review`, { estado, motivo })
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (r) => {
          this.ponerMarca(n.uuid, r.revision);
          this.guardando.set(false);
          this.pidiendo.set(null);
          this.toast.add({ severity: 'success', summary: `${this.folio(n)}: ${ESTADO[estado].toLowerCase()}`, life: 3000 });
        },
        error: (e) => {
          this.guardando.set(false);
          this.toast.add({ severity: 'error', summary: 'No se guardó la marca', detail: e?.error?.message || 'Intenta de nuevo.', life: 6000 });
        },
      });
  }

  quitar(n: NotaSat): void {
    if (this.guardando()) return;
    this.guardando.set(true);
    this.http.delete<{ uuid: string; quitada: true }>(`${this.base}/${n.uuid}/review`).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => { this.ponerMarca(n.uuid, null); this.guardando.set(false); this.toast.add({ severity: 'info', summary: `${this.folio(n)}: sin marca`, life: 3000 }); },
      error: (e) => {
        this.guardando.set(false);
        this.toast.add({ severity: 'error', summary: 'No se quitó la marca', detail: e?.error?.message || 'Intenta de nuevo.', life: 6000 });
      },
    });
  }

  private ponerMarca(uuid: string, revision: NotaSatRevision | null): void {
    this.data.update((d) => d && ({
      ...d,
      grupos: d.grupos.map((g) => g.notas.some((n) => n.uuid === uuid)
        ? { ...g, notas: g.notas.map((n) => (n.uuid === uuid ? { ...n, revision } : n)) } : g),
    }));
  }

  copiar(uuid: string): void {
    const ok = () => this.toast.add({ severity: 'info', summary: 'UUID copiado', life: 2000 });
    const mal = () => this.toast.add({ severity: 'warn', summary: 'No se pudo copiar', detail: uuid, life: 6000 });
    try { navigator.clipboard.writeText(uuid).then(ok, mal); } catch { mal(); }
  }

  explicacion(g: NotaSatGrupo): string {
    const sat = this.money2(g.notas_sat);
    const kep = this.money2(g.notas_kepler);
    const menos = g.capturado_de_menos > 0.005 ? ` y capturó sus facturas ${this.money2(g.capturado_de_menos)} por debajo del CFDI` : '';
    switch (g.clase) {
      case 'C1': return `El SAT rebajó ${sat}; Kepler rebajó ${kep}${menos}. Faltan ${this.money2(g.falta)} y la factura todavía los debe: se pueden descontar antes de pagarla.`;
      case 'C3': return `El SAT rebajó ${sat}; Kepler rebajó ${kep}${menos}. Faltan ${this.money2(g.falta)}: ${this.money2(g.en_saldo_abierto)} siguen en la factura y el resto ya se pagó.`;
      case 'C2': return `El SAT rebajó ${sat}; Kepler rebajó ${kep}${menos}. Faltan ${this.money2(g.falta)} y la factura ya se pagó completa: se cobran al proveedor o se aplican en la siguiente.`;
      case 'C4': return `La nota anula la factura completa (${sat}) y Kepler la pagó con dinero. Confirmar si el proveedor timbró otra factura en su lugar; si no, se le pagó una factura anulada.`;
      case 'B': return `Kepler no la aplicó a su factura, pero tiene una nota suelta del mismo importe (${sat}). Probablemente es la misma: confírmala en el estado de cuenta.`;
      case 'D0': return `El RFC ${g.rfc} no es de ningún acreedor en Kepler, así que no se puede buscar la factura. Revisar el RFC del proveedor en el catálogo de Kepler.`;
      case 'D1': return 'La nota no dice qué factura rebaja (no trae CFDI relacionado), así que no se puede comparar con Kepler.';
      case 'D2': return 'La nota relaciona un CFDI que no es una factura de ingreso, así que no se puede comparar con Kepler.';
      case 'D3': return 'La nota relaciona una factura cuyo CFDI no está entre los que la Suite recibió del SAT (por ContPAQi o la descarga), así que no se puede buscar en Kepler.';
      case 'D4': return 'Su factura (o alguna de ellas) no tiene pareja en Kepler: ninguna factura del proveedor con ese importe o folio cerca de esa fecha.';
      default: return this.claseTxt(g.clase);
    }
  }

  keplerDe(g: NotaSatGrupo, cfdi: string) { return g.facturas_kepler.find((k) => k.cfdi_uuid === cfdi) ?? null; }
  proveedorDe(g: NotaSatGrupo) {
    if (!this.esFaltante(g.clase)) return null;
    return this.data()?.proveedores.find((p) => p.codigo === (g.acreedores[0] ?? g.rfc)) ?? null;
  }
  contpaqi(g: NotaSatGrupo): string {
    const n = g.notas.filter((x) => x.en_contpaqi).length;
    if (n === g.notas.length) return 'en ContPAQi';
    return n ? `${n} de ${g.notas.length} en ContPAQi` : 'no está en ContPAQi';
  }
  claseTxt(c: NotaSatClase): string { return CLASE[c]?.txt ?? c; }
  claseSev(c: NotaSatClase) { return CLASE[c]?.sev ?? 'secondary'; }
  estadoTxt(e: NotaSatRevisionEstado | undefined): string { return e ? ESTADO[e] : ''; }
  /** Todas marcadas: su estado si es el mismo; si no, «Marcadas» (el detalle dice cuál es cuál). */
  marcaTxt(g: NotaSatGrupo): string {
    const es = new Set(g.notas.map((n) => n.revision?.estado));
    return es.size === 1 ? this.estadoTxt(g.notas[0].revision?.estado) : 'Marcadas';
  }
  formaTxt(f: string): string { return FORMA[f] ?? f; }
  docKepler(tipo: number): string { return tipo === 10 ? 'gasto' : 'entrada'; }
  notaKepler(ref: string | null): string {
    if (!ref) return '—';
    const [suc, doc] = ref.split(':');
    const [tipo, folio] = (doc ?? '').split('-');
    return `${warehouseName(suc)} · ${tipo === '40' ? 'devolución' : 'nota de crédito'} ${folio ?? ''}`;
  }
  folio(x: { serie: string | null; folio: string | null }): string { return `${x.serie ?? ''}${x.folio ?? ''}` || 'sin folio'; }
  sumaFalta(gs: NotaSatGrupo[]): number { return gs.reduce((s, g) => s + (g.falta ?? 0), 0); }
  sumaNotas(gs: NotaSatGrupo[]): number { return gs.reduce((s, g) => s + g.notas_sat, 0); }

  fecha(ymd: string | null): string {
    if (!ymd) return 'sin fecha';
    const [y, m, d] = ymd.slice(0, 10).split('-').map(Number);
    const mes = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'][m - 1];
    return `${d}-${mes}${y !== new Date().getFullYear() ? `-${y}` : ''}`;
  }
  fechaHora(iso: string): string {
    return new Date(iso).toLocaleString('es-MX', { timeZone: 'America/Mexico_City', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  }
  money(v: number | string | null | undefined): string {
    return Number(v ?? 0).toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });
  }
  money2(v: number | string | null | undefined): string {
    return Number(v ?? 0).toLocaleString('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
}
