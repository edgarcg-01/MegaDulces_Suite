/**
 * `[CB.118]` C1 — **Qué tarjeta es cada una, de qué sucursal y quién la trae** (R2 de la segunda vuelta, DTJ6: Finanzas lo
 * confirma una vez, prellenado con lo que dice Kepler, y cada cambio lleva su fecha).
 *
 * Plan: [`FASE_CB_ANEXO_COMPRAS_CON_TARJETA.md`](../../../../../../docs/IMPLEMENTACION/FASES/FASE_CB_ANEXO_COMPRAS_CON_TARJETA.md) §6b.
 * Funciones puras: quien lee y escribe la base es `compras-tarjeta.tarjetas.repo.ts`.
 *
 * ⭐ Medido en prod el 2026-12-31: 28 tarjetas, y los últimos 4 dígitos las distinguen todas. **No todas son de una
 * unidad**: unas sí (una por ruta de detalle, el Hino, el International de Lerma), pero las cuatro que más se usan en
 * CEDIS pagan varios camiones y rutas. Por eso «qué es» es un texto que confirma una persona, y no una liga a un vehículo.
 *
 * ⛔ Nada se da por confirmado: la pista de Kepler se PROPONE sólo si nada la contradice, y si nombra varias unidades llega
 * sin elegir y dice cuáles.
 */

import type { AsignarTarjetaBody, BajaDeTarjetaBody } from '@megadulces/contracts';

/** Cómo terminó una vigencia: pasó a otra persona o uso, la tarjeta se dio de baja, o lo escrito estaba mal. */
export type MotivoDeCierre = 'cambio' | 'baja' | 'correccion';

/** Un tramo de la vida de una tarjeta: qué era, de qué sucursal y quién la traía, del día `desde` al `hasta`. */
export interface AsignacionTarjeta {
  id: string;
  cuenta: string;
  /** Últimos 4 dígitos. ⛔ El número completo no se guarda. */
  tarjeta: string;
  /** Qué unidad o ruta es, en palabras: «Ruta 504», «Hino 500», «Varias unidades». */
  uso: string;
  sucursal: string;
  /** La clave de nómina de quien la trae; `null` si no está en la nómina o si se queda en la sucursal. */
  empleado: string | null;
  /** El nombre: de la nómina, o el que se escribió si no está en ella. `null` = se queda en la sucursal. */
  nombre: string | null;
  desde: string;
  /** El último día que valió; `null` = vigente. */
  hasta: string | null;
  cierre: MotivoDeCierre | null;
  confirmada_por: string;
  confirmada_en: string;
}

/** La tarjeta que valía el día de la compra. ⛔ De otro día no dice nada: quien la trae hoy no es quien la traía entonces. */
export function asignacionDelDia(xs: readonly AsignacionTarjeta[], cuenta: string, tarjeta: string, dia: string): AsignacionTarjeta | null {
  return xs.find((a) => a.cuenta === cuenta && a.tarjeta === tarjeta && a.desde <= dia && (!a.hasta || dia <= a.hasta)) ?? null;
}

/**
 * Desde qué día la tarjeta es de ESE uso y sucursal, si antes fue de otro. `null` = nunca ha sido de otro (o no se sabe).
 *
 * ⭐ Por qué importa: el reparto que la Suite propone sale de los gastos anteriores de la tarjeta. Si la 0001 pasó de la
 * Ruta 501 a la 502, los gastos de antes llevan el departamento de la 501, y copiarlos cargaría la gasolina a la otra ruta.
 */
export function usoDesde(xs: readonly AsignacionTarjeta[], a: AsignacionTarjeta): string | null {
  const antes = xs.filter((x) => x.cuenta === a.cuenta && x.tarjeta === a.tarjeta && x.desde < a.desde).sort((x, y) => (x.desde < y.desde ? 1 : -1));
  let desde = a.desde;
  for (const x of antes) {
    if (x.uso !== a.uso || x.sucursal !== a.sucursal) return desde;
    desde = x.desde;
  }
  return null;
}

/**
 * - `por_confirmar`: nadie ha dicho qué es ni quién la trae.
 * - `confirmada`: vigente.
 * - `baja`: se dio de baja y no se ha vuelto a usar.
 * - `usada_tras_baja`: el banco trae una compra posterior a su baja. Es lo primero que hay que ver.
 */
export type EstadoTarjeta = 'por_confirmar' | 'confirmada' | 'baja' | 'usada_tras_baja';

export function estadoDeLaTarjeta(historial: readonly AsignacionTarjeta[], ultimaCompra: string | null): EstadoTarjeta {
  if (historial.some((a) => !a.hasta)) return 'confirmada';
  const bajas = historial.filter((a) => a.cierre === 'baja' && a.hasta).map((a) => a.hasta as string).sort();
  const baja = bajas[bajas.length - 1];
  if (!baja) return 'por_confirmar';
  return ultimaCompra && ultimaCompra > baja ? 'usada_tras_baja' : 'baja';
}

// ── La pista de Kepler ─────────────────────────────────────────────────────────────────────────────────────────────

/** Con cuántos textos y qué parte de ellos una pista se propone hecha (abajo de eso, se dice y no se elige). */
export const PISTA_FIRME = { textos: 3, parte: 0.8 } as const;

export interface PistaDeLaTarjeta {
  /** Lo que se propone; `null` si Kepler no nombra nada o nombra varias cosas. */
  uso: string | null;
  /** Lo que nombran los gastos de esta tarjeta, de lo más a lo menos repetido. */
  nombra: { uso: string; veces: number }[];
  /** Cuántos gastos de la tarjeta traen un texto escrito por una persona. */
  textos: number;
}

const UNIDAD = /\b(INTER(?:NACIONAL|NATIONAL)?|HINO|FREIGHTLINER|KODIAK|SUBURBAN|FORD|F-|NISSAN|RAMM?|TRANSIT|SAVEIRO)\s*\.?\s*(C\.?\s*(?:AJA\s*)?SECA|LERMA|RUDO|\d{3,4}\b|66D\b)?/i;
const NOMBRE: Record<string, string> = { INTER: 'International', INTERNACIONAL: 'International', INTERNATIONAL: 'International', HINO: 'Hino', FREIGHTLINER: 'Freightliner', KODIAK: 'Kodiak', SUBURBAN: 'Suburban', FORD: 'Ford', 'F-': 'Ford', NISSAN: 'Nissan', RAM: 'RAM', RAMM: 'RAM', TRANSIT: 'Transit', SAVEIRO: 'Saveiro' };

/** Padre Hidalgo escribe «COMBUSTIBLE RD» sin decir de qué ruta. */
export const RUTA_SIN_NUMERO = 'Ruta de detalle, sin número';

/** El modelo tal como lo teclean: «C. SECA», «LERMA», «450». Un número que no pega a la marca (litros, pesos) no es modelo. */
function unidadDelTexto(t: string): string | null {
  const m = UNIDAD.exec(t);
  if (!m) return null;
  const marca = NOMBRE[m[1].toUpperCase()] ?? m[1];
  const que = (m[2] ?? '').toUpperCase().replace(/\s+/g, ' ').trim();
  const modelo = /SECA/.test(que) ? 'caja seca' : que === 'LERMA' ? 'Lerma' : que === 'RUDO' ? 'Rudo' : marca === 'Suburban' ? '' : que;
  return modelo ? `${marca} ${modelo}` : marca;
}

/**
 * Lo que dicen de la tarjeta los textos de sus gastos en Kepler, que son los que teclea Finanzas.
 *
 * Dos formas, medidas el 2026-12-31: las rutas de detalle de La Piedad escriben **la ruta y la tarjeta juntas** («RD 504:
 * 12345 / 0001»), que es exacto; los camiones de CEDIS nombran la unidad («DISEL HINO 500»). Un gasto de varias tarjetas
 * nombra varias rutas: sólo cuenta la que trae ESTOS 4 dígitos.
 */
export function pistaDeLaTarjeta(tarjeta: string, textos: readonly string[]): PistaDeLaTarjeta {
  const veces = new Map<string, number>();
  const suma = (uso: string): void => { veces.set(uso, (veces.get(uso) ?? 0) + 1); };
  const deRuta = new RegExp(`\\bRD\\s*(\\d{3})\\s*:[^/:]*/\\s*${tarjeta}\\b`, 'gi');
  let rutas = 0;
  for (const t of textos) {
    const suyas = new Set([...t.matchAll(deRuta)].map((m) => m[1]));
    if (suyas.size) { rutas++; for (const r of suyas) suma(`Ruta ${r}`); continue; }
    if (/\bRD\s*\d{3}\s*:/i.test(t)) continue; // nombra la ruta de otra tarjeta
    if (/\bRD\b/i.test(t)) { suma(RUTA_SIN_NUMERO); continue; }
    const u = unidadDelTexto(t);
    if (u) suma(u);
  }
  // «DISEL HINO» y «DISEL HINO 500» son el mismo camión si esa tarjeta no nombra otro Hino.
  for (const [uso, n] of [...veces]) {
    if (uso.includes(' ')) continue;
    const modelos = [...veces.keys()].filter((x) => x.startsWith(`${uso} `));
    if (modelos.length === 1) { veces.set(modelos[0], (veces.get(modelos[0]) ?? 0) + n); veces.delete(uso); }
  }
  const nombra = [...veces].map(([uso, n]) => ({ uso, veces: n })).sort((a, b) => b.veces - a.veces || a.uso.localeCompare(b.uso));
  const total = nombra.reduce((s, x) => s + x.veces, 0);
  const primera = nombra[0];
  // La ruta escrita junto a los 4 dígitos no necesita tres textos: con uno basta, si ninguno dice otra.
  // «Ruta de detalle» sin número no dice cuál: se cuenta y se dice, nunca se propone.
  const firme = !!primera && primera.uso !== RUTA_SIN_NUMERO && primera.veces / total >= PISTA_FIRME.parte && (primera.veces >= PISTA_FIRME.textos || (rutas > 0 && primera.uso.startsWith('Ruta ')));
  return { uso: firme ? primera.uso : null, nombra, textos: textos.length };
}

/** De qué sucursal son sus gastos. `firme`: 9 de cada 10 o más; abajo de eso se dice el reparto y no se elige. */
export function sucursalDeLaTarjeta(sucursales: readonly string[]): { sucursal: string | null; reparto: { sucursal: string; gastos: number }[] } {
  const n = new Map<string, number>();
  for (const s of sucursales) if (s) n.set(s, (n.get(s) ?? 0) + 1);
  const reparto = [...n].map(([sucursal, gastos]) => ({ sucursal, gastos })).sort((a, b) => b.gastos - a.gastos || a.sucursal.localeCompare(b.sucursal));
  const total = reparto.reduce((s, x) => s + x.gastos, 0);
  return { sucursal: reparto[0] && reparto[0].gastos / total >= 0.9 ? reparto[0].sucursal : null, reparto };
}

// ── Confirmar, cambiar y dar de baja ───────────────────────────────────────────────────────────────────────────────

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const t = (v: unknown): string => String(v ?? '').replace(/\s+/g, ' ').trim();
const esFecha = (v: string): boolean => FECHA.test(v) && !Number.isNaN(Date.parse(`${v}T12:00:00Z`)) && new Date(`${v}T12:00:00Z`).toISOString().slice(0, 10) === v;
const ddmmaaaa = (d: string): string => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
export const diaAnterior = (d: string): string => new Date(Date.parse(`${d}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

export type NuevaAsignacion = Pick<AsignacionTarjeta, 'cuenta' | 'tarjeta' | 'uso' | 'sucursal' | 'empleado' | 'nombre' | 'desde'> & { llave: string };
type Revisado<T> = { ok: true; valor: T } | { ok: false; motivos: string[] };

const cabecera = (b: { account?: unknown; card?: unknown; idempotency_key?: unknown }, motivos: string[]): void => {
  if (!t(b.account) || !/^\d{4}$/.test(t(b.card))) motivos.push('Falta la tarjeta');
  if (!UUID.test(t(b.idempotency_key))) motivos.push('La pantalla no mandó la llave del intento: recarga y vuelve a guardar');
};

/** Revisa la forma de lo que llega. Lo que depende de la base (la persona existe, la tarjeta existe) lo ve el repositorio. */
export function revisarAsignacion(b: Partial<AsignarTarjetaBody>, sucursales: readonly string[], hoy: string): Revisado<NuevaAsignacion> {
  const motivos: string[] = [];
  cabecera(b, motivos);
  const uso = t(b.usage), sucursal = t(b.kepler_branch), desde = t(b.valid_from);
  if (!uso) motivos.push('Di qué unidad o ruta es');
  else if (uso.length > 60) motivos.push('Qué unidad o ruta es va en 60 letras o menos');
  if (!sucursales.includes(sucursal)) motivos.push('Elige la sucursal');
  const h = b.holder;
  const empleado = h && typeof h === 'object' && 'employee_code' in h ? t(h.employee_code) : '';
  const nombre = h && typeof h === 'object' && 'name' in h ? t(h.name) : '';
  if (h !== 'branch' && !empleado && !nombre) motivos.push('Di quién la trae, o que se queda en la sucursal');
  if (nombre.length > 80) motivos.push('El nombre va en 80 letras o menos');
  if (!esFecha(desde)) motivos.push('Pon desde qué día');
  else if (desde > hoy) motivos.push('La fecha no puede ser después de hoy');
  if (motivos.length) return { ok: false, motivos };
  return { ok: true, valor: { cuenta: t(b.account), tarjeta: t(b.card), uso, sucursal, empleado: empleado || null, nombre: empleado ? null : nombre || null, desde, llave: t(b.idempotency_key).toLowerCase() } };
}

export function revisarBaja(b: Partial<BajaDeTarjetaBody>, hoy: string): Revisado<{ cuenta: string; tarjeta: string; ultimo: string; llave: string }> {
  const motivos: string[] = [];
  cabecera(b, motivos);
  const ultimo = t(b.last_day);
  if (!esFecha(ultimo)) motivos.push('Pon el último día que se usó');
  else if (ultimo > hoy) motivos.push('El último día no puede ser después de hoy');
  return motivos.length ? { ok: false, motivos } : { ok: true, valor: { cuenta: t(b.account), tarjeta: t(b.card), ultimo, llave: t(b.idempotency_key).toLowerCase() } };
}

/** Qué se hace con lo que ya había al llegar una asignación nueva. */
export type PasoDeAsignacion =
  | { hacer: 'nada' }
  | { hacer: 'abrir' }
  /** La vigente termina el día anterior y empieza la nueva. */
  | { hacer: 'cambiar'; cerrar: string; hasta: string }
  /**
   * Empieza el mismo día o antes que la vigente: lo escrito estaba mal. La vigente se anula (no se borra) y entra la nueva.
   * `recortar`: si la fecha buena cae dentro del tramo anterior, ése termina el día antes.
   */
  | { hacer: 'corregir'; anular: string; recortar: { id: string; hasta: string } | null }
  | { hacer: 'no'; motivo: string };

export function pasoDeAsignacion(historial: readonly AsignacionTarjeta[], n: NuevaAsignacion): PasoDeAsignacion {
  const vigente = historial.find((a) => !a.hasta) ?? null;
  const otras = historial.filter((a) => a !== vigente);
  if (vigente && vigente.uso === n.uso && vigente.sucursal === n.sucursal && vigente.empleado === n.empleado
    && (n.empleado ? true : vigente.nombre === n.nombre) && vigente.desde === n.desde) return { hacer: 'nada' };
  const chocan = otras.filter((a) => a.hasta && a.hasta >= n.desde).sort((a, b) => ((a.hasta as string) < (b.hasta as string) ? 1 : -1));
  const choca = chocan[0];
  // El cambio se anotó con la fecha equivocada: se corrige, y el tramo anterior termina cuando de verdad terminó.
  const recorta = !!vigente && chocan.length === 1 && choca.cierre === 'cambio' && choca.hasta === diaAnterior(vigente.desde) && choca.desde < n.desde;
  if (vigente && recorta) return { hacer: 'corregir', anular: vigente.id, recortar: { id: choca.id, hasta: diaAnterior(n.desde) } };
  if (choca) return { hacer: 'no', motivo: `Hasta el ${ddmmaaaa(choca.hasta as string)} la tarjeta era «${choca.uso}»${choca.nombre ? ` y la traía ${choca.nombre}` : ''}: pon una fecha posterior` };
  if (!vigente) return { hacer: 'abrir' };
  return n.desde > vigente.desde ? { hacer: 'cambiar', cerrar: vigente.id, hasta: diaAnterior(n.desde) } : { hacer: 'corregir', anular: vigente.id, recortar: null };
}

export function pasoDeBaja(historial: readonly AsignacionTarjeta[], ultimo: string): { ok: true; cerrar: string } | { ok: false; motivo: string } {
  const vigente = historial.find((a) => !a.hasta);
  if (!vigente) return { ok: false, motivo: 'Primero confirma qué tarjeta es y quién la trae' };
  if (ultimo < vigente.desde) return { ok: false, motivo: `La tarjeta está confirmada desde el ${ddmmaaaa(vigente.desde)}: el último día no puede ser antes` };
  return { ok: true, cerrar: vigente.id };
}
