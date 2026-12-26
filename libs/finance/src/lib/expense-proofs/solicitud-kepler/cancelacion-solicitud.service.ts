import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Knex } from 'knex';
import { TenantContextService, TenantKnexService, horaMx, todayMx } from '@megadulces/platform-core';
import {
  CAMINO_QUIEN_AUTORIZA, CANCELADA_ANTES_DE_KEPLER, CANCELADA_POR_QUIEN_AUTORIZA, CANCELADA_POR_QUIEN_LA_PIDIO, CANCELADA_YA_EN_KEPLER, DIAS_CANCELADAS_A_LA_VISTA, FINANCE_NOTIFIER_PORT, KIND_CANCELACION_SOLICITUD, SIN_ESCRIBIR_EN_KEPLER,
  cancelacionDesdeAprobacion, caminoDeCancelacion, motivoDeCancelacion, planDeCancelacion, puedeDecidirCancelacion,
  type CancelacionDecidida, type CancelacionEnLista, type CancelacionPedida, type CancelacionesDeSolicitudes, type FinanceNotifierPort,
  type IdentidadQueDecide, type IntentoEnLista,
} from '@megadulces/contracts';

import { ExpenseProofsService } from '../expense-proofs.service';
import { KeplerGastoCancelacionAdapter, type OriginalDelGasto, type ResultadoCancelacionGasto } from '../comprobacion-kepler/kepler-gasto-cancelacion.adapter';
import { CancelacionEnDudaException, SolicitudGastoService } from './solicitud-gasto.service';
import { COLUMNAS_DEL_VALE, PETICION_ABIERTA, type ValeLeidoParaCancelar } from './cancelacion-solicitud.lectura';
import {
  cierreConLoAnterior, cierreDelVale, desenlaceDeKepler, gastoDelVale, gastoGuardado, gastosCanceladosHoy, interruptorDeCancelacionGasto,
  intentoDe, pagosDelGastoEnLaSuite, puedeRetomar, sucursalesConCancelacionGasto, textoDeKepler, textoGastoVivoSinCancelar, trasNoEscribir,
  turnoDeLaSucursal, yaLoVioElOds,
  type DesenlaceDeKepler, type GastoDeLaPeticion, type IntentoDeCancelacion, type LoQueHizoKepler,
} from './cancelacion-con-gasto';

/**
 * `[PGP.122.23]` — **Cancelar una solicitud de gasto desde «Mis gastos»** (pedido de Francisco, 2026-12-08). Las reglas
 * viven en el contrato (`cancelacion-solicitud.contract.ts`); aquí sólo se leen, se escriben y se avisan.
 *
 *  · **Sin firmar** (y Kepler no la tiene): se cancela en el acto, sólo en la Suite. Queda registrada como `executed`.
 *  · **Firmada**: queda pedida (`pending_approval`) y la decide alguien con `FINANCE_EXPENSES_COMPROBAR` que no la pidió.
 *    Autorizar la cancela en Kepler con la F3 que ya existe (`SolicitudGastoService.cancelarEnKepler`, el mismo efecto
 *    que «Cancela sol gasto» de Kepler), o sólo en la Suite si Kepler nunca la recibió. Si no se puede (se está
 *    escribiendo, Kepler dijo que no), la petición sigue pendiente con lo que pasó, y nada se escribe.
 *  · **Con su gasto X-A-10 vivo** (`[PGP.265]`): con el interruptor `cancelacion_gasto` de la sucursal encendido,
 *    autorizar cancela en Kepler el gasto y después la solicitud, en una sola transacción
 *    (`KeplerGastoCancelacionAdapter`), y cierra el vale como lo cierra el lazo. Apagado, se dice qué hacer en Kepler.
 *
 *  · **Quien autoriza** (DS76): la cancela desde el vale en Aprobación, en el acto, sin que se la pidan en la Suite.
 *
 * **Autorizar reclama la petición** (`pending_approval` → `approved`, con el vale tomado `FOR UPDATE`) antes de hablar con
 * Kepler, con un intento que sólo su dueño cierra o suelta (`payload.intento.id`). Así «Autorizar» y «No autorizar», o dos
 * que autorizan a la vez, nunca hacen las dos cosas. Si Kepler no contestó al confirmar, la petición se queda `approved`
 * y a la vista; volver a autorizarla lee Kepler y no repite (anexo de cancelación de gasto §5).
 *
 * ⛔ No hay tabla nueva: el registro es `finance.proposed_actions` (el de la reapertura), y la foto de Kepler de antes de
 * cancelar el gasto queda en su `payload`.
 */

/** Los estados de un vale ya FIRMADO. */
const FIRMADAS: readonly string[] = ['aprobada', 'revision', 'validada'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** Tope de renglones de la lista de quien autoriza (decididas + pendientes de 30 días: hoy son decenas). */
const TOPE_LISTA = 500;

type Trx = Knex | Knex.Transaction;

interface FilaDeLista extends ValeLeidoParaCancelar {
  a_id: string; a_estado: string; a_motivo: string | null; a_pidio: string | null; a_camino: string | null; a_status_antes: string | null;
  a_created_at: Date | string; a_decided_by: string | null; a_decided_at: Date | string | null; a_resultado: string | null;
  a_intento: unknown;
}

/** Lo que se lee de la petición al decidir. */
interface PeticionLeida {
  id: string; estado: string; descripcion: string | null; created_by: string | null; proof_id: string; payload: unknown;
}

/** Lo que decide el reclamo, con la petición y el vale tomados. */
type Reclamo =
  /** No se reclamó (o ya estaba reclamada y se queda así): el porqué ya quedó anotado en la petición. */
  | { tipo: 'frenado'; motivo: string }
  /** Reclamada para cancelar el gasto X-A-10 y su solicitud. `porElOds`: Kepler ya los tiene cancelados, sólo se cierra. */
  | { tipo: 'gasto'; gasto: GastoDeLaPeticion; intento: IntentoDeCancelacion; anterior: IntentoDeCancelacion | null; porElOds: boolean }
  /** Reclamada para lo que el vale pide hoy (`planDeCancelacion`): la F3, sólo la Suite o ya cerrada. */
  | { tipo: 'plan'; intento: IntentoDeCancelacion; anterior: IntentoDeCancelacion | null };

/** El intento ya no es de quien lo tenía: otra persona lo retomó. */
class TurnoPerdidoException extends ConflictException {}

const iso = (v: Date | string | null | undefined): string | null => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
const nombreDe = (q: IdentidadQueDecide): string => String(q.full_name || q.username || '').trim();
const ultimoIntento = (texto: string): string => `Último intento: ${texto}`.slice(0, 500);

@Injectable()
export class CancelacionSolicitudService {
  private readonly logger = new Logger(CancelacionSolicitudService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    /** Sólo por `identidadDe`: la resolución del padrón vive en UN lugar (`dueno-no-decide.spec`). */
    private readonly vales: ExpenseProofsService,
    /** La F3: cancelar en Kepler la solicitud que escribió la Suite. No se escribe otro motor. */
    private readonly solicitudes: SolicitudGastoService,
    @Optional() @Inject(FINANCE_NOTIFIER_PORT) private readonly notifier?: FinanceNotifierPort,
    /** `[PGP.265]` Cancelar en Kepler el gasto X-A-10 y su solicitud. Sin él, se dice que se cancele en Kepler. */
    @Optional() private readonly gastos?: KeplerGastoCancelacionAdapter,
  ) {}

  // ── Quien pidió el gasto ──────────────────────────────────────────────────────────────────────

  /**
   * **Cancelar (o pedir que se cancele) la solicitud.** Una sola puerta para la persona: la regla decide si es
   * automática o pide autorización, con el vale tomado `FOR UPDATE` (si alguien la firma en el mismo instante, la
   * firma espera y después ya no la encuentra «por aprobar», o al revés: la cancelación ve que ya está firmada).
   */
  async pedir(proofId: unknown, motivo: unknown, quien: IdentidadQueDecide): Promise<CancelacionPedida> {
    const id = String(proofId ?? '').trim().toLowerCase();
    if (!UUID.test(id)) throw new BadRequestException('Vale inválido');
    const m = motivoDeCancelacion(motivo);
    if (!m.ok) throw new BadRequestException(m.error);
    const tenantId = this.tenantCtx.requireTenantId();
    const yo = await this.vales.identidadDe(quien);
    const actor = nombreDe(yo);
    if (!actor) throw new ForbiddenException('No se pudo identificar quién pide la cancelación.');

    const r = await this.tk.run(async (trx) => {
      const v = await trx('finance.expense_proofs').where({ id }).forUpdate().first([...COLUMNAS_DEL_VALE]) as ValeLeidoParaCancelar | undefined;
      if (!v) throw new NotFoundException('No existe ese vale');
      // Pedida o ya autorizada y sin cerrar (`[PGP.265]`): no se pide dos veces.
      const pendiente = await trx('finance.proposed_actions')
        .where({ tenant_id: tenantId, kind: KIND_CANCELACION_SOLICITUD }).whereIn('estado', [...PETICION_ABIERTA])
        .whereRaw(`payload->>'proof_id' = ?`, [id]).first('id');
      const ver = caminoDeCancelacion(v, yo, !!pendiente);
      if (!ver.puede) throw new ConflictException(ver.explicacion);

      const payload = { proof_id: id, camino: ver.camino, solicita: actor, solicita_usuario: yo.username || null, status_antes: v.status,
        folio_solicitud: v.folio_solicitud, sucursal: v.sucursal, aprobador: v.aprobado_por || v.validated_by || null };
      const titulo = `Cancelar la solicitud ${v.folio_solicitud || 'sin folio'}${v.sucursal ? ` (${v.sucursal})` : ''}`;
      const importe = Number(v.importe) || null;

      if (ver.camino === 'automatica') {
        // Condicionada a lo mismo que la regla leyó: si cambió (la firmaron), 0 filas y nada se registra.
        const n = await trx('finance.expense_proofs').where({ id, status: 'recibida' }).whereNull('folio_solicitud')
          .where((w) => w.whereNull('kepler_request_status').orWhere('kepler_request_status', 'pending'))
          .update({
            status: 'rechazada', validated_by: actor, validated_at: trx.fn.now(),
            motivo_rechazo: `${CANCELADA_POR_QUIEN_LA_PIDIO}: ${m.motivo}`.slice(0, 500),
            kepler_request_status: 'cancelled', kepler_request_next_at: null,
            kepler_request_note: 'Cancelada por quien la pidió antes de firmarse: Kepler nunca la tuvo', updated_at: trx.fn.now(),
          });
        if (!n) throw new ConflictException('La solicitud cambió mientras tanto (quizá ya la firmaron): vuelve a abrirla.');
        const [a] = await trx('finance.proposed_actions').insert({
          tenant_id: trx.raw('public.current_tenant_id()'), kind: KIND_CANCELACION_SOLICITUD, titulo, descripcion: m.motivo,
          payload: JSON.stringify(payload), estado: 'executed', origen: 'humano', importe, created_by: actor,
          decided_at: trx.fn.now(), executed_at: trx.fn.now(),
          resultado: 'Cancelada sin autorización: nadie la había firmado y Kepler no la tenía',
        }).returning(['id']);
        return { id: String(a.id), estado: 'cancelada' as const, v };
      }

      const [a] = await trx('finance.proposed_actions').insert({
        tenant_id: trx.raw('public.current_tenant_id()'), kind: KIND_CANCELACION_SOLICITUD, titulo, descripcion: m.motivo,
        payload: JSON.stringify(payload), estado: 'pending_approval', origen: 'humano', importe, created_by: actor,
      }).returning(['id']);
      return { id: String(a.id), estado: 'pedida' as const, v };
    });

    if (r.estado === 'pedida') {
      // A quien la firmó, como la reapertura (GX.29): es su firma la que se deshace. Sin firmante conocido, a nadie
      // en particular: la lista de Aprobación la muestra igual.
      const aprobador = String(r.v.aprobado_por || r.v.validated_by || '').trim();
      if (aprobador) {
        void this.notifier?.notify?.(tenantId, {
          key: `cancelacion_solicitud:${id}`, type: 'vale_resuelto', severity: 'warn',
          title: 'Te piden cancelar un gasto que aprobaste',
          message: `${r.v.folio_solicitud || 'Sin folio'} · ${r.v.proveedor || 'sin proveedor'}: ${m.motivo}`,
          route: '/finanzas/aprobacion-gastos?pestana=cancelaciones', para_usuario: aprobador,
          data: { proof_id: id, cancelacion_id: r.id },
        })?.catch?.(() => undefined);
      }
    }
    this.logger.log(`[PGP.122.23] vale ${id}: ${r.estado === 'cancelada' ? 'cancelado sin firmar' : 'cancelación pedida'} por ${actor}: ${m.motivo}`);
    return { id: r.id, proof_id: id, camino: r.estado === 'cancelada' ? 'automatica' : 'autorizacion', estado: r.estado };
  }

  // ── Quien autoriza gastos ─────────────────────────────────────────────────────────────────────

  /**
   * **La lista de quien autoriza**: lo pendiente (de cualquier fecha), lo autorizado que no se ha cerrado (`approved`,
   * con su intento) y lo cerrado de los últimos `DIAS_CANCELADAS_A_LA_VISTA` días, partido en lo que pidió autorización y
   * lo que se canceló solo.
   */
  async lista(): Promise<CancelacionesDeSolicitudes> {
    const tenantId = this.tenantCtx.requireTenantId();
    const { filas, conGasto } = await this.tk.run(async (trx) => {
      const filas = await trx('finance.proposed_actions as a')
        .join('finance.expense_proofs as p', trx.raw(`p.id::text = a.payload->>'proof_id'`))
        .where({ 'a.tenant_id': tenantId, 'a.kind': KIND_CANCELACION_SOLICITUD })
        .where((w) => w.whereIn('a.estado', [...PETICION_ABIERTA])
          .orWhereRaw(`coalesce(a.decided_at, a.created_at) > now() - (? || ' days')::interval`, [String(DIAS_CANCELADAS_A_LA_VISTA)]))
        .orderBy('a.created_at', 'asc').limit(TOPE_LISTA)
        .select(...COLUMNAS_DEL_VALE.map((c) => `p.${c}`),
          'a.id as a_id', 'a.estado as a_estado', 'a.descripcion as a_motivo', 'a.created_by as a_pidio', trx.raw(`a.payload->>'camino' AS a_camino`), trx.raw(`a.payload->>'status_antes' AS a_status_antes`),
          'a.created_at as a_created_at', 'a.decided_by as a_decided_by', 'a.decided_at as a_decided_at', 'a.resultado as a_resultado',
          trx.raw(`a.payload->'intento' AS a_intento`)) as FilaDeLista[];
      // `[PGP.265]` Dónde puede la Suite cancelar hoy el gasto: el adaptador, la bandera del servidor y el interruptor.
      const conGasto = this.gastos?.encendida() ? await sucursalesConCancelacionGasto(trx) : new Set<string>();
      return { filas, conGasto };
    });
    const gastoDesdeLaSuite = (s: string | null): boolean => !!s && conGasto.has(s) && this.gastos?.disponible(s).ok === true;

    const out: CancelacionesDeSolicitudes = { por_autorizar: [], decididas: [], sin_aprobar: [], dias: DIAS_CANCELADAS_A_LA_VISTA };
    for (const f of filas) {
      const estado = f.a_estado === 'pending_approval' || f.a_estado === 'approved' || f.a_estado === 'executed' || f.a_estado === 'rejected' ? f.a_estado : null;
      if (!estado) continue;
      const plan = planDeCancelacion(f);
      const fila: CancelacionEnLista = {
        id: String(f.a_id), proof_id: String(f.id), folio_solicitud: f.folio_solicitud ?? null, sucursal: f.sucursal ?? null,
        proveedor: f.proveedor ?? null, importe: Number(f.importe) || 0, pidio: f.a_pidio ?? null, motivo: String(f.a_motivo ?? ''),
        pedida_at: iso(f.a_created_at) ?? '', status_vale: f.status ?? null, plan,
        decidida_por: f.a_decided_by ?? null, decidida_at: iso(f.a_decided_at), estado, nota: f.a_resultado ?? null,
        ...(f.a_camino === CAMINO_QUIEN_AUTORIZA ? { por_quien_autoriza: true } : {}),
        ...(estado === 'approved' ? { intento: this.intentoEnLista(f.a_intento) } : {}),
        ...(plan.accion === 'gasto_vivo' ? { gasto_desde_la_suite: gastoDesdeLaSuite(f.sucursal ?? null) } : {}),
      };
      if (f.a_camino === 'automatica') { if (estado === 'executed') out.sin_aprobar.push(fila); }
      // DS76: la que canceló quien autoriza va con las de su clase: sin firmar abajo, firmada con las ya decididas.
      else if (f.a_camino === CAMINO_QUIEN_AUTORIZA) { if (estado === 'executed') (FIRMADAS.includes(String(f.a_status_antes)) ? out.decididas : out.sin_aprobar).push(fila); }
      // Autorizada y sin cerrar: sigue esperando a quien autoriza (en duda, o le falta el cierre).
      else if (estado === 'pending_approval' || estado === 'approved') out.por_autorizar.push(fila);
      else out.decididas.push(fila);
    }
    // Lo cerrado, lo más nuevo arriba: es lo que se viene a confirmar. Lo pendiente, lo más viejo arriba.
    const nuevoPrimero = (x: CancelacionEnLista, y: CancelacionEnLista) => String(y.decidida_at ?? y.pedida_at).localeCompare(String(x.decidida_at ?? x.pedida_at));
    out.decididas.sort(nuevoPrimero);
    out.sin_aprobar.sort(nuevoPrimero);
    return out;
  }

  private intentoEnLista(raw: unknown): IntentoEnLista {
    const i = intentoDe({ intento: raw });
    return {
      estado: i && i.estado !== 'hecho' ? i.estado : 'en_curso',
      desde: i?.desde || null, autorizo: i?.autoriza || null, motivo: i?.motivo ?? null,
    };
  }

  /**
   * **Autorizar o no.** Lo decide quien tiene `COMPROBAR` (lo exige el controlador) y no pidió ese gasto.
   * Autorizar ejecuta lo que el vale pide HOY (`planDeCancelacion` sobre la lectura con candado), no lo que pedía cuando
   * se armó la lista. Si Kepler no deja, la petición sigue pendiente con el porqué, y el vale no se toca.
   */
  async decidir(cancelacionId: unknown, autoriza: boolean, nota: unknown, quien: IdentidadQueDecide): Promise<CancelacionDecidida> {
    const cid = String(cancelacionId ?? '').trim().toLowerCase();
    if (!UUID.test(cid)) throw new BadRequestException('Cancelación inválida');
    const tenantId = this.tenantCtx.requireTenantId();
    const yo = await this.vales.identidadDe(quien);
    const actor = nombreDe(yo);
    if (!actor) throw new ForbiddenException('No se pudo identificar quién decide.');
    if (autoriza) return this.autorizar(cid, tenantId, yo, actor);

    const textoNota = String(nota ?? '').trim().replace(/\s+/g, ' ').slice(0, 500) || null;
    const { a, v } = await this.tk.run(async (trx) => {
      const a = await this.leerPeticion(trx, cid, tenantId, false);
      if (a.estado === 'approved') {
        throw new ConflictException('Esa cancelación ya se autorizó y se está cancelando en Kepler: no se puede deshacer desde aquí. Si quedó en duda, vuelve a autorizarla.');
      }
      if (a.estado !== 'pending_approval') throw new ConflictException('Esa cancelación ya se decidió.');
      const v = await trx('finance.expense_proofs').where({ id: a.proof_id }).first([...COLUMNAS_DEL_VALE]) as ValeLeidoParaCancelar | undefined;
      if (!v) throw new NotFoundException('El vale de esa cancelación ya no existe');
      return { a, v };
    });
    const puede = puedeDecidirCancelacion(v.created_by, yo);
    if (!puede.puede) throw new ForbiddenException(puede.explicacion);
    await this.cerrar(cid, 'rejected', actor, textoNota);
    this.avisarAQuienPidio(tenantId, v, a.created_by, false, textoNota);
    this.logger.log(`[PGP.122.23] cancelación ${cid} del vale ${v.id}: NO autorizada por ${actor}${textoNota ? `: ${textoNota}` : ''}`);
    return { id: cid, proof_id: v.id, estado: 'rejected', resultado: textoNota ? `No se autorizó: ${textoNota}` : 'No se autorizó' };
  }

  /**
   * **Autorizar**: reclamar la petición y hacer lo que el vale pide hoy.
   *  1. El reclamo (`reclamar`), en una transacción con la petición y el vale tomados: los frenos y `approved`.
   *  2. Kepler, fuera de la transacción: el gasto (`KeplerGastoCancelacionAdapter`) o la F3 (`ejecutar`).
   *  3. El cierre, sólo con el intento propio: `executed`; o la vuelta a «por decidir»; o se queda en duda.
   */
  private async autorizar(cid: string, tenantId: string, yo: IdentidadQueDecide, actor: string): Promise<CancelacionDecidida> {
    const { r, a, v } = await this.tk.run(async (trx) => this.reclamar(trx, cid, tenantId, yo, actor));
    if (r.tipo === 'frenado') throw new ConflictException(r.motivo);
    const motivoVale = `${String(a.descripcion ?? '').trim()} (la pidió ${a.created_by || 'quien la pidió'})`;

    const resultado = r.tipo === 'gasto'
      ? await this.cancelarGasto(cid, v, r, motivoVale)
      : await this.cancelarPorElPlan(cid, v, r.intento, motivoVale);
    this.avisarAQuienPidio(tenantId, v, a.created_by, true, resultado);
    this.logger.log(`[PGP.122.23] cancelación ${cid} del vale ${v.id}: autorizada por ${r.intento.autoriza}${r.intento.reintento_por ? ` (la retomó ${r.intento.reintento_por})` : ''} — ${resultado}`);
    return { id: cid, proof_id: v.id, estado: 'executed', resultado };
  }

  private async leerPeticion(trx: Knex.Transaction, cid: string, tenantId: string, conCandado: boolean): Promise<PeticionLeida> {
    const q = trx('finance.proposed_actions').where({ id: cid, tenant_id: tenantId, kind: KIND_CANCELACION_SOLICITUD });
    if (conCandado) q.forUpdate();
    const a = await q.first('id', 'estado', 'descripcion', 'created_by', 'payload', trx.raw(`payload->>'proof_id' AS proof_id`)) as PeticionLeida | undefined;
    if (!a) throw new NotFoundException('No existe esa cancelación');
    return a;
  }

  /**
   * **El reclamo**, con la petición y el vale `FOR UPDATE`. Lo que frena antes de tocar Kepler queda anotado en la
   * petición (que sigue como estaba) y se devuelve `frenado`: quien llama lo dice después de confirmar la transacción.
   */
  private async reclamar(trx: Knex.Transaction, cid: string, tenantId: string, yo: IdentidadQueDecide, actor: string): Promise<{ r: Reclamo; a: PeticionLeida; v: ValeLeidoParaCancelar }> {
    const a = await this.leerPeticion(trx, cid, tenantId, true);
    if (a.estado !== 'pending_approval' && a.estado !== 'approved') throw new ConflictException('Esa cancelación ya se decidió.');
    const v = await trx('finance.expense_proofs').where({ id: a.proof_id }).forUpdate().first([...COLUMNAS_DEL_VALE]) as ValeLeidoParaCancelar | undefined;
    if (!v) throw new NotFoundException('El vale de esa cancelación ya no existe');
    const puede = puedeDecidirCancelacion(v.created_by, yo);
    if (!puede.puede) throw new ForbiddenException(puede.explicacion);

    const yaAutorizada = a.estado === 'approved';
    const anterior = yaAutorizada ? intentoDe(a.payload) : null;
    if (yaAutorizada) {
      const retomar = puedeRetomar(anterior, new Date());
      if (!retomar.puede) throw new ConflictException(retomar.explicacion);
    }
    // Lo que frena: la petición no cambia de estado. Pendiente, como siempre («Último intento»); ya autorizada, se queda
    // así (en duda o con el cierre pendiente) y sólo se anota en su intento.
    const frenar = async (motivo: string): Promise<{ r: Reclamo; a: PeticionLeida; v: ValeLeidoParaCancelar }> => {
      const q = trx('finance.proposed_actions').where({ id: cid, estado: a.estado });
      await q.update({
        resultado: ultimoIntento(motivo), updated_at: trx.fn.now(),
        ...(yaAutorizada && anterior ? { payload: trx.raw(`payload || ?::jsonb`, [JSON.stringify({ intento: { ...anterior, motivo } })]) } : {}),
      });
      return { r: { tipo: 'frenado', motivo }, a, v };
    };

    const nuevo: IntentoDeCancelacion = {
      id: randomUUID(), autoriza: anterior?.autoriza || actor, desde: new Date().toISOString(), estado: 'en_curso',
      reintento_por: anterior && anterior.autoriza && anterior.autoriza !== actor ? actor : null,
      motivo: null, kepler: anterior?.kepler ?? null, original: anterior?.original ?? null,
    };
    const tomar = async (extra: Record<string, unknown>): Promise<void> => {
      await trx('finance.proposed_actions').where({ id: cid, estado: a.estado }).update({
        estado: 'approved', updated_at: trx.fn.now(),
        // Quién y cuándo autorizó: la primera vez. Un reintento no cambia la decisión, sólo quién la retomó.
        ...(yaAutorizada ? {} : { decided_by: actor, decided_at: trx.fn.now() }),
        payload: trx.raw(`payload || ?::jsonb`, [JSON.stringify({ ...extra, intento: nuevo })]),
      });
    };

    // ── El gasto X-A-10: el que guardó un intento anterior, o el que el vale tiene vivo hoy ──────────────────────────
    const guardado = yaAutorizada ? gastoGuardado(a.payload) : null;
    const plan = planDeCancelacion(v);
    if (guardado || plan.accion === 'gasto_vivo') {
      const folio = guardado?.folio ?? (plan.accion === 'gasto_vivo' ? plan.folio : String(v.kepler_expense_folio ?? ''));
      const sinCancelar = (porque: string) => frenar(textoGastoVivoSinCancelar(folio, porque));
      // Un intento anterior que quizá quedó: si el lazo ya vio los dos cancelados en el ODS, sólo falta la Suite.
      if (guardado && yaLoVioElOds(v)) {
        await tomar({ gasto: guardado });
        return { r: { tipo: 'gasto', gasto: guardado, intento: nuevo, anterior, porElOds: true }, a, v };
      }
      // Primero lo del servidor: con todo apagado (hoy, en prod) se dice eso, no lo que le falta al vale.
      const servidor = this.frenoDelServidor(guardado?.sucursal ?? String(v.sucursal ?? ''));
      if (servidor) return sinCancelar(servidor);
      let gasto: GastoDeLaPeticion;
      if (guardado) gasto = guardado;
      else {
        const g = gastoDelVale(v);
        if (!g.ok) return sinCancelar(g.motivo);
        gasto = g.gasto;
      }
      const freno = await this.frenoDeLaSuite(trx, tenantId, gasto, cid);
      if (freno) return sinCancelar(freno);
      await tomar({ gasto });
      return { r: { tipo: 'gasto', gasto, intento: nuevo, anterior, porElOds: false }, a, v };
    }

    // ── Lo demás: lo que `ejecutar` haría hoy. Lo que de seguro no se puede, ni se reclama ───────────────────────────
    if (plan.accion === 'esperar') return frenar(plan.explicacion);
    await tomar({});
    return { r: { tipo: 'plan', intento: nuevo, anterior }, a, v };
  }

  /**
   * **Los frenos para cancelar el gasto desde la Suite**, en orden; `null` = puede. El adaptador revisa lo de Kepler (D2,
   * D3, D4 en el ERP, D5, permisos) con el gasto tomado. Aquí, primero el servidor: que el adaptador exista, su bandera
   * y la conexión de la sucursal.
   */
  private frenoDelServidor(sucursal: string): string | null {
    if (!this.gastos) return 'cancelar el gasto desde la Suite no está disponible en este servidor';
    const disponible = this.gastos.disponible(sucursal);
    return disponible.ok ? null : disponible.motivo;
  }

  /** Después, la Suite: el interruptor de la sucursal, D4 en la Suite y el tope del día, con el turno de la sucursal tomado. */
  private async frenoDeLaSuite(trx: Knex.Transaction, tenantId: string, g: GastoDeLaPeticion, cid: string): Promise<string | null> {
    await turnoDeLaSucursal(trx, tenantId, g.sucursal);
    const sw = await interruptorDeCancelacionGasto(trx, g.sucursal);
    if (!sw?.encendida) return `cancelar gastos desde la Suite está apagado en la sucursal ${g.sucursal}`;
    const pagos = await pagosDelGastoEnLaSuite(trx, tenantId, g.sucursal, g.folio);
    if (pagos.length) return `la Suite tiene ${pagos.join(', ')} contra ese gasto: revísalo antes de cancelarlo`;
    if (sw.tope_dia !== null) {
      const hoy = await gastosCanceladosHoy(trx, tenantId, g.sucursal, todayMx(), cid);
      if (hoy >= sw.tope_dia) return `la sucursal ${g.sucursal} ya canceló ${hoy} gasto(s) hoy desde la Suite (tope ${sw.tope_dia})`;
    }
    return null;
  }

  /**
   * Hoy y la hora de México que se le dan a Kepler (D3 y lo que queda en `c68`/`c69`). Costura, como el `env` del
   * adaptador: la prueba fija el mes de su Kepler de prueba. El tope del día no la usa: cuenta con la fecha de la base.
   */
  protected fechaParaKepler(): { hoy: string; hora: string } {
    return { hoy: todayMx(), hora: horaMx() };
  }

  /** `[PGP.265]` El gasto y su solicitud en Kepler, y el cierre del vale como el del lazo. Devuelve lo que pasó. */
  private async cancelarGasto(cid: string, v: ValeLeidoParaCancelar, r: Extract<Reclamo, { tipo: 'gasto' }>, motivoVale: string): Promise<string> {
    const { gasto: g, intento, anterior } = r;
    let d: DesenlaceDeKepler;
    if (r.porElOds) {
      d = { tipo: 'cerrar', kepler: 'ya_estaba', resultado: textoDeKepler('ya_estaba', g), original: null };
    } else {
      let k: ResultadoCancelacionGasto;
      try {
        k = await (this.gastos as KeplerGastoCancelacionAdapter).cancelar({
          sucursal: g.sucursal,
          vale: { folio: g.folio, solicitud: g.solicitud, tablaPoliza: g.tabla, poliza: g.poliza, marca: g.marca, dueno: g.dueno },
          autoriza: intento.autoriza, ...this.fechaParaKepler(),
          // D4 en la Suite ya se revisó con el turno tomado: no había nada.
          pagosEnLaSuite: [],
          // D8: lo que el gasto sumó a los cargos sin IVA del acreedor, tal como lo guardó el vale. Los de antes, nada.
          sinIva: g.sin_iva ?? null,
        });
      } catch (e) {
        // El adaptador no lanza; si lanza, no se sabe qué hizo: en duda, nunca soltarla.
        k = { estado: 'en_duda', motivo: (e as Error).message };
      }
      d = desenlaceDeKepler(k, g);
    }

    if (d.tipo === 'en_duda') {
      await this.anotarEnElIntento(cid, intento, { estado: 'en_duda', motivo: d.motivo, original: d.original ?? intento.original ?? null });
      this.logger.error(`[PGP.265] cancelación ${cid}: EN DUDA en Kepler (${g.sucursal}/X-A-10/${g.folio}): ${d.motivo}`);
      throw new ConflictException(d.motivo);
    }
    if (d.tipo === 'no_escribio') {
      const queda = trasNoEscribir(anterior, d.leyoElGastoVivo);
      if (queda === 'soltar') {
        await this.soltar(cid, intento, textoGastoVivoSinCancelar(g.folio, d.motivo));
        throw new ConflictException(textoGastoVivoSinCancelar(g.folio, d.motivo));
      }
      const motivo = `No se pudo terminar en Kepler la cancelación del gasto X-A-10 ${g.folio} (${d.motivo}): sigue autorizada ${queda === 'en_duda' ? 'y en duda' : 'y le falta el cierre en la Suite'}; vuelve a autorizarla`;
      await this.anotarEnElIntento(cid, intento, { estado: queda, motivo });
      throw new ConflictException(motivo);
    }

    const cierre = cierreConLoAnterior(d, anterior, g);
    try {
      await this.cerrarConGasto(cid, v.id, g, intento, cierre, motivoVale);
    } catch (e) {
      if (e instanceof TurnoPerdidoException) throw e;
      // Kepler ya quedó: se guarda lo que hizo y su foto, y se dice. Volver a autorizarla lee `ya_estaba` y cierra.
      const motivo = `Kepler quedó cancelado (${cierre.resultado}); falta cerrarlo en la Suite: vuelve a autorizarla (${(e as Error).message})`;
      await this.anotarEnElIntento(cid, intento, { estado: 'cierre_pendiente', motivo, kepler: cierre.kepler, original: cierre.original });
      this.logger.error(`[PGP.265] cancelación ${cid}: ${motivo}`);
      throw new ConflictException(motivo);
    }
    this.logger.log(`[PGP.265] ${g.sucursal}/X-A-10/${g.folio}: ${cierre.resultado} (petición ${cid})`);
    return cierre.resultado;
  }

  /**
   * El cierre del gasto en una transacción: el vale como lo deja el lazo (y rechazado con el motivo, si seguía firmado) y
   * la petición `executed` con lo que hizo Kepler y su foto. Sólo con el intento propio.
   */
  private async cerrarConGasto(
    cid: string, proofId: string, g: GastoDeLaPeticion, intento: IntentoDeCancelacion,
    c: { kepler: LoQueHizoKepler; resultado: string; original: OriginalDelGasto | null }, motivoVale: string,
  ): Promise<void> {
    await this.tk.run(async (trx) => {
      const cierre = cierreDelVale(g, intento.autoriza, motivoVale, c.resultado);
      const deEsteGasto = (q: Knex.QueryBuilder) => q.where({ id: proofId })
        .whereRaw(`(kepler_expense_folio IS NULL OR ltrim(btrim(kepler_expense_folio), '0') = ltrim(?, '0'))`, [g.folio]);
      const n = await deEsteGasto(trx('finance.expense_proofs')).whereIn('status', [...FIRMADAS])
        .update({ ...cierre, validated_at: trx.fn.now(), updated_at: trx.fn.now() });
      if (!n) {
        const ahora = await trx('finance.expense_proofs').where({ id: proofId }).first('status', 'kepler_expense_folio') as { status: string; kepler_expense_folio: string | null } | undefined;
        if (ahora?.status !== 'rechazada') {
          throw new Error(`el vale cambió mientras tanto (${ahora?.status ?? 'ya no existe'}${ahora?.kepler_expense_folio ? `, gasto ${ahora.kepler_expense_folio}` : ''})`);
        }
        // Ya lo cerró otro camino: sólo lo de Kepler, si sigue hablando de este gasto. Su rechazo no se toca.
        const soloKepler = Object.fromEntries(Object.entries(cierre).filter(([columna]) => columna.startsWith('kepler_')));
        await deEsteGasto(trx('finance.expense_proofs')).update({ ...soloKepler, updated_at: trx.fn.now() });
      }
      const hecho: IntentoDeCancelacion = { ...intento, estado: 'hecho', motivo: null, kepler: c.kepler, original: c.original };
      const m = await trx('finance.proposed_actions').where({ id: cid, estado: 'approved' }).whereRaw(`payload->'intento'->>'id' = ?`, [intento.id])
        .update({
          estado: 'executed', executed_at: trx.fn.now(), updated_at: trx.fn.now(), resultado: c.resultado.slice(0, 500),
          payload: trx.raw(`payload || ?::jsonb`, [JSON.stringify({ intento: hecho })]),
        });
      if (!m) throw new TurnoPerdidoException('Otra persona retomó esta cancelación mientras tanto: actualiza la lista.');
    });
  }

  /**
   * Lo que no es el gasto: lo que el vale pide hoy (`ejecutar`). Si Kepler no contestó al confirmar la F3, la petición se
   * queda autorizada y en duda; cualquier otro «no» la regresa a «por decidir» con el porqué (la F3 lee Kepler al
   * reintentar: si ya quedó, cierra sin repetir).
   */
  private async cancelarPorElPlan(cid: string, v: ValeLeidoParaCancelar, intento: IntentoDeCancelacion, motivoVale: string): Promise<string> {
    let resultado: string;
    try {
      resultado = await this.ejecutar(v, motivoVale, intento.autoriza);
    } catch (e) {
      const texto = (e as Error).message;
      if (e instanceof CancelacionEnDudaException) await this.anotarEnElIntento(cid, intento, { estado: 'en_duda', motivo: texto });
      else await this.soltar(cid, intento, texto);
      throw e;
    }
    const n = await this.tk.run(async (trx: Trx) => trx('finance.proposed_actions').where({ id: cid, estado: 'approved' })
      .whereRaw(`payload->'intento'->>'id' = ?`, [intento.id])
      .update({
        estado: 'executed', executed_at: trx.fn.now(), updated_at: trx.fn.now(), resultado: resultado.slice(0, 500),
        payload: trx.raw(`payload || ?::jsonb`, [JSON.stringify({ intento: { ...intento, estado: 'hecho' } })]),
      }));
    if (!n) throw new TurnoPerdidoException('Otra persona retomó esta cancelación mientras tanto: actualiza la lista.');
    return resultado;
  }

  /**
   * **Cancelar una solicitud FIRMADA**: lo que el vale pide hoy (`planDeCancelacion`), el mismo motor para autorizar una
   * petición y para cancelarla desde Aprobación (DS76). Devuelve lo que pasó en una frase; si no se puede, lanza el porqué
   * y no escribe nada. `motivo` es el texto completo que queda en el vale (y en Kepler).
   */
  private async ejecutar(v: ValeLeidoParaCancelar, motivo: string, actor: string): Promise<string> {
    const plan = planDeCancelacion(v);
    switch (plan.accion) {
      case 'esperar':
      case 'gasto_vivo':
        throw new ConflictException(plan.explicacion);
      case 'ya_cerrada':
        return 'El vale ya estaba cerrado (rechazado o cancelado): no había nada que cancelar';
      case 'solo_en_la_suite':
      case 'cerrar_en_la_suite': {
        const n = await this.tk.run(async (trx) => {
          const q = trx('finance.expense_proofs').where({ id: v.id }).whereIn('status', [...FIRMADAS]);
          if (plan.accion === 'solo_en_la_suite') {
            q.whereNull('folio_solicitud').where((w) => w.whereNull('kepler_request_status').orWhereIn('kepler_request_status', [...SIN_ESCRIBIR_EN_KEPLER]));
          } else {
            q.where('kepler_request_status', 'cancelled');
          }
          return q.update({
            status: 'rechazada', validated_by: actor, validated_at: trx.fn.now(),
            motivo_rechazo: `${plan.accion === 'solo_en_la_suite' ? CANCELADA_ANTES_DE_KEPLER : CANCELADA_YA_EN_KEPLER}: ${motivo}`.slice(0, 500),
            kepler_request_status: 'cancelled', kepler_request_next_at: null,
            kepler_request_note: `Cancelación autorizada por ${actor}${plan.accion === 'solo_en_la_suite' ? ': Kepler nunca la tuvo' : ''}`.slice(0, 500),
            updated_at: trx.fn.now(),
          });
        });
        if (!n) throw new ConflictException('El vale cambió mientras tanto (quizá ya se está escribiendo en Kepler): vuelve a actualizar e intenta de nuevo.');
        return plan.accion === 'solo_en_la_suite' ? 'Cancelada en la Suite: Kepler nunca la tuvo' : 'Cerrada en la Suite: Kepler ya la tenía cancelada';
      }
      case 'cancelar_en_kepler': {
        // Kepler puede decir que no (gasto vivo, ejecutada, apagado…): el error sube tal cual.
        const r = await this.solicitudes.cancelarEnKepler(v.id, motivo, actor);
        return `Cancelada en Kepler, folio ${r.folio ?? plan.folio}`;
      }
      default:
        throw new ConflictException('No se sabe qué hacer con esta cancelación: avisa a Sistemas.');
    }
  }

  // ── Quien autoriza cancela, sin que se lo pidan en la Suite (DS76) ────────────────────────────

  /**
   * **Cancelar la solicitud desde el vale, en Aprobación.** Pedido de Francisco en la revisión local del 2026-12-08: a quien
   * autoriza le piden por fuera «cancélamela» y sólo tenía «Rechazar» — el vale quedaba como rechazo, no aparecía en
   * «Solicitudes · cancelaciones» y a quien la pidió le decía «captúralo de nuevo».
   *
   *  · **Sin firmar**: se cierra aquí, en la misma transacción que la toma `FOR UPDATE` (Kepler nunca la tuvo).
   *  · **Firmada**: en el acto (Francisco: quien autoriza es quien autorizaría), con el mismo motor que autorizar. Si
   *    alguien ya había pedido cancelarla, esa petición es la que queda ejecutada: una cancelación, un renglón.
   *  · **Con una petición ya autorizada y sin cerrar** (`[PGP.265]`): no; se termina en «Solicitudes · cancelaciones».
   *
   * Queda en `finance.proposed_actions` (`camino = quien_autoriza`) y se le avisa a quien la pidió. Nunca la propia.
   */
  async cancelarDesdeAprobacion(proofId: unknown, motivo: unknown, quien: IdentidadQueDecide): Promise<CancelacionDecidida> {
    const id = String(proofId ?? '').trim().toLowerCase();
    if (!UUID.test(id)) throw new BadRequestException('Vale inválido');
    const m = motivoDeCancelacion(motivo);
    if (!m.ok) throw new BadRequestException(m.error);
    const tenantId = this.tenantCtx.requireTenantId();
    const yo = await this.vales.identidadDe(quien);
    const actor = nombreDe(yo);
    if (!actor) throw new ForbiddenException('No se pudo identificar quién cancela.');

    const leido = await this.tk.run(async (trx) => {
      const v = await trx('finance.expense_proofs').where({ id }).forUpdate().first([...COLUMNAS_DEL_VALE]) as ValeLeidoParaCancelar | undefined;
      if (!v) throw new NotFoundException('No existe ese vale');
      const ver = cancelacionDesdeAprobacion(v, yo);
      if (!ver.puede) throw ver.motivo === 'es_tuya' ? new ForbiddenException(ver.explicacion) : new ConflictException(ver.explicacion);
      const enCurso = await trx('finance.proposed_actions')
        .where({ kind: KIND_CANCELACION_SOLICITUD, estado: 'approved' }).whereRaw('tenant_id = public.current_tenant_id()')
        .whereRaw(`payload->>'proof_id' = ?`, [id]).first('id');
      if (enCurso) throw new ConflictException('Ya se autorizó cancelarla y se está cancelando: termínala en «Solicitudes · cancelaciones».');
      if (ver.firmada) return { v, hecha: null };
      // Sin firmar: condicionada a lo mismo que leyó la regla (si la firmaron en el mismo instante, 0 filas).
      const n = await trx('finance.expense_proofs').where({ id, status: 'recibida' }).whereNull('folio_solicitud')
        .where((w) => w.whereNull('kepler_request_status').orWhere('kepler_request_status', 'pending'))
        .update({
          status: 'rechazada', validated_by: actor, validated_at: trx.fn.now(),
          motivo_rechazo: `${CANCELADA_POR_QUIEN_AUTORIZA}: ${m.motivo}`.slice(0, 500),
          kepler_request_status: 'cancelled', kepler_request_next_at: null,
          kepler_request_note: `Cancelada por ${actor} (autoriza gastos) antes de firmarse: Kepler nunca la tuvo`.slice(0, 500),
          updated_at: trx.fn.now(),
        });
      if (!n) throw new ConflictException('La solicitud cambió mientras tanto (quizá ya la firmaron): vuelve a abrirla.');
      const resultado = 'Cancelada antes de firmarse: Kepler no la tenía';
      return { v, hecha: { id: await this.registrarDesdeAprobacion(trx, v, m.motivo, actor, yo, resultado), resultado } };
    });

    let hecha = leido.hecha;
    if (!hecha) {
      // Firmada: lo que el vale pide hoy. Si no se puede, no queda registro: quien autoriza lo leyó en pantalla.
      const resultado = await this.ejecutar(leido.v, m.motivo, actor);
      hecha = { id: await this.tk.run((trx) => this.registrarDesdeAprobacion(trx, leido.v, m.motivo, actor, yo, resultado)), resultado };
    }
    this.avisarAQuienPidio(tenantId, leido.v, leido.v.created_by, true, `la canceló ${actor}: ${m.motivo}`);
    this.logger.log(`[PGP.122.23] vale ${id}: cancelado desde Aprobación por ${actor} — ${hecha.resultado}: ${m.motivo}`);
    return { id: hecha.id, proof_id: id, estado: 'executed', resultado: hecha.resultado };
  }

  /**
   * El registro de la que canceló quien autoriza. Si quien pidió el gasto ya había pedido cancelarla y nadie lo decidió,
   * esa petición es la que queda ejecutada (con quién la canceló): la lista no muestra dos renglones del mismo hecho.
   */
  private async registrarDesdeAprobacion(trx: Trx, v: ValeLeidoParaCancelar, motivo: string, actor: string, yo: IdentidadQueDecide, resultado: string): Promise<string> {
    const pendiente = await trx('finance.proposed_actions')
      .where({ kind: KIND_CANCELACION_SOLICITUD, estado: 'pending_approval' }).whereRaw('tenant_id = public.current_tenant_id()')
      .whereRaw(`payload->>'proof_id' = ?`, [v.id])
      .orderBy('created_at', 'asc').first('id');
    if (pendiente) {
      await trx('finance.proposed_actions').where({ id: pendiente.id, estado: 'pending_approval' }).update({
        estado: 'executed', decided_by: actor, decided_at: trx.fn.now(), executed_at: trx.fn.now(), updated_at: trx.fn.now(),
        resultado: `${resultado} (la canceló ${actor} desde el vale: ${motivo})`.slice(0, 500),
      });
      return String(pendiente.id);
    }
    const payload = { proof_id: v.id, camino: CAMINO_QUIEN_AUTORIZA, solicita: actor, solicita_usuario: yo.username || null, status_antes: v.status,
      folio_solicitud: v.folio_solicitud, sucursal: v.sucursal, pidio_el_gasto: v.created_by ?? null, aprobador: v.aprobado_por || v.validated_by || null };
    const [a] = await trx('finance.proposed_actions').insert({
      tenant_id: trx.raw('public.current_tenant_id()'), kind: KIND_CANCELACION_SOLICITUD,
      titulo: `Cancelar la solicitud ${v.folio_solicitud || 'sin folio'}${v.sucursal ? ` (${v.sucursal})` : ''}`, descripcion: motivo,
      payload: JSON.stringify(payload), estado: 'executed', origen: 'humano', importe: Number(v.importe) || null, created_by: actor,
      decided_by: actor, decided_at: trx.fn.now(), executed_at: trx.fn.now(), resultado,
    }).returning(['id']);
    return String(a.id);
  }

  /** Cierra como «no autorizada» sólo si sigue pendiente (dos que deciden a la vez no la cierran dos veces). */
  private async cerrar(cid: string, estado: 'rejected', actor: string, resultado: string | null): Promise<void> {
    const n = await this.tk.run(async (trx: Trx) => trx('finance.proposed_actions').where({ id: cid, estado: 'pending_approval' }).update({
      estado, decided_by: actor, decided_at: trx.fn.now(), resultado, updated_at: trx.fn.now(),
    }));
    if (!n) throw new ConflictException('Otra persona decidió esta cancelación al mismo tiempo: vuelve a actualizar.');
  }

  /**
   * Este intento no escribió nada: la petición vuelve a «por decidir», sin el intento ni el gasto guardado (si el vale
   * cambia, el siguiente intento lee el de hoy), con el porqué. Sólo con el intento propio.
   */
  private async soltar(cid: string, intento: IntentoDeCancelacion, motivo: string): Promise<void> {
    const n = await this.tk.run(async (trx: Trx) => trx('finance.proposed_actions').where({ id: cid, estado: 'approved' })
      .whereRaw(`payload->'intento'->>'id' = ?`, [intento.id])
      .update({
        estado: 'pending_approval', decided_by: null, decided_at: null, resultado: ultimoIntento(motivo), updated_at: trx.fn.now(),
        payload: trx.raw(`payload - 'gasto' - 'intento'`),
      })).catch((e: Error) => { this.logger.error(`[PGP.265] cancelación ${cid}: no se pudo regresar a «por decidir» (${e.message})`); return 0; });
    if (!n) this.logger.warn(`[PGP.265] cancelación ${cid}: al regresarla a «por decidir» ya no era de este intento`);
  }

  /** Se queda autorizada: en duda o con el cierre pendiente, con lo que pasó. Sólo con el intento propio. */
  private async anotarEnElIntento(cid: string, intento: IntentoDeCancelacion, cambios: Partial<IntentoDeCancelacion>): Promise<void> {
    const nuevo = { ...intento, ...cambios };
    const n = await this.tk.run(async (trx: Trx) => trx('finance.proposed_actions').where({ id: cid, estado: 'approved' })
      .whereRaw(`payload->'intento'->>'id' = ?`, [intento.id])
      .update({
        resultado: ultimoIntento(String(nuevo.motivo ?? '')), updated_at: trx.fn.now(),
        payload: trx.raw(`payload || ?::jsonb`, [JSON.stringify({ intento: nuevo })]),
      })).catch((e: Error) => { this.logger.error(`[PGP.265] cancelación ${cid}: no se pudo anotar el intento ${nuevo.estado} (${e.message})`); return 0; });
    if (!n) this.logger.warn(`[PGP.265] cancelación ${cid}: al anotar «${nuevo.estado}» ya no era de este intento`);
  }

  private avisarAQuienPidio(tenantId: string, v: ValeLeidoParaCancelar, pidio: string | null, autorizada: boolean, texto: string | null): void {
    const quien = String(pidio || v.created_by || '').trim();
    if (!quien) return;
    void this.notifier?.notify?.(tenantId, {
      key: `cancelacion_solicitud_resuelta:${v.id}`, type: 'vale_resuelto', severity: autorizada ? 'info' : 'warn',
      title: autorizada ? 'Se canceló tu solicitud de gasto' : 'No se autorizó cancelar tu solicitud',
      message: `${v.folio_solicitud || 'Sin folio'} · ${v.proveedor || 'sin proveedor'}${texto ? ` — ${texto}` : ''}`,
      route: '/finanzas/mis-gastos', para_usuario: quien, data: { proof_id: v.id },
    })?.catch?.(() => undefined);
  }
}
