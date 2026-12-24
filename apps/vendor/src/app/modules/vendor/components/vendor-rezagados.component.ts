import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, concatMap, from, map, of, toArray } from 'rxjs';
import { MOTIVOS_CANCELAR, type MotivoElegido, type PresaleOrderRow } from '@megadulces/contracts';
import { VendorService } from '../vendor.service';
import { VendorMotivoSheetComponent } from './vendor-motivo-sheet.component';

const pesos = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });

/**
 * `[MCP.81]` Rezagados: lo viejo que estorbaba en «Hoy». Lo que nadie surtió se cancela en lote con un motivo (uno por uno
 * en el servidor, con la misma regla que «Cancelar» de la tarjeta); lo cobrado nunca se cancela: se suma a la guía de hoy.
 */
@Component({
  selector: 'app-vendor-rezagados',
  standalone: true,
  imports: [VendorMotivoSheetComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (pidiendoMotivo()) {
      <app-vendor-motivo-sheet titulo="¿Por qué los cancelas?"
        [sub]="cuantos(elegidos().length) + ' · no se surten ni se cobran'" [opciones]="motivos"
        [confirmarTexto]="'Cancelar ' + cuantos(elegidos().length)" [busy]="cancelando()"
        (confirm)="cancelar($event)" (cancel)="pidiendoMotivo.set(false)"></app-vendor-motivo-sheet>
    }
    @if (resultado(); as r) { <p class="rz-msg" [class.bad]="r.mal" role="status">{{ r.texto }}</p> }
    @if (!vencidos().length && !cobrados().length) {
      <p class="rz-vacio">No tienes pedidos rezagados.</p>
    }
    @if (cobrados().length) {
      <section class="rz" aria-labelledby="rz-c">
        <h2 id="rz-c">Cobrados y nunca llevados · {{ cobrados().length }}</h2>
        <ul>
          @for (p of cobrados(); track p.id) {
            <li><span class="rz-d"><b>{{ p.customer_name || p.code }}</b><small>{{ p.code }} · entrega {{ dm(p.requested_delivery_date) }}</small></span><span class="num">{{ dinero(p.link?.total ?? p.total) }}</span></li>
          }
        </ul>
        <button type="button" class="rz-p" [disabled]="ocupado()" (click)="llevar.emit(idsCobrados())">Agregar a la guía de hoy</button>
      </section>
    }
    @if (vencidos().length) {
      <section class="rz" aria-labelledby="rz-v">
        <h2 id="rz-v">Vencidos sin surtir · {{ vencidos().length }}</h2>
        <ul>
          @for (p of vencidos(); track p.id) {
            <li><label><input type="checkbox" [checked]="!fuera().has(p.id)" [disabled]="cancelando()" (change)="alternar(p.id)" />
              <span class="rz-d"><b>{{ p.customer_name || p.code }}</b><small>{{ p.code }} · entrega {{ dm(p.requested_delivery_date) }}</small></span></label>
              <span class="num">{{ dinero(p.total) }}</span></li>
          }
        </ul>
        <button type="button" class="rz-s" [disabled]="!elegidos().length || cancelando()" (click)="pidiendoMotivo.set(true)">Cancelar {{ cuantos(elegidos().length) }}</button>
      </section>
    }
  `,
  styles: [`
    :host { display:block; margin-bottom:var(--sp-4); }
    .rz { border:1px solid var(--border-color); border-radius:var(--r-lg); background:var(--card-bg); padding:var(--sp-3); margin-bottom:var(--sp-3); }
    .rz h2 { margin:0 0 var(--sp-2); font-size:var(--fs-body); font-weight:700; }
    .rz ul { list-style:none; margin:0 0 var(--sp-3); padding:0; }
    .rz li { display:flex; justify-content:space-between; align-items:center; gap:var(--sp-2); min-height:2.75rem; padding:var(--sp-1) 0; border-top:1px solid var(--border-color); font-size:var(--fs-sm); }
    .rz label { flex:1; min-width:0; display:flex; align-items:center; gap:var(--sp-3); min-height:2.75rem; }
    .rz input { width:1.3rem; height:1.3rem; flex:none; accent-color:var(--action); }
    .rz-d { display:flex; flex-direction:column; min-width:0; overflow-wrap:anywhere; }
    .rz-d small { font-size:var(--fs-xs); color:var(--text-muted); }
    .rz-p, .rz-s { width:100%; min-height:2.75rem; border-radius:var(--r-md); font-size:var(--fs-body); font-weight:700; }
    .rz-p { border:0; background:var(--action); color:var(--action-ink); }
    .rz-s { border:1px solid var(--border-color); background:transparent; color:var(--bad-fg); }
    .rz-p:disabled, .rz-s:disabled { opacity:.6; }
    .rz-p:focus-visible, .rz-s:focus-visible, .rz input:focus-visible { outline:2px solid var(--focus-ring); outline-offset:2px; }
    .rz-msg { font-size:var(--fs-sm); padding:var(--sp-2) var(--sp-3); border:1px solid var(--border-color); border-radius:var(--r-md); }
    .rz-msg.bad { color:var(--bad-fg); }
    .rz-vacio { text-align:center; color:var(--text-muted); padding:var(--sp-6); }
    .num { font-family:var(--font-mono); font-variant-numeric:tabular-nums; white-space:nowrap; }
  `],
})
export class VendorRezagadosComponent {
  private readonly vendor = inject(VendorService);
  private readonly destroyRef = inject(DestroyRef);

  readonly vencidos = input.required<PresaleOrderRow[]>();
  readonly cobrados = input.required<PresaleOrderRow[]>();
  /** La guía se está guardando. */
  readonly ocupado = input(false);
  readonly llevar = output<string[]>();
  /** Se canceló al menos uno: hay que volver a pedir las listas. */
  readonly cancelados = output<void>();

  readonly motivos = MOTIVOS_CANCELAR;
  readonly fuera = signal<ReadonlySet<string>>(new Set());
  readonly pidiendoMotivo = signal(false);
  readonly cancelando = signal(false);
  readonly resultado = signal<{ texto: string; mal: boolean } | null>(null);
  readonly elegidos = computed(() => this.vencidos().filter((p) => !this.fuera().has(p.id)));
  readonly idsCobrados = computed(() => this.cobrados().map((p) => p.id));

  alternar(id: string): void {
    const s = new Set(this.fuera());
    if (!s.delete(id)) s.add(id);
    this.fuera.set(s);
  }

  /** De uno en uno: si alguno ya lo tomó el surtidor, ése no se cancela y los demás sí. Se dice cuál. */
  cancelar(motivo: MotivoElegido): void {
    const lote = this.elegidos();
    if (!lote.length || this.cancelando()) return;
    this.cancelando.set(true);
    from(lote).pipe(
      concatMap((p) => this.vendor.cancelarConMotivo(p.id, motivo).pipe(map(() => ({ p, ok: true })), catchError(() => of({ p, ok: false })))),
      toArray(),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe((r) => {
      const mal = r.filter((x) => !x.ok).map((x) => x.p.code);
      const bien = r.length - mal.length;
      this.cancelando.set(false);
      this.pidiendoMotivo.set(false);
      this.resultado.set({
        texto: (bien ? 'Se ' + (bien === 1 ? 'canceló 1 pedido.' : 'cancelaron ' + bien + ' pedidos.') : 'No se canceló ninguno.')
          + (mal.length ? ' No se pudo: ' + mal.join(', ') + '. Intenta de nuevo.' : ''),
        mal: mal.length > 0,
      });
      if (bien) this.cancelados.emit();
    });
  }

  cuantos(n: number): string { return n + (n === 1 ? ' pedido' : ' pedidos'); }
  dinero(n: number | null | undefined): string { return pesos.format(Number(n) || 0); }
  dm(f: string | null | undefined): string { const [, m, d] = (f ?? '').slice(0, 10).split('-'); return d ? d + '/' + m : '—'; }
}
