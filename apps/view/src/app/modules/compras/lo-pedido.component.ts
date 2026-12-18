import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { TableModule } from 'primeng/table';
import { MessageService } from 'primeng/api';
import { forkJoin } from 'rxjs';
import { CAUSAS_QUE_PIDEN_DECISION, CAUSAS_SIN_SALIR, causaSinSalir, cerradoPorNoSalir, rotuloRecibida, textoDeRecepcion, warehouseName, type CausaSinSalir } from '@megadulces/contracts';
import { ComprasService, type RequisitionDetail, type RequisitionEstado, type RequisitionResumen, type RequisitionRow } from './compras.service';
import type { OcDetalle as OcDetalleDto } from './oc-kepler-pdf';
import { docsDelFreno, porQueNoSalio, salidaDelFreno, surteDe } from './requisicion-en-kepler';
import { PermissionsService } from '../../core/services/permissions.service';
import { Permission } from '../../core/constants/permissions';
import { SidePeekComponent } from '../../shared/components/side-peek/side-peek.component';
import { SucursalPipe } from '../../shared/pipes/sucursal.pipe';
import { LoadStateComponent } from '../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../shared/components/freshness-pill/freshness-pill.component';
import { MetricStripComponent, type MetricStripItem } from '../../shared/components/metric-strip/metric-strip.component';
import { MX_TZ } from '../../core/utils/mx-date';

/**
 * `[PQ.198]` Los traspasos aprobados que no han salido, juntados por por qué. Los que piden una decisión
 * (`repetido`, `error`) traen sus folios; los que esperan solos, por quién surte.
 */
export interface GrupoSinSalir {
  causa: CausaSinSalir;
  n: number;
  texto: string;
  pideDecision: boolean;
  /** Hasta 5, para abrir su ficha. */
  folios: { id: string; folio: string }[];
  masFolios: number;
  /** «Morelia Abastos 8 · Morelia Madero 4», o vacío. */
  porSurte: string;
}

/** Lo que pasa con cada grupo, dicho una vez para todos sus traspasos. */
const TEXTO_SIN_SALIR: Record<CausaSinSalir, string> = {
  repetido: 'quien surte ya tiene un pedido con estos productos: en su ficha decides si se manda de todos modos',
  error: 'no se pudieron escribir en Kepler: en su ficha está el motivo',
  por_confirmar: 'no se sabe si llegaron a Kepler: se le pregunta antes de volver a mandarlos',
  tope: 'esperan: quien surte ya recibió hoy los traspasos que permite su tope diario',
  sin_conexion: 'esperan: el Kepler de quien surte no contestó',
  apagada: 'esperan: la escritura a Kepler de quien surte está apagada',
  por_enviar: 'se están mandando',
};

/** Pura, para probarla sin montar la pantalla. */
export function agruparSinSalir(rows: RequisitionRow[]): GrupoSinSalir[] {
  const surte = (r: RequisitionRow) => r.source_warehouse_name || (r.source_warehouse_code ? warehouseName(r.source_warehouse_code) : 'sin dato');
  return CAUSAS_SIN_SALIR.map((causa) => {
    const rs = rows.filter((r) => causaSinSalir(r.kepler_error) === causa);
    const pideDecision = CAUSAS_QUE_PIDEN_DECISION.has(causa);
    const cuenta = new Map<string, number>();
    for (const r of rs) cuenta.set(surte(r), (cuenta.get(surte(r)) ?? 0) + 1);
    const porSurte = pideDecision || causa === 'por_enviar' ? ''
      : [...cuenta].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([s, n]) => `${s} ${n}`).join(' · ');
    const folios = pideDecision ? rs.slice(0, 5).map((r) => ({ id: r.id, folio: r.folio })) : [];
    return { causa, n: rs.length, texto: TEXTO_SIN_SALIR[causa], pideDecision, folios, masFolios: pideDecision ? Math.max(0, rs.length - 5) : 0, porSurte };
  }).filter((g) => g.n > 0);
}

/** `[PQ.108]` «11 nov, 10:55» en la hora de México, sea cual sea la zona del equipo. */
const FECHA_HORA_MX = new Intl.DateTimeFormat('es-MX', { timeZone: MX_TZ, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/**
 * `[PQ.28]` **«Lo pedido»: lo que salió de Pedido, sin salir de Pedido.**
 *
 * Una sola ventana en lugar de dos pantallas (Edgar, 2026-10-29: «la menor cantidad de interfaces
 * posibles y la menor interacción humana… que todo esté a la mano»; y «abruma a la gente la
 * interfaz»). Antes, después de generar había que ir a Requisiciones —4 pestañas, 2 vistas— a
 * aprobar, y a la ficha de cada una a ver si salió a Kepler.
 *
 * Arriba, SÓLO si hay: lo que espera aprobación (con D1 sólo queda ahí lo que generó alguien sin
 * permiso de autorizar, o lo que frenó un costo movido > 5 %). Abajo: lo reciente, con lo que pasó
 * en Kepler ESCRITO —requisición, OC, recibida o el motivo—. La consulta completa sigue en
 * `/compras/requisiciones` (D3), a un enlace.
 */
@Component({
  selector: 'app-lo-pedido',
  standalone: true,
  imports: [DecimalPipe, NgTemplateOutlet, FormsModule, RouterLink, ButtonModule, InputTextModule, TableModule, SidePeekComponent, SucursalPipe, LoadStateComponent, FreshnessPillComponent, MetricStripComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (visible) {
    <button pButton type="button" class="p-button-sm p-button-text lp-btn" (click)="abrir()"
            [attr.aria-label]="'Lo pedido' + (porAprobar().length ? ', ' + porAprobar().length + ' por aprobar' : '')">
      <span class="p-button-icon p-button-icon-left pi pi-inbox" aria-hidden="true"></span>
      <span class="p-button-label">Lo pedido</span>
      @if (porAprobar().length) { <span class="lp-n">{{ porAprobar().length }} por aprobar</span> }
    </button>

    <app-side-peek [open]="abierto()" (openChange)="abierto.set($event)" [width]="760" title="Lo pedido">
      <!-- dt-scope: el panel es angosto; la tabla responde a SU ancho, no al de la ventana. -->
      <div class="lp dt-scope">
        <div class="lp-top">
          <app-metric-strip [contenedor]="false" [items]="cifras()" [instant]="true" density="compact" ariaLabel="Lo pedido, en cifras"></app-metric-strip>
          <app-freshness-pill measures="fetch" [since]="cargadoEn()" />
        </div>
        <app-load-state [loading]="cargando()" [error]="error()" [isEmpty]="!porAprobar().length && !recientes().length && !totalSinSalir()"
                        emptyTitle="Todavía no hay nada pedido" emptyHint="Lo que generes en Pedido aparece aquí, con su estado en Kepler."
                        (retry)="cargar()">
          @if (porAprobar().length) {
            <section class="lp-sec">
              <div class="lp-sec-h">
                <h3>Por aprobar · {{ dinero(totalPorAprobar()) }} {{ baseTotal() }}</h3>
                @if (puedeAutorizar && !rechazandoTodas()) {
                  <span class="lp-sec-acc">
                    <button pButton type="button" class="p-button-sm" [disabled]="ocupado()" (click)="aprobar(porAprobar())">
                      <span class="p-button-label">Aprobar {{ porAprobar().length === 1 ? 'la' : 'las ' + porAprobar().length }} y enviar a Kepler</span>
                    </button>
                    <!-- [PQ.127] Rechazar TODAS de un golpe (pedido del PM, 2026-11-17: «borrar uno a uno los
                         traspasos es muy tedioso»). Separada de «Aprobar» y en texto: es la destructiva. -->
                    <button pButton type="button" class="p-button-sm p-button-text p-button-danger lp-rech-todas" [disabled]="ocupado()" (click)="pedirRechazarTodas()"
                            [attr.aria-label]="'Rechazar las ' + porAprobar().length + ' por aprobar'">
                      <span class="p-button-label">Rechazar {{ porAprobar().length === 1 ? 'la' : 'las ' + porAprobar().length }}</span>
                    </button>
                  </span>
                }
              </div>
              @if (puedeAutorizar && rechazandoTodas()) {
                <!-- [PQ.127] Lo que pasa, dicho antes y en el mismo lugar (el panel ya es una ventana: sin modal encima). -->
                <div class="lp-rech" role="group" aria-label="Rechazar todas las por aprobar">
                  <p class="lp-rech-p">Vas a rechazar <strong>{{ porAprobar().length }}</strong>: {{ mezclaPorAprobar() }}. {{ notaKeplerPorAprobar() }}
                    @if (deSucursalPorAprobar(); as k) { {{ k === 1 ? 'Una la pidió una sucursal y va' : k + ' las pidieron sucursales y van' }} a ver el motivo. }
                    El motivo queda en cada una con tu nombre y la hora.</p>
                  <div class="lp-rech-f">
                    <input pInputText type="text" class="lp-motivo-todas" [(ngModel)]="motivoTodas" placeholder="Motivo (obligatorio)"
                           aria-label="Motivo para rechazar todas" (keyup.enter)="rechazarTodas()" />
                    <button pButton type="button" class="p-button-sm p-button-danger" [disabled]="ocupado() || !motivoTodas.trim()" (click)="rechazarTodas()">
                      <span class="p-button-label">Sí, rechazar {{ porAprobar().length }}</span>
                    </button>
                    <button pButton type="button" class="p-button-sm p-button-text" [disabled]="ocupado()" (click)="rechazandoTodas.set(false)"><span class="p-button-label">Cancelar</span></button>
                  </div>
                </div>
              }
              @if (!puedeAutorizar) { <p class="lp-muted">Las aprueba quien tiene permiso de autorizar compras.</p> }
              @if (totalPorAprobarN() > porAprobar().length) {
                <!-- [PQ.31] El tope se dice: los botones actúan sobre las que se ven, no sobre «todas». -->
                <p class="lp-muted">Se ven {{ porAprobar().length }} de {{ totalPorAprobarN() | number }}; aprobar o rechazar todas actúa sobre las que se ven.</p>
              }
              <p-table [value]="porAprobar()" dataKey="id" size="small" class="surf-table surf-table--plain">
                <ng-template #body let-r>
                  <tr>
                    <td class="lp-mono"><button type="button" class="lp-folio" [attr.aria-expanded]="detalleDe() === r.id" (click)="verDetalle(r)">{{ r.folio }}</button><span class="lp-quien">{{ quien(r) }}</span></td>
                    <td>{{ r.warehouse_name || (r.warehouse_code | sucursal) }}</td>
                    <td>{{ que(r) }}@if (r.requested_by_branch) { <span class="lp-muted"> · la pidió la sucursal</span> }</td>
                    <td class="lp-r">{{ montoRq(r) }}</td>
                    <td class="lp-acc">
                      @if (puedeAutorizar) {
                        @if (rechazando() === r.id) {
                          <input pInputText type="text" class="lp-motivo" [(ngModel)]="motivo" placeholder="Motivo"
                                 [attr.aria-label]="'Motivo para rechazar ' + r.folio" (keyup.enter)="rechazar(r)" />
                          <button pButton type="button" class="p-button-sm p-button-text p-button-danger" [disabled]="ocupado() || (r.requested_by_branch && !motivo.trim())" (click)="rechazar(r)"><span class="p-button-label">Rechazar</span></button>
                          <button pButton type="button" class="p-button-sm p-button-text" (click)="rechazando.set(null)"><span class="p-button-label">Cancelar</span></button>
                        } @else {
                          <button pButton type="button" class="p-button-sm p-button-text" [disabled]="ocupado()" (click)="aprobar([r])"><span class="p-button-label">Aprobar</span></button>
                          <button pButton type="button" class="p-button-sm p-button-text" [disabled]="ocupado()" (click)="rechazando.set(r.id); motivo = ''"><span class="p-button-label">Rechazar</span></button>
                        }
                      }
                    </td>
                  </tr>
                  @if (detalleDe() === r.id) { <tr><td colspan="5"><ng-container *ngTemplateOutlet="detalleTpl; context: { $implicit: r }"></ng-container></td></tr> }
                </ng-template>
              </p-table>
            </section>
          }

          @if (totalSinSalir()) {
            <!-- [PQ.198] Los traspasos aprobados que no han salido, por qué y qué pasa con ellos. Antes se
                 veían uno por uno en «Lo reciente», revueltos con lo que sí salió. -->
            <section class="lp-sec" aria-labelledby="lp-sin-salir-h">
              <div class="lp-sec-h">
                <h3 id="lp-sin-salir-h">Traspasos aprobados sin salir · {{ totalSinSalir() | number }}</h3>
                <a routerLink="/compras/requisiciones" [queryParams]="{ tab: 'traspasos', kepler: 'sin_documento' }" class="lp-link">Ver {{ totalSinSalir() === 1 ? 'el traspaso' : 'los ' + (totalSinSalir() | number) }}</a>
              </div>
              <ul class="lp-causas">
                @for (g of gruposSinSalir(); track g.causa) {
                  <li [class.lp-causa-decide]="g.pideDecision">
                    <span class="lp-causa-n">{{ g.n | number }}</span>
                    <span class="lp-causa-t">{{ g.texto }}@if (g.porSurte) { <span class="lp-muted"> · {{ g.porSurte }}</span> }
                      @if (g.folios.length) {
                        <span class="lp-causa-folios">
                          @for (f of g.folios; track f.id) { <a class="lp-mono" [routerLink]="['/compras/requisiciones', f.id]">{{ f.folio }}</a> }
                          @if (g.masFolios) { <span class="lp-muted">y {{ g.masFolios | number }} más</span> }
                        </span>
                      }
                    </span>
                  </li>
                }
              </ul>
              <p class="lp-muted">Los que no salgan se cierran solos al terminar el día siguiente a su aprobación, y ya los puedes volver a pedir.</p>
              @if (totalSinSalir() > sinSalir().length) {
                <p class="lp-muted">Se cuentan por causa {{ sinSalir().length | number }} de {{ totalSinSalir() | number }}; el resto, en «Ver los {{ totalSinSalir() | number }}».</p>
              }
            </section>
          }

          <section class="lp-sec">
            <div class="lp-sec-h"><h3>Lo reciente</h3><a routerLink="/compras/requisiciones" class="lp-link">Ver todo</a></div>
            @if (!recientes().length) {
              <p class="lp-muted">Todavía no hay documentos aprobados.</p>
            } @else {
              <p-table [value]="recientes()" dataKey="id" size="small" class="surf-table surf-table--plain">
                <ng-template #header>
                  <tr><th>Folio</th><th>Sucursal</th><th>Qué</th><th class="lp-r" title="Con el IVA y el IEPS de la ficha de Kepler.">Con impuestos</th><th>Estado</th><th>En Kepler</th></tr>
                </ng-template>
                <ng-template #body let-r>
                  <tr>
                    <td class="lp-mono"><button type="button" class="lp-folio" [attr.aria-expanded]="detalleDe() === r.id" (click)="verDetalle(r)">{{ r.folio }}</button><span class="lp-quien">{{ quien(r) }}</span></td>
                    <td>{{ r.warehouse_name || (r.warehouse_code | sucursal) }}</td>
                    <td>{{ que(r) }}</td>
                    <td class="lp-r">{{ montoRq(r) }}</td>
                    <td>{{ estadoFila(r) }}@if (faltanDeLaOc(r); as f) { <div class="lp-sub">{{ f }}</div> }</td>
                    <!-- [PQ.85] El freno de duplicados en DOS piezas: el hecho y, abajo y tenue, qué hacer. Entero
                         era un párrafo de 12 renglones en rojo que partía la tabla (RQ-2026-02269, 2026-11-06). -->
                    <td [class.lp-mal]="malEnKepler(r)" [class.lp-muted]="keplerApagado(r)"><div class="lp-kep">{{ enKepler(r) }}@if (accionKepler(r); as a) { <span class="lp-accion">{{ a }}</span> }</div></td>
                  </tr>
                  @if (detalleDe() === r.id) { <tr><td colspan="6"><ng-container *ngTemplateOutlet="detalleTpl; context: { $implicit: r }"></ng-container></td></tr> }
                </ng-template>
              </p-table>
              @if (totalRecientes() > recientes().length) {
                <p class="lp-muted">Son los {{ recientes().length }} más recientes de {{ totalRecientes() | number }}. El resto, en «Ver todo».</p>
              }
            }
          </section>
        </app-load-state>
      </div>
    </app-side-peek>
    }

    <!-- [PQ.31] El detalle se abre AQUÍ, no en otra pantalla: qué se pidió, para qué sucursal, y
         —si ya hay OC— cuánto de ella entró según Kepler. Antes el folio llevaba a Requisiciones. -->
    <ng-template #detalleTpl let-r>
      <div class="lp-det">
        @if (detalleCargando()) {
          <p class="lp-muted">Cargando el detalle…</p>
        } @else if (detalleError()) {
          <p class="lp-mal">{{ detalleError() }}</p>
        } @else if (detalle(); as d) {
          <table class="lp-t lp-t-det">
            <thead><tr><th>Producto</th><th>Para</th><th class="lp-r">Cajas</th><th class="lp-r" title="Con el IVA y el IEPS de la ficha de Kepler.">Con impuestos</th></tr></thead>
            <tbody>
              @for (l of d.lines; track l.id) {
                <tr>
                  <td>{{ l.nombre }} <span class="lp-muted">{{ l.sku }}</span></td>
                  <td>{{ l.destination_warehouse_name || '—' }}</td>
                  <td class="lp-r">{{ l.final_qty | number:'1.0-2' }}</td>
                  <td class="lp-r">{{ l.line_cost_ci != null ? dinero(l.line_cost_ci) : dinero(l.line_cost) + ' sin IVA' }}</td>
                </tr>
              }
            </tbody>
          </table>
          @if (oc(); as o) {
            <p class="lp-oc">OC {{ o.orden.folio }} en Kepler · {{ o.pct_surtido === null ? 'surtido sin medir' : 'entró ' + (o.pct_surtido | number:'1.0-0') + ' %' }} ({{ dinero(o.recibido) }} de {{ dinero(o.orden.monto) }} con IVA)</p>
          } @else if (ocError()) {
            <p class="lp-muted">OC {{ r.oc_folio }}: {{ ocError() }}</p>
          }
          <a class="lp-link" [routerLink]="['/compras/requisiciones', r.id]">Abrir la ficha completa</a>
        }
      </div>
    </ng-template>
  `,
  styles: [`
    :host { display: inline-block; }
    .lp-top { display: flex; align-items: flex-start; justify-content: space-between; gap: .75rem; }
    .lp-n { margin-left: .4rem; font-weight: 700; color: var(--fg-1); }
    .lp { display: flex; flex-direction: column; gap: var(--sp-6, 1.5rem); }
    .lp-sec-h { display: flex; align-items: center; justify-content: space-between; gap: .75rem; margin-bottom: .5rem; }
    .lp-sec-h h3 { margin: 0; font-size: var(--fs-body); font-weight: 700; color: var(--fg-1); }
    /* [PQ.127] Aprobar y rechazar todas: la destructiva separada (Von Restorff). */
    .lp-sec-acc { display: inline-flex; align-items: center; gap: .3rem; flex-wrap: wrap; justify-content: flex-end; }
    .lp-rech-todas { margin-left: .75rem; }
    .lp-rech { display: flex; flex-direction: column; gap: .4rem; padding: .6rem .75rem; margin-bottom: .5rem;
               border: 1px solid var(--border); border-radius: var(--radius-md, 6px); }
    .lp-rech-p { margin: 0; font-size: var(--fs-sm); line-height: 1.45; color: var(--fg-1); }
    .lp-rech-f { display: flex; align-items: center; gap: .4rem; flex-wrap: wrap; }
    .lp-motivo-todas { flex: 1 1 14rem; min-width: 0; }
    .lp-t { width: 100%; border-collapse: collapse; font-size: var(--fs-sm); font-variant-numeric: tabular-nums; }
    .lp-t th { text-align: left; font-weight: 600; color: var(--fg-2); padding: .35rem .5rem; border-bottom: 1px solid var(--border); }
    .lp-t td { padding: .45rem .5rem; border-bottom: 1px solid var(--border); vertical-align: top; color: var(--fg-1); }
    .lp-r { text-align: right; white-space: nowrap; }
    .lp-mono { font-family: var(--font-mono, ui-monospace, monospace); font-weight: 600; white-space: nowrap; }
    .lp-acc { white-space: nowrap; text-align: right; }
    .lp-motivo { width: 12rem; }
    .lp-muted { color: var(--fg-2); font-size: var(--fs-sm); margin: .25rem 0; }
    .lp-sub { color: var(--fg-2); font-size: var(--fs-xs); }
    .lp-mal { color: var(--bad-fg); }
    /* [PQ.112.8] En angosto la regla global de tablas pone nowrap con !important a toda celda y FIJA la
       ultima columna a la derecha: el motivo de Kepler quedaba en UN renglon de ~2,200 px que tapaba la
       tabla entera (prueba visual del 2026-12-02). No se pelea ese !important: el contenido va en un div
       propio (como .rq-sub en la lista), partido en renglones y angosto, para que el folio se vea al lado.
       Ancho, no tope: con max-width la columna fija cayo a su minimo (100 px) y el motivo medía 553 px de alto. */
    @media (max-width: 48rem) {
      .lp-kep { white-space: normal; width: min(15rem, 46vw); }
    }
    .lp-accion { display: block; margin-top: .15rem; color: var(--fg-2); font-size: var(--fs-sm); }
    .lp-link { font-size: var(--fs-sm); }
    .lp-folio { all: unset; cursor: pointer; font-family: var(--font-mono, ui-monospace, monospace); font-weight: 600; color: var(--fg-1); text-decoration: underline; text-underline-offset: 2px; }
    .lp-folio:focus-visible { outline: 2px solid var(--action); outline-offset: 2px; }
    /* [PQ.108] Quién la mandó y cuándo: terciario, bajo el folio, en letra normal y con quiebre. */
    .lp-quien { display: block; max-width: 13rem; margin-top: .1rem; font-family: var(--font-body); font-weight: 400; white-space: normal; color: var(--fg-2); font-size: var(--fs-xs); }
    .lp-det { padding: .5rem 0 .75rem; display: flex; flex-direction: column; gap: .5rem; }
    .lp-t-det { width: 100%; border-collapse: collapse; font-size: var(--fs-xs); }
    .lp-t-det th, .lp-t-det td { padding: .25rem .4rem; text-align: left; border-bottom: 1px solid var(--border); }
    .lp-oc { margin: 0; font-size: var(--fs-sm); color: var(--fg-1); }
    /* [PQ.198] Una línea por causa: el número primero, en tabular; lo que pide decisión, en rojo y con sus folios. */
    .lp-causas { list-style: none; margin: 0 0 var(--sp-2) 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-2); }
    .lp-causas li { display: flex; align-items: baseline; gap: var(--sp-2); font-size: var(--fs-sm); color: var(--fg-1); }
    .lp-causa-n { min-width: 2.5rem; text-align: right; font-weight: 700; font-variant-numeric: tabular-nums; }
    .lp-causa-t { flex: 1 1 auto; min-width: 0; line-height: 1.45; }
    .lp-causa-decide .lp-causa-n, .lp-causa-decide .lp-causa-t { color: var(--bad-fg); }
    .lp-causa-folios { display: inline-flex; flex-wrap: wrap; gap: var(--sp-1) var(--sp-2); margin-left: var(--sp-1); }
    .lp-causa-folios a { color: var(--fg-1); text-decoration: underline; text-underline-offset: 2px; }
    /* [PQ.198] Con el dedo, los enlaces de la sección llegan a la medida táctil (prueba visual del 17-dic: medían
       20 px de alto en el Fold 7 y en el celular). --tap-min vale 0 con mouse y 44 px con el dedo. */
    .lp-causa-folios a, .lp-sec-h .lp-link { display: inline-flex; align-items: center; min-height: var(--tap-min); }
  `],
})
export class LoPedidoComponent {
  private readonly api = inject(ComprasService);
  private readonly toast = inject(MessageService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly perms = inject(PermissionsService);
  /** Mismo criterio que la bandeja: la clave, o el god-mode de plataforma (ADR-054). */
  readonly puedeAutorizar = this.perms.isAdmin() || this.perms.has(Permission.COMPRAS_REQUISICIONES_AUTORIZAR);
  /** Sin `COMPRAS_REQUISICIONES_VER` el endpoint contesta 403: no se ofrece lo que no se puede ver. */
  readonly visible = this.perms.isAdmin() || this.perms.has(Permission.COMPRAS_REQUISICIONES_VER);

  readonly abierto = signal(false);
  readonly cargando = signal(false);
  readonly ocupado = signal(false);
  readonly error = signal<string | null>(null);
  readonly cargadoEn = signal<Date | null>(null);
  readonly porAprobar = signal<RequisitionRow[]>([]);
  readonly recientes = signal<RequisitionRow[]>([]);
  readonly totalRecientes = signal(0);
  /** `[PQ.198]` Los traspasos aprobados sin folio en Kepler (hasta 200) y cuántos son en total. */
  readonly sinSalir = signal<RequisitionRow[]>([]);
  readonly totalSinSalir = signal(0);
  readonly gruposSinSalir = computed<GrupoSinSalir[]>(() => agruparSinSalir(this.sinSalir()));
  readonly rechazando = signal<string | null>(null);
  motivo = '';
  /**
   * `[PQ.127]` Rechazar TODAS las que se ven por aprobar (pedido del PM, 2026-11-17: «borrar uno a
   * uno los traspasos es muy tedioso»). El motivo es obligatorio, como en «Rechazar lote» (PQ.126):
   * la base sólo guarda quién y cuándo si hay motivo, y los 153 rechazos a mano de 30 días quedaron
   * sin ninguno de los dos.
   */
  readonly rechazandoTodas = signal(false);
  motivoTodas = '';
  /** «22 traspasos» · «3 compras y 19 traspasos»: qué se va, dicho antes de mandarlo. */
  readonly mezclaPorAprobar = computed<string>(() => {
    const rs = this.porAprobar();
    const tr = rs.filter((r) => r.source_type === 'branch').length;
    const co = rs.length - tr;
    const t = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
    return [co ? t(co, 'compra', 'compras') : '', tr ? t(tr, 'traspaso', 'traspasos') : ''].filter(Boolean).join(' y ');
  });
  /** Rechazar aquí no cancela allá: si alguna ya tiene folio en Kepler, se dice. */
  readonly notaKeplerPorAprobar = computed<string>(() => {
    const k = this.porAprobar().filter((r) => !!r.kepler_folio).length;
    return k === 0 ? 'No toca Kepler: ninguna está allá todavía.'
      : `${k} ya ${k === 1 ? 'tiene folio en Kepler y allá sigue viva' : 'tienen folio en Kepler y allá siguen vivas'}: rechazarla aquí no la cancela allá.`;
  });
  readonly deSucursalPorAprobar = computed<number>(() => this.porAprobar().filter((r) => r.requested_by_branch).length);
  // [PQ.164]/[PQ.165] Con impuestos si el servidor los midió en TODAS; si falta alguno, el sin IVA, dicho.
  private readonly ciCompleto = computed(() => this.porAprobar().every((r) => r.total_cost_ci != null));
  readonly totalPorAprobar = computed(() => this.porAprobar().reduce((a, r) =>
    a + (Number(this.ciCompleto() ? r.total_cost_ci : r.total_cost) || 0), 0));
  baseTotal(): string { return this.ciCompleto() ? 'con impuestos' : 'sin IVA'; }
  /** [PQ.165] Cada monto dice su base: con impuestos (medido) o sin IVA (cuando no se midió). */
  montoRq(r: RequisitionRow): string {
    return r.total_cost_ci != null ? this.dinero(r.total_cost_ci) : `${this.dinero(r.total_cost)} sin IVA`;
  }
  /** `[PQ.31]` Cuántas esperan aprobación en TODO el universo (el listado trae a lo más 200). */
  readonly totalPorAprobarN = signal(0);
  /** `[PQ.31]` El resumen por estado de las COMPRAS, sobre todas (no sobre la ventana de 100). */
  readonly resumenCompras = signal<RequisitionResumen[] | null>(null);
  /**
   * El veredicto primero (Q.1), sin color. `[PQ.31]` Auditoría 2026-10-29: la versión anterior
   * contaba sobre las 100 recientes sin decirlo («Recibidas 0» con 34 en prod) y mezclaba traspasos
   * en «Aprobadas sin OC» (70 de 73), que nunca llevan OC. Ahora: sólo COMPRAS, y sobre todas.
   */
  readonly cifras = computed<MetricStripItem[]>(() => {
    const res = this.resumenCompras();
    const n = (e: RequisitionEstado): number | string => (res ? (res.find((x) => x.estado === e)?.n ?? 0) : '—');
    const sinMedir = res ? {} : { state: 'no_medido' as const, stateNote: 'El servidor no mandó el resumen de compras.' };
    return [
      { label: 'Por aprobar', value: this.totalPorAprobarN(), sub: `${this.dinero(this.totalPorAprobar())} ${this.baseTotal()}` },
      { label: 'Compras aprobadas sin OC', value: n('approved'), ...sinMedir },
      { label: 'Compras ordenadas', value: n('ordered'), ...sinMedir },
      { label: 'Compras recibidas', value: n('received'), ...this.subRecibidas(res), ...sinMedir },
    ];
  });

  /** `[PQ.112.4]` V0: cuántas compras recibidas tienen renglones de su OC sin llegar en Kepler, sobre todas. */
  private subRecibidas(res: RequisitionResumen[] | null): { sub?: string } {
    const rc = res?.find((x) => x.estado === 'received');
    if (!rc || rc.n_parcial == null) return {};
    const partes = [rc.n_parcial ? `${rc.n_parcial} con renglones sin llegar` : '', rc.n_sin_dato ? `${rc.n_sin_dato} sin dato de lo que llegó` : ''].filter(Boolean);
    return partes.length ? { sub: partes.join(' · ') } : {};
  }

  // `[PQ.31]` El detalle de una fila, abierto AQUÍ (antes el folio llevaba a otra pantalla).
  readonly detalleDe = signal<string | null>(null);
  readonly detalle = signal<RequisitionDetail | null>(null);
  readonly detalleCargando = signal(false);
  readonly detalleError = signal<string | null>(null);
  readonly oc = signal<OcDetalleDto | null>(null);
  readonly ocError = signal<string | null>(null);

  constructor() {
    this.cargar();
    // `[PQ.35]` El aviso de la campana trae `?lo_pedido=1`: la ventana se abre sola, sin otro clic.
    // Por suscripción y no por snapshot: si ya estás en Pedido, Angular no vuelve a crear la página.
    inject(ActivatedRoute).queryParamMap.pipe(takeUntilDestroyed()).subscribe((q) => {
      if (q.get('lo_pedido') === '1') this.abrir();
    });
  }

  abrir(): void { if (!this.visible) return; this.abierto.set(true); this.cargar(); }
  /** Lo llama Pedido después de generar un lote: el conteo del botón se pone al día. */
  refrescar(): void { this.cargar(); }

  cargar(): void {
    if (!this.visible) return;
    this.cargando.set(this.cargadoEn() === null);
    this.error.set(null);
    forkJoin({
      pend: this.api.listRequisitions({ estado: 'pending_approval', pageSize: 200 }),
      todo: this.api.listRequisitions({ pageSize: 100 }),
      compras: this.api.listRequisitions({ source_type: 'supplier', pageSize: 1 }),
      // `[PQ.198]` Lo aprobado que no salió: el mismo filtro que «Ver los N» en Requisiciones.
      sinSalir: this.api.listRequisitions({ source_type: 'branch', kepler: 'sin_documento', pageSize: 200 }),
    }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: ({ pend, todo, compras, sinSalir }) => {
        this.sinSalir.set(sinSalir.rows);
        this.totalSinSalir.set(Math.max(sinSalir.rows.length, sinSalir.total || 0));
        this.porAprobar.set(pend.rows);
        this.totalPorAprobarN.set(Math.max(pend.rows.length, pend.total || 0));
        this.resumenCompras.set(Array.isArray(compras.resumen) ? compras.resumen : null);
        const rec = todo.rows.filter((r) => r.estado !== 'pending_approval' && r.estado !== 'draft');
        this.recientes.set(rec);
        this.totalRecientes.set(Math.max(rec.length, (todo.total || 0) - (pend.total || 0)));
        this.cargadoEn.set(new Date());
        this.cargando.set(false);
      },
      error: (e) => { this.cargando.set(false); this.error.set(e?.error?.message || 'error del servidor'); },
    });
  }

  /** Abre (o cierra) el detalle de una fila dentro de la ventana; si hay OC, trae cuánto entró. */
  verDetalle(r: RequisitionRow): void {
    if (this.detalleDe() === r.id) { this.detalleDe.set(null); return; }
    this.detalleDe.set(r.id);
    this.detalle.set(null); this.detalleError.set(null); this.oc.set(null); this.ocError.set(null);
    this.detalleCargando.set(true);
    this.api.getRequisition(r.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => { if (this.detalleDe() === r.id) { this.detalle.set(d); this.detalleCargando.set(false); } },
      error: () => { this.detalleCargando.set(false); this.detalleError.set('No se pudo traer el detalle. Vuelve a intentar.'); },
    });
    if (r.source_type !== 'branch' && r.oc_sucursal && r.oc_folio) {
      this.api.openPurchaseOrderDetail(r.oc_sucursal, r.oc_folio).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (o) => { if (this.detalleDe() === r.id) this.oc.set(o); },
        error: () => { if (this.detalleDe() === r.id) this.ocError.set('no se pudo leer su surtido en Kepler'); },
      });
    }
  }

  aprobar(rs: RequisitionRow[]): void {
    if (!rs.length) return;
    this.ocupado.set(true);
    const folio = new Map(rs.map((r) => [r.id, r.folio] as const));
    this.api.bulkRequisiciones(rs.map((r) => r.id), 'approve').pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.ocupado.set(false);
        // `[PQ.198]` El lote contesta antes de terminar de mandar (`empujarLoteAKepler` corre después): no se
        // promete «en camino». Lo que no salga se ve aquí mismo, en «Traspasos aprobados sin salir» o en
        // «Lo reciente», con su motivo.
        this.toast.add({
          severity: r.fallas.length ? 'warn' : 'success', life: 10000,
          summary: r.hechas ? `${r.hechas} aprobada(s): se están mandando a Kepler. Lo que no salga aparece aquí, con su motivo` : 'Nada se aprobó',
          detail: r.fallas.map((f) => `${folio.get(f.id) ?? f.id}: ${f.motivo}`).join(' · ') || undefined,
        });
        this.cargar();
      },
      error: (e) => { this.ocupado.set(false); this.toast.add({ severity: 'error', life: 12000, summary: 'No se aprobó', detail: e?.error?.message || 'error del servidor' }); },
    });
  }

  rechazar(r: RequisitionRow): void {
    const m = this.motivo.trim();
    if (r.requested_by_branch && !m) return;
    this.ocupado.set(true);
    this.api.bulkRequisiciones([r.id], 'reject', m || null).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (x) => {
        this.ocupado.set(false); this.rechazando.set(null);
        if (x.fallas.length) this.toast.add({ severity: 'error', life: 12000, summary: `${r.folio} no se rechazó`, detail: x.fallas[0].motivo });
        this.cargar();
      },
      error: (e) => { this.ocupado.set(false); this.toast.add({ severity: 'error', life: 12000, summary: 'No se rechazó', detail: e?.error?.message || 'error del servidor' }); },
    });
  }

  /** `[PQ.127]` Abre la franja de «Rechazar todas»; nada se manda hasta confirmar con motivo. */
  pedirRechazarTodas(): void {
    if (!this.porAprobar().length || this.ocupado()) return;
    this.motivoTodas = '';
    this.rechazando.set(null);
    this.rechazandoTodas.set(true);
  }

  /** `[PQ.127]` Rechaza TODAS las que se ven, en una llamada; lo que no pasa se dice por folio. */
  rechazarTodas(): void {
    const rs = this.porAprobar();
    const m = this.motivoTodas.trim();
    if (!rs.length || !m || this.ocupado()) return;
    this.ocupado.set(true);
    const folio = new Map(rs.map((r) => [r.id, r.folio] as const));
    this.api.bulkRequisiciones(rs.map((r) => r.id), 'reject', m).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (x) => {
        this.ocupado.set(false); this.rechazandoTodas.set(false); this.motivoTodas = '';
        this.toast.add({
          severity: x.fallas.length ? 'warn' : 'success', life: x.fallas.length ? 15000 : 6000,
          summary: x.hechas ? `${x.hechas} rechazada(s)` : 'Nada se rechazó',
          detail: x.fallas.map((f) => `${folio.get(f.id) ?? f.id}: ${f.motivo}`).join(' · ') || undefined,
        });
        this.cargar();
      },
      error: (e) => { this.ocupado.set(false); this.toast.add({ severity: 'error', life: 12000, summary: 'No se rechazó', detail: e?.error?.message || 'error del servidor' }); },
    });
  }

  /**
   * `[PQ.108]` Quién la mandó, de qué sucursal es esa persona y a qué hora (Edgar, 2026-11-11). La
   * hora se FORMATEA en la zona de México; no se compara con el reloj del navegador (VP.0).
   * Sin autor se dice, no se calla (ADR-056). La sucursal es la de la PERSONA, por eso «de»: la del
   * documento ya está en su columna.
   */
  quien(r: RequisitionRow): string {
    const hora = r.created_at ? FECHA_HORA_MX.format(new Date(r.created_at)) : null;
    const persona = r.created_by_name
      ? `la mandó ${r.created_by_name}${r.created_by_warehouse_name ? `, de ${r.created_by_warehouse_name}` : ''}`
      : 'sin autor registrado';
    return hora ? `${persona} · ${hora}` : persona;
  }

  que(r: RequisitionRow): string {
    return r.source_type === 'branch'
      ? `Traspaso desde ${r.source_warehouse_name || r.source_warehouse_code || 'otra sucursal'}`
      : (r.supplier_name || 'Varios proveedores');
  }

  /** `[PQ.112.4]` V0: el mismo rótulo que la bandeja — «Recibida» sola quiere decir que llegó todo. */
  estadoFila(r: RequisitionRow): string {
    // `[PQ.198]` Lo que cerró el sistema porque no salió a tiempo no es «Cancelada» por alguien.
    if (cerradoPorNoSalir(r)) return 'No salió';
    return r.estado === 'received' ? rotuloRecibida(r.recepcion_oc) : this.estado(r.estado);
  }

  /** `[PQ.198]` Un traspaso aprobado que todavía no tiene folio en Kepler. */
  private traspasoSinSalir(r: RequisitionRow): boolean {
    return r.source_type === 'branch' && r.estado === 'approved' && !r.kepler_folio;
  }
  faltanDeLaOc(r: RequisitionRow): string | null {
    return r.estado === 'received' ? textoDeRecepcion(r.recepcion_oc) : null;
  }

  estado(e: RequisitionEstado): string {
    return ({ draft: 'Borrador', pending_approval: 'Por aprobar', approved: 'Aprobada', ordered: 'Ordenada', received: 'Recibida', cancelled: 'Cancelada' } as const)[e] ?? e;
  }

  /**
   * Rojo SÓLO para lo que no salió y hay que arreglar. `[PQ.198]` Un traspaso que espera solo (tope, Kepler
   * sin contestar, por confirmar) no es para arreglar; lo que cerró el sistema, tampoco: ya se cerró.
   */
  malEnKepler(r: RequisitionRow): boolean {
    if (cerradoPorNoSalir(r)) return false;
    if (this.traspasoSinSalir(r) && !this.keplerApagado(r)) return CAUSAS_QUE_PIDEN_DECISION.has(causaSinSalir(r.kepler_error));
    return !!r.kepler_error && !r.kepler_folio && !r.oc_folio && !this.keplerApagado(r);
  }

  /**
   * `[PQ.31]` Un apagado sistémico no es una falla de la fila (misma regla que la bandeja, PQ.14).
   * Auditoría 2026-10-29: 68 de las 100 filas recientes eran traspasos con la escritura apagada,
   * pintados en rojo como si cada uno hubiera fallado.
   */
  keplerApagado(r: RequisitionRow): boolean {
    return !r.kepler_folio && !!r.kepler_error && /apagad|sin configurar/i.test(r.kepler_error);
  }

  /**
   * `[PQ.85]` ¿Lo detuvo el freno de duplicados (PQ.70/PQ.83)? Devuelve qué documento de Kepler lo
   * detuvo, tal como lo escribió el servidor («requisición 0003143 del 04-11 (la mandó la Suite con la
   * RQ-2026-02055)»), o `null`. Lee los dos textos que el servidor ha escrito: el de PQ.83 y el
   * anterior («…hecha fuera de la Suite»), que sigue en las filas que nadie ha reintentado.
   */
  frenoKepler(r: RequisitionRow): string | null {
    // [PQ.175] Ya ligada a su OC, el aviso guardado dejó de ser cierto (RQ-2026-03755 → 00/0007580).
    if (r.kepler_folio || r.oc_folio) return null;
    // [PQ.174] La misma lectura que la ficha y la bandeja (requisicion-en-kepler.ts).
    return docsDelFreno(r.kepler_error);
  }
  /** `[PQ.85]` La acción del freno, en una línea: lo demás del mensaje ya está en el hecho. */
  accionKepler(r: RequisitionRow): string | null {
    // [PQ.174] La salida que escribió el servidor: sólo él sabe si hay una OC libre a la cual ligarla.
    if (!this.frenoKepler(r)) return null;
    return salidaDelFreno(r.kepler_error) ?? 'Abre la requisición para ver qué la frena y qué hacer.';
  }

  /** Lo que pasó en Kepler, en palabras. El motivo de una falla va completo: es lo que hay que arreglar. */
  enKepler(r: RequisitionRow): string {
    // En Kepler el traspaso es un PEDIDO (U-D-40), no una requisición (X-A-30).
    if (r.kepler_folio) return r.source_type === 'branch'
      ? `Pedido ${r.kepler_folio}`
      : `Requisición ${r.kepler_folio}${r.oc_folio ? ` · OC ${r.oc_folio}` : ' · sin OC todavía'}`;
    if (r.oc_folio) return `OC ${r.oc_folio}`;
    if (cerradoPorNoSalir(r)) return 'Se cerró sin salir: si hace falta, se vuelve a pedir';
    if (this.keplerApagado(r)) return 'sale cuando se encienda su escritura a Kepler';
    // `[PQ.198]` El traspaso aprobado sin folio dice por qué, con el nombre de quien surte.
    if (this.traspasoSinSalir(r)) {
      return porQueNoSalio(causaSinSalir(r.kepler_error), surteDe(r), r.kepler_error);
    }
    const freno = this.frenoKepler(r);
    if (freno) return `Detenida: Kepler ya tiene la ${freno}.`;
    if (r.kepler_error) return r.kepler_error;
    if (r.estado === 'approved') return 'por enviar';
    if (r.estado === 'cancelled') return '—';
    return 'sin dato';
  }

  dinero(n: number | string | null | undefined): string {
    return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 }).format(Number(n) || 0);
  }
}
