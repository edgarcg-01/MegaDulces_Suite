import type { VerificadorSnapshot, VerificadorSnapshotItem } from '@megadulces/contracts';

/**
 * `[PDV.AUT.5]` Precios al día por ticket: mete en la copia del equipo SÓLO los productos que cambiaron.
 *
 * Cada lote trae su propio diccionario de proveedores (su `pv` apunta ahí); al entrar a la copia, el proveedor se busca
 * por NOMBRE en el diccionario de la copia y, si es nuevo, se agrega al final. Así los `pv` de los productos que no
 * cambiaron siguen valiendo. Lo que el servidor ya no tiene se quita. Nada más de la copia se toca.
 */
export function mezclarCopia(
  copia: VerificadorSnapshot,
  lotes: readonly { productos: readonly VerificadorSnapshotItem[]; pr: readonly string[] }[],
  quitados: readonly string[],
  generado: string,
): VerificadorSnapshot {
  const pr = [...(copia.pr ?? [])];
  const indicePr = new Map<string, number>();
  pr.forEach((n, i) => { if (!indicePr.has(n)) indicePr.set(n, i); });
  const deNombre = (nombre: string): number => {
    let i = indicePr.get(nombre);
    if (i === undefined) { i = pr.length; pr.push(nombre); indicePr.set(nombre, i); }
    return i;
  };

  const porClave = new Map<string, VerificadorSnapshotItem>();
  for (const it of copia.productos) if (it?.c) porClave.set(it.c, it);
  for (const c of quitados) porClave.delete(c);
  for (const lote of lotes) {
    for (const it of lote.productos) {
      if (!it?.c) continue;
      const { pv, ...resto } = it;
      const nombre = pv === undefined ? undefined : lote.pr[pv];
      porClave.set(it.c, nombre ? { ...resto, pv: deNombre(nombre) } : resto);
    }
  }
  const productos = [...porClave.values()];
  return { ...copia, productos, total: productos.length, pr, generado };
}
