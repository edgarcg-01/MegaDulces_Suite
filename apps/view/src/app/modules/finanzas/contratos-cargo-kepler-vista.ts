import type {
  FormaKepler, FormaUsada, NombresKepler, PlantillaKeplerBody, PlantillaKeplerDeRenglon, PlantillaKeplerGuardada,
} from '@megadulces/contracts';

/**
 * `[PGP.216.1]` Las reglas puras de la sección «Cómo se escribe en Kepler» del detalle de un contrato de cargos del banco:
 * qué plantilla se muestra de cada concepto, cuándo es la misma que otra y cómo se dice cada clave por su nombre.
 */

const t = (v: unknown): string => String(v ?? '').trim();

/** Lo que se guarda de una forma (de la historia o la confirmada): en `abono` sólo el documento; si no, las tres claves. */
export function cuerpoDePlantilla(f: FormaKepler | PlantillaKeplerGuardada | PlantillaKeplerBody): PlantillaKeplerBody {
  const abono = f.modo === 'abono';
  return {
    acreedor: t(f.acreedor), sucursal: t(f.sucursal), modo: f.modo,
    concepto: abono ? null : t(f.concepto) || null,
    proyecto: abono ? null : t(f.proyecto) || null,
    departamento: abono ? null : t(f.departamento) || null,
    documento: abono ? t(f.documento) || null : null,
  };
}

/** Las dos dicen lo mismo en Kepler. En `abono` el folio se compara sin los ceros de la izquierda (`10185` = `0010185`). */
export function mismaPlantilla(a: PlantillaKeplerBody | null | undefined, b: PlantillaKeplerBody | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  const x = cuerpoDePlantilla(a);
  const y = cuerpoDePlantilla(b);
  const folio = (v: string | null | undefined) => t(v).replace(/^0+/, '');
  return x.acreedor === y.acreedor && x.sucursal === y.sucursal && x.modo === y.modo
    && (x.modo === 'abono' ? folio(x.documento) === folio(y.documento)
      : x.concepto === y.concepto && x.proyecto === y.proyecto && x.departamento === y.departamento);
}

/** Con qué arranca cada concepto: la confirmada; si no hay, la que propone la historia; si es ambigua o no hay, nada. */
export function plantillaInicial(r: PlantillaKeplerDeRenglon): PlantillaKeplerBody | null {
  if (r.guardada) return cuerpoDePlantilla(r.guardada);
  return r.historia?.propuesta ? cuerpoDePlantilla(r.historia.propuesta) : null;
}

/** La forma de la historia que es la elegida (para decir «N de M cargos» y su último gasto), si alguna lo es. */
export function formaDeLaHistoria(r: PlantillaKeplerDeRenglon, elegida: PlantillaKeplerBody | null): FormaUsada | null {
  if (!elegida) return null;
  return r.historia?.formas.find((f) => mismaPlantilla(cuerpoDePlantilla(f.forma), elegida)) ?? null;
}

/** Las formas de la historia que NO son la elegida: las que se pueden escoger en su lugar. */
export function otrasFormas(r: PlantillaKeplerDeRenglon, elegida: PlantillaKeplerBody | null): FormaUsada[] {
  return (r.historia?.formas ?? []).filter((f) => !mismaPlantilla(cuerpoDePlantilla(f.forma), elegida));
}

export type EstadoPlantilla = 'confirmada' | 'cambiada' | 'por_confirmar' | 'falta_elegir';

/** En qué está la plantilla de un concepto, contra lo confirmado. */
export function estadoDePlantilla(r: PlantillaKeplerDeRenglon, elegida: PlantillaKeplerBody | null): EstadoPlantilla {
  if (!elegida) return 'falta_elegir';
  if (!r.guardada) return 'por_confirmar';
  return mismaPlantilla(cuerpoDePlantilla(r.guardada), elegida) ? 'confirmada' : 'cambiada';
}

export const TEXTO_ESTADO_PLANTILLA: Record<EstadoPlantilla, string> = {
  confirmada: 'Confirmada',
  cambiada: 'Cambiada, sin confirmar',
  por_confirmar: 'Por confirmar',
  falta_elegir: 'Sin elegir',
};

/** El nombre de Kepler de una clave en su sucursal; `null` = el catálogo de esa sucursal no la trae. */
export function nombreKepler(nombres: NombresKepler | null | undefined, tipo: keyof NombresKepler, sucursal: string, clave: string | null | undefined): string | null {
  const c = t(clave);
  if (!c || !nombres) return null;
  return t(nombres[tipo][`${t(sucursal)}|${c}`]) || null;
}

/**
 * «3 de 4 cargos que se dejan leer (12 en el último año)»: el «de» son los que llegan a un gasto legible, no todos los
 * del año, y se dice (auditoría 2026-12-09: «3 de 4» se leía como 4 en total).
 */
export function textoVeces(veces: number, legibles: number, cargos: number): string {
  const base = `${veces} de ${legibles} ${legibles === 1 ? 'cargo que se deja leer' : 'cargos que se dejan leer'}`;
  return cargos > legibles ? `${base} (${cargos} en el último año)` : base;
}

/** Los campos de una forma, en el orden en que se dicen. */
export type CampoKepler = 'acreedor' | 'modo' | 'documento' | 'concepto' | 'proyecto' | 'departamento' | 'sucursal';
export const CAMPOS_KEPLER: readonly CampoKepler[] = ['acreedor', 'modo', 'documento', 'concepto', 'proyecto', 'departamento', 'sucursal'];

/** Lo que vale un campo para compararlo: una clave del catálogo es la de SU sucursal (la misma clave en otra es otra cosa). */
function valorParaComparar(b: PlantillaKeplerBody, c: CampoKepler): string {
  if (c === 'documento') return t(b.documento).replace(/^0+/, '');
  if (c === 'sucursal' || c === 'modo') return t(b[c]);
  const clave = t(b[c]);
  return clave ? `${t(b.sucursal)}|${clave}` : '';
}

/**
 * Qué comparten las formas de la lista (con la elegida, si se pasa) y en qué difieren: lo común se dice una vez y cada
 * forma lleva sólo lo que la distingue (auditoría 2026-12-09: tres formas repetían acreedor, concepto y sucursal, y el
 * proyecto, lo único distinto, quedaba a media línea). Un campo vacío en todas no cuenta. `null` = no hay qué sacar (una
 * sola forma, o nada en común fuera de la forma de captura): cada forma se dice completa.
 */
export function partirFormas(formas: readonly PlantillaKeplerBody[], elegida: PlantillaKeplerBody | null): { comunes: CampoKepler[]; distinguen: CampoKepler[] } | null {
  const todas = [...(elegida ? [elegida] : []), ...formas].map(cuerpoDePlantilla);
  if (todas.length < 2) return null;
  const comunes: CampoKepler[] = [];
  const distinguen: CampoKepler[] = [];
  for (const c of CAMPOS_KEPLER) {
    const vs = todas.map((b) => valorParaComparar(b, c));
    if (vs.every((v) => !v)) continue;
    (vs.every((v) => v === vs[0]) ? comunes : distinguen).push(c);
  }
  return distinguen.length && comunes.some((c) => c !== 'modo') ? { comunes, distinguen } : null;
}

/** ¿La forma elegida es la más usada? Si no, la pantalla lo dice: Tesorería no confirma una minoritaria creyendo lo contrario. */
export function esLaMasUsada(r: PlantillaKeplerDeRenglon, usada: FormaUsada | null): boolean {
  const primera = r.historia?.formas[0];
  return !!usada && !!primera && mismaPlantilla(cuerpoDePlantilla(primera.forma), cuerpoDePlantilla(usada.forma));
}
