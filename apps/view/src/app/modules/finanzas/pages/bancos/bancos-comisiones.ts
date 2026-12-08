import type { BloqueComisionPorRevisar, CargoComision, DiaComision, LatidoDelMotor, PropuestaComisiones } from '../../bank.service';
import type { MetricStripItem } from '../../../../shared/components/metric-strip/metric-strip.component';

/**
 * `[CB.62]` La vista «Comisiones» de Bancos, sin Angular: qué va en cada montón y en qué orden, para probarlo
 * solo. La pregunta que contesta, desde el rediseño del 2026-12-01 (`[CB.62.15]`, abajo):
 * **¿dónde está atorada la comisión de la terminal, y de quién depende?**
 *
 * El reparto es el MISMO del resumen de la API (`resumen`), y los montones no se enciman:
 *   la Suite los escribe · Finanzas los termina · esperan a la sucursal · hay que mirarlos (+ los ya cerrados).
 * Las cifras salen del resumen; las filas, de los días y bloques. Un día o bloque cuyos cargos ya tienen
 * todos su pago en Kepler no es trabajo de nadie y no sale en ninguna lista.
 */

/** Los depósitos que la sucursal aún no captura, juntos por cuenta: el banco no dice de qué sucursal son. */
export interface FilaEspera { cuenta: string; banco: string; depositos: number; cargos: number; total: number; desde: string }

/** Algo que no se escribe y no se adivina, con su porqué. */
export interface FilaRevisar {
  clave: string;
  /** La sucursal sólo se conoce si el depósito ya está en Kepler. */
  sucursal: string | null;
  banco: string;
  cuenta: string | null;
  fecha: string;
  cargos: number;
  total: number;
  motivo: string;
  /** El día, si lo hay, para abrir su detalle. */
  dia: DiaComision | null;
}

export interface VistaComisiones {
  listos: DiaComision[];
  medias: DiaComision[];
  espera: FilaEspera[];
  revisar: FilaRevisar[];
}

const cent = (n: number): number => Math.round(Number(n) * 100);
const sinPago = (cs: readonly CargoComision[]): CargoComision[] => cs.filter((c) => !c.kepler_pago);
/** Igual que la API (`gasto_capturado_sin_pago`): «a medias» es el día con una solicitud o gasto de Finanzas. */
// `[CB.62.48]` Se llamaba `conGastoDeFinanzas` y no podía saberlo: el gasto puede ser de la Suite
// (5 de 13 días, medido el 2026-12-07). El criterio no cambia —hay un gasto capturado—; el nombre deja de afirmar.
const conGastoCapturado = (d: DiaComision): boolean => d.cargos.some((c) => c.kepler_gasto);
/** Lo más reciente primero: lo que la persona viene a buscar es lo que acaba de llegar. */
const porDiaDesc = (a: DiaComision, b: DiaComision): number =>
  b.dia_venta.localeCompare(a.dia_venta) || a.sucursal.localeCompare(b.sucursal) || a.banco.localeCompare(b.banco);

export function vistaDeComisiones(p: PropuestaComisiones): VistaComisiones {
  const listos = p.dias.filter((d) => d.estado === 'lista').sort(porDiaDesc);
  const medias = p.dias.filter((d) => d.estado === 'parcial' && conGastoCapturado(d) && sinPago(d.cargos).length).sort(porDiaDesc);

  const porCuenta = new Map<string, FilaEspera>();
  for (const b of p.por_revisar.filter((x) => x.espera)) {
    const f = porCuenta.get(b.deposito.cuenta) ?? { cuenta: b.deposito.cuenta, banco: b.deposito.banco, depositos: 0, cargos: 0, total: 0, desde: b.deposito.fecha };
    f.depositos++;
    f.cargos += b.cargos.length;
    f.total = (cent(f.total) + b.cargos.reduce((s, c) => s + cent(c.importe), 0)) / 100;
    if (b.deposito.fecha < f.desde) f.desde = b.deposito.fecha;
    porCuenta.set(b.deposito.cuenta, f);
  }
  const espera = [...porCuenta.values()].sort((a, b) => b.cargos - a.cargos || a.cuenta.localeCompare(b.cuenta));

  const fila = (clave: string, x: { sucursal: string | null; banco: string; cuenta: string | null; fecha: string; motivo: string; dia: DiaComision | null }, cs: readonly CargoComision[]): FilaRevisar =>
    ({ clave, ...x, cargos: cs.length, total: cs.reduce((s, c) => s + cent(c.importe), 0) / 100 });
  const revisar: FilaRevisar[] = [
    // El día con pagos sueltos de Finanzas pero sin su gasto, el que Finanzas tiene con otros importes (candado 3) o
    // el que el armador rechazó. Cuentan sus cargos SIN pago: los pagados ya son de «con su pago en Kepler».
    ...p.dias.filter((d) => (d.estado === 'parcial' && !conGastoCapturado(d) && sinPago(d.cargos).length) || d.estado === 'rechazada')
      .map((d) => fila(`d|${d.sucursal}|${d.dia_venta}|${d.acreedor}`, { sucursal: d.sucursal, banco: d.banco, cuenta: null, fecha: d.dia_venta, motivo: d.motivos.join(' · '), dia: d }, sinPago(d.cargos))),
    // El depósito viejo sin capturar o con un día de venta ilegible; si Finanzas ya pagó todos sus cargos, no es trabajo.
    ...p.por_revisar.filter((b) => !b.espera && sinPago(b.cargos).length)
      .map((b: BloqueComisionPorRevisar) => fila(`b|${b.deposito.id}`, { sucursal: null, banco: b.deposito.banco, cuenta: b.deposito.cuenta, fecha: b.deposito.fecha, motivo: b.motivo, dia: null }, sinPago(b.cargos))),
    ...p.huerfanos.filter((c) => !c.kepler_pago)
      .map((c) => fila(`h|${c.id}`, { sucursal: null, banco: '', cuenta: c.cuenta, fecha: c.fecha, motivo: 'cargo de tarjeta sin el depósito de su terminal antes en la descarga', dia: null }, [c])),
  ].sort((a, b) => b.fecha.localeCompare(a.fecha) || b.total - a.total);

  return { listos, medias, espera, revisar };
}

/**
 * `[CB.62.41]` **La línea del motor, donde antes estaba el botón.**
 *
 * ⛔⛔ Retirar «Generar en Kepler» (D6, Edgar 2026-12-07: *«que todo sea 100 % automático»*) deja un hueco
 * peor que el botón si no se llena: una pantalla sin una sola acción, que no dice quién hace el trabajo, se
 * lee como abandonada — y quien la mire va a suponer que nadie está escribiendo nada. Lo que va en su lugar
 * no es un rótulo tranquilizador: es **cuándo corrió el motor y qué publicó**.
 *
 * ⭐ **La nota del motor viaja ENTERA y no se resume.** `latirCron` marca `ok` cuando el job acepta que cero
 * es legítimo, así que un `ok` con cero escritos **no distingue** «no había nada» de «había 13 y ninguno se
 * pudo». Medido en prod el 2026-12-07 10:01: los dos trabajos dicen `ok` con 0 filas y sólo la nota separa
 * los dos casos. Recortarla acá sería afirmar que lo que quedó fuera no importaba.
 */
export type TonoDelMotor = 'vivo' | 'nunca' | 'rojo';

export interface TestigoDelMotor {
  /** `vivo` corrió y terminó bien · `rojo` corrió y falló · `nunca` no hay latido: NO MEDIDO. */
  tono: TonoDelMotor;
  /** La frase corta: qué hizo la última vez. */
  titulo: string;
  /** Lo que el motor publicó, completo. `null` si no dejó nota. */
  nota: string | null;
  /** Cuándo corrió, en ISO, para la pastilla de edad. `null` si nunca. */
  ultima: string | null;
}

/** Cuántas filas escribió, dicho como lo diría una persona. */
function cuantasEscribio(n: number, unidad: 'dia' | 'gasto'): string {
  if (n <= 0) return unidad === 'dia' ? 'no escribió ninguno' : 'no terminó ninguno';
  const q = unidad === 'dia' ? (n === 1 ? 'día' : 'días') : (n === 1 ? 'gasto' : 'gastos');
  return `escribió ${n} ${q}`;
}

export function testigoDelMotor(l: LatidoDelMotor | null | undefined, unidad: 'dia' | 'gasto'): TestigoDelMotor {
  // ⛔ Sin latido NO se dibuja una corrida en cero: «nunca corrió» y «corrió y no escribió» son cosas
  // distintas, y la segunda es normal mientras la primera significa que nada se va a escribir solo.
  if (!l?.medido || !l.ultima) {
    return {
      tono: 'nunca',
      titulo: 'El motor no ha corrido: nada se va a escribir solo. Avisa a Sistemas.',
      nota: null, ultima: null,
    };
  }
  if (!l.ok) {
    return { tono: 'rojo', titulo: 'La última corrida del motor falló.', nota: l.error ?? l.nota, ultima: l.ultima };
  }
  return { tono: 'vivo', titulo: `El motor corrió y ${cuantasEscribio(l.escritos, unidad)}.`, nota: l.nota, ultima: l.ultima };
}

/**
 * Cuando Finanzas capturó el pago con unos centavos de diferencia (ajusta un pago para que le cuadre el IVA del
 * gasto), el detalle lo dice en vez de esconderlo: «Finanzas capturó $55.29, 1 ¢ menos que el banco». `null` si el
 * pago es exacto o no hay pago.
 */
export function textoDeAjuste(c: Pick<CargoComision, 'importe' | 'kepler_pago' | 'kepler_ajuste_centavos'>): string | null {
  const a = c.kepler_ajuste_centavos;
  if (!c.kepler_pago || !a) return null;
  const capturado = (Math.round(Number(c.importe) * 100) + a) / 100;
  return `Finanzas capturó $${capturado.toFixed(2)}, ${Math.abs(a)} ¢ ${a < 0 ? 'menos' : 'más'} que el banco`;
}

/**
 * `[CB.62.9]` **De qué terminal es el cargo**, en el idioma de la persona. El banco dice `CREDITO`, `TDC INTER`
 * o `NAL. AMEX`; la pantalla dice crédito, internacional o AMEX nacional. `null` sólo en un cargo huérfano.
 */
const CLASES: Record<string, string> = {
  CREDITO: 'crédito', DEBITO: 'débito', INTER: 'internacional',
  AMEX_NAL: 'AMEX nacional', AMEX_INTL: 'AMEX internacional', BTE: 'Banorte', OTRA: 'sin clasificar',
};

export function textoDeTerminal(c: Pick<CargoComision, 'terminal' | 'clase'>): string | null {
  if (!c.terminal) return null;
  const clase = CLASES[String(c.clase ?? '').toUpperCase()] ?? String(c.clase ?? '').toLowerCase();
  return clase ? `terminal ${c.terminal} · ${clase}` : `terminal ${c.terminal}`;
}

/**
 * `[CB.62.9]` **La comisión como lo que es: un porcentaje de una venta.** Medida en noviembre, la tasa es
 * 2.010 % en crédito y 1.689 % en débito en las 7 terminales, y sólo 4 bloques de 594 se salen (±0.02 pp, $1.45
 * en total). Por eso NO sube a cifra de cabecera: una cifra que siempre dice lo mismo es ruido. Va en el detalle
 * del día, para que el importe se pueda leer, y lo que se destaca es cuando se sale.
 *
 * ⛔ `null` cuando no se midió la venta (ningún cargo del día trae su depósito): no se dibuja un 0 %.
 */
export function tasaDelDia(d: Pick<DiaComision, 'venta' | 'total' | 'iva'>): number | null {
  const venta = Number(d.venta);
  if (!d.venta || !(venta > 0)) return null;
  // La tasa se mide contra la comisión SIN IVA: es lo que cobra el banco; el IVA es impuesto sobre eso.
  const comision = (Math.round(Number(d.total) * 100) - Math.round(Number(d.iva) * 100)) / 100;
  return comision / venta;
}

/** Los renglones de la póliza del gasto como los verá la persona: cuenta, cargo o abono, importe. */
export function polizaDelGasto(d: DiaComision): { cuenta: string; lado: 'Cargo' | 'Abono'; importe: number }[] {
  return (d.plan?.gasto.poliza.renglones ?? []).map((r) => ({ cuenta: r.c3, lado: r.c4 === 'C' ? 'Cargo' : 'Abono', importe: Number(r.c5) }));
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// `[CB.62.15]` EL REDISEÑO — la pregunta de la pantalla cambia.
//
// Hasta el 2026-12-01 la pantalla preguntaba «¿cuánto puedo escribir?» y contestaba con lo LISTO,
// que medido ese día eran 32 cargos de 800 (4 %), en el lugar más grande; los 492 atorados vivían
// en tres acordeones que nacían cerrados — cero de 492 renglones visibles al entrar. Y los tres
// montones se dibujaban iguales siendo cosas distintas: 222 de los 492 **no son trabajo nuestro**
// (esperan a que la sucursal capture su depósito) y 270 sí.
//
// La pregunta nueva es **«¿dónde está atorada la comisión, y de quién depende?»**: el reparto a
// escala arriba (quién debe mover cada montón) y UNA sola lista de trabajo, filtrada por dueño.
// Aprobado por Edgar el 2026-12-01; reemplaza el orden que él mismo firmó el 2026-11-10.
// ─────────────────────────────────────────────────────────────────────────────────────────────

/** De quién depende el montón. ⛔ `sucursal` NO es trabajo nuestro: se espera, no se empuja. */
export type MontonComisiones = 'suite' | 'finanzas' | 'sucursal' | 'revisar' | 'cerrados' | 'todas';

export interface RepartoComisiones {
  /** El universo que declara la API para la ventana. */
  cargos: number;
  /** La suma de los cinco montones. Si no llega a `cargos`, la diferencia se declara, no se reparte. */
  clasificados: number;
  /** Lo que espera por NOSOTROS: la Suite + Finanzas + lo que hay que mirar. El titular. */
  nuestros: number;
  suite: number; finanzas: number; sucursal: number; revisar: number; cerrados: number;
  sin_clasificar: number;
}

export function repartoDeComisiones(p: PropuestaComisiones): RepartoComisiones {
  const r = p.resumen;
  const suite = r.listos, finanzas = r.gasto_capturado_sin_pago, sucursal = r.esperando_sucursal;
  const revisar = r.por_revisar, cerrados = r.ya_en_kepler;
  const clasificados = suite + finanzas + sucursal + revisar + cerrados;
  return {
    cargos: r.cargos, clasificados, nuestros: suite + finanzas + revisar,
    suite, finanzas, sucursal, revisar, cerrados,
    sin_clasificar: Math.max(0, r.cargos - clasificados),
  };
}

/**
 * La barra a escala (`mode="composition"`): los cinco montones con su tamaño real y su leyenda.
 * ⛔ El color nunca va solo — cada segmento lleva su nombre escrito en la leyenda (Q.6).
 */
export function segmentosDeComisiones(x: RepartoComisiones): MetricStripItem[] {
  const s: MetricStripItem[] = [
    // `[CB.62.19]` Cada segmento lleva su `drill`: el número y su lista son el mismo objeto (Q.4).
    { label: 'La Suite los escribe', value: x.suite, format: 'number', tone: 'brand', drill: 'suite' },
    { label: 'Finanzas los termina', value: x.finanzas, format: 'number', tone: 'warn', drill: 'finanzas' },
    { label: 'Esperan a la sucursal', value: x.sucursal, format: 'number', tone: 'muted', drill: 'sucursal' },
    { label: 'Hay que mirarlos', value: x.revisar, format: 'number', tone: 'bad', drill: 'revisar' },
    { label: 'Ya cerrados', value: x.cerrados, format: 'number', tone: 'ok', drill: 'cerrados' },
  ];
  if (x.sin_clasificar) s.push({ label: 'Sin clasificar', value: x.sin_clasificar, format: 'number', tone: 'default' });
  return s;
}

/** Lo que lee en voz alta la barra: el reparto completo en una frase, no «imagen». */
export function textoDelReparto(x: RepartoComisiones): string {
  const n = x.clasificados + x.sin_clasificar;
  const p = [`${x.suite} los escribe la Suite`, `${x.finanzas} los termina Finanzas`,
    `${x.sucursal} esperan a la sucursal`, `${x.revisar} hay que mirarlos`, `${x.cerrados} ya están cerrados`];
  if (x.sin_clasificar) p.push(`${x.sin_clasificar} sin clasificar`);
  return `De ${n} cargos: ${p.join(', ')}.`;
}

/** Un renglón de trabajo, igual para los cuatro montones: una sola lista en vez de cuatro tablas. */
export interface FilaTrabajo {
  clave: string;
  /** La sucursal cuando se conoce (el depósito ya está en Kepler); si no, `null` y manda la cuenta. */
  sucursal: string | null;
  banco: string;
  cuenta: string | null;
  fecha: string;
  cargos: number;
  total: number;
  /** La venta con tarjeta de ese día. `null` = no se pudo medir **o** el renglón no es un día. */
  venta: number | null;
  tasa: number | null;
  /** Qué falta, en una frase: lo que decide si es tuyo. */
  falta: string;
  /** El día, si lo hay, para abrir su detalle al lado. */
  dia: DiaComision | null;
  /**
   * `[CB.62.23]` **Las cuentas de sus cargos**, para rotularlas enteras y para poder filtrar por
   * ellas. ⛔ Un día casi siempre tiene UNA, pero no se asume: si tiene dos, el rótulo las dice
   * las dos en vez de elegir una y callar la otra.
   */
  cuentas: string[];
}

/** Las cuentas distintas de un puñado de cargos, en orden estable. */
export function cuentasDeCargos(cs: readonly CargoComision[]): string[] {
  return [...new Set(cs.map((c) => (c.cuenta ?? '').trim()).filter(Boolean))].sort();
}

/**
 * `[CB.62.23]` **El banco con su cuenta: «BBVA» es un banco, «BBVA 4176» es una cuenta** (Edgar,
 * 2026-12-03). El detalle del día decía sólo el banco, y con seis cuentas en la ventana eso no
 * alcanza para saber de cuál se está hablando ni para ir a buscarla al Cuadre de tres vías.
 */
export function bancoConCuenta(banco: string, cuentas: readonly string[]): string {
  const b = (banco ?? '').trim();
  if (!cuentas.length) return b;
  const cs = cuentas.length <= 2 ? cuentas.join(' y ') : `${cuentas.slice(0, 2).join(', ')} y ${cuentas.length - 2} más`;
  return b ? `${b} ${cs}` : cs;
}

const filaDeDia = (d: DiaComision, falta: string, cs: readonly CargoComision[]): FilaTrabajo => ({
  clave: `d|${d.sucursal}|${d.dia_venta}|${d.acreedor}`, sucursal: d.sucursal, banco: d.banco, cuenta: null,
  fecha: d.dia_venta, cargos: cs.length, total: cs.reduce((s, c) => s + cent(c.importe), 0) / 100,
  venta: d.venta ?? null, tasa: tasaDelDia(d), falta, dia: d, cuentas: cuentasDeCargos(cs),
});

/**
 * `[CB.62.15]` **La lista de trabajo del montón elegido.** Una sola tabla: lo que cambia es el
 * universo y la frase de «qué falta», no la forma. Se arma sobre `vistaDeComisiones`, que ya
 * reparte y ordena, para que la lista y las cifras de arriba no puedan discrepar.
 */
export function trabajoDeComisiones(p: PropuestaComisiones, monton: MontonComisiones): FilaTrabajo[] {
  const v = vistaDeComisiones(p);
  switch (monton) {
    case 'suite':
      return v.listos.map((d) => filaDeDia(d, 'escribirlo en Kepler', sinPago(d.cargos)));
    case 'finanzas':
      return v.medias.map((d) => filaDeDia(d, d.motivos.join(' · ') || 'el gasto está capturado y faltan sus pagos', sinPago(d.cargos)));
    case 'sucursal':
      return v.espera.map((f) => ({
        clave: `e|${f.banco}|${f.cuenta}`, sucursal: null, banco: f.banco, cuenta: f.cuenta, fecha: f.desde,
        cargos: f.cargos, total: f.total, venta: null, tasa: null,
        falta: `${f.depositos} ${f.depositos === 1 ? 'depósito' : 'depósitos'} sin capturar en Kepler`, dia: null,
        cuentas: f.cuenta ? [f.cuenta] : [],
      }));
    case 'revisar':
      return v.revisar.map((f) => ({
        clave: f.clave, sucursal: f.sucursal, banco: f.banco, cuenta: f.cuenta, fecha: f.fecha,
        cargos: f.cargos, total: f.total, venta: f.dia?.venta ?? null, tasa: f.dia ? tasaDelDia(f.dia) : null,
        falta: f.motivo, dia: f.dia,
        cuentas: f.dia ? cuentasDeCargos(f.dia.cargos) : (f.cuenta ? [f.cuenta] : []),
      }));
    // `[CB.62.19]` Los dos que faltaban: lo ya cerrado y el universo entero.
    case 'cerrados':
      return cerradosDeComisiones(p);
    case 'todas':
      return todasLasComisiones(p);
  }
}


/**
 * `[CB.62.19]` ⛔⛔ **Lo que la barra cuenta, la lista lo tiene que poder abrir.**
 *
 * El rediseño de `[CB.62.15]` dejó cuatro montones de TRABAJO y ninguno para los cargos ya cerrados en
 * Kepler. La barra los contaba —944 de 1,234 el 2026-12-03— y **no había manera de verlos**: el número
 * más grande de la pantalla era el único inalcanzable. Es la ley 0 del estándar («todo lo que importa se
 * puede alcanzar») rota por el propio rediseño que la invocaba, y lo encontró Edgar, no una compuerta.
 */

/** Qué le pasa a este día, en una frase, para la lista completa. */
function fraseDelDia(d: DiaComision): string {
  const faltan = sinPago(d.cargos).length;
  switch (d.estado) {
    case 'lista': return 'listo: lo escribe la Suite';
    case 'ya_en_kepler': return 'cerrado: todos sus cargos tienen su pago en Kepler';
    case 'parcial': return d.motivos.join(' · ') || (faltan ? `${faltan} ${faltan === 1 ? 'cargo' : 'cargos'} sin su pago` : 'capturado en Kepler');
    case 'rechazada': return d.motivos.join(' · ') || 'hay que mirarlo';
  }
}

const filaCerrada = (
  clave: string, x: { sucursal: string | null; banco: string; cuenta: string | null; fecha: string; dia: DiaComision | null },
  cs: readonly CargoComision[],
): FilaTrabajo => ({
  clave, sucursal: x.sucursal, banco: x.banco, cuenta: x.cuenta, fecha: x.fecha,
  cargos: cs.length, total: cs.reduce((s, c) => s + cent(c.importe), 0) / 100,
  venta: x.dia?.venta ?? null, tasa: x.dia ? tasaDelDia(x.dia) : null,
  falta: `ya en Kepler (${[...new Set(cs.map((c) => c.kepler_pago).filter(Boolean))].slice(0, 3).join(', ') || 'con su pago'})`,
  dia: x.dia,
  cuentas: cuentasDeCargos(cs).length ? cuentasDeCargos(cs) : (x.cuenta ? [x.cuenta] : []),
});

/**
 * Los cargos que YA tienen su pago en Kepler, dondequiera que vivan.
 *
 * ⛔ Recorre las TRES fuentes —días, bloques por revisar y huérfanos—, no sólo los días con estado
 * `ya_en_kepler`. Medido el 2026-12-03: por estado son **806** cargos y la barra dice **944**; un
 * «Cerrados» construido por estado habría mostrado 806 bajo un rótulo que promete 944, que es
 * exactamente el defecto que esta entrega repara. El spec lo ancla: la suma tiene que dar `cerrados`.
 */
export function cerradosDeComisiones(p: PropuestaComisiones): FilaTrabajo[] {
  const conPago = (cs: readonly CargoComision[]): CargoComision[] => cs.filter((c) => !!c.kepler_pago);
  const filas: FilaTrabajo[] = [];
  for (const d of p.dias) {
    const cs = conPago(d.cargos);
    if (cs.length) filas.push(filaCerrada(`d|${d.sucursal}|${d.dia_venta}|${d.acreedor}`,
      { sucursal: d.sucursal, banco: d.banco, cuenta: null, fecha: d.dia_venta, dia: d }, cs));
  }
  for (const b of p.por_revisar) {
    const cs = conPago(b.cargos);
    if (cs.length) filas.push(filaCerrada(`b|${b.deposito.id}`,
      { sucursal: null, banco: b.deposito.banco, cuenta: b.deposito.cuenta, fecha: b.deposito.fecha, dia: null }, cs));
  }
  for (const c of p.huerfanos) {
    if (c.kepler_pago) filas.push(filaCerrada(`h|${c.id}`,
      { sucursal: null, banco: '', cuenta: c.cuenta, fecha: c.fecha, dia: null }, [c]));
  }
  return filas.sort((a, b) => b.fecha.localeCompare(a.fecha) || b.total - a.total);
}

/**
 * ⭐ **Todas las comisiones de la ventana, una fila por cosa y sin repetir.**
 *
 * ⛔ No es la unión de los montones: un día `parcial` aparecería dos veces —una por sus cargos sin pago
 * y otra por los pagados— y dos renglones con la misma sucursal y la misma fecha se leen como un dato
 * duplicado. Acá cada día, cada bloque y cada huérfano salen **una vez, con TODOS sus cargos**, así que
 * la columna «Cargos» suma el universo entero.
 */
export function todasLasComisiones(p: PropuestaComisiones): FilaTrabajo[] {
  const filas: FilaTrabajo[] = [
    ...p.dias.map((d) => filaDeDia(d, fraseDelDia(d), d.cargos)),
    ...p.por_revisar.map((b) => ({
      clave: `b|${b.deposito.id}`, sucursal: null, banco: b.deposito.banco, cuenta: b.deposito.cuenta,
      fecha: b.deposito.fecha, cargos: b.cargos.length,
      total: b.cargos.reduce((s, c) => s + cent(c.importe), 0) / 100, venta: null, tasa: null,
      falta: b.espera ? 'esperando a que la sucursal capture el depósito' : b.motivo, dia: null,
      cuentas: cuentasDeCargos(b.cargos).length ? cuentasDeCargos(b.cargos) : (b.deposito.cuenta ? [b.deposito.cuenta] : []),
    })),
    ...p.huerfanos.map((c) => ({
      clave: `h|${c.id}`, sucursal: null, banco: '', cuenta: c.cuenta, fecha: c.fecha, cargos: 1,
      total: c.importe, venta: null, tasa: null,
      falta: c.kepler_pago ? `ya en Kepler (${c.kepler_pago})` : 'cargo de tarjeta sin el depósito de su terminal antes en la descarga',
      dia: null, cuentas: cuentasDeCargos([c]),
    })),
  ];
  return filas.sort((a, b) => b.fecha.localeCompare(a.fecha) || b.total - a.total);
}

/**
 * ⭐ **Con qué montón abre la pantalla.** Abre donde hay trabajo NUESTRO, empezando por el que
 * podemos cerrar nosotros mismos; `sucursal` es lo último porque ahí no hay nada que hacer salvo
 * esperar. ⛔ Nunca abre en un montón vacío: una lista vacía al entrar es una pantalla que miente
 * sobre dónde está el trabajo.
 */
export function montonInicial(p: PropuestaComisiones): MontonComisiones {
  const r = p.resumen;
  if (r.listos) return 'suite';
  if (r.gasto_capturado_sin_pago) return 'finanzas';
  if (r.por_revisar) return 'revisar';
  if (r.esperando_sucursal) return 'sucursal';
  // `[CB.62.19]` Sin trabajo en ningún montón, abre en «Todas»: antes abría en un 'suite' vacío, que es
  // una pantalla diciendo «no hay nada» cuando sí hay — sólo que todo está cerrado.
  return 'todas';
}

/**
 * El filtro de la lista de trabajo. ⛔ **Sin conteo a propósito**: el de arriba está en CARGOS y
 * éste listaría DÍAS o CUENTAS — dos números distintos con las mismas palabras al lado se leen
 * como el mismo número mal copiado. Las etiquetas son las de la leyenda, para que se vea cuál es
 * cuál de un vistazo. Los cuatro van siempre: un control que cambia de tamaño con el dato obliga
 * a buscar de nuevo el botón cada vez.
 */
export function filtrosDeComisiones(): { label: string; value: MontonComisiones }[] {
  return [
    { label: 'La Suite los escribe', value: 'suite' },
    { label: 'Finanzas los termina', value: 'finanzas' },
    { label: 'Esperan a la sucursal', value: 'sucursal' },
    { label: 'Hay que mirarlos', value: 'revisar' },
    // `[CB.62.19]` Lo cerrado y el universo entero: antes la barra los contaba y no se podían abrir.
    { label: 'Ya cerrados', value: 'cerrados' },
    { label: 'Todas', value: 'todas' },
  ];
}

/** El vacío de cada montón dice por qué está vacío, que no es lo mismo en los cuatro. */
export function vacioDelMonton(m: MontonComisiones): string {
  switch (m) {
    case 'suite': return 'Nada listo para escribir: lo que trae la descarga ya lo tiene Finanzas, espera a la sucursal o hay que mirarlo.';
    case 'finanzas': return 'Finanzas no dejó ningún gasto a medias.';
    case 'sucursal': return 'Ninguna sucursal debe capturar un depósito.';
    case 'revisar': return 'Nada que mirar: la Suite pudo clasificar todos los cargos.';
    case 'cerrados': return 'Todavía ninguna comisión de esta ventana tiene su pago en Kepler.';
    case 'todas': return 'La descarga del banco no trae comisiones de terminal en esta ventana.';
  }
}

/**
 * `[CB.62.18]` **El acceso directo al libro de bancos.** Pedido por Edgar el 2026-12-01: «un acceso directo que
 * me mande a ver cada movimiento de cada comisión, para validar que ahí está».
 *
 * ⛔ No se arma una búsqueda por importe ni por texto: cada cargo trae el `id` de su renglón en el libro, que sale
 * de la liga exacta `client_uuid = 'banco:' || line_key`. Buscar por importe entre 1,499 comisiones de importes
 * parecidos es justo lo que el motor hacía mal y `[CB.62.7]` dejó de hacer.
 *
 * Un cargo sin `movimiento_id` (el renglón de la descarga todavía no pasó al libro) **no viaja**: no hay a dónde
 * llevar, y mandar a una ventana vacía es peor que no ofrecer el enlace. Medido el 2026-12-01: 0 de 1,170.
 */
export function movimientosDelDia(cargos: readonly CargoComision[]): string[] {
  const vistos = new Set<string>();
  for (const c of cargos) if (c.movimiento_id) vistos.add(c.movimiento_id);
  return Array.from(vistos);
}

/** Cuántos de los cargos NO se pueden abrir, para decirlo en vez de dejar un enlace que miente. */
export function cargosSinMovimiento(cargos: readonly CargoComision[]): number {
  return cargos.filter((c) => !c.movimiento_id).length;
}

/** El rótulo del enlace del día: dice cuántos abre, porque pueden no ser todos los cargos. */
export function textoDelEnlace(cargos: readonly CargoComision[]): string {
  const n = movimientosDelDia(cargos).length;
  const faltan = cargosSinMovimiento(cargos);
  const base = `Ver ${n === 1 ? 'el movimiento' : `los ${n} movimientos`} en el libro`;
  return faltan ? `${base} (${faltan} todavía no llega${faltan === 1 ? '' : 'n'} al libro)` : base;
}

/**
 * `[CB.62.33]` **Cómo se nombra la fecha de un día, según con qué se supo.**
 *
 * ⛔ No toda fecha de esta pantalla es un día de venta. Cuando la sucursal no capturó su depósito, el día
 * sale del CARGO del banco y la sucursal, de la terminal: decirle «venta del 3 de noviembre» a eso sería
 * afirmar algo que nadie midió. Una sola función para los cuatro lugares que lo rotulan.
 */
export function rotuloDelDia(origen: 'deposito' | 'terminal' | undefined, fecha: string): string {
  return `${origen === 'terminal' ? 'cargo' : 'venta'} del ${fecha}`;
}

/** Cómo se llama esa fecha cuando se la nombra sola: «día de venta» o «día del cargo». */
export function palabraDelDia(origen: 'deposito' | 'terminal' | undefined): string {
  return origen === 'terminal' ? 'día del cargo' : 'día de venta';
}

/** De dónde viene el acceso directo, para que la ventana del libro no se lea como «el libro entero». */
export function origenDelEnlace(sucursal: string, fecha: string, origen?: 'deposito' | 'terminal'): string {
  return `comisiones de la sucursal ${sucursal}, ${rotuloDelDia(origen, fecha)}`;
}

/**
 * `[CB.62.41]` **La banda del montón que estás viendo: qué espera, y qué hizo el motor con eso.**
 *
 * ⛔⛔ Hasta el 2026-12-07 esta banda llevaba un BOTÓN. Se retiró, y la razón no es de estilo: el botón
 * corría el mismo `generar()` que el oyente de la conciliación ya corre con cada descarga del banco.
 * Medido en prod ese día a las 10:01, con los dos motores encendidos: `0/13 escritos` y `0/34 terminados`.
 * Apretar habría corrido lo mismo, contra los mismos candados, con el mismo resultado: **nada**. Un
 * control que no puede cambiar el resultado es un rótulo que miente sobre quién tiene el trabajo.
 *
 * Queda, en su lugar, la misma estructura de una banda por montón —`suite` y `finanzas` son trabajos
 * distintos y tienen motores distintos— pero diciendo, en vez de ofreciendo.
 */
export interface BandaDelMonton {
  /** `suite` = el motor que escribe solicitud + gasto + pagos; `finanzas` = el que paga el gasto ajeno. */
  tipo: 'suite' | 'finanzas';
  /** La frase de la izquierda: cuánto espera y sobre qué. */
  texto: string;
  /** Qué hizo el motor de ESE trabajo la última vez que corrió. */
  motor: TestigoDelMotor;
}

/** El importe en pesos para las frases de acción (el `currency` de Angular vive en la plantilla). */
function pesos(n: number): string {
  return `$${Number(n).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function bandaDelMonton(p: PropuestaComisiones | null, monton: MontonComisiones): BandaDelMonton | null {
  if (!p?.medido) return null;
  if (monton === 'suite') {
    const dias = vistaDeComisiones(p).listos.length;
    // ⛔ «esperan al motor», no «listos para escribir»: lo segundo invita a apretar algo que ya no existe.
    const texto = dias
      ? `${pesos(p.resumen.monto_listo)} en ${dias} ${dias === 1 ? 'día de venta' : 'días de venta'}, esperando al motor.`
      : 'Ningún día esperando: lo demás ya está en Kepler, lo dejó a medias Finanzas o espera a la sucursal.';
    return { tipo: 'suite', texto, motor: testigoDelMotor(p.motor?.escribir, 'dia') };
  }
  if (monton === 'finanzas') {
    const dias = vistaDeComisiones(p).medias.length;
    const texto = dias
      ? `${dias} ${dias === 1 ? 'gasto que Finanzas capturó' : 'gastos que Finanzas capturó'} y dejó sin pagar.`
      : 'Ningún gasto de Finanzas pendiente de pago.';
    return { tipo: 'finanzas', texto, motor: testigoDelMotor(p.motor?.terminar, 'gasto') };
  }
  return null;
}

/* `[CB.62.41]` ⛔ Acá vivían `resumenDelSeco` y `cuantosSeTerminan`: el resumen de la corrida en seco y el
 * número que iba en el rótulo del botón que escribía. Se fueron con el botón. La corrida en seco no se
 * perdió —el ensayo de `ops/prod/ensayo-comisiones-kepler/` la sigue haciendo—, lo que ya no existe es una
 * pantalla que la ofrezca: Finanzas observa, no opera (D3, Edgar 2026-12-04). */

/* ────────────────────────────────────────────────────────────────────────────────────────────
 * `[CB.62.23]` Filtros de la lista de trabajo (Edgar, 2026-12-03: *«pongamos filtros para mejorar
 * la accesibilidad a la información y la búsqueda»*).
 *
 * ⭐ **Lo que lo motivó, medido ese día contra prod** (ventana de 14 días, 672 cargos): la lista
 * «Todas» trae **183 renglones** de **8 sucursales**, **6 cuentas** y **18 días**, y «Ya cerrados»
 * otros 58. Encontrar un día concreto —el que alguien pregunta por teléfono— era recorrer la tabla
 * con los ojos: el único control era el montón.
 *
 * ⛔ **Lo que NO se agregó, a propósito: un rango de fechas.** La ventana la fija la API (los
 * últimos 14 días de la descarga) y un selector de fechas prometería traer lo que no está — un
 * control que miente sobre su alcance es peor que no tenerlo. La fecha se busca como texto, en sus
 * dos escrituras (`02/12` y `2026-12-02`), que es como la gente la dice.
 * ──────────────────────────────────────────────────────────────────────────────────────────── */

/** Lo que el filtro tiene puesto. Las tres vacías = sin filtro, y eso no es un caso especial. */
export interface FiltroComisiones { q: string; sucursal: string; cuenta: string }

export const FILTRO_COMISIONES_VACIO: FiltroComisiones = { q: '', sucursal: '', cuenta: '' };

/** ¿Hay algún filtro puesto? Decide si se ofrece el «quitar filtros» y cómo se explica un vacío. */
export function hayFiltroDeComisiones(f: FiltroComisiones): boolean {
  return !!(f.q.trim() || f.sucursal || f.cuenta);
}

/**
 * El texto donde se busca una fila. ⛔ Lleva **todas las escrituras del mismo dato** —el código de
 * la sucursal y su nombre, la fecha ISO y la de pantalla, el banco y su cuenta—, porque la gente
 * teclea cualquiera de las dos y un buscador que sólo conoce una se lee como «no existe».
 */
export function textoBuscableDeFila(f: FilaTrabajo, nombreDeSucursal: (c: string | null) => string): string {
  const [a, m, d] = f.fecha ? f.fecha.split('-') : ['', '', ''];
  const fechas = f.fecha ? `${f.fecha} ${d}/${m}/${a} ${d}/${m} ${d}-${m}` : '';
  return [
    f.sucursal ?? '', f.sucursal ? nombreDeSucursal(f.sucursal) : '',
    f.banco, f.cuentas.join(' '), f.cuenta ?? '',
    fechas, f.falta, f.total.toFixed(2),
  ].join(' ');
}

/** Las sucursales y las cuentas que ESTÁN en la lista. Un filtro que ofrece lo que no hay miente. */
export function opcionesDeComisiones(
  filas: readonly FilaTrabajo[], nombreDeSucursal: (c: string | null) => string,
): { sucursales: { label: string; value: string }[]; cuentas: { label: string; value: string }[] } {
  const sucs = [...new Set(filas.map((f) => f.sucursal).filter((s): s is string => !!s))].sort();
  /**
   * ⛔ La llave es la CUENTA sola, no «banco + cuenta». Un huérfano llega sin banco (`banco: ''`)
   * y agrupando por el par salían DOS opciones para la misma cuenta —«BBVA 4885» y «4885»—, que
   * en un selector se leen como dos cuentas distintas. El banco se toma del primer renglón que
   * lo tenga; el rótulo nombra la cuenta, y la cuenta es una sola.
   */
  const bancoDe = new Map<string, string>();
  for (const f of filas) for (const c of f.cuentas) if (!bancoDe.get(c) && f.banco) bancoDe.set(c, f.banco);
  const ctas = [...new Set(filas.flatMap((f) => f.cuentas))].sort();
  return {
    sucursales: sucs.map((s) => ({ label: nombreDeSucursal(s), value: s })),
    cuentas: ctas.map((c) => ({ label: bancoConCuenta(bancoDe.get(c) ?? '', [c]), value: c })),
  };
}

/**
 * La lista con el filtro puesto. ⛔ **No reordena**: el orden lo decide el montón, y que filtrar
 * además reacomode obliga a volver a ubicarse cada vez que se teclea una letra.
 */
export function filtrarComisiones(
  filas: readonly FilaTrabajo[], f: FiltroComisiones,
  nombreDeSucursal: (c: string | null) => string,
  coincide: (texto: string, consulta: string) => boolean,
): FilaTrabajo[] {
  return filas.filter((x) =>
    (!f.sucursal || x.sucursal === f.sucursal) &&
    (!f.cuenta || x.cuentas.includes(f.cuenta)) &&
    coincide(textoBuscableDeFila(x, nombreDeSucursal), f.q));
}

/**
 * ⛔⛔ **Un vacío por filtro NO se dice igual que un vacío por falta de trabajo.** «Finanzas no
 * dejó ningún gasto a medias» con un filtro puesto es una afirmación falsa sobre el negocio: lo
 * que no hay es con ESE filtro. Medido en esta misma pantalla el 2026-12-03: con 38 renglones en
 * el montón de Finanzas, cualquier búsqueda sin coincidencias habría dicho que no hay trabajo.
 */
export function vacioFiltradoDeComisiones(total: number, m: MontonComisiones, vacioBase: (m: MontonComisiones) => string): string {
  return total
    ? `Ninguno de los ${total} renglones de este montón coincide con lo que buscas. Quita el filtro para verlos todos.`
    : vacioBase(m);
}

/**
 * `[CB.62.23]` **El periodo del Cuadre de tres vías para este día.**
 *
 * ⛔ Sale de la fecha de los CARGOS, no del día de venta: el cuadre compara lo que movió el banco,
 * y el banco cobra la comisión uno o más días después de la venta (medido: de 0 a 5). Un día de
 * venta del 30 de noviembre con sus cargos el 1 de diciembre se cuadra en **diciembre**; llevar al
 * mes de la venta abriría un periodo donde esos renglones no están y se leería como que faltan.
 * `null` = el día no tiene cargos con fecha, y entonces no hay a dónde llevar a nadie.
 */
export function periodoDelCuadre(d: DiaComision): string | null {
  const fechas = d.cargos.map((c) => c.fecha).filter(Boolean).sort();
  return fechas.length ? fechas[0].slice(0, 7) : null;
}

/** ¿Los cargos de este día caen en dos meses? Entonces el cuadre sólo muestra una parte, y se dice. */
export function cargosEnDosMeses(d: DiaComision): boolean {
  return new Set(d.cargos.map((c) => (c.fecha ?? '').slice(0, 7)).filter(Boolean)).size > 1;
}

/**
 * `[CB.62.23]` A qué cuenta llevar en el Cuadre de tres vías. Una sola cuenta por día en lo medido
 * (227 de 227 comparten banco); si un día tuviera dos, se lleva a la del primer cargo y el rótulo
 * del botón ya dijo cuáles son, para que nadie crea que vio las dos.
 */
export function cuentaDelCuadre(d: DiaComision): string | null {
  const cs = cuentasDeCargos(d.cargos);
  return cs.length ? cs[0] : null;
}

/** El día del banco al que se filtra el detalle del cuadre: el del primer cargo. */
export function diaDelCuadre(d: DiaComision): string | null {
  const fechas = d.cargos.map((c) => c.fecha).filter(Boolean).sort();
  return fechas.length ? fechas[0] : null;
}
