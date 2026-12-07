import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputNumberModule } from 'primeng/inputnumber';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { ToastModule } from 'primeng/toast';
import { MessageService } from 'primeng/api';
import { BILLETES_MXN, MONEDAS_MXN, valorDePiezas, type CajaChica, type GastoPorEntrar } from '@megadulces/contracts';
import { LoadStateComponent } from '../../../../shared/components/load-state/load-state.component';
import { MetricStripComponent, type MetricStripItem } from '../../../../shared/components/metric-strip/metric-strip.component';
import { FreshnessPillComponent } from '../../../../shared/components/freshness-pill/freshness-pill.component';
import { PageTabsComponent } from '../../../../shared/components/page-tabs/page-tabs.component';
import { ContextHelpComponent } from '../../../../shared/context-help/context-help.component';
import { SucursalPipe } from '../../../../shared/pipes/sucursal.pipe';
import { CAJA_TABS } from '../../caja-tabs';
import { LibroEfectivoService } from '../../libro-efectivo.service';
import { motivoHttp } from '../../../almacen/shared/http-motivo';
import { money } from '../../../../shared/util';

/**
 * `[LE.E2]` — **Cajas chicas**: el efectivo de cada sucursal, y el acto que lo pone a trabajar.
 *
 * ⛔⛔ **Por qué esta pantalla existe y no es un arqueo.** El libro dice que la caja de una sucursal
 * tiene cero **porque nunca la miró**, no porque falte el dinero. Si la primera cuenta entrara como
 * arqueo, nacería una diferencia a nombre de quien contó, por el efectivo que la tienda siempre
 * tuvo. La primera cuenta ABRE la caja; de la segunda en adelante son arqueos.
 *
 * ⭐ Y es lo que destraba el gasto: una caja en cero no puede gastar (la base no deja que el
 * efectivo quede en negativo), así que mientras una caja no se abra, lo que esa sucursal gasta no
 * puede entrar al libro.
 *
 * ── La ficha (`diseno` §0b), contestada antes de la plantilla ────────────────────────────────
 * 1. **Qué ve y en qué orden:** arriba el veredicto («Siete cajas sin abrir») y tres cifras: las
 *    que faltan, el efectivo de las abiertas y las que nunca se contaron. Abajo, una fila por
 *    sucursal **por nombre**, con las que piden trabajo PRIMERO.
 * 2. **Qué no ve:** el mayor de la caja, los asientos, el nombre de ninguna cuenta. El desglose se
 *    teclea al abrir y después vive en el movimiento, no acá.
 * 3. **Accesibilidad:** un clic para abrir una caja. Lo que no se sabe dice «—», nunca cero. En el
 *    teléfono la tabla se apila, los campos traen teclado numérico y el botón queda abajo.
 * 4. **Ligada a:** la apertura **queda por autorizar** y la firma otra persona desde Captura; y lo
 *    que abre es lo que permite que el gasto de esa sucursal entre al libro.
 * 5. **La debe ver este proceso:** sí — es el circuito del efectivo, con las mismas claves que
 *    Caja General, y por eso vive como una pestaña más de Caja.
 *
 * **La pregunta, una:** ¿en qué estado está la caja chica de cada sucursal?
 *
 * **Jerarquía (Q.5):** primario = cuántas faltan por abrir; secundario = el efectivo de cada caja;
 * terciario = el fondo y la fecha del último conteo.
 *
 * ⭐ **Se teclean PIEZAS, no un importe** (`diseno` §3a: derivar antes que preguntar): el total lo
 * saca el mismo primitivo que usa el servidor, así nadie cuadra dos números a mano y el desglose
 * nunca queda sin dato.
 */
@Component({
  selector: 'app-finanzas-cajas-chicas',
  standalone: true,
  imports: [
    FormsModule, ButtonModule, DialogModule, InputNumberModule, TableModule, TagModule, ToastModule,
    LoadStateComponent, MetricStripComponent, FreshnessPillComponent, PageTabsComponent, SucursalPipe, ContextHelpComponent,
  ],
  providers: [MessageService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-toast />
    <div class="surf-page cc-page">
      <header class="surf-page-head">
        <div class="surf-page-head-text">
          <h1 class="surf-page-title">Cajas chicas <app-context-help topic="cajas-chicas" /></h1>
          <p class="surf-page-sub">El efectivo de cada sucursal.</p>
        </div>
        <div class="cc-head-actions">
          <app-freshness-pill measures="fetch" [since]="cargadoEn()" />
          <button pButton type="button" class="p-button-sm p-button-text" [disabled]="cargando()" (click)="cargar()"
                  aria-label="Volver a leer">
            <span class="p-button-icon pi pi-refresh" aria-hidden="true"></span>
          </button>
        </div>
      </header>
      <app-page-tabs [tabs]="tabs" />

      <section class="cc-body">
        <app-load-state [loading]="cargando()" [error]="error()" [skeletonRows]="9"
          [isEmpty]="!cargando() && !error() && !cajas().length"
          errorTitle="No se pudieron leer las cajas" emptyTitle="Sin cajas"
          emptyHint="Ninguna sucursal tiene caja chica todavía." (retry)="cargar()"></app-load-state>

        @if (!cargando() && !error() && cajas().length) {
          <p class="cc-veredicto" role="status">{{ veredicto() }}</p>
          <app-metric-strip [items]="cifras()" [instant]="true" ariaLabel="Estado de las cajas chicas" />

          <div class="dt-scope">
            <p-table [value]="filas()" size="small" class="dt-stack surf-table surf-table--plain surf-table--sticky cc-table">
              <ng-template #header>
                <tr>
                  <th scope="col">Sucursal</th>
                  <th scope="col">Estado</th>
                  <th scope="col" class="comm-num">Efectivo</th>
                  <th scope="col" class="comm-num">Fondo</th>
                  <th scope="col" class="comm-num">Gasto por entrar</th>
                  <th scope="col">Último conteo</th>
                  <th scope="col"><span class="sr-only">Acción</span></th>
                </tr>
              </ng-template>
              <ng-template #body let-c>
                <tr>
                  <td role="cell" data-label="Sucursal"><span class="cc-strong">{{ c.sucursal | sucursal }}</span></td>
                  <td role="cell" data-label="Estado">
                    @if (c.abierta_el) {
                      <p-tag value="Abierta" severity="secondary" />
                      <span class="cc-muted">desde {{ dia(c.abierta_el) }}</span>
                    } @else {
                      <p-tag value="Sin abrir" severity="warn" />
                    }
                  </td>
                  <td role="cell" data-label="Efectivo" class="comm-num">
                    @if (c.abierta_el) { <span class="cc-strong">{{ pesos(c.saldo_minor) }}</span> }
                    @else { <span class="cc-sindato">—</span> }
                  </td>
                  <td role="cell" data-label="Fondo" class="comm-num">
                    @if (c.fondo_minor) { {{ pesos(c.fondo_minor) }} }
                    @else { <span class="cc-sindato">Sin dato</span> }
                  </td>
                  <td role="cell" data-label="Gasto por entrar" class="comm-num">
                    @if (porEntrar(c.sucursal); as g) {
                      <div class="cc-strong">{{ pesos(g.monto_minor) }}</div>
                      <div class="cc-muted">{{ g.salidas }} {{ g.salidas === 1 ? 'salida' : 'salidas' }}</div>
                    } @else if (gastosLeidos()) { <span class="cc-sindato">—</span> }
                    @else { <span class="cc-sindato">Sin dato</span> }
                  </td>
                  <td role="cell" data-label="Último conteo">
                    @if (c.ultimo_arqueo) { {{ dia(c.ultimo_arqueo) }} }
                    @else { <span class="cc-sindato">—</span> }
                  </td>
                  <td role="cell" data-label="Acción" class="cc-accion">
                    @if (!c.abierta_el) {
                      <button pButton type="button" class="p-button-sm" (click)="abrir(c)">Abrir caja</button>
                    } @else if (porEntrar(c.sucursal)) {
                      <button pButton type="button" class="p-button-sm" [disabled]="asentando() === c.sucursal"
                              (click)="asentar(c)">Asentar gastos</button>
                    }
                  </td>
                </tr>
              </ng-template>
            </p-table>
          </div>
          <p class="cc-nota">El efectivo es el billete contado. El gasto por entrar va con impuestos: es lo que se pagó.</p>
        }
      </section>

      <p-dialog [visible]="laQueAbro() !== null" (visibleChange)="cerrar($event)" [modal]="true" [draggable]="false"
                [style]="{ width: '34rem' }" [header]="tituloDialogo()">
        @if (laQueAbro(); as c) {
          <p class="cc-dlg-ayuda">Cuenta el efectivo que hay ahora y captura cuántas piezas de cada una.</p>

          <div class="cc-total" role="status">
            <span class="cc-total-rotulo">Total contado</span>
            <strong class="cc-total-cifra">{{ pesos(contadoMinor().toString()) }}</strong>
          </div>

          <h3 class="cc-h3">Billetes</h3>
          <div class="cc-rejilla">
            @for (d of billetes; track d.key) {
              <label class="cc-campo">
                <span class="cc-campo-rotulo">{{ d.label }}</span>
                <p-inputnumber [ngModel]="piezas()[d.key] ?? null" (ngModelChange)="poner(d.key, $event)"
                  [min]="0" [max]="99999" [useGrouping]="false" inputId="cc-{{ d.key }}"
                  [inputStyle]="{ width: '100%' }" [ariaLabel]="'Piezas de ' + d.label" />
              </label>
            }
          </div>

          <h3 class="cc-h3">Monedas</h3>
          <div class="cc-rejilla">
            @for (d of monedas; track d.key) {
              <label class="cc-campo">
                <span class="cc-campo-rotulo">{{ d.label }}</span>
                <p-inputnumber [ngModel]="piezas()[d.key] ?? null" (ngModelChange)="poner(d.key, $event)"
                  [min]="0" [max]="99999" [useGrouping]="false" inputId="cc-{{ d.key }}"
                  [inputStyle]="{ width: '100%' }" [ariaLabel]="'Monedas de ' + d.label" />
              </label>
            }
          </div>

          <p class="cc-dlg-nota">La firma la da otra persona desde Captura.</p>

          <ng-template #footer>
            <button pButton type="button" class="p-button-text" (click)="cerrar(false)">Cancelar</button>
            <button pButton type="button" [disabled]="!hayQueAbrir() || enviando()" (click)="confirmar(c)">
              Enviar a autorizar
            </button>
          </ng-template>
        }
      </p-dialog>
    </div>
  `,
  styles: [`
    :host { display: block; }
    .cc-head-actions { display: flex; align-items: center; gap: var(--sp-2); }
    .cc-body { display: block; }
    .cc-veredicto { margin: var(--sp-3) 0 var(--sp-2); font-size: var(--fs-lg); font-weight: 600; color: var(--text-main); }
    .cc-strong { font-weight: 600; color: var(--text-main); }
    .cc-muted { color: var(--text-muted); font-size: var(--fs-sm); margin-inline-start: var(--sp-2); }
    .cc-sindato { color: var(--text-faint); }
    .cc-nota { margin-top: var(--sp-2); color: var(--text-muted); font-size: var(--fs-sm); }
    .cc-accion { text-align: right; }
    .cc-dlg-ayuda { margin: 0 0 var(--sp-3); color: var(--text-muted); }
    .cc-total { display: flex; align-items: baseline; justify-content: space-between; gap: var(--sp-3);
      padding: var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-lg); margin-bottom: var(--sp-4); }
    .cc-total-rotulo { color: var(--text-muted); font-size: var(--fs-sm); }
    .cc-total-cifra { font-size: var(--fs-2xl); font-weight: 700; font-variant-numeric: tabular-nums; color: var(--text-main); }
    .cc-h3 { margin: var(--sp-3) 0 var(--sp-2); font-size: var(--fs-sm); font-weight: 600; color: var(--text-muted); }
    .cc-rejilla { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--sp-2); }
    .cc-campo { display: flex; flex-direction: column; gap: var(--sp-1); }
    .cc-campo-rotulo { font-size: var(--fs-sm); color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .cc-dlg-nota { margin: var(--sp-4) 0 0; color: var(--text-muted); font-size: var(--fs-sm); }
    @media (max-width: 30rem) { .cc-rejilla { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
    @media (pointer: coarse) { .cc-accion button { min-height: 44px; } }
  `],
})
export class FinanzasCajasChicasComponent {
  private readonly api = inject(LibroEfectivoService);
  private readonly avisos = inject(MessageService);
  private readonly destroyRef = inject(DestroyRef);

  readonly tabs = CAJA_TABS;
  readonly billetes = BILLETES_MXN;
  readonly monedas = MONEDAS_MXN;

  readonly cajas = signal<CajaChica[]>([]);
  readonly cargando = signal(true);
  readonly error = signal<string | null>(null);
  readonly cargadoEn = signal<number | null>(null);

  readonly gastos = signal<GastoPorEntrar[]>([]);
  readonly gastosLeidos = signal(false);
  readonly asentando = signal<string | null>(null);

  readonly laQueAbro = signal<CajaChica | null>(null);
  readonly piezas = signal<Record<string, number>>({});
  readonly enviando = signal(false);

  constructor() { this.cargar(); }

  /** Las que piden trabajo primero; dentro de cada grupo, por sucursal. */
  readonly filas = computed(() => [...this.cajas()].sort((a, b) =>
    Number(!!a.abierta_el) - Number(!!b.abierta_el) || a.sucursal.localeCompare(b.sucursal)));

  readonly sinAbrir = computed(() => this.cajas().filter((c) => !c.abierta_el));
  readonly abiertas = computed(() => this.cajas().filter((c) => !!c.abierta_el));
  readonly sinConteo = computed(() => this.cajas().filter((c) => !c.ultimo_arqueo));
  readonly efectivo = computed(() => this.abiertas().reduce((s, c) => s + BigInt(c.saldo_minor || '0'), 0n));

  readonly veredicto = computed(() => {
    const faltan = this.sinAbrir().length;
    const total = this.cajas().length;
    if (faltan === 0) return `Las ${total} cajas están abiertas.`;
    if (faltan === total) return `Ninguna de las ${total} cajas está abierta. Mientras no se abran, lo que gasta cada sucursal no entra.`;
    return `${faltan} de ${total} cajas sin abrir. Mientras no se abran, lo que gastan esas sucursales no entra.`;
  });

  readonly cifras = computed<MetricStripItem[]>(() => [
    { label: 'Cajas sin abrir', value: this.sinAbrir().length },
    { label: 'Efectivo en las cajas abiertas', value: Number(this.efectivo()) / 100, format: 'currency', sub: 'billete contado, no lleva impuestos' },
    { label: 'Cajas sin ningún conteo', value: this.sinConteo().length },
  ]);

  /**
   * ⛔ Las piezas vivas se definen UNA vez (`vivas()`) y de ahí las leen el total y lo que se
   * manda. Con dos definiciones, aflojar una no cambia ningún veredicto y nadie se entera.
   * ⭐ El total NO se teclea: lo saca el mismo primitivo que usa el servidor. Si el desglose trae
   * algo que no es una pieza, devuelve cero en vez de inventar un monto.
   */
  readonly vivas = computed<Record<string, number>>(() =>
    Object.fromEntries(Object.entries(this.piezas()).filter(([, n]) => n > 0)));

  readonly contadoMinor = computed(() => {
    try { return valorDePiezas(this.vivas()); } catch { return 0n; }
  });

  /** ⛔ El literal `0n` NO existe en una plantilla de Angular: la comparación vive acá. */
  readonly hayQueAbrir = computed(() => this.contadoMinor() > 0n);

  readonly tituloDialogo = computed(() => {
    const c = this.laQueAbro();
    return c ? `Abrir la caja de ${c.name.replace(/^Caja chica · /, '')}` : 'Abrir caja';
  });

  pesos(minor: string | null): string { return money(Number(minor ?? 0) / 100); }
  dia(v: string): string { const [a, m, d] = v.split('-'); return `${d}/${m}/${a}`; }

  cargar(): void {
    this.cargando.set(true);
    this.error.set(null);
    this.api.cajasChicas().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => { this.cajas.set(r ?? []); this.cargadoEn.set(Date.now()); this.cargando.set(false); this.cargarGastos(); },
      error: (e) => { this.error.set(motivoHttp(e, 'leer las cajas')); this.cargando.set(false); },
    });
  }

  /**
   * ⛔ Se lee aparte de las cajas, y su fallo NO tumba la pantalla: sin este dato las cajas se
   * siguen viendo y la columna dice «Sin dato» — que no es lo mismo que «no hay gasto por entrar».
   */
  cargarGastos(): void {
    this.api.gastosPorEntrar().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (g) => { this.gastos.set(g ?? []); this.gastosLeidos.set(true); },
      error: () => { this.gastos.set([]); this.gastosLeidos.set(false); },
    });
  }

  /** Lo que espera entrar en esa caja, o `null` si no hay nada (o si no se pudo leer). */
  porEntrar(sucursal: string): GastoPorEntrar | null {
    return this.gastos().find((g) => g.sucursal === sucursal && g.salidas > 0) ?? null;
  }

  asentar(c: CajaChica): void {
    if (this.asentando()) return;
    this.asentando.set(c.sucursal); // deshabilita en el primer clic, antes de esperar respuesta
    this.api.asentarGastos(c.sucursal).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.asentando.set(null);
        const partes = [`${r.asentados} ${r.asentados === 1 ? 'gasto entró' : 'gastos entraron'} por ${this.pesos(r.monto_minor)}`];
        if (r.sin_regla.length) partes.push(`${r.sin_regla.length} con fecha posterior a hoy no entraron`);
        if (r.a_la_cola) partes.push(`${r.a_la_cola} esperan revisión`);
        this.avisos.add({ severity: r.asentados ? 'success' : 'info', summary: c.name.replace(/^Caja chica · /, ''),
          detail: partes.join('. ') + '.' });
        this.cargar();
      },
      error: (e) => {
        this.asentando.set(null);
        this.avisos.add({ severity: 'error', summary: 'No entraron los gastos', detail: motivoHttp(e, 'asentar los gastos') });
      },
    });
  }

  abrir(c: CajaChica): void { this.piezas.set({}); this.laQueAbro.set(c); }

  cerrar(abierto: boolean): void { if (!abierto) { this.laQueAbro.set(null); this.piezas.set({}); } }

  poner(key: string, n: number | null): void {
    this.piezas.update((p) => ({ ...p, [key]: Number.isSafeInteger(n) && (n as number) > 0 ? (n as number) : 0 }));
  }

  confirmar(c: CajaChica): void {
    if (this.enviando()) return;
    this.enviando.set(true); // deshabilita en el primer clic, antes de esperar respuesta
    const vivas = this.vivas();
    const minor = this.contadoMinor();
    const hoy = new Date();
    const fecha = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`;
    this.api.abrirCajaChica({
      sucursal: c.sucursal,
      nombre_sucursal: c.name.replace(/^Caja chica · /, ''),
      contado_en_pesos: (Number(minor) / 100).toFixed(2),
      piezas: vivas,
      fecha,
    }, crypto.randomUUID()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (r) => {
        this.enviando.set(false);
        this.laQueAbro.set(null);
        this.piezas.set({});
        if (r.estado === 'por_autorizar') {
          this.avisos.add({ severity: 'success', summary: 'Enviado a autorizar',
            detail: `${this.pesos(r.contado_minor)} de ${c.name.replace(/^Caja chica · /, '')}. Falta la firma de otra persona.` });
        } else if (r.estado === 'contada_en_cero') {
          this.avisos.add({ severity: 'info', summary: 'Se contó en cero', detail: 'La caja queda igual. Vuelve a contarla cuando tenga efectivo.' });
        } else {
          this.avisos.add({ severity: 'info', summary: 'Ya estaba abierta', detail: `Se abrió el ${this.dia(r.abierta_el)}. Lo que sigue es un conteo.` });
        }
        this.cargar();
      },
      error: (e) => {
        this.enviando.set(false);
        this.avisos.add({ severity: 'error', summary: 'No se abrió la caja', detail: motivoHttp(e, 'abrir la caja') });
      },
    });
  }
}
