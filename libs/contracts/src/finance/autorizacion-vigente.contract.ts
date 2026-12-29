import { diasEntre } from './pago-vencido.contract';
import { SALDO_CERO } from './resto-tolerado.contract';
import type { PedidoPorAutorizar } from './autorizacion-pedido.contract';

/**
 * `[CAU.8.10]` **La autorización vigente** (FASE_CAU §8.10, D-H1 y D-H2, firmadas por Edgar el 2026-12-29).
 *
 * Un pedido se autorizaría solo si queda **dentro de lo que una persona ya le aprobó a ese cliente**: alguien le
 * autorizó un pedido en los últimos 7 días, y este pedido, lo que debe, su vencido y su atraso no pasan de lo más alto
 * que se le autorizó en 30 días (con su holgura). Nunca si está bloqueado ni con más de 120 días de vencido.
 *
 * Por qué contra «lo más alto en 30 días» y no contra «la última vez»: el saldo y el vencido crecen solos día a día,
 * y exigir que no hubieran crecido desde la última autorización dejaba pasar 183 de 752 decisiones reales (12 días
 * hábiles, medido el 2026-12-29). Ésta deja 232 y ninguno de los pedidos que una persona rechazó.
 *
 * ⛔ R1 la corre **en sombra**: la bandeja la calcula y la decisión de la persona la guarda a su lado, pero no
 * autoriza nada. Antes de encenderla (R2) los topes tienen que vivir como dato con dueño y vigencia (ley 5), no aquí.
 */
export interface TopesAutorizacionVigente {
  /** Alguien le autorizó un pedido a ese cliente en estos últimos días (sin contar hoy). */
  recienteDias: number;
  /** La ventana de «lo que ya se le aprobó». */
  historialDias: number;
  /** Este pedido contra el más grande autorizado. */
  factorPedido: number;
  /** Lo que debe con este pedido contra lo más alto que debía al autorizarle. */
  factorDeuda: number;
  /** Su vencido contra el más alto autorizado, más una holgura en pesos para el redondeo. */
  factorVencido: number;
  holguraVencido: number;
  /** Cuántos días puede crecer el atraso sobre el más largo autorizado. */
  atrasoExtraDias: number;
  /** D-H2: con más atraso que esto, nunca solo. */
  atrasoMaximoDias: number;
}

/** D-H1 y D-H2, como se firmaron el 2026-12-29. */
export const TOPES_VIGENTE_FIRMADOS: Readonly<TopesAutorizacionVigente> = Object.freeze({
  recienteDias: 7,
  historialDias: 30,
  factorPedido: 1.2,
  factorDeuda: 1.1,
  factorVencido: 1.1,
  holguraVencido: 1,
  atrasoExtraDias: 7,
  atrasoMaximoDias: 120,
});

/** Lo que la regla compara de un pedido: en pesos con impuestos (como el pedido de Kepler) y días de calendario. */
export interface FotoVigente {
  importe: number;
  /** Lo que el cliente debe en Kepler, más sus otros pedidos abiertos, más este pedido. */
  deuda: number;
  /** Vencido fuera de gracia. `null` = no se pudo verificar. */
  vencido: number | null;
  /** Días del vencido más viejo; 0 si no tiene vencido. */
  atraso: number;
}

export interface FotoActualVigente extends FotoVigente {
  bloqueado: boolean;
  /** El dato del ERP está fresco (la condición 5 de la regla de autorización no falla). */
  fresco: boolean;
  /** Se leyó lo que debe en Kepler y sus otros pedidos; si no, `deuda` sería un piso y no cuenta. */
  deudaConocida: boolean;
}

/** Un pedido que una persona autorizó y Kepler aceptó. `fecha` en AAAA-MM-DD, hora de México. */
export interface AutorizacionPrevia extends FotoVigente {
  fecha: string;
}

export interface VeredictoVigente {
  pasaria: boolean;
  /** Por qué no pasaría, en palabras; vacío si pasaría. */
  razones: string[];
  /** Lo que se comparó, para poder explicarlo después desde la bitácora. */
  foto: FotoVigente;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Lo que la regla ve del pedido de la bandeja. Puro. */
export function fotoDelPedido(p: PedidoPorAutorizar): FotoActualVigente {
  const m = p.resultado.motivos;
  const n = p.resultado.numeros;
  const con3 = m.filter((x) => x.condicion === 3);
  // La condición 3 dice «no pude verificar» o «sin fecha» cuando no se sabe el vencido: eso nunca pasa solo.
  const vencidoDesconocido = con3.some((x) => !/vencidos desde hace/.test(x.texto));
  const vencido = vencidoDesconocido ? null : (con3.length ? r2(n.vencido_fuera_de_gracia ?? 0) : 0);
  return {
    importe: r2(p.importe),
    deuda: r2((p.por_cobrar_kepler ?? 0) + (p.otros_pedidos ?? 0) + p.importe),
    vencido,
    atraso: vencido && vencido > SALDO_CERO ? (n.dias_vencido_max ?? 0) : 0,
    bloqueado: m.some((x) => x.condicion === 4),
    fresco: !m.some((x) => x.condicion === 5),
    deudaConocida: p.por_cobrar_kepler != null && p.otros_pedidos != null,
  };
}

const VENCIDO_EN_TEXTO = /tiene \$([0-9,]+(?:\.[0-9]+)?) vencidos desde hace ([0-9]+) d/;

/**
 * Lo que se guardó en la bitácora de una autorización pasada (`finance.order_authorizations.regla`). Desde R1 la foto
 * va guardada en `regla.vigente.foto`; las de antes se reconstruyen de sus números y del texto de la condición 3, que
 * escribe la misma regla (`decidirAutorizacion`). `null` = no se puede reconstruir: esa autorización no cuenta.
 */
export function fotoDeLaBitacora(regla: unknown): FotoVigente | null {
  if (!regla || typeof regla !== 'object') return null;
  const r = regla as Record<string, unknown>;
  const guardada = (r['vigente'] as { foto?: FotoVigente } | null | undefined)?.foto;
  if (guardada && typeof guardada.importe === 'number' && typeof guardada.deuda === 'number') return guardada;
  const n = r['numeros'] as Record<string, unknown> | undefined;
  const importe = Number(n?.['importe']);
  if (!n || !Number.isFinite(importe)) return null;
  const deuda = Number(n['por_cobrar_kepler'] ?? 0) + Number(n['otros_pedidos'] ?? 0) + importe;
  if (!Number.isFinite(deuda)) return null;
  const motivos = Array.isArray(r['motivos']) ? (r['motivos'] as Array<{ condicion?: number; texto?: string }>) : [];
  const con3 = motivos.filter((x) => x.condicion === 3);
  let vencido: number | null = 0;
  let atraso = 0;
  for (const x of con3) {
    const t = VENCIDO_EN_TEXTO.exec(String(x.texto ?? ''));
    if (!t) { vencido = null; break; }
    vencido = Math.max(vencido ?? 0, Number(t[1].replace(/,/g, '')));
    atraso = Math.max(atraso, Number(t[2]));
  }
  return { importe: r2(importe), deuda: r2(deuda), vencido: vencido == null ? null : r2(vencido), atraso };
}

/**
 * La regla. Pura: la bandeja le pasa el pedido y las autorizaciones de ese cliente (de cualquier fecha; aquí se
 * recortan a la ventana). Las de hoy no cuentan: «ya se le aprobó» quiere decir antes de hoy.
 */
export function evaluarVigente(
  actual: FotoActualVigente,
  previas: readonly AutorizacionPrevia[],
  hoy: string,
  t: TopesAutorizacionVigente = TOPES_VIGENTE_FIRMADOS,
): VeredictoVigente {
  const foto: FotoVigente = { importe: actual.importe, deuda: actual.deuda, vencido: actual.vencido, atraso: actual.atraso };
  const razones: string[] = [];
  if (actual.bloqueado) razones.push('está bloqueado en Kepler, o no se pudo leer');
  if (!actual.fresco) razones.push('el dato del ERP no está fresco');
  if (!actual.deudaConocida) razones.push('no se pudo leer lo que debe en Kepler o sus otros pedidos');
  if (actual.vencido == null) razones.push('no se pudo verificar su vencido');
  if (actual.atraso > t.atrasoMaximoDias) razones.push(`tiene más de ${t.atrasoMaximoDias} días de vencido`);

  const antes = previas
    .map((x) => ({ ...x, hace: diasEntre(x.fecha, hoy) }))
    .filter((x) => x.hace >= 1 && x.hace <= t.historialDias);
  if (!antes.some((x) => x.hace <= t.recienteDias)) {
    razones.push(`nadie le autorizó un pedido en los últimos ${t.recienteDias} días`);
    return { pasaria: false, razones, foto };
  }
  // Una autorización sin vencido conocido no sirve de referencia para el vencido, pero sí para el pedido y la deuda.
  const maxPedido = Math.max(...antes.map((x) => x.importe));
  const maxDeuda = Math.max(...antes.map((x) => x.deuda));
  const conVencido = antes.filter((x) => x.vencido != null);
  const maxVencido = conVencido.length ? Math.max(...conVencido.map((x) => x.vencido as number)) : null;
  const maxAtraso = Math.max(...antes.map((x) => x.atraso));

  if (actual.importe > r2(t.factorPedido * maxPedido)) {
    razones.push(`este pedido es más de ${t.factorPedido} veces el más grande que se le autorizó en ${t.historialDias} días`);
  }
  if (actual.deuda > r2(t.factorDeuda * maxDeuda)) {
    razones.push(`con este pedido debe más de ${t.factorDeuda} veces lo más alto que se le autorizó en ${t.historialDias} días`);
  }
  if (actual.vencido != null) {
    if (maxVencido == null) {
      if (actual.vencido > SALDO_CERO) razones.push('no hay una autorización con vencido conocido contra la cual comparar');
    } else if (actual.vencido > r2(t.factorVencido * maxVencido + t.holguraVencido)) {
      razones.push(`su vencido es más de ${t.factorVencido} veces el más alto que se le autorizó`);
    }
  }
  if (actual.atraso > maxAtraso + t.atrasoExtraDias) {
    razones.push(`su atraso creció más de ${t.atrasoExtraDias} días sobre el más largo que se le autorizó`);
  }
  return { pasaria: razones.length === 0, razones, foto };
}
