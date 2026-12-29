/**
 * `[PDV.AUT]` AUT.3 R1 — El límite de la gaveta es un dato de la Suite con dueño y vigencia (ley 5), no dos números
 * escritos en la pantalla. La central lo da por equipo (`GET commercial/pos/cash-limits/current`); la caja lo guarda
 * para trabajar sin red.
 *
 *  · **DL3:** sin límite fijado, la caja lo DICE y deja vender. Nunca se inventa un número por defecto.
 *  · **DL4:** cada turno usa el límite que regía al abrirlo, y lo deja anotado en su `turno_abierto`. Si la regla
 *    cambia con el turno abierto, ese turno no cambia; al recargar la pantalla, el turno vuelve con su límite.
 *
 * Efectivo físico en la gaveta, en pesos.
 */
import type { LimiteGavetaRespuesta } from '@megadulces/contracts/pos/protocolo-caja';

export interface LimiteDelTurno {
  /** La regla de `commercial.pos_cash_limits` que rigió: se puede recorrer hasta su dueño. */
  id: string;
  aviso: number;
  maximo: number;
  alcance: 'sucursal' | 'caja';
}

export type NivelGaveta = 'sin_limite' | 'ok' | 'aviso' | 'maximo';

export function nivelDeGaveta(efectivo: number, l: LimiteDelTurno | null): NivelGaveta {
  if (!l) return 'sin_limite';
  return efectivo >= l.maximo ? 'maximo' : efectivo >= l.aviso ? 'aviso' : 'ok';
}

/**
 * El límite que rige HOY para este equipo, de lo que la central contestó (o de lo guardado). null si no hay, si la
 * respuesta es de otro equipo, o si la regla guardada ya no rige hoy (`vigente_hasta` es exclusivo) o todavía no
 * empieza: una regla vencida no se aplica por estar guardada.
 */
export function limiteQueRige(r: LimiteGavetaRespuesta | null, deviceId: string, hoy: string): LimiteDelTurno | null {
  const l = r?.device_id === deviceId ? r.limite : null;
  if (!l) return null;
  if (l.vigente_desde > hoy || (l.vigente_hasta !== null && l.vigente_hasta <= hoy)) return null;
  return { id: l.id, aviso: l.aviso, maximo: l.maximo, alcance: l.alcance };
}

/** Cómo viaja en el `turno_abierto`: con su moneda, o null cuando no había límite (se dice, no se omite). */
export function limiteEnElActo(l: LimiteDelTurno | null): Record<string, unknown> | null {
  return l ? { id: l.id, aviso: l.aviso, maximo: l.maximo, alcance: l.alcance, moneda: 'MXN' } : null;
}

/**
 * Lee el límite de un `turno_abierto`. Un turno anterior a AUT.3 no lo trae: null (sin límite). Si lo trae y está
 * roto, se lanza: lo escribió esta misma caja, y un límite a medias no se adivina.
 */
export function limiteDelActo(v: unknown): LimiteDelTurno | null {
  if (v === undefined || v === null) return null;
  const o = v as { id?: unknown; aviso?: unknown; maximo?: unknown; alcance?: unknown };
  const aviso = Number(o.aviso);
  const maximo = Number(o.maximo);
  if (typeof o.id !== 'string' || !Number.isFinite(aviso) || !Number.isFinite(maximo) || (o.alcance !== 'sucursal' && o.alcance !== 'caja')) {
    throw new Error('El turno trae un límite de gaveta incompleto.');
  }
  return { id: o.id, aviso, maximo, alcance: o.alcance };
}

// ── Lo guardado en el equipo ──
export const llaveDelLimite = (deviceId: string): string => 'md-caja-limite-gaveta:' + deviceId;

/** Lo último que contestó la central para este equipo; null si nunca contestó o si lo guardado no se entiende. */
export function leerLimiteGuardado(s: Pick<Storage, 'getItem'> | undefined, deviceId: string): LimiteGavetaRespuesta | null {
  try {
    const r = JSON.parse(s?.getItem(llaveDelLimite(deviceId)) ?? 'null') as LimiteGavetaRespuesta | null;
    return r && r.device_id === deviceId && 'limite' in r ? r : null;
  } catch {
    return null;
  }
}

export function guardarLimite(s: Pick<Storage, 'setItem'> | undefined, r: LimiteGavetaRespuesta): void {
  s?.setItem(llaveDelLimite(r.device_id), JSON.stringify(r));
}
