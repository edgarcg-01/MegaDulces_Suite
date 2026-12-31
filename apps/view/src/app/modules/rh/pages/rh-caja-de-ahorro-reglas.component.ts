import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { rxResource } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { TableModule } from 'primeng/table';
import { MessageService } from 'primeng/api';
import { ToastModule } from 'primeng/toast';
import type {
  BaseDeLaTasaHttp, CondicionDelSolicitanteHttp, ReglasDelPrestamoHttp, ResultadoDeReglaHttp, TasaDelPrestamoHttp,
} from '@megadulces/contracts';
import { Observable } from 'rxjs';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { SegmentedComponent, type SegOption } from '../../../shared/components/segmented/segmented.component';
import { Permission } from '../../../core/constants/permissions';
import { PermissionsService } from '../../../core/services/permissions.service';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { CajaDeAhorroService } from '../caja-de-ahorro.service';
import { centavosDePesos } from '../caja-de-ahorro-padron-formato';
import {
  cierreAbierto, comoSeFijo, faltaEnPalabras, queLeFaltaAlCierre, fechaLarga, filasDePlazos, historial, primerCampoDeLaTasa, queLeFaltaALaTasa,
  queLeFaltaAlTope, semanasTecleadas, tasaDelPlazoPrevia, tasaEnPalabras, tasaTecleada, topeEnPalabras,
  topeProgramado, topeVigente, type FilaDePlazo, type FormaDeTasa,
} from '../caja-de-ahorro-reglas-formato';

/**
 * `[CAH.1.4r]` **Reglas del préstamo** — la tasa de cada plazo, el tope por persona y (`[CAH.1.4p]`) el
 * cierre del ciclo: el último sábado con descuento, después del cual ningún préstamo puede terminar.
 *
 * Tipo de pantalla: **`catalogo`** (`docs/TIPOS_DE_PANTALLA.md`). La pregunta que cierra, en una
 * oración: **«¿con qué tasa y hasta cuánto se presta hoy?»**.
 *
 * ── Las cinco preguntas (skill `diseno` §0b), contestadas ANTES de la plantilla ──────────────
 *
 * 1. **Ve, en orden:** si ya se puede prestar o qué falta (sin tope o sin tasa para socios la base
 *    no deja prestar); el tope por persona; la tabla de plazos con la tasa de socio y de quien no es
 *    socio, cada una con lo que ya está programado para después.
 * 2. **No ve:** las reglas que ya no rigen (a un clic, con su conteo); la clave del permiso; ningún
 *    identificador interno.
 * 3. **Alcance:** «Fijar tasa» es la acción primaria y abre con el foco en el primer campo vacío; la
 *    tasa se ve convertida a todo el plazo antes de guardar; «Cambiar» en cada plazo abre lo mismo ya
 *    lleno. Si falta una regla, el aviso trae el botón de lo que falta. Quién la dictó se escoge (no se
 *    teclea), el año del cierre sale del sábado, y un error al guardar se queda dentro del diálogo.
 *    Celular: la tabla se apila y los diálogos ocupan el ancho.
 * 4. **Ligas:** la decide Dirección (fuera de la Suite); de aquí la toma el préstamo al otorgarse y
 *    la conserva aunque la regla cambie después.
 * 5. **Le toca:** sí. Sólo cambia quien tiene la llave `HR_CAJA_AHORRO_REGLAS`; mirar es la llave de
 *    ver la caja de ahorro.
 *
 * ⛔ Ninguna regla se edita ni se borra, y ninguna se fija hacia atrás: se fija otra desde hoy o
 * después y la anterior se cierra el día antes. La base lo hace cumplir aunque la pantalla falle.
 */
@Component({
  selector: 'app-rh-caja-de-ahorro-reglas',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [MessageService],
  imports: [
    FormsModule, ButtonModule, DialogModule, InputTextModule, SelectModule, TableModule, ToastModule,
    LoadStateComponent, SegmentedComponent,
  ],
  template: `
    <section class="surf-page rg-page">
      <header class="surf-page-head">
        <div>
          <h1>Reglas del préstamo</h1>
          <p class="rg-sub">La tasa de cada plazo, el tope por persona y el cierre del ciclo. Las fija Dirección; el cierre, Finanzas o Dirección.</p>
        </div>
        @if (puedeCambiar) {
          <button pButton type="button" (click)="abrirTasa()">Fijar tasa</button>
        }
      </header>

      <app-load-state [loading]="res.isLoading() && !reglas()" [error]="error()" [isEmpty]="false"
                      (retry)="res.reload()">
        @if (reglas(); as r) {
          @if (falta(); as f) {
            <div class="rg-aviso" role="status">
              <i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
              <span>{{ f }}</span>
              @if (puedeCambiar) {
                <span class="rg-aviso-acc">
                  @if (!tope()) { <button pButton type="button" size="small" (click)="abrirTope()">Fijar tope</button> }
                  @if (!cierre()) { <button pButton type="button" size="small" (click)="abrirCierre()">Fijar cierre</button> }
                  @if (!hayTasaDeSocios()) { <button pButton type="button" size="small" (click)="abrirTasa()">Fijar tasa para socios</button> }
                </span>
              }
            </div>
          } @else {
            <p class="rg-listo" role="status">
              <i class="pi pi-check" aria-hidden="true"></i><span>Con estas reglas ya se puede prestar.</span>
            </p>
          }

          <section class="rg-bloque" aria-labelledby="rg-tope-t">
            <div class="rg-bloque-head">
              <h2 id="rg-tope-t" class="rg-h2">Tope por persona</h2>
              @if (puedeCambiar) {
                <button pButton type="button" size="small" severity="secondary" [outlined]="true"
                        (click)="abrirTope()">{{ tope() ? 'Cambiar tope' : 'Fijar tope' }}</button>
              }
            </div>
            <p class="rg-cifra">{{ topeTexto() }}</p>
            <p class="rg-nota">Lo que se entrega, sin interés ni cargos.</p>
            @if (tope(); as t) {
              <p class="rg-nota">Rige desde el {{ fecha(t.desde) }}. Lo dictó {{ t.autoridad }}.</p>
            }
            @if (topeDespues(); as p) {
              <p class="rg-prog">Desde el {{ fecha(p.desde) }}: {{ topeEnPalabras(p) }}. Lo dictó {{ p.autoridad }}.</p>
            }
          </section>

          <section class="rg-bloque" aria-labelledby="rg-cierre-t">
            <div class="rg-bloque-head">
              <h2 id="rg-cierre-t" class="rg-h2">Cierre del ciclo</h2>
              @if (puedeCambiar) {
                <button pButton type="button" size="small" severity="secondary" [outlined]="true"
                        [disabled]="!!cierre()?.enUso" (click)="abrirCierre()">{{ cierre() ? 'Corregir cierre' : 'Fijar cierre' }}</button>
              }
            </div>
            @if (cierre(); as c) {
              <p class="rg-cifra">{{ fecha(c.ultimoSabado) }}</p>
              <p class="rg-nota">Último sábado con descuento del ciclo {{ c.year }}: ningún préstamo termina después. Lo dictó {{ c.autoridad }}.</p>
              @if (c.enUso) { <p class="rg-nota">Ya lo usa un préstamo: no se mueve.</p> }
            } @else {
              <p class="rg-cifra">Sin fijar</p>
              <p class="rg-nota">Sin cierre no se presta: el último abono no tendría tope.</p>
            }
          </section>

          <section class="rg-bloque" aria-labelledby="rg-tasas-t">
            <h2 id="rg-tasas-t" class="rg-h2">Tasa por plazo</h2>
            <p class="rg-nota">El préstamo cobra la tasa de todo el plazo sobre lo que se entrega.</p>
            @if (!filas().length) {
              <p class="rg-vacio">Ningún plazo todavía.@if (puedeCambiar) { Fija la primera tasa para socios con «Fijar tasa». }</p>
            } @else {
              <div class="dt-scope">
              <p-table [value]="filas()" dataKey="semanas"
                       class="surf-table surf-table--plain dt-stack" [tableStyle]="{ 'min-width': '40rem' }">
                <ng-template #header>
                  <tr>
                    <th scope="col">Plazo</th>
                    <th scope="col">Socios</th>
                    <th scope="col">Quien no es socio</th>
                    @if (puedeCambiar) { <th scope="col" class="rg-acc"><span class="sr-only">Acciones</span></th> }
                  </tr>
                </ng-template>
                <ng-template #body let-f>
                  <tr>
                    <td data-label="Plazo" role="cell" class="rg-plazo">{{ f.semanas }} semanas</td>
                    @for (c of [f.socio, f.noSocio]; track $index) {
                      <td [attr.data-label]="$index === 0 ? 'Socios' : 'Quien no es socio'" role="cell">
                        @if (c.vigente; as t) {
                          <span class="rg-tasa">{{ tasa(t) }}</span>
                          @if (fijo(t); as x) { <span class="rg-chico">{{ x }}</span> }
                        } @else {
                          <span class="rg-chico">No se ofrece</span>
                        }
                        @if (c.programada; as p) {
                          <span class="rg-prog">Desde el {{ fecha(p.desde) }}: {{ tasa(p) }}</span>
                        } @else if (c.vigente?.hasta) {
                          <span class="rg-prog">Se deja de ofrecer el {{ fecha(diaSiguiente(c.vigente.hasta)) }}</span>
                        }
                      </td>
                    }
                    @if (puedeCambiar) {
                      <td class="rg-acc dt-actions" role="cell">
                        <button pButton type="button" size="small" severity="secondary" [outlined]="true"
                                [attr.aria-label]="'Cambiar la tasa a ' + f.semanas + ' semanas'"
                                (click)="cambiarPlazo(f)">Cambiar</button>
                        @if (ofrecidas(f).length) {
                          <button pButton type="button" size="small" severity="secondary" [text]="true"
                                  [attr.aria-label]="'Dejar de ofrecer el plazo de ' + f.semanas + ' semanas'"
                                  (click)="abrirRetiro(f)">Dejar de ofrecer</button>
                        }
                      </td>
                    }
                  </tr>
                </ng-template>
              </p-table>
              </div>
            }
          </section>

          @if (pasadas().length) {
            <div>
              <button pButton type="button" size="small" [text]="true" severity="secondary"
                      (click)="verHistorial.set(!verHistorial())">
                {{ verHistorial() ? 'Ocultar reglas anteriores' : 'Ver reglas anteriores (' + pasadas().length + ')' }}
              </button>
            </div>
            @if (verHistorial()) {
              <div class="dt-scope">
              <p-table [value]="pasadas()" dataKey="id" class="surf-table surf-table--plain dt-stack"
                       [tableStyle]="{ 'min-width': '40rem' }">
                <ng-template #header>
                  <tr>
                    <th scope="col">Regla</th>
                    <th scope="col" title="El tope va en pesos, sin IVA; las tasas, en porcentaje">Valor</th>
                    <th scope="col" pSortableColumn="desde">Rigió desde <p-sort-icon field="desde" /></th>
                    <th scope="col" pSortableColumn="hasta">Hasta <p-sort-icon field="hasta" /></th>
                    <th scope="col">Lo dictó</th>
                  </tr>
                </ng-template>
                <ng-template #body let-h>
                  <tr>
                    <td data-label="Regla" role="cell">{{ h.que }}</td>
                    <td data-label="Valor (tope sin IVA o tasa)" role="cell">{{ h.valor }}</td>
                    <td data-label="Rigió desde" role="cell">{{ fecha(h.desde) }}</td>
                    <td data-label="Hasta" role="cell">{{ fecha(h.hasta) }}</td>
                    <td data-label="Lo dictó" role="cell">{{ h.autoridad }}</td>
                  </tr>
                </ng-template>
              </p-table>
              </div>
            }
          }
        }
      </app-load-state>

      <p-dialog [visible]="dlgTasa()" (visibleChange)="dlgTasa.set($event)" [modal]="true" [header]="tituloTasa()"
                [style]="{ width: '30rem' }" [draggable]="false" [closeOnEscape]="false" (onShow)="enfocarTasa()">
        <div class="rg-form">
          <span class="rg-label" id="rg-para-l">Para</span>
          <app-segmented [options]="condiciones" [value]="tCondicion()" ariaLabel="A quién aplica la tasa"
                         (valueChange)="tCondicion.set($any($event))" />
          <label for="rg-semanas">Plazo en semanas</label>
          <input pInputText id="rg-semanas" inputmode="numeric" autocomplete="off"
                 [ngModel]="tSemanas()" (ngModelChange)="tSemanas.set($event)" />
          <label for="rg-tasa">Tasa, en por ciento</label>
          <div class="rg-fila">
            <input pInputText id="rg-tasa" inputmode="decimal" autocomplete="off"
                   [ngModel]="tTasa()" (ngModelChange)="tTasa.set($event)" />
            <app-segmented [options]="bases" [value]="tBase()" ariaLabel="Cómo está escrita la tasa"
                           (valueChange)="tBase.set($any($event))" />
          </div>
          @if (previa(); as p) { <p class="rg-previa">{{ p }}</p> }
          @if (vigenteDelPlazo(); as v) {
            <p class="rg-nota">Hoy rige {{ tasa(v) }}. La nueva la reemplaza desde el día que pongas.</p>
          }
          <label for="rg-desde">Desde qué día rige</label>
          <input pInputText id="rg-desde" type="date" [min]="hoy()"
                 [ngModel]="tDesde()" (ngModelChange)="tDesde.set($event)" />
          <label for="rg-autoridad">Quién la dictó</label>
          <p-select inputId="rg-autoridad" [options]="autoridades" appendTo="body" placeholder="Escoge"
                    [ngModel]="tAutoridad() || null" (ngModelChange)="tAutoridad.set($event ?? '')" />
          <label for="rg-ref">Referencia (opcional)</label>
          <input pInputText id="rg-ref" autocomplete="off"
                 [ngModel]="tReferencia()" (ngModelChange)="tReferencia.set($event)" placeholder="Acta, correo o minuta" />
          <p class="rg-nota">Lo que ya se prestó conserva la tasa con la que se otorgó.</p>
          @if (errorDlg(); as e) { <p class="rg-error" role="alert">{{ e }}</p> }
        </div>
        <ng-template #footer>
          <span class="rg-porque">{{ faltaTasa() }}</span>
          <button pButton type="button" [text]="true" severity="secondary" (click)="dlgTasa.set(false)">Cancelar</button>
          <button pButton type="button" id="rg-guardar-tasa" [disabled]="!!faltaTasa() || guardando()"
                  [loading]="guardando()" (click)="guardarTasa()">{{ tituloTasa() }}</button>
        </ng-template>
      </p-dialog>

      <p-dialog [visible]="dlgTope()" (visibleChange)="dlgTope.set($event)" [modal]="true"
                [header]="tope() ? 'Cambiar tope' : 'Fijar tope'"
                [style]="{ width: '28rem' }" [draggable]="false" [closeOnEscape]="false" (onShow)="enfocar('rg-monto')">
        <div class="rg-form">
          <label for="rg-monto">Monto por persona, en pesos</label>
          <input pInputText id="rg-monto" inputmode="decimal" autocomplete="off"
                 [ngModel]="mMonto()" (ngModelChange)="mMonto.set($event)" />
          <p class="rg-nota">Lo que se entrega, sin interés ni cargos. Nunca se presta más de lo que hay en el fondo.</p>
          <label for="rg-tdesde">Desde qué día rige</label>
          <input pInputText id="rg-tdesde" type="date" [min]="hoy()"
                 [ngModel]="mDesde()" (ngModelChange)="mDesde.set($event)" />
          <label for="rg-tautoridad">Quién lo dictó</label>
          <p-select inputId="rg-tautoridad" [options]="autoridades" appendTo="body" placeholder="Escoge"
                    [ngModel]="mAutoridad() || null" (ngModelChange)="mAutoridad.set($event ?? '')" />
          <label for="rg-tref">Referencia (opcional)</label>
          <input pInputText id="rg-tref" autocomplete="off"
                 [ngModel]="mReferencia()" (ngModelChange)="mReferencia.set($event)" placeholder="Acta, correo o minuta" />
          @if (errorDlg(); as e) { <p class="rg-error" role="alert">{{ e }}</p> }
        </div>
        <ng-template #footer>
          <span class="rg-porque">{{ faltaTope() }}</span>
          <button pButton type="button" [text]="true" severity="secondary" (click)="dlgTope.set(false)">Cancelar</button>
          <button pButton type="button" [disabled]="!!faltaTope() || guardando()"
                  [loading]="guardando()" (click)="guardarTope()">{{ tope() ? 'Cambiar tope' : 'Fijar tope' }}</button>
        </ng-template>
      </p-dialog>

      <p-dialog [visible]="dlgCierre()" (visibleChange)="dlgCierre.set($event)" [modal]="true"
                [header]="cierre() ? 'Corregir cierre' : 'Fijar cierre'"
                [style]="{ width: '28rem' }" [draggable]="false" [closeOnEscape]="false" (onShow)="enfocar('rg-csab')">
        <div class="rg-form">
          <label for="rg-csab">Último sábado con descuento</label>
          <input pInputText id="rg-csab" type="date" [min]="hoy()"
                 [ngModel]="cSabado()" (ngModelChange)="cSabado.set($event)" />
          <p class="rg-nota">{{ cSabado() ? 'Cierra el ciclo ' + cSabado().slice(0, 4) + '. ' : '' }}Ningún préstamo puede tener su último abono después de ese día. Una vez que lo usa un préstamo, ya no se mueve.</p>
          <label for="rg-cautoridad">Quién lo dictó</label>
          <p-select inputId="rg-cautoridad" [options]="autoridades" appendTo="body" placeholder="Escoge"
                    [ngModel]="cAutoridad() || null" (ngModelChange)="cAutoridad.set($event ?? '')" />
          <label for="rg-cref">Referencia (opcional)</label>
          <input pInputText id="rg-cref" autocomplete="off"
                 [ngModel]="cReferencia()" (ngModelChange)="cReferencia.set($event)" placeholder="Acta, correo o minuta" />
          @if (errorDlg(); as e) { <p class="rg-error" role="alert">{{ e }}</p> }
        </div>
        <ng-template #footer>
          <span class="rg-porque">{{ faltaCierre() }}</span>
          <button pButton type="button" [text]="true" severity="secondary" (click)="dlgCierre.set(false)">Cancelar</button>
          <button pButton type="button" [disabled]="!!faltaCierre() || guardando()"
                  [loading]="guardando()" (click)="guardarCierre()">{{ cierre() ? 'Corregir cierre' : 'Fijar cierre' }}</button>
        </ng-template>
      </p-dialog>

      <p-dialog [visible]="!!retiro()" (visibleChange)="!$event && retiro.set(null)" [modal]="true"
                [header]="'Dejar de ofrecer ' + (retiro()?.semanas ?? '') + ' semanas'"
                [style]="{ width: '28rem' }" [draggable]="false">
        <div class="rg-form">
          @if (retiroOpciones().length > 1) {
            <span class="rg-label">Para</span>
            <app-segmented [options]="retiroOpciones()" [value]="rCondicion()" ariaLabel="A quién se deja de ofrecer"
                           (valueChange)="rCondicion.set($any($event))" />
          } @else {
            <p class="rg-nota">Para {{ rCondicion() === 'socio' ? 'socios' : 'quien no es socio' }}.</p>
          }
          <label for="rg-rdesde">Desde qué día ya no se ofrece</label>
          <input pInputText id="rg-rdesde" type="date" [min]="hoy()"
                 [ngModel]="rDesde()" (ngModelChange)="rDesde.set($event)" />
          @if (retiroEsElUltimo(); as u) { <p class="rg-alerta" role="alert">{{ u }}</p> }
          <p class="rg-nota">No borra nada: los préstamos ya otorgados siguen igual, y el plazo se puede volver a ofrecer fijándole una tasa.</p>
          @if (errorDlg(); as e) { <p class="rg-error" role="alert">{{ e }}</p> }
        </div>
        <ng-template #footer>
          <span class="rg-porque">{{ rDesde() ? '' : 'Escribe desde qué día.' }}</span>
          <button pButton type="button" [text]="true" severity="secondary" (click)="retiro.set(null)">Cancelar</button>
          <button pButton type="button" severity="danger" [disabled]="!rDesde() || guardando()"
                  [loading]="guardando()" (click)="guardarRetiro()">Dejar de ofrecer</button>
        </ng-template>
      </p-dialog>

      <p-toast position="bottom-right" />
    </section>
  `,
  styles: [`
    :host { display: block; container-type: inline-size; }
    .dt-scope { min-width: 0; }
    .rg-page { display: flex; flex-direction: column; gap: var(--sp-4); min-height: 0; }
    .rg-sub { margin: var(--sp-1) 0 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .rg-aviso, .rg-listo { display: flex; gap: var(--sp-2); align-items: flex-start; margin: 0;
                           padding: var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-md);
                           font-size: var(--fs-sm); }
    .rg-aviso { flex-wrap: wrap; background: var(--warn-soft-bg); color: var(--warn-soft-fg); }
    .rg-aviso-acc { display: flex; flex-wrap: wrap; gap: var(--sp-2); flex-basis: 100%; }
    .rg-error, .rg-alerta { margin: 0; font-size: var(--fs-sm); color: var(--bad-fg); }
    .rg-form p-select { width: 100%; }
    .rg-listo { color: var(--fg-2); }
    .rg-bloque { display: flex; flex-direction: column; gap: var(--sp-1); min-width: 0; }
    .rg-bloque-head { display: flex; flex-wrap: wrap; gap: var(--sp-3); align-items: center; justify-content: space-between; }
    .rg-h2 { margin: 0; font-size: var(--fs-h3); font-weight: var(--fw-medium); color: var(--fg-1); }
    .rg-cifra { margin: var(--sp-1) 0 0; font-size: var(--fs-lg); font-weight: var(--fw-medium); color: var(--fg-1);
                font-variant-numeric: tabular-nums; }
    .rg-nota { margin: 0; font-size: var(--fs-xs); color: var(--text-muted); }
    .rg-vacio { margin: var(--sp-2) 0 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .rg-prog { display: block; margin: var(--sp-1) 0 0; font-size: var(--fs-xs); color: var(--fg-2); }
    .rg-plazo { font-weight: var(--fw-medium); color: var(--fg-1); white-space: nowrap; }
    .rg-tasa { display: block; color: var(--fg-1); font-variant-numeric: tabular-nums; }
    .rg-chico { display: block; font-size: var(--fs-xs); color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .rg-acc { text-align: right; white-space: nowrap; }
    .rg-acc button + button { margin-left: var(--sp-4); }
    .rg-form { display: flex; flex-direction: column; gap: var(--sp-2); }
    .rg-form label, .rg-label { font-size: var(--fs-sm); color: var(--fg-2); }
    .rg-form input { width: 100%; }
    .rg-fila { display: flex; flex-wrap: wrap; gap: var(--sp-2); align-items: center; }
    .rg-fila input { flex: 1 1 8rem; width: auto; }
    .rg-previa { margin: 0; font-size: var(--fs-sm); font-weight: var(--fw-medium); color: var(--fg-1);
                 font-variant-numeric: tabular-nums; }
    .rg-porque { font-size: var(--fs-sm); color: var(--text-muted); margin: 0 auto 0 0; }
  `],
})
export class RhCajaDeAhorroReglasComponent {
  private readonly svc = inject(CajaDeAhorroService);
  private readonly avisos = inject(MessageService);
  private readonly perms = inject(PermissionsService);
  private readonly doc = inject(DOCUMENT);

  readonly puedeCambiar = this.perms.has(Permission.HR_CAJA_AHORRO_REGLAS);

  readonly condiciones: SegOption[] = [{ label: 'Socios', value: 'socio' }, { label: 'Quien no es socio', value: 'no_socio' }];
  readonly bases: SegOption[] = [{ label: 'Por semana', value: 'semanal' }, { label: 'Por todo el plazo', value: 'del_plazo' }];
  /** Quién dicta una regla: las dos autoridades que fijan reglas del préstamo. Se escoge para que no haya «direccion» y «Dirección». */
  readonly autoridades = ['Dirección', 'Finanzas'];
  /** El error del último guardado, DENTRO del diálogo: un aviso que se va solo a los 9 segundos no se alcanza a leer. */
  readonly errorDlg = signal('');

  readonly res = rxResource({ stream: () => this.svc.reglas() });
  /** Lo último leído, o lo que devolvió el último cambio: así no hace falta volver a leer. */
  private readonly despues = signal<ReglasDelPrestamoHttp | null>(null);
  readonly reglas = computed<ReglasDelPrestamoHttp | null>(() => {
    const d = this.despues();
    const leidas = this.res.hasValue() ? this.res.value() : null;   // se lee SIEMPRE: si no, no recalcula
    return d ?? leidas ?? null;
  });
  readonly error = computed(() => {
    const e = this.res.error() as HttpErrorResponse | undefined;
    return e ? motivoHttp(e, 'leer las reglas del préstamo') : null;
  });

  readonly hoy = computed(() => this.reglas()?.hoy ?? '');
  readonly falta = computed(() => faltaEnPalabras(this.reglas()));
  readonly tope = computed(() => topeVigente(this.reglas()));
  readonly topeDespues = computed(() => topeProgramado(this.reglas()));
  readonly topeTexto = computed(() => topeEnPalabras(this.tope()));
  readonly filas = computed(() => filasDePlazos(this.reglas()));
  readonly pasadas = computed(() => historial(this.reglas()));
  readonly hayTasaDeSocios = computed(() => this.filas().some((f) => !!f.socio.vigente));
  readonly verHistorial = signal(false);
  readonly guardando = signal(false);

  // ── Fijar tasa ──
  readonly dlgTasa = signal(false);
  readonly tCondicion = signal<CondicionDelSolicitanteHttp>('socio');
  readonly tSemanas = signal('');
  readonly tTasa = signal('');
  readonly tBase = signal<BaseDeLaTasaHttp>('semanal');
  readonly tDesde = signal('');
  readonly tAutoridad = signal('');
  readonly tReferencia = signal('');
  readonly formaTasa = computed<FormaDeTasa>(() => ({
    condicion: this.tCondicion(), semanas: this.tSemanas(), tasa: this.tTasa(), base: this.tBase(),
    desde: this.tDesde(), autoridad: this.tAutoridad(),
  }));
  readonly faltaTasa = computed(() => queLeFaltaALaTasa(this.formaTasa()));
  /** «Cambiar tasa» si ese plazo ya tiene una para esa condición; «Fijar tasa» si es nuevo. */
  readonly tituloTasa = computed(() => (this.vigenteDelPlazo() ? 'Cambiar tasa' : 'Fijar tasa'));
  readonly previa = computed(() => tasaDelPlazoPrevia(this.formaTasa()));
  /** La tasa que hoy rige para ese plazo y esa condición, para que se vea qué se reemplaza. */
  readonly vigenteDelPlazo = computed<TasaDelPrestamoHttp | null>(() => {
    const s = semanasTecleadas(this.tSemanas());
    const c = this.tCondicion();
    const filas = this.filas();                         // se lee SIEMPRE: si no, no recalcula
    if (s === null) return null;
    const f = filas.find((x) => x.semanas === s);
    return (c === 'socio' ? f?.socio.vigente : f?.noSocio.vigente) ?? null;
  });

  // ── Tope ──
  readonly dlgTope = signal(false);
  readonly mMonto = signal('');
  readonly mDesde = signal('');
  readonly mAutoridad = signal('');
  readonly mReferencia = signal('');
  readonly faltaTope = computed(() => queLeFaltaAlTope({ monto: this.mMonto(), desde: this.mDesde(), autoridad: this.mAutoridad() }));

  // ── Cierre del ciclo ──
  readonly cierre = computed(() => cierreAbierto(this.reglas()));
  readonly dlgCierre = signal(false);
  readonly cSabado = signal('');
  readonly cAutoridad = signal('');
  readonly cReferencia = signal('');
  /** El año del ciclo sale del sábado: no se pregunta lo que el sistema ya sabe. */
  readonly faltaCierre = computed(() => (this.cSabado()
    ? queLeFaltaAlCierre({ year: this.cSabado().slice(0, 4), ultimoSabado: this.cSabado(), autoridad: this.cAutoridad() })
    : 'Escoge el último sábado con descuento.'));

  // ── Dejar de ofrecer ──
  readonly retiro = signal<FilaDePlazo | null>(null);
  readonly rCondicion = signal<CondicionDelSolicitanteHttp>('socio');
  readonly rDesde = signal('');
  /** Si se retira el último plazo que se ofrece a esa condición, a esa condición ya no se le podrá prestar. */
  readonly retiroEsElUltimo = computed(() => {
    const c = this.rCondicion();
    const quedan = this.filas().filter((f) => this.ofrecidas(f).includes(c)).length;
    if (!this.retiro() || quedan > 1) return '';
    return c === 'socio'
      ? 'Es el último plazo que se ofrece a socios: desde ese día ya no se podrá prestar a socios.'
      : 'Es el último plazo que se ofrece a quien no es socio: desde ese día ya no se le podrá prestar.';
  });
  readonly retiroOpciones = computed<SegOption[]>(() => {
    const f = this.retiro();
    return f ? this.condiciones.filter((o) => this.ofrecidas(f).includes(o.value as CondicionDelSolicitanteHttp)) : [];
  });

  /** Lo que el último formulario tecleó en «quién lo dictó»: se repite en el siguiente (regla 7). */
  private ultimaAutoridad = '';

  tasa(t: TasaDelPrestamoHttp): string { return tasaEnPalabras(t); }
  fijo(t: TasaDelPrestamoHttp): string { return comoSeFijo(t); }
  fecha(iso: string | null): string { return fechaLarga(iso); }
  topeEnPalabras = topeEnPalabras;

  diaSiguiente(iso: string): string {
    const d = new Date(`${iso}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 1);
    return d.toISOString().slice(0, 10);
  }

  /** Las condiciones a las que hoy se ofrece ese plazo y todavía no tienen fecha de cierre. */
  ofrecidas(f: FilaDePlazo): CondicionDelSolicitanteHttp[] {
    const r: CondicionDelSolicitanteHttp[] = [];
    if (f.socio.vigente && !f.socio.vigente.hasta) r.push('socio');
    if (f.noSocio.vigente && !f.noSocio.vigente.hasta) r.push('no_socio');
    return r;
  }

  abrirTasa(): void {
    this.llenarTasa('socio', '', '', 'semanal');
  }

  /** «Cambiar» en un plazo: el plazo y la tasa que rige ya vienen puestos. */
  cambiarPlazo(f: FilaDePlazo): void {
    const t = f.socio.vigente ?? f.noSocio.vigente;
    const condicion: CondicionDelSolicitanteHttp = f.socio.vigente || !f.noSocio.vigente ? 'socio' : 'no_socio';
    const base: BaseDeLaTasaHttp = t?.base === 'del_plazo' ? 'del_plazo' : 'semanal';
    this.llenarTasa(condicion, String(f.semanas), t ? String(Number(t.tasaPct)) : '', base);
  }

  private llenarTasa(c: CondicionDelSolicitanteHttp, semanas: string, tasa: string, base: BaseDeLaTasaHttp): void {
    this.tCondicion.set(c);
    this.tSemanas.set(semanas);
    this.tTasa.set(tasa);
    this.tBase.set(base);
    this.tDesde.set(this.hoy());
    this.tAutoridad.set(this.ultimaAutoridad);
    this.tReferencia.set('');
    this.errorDlg.set('');
    this.dlgTasa.set(true);
  }

  enfocarTasa(): void { this.enfocar(primerCampoDeLaTasa(this.formaTasa())); }
  enfocar(id: string): void { this.doc.getElementById(id)?.focus(); }

  /** «Cambiar tope» abre con el monto que rige: se corrige, no se vuelve a teclear. */
  abrirTope(): void {
    const t = this.tope();
    const c = t ? t.maximoMinor.padStart(3, '0') : '';
    this.mMonto.set(c ? `${c.slice(0, -2)}.${c.slice(-2)}` : '');
    this.errorDlg.set('');
    this.mDesde.set(this.hoy());
    this.mAutoridad.set(this.ultimaAutoridad);
    this.mReferencia.set('');
    this.dlgTope.set(true);
  }

  /** Abre con el ciclo abierto ya puesto, para corregirlo; si no hay, con el año en curso. */
  abrirCierre(): void {
    const c = this.cierre();
    this.cSabado.set(c?.ultimoSabado ?? '');
    this.errorDlg.set('');
    this.cAutoridad.set(this.ultimaAutoridad);
    this.cReferencia.set('');
    this.dlgCierre.set(true);
  }

  guardarCierre(): void {
    if (this.faltaCierre() || this.guardando()) return;
    const autoridad = this.cAutoridad().trim();
    this.enviar(this.svc.fijarCierre({
      year: Number(this.cSabado().slice(0, 4)), ultimoSabado: this.cSabado(), autoridad, referencia: this.cReferencia().trim() || undefined,
    }), 'fijar el cierre del ciclo', () => { this.ultimaAutoridad = autoridad; this.dlgCierre.set(false); });
  }

  abrirRetiro(f: FilaDePlazo): void {
    this.rCondicion.set(this.ofrecidas(f)[0] ?? 'socio');
    this.rDesde.set('');
    this.errorDlg.set('');
    this.retiro.set(f);
  }

  guardarTasa(): void {
    const tasa = tasaTecleada(this.tTasa());
    const semanas = semanasTecleadas(this.tSemanas());
    if (this.faltaTasa() || tasa === null || semanas === null || this.guardando()) return;
    const autoridad = this.tAutoridad().trim();
    this.enviar(this.svc.fijarTasa({
      condicion: this.tCondicion(), semanas, tasaPct: tasa, base: this.tBase(), desde: this.tDesde(),
      autoridad, referencia: this.tReferencia().trim() || undefined,
    }), 'fijar la tasa', () => { this.ultimaAutoridad = autoridad; this.dlgTasa.set(false); });
  }

  guardarTope(): void {
    const centavos = centavosDePesos(this.mMonto());
    if (this.faltaTope() || !centavos || this.guardando()) return;
    const autoridad = this.mAutoridad().trim();
    this.enviar(this.svc.fijarTope({
      maximoMinor: centavos, desde: this.mDesde(), autoridad, referencia: this.mReferencia().trim() || undefined,
    }), 'fijar el tope', () => { this.ultimaAutoridad = autoridad; this.dlgTope.set(false); });
  }

  guardarRetiro(): void {
    const f = this.retiro();
    if (!f || !this.rDesde() || this.guardando()) return;
    this.enviar(this.svc.dejarDeOfrecer({ condicion: this.rCondicion(), semanas: f.semanas, desde: this.rDesde() }),
      'dejar de ofrecer el plazo', () => this.retiro.set(null));
  }

  /**
   * ⭐ Sale si ya hay un cambio en vuelo: el `[disabled]` del botón no alcanza con `OnPush`, y el
   * segundo clic del pánico cabe antes de la siguiente detección.
   */
  private enviar(llamada: Observable<ResultadoDeReglaHttp>, que: string, alTerminar: () => void): void {
    this.guardando.set(true);
    this.errorDlg.set('');
    llamada.subscribe({
      next: (r) => {
        this.guardando.set(false);
        this.despues.set(r.reglas);
        alTerminar();
        this.avisos.add({ severity: 'success', summary: 'Listo', detail: r.hecho, life: 6000 });
      },
      error: (e: HttpErrorResponse) => {
        this.guardando.set(false);
        this.errorDlg.set(`No se guardó: ${motivoHttp(e, que)}`);
      },
    });
  }
}
