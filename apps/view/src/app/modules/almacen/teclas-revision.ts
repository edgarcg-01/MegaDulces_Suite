/**
 * `[MCP.57]` La Revisión con puro teclado (David, 2026-12-15). Sin Angular: se prueba sola (teclas-revision.spec.ts).
 *
 * Cada botón dice su tecla en `data-tecla` (y el CSS la pinta): la tecla aprieta ESE botón si está a la vista y encendido,
 * así el teclado nunca hace algo que el mouse no pueda. Se usan F2, F4, F7–F10 y Alt+letra porque el lector de códigos
 * escribe letras y números: una letra sola chocaría con lo escaneado. F1, F3, F5, F6, F11 y F12 son del navegador.
 */

/** «F4» · «Alt+G» · «Alt+←». `null` = no es un atajo (o se dejó apretada: un toque, una acción). */
export function teclaDe(ev: Pick<KeyboardEvent, 'key' | 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'repeat'>): string | null {
  if (ev.repeat || ev.ctrlKey || ev.metaKey || ev.shiftKey) return null;
  const k = ev.key ?? '';
  if (/^F([24789]|10)$/.test(k)) return ev.altKey ? null : k;
  if (!ev.altKey) return null;
  if (k === 'ArrowLeft') return 'Alt+←';
  return /^[a-z]$/i.test(k) ? `Alt+${k.toUpperCase()}` : null;
}

/** Los campos donde se escribe, del más urgente al de siempre: a ése vuelve el foco. [MCP.77] «Agregar» antes que el lector. */
export const CAMPOS = ['#rv-conteo', '#rv-sus-conteo', '#rv-ou-conteo', '#rv-sus-q', '#rv-ag-lee', '#rv-ag-conteo', '#rv-ag-q', '#rv-scan-in', '#rv-etq-in'] as const;
/** Lo que se recorre con ↑ y ↓. */
const RECORRIBLES = '.rv-hit, .rv-item-tocar, .rv-card';

export function campoActivo(raiz: ParentNode): HTMLInputElement | null {
  for (const s of CAMPOS) {
    const c = raiz.querySelector<HTMLInputElement>(s);
    if (c) return c;
  }
  return null;
}

/** El botón de esa tecla: el primero encendido. Un botón apagado no se aprieta con la tecla. */
export function botonDe(raiz: ParentNode, tecla: string): HTMLElement | null {
  return Array.from(raiz.querySelectorAll<HTMLElement>('[data-tecla]')).find((b) => b.dataset['tecla'] === tecla && !(b as HTMLButtonElement).disabled) ?? null;
}

/**
 * ↑ y ↓ desde el campo o desde un renglón de la lista: el siguiente (o anterior) en el orden de la pantalla; arriba del
 * primero se vuelve al campo. `null` = no es de aquí (otro control usa sus flechas) o ya no hay más abajo.
 */
export function moverCon(raiz: ParentNode, desde: HTMLElement, baja: boolean): HTMLElement | null {
  const enLista = desde.matches(RECORRIBLES);
  if (!enLista && !desde.matches('.rv-scan-in')) return null;
  const todos = Array.from(raiz.querySelectorAll<HTMLElement>(RECORRIBLES));
  const quiero = baja ? Node.DOCUMENT_POSITION_FOLLOWING : Node.DOCUMENT_POSITION_PRECEDING;
  const c = todos.filter((x) => x !== desde && (desde.compareDocumentPosition(x) & quiero) !== 0);
  if (baja) return c[0] ?? null;
  return enLista ? c[c.length - 1] ?? campoActivo(raiz) : null;
}

/** Una letra o número con el foco en un botón: casi siempre es el lector escribiendo fuera de su campo. */
export const escribeFueraDelCampo = (ev: KeyboardEvent, desde: HTMLElement | null): boolean =>
  ev.key?.length === 1 && ev.key !== ' ' && !ev.altKey && !ev.ctrlKey && !ev.metaKey && !!desde?.closest('button, body') && !desde.matches('input, textarea, select')
  // Una lista que se busca tecleando (p-select) usa sus propias letras.
  && !desde.closest('[role="combobox"], [role="listbox"]');
