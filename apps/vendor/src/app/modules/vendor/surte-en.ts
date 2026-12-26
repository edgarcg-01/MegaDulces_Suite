import { warehouseName } from '@megadulces/contracts';

/**
 * `[MCP.47]` De qué sucursal se surte un pedido, para «Mis pedidos» (David, 2026-12-09: «agrégale la sección de almacén
 * que se haya seleccionado para surtir»). Un pedido agrupado lo dice: el principal, en qué otras sucursales se surten
 * sus partes; una parte, de qué pedido es y que la recoge el vendedor. Las sucursales se NOMBRAN, nunca se numeran.
 */
export function textoSurte(p: {
  code: string;
  warehouse_name?: string | null;
  group_code?: string | null;
  group_main_branch?: string | null;
  group_branches?: readonly string[] | null;
}): string {
  const aqui = `Se surte en ${String(p.warehouse_name ?? '').trim() || 'tu sucursal'}`;
  if (!p.group_code) return aqui;
  if (p.group_code !== p.code) return `${aqui} · parte de ${p.group_code} · la recoges tú`;
  const otras = [...new Set((p.group_branches ?? []).filter((b) => b && b !== p.group_main_branch).map((b) => warehouseName(b) || b))];
  return otras.length ? `${aqui} · también se surte en ${otras.join(', ')}` : aqui;
}
