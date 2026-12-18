import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, computed, effect, inject, input, linkedSignal, signal } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import type { DiferenciaDeCarga, PorEtiquetarEnCarga, ResultadoDeCarga } from '@megadulces/contracts';
import { RecepcionEtiquetasSocketService } from '../../recepcion-etiquetas-socket.service';
import { hoyMexico } from '../dia-mx';
import { motivoHttp, type ErrorHttpLike } from '../../shared/http-motivo';
import { esSinRed } from '../anden-offline';
import { ScanFieldComponent } from '../components/scan-field.component';
import { CargaEnCursoService } from './carga-en-curso.service';
import { contadoContra, cuantoDifiere, embarques, enSuEmbarque, esConteoCambio, resumen } from './conteo-de-carga';

/**
 * `[PQ.190]` Las diferencias de la carga, ya contada, y su cierre (anexo T §10.9, DT13 y DT25).
 *
 * Arriba lo que falta y lo que sobra, por producto y en las cajas con que se embarcó. De aquí se sale por tres lados: contar
 * un producto de cero, escanear la caja que apareció, o cerrar. Cerrar no tiene vuelta, así que se confirma con lo que va a
 * pasar; y si alguien contó algo después, no cierra: hay que volver a ver las diferencias.
 */
@Component({
  selector: 'app-anden-diferencias',
  standalone: true,
  imports: [ButtonModule, NgTemplateOutlet, ScanFieldComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ad">
      <header class="ad-hd">
        <button type="button" class="ad-bt" [disabled]="carga.cerrando()" (click)="carga.seguirContando()">← Seguir contando</button>
        <h2 class="ad-t">{{ titulo() }}</h2>
        <p class="ad-tx">De {{ carga.carga()?.origin_name }}@if (cuenta().cuadran; as n) { · {{ n }} {{ n === 1 ? 'producto cuadra' : 'productos cuadran' }} }@if (resultado().labeled_boxes; as n) { · {{ n }} {{ n === 1 ? 'caja con etiqueta' : 'cajas con etiqueta' }} }</p>
      </header>

      @if (faltan().length) {
        <section aria-labelledby="ad-f">
          <h3 id="ad-f" class="ad-h">Faltan <span>{{ faltan().length }}</span></h3>
          <ng-container [ngTemplateOutlet]="lista" [ngTemplateOutletContext]="{ $implicit: faltan() }" />
        </section>
      }
      @if (sobran().length) {
        <section aria-labelledby="ad-s">
          <h3 id="ad-s" class="ad-h">Sobran <span>{{ sobran().length }}</span></h3>
          <ng-container [ngTemplateOutlet]="lista" [ngTemplateOutletContext]="{ $implicit: sobran() }" />
        </section>
      }
      @if (resultado().crossed.length) {
        <section aria-labelledby="ad-c">
          <h3 id="ad-c" class="ad-h">No cuadran por embarque <span>{{ resultado().crossed.length }}</span></h3>
          <ul class="ad-lista">
            @for (c of resultado().crossed; track c.sku + '|' + c.unit) {
              <li class="ad-item">
                <p class="ad-nm">{{ c.name || c.sku }}</p>
                @for (e of c.shipments; track e.shipment) {
                  <p class="ad-tx">Embarque {{ e.shipment }}: <b>{{ enSuEmbarque(c, e) }}</b></p>
                }
              </li>
            }
          </ul>
        </section>
      }
      @if (resultado().not_arrived.length) {
        <section aria-labelledby="ad-n">
          <h3 id="ad-n" class="ad-h">No llegó <span>{{ resultado().not_arrived.length }}</span></h3>
          <ul class="ad-lista">
            @for (e of resultado().not_arrived; track e.session_id) {
              <li class="ad-item ad-solo"><p class="ad-nm">Embarque {{ e.shipment }}</p><p class="ad-tx">Sigue pendiente</p></li>
            }
          </ul>
        </section>
      }

      @if (porEtiquetar().length) {
        <section aria-labelledby="ad-e">
          <h3 id="ad-e" class="ad-h">Caducidad de las cajas sin etiqueta <span>{{ porEtiquetar().length }}</span></h3>
          @if (avisoPc(); as a) { <p class="ad-tx" [class.ad-mal]="a.falta">{{ a.texto }}</p> }
          <ul class="ad-lista">
            @for (p of porEtiquetar(); track p.sku) {
              <li class="ad-item" [attr.data-sku]="p.sku">
                <div class="ad-ren">
                  <p class="ad-nm">{{ p.name || p.sku }}</p>
                  <p class="ad-n">{{ p.boxes }} {{ p.boxes === 1 ? 'caja' : 'cajas' }}</p>
                </div>
                <div class="ad-cad">
                  <input class="ad-in" type="month" [min]="mesHoy" [value]="mesDe(p)" [disabled]="carga.cerrando()"
                    [attr.aria-label]="'Caducidad de ' + (p.name || p.sku)"
                    (change)="anotar(p, $any($event.target).value || undefined)" />
                  <button type="button" class="ad-bt" [attr.aria-pressed]="noTrae(p)" [disabled]="carga.cerrando()" (click)="anotar(p, null)">No trae</button>
                </div>
                @if (faltaDe() === p.sku) { <p class="ad-tx ad-mal" role="alert">Falta su caducidad.</p> }
              </li>
            }
          </ul>
        </section>
      }

      @if (!carga.cerrando()) {
        <section class="ad-mas" aria-labelledby="ad-m">
          <h3 id="ad-m" class="ad-h">¿Apareció otra caja?</h3>
          <app-scan-field
            [valor]="codigo()" [soloLector]="true" [refocoTick]="refoco()" etiqueta="Código de la caja" placeholder="Escanea la caja"
            (valorChange)="codigo.set($event)" (enter)="leer()" (sinCamara)="sinCamara.set($event)" />
          @if (sinCamara(); as m) { <p class="ad-tx" role="alert">{{ m }}</p> }
        </section>
      }

      <div class="ad-pie">
        @if (error(); as m) { <p class="ad-tx ad-mal" role="alert">{{ m }}</p> }
        @if (!resultado().arrived.length) {
          <p class="ad-tx">No llegó ningún embarque: no hay nada que cerrar.</p>
        } @else if (cambio()) {
          <button pButton type="button" class="ad-go" [disabled]="carga.terminando()" (pointerdown)="$event.preventDefault()" (click)="carga.terminar()">
            {{ carga.terminando() ? 'Buscando diferencias…' : 'Actualizar diferencias' }}
          </button>
        } @else {
          @if (confirmando() && !carga.cerrando()) {
            <p class="ad-tx" role="status"><b>{{ queSeCierra() }}</b> {{ queMas() }}</p>
          }
          <div class="ad-fila">
            @if (confirmando() && !carga.cerrando()) {
              <button type="button" class="ad-bt ad-no" (pointerdown)="$event.preventDefault()" (click)="confirmar(false)">Revisar</button>
            }
            <button pButton type="button" class="ad-go" [disabled]="carga.cerrando() || carga.recontando()" (pointerdown)="$event.preventDefault()" (click)="cerrar()">
              {{ carga.cerrando() ? 'Cerrando…' : confirmando() ? 'Sí, cerrar' : 'Cerrar recepción' }}
            </button>
          </div>
        }
      </div>
    </div>

    <ng-template #lista let-ds>
      <ul class="ad-lista">
        @for (d of ds; track d.sku + '|' + d.unit) {
          <li class="ad-item">
            <div class="ad-ren">
              <p class="ad-nm">{{ d.name || d.sku }}</p>
              <p class="ad-n">{{ cuantoDifiere(d) }}</p>
            </div>
            <p class="ad-tx">{{ contadoContra(d) }}</p>
            <p class="ad-tx ad-ch">{{ pie(d) }}</p>
            @if (d.factor_mismatch) { <p class="ad-tx">El embarque y el catálogo no coinciden en cuánto trae.</p> }
            @if (errorRecontar()?.sku === d.sku) { <p class="ad-tx ad-mal" role="alert">{{ errorRecontar()?.texto }}</p> }
            @if (d.counted) {
              <button type="button" class="ad-bt" [disabled]="carga.recontando() || carga.cerrando()" (pointerdown)="$event.preventDefault()" (click)="recontar(d)">Contar de cero</button>
            }
          </li>
        }
      </ul>
    </ng-template>
  `,
  styles: [`
    :host { display: block; scroll-margin-top: var(--sp-4); }
    .ad { display: flex; flex-direction: column; gap: var(--sp-4); }
    .ad p { margin: 0; }
    .ad-hd { display: flex; flex-direction: column; align-items: flex-start; gap: var(--sp-1); }
    .ad-t { margin: var(--sp-1) 0 0; font-size: var(--fs-h1); font-weight: var(--fw-black); line-height: 1.1; letter-spacing: -0.01em; font-variant-numeric: tabular-nums; text-wrap: balance; }
    .ad-tx { font-size: var(--fs-sm); line-height: 1.45; color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .ad-tx b { color: var(--text-main); }
    .ad-ch { font-size: var(--fs-xs); }
    .ad-mal { color: var(--bad-soft-fg); }
    .ad-h { display: flex; align-items: baseline; justify-content: space-between; gap: var(--sp-2); margin: 0 0 var(--sp-2); font-size: var(--fs-body); font-weight: var(--fw-bold); }
    .ad-h span { font-size: var(--fs-sm); font-weight: var(--fw-regular); color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .ad-lista { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-2); }
    .ad-item {
      display: flex; flex-direction: column; align-items: flex-start; gap: var(--sp-1); padding: var(--sp-3);
      background: var(--card-bg); border: 1px solid var(--border-color); border-radius: var(--r-md);
    }
    .ad-item .ad-bt { margin-top: var(--sp-2); }
    .ad-solo { flex-direction: row; align-items: baseline; justify-content: space-between; gap: var(--sp-3); }
    .ad-ren { display: flex; align-items: baseline; justify-content: space-between; gap: var(--sp-3); width: 100%; }
    .ad-nm { font-size: var(--fs-body); font-weight: var(--fw-medium); line-height: 1.3; overflow-wrap: anywhere; }
    .ad-n { flex: none; max-width: 50%; font-size: var(--fs-h3); font-weight: var(--fw-bold); line-height: 1.2; text-align: right; font-variant-numeric: tabular-nums; }
    .ad-bt {
      min-height: 44px; padding: 0 var(--sp-3); cursor: pointer;
      background: var(--card-bg); color: var(--text-main); border: 1px solid var(--border-color); border-radius: var(--r-md);
      font: inherit; font-size: var(--fs-sm); font-weight: var(--fw-bold);
    }
    .ad-bt:disabled { color: var(--text-faint); cursor: not-allowed; }
    .ad-bt:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    .ad-fila { display: flex; gap: var(--sp-2); }
    .ad-go { flex: 1; min-height: 52px; justify-content: center; font-weight: var(--fw-bold); }
    .ad-no { min-height: 52px; }
    .ad-cad { display: flex; gap: var(--sp-2); width: 100%; }
    .ad-in {
      flex: 1; min-width: 0; min-height: 44px; padding: 0 var(--sp-3); box-sizing: border-box;
      background: var(--card-bg); color: var(--text-main); border: 1px solid var(--border-color); border-radius: var(--r-md);
      font: inherit; font-size: var(--fs-body); font-variant-numeric: tabular-nums;
    }
    .ad-in:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
    .ad-cad .ad-bt[aria-pressed='true'] { border-color: var(--text-main); }
    .ad-pie {
      position: sticky; bottom: 0; z-index: 1; display: flex; flex-direction: column; gap: var(--sp-2);
      padding: var(--sp-2) 0 calc(var(--sp-2) + env(safe-area-inset-bottom)); background: var(--layout-bg);
    }
  `],
})
export class AndenDiferenciasComponent {
  readonly carga = inject(CargaEnCursoService);
  private readonly canal = inject(RecepcionEtiquetasSocketService);
  private readonly raiz = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  readonly resultado = input.required<ResultadoDeCarga>();

  // `[PQ.199]` Las cajas que llegaron sin etiqueta: se etiquetan al cerrar, con su caducidad (DT41).
  readonly porEtiquetar = computed(() => this.resultado().to_label ?? []);
  readonly mesHoy = hoyMexico().slice(0, 7);
  /** El producto cuya caducidad faltó al querer cerrar. */
  readonly faltaDe = signal<string | null>(null);
  /** Dónde van a salir las etiquetas: en esta PC, o en la PC del andén de la misma persona. */
  readonly avisoPc = computed<{ texto: string; falta: boolean } | null>(() => {
    if (this.carga.imprimeAqui) return { texto: 'Las etiquetas salen en esta PC al cerrar.', falta: false };
    const n = this.canal.pcs();
    if (n == null) return null;
    return n > 0
      ? { texto: 'Las etiquetas salen en tu PC del andén al cerrar.', falta: false }
      : { texto: 'Abre Recibir camión en la PC del andén con tu usuario: ahí salen las etiquetas.', falta: true };
  });

  readonly codigo = signal('');
  readonly refoco = signal(0);
  readonly sinCamara = signal<string | null>(null);
  /** Se tocó «Cerrar recepción» y falta decir que sí. Con otras diferencias se vuelve a preguntar: se confirmaron aquéllas. */
  readonly confirmando = linkedSignal<ResultadoDeCarga, boolean>({ source: this.resultado, computation: () => false });
  readonly errorRecontar = signal<{ sku: string; texto: string } | null>(null);

  readonly cuantoDifiere = cuantoDifiere;
  readonly contadoContra = contadoContra;
  readonly enSuEmbarque = enSuEmbarque;

  readonly faltan = computed(() => this.resultado().differences.filter((d) => d.kind === 'faltante'));
  readonly sobran = computed(() => this.resultado().differences.filter((d) => d.kind === 'sobrante'));
  readonly cuenta = computed(() => resumen(this.resultado()));
  readonly titulo = computed(() => {
    const n = this.cuenta().porRevisar;
    if (n) return `${n} ${n === 1 ? 'diferencia' : 'diferencias'}`;
    return this.resultado().not_arrived.length ? 'Lo que llegó cuadra' : 'Todo cuadra';
  });

  readonly cambio = computed(() => esConteoCambio(this.carga.falla()));
  readonly error = computed(() => {
    const e = this.carga.falla();
    if (!e) return null;
    if (this.cambio()) return 'Alguien contó algo después. Revisa las diferencias otra vez.';
    if (esSinRed(e)) return 'Se cortó la conexión. Reintenta: lo que ya cerró no se repite.';
    return motivoHttp(e as ErrorHttpLike, 'cerrar la recepción');
  });

  readonly queSeCierra = computed(() => {
    const n = this.resultado().arrived.length;
    return n === 1 ? 'Se recibe 1 embarque y entra a la existencia.' : `Se reciben ${n} embarques y entran a la existencia.`;
  });
  readonly queMas = computed(() => {
    const falta = this.faltan().length || this.resultado().crossed.length;
    return `${falta ? `Lo que falta se reclama a ${this.carga.carga()?.origin_name}. ` : ''}No se puede deshacer.`;
  });

  constructor() {
    // Se llega desde el final de lo contado: sin esto, las primeras diferencias quedan fuera de la vista.
    afterNextRender(() => this.raiz.scrollIntoView?.({ block: 'start' }));
    // En el teléfono, con cajas por etiquetar: saber si hay una PC de la misma persona que las imprima.
    let conectado = false;
    effect(() => {
      if (conectado || this.carga.imprimeAqui || !this.porEtiquetar().length) return;
      conectado = true;
      this.canal.conectar(false);
    });
    inject(DestroyRef).onDestroy(() => { if (conectado) this.canal.desconectar(); });
  }

  /** La clave, para ubicarlo en el anaquel, y de qué embarque es. */
  pie(d: DiferenciaDeCarga): string {
    return [d.sku, embarques(d.shipments)].filter(Boolean).join(' · ');
  }

  /** La caja que apareció: se cuenta, y con eso se vuelve a contar. Estas diferencias ya no son. */
  leer(): void {
    const codigo = this.codigo().trim();
    this.codigo.set('');
    if (codigo) this.carga.leer(codigo);
  }

  recontar(d: DiferenciaDeCarga): void {
    this.errorRecontar.set(null);
    this.confirmando.set(false);
    this.carga.recontar(d.sku)?.subscribe({
      next: () => this.carga.seguirContando({ sku: d.sku, name: d.name }),
      error: (e) => this.errorRecontar.set({ sku: d.sku, texto: motivoHttp(e as ErrorHttpLike, 'contar de cero el producto') }),
    });
    this.enfocar();
  }

  cerrar(): void {
    // Sin la caducidad de una caja sin etiqueta no se cierra: se lleva a la que falta.
    const falta = this.carga.faltanCaducidades()[0];
    if (falta) {
      this.faltaDe.set(falta.sku);
      this.confirmando.set(false);
      this.raiz.querySelector<HTMLInputElement>(`[data-sku="${CSS.escape(falta.sku)}"] input`)?.focus();
      return;
    }
    this.faltaDe.set(null);
    if (this.confirmando()) this.carga.cerrar();
    else this.confirmar(true);
    this.enfocar();
  }

  mesDe(p: PorEtiquetarEnCarga): string {
    return this.carga.caducidades()[p.sku] ?? '';
  }

  noTrae(p: PorEtiquetarEnCarga): boolean {
    return this.carga.caducidades()[p.sku] === null;
  }

  anotar(p: PorEtiquetarEnCarga, mes: string | null | undefined): void {
    this.carga.anotarCaducidad(p.sku, mes);
    if (this.faltaDe() === p.sku && mes !== undefined) this.faltaDe.set(null);
    this.confirmando.set(false);
  }

  confirmar(si: boolean): void {
    this.confirmando.set(si);
    this.enfocar();
  }

  private enfocar(): void {
    this.refoco.update((n) => n + 1);
  }
}
