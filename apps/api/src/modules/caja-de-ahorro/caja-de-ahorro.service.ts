/**
 * `[CAH.1.2]` C2 — **El descuento semanal de caja de ahorro entra al libro.**
 *
 * ── Por qué vive en `apps/api` y no en `libs/hr` ni en `libs/finance` ───────────────────────
 * Este acto necesita las DOS mitades: `derivarSemanaDeAhorro` (dominio de nómina) y
 * `semanaDeCajaDeAhorro` (regla del libro). Los límites de Nx lo prohíben en las dos
 * direcciones — medido en `eslint.config.js`: `scope:hr` sólo depende de `hr|platform|shared`
 * y `scope:finance` sólo de `finance|platform|shared`. `scope:api` sí puede con las dos, así
 * que el orquestador es de la app. No es una excepción: es dónde la ley 10 lo pone.
 *
 * ── Lo que este servicio NO decide ─────────────────────────────────────────────────────────
 *  · **El importe** lo dice el recibo. Acá no se suma, no se promedia y no se elige entre dos.
 *  · **La identidad** del asiento la pone el libro (`identidadDeSemanaDeAhorro`), no la nómina.
 *  · **La idempotencia** la impone el índice único de `cashbook.entries`, no este código.
 *  · **La fecha del asiento** la fija la jornada abierta; acá sólo viaja `value_at` (el día de
 *    pago del recibo) y la semana en la llave y en `meta`.
 *
 * ── Una semana entra entera o no entra ─────────────────────────────────────────────────────
 * Si `derivarSemanaDeAhorro` levanta UN conflicto, no se asienta NADA de esa semana. Medido en
 * los 9 años de historia: 0 grupos con importes distintos, así que un conflicto no es ruido
 * normal — es algo que una persona tiene que mirar.
 *
 * ⚠️ **NO MEDIDO / deuda con nombre:** todavía no existe el acto que REVIERTE una semana
 * asentada (`[CAH.1.3]`). Hasta que exista, deshacer una semana exige un reverso a mano en el
 * libro. Queda declarado acá y en el doc de fase; no se tapa.
 */
import { BadRequestException, Injectable, Logger, UnprocessableEntityException } from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import {
  CONCEPTOS_DE_CAJA_DE_AHORRO,
  REPO_NOMINA_VIGENTE,
  SQL_REPO_VIGENTE,
  derivarSemanaDeAhorro,
  sabadoDeLaSemana,
  type AsientoDeSemana,
  type ConflictoDeSemana,
  type RenglonDeRecibo,
} from '@megadulces/hr';
import { semanaDeCajaDeAhorro, type Contexto } from '@megadulces/finance';

/** Lo que el servicio sabe de una semana ANTES de escribir: es lo que la pantalla muestra. */
export interface SemanaDeAhorro {
  /** El sábado que nombra la semana (la llave; **no** es `period_from`, que se solapa). */
  semana: string;
  /** Lo que se asentaría, persona por persona. */
  asientos: Array<Omit<AsientoDeSemana, 'centavos'> & { centavos: string; nombre: string }>;
  /** Lo que frena la semana entera. Vacío = se puede asentar. */
  conflictos: ConflictoDeSemana[];
  /** Renglones que eran copia del mismo recibo y no se contaron dos veces. */
  copiasDescartadas: number;
  puedeAsentarse: boolean;
  /** Suma en centavos por concepto — la cifra que la pantalla muestra, recorrible a sus asientos. */
  totales: { ahorro: string; prestamo: string };
  /** Cuántos renglones del ODS se leyeron. Universo del cálculo (ley 12). */
  renglonesLeidos: number;
}

/** Lo que pasó al asentar. `yaEstaban` es la idempotencia del libro, no un error. */
export interface ResultadoDeSemana {
  semana: string;
  asentados: number;
  yaEstaban: number;
  entradas: Array<{ empleado: string; concepto: string; centavos: string; entryId: string; nuevo: boolean }>;
}

const SABADO = /^\d{4}-\d{2}-\d{2}$/;

@Injectable()
export class CajaDeAhorroService {
  private readonly logger = new Logger(CajaDeAhorroService.name);

  constructor(
    private readonly tenantCtx: TenantContextService,
    private readonly tk: TenantKnexService,
  ) {}

  /**
   * Valida que la fecha sea **el sábado que nombra una semana**. Un miércoles no nombra
   * ninguna: la ventana que abriría no corresponde a ninguna llave, y los asientos saldrían
   * repartidos entre dos semanas. Por eso se rechaza en vez de "acomodarse".
   */
  private sabado(fecha: string): string {
    if (!SABADO.test(fecha ?? '')) {
      throw new BadRequestException({ codigo: 'semana_invalida', mensaje: 'La semana se nombra con una fecha AAAA-MM-DD.' });
    }
    let s: string;
    try { s = sabadoDeLaSemana(fecha); } catch {
      throw new BadRequestException({ codigo: 'semana_invalida', mensaje: `${fecha} no es una fecha de calendario.` });
    }
    if (s !== fecha) {
      throw new BadRequestException({
        codigo: 'semana_no_es_sabado',
        mensaje: `La semana se nombra por su SÁBADO: ${fecha} cae en la semana del ${s}.`,
      });
    }
    return s;
  }

  /**
   * Lee del ODS los renglones cuya semana es `sabado`.
   *
   * ⭐ La ventana es por `period_from` y NO por `period_to`, porque la llave sale de
   * `period_from`: medido, 5 semanas de la historia traen DOS `period_from` distintos para el
   * mismo sábado (la de 2026 es 2026-03-07 y 2026-03-10), y las dos tienen que caer en la
   * misma semana. `[s, s+6]` es exactamente el conjunto de fechas cuyo sábado es `s`.
   */
  private async renglones(trx: Knex.Transaction, sabado: string): Promise<RenglonDeRecibo[]> {
    const { rows } = await trx.raw(
      `SELECT d.source_repo, d.employee_code, d.payroll_doc::text AS payroll_doc, d.concept_code,
              d.amount::text AS amount,
              to_char(d.period_from,'YYYY-MM-DD') AS period_from,
              to_char(d.period_to,'YYYY-MM-DD')   AS period_to,
              to_char(d.paid_on,'YYYY-MM-DD')     AS paid_on,
              d.payroll_type, d.periodicity,
              e.full_name
         FROM contpaqi_ods.v_nomina_detalle_concepto d
         LEFT JOIN contpaqi_ods.v_nomina_empleado e ON e.employee_code = d.employee_code
        WHERE d.${SQL_REPO_VIGENTE}
          AND d.concept_code = ANY(?)
          AND d.period_from >= ?::date AND d.period_from < ?::date + 7
        ORDER BY d.employee_code, d.concept_code`,
      [REPO_NOMINA_VIGENTE, [...CONCEPTOS_DE_CAJA_DE_AHORRO], sabado, sabado],
    );
    this.nombres = new Map(rows.map((r: { employee_code: string; full_name: string | null }) => [r.employee_code, r.full_name ?? r.employee_code]));
    return rows.map((r: Record<string, string>) => ({
      sourceRepo: r.source_repo, employeeCode: r.employee_code, payrollDoc: r.payroll_doc,
      conceptCode: r.concept_code, amount: r.amount, periodFrom: r.period_from,
      periodTo: r.period_to, paidOn: r.paid_on, payrollType: r.payroll_type, periodicity: r.periodicity,
    }));
  }

  private nombres = new Map<string, string>();

  /** Lo que se asentaría. **No escribe.** */
  async verSemana(fecha: string, tenantId?: string): Promise<SemanaDeAhorro> {
    const semana = this.sabado(fecha);
    return this.enTenant(tenantId, (trx) => this.armar(trx, semana));
  }

  private async armar(trx: Knex.Transaction, semana: string): Promise<SemanaDeAhorro> {
    const renglones = await this.renglones(trx, semana);
    const d = derivarSemanaDeAhorro(renglones);
    const suma = (c: string) => d.asientos.filter((a) => a.concepto === c).reduce((s, a) => s + a.centavos, 0n).toString();
    return {
      semana,
      asientos: d.asientos.map((a) => ({ ...a, centavos: a.centavos.toString(), nombre: this.nombres.get(a.employeeCode) ?? a.employeeCode })),
      conflictos: d.conflictos,
      copiasDescartadas: d.copiasDescartadas,
      puedeAsentarse: d.puedeAsentarse,
      totales: { ahorro: suma('056'), prestamo: suma('057') },
      renglonesLeidos: renglones.length,
    };
  }

  /**
   * Asienta la semana. Repetirlo no duplica: el libro devuelve el asiento que ya estaba
   * (índice único por `tenant, event_kind, event_ref, event_version`), y si el importe cambió
   * **falla** con `cashbook_evento_cambio` en vez de pisarlo.
   */
  async asentarSemana(fecha: string, tenantId?: string): Promise<ResultadoDeSemana> {
    const semana = this.sabado(fecha);
    return this.enTenant(tenantId, async (trx) => {
      const vista = await this.armar(trx, semana);
      if (!vista.puedeAsentarse) {
        throw new UnprocessableEntityException({
          codigo: 'semana_con_conflictos',
          mensaje: `La semana del ${semana} tiene ${vista.conflictos.length} conflicto(s): no entra ninguna línea hasta que una persona los resuelva.`,
          conflictos: vista.conflictos,
        });
      }
      if (vista.asientos.length === 0) {
        return { semana, asentados: 0, yaEstaban: 0, entradas: [] };
      }

      const yaEran = await this.refsExistentes(trx, semana);
      const entradas: ResultadoDeSemana['entradas'] = [];
      let asentados = 0;
      let yaEstaban = 0;

      for (const a of vista.asientos) {
        const ctx: Contexto = {
          actor: { kind: 'servicio', service: 'caja-de-ahorro' },
          // El día de PAGO del recibo: es cuando el dinero se retuvo. La fecha del asiento la
          // fija la jornada abierta del libro, no esto.
          valueAt: new Date(`${a.paidOn}T00:00:00.000Z`).toISOString(),
        };
        const p = semanaDeCajaDeAhorro({
          empleado: a.employeeCode, nombre: a.nombre, semana: a.semana,
          concepto: a.concepto, centavos: a.centavos, documentos: a.documentos,
        }, ctx);
        for (const c of p.cuentas) await trx.raw('SELECT cashbook.open_account(?::jsonb)', [JSON.stringify(c)]);
        const r = await trx.raw('SELECT cashbook.post_entry(?::jsonb) AS id', [JSON.stringify(p.asiento)]);
        const nuevo = !yaEran.has(p.asiento.event_ref as string);
        if (nuevo) asentados += 1; else yaEstaban += 1;
        entradas.push({ empleado: a.employeeCode, concepto: a.concepto, centavos: a.centavos, entryId: r.rows[0].id as string, nuevo });
      }

      this.logger.log(`[CAH.1.2] semana ${semana}: ${asentados} asentados, ${yaEstaban} ya estaban, ${vista.copiasDescartadas} copias descartadas`);
      return { semana, asentados, yaEstaban, entradas };
    });
  }

  /**
   * Qué `event_ref` de esta semana YA existen, leído ANTES de escribir.
   *
   * ⛔ Sin esto, «asentados» contaría también los que el libro devolvió por idempotencia, y un
   * segundo intento informaría el mismo número que el primero. Un contador que no puede dar
   * cero no mide nada.
   */
  private async refsExistentes(trx: Knex.Transaction, semana: string): Promise<Set<string>> {
    const { rows } = await trx.raw(
      `SELECT event_ref FROM cashbook.entries
        WHERE event_kind = 'caja_ahorro_semana' AND event_ref LIKE ?`,
      [`cah:%:${semana}:%`],
    );
    return new Set(rows.map((r: { event_ref: string }) => r.event_ref));
  }

  private enTenant<T>(tenantId: string | undefined, fn: (trx: Knex.Transaction) => Promise<T>): Promise<T> {
    if (tenantId) return this.tenantCtx.run({ tenantId }, () => this.tk.run(fn));
    this.tenantCtx.requireTenantId();
    return this.tk.run(fn);
  }
}
