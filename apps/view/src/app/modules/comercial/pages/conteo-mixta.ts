/**
 * ⭐⭐ `[ICR.Z1.4]` **La captura mixta en la pantalla del contador**: «3 cajas + 2 paquetes + 7 piezas»
 * del mismo producto en UNA anotación (contrato del servidor de N2: `partes`, `quantity` = la suma,
 * `capture_kind: 'add'`). Reglas y textos, sin Angular (la pantalla no se monta en una prueba).
 *
 * ── Las cinco preguntas (skill `diseno` §0b) ────────────────────────────────────────────────────
 *  1. **Qué ve y en qué orden:** lo que ya puso («3 cajas +») arriba de la cantidad, la cantidad de la
 *     unidad que sigue, y la cuenta en palabras («3 cajas + 7 piezas = 79 piezas»). «Anotar» dice todo.
 *  2. **Qué no ve:** factores sueltos ni siglas; un número de piezas inventado cuando falta un factor
 *     («falta saber cuántas piezas traen los paquetes»).
 *  3. **Accesibilidad:** un toque («Agregar otra unidad») por unidad extra; la unidad siguiente viene
 *     elegida; quitar una parte es un toque.
 *  4. **Ligas:** el servidor resuelve cada factor VERIFICADO; una parte sin factor deja la captura
 *     «sin equivalencia» y la fija el supervisor.
 *  5. **¿Le toca a esta pantalla?** Sí: es la captura del contador.
 */
import { decimalesDeUnidad } from '@megadulces/contracts';
import { cantidadConUnidad, palabraDeUnidad } from './conteo-niveles';

export interface ParteDeLaMixta {
  unidad: string;
  cantidad: number;
}

/** Mayúsculas y sin espacios; KGS es KG (la misma unidad, como en el servidor). */
export function unidadNormal(u: string | null | undefined): string {
  const s = String(u ?? '').trim().toUpperCase();
  return s === 'KGS' ? 'KG' : s;
}

/** Lo dice la tabla del contrato (`[ICR.UM.1]`), la misma del servidor; sin unidad conocida no se restringe (no se adivina). */
export function admiteDecimales(unidad: string | null | undefined): boolean {
  return !unidadNormal(unidad) || decimalesDeUnidad(unidad) > 0;
}

/**
 * Agrega una parte: si la unidad ya estaba, se SUMA a esa (el servidor rechazaría la repetida); con
 * cantidad vacía o 0 no agrega nada.
 */
export function agregarParte(partes: readonly ParteDeLaMixta[], nueva: { unidad: string | null; cantidad: number | null }): ParteDeLaMixta[] {
  const u = unidadNormal(nueva.unidad);
  const q = Number(nueva.cantidad);
  if (!u || !Number.isFinite(q) || q <= 0) return [...partes];
  const i = partes.findIndex((p) => unidadNormal(p.unidad) === u);
  if (i < 0) return [...partes, { unidad: u, cantidad: q }];
  return partes.map((p, j) => (j === i ? { unidad: u, cantidad: +(p.cantidad + q).toFixed(3) } : p));
}

/** «3 cajas + 2 paquetes + 7 piezas». */
export function textoDePartes(partes: readonly ParteDeLaMixta[]): string {
  return partes.map((p) => cantidadConUnidad(p.cantidad, p.unidad)).join(' + ');
}

/** La unidad que sigue: la primera de los botones que todavía no se usó. */
export function siguienteUnidad(botones: readonly { unit: string }[], partes: readonly ParteDeLaMixta[]): string | null {
  const usadas = new Set(partes.map((p) => unidadNormal(p.unidad)));
  return botones.find((b) => !usadas.has(unidadNormal(b.unit)))?.unit ?? null;
}

/**
 * La cuenta en palabras: «3 cajas + 7 piezas = 79 piezas». Si a alguna parte le falta su factor (en lo
 * que sabe la pantalla), no se inventa el total: «… (falta saber cuántas piezas traen los paquetes)».
 * El total definitivo lo decide el servidor con el factor VERIFICADO.
 */
export function cuentaDeLaMixta(
  partes: readonly ParteDeLaMixta[],
  unidades: readonly { unit: string; factor: number | null; es_nativa?: boolean }[],
): { texto: string; total: number | null; faltan: string[]; nativa: string | null } {
  const nativa = unidades.find((u) => u.es_nativa)?.unit ?? null;
  const factorDe = (u: string): number | null => {
    if (nativa && unidadNormal(u) === unidadNormal(nativa)) return 1;
    const f = unidades.find((x) => unidadNormal(x.unit) === unidadNormal(u))?.factor;
    return f != null && f > 1 ? f : null;
  };
  const faltan = partes.filter((p) => factorDe(p.unidad) == null).map((p) => p.unidad);
  const base = textoDePartes(partes);
  if (faltan.length || !nativa) {
    const cuales = faltan.map((u) => `cada ${palabraDeUnidad(u, 1)}`).join(' y ');
    return { texto: faltan.length ? `${base} (falta saber cuánto trae ${cuales})` : base, total: null, faltan, nativa };
  }
  const total = +partes.reduce((s, p) => s + p.cantidad * (factorDe(p.unidad) as number), 0).toFixed(3);
  return { texto: `${base} = ${cantidadConUnidad(total, nativa)}`, total, faltan, nativa };
}

/** Lo que se manda: las partes, la suma de lo tecleado y siempre `add`. */
export function cuerpoDeLaMixta(partes: readonly ParteDeLaMixta[]): { partes: ParteDeLaMixta[]; quantity: number; capture_kind: 'add' } {
  return { partes: partes.map((p) => ({ unidad: p.unidad, cantidad: p.cantidad })), quantity: +partes.reduce((s, p) => s + p.cantidad, 0).toFixed(3), capture_kind: 'add' };
}
