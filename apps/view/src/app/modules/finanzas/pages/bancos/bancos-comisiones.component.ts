import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { CurrencyPipe, PercentPipe } from '@angular/common';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { LoadStateComponent } from '../../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../../shared/components/freshness-pill/freshness-pill.component';
import { MetricStripComponent } from '../../../../shared/components/metric-strip/metric-strip.component';
import { SidePeekComponent } from '../../../../shared/components/side-peek/side-peek.component';
import { ContextHelpComponent } from '../../../../shared/context-help/context-help.component';
import { SegmentedComponent } from '../../../../shared/components/segmented/segmented.component';
import { SucursalPipe } from '../../../../shared/pipes/sucursal.pipe';
import type { CargoComision, DiaComision, PropuestaComisiones, ResultadoGeneracionComisiones, ResultadoTerminarFinanzas } from '../../bank.service';
import {
  accionDelMonton, bancoConCuenta, cargosEnDosMeses, cuantosSeTerminan, cuentaDelCuadre, cuentasDeCargos,
  diaDelCuadre, filtrarComisiones, filtrosDeComisiones, hayFiltroDeComisiones, montonInicial, movimientosDelDia,
  notaDeAccion, opcionesDeComisiones, origenDelEnlace, periodoDelCuadre, polizaDelGasto, palabraDelDia, repartoDeComisiones, rotuloDelDia,
  segmentosDeComisiones, textoDelEnlace, resumenDelSeco, tasaDelDia, textoDeAjuste, textoDelReparto, textoDeTerminal,
  trabajoDeComisiones, vacioDelMonton, vacioFiltradoDeComisiones, vistaDeComisiones,
  type FiltroComisiones, type MontonComisiones,
} from './bancos-comisiones';
import { dmShort, dmy } from './bancos-shared';
import { BANCOS_STYLES } from './bancos.styles';
import { FormsModule } from '@angular/forms';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { warehouseName } from '@megadulces/contracts';
import { coincideMultiToken } from '../../../../shared/util';

/** El nombre de la sucursal, como lo pinta `SucursalPipe`: el buscador tiene que conocer los dos. */
const nombreSucursal = (c: string | null): string => warehouseName(c);

/**
 * `[CB.62]` Bancos › Contra Kepler › **Comisiones**: ¿dónde está atorada la comisión de la terminal?
 *
 * ⭐ **Rediseño del 2026-12-01 (`[CB.62.15]`, FASE_CB §9.10), aprobado por Edgar.** Reemplaza el orden que él
 * mismo firmó el 2026-11-10 —«primero cuánto está listo y el único botón»—, que tenía sentido cuando la pantalla
 * sólo leía. Auditada ya escribiendo, ese orden abría celebrando el 4 % (32 cargos listos de 800) y dejaba los
 * 492 atorados en tres acordeones que nacían cerrados: **cero de 492 renglones visibles al entrar**. Y los
 * dibujaba iguales siendo cosas distintas — 222 esperan a la SUCURSAL y 270 son trabajo nuestro.
 *
 * Ahora: el titular es cuántos cargos esperan por nosotros, debajo el reparto **a escala** con quién mueve cada
 * montón, y UNA sola lista de trabajo filtrada por dueño. El botón sigue siendo el único que escribe, en el
 * renglón del montón que nos toca. El detalle de un día se abre al lado, sin perder la lista.
 *
 * ⛔ Sólo LEE: «Generar en Kepler» está apagado y lo dice en pantalla, no en un `title`. La escritura llega con
 * CB.62.4 (captura de prueba, permiso en Kepler, escritor con interruptor).
 */
@Component({
  selector: 'bancos-comisiones',
  standalone: true,
  imports: [CurrencyPipe, PercentPipe, ButtonModule, TableModule, LoadStateComponent, FreshnessPillComponent, MetricStripComponent, SegmentedComponent, SidePeekComponent, ContextHelpComponent, SucursalPipe, FormsModule, InputTextModule, SelectModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-load-state [loading]="loading()" [error]="error()" (retry)="reintentar.emit()"
                    [isEmpty]="!!data() && data()!.medido && !data()!.resumen.cargos"
                    emptyTitle="La descarga no trae comisiones de tarjeta"
                    emptyHint="Sube la descarga del banco en Estados de cuenta: de ahí salen las comisiones y su IVA.">
      @if (data(); as d) {
        @if (!d.medido) {
          <p class="cm-nomedido" role="status"><i class="pi pi-info-circle" aria-hidden="true"></i> No se pudo medir: {{ d.motivo }}</p>
        } @else {
          <!-- [CB.62.15] Q.1 · primario: DÓNDE ESTÁ ATORADA la comisión y de quién depende.
               (⛔ sin acentos graves acá dentro: cierran el template literal y el archivo deja de tipar.)
               Antes el primario era lo listo (32 de 800, el 4 %) y lo atorado vivía plegado. -->
          <section class="cm-head" aria-labelledby="cm-titulo">
            <div class="cm-answer">
              <h3 id="cm-titulo" class="cm-q">¿Dónde está atorada la comisión de la terminal? <app-context-help topic="bancos_comisiones" /></h3>
              <p class="cm-primary"><span class="mono">{{ reparto().nuestros }}</span> {{ reparto().nuestros === 1 ? 'cargo espera' : 'cargos esperan' }} por nosotros</p>
              <p class="cm-secondary muted">de {{ d.resumen.cargos }} en la descarga del {{ dm(d.desde) }} al {{ dm(d.hasta) }}
                · otros {{ reparto().sucursal }} esperan a la sucursal y {{ reparto().cerrados }} ya están cerrados</p>
            </div>
            <p class="cm-ventana muted">descarga hasta el {{ dm(d.descarga.hasta) }}
              <app-freshness-pill measures="data" [since]="d.descarga.subida_en" label="subida" [staleAfterSec]="86400" /></p>
          </section>

          <!-- ⭐ A ESCALA, que era el hallazgo: los montones NO son iguales. 222 de los 492 atorados
               no son trabajo nuestro. El color no va solo: cada segmento lleva su nombre en la leyenda. -->
          <app-metric-strip mode="composition" density="compact" [items]="segmentos()" [ariaLabel]="textoBarra()"
                                [selected]="monton()" (drill)="elegir($event)" />

          <!-- [CB.62.11b] La banda es del MONTÓN que estás viendo: una sola acción a la vez. Dos botones que
               escriben en Kepler, lado a lado, se estorban. -->
          @if (accion(); as a) {
            <div class="cm-act">
              <div class="cm-act-txt">
                <p class="cm-act-p">{{ a.texto }}</p>
                <p id="cm-nota-accion" class="cm-apagado muted">{{ a.tipo === 'suite' ? notaDeAccion() : notaDeFinanzas() }}</p>
              </div>
              @if (a.tipo === 'suite') {
                <button pButton type="button" class="p-button-sm" [disabled]="generando() || !a.habilitado"
                        (click)="generar.emit()" aria-describedby="cm-nota-accion">
                  <span class="p-button-icon p-button-icon-left" aria-hidden="true"
                        [class]="generando() ? 'pi pi-spinner pi-spin' : 'pi pi-send'"></span>
                  <span class="p-button-label">{{ generando() ? 'Generando…' : a.boton }}</span>
                </button>
              } @else {
                <div class="cm-act-botones">
                  <button pButton type="button" class="p-button-sm p-button-outlined"
                          [disabled]="terminando() || !a.habilitado" (click)="terminarFinanzas.emit(true)"
                          aria-describedby="cm-nota-accion">
                    <span class="p-button-icon p-button-icon-left" aria-hidden="true"
                          [class]="terminando() ? 'pi pi-spinner pi-spin' : 'pi pi-search'"></span>
                    <span class="p-button-label">{{ terminando() ? 'Midiendo…' : a.boton }}</span>
                  </button>
                  <!-- ⛔ El botón que ESCRIBE no existe hasta que la corrida en seco dijo cuántos son, y
                       lleva ese número medido en el rótulo: quien lo aprieta ya sabe qué va a pasar. -->
                  @if (cuantosEnSeco() > 0) {
                    <button pButton type="button" class="p-button-sm" [disabled]="terminando()"
                            (click)="terminarFinanzas.emit(false)">
                      <span class="p-button-icon p-button-icon-left pi pi-send" aria-hidden="true"></span>
                      <span class="p-button-label">Escribir {{ cuantosEnSeco() }} en Kepler</span>
                    </button>
                  }
                </div>
              }
            </div>
          }

          <!-- [CB.62.11b] Lo que dijo la corrida de Finanzas, gasto por gasto. En seco o escrito: la misma
               lista, para que lo que se vio antes de apretar sea lo que se lee después. -->
          @if (resultadoFinanzas(); as rf) {
            <section class="cm-res" aria-labelledby="cm-fin-t" role="status">
              <h4 id="cm-fin-t" class="cm-res-t">
                {{ rf.dry_run ? 'Qué se puede terminar de lo que capturó Finanzas' : 'Lo que se escribió en Kepler' }}
              </h4>
              <ul class="cm-res-l">
                @for (x of rf.resultados; track x.llave) {
                  <li class="cm-res-i">
                    <span class="mono">{{ x.sucursal | sucursal }} · gasto {{ x.gasto }}</span>
                    @if (x.estado === 'en_seco') {
                      <span class="cm-recon-ok"> se puede terminar</span>
                      <span class="muted"> · {{ x.pagos }} pagos · {{ x.total | currency:'MXN':'symbol-narrow':'1.2-2' }}</span>
                    } @else if (x.estado === 'escrito') {
                      <span class="cm-recon-ok"> escrito</span>
                      <span class="muted"> · {{ x.total | currency:'MXN':'symbol-narrow':'1.2-2' }}</span>
                    } @else {
                      <span class="cm-recon-mal"> no: {{ x.motivo }}</span>
                    }
                  </li>
                }
              </ul>
            </section>
          }

          <!-- ⛔ El resultado se QUEDA: un lote nunca es «listo» o «falló», y el motivo de cada día
               no cabe en un aviso que se va solo. -->
          @if (resultado(); as r) {
            <section class="cm-res" aria-labelledby="cm-res-t" role="status">
              <h4 id="cm-res-t" class="cm-res-t">
                @if (r.escritos) {
                  Se escribieron {{ r.escritos }} de {{ r.candidatos }} {{ r.candidatos === 1 ? 'día' : 'días' }} en Kepler
                } @else {
                  No se escribió nada en Kepler
                }
              </h4>
              <ul class="cm-res-l">
                @for (x of r.resultados; track x.llave) {
                  <li class="cm-res-i" [class.cm-res-ok]="x.estado === 'escrito'" [class.cm-res-duda]="x.estado === 'en_duda'">
                    <span class="cm-res-d">{{ x.sucursal | sucursal }} · del {{ dmLargo(x.dia_venta) }}</span>
                    @switch (x.estado) {
                      @case ('escrito') {
                        <span class="cm-res-q">Solicitud {{ x.solicitud }} · gasto {{ x.gasto }} · {{ x.pagos.length }} {{ x.pagos.length === 1 ? 'pago' : 'pagos' }}</span>
                      }
                      @case ('ya_estaba') { <span class="cm-res-q muted">Ya estaba en Kepler ({{ x.solicitud }}): no se escribió otra vez</span> }
                      @case ('en_duda') { <span class="cm-res-q">Quedó en duda: {{ x.motivo }}. Búscalo en Kepler antes de volver a intentar</span> }
                      @default { <span class="cm-res-q muted">{{ x.motivo }}</span> }
                    }
                  </li>
                }
              </ul>
            </section>
          }

          <!-- ⭐ UNA sola lista de trabajo, filtrada por dueño. Antes eran cuatro tablas, tres de
               ellas en acordeones que nacían cerrados: al entrar no se veía ni un renglón de los 492. -->
          <section class="cm-sec" aria-labelledby="cm-trabajo">
            <div class="cm-barra-filtro">
              <h4 id="cm-trabajo" class="fb-card-title">El trabajo</h4>
              <app-segmented [options]="filtros" [value]="monton()" (valueChange)="elegir($event)"
                             ariaLabel="De quién depende el trabajo que se lista" />
            </div>
            <!-- [CB.62.23] Los filtros (Edgar, 2026-12-03). Medido ese día: «Todas» trae 183 renglones de 8
                 sucursales, 6 cuentas y 18 días; el único control era el montón. ⛔ Sin rango de fechas: la
                 ventana la fija la API y un selector prometería traer lo que no está. La fecha se teclea. -->
            <div class="cm-filtros" role="search">
              <input type="search" pInputText class="cm-buscar" [ngModel]="q()" (ngModelChange)="q.set($event)"
                     placeholder="Buscar sucursal, banco, cuenta, fecha o importe…"
                     aria-label="Buscar en la lista de trabajo: varias palabras, en cualquier orden" />
              @if (opciones().sucursales.length > 1) {
                <p-select [options]="opciones().sucursales" optionLabel="label" optionValue="value"
                          [ngModel]="fSucursal()" (ngModelChange)="fSucursal.set($event)" [showClear]="true"
                          placeholder="Todas las sucursales" appendTo="body" class="fb-sel sel-liquid" ariaLabel="Filtrar por sucursal" />
              }
              @if (opciones().cuentas.length > 1) {
                <p-select [options]="opciones().cuentas" optionLabel="label" optionValue="value"
                          [ngModel]="fCuenta()" (ngModelChange)="fCuenta.set($event)" [showClear]="true"
                          placeholder="Todas las cuentas" appendTo="body" class="fb-sel sel-liquid" ariaLabel="Filtrar por cuenta de banco" />
              }
              <!-- El «N de M» en vivo: sin él, un filtro puesto hace creer que la lista encogió sola. -->
              <span class="cm-cuenta-filas muted" role="status">
                {{ trabajo().length }} de {{ trabajoTodo().length }} {{ trabajoTodo().length === 1 ? 'renglón' : 'renglones' }}
              </span>
              @if (hayFiltro()) {
                <button type="button" class="cm-quitar" (click)="limpiarFiltro()">Quitar los filtros</button>
              }
            </div>
            <div class="card-premium card-flat fb-tablewrap">
              <p-table [value]="trabajo()" styleClass="p-datatable-sm surf-table surf-table--plain" [rowHover]="true" dataKey="clave">
                <ng-template #header>
                  <tr>
                    <!-- [CB.62.33] «Día», no «Día de venta»: la columna lleva las dos cosas y cada celda
                         dice cuál es. Un encabezado que afirma por toda la columna miente en las filas
                         cuya fecha salió del cargo del banco. -->
                    <th>Sucursal o cuenta</th><th class="col-w8">Día</th>
                    <th class="comm-num col-w6">Cargos</th><th class="comm-num col-w8">Comisión</th>
                    <th class="comm-num col-w9">Venta con tarjeta</th><th class="comm-num col-w6">Tasa</th>
                    <th>Qué falta</th>
                  </tr>
                </ng-template>
                <ng-template #body let-f>
                  <tr [class.fb-row-click]="!!f.dia" [attr.tabindex]="f.dia ? 0 : null" [attr.role]="f.dia ? 'button' : null"
                      [attr.aria-label]="f.dia ? 'Ver el detalle de ' + (f.sucursal | sucursal) + ' del ' + dm(f.fecha) : null"
                      (click)="f.dia && sel.set(f.dia)" (keyup.enter)="f.dia && sel.set(f.dia)">
                    <!-- [CB.62.23] El banco CON su cuenta: con seis cuentas en la ventana, «BBVA» no dice cuál. -->
                    <td>@if (f.sucursal) { {{ f.sucursal | sucursal }} <span class="muted">· {{ bancoCuentaFila(f) }}</span> }
                        @else { {{ bancoCuentaFila(f) }} }</td>
                    <!-- El rótulo va en TEXTO, no en color: es la única señal de que esa fecha no es
                         un día de venta, y el color no puede ser el único portador. -->
                    <td class="mono">{{ dm(f.fecha) }}@if (f.dia?.origen === 'terminal') {
                      <span class="muted"> · cargo</span> }</td>
                    <td class="comm-num">{{ f.cargos }}</td>
                    <td class="comm-num">{{ f.total | currency:'MXN':'symbol-narrow':'1.2-2' }}</td>
                    <!-- ⛔ Sin venta NO se dibuja un cero: se dice que no se midió, o que el renglón
                         no es un día de venta (una cuenta junta varios y no tiene uno solo). -->
                    <td class="comm-num">@if (f.venta !== null) { {{ f.venta | currency:'MXN':'symbol-narrow':'1.0-0' }} }
                        @else if (f.dia) { <span class="cm-nd">sin medir</span> } @else { <span class="cm-nd">—</span> }</td>
                    <td class="comm-num">@if (f.tasa !== null) { {{ f.tasa | percent:'1.3-3' }} } @else { <span class="cm-nd">—</span> }</td>
                    <td class="cm-motivo">{{ f.falta }}</td>
                  </tr>
                </ng-template>
                <ng-template #emptymessage>
                  <tr><td colspan="7"><div class="surf-empty"><p>{{ vacio() }}</p></div></td></tr>
                </ng-template>
              </p-table>
            </div>
          </section>
        }
      }
    </app-load-state>

    <!-- El detalle de un día, al lado (O.1: no en un modal) -->
    <app-side-peek [open]="!!sel()" (openChange)="$event || sel.set(null)"
                   [title]="sel() ? (sel()!.sucursal | sucursal) + ' · ' + rotulo(sel()!) : 'Día'"
                   [subtitle]="sel() ? bancoCuenta(sel()!) + ' · ' + sel()!.cargos.length + ' cargos · ' + (sel()!.total | currency:'MXN':'symbol-narrow':'1.2-2') : ''">
      @if (sel(); as dia) {
        @if (dia.motivos.length) { <p class="cm-motivos" role="status"><i class="pi pi-info-circle" aria-hidden="true"></i> {{ dia.motivos.join(' · ') }}</p> }
        <!-- [CB.62.9] Q.2 — el importe explicado: contra cuánta venta se cobró y a qué tasa. La tasa va acá y no
             arriba porque es constante (2.010 % crédito / 1.689 % débito, medido en noviembre): lo que informa es
             cuando se SALE, no su valor. Si no se midió la venta se dice, no se dibuja un 0 %. -->
        <p class="cm-venta">
          @if (dia.venta !== null) {
            Venta con tarjeta de ese día <b class="mono">{{ dia.venta | currency:'MXN':'symbol-narrow':'1.2-2' }}</b>.
            @if (tasa(dia); as t) { El banco cobró el <b class="mono">{{ t | percent:'1.3-3' }}</b> de esa venta, más IVA. }
          } @else {
            <i class="pi pi-info-circle" aria-hidden="true"></i> No se pudo medir la venta de ese día: sus cargos no traen el depósito de su terminal.
          }
        </p>
        <!-- [CB.62.18] El acceso directo (Edgar, 2026-12-01): abrir en el libro los renglones de ESTE día, por su
             id, para comprobar que están. No es una búsqueda por importe: la liga ya existe y es exacta. -->
        <div class="cm-abrir">
          <button pButton type="button" class="p-button-sm p-button-outlined" [disabled]="!movimientos(dia).length"
                  (click)="verEnElLibro.emit({ ids: movimientos(dia), desde: origen(dia) })">
            <i class="pi pi-external-link" aria-hidden="true"></i> {{ enlace(dia) }}
          </button>
          <!-- [CB.62.23] El tercer testigo (Edgar, 2026-12-03): el mismo día, enfrentado banco ↔ Kepler ↔
               ContPAQi. El periodo sale de la fecha del CARGO, no de la venta: el banco cobra días después. -->
          @if (cuadre(dia); as c) {
            <button pButton type="button" class="p-button-sm p-button-outlined"
                    [attr.aria-label]="'Ver ' + bancoCuenta(dia) + ' del ' + dm(c.dia) + ' en el Cuadre de tres vías'"
                    (click)="verEnCuadre.emit(c)">
              <i class="pi pi-sitemap" aria-hidden="true"></i> Ver en el Cuadre de tres vías
            </button>
          }
        </div>
        <!-- ⛔ Sin párrafo que explique el botón (el botón ya dice qué hace). Lo único que se escribe
             es lo que el botón NO puede cumplir: con cargos en dos meses, el cuadre muestra uno. -->
        @if (cuadreParcial(dia) && cuadre(dia); as c) {
          <p class="cm-nota-cuadre muted">Sus cargos caen en dos meses: el cuadre abre {{ c.periodo }}.</p>
        }
        <h5 class="fb-pnl-title">Los cargos del banco</h5>
        <table class="surf-table surf-table--plain is-dense cm-tabla">
          <thead><tr><th>Fecha</th><th>De qué terminal</th><th class="comm-num">Importe</th><th>En Kepler</th><th>En el banco</th></tr></thead>
          <tbody>
            @for (c of dia.cargos; track c.id) {
              <tr>
                <td class="mono">{{ dm(c.fecha) }}</td>
                <td class="cm-concepto">
                  <!-- Q.5 primario del renglón: de qué terminal es. El texto crudo del banco baja a terciario:
                       es la evidencia, no la respuesta, y era lo único que se mostraba. -->
                  @if (terminal(c); as t) { {{ t }} } @else { <span class="muted">sin terminal en el texto del banco</span> }
                  <!-- [CB.62.18] La cuenta con su banco: «4885» es un código, «BBVA 4885» es una cuenta. El banco
                       es uno por día (medido: 227 de 227), así que sale del día y no se vuelve a derivar. -->
                  <span class="muted"> · {{ c.tipo === 'iva' ? 'IVA' : 'comisión' }} · {{ dia.banco }} {{ c.cuenta }}</span>
                  <span class="cm-crudo">{{ c.concepto }}</span>
                </td>
                <td class="comm-num">{{ c.importe | currency:'MXN':'symbol-narrow':'1.2-2' }}</td>
                <td class="mono muted">@if (c.kepler_pago) { pago {{ c.kepler_pago }}
                    @if (ajuste(c); as aj) { <span class="cm-ajuste">· {{ aj }}</span> } } @else if (c.kepler_gasto) { {{ c.kepler_gasto }} } @else { — }</td>
                <!-- ⛔ Escribir el pago y que el banco lo reconozca son DOS cosas. El estado va escrito, no sólo
                     en color: en Alto Contraste y para quien no distingue colores, el color no llega. -->
                <td class="cm-recon mono muted">
                  @if (c.conciliado_con_su_pago) { <span class="cm-recon-ok">casado con su pago</span> }
                  @else if (c.conciliado_con) { <span class="cm-recon-mal">casado con {{ c.conciliado_con }}, que no es su pago</span> }
                  @else { sin casar }
                  <!-- [CB.62.18] Y el renglón, abierto en el libro: el estado de arriba es lo que dice la Suite;
                       esto es ir a verlo. Sin movimiento_id no hay enlace, y se dice por qué. -->
                  @if (c.movimiento_id) {
                    <button type="button" class="cm-ir"
                            [attr.aria-label]="'Ver en el libro el cargo de ' + (c.importe | currency:'MXN':'symbol-narrow':'1.2-2') + ' del ' + dm(c.fecha)"
                            (click)="verEnElLibro.emit({ ids: [c.movimiento_id], desde: origen(dia) })">ver en el libro</button>
                  } @else { <span class="cm-nd">todavía no llega al libro</span> }
                </td>
              </tr>
            }
          </tbody>
        </table>
        @if (dia.plan; as plan) {
          <h5 class="fb-pnl-title">Lo que se escribiría en Kepler</h5>
          <p class="cm-plan">Una solicitud y un gasto de <b class="mono">{{ plan.total | currency:'MXN':'symbol-narrow':'1.2-2' }}</b>
            ({{ plan.gasto.kdm6.length }} {{ plan.gasto.kdm6.length === 1 ? 'renglón' : 'renglones' }} de comisión en 611-003, IVA de
            <span class="mono">{{ plan.iva | currency:'MXN':'symbol-narrow':'1.2-2' }}</span>) y {{ plan.pagos.length }} pagos, uno por cargo, cada uno igual al banco.</p>
          <table class="surf-table surf-table--plain is-dense cm-tabla" aria-label="Póliza del gasto">
            <thead><tr><th>Cuenta</th><th>Cargo o abono</th><th class="comm-num">Importe</th></tr></thead>
            <tbody>
              @for (r of poliza(); track $index) {
                <tr><td class="mono">{{ r.cuenta }}</td><td>{{ r.lado }}</td><td class="comm-num">{{ r.importe | currency:'MXN':'symbol-narrow':'1.2-2' }}</td></tr>
              }
            </tbody>
          </table>
          <p class="muted cm-nota">Póliza de diario del gasto, fechada el {{ palabra(dia) }} de este renglón. Cada pago lleva además su póliza de egreso (201 contra 102).</p>
        }
      }
    </app-side-peek>
  `,
  styles: [BANCOS_STYLES, `
    :host { display: block; container-type: inline-size; }
    /* #9 · en angosto (sidebar abierto, tablet) el botón baja bajo su texto, alineado a la izquierda. */
    @container (max-width: 40rem) {
      .cm-act { flex-direction: column; align-items: flex-start; }
      .cm-barra-filtro { flex-direction: column; align-items: flex-start; }
    }
    .cm-head { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: var(--sp-3); margin-bottom: var(--sp-3); }
    .cm-answer { min-width: 0; flex: 1 1 28rem; }
    .cm-q { margin: 0 0 var(--sp-1); font-size: var(--fs-sm); font-weight: 600; color: var(--text-muted); display: flex; align-items: center; gap: var(--sp-1); }
    .cm-primary { margin: 0; font-size: var(--fs-xl); font-weight: 700; color: var(--text-main); font-variant-numeric: tabular-nums; }
    .cm-secondary { margin: var(--sp-1) 0 0; font-size: var(--fs-sm); }
    .cm-ventana { margin: 0; font-size: var(--fs-xs); display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-1); }
    /* '[CB.62.15]' La acción deja de ser el titular: es el renglón del montón que nos toca escribir.
       Va sobre la lista, en una banda tranquila, con su importe y lo que escribe. */
    .cm-act { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--sp-2) var(--sp-3);
              margin-top: var(--sp-3); padding: var(--sp-2) var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-md); }
    .cm-act-txt { min-width: 0; flex: 1 1 22rem; }
    /* [CB.62.11b] Medir y escribir, en ese orden de lectura. El que escribe es el sólido y aparece después. */
    .cm-act-botones { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2); }
    .cm-act-p { margin: 0; font-size: var(--fs-sm); color: var(--text-main); }
    .cm-apagado { margin: var(--sp-1) 0 0; font-size: var(--fs-xs); }
    .cm-sec { margin-top: var(--sp-4); }
    .cm-barra-filtro { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: var(--sp-2); margin-bottom: var(--sp-2); }
    /* [CB.62.23] Los filtros son secundarios: una sola línea, antes de la tabla y sin caja propia,
       para que el montón siga siendo lo primero que se lee. */
    .cm-filtros { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2); margin-bottom: var(--sp-2); }
    .cm-buscar { flex: 1 1 18rem; min-width: 12rem; font-size: var(--fs-sm); }
    .cm-cuenta-filas { font-size: var(--fs-xs); font-variant-numeric: tabular-nums; }
    .cm-quitar { background: none; border: 0; padding: 0; font: inherit; font-size: var(--fs-xs); color: var(--action); cursor: pointer; text-decoration: underline; }
    .cm-quitar:focus-visible { outline: 2px solid var(--action); outline-offset: 2px; border-radius: var(--r-sm); }
    .cm-nota-cuadre { margin: calc(var(--sp-1) * -1) 0 var(--sp-3); font-size: var(--fs-xs); }
    /* Lo que no se midió o no aplica: terciario y escrito, nunca un cero dibujado (ADR-056). */
    .cm-nd { color: var(--text-faint); font-size: var(--fs-xs); }
    .cm-nota { font-size: var(--fs-xs); margin: var(--sp-2) 0; }
    .cm-motivo { font-size: var(--fs-sm); color: var(--text-muted); }
    .cm-nomedido, .cm-motivos { display: flex; align-items: baseline; gap: var(--sp-1); font-size: var(--fs-sm); color: var(--text-muted); margin: 0 0 var(--sp-3); }
    .cm-tabla { width: 100%; margin-bottom: var(--sp-3); }
    .cm-concepto { font-size: var(--fs-sm); word-break: break-word; }
    .cm-plan { font-size: var(--fs-sm); margin: 0 0 var(--sp-2); }
    /* ⛔ Como COLOR DE TEXTO van los '-soft-', no los '-fg'. Medido con la fórmula de WCAG el
       2026-12-01: sobre blanco, '--warn-fg' da 2.15:1 y '--ok-fg' 3.30:1 — los dos fallan AA para
       texto normal. '--warn-soft-fg' da 7.09 y '--ok-soft-fg' 7.13, y en oscuro 12.29 y 12.62.
       Los '-fg' sueltos quedan para rellenos, iconos y bordes, que es para lo que son. */
    .cm-ajuste { font-family: inherit; color: var(--warn-soft-fg); }
    /* [CB.62.9] La venta contra la que se cobró la comisión, antes de la lista de cargos. */
    .cm-venta { font-size: var(--fs-sm); margin: 0 0 var(--sp-3); color: var(--text-muted); }
    .cm-venta b { color: var(--text-main); }
    /* El texto crudo del banco: terciario, en su renglón, como evidencia de lo de arriba. */
    .cm-crudo { display: block; font-size: var(--fs-xs); color: var(--text-faint); word-break: break-word; }
    .cm-recon { font-size: var(--fs-xs); }
    /* [CB.62.18] El acceso directo al libro: el del día arriba de la lista, el de cada cargo en su renglón.
       El de cada cargo es texto —no un botón— porque un botón por fila compite con el de arriba (Von Restorff). */
    .cm-abrir { margin: var(--sp-3) 0 var(--sp-2); }
    .cm-ir { display: block; margin-top: var(--sp-1); padding: 0; border: 0; background: none;
      font: inherit; font-size: var(--fs-xs); color: var(--action); cursor: pointer; text-decoration: underline; }
    .cm-ir:hover { color: var(--action-hover, var(--action)); }
    .cm-ir:focus-visible { outline: 2px solid var(--focus-ring, var(--action)); outline-offset: 2px; border-radius: var(--radius-xs, 3px); }
    .cm-recon-ok { color: var(--ok-soft-fg); }
    .cm-recon-mal { color: var(--warn-soft-fg); }

    /* [CB.62.4] El resultado del último intento. Se queda: un lote nunca es binario y el motivo de cada día
       no cabe en un aviso que se va. El borde de 1px lleva la profundidad (en oscuro la sombra desaparece). */
    .cm-res { border: 1px solid var(--border-color); border-radius: var(--r-md); padding: var(--sp-3); margin-bottom: var(--sp-3); }
    .cm-res:focus-visible { outline: 2px solid var(--action); outline-offset: 2px; }
    .cm-res-t { margin: 0 0 var(--sp-2); font-size: var(--fs-sm); font-weight: 700; color: var(--text-main); }
    .cm-res-l { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-1); }
    .cm-res-i { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--sp-1) var(--sp-2); font-size: var(--fs-xs); border-left: 2px solid var(--border-color); padding-left: var(--sp-2); }
    /* El color NO es el único portador: el estado va escrito en el texto de cada renglón. */
    .cm-res-ok { border-left-color: var(--ok-fg); }
    .cm-res-duda { border-left-color: var(--warn-fg); }
    .cm-res-d { font-weight: 600; color: var(--text-main); }
    .cm-res-q { color: var(--text-muted); font-variant-numeric: tabular-nums; }
  `],
})
export class BancosComisionesComponent {
  readonly data = input<PropuestaComisiones | null>(null);
  readonly loading = input(false);
  readonly error = input<string | null>(null);
  readonly reintentar = output<void>();
  /** `[CB.62.4]` Mientras el servidor escribe. El botón se apaga en el primer clic, no al volver la respuesta. */
  readonly generando = input(false);
  /** Lo que pasó con cada día del último intento. Se queda en pantalla: no es un aviso que se va. */
  readonly resultado = input<ResultadoGeneracionComisiones | null>(null);
  readonly generar = output<void>();
  /**
   * `[CB.62.18]` El acceso directo al libro de bancos. La pantalla no abre nada: dice QUÉ movimientos y de dónde
   * vienen, y el shell —que es quien tiene la ventana— los abre. Así el enlace no duplica la ventana (ADR-056).
   */
  readonly verEnElLibro = output<{ ids: string[]; desde: string }>();
  /**
   * `[CB.62.23]` **El mismo día, en el Cuadre de tres vías** (Edgar, 2026-12-03). Misma regla que el
   * enlace al libro: la pantalla dice a dónde ir —cuenta, día del banco y periodo— y el shell abre.
   * ⛔ La liga es EXACTA, no por parecido: la cuenta del cargo y la del cuadre son la misma columna
   * (`finance.bank_accounts.account_label`), medido en la consulta de los dos.
   */
  readonly verEnCuadre = output<{ cuenta: string; dia: string; periodo: string }>();

  /** `[CB.62.11b]` Terminar los gastos de Finanzas. `true` = en seco (el canario), `false` = escribir. */
  readonly terminarFinanzas = output<boolean>();
  readonly terminando = input(false);
  /** Lo que devolvió la última corrida, en seco o de verdad. Se queda: el motivo de cada gasto no cabe en un aviso. */
  readonly resultadoFinanzas = input<ResultadoTerminarFinanzas | null>(null);

  /** La acción de la banda, según el montón que se está viendo. La regla vive en el archivo puro. */
  readonly accion = computed(() => accionDelMonton(this.data(), this.monton()));
  /** Cuántos aceptó la corrida EN SECO; con cero no se ofrece escribir. */
  readonly cuantosEnSeco = computed(() => {
    const r = this.resultadoFinanzas();
    return r?.dry_run ? cuantosSeTerminan(r) : 0;
  });
  /** La línea bajo el botón de Finanzas: el resumen medido, o qué hace el botón si todavía no se midió. */
  readonly notaDeFinanzas = computed(() => {
    const r = this.resultadoFinanzas();
    if (r?.dry_run) return resumenDelSeco(r);
    if (r) return `${r.escritos} de ${r.candidatos} escritos en Kepler. El detalle está abajo, gasto por gasto.`;
    return 'Primero mide y no escribe nada: dice cuáles se pueden terminar y cuáles no, con su motivo.';
  });

  /** `[CB.62.18]` Los renglones del libro de un día, su rótulo y de dónde vienen. Las reglas, en el archivo puro. */
  movimientos(d: DiaComision): string[] { return movimientosDelDia(d.cargos); }
  enlace(d: DiaComision): string { return textoDelEnlace(d.cargos); }
  origen(d: DiaComision): string { return origenDelEnlace(d.sucursal, this.dmLargo(d.dia_venta), d.origen); }

  /** `[CB.62.33]` «venta del …» sólo cuando el día lo dijo el depósito; si no, «cargo del …». */
  rotulo(d: DiaComision): string { return rotuloDelDia(d.origen, this.dmLargo(d.dia_venta)); }
  palabra(d: DiaComision): string { return palabraDelDia(d.origen); }

  /** `[CB.62.4]` La línea bajo el botón; la regla vive en el archivo puro, con sus pruebas. */
  readonly notaDeAccion = computed(() => notaDeAccion(this.data(), this.generando()));

  readonly v = computed(() => {
    const d = this.data();
    return d ? vistaDeComisiones(d) : { listos: [], medias: [], espera: [], revisar: [] };
  });
  /** `[CB.62.15]` El reparto del universo: quién debe mover cada montón, a escala. */
  readonly reparto = computed(() => {
    const d = this.data();
    return d ? repartoDeComisiones(d) : { cargos: 0, clasificados: 0, nuestros: 0, suite: 0, finanzas: 0, sucursal: 0, revisar: 0, cerrados: 0, sin_clasificar: 0 };
  });
  readonly segmentos = computed(() => segmentosDeComisiones(this.reparto()));
  readonly textoBarra = computed(() => textoDelReparto(this.reparto()));

  /** El montón elegido a mano; `null` = el que decide `montonInicial` con el dato que llegó. */
  private readonly elegido = signal<MontonComisiones | null>(null);
  readonly monton = computed<MontonComisiones>(() => {
    const e = this.elegido();
    if (e) return e;
    const d = this.data();
    return d ? montonInicial(d) : 'suite';
  });
  readonly filtros = filtrosDeComisiones();
  /** El montón entero, SIN filtrar: es el denominador del «N de M» y lo que ofrecen los selectores. */
  readonly trabajoTodo = computed(() => {
    const d = this.data();
    return d ? trabajoDeComisiones(d, this.monton()) : [];
  });

  /** `[CB.62.23]` Lo que el filtro tiene puesto. Tres señales, una por control, para poder quitarlas sueltas. */
  readonly q = signal('');
  readonly fSucursal = signal('');
  readonly fCuenta = signal('');
  readonly filtro = computed<FiltroComisiones>(() => ({ q: this.q(), sucursal: this.fSucursal(), cuenta: this.fCuenta() }));
  readonly hayFiltro = computed(() => hayFiltroDeComisiones(this.filtro()));
  readonly opciones = computed(() => opcionesDeComisiones(this.trabajoTodo(), nombreSucursal));

  readonly trabajo = computed(() => filtrarComisiones(this.trabajoTodo(), this.filtro(), nombreSucursal, coincideMultiToken));
  /** ⛔ Un vacío por filtro no se dice igual que un vacío por falta de trabajo: la regla vive en el archivo puro. */
  readonly vacio = computed(() => this.hayFiltro()
    ? vacioFiltradoDeComisiones(this.trabajoTodo().length, this.monton(), vacioDelMonton)
    : vacioDelMonton(this.monton()));

  readonly sel = signal<DiaComision | null>(null);
  readonly poliza = computed(() => {
    const d = this.sel();
    return d ? polizaDelGasto(d) : [];
  });

  /**
   * Cambiar de montón cierra el detalle: el día abierto casi nunca está en la lista nueva.
   * ⛔ Y limpia el filtro: un filtro heredado de otro montón deja una lista vacía que se lee como
   * «acá no hay trabajo» cuando lo que no hay es con ESE filtro.
   */
  elegir(v: string): void { this.elegido.set(v as MontonComisiones); this.sel.set(null); this.limpiarFiltro(); }
  limpiarFiltro(): void { this.q.set(''); this.fSucursal.set(''); this.fCuenta.set(''); }

  /** `[CB.62.23]` El banco CON su cuenta: «BBVA» es un banco, «BBVA 4176» es una cuenta. */
  bancoCuenta(d: DiaComision): string { return bancoConCuenta(d.banco, cuentasDeCargos(d.cargos)); }
  bancoCuentaFila(f: { banco: string; cuentas: string[]; cuenta: string | null }): string {
    return bancoConCuenta(f.banco, f.cuentas.length ? f.cuentas : (f.cuenta ? [f.cuenta] : []));
  }
  cuentasDe(d: DiaComision): string[] { return cuentasDeCargos(d.cargos); }
  nombreSuc(c: string | null): string { return nombreSucursal(c); }

  /**
   * `[CB.62.23]` **Llevar este día al Cuadre de tres vías** (Edgar, 2026-12-03). La pantalla no abre
   * el cuadre: dice a qué cuenta, qué día del banco y qué periodo, y el shell —que es quien manda la
   * pestaña— lo abre. Sin cuenta o sin fecha de cargo no hay a dónde llevar, y el botón no se ofrece.
   */
  cuadre(d: DiaComision): { cuenta: string; dia: string; periodo: string } | null {
    const cuenta = cuentaDelCuadre(d), dia = diaDelCuadre(d), periodo = periodoDelCuadre(d);
    return cuenta && dia && periodo ? { cuenta, dia, periodo } : null;
  }
  /** ⛔ Si los cargos caen en dos meses, el cuadre muestra sólo uno y eso se dice, no se calla. */
  cuadreParcial(d: DiaComision): boolean { return cargosEnDosMeses(d); }
  ajuste(c: CargoComision): string | null { return textoDeAjuste(c); }
  /** `[CB.62.9]` De qué terminal es el cargo, y a qué tasa se cobró el día. Las reglas viven en el archivo puro. */
  terminal(c: CargoComision): string | null { return textoDeTerminal(c); }
  tasa(d: DiaComision): number | null { return tasaDelDia(d); }
  dm(v: string | null | undefined): string { return v ? dmShort(v) : '—'; }
  dmLargo(v: string): string { return dmy(v); }
}
