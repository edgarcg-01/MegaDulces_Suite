import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, output, signal } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { InputTextModule } from 'primeng/inputtext';
import { IconFieldModule } from 'primeng/iconfield';
import { InputIconModule } from 'primeng/inputicon';
import { EVIDENCIA_EN_PALABRAS, type TraspasoConEscrituraDto, type TraspasosKeplerDto } from '@megadulces/contracts';

import { LoadStateComponent } from '../../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../../shared/components/freshness-pill/freshness-pill.component';
import { MetricStripComponent } from '../../../../shared/components/metric-strip/metric-strip.component';
import { SidePeekComponent } from '../../../../shared/components/side-peek/side-peek.component';
import { SegmentedComponent } from '../../../../shared/components/segmented/segmented.component';
import { ContextHelpComponent } from '../../../../shared/context-help/context-help.component';
import { AuthService } from '../../../../core/services/auth.service';
import { Permission } from '../../../../core/constants/permissions';
import { TraspasosKeplerApi } from '../../traspasos-kepler.service';
import {
  cifrasDeTraspasos, confirmable, estadoEnPalabras, evidenciaCorta, filasDeTraspasos, lineaDeEscritura, mesEnPalabras, paraDecidir,
  respuesta, type FiltroTraspasos,
} from './bancos-traspasos';
import { dmShort, dmy } from './bancos-shared';
import { BANCOS_STYLES } from './bancos.styles';

/**
 * `[CB.97]` Bancos › Contra Kepler › **Traspasos**: ¿qué traspasos entre mis cuentas movió el banco que Kepler
 * todavía no tiene, y qué me toca decidir?
 *
 * Diseño escrito antes de la plantilla: FASE_CB_ANEXO_TRASPASOS_ENTRE_CUENTAS.md §3a (los doce pasos de `diseno`).
 * Primario = cuántos faltan en Kepler · secundario = lo que pide decisión · terciario = la lista y su evidencia.
 * La Suite los escribe SOLA (DTR1): aquí no hay botón de «escribir», sólo «Confirmar» para lo que la evidencia no
 * alcanza, y el aviso de lo que Kepler tiene con otra cuenta (se corrige en Kepler). Cada uno escrito lleva su PDF.
 */
@Component({
  selector: 'bancos-traspasos',
  standalone: true,
  imports: [CurrencyPipe, FormsModule, ButtonModule, TableModule, InputTextModule, IconFieldModule, InputIconModule, LoadStateComponent,
    FreshnessPillComponent, MetricStripComponent, SidePeekComponent, SegmentedComponent, ContextHelpComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-load-state [loading]="loading()" [error]="error()" (retry)="cargar()"
                    [isEmpty]="!!data() && !data()!.traspasos.length && !data()!.sueltas.length"
                    emptyTitle="El banco no muestra traspasos entre tus cuentas en este mes"
                    emptyHint="Salen de la descarga del banco y del libro de Tesorería: si falta un mes de alguna cuenta, súbelo en Estados de cuenta.">
      @if (data(); as d) {
        <!-- Q.1 · primario: cuántos faltan en Kepler, y si la Suite los está escribiendo -->
        <section class="tr-head" aria-labelledby="tr-titulo">
          <h3 id="tr-titulo" class="tr-q">Traspasos entre tus cuentas <app-context-help topic="bancos_traspasos" /></h3>
          <p class="tr-primary"><span class="mono">{{ r().enKepler }} de {{ r().total }}</span> ya están en Kepler
            @if (r().faltan) {
              <span class="tr-sub">· faltan {{ r().faltan }} ({{ r().importeFaltan | currency:'MXN':'symbol-narrow':'1.2-2' }})</span>
            }
          </p>
          <p class="tr-secondary muted" [class.tr-apagada]="!d.configuracion.encendida">
            <i class="pi" [class.pi-sync]="d.configuracion.encendida" [class.pi-power-off]="!d.configuracion.encendida" aria-hidden="true"></i>
            {{ linea() }}
            <app-freshness-pill measures="fetch" [since]="leidoEn()" label="leído" [staleAfterSec]="900" />
          </p>
        </section>

        <!-- secundario: lo que pide la decisión de una persona -->
        @if (decidir().porConfirmar.length || decidir().otraCuenta.length) {
          <section class="tr-decidir" aria-labelledby="tr-decidir-t">
            <h4 id="tr-decidir-t" class="fb-card-title">Para decidir
              <span class="muted">· {{ decidir().porConfirmar.length + decidir().otraCuenta.length }}</span></h4>
            <ul class="tr-lista">
              @for (t of decidir().otraCuenta; track t.clave) {
                <li class="tr-item tr-item--bad">
                  <span class="tr-item-d mono">{{ dm(t.fecha) }}</span>
                  <span class="tr-item-c">{{ t.origen.etiqueta }} → {{ t.destino.etiqueta }}</span>
                  <span class="tr-item-i mono">{{ t.importe | currency:'MXN':'symbol-narrow':'1.2-2' }}</span>
                  <span class="tr-item-m">El banco dice {{ t.origen.etiqueta }} → {{ t.destino.etiqueta }} y Kepler lo tiene
                    {{ t.kepler_distinto?.origen }} → {{ t.kepler_distinto?.destino }} (folio {{ t.kepler_distinto?.folio }}): corrígelo en Kepler.
                    La Suite no lo escribe para no mover el dinero dos veces.</span>
                  <button type="button" class="p-button p-button-text p-button-sm tr-ver" (click)="sel.set(t)">Ver</button>
                </li>
              }
              @for (t of decidir().porConfirmar; track t.clave) {
                <li class="tr-item">
                  <span class="tr-item-d mono">{{ dm(t.fecha) }}</span>
                  <span class="tr-item-c">{{ t.origen.etiqueta }} → {{ t.destino.etiqueta }}</span>
                  <span class="tr-item-i mono">{{ t.importe | currency:'MXN':'symbol-narrow':'1.2-2' }}</span>
                  <span class="tr-item-m">{{ evidencia(t) }}: no alcanza para escribirlo solo.</span>
                  <span class="tr-item-a">
                    <button type="button" class="p-button p-button-text p-button-sm tr-ver" (click)="sel.set(t)">Ver</button>
                    @if (puedeConfirmar()) {
                      <button pButton type="button" class="p-button-sm" [disabled]="confirmando().has(t.clave) || !confirmable(t)" (click)="confirmar(t)"
                              [attr.aria-label]="'Confirmar el traspaso de ' + t.origen.etiqueta + ' a ' + t.destino.etiqueta + ' del ' + dm(t.fecha)">
                        <span class="p-button-icon p-button-icon-left" aria-hidden="true" [class]="confirmando().has(t.clave) ? 'pi pi-spinner pi-spin' : 'pi pi-check'"></span>
                        <span class="p-button-label">{{ confirmando().has(t.clave) ? 'Confirmando…' : 'Confirmar' }}</span>
                      </button>
                    }
                  </span>
                </li>
              }
            </ul>
            @if (!puedeConfirmar() && decidir().porConfirmar.length) {
              <p class="muted tr-nota">Confirmar lo hace Tesorería o Finanzas: escribe el documento en Kepler.</p>
            }
            @if (mensaje(); as m) { <p class="tr-nota" [class.tr-mal]="m.mal" role="status">{{ m.texto }}</p> }
          </section>
        }

        <app-metric-strip [items]="cifras()" density="compact" ariaLabel="Traspasos del mes por dónde están" [selected]="filtro()" (drill)="drill($event)" />

        <!-- terciario: la lista del mes, lo más nuevo primero -->
        <section class="tr-sec" aria-labelledby="tr-lista-t">
          <h4 id="tr-lista-t" class="fb-card-title">Traspasos del mes <span class="muted">· {{ filas().length }}</span></h4>
          <div class="tr-barra">
            <app-segmented [options]="opciones()" [value]="filtro()" ariaLabel="Qué traspasos ver" (valueChange)="filtro.set($any($event))" />
            <p-iconfield class="tr-buscar">
              <p-inputicon class="pi pi-search" />
              <input pInputText type="search" [ngModel]="busqueda()" (ngModelChange)="busqueda.set($event)" enterkeyhint="search" autocomplete="off"
                     placeholder="Cuenta, importe, folio o texto del banco" aria-label="Buscar traspasos" />
            </p-iconfield>
          </div>
          <div class="card-premium card-flat fb-tablewrap dt-scope">
            <p-table [value]="filas()" dataKey="clave" size="small" class="surf-table surf-table--plain dt-stack" [rowHover]="true"
                     [paginator]="filas().length > 50" [rows]="50">
              <ng-template #header>
                <tr>
                  <th class="col-w6">Fecha</th><th class="col-w8">De → a</th><th class="comm-num col-w8" title="Lo que movió el banco. Un traspaso entre cuentas propias no lleva impuestos.">Importe</th>
                  <th>Por qué es traspaso</th><th class="col-w10">En Kepler</th><th class="col-w4"><span class="sr-only">Soporte</span></th>
                </tr>
              </ng-template>
              <ng-template #body let-t>
                <tr class="fb-row-click" tabindex="0" [attr.aria-label]="'Ver el traspaso de ' + t.origen.etiqueta + ' a ' + t.destino.etiqueta + ' del ' + dm(t.fecha)"
                    (click)="sel.set(t)" (keyup.enter)="sel.set(t)">
                  <td data-label="Fecha" class="mono">{{ dm(t.fecha) }}</td>
                  <td data-label="De → a">{{ t.origen.etiqueta }} → {{ t.destino.etiqueta }}</td>
                  <td data-label="Importe" class="comm-num">{{ t.importe | currency:'MXN':'symbol-narrow':'1.2-2' }}</td>
                  <td data-label="Por qué" class="tr-evid">{{ evidencia(t) }}</td>
                  <td data-label="En Kepler" class="tr-estado" [attr.data-tono]="estado(t).tono">
                    <i class="pi" aria-hidden="true" [class.pi-check-circle]="estado(t).tono === 'ok'" [class.pi-clock]="estado(t).tono === 'warn' || estado(t).tono === 'muted'"
                       [class.pi-exclamation-triangle]="estado(t).tono === 'bad'"></i> {{ estado(t).texto }}
                  </td>
                  <td data-label="Soporte">
                    @if (t.escritura?.con_soporte) {
                      <button type="button" class="p-button p-button-text p-button-sm tr-pdf" (click)="$event.stopPropagation(); pdf(t)"
                              [disabled]="abriendo() === t.escritura!.id" [attr.aria-label]="'PDF de soporte del traspaso del ' + dm(t.fecha)">
                        <i class="pi" [class.pi-file-pdf]="abriendo() !== t.escritura!.id" [class.pi-spinner]="abriendo() === t.escritura!.id" [class.pi-spin]="abriendo() === t.escritura!.id" aria-hidden="true"></i>
                      </button>
                    }
                  </td>
                </tr>
              </ng-template>
              <ng-template #emptymessage><tr><td colspan="6"><div class="surf-empty"><p>Ningún traspaso con ese filtro.</p></div></td></tr></ng-template>
            </p-table>
          </div>
        </section>

        <!-- Lo que no tiene pareja, plegado con su conteo -->
        <section class="tr-sec" aria-labelledby="tr-sueltas-t">
          <h4 id="tr-sueltas-t" class="fb-card-title">
            <button type="button" class="tr-toggle" [attr.aria-expanded]="abierta() === 'sueltas'" aria-controls="tr-sueltas" (click)="alternar('sueltas')">
              <i class="pi" [class.pi-chevron-right]="abierta() !== 'sueltas'" [class.pi-chevron-down]="abierta() === 'sueltas'" aria-hidden="true"></i>
              Piernas sin pareja <span class="muted">· {{ d.sueltas.length }} · el banco movió una sola cuenta: cada una dice por qué</span>
            </button>
          </h4>
          @if (abierta() === 'sueltas') {
            <div id="tr-sueltas" class="card-premium card-flat fb-tablewrap dt-scope">
              <p-table [value]="d.sueltas" size="small" class="surf-table surf-table--plain dt-stack">
                <ng-template #header>
                  <tr><th class="col-w6">Fecha</th><th class="col-w6">Cuenta</th><th class="comm-num col-w8" title="Lo que movió el banco. Un traspaso entre cuentas propias no lleva impuestos.">Importe</th><th>Por qué no tiene pareja</th><th class="col-w8">En Kepler</th></tr>
                </ng-template>
                <ng-template #body let-s>
                  <tr>
                    <td data-label="Fecha" class="mono">{{ dm(s.fecha) }}</td>
                    <td data-label="Cuenta">{{ s.etiqueta }} <span class="muted">{{ s.sentido === 'sale' ? 'salió' : 'entró' }}</span></td>
                    <td data-label="Importe" class="comm-num">{{ s.importe | currency:'MXN':'symbol-narrow':'1.2-2' }}</td>
                    <td data-label="Por qué" class="tr-evid">{{ s.detalle }}</td>
                    <td data-label="En Kepler" class="mono">{{ s.kepler?.folio ?? '—' }}</td>
                  </tr>
                </ng-template>
                <ng-template #emptymessage><tr><td colspan="5"><div class="surf-empty"><p>Todas las piernas tienen pareja.</p></div></td></tr></ng-template>
              </p-table>
            </div>
          }
        </section>

        @if (d.meses_sin_banco.length) {
          <section class="tr-sec" aria-labelledby="tr-meses-t">
            <h4 id="tr-meses-t" class="fb-card-title">
              <button type="button" class="tr-toggle" [attr.aria-expanded]="abierta() === 'meses'" aria-controls="tr-meses" (click)="alternar('meses')">
                <i class="pi" [class.pi-chevron-right]="abierta() !== 'meses'" [class.pi-chevron-down]="abierta() === 'meses'" aria-hidden="true"></i>
                Cuentas que la Suite no ve este mes <span class="muted">· {{ d.meses_sin_banco.length }} · sus traspasos quedan con una pierna</span>
              </button>
            </h4>
            @if (abierta() === 'meses') {
              <div id="tr-meses" class="tr-meses">
                <ul class="tr-lista">
                  @for (m of d.meses_sin_banco; track m.cuenta) {
                    <li class="tr-item"><span class="tr-item-c">Cuenta {{ m.cuenta }}</span><span class="tr-item-m">sin estado de cuenta de {{ meses(m.meses) }}</span></li>
                  }
                </ul>
                <button type="button" class="p-button p-button-text p-button-sm" (click)="irAEstados.emit()">
                  <i class="pi pi-file-import" aria-hidden="true"></i> Subirlo en Estados de cuenta</button>
              </div>
            }
          </section>
        }
      }
    </app-load-state>

    <!-- El detalle de un traspaso, al lado (no en un modal): las dos piernas tal como las dio el banco -->
    <app-side-peek [open]="!!sel()" (openChange)="$event || sel.set(null)"
                   [title]="sel() ? sel()!.origen.etiqueta + ' → ' + sel()!.destino.etiqueta + ' · ' + dmLargo(sel()!.fecha) : 'Traspaso'"
                   [subtitle]="sel() ? ((sel()!.importe | currency:'MXN':'symbol-narrow':'1.2-2') + ' · ' + estado(sel()!).texto) : ''">
      @if (sel(); as t) {
        <h5 class="fb-pnl-title">Por qué la Suite sabe que es un traspaso</h5>
        @if (t.evidencias.length) {
          <ul class="tr-evlista">@for (e of t.evidencias; track e) { <li>{{ palabras[e] }}</li> }</ul>
        } @else {
          <p class="tr-nota muted">Sólo coinciden importe y día: por eso pide que una persona lo confirme.</p>
        }
        @for (p of [{ t: 'Sale de', x: t.origen }, { t: 'Entra a', x: t.destino }]; track p.t) {
          <h5 class="fb-pnl-title">{{ p.t }} la cuenta {{ p.x.etiqueta }}</h5>
          <dl class="tr-dl">
            <dt>Fecha</dt><dd class="mono">{{ dm(p.x.fecha ?? t.fecha) }}{{ p.x.hora ? ' · ' + p.x.hora : '' }}</dd>
            <dt>Texto del banco</dt><dd>{{ p.x.concepto || 'no lo trae' }}</dd>
            <dt>Referencia</dt><dd class="mono">{{ p.x.referencia || 'no la trae' }}</dd>
            <dt>Clave de rastreo</dt><dd class="mono">{{ p.x.rastreo || 'no la trae' }}</dd>
            <dt>Cuenta de la contraparte</dt><dd class="mono">{{ p.x.contraparte || 'no la trae' }}</dd>
            <dt>De dónde se leyó</dt><dd>{{ p.x.fuente === 'libro' ? 'el libro de Tesorería' : 'la descarga del banco' }}</dd>
          </dl>
        }
        <h5 class="fb-pnl-title">En Kepler</h5>
        <p class="tr-nota">{{ estado(t).texto }}@if (t.kepler?.dias_de_atraso != null) { · se tecleó {{ t.kepler!.dias_de_atraso }} días después }</p>
        @if (t.escritura?.nota) { <p class="tr-nota muted">{{ t.escritura!.nota }}</p> }
        @if (t.escritura?.con_soporte) {
          <button type="button" class="p-button p-button-outlined p-button-sm" (click)="pdf(t)" [disabled]="abriendo() === t.escritura!.id">
            <i class="pi pi-file-pdf" aria-hidden="true"></i> PDF de soporte</button>
        }
      }
    </app-side-peek>
  `,
  styles: [BANCOS_STYLES, `
    :host { display: block; container-type: inline-size; }
    .tr-head { margin-bottom: var(--sp-3); }
    .tr-q { margin: 0 0 var(--sp-1); font-size: var(--fs-sm); font-weight: 600; color: var(--text-muted); display: flex; align-items: center; gap: var(--sp-1); }
    .tr-primary { margin: 0; font-size: var(--fs-xl); font-weight: 700; color: var(--text-main); font-variant-numeric: tabular-nums; }
    .tr-sub { font-size: var(--fs-body); font-weight: 400; color: var(--text-muted); }
    .tr-secondary { margin: var(--sp-1) 0 0; font-size: var(--fs-sm); display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-1); }
    /* [CB.97.1] ⛔ --warn-fg como TEXTO da 2.15:1 sobre blanco — por debajo del piso AA de 4.5, y era
       lo menos legible de la pantalla justo en el renglón que avisa que la escritura está apagada.
       --warn-soft-fg da 7.09. Los -fg sueltos son para rellenos, iconos y bordes (los de abajo siguen
       bien); para texto van los -soft-fg. Medido el 2026-12-03 con la fórmula de WCAG. */
    .tr-apagada { color: var(--warn-soft-fg); }
    .tr-decidir { border: 1px solid var(--border-color); border-radius: var(--r-md); padding: var(--sp-3); margin-bottom: var(--sp-3); }
    .tr-lista { list-style: none; margin: var(--sp-2) 0 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-2); }
    .tr-item { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--sp-1) var(--sp-3); font-size: var(--fs-sm);
               border-left: 2px solid var(--warn-fg); padding-left: var(--sp-2); }
    /* El color no es el único portador: lo que pasa va escrito en el renglón. */
    .tr-item--bad { border-left-color: var(--bad-fg); }
    .tr-item-d { color: var(--text-muted); }
    .tr-item-c { font-weight: 600; color: var(--text-main); }
    .tr-item-i { font-variant-numeric: tabular-nums; }
    .tr-item-m { color: var(--text-muted); flex: 1 1 16rem; }
    .tr-item-a { display: inline-flex; gap: var(--sp-1); align-items: center; }
    .tr-nota { font-size: var(--fs-sm); margin: var(--sp-2) 0 0; }
    .tr-mal { color: var(--bad-fg); }
    .tr-sec { margin-top: var(--sp-4); }
    .tr-barra { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--sp-2); margin-bottom: var(--sp-2); }
    .tr-buscar { flex: 0 1 22rem; min-width: 0; }
    .tr-buscar input { width: 100%; }
    .tr-evid { font-size: var(--fs-sm); color: var(--text-muted); }
    .tr-estado { font-size: var(--fs-sm); }
    .tr-estado[data-tono="ok"] i { color: var(--ok-fg); }
    .tr-estado[data-tono="warn"] i { color: var(--warn-fg); }
    .tr-estado[data-tono="bad"] i { color: var(--bad-fg); }
    .tr-toggle { display: inline-flex; align-items: center; gap: var(--sp-2); background: none; border: 0; padding: 0; font: inherit; color: inherit; cursor: pointer; text-align: left; }
    .tr-toggle:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; border-radius: var(--r-sm); }
    .tr-meses { padding: var(--sp-2) 0; }
    .tr-evlista { margin: 0 0 var(--sp-3) var(--sp-4); padding: 0; font-size: var(--fs-sm); }
    .tr-dl { display: grid; grid-template-columns: minmax(8rem, auto) 1fr; gap: var(--sp-1) var(--sp-3); margin: 0 0 var(--sp-3); font-size: var(--fs-sm); }
    .tr-dl dt { color: var(--text-muted); }
    .tr-dl dd { margin: 0; word-break: break-word; }
    @media (pointer: coarse) {
      .tr-ver, .tr-pdf, .tr-toggle, .tr-item-a .p-button { min-height: var(--tap-min); }
    }
  `],
})
export class BancosTraspasosComponent {
  private readonly api = inject(TraspasosKeplerApi);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);

  /** El periodo de Bancos, `YYYY-MM`. */
  readonly periodo = input<string>('');
  /** «Subirlo en Estados de cuenta»: la página cambia de pestaña. */
  readonly irAEstados = output<void>();

  readonly data = signal<TraspasosKeplerDto | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly leidoEn = signal<Date | null>(null);
  readonly filtro = signal<FiltroTraspasos>('todos');
  readonly busqueda = signal('');
  readonly sel = signal<TraspasoConEscrituraDto | null>(null);
  readonly abierta = signal<'sueltas' | 'meses' | null>(null);
  /** Los que se están confirmando: el botón se apaga en el primer clic, no al volver la respuesta. */
  readonly confirmando = signal<ReadonlySet<string>>(new Set());
  readonly abriendo = signal<string | null>(null);
  readonly mensaje = signal<{ texto: string; mal: boolean } | null>(null);

  /**
   * `[CB-TR.5]` Llave propia, no la de gestionar Bancos (Edgar, 2026-12-05): confirmar escribe un documento
   * en Kepler, y eso no es lo mismo que reclasificar un movimiento de nuestros libros.
   */
  readonly puedeConfirmar = computed(() => this.auth.user()?.permissions?.[Permission.FINANCE_BANK_TRASPASO_CONFIRMAR] === true);
  readonly r = computed(() => { const d = this.data(); return d ? respuesta(d) : { enKepler: 0, total: 0, faltan: 0, importeFaltan: 0 }; });
  readonly decidir = computed(() => { const d = this.data(); return d ? paraDecidir(d) : { porConfirmar: [], otraCuenta: [] }; });
  readonly cifras = computed(() => { const d = this.data(); return d ? cifrasDeTraspasos(d) : []; });
  readonly linea = computed(() => { const d = this.data(); return d ? lineaDeEscritura(d) : ''; });
  readonly filas = computed(() => { const d = this.data(); return d ? filasDeTraspasos(d, this.filtro(), this.busqueda()) : []; });
  readonly opciones = computed(() => {
    const d = this.data();
    const n = (f: FiltroTraspasos) => (d ? filasDeTraspasos(d, f, '').length : 0);
    return [
      { label: 'Todos', value: 'todos', count: n('todos') },
      { label: 'Por escribir', value: 'por_escribir', count: n('por_escribir') },
      { label: 'Escritos por la Suite', value: 'escritos', count: n('escritos') },
      { label: 'Ya en Kepler', value: 'en_kepler', count: n('en_kepler') },
    ];
  });
  readonly palabras = EVIDENCIA_EN_PALABRAS;

  constructor() {
    effect(() => { if (/^\d{4}-\d{2}$/.test(this.periodo())) this.cargar(); });
  }

  cargar(): void {
    const p = this.periodo();
    if (!/^\d{4}-\d{2}$/.test(p)) return;
    const [a, m] = p.split('-').map(Number);
    const ultimo = new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
    const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());
    this.loading.set(true);
    this.error.set(null);
    this.api.leer(`${p}-01`, ultimo < hoy ? ultimo : hoy).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => { this.data.set(d); this.leidoEn.set(new Date()); this.loading.set(false); },
      error: () => { this.error.set('No se pudieron leer los traspasos del banco.'); this.loading.set(false); },
    });
  }

  confirmar(t: TraspasoConEscrituraDto): void {
    if (this.confirmando().has(t.clave)) return;
    this.confirmando.set(new Set([...this.confirmando(), t.clave]));
    this.mensaje.set(null);
    const listo = () => { const s = new Set(this.confirmando()); s.delete(t.clave); this.confirmando.set(s); };
    this.api.confirmar({ clave: t.clave, fecha: t.fecha }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        listo();
        this.mensaje.set(r.ok
          ? { texto: `Confirmado ${t.origen.etiqueta} → ${t.destino.etiqueta} del ${this.dm(t.fecha)}: lo escribe la siguiente pasada.`, mal: false }
          : { texto: r.motivo, mal: true });
        this.cargar();
      },
      error: () => { listo(); this.mensaje.set({ texto: 'No se pudo confirmar: vuelve a intentarlo.', mal: true }); },
    });
  }

  pdf(t: TraspasoConEscrituraDto): void {
    const id = t.escritura?.id;
    if (!id || this.abriendo()) return;
    this.abriendo.set(id);
    this.api.soporte(id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (blob) => {
        this.abriendo.set(null);
        const url = URL.createObjectURL(blob);
        const w = window.open(url, '_blank', 'noopener');
        if (!w) this.mensaje.set({ texto: 'El navegador bloqueó la ventana del PDF: permite ventanas emergentes para la Suite.', mal: true });
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      },
      error: () => { this.abriendo.set(null); this.mensaje.set({ texto: 'No se pudo generar el PDF de soporte.', mal: true }); },
    });
  }

  drill(k: string): void {
    if (k === 'sueltas') { this.abierta.set('sueltas'); return; }
    if (k === 'escritos' || k === 'en_kepler' || k === 'por_escribir') this.filtro.set(k);
  }
  alternar(s: 'sueltas' | 'meses'): void { this.abierta.set(this.abierta() === s ? null : s); }
  estado(t: TraspasoConEscrituraDto) { return estadoEnPalabras(t); }
  evidencia(t: TraspasoConEscrituraDto): string { return evidenciaCorta(t); }
  confirmable(t: TraspasoConEscrituraDto): boolean { return confirmable(t); }
  meses(ms: string[]): string { return ms.map(mesEnPalabras).join(', '); }
  dm(v: string | null | undefined): string { return v ? dmShort(v) : '—'; }
  dmLargo(v: string): string { return dmy(v); }
}
