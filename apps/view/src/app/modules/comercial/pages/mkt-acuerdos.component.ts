import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { ToastModule } from 'primeng/toast';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { MessageService } from 'primeng/api';

import { AuthService } from '../../../core/services/auth.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { PageTabsComponent } from '../../../shared/components/page-tabs/page-tabs.component';
import { SegmentedComponent, SegOption } from '../../../shared/components/segmented/segmented.component';
import { MetricStripComponent, MetricStripItem } from '../../../shared/components/metric-strip/metric-strip.component';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { PROMOS_TABS } from '../promos-tabs';
import { PromoAgreementsService, AcuerdoResumen, CanalExpediente, ResumenAcuerdos } from '../promo-agreements.service';
import {
  PESTANAS,
  contarPorPestana,
  ordenarPestana,
  pestanaDe,
  vigenciaCorta,
  motivoDelError,
  ETIQUETA_ETAPA,
  TONO_ETAPA,
  type PestanaBandeja,
} from '../mkt-acuerdos-ciclo';

/**
 * `[MKT.1]` · `[MKT.40]` — **Promociones con proveedor: la bandeja.**
 *
 * ── Qué contesta ─────────────────────────────────────────────────────────────────────────────
 * «¿Cómo van las promociones con proveedor, y quién me debe la prueba de que cumplió?». Abre en
 * **Activas** (lo que corre hoy); «Esperando al proveedor» —lo que ya terminó y el proveedor no
 * ha cumplido— va en el resumen de arriba con la más vieja, porque es dinero que se pierde si
 * nadie lo sigue. Cada fila abre su **expediente** (`/mkt/acuerdos/:id`), donde vive el ciclo.
 *
 * ── Lo que NO está todavía, y se dice ─────────────────────────────────────────────────────────
 * «Lo vendido» por promoción es `[MKT.33]`/`[MKT.36]` (sin construir). No se dibuja una columna
 * de guiones: se dice en una línea y se manda al Ranking, donde hoy sí se calcula (ADR-056).
 *
 * ── Dos audiencias, una pantalla ─────────────────────────────────────────────────────────────
 * Mercadotecnia ve la bandeja; la plaza ve «Mi plaza» y sube su evidencia. El recorte de QUÉ
 * plazas ve cada quien y del DINERO lo hace el servidor (ADR-050); aquí sólo se elige qué dibujar.
 */
@Component({
  selector: 'app-mkt-acuerdos',
  standalone: true,
  imports: [
    CommonModule, FormsModule, RouterLink, ButtonModule, TableModule, TagModule, ToastModule,
    DialogModule, InputTextModule, PageTabsComponent, SegmentedComponent, MetricStripComponent,
    LoadStateComponent, FreshnessPillComponent, SucursalPipe,
  ],
  providers: [MessageService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="surf-page in">
      <p-toast></p-toast>
      <app-page-tabs [tabs]="promoTabs" variant="menu" ariaLabel="Secciones de Mercadotecnia" />

      <header class="surf-page-head">
        <div class="surf-page-head-text">
          <h1>Acuerdos con proveedor</h1>
          <p class="surf-page-sub">Cómo van las promociones con proveedor y lo que cada uno prometió a cambio</p>
        </div>
        <div class="ac-head-actions">
          <app-freshness-pill measures="fetch" [since]="cargadoAt()" [staleAfterSec]="900" />
          @if (puedeAmbas()) {
            <app-segmented [options]="vistas" [value]="vista()" (valueChange)="vista.set($event)" ariaLabel="Vista del módulo" />
          }
          @if (gestiona() && vista() === 'tablero') {
            <a pButton routerLink="/mkt/acuerdos/nueva" class="p-button-sm">
              <span class="p-button-icon p-button-icon-left pi pi-plus" aria-hidden="true"></span>
              <span class="p-button-label">Nueva promoción</span>
            </a>
          }
        </div>
      </header>

      <!-- ══════════════════ BANDEJA (Mercadotecnia) ══════════════════ -->
      @if (vista() === 'tablero') {
        <app-metric-strip [items]="kpis()" />

        <div class="ac-barra">
          <app-segmented [options]="opcionesPestana()" [value]="pestana()" (valueChange)="pestana.set($any($event))"
                         ariaLabel="Etapa de la promoción" />
          <p class="ac-nota">
            Lo vendido por promoción todavía no se calcula aquí.
            <a routerLink="/mkt/ranking">Consúltalo en el Ranking</a>.
          </p>
        </div>

        <app-load-state [loading]="cargando() && !cargado()" [error]="errorCarga()" [isEmpty]="cargado() && !filas().length"
                        [emptyTitle]="vacioTitulo()" [emptyHint]="vacioPista()" emptyIcon="pi-file-edit"
                        (retry)="recargar()">
          <!-- Hasta 8 columnas: en un contenedor angosto cada promoción se apila como ficha (dt-stack + dt-scope, dense-table.css). -->
          <div class="dt-scope">
          <p-table [value]="filas()" class="dt-stack" styleClass="p-datatable-sm surf-table" [rowHover]="true"
                   [scrollable]="true" scrollHeight="flex" [paginator]="filas().length > 25" [rows]="25">
            <ng-template #header>
              <tr>
                <th scope="col">Folio</th>
                <th scope="col">Proveedor</th>
                <th scope="col">Mecánica</th>
                <th scope="col">Vigencia</th>
                @if (pestana() === 'esperando') { <th scope="col" class="ac-num">Días esperando</th> }
                <th scope="col" class="ac-num">Plazas con evidencia</th>
                @if (veDinero()) { <th scope="col" class="ac-num" pSortableColumn="monto">Monto pactado, sin IVA <p-sort-icon field="monto" /></th> }
                <th scope="col">Etapa</th>
              </tr>
            </ng-template>
            <ng-template #body let-a>
              <tr class="ac-fila" tabindex="0" (click)="abrir(a)" (keydown.enter)="abrir(a)"
                  [attr.aria-label]="'Abrir ' + (a.folio || 'borrador') + ' de ' + a.proveedor">
                <td class="ac-mono" data-label="Folio" role="cell">
                  @if (a.folio) { {{ a.folio }} } @else { <span class="ac-sin-dato">Sin folio · continuar</span> }
                </td>
                <td class="ac-prov" data-label="Proveedor" role="cell">{{ a.proveedor }}</td>
                <td class="ac-mec" data-label="Mecánica" role="cell">{{ primeraMecanica(a.mecanica) }}</td>
                <td class="ac-vig" data-label="Vigencia" role="cell">{{ vigencia(a) }}</td>
                @if (pestana() === 'esperando') {
                  <td class="ac-num ac-dias" data-label="Días esperando" role="cell">{{ a.dias_esperando ?? '—' }}</td>
                }
                <td class="ac-num" data-label="Plazas con evidencia" role="cell">
                  @if (a.canales_total) {
                    <span [class.ac-falta]="enRiesgo(a)">{{ a.canales_con_evidencia }} / {{ a.canales_total }}</span>
                  } @else { <span class="ac-sin-dato">sin canales</span> }
                </td>
                @if (veDinero()) {
                  <td class="ac-num" data-label="Monto pactado, sin IVA" role="cell">
                    <!-- «null» = te toca verlo y NO se pactó monto. Nunca $0 (ADR-056). -->
                    @if (a.monto === null || a.monto === undefined) { <span class="ac-sin-dato">sin monto</span> }
                    @else { {{ a.monto | currency:'MXN':'symbol-narrow':'1.2-2' }} }
                  </td>
                }
                <td data-label="Etapa" role="cell"><p-tag [value]="etiqueta(a)" [severity]="tono(a)"></p-tag></td>
              </tr>
            </ng-template>
            <!-- Contrato de tabla (T.2): el total de lo que se ve en la pestaña, todas las páginas. Lo que no pactó monto se
                 cuenta aparte, nunca como cero. -->
            <ng-template #footer>
              @if (veDinero()) {
                <tr class="ac-total">
                  <td [attr.colspan]="pestana() === 'esperando' ? 6 : 5">
                    Total · {{ filas().length }} {{ filas().length === 1 ? 'promoción' : 'promociones' }}@if (pie().sinMonto) { <small class="ac-sin-dato"> · {{ pie().sinMonto }} sin monto</small> }
                  </td>
                  <td class="ac-num">
                    @if (pie().conMonto) { {{ pie().pesos | currency:'MXN':'symbol-narrow':'1.2-2' }} } @else { <span class="ac-sin-dato">sin monto</span> }
                  </td>
                  <td></td>
                </tr>
              }
            </ng-template>
          </p-table>
          <!-- Apilada (dense-table.css), la tabla esconde su pie: el mismo total se dice aquí, sólo a ese ancho. -->
          @if (veDinero() && filas().length) {
            <p class="ac-total-angosto">
              <span>Total · {{ filas().length }} {{ filas().length === 1 ? 'promoción' : 'promociones' }}@if (pie().sinMonto) { <small class="ac-sin-dato"> · {{ pie().sinMonto }} sin monto</small> }</span>
              <span class="ac-num">@if (pie().conMonto) { {{ pie().pesos | currency:'MXN':'symbol-narrow':'1.2-2' }} } @else { <span class="ac-sin-dato">sin monto</span> }</span>
            </p>
          }
          </div>
        </app-load-state>
      }

      <!-- ══════════════════ MI PLAZA (sólo lo que le toca ejecutar) ══════════════════ -->
      @if (vista() === 'plaza') {
        @if (!miPlaza()) {
          <div class="comm-empty">
            <div class="comm-empty-icon"><i class="pi pi-map-marker" aria-hidden="true"></i></div>
            <h3>Sin sucursal asignada</h3>
            <p>Tu usuario no tiene una sucursal asignada, así que no se puede saber qué expediente
               te toca. Pídeselo a quien administra los accesos.</p>
          </div>
        } @else {
          <p class="ac-plaza-head">
            Acuerdos que corren en <strong>{{ miPlaza() | sucursal }}</strong> — sube la foto de la exhibición
            armada para cerrar tu expediente.
          </p>
          <app-load-state [loading]="cargando() && !cargado()" [error]="errorCarga()" [isEmpty]="cargado() && !mios().length"
                          emptyTitle="Nada pendiente" emptyHint="No hay acuerdos corriendo en tu plaza ahora mismo."
                          emptyIcon="pi-check-circle" (retry)="recargar()">
            <p-table [value]="mios()" styleClass="p-datatable-sm surf-table" [scrollable]="true" scrollHeight="flex">
              <ng-template #header>
                <tr>
                  <th scope="col">Proveedor</th>
                  <th scope="col">Qué hay que hacer</th>
                  <th scope="col">Cajas</th>
                  <th scope="col">Vigencia</th>
                  <th scope="col" class="ac-num">Evidencia</th>
                  <th scope="col"><span class="sr-only">Acciones</span></th>
                </tr>
              </ng-template>
              <ng-template #body let-m>
                <tr>
                  <td class="ac-prov">{{ m.acuerdo.proveedor }}</td>
                  <td class="ac-mec">{{ primeraMecanica(m.acuerdo.mecanica) }}</td>
                  <td>{{ m.canal.cajas_texto || '—' }}</td>
                  <td class="ac-vig">{{ vigencia(m.acuerdo) }}</td>
                  <td class="ac-num">
                    <span [class.ac-falta]="!m.canal.completo">{{ m.canal.evidence_count }} / {{ m.canal.evidence_required }}</span>
                  </td>
                  <td>
                    @if (puedeSubir()) {
                      <button pButton size="small" [text]="true" (click)="pedirEvidencia(m.canal)">Subir evidencia</button>
                    }
                  </td>
                </tr>
              </ng-template>
            </p-table>
          </app-load-state>
        }
      }

      <!-- ───────── Subir evidencia de plaza ([MKT.1], por enlace) ───────── -->
      <p-dialog [(visible)]="dialogoAbierto" [modal]="true" [style]="{ width: '30rem' }" header="Subir evidencia de ejecución">
        <div class="ac-form">
          <p class="ac-form-ctx">
            Plaza <strong>{{ canalActivo()?.warehouse_code | sucursal }}</strong> ·
            lleva {{ canalActivo()?.evidence_count }} de {{ canalActivo()?.evidence_required }}
          </p>
          <label for="ev-nombre">Nombre del archivo</label>
          <input pInputText id="ev-nombre" [(ngModel)]="evNombre" placeholder="exhibicion-armada.jpg" />
          <label for="ev-url">Enlace</label>
          <input pInputText id="ev-url" [(ngModel)]="evUrl" placeholder="https://…" />
          <label for="ev-nota">Nota (opcional)</label>
          <input pInputText id="ev-nota" [(ngModel)]="evNota" />
        </div>
        <ng-template #footer>
          <button pButton [text]="true" severity="secondary" (click)="dialogoAbierto = false">Cancelar</button>
          <button pButton (click)="confirmarEvidencia()" [disabled]="!evNombre.trim() || !evUrl.trim()">Subir</button>
        </ng-template>
      </p-dialog>
    </div>
  `,
  styles: [`
    :host { display: block; container-type: inline-size; }
    @container (max-width: 40rem) { .ac-barra { flex-direction: column; align-items: flex-start; } .ac-mec { max-width: 12rem; } }
    .ac-head-actions { display: flex; align-items: center; gap: .5rem; flex-wrap: wrap; }
    .ac-barra { display: flex; align-items: center; justify-content: space-between; gap: .75rem; flex-wrap: wrap; margin: 1rem 0 .75rem; }
    .ac-nota { margin: 0; font-size: var(--fs-sm); color: var(--fg-2, var(--text-muted)); }
    .ac-mono { font-family: var(--font-mono, monospace); white-space: nowrap; }
    .ac-num { text-align: right; font-variant-numeric: tabular-nums; }
    .ac-total td { font-weight: 600; border-top: 1px solid var(--border-color); }
    .ac-total-angosto { display: none; }
    @container densetable (max-width: 34rem) {
      .ac-total-angosto { display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: var(--sp-1) var(--sp-3); margin: 0; padding: var(--sp-2) var(--sp-1); border-top: 2px solid var(--border-color); font-weight: 600; }
    }
    .ac-dias { font-weight: 600; }
    .ac-prov { font-weight: 600; }
    .ac-mec { max-width: 26rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .ac-vig { white-space: nowrap; font-variant-numeric: tabular-nums; }
    .ac-falta { color: var(--warn-fg); font-weight: 600; }
    .ac-sin-dato { color: var(--fg-3, var(--text-muted)); font-style: italic; }
    .ac-fila { cursor: pointer; }
    .ac-fila:focus-visible { outline: 2px solid var(--action); outline-offset: -2px; }
    .ac-plaza-head { margin: 0 0 .75rem; font-size: var(--fs-body); }
    .ac-form { display: grid; gap: .375rem; }
    .ac-form label { font-size: var(--fs-xs); color: var(--fg-2, var(--text-muted)); margin-top: .5rem; }
    .ac-form-ctx { margin: 0 0 .5rem; font-size: var(--fs-sm); color: var(--fg-2, var(--text-muted)); }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
  `],
})
export class MktAcuerdosComponent {
  readonly promoTabs = PROMOS_TABS;
  private readonly svc = inject(PromoAgreementsService);
  private readonly toast = inject(MessageService);
  private readonly auth = inject(AuthService);
  private readonly perms = inject(PermissionsService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  readonly vistas = [
    { label: 'Bandeja', value: 'tablero' },
    { label: 'Mi plaza', value: 'plaza' },
  ];

  // ── Quién mira ────────────────────────────────────────────────────────────
  readonly gestiona = computed(() => this.perms.has(Permission.MKT_AGREEMENTS_GESTIONAR));
  /** `MKT_AGREEMENTS_GESTIONAR` es la única clave que ve el dinero (el servidor omite `monto` sin ella). */
  readonly veDinero = this.gestiona;
  readonly puedeSubir = computed(() => this.perms.has(Permission.MKT_AGREEMENT_EVIDENCE_SUBIR));
  private readonly puedeTablero = computed(() => this.perms.has(Permission.MKT_AGREEMENTS_VER) || this.gestiona());
  readonly puedeAmbas = computed(() => this.puedeTablero() && this.puedeSubir());
  readonly miPlaza = computed(() => this.auth.user()?.warehouse_code ?? null);

  /** Quien sólo sube evidencia arranca en su plaza, no en una bandeja que verá recortada. */
  readonly vista = signal<string>(this.puedeTablero() ? 'tablero' : 'plaza');
  /** `[PAM.1.5]` R1.1 El calendario abre la bandeja con su pestaña puesta (`?pestana=`); sin una válida, Activas. */
  readonly pestana = signal<PestanaBandeja>(this.pestanaDeLaDireccion());

  // ── Estado ────────────────────────────────────────────────────────────────
  readonly acuerdos = signal<AcuerdoResumen[]>([]);
  readonly mios = signal<{ acuerdo: AcuerdoResumen; canal: CanalExpediente }[]>([]);
  readonly cargando = signal(false);
  readonly cargado = signal(false);
  readonly errorCarga = signal<string | null>(null);
  /** Hora del navegador en que se pidió la lista: «cargado hace N», no la edad del dato. */
  readonly cargadoAt = signal<Date | null>(null);
  private readonly resumen = signal<ResumenAcuerdos | null>(null);

  dialogoAbierto = false;
  readonly canalActivo = signal<CanalExpediente | null>(null);
  evNombre = '';
  evUrl = '';
  evNota = '';

  constructor() {
    effect(() => { this.vista(); this.recargar(); });
  }

  recargar(): void {
    this.cargando.set(true);
    this.cargado.set(false);
    this.errorCarga.set(null);
    if (this.vista() === 'tablero') {
      this.svc.listar().subscribe({
        next: (r) => { this.acuerdos.set(r); this.cargadoAt.set(new Date()); this.cargando.set(false); this.cargado.set(true); },
        error: (e) => { this.cargando.set(false); this.errorCarga.set(motivoDelError(e, 'No se pudieron cargar las promociones.')); },
      });
      this.svc.resumen().subscribe({ next: (r) => this.resumen.set(r), error: () => this.resumen.set(null) });
    } else {
      const code = this.miPlaza();
      if (!code) { this.cargando.set(false); this.cargado.set(true); this.mios.set([]); return; }
      this.svc.porSucursal(code).subscribe({
        next: (r) => { this.mios.set(r); this.cargadoAt.set(new Date()); this.cargando.set(false); this.cargado.set(true); },
        error: (e) => { this.cargando.set(false); this.errorCarga.set(motivoDelError(e, 'No se pudo cargar tu plaza.')); },
      });
    }
  }

  // ── Bandeja ───────────────────────────────────────────────────────────────
  private readonly cuentas = computed(() => contarPorPestana(this.acuerdos()));
  readonly opcionesPestana = computed<SegOption[]>(() =>
    PESTANAS.map((p) => ({ label: p.label, value: p.value, count: this.cuentas()[p.value] })),
  );
  readonly filas = computed(() => ordenarPestana(this.acuerdos(), this.pestana()));
  /** El pie de la tabla: la suma en centavos de lo pactado en la pestaña y cuántas no pactaron monto. */
  readonly pie = computed(() => {
    let centavos = 0;
    let sinMonto = 0;
    let conMonto = 0;
    for (const a of this.filas()) {
      if (a.monto === null || a.monto === undefined) sinMonto++;
      else {
        conMonto++;
        centavos += Math.round(Number(a.monto) * 100);
      }
    }
    // Sin ningún monto pactado no hay suma: se dice «sin monto», nunca $0 (ADR-056).
    return { pesos: centavos / 100, sinMonto, conMonto };
  });

  readonly vacioTitulo = computed(() => ({
    activas: 'Ninguna promoción corre hoy',
    esperando: 'Nadie te debe una prueba',
    borradores: 'Sin borradores',
    cerradas: 'Todavía no se cierra ninguna',
  })[this.pestana()]);
  readonly vacioPista = computed(() => ({
    activas: this.gestiona() ? 'Da de alta una con «Nueva promoción».' : null,
    esperando: 'Las promociones que terminaron ya tienen su prueba de cumplimiento.',
    borradores: null,
    cerradas: null,
  })[this.pestana()]);

  /**
   * Lo que no está en las pestañas: la más vieja esperando (lo urgente), las plazas sin evidencia
   * y, con permiso de gestión, el dinero firmado. Sin resumen, no se pinta nada (no ceros).
   * `[PAM.1.7]` R1.3 (D49): se llamaba «Comprometido»; ahora «Comprometido» es sólo lo que el proveedor prometió en su
   * plan, y esto, lo autorizado y lo vigente, es «Firmado». El sub dice su universo: el firmado del plan cuenta además
   * lo cerrado.
   */
  readonly kpis = computed<MetricStripItem[]>(() => {
    const esperando = this.acuerdos().filter((a) => pestanaDe(a) === 'esperando');
    const masVieja = esperando.reduce((m, a) => Math.max(m, a.dias_esperando ?? 0), 0);
    const items: MetricStripItem[] = [];
    if (this.cargado()) {
      items.push({
        label: 'Esperando al proveedor',
        value: esperando.length,
        format: 'number',
        tone: esperando.length ? 'warn' : 'ok',
        sub: esperando.length ? `la más antigua lleva ${masVieja} ${masVieja === 1 ? 'día' : 'días'}` : 'nadie debe una prueba',
      });
    }
    const r = this.resumen();
    if (r) {
      items.push({
        label: 'Plazas sin comprobar ejecución',
        value: Number(r.canales_sin_evidencia ?? 0),
        format: 'number',
        tone: Number(r.canales_sin_evidencia ?? 0) > 0 ? 'warn' : 'ok',
        sub: `de ${Number(r.expedientes_total ?? 0)} en promociones vigentes`,
      });
      // La clave sólo llega con permiso de gestión. Si no viene, NO se dibuja un $0.
      if ('monto_comprometido' in r) {
        const m = r.monto_comprometido;
        items.push(m === null || m === undefined
          ? { label: 'Firmado', value: 'sin monto pactado', format: 'text', tone: 'default', sub: 'sin IVA · autorizadas y vigentes' }
          : { label: 'Firmado', value: Number(m), format: 'currency', sub: 'sin IVA · autorizadas y vigentes' });
      }
    }
    return items;
  });

  private pestanaDeLaDireccion(): PestanaBandeja {
    const p = this.route.snapshot?.queryParamMap?.get('pestana');
    return PESTANAS.some((x) => x.value === p) ? (p as PestanaBandeja) : 'activas';
  }

  abrir(a: AcuerdoResumen): void {
    if (a.status === 'borrador' && this.gestiona()) {
      void this.router.navigate(['/mkt/acuerdos/nueva'], { queryParams: { borrador: a.id } });
    } else {
      void this.router.navigate(['/mkt/acuerdos', a.id]);
    }
  }

  // ── Evidencia de plaza ────────────────────────────────────────────────────
  pedirEvidencia(c: CanalExpediente): void {
    this.canalActivo.set(c);
    this.evNombre = ''; this.evUrl = ''; this.evNota = '';
    this.dialogoAbierto = true;
  }

  confirmarEvidencia(): void {
    const c = this.canalActivo();
    if (!c || !this.evNombre.trim() || !this.evUrl.trim()) return;
    this.svc.subirEvidencia(c.id, {
      file_name: this.evNombre.trim(),
      file_url: this.evUrl.trim(),
      nota: this.evNota.trim() || undefined,
    }).subscribe({
      next: () => {
        this.dialogoAbierto = false;
        this.toast.add({ severity: 'success', summary: 'Evidencia subida', detail: c.warehouse_code ?? '' });
        this.recargar();
      },
      // 403 = la plaza no es de su alcance: se muestra el motivo del servidor, no uno genérico.
      error: (e) => this.toast.add({ severity: 'error', summary: 'No se subió', detail: motivoDelError(e, 'No se pudo subir la evidencia.') }),
    });
  }

  // ── Presentación ──────────────────────────────────────────────────────────
  vigencia(a: AcuerdoResumen): string { return vigenciaCorta(a); }
  /**
   * Autorizada y con plazas sin comprobar: lo que la bandeja tiene que marcar. Un borrador no
   * (todavía no se prometió nada) y una sin canales tampoco (no falta nada que comprobar).
   */
  enRiesgo(a: AcuerdoResumen): boolean {
    return (a.status === 'vigente' || a.status === 'autorizado')
      && a.canales_total > 0 && a.canales_con_evidencia < a.canales_total;
  }
  primeraMecanica(m: string): string {
    const lineas = String(m ?? '').split('\n').map((l) => l.replace(/^\s*\d+[.)]\s*/, '').trim()).filter(Boolean);
    return lineas.length > 1 ? `${lineas[0]} y ${lineas.length - 1} más` : (lineas[0] ?? '');
  }
  etiqueta(a: AcuerdoResumen): string { return a.etapa ? ETIQUETA_ETAPA[a.etapa] : a.status; }
  tono(a: AcuerdoResumen): 'success' | 'info' | 'warn' | 'danger' | 'secondary' {
    return a.etapa ? TONO_ETAPA[a.etapa] : 'secondary';
  }
}
