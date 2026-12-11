import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { CheckboxModule } from 'primeng/checkbox';
import { TextareaModule } from 'primeng/textarea';
import {
  LARGO_MOTIVO_LIBERACION, copiasABloquear, diaYMes, motivoNoLiberable, motivoValido, pideConfirmarOtraFactura, textoConfirmacion, warehouseName,
  type CorteEvidenciaHttp, type CorteLiberacionRow, type LiberarCorteBody,
} from '@megadulces/contracts';
import { motivoHttp } from '../../almacen/shared/http-motivo';
import { money } from '../../../shared/util/money.util';
import { environment } from '../../../../environments/environment';

/** La factura «por confirmar» que se abre: sólo lo que el diálogo pinta y la llave con que pide su evidencia. */
export interface FacturaPorConfirmar {
  entity_ref?: string | null;
  beneficiary: string;
  concept: string;
  branch_code: string | null;
  doc_ref?: string | null;
  available_amount: number | string;
}

/**
 * `[PGP.257]` **Desbloquear a mano una factura «por confirmar»** sin que la misma deuda se pague dos veces (Francisco,
 * 2026-12-08). Vivía dentro de `/finanzas/calendario-pagos`; se sacó a su componente porque los estilos de la página
 * pasaban el presupuesto del build (34.55 kB contra 34 kB): lo que se ve no cambia, sólo dónde vive.
 *
 * Las cinco preguntas (`diseno` §0b), las mismas de la ficha del PR #730:
 *  1. Primero la factura (proveedor, sucursal, folio, importe con impuestos); luego lo que Oficinas tiene de ella —copias,
 *     pagos por su importe, notas—, qué se bloquea al desbloquearla y el motivo; un solo botón principal.
 *  2. No ve lo que no decide: sin la evidencia leída no hay botón principal; si su copia ya está en un pago, tampoco.
 *  3. Se abre desde el renglón de «por confirmar»; todo con teclado; al cerrar, el foco vuelve al «Agregar» de la
 *     factura desbloqueada o a donde estaba.
 *  4. Viene de «por confirmar» (PGP.113) y la factura desbloqueada pasa a «se puede agregar»; si su copia ya está en un
 *     pago, lleva a ese día.
 *  5. Le toca al Calendario: lo hace Tesorería o Finanzas (`FINANCE_CORTE_LIBERAR`), y el servidor lo revisa igual.
 */
@Component({
  selector: 'app-calendario-liberar-corte-dialog',
  standalone: true,
  imports: [FormsModule, ButtonModule, DialogModule, CheckboxModule, TextareaModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- [PGP.257] Liberar a mano una factura «por confirmar»: la evidencia, qué se bloquea y el motivo. -->
    <p-dialog [visible]="visible()" (visibleChange)="visible.set($event)" [modal]="true" header="Desbloquear factura por confirmar" [style]="{ width: '40rem', maxWidth: 'calc(100vw - 2rem)' }" (onHide)="alCerrar()">
      <div class="cal-lib-cuerpo">
      @if (factura(); as o) {
        <p class="cal-dlg-p"><strong>{{ o.beneficiary }}</strong> · {{ branchLabel(o.branch_code) }} {{ o.concept }}@if (o.doc_ref) { <span class="cal-ref">{{ o.doc_ref }}</span> } · <b class="comm-num">{{ pesos(o.available_amount) }}</b> con impuestos</p>
      }
      @if (cargando()) {
        <p class="cal-dlg-hint" aria-live="polite">Revisando qué tiene Oficinas de esta factura…</p>
      } @else if (evidencia(); as e) {
        <div class="cal-lib">
          <p class="cal-dlg-label">Copias en Oficinas (mismo proveedor, mismo importe)</p>
          @if (e.copias.length) {
            <ul class="cal-lib-list">
              @for (c of e.copias; track c.entity_ref) {
                <li><span>Oficinas {{ c.folio }}@if (c.referencia) { <span class="cal-ref">{{ c.referencia }}</span> }</span>
                  <span class="comm-num">{{ pesos(c.importe) }}</span>
                  <span class="cal-lib-est">@if (c.de_otra_factura) { de otra factura } @else if (c.saldo > 0.005) { sin pagar } @else { pagada }@if (c.en_calendario) { · en el pago del {{ diaYMes(c.en_calendario) }} }</span></li>
              }
            </ul>
          } @else { <p class="cal-dlg-hint">Ninguna.</p> }
          <p class="cal-dlg-label">Pagos de Oficinas por su importe</p>
          @if (e.pagos_en_oficinas.length) {
            <ul class="cal-lib-list">
              @for (p of e.pagos_en_oficinas; track p.folio + p.tipo) {
                <li><span>X-D-{{ p.tipo }} {{ p.folio }}@if (p.fecha) { · {{ diaYMes(p.fecha) }} }</span><span class="comm-num">{{ pesos(p.importe) }}</span><span></span></li>
              }
            </ul>
          } @else { <p class="cal-dlg-hint">Ninguno.</p> }
          <p class="cal-dlg-label">Notas, devoluciones o ajustes aplicados</p>
          @if (e.notas.length) {
            <ul class="cal-lib-list">
              @for (n of e.notas; track n.folio + n.tipo) {
                <li><span>@if (n.tipo) { X-D-{{ n.tipo }} } {{ n.folio }}</span><span class="comm-num">{{ pesos(n.aplicado) }}</span><span class="cal-lib-est">@if (n.cancelada) { cancelada en Kepler: ya no cuenta } @else { aplicada }</span></li>
              }
            </ul>
          } @else { <p class="cal-dlg-hint">Ninguna.</p> }
          @if (veredicto(); as v) {
            @if (v.no) {
              <p class="cal-dlg-hint cal-habito-nm" role="alert"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> {{ v.no }}</p>
              @if (fechaDelPagoDeLaCopia(); as dia) { <button type="button" class="pg-saldada-btn" (click)="irAlPagoDeLaCopia(dia)">Ir al pago del {{ diaYMes(dia) }}</button> }
            } @else {
              <p class="cal-dlg-hint cal-lib-consecuencia"><i class="pi pi-lock-open" aria-hidden="true"></i> Al desbloquearla se puede agregar al Calendario.@if (v.bloquea.length) { Se bloquea{{ v.bloquea.length === 1 ? '' : 'n' }} su{{ v.bloquea.length === 1 ? '' : 's' }} copia{{ v.bloquea.length === 1 ? '' : 's' }} de Oficinas sin pagar ({{ foliosDe(v.bloquea) }}): sólo se paga una. }</p>
              @if (v.confirmar) {
                <label class="cal-check cal-lib-confirma"><p-checkbox inputId="cal-lib-confirma" [binary]="true" [ngModel]="confirmo()" (ngModelChange)="confirmo.set($event); error.set(null)" /><span>{{ textoConfirmar() }}</span></label>
              }
              <label class="cal-dlg-label" for="cal-lib-motivo">Motivo: qué revisaste y por qué se paga por aquí</label>
              <textarea id="cal-lib-motivo" pTextarea rows="3" class="cal-dlg-full" [attr.maxlength]="largoMotivo.max" [ngModel]="motivo()" (ngModelChange)="motivo.set($event); error.set(null)"></textarea>
              <p class="cal-dlg-hint">De {{ largoMotivo.min }} a {{ largoMotivo.max }} letras. Queda registrado con tu nombre.</p>
            }
          }
        </div>
      }
      @if (error(); as er) {
        <p class="cal-dlg-hint cal-habito-nm" role="alert"><i class="pi pi-exclamation-triangle" aria-hidden="true"></i> {{ er }}
          @if (!evidencia() && !cargando() && factura(); as o) { <button type="button" class="pg-saldada-btn" (click)="cargarEvidencia(o)">Reintentar</button> }</p>
      }
      <div class="cal-dlg-actions">
        <button pButton type="button" class="p-button-text p-button-secondary" (click)="visible.set(false)">Cancelar</button>
        @if (evidencia() && !veredicto()?.no) {
          <button pButton type="button" [disabled]="!puedeConfirmar()" [loading]="enviando()" (click)="confirmar()">Desbloquear factura</button>
        }
      </div>
      </div>
    </p-dialog>
  `,
  // Los estilos de la página no alcanzan a un componente hijo: las clases que comparte con los otros diálogos del
  // Calendario (cal-dlg-*, cal-ref, cal-check, cal-habito-nm, pg-saldada-btn) viajan aquí con los mismos valores.
  styles: [`
    .cal-dlg-p { font-size:var(--fs-sm); margin:0 0 var(--sp-2); }
    .cal-dlg-hint { font-size:var(--fs-sm); color:var(--text-muted); margin:0 0 var(--sp-2); }
    .cal-dlg-label { display:block; font-size:var(--fs-sm); color:var(--text-muted); margin:var(--sp-2) 0 var(--sp-1); }
    .cal-dlg-full { width:100%; margin-bottom:var(--sp-2); }
    .cal-dlg-actions { display:flex; gap:var(--sp-2); align-items:center; justify-content:flex-end; margin-top:var(--sp-3); }
    .cal-ref { font-family:var(--font-mono); font-size:var(--fs-sm); color:var(--text-muted); margin-left:var(--sp-1); }
    .cal-ref::before { content:'· '; }
    .cal-check { display:flex; align-items:center; gap:var(--sp-1); font-size:var(--fs-sm); color:var(--text-muted); white-space:nowrap; }
    .cal-habito-nm { border-left:2px solid var(--warn-fg); padding-left:var(--sp-2); font-style:italic; }
    .pg-saldada-btn { border:1px solid var(--border-color); background:transparent; cursor:pointer; font:inherit; font-size:var(--fs-xs);
                      font-weight:600; color:var(--text-main); padding:1px var(--sp-2); border-radius:var(--r-sm); }
    .pg-saldada-btn:hover:not(:disabled) { background:var(--overlay-hover); }
    .pg-saldada-btn:focus-visible { outline:2px solid var(--focus-ring); outline-offset:1px; }
    .pg-saldada-btn:disabled { opacity:.5; cursor:default; }
    .cal-lib { display:grid; gap:var(--sp-1); }
    .cal-lib-list { list-style:none; margin:0 0 var(--sp-2); padding:0; border-top:1px solid var(--border-color); }
    .cal-lib-list li { display:grid; grid-template-columns:minmax(0, 1fr) auto minmax(0, 12rem); gap:var(--sp-2); padding:4px 0; border-bottom:1px solid var(--border-color); font-size:var(--fs-sm); }
    .cal-lib-est { color:var(--text-muted); text-align:right; }
    /* La casilla parte su texto: cal-check es nowrap, y a 390 px desbordaba el diálogo (608 px en 388, auditoría). */
    .cal-lib-confirma { margin:var(--sp-2) 0; color:var(--text-main); white-space:normal; display:flex; align-items:flex-start; gap:var(--sp-2); }
    /* La consecuencia se lee en el color del texto, no en gris: va DESPUÉS de .cal-dlg-hint. En la página iba antes y perdía
       por orden, así que esta regla nunca se aplicó ahí (se vio al comparar las capturas píxel por píxel). */
    .cal-lib-consecuencia { color:var(--text-main); }
    @media (max-width: 35rem) { .cal-lib-list li { grid-template-columns:minmax(0, 1fr) auto; } .cal-lib-est { grid-column:1 / -1; text-align:left; } }
    /* Al dedo, los botones del diálogo y la casilla con su texto llegan a --tap-min (medido: 34 y 19 px en el Fold 7 y el celular). */
    @media (pointer: coarse) {
      .cal-lib-cuerpo .cal-dlg-actions button, .cal-lib-cuerpo textarea { min-height:var(--tap-min); }
      .cal-lib-confirma { min-height:var(--tap-min); }
    }
  `],
})
export class CalendarioLiberarCorteDialogComponent {
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly base = `${environment.apiUrl}/finance/payment-calendar`;

  /** Se desbloqueó: el Calendario la suma a las liberadas, avisa y vuelve a leer las sueltas. */
  readonly liberada = output<CorteLiberacionRow>();
  /** Su copia de Oficinas ya está en un pago: llevar a ese día. */
  readonly irAlPago = output<string>();

  readonly visible = signal(false);
  readonly factura = signal<FacturaPorConfirmar | null>(null);
  readonly evidencia = signal<CorteEvidenciaHttp | null>(null);
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  readonly enviando = signal(false);
  readonly motivo = signal('');
  readonly confirmo = signal(false);
  readonly largoMotivo = LARGO_MOTIVO_LIBERACION;
  /** El día como lo dice la pantalla («8 dic»), en la plantilla. */
  readonly diaYMes = diaYMes;
  /** Desde dónde se abrió el diálogo, para devolverle el foco al cerrar; y la que se acaba de desbloquear. */
  private disparador: HTMLElement | null = null;
  private recienDesbloqueada: FacturaPorConfirmar | null = null;

  /** Lo que la persona confirma: nombra lo que hay (el pago, la copia pagada, la nota). */
  readonly textoConfirmar = computed(() => { const e = this.evidencia(); return e ? textoConfirmacion(e) : ''; });
  /** El día del pago donde ya está la copia de Oficinas (cuando no se puede desbloquear por eso). */
  readonly fechaDelPagoDeLaCopia = computed(() => { const e = this.evidencia(); return e ? (copiasABloquear(e).find((c) => !!c.en_calendario)?.en_calendario ?? null) : null; });
  /** Lo que se decide con la evidencia: si no se puede, por qué; qué copias se bloquean; si hay que confirmar. */
  readonly veredicto = computed(() => {
    const e = this.evidencia();
    if (!e) return null;
    return { no: motivoNoLiberable(e), bloquea: copiasABloquear(e), confirmar: pideConfirmarOtraFactura(e) };
  });
  /** El botón principal: con la evidencia, sin un «no», con el motivo, con la casilla si la pide, y sin uno en camino. */
  readonly puedeConfirmar = computed(() => {
    const v = this.veredicto();
    return !!v && !v.no && motivoValido(this.motivo()) && (!v.confirmar || this.confirmo()) && !this.enviando();
  });

  branchLabel(b: string | null | undefined): string { return b ? (warehouseName(b) || b) : 'Sin sucursal'; }
  pesos(n: number | string | null | undefined): string { return money(Number(n || 0)); }
  foliosDe(cs: readonly { folio: string }[]): string { return cs.map((c) => c.folio).join(', '); }

  abrir(o: FacturaPorConfirmar): void {
    this.disparador = (typeof document !== 'undefined' ? document.activeElement : null) as HTMLElement | null;
    // Reabrir la MISMA factura conserva lo escrito: un Esc no tira el motivo (auditoría, 🔴).
    if ((this.factura()?.entity_ref ?? '') !== (o.entity_ref ?? '')) { this.motivo.set(''); this.confirmo.set(false); }
    this.factura.set(o); this.evidencia.set(null); this.error.set(null); this.recienDesbloqueada = null;
    this.visible.set(true);
    this.cargarEvidencia(o);
  }

  /** Al cerrar: el foco vuelve a donde estaba; si se desbloqueó, al «Agregar» de esa factura (el siguiente paso). */
  alCerrar(): void {
    const o = this.recienDesbloqueada;
    const disparador = this.disparador;
    setTimeout(() => {
      const fin = o ? `: ${o.beneficiary} ${o.concept}` : null;
      const agregar = fin ? [...document.querySelectorAll<HTMLElement>('button[aria-label^="Agregar completa al"]')].find((b) => (b.getAttribute('aria-label') ?? '').endsWith(fin)) : null;
      const destino = agregar ?? (disparador && document.contains(disparador) ? disparador : null);
      destino?.focus();
    });
  }

  irAlPagoDeLaCopia(dia: string): void { this.visible.set(false); this.irAlPago.emit(dia); }

  cargarEvidencia(o: FacturaPorConfirmar): void {
    this.cargando.set(true); this.error.set(null);
    this.http.get<CorteEvidenciaHttp>(`${this.base}/corte-evidencia`, { params: { entity_ref: (o.entity_ref ?? '').trim() } })
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (e) => { this.evidencia.set(e); this.cargando.set(false); },
        error: (err) => { this.error.set(this.motivoDeDesbloquear(err, 'leer por qué está bloqueada')); this.cargando.set(false); },
      });
  }

  confirmar(): void {
    const e = this.evidencia();
    const v = this.veredicto();
    // Un doble clic no manda dos (auditoría): mientras va uno, no sale otro.
    if (!e || !v || v.no || this.enviando()) return;
    if (!motivoValido(this.motivo())) { this.error.set(`Escribe el motivo: de ${this.largoMotivo.min} a ${this.largoMotivo.max} letras.`); return; }
    if (v.confirmar && !this.confirmo()) { this.error.set('Confirma que revisaste lo de arriba y que esta factura sigue sin pagarse.'); return; }
    const body: LiberarCorteBody = { entity_ref: e.entity_ref, reason: this.motivo(), ...(v.confirmar ? { confirmo_sin_pagar: true } : {}) };
    this.enviando.set(true); this.error.set(null);
    this.http.post<CorteLiberacionRow>(`${this.base}/corte-liberaciones`, body).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (l) => {
        this.enviando.set(false); this.recienDesbloqueada = this.factura(); this.motivo.set(''); this.confirmo.set(false); this.visible.set(false);
        this.liberada.emit(l);
      },
      error: (err) => { this.enviando.set(false); this.error.set(this.motivoDeDesbloquear(err, 'desbloquear la factura')); },
    });
  }

  /** Los errores de esta acción con palabras de Finanzas: sin red y sin permiso tienen su frase; lo demás, `motivoHttp`. */
  private motivoDeDesbloquear(err: { status?: number } | null | undefined, accion: string): string {
    const st = Number(err?.status ?? 0);
    if (st === 0) return `No se pudo ${accion}: no hay conexión. Revisa la red y reintenta.`;
    if (st === 403) return `No tienes permiso para ${accion}. Lo tiene Tesorería o Finanzas.`;
    return motivoHttp(err, accion);
  }
}
