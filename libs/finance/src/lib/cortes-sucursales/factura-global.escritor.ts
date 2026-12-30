/**
 * `[CSU.GL.3.1]` **El escritor de la factura global: la Suite le pide a Kepler el alta que hace su pantalla, y Kepler la
 * escribe, arma la póliza y la timbra.** Anexo TF §8i, R3. ⛔ Nada de la API lo llama todavía: faltan el interruptor por
 * sucursal, la bitácora y el usuario propio de Kepler (`[CSU.GL.3.2]`), y el ensayo en una copia antes del primer timbre.
 *
 *  1. `prepararFacturaGlobal` — sólo LEE. En el Postgres de la sucursal: que el día no tenga ya una global viva, que los
 *     tickets por facturar de Kepler sean los que la Suite conoce, y el folio que sigue. Al servidor de Kepler, en la conexión
 *     de consultas de la ventana que escoge los tickets: cada ticket con lo que le queda pendiente y si su caja cerró.
 *  2. `pedirFacturaGlobal` — abre la conexión de las librerías, pide la configuración del documento, **vuelve a preparar** y, si
 *     nada cambió, manda `DocNew`. ⛔ Timbra un CFDI ante el SAT: no hay ROLLBACK, sólo la cancelación de Kepler.
 *  3. `concluirFacturaGlobal` — lo que contestó Kepler contra lo que quedó en su base (`globalesDelDia`). La respuesta sola no
 *     basta: sin respuesta legible el alta pudo haber ocurrido, y repetirla timbraría dos veces la misma venta.
 *
 * La secuencia es la de la captura del 2026-12-14 (dos conexiones; entre la configuración y `DocNew` no va un `rst`, como sí va
 * en el cobro). ⛔ La respuesta de `DocNew` no se guarda ni se registra: trae la configuración de timbrado de la sucursal. De
 * ella sólo salen el resultado, el folio, la póliza, el UUID y, `[CSU.GL.5.2]`, el comprobante timbrado, por su camino fijo
 * (`factura-global.comprobante.ts`), que se guarda sólo si se comprueba que es el de esta global.
 */
import {
  abrirSesionKepler, comandoAbrirTablas, comandoEjecutarConsulta, comandoProcedimiento, comandosXsp, decidirFolio, elementos, hijoKepler,
  leerContador, leerRespuesta, llaveDelContador, MensajeSinEnviar, SERVICIO_CONSULTA, valorKepler,
  type ConsultaKepler, type KComando, type KHijo, type KNodo, type SesionAbiertaKepler, type SesionKepler,
} from '@megadulces/platform-core';

import { leerResultadoDocNew } from '../customer-ledger/cobro-docnew.escritor';
import { comprobanteDeLaRespuesta, revisarComprobante, type ComprobanteDeKepler } from './factura-global.comprobante';
import { decidir, type HechosTicketFacturaGlobal } from './factura-global';
import { GLOBAL_DIAS_ANTES, GLOBAL_DIAS_DESPUES } from './factura-global.sql';
import {
  armarDocNewGlobal, cajasAbiertas, consultaDeCajas, consultaDeTickets, PAGINA_FACTURA_GLOBAL, periodoDeLaGlobal, POR_FACTURAR,
  type EntradaDocNewGlobal, type GlobalArmada, type TicketPedido, type TicketPorFacturar,
} from './factura-global-docnew.armador';

/** La ventana que escoge los tickets, desde la que se le pregunta al servidor. */
export const PAGINA_ESCOGE_TICKETS = 'md_FE4doc_prvGl.kpl';
/** El documento: `U-D-6` serie 1, «Factura global». */
const GLOBAL = { grupo: 'U' as const, naturaleza: 'D' as const, tipo: 6, serie: 1 };
/**
 * La pantalla pregunta por todos los tickets en un turno; aquí van por partes, en la misma conexión. Cada ticket pesa unos 11 KB
 * de vuelta (medido con dos): los 1,061 de la global más grande serían 12 MB de una sola vez, que hay que leer sin soltar la API.
 */
export const TICKETS_POR_TURNO = 50;
/** `DocNew` con dos tickets tardó 2.4 s. Con cientos no está medido: pasado este tope no se supone nada, se verifica. */
const ESPERA_DEL_ALTA_MS = 600_000;

export interface PeticionFacturaGlobal {
  /** Servidor de Kepler, dos dígitos. */
  sucursal: string;
  /** El día de la venta, `AAAA-MM-DD`. En la global de la semana, su último día. */
  dia: string;
  /** `[CSU.GL.6.1]` Sólo en la global de la semana: su primer día (`periodoSemanal`). */
  semanaDesde?: string;
  /** Lo que la regla de `[CSU.GL.1]` dice que debe entrar, con lo que falta facturar de cada uno. */
  tickets: readonly TicketPorFacturar[];
  /** Los demás tickets de contado del día que la Suite conoce y que la regla deja fuera (ya tienen su factura). */
  fuera: readonly TicketPedido[];
}

export interface ContextoFacturaGlobal {
  /** Conexión de SÓLO LECTURA al Postgres de la sucursal. */
  kepler: ConsultaKepler;
  /** El usuario del PROGRAMA Kepler con que se pide, y su nombre como lo muestra Kepler. */
  sesion: SesionKepler & { nombreUsuario: string };
  encabezado: EncabezadoFacturaGlobal;
  /** La fecha de hoy en el servidor, `AAAA-MM-DD`. */
  hoy: string;
  /** Para las pruebas. */
  abrirSesion?: typeof abrirSesionKepler;
}

export type EncabezadoFacturaGlobal = Pick<EntradaDocNewGlobal, 'almacen' | 'cliente' | 'regimenes'> & { nombreSucursal: string };

export interface GlobalPreparada extends GlobalArmada {
  peticion: PeticionFacturaGlobal;
  /** El que sigue en Kepler; el definitivo lo asigna Kepler al dar de alta. */
  folioPrevisto: string;
}

/** `motivo` lo lee la persona; `detalle` es lo técnico (el mensaje de la red) y sólo queda en la historia del pedido. */
type Negado = { ok: false; motivo: string; detalle?: string };
export type PreparacionGlobal = { ok: true; valor: GlobalPreparada } | Negado;

export type RespuestaFacturaGlobal =
  /** `comprobante` (`[CSU.GL.5.2]`): el CFDI timbrado que trae la respuesta, todavía sin revisar; lo demás de ella no sale de aquí. */
  | { estado: 'alta'; folio: string | null; uuid: string | null; poliza: string | null; comprobante?: ComprobanteDeKepler }
  | { estado: 'rechazada'; error: string }
  /** No se sabe si ocurrió: no se repite sin verificar. */
  | { estado: 'incierta'; motivo: string; detalle?: string }
  /** Ensayo: todo lo previo contestó y nada cambió; `DocNew` no se mandó. */
  | { estado: 'ensayada'; motivo: string }
  /** `DocNew` no se llegó a mandar: en Kepler no se escribió nada. */
  | { estado: 'sin_enviar'; motivo: string; detalle?: string }
  | { estado: 'apagada'; motivo: string };

/**
 * Una global viva en la base de Kepler, con cuántos tickets lleva y cuáles. `[CSU.GL.6.2]` `llaves`: `caja|folio` de cada ticket
 * (`llaveDeTicket`); con ellas se reconoce la nuestra, no por cuántos son.
 */
/**
 * `[CSU.GL.6.2]` `llaves`: `caja|folio` de cada ticket que la global tomó. La consulta las trae siempre; si faltaran, la global no se
 * reconoce como nuestra (queda en duda, nunca se da por hecha).
 */
export interface GlobalEnKepler { folio: string; total: string; tickets: number; llaves?: string[] }

export type ConclusionFacturaGlobal =
  /**
   * `[CSU.GL.5.2]` `xml`: el CFDI de la respuesta, ya revisado contra esta global. `sin_xml`: qué comprobación falló y por eso no
   * se guarda (la global queda timbrada igual). Ninguno de los dos si no hubo respuesta que revisar.
   */
  | { estado: 'escrita'; folio: string; uuid: string | null; poliza: string | null; total: number; avisos: string[]; xml?: string; sin_xml?: string }
  | { estado: 'rechazada'; error: string }
  | { estado: 'en_duda'; motivo: string; detalle?: string }
  | { estado: 'sin_enviar'; motivo: string; detalle?: string };

const no = (motivo: string): Negado => ({ ok: false, motivo });
/** `[CSU.GL.6.2]` Cómo se nombra un ticket para compararlo con los de una global de Kepler: caja como número y folio. */
export const llaveDeTicket = (t: Pick<TicketPedido, 'caja' | 'folio'>): string => `${Number(t.caja)}|${String(t.folio).trim()}`;
const llave = llaveDeTicket;

/**
 * `[CSU.GL.6.2]` ¿Esa global lleva exactamente estos tickets? Así se reconoce la nuestra cuando la respuesta de Kepler se perdió:
 * otra global con la misma cantidad de tickets distintos no es la nuestra.
 */
export function mismosTickets(g: Pick<GlobalEnKepler, 'llaves'>, tickets: readonly Pick<TicketPedido, 'caja' | 'folio'>[]): boolean {
  const suyas = new Set(g.llaves ?? []);
  const nuestras = new Set(tickets.map(llaveDeTicket));
  return suyas.size === nuestras.size && [...nuestras].every((k) => suyas.has(k));
}
const nombre = (t: TicketPedido): string => `${t.caja}-${t.folio}`;
const lista = (ts: readonly TicketPedido[]): string => ts.slice(0, 5).map(nombre).join(', ') + (ts.length > 5 ? ` y ${ts.length - 5} más` : '');
const nTickets = (n: number): string => `${n.toLocaleString('es-MX')} ${n === 1 ? 'ticket' : 'tickets'}`;
const mensajeDe = (e: unknown): string => (e instanceof Error ? e.message : String(e));

// ── de la regla a la petición ────────────────────────────────────────────────────────────

/** Los tickets del día (`SQL_TICKETS_FACTURA_GLOBAL`) → los que van en la global y los que no, con la regla de `[CSU.GL.1]`. */
export function ticketsDeLaGlobal(hechos: readonly HechosTicketFacturaGlobal[]): { ok: true; tickets: TicketPorFacturar[]; fuera: TicketPedido[] } | Negado {
  const tickets: TicketPorFacturar[] = [];
  const fuera: TicketPedido[] = [];
  const sinCorte = new Set<number>();
  for (const h of hechos) {
    if (h.globales.length > 0) return no(`La global ${h.globales.join(', ')} ya tomó tickets de ese día: lo que falte se completa en Kepler`);
    const x = decidir(h);
    const t = { caja: String(Number(h.caja)), folio: h.folio };
    if (x.fuera === 'sin_corte') sinCorte.add(Number(h.caja));
    else if (x.fuera === null && Number(h.falta) > 0) tickets.push({ ...t, importe: Number(h.falta) });
    else fuera.push(t);
  }
  if (sinCorte.size) return no(`Falta el corte de la caja ${[...sinCorte].sort((a, b) => a - b).join(', ')}`);
  if (!tickets.length) return no('Ese día no tiene tickets de contado por facturar');
  return { ok: true, tickets, fuera };
}

// ── 1. preparar ──────────────────────────────────────────────────────────────────────────

/**
 * Las globales vivas de ese día en la base de Kepler. Es el candado contra la segunda y el testigo de que la nuestra quedó.
 * `[CSU.GL.6.1]` Con `desde`, las fechadas en cualquier día del periodo (la de la semana lleva la fecha de su último día).
 *
 * `[CSU.GL.6.2]` Y las que ya tomaron alguno de `tickets`, sin importar la fecha de su cabecera: una semana timbrada en Kepler el
 * lunes siguiente lleva la fecha del lunes (así quedó la `0000239`). Se buscan en la misma ventana que usa la Suite para decir
 * qué global tomó un ticket (`GLOBAL_DIAS_ANTES` y `GLOBAL_DIAS_DESPUES`): Kepler no deja fechar una factura en el futuro ni más de
 * dos días atrás, así que la que tomó un ticket no puede ir fechada antes. Cada global trae sus tickets (`llaves`).
 */
export async function globalesDelDia(
  kepler: ConsultaKepler, sucursal: string, dia: string, desde = dia, tickets: readonly Pick<TicketPedido, 'caja' | 'folio'>[] = [],
): Promise<GlobalEnKepler[]> {
  const r = await kepler.query(
    `SELECT btrim(h.c6) AS folio, round(h.c16::numeric, 2)::text AS total, cardinality(t.llaves)::int AS tickets, t.llaves
       FROM md.kdm1 h
       CROSS JOIN LATERAL (
         SELECT coalesce(array_agg(DISTINCT l.c21::int::text || '|' || btrim(l.c22)), '{}') AS llaves FROM md.kdm2 l
          WHERE l.c1 = h.c1 AND l.c2 = 'U' AND l.c3 = 'D' AND l.c4 = 6 AND l.c5 = h.c5 AND l.c6 = h.c6
            AND btrim(l.c19) = 'D' AND l.c20 = 10) t
      WHERE h.c1 = $1 AND h.c2 = 'U' AND h.c3 = 'D' AND h.c4 = 6 AND h.c9::date BETWEEN $3::date - $5::int AND $2::date + $6::int
        AND btrim(coalesce(h.c43, '')) <> 'C'
        AND (h.c9::date BETWEEN $3::date AND $2::date OR t.llaves && $4::text[])
      ORDER BY h.c6`,
    [sucursal, dia, desde, tickets.map(llaveDeTicket), GLOBAL_DIAS_ANTES, GLOBAL_DIAS_DESPUES],
  );
  return r.rows as unknown as GlobalEnKepler[];
}

/**
 * Los tickets por facturar que Kepler tiene de ese día contra los que la Suite conoce. El ODS llega con retraso: uno que
 * todavía no llega se quedaría sin facturar y nadie lo vería.
 */
async function compararTickets(kepler: ConsultaKepler, p: PeticionFacturaGlobal): Promise<string | null> {
  const r = await kepler.query(
    `SELECT c5::int::text AS caja, btrim(c6) AS folio FROM md.kdm1
      WHERE c1 = $1 AND c2 = 'U' AND c3 = 'D' AND c4 = 10 AND c9::date BETWEEN $4::date AND $2::date AND btrim(c10) = 'CONTADO' AND btrim(c43) = ANY($3)`,
    [p.sucursal, p.dia, POR_FACTURAR, periodoDeLaGlobal(p).desde],
  );
  const vivos = r.rows as unknown as TicketPedido[];
  const conocidos = new Set([...p.tickets, ...p.fuera].map(llave));
  const nuevos = vivos.filter((t) => !conocidos.has(llave(t)));
  if (nuevos.length) return `Kepler tiene ${nTickets(nuevos.length)} de ${p.semanaDesde === undefined ? 'ese día' : 'esa semana'} que todavía no ${nuevos.length === 1 ? 'llega' : 'llegan'} a la Suite (${lista(nuevos)}): espera unos minutos`;
  const enKepler = new Set(vivos.map(llave));
  const ya = p.tickets.filter((t) => !enKepler.has(llave(t)));
  if (ya.length) return `${nTickets(ya.length)} ya no ${ya.length === 1 ? 'está' : 'están'} por facturar en Kepler (${lista(ya)})`;
  return null;
}

async function folioQueSigue(kepler: ConsultaKepler, sucursal: string): Promise<{ ok: true; folio: string } | Negado> {
  const k = llaveDelContador({ sucursal, ...GLOBAL });
  if (!k.ok) return k;
  const contador = await kepler.query(`SELECT c4 FROM md.sqliov WHERE c1 = $1 AND c2 = 0 AND c3 = 0`, [k.valor]);
  if (contador.rowCount !== 1) return no(`Kepler no tiene el contador ${k.valor}`);
  const max = await kepler.query(
    `SELECT coalesce(max(c6::int), 0)::int AS m FROM md.kdm1 WHERE c1 = $1 AND c2 = 'U' AND c3 = 'D' AND c4 = 6 AND c5 = 1 AND c6 ~ '^[0-9]+$'`,
    [sucursal],
  );
  const f = decidirFolio({ contador: leerContador(contador.rows[0].c4), maximo: Number(max.rows[0]?.m ?? 0) });
  return f.ok ? { ok: true, folio: f.valor.folio } : f;
}

/** El primer turno de la ventana: abre las tablas y pide la lista de tickets del periodo, como la pantalla: `fec:'inicio'-'fin'`. */
export const primerTurno = (p: PeticionFacturaGlobal): KComando[] => [
  comandoAbrirTablas('m,kdmm'),
  comandoAbrirTablas('c,kdm1,z,kdpv_folio_caja'),
  comandoProcedimiento('k_doctosPrv', 'dat', [`fec:'${periodoDeLaGlobal(p).desde}'-'${p.dia}'`, p.sucursal, 'CONTADO', 'U', 'D', '10', '', '', '', '', '']),
  comandoEjecutarConsulta(),
];

class SinRespuesta extends Error {
  constructor(que: string, readonly detalle: string) { super(`Kepler no contestó ${que}`); }
}
async function turno(ses: SesionAbiertaKepler, que: string, comandos: KComando[]): Promise<KNodo> {
  try {
    return leerRespuesta(await ses.pedir(comandos));
  } catch (e) {
    throw new SinRespuesta(que, mensajeDe(e));
  }
}

/** Lo que contesta el servidor por cada ticket, y con eso el formulario. La conexión de consultas se abre y se cierra aquí. */
async function armarConKepler(ctx: ContextoFacturaGlobal, p: PeticionFacturaGlobal, folio: string): Promise<{ ok: true; valor: GlobalArmada } | Negado> {
  const ses = (ctx.abrirSesion ?? abrirSesionKepler)(ctx.sesion, PAGINA_ESCOGE_TICKETS, SERVICIO_CONSULTA);
  try {
    if (valorKepler(await turno(ses, 'al abrir la consulta de tickets', primerTurno(p)), 'ok')?.trim() !== '1') return no(`Kepler no abrió la consulta de tickets`);
    const hijos: KHijo[] = [];
    for (let desde = 0; desde < p.tickets.length; desde += TICKETS_POR_TURNO) {
      const tickets = p.tickets.slice(desde, desde + TICKETS_POR_TURNO);
      const r = await turno(ses, `los tickets ${desde + 1} a ${desde + tickets.length}`, consultaDeTickets({ sucursal: p.sucursal, almacen: ctx.encabezado.almacen.codigo, tickets, desde }));
      hijos.push(...r.hijos);
    }
    const { nombreSucursal, ...encabezado } = ctx.encabezado;
    const armada = armarDocNewGlobal({
      ...encabezado,
      sucursal: { codigo: p.sucursal, nombre: nombreSucursal },
      folioSiguiente: `UD0601-${folio}`,
      dia: p.dia,
      ...(p.semanaDesde === undefined ? {} : { semanaDesde: p.semanaDesde }),
      tickets: p.tickets,
      respuesta: { nombre: '', valor: '', hijos },
      sesion: { usuario: ctx.sesion.usuario, rol: ctx.sesion.rol, idioma: ctx.sesion.idioma, nombreUsuario: ctx.sesion.nombreUsuario, fechaServidor: ctx.hoy },
    });
    if (!armada.ok) return armada;
    const { cajas } = armada.valor;
    const abiertas = cajasAbiertas(await turno(ses, 'si las cajas cerraron', consultaDeCajas(p.sucursal, cajas)), cajas);
    if (abiertas.length) return no(`En Kepler, ${abiertas.map((c) => `la caja ${c.caja} ${c.estado === 'abierta' ? 'sigue abierta' : 'no dice si cerró'}`).join('; ')}`);
    return armada;
  } catch (e) {
    if (e instanceof SinRespuesta) return { ...no(e.message), detalle: e.detalle };
    throw e;
  } finally {
    ses.cerrar();
  }
}

/** Paso 1: todo lo que se puede saber sin escribir, y el formulario listo. No escribe nada, ni en Kepler ni en la Suite. */
export async function prepararFacturaGlobal(ctx: ContextoFacturaGlobal, p: PeticionFacturaGlobal): Promise<PreparacionGlobal> {
  if (!p.tickets.length) return no('Sin tickets que facturar');
  const periodo = periodoDeLaGlobal(p);
  const hay = await globalesDelDia(ctx.kepler, p.sucursal, p.dia, periodo.desde, p.tickets);
  if (hay.length) {
    // D21 a: la semana no se pide si alguno de sus días ya tiene global; se dice cuál, y lo que falte se timbra en Kepler.
    return no(periodo.periodicidad === 'diaria'
      ? `Ese día ya tiene global en Kepler (${hay.map((g) => g.folio).join(', ')}): no se pide otra`
      : `Esa semana ya tiene global en Kepler (${hay.map((g) => g.folio).join(', ')}): no se pide la semana, y lo que falte se timbra en Kepler`);
  }
  const distinto = await compararTickets(ctx.kepler, p);
  if (distinto) return no(distinto);
  const folio = await folioQueSigue(ctx.kepler, p.sucursal);
  if (!folio.ok) return folio;
  const armada = await armarConKepler(ctx, p, folio.folio);
  return armada.ok ? { ok: true, valor: { ...armada.valor, peticion: p, folioPrevisto: folio.folio } } : armada;
}

// ── 2. pedir ─────────────────────────────────────────────────────────────────────────────

/** Paso 2: pide el alta con la secuencia de la pantalla. **Timbra ante el SAT.** Sin el interruptor no manda nada. */
export async function pedirFacturaGlobal(ctx: ContextoFacturaGlobal, a: GlobalPreparada, o: { encendida: boolean; ensayo?: boolean }): Promise<RespuestaFacturaGlobal> {
  const suc = a.peticion.sucursal;
  if (!o.encendida && !o.ensayo) return { estado: 'apagada', motivo: 'La factura global desde la Suite está apagada en esa sucursal' };
  const ses = (ctx.abrirSesion ?? abrirSesionKepler)(ctx.sesion, PAGINA_FACTURA_GLOBAL);
  try {
    try {
      const r = await turno(ses, 'la configuración de la factura global', comandosXsp({ libreria: 'FE4LibPr', funcion: 'ObtenConfiguracion', argumentos: [suc, 'U', 'D', '6', '1', '0'] }));
      if (valorKepler(hijoKepler(r, 'resLib'), 'ok')?.trim() !== '1') return { estado: 'sin_enviar', motivo: 'Kepler no dio la configuración de la factura global' };
      // Desde que se preparó, alguien pudo timbrarla en Kepler, facturar un ticket o abrir una caja: se revisa todo otra vez.
      const otra = await prepararFacturaGlobal(ctx, a.peticion);
      if (!otra.ok) return { estado: 'sin_enviar', motivo: `Al revisar antes de pedirla: ${otra.motivo}`, detalle: otra.detalle };
      if (JSON.stringify(otra.valor.formulario) !== JSON.stringify(a.formulario)) {
        return { estado: 'sin_enviar', motivo: 'Los tickets o el folio cambiaron desde que se preparó: hay que volver a prepararla' };
      }
      if (o.ensayo) return { estado: 'ensayada', motivo: 'Kepler contestó todo lo previo y nada cambió; el alta no se mandó' };
    } catch (e) {
      return e instanceof SinRespuesta ? { estado: 'sin_enviar', motivo: e.message, detalle: e.detalle } : { estado: 'sin_enviar', motivo: 'Falló al revisar el día en Kepler', detalle: mensajeDe(e) };
    }
    let respuesta: KNodo;
    try {
      respuesta = leerRespuesta(await ses.pedir(comandosXsp({ libreria: 'libKDoc', funcion: 'DocNew', argumentos: [a.formulario] }), ESPERA_DEL_ALTA_MS));
    } catch (e) {
      // `[CSU.GL.6.1]` Una solicitud que no se supo partir en tramas no salió: Kepler no pudo haberla dado de alta.
      if (e instanceof MensajeSinEnviar) return { estado: 'sin_enviar', motivo: 'La solicitud no se pudo mandar a Kepler', detalle: e.message };
      return { estado: 'incierta', motivo: 'Kepler no contestó si la hizo', detalle: mensajeDe(e) };
    }
    const r = leerResultadoDocNew(respuesta);
    if (r.estado === 'alta') {
      const doc = hijoKepler(elementos(respuesta).find((n) => n.nombre === 'resLib'), 'resDoc');
      return { estado: 'alta', folio: r.folio, uuid: r.uuid, poliza: valorKepler(doc, 'npoliza')?.trim() || null, comprobante: comprobanteDeLaRespuesta(respuesta) };
    }
    return r.estado === 'rechazada' ? { estado: 'rechazada', error: r.error.slice(0, 300) } : { estado: 'incierta', motivo: 'La respuesta de Kepler no dice si la dio de alta' };
  } finally {
    ses.cerrar();
  }
}

// ── 3. concluir ──────────────────────────────────────────────────────────────────────────

/**
 * Paso 3: qué pasó, con la base de Kepler como testigo. Antes de pedirla no había global de ese día, así que la que aparece es
 * ésta (o la que alguien timbró en Kepler en ese mismo momento: por eso se comparan sus tickets). Lo que no se puede afirmar
 * queda `en_duda`, que bloquea repetirla. `[CSU.GL.6.2]` Sin respuesta, la nuestra es la que lleva exactamente nuestros tickets.
 */
export function concluirFacturaGlobal(a: Pick<GlobalPreparada, 'peticion' | 'totales'>, r: RespuestaFacturaGlobal, enKepler: readonly GlobalEnKepler[]): ConclusionFacturaGlobal {
  const pedidos = a.peticion.tickets.length;
  const folios = enKepler.map((g) => g.folio).join(', ');
  const nuestras = enKepler.filter((g) => mismosTickets(g, a.peticion.tickets));
  const escrita = (g: GlobalEnKepler, uuid: string | null, poliza: string | null, comprobante?: ComprobanteDeKepler): ConclusionFacturaGlobal => {
    const total = Number(g.total);
    const avisos = [
      ...(g.tickets !== pedidos ? [`Kepler le puso ${g.tickets} tickets y se pidieron ${pedidos}`] : []),
      ...(Math.abs(total - a.totales.total) > 0.01 ? [`Kepler la dejó en ${total.toFixed(2)} y se pidió por ${a.totales.total.toFixed(2)}`] : []),
      ...(uuid ? [] : ['Kepler no dijo su UUID: falta comprobar que se timbró']),
      ...(enKepler.length > 1 ? [`Ese día quedó con ${enKepler.length} globales vivas (${folios})`] : []),
    ];
    // `[CSU.GL.5.2]` Sin respuesta (se confirmó en la base de Kepler) no hay comprobante que revisar: su XML llega como hoy.
    const xml = r.estado === 'alta' ? revisarComprobante(comprobante, { sucursal: a.peticion.sucursal, folio: g.folio, total, tickets: g.tickets, uuid }) : null;
    return { estado: 'escrita', folio: g.folio, uuid, poliza, total, avisos, ...(xml ? (xml.ok ? { xml: xml.xml } : { sin_xml: xml.falla }) : {}) };
  };
  switch (r.estado) {
    case 'alta': {
      const g = r.folio ? enKepler.find((x) => x.folio === r.folio) : enKepler.length === 1 ? enKepler[0] : undefined;
      return g ? escrita(g, r.uuid, r.poliza, r.comprobante) : { estado: 'en_duda', motivo: `Kepler dijo que la dio de alta (folio ${r.folio ?? 'sin decir'}) y en su base ${folios ? `están ${folios}` : 'no está'}` };
    }
    case 'rechazada':
      return enKepler.length ? { estado: 'en_duda', motivo: `Kepler contestó «${r.error}», pero en su base está la global ${folios}` } : { estado: 'rechazada', error: r.error };
    case 'incierta':
      return nuestras.length === 1
        ? escrita(nuestras[0], null, null)
        : { estado: 'en_duda', motivo: `${r.motivo}. ${nuestras.length > 1 ? `Kepler tiene ${nuestras.length} globales con estos tickets (${folios})` : folios ? `Kepler tiene la global ${folios}, con otros tickets` : 'No aparece en Kepler'}`, detalle: r.detalle };
    case 'sin_enviar':
      return { estado: 'sin_enviar', motivo: r.motivo, detalle: r.detalle };
    default:
      return { estado: 'sin_enviar', motivo: r.motivo };
  }
}
