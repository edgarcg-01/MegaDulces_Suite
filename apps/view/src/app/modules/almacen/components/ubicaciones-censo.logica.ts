import {
  ASSIGNMENT_ROLES,
  LOCATION_KINDS,
  parseLocationCode,
  type AssignmentRole,
  type LocationCodeParts,
  type LocationKind,
  type LocationZone,
  type ProductLocationDetail,
  type ProductPlace,
  type ProductPresentation,
  type WarehouseLocationRow,
} from '@megadulces/contracts';

/**
 * `[UB.3b]` Lo que decide el censo por escaneo, sin pantalla de por medio (FASE_UB §5, camino 3):
 * qué se escaneó, qué papel le toca a un producto en esa ubicación y qué presentación es el código.
 * Todo lo que el sistema puede deducir se deduce: la persona sólo escanea.
 */

export type Lectura =
  | { tipo: 'vacia' }
  | { tipo: 'ubicacion'; code: string; parts: LocationCodeParts }
  | { tipo: 'producto'; texto: string };

/** Un cartel de ubicación (`BA053`) o cualquier otra cosa, que se busca como producto. */
export function clasificarLectura(raw: string | null | undefined): Lectura {
  const texto = String(raw ?? '').trim();
  if (!texto) return { tipo: 'vacia' };
  const u = parseLocationCode(texto);
  if (u.ok) return { tipo: 'ubicacion', code: u.code, parts: u.parts };
  return { tipo: 'producto', texto };
}

/** Al dar de alta desde el escaneo: bodega = surtido (lo más común), tienda = piso. */
export function tipoPorDefecto(zona: LocationZone): LocationKind {
  return zona === 'B' ? 'surtido' : 'tienda_piso';
}

export const tipoLabel = (t: LocationKind | null): string => LOCATION_KINDS.find((k) => k.key === t)?.label ?? 'Sin tipo';
export const papelLabel = (p: AssignmentRole): string => ASSIGNMENT_ROLES.find((r) => r.key === p)?.label ?? p;

/**
 * El papel de un producto en esta ubicación, deducido de la ubicación (`ASSIGNMENT_ROLES`: surtido y
 * reserva en bodega, exhibición en tienda). Una ubicación bloqueada, dada de baja, sin el formato
 * nuevo o de un tipo que no es casa de un producto (recepción, cuarentena, merma) no recibe ninguno.
 */
export function papelParaUbicacion(u: Pick<WarehouseLocationRow, 'code' | 'zona' | 'tipo' | 'estado'>): { papel: AssignmentRole } | { motivo: string } {
  if (u.estado === 'bloqueada') return { motivo: `${u.code} está bloqueada: no se le asignan productos.` };
  if (u.estado === 'baja') return { motivo: `${u.code} está dada de baja.` };
  if (u.zona === 'T') return { papel: 'exhibicion_tienda' };
  if (u.zona !== 'B') return { motivo: `${u.code} no tiene el formato de ubicación (BA053): recodifícala primero.` };
  if (u.tipo === 'reserva') return { papel: 'reserva_preferida' };
  if (u.tipo === null || u.tipo === 'surtido') return { papel: 'surtido_fijo' };
  return { motivo: `${u.code} es de ${tipoLabel(u.tipo).toLowerCase()}: ahí no va el lugar de un producto.` };
}

const norm = (s: string): string => s.trim().toUpperCase();

/** `[UB.RF.11]` Un renglón de «dónde está» de una tarjeta: el lugar en palabras o que falta (con palabra, no con color). */
export interface LugarEnPalabras { etiqueta: 'Tienda' | 'Bodega' | 'Reserva'; valor: string | null }

/**
 * `[UB.RF.36]` Dónde está un producto, para su tarjeta: **sólo los lugares que TIENE**. Reserva igual.
 * Con más de una presentación entre sus lugares, cada código lleva su rótulo («BA053 (CJA)»); con una
 * sola, el rótulo sobra. Si no tiene ninguno, la lista vuelve vacía y la tarjeta dice «sin lugar».
 *
 * ⛔ Antes publicaba **tienda y bodega siempre**, y al que no tenía le ponía «falta» — como si fuera un
 * pendiente. No lo es: un producto puede vivir sólo en tienda, sólo en bodega o en los dos. Medido en
 * prod el 2026-11-30: en Yurécuaro, **1,553 productos** con lugar en tienda y cero en bodega salían
 * todos marcados «Bodega falta». *Edgar: «siempre pide que un producto que está en tienda esté en
 * bodega, pero no debe ser así; puede ser opcional que esté en alguno de los dos o en ambos».*
 * «Falta» queda para lo que de verdad falta: no tener lugar en ningún lado.
 */
export function lugaresEnPalabras(lugares: ReadonlyArray<Pick<ProductPlace, 'papel' | 'code' | 'presentacion' | 'rotulo'>>): LugarEnPalabras[] {
  const varias = new Set(lugares.map((l) => l.presentacion)).size > 1;
  const de = (papel: AssignmentRole) =>
    lugares.filter((l) => l.papel === papel).map((l) => (varias && l.rotulo ? `${l.code} (${l.rotulo})` : l.code)).join(', ') || null;
  const orden: Array<{ etiqueta: LugarEnPalabras['etiqueta']; papel: AssignmentRole }> = [
    { etiqueta: 'Tienda', papel: 'exhibicion_tienda' },
    { etiqueta: 'Bodega', papel: 'surtido_fijo' },
    { etiqueta: 'Reserva', papel: 'reserva_preferida' },
  ];
  const out: LugarEnPalabras[] = [];
  for (const o of orden) {
    const valor = de(o.papel);
    if (valor) out.push({ etiqueta: o.etiqueta, valor });
  }
  return out;
}

/**
 * `[UB.RF.13]` Con un producto abierto, ¿a qué presentación va la ubicación que se escaneó? La que se
 * leyó por su código de barras; si el producto tiene una sola, ésa; si no, se PREGUNTA con un botón por
 * presentación. Un producto va en paquete O en caja (Edgar, 2026-11-20): que la caja no tenga lugar no
 * dice que el lugar nuevo sea de la caja, así que «la que todavía no lo tiene» ya no se deduce.
 */
export function presentacionParaLugar(
  d: Pick<ProductLocationDetail, 'presentaciones'>,
  senalada: number | null,
): { peldano: 1 | 2 | 3 } | { opciones: ProductPresentation[] } {
  const s = d.presentaciones.find((p) => p.peldano === senalada);
  if (s) return { peldano: s.peldano };
  if (d.presentaciones.length === 1) return { peldano: d.presentaciones[0].peldano };
  return { opciones: d.presentaciones };
}

/**
 * Qué presentación es lo que se escaneó: la que trae ese código de barras en la ficha de Kepler de la
 * sucursal (FASE_UB D10, el mismo que distingue caja de paquete en el checado). Si se tecleó la clave
 * o el nombre y el producto tiene una sola presentación, es ésa. Si no se puede saber, se pregunta.
 */
export function presentacionDeLectura(d: Pick<ProductLocationDetail, 'presentaciones'>, texto: string): { peldano: 1 | 2 | 3 } | { opciones: ProductPresentation[] } {
  const t = norm(texto);
  const porCodigo = d.presentaciones.filter((p) => p.codigos.some((c) => norm(c) === t));
  if (porCodigo.length === 1) return { peldano: porCodigo[0].peldano };
  if (d.presentaciones.length === 1) return { peldano: d.presentaciones[0].peldano };
  return { opciones: porCodigo.length > 1 ? porCodigo : d.presentaciones };
}
