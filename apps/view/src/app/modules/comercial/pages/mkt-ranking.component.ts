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
  MAX_DIAS_RANGO, MECANICA_TEXTO, MecanicaPromocion, ParticipantePromo, RangoFechas, diasDeRango, moverSemana, pct, semanasRecientes, textoProductos, textoSemana,
} from '../mkt-ranking.service';
import { pdfReporteProveedor, pdfVenta } from '../mkt-venta-pdf';
import { ColumnaId, Detalle, SIN_PROVEEDOR, TODOS_PROVEEDORES, armarReporte, columnasDe, columnasPorDefecto, proveedoresDe } from '../mkt-reporte-proveedor';

type Vista = 'promociones' | 'vendedores';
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
  imports: [CommonModule, FormsModule, RouterLink, TableModule, ButtonModule, InputTextModule, SelectModule, PopoverModule, DatePickerModule, ToastModule,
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
            <button type="button" class="vt-semana-btn" (click)="calendario.toggle($event)" aria-haspopup="dialog" [disabled]="!datos()"
                    [attr.aria-label]="'Semana: ' + (datos() ? semanaTexto() : 'cargando') + '. Elegir otra en el calendario'">
              <i [class]="actualizando() ? 'pi pi-spin pi-spinner' : 'pi pi-calendar'" aria-hidden="true"></i>
              <span>{{ datos() ? semanaTexto() : 'Cargando semana…' }}</span>
            </button>
            <span class="sr-only" role="status">{{ actualizando() ? 'Actualizando…' : '' }}</span>
            <p-popover #calendario appendTo="body" ariaLabel="Elegir semana">
              <p-datepicker [inline]="true" [showWeek]="true" [firstDayOfWeek]="1" [maxDate]="hoy" [ngModel]="lunesFecha()"
                            (onSelect)="elegirDia($event); calendario.hide()" ariaLabel="Elige un día: se abre su semana (lunes a domingo)" />
              <p class="vt-pista">Toca cualquier día: se abre su semana, de lunes a domingo.</p>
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
          <button pButton type="button" class="p-button-sm" (click)="pdf()" [disabled]="generando() || !datos() || actualizando()" [loading]="generando()">
            <span class="p-button-icon p-button-icon-left pi pi-file-pdf" aria-hidden="true"></span><span class="p-button-label">PDF</span>
          </button>
          <button pButton type="button" class="p-button-sm p-button-outlined" (click)="reporteAbierto.set(true)" [disabled]="!datos()">
            <span class="p-button-icon p-button-icon-left pi pi-list-check" aria-hidden="true"></span><span class="p-button-label">Reporte para proveedor</span>
          </button>
        </div>
      </header>

      <app-page-tabs [tabs]="tabs" variant="menu" ariaLabel="Secciones de Mercadotecnia" />

      <!-- [MKT.51] Las últimas semanas con un clic, y un rango libre (hasta 31 días). -->
      <div class="vt-semanas" role="group" aria-label="Elegir semana o rango">
        @for (s of semanasTira; track s.lunes) {
          <button type="button" class="vt-chip" [class.vt-chip--on]="lunesVisto() === s.lunes" [attr.aria-pressed]="lunesVisto() === s.lunes"
                  (click)="elegirSemana(s.lunes)" [disabled]="!datos()" [attr.aria-label]="'Semana ' + s.numero + (s.en_curso ? ' (en curso)' : '')">
            S{{ s.numero }}@if (s.en_curso) {<span class="vt-chip-sub">hoy</span>}
          </button>
        }
        <button type="button" class="vt-chip" [class.vt-chip--on]="esRango()" [attr.aria-pressed]="esRango()" (click)="rangoTmp.set(null); calRango.toggle($event)"
                aria-haspopup="dialog" [disabled]="!datos()">
          <i class="pi pi-calendar-plus" aria-hidden="true"></i> {{ esRango() ? 'Rango: ' + semanaTexto() : 'Rango de fechas' }}
        </button>
        <p-popover #calRango appendTo="body" ariaLabel="Elegir rango de fechas">
          <p-datepicker [inline]="true" selectionMode="range" [firstDayOfWeek]="1" [maxDate]="hoy" [ngModel]="rangoTmp()" (ngModelChange)="rangoTmp.set($event)"
                        ariaLabel="Elige el primer y el último día del rango" />
          <div class="vt-rango-pie">
            <span class="vt-pista" role="status">{{ rangoTmpDias() === null ? 'Toca el primer día y luego el último.'
              : rangoTmpDias()! > maxDiasRango ? rangoTmpDias() + ' días: el máximo es ' + maxDiasRango + '.'
              : rangoTmpDias() + (rangoTmpDias() === 1 ? ' día' : ' días') + ' · el objetivo semanal se prorratea.' }}</span>
            <button pButton type="button" class="p-button-sm" (click)="aplicarRango() && calRango.hide()"
                    [disabled]="rangoTmpDias() === null || rangoTmpDias()! > maxDiasRango">
              <span class="p-button-label">Ver rango</span></button>
          </div>
        </p-popover>
      </div>

      <app-segmented [options]="opcionesVista" [value]="vista()" (valueChange)="elegirVista($event)" ariaLabel="Ranking"></app-segmented>

      <div class="vt-filtros">
        <input pInputText type="search" class="vt-buscar" [ngModel]="busqueda()" (ngModelChange)="busqueda.set($event)"
               [placeholder]="vista() === 'promociones' ? 'Escanea o escribe: promoción, código o producto' : 'Busca un vendedor, ruta o sucursal'"
               [attr.aria-label]="vista() === 'promociones' ? 'Buscar promoción' : 'Buscar vendedor'" />
        <app-segmented [options]="opcionesCanal" [value]="canal() ?? todos" (valueChange)="elegirCanal($event)" ariaLabel="Canal"></app-segmented>
        <p-select [options]="opcionesSucursal()" optionLabel="label" optionValue="value" [ngModel]="sucursal()" (ngModelChange)="elegirSucursal($event)"
                  [showClear]="true" placeholder="Todas las sucursales" appendTo="body" ariaLabel="Sucursal" [filter]="true" filterBy="label"></p-select>
        <p-select [options]="opcionesZona()" optionLabel="label" optionValue="value" [ngModel]="zona()" (ngModelChange)="elegirZona($event)"
                  [showClear]="true" placeholder="Todas las zonas" appendTo="body" ariaLabel="Zona"></p-select>
        @if (vista() === 'promociones') {
          <p-select [options]="opcionesMecanica()" optionLabel="label" optionValue="value" [ngModel]="mecanica()" (ngModelChange)="mecanica.set($event || null)"
                    [showClear]="true" placeholder="Todas las mecánicas" appendTo="body" ariaLabel="Mecánica de la promoción"></p-select>
        }
      </div>

      <app-load-state [loading]="res.isLoading() && !datos()" [error]="error()" [isEmpty]="!!datos() && !datos()!.promos.length"
                      emptyTitle="Ninguna promoción vendió con estos filtros" emptyHint="Cambia la semana o quita un filtro." (retry)="res.reload()">
        @if (datos(); as d) {
          <div [class.vt-atenuado]="actualizando()">
          @if (vista() === 'promociones') {
            <app-metric-strip [items]="metricas()" ariaLabel="La semana"></app-metric-strip>
            @if (sinContrastar().length) {
              <p class="vt-aviso" role="note"><i class="pi pi-info-circle" aria-hidden="true"></i>
                Dinero de {{ textoSinContrastar() }}: todavía sin contrastar contra el total de los documentos de Kepler.</p>
            }
            <div class="vt-cab">
              <h2>Toda la venta <span class="vt-tenue">· {{ textoFiltro() }}</span></h2>
              <span class="vt-tenue">{{ filasPromos().length }} de {{ d.promos.length }} promociones · de más a menos paquetes</span>
            </div>
            <p-table [value]="filasPromos()" dataKey="promo_id" styleClass="p-datatable-sm vt-tabla" [tableStyle]="{ 'min-width': '760px' }">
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
                  <th scope="row">Total · {{ d.totales.promos_con_venta ?? d.totales.promos }} de {{ d.totales.promos }} promociones vendieron
                    @if (busqueda() || mecanica()) { <span class="vt-sub">De toda la semana con los filtros; la búsqueda y la mecánica no lo cambian.</span> }</th>
                  <td class="vt-num">{{ n0(d.totales.paquetes) }}</td>
                  <td class="vt-num">{{ d.totales.objetivo === null ? '—' : n0(d.totales.objetivo) }}</td>
                  <td><div class="vt-avance" [attr.data-semaforo]="d.totales.semaforo ?? null">
                    <span class="vt-barra" aria-hidden="true"><span [style.width.%]="barra(d.totales.avance ?? null)"></span></span>
                    <span class="vt-pct">{{ pct(d.totales.avance) }}</span>@if (d.totales.semaforo) {<span class="sr-only">, {{ semaforoTexto(d.totales.semaforo) }}</span>}</div></td>
                  <td class="vt-num">{{ dinero(d.totales.dinero) }}</td>
                </tr>
              </ng-template>
              <ng-template #emptymessage><tr><td colspan="6" class="vt-tenue">{{ sinCodigosBarras()
                ? 'No se pudieron leer los códigos de barras: busca por nombre, código o producto.'
                : 'Ninguna promoción coincide con «' + busqueda() + '».' }}</td></tr></ng-template>
            </p-table>
          } @else {
            <div class="vt-cab">
              <h2>Lo que se le cargó a cada vendedor <span class="vt-tenue">· {{ textoFiltro() }}</span></h2>
              <span class="vt-tenue">{{ filasVendedores().length }} vendedores · de más a menos paquetes</span>
            </div>
            @if (d.mostrador && d.mostrador.tickets_con_promo > d.mostrador.tickets_asignados) {
              <p class="vt-aviso" role="note"><i class="pi pi-info-circle" aria-hidden="true"></i>
                Sucursales: {{ d.mostrador.tickets_con_promo - d.mostrador.tickets_asignados }} de {{ d.mostrador.tickets_con_promo }} tickets con promoción
                no se le cargaron a nadie (la cajera no los asignó en su arqueo). No se reparten.</p>
            }
            <p-table [value]="filasVendedores()" dataKey="clave" styleClass="p-datatable-sm vt-tabla" [tableStyle]="{ 'min-width': '760px' }">
              <ng-template #header>
                <tr>
                  <th class="vt-num" style="width:3rem">#</th>
                  <th>Vendedor</th>
                  <th style="width:11rem">Canal</th>
                  <th class="vt-num" style="width:7rem">Paquetes</th>
                  <th class="vt-num" style="width:8rem">Promociones</th>
                  <th class="vt-num" style="width:9rem">Total</th>
                </tr>
              </ng-template>
              <ng-template #body let-v>
                <tr class="vt-fila" tabindex="0" (click)="abrirVendedor(v)" (keydown.enter)="abrirVendedor(v)" [attr.aria-label]="'Ver lo que vendió ' + v.nombre">
                  <td class="vt-num vt-tenue">{{ lugarVendedor(v) }}</td>
                  <td><span class="vt-nombre">{{ v.nombre }}</span><span class="vt-sub">{{ v.detalle }}</span></td>
                  <td class="vt-tenue">{{ canalTexto(v.canal) }}</td>
                  <td class="vt-num vt-fuerte">{{ n0(v.paquetes) }}</td>
                  <td class="vt-num">{{ v.promos.length }}</td>
                  <td class="vt-num">{{ dinero(v.total) }}@if (v.promos_sin_dato) {<span class="vt-sub">+ {{ v.promos_sin_dato }} sin dato</span>}</td>
                </tr>
              </ng-template>
              <ng-template #emptymessage>
                <tr><td colspan="6" class="vt-tenue">{{ busqueda() ? 'Ningún vendedor coincide con «' + busqueda() + '».' : 'Nadie tiene promociones cargadas con estos filtros.' }}</td></tr>
              </ng-template>
            </p-table>
          }
          <p class="vt-nota">{{ vista() === 'promociones'
            ? 'Cuenta toda la venta, se le haya cargado a un vendedor o no. Dinero: lo que pagó el cliente por los productos de la promoción, con impuestos; «sin dato» = sin producto identificado. Objetivo: el que fija Mercadotecnia o, si no, el promedio de sus 4 semanas anteriores.'
            : 'Sólo cuenta lo que se le cargó a cada uno (la venta completa está en «Ranking de promociones»). Sucursales: lo que la cajera le asignó en su arqueo · Ruta vecinal: quien tiene asignada la ruta · Ruta directa: la camioneta y su chofer · Telemarketing: su clave.' }}</p>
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
          <h3 class="vt-h3">Dónde se vendió</h3>
          <table class="vt-mini">
            <thead><tr><th>Canal</th><th class="vt-num">Paquetes</th><th class="vt-num">Dinero</th><th class="vt-num">Del total</th></tr></thead>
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

          <!-- [MKT.52] El objetivo se edita aquí, por sucursal × canal × ruta (la llave con que se guarda). -->
          @if (p.por_participante; as parts) {
            <h3 class="vt-h3">Objetivos <span class="vt-tenue">· paquetes a la semana{{ esRango() ? '; en este rango se prorratean por días' : '' }}</span></h3>
            <table class="vt-mini">
              <thead><tr><th>Sucursal</th><th>Canal</th><th class="vt-num">Paquetes</th><th class="vt-num">Objetivo semanal</th><th class="vt-num">Avance</th></tr></thead>
              <tbody>
                @for (x of parts; track llaveP(x)) {
                  <tr>
                    <td>{{ x.nombre }}</td>
                    <td>{{ canalTexto(x.canal) }}@if (x.vendor_code) {<span class="vt-sub">{{ rutaTexto(x.vendor_code) }}</span>}</td>
                    <td class="vt-num vt-fuerte">{{ n0(x.paquetes) }}</td>
                    <td class="vt-num">
                      <input pInputText type="text" inputmode="numeric" class="vt-obj" [class.vt-obj--cambio]="cambiosP().has(llaveP(x))"
                             [ngModel]="valorP(x)" (ngModelChange)="editarP(x, $event)" [disabled]="!puedeGestionar || guardandoP()"
                             [placeholder]="x.fijo || x.objetivo_semanal === null ? 'sin' : 'auto ' + n0(x.objetivo_semanal)"
                             [attr.aria-label]="'Objetivo semanal de ' + x.nombre + ', ' + canalTexto(x.canal) + (x.vendor_code ? ' ' + rutaTexto(x.vendor_code) : '')" />
                    </td>
                    <td class="vt-num"><span class="vt-pct" [attr.data-semaforo]="x.semaforo ?? null">{{ pct(x.avance) }}</span>@if (x.semaforo) {<span class="sr-only">, {{ semaforoTexto(x.semaforo) }}</span>}</td>
                  </tr>
                } @empty {
                  <tr><td colspan="5" class="vt-tenue">Nadie la vendió ni tiene objetivo con estos filtros.</td></tr>
                }
              </tbody>
            </table>
            <p class="vt-nota">Vacío = automático (el promedio de sus 4 semanas anteriores, en gris). Lo que escribas queda fijo hasta que lo cambies o lo borres.</p>
            @if (!puedeGestionar) { <p class="vt-aviso" role="note">Puedes verlos; para cambiarlos hace falta permiso de Mercadotecnia.</p> }
            <div class="vt-pie">
              <span class="vt-tenue" role="status">{{ cambiosP().size ? cambiosP().size + (cambiosP().size === 1 ? ' cambio sin guardar' : ' cambios sin guardar') : '' }}</span>
              <button pButton type="button" class="p-button-sm p-button-text" (click)="cancelarP()" [disabled]="!cambiosP().size || guardandoP()">
                <span class="p-button-label">Cancelar</span></button>
              <button pButton type="button" class="p-button-sm" (click)="guardarP()" [disabled]="!cambiosP().size || guardandoP() || !puedeGestionar" [loading]="guardandoP()">
                <span class="p-button-label">Guardar objetivos</span></button>
            </div>
          }
        }
      </app-side-peek>

      <!-- El vendedor: lo que se le cargó, con precio por paquete y total. -->
      <app-side-peek [open]="!!abiertoVendedor()" (openChange)="!$event && abiertoVendedor.set(null)" [title]="abiertoVendedor()?.nombre ?? ''"
                     [subtitle]="abiertoVendedor() ? canalTexto(abiertoVendedor()!.canal) + ' · ' + abiertoVendedor()!.detalle : null">
        @if (abiertoVendedor(); as v) {
          <app-metric-strip [items]="metricasVendedor()" density="compact" ariaLabel="El vendedor"></app-metric-strip>
          @if (v.canal === 'mostrador') {
            <p class="vt-aviso" role="note">Se lo asignó la cajera en su arqueo: {{ v.tickets }} {{ v.tickets === 1 ? 'ticket' : 'tickets' }}.
              @if (datos()?.mostrador; as m) { En Sucursales, {{ m.tickets_asignados }} de {{ m.tickets_con_promo }} tickets con promoción están asignados. }</p>
          }
          <h3 class="vt-h3">Lo que vendió</h3>
          <table class="vt-mini">
            <thead><tr><th>Promoción</th><th class="vt-num">Paquetes</th><th class="vt-num">Precio</th><th class="vt-num">Total</th></tr></thead>
            <tbody>
              @for (x of v.promos; track x.code) {
                <tr><td><span class="vt-nombre">{{ x.nombre }}</span> <span class="vt-codigo">{{ x.code }}</span></td><td class="vt-num vt-fuerte">{{ n0(x.paquetes) }}</td>
                  <td class="vt-num vt-tenue">{{ dinero(x.precio) }}</td><td class="vt-num">{{ dinero(x.total) }}</td></tr>
              }
              <tr class="vt-total"><th scope="row">Total</th><td class="vt-num">{{ n0(v.paquetes) }}</td><td></td><td class="vt-num">{{ dinero(v.total) }}</td></tr>
            </tbody>
          </table>
          <p class="vt-nota">Precio: lo que pagó el cliente por un paquete de la promoción, en promedio. Total = lo que pagó por sus productos.
            @if (v.promos_sin_dato) { {{ v.promos_sin_dato }} {{ v.promos_sin_dato === 1 ? 'promoción no tiene' : 'promociones no tienen' }} producto identificado: su dinero no entra al total. }</p>
        }
      </app-side-peek>

      <!-- [MKT.53]-[MKT.54] Reporte para el proveedor: quien lo saca elige el proveedor, el detalle y las columnas. -->
      <app-side-peek [open]="reporteAbierto()" (openChange)="reporteAbierto.set($event)" [title]="'Reporte para proveedor'"
                     [subtitle]="datos() ? semanaTexto() + ' · ' + textoFiltro() : null">
        <div class="vt-rep">
          <label class="vt-rep-campo"><span>Proveedor</span>
            <p-select [options]="opcionesProveedor()" optionLabel="label" optionValue="value" [ngModel]="repProveedor()" (ngModelChange)="repProveedor.set($event)"
                      appendTo="body" ariaLabel="Proveedor" [filter]="true" filterBy="label"></p-select>
          </label>
          <div class="vt-rep-campo"><span id="rep-detalle">Detalle</span>
            <app-segmented [options]="opcionesDetalle" [value]="repDetalle()" (valueChange)="repDetalle.set($any($event))" ariaLabel="Detalle del reporte"></app-segmented>
          </div>
          <fieldset class="vt-rep-cols">
            <legend>Columnas del reporte <button type="button" class="vt-link" (click)="columnasDeNuevo()">las de siempre</button></legend>
            @for (c of columnasVisibles(); track c.id) {
              <label class="vt-rep-col">
                <input type="checkbox" [checked]="marcada(c.id)" (change)="alternarColumna(c.id)" />
                <span><span class="vt-nombre">{{ c.titulo }}</span><span class="vt-sub">{{ c.ayuda }}</span></span>
              </label>
            }
          </fieldset>
          @if (vistaPrevia(); as r) {
            <p class="vt-nota" role="status">{{ r.head.length ? r.head.length + ' columnas · ' + r.promos + (r.promos === 1 ? ' promoción' : ' promociones') + ' · ' + (r.body.length - 1) + ' renglones' + (r.head.length > 6 ? ' · hoja horizontal' : '') : 'Elige al menos una columna.' }}</p>
          }
          <div class="vt-pie">
            <span></span>
            <button pButton type="button" class="p-button-sm" (click)="pdfProveedor()" [disabled]="generando() || !vistaPrevia()?.head?.length || !vistaPrevia()?.promos" [loading]="generando()">
              <span class="p-button-icon p-button-icon-left pi pi-file-pdf" aria-hidden="true"></span><span class="p-button-label">Generar PDF</span></button>
          </div>
        </div>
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
    /* [MKT.51] La tira de semanas: chips compactos, el elegido con el color de acción. */
    .vt-semanas { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
    .vt-chip { display: inline-flex; align-items: center; gap: 4px; min-height: 32px; padding: 4px 10px; border-radius: 999px; cursor: pointer;
      border: 1px solid var(--border, #E4E4E7); background: var(--surface-0, #fff); color: var(--fg-1); font: inherit; font-size: 13px; font-variant-numeric: tabular-nums; }
    .vt-chip:hover:not(:disabled) { border-color: var(--fg-3, #6B6B74); }
    .vt-chip:focus-visible { outline: 2px solid var(--action); outline-offset: 2px; }
    .vt-chip--on { border-color: var(--action); color: var(--action); font-weight: 700; }
    .vt-chip-sub { font-size: 11px; color: var(--fg-3, #6B6B74); font-weight: 500; }
    .vt-chip:disabled { opacity: .5; cursor: default; }
    @media (pointer: coarse) { .vt-chip { min-height: 44px; } }
    /* [MKT.53] Reporte para proveedor: campos apilados y una casilla por columna. */
    .vt-rep { display: flex; flex-direction: column; gap: 12px; }
    .vt-rep-campo { display: flex; flex-direction: column; gap: 4px; font-size: 12px; font-weight: 600; color: var(--fg-2); }
    .vt-rep-cols { border: 1px solid var(--border, #E4E4E7); border-radius: 8px; padding: 8px 12px; margin: 0; }
    .vt-rep-cols legend { font-size: 12px; font-weight: 600; color: var(--fg-2); padding: 0 4px; }
    .vt-rep-col { display: flex; gap: 8px; align-items: flex-start; padding: 6px 0; cursor: pointer; min-height: 32px; }
    .vt-rep-col input { margin-top: 3px; width: 16px; height: 16px; accent-color: var(--action); }
    @media (pointer: coarse) { .vt-rep-col { min-height: 44px; } }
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
  readonly vista = signal<Vista>('promociones');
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

  readonly opcionesVista: SegOption[] = [
    { label: 'Ranking de promociones', value: 'promociones' },
    { label: 'Ranking de vendedores', value: 'vendedores' },
  ];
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
  /** `[MKT.56]` Filtro por mecánica (en la pantalla: el total de la semana no cambia y lo dice). */
  readonly mecanica = signal<MecanicaPromocion | null>(null);
  readonly opcionesMecanica = computed(() => {
    const c = new Map<MecanicaPromocion, number>();
    for (const p of this.datos()?.promos ?? []) { const m = p.tipo_mecanica ?? 'sin_clasificar'; c.set(m, (c.get(m) ?? 0) + 1); }
    return (Object.keys(MECANICA_TEXTO) as MecanicaPromocion[]).filter((m) => c.has(m)).map((m) => ({ value: m, label: `${MECANICA_TEXTO[m]} (${c.get(m)})` }));
  });
  mecanicaTexto(m: MecanicaPromocion | undefined): string { return MECANICA_TEXTO[m ?? 'sin_clasificar']; }
  /** [MKT.27] Si no se pudieron leer los códigos de barras y lo buscado parece uno, se dice (no es «ninguna coincide»). */
  readonly sinCodigosBarras = computed(() => this.datos()?.codigos_barras === null && /^\d{8,14}$/.test(this.busqueda().trim()));
  readonly filasVendedores = computed(() => {
    const q = this.busqueda();
    return (this.datos()?.vendedores ?? []).filter((v) => coincideBusqueda(q, v.nombre, v.detalle, v.warehouse_name, v.vendedor));
  });
  /** El lugar es el de la lista completa: buscar no renumera (el 5.º sigue siendo el 5.º). */
  lugarDe(p: PromoVenta): number { return (this.datos()?.promos.indexOf(p) ?? -1) + 1; }
  lugarVendedor(v: VendedorVenta): number { return (this.datos()?.vendedores.indexOf(v) ?? -1) + 1; }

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
        sub: sinDato ? `al menos · ${sinDato} ${sinDato === 1 ? 'promoción' : 'promociones'} sin dato` : 'lo que pagó el cliente',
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
      { label: 'Lugar', value: `#${this.lugarDe(p)} de ${this.datos()?.promos.length ?? 0}`, format: 'text' },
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
  elegirVista(v: string): void { this.cerrarDetalles(); this.vista.set(v === 'vendedores' ? 'vendedores' : 'promociones'); }
  elegirCanal(v: string): void { this.cerrarDetalles(); this.canal.set(v === TODOS ? null : (v as Canal)); }
  elegirSucursal(v: string | null): void { this.cerrarDetalles(); this.sucursal.set(v || null); }
  elegirZona(v: string | null): void { this.cerrarDetalles(); this.zona.set(v || null); }
  abrirPromo(p: PromoVenta): void { this.cambiosP.set(new Map()); this.abiertoVendedor.set(null); this.desglose.set('sucursal'); this.abiertaPromoId.set(p.promo_id); }
  abrirVendedor(v: VendedorVenta): void { this.abiertaPromoId.set(null); this.abiertoVendedor.set(v); }
  private cerrarDetalles(): void { this.cambiosP.set(new Map()); this.abiertaPromoId.set(null); this.abiertoVendedor.set(null); }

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
  /** Las últimas 8 semanas, para elegir con un clic. */
  readonly semanasTira = semanasRecientes(MktRankingComponent.ymd(this.hoy), 8);
  /** La semana que se ve (null si es un rango). */
  readonly lunesVisto = computed(() => { const s = this.datos()?.semana; return s && !s.rango ? s.lunes : null; });
  readonly esRango = computed(() => !!this.datos()?.semana.rango);
  elegirSemana(lunes: string): void {
    this.cerrarDetalles();
    this.rango.set(null);
    this.semana.set(lunes);
  }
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
  cancelarP(): void { this.cambiosP.set(new Map()); }
  /** Guarda SÓLO los renglones cambiados (el endpoint actualiza por llave: no borra los demás). */
  async guardarP(): Promise<void> {
    const p = this.abiertaPromo();
    if (!p || !this.cambiosP().size || this.guardandoP() || !this.puedeGestionar) return;
    const items = [...this.cambiosP().entries()].map(([k, texto]) => {
      const [warehouse_code, canal, ...resto] = k.split('|');
      const v = texto.trim() === '' ? null : Number(texto);
      return { warehouse_code, canal: canal as Canal, vendor_code: resto.join('|'), objetivo_semanal: v !== null && v > 0 ? v : null };
    });
    this.guardandoP.set(true);
    try {
      await firstValueFrom(this.api.guardarObjetivos(p.promo_id, items));
      this.toast.add({ severity: 'success', summary: 'Objetivos guardados', detail: `${items.length} ${items.length === 1 ? 'renglón' : 'renglones'} de ${p.nombre}` });
      this.cambiosP.set(new Map());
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

  // ── PDF de lo que se ve ──
  async pdf(): Promise<void> {
    const d = this.datos();
    if (!d || this.generando() || this.actualizando()) return;
    const vista = this.vista();
    const datos: VentaSemana = { ...d, promos: this.filasPromos(), vendedores: this.filasVendedores() };
    if (vista === 'promociones' ? !datos.promos.length : !datos.vendedores.length) {
      this.toast.add({ severity: 'info', summary: 'Nada que reportar', detail: 'Ningún renglón coincide con tus filtros.' });
      return;
    }
    this.generando.set(true);
    const win = abrirPestanaParaPdf('Preparando el reporte…');
    try {
      const { blob, archivo } = await pdfVenta({ datos, vista, filtros: this.filtrosEnPalabras(), elaboro: this.auth.user()?.username ?? 'Mercadotecnia' });
      const donde = entregarPdf(win, blob, archivo);
      if (donde === 'descarga') this.toast.add({ severity: 'success', summary: 'Reporte descargado', detail: archivo });
    } catch {
      cerrarPestanaDePdf(win);
      this.toast.add({ severity: 'error', summary: 'No se pudo generar el PDF', detail: 'Intenta de nuevo.' });
    } finally {
      this.generando.set(false);
    }
  }

  // ── `[MKT.53]`–`[MKT.54]` reporte para el proveedor: él elige las columnas ──
  readonly reporteAbierto = signal(false);
  readonly repProveedor = signal<string>(TODOS_PROVEEDORES);
  readonly repDetalle = signal<Detalle>('promocion');
  /** Las columnas marcadas, por detalle (cambiar de detalle no pierde lo marcado en el otro). */
  readonly repColumnas = signal<Record<Detalle, ColumnaId[]>>(MktRankingComponent.columnasGuardadas());
  readonly opcionesDetalle: SegOption[] = [{ label: 'Por promoción', value: 'promocion' }, { label: 'Por promoción y sucursal', value: 'sucursal' }];
  readonly columnasVisibles = computed(() => columnasDe(this.repDetalle()));
  readonly opcionesProveedor = computed(() => {
    const d = this.datos();
    return [{ value: TODOS_PROVEEDORES, label: `Todos (${d?.promos.length ?? 0} promociones)` },
      ...(d ? proveedoresDe(d).map((p) => ({ value: p.value, label: `${p.label} (${p.promos})` })) : [])];
  });
  readonly vistaPrevia = computed(() => {
    const d = this.datos();
    if (!d) return null;
    return armarReporte(d, { proveedor: this.repProveedor(), detalle: this.repDetalle(), columnas: this.repColumnas()[this.repDetalle()] });
  });
  private static readonly CLAVE_COLUMNAS = 'mkt-reporte-proveedor:columnas';
  /** Lo último que eligió esta persona en este navegador (comodidad; si no hay o falla, las de siempre). */
  private static columnasGuardadas(): Record<Detalle, ColumnaId[]> {
    const base = { promocion: columnasPorDefecto('promocion'), sucursal: columnasPorDefecto('sucursal') };
    try {
      const g = JSON.parse(localStorage.getItem(MktRankingComponent.CLAVE_COLUMNAS) ?? 'null') as Partial<Record<Detalle, ColumnaId[]>> | null;
      const validas = (det: Detalle, xs: unknown) => (Array.isArray(xs) ? xs.filter((x): x is ColumnaId => columnasDe(det).some((c) => c.id === x)) : null);
      return { promocion: validas('promocion', g?.promocion) ?? base.promocion, sucursal: validas('sucursal', g?.sucursal) ?? base.sucursal };
    } catch {
      return base;
    }
  }
  marcada(id: ColumnaId): boolean { return this.repColumnas()[this.repDetalle()].includes(id); }
  alternarColumna(id: ColumnaId): void {
    const det = this.repDetalle();
    const actual = this.repColumnas()[det];
    const nuevo = { ...this.repColumnas(), [det]: actual.includes(id) ? actual.filter((x) => x !== id) : [...actual, id] };
    this.repColumnas.set(nuevo);
    try { localStorage.setItem(MktRankingComponent.CLAVE_COLUMNAS, JSON.stringify(nuevo)); } catch { /* sin almacenamiento: no se recuerda, nada más */ }
  }
  columnasDeNuevo(): void {
    const det = this.repDetalle();
    const nuevo = { ...this.repColumnas(), [det]: columnasPorDefecto(det) };
    this.repColumnas.set(nuevo);
    try { localStorage.setItem(MktRankingComponent.CLAVE_COLUMNAS, JSON.stringify(nuevo)); } catch { /* idem */ }
  }
  async pdfProveedor(): Promise<void> {
    const d = this.datos();
    const prev = this.vistaPrevia();
    if (!d || !prev || this.generando() || this.actualizando()) return;
    if (!prev.head.length) { this.toast.add({ severity: 'info', summary: 'Elige al menos una columna' }); return; }
    if (!prev.promos) { this.toast.add({ severity: 'info', summary: 'Nada que reportar', detail: 'Ese proveedor no tiene promociones con estos filtros.' }); return; }
    const prov = this.repProveedor();
    const proveedorTexto = prov === TODOS_PROVEEDORES ? 'Todos los proveedores' : prov === SIN_PROVEEDOR ? 'Sin proveedor' : prov;
    this.generando.set(true);
    const win = abrirPestanaParaPdf('Preparando el reporte…');
    try {
      const { blob, archivo } = await pdfReporteProveedor({
        datos: d, opciones: { proveedor: prov, detalle: this.repDetalle(), columnas: this.repColumnas()[this.repDetalle()] },
        proveedorTexto, filtros: this.filtrosEnPalabras().filter((x) => !x.startsWith('Búsqueda')), elaboro: this.auth.user()?.username ?? 'Mercadotecnia',
      });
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
