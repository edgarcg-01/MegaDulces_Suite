import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { TextareaModule } from 'primeng/textarea';
import type { EstadoDeCuentaRhHttp, LigaDelEstadoDeCuentaHttp } from '@megadulces/contracts';
import { map, tap } from 'rxjs';
import { LoadStateComponent } from '../../../shared/components/load-state/load-state.component';
import { FreshnessPillComponent } from '../../../shared/components/freshness-pill/freshness-pill.component';
import { Permission } from '../../../core/constants/permissions';
import { PermissionsService } from '../../../core/services/permissions.service';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { CajaDeAhorroService } from '../caja-de-ahorro.service';
import { CajaDeAhorroEstadoDeCuentaComponent } from '../components/caja-de-ahorro-estado-de-cuenta.component';
import { diaDe } from '../caja-de-ahorro-estado-de-cuenta-formato';
import { qrDe, type QrTrazo } from '../firma/firma-qr';

/**
 * `[CAH.1.6]` **Estado de cuenta de un socio**, como lo ve Servicios al Personal: lo imprime o le da al socio
 * su liga para verlo en su teléfono.
 *
 * Tipo de pantalla: **`detalle`** (`docs/TIPOS_DE_PANTALLA.md`): un socio. La pregunta, en una oración:
 * **«¿qué ve este socio de su caja de ahorro, y cómo se lo doy?»**
 *
 * ── Las cinco preguntas (skill `diseno` §0b) ──────────────────────────────────────────────────
 *
 * 1. **Ve, en orden:** si tiene liga viva (vence, cuántas veces la abrió) con UNA acción principal, darle su
 *    liga; y debajo, exactamente lo que ve el socio en su teléfono (la misma pieza), que es lo que se imprime.
 * 2. **No ve:** nada que el socio no vea, salvo la liga; el token sólo se muestra al generarlo (el servidor
 *    guarda su huella). Imprimir deja fuera los botones y la liga.
 * 3. **Alcance:** se llega desde la ficha del socio en Socios; la liga sale como QR (para que la escanee ahí
 *    mismo), para copiar o para mandar por WhatsApp. Revocar pide motivo.
 * 4. **Ligas:** viene de Socios; lo que muestra sale del libro y del cobro de préstamos.
 * 5. **Le toca:** sí. Verlo e imprimirlo, a quien ve la caja de ahorro (`HR_CAJA_AHORRO_VER`); generar o
 *    revocar la liga, a quien lleva el padrón (`HR_CAJA_AHORRO_PADRON`, Servicios al Personal).
 */
@Component({
  selector: 'app-rh-caja-de-ahorro-estado-de-cuenta',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule, RouterLink, ButtonModule, DialogModule, TextareaModule,
    LoadStateComponent, FreshnessPillComponent, CajaDeAhorroEstadoDeCuentaComponent,
  ],
  template: `
    <section class="surf-page ecr-page">
      <header class="surf-page-head" data-print="no">
        <div>
          <a class="ecr-volver" routerLink="/rh/caja-de-ahorro/socios"><i class="pi pi-arrow-left" aria-hidden="true"></i> Socios</a>
          <h1 id="ecr-titulo">Estado de cuenta{{ estado() ? ' de ' + estado()!.nombre : '' }}</h1>
          <p class="ecr-sub">Lo mismo que ve el socio en su teléfono con su liga. Se imprime tal cual.</p>
        </div>
        <app-freshness-pill measures="fetch" [since]="cargadoEl()" [staleAfterSec]="900" />
      </header>

      <app-load-state [loading]="res.isLoading()" [error]="error()" [isEmpty]="false" [skeletonRows]="5" (retry)="res.reload()">
        @if (estado(); as e) {
          <section class="ecr-liga" data-print="no" aria-labelledby="ecr-liga-t">
            <h2 id="ecr-liga-t">Su liga</h2>
            @if (nueva(); as n) {
              <div class="ecr-nueva">
                @if (qr(); as t) {
                  <svg class="ecr-qr" [attr.viewBox]="'-4 -4 ' + (t.n + 8) + ' ' + (t.n + 8)" role="img"
                       [attr.aria-label]="'QR para que ' + e.nombre + ' abra su estado de cuenta'" shape-rendering="crispEdges">
                    <rect x="-4" y="-4" [attr.width]="t.n + 8" [attr.height]="t.n + 8" fill="#FFFFFF" />
                    <path [attr.d]="t.d" fill="#000000" />
                  </svg>
                }
                <div class="ecr-nueva-txt">
                  <p class="ecr-ok" role="status">Liga lista. Que la escanee ahora, o mándasela. Vence el {{ dia(n.venceEl) }}.</p>
                  <p class="ecr-url">{{ n.url }}</p>
                  <div class="ecr-acciones">
                    <p-button label="Copiar liga" icon="pi pi-copy" [outlined]="true" size="small" (onClick)="copiar(n.url)" />
                    <a class="ecr-wa" [href]="whatsapp(n, e.nombre)" target="_blank" rel="noopener">
                      <i class="pi pi-whatsapp" aria-hidden="true"></i> Mandar por WhatsApp
                    </a>
                  </div>
                  @if (copiado()) { <p class="ecr-sub" role="status">Copiada.</p> }
                  <p class="ecr-sub">Esta liga sólo se ve ahora: la Suite no la guarda. Si se pierde, genera otra y la anterior deja de servir.</p>
                </div>
              </div>
            } @else if (e.liga; as l) {
              <p class="ecr-sub">Tiene una liga viva: vence el {{ dia(l.venceEl) }}.
                {{ l.vecesAbierta === 0 ? 'Todavía no la abre.' : 'La ha abierto ' + l.vecesAbierta + (l.vecesAbierta === 1 ? ' vez' : ' veces') + ', la última el ' + dia(l.ultimaVez) + '.' }}</p>
            } @else {
              <p class="ecr-sub">No tiene una liga viva. Con ella ve esto en su teléfono, sin cuenta en la Suite, durante 30 días.</p>
            }
            @if (aviso(); as a) { <p class="ecr-mal" role="alert">{{ a }}</p> }
            <div class="ecr-acciones">
              @if (puedePadron && e.socio) {
                <p-button id="ecr-generar" [label]="e.liga || nueva() ? 'Generar otra liga' : 'Darle su liga'" icon="pi pi-qrcode"
                          [loading]="generando()" [disabled]="generando()" (onClick)="generar()" />
                @if (e.liga || nueva()) {
                  <p-button id="ecr-revocar" label="Revocar su liga" severity="danger" [text]="true" [disabled]="generando()" (onClick)="abrirRevocar()" />
                }
              } @else if (!e.socio) {
                <p class="ecr-sub">No está inscrito: no hay liga que darle.</p>
              } @else {
                <p class="ecr-sub">Darle su liga lo hace Servicios al Personal.</p>
              }
              <p-button label="Imprimir" icon="pi pi-print" [outlined]="true" (onClick)="imprimir()" />
            </div>
          </section>

          <app-caja-de-ahorro-estado-de-cuenta [estado]="e" />
        }
      </app-load-state>
    </section>

    <p-dialog header="Revocar su liga" [modal]="true" [visible]="revocando()" (visibleChange)="!$event && cerrarRevocar()"
              [style]="{ width: '28rem' }" [breakpoints]="{ '640px': '95vw' }">
      <p class="ecr-sub">La liga deja de abrir desde este momento. Di por qué.</p>
      <label for="ecr-motivo" class="ecr-etq">Motivo</label>
      <textarea id="ecr-motivo" pTextarea rows="3" class="ecr-motivo" [(ngModel)]="motivo" maxlength="300"
                placeholder="Por ejemplo: perdió su teléfono"></textarea>
      <ng-template #footer>
        <p-button label="No revocar" [text]="true" (onClick)="cerrarRevocar()" />
        <p-button id="ecr-revocar-ok" label="Revocar" severity="danger" [loading]="generando()"
                  [disabled]="generando() || motivo.trim().length < 4" (onClick)="revocar()" />
      </ng-template>
    </p-dialog>
  `,
  styles: [`
    :host { display: block; }
    .ecr-page { display: flex; flex-direction: column; gap: var(--sp-4); }
    .ecr-volver { font-size: var(--fs-sm); color: var(--text-muted); text-decoration: none; }
    .ecr-volver:hover { text-decoration: underline; }
    .ecr-volver:focus-visible, .ecr-wa:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    .surf-page-head h1 { margin: var(--sp-1) 0 0; }
    .ecr-sub { margin: 0; font-size: var(--fs-sm); color: var(--text-muted); }
    .ecr-liga { display: flex; flex-direction: column; gap: var(--sp-2); max-width: 36rem; margin: 0 auto; width: 100%;
      padding: var(--sp-4); border: 1px solid var(--border-color); border-radius: var(--r-lg); background: var(--card-bg); }
    .ecr-liga h2 { margin: 0; font-size: var(--fs-h3); font-weight: 700; color: var(--text-main); }
    .ecr-acciones { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2); }
    .ecr-nueva { display: flex; flex-wrap: wrap; gap: var(--sp-4); align-items: flex-start; }
    .ecr-nueva-txt { display: flex; flex-direction: column; gap: var(--sp-2); flex: 1 1 14rem; min-width: 0; }
    .ecr-qr { width: 10rem; height: 10rem; flex: none; }
    .ecr-url { margin: 0; font-size: var(--fs-xs); color: var(--text-muted); overflow-wrap: anywhere; font-family: var(--font-mono, monospace); }
    .ecr-ok { margin: 0; font-size: var(--fs-sm); color: var(--ok-soft-fg); font-weight: 600; }
    .ecr-mal { margin: 0; padding: var(--sp-2) var(--sp-3); border-radius: var(--r-md); background: var(--bad-soft-bg); color: var(--bad-soft-fg); font-size: var(--fs-sm); }
    .ecr-wa { display: inline-flex; align-items: center; gap: var(--sp-1); min-height: 2.25rem; padding: 0 var(--sp-3);
      border: 1px solid var(--border-color); border-radius: var(--r-sm); color: var(--text-main); font-size: var(--fs-sm); text-decoration: none; }
    .ecr-etq { display: block; margin: var(--sp-3) 0 var(--sp-1); font-size: var(--fs-sm); color: var(--text-main); }
    .ecr-motivo { width: 100%; }
    .ecr-page { container-type: inline-size; }
    /* Angosto (celular, o con el sidebar abierto): el QR arriba y la liga debajo, a todo el ancho. */
    @container (max-width: 30rem) { .ecr-nueva { flex-direction: column; } .ecr-qr { width: 100%; max-width: 12rem; height: auto; } }
  `],
})
export class RhCajaDeAhorroEstadoDeCuentaComponent {
  private readonly svc = inject(CajaDeAhorroService);
  private readonly perms = inject(PermissionsService);
  private readonly doc = inject(DOCUMENT);

  private readonly route = inject(ActivatedRoute);
  /** El número de empleado, de la ruta. */
  readonly empleado = toSignal(this.route.paramMap.pipe(map((p) => p.get('empleado') ?? '')),
    { initialValue: this.route.snapshot.paramMap.get('empleado') ?? '' });

  readonly puedePadron = this.perms.has(Permission.HR_CAJA_AHORRO_PADRON);
  readonly cargadoEl = signal<string | null>(null);
  readonly res = rxResource({
    params: () => this.empleado(),
    stream: ({ params }) => this.svc.verEstadoDeCuenta(params).pipe(tap(() => this.cargadoEl.set(new Date().toISOString()))),
  });
  readonly estado = computed<EstadoDeCuentaRhHttp | null>(() => (this.res.hasValue() ? this.res.value() : null));
  readonly error = computed(() => {
    const e = this.res.error();
    return e ? motivoHttp(e as HttpErrorResponse, 'abrir el estado de cuenta') : null;
  });

  readonly nueva = signal<LigaDelEstadoDeCuentaHttp | null>(null);
  readonly qr = signal<QrTrazo | null>(null);
  readonly generando = signal(false);
  readonly aviso = signal<string | null>(null);
  readonly copiado = signal(false);
  readonly revocando = signal(false);
  motivo = '';

  dia(iso: string | null): string { return diaDe(iso); }

  generar(): void {
    if (this.generando()) return;
    this.generando.set(true);   // se apaga en el primer clic
    this.aviso.set(null);
    this.copiado.set(false);
    this.svc.generarLigaDelEstadoDeCuenta(this.empleado()).subscribe({
      next: (l) => {
        this.nueva.set(l);
        this.qr.set(null);
        qrDe(l.url).then((t) => { if (this.nueva() === l) this.qr.set(t); }).catch(() => this.qr.set(null));
        this.generando.set(false);
        this.res.reload();
      },
      error: (e: HttpErrorResponse) => { this.generando.set(false); this.aviso.set(motivoHttp(e, 'generar la liga')); },
    });
  }

  abrirRevocar(): void { this.motivo = ''; this.revocando.set(true); }
  cerrarRevocar(): void { if (!this.generando()) this.revocando.set(false); }

  revocar(): void {
    const m = this.motivo.trim();
    if (this.generando() || !this.revocando() || m.length < 4) return;
    this.generando.set(true);
    this.aviso.set(null);
    this.svc.revocarLigaDelEstadoDeCuenta(this.empleado(), m).subscribe({
      next: () => {
        this.generando.set(false);
        this.revocando.set(false);
        this.motivo = '';   // un Enter tardío ya no tiene qué mandar: no se revoca dos veces
        this.nueva.set(null);
        this.qr.set(null);
        this.res.reload();
      },
      error: (e: HttpErrorResponse) => { this.generando.set(false); this.revocando.set(false); this.aviso.set(motivoHttp(e, 'revocar la liga')); },
    });
  }

  async copiar(url: string): Promise<void> {
    try { await this.doc.defaultView?.navigator.clipboard.writeText(url); this.copiado.set(true); } catch { this.copiado.set(false); }
  }

  whatsapp(l: LigaDelEstadoDeCuentaHttp, nombre: string): string {
    const texto = `Hola ${nombre}. Este es tu estado de cuenta de la caja de ahorro: ${l.url} (es sólo para ti; vence el ${diaDe(l.venceEl)}).`;
    return `https://wa.me/?text=${encodeURIComponent(texto)}`;
  }

  imprimir(): void { this.doc.defaultView?.print(); }
}
