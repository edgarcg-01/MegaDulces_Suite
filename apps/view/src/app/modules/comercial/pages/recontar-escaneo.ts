/**
 * ⭐ `[ICR.8E.22]` **Lo que Recontar hace con un código leído.** Contar empieza por escanear; Recontar ya trae el producto y
 * el lugar, así que un código aquí no elige nada: REVISA que la persona tenga en la mano el producto de la tarea, o que esté
 * en el nivel de la tarea. Reglas y textos, sin Angular.
 *
 * ⛔ Nunca se toma como cantidad, y revisar es opcional: quien no trae lector cuenta igual.
 * ⛔ Ciego: dice si el producto es el de la tarea, nunca cuánto se esperaba ni cuánto se contó.
 */
import type { BuscadorProducto } from '../comercial.service';
import type { TareaCiega13 } from '../components/trece-mas-trece.api';
import { MS_ENTRE_TECLAS_DEL_LECTOR } from './conteo-niveles';
import { paradas } from './recuento-13.logic';

export interface Tecla {
  readonly c: string;
  /** Instante en ms (`performance.now()`). */
  readonly t: number;
}

/** Las teclas desde la última pausa larga: lo escrito antes ya no dice nada del ritmo de ahora. */
export function agregarTecla(teclas: readonly Tecla[], tecla: Tecla): Tecla[] {
  const ultima = teclas[teclas.length - 1];
  return ultima && tecla.t - ultima.t > 400 ? [tecla] : [...teclas, tecla];
}

/**
 * El código que cayó en el campo de la cantidad, y lo que la persona ya había escrito antes; `null` si lo escrito es una
 * cantidad. Un lector teclea a menos de 35 ms por tecla: tres o más seguidas a ese ritmo son un código. Sin teclas que medir
 * (hay lectores que pegan el texto de golpe), 8 dígitos o más. Una ráfaga que es un decimal («2.5») es una cantidad: los códigos no llevan punto.
 */
export function codigoEnLaCantidad(teclas: readonly Tecla[], texto: string): { codigo: string; antes: string } | null {
  const escrito = texto.trim();
  let i = teclas.length - 1;
  while (i > 0 && teclas[i].t - teclas[i - 1].t <= MS_ENTRE_TECLAS_DEL_LECTOR) i--;
  const rafaga = teclas.slice(Math.max(i, 0)).map((x) => x.c).join('');
  if (rafaga.length >= 3 && !/^\d+[.,]\d+$/.test(rafaga) && escrito.endsWith(rafaga)) return { codigo: rafaga, antes: escrito.slice(0, -rafaga.length) };
  return /^\d{8,}$/.test(escrito) ? { codigo: escrito, antes: '' } : null;
}

const normal = (s: string | null | undefined): string => String(s ?? '').trim().toUpperCase().replace(/[\s-]+/g, '');

/** La etiqueta de un lugar de la tarea: `nivel` (con su id si es del barrido), `anaquel`, u otro lugar que no es de aquí. */
export type EtiquetaLeida = { tipo: 'nivel'; id: string | null } | { tipo: 'anaquel' } | { tipo: 'otra' };

/** Qué etiqueta de ubicación es, o `null` si no parece una: entonces es un producto. */
export function etiquetaDeLaTarea(codigo: string, t: TareaCiega13): EtiquetaLeida | null {
  const c = normal(codigo);
  if (!c) return null;
  const nivel = [...(t.nivel ? [t.nivel] : []), ...t.niveles].find((n) => normal(n.codigo) === c);
  if (nivel) return { tipo: 'nivel', id: nivel.id };
  if ((t.ir_a ?? []).some((p) => normal(p.ubicacion) === c)) return { tipo: 'nivel', id: null };
  if (normal(t.anaquel?.codigo) === c || (t.ir_a ?? []).some((p) => normal(p.anaquel) === c)) return { tipo: 'anaquel' };
  return /^[A-Z]{1,3}\d{2,3}$/.test(c) ? { tipo: 'otra' } : null;
}

export interface Revision {
  /** `bien` es el de la tarea; `mal`, otro; `duda`, no se pudo saber. */
  readonly estado: 'bien' | 'mal' | 'duda';
  readonly texto: string;
  /** El producto que sí es, si el código es de uno solo: con él se ofrece corregir. */
  readonly otro?: BuscadorProducto;
}

export function revisionDeEtiqueta(e: EtiquetaLeida, codigo: string, t: TareaCiega13): Revision {
  const aqui = paradas(t)[0] ?? 'otro lugar';
  if (e.tipo === 'nivel') return { estado: 'bien', texto: 'Estás en el lugar correcto.' };
  if (e.tipo === 'anaquel') return { estado: 'bien', texto: `Es el anaquel correcto. Ve a ${aqui}.` };
  return { estado: 'mal', texto: `Esa etiqueta es de ${normal(codigo)}. Este recuento es en ${aqui}.` };
}

/** ¿El código es del producto que se está recontando? `puedeCorregir`: en esta tarea se puede decir «es otro producto». */
export function revisionDelProducto(
  codigo: string,
  esperado: { product_id: string | null; nombre: string | null },
  encontrados: readonly BuscadorProducto[],
  puedeCorregir: boolean,
): Revision {
  const suyo = esperado.nombre || 'el producto de este recuento';
  if (!esperado.product_id) return { estado: 'duda', texto: `No se pudo revisar el código. Revisa que sea ${suyo}.` };
  // El buscador completa con parecidos por nombre y con claves que EMPIEZAN así: sólo cuenta el código entero. Uno de
  // barras (8 o más) sólo se busca exacto, y un producto puede tener varios que esta respuesta no trae.
  const c = normal(codigo);
  const delCodigo = encontrados.filter((p) => p.por === 'codigo' && (c.length >= 8 || normal(p.sku) === c || normal(p.barcode) === c));
  if (!delCodigo.length) return { estado: 'duda', texto: `El sistema no conoce ese código. Revisa que sea ${suyo}.` };
  if (delCodigo.some((p) => p.product_id === esperado.product_id)) {
    return delCodigo.length === 1
      ? { estado: 'bien', texto: 'Sí es este producto. ¿Cuántas hay?' }
      : { estado: 'duda', texto: `Ese código lo tienen varios productos. Revisa en el empaque que sea ${suyo}.` };
  }
  if (delCodigo.length > 1) return { estado: 'mal', texto: `Ese código es de otros productos, no de ${suyo}.` };
  const otro = delCodigo[0];
  return puedeCorregir
    ? { estado: 'mal', texto: `Ese código es de ${otro.nombre}, no de ${suyo}.`, otro }
    : { estado: 'mal', texto: `Ese código es de ${otro.nombre}, no de ${suyo}. Busca el correcto antes de contar.` };
}
