import {
  DIAS_DE_LAS_CERRADAS, abreviaturaDeUnidad, nombreDeUnidad,
  type AvanceDeLaOrden, type CantidadPorContar, type ContraLoPedido, type EstadoDeLaOrden, type LeTocaA, type MotivoDeLaOrden, type OcParaRecibir, type OrdenDeEntradaDetalle,
} from '@megadulces/contracts';
import { sinRazonSocial } from '../../compras/catalogo-proveedor';

/**
 * `[PQ.112.23]` Cómo se dice cada orden en «Recibir compra» (DR46, Edgar 2026-12-31): qué pasó, desde cuándo, a quién le toca y qué
 * sigue. Aquí están las palabras; las pantallas sólo las pintan.
 */

export const NOMBRE_DEL_ESTADO: Record<EstadoDeLaOrden, string> = {
  por_llegar: 'Por llegar', recibiendo: 'Recibiendo', detenida: 'Detenidas', completada: 'Completadas', cancelada: 'Canceladas',
};
/** Los tres que son trabajo; lo ya hecho queda a un toque. */
/** Los botones del buscador en «Recibir compra»: dicen que abren y cierran el teclado (DR46). */
export const TECLADO = { abrir: 'Abrir teclado', cerrar: 'Cerrar teclado', borrar: 'Borrar' } as const;
export const ESTADOS_PENDIENTES = ['detenida', 'recibiendo', 'por_llegar'] as const;
/** De una orden por llegar, desde cuántos días Compras confirma si viene. */
export const DIAS_DE_MUCHO = 30;
/** Con menos días sin moverse, es del trabajo de hoy. */
const DIAS_QUIETA = 2;

const TZ = 'America/Mexico_City';
const num = (n: number): string => n.toLocaleString('es-MX', { maximumFractionDigits: 3 });
export const cuantos = (n: number, uno: string, varios: string): string => `${num(n)} ${n === 1 ? uno : varios}`;
export const productosEnPalabras = (n: number): string => cuantos(n, 'producto', 'productos');
export const cajasEnPalabras = (n: number): string => cuantos(n, 'caja', 'cajas');

/** «170 paquetes», «1 pieza», «10.5 kg». */
export function enUnidades(n: number, unidad: string | null | undefined): string {
  if (abreviaturaDeUnidad(unidad) === 'kg') return `${num(n)} kg`;
  const uno = nombreDeUnidad(unidad) || 'unidad';
  return cuantos(n, uno, uno.endsWith('d') ? `${uno}es` : `${uno}s`);
}
/** «7 sueltos» de paquetes, «7 sueltas» de piezas. */
export function sueltosEnPalabras(n: number, unidad: string | null | undefined): string {
  const o = ['paq', 'bto', 'kg'].includes(abreviaturaDeUnidad(unidad)) ? 'o' : 'a';
  return cuantos(n, `suelt${o}`, `suelt${o}s`);
}

/** Como lo dice Kepler, sin «S.A. de C.V.»: en el equipo de mano el nombre es lo que se reconoce. */
export const proveedorCorto = (nombre: string | null | undefined): string => sinRazonSocial(nombre) || 'Sin proveedor';

// ── Fechas ───────────────────────────────────────────────────────────────────

/** El día en México de un instante, `AAAA-MM-DD`. */
const dia = (ms: number): string => new Date(ms).toLocaleDateString('en-CA', { timeZone: TZ });
/** Cuántos días de calendario hace de un día `AAAA-MM-DD`. */
export const diasDesde = (d: string, ahora = Date.now()): number => Math.round((Date.parse(`${dia(ahora)}T12:00:00Z`) - Date.parse(`${d.slice(0, 10)}T12:00:00Z`)) / 86_400_000);
const deInstante = (iso: string): number | null => { const t = Date.parse(iso); return Number.isNaN(t) ? null : t; };

export function fechaCorta(d: string): string {
  const x = new Date(`${d.slice(0, 10)}T12:00:00Z`);
  return Number.isNaN(x.getTime()) ? d : x.toLocaleDateString('es-MX', { day: 'numeric', month: 'short', timeZone: TZ });
}

/** «14:05». */
export const horaCorta = (ms: number): string => new Date(ms).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: TZ });

/** «hoy», «ayer», «hace 12 días». */
export const haceDias = (n: number): string => (n <= 0 ? 'hoy' : n === 1 ? 'ayer' : `hace ${n} días`);

/** De un instante: «hoy a las 14:51», «ayer a las 14:51», «el 29 dic a las 11:17». */
export function cuandoFue(iso: string, ahora = Date.now()): string {
  const t = deInstante(iso);
  if (t == null) return '';
  const n = diasDesde(dia(t), ahora);
  return `${n <= 1 ? haceDias(n) : `el ${fechaCorta(dia(t))}`} a las ${horaCorta(t)}`;
}

/** `2030-04-30` → «abr 2030». */
export function mesDeCaducidad(d: string | null): string {
  if (!d) return 'sin caducidad';
  const x = new Date(`${d}T12:00:00Z`);
  return Number.isNaN(x.getTime()) ? d : x.toLocaleDateString('es-MX', { month: 'short', year: 'numeric', timeZone: TZ });
}

/** ⛔ Siempre con «pedida»: bajo «Por llegar», un «hoy» solo se lee como que llega hoy. */
export const pedidaHace = (o: Pick<OcParaRecibir, 'dias' | 'doc_date'>): string => (o.dias == null ? `pedida el ${fechaCorta(o.doc_date)}` : `pedida ${haceDias(o.dias)}`);

// ── Qué pasó y a quién le toca ───────────────────────────────────────────────

const lista = (xs: readonly string[]): string => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} y ${xs.at(-1)}`);
export const lasOc = (folios: readonly string[]): string => (folios.length === 1 ? `la OC ${folios[0]}` : `las OC ${lista(folios)}`);

/** «Van 12 de 80 cajas; ningún producto está completo.» `null` si no hay nada escaneado. */
export function avanceEnPalabras(a: AvanceDeLaOrden | null | undefined): string | null {
  if (!a?.escaneados) return null;
  const faltan = Math.max(0, a.productos - a.completos);
  const productos = !faltan ? '' : a.completos === 0 ? (a.productos === 1 ? '' : 'ningún producto está completo') : `${faltan === 1 ? 'falta' : 'faltan'} ${productosEnPalabras(faltan)}`;
  if (a.cajas) return `${a.cajas.van === 1 ? 'Va' : 'Van'} ${num(a.cajas.van)} de ${cajasEnPalabras(a.cajas.de)}${productos ? `; ${productos}` : ''}.`;
  return productos ? `${productos.charAt(0).toUpperCase()}${productos.slice(1)}.` : null;
}

type Quien = Pick<OcParaRecibir, 'motivo' | 'le_toca' | 'avance' | 'con' | 'vale' | 'avisada'>;

/** Qué pasó con la orden y qué falta para que siga. `null`: contestó el servidor anterior, o todavía no llega. */
export function motivoEnPalabras(o: Quien & Pick<OcParaRecibir, 'estado'>): string | null {
  const con = o.con ?? [];
  const n = o.avance?.escaneados ?? 0;
  const mia = o.le_toca?.a === 'tu';
  switch (o.motivo) {
    case 'entro_con_otra':
      return n
        ? `Lo que se escaneó parece haber entrado ya, con ${con.length === 1 ? lasOc(con) : `otras ${con.length} órdenes`}.`
        : `Su mercancía ya entró${con.length ? ` con ${lasOc(con)}` : ' con otra orden'}. Falta que Compras cancele ésta en Kepler.`;
    case 'cambiar_de_orden': {
      const a = lasOc(con.slice(0, 1));
      if (!mia) return `Lo que se escaneó entró con ${a}. Falta pasarlo a esa orden.`;
      return n === 1 ? `El producto que escaneaste entró con ${a}. Pásalo a esa orden.` : `Los ${n} productos que escaneaste entraron con ${a}. Pásalos a esa orden.`;
    }
    case 'espera_a_otra': return `Ya entró a Kepler. Espera a ${lasOc(con)}, ${con.length === 1 ? 'detenida' : 'detenidas'}: parece la misma mercancía.`;
    case 'falta_escanear': {
      const faltan = Math.max(0, (o.avance?.productos ?? 0) - (o.avance?.completos ?? 0));
      return `Ya entró a Kepler. ${faltan ? `Aquí ${faltan === 1 ? 'falta' : 'faltan'} ${productosEnPalabras(faltan)} por escanear.` : 'Aquí falta terminar de escanear.'}`;
    }
    case 'falta_cerrar': return 'Todo está escaneado. Falta cerrar la recepción.';
    case 'sin_vale': return 'Ya se cerró. Falta que Compras capture su vale en Kepler.';
    case 'por_escribir': return 'Ya se cerró. La Suite está escribiendo su entrada en Kepler.';
    case 'a_mano': return 'Ya se cerró. Falta capturar su entrada en Kepler.';
    case 'vale_sin_entrada': return `Llegó con ${o.vale ? `el vale ${o.vale.folio} del ${fechaCorta(o.vale.fecha)}` : 'su vale'}. Falta su entrada en Kepler.`;
    case 'entrada_cancelada': return 'Su entrada se canceló en Kepler. Falta capturarla de nuevo o cancelar la compra.';
    case 'con_vale': return n ? (avanceEnPalabras(o.avance) ?? 'Falta terminar de escanear.') : 'Ya tiene vale en Kepler. Falta recibirla aquí.';
    default:
      if (o.estado !== 'recibiendo') return null;
      return `${avanceEnPalabras(o.avance) ?? 'Se empezó a escanear.'}${o.vale ? '' : ' Falta que Compras capture su vale.'}`;
  }
}

/** «Te toca a ti», «Le toca a Juan Carlos P.», «Compras ya tiene el aviso». */
export function quienSigue(le: LeTocaA | null | undefined, avisada: boolean | undefined): string | null {
  switch (le?.a) {
    case 'tu': return 'Te toca a ti';
    case 'persona': return le.nombre ? `Le toca a ${le.nombre}` : null;
    case 'compras': return avisada ? 'Compras ya tiene el aviso' : 'Le toca a Compras';
    case 'recepcion': return 'Le toca a Recepción';
    case 'suite': return 'La Suite lo sigue intentando';
    default: return null;
  }
}

/** Desde cuándo no se mueve. `vieja`: se marca con un reloj, además de las palabras. */
export function desdeCuando(o: Pick<OcParaRecibir, 'estado' | 'motivo' | 'desde' | 'avance' | 'vale'>, ahora = Date.now()): { texto: string; vieja: boolean } | null {
  const t = o.desde ? deInstante(o.desde) : null;
  if (t == null) return null;
  const n = diasDesde(dia(t), ahora);
  if (o.estado === 'detenida') return { texto: `Detenida ${haceDias(n)}`, vieja: false };
  if (!o.avance?.escaneados) return { texto: `Con vale desde ${n <= 1 ? haceDias(n) : `el ${fechaCorta(dia(t))}`}`, vieja: n >= DIAS_QUIETA };
  return n >= DIAS_QUIETA ? { texto: `Sin moverse hace ${n} días`, vieja: true } : { texto: `Escaneada ${haceDias(n)} ${horaCorta(t)}`, vieja: false };
}

/** Qué se abre al tocarla. `cambiar` y `detenida` enseñan qué pasó; `recibir` abre la recepción. */
export type AlAbrir = 'recibir' | 'detenida' | 'hecha';
export function queSigue(o: Pick<OcParaRecibir, 'estado' | 'motivo' | 'avance'>, sinGuardar = false): { va: AlAbrir; boton: string } {
  if (sinGuardar && o.estado !== 'cancelada') return { va: 'recibir', boton: 'Seguir recibiendo' };
  if (o.estado === 'completada' || o.estado === 'cancelada') return { va: 'hecha', boton: 'Ver orden' };
  if (o.motivo === 'cambiar_de_orden') return { va: 'detenida', boton: 'Cambiar de orden' };
  if (o.estado === 'detenida' || o.motivo === 'espera_a_otra') return { va: 'detenida', boton: 'Ver qué pasó' };
  return { va: 'recibir', boton: o.avance?.escaneados ? 'Seguir recibiendo' : 'Recibir' };
}

/** A la derecha del proveedor. */
export function datoDeLaOrden(o: OcParaRecibir): string | null {
  if (o.estado === 'completada') return o.contra_lo_pedido ? `${num(o.contra_lo_pedido.llegaron)} de ${productosEnPalabras(o.contra_lo_pedido.pedidos)}` : productosEnPalabras(o.productos);
  if (o.estado === 'cancelada') return o.productos ? productosEnPalabras(o.productos) : null;
  if (o.estado === 'detenida') return null;
  if (o.estado === 'recibiendo') return o.avance ? `${num(o.avance.completos)} de ${productosEnPalabras(o.avance.productos)}` : productosEnPalabras(o.productos);
  if (o.estado === 'por_llegar') return o.productos ? productosEnPalabras(o.productos) : 'Sin productos';
  // Sin estado: la contestó el servidor anterior, mientras se despliega.
  return o.recibidos ? `${o.recibidos} de ${productosEnPalabras(o.productos)}` : 'Sin recibir';
}

/** El renglón de una por llegar: cuándo se pidió y en qué se distingue. */
export function pieDeLaOrden(o: OcParaRecibir): { pedida: string; vieja: boolean; pista: string | null } {
  return { pedida: pedidaHace(o), vieja: (o.dias ?? 0) > DIAS_DE_MUCHO, pista: o.pista ?? (o.estado === 'por_llegar' && !o.productos ? 'En Kepler no dice qué pide' : null) };
}

/** Si llegó lo que se pidió. Lo que no se puede comparar se dice: no se da por completo. */
export function comoLlego(c: ContraLoPedido | null | undefined): { texto: string; distinta: boolean } {
  if (!c) return { texto: 'Ya entró a Kepler', distinta: false };
  if (c.de_menos && c.de_mas) return { texto: 'Llegó de menos y de más', distinta: true };
  if (c.de_menos) return { texto: 'Llegó de menos', distinta: true };
  if (c.de_mas) return { texto: 'Llegó de más', distinta: true };
  if (c.sin_comparar) return { texto: `${productosEnPalabras(c.sin_comparar)} sin comparar`, distinta: false };
  return { texto: 'Llegó completa', distinta: false };
}

/** Lo pedido y lo que llegó, en cajas. `null` si algo no se cuenta en cajas completas o no se pudo comparar: no se suma a medias. */
export function cajasPedidasYLlegadas(o: Pick<OrdenDeEntradaDetalle, 'productos' | 'de_menos' | 'de_mas' | 'contra_lo_pedido'>): { pedidas: number; llegadas: number } | null {
  if (!o.contra_lo_pedido || o.contra_lo_pedido.sin_comparar) return null;
  const cajas = (c: CantidadPorContar | null): number => (c && c.kilos == null && !c.sueltas ? c.cajas : NaN);
  const distintos = [...(o.de_menos ?? []), ...(o.de_mas ?? [])];
  const ya = new Set(distintos.map((d) => d.sku));
  let [pedidas, llegadas] = [0, 0];
  for (const d of distintos) { pedidas += cajas(d.pedido_en); llegadas += cajas(d.llego_en); }
  for (const p of o.productos) if (!ya.has(p.sku)) { const n = cajas(p.cantidad); pedidas += n; llegadas += n; }
  return Number.isNaN(pedidas + llegadas) || !(pedidas + llegadas) ? null : { pedidas, llegadas };
}

/** «entrada 0001165», «en 4 entradas». */
export function suEntrada(o: Pick<OcParaRecibir, 'entrada' | 'entradas'>, conFecha = false): string | null {
  const cuando = conFecha && o.entrada?.fecha ? `entró el ${fechaCorta(o.entrada.fecha)}, ` : '';
  if ((o.entradas ?? 0) > 1) return `${cuando}en ${o.entradas} entradas`;
  return o.entrada ? `${cuando}entrada ${o.entrada.folio}` : null;
}

/** Por qué salió una orden al buscar; `folio` va resaltado. `null`: salió por su proveedor, que ya se ve. */
export function porQueSalio(o: Pick<OcParaRecibir, 'coincide' | 'entradas'>): { antes: string; documento: string; despues: string } | null {
  const c = o.coincide;
  if (!c) return null;
  const f = c.folio ?? '';
  if (c.con === 'compra' && f) return { antes: 'Salió porque su ', documento: 'OC', despues: ` es la ${f}` };
  if (c.con === 'vale' && f) return { antes: 'Salió porque su ', documento: 'vale', despues: ` es el ${f}` };
  if (c.con === 'entrada' && f) {
    return (o.entradas ?? 0) > 1 ? { antes: 'Salió porque una de sus ', documento: 'entradas', despues: ` es la ${f}` } : { antes: 'Salió porque su ', documento: 'entrada', despues: ` es la ${f}` };
  }
  return { antes: c.texto, documento: '', despues: '' };
}

// ── Cómo se agrupan ──────────────────────────────────────────────────────────

export interface GrupoDeOrdenes { titulo: string | null; ordenes: OcParaRecibir[] }

function agrupar(ordenes: readonly OcParaRecibir[], titulo: (o: OcParaRecibir) => string | null): GrupoDeOrdenes[] {
  const g: GrupoDeOrdenes[] = [];
  for (const o of ordenes) {
    const t = titulo(o);
    const ultimo = g.at(-1);
    if (ultimo && ultimo.titulo === t) ultimo.ordenes.push(o);
    else g.push({ titulo: t, ordenes: [o] });
  }
  return g;
}

/** Lo que se encontró, por estado. El servidor ya las manda en ese orden. */
export const porEstado = (ordenes: readonly OcParaRecibir[]): GrupoDeOrdenes[] => agrupar(ordenes, (o) => (o.estado ? NOMBRE_DEL_ESTADO[o.estado] : null));

/** Las completadas, por el día en que entraron. */
export const porDia = (ordenes: readonly OcParaRecibir[], ahora = Date.now()): GrupoDeOrdenes[] =>
  agrupar(ordenes, (o) => {
    if (!o.entrada) return null;
    const n = diasDesde(o.entrada.fecha, ahora);
    return n <= 0 ? 'Hoy' : n === 1 ? 'Ayer' : fechaCorta(o.entrada.fecha);
  });

/**
 * Las por llegar, con las de un mismo proveedor juntas: al llegar el camión hay que saber cuál de sus tres órdenes es. Las de un
 * proveedor con una sola van seguidas, sin título.
 */
export function porProveedor(ordenes: readonly OcParaRecibir[]): GrupoDeOrdenes[] {
  const llave = (o: OcParaRecibir): string => (o.proveedor_code || o.proveedor_nombre || o.folio).trim().toUpperCase();
  const juntas = new Map<string, OcParaRecibir[]>();
  for (const o of ordenes) juntas.set(llave(o), [...(juntas.get(llave(o)) ?? []), o]);
  const g: GrupoDeOrdenes[] = [];
  for (const os of juntas.values()) {
    const ultimo = g.at(-1);
    if (os.length > 1) g.push({ titulo: proveedorCorto(os[0].proveedor_nombre), ordenes: os });
    else if (ultimo && ultimo.titulo === null) ultimo.ordenes.push(os[0]);
    else g.push({ titulo: null, ordenes: [os[0]] });
  }
  return g;
}

export const textoSinOrdenes = (estado: EstadoDeLaOrden, distintas = false): string => {
  switch (estado) {
    case 'por_llegar': return 'No hay órdenes por llegar.';
    case 'recibiendo': return 'No se está recibiendo ninguna orden.';
    case 'detenida': return 'No hay órdenes detenidas.';
    case 'completada': return distintas ? `Ninguna llegó distinta a lo pedido en los últimos ${DIAS_DE_LAS_CERRADAS} días.` : `No hay órdenes completadas en los últimos ${DIAS_DE_LAS_CERRADAS} días.`;
    default: return `No hay órdenes canceladas en los últimos ${DIAS_DE_LAS_CERRADAS} días.`;
  }
};

/** Los motivos en que ya no se escanea: la recepción está cerrada, o Compras tiene que decidir. */
export const yaNoSeEscanea = (m: MotivoDeLaOrden | null | undefined): boolean => m === 'sin_vale' || m === 'por_escribir' || m === 'a_mano';
