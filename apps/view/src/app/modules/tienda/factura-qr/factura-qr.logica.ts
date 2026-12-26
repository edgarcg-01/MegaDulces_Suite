import type { RegimenFiscalOpcion, UsoCfdiOpcion } from '@megadulces/contracts';
import { celularDeMexico, type PedidoFacturaQrBody, type PedidoFacturaQrResp } from '@megadulces/contracts/pos/protocolo-caja';
import { motivoHttp, type ErrorHttpLike } from '../../almacen/shared/http-motivo';

/**
 * `[PDV.VAL]` R1d — Lo que decide la página pública de la factura por QR, sin Angular, para probarlo solo. La pantalla
 * (`factura-qr.component.ts`) sólo pinta lo que esto devuelve.
 */

/** El RFC como lo teclean («aaa 010101-aa1»): mayúsculas, sin espacios ni guiones. La forma; el dígito lo revisa el servidor. */
export function normalizarRfc(t: string | null | undefined): string {
  return String(t ?? '').toUpperCase().replace(/[\s-]/g, '');
}

/** 12 caracteres = persona moral; 13 = persona física. `null` mientras no tenga la forma (S8 la cierra el servidor). */
export function tipoPorRfc(rfc: string): 'moral' | 'fisica' | null {
  if (/^[A-ZÑ&]{3}\d{6}[A-Z\d]{3}$/.test(rfc)) return 'moral';
  if (/^[A-ZÑ&]{4}\d{6}[A-Z\d]{3}$/.test(rfc)) return 'fisica';
  return null;
}

/** Los regímenes que admite ese tipo de persona (el SAT los separa). Sin tipo, ninguno: primero el RFC. */
export function regimenesPara(regs: readonly RegimenFiscalOpcion[], tipo: 'moral' | 'fisica' | null): RegimenFiscalOpcion[] {
  if (!tipo) return [];
  return regs.filter((r) => (tipo === 'moral' ? r.persona_moral : r.persona_fisica));
}

/** Los usos del CFDI que el SAT admite con ese régimen. Sin régimen, ninguno. */
export function usosPara(usos: readonly UsoCfdiOpcion[], regimen: string): UsoCfdiOpcion[] {
  if (!regimen) return [];
  return usos.filter((u) => u.regimenes.includes(regimen));
}

/** El uso que se propone (regla 7: lo que el sistema ya sabe se propone): «Gastos en general» si el régimen lo admite. */
export function usoPropuesto(usos: readonly UsoCfdiOpcion[]): string {
  return usos.find((u) => u.clave === 'G03')?.clave ?? (usos.length === 1 ? usos[0].clave : '');
}

/** «18 de diciembre de 2026», de `YYYY-MM-DD` (a mediodía, para que ninguna zona horaria la mueva de día). */
export function fechaLegible(ymd: string): string {
  const d = new Date(`${ymd}T12:00:00`);
  if (Number.isNaN(d.getTime())) return ymd;
  return d.toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' });
}

export function pesos(n: number): string {
  return Number(n).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
}

/** Lo que el cliente escribió, listo para mandar: sólo lo que trae, sin adornos (Postel: estricto al emitir). */
export interface Captura {
  rfc: string; razon_social: string; regimen_fiscal: string; uso_cfdi: string; codigo_postal: string; correo: string;
  /** R1d: el celular, para «guardar mis datos para mis próximas compras». */
  celular: string;
}
export const capturaVacia = (): Captura => ({ rfc: '', razon_social: '', regimen_fiscal: '', uso_cfdi: '', codigo_postal: '', correo: '', celular: '' });

/**
 * Los pasos de la página: `cliente` (a nombre del cliente del ticket: nada), `rfc` (sólo el RFC), `datos` (los cinco) y
 * `guardados` (los cinco que el cliente guardó en su teléfono: un botón, §4b).
 */
export type PasoFactura = 'cliente' | 'rfc' | 'datos' | 'guardados';

/** El cuerpo del pedido según el paso. El aviso va siempre: sin él el servidor no guarda nada (S9). */
export function cuerpoDelPedido(paso: PasoFactura, c: Captura, aviso: boolean, guardar = false): PedidoFacturaQrBody {
  const correo = c.correo.trim();
  // R1d: el celular viaja sólo si el cliente pidió guardar sus datos (lo mínimo, S11).
  const registro = guardar && paso !== 'cliente' ? { registrar: true, celular: celularDeMexico(c.celular) ?? c.celular.trim() } : {};
  const b: PedidoFacturaQrBody = { aviso_aceptado: aviso, ...(correo ? { correo } : {}), ...registro };
  if (paso === 'cliente') return b;
  b.rfc = normalizarRfc(c.rfc);
  if (paso === 'rfc') return b;
  return {
    ...b,
    razon_social: c.razon_social.trim().replace(/\s+/g, ' '),
    regimen_fiscal: c.regimen_fiscal,
    uso_cfdi: c.uso_cfdi,
    codigo_postal: c.codigo_postal.trim(),
  };
}

/** ¿Se puede enviar ya? El botón se apaga mientras falte algo (poka-yoke), no después de enviar. */
export function puedeEnviar(paso: PasoFactura, c: Captura, aviso: boolean, guardar = false): boolean {
  return faltaParaEnviar(paso, c, aviso, guardar) === null;
}

/** Lo primero que falta para poder enviar, dicho al cliente (el botón apagado dice por qué); `null` si nada. */
export function faltaParaEnviar(paso: PasoFactura, c: Captura, aviso: boolean, guardar = false): string | null {
  if (paso !== 'cliente') {
    if (!tipoPorRfc(normalizarRfc(c.rfc))) return 'Escribe tu RFC: 12 caracteres si es empresa, 13 si es persona.';
    if (paso !== 'rfc') {
      if (!c.razon_social.trim()) return 'Escribe tu razón social o nombre.';
      if (!c.regimen_fiscal) return 'Elige tu régimen fiscal.';
      if (!/^\d{5}$/.test(c.codigo_postal.trim())) return 'El código postal lleva 5 números.';
      if (!c.uso_cfdi) return 'Elige el uso del CFDI.';
    }
    if (guardar && !celularDeMexico(c.celular)) return 'Escribe tu celular a 10 números para guardar tus datos.';
  }
  if (!aviso) return 'Acepta el aviso de privacidad.';
  return null;
}

/** Lo que dice la página cuando quedó el pedido. Nunca repite los datos (S4) ni promete un canal que no existe (D6). */
export function textoRecibido(r: Extract<PedidoFacturaQrResp, { estado: 'recibido' }>, sucursal: string): string {
  const aNombre = r.a_nombre_de === 'cliente_del_ticket' ? 'a nombre del cliente registrado en tu compra'
    : r.a_nombre_de === 'rfc_conocido' ? 'con los datos que ya teníamos de ese RFC' : 'con los datos que escribiste';
  if (r.practica) return `Solicitud de simulación recibida, ${aNombre}. No se va a facturar.`;
  return `Recibimos tu solicitud, ${aNombre}. La sucursal ${sucursal} hará tu factura.`;
}

/**
 * La falla de una petición, para el cliente. 409 y 410 cambian la página entera (ya tiene solicitud, ya venció); lo
 * demás es una línea. El mensaje del servidor manda cuando lo hay (`motivoHttp`, regla 20); sin respuesta o con un 5xx
 * se dice qué hacer con palabras de cliente, no de bodega («avisa a sistemas» no le sirve a quien compró).
 */
export type Falla = { tipo: 'ya_tiene' } | { tipo: 'vencida' } | { tipo: 'devuelto' } | { tipo: 'sin_ticket'; texto: string } | { tipo: 'linea'; texto: string };

export function leerFalla(e: ErrorHttpLike | null | undefined, accion: string): Falla {
  const status = Number(e?.status ?? 0);
  if (status === 409) return { tipo: 'ya_tiene' };
  // S16: el servidor dice con `motivo` cuál de los dos 410 es: el ticket se devolvió, o pasó el plazo.
  if (status === 410) {
    const motivo = e?.error && typeof e.error === 'object' ? (e.error as { motivo?: unknown }).motivo : undefined;
    return { tipo: motivo === 'devuelto' ? 'devuelto' : 'vencida' };
  }
  if (!status) return { tipo: 'linea', texto: 'No pudimos conectarnos. Revisa tu internet y vuelve a intentar.' };
  if (status >= 500) return { tipo: 'linea', texto: 'No pudimos atender tu solicitud. Intenta en unos minutos o pide tu factura en la sucursal.' };
  if (status === 404) return { tipo: 'sin_ticket', texto: motivoHttp(e, accion) };
  return { tipo: 'linea', texto: motivoHttp(e, accion) };
}

/** «Recordar en este teléfono» (§4b): los datos se quedan en el teléfono de quien los escribió, nunca en la liga. */
export const LLAVE_RECORDAR = 'md-factura-datos';
export function leerRecordados(s: Pick<Storage, 'getItem'> | null): Captura | null {
  try {
    const v = s?.getItem(LLAVE_RECORDAR);
    if (!v) return null;
    const o = JSON.parse(v) as Partial<Captura>;
    const c = { ...capturaVacia(), ...o };
    return tipoPorRfc(normalizarRfc(c.rfc)) ? c : null;
  } catch { return null; }
}
export function guardarRecordados(s: Pick<Storage, 'setItem' | 'removeItem'> | null, c: Captura | null): void {
  try {
    if (!s) return;
    if (c) s.setItem(LLAVE_RECORDAR, JSON.stringify({ ...c, rfc: normalizarRfc(c.rfc) }));
    else s.removeItem(LLAVE_RECORDAR);
  } catch { /* sin almacenamiento: no se recuerda, y la página sigue */ }
}

/**
 * ⚠️ BORRADOR del aviso de privacidad (D7): el texto legal lo aprueba Jurídico y reemplaza esta constante. Mientras, el QR
 * no se imprime (`URL_FACTURA_PUBLICA` es nula en la caja) y la página sólo la alcanzan tickets de práctica.
 */
export const AVISO_PRIVACIDAD_FACTURA = [
  'Mega Dulces usa estos datos sólo para hacer la factura de tu compra.',
  'Si guardas tus datos, tu celular sirve para encontrarte en caja en tus próximas compras.',
  'No los vendemos ni los usamos para publicidad. Si quieres corregirlos o borrarlos, pídelo en la sucursal.',
];
