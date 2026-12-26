import type { CanalDeDeposito, ColaDeDeposito, DestinoDelDeposito, FuenteDeIdentificacion, ParteDeTienda } from '@megadulces/contracts';

import { leerCodigosDeCliente, rfcQueIdentifica, type ClienteDeSucursal } from '../cobros-clientes/propuesta-cobro';
import { depositoDeTarjeta, llaveDeTerminal } from '../comisiones-kepler/comisiones-kepler.armador';
import { diaDeDeposito, diaDeVentaPorCalendario, esHabilBancario, type CalendarioBancario } from '../depositos-terminal/detector';
import { leerLlave } from '../efectivo-tienda/efectivo-tienda.llave';
import { clasificarRenglon } from '../estado-de-cuenta/clasificador';
import { senalDelBanco } from '../estado-de-cuenta/origen-del-renglon';
import { referenciaDelDepositante } from '../estado-de-cuenta/referencia-del-depositante';

/**
 * `[CSU.51]` R1 — **¿De quién es este depósito?** La decisión, pura, sin tocar la base.
 *
 * No inventa reglas: junta las que ya existen, en el orden de su fuerza, y dice cuál lo resolvió.
 *  1. **Kepler** (`bank_recon_matches`): ya tiene su documento, con tienda y día, o con cliente.
 *  2. **La terminal** (`depositoDeTarjeta` + el mapa de `[CB.62.33]`): la tienda. El día, sólo si el calendario del banco
 *     lo prueba (`[CB.102.3]`); el lunes trae viernes, sábado y domingo, y ahí se dice entre qué días está.
 *  3. **La referencia `SSMMDD`** de la tienda (`[CB.132]`, DEF1), o el **código o RFC del cliente** (`[CAU.1.2]`), también
 *     cuando BBVA los pega a su folio (`referenciaDelDepositante`).
 *  4. **El texto del banco**, sólo cuando no admite otra lectura: SPEI devuelto (`[CB.61]`), préstamo, o la compensación de
 *     centavos por un SPEI que llegó tarde. Nadie tiene que decir de quién son dos centavos. ⛔ El «traspaso» que ve ese clasificador
 *     no basta: de las dos «Entrega de Recursos» de noviembre, una era el pago de un cliente de telemarketing.
 *  5. Y si nada de eso, **una persona**, que además puede corregir a 2, 3 y 4.
 *
 * ⛔ **Lo que sólo se sospecha no se resuelve.** La tienda por la cuenta, o el cliente por depósitos parecidos, son el
 * punto de partida de una persona: medido en noviembre y diciembre, aciertan 80 a 84 %.
 *
 * ⛔ **Kepler no pisa a la persona ni al revés.** Si dicen cosas distintas, se muestran las dos (`no_coincide`).
 */

/** Lo que Kepler dice de un depósito con el que ya casó. */
export interface LoDeKepler {
  documento: string;
  folio: string;
  /** `null` si el documento no dice de qué es (casado con otra cosa): el depósito tiene documento y no se pide. */
  destino: DestinoDelDeposito | null;
}

/** Lo que dijo una persona y sigue vigente. */
export interface LoDeLaPersona {
  destino: DestinoDelDeposito;
  por: string;
  en: string;
}

export interface HechosDelDeposito {
  line_key: string;
  /** `finance.bank_accounts.account_label`. */
  cuenta: string;
  /** El día que entró al banco, `YYYY-MM-DD`. */
  fecha: string;
  importe: number;
  concepto: string;
  referencia?: string | null;
  rfc_ordenante?: string | null;
  kepler?: LoDeKepler | null;
  persona?: LoDeLaPersona | null;
  /** La cola a la que alguien lo pasó («no es de tienda»). Gana sobre la regla de la cuenta. */
  turnado_a?: ColaDeDeposito | null;
}

/** A quién le toca lo que entra a una cuenta por un canal, según lo que Kepler ya capturó de ella. */
export interface ReglaDeCola {
  cola: ColaDeDeposito;
  /** La cuenta recibe de los dos: quien la ve primero puede pasarlo al otro. */
  mixta: boolean;
  /** De cuántos depósitos capturados sale la regla, y qué parte fue de tienda. */
  vistos: number;
  de_tienda: number;
}

export interface ContextoDeLectura {
  /** `llaveDeTerminal(cuenta, terminal)` → su sucursal. */
  terminales: ReadonlyMap<string, { sucursal: string }>;
  /** Las claves de sucursal que existen (para leer `SSMMDD`). */
  sucursales: ReadonlySet<string>;
  clientes: readonly ClienteDeSucursal[];
  /** `null` = nadie declaró los días inhábiles: el día de la tarjeta no se calcula. */
  calendario: CalendarioBancario | null;
  /** `diaDeDeposito(cuenta, terminal, fecha)` de los depósitos leídos (`[CB.102.4]`). */
  diasConDeposito: ReadonlySet<string>;
  /** `llaveDeCola(cuenta, canal)` → de quién es. */
  colas: ReadonlyMap<string, ReglaDeCola>;
}

export interface LecturaDelDeposito {
  line_key: string;
  canal: CanalDeDeposito;
  /** `true` = no le falta nada a ninguna persona. */
  identificado: boolean;
  destino: DestinoDelDeposito | null;
  fuente: FuenteDeIdentificacion | null;
  /** Lo que lo identificó, tal como se leyó: el folio, la terminal, la referencia. */
  evidencia: string | null;
  /** Una persona y Kepler dicen cosas distintas. Se muestran las dos; ninguna pisa a la otra. */
  no_coincide: { persona: DestinoDelDeposito; kepler: DestinoDelDeposito } | null;
  /**
   * Kepler lo tiene en un día de venta POSTERIOR al depósito: no puede ser. El documento está mal fechado o casado con
   * otro depósito. *Medido en nov-dic: 5 de los 12 desacuerdos entre el calendario del banco y Kepler eran esto.*
   */
  dia_imposible: boolean;
  /** Quién lo identifica. También en lo identificado, para que cada quien vea lo suyo. */
  cola: ColaDeDeposito;
  /** La cuenta recibe de tiendas y de clientes: puede no ser de esta cola. */
  puede_ser_de_otro: boolean;
  /**
   * Lo que tecleó quien depositó, cuando no alcanza para resolverlo solo, y las cuentas de cliente que tienen esa clave.
   * Es una pista para la persona, no una respuesta: una clave numérica, o una que existe en dos sucursales.
   */
  pista: { texto: string; clientes: { sucursal: string; cliente: string }[] } | null;
}

const t = (v: unknown): string => String(v ?? '').trim();
const centavos = (n: number): number => Math.round(Number(n) * 100);
const masDias = (f: string, n: number): string => new Date(Date.parse(`${f}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export function canalDelDeposito(concepto: string): CanalDeDeposito {
  if (depositoDeTarjeta({ concepto, entra: 1, sale: 0 })) return 'tarjeta';
  const s = senalDelBanco(concepto);
  return s === 'terminal' ? 'tarjeta' : s === 'efectivo' || s === 'transferencia' ? s : 'otro';
}

export const llaveDeCola = (cuenta: string, canal: CanalDeDeposito): string => `${t(cuenta)}|${canal}`;

/**
 * **A quién le toca cada cuenta.** Sale de lo que Kepler ya capturó de ella: el `U-A-5` es venta de tienda y el `U-A-7`,
 * cobro de un cliente. *Medido en noviembre contra el libro: 1,557 de 1,557 `U-A-5` son de tienda y 762 de 763 `U-A-7`,
 * de telemarketing.* Con 9 de cada 10 de un lado, la cola es de ese lado; si no, la cuenta es mixta y empieza en
 * tiendas: telemarketing no recibe depósitos de tienda (ficha, pruebas). Con menos de `MINIMO_DE_VISTOS`, nadie lo sabe.
 */
export const PARTE_DE_UN_LADO = 0.9;
export const MINIMO_DE_VISTOS = 20;

export function colasPorCuenta(historia: readonly { cuenta: string; concepto: string; documento: string }[]): Map<string, ReglaDeCola> {
  const n = new Map<string, { tienda: number; cliente: number }>();
  for (const h of historia) {
    const doc = t(h.documento);
    if (doc !== 'U-A-5' && doc !== 'U-A-7') continue;
    const canal = canalDelDeposito(h.concepto);
    if (canal === 'tarjeta' || referenciaDelDepositante(h.concepto)) continue; // cada una tiene su propia regla, más abajo
    const k = llaveDeCola(h.cuenta, canal);
    const g = n.get(k) ?? { tienda: 0, cliente: 0 };
    if (doc === 'U-A-5') g.tienda++; else g.cliente++;
    n.set(k, g);
  }
  const reglas = new Map<string, ReglaDeCola>();
  for (const [k, g] of n) {
    const vistos = g.tienda + g.cliente;
    if (vistos < MINIMO_DE_VISTOS) continue;
    const clientes = g.cliente / vistos >= PARTE_DE_UN_LADO;
    const tiendas = g.tienda / vistos >= PARTE_DE_UN_LADO;
    reglas.set(k, { cola: clientes ? 'telemarketing' : 'tiendas', mixta: !clientes && !tiendas, vistos, de_tienda: g.tienda });
  }
  return reglas;
}

/**
 * Entre qué días de venta está un depósito de tarjeta cuyo día no se puede probar: desde el último día hábil anterior
 * hasta la víspera. El lunes, de viernes a domingo. `[]` si nadie declaró el calendario de esos días.
 */
export function diasPosiblesDeTarjeta(fecha: string, cal: CalendarioBancario | null): string[] {
  if (!cal || fecha > cal.hasta) return [];
  const dias: string[] = [];
  for (let d = masDias(fecha, -1); d >= cal.desde && dias.length < 10; d = masDias(d, -1)) {
    dias.unshift(d);
    if (esHabilBancario(d, cal)) return dias;
  }
  return [];
}

type Hallado = { destino: DestinoDelDeposito; fuente: FuenteDeIdentificacion; evidencia: string };

const deTienda = (sucursal: string, dia: string | null, importe: number, posibles: string[] = []): DestinoDelDeposito =>
  ({ tipo: 'tienda', partes: [{ sucursal, dia_venta: dia, importe }], dias_posibles: dia ? [] : posibles });

function porLaTerminal(h: HechosDelDeposito, ctx: ContextoDeLectura): Hallado | null {
  const tj = depositoDeTarjeta({ concepto: h.concepto, entra: h.importe, sale: 0 });
  const terminal = tj && ctx.terminales.get(llaveDeTerminal(h.cuenta, tj.terminal));
  if (!tj || !terminal) return null;
  const porCalendario = ctx.calendario ? diaDeVentaPorCalendario(h.fecha, ctx.calendario) : null;
  const dia = porCalendario && ctx.diasConDeposito.has(diaDeDeposito(h.cuenta, tj.terminal, porCalendario)) ? porCalendario : null;
  return {
    destino: deTienda(terminal.sucursal, dia, h.importe, diasPosiblesDeTarjeta(h.fecha, ctx.calendario)),
    fuente: 'terminal', evidencia: tj.terminal,
  };
}

/** El cliente, sólo si el código (o el RFC) es de UNA cuenta de cliente: elegir entre dos es adivinar. */
function porElCliente(h: HechosDelDeposito, ctx: ContextoDeLectura): Hallado | null {
  const codigos = leerCodigosDeCliente([h.concepto, h.referencia, referenciaDelDepositante(h.concepto)?.texto]);
  if (codigos.length > 1) return null;
  const [c] = codigos;
  const rfc = c ? null : rfcQueIdentifica(h.rfc_ordenante);
  if (!c && !rfc) return null;
  const cuentas = new Map<string, ClienteDeSucursal>();
  for (const k of ctx.clientes) {
    const es = c ? t(k.codigo).toUpperCase() === c.codigo && (!c.sucursal || k.sucursal === c.sucursal) : rfcQueIdentifica(k.rfc) === rfc;
    if (es) cuentas.set(`${k.sucursal}|${t(k.codigo)}`, k);
  }
  if (cuentas.size !== 1) return null;
  const [k] = cuentas.values();
  return { destino: { tipo: 'cliente', sucursal: k.sucursal, cliente: t(k.codigo) }, fuente: 'referencia', evidencia: c ? c.texto : (rfc as string) };
}

/** Las cuentas de cliente cuya clave es, completa, lo que tecleó quien depositó. */
function clientesConEsaClave(texto: string, ctx: ContextoDeLectura): { sucursal: string; cliente: string }[] {
  const v = new Map<string, { sucursal: string; cliente: string }>();
  for (const k of ctx.clientes) if (t(k.codigo).toUpperCase() === texto) v.set(`${k.sucursal}|${t(k.codigo)}`, { sucursal: k.sucursal, cliente: t(k.codigo) });
  return [...v.values()];
}

function porLaLlave(h: HechosDelDeposito, ctx: ContextoDeLectura): Hallado | null {
  const r = referenciaDelDepositante(h.concepto);
  // D7 (2026-12-26): la llave de tienda pasó a SIETE dígitos `SSMMDDV`, así que el campo relleno a ocho lleva UN cero.
  const siete = r && /^0(\d{7})$/.exec(r.campo)?.[1];
  // `00701102` es la tienda 07 el 10 de enero y también el cliente 701102: con dos lecturas no se elige ninguna.
  const l = leerLlave([h.concepto, h.referencia, r && siete && !clientesConEsaClave(r.texto, ctx).length ? siete : null], h.fecha, ctx.sucursales);
  return l ? { destino: deTienda(l.sucursal, l.dia_venta, h.importe), fuente: 'referencia', evidencia: l.texto } : null;
}

/** `[CB.61]` no las conoce: para su respaldo, todo depósito sin señal es cobranza. Medido en nov-dic: ninguna era venta (7 de 7). */
const COMPENSACION = /\bCOMPENSACION (POR RETRASO|DESFASE)\b/i;

function porElBanco(h: HechosDelDeposito): Hallado | null {
  const c = clasificarRenglon({ amount_in: h.importe, amount_out: 0, concepto: h.concepto });
  const categoria = c.por === 'banco' && c.categoria === 'devolucion_spei' ? c.categoria
    : senalDelBanco(h.concepto) === 'prestamo' ? 'prestamo_recibido'
      : COMPENSACION.test(h.concepto) ? 'otro_abono_del_banco' : null;
  return categoria ? { destino: { tipo: 'no_es_venta', categoria }, fuente: 'banco', evidencia: t(h.concepto) } : null;
}

/** ¿Dicen lo mismo? El día sólo cuenta si los dos lo saben. */
export function coinciden(a: DestinoDelDeposito, b: DestinoDelDeposito): boolean {
  if (a.tipo === 'cliente' && b.tipo === 'cliente') return a.sucursal === b.sucursal && a.cliente === b.cliente;
  // Qué clase de «no es venta» es lo decide Finanzas; para quien identifica, los dos dijeron que no es venta.
  if (a.tipo === 'no_es_venta' && b.tipo === 'no_es_venta') return true;
  if (a.tipo !== 'tienda' || b.tipo !== 'tienda') return false;
  const tiendas = (d: ParteDeTienda[]) => [...new Set(d.map((p) => p.sucursal))].sort().join();
  if (tiendas(a.partes) !== tiendas(b.partes)) return false;
  const dias = (d: ParteDeTienda[]) => (d.some((p) => !p.dia_venta) ? null : [...new Set(d.map((p) => `${p.sucursal}|${p.dia_venta}`))].sort().join());
  const da = dias(a.partes), db = dias(b.partes);
  return !da || !db || da === db;
}

function colaDe(h: HechosDelDeposito, canal: CanalDeDeposito, destino: DestinoDelDeposito | null, ctx: ContextoDeLectura): Pick<LecturaDelDeposito, 'cola' | 'puede_ser_de_otro'> {
  // Pasarlo dice a quién le toca averiguarlo; ya averiguado, lo que se sabe del depósito dice en qué lista queda.
  if (h.turnado_a && !destino) return { cola: h.turnado_a, puede_ser_de_otro: false };
  if (destino?.tipo === 'tienda' || canal === 'tarjeta') return { cola: 'tiendas', puede_ser_de_otro: false };
  if (destino?.tipo === 'cliente') return { cola: 'telemarketing', puede_ser_de_otro: false };
  if (destino) return { cola: 'tesoreria', puede_ser_de_otro: false };
  const senal = senalDelBanco(h.concepto);
  if (senal === 'devolucion') return { cola: 'tesoreria', puede_ser_de_otro: false };
  if (referenciaDelDepositante(h.concepto)) return { cola: 'telemarketing', puede_ser_de_otro: false };
  const regla = ctx.colas.get(llaveDeCola(h.cuenta, canal));
  return regla ? { cola: regla.cola, puede_ser_de_otro: regla.mixta } : { cola: 'tesoreria', puede_ser_de_otro: false };
}

export function leerDeposito(h: HechosDelDeposito, ctx: ContextoDeLectura): LecturaDelDeposito {
  const canal = canalDelDeposito(h.concepto);
  const kepler = h.kepler ?? null;
  const persona = h.persona ?? null;
  let hallado: Hallado | null = null;
  if (persona) hallado = { destino: persona.destino, fuente: 'persona', evidencia: persona.por };
  else if (kepler?.destino) hallado = { destino: kepler.destino, fuente: 'kepler', evidencia: `${kepler.documento} ${kepler.folio}` };
  else if (!kepler) hallado = porLaTerminal(h, ctx) ?? porLaLlave(h, ctx) ?? porElCliente(h, ctx) ?? porElBanco(h);
  const r = hallado || kepler ? null : referenciaDelDepositante(h.concepto);
  const distinto = persona && kepler?.destino && !coinciden(persona.destino, kepler.destino);
  return {
    line_key: h.line_key, canal,
    identificado: !!hallado || !!kepler,
    destino: hallado?.destino ?? null,
    fuente: hallado?.fuente ?? (kepler ? 'kepler' : null),
    evidencia: hallado?.evidencia ?? (kepler ? `${kepler.documento} ${kepler.folio}` : null),
    dia_imposible: kepler?.destino?.tipo === 'tienda' && kepler.destino.partes.some((p) => !!p.dia_venta && p.dia_venta > h.fecha),
    no_coincide: distinto ? { persona: persona.destino, kepler: kepler.destino as DestinoDelDeposito } : null,
    ...colaDe(h, canal, hallado?.destino ?? null, ctx),
    pista: r ? { texto: r.texto, clientes: clientesConEsaClave(r.texto, ctx) } : null,
  };
}

/** Cuántos días antes del depósito puede ser la venta que dice una persona. Más atrás es casi siempre un dedazo. */
export const DIAS_ATRAS_DE_LA_VENTA = 31;

export type ErrorDeIdentificacion =
  | 'sin_partes' | 'sucursal_desconocida' | 'falta_el_dia' | 'dia_despues_del_deposito' | 'dia_muy_atras' | 'parte_repetida'
  | 'importe_de_parte_invalido' | 'las_partes_no_suman' | 'cliente_desconocido' | 'categoria_invalida';

/**
 * Lo que dice una persona, antes de guardarlo. `null` = vale. La pantalla y el servidor usan ésta misma.
 * ⛔ Una persona sí tiene que decir el día: es lo único que el banco no trae y la razón de identificarlo.
 */
export function errorDeIdentificacion(
  d: DestinoDelDeposito, deposito: { fecha: string; importe: number },
  catalogo: { sucursales: ReadonlySet<string>; existeCliente: (sucursal: string, cliente: string) => boolean; categorias: ReadonlySet<string> },
): ErrorDeIdentificacion | null {
  if (d.tipo === 'cliente') return catalogo.existeCliente(d.sucursal, d.cliente) ? null : 'cliente_desconocido';
  if (d.tipo === 'no_es_venta') return catalogo.categorias.has(d.categoria) ? null : 'categoria_invalida';
  if (!d.partes.length) return 'sin_partes';
  const vistas = new Set<string>();
  for (const p of d.partes) {
    if (!catalogo.sucursales.has(p.sucursal)) return 'sucursal_desconocida';
    if (!p.dia_venta) return 'falta_el_dia';
    if (p.dia_venta > deposito.fecha) return 'dia_despues_del_deposito';
    if (p.dia_venta < masDias(deposito.fecha, -DIAS_ATRAS_DE_LA_VENTA)) return 'dia_muy_atras';
    if (!(centavos(p.importe) > 0)) return 'importe_de_parte_invalido';
    const k = `${p.sucursal}|${p.dia_venta}`;
    if (vistas.has(k)) return 'parte_repetida';
    vistas.add(k);
  }
  return d.partes.reduce((s, p) => s + centavos(p.importe), 0) === centavos(deposito.importe) ? null : 'las_partes_no_suman';
}
