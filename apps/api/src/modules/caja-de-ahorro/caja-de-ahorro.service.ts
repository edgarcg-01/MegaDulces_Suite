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
 * ── `[CAH.1.3]` Deshacer una semana ────────────────────────────────────────────────────────
 * El reverso **ya estaba en el libro** y acá no se reimplementa: `cashbook.create_request` +
 * `authorize_request`, que arma el asiento contrario con `_espejo` y **exige dos personas
 * distintas** (`cashbook_autoriza_quien_registra`, B10/B43). Lo que agrega este servicio es el
 * **lote por semana**: una semana son 112–120 asientos y pedir 120 reversas a mano es la ley 13
 * rota. El lote vive acá; el libro sigue razonando por asiento, con su motivo y su firma.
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
  llaveDeReverso,
  motivoDeReverso,
  planDeReverso,
  type AsientoDeLaSemana,
  CONCEPTO_AHORRO,
  CONCEPTO_PRESTAMO,
  aCentavos,
  derivarEstadoDeAhorrador,
  estadoPorDiasSinDescuento,
} from '@megadulces/hr';
import { semanaDeCajaDeAhorro, type Contexto } from '@megadulces/finance';
// ⭐ Los tipos del contrato son los MISMOS que lee la pantalla. Si la derivación de `hr` cambia de
// forma, esto no compila: el amarre lo hace el compilador, no una prueba.
import type {
  AsientoRevertibleHttp, BandejaDeSemanasHttp, ConceptoDeAhorro, ResultadoDeReversoHttp,
  ResultadoDeSemanaHttp, ReversoDeSemanaHttp, SemanaDeAhorroHttp, SemanaEnLaBandejaHttp,
  AhorradorEnPadronHttp, AhorradorHttp, MovimientoDeAhorradorHttp, PadronDeAhorradoresHttp,
} from '@megadulces/contracts';

/**
 * Cuánto vive una solicitud de reversa antes de vencer. Es el mismo plazo que el resto del libro
 * (`VIGENCIA_DE_SOLICITUD` en `cashbook.service.ts`). ⚠️ Es un número escrito en el código, y la
 * ley 5 dice que una regla de negocio es un dato con dueño: queda declarado como deuda con nombre
 * —no lo decide caja de ahorro, lo decide el libro— y el día que el libro lo vuelva dato, esto lo
 * lee de ahí.
 */
const VIGENCIA_DE_REVERSA = '72 hours';

/** Un usuario del libro se identifica por uuid; sin eso no se pide ni se firma nada. */
const UUID_DE_USUARIO = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
   * `[CAH.1.3]` Lee del LIBRO en qué estado está el reverso de la semana. No escribe.
   *
   * ⛔ Lee del libro, no del ODS: lo que se revierte son asientos, y una semana puede estar
   * asentada con el recibo ya cambiado. Preguntarle al ODS contestaría otra cosa.
   */
  async verReverso(fecha: string, tenantId?: string): Promise<ReversoDeSemanaHttp> {
    const semana = this.sabado(fecha);
    return this.enTenant(tenantId, (trx) => this.armarReverso(trx, semana));
  }

  private async armarReverso(trx: Knex.Transaction, semana: string): Promise<ReversoDeSemanaHttp> {
    const { rows } = await trx.raw(
      `SELECT e.id,
              split_part(e.event_ref, ':', 2) AS empleado,
              split_part(e.event_ref, ':', 4) AS concepto,
              coalesce(ac.name, split_part(e.event_ref, ':', 2)) AS nombre,
              coalesce((SELECT sum(l.amount_minor) FROM cashbook.entry_lines l
                         WHERE l.entry_id = e.id AND l.amount_minor > 0), 0)::text AS centavos,
              EXISTS (SELECT 1 FROM cashbook.entries r WHERE r.reverses_entry_id = e.id) AS ya_revertido,
              viva.id          AS solicitud_viva,
              viva.reason      AS motivo,
              viva.pedida_por  AS pedida_por,
              coalesce(muertas.n, 0)::int AS intentos_muertos
         FROM cashbook.entries e
         LEFT JOIN LATERAL (
              SELECT l.account_id FROM cashbook.entry_lines l
               WHERE l.entry_id = e.id AND l.amount_minor > 0 ORDER BY l.line_no LIMIT 1
         ) pl ON true
         LEFT JOIN cashbook.accounts ac ON ac.id = pl.account_id
         LEFT JOIN LATERAL (
              SELECT q.id, q.payload->>'reason' AS reason, u.username AS pedida_por
                FROM cashbook.requests q
                LEFT JOIN identity.users u ON u.id = q.registered_by
               WHERE q.event_kind = 'reversa'
                 AND q.payload->>'reverses_entry_id' = e.id::text
                 AND q.state = 'pendiente' AND q.expires_at > clock_timestamp()
               ORDER BY q.created_at DESC LIMIT 1
         ) viva ON true
         LEFT JOIN LATERAL (
              SELECT count(*) AS n FROM cashbook.requests q
               WHERE q.event_kind = 'reversa'
                 AND q.payload->>'reverses_entry_id' = e.id::text
                 AND (q.state IN ('rechazada', 'vencida')
                      OR (q.state = 'pendiente' AND q.expires_at <= clock_timestamp()))
         ) muertas ON true
        WHERE e.event_kind = 'caja_ahorro_semana'
          AND e.event_ref LIKE ?
          AND e.reverses_entry_id IS NULL
        ORDER BY ac.name, e.event_ref`,
      [`cah:%:${semana}:%`],
    );

    const asientos: AsientoDeLaSemana[] = rows.map((r: Record<string, unknown>) => ({
      entryId: String(r['id']),
      empleado: String(r['empleado']),
      nombre: String(r['nombre']),
      concepto: String(r['concepto']),
      centavos: String(r['centavos']),
      yaRevertido: r['ya_revertido'] === true,
      reversaPedida: r['solicitud_viva'] != null,
      intentosMuertos: Number(r['intentos_muertos'] ?? 0),
    }));
    const plan = planDeReverso(asientos);
    const viva = rows.find((r: Record<string, unknown>) => r['solicitud_viva'] != null);

    return {
      semana,
      estado: plan.estado,
      asientos: asientos.map((a): AsientoRevertibleHttp => ({
        entryId: a.entryId, empleado: a.empleado, nombre: a.nombre,
        concepto: a.concepto as ConceptoDeAhorro, centavos: a.centavos,
        yaRevertido: a.yaRevertido, reversaPedida: a.reversaPedida,
      })),
      porPedir: plan.porPedir.length,
      porAutorizar: plan.porAutorizar.length,
      yaRevertidos: plan.yaRevertidos.length,
      centavosPorRevertir: plan.centavosPorRevertir,
      centavosRevertidos: plan.centavosRevertidos,
      motivo: viva ? String(viva['motivo'] ?? '') || null : null,
      pedidaPor: viva ? (viva['pedida_por'] == null ? null : String(viva['pedida_por'])) : null,
    };
  }

  /**
   * `[CAH.1.3]` Pide la reversa de toda la semana. **No revierte nada**: deja una solicitud por
   * asiento esperando la firma de otra persona.
   *
   * Entra entera o no entra (una sola transacción). Repetirla no crea solicitudes nuevas: la
   * llave de cada una se deriva del asiento (`llaveDeReverso`), así que `create_request`
   * devuelve la que ya estaba.
   */
  async pedirReversaDeSemana(fecha: string, motivo: string, usuario: { id?: string }, tenantId?: string): Promise<ResultadoDeReversoHttp> {
    const semana = this.sabado(fecha);
    const razon = motivoDeReverso(motivo);
    if (!razon) {
      throw new BadRequestException({ codigo: 'reversa_sin_motivo', mensaje: 'Una reversa dice por qué. Escribe el motivo.' });
    }
    const quien = this.quienPide(usuario);
    return this.enTenant(tenantId, async (trx) => {
      const plan = planDeReverso(await this.paraPlan(trx, semana));
      if (plan.estado === 'sin_asentar') {
        throw new UnprocessableEntityException({
          codigo: 'semana_sin_asentar',
          mensaje: `La semana del ${semana} no está registrada en el libro: no hay nada que deshacer.`,
        });
      }
      let pedidas = 0;
      let yaEstaban = 0;
      for (const a of [...plan.porPedir, ...plan.porAutorizar]) {
        const key = llaveDeReverso(a.entryId, a.intentosMuertos);
        const antes = a.reversaPedida;
        await trx.raw(`SELECT cashbook.create_request(?::jsonb, clock_timestamp() + ?::interval)`, [
          JSON.stringify({ reverses_entry_id: a.entryId, reason: razon, request_id: key, actor: { kind: 'persona', user_id: quien }, lines: [] }),
          VIGENCIA_DE_REVERSA,
        ]);
        if (antes) yaEstaban += 1; else pedidas += 1;
      }
      this.logger.log(`[CAH.1.3] semana ${semana}: ${pedidas} reversas pedidas, ${yaEstaban} ya estaban`);
      return { semana, pedidas, yaEstaban, autorizadas: 0 };
    });
  }

  /**
   * `[CAH.1.3]` Firma las reversas pedidas de la semana. Acá **sí** se escribe el asiento
   * contrario — lo arma `cashbook._espejo`, no este código.
   *
   * ⛔ Si quien firma es quien pidió, la BASE lo rechaza y **no se firma ninguna**: la
   * transacción entera se cae. Es lo correcto, y se traduce a un mensaje que lo dice.
   */
  async autorizarReversaDeSemana(fecha: string, usuario: { id?: string }, tenantId?: string): Promise<ResultadoDeReversoHttp> {
    const semana = this.sabado(fecha);
    const quien = this.quienPide(usuario);
    return this.enTenant(tenantId, async (trx) => {
      const { rows } = await trx.raw(
        `SELECT q.id
           FROM cashbook.requests q
           JOIN cashbook.entries e ON e.id = (q.payload->>'reverses_entry_id')::uuid
          WHERE q.event_kind = 'reversa' AND q.state = 'pendiente'
            AND q.expires_at > clock_timestamp()
            AND e.event_kind = 'caja_ahorro_semana' AND e.event_ref LIKE ?
          ORDER BY q.created_at`,
        [`cah:%:${semana}:%`],
      );
      if (rows.length === 0) {
        throw new UnprocessableEntityException({
          codigo: 'sin_reversa_pedida',
          mensaje: `La semana del ${semana} no tiene ninguna reversa esperando firma.`,
        });
      }
      let autorizadas = 0;
      for (const r of rows as { id: string }[]) {
        try {
          await trx.raw('SELECT cashbook.authorize_request(?, ?, NULL)', [r.id, quien]);
          autorizadas += 1;
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          if (msg.includes('cashbook_autoriza_quien_registra')) {
            throw new UnprocessableEntityException({
              codigo: 'autoriza_quien_registra',
              mensaje: 'Quien pidió la reversa no puede firmarla. La firma otra persona.',
            });
          }
          throw e;
        }
      }
      this.logger.log(`[CAH.1.3] semana ${semana}: ${autorizadas} reversas firmadas`);
      return { semana, pedidas: 0, yaEstaban: 0, autorizadas };
    });
  }

  /** Los asientos de la semana, en la forma que el C1 puro espera. */
  private async paraPlan(trx: Knex.Transaction, semana: string): Promise<AsientoDeLaSemana[]> {
    const v = await this.armarReverso(trx, semana);
    const { rows } = await trx.raw(
      `SELECT e.id, coalesce(muertas.n, 0)::int AS n
         FROM cashbook.entries e
         LEFT JOIN LATERAL (
              SELECT count(*) AS n FROM cashbook.requests q
               WHERE q.event_kind = 'reversa' AND q.payload->>'reverses_entry_id' = e.id::text
                 AND (q.state IN ('rechazada', 'vencida')
                      OR (q.state = 'pendiente' AND q.expires_at <= clock_timestamp()))
         ) muertas ON true
        WHERE e.event_kind = 'caja_ahorro_semana' AND e.event_ref LIKE ?
          AND e.reverses_entry_id IS NULL`,
      [`cah:%:${semana}:%`],
    );
    const muertos = new Map<string, number>(
      (rows as { id: string; n: number }[]).map((r) => [String(r.id), Number(r.n)] as const),
    );
    return v.asientos.map((a) => ({
      entryId: a.entryId, empleado: a.empleado, nombre: a.nombre, concepto: a.concepto,
      centavos: a.centavos, yaRevertido: a.yaRevertido, reversaPedida: a.reversaPedida,
      intentosMuertos: muertos.get(a.entryId) ?? 0,
    }));
  }

  /** Quién hace el movimiento. Sin usuario identificado no se pide ni se firma nada. */
  private quienPide(u: { id?: string } | null | undefined): string {
    const id = u?.id;
    if (!id || !UUID_DE_USUARIO.test(id)) {
      throw new BadRequestException({ codigo: 'sin_usuario', mensaje: 'No se pudo identificar quién hace el movimiento.' });
    }
    return id;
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

  /**
   * `[CAH.1.1]` **El padrón**: una fila por persona.
   *
   * ── Por qué se agrega en la base y no en el módulo puro ───────────────────────────────────
   * Traer los renglones crudos cuesta **61,307 filas y 15.2 MB** (medido en prod el 2026-12-12).
   * El detalle de UNA persona sí los trae (538 filas la más antigua) y ahí sí corre el módulo
   * puro. ⛔ Y como entonces el estado se calcula por dos caminos, el umbral NO se repite: los
   * dos llaman a `estadoPorDiasSinDescuento`, que vive en `libs/hr`. Si se escribiera dos veces,
   * la lista y el detalle de la misma persona podrían decir cosas distintas el mismo día.
   *
   * ── La conversión a centavos es la MISMA regla ────────────────────────────────────────────
   * `aCentavos` trunca a dos decimales y **rechaza** un tercer decimal con valor. El agregado lo
   * replica con `amount = trunc(amount,2)`: lo que no cumple no se suma, se **cuenta** como
   * ilegible. Hoy son 0 de 61,307 — pero si mañana aparece uno, se declara en vez de redondearse
   * en silencio.
   */
  async verPadron(tenantId?: string): Promise<PadronDeAhorradoresHttp> {
    return this.enTenant(tenantId, async (trx) => {
      const { rows } = await trx.raw(
        `WITH r AS (
           SELECT d.employee_code, (d.concept_code = ?) AS es_ahorro, d.paid_on, d.amount,
                  (d.amount IS NULL OR d.amount <> trunc(d.amount, 2)) AS ilegible
             FROM contpaqi_ods.v_nomina_detalle_concepto d
            WHERE d.${SQL_REPO_VIGENTE} AND d.concept_code = ANY(?)
         )
         SELECT r.employee_code,
                coalesce(e.full_name, r.employee_code) AS nombre,
                round(coalesce(sum(r.amount) FILTER (WHERE r.es_ahorro AND NOT r.ilegible), 0) * 100)::bigint::text AS descontado,
                round(coalesce(sum(r.amount) FILTER (WHERE NOT r.es_ahorro AND NOT r.ilegible), 0) * 100)::bigint::text AS abonado,
                count(DISTINCT r.paid_on) FILTER (WHERE r.es_ahorro AND NOT r.ilegible) AS semanas,
                to_char(min(r.paid_on) FILTER (WHERE r.es_ahorro AND NOT r.ilegible), 'YYYY-MM-DD') AS desde,
                to_char(max(r.paid_on) FILTER (WHERE r.es_ahorro AND NOT r.ilegible), 'YYYY-MM-DD') AS hasta,
                count(DISTINCT r.amount) FILTER (WHERE r.es_ahorro AND NOT r.ilegible) AS cuotas,
                round(((array_agg(r.amount ORDER BY r.paid_on DESC)
                        FILTER (WHERE r.es_ahorro AND NOT r.ilegible))[1]) * 100)::bigint::text AS cuota
           FROM r LEFT JOIN contpaqi_ods.v_nomina_empleado e ON e.employee_code = r.employee_code
          GROUP BY r.employee_code, e.full_name`,
        [CONCEPTO_AHORRO, REPO_NOMINA_VIGENTE, [...CONCEPTOS_DE_CAJA_DE_AHORRO]],
      );

      // El corte es el día de pago más reciente del repositorio, igual que `ultimaSemanaDelRepositorio`
      // del módulo puro. ⛔ Nunca el reloj: el día que la carga del recibo se atrase, medir contra hoy
      // declararía inactivo al padrón entero sin que nadie se hubiera ido.
      let corte: string | null = null;
      for (const f of rows as Record<string, string | null>[]) {
        const h = f['hasta'];
        if (h && (corte === null || h > corte)) corte = h;
      }

      const ahorradores: AhorradorEnPadronHttp[] = (rows as Record<string, string | null>[]).map((f) => {
        const hasta = f['hasta'] ?? null;
        const dias = hasta && corte ? this.diasEntre(hasta, corte) : Number.MAX_SAFE_INTEGER;
        return {
          employeeCode: String(f['employee_code']),
          nombre: String(f['nombre']),
          estado: estadoPorDiasSinDescuento(dias),
          diasSinDescuento: dias,
          descontado: String(f['descontado'] ?? '0'),
          abonadoAlPrestamo: String(f['abonado'] ?? '0'),
          semanas: Number(f['semanas'] ?? 0),
          desde: f['desde'] ?? null,
          hasta,
          cuotaVigente: f['cuota'] ?? null,
          cuotasDistintas: Number(f['cuotas'] ?? 0),
        };
      });

      // El mismo orden que el módulo puro: quien más lleva descontado, primero.
      ahorradores.sort((a, b) => {
        const x = BigInt(a.descontado), y = BigInt(b.descontado);
        return x < y ? 1 : x > y ? -1 : a.employeeCode < b.employeeCode ? -1 : 1;
      });

      const { datoRecibidoEl } = await this.ultimoDato(trx);
      return { ahorradores, corte, datoRecibidoEl, entregadoConocido: false as const };
    });
  }

  /**
   * `[CAH.1.1]` **Una persona**, con sus movimientos, para que cada cifra se recorra hasta su
   * documento (ley 12). Acá sí corre el módulo puro sobre los renglones.
   */
  async verAhorrador(empleado: string, tenantId?: string): Promise<AhorradorHttp> {
    const code = String(empleado ?? '').trim();
    if (!code) throw new BadRequestException('Falta el número de empleado');
    return this.enTenant(tenantId, async (trx) => {
      const { rows } = await trx.raw(
        `SELECT d.source_repo, d.employee_code, d.payroll_doc::text AS payroll_doc, d.concept_code,
                d.amount::text AS amount,
                to_char(d.period_from,'YYYY-MM-DD') AS period_from,
                to_char(d.period_to,'YYYY-MM-DD')   AS period_to,
                to_char(d.paid_on,'YYYY-MM-DD')     AS paid_on,
                d.payroll_type, d.periodicity, e.full_name
           FROM contpaqi_ods.v_nomina_detalle_concepto d
           LEFT JOIN contpaqi_ods.v_nomina_empleado e ON e.employee_code = d.employee_code
          WHERE d.${SQL_REPO_VIGENTE} AND d.concept_code = ANY(?) AND d.employee_code = ?
          ORDER BY d.paid_on DESC, d.concept_code`,
        [REPO_NOMINA_VIGENTE, [...CONCEPTOS_DE_CAJA_DE_AHORRO], code],
      );
      const { renglones, nombres } = aLectura(rows);
      const { ultimaSemanaConDato, datoRecibidoEl } = await this.ultimoDato(trx);

      // ⛔ El corte lo fija el repositorio entero, no los renglones de esta persona: si se midiera
      // contra su último descuento, todo el mundo saldría «ahorrando» el día de su baja.
      const { rows: cr } = await trx.raw(
        `SELECT to_char(max(d.paid_on),'YYYY-MM-DD') AS corte
           FROM contpaqi_ods.v_nomina_detalle_concepto d
          WHERE d.${SQL_REPO_VIGENTE} AND d.concept_code = ANY(?)`,
        [REPO_NOMINA_VIGENTE, [...CONCEPTOS_DE_CAJA_DE_AHORRO]],
      );
      const corte = (cr[0]?.['corte'] as string | null) ?? null;
      if (!corte) {
        throw new UnprocessableEntityException(
          'El recibo de nómina no tiene ningún descuento de caja de ahorro cargado todavía.',
        );
      }

      const e = derivarEstadoDeAhorrador(code, renglones, corte);
      const movimientos: MovimientoDeAhorradorHttp[] = [];
      for (const r of renglones) {
        if (r.sourceRepo !== REPO_NOMINA_VIGENTE) continue;
        const c = aCentavos(r.amount);
        if (c === null) continue;
        if (r.conceptCode !== CONCEPTO_AHORRO && r.conceptCode !== CONCEPTO_PRESTAMO) continue;
        movimientos.push({
          semana: this.sabado(r.periodFrom),
          paidOn: r.paidOn,
          concepto: r.conceptCode === CONCEPTO_AHORRO ? CONCEPTO_AHORRO : CONCEPTO_PRESTAMO,
          centavos: c.toString(),
          documento: r.payrollDoc,
        });
      }

      return {
        employeeCode: code,
        nombre: nombres.get(code) ?? code,
        estado: e.estado,
        diasSinDescuento: e.diasSinDescuento,
        descontado: e.descontado.toString(),
        abonadoAlPrestamo: e.abonadoAlPrestamo.toString(),
        semanas: e.semanas,
        desde: e.desde,
        hasta: e.hasta,
        cuotaVigente: e.cuotaVigente === null ? null : e.cuotaVigente.toString(),
        cuotasDistintas: e.cuotasDistintas,
        cuotaDesde: e.cuotaDesde,
        corte: ultimaSemanaConDato ?? corte,
        datoRecibidoEl,
        entregadoConocido: false as const,
        movimientos,
        renglonesIlegibles: e.renglonesIlegibles,
      };
    });
  }

  /** Días entre dos `YYYY-MM-DD`, sin husos: las dos fechas vienen del mismo repositorio. */
  private diasEntre(a: string, b: string): number {
    const ms = Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`);
    return Math.round(ms / 86400000);
  }
  private enTenant<T>(tenantId: string | undefined, fn: (trx: Knex.Transaction) => Promise<T>): Promise<T> {
    if (tenantId) return this.tenantCtx.run({ tenantId }, () => this.tk.run(fn));
    this.tenantCtx.requireTenantId();
    return this.tk.run(fn);
  }
}
