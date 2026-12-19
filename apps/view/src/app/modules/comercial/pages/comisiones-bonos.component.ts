import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TagModule } from 'primeng/tag';
import { TableModule } from 'primeng/table';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { ToastModule } from 'primeng/toast';
import { DialogModule } from 'primeng/dialog';
import { MessageService } from 'primeng/api';
import { PageTabsComponent } from '../../../shared/components/page-tabs/page-tabs.component';
import { ContextHelpComponent } from '../../../shared/context-help/context-help.component';
import { RUTA_DIRECTA_TABS } from '../ruta-directa-tabs';
import { COMISIONES_TABS } from './comisiones-tabs';
import { ComisionesDefinicionesStore, ComisionesReglasFaltantesComponent } from '../components/comisiones-reglas-faltantes.component';
import { dia, money, motivoComisiones, pct } from './comisiones-comun';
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
  imports: [PageTabsComponent, ContextHelpComponent, FormsModule, TagModule, TableModule, LoadStateComponent, ToastModule, DialogModule, ComisionesReglasFaltantesComponent],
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
            <input type="text" name="bnombre" [(ngModel)]="bNombre" required />
            <small class="cm-muted">Es con lo que se lee el bono en el recibo del chofer.</small>
          </label>

          <p class="cm-form-sep">Quién y cuándo</p>
          <label class="cm-campo"><span>Para</span>
            <select name="bbenef" [(ngModel)]="bBenef">
              <option value="chofer">Chofer</option>
              <option value="supervisor">Supervisor</option>
            </select>
          </label>
          <label class="cm-campo"><span>Periodo</span>
            <select name="bperiodo" [(ngModel)]="bPeriodo">
              <option value="quincena">Quincenal — entra a esta nómina</option>
              <option value="mes">Mensual — entra una sola vez al mes</option>
            </select>
            <small class="cm-muted">
              No tiene valor por omisión a propósito: un bono mensual sin marcar entraría a las
              dos quincenas del mes y se pagaría <strong>dos veces</strong>.
            </small>
          </label>
          <label class="cm-campo"><span>Ruta <span class="cm-muted">(vacío = todas)</span></span>
            <input type="text" name="bruta" [(ngModel)]="bRuta" /></label>

          <p class="cm-form-sep">Cuándo se cumple</p>
          <label class="cm-campo"><span>Métrica</span>
            <select name="bmetrica" [(ngModel)]="bMetrica">
              <option value="venta">Venta de la quincena</option>
              <option value="markup_pct">Margen sobre costo (%)</option>
              <option value="visitas">Visitas</option>
              <option value="volumen">Volumen</option>
              <option value="manual">Manual — la marca una persona</option>
            </select>
          </label>
          <label class="cm-campo"><span>Comparador</span>
            <select name="bcomp" [(ngModel)]="bComp">
              <option value="gte">Alcanza o pasa el umbral</option>
              <option value="gt">Pasa el umbral (estricto)</option>
            </select>
          </label>
          <label class="cm-campo">
            <span>Umbral <span class="cm-muted">en {{ unidadMetrica() }}</span></span>
            <input type="number" name="bumbral" step="0.0001" [(ngModel)]="bUmbral" required />
          </label>
          <label class="cm-campo">
            <span>Venta mínima para que aplique <span class="cm-muted">(opcional)</span></span>
            <input type="number" name="bgate" step="0.01" [(ngModel)]="bGate" />
            <small class="cm-muted">
              Es una compuerta aparte del umbral: aunque la métrica se cumpla, sin esta venta
              el bono no paga.
            </small>
          </label>

          <p class="cm-form-sep">Cuánto paga</p>
          <label class="cm-campo"><span>Monto</span>
            <input type="number" name="bmonto" min="0" step="0.01" [(ngModel)]="bMonto" required /></label>

          @if (bonoEditando()) {
            <label class="cm-campo cm-campo--check">
              <input type="checkbox" name="bactivo" [(ngModel)]="bActivo" />
              <span>Activo</span>
            </label>
            <p class="cm-muted cm-micro">
              Apagarlo no lo borra: conserva su configuración y deja explicable la quincena que
              sí lo pagó.
            </p>
          }

          @if (bonoErr(); as e) {
            <p class="cm-err"><i class="pi pi-times-circle" aria-hidden="true"></i> {{ e }}</p>
          }
          <div class="cm-form-pie">
            <button type="button" class="cm-btn-sec" (click)="bonoAbierto.set(false)">Cancelar</button>
            <button type="submit" class="cm-btn" [disabled]="!bonoOk() || bonoGuardando()">
              {{ bonoGuardando() ? 'Guardando…' : 'Guardar' }}
            </button>
          </div>
        </form>
      </p-dialog>
      <app-page-tabs [tabs]="tabsRD" />
      <app-page-tabs [tabs]="tabsComisiones" variant="underline" ariaLabel="Secciones de comisiones" />
      <header class="cm-head">
        <div><h1>Comisiones de Ruta Directa</h1></div>
        <app-context-help topic="comisiones-rd" />
      </header>

        <!-- [RD.85] Los bonos se capturaban por migracion: la tabla tenia UPDATE y ningun
             INSERT. El libro pago $140,800 en bonos en 20 quincenas -- $7,040 por
             quincena, mas que la comision de varias rutas juntas. -->
        <div class="cm-padron-tit">
          <div>
            <p class="cm-eyebrow">Bonos vigentes</p>
            <p class="cm-muted cm-micro">
              Lo que se suma a la comisión cuando una ruta pasa su umbral.
              Cuelgan del <strong>tabulador vigente</strong>
              @if (bonos()[0]?.escala_desde) { (desde {{ dia(bonos()[0].escala_desde!) }}) }
              y una versión nueva los hereda.
            </p>
          </div>
          @if (puedeGestionar()) {
            <button type="button" class="cm-btn" (click)="abrirBonoAlta()">
              <i class="pi pi-plus" aria-hidden="true"></i> Nuevo bono
            </button>
          }
        </div>
        <app-comisiones-reglas-faltantes vista="bonos" />
        <!-- [RD.C3.1] Pantalla propia: sus tres estados y la rejilla en p-table, con teclado. -->
        <app-load-state [loading]="cargandoBonos()" [error]="bonosErrCarga()" (retry)="cargarBonos()"
                        errorTitle="No se pudieron leer los bonos" [isEmpty]="!bonos().length"
                        emptyIcon="pi-gift" emptyTitle="El tabulador vigente no tiene bonos"
                        emptyHint="No es que nadie cobró bono: no hay ninguno que cobrar.">
        <div class="cm-table-wrap dt-scope">
          <p-table [value]="bonos()" dataKey="id" size="small" [rowHover]="true"
                   selectionMode="single" [(selection)]="filaSel"
                   class="surf-table surf-table--plain surf-table--sticky surf-table--frozen-first dt-stack">
            <ng-template #header>
              <tr>
                <th scope="col" pSortableColumn="nombre">Bono <p-sort-icon field="nombre" /></th>
                <th scope="col" pSortableColumn="beneficiario">Para <p-sort-icon field="beneficiario" /></th>
                <th scope="col" pSortableColumn="route_code">Ruta <p-sort-icon field="route_code" /></th>
                <th scope="col">Periodo</th>
                <th scope="col">Se cumple cuando</th>
                <th scope="col" class="comm-num" pSortableColumn="monto">Paga <p-sort-icon field="monto" /></th>
                <th scope="col">Estado</th><th scope="col"><span class="sr-only">Acciones</span></th>
              </tr>
            </ng-template>
            <ng-template #body let-b>
                <tr [pSelectableRow]="b" [class.cm-fila-baja]="!b.activo">
                  <td data-label="Bono" class="cm-name">{{ b.nombre }}</td>
                  <td data-label="Para" class="cm-muted">{{ b.beneficiario }}</td>
                  <td data-label="Ruta" class="comm-num">{{ b.route_code || 'todas' }}</td>
                  <td data-label="Periodo">
                    <!-- ⚠️ El periodo se pinta SIEMPRE: es lo que impide que un bono
                         mensual entre a las dos quincenas y se pague dos veces. -->
                    <p-tag severity="secondary" [value]="b.periodo === 'mes' ? 'mensual' : 'quincenal'" />
                  </td>
                  <td data-label="Se cumple cuando" class="cm-nota">{{ reglaBono(b) }}</td>
                  <td data-label="Paga" class="comm-num cm-mono">{{ money(b.monto) }}</td>
                  <td data-label="Estado">
                    <!-- [AUD-CM.3] Un bono que paga $0 no se anuncia «activo» en verde: Bono por objetivo
                         decía «hoy vale $0» del mismo bono. Y «activo» en 17 de 17 renglones no
                         distinguía nada: va en texto; lo que se sale de lo normal, con peso. -->
                    @if (!b.activo) { <strong>apagado</strong> }
                    @else if (!pagaAlgo(b)) { <strong class="cm-aviso-txt">no paga: importe $0</strong> }
                    @else { <span class="cm-muted">activo</span> }
                  </td>
                  <td data-label="Acciones">
                    @if (puedeGestionar() && !b.grupo) {
                      <button type="button" class="cm-btn-sec cm-btn-min"
                              (click)="abrirBonoEdicion(b)">Editar</button>
                    } @else if (b.grupo) {
                      <span class="cm-muted cm-micro">en «Bono por objetivo»</span>
                    }
                  </td>
                </tr>
            </ng-template>
          </p-table>
        </div>
        </app-load-state>
        @if (bonoErr(); as e) {
          <p class="cm-err"><i class="pi pi-times-circle" aria-hidden="true"></i> {{ e }}</p>
        }
    </div>
  `,
})
export class ComisionesBonosComponent {
  private readonly api = inject(ComercialService);
  private readonly perms = inject(PermissionsService);
  private readonly toast = inject(MessageService);

  readonly tabsRD = RUTA_DIRECTA_TABS;
  readonly tabsComisiones = COMISIONES_TABS;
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
      case 'markup_pct': return 'por ciento de margen';
      case 'venta': return 'pesos de venta';
      case 'visitas': return 'visitas';
      case 'volumen': return 'unidades';
      default: return 'la marca de una persona — el umbral no decide nada';
    }
  });

  readonly bonoOk = computed(() =>
    !!this.bNombre().trim() && this.bUmbral() != null
    && this.bMonto() != null && Number(this.bMonto()) >= 0);

  /** La regla del bono en una frase, en la unidad de su métrica. */
  reglaBono(b: BonoRD): string {
    // ⚠️ Los `numeric` de Postgres llegan como STRING por JSON. `pct()` toma number, así que
    // se convierte acá: sin el `Number()` el valor sale sin formato o no tipa.
    const u = b.metrica === 'markup_pct' ? `${this.pct(Number(b.umbral))}% de margen`
      : b.metrica === 'venta' ? `${this.money(b.umbral)} de venta`
        : b.metrica === 'manual' ? 'lo marca una persona'
          : `${Number(b.umbral)} ${b.metrica}`;
    if (b.metrica === 'manual') return u;
    const cmp = b.comparador === 'gt' ? 'pasa' : 'alcanza';
    const gate = b.gate_venta_min
      ? ` · y vendió ${this.money(b.gate_venta_min)} o más` : '';
    return `${cmp} ${u}${gate}`;
  }

  /** `[RD.C3.1]` La lectura, aparte del error del diálogo: uno no debe tapar al otro. */
  readonly cargandoBonos = signal(true);
  readonly bonosErrCarga = signal<string | null>(null);
  /** La fila con el cursor del teclado (`pSelectableRow`). */
  filaSel: BonoRD | null = null;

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
    this.bonoEditando.set(null); this.bonoErr.set(null);
    this.bNombre.set(''); this.bBenef.set('chofer'); this.bPeriodo.set('quincena');
    this.bRuta.set(null); this.bMetrica.set('venta'); this.bComp.set('gte');
    this.bUmbral.set(null); this.bGate.set(null); this.bMonto.set(null); this.bActivo.set(true);
    this.bonoAbierto.set(true);
  }

  abrirBonoEdicion(b: BonoRD): void {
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
      this.bonoErr.set(e?.error?.message ?? 'No se pudo guardar el bono.');
    };
    const comun = {
      nombre: this.bNombre().trim(), metrica: this.bMetrica(), comparador: this.bComp(),
      umbral: Number(this.bUmbral()), monto: Number(this.bMonto()),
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
