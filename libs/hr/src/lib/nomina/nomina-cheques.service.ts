import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantContextService, TenantKnexService, todayMx } from '@megadulces/platform-core';
import type {
  HrAgregaAListaChequeDto, HrCierraListaChequeDto, HrDecideChequeDto, HrRenglonChequeDto, HrRevierteChequeDto,
  HrSemanaChequesDto, HrVigenciaChequeDto,
} from '@megadulces/contracts';
import {
  armarSemanaDeCheques, porQueNoSeConfirma,
  type DecisionTomada, type PersonaDelPadron, type ReciboDeLaSemana, type SemanaDeCheques, type VigenciaEnLista,
} from './cheques';
import { REPO_NOMINA_VIGENTE } from './repo-de-nomina';

/**
 * `[NE.3.3]` / `[PGP.172]` R1 · C2 — **la lista semanal de cheques de nómina**.
 *
 * La regla vive en `armarSemanaDeCheques` (`./cheques`); este servicio sólo lee lo que la regla
 * necesita, guarda lo que RH decide y le pone FIRMA. Tres cosas que no se negocian:
 *
 *  · **El importe lo pone el servidor**, copiado del recibo timbrado en el momento de decidir
 *    (D2). La pantalla manda a quién y qué; nunca cuánto.
 *  · **Nada se confirma sin recibo único**: sin recibo no hay importe, y dos netos distintos no se
 *    eligen (`porQueNoSeConfirma`).
 *  · **Repetir no duplica**: una decisión igual a la viva se devuelve tal cual; un doble clic que
 *    choca con el índice único se resuelve leyendo la que ganó. Una decisión DISTINTA a la viva
 *    se rechaza: primero se revierte, con nota (ley 3).
 *
 * Los recibos se leen SÓLO del repositorio vigente (`REPO_NOMINA_VIGENTE`, `AUD-DAT.39`).
 */
@Injectable()
export class HrNominaChequesService {
  private readonly logger = new Logger(HrNominaChequesService.name);

  /** Cuántas semanas de pago se ofrecen para cambiar de semana. */
  static readonly SEMANAS = 8;
  /** Una nota de reverso o de lista se escribe con palabras, no con un punto. */
  static readonly NOTA_MINIMA = 4;

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
  ) {}

  private run<T>(fn: (trx: Knex.Transaction, tenant: string) => Promise<T>): Promise<T> {
    const tenant = this.tenantCtx.requireTenantId();
    return this.tk.run(tenant, (trx) => fn(trx, tenant));
  }

  private quienFirma(): string {
    const quien = this.tenantCtx.get()?.userId;
    if (!quien) throw new BadRequestException('Esta decisión se firma: no se pudo saber quién la toma.');
    return String(quien);
  }

  private static nota(n: unknown, para: string): string {
    const t = String(n ?? '').trim();
    if (t.length < HrNominaChequesService.NOTA_MINIMA) throw new BadRequestException(`Escribe ${para}: la nota es la firma.`);
    return t;
  }

  private static fecha(f: unknown): string {
    const t = String(f ?? '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) throw new BadRequestException('La semana de pago va como AAAA-MM-DD.');
    return t;
  }

  private static codigo(c: unknown): string {
    const t = String(c ?? '').trim();
    if (!t) throw new BadRequestException('Falta el código de nómina de la persona.');
    return t;
  }

  // ── Leer ────────────────────────────────────────────────────────────────────────────────

  async semana(pago?: string): Promise<HrSemanaChequesDto> {
    return this.run(async (trx, tenant) => {
      const semanas = await this.semanas(trx);
      if (!semanas.length) {
        return {
          pago: '', semanas, repo: REPO_NOMINA_VIGENTE, renglones: [],
          resumen: { propuestas: 0, confirmadas: 0, descartadas: 0, bloqueadas: 0, confirmadoCentavos: 0 },
        };
      }
      const elegida = pago ? HrNominaChequesService.fecha(pago) : semanas[0];
      const s = await this.armar(trx, tenant, elegida);
      return { pago: s.pago, semanas, repo: REPO_NOMINA_VIGENTE, renglones: s.renglones, resumen: s.resumen };
    });
  }

  async lista(): Promise<HrVigenciaChequeDto[]> {
    return this.run(async (trx, tenant) => {
      const rows = await trx('hr.payroll_cheque_payees')
        .where({ tenant_id: tenant }).whereNull('deleted_at')
        .orderBy([{ column: 'valid_to', order: 'desc', nulls: 'first' }, { column: 'valid_from', order: 'desc' }])
        .limit(500)
        .select('id', 'employee_code', 'reason', trx.raw('valid_from::text AS valid_from'), trx.raw('valid_to::text AS valid_to'), 'note', 'ended_note');
      const nombres = await this.nombres(trx, rows.map((r) => String(r['employee_code'])));
      return rows.map((r) => ({
        id: String(r['id']),
        employeeCode: String(r['employee_code']),
        nombre: nombres.get(String(r['employee_code'])) ?? '',
        motivo: r['reason'] as HrVigenciaChequeDto['motivo'],
        desde: String(r['valid_from']),
        hasta: r['valid_to'] === null ? null : String(r['valid_to']),
        nota: r['note'] === null ? null : String(r['note']),
        notaDeCierre: r['ended_note'] === null ? null : String(r['ended_note']),
      }));
    });
  }

  private async semanas(trx: Knex.Transaction): Promise<string[]> {
    const { rows } = await trx.raw(
      `SELECT DISTINCT paid_on::date::text AS pago
         FROM contpaqi_ods.v_nomina_pago_periodo
        WHERE source_repo = ? AND paid_on <= (now() AT TIME ZONE 'America/Mexico_City')::date + 7
        ORDER BY 1 DESC LIMIT ?`,
      [REPO_NOMINA_VIGENTE, HrNominaChequesService.SEMANAS],
    );
    return rows.map((r: { pago: string }) => r.pago);
  }

  private async nombres(trx: Knex.Transaction, codigos: string[]): Promise<Map<string, string>> {
    if (!codigos.length) return new Map();
    const rows = await trx('contpaqi_ods.v_nomina_empleado')
      .whereIn('employee_code', [...new Set(codigos)]).select('employee_code', 'full_name');
    return new Map(rows.map((r) => [String(r['employee_code']), String(r['full_name'] ?? '')]));
  }

  /** Lee todo lo que la regla necesita para UNA semana y la aplica. */
  private async armar(trx: Knex.Transaction, tenant: string, pago: string): Promise<SemanaDeCheques> {
    const [recibosRows, listaRows, decisionRows, descartadasRows] = await Promise.all([
      trx.raw(
        `SELECT employee_code, round(net_paid * 100)::bigint AS neto, payroll_doc
           FROM contpaqi_ods.v_nomina_pago_periodo
          WHERE source_repo = ? AND paid_on::date = ?::date`,
        [REPO_NOMINA_VIGENTE, pago],
      ),
      trx('hr.payroll_cheque_payees').where({ tenant_id: tenant }).whereNull('deleted_at')
        .select('employee_code', 'reason', trx.raw('valid_from::text AS valid_from'), trx.raw('valid_to::text AS valid_to')),
      trx('hr.payroll_cheque_decisions').where({ tenant_id: tenant, paid_on: pago }).whereNull('reversed_at').whereNull('deleted_at')
        .select('employee_code', 'decision'),
      trx('hr.payroll_cheque_decisions').where({ tenant_id: tenant, decision: 'descartada', reason: 'alta_reciente' })
        .where('paid_on', '<', pago).whereNull('reversed_at').whereNull('deleted_at')
        .distinct('employee_code'),
    ]);

    const recibos: ReciboDeLaSemana[] = recibosRows.rows.map((r: Record<string, unknown>) => ({
      employeeCode: String(r['employee_code']),
      netoCentavos: Number(r['neto']),
      documento: String(r['payroll_doc'] ?? ''),
    }));
    const lista: VigenciaEnLista[] = listaRows.map((r) => ({
      employeeCode: String(r['employee_code']),
      motivo: r['reason'] as VigenciaEnLista['motivo'],
      desde: String(r['valid_from']),
      hasta: r['valid_to'] === null ? null : String(r['valid_to']),
    }));
    const decisiones: DecisionTomada[] = decisionRows.map((r) => ({
      employeeCode: String(r['employee_code']),
      decision: r['decision'] as DecisionTomada['decision'],
    }));

    const codigos = [...new Set([...recibos, ...lista, ...decisiones].map((x) => x.employeeCode))];
    const padronRows = codigos.length
      ? await trx('contpaqi_ods.v_nomina_empleado').whereIn('employee_code', codigos)
        .select('employee_code', 'full_name', trx.raw('hired_at::date::text AS alta'), trx.raw('terminated_at::date::text AS baja'))
      : [];
    const padron: PersonaDelPadron[] = padronRows.map((r) => ({
      employeeCode: String(r['employee_code']),
      nombre: String(r['full_name'] ?? ''),
      alta: r['alta'] ? String(r['alta']) : null,
      // NomiPAQ guarda la fecha vacía de baja como un día del año 1899/1900: eso no es una baja.
      baja: r['baja'] && String(r['baja']) >= '2000-01-01' ? String(r['baja']) : null,
    }));

    const altasYaDescartadas = descartadasRows.map((r) => String(r['employee_code']));
    return armarSemanaDeCheques({ pago, recibos, padron, lista, decisiones, altasYaDescartadas });
  }

  // ── Decidir ─────────────────────────────────────────────────────────────────────────────

  async decide(b: HrDecideChequeDto): Promise<HrRenglonChequeDto> {
    const pago = HrNominaChequesService.fecha(b?.pago);
    const code = HrNominaChequesService.codigo(b?.employeeCode);
    const decision = b?.decision;
    if (decision !== 'confirmada' && decision !== 'descartada') {
      throw new BadRequestException('La decisión es «confirmada» o «descartada».');
    }
    const nota = String(b?.nota ?? '').trim() || null;
    const quien = this.quienFirma();

    return this.run(async (trx, tenant) => {
      const s = await this.armar(trx, tenant, pago);
      const r = s.renglones.find((x) => x.employeeCode === code);
      if (!r) throw new NotFoundException('Esa persona no está en la lista de cheques de esta semana.');

      if (r.estado === decision) return r;                        // repetir no duplica
      if (r.estado !== 'propuesta') {
        throw new ConflictException(`Ya está ${r.estado}. Para cambiarla, primero deshaz la decisión con una nota.`);
      }
      if (decision === 'confirmada') {
        const no = porQueNoSeConfirma(r);
        if (no) throw new ConflictException(no);
      }

      try {
        await trx.raw('SAVEPOINT decide_cheque');
        await trx('hr.payroll_cheque_decisions').insert({
          tenant_id: tenant, paid_on: pago, employee_code: code, decision, reason: r.motivo,
          net_cents: r.netoCentavos, payroll_doc: r.documento, source_repo: r.netoCentavos === null ? null : REPO_NOMINA_VIGENTE,
          note: nota, decided_by: quien, created_by: quien, updated_by: quien,
        });
        await trx.raw('RELEASE SAVEPOINT decide_cheque');
      } catch (e) {
        await trx.raw('ROLLBACK TO SAVEPOINT decide_cheque');
        if ((e as { code?: string }).code !== '23505') throw e;
        // Otro clic ganó la carrera: se devuelve lo que quedó, sin escribir otra vez.
        const ya = (await this.armar(trx, tenant, pago)).renglones.find((x) => x.employeeCode === code);
        if (ya && ya.estado === decision) return ya;
        throw new ConflictException('Alguien decidió este renglón al mismo tiempo: vuelve a cargar la semana.');
      }

      // Confirmar un alta reciente la pone en la lista, para que las semanas siguientes salga
      // sola hasta que RH diga que ya tiene cuenta.
      if (decision === 'confirmada' && r.motivo === 'alta_reciente') {
        const abierta = await trx('hr.payroll_cheque_payees')
          .where({ tenant_id: tenant, employee_code: code }).whereNull('deleted_at')
          .where((q) => q.whereNull('valid_to').orWhere('valid_to', '>=', pago)).first('id');
        if (!abierta) {
          await trx('hr.payroll_cheque_payees').insert({
            tenant_id: tenant, employee_code: code, reason: 'alta_sin_cuenta', valid_from: pago,
            note: `Alta reciente confirmada para el pago del ${pago}`, created_by: quien, updated_by: quien,
          });
        }
      }

      this.logger.log(`cheque ${decision}: ${code} · pago ${pago} · por ${quien}`);
      const despues = (await this.armar(trx, tenant, pago)).renglones.find((x) => x.employeeCode === code);
      if (!despues) throw new ConflictException('La decisión se guardó pero el renglón ya no aparece: vuelve a cargar la semana.');
      return despues;
    });
  }

  async revierte(b: HrRevierteChequeDto): Promise<HrRenglonChequeDto | null> {
    const pago = HrNominaChequesService.fecha(b?.pago);
    const code = HrNominaChequesService.codigo(b?.employeeCode);
    const nota = HrNominaChequesService.nota(b?.nota, 'por qué se deshace');
    const quien = this.quienFirma();

    return this.run(async (trx, tenant) => {
      const n = await trx('hr.payroll_cheque_decisions')
        .where({ tenant_id: tenant, paid_on: pago, employee_code: code })
        .whereNull('reversed_at').whereNull('deleted_at')
        .update({ reversed_at: trx.fn.now(), reversed_by: quien, reverse_note: nota, updated_at: trx.fn.now(), updated_by: quien });
      if (!n) throw new NotFoundException('No hay una decisión viva de esa persona en esa semana.');
      this.logger.log(`cheque revertido: ${code} · pago ${pago} · por ${quien}`);
      return (await this.armar(trx, tenant, pago)).renglones.find((x) => x.employeeCode === code) ?? null;
    });
  }

  // ── Llevar la lista ─────────────────────────────────────────────────────────────────────

  async agregaALista(b: HrAgregaAListaChequeDto): Promise<HrVigenciaChequeDto[]> {
    const code = HrNominaChequesService.codigo(b?.employeeCode);
    const motivo = b?.motivo;
    if (motivo !== 'permanente' && motivo !== 'alta_sin_cuenta') {
      throw new BadRequestException('El motivo es «permanente» o «alta_sin_cuenta».');
    }
    const nota = HrNominaChequesService.nota(b?.nota, 'por qué cobra por cheque');
    const quien = this.quienFirma();
    const hoy = todayMx();

    await this.run(async (trx, tenant) => {
      const { rows: [existe] } = await trx.raw(
        `SELECT 1 AS hay FROM contpaqi_ods.v_nomina_empleado WHERE employee_code = ? LIMIT 1`, [code],
      );
      if (!existe) throw new NotFoundException(`El código ${code} no está en el padrón de nómina.`);
      try {
        await trx.raw('SAVEPOINT agrega_lista');
        await trx('hr.payroll_cheque_payees').insert({
          tenant_id: tenant, employee_code: code, reason: motivo, valid_from: hoy, note: nota, created_by: quien, updated_by: quien,
        });
        await trx.raw('RELEASE SAVEPOINT agrega_lista');
      } catch (e) {
        await trx.raw('ROLLBACK TO SAVEPOINT agrega_lista');
        if ((e as { code?: string }).code === '23P01') throw new ConflictException('Esa persona ya está en la lista de cheques.');
        throw e;
      }
    });
    return this.lista();
  }

  async cierraLista(b: HrCierraListaChequeDto): Promise<HrVigenciaChequeDto[]> {
    const code = HrNominaChequesService.codigo(b?.employeeCode);
    const nota = HrNominaChequesService.nota(b?.nota, 'por qué deja de cobrar por cheque');
    const quien = this.quienFirma();
    const hoy = todayMx();

    await this.run(async (trx, tenant) => {
      const abierta = await trx('hr.payroll_cheque_payees')
        .where({ tenant_id: tenant, employee_code: code }).whereNull('deleted_at').whereNull('valid_to')
        .first('id', trx.raw('valid_from::text AS valid_from'));
      if (!abierta) throw new NotFoundException('Esa persona no está en la lista de cheques.');
      // Si entró hoy mismo, se cierra hoy: la vigencia no puede terminar antes de empezar.
      const hasta = String(abierta['valid_from']) > hoy ? String(abierta['valid_from']) : hoy;
      await trx('hr.payroll_cheque_payees').where({ id: abierta['id'] })
        .update({ valid_to: hasta, ended_note: nota, updated_at: trx.fn.now(), updated_by: quien });
    });
    return this.lista();
  }
}
