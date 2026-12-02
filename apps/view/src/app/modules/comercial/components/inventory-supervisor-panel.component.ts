import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpErrorResponse } from '@angular/common/http';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { interval, type Observable } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { TagModule } from 'primeng/tag';
import { SelectModule } from 'primeng/select';
import { MultiSelectModule } from 'primeng/multiselect';
import { InputTextModule } from 'primeng/inputtext';
import { InputNumberModule } from 'primeng/inputnumber';
import { DialogModule } from 'primeng/dialog';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { TableModule } from 'primeng/table';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { SegmentedComponent, type SegOption } from '../../../shared/components/segmented/segmented.component';
import { ComercialService, type InventoryRackBoard } from '../comercial.service';
import {
  InventoryGateApi,
  type CompuertaDelFolio,
  type CondicionDeCompuerta,
  type DetalleDeAnaquel,
  type MuestraPropuesta,
  type PendienteDeCompuerta,
  type PersonaDelFolio,
  type RenglonSinEquivalencia,
  type ZonasDelFolio,
} from './inventory-gate.api';
import {
  ROTULO_ZONA,
  TEXTO_ESTADO,
  anaquelesDelMapa,
  avancePorVuelta,
  conteoPorEstado,
  enMisZonas,
  haceCuanto,
  vueltaUnoTermino,
  type AnaquelDelMapa,
  type EstadoAnaquel,
  type FilaDeCola,
} from './inventory-supervisor-panel.logic';

type Fuera = 'transito' | 'camionetas' | 'terceros';

/**
 * ⭐⭐ `[ICR.Z1.6]` + `[ICR.UI.3/4/5/7]` — **La pantalla del supervisor del conteo total.**
 *
 * Hijo en archivo propio: el detalle del folio lo editan otros frentes y sólo pone
 * `<app-inventory-supervisor-panel [countId]="countId" />` mientras el folio se cuenta.
 *
 * ── Las cinco preguntas (skill `diseno` §0b), por escrito ───────────────────────────────────
 *  1. **Qué ve y en qué orden** (diseño del PM, 2026-12-02): la barra (folio, SU zona, vuelta,
 *     «al día»); el avance en UBICACIONES cerradas por vuelta (no productos: es lo que firma el
 *     acta, ICR.UI.4) con barra apilada y leyenda en texto; «Atiende ahora» (detenidos > 15 min,
 *     cajas sin piezas por caja, cierres vacíos con capturas), UNA acción por aviso; sus personas;
 *     el mapa de anaqueles por estado; la compuerta con sus 5 condiciones y la firma.
 *  2. **Qué no ve**: ni teórico, ni lo contado mientras la vuelta está abierta (G1), ni pesos, ni
 *     un botón que mande el folio a revisión. Lo contado aparece SÓLO en el detalle de un anaquel
 *     con su vuelta cerrada (pedido de Edgar, 2026-12-02).
 *  3. **Accesibilidad**: todo se desglosa (anaquel → su detalle; condición → su lista; producto →
 *     dónde buscarlo y quién NO lo recuenta). Estados con texto, nunca sólo color. Botones de
 *     44 px en táctil (tableta de pie). Se refresca solo cada 30 s y dice «al día · hace N s».
 *  4. **Ligas**: la cola (agente A) da el tablero; la compuerta (este frente) da las condiciones;
 *     «Fijar a mano» usa el resolver del folio con su motivo; el rastro de un producto lo construye
 *     otro frente (`…/items/:id/trail`): aquí NO se pinta todavía (se declara).
 *  5. **¿Le toca?** Sí: es el supervisor de zona (ve sólo la suya) y el capitán (ve todas y firma).
 *
 * Primario = el veredicto de la compuerta y el avance de la vuelta · secundario = «Atiende ahora» y
 * el mapa · terciario = personas, listas y firmas.
 *
 * ── NO MEDIDO, dicho en pantalla ────────────────────────────────────────────────────────────
 * Capturas sin subir (viven en el teléfono), códigos no reconocidos y capturas por hora: el
 * servidor no los publica todavía.
 */
@Component({
  selector: 'app-inventory-supervisor-panel',
  standalone: true,
  imports: [
    DatePipe, FormsModule, ButtonModule, TagModule, SelectModule, MultiSelectModule, InputTextModule, InputNumberModule, DialogModule,
    LoadStateComponent, SidePeekComponent, SegmentedComponent, MetricStripComponent, FreshnessPillComponent, TableModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="sp" aria-label="Supervisión del conteo">
      <!-- (1) La barra -->
      <div class="sp-barra">
        <span class="sp-folio">{{ compuerta()?.folio?.folio || 'Folio' }}</span>
        <span class="sp-zona">
          @if (compuerta()?.alcance?.rol === 'capitan') { Capitán · todas las zonas }
          @else if (compuerta()?.alcance?.zonas; as zs) { Tu zona: {{ rotulosZonas(zs) }} }
          @else { Sin zona asignada }
        </span>
        <span class="sp-vuelta">Vuelta {{ tablero()?.current_pass ?? '—' }}</span>
        <span class="sp-aldia" [class.sp-aldia--vieja]="compuerta()?.frescura?.estado !== 'fresca'" role="status">
          Al día · {{ compuerta()?.leida_en ? (compuerta()!.leida_en | date: 'HH:mm:ss') : 'sin dato' }}
        </span>
        <app-freshness-pill measures="data" [since]="compuerta()?.leida_en ?? null" [staleAfterSec]="60" />
        <button pButton type="button" [text]="true" severity="secondary" size="small" class="sp-btn" (click)="cargar()" [loading]="cargando()" aria-label="Actualizar">
          <span class="p-button-icon pi pi-refresh" aria-hidden="true"></span>
        </button>
      </div>
      @if (compuerta()?.alcance?.aviso; as aviso) { <p class="sp-aviso" role="note">{{ aviso }}</p> }
      @if (compuerta()?.alcance?.rol === 'capitan' && zonas(); as zs) {
        <details class="sp-det">
          <summary>Zonas de los supervisores</summary>
          @if (!zs.medido) { <p class="sp-nomedido">Sin la migración de zonas: cada supervisor ve todo.</p> }
          @for (sup of zs.supervisores; track sup.user_id) {
            <div class="sp-fuera">
              <span class="sp-fuera-t">{{ sup.nombre }}</span>
              <p-multiselect [options]="opcionesZonaMapa()" optionLabel="label" optionValue="value" [ngModel]="sup.zonas"
                             (ngModelChange)="asignarZonas(sup.user_id, $event)" placeholder="Sin zona: ve todo" [attr.aria-label]="'Zonas de ' + sup.nombre" appendTo="body" />
            </div>
          } @empty { <p class="sp-nada">Este folio no tiene supervisores asignados.</p> }
        </details>
      }
      @if (puedeElegirZona()) {
        <app-segmented [options]="opcionesZona()" [value]="zonaElegida()" (valueChange)="zonaElegida.set($event)" ariaLabel="Zona que se muestra" />
      }

      <app-load-state [loading]="cargando() && !compuerta()" [error]="error()" [isEmpty]="false" (retry)="cargar()">
        @if (compuerta(); as c) {
          <!-- (2) Avance en UBICACIONES por vuelta -->
          <div class="sp-avance">
            <app-metric-strip [items]="metricas()" ariaLabel="Avance de la vuelta y de la compuerta" />
            @if (vueltaUnoLista()) {
              <p class="sp-listo" role="status"><i class="pi pi-check-circle" aria-hidden="true"></i> La vuelta 1 terminó: ya pueden comer por turnos.</p>
            }
            <div class="sp-barra-estados" role="img" [attr.aria-label]="leyendaTexto()">
              @for (e of porEstado(); track e.estado) {
                <span class="sp-seg" [class]="'sp-seg sp-e-' + e.estado" [style.flex-grow]="e.n"></span>
              }
            </div>
            <ul class="sp-leyenda">
              @for (e of porEstado(); track e.estado) {
                <li><span class="sp-dot" [class]="'sp-dot sp-e-' + e.estado" aria-hidden="true"></span>{{ textoEstado(e.estado) }}: {{ e.n }}</li>
              }
            </ul>
          </div>

          <!-- (3) Atiende ahora: una acción por aviso -->
          <div class="sp-bloque">
            <h3 class="sp-h">Atiende ahora</h3>
            @if (avisos().length) {
              <ul class="sp-avisos">
                @for (a of avisos(); track a.clave) {
                  <li class="sp-aviso-fila">
                    <span class="sp-aviso-txt"><b>{{ a.titulo }}</b> · {{ a.detalle }}</span>
                    <button pButton type="button" size="small" severity="secondary" class="sp-btn" (click)="a.accion()"><span class="p-button-label">{{ a.boton }}</span></button>
                  </li>
                }
              </ul>
            } @else {
              <p class="sp-nada">Nada pendiente en tu zona.</p>
            }
            <p class="sp-nomedido">Sin medir desde aquí: capturas sin subir y códigos no reconocidos.</p>
          </div>

          <!-- (4) Personas de su zona -->
          <div class="sp-bloque">
            <h3 class="sp-h">Personas</h3>
            @if (personas().length) {
              <p-table [value]="personas()" styleClass="surf-table surf-table--plain" [tableStyle]="{ width: '100%' }">
                <ng-template #header><tr><th>Quién</th><th>Dónde</th><th class="comm-num">Sin capturar</th></tr></ng-template>
                <ng-template #body let-p>
                  <tr>
                    <td>{{ p.quien }}</td>
                    <td><button type="button" class="sp-link" (click)="abrirAnaquel(p.id)">{{ p.codigo }}</button></td>
                    <td class="comm-num">{{ p.minutos === null ? 'sin capturar nada' : p.minutos + ' min' }}</td>
                  </tr>
                </ng-template>
              </p-table>
            } @else {
              <p class="sp-nada">Nadie tiene un anaquel tomado ahora.</p>
            }
            <p class="sp-nomedido">Capturas por hora: sin medir.</p>
          </div>

          <!-- (5) Mapa de anaqueles por zona -->
          <div class="sp-bloque">
            <h3 class="sp-h">Anaqueles</h3>
            @for (z of zonasDelMapa(); track z) {
              <h4 class="sp-h4">{{ rotuloZona(z) }}</h4>
              <ul class="sp-mapa">
                @for (a of anaquelesDeZona(z); track a.codigo) {
                  <li>
                    <button type="button" class="sp-rack" [class]="'sp-rack sp-e-' + a.estado" (click)="abrirAnaquel(a.id)"
                            [attr.aria-label]="a.codigo + ': ' + textoEstado(a.estado)">
                      <span class="sp-rack-cod">{{ a.codigo }}</span>
                      <span class="sp-rack-est">{{ textoEstado(a.estado) }}</span>
                    </button>
                  </li>
                }
              </ul>
            }
          </div>

          <!-- (6) La compuerta -->
          <div class="sp-bloque sp-compuerta">
            <h3 class="sp-h">Compuerta de cobertura</h3>
            <p class="sp-veredicto"><span class="sp-veredicto-cifra">{{ c.veredicto.titular }}</span> {{ c.veredicto.texto }}</p>
            @if (c.frescura.estado !== 'fresca') { <p class="sp-aviso" role="alert">{{ c.frescura.texto }}</p> }
            <ul class="sp-conds">
              @for (k of c.condiciones; track k.clave) {
                <li>
                  <button type="button" class="sp-cond" [class.sp-cond--abierta]="condAbierta() === k.clave" (click)="alternarCond(k.clave)" [attr.aria-expanded]="condAbierta() === k.clave">
                    <span class="sp-cond-n">{{ k.numero }}</span>
                    <span class="sp-cond-nombre">{{ k.nombre }}</span>
                    <span class="sp-cond-cifra">{{ k.cifra.texto }}</span>
                    <p-tag [value]="k.estado_texto" [severity]="k.estado === 'cumplida' ? 'success' : k.estado === 'no_medida' ? 'secondary' : 'warn'" />
                  </button>
                  @if (condAbierta() === k.clave) {
                    <div class="sp-lista">
                      <p class="sp-universo">{{ ayudaCondicion(k) }} {{ k.universo }}</p>
                      @if (k.no_medido.length) { <p class="sp-aviso">{{ k.texto }}</p> }
                      @if (k.clave === 'fuera_de_recorrido') {
                        @for (t of tiposFuera; track t.tipo) {
                          <div class="sp-fuera">
                            <span class="sp-fuera-t">{{ t.rotulo }}</span>
                            <span class="sp-fuera-d">{{ declaracion(t.tipo) || 'Sin declarar' }}</span>
                            <input pInputText class="sp-input" [ngModel]="notaFuera()[t.tipo] || ''" (ngModelChange)="ponerNotaFuera(t.tipo, $event)"
                                   [attr.aria-label]="'Qué hay de ' + t.rotulo" placeholder="Qué hay (o «no hay»)" (keydown.enter)="declarar(t.tipo)" />
                            <button pButton type="button" size="small" class="sp-btn" [disabled]="(notaFuera()[t.tipo] || '').trim().length < 3 || ocupado()" (click)="declarar(t.tipo)"><span class="p-button-label">Declarar</span></button>
                          </div>
                        }
                      } @else if (k.clave === 'muestra_por_zona') {
                        @for (z of zonasVisibles(); track z) {
                          <div class="sp-fuera">
                            <span class="sp-fuera-t">{{ rotuloZona(z) }}</span>
                            <span class="sp-fuera-d">{{ textoMuestra(z) }}</span>
                            <button pButton type="button" size="small" class="sp-btn" (click)="abrirMuestra(z)"><span class="p-button-label">Hacer muestra</span></button>
                          </div>
                        }
                      } @else if (itemsDe(k).length) {
                        <ul class="sp-items">
                          @for (it of itemsDe(k); track it.clave) {
                            <li class="sp-item">
                              <div class="sp-item-txt">
                                <b>{{ it.rotulo }}</b>
                                @if (it.lista === 'falto_en_una_ubicacion') { <span class="sp-chip">Faltó en una ubicación</span> }
                                @else if (it.lista === 'negativo_sin_contar') { <span class="sp-chip">Negativo en Kepler y nadie lo contó</span> }
                                @else if (k.clave === 'pasan_a_cero_recontados') { <span class="sp-chip">Kepler lo tiene y nadie lo contó</span> }
                                @else if (k.clave === 'sobrantes_revisados') { <span class="sp-chip">Contado y Kepler no lo tiene</span> }
                                <span class="sp-item-det">{{ it.detalle }}</span>
                                @if (it.donde_buscar?.length) { <span class="sp-item-det">Buscar en: {{ codigos(it) }}</span> }
                                @if (it.no_debe_recontar?.length) { <span class="sp-item-det">No lo recuenta: {{ it.no_debe_recontar!.join(', ') }}</span> }
                              </div>
                              @if (k.clave === 'ubicaciones_cerradas') {
                                <button pButton type="button" size="small" severity="secondary" class="sp-btn" (click)="abrirAnaquel(it.ubicacion_id ?? null)"><span class="p-button-label">Ver</span></button>
                              } @else if (it.item_id) {
                                <div class="sp-item-acc">
                                  <p-select [options]="recontadores(it)" optionLabel="nombre" optionValue="user_id" [ngModel]="recontador()[it.clave] || null"
                                            (ngModelChange)="ponerRecontador(it.clave, $event)" placeholder="Quién fue" [attr.aria-label]="'Quién recontó ' + it.rotulo" appendTo="body" />
                                  <button pButton type="button" size="small" class="sp-btn" [disabled]="!recontador()[it.clave] || ocupado()" (click)="recontar(k, it, 'encontrado')"><span class="p-button-label">Sí está</span></button>
                                  <button pButton type="button" size="small" severity="secondary" class="sp-btn" [disabled]="!recontador()[it.clave] || ocupado()" (click)="recontar(k, it, 'no_esta')"><span class="p-button-label">No está</span></button>
                                </div>
                              }
                            </li>
                          }
                        </ul>
                        @if (k.faltan.total > itemsDe(k).length) { <p class="sp-nomedido">Se muestran {{ itemsDe(k).length }} de {{ k.faltan.total }}.</p> }
                      } @else {
                        <p class="sp-nada">{{ k.texto }}</p>
                      }
                    </div>
                  }
                </li>
              }
            </ul>
            @if (recuentosVisibles().length) {
              <details class="sp-det">
                <summary>Recuentos registrados: {{ recuentosVisibles().length }}</summary>
                <ul class="sp-items">
                  @for (r of recuentosVisibles(); track r.id) {
                    <li class="sp-item-det">
                      {{ r.producto }} · {{ r.resultado === 'encontrado' ? 'sí está' : 'no está' }}{{ r.ubicacion ? ' en ' + r.ubicacion : ' (toda la tienda)' }}
                      · recontó {{ r.recontado_por }} · {{ r.en | date: 'HH:mm' }}
                      @if (!r.valido) { <b> · no cuenta: lo contó la misma persona</b> }
                    </li>
                  }
                </ul>
              </details>
            }
            <div class="sp-firma">
              @if (c.acta.firmada) {
                <p class="sp-listo"><i class="pi pi-verified" aria-hidden="true"></i>
                  @for (f of c.acta.firmas ?? []; track f.firmado_en) { Acta de la vuelta {{ f.vuelta }} firmada por {{ f.firmado_por }} · {{ f.firmado_en | date: 'dd-MMM HH:mm' }}. }
                </p>
              }
              @if (c.acta.no_medido) { <p class="sp-aviso">{{ c.acta.no_medido }}</p> }
              <button pButton type="button" class="sp-btn sp-btn--primario" [disabled]="!puedeFirmar() || ocupado()" (click)="firmar()">
                <span class="p-button-label">Firmar acta de cobertura</span>
              </button>
              @if (!puedeFirmar()) { <span class="sp-nomedido">Se habilita con las cinco en verde y el dato al día.</span> }
            </div>
          </div>
        }
      </app-load-state>

      @if (mensaje(); as m) { <p class="sp-msg" [class.sp-msg--mal]="m.mal" role="status">{{ m.texto }}</p> }
    </section>

    <!-- Detalle de un anaquel -->
    <app-side-peek [open]="!!anaquel()" (openChange)="!$event && anaquel.set(null)" [title]="anaquel()?.anaquel?.codigo || 'Anaquel'"
                   [subtitle]="anaquel()?.anaquel?.zona ? rotuloZona(anaquel()!.anaquel.zona!) : null">
      @if (anaquel(); as d) {
        @for (v of d.vueltas; track v.vuelta) {
          <div class="sp-peek-v">
            <h4 class="sp-h4">Vuelta {{ v.vuelta }} · {{ textoVuelta(v.estado) }}</h4>
            <dl class="sp-dl">
              @if (v.tiene) { <dt>La tiene</dt><dd>{{ v.tiene }} desde {{ v.tomada_en | date: 'HH:mm' }}</dd> }
              @if (v.cerro) { <dt>La cerró</dt><dd>{{ v.cerro }} · {{ v.cerrada_en | date: 'HH:mm' }}</dd> }
              @if (v.vacio) { <dt>Vacío confirmado</dt><dd>{{ v.vacio.por || 'sin nombre' }} · {{ v.vacio.en | date: 'HH:mm' }}</dd> }
              @if (v.liberada) { <dt>Liberada</dt><dd>{{ v.liberada.en | date: 'HH:mm' }} · {{ v.liberada.motivo || 'sin motivo' }}</dd> }
              <dt>Capturas</dt><dd>{{ v.capturas }}{{ v.ultima_captura ? ' · última ' + (v.ultima_captura | date: 'HH:mm') : '' }}</dd>
              @if (v.pasaron.length) { <dt>Pasaron</dt><dd>{{ v.pasaron.join(', ') }}</dd> }
            </dl>
            @if (v.ciega) { <p class="sp-nomedido">Vuelta abierta: no se muestran cantidades (conteo ciego).</p> }
            <h5 class="sp-h5">Capturados aquí: {{ v.capturados.length }}</h5>
            <ul class="sp-items">
              @for (p of v.capturados; track p.item_id) {
                <li class="sp-item-det">{{ p.producto }} ·
                  @if (p.cantidades) { {{ cantidadesTexto(p.cantidades) }} } @else { en {{ p.unidades.join(', ') }} }
                  · {{ p.por.join(', ') }}</li>
              }
            </ul>
            @if (d.mapa_medido) {
              <h5 class="sp-h5">El mapa los pone aquí y no se han capturado: {{ v.sin_capturar.length }}</h5>
              <ul class="sp-items">
                @for (p of v.sin_capturar; track p.item_id) { <li class="sp-item-det">{{ p.producto }}{{ p.presentacion ? ' · ' + p.presentacion : '' }}</li> }
              </ul>
            } @else { <p class="sp-nomedido">Sin rack: no hay mapa contra qué decir qué falta.</p> }
            @if (v.estado === 'tomada') {
              <div class="sp-firma">
                <input pInputText class="sp-input" [ngModel]="motivoLiberar()" (ngModelChange)="motivoLiberar.set($event)" placeholder="Por qué se libera" aria-label="Por qué se libera" />
                <button pButton type="button" size="small" severity="secondary" class="sp-btn" [disabled]="motivoLiberar().trim().length < 4 || ocupado()" (click)="liberar(d, v.vuelta)"><span class="p-button-label">Liberar anaquel</span></button>
              </div>
            }
          </div>
        }
        @if (!d.vueltas.length) { <p class="sp-nada">Este anaquel todavía no entra a la cola: nadie lo ha tomado.</p> }
      }
    </app-side-peek>

    <!-- Muestra por zona -->
    <p-dialog [visible]="!!muestra()" (visibleChange)="!$event && muestra.set(null)" [modal]="true" [header]="'Muestra · ' + (muestra() ? rotuloZona(muestra()!.zona) : '')" [style]="{ width: '40rem' }">
      @if (muestra(); as m) {
        <p class="sp-universo">Ve al anaquel y contesta lo que ves. Falla con más de {{ m.max_fallas }} diferencias: la zona se recuenta entera, por otro equipo.</p>
        @if (m.ronda_anterior_fallo) { <p class="sp-aviso">La muestra anterior falló. Ésta es la ronda {{ m.ronda }}.</p> }
        @if (m.nota) { <p class="sp-nomedido">{{ m.nota }}</p> }
        <ul class="sp-items">
          @for (r of m.renglones; track r.direccion + r.item_id + r.ubicacion_id) {
            <li class="sp-item">
              <div class="sp-item-txt"><b>{{ r.ubicacion }}</b> · {{ r.producto }}<span class="sp-item-det">¿Está en el anaquel?</span></div>
              <div class="sp-item-acc">
                <button pButton type="button" size="small" class="sp-btn" [outlined]="respuesta(r) !== true" (click)="responder(r, true)"><span class="p-button-label">Sí</span></button>
                <button pButton type="button" size="small" class="sp-btn" [outlined]="respuesta(r) !== false" (click)="responder(r, false)"><span class="p-button-label">No</span></button>
              </div>
            </li>
          }
        </ul>
        <p class="sp-universo">Contestadas {{ contestadas() }} de {{ m.renglones.length }}.</p>
      }
      <ng-template #footer>
        <button pButton type="button" class="sp-btn" [disabled]="!contestadas() || ocupado()" (click)="guardarMuestra()"><span class="p-button-label">Guardar muestra</span></button>
      </ng-template>
    </p-dialog>

    <!-- Fijar a mano: cajas sin piezas por caja -->
    <p-dialog [visible]="fijarAbierto()" (visibleChange)="fijarAbierto.set($event)" [modal]="true" header="Fijar a mano" [style]="{ width: '36rem' }">
      <p class="sp-universo">Contados en caja o paquete sin piezas por caja. Escribe cuántas piezas son y por qué.</p>
      <ul class="sp-items">
        @for (r of sinEquivalencia(); track r.id) {
          <li class="sp-item">
            <div class="sp-item-txt"><b>{{ r.product_name || r.sku }}</b><span class="sp-item-det">Se contó en {{ r.count_2_unit || r.count_1_unit || 'unidad sin dato' }}</span></div>
            <div class="sp-item-acc">
              <p-inputnumber [ngModel]="fijarPiezas()[r.id] ?? null" (ngModelChange)="ponerPiezas(r.id, $event)" [min]="0" inputmode="decimal" placeholder="Piezas" [attr.aria-label]="'Piezas de ' + (r.product_name || r.sku)" />
              <button pButton type="button" size="small" class="sp-btn" [disabled]="fijarPiezas()[r.id] == null || !motivoFijar() || ocupado()" (click)="fijar(r)"><span class="p-button-label">Fijar</span></button>
            </div>
          </li>
        }
      </ul>
      <p-select [options]="motivos()" optionLabel="label" optionValue="code" [ngModel]="motivoFijar()" (ngModelChange)="motivoFijar.set($event)" placeholder="Motivo" aria-label="Motivo" appendTo="body" />
    </p-dialog>
  `,
  styles: [`
    :host { display: block; }
    .sp { display: flex; flex-direction: column; gap: var(--sp-4); margin-bottom: var(--sp-4); }
    .sp-barra { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3); font-size: var(--fs-body); }
    .sp-folio { font-weight: var(--fw-bold); color: var(--fg-1); }
    .sp-zona, .sp-vuelta { color: var(--fg-2); }
    .sp-aldia { margin-left: auto; color: var(--fg-2); font-size: var(--fs-sm); font-variant-numeric: tabular-nums; }
    .sp-aldia--vieja { color: var(--bad-fg); font-weight: var(--fw-bold); }
    .sp-aviso { margin: 0; color: var(--warn-fg); font-size: var(--fs-sm); }
    .sp-avance { display: flex; flex-direction: column; gap: var(--sp-2); }
    .sp-avance-v { display: flex; align-items: baseline; gap: var(--sp-2); }
    .sp-avance-cifra { font-size: var(--fs-h2); font-weight: var(--fw-black); color: var(--fg-1); font-variant-numeric: tabular-nums; }
    .sp-avance-txt { color: var(--fg-2); }
    .sp-listo { margin: 0; color: var(--ok-fg); font-weight: var(--fw-bold); }
    .sp-barra-estados { display: flex; height: var(--sp-3); border-radius: var(--r-pill); overflow: hidden; border: 1px solid var(--border-color); }
    .sp-seg { min-width: 2px; }
    .sp-leyenda { display: flex; flex-wrap: wrap; gap: var(--sp-3); margin: 0; padding: 0; list-style: none; font-size: var(--fs-sm); color: var(--fg-2); }
    .sp-dot { display: inline-block; width: var(--sp-3); height: var(--sp-3); border-radius: var(--r-sm); margin-right: var(--sp-1); vertical-align: middle; border: 1px solid var(--border-color); }
    .sp-e-sin_empezar { background: var(--surface-2); }
    .sp-e-v1_en_curso, .sp-e-v2_en_curso { background: var(--info-soft-bg); }
    .sp-e-v1_cerrada { background: var(--ok-soft-bg); }
    .sp-e-v2_cerrada { background: var(--ok); }
    .sp-e-vacio_confirmado { background: var(--surface-200); }
    .sp-e-detenido { background: var(--bad-soft-bg); }
    .sp-bloque { display: flex; flex-direction: column; gap: var(--sp-2); }
    .sp-h { margin: 0; font-size: var(--fs-lg); font-weight: var(--fw-bold); color: var(--fg-1); }
    .sp-h4 { margin: var(--sp-2) 0 0; font-size: var(--fs-body); font-weight: var(--fw-bold); color: var(--fg-1); }
    .sp-h5 { margin: var(--sp-2) 0 0; font-size: var(--fs-sm); font-weight: var(--fw-bold); color: var(--fg-2); }
    .sp-avisos, .sp-items, .sp-conds, .sp-mapa { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-2); }
    .sp-aviso-fila, .sp-item { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-3); padding: var(--sp-2) 0; border-bottom: 1px solid var(--border-color); }
    .sp-item-txt { display: flex; flex-direction: column; gap: var(--sp-1); min-width: 0; }
    .sp-item-det, .sp-universo { font-size: var(--fs-sm); color: var(--fg-2); margin: 0; }
    .sp-item-acc { display: flex; flex-wrap: wrap; gap: var(--sp-2); align-items: center; }
    .sp-chip { font-size: var(--fs-xs); color: var(--fg-2); }
    .sp-nada { margin: 0; color: var(--fg-2); }
    .sp-nomedido { margin: 0; font-size: var(--fs-xs); color: var(--fg-3); }
    .sp-tabla { width: 100%; border-collapse: collapse; font-size: var(--fs-sm); }
    .sp-tabla th, .sp-tabla td { text-align: left; padding: var(--sp-2); border-bottom: 1px solid var(--border-color); }
    .sp-tabla .comm-num { text-align: right; font-variant-numeric: tabular-nums; }
    .sp-link { background: none; border: 0; padding: 0; color: var(--action); cursor: pointer; font: inherit; text-decoration: underline; }
    .sp-mapa { flex-direction: row; flex-wrap: wrap; }
    .sp-rack { display: flex; flex-direction: column; align-items: flex-start; min-width: 6.5rem; min-height: 44px; padding: var(--sp-2); border: 1px solid var(--border-color); border-radius: var(--r-md); color: var(--fg-1); cursor: pointer; font: inherit; }
    .sp-rack:focus-visible, .sp-cond:focus-visible, .sp-link:focus-visible { outline: 2px solid var(--action-ring); outline-offset: 2px; }
    .sp-rack-cod { font-weight: var(--fw-bold); }
    .sp-rack-est { font-size: var(--fs-xs); }
    .sp-veredicto { margin: 0; font-size: var(--fs-lg); color: var(--fg-1); }
    .sp-veredicto-cifra { font-weight: var(--fw-black); font-size: var(--fs-h2); margin-right: var(--sp-2); font-variant-numeric: tabular-nums; }
    .sp-cond { width: 100%; display: grid; grid-template-columns: 2rem 1fr auto auto; align-items: center; gap: var(--sp-3); min-height: 44px; padding: var(--sp-2); background: none; border: 1px solid var(--border-color); border-radius: var(--r-md); color: var(--fg-1); cursor: pointer; font: inherit; text-align: left; }
    .sp-cond--abierta { background: var(--overlay-selected); }
    .sp-cond-n { font-weight: var(--fw-black); }
    .sp-cond-cifra { font-variant-numeric: tabular-nums; color: var(--fg-2); }
    .sp-lista { padding: var(--sp-2) var(--sp-3); display: flex; flex-direction: column; gap: var(--sp-2); }
    .sp-fuera { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2); }
    .sp-fuera-t { font-weight: var(--fw-bold); min-width: 10rem; }
    .sp-fuera-d { color: var(--fg-2); font-size: var(--fs-sm); flex: 1 1 12rem; }
    .sp-input { min-width: 12rem; }
    .sp-firma { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3); margin-top: var(--sp-2); }
    .sp-btn { min-height: 44px; }
    .sp-det summary { cursor: pointer; font-size: var(--fs-sm); color: var(--fg-2); min-height: 44px; display: flex; align-items: center; }
    .sp-peek-v { display: flex; flex-direction: column; gap: var(--sp-2); padding-bottom: var(--sp-4); border-bottom: 1px solid var(--border-color); }
    .sp-dl { display: grid; grid-template-columns: auto 1fr; gap: var(--sp-1) var(--sp-3); margin: 0; font-size: var(--fs-sm); }
    .sp-dl dt { color: var(--fg-2); }
    .sp-dl dd { margin: 0; color: var(--fg-1); }
    .sp-msg { margin: 0; font-size: var(--fs-sm); color: var(--ok-fg); }
    .sp-msg--mal { color: var(--bad-fg); }
    @media (forced-colors: active) { .sp-seg, .sp-dot { forced-color-adjust: none; } }
  `],
})
export class InventorySupervisorPanelComponent implements OnInit {
  readonly countId = input.required<string>();

  private readonly api = inject(InventoryGateApi);
  private readonly svc = inject(ComercialService);
  private readonly destroyRef = inject(DestroyRef);

  readonly compuerta = signal<CompuertaDelFolio | null>(null);
  readonly tablero = signal<InventoryRackBoard | null>(null);
  readonly sinEquivalencia = signal<RenglonSinEquivalencia[]>([]);
  readonly gente = signal<PersonaDelFolio[]>([]);
  readonly motivos = signal<{ code: string; label: string }[]>([]);
  /** Las zonas de los supervisores (sólo el capitán las reparte). */
  readonly zonas = signal<ZonasDelFolio | null>(null);
  readonly opcionesZonaMapa = computed<SegOption[]>(() => (this.zonas()?.zonas_del_mapa ?? []).map((z) => ({ label: ROTULO_ZONA(z), value: z })));
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  readonly ocupado = signal(false);
  readonly mensaje = signal<{ texto: string; mal: boolean } | null>(null);
  readonly ahora = signal(Date.now());

  readonly zonaElegida = signal<string>('todas');
  readonly condAbierta = signal<string | null>(null);
  readonly anaquel = signal<DetalleDeAnaquel | null>(null);
  readonly motivoLiberar = signal('');
  readonly muestra = signal<MuestraPropuesta | null>(null);
  readonly respuestas = signal<Record<string, boolean>>({});
  readonly notaFuera = signal<Partial<Record<Fuera, string>>>({});
  readonly recontador = signal<Record<string, string>>({});
  readonly fijarAbierto = signal(false);
  readonly fijarPiezas = signal<Record<string, number | null>>({});
  readonly motivoFijar = signal<string | null>(null);

  readonly tiposFuera: { tipo: Fuera; rotulo: string }[] = [
    { tipo: 'transito', rotulo: 'Tránsito' },
    { tipo: 'camionetas', rotulo: 'Camionetas de ruta' },
    { tipo: 'terceros', rotulo: 'Mercancía de terceros' },
  ];

  /** Las zonas que ve: las suyas (supervisor con zona) o la elegida (capitán / sin zona). */
  readonly zonasVisibles = computed<string[]>(() => {
    const c = this.compuerta();
    const todas = [...new Set((c?.mapa ?? []).map((m) => m.zona))].sort();
    const suyas = c?.alcance?.zonas;
    if (suyas) return suyas;
    const z = this.zonaElegida();
    return z === 'todas' ? todas : [z];
  });
  readonly puedeElegirZona = computed(() => {
    const c = this.compuerta();
    return !!c && !c.alcance?.zonas && new Set(c.mapa.map((m) => m.zona)).size > 1;
  });
  readonly opcionesZona = computed<SegOption[]>(() => {
    const zs = [...new Set((this.compuerta()?.mapa ?? []).map((m) => m.zona))].sort();
    return [{ label: 'Todas', value: 'todas' }, ...zs.map((z) => ({ label: ROTULO_ZONA(z), value: z }))];
  });

  private readonly cola = computed<FilaDeCola[]>(() => (this.tablero()?.racks ?? []) as FilaDeCola[]);
  readonly anaqueles = computed<AnaquelDelMapa[]>(() => {
    const zs = this.zonasVisibles();
    return anaquelesDelMapa(this.compuerta()?.mapa ?? [], this.cola()).filter((a) => zs.includes(a.zona) || (a.id === null && this.zonaElegida() === 'todas' && !this.compuerta()?.alcance?.zonas));
  });
  readonly zonasDelMapa = computed(() => [...new Set(this.anaqueles().map((a) => a.zona))].sort());
  readonly avance = computed(() => {
    const ids = new Set(this.anaqueles().map((a) => a.id));
    return avancePorVuelta(this.cola(), ids, this.anaqueles().length);
  });
  /** Lo primario: ubicaciones cerradas por vuelta (la cifra que firma el acta) y la compuerta. */
  readonly metricas = computed<MetricStripItem[]>(() => {
    const out: MetricStripItem[] = [];
    for (const v of this.avance()) {
      if (v.vuelta === 2 && v.de === 0) continue;
      out.push({ label: `Ubicaciones cerradas · vuelta ${v.vuelta}`, value: `${v.cerradas} de ${v.de}`, format: 'text', tone: v.de > 0 && v.cerradas === v.de ? 'ok' : 'default' });
    }
    const c = this.compuerta();
    if (c) out.push({ label: 'Compuerta', value: c.veredicto.titular, format: 'text', tone: c.puede_aplicar_cero ? 'ok' : 'warn' });
    return out;
  });
  readonly vueltaUnoLista = computed(() => vueltaUnoTermino(this.anaqueles(), this.cola()));
  readonly porEstado = computed(() => conteoPorEstado(this.anaqueles()));
  readonly leyendaTexto = computed(() => this.porEstado().map((e) => `${TEXTO_ESTADO[e.estado]}: ${e.n}`).join(', '));
  readonly personas = computed(() =>
    this.anaqueles()
      .filter((a) => a.quien)
      .map((a) => ({ quien: a.quien as string, id: a.id, codigo: a.codigo, minutos: a.minutos_sin_capturar }))
      .sort((x, y) => (y.minutos ?? 9999) - (x.minutos ?? 9999)),
  );
  readonly recuentosVisibles = computed(() => this.compuerta()?.recuentos ?? []);
  readonly hace = computed(() => haceCuanto(this.compuerta()?.leida_en ?? null, this.ahora()));
  readonly puedeFirmar = computed(() => {
    const c = this.compuerta();
    return !!c && c.puede_aplicar_cero && c.frescura.estado === 'fresca' && this.ahora() - Date.parse(c.leida_en ?? '') < 60_000;
  });
  readonly contestadas = computed(() => Object.keys(this.respuestas()).length);

  /** «Atiende ahora»: un aviso por cosa, con UNA acción; desaparece cuando se resuelve. */
  readonly avisos = computed(() => {
    const out: { clave: string; titulo: string; detalle: string; boton: string; accion: () => void }[] = [];
    for (const a of this.anaqueles()) {
      if (a.estado === 'detenido')
        out.push({ clave: `det:${a.codigo}`, titulo: a.codigo, detalle: `${a.quien ?? 'alguien'} · ${a.minutos_sin_capturar ?? '—'} min sin capturar`, boton: 'Ver', accion: () => this.abrirAnaquel(a.id) });
    }
    const c1 = this.compuerta()?.condiciones.find((k) => k.clave === 'ubicaciones_cerradas');
    for (const it of c1?.faltan.items ?? []) {
      if (it.estado === 'contradiccion' && enMisZonas(it.zonas, this.zonasVisibles()))
        out.push({ clave: `con:${it.clave}`, titulo: it.rotulo, detalle: 'se cerró vacío y tiene capturas', boton: 'Ver', accion: () => this.abrirAnaquel(it.ubicacion_id ?? null) });
    }
    const n = this.sinEquivalencia().length;
    if (n) out.push({ clave: 'sineq', titulo: `${n} ${n === 1 ? 'producto' : 'productos'} en caja sin piezas por caja`, detalle: 'no se pueden comparar', boton: 'Fijar', accion: () => this.fijarAbierto.set(true) });
    return out;
  });

  ngOnInit(): void {
    this.cargar();
    this.api.reasons().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: (r) => this.motivos.set(r ?? []), error: () => this.motivos.set([]) });
    this.api.people(this.countId()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: (p) => this.gente.set(p ?? []), error: () => this.gente.set([]) });
    interval(30_000).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.cargar());
    interval(5_000).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.ahora.set(Date.now()));
  }

  cargar(): void {
    const id = this.countId();
    this.cargando.set(true);
    this.api.gate(id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (c) => {
        this.compuerta.set(c);
        this.error.set(null);
        this.cargando.set(false);
        if (c.alcance?.rol === 'capitan' && !this.zonas()) this.cargarZonas();
      },
      error: (e: HttpErrorResponse) => { this.error.set(this.textoError(e)); this.cargando.set(false); },
    });
    this.svc.rackBoard(id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: (t) => this.tablero.set(t), error: () => this.tablero.set(null) });
    this.api.sinEquivalencia(id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => this.sinEquivalencia.set((r ?? []).filter((x) => x.sin_equivalencia_pendiente !== false)),
      error: () => this.sinEquivalencia.set([]),
    });
  }

  // ── Textos ──────────────────────────────────────────────────────────────────────────────
  textoEstado(e: EstadoAnaquel): string { return TEXTO_ESTADO[e]; }
  rotuloZona(z: string): string { return ROTULO_ZONA(z); }
  rotulosZonas(zs: readonly string[]): string { return zs.map(ROTULO_ZONA).join(', '); }
  anaquelesDeZona(z: string): AnaquelDelMapa[] { return this.anaqueles().filter((a) => a.zona === z); }
  codigos(it: PendienteDeCompuerta): string { return (it.donde_buscar ?? []).map((d) => d.codigo).join(', '); }
  cantidadesTexto(cs: { cantidad: number; unidad: string }[]): string { return cs.map((c) => `${Number(c.cantidad).toLocaleString('es-MX')} ${c.unidad}`).join(' + '); }
  textoVuelta(e: string): string {
    return e === 'tomada' ? 'en curso' : e === 'cerrada' ? 'cerrada' : e === 'vacio_confirmado' ? 'vacío confirmado' : e === 'libre' ? 'sin tomar' : 'sin fila en la cola';
  }
  ayudaCondicion(k: CondicionDeCompuerta): string {
    if (k.clave === 'pasan_a_cero_recontados') return 'Kepler tiene existencia y nadie lo contó: otra persona lo busca antes del cero.';
    if (k.clave === 'sobrantes_revisados') return 'Se contó y Kepler no lo tiene (cero o negativo): otra persona lo verifica.';
    return '';
  }
  declaracion(t: Fuera): string | null {
    const d = this.compuerta()?.fuera_de_recorrido.find((x) => x.tipo === t);
    return d ? `${d.nota} · ${d.declarado_por}` : null;
  }
  textoMuestra(z: string): string {
    const m = this.compuerta()?.muestras.find((x) => x.zona === z);
    if (!m) return 'Sin muestra';
    const r = m.resultado === 'aprobada' ? 'aprobada' : m.resultado === 'fallo' ? 'falló: recontar la zona' : 'en curso';
    return `Ronda ${m.ronda} · ${m.revisadas} de ${m.de} · ${m.fallas} diferencias · ${r}`;
  }
  /** Las listas, sólo con lo de las zonas que ve la persona. */
  itemsDe(k: CondicionDeCompuerta): PendienteDeCompuerta[] {
    const zs = this.zonasVisibles();
    return k.faltan.items.filter((it) => enMisZonas(it.zonas, zs));
  }
  /** Quien puede recontar: gente del folio que NO contó ese producto. */
  recontadores(it: PendienteDeCompuerta): { user_id: string; nombre: string }[] {
    const no = new Set(it.no_debe_recontar ?? []);
    return this.gente()
      .map((p) => ({ user_id: p.user_id, nombre: p.nombre || p.username || p.user_id }))
      .filter((p, i, a) => !no.has(p.nombre) && a.findIndex((x) => x.user_id === p.user_id) === i);
  }

  // ── Acciones ────────────────────────────────────────────────────────────────────────────
  alternarCond(clave: string): void { this.condAbierta.set(this.condAbierta() === clave ? null : clave); }
  ponerNotaFuera(t: Fuera, v: string): void { this.notaFuera.set({ ...this.notaFuera(), [t]: v }); }
  ponerRecontador(clave: string, v: string): void { this.recontador.set({ ...this.recontador(), [clave]: v }); }
  ponerPiezas(id: string, v: number | null): void { this.fijarPiezas.set({ ...this.fijarPiezas(), [id]: v }); }

  abrirAnaquel(id: string | null): void {
    this.motivoLiberar.set('');
    this.api.rack(this.countId(), id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => this.anaquel.set(d),
      error: (e: HttpErrorResponse) => this.avisar(this.textoError(e), true),
    });
  }

  liberar(d: DetalleDeAnaquel, vuelta: number): void {
    this.correr(this.api.release(this.countId(), d.anaquel.id, vuelta, this.motivoLiberar().trim()), `${d.anaquel.codigo} liberado: vuelve a la cola.`, () => {
      this.anaquel.set(null);
    });
  }

  recontar(k: CondicionDeCompuerta, it: PendienteDeCompuerta, resultado: 'encontrado' | 'no_esta'): void {
    const lista = k.clave === 'sobrantes_revisados' ? 'sobrante' : (it.lista ?? 'pasan_a_cero');
    const ubic = it.lista === 'falto_en_una_ubicacion' ? (it.ubicacion_id ?? null) : null;
    this.correr(
      this.api.recount(this.countId(), { item_id: it.item_id as string, ubicacion_id: ubic, lista, resultado, recontado_por: this.recontador()[it.clave] }),
      resultado === 'encontrado' ? `${it.rotulo}: sí está. Que se capture en el conteo.` : `${it.rotulo}: no está.`,
    );
  }

  declarar(t: Fuera): void {
    const nota = (this.notaFuera()[t] ?? '').trim();
    if (nota.length < 3) return;
    this.correr(this.api.outOfRoute(this.countId(), { tipo: t, nota }), 'Declarado.', () => this.ponerNotaFuera(t, ''));
  }

  abrirMuestra(z: string): void {
    this.respuestas.set({});
    this.api.sample(this.countId(), z).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (m) => {
        const r: Record<string, boolean> = {};
        for (const x of m.renglones) if (x.en_anaquel !== null) r[this.llave(x)] = x.en_anaquel;
        this.respuestas.set(r);
        this.muestra.set(m);
      },
      error: (e: HttpErrorResponse) => this.avisar(this.textoError(e), true),
    });
  }
  private llave(r: { direccion: string; item_id: string; ubicacion_id: string }): string { return `${r.direccion}|${r.item_id}|${r.ubicacion_id}`; }
  respuesta(r: { direccion: string; item_id: string; ubicacion_id: string }): boolean | null { return this.respuestas()[this.llave(r)] ?? null; }
  responder(r: { direccion: string; item_id: string; ubicacion_id: string }, v: boolean): void { this.respuestas.set({ ...this.respuestas(), [this.llave(r)]: v }); }

  guardarMuestra(): void {
    const m = this.muestra();
    if (!m) return;
    const renglones = m.renglones
      .filter((x) => this.respuesta(x) !== null)
      .map((x) => ({ direccion: x.direccion, elegido: x.elegido, ubicacion_id: x.ubicacion_id, item_id: x.item_id, en_anaquel: this.respuesta(x) as boolean }));
    this.ocupado.set(true);
    this.api.saveSample(this.countId(), { zona: m.zona, ronda: m.ronda, renglones }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.ocupado.set(false);
        this.avisar(r.ronda_anterior_fallo && r.ronda > m.ronda ? 'La muestra falló: recuenten la zona entera con otro equipo y vuelvan a muestrear.' : `Muestra guardada: ${r.revisadas} de ${r.de}.`, r.ronda > m.ronda);
        this.muestra.set(null);
        this.cargar();
      },
      error: (e: HttpErrorResponse) => { this.ocupado.set(false); this.avisar(this.textoError(e), true); },
    });
  }

  fijar(r: RenglonSinEquivalencia): void {
    const q = this.fijarPiezas()[r.id];
    const motivo = this.motivoFijar();
    if (q == null || !motivo) return;
    this.correr(this.api.fijar(this.countId(), r.id, { final_qty: Number(q), reason_code: motivo, notes: 'Fijado a mano: contado en caja sin piezas por caja' }), 'Fijado.');
  }

  cargarZonas(): void {
    this.api.zones(this.countId()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: (z) => this.zonas.set(z), error: () => this.zonas.set(null) });
  }

  asignarZonas(userId: string, zonas: string[] | null): void {
    this.correr(this.api.setZones(this.countId(), userId, zonas ?? []), 'Zonas asignadas.', () => this.cargarZonas());
  }

  firmar(): void {
    if (!this.puedeFirmar()) return;
    this.correr(this.api.sign(this.countId()), 'Acta de cobertura firmada.');
  }

  /** Una escritura: botón apagado en el primer clic, mensaje corto y recarga. */
  private correr<T>(obs: Observable<T>, ok: string, despues?: () => void): void {
    if (this.ocupado()) return;
    this.ocupado.set(true);
    obs.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => { this.ocupado.set(false); this.avisar(ok, false); despues?.(); this.cargar(); },
      error: (e: HttpErrorResponse) => { this.ocupado.set(false); this.avisar(this.textoError(e), true); this.cargar(); },
    });
  }

  private avisar(texto: string, mal: boolean): void { this.mensaje.set({ texto, mal }); }

  private textoError(e: HttpErrorResponse): string {
    const b = e?.error as { message?: string | string[] } | null;
    const m = Array.isArray(b?.message) ? b?.message.join(' ') : b?.message;
    return m || (e?.status === 0 ? 'Sin conexión con el servidor.' : 'No se pudo completar.');
  }
}
