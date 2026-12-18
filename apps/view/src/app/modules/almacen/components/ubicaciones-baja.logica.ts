import { LOCATION_MOTIVO_MAX, LOCATION_MOTIVO_MIN, type SetLocationEstadoBody } from '@megadulces/contracts';

/**
 * `[UB.VN.9]` Lo que hay que saber ANTES de confirmar una baja, y lo que se puede deshacer después.
 *
 * Funciones puras, aparte del componente, porque es lo que se puede ejercer sin montar nada y es
 * donde viven las decisiones: cuántas caen, cuántas traen producto, si el texto alcanza, y qué
 * promete el botón de deshacer. La plantilla sólo las muestra.
 */

/** Una ubicación del alcance, con lo único que hace falta para contar. */
export interface UbicacionDelAlcance {
  code: string;
  estado?: string | null;
  productos?: number | null;
  /**
   * `[UB.VN.12]` Por qué está de baja, si lo está. Hace falta para el ALTA: el servidor lo pone en
   * `null` al reactivar y **no hay historial**, así que éste es el último momento en que alguien
   * puede leerlo. Mostrarlo antes de confirmar es lo que evita pisar en silencio lo que vio quien
   * recorrió el piso.
   */
  motivo_estado?: string | null;
}

/** Lo que hay que saber antes de volver a dar de alta. El espejo de `CuentaDeLaBaja`. */
export interface CuentaDelAlta {
  /** Las que de verdad van a cambiar (las que ya estaban activas no cuentan). */
  suben: number;
  /** Las que ya estaban de alta y por eso no se tocan. */
  yaActivas: number;
  /** Los motivos distintos que se van a borrar, sin repetir y sin los vacíos. */
  motivos: string[];
}

export interface CuentaDeLaBaja {
  /** Las que de verdad van a cambiar (las que ya estaban de baja no cuentan). */
  caen: number;
  /** De ésas, cuántas tienen producto asignado. */
  conProducto: number;
  /** Cuántos productos pierden su lugar. */
  productos: number;
  /** Las que ya estaban de baja y por eso no se tocan. */
  yaDeBaja: number;
}

/** `[UB.VN.4]` La cuenta por delante: qué va a pasar, antes de que la persona confirme. */
export function contarLaBaja(ubis: readonly UbicacionDelAlcance[]): CuentaDeLaBaja {
  let caen = 0, conProducto = 0, productos = 0, yaDeBaja = 0;
  for (const u of ubis) {
    if (u.estado === 'baja') { yaDeBaja++; continue; }
    caen++;
    const n = Number(u.productos ?? 0);
    if (n > 0) { conProducto++; productos += n; }
  }
  return { caen, conProducto, productos, yaDeBaja };
}

/**
 * La frase de la cuenta, en palabras. ⛔ Dice lo que se pierde **antes** de confirmar, no después:
 * los productos asignados se quedan sin lugar y **deshacer no los devuelve**.
 */
export function fraseDeLaCuenta(c: CuentaDeLaBaja, donde: string): string {
  if (!c.caen) return `No hay nada que dar de baja en ${donde}: ${c.yaDeBaja === 1 ? 'la única ubicación ya está' : `las ${c.yaDeBaja} ubicaciones ya están`} de baja.`;
  const cuantas = c.caen === 1 ? `1 ubicación de ${donde}` : `${c.caen} ubicaciones de ${donde}`;
  const ya = c.yaDeBaja ? ` (otra${c.yaDeBaja === 1 ? '' : 's'} ${c.yaDeBaja} ya ${c.yaDeBaja === 1 ? 'estaba' : 'estaban'} de baja)` : '';
  if (!c.conProducto) return `Se dan de baja ${cuantas}${ya}. Ninguna tiene producto asignado.`;
  const prods = c.productos === 1 ? '1 producto' : `${c.productos} productos`;
  return `Se dan de baja ${cuantas}${ya}. ${c.conProducto === 1 ? '1 tiene' : `${c.conProducto} tienen`} producto asignado: ${prods} ${c.productos === 1 ? 'se queda' : 'se quedan'} sin lugar, y deshacer NO ${c.productos === 1 ? 'lo' : 'los'} devuelve.`;
}

/**
 * `[UB.VN.12]` La cuenta del ALTA. Espejo de `contarLaBaja`, y junta además los motivos distintos:
 * son lo que el servidor borra al reactivar, y lo único que queda escrito de por qué esa ubicación
 * estaba de baja.
 */
export function contarElAlta(ubis: readonly UbicacionDelAlcance[]): CuentaDelAlta {
  let suben = 0, yaActivas = 0;
  const motivos: string[] = [];
  for (const u of ubis) {
    if (u.estado !== 'baja') { yaActivas++; continue; }
    suben++;
    const m = String(u.motivo_estado ?? '').trim();
    if (m && !motivos.includes(m)) motivos.push(m);
  }
  return { suben, yaActivas, motivos };
}

/**
 * La frase del alta, en palabras. ⛔ Dice las dos cosas que la persona no puede adivinar: que los
 * lugares vuelven **vacíos** (lo que tenían asignado no regresa) y que el motivo escrito **se
 * borra**, porque no hay historial donde buscarlo después.
 */
export function fraseDelAlta(c: CuentaDelAlta, donde: string): string {
  if (!c.suben) {
    return `No hay nada que dar de alta en ${donde}: ${c.yaActivas === 1 ? 'la única ubicación ya está' : `las ${c.yaActivas} ubicaciones ya están`} de alta.`;
  }
  const cuantas = c.suben === 1 ? `1 ubicación de ${donde}` : `${c.suben} ubicaciones de ${donde}`;
  const ya = c.yaActivas ? ` (otra${c.yaActivas === 1 ? '' : 's'} ${c.yaActivas} ya ${c.yaActivas === 1 ? 'estaba' : 'estaban'} de alta)` : '';
  return `Vuelven al mapa ${cuantas}${ya}. ${c.suben === 1 ? 'El lugar vuelve vacío' : 'Los lugares vuelven vacíos'}: lo que tenían asignado no regresa.`;
}

/**
 * Lo que se va a borrar, dicho antes de borrarlo. ⛔ Devuelve `null` cuando no hay ningún motivo
 * escrito: una frase que dice «se borra el motivo» donde no hay motivo afirmaría algo falso.
 */
export function loQueSeBorra(c: CuentaDelAlta): string | null {
  if (!c.motivos.length) return null;
  const uno = c.motivos.length === 1;
  return `Se borra ${uno ? 'la razón escrita' : 'la razón escrita de cada una'} y no queda en ningún lado: ${c.motivos.map((m) => `«${m}»`).join(' · ')}`;
}

/** Por qué todavía no se puede dar de alta, o `null` si ya se puede. */
export function porQueNoSePuedeAlta(c: CuentaDelAlta): string | null {
  if (!c.suben) return 'No hay ninguna ubicación que dar de alta.';
  return null;
}

/** Por qué todavía no se puede confirmar, o `null` si ya se puede. Es lo que apaga el botón. */
export function porQueNoSePuede(c: CuentaDeLaBaja, motivo: string): string | null {
  if (!c.caen) return 'No hay ninguna ubicación que dar de baja.';
  const m = motivo.trim();
  if (!m) return 'Escribe por qué se dan de baja.';
  if (m.length < LOCATION_MOTIVO_MIN) return `El motivo es muy corto: faltan ${LOCATION_MOTIVO_MIN - m.length} caracteres.`;
  if (m.length > LOCATION_MOTIVO_MAX) return `El motivo se pasa por ${m.length - LOCATION_MOTIVO_MAX} caracteres.`;
  return null;
}

/** El alcance de la baja: UNA de las tres formas, nunca mezcladas. */
export type Alcance =
  | { tipo: 'pasillo'; pasillo: string }
  | { tipo: 'rack'; rack: string }
  | { tipo: 'niveles'; binIds: string[]; codes: string[] };

/** Cómo se nombra el alcance en pantalla: la persona lee «el rack TA01», no un id. */
export function nombreDelAlcance(a: Alcance): string {
  if (a.tipo === 'pasillo') return `el pasillo ${a.pasillo}`;
  if (a.tipo === 'rack') return `el rack ${a.rack}`;
  if (a.codes.length === 1) return a.codes[0];
  return `${a.codes.length} ubicaciones`;
}

/** El cuerpo que se manda al servidor. El mismo alcance sirve para la baja y para deshacerla. */
export function cuerpo(warehouseId: string, a: Alcance, estado: 'baja' | 'activa', motivo?: string): SetLocationEstadoBody {
  const base: SetLocationEstadoBody = { warehouse_id: warehouseId, estado };
  if (estado === 'baja') { base.motivo = (motivo ?? '').trim(); base.confirmo = true; }
  if (a.tipo === 'pasillo') base.pasillos = [a.pasillo];
  else if (a.tipo === 'rack') base.racks = [a.rack];
  else base.bin_ids = a.binIds;
  return base;
}

/**
 * Lo que dice el aviso después de la baja. ⛔ El botón se llama **«Volver a darlas de alta»**, no
 * «Deshacer»: deshacer devuelve el LUGAR y no el CONTENIDO, y un rótulo que promete más de lo que
 * hace es el defecto que ya costó una vuelta entera en Padre Hidalgo el 11-dic.
 */
export function avisoDeLaBaja(res: { cambiadas: number; asignaciones_quitadas: number }, donde: string): {
  titulo: string; detalle: string; accion: string | null;
} {
  const titulo = res.cambiadas === 1 ? `1 ubicación de baja` : `${res.cambiadas} ubicaciones de baja`;
  const quitadas = res.asignaciones_quitadas;
  const detalle = quitadas
    ? `${donde}. ${quitadas === 1 ? 'Un producto se quedó' : `${quitadas} productos se quedaron`} sin lugar; volver a darlas de alta NO ${quitadas === 1 ? 'lo' : 'los'} devuelve.`
    : `${donde}. No había producto asignado.`;
  return { titulo, detalle, accion: res.cambiadas ? 'Volver a darlas de alta' : null };
}
