import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { TextareaModule } from 'primeng/textarea';
import { TagModule } from 'primeng/tag';
import type { NotaSat, NotaSatGrupo, NotaSatProveedor, NotaSatRevisionEstado } from '@megadulces/contracts';
import { NotasSatMarcasService } from '../notas-sat-marcas.service';
import { Permission } from '../../../core/constants/permissions';
import { PermissionsService } from '../../../core/services/permissions.service';
import { SucursalPipe } from '../../../shared/pipes/sucursal.pipe';
import {
  docKeplerSat, esFaltanteSat, estadoSatTxt, explicacionSat, fechaHoraSat, fechaSat, folioSat, formaSatTxt, moneySat2, notaKeplerSat,
  NOTA_SAT_ESTADO,
} from '../notas-sat.ui';

/**
 * `[ECA.10.5]` **El detalle de un grupo de notas del SAT, con la marca de quien lo revisa** — el MISMO en la pestaña
 * «Notas del SAT» y en el estado de cuenta del acreedor (anexo NS §7.2 paso 9). Sale del panel lateral de ECA.10.3 para
 * que marcar en cualquiera de las dos pantallas sea lo mismo y no haya una segunda copia de la lógica (ADR-056).
 *
 * La marca la guarda `NotasSatMarcasService` (`PUT|DELETE /finance/sat-credit-notes/:uuid/review`), que avisa a las
 * pantallas que la muestran aunque este panel se cierre a media petición. Lo que pasó se dice AQUÍ, junto al botón (región
 * `status`): un aviso fuera del panel quedaría detrás de él.
 */
@Component({
  selector: 'app-nota-sat-detalle',
  standalone: true,
  imports: [FormsModule, RouterLink, ButtonModule, TextareaModule, TagModule, SucursalPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let g = grupo();
    <div class="nsd">
      <p class="nsd-explica">{{ explicacion(g) }}</p>
      <!-- La región viva existe SIEMPRE; sólo cambia lo de adentro: una región que nace llena no siempre se anuncia. -->
      <div role="status" class="nsd-status">
        @if (aviso(); as a) { <p class="nsd-aviso" [class.is-bad]="a.mal"><i class="pi" [class.pi-check]="!a.mal" [class.pi-exclamation-triangle]="a.mal" aria-hidden="true"></i>{{ a.txt }}</p> }
      </div>

      <h3 class="nsd-h3">{{ g.notas.length === 1 ? 'La nota del SAT' : 'Las notas del SAT (' + g.notas.length + ')' }}</h3>
      @for (n of g.notas; track n.uuid) {
        <div class="nsd-nota">
          <div class="nsd-fila"><span class="nsd-strong">{{ folio(n) }}</span><span class="nsd-num">{{ money2(n.total) }} <span class="nsd-muted">con impuestos</span></span></div>
          <div class="nsd-muted">Timbrada el {{ fecha(n.fecha) }} · {{ n.en_contpaqi ? 'ya está en una póliza de ContPAQi' : 'no está en ninguna póliza de ContPAQi' }}</div>
          <div class="nsd-uuid"><span class="nsd-mono">{{ n.uuid }}</span>
            <button pButton type="button" class="p-button-sm p-button-text" (click)="copiar(n)" [attr.aria-label]="'Copiar el UUID de ' + folio(n)"><span class="p-button-icon pi pi-copy" aria-hidden="true"></span></button>
          </div>
          @if (esFaltante()) {
            @if (n.revision; as r) {
              <p class="nsd-marca"><p-tag [value]="estadoTxt(r.estado)" severity="secondary" />
                <span class="nsd-muted">{{ r.por }} · {{ fechaHora(r.el) }}@if (r.motivo) { · {{ r.motivo }} }</span></p>
              @if (r.estado === 'capturada_en_kepler') {
                <p class="nsd-muted">Cuando Kepler la refleje en la factura, la nota sale sola de esta lista.</p>
              }
            }
            @if (puedeMarcar()) {
              @if (pidiendo()?.uuid === n.uuid) {
                <div class="nsd-motivo">
                  <label class="nsd-label" [for]="'nsd-m-' + n.uuid">Por qué no aplica</label>
                  <textarea pTextarea [id]="'nsd-m-' + n.uuid" rows="2" maxlength="300" class="nsd-textarea"
                    [ngModel]="pidiendo()!.motivo" (ngModelChange)="pedir({ uuid: n.uuid, motivo: $event })"></textarea>
                  <div class="nsd-acciones">
                    <button pButton type="button" class="p-button-sm" [disabled]="guardando() || (pidiendo()!.motivo.trim().length < 3)"
                      (click)="marcar(n, 'no_aplica', pidiendo()!.motivo)">Guardar «no aplica»</button>
                    <button pButton type="button" class="p-button-sm p-button-text" [disabled]="guardando()" (click)="pedir(null)">Cancelar</button>
                  </div>
                </div>
              } @else {
                <div class="nsd-acciones">
                  <button pButton type="button" class="p-button-sm p-button-outlined" [disabled]="guardando() || n.revision?.estado === 'capturada_en_kepler'"
                    (click)="marcar(n, 'capturada_en_kepler')">Capturada en Kepler</button>
                  <button pButton type="button" class="p-button-sm p-button-outlined" [disabled]="guardando() || n.revision?.estado === 'reclamada_al_proveedor'"
                    (click)="marcar(n, 'reclamada_al_proveedor')">Reclamada al proveedor</button>
                  <button pButton type="button" class="p-button-sm p-button-outlined" [disabled]="guardando()"
                    (click)="pedir({ uuid: n.uuid, motivo: n.revision?.estado === 'no_aplica' ? (n.revision?.motivo ?? '') : '' })">No aplica…</button>
                  @if (n.revision) {
                    <button pButton type="button" class="p-button-sm p-button-text nsd-quitar" [disabled]="guardando()" (click)="quitar(n)">Quitar la marca</button>
                  }
                </div>
              }
            } @else if (!n.revision) {
              <p class="nsd-muted">La marca la pone quien prepara pagos.</p>
            }
          }
        </div>
      }

      @if (g.facturas_cfdi.length) {
        <h3 class="nsd-h3">{{ g.facturas_cfdi.length === 1 ? 'La factura que rebaja' : 'Las facturas que rebaja (' + g.facturas_cfdi.length + ')' }}</h3>
        @for (f of g.facturas_cfdi; track f.uuid) {
          <div class="nsd-nota">
            <div class="nsd-fila"><span>Factura {{ folio(f) }} del {{ fecha(f.fecha) }}</span><span class="nsd-num">{{ money2(f.total) }}</span></div>
            @if (keplerDe(f.uuid); as k) {
              <dl class="nsd-dl">
                <div><dt>En Kepler</dt><dd>{{ k.sucursal | sucursal }} · {{ docKepler(k.tipo) }} {{ k.folio }} del {{ fecha(k.fecha) }}@if (k.referencia) { · ref. {{ k.referencia }} }</dd></div>
                <div><dt>Importe</dt><dd class="nsd-num">{{ money2(k.importe) }}</dd></div>
                <div><dt>Notas aplicadas</dt><dd class="nsd-num">{{ money2(k.notas_aplicadas) }}</dd></div>
                <div><dt>Pagado con dinero</dt><dd class="nsd-num">{{ money2(k.pagado_con_dinero) }}</dd></div>
                <div><dt>Debe hoy</dt><dd class="nsd-num nsd-strong">{{ money2(k.saldo) }}</dd></div>
              </dl>
              <div class="nsd-muted">{{ formaTxt(k.forma) }}</div>
            } @else {
              <div class="nsd-muted">Sin pareja en Kepler: ninguna factura del proveedor con ese importe o folio cerca de esa fecha.</div>
            }
          </div>
        }
      }

      @if (g.nota_kepler) { <p class="nsd-help">La nota de Kepler del mismo importe: {{ notaKepler(g.nota_kepler) }}.</p> }

      @if (esFaltante()) { @if (proveedor(); as p) {
        <h3 class="nsd-h3">Este proveedor</h3>
        <dl class="nsd-dl">
          <div><dt>Le falta a Kepler</dt><dd class="nsd-num">{{ money2(p.falta) }} en {{ p.grupos }} {{ p.grupos === 1 ? 'grupo' : 'grupos' }}</dd></div>
          <div><dt>Kepler le rebajó de más en otras facturas</dt><dd class="nsd-num">{{ money2(p.rebajado_de_mas) }}</dd></div>
          <div><dt>Neto</dt><dd class="nsd-num nsd-strong">{{ money2(p.neto) }}</dd></div>
        </dl>
      } }
      @if (ligaEstadoCuenta() && g.acreedores.length) {
        <p class="nsd-liga"><a [routerLink]="'/finanzas/estado-cuenta-acreedores'" [queryParams]="{ acreedor: g.acreedores[0] }">Ver su estado de cuenta en Kepler</a></p>
      }
    </div>
  `,
  styles: [`
    :host { display: block; }
    .nsd { display: block; padding: 0 0 var(--sp-6); }
    .nsd-explica { font-size: var(--fs-md); color: var(--text-main); margin: 0 0 var(--sp-2); }
    .nsd-aviso { display: flex; align-items: flex-start; gap: var(--sp-2); margin: 0 0 var(--sp-2); padding: var(--sp-2) var(--sp-3); border: 1px solid var(--border-color); border-radius: var(--r-sm); font-size: var(--fs-sm); color: var(--text-main); }
    .nsd-aviso .pi { margin-top: .15rem; }
    .nsd-aviso.is-bad { border-color: var(--bad-border); background: var(--bad-soft-bg); color: var(--bad-soft-fg); }
    .nsd-h3 { font-size: var(--fs-sm); font-weight: 600; color: var(--text-main); margin: var(--sp-4) 0 var(--sp-2); }
    .nsd-help { font-size: var(--fs-sm); color: var(--text-muted); margin: var(--sp-2) 0; }
    .nsd-strong { font-weight: 600; color: var(--text-main); }
    .nsd-muted { font-size: var(--fs-xs); color: var(--text-muted); }
    .nsd-mono { font-family: var(--font-mono); }
    .nsd-num { font-variant-numeric: tabular-nums; white-space: nowrap; }
    .nsd-nota { border-top: 1px solid var(--border-color); padding: var(--sp-3) 0; display: flex; flex-direction: column; gap: var(--sp-1); }
    .nsd-fila { display: flex; justify-content: space-between; gap: var(--sp-3); align-items: baseline; flex-wrap: wrap; }
    .nsd-uuid { display: flex; align-items: center; gap: var(--sp-1); font-size: var(--fs-xs); color: var(--text-muted); word-break: break-all; }
    .nsd-marca { display: flex; align-items: center; gap: var(--sp-2); flex-wrap: wrap; margin: var(--sp-1) 0 0; }
    .nsd-acciones { display: flex; gap: var(--sp-2); flex-wrap: wrap; margin-top: var(--sp-2); }
    /* Al dedo, 44 px (--tap-min vale 0 con mouse y 44px con puntero grueso). */
    .nsd-acciones button, .nsd-uuid button { min-height: var(--tap-min); min-width: var(--tap-min); }
    .nsd-quitar { margin-left: auto; }
    .nsd-motivo { display: flex; flex-direction: column; gap: var(--sp-1); margin-top: var(--sp-2); }
    .nsd-label { font-size: var(--fs-sm); font-weight: 600; color: var(--text-main); }
    .nsd-textarea { width: 100%; }
    /* La etiqueta se parte antes que la cifra: con max-content, la etiqueta larga empujaba la cifra fuera del cajón a 390 px. */
    .nsd-dl { display: grid; grid-template-columns: minmax(0, 45%) minmax(0, 1fr); gap: var(--sp-1) var(--sp-3); margin: var(--sp-1) 0; font-size: var(--fs-sm); }
    .nsd-dl > div { display: contents; }
    .nsd-dl dt { color: var(--text-muted); min-width: 0; }
    .nsd-dl dd { margin: 0; color: var(--text-main); min-width: 0; overflow-wrap: anywhere; }
    .nsd-dl .nsd-num { white-space: normal; }
    .nsd-liga { font-size: var(--fs-sm); margin: var(--sp-3) 0 0; }
  `],
})
export class NotaSatDetalleComponent {
  private readonly destroyRef = inject(DestroyRef);
  private readonly perms = inject(PermissionsService);
  private readonly marcas = inject(NotasSatMarcasService);

  readonly grupo = input.required<NotaSatGrupo>();
  /** Lo que le falta a ese proveedor (la fila de `proveedores`); sólo se muestra en los grupos `C*`. */
  readonly proveedor = input<NotaSatProveedor | null>(null);
  /** En la pestaña, la liga al estado de cuenta; dentro del estado de cuenta sobra. */
  readonly ligaEstadoCuenta = input(false);

  /** Hay un motivo escrito sin guardar: el panel pregunta antes de cerrarse. */
  readonly sucio = output<boolean>();

  readonly guardando = signal(false);
  /** «No aplica» pide su motivo antes de guardarse. */
  readonly pidiendo = signal<{ uuid: string; motivo: string } | null>(null);
  readonly aviso = signal<{ txt: string; mal: boolean } | null>(null);
  readonly puedeMarcar = computed(() => this.perms.has(Permission.FINANCE_PAYMENTS_GESTIONAR));
  readonly esFaltante = computed(() => esFaltanteSat(this.grupo().clase));

  pedir(v: { uuid: string; motivo: string } | null): void {
    this.pidiendo.set(v);
    this.sucio.emit(!!v?.motivo?.trim());
  }

  marcar(n: NotaSat, estado: NotaSatRevisionEstado, motivo = ''): void {
    if (this.guardando()) return;
    this.guardando.set(true); // síncrono: el doble clic no manda dos
    this.aviso.set(null);
    this.marcas.marcar(n.uuid, estado, motivo).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: () => {
          this.guardando.set(false);
          this.pedir(null);
          this.aviso.set({ mal: false, txt: `${this.folio(n)}: ${NOTA_SAT_ESTADO[estado].toLowerCase()}.` });
        },
        error: (e) => {
          this.guardando.set(false);
          this.aviso.set({ mal: true, txt: `No se guardó la marca de ${this.folio(n)}: ${e?.error?.message || 'intenta de nuevo.'}` });
        },
      });
  }

  quitar(n: NotaSat): void {
    if (this.guardando()) return;
    this.guardando.set(true);
    this.aviso.set(null);
    this.marcas.quitar(n.uuid).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.guardando.set(false);
        this.aviso.set({ mal: false, txt: `${this.folio(n)}: sin marca.` });
      },
      error: (e) => {
        this.guardando.set(false);
        this.aviso.set({ mal: true, txt: `No se quitó la marca de ${this.folio(n)}: ${e?.error?.message || 'intenta de nuevo.'}` });
      },
    });
  }

  copiar(n: NotaSat): void {
    const ok = () => this.aviso.set({ mal: false, txt: `Se copió el UUID de ${this.folio(n)}.` });
    const mal = () => this.aviso.set({ mal: true, txt: `El navegador no dejó copiar; el UUID de ${this.folio(n)} es ${n.uuid}` });
    try { navigator.clipboard.writeText(n.uuid).then(ok, mal); } catch { mal(); }
  }

  keplerDe(cfdi: string) { return this.grupo().facturas_kepler.find((k) => k.cfdi_uuid === cfdi) ?? null; }
  explicacion = explicacionSat;
  estadoTxt = estadoSatTxt;
  formaTxt = formaSatTxt;
  docKepler = docKeplerSat;
  notaKepler = notaKeplerSat;
  folio = folioSat;
  fecha = fechaSat;
  fechaHora = fechaHoraSat;
  money2 = moneySat2;
}
