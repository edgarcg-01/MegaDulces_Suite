import type { SolicitudAltaBody } from '@megadulces/contracts';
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

/** Los RFC genéricos del SAT (público en general, extranjero) no son una persona: no se registran como cliente. */
const RFC_GENERICOS = ['XAXX010101000', 'XEXX010101000'];

/**
 * R3 (D3 b): qué se ofrece para registrar al cliente que pidió guardar sus datos. `registrar` = el botón, con lo que hace;
 * `no` = por qué no hay botón, en una línea; `null` = el cliente no pidió registrarse, o ya hay solicitud (se muestra ésa).
 */
export function registroDelPedido(p: PedidoFacturaSucursal): { accion: 'registrar' | 'no'; texto: string } | null {
  if (!p.registrar) return null;
  if (p.alta) return null; // ya hay solicitud: la pantalla muestra su folio y su estado
  if (p.practica) return { accion: 'no', texto: 'Es un pedido de práctica: el cliente no se registra.' };
  if (RFC_GENERICOS.includes(p.rfc)) return { accion: 'no', texto: 'Con el RFC genérico no se registra un cliente.' };
  return { accion: 'registrar', texto: 'Crea su solicitud en Alta de clientes con estos datos y su celular.' };
}

/** El estado de la solicitud de alta en palabras de la sucursal: qué sigue y quién lo hace. */
export function textoAlta(a: NonNullable<PedidoFacturaSucursal['alta']>): string {
  switch (a.estado) {
    case 'credito_por_aprobar': return `Registro ${a.folio}: espera a Crédito y Cobranza.`;
    case 'lista_para_kepler': return `Registro ${a.folio}: falta darlo de alta en Kepler.`;
    case 'ligada': return `Ya es cliente de Kepler${a.kepler_clave ? ` (clave ${a.kepler_clave})` : ''} · ${a.folio}.`;
    case 'cancelada': return `Registro ${a.folio}: cancelado.`;
  }
}

/**
 * La solicitud de Alta de clientes que sale del pedido: los datos que el cliente ya capturó, sin pedir nada más (lo que el
 * sistema ya sabe no se teclea). El celular va al primer teléfono de la ficha de Kepler; el estado lo pone el servidor por
 * el código postal. Lo que no cabe en una casilla de Kepler lo marca la revisión del alta, nunca se corta aquí.
 */
export function solicitudAltaDelPedido(p: PedidoFacturaSucursal): SolicitudAltaBody {
  return {
    branch: p.warehouse_code,
    origen: 'manual',
    tipo_persona: p.rfc.length === 12 ? 'moral' : 'fisica',
    rfc: p.rfc,
    nombre_fiscal: p.razon_social,
    regimen_fiscal: p.regimen_fiscal,
    codigo_postal_fiscal: p.codigo_postal,
    uso_cfdi: p.uso_cfdi,
    ficha: {
      nombre: p.razon_social, direccion_1: '', direccion_2: '', estado: '', codigo_postal: p.codigo_postal,
      telefono_1: p.celular ?? '', telefono_2: '', telefono_3: '', rfc: p.rfc, curp: '', email: p.correo ?? '',
    },
    comentarios: `Pidió guardar sus datos al pedir su factura con el QR del ticket ${p.folio}.`,
  };
}

/**
 * Lo que dijo Alta de clientes al rechazar el registro, en una línea que la sucursal pueda usar. Un dato que no se puede
 * guardar dice cuál (de la revisión del alta); un cliente que ya está en Kepler no se confirma desde aquí: no hace falta
 * duplicarlo, y si de verdad es otra persona, se da de alta en Alta de clientes. `null` = se usa el motivo general.
 */
export function motivoDelAlta(status: number, cuerpo: unknown): string | null {
  const c = (cuerpo && typeof cuerpo === 'object' ? cuerpo : {}) as {
    message?: unknown; revision?: { hallazgos?: { gravedad?: string; mensaje?: string }[] };
  };
  const msg = typeof c.message === 'string' ? c.message : '';
  if (status === 409 && msg.includes('confírmalo')) {
    return msg.replace(/\s*Si de verdad es otra ficha, confírmalo\.?\s*$/, '') + ' No hace falta registrarlo otra vez; si es otra persona, dala de alta en Alta de clientes.';
  }
  const bloquean = (c.revision?.hallazgos ?? []).filter((h) => h.gravedad === 'bloquea' && h.mensaje).map((h) => h.mensaje as string);
  if (status === 400 && bloquean.length) return `No se pudo registrar: ${bloquean.join(' ')}`;
  return null;
}
