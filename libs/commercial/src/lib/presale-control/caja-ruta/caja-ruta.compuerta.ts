/**
 * `[MCP.71]` — **Abrir la caja de la ruta: qué tiene que ser cierto y qué renglón se escribe.** Capa C1, puro. Anexo TK §19.
 *
 * Lo medido (prod, 2026-12-16, 385 aperturas de las cajas de ruta de la 01, 02, 04, 05, 07 y 08 desde el 1-oct):
 *  · una apertura es UN renglón de `kdpv_folio_caja`; sólo llena c1–c8, c13, c46 y c47, y lo demás es el valor por defecto
 *    de la base (leído en el Kepler de la 01);
 *  · `c3` es el último de ese punto de venta y caja más uno, sin un salto; la llave primaria es (c1, c2, c3);
 *  · `c7` (quien abre) es siempre un gerente del catálogo: 385 de 385; `c8` es quien cobra;
 *  · `c13` es «01» o «02» y no depende del orden del día: lo elige quien abre;
 *  · `c9` (monto inicial) está en 0 en todas. El corte lo suma al efectivo esperado: el fondo NO se escribe ahí (D-71.3).
 */
import { warehouseName, type PresaleRegisterOpenRequest, type PresaleRegisterState } from '@megadulces/contracts';

export const TURNOS = ['01', '02'] as const;
/** Contra el dedazo. El límite más alto medido fue 550,000. */
const LIMITE_MAXIMO = 1_000_000;

/** Un turno de la caja en Kepler. */
export interface TurnoKepler {
  numero: number;
  abierto: boolean;
  /** `YYYY-MM-DD`. */
  dia: string;
  /** `HH:MM:SS`. */
  hora: string;
  abrio: string;
  cajera: string;
  /** `c13`. */
  turno: string;
  aviso: number;
  maximo: number;
}

/** Lo que Kepler dice de la caja. Quien lo pide recibe `null` si no contestó. */
export interface CajaEnKepler {
  ultimo: TurnoKepler | null;
  /** Los turnos con `c4 = 1`: puede haber uno viejo que no es el último. */
  abiertos: TurnoKepler[];
  /** Claves de quienes cobraron en los últimos turnos, la más reciente primero. */
  recientes: string[];
}

/** La sucursal se nombra, nunca se numera; si no se conoce, su clave. */
export const sucursalDe = (s: string): string => warehouseName(s) || s;
/** «2026-12-16» → «16/12/2026». */
export const fechaDe = (iso: string): string => iso.split('-').reverse().join('/');
export const sinCorte = (caja: number | null, t: TurnoKepler): string =>
  `La caja ${caja} tiene sin corte la apertura ${t.numero} del ${fechaDe(t.dia)}: haz su corte en Kepler y vuelve a intentar`;

/** El que hay que cerrar primero: el de otro día, aunque no sea el último. */
export const turnoQueFrena = (k: CajaEnKepler | null, hoy: string): TurnoKepler | null =>
  k?.abiertos.find((t) => t.dia !== hoy) ?? k?.abiertos[0] ?? null;

/**
 * ¿Ese turno lo escribió ESTA petición? La encargada y la cajera se repiten de un día a otro, así que no bastan: se compara
 * también el instante, que se fija antes de escribir.
 */
export const loEscribio = (t: TurnoKepler, e: Omit<AperturaNueva, 'sucursal' | 'caja' | 'numero'>): boolean =>
  t.abrio === e.abre && t.cajera === e.cajera && t.turno === e.turno && t.dia === e.dia && t.hora === e.hora && t.aviso === e.aviso && t.maximo === e.maximo;

export function estadoDeLaCaja(caja: number | null, k: CajaEnKepler | null, hoy: string): PresaleRegisterState {
  if (caja == null) return 'sin_caja';
  if (!k) return 'sin_respuesta';
  if (!k.abiertos.length) return 'cerrada';
  return k.abiertos.every((t) => t.dia === hoy) ? 'abierta_hoy' : 'abierta_otro_dia';
}

export const sinHistoria = (sucursal: string, caja: number | null): string =>
  `Kepler de ${sucursalDe(sucursal)} no tiene ninguna apertura de la caja ${caja}: haz la primera en Kepler`;

export interface EstadoParaAbrir {
  sucursal: string;
  caja: number | null;
  hoy: string;
  kepler: CajaEnKepler | null;
  /** El renglón `apertura_caja_ruta` del interruptor. null = sin renglón: apagado. */
  interruptor: { encendida: boolean; tope: number | null; abiertasHoy: number; fondo: number | null } | null;
  /** La clave de gerente de Kepler de quien abre. null = su usuario no está ligado. */
  quienAbre: string | null;
  configuracion: { encendida: boolean; motivos: string[] };
}

/** Por qué no se puede abrir ahora. Todos, no sólo el primero. Vacía = se puede. */
export function motivosParaAbrir(e: EstadoParaAbrir): string[] {
  const sw = e.interruptor;
  const suc = sucursalDe(e.sucursal);
  if (!sw?.encendida) return [`En ${suc} la caja se abre en Kepler, como siempre`];
  const m: string[] = [];
  switch (estadoDeLaCaja(e.caja, e.kepler, e.hoy)) {
    case 'sin_caja':
      m.push(`${suc} no tiene registrada la caja de su ruta: avisa a Sistemas`);
      break;
    case 'sin_respuesta':
      m.push(`Kepler de ${suc} no contestó por la caja ${e.caja}: vuelve a preguntar`);
      break;
    case 'abierta_hoy':
      m.push(`La caja ${e.caja} ya está abierta hoy con la apertura ${e.kepler?.abiertos[0].numero}`);
      break;
    case 'abierta_otro_dia': {
      const t = turnoQueFrena(e.kepler, e.hoy);
      if (t) m.push(sinCorte(e.caja, t));
      break;
    }
    default:
      // Una caja sin historia no confirma que sea la de la ruta.
      if (!e.kepler?.ultimo) m.push(sinHistoria(e.sucursal, e.caja));
  }
  if (!e.quienAbre) m.push('Tu usuario no está ligado a una clave de encargado de Kepler en esta sucursal: pide a Sistemas que la ligue');
  if (sw.fondo == null) m.push(`${suc} no tiene registrado el fondo de la caja: avisa a Sistemas`);
  if (sw.tope != null && sw.abiertasHoy >= sw.tope) m.push(`Hoy ya se abrió ${sw.abiertasHoy} veces desde aquí en ${suc}, que es el tope del día: ábrela en Kepler`);
  if (!e.configuracion.encendida) m.push(...e.configuracion.motivos);
  return m;
}

const dinero = (n: unknown): n is number =>
  typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= LIMITE_MAXIMO && Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;

/** Lo que eligió quien abre, contra lo que hoy es cierto. Vacía = se acepta. */
export function motivosDeLaCaptura(
  p: PresaleRegisterOpenRequest, hoy: { caja: number | null; fondo: number | null; cajeras: ReadonlySet<string> },
): string[] {
  const m: string[] = [];
  if (p.register !== hoy.caja) m.push('La caja de la ruta cambió mientras confirmabas: revisa y vuelve a intentar');
  if (p.fund !== hoy.fondo) m.push('El fondo de la caja cambió mientras confirmabas: revisa y vuelve a intentar');
  if (!hoy.cajeras.has(p.cashier_code)) m.push('Elige a la cajera que va a cobrar');
  if (!(TURNOS as readonly string[]).includes(p.shift)) m.push('Elige el turno 01 o 02');
  if (!dinero(p.cash_warn) || !dinero(p.cash_max)) m.push('Revisa los límites de efectivo: van en pesos, con dos decimales cuando mucho');
  else if (p.cash_warn > p.cash_max) m.push('El aviso de retiro no puede ser mayor que el máximo en caja');
  return m;
}

export interface AperturaNueva {
  sucursal: string;
  caja: number;
  numero: number;
  /** `YYYY-MM-DD` y `HH:MM:SS` en México. */
  dia: string;
  hora: string;
  abre: string;
  cajera: string;
  turno: string;
  aviso: number;
  maximo: number;
}

/**
 * El renglón de la apertura: las 11 columnas que Kepler llena. Las otras 38 se dejan a la base, que les pone su valor por
 * defecto. Lanza si un dato no puede ser de una apertura: aquí ya no se negocia.
 */
export function filaDeApertura(a: AperturaNueva): Record<string, string | number> {
  const clave = /^[A-Z0-9_.-]{1,25}$/;
  if (!/^\d{2}$/.test(a.sucursal)) throw new Error(`Sucursal inválida: ${a.sucursal}`);
  if (!Number.isInteger(a.caja) || a.caja < 1) throw new Error(`Caja inválida: ${a.caja}`);
  if (!Number.isInteger(a.numero) || a.numero < 1) throw new Error(`Número de turno inválido: ${a.numero}`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(a.dia) || !/^\d{2}:\d{2}:\d{2}$/.test(a.hora)) throw new Error(`Fecha u hora inválida: ${a.dia} ${a.hora}`);
  // El arqueo busca el turno por la cajera: con SUITE quedaría sin dueña (D-71.1).
  for (const c of [a.abre, a.cajera]) if (!clave.test(c) || c === 'SUITE') throw new Error(`Clave de Kepler inválida: «${c}»`);
  if (!(TURNOS as readonly string[]).includes(a.turno)) throw new Error(`Turno inválido: ${a.turno}`);
  if (!dinero(a.aviso) || !dinero(a.maximo) || a.aviso > a.maximo) throw new Error(`Límites inválidos: ${a.aviso} / ${a.maximo}`);
  return {
    c1: a.sucursal, c2: String(a.caja), c3: a.numero, c4: 1, c5: a.dia, c6: a.hora, c7: a.abre, c8: a.cajera,
    c13: a.turno, c46: a.aviso, c47: a.maximo,
  };
}
