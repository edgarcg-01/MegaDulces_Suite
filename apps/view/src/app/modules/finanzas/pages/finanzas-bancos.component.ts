import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, OnInit, ViewChild, computed, effect, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';

import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { MenuModule } from 'primeng/menu';
import { TableModule } from 'primeng/table';
import { ToastModule } from 'primeng/toast';
import { SelectModule } from 'primeng/select';
import { CheckboxModule } from 'primeng/checkbox';
import { InputNumberModule } from 'primeng/inputnumber';
import { InputTextModule } from 'primeng/inputtext';
import { IconFieldModule } from 'primeng/iconfield';
import { InputIconModule } from 'primeng/inputicon';
import { ConfirmationService, MenuItem, MessageService } from 'primeng/api';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { Permission } from '../../../core/constants/permissions';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { ContextHelpComponent } from '../../../shared/context-help/context-help.component';
import { ArchivosDelBanco, BankService, BankAccount, MovementCategory, BankStatement, BankMovement, DescargaEnMovimientos, Concentrado, Reconciliation, Differences, Balances, Diagnostico, KeplerAccount, ContpaqiBankAccount, FactorajeCompare, ThreeWay, SheetSyncConfig, ImportResult, SheetSyncRunResult, PropuestaComisiones, ResultadoGeneracionComisiones, ResultadoTerminarFinanzas } from '../bank.service';
import { BancosSocketService, BancosEvent, FinanceJobEvent, JobAccepted } from '../bancos-socket.service';
import { FinanceJobsClient } from '../finance-jobs.client';
import { AuthService } from '../../../core/services/auth.service';
import {
  BankView as View, WORK_VIEWS, VIEW_GRUPOS, numeroDePestana, type NumeroDePestana, periodoDelArchivo,
  GROUP_LABELS, GROUP_ORDER,
} from './bancos/bancos-shared';
import { BancosConcentradoComponent } from './bancos/bancos-concentrado.component';
import { BancosConciliacionComponent } from './bancos/bancos-conciliacion.component';
import { BancosCuentasComponent } from './bancos/bancos-cuentas.component';
import { BancosIngresosComponent } from './bancos/bancos-ingresos.component';
import { BancosEstadoBancoComponent } from './bancos/bancos-estado-banco.component';
import { BancosDescargasAvisoComponent } from '../components/bancos-descargas-aviso.component';
import { BancosCierreComponent } from './bancos/bancos-cierre.component';
import { BancosMovimientosComponent } from './bancos/bancos-movimientos.component';
import { BancosAdminComponent } from './bancos/bancos-admin.component';
import { BancosFactorajeComponent } from './bancos/bancos-factoraje.component';
import { BancosThreeWayComponent } from './bancos/bancos-three-way.component';
import { BancosComisionesComponent } from './bancos/bancos-comisiones.component';
// `[CB.62.11b]` Cuántos aceptó la corrida en seco: la regla vive en el archivo puro, con sus pruebas.
import { cuantosSeTerminan } from './bancos/bancos-comisiones';
import { BancosTraspasosComponent } from './bancos/bancos-traspasos.component';
import { BancosTerminalComponent } from './bancos/bancos-terminal.component';
import { rangoDelPeriodo, trabajoDeLaPestana } from './bancos/bancos-terminal';
import { CobrosTerminalKeplerApi } from '../cobros-terminal-kepler.service';
import { BANCOS_STYLES } from './bancos/bancos.styles';
import { FINANZAS_SHARED_STYLES } from './finanzas-shared.styles';
import { PageTabsComponent } from '../../../shared/components/page-tabs/page-tabs.component';
import { BANCOS_CONCILIACION_TABS } from '../bancos-conciliacion-tabs';

/**
 * `[CB.60]` Una hoja del libro con formato de banco cuyo nombre no es el de ninguna cuenta NO entra
 * (el servidor la marca «cuenta no registrada — omitido»): se dice con su nombre, no se calla. Así se
 * perdió «BB 366» (la cuenta es BB 3660) de septiembre a noviembre de 2026 sin que nadie lo viera.
 */
export function avisoHojasSinCuenta(res: Pick<ImportResult, 'accounts'>): { summary: string; detail: string } | null {
  const hojas = (res.accounts ?? []).filter((a) => /cuenta no registrada/i.test(a.note ?? '')).map((a) => `«${a.sheet}»`);
  if (!hojas.length) return null;
  return {
    summary: hojas.length === 1 ? '1 hoja del libro no entró' : `${hojas.length} hojas del libro no entraron`,
    detail: `${hojas.join(', ')}: su nombre no es el de ninguna cuenta. Renombra la hoja como se llama la cuenta en Bancos › Cuentas (p. ej. «BB 3660») y vuelve a subir el libro.`,
  };
}

/**
 * `[CB.60b]` En una cuenta que ya usa el banco, los renglones del libro desde esa fecha NO entran (los trae la
 * descarga): el servidor lo anota en la hoja y aquí se dice, para que nadie los busque en Movimientos como perdidos.
 */
export function avisoCuentasDelBanco(res: Pick<ImportResult, 'accounts'>): { summary: string; detail: string } | null {
  const cuentas = (res.accounts ?? []).map((a) => ({ hoja: a.sheet, m: /usa el banco desde (\d{4})-(\d{2})-(\d{2}): (\d+)/.exec(a.note ?? '') }))
    .filter((x) => x.m).map((x) => `«${x.hoja}» desde el ${x.m![3]}/${x.m![2]}: ${x.m![4]} renglón(es)`);
  if (!cuentas.length) return null;
  return {
    summary: cuentas.length === 1 ? '1 cuenta ya usa el banco' : `${cuentas.length} cuentas ya usan el banco`,
    detail: `${cuentas.join('; ')} del libro no entraron: esos movimientos los trae la descarga del banco.`,
  };
}

/**
 * `[CB.76]` Un renglón del libro con una fecha que no es del periodo (a más de 10 días del mes) NO entra: el servidor lo
 * cuenta por hoja (`fuera_del_periodo`) y aquí se dice, con la hoja, para que se corrija en el libro y no se pierda.
 * Así entraron 2027-08-06 en agosto y el 01-ene en octubre.
 */
export function avisoFechasFueraDelPeriodo(res: Pick<ImportResult, 'accounts' | 'period'>): { summary: string; detail: string } | null {
  const hojas = (res.accounts ?? []).filter((a) => (a.fuera_del_periodo ?? 0) > 0);
  if (!hojas.length) return null;
  const n = hojas.reduce((t, a) => t + (a.fuera_del_periodo ?? 0), 0);
  return {
    summary: n === 1 ? '1 renglón con fecha fuera del periodo no entró' : `${n} renglones con fecha fuera del periodo no entraron`,
    detail: `${hojas.map((a) => `«${a.sheet}» ${a.fuera_del_periodo}`).join(', ')}: su fecha no es de ${res.period}. Corrige la fecha en el libro y vuelve a subirlo.`,
  };
}

/**
 * CB.3 — Conciliación bancaria (ADR-033). Reemplaza el workbook Excel: tablero
 * CONCENTRADO (pivote cuenta × grupo), grid de movimientos con reclasificación
 * inline, y lista de cuentas. Surface Operations (denso, quiet-luxury, dark-first).
 */
@Component({
  selector: 'app-finanzas-bancos',
  standalone: true,
  imports: [DatePipe, FormsModule, ButtonModule, MenuModule, TableModule, ToastModule, SelectModule, CheckboxModule, InputNumberModule, InputTextModule, IconFieldModule, InputIconModule, LoadStateComponent, FreshnessPillComponent, ContextHelpComponent, BancosConcentradoComponent, BancosConciliacionComponent, BancosCuentasComponent, BancosIngresosComponent, BancosEstadoBancoComponent, BancosDescargasAvisoComponent, BancosCierreComponent, BancosMovimientosComponent, BancosAdminComponent, BancosFactorajeComponent, BancosThreeWayComponent, BancosComisionesComponent, BancosTraspasosComponent, BancosTerminalComponent, PageTabsComponent, SidePeekComponent, DecimalPipe, ConfirmDialogModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [MessageService, ConfirmationService],
  template: `
    <div class="surf-page in fb-page">
      <p-toast></p-toast>
      <!-- [CB.77] Subir el libro BORRA lo del periodo que no venga en el archivo: se confirma, con el foco en Cancelar. -->
      <p-confirmdialog key="subir-libro" defaultFocus="reject" [style]="{ width: 'min(34rem, 92vw)' }" />

      <header class="surf-page-head fb-head">
        <div class="surf-page-head-text">
          <div class="fb-title-row"><h1>Bancos</h1><app-context-help topic="bancos" /></div>
          <p class="surf-page-sub">Conciliación bancaria: el estado de cuenta, clasificado y contra Kepler.</p>
        </div>
        <div class="fb-head-actions">
          <label class="fb-period">
            <span>Periodo</span>
            <p-select [options]="periods()" [ngModel]="period()" (ngModelChange)="setPeriod($event)"
                      appendTo="body" styleClass="fb-sel sel-liquid" [style]="{ minWidth: '8rem' }" ariaLabel="Periodo"></p-select>
          </label>
          <app-freshness-pill measures="data" [since]="lastImported()" label="libro importado" />
          @if (wsConnected()) { <span class="fb-live" title="Actualización en vivo activa: el tablero se refresca solo"><i class="pi pi-circle-fill" aria-hidden="true"></i> En vivo</span> }
        </div>
      </header>
      <!-- Fuera de las vistas: el Cierre también lo abre («cuenta sin cargar»). -->
      <input #fileInput type="file" accept=".xlsx" hidden (change)="onFile($event)">

      <app-page-tabs [tabs]="apartadoTabs" />

      <!-- [CB.59] Una barra por proceso: cada vista lleva su número; lo ocasional, en «Más». -->
      <nav class="fb-viewseg fb-nav" role="radiogroup" aria-label="Vistas de Bancos">
        @for (g of VIEW_GRUPOS; track g.key) {
          @if (g.key === 'mas') {
            <span class="fb-nav-sep" aria-hidden="true"></span>
            <button type="button" class="fb-nav-mas" [class.active]="vistaEnMas()" aria-haspopup="menu"
                    [attr.aria-label]="'Más vistas' + (vistaEnMas() ? ': ' + etiquetaVista() : '')" (click)="menuMas.toggle($event)">
              @if (vistaEnMas()) { <i [class]="iconoVista()" aria-hidden="true"></i> {{ etiquetaVista() }} } @else { Más }
              <i class="pi pi-chevron-down fb-nav-chev" aria-hidden="true"></i></button>
          } @else {
            @if (g.label) { <span class="fb-nav-sep" aria-hidden="true"></span><span class="fb-nav-grupo" aria-hidden="true">{{ g.label }}</span> }
            @for (v of vistasDe(g.key); track v.key) {
              <button role="radio" [attr.aria-checked]="view()===v.key" [class.active]="view()===v.key" (click)="goView(v.key)"
                      [attr.aria-label]="v.label + (cuentaDe(v.key)?.aria ? ': ' + cuentaDe(v.key)!.aria : '')">
                <i [class]="v.icon" aria-hidden="true"></i> {{ v.label }}
                @if (v.key === 'cierre') {
                  @if (diagnostico() && !diagnostico()!.cuadra) { <span class="fb-seg-count">{{ diagnostico()!.items.length }}</span> }
                } @else if (cuentaDe(v.key); as c) {
                  <span class="fb-nav-n" [class.fb-nav-n--aviso]="c.aviso">{{ c.texto }}</span>
                }
              </button>
            }
          }
        }
        <button role="radio" class="fb-seg-config" [attr.aria-checked]="view()==='admin'" [class.active]="view()==='admin'"
                (click)="openAdmin()" aria-label="Configuración: catálogo Kepler y cuentas de banco" title="Configuración: catálogo Kepler y cuentas de banco"><i class="pi pi-cog" aria-hidden="true"></i></button>
      </nav>
      <p-menu #menuMas [model]="menuMasItems()" [popup]="true" appendTo="body" />

      @if (loading()) {
        <div class="fb-skeleton" aria-busy="true">
          @for (i of [1,2,3,4,5,6]; track i) { <div class="fb-skel-row"></div> }
        </div>
      } @else {

      <!-- ── CIERRE (home): veredicto + resumen del dinero + qué falta (accionable) ── -->
      @if (view() === 'cierre') {
        @if (diagError()) {
          <app-load-state [error]="diagError()" (retry)="setPeriod(period())"></app-load-state>
        } @else if (diagCargando()) {
          <!-- [CB.68] El Cierre espera al diagnóstico (~1 s), no al concentrado: sin esto pintaba «Sin datos» mientras cargaba. -->
          <div class="fb-skeleton" aria-busy="true" aria-label="Cargando el cierre del periodo">
            @for (i of [1,2,3,4,5,6]; track i) { <div class="fb-skel-row"></div> }
          </div>
        } @else {
          <!-- [CB.59] Lo primero del cierre: si falta la descarga del banco de alguna cuenta. -->
          <bancos-descargas-aviso [cuentas]="descargas()?.cuentas ?? null" [error]="descargasError()" (irA)="goView('estados')" />
          <bancos-cierre [diagnostico]="diagnostico()" [concentrado]="concentrado()" [balances]="balances()"
            [period]="period()" (itemAction)="itemAction($event)" />
        }
      }

      <!-- ── CONCENTRADO ── -->
      @if (view() === 'concentrado') {
        @if (concError()) {
          <app-load-state [error]="concError()" (retry)="setPeriod(period())"></app-load-state>
        } @else {
          @if (balError()) { <app-load-state [error]="balError()" (retry)="setPeriod(period())"></app-load-state> }
          @if (concentrado(); as c) {
            <bancos-concentrado [concentrado]="c" [balances]="balances()" [accountOpts]="accountOpts()" [period]="period()" />
          } @else {
            <div class="surf-empty"><i class="pi pi-inbox"></i><p>Sin estados de cuenta para {{ period() }}.</p></div>
          }
        }
      }


      <!-- ── CONCILIACIÓN banco ↔ Kepler (answer-first: veredicto → sin conciliar → evidencia) ── -->
      @if (view() === 'conciliacion') {
        @if (reconError()) {
          <app-load-state [error]="reconError()" (retry)="setPeriod(period())"></app-load-state>
        } @else {
          <!-- [CB.79] Sin botones: la conciliación corre sola por aviso (y pone al día los periodos atrasados). -->
          <bancos-conciliacion [reconciliation]="reconciliation()" [differences]="differences()" [period]="period()"
            [reconEstado]="reconEstadoVista()" />
        }
      }


      <!-- ── vs ContPAQi: banco (Excel) contra los LIBROS reales de contabilidad ── -->
      @if (view() === 'contpaqi') {
        @if (cpqError()) {
          <app-load-state [error]="cpqError()" (retry)="loadFactoraje()"></app-load-state>
        } @else if (cpqLoading()) {
          <div class="fb-skeleton" aria-busy="true">@for (i of [1,2,3,4,5,6]; track i) { <div class="fb-skel-row"></div> }</div>
        } @else {
          <!-- [CB.78] Sólo factoraje: banco ↔ ContPAQi vive en Cuadre 3 vías y el enlace en Configuración. -->
          <bancos-factoraje [factoraje]="factorajeCompare()" [period]="period()" [error]="cpqError()" (reintentar)="loadFactoraje()" />
        }
      }

      <!-- ── CUADRE 3 VÍAS: Workbook ↔ Kepler 102 ↔ ContPAQi ── -->
      @if (view() === 'cuadre') {
        @if (twError()) {
          <app-load-state [error]="twError()" (retry)="loadThreeWay()"></app-load-state>
        } @else if (twLoading()) {
          <div class="fb-skeleton" aria-busy="true">@for (i of [1,2,3,4]; track i) { <div class="fb-skel-row"></div> }</div>
        } @else {
          <bancos-three-way [data]="threeWay()" [period]="period()" [foco]="focoCuadre()" />
        }
      }

      <!-- ── COMISIONES: las comisiones de la terminal que faltan en Kepler (CB.62, sólo lee) ── -->
      @if (view() === 'comisiones') {
        <bancos-comisiones [data]="comisiones()" [loading]="comLoading()" [error]="comError()" (reintentar)="cargarComisiones()"
                           [generando]="comGenerando()" [resultado]="comResultado()" (generar)="confirmarGenerarComisiones()"
                           (verEnElLibro)="abrirMovimientos({ movIds: $event.ids, desde: $event.desde })"
                           (verEnCuadre)="abrirEnCuadre($event)"
                           [terminando]="comTerminando()" [resultadoFinanzas]="comFinanzas()"
                           (terminarFinanzas)="terminarGastosDeFinanzas($event)" />
      }

      <!-- ── TRASPASOS: entre cuentas propias; la Suite los escribe solos en Kepler (CB.97). Carga sus propios datos. ── -->
      @if (view() === 'traspasos') {
        <bancos-traspasos [periodo]="period()" (irAEstados)="goView('estados')" />
      }

      <!-- ── COBROS DE TARJETA: el cobro de la venta con tarjeta de cada tienda; la Suite lo escribe solo en Kepler (CB.104). ── -->
      @if (view() === 'terminal') {
        <bancos-terminal [periodo]="period()" />
      }


      <!-- ── CUENTAS: cuadre de saldos por cuenta (clic → sus movimientos) ── -->
      <!-- ── ESTADOS DE CUENTA: la descarga del banco, la que reemplaza al libro (CB.59) ── -->
      @if (view() === 'estados') {
        <bancos-estado-banco (guardado)="cargarDescargas(); cargarComisiones(); softRefresh()" (verMovimientos)="verMovimientosDeCuenta($event)" />
        <!-- [BFU.5.1] El libro CUENTAS ya no se carga (Edgar, 2026-11-19): sus botones (subir y sincronizar) se fueron; el servidor lo niega. -->
      }

      <!-- [BFU.4.5.13] Ingresos y egresos: de dónde viene y a dónde va cada peso (antes, arriba de Cuentas). -->
      @if (view() === 'ingresos') {
        <bancos-ingresos [diagnostico]="diagnostico()" [balances]="balances()" [period]="period()"
          [cargando]="diagCargando()" [error]="diagError()" (reintentar)="setPeriod(period())"
          (openGrupo)="abrirMovimientos($event)" (verTodos)="abrirMovimientos({})" (verSinClasificar)="abrirMovimientos({ uncat: true })"
          (irACuentas)="goView('cuentas')" />
      }

      @if (view() === 'cuentas') {
        <!-- [CB.64] Los movimientos se abren en una ventana: de una cuenta (clic en su fila), de todas, o los sin clasificar. -->
        <div class="fb-cuentas-acc">
          <button pButton type="button" class="p-button-sm p-button-outlined" (click)="abrirMovimientos({})">
            <span class="p-button-icon p-button-icon-left pi pi-list" aria-hidden="true"></span><span class="p-button-label">Ver todos los movimientos</span></button>
          @if (diagnostico()?.sin_clasificar_n; as n) {
            <button pButton type="button" class="p-button-sm p-button-text" (click)="abrirMovimientos({ uncat: true })">
              <span class="p-button-label">{{ n | number }} sin clasificar</span></button>
          }
        </div>
        <!-- [CB.77] Sin esto, un error de saldos caía a «sin saldos para verificar el cuadre»: un error leído como estado. -->
        @if (balError()) {
          <app-load-state [error]="balError()" (retry)="setPeriod(period())"></app-load-state>
        } @else {
          <bancos-cuentas [balances]="balances()" [statements]="statements()" [diagnostico]="diagnostico()"
            [period]="period()" (openAccount)="verCuentaMovs($event)" (irAEstados)="goView('estados')"
            (irAIngresos)="goView('ingresos')" />
        }
      }

      <!-- ── ADMIN: catálogo real Kepler (read-only) + setup de cuentas de banco ── -->
      @if (view() === 'admin') {
        <bancos-admin [keplerAccounts]="keplerAccounts()" [accounts]="accounts()"
          [kaSearch]="kaSearch()" [addingAcct]="addingAcct()" [soloLectura]="!puedeGestionar()"
          (search)="onKaSearch($event)" (patchAccount)="patchAccount($event.a, $event.patch)"
          [cpqAccounts]="cpqAccounts()" [linking]="cpqLinking()" (link)="linkContpaqi()" (manualLink)="manualLinkContpaqi($event)"
          (addAccount)="addAccount($event)" />
      }
      }

      <!-- [CB.64] MOVIMIENTOS: una ventana encima de la vista donde se pidió; cerrarla regresa a donde estabas. -->
      <app-side-peek mode="window" [width]="1240" [open]="movAbierta()" (openChange)="$event || cerrarMovimientos()"
                     [title]="tituloMovimientos()" [subtitle]="subtituloMovimientos()">
        @if (movAbierta()) {
          @if (movError()) {
            <app-load-state [error]="movError()" (retry)="reloadMovements()"></app-load-state>
          } @else if (movCargando() && !movements().length) {
            <div class="fb-skeleton" aria-busy="true">@for (i of [1,2,3,4,5,6]; track i) { <div class="fb-skel-row"></div> }</div>
          } @else {
            <!-- [BFU.4.5.6] Con área o «por ligar», la barra de la descarga contaría el periodo entero, no el área: se quita.
                 [BFU.4.5.12] Igual con entradas/salidas, origen o sucursal. -->
            <bancos-movimientos [movements]="movements()" [movTotal]="movTotal()" [descarga]="filtroDeGrupo() ? null : movDescarga()" [fDescarga]="fDescarga()"
              [accountOpts]="accountOpts()" [groupOpts]="groupOpts()" [reconOpts]="reconOpts"
              [fAccount]="fAccount()" [fGroup]="fGroup()" [fRecon]="fRecon()" [fUncat]="fUncat()" [fSearch]="fSearch()"
              [grupoOpts]="grupoOpts()" [fGrupo]="fGrupo()" [fPorLigar]="fPorLigar()"
              (filter)="onMovFilter($event)" (searchChange)="onSearch($event)" (categorizado)="softRefresh()" />
          }
        }
      </app-side-peek>
    </div>
  `,
  styles: [BANCOS_STYLES, FINANZAS_SHARED_STYLES, `
    .fb-head-actions { display: flex; align-items: center; gap: var(--sp-3); }
    .fb-cuentas-acc { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2); margin-bottom: var(--sp-2); }
    .fb-period { display: flex; align-items: center; gap: var(--sp-2); font-size: var(--fs-xs); color: var(--text-muted); }

    :host ::ng-deep .fb-sel.p-select { font-size: var(--fs-sm); }
    :host ::ng-deep .fb-sel .p-select-label { padding: var(--sp-1) var(--sp-2); }
    :host ::ng-deep .fb-search .p-inputtext { width: 100%; font-size: var(--fs-sm); }

    .fb-title-row { display: inline-flex; align-items: center; gap: var(--sp-1); }

    /* [CB.59] Una barra por proceso. Los rótulos de grupo son micro y atenuados: ordenan sin competir. */
    .fb-nav { align-items: center; }
    .fb-nav-sep { flex: none; width: 1px; align-self: stretch; margin: var(--sp-1) var(--sp-1); background: var(--border-color); }
    .fb-nav-grupo { flex: none; font-size: var(--fs-micro); font-weight: var(--fw-medium, 500); text-transform: uppercase; letter-spacing: .05em; color: var(--text-muted); padding: 0 var(--sp-1); white-space: nowrap; }
    .fb-nav-n { font-size: var(--fs-xs); font-variant-numeric: tabular-nums; color: var(--text-muted); font-weight: 500; }
    .fb-nav-n--aviso { color: var(--warn-soft-fg); }
    .fb-nav-chev { font-size: .7rem; }
    .fb-live { display: inline-flex; align-items: center; gap: var(--sp-1); font-size: var(--fs-xs); color: var(--text-muted); }
    .fb-live i { color: var(--ok-fg); font-size: .5rem; animation: fb-live-pulse 2s ease-in-out infinite; }
    @media (prefers-reduced-motion: reduce) { .fb-live i { animation: none; } }
    @keyframes fb-live-pulse { 0%, 100% { opacity: 1; } 50% { opacity: .35; } }

    .fb-cat-chip { display: inline-block; font-size: var(--fs-xs); color: var(--text-muted); }

    :host ::ng-deep .fb-pin.p-inputtext { width: 100%; font-size: var(--fs-xs); padding: 2px var(--sp-2); }

    .fb-colored > td { background: color-mix(in srgb, var(--g, transparent) 8%, transparent); }
    /* [UIM.5] Se retiro .fb-legend-item.active: la leyenda vive en el HIJO
       (bancos-movimientos), y con encapsulacion emulada el estilo del padre no la alcanza.
       Ademas usaba var(--g), que el hijo inyecta con [style.--g]: aca nunca existio.
       Regla muerta por partida doble; el hijo ya tiene la suya. */
    .fb-bal-badge.warn { color: var(--warn-fg); background: color-mix(in srgb, var(--warn-fg) 12%, transparent); }
    .fb-match-rate.warn { color: var(--warn-fg); }
    .fb-adminseg button.active { color: var(--action); border-color: var(--action); background: color-mix(in srgb, var(--action) 8%, transparent); }
  `],
})
export class FinanzasBancosComponent implements OnInit {
  /** [NAV.7] La barra del apartado «Bancos y conciliación» del sidebar de Finanzas: la pintan todas sus páginas. */
  readonly apartadoTabs = BANCOS_CONCILIACION_TABS;
  private readonly api = inject(BankService);
  private readonly toast = inject(MessageService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly sock = inject(BancosSocketService);
  private readonly auth = inject(AuthService);
  private readonly cobrosTerminal = inject(CobrosTerminalKeplerApi);
  /** [CB.104] Lo que pide trabajo en Cobros de tarjeta (el número de su pestaña); `null` = no medido o cargando. */
  readonly terminalTrabajo = signal<{ dobles: number; atender: number } | null>(null);

  /** WS en vivo: verde cuando el socket `/bancos` está conectado. */
  readonly wsConnected = computed(() => this.sock.connected());
  private wsTimer: any = null;

  readonly GROUP_ORDER = GROUP_ORDER;
  readonly WORK_VIEWS = WORK_VIEWS;
  readonly VIEW_GRUPOS = VIEW_GRUPOS;
  vistasDe(g: string) { return WORK_VIEWS.filter((v) => v.grupo === g); }
  readonly vistaEnMas = computed(() => WORK_VIEWS.some((v) => v.grupo === 'mas' && v.key === this.view()));
  readonly etiquetaVista = computed(() => WORK_VIEWS.find((v) => v.key === this.view())?.label ?? '');
  readonly iconoVista = computed(() => WORK_VIEWS.find((v) => v.key === this.view())?.icon ?? '');
  readonly menuMasItems = computed<MenuItem[]>(() => WORK_VIEWS.filter((v) => v.grupo === 'mas')
    .map((v) => ({ label: v.label, icon: v.icon, command: () => this.goView(v.key) })));

  /** [CB.59] La descarga del banco por cuenta: la leen la pestaña «Estados de cuenta» y el aviso del Cierre. */
  readonly descargas = signal<ArchivosDelBanco | null>(null);
  readonly descargasError = signal(false);
  cargarDescargas(): void {
    this.api.archivosDelBanco().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => { this.descargas.set(d); this.descargasError.set(false); },
      error: () => this.descargasError.set(true),
    });
  }
  /**
   * [CB.62] Las comisiones de la terminal que faltan en Kepler. Se cargan al abrir Bancos (la pestaña lleva su
   * número) y otra vez al subir una descarga; no dependen del periodo (son los últimos 14 días de la descarga).
   */
  readonly comisiones = signal<PropuestaComisiones | null>(null);
  readonly comLoading = signal(false);
  readonly comError = signal<string | null>(null);
  cargarComisiones(): void {
    this.comLoading.set(true);
    this.comError.set(null);
    this.api.comisionesKepler().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (c) => { this.comisiones.set(c); this.comLoading.set(false); },
      error: () => { this.comError.set('No se pudieron leer las comisiones de la descarga del banco.'); this.comLoading.set(false); },
    });
  }

  /**
   * `[CB.62.4]` **Generar las comisiones en Kepler.** Escribe en el ERP, así que se confirma antes y el botón
   * queda apagado desde el primer clic (`comGenerando`), no al volver la respuesta: el doble clic del pánico no
   * puede escribir dos veces.
   *
   * ⛔ No se le manda al servidor QUÉ escribir, sólo se le pide que genere: él vuelve a leer la propuesta y a
   * correr sus candados. Lo que tiene la pantalla puede llevar minutos, y en ese rato Finanzas pudo capturar el día.
   */
  readonly comGenerando = signal(false);
  readonly comResultado = signal<ResultadoGeneracionComisiones | null>(null);
  /** [CB.62.11b] Terminar los gastos que capturó Finanzas: su propio estado, separado del de generar. */
  readonly comTerminando = signal(false);
  readonly comFinanzas = signal<ResultadoTerminarFinanzas | null>(null);

  confirmarGenerarComisiones(): void {
    const d = this.comisiones();
    const n = d?.dias.filter((x) => x.estado === 'lista').length ?? 0;
    if (!n || this.comGenerando()) return;
    this.confirm.confirm({
      key: 'subir-libro',
      header: `Generar ${n} ${n === 1 ? 'día' : 'días'} de comisiones en Kepler`,
      message: `Se capturan en Kepler, por cada día de venta, su solicitud, su gasto y un pago por cada cargo del banco. Queda escrito en el ERP: para deshacerlo hay que cancelar los documentos en Kepler. Sólo se escriben las cuentas que ya pasaron a la Suite.`,
      icon: 'pi pi-exclamation-triangle',
      acceptLabel: 'Generar en Kepler', rejectLabel: 'Cancelar',
      accept: () => this.generarComisiones(),
    });
  }


  /**
   * `[CB.62.11b]` **Terminar en Kepler los gastos que capturó Finanzas.** Dos pasos, a propósito:
   * primero en seco —mide y no escribe— y sólo después, con el número a la vista, el que escribe.
   */
  terminarGastosDeFinanzas(enSeco: boolean): void {
    if (this.comTerminando()) return;
    if (enSeco) { this.correrTerminarFinanzas(true); return; }
    const n = cuantosSeTerminan(this.comFinanzas());
    if (!n) return;
    this.confirm.confirm({
      key: 'subir-libro',
      header: `Terminar ${n} ${n === 1 ? 'gasto' : 'gastos'} de Finanzas en Kepler`,
      // ⛔ El aviso dice las dos cosas que no se pueden deshacer solas: que escribe en el ERP y que
      //    Finanzas puede estar capturando lo mismo a mano en este momento.
      message: `Se escriben en Kepler los pagos que le faltan a cada gasto, sin tocar el gasto. Queda escrito en el ERP: para deshacerlo hay que cancelar los pagos en Kepler. ⚠️ Si Finanzas captura los mismos pagos a mano al mismo tiempo, quedan duplicados — avísales antes.`,
      icon: 'pi pi-exclamation-triangle',
      acceptLabel: `Escribir ${n} en Kepler`, rejectLabel: 'Cancelar',
      accept: () => this.correrTerminarFinanzas(false),
    });
  }

  private correrTerminarFinanzas(dryRun: boolean): void {
    this.comTerminando.set(true);
    if (!dryRun) this.comFinanzas.set(null);
    this.api.terminarComisionesDeFinanzas({ dryRun }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.comTerminando.set(false);
        this.comFinanzas.set(r);
        if (r.dry_run) {
          const n = cuantosSeTerminan(r);
          this.toast.add({
            severity: n ? 'info' : 'warn',
            summary: n ? `${n} de ${r.candidatos} se pueden terminar` : 'Ninguno se puede terminar',
            detail: 'No se escribió nada todavía. El motivo de cada gasto está en la lista.',
            life: 6000,
          });
          return;
        }
        // ⛔ Nunca binario: un lote con escritos y frenados se dice así.
        const no = r.candidatos - r.escritos;
        this.toast.add({
          severity: r.escritos ? (no ? 'warn' : 'success') : 'info',
          summary: r.escritos ? `${r.escritos} de ${r.candidatos} terminados en Kepler` : 'No se escribió nada',
          detail: no ? `${no} no se ${no === 1 ? 'escribió' : 'escribieron'}: el motivo está en la lista.` : 'El detalle está en la lista, gasto por gasto.',
          life: 6000,
        });
        this.cargarComisiones();
      },
      error: () => {
        this.comTerminando.set(false);
        // ⚠️ Un error de red NO dice que no se escribió: la petición pudo llegar.
        this.toast.add({
          severity: 'error', summary: 'No se supo qué pasó',
          detail: dryRun ? 'La medición no volvió. Volvé a intentar.' : 'La respuesta no volvió. Revisá la lista antes de reintentar: pudo haberse escrito.',
          life: 9000,
        });
        if (!dryRun) this.cargarComisiones();
      },
    });
  }

  private generarComisiones(): void {
    this.comGenerando.set(true);
    this.comResultado.set(null);
    this.api.generarComisionesKepler().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.comGenerando.set(false);
        this.comResultado.set(r);
        // ⛔ Nunca binario: un lote con tres escritos y dos frenados se dice así, no «listo» ni «falló».
        const noEscritos = r.candidatos - r.escritos;
        this.toast.add({
          severity: r.escritos ? (noEscritos ? 'warn' : 'success') : 'info',
          summary: r.escritos ? `${r.escritos} de ${r.candidatos} en Kepler` : 'No se escribió nada',
          detail: noEscritos ? `${noEscritos} no se ${noEscritos === 1 ? 'escribió' : 'escribieron'}: el detalle está en la lista, día por día.` : 'El detalle está en la lista, día por día.',
          life: 6000,
        });
        this.cargarComisiones();
      },
      error: () => {
        this.comGenerando.set(false);
        // ⚠️ Un error de red NO dice que no se escribió: la petición pudo llegar. Se recarga y se declara.
        this.toast.add({ severity: 'error', summary: 'No se supo qué pasó', detail: 'La respuesta no volvió. Revisa la lista antes de volver a intentar: pudo haberse escrito.', life: 9000 });
        this.cargarComisiones();
      },
    });
  }
  /**
   * El número de cada pestaña: lo que pide trabajo en esa vista. Sustituye a la franja de
   * indicadores (Importado / Clasificado / Conciliado): el número vive donde se resuelve.
   */
  cuentaDe(v: View): NumeroDePestana | null {
    const com = this.comisiones();
    return numeroDePestana(v, {
      descargas: this.descargas()?.cuentas ?? null, sinClasificar: this.diagnostico()?.sin_clasificar_n,
      descuadradas: this.balances()?.cuentas_descuadradas, conciliadoPct: this.reconciledPct(), conciliacionVieja: this.reconStale(),
      // [CB.77] Sin diagnóstico (cargando o falló) y sin corrida en esta sesión, la pestaña no dice «sin correr».
      conciliacionMedida: !!this.diagnostico(),
      comisionesListas: com?.medido ? com.resumen.listos : null,
      // [BFU.4.5.13] Ingresos y egresos: lo que falta explicar (sin medir, la pestaña no lleva número).
      porLigar: (() => { const e = this.diagnostico()?.cobertura_categoria?.explicado; return e ? { n: e.por_ligar.n, atrasados: e.atrasados } : null; })(),
      terminal: this.terminalTrabajo(),
    });
  }

  /**
   * [CB.104] El número de Cobros de tarjeta: los cobros dobles y lo que pide a una persona en el periodo. Una sola lectura
   * (~1 s, menos que Comisiones); si falla o no se pudo medir, la pestaña va sin número, nunca con un 0.
   */
  private cargarTrabajoDeTerminal(p: string): void {
    this.terminalTrabajo.set(null);
    const rango = rangoDelPeriodo(p, new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date()));
    if (!rango) return;
    this.cobrosTerminal.leer(rango.desde, rango.hasta).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => { if (p === this.period()) this.terminalTrabajo.set(trabajoDeLaPestana(d)); },
      error: () => { if (p === this.period()) this.terminalTrabajo.set(null); },
    });
  }

  /**
   * [CB.77] Escribir en Bancos (subir el libro, sincronizar, conciliar, enviar a hallazgos, enlazar, editar cuentas)
   * pide FINANCE_BANK_GESTIONAR. Antes los botones salían a todos y quien sólo ve recibía un 403 con un aviso genérico.
   */
  readonly puedeGestionar = computed(() => this.auth.user()?.permissions?.[Permission.FINANCE_BANK_GESTIONAR] === true);
  private readonly confirm = inject(ConfirmationService);
  /** [CB.77] Los saldos no cargaron: Cuentas y Concentrado lo dicen en vez de caer a «sin saldos». */
  readonly balError = signal<string | null>(null);
  /** [CB.77] El estado guardado de la conciliación para la vista: `null` = nunca se concilió; `undefined` = no se pudo leer. */
  readonly reconEstadoVista = computed(() => {
    const d = this.diagnostico();
    return d ? (d.recon_estado ?? null) : undefined;
  });

  @ViewChild('fileInput') fileInput?: ElementRef<HTMLInputElement>;

  readonly view = signal<View>('cierre');
  readonly loading = signal(true);
  readonly periods = signal<string[]>([]);
  readonly period = signal<string>('');
  readonly accounts = signal<BankAccount[]>([]);
  readonly categories = signal<MovementCategory[]>([]);
  readonly statements = signal<BankStatement[]>([]);
  readonly concentrado = signal<Concentrado | null>(null);
  readonly reconciliation = signal<Reconciliation | null>(null);
  readonly balances = signal<Balances | null>(null);
  readonly diagnostico = signal<Diagnostico | null>(null);
  readonly differences = signal<Differences | null>(null);
  /** COMM-P0 — trabajos largos disparados desde ESTA pantalla (job_id → name). */
  private readonly pendingJobs = new Map<string, string>();
  private readonly jobsClient = inject(FinanceJobsClient);
  readonly movements = signal<BankMovement[]>([]);
  readonly movTotal = signal(0);
  // CP.2 — comparación vs LIBROS ContPAQi (lazy: se carga al abrir la pestaña).
  readonly cpqLoading = signal(false);
  readonly cpqError = signal<string | null>(null);
  readonly cpqLinking = signal(false);
  readonly cpqAccounts = signal<ContpaqiBankAccount[]>([]);
  readonly factorajeCompare = signal<FactorajeCompare | null>(null);
  // CB.24 — cuadre 3 vías (lazy: se carga al abrir la pestaña).
  readonly threeWay = signal<ThreeWay | null>(null);
  readonly twLoading = signal(false);
  readonly twError = signal<string | null>(null);
  // CB.23 — estado del sync del workbook maestro (Google Sheet).
  readonly sheetCfg = signal<SheetSyncConfig | null>(null);
  readonly syncingSheet = signal(false);

  // Filtros de Movimientos (el shell los posee para poder recargar al cambiar de periodo).
  readonly fAccount = signal('');
  readonly fGroup = signal('');
  readonly fUncat = signal(false);
  readonly fSearch = signal('');
  readonly fRecon = signal('');
  /** [CB.64] '' | 'solo_descarga' | 'no_trae': la descarga del banco contra el libro, dentro de Movimientos. */
  readonly fDescarga = signal('');
  /** [BFU.4.5.6] El área (departamento o grupo) y «sólo lo que falta ligar»: la misma regla del servidor que la tabla por área. */
  readonly fArea = signal('');
  readonly fPorLigar = signal(false);
  /** [BFU.4.5.12] Entradas o salidas; de las entradas, su origen (y la sucursal de la venta de tienda). */
  readonly fDireccion = signal<'' | 'entra' | 'sale'>('');
  readonly fOrigen = signal('');
  readonly fSucursal = signal('');
  /** [BFU.4.5.14] Sin lo que se movió entre tus cuentas: lo que suman «Total ingresos» y «Total egresos». */
  readonly fDeFuera = signal(false);
  /**
   * [CB.62.18] El acceso directo: movimientos pedidos por su `id`, no por un filtro. Lo usa Comisiones, que ya
   * SABE cuáles son (la Suite anotó de qué cargo salió cada pago) y hasta ahora no tenía cómo enseñarlos.
   *
   * ⛔ Manda sobre el periodo: un cargo puede ser de otro mes que el abierto, y filtrarlo por periodo dejaría la
   * ventana vacía sin decir por qué. También manda sobre los demás filtros, que se limpian al abrir.
   */
  readonly fMovIds = signal<readonly string[]>([]);
  /** [CB.62.18] De dónde vino el acceso directo, para que la ventana no mienta diciendo «el libro». */
  readonly fMovDesde = signal('');
  /** [BFU.4.5.12] Algún filtro que la descarga sin libro no tiene (área, dirección, origen, por ligar). */
  readonly filtroDeGrupo = computed(() => !!(this.fArea() || this.fPorLigar() || this.fDireccion() || this.fOrigen() || this.fSucursal() || this.fDeFuera() || this.fMovIds().length));
  /**
   * [BFU.4.5.12] El selector de Movimientos: «Entradas» por origen (la venta de tienda, también por sucursal) y «Salidas»
   * por área, con cuántos movimientos tiene cada uno — los mismos grupos que la tabla de Cuentas. Valor: `dir|grupo|sucursal`.
   */
  readonly grupoOpts = computed(() => {
    const cob = this.diagnostico()?.cobertura_categoria;
    const e = cob?.entradas, s = cob?.salidas;
    if (!e || !s) return [];
    const n = (v: number) => new Intl.NumberFormat('es-MX').format(v);
    // [BFU.4.5.14] «Ingresos» y «Egresos» = sin lo de entre tus cuentas (el grupo `traspaso`): lo que suma el total de cada tabla.
    const fuera = (d: { n: number; grupos: { area: string; n: number }[] }) => d.n - (d.grupos.find((g) => g.area === 'traspaso')?.n ?? 0);
    return [
      { label: 'Entradas', items: [{ label: `Todas las entradas · ${n(e.n)}`, value: 'entra||' },
        { label: `Ingresos, sin entre tus cuentas · ${n(fuera(e))}`, value: 'entra|de_fuera|' },
        ...e.grupos.flatMap((g) => [{ label: `${g.nombre || g.area} · ${n(g.n)}`, value: `entra|${g.area}|` },
          ...(g.sucursales ?? []).map((x) => ({ label: `${g.nombre || g.area} · ${x.nombre || x.sucursal} · ${n(x.n)}`, value: `entra|${g.area}|${x.sucursal}` }))])] },
      { label: 'Salidas', items: [{ label: `Todas las salidas · ${n(s.n)}`, value: 'sale||' },
        { label: `Egresos, sin entre tus cuentas · ${n(fuera(s))}`, value: 'sale|de_fuera|' },
        ...s.grupos.map((g) => ({ label: `${g.nombre || g.area} · ${n(g.n)}`, value: `sale|${g.area}|` }))] },
    ];
  });
  readonly fGrupo = computed(() => {
    const d = this.fDireccion();
    return d ? `${d}|${this.fDeFuera() ? 'de_fuera' : d === 'entra' ? this.fOrigen() : this.fArea()}|${this.fSucursal()}` : '';
  });
  readonly movDescarga = signal<DescargaEnMovimientos | null>(null);
  /** [CB.64] La ventana de Movimientos. Cerrada, no se piden movimientos (antes se cargaban con cada periodo aunque nadie los viera). */
  readonly movAbierta = signal(false);
  readonly movCargando = signal(false);
  readonly tituloMovimientos = computed(() => {
    // [CB.62.18] ⛔ El RECORTE es una afirmación: una ventana que dice «Movimientos · todas las cuentas · noviembre»
    // y enseña 5 renglones afirma que el libro tiene 5. Cuando viene del acceso directo, el título dice QUÉ se
    // pidió y de dónde, no un filtro que nadie puso.
    const ids = this.fMovIds();
    if (ids.length) {
      const n = `${ids.length} ${ids.length === 1 ? 'movimiento' : 'movimientos'}`;
      return this.fMovDesde() ? `${n} · ${this.fMovDesde()}` : `${n} del libro, pedidos por nombre`;
    }
    const a = this.accounts().find((x) => x.id === this.fAccount());
    const cuenta = a ? (a.alias || `${a.bank} ${a.account_label}`) : 'todas las cuentas';
    const p = this.period();
    const mes = /^\d{4}-\d{2}$/.test(p)
      ? new Intl.DateTimeFormat('es-MX', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${p}-01T00:00:00Z`)) : p;
    // [BFU.4.5.6] El área y «por ligar» también dicen qué se está viendo. [BFU.4.5.12] Y entradas/salidas, origen, sucursal.
    const cob = this.diagnostico()?.cobertura_categoria;
    const areaId = this.fArea(), porLigar = this.fPorLigar(), dir = this.fDireccion(), origenId = this.fOrigen(), suc = this.fSucursal();
    const area = areaId ? ((dir === 'sale' ? cob?.salidas?.grupos : cob?.por_area)?.find((x) => x.area === areaId)?.nombre || areaId) : '';
    const og = origenId ? cob?.entradas?.grupos.find((x) => x.area === origenId) : null;
    const origen = origenId ? (og?.nombre || origenId) : '';
    const sucursal = suc ? (og?.sucursales?.find((x) => x.sucursal === suc)?.nombre || suc) : '';
    const direccion = this.fDeFuera() ? (dir === 'entra' ? ' · ingresos, sin entre tus cuentas' : dir === 'sale' ? ' · egresos, sin entre tus cuentas' : ' · sin entre tus cuentas')
      : dir === 'entra' ? ' · entradas' : dir === 'sale' ? ' · salidas' : '';
    return `Movimientos · ${cuenta}${direccion}${origen ? ` · ${origen}` : ''}${sucursal ? ` · ${sucursal}` : ''}${area ? ` · ${area}` : ''}${porLigar ? ' · por ligar' : ''}${this.fUncat() ? ' · sin clasificar' : ''} · ${mes}`;
  });
  /** [CB.62.18] Con el acceso directo la lista NO trae la descarga: se dice, porque el subtítulo fijo afirmaba que sí. */
  readonly subtituloMovimientos = computed(() => this.fMovIds().length
    ? 'Sólo estos renglones del libro. Para ver el mes completo, cambiá cualquier filtro.'
    : 'Del más nuevo al más viejo, con lo que trajo la descarga del banco en la misma lista.');
  readonly uploading = signal(false);
  private searchTimer: any = null;

  readonly reconOpts = [
    { label: 'Conciliación: todos', value: '' },
    { label: 'Conciliados', value: 'matched' },
    { label: 'Sin conciliar', value: 'unmatched' },
  ];

  // CB.13 — buscador del catálogo real de cuentas Kepler (resultados los posee el shell).
  readonly kaSearch = signal('');
  readonly keplerAccounts = signal<KeplerAccount[]>([]);

  // Errores por vista (banner + Reintentar; separa "no cargó" de "vacío" — DESIGN §6).
  readonly concError = signal<string | null>(null);
  readonly movError = signal<string | null>(null);
  readonly reconError = signal<string | null>(null);
  readonly diagError = signal<string | null>(null);
  /**
   * `[CB.68]` El diagnóstico del periodo todavía no llega. El esqueleto general se quita con el concentrado (~80 ms)
   * y el diagnóstico tarda ~1 s: en ese hueco el Cierre decía «Sin datos para 2026-11. Sube un estado de cuenta»
   * con el mes lleno (184 cargas en 14 días, medido en prod el 2026-11-13).
   */
  readonly diagCargando = signal(false);
  // Auto-disable síncrono del alta de cuenta (anti doble-submit — DESIGN §13).
  readonly addingAcct = signal(false);

  // Opciones para los p-select (label/value).
  readonly accountOpts = computed(() => [
    { label: 'Todas las cuentas', value: '' },
    ...this.accounts().map((a) => ({ label: `${a.bank} ${a.account_label}`, value: a.id })),
  ]);
  readonly groupOpts = computed(() => [
    { label: 'Todos los grupos', value: '' },
    ...GROUP_ORDER.map((g) => ({ label: GROUP_LABELS[g] || g, value: g })),
  ]);

  /** Última importación del periodo (para la píldora de frescura). */
  readonly lastImported = computed(() => {
    const ds = this.statements().map((s) => s.imported_at).filter(Boolean) as string[];
    return ds.length ? ds.sort().reverse()[0] : null;
  });

  // ── Estado del cierre para la barra de comando (chips answer-first) ──
  readonly importStatus = computed(() => {
    const total = this.accounts().filter((a) => a.active).length;
    return { loaded: this.statements().length, total };
  });
  /**
   * CB.46 — Numerador y denominador del MISMO universo, los dos de `diagnostico`.
   *
   * Antes el denominador era `d.movimientos` (todo el periodo, caja incluida) y el numerador
   * descontaba el sin-clasificar del CONCENTRADO, que excluye `kind='cash'` a propósito. El
   * chip inflaba la clasificación entre 5 y 13 pp todos los meses (medido en prod: mayo decía
   * 99%, real 86%) y contradecía al Cierre, que lista el conteo completo dos centímetros abajo.
   * Si el backend todavía no manda el campo devuelve null — "sin medir", no 100%.
   */
  readonly classifiedPct = computed(() => {
    const d = this.diagnostico();
    if (!d || !d.movimientos || d.sin_clasificar_n == null) return null;
    return Math.max(0, Math.round(((d.movimientos - d.sin_clasificar_n) / d.movimientos) * 100));
  });
  /** CB.46 — El % conciliado (por monto) del estado GUARDADO. [CB.79] Ya no hay corrida «de esta sesión»: no hay botón. */
  readonly reconciledPct = computed(() => this.diagnostico()?.recon_estado?.pct ?? null);
  /** [CB.79] Hay movimientos que el motor todavía no evaluó (el aviso los concilia solo). */
  readonly reconStale = computed(() => !!this.diagnostico()?.recon_estado?.stale);

  /**
   * §Ing.UI 9 — la vista y el periodo viven en la URL (`?view=cuadre&period=2026-01`).
   *
   * Eran signals planos: no se podía mandar "mirá el Cuadre de enero" por chat, el botón
   * Atrás del navegador no hacía nada y recargar devolvía a Cierre perdiendo el contexto.
   *
   * Va como `effect` sobre las señales y no como llamada en cada handler porque hay una
   * docena de puntos que cambian de vista — las chips de estado del cierre, el drill de un
   * hallazgo, el engrane de Configuración, el segmento de pestañas — y cualquiera que se
   * olvide dejaría la URL mintiendo. El effect los cubre a todos.
   */
  private urlReady = false;
  /** Último estado que ESTA pantalla escribió en la URL; corta el ida y vuelta con el watcher. */
  private urlState = '';

  constructor() {
    effect(() => {
      const view = this.view(), period = this.period();
      if (!this.urlReady) return;
      const key = `${view}|${period}`;
      if (key === this.urlState) return;
      this.urlState = key;
      this.writeUrl(view, period, false);
    });
  }

  private writeUrl(view: View, period: string, replace: boolean): void {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { view, period: period || null },
      queryParamsHandling: 'merge',
      replaceUrl: replace,
    });
  }

  private isView(v: string | null): v is View {
    return !!v && (v === 'admin' || WORK_VIEWS.some((w) => w.key === v));
  }

  /**
   * Atrás/Adelante del navegador y enlaces pegados: ahí la URL manda. Se engancha recién
   * cuando ya hay lista de periodos — antes no se puede validar cuál es legítimo.
   */
  private watchUrl(): void {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((q) => {
      const v = q.get('view'), p = q.get('period');
      const view = this.isView(v) ? v : this.view();
      const period = p && this.periods().includes(p) ? p : this.period();
      if (view === this.view() && period === this.period()) return;
      this.urlState = `${view}|${period}`;   // ya está en la URL: no reescribirla
      const cambioPeriodo = period !== this.period();
      this.view.set(view);
      this.period.set(period);
      if (cambioPeriodo) this.loadPeriod();
      else this.lazyForView(view);
    });
  }

  ngOnInit(): void {
    // WS realtime `/bancos`: refresca solo cuando el feed importa, el cron sincroniza
    // el Sheet, se corre la conciliación o entra/valida un comprobante (otro operador).
    this.sock.connect();
    this.cargarDescargas();
    this.cargarComisiones();
    this.sock.change$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((ev) => this.onRemoteChange(ev));
    this.sock.job$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((ev) => this.onJob(ev));
    this.destroyRef.onDestroy(() => this.sock.disconnect());

    // Arranque: la URL decide vista y periodo. Un periodo que ya no existe (enlace viejo)
    // cae al más reciente en vez de dejar la pantalla vacía.
    const q0 = this.route.snapshot.queryParamMap;
    const v0 = q0.get('view');
    if (this.isView(v0)) this.view.set(v0);
    else if (v0 === 'movimientos') { this.view.set('cuentas'); this.movAbierta.set(true); }

    this.api.periods().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (ps) => {
        this.periods.set(ps);
        const want = q0.get('period');
        this.period.set(want && ps.includes(want) ? want : (ps[0] || ''));
        this.api.categories().pipe(takeUntilDestroyed(this.destroyRef)).subscribe((cs) => this.categories.set(cs));
        this.api.accounts().pipe(takeUntilDestroyed(this.destroyRef)).subscribe((as) => this.accounts.set(as));
        this.api.sheetSyncConfig().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: (c) => this.sheetCfg.set(c), error: () => { /* sync opcional */ } });
        if (this.period()) this.loadPeriod();
        else this.loading.set(false);
        this.lazyForView(this.view());
        // Normaliza la URL SIN entrada de historial: el primer Atrás debe salir de Bancos,
        // no deshacer un parámetro que el usuario nunca puso.
        this.urlReady = true;
        this.urlState = `${this.view()}|${this.period()}`;
        this.writeUrl(this.view(), this.period(), true);
        this.watchUrl();
      },
      error: () => this.fail('No se pudieron cargar los periodos.'),
    });
  }

  /**
   * COMM-P0 — cierre de un motor largo (import / conciliación / hallazgos / sync del
   * Sheet). El endpoint contestó 202 y el resultado llega aquí: sin esto, un workbook
   * grande se pasaba de los 60 s de nginx y el navegador veía 504 con el import a medias.
   * Sólo actúa sobre los trabajos que ESTA pantalla disparó (los de otros usuarios ya
   * refrescan por `bancos_changed`).
   */
  private track(job: JobAccepted): void {
    this.pendingJobs.set(job.job_id, job.name);
    // Respaldo del WS: si no conectó, la sonda trae el cierre igual (el primero gana).
    this.jobsClient.watch(job.job_id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (ev) => this.onJob(ev),
      error: () => { /* el WS sigue siendo el camino principal */ },
    });
  }

  private onJob(ev: FinanceJobEvent): void {
    if (ev.status === 'running') return;
    if (!this.pendingJobs.delete(ev.job_id)) return;

    switch (ev.name) {
      case 'bank-import': this.uploading.set(false); break;
      case 'bank-sheet-sync': this.syncingSheet.set(false); break;
    }

    if (ev.status === 'error') { this.fail(ev.error || `No se pudo completar: ${ev.label}`); return; }

    if (ev.name === 'bank-import') {
      const res = ev.result as ImportResult;
      // [CB.77] Decía «N movimientos · M sin clasificar» y callaba cuántos BORRÓ el reemplazo.
      this.toast.add({ severity: 'success', summary: `Importado ${res.period}`, detail: `${res.total} movimientos · ${res.swept ?? 0} borrados por no venir en el archivo · ${res.sin_clasificar} sin clasificar`, life: 6000 });
      const fuera = avisoFechasFueraDelPeriodo(res);
      if (fuera) this.toast.add({ severity: 'warn', sticky: true, ...fuera });
      const aviso = avisoHojasSinCuenta(res);
      if (aviso) this.toast.add({ severity: 'warn', sticky: true, ...aviso });
      const delBanco = avisoCuentasDelBanco(res);
      if (delBanco) this.toast.add({ severity: 'info', life: 10000, ...delBanco });
      if (!this.periods().includes(res.period)) this.periods.update((ps) => [res.period, ...ps].sort().reverse());
      this.setPeriod(res.period);
      return;
    }
    if (ev.name === 'bank-sheet-sync') {
      const r = ev.result as SheetSyncRunResult;
      if (r.skipped) {
        this.toast.add({ severity: 'info', summary: 'Sin cambios', detail: 'El Sheet no cambió desde la última sincronización.', life: 3000 });
      } else {
        this.toast.add({ severity: 'success', summary: `Sincronizado ${r.period}`, detail: `${r.total ?? 0} movimientos · ${r.swept ?? 0} borrados · ${r.sin_clasificar ?? 0} sin clasificar`, life: 4500 });
      }
      this.api.sheetSyncConfig().pipe(takeUntilDestroyed(this.destroyRef)).subscribe((c) => this.sheetCfg.set(c));
      this.threeWay.set(null);
      this.loadPeriod();
    }
  }

  /** Un cambio remoto de Bancos llegó por WS: refresca en silencio + avisa si fue de otro. */
  private onRemoteChange(ev: BancosEvent): void {
    const mine = !!ev.actor && ev.actor === this.auth.user()?.username;
    // Refresca sólo si el cambio toca el periodo visible (o es global sin periodo).
    if (!ev.period || ev.period === this.period()) this.scheduleSoftRefresh();
    // Toast sólo para cambios de OTROS (el tuyo ya te dio feedback local; evita doble aviso).
    if (!mine) this.toast.add({ severity: 'info', summary: 'Bancos actualizado', detail: ev.detail || this.wsLabel(ev.action), life: 4000 });
  }

  private wsLabel(a: BancosEvent['action']): string {
    switch (a) {
      case 'imported': return 'Se importó un estado de cuenta';
      case 'sheet_synced': return 'Se sincronizó el workbook maestro';
      case 'matched': return 'Se corrió la conciliación';
      case 'capture_new': return 'Llegó un comprobante de depósito';
      case 'capture_validated': return 'Se validó un comprobante';
      case 'capture_rejected': return 'Se rechazó un comprobante';
      default: return 'Bancos actualizado';
    }
  }

  private scheduleSoftRefresh(): void {
    if (this.wsTimer) clearTimeout(this.wsTimer);
    this.wsTimer = setTimeout(() => this.softRefresh(), 600);
  }

  /** Refresco silencioso (sin skeleton) del periodo + la vista abierta, tras un cambio remoto o de la descarga (CB.60b). */
  softRefresh(): void {
    const p = this.period();
    if (!p) return;
    this.api.concentrado(p).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: (c) => this.concentrado.set(c), error: () => { /* silencioso */ } });
    this.api.statements(p).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: (s) => this.statements.set(s), error: () => { /* silencioso */ } });
    this.api.diagnostico(p).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: (d) => this.diagnostico.set(d), error: () => { /* silencioso */ } });
    this.api.balances(p).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: (b) => this.balances.set(b), error: () => { /* silencioso */ } });
    this.reloadMovements();
    const v = this.view();
    if (v === 'conciliacion') this.api.reconciliation(p).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: (rc) => this.reconciliation.set(rc), error: () => { /* silencioso */ } });
    if (v === 'cuadre') this.loadThreeWay();
    if (v === 'contpaqi') this.loadFactoraje();
  }

  setPeriod(p: string): void { this.period.set(p); this.loadPeriod(); }

  /**
   * `[CB.62.23]` **De un día de comisiones al Cuadre de tres vías** (Edgar, 2026-12-03).
   *
   * El orden importa: primero el periodo —`loadPeriod` limpia el cuadre y no lo recarga porque la
   * vista todavía no es ésa— y después la vista, cuya carga perezosa lo trae ya con el mes bueno.
   * Al revés se vería un instante el cuadre del mes anterior con la cuenta resaltada, que es
   * justo la confusión que este enlace viene a evitar.
   */
  readonly focoCuadre = signal<{ cuenta: string; dia: string } | null>(null);
  abrirEnCuadre(e: { cuenta: string; dia: string; periodo: string }): void {
    this.focoCuadre.set({ cuenta: e.cuenta, dia: e.dia });
    if (e.periodo && e.periodo !== this.period()) this.setPeriod(e.periodo);
    this.goView('cuadre');
  }

  /** Cambio de vista; carga perezosa del comparador (payload grande) al abrirlo. */
  goView(v: View): void {
    this.view.set(v);
    this.lazyForView(v);
  }

  /**
   * Payloads grandes que sólo se traen al abrir su vista. Se llama también al arrancar
   * sobre `?view=cuadre` y al volver con el botón Atrás: sin esto, entrar por enlace directo
   * dejaba la pestaña vacía hasta que el usuario cambiaba de vista y regresaba.
   */
  private lazyForView(v: View): void {
    if (v === 'contpaqi' && !this.factorajeCompare() && !this.cpqLoading()) this.loadFactoraje();
    if (v === 'admin' && !this.cpqAccounts().length) this.cargarCpqAccounts();
    if (v === 'cuadre' && !this.threeWay() && !this.twLoading()) this.loadThreeWay();
    if (v === 'conciliacion' && !this.differences()) this.loadDifferences();
  }

  /**
   * [CB.77] Lo que no casó del periodo, al ABRIR Conciliación (es sólo lectura). Antes sólo se pedía después de
   * correr el motor: la evidencia quedaba detrás de una escritura, aunque el periodo ya estuviera conciliado.
   */
  loadDifferences(): void {
    const p = this.period();
    if (!p) return;
    this.api.differences(p).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (df) => { if (p === this.period()) this.differences.set(df); },
      error: () => { if (p === this.period()) this.differences.set(null); },
    });
  }

  /** CB.24 — carga el cuadre 3 vías del periodo (lazy). */
  loadThreeWay(): void {
    const p = this.period();
    if (!p) return;
    this.twLoading.set(true);
    this.twError.set(null);
    this.api.threeWay(p).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => { this.threeWay.set(d); this.twLoading.set(false); },
      error: () => { this.twError.set('No se pudo cargar el cuadre 3 vías.'); this.twLoading.set(false); },
    });
  }

  /** CB.23 — sincroniza AHORA el workbook maestro del Google Sheet y recarga el periodo. */
  runSheetSync(): void {
    if (this.syncingSheet()) return;
    this.syncingSheet.set(true);
    this.api.sheetSyncRun().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (job) => this.track(job),
      error: (e) => { this.syncingSheet.set(false); this.fail(e?.error?.message || 'No se pudo sincronizar del Sheet.'); },
    });
  }

  /**
   * [CB.78] Factoraje: sólo las compras con factoraje contra el proveedor en ContPAQi (lazy). Ya no pide la
   * comparación banco ↔ ContPAQi (vive en Cuadre 3 vías) ni el catálogo para enlazar (vive en Configuración).
   * El error ya no se calla: antes el bloque simplemente no aparecía.
   */
  loadFactoraje(): void {
    const p = this.period();
    if (!p) return;
    this.cpqLoading.set(true);
    this.cpqError.set(null);
    this.api.factorajeCompare(p).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (f) => { if (p !== this.period()) return; this.factorajeCompare.set(f); this.cpqLoading.set(false); },
      error: () => { if (p !== this.period()) return; this.cpqError.set('No se pudo cargar el factoraje del periodo.'); this.cpqLoading.set(false); },
    });
  }

  /** [CB.78] El catálogo 102xxx de ContPAQi para enlazar, en Configuración. Pide GESTIONAR (como el endpoint). */
  private cargarCpqAccounts(): void {
    if (!this.puedeGestionar()) return;
    this.api.contpaqiAccounts().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (as) => this.cpqAccounts.set(as),
      error: () => this.fail('No se pudo leer el catálogo de cuentas de ContPAQi: el enlace queda sólo de lectura.'),
    });
  }

  /** Tras enlazar: la lista de cuentas (trae el enlace) y el catálogo (qué cuentas 102xxx quedan libres). */
  private recargarEnlaces(): void {
    this.api.accounts().pipe(takeUntilDestroyed(this.destroyRef)).subscribe((as) => this.accounts.set(as));
    this.cargarCpqAccounts();
    this.threeWay.set(null);
  }

  /** CP.2 — enlace manual de una cuenta (Santander 1604/1621) a su cuenta contable ContPAQi; `null` desenlaza. */
  manualLinkContpaqi(e: { bankAccountId: string; cuenta: string | null }): void {
    this.api.manualLinkContpaqi(e.bankAccountId, e.cuenta).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.toast.add({ severity: 'success', summary: e.cuenta ? 'Cuenta enlazada' : 'Enlace quitado', detail: e.cuenta ? `Libro ContPAQi ${e.cuenta}` : 'La cuenta ya no se compara contra ContPAQi', life: 2500 });
        this.recargarEnlaces();
      },
      error: () => { this.fail('No se pudo guardar el enlace con ContPAQi.'); this.recargarEnlaces(); },
    });
  }

  /** CP.2 — auto-enlaza las cuentas de banco con su cuenta contable 102xxx de ContPAQi. */
  linkContpaqi(): void {
    this.cpqLinking.set(true);
    this.api.linkContpaqi().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.cpqLinking.set(false);
        this.toast.add({ severity: 'success', summary: `${r.linked} de ${r.total} cuentas enlazadas`, detail: 'El Cuadre 3 vías las compara contra esos libros', life: 3000 });
        this.recargarEnlaces();
      },
      error: () => { this.cpqLinking.set(false); this.fail('No se pudieron enlazar las cuentas con ContPAQi.'); },
    });
  }
  private loadPeriod(): void {
    this.loading.set(true);
    this.differences.set(null);
    this.concError.set(null);
    this.reconError.set(null);
    this.diagError.set(null);
    this.factorajeCompare.set(null);
    this.cpqError.set(null);
    this.threeWay.set(null);
    this.twError.set(null);
    const p = this.period();
    // [CB.77] Una respuesta del periodo ANTERIOR que llega tarde no pisa a la de éste (se cambiaba de mes y quedaban
    // saldos o el concentrado del mes de antes bajo el rótulo del nuevo).
    const vigente = () => p === this.period();
    this.balError.set(null);
    // [CB.77] Se limpian: la píldora «libro importado» mostraba la fecha de otro mes si esta carga fallaba.
    this.statements.set([]);
    this.balances.set(null);
    if (this.view() === 'contpaqi') this.loadFactoraje();
    if (this.view() === 'cuadre') this.loadThreeWay();
    if (this.view() === 'conciliacion') this.loadDifferences();
    this.cargarTrabajoDeTerminal(p);
    this.api.concentrado(p).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (c) => { if (!vigente()) return; this.concentrado.set(c); this.loading.set(false); },
      error: () => { if (!vigente()) return; this.concError.set('No se pudo cargar el concentrado del periodo.'); this.loading.set(false); },
    });
    this.api.statements(p).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (s) => { if (vigente()) this.statements.set(s); },
      error: () => { /* la píldora queda sin fecha: no se afirma una frescura que no se midió */ },
    });
    this.api.reconciliation(p).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (rc) => { if (vigente()) this.reconciliation.set(rc); },
      error: () => { if (!vigente()) return; this.reconciliation.set(null); this.reconError.set('No se pudo cargar la conciliación del periodo.'); },
    });
    this.api.balances(p).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (b) => { if (vigente()) this.balances.set(b); },
      error: () => { if (!vigente()) return; this.balances.set(null); this.balError.set('No se pudieron cargar los saldos del periodo.'); },
    });
    // [CB.68] Se limpia el del periodo anterior: mientras carga, el Cierre no muestra otro mes con el rótulo de éste.
    this.diagnostico.set(null);
    this.diagCargando.set(true);
    this.api.diagnostico(p).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => { if (!vigente()) return; this.diagnostico.set(d); this.diagCargando.set(false); },
      error: () => { if (!vigente()) return; this.diagnostico.set(null); this.diagCargando.set(false); this.diagError.set('No se pudo cargar el diagnóstico del periodo.'); },
    });
    this.reloadMovements();
  }

  reloadMovements(): void {
    if (!this.movAbierta()) return;
    const p = this.period();
    // [CB.62.18] Con ids no hace falta periodo: el id identifica el movimiento, caiga en el mes que caiga.
    const ids = this.fMovIds();
    if (!p && !ids.length) { this.loading.set(false); return; }
    this.movError.set(null);
    this.movCargando.set(true);
    this.api.movements({
      movement_ids: ids.length ? ids : undefined,
      period: ids.length ? undefined : p, account_id: this.fAccount() || undefined, group_key: this.fGroup() || undefined,
      uncategorized: this.fUncat() || undefined, recon_status: this.fRecon() || undefined,
      search: this.fSearch() || undefined, limit: 500, contra_descarga: this.fDescarga() || undefined,
      area: this.fArea() || undefined, por_ligar: this.fPorLigar() || undefined,
      direccion: this.fDireccion() || undefined, origen: this.fOrigen() || undefined, sucursal_venta: this.fSucursal() || undefined,
      de_fuera: this.fDeFuera() || undefined,
    }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => { this.movements.set(r.rows); this.movTotal.set(r.total); this.movDescarga.set(r.descarga ?? null); this.movCargando.set(false); this.loading.set(false); },
      error: () => { this.movError.set('No se pudieron cargar los movimientos.'); this.movCargando.set(false); this.loading.set(false); },
    });
  }

  onSearch(v: string): void {
    this.fMovIds.set([]); this.fMovDesde.set(''); // [CB.62.18] buscar es otra pregunta: suelta la selección
    this.fSearch.set(v);
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.reloadMovements(), 300);
  }

  /** Sube un workbook Excel: deriva el periodo del nombre (o usa el seleccionado) e importa. */
  onFile(ev: Event): void {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    // `[PGP.97.1]` Un nombre con el mes y sin el año («11 NOVIEMBRE.xlsx») ya no cae al periodo
    // seleccionado: ése fue el que borró noviembre el 5-nov (ver `periodoDelArchivo`).
    const period = periodoDelArchivo(file.name, this.period());
    if (!period) { this.fail('No pude derivar el periodo del nombre; selecciona un periodo primero.'); input.value = ''; return; }

    // [CB.77] Subir el libro REEMPLAZA: lo del periodo que no venga en el archivo se marca borrado (el barrido de
    // CB.33). Así se vació noviembre el 5-nov. Se dice antes, con el periodo al que va, y el foco cae en Cancelar.
    this.confirm.confirm({
      key: 'subir-libro',
      header: `Subir «${file.name}» a ${period}`,
      message: `Reemplaza los movimientos del libro de ${period} en las cuentas que traiga el archivo: lo que ya estaba cargado de esas cuentas y no venga en este archivo se marca borrado. Las cuentas que ya usan el banco no se tocan.`,
      icon: 'pi pi-exclamation-triangle',
      acceptLabel: 'Subir y reemplazar', rejectLabel: 'Cancelar',
      accept: () => this.subirLibro(file, period, input),
      reject: () => { input.value = ''; },
    });
  }

  private subirLibro(file: File, period: string, input: HTMLInputElement): void {
    this.uploading.set(true);
    const reader = new FileReader();
    reader.onload = () => {
      const b64 = String(reader.result || '');
      this.api.importWorkbook(b64, period, file.name).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (job) => {
          input.value = '';
          this.track(job);
          this.toast.add({ severity: 'info', summary: 'Importando…', detail: `${file.name} va al periodo ${period}. Te aviso al terminar.`, life: 3000 });
        },
        error: () => { this.uploading.set(false); input.value = ''; this.fail('No se pudo importar el Excel.'); },
      });
    };
    reader.onerror = () => { this.uploading.set(false); input.value = ''; this.fail('No se pudo leer el archivo.'); };
    reader.readAsDataURL(file);
  }

  /** Cambio de filtro emitido por <bancos-movimientos>: setea el signal y recarga. */
  onMovFilter(e: { field: string; value: any }): void {
    // [CB.62.18] Tocar un filtro suelta el acceso directo: «estos cinco» y «todas las salidas del mes» son dos
    // preguntas, y mantener las dos daría una lista que no es ninguna de las dos.
    this.fMovIds.set([]); this.fMovDesde.set('');
    switch (e.field) {
      case 'account': this.fAccount.set(e.value || ''); break;
      case 'group': this.fGroup.set(e.value || ''); break;
      case 'recon': this.fRecon.set(e.value || ''); break;
      case 'uncat': this.fUncat.set(!!e.value); break;
      case 'descarga': this.fDescarga.set(e.value || ''); break;
      case 'area': this.fArea.set(e.value || ''); break;
      case 'grupo': this.ponerGrupo(e.value || ''); break;
      case 'porLigar': this.fPorLigar.set(!!e.value); break;
    }
    // [CB.90] «Lo que el libro no tiene» son renglones de la descarga, y «sin clasificar» y la conciliación son trabajo
    // del libro (CB.65): juntos daban «0 movimientos» siempre, sin decir por qué. Se excluyen: el último que se pide gana.
    // [BFU.4.5.6] El área y «por ligar» también son del libro (la descarga sin libro no tiene área): misma exclusión.
    if (e.field === 'descarga' && e.value === 'solo_descarga') { this.fUncat.set(false); this.fRecon.set(''); this.fPorLigar.set(false); this.ponerGrupo(''); }
    if ((e.field === 'uncat' && e.value) || (e.field === 'recon' && e.value) || (e.field === 'area' && e.value) || (e.field === 'porLigar' && e.value)
        || (e.field === 'grupo' && e.value)) {
      if (this.fDescarga() === 'solo_descarga') this.fDescarga.set('');
    }
    this.reloadMovements();
  }

  /** Checklist accionable: salta al lugar exacto para resolver cada descuadre del diagnóstico. */
  itemAction(it: { tipo?: string }): void {
    switch (it?.tipo) {
      case 'sin_clasificar': this.abrirMovimientos({ uncat: true }); break;
      case 'traspaso_descuadre': this.abrirMovimientos({ group: 'traspaso' }); break;
      case 'saldo_no_cuadra': this.view.set('cuentas'); break;
      // [BFU.5.1] Una cuenta sin movimientos se resuelve con su descarga del banco: el libro ya no se carga.
      case 'cuenta_sin_cargar': this.goView('estados'); break;
      case 'saldo_sin_verificar': this.goView('estados'); break;
      default: this.abrirMovimientos({});
    }
  }

  /** [CB.64] Abre la ventana de Movimientos con estos filtros (lo que no se pasa, limpio). No cambia la vista de abajo. */
  abrirMovimientos(f: { account?: string; group?: string; uncat?: boolean; area?: string; porLigar?: boolean;
    direccion?: '' | 'entra' | 'sale'; origen?: string; sucursal?: string; deFuera?: boolean;
    movIds?: readonly string[]; desde?: string }): void {
    // [CB.62.18] El acceso directo entra limpio: pedir «estos movimientos» y además un filtro sería pedir dos cosas.
    this.fMovIds.set(f.movIds ?? []); this.fMovDesde.set(f.movIds?.length ? (f.desde || '') : '');
    this.fAccount.set(f.account || ''); this.fGroup.set(f.group || ''); this.fUncat.set(!!f.uncat);
    this.fRecon.set(''); this.fDescarga.set(''); this.fSearch.set('');
    this.fArea.set(f.area || ''); this.fPorLigar.set(!!f.porLigar); // [BFU.4.5.6]
    this.fDireccion.set(f.direccion || ''); this.fOrigen.set(f.origen || ''); this.fSucursal.set(f.sucursal || ''); // [BFU.4.5.12]
    this.fDeFuera.set(!!f.deFuera); // [BFU.4.5.14]
    this.movements.set([]); this.movTotal.set(0); this.movDescarga.set(null);
    this.movAbierta.set(true);
    this.reloadMovements();
  }

  /** [BFU.4.5.12] El valor del selector `dir|grupo|sucursal` a los filtros: de una entrada, su origen; de una salida, su área. */
  ponerGrupo(v: string): void {
    const [dir, grupo = '', suc = ''] = String(v || '').split('|');
    const d = dir === 'entra' || dir === 'sale' ? dir : '';
    // [BFU.4.5.14] `de_fuera` no es un grupo: es «toda la dirección menos lo de entre tus cuentas».
    const deFuera = !!d && grupo === 'de_fuera';
    this.fDeFuera.set(deFuera);
    this.fDireccion.set(d);
    this.fOrigen.set(d === 'entra' && !deFuera ? grupo : '');
    this.fArea.set(d === 'sale' && !deFuera ? grupo : '');
    this.fSucursal.set(d === 'entra' && !deFuera ? suc : '');
  }

  cerrarMovimientos(): void { this.movAbierta.set(false); }
  /** Desde Cuentas: salta a Movimientos filtrado a esa cuenta. */
  verCuentaMovs(a: { bank: string; account_label: string }): void {
    const acct = this.accounts().find((x) => x.bank === a.bank && x.account_label === a.account_label);
    this.abrirMovimientos({ account: acct?.id });
  }

  /** [CB.64] Desde Estados de cuenta: los movimientos de esa cuenta, con lo que trajo la descarga en la misma lista. */
  verMovimientosDeCuenta(cuentaId: string): void {
    this.abrirMovimientos({ account: cuentaId });
  }
  // CB.13 — búsqueda en el catálogo real de cuentas de Kepler.
  onKaSearch(v: string): void {
    this.kaSearch.set(v);
    const s = (v || '').trim();
    if (!s) { this.keplerAccounts.set([]); return; }
    this.api.keplerAccounts(s).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => this.keplerAccounts.set(r), error: () => this.keplerAccounts.set([]),
    });
  }

  // ── Admin ──
  openAdmin(): void { this.goView('admin'); }

  private ok(summary: string): void { this.toast.add({ severity: 'success', summary, life: 1500 }); }

  patchAccount(a: BankAccount, patch: Partial<BankAccount>): void {
    this.accounts.update((as) => as.map((x) => x.id === a.id ? { ...x, ...patch } : x));
    this.api.updateAccount(a.id, patch).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: () => this.ok('Cuenta actualizada'), error: () => this.fail('No se pudo actualizar la cuenta.') });
  }
  addAccount(p: { bank: string; account_label: string; alias: string; kind: string; kepler_link: string }): void {
    if (this.addingAcct()) return;
    if (!p.bank || !p.account_label) { this.fail('Banco y cuenta requeridos.'); return; }
    this.addingAcct.set(true);
    this.api.createAccount({ bank: p.bank, account_label: p.account_label, alias: p.alias || null, kind: p.kind, kepler_link: p.kepler_link || null } as any)
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: () => { this.addingAcct.set(false); this.api.accounts().pipe(takeUntilDestroyed(this.destroyRef)).subscribe((as) => this.accounts.set(as)); this.ok('Cuenta agregada'); },
        error: () => { this.addingAcct.set(false); this.fail('No se pudo agregar la cuenta.'); },
      });
  }

  private fail(msg: string): void {
    this.loading.set(false);
    this.toast.add({ severity: 'error', summary: 'Error', detail: msg, life: 4000 });
  }
}
