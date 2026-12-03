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
  accionDelMonton, cuantosSeTerminan, filtrosDeComisiones, montonInicial, movimientosDelDia, notaDeAccion,
  origenDelEnlace, polizaDelGasto, repartoDeComisiones, segmentosDeComisiones, textoDelEnlace,
  resumenDelSeco, tasaDelDia, textoDeAjuste, textoDelReparto, textoDeTerminal, trabajoDeComisiones, vacioDelMonton, vistaDeComisiones,
  type MontonComisiones,
} from './bancos-comisiones';
import { dmShort, dmy } from './bancos-shared';
import { BANCOS_STYLES } from './bancos.styles';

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
  imports: [CurrencyPipe, PercentPipe, ButtonModule, TableModule, LoadStateComponent, FreshnessPillComponent, MetricStripComponent, SegmentedComponent, SidePeekComponent, ContextHelpComponent, SucursalPipe],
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
                    <span class="cm-res-d">{{ x.sucursal | sucursal }} · venta del {{ dmLargo(x.dia_venta) }}</span>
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
            <div class="card-premium card-flat fb-tablewrap">
              <p-table [value]="trabajo()" styleClass="p-datatable-sm surf-table surf-table--plain" [rowHover]="true" dataKey="clave">
                <ng-template #header>
                  <tr>
                    <th>Sucursal o cuenta</th><th class="col-w8">Día de venta</th>
                    <th class="comm-num col-w6">Cargos</th><th class="comm-num col-w8">Comisión</th>
                    <th class="comm-num col-w9">Venta con tarjeta</th><th class="comm-num col-w6">Tasa</th>
                    <th>Qué falta</th>
                  </tr>
                </ng-template>
                <ng-template #body let-f>
                  <tr [class.fb-row-click]="!!f.dia" [attr.tabindex]="f.dia ? 0 : null" [attr.role]="f.dia ? 'button' : null"
                      [attr.aria-label]="f.dia ? 'Ver el detalle de ' + (f.sucursal | sucursal) + ' del ' + dm(f.fecha) : null"
                      (click)="f.dia && sel.set(f.dia)" (keyup.enter)="f.dia && sel.set(f.dia)">
                    <td>@if (f.sucursal) { {{ f.sucursal | sucursal }} <span class="muted">· {{ f.banco }}</span> }
                        @else { {{ f.banco }} {{ f.cuenta }} }</td>
                    <td class="mono">{{ dm(f.fecha) }}</td>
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
                   [title]="sel() ? (sel()!.sucursal | sucursal) + ' · venta del ' + dmLargo(sel()!.dia_venta) : 'Día de venta'"
                   [subtitle]="sel() ? sel()!.banco + ' · ' + sel()!.cargos.length + ' cargos · ' + (sel()!.total | currency:'MXN':'symbol-narrow':'1.2-2') : ''">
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
        </div>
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
          <p class="muted cm-nota">Póliza de diario del gasto, fechada el día de venta. Cada pago lleva además su póliza de egreso (201 contra 102).</p>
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
  origen(d: DiaComision): string { return origenDelEnlace(d.sucursal, this.dmLargo(d.dia_venta)); }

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
  readonly trabajo = computed(() => {
    const d = this.data();
    return d ? trabajoDeComisiones(d, this.monton()) : [];
  });
  readonly vacio = computed(() => vacioDelMonton(this.monton()));

  readonly sel = signal<DiaComision | null>(null);
  readonly poliza = computed(() => {
    const d = this.sel();
    return d ? polizaDelGasto(d) : [];
  });

  /** Cambiar de montón cierra el detalle: el día abierto casi nunca está en la lista nueva. */
  elegir(v: string): void { this.elegido.set(v as MontonComisiones); this.sel.set(null); }
  ajuste(c: CargoComision): string | null { return textoDeAjuste(c); }
  /** `[CB.62.9]` De qué terminal es el cargo, y a qué tasa se cobró el día. Las reglas viven en el archivo puro. */
  terminal(c: CargoComision): string | null { return textoDeTerminal(c); }
  tasa(d: DiaComision): number | null { return tasaDelDia(d); }
  dm(v: string | null | undefined): string { return v ? dmShort(v) : '—'; }
  dmLargo(v: string): string { return dmy(v); }
}
