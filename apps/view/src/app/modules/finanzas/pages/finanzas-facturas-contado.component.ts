import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, HostListener, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute, RouterLink } from '@angular/router';
import type { Subscription } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { SelectModule } from 'primeng/select';
import { DatePickerModule } from 'primeng/datepicker';
import { TagModule } from 'primeng/tag';
import { InputTextModule } from 'primeng/inputtext';
import { IconFieldModule } from 'primeng/iconfield';
import { InputIconModule } from 'primeng/inputicon';
import { filtrarPorBusqueda } from '@megadulces/ui-web';
import type {
  CorteCobro, FacturaContado, FacturaCorte, FacturaEstadoCorte, FacturaSinCorte, FacturasContadoResponse, FacturasContadoTipo,
} from '@megadulces/contracts';
// Valor por subruta (EMB.24): por el barrel, el contrato entero entraría al chunk compartido.
import { WAREHOUSE_DISPLAY_ORDER } from '@megadulces/contracts/http/warehouse-order';
import { environment } from '../../../../environments/environment';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { MetricStripComponent, MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { PageTabsComponent } from '../../../shared/components/page-tabs/page-tabs.component';
import { ContextHelpComponent } from '../../../shared/context-help/context-help.component';
import { exportXlsx } from '../../../shared/export/xlsx-export';
import { CORTES_ARQUEOS_TABS } from '../cortes-arqueos-tabs';
import { FINANZAS_SHARED_STYLES } from './finanzas-shared.styles';
import { money, dmy } from './finanzas-format';
import {
  type Sev, plural, diasEntre, hoyMx, variantesDeFolio, consultaDeCortes, celdaLlegada, fraseDelCorte, cuentasDelCorte, llegadaDelCobro,
  llaveFactura, ligaAlCorte, notasDelDeposito, otrosCortesDelDeposito, ligadoPorBancos, type NotaDeposito, type OtroCorteDelDeposito,
} from './cortes-sucursales.shared';

// ─── [CSU.32] Facturas de contado: de la factura al banco (anexo FB §12) ───────────────────────────────────────────

/**
 * Lo que muestra la lista. Las clases de llegada son el estado del CORTE de la factura (`FacturaContado.estado`, la
 * MISMA regla que cuenta `por_corte` en la API): la lista llega a su número sin recalcular nada aquí.
 *   · `espera`     a su corte le falta capturar el depósito en Kepler, todo o parte (`sin_deposito` + `parcial`).
 *   · `sin_corte`  las cinco razones de no tener corte en este periodo.
 *   · `con_nota`   tiene nota de crédito · `otro_dia`  se facturó otro día que su ticket.
 */
export type FiltroFacturas =
  | 'todas' | 'llego' | 'espera' | 'por_saber' | 'sin_conciliar' | 'sin_corte' | 'no_medido' | 'con_nota' | 'otro_dia';

export const FILTROS_FACTURAS: readonly FiltroFacturas[] = [
  'todas', 'llego', 'espera', 'por_saber', 'sin_conciliar', 'sin_corte', 'con_nota', 'otro_dia', 'no_medido',
];

/** Los filtros que dependen de la llegada del corte: sin medirla se apagan (dirían «ninguna», y no es verdad). */
export const FILTROS_DE_LLEGADA_FACTURA: ReadonlySet<FiltroFacturas> = new Set<FiltroFacturas>(['llego', 'espera', 'por_saber', 'sin_conciliar']);

const SIN_CORTE: ReadonlySet<FacturaEstadoCorte> = new Set<FacturaEstadoCorte>(['sin_ticket', 'antes_del_corte_pos', 'otro_periodo', 'sin_corte', 'ambiguo']);

export function etiquetaFiltroFactura(f: FiltroFacturas): string {
  switch (f) {
    case 'todas': return 'Todas';
    case 'llego': return 'Su corte ya llegó';
    case 'espera': return 'A su corte le falta captura en Kepler';
    case 'por_saber': return 'Por saber';
    case 'sin_conciliar': return 'Sin conciliar';
    case 'sin_corte': return 'Sin corte en este periodo';
    case 'con_nota': return 'Con nota de crédito';
    case 'otro_dia': return 'Facturadas otro día que su ticket';
    case 'no_medido': return 'Llegada no medida';
  }
}

export function cumpleFiltroFactura(f: FacturaContado, filtro: FiltroFacturas): boolean {
  switch (filtro) {
    case 'todas': return true;
    case 'espera': return f.estado === 'sin_deposito' || f.estado === 'parcial';
    case 'sin_corte': return SIN_CORTE.has(f.estado);
    case 'con_nota': return f.notas.length > 0;
    case 'otro_dia': return !!f.ticket && f.ticket.fecha !== f.fecha;
    default: return f.estado === filtro;
  }
}

export interface CuentaDeFiltro { facturas: number; monto: number; notas: number }

/** Cuántas facturas y cuánto (con impuestos) en cada filtro: el número que dice cada cifra y cada opción de «Mostrar». */
export function resumenDeFacturas(facturas: readonly FacturaContado[]): Record<FiltroFacturas, CuentaDeFiltro> {
  const r = Object.fromEntries(FILTROS_FACTURAS.map((k) => [k, { facturas: 0, monto: 0, notas: 0 }])) as Record<FiltroFacturas, CuentaDeFiltro>;
  for (const f of facturas) {
    for (const k of FILTROS_FACTURAS) {
      if (!cumpleFiltroFactura(f, k)) continue;
      r[k].facturas += 1;
      r[k].monto = Math.round((r[k].monto + f.total) * 100) / 100;
      r[k].notas = Math.round((r[k].notas + f.notas_total) * 100) / 100;
    }
  }
  return r;
}

/** El documento de la factura en Kepler: `U-D-12` sub 1 → `UD1201` (medido: U-D-5 y U-D-12 sólo tienen sub 1). */
export const prefijoFactura = (tipo: number): string => `UD${String(tipo).padStart(2, '0')}01`;

/** «Factura Cont No Fiscal» → «Cont No Fiscal»: en la celda, el tipo sin la palabra que ya dice la columna. */
export const tipoCorto = (f: Pick<FacturaContado, 'tipo' | 'tipo_nombre'>): string =>
  (f.tipo_nombre ?? `Tipo ${f.tipo}`).replace(/^factura\s+/i, '');

const sinCeros = (folio: string | null | undefined): string => (folio && /^\d+$/.test(folio) ? String(Number(folio)) : folio ?? '');

const SIN_CORTE_LABEL: Record<FacturaSinCorte, string> = {
  sin_ticket: 'Sin ticket en Kepler',
  antes_del_corte_pos: 'Antes del corte POS',
  otro_periodo: 'Su corte es de otro periodo',
  sin_corte: 'Sin corte de su turno',
  ambiguo: 'Dos cortes posibles',
};

/** El «¿Llegó?» de una factura: el de su corte (la celda de Cortes / Sucursales), o por qué no tiene corte. */
export function celdaFactura(f: FacturaContado, corte: FacturaCorte | null, hoy: string, plazo: number): { label: string; sev: Sev } {
  if (corte) return celdaLlegada(corte, hoy, plazo) ?? { label: 'Llegada no medida', sev: 'secondary' };
  return { label: f.sin_corte ? SIN_CORTE_LABEL[f.sin_corte] : 'Llegada no medida', sev: 'secondary' };
}

/** «A dónde»: la cuenta del corte cuando es una, «N cuentas» cuando son varias (nunca se atribuye una, §12 paso 3). */
export function aDondeFactura(corte: FacturaCorte | null): string {
  if (!corte) return '—';
  const c = cuentasDelCorte(corte);
  return !c.length ? '—' : c.length === 1 ? c[0] : `${c.length} cuentas`;
}

/**
 * La respuesta del rastro (Q.1): en qué corte entró la factura y dónde está el dinero de ese corte. ⛔ Kepler liga el
 * depósito al CORTE: con una sola cuenta se dice que ahí quedó; con varias se dicen todas y que no se sabe en cuál.
 */
export function respuestaDelRastro(f: FacturaContado, corte: FacturaCorte | null): string {
  const t = f.ticket;
  if (!corte) {
    switch (f.sin_corte) {
      case 'sin_ticket': return 'Kepler no tiene el ticket de esta factura: no se puede saber en qué corte entró.';
      case 'antes_del_corte_pos': return `Su ticket es del ${t ? dmy(t.fecha) : '—'}, antes del 1-oct-2026: entonces Kepler no hacía corte de caja POS, así que no tiene corte.`;
      case 'otro_periodo': return `Su ticket es del ${t ? dmy(t.fecha) : '—'}, fuera de este periodo: su corte se ve en el periodo del ticket.`;
      case 'ambiguo': return 'Dos cortes casan con el turno de su ticket (el número de turno se repitió): no se elige uno.';
      default: return t ? `No hay corte de caja del turno de su ticket (caja ${t.caja}, turno ${t.turno ?? '—'}).` : 'No tiene corte.';
    }
  }
  const cual = `Entró en el corte ${corte.folio} (${corte.referencia}, ${dmy(corte.fecha)})`;
  const l = corte.llegada ?? null;
  if (!l) return `${cual}. Si el dinero de ese corte llegó no se pudo medir en esta consulta.`;
  if (l.estado === 'llego' && !(l.llego < 0.005 && l.puente > 0.005)) {
    const cuentas = cuentasDelCorte(corte);
    if (cuentas.length === 1) return `${cual}, y el dinero de ese corte llegó a ${cuentas[0]}. Kepler liga el depósito al corte, no a la factura; como el corte entero se depositó en esa cuenta, ahí quedó la factura.`;
    if (cuentas.length > 1) return `${cual}, y el dinero de ese corte llegó repartido en ${cuentas.length} cuentas (${cuentas.join(', ')}). Kepler liga el depósito al corte, no a la factura: no dice en cuál de ellas quedó esta.`;
  }
  return `${cual}. ${fraseDelCorte(corte) ?? ''}`.trim();
}

/** Todo lo que alguien trae en la mano para encontrar una factura: su folio (con o sin ceros, con su tipo), su ticket, su corte, el cliente, el monto. */
export function camposBuscablesDeFactura(f: FacturaContado, corte: FacturaCorte | null): (string | number | null | undefined)[] {
  const pre = prefijoFactura(f.tipo);
  return [
    f.folio, sinCeros(f.folio), `${pre}-${f.folio}`, ...variantesDeFolio(pre, f.folio), `U-D-${f.tipo}`, f.tipo_nombre,
    dmy(f.fecha), f.fecha, f.cliente, money(f.total), money(f.neto), f.sucursal,
    ...(f.ticket ? [`${f.ticket.caja}-${sinCeros(f.ticket.folio)}`, `${f.ticket.caja}-${f.ticket.folio}`, dmy(f.ticket.fecha), money(f.ticket.total)] : []),
    ...f.notas.flatMap((n) => [`${n.doc_prefix}-${n.folio}`, ...variantesDeFolio(n.doc_prefix, n.folio), sinCeros(n.folio), money(n.monto), n.motivo]),
    ...(corte ? [corte.folio, sinCeros(corte.folio), corte.documento, ...variantesDeFolio('UD2301', corte.folio), corte.referencia,
      corte.caja && corte.turno ? `${corte.caja}-${corte.turno}` : null, ...cuentasDelCorte(corte)] : []),
  ];
}

/**
 * Las sucursales con caja POS, en el orden canónico de pantalla (`WAREHOUSE_DISPLAY_ORDER`; CEDIS no tiene caja), con su
 * código de Kepler (`01`–`09`). `[CSU.47]` Antes tomaba el primer código de dos dígitos, y en Morelia Madero ése es `32`,
 * su alias de Wincaja (`['MD-32', '32', '07']`): elegirla pedía la sucursal `32` y no la `07` (medido el 2026-12-14 en la
 * bandeja de todas las sucursales de «Tickets sin factura»).
 */
export const SUCURSALES_POS: ReadonlyArray<{ codigo: string; nombre: string }> = WAREHOUSE_DISPLAY_ORDER
  .map((g) => ({ codigo: g.codes.find((c) => /^0[1-9]$/.test(c)) ?? '', nombre: g.name }))
  .filter((s) => s.codigo);

/** Un renglón de la lista: la factura con su corte y lo que se pinta, calculado una vez. */
export interface FilaFactura {
  llave: string;
  f: FacturaContado;
  corte: FacturaCorte | null;
  celda: { label: string; sev: Sev };
  aDonde: string;
}

const TODAS = 'todas';
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const pad = (n: number): string => String(n).padStart(2, '0');
const iso = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

@Component({
  selector: 'app-finanzas-facturas-contado',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, ButtonModule, TableModule, SelectModule, DatePickerModule, TagModule, InputTextModule, IconFieldModule,
    InputIconModule, SucursalPipe, SidePeekComponent, MetricStripComponent, LoadStateComponent, FreshnessPillComponent, PageTabsComponent,
    ContextHelpComponent],
  template: `
    <div class="surf-page in">
      <header class="surf-page-head">
        <div class="surf-page-head-text">
          <h1>Facturas de contado</h1>
          <p class="surf-page-sub">De cada factura de contado: el ticket del que salió, el corte de su turno y si el dinero de ese corte llegó.</p>
        </div>
        <div class="fc-actions">
          <app-freshness-pill measures="fetch" [since]="cargadoEn()" />
          <app-context-help topic="facturas-contado" />
          <button pButton type="button" class="p-button-sm p-button-outlined fc-tap" [disabled]="!visibles().length" [loading]="exportando()" (click)="exportar()"><span class="p-button-icon p-button-icon-left pi pi-file-excel" aria-hidden="true"></span><span class="p-button-label">Excel</span></button>
          <button pButton type="button" class="p-button-sm p-button-outlined fc-tap" [loading]="loading()" (click)="reload()"><span class="p-button-icon p-button-icon-left pi pi-refresh" aria-hidden="true"></span><span class="p-button-label">Actualizar</span></button>
        </div>
      </header>

      <app-page-tabs [tabs]="apartadoTabs" />

      <div class="fc-filters">
        <div class="fc-field fc-buscar"><label for="fc-q">Buscar factura <kbd class="fc-kbd" aria-hidden="true">/</kbd></label>
          <p-iconfield>
            <p-inputicon><i class="pi pi-search" aria-hidden="true"></i></p-inputicon>
            <input #buscador pInputText id="fc-q" type="search" class="fc-q" autocomplete="off" [ngModel]="q()" (ngModelChange)="q.set($event)"
                   (keydown.escape)="q.set('')" placeholder="Folio, ticket (3-5114), cliente, monto, corte…" aria-describedby="fc-q-ayuda" />
          </p-iconfield>
          <span id="fc-q-ayuda" class="sr-only">Busca en las facturas del periodo. Varias palabras en cualquier orden. Escape limpia.</span>
        </div>
        @if (opcionesSucursal().length > 1) {
          <div class="fc-field"><label for="fc-suc">Sucursal</label>
            <p-select inputId="fc-suc" [options]="opcionesSucursal()" optionLabel="label" optionValue="value" [ngModel]="sucursal() ?? TODAS" (onChange)="pickSucursal($event.value)" appendTo="body" class="fc-sel" /></div>
        }
        <div class="fc-field"><label for="fc-mes">Mes</label>
          <p-select inputId="fc-mes" [options]="mesOpts" optionLabel="label" optionValue="value" [ngModel]="mes()" (onChange)="pickMes($event.value)" placeholder="Rango" appendTo="body" class="fc-sel" /></div>
        <div class="fc-field"><label for="fc-rango">Rango específico</label>
          <p-datepicker inputId="fc-rango" [(ngModel)]="rangeDates" selectionMode="range" dateFormat="dd/mm/yy" [showIcon]="true" appendTo="body" placeholder="Elegir fechas" (onClose)="onRange()" /></div>
        <div class="fc-field"><label for="fc-mostrar">Mostrar</label>
          <p-select inputId="fc-mostrar" [options]="opcionesFiltro()" optionLabel="label" optionValue="value" optionDisabled="disabled"
                    [ngModel]="filtro()" (onChange)="ponerFiltro($event.value, false)" appendTo="body" class="fc-sel" /></div>
      </div>

      <app-load-state [loading]="loading() && !data()" [error]="err()" [isEmpty]="!!data() && !data()!.facturas.length" emptyIcon="pi-file"
                      emptyTitle="Sin facturas de contado en este periodo" [emptyHint]="vacioHint()" (retry)="reload()">
        @if (data(); as d) {
          <p class="fc-periodo">Periodo {{ dmy(d.periodo.from) }} – {{ dmy(d.periodo.to) }} · {{ d.sucursal ? (d.sucursal | sucursal) : (d.alcance.todas ? 'todas las sucursales' : 'tus sucursales') }}@if (loading()) { · actualizando… }</p>
          @if (aviso(); as a) { <div class="fc-note" role="note"><i class="pi pi-info-circle" aria-hidden="true"></i><span>{{ a }}</span></div> }
          @if (!d.llegada_medida) {
            <div class="fc-note" role="note"><i class="pi pi-info-circle" aria-hidden="true"></i><span>Si el dinero de los cortes llegó <b>no se pudo medir</b> en esta consulta: cada factura dice «Llegada no medida», no «no llegó».</span></div>
          }

          <app-metric-strip [items]="kpis()" [instant]="true" ariaLabel="Resumen de las facturas de contado" [selected]="drillActivo()" (drill)="ponerFiltro($any($event), true)" />
          @if (resto().length) {
            <!-- El espacio lo da el gap: Angular quita el espacio suelto entre elementos («Además:276», visto en la prueba). -->
            <p class="fc-resto"><span>Además:</span>@for (t of resto(); track t.filtro) {@if (!$first) {<span aria-hidden="true">·</span>}<button type="button" class="fc-link" [class.fc-link-on]="filtro() === t.filtro" [attr.aria-pressed]="filtro() === t.filtro" (click)="ponerFiltro(t.filtro, true)">{{ t.texto }}</button>}</p>
          }

          <section class="fc-block dt-scope" aria-labelledby="fc-h-tipo">
            <div class="fc-bh"><h2 id="fc-h-tipo">Por tipo</h2>
              <span class="fc-hint">@if (tipoSel(); as t) { Viendo sólo {{ nombreTipo(t) }} · <button type="button" class="fc-link" (click)="ponerTipo(null)">ver todos los tipos</button> } @else { Toca un tipo para ver sólo sus facturas }</span></div>
            <p-table [value]="d.tipos" size="small" class="surf-table dt-stack" [rowHover]="true" selectionMode="single" [selection]="tipoSeleccionado()" (selectionChange)="ponerTipo($event?.tipo ?? null)" dataKey="tipo">
              <ng-template #header><tr class="fc-thr">
                <th scope="col">Tipo en Kepler</th><th scope="col" class="ta-r">Facturas</th><th scope="col" class="ta-r">Monto con impuestos</th>
                <th scope="col" class="ta-r">Notas de crédito</th><th scope="col" class="ta-r">Neto con impuestos</th><th scope="col" class="ta-r">En cortes que llegaron</th></tr></ng-template>
              <ng-template #body let-t>
                <tr [pSelectableRow]="t">
                  <td role="cell" data-label="Tipo en Kepler">{{ t.tipo_nombre ?? ('Tipo ' + t.tipo) }} <span class="fc-mono muted">U-D-{{ t.tipo }}</span></td>
                  <td role="cell" class="ta-r num" data-label="Facturas">{{ t.facturas.toLocaleString('es-MX') }}</td>
                  <td role="cell" class="ta-r num" data-label="Monto con impuestos">{{ money(t.monto) }}</td>
                  <td role="cell" class="ta-r num" data-label="Notas de crédito">@if (t.notas) { {{ t.notas }} · −{{ money(t.notas_monto) }} } @else { <span class="muted">ninguna</span> }</td>
                  <td role="cell" class="ta-r num" data-label="Neto con impuestos">{{ money(t.neto) }}</td>
                  <td role="cell" class="ta-r num" data-label="En cortes que llegaron">@if (d.llegada_medida) { {{ t.por_corte.llego.facturas.toLocaleString('es-MX') }} · {{ money(t.por_corte.llego.monto) }} } @else { <span class="muted">no medido</span> }</td>
                </tr>
              </ng-template>
            </p-table>
            <p class="fc-hint fc-pad">Las facturas no suman a la venta: son tickets que ya están en la venta de su turno. La factura global (<span class="fc-mono">U-D-6</span>), las de Telemarketing (<span class="fc-mono">U-D-8</span>) y las de crédito no salen de un ticket de caja y no entran aquí.</p>
          </section>

          <section class="fc-block dt-scope" aria-labelledby="fc-h-lista">
            <div class="fc-bh"><h2 id="fc-h-lista">Facturas</h2>
              <span class="fc-hint" aria-live="polite">{{ visibles().length.toLocaleString('es-MX') }} de {{ base().length.toLocaleString('es-MX') }} facturas@if (filtro() !== 'todas') { · {{ etiquetaFiltro(filtro()) }} · {{ money(montoVisible()) }} con impuestos · <button type="button" class="fc-link" (click)="ponerFiltro('todas', false)">Quitar filtro</button> }@if (q().trim()) { · con «{{ q().trim() }}» }</span></div>
            @if (visibles().length) {
              <p-table [value]="visibles()" size="small" class="surf-table dt-stack" [rowHover]="true" dataKey="llave" selectionMode="single" [selection]="sel()" (selectionChange)="abrir($event)"
                       [paginator]="visibles().length > 50" [rows]="50" [showCurrentPageReport]="true" currentPageReportTemplate="{first}–{last} de {totalRecords}">
                <ng-template #header><tr class="fc-thr">
                  <th scope="col">Factura</th><th scope="col">Fecha</th><th scope="col">Cliente</th><th scope="col" class="ta-r">Neto con impuestos</th>
                  <th scope="col">Ticket</th><th scope="col">Corte</th><th scope="col">A dónde <span class="fc-th-de">cuenta que dice Kepler</span></th><th scope="col">¿Llegó?</th></tr></ng-template>
                <ng-template #body let-r>
                  <tr [pSelectableRow]="r" [attr.aria-label]="'Rastro de la factura ' + r.f.folio">
                    <td role="cell" data-label="Factura"><span class="fc-mono fc-strong">{{ r.f.folio }}</span><span class="fc-sub-celda">{{ tipoCorto(r.f) }}@if (!d.sucursal) { · {{ r.f.sucursal | sucursal }} }</span></td>
                    <td role="cell" class="num" data-label="Fecha">{{ dmy(r.f.fecha) }}</td>
                    <td role="cell" data-label="Cliente">{{ r.f.cliente ?? '—' }}</td>
                    <td role="cell" class="ta-r num" data-label="Neto con impuestos">{{ money(r.f.neto) }}@if (r.f.notas.length) { <span class="fc-sub-celda">de {{ money(r.f.total) }} · nota −{{ money(r.f.notas_total) }}</span> }</td>
                    <td role="cell" class="fc-mono" data-label="Ticket">@if (r.f.ticket; as t) { {{ t.caja }}-{{ sinCeros(t.folio) }}@if (t.fecha !== r.f.fecha) { <span class="fc-sub-celda">del {{ dmy(t.fecha) }}</span> } } @else { — }</td>
                    <td role="cell" data-label="Corte">@if (r.corte; as c) { <span class="fc-mono">{{ c.folio }}</span><span class="fc-sub-celda">{{ c.referencia }}</span> } @else { <span class="muted">—</span> }</td>
                    <td role="cell" data-label="A dónde">{{ r.aDonde }}</td>
                    <td role="cell" data-label="¿Llegó?"><p-tag [value]="r.celda.label" [severity]="r.celda.sev" /></td>
                  </tr>
                </ng-template>
              </p-table>
            } @else {
              <div class="fc-empty"><i class="pi pi-filter-slash" aria-hidden="true"></i><span>Ninguna factura con este filtro@if (q().trim()) { y esta búsqueda }.</span>
                <button type="button" class="fc-link" (click)="limpiar()">Ver todas</button></div>
            }
          </section>
        }
      </app-load-state>

      <!-- El rastro de UNA factura: factura → ticket → corte → depósitos → banco (anexo FB §12 paso 6). -->
      <app-side-peek [open]="!!sel()" (openChange)="$event ? null : sel.set(null)" [width]="640"
                     [title]="sel() ? 'Factura ' + prefijo(sel()!.f.tipo) + '-' + sel()!.f.folio : 'Factura'"
                     [subtitle]="sel() ? tipoCorto(sel()!.f) + ' · ' + (sel()!.f.sucursal | sucursal) + ' · ' + dmy(sel()!.f.fecha) : null">
        @if (sel(); as r) {
          <div class="fc-rastro">
            <p class="fc-resp">{{ respuesta(r) }}</p>
            @if (!r.corte && r.f.sin_corte === 'otro_periodo' && r.f.ticket) {
              <p class="fc-hint fc-pad"><a class="fc-link" [routerLink]="['/finanzas/cortes-sucursales']" [queryParams]="{ month: r.f.ticket.fecha.slice(0, 7), sucursal: r.f.sucursal }">Ver los cortes de {{ r.f.sucursal | sucursal }} de ese mes</a></p>
            }

            <div class="fc-step">
              <h3><span class="fc-n">1</span> La factura</h3>
              <div class="fc-row"><span>Monto con impuestos @if (r.f.cliente) { <span class="muted">· {{ r.f.cliente }}</span> }</span><span class="num">{{ money(r.f.total) }}</span></div>
              @for (n of r.f.notas; track n.doc_prefix + n.folio) {
                <div class="fc-row"><span>Nota de crédito <span class="fc-mono">{{ n.doc_prefix }}-{{ n.folio }}</span> · {{ dmy(n.fecha) }}@if (n.motivo) { <span class="muted"> · «{{ n.motivo }}»</span> }</span><span class="num">−{{ money(n.monto) }}</span></div>
              }
              <div class="fc-row fc-tot"><span>Neto con impuestos</span><span class="num">{{ money(r.f.neto) }}</span></div>
            </div>

            <div class="fc-step">
              <h3><span class="fc-n">2</span> El ticket de donde salió</h3>
              @if (r.f.ticket; as t) {
                <div class="fc-row"><span>Ticket <span class="fc-mono">{{ t.caja }}-{{ sinCeros(t.folio) }}</span> · caja {{ t.caja }}@if (t.turno) {, turno {{ t.turno }} } · {{ dmy(t.fecha) }}</span><span class="num">{{ money(t.total) }}</span></div>
                <p class="fc-hint">@if (t.pago; as p) { El ticket dice: pagó {{ money(p.pago) }}, cambio {{ money(p.cambio) }}. } @else { El ticket no trae lo pagado. }@if (diasAFactura(r.f) > 0) { Se facturó {{ plural(diasAFactura(r.f), 'día', 'días') }} después del ticket. }</p>
              } @else {
                <p class="fc-hint">Kepler no tiene el ticket de esta factura.</p>
              }
            </div>

            <div class="fc-step">
              <h3><span class="fc-n">3</span> El corte de su turno</h3>
              @if (r.corte; as c) {
                <div class="fc-row"><span><span class="fc-mono">{{ c.documento }}</span> · {{ c.referencia }} · {{ dmy(c.fecha) }}</span><span class="num">{{ money(c.monto) }}</span></div>
                @if (c.venta_turno; as vt) {
                  <div class="fc-row"><span>Tickets del turno ({{ vt.tickets }}) menos devoluciones</span><span class="num">{{ money(vt.neto) }}</span></div>
                  <p class="fc-hint">@if (vt.igual_al_corte) { Igual al corte. } @else { El corte dice {{ money(c.monto) }}. }</p>
                }
                @if (c.venta_sin_forma_de_pago != null) {
                  <div class="fc-row"><span>Venta sin forma de pago del turno</span><span class="num">{{ money(c.venta_sin_forma_de_pago) }}</span></div>
                }
                <p class="fc-pad0"><a class="fc-link" [routerLink]="['/finanzas/cortes-sucursales']" [queryParams]="ligaCorte(c)">Abrir el corte en Cortes / Sucursales</a></p>
              } @else {
                <p class="fc-hint">{{ sinCorteTexto(r.f) }}</p>
              }
            </div>

            @if (r.corte; as c) {
              <div class="fc-step">
                <h3><span class="fc-n">4</span> Los depósitos del corte y dónde está cada uno</h3>
                @for (b of c.cobros; track b.doc_prefix + b.folio) {
                  <div class="fc-row fc-row-cobro"><span><span class="fc-mono">{{ b.doc_prefix }}-{{ b.folio }}</span>@if (b.fecha) { · {{ dmy(b.fecha) }} } · {{ b.cuenta_tesoreria ?? 'sin cuenta en Kepler' }}</span><span class="num">{{ money(b.monto) }}</span></div>
                  <!-- [CSU.34] La misma nota que Cortes (CSU.UI.15): el banco contra el TOTAL del depósito, y el resto de
                       un depósito repartido lleva a su corte. -->
                  @for (nota of notasDeposito(c, b); track nota.tipo) {
                    <p class="fc-via-nota">{{ nota.texto }}@for (o of nota.cortes ?? []; track o.clave; let ult = $last) {&ngsp;<a class="fc-link fc-mono" [routerLink]="['/finanzas/cortes-sucursales']" [queryParams]="ligaOtroCorte(c, o)" [attr.aria-label]="'Abrir el corte ' + o.folio">{{ o.folio }}</a>@if ((nota.cortes?.length ?? 0) > 1) {&ngsp;<span class="muted">({{ money(o.aplicado) }})</span> }@if (!ult) {,&ngsp;} }@if (nota.fuera) {&ngsp;y {{ money(nota.fuera) }} fuera de los cortes de este periodo }</p>
                  }
                  @let ll = llegada(b);
                  <div class="fc-llega" [class.fc-llega-alerta]="ll.alerta">
                    <span class="fc-llega-t"><i class="pi" [class.pi-check]="!ll.alerta && (b.llegada?.estado === 'en_banco' || b.llegada?.estado === 'en_caja_general')" [class.pi-exclamation-circle]="ll.alerta" [class.pi-clock]="b.llegada?.estado === 'banco_sin_libro'" aria-hidden="true"></i>{{ ll.titulo }}</span>
                    @for (x of b.llegada?.renglones ?? []; track $index) {
                      <span class="fc-llega-r">{{ x.cuenta }} · {{ dmy(x.fecha) }} · {{ money(x.monto) }}@if (x.concepto) { · «{{ x.concepto }}» }</span>
                      @if (ligado(x); as lg) { <span class="fc-llega-r">{{ lg }}</span> }
                    }
                    @for (x of b.llegada?.caja_general ?? []; track x.entrada) {
                      <span class="fc-llega-r">{{ x.entrada }} · {{ dmy(x.fecha) }} · {{ money(x.monto) }} → @if (x.corte) { corte {{ x.corte }} } @else { <span class="muted">sin corte de Caja General todavía</span> }</span>
                    }
                  </div>
                } @empty {
                  <p class="fc-hint">Kepler no le ha aplicado ningún depósito a este corte.</p>
                }
                @if (c.llegada; as l) {
                  <div class="fc-row fc-tot"><span>Llegó, de lo aplicado al corte</span><span class="num">{{ money(l.llego) }} de {{ money(aplicado(c)) }}</span></div>
                }
              </div>
            }
          </div>
        }
      </app-side-peek>
    </div>
  `,
  styles: [FINANZAS_SHARED_STYLES, `
    :host { display:block; }
    .surf-page-head { display:flex; justify-content:space-between; align-items:flex-start; gap:1rem; flex-wrap:wrap; }
    /* Prueba visual (celular): con cuatro acciones el título se apretaba a una palabra por renglón y la píldora se le
       encimaba. El texto pide su ancho y las acciones bajan al renglón siguiente. */
    .surf-page-head-text { flex:1 1 18rem; min-width:0; }
    .fc-actions { display:flex; gap:.5rem; align-items:center; flex-wrap:wrap; }
    .fc-filters { display:flex; flex-wrap:wrap; gap:.8rem; align-items:flex-end; margin:.4rem 0 .6rem; }
    .fc-field { display:flex; flex-direction:column; gap:.25rem; }
    .fc-field label { font-size:var(--fs-micro); letter-spacing:.06em; text-transform:uppercase; color:var(--text-muted); }
    .fc-buscar { flex:1 1 20rem; max-width:28rem; }
    .fc-buscar p-iconfield, .fc-q { width:100%; }
    .fc-kbd { font:inherit; font-family:var(--font-mono); font-size:var(--fs-micro); border:1px solid var(--border-color); border-radius:var(--r-sm); padding:0 var(--sp-1); margin-left:var(--sp-1); color:var(--text-muted); }
    .fc-sel { min-width:11rem; }
    .fc-periodo { margin:.2rem 0 .4rem; font-size:var(--fs-xs); color:var(--text-muted); }
    .fc-note { display:flex; gap:.5rem; align-items:flex-start; padding:.6rem .8rem; margin:.2rem 0 .6rem; border:1px solid var(--border-color); border-radius:var(--r-md); background:var(--card-bg); font-size:var(--fs-sm); }
    .fc-note .pi { color:var(--text-muted); margin-top:.15rem; }
    app-metric-strip { display:block; margin:.6rem 0 .3rem; }
    .fc-resto { display:flex; flex-wrap:wrap; align-items:baseline; gap:.15rem .4rem; margin:0 0 .8rem; font-size:var(--fs-sm); color:var(--text-main); }
    .fc-block { border:1px solid var(--border-color); border-radius:var(--r-md); background:var(--card-bg); min-width:0; margin-bottom:1rem; }
    .fc-bh { display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:.5rem; padding:.6rem .85rem; border-bottom:1px solid var(--border-color); }
    .fc-bh h2 { font-size:var(--fs-h3); font-weight:700; margin:0; }
    .fc-hint { font-size:var(--fs-xs); color:var(--text-muted); margin:0; }
    .fc-pad { padding:.5rem .85rem; }
    .fc-pad0 { margin:.35rem 0 0; font-size:var(--fs-sm); }
    .fc-link { background:none; border:0; padding:0; color:var(--action); cursor:pointer; font:inherit; text-decoration:underline; }
    .fc-link-on { text-decoration-thickness:2px; background:var(--overlay-selected); border-radius:var(--r-sm); }
    .fc-link:focus-visible { outline:2px solid var(--focus-ring); outline-offset:2px; }
    .fc-tap { min-height:var(--tap-min); }
    @media (pointer: coarse) {
      .fc-link { display:inline-flex; align-items:center; justify-content:center; min-height:var(--tap-min); min-width:var(--tap-min); }
    }
    /* Encabezados al tamaño de la celda (CSU.UI.6), sin selector profundo: el <tr> es de esta plantilla. */
    .fc-thr > th { font-size:var(--fs-xs); line-height:1.25; }
    .fc-th-de { display:block; font-size:var(--fs-micro); font-weight:400; color:var(--text-faint); }
    .fc-sub-celda { display:block; font-size:var(--fs-xs); color:var(--text-muted); }
    /* Sin !important (check:cascada): dentro del bloque, el selector ya le gana al tema de la tabla. */
    .fc-block .ta-r { text-align:right; }
    .num, .fc-mono { font-family:var(--font-mono); font-variant-numeric:tabular-nums; white-space:nowrap; }
    .fc-strong { font-weight:600; }
    .muted { color:var(--text-muted); }
    .fc-empty { display:flex; flex-wrap:wrap; align-items:center; justify-content:center; gap:var(--sp-2); padding:var(--sp-6); color:var(--text-muted); font-size:var(--fs-sm); }
    /* El rastro: la respuesta primero (Q.1), después los cinco pasos. */
    .fc-rastro { padding-bottom:var(--sp-4); }
    .fc-resp { margin:0; padding:.6rem .85rem .2rem; font-size:var(--fs-body); line-height:1.5; color:var(--text-main); }
    .fc-step { padding:.7rem .85rem; border-top:1px solid var(--border-color); }
    .fc-step h3 { display:flex; align-items:center; gap:.45rem; font-size:var(--fs-sm); font-weight:700; margin:0 0 .45rem; }
    .fc-n { display:inline-grid; place-items:center; width:1.3rem; height:1.3rem; border-radius:50%; background:var(--hover-bg); font-size:var(--fs-micro); }
    .fc-row { display:flex; justify-content:space-between; gap:.8rem; font-size:var(--fs-sm); padding:.22rem 0; border-bottom:1px dashed var(--border-color); }
    .fc-row > span:first-child { min-width:0; }
    .fc-tot { font-weight:600; border-bottom:0; }
    .fc-row-cobro { border-bottom:0; padding-bottom:0; }
    .fc-llega { display:flex; flex-direction:column; gap:.1rem; padding:.1rem 0 .4rem 1rem; font-size:var(--fs-xs); color:var(--text-muted); border-bottom:1px dashed var(--border-color); }
    .fc-llega-t { display:flex; align-items:center; gap:.35rem; color:var(--text-main); }
    .fc-llega-t .pi { font-size:var(--fs-nano); }
    .fc-llega-alerta .fc-llega-t { font-weight:600; }
    .fc-via-nota { margin:.1rem 0 .1rem 1rem; font-size:var(--fs-xs); line-height:1.45; color:var(--text-muted); }
    .fc-llega-r { overflow-wrap:anywhere; }
  `],
})
export class FinanzasFacturasContadoComponent implements OnInit {
  readonly apartadoTabs = CORTES_ARQUEOS_TABS;
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly url = `${environment.apiUrl}/finance/cortes-sucursales/facturas`;
  private sub: Subscription | null = null;
  /** La factura que pidió el detalle de un corte (`?factura=<tipo>-<folio>`): se abre una vez. */
  private facturaPedida: string | null = null;

  readonly money = money;
  readonly dmy = dmy;
  readonly plural = plural;
  readonly sinCeros = sinCeros;
  readonly tipoCorto = tipoCorto;
  readonly prefijo = prefijoFactura;
  readonly etiquetaFiltro = etiquetaFiltroFactura;
  /** PrimeNG trata `null` como «sin elegir»: «Todas» lleva un valor propio. */
  readonly TODAS = TODAS;

  readonly mesOpts: { label: string; value: string }[] = (() => {
    const out: { label: string; value: string }[] = [];
    const d = new Date();
    for (let i = 0; i < 12; i++) {
      const x = new Date(d.getFullYear(), d.getMonth() - i, 1);
      out.push({ label: `${MESES[x.getMonth()]} ${x.getFullYear()}`, value: `${x.getFullYear()}-${pad(x.getMonth() + 1)}` });
    }
    return out;
  })();

  readonly mes = signal<string | null>(this.mesOpts[0].value);
  rangeDates: Date[] | null = null;
  readonly sucursal = signal<string | null>(null);
  readonly q = signal('');
  readonly filtro = signal<FiltroFacturas>('todas');
  readonly tipoSel = signal<number | null>(null);
  readonly loading = signal(false);
  readonly err = signal<string | null>(null);
  readonly data = signal<FacturasContadoResponse | null>(null);
  readonly cargadoEn = signal<Date | null>(null);
  readonly sel = signal<FilaFactura | null>(null);
  readonly aviso = signal<string | null>(null);
  readonly exportando = signal(false);

  private readonly buscador = viewChild<ElementRef<HTMLInputElement>>('buscador');

  @HostListener('document:keydown', ['$event'])
  atajoBuscar(e: KeyboardEvent): void {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) return;
    e.preventDefault();
    this.buscador()?.nativeElement.focus();
  }

  /** Todas las facturas de la respuesta, con su corte y lo que se pinta. */
  readonly filas = computed<FilaFactura[]>(() => {
    const d = this.data();
    if (!d) return [];
    const hoy = hoyMx();
    return d.facturas.map((f) => {
      const corte = f.corte ? d.cortes[f.corte] ?? null : null;
      return { llave: `${f.sucursal}|${llaveFactura(f)}`, f, corte, celda: celdaFactura(f, corte, hoy, d.plazo_cobro_dias), aDonde: aDondeFactura(corte) };
    });
  });

  /** El universo de las cifras: el periodo (y el tipo elegido). La búsqueda y «Mostrar» no lo cambian. */
  readonly base = computed<FilaFactura[]>(() => {
    const t = this.tipoSel();
    return t == null ? this.filas() : this.filas().filter((r) => r.f.tipo === t);
  });

  readonly resumen = computed(() => resumenDeFacturas(this.base().map((r) => r.f)));

  readonly visibles = computed<FilaFactura[]>(() => {
    const f = this.filtro();
    const filtradas = this.base().filter((r) => cumpleFiltroFactura(r.f, f));
    return filtrarPorBusqueda(filtradas, consultaDeCortes(this.q()), (r) => camposBuscablesDeFactura(r.f, r.corte));
  });

  readonly montoVisible = computed(() => Math.round(this.visibles().reduce((s, r) => s + r.f.total, 0) * 100) / 100);

  readonly tipoSeleccionado = computed<FacturasContadoTipo | null>(() => {
    const t = this.tipoSel();
    return t == null ? null : this.data()?.tipos.find((x) => x.tipo === t) ?? null;
  });

  readonly opcionesSucursal = computed<{ label: string; value: string }[]>(() => {
    const d = this.data();
    if (!d) return [];
    if (d.alcance.todas) return [{ label: 'Todas las sucursales', value: TODAS }, ...SUCURSALES_POS.map((s) => ({ label: s.nombre, value: s.codigo }))];
    const mias = d.alcance.sucursales;
    return mias.length > 1 ? [{ label: 'Todas tus sucursales', value: TODAS }, ...mias.map((s) => ({ label: s.nombre, value: s.codigo }))] : [];
  });

  readonly opcionesFiltro = computed(() => {
    const r = this.resumen();
    const medida = this.data()?.llegada_medida ?? true;
    return FILTROS_FACTURAS
      .filter((k) => k !== 'no_medido' || r.no_medido.facturas > 0)
      .map((k) => ({ value: k, label: `${etiquetaFiltroFactura(k)} (${r[k].facturas.toLocaleString('es-MX')})`, disabled: !medida && FILTROS_DE_LLEGADA_FACTURA.has(k) }));
  });

  readonly kpis = computed<MetricStripItem[]>(() => {
    const d = this.data();
    if (!d) return [];
    const r = this.resumen();
    const pct = (n: number): string => (r.todas.facturas ? `${((n / r.todas.facturas) * 100).toFixed(1)}%` : '—');
    const noMedido = (label: string): MetricStripItem =>
      ({ label, value: 'No medido', format: 'text', state: 'no_medido', stateNote: 'La llegada de los cortes no se midió en esta consulta', sub: 'no se pudo medir' });
    return [
      // «Facturas», no «Facturas de contado»: el título ya lo dice, y check:unidades lee «contado» como cantidad contada.
      { label: 'Facturas', value: r.todas.facturas, format: 'number', sub: `${money(r.todas.monto)} con impuestos`, drill: 'todas', drillLabel: 'Ver todas las facturas' },
      d.llegada_medida
        ? { label: 'Su corte ya llegó', value: r.llego.facturas, format: 'number', sub: `${money(r.llego.monto)} con impuestos · ${pct(r.llego.facturas)}`, drill: 'llego', drillLabel: 'Ver las facturas cuyo corte ya llegó' }
        : noMedido('Su corte ya llegó'),
      d.llegada_medida
        ? { label: 'Falta captura en Kepler', value: r.espera.facturas, format: 'number', sub: `${money(r.espera.monto)} con impuestos · a su corte, todo o una parte`, drill: 'espera', drillLabel: 'Ver las facturas cuyo corte falta capturar en Kepler' }
        : noMedido('Falta captura en Kepler'),
      { label: 'Con nota de crédito', value: r.con_nota.facturas, format: 'number', sub: r.con_nota.facturas ? `−${money(r.con_nota.notas)} con impuestos` : 'ninguna', drill: 'con_nota', drillLabel: 'Ver las facturas con nota de crédito' },
    ];
  });

  /** Las clases que no tienen cifra arriba, en una línea, cada una abre su lista. */
  readonly resto = computed<{ filtro: FiltroFacturas; texto: string }[]>(() => {
    const r = this.resumen();
    const medida = this.data()?.llegada_medida ?? false;
    const out: { filtro: FiltroFacturas; texto: string }[] = [];
    if (medida && r.por_saber.facturas) out.push({ filtro: 'por_saber', texto: `${plural(r.por_saber.facturas, 'por saber', 'por saber')}` });
    if (medida && r.sin_conciliar.facturas) out.push({ filtro: 'sin_conciliar', texto: `${plural(r.sin_conciliar.facturas, 'sin conciliar', 'sin conciliar')}` });
    if (r.sin_corte.facturas) out.push({ filtro: 'sin_corte', texto: `${plural(r.sin_corte.facturas, 'sin corte', 'sin corte')} en este periodo` });
    if (r.otro_dia.facturas) out.push({ filtro: 'otro_dia', texto: `${plural(r.otro_dia.facturas, 'facturada', 'facturadas')} otro día que su ticket` });
    return out;
  });

  /** El indicador marcado es el del filtro puesto; «Todas» es la vista sin filtro y no se marca (se veía como filtro). */
  readonly drillActivo = computed<string | null>(() => (['llego', 'espera', 'con_nota'] as const).find((k) => k === this.filtro()) ?? null);

  readonly vacioHint = computed(() => {
    const d = this.data();
    if (!d) return null;
    return d.periodo.from < '2026-10-01' ? 'El corte de caja POS en Kepler arrancó el 01/10/2026; antes de esa fecha casi no hay facturas ligadas a un corte.' : 'Kepler no tiene facturas TK Contado ni Cont No Fiscal en este periodo.';
  });

  ngOnInit(): void {
    const qp = this.route?.snapshot.queryParamMap;
    const m = qp?.get('month');
    if (m && /^\d{4}-(0[1-9]|1[0-2])$/.test(m)) this.mes.set(m);
    const s = qp?.get('sucursal');
    if (s && /^\d{2}$/.test(s)) this.sucursal.set(s);
    this.facturaPedida = qp?.get('factura') || null;
    this.reload();
  }

  pickMes(v: string | null): void {
    if (!v) return;
    this.mes.set(v);
    this.rangeDates = null;
    this.reload();
  }

  onRange(): void {
    const [a, b] = this.rangeDates || [];
    if (!a || !b) return; // rango a medio elegir: todavía no se consulta
    this.mes.set(null);
    this.reload();
  }

  pickSucursal(v: string | null): void {
    this.sucursal.set(!v || v === TODAS ? null : v);
    this.reload();
  }

  /** `deCifra` = la abrió una cifra: se quita la búsqueda para que la lista llegue a su número (CSU.UI.2). */
  ponerFiltro(f: FiltroFacturas, deCifra: boolean): void {
    this.filtro.set(f);
    if (deCifra) this.q.set('');
  }

  ponerTipo(t: number | null): void {
    this.tipoSel.set(this.tipoSel() === t ? null : t);
  }

  limpiar(): void {
    this.filtro.set('todas');
    this.q.set('');
  }

  abrir(r: FilaFactura | null): void {
    if (r) this.sel.set(r);
  }

  reload(): void {
    this.sub?.unsubscribe();
    this.loading.set(true);
    this.err.set(null);
    const p = new URLSearchParams();
    const [a, b] = this.rangeDates || [];
    if (!this.mes() && a && b) { p.set('from', iso(a)); p.set('to', iso(b)); } else if (this.mes()) p.set('month', this.mes() as string);
    if (this.sucursal()) p.set('sucursal', this.sucursal() as string);
    this.sub = this.http.get<FacturasContadoResponse>(`${this.url}?${p.toString()}`).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => {
        this.data.set(d);
        this.cargadoEn.set(new Date());
        // Sin la llegada medida, un filtro de llegada daría una lista vacía que se lee como «ninguna»: se quita.
        if (!d.llegada_medida && FILTROS_DE_LLEGADA_FACTURA.has(this.filtro())) this.filtro.set('todas');
        if (this.tipoSel() != null && !d.tipos.some((t) => t.tipo === this.tipoSel())) this.tipoSel.set(null);
        const abierta = this.sel();
        this.sel.set(abierta ? this.filas().find((r) => r.llave === abierta.llave) ?? null : null);
        this.aviso.set(null);
        if (this.facturaPedida) {
          const k = this.facturaPedida;
          this.facturaPedida = null;
          const r = this.filas().find((x) => llaveFactura(x.f) === k && (!d.sucursal || x.f.sucursal === d.sucursal));
          if (r) this.sel.set(r);
          else this.aviso.set(`La factura ${k.replace(/^\d+-/, '')} no está entre las facturas de este periodo.`);
        }
        this.loading.set(false);
      },
      error: (e: { status?: number }) => {
        this.loading.set(false);
        this.err.set(e?.status === 403 ? 'Esa sucursal no está en tu alcance.' : 'No se pudieron cargar las facturas de contado.');
      },
    });
  }

  nombreTipo(t: number): string {
    const x = this.data()?.tipos.find((y) => y.tipo === t);
    return x?.tipo_nombre ?? `Tipo ${t}`;
  }

  respuesta(r: FilaFactura): string { return respuestaDelRastro(r.f, r.corte); }
  llegada(b: CorteCobro): { titulo: string; alerta: boolean } { return llegadaDelCobro(b); }
  ligaCorte(c: FacturaCorte): Record<string, string> { return ligaAlCorte(c); }
  /** `[CSU.34]` Las notas de un depósito del corte (CSU.UI.15), con los otros cortes de la respuesta a los que fue el resto. */
  notasDeposito(c: FacturaCorte, b: CorteCobro): NotaDeposito[] {
    return notasDelDeposito(b, otrosCortesDelDeposito(Object.values(this.data()?.cortes ?? {}), c, b));
  }
  ligaOtroCorte(c: FacturaCorte, o: OtroCorteDelDeposito): Record<string, string> { return ligaAlCorte({ clave: o.clave, fecha: o.fecha, sucursal: c.sucursal }); }
  ligado(r: { ligado_en: string | null }): string | null { return ligadoPorBancos(r); }
  aplicado(c: FacturaCorte): number { return Math.round(c.cobros.reduce((t, b) => t + b.monto, 0) * 100) / 100; }
  diasAFactura(f: FacturaContado): number { return f.ticket ? diasEntre(f.ticket.fecha, f.fecha) : 0; }

  sinCorteTexto(f: FacturaContado): string {
    switch (f.sin_corte) {
      case 'sin_ticket': return 'Sin el ticket no se puede saber de qué turno es.';
      case 'antes_del_corte_pos': return 'El ticket es de antes del 1-oct-2026: Kepler todavía no hacía corte de caja POS.';
      case 'otro_periodo': return 'El ticket es de fuera de este periodo: su corte se ve en el periodo del ticket.';
      case 'ambiguo': return 'Dos cortes casan con su turno: no se elige uno.';
      default: return 'No hay corte de caja de ese turno.';
    }
  }

  /** El Excel lleva lo que se ve: el filtro, el tipo y la búsqueda puestos. */
  async exportar(): Promise<void> {
    const d = this.data();
    if (!d) return;
    this.exportando.set(true);
    try {
      const filas = this.visibles();
      const quien = d.sucursal ? SUCURSALES_POS.find((s) => s.codigo === d.sucursal)?.nombre ?? d.sucursal : 'todas las sucursales';
      const filtro = [this.filtro() !== 'todas' ? etiquetaFiltroFactura(this.filtro()) : '', this.tipoSel() != null ? this.nombreTipo(this.tipoSel() as number) : '', this.q().trim() ? `búsqueda «${this.q().trim()}»` : '']
        .filter(Boolean).join(' · ');
      await exportXlsx(`Facturas de contado ${d.periodo.from} a ${d.periodo.to}`, [{
        name: 'Facturas de contado',
        subtitle: `${d.periodo.from} a ${d.periodo.to} · ${quien} · ${filas.length} de ${this.base().length} facturas${filtro ? ` · ${filtro}` : ''}`,
        rows: filas,
        cols: [
          { header: 'Sucursal', get: (r: FilaFactura) => r.f.sucursal, width: 9 },
          { header: 'Tipo', get: (r: FilaFactura) => tipoCorto(r.f), width: 16 },
          { header: 'Factura', get: (r: FilaFactura) => `${prefijoFactura(r.f.tipo)}-${r.f.folio}`, width: 16 },
          { header: 'Fecha', get: (r: FilaFactura) => r.f.fecha, type: 'date', width: 11 },
          { header: 'Cliente', get: (r: FilaFactura) => r.f.cliente ?? '', width: 28 },
          { header: 'Monto con impuestos', get: (r: FilaFactura) => r.f.total, type: 'money', total: true },
          { header: 'Notas de crédito con impuestos', get: (r: FilaFactura) => r.f.notas_total, type: 'money', total: true },
          { header: 'Neto con impuestos', get: (r: FilaFactura) => r.f.neto, type: 'money', total: true },
          { header: 'Ticket', get: (r: FilaFactura) => (r.f.ticket ? `${r.f.ticket.caja}-${sinCeros(r.f.ticket.folio)}` : ''), width: 11 },
          { header: 'Fecha del ticket', get: (r: FilaFactura) => r.f.ticket?.fecha ?? null, type: 'date', width: 11 },
          { header: 'Corte', get: (r: FilaFactura) => r.corte ? `${r.corte.documento} · ${r.corte.referencia}` : '', width: 26 },
          { header: 'Cuentas del corte (Kepler)', get: (r: FilaFactura) => (r.corte ? cuentasDelCorte(r.corte).join(', ') : ''), width: 28 },
          { header: '¿Llegó?', get: (r: FilaFactura) => r.celda.label, width: 30 },
        ],
      }]);
    } finally {
      this.exportando.set(false);
    }
  }
}
