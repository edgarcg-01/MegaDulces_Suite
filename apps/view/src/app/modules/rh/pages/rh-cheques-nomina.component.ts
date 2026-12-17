import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { rxResource } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { tap } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { TextareaModule } from 'primeng/textarea';
import { MessageService } from 'primeng/api';
import { ToastModule } from 'primeng/toast';
import type {
  HrMotivoEnListaDto, HrRenglonChequeDto, HrSemanaChequesDto, HrVigenciaChequeDto,
} from '@megadulces/contracts';
import { formatearDinero } from '@megadulces/contracts';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { MetricStripComponent, type MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { SegmentedComponent, type SegOption } from '../../../shared/components/segmented/segmented.component';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { ChequesNominaService } from '../cheques-nomina.service';
import {
  EnviosEnVuelo, aplicarRenglon, bloqueoEnPalabras, estadoEnPalabras, fechaEnPalabras,
  motivoEnListaEnPalabras, motivoEnPalabras, netoEnPesos, notaLista, ordenarRenglones,
  puedeConfirmarse, puedeDescartarse, puedeDeshacerse, separarLista, siguientePorDecidir,
} from '../cheques-nomina-formato';

/**
 * `[NE.3.3]` / `[PGP.172]` R1 — **Cheques de nómina**: a quién se le hace cheque este viernes.
 *
 * Tipo de pantalla: **`bandeja`** (`docs/TIPOS_DE_PANTALLA.md`). La pregunta, en una oración y
 * sin «y»: **«¿a quién se le hace cheque de nómina este viernes de pago?»**. La lista de RH
 * (quién cobra siempre por cheque) es otro tipo (`catalogo`), así que no comparte el lienzo: va en
 * una ventana encima (regla 8), a un botón con su conteo.
 *
 * ── Las cinco preguntas (skill `diseno` §0b), contestadas ANTES de la plantilla ──────────────
 *
 * 1. **Qué ve al entrar, y en qué orden.** La última semana de pago. Arriba, cuántos esperan
 *    decisión y cuánto suma lo ya confirmado. Luego los renglones: **primero lo que se puede
 *    confirmar**, después lo que espera decisión pero no tiene importe (se aclara en NomiPAQ),
 *    después lo confirmado y al final lo descartado. Medido: 13 a 19 renglones por semana, así
 *    que todo cabe sin paginar.
 * 2. **Qué NO ve.** El identificador del recibo (regla 18), el repositorio de ContPAQi, la
 *    impresión del cheque (es de Tesorería, otra rebanada) ni quién lo entrega (Dirección
 *    General: es un dato del proceso, no una acción aquí). Las semanas anteriores, a un selector.
 * 3. **Accesibilidad.** Persona por nombre y su código de nómina debajo; por qué aparece en
 *    palabras («Alta reciente · entró 12 días antes del pago»); el neto con su base. Lo bloqueado
 *    se dice con palabra e icono, nunca con un cero. Todo con teclado: cada acción es un botón y,
 *    al decidir, el foco pasa al siguiente renglón por decidir.
 * 4. **Ligas.** Viene del recibo timbrado de la semana (el neto, ya sin ISR ni IMSS) y del padrón
 *    de nómina (altas y bajas); va a Tesorería, que imprime sólo lo confirmado. Confirmar un alta
 *    reciente la mete sola a la lista de RH. ⚠️ El recibo no se puede abrir desde aquí: no hay
 *    pantalla del recibo de nómina (hueco declarado).
 * 5. **Le toca a esta pantalla.** Sí: confirmar, descartar y deshacer viven aquí y en ningún otro
 *    lado, con la misma llave que llevar la lista (`HR_NOMINA_CHEQUES`), porque son el mismo acto
 *    de RH. Imprimir no.
 *
 * Jerarquía: primario = cuántos esperan decisión; secundario = los renglones con su neto;
 * terciario = el código de nómina y el detalle del motivo.
 *
 * ⛔ El importe nunca se teclea: lo pone el servidor desde el recibo. Confirmar no se pregunta dos
 * veces (se deshace con nota), pero el botón se apaga en el primer clic: un doble clic no manda
 * dos decisiones.
 */
@Component({
  selector: 'app-rh-cheques-nomina',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [MessageService],
  imports: [
    FormsModule, ButtonModule, DialogModule, InputTextModule, SelectModule, TableModule, TagModule,
    TextareaModule, ToastModule,
    LoadStateComponent, FreshnessPillComponent, MetricStripComponent, SidePeekComponent, SegmentedComponent,
  ],
  template: `
    <section class="surf-page cn-page">
      <header class="surf-page-head">
        <div>
          <h1>Cheques de nómina</h1>
          <p class="cn-sub">Quién cobra por cheque este viernes de pago.</p>
        </div>
        <div class="cn-head-acc">
          @if (opcionesSemana().length) {
            <p-select [options]="opcionesSemana()" optionLabel="label" optionValue="value"
                      [ngModel]="semanaElegida()" (ngModelChange)="elegirSemana($event)"
                      ariaLabel="Viernes de pago" styleClass="cn-semana" />
          }
          <button pButton type="button" severity="secondary" [outlined]="true" icon="pi pi-list"
                  (click)="abrirLista()">Lista de RH{{ vigentes().length ? ' (' + vigentes().length + ')' : '' }}</button>
          <app-freshness-pill measures="fetch" [since]="leidoEl()" />
        </div>
      </header>

      <app-metric-strip [items]="kpis()" ariaLabel="Cheques de la semana" />

      <app-load-state [loading]="res.isLoading() && !semana()" [error]="error()"
                      [isEmpty]="!!semana() && !renglones().length" emptyIcon="pi-inbox"
                      emptyTitle="Nadie cobra por cheque esta semana"
                      [emptyHint]="pistaDelVacio()" (retry)="res.reload()">
        <div class="dt-scope">
        <p-table [value]="renglones()" dataKey="employeeCode"
                 class="surf-table surf-table--plain surf-table--sticky dt-stack"
                 [tableStyle]="{ 'min-width': '46rem' }">
          <ng-template #header>
            <tr>
              <th scope="col">Persona</th>
              <th scope="col">Por qué</th>
              <th scope="col" class="comm-num">Neto del recibo<span class="cn-th-base">ya sin ISR ni IMSS</span></th>
              <th scope="col">Estado</th>
              <th scope="col" class="cn-acc"><span class="sr-only">Decidir</span></th>
            </tr>
          </ng-template>
          <ng-template #body let-r>
            <tr [class.cn-decidido]="r.estado !== 'propuesta'">
              <td role="cell" class="dt-id">
                <span class="cn-nombre">{{ r.nombre || 'Sin nombre en el padrón' }}</span>
                <span class="cn-codigo">Código de nómina {{ r.employeeCode }}</span>
              </td>
              <td data-label="Por qué" role="cell">
                <span class="cn-motivo">{{ motivo(r).motivo }}</span>
                @if (motivo(r).detalle) {
                  <span class="cn-detalle">{{ motivo(r).detalle }}</span>
                }
              </td>
              <td data-label="Neto del recibo, ya sin ISR ni IMSS" role="cell" class="comm-num">
                @if (neto(r); as n) {
                  <span class="cn-neto">{{ n }}</span>
                } @else {
                  <span class="cn-bloqueo">
                    <i class="pi pi-exclamation-circle" aria-hidden="true"></i>{{ bloqueo(r) || 'Sin dato' }}
                  </span>
                }
              </td>
              <td data-label="Estado" role="cell">
                <p-tag [value]="estado(r)" severity="secondary" [icon]="iconoEstado(r)" />
              </td>
              <td class="cn-acc dt-actions" role="cell">
                @if (puedeDescartar(r)) {
                  <button pButton type="button" size="small" [id]="'cn-confirmar-' + r.employeeCode"
                          [outlined]="!esElSiguiente(r)" [disabled]="!puedeConfirmar(r) || ocupado(r)" [loading]="enviando() === r.employeeCode + ':confirmada'"
                          (click)="decidir(r, 'confirmada')">Confirmar</button>
                  <button pButton type="button" size="small" [text]="true" severity="secondary"
                          [disabled]="ocupado(r)" [loading]="enviando() === r.employeeCode + ':descartada'"
                          (click)="decidir(r, 'descartada')">Descartar</button>
                } @else if (puedeDeshacer(r)) {
                  <button pButton type="button" size="small" [text]="true" severity="secondary"
                          icon="pi pi-undo" [disabled]="ocupado(r)" (click)="abrirDeshacer(r)">Deshacer</button>
                }
              </td>
            </tr>
          </ng-template>
        </p-table>
        </div>
      </app-load-state>

      <!-- Deshacer: la nota es la firma (mínimo 4 caracteres, lo pide el servidor). -->
      <p-dialog [visible]="!!deshaciendo()" (visibleChange)="!$event && cerrarDeshacer()" [modal]="true"
                header="Deshacer decisión" [style]="{ width: '28rem' }" [draggable]="false">
        @if (deshaciendo(); as d) {
          <p class="cn-d-quien">{{ d.nombre || d.employeeCode }}: {{ estado(d).toLowerCase() }} para el pago del {{ fecha(semana()?.pago) }}.</p>
          <label for="cn-nota-deshacer" class="cn-label">Por qué se deshace</label>
          <textarea pTextarea id="cn-nota-deshacer" rows="2" maxlength="300" autofocus class="cn-textarea"
                    [ngModel]="notaDeshacer()" (ngModelChange)="notaDeshacer.set($event)"></textarea>
          @if (!notaOk(notaDeshacer())) {
            <span class="cn-porque">Escribe por qué, con al menos 4 letras.</span>
          }
        }
        <ng-template #footer>
          <button pButton type="button" [text]="true" severity="secondary" (click)="cerrarDeshacer()">Cancelar</button>
          <button pButton type="button" [disabled]="!notaOk(notaDeshacer()) || !!enviando()"
                  [loading]="!!enviando()" (click)="deshacer()">Deshacer</button>
        </ng-template>
      </p-dialog>

      <!-- La lista de RH: quién cobra siempre por cheque. Otro tipo de pantalla, en una ventana encima. -->
      <app-side-peek [open]="listaAbierta()" (openChange)="listaAbierta.set($event)" title="Lista de RH"
                     subtitle="Quién cobra por cheque cada semana" [width]="560" [sucio]="altaSucia()">
        <section class="cn-l-alta" aria-labelledby="cn-l-alta-t">
          <h3 id="cn-l-alta-t">Agregar a la lista</h3>
          <label for="cn-l-codigo" class="cn-label">Código de nómina</label>
          <input pInputText id="cn-l-codigo" inputmode="numeric" autocomplete="off" class="cn-codigo-in"
                 [ngModel]="altaCodigo()" (ngModelChange)="altaCodigo.set($event)" />
          <span class="cn-label">Motivo</span>
          <app-segmented [options]="opcionesMotivo" [value]="altaMotivo()"
                         (valueChange)="altaMotivo.set($any($event))" ariaLabel="Motivo" />
          <label for="cn-l-nota" class="cn-label">Nota</label>
          <textarea pTextarea id="cn-l-nota" rows="2" maxlength="300" class="cn-textarea"
                    [ngModel]="altaNota()" (ngModelChange)="altaNota.set($event)"></textarea>
          <div class="cn-l-acc">
            <button pButton type="button" icon="pi pi-plus" [disabled]="!altaLista() || listaEnviando()"
                    [loading]="listaEnviando()" (click)="agregar()">Agregar a la lista</button>
            @if (!altaLista()) {
              <span class="cn-porque">Escribe el código y una nota de al menos 4 letras.</span>
            }
          </div>
        </section>

        <app-load-state [loading]="listaRes.isLoading() && !lista()" [error]="errorLista()"
                        [isEmpty]="!!lista() && !lista()!.length" emptyIcon="pi-inbox"
                        emptyTitle="Nadie en la lista" [skeletonRows]="3"
                        emptyHint="Las altas confirmadas entran solas; las demás se agregan arriba."
                        (retry)="listaRes.reload()">
          <section aria-labelledby="cn-l-vig-t">
            <h3 id="cn-l-vig-t">En la lista ({{ vigentes().length }})</h3>
            <ul class="cn-l-lista">
              @for (v of vigentes(); track v.id) {
                <li>
                  <div class="cn-l-fila">
                    <span class="cn-nombre">{{ v.nombre || 'Sin nombre en el padrón' }}</span>
                    <span class="cn-codigo">Código de nómina {{ v.employeeCode }} · {{ motivoLista(v.motivo) }} · desde el {{ fecha(v.desde, false) }}</span>
                    @if (v.nota) { <span class="cn-detalle">{{ v.nota }}</span> }
                  </div>
                  @if (cerrando() === v.employeeCode) {
                    <div class="cn-l-cierre">
                      <label [for]="'cn-l-cierre-' + v.id" class="cn-label">Nota</label>
                      <textarea pTextarea [id]="'cn-l-cierre-' + v.id" rows="2" maxlength="300" autofocus class="cn-textarea"
                                [ngModel]="notaCierre()" (ngModelChange)="notaCierre.set($event)"></textarea>
                      <div class="cn-l-acc">
                        <button pButton type="button" size="small" [disabled]="!notaOk(notaCierre()) || listaEnviando()"
                                [loading]="listaEnviando()" (click)="sacar(v)">Sacar de la lista</button>
                        <button pButton type="button" size="small" [text]="true" severity="secondary"
                                (click)="cancelarCierre()">Cancelar</button>
                      </div>
                    </div>
                  } @else {
                    <button pButton type="button" size="small" [text]="true" severity="secondary"
                            (click)="abrirCierre(v)">Ya tiene cuenta</button>
                  }
                </li>
              }
            </ul>
          </section>

          @if (cerradas().length) {
            <section class="cn-l-cerradas" aria-labelledby="cn-l-cer-t">
              <h3 id="cn-l-cer-t">Ya salieron ({{ cerradas().length }})</h3>
              <ul class="cn-l-lista">
                @for (v of cerradas(); track v.id) {
                  <li>
                    <div class="cn-l-fila">
                      <span class="cn-nombre">{{ v.nombre || 'Sin nombre en el padrón' }}</span>
                      <span class="cn-codigo">Código de nómina {{ v.employeeCode }} · {{ motivoLista(v.motivo) }} · del {{ fecha(v.desde, false) }} al {{ fecha(v.hasta, false) }}</span>
                      @if (v.notaDeCierre) { <span class="cn-detalle">{{ v.notaDeCierre }}</span> }
                    </div>
                  </li>
                }
              </ul>
            </section>
          }
        </app-load-state>
      </app-side-peek>

      <p-toast position="bottom-right" />
    </section>
  `,
  styles: [`
    :host { display: block; container-type: inline-size; }
    .dt-scope { min-width: 0; }
    .cn-page { display: flex; flex-direction: column; gap: var(--sp-4); min-height: 0; }
    .cn-sub { margin: var(--sp-1) 0 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .cn-head-acc { display: flex; flex-wrap: wrap; gap: var(--sp-3); align-items: center; }
    .cn-nombre { display: block; font-weight: var(--fw-medium); color: var(--fg-1); }
    .cn-codigo { display: block; font-size: var(--fs-xs); color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .cn-motivo { display: block; color: var(--fg-1); }
    .cn-detalle { display: block; font-size: var(--fs-xs); color: var(--text-muted); }
    .cn-th-base { display: block; font-size: var(--fs-xs); font-weight: var(--fw-regular); color: var(--text-muted); }
    .cn-neto { font-weight: var(--fw-medium); color: var(--fg-1); font-variant-numeric: tabular-nums; }
    .cn-bloqueo { display: inline-flex; gap: var(--sp-1); align-items: baseline; color: var(--bad-fg); font-size: var(--fs-sm); text-align: left; }
    .cn-decidido .cn-nombre, .cn-decidido .cn-neto { color: var(--fg-2); }
    .cn-acc { white-space: nowrap; text-align: right; }
    .cn-acc button + button { margin-left: var(--sp-2); }
    .cn-label { display: block; margin: var(--sp-3) 0 var(--sp-1); font-size: var(--fs-sm); color: var(--fg-2); }
    .cn-textarea { width: 100%; }
    .cn-codigo-in { width: 12rem; max-width: 100%; }
    .cn-porque { display: block; margin-top: var(--sp-1); font-size: var(--fs-sm); color: var(--text-muted); }
    .cn-d-quien { margin: 0; font-size: var(--fs-sm); color: var(--fg-1); }
    .cn-l-alta { margin: 0 0 var(--sp-6); padding-bottom: var(--sp-4); border-bottom: 1px solid var(--border-color); }
    .cn-l-alta h3, .cn-page h3 { margin: 0 0 var(--sp-2); font-size: var(--fs-sm); color: var(--fg-2); }
    .cn-l-acc { display: flex; flex-wrap: wrap; gap: var(--sp-3); align-items: center; margin-top: var(--sp-3); }
    .cn-l-lista { margin: 0 0 var(--sp-5); padding: 0; list-style: none; display: flex; flex-direction: column; }
    .cn-l-lista li { display: flex; flex-wrap: wrap; gap: var(--sp-2); justify-content: space-between; align-items: flex-start;
                     padding: var(--sp-2) 0; border-bottom: 1px solid var(--border-color); }
    .cn-l-fila { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 16rem; }
    .cn-l-cierre { flex: 1 1 100%; }
    .cn-l-cerradas .cn-nombre { color: var(--fg-2); }
    @media (pointer: coarse) { .cn-acc button { min-height: 44px; } }
  `],
})
export class RhChequesNominaComponent {
  private readonly svc = inject(ChequesNominaService);
  private readonly avisos = inject(MessageService);

  // ── La semana ─────────────────────────────────────────────────────────────────────────────

  /** El viernes elegido; `undefined` = el que el servidor dice que es el último. */
  readonly pago = signal<string | undefined>(undefined);
  readonly leidoEl = signal<number | null>(null);

  readonly res = rxResource({
    params: () => ({ pago: this.pago() }),
    stream: ({ params }) => this.svc.semana(params.pago).pipe(tap(() => this.leidoEl.set(Date.now()))),
  });
  readonly semana = computed<HrSemanaChequesDto | null>(() => (this.res.hasValue() ? this.res.value() : null));
  readonly error = computed(() => {
    const e = this.res.error() as HttpErrorResponse | undefined;
    return e ? motivoHttp(e, 'cargar los cheques de la semana') : null;
  });

  readonly renglones = computed(() => ordenarRenglones(this.semana()?.renglones ?? []));
  /**
   * El único botón con el color de acción: el Confirmar del siguiente renglón por decidir. Los
   * demás Confirmar van con contorno (una sola primaria por pantalla, ley 11).
   */
  readonly siguiente = computed(() => this.renglones().find(puedeConfirmarse)?.employeeCode ?? null);
  readonly semanaElegida = computed(() => this.pago() ?? this.semana()?.pago ?? null);
  readonly opcionesSemana = computed(() =>
    (this.semana()?.semanas ?? []).map((s) => ({ label: fechaEnPalabras(s), value: s })));

  readonly kpis = computed<MetricStripItem[]>(() => {
    const s = this.semana();
    if (!s) return [];
    const r = s.resumen;
    return [
      { label: 'Por decidir', value: r.propuestas, format: 'number',
        sub: r.propuestas === 1 ? 'persona' : 'personas' },
      { label: 'Confirmados', value: formatearDinero(BigInt(Math.round(r.confirmadoCentavos))), format: 'text',
        sub: `${r.confirmadas} ${r.confirmadas === 1 ? 'cheque' : 'cheques'} · neto del recibo, ya sin ISR ni IMSS` },
      { label: 'Sin importe', value: r.bloqueadas, format: 'number',
        tone: r.bloqueadas ? 'bad' : 'default', sub: 'no se pueden confirmar' },
    ];
  });

  readonly pistaDelVacio = computed(() => {
    const s = this.semana();
    if (s && !s.semanas.length) return 'Todavía no hay recibos de nómina timbrados.';
    return 'Nadie en la lista de RH, ni altas recientes o bajas con recibo en esta semana.';
  });

  // ── Decidir y deshacer ────────────────────────────────────────────────────────────────────

  private readonly enVuelo = new EnviosEnVuelo();
  /** `código:decisión` en vuelo, para el botón que gira; el candado real es `enVuelo`. */
  readonly enviando = signal<string | null>(null);
  readonly deshaciendo = signal<HrRenglonChequeDto | null>(null);
  readonly notaDeshacer = signal('');

  // ── La lista de RH ────────────────────────────────────────────────────────────────────────

  readonly listaAbierta = signal(false);
  readonly listaRes = rxResource({ stream: () => this.svc.lista() });
  readonly lista = computed<HrVigenciaChequeDto[] | null>(() => (this.listaRes.hasValue() ? this.listaRes.value() : null));
  readonly errorLista = computed(() => {
    const e = this.listaRes.error() as HttpErrorResponse | undefined;
    return e ? motivoHttp(e, 'cargar la lista de RH') : null;
  });
  readonly vigentes = computed(() => separarLista(this.lista() ?? []).vigentes);
  readonly cerradas = computed(() => separarLista(this.lista() ?? []).cerradas);

  readonly opcionesMotivo: SegOption[] = [
    { label: 'Alta sin cuenta', value: 'alta_sin_cuenta' },
    { label: 'Permanente', value: 'permanente' },
  ];
  readonly altaCodigo = signal('');
  readonly altaMotivo = signal<HrMotivoEnListaDto>('alta_sin_cuenta');
  readonly altaNota = signal('');
  readonly altaLista = computed(() => this.altaCodigo().trim().length > 0 && notaLista(this.altaNota()));
  readonly altaSucia = computed(() => !!this.altaCodigo().trim() || !!this.altaNota().trim());
  readonly cerrando = signal<string | null>(null);
  readonly notaCierre = signal('');
  readonly listaEnviando = signal(false);

  // ── Lo que la plantilla pregunta ──────────────────────────────────────────────────────────

  motivo(r: HrRenglonChequeDto) { return motivoEnPalabras(r); }
  neto(r: HrRenglonChequeDto) { return netoEnPesos(r); }
  bloqueo(r: HrRenglonChequeDto) { return bloqueoEnPalabras(r); }
  estado(r: HrRenglonChequeDto) { return estadoEnPalabras(r); }
  fecha(f: string | null | undefined, conDia = true) { return fechaEnPalabras(f, conDia); }
  motivoLista(m: HrMotivoEnListaDto) { return motivoEnListaEnPalabras(m); }
  notaOk(n: string) { return notaLista(n); }
  puedeConfirmar(r: HrRenglonChequeDto) { return puedeConfirmarse(r); }
  puedeDescartar(r: HrRenglonChequeDto) { return puedeDescartarse(r); }
  puedeDeshacer(r: HrRenglonChequeDto) { return puedeDeshacerse(r); }
  esElSiguiente(r: HrRenglonChequeDto) { return this.siguiente() === r.employeeCode; }
  ocupado(r: HrRenglonChequeDto) { return (this.enviando() ?? '').startsWith(r.employeeCode + ':'); }

  /** El estado con palabra e icono, sin color (regla 9). */
  iconoEstado(r: HrRenglonChequeDto): string {
    if (r.estado === 'confirmada') return 'pi pi-check';
    if (r.estado === 'descartada') return 'pi pi-minus';
    return 'pi pi-clock';
  }

  elegirSemana(s: string): void {
    if (!s || s === this.semanaElegida()) return;
    this.pago.set(s);
  }

  /**
   * ⛔ El doble clic no repite: la llave se toma en el primer clic, antes de esperar al servidor,
   * y se suelta cuando respondió. El servidor además es idempotente.
   */
  decidir(r: HrRenglonChequeDto, decision: 'confirmada' | 'descartada'): void {
    const s = this.semana();
    if (!s) return;
    if (decision === 'confirmada' && !puedeConfirmarse(r)) return;
    if (!this.enVuelo.tomar(r.employeeCode)) return;
    const antes = this.renglones();
    this.enviando.set(`${r.employeeCode}:${decision}`);
    this.svc.decidir({ pago: s.pago, employeeCode: r.employeeCode, decision }).subscribe({
      next: (nuevo) => {
        this.terminar(r.employeeCode);
        this.res.value.update((v) => (v ? aplicarRenglon(v, r.employeeCode, nuevo) : v));
        // Confirmar un alta reciente la mete a la lista: se relee para que el conteo no mienta.
        if (decision === 'confirmada' && r.motivo === 'alta_reciente') this.listaRes.reload();
        this.enfocarSiguiente(antes, r.employeeCode);
      },
      error: (e: HttpErrorResponse) => this.fallo(r.employeeCode, e, 'guardar la decisión', 'No se guardó la decisión'),
    });
  }

  abrirDeshacer(r: HrRenglonChequeDto): void {
    this.notaDeshacer.set('');
    this.deshaciendo.set(r);
  }

  cerrarDeshacer(): void {
    this.deshaciendo.set(null);
    this.notaDeshacer.set('');
  }

  deshacer(): void {
    const r = this.deshaciendo();
    const s = this.semana();
    if (!r || !s || !notaLista(this.notaDeshacer())) return;
    if (!this.enVuelo.tomar(r.employeeCode)) return;
    this.enviando.set(`${r.employeeCode}:deshacer`);
    this.svc.deshacer({ pago: s.pago, employeeCode: r.employeeCode, nota: this.notaDeshacer().trim() }).subscribe({
      next: (nuevo) => {
        this.terminar(r.employeeCode);
        this.cerrarDeshacer();
        this.res.value.update((v) => (v ? aplicarRenglon(v, r.employeeCode, nuevo) : v));
        this.avisos.add({ severity: 'success', summary: 'Decisión deshecha', detail: nuevo?.estado === 'propuesta'
            ? `${r.nombre || r.employeeCode} vuelve a esperar decisión.`
            : `${r.nombre || r.employeeCode} ya no sale en esta semana.` });
      },
      error: (e: HttpErrorResponse) => this.fallo(r.employeeCode, e, 'deshacer la decisión', 'No se deshizo'),
    });
  }

  private terminar(code: string): void {
    this.enVuelo.soltar(code);
    this.enviando.set(null);
  }

  /** Un 409 dice que otra persona ya decidió: se relee la semana para mostrar lo que quedó. */
  private fallo(code: string, e: HttpErrorResponse, accion: string, titulo: string): void {
    this.terminar(code);
    this.avisos.add({ severity: 'error', summary: titulo, detail: motivoHttp(e, accion) });
    if (e.status === 409 || e.status === 404) this.res.reload();
  }

  /** Bandeja: al resolver uno, el foco pasa al siguiente por decidir. */
  private enfocarSiguiente(antes: readonly HrRenglonChequeDto[], code: string): void {
    const sig = siguientePorDecidir(antes, code);
    if (!sig) return;
    setTimeout(() => document.getElementById(`cn-confirmar-${sig.employeeCode}`)?.focus());
  }

  // ── La lista de RH ────────────────────────────────────────────────────────────────────────

  abrirLista(): void {
    this.listaAbierta.set(true);
    this.listaRes.reload();
  }

  agregar(): void {
    if (!this.altaLista() || this.listaEnviando()) return;
    this.listaEnviando.set(true);
    const employeeCode = this.altaCodigo().trim();
    this.svc.agregarALista({ employeeCode, motivo: this.altaMotivo(), nota: this.altaNota().trim() }).subscribe({
      next: (l) => {
        this.listaEnviando.set(false);
        this.listaRes.value.set(l);
        this.altaCodigo.set('');
        this.altaNota.set('');
        this.avisos.add({ severity: 'success', summary: 'Agregado a la lista', detail: `Código de nómina ${employeeCode}.` });
        this.res.reload();                       // la semana gana un renglón «en la lista»
      },
      error: (e: HttpErrorResponse) => {
        this.listaEnviando.set(false);
        this.avisos.add({ severity: 'error', summary: 'No se agregó', detail: motivoHttp(e, 'agregar a la lista') });
      },
    });
  }

  abrirCierre(v: HrVigenciaChequeDto): void {
    this.notaCierre.set('Ya tiene cuenta');
    this.cerrando.set(v.employeeCode);
  }

  cancelarCierre(): void {
    this.cerrando.set(null);
    this.notaCierre.set('');
  }

  sacar(v: HrVigenciaChequeDto): void {
    if (!notaLista(this.notaCierre()) || this.listaEnviando()) return;
    this.listaEnviando.set(true);
    this.svc.sacarDeLista({ employeeCode: v.employeeCode, nota: this.notaCierre().trim() }).subscribe({
      next: (l) => {
        this.listaEnviando.set(false);
        this.listaRes.value.set(l);
        this.cancelarCierre();
        this.avisos.add({ severity: 'success', summary: 'Salió de la lista', detail: `${v.nombre || v.employeeCode} ya no sale en la lista.` });
        this.res.reload();
      },
      error: (e: HttpErrorResponse) => {
        this.listaEnviando.set(false);
        this.avisos.add({ severity: 'error', summary: 'No salió de la lista', detail: motivoHttp(e, 'sacar de la lista') });
      },
    });
  }
}
