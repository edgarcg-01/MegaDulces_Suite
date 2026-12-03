import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { CommonModule } from '@angular/common';
import type { EstadoDelSegmento } from './ruta-del-vale';

/**
 * `[GZ.5d]` — **La barrita de la ruta**, en una sola pieza.
 *
 * Nace el 2026-12-03, cuando el tablero de gastos (`/finanzas/gastos-tablero`) tuvo que mostrar la
 * ETAPA igual que `/finanzas/mis-gastos` (pedido de Edgar: «cambiar la card y la columna por etapa
 * como en mis gastos»). La barrita vivía en los estilos de Mis gastos: copiarla habría sido el caso
 * que ADR-056 prohíbe —un primitivo inventado en una fase, reimplementado en la siguiente—, así que
 * se extrae acá y las dos pantallas la usan.
 *
 * ⛔ **No sabe de dominio.** Recibe los segmentos ya resueltos (`segmentosDeLaRuta` para un vale de
 * la Suite; la escalera de Kepler para una solicitud del tablero) y su lectura en palabras. Lo que
 * significa cada paso lo decide quien la usa — esta pieza sólo lo dibuja.
 *
 * ⭐ El color NUNCA va solo: la barra es `aria-hidden` y al lado viaja el texto para el lector de
 * pantalla. En `forced-colors` los rellenos se vuelven `CanvasText` para que los pasos se sigan
 * distinguiendo sin color.
 *
 * El ancho y el margen los pone quien la usa, con una clase en el propio elemento
 * (`<app-ruta-mini class="mg-mini" …>`): la pieza no decide cuánto mide la columna ajena.
 */
@Component({
  selector: 'app-ruta-mini',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span class="rm-barra" aria-hidden="true">@for (s of segmentos; track $index) {<span class="rm-seg" [attr.data-estado]="s"></span>}</span>
    <span class="rm-sr">{{ resumen }}</span>
  `,
  styles: [`
    :host { display: block; }
    .rm-barra { display: flex; gap: 2px; }
    .rm-seg { flex: 1; height: 6px; border-radius: 2px; box-sizing: border-box; border: 1px solid var(--fg-3); background: transparent; }
    .rm-seg[data-estado='hecho'] { background: var(--fg-1); border-color: var(--fg-1); }
    .rm-seg[data-estado='actual'] { background: var(--action); border-color: var(--action); }
    .rm-seg[data-estado='mal'] { background: var(--bad-fg); border-color: var(--bad-fg); }
    .rm-seg[data-estado='no_aplica'], .rm-seg[data-estado='sin_medir'] { border-style: dashed; }
    .rm-seg[data-estado='cortado'] { border-color: var(--border-color); }
    /* Sólo para el lector: la barra es decoración del texto, no al revés. */
    .rm-sr { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0; }
    @media (forced-colors: active) {
      .rm-seg { forced-color-adjust: none; border-color: CanvasText; }
      .rm-seg[data-estado='hecho'], .rm-seg[data-estado='actual'], .rm-seg[data-estado='mal'] { background: CanvasText; }
      .rm-seg[data-estado='cortado'] { border-color: GrayText; }
    }
  `],
})
export class RutaMiniComponent {
  /** Un estado por paso, en orden. Vacío = no se dibuja nada (no se inventa una ruta). */
  @Input() segmentos: readonly EstadoDelSegmento[] = [];
  /** La misma barra en palabras: «Paso 3 de 6, Comprobante: toca ahora». */
  @Input() resumen = '';
}
