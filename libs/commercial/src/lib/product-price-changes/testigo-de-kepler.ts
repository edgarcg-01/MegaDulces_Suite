/**
 * `[CPK.1.6]` **El testigo: reconocer en Kepler un cambio aprobado y decir si quedó igual a lo aprobado** (R1, firmada
 * por Edgar el 2026-12-20; plan `FASE_CPK_COSTOS_Y_PRECIOS_EN_KEPLER.md` §4.15). En R1 la Suite no escribe en Kepler:
 * Compras captura en el Concentrador, que reparte a las nueve sucursales, y la Suite lo ve llegar por el ODS. Funciones
 * puras: el servicio lee y escribe; aquí se decide (`testigo-de-kepler.spec.ts` lo prueba sin base).
 *
 * ── Cómo se decide (revisado con una crítica en sólo lectura antes de escribirlo) ───────────────────────────────────
 *  1. **Qué se teclea identifica la captura.** Una sucursal está «capturada» cuando lo que la persona teclea en el
 *     Concentrador quedó IGUAL a lo aprobado: costo y descuentos del renglón del proveedor (costo de la lista o de una
 *     sucursal), los markups (markup) o markups y precios (precio). Si de eso no hay casillas que se vean (sólo cambia el
 *     tercer descuento), cuentan los totales del renglón, que se mueven con él. Los tramos, el proveedor de la ficha y el
 *     historial no identifican nada: los mueve cualquier guardado.
 *  2. **Otro valor en lo que se teclea no es la captura de este cambio**: es otro cambio, o una captura equivocada.
 *     No se marca «visto»: cuando se estabiliza, el cambio se VENCE (lo aprobado ya no corresponde a Kepler) y el producto
 *     queda libre para proponer con lo que hay. Escenario 29: no se marca aplicada por coincidencia.
 *  3. **Todo igual → visto, al momento.** Lo tecleado igual y alguna cifra calculada distinta (precio, total, tramo) →
 *     visto «distinto»: es el testigo del armador. Ninguna distinta pero algo sin ver → visto «sin ver».
 *  4. **Lo que no salió igual espera a que el ODS se asiente.** Las tablas llegan por carriles distintos (la lista antes
 *     que la ficha, por ejemplo): sin esperar, una captura buena se leería distinta. Se cierra sólo si en `ESPERA_MS` no
 *     cambió nada de lo observado y la ingesta de cada tabla pasó después del último cambio visto.
 *  5. **El historial de precios** cuenta el renglón que dejó el precio que hoy tiene la ficha en esa unidad, posterior a
 *     la propuesta y que mueve el precio al centavo; si hay varios, el último. Su motivo lo escribe quien captura: se
 *     guarda y no cuenta. El tercer descuento del renglón del proveedor no se ve en el ODS: se declara sin ver y no
 *     cuenta (los totales, que sí se comparan, lo contienen).
 *  6. Lo observado se escribe sólo si cambió (el valor o el resultado): repetir la corrida no escribe nada (ley 6), y
 *     `observed_at` dice desde cuándo se ve ese valor.
 */
import type { EstadoDePrecioEnServidor } from '@megadulces/platform-core';
import { redondearDecimal } from '@megadulces/platform-core';
import { noCuentaContraKepler, warehouseName, type ProductPriceChangeKind, type ProductPriceKeplerTable } from '@megadulces/contracts';

export type ResultadoDeCasilla = 'pending' | 'equal' | 'different' | 'not_seen';
export type ComparacionConKepler = 'match' | 'mismatch' | 'partial';

/**
 * Cuánto tiempo sin novedades en lo observado antes de cerrar algo que NO salió igual. Es la tolerancia de la ingesta
 * del ODS, no una regla de negocio: la ficha va por el carril hash, que se vuelve a mandar entera cada hora como red de
 * seguridad (`ODS_HASH_RESYNC_SEC`); dos horas cubren esa pasada con margen. Lo que sale igual no espera.
 */
export const ESPERA_MS = 2 * 60 * 60 * 1000;

export interface CasillaDelTestigo {
  id: string;
  server: string;
  kepler_table: ProductPriceKeplerTable;
  row_key: string;
  field: string;
  old_value: string | null;
  planned_value: string;
  observed_value: string | null;
  observed_at: Date | string | null;
  result: ResultadoDeCasilla;
}

/** Un renglón del historial de precios de Kepler (`kdpv_bitacora_precios`), posterior a la propuesta. */
export interface RenglonDeHistorial {
  s: string;
  unidad: string;
  /** Fecha y hora de México en texto fijo (`YYYY-MM-DDTHH:MI:SS.US`): ordena como texto. */
  en: string;
  c6: string | null;
  c7: string | null;
  c8: string | null;
  c9: string | null;
}

/** `a_medias` y `de_sobra` sólo salen de un precio por volumen o de la ficha única (`testigo-de-volumen.ts`, `testigo-de-ficha-unica.ts`). */
export type EstadoDeSucursal = 'sin_tocar' | 'capturada' | 'otra' | 'sin_ver' | 'a_medias' | 'de_sobra';

export interface Observacion {
  id: string;
  observed_value: string | null;
  result: ResultadoDeCasilla;
  /** Distinta de lo guardado: hay que escribirla (con `observed_at` = ahora, o nulo si vuelve a `pending`). */
  cambia: boolean;
}

export type Desenlace =
  | { tipo: 'nada' }
  | { tipo: 'en_curso'; capturadas: string[]; faltan: string[]; otras: string[] }
  | { tipo: 'capturado'; match: ComparacionConKepler; distintas: number; sinVer: number; motivo: string; vistoDesde: Date }
  | { tipo: 'vencido'; otras: string[]; motivo: string };

export interface ResultadoDelTestigo {
  observaciones: Observacion[];
  sucursales: Record<string, EstadoDeSucursal>;
  desenlace: Desenlace;
  estable: boolean;
}

// ── Comparar valores ─────────────────────────────────────────────────────────────────────────

const vacio = (v: string | null | undefined): boolean => v == null || String(v).trim() === '';
/** El proveedor de la ficha y el motivo del historial son texto; lo demás, número (como `mismo()` del armador). */
const esTexto = (c: Pick<CasillaDelTestigo, 'kepler_table' | 'field'>): boolean =>
  (c.kepler_table === 'kdii' && c.field === 'c8') || (c.kepler_table === 'kdpv_bitacora_precios' && c.field === 'c9');

/** El mismo valor: número contra número («2.5» = «2.50»), texto sin espacios de orilla; dos vacíos son iguales. */
export function mismoValor(c: Pick<CasillaDelTestigo, 'kepler_table' | 'field'>, a: string | null | undefined, b: string | null | undefined): boolean {
  if (vacio(a) || vacio(b)) return vacio(a) && vacio(b);
  if (esTexto(c)) return String(a).trim() === String(b).trim();
  const x = Number(a), y = Number(b);
  return Number.isFinite(x) && Number.isFinite(y) ? x === y : String(a).trim() === String(b).trim();
}

const alCentavo = (v: string | null | undefined): string | null => {
  if (vacio(v) || !Number.isFinite(Number(v))) return null;
  return redondearDecimal(String(v), 2);
};

/** No cuentan para el veredicto: la regla vive en el contrato, la misma que usa la pantalla. */
export const noCuentaParaElVeredicto = (c: Pick<CasillaDelTestigo, 'kepler_table' | 'field'>): boolean =>
  noCuentaContraKepler(c.kepler_table, c.field);

// ── Lo que hay hoy en Kepler, casilla por casilla ────────────────────────────────────────────

export interface Vivo { visto: boolean; valor: string | null }
export const NO_SE_VE: Vivo = { visto: false, valor: null };

const CAMPO_DE_FICHA: Record<string, (f: EstadoDePrecioEnServidor['ficha']) => string | null> = {
  c8: (f) => f.proveedor,
  c77: (f) => f.costos[0], c78: (f) => f.costos[1], c79: (f) => f.costos[2],
  c87: (f) => f.markups[0], c88: (f) => f.markups[1], c89: (f) => f.markups[2],
  c90: (f) => f.precios[0], c91: (f) => f.precios[1], c92: (f) => f.precios[2],
};

export function valorVivo(e: EstadoDePrecioEnServidor | undefined, c: CasillaDelTestigo, historial: RenglonDeHistorial[]): Vivo {
  if (!e) return NO_SE_VE;
  if (c.kepler_table === 'kdii') {
    const leer = CAMPO_DE_FICHA[c.field];
    return leer ? { visto: true, valor: leer(e.ficha) } : NO_SE_VE;
  }
  if (c.kepler_table === 'kdpv_prov_prod') {
    const r = e.lista.find((x) => x.proveedor === c.row_key);
    if (!r) return NO_SE_VE;
    switch (c.field) {
      case 'c4': return { visto: true, valor: r.costo };
      case 'c5': return { visto: true, valor: r.descuentos[0] };
      case 'c6': return { visto: true, valor: r.descuentos[1] };
      case 'c8': return { visto: true, valor: r.totales[0] };
      case 'c9': return { visto: true, valor: r.totales[1] };
      case 'c10': return { visto: true, valor: r.totales[2] };
      default: return NO_SE_VE; // c7, el tercer descuento: el lector no lo trae
    }
  }
  if (c.kepler_table === 'kdpv_prod_util') {
    const t = e.tramos.find((x) => `${x.unidad}|${x.nivel}` === c.row_key);
    if (!t) return NO_SE_VE;
    if (c.field === 'c6') return { visto: true, valor: t.markup };
    if (c.field === 'c7') return { visto: true, valor: t.precio };
    return NO_SE_VE;
  }
  // El historial: el renglón que dejó el precio que hoy tiene la ficha en esa unidad.
  const p = e.ficha.unidades.findIndex((u) => u != null && u === c.row_key);
  const precioHoy = p < 0 ? null : alCentavo(e.ficha.precios[p]);
  if (precioHoy == null) return NO_SE_VE;
  const candidatos = historial
    .filter((h) => h.s === e.servidor && h.unidad === c.row_key && alCentavo(h.c7) === precioHoy)
    // Desempate fijo: dos corridas eligen el mismo renglón aunque compartan hora.
    .sort((a, b) => a.en.localeCompare(b.en) || String(a.c7).localeCompare(String(b.c7)) || String(a.c6).localeCompare(String(b.c6)));
  const h = candidatos[candidatos.length - 1];
  if (!h) return NO_SE_VE;
  const valor = c.field === 'c6' ? h.c6 : c.field === 'c7' ? h.c7 : c.field === 'c8' ? h.c8 : c.field === 'c9' ? h.c9 : undefined;
  return valor === undefined ? NO_SE_VE : { visto: true, valor };
}

// ── Qué identifica la captura ────────────────────────────────────────────────────────────────

const ENTRADA: Record<ProductPriceChangeKind, (c: CasillaDelTestigo) => boolean> = {
  supplier_cost: (c) => c.kepler_table === 'kdpv_prov_prod' && ['c4', 'c5', 'c6'].includes(c.field),
  branch_cost: (c) => c.kepler_table === 'kdpv_prov_prod' && ['c4', 'c5', 'c6'].includes(c.field),
  markup: (c) => c.kepler_table === 'kdii' && ['c87', 'c88', 'c89'].includes(c.field),
  price: (c) => c.kepler_table === 'kdii' && ['c87', 'c88', 'c89', 'c90', 'c91', 'c92'].includes(c.field),
  // `[CPK.1.7.4]` Lo que se teclea de cada nivel. La escala completa se compara en `testigo-de-volumen.ts`.
  volume: (c) => c.kepler_table === 'kdpv_prod_util' && ['c4', 'c5', 'c6'].includes(c.field),
  // `[CPK.1.8.4]` Lo de las dos pantallas: los markups de la ficha y lo de cada nivel. El veredicto, en `testigo-de-ficha-unica.ts`.
  price_sheet: (c) => (c.kepler_table === 'kdii' && ['c87', 'c88', 'c89'].includes(c.field)) || (c.kepler_table === 'kdpv_prod_util' && ['c4', 'c5', 'c6'].includes(c.field)),
};
/** Si lo que se teclea no dejó casillas (sólo cambia el tercer descuento), los totales del renglón lo identifican. */
const RESPALDO: Record<ProductPriceChangeKind, (c: CasillaDelTestigo) => boolean> = {
  supplier_cost: (c) => c.kepler_table === 'kdpv_prov_prod' && ['c8', 'c9', 'c10'].includes(c.field),
  branch_cost: (c) => c.kepler_table === 'kdpv_prov_prod' && ['c8', 'c9', 'c10'].includes(c.field),
  markup: () => false,
  price: () => false,
  volume: () => false,
  // El markup queda igual y la ficha se guarda para poner al día su precio.
  price_sheet: (c) => c.kepler_table === 'kdii' && ['c77', 'c78', 'c79', 'c90', 'c91', 'c92'].includes(c.field),
};

/** Las casillas de una sucursal que dicen si se capturó. Vacío = no hay cómo saberlo (la sucursal queda sin ver). */
export function casillasQueIdentifican(kind: ProductPriceChangeKind, cs: CasillaDelTestigo[]): CasillaDelTestigo[] {
  const propias = cs.filter(ENTRADA[kind]);
  return propias.length ? propias : cs.filter(RESPALDO[kind]);
}

// ── El veredicto ─────────────────────────────────────────────────────────────────────────────

const fecha = (v: Date | string | null | undefined): Date | null => (v == null ? null : new Date(v));

function lugares(servidores: string[], total: number): string {
  if (total === 1 && servidores.length === 1) return `en ${warehouseName(servidores[0])}`;
  if (servidores.length === total) return `en las ${total} sucursales`;
  return `en ${servidores.map((s) => warehouseName(s)).join(', ')}`;
}

export function compararConKepler(a: {
  kind: ProductPriceChangeKind;
  casillas: CasillaDelTestigo[];
  estados: EstadoDePrecioEnServidor[];
  historial: RenglonDeHistorial[];
  /** La última ingesta de cada tabla que el plan toca (`kepler_ods._sync_status.last_push_at`). */
  ingestaAl: (Date | string | null)[];
  ahora: Date;
  espera?: number;
}): ResultadoDelTestigo {
  const espera = a.espera ?? ESPERA_MS;
  const porServidor = new Map<string, CasillaDelTestigo[]>();
  for (const c of a.casillas) porServidor.set(c.server, [...(porServidor.get(c.server) ?? []), c]);
  const servidores = [...porServidor.keys()].sort();
  const estadoDe = new Map(a.estados.map((e) => [e.servidor, e]));

  // 1 · Lo que se ve hoy y cómo queda cada sucursal.
  const vivos = new Map<string, Vivo>();
  for (const c of a.casillas) vivos.set(c.id, valorVivo(estadoDe.get(c.server), c, a.historial));
  const sucursales: Record<string, EstadoDeSucursal> = {};
  for (const s of servidores) {
    const ids = casillasQueIdentifican(a.kind, porServidor.get(s) ?? []);
    const v = ids.map((c) => ({ c, vivo: vivos.get(c.id) as Vivo }));
    if (!v.length || v.some((x) => !x.vivo.visto)) sucursales[s] = 'sin_ver';
    else if (v.every((x) => mismoValor(x.c, x.vivo.valor, x.c.planned_value))) sucursales[s] = 'capturada';
    else if (v.some((x) => !mismoValor(x.c, x.vivo.valor, x.c.old_value))) sucursales[s] = 'otra';
    else sucursales[s] = 'sin_tocar';
  }
  const capturadas = servidores.filter((s) => sucursales[s] === 'capturada');
  const otras = servidores.filter((s) => sucursales[s] === 'otra');
  const enCurso = capturadas.length > 0 || otras.length > 0;

  // 2 · Lo observado: sólo si algo ya se movió, y de las sucursales que no siguen intactas.
  const observaciones: Observacion[] = a.casillas.map((c) => {
    const vivo = vivos.get(c.id) as Vivo;
    const mirar = enCurso && sucursales[c.server] !== 'sin_tocar';
    const result: ResultadoDeCasilla = !mirar ? 'pending' : !vivo.visto ? 'not_seen' : mismoValor(c, vivo.valor, c.planned_value) ? 'equal' : 'different';
    const observed_value = mirar && vivo.visto && !vacio(vivo.valor) ? String(vivo.valor).trim() : null;
    const cambia = result !== c.result || !mismoValor(c, observed_value, c.observed_value);
    return { id: c.id, observed_value, result, cambia };
  });

  return cerrar({ ...a, espera, observaciones, sucursales, enCurso });
}

/** Cuándo cambió por última vez lo observado. `null` = todavía no se ha visto nada. */
export function ultimoCambioVisto(casillas: CasillaDelTestigo[], observaciones: Observacion[], ahora: Date): Date | null {
  const porId = new Map(casillas.map((c) => [c.id, c]));
  let ultimo: Date | null = null;
  for (const o of observaciones) {
    const t = o.result === 'pending' ? null : o.cambia ? ahora : fecha(porId.get(o.id)?.observed_at);
    if (t && (!ultimo || t > ultimo)) ultimo = t;
  }
  return ultimo;
}

/** El desenlace, igual para todos los tipos: con cada sucursal ya clasificada, si se cierra, se vence o se espera. */
export function cerrar(a: {
  kind: ProductPriceChangeKind; casillas: CasillaDelTestigo[]; ingestaAl: (Date | string | null)[]; ahora: Date; espera: number;
  observaciones: Observacion[]; sucursales: Record<string, EstadoDeSucursal>; enCurso: boolean;
}): ResultadoDelTestigo {
  const { espera, observaciones, sucursales, enCurso } = a;
  const servidores = Object.keys(sucursales).sort();
  const porServidor = new Map(servidores.map((s) => [s, a.casillas.filter((c) => c.server === s)]));
  const capturadas = servidores.filter((s) => sucursales[s] === 'capturada');
  const otras = servidores.filter((s) => sucursales[s] === 'otra');

  // 3 · ¿Se asentó? Nada cambió en `espera` y la ingesta pasó después del último cambio visto.
  const porId = new Map(a.casillas.map((c) => [c.id, c]));
  const ultimo = ultimoCambioVisto(a.casillas, observaciones, a.ahora);
  const estable = !!ultimo && a.ahora.getTime() - ultimo.getTime() >= espera
    && a.ingestaAl.length > 0 && a.ingestaAl.every((t) => t != null && (fecha(t) as Date) > (ultimo as Date));

  // 4 · El desenlace.
  let desenlace: Desenlace;
  if (!enCurso) {
    desenlace = { tipo: 'nada' };
  } else if (otras.length && estable && !servidores.some((s) => sucursales[s] === 'a_medias')) {
    desenlace = { tipo: 'vencido', otras, motivo: `En Kepler quedó otro valor ${lugares(otras, servidores.length)}: lo aprobado ya no corresponde` };
  } else if (capturadas.length === servidores.length) {
    const cuentan = observaciones.filter((o) => !noCuentaParaElVeredicto(porId.get(o.id) as CasillaDelTestigo));
    const distintas = cuentan.filter((o) => o.result === 'different').length;
    const sinVer = cuentan.filter((o) => o.result === 'not_seen').length;
    let desde: Date | null = null;
    for (const s of capturadas) {
      for (const c of casillasQueIdentifican(a.kind, porServidor.get(s) ?? [])) {
        const o = observaciones.find((x) => x.id === c.id) as Observacion;
        const t = o.cambia ? a.ahora : fecha(c.observed_at) ?? a.ahora;
        if (!desde || t < desde) desde = t;
      }
    }
    const donde = lugares(servidores, servidores.length);
    if (distintas === 0 && sinVer === 0) {
      desenlace = { tipo: 'capturado', match: 'match', distintas, sinVer, vistoDesde: desde ?? a.ahora, motivo: `Visto en Kepler ${donde}: igual a lo aprobado` };
    } else if (estable) {
      desenlace = distintas
        ? { tipo: 'capturado', match: 'mismatch', distintas, sinVer, vistoDesde: desde ?? a.ahora,
          motivo: `Visto en Kepler ${donde}; ${distintas === 1 ? 'una casilla quedó distinta' : `${distintas} casillas quedaron distintas`} de lo aprobado` }
        : { tipo: 'capturado', match: 'partial', distintas, sinVer, vistoDesde: desde ?? a.ahora,
          motivo: `Visto en Kepler ${donde}; ${sinVer === 1 ? 'una casilla no se pudo ver' : `${sinVer} casillas no se pudieron ver`}` };
    } else {
      desenlace = { tipo: 'en_curso', capturadas, faltan: [], otras };
    }
  } else {
    desenlace = { tipo: 'en_curso', capturadas, faltan: servidores.filter((s) => sucursales[s] !== 'capturada'), otras };
  }
  return { observaciones, sucursales, desenlace, estable };
}
