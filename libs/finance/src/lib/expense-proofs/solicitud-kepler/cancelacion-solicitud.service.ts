import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import {
  CAMINO_QUIEN_AUTORIZA, CANCELADA_ANTES_DE_KEPLER, CANCELADA_POR_QUIEN_AUTORIZA, CANCELADA_POR_QUIEN_LA_PIDIO, CANCELADA_YA_EN_KEPLER, DIAS_CANCELADAS_A_LA_VISTA, FINANCE_NOTIFIER_PORT, KIND_CANCELACION_SOLICITUD, SIN_ESCRIBIR_EN_KEPLER,
  cancelacionDesdeAprobacion, caminoDeCancelacion, motivoDeCancelacion, planDeCancelacion, puedeDecidirCancelacion,
  type CancelacionDecidida, type CancelacionEnLista, type CancelacionPedida, type CancelacionesDeSolicitudes, type FinanceNotifierPort,
  type IdentidadQueDecide,
} from '@megadulces/contracts';

import { ExpenseProofsService } from '../expense-proofs.service';
import { SolicitudGastoService } from './solicitud-gasto.service';
import { COLUMNAS_DEL_VALE, type ValeLeidoParaCancelar } from './cancelacion-solicitud.lectura';

/**
 * `[PGP.122.23]` — **Cancelar una solicitud de gasto desde «Mis gastos»** (pedido de Francisco, 2026-12-08). Las reglas
 * viven en el contrato (`cancelacion-solicitud.contract.ts`); aquí sólo se leen, se escriben y se avisan.
 *
 *  · **Sin firmar** (y Kepler no la tiene): se cancela en el acto, sólo en la Suite. Queda registrada como `executed`.
 *  · **Firmada**: queda pedida (`pending_approval`) y la decide alguien con `FINANCE_EXPENSES_COMPROBAR` que no la pidió.
 *    Autorizar la cancela en Kepler con la F3 que ya existe (`SolicitudGastoService.cancelarEnKepler`, el mismo efecto
 *    que «Cancela sol gasto» de Kepler), o sólo en la Suite si Kepler nunca la recibió. Si no se puede (gasto vivo, se
 *    está escribiendo), la petición sigue pendiente con lo que pasó, y nada se escribe.
 *
 *  · **Quien autoriza** (DS76): la cancela desde el vale en Aprobación, en el acto, sin que se la pidan en la Suite.
 *
 * ⛔ No hay tabla nueva: el registro es `finance.proposed_actions` (el de la reapertura). Sin migración.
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
}

const iso = (v: Date | string | null | undefined): string | null => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
const nombreDe = (q: IdentidadQueDecide): string => String(q.full_name || q.username || '').trim();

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
      const pendiente = await trx('finance.proposed_actions')
        .where({ tenant_id: tenantId, kind: KIND_CANCELACION_SOLICITUD, estado: 'pending_approval' })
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
   * **La lista de quien autoriza**: lo pendiente (de cualquier fecha) y lo cerrado de los últimos
   * `DIAS_CANCELADAS_A_LA_VISTA` días, partido en lo que pidió autorización y lo que se canceló solo.
   */
  async lista(): Promise<CancelacionesDeSolicitudes> {
    const tenantId = this.tenantCtx.requireTenantId();
    const filas = await this.tk.run(async (trx) => trx('finance.proposed_actions as a')
      .join('finance.expense_proofs as p', trx.raw(`p.id::text = a.payload->>'proof_id'`))
      .where({ 'a.tenant_id': tenantId, 'a.kind': KIND_CANCELACION_SOLICITUD })
      .where((w) => w.where('a.estado', 'pending_approval')
        .orWhereRaw(`coalesce(a.decided_at, a.created_at) > now() - (? || ' days')::interval`, [String(DIAS_CANCELADAS_A_LA_VISTA)]))
      .orderBy('a.created_at', 'asc').limit(TOPE_LISTA)
      .select(...COLUMNAS_DEL_VALE.map((c) => `p.${c}`),
        'a.id as a_id', 'a.estado as a_estado', 'a.descripcion as a_motivo', 'a.created_by as a_pidio', trx.raw(`a.payload->>'camino' AS a_camino`), trx.raw(`a.payload->>'status_antes' AS a_status_antes`),
        'a.created_at as a_created_at', 'a.decided_by as a_decided_by', 'a.decided_at as a_decided_at', 'a.resultado as a_resultado')) as FilaDeLista[];

    const out: CancelacionesDeSolicitudes = { por_autorizar: [], decididas: [], sin_aprobar: [], dias: DIAS_CANCELADAS_A_LA_VISTA };
    for (const f of filas) {
      const estado = f.a_estado === 'pending_approval' || f.a_estado === 'executed' || f.a_estado === 'rejected' ? f.a_estado : null;
      if (!estado) continue;
      const fila: CancelacionEnLista = {
        id: String(f.a_id), proof_id: String(f.id), folio_solicitud: f.folio_solicitud ?? null, sucursal: f.sucursal ?? null,
        proveedor: f.proveedor ?? null, importe: Number(f.importe) || 0, pidio: f.a_pidio ?? null, motivo: String(f.a_motivo ?? ''),
        pedida_at: iso(f.a_created_at) ?? '', status_vale: f.status ?? null, plan: planDeCancelacion(f),
        decidida_por: f.a_decided_by ?? null, decidida_at: iso(f.a_decided_at), estado, nota: f.a_resultado ?? null,
        ...(f.a_camino === CAMINO_QUIEN_AUTORIZA ? { por_quien_autoriza: true } : {}),
      };
      if (f.a_camino === 'automatica') { if (estado === 'executed') out.sin_aprobar.push(fila); }
      // DS76: la que canceló quien autoriza va con las de su clase: sin firmar abajo, firmada con las ya decididas.
      else if (f.a_camino === CAMINO_QUIEN_AUTORIZA) { if (estado === 'executed') (FIRMADAS.includes(String(f.a_status_antes)) ? out.decididas : out.sin_aprobar).push(fila); }
      else if (estado === 'pending_approval') out.por_autorizar.push(fila);
      else out.decididas.push(fila);
    }
    // Lo cerrado, lo más nuevo arriba: es lo que se viene a confirmar. Lo pendiente, lo más viejo arriba.
    const nuevoPrimero = (x: CancelacionEnLista, y: CancelacionEnLista) => String(y.decidida_at ?? y.pedida_at).localeCompare(String(x.decidida_at ?? x.pedida_at));
    out.decididas.sort(nuevoPrimero);
    out.sin_aprobar.sort(nuevoPrimero);
    return out;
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
    const textoNota = String(nota ?? '').trim().replace(/\s+/g, ' ').slice(0, 500) || null;

    const leido = await this.tk.run(async (trx) => {
      const a = await trx('finance.proposed_actions').where({ id: cid, tenant_id: tenantId, kind: KIND_CANCELACION_SOLICITUD })
        .first('id', 'estado', 'descripcion', 'created_by', trx.raw(`payload->>'proof_id' AS proof_id`)) as
        { id: string; estado: string; descripcion: string | null; created_by: string | null; proof_id: string } | undefined;
      if (!a) throw new NotFoundException('No existe esa cancelación');
      if (a.estado !== 'pending_approval') throw new ConflictException('Esa cancelación ya se decidió.');
      const v = await trx('finance.expense_proofs').where({ id: a.proof_id }).first([...COLUMNAS_DEL_VALE]) as ValeLeidoParaCancelar | undefined;
      if (!v) throw new NotFoundException('El vale de esa cancelación ya no existe');
      return { a, v };
    });
    const { a, v } = leido;
    const puede = puedeDecidirCancelacion(v.created_by, yo);
    if (!puede.puede) throw new ForbiddenException(puede.explicacion);
    const motivo = String(a.descripcion ?? '').trim();

    if (!autoriza) {
      await this.cerrar(cid, 'rejected', actor, textoNota);
      this.avisarAQuienPidio(tenantId, v, a.created_by, false, textoNota);
      this.logger.log(`[PGP.122.23] cancelación ${cid} del vale ${v.id}: NO autorizada por ${actor}${textoNota ? `: ${textoNota}` : ''}`);
      return { id: cid, proof_id: v.id, estado: 'rejected', resultado: textoNota ? `No se autorizó: ${textoNota}` : 'No se autorizó' };
    }

    let resultado: string;
    try {
      resultado = await this.ejecutar(v, `${motivo} (la pidió ${a.created_by || 'quien la pidió'})`, actor);
    } catch (e) {
      // No se pudo (gasto vivo, se está escribiendo, Kepler dijo que no, el vale cambió): la petición sigue pendiente,
      // con el porqué, para que nadie lo vuelva a intentar a ciegas.
      await this.anotarIntento(cid, (e as Error).message);
      throw e;
    }
    await this.cerrar(cid, 'executed', actor, resultado);
    this.avisarAQuienPidio(tenantId, v, a.created_by, true, resultado);
    this.logger.log(`[PGP.122.23] cancelación ${cid} del vale ${v.id}: autorizada por ${actor} — ${resultado}`);
    return { id: cid, proof_id: v.id, estado: 'executed', resultado };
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

  /** Cierra la petición sólo si sigue pendiente (dos que deciden a la vez no la cierran dos veces). */
  private async cerrar(cid: string, estado: 'executed' | 'rejected', actor: string, resultado: string | null): Promise<void> {
    const n = await this.tk.run(async (trx: Trx) => trx('finance.proposed_actions').where({ id: cid, estado: 'pending_approval' }).update({
      estado, decided_by: actor, decided_at: trx.fn.now(), resultado, updated_at: trx.fn.now(),
      ...(estado === 'executed' ? { executed_at: trx.fn.now() } : {}),
    }));
    if (!n) throw new ConflictException('Otra persona decidió esta cancelación al mismo tiempo: vuelve a actualizar.');
  }

  /** El último intento que no se pudo ejecutar: la lista lo muestra para que nadie lo vuelva a intentar a ciegas. */
  private async anotarIntento(cid: string, texto: string): Promise<void> {
    await this.tk.run(async (trx: Trx) => trx('finance.proposed_actions').where({ id: cid, estado: 'pending_approval' })
      .update({ resultado: `Último intento: ${texto}`.slice(0, 500), updated_at: trx.fn.now() })).catch(() => undefined);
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

