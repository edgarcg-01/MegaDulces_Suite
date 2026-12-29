/**
 * `[PDV.VAL]` R1a de la factura por QR (anexo `FASE_PDV_ANEXO_FACTURA_POR_QR_2026-12-18.md` §4b, firmado por Edgar el
 * 2026-12-18): el código del ticket que lleva el QR.
 *
 * · 16 bytes al azar (128 bits) en base64url sin relleno: 22 caracteres. Nunca se deriva del folio, la hora ni un contador
 *   (S1: que no se pueda adivinar ni recorrer).
 * · Al servidor sólo viaja su HUELLA (SHA-256, en hexadecimal) dentro del acto `ticket_cerrado`: el libro no guarda el
 *   código en claro, así que una copia de la base no deja armar ligas. El código en claro vive en la pantalla de la caja,
 *   para imprimirlo en el QR de ese ticket.
 * · Sin firma ni llave en la caja: una llave en un navegador se puede extraer (§4b, «Por qué no una firma»).
 */

import { sha256Hex } from './huella';

/** La liga pública de la página para facturar. `null` mientras la página no esté en prod: sin ella el ticket no lleva QR. */
export const URL_FACTURA_PUBLICA: string | null = null;

/** 16 bytes al azar → base64url sin relleno (22 caracteres). `aleatorio` se inyecta en las pruebas. */
export function nuevoTokenFactura(aleatorio: (n: number) => ArrayLike<number> = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  const b = Array.from(aleatorio(16));
  let bin = '';
  for (const x of b) bin += String.fromCharCode(x);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** La forma de un código: 22 caracteres de base64url. La página rechaza lo demás antes de buscarlo. */
export const esTokenFactura = (t: string): boolean => /^[A-Za-z0-9_-]{22}$/.test(t);

/**
 * La huella SHA-256 del código, en hexadecimal (64 caracteres): lo único que llega al servidor. Es la MISMA pieza que
 * sella el libro (`huella.ts`): WebCrypto cuando hay, y JavaScript puro en una caja sin https.
 */
export function huellaTokenFactura(token: string): Promise<string> {
  return sha256Hex(token);
}

/** La liga que lleva el QR, o `null` si todavía no hay página. */
export function ligaFactura(token: string | null, base: string | null = URL_FACTURA_PUBLICA): string | null {
  return base && token && esTokenFactura(token) ? `${base.replace(/\/+$/, '')}/factura/t/${token}` : null;
}
