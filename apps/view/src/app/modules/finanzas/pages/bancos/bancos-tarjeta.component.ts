import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { CurrencyPipe, Location } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TableModule } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { IconFieldModule } from 'primeng/iconfield';
import { InputIconModule } from 'primeng/inputicon';
import { RadioButtonModule } from 'primeng/radiobutton';
import { SelectModule } from 'primeng/select';
import type { CompraTarjetaConEscrituraDto, ComprasTarjetaDto, ParteRepartoDto, TarjetaDeEmpresaDto, TarjetasDeEmpresaDto } from '@megadulces/contracts';

import { AuthService } from '../../../../core/services/auth.service';
import { Permission } from '../../../../core/constants/permissions';
import { LoadStateComponent } from '../../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../../shared/components/freshness-pill/freshness-pill.component';
import { MetricStripComponent } from '../../../../shared/components/metric-strip/metric-strip.component';
import { SegmentedComponent, type SegOption } from '../../../../shared/components/segmented/segmented.component';
import { SidePeekComponent } from '../../../../shared/components/side-peek/side-peek.component';
import { motivoHttp } from '../../../almacen/shared/http-motivo';
import { ComprasTarjetaApi } from '../../compras-tarjeta.service';
import { TarjetasEmpresaApi } from '../../tarjetas-empresa.service';
import {
  MESES_DE_HISTORIA, alCambiarSucursal, cifras, comoSeEscribio, cuerpo, deDondeSaleLaPropuesta, deFinanzas, dinero, distintivoDeReparto, dmy, eleccionCambio,
  eleccionInicial, eleccionTrasRecargar, encabezadoDeOpciones, enCamino, escritas, escrituraVisible, estadoDeCuentaHasta, facturaEnUnaLinea,
  facturaEnLaCelda, facturaFaltante, facturasPosibles, faltantes, filtrarPendientes, formasEnSucursal, lineaDeConfiguracion, motivoDeConfirmacion,
  ofrecerSinFactura, opcionesSinRepetir, partesElegidas, pendientes, propuestaVisible, porQueFinanzas, rangoDeLaBandeja, repartoEnUnaLinea, seEscribiraSolaConLaFactura,
  sucursal, sucursalDe, tarjetaDeLaCompra, textoDeBusqueda, textoDelConcepto, type Eleccion, type Escrita, type Pendiente, type VistaTarjeta,
} from './bancos-tarjeta';
import { BANCOS_STYLES } from './bancos.styles';
import { TARJETA_STYLES } from './bancos-tarjeta.styles';
import { claveDe, conTarjeta, loQueQuedo, sinConfirmar } from './bancos-tarjetas';
import { BancosTarjetasComponent } from './bancos-tarjetas.component';

type Seccion = 'compras' | 'tarjetas';
type Seleccion = { tipo: 'pendiente'; p: Pendiente } | { tipo: 'escrita'; x: Escrita } | { tipo: 'finanzas'; c: CompraTarjetaConEscrituraDto };

/**
 * `[CB.113]` Bancos › Contra Kepler › **Compras con tarjeta** — tipo `bandeja`: ¿qué compras con tarjeta me toca
 * resolver para que se escriban?
 *
 * Diseño: FASE_CB_ANEXO_COMPRAS_CON_TARJETA.md §4 C3 (los doce pasos de `diseno`), corregido con la auditoría de un agente
 * nuevo. Primario = cuántas esperan a una persona · secundario = la lista, la más vieja primero, con lo que le falta ·
 * terciario = la ventana (lo que ya se sabe, elegido de entrada). Lo escrito y lo de Finanzas, a un clic en la tira.
 *
 * `[CB.118]` Arriba se escoge entre las **Compras** y las **Tarjetas** (qué es cada una y quién la trae): son dos preguntas, y
 * las tarjetas viven en su propia vista. Desde una compra se va a confirmar su tarjeta y se regresa a la misma compra.
 */
@Component({
  selector: 'bancos-tarjeta',
  standalone: true,
  imports: [CurrencyPipe, FormsModule, RouterLink, TableModule, ButtonModule, InputTextModule, IconFieldModule, InputIconModule, RadioButtonModule, SelectModule,
    LoadStateComponent, FreshnessPillComponent, MetricStripComponent, SegmentedComponent, SidePeekComponent, BancosTarjetasComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-segmented class="tj-seccion" [options]="secciones()" [value]="seccion()" ariaLabel="Ver las compras o las tarjetas" (valueChange)="irA($any($event))" />

    @if (seccion() === 'tarjetas') {
      <bancos-tarjetas [lista]="tarjetas()" [loading]="cargandoTarjetas()" [error]="errorTarjetas()" [puede]="puedeResolver()" [entrarEn]="enPausa()?.clave ?? null" [volverA]="enPausa()?.nombre ?? null"
                       [busqueda]="busquedaTarjetas()" (busquedaChange)="buscarTarjetas($event)" (reintentar)="cargarTarjetas()" (guardada)="tarjetaGuardada($event)" (volver)="volverALaCompra()" />
    }

    <app-load-state [hidden]="seccion() !== 'compras'" [loading]="loading()" [error]="errorMostrado()" (retry)="cargar()"
                    [isEmpty]="!!data() && data()!.medido && !data()!.compras.length"
                    emptyTitle="El estado de cuenta de la tarjeta no trae compras en estos tres meses"
                    emptyHint="Si falta, súbelo en Estados de cuenta.">
      @if (data(); as d) {
        <section class="tj-head" aria-labelledby="tj-titulo">
          <h3 id="tj-titulo" class="tj-q">Compras con tarjeta · gasolina y casetas · últimos tres meses</h3>
          <p class="tj-primary" id="tj-respuesta" tabindex="-1">
            @if (todos().length) {
              <span class="mono">{{ todos().length }}</span> {{ todos().length === 1 ? 'compra espera' : 'compras esperan' }} a una persona
              <span class="tj-sub">· {{ montoPendiente() | currency:'MXN':'symbol-narrow':'1.2-2' }} con impuestos · la más vieja del {{ fecha(todos()[0].compra.fecha_banco) }}</span>
            } @else {
              Nada pendiente
            }
          </p>
          <p class="tj-secondary muted" [class.tj-apagada]="!linea().encendida">
            <!-- El ícono va pegado a su texto: en angosto, solo en su renglón no dice nada. -->
            <span><i class="pi" [class.pi-sync]="linea().encendida" [class.pi-power-off]="!linea().encendida" aria-hidden="true"></i> {{ linea().texto }}</span>
            @if (enCaminoN()) { <span>· {{ enCaminoN() }} en camino a Kepler</span> }
            @if (hasta(); as h) { <app-freshness-pill measures="data" [since]="h + 'T12:00:00'" label="estado de cuenta" [staleAfterSec]="259200" /> }
          </p>
          @if (!puedeResolver() && todos().length) {
            <p class="tj-secondary muted">Resolver una compra pide la llave «Confirmar compras con tarjeta».</p>
          }
          <!-- Región viva fija: existe antes que su texto, para que el lector de pantalla lo anuncie. -->
          <p class="tj-msg" role="status" [class.tj-mal]="!!mensaje()?.mal">{{ !sel() ? (mensaje()?.texto ?? '') : '' }}</p>
        </section>

        <app-metric-strip [items]="lasCifras()" density="compact" ariaLabel="Compras con tarjeta de los últimos tres meses: qué lista ver" [selected]="vista()" (drill)="elegirVista($event)" />

        <section class="tj-sec" aria-labelledby="tj-lista-t">
          <div class="tj-barra">
            <h4 id="tj-lista-t" class="fb-card-title">{{ tituloLista() }}@if (cuentaLista(); as n) { <span class="muted">· {{ n }}</span> }</h4>
            <p-iconfield class="tj-buscar">
              <p-inputicon class="pi pi-search" />
              <input pInputText type="search" [ngModel]="busqueda()" (ngModelChange)="busqueda.set($event)" enterkeyhint="search" autocomplete="off"
                     [placeholder]="placeholderBusqueda()" aria-label="Buscar compras con tarjeta" />
            </p-iconfield>
          </div>
          <div class="card-premium card-flat fb-tablewrap dt-scope">
            @switch (vista()) {
              @case ('pendientes') {
                <p-table [value]="filas()" size="small" class="surf-table surf-table--plain dt-stack" [rowHover]="true" [paginator]="filas().length > 50" [rows]="50">
                  <ng-template #header>
                    <tr>
                      <th class="col-w6">Día del cargo</th><th>Comercio</th><th class="col-w8">Sucursal</th>
                      <th class="comm-num col-w8">Importe con impuestos</th><th>Qué le falta</th><th class="col-w6"><span class="sr-only">Acción</span></th>
                    </tr>
                  </ng-template>
                  <ng-template #body let-p>
                    <tr>
                      <td data-label="Día del cargo" class="mono">{{ fecha(p.compra.fecha_banco) }}</td>
                      <!-- Varias piezas en UN <div>: en la tabla apilada la celda es flex y las repartiría como columnas (dense-table.css). -->
                      <td data-label="Comercio"><div>{{ p.compra.compra?.comercio ?? '—' }}@if (p.compra.compra?.tarjeta) {<span class="muted"> · tarjeta {{ tarjeta(p.compra) }}</span>}</div></td>
                      <td data-label="Sucursal">{{ suc(sucDe(p.compra)) }}</td>
                      <td data-label="Importe con impuestos" class="comm-num">{{ p.compra.importe | currency:'MXN':'symbol-narrow':'1.2-2' }}</td>
                      <td data-label="Qué le falta" class="tj-motivo"><div>@if (p.tipo === 'en_duda' || p.tipo === 'corregir') {<i class="pi pi-exclamation-triangle tj-ico-mal" aria-hidden="true"></i> }{{ p.motivo }}</div></td>
                      <td class="dt-actions">
                        <button pButton type="button" class="p-button-sm p-button-text p-button-secondary tj-fila-btn" (click)="abrir(p)"
                                [attr.aria-label]="(puedeAqui(p) ? 'Resolver la compra de ' : 'Ver la compra de ') + (p.compra.compra?.comercio ?? '') + ' del ' + fecha(p.compra.fecha_banco)">
                          {{ puedeAqui(p) ? 'Resolver' : 'Ver' }}
                        </button>
                      </td>
                    </tr>
                  </ng-template>
                  <ng-template #emptymessage><tr><td colspan="6"><div class="surf-empty"><p>{{ busqueda().trim() ? 'Nada con esa búsqueda.' : 'Nada pendiente.' }}</p></div></td></tr></ng-template>
                </p-table>
              }
              @case ('escritas') {
                <p-table [value]="lasEscritas()" size="small" class="surf-table surf-table--plain dt-stack" [rowHover]="true" [paginator]="lasEscritas().length > 50" [rows]="50">
                  <ng-template #header>
                    <tr>
                      <th class="col-w6">Día del cargo</th><th>Comercio</th><th class="col-w8">Sucursal</th><th class="comm-num col-w8">Importe con impuestos</th>
                      <th>Reparto</th><th class="col-w6">Escrita</th><th class="col-w6">Gasto</th>
                    </tr>
                  </ng-template>
                  <ng-template #body let-x>
                    <tr class="fb-row-click" tabindex="0" [attr.aria-label]="'Ver la compra de ' + (x.compra.compra?.comercio ?? '') + ' del ' + fecha(x.compra.fecha_banco)"
                        (click)="ver({ tipo: 'escrita', x })" (keydown.enter)="ver({ tipo: 'escrita', x })" (keydown.space)="$event.preventDefault(); ver({ tipo: 'escrita', x })">
                      <td data-label="Día del cargo" class="mono">{{ fecha(x.compra.fecha_banco) }}</td>
                      <td data-label="Comercio">{{ x.compra.compra?.comercio ?? '—' }}</td>
                      <td data-label="Sucursal">{{ suc(x.escritura.sucursal) }}</td>
                      <td data-label="Importe con impuestos" class="comm-num">{{ x.compra.importe | currency:'MXN':'symbol-narrow':'1.2-2' }}</td>
                      <td data-label="Reparto" class="tj-motivo">{{ reparto(x.escritura.partes) }}</td>
                      <td data-label="Escrita">{{ comoSeEscribio(x).corto }}</td>
                      <td data-label="Gasto" class="mono">{{ x.escritura.gasto ?? '—' }}</td>
                    </tr>
                  </ng-template>
                  <ng-template #emptymessage><tr><td colspan="7"><div class="surf-empty"><p>{{ busqueda().trim() ? 'Nada con esa búsqueda.' : 'Ninguna compra escrita en estos tres meses.' }}</p></div></td></tr></ng-template>
                </p-table>
              }
              @case ('finanzas') {
                <p-table [value]="deFin()" size="small" class="surf-table surf-table--plain dt-stack" [rowHover]="true" [paginator]="deFin().length > 50" [rows]="50">
                  <ng-template #header>
                    <tr><th class="col-w6">Día del cargo</th><th>Comercio</th><th class="comm-num col-w8">Importe con impuestos</th>
                      <th class="col-w8">Factura</th><th>Por qué no la escribe la Suite</th></tr>
                  </ng-template>
                  <ng-template #body let-c>
                    <tr class="fb-row-click" tabindex="0" [attr.aria-label]="'Ver la compra del ' + fecha(c.fecha_banco)"
                        (click)="ver({ tipo: 'finanzas', c })" (keydown.enter)="ver({ tipo: 'finanzas', c })" (keydown.space)="$event.preventDefault(); ver({ tipo: 'finanzas', c })">
                      <td data-label="Día del cargo" class="mono">{{ fecha(c.fecha_banco) }}</td>
                      <td data-label="Comercio">{{ c.compra?.comercio ?? '—' }}</td>
                      <td data-label="Importe con impuestos" class="comm-num">{{ c.importe | currency:'MXN':'symbol-narrow':'1.2-2' }}</td>
                      <td data-label="Factura" class="mono">{{ celdaFactura(c) }}</td>
                      <td data-label="Por qué no la escribe la Suite" class="tj-motivo">{{ finanzas(c) }}</td>
                    </tr>
                  </ng-template>
                  <ng-template #emptymessage><tr><td colspan="5"><div class="surf-empty"><p>{{ busqueda().trim() ? 'Nada con esa búsqueda.' : 'Ninguna.' }}</p></div></td></tr></ng-template>
                </p-table>
              }
            }
          </div>
        </section>
      }
    </app-load-state>

    <app-side-peek [open]="!!sel()" (openChange)="$event || cerrar()" [title]="tituloPanel()" [subtitle]="subtituloPanel()" [sucio]="sucio()"
                   textoDescartar="Se pierde lo que elegiste y no se confirmó.">
      @if (sel(); as s) {
        <p class="tj-msg tj-msg--panel" role="status" [class.tj-mal]="!!mensaje()?.mal" [class.tj-vacio]="!mensaje()">{{ mensaje()?.texto ?? '' }}</p>
        @switch (s.tipo) {
          @case ('pendiente') {
            @if (s.p.compra; as c) {
              <dl class="tj-dl">
                <dt>Comercio</dt><dd>{{ c.compra?.comercio ?? '—' }}</dd>
                <dt>RFC</dt><dd class="mono">{{ c.compra?.rfc ?? '—' }}</dd>
                <dt>Tarjeta</dt>
                <dd>{{ tarjeta(c) }}
                  @if (faltaSuTarjeta(c)) {<button pButton type="button" class="p-button-sm p-button-text p-button-secondary tj-fila-btn" (click)="confirmarSuTarjeta(s.p)">Decir quién la trae</button>}
                </dd>
                <dt>Compra</dt><dd class="mono">{{ fecha(c.compra?.fechaCompra) }}{{ c.compra?.fechaDe === 'banco' ? ' (día del cargo)' : '' }}</dd>
                <dt>Día del cargo</dt><dd class="mono">{{ fecha(c.fecha_banco) }} · cuenta {{ c.cuenta }}</dd>
                <dt>Acreedor en Kepler</dt><dd class="mono">{{ acreedor(c) ?? '—' }}</dd>
              </dl>

              @if (!puedeAqui(s.p)) {
                <h5 class="fb-pnl-title">Qué pasa</h5>
                <p class="tj-nota">{{ s.p.motivo }}.</p>
                @if (c.no_se_escribe_sola === 'factura_frenada') {
                  <p class="tj-nota"><a routerLink="/finanzas/facturas-fuera-de-norma">Abrir Facturas fuera de norma</a></p>
                }
                @if (c.escritura; as e) {
                  @if (e.solicitud || e.gasto) {
                    <dl class="tj-dl">
                      <dt>Solicitud X-A-15</dt><dd class="mono">{{ e.solicitud ?? '—' }}</dd>
                      <dt>Gasto X-A-10</dt><dd class="mono">{{ e.gasto ?? '—' }}</dd>
                      <dt>Sucursal</dt><dd>{{ suc(e.sucursal) }}</dd>
                    </dl>
                  }
                }
                @if (s.p.seResuelveAqui && !puedeResolver()) {
                  <p class="tj-nota muted">Resolverla pide la llave «Confirmar compras con tarjeta».</p>
                }
              } @else {
                @if (s.p.tipo === 'corregir') {
                  <p class="tj-nota tj-mal">{{ s.p.motivo }}.</p>
                }
                <h5 class="fb-pnl-title" id="tj-suc-t">Sucursal</h5>
                <p-select [options]="opcionesSucursal()" optionLabel="label" optionValue="value" [ngModel]="eleccion().sucursal" inputId="tj-sucursal"
                          (ngModelChange)="cambiarSucursal($event)" placeholder="Elige la sucursal" ariaLabelledBy="tj-suc-t" [fluid]="true" class="tj-select" />

                <h5 class="fb-pnl-title">Factura</h5>
                <div class="tj-opciones" role="radiogroup" aria-label="Factura de la compra">
                  @for (f of facturas(); track f.uuid; let primero = $first) {
                    <label class="tj-op" [class.is-sel]="eleccion().factura === f.uuid" [attr.for]="primero ? 'tj-factura-1' : 'tj-f-' + f.uuid">
                      <p-radiobutton name="tjFactura" [value]="f.uuid" [ngModel]="eleccion().factura" (ngModelChange)="elegir({ factura: $event })" [inputId]="primero ? 'tj-factura-1' : 'tj-f-' + f.uuid" />
                      <span><span class="mono">{{ factura(f) }}</span><span class="muted mono tj-uuid">Folio fiscal {{ f.uuid }}</span></span>
                    </label>
                  }
                  @if (sinFacturaVisible()) {
                    <label class="tj-op" [class.is-sel]="eleccion().factura === 'sin'" [attr.for]="facturas().length ? 'tj-f-sin' : 'tj-factura-1'">
                      <p-radiobutton name="tjFactura" value="sin" [ngModel]="eleccion().factura" (ngModelChange)="elegir({ factura: $event })" [inputId]="facturas().length ? 'tj-f-sin' : 'tj-factura-1'" />
                      <span>La compra no tiene factura</span>
                    </label>
                  }
                </div>
                @if (faltan()?.factura === 'no_llega' && eleccion().factura !== 'sin') {
                  <p class="tj-nota muted">{{ solaConFactura() ? 'La factura no ha llegado: si llega, se escribe sola con la siguiente carga del estado de cuenta.' : 'La factura no ha llegado: si llega, aparece aquí para elegirla.' }}</p>
                }

                <h5 class="fb-pnl-title">Reparto del gasto</h5>
                <div class="tj-opciones" role="radiogroup" aria-label="Reparto del gasto">
                  @if (repartoPropuestoVisible()) {
                    <label class="tj-op" [class.is-sel]="eleccion().reparto === 'propuesta'" for="tj-reparto-1">
                      <p-radiobutton name="tjReparto" value="propuesta" [ngModel]="eleccion().reparto" (ngModelChange)="elegir({ reparto: $event })" inputId="tj-reparto-1" />
                      <span>{{ reparto(c.propuesta!.reparto!.partes) }} <span class="muted">· {{ deDondeLaPropuesta() }}@if (distintivo(c.propuesta!.reparto!.partes); as dd) { · {{ dd }}}</span></span>
                    </label>
                  }
                  @if (repartoEscritoVisible()) {
                    <label class="tj-op" [class.is-sel]="eleccion().reparto === 'escritura'" [attr.for]="repartoPropuestoVisible() ? 'tj-r-e' : 'tj-reparto-1'">
                      <p-radiobutton name="tjReparto" value="escritura" [ngModel]="eleccion().reparto" (ngModelChange)="elegir({ reparto: $event })" [inputId]="repartoPropuestoVisible() ? 'tj-r-e' : 'tj-reparto-1'" />
                      <span>{{ reparto(c.escritura!.partes) }} <span class="muted">· el que se había confirmado@if (distintivo(c.escritura!.partes); as dd) { · {{ dd }}}</span></span>
                    </label>
                  }
                  @if (opcionesSuc().length) {
                    <!-- El universo va UNA vez (sucursal y periodo); cada forma, sólo cuántas veces se usó. -->
                    <p class="tj-nota muted tj-encabezado-op">{{ encabezadoOpciones() }}</p>
                  }
                  @for (x of opcionesSuc(); track x.i; let primero = $first) {
                    <label class="tj-op" [class.is-sel]="eleccion().reparto === x.i" [attr.for]="idReparto(x.i, primero)">
                      <p-radiobutton name="tjReparto" [value]="x.i" [ngModel]="eleccion().reparto" (ngModelChange)="elegir({ reparto: $event })" [inputId]="idReparto(x.i, primero)" />
                      <span>{{ reparto(x.o.partes) }} <span class="muted">· {{ x.o.veces }} {{ x.o.veces === 1 ? 'vez' : 'veces' }}@if (distintivo(x.o.partes); as dd) { · {{ dd }}}</span></span>
                    </label>
                  }
                  @if (!eleccion().sucursal) {
                    <p class="tj-nota muted">Elige la sucursal para ver sus repartos.</p>
                  } @else if (!repartoPropuestoVisible() && !repartoEscritoVisible() && !opcionesSuc().length) {
                    <p class="tj-nota">{{ suc(eleccion().sucursal) }} no tiene formas de reparto de gasolina o casetas en los últimos {{ mesesHistoria }} meses: captúrala en Kepler.</p>
                  }
                </div>
                @if (partes(); as ps) {
                  <ul class="tj-partes" aria-label="Detalle del reparto elegido">
                    @for (x of ps; track $index) {
                      <li><span>{{ concepto(x.texto) }}</span><span class="muted mono">proyecto {{ x.proyecto }} · departamento {{ x.departamento }}</span>
                        <span class="mono">{{ x.importe | currency:'MXN':'symbol-narrow':'1.2-2' }} con impuestos</span></li>
                    }
                  </ul>
                }

                <div class="tj-acciones">
                  <button pButton type="button" id="tj-confirmar" class="tj-principal" [disabled]="confirmando() || !listo().ok" (click)="confirmar()">Confirmar compra</button>
                  @if (faltaTexto(); as f) { <span class="tj-nota muted">{{ f }}</span> }
                </div>
              }
            }
          }
          @case ('escrita') {
            <h5 class="fb-pnl-title">En Kepler</h5>
            <dl class="tj-dl">
              <dt>Solicitud X-A-15</dt><dd class="mono">{{ s.x.escritura.solicitud ?? '—' }}</dd>
              <dt>Gasto X-A-10</dt><dd class="mono">{{ s.x.escritura.gasto ?? '—' }}</dd>
              <dt>Pago X-D-26</dt><dd class="mono">{{ s.x.escritura.pagos.join(', ') || '—' }}</dd>
              <dt>Sucursal</dt><dd>{{ suc(s.x.escritura.sucursal) }}</dd>
              <dt>Acreedor</dt><dd class="mono">{{ s.x.escritura.acreedor }}</dd>
              <dt>Factura</dt><dd class="mono">{{ s.x.escritura.sin_factura ? 'sin factura' : (s.x.escritura.factura ? 'folio fiscal ' + s.x.escritura.factura : '—') }}</dd>
              <dt>Escrita</dt><dd>{{ comoSeEscribio(s.x).largo }}{{ s.x.escritura.escrito_en ? ' · ' + fechaHora(s.x.escritura.escrito_en) : '' }}</dd>
            </dl>
            <h5 class="fb-pnl-title">Reparto del gasto</h5>
            <ul class="tj-partes">
              @for (x of s.x.escritura.partes; track $index) {
                <li><span>{{ concepto(x.texto) }}</span><span class="muted mono">proyecto {{ x.proyecto }} · departamento {{ x.departamento }}</span>
                  <span class="mono">{{ x.importe | currency:'MXN':'symbol-narrow':'1.2-2' }} con impuestos</span></li>
              }
            </ul>
            <p class="tj-nota muted">Un gasto ya escrito se corrige en Kepler.</p>
          }
          @case ('finanzas') {
            <h5 class="fb-pnl-title">Por qué no la escribe la Suite</h5>
            <p class="tj-nota">{{ finanzas(s.c) }}.</p>
            <dl class="tj-dl">
              <dt>Comercio</dt><dd>{{ s.c.compra?.comercio ?? '—' }}</dd>
              <dt>RFC</dt><dd class="mono">{{ s.c.compra?.rfc ?? '—' }}</dd>
              <dt>Cargo</dt><dd class="mono">{{ fecha(s.c.fecha_banco) }} · {{ s.c.importe | currency:'MXN':'symbol-narrow':'1.2-2' }} con impuestos</dd>
              @if (s.c.kepler_pago; as k) {
                <dt>Sucursal</dt><dd>{{ suc(k.sucursal) }}</dd>
              }
            </dl>
            <!-- La factura que la Suite le encontró: mismo comercio, mismo importe al centavo y hasta tres días de la
                 compra. Se muestra aunque la compra ya esté en Kepler, que es justo cuando nadie la veía. -->
            <h5 class="fb-pnl-title">Factura del comercio</h5>
            @if (facturasDe().length) {
              <ul class="tj-partes" aria-label="Facturas del comercio que calzan con esta compra">
                @for (f of facturasDe(); track f.uuid) {
                  <li><span class="mono">{{ factura(f) }}</span><span class="muted mono tj-uuid">Folio fiscal {{ f.uuid }}</span></li>
                }
              </ul>
            }
            @if (notaFactura(); as t) { <p class="tj-nota muted">{{ t }}</p> }
          }
        }
      }
    </app-side-peek>
  `,
  styles: [BANCOS_STYLES, TARJETA_STYLES, `
    .tj-seccion { display: block; margin-bottom: var(--sp-4); }
    /* app-load-state se declara en bloque: sin esto, [hidden] no lo oculta. */
    app-load-state[hidden] { display: none; }
  `],
})
export class BancosTarjetaComponent {
  private readonly api = inject(ComprasTarjetaApi);
  private readonly tarjetasApi = inject(TarjetasEmpresaApi);
  private readonly location = inject(Location);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);

  readonly data = signal<ComprasTarjetaDto | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly vista = signal<VistaTarjeta>('pendientes');
  readonly busqueda = signal('');
  readonly sel = signal<Seleccion | null>(null);
  readonly eleccion = signal<Eleccion>({ factura: null, reparto: null, sucursal: null });
  readonly confirmando = signal(false);
  readonly mensaje = signal<{ texto: string; mal: boolean } | null>(null);

  /** Qué se mira: las compras o las tarjetas. Vive en la dirección, para que un enlace abra lo mismo. */
  readonly seccion = signal<Seccion>('compras');
  readonly tarjetas = signal<TarjetasDeEmpresaDto | null>(null);
  readonly cargandoTarjetas = signal(false);
  private readonly errorAlLeerTarjetas = signal<string | null>(null);
  readonly busquedaTarjetas = signal('');
  /** La compra que se dejó a medias para confirmar su tarjeta: con lo que ya se había elegido. */
  readonly enPausa = signal<{ p: Pendiente; eleccion: Eleccion; clave: string; nombre: string; hecho?: string } | null>(null);
  /** Se guardó una tarjeta: su sucursal puede cambiar lo que la Suite propone, así que las compras se vuelven a leer. */
  private comprasPorReleer = false;

  /** Sólo las sucursales con la escritura encendida: confirmar en otra dejaría la compra esperando un dial. */
  readonly opcionesSucursal = computed(() => (this.data()?.configuracion.sucursales_encendidas ?? []).map((s) => ({ value: s, label: sucursal(s) })));
  /** Después de la última confirmación el foco va a la respuesta, cuando la recarga ya pintó la lista nueva. */
  private enfocarRespuestaAlCargar = false;

  /** Confirmar hace que la Suite escriba tres documentos en Kepler: llave propia (`[CB.112]`), no la de ver Bancos. */
  readonly puedeResolver = computed(() => this.auth.user()?.permissions?.[Permission.FINANCE_BANK_COMPRA_TARJETA_CONFIRMAR] === true);
  /** Sin poder medir lo que ya está en Kepler, una lista vacía no dice «nada pendiente»: es un error. */
  readonly errorMostrado = computed(() => this.error() ?? (this.data() && !this.data()!.medido ? 'No se pudo leer lo que ya está en Kepler. Reintenta en un momento.' : null));
  readonly errorTarjetas = computed(() => this.errorAlLeerTarjetas() ?? (this.tarjetas() && !this.tarjetas()!.medido ? 'No se pudieron leer las tarjetas. Reintenta en un momento.' : null));
  /** Cada una con lo que espera a una persona. Sin poder leerlo no se dice un cero: se omite. */
  readonly secciones = computed<SegOption[]>(() => {
    const t = this.tarjetas();
    return [
      { value: 'compras', label: 'Compras por resolver', count: this.data()?.medido ? this.todos().length : undefined },
      { value: 'tarjetas', label: 'Tarjetas sin confirmar', count: t?.medido ? sinConfirmar(t) : undefined },
    ];
  });
  readonly todos = computed(() => { const d = this.data(); return d ? pendientes(d) : []; });
  readonly montoPendiente = computed(() => Math.round(this.todos().reduce((s, x) => s + Number(x.compra.importe), 0) * 100) / 100);
  readonly enCaminoN = computed(() => { const d = this.data(); return d ? enCamino(d) : 0; });
  readonly linea = computed(() => { const d = this.data(); return d ? lineaDeConfiguracion(d) : { texto: '', encendida: false }; });
  readonly automatico = computed(() => !!this.data()?.configuracion.automatico && this.linea().encendida);
  readonly hasta = computed(() => { const d = this.data(); return d ? estadoDeCuentaHasta(d) : null; });
  readonly lasCifras = computed(() => { const d = this.data(); return d ? cifras(d) : []; });
  readonly filas = computed(() => filtrarPendientes(this.todos(), this.busqueda()));
  readonly lasEscritas = computed(() => { const d = this.data(); return d ? escritas(d, this.busqueda()) : []; });
  readonly deFin = computed(() => { const d = this.data(); return d ? deFinanzas(d, this.busqueda()) : []; });
  readonly tituloLista = computed(() => ({ pendientes: 'Esperan a una persona', escritas: 'Escritas en Kepler', finanzas: 'Las captura Finanzas' })[this.vista()]);
  /** Lo que cada lista busca de verdad: lo que no se busca no se promete en el campo. */
  readonly placeholderBusqueda = computed(() => textoDeBusqueda(this.vista()));
  /** La compra que se está mirando en el panel de Finanzas (ya capturada en Kepler, o que captura Finanzas). */
  private readonly compraFin = computed(() => { const s = this.sel(); return s?.tipo === 'finanzas' ? s.c : null; });
  /** La factura (o las candidatas) que la Suite le encontró: se ve también con la compra ya capturada en Kepler. */
  readonly facturasDe = computed(() => { const c = this.compraFin(); return c ? facturasPosibles(c) : []; });
  /** Por qué no se afirma cuál es su factura; vacío si es una sola. */
  readonly notaFactura = computed(() => { const c = this.compraFin(); return c ? facturaFaltante(c) : ''; });
  /** Sólo si la búsqueda recorta, «N de M» (el total ya está en la tira): lo que se ve nunca se confunde con el total. */
  readonly cuentaLista = computed(() => {
    const d = this.data();
    const [n, total] = this.vista() === 'pendientes' ? [this.filas().length, this.todos().length]
      : this.vista() === 'escritas' ? [this.lasEscritas().length, d ? escritas(d).length : 0]
        : [this.deFin().length, d ? deFinanzas(d).length : 0];
    return n === total ? '' : `${n} de ${total}`;
  });

  /** La compra que se está resolviendo (o viendo, si no se resuelve aquí). */
  private readonly compraSel = computed(() => { const s = this.sel(); return s?.tipo === 'pendiente' ? s.p.compra : null; });
  readonly faltan = computed(() => { const c = this.compraSel(); return c ? faltantes(c) : null; });
  readonly solaConFactura = computed(() => { const c = this.compraSel(); const d = this.data(); return !!c && !!d && seEscribiraSolaConLaFactura(c, d); });
  readonly facturas = computed(() => { const c = this.compraSel(); return c ? facturasPosibles(c) : []; });
  readonly sinFacturaVisible = computed(() => { const c = this.compraSel(); return c ? ofrecerSinFactura(c) : false; });
  /** Las formas de la sucursal que no repiten la propuesta ni lo ya confirmado (39 de 335 la repetían, medido en prod). */
  readonly opcionesSuc = computed(() => { const c = this.compraSel(); return c ? opcionesSinRepetir(c, this.eleccion().sucursal) : []; });
  /** De dónde sale la propuesta, con su universo verdadero: los gastos de ESTA tarjeta (o de tarjeta y comercio). */
  readonly deDondeLaPropuesta = computed(() => { const r = this.compraSel()?.propuesta?.reparto; return r ? deDondeSaleLaPropuesta(r) : ''; });
  /** El universo de las demás formas, una sola vez: sucursal, periodo y, si hay tope, «las N más usadas de M». */
  readonly encabezadoOpciones = computed(() => {
    const c = this.compraSel();
    const s = this.eleccion().sucursal;
    if (!c || !s) return '';
    return encabezadoDeOpciones(this.suc(s), this.opcionesSuc().length, formasEnSucursal(c, s), this.repartoPropuestoVisible() || this.repartoEscritoVisible());
  });
  readonly mesesHistoria = MESES_DE_HISTORIA;
  /** Todos los repartos que se ofrecen en la ventana: para distinguir los que se leen igual. */
  private readonly repartosOfrecidos = computed(() => {
    const c = this.compraSel();
    if (!c) return [];
    return [
      this.repartoPropuestoVisible() ? c.propuesta!.reparto!.partes : null,
      this.repartoEscritoVisible() ? c.escritura!.partes : null,
      ...this.opcionesSuc().map((x) => x.o.partes),
    ].filter((x): x is NonNullable<typeof x> => !!x);
  });
  readonly repartoPropuestoVisible = computed(() => { const c = this.compraSel(); return !!c && propuestaVisible(c, this.eleccion().sucursal); });
  readonly repartoEscritoVisible = computed(() => { const c = this.compraSel(); return !!c && escrituraVisible(c, this.eleccion().sucursal); });
  readonly partes = computed(() => { const c = this.compraSel(); return c ? partesElegidas(c, this.eleccion()) : null; });
  readonly listo = computed(() => { const c = this.compraSel(); return c ? cuerpo(c, this.eleccion()) : { ok: false as const, falta: '' }; });
  readonly faltaTexto = computed(() => { const l = this.listo(); return l.ok ? '' : l.falta; });
  readonly sucio = computed(() => { const c = this.compraSel(); return !!c && !this.confirmando() && eleccionCambio(c, this.eleccion()); });

  readonly tituloPanel = computed(() => {
    const c = this.compraDe(this.sel());
    return c ? `${c.compra?.comercio ?? 'Compra'} · ${this.fecha(c.fecha_banco)}` : 'Compra con tarjeta';
  });
  readonly subtituloPanel = computed(() => { const c = this.compraDe(this.sel()); return c ? `${dinero(c.importe)} con impuestos` : ''; });

  constructor() {
    const q = new URLSearchParams(this.location.path().split('?')[1] ?? '');
    if (q.get('lista') === 'tarjetas') this.seccion.set('tarjetas');
    this.busquedaTarjetas.set(q.get('buscar') ?? '');
    this.cargar();
    this.cargarTarjetas();
  }

  cargarTarjetas(): void {
    this.cargandoTarjetas.set(true);
    this.errorAlLeerTarjetas.set(null);
    this.tarjetasApi.leer().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => { this.tarjetas.set(d); this.cargandoTarjetas.set(false); },
      error: (e) => { this.errorAlLeerTarjetas.set(motivoHttp(e, 'leer las tarjetas')); this.cargandoTarjetas.set(false); },
    });
  }

  irA(s: Seccion): void {
    this.enPausa.set(null);
    this.ponerSeccion(s);
  }

  private ponerSeccion(s: Seccion): void {
    this.seccion.set(s);
    this.mensaje.set(null);
    this.guardarEnDireccion();
    if (s === 'compras' && this.comprasPorReleer) { this.comprasPorReleer = false; this.cargar(true); }
  }

  buscarTarjetas(texto: string): void { this.busquedaTarjetas.set(texto); this.guardarEnDireccion(); }

  private guardarEnDireccion(): void {
    const [ruta, antes] = this.location.path().split('?');
    const p = new URLSearchParams(antes ?? '');
    const enTarjetas = this.seccion() === 'tarjetas';
    if (enTarjetas) p.set('lista', 'tarjetas'); else p.delete('lista');
    if (enTarjetas && this.busquedaTarjetas()) p.set('buscar', this.busquedaTarjetas()); else p.delete('buscar');
    this.location.replaceState(ruta, p.toString());
  }

  tarjetaGuardada(t: TarjetaDeEmpresaDto): void {
    const d = this.tarjetas();
    if (d) this.tarjetas.set(conTarjeta(d, t));
    this.comprasPorReleer = true;
    const x = this.enPausa();
    if (x) this.enPausa.set({ ...x, hecho: loQueQuedo(t) });
  }

  /** ¿Se le puede decir qué es su tarjeta desde aquí? Sólo si la lista se leyó, la trae y nadie la ha confirmado para ese día. */
  faltaSuTarjeta(c: CompraTarjetaConEscrituraDto): boolean {
    return this.puedeResolver() && !!c.compra?.tarjeta && !c.asignacion && !!this.tarjetas()?.medido && this.tarjetas()!.tarjetas.some((t) => claveDe(t) === this.claveDeSuTarjeta(c));
  }

  private claveDeSuTarjeta(c: CompraTarjetaConEscrituraDto): string { return claveDe({ cuenta: c.cuenta, tarjeta: c.compra?.tarjeta ?? '' }); }

  confirmarSuTarjeta(p: Pendiente): void {
    this.enPausa.set({ p, eleccion: this.eleccion(), clave: this.claveDeSuTarjeta(p.compra), nombre: `${p.compra.compra?.comercio ?? 'el comercio'} del ${this.fecha(p.compra.fecha_banco)}` });
    this.busquedaTarjetas.set('');
    this.cerrar();
    this.ponerSeccion('tarjetas');
  }

  volverALaCompra(): void {
    const x = this.enPausa();
    if (!x) return;
    this.enPausa.set(null);
    this.abrir(x.p);
    this.eleccion.set(x.eleccion);
    this.ponerSeccion('compras');
    if (x.hecho) this.mensaje.set({ texto: `${x.hecho} Sigue con la compra.`, mal: false });
  }

  /** `silencioso`: después de confirmar se recarga sin cambiar la pantalla por el esqueleto (no se pierde lo que se ve). */
  cargar(silencioso = false): void {
    const r = rangoDeLaBandeja(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date()));
    if (!silencioso) { this.loading.set(true); this.error.set(null); }
    this.api.leer(r.desde, r.hasta).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => {
        this.data.set(d);
        this.loading.set(false);
        this.refrescarSeleccion();
        if (this.enfocarRespuestaAlCargar) { this.enfocarRespuestaAlCargar = false; setTimeout(() => document.getElementById('tj-respuesta')?.focus()); }
      },
      error: (e) => {
        if (silencioso) this.mensaje.set({ texto: motivoHttp(e, 'volver a leer las compras con tarjeta'), mal: true });
        else this.error.set(motivoHttp(e, 'leer las compras con tarjeta'));
        this.loading.set(false);
      },
    });
  }

  elegirVista(v: string): void {
    if (v === 'pendientes' || v === 'escritas' || v === 'finanzas') this.vista.set(v);
  }

  /** ¿La ventana deja resolverla? Lo dice la compra (se resuelve aquí) y la llave de quien mira. */
  puedeAqui(p: Pendiente): boolean { return p.seResuelveAqui && this.puedeResolver(); }

  abrir(p: Pendiente, conservarMensaje = false): void {
    this.eleccion.set(eleccionInicial(p.compra));
    if (!conservarMensaje) this.mensaje.set(null);
    this.sel.set({ tipo: 'pendiente', p });
  }

  ver(s: Seleccion): void { this.mensaje.set(null); this.sel.set(s); }

  cerrar(): void { this.sel.set(null); }

  elegir(cambio: Partial<Eleccion>): void { this.eleccion.set({ ...this.eleccion(), ...cambio }); }

  cambiarSucursal(suc: string | null): void {
    const c = this.compraSel();
    if (c) this.eleccion.set(alCambiarSucursal(c, this.eleccion(), suc));
  }

  /** El primer radio del reparto lleva el id al que se manda el foco. */
  idReparto(i: number, primero: boolean): string {
    return primero && !this.repartoPropuestoVisible() && !this.repartoEscritoVisible() ? 'tj-reparto-1' : `tj-r-${i}`;
  }

  /** Idempotente a la vista: el botón se apaga en el primer clic, antes de esperar la respuesta. */
  confirmar(): void {
    const s = this.sel();
    if (s?.tipo !== 'pendiente' || this.confirmando()) return;
    const r = cuerpo(s.p.compra, this.eleccion());
    if (!r.ok) return;
    this.confirmando.set(true);
    this.mensaje.set(null);
    const siguiente = this.siguienteDe(s.p);
    this.api.confirmar(r.body).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (res) => {
        this.confirmando.set(false);
        if (!res.ok) { this.mensaje.set({ texto: res.motivos.map(motivoDeConfirmacion).join(' · '), mal: true }); return; }
        // Lo que se promete depende de los diales: con la escritura apagada, confirmar guarda y nada se escribe. Encendida,
        // confirmar despierta a la pasada (no espera a la siguiente carga); el tope del día puede dejarla para mañana.
        const cuando = this.linea().encendida ? 'se escribe en Kepler en unos minutos' : 'queda confirmada; se escribe cuando se encienda la escritura en Kepler';
        const hecha = `${s.p.compra.compra?.comercio ?? 'La compra'} del ${this.fecha(s.p.compra.fecha_banco)}: ${cuando}.`;
        if (siguiente) {
          // La bandeja no hace volver a la lista: la siguiente queda abierta, con el foco en lo primero que le falta.
          this.abrir(siguiente, true);
          this.mensaje.set({ texto: `${hecha} Sigue: ${siguiente.compra.compra?.comercio ?? 'otra compra'} del ${this.fecha(siguiente.compra.fecha_banco)}.`, mal: false });
          setTimeout(() => this.enfocarLoQueFalta());
        } else {
          this.cerrar();
          this.mensaje.set({ texto: hecha, mal: false });
          this.enfocarRespuestaAlCargar = true;
        }
        this.cargar(true);
      },
      error: (e) => { this.confirmando.set(false); this.mensaje.set({ texto: motivoHttp(e, 'confirmar la compra'), mal: true }); },
    });
  }

  /** El foco va a lo primero que falta; si eso no existe o está apagado (la sucursal no tiene repartos), a la sucursal. */
  private enfocarLoQueFalta(): void {
    const e = this.eleccion();
    const id = !e.sucursal ? 'tj-sucursal' : !e.factura ? 'tj-factura-1' : e.reparto === null ? 'tj-reparto-1' : 'tj-confirmar';
    const el = document.getElementById(id) as (HTMLElement & { disabled?: boolean }) | null;
    (el && !el.disabled ? el : document.getElementById('tj-sucursal'))?.focus();
  }

  /**
   * Al recargar, la ventana abierta se queda con los datos nuevos de su compra; lo elegido no se toca. Si la compra ya no
   * espera a nadie (otra persona la confirmó o ya se escribió), se cierra y se dice: confirmar encima pisaría lo de otro.
   */
  private refrescarSeleccion(): void {
    const s = this.sel();
    if (s?.tipo !== 'pendiente') return;
    const nueva = this.todos().find((x) => x.compra.id === s.p.compra.id);
    if (nueva) {
      // Sin tocar nada, entra lo que se sabe ahora (la sucursal que se acaba de confirmar en su tarjeta). Lo elegido se conserva
      // por su FORMA: las opciones se reordenan por veces y el número podía señalar otra.
      this.eleccion.set(eleccionCambio(s.p.compra, this.eleccion()) ? eleccionTrasRecargar(s.p.compra, nueva.compra, this.eleccion()) : eleccionInicial(nueva.compra));
      this.sel.set({ tipo: 'pendiente', p: nueva });
      return;
    }
    this.cerrar();
    this.mensaje.set({ texto: `${s.p.compra.compra?.comercio ?? 'Esa compra'} del ${this.fecha(s.p.compra.fecha_banco)} ya no espera a una persona: la resolvió alguien más o ya se escribió.`, mal: false });
    this.enfocarRespuestaAlCargar = true;
  }

  private siguienteDe(p: Pendiente): Pendiente | null {
    const xs = this.filas().filter((x) => this.puedeAqui(x));
    const i = xs.findIndex((x) => x.compra.id === p.compra.id);
    return xs[i + 1] ?? xs.find((x) => x.compra.id !== p.compra.id) ?? null;
  }

  private compraDe(s: Seleccion | null): CompraTarjetaConEscrituraDto | null {
    if (!s) return null;
    return s.tipo === 'pendiente' ? s.p.compra : s.tipo === 'escrita' ? s.x.compra : s.c;
  }

  acreedor(c: CompraTarjetaConEscrituraDto): string | null { return c.escritura?.acreedor ?? c.propuesta?.acreedor?.valor ?? null; }
  finanzas(c: CompraTarjetaConEscrituraDto): string { return porQueFinanzas(c) ?? '—'; }
  sucDe(c: CompraTarjetaConEscrituraDto): string | null { return sucursalDe(c); }
  suc(c: string | null | undefined): string { return sucursal(c); }
  fecha(v: string | null | undefined): string { return dmy(v); }
  distintivo(partes: readonly ParteRepartoDto[]): string { return distintivoDeReparto(partes, this.repartosOfrecidos()); }
  readonly tarjeta = tarjetaDeLaCompra;
  factura = facturaEnUnaLinea;
  celdaFactura = facturaEnLaCelda;
  reparto = repartoEnUnaLinea;
  concepto = textoDelConcepto;
  readonly comoSeEscribio = comoSeEscribio;
  fechaHora(iso: string): string {
    return new Intl.DateTimeFormat('es-MX', { timeZone: 'America/Mexico_City', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
  }
}
