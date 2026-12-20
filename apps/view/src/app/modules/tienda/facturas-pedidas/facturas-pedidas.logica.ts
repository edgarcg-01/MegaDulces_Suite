import type { EstadoPedidoFactura, PedidoFacturaSucursal } from '@megadulces/contracts/pos/protocolo-caja';

/**
 * `[PDV.VAL]` R2 — Lo que decide la bandeja de facturas pedidas, sin Angular. La pantalla sólo pinta lo que esto devuelve.
 */

/** Lo que pide algo de quien factura, del más urgente al menos: un folio que no cuadra, luego lo que vence primero. */
const PENDIENTES: EstadoPedidoFactura[] = ['no_cuadra', 'por_facturar', 'por_confirmar'];

export function pendientes(ps: readonly PedidoFacturaSucursal[]): PedidoFacturaSucursal[] {
  return ps
    .filter((p) => PENDIENTES.includes(p.estado))
    .sort((a, b) => PENDIENTES.indexOf(a.estado) - PENDIENTES.indexOf(b.estado) || a.vence_at.localeCompare(b.vence_at));
}

/** Lo resuelto (facturadas y vencidas), lo más nuevo primero: el historial, a un clic. */
export function resueltos(ps: readonly PedidoFacturaSucursal[]): PedidoFacturaSucursal[] {
  return ps.filter((p) => !PENDIENTES.includes(p.estado)).sort((a, b) => b.pedido_at.localeCompare(a.pedido_at));
}

export function cuenta(ps: readonly PedidoFacturaSucursal[]): Record<EstadoPedidoFactura, number> {
  const c: Record<EstadoPedidoFactura, number> = { por_facturar: 0, por_confirmar: 0, facturado: 0, no_cuadra: 0, vencido: 0 };
  for (const p of ps) c[p.estado]++;
  return c;
}

/** El estado en palabras de quien factura, y si pide algo (lo que pide va con tono; lo demás, neutro). */
export function textoEstado(e: EstadoPedidoFactura): { texto: string; severidad: 'danger' | 'warn' | 'secondary' | 'success' } {
  switch (e) {
    case 'no_cuadra': return { texto: 'Revisa el folio', severidad: 'danger' };
    case 'por_facturar': return { texto: 'Por facturar', severidad: 'warn' };
    case 'por_confirmar': return { texto: 'Esperando al SAT', severidad: 'secondary' };
    case 'facturado': return { texto: 'Facturada', severidad: 'success' };
    case 'vencido': return { texto: 'Venció', severidad: 'secondary' };
  }
}

/** Por qué un folio no cuadra, para decirlo en una línea. */
export function porQueNoCuadra(p: PedidoFacturaSucursal): string | null {
  const t = p.cfdi?.testigo;
  if (p.estado !== 'no_cuadra' || !t) return null;
  if (!t.vigente) return 'Esa factura está cancelada ante el SAT.';
  return `Esa factura es para el RFC ${t.receptor_rfc}, no para ${p.rfc}.`;
}

/** Los datos para facturar en Kepler, en el orden en que se capturan, cada uno con su rótulo. */
export function datosParaCopiar(p: PedidoFacturaSucursal): { rotulo: string; valor: string }[] {
  return [
    { rotulo: 'RFC', valor: p.rfc },
    { rotulo: 'Razón social', valor: p.razon_social },
    { rotulo: 'Régimen fiscal', valor: p.regimen_fiscal },
    { rotulo: 'Uso del CFDI', valor: p.uso_cfdi },
    { rotulo: 'Código postal', valor: p.codigo_postal },
    ...(p.correo ? [{ rotulo: 'Correo', valor: p.correo }] : []),
  ];
}

/** Hasta cuándo se puede facturar aquí (D4 b), relativo a hoy en México. */
export function venceTexto(p: PedidoFacturaSucursal, ahora: Date): string {
  const dia = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
  const v = new Date(p.vence_at);
  const hoy = dia(ahora);
  const manana = dia(new Date(ahora.getTime() + 86_400_000));
  if (dia(v) === hoy) return 'Vence hoy';
  if (dia(v) === manana) return 'Vence mañana';
  return 'Vence el ' + v.toLocaleDateString('es-MX', { day: 'numeric', month: 'short', timeZone: 'America/Mexico_City' });
}

/** El celular de 10 dígitos, legible: 353 123 4567. */
export const celularLegible = (c: string | null): string => (c && /^\d{10}$/.test(c) ? `${c.slice(0, 3)} ${c.slice(3, 6)} ${c.slice(6)}` : c ?? '');

/** El folio fiscal acortado para una lista (los primeros 8 y los últimos 4); el completo va en su `title` y al copiar. */
export const folioCorto = (u: string): string => (u.length > 16 ? `${u.slice(0, 8)}…${u.slice(-4)}` : u);
