import { ChangeDetectionStrategy, Component, ElementRef, afterNextRender, computed, inject, input, output } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import type { CierreDeCarga } from '@megadulces/contracts';
import { motivoHttp, type ErrorHttpLike } from '../../shared/http-motivo';
import { esSinRed } from '../anden-offline';
import { CargaEnCursoService } from './carga-en-curso.service';
import { cuantoDifiere, esConteoCambio } from './conteo-de-carga';

/**
 * `[PQ.190]` Qué quedó al cerrar la carga (anexo T §10.9, maqueta 3): cuántos embarques se recibieron, cuál no cerró y por
 * qué, y lo que todavía pide algo de alguien. Cada renglón sale de lo que el servidor guardó, no de lo que se iba a hacer.
 */
@Component({
  selector: 'app-anden-cierre',
  standalone: true,
  imports: [ButtonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="af">
      <header class="af-hd">
        <h2 class="af-t" tabindex="-1">@if (cierre().closed.length) { <i class="pi pi-check-circle" aria-hidden="true"></i> }{{ titulo() }}</h2>
        <p class="af-tx">De {{ origen() }}</p>
      </header>

      @if (cierre().failed.length) {
        <section aria-labelledby="af-m" class="af-mal">
          <h3 id="af-m" class="af-h">{{ cierre().failed.length === 1 ? '1 embarque no cerró' : cierre().failed.length + ' embarques no cerraron' }}</h3>
          <ul class="af-lista">
            @for (e of cierre().failed; track e.session_id) {
              <li><b>Embarque {{ e.shipment }}</b><span class="af-tx">{{ e.reason }}</span></li>
            }
          </ul>
        </section>
      }
      @if (cierre().not_arrived.length) {
        <section aria-labelledby="af-n">
          <h3 id="af-n" class="af-h">{{ cierre().not_arrived.length }} no {{ cierre().not_arrived.length === 1 ? 'llegó' : 'llegaron' }}</h3>
          <ul class="af-lista">
            @for (e of cierre().not_arrived; track e.session_id) {
              <li><b>Embarque {{ e.shipment }}</b><span class="af-tx">Sigue pendiente</span></li>
            }
          </ul>
        </section>
      }
      @if (cierre().claimed; as n) {
        <p class="af-dato"><b>{{ n }} {{ n === 1 ? 'faltante' : 'faltantes' }}</b> {{ n === 1 ? 'reclamado' : 'reclamados' }} a {{ origen() }}</p>
      }
      @if (cierre().closed.length && cierre().to_report.length) {
        <section aria-labelledby="af-r">
          <h3 id="af-r" class="af-h">{{ cierre().to_report.length }} por reportar a {{ origen() }}</h3>
          <ul class="af-lista">
            @for (d of cierre().to_report; track d.sku + '|' + d.unit) {
              <li><b>{{ d.name || d.sku }}</b><span class="af-tx">{{ cuantoDifiere(d) }} de más</span></li>
            }
          </ul>
        </section>
      }
      @if (cierre().not_stocked.length) {
        <section aria-labelledby="af-c">
          <h3 id="af-c" class="af-h">{{ cierre().not_stocked.length }} sin entrar a la existencia</h3>
          <ul class="af-lista">
            @for (p of cierre().not_stocked; track p.sku) {
              <li><b>{{ p.name || p.sku }}</b><span class="af-tx">{{ p.name && p.name !== p.sku ? p.sku + ' no está' : 'No está' }} en el catálogo</span></li>
            }
          </ul>
        </section>
      }
      @if (etiquetas(); as n) {
        <section aria-labelledby="af-e">
          <h3 id="af-e" class="af-h">{{ n }} {{ n === 1 ? 'etiqueta' : 'etiquetas' }} de cajas</h3>
          @if (carga.imprimeAqui) {
            <div class="af-fila af-et">
              <p class="af-tx">Se imprimieron en esta PC.</p>
              <button type="button" class="af-bt" (click)="carga.reimprimir()">Reimprimir</button>
            </div>
          } @else if (cierre().pcs_printing) {
            <p class="af-tx">Salen en tu PC del andén.</p>
          } @else {
            <div class="af-fila af-et">
              <p class="af-tx af-err">No hay PC abierta. Abre Recibir compra en la PC del andén con tu usuario.</p>
              <button type="button" class="af-bt" [disabled]="carga.cerrando()" (click)="carga.cerrar()">{{ carga.cerrando() ? 'Mandando…' : 'Mandar otra vez' }}</button>
            </div>
          }
        </section>
      }
      @if (cierre().closed.length) {
        <p class="af-tx">Las caducidades que falten se capturan en Inventario › Por&nbsp;fechar.</p>
      }

      <div class="af-pie">
        @if (error(); as m) { <p class="af-tx af-err" role="alert">{{ m }}</p> }
        <div class="af-fila">
          @if (cierre().failed.length && !cambio()) {
            <button type="button" class="af-bt" [disabled]="carga.cerrando()" (click)="cierre().closed.length ? salir.emit() : carga.seguirContando()">
              {{ cierre().closed.length ? 'Salir' : 'Seguir contando' }}
            </button>
            <button pButton type="button" class="af-go" [disabled]="carga.cerrando()" (click)="carga.cerrar()">{{ carga.cerrando() ? 'Cerrando…' : 'Reintentar' }}</button>
          } @else {
            <button pButton type="button" class="af-go" (click)="salir.emit()">{{ cambio() ? 'Volver' : 'Siguiente carga' }}</button>
          }
        </div>
      </div>
    </div>
  `,
  styles: [`
    :host { display: block; scroll-margin-top: var(--sp-4); }
    .af { display: flex; flex-direction: column; gap: var(--sp-4); }
    .af p { margin: 0; }
    .af-hd { display: flex; flex-direction: column; gap: var(--sp-1); }
    .af-t { margin: 0; font-size: var(--fs-h1); font-weight: var(--fw-black); line-height: 1.15; letter-spacing: -0.01em; font-variant-numeric: tabular-nums; text-wrap: balance; }
    /* El foco llega solo, para que se lea el resultado: no es algo que se toque. En alto contraste sí se dibuja. */
    .af-t:focus-visible { outline: 2px solid transparent; }
    .af-t .pi { margin-right: var(--sp-2); font-size: 0.9em; }
    .af-tx { font-size: var(--fs-sm); line-height: 1.45; color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .af-err { color: var(--bad-soft-fg); }
    .af-dato { font-size: var(--fs-body); line-height: 1.4; }
    .af-h { margin: 0 0 var(--sp-2); font-size: var(--fs-body); font-weight: var(--fw-bold); }
    .af-mal .af-h { color: var(--bad-soft-fg); }
    .af-mal li { border-left: 3px solid var(--bad-fg); }
    .af-lista { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-1); }
    .af-lista li {
      display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 2px var(--sp-3); padding: var(--sp-3);
      background: var(--card-bg); border: 1px solid var(--border-color); border-radius: var(--r-md); font-size: var(--fs-sm); overflow-wrap: anywhere;
    }
    .af-bt {
      min-height: 52px; padding: 0 var(--sp-3); cursor: pointer;
      background: var(--card-bg); color: var(--text-main); border: 1px solid var(--border-color); border-radius: var(--r-md);
      font: inherit; font-size: var(--fs-sm); font-weight: var(--fw-bold);
    }
    .af-bt:disabled { color: var(--text-faint); cursor: not-allowed; }
    .af-bt:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    .af-fila { display: flex; gap: var(--sp-2); }
    .af-et { align-items: center; justify-content: space-between; flex-wrap: wrap; }
    .af-go { flex: 1; min-height: 52px; justify-content: center; font-weight: var(--fw-bold); }
    .af-pie {
      position: sticky; bottom: 0; z-index: 1; display: flex; flex-direction: column; gap: var(--sp-2);
      padding: var(--sp-2) 0 calc(var(--sp-2) + env(safe-area-inset-bottom)); background: var(--layout-bg);
    }
  `],
})
export class AndenCierreComponent {
  readonly carga = inject(CargaEnCursoService);

  readonly cierre = input.required<CierreDeCarga>();
  readonly salir = output<void>();

  readonly cuantoDifiere = cuantoDifiere;
  /** `[PQ.199]` Cuántas etiquetas de cajas salieron del cierre (las de cajas que llegaron sin etiqueta). */
  readonly etiquetas = computed(() => (this.cierre().labels ?? []).reduce((n, e) => n + (e.etiquetas?.length ?? 0), 0));
  readonly origen = computed(() => this.carga.carga()?.origin_name ?? '');
  readonly titulo = computed(() => {
    const n = this.cierre().closed.length;
    if (!n) return 'No se recibió ningún embarque';
    return `${n} ${n === 1 ? 'embarque recibido' : 'embarques recibidos'}`;
  });

  /** Se reintentó y ya no es la carga que se vio: lo que falta se recibe abriéndola otra vez. */
  readonly cambio = computed(() => this.carga.cerrada() || esConteoCambio(this.carga.falla()));
  readonly error = computed(() => {
    const e = this.carga.falla();
    if (!e) return null;
    if (this.cambio()) return 'La carga cambió. Ábrela otra vez para recibir lo que falta.';
    return esSinRed(e) ? 'Se cortó la conexión. Reintenta: lo que ya cerró no se repite.' : motivoHttp(e as ErrorHttpLike, 'cerrar la recepción');
  });

  constructor() {
    const raiz = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    // El campo del lector ya no está: el foco va al resultado, no al botón, para que un Enter que llegue tarde no lo toque.
    afterNextRender(() => {
      raiz.scrollIntoView?.({ block: 'start' });
      raiz.querySelector<HTMLElement>('.af-t')?.focus({ preventScroll: true });
    });
  }
}
