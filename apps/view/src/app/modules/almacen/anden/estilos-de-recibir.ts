/** `[PQ.112.23]` Lo que comparten las pantallas de «Recibir compra» (DR46): cajas, renglones, títulos y botones de 44 px o más. */
export const ESTILOS_DE_RECIBIR = `
  .rc-pila { display: flex; flex-direction: column; gap: var(--sp-2); }
  .rc-pila > * { min-width: 0; }
  .rc-h { display: flex; justify-content: space-between; align-items: center; gap: var(--sp-2); margin: var(--sp-1) 0 0; min-height: 1.5rem; }
  .rc-h h3 { margin: 0; font-size: var(--fs-sm); font-weight: var(--fw-bold); color: var(--text-main); }
  .rc-h small { font-size: var(--fs-xs); font-weight: var(--fw-regular); color: var(--text-muted); }
  .rc-caja { padding: var(--sp-3); background: var(--card-bg); border: 1px solid var(--border-color); border-radius: var(--r-md); font-size: var(--fs-body); }
  .rc-caja p { margin: 0; }
  .rc-caja p + p { margin-top: var(--sp-1); }
  .rc-gde { font-size: var(--fs-lg); font-weight: var(--fw-bold); line-height: 1.25; }
  .rc-gde .pi { margin-right: var(--sp-2); font-size: var(--fs-lg); }
  .rc-mal { color: var(--bad-soft-fg); }
  .rc-s { font-size: var(--fs-sm); color: var(--text-muted); font-variant-numeric: tabular-nums; }
  .rc-s b { color: var(--text-main); font-weight: var(--fw-bold); }
  .rc-nota { margin: 0; font-size: var(--fs-sm); color: var(--text-muted); }
  .rc-nota b { color: var(--text-main); }
  .rc-vivo { position: absolute; width: 1px; height: 1px; margin: 0; overflow: hidden; clip: rect(0 0 0 0); }

  .rc-lista { list-style: none; margin: 0; padding: 0; background: var(--card-bg); border: 1px solid var(--border-color); border-radius: var(--r-md); overflow: hidden; }
  .rc-lista > li + li { border-top: 1px solid var(--border-color); }
  .rc-fila {
    display: grid; grid-template-columns: 1fr auto; gap: 1px var(--sp-3); align-items: baseline; width: 100%; min-height: 48px;
    padding: var(--sp-2) var(--sp-3); font: inherit; font-size: var(--fs-body); line-height: 1.35; text-align: left; color: var(--text-main); background: none; border: 0;
  }
  .rc-fila-t { font-weight: var(--fw-bold); overflow-wrap: anywhere; }
  .rc-fila-n { font-weight: var(--fw-bold); text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .rc-fila-s { grid-column: 1 / -1; font-size: var(--fs-sm); color: var(--text-muted); font-variant-numeric: tabular-nums; }
  .rc-fila-s b { color: var(--text-main); font-weight: var(--fw-bold); }
  .rc-fila-s .pi { font-size: var(--fs-xs); }
  button.rc-fila { cursor: pointer; position: relative; padding-right: var(--sp-8); }
  button.rc-fila:hover { background: var(--overlay-hover); }
  button.rc-fila:focus-visible, .rc-lk:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
  button.rc-fila > .rc-ir { position: absolute; right: var(--sp-3); top: 50%; transform: translateY(-50%); font-size: var(--fs-xs); color: var(--text-muted); }

  .rc-lk {
    min-height: 44px; padding: 0 var(--sp-1); border: 0; background: none; cursor: pointer; font: inherit; font-size: var(--fs-sm); font-weight: var(--fw-bold);
    color: var(--text-main); text-decoration: underline; text-underline-offset: 3px; white-space: nowrap;
  }
  .rc-caja > .rc-lk { display: block; margin: 0 0 calc(var(--sp-2) * -1) calc(var(--sp-1) * -1); }
  .rc-bt { min-height: 44px; justify-content: center; flex: none; padding-inline: var(--sp-3); white-space: nowrap; font-size: var(--fs-sm); }
  .rc-pr { min-height: 48px; width: 100%; justify-content: center; font-weight: var(--fw-bold); }
  .rc-bt, .rc-pr { border-radius: var(--r-md); }
  .rc-bt.p-button-outlined, .rc-pr.p-button-outlined { color: var(--text-main); background: var(--card-bg); border-color: rgba(var(--ink-rgb), 0.4); font-weight: var(--fw-bold); }
  .rc-bt.p-button-outlined:hover:not(:disabled), .rc-pr.p-button-outlined:hover:not(:disabled) { color: var(--text-main); background: var(--hover-bg); }
  .rc-pr:disabled:not(.p-button-outlined) { opacity: 1; background: var(--border-color); border-color: transparent; color: var(--text-muted); }
  .rc-pie { display: flex; flex-direction: column; gap: var(--sp-2); padding-top: var(--sp-1); }

  .rc-op { font-size: var(--fs-body); line-height: 1.35; display: flex; gap: var(--sp-3); align-items: flex-start; min-height: 48px; padding: var(--sp-3); cursor: pointer; }
  .rc-op input { flex: none; width: 20px; height: 20px; margin: 1px 0 0; accent-color: var(--action); }
  .rc-op b { display: block; }
  .rc-op:hover { background: var(--overlay-hover); }
  .rc-op:focus-within { outline: 2px solid var(--focus-ring); outline-offset: -2px; }

  .rc-error {
    display: flex; flex-direction: column; align-items: flex-start; gap: var(--sp-2); padding: var(--sp-3); border-radius: var(--r-md);
    background: var(--bad-soft-bg); color: var(--bad-soft-fg); font-size: var(--fs-sm);
  }
  .rc-error p { margin: 0; }
  .rc-error p:first-child { font-weight: var(--fw-bold); }
`;
