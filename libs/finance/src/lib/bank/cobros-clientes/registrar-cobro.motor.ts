import type { PeticionAltaCobroCfdi, ResultadoDocNew } from '../../customer-ledger/cobro-docnew.escritor';
import { peticionDeAlta } from './peticion-alta';
import type { PropuestaCobro } from './propuesta-cobro';

/**
 * `[CAU.1.3]` — **El motor del alta de un cobro de cliente en Kepler, desde un depósito del banco.** Sin Nest ni Knex:
 * la bitácora y Kepler entran por interfaces, así la prueba ejerce ESTE código con dobles, y el servicio sólo cablea.
 *
 * ── El orden, y por qué ─────────────────────────────────────────────────────────────────────────────────────────
 *  1. **La petición** sale de la propuesta que el servidor recalcula (nunca de lo que manda la pantalla). Si no está
 *     lista o algo no está medido, no se toca nada.
 *  2. **La bitácora primero.** Si ya está `escrito` o `cedido`, se devuelve eso (doble clic, reintento: no duplica). Si
 *     otro lo tiene `escribiendo` desde hace menos de `MINUTOS_EN_VUELO`, está ocupado.
 *  3. **El interruptor** de la sucursal. Apagado no escribe ni deja renglón. El **ensayo** corre con el interruptor
 *     apagado: los turnos previos a `DocNew`, sin `DocNew`, y tampoco deja renglón.
 *  4. **Kepler antes de reclamar**: si ya hay un cobro CFDI vivo del cliente por ese importe desde el día del depósito,
 *     no se da de alta otro. Es `cedido` (lo tecleó una persona) o, si nuestra última vuelta quedó en duda, `escrito`
 *     (la respuesta se perdió pero el alta ocurrió).
 *  5. **Reclamar** (`escribiendo`, `attempts + 1`, optimista). Sólo quien reclama manda el alta.
 *  6. **El alta.** `DocNew` timbra: una respuesta ilegible o una excepción es `en_duda`, y se verifica en Kepler antes
 *     de repetir (paso 4 de la vuelta siguiente).
 */

export const MINUTOS_EN_VUELO = 10;

export type EstadoAlta = 'escribiendo' | 'escrito' | 'cedido' | 'rechazado' | 'en_duda' | 'apagado';

export interface FilaAlta {
  statement_line_id: string;
  status: EstadoAlta;
  attempts: number;
  kepler_folio: string | null;
  kepler_uuid: string | null;
  note: string | null;
  /** ISO. */
  updated_at: string;
}

export interface NuevaAlta {
  statement_line_id: string;
  kepler_branch: string;
  customer_code: string;
  invoice_docto: string;
  bank_key: string;
  deposit_date: string;
  amount: number;
  payment_form: string;
  evidence: Record<string, unknown>;
}

export interface CamposAlta {
  status: EstadoAlta;
  kepler_folio: string | null;
  kepler_uuid: string | null;
  note: string | null;
  written_at: string | null;
}

export interface BitacoraAltas {
  leer(statementLineId: string): Promise<FilaAlta | null>;
  /** Inserta `escribiendo` o, si hay previo, lo pasa a `escribiendo` sólo si sigue con su estado e intentos. */
  reclamar(n: NuevaAlta, previo: FilaAlta | null): Promise<boolean>;
  guardar(statementLineId: string, c: CamposAlta): Promise<void>;
}

export type AltaEnKepler =
  | { preparada: false; motivo: string }
  | { preparada: true; resultado: ResultadoDocNew };

export interface KeplerAltas {
  encendida(sucursal: string): { encendida: boolean; motivo: string | null };
  /** Los cobros CFDI vivos del cliente por ese importe desde la fecha del pago (`verificarAltaCobroCfdi`). */
  vivos(p: PeticionAltaCobroCfdi): Promise<{ folio: string; estatus: string }[]>;
  /** Prepara (sólo lee) y, si se pudo, pide el alta (o el ensayo). */
  alta(p: PeticionAltaCobroCfdi, o: { ensayo: boolean }): Promise<AltaEnKepler>;
}

export interface DepositoAlta {
  statement_line_id: string;
  fecha: string;
  hora: string | null;
  propuesta: PropuestaCobro;
  /** La clave del banco en el catálogo de Kepler de la sucursal del cliente. */
  banco: string | null;
  /** El catálogo de formas de pago de Kepler de esa sucursal (`kepler_ods.kdfe33satfopg`): clave → descripción. */
  formas: Readonly<Record<string, string>>;
}

export type ResultadoRegistro =
  | { estado: 'escrito' | 'cedido' | 'ya_estaba'; folio: string; uuid: string | null; motivo: string | null }
  | { estado: 'rechazado' | 'en_duda' | 'apagado' | 'no_listo' | 'ocupado' | 'ensayado'; folio: null; uuid: null; motivo: string };

export interface DependenciasRegistro {
  bitacora: BitacoraAltas;
  kepler: KeplerAltas;
  /** Hora de México: `hoy` `YYYY-MM-DD`, `hora` `HH:MM`, `iso` el instante. */
  ahora: { hoy: string; hora: string; iso: string };
}

const VIVO = (e: string) => e.trim().toUpperCase() !== 'C';
/** El folio de Kepler, 7 dígitos, venga como `0000672` o como `UA0701-0000672`. */
export function folioDeKepler(raw: string | null | undefined): string | null {
  const m = /(\d{7})\s*$/.exec(String(raw ?? ''));
  return m ? m[1] : null;
}

const sin = (estado: Exclude<ResultadoRegistro['estado'], 'escrito' | 'cedido' | 'ya_estaba'>, motivo: string): ResultadoRegistro =>
  ({ estado, folio: null, uuid: null, motivo });

export async function registrarCobroCliente(d: DepositoAlta, dep: DependenciasRegistro, o: { ensayo: boolean }): Promise<ResultadoRegistro> {
  // 1. La petición.
  const pet = peticionDeAlta(d.propuesta, { fecha: d.fecha, hora: d.hora }, d.banco, dep.ahora, d.formas);
  if (!pet.ok) return sin('no_listo', pet.motivo);
  const p = pet.valor.peticion;

  // 2. La bitácora.
  const previo = await dep.bitacora.leer(d.statement_line_id);
  if (previo && (previo.status === 'escrito' || previo.status === 'cedido') && previo.kepler_folio) {
    return { estado: 'ya_estaba', folio: previo.kepler_folio, uuid: previo.kepler_uuid, motivo: previo.note };
  }
  const enVuelo = previo?.status === 'escribiendo'
    && Date.parse(dep.ahora.iso) - Date.parse(previo.updated_at) < MINUTOS_EN_VUELO * 60_000;
  if (enVuelo) return sin('ocupado', 'Otra persona lo está registrando en este momento');
  const quizaNuestro = previo?.status === 'en_duda' || previo?.status === 'escribiendo';

  // 3. El interruptor; el ensayo no escribe.
  const conf = dep.kepler.encendida(p.sucursal);
  if (o.ensayo) {
    const r = await dep.kepler.alta(p, { ensayo: true });
    if (!r.preparada) return sin('rechazado', r.motivo);
    return r.resultado.estado === 'ensayada' ? sin('ensayado', r.resultado.motivo) : sin('rechazado', 'motivo' in r.resultado ? r.resultado.motivo : 'El ensayo no contestó como se esperaba');
  }
  if (!conf.encendida) return sin('apagado', conf.motivo ?? `El registro de cobros en Kepler está apagado en la ${p.sucursal}`);

  const nueva: NuevaAlta = {
    // `[CAU.4.5]` Con reparto: todas las facturas en `invoice_docto` y el depósito entero en `amount`; el monto de cada una
    // viaja en la evidencia (`peticion.pagos`).
    statement_line_id: d.statement_line_id, kepler_branch: p.sucursal, customer_code: p.cliente, invoice_docto: p.pagos.map((x) => x.docto).join(', '),
    bank_key: p.banco, deposit_date: p.pago.fecha, amount: Math.round(p.pagos.reduce((t, x) => t + x.monto * 100, 0)) / 100, payment_form: p.pago.formaPago.clave,
    evidence: { propuesta: d.propuesta, peticion: p, hora_de: pet.valor.hora_de, version: d.propuesta.estado === 'lista' && d.propuesta.reparto ? 'CAU.4.5' : 'CAU.1.3' },
  };
  const guardar = async (c: Partial<CamposAlta> & { status: EstadoAlta }): Promise<void> =>
    dep.bitacora.guardar(d.statement_line_id, { kepler_folio: null, kepler_uuid: null, note: null, written_at: null, ...c });

  // 4. Kepler antes de reclamar.
  const vivos = (await dep.kepler.vivos(p)).filter((v) => VIVO(v.estatus));
  if (vivos.length) {
    const folio = vivos.length === 1 ? folioDeKepler(vivos[0].folio) : null;
    if (!(await dep.bitacora.reclamar(nueva, previo))) return sin('ocupado', 'Otra persona lo está registrando en este momento');
    if (!folio) {
      const motivo = `Kepler ya tiene ${vivos.length} cobros vivos de ${p.cliente} por este importe (${vivos.map((v) => v.folio).join(', ')}): revisar cuál es`;
      await guardar({ status: 'rechazado', note: motivo });
      return sin('rechazado', motivo);
    }
    const status = quizaNuestro ? 'escrito' : 'cedido';
    const note = quizaNuestro
      ? `La respuesta de Kepler se había perdido; el cobro ${folio} sí quedó`
      : `Kepler ya tenía el cobro ${folio}: lo registró una persona`;
    await guardar({ status, kepler_folio: folio, note, written_at: quizaNuestro ? dep.ahora.iso : null });
    return { estado: status, folio, uuid: null, motivo: note };
  }

  // 5. Reclamar.
  if (!(await dep.bitacora.reclamar(nueva, previo))) return sin('ocupado', 'Otra persona lo está registrando en este momento');

  // 6. El alta.
  let r: AltaEnKepler;
  try {
    r = await dep.kepler.alta(p, { ensayo: false });
  } catch (e) {
    r = { preparada: true, resultado: { estado: 'incierta', motivo: `El alta falló sin decir qué pasó (${(e as Error)?.message}): verificar en Kepler antes de repetir` } };
  }
  if (!r.preparada) {
    await guardar({ status: 'rechazado', note: r.motivo });
    return sin('rechazado', r.motivo);
  }
  const res = r.resultado;
  if (res.estado === 'alta' || res.estado === 'incierta') {
    let folio = res.estado === 'alta' ? folioDeKepler(res.folio) : null;
    const uuid = res.estado === 'alta' ? res.uuid : null;
    if (!folio) {
      const ahora = (await dep.kepler.vivos(p).catch((): { folio: string; estatus: string }[] => [])).filter((v) => VIVO(v.estatus));
      folio = ahora.length === 1 ? folioDeKepler(ahora[0].folio) : null;
    }
    if (folio) {
      const note = uuid ? `Cobro ${folio} timbrado` : `Cobro ${folio} dado de alta; el UUID se lee en Kepler`;
      await guardar({ status: 'escrito', kepler_folio: folio, kepler_uuid: uuid, note, written_at: dep.ahora.iso });
      return { estado: 'escrito', folio, uuid, motivo: note };
    }
    const motivo = res.estado === 'incierta' ? res.motivo : 'Kepler dijo que dio de alta pero no se encontró el cobro: verificar en Kepler antes de repetir';
    await guardar({ status: 'en_duda', note: motivo });
    return sin('en_duda', motivo);
  }
  if (res.estado === 'apagada') {
    await guardar({ status: 'apagado', note: res.motivo });
    return sin('apagado', res.motivo);
  }
  const motivo = res.estado === 'rechazada' ? `Kepler no lo dio de alta: ${res.error}` : res.motivo;
  await guardar({ status: 'rechazado', note: motivo });
  return sin('rechazado', motivo);
}
