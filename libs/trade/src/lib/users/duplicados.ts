/**
 * `[AU.42]` «La misma persona con más de una cuenta» — la regla, pura y probada.
 *
 * Nace del barrido de prod del 2026-12-03 (sólo lectura): 710 cuentas vigentes, y 76 personas con 2+
 * cuentas por nombre (171 cuentas). De esas 76: en 58 entró a la Suite UNA sola cuenta (esa se queda y las
 * otras se suspenden tras pasarles su reloj); en 6 entraron VARIAS (alguien decide cuál); en 12 ninguna
 * (no se tocan: quien sólo checa tiene otro plan).
 *
 * El parecido es por NOMBRE, no por un identificador: en la base no hay RFC, CURP ni NSS, y correo o
 * teléfono están en 2 de 1,258 personas. Por eso es una SOSPECHA que una persona confirma, nunca una
 * fusión automática:
 *   · mismo nombre con las palabras en cualquier orden, o
 *   · uno contenido en el otro («Jorge Ruiz» ⊂ «Jorge Ruiz Saldaña»),
 *   · con al menos DOS palabras (un nombre de pila solo juntaría a medio padrón).
 */

export interface CuentaParaAgrupar {
  id: string;
  nombre: string | null;
  last_login_at: string | null;
}

export type TipoDeGrupo = 'una_entro' | 'varias_entraron' | 'ninguna_entro';

export interface GrupoDeCuentas<T extends CuentaParaAgrupar> {
  /** El nombre más largo del grupo: el más completo. */
  nombre: string;
  /** `orden` = mismas palabras en otro orden · `contenido` = un nombre dentro del otro. */
  motivo: 'orden' | 'contenido';
  tipo: TipoDeGrupo;
  /** La cuenta que se queda si sólo una entró a la Suite; null si hay que decidir o no se toca. */
  sugerida: string | null;
  cuentas: T[];
}

const NEXOS = new Set(['de', 'del', 'la', 'las', 'los', 'y']);

/** Sin acentos, minúsculas, sólo letras y números, espacios simples. */
export function normalizarNombre(s: string | null | undefined): string {
  return String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Las palabras que cuentan para comparar: sin nexos («de», «la», «y»…). */
export function palabrasDe(nombre: string | null | undefined): string[] {
  return normalizarNombre(nombre).split(' ').filter((t) => t && !NEXOS.has(t));
}

/** ¿Son la misma persona por nombre? Devuelve el motivo o null. */
export function mismoNombre(a: string[], b: string[]): 'orden' | 'contenido' | null {
  if (a.length < 2 || b.length < 2) return null;
  const ka = [...a].sort().join(' ');
  const kb = [...b].sort().join(' ');
  if (ka === kb) return 'orden';
  const [corto, largo] = a.length <= b.length ? [a, new Set(b)] : [b, new Set(a)];
  return corto.every((t) => largo.has(t)) ? 'contenido' : null;
}

/** Agrupa (unión transitiva) y deja sólo los grupos de 2+ cuentas, ordenados: primero lo que pide decisión. */
export function agruparDuplicados<T extends CuentaParaAgrupar>(cuentas: readonly T[]): GrupoDeCuentas<T>[] {
  const items = cuentas.map((c) => ({ c, p: palabrasDe(c.nombre) })).filter((x) => x.p.length >= 2);
  const padre = items.map((_, i) => i);
  const raiz = (i: number): number => (padre[i] === i ? i : (padre[i] = raiz(padre[i])));
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      if (!mismoNombre(items[i].p, items[j].p)) continue;
      const ri = raiz(i);
      const rj = raiz(j);
      if (ri !== rj) padre[ri] = rj;
    }
  }
  const grupos = new Map<number, Array<{ c: T; clave: string }>>();
  for (let i = 0; i < items.length; i++) {
    const r = raiz(i);
    if (!grupos.has(r)) grupos.set(r, []);
    grupos.get(r)!.push({ c: items[i].c, clave: [...items[i].p].sort().join(' ') });
  }
  const ORDEN: Record<TipoDeGrupo, number> = { varias_entraron: 0, una_entro: 1, ninguna_entro: 2 };
  const out: GrupoDeCuentas<T>[] = [];
  for (const g of grupos.values()) {
    if (g.length < 2) continue;
    const cs = g.map((x) => x.c);
    const entraron = cs.filter((c) => !!c.last_login_at);
    const tipo: TipoDeGrupo = entraron.length === 1 ? 'una_entro' : entraron.length > 1 ? 'varias_entraron' : 'ninguna_entro';
    const nombre = cs.map((c) => String(c.nombre ?? '').trim()).sort((a, b) => b.length - a.length)[0];
    // Si todas tienen las mismas palabras es «otro orden»; si no, un nombre está contenido en otro (sospecha más débil).
    const motivo = new Set(g.map((x) => x.clave)).size === 1 ? 'orden' : 'contenido';
    out.push({ nombre, motivo, tipo, sugerida: tipo === 'una_entro' ? entraron[0].id : null, cuentas: cs });
  }
  return out.sort((a, b) => ORDEN[a.tipo] - ORDEN[b.tipo] || normalizarNombre(a.nombre).localeCompare(normalizarNombre(b.nombre)));
}
