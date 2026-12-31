import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { Location } from '@angular/common';
import { HttpErrorResponse, HttpParams } from '@angular/common/http';
import { ActivatedRoute } from '@angular/router';
import { rxResource } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { tap } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { RadioButtonModule } from 'primeng/radiobutton';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { TextareaModule } from 'primeng/textarea';
import { ConfirmationService, MessageService } from 'primeng/api';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { ToastModule } from 'primeng/toast';
import { filtrarPorBusqueda } from '@megadulces/ui-web';
import type {
  HrCasoDeLaColaDto, HrCasoResueltoDto, HrColaNominaDto, HrEstadoLigaPorNombre, HrLigaPorNombreDto, HrPersonaBuscadaDto,
} from '@megadulces/contracts';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { SegmentedComponent, type SegOption } from '../../../shared/components/segmented/segmented.component';
import { ContextHelpComponent } from '../../../shared/context-help/context-help.component';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { RhService } from '../rh.service';
import { NominaColaService } from '../nomina-cola.service';
import { EnviosEnVuelo } from '../cheques-nomina-formato';
import {
  NOTA_MINIMA, busquedasPropuestas, casoDeLaCola, casoDeLigaPorNombre, cobroEnLaUltimaSemana,
  estadoDeLiga, estadoDePersona, fechaCorta, iconoDeLiga, motivoEnPalabras, ordenDeLiga, ordenarCasos, ordenarLigasPorNombre,
  ordenarResueltos, palabrasDelNombre, personasElegibles, propuesta, puedeLigar, resultadoDelGuardado,
  siguientePendiente, tituloDelGuardado, type CasoEnVentana, type LigaACorregir,
} from '../nomina-cola-formato';

type Vista = 'pendientes' | 'ligadas' | 'nombre';
const VISTAS: readonly Vista[] = ['pendientes', 'ligadas', 'nombre'];

/**
 * `[NE.4.1]` — **Nómina sin persona**: quién cobra en NomiPAQ y la Suite no sabe quién es.
 *
 * Tipo de pantalla: **`bandeja`** (`docs/TIPOS_DE_PANTALLA.md`). La pregunta, en una oración y sin
 * «y»: **«¿a quién de la nómina me falta ligar con su persona de la Suite?»**. La atiende RH
 * (`tania_solorio`, D6 firmada por Edgar el 2026-12-16), con `HR_NOMINA_GESTIONAR`.
 *
 * ── Las cinco preguntas (skill `diseno` §0b), contestadas ANTES de la plantilla ──────────────
 *
 * 1. **Qué ve al entrar, y en qué orden.** Cuántas personas cobran sin estar ligadas y cuántas
 *    cobraron en la última semana (las que la nómina de esta semana necesita primero). Luego la
 *    lista, por quien cobró más reciente y después por quien cobra más seguido. Medido en prod el
 *    2026-12-16: 46 personas en 90 días, 28 de ellas cobran cada semana.
 * 2. **Qué NO ve.** Identificadores de la Suite, el detalle de cómo empata el nombre, ni lo ya
 *    ligado (a un clic, «Ligadas», con su conteo). Tampoco los ~200 que ya ligan solos por nombre.
 * 3. **Accesibilidad.** Por nombre de nómina y código; buscable. Al abrir a alguien, la Suite ya
 *    buscó por sus dos apellidos (NomiPAQ los escribe primero) y, si no halló a nadie, por el
 *    primero; cada palabra del nombre es un botón para buscar con ella. Teclado completo; a 390 px
 *    la tabla se apila y la ventana ocupa la pantalla.
 * 4. **Ligas.** Viene del padrón y de los pagos de NomiPAQ (90 días) y del padrón de la Suite. Va
 *    a la prenómina en sombra (`[NE.4.2]`): lo que se liga aquí se cruza desde ese momento con la
 *    asistencia, también hacia atrás. ⚠️ Dar de alta a una persona que no existe en la Suite NO se
 *    hace aquí: hoy sólo se da de alta desde un código de reloj (hueco declarado, D5).
 * 5. **Le toca a esta pantalla.** Sí: ligar y corregir viven aquí y en ningún otro lado, con la
 *    llave del puente. Lo que liga por nombre lo hace el puente solo.
 *
 * Jerarquía: primario = cuántas faltan; secundario = el nombre en nómina y por qué no se ligó;
 * terciario = el código, el último pago y los pagos.
 *
 * ⛔ Nunca se liga solo ni con un clic suelto: hay que elegir a la persona y firmar por qué
 * (la base también lo exige). El botón se apaga en el primer clic: un doble clic no manda dos.
 *
 * ── `[NE.5.1]` D31 (firmada por Edgar el 2026-12-29): «Guardar ligas» ──────────────────────────
 * Para pagar sólo cuenta la liga GUARDADA, y el puente estaba en 0 porque nadie la guardaba. Ficha:
 * 1. Ve, en orden: en la tira, junto a «Por ligar», cuántas ligas por nombre faltan de guardar; debajo,
 *    «Guardar ligas (N)», la única acción principal (no sale en «Ligadas»); luego la cola, como antes.
 *    Lo ya ligado salió de la tira: una bandeja lleva arriba sólo lo que te toca (auditoría del 29-dic).
 * 2. No ve: cómo empató cada nombre ni identificadores. Las ligas por nombre, a un clic («Por nombre»).
 * 3. Alcance: «Por nombre» se busca por nombre de nómina, código o persona, se ordena, lleva el total,
 *    y cada renglón se corrige ahí: antes de guardar, ligándolo a otra persona; después, corrigiendo.
 * 4. Ligas: lo guardado es lo que van a usar las cuentas de nómina de R1.
 * 5. Le toca: sí; guardar y corregir ligas viven aquí, con la llave del puente.
 * Guardar pide confirmación con el conteo, no pisa una liga hecha a mano a otra persona, y lo dice.
 */
@Component({
  selector: 'app-rh-nomina-sin-persona',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [ConfirmationService, MessageService],
  imports: [
    FormsModule, ButtonModule, InputTextModule, RadioButtonModule, TableModule, TagModule, TextareaModule, ToastModule, ConfirmDialogModule,
    LoadStateComponent, FreshnessPillComponent, MetricStripComponent, SidePeekComponent, SegmentedComponent, ContextHelpComponent,
  ],
  template: `
    <section class="surf-page ns-page">
      <header class="surf-page-head">
        <div>
          <h1>Nómina sin persona</h1>
          <p class="ns-sub">Quién es en la Suite cada persona de la nómina.</p>
        </div>
        <div class="ns-head-acc">
          <app-freshness-pill measures="fetch" [since]="leidoEl()" />
          <app-context-help topic="rh-nomina-sin-persona" />
        </div>
      </header>

      <app-metric-strip [items]="kpis()" ariaLabel="Nómina sin persona" />

      @if (sinGuardar() > 0 && vista() !== 'ligadas') {
        <div class="ns-guardar" role="group" aria-label="Ligas sin guardar">
          <button pButton type="button" icon="pi pi-save" id="ns-guardar-ligas"
                  [disabled]="guardando()" [loading]="guardando()" (click)="confirmarGuardado()">Guardar ligas ({{ sinGuardar() }})</button>
          @if (vista() !== 'nombre') {
            <button pButton type="button" [text]="true" severity="secondary" (click)="elegirVista('nombre')">Ver cuáles</button>
          }
        </div>
      }

      <div class="ns-barra" role="group" aria-label="Qué mostrar">
        <app-segmented [options]="vistas()" [value]="vista()" (valueChange)="elegirVista($event)" ariaLabel="Qué mostrar" />
        <input pInputText type="search" class="ns-buscar" enterkeyhint="search" autocomplete="off"
               placeholder="Buscar por nombre o código" aria-label="Buscar por nombre o código"
               [ngModel]="q()" (ngModelChange)="q.set($event)" />
        <span class="ns-cuenta" aria-live="polite">{{ cuantasVisibles() }} de {{ universo() }}</span>
      </div>

      <app-load-state [loading]="res.isLoading() && !cola()" [error]="error()"
                      [isEmpty]="!!cola() && !cuantasVisibles()" [emptyIcon]="vista() === 'pendientes' && !q() ? 'pi-check-circle' : 'pi-inbox'"
                      [emptyTitle]="tituloVacio()" (retry)="res.reload()">
        <div class="dt-scope">
          @if (vista() === 'pendientes') {
            <p-table [value]="visibles()" dataKey="codigo" [sortMode]="'single'"
                     class="surf-table surf-table--plain surf-table--sticky dt-stack"
                     [tableStyle]="{ 'min-width': '48rem' }">
              <ng-template #header>
                <tr>
                  <th scope="col" pSortableColumn="nombreNomina">Persona en la nómina <p-sort-icon field="nombreNomina" /></th>
                  <th scope="col">Por qué falta</th>
                  <th scope="col" pSortableColumn="ultimoPago">Último pago <p-sort-icon field="ultimoPago" /></th>
                  <th scope="col" class="comm-num" pSortableColumn="pagos">Pagos en 90 días <p-sort-icon field="pagos" /></th>
                  <th scope="col" class="ns-acc"><span class="sr-only">Ligar</span></th>
                </tr>
              </ng-template>
              <ng-template #body let-c>
                <tr>
                  <td role="cell" class="dt-id">
                    <span class="ns-nombre">{{ c.nombreNomina || 'Sin nombre en la nómina' }}</span>
                    <span class="ns-codigo">Código de nómina {{ c.codigo }}</span>
                  </td>
                  <td role="cell" data-label="Por qué falta">
                    <span class="ns-motivo">{{ motivo(c) }}</span>
                    @if (c.candidatos.length) {
                      <span class="ns-detalle">{{ c.candidatos.length === 1 ? '1 persona posible' : c.candidatos.length + ' personas posibles' }}</span>
                    }
                  </td>
                  <td role="cell" data-label="Último pago">
                    <span class="ns-fecha">{{ fecha(c.ultimoPago) }}</span>
                    @if (urgente(c)) { <span class="ns-detalle"><i class="pi pi-clock" aria-hidden="true"></i> Cobró la última semana</span> }
                  </td>
                  <td role="cell" data-label="Pagos en 90 días" class="comm-num">{{ c.pagos }}</td>
                  <td role="cell" class="ns-acc dt-actions">
                    <button pButton type="button" size="small" [outlined]="true" [id]="'ns-ligar-' + c.codigo"
                            (click)="abrir(c)">Ligar</button>
                  </td>
                </tr>
              </ng-template>
              <ng-template #footer>
                <tr>
                  <td role="cell" colspan="5">Total: {{ visibles().length }} {{ visibles().length === 1 ? 'persona' : 'personas' }}</td>
                </tr>
              </ng-template>
            </p-table>
          } @else if (vista() === 'nombre') {
            <p-table [value]="visiblesPorNombre()" dataKey="codigo" [sortMode]="'single'"
                     class="surf-table surf-table--plain surf-table--sticky dt-stack"
                     [tableStyle]="{ 'min-width': '48rem' }">
              <ng-template #header>
                <tr>
                  <th scope="col" pSortableColumn="nombreNomina">Persona en la nómina <p-sort-icon field="nombreNomina" /></th>
                  <th scope="col" pSortableColumn="persona.nombre">Su nombre liga con <p-sort-icon field="persona.nombre" /></th>
                  <th scope="col" pSortableColumn="ordenLiga">Liga <p-sort-icon field="ordenLiga" /></th>
                  <th scope="col" pSortableColumn="ultimoPago">Último pago <p-sort-icon field="ultimoPago" /></th>
                  <th scope="col" class="ns-acc"><span class="sr-only">Corregir</span></th>
                </tr>
              </ng-template>
              <ng-template #body let-l>
                <tr>
                  <td role="cell" class="dt-id">
                    <span class="ns-nombre">{{ l.nombreNomina || 'Sin nombre en la nómina' }}</span>
                    <span class="ns-codigo">Código de nómina {{ l.codigo }}</span>
                  </td>
                  <td role="cell" data-label="Su nombre liga con">
                    <span class="ns-motivo">{{ l.persona.nombre || 'Ya no está en la Suite' }}</span>
                    <span class="ns-detalle">{{ estado(l.persona.status) }}</span>
                  </td>
                  <td role="cell" data-label="Liga">
                    <span class="ns-motivo"><i [class]="'pi ' + icono(l.estado)" aria-hidden="true"></i> {{ estadoLiga(l.estado) }}</span>
                    @if (l.estado === 'otra-persona' && l.guardada) {
                      <span class="ns-detalle">con {{ l.guardada.persona.nombre || 'una persona que ya no está en la Suite' }}</span>
                    } @else if (l.guardada) {
                      <span class="ns-detalle">{{ l.guardada.ligadoPor || '—' }} · {{ fecha(l.guardada.ligadoEl) }}</span>
                    }
                  </td>
                  <td role="cell" data-label="Último pago"><span class="ns-fecha">{{ fecha(l.ultimoPago) }}</span></td>
                  <td role="cell" class="ns-acc dt-actions">
                    <button pButton type="button" size="small" [text]="true" severity="secondary" icon="pi pi-pencil"
                            [id]="'ns-corregir-nombre-' + l.codigo" (click)="abrirLigaPorNombre(l)">Corregir</button>
                  </td>
                </tr>
              </ng-template>
              <ng-template #footer>
                <tr>
                  <td role="cell" colspan="5">Total: {{ visiblesPorNombre().length }} {{ visiblesPorNombre().length === 1 ? 'persona' : 'personas' }}</td>
                </tr>
              </ng-template>
            </p-table>
          } @else {
            <p-table [value]="visiblesLigadas()" dataKey="codigo" [sortMode]="'single'"
                     class="surf-table surf-table--plain surf-table--sticky dt-stack"
                     [tableStyle]="{ 'min-width': '48rem' }">
              <ng-template #header>
                <tr>
                  <th scope="col" pSortableColumn="nombreNomina">Persona en la nómina <p-sort-icon field="nombreNomina" /></th>
                  <th scope="col">Ligada a</th>
                  <th scope="col">Por qué</th>
                  <th scope="col" pSortableColumn="ligadoEl">Ligó <p-sort-icon field="ligadoEl" /></th>
                  <th scope="col" class="ns-acc"><span class="sr-only">Corregir</span></th>
                </tr>
              </ng-template>
              <ng-template #body let-r>
                <tr>
                  <td role="cell" class="dt-id">
                    <span class="ns-nombre">{{ r.nombreNomina || 'Sin nombre en la nómina' }}</span>
                    <span class="ns-codigo">Código de nómina {{ r.codigo }}</span>
                  </td>
                  <td role="cell" data-label="Ligada a">
                    <span class="ns-motivo">{{ r.persona.nombre || 'Ya no está en la Suite' }}</span>
                    <span class="ns-detalle">{{ estado(r.persona.status) }}</span>
                  </td>
                  <td role="cell" data-label="Por qué"><span class="ns-nota">{{ r.nota || '—' }}</span></td>
                  <td role="cell" data-label="Ligó">
                    <span class="ns-motivo">{{ r.ligadoPor || '—' }}</span>
                    <span class="ns-detalle">{{ fecha(r.ligadoEl) }}</span>
                  </td>
                  <td role="cell" class="ns-acc dt-actions">
                    <button pButton type="button" size="small" [text]="true" severity="secondary" icon="pi pi-pencil"
                            [id]="'ns-corregir-' + r.codigo" (click)="abrirCorreccion(r)">Corregir</button>
                  </td>
                </tr>
              </ng-template>
              <ng-template #footer>
                <tr>
                  <td role="cell" colspan="5">Total: {{ visiblesLigadas().length }} {{ visiblesLigadas().length === 1 ? 'persona' : 'personas' }}</td>
                </tr>
              </ng-template>
            </p-table>
          }
        </div>
      </app-load-state>

      <app-side-peek [open]="!!abierto()" (openChange)="!$event && cerrar()" [width]="560" [sucio]="sucio()"
                     [title]="abierto()?.nombreNomina || 'Sin nombre en la nómina'" [subtitle]="subtituloPeek()">
        @if (abierto(); as c) {
          <p class="ns-p-motivo"><i class="pi pi-info-circle" aria-hidden="true"></i> {{ c.porQue }}</p>
          <p class="ns-p-meta">Último pago {{ fecha(c.ultimoPago) }} · {{ c.pagos }} {{ c.pagos === 1 ? 'pago' : 'pagos' }} en 90 días</p>

          @if (corrigiendo(); as r) {
            <div class="ns-p-hoy" role="note">
              <span class="ns-label-sec">Hoy está ligada a</span>
              <span class="ns-nombre">{{ r.persona.nombre || 'Ya no está en la Suite' }}</span>
              <span class="ns-detalle">{{ estado(r.persona.status) }} · ligó {{ r.ligadoPor || '—' }} el {{ fecha(r.ligadoEl) }}</span>
              @if (r.nota) { <span class="ns-nota">«{{ r.nota }}»</span> }
            </div>
          }

          <section class="ns-p-quien" aria-labelledby="ns-p-quien-t">
            <h3 id="ns-p-quien-t">¿Quién es en la Suite?</h3>
            <div class="ns-p-busca">
              <input pInputText id="ns-p-q" type="search" enterkeyhint="search" autocomplete="off"
                     aria-label="Buscar a la persona en la Suite" placeholder="Nombre o apellidos"
                     [ngModel]="qPersona()" (ngModelChange)="qPersona.set($event)" (keydown.enter)="buscar(qPersona())" />
              <button pButton type="button" severity="secondary" [outlined]="true" icon="pi pi-search"
                      [disabled]="qPersona().trim().length < 2 || buscando()" (click)="buscar(qPersona())">Buscar</button>
            </div>
            @if (palabras().length > 1) {
              <div class="ns-p-palabras" role="group" aria-label="Buscar por una palabra del nombre">
                @for (p of palabras(); track p) {
                  <button pButton type="button" size="small" [text]="true" severity="secondary" (click)="buscar(p)">{{ p }}</button>
                }
              </div>
            }

            @if (buscando()) {
              <p class="ns-detalle" role="status">Buscando…</p>
            } @else if (elegibles().length) {
              <ul class="ns-p-lista" role="radiogroup" aria-labelledby="ns-p-quien-t">
                @for (p of elegibles(); track p.userId) {
                  <li>
                    <p-radiobutton name="ns-persona" [inputId]="'ns-p-' + p.userId" [value]="p.userId"
                                   [ngModel]="elegido()" (ngModelChange)="elegido.set($event)" />
                    <label [for]="'ns-p-' + p.userId">
                      <span class="ns-nombre">{{ p.nombre || 'Sin nombre' }}</span>
                      <span class="ns-detalle">{{ estado(p.status) }}{{ p.origen === 'candidato' ? ' · la Suite la sugiere' : '' }}@if (p.codigosYaLigados.length) { · ya tiene el código {{ p.codigosYaLigados.join(', ') }} }</span>
                    </label>
                  </li>
                }
              </ul>
            } @else if (buscado()) {
              <p class="ns-detalle" role="status">Nadie con «{{ buscado() }}» en la Suite. Prueba con otro apellido.</p>
            }
          </section>

          <label for="ns-p-nota" class="ns-label">Por qué es esta persona</label>
          <textarea pTextarea id="ns-p-nota" rows="2" maxlength="300" class="ns-textarea"
                    placeholder="Por ejemplo: misma CURP en su expediente"
                    [ngModel]="nota()" (ngModelChange)="nota.set($event)"></textarea>
          @if (!notaOk()) {
            <span class="ns-porque">Escribe por qué, con al menos {{ notaMinima }} letras.</span>
          }

          <div class="ns-p-acc">
            <button pButton type="button" icon="pi pi-link"
                    [disabled]="!listo() || !!enviando()" [loading]="!!enviando()" (click)="ligar()">
              {{ corrigiendo() ? 'Corregir liga' : 'Ligar persona' }}</button>
            <button pButton type="button" [text]="true" severity="secondary" (click)="cerrar()">Cancelar</button>
          </div>
        }
      </app-side-peek>

      <p-confirmdialog />
      <p-toast position="bottom-right" />
    </section>
  `,
  styles: [`
    :host { display: block; container-type: inline-size; }
    .dt-scope { min-width: 0; }
    .ns-page { display: flex; flex-direction: column; gap: var(--sp-4); min-height: 0; }
    .ns-sub { margin: var(--sp-1) 0 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .ns-head-acc { display: flex; flex-wrap: wrap; gap: var(--sp-3); align-items: center; }
    .ns-barra { display: flex; flex-wrap: wrap; gap: var(--sp-3); align-items: center; }
    .ns-buscar { flex: 1 1 16rem; max-width: 24rem; }
    .ns-cuenta { font-size: var(--fs-sm); color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .ns-nombre { display: block; font-weight: var(--fw-medium); color: var(--fg-1); }
    .ns-codigo { display: block; font-size: var(--fs-xs); color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .ns-motivo { display: block; color: var(--fg-1); }
    .ns-fecha { display: block; color: var(--fg-1); font-variant-numeric: tabular-nums; }
    .ns-detalle { display: block; font-size: var(--fs-xs); color: var(--text-muted); }
    .ns-nota { display: block; font-size: var(--fs-sm); color: var(--fg-2); overflow-wrap: anywhere; }
    .ns-acc { white-space: nowrap; text-align: right; }
    .ns-p-motivo { margin: 0; display: flex; gap: var(--sp-2); align-items: baseline; color: var(--fg-1); }
    .ns-p-meta { margin: var(--sp-1) 0 var(--sp-4); font-size: var(--fs-sm); color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .ns-p-hoy { display: flex; flex-direction: column; gap: 2px; margin: 0 0 var(--sp-4); padding: var(--sp-3);
                border: 1px solid var(--border-color); border-radius: var(--r-sm); }
    .ns-label-sec { font-size: var(--fs-xs); color: var(--text-muted); }
    .ns-p-quien h3 { margin: 0 0 var(--sp-2); font-size: var(--fs-sm); color: var(--fg-2); }
    .ns-p-busca { display: flex; gap: var(--sp-2); flex-wrap: wrap; }
    .ns-p-busca input { flex: 1 1 12rem; }
    .ns-p-palabras { display: flex; flex-wrap: wrap; gap: var(--sp-1); margin-top: var(--sp-2); }
    .ns-p-lista { list-style: none; margin: var(--sp-3) 0 0; padding: 0; display: flex; flex-direction: column; }
    .ns-p-lista li { display: flex; gap: var(--sp-3); align-items: flex-start; padding: var(--sp-2) 0; border-bottom: 1px solid var(--border-color); }
    .ns-p-lista label { cursor: pointer; min-width: 0; flex: 1 1 auto; }
    .ns-label { display: block; margin: var(--sp-5) 0 var(--sp-1); font-size: var(--fs-sm); color: var(--fg-2); }
    .ns-textarea { width: 100%; }
    .ns-porque { display: block; margin-top: var(--sp-1); font-size: var(--fs-sm); color: var(--text-muted); }
    .ns-p-acc { display: flex; flex-wrap: wrap; gap: var(--sp-3); align-items: center; margin-top: var(--sp-4); }
    .ns-guardar { display: flex; flex-wrap: wrap; gap: var(--sp-2); align-items: center; }
    @media (pointer: coarse) {
      .ns-acc button, .ns-p-acc button, .ns-p-lista li, .ns-guardar button, .ns-p-busca button, .ns-p-palabras button { min-height: 44px; }
    }
  `],
})
export class RhNominaSinPersonaComponent {
  private readonly svc = inject(NominaColaService);
  private readonly rh = inject(RhService);
  private readonly avisos = inject(MessageService);
  private readonly confirmacion = inject(ConfirmationService);
  private readonly location = inject(Location);
  private readonly route = inject(ActivatedRoute);

  readonly notaMinima = NOTA_MINIMA;

  // ── La cola ───────────────────────────────────────────────────────────────────────────────

  readonly leidoEl = signal<number | null>(null);
  readonly res = rxResource({
    stream: () => this.svc.cola().pipe(tap(() => { this.leidoEl.set(Date.now()); this.trasGuardar.set(null); })),
  });
  readonly cola = computed<HrColaNominaDto | null>(() => (this.res.hasValue() ? this.res.value() : null));
  readonly error = computed(() => {
    const e = this.res.error() as HttpErrorResponse | undefined;
    return e ? motivoHttp(e, 'cargar la nómina sin persona') : null;
  });

  readonly pendientes = computed(() => ordenarCasos(this.cola()?.casos ?? []));
  readonly ligadas = computed(() => ordenarResueltos(this.cola()?.resueltos ?? []));
  /** Cada renglón lleva el lugar de su estado: la columna «Liga» se ordena por él, no por la palabra. */
  readonly ligasPorNombre = computed(() =>
    ordenarLigasPorNombre((this.cola()?.ligasPorNombre ?? []).map((l) => ({ ...l, ordenLiga: ordenDeLiga(l.estado) }))));
  readonly urgentes = computed(() => this.pendientes().filter((c) => this.urgente(c)).length);
  /**
   * `[NE.5.1]` Lo que cuenta el botón: lo dice el servidor, no se recuenta aquí. Al guardar, manda lo
   * que contestó el guardado hasta que llega la lectura nueva: el botón no vuelve con la cifra vieja.
   */
  private readonly trasGuardar = signal<number | null>(null);
  readonly sinGuardar = computed(() => {
    const tras = this.trasGuardar();
    const leido = this.cola()?.porNombre.sinGuardar ?? 0;
    return tras ?? leido;
  });

  // ── Vista y búsqueda, en la dirección ─────────────────────────────────────────────────────

  private readonly qp = this.route.snapshot.queryParamMap;
  readonly vista = signal<Vista>(VISTAS.find((v) => v === this.qp.get('vista')) ?? 'pendientes');
  readonly q = signal(this.qp.get('q') ?? '');

  readonly vistas = computed<SegOption[]>(() => {
    const c = this.cola();
    return [
      { label: 'Por ligar', value: 'pendientes', count: c ? c.casos.length : undefined },
      { label: 'Ligadas', value: 'ligadas', count: c ? c.resueltos.length : undefined },
      { label: 'Por nombre', value: 'nombre', count: c ? c.ligasPorNombre.length : undefined },
    ];
  });

  readonly visibles = computed(() =>
    filtrarPorBusqueda(this.pendientes(), this.q(), (c) => [c.nombreNomina, c.codigo]));
  readonly visiblesLigadas = computed(() =>
    filtrarPorBusqueda(this.ligadas(), this.q(), (r) => [r.nombreNomina, r.codigo, r.persona.nombre]));
  readonly visiblesPorNombre = computed(() =>
    filtrarPorBusqueda(this.ligasPorNombre(), this.q(), (l) => [l.nombreNomina, l.codigo, l.persona.nombre]));
  /** Lo que se ve y de cuántos, de la vista elegida (antes contaba siempre la cola, en las tres vistas). */
  readonly cuantasVisibles = computed(() => {
    // Las tres se leen siempre: un switch que corte dejaría al computed sin rastrear las demás.
    const [p, l, n] = [this.visibles().length, this.visiblesLigadas().length, this.visiblesPorNombre().length];
    const v = this.vista();
    return v === 'pendientes' ? p : v === 'ligadas' ? l : n;
  });
  readonly universo = computed(() => {
    const [p, l, n] = [this.pendientes().length, this.ligadas().length, this.ligasPorNombre().length];
    const v = this.vista();
    return v === 'pendientes' ? p : v === 'ligadas' ? l : n;
  });

  readonly tituloVacio = computed(() => {
    if (this.q().trim()) return 'Nadie con esa búsqueda';
    const v = this.vista();
    if (v === 'pendientes') return 'Nada pendiente';
    if (v === 'ligadas') return 'Ninguna liga hecha desde «Por ligar»';
    return 'Nadie liga por su nombre';
  });

  /**
   * Bandeja: arriba, sólo lo que te toca. `[NE.5.1]` Las ligas sin guardar también te tocan; lo ya
   * ligado no va aquí, vive a un clic en «Ligadas» con su conteo.
   */
  readonly kpis = computed<MetricStripItem[]>(() => {
    const c = this.cola();
    if (!c) return [];
    return [
      { label: 'Por ligar', value: c.casos.length, format: 'number',
        sub: 'cobraron en los últimos 90 días' },
      { label: 'Cobraron la última semana', value: this.urgentes(), format: 'number',
        sub: `de las que faltan · semana del pago del ${fechaCorta(c.resumen.ultimoPago)}` },
      { label: 'Ligas sin guardar', value: this.sinGuardar(), format: 'number', sub: 'ligan por su nombre' },
    ];
  });

  constructor() {
    /** Lo que la persona eligió se escribe en la dirección: un enlace compartido abre lo mismo. */
    effect(() => {
      const v = this.vista();
      const q = this.q().trim();
      let p = new HttpParams();
      if (v !== 'pendientes') p = p.set('vista', v);
      if (q) p = p.set('q', q);
      this.location.replaceState(this.location.path().split('?')[0], p.toString());
    });
  }

  elegirVista(v: string): void {
    this.vista.set(VISTAS.find((x) => x === v) ?? 'pendientes');
  }

  // ── Lo que la plantilla pregunta ──────────────────────────────────────────────────────────

  motivo(c: Pick<HrCasoDeLaColaDto, 'motivo'>) { return motivoEnPalabras(c.motivo); }
  estadoLiga(e: HrEstadoLigaPorNombre) { return estadoDeLiga(e); }
  icono(e: HrEstadoLigaPorNombre) { return iconoDeLiga(e); }
  estado(s: string | null | undefined) { return estadoDePersona(s); }
  fecha(f: string | null | undefined) { return fechaCorta(f); }
  urgente(c: HrCasoDeLaColaDto) { return cobroEnLaUltimaSemana(c.ultimoPago, this.cola()?.resumen.ultimoPago); }

  // ── La ventana: elegir a la persona y firmar ─────────────────────────────────────────────

  readonly abierto = signal<CasoEnVentana | null>(null);
  /** Si se abrió para corregir: la liga de hoy. */
  readonly corrigiendo = signal<LigaACorregir | null>(null);
  /** A quién no se ofrece: la persona de la liga que se corrige, o con quien liga su nombre. */
  private readonly excluida = signal<string | null>(null);
  readonly qPersona = signal('');
  readonly buscando = signal(false);
  /** Lo último que se buscó y no trajo a nadie se dice con su texto. */
  readonly buscado = signal('');
  readonly encontradas = signal<HrPersonaBuscadaDto[] | null>(null);
  readonly elegido = signal<string | null>(null);
  readonly nota = signal('');

  readonly palabras = computed(() => palabrasDelNombre(this.abierto()?.nombreNomina));
  readonly elegibles = computed(() => {
    const c = this.abierto();
    const excluida = this.excluida();
    if (!c) return [];
    // Al corregir, la persona de hoy no se ofrece: elegirla otra vez no cambia nada. Tampoco, en una
    // liga por nombre sin guardar, la persona con quien ya liga: para eso está «Guardar ligas».
    return personasElegibles(c.candidatos, this.encontradas()).filter((p) => p.userId !== excluida);
  });
  readonly notaOk = computed(() => this.nota().trim().length >= NOTA_MINIMA);
  readonly listo = computed(() =>
    puedeLigar({ userId: this.elegido(), nota: this.nota(), actual: this.corrigiendo()?.persona.userId ?? null }));
  readonly sucio = computed(() => {
    // Las tres se leen siempre: un || que corte antes dejaría al computed sin rastrear las demás.
    const propuesto = this.propuestoAlAbrir();
    const elegido = this.elegido();
    const nota = this.nota().trim();
    return !!nota || (!!elegido && elegido !== propuesto);
  });
  readonly subtituloPeek = computed(() => {
    const c = this.abierto();
    return c ? `Código de nómina ${c.codigo}` : null;
  });

  private readonly propuestoAlAbrir = signal<string | null>(null);
  private busquedaVigente = 0;

  abrir(c: HrCasoDeLaColaDto): void {
    this.corrigiendo.set(null);
    this.prepararVentana(casoDeLaCola(c), propuesta(c), null);
  }

  abrirCorreccion(r: HrCasoResueltoDto): void {
    this.corrigiendo.set(r);
    this.prepararVentana(casoDeLaCola(r), null, r.persona.userId);
  }

  /**
   * `[NE.5.1]` Corregir una liga por nombre. Guardada: se corrige como cualquier liga, declarando a
   * quién apunta hoy. Sin guardar: se liga a mano con otra persona, y «Guardar ligas» ya no la toca.
   */
  abrirLigaPorNombre(l: HrLigaPorNombreDto): void {
    this.corrigiendo.set(l.guardada);
    this.prepararVentana(casoDeLigaPorNombre(l), null, l.guardada?.persona.userId ?? l.persona.userId);
  }

  private prepararVentana(c: CasoEnVentana, propuesto: string | null, excluida: string | null): void {
    this.abierto.set(c);
    this.excluida.set(excluida);
    this.elegido.set(propuesto);
    this.propuestoAlAbrir.set(propuesto);
    this.nota.set('');
    this.encontradas.set(null);
    this.buscado.set('');
    // Lo que el sistema ya sabe no se pide: se busca solo por los apellidos de la nómina.
    const semillas = busquedasPropuestas(c.nombreNomina);
    this.qPersona.set(semillas[0] ?? '');
    if (semillas.length) this.buscarEnOrden(semillas);
    setTimeout(() => document.getElementById('ns-p-q')?.focus());
  }

  cerrar(): void {
    this.abierto.set(null);
    this.corrigiendo.set(null);
    this.excluida.set(null);
    this.encontradas.set(null);
    this.elegido.set(null);
    this.nota.set('');
    this.busquedaVigente++;
  }

  buscar(texto: string): void {
    const t = String(texto ?? '').trim();
    if (t.length < 2) return;
    this.qPersona.set(t);
    this.buscarEnOrden([t]);
  }

  /** Prueba cada búsqueda hasta que una traiga a alguien. Una respuesta vieja no pisa a una nueva. */
  private buscarEnOrden(semillas: string[]): void {
    const turno = ++this.busquedaVigente;
    this.buscando.set(true);
    const intentar = (i: number): void => {
      const t = semillas[i];
      this.rh.buscarPersonas(t).subscribe({
        next: (r) => {
          if (turno !== this.busquedaVigente) return;
          if (!r.length && i + 1 < semillas.length) { intentar(i + 1); return; }
          this.qPersona.set(t);
          this.encontradas.set(r);
          this.buscado.set(r.length ? '' : t);
          this.buscando.set(false);
        },
        error: (e: HttpErrorResponse) => {
          if (turno !== this.busquedaVigente) return;
          this.buscando.set(false);
          this.avisos.add({ severity: 'error', summary: 'No se pudo buscar', detail: motivoHttp(e, 'buscar a la persona') });
        },
      });
    };
    intentar(0);
  }

  // ── Ligar ─────────────────────────────────────────────────────────────────────────────────

  private readonly enVuelo = new EnviosEnVuelo();
  readonly enviando = signal<string | null>(null);

  /** ⛔ El doble clic no repite: la llave se toma en el primer clic y se suelta al responder. */
  ligar(): void {
    const c = this.abierto();
    const userId = this.elegido();
    const r = this.corrigiendo();
    if (!c || !userId || !this.listo()) return;
    if (!this.enVuelo.tomar(c.codigo)) return;
    this.enviando.set(c.codigo);
    const antes = this.pendientes();
    const persona = this.elegibles().find((p) => p.userId === userId)?.nombre ?? '';
    this.svc.resolver({ codigo: c.codigo, userId, nota: this.nota().trim(), ...(r ? { reemplazaA: r.persona.userId } : {}) }).subscribe({
      next: () => {
        this.enVuelo.soltar(c.codigo);
        this.enviando.set(null);
        this.avisos.add({
          severity: 'success',
          summary: r ? 'Liga corregida' : 'Persona ligada',
          detail: `${c.nombreNomina || 'Código ' + c.codigo} es ${persona || 'la persona elegida'}.`,
        });
        this.res.reload();
        // Bandeja: al resolver uno de la cola, se abre el siguiente por ligar. Una liga por nombre no
        // es de la cola: abrir «el siguiente» ahí abriría a otra persona que nadie pidió.
        const deLaCola = !r && antes.some((x) => x.codigo === c.codigo);
        const sig = deLaCola ? siguientePendiente(antes, c.codigo) : null;
        if (sig) this.abrir(sig);
        else this.cerrar();
      },
      error: (e: HttpErrorResponse) => {
        this.enVuelo.soltar(c.codigo);
        this.enviando.set(null);
        this.avisos.add({ severity: 'error', summary: r ? 'No se corrigió la liga' : 'No se ligó', detail: motivoHttp(e, 'ligar a la persona') });
        // 409: alguien más la ligó o la corrigió mientras tanto. Se relee para mostrar lo que quedó.
        if (e.status === 409) { this.res.reload(); this.cerrar(); }
      },
    });
  }

  // ── `[NE.5.1]` D31 · Guardar las ligas por nombre ────────────────────────────────────────────

  readonly guardando = signal(false);

  /**
   * Se confirma con el conteo: escribe una liga por persona. ⭐ Sale si ya hay un guardado en vuelo:
   * el `[disabled]` del botón no alcanza, con `OnPush` el segundo clic del pánico cabe antes.
   */
  confirmarGuardado(): void {
    const n = this.sinGuardar();
    if (!n || this.guardando()) return;
    this.confirmacion.confirm({
      header: n === 1 ? 'Guardar 1 liga por nombre' : `Guardar ${n} ligas por nombre`,
      message: 'Cada una se puede corregir después en «Por nombre».',
      acceptLabel: 'Guardar ligas', rejectLabel: 'Cancelar',
      accept: () => this.guardarLigas(),
    });
  }

  private guardarLigas(): void {
    if (this.guardando()) return;
    this.guardando.set(true);
    this.svc.guardarLigasPorNombre().subscribe({
      next: (r) => {
        this.trasGuardar.set(r.porNombre.sinGuardar);
        this.guardando.set(false);
        this.avisos.add({
          severity: r.insertados > 0 ? 'success' : 'info', summary: tituloDelGuardado(r), detail: resultadoDelGuardado(r), life: 8000,
        });
        this.res.reload();
        // Si ya no quedan, el botón desaparece con el foco: pasa al siguiente paso, ligar al primero de la cola.
        if (!r.porNombre.sinGuardar) {
          setTimeout(() => (document.querySelector<HTMLElement>('[id^="ns-ligar-"]') ?? document.querySelector<HTMLElement>('.ns-buscar'))?.focus());
        }
      },
      error: (e: HttpErrorResponse) => {
        this.guardando.set(false);
        this.avisos.add({ severity: 'error', summary: 'No se guardaron las ligas', detail: motivoHttp(e, 'guardar las ligas'), life: 9000 });
      },
    });
  }
}
