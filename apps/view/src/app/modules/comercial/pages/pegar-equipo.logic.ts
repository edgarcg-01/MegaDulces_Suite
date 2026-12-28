/**
 * ⭐ `[ICR.8E.11]` **Asignar al equipo pegando la lista.** En 8 Esquinas la lista llegó en Excel, cambió varias veces y se
 * capturó persona por persona; a medio conteo se supo quién no tenía cuenta.
 *
 * ⛔ La identidad no se adivina: sólo entra sola la cuenta con el MISMO usuario o el MISMO nombre completo (en cualquier
 * orden, sin acentos), y si hay una sola. Lo parecido se propone y lo elige la persona; lo demás se dice «sin cuenta».
 */
export interface CuentaParaPegar {
  id: string;
  username: string;
  nombre: string | null;
  role_name: string;
  warehouse_code?: string | null;
  folio_vivo?: string | null;
}

export type EstadoDelRenglon = 'encontrada' | 'por_confirmar' | 'sin_cuenta';

export interface RenglonPegado {
  /** Lo que venía escrito (el nombre, sin las otras columnas). */
  texto: string;
  estado: EstadoDelRenglon;
  /** La única (encontrada), las parecidas (por confirmar) o ninguna. */
  cuentas: CuentaParaPegar[];
}

export interface ListaPegada {
  renglones: RenglonPegado[];
  /** Renglones con texto en los que no se leyó ningún nombre (el título, los encabezados). */
  sinNombre: number;
}

/** Cuántas parecidas se proponen: más que eso ya no es elegir, es buscar. */
const TOPE_DE_PARECIDAS = 3;
const PARTICULAS = new Set(['de', 'del', 'la', 'las', 'los', 'y']);
const ABREVIADOS: Record<string, string> = { ma: 'maria', gpe: 'guadalupe', fco: 'francisco', fca: 'francisca', jse: 'jose' };
/** Encabezados y papeles de la hoja: no son el nombre de nadie. */
const DE_LA_HOJA = new Set(['equipo', 'nombre', 'nombres', 'suc', 'sucursal', 'asistencia', 'puesto', 'lider', 'capturista', 'capturistas', 'supervisor', 'contador']);

const sinAcentos = (t: string): string => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** «ana.robles» y «Ana_Robles» son el mismo usuario. ⛔ «Ana Robles», con espacio, es un nombre: puede ser otra Ana Robles. */
const comoUsuario = (t: string): string => sinAcentos(t).trim().replace(/[._-]+/g, '_');

/** Las palabras que identifican a una persona, ordenadas y sin repetir. */
export function palabrasDelNombre(nombre: string | null | undefined): string[] {
  const palabras = sinAcentos(String(nombre ?? '')).replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean);
  return [...new Set(palabras.map((p) => ABREVIADOS[p] ?? p).filter((p) => p.length > 1 && !PARTICULAS.has(p)))].sort();
}

/** El nombre dentro de un renglón: de varias columnas, la que trae más palabras; de una sola, sin la viñeta ni el número. */
export function nombreDelRenglon(renglon: string, usuarios: ReadonlySet<string>): string | null {
  const celdas = renglon.split(/\t|;|\|/).map((c) => c.replace(/^\s*(?:[-*•·]|\d+\s*[.):-]?)\s+/, '').trim()).filter(Boolean);
  const usuario = celdas.find((c) => usuarios.has(comoUsuario(c)));
  if (usuario) return usuario;
  const nombres = celdas
    .filter((c) => !/\d/.test(c))
    .map((c) => ({ c, n: palabrasDelNombre(c).filter((p) => !DE_LA_HOJA.has(p)).length }))
    .filter((x) => x.n >= 2)
    .sort((a, b) => b.n - a.n);
  return nombres[0]?.c ?? null;
}

export function leerListaPegada(texto: string, cuentas: readonly CuentaParaPegar[]): ListaPegada {
  const porUsuario = new Map(cuentas.map((c) => [comoUsuario(c.username), c]));
  const usuarios = new Set(porUsuario.keys());
  const conPalabras = cuentas.map((cuenta) => ({ cuenta, palabras: palabrasDelNombre(cuenta.nombre) }));
  const renglones: RenglonPegado[] = [];
  let sinNombre = 0;
  for (const linea of texto.split(/\r?\n/)) {
    if (!linea.trim()) continue;
    const nombre = nombreDelRenglon(linea, usuarios);
    if (!nombre) { sinNombre++; continue; }
    const directa = porUsuario.get(comoUsuario(nombre));
    if (directa) { renglones.push({ texto: nombre, estado: 'encontrada', cuentas: [directa] }); continue; }
    const suyas = palabrasDelNombre(nombre);
    const llave = suyas.join(' ');
    const iguales = conPalabras.filter((x) => x.palabras.join(' ') === llave).map((x) => x.cuenta);
    if (iguales.length === 1) { renglones.push({ texto: nombre, estado: 'encontrada', cuentas: iguales }); continue; }
    // Dos cuentas con el mismo nombre se eligen; si no hay ninguna igual, las que comparten al menos dos palabras.
    const parecidas = iguales.length ? iguales : conPalabras
      .map((x) => ({ cuenta: x.cuenta, n: x.palabras.filter((p) => suyas.includes(p)).length, sobran: x.palabras.length }))
      .filter((x) => x.n >= 2)
      .sort((a, b) => b.n - a.n || a.sobran - b.sobran)
      .slice(0, TOPE_DE_PARECIDAS)
      .map((x) => x.cuenta);
    renglones.push({ texto: nombre, estado: parecidas.length ? 'por_confirmar' : 'sin_cuenta', cuentas: parecidas });
  }
  return { renglones, sinNombre };
}

const n = (cuantos: number, uno: string, varios: string): string => `${cuantos} ${cuantos === 1 ? uno : varios}`;

/** «30 nombres: 27 con cuenta · 2 por confirmar · 1 sin cuenta». */
export function resumenDeLaLista(l: ListaPegada): string {
  const de = (e: EstadoDelRenglon) => l.renglones.filter((r) => r.estado === e).length;
  if (!l.renglones.length) return 'No se leyó ningún nombre. Pega un nombre completo por renglón.';
  const partes = [`${de('encontrada')} con cuenta`];
  if (de('por_confirmar')) partes.push(`${de('por_confirmar')} por confirmar`);
  if (de('sin_cuenta')) partes.push(`${de('sin_cuenta')} sin cuenta`);
  return `${n(l.renglones.length, 'nombre', 'nombres')}: ${partes.join(' · ')}`;
}
