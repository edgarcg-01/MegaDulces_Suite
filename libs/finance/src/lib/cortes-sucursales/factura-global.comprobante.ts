/**
 * `[CSU.GL.5.2]` **El XML de la factura global, tomado de la respuesta de Kepler al timbrarla** (anexo TF §8i, R5b; D9 a, Edgar,
 * 2026-12-17). Con él se puede imprimir y bajar en cuanto se timbra, sin esperar las horas que tarda en llegar por ContPAQi.
 *
 * ⛔⛔ La respuesta de `DocNew` trae mucho más que el CFDI, y parte es configuración de la sucursal que no debe salir de ahí. Por eso:
 *  1. se baja por un **camino fijo, nombre por nombre**, hasta `cfdi:Comprobante`. Nunca se busca en profundidad: una búsqueda
 *     podría caer en otra rama;
 *  2. de la respuesta sólo sale ese nodo. Nada más se guarda ni se registra, ni siquiera en un error: los mensajes de aquí dicen
 *     qué comprobación falló, nunca un valor.
 *
 * Antes de guardarlo se comprueba (`revisarComprobante`): el sello contra el propio comprobante, que el timbre sea de ese sello, y
 * que UUID, serie, folio y total sean los de la global que Kepler confirmó. Si algo no coincide no se guarda, se dice qué falló y
 * la global queda timbrada igual: su XML llega después, como hoy.
 */
import { elementos, revisarSelloCfdi, type KNodo } from '@megadulces/platform-core';

import { centavosDeRedondeo } from './factura-global';

/** Dónde trae Kepler el CFDI timbrado, desde la raíz de la respuesta (medido con la de R0, 2026-12-15; sólo los nombres). */
export const CAMINO_DEL_COMPROBANTE = ['resLib', 'KDMX', 'CFDI', 'resLibFE', 'XMLsat', 'cfdi:Comprobante'] as const;

/** El comprobante, como XML, o por qué no se pudo armar. */
export type ComprobanteDeKepler = { ok: true; xml: string } | { ok: false; falla: string };

/** Nombres de elemento y de atributo que se aceptan (`Año` lleva eñe). */
const NOMBRE = /^[\p{L}_][\p{L}\p{N}_.:-]*$/u;
/** Un CFDI no lleva tabuladores, saltos ni otros caracteres de control en sus atributos. */
// eslint-disable-next-line no-control-regex -- es justo lo que se busca: un carácter de control en un atributo
const CONTROL = /[\u0000-\u001f\u007f]/;
const escapar = (v: string): string => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

class NoSeArma extends Error {}

function escribir(n: KNodo): string {
  if (!NOMBRE.test(n.nombre)) throw new NoSeArma('el comprobante trae un elemento con un nombre que no es de XML');
  // En el CFDI todo va en atributos: un elemento con texto no es lo que se midió, y no se adivina cómo escribirlo.
  if (n.valor) throw new NoSeArma('el comprobante trae texto donde el CFDI sólo lleva atributos');
  let atributos = '';
  const hijos: string[] = [];
  for (const h of n.hijos) {
    if (h.tipo === 'elm') {
      hijos.push(escribir(h.nodo));
      continue;
    }
    if (!NOMBRE.test(h.nombre)) throw new NoSeArma('el comprobante trae un atributo con un nombre que no es de XML');
    if (CONTROL.test(h.valor)) throw new NoSeArma('el comprobante trae caracteres de control en un atributo');
    atributos += ` ${h.nombre}="${escapar(h.valor)}"`;
  }
  return hijos.length ? `<${n.nombre}${atributos}>${hijos.join('')}</${n.nombre}>` : `<${n.nombre}${atributos}/>`;
}

/** Baja por `CAMINO_DEL_COMPROBANTE` (un solo nodo con cada nombre en cada paso) y escribe el comprobante como XML. */
export function comprobanteDeLaRespuesta(respuesta: KNodo | undefined): ComprobanteDeKepler {
  let n = respuesta;
  for (const nombre of CAMINO_DEL_COMPROBANTE) {
    const con = elementos(n).filter((x) => x.nombre === nombre);
    if (con.length !== 1) return { ok: false, falla: con.length ? `la respuesta trae ${nombre} más de una vez` : `la respuesta no trae ${nombre}` };
    n = con[0];
  }
  try {
    return { ok: true, xml: `<?xml version="1.0" encoding="UTF-8"?>${escribir(n as KNodo)}` };
  } catch (e) {
    if (e instanceof NoSeArma) return { ok: false, falla: e.message };
    throw e;
  }
}

/** La global como quedó en la base de Kepler, y el UUID que dijo su respuesta. */
export interface GlobalConfirmada {
  sucursal: string;
  folio: string;
  /** El total de su encabezado en Kepler (`kdm1.c16`), con impuestos. */
  total: number;
  tickets: number;
  uuid: string | null;
}

const centavos = (v: unknown): number => Math.round(Number(v) * 100);

/**
 * ¿Se guarda este comprobante como el XML de la global? `ok: false` dice qué comprobación falló, sin valores.
 *
 * El total se compara con el margen de redondeo con que la pestaña ya dice «cuadra» (`centavosDeRedondeo`): Kepler guarda en su
 * encabezado un total que difiere del de su CFDI por el redondeo de impuestos. Medido el 2026-12-17 en prod (sólo lectura), en 733
 * globales de 90 días: igual al centavo en 15, dentro del margen en 732.
 */
export function revisarComprobante(c: ComprobanteDeKepler | undefined, g: GlobalConfirmada): ComprobanteDeKepler {
  if (!c) return { ok: false, falla: 'Kepler no mandó el comprobante' };
  if (!c.ok) return c;
  const s = revisarSelloCfdi(c.xml);
  if (!s.ok) return { ok: false, falla: `${s.motivo} (${s.falla})` };
  if (!g.uuid) return { ok: false, falla: 'Kepler no dijo el folio fiscal de la global' };
  if (s.cfdi.uuid !== g.uuid.trim().toUpperCase()) return { ok: false, falla: 'el folio fiscal del timbre no es el que dijo Kepler' };
  if (s.cfdi.serie !== `${g.sucursal}UD0601`) return { ok: false, falla: 'la serie no es la de la factura global de la sucursal' };
  if (s.cfdi.folio !== g.folio) return { ok: false, falla: 'el folio no es el de la global que quedó en Kepler' };
  if (!Number.isFinite(Number(s.cfdi.total)) || Math.abs(centavos(s.cfdi.total) - centavos(g.total)) > centavosDeRedondeo(g.tickets)) {
    return { ok: false, falla: 'el total no es el de la global que quedó en Kepler' };
  }
  return c;
}
