/**
 * `[CAH.1.4d]` C2 — **El cobro de los préstamos de caja de ahorro por nómina, y darlos por saldados.**
 *
 * ── Lo que este archivo decide y por qué ──────────────────────────────────────────────────────
 *  · ⭐ **El abono es lo que el recibo cobró** (`057`), leído con la MISMA derivación que asienta la
 *    semana (`caja-de-ahorro.recibo.ts`): copias fuera, conflictos declarados. El calendario sólo
 *    dice qué se esperaba (`cobroDelPrestamo`).
 *  · **Lo que Nóminas captura** es el abono del calendario de la semana. La Suite no escribe en
 *    ContPAQi (ADR-040): lo lista, Nóminas lo captura, y el recibo lo confirma la semana siguiente.
 *  · **Cada préstamo ve el recibo desde unas semanas antes de su primer abono y hasta el primer abono
 *    del siguiente préstamo de la misma persona**: así el descuento de un préstamo no se cuenta en otro.
 *  · **Dar por saldado** lo hace una persona, sólo si el recibo ya cubrió el total; repetirlo no
 *    cambia nada. El libro no se toca: los abonos ya entran al libro con la semana (`caja_ahorro_semana`).
 *  · ⚠️ Deuda con nombre: saldar antes de tiempo en efectivo (con la bonificación que decida Dirección)
 *    no está aquí; tampoco cómo se cobra un atraso.
 */
import { BadRequestException, Injectable, Logger, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantContextService, TenantKnexService, todayMx } from '@megadulces/platform-core';
import {
  SEMANAS_QUE_SE_MIRAN_ANTES_DEL_PRIMER_ABONO, abonoDeLaSemana, cobroDelPrestamo, revisarSaldar, sabadoDeLaSemana, sumarSemanas,
  type CobroDelPrestamo, type PrestamoEnCobro, type SemanaDelRecibo,
} from '@megadulces/hr';
import type { BandejaDeAbonosHttp, DescuentoDeLaSemanaHttp, PrestamoEnCobroHttp, ResultadoDeAbonosHttp } from '@megadulces/contracts';
import { SELECT_PRESTAMO, enTenantDelPrestamo, iso, prestamoAHttp, quienHace, type FilaPrestamo } from './caja-de-ahorro-prestamo.comun';
import { prestamoEnElRecibo, ultimoDatoDelRecibo } from './caja-de-ahorro.recibo';

/** Cuántos días atrás se muestran los préstamos ya saldados. */
const DIAS_DE_RECIENTES = 30;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

export type Leido = { f: FilaPrestamo; p: PrestamoEnCobro; c: CobroDelPrestamo };

@Injectable()
export class CajaDeAhorroPrestamoAbonosService {
  private readonly logger = new Logger(CajaDeAhorroPrestamoAbonosService.name);

  constructor(
    private readonly tenantCtx: TenantContextService,
    private readonly tk: TenantKnexService,
  ) {}

  /** Lo que se cobra: los descuentos de la semana para Nóminas y cada préstamo contra el recibo. NO escribe. */
  async bandeja(semana: unknown, usuario: { id?: string }, tenantId?: string): Promise<BandejaDeAbonosHttp> {
    const s = this.semana(semana);
    return enTenantDelPrestamo(this.tenantCtx, this.tk, tenantId, (trx) => this.leer(trx, s, usuario.id ?? null));
  }

  async saldar(folio: string, usuario: { id?: string }, tenantId?: string): Promise<ResultadoDeAbonosHttp> {
    const quien = quienHace(usuario);
    return enTenantDelPrestamo(this.tenantCtx, this.tk, tenantId, async (trx) => {
      const { rows: lock } = await trx.raw(`SELECT employee_code FROM hr.savings_loans WHERE folio = ? FOR UPDATE`, [folio]);
      if (!lock.length) throw new NotFoundException({ codigo: 'sin_prestamo', mensaje: `No hay un préstamo ${folio}.` });
      const empleado = String(lock[0].employee_code);
      const { ultimaSemanaConDato } = await ultimoDatoDelRecibo(trx);
      const leido = (await this.leerDe(trx, `WHERE l.employee_code = ? AND l.status IN ('entregado', 'saldado')`, [empleado], ultimaSemanaConDato))
        .find((x) => x.f.folio === folio);
      const hoy = todayMx();
      if (!leido) {
        throw new UnprocessableEntityException({
          codigo: 'no_entregado', mensaje: `El préstamo ${folio} no está entregado: sólo se salda un préstamo que se está cobrando.`,
        });
      }
      if (leido.f.status === 'saldado') {
        return { bandeja: await this.leer(trx, sabadoDeLaSemana(hoy), quien), hecho: `El préstamo ${folio} ya estaba saldado.` };
      }
      const r = revisarSaldar({ folio, estado: leido.f.status }, leido.c);
      if (!r.ok) throw new UnprocessableEntityException({ codigo: r.motivo, mensaje: r.razon });
      await trx.raw(
        `UPDATE hr.savings_loans SET status = 'saldado', settled_by = ?, settled_at = now(), settled_week = ?::date, updated_by = ?
          WHERE folio = ? AND status = 'entregado'`, [quien, r.semana, quien, folio]);
      this.logger.log(`[CAH.1.4d] préstamo ${folio} saldado con el recibo de la semana del ${r.semana}`);
      return {
        bandeja: await this.leer(trx, sabadoDeLaSemana(hoy), quien),
        hecho: `Préstamo ${folio} de ${leido.f.employee_name} saldado: el recibo de la semana del ${r.semana} completó el total.`
          + (leido.c.estado.sobrepagoMinor > 0n ? ' El recibo cobró de más: avisa a Nóminas que deje de descontar.' : ''),
      };
    });
  }

  /**
   * `[CAH.1.1c]` Los préstamos entregados de una persona, cada uno con su cobro (recibo y lo cobrado
   * de su ahorro en una baja). Lo usa la liquidación de la baja, en su misma transacción.
   */
  async cobrosDe(trx: Knex.Transaction, empleado: string): Promise<Leido[]> {
    const { ultimaSemanaConDato } = await ultimoDatoDelRecibo(trx);
    return this.leerDe(trx, `WHERE l.employee_code = ? AND l.status = 'entregado'`, [empleado], ultimaSemanaConDato);
  }

  /** `[CAH.1.6]` Los préstamos en cobro de los que esta persona es aval: su estado de cuenta los dice. */
  async cobrosComoAval(trx: Knex.Transaction, empleado: string): Promise<Leido[]> {
    const { ultimaSemanaConDato } = await ultimoDatoDelRecibo(trx);
    return this.leerDe(trx, `WHERE l.guarantor_employee_code = ? AND l.status = 'entregado'`, [empleado], ultimaSemanaConDato);
  }

  /** `[CAH.1.5]` Todos los préstamos entregados, cada uno con su cobro contra el recibo: el cierre los lee juntos. */
  async cobrosEntregados(trx: Knex.Transaction): Promise<Leido[]> {
    const { ultimaSemanaConDato } = await ultimoDatoDelRecibo(trx);
    return this.leerDe(trx, `WHERE l.status = 'entregado'`, [], ultimaSemanaConDato);
  }

  private semana(x: unknown): string {
    if (x === undefined || x === null || x === '') return sabadoDeLaSemana(todayMx());
    const t = String(x);
    let s: string | null = null;
    if (FECHA.test(t)) { try { s = sabadoDeLaSemana(t); } catch { s = null; } }
    if (s !== t) throw new BadRequestException({ codigo: 'semana_invalida', mensaje: 'La semana se nombra por su sábado, como AAAA-MM-DD.' });
    return t;
  }

  private async leer(trx: Knex.Transaction, semana: string, usuario: string | null): Promise<BandejaDeAbonosHttp> {
    const { ultimaSemanaConDato, datoRecibidoEl } = await ultimoDatoDelRecibo(trx);
    const leidos = await this.leerDe(trx,
      `WHERE l.status = 'entregado' OR (l.status = 'saldado' AND l.settled_at >= now() - make_interval(days => ?))`,
      [DIAS_DE_RECIENTES], ultimaSemanaConDato);
    const enCobro = leidos.filter((x) => x.f.status === 'entregado');
    const rango = (x: Leido) => (x.c.estado.saldado ? 0 : x.c.estado.atrasoMinor > 0n ? 1 : 2);
    enCobro.sort((a, b) => rango(a) - rango(b)
      || (a.c.estado.atrasoMinor < b.c.estado.atrasoMinor ? 1 : a.c.estado.atrasoMinor > b.c.estado.atrasoMinor ? -1 : 0)
      || a.f.employee_name.localeCompare(b.f.employee_name));
    const descuentos: DescuentoDeLaSemanaHttp[] = [];
    for (const x of enCobro) {
      const a = abonoDeLaSemana(x.p, x.c, semana);
      if (a) descuentos.push({ folio: x.f.folio, employeeCode: x.f.employee_code, nombre: x.f.employee_name, n: a.n, de: x.p.weeks, importeMinor: a.importeMinor.toString() });
    }
    descuentos.sort((a, b) => a.nombre.localeCompare(b.nombre));
    const saldados = leidos.filter((x) => x.f.status === 'saldado')
      .sort((a, b) => String(iso(b.f.settled_at)).localeCompare(String(iso(a.f.settled_at))));
    return {
      hoy: todayMx(), semana, ultimaSemanaConDato, datoRecibidoEl, descuentos,
      enCobro: enCobro.map((x) => this.aHttp(x, usuario)),
      saldados: saldados.map((x) => this.aHttp(x, usuario)),
      diasDeRecientes: DIAS_DE_RECIENTES,
    };
  }

  /**
   * Los préstamos que cumplen \`where\`, cada uno con su cobro contra el recibo. El recibo se lee UNA vez
   * para todas las personas, y a cada préstamo le toca desde unas semanas antes de su primer abono
   * hasta el primer abono del préstamo siguiente de la misma persona.
   */
  private async leerDe(trx: Knex.Transaction, where: string, params: (string | number)[], ultimaSemanaConDato: string | null): Promise<Leido[]> {
    const { rows } = await trx.raw(`${SELECT_PRESTAMO} ${where} ORDER BY l.employee_code, l.first_payment_on`, params);
    const filas = rows as FilaPrestamo[];
    if (!filas.length) return [];
    const antes = (f: string) => sumarSemanas(f, -SEMANAS_QUE_SE_MIRAN_ANTES_DEL_PRIMER_ABONO);
    const desde = filas.map((f) => antes(f.first_payment_on)).sort()[0];
    // Los primeros abonos de TODOS los préstamos de esas personas, para cortar donde empieza el siguiente.
    const personas = [...new Set(filas.map((f) => f.employee_code))];
    const { rows: todos } = await trx.raw(
      `SELECT employee_code, first_payment_on::text AS first_payment_on FROM hr.savings_loans
        WHERE employee_code = ANY(?) AND status IN ('entregado', 'saldado')`, [personas]);
    const recibo = await prestamoEnElRecibo(trx, personas, desde);
    // `[CAH.1.1c]` Lo cobrado de su ahorro al darse de baja, en la semana en que se entregó la liquidación;
    // `[CAH.1.5]` y lo cobrado de su ahorro y su parte en el cierre del ciclo, en la semana en que se le entregó.
    const folios = filas.map((f) => f.folio);
    const { rows: comp } = await trx.raw(
      `SELECT l.folio, w.offset_minor::text AS importe,
              to_char((w.delivered_at AT TIME ZONE 'America/Mexico_City')::date, 'YYYY-MM-DD') AS dia
         FROM hr.savings_withdrawals w JOIN hr.savings_loans l ON l.id = w.loan_id
        WHERE w.status = 'entregado' AND w.offset_minor > 0 AND l.folio = ANY(?)
       UNION ALL
       SELECT l.folio, r.offset_minor::text AS importe,
              to_char((r.delivered_at AT TIME ZONE 'America/Mexico_City')::date, 'YYYY-MM-DD') AS dia
         FROM hr.savings_closing_lines r JOIN hr.savings_loans l ON l.id = r.loan_id
        WHERE r.status = 'entregado' AND r.offset_minor > 0 AND l.folio = ANY(?)`, [folios, folios]);
    // Un préstamo se compensa una sola vez (la baja o el cierre); si llegaran dos, se suman y manda la última semana.
    const compensado = new Map<string, { sabado: string; importeMinor: bigint }>();
    for (const x of comp as { folio: string; importe: string; dia: string }[]) {
      const previo = compensado.get(x.folio);
      const sabado = sabadoDeLaSemana(x.dia);
      compensado.set(x.folio, {
        sabado: previo && previo.sabado > sabado ? previo.sabado : sabado,
        importeMinor: (previo?.importeMinor ?? 0n) + BigInt(x.importe),
      });
    }
    return filas.map((f) => {
      const deLaPersona = (todos as { employee_code: string; first_payment_on: string }[])
        .filter((t) => t.employee_code === f.employee_code).map((t) => t.first_payment_on);
      const siguiente = deLaPersona.filter((t) => t > f.first_payment_on).sort()[0] ?? null;
      // Si la persona tuvo un préstamo antes, lo descontado antes del primer abono es de ése (le toca
      // hasta aquí), no «de otro préstamo» de éste.
      const desdeAqui = deLaPersona.some((t) => t < f.first_payment_on) ? f.first_payment_on : antes(f.first_payment_on);
      const suyo: SemanaDelRecibo[] = (recibo.get(f.employee_code) ?? [])
        .filter((s) => s.sabado >= desdeAqui && (siguiente === null || s.sabado < siguiente));
      const p: PrestamoEnCobro = {
        folio: f.folio, estado: f.status === 'saldado' ? 'saldado' : 'entregado',
        totalMinor: BigInt(f.total_minor), weeks: Number(f.weeks), primerAbono: f.first_payment_on,
        compensado: compensado.get(f.folio) ?? null,
      };
      return { f, p, c: cobroDelPrestamo(p, suyo, ultimaSemanaConDato) };
    });
  }

  private aHttp(x: Leido, usuario: string | null): PrestamoEnCobroHttp {
    const { f, c } = x;
    return {
      ...prestamoAHttp(f, usuario),
      entregadoEl: iso(f.delivered_at ?? null),
      abonadoMinor: c.estado.abonadoMinor.toString(),
      pendienteMinor: c.estado.pendienteMinor.toString(),
      sobrepagoMinor: c.estado.sobrepagoMinor.toString(),
      esperadoMinor: c.estado.esperadoMinor.toString(),
      atrasoMinor: c.estado.atrasoMinor.toString(),
      abonosRestantes: c.estado.abonosRestantes,
      saldadoEnLaSemana: c.saldadoEnLaSemana,
      proximoAbono: c.proximoAbono ? { n: c.proximoAbono.n, sabado: c.proximoAbono.sabado, importeMinor: c.proximoAbono.importeMinor.toString() } : null,
      cobroPorSemana: c.semanas.map((s) => ({
        sabado: s.sabado, n: s.n, esperadoMinor: s.esperadoMinor.toString(),
        cobradoMinor: s.cobradoMinor === null ? null : s.cobradoMinor.toString(), senal: s.senal, conflicto: s.conflicto,
      })),
      antesDelPrimerAbono: c.antesDelPrimerAbono.map((a) => ({ sabado: a.sabado, cobradoMinor: a.cobradoMinor.toString() })),
      semanasConConflicto: c.semanasConConflicto,
      saldadoEl: iso(f.settled_at ?? null),
      saldadoPor: f.settled_by_name ?? null,
      semanaSaldada: f.settled_week ?? null,
      compensadoConAhorro: c.compensadoConAhorro
        ? { sabado: c.compensadoConAhorro.sabado, importeMinor: c.compensadoConAhorro.importeMinor.toString() } : null,
    };
  }
}
