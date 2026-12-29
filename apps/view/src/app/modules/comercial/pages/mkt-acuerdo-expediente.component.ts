import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { TagModule } from 'primeng/tag';
import { ToastModule } from 'primeng/toast';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { TextareaModule } from 'primeng/textarea';
import { DatePickerModule } from 'primeng/datepicker';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { ConfirmationService, MessageService } from 'primeng/api';
import { TableModule } from 'primeng/table';
import { filtrarPorBusqueda } from '@megadulces/ui-web';
import { SegmentedComponent, SegOption } from '../../../shared/components/segmented/segmented.component';
import {
  motivoOcupadoTexto,
  rangoTexto,
  ultimaVentaTexto,
  type CodigoLibreOcupado,
  type CodigosLibres,
} from '../mkt-codigos-libres';

import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { DocViewerComponent, DocViewerFile } from '../../../shared/components/doc-viewer/doc-viewer.component';
import { MetricStripComponent, MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import type { TemporadaResumen } from '@megadulces/contracts';
import { TemporadasService } from '../../compras/temporadas.service';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { MktClasificacionCamposComponent } from '../components/mkt-clasificacion-campos.component';
import { MktRenglonDelPlanComponent } from '../components/mkt-renglon-del-plan.component';
import { faltaDelRenglon, reparoDeLiga, renglonParaMandar, textoDeLiga, type EstadoDelRenglon } from '../mkt-liga-plan';
import type { LigaDelAcuerdoAlPlan } from '@megadulces/contracts';
import {
  ETIQUETA_MUEVE,
  armarClasificacion,
  clasificacionVacia,
  faltantesClasificacion,
  mediosTexto,
  naceDeTexto,
  temporadasDeAcuerdo,
  type FormaClasificacion,
} from '../mkt-clasificacion';
import {
  PromoAgreementsService,
  AcuerdoDetalle,
  CatalogosMkt,
  ClasificacionAcuerdo,
  ArchivoExpediente,
  CanalExpediente,
  CodigoKepler,
  CruceDeCodigo,
  FileKind,
} from '../promo-agreements.service';
import {
  ACEPTA_ARCHIVOS,
  ETIQUETA_CANAL,
  DESGLOSE,
  ETIQUETA_ETAPA,
  ETIQUETA_PRESUPUESTO,
  ETIQUETA_RECURSO,
  MAX_ARCHIVO_BYTES,
  TONO_ETAPA,
  accionesDe,
  fechaLarga,
  mecanicasDe,
  motivoDelError,
  pasosDelCiclo,
  siguientePaso,
  tamano,
} from '../mkt-acuerdos-ciclo';

type Desenlace = 'no_cumplio' | 'cancelar';

/**
 * `[MKT.42]` — **El expediente de una promoción con proveedor.** Ruta `/mkt/acuerdos/:id`.
 *
 * ── Qué se ve primero ────────────────────────────────────────────────────────────────────────
 * Lo que falta para avanzar (la aprobación para autorizar, la prueba para cerrar) con el único
 * botón que toca. Debajo, lo pactado, los códigos de Kepler, los archivos y la historia.
 *
 * ── Quién decide ─────────────────────────────────────────────────────────────────────────────
 * La etapa y las reglas son del servidor (`promo-agreements.ciclo.ts`): aquí sólo se ofrece el
 * botón que corresponde a la etapa que mandó, y si el servidor contesta 409 se muestra su frase.
 *
 * ── Lo que no está, y se dice ───────────────────────────────────────────────────────────────
 * «Lo vendido» (`[MKT.33]`) y el PDF para el proveedor (`[MKT.43]`) todavía no existen. Se
 * nombran y se manda al Ranking; no se dibuja un cero.
 */
@Component({
  selector: 'app-mkt-acuerdo-expediente',
  standalone: true,
  imports: [
    CommonModule, FormsModule, RouterLink, ButtonModule, TagModule, ToastModule, DialogModule, InputTextModule,
    TextareaModule, DatePickerModule, ConfirmDialogModule, LoadStateComponent, DocViewerComponent, MetricStripComponent, FreshnessPillComponent, SucursalPipe,
    TableModule, SegmentedComponent, MktClasificacionCamposComponent, MktRenglonDelPlanComponent,
  ],
  providers: [MessageService, ConfirmationService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="surf-page in">
      <p-toast></p-toast>
      <p-confirmdialog />
      <nav class="ex-migas" aria-label="Ruta">
        <a routerLink="/mkt/acuerdos">Acuerdos con proveedor</a>
        <span aria-hidden="true">/</span>
        <span>{{ d()?.folio || 'Expediente' }}</span>
      </nav>

      <app-load-state [loading]="cargando() && !d()" [error]="errorCarga()" (retry)="cargar()">
      @if (d(); as a) {
        <header class="surf-page-head">
          <div class="surf-page-head-text">
            <h1 class="ex-titulo">
              <span class="ex-folio">{{ a.folio || 'Sin folio' }}</span>
              <p-tag [value]="etiquetaEtapa(a)" [severity]="tonoEtapa(a)"></p-tag>
            </h1>
            <p class="surf-page-sub">
              <strong>{{ a.proveedor }}</strong> · {{ mecanicaCorta(a) }}<br />
              Vigencia del {{ fecha(a.vigencia_desde) }} al {{ a.vigencia_hasta ? fecha(a.vigencia_hasta) : 'agotar existencias' }}
              · negociada el {{ fecha(a.fecha_negociacion) }} · {{ a.canales.length }} {{ a.canales.length === 1 ? 'canal' : 'canales' }}
            </p>
          </div>
          <app-freshness-pill measures="fetch" [since]="cargadoAt()" [staleAfterSec]="900" />
        </header>

        <app-metric-strip [items]="resumen()" />

        <ol class="ex-pasos" aria-label="Ciclo de la promoción">
          @for (p of pasos(); track $index) {
            <li [class]="'ex-paso ' + p.estado" [attr.aria-current]="p.estado === 'actual' ? 'step' : null">
              <span class="ex-paso-n" aria-hidden="true">{{ $index + 1 }}</span>{{ p.label }}
            </li>
          }
        </ol>

        <!-- ══ Lo que falta para avanzar ══ -->
        @if (terminada(a)) {
          <section class="ex-siguiente" [class.ex-mal]="a.etapa === 'no_cumplio'" aria-label="Desenlace">
            <h2>{{ desenlaceTitulo(a) }}</h2>
            <p>
              @if (a.cierre_motivo) { Motivo: <strong>{{ a.cierre_motivo }}</strong>. }
              @if (a.cierre_nota) { {{ a.cierre_nota }} }
              @if (a.closed_by_username) { Lo registró {{ a.closed_by_username }} el {{ fecha(a.closed_at) }}. }
            </p>
          </section>
        } @else {
          <section class="ex-siguiente" aria-label="Lo que falta">
            <h2>{{ siguiente(a) }}</h2>
            @if (acc().subirCumplimiento && !cumplimientos().length) {
              <p class="ex-ayuda">Adjunta la nota de crédito, el pago, la entrada de las cajas o el correo donde lo confirma.</p>
            }
            <div class="ex-botones">
              @if (acc().editar) {
                <a pButton [routerLink]="['/mkt/acuerdos/nueva']" [queryParams]="{ borrador: a.id }" class="p-button-outlined p-button-secondary p-button-sm">Continuar editando</a>
              }
              @if (acc().subirAprobacion && a.etapa === 'borrador') {
                <label class="p-button p-button-sm p-button-outlined ex-elegir">
                  <input type="file" [accept]="acepta" (change)="subir($event, 'negociacion')" [disabled]="subiendo()" />
                  Adjuntar aprobación del proveedor
                </label>
              }
              @if (acc().autorizar) {
                <button pButton size="small" (click)="autorizar()" [disabled]="ocupado() || !aprobaciones().length || a.clasificacion === null" [loading]="ocupado()">Autorizar y dar folio</button>
              }
              @if (acc().subirCumplimiento) {
                <label class="p-button p-button-sm p-button-outlined ex-elegir">
                  <input type="file" [accept]="acepta" (change)="subir($event, 'cumplimiento')" [disabled]="subiendo()" />
                  Adjuntar prueba de cumplimiento
                </label>
              }
              @if (acc().cerrar) {
                <button pButton size="small" (click)="cerrar()" [disabled]="ocupado() || !cumplimientos().length" [loading]="ocupado()">Cerrar promoción</button>
              }
              @if (acc().noCumplio) {
                <button pButton size="small" [text]="true" severity="danger" (click)="abrirDesenlace('no_cumplio')">El proveedor no cumplió</button>
              }
              @if (acc().cancelar) {
                <button pButton size="small" [text]="true" severity="danger" (click)="abrirDesenlace('cancelar')">Cancelar promoción</button>
              }
              @if (acc().descartar) {
                <button pButton size="small" [text]="true" severity="danger" (click)="descartar()">Descartar borrador</button>
              }
            </div>
            @if (subiendo()) { <p class="ex-ayuda" role="status">Subiendo archivo…</p> }
            @if (acc().autorizar && a.clasificacion === null) {
              <p class="ex-ayuda">Para autorizar falta decir de dónde nace, qué activación es y con qué medios se anuncia: «Continuar editando».</p>
            }
            @if (acc().cerrar && !cumplimientos().length) {
              <p class="ex-ayuda">«Cerrar» se activa cuando haya al menos una prueba de cumplimiento.</p>
            }
          </section>
        }

        <div class="ex-cuerpo">
          <div class="ex-col">
            <!-- [PAM.1.1] R1.2: el acuerdo en el plan del año. La temporada sale de las fechas; lo demás lo guardó quien la dio de alta. -->
            <section class="ex-caja" aria-labelledby="ex-plan">
              <h2 id="ex-plan">En el plan del año
                @if (puedeClasificar(a)) {
                  <button pButton type="button" size="small" [outlined]="true" severity="secondary" (click)="abrirClasificar()">Clasificar</button>
                }
              </h2>
              <dl class="ex-datos">
                <div><dt>Temporada</dt><dd>
                  @if (errorTemporadas()) { <span class="ex-sin">Sin dato: no se cargaron las temporadas de Compras</span> }
                  @else if (temporadaTexto(a)) { {{ temporadaTexto(a) }} }
                  @else { <span class="ex-sin">Fuera de las temporadas de Compras</span> }
                </dd></div>
                @if (a.clasificacion; as c) {
                  <div><dt>Nace de</dt><dd>{{ naceDe(c) }}@if (c.opportunity_note) { <br /><span class="ex-meta">{{ c.opportunity_note }}</span> }</dd></div>
                  <div><dt>Activación</dt><dd>{{ c.activity.label || 'Sin dato' }} · {{ mueve(c) }}</dd></div>
                  <div><dt>Medios</dt><dd>{{ medios(c) }}</dd></div>
                  <div><dt>Clasificó</dt><dd class="ex-meta">{{ c.classified_by_username || 'Sin dato' }}@if (c.classified_at) { · {{ fecha(c.classified_at) }} }</dd></div>
                  <!-- [PAM.1.7] R1.3 «A cuenta de su plan»: sólo viaja a quien gestiona Acuerdos (ausente para quien sólo ve). -->
                  @if (a.liga_plan; as l) {
                    <div><dt>Renglón del plan</dt><dd>
                      <a [routerLink]="['/mkt/planes', l.plan_id]">{{ textoLiga(l) }}</a>
                      @if (reparo(l); as r) { <br /><span class="ex-sin">{{ r }}</span> }
                      @if (puedeCorregirLiga(a)) {
                        <br /><button pButton type="button" size="small" [text]="true" severity="secondary" (click)="abrirLiga('corregir')">Corregir la liga</button>
                      }
                    </dd></div>
                  } @else if (a.liga_plan === null && c.origin === 'plan_proveedor') {
                    <div><dt>Renglón del plan</dt><dd>
                      <span class="ex-sin">Del plan, sin renglón: no cuenta en el avance de ningún renglón.</span>
                      @if (puedeLigar(a)) {
                        <br /><button pButton type="button" size="small" [outlined]="true" severity="secondary" (click)="abrirLiga('ligar')">Ligar al plan</button>
                      }
                    </dd></div>
                  }
                } @else if (a.clasificacion === null) {
                  <div><dt>Nace de</dt><dd class="ex-sin">
                    @if (a.etapa === 'borrador') { Sin clasificar: se completa al continuar editando. }
                    @else if (a.etapa === 'cancelada') { Sin clasificar: se canceló antes del plan del año. }
                    @else { Sin clasificar: se dio de alta antes del plan del año. }
                  </dd></div>
                }
              </dl>
            </section>

            <!-- Lo pactado -->
            <section class="ex-caja" aria-labelledby="ex-pactado">
              <h2 id="ex-pactado">Lo pactado</h2>
              <dl class="ex-datos">
                <div><dt>Mecánica</dt><dd><ol class="ex-mecs">@for (m of mecanicas(); track $index) { <li>{{ m }}</li> }</ol></dd></div>
                @if (a.oferta_negociada) { <div><dt>Instrucciones para la sucursal</dt><dd>{{ a.oferta_negociada }}</dd></div> }
                <div><dt>Qué prometió</dt><dd>{{ recurso(a) }}</dd></div>
                @if (verDinero(a)) {
                  <div><dt>Presupuesto</dt><dd>{{ presupuesto(a) }}@if (a.presupuesto_fecha) { · {{ fecha(a.presupuesto_fecha) }} } · monto sin IVA:
                    @if (a.monto == null) { <span class="ex-sin">no se pactó</span> } @else { {{ +a.monto | currency:'MXN':'symbol-narrow':'1.2-2' }} }
                    @if (a.presupuesto_detalle) { <br />{{ a.presupuesto_detalle }} }
                  </dd></div>
                  @if (a.conceptos) { <div><dt>Conceptos del presupuesto</dt><dd class="ex-pre">{{ a.conceptos }}</dd></div> }
                } @else {
                  <div><dt>Presupuesto</dt><dd class="ex-sin">reservado a Mercadotecnia</dd></div>
                }
                @if (distribucion(a); as dist) { <div><dt>Distribución de cajas</dt><dd>{{ dist }}</dd></div> }
                @if (a.periodo != null) { <div><dt>Periodo</dt><dd>{{ a.periodo }}</dd></div> }
                @if (a.agente_ventas) { <div><dt>Agente de ventas</dt><dd>{{ a.agente_ventas }}</dd></div> }
              </dl>
            </section>

            <!-- Canales -->
            <section class="ex-caja" aria-labelledby="ex-canales">
              <h2 id="ex-canales">Canales <span class="ex-cuenta">{{ conEvidencia() }} de {{ a.canales.length }} con evidencia de ejecución</span></h2>
              <ul class="ex-canales">
                @for (c of a.canales; track c.id) {
                  <li>
                    <span>{{ canalNombre(c) }}@if (cajasCanal(c); as cj) { <small class="ex-cajas">{{ cj }}</small> }</span>
                    <span class="ex-num" [class.ex-falta]="!c.completo">{{ c.evidence_count }} / {{ c.evidence_required }}</span>
                  </li>
                }
              </ul>
            </section>

            <!-- Códigos de Kepler -->
            <section class="ex-caja" aria-labelledby="ex-codigos">
              <h2 id="ex-codigos">Códigos de promoción en Kepler</h2>
              <p class="ex-ayuda">Cada código cuenta sólo las ventas de su vigencia: Kepler los reutiliza.</p>
              @if (a.codigos.length) {
                <ul class="ex-codigos">
                  @for (c of a.codigos; track c.position) {
                    <li><code>{{ c.code }}</code> <span class="ex-meta">{{ rango(c.vigencia_desde, c.vigencia_hasta) }}</span></li>
                  }
                </ul>
              } @else {
                <p class="ex-sin">Todavía no se anota ningún código.</p>
              }
              @if (acc().codigos) {
                <form class="ex-cod-form" (submit)="$event.preventDefault(); agregarCodigo(false)">
                  <div class="ex-campo"><label for="ex-cod">Código</label>
                    <input pInputText id="ex-cod" name="cod" [(ngModel)]="codNuevo" maxlength="40" (blur)="revisarCodigo()"
                           aria-describedby="ex-kepler" /></div>
                  <div class="ex-campo"><label for="ex-cdes">Desde</label>
                    <p-datepicker inputId="ex-cdes" name="cdes" [(ngModel)]="codDesde" dateFormat="dd/mm/yy" appendTo="body" /></div>
                  <div class="ex-campo"><label for="ex-chas">Hasta</label>
                    <p-datepicker inputId="ex-chas" name="chas" [(ngModel)]="codHasta" dateFormat="dd/mm/yy" appendTo="body" [showClear]="true" /></div>
                  <button pButton type="submit" size="small" [disabled]="!codNuevo.trim() || ocupado()">Agregar</button>
                </form>
                <p class="ex-ayuda">Las fechas vienen de la vigencia; cámbialas si el código se dio de alta en Kepler después.</p>
                <!-- [MKT.68] Para elegir un código que no esté en uso: libres y ocupados para estas fechas. -->
                <p class="ex-ayuda"><button type="button" class="ex-link" (click)="abrirLibres()">
                  <i class="pi pi-list" aria-hidden="true"></i> ¿Qué código está libre? Ver libres y ocupados</button></p>
                <!-- [MKT.55] Qué es el código en Kepler y qué ha sido, antes de anotarlo. Sólo avisa. -->
                <div id="ex-kepler" aria-live="polite">
                  @if (revisando()) {
                    <p class="ex-ayuda">Revisando {{ codNuevo.trim() }} en Kepler…</p>
                  } @else if (errorRevision()) {
                    <p class="ex-ayuda">No se pudo revisar el código en Kepler ({{ errorRevision() }}). Puedes anotarlo igual.</p>
                  } @else if (revision(); as k) {
                    <div class="ex-kepler">
                      <p class="ex-kepler-hoy">
                        <span class="ex-meta">En Kepler hoy</span>
                        <strong>{{ k.existe ? (k.nombre_hoy || 'sin nombre') : 'No existe' }}</strong>
                        @if (k.existe) { <span class="ex-kepler-tipo" [class.ex-kepler-tipo--no]="!k.es_promocion">{{ k.es_promocion ? 'Es promoción' : 'No es promoción' }}</span> }
                      </p>
                      @for (a of k.avisos; track a.tipo) { <p class="ex-kepler-aviso"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> {{ a.texto }}</p> }
                      @if (k.historial.length) {
                        <p class="ex-meta">Con qué nombre se ha vendido</p>
                        <ul class="ex-kepler-hist">
                          @for (h of k.historial; track h.nombre) {
                            <li>
                              <span>{{ h.nombre }}@if (h.actual) { <span class="ex-kepler-tipo">hoy</span> }</span>
                              <span class="ex-meta">{{ rango(h.primera, h.ultima) }} · {{ h.tickets }} {{ h.tickets === 1 ? 'ticket' : 'tickets' }} · {{ h.plazas.length }} {{ h.plazas.length === 1 ? 'sucursal' : 'sucursales' }}</span>
                            </li>
                          }
                        </ul>
                      }
                      <p class="ex-ayuda">Ventas de mostrador y mayoreo desde el {{ fecha(k.historia_desde) }}; las de ruta no cuentan aquí. Kepler no guarda cuándo vence una promoción.</p>
                    </div>
                  }
                </div>
                @if (cruces().length) {
                  <div class="ex-cruce" role="alert">
                    <p><strong>El código {{ codNuevo }} ya está en otra promoción en fechas que se cruzan:</strong></p>
                    <ul>@for (c of cruces(); track c.agreement_id + c.vigencia_desde) {
                      <li><a [routerLink]="['/mkt/acuerdos', c.agreement_id]">{{ c.folio || 'borrador' }}</a> · {{ rango(c.vigencia_desde, c.vigencia_hasta) }}</li>
                    }</ul>
                    <div class="ex-botones">
                      <button pButton size="small" severity="secondary" [outlined]="true" (click)="cruces.set([])">No lo agrego</button>
                      <button pButton size="small" severity="danger" (click)="agregarCodigo(true)">Agregarlo de todos modos</button>
                    </div>
                  </div>
                }
              }
            </section>

            <!-- Lo vendido: todavía no -->
            <section class="ex-caja" aria-labelledby="ex-vendido">
              <h2 id="ex-vendido">Lo vendido</h2>
              <p class="ex-sin">Todavía no se calcula aquí. Mientras, búscalo por código en el <a routerLink="/mkt/ranking">Ranking</a>.</p>
            </section>
          </div>

          <div class="ex-col">
            <!-- Archivos -->
            <section class="ex-caja" aria-labelledby="ex-archivos">
              <h2 id="ex-archivos">Archivos</h2>
              @for (g of grupos(); track g.kind) {
                <h3 class="ex-sub">{{ g.label }} <span class="ex-cuenta">{{ g.items.length }}</span></h3>
                @if (g.items.length) {
                  <ul class="ex-archivos">
                    @for (f of g.items; track f.id) {
                      <li>
                        <div class="ex-arch-nom">
                          <span>{{ f.file_name }}</span>
                          <span class="ex-meta">{{ tam(f.size_bytes) }} · {{ f.uploaded_by_username || 'sin usuario' }} · {{ fecha(f.uploaded_at) }}</span>
                        </div>
                        <button pButton size="small" [text]="true" (click)="ver(f)" [disabled]="!f.subido && !f.file_url">Ver</button>
                      </li>
                    }
                  </ul>
                } @else {
                  <p class="ex-sin">{{ g.vacio }}</p>
                }
              }
              @if (acc().subirAprobacion && a.etapa !== 'borrador') {
                <label class="p-button p-button-sm p-button-text ex-elegir">
                  <input type="file" [accept]="acepta" (change)="subir($event, 'negociacion')" [disabled]="subiendo()" />
                  Adjuntar otra aprobación
                </label>
              }
            </section>

            <!-- Historia -->
            <section class="ex-caja" aria-labelledby="ex-historia">
              <h2 id="ex-historia">Historia</h2>
              <ol class="ex-historia">
                @for (h of historia(); track $index) {
                  <li><span>{{ h.que }}</span><span class="ex-meta">{{ h.quien }} · {{ fecha(h.cuando) }}</span></li>
                }
              </ol>
            </section>
          </div>
        </div>
      }
      </app-load-state>

      <!-- Desenlace con motivo -->
      <p-dialog [(visible)]="desenlaceAbierto" [modal]="true" [style]="{ width: '30rem' }"
                [header]="desenlace() === 'no_cumplio' ? 'Cerrar como «no cumplió»' : 'Cancelar promoción'">
        <div class="ex-form">
          <p class="ex-ayuda">
            @if (desenlace() === 'no_cumplio') {
              Se cierra sin prueba y queda en el historial del proveedor como <strong>no cumplió</strong>. No se puede deshacer.
            } @else {
              La promoción todavía no empieza. Queda cancelada con su motivo. No se puede deshacer.
            }
          </p>
          <label for="ex-motivo">¿Qué pasó? (obligatorio)</label>
          <input pInputText id="ex-motivo" [(ngModel)]="motivo" maxlength="60" />
          <small class="ex-ayuda">{{ motivo.length }} / 60</small>
          <label for="ex-nota">Nota para el expediente <span class="ex-sin">opcional</span></label>
          <textarea pTextarea id="ex-nota" rows="3" [(ngModel)]="nota" maxlength="500"></textarea>
        </div>
        <ng-template #footer>
          <button pButton [text]="true" severity="secondary" (click)="desenlaceAbierto = false">Volver</button>
          <button pButton severity="danger" (click)="confirmarDesenlace()" [disabled]="!motivo.trim() || ocupado()" [loading]="ocupado()">
            {{ desenlace() === 'no_cumplio' ? 'Cerrar como no cumplió' : 'Cancelar promoción' }}
          </button>
        </ng-template>
      </p-dialog>

      <!-- [PAM.1.1] Clasificar un acuerdo de antes del plan del año. Una sola vez: el servidor no deja repetirlo. -->
      <p-dialog [(visible)]="clasificarAbierto" [modal]="true" [style]="{ width: 'min(44rem, 96vw)' }" header="Clasificar en el plan del año">
        <div class="ex-form">
          <p class="ex-ayuda">Se guarda una sola vez, con tu nombre. La campaña puede ser una ya cerrada.</p>
          <app-mkt-clasificacion-campos pre="ex-cl" modo="clasificar" [catalogos]="catalogos()" [errorCatalogos]="errorCatalogos()"
                                        [forma]="formaClasif()" (formaChange)="formaClasif.set($event)" />
          @if (formaClasif().origin === 'plan_proveedor' && d(); as a) {
            <app-mkt-renglon-del-plan pre="ex-cl-rp" [guardado]="true" origin="plan_proveedor" [supplierId]="a.supplier_id"
                                      [fecha]="a.vigencia_desde" [lineId]="renglonClasif()" (lineIdChange)="renglonClasif.set($event)"
                                      (estadoChange)="estadoClasif.set($event)" />
          }
          @if (faltaClasif().length) { <p class="ex-ayuda" role="status">Falta: {{ faltaClasif().join(', ') }}.</p> }
        </div>
        <ng-template #footer>
          <button pButton [text]="true" severity="secondary" (click)="clasificarAbierto = false">Volver</button>
          <button pButton (click)="guardarClasificacion()" [disabled]="!!faltaClasif().length || ocupado()" [loading]="ocupado()">Guardar clasificación</button>
        </ng-template>
      </p-dialog>

      <!-- [PAM.1.7] R1.3 «Ligar al plan» (quien gestiona Acuerdos) y «Corregir la liga» (la jefatura, con motivo). -->
      <p-dialog [(visible)]="ligaAbierta" [modal]="true" [style]="{ width: 'min(40rem, 96vw)' }"
                [header]="modoLiga() === 'corregir' ? 'Corregir la liga al plan' : 'Ligar al plan'">
        <div class="ex-form">
          <p class="ex-ayuda">
            @if (modoLiga() === 'corregir') { Cambia el renglón al que va este acuerdo. Queda tu nombre, la fecha y el motivo. }
            @else { Elige el renglón de su plan al que va este acuerdo: cuenta completo en ese renglón. }
          </p>
          @if (d(); as a) {
            <app-mkt-renglon-del-plan pre="ex-liga" [guardado]="true" origin="plan_proveedor" [supplierId]="a.supplier_id"
                                      [fecha]="a.vigencia_desde" [lineId]="renglonLiga()" (lineIdChange)="renglonLiga.set($event)"
                                      (estadoChange)="estadoLigaDialogo.set($event)" />
          }
          @if (modoLiga() === 'corregir') {
            <label for="ex-liga-motivo">Por qué cambia el renglón</label>
            <textarea pTextarea id="ex-liga-motivo" rows="2" maxlength="300" [(ngModel)]="motivoLiga" placeholder="Queda en el historial de la liga"></textarea>
          }
          @if (faltaLigaDialogo(); as f) { <p class="ex-ayuda" role="status">Falta: {{ f }}.</p> }
        </div>
        <ng-template #footer>
          <button pButton [text]="true" severity="secondary" (click)="ligaAbierta = false">Volver</button>
          <button pButton (click)="guardarLiga()" [disabled]="!!faltaLigaDialogo() || ocupado()" [loading]="ocupado()">
            {{ modoLiga() === 'corregir' ? 'Corregir la liga' : 'Ligar al plan' }}
          </button>
        </ng-template>
      </p-dialog>

      <!-- [MKT.68] Códigos libres y ocupados para las fechas del formulario -->
      <p-dialog [(visible)]="libresAbierto" [modal]="true" [style]="{ width: 'min(60rem, 96vw)' }" header="Códigos de promoción: libres y ocupados"
                [maximizable]="true">
        <app-load-state [loading]="cargandoLibres()" [error]="errorLibres()" (retry)="cargarLibres()">
          @if (libres(); as L) {
            <div class="cl-cab">
              <p class="ex-ayuda">Para {{ rangoL(L) }} · <app-freshness-pill measures="fetch" [since]="libresAt()" [staleAfterSec]="600" /></p>
              <div class="cl-controles">
                <app-segmented [options]="opcionesLibres()" [value]="vistaLibres()" (valueChange)="vistaLibres.set($any($event))" ariaLabel="Libres u ocupados" />
                <input pInputText type="search" class="cl-buscar" [ngModel]="buscaLibres()" (ngModelChange)="buscaLibres.set($event)"
                       placeholder="Código o nombre" aria-label="Buscar por código o nombre" />
              </div>
            </div>
            <p-table [value]="filasLibres()" [scrollable]="true" scrollHeight="55vh" styleClass="p-datatable-sm" dataKey="code">
              <ng-template #header>
                <tr>
                  <th scope="col">Código</th>
                  <th scope="col">En Kepler hoy</th>
                  <th scope="col">{{ vistaLibres() === 'libre' ? 'Última venta' : 'Por qué está ocupado' }}</th>
                  @if (vistaLibres() === 'libre') { <th scope="col"><span class="ex-sr">Acción</span></th> }
                </tr>
              </ng-template>
              <ng-template #body let-c>
                <tr>
                  <td><code>{{ c.code }}</code></td>
                  <td>{{ c.nombre }}@if (!c.parece_promocion) { <span class="ex-kepler-tipo ex-kepler-tipo--no">No parece promoción</span> }</td>
                  @if (vistaLibres() === 'libre') {
                    <td class="cl-num">{{ ultimaVenta(c, L) }}</td>
                    <td><button pButton type="button" size="small" [outlined]="true" (click)="usarCodigo(c.code)" [attr.aria-label]="'Usar el código ' + c.code">Usar</button></td>
                  } @else {
                    <td>
                      @for (m of motivos(c, L); track m) { <span class="cl-motivo">{{ m }}</span> }
                      @for (p of c.promociones; track p.agreement_id + p.vigencia_desde) {
                        <span class="cl-motivo"><a [href]="'/mkt/acuerdos/' + p.agreement_id" target="_blank" rel="noopener">{{ p.folio || 'borrador' }}</a> · {{ rango2(p.vigencia_desde, p.vigencia_hasta) }}</span>
                      }
                      <span class="ex-meta">Última venta: {{ ultimaVenta(c, L) }}</span>
                    </td>
                  }
                </tr>
              </ng-template>
              <ng-template #emptymessage>
                <tr><td [attr.colspan]="vistaLibres() === 'libre' ? 4 : 3">
                  @if (buscaLibres().trim()) { Ningún código {{ vistaLibres() === 'libre' ? 'libre' : 'ocupado' }} coincide con «{{ buscaLibres() }}». }
                  @else if (vistaLibres() === 'libre') { No hay códigos libres para estas fechas. }
                  @else { Ningún código está ocupado en estas fechas. }
                </td></tr>
              </ng-template>
            </p-table>
            <p class="ex-ayuda cl-pie"><strong>Libre</strong> = sin venta desde el {{ fecha(L.desde_venta) }} en ningún canal (mostrador, vecinal,
              mayoreo ni la ruta de las camionetas) y sin otra promoción de la Suite en estas fechas. Kepler no guarda cuándo vence una promoción:
              al usar un código se revisa con qué nombres se ha vendido.</p>
          }
        </app-load-state>
      </p-dialog>

      <!-- Visor -->
      <p-dialog [(visible)]="visorAbierto" [modal]="true" [style]="{ width: 'min(64rem, 96vw)' }" [header]="visorTitulo()" [maximizable]="true">
        <app-doc-viewer [files]="visor()" />
      </p-dialog>
    </div>
  `,
  styles: [`
    .ex-migas { display: flex; gap: .375rem; font-size: var(--fs-sm); color: var(--fg-2, var(--text-muted)); margin-bottom: .5rem; }
    .ex-migas a { color: inherit; }
    .ex-titulo { display: flex; align-items: center; gap: .75rem; }
    .ex-folio { font-family: var(--font-mono, monospace); }
    .ex-pasos { list-style: none; margin: .75rem 0 1rem; padding: 0; display: flex; flex-wrap: wrap; gap: .25rem 1rem; font-size: var(--fs-sm); }
    .ex-paso { display: flex; align-items: center; gap: .375rem; color: var(--fg-3, var(--text-muted)); }
    .ex-paso-n { display: inline-grid; place-items: center; width: 1.375rem; height: 1.375rem; border-radius: 999px;
                 border: 1px solid currentColor; font-size: var(--fs-xs); font-variant-numeric: tabular-nums; }
    .ex-paso.hecho { color: var(--fg-2, var(--text-muted)); }
    .ex-paso.hecho .ex-paso-n { background: var(--layout-bg); }
    .ex-paso.actual { color: var(--fg-1, inherit); font-weight: 600; }
    .ex-paso.actual .ex-paso-n { border-color: var(--action); color: var(--action); }
    .ex-paso.cortado { color: var(--bad-fg); font-weight: 600; }
    .ex-siguiente { border: 1px solid var(--surf-line, var(--border)); border-left: 3px solid var(--action);
                    border-radius: var(--radius-md, .5rem); padding: .875rem 1rem; display: grid; gap: .5rem; margin-bottom: 1rem; }
    .ex-siguiente.ex-mal { border-left-color: var(--bad-fg); }
    .ex-siguiente h2 { margin: 0; font-size: var(--fs-body); font-weight: 600; }
    .ex-siguiente p { margin: 0; }
    .ex-botones { display: flex; flex-wrap: wrap; gap: .5rem; align-items: center; }
    .ex-elegir { position: relative; cursor: pointer; }
    .ex-elegir input { position: absolute; inset: 0; opacity: 0; cursor: pointer; width: 100%; }
    .ex-elegir:focus-within { outline: 2px solid var(--action); outline-offset: 2px; }
    .ex-cuerpo { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); gap: 1rem; container-type: inline-size; }
    @media (max-width: 62rem) { .ex-cuerpo { grid-template-columns: 1fr; } }
    .ex-col { display: grid; gap: 1rem; align-content: start; }
    .ex-caja { border: 1px solid var(--surf-line, var(--border)); border-radius: var(--radius-md, .5rem); padding: 1rem; display: grid; gap: .5rem; }
    .ex-caja h2 { margin: 0; font-size: var(--fs-body); font-weight: 600; display: flex; justify-content: space-between; gap: .5rem; align-items: baseline; }
    .ex-sub { margin: .5rem 0 0; font-size: var(--fs-sm); font-weight: 600; display: flex; gap: .375rem; }
    .ex-cuenta, .ex-meta { font-size: var(--fs-sm); font-weight: 400; color: var(--fg-2, var(--text-muted)); }
    .ex-ayuda { margin: 0; font-size: var(--fs-sm); color: var(--fg-2, var(--text-muted)); }
    .ex-cajas { display: block; font-size: var(--fs-xs); color: var(--fg-2, var(--text-muted)); font-variant-numeric: tabular-nums; }
    .ex-pre { white-space: pre-line; }
    .ex-sin { margin: 0; color: var(--fg-3, var(--text-muted)); font-style: italic; font-size: var(--fs-sm); }
    .ex-datos { margin: 0; display: grid; gap: .625rem; }
    .ex-datos dt { font-size: var(--fs-sm); color: var(--fg-2, var(--text-muted)); }
    .ex-datos dd { margin: .125rem 0 0; }
    .ex-mecs { margin: 0; padding-left: 1.25rem; }
    .ex-canales, .ex-codigos, .ex-archivos, .ex-historia { list-style: none; margin: 0; padding: 0; display: grid; gap: .25rem; font-size: var(--fs-sm); }
    .ex-canales li, .ex-archivos li, .ex-historia li { display: flex; justify-content: space-between; gap: .5rem; align-items: center; }
    .ex-codigos code { font-family: var(--font-mono, monospace); font-weight: 600; }
    .ex-num { font-variant-numeric: tabular-nums; }
    .ex-falta { color: var(--warn-fg); font-weight: 600; }
    .ex-arch-nom { display: grid; min-width: 0; }
    .ex-arch-nom > span:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .ex-link { background: none; border: 0; padding: 0; color: var(--action); cursor: pointer; font: inherit; display: inline-flex; gap: .375rem; align-items: center; }
    .ex-link:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    .ex-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    .cl-cab { display: grid; gap: .5rem; margin-bottom: .75rem; }
    .cl-controles { display: flex; flex-wrap: wrap; gap: .5rem; align-items: center; }
    .cl-buscar { flex: 1 1 12rem; min-width: 0; }
    .cl-num { font-variant-numeric: tabular-nums; white-space: nowrap; }
    .cl-motivo { display: block; }
    .cl-pie { margin-top: .75rem; }
    .ex-cod-form { display: grid; grid-template-columns: minmax(6rem, 1fr) minmax(8rem, 1fr) minmax(8rem, 1fr) auto; gap: .5rem; align-items: end; }
    @container (max-width: 36rem) { .ex-cod-form { grid-template-columns: 1fr; } }
    .ex-campo { display: grid; gap: .25rem; }
    .ex-campo label { font-size: var(--fs-sm); }
    /* [MKT.55] Lo que Kepler dice del código: neutro; el aviso, con su icono y su texto (no sólo color). */
    .ex-kepler { border: 1px solid var(--border, #E4E4E7); border-radius: var(--radius-sm, .25rem); padding: .75rem; display: grid; gap: .375rem; font-size: var(--fs-sm); margin-top: .5rem; }
    .ex-kepler-hoy { margin: 0; display: flex; flex-wrap: wrap; gap: .5rem; align-items: baseline; }
    .ex-kepler-tipo { font-size: var(--fs-xs, .75rem); font-weight: 600; padding: 0 .375rem; border-radius: 999px; background: var(--ok-soft-bg); color: var(--ok-soft-fg); }
    .ex-kepler-tipo--no { background: var(--warn-soft-bg); color: var(--warn-soft-fg); }
    .ex-kepler-aviso { margin: 0; color: var(--warn-soft-fg); }
    .ex-kepler-hist { list-style: none; margin: 0; padding: 0; display: grid; gap: .25rem; }
    .ex-kepler-hist li { display: grid; gap: .125rem; }
    .ex-cruce { border: 1px solid var(--warn-fg); border-radius: var(--radius-sm, .25rem); padding: .75rem; display: grid; gap: .375rem; font-size: var(--fs-sm); }
    .ex-cruce p, .ex-cruce ul { margin: 0; }
    .ex-form { display: grid; gap: .375rem; }
    .ex-form label { font-size: var(--fs-sm); margin-top: .375rem; }
  `],
})
export class MktAcuerdoExpedienteComponent implements OnInit {
  private readonly svc = inject(PromoAgreementsService);
  private readonly toast = inject(MessageService);
  private readonly confirm = inject(ConfirmationService);
  private readonly temporadasSvc = inject(TemporadasService);
  private readonly perms = inject(PermissionsService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly acepta = ACEPTA_ARCHIVOS;
  readonly d = signal<AcuerdoDetalle | null>(null);
  readonly cargando = signal(false);
  readonly errorCarga = signal<string | null>(null);
  readonly ocupado = signal(false);
  readonly subiendo = signal(false);
  readonly cruces = signal<CruceDeCodigo[]>([]);
  readonly desenlace = signal<Desenlace>('no_cumplio');
  readonly visor = signal<DocViewerFile[]>([]);
  readonly visorTitulo = signal('');
  /** Hora del navegador en que se pidió el expediente: la píldora dice «cargado hace N», no la edad del dato. */
  readonly cargadoAt = signal<Date | null>(null);

  desenlaceAbierto = false;
  visorAbierto = false;
  clasificarAbierto = false;
  /** `[PAM.1.1]` La temporada sale de las fechas contra las temporadas de Compras; si fallan, se dice «sin dato». */
  readonly temporadas = signal<readonly TemporadaResumen[]>([]);
  readonly errorTemporadas = signal<string | null>(null);
  readonly catalogos = signal<CatalogosMkt | null>(null);
  readonly errorCatalogos = signal<string | null>(null);
  readonly formaClasif = signal<FormaClasificacion>(clasificacionVacia());
  readonly faltaClasif = computed(() => {
    const faltan = faltantesClasificacion(this.formaClasif());
    // [PAM.1.7] Si nace del plan: el renglón, si su plan está comprometido (D44); sin proveedor del catálogo, no va.
    if (this.formaClasif().origin === 'plan_proveedor') {
      const e = this.estadoClasif();
      const f = e.tipo === 'sin_fecha' ? 'la fecha de inicio del acuerdo' : faltaDelRenglon(e, this.renglonClasif());
      if (f) faltan.push(f);
    }
    return faltan;
  });
  /** `[PAM.1.7]` El renglón al clasificar como «plan del proveedor», y dónde está la liga. */
  readonly renglonClasif = signal<string | null>(null);
  readonly estadoClasif = signal<EstadoDelRenglon>({ tipo: 'no_aplica' });
  /** `[PAM.1.7]` «Ligar al plan» y «Corregir la liga»: un solo diálogo. */
  ligaAbierta = false;
  readonly modoLiga = signal<'ligar' | 'corregir'>('ligar');
  readonly renglonLiga = signal<string | null>(null);
  readonly estadoLigaDialogo = signal<EstadoDelRenglon>({ tipo: 'no_aplica' });
  motivoLiga = '';
  motivo = '';
  nota = '';
  codNuevo = '';
  codDesde: Date | null = null;
  codHasta: Date | null = null;

  private readonly gestiona = computed(() => this.perms.has(Permission.MKT_AGREEMENTS_GESTIONAR));
  /** `[PAM.1.7]` La llave de la jefatura: corrige la liga de un acuerdo a su renglón. */
  private readonly autorizaPlanes = computed(() => this.perms.has(Permission.MKT_SUPPLIER_PLANS_AUTORIZAR));
  readonly acc = computed(() => accionesDe(this.d()?.etapa ?? 'cerrada', this.gestiona()));
  readonly pasos = computed(() => pasosDelCiclo(this.d()?.etapa ?? 'borrador'));
  readonly aprobaciones = computed(() => (this.d()?.archivos ?? []).filter((f) => f.kind === 'negociacion'));
  readonly cumplimientos = computed(() => (this.d()?.archivos ?? []).filter((f) => f.kind === 'cumplimiento'));
  readonly mecanicas = computed(() => mecanicasDe(this.d()?.mecanica));
  readonly conEvidencia = computed(() => (this.d()?.canales ?? []).filter((c) => c.completo).length);

  readonly grupos = computed(() => {
    const arch = this.d()?.archivos ?? [];
    const de = (k: FileKind[]) => arch.filter((f) => k.includes(f.kind));
    return [
      { kind: 'negociacion', label: 'Aprobación del proveedor', items: de(['negociacion']), vacio: 'Sin aprobación: no se puede autorizar.' },
      { kind: 'cumplimiento', label: 'Prueba de cumplimiento', items: de(['cumplimiento', 'nota_credito']), vacio: 'Sin prueba todavía.' },
      { kind: 'evidencia', label: 'Evidencia de las plazas', items: de(['evidencia']), vacio: 'Ninguna plaza ha subido evidencia.' },
      { kind: 'otros', label: 'Otros', items: de(['formato_pdf']), vacio: '—' },
    ].filter((g) => g.kind !== 'otros' || g.items.length);
  });

  /** Lo que pasó, del más reciente al más viejo, con lo que el servidor ya guarda (sin tabla nueva). */
  readonly historia = computed(() => {
    const a = this.d();
    if (!a) return [];
    const h: { que: string; quien: string; cuando: string | null }[] = [];
    if (a.created_at) h.push({ que: 'Alta como borrador', quien: a.created_by_username ?? 'sin usuario', cuando: a.created_at });
    for (const f of a.archivos) {
      const que = f.kind === 'negociacion' ? 'Aprobación adjuntada' : f.kind === 'cumplimiento' ? 'Prueba de cumplimiento adjuntada'
        : f.kind === 'evidencia' ? 'Evidencia de plaza' : 'Archivo adjuntado';
      h.push({ que: `${que}: ${f.file_name}`, quien: f.uploaded_by_username ?? 'sin usuario', cuando: f.uploaded_at });
    }
    if (a.authorized_at) h.push({ que: `Autorizada · ${a.folio ?? ''}`, quien: a.authorized_by_username ?? 'sin usuario', cuando: a.authorized_at });
    if (a.closed_at) h.push({ que: this.desenlaceTitulo(a), quien: a.closed_by_username ?? 'sin usuario', cuando: a.closed_at });
    return h.sort((x, y) => String(y.cuando ?? '').localeCompare(String(x.cuando ?? '')));
  });

  /**
   * Answer-first (Q.1): lo que decide el siguiente paso, en cifras. La prueba de cumplimiento sólo
   * cuenta después de autorizar; en borrador se dice «después de autorizar», no un cero.
   */
  readonly resumen = computed<MetricStripItem[]>(() => {
    const a = this.d();
    if (!a) return [];
    const aprob = this.aprobaciones().length;
    const cumpl = this.cumplimientos().length;
    const archivos = (n: number) => (n === 1 ? '1 archivo' : n + ' archivos');
    const items: MetricStripItem[] = [
      { label: 'Aprobación del proveedor', value: aprob ? archivos(aprob) : 'falta', format: 'text', tone: aprob ? 'ok' : 'warn' },
      a.etapa === 'borrador'
        ? { label: 'Prueba de cumplimiento', value: 'después de autorizar', format: 'text', tone: 'muted' }
        : { label: 'Prueba de cumplimiento', value: cumpl ? archivos(cumpl) : 'falta', format: 'text',
            tone: cumpl ? 'ok' : a.etapa === 'esperando_proveedor' ? 'warn' : 'default' },
      { label: 'Plazas con evidencia', value: this.conEvidencia() + ' / ' + a.canales.length, format: 'text',
        tone: a.canales.length && this.conEvidencia() === a.canales.length ? 'ok' : 'default' },
    ];
    if (a.etapa === 'esperando_proveedor' && a.dias_esperando != null) {
      items.push({ label: 'Días esperando al proveedor', value: a.dias_esperando, format: 'number', tone: 'warn' });
    }
    return items;
  });

  ngOnInit(): void {
    this.cargar();
    this.temporadasSvc.calendario().subscribe({
      next: (r) => this.temporadas.set(r?.temporadas ?? []),
      error: (e) => this.errorTemporadas.set(motivoHttp(e, 'cargar las temporadas de Compras')),
    });
  }

  private get id(): string { return this.route.snapshot.paramMap.get('id') ?? ''; }

  cargar(): void {
    this.cargando.set(true);
    this.errorCarga.set(null);
    this.svc.obtener(this.id).subscribe({
      next: (a) => {
        this.d.set(a);
        this.cargadoAt.set(new Date());
        this.cargando.set(false);
        this.codDesde = this.aFecha(a.vigencia_desde);
        this.codHasta = this.aFecha(a.vigencia_hasta);
      },
      error: (e) => { this.cargando.set(false); this.errorCarga.set(motivoDelError(e, 'No se pudo abrir el expediente.')); },
    });
  }

  // ── Acciones del ciclo (el servidor decide; 409 = su frase) ───────────────
  private async correr(accion: () => Promise<unknown>, ok: string): Promise<void> {
    this.ocupado.set(true);
    try {
      await accion();
      this.toast.add({ severity: 'success', summary: ok });
      this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo', detail: motivoDelError(e, 'Intenta de nuevo.'), life: 8000 });
    } finally {
      this.ocupado.set(false);
    }
  }

  autorizar(): void {
    void this.correr(async () => {
      const r = await firstValueFrom(this.svc.autorizar(this.id));
      this.toast.add({ severity: 'info', summary: `Folio ${r.folio}` });
    }, 'Promoción autorizada');
  }

  // ── [PAM.1.1] El plan del año ─────────────────────────────────────────────
  /** Sólo lo de antes del plan, ya autorizado o terminado, y sólo quien gestiona: el servidor dice lo mismo. */
  puedeClasificar(a: AcuerdoDetalle): boolean {
    return this.gestiona() && a.clasificacion === null && ['autorizado', 'vigente', 'cerrado', 'no_cumplio'].includes(a.status);
  }

  abrirClasificar(): void {
    this.formaClasif.set(clasificacionVacia());
    this.renglonClasif.set(null);
    this.clasificarAbierto = true;
    if (this.catalogos()) return;
    this.errorCatalogos.set(null);
    this.svc.catalogos().subscribe({
      next: (c) => this.catalogos.set(c),
      error: (e) => this.errorCatalogos.set(`No se cargaron las listas (${motivoDelError(e, 'error')}). Cierra y vuelve a abrir.`),
    });
  }

  guardarClasificacion(): void {
    if (this.faltaClasif().length) return;
    const plan = this.formaClasif().origin === 'plan_proveedor';
    const dto = {
      ...armarClasificacion(this.formaClasif()),
      // [PAM.1.7] El renglón, en la misma transacción (null = del plan, sin renglón).
      ...(plan ? { supplier_plan_line_id: renglonParaMandar(this.estadoClasif(), this.renglonClasif()) } : {}),
    };
    void this.correr(async () => {
      await firstValueFrom(this.svc.clasificar(this.id, dto));
      this.clasificarAbierto = false;
    }, 'Clasificada en el plan del año');
  }

  // ── [PAM.1.7] La liga con el plan del proveedor ──────────────────────────
  textoLiga(l: LigaDelAcuerdoAlPlan): string { return textoDeLiga(l); }
  reparo(l: LigaDelAcuerdoAlPlan): string | null { return reparoDeLiga(l); }
  /** Quien gestiona Acuerdos liga lo que quedó sin renglón; un cancelado no se liga (el servidor dice lo mismo). */
  puedeLigar(a: AcuerdoDetalle): boolean {
    return this.gestiona() && a.status !== 'cancelado' && !a.liga_plan && a.clasificacion?.origin === 'plan_proveedor';
  }
  /** La jefatura corrige el renglón de uno ya ligado, con motivo. */
  puedeCorregirLiga(a: AcuerdoDetalle): boolean {
    return this.autorizaPlanes() && a.status !== 'cancelado' && !!a.liga_plan;
  }
  abrirLiga(modo: 'ligar' | 'corregir'): void {
    this.modoLiga.set(modo);
    this.renglonLiga.set(modo === 'corregir' ? this.d()?.liga_plan?.line_id?.toLowerCase() ?? null : null);
    this.motivoLiga = '';
    this.ligaAbierta = true;
  }
  /** Lo que falta para guardar la liga; `null` si nada. */
  faltaLigaDialogo(): string | null {
    const e = this.estadoLigaDialogo();
    const id = renglonParaMandar(e, this.renglonLiga());
    if (!id) return e.tipo === 'elegir' && e.opciones.length ? 'el renglón del plan' : 'un renglón que se pueda elegir';
    if (this.modoLiga() === 'corregir') {
      if (id === this.d()?.liga_plan?.line_id?.toLowerCase()) return 'otro renglón (es el que ya tiene)';
      if (!this.motivoLiga.trim()) return 'por qué cambia el renglón';
    }
    return null;
  }
  guardarLiga(): void {
    const id = renglonParaMandar(this.estadoLigaDialogo(), this.renglonLiga());
    if (!id || this.faltaLigaDialogo()) return;
    const corregir = this.modoLiga() === 'corregir';
    void this.correr(async () => {
      const r = corregir
        ? await firstValueFrom(this.svc.corregirLiga(this.id, id, this.motivoLiga.trim()))
        : await firstValueFrom(this.svc.ligarAlPlan(this.id, id));
      for (const w of r.warnings) this.toast.add({ severity: 'info', summary: 'Aviso del plan', detail: w.message });
      this.ligaAbierta = false;
    }, corregir ? 'Liga corregida' : 'Ligado al plan');
  }

  temporadaTexto(a: AcuerdoDetalle): string { return temporadasDeAcuerdo(a, this.temporadas()).join(' · '); }
  naceDe(c: ClasificacionAcuerdo): string { return naceDeTexto(c); }
  mueve(c: ClasificacionAcuerdo): string { return ETIQUETA_MUEVE[c.moves] ?? 'Sin dato'; }
  medios(c: ClasificacionAcuerdo): string { return mediosTexto(c); }

  cerrar(): void {
    this.confirm.confirm({
      header: 'Cerrar promoción',
      message: 'El proveedor cumplió: la promoción se cierra con la prueba adjunta. No se puede deshacer.',
      acceptLabel: 'Cerrar promoción', rejectLabel: 'Volver',
      rejectButtonProps: { severity: 'secondary', text: true },
      accept: () => void this.correr(() => firstValueFrom(this.svc.cerrar(this.id)), 'Promoción cerrada: el proveedor cumplió'),
    });
  }

  abrirDesenlace(t: Desenlace): void {
    this.desenlace.set(t);
    this.motivo = '';
    this.nota = '';
    this.desenlaceAbierto = true;
  }

  confirmarDesenlace(): void {
    const m = this.motivo.trim();
    if (!m) return;
    const t = this.desenlace();
    void this.correr(async () => {
      await firstValueFrom(t === 'no_cumplio' ? this.svc.noCumplio(this.id, m, this.nota.trim()) : this.svc.cancelar(this.id, m, this.nota.trim()));
      this.desenlaceAbierto = false;
    }, t === 'no_cumplio' ? 'Cerrada como «no cumplió»' : 'Promoción cancelada');
  }

  descartar(): void {
    this.confirm.confirm({
      header: 'Descartar borrador',
      message: 'No tiene folio ni fue un compromiso con el proveedor: se quita de la bandeja.',
      acceptLabel: 'Descartar', rejectLabel: 'Volver',
      acceptButtonProps: { severity: 'danger' }, rejectButtonProps: { severity: 'secondary', text: true },
      accept: async () => {
        try {
          await firstValueFrom(this.svc.descartarBorrador(this.id));
          void this.router.navigate(['/mkt/acuerdos']);
        } catch (e) {
          this.toast.add({ severity: 'error', summary: 'No se descartó', detail: motivoDelError(e, 'Intenta de nuevo.') });
        }
      },
    });
  }

  // ── Archivos ──────────────────────────────────────────────────────────────
  async subir(ev: Event, kind: 'negociacion' | 'cumplimiento'): Promise<void> {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (file.size > MAX_ARCHIVO_BYTES) {
      this.toast.add({ severity: 'warn', summary: file.name, detail: `Pesa ${tamano(file.size)}: el máximo es 15 MB` });
      return;
    }
    this.subiendo.set(true);
    try {
      await firstValueFrom(this.svc.subirArchivo(this.id, file, kind));
      this.toast.add({ severity: 'success', summary: 'Archivo adjuntado', detail: file.name });
      this.cargar();
    } catch (e) {
      // El servidor revisa el tipo por contenido: su motivo dice por qué no entró.
      this.toast.add({ severity: 'error', summary: `No se subió ${file.name}`, detail: motivoDelError(e, 'Intenta de nuevo.'), life: 8000 });
    } finally {
      this.subiendo.set(false);
    }
  }

  /** PDF e imagen se ven aquí (visor compartido); lo demás (Excel, Word…) se abre en otra pestaña. */
  async ver(f: ArchivoExpediente): Promise<void> {
    try {
      const url = f.subido ? (await firstValueFrom(this.svc.urlArchivo(f.id))).url : f.file_url;
      if (!url) return;
      const mime = (f.mime_type ?? '').toLowerCase();
      const visible = mime.includes('pdf') || mime.startsWith('image/') || /\.(pdf|jpe?g|png|webp|gif)$/i.test(f.file_name);
      if (!visible) { window.open(url, '_blank', 'noopener'); return; }
      this.visor.set([{ url, name: f.file_name, kind: mime || null }]);
      this.visorTitulo.set(f.file_name);
      this.visorAbierto = true;
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo abrir', detail: motivoDelError(e, 'Intenta de nuevo.') });
    }
  }

  // ── Códigos de Kepler ─────────────────────────────────────────────────────
  /** `[MKT.55]` Lo que Kepler dice del código tecleado (sólo avisa). */
  readonly revision = signal<CodigoKepler | null>(null);
  readonly revisando = signal(false);
  readonly errorRevision = signal<string | null>(null);
  private revisado = '';
  /** Al salir del campo: una sola consulta por código (si no cambió, no se repite). */
  revisarCodigo(): void {
    const code = this.codNuevo.trim();
    if (code === this.revisado) return;
    this.revisado = code;
    this.revision.set(null);
    this.errorRevision.set(null);
    if (!/^[0-9A-Za-z]{1,20}$/.test(code)) return;
    this.revisando.set(true);
    this.svc.codigoKepler(code).subscribe({
      next: (k) => { if (this.revisado === code) { this.revision.set(k); this.revisando.set(false); } },
      error: (e) => { if (this.revisado === code) { this.errorRevision.set(motivoDelError(e, 'sin conexión')); this.revisando.set(false); } },
    });
  }

  // ── `[MKT.68]` Libres y ocupados ──────────────────────────────────────────
  libresAbierto = false;
  readonly libres = signal<CodigosLibres | null>(null);
  readonly libresAt = signal<Date | null>(null);
  readonly cargandoLibres = signal(false);
  readonly errorLibres = signal<string | null>(null);
  readonly vistaLibres = signal<'libre' | 'ocupado'>('libre');
  readonly buscaLibres = signal('');
  readonly opcionesLibres = computed<SegOption[]>(() => {
    const L = this.libres();
    return [
      { label: 'Libres', value: 'libre', count: L?.libres },
      { label: 'Ocupados', value: 'ocupado', count: L?.ocupados },
    ];
  });
  readonly filasLibres = computed<CodigoLibreOcupado[]>(() => {
    const vista = this.vistaLibres();
    const filas = (this.libres()?.codigos ?? []).filter((c) => c.estado === vista);
    return filtrarPorBusqueda(filas, this.buscaLibres(), (c) => [c.code, c.nombre]);
  });

  /** Se piden para las fechas del formulario (las que se van a guardar con el código). */
  abrirLibres(): void {
    this.libresAbierto = true;
    this.buscaLibres.set('');
    this.cargarLibres();
  }

  cargarLibres(): void {
    this.cargandoLibres.set(true);
    this.errorLibres.set(null);
    this.svc.codigosLibres({ desde: this.deFecha(this.codDesde), hasta: this.deFecha(this.codHasta), excluir: this.id }).subscribe({
      next: (r) => { this.libres.set(r); this.libresAt.set(new Date()); this.cargandoLibres.set(false); },
      error: (e) => { this.errorLibres.set(motivoDelError(e, 'No se pudieron leer los códigos de Kepler.')); this.cargandoLibres.set(false); },
    });
  }

  /** Lleva el código al formulario y lo revisa en Kepler ([MKT.55]); no lo anota: eso sigue siendo «Agregar». */
  usarCodigo(code: string): void {
    this.codNuevo = code;
    this.libresAbierto = false;
    this.cruces.set([]);
    this.revisarCodigo();
  }

  ultimaVenta(c: CodigoLibreOcupado, L: CodigosLibres): string { return ultimaVentaTexto(c, L.historia_desde); }
  motivos(c: CodigoLibreOcupado, L: CodigosLibres): string[] { return motivoOcupadoTexto(c, L.ventana_dias); }
  rangoL(L: CodigosLibres): string { return rangoTexto(L.ventana.desde, L.ventana.hasta); }
  rango2(desde: string, hasta: string | null): string { return rangoTexto(desde, hasta); }

  agregarCodigo(aceptarCruce: boolean): void {
    const code = this.codNuevo.trim();
    if (!code) return;
    this.ocupado.set(true);
    this.svc.agregarCodigo(this.id, {
      code,
      vigencia_desde: this.deFecha(this.codDesde),
      vigencia_hasta: this.deFecha(this.codHasta),
      aceptar_cruce: aceptarCruce || undefined,
    }).subscribe({
      next: () => {
        this.ocupado.set(false);
        this.cruces.set([]);
        this.codNuevo = '';
        this.revisado = '';
        this.revision.set(null);
        this.toast.add({ severity: 'success', summary: `Código ${code} anotado` });
        this.cargar();
      },
      error: (e) => {
        this.ocupado.set(false);
        const cuerpo = (e as { error?: { codigo?: string; cruces?: CruceDeCodigo[] } })?.error;
        if (cuerpo?.codigo === 'cruce' && cuerpo.cruces?.length) { this.cruces.set(cuerpo.cruces); return; }
        this.toast.add({ severity: 'error', summary: 'No se anotó', detail: motivoDelError(e, 'Intenta de nuevo.') });
      },
    });
  }

  // ── Presentación ──────────────────────────────────────────────────────────
  terminada(a: AcuerdoDetalle): boolean { return a.etapa === 'cerrada' || a.etapa === 'no_cumplio' || a.etapa === 'cancelada'; }
  desenlaceTitulo(a: AcuerdoDetalle): string {
    return { cerrada: 'El proveedor cumplió · promoción cerrada', no_cumplio: 'El proveedor no cumplió · promoción cerrada',
             cancelada: 'Promoción cancelada antes de empezar' }[a.etapa as 'cerrada'] ?? '';
  }
  siguiente(a: AcuerdoDetalle): string { return siguientePaso(a); }
  etiquetaEtapa(a: AcuerdoDetalle): string { return ETIQUETA_ETAPA[a.etapa]; }
  tonoEtapa(a: AcuerdoDetalle) { return TONO_ETAPA[a.etapa]; }
  mecanicaCorta(a: AcuerdoDetalle): string {
    const m = mecanicasDe(a.mecanica);
    return m.length > 1 ? `${m[0]} y ${m.length - 1} ${m.length === 2 ? 'mecánica' : 'mecánicas'} más` : m[0];
  }
  recurso(a: AcuerdoDetalle): string {
    const base = ETIQUETA_RECURSO[a.recurso] ?? a.recurso;
    return a.recurso_otros ? `${base}: ${a.recurso_otros}` : base;
  }
  /** La clave `monto` sólo viaja con permiso de gestión: ausente = no te toca (≠ no se pactó). */
  verDinero(a: AcuerdoDetalle): boolean { return 'monto' in a; }
  presupuesto(a: AcuerdoDetalle): string { return a.presupuesto_tipo ? ETIQUETA_PRESUPUESTO[a.presupuesto_tipo] : 'sin tipo'; }
  canalNombre(c: CanalExpediente): string {
    const n = ETIQUETA_CANAL[c.canal] ?? c.canal;
    // Mayoreo, Ruta diaria y Ruta vecinal son UNA casilla del formato: el canal entero.
    if (!c.warehouse_code) return n;
    return `${c.canal === 'mostrador' ? 'Mostrador' : n} · ${c.warehouse_name || c.warehouse_code}`;
  }
  /** El renglón de «Distribución de cajas» de ese canal, como se anotó; vacío si no se anotó. */
  cajasCanal(c: CanalExpediente): string {
    const partes = c.cajas_texto ? [c.cajas_texto] : DESGLOSE.map((d) => {
      const v = c[`cajas_${d.key}` as const];
      return v == null ? null : `${d.label} ${Number(v)}`;
    }).filter((x): x is string => !!x);
    if (c.con_cargo === true) partes.push('con cargo');
    else if (c.con_cargo === false) partes.push('sin cargo');
    return partes.join(' · ');
  }
  distribucion(a: AcuerdoDetalle): string {
    const partes = [
      a.distribucion_producto ? `de ${a.distribucion_producto}` : null,
      a.distribucion_codigo ? `COD ${a.distribucion_codigo}` : null,
      a.distribucion_cargo === 'con_cargo' ? 'con cargo' : a.distribucion_cargo === 'sin_cargo' ? 'sin cargo' : null,
    ].filter((x): x is string => !!x);
    return partes.join(' · ');
  }
  rango(desde: string | null | undefined, hasta: string | null | undefined): string {
    return `${fechaLarga(desde)} → ${hasta ? fechaLarga(hasta) : 'sin fin'}`;
  }
  fecha(v: string | null | undefined): string { return fechaLarga(v); }
  tam(b: number | null | undefined): string { return tamano(b); }
  private aFecha(v: string | null | undefined): Date | null {
    const [y, m, d] = String(v ?? '').slice(0, 10).split('-').map(Number);
    return y && m && d ? new Date(y, m - 1, d) : null;
  }
  private deFecha(d: Date | null): string | null {
    if (!d) return null;
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
}
