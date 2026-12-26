import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TableModule } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { ToastModule } from 'primeng/toast';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { InputNumberModule } from 'primeng/inputnumber';
import { SelectModule } from 'primeng/select';
import { CheckboxModule } from 'primeng/checkbox';
import { MessageService } from 'primeng/api';
import { PageTabsComponent } from '../../../shared/components/page-tabs/page-tabs.component';
import { ContextHelpComponent } from '../../../shared/context-help/context-help.component';
import { ManualLinkComponent } from '../../../shared/components/manual-link/manual-link.component';
import { RUTA_DIRECTA_TABS } from '../ruta-directa-tabs';
import { COMISIONES_REGLAS, tabsDeComisiones } from './comisiones-tabs';
import { ComisionesDefinicionesStore, ComisionesReglasFaltantesComponent } from '../components/comisiones-reglas-faltantes.component';
import { dia, money, motivoComisiones, ordenarFilas, pct } from './comisiones-comun';
import { ComercialService, BonoRD } from '../comercial.service';
import { Permission } from '../../../core/constants/permissions';
import { PermissionsService } from '../../../core/services/permissions.service';

/**
 * `[RD.C3.1]` Los bonos de la comisión de Ruta Directa. Salió de `comercial-comisiones.component.ts`,
 * donde era una vista del conmutador: cuelgan de la escala, no de la quincena.
 */
@Component({
  selector: 'app-comisiones-bonos',
  standalone: true,
  imports: [RouterLink, ButtonModule, InputTextModule, InputNumberModule, SelectModule, CheckboxModule, PageTabsComponent, ContextHelpComponent, ManualLinkComponent, FormsModule, TableModule, LoadStateComponent, ToastModule, DialogModule, ComisionesReglasFaltantesComponent],
  providers: [MessageService, ComisionesDefinicionesStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './comisiones.css',
  template: `
    <div class="cm-page">
      <p-toast />

      <!-- [RD.85] Alta y edicion de un bono. Mismo criterio que el padron: apagar es editar,
           no un boton aparte, porque un bono apagado conserva su configuracion. -->
      <p-dialog [(visible)]="bonoAbierto" [modal]="true" [draggable]="false"
                [style]="{ width: '34rem' }"
                [header]="bonoEditando() ? ('Bono · ' + bonoEditando()!.nombre) : 'Nuevo bono'">
        <form class="cm-form" (ngSubmit)="guardarBono()">
          <label class="cm-campo"><span>Nombre</span>
            <input pInputText pSize="small" type="text" name="bnombre" autocomplete="off" [(ngModel)]="bNombre" required />
            <small class="cm-muted">Así lo lee el chofer en su desglose.</small>
          </label>

          <p class="cm-form-sep">Para quién</p>
          <div class="cm-form-par">
          <div class="cm-campo"><span id="b-benef">Para</span>
            <p-select name="bbenef" [options]="opBenef" optionLabel="label" optionValue="value" [(ngModel)]="bBenef"
                      [disabled]="!!bonoEditando()" ariaLabelledBy="b-benef" size="small" appendTo="body" />
          </div>
          <div class="cm-campo"><span id="b-ruta">Ruta</span>
            <p-select name="bruta" [options]="opRuta()" optionLabel="label" optionValue="value" [(ngModel)]="bRuta"
                      placeholder="Todas las rutas" [showClear]="true" [filter]="true" filterBy="label"
                      ariaLabelledBy="b-ruta" size="small" appendTo="body" emptyFilterMessage="Ninguna ruta coincide" />
          </div>
          </div>

          <p class="cm-form-sep">Cuándo se cumple</p>
          <div class="cm-form-par">
          <div class="cm-campo"><span id="b-metrica">Qué se mide</span>
            <p-select name="bmetrica" [options]="opMetrica" optionLabel="label" optionValue="value" [(ngModel)]="bMetrica"
                      ariaLabelledBy="b-metrica" size="small" appendTo="body" />
          </div>
            <div class="cm-campo"><span id="b-comp">Se cumple si</span>
              <p-select name="bcomp" [options]="opComp" optionLabel="label" optionValue="value" [(ngModel)]="bComp"
                        ariaLabelledBy="b-comp" size="small" appendTo="body" />
            </div>
            <label class="cm-campo">
              <span>Meta <span class="cm-muted">en {{ unidadMetrica() }}</span></span>
              <p-inputnumber name="bumbral" mode="decimal" locale="es-MX" [min]="0" [maxFractionDigits]="4"
                             [prefix]="bMetrica() === 'venta' ? '$' : ''" [suffix]="bMetrica() === 'markup_pct' ? ' %' : ''"
                             size="small" [(ngModel)]="bUmbral" />
            </label>
            <label class="cm-campo">
              <span>Venta mínima, con impuestos <span class="cm-muted">(opcional)</span></span>
              <p-inputnumber name="bgate" mode="decimal" prefix="$" locale="es-MX" [min]="0" [maxFractionDigits]="2"
                             size="small" [(ngModel)]="bGate" />
              <small class="cm-muted">Tiene que vender más que esto, aunque alcance la meta.</small>
            </label>
          </div>

          <p class="cm-form-sep">Cuánto paga</p>
          <label class="cm-campo"><span>Importe del bono</span>
            <p-inputnumber name="bmonto" mode="decimal" prefix="$" locale="es-MX" [min]="0"
                           [minFractionDigits]="2" [maxFractionDigits]="2" size="small" [(ngModel)]="bMonto" /></label>

          @if (bonoEditando()) {
            <div class="cm-campo cm-campo--check">
              <p-checkbox inputId="b-activo" name="bactivo" [binary]="true" [(ngModel)]="bActivo" />
              <label for="b-activo">Activo</label>
            </div>
          }

          @if (bonoErr(); as e) {
            <p class="cm-err" role="alert"><i class="pi pi-times-circle" aria-hidden="true"></i> {{ e }}</p>
          }
          <div class="cm-form-pie">
            <button type="button" pButton severity="secondary" [text]="true" size="small" (click)="bonoAbierto.set(false)">Cancelar</button>
            <button type="submit" pButton size="small" [disabled]="!bonoOk() || bonoGuardando()">
              {{ bonoGuardando() ? 'Guardando…' : 'Guardar bono' }}
            </button>
          </div>
        </form>
      </p-dialog>
      <app-page-tabs [tabs]="tabsRD" />
      <app-page-tabs [tabs]="tabsComisiones" variant="underline" ariaLabel="Secciones de comisiones" />
      <app-page-tabs class="cm-reglas" [tabs]="tabsReglas" ariaLabel="Reglas de comisiones" />
      <header class="cm-head">
        <div>
          <h1>Bonos de comisión</h1>
          <p class="cm-sub">Lo que se suma a la comisión cuando se cumple la meta.@if (bonos()[0]?.escala_desde; as desde) { Son los del tabulador vigente desde el {{ dia(desde) }}. }</p>
        </div>
        <div class="cm-head-der">
          <app-manual-link manual="comisiones" titulo="Bonos de comisión" ancla="paso-16" />
          <app-context-help topic="comisiones-rd" />
        </div>
        @if (puedeGestionar()) {
          <button type="button" pButton size="small" (click)="abrirBonoAlta()">
            <i class="pi pi-plus" aria-hidden="true"></i> Nuevo bono
          </button>
        }
      </header>

        <!-- [RD.85] Los bonos se capturaban por migracion: la tabla tenia UPDATE y ningun
             INSERT. El libro pago $140,800 en bonos en 20 quincenas -- $7,040 por
             quincena, mas que la comision de varias rutas juntas. -->
        <!-- [RD.C3.1] Pantalla propia: sus tres estados y la rejilla en p-table, con teclado. -->
        <app-load-state [loading]="cargandoBonos()" [error]="bonosErrCarga()" (retry)="cargarBonos()"
                        errorTitle="No se pudieron leer los bonos" [isEmpty]="!bonos().length"
                        emptyIcon="pi-gift" emptyTitle="El tabulador vigente no tiene bonos"
                        emptyHint="Agrega el primero con «Nuevo bono».">
        <div class="cm-table-wrap dt-scope">
          <p-table [value]="bonosCatorcena()" dataKey="id" size="small" [rowHover]="true"
                   [customSort]="true" (sortFunction)="ordenar($event)"
                   selectionMode="single" [(selection)]="filaSel"
                   class="surf-table surf-table--plain surf-table--sticky surf-table--frozen-first dt-stack">
            <ng-template #header>
              <tr>
                <th scope="col" pSortableColumn="nombre">Bono <p-sort-icon field="nombre" /></th>
                <th scope="col" pSortableColumn="beneficiario">Para <p-sort-icon field="beneficiario" /></th>
                <th scope="col" pSortableColumn="route_code">Ruta <p-sort-icon field="route_code" /></th>
                <th scope="col" pSortableColumn="periodo">Se paga <p-sort-icon field="periodo" /></th>
                <th scope="col">Se cumple cuando</th>
                <th scope="col" class="comm-num" pSortableColumn="monto">Paga <p-sort-icon field="monto" /></th>
                <th scope="col" pSortableColumn="activo">Estado <p-sort-icon field="activo" /></th><th scope="col"><span class="sr-only">Acciones</span></th>
              </tr>
            </ng-template>
            <ng-template #body let-b>
                <tr [pSelectableRow]="b" [class.cm-fila-baja]="!b.activo">
                  <td data-label="Bono" class="cm-name">{{ b.nombre }}</td>
                  <td data-label="Para">{{ b.beneficiario === 'supervisor' ? 'Supervisor' : 'Chofer' }}</td>
                  <td data-label="Ruta" class="cm-mono">{{ b.route_code || 'todas' }}</td>
                  <td data-label="Se paga">
                    <!-- ⚠️ El periodo se pinta SIEMPRE: es lo que impide que un bono
                         mensual entre a las dos quincenas y se pague dos veces. -->
                    {{ b.periodo === 'mes' ? 'una vez al mes' : 'cada catorcena' }}
                  </td>
                  <td data-label="Se cumple cuando">{{ reglaBono(b) }}</td>
                  <td data-label="Paga" class="comm-num cm-mono">{{ money(b.monto) }}</td>
                  <td data-label="Estado">
                    <!-- [AUD-CM.3] Un bono que paga $0 no se anuncia «activo» en verde: Bono por objetivo
                         decía «hoy vale $0» del mismo bono. Y «activo» en 17 de 17 renglones no
                         distinguía nada: va en texto; lo que se sale de lo normal, con peso. -->
                    @if (!b.activo) { <strong>Apagado</strong> }
                    @else if (!pagaAlgo(b)) { <strong class="cm-aviso-txt">Falta el importe</strong> }
                    @else { <span class="cm-muted">Activo</span> }
                  </td>
                  <td data-label="Acciones">
                    @if (puedeGestionar()) {
                      <button type="button" pButton severity="secondary" [text]="true" size="small"
                              (click)="abrirBonoEdicion(b)" [attr.aria-label]="'Editar el bono ' + b.nombre">Editar</button>
                    }
                  </td>
                </tr>
            </ng-template>
          </p-table>
        </div>
        @if (delMes()) {
          <p class="cm-sub">{{ delMes() === 1 ? 'Un bono se mide' : delMes() + ' bonos se miden' }} por mes y no con la catorcena.
            <a pButton severity="secondary" [text]="true" size="small" class="cm-enlinea" routerLink="/comercial/comisiones/objetivo">Abrir Bono del mes</a></p>
        }
        </app-load-state>
        <app-comisiones-reglas-faltantes vista="bonos" />
    </div>
  `,
})
export class ComisionesBonosComponent {
  private readonly api = inject(ComercialService);
  private readonly perms = inject(PermissionsService);
  private readonly toast = inject(MessageService);

  readonly tabsRD = RUTA_DIRECTA_TABS;
  readonly tabsComisiones = tabsDeComisiones('/comercial/comisiones/bonos');
  readonly tabsReglas = COMISIONES_REGLAS;
  readonly puedeGestionar = computed(() => this.perms.has(Permission.COMMERCIAL_COMMISSIONS_GESTIONAR));
  readonly money = money;
  readonly dia = dia;
  readonly pct = pct;

  constructor() { this.cargarBonos(); }

  pagaAlgo(b: { monto: string | number }): boolean { return Number(b.monto) > 0; }

  // ── [RD.85] Los bonos ──────────────────────────────────────────────────────────────────
  //
  // ⛔ Medido el 2026-10-20: `commission_bonuses` tenía un `UPDATE` y **ningún `INSERT`**. Los
  // 17 bonos vivos se sembraron por migración. Y el libro pagó **$140,800 en bonos en 20
  // quincenas** — $7,040 por quincena, más que la comisión de varias rutas juntas.

  readonly bonos = signal<BonoRD[]>([]);
  readonly bonoAbierto = signal(false);
  readonly bonoEditando = signal<BonoRD | null>(null);
  readonly bonoGuardando = signal(false);
  readonly bonoErr = signal<string | null>(null);

  readonly ordenar = ordenarFilas;
  readonly opBenef = [{ label: 'Chofer', value: 'chofer' }, { label: 'Supervisor', value: 'supervisor' }];
  /**
   * Sólo lo que el cálculo de la catorcena sabe medir. ⛔ Ofrecía «visitas», «volumen» y «manual», y
   * `matchBonuses` compara todo lo que no sea venta contra el MARKUP: un bono «10 visitas» lo cobraría
   * cualquiera con markup de 10 %. Y uno mensual no lo paga nadie: el cálculo sólo toma los de catorcena.
   * Lo mensual vive en «Bono por objetivo».
   */
  readonly opMetrica = [
    { label: 'Venta de la catorcena, con impuestos', value: 'venta' },
    { label: 'Markup sobre costo', value: 'markup_pct' },
  ];
  readonly opComp = [{ label: 'Alcanza o pasa la meta', value: 'gte' }, { label: 'Pasa de la meta', value: 'gt' }];
  /** Las rutas que cobran: se eligen, no se teclean. Si no se pueden leer, queda la que ya tenía el bono. */
  readonly rutas = signal<{ label: string; value: string }[]>([]);
  readonly opRuta = computed(() => {
    const r = this.bRuta();
    return !r || this.rutas().some((x) => x.value === r) ? this.rutas() : [{ label: r, value: r }, ...this.rutas()];
  });
  private cargarRutas(): void {
    if (this.rutas().length) return;
    this.api.commissionPadron().subscribe({
      next: (f) => this.rutas.set((f ?? []).filter((p) => p.activo)
        .map((p) => ({ label: p.chofer_nombre ? `${p.route_code} · ${p.chofer_nombre}` : p.route_code, value: p.route_code }))),
      error: () => this.rutas.set([]),
    });
  }

  readonly bNombre = signal('');
  readonly bBenef = signal<'chofer' | 'supervisor'>('chofer');
  readonly bPeriodo = signal<'quincena' | 'mes'>('quincena');
  readonly bRuta = signal<string | null>(null);
  readonly bMetrica = signal('venta');
  readonly bComp = signal<'gt' | 'gte'>('gte');
  readonly bUmbral = signal<number | null>(null);
  readonly bGate = signal<number | null>(null);
  readonly bMonto = signal<number | null>(null);
  readonly bActivo = signal(true);

  /**
   * ⭐ La unidad del umbral cambia con la métrica, y sin decirlo **25 significa veinticinco por
   * ciento en una y veinticinco pesos en otra**. La pantalla lo rotula en vez de esperar que
   * quien captura lo sepa.
   */
  readonly unidadMetrica = computed(() => {
    switch (this.bMetrica()) {
      case 'markup_pct': return '% de markup';
      case 'venta': return 'pesos de venta con impuestos';
      case 'visitas': return 'visitas';
      case 'volumen': return 'unidades';
      default: return '';
    }
  });

  readonly bonoOk = computed(() =>
    !!this.bNombre().trim() && this.bUmbral() != null
    && this.bMonto() != null && Number(this.bMonto()) >= 0);

  /** La regla del bono en una frase, en la unidad de su métrica. */
  reglaBono(b: BonoRD): string {
    // ⚠️ Los `numeric` de Postgres llegan como STRING por JSON. `pct()` toma number, así que
    // se convierte acá: sin el `Number()` el valor sale sin formato o no tipa.
    const u = b.metrica === 'markup_pct' ? `${this.pct(Number(b.umbral))} % de markup`
      : b.metrica === 'venta' ? `${this.money(b.umbral)} de venta con impuestos`
        : b.metrica === 'manual' ? 'Lo marca una persona'
          : `${Number(b.umbral)} ${b.metrica}`;
    if (b.metrica === 'manual') return u;
    const cmp = b.comparador === 'gt' ? 'Pasa de' : 'Alcanza';
    const gate = b.gate_venta_min
      ? ` y vende más de ${this.money(b.gate_venta_min)}` : '';
    return `${cmp} ${u}${gate}`;
  }

  /** `[RD.C3.1]` La lectura, aparte del error del diálogo: uno no debe tapar al otro. */
  readonly cargandoBonos = signal(true);
  readonly bonosErrCarga = signal<string | null>(null);
  /** La fila con el cursor del teclado (`pSelectableRow`). */
  filaSel: BonoRD | null = null;

  /** Los del grupo mensual se configuran y se miden en su pantalla: aquí sólo salían tres renglones de $0.00. */
  readonly bonosCatorcena = computed(() => this.bonos().filter((b) => !b.grupo));
  readonly delMes = computed(() => this.bonos().length - this.bonosCatorcena().length);

  cargarBonos(): void {
    this.cargandoBonos.set(true);
    this.bonosErrCarga.set(null);
    this.api.commissionBonos().subscribe({
      // ⚠️ `[RD.C3.1]` El importe llega como texto (`numeric`): a número, o la columna «Paga» ordena
      // «1000.00» antes que «500.00».
      next: (b) => {
        this.bonos.set((b ?? []).map((x) => ({ ...x, monto: Number(x.monto), umbral: Number(x.umbral) })));
        this.cargandoBonos.set(false);
      },
      // Error ≠ vacío: «no hay bonos» es una afirmación sobre el tabulador, no sobre la red.
      error: (e) => { this.bonosErrCarga.set(motivoComisiones(e, 'leer los bonos')); this.cargandoBonos.set(false); },
    });
  }

  abrirBonoAlta(): void {
    this.cargarRutas();
    this.bonoEditando.set(null); this.bonoErr.set(null);
    this.bNombre.set(''); this.bBenef.set('chofer'); this.bPeriodo.set('quincena');
    this.bRuta.set(null); this.bMetrica.set('venta'); this.bComp.set('gte');
    this.bUmbral.set(null); this.bGate.set(null); this.bMonto.set(null); this.bActivo.set(true);
    this.bonoAbierto.set(true);
  }

  abrirBonoEdicion(b: BonoRD): void {
    this.cargarRutas();
    this.bonoEditando.set(b); this.bonoErr.set(null);
    this.bNombre.set(b.nombre);
    this.bBenef.set(b.beneficiario === 'supervisor' ? 'supervisor' : 'chofer');
    this.bPeriodo.set(b.periodo === 'mes' ? 'mes' : 'quincena');
    this.bRuta.set(b.route_code); this.bMetrica.set(b.metrica);
    this.bComp.set(b.comparador === 'gt' ? 'gt' : 'gte');
    this.bUmbral.set(Number(b.umbral));
    this.bGate.set(b.gate_venta_min == null ? null : Number(b.gate_venta_min));
    this.bMonto.set(Number(b.monto)); this.bActivo.set(b.activo);
    this.bonoAbierto.set(true);
  }

  guardarBono(): void {
    // Idempotencia visual: se bloquea en el primer clic, antes de esperar respuesta.
    if (this.bonoGuardando() || !this.bonoOk()) return;
    this.bonoGuardando.set(true);
    this.bonoErr.set(null);
    const listo = (nombre: string) => {
      this.bonoGuardando.set(false);
      this.bonoAbierto.set(false);
      this.toast.add({ severity: 'success', summary: 'Bono guardado', detail: nombre });
      this.cargarBonos();
    };
    const falla = (e: any) => {
      this.bonoGuardando.set(false);
      this.bonoErr.set(motivoComisiones(e, 'guardar el bono'));
    };
    const comun = {
      nombre: this.bNombre().trim(), metrica: this.bMetrica(), comparador: this.bComp(),
      umbral: Number(this.bUmbral() ?? 0), monto: Number(this.bMonto()),
      periodo: this.bPeriodo(),
      route_code: this.bRuta()?.trim() || null,
      gate_venta_min: this.bGate() == null ? null : Number(this.bGate()),
    };
    const edit = this.bonoEditando();
    if (!edit) {
      this.api.commissionBonoAlta({ ...comun, beneficiario: this.bBenef() })
        .subscribe({ next: (b) => listo(`${b.nombre} creado.`), error: falla });
      return;
    }
    this.api.commissionBonoEditar(edit.id, { ...comun, activo: this.bActivo() })
      .subscribe({ next: (b) => listo(`${b.nombre} actualizado.`), error: falla });
  }

}
