/**
 * Fase RH · `[RH.1.11]` — el MOTOR que decide quién es la persona detrás de un código de reloj, como lógica pura.
 *
 * Nació en la carga única (`database/scripts/rh/carga-personas-mega-talento.js`, `[RH.1.4]`/`[RH.1.4b]`). Después del
 * corte ya no hay carga: las personas nuevas las liga RH desde `/rh/relojes` (`[RH.1.12]`), y la bandeja propone
 * candidatos con ESTAS mismas reglas. Vive aquí (no sólo en el guion) por ADR-056: lo que se construye encima no debe
 * reimplementar la decisión.
 *
 * ⚠️ El guion sigue con su copia en JavaScript a propósito: corre dentro del pod de prod, cuya imagen no trae `libs/`
 * ni TypeScript. `personas.spec.ts` exige que las dos copias decidan IGUAL sobre el mismo corpus; si una cambia y la
 * otra no, la prueba se pone roja.
 */

import { nombrePropio } from '@megadulces/contracts/personas/nombre-propio';

/** Palabras mínimas de un nombre para unir fichas o ligarlo a una cuenta: menos es un apodo. */
export const PALABRAS_MINIMAS = 3;

/** Nombre comparable: mayúsculas, sin acentos ni signos, espacios colapsados. */
export function normalizarNombre(v: unknown): string {
  return String(v ?? '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toUpperCase().replace(/[.,_-]/g, ' ').replace(/\s+/g, ' ').trim();
}

export const palabras = (normal: string): number => (normal ? normal.split(' ').length : 0);

/** La sección de RH como la guarda Mega Talento (MAYÚSCULAS, sin espacios de sobra); null si no hay. */
export function seccionDe(departamento: unknown): string | null {
  const s = String(departamento ?? '').replace(/\s+/g, ' ').trim().toUpperCase();
  return s || null;
}

export type DecisionPersona =
  | { accion: 'reusar'; userId: string }
  | { accion: 'por_decidir'; motivo: string }
  | { accion: 'ligar_cuenta'; userId: string }
  | { accion: 'crear'; aviso?: string };

/**
 * La decisión por persona. `ligadas` = personas que YA tienen los enrolamientos de alguno de sus códigos;
 * `cuentas` = cuentas de la Suite con el mismo nombre normalizado (ya filtradas por almacén compatible).
 */
export function decidir(a: { ligadas: string[]; cuentas: string[]; palabras: number }): DecisionPersona {
  if (a.ligadas.length === 1) return { accion: 'reusar', userId: a.ligadas[0] };
  if (a.ligadas.length > 1) return { accion: 'por_decidir', motivo: 'sus_codigos_estan_ligados_a_dos_personas' };
  if (a.cuentas.length === 1 && a.palabras >= PALABRAS_MINIMAS) return { accion: 'ligar_cuenta', userId: a.cuentas[0] };
  if (a.cuentas.length > 1) return { accion: 'crear', aviso: 'varias_cuentas_de_la_suite_con_el_mismo_nombre' };
  if (a.cuentas.length === 1) return { accion: 'crear', aviso: 'nombre_corto_coincide_con_una_cuenta' };
  return { accion: 'crear' };
}

// ── `[RH.1.12]` Los candidatos de la bandeja ─────────────────────────────────────────────────────────────────────

/** Una cuenta de la Suite que podría ser la persona. */
export interface CuentaPersona {
  id: string;
  nombre: string | null;
  warehouse_code: string | null;
  status: string | null;
}

export type MotivoCandidato = 'mismo_codigo' | 'mismo_nombre' | 'nombre_parecido';

export interface CandidatoPersona {
  user_id: string;
  nombre: string;
  status: string | null;
  motivo: MotivoCandidato;
  /** El que el motor elegiría solo (lo mismo que haría la carga). RH confirma igual: nunca se liga automático. */
  sugerido: boolean;
}

const RANGO: Record<MotivoCandidato, number> = { mismo_codigo: 0, mismo_nombre: 1, nombre_parecido: 2 };

/**
 * Quién podría ser la persona de un código sin ligar, en orden:
 *   1. `mismo_codigo` — su mismo código ya está ligado en otro reloj de la plaza (la carga lo «reusaría»);
 *   2. `mismo_nombre` — una cuenta con el mismo nombre normalizado de 3+ palabras, de un almacén compatible;
 *   3. `nombre_parecido` — una cuenta cuyo nombre contiene todas las palabras del nombre del reloj (2+ palabras).
 * El `sugerido` sale de `decidir()`, la misma regla de la carga. Con dos personas ligadas al mismo código no hay
 * sugerido: es el caso que la carga deja «por decidir».
 */
export function candidatosPara(a: {
  nombreReloj: string | null;
  almacen: string | null;
  ligadosMismoCodigo: string[];
  cuentas: CuentaPersona[];
  max?: number;
}): CandidatoPersona[] {
  const max = a.max ?? 5;
  const porId = new Map(a.cuentas.map((c) => [c.id, c]));
  const normal = normalizarNombre(a.nombreReloj);
  const n = palabras(normal);
  const compatible = (c: CuentaPersona) => !c.warehouse_code || !a.almacen || c.warehouse_code === a.almacen;
  const salida = new Map<string, CandidatoPersona>();
  const agregar = (c: CuentaPersona | undefined, motivo: MotivoCandidato) => {
    if (!c) return;
    const previo = salida.get(c.id);
    if (previo && RANGO[previo.motivo] <= RANGO[motivo]) return;
    salida.set(c.id, { user_id: c.id, nombre: c.nombre ?? '(sin nombre)', status: c.status, motivo, sugerido: false });
  };

  const ligados = [...new Set(a.ligadosMismoCodigo)];
  for (const id of ligados) agregar(porId.get(id), 'mismo_codigo');
  const mismos = n >= PALABRAS_MINIMAS ? a.cuentas.filter((c) => compatible(c) && normalizarNombre(c.nombre) === normal) : [];
  for (const c of mismos) agregar(c, 'mismo_nombre');
  if (n >= 2) {
    const mias = normal.split(' ');
    for (const c of a.cuentas) {
      if (!compatible(c)) continue;
      const suyas = new Set(normalizarNombre(c.nombre).split(' '));
      if (mias.every((p) => suyas.has(p))) agregar(c, 'nombre_parecido');
    }
  }

  const d = decidir({ ligadas: ligados, cuentas: mismos.map((c) => c.id), palabras: n });
  const elegido = d.accion === 'reusar' || d.accion === 'ligar_cuenta' ? d.userId : null;
  const lista = [...salida.values()]
    .map((c) => ({ ...c, sugerido: c.user_id === elegido }))
    .sort((x, y) => RANGO[x.motivo] - RANGO[y.motivo] || x.nombre.localeCompare(y.nombre, 'es'));
  return lista.slice(0, max);
}

/** `[RH.1.12]` Lo que RH tiene que escribir para dar de alta a alguien: nombre de 2+ palabras y su sección. */
export function validarAlta(b: { nombre?: unknown; seccion?: unknown }): { nombre: string; seccion: string } | { error: string } {
  const n = validarNombre(b?.nombre);
  if ('error' in n) return n;
  const nombre = n.nombre;
  const seccion = seccionDe(b?.seccion);
  if (!seccion) return { error: 'Elige la sección del reporte de RH (sin ella no puede entrar al cierre semanal).' };
  if (seccion.length > 80) return { error: 'La sección es demasiado larga.' };
  return { nombre, seccion };
}

/**
 * `[AU.46]` El nombre completo de un alta, con las MISMAS reglas que `validarAlta` (2+ palabras, ≤120, nombre propio).
 * Aparte porque el alta a mano desde la sucursal todavía no tiene plaza ni, por lo tanto, sección.
 */
export function validarNombre(v: unknown): { nombre: string } | { error: string } {
  const nombre = String(v ?? '').replace(/\s+/g, ' ').trim();
  if (palabras(normalizarNombre(nombre)) < 2) return { error: 'Escribe el nombre completo (nombre y apellido).' };
  if (nombre.length > 120) return { error: 'El nombre es demasiado largo.' };
  // `[RH.14.9]` Una sola forma de escribir el nombre (Edgar, 18-nov).
  return { nombre: nombrePropio(nombre) };
}

const NEXOS = new Set(['DE', 'DEL', 'LA', 'LAS', 'LOS', 'Y']);

/**
 * `[AU.51]` La clave para decir «es el mismo nombre»: sin acentos ni nexos, y con las palabras en cualquier orden
 * («Robles Vidal Tomás» = «Tomás Robles Vidal»: el reloj escribe primero los apellidos y la Suite el nombre).
 * Es la regla `orden` de «Por revisar» (`libs/trade/src/lib/users/duplicados.ts`), que `libs/hr` no puede importar.
 * Medido en prod (2026-12-07, sólo lectura): de 34 grupos de cuentas vigentes con las mismas palabras, sólo 12 se
 * escriben idéntico; la comparación exacta dejaba pasar los otros 22.
 */
export function claveDeNombre(v: unknown): string {
  return normalizarNombre(v).split(' ').filter((p) => p && !NEXOS.has(p)).sort().join(' ');
}

/**
 * `[AU.46]` Usuario PROVISIONAL de quien la sucursal da de alta a mano: `suc.<sucursal>.<nombre>.<apellido>`. No entra
 * con él (queda `sin_acceso`, sin contraseña): Administración le pone el definitivo en «Completar usuarios».
 */
export function usernamePreregistro(sucursal: string, nombre: string): string {
  const limpio = (s: string) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const p = normalizarNombre(nombre).split(' ').filter(Boolean);
  return `suc.${limpio(sucursal)}.${limpio(p.slice(0, 2).join(' ')).slice(0, 40)}`;
}

/**
 * `[RH.7.1]` Lo que RH corrige de la ficha de una persona en una plaza: nombre, sección, promotora. Lo que no viene no
 * cambia; lo que viene se valida con las MISMAS reglas del alta (sin sección o sin nombre completo no entra al cierre).
 */
/**
 * `[RH.14.5]` Lo que RH cambia de la PERSONA (no de la plaza): departamento, puesto y sucursal. `null` = quitarlo;
 * `undefined` = no se toca. Sólo valida la forma: que el código exista en su catálogo lo revisa el servicio.
 */
export interface CambiosPersona { departamento_code?: string | null; puesto_code?: string | null; sucursal_code?: string | null }

function codigoDe(v: unknown, campo: string): string | null | { error: string } {
  if (v === null) return null;
  const s = String(v ?? '').trim();
  if (!s) return null;
  if (s.length > 60 || !/^[A-Za-z0-9_.-]+$/.test(s)) return { error: `${campo}: código no válido.` };
  return s;
}

export function validarFicha(b: {
  nombre?: unknown; seccion?: unknown; promotora?: unknown; departamento_code?: unknown; puesto_code?: unknown; sucursal_code?: unknown;
}): ({ nombre?: string; seccion?: string; promotora?: boolean } & CambiosPersona) | { error: string } {
  const out: { nombre?: string; seccion?: string; promotora?: boolean } & CambiosPersona = {};
  for (const [campo, etiqueta] of [['departamento_code', 'Departamento'], ['puesto_code', 'Puesto'], ['sucursal_code', 'Sucursal']] as const) {
    if (b?.[campo] === undefined) continue;
    const c = codigoDe(b[campo], etiqueta);
    if (c !== null && typeof c === 'object') return c;
    out[campo] = c;
  }
  if (out.sucursal_code && !/^[0-9]{2}$/.test(out.sucursal_code)) return { error: 'Sucursal: elige una de la lista.' };
  if (b?.nombre !== undefined) {
    const nombre = String(b.nombre ?? '').replace(/\s+/g, ' ').trim();
    if (palabras(normalizarNombre(nombre)) < 2) return { error: 'Escribe el nombre completo (nombre y apellido).' };
    if (nombre.length > 120) return { error: 'El nombre es demasiado largo.' };
    out.nombre = nombrePropio(nombre);   // `[RH.14.9]` una sola forma de escribirlo
  }
  if (b?.seccion !== undefined) {
    const seccion = seccionDe(b.seccion);
    if (!seccion) return { error: 'Elige la sección del reporte de RH (sin ella no puede entrar al cierre semanal).' };
    if (seccion.length > 80) return { error: 'La sección es demasiado larga.' };
    out.seccion = seccion;
  }
  if (b?.promotora !== undefined) {
    if (typeof b.promotora !== 'boolean') return { error: 'Promotora es sí o no.' };
    out.promotora = b.promotora;
  }
  if (!Object.keys(out).length) return { error: 'No hay nada que cambiar.' };
  return out;
}

/**
 * `[RH.14.4]` ¿El nombre de esta persona es un apodo que RH tiene que confirmar? Lo es si es el MISMO que trae alguno
 * de sus relojes (la carga usó el apodo cuando Mega Talento no tenía el nombre completo) o si tiene menos de 3 palabras.
 * Un nombre de 3 palabras distinto del reloj se da por bueno: no se adivina con más reglas (ver FASE_RH §5.5).
 */
export function nombrePorConfirmar(nombre: unknown, apodosReloj: Array<string | null | undefined>): 'apodo_del_reloj' | 'menos_de_3_palabras' | null {
  const n = normalizarNombre(nombre);
  if (!n) return 'menos_de_3_palabras';
  if (apodosReloj.some((a) => a && normalizarNombre(a) === n)) return 'apodo_del_reloj';
  return palabras(n) < PALABRAS_MINIMAS ? 'menos_de_3_palabras' : null;
}

/** `[RH.14.6]` Días sin checar para proponer la baja (Edgar, D1 del 18-nov). Se puede pedir otro valor, dentro del rango. */
export const DIAS_SIN_CHECAR_BAJA = 31;
export const DIAS_SIN_CHECAR_MIN = 7;
export const DIAS_SIN_CHECAR_MAX = 365;

export function diasParaBaja(v: unknown): number {
  const n = Math.trunc(Number(v));
  if (v === undefined || v === null || v === '' || !Number.isFinite(n)) return DIAS_SIN_CHECAR_BAJA;
  return Math.min(DIAS_SIN_CHECAR_MAX, Math.max(DIAS_SIN_CHECAR_MIN, n));
}

/**
 * `[RH.14.6]` Quién se propone dar de baja: lleva `dias` o más sin checar en la plaza (o nunca checó), y NO tiene una
 * incidencia que justifique la ausencia (vacaciones, incapacidad, permiso…) que toque el tramo desde su última checada
 * hasta hoy. Esa la explica: no se propone, se cuenta aparte. Fechas en 'yyyy-MM-dd' (día de pared de México).
 */
export function clasificarPosiblesBajas<T extends { codigo: string; ultima: string | null }>(
  filas: T[], incidencias: Array<{ codigo: string; desde: string; hasta: string; etiqueta: string }>, o: { dias: number; hoy: string },
): { proponer: Array<T & { diasSinChecar: number | null }>; explicadas: Array<T & { incidencia: { etiqueta: string; desde: string; hasta: string } }> } {
  const limite = restarDias(o.hoy, o.dias);
  const proponer: Array<T & { diasSinChecar: number | null }> = [];
  const explicadas: Array<T & { incidencia: { etiqueta: string; desde: string; hasta: string } }> = [];
  for (const f of filas) {
    const ultimoDia = f.ultima ? f.ultima.slice(0, 10) : null;
    if (ultimoDia && ultimoDia > limite) continue;            // checó dentro de la ventana: sigue trabajando
    const inc = incidencias.find((i) => i.codigo === f.codigo && i.hasta >= (ultimoDia ?? '0000-01-01') && i.desde <= o.hoy);
    if (inc) { explicadas.push({ ...f, incidencia: { etiqueta: inc.etiqueta, desde: inc.desde, hasta: inc.hasta } }); continue; }
    proponer.push({ ...f, diasSinChecar: ultimoDia ? diasEntre(ultimoDia, o.hoy) : null });
  }
  // Primero quien más tiempo lleva sin checar; «nunca checó» al final (no se sabe desde cuándo).
  proponer.sort((a, b) => (b.diasSinChecar ?? -1) - (a.diasSinChecar ?? -1));
  return { proponer, explicadas };
}

const restarDias = (iso: string, n: number): string => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d - n)).toISOString().slice(0, 10);
};
const diasEntre = (desde: string, hasta: string): number =>
  Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000);

/** `[RH.1.12]` Username de una persona dada de alta desde la bandeja: plaza + código, con prefijo propio. */
export function usernameAlta(sitio: string, codigo: string): string {
  const limpio = (s: string) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `rh.${limpio(sitio)}.${limpio(codigo)}`;
}
