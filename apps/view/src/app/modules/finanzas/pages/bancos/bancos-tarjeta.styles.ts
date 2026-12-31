/**
 * `[CB.118]` Lo que comparten las dos vistas de Compras con tarjeta (las compras y las tarjetas): encabezado, lista, ventana
 * con sus opciones y la barra de la acción. Nació en `bancos-tarjeta.component.ts` (`[CB.113]`).
 */
export const TARJETA_STYLES = `
  :host { display: block; container-type: inline-size; }
  .tj-head { margin-bottom: var(--sp-3); }
  .tj-q { margin: 0 0 var(--sp-1); font-size: var(--fs-sm); font-weight: 600; color: var(--text-muted); }
  .tj-primary { margin: 0; font-size: var(--fs-h2); font-weight: 700; color: var(--text-main); font-variant-numeric: tabular-nums; }
  .tj-sub { font-size: var(--fs-body); font-weight: 400; color: var(--text-muted); }
  .tj-secondary { margin: var(--sp-1) 0 0; font-size: var(--fs-sm); display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-1); }
  .tj-apagada { color: var(--warn-soft-fg); }
  .tj-msg { margin: var(--sp-2) 0 0; font-size: var(--fs-sm); }
  .tj-msg--panel { margin: 0 0 var(--sp-3); padding: var(--sp-2); border: 1px solid var(--border-color); border-radius: var(--r-md); }
  .tj-msg--panel.tj-vacio { margin: 0; padding: 0; border: 0; }
  .tj-msg:empty { margin: 0; }
  .tj-mal { color: var(--bad-fg); }
  .tj-sec { margin-top: var(--sp-4); }
  .tj-barra { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--sp-2); margin-bottom: var(--sp-2); }
  .tj-barra .fb-card-title { margin: 0; }
  .tj-buscar { flex: 0 1 22rem; min-width: 0; }
  .tj-buscar input { width: 100%; }
  .tj-motivo { font-size: var(--fs-sm); color: var(--text-muted); }
  .tj-ico-mal { color: var(--bad-fg); }
  .tj-nota { font-size: var(--fs-sm); margin: 0 0 var(--sp-2); }
  .tj-dl { display: grid; grid-template-columns: minmax(8rem, auto) 1fr; gap: var(--sp-1) var(--sp-3); margin: 0 0 var(--sp-3); font-size: var(--fs-sm); }
  .tj-dl dt { color: var(--text-muted); }
  .tj-dl dd { margin: 0; word-break: break-word; }
  .tj-opciones { display: flex; flex-direction: column; gap: var(--sp-1); margin-bottom: var(--sp-2); }
  .tj-op { display: flex; align-items: flex-start; gap: var(--sp-2); padding: var(--sp-2); border: 1px solid var(--border-color); border-radius: var(--r-md);
           font-size: var(--fs-sm); cursor: pointer; }
  /* Lo elegido se ve por el radio y el fondo; el color de acción queda sólo para el botón principal. */
  .tj-op.is-sel { border-color: var(--text-muted); background: var(--overlay-selected); }
  .tj-op > span { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  /* Dentro de la ventana el rótulo va alineado con su campo (el relleno es de los paneles de Bancos). */
  .fb-pnl-title { display: block; margin: 0 0 var(--sp-1); padding: 0; font-size: var(--fs-sm); font-weight: 600; color: var(--text-main); }
  /* El estilo de PrimeNG para la celda le gana a .comm-num: sin esto las cifras quedan a la izquierda. */
  th.comm-num, td.comm-num { text-align: right; }
  .tj-uuid { font-size: var(--fs-xs); word-break: break-all; }
  .tj-partes { list-style: none; margin: 0 0 var(--sp-3); padding: 0; font-size: var(--fs-sm); display: flex; flex-direction: column; gap: var(--sp-1); }
  .tj-partes li { display: flex; flex-wrap: wrap; gap: var(--sp-1) var(--sp-3); }
  /* Pegada al borde de la ventana: el relleno de app-side-peek (1.25rem) dejaba ver el formulario por debajo de la barra. */
  .tj-acciones { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2); margin: var(--sp-3) 0 -1.25rem; border-top: 1px solid var(--border-color);
                 position: sticky; bottom: -1.25rem; padding: var(--sp-3) 0 calc(var(--sp-3) + env(safe-area-inset-bottom)); background: var(--card-bg); z-index: 1; }
  .tj-acciones .tj-nota { margin: 0; }
  .tj-select { width: 100%; margin-bottom: var(--sp-2); }
  @media (pointer: coarse) {
    .tj-op, .tj-principal, .tj-fila-btn { min-height: var(--tap-min); }
  }
`;
