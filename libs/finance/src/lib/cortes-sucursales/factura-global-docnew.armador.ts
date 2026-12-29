/**
 * `[CSU.GL.2]` **La solicitud de factura global que la pantalla de Kepler le manda a `libKDoc.DocNew`, armada por la Suite.**
 * Sólo arma: aquí no hay red ni base de datos, y nadie la manda todavía (R3, con interruptor, tope y el visto de Edgar).
 *
 * Reproduce `md_fac_glob.kpl` 9.5-1.07 y la ventana que escoge los tickets (`md_FE4doc_prvGl.kpl`, función `Salir`):
 *  1. `consultaDeTickets` — lo que la ventana le pregunta al servidor por cada ticket escogido (`k_docto`): es él quien da los
 *     renglones, con lo que cada uno tiene pendiente. La Suite no los deduce del ODS.
 *  2. `armarDocNewGlobal` — con esa respuesta, el formulario completo, en el orden de la pantalla, y las cuentas de
 *     `factura-global.calculo.ts`.
 *
 * Medido el 2026-12-15 contra la global real `04/0000312` (capturada el 14-dic): con la respuesta que el servidor dio a la
 * ventana, el formulario sale idéntico, byte por byte, al que mandó la pantalla (13,530). Esa comparación corre fuera del
 * repo, porque la captura lleva el nombre de una persona; aquí, datos inventados (`factura-global-docnew.armador.spec.ts`).
 *
 * ⛔ Lo que no está medido se niega en vez de inventarse: un ticket que ya no está vivo, de otro día o de otro cliente, una
 * tasa que no es de la casa, una venta que se timbra en otro mes.
 *
 * `[CSU.GL.6.1]` **La global de la semana** (anexo TF §8i, R6): de lunes a domingo, cortada al fin de mes (D15), con la fecha de
 * su último día (D17) y «Semanal» `02` donde la diaria dice «Diario» `01`. Medido el 2026-12-28 contra la «Semanal» real
 * `04/0000320`: `k_periodo`, `k_meses`, `k_yearFG`, `k_fecha` y `k_vence` salen idénticos byte por byte; lo demás de la
 * solicitud es igual al de la diaria, que ya se midió contra la `04/0000312`. Esa comparación también corre fuera del repo.
 */
import {
  atributo,
  atributoDeCampo as a,
  campoKepler as v,
  comandoBusqueda,
  comandoEjecutarConsulta,
  comandoProcedimiento,
  comboKepler,
  conNombreKepler,
  elementos,
  hijoKepler as hijo,
  numeroKepler,
  sesionDeFormulario,
  valorKepler as valor,
  type KComando,
  type KHijo,
  type KNodo,
  type SesionDeFormulario,
} from '@megadulces/platform-core';
import { cuentaDelRenglon, descuentoCombinado, totalesDeLaGlobal, type CuentaDeRenglon, type TotalesGlobal } from './factura-global.calculo';

/** La página de la pantalla y su versión, medidas en la captura. */
export const PAGINA_FACTURA_GLOBAL = 'md_fac_glob.kpl';
export const VERSION_FACTURA_GLOBAL = '9.5-1.07';
/** La pantalla no deja fechar un CFDI a futuro ni más de 72 horas atrás (`Fecha()`: no menos de -2 días). */
const DIAS_ATRAS_PERMITIDOS = 2;

/** `[CSU.GL.6.1]` Cada cuánto se timbra la global de una sucursal. */
export type Periodicidad = 'diaria' | 'semanal';

/** Los días de venta que cubre una global, ambos incluidos, `AAAA-MM-DD`. Nunca cruza de un mes a otro. */
export interface PeriodoGlobal {
  desde: string;
  hasta: string;
  periodicidad: Periodicidad;
}

export interface TicketPedido {
  /** Número de caja (`c5`). */
  caja: string;
  folio: string;
}

export interface TicketPorFacturar extends TicketPedido {
  /** Lo que la Suite dice que falta facturar de él, con impuestos (la `falta` de `factura-global.sql.ts`). */
  importe: number;
}

export interface EntradaConsultaTickets {
  sucursal: string;
  almacen: string;
  tickets: readonly TicketPedido[];
  /** Cuántos tickets se preguntaron antes, cuando se piden por partes: la respuesta se junta como si fuera un solo turno. */
  desde?: number;
}

export interface EntradaDocNewGlobal {
  sucursal: { codigo: string; nombre: string };
  almacen: { codigo: string; nombre: string };
  /** El que la pantalla muestra como siguiente (`k_tipos_docto`), p. ej. `UD0601-0000312`. Kepler asigna el suyo al dar de alta. */
  folioSiguiente: string;
  /**
   * El día de la venta. También es la fecha del documento: así lo hace Contabilidad, aunque lo timbre uno o dos días después.
   * En la global de la semana, su último día (D17).
   */
  dia: string;
  /** `[CSU.GL.6.1]` Sólo en la global de la semana: su primer día. Sin él, la global es la del día `dia`. */
  semanaDesde?: string;
  /** El cliente de contado en el catálogo de Kepler de esa sucursal (`kdud`): su nombre es el que sale en el CFDI (D5). */
  cliente: { nombre: string; correo?: string; agente: { codigo: string; nombre: string } };
  /** El catálogo de regímenes fiscales de Kepler (`kepler_ods.kdfe33satrf`): clave → descripción. */
  regimenes: Readonly<Record<string, string>>;
  tickets: readonly TicketPorFacturar[];
  /** Lo que contestó el servidor a `consultaDeTickets`. */
  respuesta: KNodo;
  sesion: SesionDeFormulario;
}

export interface GlobalArmada {
  formulario: KNodo;
  totales: TotalesGlobal;
  /**
   * Lo que suman esos mismos tickets con sus impuestos. La factura no suma igual: Kepler redondea el precio sin impuestos ANTES
   * de multiplicar, y en un renglón de miles de piezas son pesos (medido: 2,400 piezas de $1.78, $12.48). No se topa aquí: lo
   * que falta facturar ya se comparó ticket por ticket.
   */
  sumaDeTickets: number;
  renglones: number;
  /** Las cajas y aperturas de los tickets: la ventana no deja seguir si alguna sigue abierta (`consultaDeCajas`). */
  cajas: CajaDelTicket[];
}

export interface CajaDelTicket {
  caja: string;
  apertura: string;
}

export type ResultadoGlobal = { ok: true; valor: GlobalArmada } | { ok: false; motivo: string };

const CLIENTE = 'CONTADO';
const RFC_PUBLICO = 'XAXX010101000';
const REGIMEN_PUBLICO = '616';
/** El grupo del ticket de contado (`U-D-10`), y el IVA «por producto» con que está dado de alta (`kdmm.c16`). */
const GRUPO_TICKET = '10';
const IVA_POR_PRODUCTO = '99';
/**
 * Los estados (`kdm1.c43`) de un ticket que todavía tiene algo por facturar. Medido el 2026-12-15 en los renglones de 60 días
 * (`kdm2.c24`, lo pendiente): `N`, nunca facturado; `A`, su factura se canceló o se devolvió completa y todo vuelve a estar
 * pendiente; `R`, facturado en parte. En `F` no queda nada (212,597 de 212,597 tickets) y `C` es cancelado.
 */
export const POR_FACTURAR = ['N', 'A', 'R'];
/** Las tasas que hay en los tickets (945,719 renglones de dos meses): incluidas en el precio, por eso en negativo. */
const TASAS_IVA = [0, -16];
const TASAS_IEPS = [0, -8];
/** `[CSU.GL.6.1]` El catálogo de periodicidad del SAT en Kepler (`kdfe33satper`, igual en las nueve bases): lo que se usa. */
const PERIODICIDAD: Readonly<Record<Periodicidad, [string, string]>> = { diaria: ['Diario', '01'], semanal: ['Semanal', '02'] };
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
/** Las columnas de la rejilla de la pantalla: viajan primero, en el orden en que vienen; lo demás del renglón, después. */
const COLUMNAS_REJILLA = new Set([
  'k_parte', 'k_Q', 'k_unidad', 'k_precio', 'k_desc1', 'k_desc2', 'k_desc3', 'k_monto', 'k_descr', 'k_ivaDoc', 'k_iva', 'k_ieps',
]);

/** Centavos que se aceptan entre lo que la Suite esperaba de un ticket y lo que da Kepler: el redondeo de sus renglones. */
const CENTAVOS_POR_TICKET = 5;

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const diasEntre = (desde: string, hasta: string): number => Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000);
const masDias = (dia: string, n: number): string => new Date(Date.parse(`${dia}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const centavos = (x: number): number => Math.round(x * 100);
const combo = (nombre: string, columnas: string[], alias: [string, number][] = []): KHijo => conNombreKepler(comboKepler(columnas[0], columnas, alias), nombre);
/** `UD1003-0002695`: como nombra Kepler un ticket. */
const documento = (t: TicketPedido): string => `UD${GRUPO_TICKET}${t.caja.padStart(2, '0')}-${t.folio}`;

class NoSePuede extends Error {}
const negar = (motivo: string): never => {
  throw new NoSePuede(motivo);
};
const num = (n: KNodo, campo: string, de: string): number => {
  const s = (valor(n, campo) ?? '').trim();
  if (s === '') return 0;
  const x = Number(s);
  return Number.isFinite(x) ? x : negar(`${de}: ${campo} trae «${s}», que no es un número`);
};

// ── lo que se le pregunta al servidor ────────────────────────────────────────────────────

/** El turno de la ventana al aceptar los tickets: por cada uno, su documento, el IVA de su tipo y su apertura de caja. */
export function consultaDeTickets(e: EntradaConsultaTickets): KComando[] {
  const s = revisarTickets(e.sucursal, e.tickets);
  if (s) throw new Error(s);
  return [
    ...e.tickets.map((t, n) => [t, n + (e.desde ?? 0)] as const).flatMap(([t, i]) => [
      comandoProcedimiento('k_docto', `dat${i}`, [
        { columna: 'k_sucursal', valor: e.sucursal },
        { columna: 'k_genero', valor: 'U' },
        { columna: 'k_naturaleza', valor: 'D' },
        { columna: 'k_grupo', valor: GRUPO_TICKET },
        { columna: 'k_tipo', valor: t.caja },
        { columna: 'k_folio', valor: t.folio },
        // El programa lee el almacén con el número de ticket como renglón del combo: con un almacén, sólo el primero lo lleva.
        i === 0 ? e.almacen : '',
      ]),
      comandoBusqueda(`dat2${documento(t).slice(0, 6)},m,1,0,'U','D','${GRUPO_TICKET}','${t.caja}',&,m16`),
      comandoBusqueda(`cc${i},c,1,0,'${e.sucursal}','U','D','${GRUPO_TICKET}','${t.caja}','${t.folio}',&,c1...c6,c80`),
    ]),
    comandoEjecutarConsulta(),
  ];
}

/** El turno siguiente: si la apertura de cada caja sigue abierta. */
export function consultaDeCajas(sucursal: string, cajas: readonly CajaDelTicket[]): KComando[] {
  return [...cajas.map((c, n) => comandoBusqueda(`cz${n},z,1,0,'${sucursal}','${c.caja}','${c.apertura}',&,z1...z4`)), comandoEjecutarConsulta()];
}

/** Las cajas que siguen abiertas según el servidor (`z4` = 1). Una que no contestó no se da por cerrada. */
export function cajasAbiertas(respuesta: KNodo, cajas: readonly CajaDelTicket[]): { caja: string; estado: 'abierta' | 'sin_dato' }[] {
  return cajas.flatMap((c, n): { caja: string; estado: 'abierta' | 'sin_dato' }[] => {
    const r = hijo(respuesta, `cz${n}`);
    const z4 = atributo(r, 'z4')?.trim();
    if (!r || z4 === undefined || z4 === '' || atributo(r, 'z3')?.trim() !== c.apertura) return [{ caja: c.caja, estado: 'sin_dato' }];
    return z4 === '1' ? [{ caja: c.caja, estado: 'abierta' }] : [];
  });
}

function revisarTickets(sucursal: string, tickets: readonly TicketPedido[]): string | null {
  if (!/^\d{2}$/.test(sucursal)) return `sucursal inválida «${sucursal}»`;
  if (!tickets.length) return 'sin tickets que facturar';
  const vistos = new Set<string>();
  for (const t of tickets) {
    if (!/^\d{1,2}$/.test(t.caja) || !/^\d{7}$/.test(t.folio)) return `ticket inválido «caja ${t.caja}, folio ${t.folio}»`;
    const d = documento(t);
    // La pantalla de Kepler sí lo permite si se abre la ventana dos veces, y lo factura dos veces.
    if (vistos.has(d)) return `el ticket ${d} viene dos veces`;
    vistos.add(d);
  }
  return null;
}

// ── el renglón ───────────────────────────────────────────────────────────────────────────

interface Renglon {
  nodo: KNodo;
  cuenta: CuentaDeRenglon;
  /** Como en el ticket: con impuestos y ya con su descuento, sin redondear. */
  importe: number;
}

/** Un renglón del ticket, como queda en la rejilla después de la ventana (`Salir`) y de las cuentas (`CalcTotal`). */
function renglonDeGlobal(doc: string, n: number, r: KNodo, delTicket: number[], ivaDoc: string): Renglon {
  const de = `${doc}, renglón ${n}`;
  const cantidad = num(r, 'k_Q', de);
  const original = num(r, 'k_QO', de);
  if (!(cantidad > 0) || cantidad > original) negar(`${de}: pendiente ${cantidad} de ${original}`);
  const iva = num(r, 'k_iva', de);
  const ieps = num(r, 'k_ieps', de);
  if (!TASAS_IVA.includes(iva) || !TASAS_IEPS.includes(ieps)) negar(`${de}: tasas IVA ${iva} e IEPS ${ieps}, que no son de la casa`);
  if (valor(r, 'k_moneda') !== 'PESOS' || num(r, 'k_paridad', de) !== 1) negar(`${de}: no es en pesos`);
  const descuento = descuentoCombinado(delTicket, ['k_desc1', 'k_desc2', 'k_desc3'].map((c) => num(r, c, de)));
  if (descuento < 0 || descuento >= 100) negar(`${de}: descuento de ${descuento} %`);
  const cuenta = cuentaDelRenglon({ precio: num(r, 'k_precio', de), cantidad, iva, ieps, descuento });

  const campos = new Map<string, KHijo>();
  for (const h of r.hijos) {
    if (h.tipo !== 'elm') continue;
    if (campos.has(h.nodo.nombre)) negar(`${de}: ${h.nodo.nombre} viene dos veces`);
    campos.set(h.nodo.nombre, h);
  }
  const poner = (nombre: string, x: string): unknown => campos.set(nombre, v(nombre, x));
  poner('k_desc1', numeroKepler(descuento));
  poner('k_desc2', '0');
  poner('k_desc3', '0');
  poner('k_ivaDoc', ivaDoc);
  poner('k_precio', numeroKepler(cuenta.precio));
  poner('k_monto', numeroKepler(cuenta.monto));
  poner('montoDesc', numeroKepler(cuenta.neto));
  const todos = [...campos.entries()];
  const hijos = [...todos.filter(([c]) => COLUMNAS_REJILLA.has(c)), ...todos.filter(([c]) => !COLUMNAS_REJILLA.has(c))].map(([, h]) => h);
  return { nodo: { nombre: '', valor: '', hijos }, cuenta, importe: num(r, 'k_precio', de) * cantidad * (1 - descuento / 100) };
}

/**
 * Un ticket como lo dio el servidor, revisado: es el que se pidió, de ese día, de contado, vivo, en pesos y por lo que la Suite
 * esperaba. `suma` va en centavos.
 */
function ticketDeGlobal(e: EntradaDocNewGlobal, periodo: PeriodoGlobal, t: TicketPorFacturar, i: number): { renglones: Renglon[]; suma: number; apertura: string } {
  const doc = documento(t);
  const d = hijo(e.respuesta, `dat${i}`);
  if (!d) return negar(`Kepler no dio el ticket ${doc}`);
  if (valor(d, 'k_docto') !== doc) negar(`se pidió ${doc} y Kepler contestó ${valor(d, 'k_docto') || 'sin folio'}`);
  if (valor(d, 'k_clave') !== CLIENTE) negar(`${doc} es de ${valor(d, 'k_clave') || 'nadie'}, no de ${CLIENTE}`);
  // La ventana no ofrece los que ya no tienen nada pendiente, pero `k_docto` contesta por cualquiera.
  if (!POR_FACTURAR.includes(valor(d, 'k_status') ?? '')) negar(`${doc} ya no está por facturar (estado «${valor(d, 'k_status') ?? ''}»)`);
  const fecha = (valor(d, 'k_fecha') ?? '').replace(/\//g, '-');
  if (fecha < periodo.desde || fecha > periodo.hasta || !FECHA.test(fecha)) {
    negar(periodo.periodicidad === 'diaria' ? `${doc} es del ${valor(d, 'k_fecha')}, no del ${e.dia}` : `${doc} es del ${valor(d, 'k_fecha')}, fuera de la semana del ${periodo.desde} al ${periodo.hasta}`);
  }
  if (valor(d, 'k_moneda') !== 'PESOS' || num(d, 'k_paridad', doc) !== 1) negar(`${doc} no es en pesos`);
  const ivaDoc = atributo(hijo(e.respuesta, `dat2${doc.slice(0, 6)}`), 'm16') ?? '';
  if (ivaDoc !== IVA_POR_PRODUCTO) negar(`la caja ${t.caja} no tiene el IVA por producto (${ivaDoc || 'sin dato'})`);
  const apertura = atributo(hijo(e.respuesta, `cc${i}`), 'c80')?.trim() ?? '';
  if (!apertura) negar(`${doc} no dice su apertura de caja`);

  const delTicket = ['k_desc1', 'k_desc2', 'k_desc3'].map((c) => num(d, c, doc));
  const renglones = elementos(hijo(d, 'k_mov')).map((r, n) => renglonDeGlobal(doc, n + 1, r, delTicket, ivaDoc));
  if (!renglones.length) negar(`${doc} no trae renglones por facturar`);
  const suma = centavos(renglones.reduce((s, r) => s + r.importe, 0));
  // Uno de cada cuatro días trae un ticket a medias (parte ya se facturó aparte): de ése, la ventana sólo da lo que falta.
  if (Math.abs(suma - centavos(t.importe)) > CENTAVOS_POR_TICKET) {
    negar(`de ${doc} Kepler facturaría ${(suma / 100).toFixed(2)} y la Suite esperaba ${t.importe.toFixed(2)}: cambió desde que se revisó`);
  }
  // Si el ticket entero pagó un impuesto, algún renglón tiene que decirlo: si no, la factura saldría sin él y sumaría lo mismo.
  if (Math.abs(suma - centavos(num(d, 'k_monto', doc))) <= CENTAVOS_POR_TICKET) {
    for (const [campo, k] of [['k_iva', 'iva'], ['k_ieps', 'ieps']] as const) {
      if (num(d, campo, doc) > 0 !== renglones.some((r) => r.cuenta[k] > 0)) negar(`${doc}: el ticket y sus renglones no dicen lo mismo de ${campo.slice(2).toUpperCase()}`);
    }
  }
  return { renglones, suma, apertura };
}

// ── el armador ───────────────────────────────────────────────────────────────────────────

/** El día de venta más viejo que hoy se puede timbrar: el mismo mes y a lo más `DIAS_ATRAS_PERMITIDOS` antes. */
export function primerDiaTimbrable(hoy: string): string {
  const limite = new Date(Date.parse(`${hoy}T12:00:00Z`) - DIAS_ATRAS_PERMITIDOS * 86_400_000).toISOString().slice(0, 10);
  const mes = `${hoy.slice(0, 7)}-01`;
  return limite > mes ? limite : mes;
}

/** Por qué la venta de ese día ya no (o todavía no) se puede timbrar hoy; `null` si se puede. */
export function motivoDeLaFecha(dia: string, hoy: string): string | null {
  if (!FECHA.test(dia) || !FECHA.test(hoy)) return `fecha inválida («${dia}», hoy «${hoy}»)`;
  const dias = diasEntre(dia, hoy);
  if (dias < 0) return `el ${dia} todavía no llega`;
  if (dias > DIAS_ATRAS_PERMITIDOS) return `ya pasaron ${dias} días de esa venta, y Kepler no deja fechar una factura más de ${DIAS_ATRAS_PERMITIDOS} atrás`;
  // Ninguna de las 487 globales medidas (16-oct a 14-dic) se timbró en un mes distinto al de su venta.
  if (dia.slice(0, 7) !== hoy.slice(0, 7)) return 'esa venta es de otro mes: se hace en Kepler, con su periodo';
  return null;
}

/**
 * `[CSU.GL.6.1]` El pedazo de semana que contiene ese día: de lunes a domingo, cortado al fin de mes (D15). La semana del 29 de
 * marzo al 4 de abril de 2027 son dos: del 29 al 31 y del 1 al 4. Un pedazo de un solo día sigue siendo semanal.
 */
export function periodoSemanal(dia: string): PeriodoGlobal {
  if (!FECHA.test(dia)) throw new Error(`fecha inválida «${dia}»`);
  const semana = (new Date(`${dia}T12:00:00Z`).getUTCDay() + 6) % 7; // lunes = 0
  const lunes = masDias(dia, -semana);
  const domingo = masDias(lunes, 6);
  const primero = `${dia.slice(0, 7)}-01`;
  const ultimo = masDias(`${masDias(primero, 31).slice(0, 7)}-01`, -1);
  return { desde: lunes > primero ? lunes : primero, hasta: domingo < ultimo ? domingo : ultimo, periodicidad: 'semanal' };
}

/** El periodo de una solicitud: la semana si trae su primer día; si no, el día. */
export function periodoDeLaGlobal(p: { dia: string; semanaDesde?: string }): PeriodoGlobal {
  return p.semanaDesde === undefined ? { desde: p.dia, hasta: p.dia, periodicidad: 'diaria' } : { desde: p.semanaDesde, hasta: p.dia, periodicidad: 'semanal' };
}

/**
 * `[CSU.GL.6.1]` Por qué ese periodo no (o todavía no) se puede timbrar hoy; `null` si se puede. La diaria, como `motivoDeLaFecha`.
 * La semana, desde el día siguiente a su cierre y hasta `DIAS_ATRAS_PERMITIDOS` después (la fecha del documento es su último día, y
 * Kepler no deja fecharlo más atrás), aunque eso ya sea el mes siguiente: la que cierra el día 31 se pide el 1.º o el 2.
 */
export function motivoDelPeriodo(p: PeriodoGlobal, hoy: string): string | null {
  if (p.periodicidad === 'diaria') return p.desde === p.hasta ? motivoDeLaFecha(p.hasta, hoy) : 'una global diaria es de un solo día';
  if (!FECHA.test(p.desde) || !FECHA.test(p.hasta) || !FECHA.test(hoy)) return `fecha inválida («${p.desde}» a «${p.hasta}», hoy «${hoy}»)`;
  const semana = periodoSemanal(p.hasta);
  if (semana.desde !== p.desde || semana.hasta !== p.hasta) return `del ${p.desde} al ${p.hasta} no es una semana: sería del ${semana.desde} al ${semana.hasta}`;
  const dias = diasEntre(p.hasta, hoy);
  if (dias < 1) return `la semana todavía no cierra: se pide a partir del ${masDias(p.hasta, 1)}`;
  if (dias > DIAS_ATRAS_PERMITIDOS) return `ya pasaron ${dias} días del cierre de la semana, y Kepler no deja fechar una factura más de ${DIAS_ATRAS_PERMITIDOS} atrás`;
  return null;
}

export function armarDocNewGlobal(e: EntradaDocNewGlobal): ResultadoGlobal {
  try {
    return { ok: true, valor: armar(e) };
  } catch (err) {
    if (err instanceof NoSePuede) return { ok: false, motivo: err.message };
    throw err;
  }
}

function armar(e: EntradaDocNewGlobal): GlobalArmada {
  const malos = revisarTickets(e.sucursal.codigo, e.tickets);
  if (malos) negar(malos);
  for (const [que, x] of [['el nombre de la sucursal', e.sucursal.nombre], ['el almacén', e.almacen.codigo], ['el nombre del almacén', e.almacen.nombre],
    ['el nombre del cliente de contado', e.cliente.nombre], ['el vendedor del cliente', e.cliente.agente.codigo], ['el usuario', e.sesion.usuario]] as const) {
    if (!x.trim()) negar(`falta ${que}`);
  }
  if (!/^UD0601-\d{7}$/.test(e.folioSiguiente)) negar(`folio siguiente inválido «${e.folioSiguiente}»`);
  const hoy = e.sesion.fechaServidor;
  const periodo = periodoDeLaGlobal(e);
  const fecha = motivoDelPeriodo(periodo, hoy);
  if (fecha) negar(fecha);
  const regimen = (e.regimenes[REGIMEN_PUBLICO] ?? '').trim();
  if (!regimen) negar(`el régimen ${REGIMEN_PUBLICO} no está en el catálogo de Kepler`);

  const leidos = e.tickets.map((t, i) => ticketDeGlobal(e, periodo, t, i));
  const renglones = leidos.flatMap((l) => l.renglones);
  const totales = totalesDeLaGlobal(renglones.map((r) => r.cuenta));
  if (!(totales.total > 0)) negar('la factura no suma nada');
  const sumaDeTickets = leidos.reduce((s, l) => s + l.suma, 0) / 100;

  const cajas = new Map<string, CajaDelTicket>();
  e.tickets.forEach((t, i) => cajas.set(`${t.caja}|${leidos[i].apertura}`, { caja: t.caja, apertura: leidos[i].apertura }));
  const mes = e.dia.slice(5, 7);
  const { sucursal: suc, almacen: alm, cliente } = e;

  const hijos: KHijo[] = [
    combo('k_sucN', [suc.nombre, suc.codigo], [['s2', 0], ['s1', 1]]),
    combo('k_almN', [alm.nombre, suc.codigo, alm.codigo], [['q3', 0], ['q1', 1], ['q2', 2]]),
    combo('grpDoc', ['Factura global', 'U', 'D', '7', '0', '0', 'D', GRUPO_TICKET, '']),
    combo('k_tipoN', ['Factura global', 'U', 'D', '6', '1', e.folioSiguiente, IVA_POR_PRODUCTO, '0', '0', '0', '0']),
    v('Operacion', 'ALTA'),
    v('k_folio'),
    v('k_docto', e.folioSiguiente),
    v('k_fecha', e.dia),
    v('statusDoc'),
    v('k_clave', CLIENTE),
    v('k_rfc', RFC_PUBLICO),
    v('k_regimen', REGIMEN_PUBLICO),
    v('k_regimendsc', regimen),
    v('k_dctPrv'),
    v('k_datCve'),
    v('FEnombreDC', cliente.nombre),
    v('FEmailCli', cliente.correo ?? ''),
    v('k_desc1', '0'),
    v('k_desc2', '0'),
    v('k_desc3', '0'),
    combo('k_agenteN', [cliente.agente.nombre, cliente.agente.codigo], [['v3', 0], ['v2', 1]]),
    combo('k_moneda', ['PESOS', 'Pesos mexicanos', 'M.N.']),
    v('k_paridad', '1'),
    v('k_refer'),
    v('k_mov', '', renglones.map((r, i) => v(`r${i}`, '', r.nodo.hijos))),
    combo('k_periodo', PERIODICIDAD[periodo.periodicidad], [['p2', 0], ['p1', 1]]),
    combo('k_meses', [MESES[Number(mes) - 1], mes], [['t2', 0], ['t1', 1]]),
    combo('k_yearFG', [e.dia.slice(0, 4)]),
    v('k_plazo', '0'),
    v('leyenda', 'Fecha de pago'),
    v('k_vence', e.dia),
    v('k_cond', 'Pago de contado'),
    combo('FEusoCFDI', ['Sin efectos fiscales.', 'S01'], [['u2', 0], ['u1', 1]]),
    combo('FEmetodoPago', ['Pago en una sola exhibición', 'PUE'], [['m2', 0], ['m1', 1]]),
    combo('FEformaPago', ['Efectivo', '01'], [['z2', 0], ['z1', 1]]),
    v('k_90'),
    v('k_coment'),
    v('subt', numeroKepler(totales.subtotal)),
    v('k_desc', numeroKepler(totales.descuento)),
    v('subt2', numeroKepler(totales.neto)),
    v('k_ieps', numeroKepler(totales.ieps)),
    v('k_iva', numeroKepler(totales.iva)),
    v('k_ivaRet', '0'),
    v('k_monto', numeroKepler(totales.total)),
    v('k_pedimento'),
    v('k_extra3'),
    v('FEcuentaPago'),
    v('FE_TipoCFD_a_generar', 'I'),
    sesionDeFormulario(e.sesion, PAGINA_FACTURA_GLOBAL, [v('r0', 'U'), v('r1', 'D'), v('r2', '7'), v('r4', '1'), v('r5', '0')], 6),
    v('k_version', VERSION_FACTURA_GLOBAL),
    v('k_modo', 'f_global'),
    v('k_cfdi', '', [a('kepType', 'general'), a('version', '4.0'), a('complemento', 'f_global')]),
  ];
  return { formulario: { nombre: '', valor: '', hijos }, totales, sumaDeTickets, renglones: renglones.length, cajas: [...cajas.values()] };
}
