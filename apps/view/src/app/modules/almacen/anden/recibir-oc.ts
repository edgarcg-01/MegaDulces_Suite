import {
  abreviaturaDeUnidad,
  leerKilos,
  mesCorto,
  validarRecibido,
  type ProductoDeLaOc,
  type RegistrarRecibidoRequest,
} from '@megadulces/contracts';

/**
 * `[PQ.112.13]` Recibir el camión contra la OC — lo que la pantalla decide sin el servidor, aparte para probarlo solo.
 *
 * La caducidad se anota por caja (DR18, DR19) como el empaque la dice: mes y año. Se guarda el último día de ese mes,
 * que es lo que «AGO 27» significa en el empaque, y la etiqueta vuelve a decir «AGO 27».
 */

/** Una caja escaneada: su mes de caducidad (`AAAA-MM`), `null` si no trae, `undefined` si falta anotarlo. */
export interface CajaEnCurso {
  mes: string | null | undefined;
}

/** El producto que se está recibiendo: lo escaneado hasta ahora, todavía sin guardar. */
export interface ProductoEnCurso {
  sku: string;
  nombre: string | null;
  /** La caja de la ficha, o null si la ficha no la confirma (el servidor decide al guardar). */
  caja: { unidad: string; uxc: number } | null;
  unidad_base: string;
  unidad_pedida: string | null;
  fuera_de_oc: boolean;
  liga_pendiente: boolean;
  /** Kepler no confirma su caja: se recibe por piezas (el servidor no etiqueta una caja que no sabe cuánto trae). */
  solo_piezas?: boolean;
  /** El código con que se reconoció (el que se escanea para sumar cajas); null si se tocó en la lista, sin código. */
  codigo: string | null;
  /** Se tocó en la lista porque su caja no trae código: cada caja se suma con un toque. */
  sin_codigo?: boolean;
  /** Las fechas de cajas ya escaneadas que se cambiaron después: falta decir si esas cajas también cambian. */
  porConfirmar?: Array<string | null>;
  /** La llave del envío: la misma en cada reintento, así repetirlo no duplica. */
  llave: string;
  cajas: CajaEnCurso[];
  /** El mes que se propone a la siguiente caja: el de la anterior. `undefined` hasta que se anota el primero. */
  mesPropuesto: string | null | undefined;
  /** El total de cajas escrito, contando las ya escaneadas (DR12); 0 si falta escribirlo, null mientras se escanea. */
  totalTecleado: number | null;
  sueltas: number | null;
  /** Lo tecleado en kilos, tal cual (se lee con `leerKilos`). */
  kilos: string;
}

const MES = /^(\d{4})-(\d{2})$/;

/** `2027-08` → `2027-08-31`: el último día del mes del empaque. */
export function finDeMes(mes: string): string | null {
  const m = MES.exec(String(mes ?? '').trim());
  if (!m) return null;
  const anio = Number(m[1]);
  const n = Number(m[2]);
  if (n < 1 || n > 12) return null;
  const ultimo = new Date(Date.UTC(anio, n, 0)).getUTCDate();
  return `${m[1]}-${m[2]}-${String(ultimo).padStart(2, '0')}`;
}

/** `2027-08` → `AGO 27`, como lo dice la etiqueta. */
export function mesEnEtiqueta(mes: string | null | undefined): string | null {
  const d = mes ? finDeMes(mes) : null;
  return d ? mesCorto(d) : null;
}

export function vaPorKilo(p: Pick<ProductoEnCurso, 'unidad_base' | 'unidad_pedida'>): boolean {
  return abreviaturaDeUnidad(p.unidad_base) === 'kg' || abreviaturaDeUnidad(p.unidad_pedida) === 'kg';
}

/** Un producto nuevo en curso, con su llave de envío. */
export function nuevoEnCurso(
  p: Omit<ProductoEnCurso, 'llave' | 'cajas' | 'mesPropuesto' | 'totalTecleado' | 'sueltas' | 'kilos'>,
  llave: string,
  mesPropuesto?: string | null,
): ProductoEnCurso {
  return { ...p, llave, cajas: [], mesPropuesto, totalTecleado: null, sueltas: null, kilos: '' };
}

/** Escanear otra caja del mismo producto: lleva el mes propuesto (el de la anterior), o queda por anotar. */
export function sumarCaja(p: ProductoEnCurso): ProductoEnCurso {
  return { ...p, cajas: [...p.cajas, { mes: p.mesPropuesto }] };
}

/** Quitar la última caja escaneada (deshacer un disparo de más). */
export function quitarUltimaCaja(p: ProductoEnCurso): ProductoEnCurso {
  return { ...p, cajas: p.cajas.slice(0, -1) };
}

/**
 * Anotar la caducidad. Sin `indice`, es la que se propone desde ahora y llena las cajas que esperaban la suya; con
 * `indice`, cambia sólo esa caja («otra caducidad») y la que sigue se propone con ella.
 *
 * Si se cambia la que decían las cajas ya escaneadas, queda por confirmar qué pasa con ellas: la anterior pudo estar mal
 * tecleada, o de verdad vienen dos fechas (Padre Hidalgo, 2026-12-24). Sin contestar no se guarda.
 */
export function anotarMes(p: ProductoEnCurso, mes: string | null, indice?: number): ProductoEnCurso {
  const cajas = p.cajas.map((c, i) => (indice == null ? (c.mes === undefined ? { mes } : c) : i === indice ? { mes } : c));
  const n: ProductoEnCurso = { ...p, cajas, mesPropuesto: mes };
  if (indice != null || p.mesPropuesto === undefined) return n;
  const antes = [...(p.porConfirmar ?? []), p.mesPropuesto].filter((f, i, todas) => f !== mes && todas.indexOf(f) === i);
  return { ...n, porConfirmar: antes.filter((f) => cajas.some((c) => c.mes === f)) };
}

/** Las cajas ya escaneadas que dicen la fecha anterior y falta decir si también cambian. */
export function cajasPorConfirmar(p: ProductoEnCurso): number {
  return p.cajas.filter((c) => c.mes !== undefined && (p.porConfirmar ?? []).includes(c.mes)).length;
}

/** La respuesta: `cambiar` pone la fecha nueva en esas cajas; si no, se quedan con la suya. */
export function confirmarFechas(p: ProductoEnCurso, cambiar: boolean): ProductoEnCurso {
  const malas = p.porConfirmar ?? [];
  const cajas = cambiar ? p.cajas.map((c) => (c.mes !== undefined && malas.includes(c.mes) ? { mes: p.mesPropuesto } : c)) : p.cajas;
  return { ...p, cajas, porConfirmar: [] };
}

/** Cómo se cuenta lo que no va en caja, en la unidad del producto: «Piezas sueltas», «Paquetes que llegaron». */
export function rotuloSueltas(p: Pick<ProductoEnCurso, 'unidad_base' | 'solo_piezas'>): string {
  const u = abreviaturaDeUnidad(p.unidad_base);
  if (u && u !== 'pz' && u !== 'paq') return p.solo_piezas ? `Cuánto llegó, en ${u}` : `Suelto, en ${u}`;
  const que = u === 'paq' ? 'Paquetes' : 'Piezas';
  return p.solo_piezas ? `${que} que llegaron` : `${que} ${u === 'paq' ? 'sueltos' : 'sueltas'}`;
}

/** Cuántas cajas se van a registrar: las escaneadas, o el total tecleado. */
export function cajasARegistrar(p: ProductoEnCurso): number {
  return p.totalTecleado != null && p.totalTecleado > p.cajas.length ? p.totalTecleado : p.cajas.length;
}

/** Las cajas por anotar su caducidad (sin contar las tecleadas, que toman la propuesta). */
export function cajasSinMes(p: ProductoEnCurso): number {
  return p.cajas.filter((c) => c.mes === undefined).length;
}

/** El pedido que se manda, o el motivo por el que todavía no se puede guardar (en las palabras de quien recibe). */
export function armarPedido(
  p: ProductoEnCurso,
  sucursal: string,
): { ok: true; pedido: RegistrarRecibidoRequest } | { ok: false; motivo: string } {
  const kilo = vaPorKilo(p);
  let kilos: number | null = null;
  if (kilo) {
    const k = leerKilos(p.kilos);
    if (!k.ok) return { ok: false, motivo: k.motivo };
    kilos = k.kilos;
  }
  const tecleado = p.totalTecleado != null && p.totalTecleado > p.cajas.length;
  // Un total menor que lo ya escaneado no se adivina: o faltó contar las escaneadas, o sobra una caja.
  if (!kilo && p.totalTecleado === 0) return { ok: false, motivo: 'Escribe el total de cajas.' };
  if (!kilo && p.totalTecleado != null && p.totalTecleado < p.cajas.length) {
    return { ok: false, motivo: `Ya escaneaste ${p.cajas.length} cajas: el total las incluye y no puede ser menor.` };
  }
  if (cajasSinMes(p)) return { ok: false, motivo: 'Anota la caducidad de la caja.' };
  if (cajasPorConfirmar(p)) return { ok: false, motivo: 'Di qué fecha llevan las cajas ya escaneadas.' };
  if (tecleado && p.mesPropuesto === undefined) return { ok: false, motivo: 'Anota la caducidad de las cajas.' };
  const total = cajasARegistrar(p);
  const meses: Array<string | null> = [
    ...p.cajas.map((c) => c.mes ?? null),
    ...Array.from({ length: total - p.cajas.length }, () => p.mesPropuesto ?? null),
  ];
  const cajas = meses.map((mes, i) => ({ consecutivo: i + 1, caducidad: mes ? finDeMes(mes) : null }));
  const pedido: RegistrarRecibidoRequest = {
    request_key: p.llave,
    sucursal,
    sku: p.sku,
    codigo_escaneado: p.codigo,
    conteo: tecleado ? 'tecleado' : 'escaneado',
    cajas,
    sueltas: p.sueltas && p.sueltas > 0 ? p.sueltas : null,
    kilos,
  };
  const problema = validarRecibido(pedido);
  return problema ? { ok: false, motivo: problema } : { ok: true, pedido };
}

/** Lo recibido de un producto de la OC, en palabras: «3 cajas», «24 pz sin caja», «12.5 kg», o null si nada. */
export function textoRecibido(p: Pick<ProductoDeLaOc, 'cajas_recibidas' | 'kilos_recibidos'> & Partial<Pick<ProductoDeLaOc, 'sueltas_recibidas' | 'unidad_base'>>): string | null {
  const partes: string[] = [];
  if (p.cajas_recibidas > 0) partes.push(`${p.cajas_recibidas} ${p.cajas_recibidas === 1 ? 'caja' : 'cajas'}`);
  if (p.sueltas_recibidas && p.sueltas_recibidas > 0) partes.push(`${formatoKilos(p.sueltas_recibidas)} ${abreviaturaDeUnidad(p.unidad_base) || 'pz'} sin caja`);
  if (p.kilos_recibidos != null && p.kilos_recibidos > 0) partes.push(`${formatoKilos(p.kilos_recibidos)} kg`);
  return partes.length ? partes.join(' · ') : null;
}

export function formatoKilos(k: number): string {
  return new Intl.NumberFormat('es-MX', { maximumFractionDigits: 3 }).format(k);
}

/** «Caja de 40 pz», o null si la ficha no dice la caja. */
export function textoCaja(caja: { unidad: string; uxc: number } | null, unidadBase: string): string | null {
  if (!caja) return null;
  return `Caja de ${new Intl.NumberFormat('es-MX', { maximumFractionDigits: 3 }).format(caja.uxc)} ${abreviaturaDeUnidad(unidadBase)}`;
}
