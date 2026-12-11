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
// ⭐ Los tipos del contrato son los MISMOS que lee la pantalla. Si la derivación de `hr` cambia de
// forma, esto no compila: el amarre lo hace el compilador, no una prueba.
import type {
  BandejaDeSemanasHttp, ResultadoDeSemanaHttp, SemanaDeAhorroHttp, SemanaEnLaBandejaHttp,
} from '@megadulces/contracts';

/**
 * Lo que el servicio devuelve es **el contrato**, no una forma propia: una segunda declaración de
 * la misma forma es como la pantalla y la API empiezan a decir cosas distintas.
 */
export type SemanaDeAhorro = SemanaDeAhorroHttp;
export type SemanaEnLaBandeja = SemanaEnLaBandejaHttp;
export type BandejaDeSemanas = BandejaDeSemanasHttp;
export type ResultadoDeSemana = ResultadoDeSemanaHttp;

const SABADO = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Cuántas semanas atrás mira la bandeja por defecto. Medido el 2026-12-11: hay **435 semanas** de
 * historia y **D6 arranca el ciclo en enero**, así que abrir con nueve años invita a asentar lo que
 * nadie pidió. Seis meses cubre el trabajo y deja ver lo que quedó atrás.
 */
const SEMANAS_EN_LA_BANDEJA = 26;

/** Los renglones del ODS y, aparte, cómo se llama cada persona. */
interface Lectura { renglones: RenglonDeRecibo[]; nombres: Map<string, string> }

function aLectura(rows: Record<string, string | null>[]): Lectura {
  const nombres = new Map<string, string>();
  const renglones = rows.map((r) => {
    const code = String(r['employee_code']);
    if (r['full_name']) nombres.set(code, String(r['full_name']));
    return {
      sourceRepo: String(r['source_repo']), employeeCode: code, payrollDoc: String(r['payroll_doc']),
      conceptCode: String(r['concept_code']), amount: String(r['amount']),
      periodFrom: String(r['period_from']), periodTo: String(r['period_to']), paidOn: String(r['paid_on']),
      payrollType: String(r['payroll_type']), periodicity: String(r['periodicity']),
    };
  });
  return { renglones, nombres };
}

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
  private async renglones(trx: Knex.Transaction, sabado: string): Promise<Lectura> {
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
    return aLectura(rows);
  }

  /**
   * Lo mismo, pero de un sábado en adelante: la bandeja.
   *
   * ⭐ Reusa la MISMA consulta salvo el borde de arriba, para que la lista y el detalle no puedan
   * leer universos distintos.
   */
  private async renglonesDesde(trx: Knex.Transaction, desde: string): Promise<RenglonDeRecibo[]> {
    const { rows } = await trx.raw(
      `SELECT d.source_repo, d.employee_code, d.payroll_doc::text AS payroll_doc, d.concept_code,
              d.amount::text AS amount,
              to_char(d.period_from,'YYYY-MM-DD') AS period_from,
              to_char(d.period_to,'YYYY-MM-DD')   AS period_to,
              to_char(d.paid_on,'YYYY-MM-DD')     AS paid_on,
              d.payroll_type, d.periodicity
         FROM contpaqi_ods.v_nomina_detalle_concepto d
        WHERE d.${SQL_REPO_VIGENTE}
          AND d.concept_code = ANY(?)
          AND d.period_from >= ?::date
        ORDER BY d.employee_code, d.concept_code`,
      [REPO_NOMINA_VIGENTE, [...CONCEPTOS_DE_CAJA_DE_AHORRO], desde],
    );
    return aLectura(rows).renglones;
  }

  /**
   * Hasta dónde llegó el dato. ⛔ Sin esto, una semana sin renglones se leería como «nadie ahorró»
   * cuando lo que pasa es que la carga del recibo no ha llegado.
   */
  private async ultimoDato(trx: Knex.Transaction): Promise<{ ultimaSemanaConDato: string | null; datoRecibidoEl: string | null }> {
    const { rows } = await trx.raw(
      `SELECT to_char(max(d.period_from),'YYYY-MM-DD') AS ultimo,
              max(d.synced_at)::text AS recibido
         FROM contpaqi_ods.v_nomina_detalle_concepto d
        WHERE d.${SQL_REPO_VIGENTE} AND d.concept_code = ANY(?)`,
      [REPO_NOMINA_VIGENTE, [...CONCEPTOS_DE_CAJA_DE_AHORRO]],
    );
    const u = rows[0]?.ultimo as string | null;
    let semana: string | null = null;
    if (u) { try { semana = sabadoDeLaSemana(u); } catch { semana = null; } }
    return { ultimaSemanaConDato: semana, datoRecibidoEl: (rows[0]?.recibido as string) ?? null };
  }

  /** Lo que se asentaría. **No escribe.** */
  async verSemana(fecha: string, tenantId?: string): Promise<SemanaDeAhorro> {
    const semana = this.sabado(fecha);
    return this.enTenant(tenantId, (trx) => this.armar(trx, semana));
  }

  private async armar(trx: Knex.Transaction, semana: string): Promise<SemanaDeAhorro> {
    const { renglones, nombres } = await this.renglones(trx, semana);
    const d = derivarSemanaDeAhorro(renglones);
    const suma = (c: string) => d.asientos.filter((a) => a.concepto === c).reduce((s, a) => s + a.centavos, 0n).toString();
    return {
      semana,
      asientos: d.asientos.map((a) => ({ ...a, centavos: a.centavos.toString(), nombre: nombres.get(a.employeeCode) ?? a.employeeCode })),
      conflictos: d.conflictos,
      copiasDescartadas: d.copiasDescartadas,
      puedeAsentarse: d.puedeAsentarse,
      totales: { ahorro: suma('056'), prestamo: suma('057') },
      renglonesLeidos: renglones.length,
    };
  }

  /**
   * La bandeja: qué semanas hay en la ventana y en qué estado está cada una.
   *
   * ⛔ Devuelve también `ultimaSemanaConDato` y `datoRecibidoEl` porque **una semana vacía es
   * ambigua**: puede ser que nadie ahorró, o que el dato todavía no llegó. Sin esos dos campos la
   * pantalla pintaría un cero donde no hubo medición.
   */
  async verSemanas(desde?: string, tenantId?: string): Promise<BandejaDeSemanas> {
    const inicio = desde ? this.sabado(desde) : sabadoDeLaSemana(new Date(Date.now() - SEMANAS_EN_LA_BANDEJA * 7 * 86400000).toISOString().slice(0, 10));
    return this.enTenant(tenantId, async (trx) => {
      const renglones = await this.renglonesDesde(trx, inicio);
      const porSemana = new Map<string, RenglonDeRecibo[]>();
      for (const r of renglones) {
        let s: string;
        try { s = sabadoDeLaSemana(r.periodFrom); } catch { continue; }
        const g = porSemana.get(s);
        if (g) g.push(r); else porSemana.set(s, [r]);
      }

      const yaEran = await this.refsExistentes(trx, null);
      const semanas: SemanaEnLaBandeja[] = [];
      for (const [semana, g] of porSemana) {
        const d = derivarSemanaDeAhorro(g);
        const suma = (c: string) => d.asientos.filter((a) => a.concepto === c).reduce((t, a) => t + a.centavos, 0n).toString();
        const asentados = d.asientos.filter((a) => yaEran.has(`cah:${a.employeeCode}:${a.semana}:${a.concepto}`)).length;
        const deberia = d.asientos.length;
        semanas.push({
          semana,
          personas: new Set(d.asientos.map((a) => a.employeeCode)).size,
          ahorro: suma('056'),
          prestamo: suma('057'),
          conflictos: d.conflictos.length,
          asentados,
          deberia,
          // ⛔ El orden importa: una semana detenida NO se llama «lista» aunque parte ya esté
          // asentada, porque lo que falta no va a poder entrar hasta que alguien la mire.
          estado: d.conflictos.length ? 'detenida'
            : deberia === 0 ? 'lista'
            : asentados === deberia ? 'asentada'
            : asentados > 0 ? 'parcial' : 'lista',
        });
      }
      semanas.sort((a, b) => b.semana.localeCompare(a.semana));

      const ultima = await this.ultimoDato(trx);
      return { semanas, desde: inicio, ...ultima };
    });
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
  private async refsExistentes(trx: Knex.Transaction, semana: string | null): Promise<Set<string>> {
    const { rows } = await trx.raw(
      `SELECT event_ref FROM cashbook.entries
        WHERE event_kind = 'caja_ahorro_semana' AND event_ref LIKE ?`,
      [semana === null ? 'cah:%' : `cah:%:${semana}:%`],
    );
    return new Set(rows.map((r: { event_ref: string }) => r.event_ref));
  }

  private enTenant<T>(tenantId: string | undefined, fn: (trx: Knex.Transaction) => Promise<T>): Promise<T> {
    if (tenantId) return this.tenantCtx.run({ tenantId }, () => this.tk.run(fn));
    this.tenantCtx.requireTenantId();
    return this.tk.run(fn);
  }
}
