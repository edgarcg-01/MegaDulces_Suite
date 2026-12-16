import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, inject, output, signal, viewChild } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { TableModule } from 'primeng/table';
import { TextareaModule } from 'primeng/textarea';
import type { IncomeForecastVersionRow, IncomeForecastVersionsResponse } from '@megadulces/contracts';
import { Permission } from '@megadulces/contracts/authz/permissions';
import { AuthService } from '../../../core/services/auth.service';
import { diaMesHoraMx } from '../../../core/utils/mx-date';
import { diasDelMes, fechaCorta, porMes, suma, tramosEnTexto } from '../pages/presupuesto/ingresos-versiones';
import { motivoDeFalla } from './cancelacion-solicitud.ayudas';
import { IngresosSubirDialogComponent } from './ingresos-subir-dialog.component';

const URL_BASE = '/api/finance/budget/income-forecast';

type TipoActo = 'activar' | 'descartar' | 'regresar';
/** Con sus cifras: si el borrador cambia o se va mientras el diálogo está abierto, se sigue leyendo lo que se iba a aceptar. */
interface Acto { tipo: TipoActo; id: string; nombre: string; hasta: string; total: number; tope: number; tumbaBorrador: boolean }
const TITULO: Record<TipoActo, string> = { activar: 'Poner vigente este estimado', descartar: 'Descartar borrador', regresar: 'Regresar a esta versión' };
const BOTON: Record<TipoActo, string> = { activar: 'Poner vigente', descartar: 'Descartar borrador', regresar: 'Regresar versión' };
const ACCION: Record<TipoActo, string> = { activar: 'poner vigente el estimado', descartar: 'descartar el borrador', regresar: 'regresar a esa versión' };

/**
 * `[PU.22]` **El estimado que espera revisión, y lo que se decide sobre él.**
 *
 * Las cinco preguntas (`diseno` §0b):
 *  1. Primero qué archivo espera y cuánto suma cada mes, con su parte baja. El botón es el del papel: Finanzas sube,
 *     Dirección pone vigente.
 *  2. No los días (a un clic, en su mes) ni los borradores descartados.
 *  3. Cada mes se abre a sus días; todo se ordena y suma; en celular la tabla se apila.
 *  4. Después de ponerlo vigente sigue confirmar los topes: mientras falten, aquí dice cuántos y lleva a ese rango.
 *  5. Le toca a Ingresos: es el número que se lee aquí mismo. Los topes viven en Presupuesto, Capacidad de pago.
 *
 * Sin borrador no pinta nada: la pantalla es la de siempre.
 */
@Component({
  selector: 'app-ingresos-borrador',
  standalone: true,
  imports: [NgTemplateOutlet, FormsModule, RouterLink, ButtonModule, DialogModule, TableModule, TextareaModule, IngresosSubirDialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (listo(); as l) {
      <p class="ib-listo" role="status"><i class="pi pi-check" aria-hidden="true"></i> {{ l }}</p>
    }
    @if (faltanTopes(); as f) {
      <p class="ib-listo"><i class="pi pi-calendar" aria-hidden="true"></i> {{ f.dias === 1 ? 'Falta el tope de pago de 1 día hábil' : 'Faltan los topes de pago de ' + f.dias + ' días hábiles' }}, del {{ corta(f.desde) }} al {{ corta(f.hasta) }}.
        <a routerLink="/presupuesto" [queryParams]="{ view: 'capacidad', from: f.desde, to: f.hasta }">Confirmar topes</a></p>
    }
    @if (descarte(); as d) {
      <p class="ib-d">{{ d.by }} descartó «{{ d.archivo }}» el {{ cuando(d.at) }}@if (d.note) {: {{ d.note }}}</p>
    }
    @if (error(); as e) {
      <p class="ib-aviso" role="alert"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> {{ e }}
        <button pButton type="button" class="p-button-sm p-button-text" (click)="cargar()">Reintentar</button></p>
    }
    @if (borrador(); as b) {
      <section class="ib" aria-labelledby="ib-t">
        <div class="ib-head">
          <div>
            <h2 id="ib-t" class="ib-h2">Por revisar: {{ corta(b.archivo?.desde ?? b.desde) }} al {{ corta(b.archivo?.hasta ?? b.hasta) }}</h2>
            <p class="ib-d">«{{ b.archivo?.nombre }}». Lo subió {{ b.created_by }} el {{ cuando(b.created_at) }}.</p>
          </div>
          <div class="ib-acc">
            @if (puedeDescartar()) { <button pButton type="button" class="p-button-sm p-button-text p-button-secondary" (click)="pedir('descartar', b)">Descartar borrador</button> }
            @if (puedeActivar()) { <button pButton type="button" class="p-button-sm" (click)="pedir('activar', b)">Poner vigente</button> }
          </div>
        </div>
        @if (b.bloqueado_porque) {
          <p class="ib-aviso"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> {{ b.bloqueado_porque }}.</p>
        } @else if (!puedeActivar()) {
          <p class="ib-d"><i class="pi pi-clock" aria-hidden="true"></i> {{ aprueba() ? 'Lo subiste tú: lo pone vigente otra persona de Dirección.' : 'Falta que Dirección lo ponga vigente.' }}</p>
        }
        @if (b.ultimo_cambio?.note; as nota) { <p class="ib-d">Cómo se calculó: {{ nota }}</p> }
        @for (a of b.avisos; track a) { <p class="ib-aviso"><i class="pi pi-info-circle" aria-hidden="true"></i> {{ a }}.</p> }
        @if (b.conserva; as c) { <p class="ib-d">{{ tramos(c.tramos) }} no cambia nada.</p> }

        <div class="dt-scope">
          <p-table [value]="meses()" dataKey="clave" size="small" [rowHover]="true" class="surf-table surf-table--plain dt-stack">
            <ng-template #caption><span class="ib-d">Pesos. Con la «Parte baja» se propone el tope de pago; la de un fin de semana o feriado pasa al siguiente día hábil.</span></ng-template>
            <ng-template #header>
              <tr>
                <th scope="col" pSortableColumn="clave">Mes <p-sorticon field="clave" /></th>
                <th scope="col" class="comm-num" pSortableColumn="bancos">Bancos <p-sorticon field="bancos" /></th>
                <th scope="col" class="comm-num" pSortableColumn="caja">Caja general <p-sorticon field="caja" /></th>
                <th scope="col" class="comm-num" pSortableColumn="total">Total con impuestos <p-sorticon field="total" /></th>
                <th scope="col" class="comm-num" pSortableColumn="tope">Parte baja <p-sorticon field="tope" /></th>
              </tr>
            </ng-template>
            <ng-template #body let-m>
              <tr>
                <td role="cell" data-label="Mes">
                  <button type="button" class="ib-mes" [attr.aria-expanded]="mes() === m.clave" (click)="abrirMes(m.clave)">
                    <i class="pi" [class.pi-chevron-right]="mes() !== m.clave" [class.pi-chevron-down]="mes() === m.clave" aria-hidden="true"></i>{{ m.etiqueta }}</button>
                </td>
                <ng-container *ngTemplateOutlet="montos; context: { $implicit: m }" />
              </tr>
            </ng-template>
            <ng-template #footer>
              <tr class="is-strong"><td>Total</td><ng-container *ngTemplateOutlet="montos; context: { $implicit: totalMeses() }" /></tr>
            </ng-template>
          </p-table>
          <ng-container *ngTemplateOutlet="tira; context: { $implicit: totalMeses(), rotulo: 'Total' }" />
        </div>

        @if (mes()) {
          <div class="dt-scope ib-dias" #bloqueDias>
            <p-table [value]="dias()" dataKey="clave" size="small" [rowHover]="true" class="surf-table surf-table--plain dt-stack">
              <ng-template #caption><h3 class="ib-h3">{{ nombreDelMes() }}, día por día</h3></ng-template>
              <ng-template #header>
                <tr>
                  <th scope="col" pSortableColumn="clave">Día <p-sorticon field="clave" /></th>
                  <th scope="col" class="comm-num" pSortableColumn="bancos">Bancos <p-sorticon field="bancos" /></th>
                  <th scope="col" class="comm-num" pSortableColumn="caja">Caja general <p-sorticon field="caja" /></th>
                  <th scope="col" class="comm-num" pSortableColumn="total">Total con impuestos <p-sorticon field="total" /></th>
                  <th scope="col" class="comm-num" pSortableColumn="tope">Parte baja <p-sorticon field="tope" /></th>
                </tr>
              </ng-template>
              <ng-template #body let-d>
                <tr>
                  <td role="cell" data-label="Día"><span class="ib-dia">{{ d.etiqueta }}</span>@if (d.inhabil) { <span class="ib-inh">el banco no abre</span> }</td>
                  <ng-container *ngTemplateOutlet="montos; context: { $implicit: d }" />
                </tr>
              </ng-template>
              <ng-template #footer>
                <tr class="is-strong"><td>Total</td><ng-container *ngTemplateOutlet="montos; context: { $implicit: totalDias() }" /></tr>
              </ng-template>
            </p-table>
            <ng-container *ngTemplateOutlet="tira; context: { $implicit: totalDias(), rotulo: 'Total del mes' }" />
          </div>
        }
      </section>
    }

    <ng-template #montos let-r>
      <td role="cell" data-label="Bancos" class="comm-num">{{ n(r.bancos) }}</td>
      <td role="cell" data-label="Caja general" class="comm-num">{{ n(r.caja) }}</td>
      <td role="cell" data-label="Total con impuestos" class="comm-num is-strong">{{ n(r.total) }}</td>
      <td role="cell" data-label="Parte baja" class="comm-num">{{ n(r.tope) }}</td>
    </ng-template>
    <!-- Apilada, dense-table.css esconde el pie: los mismos totales van en su tira. -->
    <ng-template #tira let-t let-rotulo="rotulo">
      <div class="dt-totales" role="group" [attr.aria-label]="rotulo"><p>{{ rotulo }}</p><dl>
        <div><dt>Bancos</dt><dd>{{ n(t.bancos) }}</dd></div>
        <div><dt>Caja general</dt><dd>{{ n(t.caja) }}</dd></div>
        <div><dt>Total con impuestos</dt><dd><strong>{{ n(t.total) }}</strong></dd></div>
        <div><dt>Parte baja</dt><dd>{{ n(t.tope) }}</dd></div>
      </dl></div>
    </ng-template>

    @if (sube()) { <app-ingresos-subir-dialog [hastaVigente]="hastaVigente()" (subido)="cargar()" /> }

    <p-dialog [visible]="!!acto()" (visibleChange)="$event || acto.set(null)" [modal]="true" [draggable]="false"
              [closable]="!ocupado()" [closeOnEscape]="!ocupado()" [header]="tituloActo()" [style]="{ width: '30rem' }">
      @if (acto(); as a) {
        <div class="ib-form">
          @if (a.tipo === 'activar') {
            <p class="ib-p">El tope de pago se propondrá con <b>&#36;{{ n(a.tope) }}</b>, la parte baja de <b>&#36;{{ n(a.total) }}</b>. Los días que ya tienen tope no cambian.</p>
          } @else {
            @if (a.tipo === 'regresar') { <p class="ib-p">«{{ a.nombre }}» llega hasta el {{ corta(a.hasta) }}. Los días que ya tienen tope no cambian.</p>
              @if (a.tumbaBorrador) { <p class="ib-p">El borrador que espera revisión ya no se podrá poner vigente: habrá que descartarlo y volver a subir el archivo.</p> } }
            <label class="ib-lab" for="ib-motivo">¿Por qué?</label>
            <textarea pTextarea id="ib-motivo" rows="2" maxlength="500" [disabled]="ocupado()" [ngModel]="motivo()" (ngModelChange)="motivo.set($event)"></textarea>
          }
          @if (fallaActo(); as f) { <p class="ib-falla" role="alert">{{ f }}</p> }
        </div>
      }
      <ng-template #footer>
        <button pButton type="button" class="ib-pie p-button-text p-button-secondary" [disabled]="ocupado()" (click)="acto.set(null)">Cancelar</button>
        <button pButton type="button" class="ib-pie" [class.p-button-danger]="acto()?.tipo === 'descartar'" [disabled]="!puedeConfirmar()" [loading]="ocupado()" (click)="confirmar()">{{ botonActo() }}</button>
      </ng-template>
    </p-dialog>
  `,
  styles: [`
    :host { display: block; }
    :host:empty { display: none; }
    .ib { display: flex; flex-direction: column; gap: var(--sp-2); border: 1px solid var(--border-color); border-radius: var(--r-lg); padding: var(--sp-4); }
    /* Los avisos van sueltos arriba: sin esto quedan pegados entre sí y al borde de la revisión. */
    :host > p + p, :host > p + .ib { margin-block-start: var(--sp-3); }
    .ib-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-start; gap: var(--sp-3); }
    .ib-h2 { margin: 0; font-size: var(--fs-lg); font-weight: 700; color: var(--text-main); }
    .ib-h3 { margin: 0; font-size: var(--fs-h3); font-weight: 600; color: var(--text-main); }
    .ib-h3::first-letter { text-transform: uppercase; }
    .ib-d { margin: 0; font-size: var(--fs-sm); font-weight: 400; color: var(--text-muted); overflow-wrap: anywhere; }
    .ib-acc { display: flex; flex-wrap: wrap; gap: var(--sp-2); }
    .ib-aviso { margin: 0; font-size: var(--fs-sm); color: var(--warn-soft-fg); }
    .ib-dias { scroll-margin-block-start: var(--sp-4); }
    .ib-listo { margin: 0; font-size: var(--fs-sm); color: var(--text-main); }
    .ib-listo a { margin-inline-start: var(--sp-2); color: var(--action); font-weight: 600; }
    .ib-mes { display: inline-flex; align-items: center; gap: var(--sp-2); padding: 0; border: 0; background: none; color: var(--text-main); font: inherit; font-weight: 600; cursor: pointer; }
    .ib-mes i { font-size: var(--fs-xs); color: var(--text-muted); }
    .ib-mes:focus-visible { outline: 2px solid var(--action); outline-offset: 2px; border-radius: var(--r-sm); }
    .ib-dia { white-space: nowrap; }
    .ib-inh { margin-inline-start: var(--sp-2); font-size: var(--fs-xs); color: var(--text-muted); }
    .ib-form { display: flex; flex-direction: column; gap: var(--sp-2); }
    .ib-lab { font-size: var(--fs-sm); font-weight: 600; color: var(--text-main); }
    .ib-form textarea { width: 100%; }
    .ib-p { margin: 0; font-size: var(--fs-body); color: var(--text-main); }
    .ib-falla { margin: 0; font-size: var(--fs-sm); color: var(--bad-fg); }
    @media (pointer: coarse) { .ib-mes, .ib-acc button, .ib-pie { min-height: var(--tap-min); } }
  `],
})
export class IngresosBorradorComponent {
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly auth = inject(AuthService);
  private readonly injector = inject(Injector);

  /** La vigente cambió: quien pinta los días tiene que volver a leerlos. */
  readonly vigenteCambio = output<void>();

  private readonly resp = signal<IncomeForecastVersionsResponse | null>(null);
  readonly borrador = computed(() => this.resp()?.borrador ?? null);
  readonly versiones = computed<IncomeForecastVersionRow[]>(() => this.resp()?.versiones ?? []);
  readonly hastaVigente = computed(() => this.versiones().find((v) => v.status === 'active')?.hasta ?? null);
  readonly error = signal<string | null>(null);
  readonly listo = signal<string | null>(null);

  readonly aprueba = this.tiene(Permission.PRESUPUESTOS_APROBAR);
  readonly sube = this.tiene(Permission.PRESUPUESTOS_INGRESOS_SUBIR);
  readonly puedeTopes = this.tiene(Permission.PRESUPUESTOS_GESTIONAR);
  /** Uno a la vez: con un borrador abierto se revisa o se descarta, no se sube otro. */
  readonly puedeSubir = computed(() => { const r = this.resp(); return this.sube() && !!r && !r.borrador; });
  readonly puedeActivar = computed(() => { const b = this.borrador(); return this.aprueba() && !!b && !b.lo_subiste_tu && !b.bloqueado_porque; });
  readonly puedeDescartar = computed(() => { const s = this.sube(); return this.aprueba() || s; });

  /** Los topes que faltan se los dice a quien los confirma, cada vez que entra y hasta que no falte ninguno. */
  readonly faltanTopes = computed(() => { const r = this.resp(); return this.puedeTopes() && r?.sin_tope ? r.sin_tope : null; });
  /** El porqué de un descarte, a quien tiene que corregir el archivo o lo descartó. */
  readonly descarte = computed(() => { const s = this.sube(); const r = this.resp(); return (s || this.aprueba()) && r?.ultimo_descarte ? r.ultimo_descarte : null; });

  readonly mes = signal<string | null>(null);
  readonly meses = computed(() => { const b = this.borrador(); return b ? porMes(b) : []; });
  readonly dias = computed(() => { const m = this.mes(); const b = this.borrador(); return b && m ? diasDelMes(b, m) : []; });
  readonly nombreDelMes = computed(() => { const m = this.mes(); return this.meses().find((x) => x.clave === m)?.etiqueta ?? ''; });
  readonly totalMeses = computed(() => suma(this.meses()));
  readonly totalDias = computed(() => suma(this.dias()));

  private readonly dialogoDeSubida = viewChild(IngresosSubirDialogComponent);
  private readonly bloqueDias = viewChild<ElementRef<HTMLElement>>('bloqueDias');

  readonly acto = signal<Acto | null>(null);
  readonly motivo = signal('');
  readonly fallaActo = signal<string | null>(null);
  readonly ocupado = signal(false);
  readonly tituloActo = computed(() => TITULO[this.acto()?.tipo ?? 'activar']);
  readonly botonActo = computed(() => BOTON[this.acto()?.tipo ?? 'activar']);
  readonly puedeConfirmar = computed(() => { const a = this.acto(); const m = this.motivo().trim(); return !this.ocupado() && !!a && (a.tipo === 'activar' || !!m); });

  constructor() { this.cargar(); }

  private tiene(p: Permission) { return computed(() => this.auth.user()?.permissions?.[p] === true); }

  cargar(): void {
    this.error.set(null);
    this.http.get<IncomeForecastVersionsResponse>(`${URL_BASE}/versions`).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => { this.resp.set(r); this.mes.set(null); },
      error: (e) => this.error.set(motivoDeFalla(e, 'revisar si hay un estimado nuevo')),
    });
  }

  abrirMes(clave: string): void {
    this.mes.set(this.mes() === clave ? null : clave);
    if (!this.mes()) return;
    // En celular los días se abren debajo de todos los meses apilados: sin esto parece que el toque no hizo nada.
    afterNextRender(() => {
      const el = this.bloqueDias()?.nativeElement;
      if (el && el.getBoundingClientRect().top > window.innerHeight - 80) el.scrollIntoView({ block: 'start' });
    }, { injector: this.injector });
  }

  abrirSubida(): void { this.listo.set(null); this.dialogoDeSubida()?.abrir(); }

  pedir(tipo: TipoActo, v: IncomeForecastVersionRow): void {
    this.motivo.set(''); this.fallaActo.set(null); this.listo.set(null);
    this.acto.set({ tipo, id: v.id, nombre: v.nombre, hasta: v.hasta, total: v.total, tope: v.total_tope, tumbaBorrador: !!this.borrador() });
  }

  confirmar(): void {
    const a = this.acto();
    if (!a || !this.puedeConfirmar()) return;
    this.ocupado.set(true);
    this.fallaActo.set(null);
    const body = a.tipo === 'activar' ? {} : { reason: this.motivo().trim() };
    this.http.post(`${URL_BASE}/${a.id}/${a.tipo === 'descartar' ? 'discard' : 'activate'}`, body).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.ocupado.set(false);
        this.acto.set(null);
        this.cargar();
        // El descarte queda a la vista con su porqué (`ultimo_descarte`): no necesita otro aviso.
        if (a.tipo === 'descartar') return;
        this.listo.set(`«${a.nombre}» ya es el vigente.`);
        this.vigenteCambio.emit();
      },
      error: (e) => { this.ocupado.set(false); this.fallaActo.set(motivoDeFalla(e, ACCION[a.tipo])); this.cargar(); },
    });
  }

  n(x: number): string { return Number(x).toLocaleString('es-MX', { maximumFractionDigits: 0 }); }
  corta(f: string): string { return fechaCorta(f); }
  tramos(t: { desde: string; hasta: string }[]): string { return tramosEnTexto(t); }
  cuando(iso: string): string { return diaMesHoraMx(iso); }
}
