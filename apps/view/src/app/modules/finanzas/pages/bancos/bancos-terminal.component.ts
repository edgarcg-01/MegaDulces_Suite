import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, signal } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { TableModule } from 'primeng/table';
import { InputTextModule } from 'primeng/inputtext';
import { IconFieldModule } from 'primeng/iconfield';
import { InputIconModule } from 'primeng/inputicon';
import type {
  CobroDobleTerminalDto, CobrosTerminalKeplerDto, CorteCobradoDeMasDto, DiaDetenidoDto, EscrituraCobroTerminalDto, ReglaCobroDobleDto,
} from '@megadulces/contracts';

import { LoadStateComponent } from '../../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../../shared/components/freshness-pill/freshness-pill.component';
import { MetricStripComponent } from '../../../../shared/components/metric-strip/metric-strip.component';
import { SidePeekComponent } from '../../../../shared/components/side-peek/side-peek.component';
import { SegmentedComponent } from '../../../../shared/components/segmented/segmented.component';
import { ContextHelpComponent } from '../../../../shared/context-help/context-help.component';
import { CobrosTerminalKeplerApi } from '../../cobros-terminal-kepler.service';
import {
  cifras, cobrosDeLaTiendaEnPalabras, cobrosDobles, conteos, cortesDeMasParaLaTienda, cortesQueCorrigeLaSuite, estadoEnPalabras, filasDetenidos, filasEscrituras, lineaDeConfiguracion, lineaDelCalendario, motivoEnPalabras, paraAtender, pruebaEnPalabras,
  depositosEnPalabras, rangoDelPeriodo, respuesta, sucursal, vistaPorDefecto, type VistaTerminal,
} from './bancos-terminal';
import { dmShort, dmy } from './bancos-shared';
import { BANCOS_STYLES } from './bancos.styles';

/** Hoy en la zona de las sucursales, `YYYY-MM-DD`. */
const hoyMx = (): string => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());

type Seleccion ={ tipo: 'escritura'; x: EscrituraCobroTerminalDto } | { tipo: 'dia'; x: DiaDetenidoDto } | { tipo: 'doble'; x: CobroDobleTerminalDto }
  | { tipo: 'corte'; x: CorteCobradoDeMasDto };

const REGLA_EN_PALABRAS: Record<ReglaCobroDobleDto, string> = {
  mismo_importe: 'la tienda tecleó un cobro por el mismo importe',
  sumado: 'la tienda tecleó un cobro por este depósito sumado con otros',
  rotulo_en_el_corte: 'la tienda aplicó un cobro rotulado «tarjeta» a un corte de ese día',
};

/**
 * `[CB.104]` Bancos › Contra Kepler › **Cobros de tarjeta**: ¿qué cobro de tarjeta de las tiendas pide que alguien
 * haga algo?
 *
 * Diseño escrito antes de la plantilla: FASE_CB_ANEXO_DEPOSITOS_DE_TERMINAL.md §4 C3 (los doce pasos de `diseno`).
 * Primario = lo que pide a una persona (cobros dobles, para atender —con los cortes cobrados de más, `[CB.103.6]`—) y cuánto escribió la Suite · secundario = la franja
 * de cifras · terciario = las dos listas y su panel. La Suite escribe SOLA: aquí no hay botón de escribir.
 */
@Component({
  selector: 'bancos-terminal',
  standalone: true,
  imports: [CurrencyPipe, FormsModule, TableModule, InputTextModule, IconFieldModule, InputIconModule, LoadStateComponent, FreshnessPillComponent,
    MetricStripComponent, SidePeekComponent, SegmentedComponent, ContextHelpComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-load-state [loading]="loading()" [error]="error()" (retry)="cargar()"
                    [isEmpty]="!!data() && !data()!.resumen.depositos && !data()!.escrituras.length"
                    emptyTitle="El banco no muestra depósitos de terminal en este mes"
                    emptyHint="Salen de la descarga del banco: si falta un mes de alguna cuenta, súbelo en Estados de cuenta.">
      @if (data(); as d) {
        <!-- primario 1: los cobros dobles, si hay. Es lo único que deja dinero mal en Kepler -->
        @if (dobles()?.length) {
          <section id="ct-dobles" class="ct-dobles" aria-labelledby="ct-dobles-t" tabindex="-1">
            <h4 id="ct-dobles-t" class="fb-card-title ct-mal-t">
              <i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
              {{ dobles()!.length === 1 ? '1 cobro doble' : dobles()!.length + ' cobros dobles' }}
              <span class="ct-dobles-que">· la Suite y la tienda cobraron el mismo depósito: cancela uno en Kepler</span>
            </h4>
            <ul class="ct-lista">
              @for (x of dobles()!; track x.renglon_banco) {
                <li class="ct-item ct-item--bad">
                  <span class="ct-item-c">{{ suc(x.sucursal) }}</span>
                  <span class="ct-item-d mono">venta {{ dm(x.dia_venta) }}</span>
                  <span class="ct-item-i mono">{{ x.importe_con_impuestos | currency:'MXN':'symbol-narrow':'1.2-2' }}</span>
                  <span class="ct-item-m">Suite {{ x.folio_suite }} · tienda
                    @for (c of x.cobros_de_la_tienda; track c.folio; let ultimo = $last) {
                      {{ c.folio }} ({{ c.importe_con_impuestos | currency:'MXN':'symbol-narrow':'1.2-2' }}){{ ultimo ? '' : ', ' }}
                    }
                  </span>
                  <button type="button" class="p-button p-button-text p-button-sm ct-ver" (click)="sel.set({ tipo: 'doble', x })"
                          [attr.aria-label]="'Ver el cobro doble de ' + suc(x.sucursal) + ' del ' + dm(x.dia_venta)">Ver</button>
                </li>
              }
            </ul>
          </section>
        }

        <!-- primario 2: la respuesta, y dónde escribe la Suite -->
        <section class="ct-head" aria-labelledby="ct-titulo">
          <h3 id="ct-titulo" class="ct-q">Cobros de tarjeta de las tiendas <app-context-help topic="bancos_cobros_terminal" /></h3>
          <p class="ct-primary">
            @if (r().escritos === null) {
              No se sabe cuántos escribió la Suite
            } @else {
              <span class="mono">{{ r().escritos }}</span> {{ r().escritos === 1 ? 'cobro escrito' : 'cobros escritos' }} por la Suite en Kepler
            }
            <span class="ct-sub">· probó el día de venta de {{ r().probados }} de {{ r().depositos }} depósitos{{ r().yaTecleados ? '; la tienda ya tecleó ' + r().yaTecleados : '' }}</span>
          </p>
          <p class="ct-secondary muted" [class.ct-apagada]="!linea().encendida">
            <i class="pi" [class.pi-sync]="linea().encendida" [class.pi-power-off]="!linea().encendida" aria-hidden="true"></i>
            {{ linea().texto }}
            <app-freshness-pill measures="fetch" [since]="leidoEn()" label="leído" [staleAfterSec]="900" />
          </p>
          @if (calendario(); as c) {
            <p class="ct-secondary muted" [class.ct-apagada]="c.aviso">
              <i class="pi" [class.pi-calendar]="!c.aviso" [class.pi-exclamation-circle]="c.aviso" aria-hidden="true"></i>
              {{ c.texto }}
            </p>
          }
          @if (deMasDeLaSuite()) {
            <p class="ct-secondary muted"><i class="pi pi-sync" aria-hidden="true"></i>
              La Suite corrige sola {{ deMasDeLaSuite() === 1 ? '1 corte cobrado de más' : deMasDeLaSuite() + ' cortes cobrados de más' }} con la siguiente carga del banco.</p>
          }
          @if (dobles() === null) {
            <p class="ct-secondary ct-mal">No se sabe si hay cobros dobles: la bitácora de la Suite no existe en esta base.</p>
          }
        </section>

        <!-- primario 3: lo que pide a una persona -->
        @if (deMas()?.length || atender().rechazos.length || atender().enDuda.length || atender().dias.length) {
          <section class="ct-atender" aria-labelledby="ct-atender-t">
            <h4 id="ct-atender-t" class="fb-card-title">Para atender
              <span class="muted">· {{ (deMas()?.length ?? 0) + atender().rechazos.length + atender().enDuda.length + atender().dias.length }}</span></h4>
            <ul class="ct-lista">
              @for (x of deMas() ?? []; track x.sucursal + x.corte) {
                <li class="ct-item ct-item--bad">
                  <span class="ct-item-c">{{ suc(x.sucursal) }}</span>
                  <span class="ct-item-d mono">venta {{ dm(x.dia_venta) }}</span>
                  <span class="ct-item-i mono">{{ x.de_mas_con_impuestos | currency:'MXN':'symbol-narrow':'1.2-2' }} de más</span>
                  <span class="ct-item-m">Corte {{ x.referencia }}: la tienda aplicó su efectivo encima de la tarjeta de la Suite · lo corrige la tienda en Kepler</span>
                  <button type="button" class="p-button p-button-text p-button-sm ct-ver" (click)="sel.set({ tipo: 'corte', x })"
                          [attr.aria-label]="'Ver el corte ' + x.referencia + ' de ' + suc(x.sucursal)">Ver</button>
                </li>
              }
              @for (e of atender().rechazos; track e.id) {
                <li class="ct-item ct-item--bad">
                  <span class="ct-item-c">{{ suc(e.sucursal) }}</span>
                  <span class="ct-item-d mono">banco {{ dm(e.fecha_banco) }}</span>
                  <span class="ct-item-i mono">{{ e.importe_con_impuestos | currency:'MXN':'symbol-narrow':'1.2-2' }}</span>
                  <span class="ct-item-m">{{ estado(e).texto }} · lo revisa Sistemas</span>
                  <button type="button" class="p-button p-button-text p-button-sm ct-ver" (click)="sel.set({ tipo: 'escritura', x: e })">Ver</button>
                </li>
              }
              @for (e of atender().enDuda; track e.id) {
                <li class="ct-item">
                  <span class="ct-item-c">{{ suc(e.sucursal) }}</span>
                  <span class="ct-item-d mono">banco {{ dm(e.fecha_banco) }}</span>
                  <span class="ct-item-i mono">{{ e.importe_con_impuestos | currency:'MXN':'symbol-narrow':'1.2-2' }}</span>
                  <span class="ct-item-m">{{ estado(e).texto }}</span>
                  <button type="button" class="p-button p-button-text p-button-sm ct-ver" (click)="sel.set({ tipo: 'escritura', x: e })">Ver</button>
                </li>
              }
              @for (x of atender().dias; track x.sucursal + x.dia) {
                <li class="ct-item">
                  <span class="ct-item-c">{{ suc(x.sucursal) }}</span>
                  <span class="ct-item-d mono">venta {{ dm(x.dia) }}</span>
                  @if (x.importe_con_impuestos != null) {
                    <span class="ct-item-i mono">{{ x.importe_con_impuestos | currency:'MXN':'symbol-narrow':'1.2-2' }} depositado</span>
                  }
                  <span class="ct-item-m">{{ motivo(x).texto }} · {{ motivo(x).quien }}</span>
                  <button type="button" class="p-button p-button-text p-button-sm ct-ver" (click)="sel.set({ tipo: 'dia', x })">Ver</button>
                </li>
              }
            </ul>
          </section>
        }

        <app-metric-strip [items]="lasCifras()" density="compact" ariaLabel="Cobros de tarjeta del mes por dónde están" [selected]="vista()" (drill)="drill($event)" />

        <!-- terciario: las dos listas del mes, lo más nuevo primero -->
        <section class="ct-sec" aria-labelledby="ct-lista-t">
          <h4 id="ct-lista-t" class="fb-card-title">{{ vista() === 'detenidos' ? 'Días que no se probaron' : 'Lo que hizo la Suite' }}
            <span class="muted">· {{ vista() === 'detenidos' ? dias().length : escrituras().length }}</span></h4>
          <div class="ct-barra">
            <app-segmented [options]="opciones()" [value]="vista()" ariaLabel="Qué ver" (valueChange)="elegida.set($any($event))" />
            <p-iconfield class="ct-buscar">
              <p-inputicon class="pi pi-search" />
              <input pInputText type="search" [ngModel]="busqueda()" (ngModelChange)="busqueda.set($event)" enterkeyhint="search" autocomplete="off"
                     placeholder="Sucursal, folio, importe o motivo" aria-label="Buscar cobros de tarjeta" />
            </p-iconfield>
          </div>
          <div class="card-premium card-flat fb-tablewrap dt-scope">
            @if (vista() === 'detenidos') {
              <p-table [value]="dias()" size="small" class="surf-table surf-table--plain dt-stack" [rowHover]="true" [paginator]="dias().length > 50" [rows]="50">
                <ng-template #header>
                  <tr>
                    <th class="col-w6">Venta</th><th class="col-w8">Sucursal</th><th>Por qué no se probó</th><th>Quién lo destraba</th>
                    <th class="comm-num col-w8">Tarjeta del POS con impuestos</th><th class="comm-num col-w6">Depósitos</th>
                  </tr>
                </ng-template>
                <ng-template #body let-x>
                  <tr class="fb-row-click" tabindex="0" [attr.aria-label]="'Ver el día ' + dm(x.dia) + ' de ' + suc(x.sucursal)"
                      (click)="sel.set({ tipo: 'dia', x })" (keyup.enter)="sel.set({ tipo: 'dia', x })">
                    <td data-label="Venta" class="mono">{{ dm(x.dia) }}</td>
                    <td data-label="Sucursal">{{ suc(x.sucursal) }}</td>
                    <td data-label="Por qué" class="ct-evid">{{ motivo(x).texto }}</td>
                    <td data-label="Quién" class="ct-evid" [attr.data-arreglo]="motivo(x).arreglo">{{ motivo(x).quien }}</td>
                    <td data-label="Tarjeta del POS" class="comm-num">{{ x.tarjeta_del_dia_con_impuestos != null ? (x.tarjeta_del_dia_con_impuestos | currency:'MXN':'symbol-narrow':'1.2-2') : '—' }}</td>
                    <td data-label="Depósitos" class="comm-num" [class.ct-candidatos]="x.renglones_son === 'candidatos'">{{ deps(x) }}</td>
                  </tr>
                </ng-template>
                <ng-template #emptymessage><tr><td colspan="6"><div class="surf-empty"><p>Ningún día detenido con esa búsqueda.</p></div></td></tr></ng-template>
              </p-table>
            } @else {
              <p-table [value]="escrituras()" dataKey="id" size="small" class="surf-table surf-table--plain dt-stack" [rowHover]="true"
                       [paginator]="escrituras().length > 50" [rows]="50">
                <ng-template #header>
                  <tr>
                    <th class="col-w6">Banco</th><th class="col-w8">Sucursal</th><th class="col-w6">Venta</th>
                    <th class="comm-num col-w8">Importe con impuestos</th><th>En Kepler</th>
                  </tr>
                </ng-template>
                <ng-template #body let-e>
                  <tr class="fb-row-click" tabindex="0" [attr.aria-label]="'Ver el depósito del ' + dm(e.fecha_banco) + ' de ' + suc(e.sucursal)"
                      (click)="sel.set({ tipo: 'escritura', x: e })" (keyup.enter)="sel.set({ tipo: 'escritura', x: e })">
                    <td data-label="Banco" class="mono">{{ dm(e.fecha_banco) }}</td>
                    <td data-label="Sucursal">{{ suc(e.sucursal) }}</td>
                    <td data-label="Venta" class="mono">{{ dm(e.dia_venta) }}</td>
                    <td data-label="Importe" class="comm-num">{{ e.importe_con_impuestos | currency:'MXN':'symbol-narrow':'1.2-2' }}</td>
                    <td data-label="En Kepler" class="ct-estado" [attr.data-tono]="estado(e).tono">
                      <i class="pi" aria-hidden="true" [class.pi-check-circle]="estado(e).tono === 'ok'" [class.pi-clock]="estado(e).tono === 'warn' || estado(e).tono === 'muted'"
                         [class.pi-exclamation-triangle]="estado(e).tono === 'bad'"></i> {{ estado(e).texto }}
                    </td>
                  </tr>
                </ng-template>
                <ng-template #emptymessage><tr><td colspan="5"><div class="surf-empty"><p>{{ vacioDeEscrituras() }}</p></div></td></tr></ng-template>
              </p-table>
            }
          </div>
        </section>
      }
    </app-load-state>

    <!-- El detalle, al lado (no en un modal) -->
    <app-side-peek [open]="!!sel()" (openChange)="$event || sel.set(null)" [title]="tituloPanel()" [subtitle]="subtituloPanel()">
      @if (sel(); as s) {
        @switch (s.tipo) {
          @case ('escritura') {
            <h5 class="fb-pnl-title">Qué pasó</h5>
            <p class="ct-nota">{{ estado(s.x).texto }}</p>
            @if (s.x.nota) { <p class="ct-nota muted">{{ s.x.nota }}</p> }
            <dl class="ct-dl">
              <dt>Depósito del banco</dt><dd class="mono">{{ dmLargo(s.x.fecha_banco) }} · {{ s.x.importe_con_impuestos | currency:'MXN':'symbol-narrow':'1.2-2' }} con impuestos</dd>
              <dt>Día de venta</dt><dd class="mono">{{ dmLargo(s.x.dia_venta) }}</dd>
              @if (prueba(s.x); as p) { <dt>Día probado con</dt><dd>{{ p }}</dd> }
              <dt>Folio del U-A-5</dt><dd class="mono">{{ s.x.folio ?? 'todavía no tiene' }}</dd>
              <dt>Póliza</dt><dd class="mono">{{ s.x.poliza ?? 'todavía no tiene' }}</dd>
              <dt>Referencia en Kepler</dt><dd class="mono">{{ s.x.referencia }}</dd>
              <dt>Cuenta en Kepler</dt><dd class="mono">{{ s.x.cuenta }}</dd>
              <dt>Intentos</dt><dd class="mono">{{ s.x.intentos }}</dd>
              @if (s.x.escrito_en) { <dt>Escrito</dt><dd class="mono">{{ fechaHora(s.x.escrito_en) }}</dd> }
            </dl>
            <h5 class="fb-pnl-title">Dónde está el documento</h5>
            <p class="ct-nota">En el Kepler de {{ suc(s.x.sucursal) }}: el U-A-5 {{ s.x.folio ?? '(sin folio todavía)' }}, con la referencia {{ s.x.referencia }}.
              El cobro de terminal no lleva PDF ni CFDI.</p>
          }
          @case ('dia') {
            <h5 class="fb-pnl-title">Por qué no se probó</h5>
            <p class="ct-nota">{{ motivo(s.x).texto }}: {{ s.x.detalle }}.</p>
            <p class="ct-nota muted">{{ motivo(s.x).quien }}.</p>
            @if (s.x.tarjeta_del_dia_con_impuestos != null) {
              <p class="ct-nota">El POS registró {{ s.x.tarjeta_del_dia_con_impuestos | currency:'MXN':'symbol-narrow':'1.2-2' }} de tarjeta ese día (con impuestos).</p>
            }
            @if (s.x.renglones_son === 'candidatos') {
              <h5 class="fb-pnl-title">Los depósitos candidatos · {{ s.x.depositos }}</h5>
              <p class="ct-nota muted">Los de los cinco días siguientes, entre los que se buscó la tarjeta de este día. Los mismos depósitos son candidatos de los días vecinos: no son de este día ni se suman.</p>
            } @else if (s.x.renglones_son === 'del_dia') {
              <h5 class="fb-pnl-title">Los depósitos del día · {{ s.x.depositos }} · {{ s.x.importe_con_impuestos | currency:'MXN':'symbol-narrow':'1.2-2' }} con impuestos</h5>
            }
            @if (s.x.renglones.length) {
              <ul class="ct-deps">
                @for (r of s.x.renglones; track r.renglon_banco) {
                  <li><span class="mono">{{ dm(r.fecha_banco) }}</span> <span>{{ r.cuenta }} · {{ r.clase }}</span>
                    <span class="mono">{{ r.importe_con_impuestos | currency:'MXN':'symbol-narrow':'1.2-2' }}</span></li>
                }
              </ul>
            } @else {
              <p class="ct-nota muted">El día se detuvo antes de buscar sus depósitos.</p>
            }
          }
          @case ('doble') {
            <h5 class="fb-pnl-title">Qué se vio</h5>
            <p class="ct-nota">{{ regla(s.x.regla) }}: {{ s.x.detalle }}.</p>
            <dl class="ct-dl">
              <dt>Depósito del banco</dt><dd class="mono">{{ dmLargo(s.x.fecha_banco) }} · {{ s.x.importe_con_impuestos | currency:'MXN':'symbol-narrow':'1.2-2' }} con impuestos</dd>
              <dt>Día de venta</dt><dd class="mono">{{ dmLargo(s.x.dia_venta) }}</dd>
              <dt>Cobro de la Suite</dt><dd class="mono">U-A-5 {{ s.x.folio_suite }} de {{ suc(s.x.sucursal) }}</dd>
              @for (c of s.x.cobros_de_la_tienda; track c.folio) {
                <dt>Cobro de la tienda</dt><dd class="mono">U-A-5 {{ c.folio }} de {{ suc(c.sucursal) }} · {{ c.importe_con_impuestos | currency:'MXN':'symbol-narrow':'1.2-2' }} con impuestos</dd>
              }
            </dl>
            <h5 class="fb-pnl-title">Qué hacer</h5>
            <p class="ct-nota">Si los dos cobran el mismo depósito, cancela uno en Kepler (cancelar es un acto de Kepler: la Suite no borra nada).
              Si el importe coincide por azar y son depósitos distintos, no hay nada que hacer.</p>
          }
          @case ('corte') {
            <h5 class="fb-pnl-title">Qué pasó</h5>
            <p class="ct-nota">La Suite le aplicó {{ s.x.tarjeta_suite_con_impuestos | currency:'MXN':'symbol-narrow':'1.2-2' }} de tarjeta y la tienda le aplicó
              {{ cobrosTienda(s.x) }}, sobre un corte de {{ s.x.importe_con_impuestos | currency:'MXN':'symbol-narrow':'1.2-2' }}.</p>
            <dl class="ct-dl">
              <dt>Corte</dt><dd class="mono">{{ s.x.corte }} · {{ s.x.referencia }}</dd>
              <dt>Día de venta</dt><dd class="mono">{{ s.x.dia_venta ? dmLargo(s.x.dia_venta) : '—' }}</dd>
              <dt>Importe del corte</dt><dd class="mono">{{ s.x.importe_con_impuestos | currency:'MXN':'symbol-narrow':'1.2-2' }} con impuestos</dd>
              <dt>Aplicado</dt><dd class="mono">{{ s.x.aplicado_con_impuestos | currency:'MXN':'symbol-narrow':'1.2-2' }} con impuestos</dd>
              <dt>Cobro de la Suite</dt><dd class="mono">U-A-5 {{ s.x.folios_suite.join(', ') }} · {{ s.x.tarjeta_suite_con_impuestos | currency:'MXN':'symbol-narrow':'1.2-2' }} de tarjeta</dd>
              @for (c of s.x.cobros_de_la_tienda; track c.documento + c.folio) {
                <dt>Cobro de la tienda</dt><dd class="mono">{{ c.documento }} {{ c.folio }} · {{ c.aplicado_con_impuestos | currency:'MXN':'symbol-narrow':'1.2-2' }} · {{ c.referencia || '—' }}</dd>
              }
            </dl>
            <h5 class="fb-pnl-title">Qué hacer</h5>
            <p class="ct-nota">En el Kepler de {{ suc(s.x.sucursal) }}, deja en este corte sólo el efectivo y aplica los {{ s.x.de_mas_con_impuestos | currency:'MXN':'symbol-narrow':'1.2-2' }} a la caja de ese día que quedó debiendo.</p>
            @if (s.x.correccion?.motivo) { <p class="ct-nota muted">La Suite no lo corrige sola: {{ s.x.correccion.motivo }}.</p> }
          }
        }
      }
    </app-side-peek>
  `,
  styles: [BANCOS_STYLES, `
    :host { display: block; container-type: inline-size; }
    .ct-head { margin-bottom: var(--sp-3); }
    .ct-q { margin: 0 0 var(--sp-1); font-size: var(--fs-sm); font-weight: 600; color: var(--text-muted); display: flex; align-items: center; gap: var(--sp-1); }
    .ct-primary { margin: 0; font-size: var(--fs-xl); font-weight: 700; color: var(--text-main); font-variant-numeric: tabular-nums; }
    .ct-sub { font-size: var(--fs-body); font-weight: 400; color: var(--text-muted); }
    .ct-secondary { margin: var(--sp-1) 0 0; font-size: var(--fs-sm); display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-1); }
    /* Texto de aviso con su par legible: warn-soft-fg (el warn-fg suelto es para iconos y bordes). */
    .ct-apagada { color: var(--warn-soft-fg); }
    .ct-mal { color: var(--bad-fg); }
    .ct-dobles, .ct-atender { border: 1px solid var(--border-color); border-radius: var(--r-md); padding: var(--sp-3); margin-bottom: var(--sp-3); }
    .ct-dobles { border-color: var(--bad-fg); }
    .ct-dobles:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    .ct-mal-t { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-1); }
    .ct-mal-t .pi { color: var(--bad-fg); }
    .ct-dobles-que { font-weight: 400; color: var(--text-muted); }
    .ct-lista { list-style: none; margin: var(--sp-2) 0 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-2); }
    .ct-item { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--sp-1) var(--sp-3); font-size: var(--fs-sm);
               border-left: 2px solid var(--warn-fg); padding-left: var(--sp-2); }
    /* El color no es el único portador: lo que pasa va escrito en el renglón. */
    .ct-item--bad { border-left-color: var(--bad-fg); }
    .ct-item-c { font-weight: 600; color: var(--text-main); }
    .ct-item-d { color: var(--text-muted); }
    .ct-item-i { font-variant-numeric: tabular-nums; }
    .ct-item-m { color: var(--text-muted); flex: 1 1 16rem; }
    .ct-nota { font-size: var(--fs-sm); margin: 0 0 var(--sp-2); }
    .ct-sec { margin-top: var(--sp-4); }
    .ct-barra { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--sp-2); margin-bottom: var(--sp-2); }
    .ct-buscar { flex: 0 1 22rem; min-width: 0; }
    .ct-buscar input { width: 100%; }
    .ct-evid { font-size: var(--fs-sm); color: var(--text-muted); }
    .ct-evid[data-arreglo="persona"] { color: var(--text-main); }
    .ct-candidatos { color: var(--text-muted); }
    .ct-estado { font-size: var(--fs-sm); }
    .ct-estado[data-tono="ok"] i { color: var(--ok-fg); }
    .ct-estado[data-tono="warn"] i { color: var(--warn-fg); }
    .ct-estado[data-tono="bad"] i { color: var(--bad-fg); }
    .ct-dl { display: grid; grid-template-columns: minmax(8rem, auto) 1fr; gap: var(--sp-1) var(--sp-3); margin: 0 0 var(--sp-3); font-size: var(--fs-sm); }
    .ct-dl dt { color: var(--text-muted); }
    .ct-dl dd { margin: 0; word-break: break-word; }
    .ct-deps { list-style: none; margin: 0 0 var(--sp-3); padding: 0; font-size: var(--fs-sm); display: flex; flex-direction: column; gap: var(--sp-1); }
    .ct-deps li { display: flex; flex-wrap: wrap; gap: var(--sp-1) var(--sp-3); }
    @media (pointer: coarse) {
      .ct-ver { min-height: var(--tap-min); }
    }
  `],
})
export class BancosTerminalComponent {
  private readonly api = inject(CobrosTerminalKeplerApi);
  private readonly destroyRef = inject(DestroyRef);

  /** El periodo de Bancos, `YYYY-MM`. */
  readonly periodo = input<string>('');

  readonly data = signal<CobrosTerminalKeplerDto | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly leidoEn = signal<Date | null>(null);
  /** La vista que eligió la persona; `null` = la de por defecto (lo que tiene contenido). */
  readonly elegida = signal<VistaTerminal | null>(null);
  readonly busqueda = signal('');
  readonly sel = signal<Seleccion | null>(null);

  readonly vista = computed<VistaTerminal>(() => { const d = this.data(); return this.elegida() ?? (d ? vistaPorDefecto(d) : 'detenidos'); });
  readonly r = computed(() => { const d = this.data(); return d ? respuesta(d) : { escritos: null, probados: 0, depositos: 0, yaTecleados: 0 }; });
  readonly linea = computed(() => { const d = this.data(); return d ? lineaDeConfiguracion(d) : { texto: '', encendida: false }; });
  /** `[CB.136.1]` Con qué se prueba el día y hasta cuándo; avisa antes de que el calendario del banco se acabe. */
  readonly calendario = computed(() => { const d = this.data(); return d ? lineaDelCalendario(d, hoyMx()) : null; });
  readonly dobles = computed(() => { const d = this.data(); return d ? cobrosDobles(d) : []; });
  /** `[CB.103.6]` Los cortes cobrados de más: van primero en «Para atender» (dejan dinero mal aplicado en Kepler). */
  readonly deMas = computed(() => { const d = this.data(); return d ? cortesDeMasParaLaTienda(d) : []; });
  /** `[CB.103.7]` Los que la Suite corrige sola: una línea, no trabajo de nadie. */
  readonly deMasDeLaSuite = computed(() => { const d = this.data(); return d ? cortesQueCorrigeLaSuite(d) : 0; });
  readonly atender = computed(() => { const d = this.data(); return d ? paraAtender(d) : { rechazos: [], enDuda: [], dias: [] }; });
  readonly lasCifras = computed(() => { const d = this.data(); return d ? cifras(d) : []; });
  readonly escrituras = computed(() => { const d = this.data(); return d ? filasEscrituras(d, this.vista(), this.busqueda()) : []; });
  readonly dias = computed(() => { const d = this.data(); return d ? filasDetenidos(d, this.busqueda()) : []; });
  readonly opciones = computed(() => {
    const d = this.data();
    const n = d ? conteos(d) : { escritos: 0, cedidos: 0, otros: 0, detenidos: 0 };
    return [
      { label: 'Escritos por la Suite', value: 'escritos', count: n.escritos },
      { label: 'Cedidos a la tienda', value: 'cedidos', count: n.cedidos },
      { label: 'Rechazados y pendientes', value: 'otros', count: n.otros },
      { label: 'Días detenidos', value: 'detenidos', count: n.detenidos },
    ];
  });
  readonly vacioDeEscrituras = computed(() => {
    if (this.busqueda().trim()) return 'Nada con esa búsqueda.';
    if (this.vista() === 'escritos') return this.linea().encendida ? 'La Suite todavía no escribe ningún cobro en este mes.' : 'La Suite no escribe nada mientras la escritura esté apagada.';
    if (this.vista() === 'cedidos') return 'Ningún depósito que la Suite iba a escribir lo tenía ya la tienda.';
    return 'Ningún depósito rechazado ni pendiente.';
  });
  readonly tituloPanel = computed(() => {
    const s = this.sel();
    if (!s) return 'Cobro de tarjeta';
    if (s.tipo === 'dia') return `${this.suc(s.x.sucursal)} · venta del ${this.dmLargo(s.x.dia)}`;
    if (s.tipo === 'corte') return `${this.suc(s.x.sucursal)} · corte ${s.x.referencia}`;
    return `${this.suc(s.x.sucursal)} · depósito del ${this.dmLargo(s.x.fecha_banco)}`;
  });
  readonly subtituloPanel = computed(() => {
    const s = this.sel();
    if (!s) return '';
    if (s.tipo === 'dia') {
      return s.x.tarjeta_del_dia_con_impuestos != null ? `tarjeta del POS ${this.dinero(s.x.tarjeta_del_dia_con_impuestos)} con impuestos` : this.motivo(s.x).texto;
    }
    if (s.tipo === 'doble') return `${this.dinero(s.x.importe_con_impuestos)} con impuestos · cobro doble`;
    if (s.tipo === 'corte') return `${this.dinero(s.x.de_mas_con_impuestos)} con impuestos cobrados de más`;
    return `${this.dinero(s.x.importe_con_impuestos)} con impuestos · ${this.estado(s.x).texto}`;
  });

  constructor() {
    effect(() => { if (/^\d{4}-\d{2}$/.test(this.periodo())) this.cargar(); });
  }

  cargar(): void {
    const rango = rangoDelPeriodo(this.periodo(), new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date()));
    if (!rango) return;
    this.loading.set(true);
    this.error.set(null);
    this.api.leer(rango.desde, rango.hasta).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => { this.data.set(d); this.leidoEn.set(new Date()); this.loading.set(false); },
      error: () => { this.error.set('No se pudieron leer los cobros de tarjeta.'); this.loading.set(false); },
    });
  }

  drill(k: string): void {
    if (k === 'dobles') { document.getElementById('ct-dobles')?.focus(); return; }
    if (k === 'escritos' || k === 'cedidos' || k === 'detenidos' || k === 'otros') this.elegida.set(k);
  }
  suc(c: string): string { return sucursal(c); }
  estado(e: EscrituraCobroTerminalDto) { return estadoEnPalabras(e); }
  prueba(e: EscrituraCobroTerminalDto): string | null { return pruebaEnPalabras(e); }
  motivo(x: DiaDetenidoDto) { return motivoEnPalabras(x.motivo); }
  deps(x: DiaDetenidoDto): string { return depositosEnPalabras(x); }
  regla(r: ReglaCobroDobleDto): string { return REGLA_EN_PALABRAS[r] ?? r; }
  cobrosTienda(x: CorteCobradoDeMasDto): string { return cobrosDeLaTiendaEnPalabras(x); }
  dm(v: string | null | undefined): string { return v ? dmShort(v) : '—'; }
  dmLargo(v: string): string { return dmy(v); }
  fechaHora(iso: string): string {
    return new Intl.DateTimeFormat('es-MX', { timeZone: 'America/Mexico_City', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
  }
  private dinero(n: number): string { return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(n); }
}
