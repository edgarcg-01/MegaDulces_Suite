import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { ToastModule } from 'primeng/toast';
import { MessageService } from 'primeng/api';
import {
  NOMBRE_TIPO_CONTRATO_CARGO, TEXTO_MOTIVO_CARGO_AUTOMATICO, importeDelPeriodo, periodoDe, proximoCargo,
  type CargoSinContrato, type CargosSinContratoResponse, type ContratoCargo, type ContratosCargoResponse, type PaymentOriginAccount,
} from '@megadulces/contracts';
import { fechaCortaMx } from '@megadulces/contracts/finance/cfdi-factura';
import { filtrarPorBusqueda } from '@megadulces/ui-web';
import { Permission } from '../../../core/constants/permissions';
import { PermissionsService } from '../../../core/services/permissions.service';
import { todayMx } from '../../../core/utils/mx-date';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { MetricStripComponent, MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { SegmentedComponent, SegOption } from '../../../shared/components/segmented/segmented.component';
import { SidePeekComponent } from '../../../shared/components/side-peek/side-peek.component';
import { ContextHelpComponent } from '../../../shared/context-help/context-help.component';
import { money } from '../../../shared/util/money.util';
import { ContratosCargoService } from '../contratos-cargo.service';
import { borradorNuevo, pideDocumento, type BorradorContrato } from '../contratos-cargo-vista';
import { ContratoCargoDetalleComponent, type ContratoEscrito } from '../components/contrato-cargo-detalle.component';
import { PagosTabsComponent } from '../pagos-tabs.component';

type Vista = 'por' | 'vig' | 'sin' | 'cerrados';
type Rango = 'mes' | 'anterior' | 'anio';
const VISTAS: readonly Vista[] = ['por', 'vig', 'sin', 'cerrados'];
/** La API topa la lista en 1,000 (`SIN_CONTRATO_TOPE`); el total y el importe son de TODO el rango aunque se tope. */
const SIN_CONTRATO_LIMITE = 1000;

interface FilaContrato {
  c: ContratoCargo;
  /** Lo que cobra en el periodo de su próximo cargo (o este mes). */
  alMes: { importe: number; estimado: boolean; sin_dato: number };
  proximo: string | null;
  evidencia: string;
}

/**
 * `[PGP.214]` — **Contratos de cargos del banco** (anexo CR §3.8, DCR1/DCR2/DCR5/DCR11).
 *
 * Lo que el banco cobra solo (domiciliaciones, créditos, seguros, comisiones) entra al Calendario cuando Tesorería confirma
 * su contrato. La pregunta de la pantalla: ¿qué cargos del banco faltan por sustentar con un contrato confirmado? Primero el
 * faltante del mes, luego las propuestas con más dinero al mes. La API es `[PGP.213]`; las reglas, `@megadulces/contracts`.
 */
@Component({
  selector: 'app-finanzas-contratos-cargo',
  standalone: true,
  imports: [
    ButtonModule, TableModule, TagModule, ToastModule, LoadStateComponent, MetricStripComponent, FreshnessPillComponent, SegmentedComponent,
    SidePeekComponent, ContextHelpComponent, PagosTabsComponent, ContratoCargoDetalleComponent,
  ],
  providers: [MessageService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-toast />
    <app-pagos-tabs />
    <div class="surf-page cc-page">
      <header class="surf-page-head">
        <div class="surf-page-head-text">
          <h1 class="surf-page-title">Contratos de cargos del banco <app-context-help topic="contratos-de-cargo" /></h1>
          <p class="surf-page-sub">Lo que el banco cobra solo —arrendamientos, créditos, seguros, comisiones— entra al Calendario de pagos cuando Tesorería confirma su contrato.</p>
        </div>
        <div class="cc-head-der">
          <app-freshness-pill measures="fetch" [since]="leidoEn()" />
          <button pButton type="button" class="p-button-sm p-button-text" [disabled]="cargando()" (click)="cargar()" aria-label="Volver a leer">
            <span class="p-button-icon pi pi-refresh" aria-hidden="true"></span>
          </button>
          @if (puedeGestionar()) {
            <button pButton type="button" class="p-button-sm p-button-outlined" (click)="abrirAlta(null)">
              <span class="p-button-icon pi pi-plus" aria-hidden="true"></span><span class="p-button-label">Dar de alta</span>
            </button>
          }
        </div>
      </header>

      <app-load-state [loading]="cargando() && !datos()" [error]="error()" [isEmpty]="false" (retry)="cargar()">
        @if (datos(); as d) {
          <p class="cc-titular">{{ titular() }}</p>
          <app-metric-strip [items]="kpis()" mode="strip" density="compact" ariaLabel="Contratos de cargos del banco" [selected]="vista()" (drill)="cambiarVista($event)" />

          <section class="cc-barra" aria-label="Vista y búsqueda">
            <app-segmented [options]="vistaOpts()" [value]="vista()" (valueChange)="cambiarVista($event)" ariaLabel="Qué contratos ver" />
            @if (vista() === 'sin') {
              <app-segmented [options]="rangoOpts" [value]="rango()" (valueChange)="cambiarRango($event)" ariaLabel="Qué periodo" />
            }
            <label class="cc-buscar">
              <span class="sr-only">Buscar por acreedor, cuenta, concepto o importe</span>
              <input type="search" [value]="q()" (input)="q.set($any($event.target).value)" placeholder="Acreedor, cuenta, concepto o importe"
                     autocomplete="off" spellcheck="false" enterkeyhint="search" />
            </label>
          </section>

          @if (vista() !== 'sin') {
            <div class="cc-tabla dt-scope">
              <p-table [value]="filasContrato()" size="small" dataKey="c.id"
                       class="surf-table surf-table--plain surf-table--sticky surf-table--frozen-first dt-stack">
                <ng-template #header>
                  <tr>
                    <th scope="col">Acreedor</th>
                    <th scope="col">Qué es</th>
                    <th scope="col">Cuenta</th>
                    <th scope="col">Días</th>
                    <th scope="col" class="comm-num">Al mes</th>
                    <th scope="col">{{ vista() === 'por' ? 'Le falta' : vista() === 'vig' ? 'Próximo cargo' : 'Cómo cerró' }}</th>
                    <th scope="col"><span class="sr-only">Abrir</span></th>
                  </tr>
                </ng-template>
                <ng-template #body let-f>
                  <tr class="cc-fila" tabindex="0" (click)="abrir(f.c)" (keydown.enter)="abrir(f.c)" [attr.aria-label]="'Abrir el contrato de ' + f.c.acreedor">
                    <td role="cell" data-label="Acreedor">
                      <div class="cc-acreedor">
                        <span class="cc-nombre">{{ f.c.acreedor }}</span>
                        <span class="cc-meta">{{ f.evidencia }}</span>
                      </div>
                    </td>
                    <td role="cell" data-label="Qué es">
                      @if (f.c.tipo === 'por_clasificar') { <p-tag value="Por clasificar" severity="warn" /> } @else { {{ nombreTipo(f.c) }} }
                    </td>
                    <td role="cell" data-label="Cuenta"><span class="cc-nowrap">{{ f.c.cuenta.banco }} {{ f.c.cuenta.etiqueta }}</span></td>
                    <td role="cell" data-label="Días"><span class="cc-mono cc-nowrap">{{ dias(f.c) }}</span></td>
                    <td class="comm-num" role="cell" data-label="Al mes">
                      <span class="cc-mono cc-nowrap">{{ f.alMes.estimado ? '≈ ' : '' }}{{ dinero(f.alMes.importe) }}</span>
                      @if (f.alMes.estimado || f.alMes.sin_dato) { <span class="cc-meta cc-bloque">{{ f.alMes.sin_dato ? f.alMes.sin_dato + ' sin importe' : 'estimado' }}</span> }
                    </td>
                    <td role="cell" [attr.data-label]="vista() === 'por' ? 'Le falta' : vista() === 'vig' ? 'Próximo cargo' : 'Cómo cerró'">
                      @if (vista() === 'por') {
                        @if (f.c.faltan_para_confirmar.length) {
                          <span class="cc-faltan">{{ faltaCorto(f.c) }}</span>
                        } @else {
                          <span class="cc-listo">Lista para confirmar</span>
                        }
                      } @else if (vista() === 'vig') {
                        <span class="cc-mono cc-nowrap">{{ f.proximo ? fecha(f.proximo) : '—' }}</span>
                        @if (!f.c.documento && pideDoc(f.c)) { <span class="cc-meta cc-bloque">sin PDF</span> }
                      } @else {
                        <p-tag [value]="f.c.estado === 'terminado' ? 'Terminado' : 'Rechazado'" severity="secondary" />
                        <span class="cc-meta cc-bloque">{{ (f.c.terminado ?? f.c.rechazado)?.motivo }}</span>
                      }
                    </td>
                    <td role="cell" class="cc-accion">
                      @if (f.c.documento) {
                        <i class="pi pi-file-pdf cc-pdf" role="img" aria-label="Tiene el PDF del contrato"></i>
                      }
                      <button pButton type="button" class="p-button-sm p-button-text" (click)="abrir(f.c); $event.stopPropagation()">
                        {{ vista() === 'por' && puedeGestionar() ? 'Revisar' : 'Ver' }}
                      </button>
                    </td>
                  </tr>
                </ng-template>
                <ng-template #emptymessage>
                  <tr><td colspan="7" class="cc-vacio">
                    {{ vacio() }}
                    @if (vista() === 'por' && !q().trim() && puedeGestionar()) {
                      <button pButton type="button" class="p-button-sm p-button-text" [disabled]="proponiendo()" (click)="proponer()">Buscar propuestas ahora</button>
                    }
                  </td></tr>
                </ng-template>
              </p-table>
            </div>
          } @else {
            <app-load-state [loading]="cargandoSin() && !sin()" [error]="errorSin()" [isEmpty]="false" (retry)="cargarSin()">
              @if (sin(); as s) {
                @if (s.has_more) {
                  <p class="cc-tope" role="status">Se muestran {{ s.cargos.length }} de {{ s.total }} cargos (los más nuevos). Acota el periodo para ver el resto.</p>
                }
                <div class="cc-tabla dt-scope">
                  <p-table [value]="filasSin()" size="small" dataKey="movimiento_id"
                           class="surf-table surf-table--plain surf-table--sticky surf-table--frozen-first dt-stack">
                    <ng-template #header>
                      <tr>
                        <th scope="col">Fecha</th>
                        <th scope="col">Cuenta</th>
                        <th scope="col">Concepto del banco</th>
                        <th scope="col" class="comm-num">Importe con impuestos</th>
                        <th scope="col">Por qué no tiene contrato</th>
                        <th scope="col"><span class="sr-only">Acción</span></th>
                      </tr>
                    </ng-template>
                    <ng-template #body let-m>
                      <tr>
                        <td role="cell" data-label="Fecha"><span class="cc-mono cc-nowrap">{{ fecha(m.fecha) }}</span></td>
                        <td role="cell" data-label="Cuenta"><span class="cc-nowrap">{{ m.cuenta.banco }} {{ m.cuenta.etiqueta }}</span></td>
                        <td role="cell" data-label="Concepto del banco"><span class="cc-concepto">{{ m.concepto || m.cabeza || '—' }}</span></td>
                        <td class="comm-num" role="cell" data-label="Importe con impuestos"><span class="cc-mono cc-nowrap">{{ dinero(m.importe) }}</span></td>
                        <td role="cell" data-label="Por qué no tiene contrato"><span class="cc-motivo">{{ motivo(m) }}</span></td>
                        <td role="cell" class="cc-accion">
                          @if (contratoDe(m); as c) {
                            <button pButton type="button" class="p-button-sm p-button-text" (click)="abrir(c)">{{ c.estado === 'propuesto' ? 'Ver la propuesta' : 'Ver el contrato' }}</button>
                          } @else if (puedeGestionar()) {
                            <button pButton type="button" class="p-button-sm p-button-text" (click)="abrirAlta(m)">Dar de alta su contrato</button>
                          }
                        </td>
                      </tr>
                    </ng-template>
                    <ng-template #emptymessage>
                      <tr><td colspan="6" class="cc-vacio">{{ q().trim() && s.cargos.length ? 'Ningún cargo coincide con la búsqueda.' : 'Ningún cargo del banco sin contrato en el periodo.' }}</td></tr>
                    </ng-template>
                  </p-table>
                </div>
              }
            </app-load-state>
          }

          <footer class="cc-notas">
            <p>Las propuestas se arman solas con cada carga del banco: la misma cuenta, el mismo concepto y el mismo importe en tres
              meses o más. Nada entra al Calendario sin que Tesorería confirme el contrato; al confirmarlo, el cargo de este mes y el del
              siguiente quedan programados sin firma —la firma es la del contrato—.
              @if (puedeGestionar() && vista() === 'por' && d.contratos.length) {
                <button pButton type="button" class="p-button-sm p-button-text cc-proponer" [disabled]="proponiendo()" (click)="proponer()">Buscar propuestas ahora</button>
              }
            </p>
          </footer>
        }
      </app-load-state>
    </div>

    <app-side-peek [open]="abierto()" (openChange)="$event || cerrar()" [title]="tituloPeek()" [subtitle]="subtituloPeek()" [width]="600"
                   [sucio]="sucio()" textoDescartar="Se pierde lo que corregiste en el contrato y no se guardó.">
      @if (abierto()) {
        <app-contrato-cargo-detalle [contrato]="abiertoContrato()" [prellenado]="prellenado()" [puedeGestionar]="puedeGestionar()"
                                    [cuentas]="cuentas()" [hoy]="hoy" (escrito)="alEscribir($event)" (sucioCambio)="sucio.set($event)" />
      }
    </app-side-peek>
  `,
  styles: [`
    :host { display: block; }
    .cc-page { container-type: inline-size; }
    .cc-head-der { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2); }
    .cc-titular { margin: 0 0 var(--sp-2); font-size: var(--fs-body); font-weight: var(--fw-bold); color: var(--c-text-1); line-height: 1.3; }
    .cc-barra { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2); margin: var(--sp-3) 0; }
    .cc-buscar { margin-left: auto; }
    .cc-buscar input { height: 2.25rem; width: 18rem; max-width: 100%; border: 1px solid var(--c-divider); border-radius: var(--r-md);
      padding: 0 var(--sp-3); font: inherit; font-size: var(--fs-sm); background: var(--c-surface-1); color: var(--c-text-1); }
    .cc-buscar input:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
    .cc-tabla { background: var(--c-surface-1); border: 1px solid var(--c-divider); border-radius: var(--r-lg); overflow-x: auto; }
    .cc-fila { cursor: pointer; }
    .cc-fila:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
    .cc-acreedor { display: flex; flex-direction: column; min-width: 0; max-width: 26rem; }
    .cc-nombre { font-weight: var(--fw-bold); color: var(--c-text-1); overflow-wrap: anywhere; }
    .cc-meta { font-size: var(--fs-xs); color: var(--c-text-3); }
    .cc-bloque { display: block; }
    .cc-mono { font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
    .cc-nowrap { white-space: nowrap; }
    .cc-faltan { font-size: var(--fs-sm); color: var(--warn-soft-fg); }
    .cc-listo { font-size: var(--fs-sm); color: var(--ok-soft-fg); }
    .cc-concepto { display: block; max-width: 30rem; font-size: var(--fs-sm); color: var(--c-text-1); overflow-wrap: anywhere; }
    .cc-motivo { font-size: var(--fs-sm); color: var(--c-text-2); }
    .cc-accion { text-align: right; white-space: nowrap; }
    .cc-pdf { color: var(--c-text-2); margin-right: var(--sp-1); }
    .cc-vacio { text-align: center; padding: var(--sp-6); color: var(--c-text-2); }
    .cc-tope { margin: 0 0 var(--sp-2); font-size: var(--fs-sm); color: var(--warn-soft-fg); }
    .cc-notas { margin-top: var(--sp-4); font-size: var(--fs-xs); color: var(--c-text-2); line-height: 1.5; }
    .cc-notas p { margin: 0; max-width: 60rem; }
    .cc-proponer { margin-left: var(--sp-1); }
    @media (pointer: coarse) {
      .cc-buscar input { min-height: 44px; }
      .cc-head-der button, .cc-accion button, .cc-vacio button, .cc-proponer { min-height: 44px; min-width: 44px; }
    }
    @container (max-width: 48rem) {
      .cc-buscar { margin-left: 0; flex: 1 1 100%; }
      .cc-buscar input { width: 100%; }
      .cc-acreedor, .cc-concepto { max-width: none; }
    }
  `],
})
export class FinanzasContratosCargoComponent {
  private readonly api = inject(ContratosCargoService);
  private readonly perms = inject(PermissionsService);
  private readonly toast = inject(MessageService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute);

  readonly hoy = todayMx();
  readonly datos = signal<ContratosCargoResponse | null>(null);
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  readonly leidoEn = signal<string | null>(null);
  readonly sin = signal<CargosSinContratoResponse | null>(null);
  readonly cargandoSin = signal(false);
  readonly errorSin = signal<string | null>(null);
  readonly cuentas = signal<PaymentOriginAccount[]>([]);
  readonly vista = signal<Vista>('por');
  readonly rango = signal<Rango>('mes');
  readonly q = signal('');
  readonly proponiendo = signal(false);
  /** Qué está abierto en el cajón: el id de un contrato, o el alta (con o sin prellenado). */
  readonly abiertoId = signal<string | null>(null);
  readonly alta = signal(false);
  readonly prellenado = signal<BorradorContrato | null>(null);
  readonly sucio = signal(false);

  readonly puedeGestionar = computed(() => this.perms.has(Permission.FINANCE_CHARGE_CONTRACTS_GESTIONAR));
  readonly rangoOpts: SegOption[] = [
    { label: 'Este mes', value: 'mes' }, { label: 'Mes anterior', value: 'anterior' }, { label: '12 meses', value: 'anio' },
  ];

  readonly abierto = computed(() => this.alta() || !!this.abiertoContrato());
  readonly abiertoContrato = computed(() => {
    const id = this.abiertoId();
    return id ? this.datos()?.contratos.find((c) => c.id === id) ?? null : null;
  });

  private readonly filasTodas = computed<FilaContrato[]>(() => (this.datos()?.contratos ?? []).map((c) => {
    const proximo = proximoCargo(c, this.hoy);
    return { c, proximo, alMes: importeDelPeriodo(c, periodoDe(proximo ?? this.hoy)), evidencia: this.resumenEvidencia(c) };
  }));
  private readonly porVista = computed(() => {
    const todas = this.filasTodas();
    return {
      // Las propuestas con más dinero al mes primero: la arrendadora y los créditos antes que una cuota de $50.
      por: todas.filter((f) => f.c.estado === 'propuesto').sort((a, b) => b.alMes.importe - a.alMes.importe),
      vig: todas.filter((f) => f.c.estado === 'confirmado').sort((a, b) => (a.proximo ?? '9999').localeCompare(b.proximo ?? '9999')),
      cerrados: todas.filter((f) => f.c.estado === 'terminado' || f.c.estado === 'cancelado')
        .sort((a, b) => ((b.c.terminado ?? b.c.rechazado)?.el ?? '').localeCompare((a.c.terminado ?? a.c.rechazado)?.el ?? '')),
    };
  });
  readonly filasContrato = computed(() => {
    const v = this.vista();
    const lista = v === 'sin' ? [] : this.porVista()[v];
    return filtrarPorBusqueda(lista, this.q(), (f) => [
      f.c.acreedor, NOMBRE_TIPO_CONTRATO_CARGO[f.c.tipo], f.c.cuenta.banco, f.c.cuenta.etiqueta, f.c.referencia, f.c.kepler_acreedor,
      ...f.c.renglones.map((r) => r.descripcion), money(f.alMes.importe), f.alMes.importe,
    ]);
  });
  readonly filasSin = computed(() => filtrarPorBusqueda(this.sin()?.cargos ?? [], this.q(), (m) => [
    m.concepto, m.cabeza, m.cuenta.banco, m.cuenta.etiqueta, money(m.importe), m.importe, m.fecha, TEXTO_MOTIVO_CARGO_AUTOMATICO[m.motivo],
  ]));

  readonly vigenteAlMes = computed(() => this.porVista().vig.reduce((s, f) => s + f.alMes.importe, 0));
  readonly propuestoAlMes = computed(() => this.porVista().por.reduce((s, f) => s + f.alMes.importe, 0));

  readonly titular = computed(() => {
    const d = this.datos();
    if (!d) return '';
    const s = this.sin();
    const por = this.porVista().por.length;
    const partes: string[] = [];
    if (s && this.rango() === 'mes') {
      partes.push(s.total ? `Este mes el banco cobró ${money(s.importe_total)} en ${s.total} ${s.total === 1 ? 'cargo' : 'cargos'} sin contrato confirmado.` : 'Este mes ningún cargo del banco quedó sin contrato.');
    } else if (this.errorSin()) {
      partes.push('No se pudo leer lo que el banco cobró sin contrato.');
    }
    partes.push(por ? `${por} ${por === 1 ? 'propuesta espera' : 'propuestas esperan'} a Tesorería.` : 'Ninguna propuesta espera a Tesorería.');
    return partes.join(' ');
  });

  readonly kpis = computed<MetricStripItem[]>(() => {
    const s = this.sin();
    const nombreRango = this.rango() === 'mes' ? 'este mes' : this.rango() === 'anterior' ? 'el mes anterior' : 'en 12 meses';
    const sinItem: MetricStripItem = s
      ? { label: `sin contrato ${nombreRango}`, value: s.importe_total, format: 'currency2', sub: `${s.total} ${s.total === 1 ? 'cargo' : 'cargos'}`, tone: s.total ? 'bad' : 'ok', drill: 'sin', drillLabel: 'Ver los cargos sin contrato' }
      : { label: `sin contrato ${nombreRango}`, value: '—', format: 'text', state: 'no_medido', stateNote: this.errorSin() ?? 'leyendo…', drill: 'sin' };
    const por = this.porVista().por.length;
    const vig = this.porVista().vig.length;
    return [
      sinItem,
      { label: 'por confirmar', value: por, format: 'number', sub: por ? `≈ ${money(this.propuestoAlMes())} al mes` : undefined, tone: por ? 'warn' : 'muted', drill: 'por', drillLabel: 'Ver las propuestas por confirmar' },
      { label: 'vigentes', value: vig, format: 'number', sub: `${money(this.vigenteAlMes())} al mes en el Calendario`, tone: vig ? 'ok' : 'muted', drill: 'vig', drillLabel: 'Ver los contratos vigentes' },
    ];
  });

  readonly vistaOpts = computed<SegOption[]>(() => {
    const p = this.porVista();
    return [
      { label: 'Por confirmar', value: 'por', count: p.por.length },
      { label: 'Vigentes', value: 'vig', count: p.vig.length },
      { label: 'Sin contrato', value: 'sin', count: this.sin()?.total },
      { label: 'Cerrados', value: 'cerrados', count: p.cerrados.length },
    ];
  });

  readonly vacio = computed(() => {
    const v = this.vista();
    if (this.q().trim() && v !== 'sin' && this.porVista()[v].length) return 'Ningún contrato coincide con la búsqueda.';
    if (v === 'por') return this.datos()?.contratos.length ? 'Ninguna propuesta espera a Tesorería.' : 'Todavía no hay propuestas: se arman solas con la siguiente carga del banco.';
    if (v === 'vig') return 'Ningún contrato confirmado todavía: sus cargos no están en el Calendario.';
    return 'Ningún contrato terminado ni rechazado.';
  });

  readonly tituloPeek = computed(() => (this.alta() ? 'Contrato nuevo' : this.abiertoContrato()?.acreedor ?? ''));
  readonly subtituloPeek = computed(() => {
    const c = this.abiertoContrato();
    if (!c) return this.alta() ? 'Uno que el sistema no ve: una línea de crédito, un contrato nuevo' : '';
    return [`${c.cuenta.banco} ${c.cuenta.etiqueta}`, this.dias(c), c.estado === 'propuesto' ? 'propuesta' : c.estado === 'confirmado' ? 'vigente' : c.estado].join(' · ');
  });

  constructor() {
    const qp = this.route.snapshot.queryParamMap;
    const v = qp.get('vista') as Vista | null;
    if (v && VISTAS.includes(v)) this.vista.set(v);
    const abrir = qp.get('contrato');
    if (abrir) this.abiertoId.set(abrir);
    this.cargar();
  }

  cargar(): void {
    this.cargando.set(true);
    this.error.set(null);
    this.api.listar().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => { this.datos.set(d); this.leidoEn.set(new Date().toISOString()); this.cargando.set(false); },
      error: (e: HttpErrorResponse) => { this.error.set(this.mensaje(e, 'No se pudieron leer los contratos.')); this.cargando.set(false); },
    });
    this.cargarSin();
  }

  cargarSin(): void {
    const [desde, hasta] = this.periodo();
    this.cargandoSin.set(true);
    this.errorSin.set(null);
    this.api.sinContrato({ desde, hasta, limit: SIN_CONTRATO_LIMITE }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (s) => { this.sin.set(s); this.cargandoSin.set(false); },
      error: (e: HttpErrorResponse) => { this.sin.set(null); this.errorSin.set(this.mensaje(e, 'No se pudieron leer los cargos sin contrato.')); this.cargandoSin.set(false); },
    });
  }

  /** El rango de «sin contrato», en días de México. */
  periodo(): [string, string] {
    const h = this.hoy;
    if (this.rango() === 'mes') return [`${h.slice(0, 8)}01`, h];
    const [a, m] = h.split('-').map(Number);
    if (this.rango() === 'anterior') {
      const pa = m === 1 ? a - 1 : a, pm = m === 1 ? 12 : m - 1;
      const ultimo = new Date(Date.UTC(pa, pm, 0)).getUTCDate();
      return [`${pa}-${String(pm).padStart(2, '0')}-01`, `${pa}-${String(pm).padStart(2, '0')}-${ultimo}`];
    }
    return [`${a - 1}-${String(m).padStart(2, '0')}-01`, h];
  }

  cambiarVista(v: string): void {
    if (!VISTAS.includes(v as Vista)) return;
    this.vista.set(v as Vista);
  }
  cambiarRango(r: string): void {
    if (r !== 'mes' && r !== 'anterior' && r !== 'anio') return;
    this.rango.set(r);
    this.sin.set(null);
    this.cargarSin();
  }

  abrir(c: ContratoCargo): void {
    this.alta.set(false);
    this.prellenado.set(null);
    this.abiertoId.set(c.id);
  }
  abrirAlta(m: CargoSinContrato | null): void {
    this.abiertoId.set(null);
    this.prellenado.set(m ? borradorNuevo({ cuenta_id: m.cuenta.id, fecha: m.fecha, importe: m.importe, cabeza: m.cabeza, concepto: m.concepto }) : borradorNuevo());
    this.alta.set(true);
    if (!this.cuentas().length) {
      this.api.cuentas().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (c) => this.cuentas.set(c),
        error: (e: HttpErrorResponse) => this.toast.add({ severity: 'error', summary: 'No se pudieron leer las cuentas', detail: this.mensaje(e, 'Vuelve a abrir el alta.'), life: 8000 }),
      });
    }
  }
  cerrar(): void {
    this.abiertoId.set(null);
    this.alta.set(false);
    this.prellenado.set(null);
    this.sucio.set(false);
  }

  alEscribir(e: ContratoEscrito): void {
    this.toast.add({ severity: e.tono, summary: e.resumen, detail: e.detalle, life: e.tono === 'success' ? 5000 : 12000 });
    if (e.tono === 'error' && !e.contrato) {
      // «Se guardó lo corregido, pero no se confirmó» sí cambió la base: se vuelve a leer igual.
      if (/se guardó/i.test(e.resumen)) this.cargar();
      return;
    }
    if (e.contrato) {
      // El alta abre el contrato recién nacido (para subirle el PDF y confirmarlo); lo demás se queda en el mismo.
      this.alta.set(false);
      this.prellenado.set(null);
      this.abiertoId.set(e.contrato.id);
    }
    // «Sucio» lo dice el detalle (`sucioCambio`), no la página: al subir el PDF lo tecleado sigue sin guardar.
    this.cargar();
  }

  proponer(): void {
    if (this.proponiendo()) return;
    this.proponiendo.set(true);
    this.api.proponer().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.proponiendo.set(false);
        this.toast.add({
          severity: 'success', life: 8000,
          summary: r.contratos ? `${r.contratos} ${r.contratos === 1 ? 'propuesta nueva' : 'propuestas nuevas'}` : 'Ninguna propuesta nueva',
          detail: `El banco tiene ${r.series} cargos que se repiten; ${r.ya_citadas} ya tenían contrato o propuesta.`,
        });
        this.cargar();
      },
      error: (e: HttpErrorResponse) => {
        this.proponiendo.set(false);
        this.toast.add({ severity: 'error', summary: 'No se buscaron propuestas', detail: this.mensaje(e, 'Inténtalo otra vez.'), life: 10000 });
      },
    });
  }

  /** El contrato al que se refiere un cargo sin contrato (su propuesta, o el contrato cuyo importe o vigencia no casó). */
  contratoDe(m: CargoSinContrato): ContratoCargo | null {
    return m.contrato_id ? this.datos()?.contratos.find((c) => c.id === m.contrato_id) ?? null : null;
  }
  motivo(m: CargoSinContrato): string { return TEXTO_MOTIVO_CARGO_AUTOMATICO[m.motivo] ?? m.motivo; }
  faltaCorto(c: ContratoCargo): string {
    const f = c.faltan_para_confirmar;
    const corto = f.map((t) => (/qué es/.test(t) ? 'qué es' : /PDF/.test(t) ? 'el PDF' : /acreedor/.test(t) ? 'el acreedor' : /importe/.test(t) ? 'importe' : /tabla/.test(t) ? 'la tabla' : 'revisar'));
    return [...new Set(corto)].join(' · ');
  }
  pideDoc(c: ContratoCargo): boolean { return pideDocumento(c.tipo); }
  resumenEvidencia(c: ContratoCargo): string {
    if (!c.evidencia.length) return c.origen === 'manual' ? 'Dado de alta a mano' : 'Sin evidencia del banco';
    const cargos = c.evidencia.reduce((s, e) => s + e.cargos, 0);
    const primero = c.evidencia.map((e) => e.primero).sort()[0];
    const ultimo = c.evidencia.map((e) => e.ultimo).sort().reverse()[0];
    return `${cargos} cargos del ${this.fecha(primero)} al ${this.fecha(ultimo)}`;
  }
  nombreTipo(c: ContratoCargo): string { return NOMBRE_TIPO_CONTRATO_CARGO[c.tipo]; }
  dias(c: ContratoCargo): string { return c.dia_desde === c.dia_hasta ? `día ${c.dia_desde}` : `días ${c.dia_desde}–${c.dia_hasta}`; }
  dinero(v: number): string { return money(v); }
  fecha(ymd: string): string {
    if (!ymd) return '—';
    return ymd.slice(0, 4) === this.hoy.slice(0, 4) ? fechaCortaMx(ymd) : `${fechaCortaMx(ymd)}-${ymd.slice(2, 4)}`;
  }
  private mensaje(e: HttpErrorResponse, porDefecto: string): string {
    const m = e?.error?.message;
    return Array.isArray(m) ? m.join(' · ') : (typeof m === 'string' && m ? m : porDefecto);
  }
}
