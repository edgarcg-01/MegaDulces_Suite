import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { TextareaModule } from 'primeng/textarea';
import {
  AREAS_ACUERDO, ETIQUETA_AREA_ACUERDO, ETIQUETA_SITUACION_ACUERDO, MAX_NOTA_CIERRE_ACUERDO,
  type AccionAcuerdo, type AcuerdoVista, type AreaAcuerdo, type LigaMktn, type ListaAcuerdos, type SituacionAcuerdo,
} from '@megadulces/contracts';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { SegmentedComponent, type SegOption } from '../../../shared/components/segmented/segmented.component';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { PageTabsComponent } from '../../../shared/components/page-tabs/page-tabs.component';
import { PROVEEDORES_TABS } from '../proveedores-tabs';
import { PermissionsService } from '../../../core/services/permissions.service';
import { AuthService } from '../../../core/services/auth.service';
import { Permission } from '../../../core/constants/permissions';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { AcuerdosProveedoresService } from '../acuerdos-proveedores.service';
import { diaCorto, diaLargo, relativo } from '../citas-proveedores';
import {
  areaAcuerdo, conteoPorArea, cuantosMios, fechaMx, filtrarAcuerdos, filtrarMktn, fueraEnPalabras, mktnTitulo, plazoAparte, plazoEnPalabras,
  proveedorDelAcuerdo, proveedorMktn, respuestaAcuerdos, ptDialogoTactil, responsableEnPalabras, SEVERIDAD_ACUERDO, sinCandidatosEnPalabras,
  vigenciaMktn, type DeQuien, type VistaAcuerdos,
} from '../acuerdos-proveedores';
import { AcuerdoFormComponent } from '../components/acuerdo-form.component';
import { enlacePedirVisita } from '../visitas-proveedores';
import { PlanDeTrabajoComponent } from '../components/plan-de-trabajo.component';

/**
 * `[PQ.3.10]` Compras › Proveedores › **Acuerdos** (anexo C §10.20; DC43–DC46; ADR-128).
 *
 * Diseño, por escrito ANTES de la plantilla (skill `diseno` §0a/§0b):
 *  1. **Propósito.** Contesta UNA pregunta: «¿qué compromisos con proveedores están vencidos o por vencer, y de quién
 *     son?». El acto que cierra: marcar cumplido (o cancelar) con su nota.
 *  2. **Quién entra.** Los 7 roles que agendan Citas trabajan los acuerdos; Dirección (ver) consulta (DC44). Cada
 *     responsable llega desde «Mi trabajo» con «Míos» puesto (`?de=mios`). Uso: NO MEDIDO — Citas salió el 2026-11-26
 *     con 0 reuniones; la primera medición real será de Citas.
 *  3. **El estado real.** 0 acuerdos (la tabla nace con este tramo). Sin cuello medido, el orden por omisión es el del
 *     riesgo: lo vencido arriba, después lo que vence hoy y en la semana.
 *  4. **Nivel 0.** La respuesta en una frase y cinco cifras (vencidos, hoy, semana, al día, cerrados), cada una filtra la
 *     lista. La lista: cuándo vence (en palabras), qué se acordó, con qué proveedor y quién responde. UNA acción por
 *     renglón: «Cumplido».
 *  5. **Qué no ve.** La minuta y la gente de la reunión (viven en Citas, a un clic), los cerrados (a un clic, con su
 *     conteo), las cifras del proveedor (Revisión, PQ.3.9) y las ligas por área (DC46, otro tramo). No hay «Capturar» aquí:
 *     un acuerdo sale de una reunión (DC45) y se captura en su detalle; el vacío lleva a Citas.
 *  6. **Desglose.** Cada cifra → la lista filtrada por esa situación. Cada renglón → side-peek con todo (texto completo,
 *     responsable y quién lo asignó, fecha, reunión de origen, nota de cierre) → «Abrir la reunión» lleva a Citas con la
 *     reunión abierta (`?reunion=`). Endpoints: `GET …/acuerdos` (lista) y los de escritura; ninguno nuevo para leer.
 *  7. **Accesibilidad.** Buscador común (`[BU]`: proveedor, clave, texto, responsable, sin acentos ni orden), «Míos»,
 *     área con su conteo; todo con teclado; la situación siempre en palabras, el color sólo acompaña. Lista topada → se
 *     dice cuántas de cuántas.
 *  8. **Ligas.** De dónde viene: la reunión (fecha y proveedor en el renglón, abre en Citas). A dónde va: «Mi trabajo» de
 *     su responsable. `[PQ.3.10.2]` El de Mercadotecnia, a su MKTN001 (DC55, ver abajo). Las de condición de pago y
 *     ciclo/mínimo/precio NO existen todavía (DC46).
 *  9. **¿Le toca?** Trabajar los acuerdos vive aquí; capturarlos, en la reunión (Citas); el plan anual, en la vista
 *     «Plan de trabajo» de esta misma pestaña (`[PQ.3.11]`, `PlanDeTrabajoComponent`, `?modo=plan&anio=`).
 * 10. **Maqueta.** La de Citas: misma cabecera, pestañas, respuesta, tira, barra de filtros y tabla densa + side-peek.
 * 11. **Aceptación.** 44 px al dedo con puntero grueso; nada se sale a 390 px; ningún cero dibujado mientras carga o con
 *     error; lo que falta para guardar se dice antes de mandar.
 * 12. **Lo que no resuelve.** Avisos por correo/WhatsApp (el SMTP no sale, §9.5) y acuerdos sin reunión (DC45).
 *
 * Jerarquía (§Q.5): primario = la respuesta y lo acordado de cada renglón; secundario = cuándo vence, el proveedor y
 * quién responde; terciario = área, día de la reunión y quién lo sigue.
 *
 * `[PQ.3.10.2]` **Su MKTN001** (anexo C §10.24; DC55, DC56), las cinco preguntas por escrito (skill `diseno` §0b):
 *  1. **Qué ve y en qué orden.** En el detalle de un acuerdo de Mercadotecnia, después de «De la reunión»: con liga, el
 *     folio y su estado, la vigencia, la mecánica y quién lo ligó; sin liga, por qué no hay qué ligar (hoy: Mercadotecnia
 *     no tiene alta de MKTN001 en la Suite, 0 en prod el 2026-12-01) o un botón «Ligar su MKTN001».
 *  2. **Qué no ve.** Montos y canales del MKTN001 (son de Mercadotecnia); los MKTN001 de otro proveedor, cancelados,
 *     borrados o que ya cumplen otro acuerdo (no se ofrecen; se cuentan por su razón).
 *  3. **Accesibilidad.** La lista para elegir: el mismo proveedor primero, buscador común (`[BU]`), radios nativos (teclado)
 *     y 44 px al dedo. «Mismo proveedor» o «lo escribió como…» en palabras, no por color.
 *  4. **Ligado a otro proceso.** Viene de la reunión (Citas); va al MKTN001 de Mercadotecnia («Abrir Promociones MKT» a
 *     quien tiene su llave; su pantalla todavía no abre uno por id: se busca por folio). La ficha de Revisión lo cuenta.
 *  5. **¿Le toca?** Ligar, sí (es el acuerdo de Compras). Dar de alta, autorizar o cerrar el MKTN001, NO: es del módulo de
 *     Mercadotecnia. DC56: el acuerdo se sigue cumpliendo a mano, con nota; la liga no cierra nada.
 */
@Component({
  selector: 'app-compras-acuerdos',
  standalone: true,
  imports: [
    FormsModule, RouterLink, ButtonModule, TableModule, TagModule, DialogModule, InputTextModule, SelectModule, TextareaModule,
    LoadStateComponent, MetricStripComponent, FreshnessPillComponent, SegmentedComponent, SidePeekComponent, PageTabsComponent,
    AcuerdoFormComponent, PlanDeTrabajoComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="surf-page ac-page">
      <header class="surf-page-head">
        <div class="surf-page-head-text">
          <h1>Acuerdos con proveedores</h1>
          <p class="surf-page-sub">
            <span>Lo que se decidió en cada reunión, con su responsable y su fecha compromiso.</span>
          </p>
        </div>
        <div class="ac-head-acc">
          <!-- [PQ.3.11] En el plan, la edad la dice el plan (es otra lectura). -->
          @if (modo() !== 'plan') { <app-freshness-pill measures="fetch" [since]="cargadoEn()" /> }
        </div>
      </header>

      <app-page-tabs [tabs]="tabs" />

      <!-- [PQ.3.11] El plan de trabajo del año vive aquí (DC32): la lista de acuerdos o el plan. -->
      <app-segmented [options]="opcionesModo" [value]="modo()" (valueChange)="cambiarModo($event)" ariaLabel="Acuerdos o plan de trabajo" />

      @if (modo() === 'plan') {
        <app-plan-de-trabajo [anioInicial]="anioPedido" (verAcuerdos)="verAcuerdosDe($event)" />
      } @else {
      @if (errorAccion()) { <p class="ac-error" role="alert">{{ errorAccion() }}</p> }
      @if (aviso()) { <p class="ac-aviso" role="status">{{ aviso() }}</p> }

      <!-- La respuesta y las cifras SÓLO con la lista leída: cargando o con error no se dibuja un cero. -->
      @if (lista() && !error()) {
        <p class="ac-respuesta" role="status">{{ respuestaTexto() }}</p>
        <app-metric-strip [items]="kpis()" density="compact" ariaLabel="Acuerdos" (drill)="irA($event)" />
      }

      <div class="ac-barra">
        <app-segmented [options]="opcionesVista()" [value]="vista()" (valueChange)="cambiarVista($event)" ariaLabel="Abiertos o cerrados" />
        <app-segmented [options]="opcionesDe()" [value]="de()" (valueChange)="de.set($any($event))" ariaLabel="De quién" />
        <p-select [options]="opcionesArea()" [ngModel]="filtroArea()" (ngModelChange)="filtroArea.set($event)" optionLabel="label" optionValue="value"
                  ariaLabel="Área" class="ac-area" appendTo="body" />
        <input pInputText type="search" class="ac-buscar" [ngModel]="q()" (ngModelChange)="q.set($event)"
               placeholder="Buscar acuerdo, proveedor o responsable" aria-label="Buscar acuerdo, proveedor o responsable" autocomplete="off" />
        @if (situacion(); as s) {
          <button pButton type="button" class="p-button-sm p-button-text" (click)="situacion.set(null)" [attr.aria-label]="'Quitar el filtro ' + etiqueta(s)">
            <span class="p-button-label">Sólo {{ etiqueta(s).toLowerCase() }} ✕</span>
          </button>
        }
      </div>

      <app-load-state class="dt-scope" [loading]="cargando()" [error]="error()" [isEmpty]="vacio()" [skeletonRows]="6"
                      emptyIcon="pi-list-check" [emptyTitle]="vacioTitulo()" [emptyHint]="vacioPista()"
                      [emptyCta]="vista() === 'abiertos' ? 'Ir a Citas' : null" (cta)="irACitas()" (retry)="cargar()">
        <p-table [value]="filtrados()" dataKey="id" class="ac-table dt-stack surf-table surf-table--plain surf-table--sticky" size="small"
                 [rowHover]="true" [tableStyle]="{ 'min-width': '44rem' }">
          <ng-template #header>
            <tr>
              <th>Vence</th>
              <th>Qué se acordó</th>
              <th>Proveedor</th>
              <th>Responsable</th>
              <th><span class="ac-sr">Acciones</span></th>
            </tr>
          </ng-template>
          <ng-template #body let-a>
            <tr [class.ac-cerrado]="a.situacion === 'cancelado'">
              <td role="cell" data-label="Vence">
                <div class="ac-celda">
                  <p-tag [value]="etiqueta(a.situacion)" [severity]="sev(a.situacion)" />
                  @if (aparte(a); as p) { <span class="ac-sub">{{ p }}</span> }
                </div>
              </td>
              <td role="cell" data-label="Qué se acordó">
                <div class="ac-celda">
                  <button type="button" class="ac-link" (click)="abrir(a)" [attr.aria-label]="'Ver el acuerdo: ' + a.description">{{ a.description }}</button>
                  <span class="ac-sub">{{ area(a.area) }}</span>
                </div>
              </td>
              <td role="cell" data-label="Proveedor">
                <div class="ac-celda">
                  <span>{{ proveedor(a) }}</span>
                  <span class="ac-sub">Reunión del {{ diaCorto(a.meeting_date) }}</span>
                </div>
              </td>
              <td role="cell" data-label="Responsable">
                <div class="ac-celda">
                  <span>{{ resp(a).quien }}</span>
                  @if (resp(a).sub; as s) { <span class="ac-sub">{{ s }}</span> }
                </div>
              </td>
              <td role="cell" data-label="Acciones">
                <div class="ac-acc">
                  @if (puedeAgendar() && puede(a, 'cumplir')) {
                    <button pButton type="button" class="p-button-sm p-button-text" (click)="abrirCierre(a, 'cumplir')"
                            [attr.aria-label]="'Marcar cumplido: ' + a.description">
                      <span class="p-button-label">Cumplido</span>
                    </button>
                  }
                </div>
              </td>
            </tr>
          </ng-template>
          <ng-template #emptymessage>
            <tr><td colspan="5" class="ac-nota">Ningún acuerdo con esos filtros.</td></tr>
          </ng-template>
        </p-table>
        @if (lista(); as l) {
          @if (vista() === 'abiertos' && l.abiertos.total > l.abiertos.acuerdos.length) {
            <p class="ac-nota ac-pie">Se ven los {{ l.abiertos.acuerdos.length }} que vencen primero de {{ l.abiertos.total }} abiertos: los filtros y el buscador miran sólo ésos.</p>
          }
          @if (vista() === 'cerrados' && l.cerrados.total > l.cerrados.acuerdos.length) {
            <p class="ac-nota ac-pie">Se ven los {{ l.cerrados.acuerdos.length }} cerrados más recientes de {{ l.cerrados.total }}.</p>
          }
        }
      </app-load-state>
      }

      <!-- ===== Detalle de un acuerdo ===== -->
      <app-side-peek [open]="!!sel()" (openChange)="!$event && sel.set(null)" [width]="520"
                     [title]="sel() ? proveedor(sel()!) : 'Acuerdo'"
                     [subtitle]="sel() ? area(sel()!.area) + ' · ' + plazo(sel()!) : null">
        @if (sel(); as a) {
          <div class="ac-peek">
            <section>
              <div class="ac-peek-estado">
                <p-tag [value]="etiqueta(a.situacion)" [severity]="sev(a.situacion)" />
                @if (a.status === 'in_progress') { <span class="ac-sub">Ya se está trabajando.</span> }
              </div>
              @if (puedeAgendar() && a.acciones.length) {
                <div class="ac-acc">
                  @if (puede(a, 'cumplir')) {
                    <button pButton type="button" class="p-button-sm" (click)="abrirCierre(a, 'cumplir')"><span class="p-button-label">Marcar cumplido</span></button>
                  }
                  @if (puede(a, 'iniciar')) {
                    <button pButton type="button" class="p-button-sm p-button-outlined" (click)="iniciar(a)" [disabled]="guardando()">
                      <span class="p-button-label">Marcar en curso</span>
                    </button>
                  }
                  @if (puede(a, 'editar')) {
                    <button pButton type="button" class="p-button-sm p-button-outlined p-button-secondary" (click)="editar(a)">
                      <span class="p-button-label">Editar</span>
                    </button>
                  }
                </div>
              }
            </section>

            <section>
              <h3>Qué se acordó</h3>
              <p class="ac-texto">{{ a.description }}</p>
            </section>

            <section>
              <h3>Responsable</h3>
              <p>{{ resp(a).quien }}</p>
              @if (resp(a).sub; as s) { <p class="ac-sub">{{ s }}: le aparece en su «Mi trabajo».</p> }
              <p class="ac-sub">Lo asignó {{ a.assigned_by || 'alguien sin nombre' }} el {{ diaLargo(fechaMx(a.assigned_at)) }}.</p>
            </section>

            <section>
              <h3>Fecha compromiso</h3>
              <p>{{ diaLargo(a.due_date) }} <span class="ac-sub ac-inline">({{ rel(a.due_date) }})</span></p>
            </section>

            <section>
              <h3>De la reunión</h3>
              <p>{{ proveedor(a) }} · {{ diaLargo(a.meeting_date) }}</p>
              <a class="ac-ir" [routerLink]="['/compras/citas']" [queryParams]="{ reunion: a.meeting_id }">Abrir la reunión en Citas (minuta y quién fue)</a>
              <!-- [PQ.3.13] Si para cumplirlo hace falta que el proveedor venga: se le piden horarios por WhatsApp. -->
              @if (puedeAgendar() && (a.status === 'pending' || a.status === 'in_progress')) {
                <a class="ac-ir" [routerLink]="['/compras/citas']" [queryParams]="pedirVisita(a)">Pedir visita al proveedor por WhatsApp</a>
              }
            </section>

            <!-- [PQ.3.10.2] El de Mercadotecnia, ligado a su MKTN001 (DC55). Se cumple a mano, con nota (DC56). -->
            @if (a.area === 'marketing') {
              <section class="ac-mktn">
                <h3>Su MKTN001 (Mercadotecnia)</h3>
                @if (a.mktn001; as m) {
                  <p class="ac-mktn-titulo">{{ mktnTitulo(m) }}</p>
                  <p class="ac-sub">{{ vigenciaMktn(m) }} · {{ proveedorMktn(m) }}</p>
                  @if (m.mecanica) { <p class="ac-texto">{{ m.mecanica }}</p> }
                  @if (m.borrado) { <p class="ac-aviso-mktn" role="status">Mercadotecnia lo borró: la liga se conserva para que se sepa con qué se cumplía.</p> }
                  <p class="ac-sub">Lo ligó {{ m.linked_by || 'alguien sin nombre' }} el {{ diaLargo(fechaMx(m.linked_at)) }}.</p>
                  <div class="ac-acc">
                    @if (puedeVerMkt()) { <a class="ac-ir" routerLink="/mkt/acuerdos">Abrir Promociones MKT (búscalo por su folio)</a> }
                    @if (puedeAgendar()) {
                      <button pButton type="button" class="p-button-sm p-button-text p-button-secondary" (click)="quitarLiga(a)" [disabled]="guardando()">
                        <span class="p-button-label">Quitar la liga</span>
                      </button>
                    }
                  </div>
                } @else if (ligaError()) {
                  <p class="ac-error" role="alert">{{ ligaError() }}</p>
                  <button pButton type="button" class="p-button-sm p-button-text" (click)="cargarLiga(a)"><span class="p-button-label">Reintentar</span></button>
                } @else if (liga(); as l) {
                  <p>Sin MKTN001 ligado.</p>
                  @if (sinCandidatos(l); as porque) {
                    <p class="ac-sub">{{ porque }}</p>
                  } @else if (puedeAgendar()) {
                    <p class="ac-sub">{{ l.candidatos.total === 1 ? 'Hay 1 MKTN001 que se puede ligar.' : 'Hay ' + l.candidatos.total + ' MKTN001 que se pueden ligar.' }}</p>
                    <div class="ac-acc">
                      <button pButton type="button" class="p-button-sm p-button-outlined" (click)="abrirLiga()"><span class="p-button-label">Ligar su MKTN001</span></button>
                    </div>
                  } @else {
                    <p class="ac-sub">Lo liga quien agenda Citas.</p>
                  }
                } @else {
                  <p class="ac-sub">Buscando sus MKTN001…</p>
                }
              </section>
            }

            @if (a.closing_note) {
              <section>
                <h3>{{ a.status === 'done' ? 'Cómo se cumplió' : 'Por qué se canceló' }}</h3>
                <p class="ac-texto">{{ a.closing_note }}</p>
                <p class="ac-sub">Lo cerró {{ a.closed_by || 'alguien sin nombre' }}{{ a.closed_at ? ' el ' + diaLargo(fechaMx(a.closed_at)) : '' }}.</p>
              </section>
            }

            @if (puedeAgendar() && puede(a, 'cancelar')) {
              <section class="ac-peek-baja">
                <button pButton type="button" class="p-button-sm p-button-text ac-btn-bad" (click)="abrirCierre(a, 'cancelar')">
                  <span class="p-button-label">Cancelar el acuerdo</span>
                </button>
              </section>
            }
          </div>
        }
      </app-side-peek>

      <!-- ===== Cumplir o cancelar: siempre con nota ===== -->
      <p-dialog [visible]="dlgCierre()" (visibleChange)="dlgCierre.set($event)" [modal]="true" [draggable]="false" [style]="{ width: 'min(32rem, 96vw)' }"
                [header]="cierre() === 'cumplir' ? 'Marcar como cumplido' : 'Cancelar el acuerdo'" [pt]="ptDialogo">
        <div class="ac-form">
          @if (acuerdoCierre(); as a) { <p class="ac-sub">{{ a.description }} · {{ proveedor(a) }}</p> }
          <label class="ac-label" for="ac-nota">{{ cierre() === 'cumplir' ? 'Cómo se cumplió' : 'Por qué ya no procede' }}</label>
          <textarea pTextarea id="ac-nota" rows="3" [(ngModel)]="fNota" [maxlength]="maxNota"></textarea>
          <p class="ac-nota">Queda con la nota, quién y cuándo, y ya no se reabre: si hace falta otro, se captura en la siguiente reunión.</p>
          @if (errorDlg()) { <p class="ac-error" role="alert">{{ errorDlg() }}</p> }
        </div>
        <ng-template #footer>
          <button pButton type="button" class="p-button-text p-button-secondary" (click)="dlgCierre.set(false)"><span class="p-button-label">Cerrar sin guardar</span></button>
          <button pButton type="button" [class.ac-btn-bad-solid]="cierre() === 'cancelar'" (click)="guardarCierre()" [disabled]="!fNota.trim() || guardando()">
            <span class="p-button-label">{{ guardando() ? 'Guardando…' : (cierre() === 'cumplir' ? 'Marcar cumplido' : 'Cancelar el acuerdo') }}</span>
          </button>
        </ng-template>
      </p-dialog>

      <!-- ===== [PQ.3.10.2] Ligar su MKTN001 ===== -->
      <p-dialog [visible]="dlgLiga()" (visibleChange)="dlgLiga.set($event)" [modal]="true" [draggable]="false" [style]="{ width: 'min(40rem, 96vw)' }"
                header="Ligar su MKTN001" [pt]="ptDialogo">
        <div class="ac-form">
          @if (sel(); as a) { <p class="ac-sub">{{ a.description }} · {{ proveedor(a) }}</p> }
          @if (liga(); as l) {
            <input pInputText type="search" class="ac-buscar-mktn" [ngModel]="qMktn()" (ngModelChange)="qMktn.set($event)"
                   placeholder="Buscar folio, proveedor o mecánica" aria-label="Buscar MKTN001" autocomplete="off" />
            <div class="ac-mktn-lista" role="radiogroup" aria-label="MKTN001 que se pueden ligar">
              @for (m of candidatos(); track m.id) {
                <label class="ac-mktn-op" [class.ac-mktn-op-sel]="elegido() === m.id">
                  <input type="radio" name="ac-mktn" [value]="m.id" [checked]="elegido() === m.id" (change)="elegido.set(m.id)" />
                  <span class="ac-mktn-op-txt">
                    <span class="ac-mktn-titulo">{{ mktnTitulo(m) }}</span>
                    <span class="ac-sub">{{ vigenciaMktn(m) }} · {{ proveedorMktn(m) }}</span>
                    <span class="ac-mktn-mecanica">{{ m.mecanica }}</span>
                  </span>
                </label>
              } @empty {
                <p class="ac-sub">Ninguno coincide con «{{ qMktn() }}».</p>
              }
            </div>
            @if (l.candidatos.total > l.candidatos.mktn.length) {
              <p class="ac-nota">Se ven los {{ l.candidatos.mktn.length }} negociados más recientes de {{ l.candidatos.total }}.</p>
            }
            @if (fuera(l); as f) { <p class="ac-nota">No se ofrecen: {{ f }}.</p> }
            <p class="ac-nota">El acuerdo se sigue cumpliendo a mano, con su nota: la liga dice con qué MKTN001 se cumple.</p>
          }
          @if (errorLiga()) { <p class="ac-error" role="alert">{{ errorLiga() }}</p> }
        </div>
        <ng-template #footer>
          <button pButton type="button" class="p-button-text p-button-secondary" (click)="dlgLiga.set(false)"><span class="p-button-label">Cerrar sin guardar</span></button>
          <button pButton type="button" (click)="ligarElegido()" [disabled]="!elegido() || guardando()">
            <span class="p-button-label">{{ guardando() ? 'Guardando…' : 'Ligar' }}</span>
          </button>
        </ng-template>
      </p-dialog>

      <app-acuerdo-form (guardado)="recargar($event)" />
    </div>
  `,
  styleUrls: ['./compras-acuerdos.component.css'],
})
export class ComprasAcuerdosComponent implements OnInit {
  readonly tabs = PROVEEDORES_TABS;
  private readonly api = inject(AcuerdosProveedoresService);
  private readonly perms = inject(PermissionsService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly form = viewChild.required(AcuerdoFormComponent);

  readonly puedeAgendar = this.perms.has$(Permission.COMPRAS_CITAS_AGENDAR);
  readonly maxNota = MAX_NOTA_CIERRE_ACUERDO;
  readonly ptDialogo = ptDialogoTactil();

  // ── La lista ─────────────────────────────────────────────────────────────────────────────────
  readonly lista = signal<ListaAcuerdos | null>(null);
  readonly cargando = signal(true);
  readonly error = signal<string | null>(null);
  readonly cargadoEn = signal<Date | null>(null);
  /** `[PQ.3.11]` La lista de acuerdos o el plan de trabajo del año (`?modo=plan&anio=`). */
  readonly modo = signal<'acuerdos' | 'plan'>('acuerdos');
  readonly opcionesModo: SegOption[] = [{ label: 'Acuerdos', value: 'acuerdos' }, { label: 'Plan de trabajo', value: 'plan' }];
  /** El año que pidió el enlace; el plan lo lee al nacer. */
  anioPedido: number | null = null;
  readonly vista = signal<VistaAcuerdos>('abiertos');
  readonly de = signal<DeQuien>('todos');
  readonly filtroArea = signal<AreaAcuerdo | 'todas'>('todas');
  readonly situacion = signal<SituacionAcuerdo | null>(null);
  readonly q = signal('');
  readonly aviso = signal<string | null>(null);
  readonly errorAccion = signal<string | null>(null);
  readonly guardando = signal(false);
  /** El acuerdo que pidió el enlace (`?acuerdo=`), para abrirlo cuando llegue la lista. */
  private pedido: string | null = null;

  private readonly yo = computed(() => this.auth.user()?.sub ?? null);
  readonly hoy = computed(() => this.lista()?.hoy ?? '');

  /** La vista elegida, sin el filtro de área (para contar por área). */
  private readonly deLaVista = computed(() => {
    const l = this.lista();
    if (!l) return [] as AcuerdoVista[];
    return filtrarAcuerdos(l, { vista: this.vista(), de: this.de(), area: null, situacion: this.situacion(), q: '', yo: this.yo() });
  });
  readonly filtrados = computed(() => {
    const l = this.lista();
    if (!l) return [] as AcuerdoVista[];
    const area = this.filtroArea();
    return filtrarAcuerdos(l, { vista: this.vista(), de: this.de(), area: area === 'todas' ? null : area, situacion: this.situacion(), q: this.q(), yo: this.yo() });
  });
  readonly vacio = computed(() => {
    const l = this.lista();
    if (!l) return false;
    return (this.vista() === 'abiertos' ? l.abiertos.total : l.cerrados.total) === 0;
  });
  readonly vacioTitulo = computed(() => (this.vista() === 'abiertos' ? 'Sin acuerdos abiertos' : 'Ningún acuerdo cerrado todavía'));
  readonly vacioPista = computed(() => (this.vista() === 'abiertos'
    // `[PQ.3.10.1]` El camino completo, porque «ve a Citas» solo no alcanzaba: en Citas no se veía dónde se crea.
    ? 'Un acuerdo sale de una reunión que ya pasó: en Citas ábrela, escribe su minuta y en su detalle aparece «Capturar acuerdo». Las reuniones que ya pasaron sin minuta están en Citas › Sin minuta.'
    : 'Cuando un acuerdo se cumpla o se cancele, queda aquí con su nota.'));
  readonly respuestaTexto = computed(() => (this.lista() ? respuestaAcuerdos(this.lista()!) : ''));

  readonly kpis = computed<MetricStripItem[]>(() => {
    const l = this.lista();
    if (!l) return [];
    const s = l.abiertos.por_situacion;
    return [
      { label: 'Vencidos', value: s.vencido, format: 'number', tone: s.vencido ? 'bad' : 'muted', drill: 'vencido', drillLabel: 'Ver los acuerdos vencidos' },
      { label: 'Vencen hoy', value: s.vence_hoy, format: 'number', tone: s.vence_hoy ? 'warn' : 'muted', drill: 'vence_hoy', drillLabel: 'Ver los que vencen hoy' },
      { label: 'Esta semana', value: s.esta_semana, format: 'number', tone: 'default', drill: 'esta_semana', drillLabel: 'Ver los que vencen esta semana' },
      { label: 'Al día', value: s.al_dia, format: 'number', tone: 'muted', drill: 'al_dia', drillLabel: 'Ver los que vencen después' },
      { label: 'Cerrados', value: l.cerrados.total, format: 'number', tone: 'muted', drill: 'cerrados', drillLabel: 'Ver los cumplidos y cancelados' },
    ];
  });

  readonly opcionesVista = computed<SegOption[]>(() => {
    const l = this.lista();
    return [
      { label: 'Abiertos', value: 'abiertos', count: l ? l.abiertos.total : undefined },
      { label: 'Cerrados', value: 'cerrados', count: l ? l.cerrados.total : undefined },
    ];
  });
  readonly opcionesDe = computed<SegOption[]>(() => {
    const l = this.lista();
    return [
      { label: 'Todos', value: 'todos' },
      { label: 'Míos', value: 'mios', count: l ? cuantosMios(l, this.vista(), this.yo()) : undefined },
    ];
  });
  readonly opcionesArea = computed(() => {
    const c = conteoPorArea(this.deLaVista());
    return [
      { label: `Todas las áreas (${this.deLaVista().length})`, value: 'todas' },
      ...AREAS_ACUERDO.map((a) => ({ label: `${ETIQUETA_AREA_ACUERDO[a]} (${c[a]})`, value: a })),
    ];
  });

  // ── El detalle y el cierre ───────────────────────────────────────────────────────────────────
  readonly sel = signal<AcuerdoVista | null>(null);
  readonly dlgCierre = signal(false);
  readonly cierre = signal<'cumplir' | 'cancelar'>('cumplir');
  readonly acuerdoCierre = signal<AcuerdoVista | null>(null);
  readonly errorDlg = signal<string | null>(null);
  fNota = '';

  // ── `[PQ.3.10.2]` Su MKTN001: se lee al abrir un acuerdo de Mercadotecnia sin liga (con liga, ya vino en la lista) ──
  /** Quien puede entrar a Promociones MKT (las llaves de su ruta). */
  readonly puedeVerMkt = this.perms.hasAny$(Permission.MKT_AGREEMENTS_VER, Permission.MKT_AGREEMENTS_GESTIONAR, Permission.MKT_AGREEMENT_EVIDENCE_SUBIR);
  readonly liga = signal<LigaMktn | null>(null);
  readonly ligaError = signal<string | null>(null);
  readonly dlgLiga = signal(false);
  readonly elegido = signal<string | null>(null);
  readonly qMktn = signal('');
  readonly errorLiga = signal<string | null>(null);
  readonly candidatos = computed(() => filtrarMktn(this.liga()?.candidatos.mktn ?? [], this.qMktn()));
  readonly mktnTitulo = mktnTitulo;
  readonly vigenciaMktn = vigenciaMktn;
  readonly proveedorMktn = proveedorMktn;
  readonly sinCandidatos = sinCandidatosEnPalabras;
  fuera = (l: LigaMktn) => fueraEnPalabras(l.fuera);
  /** `[PQ.3.13]` Pedir visita por WhatsApp para este acuerdo: el proveedor, el acuerdo y lo acordado como motivo. */
  pedirVisita = (a: AcuerdoVista) => enlacePedirVisita({ supplier_code: a.supplier_code, nombre: a.supplier_name, acuerdo: a.id, motivo: a.description });

  constructor() {
    // Otro acuerdo abierto (o el mismo, releído): su liga, no la del anterior.
    effect(() => {
      const a = this.sel();
      untracked(() => {
        this.liga.set(null);
        this.ligaError.set(null);
        if (a && a.area === 'marketing' && !a.mktn001) this.cargarLiga(a);
      });
    });
  }

  // ── Lo que la plantilla pone en palabras ─────────────────────────────────────────────────────
  readonly diaCorto = diaCorto;
  readonly diaLargo = diaLargo;
  readonly fechaMx = fechaMx;
  readonly area = areaAcuerdo;
  readonly proveedor = proveedorDelAcuerdo;
  readonly resp = responsableEnPalabras;
  etiqueta = (s: SituacionAcuerdo) => ETIQUETA_SITUACION_ACUERDO[s];
  sev = (s: SituacionAcuerdo) => SEVERIDAD_ACUERDO[s];
  plazo = (a: AcuerdoVista) => plazoEnPalabras(a, this.hoy());
  aparte = (a: AcuerdoVista) => plazoAparte(a, this.hoy());
  rel = (fecha: string) => relativo(fecha, this.hoy() || fecha);
  puede = (a: AcuerdoVista, x: AccionAcuerdo) => a.acciones.indexOf(x) >= 0;

  ngOnInit(): void {
    const p = this.route.snapshot.queryParamMap;
    if (p.get('de') === 'mios') this.de.set('mios');
    // `[PQ.3.9]` La ficha de Revisión lleva a los acuerdos de su proveedor con el buscador puesto (`?q=<clave>`).
    const q = (p.get('q') ?? '').trim();
    if (q) this.q.set(q);
    this.pedido = p.get('acuerdo');
    // `[PQ.3.11]` `?modo=plan&anio=2027` abre el plan de trabajo de ese año.
    if (p.get('modo') === 'plan') {
      this.modo.set('plan');
      const y = Number(p.get('anio'));
      this.anioPedido = Number.isInteger(y) && y > 0 ? y : null;
    }
    this.cargar();
  }

  /** `[PQ.3.11]` Cambia entre la lista y el plan, y lo deja en la dirección (para volver o compartirla). */
  cambiarModo(v: string): void {
    if (v !== 'acuerdos' && v !== 'plan') return;
    this.modo.set(v);
    void this.router.navigate([], { queryParams: { modo: v === 'plan' ? 'plan' : null, anio: null }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  /** «Ver sus acuerdos en la lista» desde el plan: la lista con el buscador puesto en la clave (abiertos y cerrados). */
  verAcuerdosDe(codigo: string): void {
    this.q.set(codigo);
    this.situacion.set(null);
    this.cambiarModo('acuerdos');
  }

  cargar(): void {
    this.cargando.set(true);
    this.error.set(null);
    this.api.lista().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (l) => {
        this.lista.set(l);
        this.cargando.set(false);
        this.cargadoEn.set(new Date());
        this.refrescarSeleccion(l);
      },
      error: (e) => { this.error.set(motivoHttp(e, 'leer los acuerdos')); this.cargando.set(false); },
    });
  }

  /** Tras leer: el acuerdo que pidió el enlace, o el que estaba abierto (con sus datos nuevos). */
  private refrescarSeleccion(l: ListaAcuerdos): void {
    const id = this.pedido ?? this.sel()?.id ?? null;
    if (!id) return;
    const abierto = l.abiertos.acuerdos.find((a) => a.id === id);
    const cerrado = l.cerrados.acuerdos.find((a) => a.id === id);
    if (this.pedido) {
      this.pedido = null;
      if (cerrado) this.vista.set('cerrados');
      if (!abierto && !cerrado) this.aviso.set('Ese acuerdo no está entre los que se cargaron (puede ser un cerrado viejo).');
    }
    this.sel.set(abierto ?? cerrado ?? null);
  }

  cambiarVista(v: string): void {
    if (v !== 'abiertos' && v !== 'cerrados') return;
    this.vista.set(v);
    this.situacion.set(null);
  }

  irA(clave: string): void {
    if (clave === 'cerrados') { this.cambiarVista('cerrados'); return; }
    this.vista.set('abiertos');
    this.situacion.set(clave as SituacionAcuerdo);
  }

  irACitas(): void {
    void this.router.navigate(['/compras/citas']);
  }

  abrir(a: AcuerdoVista): void {
    this.sel.set(a);
  }

  recargar(mensaje: string): void {
    this.aviso.set(mensaje);
    this.errorAccion.set(null);
    this.cargar();
  }

  editar(a: AcuerdoVista): void {
    this.form().editar(a, {
      meetingId: a.meeting_id, meetingDate: a.meeting_date, proveedor: proveedorDelAcuerdo(a),
      organizador: a.area === 'supplier' ? a.assigned_to.nombre : null,
    });
  }

  iniciar(a: AcuerdoVista): void {
    if (this.guardando()) return;
    this.guardando.set(true);
    this.errorAccion.set(null);
    this.api.iniciar(a.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => { this.guardando.set(false); this.recargar('El acuerdo quedó en curso.'); },
      error: (e) => { this.guardando.set(false); this.errorAccion.set(motivoHttp(e, 'marcar el acuerdo en curso')); },
    });
  }

  abrirCierre(a: AcuerdoVista, accion: 'cumplir' | 'cancelar'): void {
    this.acuerdoCierre.set(a);
    this.cierre.set(accion);
    this.fNota = '';
    this.errorDlg.set(null);
    this.dlgCierre.set(true);
  }

  guardarCierre(): void {
    const a = this.acuerdoCierre();
    if (!a || !this.fNota.trim() || this.guardando()) return;
    const cumplir = this.cierre() === 'cumplir';
    this.guardando.set(true);
    this.errorDlg.set(null);
    const peticion = cumplir ? this.api.cumplir(a.id, this.fNota) : this.api.cancelar(a.id, this.fNota);
    peticion.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.guardando.set(false);
        this.dlgCierre.set(false);
        this.recargar(cumplir ? 'Acuerdo cumplido: queda con su nota en «Cerrados».' : 'Acuerdo cancelado: queda con su nota en «Cerrados».');
      },
      error: (e) => { this.guardando.set(false); this.errorDlg.set(motivoHttp(e, cumplir ? 'marcar el acuerdo cumplido' : 'cancelar el acuerdo')); },
    });
  }

  // ── `[PQ.3.10.2]` Su MKTN001 ────────────────────────────────────────────────────────────────────────────────────

  cargarLiga(a: AcuerdoVista): void {
    this.ligaError.set(null);
    this.api.liga(a.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      // Si mientras tanto se abrió otro acuerdo, esta respuesta ya no es suya.
      next: (l) => { if (this.sel()?.id === l.acuerdo_id) this.liga.set(l); },
      error: (e) => { if (this.sel()?.id === a.id) this.ligaError.set(motivoHttp(e, 'leer sus MKTN001')); },
    });
  }

  abrirLiga(): void {
    const l = this.liga();
    this.qMktn.set('');
    this.errorLiga.set(null);
    // Con uno solo, ya viene elegido: un clic menos (sigue pidiendo «Ligar»).
    this.elegido.set(l && l.candidatos.mktn.length === 1 ? l.candidatos.mktn[0].id : null);
    this.dlgLiga.set(true);
  }

  ligarElegido(): void {
    const a = this.sel();
    const id = this.elegido();
    if (!a || !id || this.guardando()) return;
    const m = this.liga()?.candidatos.mktn.find((x) => x.id === id);
    this.guardando.set(true);
    this.errorLiga.set(null);
    this.api.ligar(a.id, id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.guardando.set(false);
        this.dlgLiga.set(false);
        this.recargar(`Quedó ligado al MKTN001 ${m?.folio ?? 'en borrador'}. El acuerdo se cumple a mano, con su nota.`);
      },
      error: (e) => { this.guardando.set(false); this.errorLiga.set(motivoHttp(e, 'ligar el MKTN001')); },
    });
  }

  quitarLiga(a: AcuerdoVista): void {
    if (this.guardando()) return;
    const folio = a.mktn001?.folio ?? 'en borrador';
    this.guardando.set(true);
    this.errorAccion.set(null);
    this.api.quitarLiga(a.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => { this.guardando.set(false); this.recargar(`Se quitó la liga con el MKTN001 ${folio}.`); },
      error: (e) => { this.guardando.set(false); this.errorAccion.set(motivoHttp(e, 'quitar la liga con el MKTN001')); },
    });
  }
}
