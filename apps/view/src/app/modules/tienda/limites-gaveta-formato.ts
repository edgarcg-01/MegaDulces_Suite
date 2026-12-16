import type {
  LimitesGavetaRespuesta, ReglaGaveta, SucursalLimitesGaveta,
} from '@megadulces/contracts/pos/protocolo-caja';

/**
 * `[PDV.AUT]` AUT.3 R2 — Lo que la pantalla «Límites de la gaveta» calcula, sin Angular, para poder probarlo solo.
 *
 * Un renglón es un LUGAR donde rige (o falta) una regla: «toda la sucursal», o una caja con regla propia. Las cajas sin
 * regla propia toman la de su sucursal (DL1), así que no necesitan renglón: se cuentan en el de su sucursal.
 */
export interface RenglonLimite {
  warehouse_code: string;
  /** null: el renglón de toda la sucursal. */
  device_id: string | null;
  /** «Toda la sucursal» o el nombre de la caja. */
  para: string;
  regla: ReglaGaveta | null;
  /** En el renglón de la sucursal: cuántas de sus cajas vivas toman esta regla (las que no tienen una propia). */
  cajasQueLaToman: number;
  /** Cajas vivas de la sucursal que hoy no tienen ningún límite. */
  cajasSinLimite: number;
}

const rige = (r: ReglaGaveta) => r.estado === 'rige';

/** La regla que rige hoy para un lugar de una sucursal (null = toda la sucursal). */
export function reglaQueRige(s: SucursalLimitesGaveta, deviceId: string | null): ReglaGaveta | null {
  return s.reglas.find((r) => rige(r) && (r.device_id ?? null) === deviceId) ?? null;
}

/**
 * Los renglones de la tabla: sólo las sucursales con cajas o con alguna regla que rige (las demás se alcanzan desde
 * «Fijar límite»). Primero las que tienen cajas sin límite —es lo que hay que resolver—, luego por nombre.
 */
export function renglonesDeLimites(r: LimitesGavetaRespuesta | null, nombre: (code: string) => string): RenglonLimite[] {
  if (!r) return [];
  const grupos = r.sucursales
    .filter((s) => s.cajas.length > 0 || s.reglas.some(rige))
    .map((s) => {
      const deSucursal = reglaQueRige(s, null);
      const propias = s.cajas
        .map((c) => ({ c, regla: reglaQueRige(s, c.device_id) }))
        .filter((x) => !!x.regla);
      const sinPropia = s.cajas.length - propias.length;
      const sinLimite = deSucursal ? 0 : sinPropia;
      const filas: RenglonLimite[] = [
        { warehouse_code: s.warehouse_code, device_id: null, para: 'Toda la sucursal', regla: deSucursal, cajasQueLaToman: sinPropia, cajasSinLimite: sinLimite },
        ...propias.map(({ c, regla }) => ({
          warehouse_code: s.warehouse_code, device_id: c.device_id, para: c.label, regla, cajasQueLaToman: 1, cajasSinLimite: 0,
        })),
      ];
      return { nombre: nombre(s.warehouse_code), sinLimite, filas };
    });
  grupos.sort((a, b) => (b.sinLimite > 0 ? 1 : 0) - (a.sinLimite > 0 ? 1 : 0) || a.nombre.localeCompare(b.nombre, 'es'));
  return grupos.flatMap((g) => g.filas);
}

/** «N cajas · M sin límite»: el universo es el de las cajas vivas de las sucursales que la persona alcanza. */
export function cuentaDeCajas(r: LimitesGavetaRespuesta | null): { cajas: number; sinLimite: number } {
  let cajas = 0;
  let sinLimite = 0;
  for (const s of r?.sucursales ?? []) {
    const deSucursal = reglaQueRige(s, null);
    for (const c of s.cajas) {
      cajas++;
      if (!deSucursal && !reglaQueRige(s, c.device_id)) sinLimite++;
    }
  }
  return { cajas, sinLimite };
}

/** Todas las reglas de un lugar, la más nueva primero (como vienen del servidor). */
export function historialDe(r: LimitesGavetaRespuesta | null, warehouseCode: string, deviceId: string | null): ReglaGaveta[] {
  const s = r?.sucursales.find((x) => x.warehouse_code === warehouseCode);
  return (s?.reglas ?? []).filter((x) => (x.device_id ?? null) === deviceId);
}

/**
 * Pesos tecleados, con la tolerancia de quien los teclea (Postel): «1,250.50», «$1250», « 900 ». null si no es un monto
 * positivo con a lo más dos decimales: eso no se adivina.
 */
export function pesosTecleados(texto: string): number | null {
  const t = String(texto ?? '').replace(/[$\s]/g, '');
  if (!/^\d{1,3}(,\d{3})*(\.\d{1,2})?$|^\d+(\.\d{1,2})?$/.test(t)) return null;
  const n = Number(t.replace(/,/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
}

export interface LimiteEnCaptura { sucursal: string | null; aviso: string; maximo: string; motivo: string }

/** Lo primero que falta para poder fijar, en palabras; '' si está completo. */
export function faltaEnElLimite(c: LimiteEnCaptura, actual: ReglaGaveta | null): string {
  if (!c.sucursal) return 'Elige la sucursal.';
  const aviso = pesosTecleados(c.aviso);
  const maximo = pesosTecleados(c.maximo);
  if (aviso === null) return 'Escribe el aviso en pesos.';
  if (maximo === null) return 'Escribe el máximo en pesos.';
  if (maximo <= aviso) return 'El máximo tiene que ser mayor que el aviso.';
  if (actual && actual.aviso === aviso && actual.maximo === maximo) return 'Ese límite ya es el que rige.';
  if (!c.motivo.trim()) return 'Escribe por qué.';
  return '';
}

const PESOS = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
export function pesos(n: number | null | undefined): string {
  return n === null || n === undefined || !Number.isFinite(Number(n)) ? '—' : PESOS.format(Number(n));
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
/** `YYYY-MM-DD` → «15 dic 2026». */
export function diaCorto(iso: string | null): string {
  if (!iso) return '—';
  const [a, m, d] = iso.split('-').map(Number);
  return a && m && d ? `${d} ${MESES[m - 1]} ${a}` : '—';
}

/** El día anterior a `YYYY-MM-DD` (el último día que rigió una regla que termina en esa fecha, exclusiva). */
function diaAnterior(iso: string): string {
  const [a, m, d] = iso.split('-').map(Number);
  const f = new Date(Date.UTC(a, m - 1, d - 1));
  return f.toISOString().slice(0, 10);
}

/** Cuándo rigió una regla, en palabras: «desde 15 dic 2026» · «del 1 dic al 14 dic 2026» · «anulada». */
export function vigenciaEnPalabras(r: ReglaGaveta): string {
  if (r.estado === 'anulada') return `anulada el ${diaCorto(r.vigente_desde)}`;
  if (!r.vigente_hasta) return `desde ${diaCorto(r.vigente_desde)}`;
  return `del ${diaCorto(r.vigente_desde)} al ${diaCorto(diaAnterior(r.vigente_hasta))}`;
}
