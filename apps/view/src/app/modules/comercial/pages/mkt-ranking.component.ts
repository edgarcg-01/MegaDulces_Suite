import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { rxResource } from '@angular/core/rxjs-interop';
import { firstValueFrom, forkJoin } from 'rxjs';
import { TableModule } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { TextareaModule } from 'primeng/textarea';
import { PopoverModule } from 'primeng/popover';
import { DatePickerModule } from 'primeng/datepicker';
import { ToastModule } from 'primeng/toast';
import { MessageService } from 'primeng/api';
import { coincideBusqueda } from '@megadulces/ui-web';
import { PageTabsComponent } from '../../../shared/components/page-tabs/page-tabs.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { SegmentedComponent, type SegOption } from '../../../shared/components/segmented/segmented.component';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { ContextHelpComponent } from '../../../shared/context-help/context-help.component';
import { abrirPestanaParaPdf, cerrarPestanaDePdf, entregarPdf } from '../../../shared/util/abrir-pdf';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { PROMOS_TABS } from '../promos-tabs';
import {
  CANALES, CANAL_VENTA, Canal, MktRankingService, PromoVenta, SEMAFORO_TEXTO, Semaforo, VendedorVenta, VentaSemana, canalesSinContrastar, coincidePromoVenta, dinero,
  MAX_DIAS_RANGO, MECANICA_TEXTO, MecanicaPromocion, ParticipantePromo, RangoFechas, diasDeRango, moverSemana, pct, textoProductos, textoSemana,
  VendedorSinVenta,
} from '../mkt-ranking.service';
import { FilaVendedor, TRAMOS, VistaPromos, diasDesde, explicarGlobal, fechaCorta, motivoSinVenta, tramoDe, unirVendedores, vacioSinVenta } from '../mkt-vistas';
import { pdfReporte } from '../mkt-venta-pdf';
import {
  ColumnaRep, ConfigReporte, ConfigSeccion, EntradaReporte, PLANTILLAS, PlantillaId, SeccionId, TODOS_PROVEEDORES,
  armarReporte, columnasDeSeccion, columnasPorDefecto, configValida, plantilla, proveedoresDe, seccionDef,
} from '../mkt-reporte';

const TODOS = 'todos';
const n0 = (v: number) => v.toLocaleString('es-MX', { maximumFractionDigits: 2 });

/**
 * `[MKT.30]`/`[MKT.31]` **Promociones** — los dos rankings de Mercadotecnia (rediseño del 2026-11-19,
 * maqueta aprobada por el dev responsable, v14).
 *
 * Dos preguntas que no se mezclan:
 *  · «Ranking de promociones»: ¿qué promoción se vende más y dónde se movió? TODA la venta de la
 *    semana, los 4 canales; filtros canal · sucursal · zona; la promo abre por canal, sucursal y zona.
 *  · «Ranking de vendedores»: ¿quién vendió más? Sólo lo que se le CARGÓ a cada uno (en Sucursales,
 *    lo que la cajera le asignó en su arqueo); el vendedor abre sus promociones con precio y total.
 *
 * Jerarquía: primario = paquetes y el lugar; secundario = dinero, objetivo y avance; terciario =
 * el código, la ruta y las notas de método. «Objetivos» se cambian en un solo panel (Sucursales).
 * Lo que no se midió se dice (ADR-056): «sin dato» para el dinero sin producto, y el dinero de los
 * canales que aún no se contrastan contra Kepler lo lleva escrito junto a la cifra.
 */
@Component({
  selector: 'app-mkt-ranking',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, TableModule, ButtonModule, InputTextModule, TextareaModule, SelectModule, PopoverModule, DatePickerModule, ToastModule,
    PageTabsComponent, LoadStateComponent, FreshnessPillComponent, MetricStripComponent, SegmentedComponent, SidePeekComponent, ContextHelpComponent],
  providers: [MessageService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="surf-page vt">
      <p-toast></p-toast>
      <header class="surf-page-head">
        <div class="surf-page-head-text">
          <h1>Promociones <app-context-help topic="mkt-ranking" /></h1>
          <div class="vt-semana" role="group" aria-label="Semana">
            <button pButton type="button" class="p-button-sm p-button-text" (click)="cambiarSemana(-1)" [disabled]="!datos()" aria-label="Semana anterior">
              <span class="p-button-icon pi pi-chevron-left" aria-hidden="true"></span></button>
            <button type="button" class="vt-semana-btn" (click)="abrirCalendario(); calendario.toggle($event)" aria-haspopup="dialog" [disabled]="!datos()"
                    [attr.aria-label]="'Periodo: ' + (datos() ? semanaTexto() : 'cargando') + '. Elegir otra semana o un rango en el calendario'">
              <i [class]="actualizando() ? 'pi pi-spin pi-spinner' : 'pi pi-calendar'" aria-hidden="true"></i>
              <span>{{ datos() ? semanaTexto() : 'Cargando semana…' }}</span>
            </button>
            <span class="sr-only" role="status">{{ actualizando() ? 'Actualizando…' : '' }}</span>
            <!-- [MKT.58] Un solo calendario, dos formas: por semana o por rango de fechas (las reglas del rango son las de [MKT.51]). -->
            <p-popover #calendario appendTo="body" ariaLabel="Elegir periodo">
              <div class="vt-cal">
                <app-segmented [options]="opcionesModoCal" [value]="modoCal()" (valueChange)="cambiarModoCal($event)" ariaLabel="Elegir por"></app-segmented>
                @if (modoCal() === 'semana') {
                  <p-datepicker [inline]="true" [showWeek]="true" [firstDayOfWeek]="1" [maxDate]="hoy" [ngModel]="lunesFecha()"
                                (onSelect)="elegirDia($event); calendario.hide()" ariaLabel="Elige un día: se abre su semana (lunes a domingo)" />
                  <p class="vt-pista">Toca cualquier día: se abre su semana, de lunes a domingo.</p>
                } @else {
                  <p-datepicker [inline]="true" selectionMode="range" [firstDayOfWeek]="1" [maxDate]="hoy" [ngModel]="rangoTmp()" (ngModelChange)="rangoTmp.set($event)"
                                ariaLabel="Elige el primer y el último día del rango" />
                  <div class="vt-rango-pie">
                    <span class="vt-pista" role="status">{{ rangoTmpDias() === null ? 'Toca el primer día y luego el último.'
                      : rangoTmpDias()! > maxDiasRango ? rangoTmpDias() + ' días: el máximo es ' + maxDiasRango + '.'
                      : rangoTmpDias() + (rangoTmpDias() === 1 ? ' día' : ' días') + ' · el objetivo semanal se prorratea.' }}</span>
                    <button pButton type="button" class="p-button-sm" (click)="aplicarRango() && calendario.hide()"
                            [disabled]="rangoTmpDias() === null || rangoTmpDias()! > maxDiasRango">
                      <span class="p-button-label">Ver rango</span></button>
                  </div>
                }
              </div>
            </p-popover>
            <button pButton type="button" class="p-button-sm p-button-text" (click)="cambiarSemana(1)" [disabled]="!datos() || datos()?.semana?.en_curso" aria-label="Semana siguiente">
              <span class="p-button-icon pi pi-chevron-right" aria-hidden="true"></span></button>
          </div>
        </div>
        <div class="vt-acciones">
          <app-freshness-pill measures="fetch" [since]="datos()?.consultado_at ?? null" [staleAfterSec]="900"></app-freshness-pill>
          <button pButton type="button" class="p-button-sm p-button-outlined" (click)="objetivosAbierto.set(true)" [disabled]="!datos()">
            <span class="p-button-icon p-button-icon-left pi pi-bullseye" aria-hidden="true"></span><span class="p-button-label">Objetivos</span>
          </button>
          <!-- [MKT.59] Un solo reporte, armado por quien lo saca (antes «PDF» y «Reporte para proveedor»). -->
          <button pButton type="button" class="p-button-sm" (click)="abrirReporte()" [disabled]="!datos()">
            <span class="p-button-icon p-button-icon-left pi pi-file-pdf" aria-hidden="true"></span><span class="p-button-label">Reporte</span>
          </button>
        </div>
      </header>

      <app-page-tabs [tabs]="tabs" variant="menu" ariaLabel="Secciones de Mercadotecnia" />

      <!-- [MKT.58] Una sola fila de vistas. Activas ES el ranking (antes «Ranking de promociones»); Vendedores, el de vendedores. -->
      <app-segmented [options]="opcionesVista()" [value]="vista()" (valueChange)="elegirVista($event)" ariaLabel="Qué promociones ver"></app-segmented>

      <div class="vt-filtros">
        <input pInputText type="search" class="vt-buscar" [ngModel]="busqueda()" (ngModelChange)="busqueda.set($event)"
               [placeholder]="vista() !== 'vendedores' ? 'Escanea o escribe: promoción, código o producto' : 'Busca un vendedor, ruta o sucursal'"
               [attr.aria-label]="vista() !== 'vendedores' ? 'Buscar promoción' : 'Buscar vendedor'" />
        <app-segmented [options]="opcionesCanal" [value]="canal() ?? todos" (valueChange)="elegirCanal($event)" ariaLabel="Canal"></app-segmented>
        <p-select [options]="opcionesSucursal()" optionLabel="label" optionValue="value" [ngModel]="sucursal()" (ngModelChange)="elegirSucursal($event)"
                  [showClear]="true" placeholder="Todas las sucursales" appendTo="body" ariaLabel="Sucursal" [filter]="true" filterBy="label"></p-select>
        <p-select [options]="opcionesZona()" optionLabel="label" optionValue="value" [ngModel]="zona()" (ngModelChange)="elegirZona($event)"
                  [showClear]="true" placeholder="Todas las zonas" appendTo="body" ariaLabel="Zona"></p-select>
        @if (vista() !== 'vendedores') {
          <p-select [options]="opcionesMecanica()" optionLabel="label" optionValue="value" [ngModel]="mecanica()" (ngModelChange)="mecanica.set($event || null)"
                    [showClear]="true" placeholder="Todas las mecánicas" appendTo="body" ariaLabel="Mecánica de la promoción"></p-select>
        }
      </div>

      <!-- [MKT.58] «Vacío» es sólo de las vistas de promociones con venta: No activas y Vendedores tienen su propio dato. -->
      <app-load-state [loading]="res.isLoading() && !datos()" [error]="error()" [isEmpty]="!!datos() && !datos()!.promos.length && (vista() === 'activas' || vista() === 'vigentes')"
                      emptyTitle="Ninguna promoción vendió con estos filtros" emptyHint="Cambia la semana o quita un filtro." (retry)="res.reload()">
        @if (datos(); as d) {
          <div [class.vt-atenuado]="actualizando()">
          @if (vista() === 'activas') {
            <app-metric-strip [items]="metricas()" ariaLabel="La semana"></app-metric-strip>
            @if (sinContrastar().length) {
              <p class="vt-aviso" role="note"><i class="pi pi-info-circle" aria-hidden="true"></i>
                Dinero de {{ textoSinContrastar() }}: todavía sin contrastar contra el total de los documentos de Kepler.</p>
            }
            <div class="vt-cab">
              <h2>Vendieron en el periodo <span class="vt-tenue">· {{ textoFiltro() }}</span></h2>
              <span class="vt-tenue">{{ filasActivas().length }} de {{ conteoActivas() }} promociones · de más a menos paquetes</span>
            </div>
            <p-table [value]="filasActivas()" dataKey="promo_id" styleClass="p-datatable-sm vt-tabla" [tableStyle]="{ 'min-width': '760px' }">
              <ng-template #header>
                <tr>
                  <th class="vt-num" style="width:3rem">#</th>
                  <th>Promoción</th>
                  <th class="vt-num" style="width:7rem">Paquetes</th>
                  <th class="vt-num" style="width:7rem">Objetivo</th>
                  <th style="width:10rem">Avance</th>
                  <th class="vt-num" style="width:9rem">Dinero</th>
                </tr>
              </ng-template>
              <ng-template #body let-p let-i="rowIndex">
                <tr class="vt-fila" tabindex="0" (click)="abrirPromo(p)" (keydown.enter)="abrirPromo(p)" [attr.aria-label]="'Ver ' + p.nombre">
                  <td class="vt-num vt-tenue">{{ lugarDe(p) }}</td>
                  <td>
                    <span class="vt-nombre">{{ p.nombre }}</span> <span class="vt-codigo">{{ p.code }}</span>
                    <span class="vt-sub">{{ textoProductos(p.productos_metodo, p.productos_nombres) }}{{ p.proveedor ? ' · ' + p.proveedor : '' }}</span>
                  </td>
                  <td class="vt-num vt-fuerte">{{ n0(p.paquetes) }}</td>
                  <td class="vt-num vt-tenue">{{ p.objetivo === null ? '—' : n0(p.objetivo) }}</td>
                  <td><div class="vt-avance" [attr.data-semaforo]="p.semaforo ?? null">
                    <span class="vt-barra" aria-hidden="true"><span [style.width.%]="barra(p.avance)"></span></span>
                    <span class="vt-pct">{{ pct(p.avance) }}</span>@if (p.semaforo) {<span class="sr-only">, {{ semaforoTexto(p.semaforo) }}</span>}</div></td>
                  <td class="vt-num" [class.vt-tenue]="p.dinero === null">{{ dinero(p.dinero) }}</td>
                </tr>
              </ng-template>
              <!-- [MKT.50] El total de la semana con los filtros (del servidor: la búsqueda no lo cambia). -->
              <ng-template #footer>
                <tr class="vt-total">
                  <td></td>
                  <th scope="row">Total · {{ d.totales.promos_con_venta ?? d.totales.promos }} de {{ d.totales.promos }} promociones vendieron <span class="vt-tenue">· dinero con impuestos</span>
                    @if (busqueda() || mecanica()) { <span class="vt-sub">De toda la semana con los filtros; la búsqueda y la mecánica no lo cambian.</span> }</th>
                  <td class="vt-num">{{ n0(d.totales.paquetes) }}</td>
                  <td class="vt-num">{{ d.totales.objetivo === null ? '—' : n0(d.totales.objetivo) }}</td>
                  <td><div class="vt-avance" [attr.data-semaforo]="d.totales.semaforo ?? null">
                    <span class="vt-barra" aria-hidden="true"><span [style.width.%]="barra(d.totales.avance ?? null)"></span></span>
                    <span class="vt-pct">{{ pct(d.totales.avance) }}</span>@if (d.totales.semaforo) {<span class="sr-only">, {{ semaforoTexto(d.totales.semaforo) }}</span>}</div></td>
                  <td class="vt-num">{{ dinero(d.totales.dinero) }}</td>
                </tr>
              </ng-template>
              <ng-template #emptymessage><tr><td colspan="6" class="vt-tenue">{{ vacioActivas() }}</td></tr></ng-template>
            </p-table>
            <p class="vt-nota">Cuenta toda la venta, se le haya cargado a un vendedor o no. Dinero: lo que pagó el cliente por los productos de la promoción, con impuestos; «sin dato» = sin producto identificado. Objetivo: el que fija Mercadotecnia o, si no, el promedio de sus 4 semanas anteriores.</p>
          } @else if (vista() === 'vigentes') {
            <!-- [MKT.58] Vigente = no vendió en el periodo pero sí en sus 4 semanas previas (lo decide el servidor, [MKT.47]). -->
            <p class="vt-aviso" role="note"><i class="pi pi-info-circle" aria-hidden="true"></i>
              Siguen en curso, pero en este periodo no vendieron. No compiten en el ranking: aquí se ve cuáles se cayeron.</p>
            <div class="vt-cab">
              <h2>No vendieron en el periodo <span class="vt-tenue">· {{ textoFiltro() }}</span></h2>
              <span class="vt-tenue">{{ filasVigentes().length }} de {{ conteoVigentes() }} · la que vendió más recientemente, arriba</span>
            </div>
            <p-table [value]="filasVigentes()" dataKey="promo_id" styleClass="p-datatable-sm vt-tabla" [tableStyle]="{ 'min-width': '680px' }">
              <ng-template #header>
                <tr><th>Promoción</th><th style="width:12rem">Última venta</th><th>Dónde vendía</th><th class="vt-num" style="width:7rem">Objetivo</th></tr>
              </ng-template>
              <ng-template #body let-p>
                <tr class="vt-fila" tabindex="0" (click)="abrirPromo(p)" (keydown.enter)="abrirPromo(p)" [attr.aria-label]="'Ver ' + p.nombre">
                  <td><span class="vt-nombre">{{ p.nombre }}</span> <span class="vt-codigo">{{ p.code }}</span>
                    <span class="vt-sub">{{ textoProductos(p.productos_metodo, p.productos_nombres) }}{{ p.proveedor ? ' · ' + p.proveedor : '' }}</span></td>
                  <td>@if (p.ultima_venta) {<span class="vt-chip-dias" [class.vt-chip-dias--viejo]="(diasSin(p.ultima_venta) ?? 0) > 14">{{ fechaCorta(p.ultima_venta) }} · hace {{ diasSin(p.ultima_venta) }} d</span>} @else {<span class="vt-tenue">sin dato</span>}</td>
                  <td class="vt-tenue">{{ dondeVendia(p) }}</td>
                  <td class="vt-num vt-tenue">{{ p.objetivo === null ? '—' : n0(p.objetivo) }}</td>
                </tr>
              </ng-template>
              <ng-template #emptymessage><tr><td colspan="4" class="vt-tenue">{{ busqueda() || mecanica() ? 'Ninguna vigente coincide con la búsqueda.' : 'Todas las vigentes vendieron en este periodo.' }}</td></tr></ng-template>
            </p-table>
            <p class="vt-nota">En curso = vendió en alguna de las 4 semanas anteriores al periodo. Kepler no guarda la vigencia de sus promociones: se deduce de la venta.</p>
          } @else if (vista() === 'no_activas') {
            <p class="vt-aviso" role="note"><i class="pi pi-info-circle" aria-hidden="true"></i>
              Kepler las marca como promoción, pero no vendieron en el periodo ni en sus 4 semanas previas. Kepler no las cierra: aquí se ven para darlas de baja o reutilizar el código. Canal, sucursal y zona no aplican.</p>
            @if (compRes.error()) {
              <p class="vt-aviso" role="alert">No se pudo leer cuáles promociones están sin venta. <button type="button" class="vt-link" (click)="compRes.reload()">Reintentar</button></p>
            } @else if (!complemento()) {
              <p class="vt-tenue" role="status">Buscando la última venta de cada promoción…</p>
            } @else {
              <div class="vt-cab"><h2>Sin venta reciente</h2><span class="vt-tenue">{{ conteoNoActivasFiltradas() }} de {{ complemento()!.no_activas.length }} promociones</span></div>
              @if (complemento()!.fuera?.desactivadas || complemento()!.fuera?.otros_canales) {
                <p class="vt-nota">Fuera de las vistas:
                  @if (complemento()!.fuera.desactivadas) { {{ complemento()!.fuera.desactivadas }} que Mercadotecnia sacó del ranking. }
                  @if (complemento()!.fuera.otros_canales) { {{ complemento()!.fuera.otros_canales }} que vendieron en estas semanas sólo fuera de los 4 canales (p. ej. a crédito). }</p>
              }
              @for (g of gruposNoActivas(); track g.id) {
                <details class="vt-tramo" [open]="$first">
                  <summary><span class="vt-nombre">{{ g.titulo }}</span><span class="vt-tenue">{{ ' (' + g.filas.length + ')' }}{{ g.pista ? ' · ' + g.pista : '' }}</span></summary>
                  @if (g.filas.length) {
                    <table class="vt-mini">
                      <thead><tr><th>Promoción</th><th style="width:11rem">Última venta</th></tr></thead>
                      <tbody>
                        @for (x of g.filas; track x.code) {
                          <tr><td><span class="vt-nombre">{{ x.nombre }}</span> <span class="vt-codigo">{{ x.code }}</span></td>
                            <td>@if (x.ultima_venta) { {{ fechaCorta(x.ultima_venta) }} } @else { <span class="vt-tenue">sin venta en el ODS</span> }</td></tr>
                        }
                      </tbody>
                    </table>
                  } @else { <p class="vt-tenue vt-vacio">Ninguna en este tramo.</p> }
                </details>
              }
            }
          } @else {
            <!-- [MKT.58] Todos los que vendieron en las zonas que se ven: los de promociones (el ranking de siempre) y, aparte, los que no vendieron ninguna. -->
            @if (vendedoresUnidos(); as V) {
              <app-metric-strip [items]="metricasVendedores()" ariaLabel="Los vendedores"></app-metric-strip>
              @if (hayPiso()) {
                <p class="vt-aviso" role="note"><i class="pi pi-info-circle" aria-hidden="true"></i>
                  Sucursales: Kepler registra la venta de mostrador a nombre del piso de cada tienda, y la cajera
                  @if (d.mostrador; as m) { asignó vendedora a {{ m.tickets_asignados }} de {{ m.tickets_con_promo }} tickets con promoción. } @else { no asignó vendedora. }
                  Lo no asignado sale como un renglón «piso» por tienda.</p>
              }
              @if (compRes.error()) {
                <p class="vt-aviso" role="alert">No se pudo leer la actividad de todos los vendedores: faltan los que no vendieron promociones y el % de sus tickets. <button type="button" class="vt-link" (click)="compRes.reload()">Reintentar</button></p>
              }
              <div class="vt-cab">
                <h2>Vendieron promociones <span class="vt-tenue">· {{ textoFiltro() }}</span></h2>
                <span class="vt-tenue">{{ V.con.length }} vendedores · de más a menos paquetes</span>
              </div>
              <!-- [MKT.58] 8 columnas: en un contenedor angosto cada vendedor se apila como ficha (dt-stack + dt-scope, dense-table.css). -->
              <div class="dt-scope">
              <p-table [value]="V.con" dataKey="clave" class="dt-stack" styleClass="p-datatable-sm vt-tabla" [tableStyle]="{ 'min-width': '860px' }">
                <ng-template #header>
                  <tr>
                    <th class="vt-num" style="width:3rem">#</th>
                    <th>Vendedor</th>
                    <th style="width:10rem">Canal</th>
                    <th class="vt-num" style="width:7rem">Promos vendidas</th>
                    <th class="vt-num" style="width:6rem">Paquetes</th>
                    <th class="vt-num" style="width:9rem">Tickets con promo</th>
                    <th style="width:9rem">% de sus tickets</th>
                    <th class="vt-num" style="width:8rem">Total con impuestos</th>
                  </tr>
                </ng-template>
                <ng-template #body let-f let-i="rowIndex">
                  <tr class="vt-fila" tabindex="0" (click)="abrirFilaVendedor(f)" (keydown.enter)="abrirFilaVendedor(f)" [attr.aria-label]="'Ver lo que vendió ' + f.nombre">
                    <td class="vt-num vt-tenue" data-label="#" role="cell">{{ lugarFila(f) }}</td>
                    <td data-label="Vendedor" role="cell"><span class="vt-nombre">{{ f.nombre }}</span><span class="vt-sub">{{ f.detalle }}</span></td>
                    <td class="vt-tenue" data-label="Canal" role="cell">{{ canalTexto(f.canal) }}</td>
                    <td class="vt-num vt-fuerte" data-label="Promos vendidas" role="cell">{{ f.promos }}</td>
                    <td class="vt-num" data-label="Paquetes" role="cell">{{ n0(f.paquetes) }}</td>
                    <td class="vt-num" data-label="Tickets con promo" role="cell">{{ n0(f.tickets_promo) }}@if (f.tickets_total !== null) {<span class="vt-tenue"> de {{ n0(f.tickets_total) }}</span>}</td>
                    <td data-label="% de sus tickets" role="cell">@if (f.pct !== null) {<div class="vt-avance"><span class="vt-barra" aria-hidden="true"><span [style.width.%]="barra(f.pct)"></span></span><span class="vt-pct">{{ pct(f.pct) }}</span></div>} @else {<span class="vt-tenue" [attr.title]="f.fuente === 'cajera' ? 'Kepler no registra a la vendedora: su total de tickets no se sabe' : null">{{ estadoComp() === 'cargando' ? '…' : 'sin dato' }}</span>}</td>
                    <td class="vt-num" data-label="Total con impuestos" role="cell">{{ dinero(f.venta?.total ?? null) }}</td>
                  </tr>
                </ng-template>
                <ng-template #emptymessage>
                  <tr><td colspan="8" class="vt-tenue">{{ busqueda() ? 'Ningún vendedor coincide con «' + busqueda() + '».' : 'Nadie vendió promociones con estos filtros.' }}</td></tr>
                </ng-template>
              </p-table>
              </div>
              @if (!complemento() && !compRes.error()) {
                <p class="vt-tenue" role="status">Buscando a quienes vendieron sin promociones…</p>
              } @else if (complemento()) {
                <details class="vt-tramo" [open]="V.sin.length > 0 && V.sin.length <= 12">
                  <summary><span class="vt-nombre">Sin promociones en el periodo</span><span class="vt-tenue">{{ ' (' + V.sin.length + ')' }} · vendieron otros productos, ninguna promoción</span></summary>
                  @if (V.sin.length) {
                    <table class="vt-mini">
                      <thead><tr><th>Vendedor</th><th>Canal</th><th class="vt-num">Tickets</th></tr></thead>
                      <tbody>
                        @for (f of V.sin; track f.clave) {
                          <tr><td><span class="vt-nombre">{{ f.nombre }}</span><span class="vt-sub">{{ f.detalle }}</span></td><td class="vt-tenue">{{ canalTexto(f.canal) }}</td><td class="vt-num">{{ n0(f.tickets_total ?? 0) }}</td></tr>
                        }
                      </tbody>
                    </table>
                  } @else { <p class="vt-tenue vt-vacio">Todos vendieron al menos una promoción.</p> }
                </details>
                <!-- [MKT.58] Los de la plantilla de rutas que no salieron en su canal: que estén ahí aunque no vendan. -->
                @if (hayPlantilla()) {
                  @if (sinVenta(); as SV) {
                    <details class="vt-tramo" [open]="SV.length > 0 && SV.length <= 12">
                      <summary><span class="vt-nombre">Sin venta en su canal</span><span class="vt-tenue">{{ ' (' + SV.length + ')' }} · están en la plantilla de rutas y no vendieron en su canal</span></summary>
                      @if (SV.length) {
                        <table class="vt-mini">
                          <thead><tr><th>Vendedor</th><th>Canal</th><th>Qué pasó</th></tr></thead>
                          <tbody>
                            @for (s of SV; track s.clave) {
                              <tr><td><span class="vt-nombre">{{ s.nombre }}</span><span class="vt-sub">{{ s.detalle }}</span></td><td class="vt-tenue">{{ canalTexto(s.canal) }}</td><td [class.vt-tenue]="s.estado === 'otro_canal'">{{ motivo(s) }}</td></tr>
                            }
                          </tbody>
                        </table>
                      } @else { <p class="vt-tenue vt-vacio">{{ textoSinVentaVacio() }}</p> }
                    </details>
                  } @else if (complemento()?.vendedores_sin_venta === null) {
                    <p class="vt-aviso" role="note">No se pudo leer la plantilla de rutas: faltan los que no vendieron en su canal.</p>
                  }
                }
              }
              <p class="vt-nota">Vendedor = quien vendió algo en estas zonas en el periodo. Promos vendidas = cuántas promociones distintas. % de sus tickets = de todos sus tickets del periodo, cuántos llevaron promoción. Sucursales: la vendedora que asignó la cajera o, si no, el piso · Ruta vecinal: quien tiene la ruta · Ruta directa: la camioneta y su chofer · Telemarketing: su clave. Sin venta en su canal: sale de la plantilla de rutas (vecinal: rutas asignadas con clave de Kepler · ruta directa: camionetas de la configuración de comisiones); Sucursales y Telemarketing no tienen plantilla en la Suite, así que ahí sólo aparece quien vendió.</p>
            }
          }
          </div>
        }
      </app-load-state>

      <!-- La promoción: dónde se vendió (canal, sucursal, zona). Sin vendedores: eso es el otro ranking. -->
      <app-side-peek [open]="!!abiertaPromo()" (openChange)="!$event && abiertaPromoId.set(null)" [title]="abiertaPromo()?.nombre ?? ''"
                     [subtitle]="abiertaPromo() ? 'Código ' + abiertaPromo()!.code + ' · ' + semanaTexto() : null">
        @if (abiertaPromo(); as p) {
          <app-metric-strip [items]="metricasPromo()" density="compact" ariaLabel="La promoción"></app-metric-strip>
          @if (p.dinero === null) { <p class="vt-aviso" role="note">Sin producto identificado: no se puede saber cuánto pagó el cliente por ella.</p> }
          <p class="vt-sub">{{ mecanicaTexto(p.tipo_mecanica) }} · {{ textoProductos(p.productos_metodo, p.productos_nombres) }}</p>
          <!-- [MKT.52] El objetivo se edita aquí, por sucursal × canal × ruta (la llave con que se guarda).
               [MKT.70] Va ARRIBA, antes de «Dónde se vendió»: quien abre la promoción la edita sin bajar (pedido del dev, 2026-12-04). -->
          @if (p.por_participante; as parts) {
            <!-- [MKT.71] Pulido (maqueta docs/maquetas/MKT71-objetivos-panel-pulido.html, aprobada por el dev el 2026-12-04):
                 la sucursal una vez con sus canales debajo, cajas quietas para el automático, la tarjeta del objetivo de la
                 promoción y el pie pegado abajo. Mismas funciones. -->
            <div class="vt-cab vt-cab--obj">
              <h3 class="vt-h3">Objetivos</h3>
              <span class="vt-sub">paquetes a la semana{{ esRango() ? ' (en este rango se prorratean por días)' : '' }} · vacío = automático, el promedio de sus 4 semanas anteriores</span>
            </div>
            <!-- [MKT.71] El objetivo GLOBAL de la promoción, aparte de sus renglones. Se guarda con el mismo botón. -->
            <div class="vt-global">
              <div class="vt-global-izq">
                <label for="vt-obj-global" class="vt-global-lbl">Objetivo de la promoción</label>
                <div class="vt-global-fila">
                  <input pInputText id="vt-obj-global" type="text" inputmode="numeric" class="vt-obj vt-obj--global" [class.vt-obj--cambio]="cambioGlobal() !== null"
                         [ngModel]="valorGlobal(p)" (ngModelChange)="editarGlobal(p, $event)" [disabled]="!puedeGestionar || guardandoP()"
                         placeholder="sin global" aria-describedby="vt-obj-global-txt" />
                  <span id="vt-obj-global-txt" class="vt-sub">{{ explicar(p) }}</span>
                </div>
              </div>
              @if (p.objetivo !== null) {
                <div class="vt-global-av">
                  <span class="vt-pct vt-global-pct" [attr.data-semaforo]="p.semaforo ?? null">{{ pct(p.avance) }}</span>
                  <span class="vt-sub">{{ n0(p.paquetes) }} de {{ n0(p.objetivo) }}</span>
                </div>
              }
            </div>
            <table class="vt-mini vt-otabla">
              <thead><tr><th>Sucursal · canal</th><th class="vt-num">Paquetes</th><th class="vt-num">Objetivo</th><th class="vt-num">Avance</th></tr></thead>
              <tbody>
                @for (g of gruposP(); track g.warehouse_code) {
                  <tr class="vt-og-suc">
                    <td>{{ g.nombre }}</td>
                    <td class="vt-num">{{ n0(g.paquetes) }}</td>
                    <td class="vt-num">{{ g.objetivo === null ? '—' : n0(g.objetivo) }}</td>
                    <td class="vt-num"><span class="vt-pct" [attr.data-semaforo]="g.semaforo">{{ pct(g.avance) }}</span></td>
                  </tr>
                  @for (x of g.filas; track llaveP(x)) {
                    <tr class="vt-og-can">
                      <td>{{ canalTexto(x.canal) }}@if (x.vendor_code) {<span class="vt-og-ruta">{{ rutaTexto(x.vendor_code) }}</span>}</td>
                      <td class="vt-num">{{ n0(x.paquetes) }}</td>
                      <td class="vt-num">
                        <input pInputText type="text" inputmode="numeric" class="vt-obj vt-obj--fila" [class.vt-obj--fijo]="x.fijo" [class.vt-obj--cambio]="cambiosP().has(llaveP(x))"
                               [ngModel]="valorP(x)" (ngModelChange)="editarP(x, $event)" [disabled]="!puedeGestionar || guardandoP()"
                               [placeholder]="x.fijo || x.objetivo_semanal === null ? 'sin' : n0(x.objetivo_semanal)"
                               [attr.aria-label]="'Objetivo semanal de ' + x.nombre + ', ' + canalTexto(x.canal) + (x.vendor_code ? ' ' + rutaTexto(x.vendor_code) : '') + (x.fijo ? '' : ' (automático)')" />
                      </td>
                      <td class="vt-num"><span class="vt-pct" [attr.data-semaforo]="x.semaforo ?? null">{{ pct(x.avance) }}</span>@if (x.semaforo) {<span class="sr-only">, {{ semaforoTexto(x.semaforo) }}</span>}</td>
                    </tr>
                  }
                } @empty {
                  <tr><td colspan="4" class="vt-tenue">Nadie la vendió ni tiene objetivo con estos filtros.</td></tr>
                }
              </tbody>
            </table>
            @if (!puedeGestionar) { <p class="vt-aviso" role="note">Puedes verlos; para cambiarlos hace falta permiso de Mercadotecnia.</p> }
            <div class="vt-pie vt-pie--fijo">
              <span class="vt-tenue" role="status">{{ nCambiosP() ? nCambiosP() + (nCambiosP() === 1 ? ' cambio sin guardar' : ' cambios sin guardar') : '' }}</span>
              <button pButton type="button" class="p-button-sm p-button-text" (click)="cancelarP()" [disabled]="!nCambiosP() || guardandoP()">
                <span class="p-button-label">Cancelar</span></button>
              <button pButton type="button" class="p-button-sm" (click)="guardarP()" [disabled]="!nCambiosP() || guardandoP() || !puedeGestionar" [loading]="guardandoP()">
                <span class="p-button-label">Guardar objetivos</span></button>
            </div>
          }
          <h3 class="vt-h3">Dónde se vendió</h3>
          <table class="vt-mini">
            <thead><tr><th>Canal</th><th class="vt-num">Paquetes</th><th class="vt-num">Dinero con impuestos</th><th class="vt-num">% de paquetes</th></tr></thead>
            <tbody>
              @for (c of p.por_canal; track c.canal) {
                <tr><td>{{ canalTexto(c.canal) }}</td><td class="vt-num vt-fuerte">{{ n0(c.paquetes) }}</td><td class="vt-num">{{ dinero(c.dinero) }}</td><td class="vt-num vt-tenue">{{ pct(p.paquetes ? c.paquetes / p.paquetes : null) }}</td></tr>
              }
            </tbody>
          </table>
          <div class="vt-cab vt-cab--peek">
            <h3 class="vt-h3">En qué {{ desglose() === 'sucursal' ? 'sucursales' : 'zonas' }} se movió</h3>
            <app-segmented [options]="opcionesDesglose" [value]="desglose()" (valueChange)="desglose.set($any($event))" ariaLabel="Ver por"></app-segmented>
          </div>
          <table class="vt-mini">
            <thead><tr><th>{{ desglose() === 'sucursal' ? 'Sucursal' : 'Zona' }}</th>@if (desglose() === 'sucursal') {<th>Zona</th>}<th class="vt-num">Paquetes</th><th class="vt-num">Objetivo</th>@if (desglose() === 'sucursal') {<th class="vt-num">Avance</th>}<th class="vt-num">Dinero</th></tr></thead>
            <tbody>
              @for (s of filasDesglose(); track s.clave) {
                <tr><td>{{ s.nombre }}</td>@if (desglose() === 'sucursal') {<td class="vt-tenue">{{ s.zona }}</td>}<td class="vt-num vt-fuerte">{{ n0(s.paquetes) }}</td>
                  <td class="vt-num vt-tenue">{{ s.objetivo === null ? '—' : n0(s.objetivo) }}</td>
                  @if (desglose() === 'sucursal') {<td class="vt-num"><span class="vt-pct" [attr.data-semaforo]="s.semaforo ?? null">{{ pct(s.avance) }}</span>@if (s.semaforo) {<span class="sr-only">, {{ semaforoTexto(s.semaforo) }}</span>}</td>}
                  <td class="vt-num">{{ dinero(s.dinero) }}</td></tr>
              }
            </tbody>
          </table>

        }
      </app-side-peek>

      <!-- El vendedor: lo que se le cargó, con precio por paquete y total. -->
      <app-side-peek [open]="!!abiertoVendedor()" (openChange)="!$event && abiertoVendedor.set(null)" [title]="abiertoVendedor()?.nombre ?? ''"
                     [subtitle]="abiertoVendedor() ? canalTexto(abiertoVendedor()!.canal) + ' · ' + abiertoVendedor()!.detalle : null">
        @if (abiertoVendedor(); as v) {
          <app-metric-strip [items]="metricasVendedor()" density="compact" ariaLabel="El vendedor"></app-metric-strip>
          @if (v.fuente === 'piso') {
            <p class="vt-aviso" role="note">No es una persona: es el piso de la tienda. Kepler registra así la venta de mostrador, y la cajera no asignó vendedora a estos {{ v.tickets }} {{ v.tickets === 1 ? 'ticket' : 'tickets' }}.</p>
          } @else if (v.canal === 'mostrador') {
            <p class="vt-aviso" role="note">Se lo asignó la cajera en su arqueo: {{ v.tickets }} {{ v.tickets === 1 ? 'ticket' : 'tickets' }}.
              @if (datos()?.mostrador; as m) { En Sucursales, {{ m.tickets_asignados }} de {{ m.tickets_con_promo }} tickets con promoción están asignados. }</p>
          }
          <h3 class="vt-h3">Lo que vendió</h3>
          <table class="vt-mini">
            <thead><tr><th>Promoción</th><th class="vt-num">Paquetes</th><th class="vt-num">Precio con impuestos</th><th class="vt-num">Total con impuestos</th></tr></thead>
            <tbody>
              @for (x of v.promos; track x.code) {
                <tr><td><span class="vt-nombre">{{ x.nombre }}</span> <span class="vt-codigo">{{ x.code }}</span></td><td class="vt-num vt-fuerte">{{ n0(x.paquetes) }}</td>
                  <td class="vt-num vt-tenue">{{ dinero(x.precio) }}</td><td class="vt-num">{{ dinero(x.total) }}</td></tr>
              }
              <tr class="vt-total"><th scope="row">Total con impuestos</th><td class="vt-num">{{ n0(v.paquetes) }}</td><td></td><td class="vt-num">{{ dinero(v.total) }}</td></tr>
            </tbody>
          </table>
          <p class="vt-nota">Precio: lo que pagó el cliente por un paquete de la promoción, en promedio. Total = lo que pagó por sus productos.
            @if (v.promos_sin_dato) { {{ v.promos_sin_dato }} {{ v.promos_sin_dato === 1 ? 'promoción no tiene' : 'promociones no tienen' }} producto identificado: su dinero no entra al total. }</p>
        }
      </app-side-peek>

      <!-- [MKT.59] El reporte, armado por quien lo saca: plantilla de arranque, título y nota propios, proveedor,
           qué secciones lleva (lo mismo que la página) y en qué orden, las columnas de cada una y la hoja. -->
      <app-side-peek [open]="reporteAbierto()" (openChange)="reporteAbierto.set($event)" title="Reporte" [width]="600"
                     [subtitle]="datos() ? semanaTexto() + ' · ' + textoFiltro() : null">
        @if (reporteArmado(); as r) {
          @let cfg = repCfg();
          <div class="vt-rep">
            <div class="vt-rep-campo"><span id="rep-plantilla">Empezar de una plantilla <span class="vt-tenue">(luego cambias lo que quieras)</span></span>
              <div class="vt-rep-plantillas" role="group" aria-labelledby="rep-plantilla">
                @for (pl of plantillas; track pl.id) {
                  <button type="button" class="vt-rep-plantilla" (click)="usarPlantilla(pl.id)"><span class="vt-nombre">{{ pl.titulo }}</span><span class="vt-sub">{{ pl.ayuda }}</span></button>
                }
              </div>
            </div>
            <label class="vt-rep-campo"><span>Título</span>
              <input pInputText [ngModel]="cfg.titulo" (ngModelChange)="cambiarCfg({ titulo: $event })" [placeholder]="r.titulo" maxlength="120" />
            </label>
            <label class="vt-rep-campo"><span>Nota para quien lo lee <span class="vt-tenue">opcional · va bajo el título</span></span>
              <textarea pTextarea rows="2" maxlength="1000" [ngModel]="cfg.nota" (ngModelChange)="cambiarCfg({ nota: $event })"
                        placeholder="Ej. Resultados de la promoción de temporada, para la junta del lunes"></textarea>
            </label>
            <label class="vt-rep-campo"><span>Proveedor</span>
              <p-select [options]="opcionesProveedor()" optionLabel="label" optionValue="value" [ngModel]="cfg.proveedor" (ngModelChange)="cambiarCfg({ proveedor: $event })"
                        appendTo="body" ariaLabel="Proveedor" [filter]="true" filterBy="label"></p-select>
            </label>

            <fieldset class="vt-rep-cols">
              <legend>Qué lleva y en qué orden</legend>
              @for (s of cfg.secciones; track s.id; let i = $index, ultimo = $last) {
                @let def = seccionDef(s.id);
                <div class="vt-rep-sec" [class.vt-rep-sec--off]="!s.incluir">
                  <div class="vt-rep-sec-cab">
                    <label class="vt-rep-col">
                      <input type="checkbox" [checked]="s.incluir" (change)="alternarSeccion(s.id)" />
                      <span><span class="vt-nombre">{{ def.titulo }}</span><span class="vt-sub">{{ def.ayuda }}</span></span>
                    </label>
                    <span class="vt-rep-mover">
                      <button pButton type="button" [text]="true" size="small" severity="secondary" (click)="moverSeccion(i, -1)" [disabled]="i === 0" [attr.aria-label]="'Subir ' + def.titulo">
                        <span class="p-button-icon pi pi-arrow-up" aria-hidden="true"></span></button>
                      <button pButton type="button" [text]="true" size="small" severity="secondary" (click)="moverSeccion(i, 1)" [disabled]="ultimo" [attr.aria-label]="'Bajar ' + def.titulo">
                        <span class="p-button-icon pi pi-arrow-down" aria-hidden="true"></span></button>
                    </span>
                  </div>
                  @if (s.incluir) {
                    <div class="vt-rep-sec-cuerpo">
                      @if (def.porSucursal) {
                        <label class="vt-rep-col"><input type="checkbox" [checked]="!!s.porSucursal" (change)="alternarPorSucursal(s.id)" />
                          <span><span class="vt-nombre">Un renglón por sucursal</span><span class="vt-sub">Cada promoción partida en las sucursales donde se vendió</span></span></label>
                      }
                      <details class="vt-rep-colsec">
                        <summary>{{ s.id === 'resumen' ? 'Indicadores' : 'Columnas' }}: {{ textoColumnas(s) }}</summary>
                        <div class="vt-rep-colsec-acc">
                          <button type="button" class="vt-link" (click)="columnasDeSiempre(s.id)">las de siempre</button>
                          <button type="button" class="vt-link" (click)="todasLasColumnas(s.id)">todas</button>
                        </div>
                        @for (c of columnasSeccion(s); track c.id) {
                          <label class="vt-rep-col">
                            <input type="checkbox" [checked]="s.columnas.includes(c.id)" (change)="alternarColumna(s.id, c.id)" />
                            <span><span class="vt-nombre">{{ c.titulo === '#' ? 'Lugar (#)' : c.titulo }}</span><span class="vt-sub">{{ c.ayuda }}</span></span>
                          </label>
                        }
                      </details>
                    </div>
                  }
                </div>
              }
            </fieldset>

            <fieldset class="vt-rep-cols">
              <legend>Opciones</legend>
              @if (hayFiltrosPantalla()) {
                <label class="vt-rep-col"><input type="checkbox" [checked]="cfg.filtrosPantalla" (change)="cambiarCfg({ filtrosPantalla: !cfg.filtrosPantalla })" />
                  <span><span class="vt-nombre">Aplicar la búsqueda y la mecánica de la pantalla</span><span class="vt-sub">{{ textoFiltrosPantalla() }}</span></span></label>
              }
              <label class="vt-rep-col"><input type="checkbox" [checked]="cfg.notasMetodo" (change)="cambiarCfg({ notasMetodo: !cfg.notasMetodo })" />
                <span><span class="vt-nombre">Notas de cómo se calcula</span><span class="vt-sub">Al final: qué es un paquete, el objetivo, el dinero y lo que no se ha contrastado</span></span></label>
              <div class="vt-rep-campo"><span>Hoja</span>
                <app-segmented [options]="opcionesOrientacion" [value]="cfg.orientacion" (valueChange)="cambiarOrientacion($event)" ariaLabel="Orientación de la hoja"></app-segmented>
              </div>
            </fieldset>

            <div class="vt-rep-prev" role="status" aria-live="polite">
              <span class="vt-nombre">Lo que va a salir · hoja {{ r.horizontal ? 'horizontal' : 'vertical' }}</span>
              @if (r.avisoPersonal) {
                <p class="vt-aviso" role="note"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
                  Este reporte es para un proveedor y lleva datos de vendedores (son datos del personal). Quítalos si el proveedor lo va a recibir.</p>
              }
              @if (!r.secciones.length) {
                <p class="vt-tenue vt-vacio">Marca al menos una sección.</p>
              } @else {
                <ol class="vt-rep-lista">
                  @for (s of r.secciones; track s.id) {
                    <li><span class="vt-nombre">{{ s.titulo }}</span>
                      <span class="vt-tenue"> · {{ s.renglones }} {{ s.renglones === 1 ? 'renglón' : 'renglones' }}{{ s.columnas ? ' · ' + s.columnas + ' columnas' : '' }}</span>
                      @if (s.aviso) { <span class="vt-sub">{{ s.aviso }}</span> }
                    </li>
                  }
                </ol>
              }
              @if (estadoComp() === 'cargando' && necesitaComplemento()) {
                <p class="vt-tenue vt-vacio">Todavía se están leyendo las no activas y la actividad de los vendedores: espera un momento para que salgan completas.</p>
              }
            </div>
            <div class="vt-pie">
              <button type="button" class="vt-link" (click)="empezarDeNuevo()">Empezar de nuevo</button>
              <button pButton type="button" class="p-button-sm" (click)="generarReporte()" [disabled]="generando() || r.vacio || actualizando()" [loading]="generando()">
                <span class="p-button-icon p-button-icon-left pi pi-file-pdf" aria-hidden="true"></span><span class="p-button-label">Generar PDF</span></button>
            </div>
          </div>
        }
      </app-side-peek>

      <!-- Objetivos: se cambian todos en un solo lugar (paquetes por sucursal a la semana, en Sucursales). -->
      <app-side-peek [open]="objetivosAbierto()" (openChange)="objetivosAbierto.set($event)" title="Objetivos"
                     subtitle="Paquetes por sucursal, a la semana · Sucursales">
        <input pInputText type="search" class="vt-buscar" [ngModel]="buscaObjetivo()" (ngModelChange)="buscaObjetivo.set($event)"
               placeholder="Buscar promoción o código" aria-label="Buscar promoción en objetivos" />
        <table class="vt-mini">
          <thead><tr><th>Promoción</th><th class="vt-num">Automático</th><th class="vt-num">Objetivo</th></tr></thead>
          <tbody>
            @for (p of filasObjetivo(); track p.promo_id) {
              <tr>
                <td><span class="vt-nombre">{{ p.nombre }}</span> <span class="vt-codigo">{{ p.code }}</span>
                  @if (p.objetivo_sucursal.mixto) { <span class="vt-sub">Tiene objetivos distintos por sucursal: <a routerLink="/mkt/ranking/promociones">cambiar por sucursal</a></span> }
                  @if (!p.objetivo_sucursal.sucursales.length) { <span class="vt-sub">No se vende en Sucursales</span> }
                </td>
                <td class="vt-num vt-tenue">{{ p.objetivo_sucursal.automatico ?? '—' }}</td>
                <td class="vt-num">
                  <input pInputText type="text" inputmode="numeric" class="vt-obj" [class.vt-obj--cambio]="cambios().has(p.promo_id)"
                         [ngModel]="valorObjetivo(p)" (ngModelChange)="editarObjetivo(p, $event)"
                         [disabled]="!puedeGestionar || !p.objetivo_sucursal.sucursales.length || p.objetivo_sucursal.mixto"
                         [placeholder]="p.objetivo_sucursal.mixto ? 'varios' : 'auto'" [attr.aria-label]="'Objetivo por sucursal de ' + p.nombre" />
                </td>
              </tr>
            }
          </tbody>
        </table>
        <p class="vt-nota">Vacío = automático: el promedio de sus 4 semanas anteriores. Lo que escribas queda fijo en todas sus sucursales hasta que lo cambies o lo borres.
          Los de rutas, telemarketing o una sola sucursal: <a routerLink="/mkt/ranking/promociones">Objetivos por sucursal</a>.</p>
        @if (!puedeGestionar) { <p class="vt-aviso" role="note">Puedes verlos; para cambiarlos hace falta permiso de Mercadotecnia.</p> }
        <div class="vt-pie">
          <span class="vt-tenue" role="status">{{ cambios().size ? cambios().size + (cambios().size === 1 ? ' cambio sin guardar' : ' cambios sin guardar') : '' }}</span>
          <button pButton type="button" class="p-button-sm p-button-text" (click)="cancelarObjetivos()" [disabled]="!cambios().size || guardando()">
            <span class="p-button-label">Cancelar</span></button>
          <button pButton type="button" class="p-button-sm" (click)="guardarObjetivos()" [disabled]="!cambios().size || guardando() || !puedeGestionar" [loading]="guardando()">
            <span class="p-button-label">Guardar</span></button>
        </div>
      </app-side-peek>
    </div>
  `,
  styles: [`
    .vt { display: flex; flex-direction: column; gap: var(--sp-3, 12px); container-type: inline-size; }
    /* Angosto (sidebar abierto o celular): los filtros y las acciones se apilan; la tabla se desplaza dentro de su marco. */
    @container (max-width: 720px) {
      .vt-filtros { flex-direction: column; align-items: stretch; }
      .vt-acciones { width: 100%; justify-content: flex-end; }
    }
    .vt-semana { display: flex; align-items: center; gap: 2px; margin-top: 4px; }
    .vt-semana-btn { display: inline-flex; align-items: center; gap: 8px; font: inherit; font-size: 14px; font-weight: 600; color: var(--fg-1); background: var(--surface-0, #fff);
      border: 1px solid var(--border, #E4E4E7); border-radius: 8px; padding: 6px 12px; cursor: pointer; min-height: 34px; }
    .vt-semana-btn:focus-visible, .vt-fila:focus-visible { outline: 2px solid var(--action); outline-offset: 2px; }
    .vt-pista { margin: 6px 0 0; font-size: 12px; color: var(--fg-2); }
    .vt-acciones { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
    .vt-filtros { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
    .vt-buscar { flex: 1 1 320px; min-width: 0; }
    .vt-cab { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; flex-wrap: wrap; margin-top: 4px; }
    .vt-cab h2 { margin: 0; font-size: 15px; font-weight: 700; }
    .vt-cab--peek { margin-top: 12px; align-items: center; }
    .vt-h3 { margin: 12px 0 6px; font-size: 14px; font-weight: 700; }
    .vt-tenue { color: var(--fg-2); font-weight: 500; }
    .vt-fuerte { font-weight: 700; }
    .vt-num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .vt-nombre { font-weight: 600; }
    .vt-codigo { font-family: var(--font-mono, 'Geist Mono', monospace); font-size: 12px; color: var(--fg-3, #6B6B74); }
    .vt-sub { display: block; font-size: 12px; color: var(--fg-3, #6B6B74); font-weight: 400; }
    .vt-fila { cursor: pointer; }
    .vt-avance { display: flex; align-items: center; gap: 8px; }
    .vt-barra { flex: 1; height: 6px; border-radius: 999px; background: var(--border, #E4E4E7); overflow: hidden; }
    .vt-barra > span { display: block; height: 100%; background: var(--fg-3, #6B6B74); }
    /* [MKT.49] Semáforo: >= 50 % verde, < 50 % rojo; sin objetivo, neutro. El % va escrito junto (el color no va solo). */
    .vt-pct { color: var(--fg-2); font-weight: 500; font-variant-numeric: tabular-nums; }
    [data-semaforo="cumple"] .vt-barra > span { background: var(--ok-fg); }
    [data-semaforo="debajo"] .vt-barra > span { background: var(--bad-fg); }
    [data-semaforo="cumple"] .vt-pct, .vt-pct[data-semaforo="cumple"] { color: var(--ok-soft-fg); font-weight: 700; }
    [data-semaforo="debajo"] .vt-pct, .vt-pct[data-semaforo="debajo"] { color: var(--bad-soft-fg); font-weight: 700; }
    .vt-aviso { margin: 0; display: flex; gap: 8px; align-items: baseline; font-size: 13px; color: var(--fg-2); background: var(--surface-1, #FAFAFA);
      border: 1px solid var(--border, #E4E4E7); border-radius: 8px; padding: 8px 12px; }
    .vt-nota { margin: 4px 0 0; font-size: 12px; color: var(--fg-3, #6B6B74); line-height: 1.5; }
    .vt-atenuado { opacity: .6; transition: opacity .15s; }
    .vt-mini { width: 100%; border-collapse: collapse; font-size: 14px; }
    .vt-mini th { text-align: left; font-size: 12px; font-weight: 600; color: var(--fg-2); padding: 8px 6px; border-bottom: 1px solid var(--border, #E4E4E7); }
    .vt-mini td { padding: 8px 6px; border-bottom: 1px solid var(--surface-2, #F4F4F5); vertical-align: top; }
    .vt-mini th.vt-num { text-align: right; }
    .vt-total th, .vt-total td { font-weight: 700; border-bottom: 0; }
    .vt-obj { width: 76px; text-align: right; }
    /* [MKT.71] Pulido de «Objetivos» (maqueta MKT71-objetivos-panel-pulido.html). */
    .vt-cab--obj { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; flex-wrap: wrap; margin: 12px 0 8px; }
    .vt-cab--obj .vt-h3 { margin: 0; }
    .vt-global { display: flex; justify-content: space-between; align-items: center; gap: 16px; padding: 12px 14px; margin-bottom: 14px;
      border: 1px solid var(--border, #E4E4E7); border-radius: 10px; background: var(--surface-1, #FAFAFA); }
    .vt-global-lbl { display: block; font-size: var(--fs-sm, 13px); font-weight: 600; margin-bottom: 4px; }
    .vt-global-fila { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .vt-global-fila .vt-sub { display: inline; }
    .vt-obj--global { width: 84px; }
    .vt-global-av { text-align: right; flex-shrink: 0; }
    .vt-global-av .vt-sub { display: block; }
    .vt-global-pct { display: block; font-size: 20px; font-weight: 700; }
    .vt-otabla { font-size: var(--fs-sm, 13px); }
    .vt-otabla th { font-size: var(--fs-micro, 11px); text-transform: uppercase; letter-spacing: .04em; padding: 0 6px 6px; }
    .vt-otabla td { padding: 5px 6px; vertical-align: middle; border-bottom: 0; }
    .vt-og-suc td { padding-top: 12px; font-weight: 600; border-top: 1px solid var(--surface-2, #F4F4F5); }
    .vt-og-suc:first-child td { border-top: 0; }
    .vt-og-can td:first-child { padding-left: 18px; color: var(--fg-2); }
    .vt-og-ruta { margin-left: 4px; font-size: var(--fs-xs, 12px); color: var(--fg-3, #6B6B74); }
    /* El automático no lleva caja (sólo al pasar el mouse o al escribir); el fijado sí. */
    input.vt-obj--fila { width: 64px; height: 30px; padding: 0 8px; border-color: transparent; background: transparent; box-shadow: none; }
    input.vt-obj--fila:hover, input.vt-obj--fila:focus { border-color: var(--border, #E4E4E7); background: var(--surface-card, #fff); }
    input.vt-obj--fila.vt-obj--fijo { border-color: var(--border, #E4E4E7); background: var(--surface-card, #fff); font-weight: 600; }
    input.vt-obj--fila.vt-obj--cambio { border-color: var(--action); background: var(--surface-card, #fff); font-weight: 700; }
    /* El pie se queda a la vista al bajar por los renglones. */
    .vt-pie--fijo { position: sticky; bottom: 0; z-index: 1; background: var(--surface-card, #fff); padding-bottom: 10px; box-shadow: 0 -4px 12px rgba(0, 0, 0, .04); }
    .vt-pie--fijo > span { font-size: var(--fs-sm, 13px); color: var(--action); font-weight: 600; }
    /* [MKT.58] El calendario de dos modos (semana o rango) en un solo popover. */
    .vt-cal { display: flex; flex-direction: column; gap: 8px; }
    /* [MKT.58] Vigentes: cuándo vendió por última vez; más de 2 semanas, en tono de aviso (con su texto, no sólo color). */
    .vt-chip-dias { display: inline-block; font-size: 12px; font-weight: 600; padding: 2px 8px; border-radius: 999px; background: var(--surface-2, #F4F4F5); color: var(--fg-2); white-space: nowrap; font-variant-numeric: tabular-nums; }
    .vt-chip-dias--viejo { background: var(--warn-soft-bg, #FEF3C7); color: var(--warn-soft-fg, #92400E); }
    /* [MKT.58] Tramos plegables (No activas, «Sin promociones»). */
    .vt-tramo { border: 1px solid var(--border, #E4E4E7); border-radius: 8px; padding: 0 12px; }
    .vt-tramo + .vt-tramo { margin-top: 8px; }
    .vt-tramo > summary { cursor: pointer; padding: 10px 0; min-height: 32px; }
    .vt-tramo > summary:focus-visible { outline: 2px solid var(--action); outline-offset: 2px; }
    .vt-tramo[open] > summary { border-bottom: 1px solid var(--border, #E4E4E7); }
    .vt-vacio { margin: 8px 0; font-size: 13px; }
    @media (pointer: coarse) { .vt-tramo > summary { min-height: 44px; } }
    /* [MKT.53] Reporte para proveedor: campos apilados y una casilla por columna. */
    .vt-rep { display: flex; flex-direction: column; gap: 12px; }
    .vt-rep-campo { display: flex; flex-direction: column; gap: 4px; font-size: 12px; font-weight: 600; color: var(--fg-2); }
    .vt-rep-cols { border: 1px solid var(--border, #E4E4E7); border-radius: 8px; padding: 8px 12px; margin: 0; }
    .vt-rep-cols legend { font-size: 12px; font-weight: 600; color: var(--fg-2); padding: 0 4px; }
    .vt-rep-col { display: flex; gap: 8px; align-items: flex-start; padding: 6px 0; cursor: pointer; min-height: 32px; }
    .vt-rep-col input { margin-top: 3px; width: 16px; height: 16px; accent-color: var(--action); }
    @media (pointer: coarse) { .vt-rep-col { min-height: 44px; } }
    /* [MKT.59] El armador del reporte: plantillas, secciones con su orden y sus columnas, y lo que va a salir. */
    .vt-rep-plantillas { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
    .vt-rep-plantilla { all: unset; box-sizing: border-box; display: flex; flex-direction: column; gap: 2px; padding: 8px 10px; min-height: 44px; cursor: pointer;
      border: 1px solid var(--border, #E4E4E7); border-radius: 8px; font-weight: 400; }
    .vt-rep-plantilla:hover { border-color: var(--action); }
    .vt-rep-plantilla:focus-visible { outline: 2px solid var(--action); outline-offset: 2px; }
    .vt-rep-sec { border-top: 1px solid var(--border, #E4E4E7); padding: 4px 0; }
    .vt-rep-sec:first-of-type { border-top: 0; }
    .vt-rep-sec--off .vt-nombre { color: var(--text-muted); }
    .vt-rep-sec-cab { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .vt-rep-mover { display: flex; gap: 2px; flex: none; }
    .vt-rep-sec-cuerpo { padding: 0 0 6px 24px; }
    .vt-rep-colsec > summary { cursor: pointer; font-size: 12px; color: var(--fg-2); padding: 6px 0; min-height: 32px; }
    .vt-rep-colsec > summary:focus-visible { outline: 2px solid var(--action); outline-offset: 2px; }
    .vt-rep-colsec-acc { display: flex; gap: 4px; font-size: 12px; padding-bottom: 4px; }
    .vt-rep-colsec-acc .vt-link { margin-left: 0; margin-right: 12px; }
    .vt-rep-prev { border: 1px solid var(--border, #E4E4E7); border-radius: 8px; padding: 10px 12px; font-size: 13px; }
    .vt-rep-lista { margin: 6px 0 0; padding-left: 20px; display: flex; flex-direction: column; gap: 4px; }
    @media (pointer: coarse) { .vt-rep-colsec > summary { min-height: 44px; } }
    @media (max-width: 30rem) { .vt-rep-plantillas { grid-template-columns: 1fr; } }
    .vt-link { all: unset; cursor: pointer; color: var(--action); font-weight: 500; margin-left: 8px; }
    .vt-link:focus-visible { outline: 2px solid var(--action); outline-offset: 2px; }
    .vt-rango-pie { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 8px; }
    .vt-obj--cambio { border-color: var(--action); font-weight: 700; }
    .vt-pie { display: flex; justify-content: flex-end; align-items: center; gap: 8px; margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--border, #E4E4E7); }
    .vt-pie > span { margin-right: auto; }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  `],
})
export class MktRankingComponent {
  private readonly api = inject(MktRankingService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(MessageService);
  private readonly perms = inject(PermissionsService);
  readonly tabs = PROMOS_TABS;
  readonly pct = pct;
  readonly n0 = n0;
  readonly dinero = dinero;
  readonly textoProductos = textoProductos;
  readonly todos = TODOS;
  readonly puedeGestionar = this.perms.has(Permission.MKT_AGREEMENTS_GESTIONAR);

  /** NULL = la última semana (la decide el servidor). */
  readonly semana = signal<string | null>(null);
  /** `[MKT.51]` Rango libre: si hay, manda sobre la semana. */
  readonly rango = signal<RangoFechas | null>(null);
  /** `[MKT.58]` Activas (el ranking) · Vigentes · No activas · Vendedores. */
  readonly vista = signal<VistaPromos>('activas');
  readonly canal = signal<Canal | null>(null);
  readonly sucursal = signal<string | null>(null);
  readonly zona = signal<string | null>(null);
  readonly busqueda = signal('');
  /** Por su id: al guardar objetivos se recarga y el detalle sigue abierto con los datos nuevos. */
  readonly abiertaPromoId = signal<string | null>(null);
  readonly abiertaPromo = computed(() => { const id = this.abiertaPromoId(); return id ? (this.datos()?.promos.find((p) => p.promo_id === id) ?? null) : null; });
  readonly abiertoVendedor = signal<VendedorVenta | null>(null);
  readonly desglose = signal<'sucursal' | 'zona'>('sucursal');
  readonly objetivosAbierto = signal(false);
  readonly buscaObjetivo = signal('');
  /** Lo tecleado en «Objetivos» sin guardar: promo → texto ('' = volver al automático). */
  readonly cambios = signal(new Map<string, string>());
  readonly guardando = signal(false);
  readonly generando = signal(false);

  /** `[MKT.58]` Cada vista con su conteo; lo que aún no llega va sin número (no es 0). */
  readonly opcionesVista = computed<SegOption[]>(() => {
    const d = this.datos();
    const c = this.complemento();
    const v = this.vendedoresUnidos();
    return [
      { label: 'Activas', value: 'activas', count: d ? this.conteoActivas() : undefined },
      { label: 'Vigentes', value: 'vigentes', count: d ? this.conteoVigentes() : undefined },
      { label: 'No activas', value: 'no_activas', count: c ? c.no_activas.length : undefined },
      { label: 'Vendedores', value: 'vendedores', count: v && c ? v.con.length + v.sin.length : undefined },
    ];
  });
  readonly opcionesCanal: SegOption[] = [{ label: 'Todos', value: TODOS }, ...CANALES.map((c) => ({ label: CANAL_VENTA[c], value: c }))];
  readonly opcionesDesglose: SegOption[] = [{ label: 'Sucursal', value: 'sucursal' }, { label: 'Zona', value: 'zona' }];

  readonly res = rxResource({
    params: () => ({ semana: this.semana(), rango: this.rango(), canal: this.canal(), sucursal: this.sucursal(), zona: this.zona() }),
    stream: ({ params }) => this.api.venta(params.semana, { canal: params.canal, sucursal: params.sucursal, zona: params.zona }, params.rango),
  });
  /** Lo último que llegó: al cambiar un filtro se queda lo anterior atenuado; si la carga FALLA, se suelta. */
  readonly datos = linkedSignal<{ v: VentaSemana | undefined; cargando: boolean }, VentaSemana | undefined>({
    source: () => ({ v: this.res.hasValue() ? this.res.value() : undefined, cargando: this.res.isLoading() }),
    computation: (s, prev) => s.v ?? (s.cargando ? prev?.value : undefined),
  });
  /**
   * `[MKT.58]` No activas y la actividad de TODOS los vendedores: otra consulta (cuesta más: hasta ~12 s un
   * rango de 31 días, en caché 10 min). Sale a la par del ranking y el ranking no la espera.
   */
  readonly compRes = rxResource({
    params: () => ({ semana: this.semana(), rango: this.rango(), canal: this.canal(), sucursal: this.sucursal(), zona: this.zona() }),
    stream: ({ params }) => this.api.complemento(params.semana, { canal: params.canal, sucursal: params.sucursal, zona: params.zona }, params.rango),
  });
  readonly complemento = computed(() => (this.compRes.hasValue() ? this.compRes.value() : null));
  /** `[MKT.58]` Si falla, se dice «sin dato» y se ofrece reintentar; nunca se queda «cargando…» para siempre. */
  readonly estadoComp = computed<'cargando' | 'error' | 'listo'>(() => (this.compRes.error() ? 'error' : this.complemento() ? 'listo' : 'cargando'));
  /** `[MKT.58]` Por qué Activas está vacía: no es lo mismo «no coincide la búsqueda» que «nadie vendió aún». */
  readonly vacioActivas = computed(() => {
    if (this.sinCodigosBarras()) return 'No se pudieron leer los códigos de barras: busca por nombre, código o producto.';
    if (this.busqueda().trim()) return `Ninguna promoción coincide con «${this.busqueda().trim()}».`;
    if (this.mecanica()) return 'Ninguna promoción de esa mecánica vendió en este periodo.';
    const v = this.conteoVigentes();
    return `Ninguna promoción ha vendido en este periodo${v ? `; ${v} ${v === 1 ? 'vigente está' : 'vigentes están'} en «Vigentes»` : ''}.`;
  });
  readonly actualizando = computed(() => this.res.isLoading() && !!this.datos());
  readonly error = computed(() => (this.res.error() ? 'No se pudieron cargar las promociones. Revisa tu conexión y vuelve a intentar.' : null));

  readonly semanaTexto = computed(() => { const d = this.datos(); return d ? textoSemana(d.semana) : ''; });
  readonly opcionesSucursal = computed(() => (this.datos()?.sucursales_lista ?? []).map((s) => ({ value: s.code, label: `${s.nombre} (${s.code})` })));
  readonly opcionesZona = computed(() => (this.datos()?.zonas_lista ?? []).map((z) => ({ value: z, label: z })));

  readonly filasPromos = computed(() => {
    const q = this.busqueda();
    const d = this.datos();
    const mec = this.mecanica();
    return (d?.promos ?? []).filter((p) => (!mec || (p.tipo_mecanica ?? 'sin_clasificar') === mec) && coincidePromoVenta(q, p, d?.codigos_barras ?? null));
  });
  /** `[MKT.58]` Activas = vendieron en el periodo; Vigentes = en curso con 0 (las manda el servidor, `[MKT.47]`). */
  readonly filasActivas = computed(() => this.filasPromos().filter((p) => p.paquetes > 0));
  readonly filasVigentes = computed(() => this.filasPromos().filter((p) => p.paquetes === 0)
    .sort((a, b) => (b.ultima_venta ?? '').localeCompare(a.ultima_venta ?? '') || a.nombre.localeCompare(b.nombre, 'es')));
  readonly conteoActivas = computed(() => (this.datos()?.promos ?? []).filter((p) => p.paquetes > 0).length);
  readonly conteoVigentes = computed(() => (this.datos()?.promos ?? []).filter((p) => p.paquetes === 0).length);
  /** Hoy en `AAAA-MM-DD` (hora local): para «hace N días». */
  readonly hoyYmd = MktRankingComponent.ymd(new Date());
  diasSin(f: string | null | undefined): number | null { return diasDesde(f, this.hoyYmd); }
  fechaCorta(f: string | null | undefined): string { return fechaCorta(f, this.hoyYmd); }
  dondeVendia(p: PromoVenta): string {
    const nombres = new Map((this.datos()?.sucursales_lista ?? []).map((s) => [s.code, s.nombre]));
    const ws = p.vendia_en ?? [];
    return ws.length ? ws.map((w) => nombres.get(w) ?? `Sucursal ${w}`).join(' · ') : '—';
  }
  /** `[MKT.58]` No activas por tramo de su última venta (la búsqueda y la mecánica sí aplican; canal y sucursal no). */
  private readonly noActivasFiltradas = computed(() => {
    const c = this.complemento();
    const q = this.busqueda();
    const mec = this.mecanica();
    return (c?.no_activas ?? []).filter((p) => (!mec || p.tipo_mecanica === mec) && coincideBusqueda(q, p.nombre, p.code));
  });
  readonly conteoNoActivasFiltradas = computed(() => this.noActivasFiltradas().length);
  readonly gruposNoActivas = computed(() => TRAMOS.map((t) => ({ ...t, filas: this.noActivasFiltradas().filter((p) => tramoDe(p, this.hoyYmd) === t.id) })));
  /** `[MKT.58]` Los vendedores: los del ranking y, aparte, los que vendieron sin promociones (la búsqueda aplica a los dos). */
  readonly vendedoresUnidos = computed(() => {
    const d = this.datos();
    if (!d) return null;
    const u = unirVendedores(d.vendedores, this.complemento()?.vendedores_actividad ?? null);
    const q = this.busqueda();
    const ok = (f: FilaVendedor) => coincideBusqueda(q, f.nombre, f.detalle, f.clave);
    return { con: u.con.filter(ok), sin: u.sin.filter(ok), todos: u };
  });
  readonly hayPiso = computed(() => (this.datos()?.vendedores ?? []).some((v) => v.fuente === 'piso'));
  /** `[MKT.58]` Sólo vecinal y ruta directa tienen plantilla: en Sucursales y Telemarketing el grupo no se pinta (diría «toda vendió»). */
  readonly hayPlantilla = computed(() => { const c = this.canal(); return c === null || c === 'preventa' || c === 'ruta'; });
  /** `[MKT.58]` Los de la plantilla que no salieron en su canal; `null` = no se pudo leer o API anterior (no es «nadie»). */
  readonly sinVenta = computed(() => {
    const l = this.complemento()?.vendedores_sin_venta;
    if (!l) return null;
    const q = this.busqueda();
    return l.filter((s) => coincideBusqueda(q, s.nombre, s.detalle, s.codigo));
  });
  motivo(s: VendedorSinVenta): string { return motivoSinVenta(s); }
  readonly textoSinVentaVacio = computed(() => vacioSinVenta(this.canal(), this.complemento()?.plantilla_rutas, this.busqueda()));
  lugarFila(f: FilaVendedor): number { return (this.vendedoresUnidos()?.todos.con.indexOf(f) ?? -1) + 1; }
  abrirFilaVendedor(f: FilaVendedor): void { if (f.venta) this.abrirVendedor(f.venta); }
  readonly metricasVendedores = computed<MetricStripItem[]>(() => {
    const v = this.vendedoresUnidos();
    if (!v) return [];
    const c = this.complemento();
    const sinDato = this.estadoComp() === 'error' ? 'sin dato' : 'cargando…';
    // El piso no es una persona: no cuenta como vendedor ni compite por «quién vendió más» (se dice aparte).
    const persona = (f: FilaVendedor) => f.fuente !== 'piso';
    const con = v.todos.con.filter(persona).length;
    const sin = v.todos.sin.filter(persona).length;
    const pisos = [...v.todos.con, ...v.todos.sin].length - con - sin;
    const total = con + sin;
    const top = v.todos.con.find(persona);
    return [
      { label: 'Vendedores en estas zonas', value: c ? total : sinDato, format: c ? 'number' : 'text',
        sub: `vendieron algo en el periodo${pisos ? ` · más ${pisos} ${pisos === 1 ? 'piso' : 'pisos'} de tienda` : ''}` },
      { label: 'Vendieron promociones', value: con, format: 'number', sub: c && total ? `${pct(con / total)} de ellos` : undefined },
      { label: 'Sin ninguna promoción', value: c ? sin : sinDato, format: c ? 'number' : 'text', sub: 'vendieron, pero ninguna promo' },
      { label: 'Quien más paquetes vendió', value: top ? top.nombre : '—', format: 'text', sub: top ? `${n0(top.paquetes)} paquetes · ${top.promos} promos` : 'sin vendedor identificado' },
    ];
  });
  /** `[MKT.56]` Filtro por mecánica (en la pantalla: el total de la semana no cambia y lo dice). */
  readonly mecanica = signal<MecanicaPromocion | null>(null);
  readonly opcionesMecanica = computed(() => {
    // `[MKT.58]` Los conteos son los de la vista abierta: Activas, Vigentes o No activas.
    const vista = this.vista();
    const base: Array<{ tipo_mecanica?: MecanicaPromocion }> = vista === 'no_activas' ? (this.complemento()?.no_activas ?? [])
      : (this.datos()?.promos ?? []).filter((p) => (vista === 'vigentes' ? p.paquetes === 0 : p.paquetes > 0));
    const c = new Map<MecanicaPromocion, number>();
    for (const p of base) { const m = p.tipo_mecanica ?? 'sin_clasificar'; c.set(m, (c.get(m) ?? 0) + 1); }
    return (Object.keys(MECANICA_TEXTO) as MecanicaPromocion[]).filter((m) => c.has(m)).map((m) => ({ value: m, label: `${MECANICA_TEXTO[m]} (${c.get(m)})` }));
  });
  mecanicaTexto(m: MecanicaPromocion | undefined): string { return MECANICA_TEXTO[m ?? 'sin_clasificar']; }
  /** [MKT.27] Si no se pudieron leer los códigos de barras y lo buscado parece uno, se dice (no es «ninguna coincide»). */
  readonly sinCodigosBarras = computed(() => this.datos()?.codigos_barras === null && /^\d{8,14}$/.test(this.busqueda().trim()));
  /** El lugar es el de la lista completa: buscar no renumera (el 5.º sigue siendo el 5.º). */
  lugarDe(p: PromoVenta): number { return (this.datos()?.promos.indexOf(p) ?? -1) + 1; }

  readonly sinContrastar = computed(() => { const d = this.datos(); return d ? canalesSinContrastar(d, this.canal()) : []; });
  readonly textoSinContrastar = computed(() => this.sinContrastar().map((c) => CANAL_VENTA[c]).join(', '));

  readonly metricas = computed<MetricStripItem[]>(() => {
    const d = this.datos();
    if (!d) return [];
    const top = d.promos[0];
    const suc = d.sucursal_top;
    const sinDato = d.totales.promos_sin_dato;
    return [
      {
        label: 'Paquetes', value: d.totales.paquetes, format: 'number', tone: this.tono(d.totales.semaforo),
        sub: d.totales.objetivo === null ? 'sin objetivo'
          : `de ${n0(d.totales.objetivo)} de objetivo · ${pct(d.totales.avance)}${d.totales.semaforo ? ` (${SEMAFORO_TEXTO[d.totales.semaforo]})` : ''}`,
      },
      { label: 'Promociones que vendieron', value: d.totales.promos_con_venta ?? d.totales.promos, format: 'number', sub: `de ${n0(d.totales.promos)} vigentes` },
      {
        label: 'Dinero', value: d.totales.dinero, format: 'currency',
        sub: sinDato ? `con impuestos · al menos · ${sinDato} ${sinDato === 1 ? 'promoción' : 'promociones'} sin dato` : 'lo que pagó el cliente, con impuestos',
        ...(this.sinContrastar().length ? { state: 'parcial' as const, stateNote: `Sin contrastar contra Kepler: ${this.textoSinContrastar()}` } : {}),
      },
      { label: 'La más vendida', value: top ? top.nombre : '—', format: 'text', sub: top ? `${n0(top.paquetes)} paquetes` : undefined },
      { label: 'Sucursal que más vendió', value: suc ? suc.nombre : '—', format: 'text', sub: suc ? `${suc.zona} · ${n0(suc.paquetes)} paquetes` : undefined },
    ];
  });
  readonly metricasPromo = computed<MetricStripItem[]>(() => {
    const p = this.abiertaPromo();
    if (!p) return [];
    return [
      {
        label: 'Paquetes', value: p.paquetes, format: 'number', tone: this.tono(p.semaforo),
        sub: p.objetivo === null ? 'sin objetivo' : `de ${n0(p.objetivo)} · ${pct(p.avance)}${p.semaforo ? ` (${SEMAFORO_TEXTO[p.semaforo]})` : ''}`,
      },
      { label: 'Dinero', value: p.dinero === null ? 'sin dato' : p.dinero, format: p.dinero === null ? 'text' : 'currency2' },
      // `[MKT.58]` El lugar es entre las que vendieron; una vigente en 0 no tiene lugar.
      { label: 'Lugar', value: p.paquetes > 0 ? `#${this.lugarDe(p)} de ${this.conteoActivas()}` : 'sin venta en el periodo', format: 'text' },
    ];
  });
  readonly metricasVendedor = computed<MetricStripItem[]>(() => {
    const v = this.abiertoVendedor();
    if (!v) return [];
    return [
      { label: 'Total', value: v.total, format: 'currency2' },
      { label: 'Paquetes', value: v.paquetes, format: 'number' },
      { label: 'Promociones', value: v.promos.length, format: 'number' },
    ];
  });

  /** «En qué sucursales/zonas se movió»: por zona se SUMAN sus sucursales (el dinero sin dato sigue sin dato). */
  readonly filasDesglose = computed(() => {
    const p = this.abiertaPromo();
    if (!p) return [];
    if (this.desglose() === 'sucursal') return p.por_sucursal.map((s) => ({ clave: s.warehouse_code, ...s, avance: s.avance ?? null, semaforo: s.semaforo ?? null }));
    // Por zona no hay semáforo (se suman sucursales; la columna Avance sólo se ve por sucursal), pero la fila
    // tiene la misma forma que la de sucursal para que la plantilla tipe.
    const z = new Map<string, { clave: string; nombre: string; zona: string; paquetes: number; objetivo: number | null; dinero: number | null; avance: number | null; semaforo: Semaforo | null }>();
    for (const s of p.por_sucursal) {
      const a = z.get(s.zona) ?? { clave: s.zona, nombre: s.zona, zona: s.zona, paquetes: 0, objetivo: null, dinero: s.dinero === null ? null : 0, avance: null, semaforo: null };
      a.paquetes += s.paquetes;
      if (s.objetivo !== null) a.objetivo = (a.objetivo ?? 0) + s.objetivo;
      if (a.dinero !== null && s.dinero !== null) a.dinero = Math.round((a.dinero + s.dinero) * 100) / 100;
      z.set(s.zona, a);
    }
    return [...z.values()].sort((a, b) => b.paquetes - a.paquetes || a.nombre.localeCompare(b.nombre, 'es'));
  });

  readonly filasObjetivo = computed(() => {
    const q = this.buscaObjetivo();
    return (this.datos()?.promos ?? []).filter((p) => coincideBusqueda(q, p.nombre, p.code));
  });

  canalTexto(c: Canal): string { return CANAL_VENTA[c]; }
  semaforoTexto(s: Semaforo): string { return SEMAFORO_TEXTO[s]; }
  /** El tono de la cifra sigue al semáforo del servidor; sin objetivo, el de siempre. */
  tono(s: Semaforo | null | undefined): 'ok' | 'bad' | undefined { return s === 'cumple' ? 'ok' : s === 'debajo' ? 'bad' : undefined; }
  barra(avance: number | null): number { return avance === null ? 0 : Math.min(100, Math.round(avance * 100)); }

  readonly textoFiltro = computed(() => this.filtrosEnPalabras().join(' · ') || 'todas las sucursales y canales');
  private filtrosEnPalabras(): string[] {
    const d = this.datos();
    const out: string[] = [];
    if (this.canal()) out.push(CANAL_VENTA[this.canal()!]);
    if (this.sucursal()) out.push(d?.sucursales_lista.find((s) => s.code === this.sucursal())?.nombre ?? `Sucursal ${this.sucursal()}`);
    if (this.zona()) out.push(`Zona ${this.zona()}`);
    if (this.mecanica()) out.push(`Mecánica: ${MECANICA_TEXTO[this.mecanica()!]}`);
    if (this.busqueda().trim()) out.push(`Búsqueda «${this.busqueda().trim()}»`);
    return out;
  }

  // ── navegación ──
  elegirVista(v: string): void {
    this.cerrarDetalles();
    // La mecánica elegida en una vista puede no existir en otra: un filtro invisible que sigue filtrando miente.
    this.mecanica.set(null);
    this.vista.set((['activas', 'vigentes', 'no_activas', 'vendedores'] as const).find((x) => x === v) ?? 'activas');
  }
  elegirCanal(v: string): void { this.cerrarDetalles(); this.canal.set(v === TODOS ? null : (v as Canal)); }
  elegirSucursal(v: string | null): void { this.cerrarDetalles(); this.sucursal.set(v || null); }
  elegirZona(v: string | null): void { this.cerrarDetalles(); this.zona.set(v || null); }
  abrirPromo(p: PromoVenta): void { this.cambiosP.set(new Map()); this.cambioGlobal.set(null); this.abiertoVendedor.set(null); this.desglose.set('sucursal'); this.abiertaPromoId.set(p.promo_id); }
  abrirVendedor(v: VendedorVenta): void { this.abiertaPromoId.set(null); this.abiertoVendedor.set(v); }
  private cerrarDetalles(): void { this.cambiosP.set(new Map()); this.cambioGlobal.set(null); this.abiertaPromoId.set(null); this.abiertoVendedor.set(null); }

  /** Hoy: el calendario no ofrece semanas futuras (no hay venta que medir). */
  readonly hoy = new Date();
  readonly lunesFecha = computed(() => {
    const l = this.datos()?.semana.lunes;
    if (!l) return null;
    const [y, m, d] = l.split('-').map(Number);
    return new Date(y, m - 1, d);
  });
  /** Un día cualquiera del calendario abre SU semana (ISO, lunes a domingo). */
  elegirDia(dia: Date): void {
    const l = new Date(dia.getFullYear(), dia.getMonth(), dia.getDate());
    l.setDate(l.getDate() - ((l.getDay() + 6) % 7));
    const p2 = (n: number) => String(n).padStart(2, '0');
    this.cerrarDetalles();
    this.rango.set(null);
    this.semana.set(l.getFullYear() + '-' + p2(l.getMonth() + 1) + '-' + p2(l.getDate()));
  }
  cambiarSemana(delta: number): void {
    const d = this.datos();
    if (!d) return;
    this.cerrarDetalles();
    // Desde un rango, las flechas vuelven a semanas: la del día en que empezaba el rango, ± 1.
    this.rango.set(null);
    this.semana.set(moverSemana(d.semana.lunes, delta));
  }

  // ── `[MKT.51]` semanas clicables y rango libre ──
  private static ymd(d: Date): string {
    const p2 = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
  }
  readonly esRango = computed(() => !!this.datos()?.semana.rango);
  /** `[MKT.58]` El calendario abre en el modo de lo que se está viendo (semana o rango). */
  readonly modoCal = signal<'semana' | 'rango'>('semana');
  readonly opcionesModoCal: SegOption[] = [{ label: 'Por semana', value: 'semana' }, { label: 'Por rango de fechas', value: 'rango' }];
  abrirCalendario(): void { this.rangoTmp.set(null); this.modoCal.set(this.esRango() ? 'rango' : 'semana'); }
  cambiarModoCal(v: string): void { this.rangoTmp.set(null); this.modoCal.set(v === 'rango' ? 'rango' : 'semana'); }
  /** Lo elegido en el calendario de rango (dos clics: desde y hasta). */
  readonly rangoTmp = signal<Date[] | null>(null);
  readonly rangoTmpDias = computed(() => {
    const r = this.rangoTmp();
    if (!r || r.length < 2 || !r[0] || !r[1]) return null;
    return diasDeRango({ desde: MktRankingComponent.ymd(r[0]), hasta: MktRankingComponent.ymd(r[1]) });
  });
  readonly maxDiasRango = MAX_DIAS_RANGO;
  /** Aplica el rango; un rango de más de 31 días no se pide (el servidor lo rechazaría). */
  aplicarRango(): boolean {
    const r = this.rangoTmp();
    const dias = this.rangoTmpDias();
    if (!r || dias === null || dias > MAX_DIAS_RANGO) return false;
    this.cerrarDetalles();
    this.rango.set({ desde: MktRankingComponent.ymd(r[0]), hasta: MktRankingComponent.ymd(r[1]) });
    return true;
  }

  // ── `[MKT.52]` objetivos por participante (sucursal × canal × ruta), en el detalle de la promo ──
  /** Lo tecleado sin guardar: llave del participante → texto ('' = volver al automático). */
  readonly cambiosP = signal(new Map<string, string>());
  readonly guardandoP = signal(false);
  llaveP(x: ParticipantePromo): string { return `${x.warehouse_code}|${x.canal}|${x.vendor_code}`; }
  valorP(x: ParticipantePromo): string {
    const c = this.cambiosP();
    if (c.has(this.llaveP(x))) return c.get(this.llaveP(x))!;
    return x.fijo && x.objetivo_semanal !== null ? String(x.objetivo_semanal) : '';
  }
  editarP(x: ParticipantePromo, texto: string): void {
    const limpio = String(texto ?? '').replace(/[^\d.]/g, '');
    const original = x.fijo && x.objetivo_semanal !== null ? String(x.objetivo_semanal) : '';
    const m = new Map(this.cambiosP());
    if (limpio === original) m.delete(this.llaveP(x)); else m.set(this.llaveP(x), limpio);
    this.cambiosP.set(m);
  }
  rutaTexto(vendor: string): string { return vendor.split(':').pop() || vendor; }
  /**
   * `[MKT.71]` Pulido: los renglones de objetivos agrupados por sucursal (en el orden del servidor), con su subtotal.
   * El color del subtotal lo decide el servidor (`por_sucursal`, el mismo de «En qué sucursales se movió»); sin ese dato,
   * neutro — la pantalla no inventa un semáforo.
   */
  readonly gruposP = computed(() => {
    const p = this.abiertaPromo();
    const sem = new Map((p?.por_sucursal ?? []).map((s) => [s.warehouse_code, s.semaforo ?? null] as const));
    const grupos: Array<{ warehouse_code: string; nombre: string; paquetes: number; objetivo: number | null; avance: number | null;
      semaforo: Semaforo | null; filas: ParticipantePromo[] }> = [];
    for (const x of p?.por_participante ?? []) {
      let g = grupos.find((y) => y.warehouse_code === x.warehouse_code);
      if (!g) {
        g = { warehouse_code: x.warehouse_code, nombre: x.nombre, paquetes: 0, objetivo: null, avance: null, semaforo: sem.get(x.warehouse_code) ?? null, filas: [] };
        grupos.push(g);
      }
      g.filas.push(x);
      g.paquetes += x.paquetes;
      if (x.objetivo !== null) g.objetivo = (g.objetivo ?? 0) + x.objetivo;
    }
    for (const g of grupos) g.avance = g.objetivo ? g.paquetes / g.objetivo : null;
    return grupos;
  });
  /** `[MKT.71]` Lo tecleado en «Objetivo global» sin guardar ('' = quitarlo); `null` = sin cambio. */
  readonly cambioGlobal = signal<string | null>(null);
  readonly nCambiosP = computed(() => this.cambiosP().size + (this.cambioGlobal() !== null ? 1 : 0));
  valorGlobal(p: PromoVenta): string {
    const c = this.cambioGlobal();
    if (c !== null) return c;
    return p.objetivo_global_semanal ? String(p.objetivo_global_semanal) : '';
  }
  editarGlobal(p: PromoVenta, texto: string): void {
    const limpio = String(texto ?? '').replace(/[^\d.]/g, '');
    const original = p.objetivo_global_semanal ? String(p.objetivo_global_semanal) : '';
    this.cambioGlobal.set(limpio === original ? null : limpio);
  }
  explicar(p: PromoVenta): string { return explicarGlobal(p, !!(this.canal() || this.sucursal() || this.zona())); }
  cancelarP(): void { this.cambiosP.set(new Map()); this.cambioGlobal.set(null); }
  /** Guarda SÓLO los renglones cambiados (el endpoint actualiza por llave: no borra los demás) y, si cambió, el global. */
  async guardarP(): Promise<void> {
    const p = this.abiertaPromo();
    if (!p || !this.nCambiosP() || this.guardandoP() || !this.puedeGestionar) return;
    const items = [...this.cambiosP().entries()].map(([k, texto]) => {
      const [warehouse_code, canal, ...resto] = k.split('|');
      const v = texto.trim() === '' ? null : Number(texto);
      return { warehouse_code, canal: canal as Canal, vendor_code: resto.join('|'), objetivo_semanal: v !== null && v > 0 ? v : null };
    });
    const g = this.cambioGlobal();
    const global = g === null ? undefined : g.trim() === '' || !(Number(g) > 0) ? null : Number(g);
    this.guardandoP.set(true);
    try {
      // El global primero: si la promo es de Kepler sin renglón, lo crea, y los renglones lo encuentran.
      if (global !== undefined) await firstValueFrom(this.api.guardarObjetivoGlobal(p.promo_id, global));
      if (items.length) await firstValueFrom(this.api.guardarObjetivos(p.promo_id, items));
      const partes = [items.length ? `${items.length} ${items.length === 1 ? 'renglón' : 'renglones'}` : '', global !== undefined ? (global === null ? 'global quitado' : `global ${global}`) : ''].filter(Boolean);
      this.toast.add({ severity: 'success', summary: 'Objetivos guardados', detail: `${partes.join(' y ')} · ${p.nombre}` });
      this.cambiosP.set(new Map());
      this.cambioGlobal.set(null);
      this.res.reload();
    } catch {
      this.toast.add({ severity: 'error', summary: 'No se guardaron los objetivos', detail: 'Lo que escribiste sigue aquí. Intenta de nuevo.' });
    } finally {
      this.guardandoP.set(false);
    }
  }

  // ── objetivos ──
  valorObjetivo(p: PromoVenta): string {
    const c = this.cambios();
    if (c.has(p.promo_id)) return c.get(p.promo_id)!;
    return p.objetivo_sucursal.fijo === null ? '' : String(p.objetivo_sucursal.fijo);
  }
  editarObjetivo(p: PromoVenta, texto: string): void {
    const limpio = String(texto ?? '').replace(/[^\d.]/g, '');
    const original = p.objetivo_sucursal.fijo === null ? '' : String(p.objetivo_sucursal.fijo);
    const m = new Map(this.cambios());
    if (limpio === original) m.delete(p.promo_id); else m.set(p.promo_id, limpio);
    this.cambios.set(m);
  }
  cancelarObjetivos(): void { this.cambios.set(new Map()); }

  /**
   * Guarda con el endpoint de siempre (`PUT promos/:id/objetivos`, probado contra base real en `[MKT.23]`):
   * el mismo valor en cada sucursal donde se vende en mostrador; vacío = se borra el fijo y vuelve el automático.
   */
  async guardarObjetivos(): Promise<void> {
    const d = this.datos();
    if (!d || !this.cambios().size || this.guardando()) return;
    const llamadas = [...this.cambios().entries()].flatMap(([id, texto]) => {
      const p = d.promos.find((x) => x.promo_id === id);
      if (!p || !p.objetivo_sucursal.sucursales.length) return [];
      const v = texto.trim() === '' ? null : Number(texto);
      if (v !== null && !(v > 0)) return [];
      return [this.api.guardarObjetivos(id, p.objetivo_sucursal.sucursales.map((w) => ({ warehouse_code: w, canal: 'mostrador' as const, vendor_code: '', objetivo_semanal: v })))];
    });
    if (!llamadas.length) { this.cambios.set(new Map()); return; }
    this.guardando.set(true);
    try {
      await firstValueFrom(forkJoin(llamadas));
      this.toast.add({ severity: 'success', summary: 'Objetivos guardados', detail: `${llamadas.length} ${llamadas.length === 1 ? 'promoción' : 'promociones'}` });
      this.cambios.set(new Map());
      this.res.reload();
    } catch {
      this.toast.add({ severity: 'error', summary: 'No se guardaron los objetivos', detail: 'Lo que escribiste sigue aquí. Intenta de nuevo.' });
    } finally {
      this.guardando.set(false);
    }
  }

  // ── `[MKT.59]` El reporte: lo arma quien lo saca (secciones, orden, columnas, título, nota, proveedor, hoja) ──
  readonly reporteAbierto = signal(false);
  readonly plantillas = PLANTILLAS;
  readonly seccionDef = seccionDef;
  readonly opcionesOrientacion: SegOption[] = [{ label: 'Automática', value: 'auto' }, { label: 'Vertical', value: 'vertical' }, { label: 'Horizontal', value: 'horizontal' }];
  private static readonly CLAVE_REPORTE = 'mkt-reporte:config:v1';
  /** Lo último que armó esta persona en este navegador (comodidad; si no hay o falla, la plantilla del ranking). */
  readonly repCfg = signal<ConfigReporte>(MktRankingComponent.configGuardada());
  private static configGuardada(): ConfigReporte {
    try {
      return configValida(JSON.parse(localStorage.getItem(MktRankingComponent.CLAVE_REPORTE) ?? 'null')) ?? plantilla('ranking');
    } catch {
      return plantilla('ranking');
    }
  }
  private guardarCfg(c: ConfigReporte): void {
    this.repCfg.set(c);
    try { localStorage.setItem(MktRankingComponent.CLAVE_REPORTE, JSON.stringify(c)); } catch { /* sin almacenamiento: no se recuerda, nada más */ }
  }
  readonly opcionesProveedor = computed(() => {
    const d = this.datos();
    return [{ value: TODOS_PROVEEDORES, label: `Todos (${d?.promos.length ?? 0} promociones)` },
      ...(d ? proveedoresDe(d.promos).map((p) => ({ value: p.value, label: `${p.label} (${p.promos})` })) : [])];
  });
  readonly hayFiltrosPantalla = computed(() => !!this.busqueda().trim() || !!this.mecanica());
  readonly textoFiltrosPantalla = computed(() => this.filtrosEnPalabras().filter((x) => x.startsWith('Búsqueda') || x.startsWith('Mecánica')).join(' · '));
  /** Lo que la pantalla le pasa al armador: con o sin la búsqueda y la mecánica, según se pidió. */
  readonly entradaReporte = computed<EntradaReporte | null>(() => {
    const d = this.datos();
    if (!d) return null;
    const f = this.repCfg().filtrosPantalla;
    const c = this.complemento();
    const v = this.vendedoresUnidos();
    return {
      d,
      promos: f ? this.filasPromos() : d.promos,
      noActivas: c ? (f ? this.noActivasFiltradas() : c.no_activas) : null,
      vendedores: v ? (f ? { con: v.con, sin: v.sin } : v.todos) : { con: [], sin: [] },
      actividad: !!c,
      hoy: this.hoyYmd,
    };
  });
  readonly reporteArmado = computed(() => { const e = this.entradaReporte(); return e ? armarReporte(e, this.repCfg()) : null; });
  /** ¿Alguna sección incluida sale del complemento? (para avisar que aún se está leyendo) */
  readonly necesitaComplemento = computed(() => this.repCfg().secciones.some((s) => s.incluir && (seccionDef(s.id).complemento || s.id === 'vendedores' || s.id === 'resumen')));

  abrirReporte(): void { this.cerrarDetalles(); this.reporteAbierto.set(true); }
  cambiarCfg(parcial: Partial<ConfigReporte>): void { this.guardarCfg({ ...this.repCfg(), ...parcial }); }
  cambiarOrientacion(v: string): void { this.cambiarCfg({ orientacion: v === 'vertical' || v === 'horizontal' ? v : 'auto' }); }
  /** Empezar de una plantilla: se queda el proveedor elegido; lo demás es el de la plantilla. */
  usarPlantilla(id: PlantillaId): void { this.guardarCfg(plantilla(id, this.repCfg().proveedor)); }
  private cambiarSeccion(id: SeccionId, fn: (s: ConfigSeccion) => ConfigSeccion): void {
    this.cambiarCfg({ secciones: this.repCfg().secciones.map((s) => (s.id === id ? fn(s) : s)) });
  }
  alternarSeccion(id: SeccionId): void { this.cambiarSeccion(id, (s) => ({ ...s, incluir: !s.incluir })); }
  /** Por sucursal sin la columna Sucursal no dice de dónde es cada renglón: al prenderlo, se marca. */
  alternarPorSucursal(id: SeccionId): void {
    this.cambiarSeccion(id, (s) => ({ ...s, porSucursal: !s.porSucursal, columnas: !s.porSucursal && !s.columnas.includes('sucursal') ? [...s.columnas, 'sucursal'] : s.columnas }));
  }
  /** Todo de nuevo: la plantilla del ranking con todos los proveedores, sin título ni nota. */
  empezarDeNuevo(): void { this.guardarCfg(plantilla('ranking')); }
  alternarColumna(id: SeccionId, col: string): void {
    this.cambiarSeccion(id, (s) => ({ ...s, columnas: s.columnas.includes(col) ? s.columnas.filter((x) => x !== col) : [...s.columnas, col] }));
  }
  columnasDeSiempre(id: SeccionId): void { this.cambiarSeccion(id, (s) => ({ ...s, columnas: columnasPorDefecto(id) })); }
  todasLasColumnas(id: SeccionId): void { this.cambiarSeccion(id, (s) => ({ ...s, columnas: seccionDef(id).columnas.map((c) => c.id) })); }
  moverSeccion(i: number, paso: -1 | 1): void {
    const xs = [...this.repCfg().secciones];
    const j = i + paso;
    if (j < 0 || j >= xs.length) return;
    [xs[i], xs[j]] = [xs[j], xs[i]];
    this.cambiarCfg({ secciones: xs });
  }
  columnasSeccion(s: ConfigSeccion): ColumnaRep[] { return columnasDeSeccion(s.id, !!s.porSucursal); }
  /** «Código, Promoción, Paquetes…» o «ninguna». */
  textoColumnas(s: ConfigSeccion): string {
    const t = this.columnasSeccion(s).filter((c) => s.columnas.includes(c.id)).map((c) => (c.titulo === '#' ? 'Lugar' : c.titulo));
    return t.length ? t.join(', ') : 'ninguna';
  }

  async generarReporte(): Promise<void> {
    const d = this.datos();
    const r = this.reporteArmado();
    if (!d || !r || this.generando() || this.actualizando()) return;
    if (r.vacio) { this.toast.add({ severity: 'info', summary: 'Nada que imprimir', detail: 'Marca una sección con columnas y con renglones.' }); return; }
    const cfg = this.repCfg();
    const filtros = this.filtrosEnPalabras().filter((x) => cfg.filtrosPantalla || !(x.startsWith('Búsqueda') || x.startsWith('Mecánica')));
    this.generando.set(true);
    const win = abrirPestanaParaPdf('Preparando el reporte…');
    try {
      const { blob, archivo } = await pdfReporte({ reporte: r, datos: d, filtros, elaboro: this.auth.user()?.username ?? 'Mercadotecnia', notasMetodo: cfg.notasMetodo });
      const donde = entregarPdf(win, blob, archivo);
      if (donde === 'descarga') this.toast.add({ severity: 'success', summary: 'Reporte descargado', detail: archivo });
    } catch {
      cerrarPestanaDePdf(win);
      this.toast.add({ severity: 'error', summary: 'No se pudo generar el PDF', detail: 'Intenta de nuevo.' });
    } finally {
      this.generando.set(false);
    }
  }
}
