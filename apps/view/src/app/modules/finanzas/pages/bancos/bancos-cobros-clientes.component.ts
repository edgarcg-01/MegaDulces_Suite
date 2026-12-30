import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, effect, inject, input, signal, viewChild } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { TableModule } from 'primeng/table';
import { InputTextModule } from 'primeng/inputtext';
import { IconFieldModule } from 'primeng/iconfield';
import { InputIconModule } from 'primeng/inputicon';
import { ButtonModule } from 'primeng/button';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { ConfirmationService } from 'primeng/api';
import type { CobroClienteDto, CobroEscritoPorSuiteDto, CobroSinTimbreDto, CobrosClientesDto } from '@megadulces/contracts';

import { AuthService } from '../../../../core/services/auth.service';
import { Permission } from '../../../../core/constants/permissions';
import { LoadStateComponent } from '../../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../../shared/components/freshness-pill/freshness-pill.component';
import { MetricStripComponent } from '../../../../shared/components/metric-strip/metric-strip.component';
import { SidePeekComponent } from '../../../../shared/components/side-peek/side-peek.component';
import { SegmentedComponent } from '../../../../shared/components/segmented/segmented.component';
import { ContextHelpComponent } from '../../../../shared/context-help/context-help.component';
import { CobrosClientesApi } from '../../cobros-clientes.service';
import { CarteraEscritasSuiteComponent } from '../../components/cartera-escritas-suite.component';
import { DIAS_DEL_CONTROL } from '../../components/cartera-escritas-suite';
import { MarcaKeplerComponent } from '../../../../shared/components/marca-kepler/marca-kepler.component';
import { rangoDelPeriodo } from './bancos-terminal';
import {
  MOTIVO, SIN_TIMBRE_QUE_HACER, alcanceEnPalabras, bloqueoEnPalabras, cifras, clienteEnPalabras, confirmacionEnPalabras, conResultado, errorDeRegistro,
  diaCorto, filas, formaDePago, noCoinciden, porEnPalabras, quienEnKepler,
  respuesta, resultadoEnPalabras, sinReferenciaEnPalabras, sinTimbreEnPalabras, sinTimbreFueraDelControl, sucursal, testigoEnPalabras, vistaPorDefecto, type VistaCobros,
} from './bancos-cobros-clientes';
import { dmy } from './bancos-shared';
import { BANCOS_STYLES } from './bancos.styles';

/**
 * `[CAU.1.4]` Bancos › Contra Kepler › **Cobros de clientes**: ¿qué depósitos de clientes podría registrar la Suite
 * sola, y lo registró igual la persona en Kepler?
 *
 * Ficha: FASE_CC_COMPROBANTES_COBRANZA.md «CC.38 · La pantalla» y FASE_CAU_COBRANZA_AUTOMATICA.md R1. En R1 es tipo
 * `lista` (la semana EN SOMBRA, CAU.1.5): arriba la lectura y lo que Kepler registró distinto; luego los listos y los
 * que van a mano. `[CAU.1.3]` En el panel de un depósito listo que Kepler no tiene, un solo botón, «Registrar en
 * Kepler», si la sucursal está activa y la persona tiene la llave; si no, una línea dice por qué no. `[CAU.1.6]` Arriba de
 * todo, lo que la Suite registró y Kepler no timbró en 48 h: un cobro sin CFDI que hay que cancelar en Kepler.
 */
@Component({
  selector: 'bancos-cobros-clientes',
  standalone: true,
  imports: [CurrencyPipe, RouterLink, FormsModule, TableModule, InputTextModule, IconFieldModule, InputIconModule, ButtonModule, ConfirmDialogModule, LoadStateComponent,
    FreshnessPillComponent, MetricStripComponent, SidePeekComponent, SegmentedComponent, ContextHelpComponent, CarteraEscritasSuiteComponent, MarcaKeplerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-load-state [loading]="loading()" [error]="error()" (retry)="cargar()"
                    [isEmpty]="!!data() && !data()!.depositos"
                    emptyTitle="El banco no muestra depósitos en este periodo"
                    emptyHint="Salen de la descarga del banco: si falta un mes de alguna cuenta, súbelo en Estados de cuenta.">
      @if (data(); as d) {
        <section class="cc-head" [attr.aria-labelledby]="conTitulo() ? 'cc-titulo' : null" [attr.aria-label]="conTitulo() ? null : 'Lectura del mes'">
          @if (conTitulo()) {
            <h3 id="cc-titulo" class="cc-q">Cobros de clientes <app-context-help topic="bancos_cobros_clientes" /></h3>
          }
          <p class="cc-primary">{{ lectura() }}</p>
          <p class="cc-secondary muted">
            {{ alcance() }}
            <app-freshness-pill measures="data" [since]="carteraAl()" label="saldos" [staleAfterSec]="86400" />
            <app-freshness-pill measures="fetch" [since]="leidoEn()" label="leído" [staleAfterSec]="900" />
          </p>
          @if (sinRef()) { <p class="cc-secondary muted">{{ sinRef() }}</p> }
        </section>

        <!-- [CAU.8.6] El control de lo que la Suite escribió en Kepler, en el módulo de los cobros (versión 5): lo mismo
             que Cartera, con sus duplicados y cancelados, para que nadie capture otra vez lo que ya está. -->
        <app-cartera-escritas-suite (abrir)="abrirEscrita($event)" />

        <!-- Los sin timbre ya salen en el control de arriba, que mira 30 días; aquí sólo los que se le escapan por viejos. -->
        @if (sinTimbreViejos(d); as viejos) {
          @if (viejos.length) {
          <section class="cc-mal" aria-labelledby="cc-st-t">
            <h4 id="cc-st-t" class="fb-card-title">Sin timbre desde hace más de {{ diasControl - 1 }} días <span class="muted">· {{ viejos.length }}</span></h4>
            <p class="cc-nota">{{ queHacer }} Ya no salen en el control de arriba; siguen aquí hasta que Kepler los cancele.</p>
            <ul class="cc-lista">
              @for (s of viejos; track s.renglon_banco) {
                <li class="cc-item">
                  <span class="cc-item-c">{{ s.cliente_nombre || 'Cliente ' + s.cliente }} <span class="muted">· {{ suc(s.sucursal) }}</span></span>
                  <span class="cc-item-d mono">Cobro {{ s.folio }}</span>
                  <span class="cc-item-i mono">{{ s.importe | currency:'MXN':'symbol-narrow':'1.2-2' }} con impuestos</span>
                  <span class="cc-item-m">Factura {{ s.factura }} · {{ sinTimbre(s) }}</span>
                </li>
              }
            </ul>
          </section>
          }
        }

        @if (distintos().length) {
          <section class="cc-mal" aria-labelledby="cc-mal-t">
            <h4 id="cc-mal-t" class="fb-card-title">Kepler dice otra cosa <span class="muted">· {{ distintos().length }}</span></h4>
            <ul class="cc-lista">
              @for (x of distintos(); track x.renglon_banco) {
                <li class="cc-item">
                  <span class="cc-item-c">{{ cliente(x) }}</span>
                  <span class="cc-item-d mono">{{ dc(x.fecha_banco) }}</span>
                  <span class="cc-item-i mono">{{ x.importe | currency:'MXN':'symbol-narrow':'1.2-2' }} con impuestos</span>
                  <span class="cc-item-m">La Suite: factura {{ x.factura?.folio }} · {{ testigo(x).texto }}</span>
                  <button type="button" class="p-button p-button-text p-button-sm cc-ver" (click)="ver(x)"
                          [attr.aria-label]="'Ver el depósito del ' + dc(x.fecha_banco) + ' de ' + cliente(x)">Ver</button>
                </li>
              }
            </ul>
          </section>
        }

        <app-metric-strip [items]="lasCifras()" density="compact" ariaLabel="Depósitos de clientes del periodo" [selected]="vista()" (drill)="elegida.set($any($event))" />

        <section class="cc-sec" aria-labelledby="cc-lista-t">
          <h4 id="cc-lista-t" class="fb-card-title">{{ vista() === 'lista' ? 'Se registrarían solos' : 'A mano' }}
            <span class="muted">· {{ lasFilas().length }}</span></h4>
          <div class="cc-barra">
            <app-segmented [options]="opciones()" [value]="vista()" ariaLabel="Qué ver" (valueChange)="elegida.set($any($event))" />
            <p-iconfield class="cc-buscar">
              <p-inputicon class="pi pi-search" />
              <input pInputText type="search" [ngModel]="busqueda()" (ngModelChange)="busqueda.set($event)" enterkeyhint="search" autocomplete="off"
                     placeholder="Cliente, importe, fecha o folio" aria-label="Buscar depósitos de clientes" />
            </p-iconfield>
          </div>
          <div class="card-premium card-flat fb-tablewrap dt-scope">
            <p-table [value]="lasFilas()" dataKey="renglon_banco" size="small" class="surf-table surf-table--plain dt-stack" [rowHover]="true"
                     [paginator]="lasFilas().length > 50" [rows]="50">
              <ng-template #header>
                <tr>
                  <th class="col-w6">Fecha</th>
                  @if (vista() === 'lista') {
                    <th>Cliente</th><th class="comm-num col-w8">Importe con impuestos</th><th class="col-w8">Factura</th>
                    <th class="col-w8">Pago</th><th>En Kepler</th>
                  } @else {
                    <th class="comm-num col-w8">Importe con impuestos</th><th>Por qué va a mano</th><th>Cliente que se leyó</th><th>En Kepler</th>
                  }
                </tr>
              </ng-template>
              <ng-template #body let-x>
                <tr class="fb-row-click" tabindex="0" [attr.aria-label]="'Ver el depósito del ' + dc(x.fecha_banco)"
                    (click)="ver(x)" (keyup.enter)="ver(x)">
                  <td data-label="Fecha" class="mono">{{ dc(x.fecha_banco) }}</td>
                  @if (vista() === 'lista') {
                    <td data-label="Cliente">{{ cliente(x) }} <span class="muted">· {{ suc(x.sucursal) }}</span></td>
                    <td data-label="Importe con impuestos" class="comm-num">{{ x.importe | currency:'MXN':'symbol-narrow':'1.2-2' }}</td>
                    <td data-label="Factura" class="mono">{{ x.factura?.folio }}</td>
                    <td data-label="Pago">{{ forma(x.forma_pago) }}</td>
                    <td data-label="En Kepler">
                      @let q = quien(x);
                      <app-marca-kepler [quien]="q.quien" [folio]="q.folio" />
                      @if (testigo(x).tono === 'bad') {
                        <div class="cc-estado" data-tono="bad"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> {{ testigo(x).texto }}</div>
                      }
                    </td>
                  } @else {
                    <td data-label="Importe con impuestos" class="comm-num">{{ x.importe | currency:'MXN':'symbol-narrow':'1.2-2' }}</td>
                    <td data-label="Por qué va a mano">
                      @if (x.testigo === 'coincide') {
                        <span class="cc-estado" data-tono="ok"><i class="pi pi-check-circle" aria-hidden="true"></i> {{ testigo(x).texto }}</span>
                      } @else { {{ motivo(x) }} }
                    </td>
                    <td data-label="Cliente que se leyó">{{ cuentas(x) }}</td>
                    <td data-label="En Kepler">
                      @let q = quien(x);
                      <app-marca-kepler [quien]="q.quien" [folio]="q.folio" />
                    </td>
                  }
                </tr>
              </ng-template>
              <ng-template #emptymessage>
                <tr><td [attr.colspan]="vista() === 'lista' ? 6 : 5"><div class="surf-empty"><p>{{ vacio() }}</p></div></td></tr>
              </ng-template>
            </p-table>
          </div>
        </section>
      }
    </app-load-state>

    <app-side-peek [open]="!!sel()" (openChange)="$event || sel.set(null)" [title]="tituloPanel()" [subtitle]="subtituloPanel()">
      @if (sel(); as x) {
        <dl class="cc-dl">
          <dt>Depósito del banco</dt><dd class="mono">{{ dl(x.fecha_banco) }} · {{ x.importe | currency:'MXN':'symbol-narrow':'1.2-2' }} con impuestos</dd>
          <dt>Lo que se leyó del banco</dt><dd class="mono">{{ x.evidencia || '—' }}</dd>
          @if (x.estado === 'lista') {
            <dt>Cliente</dt><dd>{{ cliente(x) }} · {{ suc(x.sucursal) }} <span class="muted">({{ x.cliente }}, {{ por(x) }})</span></dd>
            <dt>Factura que salda</dt><dd class="mono">{{ x.factura?.folio }} · debía {{ x.factura?.saldo | currency:'MXN':'symbol-narrow':'1.2-2' }} con impuestos ese día</dd>
            <dt>Forma de pago</dt><dd>{{ forma(x.forma_pago) }}</dd>
            <dt>En Kepler</dt><dd>{{ testigo(x).texto }}</dd>
            @if (x.cobro_kepler; as k) {
              <dt>Cobro de la persona</dt>
              <dd class="mono">{{ k.folio }} de {{ suc(k.sucursal) }} · cliente {{ k.cliente }} · {{ k.total | currency:'MXN':'symbol-narrow':'1.2-2' }} con impuestos ·
                pagado {{ dl(k.fecha_pago) }} · {{ forma(k.forma_pago) }} · facturas {{ k.facturas.join(', ') || '—' }}</dd>
            }
          } @else {
            <dt>Por qué va a mano</dt><dd>{{ motivo(x) }}</dd>
            <dt>Cliente que se leyó</dt><dd>{{ cuentas(x) || '—' }}</dd>
            @if (x.cobro_kepler; as k) {
              <dt>En Kepler</dt>
              <dd class="mono">{{ testigo(x).texto }} · {{ suc(k.sucursal) }} · cliente {{ k.cliente }} · {{ k.total | currency:'MXN':'symbol-narrow':'1.2-2' }} con impuestos ·
                pagado {{ dl(k.fecha_pago) }} · facturas {{ k.facturas.join(', ') || '—' }}</dd>
            }
          }
        </dl>
        @if (x.registrable && puedeRegistrar()) {
          <button pButton type="button" class="cc-principal"
                  [disabled]="!!registrandoEn()" [loading]="registrandoEn() === x.renglon_banco" (click)="pedirRegistro(x)">
            <span class="p-button-icon p-button-icon-left pi pi-check" aria-hidden="true"></span>
            <span class="p-button-label">Registrar en Kepler</span>
          </button>
        } @else if (x.registrable) {
          <p class="cc-nota muted">Lo registra quien tiene la llave de registrar cobros de clientes.</p>
        } @else if (bloqueo(x); as b) {
          <p class="cc-nota muted">{{ b }}</p>
        }
        <p #msg class="cc-msg" role="status" tabindex="-1" [class.cc-msg--mal]="mensajeDe(x)?.mal">{{ mensajeDe(x)?.texto ?? '' }}</p>
        @if (x.sucursal && x.cliente) {
          <a class="p-button p-button-text p-button-sm" [routerLink]="['/finanzas/cartera']" [queryParams]="{ suc: x.sucursal, cliente: x.cliente }">
            Ver la cartera del cliente
          </a>
        }
      }
    </app-side-peek>

    <p-confirmdialog key="registrar-cobro-cliente" defaultFocus="reject" [style]="{ width: 'min(32rem, 92vw)' }" />
  `,
  styles: [BANCOS_STYLES, `
    :host { display: block; container-type: inline-size; }
    .cc-head { margin-bottom: var(--sp-3); }
    .cc-q { margin: 0 0 var(--sp-1); font-size: var(--fs-sm); font-weight: 600; color: var(--text-muted); display: flex; align-items: center; gap: var(--sp-1); }
    .cc-primary { margin: 0; font-size: var(--fs-xl); font-weight: 700; color: var(--text-main); font-variant-numeric: tabular-nums; }
    .cc-secondary { margin: var(--sp-1) 0 0; font-size: var(--fs-sm); display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-1); }
    .cc-mal { border: 1px solid var(--bad-fg); border-radius: var(--r-md); padding: var(--sp-3); margin-bottom: var(--sp-3); }
    .cc-lista { list-style: none; margin: var(--sp-2) 0 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-2); }
    /* El color no es el único portador: lo que Kepler dice distinto va escrito en el renglón. */
    .cc-item { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--sp-1) var(--sp-3); font-size: var(--fs-sm);
               border-left: 2px solid var(--bad-fg); padding-left: var(--sp-2); }
    .cc-item-c { font-weight: 600; color: var(--text-main); }
    .cc-item-d { color: var(--text-muted); }
    .cc-item-i { font-variant-numeric: tabular-nums; }
    .cc-item-m { color: var(--text-muted); flex: 1 1 16rem; }
    .cc-sec { margin-top: var(--sp-4); }
    .cc-barra { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--sp-2); margin-bottom: var(--sp-2); }
    .cc-buscar { flex: 0 1 22rem; min-width: 0; }
    .cc-buscar input { width: 100%; }
    .cc-estado { font-size: var(--fs-sm); }
    .cc-estado[data-tono="ok"] i { color: var(--ok-fg); }
    .cc-estado[data-tono="bad"] i { color: var(--bad-fg); }
    .cc-dl { display: grid; grid-template-columns: minmax(8rem, auto) 1fr; gap: var(--sp-1) var(--sp-3); margin: 0 0 var(--sp-3); font-size: var(--fs-sm); }
    .cc-dl dt { color: var(--text-muted); }
    .cc-dl dd { margin: 0; word-break: break-word; }
    .cc-nota { margin: 0 0 var(--sp-2); font-size: var(--fs-sm); }
    .cc-msg { margin: var(--sp-2) 0; font-size: var(--fs-sm); color: var(--text-main); }
    .cc-msg:empty { margin: 0; }
    .cc-msg--mal { color: var(--bad-fg); }
    @media (pointer: coarse) {
      .cc-ver, .cc-principal { min-height: var(--tap-min); }
    }
  `],
})
export class BancosCobrosClientesComponent {
  private readonly api = inject(CobrosClientesApi);
  private readonly destroyRef = inject(DestroyRef);
  private readonly auth = inject(AuthService);
  private readonly confirm = inject(ConfirmationService);
  private readonly router = inject(Router);

  /** El periodo de Bancos, `YYYY-MM`. */
  readonly periodo = input<string>('');
  /** `[CAU.8.6]` `false` cuando la aloja la página de Crédito, que ya lleva el título y la ayuda en su encabezado. */
  readonly conTitulo = input(true);

  readonly data = signal<CobrosClientesDto | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly leidoEn = signal<Date | null>(null);
  readonly elegida = signal<VistaCobros | null>(null);
  readonly busqueda = signal('');
  readonly sel = signal<CobroClienteDto | null>(null);
  /** El renglón que se está registrando (uno a la vez). */
  readonly registrandoEn = signal<string | null>(null);
  readonly mensaje = signal<{ renglon: string; texto: string; mal: boolean } | null>(null);
  private readonly msg = viewChild<ElementRef<HTMLElement>>('msg');
  readonly puedeRegistrar = computed(() => this.auth.user()?.permissions?.[Permission.FINANCE_BANK_COBRO_CLIENTE_REGISTRAR] === true);
  readonly alcance = computed(() => { const d = this.data(); return d ? alcanceEnPalabras(d) : ''; });

  readonly vista = computed<VistaCobros>(() => { const d = this.data(); return this.elegida() ?? (d ? vistaPorDefecto(d) : 'lista'); });
  readonly lectura = computed(() => { const d = this.data(); return d ? respuesta(d) : ''; });
  readonly sinRef = computed(() => { const d = this.data(); return d ? sinReferenciaEnPalabras(d) : ''; });
  readonly distintos = computed(() => { const d = this.data(); return d ? noCoinciden(d) : []; });
  readonly lasCifras = computed(() => { const d = this.data(); return d ? cifras(d) : []; });
  readonly lasFilas = computed(() => { const d = this.data(); return d ? filas(d, this.vista(), this.busqueda()) : []; });
  /** La edad de los saldos (la cartera de la que sale «debía ese día»): hora de México, sin zona en el dato. */
  readonly carteraAl = computed(() => { const s = this.data()?.cartera_al; return s ? new Date(s + ':00-06:00') : null; });
  readonly opciones = computed(() => {
    const d = this.data();
    return [
      { label: 'Se registrarían solos', value: 'lista', count: d?.resumen.listas ?? 0 },
      { label: 'A mano', value: 'a_mano', count: d ? d.renglones.filter((x) => x.estado === 'a_mano').length : 0 },
    ];
  });
  readonly vacio = computed(() => {
    if (this.busqueda().trim()) return 'Nada con esa búsqueda.';
    return this.vista() === 'lista' ? 'Ningún depósito del periodo se registraría solo.' : 'Ningún depósito con clave o RFC va a mano.';
  });
  readonly tituloPanel = computed(() => { const x = this.sel(); return x ? this.cliente(x) : 'Depósito de cliente'; });
  readonly subtituloPanel = computed(() => {
    const x = this.sel();
    return x ? `${this.dinero(x.importe)} con impuestos · ${this.dl(x.fecha_banco)}` : '';
  });

  constructor() {
    effect(() => { if (/^\d{4}-\d{2}$/.test(this.periodo())) this.cargar(); });
  }

  cargar(): void {
    const rango = rangoDelPeriodo(this.periodo(), new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date()));
    if (!rango) return;
    this.loading.set(true);
    this.error.set(null);
    this.api.leer(rango.desde, rango.hasta).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (d) => {
        this.data.set(d); this.leidoEn.set(new Date()); this.loading.set(false);
        const s = this.sel(); // el panel abierto sigue mostrando su depósito, ya con lo que se leyó
        if (s) this.sel.set(d.renglones.find((y) => y.renglon_banco === s.renglon_banco) ?? s);
      },
      error: () => { this.error.set('No se pudieron leer los depósitos de clientes.'); this.loading.set(false); },
    });
  }

  ver(x: CobroClienteDto): void { this.sel.set(x); }

  quien(x: CobroClienteDto): ReturnType<typeof quienEnKepler> { return quienEnKepler(x); }

  /**
   * `[CAU.8.6]` Un renglón del control abre su depósito aquí si está en el periodo; si no, la cartera del cliente,
   * igual que el enlace del panel.
   */
  abrirEscrita(e: CobroEscritoPorSuiteDto): void {
    const x = this.data()?.renglones.find((r) => r.renglon_banco === e.renglon_banco);
    if (x) { this.ver(x); return; }
    void this.router.navigate(['/finanzas/cartera'], { queryParams: { suc: e.sucursal, cliente: e.cliente } });
  }

  /** `[CAU.1.3]` Una confirmación de una línea: Kepler timbra, y eso no se deshace desde aquí. */
  pedirRegistro(x: CobroClienteDto): void {
    if (!x.registrable || this.registrandoEn()) return;
    this.confirm.confirm({
      key: 'registrar-cobro-cliente', header: 'Registrar el cobro en Kepler', message: confirmacionEnPalabras(x),
      acceptLabel: 'Registrar cobro', rejectLabel: 'Cancelar', rejectButtonStyleClass: 'p-button-text',
      accept: () => this.registrar(x),
    });
  }

  /**
   * Uno a la vez y atado a SU renglón: el botón se apaga en el mismo clic, la respuesta cae en el panel de ese depósito
   * (aunque la persona ya esté viendo otro) y se pone en la bandeja sin volver a leer. Un error de red o del servidor
   * pudo haber timbrado: se dice así y se vuelve a leer.
   */
  registrar(x: CobroClienteDto): void {
    if (this.registrandoEn()) return;
    const renglon = x.renglon_banco;
    this.registrandoEn.set(renglon);
    this.mensaje.set(null);
    this.api.registrar(renglon).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.registrandoEn.set(null);
        this.decir(renglon, resultadoEnPalabras(r));
        const d = this.data();
        if (!d) return;
        const nueva = conResultado(d, renglon, r);
        this.data.set(nueva);
        if (this.sel()?.renglon_banco === renglon) this.sel.set(nueva.renglones.find((y) => y.renglon_banco === renglon) ?? x);
      },
      error: (e: { status?: number }) => {
        this.registrandoEn.set(null);
        this.decir(renglon, { texto: errorDeRegistro(e?.status), mal: true });
        if (e?.status !== 403) this.cargar();
      },
    });
  }

  /** El resultado en su renglón, y el foco a él (el botón desaparece y el foco no puede quedar en la nada). */
  private decir(renglon: string, m: { texto: string; mal: boolean }): void {
    this.mensaje.set({ renglon, ...m });
    setTimeout(() => this.msg()?.nativeElement.focus());
  }

  bloqueo(x: CobroClienteDto): string | null { return bloqueoEnPalabras(x); }
  mensajeDe(x: CobroClienteDto) { const m = this.mensaje(); return m?.renglon === x.renglon_banco ? m : null; }
  suc(c: string | null): string { return c ? sucursal(c) : '—'; }
  dc(f: string): string { return diaCorto(f); }
  dl(f: string): string { return dmy(f); }
  cliente(x: CobroClienteDto): string { return clienteEnPalabras(x); }
  por(x: CobroClienteDto): string { return porEnPalabras(x); }
  forma(f: string | null): string { return formaDePago(f); }
  testigo(x: CobroClienteDto) { return testigoEnPalabras(x); }
  /** `[CAU.1.6]` */
  readonly queHacer = SIN_TIMBRE_QUE_HACER;
  sinTimbre(s: CobroSinTimbreDto): string { return sinTimbreEnPalabras(s); }
  readonly diasControl = DIAS_DEL_CONTROL;
  sinTimbreViejos(d: CobrosClientesDto): CobroSinTimbreDto[] { return sinTimbreFueraDelControl(d.sin_timbre); }
  motivo(x: CobroClienteDto): string { return x.motivo ? MOTIVO[x.motivo] : '—'; }
  cuentas(x: CobroClienteDto): string {
    return x.cuentas.map((c) => `${c.nombre ?? 'Cliente ' + c.cliente} · ${sucursal(c.sucursal)}`).join('; ');
  }
  dinero(n: number): string { return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(n); }
}
