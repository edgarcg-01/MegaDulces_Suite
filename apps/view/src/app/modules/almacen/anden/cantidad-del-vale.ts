import { abreviaturaDeUnidad, cantidadEnPalabras, MAX_CAJAS_POR_ENVIO, type ProductoDeLaOc, type ProductoEnElVale, type ValeDeLaRecepcion } from '@megadulces/contracts';
import type { ProductoEnCurso } from './recibir-oc';

/**
 * `[PQ.112.13]` La cantidad de «Recibir compra» se llena con lo que falta del vale (DR39, Edgar 2026-12-29): quien recibe pone
 * la caducidad y corrige la cantidad si llegó otra cosa. Aquí, lo que la pantalla decide sin el servidor.
 *
 * El lector no suma cajas a esa cantidad (ya está puesta), pero lleva la cuenta: si alguien pasa caja por caja y no llega a
 * las del vale, o se pasa, se le pregunta cuál vale antes de guardar.
 */
export type ValeDelProducto = ProductoEnElVale & ValeDeLaRecepcion;

/** La cantidad la puso el vale. Ya completo (no falta nada), se cuenta como si no hubiera: lo que llegue es de más. */
export function conVale(p: Pick<ProductoEnCurso, 'vale'>): boolean {
  return (p.vale?.falta.base ?? 0) > 0;
}

/** Lo que falta, puesto en los campos: hasta las cajas que caben en un envío; lo demás queda faltando. */
function enLosCampos(vale: ValeDelProducto): Pick<ProductoEnCurso, 'cajas' | 'totalTecleado' | 'sueltas' | 'kilos'> {
  const { cajas, sueltas, kilos } = vale.falta;
  if (kilos != null) return { cajas: [], totalTecleado: null, sueltas: null, kilos: String(kilos) };
  const enteras = cajas > MAX_CAJAS_POR_ENVIO;
  return { cajas: [], totalTecleado: cajas > 0 ? Math.min(cajas, MAX_CAJAS_POR_ENVIO) : null, sueltas: !enteras && sueltas > 0 ? sueltas : null, kilos: '' };
}

/** El producto con la cantidad que falta del vale. `escaneado`: se abrió pasando una caja por el lector. */
export function llenarConVale(p: ProductoEnCurso, vale: ValeDelProducto, escaneado: boolean): ProductoEnCurso {
  return { ...p, vale, ...enLosCampos(vale), escaneadas: escaneado ? 1 : 0, dicha: undefined, corregida: false };
}

/** Otra caja por el lector: se cuenta aparte, sin mover la cantidad. */
export function pasarCaja(p: ProductoEnCurso): ProductoEnCurso {
  return { ...p, escaneadas: (p.escaneadas ?? 0) + 1 };
}

/** Pasó dos o más cajas por el lector y no son las de la cantidad: al guardar se pregunta cuál vale. Una sola es abrir el producto. */
export function faltaDecirCuantas(p: ProductoEnCurso): boolean {
  const n = p.escaneadas ?? 0;
  return conVale(p) && !p.kilos && !p.solo_piezas && n >= 2 && n !== (p.totalTecleado ?? 0) && p.dicha !== n;
}

/** Lo que se guarda si se contesta que llegaron las de la pistola: esas cajas, y lo suelto que ya decía. */
export function cantidadLeida(p: ProductoEnCurso): string {
  return cantidadEnPalabras({ cajas: p.escaneadas ?? 0, sueltas: p.sueltas ?? 0, kilos: null }, p.unidad_base);
}

/**
 * La respuesta: las que pasó por el lector, o las que ya decía. Lo suelto no pasa por el lector: se queda como estaba. Si ya
 * estaban repartidas en dos fechas y no alcanzan para las dos, la fecha se vuelve a pedir.
 */
export function decirCuantas(p: ProductoEnCurso, lasLeidas: boolean): ProductoEnCurso {
  const n = p.escaneadas ?? 0;
  if (!lasLeidas) return { ...p, dicha: n };
  const noAlcanzan = p.cajas.length > 0 && n <= p.cajas.length;
  return { ...p, totalTecleado: n, dicha: n, corregida: true, ...(noAlcanzan ? { cajas: [], mesPropuesto: undefined, porConfirmar: [] } : {}) };
}

/** La persona escribió la cantidad: es la suya, y ya no la cambia el vale. */
export function corregirCantidad(p: ProductoEnCurso, c: Partial<Pick<ProductoEnCurso, 'totalTecleado' | 'sueltas' | 'kilos'>>): ProductoEnCurso {
  const n = { ...contarDesdeAqui({ ...p, ...c }), revisar: false };
  return conVale(p) ? { ...n, corregida: true, dicha: p.escaneadas } : n;
}

/** Se fue el vale que puso la cantidad: mientras no se diga cuántas llegaron, las cajas que pasan se cuentan aparte. */
export function sinRespaldo(p: Pick<ProductoEnCurso, 'vale' | 'revisar'>): boolean {
  return !!p.revisar && !p.vale;
}

/** Las que lleva la pistola cuando el vale ya no dice cuántas son, si no son las que están puestas: se ofrecen como respuesta. */
export function leidasSinVale(p: ProductoEnCurso): number | null {
  const n = p.escaneadas ?? 0;
  return sinRespaldo(p) && !p.kilos && !p.solo_piezas && n >= 2 && n !== (p.totalTecleado ?? 0) ? n : null;
}

/** Las que ya pasaron por la pistola van dentro del total, no encima: de aquí en adelante, cada caja que pasa se cuenta. */
function contarDesdeAqui(p: ProductoEnCurso): ProductoEnCurso {
  if (!sinRespaldo(p)) return p;
  const n = Math.min(p.escaneadas ?? 0, p.totalTecleado ?? 0);
  return { ...p, escaneadas: 0, cajas: p.cajas.length || p.solo_piezas || p.kilos ? p.cajas : conMes(n, p.mesPropuesto) };
}

const conMes = (n: number, mes: ProductoEnCurso['mesPropuesto']): ProductoEnCurso['cajas'] => Array.from({ length: n }, () => ({ mes }));

/** `falta`: lo que falta del vale; `puesta`: la que está escrita; `leidas`: las que pasó por la pistola. */
export type RespuestaDeRevision = 'falta' | 'puesta' | 'leidas';

/** Cambió lo que falta, o se fue el vale, y la cantidad que está puesta ya no la respalda nadie: se dice cuál es. */
export function contestarRevision(p: ProductoEnCurso, cual: RespuestaDeRevision): ProductoEnCurso {
  const leidas = leidasSinVale(p);
  if (cual === 'leidas' && leidas != null) {
    const n: ProductoEnCurso = { ...p, revisar: false, escaneadas: 0, totalTecleado: null };
    // Repartidas en dos fechas y no alcanzan para las dos: la fecha se vuelve a pedir.
    if (p.cajas.length && leidas <= p.cajas.length) return { ...n, cajas: conMes(leidas, undefined), mesPropuesto: undefined, porConfirmar: [] };
    return { ...n, cajas: [...p.cajas, ...conMes(leidas - p.cajas.length, p.mesPropuesto)] };
  }
  if (cual === 'falta' && conVale(p)) return { ...llenarConVale(p, p.vale!, false), escaneadas: p.escaneadas, dicha: p.escaneadas, revisar: false };
  return { ...contarDesdeAqui(p), revisar: false };
}

/** Lo que se va a guardar es exactamente lo que se propuso. */
export function comoElVale(p: ProductoEnCurso): boolean {
  if (!conVale(p)) return false;
  const c = enLosCampos(p.vale!);
  return (p.totalTecleado || null) === c.totalTecleado && (p.sueltas || null) === c.sueltas && p.kilos === c.kilos;
}

/** Tocarlo en la lista no es recibirlo: cuenta como algo por guardar cuando se escaneó, se corrigió o ya tiene fecha. */
export function empezado(p: ProductoEnCurso): boolean {
  return !!p.corregida || !!p.sinRespuesta || (p.escaneadas ?? 0) > 0 || p.cajas.length > 0 || p.mesPropuesto !== undefined;
}

/**
 * El vale de hoy contra el del producto abierto: otra persona registró una parte, o Recepción lo cambió. Si nadie corrigió la
 * cantidad, se vuelve a llenar; si la corrigieron, sólo cambia lo que falta, y si ya no cabe se pregunta (`revisar`): con lo que
 * falta puesto al día, el servidor ya no tiene cómo notar que son las mismas cajas. `aviso`: lo que se le dice, o `null` si nada
 * cambió. `hoy` nulo: el vale ya no lo trae (lo cancelaron, o hay otro abierto; `vales`, cuántos hay), y la cantidad que él puso ya
 * no la respalda nadie: se queda a la vista, y quien recibe dice si son ésas.
 *
 * Un envío que falló sin respuesta (`sinRespuesta`) no se toca: quizá sí quedó, y repetirlo igual es lo que lo aclara.
 */
export function alDia(p: ProductoEnCurso, hoy: ValeDelProducto | null, vales = 1): { producto: ProductoEnCurso; aviso: string | null } {
  if (p.sinRespuesta || (!p.vale && !hoy)) return { producto: p, aviso: null };
  if (!p.vale && hoy) return { producto: conElValeNuevo(p, hoy), aviso: `Recepción ya capturó el vale: ${loQueFalta(p, hoy)}.` };
  if (!hoy) {
    return {
      producto: sinSuVale(p),
      aviso: vales > 1 ? `Esta compra tiene ${vales} vales en Kepler: cuenta lo que llegó.` : 'Ya no viene en el vale de Kepler: cuenta lo que llegó.',
    };
  }
  if (p.vale!.folio === hoy.folio && Math.abs(p.vale!.falta.base - hoy.falta.base) < 0.0005) return { producto: p, aviso: null };
  const aviso = hoy.falta.base > 0 ? `Cambió lo que falta: ${loQueFalta(p, hoy)}.` : `Ya se recibió completo: ${cantidadEnPalabras(hoy.trae, p.unidad_base)}.`;
  if (p.corregida) return { producto: { ...p, vale: hoy, revisar: enBase(p, hoy) > hoy.falta.base + 0.0005 }, aviso };
  if (hoy.falta.base > 0) return { producto: { ...llenarConVale(p, hoy, false), escaneadas: p.escaneadas, mesPropuesto: p.mesPropuesto }, aviso };
  return { producto: { ...p, vale: hoy, cajas: [], totalTecleado: null, sueltas: null, kilos: '', escaneadas: 0, corregida: false }, aviso };
}

/**
 * El vale dejó de decir cuánto es. Lo que sólo se abrió se vacía. Si la cantidad la había puesto el vale, se queda a la vista y se
 * pregunta (`revisar`): bajarla sola a las cajas de la pistola guardaría 1 donde llegaron 12. La que alguien corrigió es de esa
 * persona: no se mueve, ni para arriba (la misma caja pudo pasar dos veces por la pistola).
 */
function sinSuVale(p: ProductoEnCurso): ProductoEnCurso {
  const n: ProductoEnCurso = { ...p, vale: undefined, revisar: false };
  if (!conVale(p)) return n;
  if (!empezado(p)) return { ...n, totalTecleado: null, sueltas: null, kilos: '' };
  const pendiente: ProductoEnCurso = { ...n, totalTecleado: p.totalTecleado || null, revisar: true };
  // Repartirla en dos fechas no es corregirla: sigue siendo la que puso el vale.
  if (!p.corregida || comoElVale(p)) return pendiente;
  // Borró la cantidad y pasó cajas por la pistola: eso es lo contado.
  if (!p.totalTecleado && !p.sueltas && !p.kilos) return contestarRevision(pendiente, 'leidas');
  return contestarRevision(pendiente, 'puesta');
}

const loQueFalta = (p: ProductoEnCurso, v: ValeDelProducto): string =>
  v.falta.base <= 0 ? 'ya está completo' : `${v.falta.cajas + v.falta.sueltas === 1 ? 'falta' : 'faltan'} ${cantidadEnPalabras(v.falta, p.unidad_base)}`;

/**
 * Recepción capturó el vale con el producto ya abierto. Con nada contado (o sólo la caja con que se abrió), se llena como
 * siempre; lo que ya se contó se queda y se compara.
 */
function conElValeNuevo(p: ProductoEnCurso, hoy: ValeDelProducto): ProductoEnCurso {
  if (hoy.falta.base <= 0) return { ...p, vale: hoy };
  // Se había ido el vale y todavía no se decía cuántas: es lo mismo que si nunca se hubiera ido.
  if (sinRespaldo(p) && !p.cajas.length) return { ...llenarConVale(p, hoy, false), escaneadas: p.escaneadas, mesPropuesto: p.mesPropuesto, revisar: false };
  const cajas = Math.max(p.totalTecleado ?? 0, p.cajas.length);
  if (!p.sueltas && !p.kilos && !p.totalTecleado && cajas <= 1) return { ...llenarConVale(p, hoy, cajas === 1), mesPropuesto: p.mesPropuesto };
  const unaFecha = p.cajas.every((c) => c.mes === p.mesPropuesto);
  const n: ProductoEnCurso = {
    ...p, vale: hoy, cajas: unaFecha ? [] : p.cajas, totalTecleado: cajas || null, escaneadas: p.cajas.length, dicha: p.cajas.length, corregida: true,
  };
  return { ...n, revisar: enBase(n, hoy) > hoy.falta.base + 0.0005 };
}

/** «Vale: 12 cajas», y lo que falta si ya se recibió una parte. */
export function textoDelProductoEnVale(v: ProductoEnElVale, unidadBase: string | null | undefined): { trae: string; falta: string | null; completo: boolean } {
  const completo = v.falta.base <= 0;
  const parcial = !completo && v.falta.base < v.trae.base;
  return {
    trae: `Vale: ${cantidadEnPalabras(v.trae, unidadBase)}`,
    falta: parcial ? `${v.falta.cajas + v.falta.sueltas === 1 ? 'Falta' : 'Faltan'} ${cantidadEnPalabras(v.falta, unidadBase)}` : null,
    completo,
  };
}

/** Primero lo que falta de recibir, en el orden de la compra; lo completo, al final. */
export function pendientesPrimero(productos: readonly ProductoDeLaOc[]): ProductoDeLaOc[] {
  const completo = (p: ProductoDeLaOc): boolean => !!p.vale && p.vale.falta.base <= 0;
  return [...productos.filter((p) => !completo(p)), ...productos.filter(completo)];
}

/** Lo que dice la cantidad, en la unidad base del vale. */
function enBase(p: ProductoEnCurso, v: ValeDelProducto): number {
  return v.trae.kilos != null ? Number(p.kilos.replace(',', '.')) : (p.totalTecleado ?? 0) * (p.caja?.uxc ?? 0) + (p.sueltas ?? 0);
}

/** Cuánto va de menos o de más contra lo que falta. */
export function contraLoQueFalta(p: ProductoEnCurso): string | null {
  if (!conVale(p) || comoElVale(p)) return null;
  const v = p.vale!;
  const base = enBase(p, v);
  if (!Number.isFinite(base)) return null;
  const dif = Math.round((base - v.falta.base) * 1000) / 1000;
  if (dif === 0) return null;
  const n = Math.abs(dif);
  const uxc = p.caja?.uxc ?? 0;
  const cuanto = v.falta.kilos != null ? cantidadEnPalabras({ cajas: 0, sueltas: 0, kilos: n }, p.unidad_base)
    : uxc > 0 && Number.isInteger(n / uxc) ? cantidadEnPalabras({ cajas: n / uxc, sueltas: 0, kilos: null }, p.unidad_base)
      : `${n.toLocaleString('es-MX')} ${abreviaturaDeUnidad(p.unidad_base) || 'pz'}`;
  // Con una parte ya recibida se compara con lo que falta: «más que en el vale» no sería cierto.
  const contra = v.falta.base < v.trae.base ? 'de lo que falta' : 'que en el vale';
  return `${cuanto} ${dif < 0 ? 'menos' : 'más'} ${contra}`;
}
