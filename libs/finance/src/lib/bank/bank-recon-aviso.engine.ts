/**
 * `[CB.53]` — La lógica pura del disparador de conciliación **por aviso**: qué periodos tocar,
 * cuándo vale la pena correr y cómo se decide que no hay nada nuevo.
 *
 * Vive aparte del servicio para que el candado pueda ejercerla sin base de datos y sin worker.
 * El servicio sólo escucha, mide la firma y obedece lo que estas funciones deciden.
 */

/** Firma de un periodo: si no cambió, no hay nada nuevo que conciliar. */
export interface FirmaPeriodo {
  /** Movimientos de Kepler en la ventana del motor. */
  kepFilas: number;
  /** Última fecha efectiva vista del lado Kepler (`''` si no hay ninguna). */
  kepUltima: string;
  /** Suma de importes del lado Kepler, en centavos: cambia aunque el conteo no. */
  kepCentavos: number;
  /**
   * `[CB.62.30]` **Huella de la configuración de escritura** (`commercial.kepler_push_switch`): qué
   * sucursales están encendidas y con qué tope. ⛔ Sin esto, abrir un tope o encender una sucursal NO
   * despertaba al motor: la firma sólo miraba el DATO, y el dato no se había movido.
   */
  cfgHuella: string;
  /** Movimientos del estado de cuenta cargados para ese periodo. */
  bancoFilas: number;
  /** Último `updated_at` visto del lado banco (`''` si no hay ninguno). */
  bancoUltimo: string;
}

export const firmaVacia: FirmaPeriodo = {
  kepFilas: 0, kepUltima: '', kepCentavos: 0, bancoFilas: 0, bancoUltimo: '', cfgHuella: '',
};

/**
 * `[CB.62.32]` md5 de la cadena vacía. Es lo que devuelve la huella de la configuración cuando el agregado
 * **no vio ni una fila** — en prod, porque RLS la filtró por correr sin tenant. No es un estado: es una
 * medición fallida, y pasarla por una huella estable deja a `[CB.62.30]` sin efecto y en silencio.
 */
export const HUELLA_DE_CERO_FILAS = 'd41d8cd98f00b204e9800998ecf8427e';

/** `true` si la huella de la configuración no se pudo medir (nula, vacía, o md5 de cero filas). */
export function huellaNoMedida(huella: string | null | undefined): boolean {
  const h = String(huella ?? '').trim();
  return h === '' || h === HUELLA_DE_CERO_FILAS;
}

/** Texto comparable de una firma. Dos firmas iguales = el periodo no se movió. */
export function textoFirma(f: FirmaPeriodo): string {
  return [f.kepFilas, f.kepUltima, f.kepCentavos, f.bancoFilas, f.bancoUltimo, f.cfgHuella].join('|');
}

/**
 * ⭐ **Cuántos meses hacia atrás re-evaluar, y por qué no es uno solo.**
 *
 * El lado Kepler llega TARDE: medido en prod sobre octubre 2026, la captura de un movimiento de
 * tesorería tiene **mediana de 2 días a mitad de mes y 5 a principio, con máximo de 19**. O sea
 * que un documento con fecha del mes pasado puede aparecer hoy, y si sólo se re-evalúa el mes en
 * curso, ese movimiento **nunca encuentra a su pareja**: cuando por fin existe, su mes ya no se
 * vuelve a mirar.
 *
 * Por eso, hasta el día `diaCorte` del mes, también se re-evalúa el mes anterior. El default
 * (20) sale de ese máximo medido de 19 días, con un día de margen.
 *
 * ⚠️ Es una ventana **medida, no elegida**: si el lag de captura cambia, este número cambia con
 * él — y el día que alguien lo mueva, el candado de este archivo dice qué dejó de cubrirse.
 */
export function periodosAEvaluar(hoyMx: string, diaCorte = 20): string[] {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(hoyMx);
  if (!m) throw new Error(`fecha inválida: ${hoyMx} (se espera YYYY-MM-DD)`);
  const [, aa, mm, dd] = m;
  const actual = `${aa}-${mm}`;
  if (Number(dd) > diaCorte) return [actual];
  const anioN = Number(aa), mesN = Number(mm);
  const previo = mesN === 1
    ? `${anioN - 1}-12`
    : `${anioN}-${String(mesN - 1).padStart(2, '0')}`;
  return [actual, previo];
}

export type MotivoNoCorrer = 'apagado' | 'ya_corriendo' | 'sin_cambios' | 'sin_datos';

export interface Decision {
  correr: boolean;
  motivo: MotivoNoCorrer | 'cambio';
  /** Qué decir en el log: un motor que no corre y no lo dice es indistinguible de uno roto. */
  detalle: string;
}

/**
 * Decide si esta llegada de aviso merece una corrida.
 *
 * ⛔ Los cuatro `false` son distintos a propósito (`[CG.195]`): «apagado», «ya estoy corriendo»,
 * «nada cambió» y «no hay datos» se parecen desde afuera —el motor no escribe— y se diagnostican
 * de maneras opuestas. Un `return` mudo ya costó una ventana de 15 minutos en Caja General.
 */
export function decidirCorrida(ctx: {
  habilitado: boolean;
  corriendo: boolean;
  firma: FirmaPeriodo;
  ultimaFirma: string;
}): Decision {
  const nueva = textoFirma(ctx.firma);
  if (!ctx.habilitado) {
    return { correr: false, motivo: 'apagado', detalle: `apagado (ENABLE_BANK_RECON_AVISO≠true); la firma sería ${nueva}` };
  }
  if (ctx.corriendo) {
    return { correr: false, motivo: 'ya_corriendo', detalle: 'ya hay una corrida en curso; este aviso se descarta (la que corre ya verá el dato)' };
  }
  if (ctx.firma.kepFilas === 0 && ctx.firma.bancoFilas === 0) {
    return { correr: false, motivo: 'sin_datos', detalle: 'el periodo no tiene movimientos de ninguno de los dos lados' };
  }
  if (nueva === ctx.ultimaFirma) {
    return { correr: false, motivo: 'sin_cambios', detalle: `la firma no se movió desde la última corrida (${nueva})` };
  }
  return { correr: true, motivo: 'cambio', detalle: `firma ${ctx.ultimaFirma || '(ninguna)'} → ${nueva}` };
}

/**
 * `[CB.79]` **Los periodos que nombra un aviso de Bancos** (`bancos_movimientos`: una descarga o una carga del libro).
 *
 * Hasta CB.79 el oyente descartaba el contenido del aviso y sólo revisaba la ventana de `periodosAEvaluar` (el mes en
 * curso y, hasta el día 20, el anterior). Un periodo más viejo que recibía datos —un libro de septiembre vuelto a
 * subir, una descarga que cubre días de hace dos meses— nunca se conciliaba solo: para eso existía el botón
 * «Conciliar» (15 usos en 60 días, 12 de `superadmin`). Ahora esos periodos se suman a la ventana.
 *
 * Tolerante con lo que llega (Postel): un aviso sin JSON, sin `periodos` o con basura no rompe nada, sólo no suma
 * periodos. Estricto con lo que deja pasar: `YYYY-MM` con mes 01–12, sin repetidos, a lo más 24.
 */
export function periodosDelAviso(payload: string | null | undefined): string[] {
  if (!payload) return [];
  let crudo: unknown;
  try { crudo = JSON.parse(payload); } catch { return []; }
  const lista = (crudo as { periodos?: unknown } | null)?.periodos;
  if (!Array.isArray(lista)) return [];
  const validos = lista.filter((p): p is string => typeof p === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(p));
  return Array.from(new Set(validos)).slice(0, 24);
}

/**
 * `[CB.62.20]` **¿Escribe la Suite sus comisiones sin que nadie apriete?** Pedido por Edgar el 2026-12-03.
 *
 * ⛔⛔ **Dial PROPIO, y es la decisión de diseño que importa.** El oyente de conciliación escribe en
 * tablas NUESTRAS (`bank_recon_matches`); esto escribe en el **ERP vivo**. Que esté encendido conciliar
 * no puede implicar que se escriba en Kepler sin testigo: son dos permisos distintos y se piden aparte.
 *
 * ⛔ Alcanza **a los días `lista`**, que son documentos que la Suite arma de cero, y —desde el
 * **2026-12-04**— también a **terminar los gastos que capturó Finanzas**, con su dial aparte.
 *
 * ⭐ **El 2026-12-03 esto decía lo contrario** («terminar sigue necesitando que una persona apriete»)
 * y lo cambió Edgar al día siguiente: *«ya nada de botones; nosotros nos encargamos de que todas las
 * comisiones bancarias se escriban correctamente en Kepler»*. Gana la fecha más nueva. El riesgo que
 * motivaba el botón **no desapareció**: si Finanzas captura el mismo pago a mano en el minuto en que
 * el ODS va atrasado, el duplicado no lo atrapa ningún candado. Lo que cambió es quién lo asume, y se
 * cierra avisando a Finanzas, no con un botón que nadie apretaba.
 */
export interface DecisionEscrituraAuto {
  correr: boolean;
  motivo: 'corre' | 'apagado' | 'el_motor_no_corrio';
  detalle: string;
}

export function decidirEscrituraDeComisiones(e: {
  /** El dial propio (`ENABLE_COMISIONES_AUTO`), opt-in explícito. */
  auto: boolean;
  /** Si la conciliación de verdad corrió en este aviso. Sin dato nuevo no hay nada que escribir. */
  corrioElMotor: boolean;
}): DecisionEscrituraAuto {
  if (!e.auto) {
    return { correr: false, motivo: 'apagado', detalle: 'ENABLE_COMISIONES_AUTO no vale «true»' };
  }
  if (!e.corrioElMotor) {
    return { correr: false, motivo: 'el_motor_no_corrio', detalle: 'sin dato nuevo no hay comisiones nuevas que escribir' };
  }
  return { correr: true, motivo: 'corre', detalle: 'llegó dato nuevo y la escritura automática está encendida' };
}

/**
 * `[CB.62.24]` **Cuántos días hacia atrás mira el automatismo.**
 *
 * ⛔⛔ **El default de la propuesta son 14 días, y ése era el defecto.** Medido el 2026-12-04: el
 * automatismo llevaba corriendo con cada aviso y escribía `0 de 0` **siempre**, porque en los últimos
 * 14 días no quedaba ni un día `lista` — los 12 cargos listos ($611.97) estaban más atrás, y el
 * represamiento entero (98 días con algo mal, $57,862.13) vive entre el 29-oct y el 2-dic. Un motor
 * que corre bien sobre una ventana que no alcanza al trabajo es indistinguible de uno apagado, salvo
 * por el log — y el log decía `0 de 0`, que se lee como «no hay nada que hacer».
 *
 * El tope duro existe para que una variable mal escrita no mande a leer un año de descarga en cada
 * aviso: la propuesta recorre la descarga completa de la ventana y hoy tarda ~2 s por 60 días.
 */
export const COMISIONES_AUTO_DIAS_DEFAULT = 75;
export const COMISIONES_AUTO_DIAS_TOPE = 180;

export function diasDelAutomatismo(valor: string | undefined): number {
  const n = Number(String(valor ?? '').trim());
  if (!Number.isFinite(n) || n <= 0) return COMISIONES_AUTO_DIAS_DEFAULT;
  return Math.min(Math.floor(n), COMISIONES_AUTO_DIAS_TOPE);
}

/**
 * `[CB.62.29]` ⭐ **Por qué el motor no escribió nada.**
 *
 * ⛔ Hasta hoy el log decía `0 de 16 escritos · 16 no, con su motivo en el resultado` — y el resultado se
 * tiraba a la basura al terminar el método. El motivo existía y no lo leía nadie: averiguar por qué el
 * automatismo llevaba un día entero escribiendo cero costó medir prod a mano, cuando el proceso ya lo sabía.
 * *Cifra: eran 22 días listos frenados por un tope que contaba el carril equivocado; el log no lo dijo ni una vez.*
 *
 * Agrupa los motivos quitándoles lo que cambia por día (folios, importes, fechas, sucursal) para que el mismo
 * freno repetido 16 veces se lea como **un** renglón con su cuenta. Devuelve `''` cuando no hay motivos.
 */
export function motivosAgrupados(
  resultados: ReadonlyArray<{ estado: string; motivo?: string }>,
  cuantos = 4,
): string {
  const cuenta = new Map<string, number>();
  for (const r of resultados) {
    const m = String(r.motivo ?? '').trim();
    if (!m) continue;
    const clave = `${r.estado}: ${normalizarMotivo(m)}`;
    cuenta.set(clave, (cuenta.get(clave) ?? 0) + 1);
  }
  return [...cuenta.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, Math.max(1, cuantos))
    .map(([clave, n]) => `${clave} (${n})`)
    .join(' · ');
}

/**
 * Lo que vuelve comparables dos motivos que son el mismo freno: fuera folios, importes, fechas, conteos y el
 * número de sucursal. ⛔ Sin esto cada día es su propio motivo y el agrupado no agrupa nada.
 */
function normalizarMotivo(m: string): string {
  return m
    .replace(/\$\s?[\d,]+(?:\.\d+)?/g, '$X')
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, '<fecha>')
    .replace(/\bservidor \d{2}\b/g, 'servidor <NN>')
    .replace(/\bsucursal \d{2}\b/g, 'sucursal <NN>')
    // El código de acreedor de Kepler (`GB004`, `CC022`): el mismo freno en dos bancos es UN freno.
    .replace(/\b[A-Z]{2}\d{3,4}\b/g, '<acreedor>')
    .replace(/\b\d{5,}\b/g, '<folio>')
    .replace(/\b\d+\b/g, 'N')
    .slice(0, 140)
    .trim();
}

/**
 * `[CB.62.24]` **Si el automatismo también termina los gastos que capturó Finanzas.**
 *
 * Dial SEPARADO del de `generar`, y a propósito: `generar` arma documentos nuestros de cero, esto
 * **escribe pagos contra un documento que capturó otra área**. Son dos permisos distintos aunque hoy
 * los dos estén encendidos; separados, apagar uno no apaga el otro cuando algo salga mal.
 */
export function decidirTerminarDeFinanzas(e: {
  /** `ENABLE_COMISIONES_TERMINAR_AUTO`, opt-in explícito. */
  auto: boolean;
  corrioElMotor: boolean;
}): DecisionEscrituraAuto {
  if (!e.auto) {
    return { correr: false, motivo: 'apagado', detalle: 'ENABLE_COMISIONES_TERMINAR_AUTO no vale «true»' };
  }
  if (!e.corrioElMotor) {
    return { correr: false, motivo: 'el_motor_no_corrio', detalle: 'sin dato nuevo no hay gastos nuevos que terminar' };
  }
  return { correr: true, motivo: 'corre', detalle: 'llegó dato nuevo y terminar los gastos de Finanzas está encendido' };
}
