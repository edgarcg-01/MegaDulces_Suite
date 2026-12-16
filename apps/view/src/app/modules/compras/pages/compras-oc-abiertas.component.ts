import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { Table, TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { SelectModule } from 'primeng/select';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { ToastModule } from 'primeng/toast';
import { MessageService } from 'primeng/api';
import { HttpClient } from '@angular/common/http';
import { Subscription } from 'rxjs';
import {
  CLASES_OC, CLASE_OC_ACCION, CLASE_OC_LABEL, ClaseOc, clasificarOc,
  OC_NOTA_MAX, OC_SEGUIMIENTO_ESTATUS, OC_SEGUIMIENTO_LABEL, OC_SIN_REVISAR, OcSeguimientoEstatus,
  notaObligatoria, validarSeguimiento,
  OC_CANCELAR_MOTIVO_MIN, type OcCancelacionDisponibleDto, type OcCancelacionDto,
  OC_EDITAR_MOTIVO_MIN, type OcEdicionDisponibleDto, type OcEdicionDto, type OcEdicionRenglonDto,
  anticiposDeOc, ETAPA_ANTICIPO_TEXTO, PERMISOS_PEDIR_ANTICIPO, type AnticipoSolicitadoRow, type EtapaSolicitudAnticipo,
  type ReparticionCompraDto,
} from '@megadulces/contracts';
import { PedirAnticipoDialogComponent } from '../../finanzas/components/pedir-anticipo-dialog.component';
import { OcFacturasProveedorComponent } from '../components/oc-facturas-proveedor.component';
import { environment } from '../../../../environments/environment';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { ComprasService, OpenOcRow, OpenOcResponse } from '../compras.service';
import { generarOcPdf, OcDetalle } from '../oc-kepler-pdf';
import { ESTATUS_KEPLER } from '../oc-kepler';
import { cj, generarReparticionPdf, textoEdicion, textoEnUnidad } from '../reparticion-pdf';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { RouterLink } from '@angular/router';
import { PageTabsComponent } from '../../../shared/components/page-tabs/page-tabs.component';
import { SEGUIMIENTO_COMPRA_TABS } from '../seguimiento-compra-tabs';
import { coincideOc, origenOc, ORIGEN_OC_LABEL, type OrigenOc } from '../oc-abiertas-filtros';

/**
 * `[RA-PRO.69]` La fila con su clase ya resuelta.
 *
 * `clasificarOc()` es una funcion, y una columna ordenable necesita un CAMPO: `pSortableColumn`
 * ordena por propiedad del objeto, no por el resultado de llamar algo. Por eso la clase se
 * materializa al armar la fila en vez de calcularse en el template.
 */
type FilaOc = OpenOcRow & { _clase: ClaseOc; _claseLabel: string };

/**
 * RA-PRO.45 — Órdenes de compra abiertas en Kepler (X-A-35 sin X-A-40), por antigüedad.
 *
 * La vista INVERSA de la columna "En camino" del pedido. En Kepler la OC se captura al recibir
 * (81% del CEDIS cierra el mismo día), así que una que sigue abierta no es pipeline: es un
 * documento estancado que hay que cerrar o cancelar. El motor ya dejó de creerles —esta pantalla
 * es para que alguien las barra del ERP—.
 *
 * Superficie Operations (PrimeNG denso, quiet-luxury).
 */
@Component({
  selector: 'app-compras-oc-abiertas',
  standalone: true,
  imports: [CommonModule, FormsModule, ButtonModule, TableModule, TagModule, SelectModule, DialogModule, InputTextModule, ToastModule, SidePeekComponent, PageTabsComponent, SucursalPipe, RouterLink,
    PedirAnticipoDialogComponent, OcFacturasProveedorComponent],
  // [PGP.143] El formulario de anticipo avisa con el MessageService de la pantalla que lo contiene.
  providers: [MessageService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-toast />
    <!-- [PGP.143] El MISMO formulario que el Calendario de pagos y Anticipos; aquí se abre con la orden ya elegida. -->
    <app-pedir-anticipo-dialog #pedirAnt (pedido)="cargarAnticipos()" />
    <div class="surf-page in oa-page">
      <header class="surf-page-head">
        <div class="surf-page-head-text">
          <h1>Órdenes abiertas en Kepler</h1>
          <p class="surf-page-sub">Órdenes de compra sin orden de entrada. En Kepler la orden se captura al recibir, así que una que lleva semanas abierta casi nunca se surte: hay que cerrarla o cancelarla.</p>
        </div>
      </header>

      <app-page-tabs [tabs]="apartadoTabs" />

      <!-- [RA-PRO.70] Aca habia una tira de CINCO mosaicos. Medido sobre esta misma pantalla:
             · "Ordenes abiertas" repetia un numero que ya estaba en otros CINCO lugares
               (el contador, los dos chips "Todas", el aviso de truncado y el estado vacio).
             · "Valor en papel" y "Se espera que llegue" los da ahora el pie de la tabla, que
               ademas sigue al filtro y queda fijo al hacer scroll: el mosaico decia otra cosa.
             · "Para barrer (+30 d)" publicaba un umbral REFUTADO: la mediana real de entrega
               es 0 dias y el p90 son 4 (5,784 ordenes ya recibidas). Marcar a los 30 avisa
               cuando ya solo llega el 19.7%. No se reemplaza por un numero nuevo hasta tener
               el ritmo por proveedor (bloqueado por mv_supplier_fill_rate).
           Queda lo unico que no vive en ningun otro lado y es la razon de la pantalla, en una
           linea sobria: DESIGN.md SS518 pide cards solo para KPIs minimal, y un mosaico que
           repite no es minimal, es ruido con borde. -->
      <p class="oa-lede">
        @if (clasifOk()) {
          @if (muertas()) {
            De las {{ total() | number }} abiertas,
            <b class="oa-bad">{{ muertas() | number }} por {{ money(valorMuertas()) }} con IVA no van a salir solas</b>
            <span class="oa-muted">— el ERP ya las cerró o su vale está cancelado. Hay que ir a Kepler.</span>
          } @else {
            Las {{ total() | number }} órdenes abiertas siguen vivas:
            <span class="oa-muted">ninguna quedó de papel.</span>
          }
        } @else {
          {{ total() | number }} órdenes abiertas.
          <span class="oa-muted" title="La vista analytics.erp_purchase_orders todavía no trae estado_cadena.">Cuáles ya no van a moverse: <b>sin medir</b> (falta la migración de la cadena).</span>
        }
      </p>

      <div class="oa-filters">
        <!-- [PQ.84] Encontrar UNA orden: por su folio, por la requisición de la que salió (Suite o
             Kepler) o por proveedor. Filtra lo que la tabla ya trajo; no vuelve al servidor. -->
        <span class="oa-buscar">
          <i class="pi pi-search" aria-hidden="true"></i>
          <input pInputText type="search" [ngModel]="fBuscar()" (ngModelChange)="fBuscar.set($event); syncUrl()"
                 placeholder="Folio de OC, requisición o proveedor" aria-label="Buscar por folio de OC, requisición o proveedor"
                 autocomplete="off" class="oa-buscar-in" />
        </span>
        <p-select [options]="origenOpts()" [ngModel]="fOrigen()" (ngModelChange)="fOrigen.set($event ?? ''); syncUrl()"
                  optionLabel="label" optionValue="value" placeholder="Cualquier origen" [showClear]="true"
                  styleClass="oa-sel" appendTo="body" ariaLabel="De qué requisición salió"></p-select>
        <p-select [options]="edadOpts" [(ngModel)]="fMinDays" (onChange)="reload(); syncUrl()"
                  optionLabel="label" optionValue="value" styleClass="oa-sel" appendTo="body"></p-select>
        <p-select [options]="sucOpts()" [(ngModel)]="fSuc" (onChange)="reload(); syncUrl()"
                  optionLabel="label" optionValue="value" placeholder="Todas las sucursales"
                  [showClear]="true" styleClass="oa-sel" appendTo="body"></p-select>
        <button pButton type="button" class="p-button-sm p-button-text" (click)="reload()">
          <span class="p-button-icon p-button-icon-left pi pi-refresh" aria-hidden="true"></span>
          <span class="p-button-label">Actualizar</span>
        </button>
        <!-- [RA-PRO.69] Con un chip puesto decia "296 de 296" mientras la tabla mostraba 10. -->
        <span class="oa-count">
          @if (filtrado()) {
            {{ filas().length | number }} filtradas de {{ mostradas() | number }}
          } @else {
            {{ mostradas() | number }} de {{ total() | number }}@if (totalMinimo()) {+}
          }
        </span>
      </div>

      <!-- [RA-PRO.67] Por qué sigue abierta. Cada clase la resuelve gente distinta, así que el
           chip lleva la acción en el title: el nombre solo no dice a quién le toca. -->
      @if (clasifOk()) {
        <div class="oa-seg-bar" role="group" aria-label="Filtrar por motivo">
          <span class="oa-seg-lbl">Por qué sigue abierta</span>
          <button type="button" class="oa-seg-chip" [class.oa-seg-on]="fClase() === ''"
                  [attr.aria-pressed]="fClase() === ''" (click)="fClase.set(''); syncUrl()">
            Todas <b>{{ total() | number }}</b>
          </button>
          @for (c of claseOpts; track c.value) {
            <button type="button" class="oa-seg-chip" [class.oa-seg-on]="fClase() === c.value"
                    [attr.aria-pressed]="fClase() === c.value" (click)="fClase.set(c.value); syncUrl()"
                    [attr.data-clase]="c.value" [title]="c.accion">
              {{ c.label }} <b>{{ (porClase()[c.value] ?? 0) | number }}</b>
            </button>
          }
        </div>
      }

      <!-- [RA-PRO.62] Conteo por estatus de seguimiento (sobre TODAS las órdenes) que además filtra la tabla. -->
      <div class="oa-seg-bar" role="group" aria-label="Filtrar por estatus de seguimiento">
        <span class="oa-seg-lbl">Seguimiento</span>
        <button type="button" class="oa-seg-chip" [class.oa-seg-on]="fSeg() === ''" [attr.aria-pressed]="fSeg() === ''" (click)="fSeg.set(''); syncUrl()">
          Por surtir <b>{{ (total() - noSurtidas()) | number }}</b>
        </button>
        @for (s of segOpts; track s.value) {
          <button type="button" class="oa-seg-chip" [class.oa-seg-on]="fSeg() === s.value" [attr.aria-pressed]="fSeg() === s.value" (click)="fSeg.set(s.value); syncUrl()"
                  [attr.data-seg]="s.value">
            {{ s.label }} <b>{{ (porSeguimiento()[s.value] ?? 0) | number }}</b>
          </button>
        }
      </div>

      <!-- [PQ.29] Ocultarlas no las cancela en Kepler: se dice, a la vista.
           [PQ.110] El texto anterior decía que TODAS tenían su vale de entrada abierto. Medido el
           2026-11-13: sólo 21 de 160 lo tienen; lo que sigue vivo en Kepler casi siempre es la OC
           misma, y ésa se cancela desde su detalle. -->
      @if (noSurtidas() > 0 && fSeg() !== 'no_surtida_cancelada') {
        <p class="oa-aviso" role="status">
          <span class="pi pi-info-circle" aria-hidden="true"></span>
          <span>
            {{ noSurtidas() | number }} marcadas «No surtida / cancelada» no se cuentan como abiertas, pero en Kepler siguen abiertas.
            @if (canCancelar) { Desde el detalle de cada una se cancela en Kepler; las que ya tienen vale de entrada se cancelan en Kepler. }
            @else { Hay que cancelarlas en Kepler. }
            <button type="button" class="oa-aviso-btn" (click)="fSeg.set('no_surtida_cancelada'); syncUrl()">Verlas</button>
          </span>
        </p>
      }

      <!-- [RA-PRO.60] El recorte se DECLARA: antes la tabla cortaba en 500 y los indicadores se
           calculaban sobre esos 500, sin decir nada. Ahora los indicadores cuentan todas. -->
      @if (truncado()) {
        <p class="oa-aviso" role="status">
          <span class="pi pi-info-circle" aria-hidden="true"></span>
          La tabla muestra las {{ mostradas() | number }} órdenes más antiguas de {{ total() | number }}@if (totalMinimo()) {+}.
          Los indicadores de arriba cuentan todas. Filtra por sucursal o antigüedad para ver el resto.
          @if (fSeg()) { El filtro de seguimiento sólo recorre las órdenes mostradas: puede haber más con ese estatus fuera de la tabla (el número del botón sí cuenta todas). }
          @if (fBuscar() || fOrigen()) { La búsqueda y el origen también recorren sólo las órdenes mostradas. }
        </p>
      }
      @if (pdfError() && !peekOpen()) {
        <p class="oa-aviso oa-aviso-err" role="alert">
          <span class="pi pi-exclamation-triangle" aria-hidden="true"></span> {{ pdfError() }}
        </p>
      }

      <!-- [RA-PRO.69] DESIGN_TABLES SS6: las columnas son CAMPOS de un registro (no un pivote),
           asi que en estrecho la tabla APILA. El .dt-scope del contenedor no es decorativo:
           sin el, el CSS de apilado es inerte y la pantalla se rompe con el build en verde.
           sortField/sortOrder arrancan en el MISMO orden que manda el servidor: [PQ.30] de la más
           nueva a la más vieja (fecha DESC), que es la que se busca al salir una orden. -->
      <div class="dt-scope">
      <!-- [UIM.8] Apilada, el encabezado desaparece y con él ordenar: esta barra repite sus siete campos y llama al mismo
           sort() de la tabla (el estado es el de la tabla, así que encabezado y barra nunca discrepan). Es la barra
           .dt-orden de dense-table.css: sólo existe apilada. -->
      <div class="dt-orden" role="group" aria-label="Ordenar la lista">
        <span>Ordenar</span>
        @for (o of ordenesMovil; track o.campo) {
          <button type="button" class="surf-sort" (click)="ordenarMovil(o.campo, $event)" [attr.aria-pressed]="tablaOc()?.sortField === o.campo">
            {{ o.texto }} <i [class]="ordenIcono(o.campo)" aria-hidden="true"></i>
          </button>
        }
      </div>
      <!-- [UIM.8] dt-stack va en class: p-table de PrimeNG 22 no tiene styleClass y nunca apiló. Lo que queda en
           styleClass sigue sin aplicarse (deuda de AUDITORIA, styleClass en p-table). -->
      <p-table #tabla [value]="filas()" [loading]="loading()" [scrollable]="true" scrollHeight="flex"
               sortField="fecha_oc" [sortOrder]="-1"
               [tableStyle]="{ 'min-width': '68rem' }"
               class="dt-stack dt-aire" styleClass="p-datatable-sm oa-table"
               [attr.aria-label]="'Órdenes de compra abiertas en Kepler'">
        <!-- [PQ.28] Regla del PM (2026-10-29): «abruma a la gente la interfaz». La fila tenía ~12
             piezas y 5 en color (estatus rojo, motivo naranja, días y «0 %» en rojo, pastilla roja),
             y tres de ellas decían lo mismo. Ahora: el estado en UNA columna y en palabras; la
             sucursal por nombre; rojo sólo para la que lleva más de 30 días (pide acción); líneas,
             PDF y el cambio de seguimiento en el panel lateral, que abre la fila. -->
        <ng-template #header>
          <tr>
            <th scope="col" pFrozenColumn style="min-width:6.5rem" pSortableColumn="folio">Folio <p-sorticon field="folio" /></th>
            <th scope="col">Requisición</th>
            <th scope="col" pSortableColumn="almacen">Sucursal <p-sorticon field="almacen" /></th>
            <th scope="col" pSortableColumn="proveedor">Proveedor <p-sorticon field="proveedor" /></th>
            <th scope="col" pSortableColumn="fecha_oc">Fecha <p-sorticon field="fecha_oc" /></th>
            <th scope="col" class="comm-num" pSortableColumn="dias">Abierta <p-sorticon field="dias" /></th>
            <th scope="col" pSortableColumn="_claseLabel">Estado <p-sorticon field="_claseLabel" /></th>
            <!-- [PQ.34] «Total» con IVA e IEPS, el mismo número que Kepler llama IMPORTE y el PDF «Total». -->
            <th scope="col" class="comm-num" pSortableColumn="valor" title="El total del documento en Kepler: con IVA e IEPS.">Total con IVA <p-sorticon field="valor" /></th>
            <th scope="col">Seguimiento</th>
          </tr>
        </ng-template>
        <!-- [RA-PRO.69] DESIGN_TABLES 2.3/4.5: la fila abre el detalle en side-peek. Operable por
             teclado (Enter/Espacio) y con foco visible, no sólo por mouse (SS5.5/5.6). -->
        <ng-template #body let-o>
          <tr class="comm-row-clickable" tabindex="0" role="button"
              [attr.aria-label]="'Ver el detalle de la orden ' + (o.almacen | sucursal) + ' ' + o.folio"
              (click)="abrirDetalle(o)"
              (keydown.enter)="abrirDetalle(o)" (keydown.space)="$event.preventDefault(); abrirDetalle(o)">
            <td pFrozenColumn class="dt-id" role="cell"><span class="comm-code">{{ o.folio }}</span></td>
            <!-- [PQ.30] De qué requisición salió: la de la Suite se abre; la de Kepler se dice. -->
            <td role="cell" data-label="Requisición">
              @if (o.requisicion?.folio) { <a class="comm-code" [routerLink]="['/compras/requisiciones', o.requisicion.id]" (click)="$event.stopPropagation()">{{ o.requisicion.folio }}</a> }
              @else if (o.requisicion?.kepler) { <span class="oa-muted">Kepler {{ o.requisicion.kepler }}</span> }
              @else { <span class="oa-muted">sin requisición</span> }
            </td>
            <td role="cell" data-label="Sucursal">{{ o.almacen | sucursal }}</td>
            <td role="cell" data-label="Proveedor">{{ o.proveedor || '—' }}</td>
            <td class="oa-muted" role="cell" data-label="Fecha">{{ o.fecha_oc | date:'dd/MM/yy' }}</td>
            <td class="comm-num dt-num" role="cell" data-label="Abierta"><span [class.oa-edad-bad]="o.dias > 30">{{ o.dias }} d</span></td>
            <td role="cell" data-label="Estado">{{ estadoTexto(o) }}</td>
            <!-- [UIM.8] En UN elemento: apilada, la celda es flex y el anticipo se repartía como columna aparte. -->
            <td class="comm-num dt-num is-strong" role="cell" data-label="Total"><div>{{ money(o.valor) }}
              <!-- [PGP.143] Si ya se pidió anticipo sobre esta orden, se ve en la lista (una línea; el desglose, en su detalle). -->
              @if (anticipoPorOc().get(o.almacen + '|' + o.folio); as t) { <div class="oa-ant">anticipo {{ money(t) }}</div> }
            </div></td>
            <!-- [PQ.31] El seguimiento vuelve a la fila, a UN clic: medido 2026-10-29, 365 órdenes
                 recibieron seguimiento en 30 días (~12 al día). Mandarlo al panel lo hacía de dos. -->
            <td role="cell" data-label="Seguimiento">
              @if (puedeEditar()) {
                <button type="button" class="oa-seg-txt" [class.oa-muted]="!o.seguimiento"
                        (click)="$event.stopPropagation(); abrirSeguimiento(o)" (keydown.enter)="$event.stopPropagation()"
                        [attr.aria-label]="'Cambiar seguimiento de la orden ' + o.folio + ': ' + segLabel(o)">
                  {{ segLabel(o) }} <span class="pi pi-pencil" aria-hidden="true"></span>
                </button>
              } @else {
                <span [class.oa-muted]="!o.seguimiento">{{ segLabel(o) }}</span>
              }
            </td>
          </tr>
        </ng-template>
        <!-- [RA-PRO.69] DESIGN.md SS14 (Almacen/Compras = totales congelados). Suma lo que esta
             FILTRADO y dice cual filtro: sin esto, en el renglon 300 no habia ningun total a la
             vista y la tira de arriba contaba otra cosa. -->
        <ng-template #footer>
          <tr class="oa-tfoot">
            <td pFrozenColumn colspan="5">
              {{ filtrado() ? 'Filtrado' : 'Todo lo que trajo la tabla' }}
              <span class="oa-muted">· {{ filas().length | number }} {{ filas().length === 1 ? 'orden' : 'órdenes' }}</span>
            </td>
            <td></td>
            <td></td>
            <!-- [PQ.31] «esperado» va con el valor, no bajo «Estado». -->
            <td class="comm-num"><span class="is-strong">{{ money(filtroValor()) }}</span>
              <div class="oa-muted" title="El total con IVA de cada orden por la probabilidad de que llegue según los días que lleva abierta (la tabla de abajo). La orden que ya tiene vale cuenta completa, sin probabilidad. No es el subtotal sin IVA.">probable que llegue {{ money(filtroEsperado()) }}</div></td>
            <td></td>
          </tr>
        </ng-template>
        <ng-template #emptymessage>
          <tr><td colspan="9" class="comm-empty-cell">
            <div class="comm-empty">
              @if (cargaError()) {
                <i class="pi pi-exclamation-triangle comm-empty-icon" aria-hidden="true"></i>
                <p class="oa-empty-t">No se pudo cargar la bandeja</p>
                <p class="oa-empty-s">La consulta no respondió. <b>No quiere decir que no haya órdenes abiertas</b>: quiere decir que no se sabe.</p>
                <button pButton type="button" class="p-button-sm" (click)="reload()">
                  <span class="p-button-icon p-button-icon-left pi pi-refresh" aria-hidden="true"></span>
                  <span class="p-button-label">Reintentar</span>
                </button>
              } @else if (filtrado()) {
                <i class="pi pi-filter-slash comm-empty-icon" aria-hidden="true"></i>
                <p class="oa-empty-t">Sin resultados para este filtro</p>
                <p class="oa-empty-s">Hay {{ total() | number }} órdenes abiertas en total.</p>
                <button pButton type="button" class="p-button-sm p-button-text" (click)="limpiarFiltros()">
                  <span class="p-button-label">Quitar los filtros</span>
                </button>
              } @else {
                <i class="pi pi-inbox comm-empty-icon" aria-hidden="true"></i>
                <p class="oa-empty-t">No hay órdenes de compra abiertas</p>
                <p class="oa-empty-s">Con la sucursal y la antigüedad elegidas, Kepler no tiene ninguna orden sin su entrada.</p>
              }
            </div>
          </td></tr>
        </ng-template>
      </p-table>
      <!-- [UIM.8] Apilada, el pie de totales no se muestra (dense-table.css): los mismos totales, con su rótulo, en la
           tira .dt-totales de dense-table.css (sólo existe apilada). -->
      @if (filas().length) {
        <div class="dt-totales" role="group" aria-label="Totales de lo que se ve">
          <p>{{ filtrado() ? 'Filtrado' : 'Todo lo que trajo la tabla' }} · <strong>{{ filas().length | number }}</strong> {{ filas().length === 1 ? 'orden' : 'órdenes' }}</p>
          <dl>
            <div><dt>Total con IVA</dt><dd><strong>{{ money(filtroValor()) }}</strong></dd></div>
            <div><dt>Probable que llegue, con IVA</dt><dd>{{ money(filtroEsperado()) }}</dd></div>
          </dl>
        </div>
      }
      <!-- [PQ.28] Las órdenes internas de la Suite (hasta el 27-oct) eran la doble captura de las de
           Kepler: la misma compra dos veces, y 205 dicen «abierta» para siempre porque ya nada las
           mueve. Dejan de ser pestaña; quedan a un enlace, para consulta. -->
      @if (puedeHistorico) { <p class="oa-hist"><a routerLink="/compras/ordenes">Órdenes internas de la Suite, anteriores al 27-oct (histórico)</a></p> }
      </div>

      <!-- ═══ [RA-PRO.69] Detalle de la orden ═══════════════════════════════════════════════
           DESIGN_TABLES SS4.5: el drill-down de una fila es el side-peek, no un modal (se lee
           SIN perder la lista). Todo esto ya lo devolvia el endpoint desde [RA-PRO.61]; su unico
           consumidor era generarOcPdf(). -->
      <app-side-peek [open]="peekOpen()" (openChange)="peekOpen.set($event)" [width]="620"
                     [title]="peekOrden() ? 'Orden ' + peekOrden()!.almacen + '-' + peekOrden()!.folio : 'Orden'"
                     [subtitle]="peekOrden()?.proveedor || null">
        @if (peekLoading()) {
          <p class="oa-pk-msg"><span class="pi pi-spin pi-spinner" aria-hidden="true"></span> Trayendo la orden…</p>
        } @else if (peekError()) {
          <p class="oa-pk-msg oa-pk-err" role="alert">
            <span class="pi pi-exclamation-triangle" aria-hidden="true"></span> {{ peekError() }}
            <button pButton type="button" class="p-button-sm p-button-text" (click)="abrirDetalle(peekOrden()!)">
              <span class="p-button-label">Reintentar</span>
            </button>
          </p>
        } @else if (peekData(); as d) {

          <!-- Lo primero: cuanto llego. Es la pregunta del comprador. -->
          <div class="oa-pk-surtido">
            <div class="oa-pk-surtido-k">Surtido</div>
            @if (peekPct() !== null) {
              <div class="oa-pk-surtido-v comm-num">{{ peekPct() | number:'1.0-1' }}%</div>
              <div class="oa-pk-bar"><i [style.width.%]="barPct()"></i></div>
              <div class="oa-pk-surtido-s">{{ money(d.recibido) }} de {{ money(peekOrden()!.valor) }} con IVA</div>
            } @else {
              <!-- Sin importe no se puede dividir: se DECLARA, no se dibuja 0%. -->
              <div class="oa-pk-surtido-v oa-muted">sin medir</div>
              <div class="oa-pk-surtido-s">La orden no tiene importe contra el cual comparar.</div>
            }
          </div>

          @if (d.recepciones_descartadas.n) {
            <p class="oa-pk-warn">
              <span class="pi pi-info-circle" aria-hidden="true"></span>
              {{ d.recepciones_descartadas.n }} recepción(es) por {{ money(d.recepciones_descartadas.monto) }} con IVA
              citan este folio pero <b>no cuentan</b>: son de otro proveedor o anteriores a la orden.
            </p>
          }

          <!-- La cabecera que la tabla no tiene espacio para mostrar. -->
          <dl class="oa-pk-dl">
            <div><dt>Fecha</dt><dd>{{ d.orden.fecha || '—' }}</dd></div>
            <div><dt>Vence</dt><dd>{{ d.orden.vence || '—' }}</dd></div>
            <div><dt>Abierta</dt><dd class="comm-num">{{ d.orden.dias | number }} d</dd></div>
            <div><dt>Kepler</dt><dd>{{ estLabel(d.orden.estatus_kepler) }}</dd></div>
            <div class="oa-pk-wide"><dt>Motivo</dt>
              <dd>{{ peekOrden()!._claseLabel }}
                <span class="oa-muted">— {{ claseAccion(peekOrden()!._clase) }}</span>
              </dd>
            </div>
            <div><dt>Condición de pago</dt><dd>{{ d.orden.condicion_pago || '—' }}</dd></div>
            <div><dt>RFC</dt><dd class="oa-mono">{{ d.orden.proveedor_rfc || '—' }}</dd></div>
            <div><dt>Referencia</dt><dd>{{ d.orden.referencia || '—' }}</dd></div>
            @if (d.orden.concepto) { <div class="oa-pk-wide"><dt>Concepto</dt><dd>{{ d.orden.concepto }}</dd></div> }
          </dl>

          <!-- Los renglones. La tabla solo mostraba cuantos eran. -->
          <h3 class="oa-pk-h">Renglones <span class="oa-muted">({{ d.lineas.length | number }})</span></h3>
          @if (d.lineas.length) {
            <div class="oa-pk-scroll">
              <table class="oa-pk-tbl" aria-label="Renglones de la orden de compra">
                <thead><tr>
                  <th scope="col">SKU</th><th scope="col">Producto</th>
                  <th scope="col" class="comm-num">Cant.</th><th scope="col">Unidad</th>
                  <!-- [PQ.86] costo e importe de Kepler: SIN impuestos (el total de la orden sí los trae) -->
                  <th scope="col" class="comm-num">Costo sin imp.</th><th scope="col" class="comm-num">Importe sin imp.</th>
                </tr></thead>
                <tbody>
                  @for (l of d.lineas; track l.linea) {
                    <tr>
                      <td><span class="comm-code">{{ l.sku || '—' }}</span></td>
                      <td>{{ l.nombre || '—' }}</td>
                      <td class="comm-num">{{ l.cantidad | number:'1.0-2' }}</td>
                      <td class="oa-muted">{{ l.unidad || '—' }}</td>
                      <td class="comm-num">{{ money(l.costo_unitario) }}</td>
                      <td class="comm-num is-strong">{{ money(l.importe) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else { <p class="oa-pk-msg oa-muted">La orden no trae renglones.</p> }

          <!-- [PQ.196] La repartición: a qué sucursal le toca cada caja, sin precios (D51). Si la compra no se
               reparte, no aparece nada; si la orden se hizo a mano en Kepler, se dice. -->
          @if (repartoCargando()) {
            <h3 class="oa-pk-h">Repartición</h3>
            <p class="oa-pk-msg oa-muted" aria-live="polite">Leyendo la repartición…</p>
          } @else if (reparto(); as rp) {
            @if (rp.estado === 'repartida' && canceladaAqui()) {
              <h3 class="oa-pk-h">Repartición</h3>
              <p class="oa-pk-msg oa-muted">La orden se canceló: no se reparte.</p>
            } @else if (rp.estado === 'repartida') {
              <h3 class="oa-pk-h">Repartición <span class="oa-muted">(cajas por sucursal)</span></h3>
              @if (rp.cuadre.cuadra === false) {
                <p class="oa-pk-warn" role="status">
                  <span class="pi pi-exclamation-triangle" aria-hidden="true"></span>
                  <span>La orden de Kepler no suma lo mismo: aquí está lo que se pidió.
                  @if (!rp.cuadre.edicion_sin_reflejar && rp.cuadre.edicion; as ed) { {{ textoEdicion(ed) }}. }</span>
                </p>
              } @else if (rp.cuadre.cuadra === true) {
                <p class="oa-pk-msg oa-rp-ok"><span class="pi pi-check" aria-hidden="true"></span> Cuadra con la orden de Kepler.</p>
              }
              @if (rp.cuadre.edicion_sin_reflejar) {
                <!-- [PQ.196.1] Recién cambiada: no se dice «Cuadra» con la cantidad de antes. -->
                <p class="oa-pk-warn" role="status">
                  <span class="pi pi-exclamation-triangle" aria-hidden="true"></span>
                  <span>{{ rp.cuadre.sin_medir }} @if (rp.cuadre.edicion; as ed) { {{ textoEdicion(ed) }}. }
                    <button pButton type="button" class="p-button-sm p-button-text" (click)="abrirDetalle(peekOrden()!)"><span class="p-button-label">Volver a leer</span></button></span>
                </p>
              } @else if (rp.cuadre.sin_medir) {
                <p class="oa-pk-msg oa-muted">{{ rp.cuadre.sin_medir }}</p>
              }
              <div class="oa-pk-scroll">
                <table class="oa-pk-tbl oa-rp-tbl" aria-label="Repartición de la compra: cajas por sucursal">
                  <thead><tr>
                    <th scope="col">Producto</th>
                    <th scope="col" class="comm-num">Pedido (cj)</th>
                    @for (s of rp.sucursales; track s.code) {
                      <th scope="col" class="comm-num">{{ s.nombre }}@if (s.recibe) { <span class="oa-muted">(se queda)</span> }</th>
                    }
                  </tr></thead>
                  <tbody>
                    @for (r of rp.renglones; track r.sku) {
                      <tr>
                        <td>
                          <span class="comm-code">{{ r.sku }}</span> {{ r.nombre }}
                          @if (r.aviso) { <span class="oa-rp-aviso"><span class="pi pi-exclamation-triangle" aria-hidden="true"></span> {{ r.aviso }}</span> }
                        </td>
                        <td class="comm-num is-strong">{{ cj(r.cajas) }} cj</td>
                        @for (s of rp.sucursales; track s.code) { <td class="comm-num">{{ celdaReparto(r, s.code) }}</td> }
                      </tr>
                    }
                  </tbody>
                  <tfoot><tr>
                    <th scope="row">Total (cj)</th>
                    <td class="comm-num is-strong">{{ cj(rp.total.cajas) }} cj
                      @if (enUnidad(rp)) { <span class="oa-rp-unidad">{{ enUnidad(rp) }}</span> }</td>
                    @for (s of rp.sucursales; track s.code) { <td class="comm-num is-strong">{{ cj(rp.total.por_sucursal[s.code ?? ''] ?? 0) }} cj</td> }
                  </tr></tfoot>
                </table>
              </div>
              @if (sinUnidad(rp)) { <p class="oa-pk-msg oa-muted">El total en la unidad de Kepler no cuenta {{ sinUnidad(rp) }}.</p> }
              @for (p of rp.cuadre.solo_en_orden; track p.sku) {
                <p class="oa-rp-aviso"><span class="pi pi-exclamation-triangle" aria-hidden="true"></span> {{ p.sku }} {{ p.nombre }}: la orden lo trae y no está en la repartición.</p>
              }
            } @else if (rp.estado === 'sin_reparticion' || rp.estado === 'cancelada') {
              <h3 class="oa-pk-h">Repartición</h3>
              <p class="oa-pk-msg oa-muted">{{ rp.motivo }}</p>
            }
          } @else if (repartoError()) {
            <p class="oa-pk-msg oa-muted" role="status">No se pudo cargar la repartición.
              <button pButton type="button" class="p-button-sm p-button-text" (click)="cargarReparticion(peekOrden()!)"><span class="p-button-label">Reintentar</span></button></p>
          }

          <!-- Lo que ya llego contra esta orden. -->
          <h3 class="oa-pk-h">Recepciones <span class="oa-muted">({{ d.recepciones.length | number }} · montos con IVA)</span></h3>
          @if (d.recepciones.length) {
            <ul class="oa-pk-list">
              @for (r of d.recepciones; track r.folio) {
                <li>
                  <span class="comm-code">{{ r.folio }}</span>
                  <span class="oa-muted">{{ r.fecha || 'sin fecha' }}</span>
                  <b class="comm-num">{{ money(r.monto) }}</b>
                </li>
              }
            </ul>
          } @else { <p class="oa-pk-msg oa-muted">Todavía no llegó nada contra esta orden.</p> }

          <!-- [PQ.151] Lo que viene facturado: las facturas de su proveedor (15 días), para emparejarlas con sus OC antes
               del camión. Se entra desde aquí porque la factura no dice a qué sucursal va (anexo P §4b). -->
          @if (puedeAviso) {
            <app-oc-facturas-proveedor [sucursal]="peekOrden()!.almacen" [proveedor]="peekOrden()!.proveedor_codigo ?? null"
                                       [ocFolio]="peekOrden()!.folio" />
          }

          <!-- [PGP.143] Lo que ya se adelantó al proveedor sobre esta orden, y pedir un anticipo desde ella
               (Francisco, 2026-11-17: «que se conecte con una orden de compra del departamento de compras»).
               La etapa sale del seguimiento de anticipos; no se recalcula aquí. -->
          @if (puedeVerAnticipos) {
            <h3 class="oa-pk-h">Anticipos <span class="oa-muted">({{ anticiposPeek()?.filas?.length ?? 0 }})</span></h3>
            @if (anticiposError()) {
              <p class="oa-pk-msg oa-muted" role="status">No se pudieron leer los anticipos: no se sabe si esta orden tiene.
                <button pButton type="button" class="p-button-sm p-button-text" (click)="cargarAnticipos()"><span class="p-button-label">Reintentar</span></button></p>
            } @else if (!anticiposListos()) {
              <p class="oa-pk-msg oa-muted" aria-live="polite">Leyendo sus anticipos…</p>
            } @else if (anticiposPeek()?.filas?.length) {
              <ul class="oa-pk-list">
                @for (f of anticiposPeek()!.filas; track f.anticipo.obligation_id) {
                  <li>
                    <span>{{ etapaAnticipo(f.anticipo.etapa) }}</span>
                    <span class="oa-muted">pidió {{ f.anticipo.creado_por || 'sin nombre' }} el {{ f.anticipo.creado | date:'dd/MM/yy' }}@if (f.anticipo.fecha_deseada) { · para el {{ f.anticipo.fecha_deseada | date:'dd/MM/yy' }}}@if (f.otras.length) { · junto con la OC {{ f.otras.join(', ') }}}</span>
                    <b class="comm-num">{{ money(f.anticipo.monto) }}</b>
                  </li>
                }
              </ul>
            } @else {
              <p class="oa-pk-msg oa-muted">Esta orden no tiene anticipos pedidos.</p>
            }
            @if (puedePedirAnticipo) {
              @if (aceptaAnticipo(peekOrden()!)) {
                <button pButton type="button" class="p-button-sm p-button-outlined p-button-secondary oa-pk-ant-btn" (click)="pedirAnticipo(peekOrden()!, pedirAnt)"
                        [attr.aria-label]="'Pedir anticipo sobre la orden ' + peekOrden()!.folio">
                  <span class="p-button-icon p-button-icon-left pi pi-wallet" aria-hidden="true"></span>
                  <span class="p-button-label">Pedir anticipo</span>
                </button>
              } @else {
                <p class="oa-pk-msg oa-muted">Sólo se pide anticipo sobre una orden pendiente o recibida en parte en Kepler.</p>
              }
            }
          }

          <!-- La historia del seguimiento: quien la toco y cuando. -->
          @if (d.historia.length) {
            <h3 class="oa-pk-h">Historia del seguimiento</h3>
            <ul class="oa-pk-hist">
              @for (h of d.historia; track h.en) {
                <li>
                  <b>{{ segEstatusLabel(h.estatus) }}</b>
                  <span class="oa-muted">{{ h.en | date:'dd/MM/yy HH:mm' }} · {{ h.por || 'sistema' }}</span>
                  @if (h.nota) { <p class="oa-pk-nota">{{ h.nota }}</p> }
                </li>
              }
            </ul>
          }

          <div class="oa-pk-actions">
            <!-- [PQ.160] Editar cantidades en Kepler: sólo si el servidor dice que se puede; si no, abajo dice por qué. -->
            @if (canEditarOc && edInfo()?.disponible) {
              <button pButton type="button" class="p-button-sm p-button-text" (click)="abrirEdicion(peekOrden()!)">
                <span class="p-button-icon p-button-icon-left pi pi-sliders-h" aria-hidden="true"></span>
                <span class="p-button-label">Editar cantidades</span>
              </button>
            }
            @if (puedeEditar()) {
              <button pButton type="button" class="p-button-sm p-button-text" (click)="abrirSeguimiento(peekOrden()!)">
                <span class="p-button-icon p-button-icon-left pi pi-pencil" aria-hidden="true"></span>
                <span class="p-button-label">Cambiar seguimiento</span>
              </button>
            }
            <!-- [PQ.28] Los dos PDF vivían en cada fila (2 botones × 149 filas); ahora, aquí. -->
            <button pButton type="button" class="p-button-sm p-button-text" [disabled]="pdfFolio() !== null"
                    (click)="imprimir(peekOrden()!, false)">
              <span class="p-button-icon p-button-icon-left pi pi-file-pdf" aria-hidden="true"></span>
              <span class="p-button-label">PDF para el proveedor</span>
            </button>
            <button pButton type="button" class="p-button-sm p-button-text" [disabled]="pdfFolio() !== null"
                    (click)="imprimir(peekOrden()!, true)">
              <span class="p-button-icon p-button-icon-left pi pi-lock" aria-hidden="true"></span>
              <span class="p-button-label">PDF interno</span>
            </button>
            <!-- [PQ.196] La hoja para quien reparte: sin precios (D51). Sólo si la compra se reparte. -->
            @if (reparto()?.estado === 'repartida' && !canceladaAqui()) {
              <button pButton type="button" class="p-button-sm p-button-text" [disabled]="pdfFolio() !== null"
                      [loading]="pdfFolio()?.startsWith('rep-') ?? false" (click)="imprimirReparticion()">
                <span class="p-button-icon p-button-icon-left pi pi-sitemap" aria-hidden="true"></span>
                <span class="p-button-label">PDF de repartición</span>
              </button>
            }
          </div>
          @if (pdfError()) {
            <p class="oa-aviso oa-aviso-err" role="alert">
              <span class="pi pi-exclamation-triangle" aria-hidden="true"></span> {{ pdfError() }}
            </p>
          }

          <!-- [PQ.110] Cancelar en Kepler: acción destructiva, separada de las de todos los días y en
               --bad-fg. Sólo se ofrece si el servidor dice que se puede (interruptor, tope, regla de
               Kepler); si no, se dice por qué en vez de mostrar un botón que va a fallar. -->
          @if (canEditarOc && edInfo(); as ei) {
            @if (ei.ultima?.estado === 'aplicada') {
              <p class="oa-pk-canc-msg oa-muted">
                <span class="pi pi-sliders-h" aria-hidden="true"></span>
                <span>Cantidades cambiadas en Kepler el {{ ei.ultima!.editada_en | date:'dd/MM/yy HH:mm' }} por {{ ei.ultima!.editada_por || 'alguien sin nombre registrado' }}
                  ({{ money(ei.ultima!.total_antes) }} → {{ money(ei.ultima!.total_despues) }} con IVA): {{ ei.ultima!.motivo }}</span>
              </p>
            }
            @if (!ei.disponible) {
              <p class="oa-pk-canc-msg oa-muted">
                <span class="pi pi-info-circle" aria-hidden="true"></span>
                <span>Editar cantidades: {{ ei.porque }}</span>
              </p>
            }
          }
          @if (canCancelar) {
            <div class="oa-pk-canc">
              @if (cancInfo(); as ci) {
                @if (ci.ultima?.estado === 'cancelada') {
                  <p class="oa-pk-canc-msg">
                    <span class="pi pi-ban" aria-hidden="true"></span>
                    <span>Cancelada en Kepler desde la Suite el {{ ci.ultima!.cancelada_en | date:'dd/MM/yy HH:mm' }}
                      por {{ ci.ultima!.cancelada_por || 'alguien sin nombre registrado' }}.
                      @if (ci.ultima!.requisicion_reabierta) { Su requisición {{ ci.ultima!.requisicion_reabierta }} volvió a pendiente en Kepler. }</span>
                  </p>
                } @else if (ci.disponible) {
                  <button pButton type="button" class="p-button-sm p-button-text p-button-danger" (click)="abrirCancelar(peekOrden()!)">
                    <span class="p-button-icon p-button-icon-left pi pi-ban" aria-hidden="true"></span>
                    <span class="p-button-label">Cancelar en Kepler</span>
                  </button>
                } @else {
                  <p class="oa-pk-canc-msg oa-muted">
                    <span class="pi pi-info-circle" aria-hidden="true"></span>
                    <span>{{ ci.porque }}</span>
                  </p>
                }
                @if (ci.ultima?.estado === 'rechazada') {
                  <p class="oa-pk-canc-msg oa-muted">Último intento desde la Suite, sin cambios en Kepler: {{ ci.ultima!.rechazo }}</p>
                }
              } @else if (cancInfoError()) {
                <p class="oa-pk-canc-msg oa-muted">No se pudo revisar si esta orden se puede cancelar desde aquí.</p>
              }
            </div>
          }
        }
      </app-side-peek>

      <!-- [PQ.160] Editar cantidades. Antes de guardar dice cuánto cambia el total y que la requisición NO cambia. -->
      <p-dialog [visible]="!!edOrden()" (visibleChange)="$event ? null : cerrarEdicion()" [modal]="true"
                [style]="{ width: '44rem' }" [breakpoints]="{ '720px': '95vw' }"
                [dismissableMask]="!edEnviando()" [closable]="!edEnviando()" [closeOnEscape]="!edEnviando()"
                [header]="edOrden() ? 'Editar cantidades · OC ' + edOrden()!.folio : ''">
        @if (edOrden(); as o) {
          <div class="oa-dlg">
            @if (edResultado(); as r) {
              @if (r.estado === 'aplicada') {
                <p class="oa-canc-ok" role="status">
                  <span class="pi pi-check-circle" aria-hidden="true"></span>
                  <span>Kepler ya tiene las cantidades nuevas de la OC {{ o.folio }}: el total con IVA pasó de {{ money(r.total_antes) }} a {{ money(r.total_despues) }}.</span>
                </p>
                <p class="oa-dlg-hint">La lista y el detalle lo reflejan en unos segundos, cuando llega la réplica de Kepler.</p>
              } @else {
                <p class="oa-dlg-err" role="alert">Kepler no la cambió: {{ r.rechazo }}</p>
                <p class="oa-dlg-hint">No se escribió nada en Kepler. El intento quedó registrado con tu motivo.</p>
              }
            } @else {
              <p class="oa-dlg-sub">{{ o.proveedor || 'Sin proveedor' }} · {{ o.almacen | sucursal }}</p>
              <div class="oa-ed-tabla">
                <table class="oa-ed">
                  <caption class="oa-sr">Cantidades de la orden {{ o.folio }}</caption>
                  <thead>
                    <tr><th scope="col">SKU</th><th scope="col">Producto</th><th scope="col" class="comm-num">Hoy</th>
                      <th scope="col" class="comm-num">Nueva</th><th scope="col">Unidad</th><th scope="col" class="comm-num">Importe nuevo sin IVA</th></tr>
                  </thead>
                  <tbody>
                    @for (l of edRenglones(); track l.renglon) {
                      <tr [class.oa-ed-cambia]="cambiaRenglon(l)">
                        <td><span class="comm-code">{{ l.sku }}</span></td>
                        <td>{{ l.nombre || '—' }}</td>
                        <td class="comm-num">{{ l.cantidad | number:'1.0-4' }}</td>
                        <td class="comm-num">
                          <input pInputText type="number" class="oa-ed-in" min="0" step="any" inputmode="decimal"
                                 [attr.aria-label]="'Cantidad nueva de ' + (l.nombre || l.sku) + ' en ' + l.unidad"
                                 [disabled]="edEnviando()" [ngModel]="edCantidad(l)" (ngModelChange)="ponerCantidad(l, $event)" />
                        </td>
                        <td class="oa-muted">{{ l.unidad }}@if (l.factor !== 1) { <span> de {{ l.factor | number:'1.0-4' }}</span> }</td>
                        <td class="comm-num">{{ money(importeNuevo(l)) }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
              <p class="oa-ed-total" aria-live="polite">
                Subtotal sin IVA: {{ money(subtotalHoy()) }} → <b>{{ money(subtotalNuevo()) }}</b>
                @if (subtotalNuevo() !== subtotalHoy()) { <span class="oa-muted">({{ subtotalNuevo() > subtotalHoy() ? '+' : '−' }}{{ money(abs(subtotalNuevo() - subtotalHoy())) }})</span> }
              </p>
              @if (edInfo()?.requisicion; as rq) {
                <p class="oa-dlg-hint">La requisición {{ rq }} se queda con sus cantidades: la diferencia queda explicada con tu motivo.</p>
              }
              @if (edCantidadMala()) { <p class="oa-dlg-err" role="alert">Cada cantidad tiene que ser mayor que cero. Para quitar un renglón, edítala en Kepler.</p> }
              <label class="oa-dlg-lbl" for="oa-ed-motivo">Por qué cambian las cantidades <span class="oa-req">(obligatorio)</span></label>
              <textarea id="oa-ed-motivo" class="oa-dlg-nota" rows="2" maxlength="500" [disabled]="edEnviando()"
                        [ngModel]="edMotivo()" (ngModelChange)="edMotivo.set($event)"
                        placeholder="Por ejemplo: el proveedor confirma 12 cajas más por SKU."></textarea>
              <p class="oa-dlg-hint">Al menos {{ edMotivoMin }} letras. Queda en la Suite junto a la orden, con tu nombre.</p>
              @if (edError()) { <p class="oa-dlg-err" role="alert">{{ edError() }}</p> }
            }
          </div>
        }
        <ng-template #footer>
          @if (edResultado()) {
            <button pButton type="button" class="p-button-sm" (click)="cerrarEdicion()">Cerrar</button>
          } @else {
            <button pButton type="button" class="p-button-sm p-button-text p-button-secondary" [disabled]="edEnviando()" (click)="cerrarEdicion()">Volver</button>
            <button pButton type="button" class="p-button-sm" [disabled]="edEnviando() || !edListo()" (click)="confirmarEdicion()">
              {{ edEnviando() ? 'Guardando en Kepler…' : 'Guardar en Kepler' }}
            </button>
          }
        </ng-template>
      </p-dialog>

      <!-- [PQ.110] Confirmar la cancelación. Dice ANTES qué pasa en Kepler (la OC y su requisición);
           el motivo llega lleno con la nota de «No surtida / cancelada» cuando la hay. -->
      <p-dialog [visible]="!!cancOrden()" (visibleChange)="$event ? null : cerrarCancelar()" [modal]="true"
                [style]="{ width: '32rem' }" [breakpoints]="{ '640px': '95vw' }"
                [dismissableMask]="!cancEnviando()" [closable]="!cancEnviando()" [closeOnEscape]="!cancEnviando()"
                [header]="cancOrden() ? 'Cancelar en Kepler · OC ' + cancOrden()!.folio : ''">
        @if (cancOrden(); as o) {
          <div class="oa-dlg">
            @if (cancResultado(); as r) {
              @if (r.estado === 'cancelada') {
                <p class="oa-canc-ok" role="status">
                  <span class="pi pi-check-circle" aria-hidden="true"></span>
                  <span>La OC {{ o.folio }} de {{ o.almacen | sucursal }} quedó cancelada en Kepler.
                    @if (r.requisicion_reabierta) { La requisición {{ r.requisicion_reabierta }} volvió a pendiente en Kepler. }</span>
                </p>
                <p class="oa-dlg-hint">Kepler la quita de las abiertas en uno o dos minutos; mientras, la lista la marca como cancelada.</p>
              } @else {
                <p class="oa-dlg-err" role="alert">Kepler no la canceló: {{ r.rechazo }}</p>
                <p class="oa-dlg-hint">No se escribió nada en Kepler. El intento quedó registrado con tu motivo.</p>
              }
            } @else {
              <p class="oa-dlg-sub">{{ o.proveedor || 'Sin proveedor' }} · {{ o.almacen | sucursal }} · {{ money(o.valor) }} con IVA</p>
              <p class="oa-canc-que">
                La orden queda <b>cancelada en Kepler</b> y se borran sus renglones, igual que si la cancelaras allá.
                @if (cancInfo()?.reabriria_requisicion; as rq) {
                  La requisición <b>{{ rq }}</b> vuelve a pendiente en Kepler; en la Suite sólo dirá que su orden se canceló.
                }
              </p>
              <label class="oa-dlg-lbl" for="oa-canc-motivo">Por qué se cancela <span class="oa-req">(obligatorio)</span></label>
              <textarea id="oa-canc-motivo" class="oa-dlg-nota" rows="3" maxlength="500" [disabled]="cancEnviando()"
                        [ngModel]="cancMotivo()" (ngModelChange)="cancMotivo.set($event)"
                        placeholder="Por ejemplo: el proveedor no surtió y ya no se necesita."></textarea>
              <p class="oa-dlg-hint">Al menos {{ motivoMin }} letras. Queda en la Suite junto a la orden, con tu nombre.</p>
              @if (cancError()) { <p class="oa-dlg-err" role="alert">{{ cancError() }}</p> }
            }
          </div>
        }
        <ng-template #footer>
          @if (cancResultado()) {
            <button pButton type="button" class="p-button-sm" (click)="cerrarCancelar()">Cerrar</button>
          } @else {
            <button pButton type="button" class="p-button-sm p-button-text p-button-secondary" [disabled]="cancEnviando()" (click)="cerrarCancelar()">Volver</button>
            <button pButton type="button" class="p-button-sm p-button-danger" [disabled]="cancEnviando() || !motivoOk()" (click)="confirmarCancelar()">
              {{ cancEnviando() ? 'Cancelando en Kepler…' : 'Cancelar en Kepler' }}
            </button>
          }
        </ng-template>
      </p-dialog>

      <!-- [RA-PRO.62] Cambiar el estatus de seguimiento. La nota es obligatoria salvo "Vigente"
           (misma regla que valida el servidor, de @megadulces/contracts). -->
      <p-dialog [visible]="!!segOrden()" (visibleChange)="$event ? null : cerrarSeguimiento()" [modal]="true"
                [style]="{ width: '30rem' }" [breakpoints]="{ '640px': '95vw' }"
                [dismissableMask]="!segGuardando()" [closable]="!segGuardando()" [closeOnEscape]="!segGuardando()"
                [header]="segOrden() ? 'Seguimiento · OC ' + segOrden()!.almacen + '-' + segOrden()!.folio : ''">
        @if (segOrden(); as o) {
          <div class="oa-dlg">
            <p class="oa-dlg-sub">{{ o.proveedor || 'Sin proveedor' }} · {{ money(o.valor) }} con IVA · {{ o.dias }} días abierta</p>
            <label class="oa-dlg-lbl" for="oa-seg-estatus">Estatus</label>
            <p-select inputId="oa-seg-estatus" [options]="segEditOpts" [ngModel]="segEstatus()" (ngModelChange)="segEstatus.set($event)" optionLabel="label" optionValue="value"
                      appendTo="body" [fluid]="true"></p-select>
            <label class="oa-dlg-lbl" for="oa-seg-nota">
              Nota @if (notaRequerida()) { <span class="oa-req">(obligatoria)</span> } @else { <span class="oa-muted">(opcional)</span> }
            </label>
            <textarea id="oa-seg-nota" class="oa-dlg-nota" rows="3" [maxlength]="notaMax" [ngModel]="segNota()" (ngModelChange)="segNota.set($event)"
                      placeholder="Por ejemplo: falta pagar la factura 1234; el proveedor surte el lunes."></textarea>
            <p class="oa-dlg-hint">No cambia nada en Kepler: es el registro de Compras. Queda quién y cuándo.</p>
            @if (segError()) { <p class="oa-dlg-err" role="alert">{{ segError() }}</p> }
          </div>
        }
        <ng-template #footer>
          <button pButton type="button" class="p-button-sm p-button-text p-button-secondary" [disabled]="segGuardando()" (click)="cerrarSeguimiento()">Cancelar</button>
          <button pButton type="button" class="p-button-sm" [disabled]="segGuardando()" (click)="guardarSeguimiento()">
            {{ segGuardando() ? 'Guardando…' : 'Guardar' }}
          </button>
        </ng-template>
      </p-dialog>

      <!-- La curva es el criterio con el que el motor pesa cada orden: mostrarla evita que la
           columna "Prob." parezca un número inventado. -->
      @if (curva().length) {
        <p class="oa-foot">
          Probabilidad medida sobre las órdenes de hace 180–400 días, ya resueltas:
          @for (c of curva(); track c.edad) {<span class="oa-cv">{{ c.edad }} d → <strong>{{ c.pct }}%</strong></span>}
          En el pedido, lo que viene en camino sólo se muestra: no se descuenta.
        </p>
      }
    </div>
  `,
  styles: [`
    :host { display: block; }
    /* [RA-PRO.70] Una LINEA, no un objeto: sin borde ni fondo ni radio. Lo que marca
       jerarquia es el peso del dato, no una caja alrededor. */
    .oa-lede { margin: 0 0 .85rem; font-size: .9rem; line-height: 1.5; }
    .oa-lede b { font-weight: 700; }
    .oa-bad { color: var(--bad-fg); }
    .oa-filters { display: flex; flex-wrap: wrap; gap: .5rem; align-items: center; margin-bottom: .75rem; }
    .oa-buscar { position: relative; display: inline-flex; align-items: center; }
    .oa-buscar .pi-search { position: absolute; left: .6rem; color: var(--text-muted); font-size: var(--fs-sm); pointer-events: none; }
    .oa-buscar-in { padding-left: 1.9rem; min-width: 18rem; }
    .oa-sel { min-width: 12rem; }
    .oa-count { color: var(--text-muted); font-size: .82rem; margin-left: auto; }
    .oa-table { font-size: .82rem; }
    .oa-mono { font-family: var(--font-mono, ui-monospace, monospace); font-size: .78rem; }
    .oa-muted { color: var(--text-muted); }
    .oa-edad-warn { color: var(--warn-fg); font-weight: 600; }
    .oa-edad-bad { color: var(--bad-fg); font-weight: 700; }
    .oa-min { font-size: .9rem; margin-left: .1rem; color: var(--warn-fg); }
    .oa-hist { margin: .75rem 0 0; font-size: var(--fs-sm); }
    /* [PQ.31] Texto que se toca, sin pastilla de color: el seguimiento no es una alarma. */
    .oa-seg-txt { all: unset; cursor: pointer; display: inline-flex; align-items: center; gap: .35rem; color: var(--fg-1); }
    .oa-seg-txt .pi { font-size: var(--fs-xs); color: var(--fg-2); }
    .oa-seg-txt:focus-visible { outline: 2px solid var(--action); outline-offset: 2px; border-radius: 2px; }
    .oa-aviso { display: flex; align-items: flex-start; gap: .45rem; margin: 0 0 .75rem; padding: .5rem .7rem;
      font-size: .8rem; line-height: 1.45; color: var(--text-main);
      border: 1px solid var(--border-color); border-left: 3px solid var(--warn-fg); border-radius: var(--r-sm, 8px); }
    .oa-aviso-err { border-left-color: var(--bad-fg); }
    /* [RA-PRO.69] Una cabecera con title hereda cursor:help de la regla global de .surf-def
       (styles.css: .p-datatable thead th[title]). Si ademas es ORDENABLE el cursor miente:
       ahi SI se puede clicar. La nota global ya preveia esto para el boton hecho a mano
       (.surf-sort) pero no para el th de PrimeNG. Deuda del DS: deberia vivir alla.
       Clase verificada en primeng-table.mjs. (Sin acentos graves aca: cierran el literal.) */
    .oa-table thead th.p-datatable-sortable-column { cursor: pointer; }

    /* ── [RA-PRO.69] Pie de totales y estados vacios ─────────────────────────────────── */
    .oa-tfoot td { border-top: 2px solid var(--border-color); font-weight: 600;
                   background: var(--surface-100); }
    .oa-empty-t { font-weight: 600; margin: .5rem 0 .25rem; }
    .oa-empty-s { color: var(--text-muted); font-size: .8rem; margin: 0 0 .75rem; }

    /* ── [RA-PRO.69] Detalle en side-peek ────────────────────────────────────────────── */
    .oa-pk-msg { display: flex; align-items: center; gap: .5rem; font-size: .85rem; margin: .5rem 0; }
    .oa-pk-err { color: var(--bad-fg); }
    .oa-pk-surtido { border: 1px solid var(--border-color); border-radius: var(--radius-md, 8px);
                     padding: .85rem 1rem; margin-bottom: .9rem; }
    .oa-pk-surtido-k { font-size: .65rem; font-weight: 700; letter-spacing: .07em;
                       text-transform: uppercase; color: var(--text-muted); }
    .oa-pk-surtido-v { font-size: 1.75rem; font-weight: 600; line-height: 1.15; margin-top: .15rem; }
    .oa-pk-surtido-s { font-size: .78rem; color: var(--text-muted); margin-top: .3rem; }
    .oa-pk-bar { height: 6px; border-radius: 999px; background: var(--surface-100);
                 overflow: hidden; margin-top: .45rem; }
    .oa-pk-bar i { display: block; height: 100%; background: var(--ok-fg); }
    .oa-pk-warn { display: flex; gap: .5rem; align-items: flex-start; font-size: .78rem;
                  color: var(--warn-soft-fg); border-left: 3px solid var(--warn-fg);
                  padding: .5rem .7rem; margin: 0 0 .9rem; line-height: 1.45; }
    .oa-pk-dl { display: grid; grid-template-columns: 1fr 1fr; gap: .55rem .9rem; margin: 0 0 1rem; }
    .oa-pk-dl > div { min-width: 0; }
    .oa-pk-wide { grid-column: 1 / -1; }
    .oa-pk-dl dt { font-size: .65rem; font-weight: 700; letter-spacing: .06em;
                   text-transform: uppercase; color: var(--text-muted); }
    .oa-pk-dl dd { margin: .1rem 0 0; font-size: .85rem; }
    .oa-pk-h { font-size: .8rem; font-weight: 700; margin: 1.1rem 0 .4rem;
               padding-bottom: .3rem; border-bottom: 1px solid var(--border-color); }
    .oa-pk-scroll { overflow-x: auto; }
    .oa-pk-tbl { width: 100%; border-collapse: collapse; font-size: .78rem; }
    .oa-pk-tbl th { text-align: left; font-size: .62rem; font-weight: 700; letter-spacing: .06em;
                    text-transform: uppercase; color: var(--text-muted);
                    padding: .3rem .4rem; border-bottom: 1px solid var(--border-color); }
    .oa-pk-tbl th.comm-num { text-align: right; }
    .oa-pk-tbl td { padding: .3rem .4rem; border-bottom: 1px solid var(--border-color); }
    /* [PQ.196] La repartición: el total pesa más que los renglones; la diferencia con Kepler, con icono y palabra. */
    .oa-pk-tbl tfoot th, .oa-pk-tbl tfoot td { border-bottom: 0; border-top: 1px solid var(--text-muted); }
    .oa-pk-tbl tfoot th { color: var(--text-main); }
    .oa-rp-aviso { display: block; margin: var(--sp-1) 0 0; font-size: var(--fs-xs); color: var(--warn-soft-fg); }
    .oa-rp-ok { color: var(--text-main); }
    .oa-rp-ok .pi { color: var(--ok-fg); }
    .oa-rp-unidad { display: block; font-weight: 400; color: var(--text-muted); }
    /* En angosto, el producto se queda a la vista al desplazar las sucursales. */
    .oa-rp-tbl th:first-child, .oa-rp-tbl td:first-child { position: sticky; left: 0; background: var(--card-bg);
                                                           min-width: 9rem; }
    .oa-pk-list, .oa-pk-hist { list-style: none; margin: 0; padding: 0; }
    .oa-pk-list li { display: flex; align-items: center; gap: .6rem; font-size: .8rem;
                     padding: .35rem 0; border-bottom: 1px solid var(--border-color); }
    .oa-pk-list li b { margin-left: auto; }
    /* [PGP.143] El anticipo de la orden: una línea tenue bajo el total (no compite con él) y el botón en su detalle. */
    .oa-ant { font-size: .7rem; font-weight: 400; color: var(--text-muted); }
    .oa-pk-ant-btn { margin-top: .5rem; }
    .oa-pk-hist li { font-size: .8rem; padding: .4rem 0; border-bottom: 1px solid var(--border-color);
                     display: flex; flex-wrap: wrap; gap: .45rem; align-items: baseline; }
    .oa-pk-nota { flex-basis: 100%; margin: .2rem 0 0; color: var(--text-muted); line-height: 1.45; }
    .oa-pk-actions { display: flex; flex-wrap: wrap; gap: .4rem; margin-top: 1.2rem;
                     padding-top: .8rem; border-top: 1px solid var(--border-color); }
    @media (max-width: 30rem) { .oa-pk-dl { grid-template-columns: 1fr; } }

    .oa-foot { margin-top: .75rem; font-size: var(--fs-xs); color: var(--text-muted); line-height: 1.5; }

    /* [RA-PRO.62] Seguimiento: filtro por estatus + pastilla por renglón. Colores por estado con los
       tokens de severidad (warn/bad/ok), no hex sueltos. */
    .oa-seg-bar { display: flex; flex-wrap: wrap; align-items: center; gap: .35rem; margin: -.25rem 0 .75rem; }
    .oa-seg-lbl { font-size: .68rem; text-transform: uppercase; letter-spacing: .06em; color: var(--text-muted); font-weight: 600; margin-right: .2rem; }
    .oa-seg-chip { display: inline-flex; align-items: center; gap: .3rem; padding: .2rem .55rem; min-height: 28px;
      border: 1px solid var(--border-color); border-radius: 999px; background: transparent; color: var(--text-main);
      font: inherit; font-size: .76rem; cursor: pointer; }
    .oa-seg-chip b { font-variant-numeric: tabular-nums; }
    .oa-seg-chip:hover { background: var(--hover-bg, var(--overlay-hover)); }
    .oa-seg-on { border-color: var(--action); box-shadow: inset 0 0 0 1px var(--action); }
    .oa-seg-chip:focus-visible, .oa-seg-pill:focus-visible, .oa-pdf:focus-visible { outline: 2px solid var(--action); outline-offset: 2px; }
    .oa-seg-pill { display: inline-flex; align-items: center; gap: .3rem; padding: .15rem .5rem; border-radius: 999px;
      border: 1px solid var(--border-color); background: transparent; color: var(--text-main); font: inherit; font-size: .74rem;
      white-space: nowrap; cursor: pointer; }
    .oa-seg-ro { cursor: default; }
    .oa-seg-pill .pi { font-size: .65rem; color: var(--text-muted); }
    [data-seg='sin_revisar'] { color: var(--text-muted); border-style: dashed; }
    .oa-seg-pill[data-seg='vigente'] { color: var(--ok-fg); border-color: var(--ok-fg); }
    .oa-seg-pill[data-seg='detenida_pago'], .oa-seg-pill[data-seg='detenida_logistica'] { color: var(--warn-fg); border-color: var(--warn-fg); }
    .oa-seg-pill[data-seg='backorder'] { color: var(--action); border-color: var(--action); }
    .oa-seg-pill[data-seg='no_surtida_cancelada'] { color: var(--bad-fg); border-color: var(--bad-fg); }

    /* [RA-PRO.67] El motivo por el que la orden sigue abierta. Tokens semanticos, nunca hex:
       el color NO es el unico portador -- la etiqueta dice lo mismo en palabras. */
    .oa-clase { display: inline-flex; align-items: center; white-space: nowrap;
                padding: .1rem .45rem; border-radius: var(--radius-sm, 4px);
                border: 1px solid var(--border-color); font-size: .74rem; font-weight: 600;
                color: var(--text-muted); }
    .oa-clase[data-clase='falta_entrada'] { color: var(--warn-fg); border-color: var(--warn-fg); }
    .oa-clase[data-clase='abortada'],
    .oa-clase[data-clase='cerrada_sin_rastro'] { color: var(--bad-fg); border-color: var(--bad-fg); }
    .oa-seg-chip[data-clase='falta_entrada'] b { color: var(--warn-fg); }
    .oa-seg-chip[data-clase='abortada'] b,
    .oa-seg-chip[data-clase='cerrada_sin_rastro'] b { color: var(--bad-fg); }
    .oa-pdf-cell { white-space: nowrap; }
    .oa-pdf { display: inline-flex; align-items: center; gap: .2rem; padding: .15rem .4rem; margin-right: .2rem; min-height: 26px;
      border: 1px solid var(--border-color); border-radius: var(--r-sm, 8px); background: transparent; color: var(--text-main);
      font: inherit; font-size: .72rem; cursor: pointer; }
    .oa-pdf:disabled { opacity: .5; cursor: default; }
    .oa-pdf .pi { font-size: var(--fs-xs); }

    .oa-dlg { display: flex; flex-direction: column; gap: .35rem; }
    .oa-dlg-sub { margin: 0 0 .4rem; font-size: .8rem; color: var(--text-muted); }
    .oa-dlg-lbl { font-size: .72rem; font-weight: 600; color: var(--text-main); margin-top: .35rem; }
    .oa-dlg-nota { width: 100%; resize: vertical; padding: .45rem .55rem; font: inherit; font-size: .85rem; color: var(--text-main);
      background: var(--card-bg); border: 1px solid var(--border-color); border-radius: var(--r-sm, 8px); }
    .oa-dlg-nota:focus { outline: none; border-color: var(--action); box-shadow: 0 0 0 2px var(--action-ring); }
    .oa-req { color: var(--bad-fg); font-weight: 600; }
    .oa-dlg-hint { margin: .25rem 0 0; font-size: .72rem; color: var(--text-muted); }
    .oa-dlg-err { margin: .25rem 0 0; font-size: .78rem; color: var(--bad-fg); }
    .oa-cv { margin: 0 .45rem; white-space: nowrap; font-variant-numeric: tabular-nums; }

    /* [PQ.110] Cancelar en Kepler. Separado de las acciones diarias por su propia linea; el boton
       va en --bad-fg (p-button-danger) y nunca en --action. */
    .oa-aviso-btn { all: unset; cursor: pointer; margin-left: .25rem; color: var(--action); font-weight: 600;
      text-decoration: underline; text-underline-offset: 2px; }
    .oa-aviso-btn:focus-visible { outline: 2px solid var(--action); outline-offset: 2px; border-radius: 2px; }
    .oa-pk-canc { margin-top: .6rem; padding-top: .6rem; border-top: 1px dashed var(--border-color); }
    .oa-pk-canc-msg { display: flex; gap: .45rem; align-items: flex-start; margin: .25rem 0; font-size: .8rem; line-height: 1.45; }
    .oa-pk-canc-msg .pi { margin-top: .15rem; font-size: var(--fs-xs); }
    .oa-canc-que { margin: 0 0 .35rem; font-size: .85rem; line-height: 1.5; }
    /* [PQ.160] La tabla de cantidades: la columna «Nueva» es la única que se escribe; la fila que cambia se marca. */
    .oa-ed-tabla { overflow-x: auto; max-height: 50vh; overflow-y: auto; }
    .oa-ed { width: 100%; border-collapse: collapse; font-size: .82rem; }
    .oa-ed th { text-align: left; font-size: .7rem; font-weight: 600; color: var(--text-muted); padding: .3rem .4rem; border-bottom: 1px solid var(--border-color); position: sticky; top: 0; background: var(--surface-card); }
    .oa-ed td { padding: .3rem .4rem; border-bottom: 1px solid var(--border-color); vertical-align: middle; }
    .oa-ed .comm-num { text-align: right; }
    .oa-ed-in { width: 6.5rem; text-align: right; font-variant-numeric: tabular-nums; }
    .oa-ed-cambia td { background: color-mix(in oklab, var(--action) 8%, transparent); }
    .oa-ed-total { margin: .4rem 0 0; font-size: .85rem; font-variant-numeric: tabular-nums; }
    .oa-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    .oa-canc-ok { display: flex; gap: .45rem; align-items: flex-start; margin: 0; font-size: .9rem; line-height: 1.5; }
    .oa-canc-ok .pi { color: var(--ok-fg); margin-top: .2rem; }
  `],
})
export class ComprasOcAbiertasComponent implements OnInit {
  /** [NAV.6] La barra del apartado «Seguimiento de compra» del sidebar de Compras: la pintan todas sus páginas. */
  readonly apartadoTabs = SEGUIMIENTO_COMPRA_TABS;

  /**
   * `[UIM.8]` La barra «Ordenar» de la tabla apilada (el encabezado, que ordena, no se ve apilado). Llama al MISMO
   * `sort()` de la tabla que el encabezado: el estado vive en la tabla y los dos nunca discrepan.
   */
  readonly tablaOc = viewChild<Table>('tabla');
  readonly ordenesMovil = [
    { campo: 'fecha_oc', texto: 'Fecha' }, { campo: 'dias', texto: 'Abierta' }, { campo: 'valor', texto: 'Total' },
    { campo: 'proveedor', texto: 'Proveedor' }, { campo: 'almacen', texto: 'Sucursal' },
    { campo: '_claseLabel', texto: 'Estado' }, { campo: 'folio', texto: 'Folio' },
  ] as const;
  ordenarMovil(campo: string, ev: Event): void { this.tablaOc()?.sort({ originalEvent: ev, field: campo }); }
  ordenIcono(campo: string): string {
    const t = this.tablaOc();
    if (!t || t.sortField !== campo) return 'pi pi-sort-alt';
    return t.sortOrder === 1 ? 'pi pi-sort-amount-up-alt' : 'pi pi-sort-amount-down';
  }

  private readonly api = inject(ComprasService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly rows = signal<OpenOcRow[]>([]);
  readonly total = signal(0);
  readonly curva = signal<OpenOcResponse['curva']>([]);
  readonly loading = signal(false);

  fMinDays = 0;
  fSuc = '';
  edadOpts = [
    { label: 'Todas', value: 0 },
    { label: 'Abiertas +8 días', value: 8 },
    { label: 'Abiertas +30 días', value: 31 },
    { label: 'Abiertas +60 días', value: 61 },
  ];
  /**
   * [RA-PRO.60] Sucursales desde la base, no escritas a mano: la lista vieja no tenía 07 ni 08
   * (que sí tienen órdenes abiertas) y dejaba 02/04/05 sin nombre. Sale del mismo lookup que usa
   * el pedido, que YA viene recortado al alcance de la persona. Sólo códigos numéricos: son las
   * sucursales Kepler, que es donde viven las órdenes de compra (`MD-*` es historia Wincaja).
   */
  readonly sucOpts = signal<{ label: string; value: string }[]>([]);

  // [RA-PRO.60] Del servidor, sobre TODAS las órdenes: antes se contaban sobre la tabla, que
  // corta en 500.
  readonly mostradas = signal(0);
  readonly truncado = signal(false);
  readonly totalMinimo = signal(false);

  // ── [RA-PRO.62] Seguimiento de Compras ───────────────────────────────────────────────────
  // Registro propio (no toca Kepler). Se ve con COMPRAS_PEDIDO_VER; se cambia con _GESTIONAR.
  private readonly auth = inject(AuthService);
  private readonly perms = inject(PermissionsService);
  /** `[PQ.28]` El enlace al histórico sólo para quien puede abrirlo: un enlace a «sin acceso» no ayuda. */
  readonly puedeHistorico = this.perms.isAdmin() || this.perms.has(Permission.COMPRAS_ORDENES_VER);
  readonly canManage = computed(() =>
    this.perms.isAdmin() || this.auth.user()?.permissions?.[Permission.COMPRAS_PEDIDO_GESTIONAR] === true);

  /** `false` mientras la migración del seguimiento no esté aplicada (lo dice el servidor). */
  readonly seguimientoHabilitado = signal(false);
  /** Editar = tener el permiso Y que la tabla exista. */
  readonly puedeEditar = computed(() => this.canManage() && this.seguimientoHabilitado());

  /** Conteo por estatus sobre TODAS las órdenes (lo calcula el servidor). */
  readonly porSeguimiento = signal<Record<string, number>>({});
  /** Filtro de la tabla por estatus ('' = todas, 'sin_revisar' = sin registro). */
  readonly fSeg = signal<string>('');
  /** `[PQ.84]` Folio de la OC, de su requisición (Suite o Kepler) o proveedor. */
  readonly fBuscar = signal<string>('');
  /** `[PQ.84]` De qué requisición salió ('' = cualquiera). */
  readonly fOrigen = signal<OrigenOc | ''>('');
  /** Las opciones llevan su cuenta sobre lo que trajo la tabla: se ve cuántas hay antes de elegir. */
  readonly origenOpts = computed(() => {
    const n: Record<OrigenOc, number> = { suite: 0, kepler: 0, sin: 0 };
    for (const o of this.rows()) n[origenOc(o)]++;
    return (Object.keys(ORIGEN_OC_LABEL) as OrigenOc[]).map((k) => ({ value: k, label: `${ORIGEN_OC_LABEL[k]} (${n[k].toLocaleString('es-MX')})` }));
  });

  // ── [RA-PRO.67] Por qué sigue abierta ──────────────────────────────────────────────────
  /** Conteo y dinero por clase sobre TODAS las órdenes (lo calcula el servidor). */
  readonly porClase = signal<Record<string, number>>({});
  readonly muertas = signal(0);
  readonly valorMuertas = signal(0);
  /** `false` mientras la vista no traiga `estado_cadena`: la pantalla lo DECLARA, no pinta ceros. */
  readonly clasifOk = signal(false);
  /** Filtro de la tabla por clase ('' = todas). */
  readonly fClase = signal<string>('');
  readonly claseOpts = CLASES_OC.map((c) => ({
    value: c as string, label: CLASE_OC_LABEL[c], accion: CLASE_OC_ACCION[c],
  }));
  /**
   * Qué hacer con esta clase, para el `title` de la pastilla.
   *
   * ⚠️ Es un MÉTODO y no el mapa expuesto al template a propósito: `let-o` de `p-table` llega
   * como `any`, y con `strictTemplates` indexar un `Record<ClaseOc, string>` con `any` es
   * TS7053. Acá el tipo se conoce, y el `?? ''` cubre una clase que el servidor mande y el
   * front todavía no tenga — sin reventar la fila.
   */
  claseAccion(c: ClaseOc | string | null | undefined): string {
    return CLASE_OC_ACCION[c as ClaseOc] ?? '';
  }

  /** Quita los dos filtros de cliente (chips). La sucursal y la antigüedad son del servidor. */
  limpiarFiltros(): void { this.fSeg.set(''); this.fClase.set(''); this.fBuscar.set(''); this.fOrigen.set(''); this.syncUrl(); }

  /**
   * `[RA-PRO.69]` DESIGN.md §800 (binding): en Operations el filtro activo vive en la URL.
   * Sin esto, F5 borraba sucursal, antigüedad y los dos chips, y no se podía mandar
   * "mirá estas diez" por chat — la otra persona abría la pantalla entera.
   */
  syncUrl(): void {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        suc: this.fSuc || null,
        dias: this.fMinDays || null,
        clase: this.fClase() || null,
        seg: this.fSeg() || null,
        q: this.fBuscar().trim() || null,
        origen: this.fOrigen() || null,
      },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }
  readonly segOpts = [
    { value: 'sin_revisar', label: OC_SIN_REVISAR },
    ...OC_SEGUIMIENTO_ESTATUS.map((v) => ({ value: v as string, label: OC_SEGUIMIENTO_LABEL[v] })),
  ];
  readonly segEditOpts = OC_SEGUIMIENTO_ESTATUS.map((v) => ({ value: v, label: OC_SEGUIMIENTO_LABEL[v] }));
  readonly filas = computed<FilaOc[]>(() => {
    const f = this.fSeg();
    const c = this.fClase();
    // [RA-PRO.69] La clase se materializa UNA vez por fila: la necesitan el filtro, la columna
    // ordenable y el chip, y recalcularla en cada uno daba tres lecturas del mismo hecho.
    let r: FilaOc[] = this.rows().map((o) => {
      const k = clasificarOc(o.estado_cadena, o.pendiente_en_erp);
      return { ...o, _clase: k, _claseLabel: CLASE_OC_LABEL[k] };
    });
    if (f) r = r.filter((o) => (o.seguimiento?.estatus ?? 'sin_revisar') === f);
    // [PQ.29] Sin filtro, lo que Compras ya dio por «No surtida / cancelada» no se lista como
    // abierta: la decisión ya se tomó. Sigue a un clic en su botón, que dice cuántas son.
    else r = r.filter((o) => o.seguimiento?.estatus !== 'no_surtida_cancelada');
    // [RA-PRO.67] Mismo límite que el filtro de seguimiento: recorre sólo lo que la tabla trajo
    // (el número del chip sí cuenta todas). Ya lo declara el aviso de `truncado`.
    if (c) r = r.filter((o) => o._clase === c);
    // [PQ.84]
    const b = this.fBuscar();
    if (b.trim()) r = r.filter((o) => coincideOc(o, b));
    const og = this.fOrigen();
    if (og) r = r.filter((o) => origenOc(o) === og);
    return r;
  });

  // ── [RA-PRO.69] Los totales siguen al filtro ────────────────────────────────────────────
  // Antes la tira de arriba salia del servidor sobre TODAS las ordenes y los chips filtraban
  // solo la tabla: tocabas "Compra abortada - 10", veias 10 filas y el contador seguia diciendo
  // "296 de 296". El numero contradecia lo que tenias enfrente.
  /** `true` cuando hay algun filtro de cliente puesto (chip de clase o de seguimiento). */
  readonly filtrado = computed(() => !!this.fSeg() || !!this.fClase() || !!this.fBuscar().trim() || !!this.fOrigen() || this.noSurtidas() > 0);
  /** `[PQ.29]` Las que Compras marcó «No surtida / cancelada» (sobre TODAS, como los demás botones). */
  readonly noSurtidas = computed(() => this.porSeguimiento()['no_surtida_cancelada'] ?? 0);
  readonly filtroValor = computed(() => this.filas().reduce((a, o) => a + (Number(o.valor) || 0), 0));
  readonly filtroLineas = computed(() => this.filas().reduce((a, o) => a + (Number(o.lineas) || 0), 0));
  /** El valor pesado por la curva, con la MISMA regla del servidor: sin curva cuenta completo. */
  readonly filtroEsperado = computed(() =>
    this.filas().reduce((a, o) => a + (Number(o.valor) || 0) * ((o.prob ?? 100) / 100), 0));

  // ── [RA-PRO.69] Detalle en side-peek (DESIGN_TABLES SS4.5: row-click -> side-peek) ───────
  // El endpoint de detalle existia desde [RA-PRO.61] y su UNICO consumidor era el PDF: se pedia
  // el % surtido, los renglones, las recepciones y la historia, se renderizaban a un PDF y se
  // tiraban. Para saber cuanto habia llegado de una orden habia que descargar un archivo.
  readonly peekOpen = signal(false);
  readonly peekOrden = signal<FilaOc | null>(null);
  readonly peekData = signal<OcDetalle | null>(null);
  readonly peekLoading = signal(false);
  readonly peekError = signal<string | null>(null);
  private peekSub: Subscription | null = null;

  // ── `[PGP.143]` Los anticipos de cada orden, y pedir uno desde ella ───────────────────────────
  // El seguimiento de anticipos (`GET supplier-obligations/anticipos`, 180 días) ya trae la etapa y sus OC
  // de Kepler: se lee UNA vez y se cruza por sucursal + folio (`anticiposDeOc`, del contrato). Las órdenes
  // de esta pantalla son de 120 días: sus anticipos caben en esa ventana.
  private readonly http = inject(HttpClient);
  /** Lo leen Compras y Finanzas (medido 2026-11-17: todos los roles que entran aquí tienen una de las dos). */
  readonly puedeVerAnticipos = this.perms.hasAny(Permission.COMPRAS_OBLIGACIONES_VER, Permission.FINANCE_PAYMENTS_VER);
  /** `[PQ.151]` Emparejar las facturas del proveedor con sus OC (la llave está sin repartir: Edgar). */
  readonly puedeAviso = this.perms.has(Permission.COMPRAS_AVISO_ENTREGA);
  /** Pide quien puede pedir en el Calendario (D14): la MISMA lista que el servidor. */
  readonly puedePedirAnticipo = this.perms.hasAny(...PERMISOS_PEDIR_ANTICIPO);
  readonly anticipos = signal<AnticipoSolicitadoRow[]>([]);
  readonly anticiposListos = signal(false);
  readonly anticiposError = signal(false);
  private anticiposSeq = 0;
  cargarAnticipos(): void {
    if (!this.puedeVerAnticipos) return;
    const seq = ++this.anticiposSeq;
    this.anticiposError.set(false);
    this.http.get<AnticipoSolicitadoRow[]>(`${environment.apiUrl}/commercial/supplier-obligations/anticipos`).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => { if (seq !== this.anticiposSeq) return; this.anticipos.set(r ?? []); this.anticiposListos.set(true); },
      // Sin poder leerlos se DICE en el detalle; en la lista no se pinta «sin anticipo».
      error: () => { if (seq !== this.anticiposSeq) return; this.anticipos.set([]); this.anticiposError.set(true); },
    });
  }
  /** Por orden (sucursal|folio): el total de sus anticipos vivos. Sólo las que tienen. */
  readonly anticipoPorOc = computed(() => {
    const m = new Map<string, number>();
    const ants = this.anticipos();
    if (!ants.length) return m;
    for (const o of this.rows()) {
      const { total } = anticiposDeOc(ants, o.almacen, o.folio);
      if (total > 0) m.set(`${o.almacen}|${o.folio}`, total);
    }
    return m;
  });
  readonly anticiposPeek = computed(() => {
    const o = this.peekOrden();
    return o ? anticiposDeOc(this.anticipos(), o.almacen, o.folio) : null;
  });
  etapaAnticipo(e: EtapaSolicitudAnticipo): string { return ETAPA_ANTICIPO_TEXTO[e]; }
  /** Kepler `c43`: sólo pendiente (N) o recibida en parte (R) acepta anticipo (la misma regla del formulario). */
  aceptaAnticipo(o: { estatus: string }): boolean { return ['N', 'R'].includes(String(o.estatus ?? '').trim()); }
  pedirAnticipo(o: FilaOc, dlg: PedirAnticipoDialogComponent): void {
    dlg.abrirParaOc({ sucursal: o.almacen, folio: o.folio, codigo: o.proveedor_codigo ?? null, nombre: o.proveedor });
  }

  abrirDetalle(o: FilaOc): void {
    this.peekOrden.set(o);
    this.peekData.set(null);
    this.peekError.set(null);
    this.peekLoading.set(true);
    this.peekOpen.set(true);
    this.peekSub?.unsubscribe();
    this.peekSub = this.api.openPurchaseOrderDetail(o.almacen, o.folio)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (d) => { this.peekData.set(d); this.peekLoading.set(false); },
        error: () => {
          this.peekError.set('No se pudo traer el detalle de la orden. Vuelve a intentar.');
          this.peekLoading.set(false);
        },
      });
    this.revisarCancelacion(o);
    this.revisarEdicion(o);
    this.cargarReparticion(o);
  }

  // ── [PQ.196] La repartición de la compra: a qué sucursal le toca cada caja, sin precios ───────
  // Sólo lee. Si la compra no se reparte (todo se queda en la que recibe), el panel no muestra nada nuevo;
  // si la orden se hizo a mano en Kepler, lo dice. El PDF es para quien reparte (D51).
  readonly reparto = signal<ReparticionCompraDto | null>(null);
  readonly repartoError = signal(false);
  readonly repartoCargando = signal(false);
  private repartoSeq = 0;
  cargarReparticion(o: FilaOc): void {
    const seq = ++this.repartoSeq;
    this.reparto.set(null);
    this.repartoError.set(false);
    this.repartoCargando.set(true);
    this.api.ocReparticion(o.almacen, o.folio).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => { if (seq === this.repartoSeq) { this.reparto.set(d); this.repartoCargando.set(false); } },
      error: () => { if (seq === this.repartoSeq) { this.repartoError.set(true); this.repartoCargando.set(false); } },
    });
  }
  /** Cancelada desde aquí: la réplica de Kepler tarda en decirlo, así que la hoja se quita ya. */
  canceladaAqui(): boolean {
    const p = this.peekOrden();
    return !!p && this.canceladasAqui().has(this.llaveOc(p));
  }
  readonly cj = cj;
  readonly textoEdicion = textoEdicion;
  enUnidad(d: ReparticionCompraDto): string { return textoEnUnidad(d); }
  sinUnidad(d: ReparticionCompraDto): string {
    const n = d.total.sin_factor;
    return n ? (n === 1 ? '1 producto: Kepler no dice su unidad' : `${n} productos: Kepler no dice su unidad`) : '';
  }
  /** Cajas de un producto en una sucursal; vacío si no le toca nada. */
  celdaReparto(r: ReparticionCompraDto['renglones'][number], code: string | null): string {
    const v = r.por_sucursal[code ?? ''];
    return v ? `${cj(v)} cj` : '';
  }
  /**
   * `[PQ.196.1]` Se vuelve a leer al imprimir, como ya hace la ficha de la requisición: la hoja dice la hora en que se
   * consultaron los datos, y el panel puede llevar rato abierto (o la orden, recién cambiada).
   */
  imprimirReparticion(): void {
    const o = this.peekOrden();
    if (!o || this.reparto()?.estado !== 'repartida' || this.pdfFolio()) return;
    this.pdfFolio.set(`rep-${o.folio}`);
    this.pdfError.set(null);
    const seq = ++this.repartoSeq;
    this.api.ocReparticion(o.almacen, o.folio).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => {
        if (seq === this.repartoSeq) { this.reparto.set(d); this.repartoCargando.set(false); }
        if (d.estado !== 'repartida') {
          this.pdfError.set(`Sin hoja de repartición. ${d.motivo ?? 'Esta compra no se reparte.'}`);
          this.pdfFolio.set(null);
          return;
        }
        generarReparticionPdf(d, this.auth.user()?.username || 'Compras', 'oc-abiertas')
          .catch(() => this.pdfError.set('No se generó el PDF de repartición. Vuelve a intentar.'))
          .finally(() => this.pdfFolio.set(null));
      },
      error: () => { this.pdfError.set('No se generó el PDF de repartición. Vuelve a intentar.'); this.pdfFolio.set(null); },
    });
  }

  // ── [PQ.110] Cancelar la OC en Kepler ────────────────────────────────────────────────────
  // La regla vive en el servidor (interruptor por sucursal, tope del día, estado de la OC, vale vivo,
  // requisición): la pantalla PREGUNTA si se puede antes de ofrecer el botón, y si no, dice por qué.
  readonly canCancelar = this.perms.has(Permission.COMPRAS_OC_CANCELAR);
  readonly motivoMin = OC_CANCELAR_MOTIVO_MIN;
  readonly cancInfo = signal<OcCancelacionDisponibleDto | null>(null);
  readonly cancInfoError = signal(false);
  private cancInfoSub: Subscription | null = null;
  readonly cancOrden = signal<FilaOc | null>(null);
  readonly cancMotivo = signal('');
  readonly cancError = signal<string | null>(null);
  readonly cancEnviando = signal(false);
  readonly cancResultado = signal<OcCancelacionDto | null>(null);
  /** La misma regla que el servidor (`motivoValido`): espacios colapsados, al menos N letras. */
  readonly motivoOk = computed(() => this.cancMotivo().replace(/\s+/g, ' ').trim().length >= OC_CANCELAR_MOTIVO_MIN);
  /**
   * Órdenes canceladas desde esta pantalla en esta visita. La réplica de Kepler tarda uno o dos
   * minutos en verlas canceladas; mientras, la fila lo dice en vez de seguir afirmando «Pendiente».
   */
  readonly canceladasAqui = signal<ReadonlySet<string>>(new Set<string>());
  private llaveOc(o: { almacen: string; folio: string }): string { return `${o.almacen}|${o.folio}`; }

  private revisarCancelacion(o: FilaOc): void {
    this.cancInfo.set(null);
    this.cancInfoError.set(false);
    this.cancInfoSub?.unsubscribe();
    if (!this.canCancelar) return;
    this.cancInfoSub = this.api.ocCancelacion(o.almacen, o.folio).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => this.cancInfo.set(r),
      error: () => this.cancInfoError.set(true),
    });
  }

  abrirCancelar(o: FilaOc): void {
    if (!this.cancInfo()?.disponible) return;
    this.cancOrden.set(o);
    // Si Compras ya la marcó «No surtida / cancelada», su nota ES el motivo: no se teclea dos veces.
    const s = o.seguimiento;
    this.cancMotivo.set(s?.estatus === 'no_surtida_cancelada' && s.nota ? s.nota : '');
    this.cancError.set(null);
    this.cancResultado.set(null);
  }

  /** Mientras se envía no se cierra: la respuesta tardía no tendría dónde decir qué pasó en Kepler. */
  cerrarCancelar(): void {
    if (this.cancEnviando()) return;
    const cancelada = this.cancResultado()?.estado === 'cancelada';
    this.cancOrden.set(null);
    this.cancResultado.set(null);
    // Los conteos son sobre TODAS las órdenes y sólo el servidor los sabe.
    if (cancelada) this.reload();
  }

  /** Ficha de la última petición: una respuesta vieja no pisa el diálogo actual. */
  private cancReq = 0;
  confirmarCancelar(): void {
    const o = this.cancOrden();
    if (!o || this.cancEnviando() || !this.motivoOk()) return;
    this.cancEnviando.set(true); // en el mismo clic: el doble clic no manda dos
    this.cancError.set(null);
    const req = ++this.cancReq;
    this.api.cancelarOc(o.almacen, o.folio, this.cancMotivo()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        if (req !== this.cancReq) return;
        this.cancEnviando.set(false);
        this.cancResultado.set(r);
        if (r.estado === 'cancelada') this.canceladasAqui.update((s) => new Set(s).add(this.llaveOc(o)));
        // El detalle abierto se vuelve a preguntar: ya no ofrece el botón y dice quién y cuándo.
        const p = this.peekOrden();
        if (p && this.llaveOc(p) === this.llaveOc(o)) { this.revisarCancelacion(p); this.cargarReparticion(p); }
      },
      error: (e) => {
        if (req !== this.cancReq) return;
        this.cancEnviando.set(false);
        // Un 4xx/5xx del servidor trae su porqué. Sin respuesta NO se sabe si Kepler cambió: se dice así.
        this.cancError.set(e?.error?.message
          || 'No se pudo confirmar la cancelación. Vuelve a abrir la orden para ver si quedó cancelada en Kepler.');
      },
    });
  }

  // ── [PQ.160] Editar las cantidades en Kepler ────────────────────────────────────────────────
  // Como cancelar: la regla vive en el servidor y la pantalla PREGUNTA antes de ofrecer el botón.
  readonly canEditarOc = this.perms.has(Permission.COMPRAS_OC_EDITAR);
  readonly edMotivoMin = OC_EDITAR_MOTIVO_MIN;
  readonly edInfo = signal<OcEdicionDisponibleDto | null>(null);
  private edInfoSub: Subscription | null = null;
  readonly edOrden = signal<FilaOc | null>(null);
  readonly edRenglones = signal<OcEdicionRenglonDto[]>([]);
  /** Cantidad nueva por renglón; lo que no está aquí no cambia. */
  readonly edNuevas = signal<ReadonlyMap<number, number | null>>(new Map());
  readonly edMotivo = signal('');
  readonly edError = signal<string | null>(null);
  readonly edEnviando = signal(false);
  readonly edResultado = signal<OcEdicionDto | null>(null);
  readonly abs = Math.abs;

  private revisarEdicion(o: FilaOc): void {
    this.edInfo.set(null);
    this.edInfoSub?.unsubscribe();
    if (!this.canEditarOc) return;
    this.edInfoSub = this.api.ocEdicion(o.almacen, o.folio).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => this.edInfo.set(r),
      // Sin respuesta no se ofrece el botón: no se dibuja uno que no se sabe si funciona.
      error: () => this.edInfo.set(null),
    });
  }

  abrirEdicion(o: FilaOc): void {
    const info = this.edInfo();
    if (!info?.disponible) return;
    this.edOrden.set(o);
    this.edRenglones.set(info.renglones);
    this.edNuevas.set(new Map());
    this.edMotivo.set('');
    this.edError.set(null);
    this.edResultado.set(null);
  }

  edCantidad(l: OcEdicionRenglonDto): number | null {
    const m = this.edNuevas();
    return m.has(l.renglon) ? (m.get(l.renglon) ?? null) : l.cantidad;
  }
  ponerCantidad(l: OcEdicionRenglonDto, v: unknown): void {
    const n = v === '' || v === null || v === undefined ? null : Number(v);
    this.edNuevas.update((m) => new Map(m).set(l.renglon, Number.isFinite(n as number) ? (n as number) : null));
  }
  cambiaRenglon(l: OcEdicionRenglonDto): boolean {
    const n = this.edCantidad(l);
    return n !== null && Math.round(n * 10000) !== Math.round(l.cantidad * 10000);
  }
  /** Como el servidor: cantidad base = presentación × empaque, importe = base × costo base (costo de la presentación / empaque). */
  importeNuevo(l: OcEdicionRenglonDto): number {
    const n = this.edCantidad(l);
    if (n === null || !(n > 0)) return 0;
    return Math.round(n * l.costo * 100) / 100;
  }
  // Métodos y no `computed`: la plantilla los llama y lee las señales igual (sigue reactiva), y la prueba los ejerce.
  subtotalHoy(): number { return Math.round(this.edRenglones().reduce((s, l) => s + l.importe, 0) * 100) / 100; }
  subtotalNuevo(): number {
    return Math.round(this.edRenglones().reduce((s, l) => s + (this.cambiaRenglon(l) ? this.importeNuevo(l) : l.importe), 0) * 100) / 100;
  }
  edCantidadMala(): boolean {
    for (const [, v] of this.edNuevas()) if (v === null || !(v > 0)) return true;
    return false;
  }
  /** Sólo los renglones que cambian: lo que va al servidor. */
  edCambios(): Array<{ renglon: number; cantidad: number }> {
    return this.edRenglones().filter((l) => this.cambiaRenglon(l)).map((l) => ({ renglon: l.renglon, cantidad: this.edCantidad(l) as number }));
  }
  edListo(): boolean {
    return this.edCambios().length > 0 && !this.edCantidadMala()
      && this.edMotivo().replace(/\s+/g, ' ').trim().length >= OC_EDITAR_MOTIVO_MIN;
  }

  /** Mientras se envía no se cierra: la respuesta tardía no tendría dónde decir qué pasó en Kepler. */
  cerrarEdicion(): void {
    if (this.edEnviando()) return;
    const aplicada = this.edResultado()?.estado === 'aplicada';
    this.edOrden.set(null);
    this.edResultado.set(null);
    if (aplicada) {
      const p = this.peekOrden();
      if (p) this.abrirDetalle(p);
      this.reload();
    }
  }

  private edReq = 0;
  confirmarEdicion(): void {
    const o = this.edOrden();
    if (!o || this.edEnviando() || !this.edListo()) return;
    this.edEnviando.set(true);
    this.edError.set(null);
    const req = ++this.edReq;
    this.api.editarOc(o.almacen, o.folio, this.edCambios(), this.edMotivo()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        if (req !== this.edReq) return;
        this.edEnviando.set(false);
        this.edResultado.set(r);
        const p = this.peekOrden();
        if (p && this.llaveOc(p) === this.llaveOc(o)) this.revisarEdicion(p);
      },
      error: (e) => {
        if (req !== this.edReq) return;
        this.edEnviando.set(false);
        this.edError.set(e?.error?.message
          || 'No se pudo confirmar el cambio. Vuelve a abrir la orden para ver si Kepler ya tiene las cantidades nuevas.');
      },
    });
  }

  /** El % que ya llegó. `null` = la orden no tiene importe: se DECLARA, no se dibuja 0%. */
  readonly peekPct = computed(() => this.peekData()?.pct_surtido ?? null);

  // Diálogo de cambio de estatus. Señales (no campos planos): `notaRequerida` es un computed.
  readonly segOrden = signal<OpenOcRow | null>(null);
  readonly segEstatus = signal<OcSeguimientoEstatus>('vigente');
  readonly segNota = signal('');
  readonly segError = signal<string | null>(null);
  readonly segGuardando = signal(false);
  readonly notaRequerida = computed(() => notaObligatoria(this.segEstatus()));
  readonly notaMax = OC_NOTA_MAX;

  segLabel(o: OpenOcRow): string { return o.seguimiento ? OC_SEGUIMIENTO_LABEL[o.seguimiento.estatus] : OC_SIN_REVISAR; }
  /** `[RA-PRO.69]` El rótulo de un estatus suelto (la historia trae el valor, no la orden). */
  segEstatusLabel(e: OcSeguimientoEstatus): string { return OC_SEGUIMIENTO_LABEL[e] ?? String(e); }
  /** Ancho de la barra de surtido, acotado a 100: una orden sobre-surtida no se sale de la caja. */
  readonly barPct = computed(() => Math.max(0, Math.min(100, this.peekPct() ?? 0)));
  segTitle(o: OpenOcRow): string {
    if (!this.seguimientoHabilitado()) {
      return 'El registro de seguimiento todavía no está habilitado: falta aplicar la migración en la base.';
    }
    const s = o.seguimiento;
    if (!s) return this.puedeEditar() ? 'Nadie la ha revisado. Clic para registrar el estatus.' : 'Nadie la ha revisado.';
    const cuando = new Date(s.actualizado_en).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' });
    return `${OC_SEGUIMIENTO_LABEL[s.estatus]}${s.nota ? ` — ${s.nota}` : ''}\n${s.actualizado_por ?? '—'} · ${cuando}`;
  }
  abrirSeguimiento(o: OpenOcRow): void {
    if (!this.puedeEditar()) return;
    this.segOrden.set(o);
    this.segEstatus.set(o.seguimiento?.estatus ?? 'vigente');
    this.segNota.set(o.seguimiento?.nota ?? '');
    this.segError.set(null);
  }
  /** Mientras se guarda no se cierra: si se cerrara, la respuesta tardía no tendría a quién avisarle. */
  cerrarSeguimiento(): void {
    if (this.segGuardando()) return;
    this.segOrden.set(null);
  }
  /** Ficha de la última petición de guardado: una respuesta vieja no pisa el diálogo actual. */
  private segReq = 0;
  guardarSeguimiento(): void {
    const o = this.segOrden();
    if (!o || this.segGuardando()) return;
    // La misma regla que aplica el servidor: el aviso sale aquí sin ir y volver.
    const v = validarSeguimiento(this.segEstatus(), this.segNota());
    if (!v.ok) { this.segError.set(v.error); return; }
    this.segGuardando.set(true);
    const req = ++this.segReq;
    this.api.setPurchaseOrderFollowup(o.almacen, o.folio, { estatus: v.estatus, nota: v.nota })
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        // Se recarga en vez de parchar el renglón: los conteos por estatus son sobre TODAS las
        // órdenes y sólo el servidor los sabe.
        next: () => {
          if (req !== this.segReq) return;
          this.segGuardando.set(false);
          this.cerrarSeguimiento();
          this.reload();
        },
        error: (e) => {
          if (req !== this.segReq) return;
          this.segGuardando.set(false);
          this.segError.set(e?.error?.message || 'No se pudo guardar el estatus. Intenta de nuevo.');
        },
      });
  }

  // ── [RA-PRO.61] PDF de la orden ──────────────────────────────────────────────────────────
  private readonly sucNombre = signal(new Map<string, string>());
  /** 'SUC-FOLIO' de la orden cuyo PDF se está armando (uno a la vez). */
  readonly pdfFolio = signal<string | null>(null);
  /** Qué versión se está armando: el spinner sale sólo en el botón que se tocó. */
  readonly pdfInterno = signal(false);
  readonly pdfError = signal<string | null>(null);
  /**
   * `[RA-PRO.69]` Si la carga falla, la pantalla ponia TODO en cero y caia al estado vacio:
   * "No hay órdenes de compra abiertas · Kepler no tiene ninguna orden sin su entrada".
   * Eso es afirmar un hecho del ERP a partir de una petición que no llegó. Ahora se declara
   * el error y se ofrece reintentar (DESIGN_TABLES §3: nunca en blanco silencioso).
   */
  readonly cargaError = signal(false);

  imprimir(o: OpenOcRow, interno: boolean): void {
    if (this.pdfFolio()) return;
    this.pdfFolio.set(`${o.almacen}-${o.folio}`);
    this.pdfInterno.set(interno);
    this.pdfError.set(null);
    this.api.openPurchaseOrderDetail(o.almacen, o.folio).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: async (d) => {
        try {
          await generarOcPdf(d, {
            emitido: new Date(), elaboro: this.auth.user()?.username || 'Compras',
            sucursalNombre: this.sucNombre().get(o.almacen) ?? null, interno,
          });
        } catch {
          this.pdfError.set(`No se pudo generar el PDF de la orden ${o.almacen}-${o.folio}.`);
        } finally {
          this.pdfFolio.set(null);
        }
      },
      error: () => {
        this.pdfError.set(`No se pudo traer la orden ${o.almacen}-${o.folio} para el PDF.`);
        this.pdfFolio.set(null);
      },
    });
  }

  ngOnInit(): void {
    // [PGP.143] Los anticipos van aparte (~250 ms) y no detienen la lista.
    this.cargarAnticipos();
    // [RA-PRO.69] Estado en URL: rehidratar antes del primer reload (F5 y deep-link).
    const q = this.route.snapshot.queryParamMap;
    const suc = q.get('suc');
    if (suc && /^\d{2}$/.test(suc)) this.fSuc = suc;
    const dias = Number(q.get('dias'));
    if (Number.isFinite(dias) && this.edadOpts.some((o) => o.value === dias)) this.fMinDays = dias;
    const clase = q.get('clase');
    if (clase && (CLASES_OC as readonly string[]).includes(clase)) this.fClase.set(clase);
    const seg = q.get('seg');
    if (seg && this.segOpts.some((o) => o.value === seg)) this.fSeg.set(seg);
    // [PQ.84]
    const buscar = q.get('q');
    if (buscar) this.fBuscar.set(buscar.slice(0, 80));
    const origen = q.get('origen');
    if (origen && origen in ORIGEN_OC_LABEL) this.fOrigen.set(origen as OrigenOc);

    this.api.filters().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (f) => {
        const ws = (f.warehouses ?? []).filter((w) => /^\d{2}$/.test(String(w.code)));
        this.sucOpts.set(ws.map((w) => ({ label: `${w.code} · ${w.name}`, value: String(w.code) })));
        this.sucNombre.set(new Map(ws.map((w) => [String(w.code), w.name])));
      },
      // Sin la lista el filtro queda vacío, pero la tabla (que no depende de ella) sigue cargando.
      error: () => this.sucOpts.set([]),
    });
    this.reload();
  }

  /** La carga en curso: si se cambia el filtro antes de que responda, la vieja se cancela y no pisa a la nueva. */
  private reloadSub?: Subscription;

  reload(): void {
    this.loading.set(true);
    this.reloadSub?.unsubscribe();
    this.reloadSub = this.api.openPurchaseOrders({ sucursal: this.fSuc || undefined, min_days: this.fMinDays || undefined })
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (r) => {
          this.cargaError.set(false);
          this.rows.set(r.rows ?? []);
          this.total.set(r.total ?? 0);
          this.mostradas.set(r.mostradas ?? (r.rows ?? []).length);
          this.truncado.set(!!r.truncado);
          this.totalMinimo.set(!!r.total_minimo);
          this.porSeguimiento.set(r.por_seguimiento ?? {});
          this.porClase.set(r.por_clase ?? {});
          this.muertas.set(r.muertas ?? 0);
          this.valorMuertas.set(r.valor_muertas ?? 0);
          this.clasifOk.set(!!r.clasificacion_disponible);
          this.seguimientoHabilitado.set(!!r.seguimiento_habilitado);
          this.curva.set(r.curva ?? []);
          this.loading.set(false);
        },
        // No se traga el error: la tabla queda vacía pero el contador dice 0 y el usuario ve
        // que algo falló al recargar (DESIGN §Ing.UI 6).
        // [RA-PRO.60] Y los indicadores también se limpian: antes quedaban con los números de la
        // carga anterior junto a una tabla vacía, que se lee como dato.
        error: () => {
          this.cargaError.set(true);
          this.rows.set([]); this.total.set(0); this.mostradas.set(0);
          this.truncado.set(false); this.totalMinimo.set(false); this.porSeguimiento.set({});
          this.porClase.set({}); this.muertas.set(0); this.valorMuertas.set(0); this.clasifOk.set(false);
          // Sin respuesta no se sabe si la tabla de seguimiento existe: no se ofrece editar.
          this.seguimientoHabilitado.set(false); this.curva.set([]);
          this.loading.set(false);
        },
      });
  }

  edadCls(o: OpenOcRow): string { return o.dias > 30 ? 'oa-edad-bad' : o.dias > 14 ? 'oa-edad-warn' : ''; }
  /**
   * `[PQ.28]` El estado en UNA frase: lo que la cadena de documentos demuestra y, sólo si sigue
   * pendiente en Kepler, la probabilidad de que llegue. Antes eran tres columnas con color
   * («Finalizada» + «Falta orden de entrada» + «0 %») diciendo lo mismo.
   */
  estadoTexto(o: FilaOc): string {
    // [PQ.110] Cancelada aquí y la réplica todavía la ve pendiente: se dice, no se afirma «Pendiente».
    if (o.estatus === 'N' && this.canceladasAqui().has(this.llaveOc(o))) return 'Cancelada desde la Suite · Kepler todavía no lo refleja';
    const base = this.clasifOk() ? o._claseLabel : this.estLabel(o.estatus);
    return o.estatus === 'N' && o.prob != null ? `${base} · llega ${o.prob} %` : base;
  }
  /** `[PQ.112.10]` El mismo mapa que el PDF (`ESTATUS_KEPLER`): R = «Parcial», no «Recibida». */
  estLabel(s: string): string {
    return ESTATUS_KEPLER[s] || s;
  }
  money(v: number | string | null | undefined) {
    return (Number(v ?? 0) || 0).toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });
  }
}
