/**
 * `[PDV.QR]` DH — La autorización en la caja con el teléfono de quien supervisa (anexo PDV §0.1b), y el PIN de respaldo.
 *
 * El teléfono muestra un QR con un código FIRMADO, de un solo uso, que vence en segundos. El lector de la caja lo teclea
 * como cualquier código de barras, así que sólo lleva `[A-Z0-9]`: un símbolo puede salir distinto según el teclado de la PC.
 *
 *   MDA1 · llave del teléfono (10) · segundo en que se emitió, en base 36 (7) · azar (5) · firma ECDSA P-256 en base 32 (103)
 *
 * Son 129 caracteres; el censo de cajas prueba el lector con 154. La firma cubre los primeros 26 (el MENSAJE). La llave
 * privada vive en el teléfono y no se puede sacar; la central guarda la pública. Con red comprueba la central (firma,
 * vigencia, un solo uso en TODAS las cajas y que la persona siga con su permiso); sin red, la caja, con las llaves públicas
 * que bajó.
 *
 * Este archivo no firma ni verifica: arma y lee el texto. La criptografía la pone cada lado (WebCrypto o `node:crypto`).
 */
export const PREFIJO_AUTORIZACION = 'MDA1';
/** Cuánto vive un código desde que se emitió. */
export const VIGENCIA_CODIGO_S = 60;
/** Cuánto puede ir adelantado el reloj del teléfono sin que el código se rechace. */
export const ADELANTO_CODIGO_S = 30;
/** Cada cuánto el teléfono cambia el código en pantalla: menos que la vigencia, para que el que se ve siempre sirva. */
export const RENOVAR_CODIGO_S = 30;
/** El PIN de respaldo que se crea en la Suite: seis números. */
export const LARGO_PIN_RESPALDO = 6;
/** Fallos de PIN en 15 minutos, por usuario de la caja, antes de pedir el teléfono. */
export const MAX_FALLOS_PIN = 5;

const LARGO_LLAVE = 10;
const LARGO_HORA = 7;
const LARGO_AZAR = 5;
export const LARGO_MENSAJE = PREFIJO_AUTORIZACION.length + LARGO_LLAVE + LARGO_HORA + LARGO_AZAR;
/** 64 bytes de firma (r‖s) en base 32 sin relleno. */
const LARGO_FIRMA = 103;
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** Lo que se le pide a quien supervisa. */
export const ACTOS_AUTORIZABLES = ['quitar', 'bajar', 'cancelar', 'devolver', 'retiro', 'apertura', 'corte', 'carga', 'regreso'] as const;
export type ActoAutorizable = (typeof ACTOS_AUTORIZABLES)[number];

export function aBase32(b: Uint8Array): string {
  let bits = 0, valor = 0, s = '';
  for (const x of b) {
    valor = (valor << 8) | x; bits += 8;
    while (bits >= 5) { s += B32[(valor >>> (bits - 5)) & 31]; bits -= 5; }
    valor &= (1 << bits) - 1;
  }
  if (bits) s += B32[(valor << (5 - bits)) & 31];
  return s;
}

/** `null` si trae algo que no es base 32, o si los bits que sobran no son cero (dos textos no pueden dar la misma firma). */
export function deBase32(s: string): Uint8Array<ArrayBuffer> | null {
  let bits = 0, valor = 0;
  const b: number[] = [];
  for (const c of s) {
    const i = B32.indexOf(c);
    if (i < 0) return null;
    valor = (valor << 5) | i; bits += 5;
    if (bits >= 8) { b.push((valor >>> (bits - 8)) & 255); bits -= 8; }
    valor &= (1 << bits) - 1;
  }
  return valor === 0 ? new Uint8Array(b) : null;
}

/** El nombre corto de una llave pública: los primeros 10 de su SHA-256 en base 32. */
export const claveDeLlave = (sha256DeLaLlave: Uint8Array): string => aBase32(sha256DeLaLlave).slice(0, LARGO_LLAVE);

/** Lo que el teléfono firma. `azar`: 5 caracteres, para que dos códigos del mismo segundo no sean el mismo. */
export function mensajeDeCodigo(keyCode: string, emitidoMs: number, azar: Uint8Array): string {
  const hora = Math.floor(emitidoMs / 1000).toString(36).toUpperCase().padStart(LARGO_HORA, '0');
  return PREFIJO_AUTORIZACION + keyCode + hora + aBase32(azar).slice(0, LARGO_AZAR).padEnd(LARGO_AZAR, 'A');
}

export const codigoFirmado = (mensaje: string, firma: Uint8Array): string => mensaje + aBase32(firma);

export interface CodigoLeido { mensaje: string; key_code: string; emitido_ms: number; firma: Uint8Array<ArrayBuffer> }

/** ¿Lo que entró por el lector pretende ser un código de autorización? (aunque venga cortado). */
export const pareceCodigo = (texto: string): boolean => texto.trim().toUpperCase().startsWith(PREFIJO_AUTORIZACION);

/** El código por partes, o `null` si no tiene la forma completa. Las minúsculas (Bloq Mayús) se aceptan. */
export function leerCodigo(texto: string): CodigoLeido | null {
  const t = texto.trim().toUpperCase();
  if (t.length !== LARGO_MENSAJE + LARGO_FIRMA || !t.startsWith(PREFIJO_AUTORIZACION) || !/^[A-Z0-9]+$/.test(t)) return null;
  const mensaje = t.slice(0, LARGO_MENSAJE);
  const firma = deBase32(t.slice(LARGO_MENSAJE));
  if (!firma || firma.length !== 64) return null;
  const ini = PREFIJO_AUTORIZACION.length;
  const emitido = parseInt(mensaje.slice(ini + LARGO_LLAVE, ini + LARGO_LLAVE + LARGO_HORA), 36);
  if (!Number.isFinite(emitido)) return null;
  return { mensaje, key_code: mensaje.slice(ini, ini + LARGO_LLAVE), emitido_ms: emitido * 1000, firma };
}

export function vigenciaDeCodigo(emitidoMs: number, ahoraMs: number): 'vigente' | 'vencido' | 'adelantado' {
  if (ahoraMs - emitidoMs > VIGENCIA_CODIGO_S * 1000) return 'vencido';
  if (emitidoMs - ahoraMs > ADELANTO_CODIGO_S * 1000) return 'adelantado';
  return 'vigente';
}

/** Por qué no se autorizó. `sin_configurar`: nadie de esa sucursal ha registrado teléfono ni PIN. */
export const MOTIVOS_NO_AUTORIZA = [
  'mal_leido', 'desconocido', 'firma_mala', 'vencido', 'adelantado', 'repetido', 'sin_permiso', 'misma_persona',
  'pin_malo', 'pin_bloqueado', 'sin_pin', 'sin_configurar',
] as const;
export type MotivoNoAutoriza = (typeof MOTIVOS_NO_AUTORIZA)[number];

export const TEXTO_NO_AUTORIZA: Record<MotivoNoAutoriza, string> = {
  mal_leido: 'El código no se leyó completo. Pásalo otra vez por el lector.',
  desconocido: 'Ese teléfono no está registrado, o se registró otro después.',
  firma_mala: 'Ese código no es válido. Muestra uno nuevo en el teléfono.',
  vencido: 'Ese código ya venció. Pasa el que está ahora en el teléfono.',
  adelantado: 'La hora del teléfono va adelantada. Ponla en automático y reintenta.',
  repetido: 'Ese código ya se usó. Espera el siguiente en el teléfono.',
  sin_permiso: 'Esa persona no autoriza en esta sucursal.',
  misma_persona: 'Es la misma persona que está cobrando: autoriza alguien más.',
  pin_malo: 'Ese PIN no es de nadie que autorice en esta sucursal.',
  pin_bloqueado: 'Demasiados PIN equivocados. Usa el QR del teléfono o espera 15 minutos.',
  sin_pin: 'Nadie de esta sucursal tiene PIN de respaldo. Usa el QR del teléfono.',
  sin_configurar: 'Nadie de esta sucursal ha registrado su teléfono ni su PIN.',
};

// ── Lo que viaja ──
export interface PedirAutorizacion {
  /** Lo pone la caja: repetir el envío no autoriza dos veces. */
  id: string;
  warehouse_code: string;
  device_id: string | null;
  acto: ActoAutorizable;
  /** El código del QR o el PIN, uno de los dos. */
  codigo?: string;
  pin?: string;
}
export type RespuestaAutorizacion =
  | { ok: true; id: string; metodo: 'qr' | 'pin'; username: string; nombre: string | null }
  | { ok: false; motivo: MotivoNoAutoriza; mensaje: string };

/** La llave pública de quien puede autorizar en la sucursal, para comprobar sin red. */
export interface LlaveDeAutorizacion { key_code: string; public_key: string; username: string; nombre: string | null }
/** `data_as_of`: de cuándo son las llaves. La caja las guarda para comprobar sin red, así que la copia conserva su edad. */
export interface LlavesDeAutorizacion {
  warehouse_code: string; llaves: LlaveDeAutorizacion[]; hay_pin: boolean; generated_at: string; data_as_of: string;
  /** `[PDV.DIS]` ¿En esta sucursal se puede pedir a distancia? Falta en una central anterior: es que no. */
  a_distancia?: boolean;
}

/** Lo mío: mi teléfono registrado y si tengo PIN de respaldo. */
export interface MiAutorizacion {
  username: string;
  nombre: string | null;
  telefono: { key_code: string; label: string; registrado_at: string } | null;
  pin_desde: string | null;
  generated_at: string;
  /** De cuándo es el dato: se lee de la tabla de la Suite en la misma consulta. */
  data_as_of: string;
}
export interface RegistrarTelefono { public_key: string; label: string }

/**
 * Cómo quedó autorizado un acto en el libro (`payload.autorizacion`). `qr_sin_red`: la firma la comprobó la caja, no la
 * central. `pin_sin_validar`: nadie comprobó el PIN (sin red, o la sucursal todavía no registra a nadie). `a_distancia`:
 * contestó una solicitud desde su teléfono, sin estar en la tienda (`[PDV.DIS]`).
 */
export type SelloAutorizacion = 'qr' | 'pin' | 'qr_sin_red' | 'pin_sin_validar' | 'a_distancia';
