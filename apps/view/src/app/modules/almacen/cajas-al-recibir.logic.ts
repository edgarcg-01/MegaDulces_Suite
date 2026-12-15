import { MAX_CAJAS_POR_ENVIO, mesCorto, type CajaPedida } from '@megadulces/contracts';

/**
 * `[PQ.112.12]` Lo que la pantalla «Al recibir» decide antes de mandar, sin tocar el servidor: de los grupos de
 * caducidad que captura la persona (12 cajas que dicen AGO 27, 4 que dicen SEP 27) a las cajas del pedido, en orden.
 * El número de caja del día lo da el servidor. Funciones puras: las prueba `cajas-al-recibir.logic.spec.ts`.
 */

/** Un grupo de cajas del mismo producto con la misma caducidad. */
export interface GrupoCaducidad {
  cajas: number | null;
  /** `AAAA-MM-DD` (el último día del mes que dice el empaque), o `null` mientras no se captura. */
  caducidad: string | null;
}

/**
 * El empaque dice el MES («AGO 27»), no el día: la caducidad se guarda como el último día de ese mes, que es lo más
 * que dura. Así no se le pide a la persona un día que el empaque no trae, ni se rechaza «DIC 26» a mitad de diciembre.
 */
export function finDeMes(d: Date | null | undefined): string | null {
  if (!d || Number.isNaN(d.getTime())) return null;
  const y = d.getFullYear();
  const m = d.getMonth() + 1;
  const ultimo = new Date(y, m, 0).getDate();
  return `${y}-${String(m).padStart(2, '0')}-${String(ultimo).padStart(2, '0')}`;
}

/** Cuántas cajas suman los grupos (lo vacío cuenta cero). */
export function totalDeCajas(grupos: readonly Pick<GrupoCaducidad, 'cajas'>[]): number {
  return grupos.reduce((s, g) => s + (Number.isInteger(g.cajas) && Number(g.cajas) > 0 ? Number(g.cajas) : 0), 0);
}

/**
 * Las cajas del pedido, numeradas desde `inicio`, o lo que falta en palabras. `sinCaducidad` es la decisión explícita
 * de que el producto no la lleva: una fecha vacía NUNCA se manda como «sin caducidad» (se olvidó, no se decidió).
 * Una caducidad de un mes anterior al de hoy se detiene: no se etiqueta mercancía ya caducada (se compara por mes,
 * como la dice el empaque). El tope se revisa ANTES de armar las cajas: un código escaneado por error en «Cajas»
 * (7,501,234,567,890) no arma millones de renglones ni congela la PC.
 */
export function cajasDelPedido(
  grupos: readonly GrupoCaducidad[],
  inicio: number,
  sinCaducidad: boolean,
  hoy: string,
): CajaPedida[] | string {
  if (!grupos.length) return 'Escribe cuántas cajas llegaron.';
  let total = 0;
  for (const g of grupos) {
    const c = Number(g.cajas);
    if (!Number.isInteger(c) || c < 1) return 'Escribe cuántas cajas hay en cada renglón.';
    total += c;
  }
  if (total > MAX_CAJAS_POR_ENVIO) return `Son más de ${MAX_CAJAS_POR_ENVIO} cajas: revisa la cantidad.`;
  const mesHoy = String(hoy ?? '').slice(0, 7);
  const cajas: CajaPedida[] = [];
  let n = Math.max(1, Math.trunc(inicio));
  for (const g of grupos) {
    let cad: string | null = null;
    if (!sinCaducidad) {
      if (!g.caducidad || mesCorto(g.caducidad) == null) return 'Escribe la caducidad de cada renglón.';
      if (g.caducidad.slice(0, 7) < mesHoy) return `La caducidad ${mesCorto(g.caducidad)} ya pasó: revisa el mes.`;
      cad = g.caducidad;
    }
    for (let i = 0; i < Number(g.cajas); i++) cajas.push({ consecutivo: n++, caducidad: cad });
  }
  return cajas;
}

const LLAVE_SUCURSAL = 'etq.recibir.sucursal.v1';

/**
 * La sucursal en la que se etiqueta: la que se usó en este equipo, si todavía se puede escribir en ella; si no,
 * CEDIS (el andén donde arranca); si no, la primera. `null` si no hay ninguna.
 */
export function sucursalPropuesta(escribibles: readonly string[], recordada: string | null): string | null {
  if (recordada && escribibles.includes(recordada)) return recordada;
  if (escribibles.includes('00')) return '00';
  return escribibles[0] ?? null;
}

export function sucursalRecordada(): string | null {
  try {
    return localStorage.getItem(LLAVE_SUCURSAL);
  } catch {
    return null;
  }
}

export function recordarSucursal(s: string): void {
  try {
    localStorage.setItem(LLAVE_SUCURSAL, s);
  } catch {
    /* sin almacenamiento: sólo no se recuerda */
  }
}

/** La llave de un envío: una por clic de «Imprimir», para que repetirlo no duplique cajas. */
export function nuevaLlave(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c?.randomUUID) return c.randomUUID();
  return `etq-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
