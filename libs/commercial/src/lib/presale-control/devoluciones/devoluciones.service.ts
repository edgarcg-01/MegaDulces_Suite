import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, UnauthorizedException } from '@nestjs/common';
import type { Knex } from 'knex';
import { ScopeService, TenantContextService, TenantKnexService, anularCodigos, generarCodigo, usarCodigo } from '@megadulces/platform-core';
import type {
  PresaleCollected, PresaleReturn, PresaleReturnCloseRequest, PresaleReturnCode, PresaleReturnCreateRequest, PresaleReturnNote, PresaleReturnOk,
  PresaleReturnsResponse, PresaleReturnStatus, PresaleReturnTicket, MediosDeclarados,
} from '@megadulces/contracts';
import { sumaMedios } from '@megadulces/contracts';

import { relojMx } from '../../warehouse-orders/warehouse-orders.engine';
import { partesFolio } from '../presale-control.engine';
import { sucursalKeplerSql } from '../presale-control.service';
import { DevolucionesKepler } from './devoluciones.kepler';
import {
  armarRenglones, comoSeCobro, dineroARegresar, folioDeNota, motivoDelMotivo, motivosParaCerrar, renglonesDisponibles, repartirDescuento, repartirNotas,
  type NotaDeKepler, type RenglonNeto, type RenglonTicket,
} from './devoluciones.reglas';

/**
 * `[MCP.72]` — **Devoluciones de preventa ya cobrada** (anexo DV). La Suite registra, autoriza y sigue; la nota se hace en Kepler
 * y aquí se encuentra. NO escribe en Kepler.
 *
 * Todo va con el candado de la fila del pedido: dos cajeras no devuelven dos veces la misma pieza.
 */
export const DEVOLUCION = 'presale_return';
export const DESLIGAR = 'presale_unlink';
const DIAS = 15;
const TOPE = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Lo que ocupa piezas del ticket: lo rechazado y lo cancelado las suelta. */
const OCUPAN = ['solicitada', 'autorizada', 'cerrada'];
const ABIERTAS = ['solicitada', 'autorizada'];
const t = (v: unknown): string => String(v ?? '').trim();
const iso = (v: unknown): string | null => (v ? new Date(v as string).toISOString() : null);
const codigo = (n: unknown): string => `DEV-${String(n)}`;

interface Pedido { id: string; code: string; status: string; customer_name: string | null; branch: string | null; folio: string | null }
interface Fila {
  id: string; number: string; order_id: string; sucursal: string; ticket_folio: string; ticket_total: number; amount: number;
  status: PresaleReturnStatus; requested_by: string;
}
interface FilaDelTicket { id: string; status: string; amount: number; ticket_total: number; order_id: string; note_folio: string | null; ticket_folio: string; desde: string }

@Injectable()
export class DevolucionesService {
  private readonly logger = new Logger(DevolucionesService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly scope: ScopeService,
    private readonly kepler: DevolucionesKepler,
  ) {}

  private usuario(): string {
    const id = this.tenantCtx.get()?.userId;
    if (!id) throw new UnauthorizedException('Sin usuario en la sesión: una devolución necesita autor.');
    return id;
  }

  protected get hoy(): string { return relojMx(new Date()).fecha; }

  // ─────────────────────────────────────────────── leer ──

  async lista(query: Record<string, unknown> | undefined): Promise<PresaleReturnsResponse> {
    const userId = this.usuario();
    const alcance = await this.scope.readParam(query, 'warehouse', 'warehouse/presale-returns');
    return this.tk.run(async (trx) => {
      const { rows } = await trx.raw(
        `SELECT * FROM (
           SELECT r.*, to_char(r.note_date, 'YYYY-MM-DD') AS note_day, o.code AS order_code, c.name AS customer_name,
                  u1.nombre AS pidio, u2.nombre AS decidio, u3.nombre AS cerro,
                  (r.status IN ('solicitada','autorizada')) AS abierta,
                  row_number() OVER (PARTITION BY r.status IN ('solicitada','autorizada') ORDER BY r.updated_at DESC) AS n
             FROM commercial.presale_returns r
             JOIN commercial.orders o ON o.id = r.order_id AND o.tenant_id = r.tenant_id
             LEFT JOIN commercial.customers c ON c.id = o.customer_id AND c.tenant_id = o.tenant_id
             LEFT JOIN identity.users u1 ON u1.id = r.requested_by AND u1.tenant_id = r.tenant_id
             LEFT JOIN identity.users u2 ON u2.id = r.decided_by AND u2.tenant_id = r.tenant_id
             LEFT JOIN identity.users u3 ON u3.id = r.closed_by AND u3.tenant_id = r.tenant_id
            WHERE (?::text[] IS NULL OR r.sucursal = ANY(?::text[]))
              AND (r.status IN ('solicitada','autorizada') OR r.updated_at > now() - make_interval(days => ?))
         ) x WHERE x.abierta OR x.n <= ?
         ORDER BY x.abierta DESC, CASE WHEN x.abierta THEN x.requested_at END ASC, x.updated_at DESC`,
        [alcance, alcance, DIAS, TOPE + 1],
      );
      const filas = rows as Record<string, unknown>[];
      const lineas = await this.lineasDe(trx, filas.map((r) => r['id'] as string));

      // Si Kepler no se deja leer, la lista sale igual y dice que no lo pudo revisar.
      const autorizadas = [...new Set(filas.filter((r) => r['status'] === 'autorizada').map((r) => r['ticket_folio'] as string))];
      const k = await this.kepler.delTicket(trx, autorizadas);
      const vivas = await this.kepler.vivas(trx, filas.filter((r) => r['status'] === 'cerrada').map((r) => [r['sucursal'] as string, r['note_folio'] as string]));
      const conNota = new Map<string, { nota: NotaDeKepler; regresa: number | null }>();
      if (k) for (const f of autorizadas) for (const [id, x] of await this.notasDelTicket(trx, f, k.get(f)?.notas ?? [])) conNota.set(id, x);

      const todas = filas.map((r) => {
        const cerrada = r['status'] === 'cerrada';
        const x = conNota.get(r['id'] as string);
        const nota: PresaleReturnNote | null = cerrada
          ? { folio: r['note_folio'] as string, date: r['note_day'] as string, amount: Number(r['note_amount']) }
          : x ? { folio: x.nota.folio, date: x.nota.fecha, amount: x.nota.importe } : null;
        return {
          id: r['id'] as string, code: codigo(r['number']), order_id: r['order_id'] as string, order_code: r['order_code'] as string,
          customer_name: (r['customer_name'] as string) ?? null, branch: r['sucursal'] as string, ticket_folio: r['ticket_folio'] as string,
          amount: Number(r['amount']), status: r['status'] as PresaleReturnStatus, reason_code: r['reason_code'] as PresaleReturn['reason_code'],
          reason_note: (r['reason_note'] as string) ?? null, collected: r['collected'] as PresaleCollected,
          refund_amount: cerrada ? Number(r['refund_amount']) : x?.regresa ?? null,
          requested_at: iso(r['requested_at']) as string, requested_by: (r['pidio'] as string) ?? 'Sin dato', requested_by_me: r['requested_by'] === userId,
          decided_at: iso(r['decided_at']), decided_by: (r['decidio'] as string) ?? null, ended_reason: (r['ended_reason'] as string) ?? null,
          lines: lineas.get(r['id'] as string) ?? [], invoice_folio: k?.get(r['ticket_folio'] as string)?.factura ?? null, note: nota,
          kepler_read: r['status'] === 'autorizada' ? k !== null : true,
          note_missing: cerrada ? (vivas ? !vivas.has(`${r['sucursal']}|${r['note_folio']}`) : null) : false,
          refund_method: (r['refund_method'] as PresaleReturn['refund_method']) ?? null, closed_at: iso(r['closed_at']), closed_by: (r['cerro'] as string) ?? null,
        } satisfies PresaleReturn;
      });
      const ended = todas.filter((r) => !ABIERTAS.includes(r.status));
      return { open: todas.filter((r) => ABIERTAS.includes(r.status)), ended: ended.slice(0, TOPE), days: DIAS, truncated: ended.length > TOPE };
    });
  }

  /** El ticket que se busca, por su folio de Kepler o por el del pedido, con lo que todavía se puede devolver. */
  async ticket(folio: string, query: Record<string, unknown> | undefined): Promise<PresaleReturnTicket> {
    const f = t(folio).toUpperCase();
    if (f.length < 4) throw new BadRequestException('Escribe el folio del pedido (PD-…) o del ticket');
    // `folio` no es una dimensión de alcance: se quita para que el lector de alcance no lo rechace.
    const { folio: _folio, ...resto } = query ?? {};
    const alcance = await this.scope.readParam(resto, 'warehouse', 'warehouse/presale-returns');
    return this.tk.run(async (trx) => (await this.verTicket(trx, await this.pedido(trx, { folio: f }, alcance))).ticket);
  }

  private async verTicket(trx: Knex.Transaction, p: Pedido): Promise<{ ticket: PresaleReturnTicket; netos: RenglonNeto[]; devuelto: Map<number, number> }> {
    const tenantId = this.tenantCtx.requireTenantId();
    const devuelto = new Map<number, number>();
    const ticket: PresaleReturnTicket = {
      order_id: p.id, order_code: p.code, customer_name: p.customer_name, branch: p.branch ?? '', ticket_folio: p.folio,
      ticket_date: null, ticket_total: null, collected: 'sin_dato', lines: [], reasons: [],
    };
    const no = (...reasons: string[]) => ({ ticket: { ...ticket, reasons }, netos: [], devuelto });
    if (!p.folio) return no(p.status === 'cancelled' ? 'El pedido está cancelado y no tiene ticket' : 'Este pedido no tiene ticket de Kepler ligado: hay que ligarlo antes en su detalle');
    const x = partesFolio(p.folio);
    const llave = [tenantId, x?.sucursal ?? '', x?.doc_prefix ?? '', x?.folio ?? ''];
    const enc = (await trx.raw(
      `SELECT to_char(fecha, 'YYYY-MM-DD') AS fecha, total::float8 AS total FROM analytics.erp_sale_tickets
        WHERE tenant_id = ? AND sucursal = ? AND doc_prefix = ? AND folio = ?`, llave)).rows[0] as { fecha: string; total: number } | undefined;
    if (!enc) return no(`El ticket ${p.folio} todavía no se ve en la Suite: vuelve a intentar en unos minutos`);
    const renglones = (await trx.raw(
      `SELECT linea, sku, descripcion, unidad, cantidad::float8 AS cantidad, importe::float8 AS importe FROM analytics.erp_sale_ticket_lines
        WHERE tenant_id = ? AND sucursal = ? AND doc_prefix = ? AND folio = ? ORDER BY linea`, llave)).rows as RenglonTicket[];
    for (const r of (await trx.raw(
      `SELECT l.ticket_line, sum(l.quantity)::float8 AS q FROM commercial.presale_return_lines l
         JOIN commercial.presale_returns r ON r.id = l.return_id AND r.tenant_id = l.tenant_id
        WHERE r.ticket_folio = ? AND r.status = ANY(?::text[]) GROUP BY 1`, [p.folio, OCUPAN])).rows) devuelto.set(Number(r.ticket_line), Number(r.q));

    const reasons: string[] = [];
    const netos = repartirDescuento(renglones, enc.total);
    const lines = renglonesDisponibles(netos ?? [], devuelto);
    if (!netos) reasons.push('Los renglones del ticket no cuadran con su total: esta devolución se revisa en Kepler');
    else if (lines.every((l) => l.available <= 0)) reasons.push('Todo lo de este ticket ya está en una devolución');
    const k = await this.kepler.delTicket(trx, [p.folio]);
    if (!k) reasons.push('No se pudieron leer las notas de este ticket en Kepler: vuelve a intentar en un minuto');
    const notas = k?.get(p.folio)?.notas ?? [];
    const sueltas = notas.length ? (await this.repartir(trx, p.folio, notas)).sueltas : [];
    if (sueltas.length) reasons.push(`Este ticket ya tiene en Kepler la nota ${sueltas.map((n) => n.folio).join(', ')}, que no salió de la Suite: revísala antes de registrar otra`);
    const c = await this.cobro(trx, p.id, p.folio);
    if (c.medio === 'transferencia' || c.medio === 'mixto') reasons.push('Este pedido se cobró por transferencia: por ahora sólo se regresa en efectivo');
    // [MCP.79] R2 Tarjeta, cheque o crédito: tampoco se regresa en efectivo (D-R2.2).
    if (c.medio === 'otro_medio') reasons.push('Este pedido se pagó (todo o en parte) con tarjeta o cheque: por ahora no se regresa en efectivo');
    return { ticket: { ...ticket, ticket_date: enc.fecha, ticket_total: enc.total, collected: c.medio, lines, reasons }, netos: netos ?? [], devuelto };
  }

  // ─────────────────────────────────────────── registrar ──

  async registrar(body: PresaleReturnCreateRequest): Promise<PresaleReturnOk> {
    const userId = this.usuario();
    const tenantId = this.tenantCtx.requireTenantId();
    if (!UUID.test(t(body?.request_id))) throw new BadRequestException('Falta el identificador de la petición');
    if (!UUID.test(t(body.order_id))) throw new BadRequestException('Falta el pedido');
    const sinMotivo = motivoDelMotivo(body.reason_code, body.reason_note);
    if (sinMotivo) throw new BadRequestException(sinMotivo);
    const branch = (await this.tk.run((trx) => this.pedido(trx, { id: body.order_id }, null))).branch ?? '';
    await this.scope.assertCanWrite('warehouse', branch);

    return this.tk.run(async (trx) => {
      await trx.raw('SELECT 1 FROM commercial.orders WHERE id = ? FOR UPDATE', [body.order_id]);
      // La misma confirmación repetida (doble clic, red que reintenta) contesta la que ya existe.
      const previa = await trx('commercial.presale_returns').where({ request_id: body.request_id }).first('id', 'number', 'status', 'order_id', 'requested_by');
      if (previa) {
        if (previa.order_id !== body.order_id || previa.requested_by !== userId) throw new ConflictException('Esa confirmación ya se usó: vuelve a abrir la devolución');
        return { ok: true as const, id: previa.id as string, code: codigo(previa.number), status: previa.status as PresaleReturnStatus };
      }
      const p = await this.pedido(trx, { id: body.order_id }, null);
      const { ticket: v, netos, devuelto } = await this.verTicket(trx, p);
      if (v.ticket_folio !== t(body.ticket_folio)) throw new ConflictException('El ticket de este pedido cambió: vuelve a buscarlo');
      if (v.reasons.length) throw new ConflictException(v.reasons.join('. '));
      const { motivos, lineas, total } = armarRenglones(body.lines, netos, devuelto);
      if (motivos.length) throw new BadRequestException(motivos.join('. '));
      const c = await this.cobro(trx, p.id, p.folio as string);
      const [r] = await trx('commercial.presale_returns').insert({
        tenant_id: tenantId, request_id: body.request_id, order_id: p.id, sucursal: branch, ticket_folio: p.folio, ticket_total: v.ticket_total,
        amount: total, reason_code: body.reason_code, reason_note: t(body.reason_note).slice(0, 300) || null, collected: c.medio,
        collected_amount: c.cobrado, requested_by: userId, updated_by: userId,
      }).returning(['id', 'number']);
      await trx('commercial.presale_return_lines').insert(lineas.map((x) => ({
        tenant_id: tenantId, return_id: r.id, ticket_line: x.l.linea, sku: x.l.sku, description: x.l.descripcion, quantity: x.cantidad,
        unit: x.l.unidad, destination: x.destino, amount: x.importe, created_by: userId,
      })));
      this.logger.log(`[MCP.72] ${codigo(r.number)} registrada por ${userId} sobre el ticket ${p.folio}`);
      return { ok: true as const, id: r.id as string, code: codigo(r.number), status: 'solicitada' as const };
    });
  }

  // ─────────────────────────────────────────── autorizar ──

  /** Lo genera la encargada o la auxiliar, en su sesión. Los números viajan sólo en esta respuesta. */
  async generar(id: string): Promise<PresaleReturnCode> {
    const userId = this.usuario();
    return this.conFila(id, async (trx, r) => {
      if (r.status !== 'solicitada') throw new ConflictException(`Esta devolución ya está ${r.status}: no necesita código`);
      if (r.requested_by === userId) throw new ForbiddenException('Tú la registraste: la tiene que autorizar otra persona');
      return generarCodigo(trx, this.asunto(DEVOLUCION, id), userId);
    });
  }

  async autorizar(id: string, code: string): Promise<PresaleReturnOk> {
    const userId = this.usuario();
    const r = await this.conFila(id, async (trx, f): Promise<{ no: string } | { si: PresaleReturnOk }> => {
      if (f.status !== 'solicitada') return { no: `Esta devolución ya está ${f.status}` };
      const uso = await usarCodigo(trx, this.asunto(DEVOLUCION, id), userId, code);
      if (!uso.ok) return { no: uso.reason };
      return { si: await this.mover(trx, f, 'autorizada', { decided_at: trx.fn.now(), decided_by: uso.authorizedBy, entered_by: userId }) };
    });
    // Se contesta DESPUÉS de terminar la transacción: si se lanzara adentro, el intento fallido no quedaría anotado.
    if ('no' in r) throw new ConflictException(r.no);
    return r.si;
  }

  async rechazar(id: string, reason: string): Promise<PresaleReturnOk> {
    const motivo = conMotivo(reason);
    return this.conFila(id, async (trx, r) => {
      if (r.status !== 'solicitada') throw new ConflictException(`Esta devolución ya está ${r.status}`);
      await anularCodigos(trx, this.asunto(DEVOLUCION, id), 'Se rechazó');
      return this.mover(trx, r, 'rechazada', { decided_at: trx.fn.now(), decided_by: this.usuario(), ended_reason: motivo });
    });
  }

  async cancelar(id: string, reason: string): Promise<PresaleReturnOk> {
    const motivo = conMotivo(reason);
    return this.conFila(id, async (trx, r) => {
      if (!ABIERTAS.includes(r.status)) throw new ConflictException(`Esta devolución ya está ${r.status}`);
      if (r.status === 'autorizada') {
        const k = await this.kepler.delTicket(trx, [r.ticket_folio]);
        if (!k) throw new ConflictException('No se pudo revisar en Kepler si ya tiene su nota: vuelve a intentar en un minuto');
        const nota = (await this.notasDelTicket(trx, r.ticket_folio, k.get(r.ticket_folio)?.notas ?? [])).get(id)?.nota;
        if (nota) throw new ConflictException(`Ya tiene su nota ${nota.folio} en Kepler: ciérrala, o cancela antes la nota en Kepler`);
      }
      await anularCodigos(trx, this.asunto(DEVOLUCION, id), 'Se canceló');
      return this.mover(trx, r, 'cancelada', { ended_reason: motivo });
    });
  }

  // ────────────────────────────────────────────── cerrar ──

  async cerrar(id: string, body: PresaleReturnCloseRequest, puedeAutorizar: boolean): Promise<PresaleReturnOk> {
    const userId = this.usuario();
    const folio = folioDeNota(body?.note_folio);
    if (!folio) throw new BadRequestException('Escribe el folio de la nota como sale en Kepler (ej. UA2501-0000106)');
    const motivo = t(body.reason).slice(0, 300);
    return this.conFila(id, async (trx, r) => {
      if (r.status !== 'autorizada') throw new ConflictException(r.status === 'solicitada' ? 'Falta que la autoricen' : `Esta devolución ya está ${r.status}`);
      const otra = await trx('commercial.presale_returns').where({ sucursal: r.sucursal, note_folio: folio }).first('number');
      if (otra) throw new ConflictException(`La nota ${folio} ya cerró la ${codigo(otra.number)}`);
      const k = await this.kepler.delTicket(trx, [r.ticket_folio]);
      if (!k) throw new ConflictException('No se pudo leer la nota en Kepler: vuelve a intentar en un minuto');
      const ligada = (k.get(r.ticket_folio)?.notas ?? []).find((n) => n.folio === folio);
      const nota = ligada ?? await this.kepler.notaSinOrigen(trx, r.sucursal, folio);
      const x = partesFolio(r.ticket_folio);
      const fechaTicket = (await trx.raw(
        `SELECT to_char(fecha, 'YYYY-MM-DD') AS f FROM analytics.erp_sale_tickets WHERE tenant_id = ? AND sucursal = ? AND doc_prefix = ? AND folio = ?`,
        [this.tenantCtx.requireTenantId(), x?.sucursal ?? '', x?.doc_prefix ?? '', x?.folio ?? ''])).rows[0]?.f as string | undefined;
      // Se vuelve a leer: entre que se registró y hoy el repartidor pudo entregar y cobrar.
      const c = await this.cobro(trx, r.order_id, r.ticket_folio);
      const regresa = await this.cuantoRegresa(trx, r, c.cobrado, nota.importe);
      const motivos = motivosParaCerrar({
        autorizado: r.amount, nota, ligada: !!ligada, hoy: this.hoy, fechaTicket: fechaTicket ?? '', motivo,
        medio: t(body.refund_method), cobro: c.medio, regresa, puedeOtroDia: puedeAutorizar,
      });
      if (motivos.length) throw new ConflictException(motivos.join('. '));
      return this.mover(trx, r, 'cerrada', {
        closed_at: trx.fn.now(), closed_by: userId, note_folio: folio, note_amount: nota.importe, note_date: nota.fecha,
        note_source: ligada ? 'kepler' : 'manual', note_reason: motivo || null, refund_method: body.refund_method,
        refund_amount: body.refund_method === 'efectivo' ? regresa ?? nota.importe : 0, collected: c.medio, collected_amount: c.cobrado,
      });
    });
  }

  // ──────────────────────────── desligar lo que cobró la Suite (DV2) ──

  async generarParaDesligar(orderId: string): Promise<PresaleReturnCode> {
    const userId = this.usuario();
    if (!UUID.test(orderId)) throw new BadRequestException('id de pedido inválido');
    const p = await this.tk.run((trx) => this.pedido(trx, { id: orderId }, null));
    await this.scope.assertCanWrite('warehouse', p.branch ?? '');
    if (!p.folio) throw new ConflictException('El pedido no tiene ticket ligado');
    return this.tk.run((trx) => generarCodigo(trx, this.asunto(DESLIGAR, orderId), userId));
  }

  // ──────────────────────────────────────────── auxiliares ──

  private asunto(purpose: string, subjectId: string) {
    return { tenantId: this.tenantCtx.requireTenantId(), purpose, subjectId };
  }

  private async mover(trx: Knex.Transaction, r: Fila, status: PresaleReturnStatus, cambios: Record<string, unknown>): Promise<PresaleReturnOk> {
    const userId = this.usuario();
    await trx('commercial.presale_returns').where({ id: r.id }).update({ ...cambios, status, updated_at: trx.fn.now(), updated_by: userId });
    this.logger.log(`[MCP.72] ${codigo(r.number)}: ${r.status} → ${status} por ${userId}`);
    return { ok: true, id: r.id, code: codigo(r.number), status };
  }

  /** Primero el alcance, después el candado: quien no alcanza la sucursal no llega a bloquear nada. */
  private async conFila<T>(id: string, fn: (trx: Knex.Transaction, r: Fila) => Promise<T>): Promise<T> {
    if (!UUID.test(id)) throw new BadRequestException('id de devolución inválido');
    const de = await this.tk.run((trx) => trx('commercial.presale_returns').where({ id }).first('sucursal', 'order_id'));
    if (!de) throw new NotFoundException('Devolución no encontrada.');
    await this.scope.assertCanWrite('warehouse', de.sucursal as string);
    return this.tk.run(async (trx) => {
      await trx.raw('SELECT 1 FROM commercial.orders WHERE id = ? FOR UPDATE', [de.order_id]);
      const { rows } = await trx.raw(
        `SELECT id::text AS id, number, order_id::text AS order_id, sucursal, ticket_folio, ticket_total::float8 AS ticket_total,
                amount::float8 AS amount, status, requested_by::text AS requested_by
           FROM commercial.presale_returns WHERE id = ? FOR UPDATE`, [id]);
      return fn(trx, rows[0] as Fila);
    });
  }

  private async lineasDe(trx: Knex.Transaction, ids: string[]): Promise<Map<string, PresaleReturn['lines']>> {
    const out = new Map<string, PresaleReturn['lines']>();
    if (!ids.length) return out;
    const { rows } = await trx.raw(
      `SELECT return_id::text AS return_id, ticket_line, sku, description, quantity::float8 AS quantity, unit, destination, amount::float8 AS amount
         FROM commercial.presale_return_lines WHERE return_id = ANY(?::uuid[]) ORDER BY ticket_line, destination`, [ids]);
    for (const { return_id, ...l } of rows as Array<PresaleReturn['lines'][number] & { return_id: string }>) out.set(return_id, [...(out.get(return_id) ?? []), l]);
    return out;
  }

  /** El pedido de preventa, por id o por folio (el suyo o el de su ticket). Fuera del alcance es 404. */
  private async pedido(trx: Knex.Transaction, por: { id?: string; folio?: string }, alcance: string[] | null): Promise<Pedido> {
    const { rows } = await trx.raw(
      `SELECT o.id::text AS id, o.code, o.status, c.name AS customer_name, ${sucursalKeplerSql('w')} AS branch, d.folio_digital AS folio
         FROM commercial.orders o
         JOIN commercial.warehouses w ON w.id = o.warehouse_id AND w.tenant_id = o.tenant_id
         LEFT JOIN commercial.customers c ON c.id = o.customer_id AND c.tenant_id = o.tenant_id
         LEFT JOIN commercial.order_kepler_documents d ON d.order_id = o.id AND d.tenant_id = o.tenant_id AND d.unlinked_at IS NULL
        WHERE o.requested_delivery_date IS NOT NULL AND o.delivery_type = 'route' AND o.deleted_at IS NULL
          AND (o.id = ?::uuid OR upper(o.code) = ?::text OR d.folio_digital = ?::text)
          AND (?::text[] IS NULL OR (${sucursalKeplerSql('w')}) = ANY(?::text[])) LIMIT 2`,
      [por.id ?? null, por.folio ?? null, por.folio ?? null, alcance, alcance]);
    if (rows.length > 1) throw new ConflictException('Ese folio es de más de un pedido: búscalo por el folio del pedido (PD-…)');
    if (!rows[0]) throw new NotFoundException(por.folio ? `No hay un pedido de preventa con el folio ${por.folio} en tu sucursal` : 'Pedido de preventa no encontrado.');
    return rows[0] as Pedido;
  }

  private async cobro(trx: Knex.Transaction, orderId: string, folio: string): Promise<{ medio: PresaleCollected; cobrado: number | null }> {
    const { rows } = await trx.raw(
      `SELECT status, cash_amount::float8 AS e, transfer_amount::float8 AS t, declared_media AS m FROM commercial.load_guide_orders
        WHERE order_id = ? AND (status <> 'entregado' OR delivered_folio_digital = ?)`, [orderId, folio]);
    const e = (rows as Array<{ status: string; e: number | null; t: number | null; m: MediosDeclarados | null }>).find((x) => x.status === 'entregado');
    return comoSeCobro({ entregado: !!e, enGuia: rows.length > 0, efectivo: e?.e ?? null, transferencia: e?.t ?? null, otros: sumaMedios({ tarjeta: e?.m?.tarjeta, cheques: e?.m?.cheques }) });
  }

  private async cuantoRegresa(trx: Knex.Transaction, r: Pick<Fila, 'ticket_folio' | 'ticket_total'>, cobrado: number | null, nota: number): Promise<number | null> {
    const antes = (await trx.raw(
      `SELECT coalesce(sum(note_amount), 0)::float8 AS notas, coalesce(sum(refund_amount), 0)::float8 AS dinero
         FROM commercial.presale_returns WHERE ticket_folio = ? AND status = 'cerrada'`, [r.ticket_folio])).rows[0];
    return dineroARegresar({ cobrado, ticket: r.ticket_total, nota, notasAntes: antes.notas, regresadoAntes: antes.dinero });
  }

  private async repartir(trx: Knex.Transaction, folio: string, notas: NotaDeKepler[]) {
    const { rows } = await trx.raw(
      `SELECT id::text AS id, status, amount::float8 AS amount, ticket_total::float8 AS ticket_total, order_id::text AS order_id, note_folio, ticket_folio,
              to_char((requested_at AT TIME ZONE 'America/Mexico_City')::date, 'YYYY-MM-DD') AS desde
         FROM commercial.presale_returns WHERE ticket_folio = ? AND status IN ('autorizada','cerrada') ORDER BY requested_at`, [folio]);
    const filas = rows as FilaDelTicket[];
    const usadas = new Set(filas.filter((r) => r.note_folio).map((r) => r.note_folio as string));
    return { filas, ...repartirNotas(filas.filter((r) => r.status === 'autorizada'), notas, usadas) };
  }

  private async notasDelTicket(trx: Knex.Transaction, folio: string, notas: NotaDeKepler[]): Promise<Map<string, { nota: NotaDeKepler; regresa: number | null }>> {
    const out = new Map<string, { nota: NotaDeKepler; regresa: number | null }>();
    if (!notas.length) return out;
    const { filas, de } = await this.repartir(trx, folio, notas);
    for (const r of filas) {
      const nota = de.get(r.id);
      if (nota) out.set(r.id, { nota, regresa: await this.cuantoRegresa(trx, r, (await this.cobro(trx, r.order_id, folio)).cobrado, nota.importe) });
    }
    return out;
  }
}

function conMotivo(v: unknown): string {
  const m = t(v);
  if (m.length < 5) throw new BadRequestException('Escribe el motivo (mínimo 5 letras)');
  return m.slice(0, 300);
}
