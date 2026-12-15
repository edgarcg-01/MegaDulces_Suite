/**
 * `[CC.40]` El escritor del cobro CFDI por el camino de Kepler: la Suite le pide a Kepler **su propia alta**
 * (`libKDoc.DocNew`), la misma llamada que hace la pantalla «Alta de factura de recepción de pagos», y Kepler
 * escribe, aplica, arma la póliza y timbra con el PAC en un solo proceso del servidor.
 *
 * Por qué así y no insertando filas: medido el 2026-12-10 (R0), un cobro escrito por fuera queda sin
 * timbrar para siempre — Kepler sólo timbra dentro del alta (FASE_CC, «R0» y «R1»).
 *
 * Dos pasos, separados a propósito:
 *  1. `prepararAltaCobroCfdi` — sólo LEE: el banco (`kdb1`), el folio que sigue (`sqliov` + `MAX(c6)`), que
 *     no haya ya un cobro vivo del mismo importe, y los datos del cliente con `FE4LibPrPagos.GetDatosCliente`
 *     (lo que la pantalla pide al teclear el cliente). Arma el formulario con `armarDocNewCobro`.
 *  2. `darDeAltaCobroCfdi` — en UNA sesión por turnos, lo mismo que la pantalla (medido el 2026-12-11):
 *     `ObtenConfiguracion` del documento → `GetDatosCliente` → `rst` + `ObtenConfiguracion` → `DocNew`.
 *     Antes de `DocNew` vuelve a armar el formulario con los datos del cliente de ese momento: si cambiaron
 *     (alguien capturó o canceló algo), no lo manda. `DocNew` sola, en una conexión nueva, no corre: el
 *     servidor cierra sin contestar. **`DocNew` timbra un CFDI ante el SAT: no hay ROLLBACK.** Sólo corre
 *     con el interruptor de la sucursal encendido; la vuelta atrás es la cancelación de Kepler (`DocCancel`).
 *
 * La respuesta se lee como la lee la pantalla (`FE4Cobro.kpl`, función `Ejecuta`): `resLib/ok` = 1 es alta;
 * otro valor es rechazo con `resLib/errStr`. Sin respuesta legible el resultado es INCIERTO: el alta pudo
 * haber ocurrido, y no se repite sin verificar en Kepler (`verificarAltaCobroCfdi`).
 */
import {
  abrirSesionKepler,
  buscar,
  atributo,
  comandoReinicio,
  comandosXsp,
  decidirFolio,
  elementos,
  enviarAKepler,
  leerContador,
  leerRespuesta,
  llaveDelContador,
  mensajeXsp,
  type ConsultaKepler,
  type KNodo,
  type SesionKepler,
} from '@megadulces/platform-core';
import { armarDocNewCobro, type EntradaDocNewCobro } from './cobro-docnew.armador';

/** La página desde la que la pantalla llama a sus librerías (medido en la captura del 2026-12-10). */
export const PAGINA_COBRO_CFDI = 'FE4Cobro.kpl';
/** El documento: U-A-7 serie 1, «Cobro CFDI». */
const COBRO_CFDI = { grupo: 'U' as const, naturaleza: 'A' as const, tipo: 7, serie: 1 };
/** La pantalla no deja fechar un documento a futuro ni más de 72 h atrás. */
const DIAS_ATRAS_PERMITIDOS = 3;

export interface PeticionAltaCobroCfdi {
  /** Servidor Kepler, dos dígitos (`'08'`). */
  sucursal: string;
  cliente: string;
  /** Fecha del cobro, `YYYY-MM-DD`: entre hoy y tres días atrás. */
  fecha: string;
  /** Clave del banco en `kdb1`. */
  banco: string;
  pagos: { docto: string; monto: number }[];
  pago: EntradaDocNewCobro['pago'];
}

export interface ContextoAltaKepler {
  /** Conexión de SÓLO LECTURA al Postgres de la sucursal (`kepler_push`). */
  kepler: ConsultaKepler;
  /** El nombre de la sucursal como lo muestra Kepler (`kdms.c2`, del ODS). */
  nombreSucursal: string;
  /** El usuario del PROGRAMA Kepler con que se pide el alta, y su nombre como lo muestra Kepler. */
  sesion: SesionKepler & { nombreUsuario: string };
  /** La fecha de hoy en el servidor, `YYYY-MM-DD`. */
  hoy: string;
  /** El catálogo de regímenes fiscales de Kepler, del ODS (`kepler_ods.kdfe33satrf`): clave → descripción. */
  regimenes: Readonly<Record<string, string>>;
  /** Para las pruebas. */
  enviar?: typeof enviarAKepler;
  /** Para las pruebas. */
  abrirSesion?: typeof abrirSesionKepler;
}

export interface AltaPreparada {
  peticion: PeticionAltaCobroCfdi;
  /** Lo que se le dio al armador, sin el cliente: para volver a armar con los datos del momento del alta. */
  entrada: Omit<EntradaDocNewCobro, 'cliente'>;
  formulario: KNodo;
  monto: number;
  /** El folio que la pantalla mostraría como siguiente. Kepler asigna el suyo al dar de alta. */
  folioPrevisto: string;
  banco: { codigo: string; nombre: string; moneda: string };
}

export type Preparacion = { ok: true; valor: AltaPreparada } | { ok: false; motivo: string };

export type ResultadoDocNew =
  | { estado: 'alta'; folio: string | null; uuid: string | null }
  | { estado: 'rechazada'; error: string }
  | { estado: 'incierta'; motivo: string }
  /** Ensayo: los turnos previos contestaron y el formulario coincide; `DocNew` no se mandó. */
  | { estado: 'ensayada'; motivo: string }
  /** `DocNew` no se llegó a mandar: en Kepler no se escribió nada. */
  | { estado: 'sin_enviar'; motivo: string }
  | { estado: 'apagada'; motivo: string };

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

function diasEntre(desde: string, hasta: string): number {
  return Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000);
}

/** La regla de fecha de la pantalla de Kepler: ni futuro ni más de tres días atrás. */
export function validarFechaDelCobro(fecha: string, hoy: string): string | null {
  if (!FECHA.test(fecha) || !FECHA.test(hoy)) return `Fecha inválida («${fecha}», hoy «${hoy}»)`;
  const d = diasEntre(fecha, hoy);
  if (d < 0) return `La fecha del cobro (${fecha}) es futura`;
  if (d > DIAS_ATRAS_PERMITIDOS) return `La fecha del cobro (${fecha}) tiene ${d} días: Kepler no deja fechar más de ${DIAS_ATRAS_PERMITIDOS} atrás`;
  return null;
}

/** Lee la respuesta de `DocNew` como la lee la pantalla de Kepler. */
export function leerResultadoDocNew(respuesta: KNodo): ResultadoDocNew {
  const resLib = elementos(respuesta).find((n) => n.nombre === 'resLib');
  if (!resLib) return { estado: 'incierta', motivo: 'La respuesta de Kepler no trae resLib: verificar en Kepler antes de repetir' };
  const hijo = (n: KNodo | undefined, nombre: string) => elementos(n).find((x) => x.nombre === nombre);
  const ok = hijo(resLib, 'ok')?.valor;
  if (ok === undefined) return { estado: 'incierta', motivo: 'La respuesta de Kepler no dice si dio de alta (resLib sin ok): verificar en Kepler antes de repetir' };
  if (ok.trim() !== '1') {
    const err = hijo(resLib, 'errStr')?.valor?.trim();
    return { estado: 'rechazada', error: err || 'La librería no trajo resultados (libKDoc,DocNew)' };
  }
  const folio = buscar(resLib, 'resDoc') ? hijo(buscar(resLib, 'resDoc'), 'folio')?.valor?.trim() || null : null;
  const timbre = buscar(resLib, 'tfd:TimbreFiscalDigital');
  return { estado: 'alta', folio, uuid: atributo(timbre, 'UUID') ?? null };
}

/** Paso 1: lee lo que hace falta y arma el formulario. No escribe nada, ni en Kepler ni en la Suite. */
export async function prepararAltaCobroCfdi(ctx: ContextoAltaKepler, p: PeticionAltaCobroCfdi): Promise<Preparacion> {
  const malaFecha = validarFechaDelCobro(p.fecha, ctx.hoy);
  if (malaFecha) return { ok: false, motivo: malaFecha };
  if (!ctx.nombreSucursal.trim()) return { ok: false, motivo: `Sin el nombre de la sucursal ${p.sucursal}` };
  const total = Math.round(p.pagos.reduce((s, x) => s + x.monto, 0) * 100) / 100;
  if (!(total > 0)) return { ok: false, motivo: 'El cobro no aplica ningún importe' };

  const banco = await ctx.kepler.query(
    `SELECT btrim(c1::text) AS codigo, btrim(c2::text) AS nombre, btrim(c4::text) AS moneda FROM md.kdb1 WHERE btrim(c1::text) = $1`,
    [p.banco],
  );
  if (banco.rowCount !== 1) return { ok: false, motivo: `El banco «${p.banco}» no está (o está repetido) en el catálogo de Kepler ${p.sucursal}` };
  const b = banco.rows[0] as { codigo: string; nombre: string; moneda: string };

  const llave = llaveDelContador({ sucursal: p.sucursal, ...COBRO_CFDI });
  if (!llave.ok) return llave;
  const contador = await ctx.kepler.query(`SELECT c4 FROM md.sqliov WHERE c1 = $1 AND c2 = 0 AND c3 = 0`, [llave.valor]);
  if (contador.rowCount !== 1) return { ok: false, motivo: `Kepler ${p.sucursal} no tiene el contador ${llave.valor}` };
  const max = await ctx.kepler.query(
    `SELECT coalesce(max(c6::int), 0)::int AS m FROM md.kdm1
      WHERE c1 = $1 AND c2 = 'U' AND c3 = 'A' AND c4 = 7 AND c5 = 1 AND c6 ~ '^[0-9]+$'`,
    [p.sucursal],
  );
  const folio = decidirFolio({ contador: leerContador(contador.rows[0].c4), maximo: Number(max.rows[0]?.m ?? 0) });
  if (!folio.ok) return folio;

  // Que nadie lo haya capturado ya: un cobro CFDI vivo del cliente, del mismo importe, desde la fecha del pago.
  const vivos = await ctx.kepler.query(
    `SELECT btrim(c6) AS folio FROM md.kdm1
      WHERE c1 = $1 AND c2 = 'U' AND c3 = 'A' AND c4 = 7 AND btrim(c10) = $2
        AND c9::date >= $3::date AND btrim(coalesce(c43, '')) <> 'C' AND round(c16::numeric, 2) = $4::numeric`,
    [p.sucursal, p.cliente, p.pago.fecha, total.toFixed(2)],
  );
  if ((vivos.rowCount ?? 0) > 0) {
    return { ok: false, motivo: `Ya hay un cobro CFDI vivo de ${p.cliente} por ${total.toFixed(2)} desde el ${p.pago.fecha} (folio ${vivos.rows.map((r) => r.folio).join(', ')}): no se da de alta otro` };
  }

  const enviar = ctx.enviar ?? enviarAKepler;
  let cliente: KNodo | undefined;
  try {
    const r = leerRespuesta(await enviar(ctx.sesion, mensajeXsp(ctx.sesion, PAGINA_COBRO_CFDI, 'FE4LibPrPagos', 'GetDatosCliente', [p.sucursal, p.cliente, p.fecha, '1'])));
    cliente = elementos(r).find((n) => n.nombre === 'resLib');
  } catch (e) {
    return { ok: false, motivo: `Kepler ${p.sucursal} no dio los datos del cliente: ${(e as Error).message}` };
  }
  if (!cliente) return { ok: false, motivo: `Kepler ${p.sucursal} no dio los datos del cliente ${p.cliente} (sin resLib)` };

  const entrada: Omit<EntradaDocNewCobro, 'cliente'> = {
    sucursal: { codigo: p.sucursal, nombre: ctx.nombreSucursal },
    folioSiguiente: `UA0701-${folio.valor.folio}`,
    banco: b,
    fecha: p.fecha,
    pagos: p.pagos,
    pago: p.pago,
    sesion: { usuario: ctx.sesion.usuario, rol: ctx.sesion.rol, idioma: ctx.sesion.idioma, nombreUsuario: ctx.sesion.nombreUsuario, fechaServidor: ctx.hoy },
    regimenes: ctx.regimenes,
  };
  const armado = armarDocNewCobro({ cliente, ...entrada });
  if (!armado.ok) return armado;
  return { ok: true, valor: { peticion: p, entrada, formulario: armado.formulario, monto: armado.monto, folioPrevisto: folio.valor.folio, banco: b } };
}

const resLibDe = (b: Uint8Array): KNodo | undefined => elementos(leerRespuesta(b)).find((n) => n.nombre === 'resLib');
const okDe = (b: Uint8Array): boolean => elementos(resLibDe(b)).find((n) => n.nombre === 'ok')?.valor?.trim() === '1';

/** Paso 2: pide el alta, con la secuencia de la pantalla. **Timbra ante el SAT.** Sin el interruptor no manda nada. */
export async function darDeAltaCobroCfdi(
  ctx: ContextoAltaKepler,
  a: AltaPreparada,
  o: { encendida: boolean; ensayo?: boolean },
): Promise<ResultadoDocNew> {
  const suc = a.peticion.sucursal;
  if (!o.encendida && !o.ensayo) return { estado: 'apagada', motivo: `El alta de cobros CFDI está apagada en la ${suc}` };
  const ses = (ctx.abrirSesion ?? abrirSesionKepler)(ctx.sesion, PAGINA_COBRO_CFDI);
  const configuracion = comandosXsp({ libreria: 'FE4LibPr', funcion: 'ObtenConfiguracion', argumentos: [suc, 'U', 'A', '7', '1', '0'] });
  try {
    // Lo que la pantalla corre antes de DocNew. Nada de esto escribe.
    let paso = 'la configuración del cobro CFDI';
    try {
      if (!okDe(await ses.pedir(configuracion))) return { estado: 'sin_enviar', motivo: `Kepler ${suc} no dio ${paso}` };
      paso = 'los datos del cliente';
      const cliente = resLibDe(await ses.pedir(comandosXsp({ libreria: 'FE4LibPrPagos', funcion: 'GetDatosCliente', argumentos: [suc, a.peticion.cliente, a.peticion.fecha, '1'] })));
      if (!cliente) return { estado: 'sin_enviar', motivo: `Kepler ${suc} no dio ${paso}` };
      const otra = armarDocNewCobro({ cliente, ...a.entrada });
      if (!otra.ok) return { estado: 'sin_enviar', motivo: `Con los datos de este momento ya no se arma: ${otra.motivo}` };
      if (JSON.stringify(otra.formulario) !== JSON.stringify(a.formulario)) {
        return { estado: 'sin_enviar', motivo: 'Los datos del cliente cambiaron desde que se preparó (saldo, facturas o catálogo): hay que volver a preparar' };
      }
      // El reinicio va SOLO en su turno. Medido en la 08 el 2026-12-11: reinicio + configuración en un mismo envío →
      // contesta el reinicio (42 B, sin nodos) y la configuración se pierde; mandada después, en su turno, sí contesta.
      paso = 'el reinicio';
      await ses.pedir([comandoReinicio()]);
      paso = 'la configuración después del reinicio';
      if (!okDe(await ses.pedir(configuracion))) return { estado: 'sin_enviar', motivo: `Kepler ${suc} no dio ${paso}` };
      if (o.ensayo) return { estado: 'ensayada', motivo: 'Los cuatro turnos previos contestaron y el formulario coincide con el preparado; DocNew no se mandó' };
    } catch (e) {
      return { estado: 'sin_enviar', motivo: `Kepler ${suc} no contestó ${paso}: ${(e as Error).message}` };
    }
    let bytes: Uint8Array;
    try {
      bytes = await ses.pedir(comandosXsp({ libreria: 'libKDoc', funcion: 'DocNew', argumentos: [a.formulario] }), 180_000);
    } catch (e) {
      return { estado: 'incierta', motivo: `${(e as Error).message} — verificar en Kepler antes de repetir` };
    }
    try {
      return leerResultadoDocNew(leerRespuesta(bytes));
    } catch (e) {
      return { estado: 'incierta', motivo: `La respuesta de Kepler no se pudo leer (${(e as Error).message}) — verificar en Kepler antes de repetir` };
    }
  } finally {
    ses.cerrar();
  }
}

/** Los cobros CFDI vivos del cliente por ese importe desde la fecha del pago: el testigo de que el alta ocurrió. */
export async function verificarAltaCobroCfdi(
  kepler: ConsultaKepler,
  p: PeticionAltaCobroCfdi,
): Promise<{ folio: string; total: string; estatus: string }[]> {
  const total = Math.round(p.pagos.reduce((s, x) => s + x.monto, 0) * 100) / 100;
  const r = await kepler.query(
    `SELECT btrim(c6) AS folio, round(c16::numeric, 2)::text AS total, btrim(coalesce(c43, '')) AS estatus FROM md.kdm1
      WHERE c1 = $1 AND c2 = 'U' AND c3 = 'A' AND c4 = 7 AND btrim(c10) = $2 AND c9::date >= $3::date
        AND round(c16::numeric, 2) = $4::numeric ORDER BY c6`,
    [p.sucursal, p.cliente, p.pago.fecha, total.toFixed(2)],
  );
  return r.rows as { folio: string; total: string; estatus: string }[];
}
