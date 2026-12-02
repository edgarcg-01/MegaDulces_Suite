import { palabraDeUnidad } from '../pages/conteo-niveles';
import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpErrorResponse } from '@angular/common/http';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { interval, type Observable } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { TagModule } from 'primeng/tag';
import { SelectModule } from 'primeng/select';
import { MultiSelectModule } from 'primeng/multiselect';
import { InputTextModule } from 'primeng/inputtext';
import { InputNumberModule } from 'primeng/inputnumber';
import { DialogModule } from 'primeng/dialog';
import { DrawerModule } from 'primeng/drawer';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { TableModule } from 'primeng/table';
import { InventoryTrailComponent } from './inventory-trail.component'; // [ICR.Z.A3] rastro por renglón (G)
import { InventorySinNombreAvisoComponent } from './inventory-sin-nombre-aviso.component'; // [ICR.Z1.17] productos sin nombre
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
  TEXTO_CORTO,
  anaquelesDelMapa,
  avisosAfirmables,
  enMisZonas,
  ICONO_ESTADO,
  conteoTermino,
  edadDelDato,
  lineasDeAvance,
  nombreDelConteo,
  queHacerAhora,
  textoDeConteos,
  porQueNoFijar,
  recontadorPara,
  textoSinCapturas,
  unidadEnPalabras,
  listaEnPalabras,
  MINUTOS_DETENIDO,
  minutosConHoraDelTelefono,
  textoDelNivel,
  textoDelTipo,
  llegoTarde,
  haceCuanto,
  vueltaUnoTermino,
  type AnaquelDelMapa,
  type EstadoAnaquel,
  type FilaDeCola,
  type Lectura,
} from './inventory-supervisor-panel.logic';
import { AuthService } from '../../../core/services/auth.service';
import {
  InventorySupervisorLecturaApi,
  type CapturasEnVivo,
  type DesgloseDelAnaquel,
  type EstadoDelNivel,
  type GenteDelFolio,
  type PersonaDelPiso,
  type ProductoDelMapa,
  type TramoDelRecorrido,
  type VueltaDelDesglose,
} from './inventory-supervisor-lectura.api';

/** `[ICR.UI.J]` Cuánto se queda a la vista el resultado de una acción que salió bien. */
export const MS_MENSAJE = 5_000;
/** `[ICR.UI.J]` El motivo con que se abre «Cuántas piezas trae la caja» (si el catálogo lo trae). */
export const MOTIVO_CAJA_SIN_PIEZAS = 'unidad_costo';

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
 *     44 px en táctil (tableta de pie). Se refresca solo cada 30 s; la píldora dice la edad y,
 *     con el dato viejo, una línea «Dato de hace N min» con «Actualizar» (`[ICR.UI.J]`).
 *     ⛔ Una lectura fallida (cola, cajas sin piezas) se dice y deja «—»: nunca ceros ni «nada
 *     pendiente». El resultado de cada acción va junto a su botón.
 *  4. **Ligas**: la cola (agente A) da el tablero; la compuerta (este frente) da las condiciones;
 *     «Fijar a mano» usa el resolver del folio con su motivo; el rastro de un producto lo construye
 *     otro frente (`…/items/:id/trail`): aquí NO se pinta todavía (se declara).
 *  5. **¿Le toca?** Sí: es el supervisor de zona (ve sólo la suya) y el capitán (ve todas y firma).
 *
 * Primario = el veredicto de la compuerta y el avance de la vuelta · secundario = «Atiende ahora» y
 * el mapa · terciario = personas, listas y firmas.
 *
 * ── NO MEDIDO, dicho en pantalla ────────────────────────────────────────────────────────────
 * Capturas sin subir (viven en el teléfono) y códigos no reconocidos: el servidor no los ve.
 * `[ICR.UI.S]` Ya se publican (`…/supervisor/people`, `…/supervisor/rack/:id[/live]`): nivel por
 * nivel, capturas por hora, recorrido y minutos por la hora del TELÉFONO; cada lectura pasa por
 * `inventory-supervisor-lectura.normalizar.ts` y, si falla o llega sin forma, se dice en su sección.
 */
@Component({
  selector: 'app-inventory-supervisor-panel',
  standalone: true,
  imports: [
    DatePipe, FormsModule, ButtonModule, TagModule, SelectModule, MultiSelectModule, InputTextModule, InputNumberModule, DialogModule,
    LoadStateComponent, SegmentedComponent, TableModule, DrawerModule, NgTemplateOutlet,
    InventoryTrailComponent, InventorySinNombreAvisoComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="sp" aria-label="Supervisión del conteo">
      <!-- (1) Ancla, fija arriba (contrato §2.1): folio, zona, en qué conteo va y la edad del dato.
           [ICR.UI.J] Sin «Al día · hh:mm:ss»: la edad se dice siempre, y pasado 60 s en rojo y con
           [Actualizar]. -->
      <div class="sp-ancla">
        <div class="sp-ancla-1">
          <!-- [ICR.UI.11] Sin repetir el folio: el título de la página ya lo dice. -->
          <span class="sp-zona">
            @if (compuerta()?.alcance?.rol === 'capitan') { Capitán · todas las zonas }
            @else if (compuerta()?.alcance?.zonas; as zs) { Tu zona: {{ rotulosZonas(zs) }} }
            @else { Sin zona asignada · ves toda la tienda }
          </span>
          <span class="sp-vuelta">{{ lecturaCola() === 'ok' ? textoConteos() : 'Conteo: —' }}</span>
        </div>
        <p class="sp-edad" [class.sp-edad--vieja]="edad().viejo" role="status">
          @if (edad().viejo) { <i class="pi pi-exclamation-triangle" aria-hidden="true"></i> }
          {{ edad().texto }}
          @if (edad().viejo) {
            <button pButton type="button" size="small" severity="secondary" [outlined]="true" class="sp-btn" (click)="cargar()" [disabled]="cargando()"><span class="p-button-label">Actualizar</span></button>
          }
        </p>
      </div>
      @if (lecturaCola() === 'error') {
        <p class="sp-falla" role="alert">No se pudo leer la cola de anaqueles.
          <button pButton type="button" size="small" severity="secondary" [outlined]="true" class="sp-btn" (click)="cargar()" [disabled]="cargando()"><span class="p-button-label">Reintentar</span></button>
        </p>
      }
      @if (lecturaSinEq() === 'error') {
        <p class="sp-falla" role="alert">No se pudo leer qué productos se contaron en otra unidad.
          <button pButton type="button" size="small" severity="secondary" [outlined]="true" class="sp-btn" (click)="cargar()" [disabled]="cargando()"><span class="p-button-label">Reintentar</span></button>
        </p>
      }
      @if (compuerta()?.alcance?.aviso; as aviso) { <p class="sp-aviso" role="note">{{ aviso }}</p> }
      <!-- ⛔ [ICR.UI.9] Edgar, 2-dic: «todo se reparte automáticamente; el supervisor sólo visualiza y
           resuelve discrepancias». Repartir zonas NO va en esta pantalla. -->
      @if (puedeElegirZona()) {
        <app-segmented [options]="opcionesZona()" [value]="zonaElegida()" (valueChange)="zonaElegida.set($event)" ariaLabel="Zona que se muestra" />
      }
      @if (msg('general'); as m) { <p class="sp-msg" [class.sp-msg--mal]="m.mal" role="status">{{ m.texto }}</p> }

      <app-load-state [loading]="cargando() && !compuerta()" [error]="error()" [isEmpty]="false" (retry)="cargar()">
        @if (compuerta(); as c) {
          <!--
            ⭐⭐ [ICR.UI.11] JERARQUÍA (Edgar, prueba de campo 2-dic: «qué necesita ver, qué tamaño, qué
            prioridad; la menor cantidad de scroll, nada de saturación»). El supervisor sólo MIRA y
            RESUELVE. (1) Una franja grande con el estado: «N cosas por resolver» o «Todo en orden»,
            contando TODO (también lo anotado sin nombre). (2) Lo que resolver, un renglón y un botón
            cada uno. (3) El mapa con el avance en su título. Lo demás, plegado.
          -->
          <p class="sp-estado" [class.sp-estado--pendiente]="porResolver() > 0" role="status">
            @if (porResolver() > 0) {
              <i class="pi pi-exclamation-circle" aria-hidden="true"></i>
              <span><b>{{ porResolver() }}</b> {{ porResolver() === 1 ? 'cosa por resolver' : 'cosas por resolver' }}</span>
            } @else {
              @if (lecturaCola() === 'ok' && afirmable()) { <i class="pi pi-check-circle" aria-hidden="true"></i> }
              <span>{{ queHacer() }}</span>
            }
          </p>

          <div class="sp-bloque sp-resolver">
            <h3 class="sr-only">Por resolver</h3>
            <!-- [ICR.Z1.17] Lo anotado sin nombre pasaría a cero: primero, con su botón. -->
            <app-inventory-sin-nombre-aviso [countId]="countId()" (cuantos)="sinNombreN.set($event)" />
            @if (lecturaCola() !== 'ok') {
              <p class="sp-nada" [attr.aria-label]="lecturaCola() === 'error' ? 'Sin dato: no se pudo leer la cola' : 'Leyendo la cola'">—</p>
            } @else if (avisos().length) {
              <ul class="sp-avisos">
                @for (a of avisosVisibles(); track a.clave) {
                  <li class="sp-aviso-fila">
                    <span class="sp-aviso-txt"><b>{{ a.titulo }}</b> · {{ a.detalle }}</span>
                    <button pButton type="button" severity="secondary" [outlined]="true" class="sp-btn" (click)="a.accion()"><span class="p-button-label">{{ a.boton }}</span></button>
                  </li>
                }
              </ul>
              @if (avisos().length > maxAvisos && !todosLosAvisos()) {
                <button pButton type="button" size="small" [text]="true" class="sp-btn" (click)="todosLosAvisos.set(true)"><span class="p-button-label">Ver {{ avisos().length - maxAvisos }} {{ avisos().length - maxAvisos === 1 ? 'aviso más' : 'avisos más' }}</span></button>
              }
              @if (!afirmable()) { <p class="sp-nomedido">Puede faltar algo: no se pudo leer todo.</p> }
            } @else if (afirmable()) {
              <!-- [ICR.UI.11] La franja de arriba ya dice «Todo en orden». -->
            } @else {
              <p class="sp-nada" aria-label="Sin dato: no se pudo leer todo">—</p>
            }
          </div>

          <!-- (7) La compuerta sube a principal cuando se acabaron los anaqueles del conteo. -->
          @if (compuertaPrincipal()) { <ng-container *ngTemplateOutlet="compuertaTpl; context: { $implicit: c }" /> }

          <!-- (4)+(5) [ICR.UI.11] El avance VA EN el título del mapa: dos números, no un bloque. Cada
               cuadro: anaquel, estado corto e ícono, y quién lo tiene (así la tabla de personas sobra). -->
          <div class="sp-bloque">
            <h3 class="sp-h">Anaqueles de {{ alcanceTexto() }}</h3>
            @if (lecturaCola() !== 'ok') { <p class="sp-nada" aria-label="Sin dato">—</p> }
            @else {
              <p class="sp-avance">
                @for (l of lineasAvance(); track $index) { <span class="sp-avance-l">{{ l.antes }}<b>{{ l.cifra }}</b>{{ l.despues }}</span> }
              </p>
              @if (vueltaUnoLista()) {
                <p class="sp-listo" role="status"><i class="pi pi-check-circle" aria-hidden="true"></i> Se acabó el primer conteo: ya pueden comer por turnos.</p>
              }
              @for (z of zonasDelMapa(); track z) {
                <h4 class="sp-h4">{{ rotuloZona(z) }}</h4>
                <ul class="sp-mapa">
                  @for (a of anaquelesDeZona(z); track a.codigo) {
                    <li>
                      <button type="button" class="sp-rack" [class]="'sp-rack sp-e-' + a.estado" (click)="abrirAnaquel(a.id)"
                              [attr.aria-label]="'Anaquel ' + a.codigo + ': ' + textoEstado(a.estado) + '. Ver el detalle'">
                        <span class="sp-rack-cod">{{ a.codigo }}</span>
                        <span class="sp-rack-est"><i [class]="'pi ' + iconoEstado(a.estado)" aria-hidden="true"></i> {{ textoCorto(a.estado) }}</span>
                        @if (a.quien && (a.estado === 'v1_en_curso' || a.estado === 'v2_en_curso' || a.estado === 'detenido')) {
                          <span class="sp-rack-quien">{{ primerNombre(a.quien) }}</span>
                        }
                      </button>
                    </li>
                  }
                </ul>
              }
              <p class="sp-nomedido">Toca un anaquel para ver quién lo tiene y qué falta.</p>
            }
          </div>

          <!-- (6) Tu gente. [ICR.UI.S] Con GET …/supervisor/people: anaquel y nivel, ritmo, última
               captura por la hora del TELÉFONO; toque en el nombre → su recorrido de hoy. Si esa
               lectura falla, se dice y queda la lista de la cola (lo que sí se sabe). -->
          <!-- [ICR.UI.11] Plegado: quién está en qué anaquel ya lo dicen los cuadros del mapa; quien se
               detuvo sale arriba, en lo que resolver. Aquí, el detalle por persona a un toque. -->
          <details class="sp-det sp-gente-det">
          <summary>Personas contando y su recorrido</summary>
          <div class="sp-bloque">
            <h3 class="sp-h sr-only">Tu gente</h3>
            @if (lecturaGente() === 'ok' && piso(); as g) {
              @if (g.personas.length) {
                <table class="sp-tabla sp-gente">
                  <thead><tr><th scope="col">Quién</th><th scope="col">Dónde está</th><th scope="col" class="sp-num">Última captura</th></tr></thead>
                  <tbody>
                    @for (p of g.personas; track p.user_id) {
                      <tr>
                        <td><button type="button" class="sp-link sp-link-44" (click)="abrirPersona(p.user_id)" [attr.aria-label]="'Ver el recorrido de ' + p.nombre">{{ p.nombre }}</button></td>
                        <td>
                          @if (p.ahora; as a) {
                            {{ a.codigo }}{{ a.nivel ? ' · nivel ' + (a.nivel.nivel ?? a.nivel.codigo) : '' }}{{ a.ayuda ? ' (ayuda)' : '' }}
                          } @else { <span class="sp-tenue">sin anaquel</span> }
                        </td>
                        <td class="sp-num">
                          @if (minutosDe(p); as m) { hace {{ m.minutos }} min }
                          @else { <span class="sp-tenue">ninguna todavía</span> }
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
                <p class="sp-nomedido">Toca un nombre para ver su recorrido.</p>
              } @else { <p class="sp-nada">Nadie de tu zona tiene capturas ni anaquel todavía.</p> }
            } @else if (lecturaGente() === 'error') {
              <p class="sp-falla" role="alert">No se pudo leer dónde está cada quien.
                <button pButton type="button" size="small" severity="secondary" [outlined]="true" class="sp-btn" (click)="cargarGente()"><span class="p-button-label">Reintentar</span></button>
              </p>
            }
            @if (lecturaGente() === 'ok') {
            } @else if (lecturaCola() !== 'ok') {
              <p class="sp-nada" aria-label="Sin dato">—</p>
            } @else if (personas().length) {
              <p-table [value]="personas()" styleClass="surf-table surf-table--plain" [tableStyle]="{ width: '100%' }">
                <ng-template #header><tr><th>Quién</th><th>Anaquel</th><th class="sp-num">Su última captura llegó</th></tr></ng-template>
                <ng-template #body let-p>
                  <tr>
                    <td>{{ p.quien }}</td>
                    <td><button type="button" class="sp-link" (click)="abrirAnaquel(p.id)" [attr.aria-label]="'Ver el anaquel ' + p.codigo + ' de ' + p.quien">{{ p.codigo }}</button></td>
                    <td class="sp-num">{{ p.minutos === null ? 'ninguna todavía' : 'hace ' + p.minutos + ' min' }}</td>
                  </tr>
                </ng-template>
              </p-table>
            } @else {
              <p class="sp-nada">Nadie tiene un anaquel tomado ahora.</p>
            }
          </div>
          </details>

          <!-- [ICR.UI.9] Mientras hay anaqueles abiertos la compuerta es UNA línea: sus cinco revisiones
               no le piden nada al supervisor todavía. Completa, cuando ya se puede firmar (arriba). -->
          @if (!compuertaPrincipal()) {
            <details class="sp-det sp-compuerta-plegada">
              <summary>Qué falta para firmar el acta (se revisa al cerrar todos los anaqueles)</summary>
              <ng-container *ngTemplateOutlet="compuertaTpl; context: { $implicit: c }" />
            </details>
          }
        }
      </app-load-state>
    </section>

    <!-- (7) La compuerta: las cinco revisiones antes de firmar el acta del conteo. -->
    <ng-template #compuertaTpl let-c>
      <div class="sp-bloque sp-compuerta" [class.sp-compuerta--principal]="compuertaPrincipal()">
        <h3 class="sp-h" id="compuerta-del-folio" tabindex="-1">Antes de firmar el acta del {{ nombreConteo() }}</h3>
        <p class="sp-veredicto"><span class="sp-veredicto-cifra">{{ c.veredicto.cumplidas }} de {{ c.veredicto.de }}</span> revisiones cumplidas. {{ c.veredicto.texto }}</p>
        @if (c.frescura.estado !== 'fresca') { <p class="sp-aviso" role="alert">{{ c.frescura.texto }}</p> }
        <ul class="sp-conds">
          @for (k of c.condiciones; track k.clave) {
            <li>
              <button type="button" class="sp-cond" [class.sp-cond--abierta]="condAbierta() === k.clave" (click)="alternarCond(k.clave)" [attr.aria-expanded]="condAbierta() === k.clave">
                <span class="sp-cond-n">{{ k.numero }}</span>
                <span class="sp-cond-nombre">{{ k.nombre }}</span>
                <span class="sp-cond-cifra">{{ k.cifra.texto }}</span>
                <p-tag [value]="textoCondicion(k)" [icon]="'pi ' + (k.estado === 'cumplida' ? 'pi-check' : k.estado === 'no_medida' ? 'pi-minus' : 'pi-times')"
                       [severity]="k.estado === 'cumplida' ? 'success' : k.estado === 'no_medida' ? 'secondary' : 'warn'" />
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
                        <button pButton type="button" size="small" class="sp-btn" [disabled]="(notaFuera()[t.tipo] || '').trim().length < 3 || ocupado()" (click)="declarar(t.tipo)"><span class="p-button-label">Guardar lo que hay</span></button>
                        @if (msg('fuera:' + t.tipo); as m) { <span class="sp-msg" [class.sp-msg--mal]="m.mal" role="status">{{ m.texto }}</span> }
                        @else if ((notaFuera()[t.tipo] || '').trim().length < 3) { <span class="sp-porque">Escribe qué hay, o «no hay».</span> }
                      </div>
                    }
                  } @else if (k.clave === 'muestra_por_zona') {
                    @for (z of zonasVisibles(); track z) {
                      <div class="sp-fuera">
                        <span class="sp-fuera-t">{{ rotuloZona(z) }}</span>
                        <span class="sp-fuera-d">{{ textoMuestra(z) }}</span>
                        <button pButton type="button" size="small" class="sp-btn" (click)="abrirMuestra(z)"><span class="p-button-label">Revisar una muestra de {{ rotuloZona(z) }}</span></button>
                        @if (msg('muestra:' + z); as m) { <span class="sp-msg" [class.sp-msg--mal]="m.mal" role="status">{{ m.texto }}</span> }
                      </div>
                    }
                  } @else if (itemsDe(k).length) {
                    <!-- [ICR.UI.J] Recuento en UN toque: se elige UNA vez quién va a buscar (se recuerda)
                         y cada producto es «Sí está» / «No está». Si esa persona lo contó, ese producto
                         pide a otra. -->
                    @if (llevaRecuento(k)) {
                      <div class="sp-fuera sp-recontador">
                        <label class="sp-fuera-t" for="sp-recontador-{{ k.clave }}">Quién va a buscar</label>
                        <p-select inputId="sp-recontador-{{ k.clave }}" [options]="gentePlana()" optionLabel="nombre" optionValue="user_id" [ngModel]="ultimoRecontador()?.user_id ?? null"
                                  (ngModelChange)="elegirRecontador($event)" placeholder="Elige a la persona" appendTo="body" />
                        <!-- El resultado va aquí, a la vista: el producto recontado sale de la lista al recargar. -->
                        @if (msg('recuento:' + k.clave); as m) { <span class="sp-msg" [class.sp-msg--mal]="m.mal" role="status">{{ m.texto }}</span> }
                        @else { <span class="sp-porque">Se queda elegida para los siguientes productos.</span> }
                      </div>
                    }
                    <ul class="sp-items">
                      @for (it of itemsDe(k); track it.clave) {
                        <li class="sp-item">
                          <div class="sp-item-txt">
                            <b>{{ it.rotulo }}</b>
                            @if (it.lista === 'falto_en_una_ubicacion') { <span class="sp-chip">Faltó en un anaquel</span> }
                            @else if (it.lista === 'negativo_sin_contar') { <span class="sp-chip">Negativo en Kepler y nadie lo contó</span> }
                            @else if (k.clave === 'pasan_a_cero_recontados') { <span class="sp-chip">Kepler lo tiene y nadie lo contó</span> }
                            @else if (k.clave === 'sobrantes_revisados') { <span class="sp-chip">Contado y Kepler no lo tiene</span> }
                            <span class="sp-item-det">{{ it.detalle }}</span>
                            @if (it.donde_buscar?.length) { <span class="sp-item-det">Buscar en el anaquel: {{ codigos(it) }}</span> }
                            @if (it.no_debe_recontar?.length) { <span class="sp-item-det">No lo recuenta: {{ it.no_debe_recontar!.join(', ') }} (ya lo contó)</span> }
                          </div>
                          @if (k.clave === 'ubicaciones_cerradas') {
                            <button pButton type="button" size="small" severity="secondary" class="sp-btn" (click)="abrirAnaquel(it.ubicacion_id ?? null)"><span class="p-button-label">Ver el anaquel</span></button>
                          } @else if (it.item_id) {
                            @let quien = recontadorDe(it);
                            <div class="sp-item-acc">
                              @if (!quien) {
                                <p-select [options]="recontadores(it)" optionLabel="nombre" optionValue="user_id" [ngModel]="null"
                                          (ngModelChange)="ponerRecontador(it.clave, $event)" placeholder="Otra persona" [attr.aria-label]="'Quién recuenta ' + it.rotulo" appendTo="body" />
                              } @else {
                                <span class="sp-item-det">Recuenta {{ nombreDe(quien) }}</span>
                              }
                              <button pButton type="button" size="small" class="sp-btn" [disabled]="!quien || ocupado()" (click)="recontar(k, it, 'encontrado')"><span class="p-button-label">Sí está</span></button>
                              <button pButton type="button" size="small" severity="secondary" class="sp-btn" [disabled]="!quien || ocupado()" (click)="recontar(k, it, 'no_esta')"><span class="p-button-label">No está</span></button>
                              @if (!quien) { <span class="sp-porque">{{ ultimoRecontador() ? ultimoRecontador()!.nombre + ' lo contó: que lo busque otra persona.' : 'Elige arriba quién va a buscar.' }}</span> }
                            </div>
                          }
                          <!-- [ICR.Z.A3] El rastro lleva cantidades: sólo con el acta del conteo firmada
                               (sin cantidades mientras ese conteo está abierto, contrato §5). -->
                          @if (it.item_id && c.acta.firmada) {
                            <button pButton type="button" size="small" [text]="true" severity="secondary" class="sp-btn" (click)="abrirRastro(it.item_id, it.rotulo)"
                                    [attr.aria-label]="'De dónde viene ' + it.rotulo"><span class="p-button-icon p-button-icon-left pi pi-history" aria-hidden="true"></span><span class="p-button-label">De dónde viene</span></button>
                          }
                        </li>
                      }
                    </ul>
                    @if (k.faltan.total > itemsDe(k).length) { <p class="sp-nomedido">Se muestran {{ itemsDe(k).length }} de {{ k.faltan.total }} productos.</p> }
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
            <summary>Recuentos registrados: {{ recuentosVisibles().length }} productos</summary>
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
              @for (f of c.acta.firmas ?? []; track f.firmado_en) { Acta del {{ f.vuelta === 2 ? 'segundo' : 'primer' }} conteo firmada por {{ f.firmado_por }} · {{ f.firmado_en | date: 'dd-MMM HH:mm' }}. }
            </p>
          }
          @if (c.acta.no_medido) { <p class="sp-aviso">{{ c.acta.no_medido }}</p> }
          <!-- [ICR.UI.J] Deuda ICR.UI.1: la firma usa la sesión abierta en este aparato y no pide
               contraseña otra vez. Mientras tanto, se dice a nombre de quién va. -->
          <p class="sp-firmante" id="sp-firmante">Firma: <b>{{ firmante() }}</b> (la sesión abierta en este aparato). Si no eres tú, cierra la sesión antes de firmar.</p>
          <button pButton type="button" class="sp-btn sp-btn--primario" [disabled]="!puedeFirmar() || ocupado()" (click)="firmar()" aria-describedby="sp-firmante">
            <span class="p-button-label">Firmar el acta del {{ nombreConteo() }}</span>
          </button>
          @if (msg('firma'); as m) { <span class="sp-msg" [class.sp-msg--mal]="m.mal" role="status">{{ m.texto }}</span> }
          @else if (!puedeFirmar()) { <span class="sp-porque">Se habilita con las cinco revisiones cumplidas y el dato de hace menos de 1 min.</span> }
        </div>
      </div>
    </ng-template>

    <!-- Desglose (contrato §3): panel lateral en horizontal, hoja inferior en vertical. -->
    <p-drawer [visible]="rastroAbierto()" (visibleChange)="rastroAbierto.set($event)" [position]="ladoDelDesglose()" [style]="estiloDelDesglose()"
              [header]="'De dónde viene' + (rastro()?.rotulo ? ' · ' + rastro()!.rotulo : '')" styleClass="sp-desglose">
      @if (rastro(); as r) { <app-inventory-trail [countId]="countId()" [itemId]="r.itemId" /> }
    </p-drawer>

    <p-drawer [visible]="!!anaquel()" (visibleChange)="!$event && anaquel.set(null)" [position]="ladoDelDesglose()" [style]="estiloDelDesglose()"
              [header]="'Anaquel ' + (anaquel()?.anaquel?.codigo || '') + (anaquel()?.anaquel?.zona ? ' · ' + rotuloZona(anaquel()!.anaquel.zona!) : '')" styleClass="sp-desglose">
      @if (anaquel(); as d) {
        @for (v of d.vueltas; track v.vuelta) {
          <div class="sp-peek-v">
            <h4 class="sp-h4">{{ v.vuelta === 2 ? 'Segundo' : 'Primer' }} conteo · {{ textoVuelta(v.estado) }}</h4>
            <dl class="sp-dl">
              @if (v.tiene) { <dt>Lo tiene</dt><dd>{{ v.tiene }} desde las {{ v.tomada_en | date: 'HH:mm' }}</dd> }
              @if (v.cerro) { <dt>Lo cerró</dt><dd>{{ v.cerro }} a las {{ v.cerrada_en | date: 'HH:mm' }}</dd> }
              @if (v.vacio) { <dt>Vacío confirmado</dt><dd>{{ v.vacio.por || 'sin nombre' }} a las {{ v.vacio.en | date: 'HH:mm' }}</dd> }
              @if (v.liberada) { <dt>Liberado</dt><dd>a las {{ v.liberada.en | date: 'HH:mm' }} · {{ v.liberada.motivo || 'sin motivo' }}</dd> }
              <dt>Capturas</dt><dd>{{ v.capturas }} {{ v.capturas === 1 ? 'captura' : 'capturas' }}{{ v.ultima_captura ? ' · la última llegó a las ' + (v.ultima_captura | date: 'HH:mm') : '' }}</dd>
              @if (v.pasaron.length) { <dt>Quién estuvo</dt><dd>{{ v.pasaron.join(', ') }}</dd> }
            </dl>
            @if (v.ciega) { <p class="sp-nomedido">Este conteo sigue abierto: no se muestran cantidades.</p> }
            <!-- [ICR.UI.S] Nivel por nivel (GET …/supervisor/rack/:id). Si esa lectura falla, se dice y
                 quedan las listas del anaquel entero de la compuerta (lo que sí se sabe). -->
            @if (vueltaDelDesglose(v.vuelta); as dv) {
              <h5 class="sp-h5">Nivel por nivel: {{ dv.resumen.contados + dv.resumen.vacios + dv.resumen.lo_cuenta_otro }} de {{ dv.resumen.de }} listos</h5>
              <ul class="sp-niveles">
                @for (n of dv.niveles; track n.bin_id) {
                  <li class="sp-nivel" [class]="'sp-nivel sp-n-' + n.estado">
                    <div class="sp-nivel-cab">
                      <b>{{ n.nivel != null ? 'Nivel ' + n.nivel : n.codigo }}</b>
                      <span class="sp-tenue">{{ n.codigo }}</span>
                      <span class="sp-nivel-est"><i [class]="'pi ' + iconoNivel(n.estado)" aria-hidden="true"></i> {{ textoDelNivel(n.estado) }}</span>
                    </div>
                    @if (n.vacio) { <p class="sp-item-det">Vacío · lo dijo {{ n.vacio.por || 'sin nombre' }} a las {{ n.vacio.en | date: 'HH:mm' }}</p> }
                    @if (n.dueno) { <p class="sp-item-det">Lo cuenta {{ n.dueno.nombre }}{{ n.dueno.es_ayuda ? ' (ayuda)' : '' }} desde las {{ n.dueno.desde | date: 'HH:mm' }}{{ n.dueno.cerrado_en ? ' · lo cerró a las ' + (n.dueno.cerrado_en | date: 'HH:mm') : '' }}</p> }
                    @for (p of n.capturados; track p.item_id) {
                      <p class="sp-item-det">{{ p.producto }} · @if (p.cantidades) { {{ cantidadesTexto(p.cantidades) }} } @else { en {{ unidadesTexto(p.unidades) }} } · {{ p.por.join(', ') }}</p>
                    }
                    @for (o of n.lo_cuenta_otro; track o.item_id) {
                      <p class="sp-item-det">{{ o.producto }} · lo dejó {{ o.dejado_por || 'sin nombre' }} para otra persona{{ o.ya_lo_conto_otra_persona ? ' · ya lo contó otra persona' : '' }}</p>
                    }
                    @if (n.sin_capturar.length) {
                      <p class="sp-item-det sp-falta">Falta capturar ({{ n.sin_capturar.length }}): {{ nombresDe(n.sin_capturar) }}</p>
                    }
                  </li>
                } @empty { <li class="sp-item-det">Este anaquel no tiene niveles dados de alta: las capturas van sin nivel.</li> }
              </ul>
              @if (dv.sin_nivel.length) {
                <h5 class="sp-h5">Capturados sin decir el nivel: {{ dv.sin_nivel.length }}</h5>
                @for (p of dv.sin_nivel; track p.item_id) {
                  <p class="sp-item-det">{{ p.producto }} · @if (p.cantidades) { {{ cantidadesTexto(p.cantidades) }} } @else { en {{ unidadesTexto(p.unidades) }} } · {{ p.por.join(', ') }}</p>
                }
              }
              @if (dv.sin_nivel_sin_capturar.length) {
                <p class="sp-item-det sp-falta">Del mapa, sin nivel conocido y sin capturar ({{ dv.sin_nivel_sin_capturar.length }}): {{ nombresDe(dv.sin_nivel_sin_capturar) }}</p>
              }
              @if (!desglose()?.ayudantes_medidos) { <p class="sp-nomedido">Sin medir: quién ayuda en cada nivel (falta la ayuda por niveles en el servidor).</p> }
            } @else {
              @if (lecturaDesglose() === 'error') {
                <p class="sp-falla" role="alert">No se pudo leer nivel por nivel.
                  <button pButton type="button" size="small" severity="secondary" [outlined]="true" class="sp-btn" (click)="cargarDesglose(d.anaquel.id)"><span class="p-button-label">Reintentar</span></button>
                </p>
              } @else if (lecturaDesglose() === 'cargando') { <p class="sp-nomedido">Leyendo nivel por nivel…</p> }
              @if (lecturaDesglose() === 'ok') { <p class="sp-nada">Nadie ha capturado en este conteo todavía.</p> } @else {
              <h5 class="sp-h5">Productos capturados aquí: {{ v.capturados.length }}</h5>
              <ul class="sp-items">
                @for (p of v.capturados; track p.item_id) {
                  <li class="sp-item-det">{{ p.producto }} ·
                    @if (p.cantidades) { {{ cantidadesTexto(p.cantidades) }} } @else { en {{ unidadesTexto(p.unidades) }} }
                    · {{ p.por.join(', ') }}</li>
                }
              </ul>
              @if (d.mapa_medido) {
                <h5 class="sp-h5">Productos que el mapa pone aquí y nadie ha capturado: {{ v.sin_capturar.length }}</h5>
                <ul class="sp-items">
                  @for (p of v.sin_capturar; track p.item_id) { <li class="sp-item-det">{{ p.producto }}{{ p.presentacion ? ' · ' + p.presentacion : '' }}</li> }
                </ul>
              } @else { <p class="sp-nomedido">Este anaquel no tiene mapa: no se puede decir qué falta.</p> }
              }
            }
            @if (v.estado === 'tomada') {
              <!-- [ICR.UI.J] Primero ir con la persona: puede estar contando sin señal. [ICR.UI.S] Sólo
                   con más de 15 min sin capturas (auditoría del PM). Liberar es un botón con borde
                   que se confirma con UN toque, eligiendo el motivo (ronda 2 de la auditoría). -->
              @if (sinCapturasLargo(d.anaquel.id)) {
                <p class="sp-paso"><b>Primero:</b> ve con {{ v.tiene || 'quien lo tiene' }} al anaquel {{ d.anaquel.codigo }} y pregúntale si sigue contando. Puede estar sin señal.</p>
              }
              @if (confirmarLiberar() !== v.vuelta) {
                <div class="sp-firma">
                  <button pButton type="button" severity="secondary" [outlined]="true" class="sp-btn" [disabled]="ocupado()" (click)="confirmarLiberar.set(v.vuelta)"><span class="p-button-label">Liberar el anaquel {{ d.anaquel.codigo }}</span></button>
                  @if (msg('liberar'); as m) { <span class="sp-msg" [class.sp-msg--mal]="m.mal" role="status">{{ m.texto }}</span> }
                </div>
              } @else {
                <div class="sp-confirma-lib" role="group" [attr.aria-label]="'¿Por qué se libera ' + d.anaquel.codigo + '?'">
                  <p class="sp-paso"><b>¿Liberar {{ d.anaquel.codigo }}?</b> Se le quita a {{ v.tiene || 'quien lo tiene' }} y lo toma el siguiente que pida anaquel. Toca el motivo:</p>
                  <div class="sp-firma">
                    @for (mo of motivosLiberar; track mo) {
                      <button pButton type="button" severity="secondary" [outlined]="true" class="sp-btn" [disabled]="ocupado()" (click)="liberar(d, v.vuelta, mo)"><span class="p-button-label">{{ mo }}</span></button>
                    }
                    <button pButton type="button" [text]="true" severity="secondary" class="sp-btn" (click)="confirmarLiberar.set(null)"><span class="p-button-label">No, déjalo</span></button>
                  </div>
                  @if (msg('liberar'); as m) { <span class="sp-msg" [class.sp-msg--mal]="m.mal" role="status">{{ m.texto }}</span> }
                </div>
              }
            }
          </div>
        }
        @if (!d.vueltas.length) { <p class="sp-nada">Este anaquel todavía no entra a la cola: nadie lo ha tomado.</p> }

        <!-- [ICR.UI.S] Capturas en vivo: las últimas 20, sin cantidades mientras ese conteo esté abierto. -->
        <div class="sp-vivo">
          <div class="sp-firma">
            <button pButton type="button" severity="secondary" [outlined]="true" class="sp-btn" (click)="cargarEnVivo(d.anaquel.id)" [disabled]="lecturaEnVivo() === 'cargando'">
              <span class="p-button-icon p-button-icon-left pi pi-refresh" aria-hidden="true"></span>
              <span class="p-button-label">{{ enVivo() ? 'Actualizar capturas en vivo' : 'Capturas en vivo' }}</span>
            </button>
            @if (enVivo(); as ev) { <span class="sp-tenue">{{ edadDe(ev.leida_en) }}</span> }
          </div>
          @if (lecturaEnVivo() === 'error') { <p class="sp-falla" role="alert">No se pudieron leer las capturas en vivo. Toca el botón otra vez.</p> }
          @if (enVivo(); as ev) {
            <h5 class="sp-h5">Últimas {{ ev.capturas.length }} de {{ ev.total }} capturas</h5>
            @if (ev.vueltas_abiertas.length) { <p class="sp-nomedido">Conteo abierto: no se muestran cantidades.</p> }
            <ol class="sp-items sp-vivo-lista">
              @for (c of ev.capturas; track c.scan_uuid) {
                <li class="sp-item-det" [class.sp-deshecha]="c.deshecha">
                  <b>{{ c.hora | date: 'HH:mm' }}</b> · {{ c.persona }} · {{ textoDelTipo(c.tipo) }} {{ c.producto }}{{ c.nivel ? ' · ' + c.nivel : ' · sin nivel' }}{{ c.cantidad ? ' · ' + cantidadesTexto([c.cantidad]) : '' }}
                  @if (c.deshecha) { <span class="sp-tenue">(la deshizo)</span> }
                  <span class="sp-tenue">{{ c.fuente_hora === 'telefono' ? 'hora de su teléfono' : 'hora en que llegó' }}{{ llegoTarde(c.hora, c.llego) ? ' · ' + llegoTarde(c.hora, c.llego) : '' }}</span>
                </li>
              } @empty { <li class="sp-item-det">Nadie ha capturado en este anaquel.</li> }
            </ol>
          }
        </div>
      }
    </p-drawer>

    <!-- [ICR.UI.S] Una persona (contrato §3): su recorrido de hoy, horas, ritmo y avisos. -->
    <p-drawer [visible]="!!personaAbierta()" (visibleChange)="!$event && personaAbierta.set(null)" [position]="ladoDelDesglose()" [style]="estiloDelDesglose()"
              [header]="personaAbierta()?.nombre || ''" styleClass="sp-desglose">
      @if (personaAbierta(); as p) {
        <dl class="sp-dl">
          <dt>Dónde está</dt>
          <dd>@if (p.ahora; as a) { {{ a.codigo }}{{ a.nivel ? ' · nivel ' + (a.nivel.nivel ?? a.nivel.codigo) : ' · todavía no escanea un nivel' }}{{ a.ayuda ? ' (ayuda por niveles)' : '' }}{{ a.desde ? ' · desde las ' + (a.desde | date: 'HH:mm') : '' }} } @else { sin anaquel ahora }</dd>
          <dt>Última captura</dt>
          <dd>@if (minutosDe(p); as m) { hace {{ m.minutos }} min ({{ m.fuente === 'telefono' ? 'hora de su teléfono' : 'cuando llegó' }}) } @else { ninguna todavía }</dd>
          <dt>Hoy</dt>
          <dd>{{ p.capturas_hoy }} {{ p.capturas_hoy === 1 ? 'captura' : 'capturas' }}{{ p.ritmo != null ? ' · ' + p.ritmo + ' por hora' : '' }}</dd>
        </dl>
        @if (minutosDe(p); as m) {
          @if (p.ahora && m.minutos > minutosDetenido) { <p class="sp-paso"><b>Aviso:</b> lleva {{ m.minutos }} min sin capturas en {{ p.ahora.codigo }}. Ve con {{ p.nombre }}: puede estar sin señal.</p> }
        }
        @if (p.por_hora.length) {
          <h5 class="sp-h5">Capturas por hora</h5>
          <ul class="sp-horas">
            @for (h of p.por_hora; track h.hora) { <li>{{ horaDe(h.hora) }}: <b>{{ h.capturas }}</b></li> }
          </ul>
          @if (p.con_hora_del_telefono < p.capturas_hoy) { <p class="sp-nomedido">{{ p.capturas_hoy - p.con_hora_del_telefono }} de {{ p.capturas_hoy }} sin hora del teléfono: cuentan a la hora en que llegaron.</p> }
        }
        <h5 class="sp-h5">Su recorrido de hoy</h5>
        <ol class="sp-items">
          @for (t of p.recorrido; track t.codigo + t.vuelta) {
            <li class="sp-item-det">
              <button type="button" class="sp-link sp-link-44" (click)="abrirAnaquel(t.aisle_id)">{{ t.codigo }}</button>
              · {{ t.vuelta === 2 ? 'segundo' : 'primer' }} conteo{{ t.ayuda ? ' (ayuda)' : '' }}
              · {{ t.inicio ? (t.inicio | date: 'HH:mm') : '—' }} a {{ t.estado === 'contando' ? 'ahora' : (t.fin ? (t.fin | date: 'HH:mm') : '—') }}
              · {{ textoDelTramo(t.estado) }} · {{ t.capturas }} {{ t.capturas === 1 ? 'captura' : 'capturas' }}{{ t.niveles.length ? ' · ' + t.niveles.join(', ') : '' }}
            </li>
          } @empty { <li class="sp-item-det">Todavía no ha pasado por ningún anaquel.</li> }
        </ol>
      }
    </p-drawer>

    <!-- Muestra por zona -->
    <p-dialog [visible]="!!muestra()" (visibleChange)="!$event && muestra.set(null)" [modal]="true" [header]="'Muestra de ' + (muestra() ? rotuloZona(muestra()!.zona) : '')" [style]="{ width: '40rem' }">
      @if (muestra(); as m) {
        <p class="sp-universo">Ve a cada anaquel y contesta lo que ves. Si hay más de {{ m.max_fallas }} diferencias, la zona se recuenta entera, con otro equipo.</p>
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
        <p class="sp-universo">Contestados {{ contestadas() }} de {{ m.renglones.length }} productos.</p>
      }
      <ng-template #footer>
        @if (msg('muestra-dialogo'); as m) { <span class="sp-msg" [class.sp-msg--mal]="m.mal" role="status">{{ m.texto }}</span> }
        @else if (!contestadas()) { <span class="sp-porque">Contesta al menos un producto.</span> }
        <button pButton type="button" class="sp-btn" [disabled]="!contestadas() || ocupado()" (click)="guardarMuestra()"><span class="p-button-label">Guardar la muestra</span></button>
      </ng-template>
    </p-dialog>

    <!-- Fijar a mano: cajas sin piezas por caja. [ICR.UI.J] El título dice la pregunta, el motivo va
         ARRIBA y ya elegido, y un «Fijar» apagado dice por qué. -->
    <!-- ⭐ [ICR.UI.10] Edgar, prueba de campo 2-dic: pedía «total en piezas» aun para lo contado en KILOS.
         La cantidad va en la UNIDAD BASE de Kepler de cada producto, dicha en palabras. -->
    <p-dialog [visible]="fijarAbierto()" (visibleChange)="fijarAbierto.set($event)" [modal]="true" header="Pasar a la unidad de Kepler" [style]="{ width: '36rem' }">
      <div class="sp-fijar-motivo">
        <label for="sp-motivo-fijar" class="sp-fuera-t">Motivo</label>
        <p-select inputId="sp-motivo-fijar" [options]="motivos()" optionLabel="label" optionValue="code" [ngModel]="motivoFijar()" (ngModelChange)="motivoFijar.set($event)" placeholder="Elige el motivo" appendTo="body" styleClass="sp-w-full" />
        <span class="sp-porque">Se contó en otra unidad. Cámbialo sólo si la diferencia es por otra cosa.</span>
        @if (lecturaMotivos() === 'error') { <span class="sp-msg sp-msg--mal" role="alert">No se pudo leer la lista de motivos: cierra y vuelve a abrir.</span> }
      </div>
      <p class="sp-universo">Se contaron en una unidad distinta a la que usa Kepler. Ve al producto y escribe cuánto hay en total en la unidad que pide cada uno.</p>
      <ul class="sp-items">
        @for (r of sinEquivalenciaAtendible(); track r.id) {
          @let porque = porQueNoFijar(fijarPiezas()[r.id], motivoFijar(), ocupado());
          @let base = palabraDeUnidad(r.unidad_base, 2);
          <li class="sp-item">
            <div class="sp-item-txt"><b>{{ r.product_name || r.sku }}</b><span class="sp-item-det">Se contó en {{ palabraDeUnidad(r.count_2_unit || r.count_1_unit, 2) }} · Kepler lo lleva en {{ base }}</span></div>
            <div class="sp-item-acc">
              <p-inputnumber [ngModel]="fijarPiezas()[r.id] ?? null" (ngModelChange)="ponerPiezas(r.id, $event)" [min]="0" [maxFractionDigits]="3" inputmode="decimal" [placeholder]="'Total en ' + base" [attr.aria-label]="'Total en ' + base + ' de ' + (r.product_name || r.sku)" />
              <button pButton type="button" size="small" class="sp-btn" [disabled]="!!porque" (click)="fijar(r)"><span class="p-button-label">Guardar</span></button>
              @if (msg('fijar:' + r.id); as m) { <span class="sp-msg" [class.sp-msg--mal]="m.mal" role="status">{{ m.texto }}</span> }
              @else if (porque) { <span class="sp-porque">{{ porque }}</span> }
            </div>
          </li>
        } @empty { <li class="sp-nada">No queda ninguno por fijar.</li> }
      </ul>
    </p-dialog>
  `,
  styles: [`
    :host { display: block; }
    .sp { display: flex; flex-direction: column; gap: var(--sp-4); margin-bottom: var(--sp-4); }
    /* (1) Ancla fija arriba: se lee caminando, sin buscarla. */
    /* [ICR.UI.12] Un renglón: dónde y en qué conteo a la izquierda, la edad del dato a la derecha. */
    .sp-ancla { position: sticky; top: 0; z-index: 3; display: flex; flex-direction: row; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--sp-1) var(--sp-3); padding: var(--sp-2) 0; background: var(--surface-card); border-bottom: 1px solid var(--border-color); }
    .sp-ancla-1 { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--sp-1) var(--sp-3); font-size: var(--fs-body); }
    .sp-edad { margin: 0; display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2); font-size: var(--fs-sm); color: var(--fg-2); font-variant-numeric: tabular-nums; }
    .sp-edad--vieja { color: var(--bad-soft-fg); background: var(--bad-soft-bg); font-weight: var(--fw-bold); padding: var(--sp-1) var(--sp-2); border-radius: var(--r-md); }
    /* (2) La línea de qué hacer ahora: lo primario. */
    .sp-ahora { margin: 0; font-size: var(--fs-lg); font-weight: var(--fw-bold); color: var(--fg-1); }
    /* [ICR.UI.11] La franja del estado: lo primero que se lee, grande; ámbar sólo si hay algo que resolver. */
    .sp-estado { margin: 0; display: flex; align-items: center; gap: var(--sp-2); padding: var(--sp-3) var(--sp-4);
      border-radius: var(--radius-md, 10px); font-size: var(--fs-lg); font-weight: var(--fw-bold);
      background: var(--ok-soft-bg); color: var(--ok-soft-fg); }
    .sp-estado--pendiente { background: var(--warn-soft-bg); color: var(--warn-soft-fg); }
    .sp-avance { margin: 0; display: flex; flex-wrap: wrap; gap: var(--sp-1) var(--sp-4); font-size: var(--fs-sm); color: var(--fg-2); font-variant-numeric: tabular-nums; }
    .sp-avance b { color: var(--fg-1); }
    .sp-rack-quien { font-size: var(--fs-xs); color: var(--fg-2); }
    .sp-linea { margin: 0; font-size: var(--fs-body); color: var(--fg-1); font-variant-numeric: tabular-nums; }
    .sp-compuerta--principal { padding: var(--sp-3); border: 2px solid var(--focus-ring); border-radius: var(--r-lg); }
    .sp-folio { font-weight: var(--fw-bold); color: var(--fg-1); }
    .sp-zona, .sp-vuelta { color: var(--fg-1); }
    /* [ICR.UI.J] Contraste: los *-soft-fg pasan AA en claro y oscuro; --warn-fg (2.15:1) no. */
    .sp-aviso { margin: 0; color: var(--warn-soft-fg); font-size: var(--fs-sm); }
    .sp-falla { margin: 0; display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3); padding: var(--sp-2) var(--sp-3); border-radius: var(--r-md); font-size: var(--fs-sm); font-weight: var(--fw-bold); }
    .sp-falla { color: var(--bad-soft-fg); background: var(--bad-soft-bg); }
    .sp-porque { font-size: var(--fs-sm); color: var(--fg-2); }
    .sp-paso { margin: 0; font-size: var(--fs-sm); color: var(--fg-1); }
    .sp-firmante { margin: 0; flex-basis: 100%; font-size: var(--fs-sm); color: var(--fg-1); }
    .sp-fijar-motivo { display: flex; flex-direction: column; gap: var(--sp-1); margin-bottom: var(--sp-3); }
    :host ::ng-deep .sp-w-full { width: 100%; }
    .sp-avance { display: flex; flex-direction: column; gap: var(--sp-2); }
    .sp-avance-v { display: flex; align-items: baseline; gap: var(--sp-2); }
    .sp-avance-cifra { font-size: var(--fs-h2); font-weight: var(--fw-black); color: var(--fg-1); font-variant-numeric: tabular-nums; }
    .sp-avance-txt { color: var(--fg-2); }
    .sp-listo { margin: 0; color: var(--ok-soft-fg); font-weight: var(--fw-bold); }
    .sp-leyenda { display: flex; flex-wrap: wrap; gap: var(--sp-1) var(--sp-4); margin: 0; padding: 0; list-style: none; font-size: var(--fs-sm); color: var(--fg-2); }
    .sp-leyenda b { color: var(--fg-1); font-variant-numeric: tabular-nums; }
    /* Fondo del anaquel por estado: el TEXTO del estado va siempre dentro (el color no es el dato).
       [ICR.UI.J] v2 cerrada ya no es --ok sólido: con texto claro en oscuro daba 2.2:1. Se
       distingue de v1 cerrada por el borde, además del texto. */
    .sp-e-sin_empezar { background: var(--surface-2); }
    .sp-e-v1_en_curso, .sp-e-v2_en_curso { background: var(--info-soft-bg); }
    .sp-e-v1_cerrada { background: var(--ok-soft-bg); }
    .sp-e-v2_cerrada { background: var(--ok-soft-bg); }
    .sp-rack.sp-e-v2_cerrada { border: 2px solid var(--ok-fg); }
    .sp-e-vacio_confirmado { background: var(--surface-200); }
    .sp-e-detenido { background: var(--bad-soft-bg); }
    .sp-bloque { display: flex; flex-direction: column; gap: var(--sp-2); }
    .sp-h { margin: var(--sp-4) 0 0; font-size: var(--fs-lg); font-weight: var(--fw-bold); color: var(--fg-1); }
    .sp-h4 { margin: var(--sp-4) 0 0; font-size: var(--fs-body); font-weight: var(--fw-bold); color: var(--fg-1); }
    .sp-h5 { margin: var(--sp-3) 0 0; font-size: var(--fs-sm); font-weight: var(--fw-bold); color: var(--fg-2); }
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
    .sp-num, .sp-tabla .sp-num { font-family: inherit; }
    .sp-tabla .sp-num, :host ::ng-deep td.sp-num, :host ::ng-deep th.sp-num { text-align: right; font-variant-numeric: tabular-nums; }
    .sp-link { background: none; border: 0; padding: 0; color: var(--action); cursor: pointer; font: inherit; text-decoration: underline; }
    .sp-mapa { flex-direction: row; flex-wrap: wrap; }
    .sp-rack { display: flex; flex-direction: column; align-items: flex-start; min-width: 6.5rem; min-height: 44px; padding: var(--sp-2); border: 1px solid var(--border-color); border-radius: var(--r-md); color: var(--fg-1); cursor: pointer; font: inherit; }
    .sp-rack:focus-visible, .sp-cond:focus-visible, .sp-link:focus-visible, .sp-det summary:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    .sp-rack-cod { font-weight: var(--fw-bold); }
    .sp-rack-est { font-size: var(--fs-sm); display: inline-flex; gap: var(--sp-1); align-items: center; }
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
    .sp-btn { min-height: 44px; min-width: 44px; }
    .sp-det summary { cursor: pointer; font-size: var(--fs-sm); color: var(--fg-2); min-height: 44px; display: flex; align-items: center; }
    .sp-peek-v { display: flex; flex-direction: column; gap: var(--sp-2); padding-bottom: var(--sp-4); border-bottom: 1px solid var(--border-color); }
    .sp-dl { display: grid; grid-template-columns: auto 1fr; gap: var(--sp-1) var(--sp-3); margin: 0; font-size: var(--fs-sm); }
    .sp-dl dt { color: var(--fg-2); }
    .sp-dl dd { margin: 0; color: var(--fg-1); }
    .sp-msg { margin: 0; font-size: var(--fs-sm); font-weight: var(--fw-bold); color: var(--ok-soft-fg); }
    .sp-msg--mal { color: var(--bad-soft-fg); }
    .sp-recontador { padding-bottom: var(--sp-2); border-bottom: 1px solid var(--border-color); }
    /* [ICR.UI.S] Nivel por nivel: estado en texto + ícono; el borde izquierdo acompaña, no informa solo. */
    .sp-niveles { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-2); }
    .sp-nivel { display: flex; flex-direction: column; gap: var(--sp-1); padding: var(--sp-2) var(--sp-3); border: 1px solid var(--border-color); border-left-width: 4px; border-radius: var(--r-md); }
    .sp-n-contado { border-left-color: var(--ok-fg); }
    .sp-n-vacio { border-left-color: var(--border-color); }
    .sp-n-lo_cuenta_otro { border-left-color: var(--info-fg); }
    .sp-n-pendiente { border-left-color: var(--warn-soft-fg); }
    .sp-nivel-cab { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--sp-1) var(--sp-3); color: var(--fg-1); }
    .sp-nivel-est { margin-left: auto; display: inline-flex; gap: var(--sp-1); align-items: center; font-size: var(--fs-sm); font-weight: var(--fw-bold); }
    .sp-falta { color: var(--fg-1); }
    .sp-tenue { color: var(--fg-2); font-size: var(--fs-sm); }
    .sp-bloque-txt { display: block; }
    .sp-link-44 { min-height: 44px; display: inline-flex; align-items: center; text-align: left; }
    .sp-gente td, .sp-gente th { vertical-align: middle; }
    .sp-vivo { display: flex; flex-direction: column; gap: var(--sp-2); padding-top: var(--sp-3); }
    .sp-vivo-lista { gap: var(--sp-1); }
    .sp-deshecha { text-decoration: line-through; }
    .sp-confirma-lib { display: flex; flex-direction: column; gap: var(--sp-2); padding: var(--sp-2) var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-md); }
    .sp-horas { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(9rem, 1fr)); gap: var(--sp-1) var(--sp-3); font-size: var(--fs-sm); color: var(--fg-2); font-variant-numeric: tabular-nums; }
    .sp-horas b { color: var(--fg-1); margin-left: var(--sp-2); }
  `],
})
export class InventorySupervisorPanelComponent implements OnInit {
  /** `[ICR.UI.10]` La unidad en palabras del piso («bolsas», «kilos»), nunca la sigla sola. */
  readonly palabraDeUnidad = palabraDeUnidad;
  readonly countId = input.required<string>();

  private readonly api = inject(InventoryGateApi);
  private readonly svc = inject(ComercialService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();

  /** `[ICR.UI.J]` Cómo terminó cada lectura: un error NUNCA se pinta como lista vacía. */
  readonly lecturaCola = signal<Lectura>('cargando');
  readonly lecturaSinEq = signal<Lectura>('cargando');
  readonly lecturaMotivos = signal<Lectura>('cargando');
  readonly afirmable = computed(() => avisosAfirmables(this.lecturaCola(), this.lecturaSinEq()));
  readonly porQueNoFijar = porQueNoFijar;

  readonly compuerta = signal<CompuertaDelFolio | null>(null);
  /** `[ICR.Z.A3]` El renglón cuyo rastro está abierto (side-peek). */
  readonly rastro = signal<{ itemId: string; rotulo: string } | null>(null);
  readonly rastroAbierto = signal(false);
  abrirRastro(itemId: string, rotulo: string): void {
    this.rastro.set({ itemId, rotulo });
    this.rastroAbierto.set(true);
  }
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
  /**
   * `[ICR.UI.J]` El resultado de cada acción, junto a SU botón (la llave es el lugar). Lo que salió
   * bien se va a los 5 s; un error se queda hasta la siguiente acción en ese lugar (que se pierda
   * sin leerse es peor que que estorbe).
   */
  readonly mensajes = signal<Record<string, { texto: string; mal: boolean }>>({});
  readonly ahora = signal(Date.now());

  readonly zonaElegida = signal<string>('todas');
  readonly condAbierta = signal<string | null>(null);
  readonly anaquel = signal<DetalleDeAnaquel | null>(null);
  readonly motivoLiberar = signal('');
  readonly muestra = signal<MuestraPropuesta | null>(null);
  readonly respuestas = signal<Record<string, boolean>>({});
  readonly notaFuera = signal<Partial<Record<Fuera, string>>>({});
  readonly recontador = signal<Record<string, string>>({});
  /** `[ICR.UI.J]` El último recontador elegido: se recuerda (por folio, en este aparato). */
  readonly ultimoRecontador = signal<{ user_id: string; nombre: string } | null>(null);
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

  /** `[ICR.UI.S]` La cola, con los minutos sin capturar por la hora del TELÉFONO cuando se sabe. */
  private readonly cola = computed<FilaDeCola[]>(() =>
    minutosConHoraDelTelefono((this.tablero()?.racks ?? []) as FilaDeCola[], this.lecturaGente() === 'ok' ? (this.piso()?.personas ?? null) : null, this.pisoRecibido(), this.ahora()));

  // ── [ICR.UI.S] Lecturas del supervisor: la gente, nivel por nivel y capturas en vivo ──────
  private readonly lectura = inject(InventorySupervisorLecturaApi);
  readonly piso = signal<GenteDelFolio | null>(null);
  readonly lecturaGente = signal<Lectura>('cargando');
  /** Cuándo llegó la lectura de la gente (los minutos avanzan con el reloj de esta pantalla). */
  readonly pisoRecibido = signal(Date.now());
  readonly desglose = signal<DesgloseDelAnaquel | null>(null);
  readonly lecturaDesglose = signal<Lectura>('cargando');
  readonly enVivo = signal<CapturasEnVivo | null>(null);
  readonly lecturaEnVivo = signal<Lectura | null>(null);
  readonly personaAbierta = signal<PersonaDelPiso | null>(null);
  /** `[ICR.UI.S]` La vuelta cuyo «Liberar» espera el toque de confirmación. */
  readonly confirmarLiberar = signal<number | null>(null);
  readonly minutosDetenido = MINUTOS_DETENIDO;
  /** Los motivos de liberar: un toque confirma y deja dicho por qué (auditoría del PM, ronda 2). */
  readonly motivosLiberar: readonly string[] = ['Ya no puede seguir', 'Se fue a otra tarea', 'Terminó su turno'];
  readonly textoDelNivel = textoDelNivel;
  readonly textoDelTipo = textoDelTipo;
  readonly llegoTarde = llegoTarde;

  cargarGente(): void {
    this.lectura.people(this.countId()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (g) => {
        this.piso.set(g);
        this.pisoRecibido.set(Date.now());
        this.lecturaGente.set('ok');
        const abierta = this.personaAbierta();
        if (abierta) this.personaAbierta.set(g.personas.find((p) => p.user_id === abierta.user_id) ?? abierta);
      },
      // ⛔ Una lectura fallida se dice; nunca una lista vacía de gente.
      error: () => this.lecturaGente.set('error'),
    });
  }

  cargarDesglose(id: string | null): void {
    this.lecturaDesglose.set('cargando');
    this.lectura.rack(this.countId(), id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => { this.desglose.set(d); this.lecturaDesglose.set('ok'); },
      error: () => { this.desglose.set(null); this.lecturaDesglose.set('error'); },
    });
  }

  cargarEnVivo(id: string | null): void {
    this.lecturaEnVivo.set('cargando');
    this.lectura.live(this.countId(), id, 20).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (v) => { this.enVivo.set(v); this.lecturaEnVivo.set('ok'); },
      error: () => this.lecturaEnVivo.set('error'),
    });
  }

  /** El nivel por nivel de una vuelta del anaquel abierto (sólo si la lectura es de ESTE anaquel). */
  vueltaDelDesglose(vuelta: number): VueltaDelDesglose | null {
    const d = this.desglose();
    if (!d || this.lecturaDesglose() !== 'ok' || d.anaquel.id !== (this.anaquel()?.anaquel.id ?? null)) return null;
    return d.vueltas.find((v) => v.vuelta === vuelta) ?? null;
  }

  abrirPersona(userId: string): void {
    this.personaAbierta.set(this.piso()?.personas.find((p) => p.user_id === userId) ?? null);
  }

  /** Los minutos desde su última captura, avanzando con el reloj de esta pantalla. */
  minutosDe(p: PersonaDelPiso): { minutos: number; fuente: 'telefono' | 'llegada' } | null {
    if (!p.ultima_captura) return null;
    return { minutos: p.ultima_captura.minutos + Math.max(0, Math.floor((this.ahora() - this.pisoRecibido()) / 60_000)), fuente: p.ultima_captura.fuente };
  }

  iconoNivel(e: EstadoDelNivel): string {
    return e === 'contado' ? 'pi-check' : e === 'vacio' ? 'pi-minus-circle' : e === 'lo_cuenta_otro' ? 'pi-user' : 'pi-circle';
  }
  textoDelTramo(e: TramoDelRecorrido['estado']): string {
    return e === 'contando' ? 'contando' : e === 'cerrado' ? 'lo cerró' : 'lo dejó';
  }
  nombresDe(xs: readonly ProductoDelMapa[]): string {
    const n = xs.slice(0, 4).map((x) => x.producto).join(', ');
    return xs.length > 4 ? `${n} y ${xs.length - 4} más` : n;
  }
  /** `2026-12-02T09:00` → «9:00 a 10:00». */
  horaDe(h: string): string {
    const hh = Number(h.slice(11, 13));
    return Number.isFinite(hh) ? `${hh}:00 a ${hh + 1}:00` : h;
  }
  edadDe(iso: string): string { return `Leído ${haceCuanto(iso, this.ahora())}`; }
  readonly anaqueles = computed<AnaquelDelMapa[]>(() => {
    const zs = this.zonasVisibles();
    return anaquelesDelMapa(this.compuerta()?.mapa ?? [], this.cola()).filter((a) => zs.includes(a.zona) || (a.id === null && this.zonaElegida() === 'todas' && !this.compuerta()?.alcance?.zonas));
  });
  readonly zonasDelMapa = computed(() => [...new Set(this.anaqueles().map((a) => a.zona))].sort());
  /** En qué conteo va el folio (1 o 2) y si se cuenta dos veces. */
  readonly pase = computed(() => this.tablero()?.current_pass ?? 1);
  readonly dobleCiego = computed(() => this.tablero()?.blind_double_count ?? true);
  readonly nombreConteo = computed(() => nombreDelConteo(this.pase()));
  readonly textoConteos = computed(() => textoDeConteos(this.pase(), this.dobleCiego()));
  /** `[ICR.UI.J]` «Dato de hace N s», siempre; viejo pasado 60 s (rojo + Actualizar). */
  readonly edad = computed(() => edadDelDato(this.compuerta()?.leida_en ?? null, this.ahora()));
  /** «tu zona» / «la tienda»: de quién habla el avance y el mapa. */
  readonly alcanceTexto = computed(() => (this.compuerta()?.alcance?.zonas ? 'tu zona' : this.zonaElegida() === 'todas' ? 'la tienda' : this.rotuloZona(this.zonaElegida())));
  /** `[ICR.UI.J]` Avance en dos renglones de texto (contrato §2.4). */
  readonly lineasAvance = computed(() =>
    // [ICR.UI.9] Cuenta ANAQUELES reales: el montón «fuera de anaquel» no es uno («0 de 2», no «0 de 3»).
    lineasDeAvance(this.cola(), new Set(this.anaqueles().filter((a) => a.id !== null).map((a) => a.id)), this.anaqueles().filter((a) => a.id !== null).length, this.dobleCiego()));
  readonly vueltaUnoLista = computed(() => vueltaUnoTermino(this.anaqueles(), this.cola()));
  /** `[ICR.UI.J]` Se acabaron los anaqueles de este conteo: la compuerta pasa a ser lo principal. */
  /**
   * ⭐ `[ICR.UI.13]` Edgar, prueba de campo 2-dic: *«no me deja atender hasta que se hagan los dos conteos; no
   * tiene caso mostrarlo desde la fase 1»*. En ciego el servidor rechaza fijar un renglón sin su 2.º conteo
   * (`resolveItem`, 409), así que «Atiende ahora» sólo enseña los que YA se pueden resolver.
   */
  readonly sinEquivalenciaAtendible = computed(() => this.sinEquivalencia().filter((r) => !this.dobleCiego() || r.count_2 != null));
  readonly compuertaPrincipal = computed(() => this.lecturaCola() === 'ok' && conteoTermino(this.anaqueles(), this.cola(), this.pase()));
  /** `[ICR.UI.J]` A nombre de quién va la firma del acta (la sesión abierta: deuda ICR.UI.1). */
  readonly firmante = computed(() => {
    const u = this.auth.user();
    if (!u) return 'sin sesión';
    return this.gente().find((p) => p.user_id === u.sub)?.nombre || u.username;
  });
  /** La gente del folio, una vez cada quien (la lista de asignaciones repite por papel). */
  readonly gentePlana = computed(() =>
    this.gente()
      .map((p) => ({ user_id: p.user_id, nombre: p.nombre || p.username || p.user_id }))
      .filter((p, i, a) => a.findIndex((x) => x.user_id === p.user_id) === i),
  );
  readonly personas = computed(() =>
    this.anaqueles()
      .filter((a) => a.quien)
      .map((a) => ({ quien: a.quien as string, id: a.id, codigo: a.codigo, minutos: a.minutos_sin_capturar }))
      .sort((x, y) => (y.minutos ?? 9999) - (x.minutos ?? 9999)),
  );
  readonly recuentosVisibles = computed(() => this.compuerta()?.recuentos ?? []);
  readonly puedeFirmar = computed(() => {
    const c = this.compuerta();
    return !!c && c.puede_aplicar_cero && c.frescura.estado === 'fresca' && this.ahora() - Date.parse(c.leida_en ?? '') < 60_000;
  });
  readonly contestadas = computed(() => Object.keys(this.respuestas()).length);

  /**
   * «Atiende ahora» (contrato §2.3): por urgencia, un botón cada uno y el dato completo.
   * Orden: un cierre «vacío» con capturas → sin capturas recibidas (más minutos primero) → cajas
   * sin piezas por caja → productos que recuenta otra persona (sólo al acabarse el conteo: antes,
   * esa lista es todo lo que aún no se cuenta).
   */
  readonly avisos = computed(() => {
    const out: { clave: string; titulo: string; detalle: string; boton: string; accion: () => void }[] = [];
    const c1 = this.compuerta()?.condiciones.find((k) => k.clave === 'ubicaciones_cerradas');
    for (const it of c1?.faltan.items ?? []) {
      if (it.estado === 'contradiccion' && enMisZonas(it.zonas, this.zonasVisibles()))
        out.push({ clave: `con:${it.clave}`, titulo: it.rotulo, detalle: 'se cerró como vacío y tiene capturas: revisa qué hay', boton: 'Ver el anaquel', accion: () => this.abrirAnaquel(it.ubicacion_id ?? null) });
    }
    // `[ICR.UI.J]` Lo que se sabe es que no LLEGAN capturas (no que la persona pare): el primer
    // paso es ir con ella, y liberar queda dentro del anaquel, después.
    const sinSenal = this.anaqueles().filter((a) => a.estado === 'detenido').sort((x, y) => (y.minutos_sin_capturar ?? 0) - (x.minutos_sin_capturar ?? 0));
    for (const a of sinSenal)
      out.push({ clave: `det:${a.codigo}`, titulo: a.quien ?? a.codigo, detalle: `${a.codigo} · ${textoSinCapturas(a.minutos_sin_capturar, a.fuente_minutos)}`, boton: a.quien ? `Ir con ${this.primerNombre(a.quien)}` : 'Ver el anaquel', accion: () => this.abrirAnaquel(a.id) });
    const se = this.sinEquivalenciaAtendible();
    if (se.length) {
      const n = se.length;
      const primero = se[0].product_name || se[0].sku || 'un producto';
      out.push({ clave: 'sineq', titulo: `${n} ${n === 1 ? 'producto contado' : 'productos contados'} en otra unidad`, detalle: n > 1 ? `${primero} y ${n - 1} más` : primero, boton: 'Pasar a la unidad de Kepler', accion: () => this.fijarAbierto.set(true) });
    }
    if (this.compuertaPrincipal()) {
      for (const k of this.compuerta()?.condiciones ?? []) {
        if (k.clave !== 'pasan_a_cero_recontados' && k.clave !== 'sobrantes_revisados') continue;
        const its = this.itemsDe(k).filter((it) => !!it.item_id);
        if (!its.length) continue;
        const donde = its[0].donde_buscar?.length ? ` en ${this.codigos(its[0])}` : '';
        out.push({
          clave: `rec:${k.clave}`,
          titulo: `${its.length} ${its.length === 1 ? 'producto lo cuenta' : 'productos los cuenta'} otra persona`,
          detalle: `${its[0].rotulo}${donde}${its.length > 1 ? ` y ${its.length - 1} más` : ''}`,
          boton: 'Mandar recontador',
          accion: () => this.condAbierta.set(k.clave),
        });
      }
    }
    return out;
  });
  /** `[ICR.UI.J]` Máximo 5 a la vista; el resto, a un toque. */
  readonly maxAvisos = 5;
  readonly todosLosAvisos = signal(false);
  readonly avisosVisibles = computed(() => (this.todosLosAvisos() ? this.avisos() : this.avisos().slice(0, this.maxAvisos)));

  /** `[ICR.UI.J]` La UNA línea de qué hacer ahora (contrato §2.2). */
  /** `[ICR.UI.11]` Lo anotado sin nombre que ve este supervisor (lo emite su aviso al leer). */
  readonly sinNombreN = signal(0);
  /** `[ICR.UI.11]` TODO lo que hay por resolver: avisos de la cola + productos sin nombre. */
  readonly porResolver = computed(() => (this.lecturaCola() === 'ok' ? this.avisos().length : 0) + this.sinNombreN());
  /** `[ICR.UI.11]` El estado del cuadro en una o dos palabras (el largo va en su aria-label). */
  textoCorto(e: EstadoAnaquel): string { return TEXTO_CORTO[e]; }
  /** `[ICR.UI.11]` «Ana Villaseñor» → «Ana»: cabe en el cuadro y se reconoce en el piso. */
  primerNombre(n: string | null | undefined): string { return String(n ?? '').trim().split(/\s+/)[0] ?? ''; }
  readonly queHacer = computed(() => {
    const c = this.compuerta();
    const ids = new Set(this.anaqueles().map((a) => a.id));
    const cerradas = this.cola().filter((f) => f.pass === this.pase() && f.status === 'done' && ids.has(f.aisle_id)).length;
    const de = this.anaqueles().length;
    return queHacerAhora({
      cola: this.lecturaCola(),
      afirmable: this.afirmable(),
      avisos: this.avisos().length,
      pass: this.pase(),
      termino: this.compuertaPrincipal(),
      compuertaVerde: !!c?.puede_aplicar_cero,
      actaFirmada: !!c?.acta.firmas?.some((f) => f.vuelta === this.pase()),
      cerradas,
      de,
    });
  });

  /** `[ICR.UI.J]` Desglose: hoja inferior con la tableta en vertical, panel lateral en horizontal. */
  readonly vertical = signal(false);
  readonly ladoDelDesglose = computed<'bottom' | 'right'>(() => (this.vertical() ? 'bottom' : 'right'));
  readonly estiloDelDesglose = computed(() => (this.vertical() ? { height: '75vh' } : { width: 'min(520px, 100vw)' }));

  ngOnInit(): void {
    this.ultimoRecontador.set(leerRecontador(this.countId()));
    // `[ICR.UI.J]` Tableta en vertical → hoja inferior; en horizontal → panel lateral.
    try {
      const mq = window.matchMedia('(orientation: portrait) and (max-width: 64rem)');
      this.vertical.set(mq.matches);
      const al = (e: MediaQueryListEvent): void => this.vertical.set(e.matches);
      mq.addEventListener('change', al);
      this.destroyRef.onDestroy(() => mq.removeEventListener('change', al));
    } catch { /* sin matchMedia: panel lateral */ }
    this.destroyRef.onDestroy(() => { for (const t of this.timers) clearTimeout(t); this.timers.clear(); });
    this.cargar();
    this.api.reasons().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.motivos.set(r ?? []);
        this.lecturaMotivos.set('ok');
        // `[ICR.UI.J]` Precargado: el motivo de una caja sin piezas por caja es el error de unidad.
        if (!this.motivoFijar() && (r ?? []).some((m) => m.code === MOTIVO_CAJA_SIN_PIEZAS)) this.motivoFijar.set(MOTIVO_CAJA_SIN_PIEZAS);
      },
      error: () => { this.motivos.set([]); this.lecturaMotivos.set('error'); },
    });
    this.api.people(this.countId()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: (p) => this.gente.set(p ?? []), error: () => this.gente.set([]) });
    interval(30_000).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.cargar());
    interval(5_000).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.ahora.set(Date.now()));
  }

  cargar(): void {
    const id = this.countId();
    this.cargando.set(true);
    this.ahora.set(Date.now());
    this.api.gate(id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (c) => {
        this.compuerta.set(c);
        this.error.set(null);
        this.cargando.set(false);
        if (c.alcance?.rol === 'capitan' && !this.zonas()) this.cargarZonas();
      },
      error: (e: HttpErrorResponse) => { this.error.set(this.textoError(e)); this.cargando.set(false); },
    });
    // `[ICR.UI.S]` La gente (hora del teléfono, nivel, ritmo, recorrido) y, si hay un anaquel abierto, su nivel por nivel.
    this.cargarGente();
    const abierto = this.anaquel();
    if (abierto) this.cargarDesglose(abierto.anaquel.id);
    // ⛔ `[ICR.UI.J]` Un error de lectura se DICE («No se pudo leer…» y «—»): antes dejaba el
    // tablero en null y la pantalla pintaba cero anaqueles cerrados y «Nada pendiente».
    this.svc.rackBoard(id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (t) => { this.tablero.set(t); this.lecturaCola.set('ok'); },
      error: () => { this.tablero.set(null); this.lecturaCola.set('error'); },
    });
    this.api.sinEquivalencia(id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => { this.sinEquivalencia.set((r ?? []).filter((x) => x.sin_equivalencia_pendiente !== false)); this.lecturaSinEq.set('ok'); },
      error: () => { this.sinEquivalencia.set([]); this.lecturaSinEq.set('error'); },
    });
  }

  /** `[ICR.UI.J]` El mensaje de un lugar (junto a su botón). */
  msg(donde: string): { texto: string; mal: boolean } | null {
    return this.mensajes()[donde] ?? null;
  }

  // ── Recuento en un toque ──────────────────────────────────────────────────────────────────
  /** ¿Esta lista se recuenta producto por producto? (pasan a cero y sobrantes, con renglón). */
  llevaRecuento(k: CondicionDeCompuerta): boolean {
    return k.clave !== 'ubicaciones_cerradas' && this.itemsDe(k).some((it) => !!it.item_id);
  }
  recontadorDe(it: PendienteDeCompuerta): string | null {
    return recontadorPara(it.no_debe_recontar, this.ultimoRecontador(), this.recontador()[it.clave]);
  }
  nombreDe(userId: string): string {
    return this.gentePlana().find((p) => p.user_id === userId)?.nombre ?? 'sin nombre';
  }
  elegirRecontador(userId: string | null): void {
    const p = userId ? this.gentePlana().find((x) => x.user_id === userId) ?? null : null;
    this.ultimoRecontador.set(p);
    guardarRecontador(this.countId(), p);
  }

  // ── Textos ──────────────────────────────────────────────────────────────────────────────
  textoEstado(e: EstadoAnaquel): string { return TEXTO_ESTADO[e]; }
  iconoEstado(e: EstadoAnaquel): string { return ICONO_ESTADO[e]; }
  /** Cada revisión dice su estado en palabras (contrato §2.7), con ícono, nunca sólo color. */
  textoCondicion(k: CondicionDeCompuerta): string {
    return k.estado === 'cumplida' ? 'Cumplida' : k.estado === 'no_medida' ? 'No medida' : 'Falta';
  }
  rotuloZona(z: string): string { return ROTULO_ZONA(z); }
  rotulosZonas(zs: readonly string[]): string { return zs.map(ROTULO_ZONA).join(', '); }
  anaquelesDeZona(z: string): AnaquelDelMapa[] { return this.anaqueles().filter((a) => a.zona === z); }
  codigos(it: PendienteDeCompuerta): string { return (it.donde_buscar ?? []).map((d) => d.codigo).join(', '); }
  cantidadesTexto(cs: { cantidad: number; unidad: string }[]): string { return cs.map((c) => `${Number(c.cantidad).toLocaleString('es-MX')} ${unidadEnPalabras(c.unidad, Number(c.cantidad))}`).join(' + '); }
  /** `[ICR.UI.S]` «en cajas y piezas»: palabras, nunca siglas (auditoría visual del PM, 🟠3). */
  unidadesTexto(us: readonly string[]): string { return listaEnPalabras(us.map((u) => unidadEnPalabras(u, 2))); }
  /**
   * `[ICR.UI.S]` ¿Lleva más de 15 min sin capturas quien tiene este anaquel? Sólo entonces el desglose
   * dice «Primero: ve con …» (auditoría visual del PM, 🟠1). Con la hora del teléfono cuando la hay.
   */
  sinCapturasLargo(aisleId: string | null): boolean {
    const a = this.anaqueles().find((x) => x.id === aisleId);
    return !!a && a.minutos_sin_capturar != null && a.minutos_sin_capturar > MINUTOS_DETENIDO;
  }
  textoVuelta(e: string): string {
    return e === 'tomada' ? 'en curso' : e === 'cerrada' ? 'cerrada' : e === 'vacio_confirmado' ? 'vacío confirmado' : e === 'libre' ? 'sin tomar' : 'todavía no empieza';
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
  ponerRecontador(clave: string, v: string): void {
    this.recontador.set({ ...this.recontador(), [clave]: v });
    // Sin nadie recordado, el que se elige aquí pasa a ser el de los siguientes.
    if (!this.ultimoRecontador() && v) this.elegirRecontador(v);
  }
  ponerPiezas(id: string, v: number | null): void { this.fijarPiezas.set({ ...this.fijarPiezas(), [id]: v }); }

  abrirAnaquel(id: string | null): void {
    this.motivoLiberar.set('');
    this.confirmarLiberar.set(null);
    this.personaAbierta.set(null);
    this.enVivo.set(null);
    this.lecturaEnVivo.set(null);
    this.api.rack(this.countId(), id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      // ⛔ `[ICR.UI.S]` Una forma inesperada (servidor sin la ruta) se dice; nunca truena la plantilla.
      next: (d) => {
        if (d && Array.isArray(d.vueltas) && d.anaquel) this.anaquel.set({ ...d, vueltas: d.vueltas.filter((v) => !!v).map((v) => ({ ...v, pasaron: v.pasaron ?? [], capturados: v.capturados ?? [], sin_capturar: v.sin_capturar ?? [] })) });
        else this.avisar('general', 'No se pudo abrir el anaquel: el servidor no devolvió el detalle esperado.', true);
      },
      error: (e: HttpErrorResponse) => this.avisar('general', `No se pudo abrir el anaquel: ${this.textoError(e)}`, true),
    });
    // `[ICR.UI.S]` Nivel por nivel, en paralelo (si falla, el detalle de la compuerta queda y se dice).
    this.cargarDesglose(id);
  }

  liberar(d: DetalleDeAnaquel, vuelta: number, motivo?: string): void {
    // Al liberar se cierra el detalle: lo que salió bien se dice arriba; un error, junto al botón.
    this.confirmarLiberar.set(null);
    this.correr(this.api.release(this.countId(), d.anaquel.id, vuelta, (motivo ?? this.motivoLiberar()).trim()), 'liberar', `Liberaste ${d.anaquel.codigo}. Lo toma el siguiente que pida anaquel.`, () => {
      this.anaquel.set(null);
    }, 'general');
  }

  recontar(k: CondicionDeCompuerta, it: PendienteDeCompuerta, resultado: 'encontrado' | 'no_esta'): void {
    const quien = this.recontadorDe(it);
    if (!quien) return;
    const lista = k.clave === 'sobrantes_revisados' ? 'sobrante' : (it.lista ?? 'pasan_a_cero');
    const ubic = it.lista === 'falto_en_una_ubicacion' ? (it.ubicacion_id ?? null) : null;
    this.correr(
      this.api.recount(this.countId(), { item_id: it.item_id as string, ubicacion_id: ubic, lista, resultado, recontado_por: quien }),
      `recuento:${k.clave}`,
      textoDelRecuento(this.nombreDe(quien), it.rotulo, lista, resultado),
    );
  }

  declarar(t: Fuera): void {
    const nota = (this.notaFuera()[t] ?? '').trim();
    if (nota.length < 3) return;
    this.correr(this.api.outOfRoute(this.countId(), { tipo: t, nota }), `fuera:${t}`, 'Guardado: queda en el acta.', () => this.ponerNotaFuera(t, ''));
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
      error: (e: HttpErrorResponse) => this.avisar(`muestra:${z}`, this.textoError(e), true),
    });
  }
  private llave(r: { direccion: string; item_id: string; ubicacion_id: string }): string { return `${r.direccion}|${r.item_id}|${r.ubicacion_id}`; }
  respuesta(r: { direccion: string; item_id: string; ubicacion_id: string }): boolean | null { return this.respuestas()[this.llave(r)] ?? null; }
  responder(r: { direccion: string; item_id: string; ubicacion_id: string }, v: boolean): void { this.respuestas.set({ ...this.respuestas(), [this.llave(r)]: v }); }

  guardarMuestra(): void {
    const m = this.muestra();
    if (!m || this.ocupado()) return;
    const renglones = m.renglones
      .filter((x) => this.respuesta(x) !== null)
      .map((x) => ({ direccion: x.direccion, elegido: x.elegido, ubicacion_id: x.ubicacion_id, item_id: x.item_id, en_anaquel: this.respuesta(x) as boolean }));
    this.ocupado.set(true);
    this.api.saveSample(this.countId(), { zona: m.zona, ronda: m.ronda, renglones }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.ocupado.set(false);
        // El diálogo se cierra: el resultado va junto a «Hacer muestra» de esa zona.
        this.avisar(`muestra:${m.zona}`, r.ronda_anterior_fallo && r.ronda > m.ronda ? 'La muestra falló: recuenten la zona entera con otro equipo y vuelvan a muestrear.' : `Muestra guardada: ${r.revisadas} de ${r.de}.`, r.ronda > m.ronda);
        this.muestra.set(null);
        this.cargar();
      },
      error: (e: HttpErrorResponse) => { this.ocupado.set(false); this.avisar('muestra-dialogo', this.textoError(e), true); },
    });
  }

  fijar(r: RenglonSinEquivalencia): void {
    const q = this.fijarPiezas()[r.id];
    const motivo = this.motivoFijar();
    if (porQueNoFijar(q, motivo, this.ocupado())) return;
    const base = palabraDeUnidad(r.unidad_base, Number(q));
    this.correr(this.api.fijar(this.countId(), r.id, { final_qty: Number(q), reason_code: motivo as string, notes: `Fijado a mano en la unidad de Kepler (${r.unidad_base ?? 'sin dato'}): se contó en otra unidad` }), `fijar:${r.id}`, `Guardaste ${r.product_name || r.sku || 'el producto'}: ${Number(q).toLocaleString('es-MX')} ${base} en total. Queda resuelto.`);
  }

  cargarZonas(): void {
    this.api.zones(this.countId()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: (z) => this.zonas.set(z), error: () => this.zonas.set(null) });
  }

  asignarZonas(userId: string, zonas: string[] | null): void {
    this.correr(this.api.setZones(this.countId(), userId, zonas ?? []), `zonas:${userId}`, 'Zonas guardadas: ya sólo ve las suyas.', () => this.cargarZonas());
  }

  firmar(): void {
    if (!this.puedeFirmar()) return;
    const hora = new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: false });
    this.correr(this.api.sign(this.countId()), 'firma', `Firmaste el acta del ${this.nombreConteo()} como ${this.firmante()}, ${hora}.`);
  }

  /**
   * Una escritura: botón apagado en el primer clic, resultado JUNTO al botón (`donde`) y recarga.
   * `dondeOk` = dónde va lo que salió bien cuando el botón desaparece al terminar (un detalle que se cierra).
   */
  private correr<T>(obs: Observable<T>, donde: string, ok: string, despues?: () => void, dondeOk: string = donde): void {
    if (this.ocupado()) return;
    this.ocupado.set(true);
    this.quitarMensaje(donde);
    obs.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => { this.ocupado.set(false); this.avisar(dondeOk, ok, false); despues?.(); this.cargar(); },
      error: (e: HttpErrorResponse) => { this.ocupado.set(false); this.avisar(donde, this.textoError(e), true); this.cargar(); },
    });
  }

  /** `[ICR.UI.J]` Pone el resultado en su lugar; si salió bien, se quita solo a los 5 s. */
  avisar(donde: string, texto: string, mal: boolean): void {
    const m = { texto, mal };
    this.mensajes.update((x) => ({ ...x, [donde]: m }));
    if (mal) return;
    const t = setTimeout(() => {
      this.timers.delete(t);
      if (this.mensajes()[donde] === m) this.quitarMensaje(donde);
    }, MS_MENSAJE);
    this.timers.add(t);
  }

  private quitarMensaje(donde: string): void {
    if (!(donde in this.mensajes())) return;
    this.mensajes.update((x) => {
      const n = { ...x };
      delete n[donde];
      return n;
    });
  }

  private textoError(e: HttpErrorResponse): string {
    const b = e?.error as { message?: string | string[] } | null;
    const m = Array.isArray(b?.message) ? b?.message.join(' ') : b?.message;
    return m || (e?.status === 0 ? 'Sin conexión con el servidor.' : 'No se pudo completar.');
  }
}

/** `[ICR.UI.J]` La confirmación de un recuento (contrato §4): quién, qué, y qué pasa después. */
export function textoDelRecuento(quien: string, producto: string, lista: string, resultado: 'encontrado' | 'no_esta'): string {
  if (resultado === 'encontrado') return `${quien} recontó ${producto}: sí está. Que se capture en el conteo.`;
  return lista === 'sobrante'
    ? `${quien} recontó ${producto}: no está. No se toma como sobrante.`
    : `${quien} recontó ${producto}: no está. Pasa a cero al firmar el acta.`;
}

/** `[ICR.UI.J]` El último recontador, por folio, en este aparato. Sin almacenamiento, no se recuerda (no falla). */
function llaveRecontador(countId: string): string {
  return `icr.recontador.${countId}`;
}
export function leerRecontador(countId: string): { user_id: string; nombre: string } | null {
  try {
    const v = JSON.parse(localStorage.getItem(llaveRecontador(countId)) ?? 'null') as { user_id?: unknown; nombre?: unknown } | null;
    return v && typeof v.user_id === 'string' && typeof v.nombre === 'string' ? { user_id: v.user_id, nombre: v.nombre } : null;
  } catch {
    return null;
  }
}
function guardarRecontador(countId: string, p: { user_id: string; nombre: string } | null): void {
  try {
    if (p) localStorage.setItem(llaveRecontador(countId), JSON.stringify(p));
    else localStorage.removeItem(llaveRecontador(countId));
  } catch {
    /* sin almacenamiento: sólo no se recuerda */
  }
}
