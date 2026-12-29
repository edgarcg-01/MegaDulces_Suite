import { ChangeDetectionStrategy, ChangeDetectorRef, Component, Injector, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { TextareaModule } from 'primeng/textarea';
import { DatePickerModule } from 'primeng/datepicker';
import { AutoCompleteModule, AutoCompleteCompleteEvent, AutoCompleteSelectEvent } from 'primeng/autocomplete';
import { RadioButtonModule } from 'primeng/radiobutton';
import { ToastModule } from 'primeng/toast';
import { ConfirmationService, MessageService } from 'primeng/api';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { CheckboxModule } from 'primeng/checkbox';

import { SegmentedComponent, SegOption } from '../../../shared/components/segmented/segmented.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { MetricStripComponent, MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { MktClasificacionCamposComponent } from '../components/mkt-clasificacion-campos.component';
import { MktRenglonDelPlanComponent } from '../components/mkt-renglon-del-plan.component';
import {
  armarClasificacion,
  clasificacionDe,
  clasificacionVacia,
  elegirActividad,
  elegirOrigen,
  faltantesClasificacion,
  type FormaClasificacion,
} from '../mkt-clasificacion';
import { etiquetaDeRenglon, faltaDelRenglon, pideMotivoDeLiga, renglonParaMandar, type EstadoDelRenglon } from '../mkt-liga-plan';
import { PlanesProveedorService } from '../planes-proveedor.service';
import { motivoDelPlan } from '../mkt-planes';
import {
  PromoAgreementsService,
  ArchivoExpediente,
  CatalogosMkt,
  ProveedorOpcion,
  PresupuestoTipo,
  RecursoTipo,
} from '../promo-agreements.service';
import {
  ACEPTA_ARCHIVOS,
  ETIQUETA_PRESUPUESTO,
  ETIQUETA_RECURSO,
  MAX_ARCHIVO_BYTES,
  DESGLOSE,
  SUCURSALES_FORMATO,
  armarAlta,
  canalesDe,
  cargoComun,
  faltantesPorBanda,
  formaDe,
  formaVacia,
  llavesMarcadas,
  motivoDelError,
  tamano,
  totalCanales,
  type Cargo,
  type FormaAlta,
} from '../mkt-acuerdos-ciclo';
import { esDia } from '../mkt-calendario';

/** Un renglón de «Canales de venta participantes y distribución de cajas». */
interface FilaCanal {
  /** Código de sucursal, o `mayoreo` / `ruta` / `preventa`. */
  key: string;
  label: string;
  tipo: 'sucursal' | 'desglose' | 'vecinal';
  /** Primer renglón de los canales que no son sucursal: lleva una raya más gruesa arriba. */
  separa?: boolean;
}

/**
 * `[MKT.41]` — **Nueva promoción con proveedor.** Ruta `/mkt/acuerdos/nueva`
 * (`?borrador=<id>` continúa uno guardado).
 *
 * ── Cómo se ve (maqueta `docs/maquetas/MKT41-alta-promocion-pulido.html`, visto bueno del dev
 *    de MKT el 2026-11-24) ────────────────────────────────────────────────────────────────────
 * - **Una hoja con bandas, en el orden del formato MKTN001**: 1 datos de la negociación ·
 *   2 canales y distribución de cajas (las 11 casillas del papel, cada una con sus cajas y su
 *   «con / sin cargo») · 3 mecánica · 4 presupuesto · 5 recurso y conceptos.
 * - **A la derecha, fija**: la evidencia del proveedor (P1), lo que falta para autorizar (con la
 *   banda donde se arregla) y los botones. En pantallas angostas va ANTES de la hoja.
 * - Lo que NO se pide aquí, a propósito (anexo §2): el folio impreso (sale `MKT-NNNN`, D1), los
 *   códigos de promoción (se anotan en el expediente, D5) y las firmas (las sustituye la evidencia).
 *
 * ── Quién decide ──────────────────────────────────────────────────────────────────────────────
 * Sin evidencia **no se autoriza**: lo decide el servidor (409 `sin_aprobacion`); aquí el botón
 * sólo se apaga y dice por qué.
 *
 * ── Qué pasa si algo falla a la mitad ─────────────────────────────────────────────────────────
 * Se guarda el borrador ANTES de subir archivos (el archivo cuelga del acuerdo). Si una subida
 * falla, el borrador ya existe: la pantalla se queda con su id y el siguiente «Guardar» lo
 * EDITA, no crea otro (no se duplican promociones). Los archivos que no subieron siguen en la
 * lista, marcados, para reintentar.
 */
@Component({
  selector: 'app-mkt-acuerdo-alta',
  standalone: true,
  imports: [
    CommonModule, FormsModule, RouterLink, ButtonModule, InputTextModule, TextareaModule, DatePickerModule,
    AutoCompleteModule, RadioButtonModule, ToastModule, ConfirmDialogModule, CheckboxModule, SegmentedComponent, LoadStateComponent, MetricStripComponent, FreshnessPillComponent,
    MktClasificacionCamposComponent, MktRenglonDelPlanComponent,
  ],
  providers: [MessageService, ConfirmationService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="surf-page in">
      <p-toast></p-toast>
      <p-confirmdialog />
      <nav class="al-migas" aria-label="Ruta">
        <a routerLink="/mkt/acuerdos">Acuerdos con proveedor</a>
        <span aria-hidden="true">/</span>
        <span>{{ borradorId() ? 'Borrador' : 'Nueva promoción' }}</span>
      </nav>

      <header class="surf-page-head">
        <div class="surf-page-head-text">
          <h1>{{ borradorId() ? 'Continuar borrador' : 'Nueva promoción' }}</h1>
          <p class="surf-page-sub">Formato MKTN001 · queda como borrador; el folio <strong>MKT-NNNN</strong> sale al autorizar.</p>
        </div>
        @if (borradorId()) {
          <app-freshness-pill measures="fetch" [since]="guardadoAt()" label="Borrador" [staleAfterSec]="1800" />
        }
      </header>

      <app-metric-strip [items]="resumen()" />

      <app-load-state [loading]="cargando()" [error]="errorCarga()" (retry)="cargarBorrador()">
      <form class="al-marco" (submit)="$event.preventDefault()">

        <div class="al-hoja">
          <!-- 1 · Datos de la negociación -->
          <section aria-labelledby="b1">
            <div class="al-banda"><span class="al-bn">1</span><h2 id="b1">Datos de la negociación</h2></div>
            <div class="al-cuerpo">
              <div class="al-rej4">
                <div class="al-campo">
                  <label for="al-neg">Fecha de negociación</label>
                  <p-datepicker [fluid]="true" inputId="al-neg" name="neg" [(ngModel)]="fechas.neg" (ngModelChange)="f.fecha_negociacion = deFecha($event)" placeholder="dd/mm/aaaa"
                                dateFormat="dd/mm/yy" appendTo="body" />
                </div>
                <div class="al-campo al-s2">
                  <label for="al-prov">Proveedor / marca</label>
                  <p-autocomplete [fluid]="true" inputId="al-prov" [(ngModel)]="proveedorModelo" name="proveedor" [suggestions]="sugerencias()"
                                  (completeMethod)="buscar($event)" (onSelect)="elegirProveedor($event)" (ngModelChange)="teclearProveedor($event)"
                                  optionLabel="name" [delay]="250" [minQueryLength]="2" [forceSelection]="false" appendTo="body"
                                  placeholder="Escribe la marca o el proveedor">
                    <ng-template let-p #item>
                      <span>{{ p.name }}</span> @if (p.code) { <code class="al-code">{{ p.code }}</code> }
                    </ng-template>
                  </p-autocomplete>
                  <small class="al-ayuda">
                    @if (errorProveedores()) { <span class="al-err">{{ errorProveedores() }}</span> }
                    @else if (f.supplier_id) { Del catálogo. }
                    @else if (f.proveedor.trim()) { Escrito a mano: no está ligado al catálogo. }
                    @else { Del catálogo; si es una marca que no está, escríbela a mano. }
                  </small>
                </div>
                <div class="al-campo">
                  <label for="al-agente">Agente de ventas <span class="al-opc">opcional</span></label>
                  <input pInputText id="al-agente" name="agente" [(ngModel)]="f.agente_ventas" maxlength="120" />
                </div>
                <div class="al-campo">
                  <label for="al-periodo">Periodo <span class="al-opc">opcional</span></label>
                  <input pInputText id="al-periodo" name="periodo" inputmode="numeric" [(ngModel)]="f.periodo" maxlength="3" />
                </div>
                <div class="al-campo">
                  <label for="al-desde">Del</label>
                  <p-datepicker [fluid]="true" inputId="al-desde" name="desde" [(ngModel)]="fechas.desde" (ngModelChange)="f.vigencia_desde = deFecha($event)" placeholder="dd/mm/aaaa"
                                dateFormat="dd/mm/yy" appendTo="body" />
                </div>
                <div class="al-campo">
                  <label for="al-hasta">Al</label>
                  <p-datepicker [fluid]="true" inputId="al-hasta" name="hasta" [(ngModel)]="fechas.hasta" (ngModelChange)="f.vigencia_hasta = deFecha($event)" placeholder="dd/mm/aaaa"
                                dateFormat="dd/mm/yy" appendTo="body" [disabled]="f.hasta_agotar" />
                </div>
                <div class="al-agotar">
                  <p-checkbox inputId="al-agotar" name="agotar" [binary]="true" [(ngModel)]="f.hasta_agotar" />
                  <label for="al-agotar">Hasta agotar existencias</label>
                </div>
              </div>
              <!-- [PAM.1.1] R1.2: de dónde nace, activación, mueve y medios, junto a las fechas. -->
              <div class="al-plan" role="group" aria-labelledby="b1-plan">
                <h3 id="b1-plan" class="al-sub">En el plan del año</h3>
                <app-mkt-clasificacion-campos pre="al-cl" [catalogos]="catalogos()" [errorCatalogos]="errorCatalogos()"
                                              [forma]="clasif()" [campanaActual]="campanaGuardada()" (formaChange)="clasif.set($event)" />
                <!-- [PAM.1.7] R1.3: si nace del plan del proveedor, a qué renglón de su plan va (D44, D50, D51). -->
                @if (clasif().origin === 'plan_proveedor') {
                  <app-mkt-renglon-del-plan pre="al-rp" [origin]="clasif().origin" [supplierId]="f.supplier_id" [fecha]="f.vigencia_desde"
                                            [lineId]="renglon()" (lineIdChange)="renglon.set($event)" (estadoChange)="estadoRenglon.set($event)" />
                  @if (renglonTraido() && renglon() && estadoLiga().tipo === 'sin_fecha') {
                    <small class="al-ayuda">Traes de su plan el renglón «{{ renglonTraido() }}»: con la fecha de inicio se confirma.</small>
                  }
                }
                @if (pideMotivoLiga()) {
                  <div class="al-campo al-motivo-liga">
                    <label for="al-motivo-liga">Por qué cambia el renglón</label>
                    <input pInputText id="al-motivo-liga" name="motivoLiga" [(ngModel)]="motivoLiga" maxlength="300"
                           placeholder="Este borrador ya iba a otro renglón: queda en su historial" />
                  </div>
                }
              </div>
            </div>
          </section>

          <!-- 2 · Canales de venta participantes y distribución de cajas -->
          <section aria-labelledby="b2">
            <div class="al-banda">
              <span class="al-bn">2</span><h2 id="b2">Canales de venta participantes y distribución de cajas</h2>
              <span class="al-der">{{ nCanales() }} marcados ·
                <button type="button" class="al-link" (click)="todas()">
                  {{ f.canales.sucursales.length === sucursales.length ? 'Quitar las 8 sucursales' : 'Marcar las 8 sucursales' }}
                </button>
              </span>
            </div>
            <div class="al-cuerpo">
              <div class="al-dist-cab">
                <div class="al-campo">
                  <label for="al-dprod">Distribución de cajas de <span class="al-opc">opcional</span></label>
                  <input pInputText id="al-dprod" name="dprod" [(ngModel)]="f.distribucion_producto" maxlength="200" placeholder="Producto que se reparte" />
                </div>
                <div class="al-campo">
                  <label for="al-dcod">COD</label>
                  <input pInputText id="al-dcod" name="dcod" [(ngModel)]="f.distribucion_codigo" maxlength="40" />
                </div>
              </div>

              <div class="al-canales" role="group" aria-label="Canales de venta participantes">
                <div class="al-cn al-cn-head" aria-hidden="true">
                  <span>Canal de venta</span><span>Número de cajas o piezas</span><span class="al-cc">Con cargo</span><span class="al-cc">Sin cargo</span>
                </div>
                <div class="al-cn al-cn-todos">
                  <span class="al-cn-nom">Todos los canales marcados</span>
                  <span class="al-cn-caj al-ayuda">Marca aquí y se copia a cada renglón; luego cambia el que sea distinto.</span>
                  <span class="al-cc"><p-radiobutton inputId="cc-todos-con" name="cc-todos" value="con_cargo" [ngModel]="comun()" (ngModelChange)="cargoATodos($event)"
                                                     [disabled]="!nCanales()" ariaLabel="Todos con cargo" /></span>
                  <span class="al-cc"><p-radiobutton inputId="cc-todos-sin" name="cc-todos" value="sin_cargo" [ngModel]="comun()" (ngModelChange)="cargoATodos($event)"
                                                     [disabled]="!nCanales()" ariaLabel="Todos sin cargo" /></span>
                </div>
                @for (c of filas; track c.key) {
                  <div class="al-cn" [class.al-off]="!marcado(c)" [class.al-sep]="c.separa">
                    <span class="al-cn-nom">
                      <p-checkbox [inputId]="'cn-' + c.key" [name]="'cn-' + c.key" [binary]="true" [ngModel]="marcado(c)" (ngModelChange)="alternarCanal(c)" />
                      <label [for]="'cn-' + c.key">{{ c.label }}</label>
                    </span>
                    @if (marcado(c)) {
                      <span class="al-cn-caj">
                        @switch (c.tipo) {
                          @case ('sucursal') {
                            <input pInputText [name]="'caj-' + c.key" [(ngModel)]="f.cajas.sucursal[c.key]" maxlength="200" [attr.aria-label]="'Cajas o piezas · ' + c.label" />
                          }
                          @case ('vecinal') {
                            <input pInputText name="caj-vecinal" [(ngModel)]="f.cajas.vecinal" maxlength="200" aria-label="Cajas o piezas · Ruta vecinal" />
                          }
                          @case ('desglose') {
                            <span class="al-desg">
                              @for (d of desglose; track d.key) {
                                <label [title]="d.titulo">
                                  <span>{{ d.label }}</span>
                                  <input pInputText inputmode="decimal" [name]="c.key + '-' + d.key" [(ngModel)]="desgloseDe(c.key)[d.key]"
                                         [attr.aria-label]="c.label + ' · ' + d.titulo" />
                                </label>
                              }
                            </span>
                          }
                        }
                      </span>
                      <span class="al-cc"><p-radiobutton [inputId]="'cc-con-' + c.key" [name]="'cc-' + c.key" value="con_cargo" [(ngModel)]="f.cajas.cargo[c.key]"
                                                         [ariaLabel]="c.label + ' con cargo'" /></span>
                      <span class="al-cc"><p-radiobutton [inputId]="'cc-sin-' + c.key" [name]="'cc-' + c.key" value="sin_cargo" [(ngModel)]="f.cajas.cargo[c.key]"
                                                         [ariaLabel]="c.label + ' sin cargo'" /></span>
                    } @else {
                      <span class="al-cn-caj al-nopart">no participa</span>
                    }
                  </div>
                }
              </div>
              <div class="al-pie">
                <span>LP = La Piedad Abastos · CAN = Canindo · MOR = Morelia (por confirmar si Madero, Abastos o las dos)</span>
                <span>Sin cajas anotadas, el canal participa igual.</span>
              </div>
            </div>
          </section>

          <!-- 3 · Mecánica -->
          <section aria-labelledby="b3">
            <div class="al-banda"><span class="al-bn">3</span><h2 id="b3">Mecánica</h2></div>
            <div class="al-cuerpo">
              <ol class="al-mecs">
                @for (m of f.mecanicas; track $index; let i = $index) {
                  <li>
                    <span class="al-mec-n" aria-hidden="true">{{ i + 1 }}.</span>
                    <input pInputText [name]="'mec' + i" [(ngModel)]="f.mecanicas[i]" maxlength="200"
                           [attr.aria-label]="'Mecánica ' + (i + 1)" placeholder="Ej. 2x1 en gelatinas mini 800 g" />
                    @if (f.mecanicas.length > 1) {
                      <button pButton type="button" [text]="true" size="small" severity="secondary" (click)="f.mecanicas.splice(i, 1)"
                              [attr.aria-label]="'Quitar mecánica ' + (i + 1)"><span class="p-button-icon pi pi-times" aria-hidden="true"></span></button>
                    } @else { <span></span> }
                  </li>
                }
              </ol>
              <div>
                <button pButton type="button" [text]="true" size="small" (click)="f.mecanicas.push('')" [disabled]="f.mecanicas.length >= 12">
                  <span class="p-button-icon p-button-icon-left pi pi-plus" aria-hidden="true"></span><span class="p-button-label">Otra mecánica</span>
                </button>
              </div>
              <div class="al-campo">
                <label for="al-inst">Indicaciones para la sucursal <span class="al-opc">opcional</span></label>
                <textarea pTextarea id="al-inst" name="inst" rows="2" [(ngModel)]="f.instrucciones" maxlength="1000"
                          placeholder="*Cobrar con el código de promoción, dar salida a la mercancía…"></textarea>
              </div>
              <p class="al-nota"><strong>Códigos de promoción:</strong> se anotan en el expediente al autorizar, cuando ya existen en Kepler
                (Kepler los reutiliza: cada uno se liga con su vigencia).</p>
            </div>
          </section>

          <!-- 4 · Presupuesto -->
          <section aria-labelledby="b4">
            <div class="al-banda"><span class="al-bn">4</span><h2 id="b4">Presupuesto</h2></div>
            <div class="al-cuerpo">
              <div class="al-rej4">
                <div class="al-campo">
                  <span class="al-etq">Tipo</span>
                  <app-segmented [options]="presupuestos" [value]="f.presupuesto_tipo" (valueChange)="f.presupuesto_tipo = $any($event)" ariaLabel="Tipo de presupuesto" />
                </div>
                <div class="al-campo">
                  <label for="al-pfecha">Fecha <span class="al-opc">opcional</span></label>
                  <p-datepicker [fluid]="true" inputId="al-pfecha" name="pfecha" [(ngModel)]="fechas.pfecha" (ngModelChange)="f.presupuesto_fecha = deFecha($event)" placeholder="dd/mm/aaaa"
                                dateFormat="dd/mm/yy" appendTo="body" [showClear]="true" />
                </div>
                <div class="al-campo al-s2">
                  <label for="al-monto">Monto pactado, sin IVA <span class="al-opc">opcional · vacío si no se pactó, nunca 0</span></label>
                  <input pInputText id="al-monto" name="monto" inputmode="decimal" [(ngModel)]="f.monto" placeholder="$" />
                </div>
                <div class="al-campo al-s4">
                  <label for="al-pdet">Detalle <span class="al-opc">opcional</span></label>
                  <input pInputText id="al-pdet" name="pdet" [(ngModel)]="f.presupuesto_detalle" maxlength="500"
                         placeholder="Lo que dice el renglón bajo «Presupuesto»" />
                </div>
              </div>
            </div>
          </section>

          <!-- 5 · Recurso que se utiliza -->
          <section aria-labelledby="b5">
            <div class="al-banda"><span class="al-bn">5</span><h2 id="b5">Recurso que se utiliza (manera de pago)</h2></div>
            <div class="al-cuerpo">
              <fieldset class="al-radios">
                <legend class="al-sr">Recurso que se utiliza</legend>
                @for (r of recursos; track r.value) {
                  <div class="al-radio">
                    <p-radiobutton [inputId]="'rec-' + r.value" name="recurso" [value]="r.value" [(ngModel)]="f.recurso" />
                    <label [for]="'rec-' + r.value">{{ r.label }}</label>
                  </div>
                }
              </fieldset>
              @if (f.recurso === 'otros') {
                <div class="al-campo">
                  <label for="al-otros">Especifique</label>
                  <input pInputText id="al-otros" name="otros" [(ngModel)]="f.recurso_otros" maxlength="160" />
                </div>
              }
              <div class="al-campo">
                <label for="al-conceptos">Conceptos del presupuesto de Mercadotecnia <span class="al-opc">opcional</span></label>
                <textarea pTextarea id="al-conceptos" name="conceptos" rows="2" [(ngModel)]="f.conceptos" maxlength="2000"
                          placeholder="Ej. Agendar reporte de lo vendido y regalado en esas fechas y canales; lo pagará con nota de crédito"></textarea>
              </div>
            </div>
          </section>
        </div>

        <!-- Columna derecha: evidencia · qué falta · botones -->
        <aside class="al-lado" aria-label="Evidencia y autorización">
          <section class="al-caja" aria-labelledby="l1">
            <h2 id="l1">Evidencia del proveedor
              <small [class.al-ok]="hayEvidencia()" [class.al-warn]="!hayEvidencia()">{{ evidenciaTexto() }}</small>
            </h2>
            <p class="al-ayuda">Correo, WhatsApp, PDF o foto del formato firmado. Sustituye a las firmas del papel.</p>
            @if (subidos().length || pendientes().length) {
              <ul class="al-archivos">
                @for (a of subidos(); track a.id) {
                  <li><i class="pi pi-check al-ok" aria-hidden="true"></i><span class="al-nom">{{ a.file_name }}</span>
                      <span class="al-meta">{{ tam(a.size_bytes) }}</span></li>
                }
                @for (p of pendientes(); track p.file; let i = $index) {
                  <li [class.al-li-err]="!!p.error">
                    <i class="pi" [class.pi-clock]="!p.error" [class.pi-exclamation-triangle]="!!p.error" aria-hidden="true"></i>
                    <span class="al-nom">{{ p.file.name }}</span>
                    <button pButton type="button" [text]="true" size="small" severity="secondary" (click)="quitarPendiente(i)"
                            [attr.aria-label]="'Quitar ' + p.file.name"><span class="p-button-icon pi pi-times" aria-hidden="true"></span></button>
                    <span class="al-meta al-full" [class.al-err]="!!p.error">{{ p.error || (tam(p.file.size) + ' · se sube al guardar') }}</span>
                  </li>
                }
              </ul>
            }
            <div class="al-drop" [class.al-drop-on]="arrastrando()"
                 (dragover)="$event.preventDefault(); arrastrando.set(true)" (dragleave)="arrastrando.set(false)"
                 (drop)="soltar($event)">
              <span>{{ hayEvidencia() ? 'Arrastra aquí otro archivo' : 'Arrastra aquí el archivo' }}</span>
              <label class="p-button p-button-sm p-button-outlined al-elegir">
                <input type="file" multiple [accept]="acepta" (change)="elegir($event)" />
                Elegir archivo
              </label>
              <span class="al-ayuda al-xs">Hasta 15 MB · no programas ni páginas web</span>
            </div>
          </section>

          <section class="al-caja" aria-labelledby="l2">
            <h2 id="l2">Para autorizar
              <small [class.al-ok]="listaParaAutorizar()" [class.al-warn]="!listaParaAutorizar()">{{ estadoAutorizar() }}</small>
            </h2>
            <ul class="al-lista" role="status">
              @for (x of pendientesAutorizar(); track x.texto) {
                <li class="al-no"><span class="al-punto" aria-hidden="true"></span>
                  <span>{{ x.texto }}@if (x.banda) { <span class="al-opc"> · banda {{ x.banda }}</span> }</span></li>
              }
              @for (x of cumplidos(); track x) {
                <li class="al-si"><i class="pi pi-check al-ok" aria-hidden="true"></i><span>{{ x }}</span></li>
              }
            </ul>
            <div class="al-acc">
              <button pButton type="button" (click)="guardar(true)" [disabled]="guardando() || !!faltan().length || !puedeAutorizar()"
                      [loading]="autorizando()">Autorizar y dar folio</button>
              <button pButton type="button" severity="secondary" [outlined]="true" (click)="guardar(false)"
                      [disabled]="guardando() || !!faltan().length" [loading]="guardando() && !autorizando()">Guardar borrador</button>
              <div class="al-acc-fila">
                <a pButton routerLink="/mkt/acuerdos" class="p-button-text p-button-secondary p-button-sm">Salir</a>
                @if (borradorId()) {
                  <button pButton type="button" [text]="true" size="small" severity="danger" (click)="descartar()" [disabled]="guardando()">Descartar borrador</button>
                }
              </div>
            </div>
          </section>
        </aside>
      </form>
      </app-load-state>
    </div>
  `,
  styles: [`
    :host { display: block; container-type: inline-size; }
    .al-motivo-liga { max-width: 40rem; }
    .al-plan { margin-top: var(--sp-4); padding-top: var(--sp-4); border-top: 1px solid var(--border-color); display: grid; gap: var(--sp-3); }
    .al-sub { margin: 0; font-size: var(--fs-sm); font-weight: 600; color: var(--fg-1); }
    .al-migas { display: flex; gap: .375rem; font-size: var(--fs-sm); color: var(--text-muted); margin-bottom: .5rem; }
    .al-migas a { color: inherit; }

    /* ── Marco: hoja + columna derecha ─────────────────────────────────────── */
    .al-marco { display: grid; grid-template-columns: minmax(0, 1fr) 21.25rem; gap: 1.25rem; align-items: start; }
    .al-hoja { background: var(--card-bg); border: 1px solid var(--border-color); border-radius: var(--r-md); overflow: hidden; }
    .al-lado { position: sticky; top: 1rem; display: grid; gap: .875rem; }
    @container (max-width: 64rem) {
      .al-marco { grid-template-columns: minmax(0, 1fr); }
      .al-lado { position: static; order: -1; }
    }

    /* ── Bandas, como el formato ───────────────────────────────────────────── */
    .al-banda { display: flex; align-items: baseline; gap: .625rem; padding: .5625rem 1.125rem; background: var(--layout-bg);
                border-top: 1px solid var(--border-color); border-bottom: 1px solid var(--border-color); flex-wrap: wrap; }
    .al-hoja > section:first-child .al-banda { border-top: 0; }
    .al-banda h2 { margin: 0; font-size: var(--fs-xs); font-weight: 700; text-transform: uppercase; letter-spacing: .06em; color: var(--text-main); }
    .al-bn { font-family: var(--font-mono); font-size: var(--fs-xs); color: var(--text-faint); }
    .al-der { margin-left: auto; font-size: var(--fs-xs); color: var(--text-muted); }
    .al-link { border: 0; background: none; padding: 0; font: inherit; color: var(--text-main); text-decoration: underline; cursor: pointer; }
    .al-link:focus-visible { outline: 2px solid var(--action); outline-offset: 2px; }
    .al-cuerpo { padding: 1rem 1.125rem 1.125rem; display: grid; gap: .875rem; }

    /* ── Campos ────────────────────────────────────────────────────────────── */
    .al-rej4 { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: .875rem 1rem; }
    .al-s2 { grid-column: span 2; }
    .al-s4 { grid-column: 1 / -1; }
    @container (max-width: 48rem) { .al-rej4 { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
    @container (max-width: 30rem) { .al-rej4 { grid-template-columns: minmax(0, 1fr); } .al-s2 { grid-column: auto; } }
    .al-campo { display: grid; gap: .3125rem; align-content: start; min-width: 0; }
    .al-campo label, .al-etq { font-size: var(--fs-sm); font-weight: 500; }
    .al-campo input, .al-campo textarea { width: 100%; box-sizing: border-box; }
    /* [MKT.41] El ancho completo de calendarios y autocompletar va con [fluid]="true" (PrimeNG), sin perforar sus estilos. */
    .al-agotar { display: flex; gap: .5rem; align-items: center; font-size: var(--fs-sm); padding-top: 1.375rem; }
    .al-opc { font-size: var(--fs-xs); font-weight: 400; color: var(--text-muted); }
    .al-ayuda { margin: 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .al-xs { font-size: var(--fs-xs); }
    .al-err { color: var(--bad-fg); }
    .al-ok { color: var(--ok-fg); }
    .al-warn { color: var(--warn-fg); }
    .al-code { font-family: var(--font-mono); font-size: var(--fs-xs); margin-left: .375rem; color: var(--text-muted); }
    .al-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

    /* ── Canales + cajas + con / sin cargo ─────────────────────────────────── */
    .al-dist-cab { display: grid; grid-template-columns: minmax(0, 1fr) 12.5rem; gap: 1rem; }
    .al-canales { border: 1px solid var(--border-color); border-radius: var(--r-sm); overflow: hidden; }
    .al-cn { display: grid; grid-template-columns: 14.375rem minmax(0, 1fr) 6rem 6rem; align-items: center; }
    .al-cn + .al-cn { border-top: 1px solid var(--border-color); }
    .al-cn.al-sep { border-top-width: 2px; }
    .al-cn-head { background: var(--layout-bg); font-size: var(--fs-xs); font-weight: 600; color: var(--text-muted); text-transform: uppercase; letter-spacing: .04em; }
    .al-cn-head > span { padding: .4375rem .75rem; }
    .al-cn-todos { background: var(--layout-bg); }
    .al-cn-todos .al-cn-nom { font-size: var(--fs-xs); font-weight: 600; color: var(--text-muted); }
    .al-cn-todos .al-cn-caj { font-size: var(--fs-xs); }
    .al-cn-nom { display: flex; align-items: center; gap: .625rem; min-height: 2.75rem; padding: 0 .75rem; font-size: var(--fs-sm); }
    .al-cn-nom label { cursor: pointer; flex: 1; min-height: 2.75rem; display: flex; align-items: center; }
    .al-cn.al-off .al-cn-nom { color: var(--text-muted); }
    .al-cn-caj { padding: .25rem .75rem .25rem 0; min-width: 0; }
    .al-cn-caj > input { max-width: 20rem; width: 100%; box-sizing: border-box; }
    .al-nopart { font-size: var(--fs-xs); color: var(--text-faint); }
    .al-cc { display: grid; place-items: center; min-height: 2.75rem; border-left: 1px solid var(--border-color); }
    .al-cn-head .al-cc { text-align: center; min-height: 0; }
    .al-desg { display: flex; gap: .875rem; flex-wrap: wrap; }
    .al-desg label { display: flex; align-items: center; gap: .375rem; font-size: var(--fs-xs); font-weight: 700; color: var(--text-muted); }
    .al-desg input { width: 5.25rem; font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
    .al-pie { display: flex; justify-content: space-between; gap: 1rem; flex-wrap: wrap; font-size: var(--fs-xs); color: var(--text-muted); }
    @container (max-width: 48rem) {
      .al-dist-cab { grid-template-columns: minmax(0, 1fr); }
      .al-cn { grid-template-columns: minmax(0, 1fr) 4.5rem 4.5rem; }
      .al-cn-head > span:nth-child(2), .al-cn-todos .al-cn-caj { display: none; }
      .al-cn-caj { grid-column: 1 / -1; grid-row: 2; padding: 0 .75rem .5rem; }
      .al-cn-nom { grid-column: 1; grid-row: 1; }
    }

    /* ── Mecánica · recurso ────────────────────────────────────────────────── */
    .al-mecs { margin: 0; padding: 0; list-style: none; display: grid; gap: .5rem; }
    .al-mecs li { display: grid; grid-template-columns: 1.625rem minmax(0, 1fr) 2.25rem; gap: .5rem; align-items: center; }
    .al-mec-n { font-family: var(--font-mono); font-size: var(--fs-sm); color: var(--text-muted); text-align: right; }
    .al-mecs input { width: 100%; box-sizing: border-box; }
    .al-nota { margin: 0; padding: .5rem .75rem; border-radius: var(--r-sm); background: var(--layout-bg); font-size: var(--fs-sm); color: var(--text-muted); }
    .al-radios { border: 0; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .625rem 1.25rem; }
    @container (max-width: 48rem) { .al-radios { grid-template-columns: minmax(0, 1fr); } }
    .al-radio { display: flex; gap: .5625rem; align-items: center; font-size: var(--fs-sm); min-height: 1.75rem; }
    .al-radio label { cursor: pointer; }

    /* ── Columna derecha ───────────────────────────────────────────────────── */
    .al-caja { background: var(--card-bg); border: 1px solid var(--border-color); border-radius: var(--r-md); padding: .875rem 1rem; display: grid; gap: .625rem; }
    .al-caja h2 { margin: 0; font-size: var(--fs-h3); font-weight: 700; display: flex; justify-content: space-between; align-items: baseline; gap: .5rem; }
    .al-caja h2 small { font-size: var(--fs-xs); font-weight: 600; }
    .al-drop { border: 1.5px dashed var(--border-color); border-radius: var(--r-sm); padding: .875rem; text-align: center; font-size: var(--fs-sm);
               color: var(--text-muted); display: grid; gap: .5rem; justify-items: center; }
    .al-drop-on { border-color: var(--action); background: color-mix(in srgb, var(--action) 6%, transparent); }
    .al-elegir { position: relative; cursor: pointer; }
    .al-elegir input { position: absolute; inset: 0; opacity: 0; cursor: pointer; width: 100%; }
    .al-elegir:focus-within { outline: 2px solid var(--action); outline-offset: 2px; }
    .al-archivos { list-style: none; margin: 0; padding: 0; display: grid; gap: .375rem; }
    .al-archivos li { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; font-size: var(--fs-sm); padding: .375rem .5rem;
                      border: 1px solid var(--border-color); border-radius: var(--r-sm); }
    .al-archivos li.al-li-err { border-color: var(--bad-border); }
    .al-nom { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; min-width: 0; }
    .al-meta { color: var(--text-muted); font-size: var(--fs-xs); }
    .al-full { flex-basis: 100%; }
    .al-lista { list-style: none; margin: 0; padding: 0; display: grid; gap: .375rem; font-size: var(--fs-sm); }
    .al-lista li { display: flex; gap: .5rem; align-items: baseline; }
    .al-lista .al-si { color: var(--text-muted); }
    .al-lista .al-no { color: var(--text-main); }
    .al-punto { width: .4375rem; height: .4375rem; border-radius: 50%; background: var(--bad-fg); flex: none; transform: translateY(-.0625rem); }
    .al-acc { display: grid; gap: .5rem; }
    .al-acc > button { width: 100%; justify-content: center; }
    .al-acc-fila { display: flex; justify-content: space-between; }
  `],
})
export class MktAcuerdoAltaComponent implements OnInit {
  private readonly svc = inject(PromoAgreementsService);
  /** `[PAM.1.7]` El servicio de los planes se pide sólo al llegar desde un renglón (no se construye si no hace falta). */
  private readonly injector = inject(Injector);
  private readonly toast = inject(MessageService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly confirm = inject(ConfirmationService);

  readonly acepta = ACEPTA_ARCHIVOS;
  readonly sucursales = SUCURSALES_FORMATO;
  readonly desglose = DESGLOSE;
  readonly recursos = (Object.keys(ETIQUETA_RECURSO) as RecursoTipo[]).map((value) => ({
    value, label: value === 'otros' ? 'Otro (especifica cuál)' : ETIQUETA_RECURSO[value],
  }));
  readonly presupuestos: SegOption[] = (Object.keys(ETIQUETA_PRESUPUESTO) as PresupuestoTipo[])
    .map((value) => ({ value, label: ETIQUETA_PRESUPUESTO[value] }));
  /** Las 11 casillas del formato, en su orden. */
  readonly filas: FilaCanal[] = [
    ...SUCURSALES_FORMATO.map((s): FilaCanal => ({ key: s.code, label: s.name, tipo: 'sucursal' })),
    { key: 'mayoreo', label: 'Mayoreo', tipo: 'desglose', separa: true },
    { key: 'ruta', label: 'Ruta diaria', tipo: 'desglose' },
    { key: 'preventa', label: 'Ruta vecinal', tipo: 'vecinal' },
  ];

  /** La forma es un objeto mutable (ngModel); lo derivado se recalcula en cada ciclo de la vista. */
  f: FormaAlta = formaVacia();
  /**
   * Las fechas que ve el calendario, como objetos ESTABLES. ⛔ No se enlaza `[ngModel]="aFecha(texto)"`:
   * eso crea un `Date` nuevo en cada ciclo de Angular y, al teclear (`01/12/2` = año 2 → 1902),
   * reescribía el campo sin fin hasta congelar la pestaña (medido el 2026-11-24 en el recorrido).
   */
  fechas: { neg: Date | null; desde: Date | null; hasta: Date | null; pfecha: Date | null } = { neg: null, desde: null, hasta: null, pfecha: null };
  proveedorModelo: ProveedorOpcion | string = '';

  readonly borradorId = signal<string | null>(null);
  readonly subidos = signal<ArchivoExpediente[]>([]);
  readonly pendientes = signal<{ file: File; error: string | null }[]>([]);
  readonly sugerencias = signal<ProveedorOpcion[]>([]);
  readonly errorProveedores = signal<string | null>(null);
  readonly arrastrando = signal(false);
  readonly cargando = signal(false);
  readonly errorCarga = signal<string | null>(null);
  readonly guardando = signal(false);
  readonly autorizando = signal(false);
  /** Hora del navegador en que se leyó o guardó el borrador por última vez. */
  readonly guardadoAt = signal<Date | null>(null);
  readonly hayEvidencia = computed(() => this.subidos().length + this.pendientes().length > 0);
  /** `[PAM.1.1]` R1.2 — el bloque «En el plan del año» y sus listas. */
  readonly clasif = signal<FormaClasificacion>(clasificacionVacia());
  readonly catalogos = signal<CatalogosMkt | null>(null);
  readonly errorCatalogos = signal<string | null>(null);
  /** La campaña que el borrador ya tenía: se sigue ofreciendo aunque se haya cerrado. */
  readonly campanaGuardada = signal<string | null>(null);
  /** `[PAM.1.7]` El renglón del plan elegido, el que el borrador ya tenía guardado y dónde está la liga. */
  readonly renglon = signal<string | null>(null);
  readonly renglonGuardado = signal<string | null>(null);
  readonly estadoRenglon = signal<EstadoDelRenglon>({ tipo: 'no_aplica' });
  /** El renglón que se trajo del detalle del plan, con su nombre: se dice mientras falta la fecha para confirmarlo. */
  readonly renglonTraido = signal<string | null>(null);
  motivoLiga = '';

  ngOnInit(): void {
    const q = this.route.snapshot.queryParamMap;
    this.cargarCatalogos();
    if (q.get('borrador')) { this.cargarBorrador(); return; }
    // `[PAM.1.7]` R1.3 «Nuevo acuerdo» desde un renglón del plan: el proveedor, el origen y el renglón ya puestos.
    const plan = q.get('plan');
    const renglon = q.get('renglon');
    if (plan && renglon) this.desdeRenglonDelPlan(plan, renglon);
    // `[PAM.1.1]` «Nuevo acuerdo» desde una campaña del calendario: nace de esa campaña (se puede cambiar).
    const campana = q.get('campana');
    if (campana) this.clasif.set(clasificacionVacia(campana));
    // `[PAM.1.5]` R1.1 «Nuevo acuerdo» desde un día del calendario: la vigencia arranca ese día (se puede cambiar).
    const desde = q.get('desde');
    if (esDia(desde)) {
      this.f.vigencia_desde = desde;
      this.fechas = { ...this.fechas, desde: this.aFecha(desde) };
    }
  }

  /**
   * `[PAM.1.7]` Llega del detalle del plan: se lee el plan para poner el proveedor del catálogo, «nace del plan del
   * proveedor», la activación del renglón y el renglón. Todo se puede cambiar. Si el renglón ya no está activo, se dice.
   */
  desdeRenglonDelPlan(planId: string, lineId: string): void {
    this.injector.get(PlanesProveedorService).obtener(planId).subscribe({
      next: (d) => {
        const r = d.lines.find((x) => x.id.toLowerCase() === lineId.toLowerCase());
        this.f.proveedor = d.supplier.name;
        this.f.supplier_id = d.supplier.id;
        this.proveedorModelo = { id: d.supplier.id, code: d.supplier.code, name: d.supplier.name };
        const nace = elegirOrigen(this.clasif(), 'plan_proveedor');
        this.clasif.set(r ? elegirActividad(nace, this.catalogos(), r.activity_id) : nace);
        if (r && r.status === 'activo') {
          this.renglon.set(r.id.toLowerCase());
          this.renglonTraido.set(etiquetaDeRenglon(r));
        }
        else this.toast.add({ severity: 'warn', summary: 'Ese renglón ya no está activo', detail: 'Elige otro renglón de su plan.' });
        this.cdr.markForCheck();
      },
      error: (e) => this.toast.add({ severity: 'warn', summary: 'No se leyó el plan', detail: motivoDelPlan(e, 'leer el plan del proveedor') }),
    });
  }

  /** `[PAM.1.1]` Las listas del bloque. Si fallan, el bloque lo dice y no se puede guardar a ciegas. */
  cargarCatalogos(): void {
    this.errorCatalogos.set(null);
    this.svc.catalogos().subscribe({
      next: (c) => { this.catalogos.set(c); this.cdr.markForCheck(); },
      error: (e) => this.errorCatalogos.set(`No se cargaron las listas (${motivoDelError(e, 'error')}). Recarga la página.`),
    });
  }

  /** Continuar un borrador: se llena la forma con lo guardado. Si ya no es borrador, al expediente. */
  cargarBorrador(): void {
    const id = this.route.snapshot.queryParamMap.get('borrador');
    if (!id) return;
    this.cargando.set(true);
    this.errorCarga.set(null);
    this.svc.obtener(id).subscribe({
      next: (d) => {
        if (d.status !== 'borrador') { void this.router.navigate(['/mkt/acuerdos', id], { replaceUrl: true }); return; }
        this.borradorId.set(id);
        this.f = formaDe(d);
        this.fechas = {
          neg: this.aFecha(this.f.fecha_negociacion), desde: this.aFecha(this.f.vigencia_desde),
          hasta: this.aFecha(this.f.vigencia_hasta), pfecha: this.aFecha(this.f.presupuesto_fecha),
        };
        this.proveedorModelo = d.supplier_id ? { id: d.supplier_id, code: null, name: d.proveedor } : d.proveedor;
        this.subidos.set(d.archivos.filter((a) => a.kind === 'negociacion'));
        // [PAM.1.1] Un borrador de antes de R1.2 llega sin clasificar: el bloque sale vacío y lo pide.
        this.clasif.set(clasificacionDe(d.clasificacion));
        this.campanaGuardada.set(d.clasificacion?.campaign?.id ?? null);
        // [PAM.1.7] El renglón que ya tenía: cambiarlo pide motivo.
        this.renglon.set(d.liga_plan?.line_id?.toLowerCase() ?? null);
        this.renglonGuardado.set(d.liga_plan?.line_id?.toLowerCase() ?? null);
        this.guardadoAt.set(new Date());
        this.cargando.set(false);
        this.cdr.markForCheck();
      },
      error: (e) => { this.cargando.set(false); this.errorCarga.set(motivoDelError(e, 'No se pudo abrir el borrador.')); },
    });
  }

  // ── Derivados (se leen en la plantilla) ───────────────────────────────────
  /**
   * Answer-first (Q.1) de un formulario: ¿se puede autorizar ya y qué falta? Se memoriza por su
   * contenido para no entregarle al MetricStrip un arreglo nuevo en cada ciclo de la vista.
   */
  private resumenClave = '';
  private resumenCache: MetricStripItem[] = [];
  resumen(): MetricStripItem[] {
    const ev = this.subidos().length + this.pendientes().length;
    const can = this.nCanales();
    const faltan = this.faltan().length;
    const clave = [ev, can, faltan].join('|');
    if (clave === this.resumenClave) return this.resumenCache;
    this.resumenClave = clave;
    const lista = !faltan && ev > 0 && can > 0;
    this.resumenCache = [
      { label: 'Evidencia del proveedor', value: ev ? (ev === 1 ? '1 archivo' : ev + ' archivos') : 'falta', format: 'text', tone: ev ? 'ok' : 'warn' },
      { label: 'Canales', value: can, format: 'number', tone: can ? 'ok' : 'warn' },
      {
        label: 'Para autorizar',
        value: faltan ? 'faltan ' + faltan + (faltan === 1 ? ' dato' : ' datos') : lista ? 'lista' : 'falta evidencia o canal',
        format: 'text',
        tone: lista ? 'ok' : 'warn',
      },
    ];
    return this.resumenCache;
  }
  faltan(): string[] { return [...faltantesPorBanda(this.f).map((x) => x.texto), ...faltantesClasificacion(this.clasif()), ...this.faltaLiga()]; }
  /** `[PAM.1.7]` Lo que le falta a la liga con el plan (banda 1): el proveedor del catálogo, el renglón, el motivo. */
  faltaLiga(): string[] {
    const out: string[] = [];
    const e = this.estadoLiga();
    // Sin proveedor escrito ya falta «el proveedor»: no se pide dos veces.
    const falta = e.tipo === 'sin_proveedor' && !this.f.proveedor.trim() ? null : faltaDelRenglon(e, this.renglon());
    if (falta) out.push(falta);
    if (this.pideMotivoLiga() && !this.motivoLiga.trim()) out.push('por qué cambia el renglón');
    return out;
  }
  /** El renglón que se manda: sólo si nace del plan y está en la lista de su plan. */
  renglonAMandar(): string | null { return renglonParaMandar(this.estadoLiga(), this.renglon()); }
  /** El estado del bloque sólo cuenta mientras nace del plan: al cambiar de origen, el bloque se va y no pide nada. */
  estadoLiga(): EstadoDelRenglon { return this.clasif().origin === 'plan_proveedor' ? this.estadoRenglon() : { tipo: 'no_aplica' }; }
  /** Un borrador que ya iba a un renglón y cambia (o lo pierde) pide motivo: queda en el historial de la liga. */
  pideMotivoLiga(): boolean {
    const e = this.estadoLiga().tipo;
    if (e === 'cargando' || e === 'error') return false;
    return pideMotivoDeLiga(this.renglonGuardado(), this.renglonAMandar());
  }
  nCanales(): number { return totalCanales(this.f.canales); }
  puedeAutorizar(): boolean { return this.hayEvidencia() && this.nCanales() > 0; }
  listaParaAutorizar(): boolean { return this.puedeAutorizar() && !this.faltan().length; }
  evidenciaTexto(): string {
    const n = this.subidos().length + this.pendientes().length;
    return n ? (n === 1 ? '1 archivo' : n + ' archivos') : 'falta';
  }
  /** Lo que falta para autorizar, primero y con la banda donde se arregla. */
  pendientesAutorizar(): { texto: string; banda: number | null }[] {
    const out: { texto: string; banda: number | null }[] = [];
    if (!this.hayEvidencia()) out.push({ texto: 'Evidencia del proveedor', banda: null });
    if (!this.nCanales()) out.push({ texto: 'Al menos un canal', banda: 2 });
    for (const x of faltantesPorBanda(this.f)) out.push({ texto: x.texto.charAt(0).toUpperCase() + x.texto.slice(1), banda: x.banda });
    // [PAM.1.1] El bloque «En el plan del año» vive en la banda 1, junto a las fechas.
    for (const t of faltantesClasificacion(this.clasif())) out.push({ texto: t.charAt(0).toUpperCase() + t.slice(1), banda: 1 });
    for (const t of this.faltaLiga()) out.push({ texto: t.charAt(0).toUpperCase() + t.slice(1), banda: 1 });
    return out;
  }
  /** Lo que ya está, para que la persona vea que no se le olvidó nada (en gris, después de lo que falta). */
  cumplidos(): string[] {
    const out: string[] = [];
    if (this.hayEvidencia()) out.push('Evidencia del proveedor');
    if (this.nCanales()) out.push(`Al menos un canal (${this.nCanales()})`);
    if (!this.faltan().length) out.push('Proveedor, fechas, mecánica, recurso y plan del año');
    return out;
  }
  estadoAutorizar(): string {
    const n = this.pendientesAutorizar().length;
    return n ? (n === 1 ? 'falta 1' : `faltan ${n}`) : 'lista';
  }
  tam(b: number | null | undefined): string { return tamano(b); }

  // ── Archivos ──────────────────────────────────────────────────────────────
  elegir(ev: Event): void {
    const input = ev.target as HTMLInputElement;
    this.agregarArchivos(Array.from(input.files ?? []));
    input.value = '';
  }
  soltar(ev: DragEvent): void {
    ev.preventDefault();
    this.arrastrando.set(false);
    this.agregarArchivos(Array.from(ev.dataTransfer?.files ?? []));
  }
  /** El tamaño se revisa aquí para no subir 40 MB y que rebote; el TIPO lo revisa el servidor por contenido. */
  private agregarArchivos(files: File[]): void {
    const nuevos = files.map((file) => ({
      file,
      error: file.size > MAX_ARCHIVO_BYTES ? `Pesa ${tamano(file.size)}: el máximo es 15 MB` : null,
    }));
    this.pendientes.update((p) => [...p, ...nuevos.filter((n) => !n.error)]);
    for (const n of nuevos.filter((x) => x.error)) {
      this.toast.add({ severity: 'warn', summary: n.file.name, detail: n.error ?? '' });
    }
  }
  quitarPendiente(i: number): void { this.pendientes.update((p) => p.filter((_, k) => k !== i)); }

  // ── Proveedor ─────────────────────────────────────────────────────────────
  buscar(ev: AutoCompleteCompleteEvent): void {
    this.svc.buscarProveedores(ev.query).subscribe({
      next: (r) => { this.sugerencias.set(r); this.errorProveedores.set(null); },
      // No se traga: un 403 o un error se leería como «no existe ese proveedor».
      error: (e) => { this.sugerencias.set([]); this.errorProveedores.set(`No se pudo buscar en el catálogo (${motivoDelError(e, 'error')}). Puedes escribirlo a mano.`); },
    });
  }
  elegirProveedor(ev: AutoCompleteSelectEvent): void {
    const p = ev.value as ProveedorOpcion;
    this.f.proveedor = p.name;
    this.f.supplier_id = p.id;
  }
  teclearProveedor(v: ProveedorOpcion | string | null): void {
    if (typeof v === 'string' || v == null) {
      this.f.proveedor = v ?? '';
      this.f.supplier_id = null;
    }
  }

  // ── Canales · cajas · cargo ───────────────────────────────────────────────
  marcado(c: FilaCanal): boolean {
    if (c.tipo === 'sucursal') return this.f.canales.sucursales.includes(c.key);
    return c.key === 'mayoreo' ? this.f.canales.mayoreo : c.key === 'ruta' ? this.f.canales.ruta : this.f.canales.preventa;
  }
  alternarCanal(c: FilaCanal): void {
    const on = !this.marcado(c);
    if (c.tipo === 'sucursal') {
      const l = this.f.canales.sucursales;
      const nueva = on ? [...l, c.key] : l.filter((x) => x !== c.key);
      // En el orden del formato, no en el orden en que se tocaron.
      this.f.canales.sucursales = this.sucursales.map((s) => s.code).filter((x) => nueva.includes(x));
    } else if (c.key === 'mayoreo') this.f.canales.mayoreo = on;
    else if (c.key === 'ruta') this.f.canales.ruta = on;
    else this.f.canales.preventa = on;
    // Un canal recién marcado hereda el «todos» si ya había uno común.
    if (on && !this.f.cajas.cargo[c.key]) {
      const otros = llavesMarcadas(this.f.canales).filter((k) => k !== c.key);
      const primero = otros.length ? this.f.cajas.cargo[otros[0]] ?? null : null;
      if (primero && otros.every((k) => this.f.cajas.cargo[k] === primero)) this.f.cajas.cargo[c.key] = primero;
    }
  }
  todas(): void {
    this.f.canales.sucursales = this.f.canales.sucursales.length === this.sucursales.length ? [] : this.sucursales.map((s) => s.code);
  }
  desgloseDe(key: string): { lp: string; can: string; mor: string } {
    return key === 'ruta' ? this.f.cajas.ruta : this.f.cajas.mayoreo;
  }
  /** El renglón «Todos»: marcado sólo si todos los canales marcados dicen lo mismo. */
  comun(): Cargo | null { return cargoComun(this.f.canales, this.f.cajas); }
  cargoATodos(v: Cargo | null): void {
    if (!v) return;
    for (const k of llavesMarcadas(this.f.canales)) this.f.cajas.cargo[k] = v;
  }

  // ── Fechas (el datepicker trabaja con Date; el servidor con 'YYYY-MM-DD') ──
  aFecha(v: string): Date | null {
    const [y, m, d] = (v || '').split('-').map(Number);
    return y && m && d ? new Date(y, m - 1, d) : null;
  }
  /** Un año menor a 1900 es una fecha a medio teclear (`01/12/2`), no una fecha: cuenta como vacía. */
  deFecha(d: Date | null): string {
    if (!d || Number.isNaN(d.getTime()) || d.getFullYear() < 1900) return '';
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  // ── Guardar · autorizar ───────────────────────────────────────────────────
  async guardar(autorizar: boolean): Promise<void> {
    if (this.faltan().length) return;
    this.guardando.set(true);
    this.autorizando.set(autorizar);
    // [PAM.1.1] El alta y la corrección llevan la clasificación (el servidor la exige: 400 sin ella).
    const lineId = this.renglonAMandar();
    const dto = {
      ...armarAlta(this.f),
      ...armarClasificacion(this.clasif()),
      // [PAM.1.7] El renglón del plan (null lo quita); si cambia uno que ya tenía, con su motivo.
      supplier_plan_line_id: lineId,
      ...(this.pideMotivoLiga() ? { plan_link_reason: this.motivoLiga.trim() } : {}),
    };
    try {
      let id = this.borradorId();
      if (!id) {
        const r = await firstValueFrom(this.svc.crear(dto));
        id = r.id;
        this.borradorId.set(id);
        // La URL queda apuntando al borrador: recargar o volver no crea otro.
        void this.router.navigate([], { queryParams: { borrador: id }, replaceUrl: true });
      } else {
        await firstValueFrom(this.svc.editarBorrador(id, dto));
        await firstValueFrom(this.svc.fijarCanales(id, canalesDe(this.f.canales, this.f.cajas)));
      }
      // [PAM.1.7] Lo guardado es la nueva base: volver a cambiarlo pide otro motivo.
      this.renglonGuardado.set(lineId);
      this.motivoLiga = '';

      // Uno por uno: si uno falla, los demás no se pierden y el borrador ya está guardado.
      for (const p of [...this.pendientes()]) {
        try {
          const a = await firstValueFrom(this.svc.subirArchivo(id, p.file, 'negociacion'));
          this.subidos.update((s) => [...s, a]);
          this.pendientes.update((l) => l.filter((x) => x !== p));
        } catch (e) {
          this.pendientes.update((l) => l.map((x) => (x === p ? { ...x, error: motivoDelError(e, 'No se subió') } : x)));
        }
      }
      this.guardadoAt.set(new Date());
      if (this.pendientes().length) {
        this.toast.add({ severity: 'warn', summary: 'Borrador guardado', detail: 'Algún archivo no se subió: revisa la lista de la evidencia.' });
        return;
      }

      if (autorizar) {
        const r = await firstValueFrom(this.svc.autorizar(id));
        this.toast.add({ severity: 'success', summary: `Autorizada · ${r.folio ?? ''}`, detail: this.f.proveedor });
        void this.router.navigate(['/mkt/acuerdos', id]);
      } else {
        this.toast.add({ severity: 'success', summary: 'Borrador guardado', detail: 'Sin folio todavía.' });
      }
    } catch (e) {
      // 400 (dato) o 409 (regla del ciclo): el servidor dice qué pasó, con sus palabras.
      this.toast.add({ severity: 'error', summary: autorizar ? 'No se autorizó' : 'No se guardó', detail: motivoDelError(e, 'Intenta de nuevo.'), life: 8000 });
    } finally {
      this.guardando.set(false);
      this.autorizando.set(false);
      this.cdr.markForCheck();
    }
  }

  descartar(): void {
    const id = this.borradorId();
    if (!id) return;
    this.confirm.confirm({
      header: 'Descartar borrador',
      message: 'No tiene folio ni fue un compromiso con el proveedor: se quita de la bandeja.',
      acceptLabel: 'Descartar', rejectLabel: 'Volver',
      acceptButtonProps: { severity: 'danger' }, rejectButtonProps: { severity: 'secondary', text: true },
      accept: () => void this.descartarYa(id),
    });
  }

  private async descartarYa(id: string): Promise<void> {
    try {
      await firstValueFrom(this.svc.descartarBorrador(id));
      void this.router.navigate(['/mkt/acuerdos']);
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se descartó', detail: motivoDelError(e, 'Intenta de nuevo.') });
    }
  }
}
