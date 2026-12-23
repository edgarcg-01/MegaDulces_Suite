// `[PDV.31]` La lógica de la caja de mostrador, en funciones puras: lo que el cajero teclea, el precio
// de cada renglón con su escalera de mayoreo, los totales con impuestos INCLUIDOS y el cobro.
// Sale del prototipo validado con Edgar (2026-11-02) y del anexo `FASE_PDV_ANEXO_CAJERO.md` §6.
// ⚠️ Es la caja de PRÁCTICA: el precio sale del verificador (lista + escalera de Kepler), no del motor
// único (PDV.11), y las promociones por cantidad no se aplican. Se declara en pantalla.

import type { MotivoGaveta } from '@megadulces/contracts/pos/protocolo-caja';

export interface EscalonCaja {
  desde: number;
  precio: number;
}

export interface LineaCaja {
  codigo: string;
  nombre: string;
  unidad: string;
  /** Precio de lista CON impuestos de la presentación elegida. */
  lista: number;
  escalera: EscalonCaja[];
  ivaPct: number;
  iepsPct: number;
  /** Se vende por peso: la cantidad admite decimales. */
  granel: boolean;
  cantidad: number;
  /**
   * `[PDV.MOS]` Lo que lleva el ticket de este mismo producto y presentación, sumando sus renglones: con eso se busca el
   * mayoreo. La pone {@link conMayoreo}; ausente = sólo este renglón.
   */
  cantidadPrecio?: number;
  /** Quitado: queda a la vista, tachado, con su motivo. Nada se borra. */
  quitado: { motivo: string; quien: string } | null;
  /** Las otras presentaciones del producto, para cambiar con F4. */
  presentaciones: { unidad: string; lista: number; escalera: EscalonCaja[] }[];
  /** El precio salió del RESPALDO (Kepler no contestó en vivo): `al` es de cuándo es ese respaldo. Ausente = en vivo. */
  respaldo?: { al: string | null } | null;
  /** `[PDV.AUT]` AUT.1 R2: de dónde salió su precio; viaja al libro. Ausente en un renglón armado antes = no se sabe. */
  precioDe?: PrecioDe | null;
}

/**
 * `[PDV.AUT]` AUT.1 R2 — De qué copia salió el precio de un renglón, para que el libro lo diga. `copia` = la copia de
 * precios del equipo (la de cobrar, o el respaldo si la central no contestó), con `copia_al`, la hora en que la central
 * la armó; `central` = la consulta en vivo, sin copia. Una copia sin hora se dice `null`, nunca se inventa.
 */
export interface PrecioDe { fuente: 'copia' | 'central'; copia_al: string | null }

export function precioDeOrigen(origen: 'live' | 'respaldo' | 'equipo', snapshotAl: string | null | undefined): PrecioDe {
  return origen === 'live' ? { fuente: 'central', copia_al: null } : { fuente: 'copia', copia_al: snapshotAl ?? null };
}

export interface PrecioRenglon {
  precio: number;
  lista: number;
  /** El escalón que aplica, o null si se cobra la lista. */
  escalon: EscalonCaja | null;
  /** El siguiente escalón, para el «lleva N más». */
  siguiente: EscalonCaja | null;
}

export const r2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;
/** Kilos a gramos exactos: sumar 0.1 + 0.2 kg no deja 0.30000000000000004. */
export const r3 = (n: number): number => Math.round((n + Number.EPSILON) * 1000) / 1000;

/** Con cuánto se busca el escalón de mayoreo: lo que suma el ticket de ese producto, o el renglón si va solo. */
export const cantidadParaPrecio = (l: Pick<LineaCaja, 'cantidad' | 'cantidadPrecio'>): number => l.cantidadPrecio ?? l.cantidad;

/**
 * `[PDV.MOS]` El mayoreo se gana con lo que el cliente lleva, no con cómo se escaneó: dos bolsas de 0.500 kg del mismo
 * producto son 1.000 kg. Antes cada renglón buscaba su escalón solo, y la caja cobraba de más (pruebas del 2026-12-22).
 * Suma los renglones vivos del mismo código y presentación; no los junta: cada pesada sigue en su renglón.
 */
export function conMayoreo(lineas: readonly LineaCaja[]): LineaCaja[] {
  const llave = (l: LineaCaja) => l.codigo + '|' + l.unidad;
  const suma = new Map<string, number>();
  for (const l of lineas) if (!l.quitado) suma.set(llave(l), r3((suma.get(llave(l)) ?? 0) + l.cantidad));
  return lineas.map((l) => {
    const { cantidadPrecio: _antes, ...solo } = l;
    const total = suma.get(llave(l));
    return l.quitado || total === undefined || total === l.cantidad ? solo : { ...solo, cantidadPrecio: total };
  });
}

export function precioRenglon(l: Pick<LineaCaja, 'lista' | 'escalera' | 'cantidad' | 'cantidadPrecio'>): PrecioRenglon {
  const lleva = cantidadParaPrecio(l);
  const esc = [...l.escalera].sort((a, b) => a.desde - b.desde);
  let escalon: EscalonCaja | null = null;
  for (const e of esc) if (lleva >= e.desde) escalon = e;
  const siguiente = esc.find((e) => lleva < e.desde) ?? null;
  return { precio: escalon ? escalon.precio : l.lista, lista: l.lista, escalon, siguiente };
}

export function importeRenglon(l: LineaCaja): number {
  return l.quitado ? 0 : r2(l.cantidad * precioRenglon(l).precio);
}

export interface TotalesCaja {
  total: number;
  iva: number;
  ieps: number;
  ahorro: number;
  articulos: number;
  renglones: number;
}

/** Impuestos INCLUIDOS en el precio al público: la parte de impuesto es importe × tasa ÷ (1 + tasa). */
export function totalesCaja(lineas: LineaCaja[]): TotalesCaja {
  let total = 0, iva = 0, ieps = 0, ahorro = 0, articulos = 0, renglones = 0;
  for (const l of lineas) {
    if (l.quitado) continue;
    const p = precioRenglon(l);
    const imp = r2(l.cantidad * p.precio);
    total += imp;
    // [PDV.SEG] Por ley (LIVA art. 18) el IEPS va sobre el precio sin impuestos y el IVA sobre el precio + IEPS: con las dos
    // tasas, base = importe / (1 + IVA) / (1 + IEPS). Antes cada uno se sacaba del importe completo y el IEPS salía de más
    // (00 con IVA 16 e IEPS 8: 7.41 en vez de 6.39). Con un solo impuesto, la cuenta es la misma de siempre.
    const base = imp / (1 + (l.ivaPct || 0) / 100) / (1 + (l.iepsPct || 0) / 100);
    if (l.iepsPct) ieps += (base * l.iepsPct) / 100;
    if (l.ivaPct) iva += (base * (1 + (l.iepsPct || 0) / 100) * l.ivaPct) / 100;
    ahorro += r2(l.cantidad * (p.lista - p.precio));
    articulos += l.granel ? 1 : l.cantidad;
    renglones++;
  }
  return { total: r2(total), iva: r2(iva), ieps: r2(ieps), ahorro: r2(ahorro), articulos: r2(articulos), renglones };
}

export type Comando =
  | { tipo: 'vacio' }
  | { tipo: 'codigo'; codigo: string; cantidad: number; conCantidad: boolean; comaDeMiles?: string }
  /** `cantidad`: el peso o las piezas tecleadas antes del nombre (`1.58*palomita`); ausente = 1. */
  | { tipo: 'texto'; texto: string; cantidad?: number; comaDeMiles?: string }
  | { tipo: 'invalido'; razon: string };

/**
 * La línea de comandos: `código`, `5*código` (cantidad antes del código, como en caja de
 * supermercado), `1.884*código` (peso) o letras (buscar por nombre). Liberal en la FORMA: tolera
 * espacios, la coma decimal y el peso sin el cero de adelante («.133», como lo marca la báscula: 133 gramos);
 * nunca adivina el significado.
 */
export function leerComando(entrada: string): Comando {
  const v = entrada.trim().replace(/\s+/g, ' ');
  if (!v) return { tipo: 'vacio' };
  if (/[a-zñáéíóú]/i.test(v)) {
    // `[PDV.CLI]` El peso o las piezas también van antes del nombre: `1.58*palomita` busca «palomita» y entra con 1.58.
    const p = v.match(/^(\d*[.,]\d+|\d+)\s*\*\s*(.+)$/);
    if (p && /[a-zñáéíóú]/i.test(p[2])) {
      const cantidad = Number(p[1].replace(',', '.'));
      if (!(cantidad > 0)) return { tipo: 'invalido', razon: 'La cantidad debe ser mayor que cero.' };
      return { tipo: 'texto', texto: p[2].trim(), cantidad, ...comaDeMiles(p[1]) };
    }
    return { tipo: 'texto', texto: v };
  }
  const m = v.replace(/\s/g, '').match(/^(\d*[.,]\d+|\d+)\*(\d+)$/);
  if (m) {
    const cantidad = Number(m[1].replace(',', '.'));
    if (!(cantidad > 0)) return { tipo: 'invalido', razon: 'La cantidad debe ser mayor que cero.' };
    return { tipo: 'codigo', codigo: m[2], cantidad, conCantidad: true, ...comaDeMiles(m[1]) };
  }
  if (/^\d+$/.test(v)) return { tipo: 'codigo', codigo: v, cantidad: 1, conCantidad: false };
  return { tipo: 'invalido', razon: `No entiendo «${v}». Escanea, teclea el código o cantidad*código.` };
}

/**
 * `[PDV.SEG]` «1,000» con una coma y tres dígitos detrás: a granel es un peso (1.000 kg, como «1,884»), pero en piezas no
 * puede ser 1.000, y en el cobro «1,000» es mil. La prueba de romper del 2026-12-17 metió «1,000*código» como UNA pieza.
 * Se marca para que la caja pregunte cuando el producto va por pieza, en vez de adivinar.
 */
function comaDeMiles(cantidad: string): { comaDeMiles?: string } {
  return /^\d+,\d{3}$/.test(cantidad) ? { comaDeMiles: cantidad } : {};
}

/** `[PDV.MOS]` El peso solo, sin código (para sumarlo con «+» a un renglón a granel): «.250», «0,5», «1.884»; null si no es un peso. */
export function leerPeso(entrada: string): number | null {
  const v = entrada.trim().replace(/\s/g, '');
  if (!/^(\d*[.,]\d+|\d+)$/.test(v)) return null;
  const n = Number(v.replace(',', '.'));
  return n > 0 ? n : null;
}

/**
 * `[PDV.MOS]` Desde aquí un peso de mostrador se pregunta antes de entrar: «500*código» casi siempre son 500 gramos, y
 * entraba como 500 kg (pruebas del 2026-12-22). No se convierte solo: la caja pregunta, y repetirlo igual lo confirma.
 */
export const PESO_QUE_SE_PREGUNTA_KG = 50;
export const pesoDudoso = (kg: number): boolean => kg >= PESO_QUE_SE_PREGUNTA_KG;
/** «500» leído como gramos y escrito como lo pide la caja: «.500». */
export const comoGramos = (n: number): string => r3(n / 1000).toFixed(3).replace(/^0/, '');

/**
 * `[PDV.MOS]` Más piezas que esto en una denominación no es un conteo, es un código escaneado: en las pruebas del
 * 2026-12-22 un código entró como 18,022 billetes de $1,000.
 */
export const PIEZAS_MAXIMAS = 2000;

/** Importe tecleado en el cobro: acepta «1,250.50» y «250»; null si no es un importe. */
export function leerImporte(entrada: string): number | null {
  const v = entrada.trim().replace(/[$\s]/g, '').replace(/,(?=\d{3}(\D|$))/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(v)) return null;
  return Number(v);
}

/**
 * Límite de cambio: si lo recibido pasa el saldo por $1,000 o más, siempre sobraría un billete. Caza
 * el error clásico de teclear un código y luego F12 («$33,061.00 recibidos»).
 */
export const LIMITE_CAMBIO = 1000;
export function errorEfectivo(recibido: number, saldo: number): string | null {
  if (!(recibido > 0)) return 'Teclea el importe recibido.';
  if (recibido - saldo >= LIMITE_CAMBIO) return `¿Recibiste ${pesos(recibido)}? Es $1,000 o más arriba de lo que falta. Si era un código, presiona Esc.`;
  return null;
}

export const pesos = (n: number): string =>
  '$' + r2(n).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Corrección inmediata: el último renglón ESCANEADO, hace menos de 15 s, se corrige sin supervisor, y sólo hasta lo que
 * ese escaneo agregó (`pendiente`). `[PDV.SEG]` En la prueba de romper del 2026-12-17 la ventana se reabría con cada «+»,
 * y «+» y luego «−» quitaba cualquier renglón sin supervisor. Ahora sólo el escaneo la abre, y no alcanza para más de lo
 * que ese escaneo puso.
 */
export const VENTANA_CORRECCION_MS = 15_000;
export interface UltimoEscaneo { indice: number; en: number; pendiente?: number }
export function esCorreccionInmediata(ultimo: UltimoEscaneo | null, indice: number, ahora: number): boolean {
  return !!ultimo && ultimo.indice === indice && ahora - ultimo.en < VENTANA_CORRECCION_MS && (ultimo.pendiente ?? 1) > 0;
}

export const MOTIVOS_QUITAR = [
  'El cliente ya no lo quiere',
  'Se escaneó de más',
  'Producto dañado o caducado',
  'El precio no coincide con la etiqueta',
] as const;

// ── Gaveta (cajón de dinero) por la impresora de tickets, ESC/POS ──

/**
 * Lo que la caja sabe de la gaveta. `sin_sensor` y `desconectada` NO son «cerrada»: la caja no sabe
 * y lo dice (ADR-056); en esos dos estados no puede impedir cobrar con la gaveta abierta.
 */
export type EstadoGaveta = 'cerrada' | 'abierta' | 'sin_sensor' | 'desconectada';

/** ESC p m t1 t2: pulso al conector del cajón (m=0 pin 2, m=1 pin 5), 50 ms encendido y 500 ms apagado. */
export const escPosAbrirGaveta = (pin: 0 | 1 = 0): Uint8Array => Uint8Array.of(0x1b, 0x70, pin, 0x19, 0xfa);
/** DLE EOT 1: estado de la impresora en tiempo real (contesta aunque esté imprimiendo). */
export const ESC_POS_ESTADO = Uint8Array.of(0x10, 0x04, 0x01);

/**
 * Lee la respuesta a DLE EOT 1. El byte trae bits fijos (0 y 7 en 0, 1 y 4 en 1): si no los trae no
 * es la respuesta y se ignora. El bit 2 es el NIVEL del pin 3 del conector, y qué nivel significa
 * «abierta» depende del cajón; por eso se calibra (ver {@link calibrarGaveta}).
 */
export function leerEstadoGaveta(byte: number, nivelCerrada: boolean): 'cerrada' | 'abierta' | null {
  if ((byte & 0x93) !== 0x12) return null;
  return ((byte & 0x04) !== 0) === nivelCerrada ? 'cerrada' : 'abierta';
}

/**
 * Calibración por CICLO: se lee el nivel, se manda el pulso y se vuelve a leer. Si el pulso cambió el
 * nivel, el de antes era «cerrada». Si no lo cambió, no se sabe nada (la gaveta ya estaba abierta, o
 * el cajón no trae sensor) y no se calibra: suponer «estaba cerrada» invertía todo, y una gaveta
 * abierta se leía cerrada justo cuando hay que impedir el cobro.
 */
export function calibrarGaveta(antes: number, despues: number | null): { nivelCerrada: boolean } | 'sin_cambio' {
  if (despues === null || ((antes ^ despues) & 0x04) === 0) return 'sin_cambio';
  return { nivelCerrada: (antes & 0x04) !== 0 };
}

/** La orden de abrir que la caja mandó por última vez: el motivo y cuándo (ms). */
export interface OrdenGaveta { motivo: Exclude<MotivoGaveta, 'sin_orden'>; at: number }

/** Del pulso al cambio de nivel se vieron ~1.3 s en Yurécuaro; una apertura que llega después ya no es de esa orden. */
export const VENTANA_ORDEN_GAVETA_MS = 3000;

/**
 * `[PDV.VAL]` V1 — Si un cambio de estado de la gaveta es una APERTURA que va al libro, y por qué. Sólo cuenta el paso
 * de `cerrada` a `abierta`: de `sin_sensor` a `abierta` es la impresora que volvió a contestar, no una apertura nueva
 * (salvo la calibración, que abre justo al conectar). Una apertura sin orden de la caja en la ventana es `sin_orden`.
 */
export function aperturaDeGaveta(antes: EstadoGaveta, despues: EstadoGaveta, orden: OrdenGaveta | null, ahora: number): MotivoGaveta | null {
  if (despues !== 'abierta' || antes === 'abierta') return null;
  const vigente = orden && ahora - orden.at >= 0 && ahora - orden.at <= VENTANA_ORDEN_GAVETA_MS ? orden : null;
  if (antes === 'cerrada') return vigente ? vigente.motivo : 'sin_orden';
  return vigente?.motivo === 'calibracion' ? 'calibracion' : null;
}

/** Con la gaveta abierta no se cobra: primero se entrega el cambio y se cierra. */
export function bloqueoPorGaveta(estado: EstadoGaveta): string | null {
  return estado === 'abierta' ? 'Cierra la gaveta para cobrar.' : null;
}

/**
 * `[PDV.SEG]` G1 — ¿El sensor de la gaveta sigue vivo? Después de cada apertura que mandó la caja se revisa si el sensor
 * la vio. Una apertura que no ve puede ser un cajón trabado; DOS seguidas, el sensor o su cable (medido el 2026-12-18:
 * la gaveta abría y la Star seguía diciendo «cerrada»). Una que sí ve lo restablece.
 */
export const FALLAS_PARA_SENSOR_CAIDO = 2;
export function sensorTrasOrden(fallos: number, confirmo: boolean): { fallos: number; caido: boolean } {
  const f = confirmo ? 0 : fallos + 1;
  return { fallos: f, caido: f >= FALLAS_PARA_SENSOR_CAIDO };
}

/** La gaveta se abre al cerrar un ticket sólo si entró o salió efectivo; con tarjeta o transferencia no hay nada que guardar. */
export function abreGavetaAlCobrar(pagos: readonly { forma: string }[]): boolean {
  return pagos.some((p) => p.forma === 'Efectivo');
}

/**
 * `[PDV.CLI]` Las teclas que la caja atiende con el ticket ya cobrado (F8, el retiro, se atiende antes y en ambos estados).
 * F5 empieza el siguiente ticket con su cliente: antes se ignoraba sin avisar y obligaba a escanear primero un producto.
 */
export function teclaTrasCobrar(k: string): 'imprimir' | 'cliente' | null {
  if (k === 'F9') return 'imprimir';
  if (k === 'F5') return 'cliente';
  return null;
}

// ── El turno de Kepler que arquea la caja ──

/** Lo mínimo de un turno de Kepler que la caja necesita para elegirlo (es un subconjunto de `Turno` de arqueo.service). */
export interface TurnoElegible { warehouse_code: string; caja: string; folio: string; business_date: string; cajero_code: string | null; abierto: boolean }

export type EleccionTurno<T> = { tipo: 'uno'; turno: T } | { tipo: 'ninguno' } | { tipo: 'varios'; turnos: T[] };

/**
 * `[PDV.R0]` (punto 1 de la auditoría del 2026-12-12) El turno al que la caja le guarda un retiro o un corte.
 *
 * Antes se tomaba «el primer abierto, o si no el primero», y el servidor lista del MÁS VIEJO al más nuevo e incluye los
 * abiertos de cualquier fecha (SM.37): con un turno colgado desde enero, el retiro de hoy quedaba a su nombre; sin
 * ninguno abierto, en el cerrado más viejo de la semana. Ahora:
 *  · sólo turnos ABIERTOS de la sucursal y de HOY; los de AYER sólo si no hay ninguno de hoy y es de madrugada
 *    (antes de las {@link HORA_FIN_MADRUGADA}): la caja que cruzó la medianoche sigue entrando, y el turno que alguien
 *    dejó colgado ayer no se lleva el retiro de hoy (hallazgo de la revisión del 2026-12-12);
 *  · si hay de quien está en la caja, sólo los suyos;
 *  · si queda exactamente uno, ése; si no queda ninguno o quedan varios, la caja NO elige: lo dice y manda a Arqueo de
 *    Tienda, donde la persona escoge el turno.
 */
export function elegirTurnoDeCaja<T extends TurnoElegible>(turnos: readonly T[], sucursal: string | null, yo: string, hoy: string, horaMx: number): EleccionTurno<T> {
  if (!sucursal) return { tipo: 'ninguno' };
  const ayer = diaAnterior(hoy);
  const delDia = (d: string) => turnos.filter((t) => t.warehouse_code === sucursal && t.abierto && t.business_date.slice(0, 10) === d);
  const deHoy = delDia(hoy);
  const abiertos = deHoy.length ? deHoy : horaMx < HORA_FIN_MADRUGADA ? delDia(ayer) : [];
  const mio = (t: T) => (t.cajero_code || '').trim().toUpperCase() === yo.trim().toUpperCase();
  const candidatos = abiertos.some(mio) ? abiertos.filter(mio) : abiertos;
  if (candidatos.length === 1) return { tipo: 'uno', turno: candidatos[0] };
  return candidatos.length ? { tipo: 'varios', turnos: candidatos } : { tipo: 'ninguno' };
}

/** La operación del mostrador arranca a las 6 (plan PDV §1): antes de eso, un turno de ayer todavía es la noche anterior. */
export const HORA_FIN_MADRUGADA = 6;

/** `YYYY-MM-DD` del día anterior, sin zona (aritmética de calendario sobre la fecha ya en hora de México). */
function diaAnterior(ymd: string): string {
  const d = new Date(ymd + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** «hace 25 min», «hace 6 h», «hace 2 días»: la edad de un respaldo de precios. Sin fecha se dice, no se inventa. */
export function edadTexto(iso: string | null | undefined, ahora: number): string {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return 'fecha desconocida';
  const min = Math.max(0, Math.round((ahora - t) / 60_000));
  if (min < 60) return 'hace ' + min + ' min';
  const h = Math.round(min / 60);
  return h < 48 ? 'hace ' + h + ' h' : 'hace ' + Math.round(h / 24) + ' días';
}

/**
 * `[PDV.CLI]` Cuando un producto entra al ticket, el aviso del escaneo anterior («No encontrado», «Sin resultados»…) ya
 * no aplica y se quita; antes se quedaba en pantalla junto al producto que sí entró. Un aviso que no salió de un escaneo
 * (la gaveta abierta, la impresión) se queda.
 */
export function avisoTrasEntrar<A extends { escaneo?: boolean }>(a: A | null): A | null {
  return a?.escaneo ? null : a;
}

/**
 * `[PDV.CLI]` El conteo por piezas (fondo, retiro, corte) se puede corregir: con ↑ ↓ o un clic se vuelve a otra
 * denominación. Al dar Enter, el conteo salta a la siguiente que falta contar; `total` = ya están todas.
 */
export function siguienteSinContar(vals: readonly (number | undefined)[], desde: number, total: number): number {
  for (let j = desde + 1; j < total; j++) if (vals[j] === undefined) return j;
  return total;
}

/** `[PDV.CLI]` La denominación a la que lleva ↑ (−1) o ↓ (+1); `total` es el paso de confirmar. */
export function moverConteo(i: number, total: number, dir: -1 | 1): number {
  return Math.min(Math.max(i + dir, 0), total);
}
