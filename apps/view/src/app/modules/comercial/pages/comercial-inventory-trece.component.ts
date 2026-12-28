import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MxFechaPipe } from '../../../shared/pipes/mx-fecha.pipe';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { concat, interval } from 'rxjs';
import { toArray } from 'rxjs/operators';
import { MessageService, type ToastMessageOptions } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { TextareaModule } from 'primeng/textarea';
import { ToastModule } from 'primeng/toast';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { ContextHelpComponent } from '../../../shared/context-help/context-help.component';
import { AuthService } from '../../../core/services/auth.service';
import { ComercialService, type BuscadorProducto, type InventoryAssignment, type InventoryRackBoard } from '../comercial.service';
import { Permission } from '../../../core/constants/permissions';
import { quitarLaBodega, reservadosDeBodega } from './reserva-de-bodega';
import { TreceMasTreceApi, type Cierre13, type Estado13, type ModoDeCierre13, type MotivoPrevencion13, type Prevencion13, type ProductoDePrevencion13, type Teorico13 } from '../components/trece-mas-trece.api';
import { textoDeError } from './recuento-13.logic';
import {
  PRODUCTOS_A_LA_VISTA,
  avanceDelRecuento,
  cantidadesDePrevencion,
  dondeDePrevencion,
  laCalidadMasBaja,
  renglonesDePrevencion,
  seOfreceCerrarReconteo,
  textoDeCalidad,
  textoDeCerrarRecuento,
  textoDelAvance,
} from './reconteo-diferencias.logic';
import { antesDeQueSeVayan,
  esSupervisorDelFolio, hayTercerConteoPendiente, lineasDeTareas, nombreDeVeredicto, textoDeCondicion, textoDelMotor,
  tomadasViejas, totalQueEspera, veredictoDelActa, MINUTOS_DE_TOMADA_VIEJA,
  llaveDeAnaquel, queHaceElContador, MOTIVOS_PARA_SOLTAR,
  estaEnPreconteo, sellosPorRevisar, type VeredictoDelActa, textoDelCorte, type AnaquelConSello, renglonesSiSePuedeRecontar,
  avanceDelPreconteo, textoDelPreconteo, destinoDelSelloRoto, textoDelSelloRoto, type TableroDelPreconteo,
  enLaManoDelTablero, queHaceElRecontador, puedeIrAComer, sigueEnElFolio, ultimoCierre, textoDeComida, TEXTO_PUEDE_IR_A_COMER,
  atoradasDelPanel, textoDeExcepcion, type AtoradaDelPanel, anaquelesDetenidos, resumenDelActa, textoPorPasillo, leerResumenDelCorte, guardarResumenDelCorte,
} from './trece-panel.logic';
import { PreconteoApi, type Sello } from '../components/preconteo.api';
import { InventoryGateApi } from '../components/inventory-gate.api';
import { InventorySinNombreAvisoComponent } from '../components/inventory-sin-nombre-aviso.component';
import { InventoryApartarComponent } from '../components/inventory-apartar.component';
import { InventoryAgregarFaltanteComponent } from '../components/inventory-agregar-faltante.component';
import { InventoryPasarAnaquelComponent } from '../components/inventory-pasar-anaquel.component';
import { quienPuedeRecibir } from '../components/pasar-anaquel.logic';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { moneyShort } from '../../../shared/util/money.util';
import { avisoDelAjusteInicial, lineasDelAjusteInicial, textoDeEtapa } from './ajuste-inicial.logic';
import { RadioButtonModule } from 'primeng/radiobutton';

/**
 * ⭐⭐ `[ICR.13+13.O6.C3]` **El supervisor del 13+13** — `/almacen/inventory/sessions/:id/trece`. Diseño escrito antes de
 * construir: `FASE_ICR_ESPECIFICACION_INVENTARIO_13-13.md` §10, C3, superficie 2.
 *
 * La pregunta: *«¿qué detiene el acta ahora?»*. Nivel 0 = el veredicto del acta (cumple, o la PRIMERA condición que
 * falta, o NO MEDIDA) y, si hay un tercer conteo esperando y la persona es supervisor del folio, UN botón que la lleva a
 * «Recontar». Después, lo que espera (tareas por tipo y las tomadas hace más de 15 minutos, con «Soltar»), las
 * condiciones, las personas y los anaqueles. Primario = el veredicto; secundario = lo que espera; terciario = el resto.
 *
 * ⛔ Ciega: `estado` no trae cantidades ni teórico (C2-5). El teórico de UN producto se pide aparte, el aviso dice
 *    antes lo que cuesta, y el servidor deja la huella ANTES de responder (regla 6): quien lo ve ya no lo recuenta.
 * ⛔ El supervisor del folio recibe 403 en las demás pantallas del folio que revelan el teórico (C3-3, en el guard).
 *    Esta pantalla no ofrece «Detalle del folio» a quien supervisa este folio: lo llevaría a un 403.
 */
/** `[ICR.PB.4]` Los estados en que el folio sigue vivo para soltar un anaquel o quitar la reserva (el preconteo incluido). */
const FOLIO_VIVO: readonly string[] = ['open', 'counting', 'review'];
/** `[ICR.13+13.F.S]` Las letras que el servidor pide para firmar con salvedades (`SALVEDADES_MINIMO`). */
const SALVEDADES_MINIMO = 10;

/** `[ICR.PB.4]` Lo que sigue de un anaquel con el sello roto, en el aviso al revisarlo. */
const SIGUE_EL_ROTO: Record<string, string> = {
  cola: 'Vuelve a la cola.',
  reserva: 'Lo recuenta quien tiene la bodega reservada.',
  sin_dueno: 'Nadie lo puede contar: quita la reserva.',
  solo_quien_la_conto: 'Nadie lo puede contar: quita la reserva.',
  no_medido: '',
};

@Component({
  selector: 'app-comercial-inventory-trece',
  standalone: true,
  imports: [InventoryApartarComponent, InventoryAgregarFaltanteComponent, InventoryPasarAnaquelComponent, MxFechaPipe, NgTemplateOutlet, FormsModule, RouterModule, ButtonModule, InputTextModule, RadioButtonModule, TextareaModule, ToastModule, LoadStateComponent, FreshnessPillComponent, MetricStripComponent, ContextHelpComponent, InventorySinNombreAvisoComponent],
  providers: [MessageService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-toast></p-toast>
    <!-- [ICR.FL.SUP] Cada renglón con su botón se escribe una vez y se usa en dos lugares: en «Atiende ahora» si espera su
         mano, y en su lista. -->
    <ng-template #viejaTpl let-t>
                    <span><b>{{ t.quien }}</b> · {{ t.nombreTipo }} · {{ t.minutos === null ? 'sin hora' : 'hace ' + t.minutos + ' min' }}</span>
                    @if (soySupervisor()) {
                      <p-button label="Soltar tarea" size="small" [outlined]="true" severity="secondary" [loading]="soltando() === t.tarea_id"
                                [disabled]="!!soltando()" (onClick)="soltar(t.tarea_id, t.quien)" [ariaLabel]="'Soltar la tarea de ' + t.quien" />
                    }
    </ng-template>
    <ng-template #atoradaTpl let-t>
                    <span><b>{{ t.titulo }}</b>@if (t.autorizados) { · autorizado a {{ t.autorizados }} } @else if (!t.candidatos.length) { · nadie del equipo puede hacerlo }</span>
                    @if (puedeAutorizar() && t.candidatos.length) {
                      @if (elegida()?.tarea_id === t.tarea_id) {
                        <div class="t13-motivos" role="group" [attr.aria-label]="'Autorizar a ' + elegida()?.nombre">
                          <span class="t13-gris">{{ elegida()?.nombre }} lo contó y podrá recontarlo. Queda en el acta.</span>
                          <p-button label="Sí, autorizar" size="small" severity="secondary" [loading]="!!autorizando()" [disabled]="!!autorizando()" (onClick)="autorizarExcepcion()" />
                          <p-button label="No" size="small" [text]="true" [disabled]="!!autorizando()" (onClick)="cancelarExcepcion()" />
                        </div>
                      } @else if (eligiendo() === t.tarea_id) {
                        <div class="t13-motivos" role="group" [attr.aria-label]="'Quién recuenta ' + t.titulo">
                          <span class="t13-gris">¿Quién lo recuenta?</span>
                          @for (c of t.candidatos; track c.user_id) {
                            <p-button [label]="c.nombre" size="small" [outlined]="true" severity="secondary" (onClick)="elegida.set({ tarea_id: t.tarea_id, user_id: c.user_id, nombre: c.nombre })" />
                          }
                          <p-button label="No" size="small" [text]="true" (onClick)="cancelarExcepcion()" />
                        </div>
                      } @else {
                        <p-button label="Autorizar excepción" size="small" [outlined]="true" severity="secondary" [disabled]="!!autorizando()"
                                  (onClick)="empezarExcepcion(t)" [ariaLabel]="'Autorizar excepción en ' + t.titulo" />
                      }
                    }
    </ng-template>
    <ng-template #anaquelTpl let-a let-donde="donde">
                      <span><b>{{ a.code }}</b> · {{ a.holder?.name || 'sin nombre' }}</span>
                      <span class="t13-gris">{{ a.minutos_sin_capturar === null ? 'sin capturas' : 'última captura hace ' + a.minutos_sin_capturar + ' min' }}</span>
                      <!-- [ICR.13+13.SOLTAR] Quien no puede seguir deja su anaquel a la cola; lo contado se conserva. -->
                      @if (puedeSoltarAnaquel()) {
                        @if (confirmarSoltar() === llave(a)) {
                          <div class="t13-motivos" role="group" [attr.aria-label]="'Por qué sueltas ' + a.code">
                            <span class="t13-gris">¿Por qué? Lo contado se conserva.</span>
                            @for (m of motivos; track m) {
                              <p-button [label]="m" size="small" [outlined]="true" severity="secondary" [loading]="soltandoAnaquel() === llave(a)"
                                        [disabled]="!!soltandoAnaquel()" (onClick)="soltarAnaquel(a, m)" />
                            }
                            <p-button label="No, déjalo" size="small" [text]="true" [disabled]="!!soltandoAnaquel()" (onClick)="confirmarSoltar.set(null)" />
                          </div>
                        } @else if (pasandoAnaquel() === donde + llave(a)) {
                          <!-- [ICR.8E.8] A quién, y cuánto: el anaquel entero o la mitad de los niveles que faltan. El mismo anaquel puede
                               salir en «Atiende ahora» y en la lista: se abre sólo donde se tocó. -->
                          <app-inventory-pasar-anaquel [countId]="countId" [aisleId]="a.aisle_id" [code]="a.code" [pass]="a.pass" [personas]="puedenRecibir()"
                                                       (pasado)="anaquelPasado($event)" (cancelar)="pasandoAnaquel.set(null)" />
                        } @else {
                          <span class="t13-dos">
                          <p-button label="Pasar a otra persona" size="small" [outlined]="true" severity="secondary" [disabled]="!!soltandoAnaquel()"
                                    (onClick)="pasandoAnaquel.set(donde + llave(a))" [ariaLabel]="'Pasar el anaquel ' + a.code + ' de ' + (a.holder?.name || 'sin nombre') + ' a otra persona'" />
                          <p-button label="Soltar anaquel" size="small" [outlined]="true" severity="secondary" [disabled]="!!soltandoAnaquel()"
                                    (onClick)="confirmarSoltar.set(llave(a))" [ariaLabel]="'Soltar el anaquel ' + a.code + ' de ' + (a.holder?.name || 'sin nombre')" />
                          </span>
                        }
                      }
    </ng-template>
    <!-- [ICR.8E.15] Lo que sólo se puede arreglar mientras hay gente: una marca que no apareció, dos anaqueles iguales. -->
    <ng-template #antesTpl>
      @if (contandose() && antes().length) {
        <section class="t13-sec t13-antes" aria-labelledby="t13-antes">
          <h2 id="t13-antes" class="t13-h2">Antes de que se vayan · {{ antes().length }}</h2>
          <ul class="t13-lista">
            @for (x of antes(); track x.que) { <li><span><b>{{ x.que }}</b>: {{ x.detalle }}</span></li> }
          </ul>
        </section>
      }
    </ng-template>
    <ng-template #lineasTpl>
              <ul class="t13-lista">
                @for (l of lineas(); track l.tipo) {
                  <li [class.is-quieta]="!l.espera">
                    <b>{{ l.nombre }}</b>
                    @if (contandose()) {
                      <span class="num">{{ l.pendiente }} sin tomar · {{ l.tomada }} tomadas · {{ l.hecha }} hechas</span>
                    } @else {
                      <span class="num">{{ l.pendiente + l.tomada }} sin hacer · {{ l.hecha }} hechas</span>
                    }
                  </li>
                }
              </ul>
    </ng-template>
    <div class="surf-page t13">
      <header class="surf-page-head t13-head">
        <div>
          <a routerLink="/almacen/inventory/sessions" class="t13-volver"><i class="pi pi-arrow-left" aria-hidden="true"></i> Folios</a>
          <h1 class="t13-titulo">Inventario 13+13 @if (estado(); as e) { · {{ e.folio.folio }} }</h1>
          @if (estado(); as e) {
            <p class="t13-meta">
              {{ e.folio.sucursal || 'Sucursal sin nombre' }} · {{ e.cierre?.etapa ? textoDeEtapa(e.cierre!.etapa!).corto : textoDeStatus(e.folio.status) }}@if (e.folio.status === 'ready_to_reconcile' && e.firma?.con_salvedades) { con salvedades }
              @if (e.folio.es_prueba) { · <b>PRUEBA</b> }
              @if (e.diferencias) { · con recuento de diferencias }
            </p>
          }
        </div>
        <div class="t13-acciones">
          @if (cargadoEn()) { <app-freshness-pill measures="fetch" [since]="cargadoEn()" label="Leído" /> }
          <p-button label="Actualizar" icon="pi pi-refresh" [outlined]="true" size="small" [loading]="cargando()" (onClick)="cargar()" />
          <app-context-help topic="inventario-13-13" />
          @if (estado() && !soySupervisor() && !soloFirma()) {
            <a [routerLink]="['/almacen/inventory/sessions', countId]" class="t13-liga">Detalle del folio</a>
          }
        </div>
      </header>

      <app-load-state [loading]="cargando() && !estado()" [error]="error()" [skeletonRows]="6"
                      errorTitle="No se pudo leer el 13+13" (retry)="cargar()">
        @if (estado(); as e) {
          @if (e.pausa) {
            <p class="t13-pausa" role="alert">
              <i class="pi pi-pause-circle" aria-hidden="true"></i>
              Conteo en pausa hasta las {{ e.pausa.hasta | mxFecha: 'hora' }}@if (e.pausa.motivo) {: {{ e.pausa.motivo }}}.
            </p>
          }

          <!-- [ICR.PB.4] Frenan el acta (condición 1). Los revisa el supervisor, frente al anaquel; quien lo contó no (SELLO_PROPIO).
               [ICR.FL.S1] (Edgar, 2026-12-20) Es lo que espera su decisión: va PRIMERO, antes del veredicto y las cifras.
               [ICR.FL.S4] Cada sello dice cuánto tiene y cuándo se cerró, para revisarlo sin abrir otra pantalla. -->
          @if (sellos().length && contandose()) {
            <section class="t13-sec" aria-labelledby="t13-sellos">
              <h2 id="t13-sellos" class="t13-h2">Sellos por revisar · {{ sellos().length }}</h2>
              <p class="t13-gris">Revísalo en el anaquel.</p>
              <ul class="t13-lista">
                @for (a of sellos(); track llave(a)) {
                  <li>
                    <b>{{ a.code }}</b>
                    <!-- [ICR.PB.4] Lo que contó quien mira no se le ofrece: el servidor lo rechazaría (SELLO_PROPIO). -->
                    @if (a.contado_por_mi) {
                      <span class="t13-gris">Lo contaste tú: lo revisa otra persona.</span>
                    } @else if (confirmarRoto() === llave(a)) {
                      <div class="t13-motivos" role="group" [attr.aria-label]="'Confirmar sello roto en ' + a.code">
                        <span class="t13-gris">{{ textoDelSelloRoto(destinoRoto(), a.code) }}</span>
                        <p-button label="Sí, está roto" size="small" severity="danger" [loading]="revisandoSello() === llave(a)"
                                  [disabled]="!!revisandoSello()" (onClick)="revisarSello(a, 'roto')" />
                        <p-button label="No" size="small" [text]="true" [disabled]="!!revisandoSello()" (onClick)="confirmarRoto.set(null)" />
                      </div>
                    } @else {
                      <span class="t13-sello-acc">
                        <p-button label="Intacto" icon="pi pi-check" size="small" severity="secondary" [outlined]="true" [loading]="revisandoSello() === llave(a)" [disabled]="!!revisandoSello()"
                                  (onClick)="revisarSello(a, 'intacto')" [ariaLabel]="'Sello intacto en ' + a.code" />
                        <p-button label="Roto" size="small" [outlined]="true" severity="danger" [disabled]="!!revisandoSello()"
                                  (onClick)="pedirConfirmarRoto(llave(a), $event)" [ariaLabel]="'Sello roto en ' + a.code" />
                      </span>
                    }
                    <span class="t13-gris t13-sello-det">{{ a.productos_capturados }} {{ a.productos_capturados === 1 ? 'producto' : 'productos' }}@if (a.finished_at) { · cerrado a las {{ a.finished_at | mxFecha: 'hora' }}}</span>
                  </li>
                }
              </ul>
            </section>
          }

          <!-- [ICR.PB.4] Nivel 0 en preconteo: qué se está contando y UN botón, cortar. El acta todavía no aplica. -->
          @if (enPreconteo()) {
            <!-- Un estado sano no lleva el borde de alerta; sólo si nadie puede contar o no se pudo leer. -->
            <section class="t13-veredicto" [class.is-nomedida]="avancePreconteo().alerta" aria-labelledby="t13-pc-tit">
              <p id="t13-pc-tit" class="t13-v-tit"><i class="pi pi-box" aria-hidden="true"></i> En preconteo de bodega</p>
              <p class="t13-v-det">{{ avancePreconteo().texto }}</p>
              @if (puedeCortar()) {
                @if (confirmarCorte()) {
                  <div class="t13-motivos" role="group" aria-label="Confirmar el corte">
                    <span class="t13-gris">Se toma lo que dice Kepler y se congela la tienda. Hazlo con la tienda cerrada.</span>
                    <p-button label="Cortar ahora" icon="pi pi-check" [loading]="cortando()" [disabled]="cortando()" (onClick)="cortar()" />
                    <p-button label="Todavía no" [text]="true" [disabled]="cortando()" (onClick)="confirmarCorte.set(false)" />
                  </div>
                } @else {
                  <p-button label="Hacer el corte" icon="pi pi-flag" (onClick)="confirmarCorte.set(true)" styleClass="t13-v-btn" />
                }
              }
            </section>
          } @else {
          <!-- Nivel 0: el veredicto del acta. [ICR.13+13.F.S] Firmada con salvedades ya no pide nada: tono neutro, candado. -->
          <section class="t13-veredicto" [class.is-cumple]="veredicto().tono === 'cumple'" [class.is-falta]="veredicto().tono === 'falta'"
                   [class.is-nomedida]="veredicto().tono === 'no_medida'" aria-labelledby="t13-v-tit">
            <p id="t13-v-tit" class="t13-v-tit">
              <i class="pi" [class.pi-check-circle]="veredicto().tono === 'cumple'" [class.pi-times-circle]="veredicto().tono === 'falta'"
                 [class.pi-question-circle]="veredicto().tono === 'no_medida'" [class.pi-lock]="veredicto().tono === 'cerrada'" [class.pi-clock]="veredicto().tono === 'en_curso'" aria-hidden="true"></i>
              {{ veredicto().titulo }}
            </p>
            @if (veredicto().detalle) { <p class="t13-v-det">{{ veredicto().detalle }}</p> }
            @if (contandose() && resumenDelCorte(); as rc) { <p class="t13-v-det">Al corte: {{ rc }}</p> }
            <!-- [ICR.RD3c] (D33) Cerrar el reconteo de diferencias: lo que falta recontar pasa a Prevención. Una sola vez. -->
            @if (e.diferencias; as d) {
              <!-- [ICR.RD.M9] Cuánto avanzó el recuento, por ubicación. -->
              @if (avance(); as a) { <p class="t13-v-det">Recuento: {{ textoDelAvance(a) }}</p> }
              @if (d.corte) {
                <p class="t13-v-det">Recuento cerrado a las {{ d.corte.en | mxFecha: 'hora' }} por {{ d.corte.nombre || 'sin nombre' }}.</p>
              }
              @if (ofreceCerrarReconteo()) {
                @if (confirmarReconteo()) {
                  <div class="t13-motivos" role="group" aria-label="Confirmar el cierre del recuento">
                    <!-- [ICR.RD.M8] Lo irreversible se confirma con su cifra. -->
                    <span class="t13-gris">{{ textoDeCerrarRecuento(avance()) }}</span>
                    <p-button label="Cerrar el recuento" icon="pi pi-check" [loading]="cerrandoReconteo()" [disabled]="cerrandoReconteo()" (onClick)="cerrarReconteo()" styleClass="t13-rec-ok" />
                    <p-button label="Todavía no" [text]="true" [disabled]="cerrandoReconteo()" (onClick)="confirmarReconteo.set(false)" />
                  </div>
                } @else {
                  <p-button label="Cerrar recuento" icon="pi pi-stop-circle" (onClick)="pedirCerrarReconteo()" styleClass="t13-v-btn" />
                }
              }
            }
            <!-- [ICR.13+13.F] La firma del acta: el capitán del folio o Dirección, una sola vez. El servidor la recalcula al firmar. -->
            @if (e.firma; as fi) {
              @if (fi.firmada) {
                <p class="t13-v-det"><b>{{ fi.con_salvedades ? 'Acta firmada con salvedades' : 'Acta firmada' }}</b> por {{ fi.firmado_por || 'sin nombre' }}{{ fi.como === 'direccion' ? ' (Dirección)' : fi.como === 'capitan' ? ' (capitán)' : '' }}
                  el {{ fi.firmado_en | mxFecha }}. El conteo quedó cerrado.</p>
                <!-- [ICR.13+13.F.S] Lo que no se terminó quedó escrito al firmar: se lee aquí, tal cual. -->
                @if (fi.con_salvedades && fi.salvedades) { <p class="t13-v-det t13-salv-txt">Salvedades: {{ fi.salvedades }}</p> }
                <!-- [ICR.13+13.O15] Con el acta firmada sigue cerrar con el ajuste. [O15.3] Quien cierra escoge cómo, viendo lo que mueve cada forma. -->
                @if (e.cierre; as ci) {
                  @if (ci.cerrado) {
                    <!-- [ICR.8E.33] Cerrado no es terminado: hasta que Prevención acaba, el cierre es parcial. -->
                    @if (ci.etapa; as et) {
                      <p class="t13-v-det"><b>{{ textoDeEtapa(et).titulo }}</b> {{ textoDeEtapa(et).detalle }}
                        @if (puedeVerSeguimiento()) { <a [routerLink]="['/almacen/seguimiento']" [queryParams]="{ folio: countId }" class="t13-liga">Ver en Seguimiento</a> }</p>
                    } @else {
                      <p class="t13-v-det"><b>Folio cerrado.</b> Lo que no pasó al ajuste se quedó como Kepler.</p>
                    }
                    @if (tieneSupervisar()) {
                      <a [routerLink]="['/almacen/inventory/sessions', countId, 'ajuste']" class="t13-liga t13-v-liga">Ver el ajuste <i class="pi pi-arrow-right" aria-hidden="true"></i></a>
                    } @else {
                      <p class="t13-gris">El ajuste para Kepler lo genera quien concilia inventarios.</p>
                    }
                  } @else if (ci.puede_cerrar && e.diferencias) {
                    <!-- [ICR.8E.33] (Edgar, 2026-12-27) Con recuento de diferencias hay una sola forma de cerrar: el ajuste inicial. -->
                    @if (confirmarCierre()) {
                      <div role="group" aria-labelledby="t13-ini">
                        <p id="t13-ini" class="t13-v-det"><b>Ajuste inicial, y lo demás pasa a Prevención</b></p>
                        <ul class="t13-lista" aria-live="polite">
                          @for (l of ajusteInicial().lineas; track $index) { <li>{{ l }}</li> }
                        </ul>
                        <div class="t13-motivos">
                          <span class="t13-gris">El cierre es parcial: el inventario se finaliza cuando Prevención termina. El folio no se reabre.</span>
                          <p-button label="Hacer el ajuste inicial" icon="pi pi-check" [loading]="cerrando()" [disabled]="cerrando() || !ajusteInicial().disponible" (onClick)="cerrarFolio()" />
                          <p-button label="Todavía no" [text]="true" [disabled]="cerrando()" (onClick)="confirmarCierre.set(false)" />
                        </div>
                      </div>
                    } @else {
                      <p-button label="Ajuste inicial" icon="pi pi-lock" (onClick)="abrirAjusteInicial()" styleClass="t13-v-btn" />
                      <p class="t13-gris">Lo que más dinero mueve pasa a Prevención; lo demás se ajusta a lo contado.</p>
                    }
                  } @else if (ci.puede_cerrar) {
                    @if (confirmarCierre()) {
                      <!-- [O15.3] Las dos formas, con lo que cada una mueve en Kepler. Ninguna viene escogida: el cierre no se deshace. -->
                      <fieldset class="t13-modos" [disabled]="cerrando()">
                        <legend>¿Qué pasa al ajuste?</legend>
                        @for (op of opcionesDeCierre(); track op.modo) {
                          <div class="t13-modo">
                            <p-radiobutton [inputId]="'t13-modo-' + op.modo" name="t13-modo" [value]="op.modo" [ngModel]="modoCierre()"
                                           (ngModelChange)="modoCierre.set($event)" [disabled]="!op.disponible" />
                            <label [for]="'t13-modo-' + op.modo">
                              <span class="t13-modo-tit">{{ op.titulo }}</span>
                              @for (l of op.lineas; track $index) { <span class="t13-gris">{{ l }}</span> }
                            </label>
                          </div>
                        }
                      </fieldset>
                      <div class="t13-motivos" role="group" aria-label="Confirmar el cierre del folio">
                        <span class="t13-gris">El folio no se reabre.</span>
                        <p-button label="Cerrar ahora" icon="pi pi-check" [loading]="cerrando()" [disabled]="cerrando() || !modoCierre()" (onClick)="cerrarFolio()" />
                        <p-button label="Todavía no" [text]="true" [disabled]="cerrando()" (onClick)="confirmarCierre.set(false)" />
                      </div>
                    } @else {
                      <p-button label="Cerrar con ajuste" icon="pi pi-lock" (onClick)="abrirCierre()" styleClass="t13-v-btn" />
                    }
                  } @else if (ci.motivo) {
                    <p class="t13-gris">{{ ci.motivo }}</p>
                  }
                } @else {
                  <p class="t13-gris">Falta el ajuste en Kepler.</p>
                }
              } @else if (fi.puede_firmar) {
                @if (confirmarFirma()) {
                  <div class="t13-motivos" role="group" aria-label="Confirmar la firma del acta">
                    <span class="t13-gris">Al firmar se cierra el conteo: ya no se aceptan capturas ni recuentos. No cambia la existencia.</span>
                    <p-button label="Firmar ahora" icon="pi pi-check" [loading]="firmando()" [disabled]="firmando()" (onClick)="firmarActa(false)" />
                    <p-button label="Todavía no" [text]="true" [disabled]="firmando()" (onClick)="confirmarFirma.set(false)" />
                  </div>
                } @else {
                  <p-button label="Firmar el acta" icon="pi pi-pencil" (onClick)="confirmarFirma.set(true)" styleClass="t13-v-btn" />
                }
              } @else if (veredicto().tono === 'cumple' && fi.motivo) {
                <p class="t13-v-det">{{ fi.motivo }}</p>
              }
            }
            <!-- Con el campo de salvedades abierto, su «Firmar ahora» es la única acción principal. -->
            @if (puedeTercerConteo() && !confirmarSalvedades()) {
              <p-button label="Hacer un tercer conteo" icon="pi pi-mobile" (onClick)="irARecontar()" styleClass="t13-v-btn" />
            }
            <!-- [ICR.13+13.F.S] El acta no cumple: sólo Dirección la cierra, escribiendo por qué. Va después del tercer conteo
                 y en secundario: lo primero sigue siendo terminar lo que falta. -->
            @if (e.firma?.puede_firmar_con_salvedades && !e.firma?.firmada) {
              @if (confirmarSalvedades()) {
                <div class="t13-salv" role="group" aria-labelledby="t13-salv-lbl">
                  <label id="t13-salv-lbl" for="t13-salv-in">Por qué se cierra sin cumplir</label>
                  <textarea id="t13-salv-in" pTextarea rows="3" maxlength="2000" [disabled]="firmando()" aria-describedby="t13-salv-ayuda"
                            [ngModel]="salvedadesTexto()" (ngModelChange)="salvedadesTexto.set($event)"></textarea>
                  <span id="t13-salv-ayuda" class="t13-gris">
                    @if (faltanLetras()) { Faltan {{ faltanLetras() }} letras. }
                    Se cierra el conteo y lo que falta queda escrito en el acta. No cambia la existencia.
                  </span>
                  <div class="t13-motivos">
                    <p-button label="Firmar ahora" icon="pi pi-check" [loading]="firmando()" [disabled]="firmando() || !!faltanLetras()" (onClick)="firmarActa(true)" />
                    <p-button label="Todavía no" [text]="true" [disabled]="firmando()" (onClick)="cerrarSalvedades()" />
                  </div>
                </div>
              } @else {
                <p-button label="Firmar con salvedades" icon="pi pi-pencil" [outlined]="true" severity="secondary" (onClick)="abrirSalvedades()" styleClass="t13-v-btn t13-salv-abrir" />
              }
            }
          </section>
          }

          <!-- [ICR.PB.4] (segunda auditoría, rojo 1) Un sello roto cuyo anaquel nadie puede contar se dice aquí, con su salida. -->
          @if (rotosSinDueno().length) {
            <div class="t13-aviso" role="status">
              <i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
              <span>{{ rotosSinDueno().join(', ') }}: sello roto y nadie lo puede contar. Quita la reserva.</span>
              @if (puedeQuitarReserva()) {
                <p-button label="Quitar reserva" size="small" [outlined]="true" severity="secondary" [loading]="quitandoReserva()" (onClick)="quitarReserva()" />
              }
            </div>
          }

          <!-- [ICR.PB.4] En preconteo no hay acta ni tareas todavía: el motor no reparte sin corte, y la tira y «Lo que espera»
               hablarían del inventario del día. Se ven desde el corte. -->
          @if (!enPreconteo()) {
          @if (!motor().al_dia) { <p class="t13-aviso" role="status"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> {{ motor().texto }}</p> }

          @if (compacto()) {
          <!-- ⭐ [ICR.FL.SUP] (Edgar, 2026-12-20: «mucho scroll para validar la información») La pregunta del supervisor es
               «¿dónde meto la mano ahora?»: todo lo que espera su decisión, junto y con su botón. Lo demás, a un toque. -->
          @if (contandose()) {
            <section class="t13-sec t13-atiende" aria-labelledby="t13-atiende">
              <h2 id="t13-atiende" class="t13-h2">Atiende ahora{{ atiende() ? ' · ' + atiende() : '' }}</h2>
              <!-- [ICR.FL.R7] Los códigos que nadie reconoció se nombran durante el conteo: después, 52 de 52 se quedaron sin nombre. -->
              @if (sinNombre()) { <app-inventory-sin-nombre-aviso [countId]="countId" [frenaElActa]="false" /> }
              @if (tableroFalla()) { <p class="t13-gris" role="status">No se pudo leer el tablero: no se sabe si hay un anaquel detenido.</p> }
              @if (atiende() > sinNombre()) {
                <ul class="t13-lista">
                  @for (a of anaquelesQuietos(); track llave(a)) {
                    <li><ng-container [ngTemplateOutlet]="anaquelTpl" [ngTemplateOutletContext]="{ $implicit: a, donde: 'atiende' }" /></li>
                  }
                  @for (t of viejas(); track t.tarea_id) {
                    <li><ng-container [ngTemplateOutlet]="viejaTpl" [ngTemplateOutletContext]="{ $implicit: t }" /></li>
                  }
                  @for (t of atoradas(); track t.tarea_id) {
                    <li><ng-container [ngTemplateOutlet]="atoradaTpl" [ngTemplateOutletContext]="{ $implicit: t }" /></li>
                  }
                </ul>
              } @else if (!tableroFalla() && !atiende()) {
                <p class="t13-nada"><i class="pi pi-check" aria-hidden="true"></i> {{ sellos().length ? 'Sólo los sellos de arriba.' : antes().length ? 'Sólo lo de abajo.' : 'Nada que atender: todo avanza solo.' }}</p>
              }
            </section>
          }
          <ng-container [ngTemplateOutlet]="antesTpl" />
          <details class="t13-pleg">
            <summary>{{ contandose() ? 'Recuentos por hacer' : 'Quedó sin hacer' }} · {{ espera() }}</summary>
            @if (lineas().length) { <ng-container [ngTemplateOutlet]="lineasTpl" /> }
            @else { <p class="t13-nada">Todavía no hay recuentos: salen cuando se cierran los anaqueles.</p> }
          </details>
          } @else {
          <!-- Secundario, de un vistazo: cuánto espera y dónde se atora. Cada cifra se abre abajo, en su lista. -->
          <app-metric-strip [items]="cifras()" [instant]="true" ariaLabel="Lo que espera en el 13+13" density="compact" />
          <ng-container [ngTemplateOutlet]="antesTpl" />
          @if (nadaAtorado()) { <p class="t13-gris t13-nada"><i class="pi pi-check" aria-hidden="true"></i> Nada atorado: ninguna tarea espera.</p> }


          <!-- Secundario: lo que espera. [ICR.13+13.F.S] Con el conteo cerrado ya nadie lo hace: se dice «Quedó sin hacer». -->
          <section class="t13-sec" aria-labelledby="t13-espera">
            <h2 id="t13-espera" class="t13-h2">{{ contandose() ? 'Lo que espera' : 'Quedó sin hacer' }} · {{ espera() }}</h2>
            <!-- Una lista y no una rejilla: son pocos renglones, sin acciones, y en el teléfono del supervisor una tabla de
                 cuatro columnas no cabe. Cada número dice qué es (nunca una columna sin encabezado). -->
            @if (lineas().length) {
              <ng-container [ngTemplateOutlet]="lineasTpl" />
            } @else {
              <p class="t13-nada">Todavía no hay tareas de recuento: salen cuando se cierran los anaqueles.</p>
            }

            @if (viejas().length && contandose()) {
              <h3 class="t13-h3">Tomadas hace más de {{ limite }} minutos</h3>
              <ul class="t13-lista">
                @for (t of viejas(); track t.tarea_id) {
                  <li>
                    <ng-container [ngTemplateOutlet]="viejaTpl" [ngTemplateOutletContext]="{ $implicit: t }" />
                  </li>
                }
              </ul>
            }

            <!-- [ICR.13+13.E14] Lo que nadie del equipo puede recontar sin ser quien lo contó. El supervisor del folio (o el
                 capitán) autoriza, una por una, a quien lo contó; nunca es automático y queda en el acta. -->
            @if (atoradas().length && contandose()) {
              <h3 class="t13-h3">Sin quién lo recuente · {{ atoradas().length }}</h3>
              <ul class="t13-lista">
                @for (t of atoradas(); track t.tarea_id) {
                  <li>
                    <ng-container [ngTemplateOutlet]="atoradaTpl" [ngTemplateOutletContext]="{ $implicit: t }" />
                  </li>
                }
              </ul>
            }
          </section>

          }

          <!-- [ICR.RD3c] (D31, D34) Lo que el reconteo no resolvió: se queda como Kepler y lo trabaja Prevención. Sólo cuántos
               y por qué: la pantalla del supervisor es ciega (ni cantidades ni Kepler); los productos los ve Prevención. -->
          <!-- [ICR.8E.33] Cerrado el folio, Prevención trabaja su lista en Seguimiento: aquí ya no se repite otra cuenta. -->
          @if (prevencion().length && !e.cierre?.etapa) {
            <section class="t13-sec" aria-labelledby="t13-prev">
              <h2 id="t13-prev" class="t13-h2">Sin confirmar · {{ e.diferencias?.prevencion?.total }} {{ e.diferencias?.prevencion?.total === 1 ? 'producto' : 'productos' }}</h2>
              <p class="t13-gris">{{ e.cierre?.cerrado ? 'Se quedaron como Kepler.' : 'En el ajuste inicial, los que más dinero mueven pasan a Prevención y los demás se ajustan.' }}@if (e.cierre?.cerrado && puedeVerSeguimiento()) { <a [routerLink]="['/almacen/seguimiento']" [queryParams]="{ folio: countId }" class="t13-liga">Ver en Seguimiento</a> }</p>
              <ul class="t13-lista">
                <!-- ⭐ [ICR.RD7] (Edgar, 2026-12-22) Cada motivo se abre a sus productos: nombre, SKU y lugar; las cantidades,
                     sólo cuando ya nadie puede contar (lo decide el servidor). -->
                @for (r of prevencion(); track r.motivo) {
                  <li class="t13-prev-mot">
                    <button type="button" class="t13-prev-btn" [attr.aria-expanded]="prevAbierto() === r.motivo" [attr.aria-controls]="'t13-prev-' + r.motivo"
                            (click)="abrirPrevencion(r.motivo)">
                      <b>{{ r.texto }}</b>
                      <span class="num">{{ r.productos }} {{ r.productos === 1 ? 'producto' : 'productos' }}
                        <i class="pi" [class.pi-chevron-up]="prevAbierto() === r.motivo" [class.pi-chevron-down]="prevAbierto() !== r.motivo" aria-hidden="true"></i></span>
                    </button>
                    @if (prevAbierto() === r.motivo) {
                      <div class="t13-prev-abierto" [id]="'t13-prev-' + r.motivo">
                        @if (prevCargando() && !prevDatos()) {
                          <p class="t13-gris" role="status">Cargando los productos…</p>
                        } @else if (prevFalla()) {
                          <p class="t13-gris" role="alert">No se pudieron cargar los productos.
                            <p-button label="Reintentar" size="small" [text]="true" (onClick)="cargarPrevencion()" /></p>
                        } @else {
                          <ul class="t13-prev-prods">
                            @for (p of productosALaVista(r.motivo); track p.item_id) {
                              <li>
                                <b>{{ p.producto || 'Producto sin nombre' }}</b>
                                <span class="t13-gris">{{ dondeDePrevencion(p) }}</span>
                                @if (cantidadesDePrevencion(p); as c) { <span class="t13-prev-cant">{{ c }}</span> }
                              </li>
                            }
                          </ul>
                          @if (productosDe(r.motivo).length > PRODUCTOS_A_LA_VISTA && !prevVerTodos()) {
                            <p-button [label]="'Ver los ' + productosDe(r.motivo).length" size="small" [text]="true" (onClick)="prevVerTodos.set(true)" />
                          }
                          @if (!prevDatos()?.cantidades) { <p class="t13-gris">Las cantidades se ven cuando se cierra el recuento y nadie está contando.</p> }
                        }
                      </div>
                    }
                  </li>
                }
              </ul>
            </section>
          }

          <!-- [ICR.8E.19] Lo que al recontar resultó ser otro producto: qué decía, qué es, dónde y quién lo corrigió. Sin
               cantidades: esta pantalla es ciega mientras se cuenta. -->
          @if (corregidos().length) {
            <section class="t13-sec" aria-labelledby="t13-corr">
              <h2 id="t13-corr" class="t13-h2">Era otro producto · {{ corregidos().length }}</h2>
              <p class="t13-gris">Se anotó un producto por otro y se corrigió al recontar.</p>
              <ul class="t13-lista">
                @for (c of corregidosALaVista(); track c.tarea_id) {
                  <li>
                    <span>@if (c.lugar) { <b>{{ c.lugar }}</b> · }decía {{ c.antes.producto || c.antes.sku || 'sin nombre' }}, es <b>{{ c.despues.producto || c.despues.sku || 'sin nombre' }}</b></span>
                    <span class="t13-gris">{{ c.por || 'Sin nombre' }} · {{ c.en | mxFecha: 'hora' }}</span>
                  </li>
                }
              </ul>
              @if (corregidos().length > PRODUCTOS_A_LA_VISTA && !verCorregidos()) {
                <p-button [label]="'Ver los ' + corregidos().length" size="small" [text]="true" (onClick)="verCorregidos.set(true)" />
              }
            </section>
          }

          <!-- [ICR.8E.9] Lo que se agregó con el nivel ya cerrado: dónde, por qué y quién. Sin cantidades. -->
          @if (agregados().length) {
            <section class="t13-sec" aria-labelledby="t13-agr">
              <h2 id="t13-agr" class="t13-h2">Agregado después de cerrar · {{ agregados().length }}</h2>
              <ul class="t13-lista">
                @for (x of agregadosALaVista(); track x.envio) {
                  <li>
                    <span>@if (x.lugar) { <b>{{ x.lugar }}</b> · }{{ x.producto || x.sku || 'Producto sin nombre' }}<br /><span class="t13-gris">{{ x.motivo }}</span></span>
                    <span class="t13-gris">{{ x.por || 'Sin nombre' }} · {{ x.en | mxFecha: 'hora' }}</span>
                  </li>
                }
              </ul>
              @if (agregados().length > PRODUCTOS_A_LA_VISTA && !verAgregados()) {
                <p-button [label]="'Ver los ' + agregados().length" size="small" [text]="true" (onClick)="verAgregados.set(true)" />
              }
            </section>
          }

          <!-- Terciario: las condiciones del acta -->
          <details [class.t13-sec]="!compacto()" class="t13-pleg t13-acta" aria-labelledby="t13-acta" [attr.open]="compacto() ? null : ''">
            <summary [attr.tabindex]="compacto() ? null : -1"><h2 id="t13-acta" class="t13-h2">El acta{{ compacto() ? ' · ' + resumenDelActa() : '' }}</h2></summary>
            <ol class="t13-conds">
              @for (c of e.acta.condiciones; track c.numero) {
                <li [class.is-ok]="c.medida && c.cumple && !c.informativa">
                  <span class="t13-c-est" [class.is-mal]="c.medida && !c.cumple" [class.is-nm]="!c.medida" [class.is-rep]="c.medida && !!c.informativa">{{ textoDeCondicion(c) }}</span>
                  <span><b>{{ c.nombre }}</b><span class="t13-c-det"> · {{ c.detalle }}</span></span>
                </li>
              }
            </ol>
            <!-- [ICR.13+13.E14] Las excepciones autorizadas van con el acta: nunca se esconden. -->
            @if (excepciones().length) {
              <h3 class="t13-h3">Excepciones autorizadas · {{ excepciones().length }}</h3>
              <ul class="t13-lista">
                @for (x of excepciones(); track x.tarea_id + x.user_id) {
                  <li><span>{{ x.texto }} · {{ x.en | mxFecha: 'hora' }}</span></li>
                }
              </ul>
            }
          </details>
          }

          <details [class.t13-sec]="!compacto()" class="t13-pleg" aria-labelledby="t13-gente" [attr.open]="compacto() ? null : ''">
            <summary [attr.tabindex]="compacto() ? null : -1"><h2 id="t13-gente" class="t13-h2">Personas{{ compacto() ? ' · ' + (e.contadores.length + e.recontadores.length) : '' }}</h2></summary>
            <!-- [ICR.13+13.COMIDA] Sólo si alguien puede ir a comer (nada tomado): a quién, y cuántos a la vez. -->
            @if (comida(); as m) { <p class="t13-comida" role="status">{{ m }}</p> }
            <div class="t13-gente">
              <div>
                <h3 class="t13-h3">Contadores · {{ e.contadores.length }}</h3>
                <ul class="t13-lista">
                  @for (c of contadores(); track c.user_id) {
                    <li>
                      <span><b>{{ c.nombre }}</b> · {{ c.termino ? (c.renglones === 0 ? 'terminó sin anotar productos' : 'terminó ' + (c.termino | mxFecha: 'hora')) : c.ahora }}@if (c.termino && c.ahora) { · {{ c.ahora }} }@if (c.bodega) { · cuenta la bodega }</span>
                      @if (c.muestra) { <span class="t13-gris">muestra ronda {{ c.muestra.ronda }}: {{ c.muestra.texto }}</span> }
                      <!-- [ICR.RD3c] (D32) La calidad del conteo sale del reconteo de diferencias. -->
                      @if (c.calidad) { <span class="t13-gris">{{ c.calidad }}@if (c.calidad_baja) { · <b class="t13-baja">la más baja</b> }</span> }
                      <!-- [ICR.13+13.RC] Quien contó poco: el supervisor decide si se recuenta todo lo suyo. -->
                      @if (c.recontar !== null) {
                        @if (confirmarRecuento() === c.user_id) {
                          <div class="t13-motivos" role="group" [attr.aria-label]="'Recontar todo lo de ' + c.nombre">
                            <span class="t13-gris">Se recuentan sus {{ c.recontar }} renglones, ya no sólo una parte.</span>
                            <p-button label="Sí, recontar todo" size="small" severity="secondary" [loading]="ordenandoRecuento() === c.user_id"
                                      [disabled]="!!ordenandoRecuento()" (onClick)="ordenarRecuento(c.user_id, c.nombre)" />
                            <p-button label="No" size="small" [text]="true" [disabled]="!!ordenandoRecuento()" (onClick)="confirmarRecuento.set(null)" />
                          </div>
                        } @else {
                          <span class="t13-gris">contó {{ c.recontar }} renglones (el tope es {{ e.recuento_completo?.hasta }})</span>
                          <p-button label="Recontar todo" size="small" [outlined]="true" severity="secondary" [disabled]="!!ordenandoRecuento()"
                                    (onClick)="confirmarRecuento.set(c.user_id)" [ariaLabel]="'Recontar todo lo que contó ' + c.nombre" />
                        }
                      }
                    </li>
                  } @empty { <li class="t13-nada">Sin contadores asignados.</li> }
                </ul>
                <!-- [ICR.PB.2] La bodega reservada: quién la tiene, y soltarla si se atrasa. -->
                @if (bodega().length) {
                  <p class="t13-gris">La bodega está reservada a {{ bodega().length === 1 ? 'una persona' : bodega().length + ' personas' }}: nadie más recibe sus anaqueles.</p>
                  @if (puedeQuitarReserva()) {
                    <p-button label="Quitar reserva" size="small" [outlined]="true" severity="secondary" [loading]="quitandoReserva()" (onClick)="quitarReserva()" />
                    <p class="t13-gris">Quien ya terminó no vuelve a recibir anaqueles.</p>
                  }
                } @else if (asignadosFalla()) {
                  <p class="t13-gris">No se pudo leer si la bodega está reservada.</p>
                }
              </div>
              <div>
                <h3 class="t13-h3">Recontadores de fuera · {{ e.recontadores.length }}</h3>
                <ul class="t13-lista">
                  @for (r of recontadores(); track r.user_id) { <li><span><b>{{ r.nombre }}</b>@if (r.ahora) { · {{ r.ahora }} }</span></li> }
                  @empty { <li class="t13-nada">{{ e.diferencias ? 'Nadie de fuera: recuentan los contadores al terminar, y el supervisor.' : 'Sin recontadores: los recuentos los toma sólo el supervisor.' }}</li> }
                </ul>
                <h3 class="t13-h3">Supervisores · {{ e.supervisores.length }}</h3>
                <ul class="t13-lista">
                  @for (s of e.supervisores; track s.user_id) { <li>{{ s.nombre || 'Sin nombre' }}</li> }
                  @empty { <li class="t13-nada">{{ e.diferencias ? 'Sin supervisor.' : 'Sin supervisor: nadie puede hacer el tercer conteo.' }}</li> }
                </ul>
              </div>
            </div>
          </details>

          @if (!soloFirma()) {
          <details [class.t13-sec]="!compacto()" class="t13-pleg" aria-labelledby="t13-anaq" [attr.open]="compacto() ? null : ''">
            <summary [attr.tabindex]="compacto() ? null : -1"><h2 id="t13-anaq" class="t13-h2">Anaqueles{{ compacto() && tablero() && !tableroFalla() ? ' · ' + tablero()!.resumen.terminados + ' cerrados' : '' }}</h2></summary>
            @if (tableroFalla()) {
              <p class="t13-aviso" role="status">NO MEDIDO: no se pudo leer el tablero de anaqueles.</p>
            } @else if (tablero(); as b) {
              <p class="t13-resumen">{{ b.resumen.libres }} sin tomar · {{ b.resumen.tomados }} contándose · {{ b.resumen.terminados }} cerrados</p>
              @if (compacto() && porPasillo(); as pp) { <p class="t13-gris">Gente por pasillo: {{ pp }}</p> }
              @if (anaquelesTomados().length) {
                <ul class="t13-lista">
                  @for (a of anaquelesTomados(); track a.code) {
                    <li>
                      <ng-container [ngTemplateOutlet]="anaquelTpl" [ngTemplateOutletContext]="{ $implicit: a, donde: 'lista' }" />
                    </li>
                  }
                </ul>
              }
            }
          </details>
          }

          @if (e.inconsistencias.length || e.no_modelado.length || e.capturas_vs_count_1.no_cuadran.length) {
            <details class="t13-det">
              <summary>Lo que el motor no pudo reconstruir · {{ e.inconsistencias.length + e.no_modelado.length + e.capturas_vs_count_1.no_cuadran.length }}</summary>
              <ul class="t13-lista">
                @for (i of e.inconsistencias; track $index) { <li><b>{{ i.codigo }}</b> · {{ i.motivo }}</li> }
                @for (n of e.no_modelado; track $index) { <li>{{ n }}</li> }
                @if (e.capturas_vs_count_1.no_cuadran.length) {
                  <li>{{ e.capturas_vs_count_1.no_cuadran.length }} de {{ e.capturas_vs_count_1.renglones }} renglones no cuadran entre las capturas y el primer conteo.</li>
                }
              </ul>
            </details>
          }

          <!-- [ICR.8E.9] Sólo mientras se cuenta o se recuenta, y sólo en el inventario con recuento de diferencias. -->
          @if (puedeAgregarFaltante()) {
          <details class="t13-det">
            <summary>Agregar un producto que se saltaron</summary>
            <app-inventory-agregar-faltante [countId]="countId" (cambio)="cargar()" />
          </details>
          }

          <!-- [ICR.8E.23] Hasta que el folio se cierra. -->
          @if (e.por_revisar; as pr) {
          <details class="t13-det t13-apartar">
            <summary>Apartar un producto dudoso{{ pr.apartados.length ? ' · ' + pr.apartados.length : '' }}</summary>
            <app-inventory-apartar [countId]="countId" [apartados]="pr.apartados" (cambio)="cargar()" />
          </details>
          }

          @if (!soloFirma()) {
          <details class="t13-det">
            <summary>Ver el teórico de un producto</summary>
            <p class="t13-aviso" role="note"><i class="pi pi-eye" aria-hidden="true"></i>
              {{ avisoTeorico() }}</p>
            @if (!teorico()) {
              <form class="t13-busca" (ngSubmit)="buscar()">
                <label for="t13-q">Producto</label>
                <input pInputText id="t13-q" name="q" [(ngModel)]="q" autocomplete="off" placeholder="Nombre, clave o código" />
                <p-button type="submit" label="Buscar" size="small" [outlined]="true" [loading]="buscando()" />
              </form>
              @if (candidatos().length) {
                <ul class="t13-lista">
                  @for (p of candidatos(); track p.product_id) {
                    <li>
                      <span><b>{{ p.nombre }}</b> · {{ p.sku || 'sin clave' }}</span>
                      <p-button [label]="confirmarTeoricoDe() === p.product_id ? 'Sí, verlo' : 'Ver su teórico'" size="small"
                                [severity]="confirmarTeoricoDe() === p.product_id ? 'danger' : 'secondary'" [loading]="pidiendoTeorico() === p.product_id"
                                [disabled]="!!pidiendoTeorico()" (onClick)="verTeorico(p)" />
                    </li>
                  }
                </ul>
              } @else if (busquedaVacia()) {
                <p class="t13-nada">Ese producto no está en el folio.</p>
              }
            } @else {
              @if (teorico(); as t) {
                <p><b>{{ teoricoNombre() }}</b></p>
                <ul class="t13-lista">
                  @for (r of t.renglones; track r.item_id) {
                    <li><span>{{ r.sku || 'sin clave' }}</span><span class="num"><b>{{ r.esperado }}</b> {{ r.unidad || 'sin unidad' }}</span></li>
                  } @empty { <li class="t13-nada">Sin renglones de este producto en el folio.</li> }
                </ul>
                <p class="t13-gris">{{ t.aviso }}</p>
                @if (t.soltadas) { <p class="t13-gris">Se soltaron {{ t.soltadas }} tareas tuyas de este producto.</p> }
                <p-button label="Otro producto" size="small" [text]="true" (onClick)="otroTeorico()" />
              }
            }
          </details>
          }
        }
      </app-load-state>
    </div>
  `,
  styles: [
    `
      :host { display: block; }
      .t13 { max-width: 64rem; }
      .t13-head { display: flex; flex-wrap: wrap; justify-content: space-between; gap: var(--sp-3); align-items: flex-start; }
      .t13-volver, .t13-liga { font-size: var(--fs-sm); color: var(--text-muted); text-decoration: none; }
      /* [ICR.R6a] (D46) «Folios» llega a 44 px con el dedo; con mouse, --tap-min vale 0 y no cambia. */
      .t13-volver { display: inline-flex; align-items: center; gap: var(--sp-1); min-height: var(--tap-min); }
      .t13-volver:hover, .t13-liga:hover { color: var(--text-main); text-decoration: underline; }
      /* [ICR.13+13.O15] La liga al ajuste, con aire de botón para el dedo. */
      .t13-v-liga { display: inline-flex; align-items: center; gap: var(--sp-1); min-height: 44px; margin-top: var(--sp-2); }
      .t13-titulo { font-size: var(--fs-h2); font-weight: 700; margin: var(--sp-1) 0 0; color: var(--text-main); }
      .t13-meta { margin: var(--sp-1) 0 0; font-size: var(--fs-sm); color: var(--text-muted); }
      .t13-acciones { display: flex; flex-wrap: wrap; gap: var(--sp-2); align-items: center; }
      .t13-pausa { display: flex; gap: var(--sp-2); align-items: center; margin: 0 0 var(--sp-3); padding: var(--sp-2) var(--sp-3);
        border: 1px solid var(--warn-border); background: var(--warn-soft-bg); color: var(--warn-soft-fg); border-radius: var(--r-md); }
      .t13-veredicto { padding: var(--sp-4); border: 1px solid var(--border-color); border-radius: var(--r-lg); background: var(--card-bg); margin-bottom: var(--sp-3); }
      .t13-veredicto.is-falta { border-color: var(--bad-border); }
      .t13-veredicto.is-nomedida { border-color: var(--warn-border); }
      .t13-v-tit { margin: 0; font-size: var(--fs-h3); font-weight: 700; color: var(--text-main); display: flex; gap: var(--sp-2); align-items: baseline; }
      .t13-veredicto.is-cumple .t13-v-tit .pi { color: var(--ok-fg); }
      .t13-veredicto.is-falta .t13-v-tit .pi { color: var(--bad-fg); }
      .t13-veredicto.is-nomedida .t13-v-tit .pi { color: var(--warn-soft-fg); }
      .t13-v-det { margin: var(--sp-1) 0 0; color: var(--text-muted); font-size: var(--fs-body); }
      :host ::ng-deep .t13-v-btn { margin-top: var(--sp-3); min-height: 44px; }
      .t13-aviso { display: flex; gap: var(--sp-2); align-items: baseline; margin: 0 0 var(--sp-3); padding: var(--sp-2) var(--sp-3); font-size: var(--fs-sm);
        border: 1px solid var(--warn-border); background: var(--warn-soft-bg); color: var(--warn-soft-fg); border-radius: var(--r-md); }
      .t13-sec { margin-top: var(--sp-5); }
      .t13-h2 { font-size: var(--fs-lg); font-weight: 700; margin: 0 0 var(--sp-2); color: var(--text-main); }
      .t13-h3 { font-size: var(--fs-sm); font-weight: 600; margin: var(--sp-3) 0 var(--sp-1); color: var(--text-muted); }
      .num { text-align: right; font-variant-numeric: tabular-nums; }
      .t13-lista li.is-quieta, .t13-lista li.is-quieta b { color: var(--text-faint); font-weight: 400; }
      .t13-nada { color: var(--text-faint); font-size: var(--fs-sm); margin: 0; }
      .t13-gris { color: var(--text-faint); font-size: var(--fs-sm); }
      .t13-baja { color: var(--bad-soft-fg); font-weight: var(--fw-bold); }
      .t13-lista { list-style: none; margin: 0; padding: 0; }
      .t13-lista li.t13-prev-mot { display: block; padding: 0; }
      .t13-prev-btn { all: unset; box-sizing: border-box; display: flex; width: 100%; justify-content: space-between; align-items: center; gap: var(--sp-3);
        min-height: 2.75rem; padding: var(--sp-2) 0; cursor: pointer; color: var(--text-main); font-size: var(--fs-body); }
      .t13-prev-btn:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; border-radius: var(--r-sm); }
      .t13-prev-btn .pi { margin-left: var(--sp-1); font-size: var(--fs-xs); color: var(--text-muted); }
      .t13-prev-abierto { padding: 0 0 var(--sp-3); }
      .t13-prev-prods { list-style: none; margin: 0 0 var(--sp-2); padding: 0; display: grid; gap: var(--sp-2); }
      .t13-prev-cant { font-size: var(--fs-sm); color: var(--text-main); font-variant-numeric: tabular-nums; }
      .t13-sello-det { flex-basis: 100%; }
      .t13-nada { margin: var(--sp-1) 0 0; display: flex; gap: var(--sp-2); align-items: center; }
      .t13-lista li { display: flex; flex-wrap: wrap; justify-content: space-between; gap: var(--sp-1) var(--sp-3); align-items: center;
        padding: var(--sp-2) 0; border-bottom: 1px solid var(--border-color); font-size: var(--fs-body); color: var(--text-main); }
      /* [ICR.FL.S12] Va después de la regla general de la lista: antes, su align-items: center dejaba centrados estos productos. */
      .t13-lista .t13-prev-prods li { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; padding: var(--sp-2) var(--sp-3); border-radius: var(--r-md);
        background: var(--overlay-hover); border: 0; }
      .t13-conds { list-style: none; margin: 0; padding: 0; }
      .t13-conds li { display: flex; gap: var(--sp-3); align-items: baseline; padding: var(--sp-2) 0; border-bottom: 1px solid var(--border-color); color: var(--text-main); }
      .t13-c-est { flex: none; min-width: 6.5rem; font-size: var(--fs-sm); font-weight: 700; color: var(--ok-soft-fg); }
      .t13-c-est.is-mal { color: var(--bad-soft-fg); }
      .t13-c-est.is-nm { color: var(--warn-soft-fg); }
      .t13-c-est.is-rep { color: var(--text-muted); }
      .t13-c-det { color: var(--text-muted); font-size: var(--fs-sm); }
      .t13-gente { display: grid; grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr)); gap: var(--sp-4); }
      .t13-dos { display: inline-flex; flex-wrap: wrap; gap: var(--sp-2); }
      .t13-motivos { display: flex; flex-wrap: wrap; gap: var(--sp-2); align-items: center; flex-basis: 100%; }
      /* [ICR.13+13.F.S] La firma con salvedades: la etiqueta pegada a su campo, y el campo a todo el ancho del veredicto. */
      .t13-salv { display: flex; flex-direction: column; gap: var(--sp-1); margin-top: var(--sp-3); }
      .t13-salv label { font-size: var(--fs-sm); font-weight: 600; color: var(--text-main); }
      .t13-salv textarea { width: 100%; }
      .t13-salv .t13-motivos { margin-top: var(--sp-2); }
      .t13-salv-txt { white-space: pre-line; }
      .t13-modos { border: 0; margin: var(--sp-3) 0 var(--sp-2); padding: 0; display: flex; flex-direction: column; gap: var(--sp-2); min-width: 0; }
      .t13-modos legend { padding: 0; margin-bottom: var(--sp-1); font-size: var(--fs-sm); font-weight: 600; color: var(--text-main); }
      .t13-modo { display: flex; gap: var(--sp-2); align-items: flex-start; min-height: 44px; }
      .t13-modo label { display: flex; flex-direction: column; gap: 2px; cursor: pointer; }
      .t13-modo-tit { color: var(--text-main); font-size: var(--fs-body); font-weight: 600; }
      /* [ICR.PB.4] Intacto y Roto, separados: se tocan de pie frente al anaquel. Los 44 px en táctil, abajo (.t13 .p-button). */
      .t13-sello-acc { display: inline-flex; gap: var(--sp-5); }
      .t13-resumen { margin: 0 0 var(--sp-2); color: var(--text-main); font-variant-numeric: tabular-nums; }
      .t13-comida { margin: 0 0 var(--sp-2); color: var(--text-main); font-size: var(--fs-body); }
      /* [ICR.FL.SUP] Lo que no espera su mano: un renglón que se abre. La flecha es la del navegador, a la vista. */
      .t13-pleg { border-top: 1px solid var(--border-color); }
      .t13-pleg.t13-sec { border-top: 0; }
      .t13-pleg > summary { cursor: pointer; min-height: 44px; padding: var(--sp-2) 0; font-size: var(--fs-body); font-weight: 600; color: var(--text-main); }
      .t13-pleg > summary .t13-h2 { display: inline; font-size: inherit; font-weight: inherit; }
      .t13-pleg.t13-sec > summary { list-style: none; padding: 0; min-height: 0; pointer-events: none; }
      .t13-pleg.t13-sec > summary .t13-h2 { display: block; font-size: var(--fs-lg); font-weight: 700; }
      .t13-pleg > summary:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
      .t13-atiende { margin-top: var(--sp-3); }
      .t13-det { margin-top: var(--sp-5); border-top: 1px solid var(--border-color); padding-top: var(--sp-3); }
      .t13-det summary { cursor: pointer; font-weight: 600; color: var(--text-main); min-height: 44px; display: flex; align-items: center; }
      .t13-det summary:focus-visible { outline: 2px solid var(--action-ring); outline-offset: 2px; }
      .t13-busca { display: flex; flex-wrap: wrap; gap: var(--sp-2); align-items: center; margin-bottom: var(--sp-2); }
      .t13-busca label { font-size: var(--fs-sm); color: var(--text-muted); }
      /* En angosto (panel junto al menú abierto, o un teléfono) cada condición del acta se apila: su estado arriba y su
         texto debajo, en vez de una columna de 6.5rem que deja el texto en tres palabras por renglón. El contenedor es
         la sección del acta y no la página: la ayuda abre un cajón fijo y no debe quedar dentro de un contenedor. */
      .t13-acta { container-type: inline-size; }
      @container (max-width: 34rem) {
        .t13-conds li { flex-direction: column; gap: var(--sp-1); }
        .t13-c-est { min-width: 0; }
      }
      @media (pointer: coarse) {
        :host ::ng-deep .t13 .p-button { min-height: 44px; }
      }
    `,
  ],
})
export class ComercialInventoryTreceComponent {
  private readonly api = inject(TreceMasTreceApi);
  private readonly gate = inject(InventoryGateApi);
  private readonly preconteo = inject(PreconteoApi);
  private readonly svc = inject(ComercialService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly toast = inject(MessageService);
  /** `[ICR.FL.S7]` Un aviso a la vez: el nuevo reemplaza al anterior; encimados tapaban el título y ninguno se leía. */
  private avisar(m: ToastMessageOptions): void {
    this.toast.clear();
    this.toast.add(m);
  }
  /** `[ICR.FL.S5]` «Sí, está roto» quedaba bajo la barra de abajo del teléfono: al pedirlo, el renglón se trae al centro. */
  pedirConfirmarRoto(llave: string, ev?: Event): void {
    this.confirmarRoto.set(llave);
    const renglon = (ev?.target as HTMLElement | null)?.closest?.('li');
    if (renglon) setTimeout(() => renglon.scrollIntoView?.({ block: 'center' }));
  }
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly countId = this.route.snapshot.paramMap.get('id') ?? '';
  readonly limite = MINUTOS_DE_TOMADA_VIEJA;

  readonly estado = signal<Estado13 | null>(null);
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  readonly cargadoEn = signal<number | null>(null);
  readonly tablero = signal<InventoryRackBoard | null>(null);
  readonly tableroFalla = signal(false);
  readonly soltando = signal<string | null>(null);
  /** `[ICR.13+13.SOLTAR]` El anaquel que pide su motivo, y el que se está soltando (llave anaquel:vuelta). */
  readonly confirmarSoltar = signal<string | null>(null);
  readonly soltandoAnaquel = signal<string | null>(null);
  readonly motivos = MOTIVOS_PARA_SOLTAR;
  readonly llave = llaveDeAnaquel;
  /** `[ICR.PB.2]` Los asignados con su reserva; null = no se pudo leer (no se afirma «sin reserva»). */
  readonly asignados = signal<InventoryAssignment[] | null>(null);
  readonly asignadosFalla = signal(false);
  readonly quitandoReserva = signal(false);
  readonly bodega = computed(() => reservadosDeBodega(this.asignados() ?? []));
  readonly puedeQuitarReserva = computed(
    () => this.auth.user()?.permissions?.[Permission.COMMERCIAL_INVENTORY_ASIGNAR] === true && FOLIO_VIVO.includes(this.estado()?.folio.status ?? ''),
  );
  /** La hora con la que se calcula «hace N minutos»; se mueve con cada lectura, no con un reloj propio. */
  private readonly ahora = signal(Date.now());

  q = '';
  readonly buscando = signal(false);
  readonly candidatos = signal<BuscadorProducto[]>([]);
  readonly busquedaVacia = signal(false);
  readonly pidiendoTeorico = signal<string | null>(null);
  readonly teorico = signal<Teorico13 | null>(null);
  readonly teoricoNombre = signal('');

  /**
   * `[ICR.13+13.F.S]` Firmada con salvedades, el acta ya no pide nada: «Acta cerrada con salvedades», sin rojo (lo que
   * faltó lo dicen las salvedades y «El acta»). Si no, el veredicto de siempre.
   */
  readonly veredicto = computed<Omit<VeredictoDelActa, 'tono'> & { tono: VeredictoDelActa['tono'] | 'cerrada' | 'en_curso' }>(() => {
    const e = this.estado();
    if (e?.firma?.firmada && e.firma.con_salvedades) return { tono: 'cerrada', titulo: 'Acta cerrada con salvedades', detalle: null, numero: null };
    const v = veredictoDelActa(e?.acta);
    // ⭐ [ICR.FL.S3] Con gente contando, «faltan anaqueles» es el avance normal, no una alarma: se dice como avance y sin
    // rojo. Sólo si el tablero se leyó (si no, queda el veredicto del servidor tal cual).
    const b = this.tablero();
    if (this.contandose() && v.tono === 'falta' && v.numero === 1 && b && !this.tableroFalla()) {
      const total = b.resumen.libres + b.resumen.tomados + b.resumen.terminados;
      const sellos = this.sellos().length;
      return { tono: 'en_curso', titulo: `Contando: ${b.resumen.terminados} de ${total} anaqueles cerrados`, detalle: sellos ? `${sellos} ${sellos === 1 ? 'sello' : 'sellos'} por revisar` : null, numero: 1 };
    }
    // [ICR.FL.S10] Lo mismo al recontar: mientras quedan ubicaciones, es el avance normal. Sin nada por recontar y el acta sin
    // cumplir (productos en espera), queda el veredicto del servidor.
    const a = this.avance();
    if (this.contandose() && v.tono === 'falta' && v.numero === 2 && a?.faltan) {
      return { tono: 'en_curso', titulo: `Recontando: ${a.recontadas} de ${a.recontadas + a.faltan} ubicaciones`, detalle: null, numero: 2 };
    }
    return v;
  });
  /** `[ICR.13+13.F.S]` El folio se está contando (lo mismo que el servidor llama CONTABLES). Firmada el acta, ya no: nada se toma ni se suelta. */
  readonly contandose = computed(() => ['counting', 'review'].includes(this.estado()?.folio.status ?? ''));
  readonly motor = computed(() => textoDelMotor(this.estado()?.motor));
  readonly lineas = computed(() => lineasDeTareas(this.estado()?.tareas));
  readonly espera = computed(() => totalQueEspera(this.estado()?.tareas));
  readonly viejas = computed(() => tomadasViejas(this.estado()?.tomadas, this.ahora()));
  readonly soySupervisor = computed(() => esSupervisorDelFolio(this.estado()?.supervisores, this.auth.user()?.sub));
  /**
   * `[ICR.13+13.SOLTAR]` Soltar un anaquel: el supervisor DEL folio, con el folio vivo. `[ICR.PB.4]` También en preconteo: un
   * anaquel de bodega trabado se suelta igual (el servidor lo permite).
   */
  readonly puedeSoltarAnaquel = computed(() => this.soySupervisor() && FOLIO_VIVO.includes(this.estado()?.folio.status ?? ''));
  /** `[ICR.13+13.RC]` Ordenar el recuento completo de una persona: el supervisor DEL folio, ya cortado, y sin pausa. */
  readonly puedeOrdenarRecuento = computed(
    () => this.soySupervisor() && ['counting', 'review'].includes(this.estado()?.folio.status ?? '') && !this.estado()?.pausa,
  );
  readonly confirmarRecuento = signal<string | null>(null);
  readonly ordenandoRecuento = signal<string | null>(null);
  /** `[ICR.13+13.E14]` Lo que nadie puede recontar sin excepción, y las excepciones ya autorizadas (van con el acta). */
  readonly atoradas = computed(() => atoradasDelPanel(this.estado()?.atoradas));
  readonly excepciones = computed(() => (this.estado()?.excepciones ?? []).map((x) => ({ ...x, texto: textoDeExcepcion(x) })));
  /** `[ICR.8E.19]` Lo que al recontar resultó ser otro producto, lo último primero. */
  readonly corregidos = computed(() => [...(this.estado()?.corregidos ?? [])].reverse());
  readonly verCorregidos = signal(false);
  readonly corregidosALaVista = computed(() => (this.verCorregidos() ? this.corregidos() : this.corregidos().slice(0, PRODUCTOS_A_LA_VISTA)));
  /** `[ICR.8E.9]` Lo que se agregó en un nivel ya cerrado, lo último primero. */
  readonly agregados = computed(() => [...(this.estado()?.agregados ?? [])].reverse());
  readonly verAgregados = signal(false);
  readonly agregadosALaVista = computed(() => (this.verAgregados() ? this.agregados() : this.agregados().slice(0, PRODUCTOS_A_LA_VISTA)));
  /** Mientras se recuenta: cerrado el recuento, lo que falte pasa a Prevención. `agregados` ausente = el servidor todavía no sabe agregar. */
  readonly puedeAgregarFaltante = computed(() => {
    const e = this.estado();
    return this.soySupervisor() && this.contandose() && !!e?.diferencias && !e.diferencias.corte && !!e.agregados;
  });
  /** `[ICR.8E.8]` El anaquel que se está pasando, y a quién se le puede pasar. */
  readonly pasandoAnaquel = signal<string | null>(null);
  readonly puedenRecibir = computed(() => quienPuedeRecibir(this.estado()?.contadores ?? [], this.racksLeidos(), this.mano(), !!this.estado()?.diferencias));
  /** La decide el servidor: supervisor del folio o capitán, con el folio contándose. */
  readonly puedeAutorizar = computed(() => this.estado()?.puede_autorizar_excepcion === true);
  /** La tarea para la que se elige quién la recuenta, y la persona elegida (falta confirmar). */
  readonly eligiendo = signal<string | null>(null);
  readonly elegida = signal<{ tarea_id: string; user_id: string; nombre: string } | null>(null);
  readonly autorizando = signal<string | null>(null);
  /**
   * `[EA.1.5]` El tercer conteo sólo lo hace un supervisor del folio. Si quien mira es el ÚNICO, ver el teórico deja ese
   * producto sin quién lo recuente y el acta no cierra: el aviso lo dice y ver el teórico pide un segundo toque.
   */
  readonly unicoSupervisor = computed(() => this.soySupervisor() && (this.estado()?.supervisores.length ?? 0) <= 1);
  readonly avisoTeorico = computed(() =>
    !this.contandose()
      ? 'Queda registrado que lo viste.'
      : this.estado()?.diferencias // [ICR.RD3c] En el flujo de diferencias no hay tercer conteo.
      ? 'Queda registrado que lo viste, y ya no podrás recontar ese producto.'
      : this.unicoSupervisor()
      ? 'Eres el único supervisor de este folio. Si ves el teórico de un producto, nadie podrá hacer su tercer conteo y el acta no podrá cerrar. Antes pide que agreguen otro supervisor al folio.'
      : 'Queda registrado que lo viste, y ya no podrás recontar ese producto: su tercer conteo lo hará otro supervisor.',
  );
  readonly confirmarTeoricoDe = signal<string | null>(null);
  readonly puedeTercerConteo = computed(
    () => this.soySupervisor() && this.contandose() && hayTercerConteoPendiente(this.estado()?.tareas) && !this.estado()?.pausa,
  );
  /** `[ICR.13+13.E8]` Los anaqueles del tablero; `null` = sin tablero (no se afirma qué hace nadie). */
  private readonly racksLeidos = computed(() => (this.tableroFalla() ? null : (this.tablero()?.racks ?? null)));
  /** `[ICR.13+13.E8]` `[ICR.13+13.COMIDA]` Lo que cada quien trae en la mano fuera de su anaquel; `null` = no se sabe. */
  private readonly mano = computed(() => (this.tableroFalla() ? null : enLaManoDelTablero(this.tablero())));
  /** `[ICR.13+13.COMIDA]` Mandar a comer sólo se propone con el folio vivo (en preconteo, contando o en revisión). */
  private readonly folioVivo = computed(() => FOLIO_VIVO.includes(this.estado()?.folio.status ?? ''));
  /** Cada contador con su último veredicto de muestra (la ronda más alta). */
  readonly contadores = computed(() => {
    const e = this.estado();
    if (!e) return [];
    const racks = this.racksLeidos();
    const mano = this.mano();
    return e.contadores.map((c) => {
      const v = e.veredictos.filter((x) => x.user_id === c.user_id).sort((a, b) => b.ronda - a.ronda)[0];
      /** `[ICR.13+13.COMIDA]` Libre (nada tomado), sigue en el folio y con algo ya cerrado. */
      const comida = this.folioVivo() && puedeIrAComer(c, racks, mano);
      /**
       * `[ICR.13+13.E8]` «contando TD06», «ayudando en TE04 · nivel 3», o «libre · puede ir a comer». Quien terminó sólo
       * dice algo si recuenta lo ajeno (`[ICR.13+13.E9]`); la fila ya dice «terminó HH:mm».
       */
      // `[ICR.13+13.F.S]` Con el folio cerrado nadie cuenta: no se dice «contando TD06» por un anaquel que quedó tomado.
      const ahora = !this.folioVivo() ? '' : comida ? TEXTO_PUEDE_IR_A_COMER : c.termino ? queHaceElRecontador(c.user_id, racks, mano) : queHaceElContador(c.user_id, racks, mano);
      return {
        user_id: c.user_id,
        nombre: c.nombre || 'Sin nombre',
        termino: c.termino,
        /** `[ICR.13+13.SIM]` 0 = terminó sin anotar ningún producto (llegó cuando ya no quedaba anaquel). Una API vieja no lo manda: null. */
        renglones: c.renglones ?? null,
        ahora,
        comida,
        /** `[ICR.13+13.COMIDA]` Para el tope de «no más de N a la vez». */
        en_el_piso: sigueEnElFolio(c, racks, mano),
        ultimo: ultimoCierre(c.user_id, mano),
        muestra: v ? { ronda: v.ronda, texto: nombreDeVeredicto(v.veredicto) + (v.errores ? ` (${v.errores} con error)` : '') } : null,
        bodega: this.bodega().includes(c.user_id),
        /** `[ICR.RD3c]` (D32) De sus ubicaciones recontadas, en cuántas coincidió; `null` sin reconteo. */
        calidad: textoDeCalidad(e.diferencias, c.user_id),
        /** `[ICR.RD.M10]` La calidad más baja del recuento se señala; un empate no señala a nadie. */
        calidad_baja: laCalidadMasBaja(e.diferencias) === c.user_id,
        /** `[ICR.13+13.RC]` Cuántos renglones contó, si el supervisor le puede ordenar recontar todo; si no, null. */
        recontar: this.puedeOrdenarRecuento() ? renglonesSiSePuedeRecontar(e.recuento_completo, c.user_id) : null,
      };
    });
  });
  /** `[ICR.13+13.COMIDA]` Los recontadores con lo que traen en la mano: «recontando», «libre · puede ir a comer» o nada. */
  readonly recontadores = computed(() => {
    const e = this.estado();
    if (!e) return [];
    const racks = this.racksLeidos();
    const mano = this.mano();
    return e.recontadores.map((r) => {
      const comida = this.folioVivo() && puedeIrAComer({ user_id: r.user_id, termino: null }, racks, mano);
      return {
        user_id: r.user_id,
        nombre: r.nombre || 'Sin nombre',
        ahora: !this.folioVivo() ? '' : comida ? TEXTO_PUEDE_IR_A_COMER : queHaceElRecontador(r.user_id, racks, mano),
        comida,
        ultimo: ultimoCierre(r.user_id, mano),
      };
    });
  });
  /**
   * ⭐ `[ICR.13+13.COMIDA]` «Buen momento para mandar a comer a: Claudia, David · no más de 2 a la vez», o `null` si nadie
   * puede ir. Quien sigue en el folio: contadores sin terminar (o que recuentan lo ajeno) y recontadores.
   */
  readonly comida = computed(() =>
    textoDeComida([
      ...this.contadores().map((c) => ({ user_id: c.user_id, nombre: c.nombre, en_el_piso: c.en_el_piso, comida: c.comida, ultimo: c.ultimo })),
      ...this.recontadores().map((r) => ({ user_id: r.user_id, nombre: r.nombre, en_el_piso: true, comida: r.comida, ultimo: r.ultimo })),
    ]),
  );
  /** La tira de cifras: lo que espera, el tercer conteo, lo atorado y los anaqueles. ⛔ Sin tablero, NO MEDIDO (no «0 de 0»). */
  readonly cifras = computed<MetricStripItem[]>(() => {
    const e = this.estado();
    // `[ICR.RD3c]` En el flujo de diferencias no hay terceros conteos: la cifra que decide es la de los reconteos.
    const dif = !!e?.diferencias;
    const tercer = (e?.tareas ?? []).find((t) => t.tipo === (dif ? 'diferencia' : 'tercer_conteo'))?.pendiente ?? 0;
    const b = this.tablero();
    const anaqueles: MetricStripItem = this.tableroFalla() || !b
      ? { label: 'Anaqueles cerrados', value: '—', format: 'text', state: 'no_medido', stateNote: 'No se pudo leer el tablero de anaqueles.' }
      : { label: 'Anaqueles cerrados', value: `${b.resumen.terminados} de ${b.resumen.libres + b.resumen.tomados + b.resumen.terminados}`, format: 'text' };
    // `[ICR.13+13.F.S]` Con el conteo cerrado lo pendiente ya no espera a nadie: «Quedó sin hacer», sin ámbar ni «tomadas hace».
    if (!this.contandose())
      return [
        { label: 'Quedó sin hacer', value: this.espera(), format: 'number' },
        { label: dif ? 'Recuentos sin hacer' : 'Terceros conteos sin hacer', value: tercer, format: 'number' },
        anaqueles,
      ];
    // ⭐ [ICR.FL.S2] Un cero no ocupa una cifra grande: cada una aparece cuando hay algo; si todas están en cero, «Nada
    // atorado» en una línea (`nadaAtorado`). Los anaqueles cerrados siempre: son el avance.
    const items: MetricStripItem[] = [
      { label: 'Tareas que esperan', value: this.espera(), format: 'number' },
      { label: dif ? 'Recuentos sin tomar' : 'Terceros conteos sin tomar', value: tercer, format: 'number', tone: tercer ? 'warn' : 'default' },
      { label: `Tomadas hace más de ${this.limite} min`, value: this.viejas().length, format: 'number', tone: this.viejas().length ? 'warn' : 'default' },
    ];
    // [ICR.FL.S3] Con el avance ya en el veredicto («Contando: 7 de 12 anaqueles cerrados»), no se repite en las cifras.
    return [...items.filter((x) => x.value !== 0), ...(this.veredicto().tono === 'en_curso' ? [] : [anaqueles])];
  });
  /** [ICR.FL.S2] Contando, y nada espera: ni tareas, ni terceros conteos, ni tomadas viejas. */
  readonly nadaAtorado = computed(() => this.contandose() && !this.cifras().some((x) => x.label !== 'Anaqueles cerrados'));
  readonly anaquelesTomados = computed(() =>
    (this.tablero()?.racks ?? []).filter((r) => r.holder).sort((a, b) => (b.minutos_sin_capturar ?? -1) - (a.minutos_sin_capturar ?? -1)),
  );

  /** `[ICR.FL.SUP]` El panel del recuento de diferencias: lo que espera la mano del supervisor arriba; lo demás, plegado. */
  readonly compacto = computed(() => !!this.estado()?.diferencias && !this.enPreconteo());
  /** `[ICR.FL.SUP]` Los anaqueles detenidos. En pausa no se señala a nadie: todos paran a la vez. */
  readonly anaquelesQuietos = computed(() => (this.estado()?.pausa ? [] : anaquelesDetenidos(this.anaquelesTomados())));
  readonly sinNombre = computed(() => this.estado()?.sin_nombre ?? 0);
  /** `[ICR.8E.15]` Marcas que no aparecieron y anaqueles iguales, en frases. */
  readonly antes = computed(() => antesDeQueSeVayan(this.estado()?.por_revisar));
  readonly atiende = computed(() => this.anaquelesQuietos().length + this.viejas().length + this.atoradas().length + this.sinNombre());
  /** `[ICR.FL.M4]` Cuánta gente hay en cada pasillo ahora: el sistema reparte, y aquí se ve cómo quedó. */
  readonly porPasillo = computed(() => textoPorPasillo(this.anaquelesTomados()));
  /** `[ICR.FL.S6]` Lo que dijo el corte, a la vista mientras se cuenta (antes sólo vivía en un aviso de 8 segundos). */
  readonly resumenDelCorte = signal<string | null>(leerResumenDelCorte(this.countId));
  readonly resumenDelActa = computed(() => resumenDelActa(this.estado()?.acta, this.estado()?.firma?.firmada === true));

  readonly textoDeCondicion = textoDeCondicion;

  /** `[ICR.PB.4]` El folio está en preconteo (abierto, sin corte). */
  readonly enPreconteo = computed(() => estaEnPreconteo(this.estado()?.folio.status));
  /** `[ICR.PB.4]` «5 de 28 anaqueles de bodega cerrados», o por qué nadie puede contar. */
  readonly avancePreconteo = computed(() =>
    textoDelPreconteo(avanceDelPreconteo(this.tableroFalla() ? null : (this.tablero() as unknown as TableroDelPreconteo | null))),
  );
  /** `[ICR.PB.4]` A dónde va un anaquel con el sello roto; sin la reserva leída, no se afirma. */
  readonly destinoRoto = computed(() => destinoDelSelloRoto(this.asignados() === null ? null : this.bodega(), this.estado()?.contadores ?? [], !!this.estado()?.diferencias));
  readonly textoDelSelloRoto = textoDelSelloRoto;
  /** `[ICR.PB.4]` Los anaqueles con el sello roto que nadie puede contar (vuelta 1, sin cerrar otra vez). */
  readonly rotosSinDueno = computed(() =>
    !['sin_dueno', 'solo_quien_la_conto'].includes(this.destinoRoto()) || this.tableroFalla()
      ? []
      : ((this.tablero()?.racks ?? []) as (InventoryRackBoard['racks'][number] & AnaquelConSello)[])
          .filter((r) => r.pass === 1 && r.sello === 'roto' && r.status !== 'done')
          .map((r) => r.code)
          .sort(),
  );
  /** Cortar: quien supervisa inventarios (el servidor exige además ser supervisor o capitán del folio). */
  readonly puedeCortar = computed(
    () => this.enPreconteo() && (this.soySupervisor() || this.auth.user()?.permissions?.[Permission.COMMERCIAL_INVENTORY_SUPERVISAR] === true),
  );
  readonly confirmarCorte = signal(false);
  /** `[ICR.RD3c]` (D31) Lo que pasó a Prevención, por motivo. Vacío fuera del flujo de diferencias. */
  readonly prevencion = computed(() => renglonesDePrevencion(this.estado()?.diferencias));
  /**
   * ⭐ `[ICR.RD7]` El motivo abierto y sus productos. Se piden al abrir uno, no en cada refresco; se vuelven a pedir si
   * cambió lo que pasó a Prevención o lo que queda por contar (entonces pueden aparecer las cantidades).
   */
  readonly prevAbierto = signal<MotivoPrevencion13 | null>(null);
  readonly prevDatos = signal<Prevencion13 | null>(null);
  readonly prevCargando = signal(false);
  readonly prevFalla = signal(false);
  readonly prevVerTodos = signal(false);
  private prevLlave = '';
  readonly dondeDePrevencion = dondeDePrevencion;
  readonly cantidadesDePrevencion = cantidadesDePrevencion;
  readonly PRODUCTOS_A_LA_VISTA = PRODUCTOS_A_LA_VISTA;
  private llaveDePrevencion(): string {
    const e = this.estado();
    const d = e?.diferencias;
    if (!d) return '';
    return [d.prevencion.total, d.corte?.en ?? '', ...(e?.tareas ?? []).map((t) => `${t.tipo}:${t.pendiente}:${t.tomada}`)].join('|');
  }
  productosDe(m: MotivoPrevencion13): ProductoDePrevencion13[] {
    return (this.prevDatos()?.productos ?? []).filter((p) => p.motivo === m);
  }
  productosALaVista(m: MotivoPrevencion13): ProductoDePrevencion13[] {
    const todos = this.productosDe(m);
    return this.prevVerTodos() ? todos : todos.slice(0, PRODUCTOS_A_LA_VISTA);
  }
  abrirPrevencion(m: MotivoPrevencion13): void {
    if (this.prevAbierto() === m) {
      this.prevAbierto.set(null);
      return;
    }
    this.prevAbierto.set(m);
    this.prevVerTodos.set(false);
    if (this.prevFalla() || !this.prevDatos() || this.prevLlave !== this.llaveDePrevencion()) this.cargarPrevencion();
  }
  cargarPrevencion(): void {
    if (!this.countId || this.prevCargando()) return;
    const llave = this.llaveDePrevencion();
    this.prevCargando.set(true);
    this.prevFalla.set(false);
    this.api
      .prevencion(this.countId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (p) => {
          this.prevDatos.set(p);
          this.prevLlave = llave;
          this.prevCargando.set(false);
        },
        error: () => {
          this.prevCargando.set(false);
          this.prevFalla.set(true);
        },
      });
  }
  /** `[ICR.RD.M9]` El avance del recuento de diferencias, por ubicación; null fuera de ese flujo. */
  readonly avance = computed(() => (this.estado()?.diferencias ? avanceDelRecuento(this.estado()) : null));
  readonly textoDelAvance = textoDelAvance;
  readonly textoDeCerrarRecuento = textoDeCerrarRecuento;
  /** `[ICR.RD3c]` (D33) Cerrar el reconteo: lo decide el servidor; si el acta ya se puede firmar, firmar va primero. */
  readonly ofreceCerrarReconteo = computed(() => {
    const e = this.estado();
    return this.contandose() && seOfreceCerrarReconteo(e?.diferencias, e?.acta?.cumple === true, e?.firma?.firmada === true);
  });
  readonly confirmarReconteo = signal(false);
  readonly cerrandoReconteo = signal(false);
  /** `[ICR.RD3c]` La bandeja de Prevención (Seguimiento) pide su propia llave. */
  readonly puedeVerSeguimiento = computed(() => this.auth.user()?.permissions?.[Permission.COMMERCIAL_PREVENTION_VER] === true);
  /** `[ICR.13+13.O15]` Cerrar con el ajuste: primero se confirma, después se manda. */
  readonly confirmarCierre = signal(false);
  readonly cerrando = signal(false);
  /** `[O15.3]` La forma escogida; `null` hasta que la persona escoge (el cierre no se deshace). */
  readonly modoCierre = signal<ModoDeCierre13 | null>(null);
  /** `[O15.3]` Lo que haría cada forma, simulado por el servidor al abrir la confirmación. */
  readonly simulacion = signal<Partial<Record<ModoDeCierre13, { r: Cierre13 | null; motivo: string | null }>>>({});
  /** `[O15.3]` Las dos formas de cerrar, en palabras, con lo que mueve cada una. */
  readonly opcionesDeCierre = computed(() => {
    const sim = this.simulacion();
    const prod = (n: number) => `${n.toLocaleString('es-MX')} producto${n === 1 ? '' : 's'}`;
    const neto = (n: number) => `${n > 0 ? '+' : ''}${moneyShort(n)} sin IVA`;
    const op = (modo: ModoDeCierre13, titulo: string, extra: (r: Cierre13) => string[]) => {
      const x = sim[modo];
      if (!x) return { modo, titulo, disponible: false, lineas: ['Calculando…'] };
      if (!x.r) return { modo, titulo, disponible: false, lineas: [x.motivo ?? 'No se pudo calcular.'] };
      const sinCosto = x.r.sin_costo ? ` (${prod(x.r.sin_costo)} sin costo no suman)` : '';
      return { modo, titulo, disponible: true, lineas: [`Cambian en Kepler ${prod(x.r.ajustan)}: ${neto(x.r.neto_sin_iva)}${sinCosto}.`, ...extra(x.r)] };
    };
    return [
      op('solo_confirmado', 'Sólo lo confirmado', () => ['Lo demás se queda como Kepler.']),
      op('tal_cual', 'Tal cual salió el inventario', (r) => {
        const aCero = r.mueven_por_clase?.['D']?.productos ?? 0;
        const vendidos = r.por_clase['DV'] ?? 0;
        const altas = r.por_clase['CX'] ?? 0;
        const quedan = [vendidos ? `${prod(vendidos)} que se vendieron después del corte` : '', altas ? `${prod(altas)} con diferencia de más de 50 %` : ''].filter(Boolean);
        return [
          `A cero, ${prod(aCero)} que nadie encontró.`,
          ...(quedan.length ? [`Se quedan como Kepler ${quedan.join(' y ')}.`] : []),
        ];
      }),
    ];
  });
  /** `[O15.3]` Abre la confirmación y pide al servidor lo que haría cada forma (sin escribir nada). */
  abrirCierre(): void {
    this.modoCierre.set(null);
    this.simulacion.set({});
    this.confirmarCierre.set(true);
    this.simular('solo_confirmado');
    this.simular('tal_cual');
  }
  private simular(modo: ModoDeCierre13): void {
    this.api
      .cerrar(this.countId, modo, true)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => this.simulacion.update((s) => ({ ...s, [modo]: { r, motivo: null } })),
        error: (e) => this.simulacion.update((s) => ({ ...s, [modo]: { r: null, motivo: motivoHttp(e, 'calcular el cierre') } })),
      });
  }
  /** `[ICR.8E.33]` Lo que haría el ajuste inicial, en palabras. */
  readonly ajusteInicial = computed(() => {
    const x = this.simulacion().inicial;
    if (!x) return { disponible: false, lineas: ['Calculando…'] };
    return x.r ? { disponible: true, lineas: lineasDelAjusteInicial(x.r) } : { disponible: false, lineas: [x.motivo ?? 'No se pudo calcular.'] };
  });
  readonly textoDeEtapa = textoDeEtapa;
  /** `[ICR.8E.33]` Abre la confirmación del ajuste inicial y pide al servidor lo que haría (sin escribir nada). */
  abrirAjusteInicial(): void {
    this.modoCierre.set('inicial');
    this.simulacion.set({});
    this.confirmarCierre.set(true);
    this.simular('inicial');
  }
  /** `[ICR.13+13.F]` La firma del acta: primero se confirma, después se manda. */
  readonly confirmarFirma = signal(false);
  readonly firmando = signal(false);
  /** `[ICR.13+13.F.S]` La firma con salvedades (sólo Dirección, acta que no cumple): se abre, se escribe por qué y se manda. */
  readonly confirmarSalvedades = signal(false);
  readonly salvedadesTexto = signal('');
  /** El servidor pide `SALVEDADES_MINIMO` (10) letras sin contar los espacios de las orillas; aquí, lo mismo. 0 = ya alcanza. */
  readonly faltanLetras = computed(() => Math.max(0, SALVEDADES_MINIMO - this.salvedadesTexto().trim().length));
  /** ¿Trae la clave PESADA `SUPERVISAR` (abre el teórico de cualquier folio)? */
  readonly tieneSupervisar = computed(() => this.auth.user()?.permissions?.[Permission.COMMERCIAL_INVENTORY_SUPERVISAR] === true);
  /**
   * `[ICR.13+13.SUP]` Panel COMPLETO (tablero, reserva de bodega, teórico): quien trae `SUPERVISAR`,
   * **o** el supervisor ASIGNADO a ESTE folio (Edgar, 2026-12-08: el encargado es el capitán de su
   * inventario y su rol no trae `SUPERVISAR`). `soySupervisor()` se sabe recién cuando carga `estado`,
   * así que el tablero se pide dentro de ese callback (ver `cargar`).
   */
  readonly panelCompleto = computed(() => this.tieneSupervisar() || this.soySupervisor());
  /**
   * `[ICR.13+13.F]` Quien entra sólo con `FIRMAR_ACTA` (Dirección) y no supervisa este folio: ve el acta y la
   * firma, y no el tablero, la reserva de bodega ni el teórico — esos endpoints le contestarían 403.
   */
  readonly soloFirma = computed(() => !this.panelCompleto());
  readonly cortando = signal(false);
  /** Los sellos que nadie ha revisado. Sin tablero, ninguno se afirma (la condición 1 del acta lo sigue diciendo). */
  readonly sellos = computed(() => (this.tableroFalla() ? [] : sellosPorRevisar((this.tablero()?.racks ?? []) as (InventoryRackBoard['racks'][number] & AnaquelConSello)[])));
  readonly confirmarRoto = signal<string | null>(null);
  readonly revisandoSello = signal<string | null>(null);

  constructor() {
    this.cargar();
    // Se relee sola cada minuto mientras la pestaña está a la vista; el botón «Actualizar» queda para no esperar.
    interval(60_000)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        if (typeof document === 'undefined' || document.visibilityState === 'visible') this.cargar();
      });
  }

  cargar(): void {
    if (!this.countId || this.cargando()) return;
    this.cargando.set(true);
    this.api
      .estado(this.countId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (e) => {
          // `[ICR.R6a]` Sin `folio` la respuesta no es un estado: guardarla tumbaba la pantalla en cada lectura de
          // `estado()?.folio.status` y el aviso de error tapaba la barra de abajo. Se trata como un error de carga.
          if (!e?.folio) {
            this.cargando.set(false);
            this.error.set('Vuelve a intentarlo.');
            return;
          }
          this.estado.set(e);
          // `[ICR.13+13.F.S]` Si el acta ya cumple (o ya se firmó), el campo de salvedades no tiene a qué firmar.
          if (!e.firma?.puede_firmar_con_salvedades) this.confirmarSalvedades.set(false);
          this.error.set(null);
          this.cargando.set(false);
          this.cargadoEn.set(Date.now());
          this.ahora.set(Date.now());
          // `[ICR.13+13.SUP]` El tablero y la reserva van DESPUÉS de `estado`: «superviso ESTE folio»
          // se sabe recién con la lista de supervisores que trae `estado`. Quien sólo firma no los pide
          // (le contestarían 403 y el panel lo pintaría como «NO MEDIDO»).
          if (this.panelCompleto()) this.cargarTablero();
          // ⭐ `[ICR.RD7]` Con un motivo abierto, lo que cambió se vuelve a pedir (y con él, las cantidades si ya se pueden ver).
          if (this.prevAbierto() && this.prevLlave !== this.llaveDePrevencion()) this.cargarPrevencion();
        },
        error: (e) => {
          this.cargando.set(false);
          this.error.set(e?.status === 403 ? 'No tienes permiso para supervisar este folio.' : e?.status === 404 ? 'Ese folio no existe.' : e?.error?.code === 'NO_ES_13_13' ? 'Este folio no es un inventario 13+13.' : textoDeError(e));
        },
      });
  }

  /** `[ICR.13+13.SUP]` Tablero de racks y lista de asignados — sólo para quien ve el panel completo. */
  private cargarTablero(): void {
    if (!this.countId) return;
    // `[ICR.PB.2]` Best-effort: si falla, el panel sigue; lo que no hace es afirmar que no hay reserva.
    this.svc
      .inventoryListAssignments(this.countId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (a) => { this.asignados.set(a); this.asignadosFalla.set(false); },
        error: () => { this.asignados.set(null); this.asignadosFalla.set(true); },
      });
    this.svc
      .rackBoard(this.countId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (b) => {
          this.tablero.set(b);
          this.tableroFalla.set(false);
        },
        error: () => {
          this.tablero.set(null);
          this.tableroFalla.set(true);
        },
      });
  }

  textoDeStatus(s: string): string {
    return ({ open: 'en preconteo de bodega', counting: 'contando', review: 'en revisión', ready_to_reconcile: 'acta firmada', closed: 'cerrado', cancelled: 'cancelado', reconciled: 'conciliado' } as Record<string, string>)[s] ?? s;
  }

  /** `[ICR.13+13.F.S]` Abre el campo de las salvedades y lo enfoca (el botón que se tocó desaparece). */
  abrirSalvedades(): void {
    this.confirmarSalvedades.set(true);
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLTextAreaElement>('#t13-salv-in')?.focus(), { injector: this.injector });
  }

  /** `[ICR.13+13.F.S]` «Todavía no»: cierra el campo (lo escrito se queda) y devuelve el foco a «Firmar con salvedades». */
  cerrarSalvedades(): void {
    this.confirmarSalvedades.set(false);
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>('button.t13-salv-abrir, .t13-salv-abrir button')?.focus(), { injector: this.injector });
  }

  /** `[ICR.13+13.F]` Firma el acta. El servidor decide (capitán o Dirección, acta que cumple, motor al día); aquí sólo se dice. */
  /** `[ICR.13+13.O15]` Cierra el folio con su ajuste. El botón se apaga en el primer toque (doble toque = un cierre). */
  cerrarFolio(): void {
    const modo = this.modoCierre();
    if (this.cerrando() || !modo) return;
    this.cerrando.set(true);
    this.api
      .cerrar(this.countId, modo)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          this.cerrando.set(false);
          this.confirmarCierre.set(false);
          this.avisar(r.inicial ? avisoDelAjusteInicial(r) : {
            severity: 'success',
            summary: 'Folio cerrado',
            detail: `${r.ajustan} productos pasan al ajuste; ${r.salvedades} se quedan como Kepler.`,
            life: 8000,
          });
          this.cargar();
        },
        error: (e) => {
          this.cerrando.set(false);
          this.confirmarCierre.set(false);
          this.avisar({ severity: 'warn', summary: 'No se cerró el folio', detail: motivoHttp(e, 'cerrar el folio') });
          this.cargar();
        },
      });
  }

  /** `[ICR.RD3c]` Abre la confirmación y le pasa el foco a «Cerrar el recuento». */
  pedirCerrarReconteo(): void {
    this.confirmarReconteo.set(true);
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>('button.t13-rec-ok, .t13-rec-ok button')?.focus(), { injector: this.injector });
  }

  /** `[ICR.RD3c]` (D33) Cerrar el reconteo de diferencias. El doble toque no repite: el botón se apaga y el servidor responde 409. */
  cerrarReconteo(): void {
    if (this.cerrandoReconteo()) return;
    this.cerrandoReconteo.set(true);
    this.api
      .cerrarReconteo(this.countId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          this.cerrandoReconteo.set(false);
          this.confirmarReconteo.set(false);
          // Lo que respondió el servidor: si el reparto no corrió, el cierre quedó pero Prevención todavía no lo refleja.
          this.avisar({
            severity: 'success',
            summary: 'Recuento cerrado',
            detail: r.motor === 'al_dia'
              ? 'Lo que faltaba recontar pasó a Prevención.'
              : 'Quedó cerrado; lo que pasa a Prevención aparece al actualizar. Si en un minuto no aparece, avisa a Sistemas.',
            life: 8000,
          });
          this.cargar();
        },
        error: (e) => {
          this.cerrandoReconteo.set(false);
          this.confirmarReconteo.set(false);
          this.avisar({ severity: 'warn', summary: 'No se cerró el recuento', detail: motivoHttp(e, 'cerrar el recuento') });
          this.cargar();
        },
      });
  }

  firmarActa(conSalvedades: boolean): void {
    if (this.firmando()) return;
    // `[ICR.13+13.F.S]` El tipo de firma lo dice el botón que se tocó, no qué campo quedó abierto: la firma de siempre no
    // manda texto aunque el de las salvedades siga escrito.
    const salvedades = conSalvedades ? this.salvedadesTexto().trim() : undefined;
    if (conSalvedades && this.faltanLetras()) return;
    this.firmando.set(true);
    this.api
      .firmarActa(this.countId, salvedades)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (firma) => {
          this.firmando.set(false);
          this.confirmarFirma.set(false);
          this.confirmarSalvedades.set(false);
          this.salvedadesTexto.set('');
          this.avisar({
            severity: 'success',
            // Lo que firmó el servidor, no lo que se pidió.
            summary: firma?.con_salvedades ? 'Acta firmada con salvedades' : 'Acta firmada',
            detail: 'El conteo quedó cerrado. Falta el ajuste en Kepler.',
            life: 8000,
          });
          this.cargar();
        },
        error: (e) => {
          // Lo escrito en las salvedades se queda: el error no borra lo tecleado.
          this.firmando.set(false);
          this.confirmarFirma.set(false);
          this.avisar({ severity: 'warn', summary: 'No se firmó el acta', detail: motivoHttp(e, 'firmar el acta') });
          this.cargar();
        },
      });
  }

  irARecontar(): void {
    this.router.navigate(['/almacen/inventory/recuento'], { queryParams: { folio: this.countId } });
  }

  /** `[ICR.PB.2]` Suelta la bodega: a quien la tenía se le quita `bodega` y conserva lo demás que tuviera reservado. */
  quitarReserva(): void {
    const cambios = quitarLaBodega(this.asignados() ?? []);
    if (!cambios.length || this.quitandoReserva()) return;
    this.quitandoReserva.set(true);
    concat(...cambios.map((r) => this.svc.inventorySetReservation(this.countId, r.user_id, r.classes)))
      .pipe(toArray(), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.quitandoReserva.set(false);
          this.avisar({ severity: 'success', summary: 'Reserva quitada', detail: 'Los anaqueles de bodega le pueden tocar a quien siga contando.' });
          this.cargar();
        },
        error: (e) => {
          this.quitandoReserva.set(false);
          this.avisar({ severity: 'warn', summary: 'No se quitó la reserva', detail: textoDeError(e) });
          this.cargar();
        },
      });
  }

  /** `[ICR.PB.4]` El corte: foto de Kepler en este instante, hora de corte y congelar. */
  cortar(): void {
    if (this.cortando()) return;
    this.cortando.set(true);
    this.preconteo
      .cortar(this.countId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (c) => {
          this.cortando.set(false);
          this.confirmarCorte.set(false);
          this.avisar({ severity: 'success', summary: 'Corte hecho: empieza el inventario', detail: textoDelCorte(c), life: 8000 });
          this.resumenDelCorte.set(guardarResumenDelCorte(this.countId, textoDelCorte(c)));
          this.cargar();
        },
        error: (e) => {
          this.cortando.set(false);
          this.confirmarCorte.set(false);
          this.avisar({ severity: 'warn', summary: 'No se cortó', detail: motivoHttp(e, 'cortar el preconteo') });
          this.cargar();
        },
      });
  }

  /** `[ICR.PB.4]` Intacto: vale lo contado. Roto: lo contado se borra y el anaquel vuelve a la cola. */
  revisarSello(a: AnaquelConSello, sello: Sello): void {
    const k = llaveDeAnaquel(a);
    if (this.revisandoSello() || !a.aisle_id) return;
    this.revisandoSello.set(k);
    this.preconteo
      .revisarSello(this.countId, a.aisle_id, sello)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          this.revisandoSello.set(null);
          this.confirmarRoto.set(null);
          this.avisar(
            sello === 'intacto'
              ? { severity: 'success', summary: `${a.code}: sello intacto`, detail: 'Vale lo que se contó.' }
              : { severity: 'info', summary: `${a.code}: sello roto`, detail: `Se borraron ${r.deshechas} capturas. ${SIGUE_EL_ROTO[this.destinoRoto()]}`.trim() },
          );
          this.cargar();
        },
        error: (e) => {
          this.revisandoSello.set(null);
          this.confirmarRoto.set(null);
          const propio = e?.error?.code === 'SELLO_PROPIO';
          this.avisar({
            severity: 'warn',
            summary: `No se revisó ${a.code}`,
            detail: propio ? 'Tú contaste ese anaquel: lo revisa otra persona.' : motivoHttp(e, 'revisar el sello'),
          });
          this.cargar();
        },
      });
  }

  anaquelPasado(m: { summary: string; detail: string }): void {
    this.pasandoAnaquel.set(null);
    this.avisar({ severity: 'success', ...m });
    this.cargar();
  }

  /** `[ICR.13+13.SOLTAR]` Devuelve el anaquel a la cola con su motivo. Lo capturado ahí se conserva. */
  soltarAnaquel(a: InventoryRackBoard['racks'][number], motivo: string): void {
    const k = llaveDeAnaquel(a);
    if (this.soltandoAnaquel()) return;
    this.soltandoAnaquel.set(k);
    this.gate
      .release(this.countId, a.aisle_id, a.pass, motivo)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.soltandoAnaquel.set(null);
          this.confirmarSoltar.set(null);
          this.avisar({ severity: 'success', summary: `Soltaste ${a.code}`, detail: 'Lo toma el siguiente que pida anaquel.' });
          this.cargar();
        },
        error: (e) => {
          this.soltandoAnaquel.set(null);
          this.confirmarSoltar.set(null);
          this.avisar({ severity: 'warn', summary: `No se soltó ${a.code}`, detail: motivoHttp(e, 'soltar el anaquel') });
          this.cargar();
        },
      });
  }

  /**
   * `[ICR.13+13.RC]` «Recontar todo lo suyo»: el supervisor decide, persona por persona, que se recuente completo lo de
   * quien contó poco (Edgar, 2026-12-07). La muestra que tuviera se cancela; el servidor rechaza si ya no aplica.
   */
  /** `[ICR.13+13.E14]` Con una sola persona que lo contó, no se pregunta quién: se propone y se confirma. */
  empezarExcepcion(t: AtoradaDelPanel): void {
    if (t.candidatos.length === 1) this.elegida.set({ tarea_id: t.tarea_id, ...t.candidatos[0] });
    else {
      this.elegida.set(null);
      this.eligiendo.set(t.tarea_id);
    }
  }

  cancelarExcepcion(): void {
    this.eligiendo.set(null);
    this.elegida.set(null);
  }

  autorizarExcepcion(): void {
    const x = this.elegida();
    if (!x || this.autorizando()) return;
    this.autorizando.set(x.tarea_id);
    this.api
      .autorizarExcepcion(this.countId, x.tarea_id, x.user_id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.autorizando.set(null);
          this.cancelarExcepcion();
          this.avisar({ severity: 'success', summary: `${x.nombre} puede recontarlo`, detail: 'Le sale en «Recontar». Queda en el acta.' });
          this.cargar();
        },
        error: (e) => {
          this.autorizando.set(null);
          this.cancelarExcepcion();
          this.avisar({ severity: 'warn', summary: 'No se autorizó la excepción', detail: motivoHttp(e, 'autorizar la excepción') });
          this.cargar();
        },
      });
  }

  ordenarRecuento(userId: string, nombre: string): void {
    if (this.ordenandoRecuento()) return;
    this.ordenandoRecuento.set(userId);
    this.api
      .recuentoCompleto(this.countId, userId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          this.ordenandoRecuento.set(null);
          this.confirmarRecuento.set(null);
          this.avisar({
            severity: 'success',
            summary: `Se recuenta todo lo de ${nombre}`,
            detail: r.motor === 'al_dia'
              ? 'Las tareas ya esperan a un recontador.'
              : 'La orden quedó, pero sus tareas todavía no salen. Toca «Actualizar» en un minuto; si siguen sin salir, avisa a Sistemas.',
          });
          this.cargar();
        },
        error: (e) => {
          this.ordenandoRecuento.set(null);
          this.confirmarRecuento.set(null);
          this.avisar({ severity: 'warn', summary: `No se ordenó el recuento de ${nombre}`, detail: motivoHttp(e, 'ordenar el recuento') });
          this.cargar();
        },
      });
  }

  soltar(tareaId: string, quien: string): void {
    if (this.soltando()) return;
    this.soltando.set(tareaId);
    this.api
      .soltar(this.countId, tareaId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.soltando.set(null);
          this.avisar({ severity: 'success', summary: 'Tarea soltada', detail: `La tarea de ${quien} vuelve a estar libre.` });
          this.cargar();
        },
        error: (e) => {
          this.soltando.set(null);
          this.avisar({ severity: 'warn', summary: 'No se soltó', detail: textoDeError(e) });
          this.cargar();
        },
      });
  }

  buscar(): void {
    const q = this.q.trim();
    if (!q || this.buscando()) return;
    this.buscando.set(true);
    this.busquedaVacia.set(false);
    this.svc
      .buscarProductosDelFolio(this.countId, q, null, 8)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          this.buscando.set(false);
          this.candidatos.set(r.productos ?? []);
          this.busquedaVacia.set(!(r.productos ?? []).length);
        },
        error: (e) => {
          this.buscando.set(false);
          this.avisar({ severity: 'warn', summary: 'No se pudo buscar', detail: textoDeError(e) });
        },
      });
  }

  verTeorico(p: BuscadorProducto): void {
    if (this.pidiendoTeorico()) return;
    if (this.unicoSupervisor() && this.confirmarTeoricoDe() !== p.product_id) {
      this.confirmarTeoricoDe.set(p.product_id);
      return;
    }
    this.confirmarTeoricoDe.set(null);
    this.pidiendoTeorico.set(p.product_id);
    this.api
      .teorico(this.countId, p.product_id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (t) => {
          this.pidiendoTeorico.set(null);
          this.teorico.set(t);
          this.teoricoNombre.set(p.nombre);
          this.candidatos.set([]);
          this.cargar();
        },
        error: (e) => {
          this.pidiendoTeorico.set(null);
          this.avisar({ severity: 'warn', summary: 'No se mostró el teórico', detail: textoDeError(e) });
        },
      });
  }

  otroTeorico(): void {
    this.teorico.set(null);
    this.teoricoNombre.set('');
    this.q = '';
    this.busquedaVacia.set(false);
  }
}
