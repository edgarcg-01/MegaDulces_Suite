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
import { BadRequestException, ConflictException, Injectable, Logger, UnprocessableEntityException } from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import {
  CONCEPTOS_DE_CAJA_DE_AHORRO,
  REPO_NOMINA_VIGENTE,
  ESTADOS_VIGENTES_DE_NOMINA,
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
  // `[CAH.1.0a-d]` el dominio PURO del padron: aca no se repite ni una de sus validaciones.
  inscribir, cambiarCuota, cambiarEstado, darDeBaja,
  cuotaVigenteA, estadoVigenteA, contrastarRecibo, esMarcaQuePideAtencion, sinSerSociosAlPagar,
  type Socio, type Cuota, type TramoDeEstado, type EstadoDeSocio,
  type ContrasteDelRecibo, type Resultado,
  // `[CAH.2.4]` los tres controles del libro, puros.
  cuadrarLibro, type PersonaDelLibro,
  // `[CAH.1.1b]` R1 · unir la semana con la salida del banco que la mandó al fondo, puro.
  proponerEnvios, motivoParaNoRegistrarEnvio, motivoParaNoDescontarTodo, reembolsoSugerido, DIAS_DE_VENTANA_DEL_ENVIO,
  type SemanaParaEnviar, type SalidaDelBanco, type CandidatoDelEnvio,
  // `[CAH.1.4r]` qué se acepta al fijar una tasa o el tope del préstamo, puro.
  fijarTasa, dejarDeOfrecer, fijarTope, fijarCierre, loQueFaltaParaPrestar, tasaDelPlazoEnPpm,
  type ResultadoDeRegla,
  // `[CAH.1.6]` qué fue cada asiento de la cuenta de una persona, puro.
  leerAsientoDelAhorrador,
} from '@megadulces/hr';
import { semanaDeCajaDeAhorro, envioAlFondoDeCajaAhorro, traducirErrorDelLibro, type Contexto } from '@megadulces/finance';
// `[CAH.1.4d]` La lectura del recibo vive en un solo lugar: la usan también los abonos del préstamo.
import { COLUMNAS_DEL_RENGLON, aLectura, ultimoDatoDelRecibo, type Lectura } from './caja-de-ahorro.recibo';
// ⭐ Los tipos del contrato son los MISMOS que lee la pantalla. Si la derivación de `hr` cambia de
// forma, esto no compila: el amarre lo hace el compilador, no una prueba.
import type {
  AsientoRevertibleHttp, BandejaDeSemanasHttp, ConceptoDeAhorro, ResultadoDeReversoHttp,
  ResultadoDeSemanaHttp, ReversoDeSemanaHttp, SemanaDeAhorroHttp, SemanaEnLaBandejaHttp,
  AhorradorEnPadronHttp, AhorradorHttp, MovimientoDeAhorradorHttp, PadronDeAhorradoresHttp,
  SocioHttp, PadronDelFondoHttp, ContrasteHttp, ContrasteDeSemanaHttp, ResultadoDelPadronHttp,
  EstadoDeSocioHttp, PorInscribirHttp, PersonaDeNominaHttp,
  LibroDeCajaDeAhorroHttp, LibroDelAhorradorHttp, MovimientoEnElLibroHttp,
  BandejaDeEnviosHttp, EnvioDeLaSemanaHttp, SalidaCandidataHttp, ResultadoDeEnvioHttp, MotivoDeRechazoDelEnvioHttp,
  ReglasDelPrestamoHttp, ResultadoDeReglaHttp, TasaDelPrestamoHttp, TopeDelPrestamoHttp, MomentoDeLaReglaHttp,
  BaseDeLaTasaHttp, CierreDelCicloHttp,
} from '@megadulces/contracts';
import { leerCierres, leerHistoriaDeReglas, ppmAPct, type TasaLeida, type TopeLeido } from './caja-de-ahorro-prestamo.lecturas';
import { CajaDeAhorroBajaService } from './caja-de-ahorro-baja.service';
import { formarseConElMovimiento, movimientosUsados, usoQueNoEsEnvio } from './caja-de-ahorro-liga.lecturas';
// CUENTA arma las dos cuentas del ahorrador en el libro. Se usa en el ALTA, no al asentar:
// una cuenta del libro es inmutable. Desde `[CAH.1.2b]` asentar ya no llega a abrirla para quien no
// esté inscrito: la semana frena antes de escribir.
import { CUENTA, motivoDelEnvioEnPalabras } from '@megadulces/contracts';

/**
 * Cuánto vive una solicitud de reversa antes de vencer. Es el mismo plazo que el resto del libro
 * (`VIGENCIA_DE_SOLICITUD` en `cashbook.service.ts`). ⚠️ Es un número escrito en el código, y la
 * ley 5 dice que una regla de negocio es un dato con dueño: queda declarado como deuda con nombre
 * —no lo decide caja de ahorro, lo decide el libro— y el día que el libro lo vuelva dato, esto lo
 * lee de ahí.
 */
const VIGENCIA_DE_REVERSA = '72 hours';

/**
 * `[CAH.1.0a-d]` Cuántos días del recibo mira el aviso de «se les descuenta y no están inscritas»:
 * cuatro semanas, de la última con descuento hacia atrás. Lo pidió Edgar el 2026-12-14 para que
 * el aviso cuente a quien hoy trabaja aquí y no a toda la historia del recibo. ⚠️ Es un número
 * escrito en el código (ley 5): no decide dinero ni a quién se le paga, sólo qué tan atrás mira
 * una lista de trabajo; queda declarado y la pantalla dice el periodo que resulta.
 */
const DIAS_DE_LA_VENTANA = 28;

/** Un usuario del libro se identifica por uuid; sin eso no se pide ni se firma nada. */
/** `[CAH.1.1b]` Un envío vivo del libro, con la reversa que espera firma si la hay. */
interface EnvioVivo { entryId: string; movimientoId: string; centavos: bigint; reembolso: bigint; reversaPedida: boolean; motivo: string | null; pedidaPor: string | null }
/** `[CAH.1.1b]` Una semana registrada, con su envío vivo. */
type SemanaConSuEnvio = SemanaParaEnviar & { entryId: string | null; reembolso: bigint; reversaPedida: boolean; motivo: string | null; pedidaPor: string | null };

/**
 * `[CAH.1.4f]` La cuenta de lo que el fondo le debe a la empresa por los préstamos que ella adelantó
 * (`CUENTA.deudaDelFondoDeCajaAhorro`). Se lee por su código: la abre la primera entrega de préstamo.
 */
const CODIGO_DE_LA_DEUDA_DEL_FONDO = 'FONDO_CAJA_AHORRO_DEBE';
/** `[CAH.1.4f]` Un solo envío a la vez consume la deuda del fondo: dos semanas no se descuentan el mismo peso. */
const CANDADO_DE_LA_DEUDA_DEL_FONDO = 'cah:fondo:deuda';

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


/**
 * `[CAH.1.6]` Un renglón de la cuenta de una persona, por la referencia de su asiento (o de la que deshace).
 * ⛔ Antes del cierre todo lo que no era baja se leía como semana: el reparto `cah:cierre:<folio>` salía
 * como «la semana CCA-…». Ahora lo que no tiene forma conocida es `otro`, nunca una semana.
 */
export function aMovimientoDelLibro(r: Record<string, string | null>): MovimientoEnElLibroHttp {
  const a = leerAsientoDelAhorrador(r['ref']);
  const reversa = !!r['deshace_a'];
  return {
    entryId: String(r['id']), seq: String(r['seq']),
    tipo: reversa ? 'reversa' : a.tipo,
    semana: a.semana, concepto: a.concepto as ConceptoDeAhorro | null,
    ...(a.tipo === 'baja' ? { folioDeBaja: a.folio } : {}),
    ...(a.tipo === 'reparto' || a.tipo === 'cierre' ? { folioDeCierre: a.folio } : {}),
    cuenta: String(r['cuenta']).startsWith('AHORRO:') ? 'ahorro' : 'prestamo',
    centavos: String(r['centavos']), acumuladoMinor: String(r['acumulado']),
    registradoEl: String(r['registrado_el']),
    deshechoPor: r['deshecho_por'] ? String(r['deshecho_por']) : null,
    deshaceA: reversa ? String(r['deshace_a']) : null,
    motivo: reversa ? (r['reason'] ? String(r['reason']) : null) : null,
    // El folio del recibo de nómina sólo lo trae una semana; en una baja o un cierre es la referencia del banco.
    recibos: a.tipo === 'semana' && r['folio'] ? String(r['folio']).split(',').filter(Boolean) : [],
  };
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
      `SELECT ${COLUMNAS_DEL_RENGLON},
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
      `SELECT ${COLUMNAS_DEL_RENGLON}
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
  private ultimoDato(trx: Knex.Transaction): Promise<{ ultimaSemanaConDato: string | null; datoRecibidoEl: string | null }> {
    return ultimoDatoDelRecibo(trx);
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

    // `[CAH.1.2b]` ⛔ A quién le descontó el recibo sin ser socio el día del pago. La regla es de
    // `libs/hr` (`sinSerSociosAlPagar`); acá sólo se leen las membresías y se arma la lista.
    const codigos = [...new Set(d.asientos.map((a) => a.employeeCode))];
    const fuera = sinSerSociosAlPagar(d.asientos, await this.membresias(trx, codigos));
    const sinInscribir = fuera.map((code) => {
      const suyos = d.asientos.filter((a) => a.employeeCode === code);
      return {
        employeeCode: code,
        nombre: nombres.get(code) ?? code,
        centavos: suyos.reduce((t, a) => t + a.centavos, 0n).toString(),
        paidOn: suyos[0]?.paidOn ?? semana,
      };
    });

    return {
      semana,
      asientos: d.asientos.map((a) => ({ ...a, centavos: a.centavos.toString(), nombre: nombres.get(a.employeeCode) ?? a.employeeCode })),
      conflictos: d.conflictos,
      copiasDescartadas: d.copiasDescartadas,
      puedeAsentarse: d.puedeAsentarse && sinInscribir.length === 0,
      totales: { ahorro: suma('056'), prestamo: suma('057') },
      renglonesLeidos: renglones.length,
      sinInscribir,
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
      // `[CAH.1.2b]` Las membresías una sola vez para toda la ventana, no una consulta por semana.
      const membresias = await this.membresias(trx, null);
      const semanas: SemanaEnLaBandeja[] = [];
      for (const [semana, g] of porSemana) {
        const d = derivarSemanaDeAhorro(g);
        const suma = (c: string) => d.asientos.filter((a) => a.concepto === c).reduce((t, a) => t + a.centavos, 0n).toString();
        const asentados = d.asientos.filter((a) => yaEran.has(`cah:${a.employeeCode}:${a.semana}:${a.concepto}`)).length;
        const deberia = d.asientos.length;
        const sinInscribir = sinSerSociosAlPagar(d.asientos, membresias).length;
        semanas.push({
          semana,
          personas: new Set(d.asientos.map((a) => a.employeeCode)).size,
          ahorro: suma('056'),
          prestamo: suma('057'),
          conflictos: d.conflictos.length,
          sinInscribir,
          asentados,
          deberia,
          // ⛔ El orden importa: una semana detenida NO se llama «lista» aunque parte ya esté
          // asentada, porque lo que falta no va a poder entrar hasta que alguien la mire.
          estado: d.conflictos.length ? 'detenida'
            : deberia === 0 ? 'lista'
            : asentados === deberia ? 'asentada'
            // `[CAH.1.2b]` Con alguien sin inscribir, registrar la rechaza: decir «lista» sería mentir.
            : sinInscribir > 0 ? 'detenida'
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
      // `[CAH.1.2b]` ⛔⛔ Antes de escribir una sola línea: si el recibo le descontó a alguien que no
      // era socio el día del pago, no entra NADIE de la semana. Registrar abriría su cuenta del libro,
      // que es inmutable, sin que RH lo haya inscrito. El conflicto de importe se dice primero porque
      // pide mirar el recibo; éste pide inscribir.
      if (!vista.conflictos.length && vista.sinInscribir.length) {
        const n = vista.sinInscribir.length;
        throw new UnprocessableEntityException({
          codigo: 'descontados_sin_inscribir',
          mensaje: `El recibo de la semana del ${semana} le descontó caja de ahorro a ${n} ${n === 1 ? 'persona que no estaba inscrita' : 'personas que no estaban inscritas'} el día del pago. No entra ninguna línea hasta que RH ${n === 1 ? 'la inscriba' : 'las inscriba'} en Socios.`,
          sinInscribir: vista.sinInscribir,
        });
      }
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
      const paraElPlan = await this.paraPlan(trx, semana);
      const plan = planDeReverso(paraElPlan.asientos);
      if (plan.estado === 'sin_asentar') {
        throw new UnprocessableEntityException({
          codigo: 'semana_sin_asentar',
          mensaje: `La semana del ${semana} no está registrada en el libro: no hay nada que deshacer.`,
        });
      }
      // `[CAH.1.1b]` ⛔ Con su envío vivo, deshacer la semana dejaría en el libro un envío de dinero
      // que ya no se retuvo: el fondo quedaría debiéndole a la empresa. Primero se deshace el envío.
      if (paraElPlan.conEnvio) {
        throw new UnprocessableEntityException({
          codigo: 'semana_con_envio',
          mensaje: `La semana del ${semana} ya tiene su envío al fondo registrado. Primero deshaz el envío.`,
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
          // `[CAH.2.2]` ⛔ Postgres pone el código en `constraint`, en minúsculas; el MENSAJE dice
          // `CASHBOOK_AUTORIZA_QUIEN_REGISTRA`. Buscarlo sólo en el mensaje, y en minúsculas, no lo
          // hallaba nunca contra la base real: la frase de abajo era código muerto y quien pedía y
          // firmaba recibía otra cosa. Medido contra Postgres el 2026-12-16.
          const pg = e as { constraint?: string; message?: string };
          const msg = (e instanceof Error ? e.message : String(e)).toLowerCase();
          if (pg?.constraint === 'cashbook_autoriza_quien_registra' || msg.includes('cashbook_autoriza_quien_registra')) {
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
  private async paraPlan(trx: Knex.Transaction, semana: string): Promise<{ asientos: AsientoDeLaSemana[]; conEnvio: boolean }> {
    const v = await this.armarReverso(trx, semana);
    const { rows } = await trx.raw(
      `SELECT e.id, coalesce(muertas.n, 0)::int AS n,
              -- [CAH.1.1b] si la semana tiene su envío al fondo vivo: deshacerla por debajo no se deja.
              EXISTS (SELECT 1 FROM cashbook.entries v
                       WHERE v.event_kind = 'envio_fondo_ahorro' AND v.event_ref = ? AND v.reverses_entry_id IS NULL
                         AND NOT EXISTS (SELECT 1 FROM cashbook.entries r WHERE r.reverses_entry_id = v.id)) AS con_envio
         FROM cashbook.entries e
         LEFT JOIN LATERAL (
              SELECT count(*) AS n FROM cashbook.requests q
               WHERE q.event_kind = 'reversa' AND q.payload->>'reverses_entry_id' = e.id::text
                 AND (q.state IN ('rechazada', 'vencida')
                      OR (q.state = 'pendiente' AND q.expires_at <= clock_timestamp()))
         ) muertas ON true
        WHERE e.event_kind = 'caja_ahorro_semana' AND e.event_ref LIKE ?
          AND e.reverses_entry_id IS NULL`,
      [`cah:envio:${semana}`, `cah:%:${semana}:%`],
    );
    const muertos = new Map<string, number>(
      (rows as { id: string; n: number }[]).map((r) => [String(r.id), Number(r.n)] as const),
    );
    const asientos = v.asientos.map((a) => ({
      entryId: a.entryId, empleado: a.empleado, nombre: a.nombre, concepto: a.concepto,
      centavos: a.centavos, yaRevertido: a.yaRevertido, reversaPedida: a.reversaPedida,
      intentosMuertos: muertos.get(a.entryId) ?? 0,
    }));
    return { asientos, conEnvio: (rows as { con_envio?: boolean }[]).some((r) => r.con_envio === true) };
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


  // ───────────────────────────────────────────────────────────────────────────────────────────
  // `[CAH.1.0a-d]` EL PADRÓN DEL FONDO — acá el fondo DICTA, y el recibo pasa a ser testigo
  // ───────────────────────────────────────────────────────────────────────────────────────────
  //
  // ⭐⭐ Todo lo de arriba deriva del recibo. Esto no: son actos de una persona, con su autoridad
  // y su fecha, sobre `hr.savings_members` + `…_quotas` + `…_periods` (`[CAH.0.6]`). Las reglas
  // viven en `libs/hr/.../padron.ts` y son puras; acá sólo se leen filas, se llama a la regla y
  // se escribe lo que la regla dijo. Si una validación aparece escrita de los dos lados, es un
  // defecto: la regla manda.

  /**
   * `[CAH.1.2b]` Las membresías no borradas de esas personas (`null` = todas), vigentes o pasadas.
   * Basta con la fila del socio: si era socio un día lo dicen su alta y su baja, no su cuota.
   */
  private async membresias(trx: Knex.Transaction, codigos: string[] | null): Promise<Socio[]> {
    if (codigos && codigos.length === 0) return [];
    const { rows } = await trx.raw(
      `SELECT employee_code, member_no, to_char(joined_on,'YYYY-MM-DD') AS joined_on,
              to_char(left_on,'YYYY-MM-DD') AS left_on, left_reason, authority
         FROM hr.savings_members
        WHERE deleted_at IS NULL${codigos ? ' AND employee_code = ANY(?)' : ''}`,
      codigos ? [codigos] : [],
    );
    return (rows as Record<string, string | number | null>[]).map((f) => ({
      employeeCode: String(f['employee_code']), memberNo: Number(f['member_no']),
      joinedOn: String(f['joined_on']), leftOn: f['left_on'] ? String(f['left_on']) : null,
      leftReason: f['left_reason'] ? String(f['left_reason']) : null, authority: String(f['authority']),
    }));
  }

  /**
   * Lee de la base las tres piezas de una persona. `null` si no está inscrita.
   *
   * `[CAH.2.1]` Con `bloquear`, la fila del socio queda tomada hasta el fin de la transacción: dos
   * cambios a la vez sobre la misma persona (el doble clic) van uno detrás del otro, y el segundo lee
   * lo que dejó el primero. Sin eso, los dos leían la misma vigencia abierta y el segundo chocaba contra
   * el `EXCLUDE` de la base (un 500, medido el 2026-12-16).
   */
  private async leerSocio(trx: Knex.Transaction, empleado: string, bloquear = false): Promise<{ socio: Socio; cuotas: Cuota[]; tramos: TramoDeEstado[]; id: string } | null> {
    const { rows } = await trx.raw(
      `SELECT id, employee_code, member_no, to_char(joined_on,'YYYY-MM-DD') AS joined_on,
              to_char(left_on,'YYYY-MM-DD') AS left_on, left_reason, authority
         FROM hr.savings_members
        WHERE employee_code = ? AND deleted_at IS NULL
        ORDER BY joined_on DESC LIMIT 1${bloquear ? ' FOR UPDATE' : ''}`, [empleado]);
    if (!rows.length) return null;
    const f = rows[0] as Record<string, string | number | null>;
    const id = String(f['id']);
    const { rows: cq } = await trx.raw(
      `SELECT weekly_amount_minor::text AS minor, to_char(valid_from,'YYYY-MM-DD') AS valid_from,
              to_char(valid_to,'YYYY-MM-DD') AS valid_to, authority
         FROM hr.savings_member_quotas WHERE member_id = ? AND deleted_at IS NULL
        ORDER BY valid_from DESC`, [id]);
    const { rows: tr } = await trx.raw(
      `SELECT status, reason, to_char(valid_from,'YYYY-MM-DD') AS valid_from,
              to_char(valid_to,'YYYY-MM-DD') AS valid_to, authority
         FROM hr.savings_member_periods WHERE member_id = ? AND deleted_at IS NULL
        ORDER BY valid_from DESC`, [id]);
    return {
      id,
      socio: {
        employeeCode: String(f['employee_code']), memberNo: Number(f['member_no']),
        joinedOn: String(f['joined_on']), leftOn: f['left_on'] ? String(f['left_on']) : null,
        leftReason: f['left_reason'] ? String(f['left_reason']) : null, authority: String(f['authority']),
      },
      cuotas: (cq as Record<string, string | null>[]).map((c) => ({
        weeklyAmountMinor: BigInt(String(c['minor'])), validFrom: String(c['valid_from']),
        validTo: c['valid_to'] ? String(c['valid_to']) : null, authority: String(c['authority']),
      })),
      tramos: (tr as Record<string, string | null>[]).map((t) => ({
        status: String(t['status']) as EstadoDeSocio, reason: t['reason'] ? String(t['reason']) : null,
        validFrom: String(t['valid_from']), validTo: t['valid_to'] ? String(t['valid_to']) : null,
        authority: String(t['authority']),
      })),
    };
  }

  /** El nombre de la persona según la nómina. `null` si no aparece ahí. */
  private async nombreDeNomina(trx: Knex.Transaction, empleado: string): Promise<string | null> {
    const { rows } = await trx.raw(
      `SELECT full_name FROM contpaqi_ods.v_nomina_empleado WHERE employee_code = ? LIMIT 1`, [empleado]);
    return rows.length && rows[0].full_name ? String(rows[0].full_name) : null;
  }

  /**
   * Arma lo que ve la pantalla a partir de las tres piezas. `hoy` fija qué vigencia rige.
   * ⛔ `[CAH.1.0e]` Quien se inscribe HOY para entrar el 2 de enero no tiene nada vigente hoy: leer
   * a `hoy` pintaba «Cuota —» en las 95 altas de la semana previa al arranque, como si la cuota no se
   * hubiera guardado. Para quien todavía no entra, rige el día en que entra (y la pantalla dice «desde»).
   * El padrón (`verPadronDelFondo`) hace lo mismo en SQL con `greatest(hoy, joined_on)`.
   */
  private aSocioHttp(p: { socio: Socio; cuotas: Cuota[]; tramos: TramoDeEstado[] }, nombre: string, hoy: string): SocioHttp {
    const rige = p.socio.joinedOn > hoy ? p.socio.joinedOn : hoy;
    const tramo = p.socio.leftOn ? null : estadoVigenteA(rige, p.tramos);
    const cuota = p.socio.leftOn ? null : cuotaVigenteA(rige, p.cuotas);
    return {
      employeeCode: p.socio.employeeCode, nombre, memberNo: p.socio.memberNo,
      joinedOn: p.socio.joinedOn, leftOn: p.socio.leftOn, leftReason: p.socio.leftReason,
      estado: tramo?.status ?? null, motivoDelEstado: tramo?.reason ?? null,
      cuotaMinor: cuota ? cuota.weeklyAmountMinor.toString() : null,
      cuotaDesde: cuota?.validFrom ?? null, autoridad: p.socio.authority,
    };
  }

  /** Lo que la regla rechazó se devuelve como 422 con su motivo, nunca como un 500 sin explicación. */
  private exigir<T>(r: Resultado<T>): T {
    if (r.ok) return r.valor;
    throw new UnprocessableEntityException({ codigo: r.motivo, mensaje: r.razon });
  }

  /** Hoy en `YYYY-MM-DD`, zona de México. Lo que decide qué vigencia rige. */
  private hoy(): string {
    return new Date(Date.now() - 6 * 3600_000).toISOString().slice(0, 10);
  }

  /**
   * `[CAH.1.0a]` **Inscribir.** Las tres filas del alta Y las dos cuentas del libro, en UNA
   * transacción.
   *
   * ⭐⭐ Que la cuenta se abra acá es el punto del item, no un detalle: antes la abría `asentarSemana`
   * como efecto colateral, de quien cayera en el recibo, sin que nadie lo autorizara — y una cuenta
   * del libro es **inmutable**. Abrirla dentro del alta la ata a una decisión con dueño y fecha, y
   * desde `[CAH.1.2b]` asentar frena si alguien del recibo no pasó por aquí.
   */
  async inscribir(datos: { empleado: string; desde: string; cuotaMinor: string; autoridad: string }, tenantId?: string): Promise<ResultadoDelPadronHttp> {
    return this.enTenant(tenantId, async (trx) => {
      // ⭐ Las altas del tenant van de una en una, ANTES de leer nada: así dos altas a la vez no
      //    toman el mismo número, y el doble clic sobre la misma persona ve la primera alta y frena
      //    en «ya es socio» en vez de chocar contra el índice único. El candado se suelta solo al
      //    terminar la transacción.
      await trx.raw(
        `SELECT pg_advisory_xact_lock(hashtext('hr.savings_members.member_no'), hashtext(current_tenant_id()::text))`);
      const empleado = String(datos.empleado ?? '').trim();
      const ya = await this.leerSocio(trx, empleado);
      if (ya && ya.socio.leftOn === null) {
        throw new UnprocessableEntityException({
          codigo: 'ya_es_socio',
          mensaje: `${empleado} ya está inscrito con el número ${ya.socio.memberNo} desde el ${ya.socio.joinedOn}.`,
        });
      }
      // ⛔ No se inscribe a quien la nómina no conoce: la cuota se descuenta del recibo, así que
      //    sin recibo el alta sería una promesa que nadie puede cumplir.
      const { rows: enNomina } = await trx.raw(
        `SELECT full_name, status FROM contpaqi_ods.v_nomina_empleado WHERE employee_code = ? LIMIT 1`, [empleado]);
      const nombre = enNomina[0]?.full_name ? String(enNomina[0].full_name) : null;
      if (!nombre) {
        throw new UnprocessableEntityException({
          codigo: 'no_esta_en_nomina',
          mensaje: `«${empleado}» no aparece en la nómina, y la cuota se descuenta del recibo. Verifica la clave de la persona.`,
        });
      }
      // ⛔ `[CAH.1.0e]` Ni a quien la nómina tiene de baja: ya no le llega recibo del que descontar.
      //    Hasta el 2026-12-23 sólo se miraba que la clave existiera, y de las 1,750 claves de la
      //    nómina 1,520 son bajas. Se rechaza lo que la nómina DICE que no es vigente; un estado
      //    vacío no se toma por baja (medido ese día: las 1,750 filas lo traen, sólo A, B o R).
      const estado = enNomina[0]?.status == null ? '' : String(enNomina[0].status).trim();
      if (estado && !ESTADOS_VIGENTES_DE_NOMINA.includes(estado)) {
        throw new UnprocessableEntityException({
          codigo: 'baja_en_nomina',
          mensaje: `${nombre} está dada de baja en la nómina: ya no tiene recibo del que descontar la cuota.`,
        });
      }

      let minor: bigint;
      try { minor = BigInt(String(datos.cuotaMinor ?? '')); }
      catch { throw new BadRequestException({ codigo: 'cuota_invalida', mensaje: 'La cuota semanal va en centavos, como número entero.' }); }

      // ⭐⭐ El número de ahorrador lo asigna el sistema (Edgar, 2026-12-15): el más alto que haya
      //    existido en el tenant, más uno. Cuenta también a los dados de baja y a los borrados, así
      //    que un número no se reutiliza nunca. Nadie lo teclea: en el libro sólo decía «es socio».
      const { rows: num } = await trx.raw(
        `SELECT coalesce(max(member_no), 0) + 1 AS siguiente
           FROM hr.savings_members WHERE tenant_id = current_tenant_id()`);
      const memberNo = Number(num[0]?.siguiente);

      const alta = this.exigir(inscribir({
        employeeCode: empleado, memberNo, joinedOn: String(datos.desde),
        weeklyAmountMinor: minor, authority: String(datos.autoridad ?? ''),
      }));

      const { rows } = await trx.raw(
        `INSERT INTO hr.savings_members (tenant_id, employee_code, member_no, joined_on, authority, decision_ref)
         VALUES (current_tenant_id(), ?, ?, ?::date, ?, 'CAH.1.0a') RETURNING id`,
        [alta.socio.employeeCode, alta.socio.memberNo, alta.socio.joinedOn, alta.socio.authority]);
      const id = String(rows[0].id);
      await trx.raw(
        `INSERT INTO hr.savings_member_quotas (tenant_id, member_id, weekly_amount_minor, valid_from, authority, decision_ref)
         VALUES (current_tenant_id(), ?, ?, ?::date, ?, 'CAH.1.0a')`,
        [id, alta.cuota.weeklyAmountMinor.toString(), alta.cuota.validFrom, alta.cuota.authority]);
      await trx.raw(
        `INSERT INTO hr.savings_member_periods (tenant_id, member_id, status, valid_from, authority)
         VALUES (current_tenant_id(), ?, 'activo', ?::date, ?)`,
        [id, alta.tramo.validFrom, alta.tramo.authority]);

      // Las dos cuentas del libro, acá y no al asentar. `open_account` es idempotente.
      for (const c of [CUENTA.cajaDeAhorro(empleado, nombre), CUENTA.prestamoDeCajaDeAhorro(empleado, nombre)]) {
        await trx.raw('SELECT cashbook.open_account(?::jsonb)', [JSON.stringify(c)]);
      }

      this.logger.log(`[CAH.1.0a] inscrito ${empleado} (socio ${alta.socio.memberNo}) desde ${alta.socio.joinedOn}, cuota ${alta.cuota.weeklyAmountMinor} centavos, autoriza ${alta.socio.authority}`);
      const leido = await this.leerSocio(trx, empleado);
      return {
        socio: this.aSocioHttp(leido as NonNullable<typeof leido>, nombre, this.hoy()),
        hecho: `Inscrito como socio ${alta.socio.memberNo} desde el ${alta.socio.joinedOn}, y sus dos cuentas del libro quedaron abiertas.`,
      };
    });
  }

  /** `[CAH.1.0b]` **Cambiar la cuota**: cierra la vigente el día antes y abre la nueva. */
  async cambiarCuotaDeSocio(empleado: string, cambio: { desde: string; cuotaMinor: string; autoridad: string }, tenantId?: string): Promise<ResultadoDelPadronHttp> {
    return this.enTenant(tenantId, async (trx) => {
      const p = await this.socioOFalla(trx, empleado);
      let minor: bigint;
      try { minor = BigInt(String(cambio.cuotaMinor ?? '')); }
      catch { throw new BadRequestException({ codigo: 'cuota_invalida', mensaje: 'La cuota semanal va en centavos, como número entero.' }); }

      const r = this.exigir(cambiarCuota(p.socio, p.cuotas, {
        desde: String(cambio.desde), weeklyAmountMinor: minor, authority: String(cambio.autoridad ?? ''),
      }));
      await trx.raw(
        `UPDATE hr.savings_member_quotas SET valid_to = ?::date, updated_at = now()
          WHERE member_id = ? AND valid_to IS NULL AND deleted_at IS NULL`,
        [r.cierre.validTo, p.id]);
      await trx.raw(
        `INSERT INTO hr.savings_member_quotas (tenant_id, member_id, weekly_amount_minor, valid_from, authority, decision_ref)
         VALUES (current_tenant_id(), ?, ?, ?::date, ?, 'CAH.1.0b')`,
        [p.id, r.alta.weeklyAmountMinor.toString(), r.alta.validFrom, r.alta.authority]);

      this.logger.log(`[CAH.1.0b] ${empleado}: cuota a ${r.alta.weeklyAmountMinor} centavos desde ${r.alta.validFrom}, autoriza ${r.alta.authority}`);
      return this.respuesta(trx, empleado, `La cuota cambia desde el ${r.alta.validFrom}. La anterior cerró el ${r.cierre.validTo}.`);
    });
  }

  /** `[CAH.1.0c]` **Suspender o reanudar.** Es el mismo acto con dos destinos. */
  async cambiarEstadoDeSocio(empleado: string, cambio: { desde: string; estado: EstadoDeSocio; motivo?: string; autoridad: string }, tenantId?: string): Promise<ResultadoDelPadronHttp> {
    return this.enTenant(tenantId, async (trx) => {
      const p = await this.socioOFalla(trx, empleado);
      const r = this.exigir(cambiarEstado(p.socio, p.tramos, {
        desde: String(cambio.desde), status: cambio.estado,
        reason: cambio.motivo ?? null, authority: String(cambio.autoridad ?? ''),
      }));
      await trx.raw(
        `UPDATE hr.savings_member_periods SET valid_to = ?::date, updated_at = now()
          WHERE member_id = ? AND valid_to IS NULL AND deleted_at IS NULL`,
        [r.cierre.validTo, p.id]);
      await trx.raw(
        `INSERT INTO hr.savings_member_periods (tenant_id, member_id, status, reason, valid_from, authority)
         VALUES (current_tenant_id(), ?, ?, ?, ?::date, ?)`,
        [p.id, r.alta.status, r.alta.reason, r.alta.validFrom, r.alta.authority]);

      this.logger.log(`[CAH.1.0c] ${empleado}: ${r.alta.status} desde ${r.alta.validFrom}${r.alta.reason ? ` (${r.alta.reason})` : ''}, autoriza ${r.alta.authority}`);
      const dicho = r.alta.status === 'suspendido'
        ? `Suspendido desde el ${r.alta.validFrom}: el fondo deja de esperarle descuento.`
        : `Activo otra vez desde el ${r.alta.validFrom}.`;
      return this.respuesta(trx, empleado, dicho);
    });
  }

  /**
   * `[CAH.1.0c]` **Dar de baja.** Cierra la membresía y sus vigencias abiertas.
   *
   * Después de la baja el fondo deja de esperarle descuento a esa persona, y el recibo que le siga
   * descontando sale marcado. `[CAH.1.1c]` Y abre su liquidación, por entregar en Tesorería; el
   * dinero lo entrega `CajaDeAhorroBajaService.entregar`, no esto.
   */
  async darDeBajaSocio(
    empleado: string, baja: { el: string; motivo: string }, tenantId?: string, usuario?: { id?: string },
  ): Promise<ResultadoDelPadronHttp> {
    return this.enTenant(tenantId, async (trx) => {
      const p = await this.socioOFalla(trx, empleado);
      const r = this.exigir(darDeBaja(p.socio, p.cuotas, p.tramos, { el: String(baja.el), reason: String(baja.motivo ?? '') }));
      await trx.raw(
        `UPDATE hr.savings_members SET left_on = ?::date, left_reason = ?, updated_at = now() WHERE id = ?`,
        [r.socio.leftOn, r.socio.leftReason, p.id]);
      await trx.raw(
        `UPDATE hr.savings_member_periods SET valid_to = ?::date, updated_at = now()
          WHERE member_id = ? AND valid_to IS NULL AND deleted_at IS NULL`,
        [r.cierreDelTramo.validTo, p.id]);
      if (r.cierreDeLaCuota) {
        await trx.raw(
          `UPDATE hr.savings_member_quotas SET valid_to = ?::date, updated_at = now()
            WHERE member_id = ? AND valid_to IS NULL AND deleted_at IS NULL`,
          [r.cierreDeLaCuota.validTo, p.id]);
      }
      // `[CAH.1.1c]` Su liquidación queda por entregar en Tesorería, en la misma transacción.
      const nombre = (await this.nombreDeNomina(trx, empleado)) ?? empleado;
      const quien = usuario?.id && /^[0-9a-f-]{36}$/i.test(usuario.id) ? usuario.id : null;
      const folio = await CajaDeAhorroBajaService.abrir(trx, { memberId: p.id, empleado, nombre, leftOn: r.socio.leftOn, quien });
      this.logger.log(`[CAH.1.0c] ${empleado}: baja el ${r.socio.leftOn} — ${r.socio.leftReason}; liquidación ${folio}`);
      return this.respuesta(trx, empleado,
        `Dado de baja el ${r.socio.leftOn}. Su ahorro queda por entregar en Tesorería con el folio ${folio}: `
        + 'primero se cobra de él su préstamo, si debe uno, y el resto se le transfiere.');
    });
  }

  /** `[CAH.1.0a-d]` El padrón del FONDO, que no es el padrón derivado del recibo. */
  async verPadronDelFondo(tenantId?: string): Promise<PadronDelFondoHttp> {
    return this.enTenant(tenantId, async (trx) => {
      const hoy = this.hoy();
      const { rows } = await trx.raw(
        `SELECT m.employee_code, m.member_no,
                to_char(m.joined_on,'YYYY-MM-DD') AS joined_on,
                to_char(m.left_on,'YYYY-MM-DD') AS left_on, m.left_reason, m.authority,
                coalesce(e.full_name, m.employee_code) AS nombre,
                q.weekly_amount_minor::text AS cuota, to_char(q.valid_from,'YYYY-MM-DD') AS cuota_desde,
                p.status, p.reason
           FROM hr.savings_members m
           LEFT JOIN contpaqi_ods.v_nomina_empleado e ON e.employee_code = m.employee_code
           LEFT JOIN hr.savings_member_quotas q
                  ON q.member_id = m.id AND q.deleted_at IS NULL
                 AND daterange(q.valid_from, coalesce(q.valid_to, 'infinity'::date), '[]') @> greatest(?::date, m.joined_on)
           LEFT JOIN hr.savings_member_periods p
                  ON p.member_id = m.id AND p.deleted_at IS NULL
                 AND daterange(p.valid_from, coalesce(p.valid_to, 'infinity'::date), '[]') @> greatest(?::date, m.joined_on)
          WHERE m.deleted_at IS NULL
          ORDER BY m.member_no`, [hoy, hoy]);

      const socios: SocioHttp[] = (rows as Record<string, string | number | null>[]).map((f) => ({
        employeeCode: String(f['employee_code']), nombre: String(f['nombre']),
        memberNo: Number(f['member_no']), joinedOn: String(f['joined_on']),
        leftOn: f['left_on'] ? String(f['left_on']) : null,
        leftReason: f['left_reason'] ? String(f['left_reason']) : null,
        estado: f['left_on'] ? null : (f['status'] ? String(f['status']) as EstadoDeSocioHttp : null),
        motivoDelEstado: f['reason'] ? String(f['reason']) : null,
        cuotaMinor: f['left_on'] || !f['cuota'] ? null : String(f['cuota']),
        cuotaDesde: f['left_on'] || !f['cuota_desde'] ? null : String(f['cuota_desde']),
        autoridad: String(f['authority']),
      }));

      // ⭐⭐ El hueco, como lista de trabajo: a quién le descontó el recibo en las últimas cuatro
      // semanas sin estar inscrito. La ventana se ancla en la última semana CON descuento, no en hoy:
      // el recibo llega días después y anclarla en hoy dejaría fuera la semana recién pagada.
      // ⛔ Hasta el 2026-12-14 se contaba toda la historia del recibo, con quien ya no trabaja aquí.
      const { rows: ven } = await trx.raw(
        `SELECT to_char(min(d.period_from)::date,'YYYY-MM-DD') AS desde, to_char(u.hasta,'YYYY-MM-DD') AS hasta
           FROM (SELECT max(period_to)::date AS hasta FROM contpaqi_ods.v_nomina_detalle_concepto
                  WHERE ${SQL_REPO_VIGENTE} AND concept_code = ? AND amount > 0) u
           JOIN contpaqi_ods.v_nomina_detalle_concepto d
             ON d.${SQL_REPO_VIGENTE} AND d.concept_code = ? AND d.amount > 0
            AND d.period_to::date BETWEEN u.hasta - ${DIAS_DE_LA_VENTANA - 1} AND u.hasta
          GROUP BY u.hasta`,
        [REPO_NOMINA_VIGENTE, CONCEPTO_AHORRO, REPO_NOMINA_VIGENTE, CONCEPTO_AHORRO]);
      const ventana = ven[0] ? { desde: String(ven[0].desde), hasta: String(ven[0].hasta) } : null;

      let porInscribir: PorInscribirHttp[] = [];
      if (ventana) {
        // Su ÚLTIMO descuento de la ventana es la cuota que se le propone: el recibo ya la cobra.
        const { rows: fuera } = await trx.raw(
          `WITH ultimo AS (
             SELECT DISTINCT ON (d.employee_code) d.employee_code, d.period_to::date AS semana, d.amount
               FROM contpaqi_ods.v_nomina_detalle_concepto d
              WHERE d.${SQL_REPO_VIGENTE} AND d.concept_code = ? AND d.amount > 0
                AND d.period_to::date BETWEEN ?::date - ${DIAS_DE_LA_VENTANA - 1} AND ?::date
              ORDER BY d.employee_code, d.period_to DESC, d.paid_on DESC, d.payroll_doc)
           SELECT x.employee_code, coalesce(e.full_name, x.employee_code) AS nombre,
                  to_char(x.semana,'YYYY-MM-DD') AS semana,
                  CASE WHEN x.amount = trunc(x.amount, 2) THEN round(x.amount * 100)::bigint::text END AS ultimo_minor
             FROM ultimo x
             LEFT JOIN contpaqi_ods.v_nomina_empleado e ON e.employee_code = x.employee_code
            WHERE NOT EXISTS (SELECT 1 FROM hr.savings_members m
                               WHERE m.employee_code = x.employee_code AND m.deleted_at IS NULL AND m.left_on IS NULL)
            ORDER BY nombre, x.employee_code`,
          [REPO_NOMINA_VIGENTE, CONCEPTO_AHORRO, ventana.hasta, ventana.hasta]);
        porInscribir = (fuera as Record<string, string | null>[]).map((f) => ({
          employeeCode: String(f['employee_code']), nombre: String(f['nombre']),
          ultimaSemana: String(f['semana']),
          ultimoDescuentoMinor: f['ultimo_minor'] ? String(f['ultimo_minor']) : null,
        }));
      }

      // ⭐ `[CAH.1.0e]` La lista de la que se escoge al inscribir: quien trabaja hoy aquí y no es
      //    socio. Inscribirse parte de la nómina, no del recibo (Edgar, 2026-12-23): quien entra al
      //    ciclo nuevo todavía no tiene descuento. ~230 personas en prod, una fila por clave.
      const { rows: vigentes } = await trx.raw(
        `SELECT e.employee_code, e.full_name
           FROM contpaqi_ods.v_nomina_empleado e
          WHERE e.status = ANY(?::text[]) AND e.full_name IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM hr.savings_members m
                             WHERE m.employee_code = e.employee_code AND m.deleted_at IS NULL AND m.left_on IS NULL)
          ORDER BY e.full_name, e.employee_code`,
        [[...ESTADOS_VIGENTES_DE_NOMINA]]);
      const nominaSinInscribir: PersonaDeNominaHttp[] = (vigentes as Record<string, string>[]).map((f) => ({
        employeeCode: String(f['employee_code']), nombre: String(f['full_name']),
      }));

      return {
        socios,
        activos: socios.filter((s) => !s.leftOn).length,
        suspendidos: socios.filter((s) => !s.leftOn && s.estado === 'suspendido').length,
        dadosDeBaja: socios.filter((s) => s.leftOn).length,
        descuentanSinSerSocios: porInscribir.length,
        ventana,
        porInscribir,
        nominaSinInscribir,
      };
    });
  }

  /**
   * `[CAH.1.0d]` ⭐⭐ **El recibo como TESTIGO.** Contrasta una semana del recibo contra lo que el
   * fondo dictó, y devuelve sólo lo que es trabajo: las marcas. Lo que cuadra se cuenta, no se lista.
   */
  async contrastarSemana(fecha: string, tenantId?: string): Promise<ContrasteDeSemanaHttp> {
    const semana = this.sabado(fecha);
    return this.enTenant(tenantId, async (trx) => {
      // Lo que el recibo descontó esa semana, por persona. `[CAH.2.1]` La semana es la del recibo
      // (`period_from` en [sábado, sábado + 7)), la MISMA ventana con la que se registra. ⛔ Antes se
      // buscaba `paid_on = sábado`, y en prod el recibo se paga en VIERNES (todos los renglones de
      // 2026): el contraste no encontraba ninguno y marcaba a todo socio activo «sin descuento».
      const { rows: rec } = await trx.raw(
        `SELECT d.employee_code, coalesce(e.full_name, d.employee_code) AS nombre,
                round(sum(d.amount) * 100)::bigint::text AS centavos
           FROM contpaqi_ods.v_nomina_detalle_concepto d
           LEFT JOIN contpaqi_ods.v_nomina_empleado e ON e.employee_code = d.employee_code
          WHERE d.${SQL_REPO_VIGENTE} AND d.concept_code = ?
            AND d.period_from >= ?::date AND d.period_from < ?::date + 7
            AND d.amount IS NOT NULL AND d.amount = trunc(d.amount, 2)
          GROUP BY d.employee_code, e.full_name`,
        [REPO_NOMINA_VIGENTE, CONCEPTO_AHORRO, semana, semana]);
      const descontado = new Map<string, bigint>();
      const nombres = new Map<string, string>();
      for (const f of rec as Record<string, string>[]) {
        descontado.set(String(f['employee_code']), BigInt(String(f['centavos'])));
        nombres.set(String(f['employee_code']), String(f['nombre']));
      }

      // Y lo que el fondo dictó: todos los socios, estuvieran o no en el recibo.
      const { rows: soc } = await trx.raw(
        `SELECT m.id, m.employee_code, m.member_no,
                to_char(m.joined_on,'YYYY-MM-DD') AS joined_on,
                to_char(m.left_on,'YYYY-MM-DD') AS left_on, m.left_reason, m.authority,
                coalesce(e.full_name, m.employee_code) AS nombre
           FROM hr.savings_members m
           LEFT JOIN contpaqi_ods.v_nomina_empleado e ON e.employee_code = m.employee_code
          WHERE m.deleted_at IS NULL`);

      const marcas: ContrasteHttp[] = [];
      let cuadran = 0;
      const vistos = new Set<string>();

      for (const f of soc as Record<string, string | number | null>[]) {
        const code = String(f['employee_code']);
        vistos.add(code);
        const p = await this.leerSocio(trx, code);
        if (!p) continue;
        const c = contrastarRecibo({
          employeeCode: code, semana,
          descontado: descontado.get(code) ?? null,
          socio: p.socio, cuotas: p.cuotas, tramos: p.tramos,
        });
        if (!esMarcaQuePideAtencion(c.marca)) { cuadran += 1; continue; }
        marcas.push(this.aContrasteHttp(c, nombres.get(code) ?? String(f['nombre'])));
      }

      // ⭐⭐ Y los que el recibo descontó sin estar inscritos: la marca que el frente no tenía.
      for (const [code, cent] of descontado) {
        if (vistos.has(code)) continue;
        const c = contrastarRecibo({ employeeCode: code, semana, descontado: cent, socio: null, cuotas: [], tramos: [] });
        marcas.push(this.aContrasteHttp(c, nombres.get(code) ?? code));
      }

      marcas.sort((a, b) => (a.nombre < b.nombre ? -1 : a.nombre > b.nombre ? 1 : 0));
      return { semana, marcas, cuadran, personas: cuadran + marcas.length };
    });
  }

  private aContrasteHttp(c: ContrasteDelRecibo, nombre: string): ContrasteHttp {
    return {
      employeeCode: c.employeeCode, nombre, semana: c.semana, marca: c.marca,
      dictado: c.dictado === null ? null : c.dictado.toString(),
      descontado: c.descontado === null ? null : c.descontado.toString(),
      explicacion: c.explicacion,
    };
  }

  // ── `[CAH.2.4]` Cuánto lleva cada socio en el LIBRO, y de dónde sale cada peso ─────────────────

  /**
   * `[CAH.2.4]` **El libro de la caja de ahorro**: cada persona con cuentas, el fondo y los tres
   * controles de la ley 4. Sólo lee. Las cifras salen del LIBRO (las cuentas y sus asientos); el
   * recibo entra sólo como testigo, en las semanas que el libro ya tiene.
   *
   * ⛔ No es el padrón del recibo (`verPadron`, que suma lo DESCONTADO desde 2017): esto es lo
   * REGISTRADO en la Suite, y empieza en cero.
   */
  async verLibro(tenantId?: string): Promise<LibroDeCajaDeAhorroHttp> {
    return this.enTenant(tenantId, async (trx) => {
      // Las cuentas: las abre la inscripción, así que una persona puede estar aquí en cero.
      const { rows: cuentas } = await trx.raw(
        `SELECT a.code, a.holder_ref, a.name, coalesce(b.balance_minor, 0)::text AS saldo
           FROM cashbook.accounts a
           LEFT JOIN cashbook.account_balances b ON b.account_id = a.id
          WHERE (a.holder_kind = 'empleado' AND (a.code LIKE 'AHORRO:%' OR a.code LIKE 'PRESTAMO\\_AHORRO:%'))
             OR a.code = 'FONDO_CAJA_AHORRO'`);

      // Los asientos VIVOS (una semana que no se deshizo), con lo que el recibo descontó en esa misma
      // semana y concepto. La ventana es la de `renglones`: `period_from` en [sábado, sábado + 7).
      const { rows: vivos } = await trx.raw(
        `WITH vivos AS (
           SELECT split_part(e.event_ref, ':', 2) AS empleado,
                  split_part(e.event_ref, ':', 3)::date AS semana,
                  split_part(e.event_ref, ':', 4) AS concepto,
                  (SELECT sum(l.amount_minor) FROM cashbook.entry_lines l WHERE l.entry_id = e.id AND l.amount_minor > 0) AS centavos
             FROM cashbook.entries e
            WHERE e.event_kind = 'caja_ahorro_semana' AND e.reverses_entry_id IS NULL
              AND NOT EXISTS (SELECT 1 FROM cashbook.entries r WHERE r.reverses_entry_id = e.id)
         ), rec AS (
           SELECT v.empleado, v.semana, v.concepto, round(sum(d.amount) * 100)::bigint AS centavos
             FROM (SELECT DISTINCT empleado, semana, concepto FROM vivos) v
             JOIN contpaqi_ods.v_nomina_detalle_concepto d
               ON d.employee_code = v.empleado AND d.concept_code = v.concepto
              AND d.period_from >= v.semana AND d.period_from < v.semana + 7
            WHERE d.${SQL_REPO_VIGENTE} AND d.amount IS NOT NULL AND d.amount = trunc(d.amount, 2)
            GROUP BY v.empleado, v.semana, v.concepto
         )
         SELECT v.empleado,
                coalesce(sum(v.centavos) FILTER (WHERE v.concepto = ?), 0)::text AS ahorro,
                coalesce(sum(v.centavos) FILTER (WHERE v.concepto = ?), 0)::text AS prestamo,
                coalesce(sum(rec.centavos), 0)::text AS en_recibo,
                count(*)::int AS asientos,
                count(DISTINCT v.semana)::int AS semanas,
                to_char(max(v.semana), 'YYYY-MM-DD') AS ultima
           FROM vivos v LEFT JOIN rec USING (empleado, semana, concepto)
          GROUP BY v.empleado`,
        [REPO_NOMINA_VIGENTE, CONCEPTO_AHORRO, CONCEPTO_PRESTAMO]);

      // Lo que movió el fondo y NO es una semana ni la reversa de una: si hay algo, la suma cero ya
      // no tiene por qué cuadrar, y se declara que no aplica.
      const { rows: ajenos } = await trx.raw(
        `SELECT count(*)::int AS n
           FROM cashbook.entry_lines l
           JOIN cashbook.accounts a ON a.id = l.account_id AND a.code = 'FONDO_CAJA_AHORRO'
           JOIN cashbook.entries e ON e.id = l.entry_id
           LEFT JOIN cashbook.entries o ON o.id = e.reverses_entry_id
          WHERE NOT (e.event_kind IN ('caja_ahorro_semana', 'envio_fondo_ahorro', 'retiro_caja_ahorro', 'cierre_caja_ahorro', 'entrega_cierre_ahorro', 'regreso_fondo_ahorro') AND e.reverses_entry_id IS NULL)
            AND NOT (e.reverses_entry_id IS NOT NULL AND o.event_kind IN ('caja_ahorro_semana', 'envio_fondo_ahorro', 'retiro_caja_ahorro', 'cierre_caja_ahorro', 'entrega_cierre_ahorro', 'regreso_fondo_ahorro'))`);

      // `[CAH.1.1c]` Lo que las liquidaciones de baja movieron en cada persona y en el fondo, netas de reversas;
      // `[CAH.1.5]` y lo que movió el cierre del ciclo (reparto y entregas), por separado.
      const { rows: bajas } = await trx.raw(
        `SELECT coalesce(o.event_kind, e.event_kind) = 'retiro_caja_ahorro' AS es_baja,
                a.code, a.holder_ref, coalesce(sum(l.amount_minor), 0)::text AS centavos
           FROM cashbook.entry_lines l
           JOIN cashbook.accounts a ON a.id = l.account_id
           JOIN cashbook.entries e ON e.id = l.entry_id
           LEFT JOIN cashbook.entries o ON o.id = e.reverses_entry_id
          WHERE coalesce(o.event_kind, e.event_kind) IN ('retiro_caja_ahorro', 'cierre_caja_ahorro', 'entrega_cierre_ahorro')
            AND (a.code LIKE 'AHORRO:%' OR a.code LIKE 'PRESTAMO\\_AHORRO:%' OR a.code = 'FONDO_CAJA_AHORRO')
          GROUP BY coalesce(o.event_kind, e.event_kind) = 'retiro_caja_ahorro', a.code, a.holder_ref`);
      let pagadoEnBajas = 0n;
      let movidoEnCierre = 0n;
      const bajaPor = new Map<string, { ahorro: bigint; prestamo: bigint }>();
      const cierrePor = new Map<string, { ahorro: bigint; prestamo: bigint }>();
      for (const b of bajas as { es_baja: boolean; code: string; holder_ref: string | null; centavos: string }[]) {
        const n = BigInt(b.centavos);
        if (b.code === 'FONDO_CAJA_AHORRO') {
          if (b.es_baja) pagadoEnBajas += n; else movidoEnCierre += n;
          continue;
        }
        // `[CAH.1.5]` Lo del cierre (reparto, entrega y lo cobrado) va aparte de lo de la baja.
        const mapa = b.es_baja ? bajaPor : cierrePor;
        const x = mapa.get(String(b.holder_ref)) ?? { ahorro: 0n, prestamo: 0n };
        if (b.code.startsWith('AHORRO:')) x.ahorro += n; else x.prestamo += n;
        mapa.set(String(b.holder_ref), x);
      }
      // `[CAH.1.5]` Lo que el fondo regresó a la empresa y todavía no sale a los socios.
      const { rows: [reg] } = await trx.raw(
        `SELECT coalesce(sum(b.balance_minor), 0)::text AS saldo
           FROM cashbook.accounts a LEFT JOIN cashbook.account_balances b ON b.account_id = a.id
          WHERE a.code = 'FONDO_CAJA_AHORRO_REGRESO' AND a.tenant_id = current_setting('app.tenant_id', true)::uuid`);
      const regresoDelFondo = BigInt(String(reg?.saldo ?? '0'));

      // `[CAH.1.1b]` Lo que los envíos sacaron hacia el fondo, neto de sus reversas: lo que el fondo
      // recibió en sus líneas de envío. Un envío deshecho suma cero.
      const { rows: env } = await trx.raw(
        `SELECT coalesce(sum(l.amount_minor), 0)::text AS enviado, count(*) FILTER (WHERE e.reverses_entry_id IS NULL)::int AS n
           FROM cashbook.entry_lines l
           JOIN cashbook.accounts a ON a.id = l.account_id AND a.code = 'FONDO_CAJA_AHORRO'
           JOIN cashbook.entries e ON e.id = l.entry_id
           LEFT JOIN cashbook.entries o ON o.id = e.reverses_entry_id
          WHERE e.event_kind = 'envio_fondo_ahorro' OR o.event_kind = 'envio_fondo_ahorro'`);
      const enviado = BigInt(String(env[0]?.enviado ?? '0'));
      // `[CAH.1.4f]` De lo enviado, lo que se descontó de la deuda del fondo, neto de reversas; y la deuda de hoy.
      const { rows: reem } = await trx.raw(
        `SELECT coalesce(-sum(l.amount_minor), 0)::text AS reembolsado
           FROM cashbook.entry_lines l
           JOIN cashbook.accounts a ON a.id = l.account_id AND a.code = ?
           JOIN cashbook.entries e ON e.id = l.entry_id
           LEFT JOIN cashbook.entries o ON o.id = e.reverses_entry_id
          WHERE e.event_kind = 'envio_fondo_ahorro' OR o.event_kind = 'envio_fondo_ahorro'`, [CODIGO_DE_LA_DEUDA_DEL_FONDO]);
      const reembolsado = BigInt(String(reem[0]?.reembolsado ?? '0'));
      const deudaDelFondo = await this.deudaDelFondo(trx);

      const porPersona = new Map<string, { nombre: string; ahorro: bigint; prestamo: bigint }>();
      let fondo = 0n;
      for (const c of cuentas as { code: string; holder_ref: string; name: string; saldo: string }[]) {
        if (c.code === 'FONDO_CAJA_AHORRO') { fondo = BigInt(c.saldo); continue; }
        const p = porPersona.get(c.holder_ref) ?? { nombre: c.holder_ref, ahorro: 0n, prestamo: 0n };
        if (c.code.startsWith('AHORRO:')) {
          p.ahorro = BigInt(c.saldo);
          p.nombre = c.name.replace(/^Caja de ahorro · /, '') || c.holder_ref;
        } else {
          p.prestamo = BigInt(c.saldo);
        }
        porPersona.set(c.holder_ref, p);
      }
      const vivosPor = new Map((vivos as Record<string, string | number | null>[]).map((v) => [String(v['empleado']), v]));
      // Quien tenga asientos sin cuenta no debería existir; si existe, entra igual y el control lo marca.
      for (const e of vivosPor.keys()) if (!porPersona.has(e)) porPersona.set(e, { nombre: e, ahorro: 0n, prestamo: 0n });

      const personas: PersonaDelLibro[] = [...porPersona.entries()].map(([code, p]) => {
        const v = vivosPor.get(code);
        return {
          employeeCode: code, nombre: p.nombre,
          ahorroEnCuenta: p.ahorro, prestamoEnCuenta: p.prestamo,
          ahorroEnAsientos: BigInt(String(v?.['ahorro'] ?? '0')), prestamoEnAsientos: BigInt(String(v?.['prestamo'] ?? '0')),
          enRecibo: BigInt(String(v?.['en_recibo'] ?? '0')),
          semanas: Number(v?.['semanas'] ?? 0), ultimaSemana: (v?.['ultima'] as string | null) ?? null,
          ahorroEnBaja: bajaPor.get(code)?.ahorro ?? 0n, prestamoEnBaja: bajaPor.get(code)?.prestamo ?? 0n,
          ahorroEnCierre: cierrePor.get(code)?.ahorro ?? 0n, prestamoEnCierre: cierrePor.get(code)?.prestamo ?? 0n,
        };
      });
      const c = cuadrarLibro(personas, fondo, Number(ajenos[0]?.n ?? 0), enviado, pagadoEnBajas, movidoEnCierre, regresoDelFondo);

      // Quien más lleva registrado, primero; empate por nombre.
      const orden = [...c.personas].sort((a, b) => {
        const x = a.ahorroEnCuenta + a.prestamoEnCuenta, y = b.ahorroEnCuenta + b.prestamoEnCuenta;
        return x < y ? 1 : x > y ? -1 : a.nombre.localeCompare(b.nombre, 'es');
      });
      let asientosVivos = 0;
      let ultima: string | null = null;
      for (const v of vivosPor.values()) {
        asientosVivos += Number(v['asientos'] ?? 0);
        const u = (v['ultima'] as string | null) ?? null;
        if (u && (ultima === null || u > ultima)) ultima = u;
      }
      const { rows: sem } = await trx.raw(
        `SELECT count(DISTINCT split_part(e.event_ref, ':', 3))::int AS n FROM cashbook.entries e
          WHERE e.event_kind = 'caja_ahorro_semana' AND e.reverses_entry_id IS NULL
            AND NOT EXISTS (SELECT 1 FROM cashbook.entries r WHERE r.reverses_entry_id = e.id)`);

      const control = (k: { cuadra: boolean | null; diferencia: bigint; explicacion: string }) =>
        ({ cuadra: k.cuadra, diferenciaMinor: k.diferencia.toString(), explicacion: k.explicacion });
      return {
        personas: orden.map((p) => ({
          employeeCode: p.employeeCode, nombre: p.nombre,
          ahorradoMinor: p.ahorroEnCuenta.toString(), abonadoAlPrestamoMinor: p.prestamoEnCuenta.toString(),
          semanas: p.semanas, ultimaSemana: p.ultimaSemana,
          enReciboMinor: p.enRecibo.toString(), cuadraConRecibo: p.cuadraConRecibo,
          diferenciaConReciboMinor: p.diferenciaConRecibo.toString(), cuadraConAsientos: p.cuadraConAsientos,
        })),
        ahorradoMinor: c.ahorrado.toString(),
        abonadoAlPrestamoMinor: c.abonadoAlPrestamo.toString(),
        retenidoNoEnviadoMinor: c.retenidoNoEnviado.toString(),
        asientosVivos,
        semanasRegistradas: Number(sem[0]?.n ?? 0),
        ultimaSemana: ultima,
        controles: {
          cuentasContraAsientos: control(c.controles.cuentasContraAsientos),
          sumaCero: control(c.controles.sumaCero),
          reciboContraLibro: control(c.controles.reciboContraLibro),
        },
        envioAlBancoRegistrado: enviado > 0n,
        enviadoAlFondoMinor: enviado.toString(),
        reembolsadoMinor: reembolsado.toString(),
        deudaDelFondoMinor: deudaDelFondo.toString(),
        pagadoEnBajasMinor: pagadoEnBajas.toString(),
        adeudoDePrestamoMedido: false as const,
      };
    });
  }

  /**
   * `[CAH.2.4]` **Los movimientos de una persona en el libro**, del más viejo al más nuevo, con cómo
   * quedó su cuenta después de cada uno y el recibo del que salió (ley 12: toda cifra se recorre
   * hasta su documento). Una semana deshecha aparece con quién la deshizo, y su reversa con el motivo.
   */
  async verLibroDelAhorrador(empleado: string, tenantId?: string): Promise<LibroDelAhorradorHttp> {
    const code = String(empleado ?? '').trim();
    if (!code) throw new BadRequestException({ codigo: 'empleado_vacio', mensaje: 'Falta el número de empleado.' });
    return this.enTenant(tenantId, (trx) => this.libroDelAhorradorEn(trx, code));
  }

  /** `[CAH.1.6]` El libro de una persona dentro de una transacción ya abierta: el estado de cuenta lo lee junto con sus préstamos. */
  async libroDelAhorradorEn(trx: Knex.Transaction, code: string): Promise<LibroDelAhorradorHttp> {
    {
      const { rows: cuentas } = await trx.raw(
        `SELECT a.code, a.name, coalesce(b.balance_minor, 0)::text AS saldo
           FROM cashbook.accounts a LEFT JOIN cashbook.account_balances b ON b.account_id = a.id
          WHERE a.holder_kind = 'empleado' AND a.holder_ref = ?
            AND (a.code LIKE 'AHORRO:%' OR a.code LIKE 'PRESTAMO\\_AHORRO:%')`, [code]);
      const { rows } = await trx.raw(
        `SELECT e.id, e.seq::text AS seq, to_char(e.business_date, 'YYYY-MM-DD') AS registrado_el,
                e.reverses_entry_id AS deshace_a, e.reason,
                coalesce(o.event_ref, e.event_ref) AS ref,
                coalesce(e.meta->>'folio', o.meta->>'folio') AS folio,
                a.code AS cuenta, l.amount_minor::text AS centavos,
                sum(l.amount_minor) OVER (PARTITION BY a.id ORDER BY e.seq, l.line_no)::text AS acumulado,
                (SELECT r.id FROM cashbook.entries r WHERE r.reverses_entry_id = e.id ORDER BY r.seq LIMIT 1) AS deshecho_por
           FROM cashbook.accounts a
           JOIN cashbook.entry_lines l ON l.account_id = a.id
           JOIN cashbook.entries e ON e.id = l.entry_id
           LEFT JOIN cashbook.entries o ON o.id = e.reverses_entry_id
          WHERE a.holder_kind = 'empleado' AND a.holder_ref = ?
            AND (a.code LIKE 'AHORRO:%' OR a.code LIKE 'PRESTAMO\\_AHORRO:%')
          ORDER BY e.seq, l.line_no`, [code]);

      const movimientos: MovimientoEnElLibroHttp[] = (rows as Record<string, string | null>[]).map(aMovimientoDelLibro);

      let ahorro = 0n, prestamo = 0n, nombre = code;
      for (const c of cuentas as { code: string; name: string; saldo: string }[]) {
        if (c.code.startsWith('AHORRO:')) { ahorro = BigInt(c.saldo); nombre = c.name.replace(/^Caja de ahorro · /, '') || code; }
        else prestamo = BigInt(c.saldo);
      }
      return {
        employeeCode: code, nombre, tieneCuentas: cuentas.length > 0,
        ahorradoMinor: ahorro.toString(), abonadoAlPrestamoMinor: prestamo.toString(),
        movimientos, adeudoDePrestamoMedido: false as const,
      };
    }
  }

  /**
   * `[CAH.1.6]` Lo que el estado de cuenta dice del socio: número, desde cuándo, su baja y la cuota que rige
   * hoy. `null` si nunca se inscribió. Lee con la misma regla que el padrón (la inscripción más reciente).
   */
  async socioEn(trx: Knex.Transaction, code: string, hoy: string): Promise<{ id: string; numero: number; desde: string; bajaEl: string | null; cuotaMinor: string | null } | null> {
    const p = await this.leerSocio(trx, code);
    if (!p) return null;
    const c = cuotaVigenteA(hoy, p.cuotas);
    return { id: p.id, numero: p.socio.memberNo, desde: p.socio.joinedOn, bajaEl: p.socio.leftOn, cuotaMinor: c ? c.weeklyAmountMinor.toString() : null };
  }

  /** `[CAH.1.6]` El nombre según la nómina, para quien todavía no tiene cuenta en el libro. */
  nombreEn(trx: Knex.Transaction, code: string): Promise<string | null> {
    return this.nombreDeNomina(trx, code);
  }

  /**
   * Lee el socio, TOMANDO su fila (sólo lo usan los actos que escriben), o falla con 422 en palabras:
   * «no está inscrito» no es un error del servidor.
   */
  private async socioOFalla(trx: Knex.Transaction, empleado: string) {
    const p = await this.leerSocio(trx, String(empleado ?? '').trim(), true);
    if (!p) {
      throw new UnprocessableEntityException({
        codigo: 'no_es_socio',
        mensaje: `${empleado} no está inscrito en el fondo. Inscribilo antes de dictarle una cuota.`,
      });
    }
    return p;
  }

  /** La respuesta de un acto: el socio ya releído de la base, no el que se mandó. */
  private async respuesta(trx: Knex.Transaction, empleado: string, hecho: string): Promise<ResultadoDelPadronHttp> {
    const p = await this.leerSocio(trx, empleado);
    const nombre = (await this.nombreDeNomina(trx, empleado)) ?? empleado;
    return { socio: this.aSocioHttp(p as NonNullable<typeof p>, nombre, this.hoy()), hecho };
  }

  /** Días entre dos `YYYY-MM-DD`, sin husos: las dos fechas vienen del mismo repositorio. */
  private diasEntre(a: string, b: string): number {
    const ms = Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`);
    return Math.round(ms / 86400000);
  }
  // ── `[CAH.1.1b]` R1 · El envío semanal al fondo ─────────────────────────────────────────────
  //
  // ⭐ Tesorería une cada semana registrada con la salida del banco que la mandó al fondo. La Suite
  // PROPONE la salida (importe exacto del ahorro, días después del pago) y una persona la confirma
  // (D2, firmada el 2026-12-16): desde noviembre la salida es un cheque cobrado en efectivo cuyo
  // concepto no dice qué es. ⚠️ Lo del préstamo (057) no se busca en el banco: a quién se le debe
  // es la D1, abierta.

  /** Las semanas registradas en el libro, con su ahorro, su préstamo y su envío vivo. */
  private async semanasParaEnviar(trx: Knex.Transaction, semana: string | null): Promise<Map<string, SemanaConSuEnvio>> {
    const { rows: sem } = await trx.raw(
      `SELECT split_part(e.event_ref, ':', 3) AS semana,
              to_char(min((e.value_at AT TIME ZONE 'UTC')::date), 'YYYY-MM-DD') AS pagado,
              coalesce(sum(l.amount_minor) FILTER (WHERE split_part(e.event_ref, ':', 4) = ?), 0)::text AS ahorro,
              coalesce(sum(l.amount_minor) FILTER (WHERE split_part(e.event_ref, ':', 4) = ?), 0)::text AS prestamo
         FROM cashbook.entries e
         JOIN cashbook.entry_lines l ON l.entry_id = e.id AND l.amount_minor > 0
        WHERE e.event_kind = 'caja_ahorro_semana' AND e.reverses_entry_id IS NULL
          AND NOT EXISTS (SELECT 1 FROM cashbook.entries r WHERE r.reverses_entry_id = e.id)
          AND (?::text IS NULL OR split_part(e.event_ref, ':', 3) = ?::text)
        GROUP BY 1`,
      [CONCEPTO_AHORRO, CONCEPTO_PRESTAMO, semana, semana],
    );
    const envios = await this.enviosVivos(trx);
    const r = new Map<string, SemanaConSuEnvio>();
    for (const s of sem as Record<string, string>[]) {
      const e = envios.porSemana.get(s['semana']);
      r.set(s['semana'], {
        sabado: s['semana'], pagadoEl: s['pagado'] ?? null,
        ahorroMinor: BigInt(s['ahorro']), prestamoMinor: BigInt(s['prestamo']),
        envio: e ? { movimientoId: e.movimientoId, centavos: e.centavos } : null,
        entryId: e?.entryId ?? null, reembolso: e?.reembolso ?? 0n, reversaPedida: e?.reversaPedida ?? false,
        motivo: e?.motivo ?? null, pedidaPor: e?.pedidaPor ?? null,
      });
    }
    return r;
  }

  /** Los envíos vivos (no deshechos), por semana y por movimiento del banco. */
  private async enviosVivos(trx: Knex.Transaction): Promise<{
    porSemana: Map<string, EnvioVivo>;
    porMovimiento: Map<string, string>;
  }> {
    const { rows } = await trx.raw(
      `SELECT e.id, split_part(e.event_ref, ':', 3) AS semana, e.meta->>'movimiento' AS movimiento,
              (SELECT sum(l.amount_minor) FROM cashbook.entry_lines l WHERE l.entry_id = e.id AND l.amount_minor > 0)::text AS centavos,
              (SELECT coalesce(-sum(l.amount_minor), 0) FROM cashbook.entry_lines l
                 JOIN cashbook.accounts a ON a.id = l.account_id AND a.code = '${CODIGO_DE_LA_DEUDA_DEL_FONDO}'
                WHERE l.entry_id = e.id)::text AS reembolso,
              viva.id IS NOT NULL AS reversa_pedida, viva.reason AS motivo, viva.pedida_por
         FROM cashbook.entries e
         LEFT JOIN LATERAL (
              SELECT q.id, q.payload->>'reason' AS reason, u.username AS pedida_por
                FROM cashbook.requests q
                LEFT JOIN identity.users u ON u.id = q.registered_by
               WHERE q.event_kind = 'reversa' AND q.payload->>'reverses_entry_id' = e.id::text
                 AND q.state = 'pendiente' AND q.expires_at > clock_timestamp()
               ORDER BY q.created_at DESC LIMIT 1
         ) viva ON true
        WHERE e.event_kind = 'envio_fondo_ahorro' AND e.reverses_entry_id IS NULL
          AND NOT EXISTS (SELECT 1 FROM cashbook.entries r WHERE r.reverses_entry_id = e.id)`,
    );
    const porSemana = new Map<string, EnvioVivo>();
    const porMovimiento = new Map<string, string>();
    for (const x of rows as Record<string, unknown>[]) {
      const mov = String(x['movimiento'] ?? '');
      porSemana.set(String(x['semana']), {
        entryId: String(x['id']), movimientoId: mov, centavos: BigInt(String(x['centavos'] ?? '0')),
        reembolso: BigInt(String(x['reembolso'] ?? '0')),
        reversaPedida: x['reversa_pedida'] === true,
        motivo: x['motivo'] == null ? null : String(x['motivo']),
        pedidaPor: x['pedida_por'] == null ? null : String(x['pedida_por']),
      });
      if (mov) porMovimiento.set(mov, String(x['semana']));
    }
    return { porSemana, porMovimiento };
  }

  /**
   * `[CAH.1.1b]` **Las semanas registradas y su envío al fondo.** No escribe.
   *
   * ⭐ Dice hasta qué día llega el estado de cuenta cargado: una semana «sin envío» posterior a esa
   * fecha no es un envío que falta, es un estado de cuenta que todavía no llega (medido: mayo de
   * 2026 no tiene estado de cuenta cargado).
   */
  async verEnvios(tenantId?: string): Promise<BandejaDeEnviosHttp> {
    return this.enTenant(tenantId, async (trx) => {
      const semanas = [...(await this.semanasParaEnviar(trx, null)).values()]
        .sort((a, b) => (a.sabado < b.sabado ? 1 : -1));
      const { rows: hasta } = await trx.raw(
        `SELECT to_char(max(movement_date), 'YYYY-MM-DD') AS hasta FROM finance.bank_movements WHERE deleted_at IS NULL AND tenant_id = current_setting('app.tenant_id', true)::uuid`);
      // `[CAH.1.4f]` Con deuda del fondo, el envío pudo salir completo o descontándola: se buscan los dos importes.
      const deuda = await this.deudaDelFondo(trx);
      const importes = [...new Set(semanas.filter((s) => !s.envio && s.ahorroMinor > 0n)
        .flatMap((s) => [s.ahorroMinor, s.ahorroMinor - reembolsoSugerido(s.ahorroMinor, deuda)])
        .filter((x) => x > 0n).map((x) => x.toString()))];
      const pagos = semanas.map((s) => s.pagadoEl).filter((x): x is string => !!x).sort();
      const enviados = semanas.map((s) => s.envio?.movimientoId).filter((x): x is string => !!x);

      const salidas = new Map<string, SalidaDelBanco & { cuentaBanco: string; centavosEntrada: bigint }>();
      if ((importes.length && pagos.length) || enviados.length) {
        const { rows } = await trx.raw(
          `SELECT m.id::text AS id, to_char(m.movement_date, 'YYYY-MM-DD') AS fecha, coalesce(m.concept, '') AS concepto,
                  round(coalesce(m.amount_out, 0) * 100)::bigint::text AS salida,
                  round(coalesce(m.amount_in, 0) * 100)::bigint::text AS entrada,
                  coalesce(ba.alias, ba.bank || ' ' || ba.account_label, '') AS cuenta
             FROM finance.bank_movements m
             LEFT JOIN finance.bank_accounts ba ON ba.id = m.bank_account_id
            WHERE m.deleted_at IS NULL AND m.tenant_id = current_setting('app.tenant_id', true)::uuid
              AND ((round(m.amount_out * 100)::bigint::text = ANY(?::text[])
                    AND m.movement_date BETWEEN ?::date AND ?::date + ?::int)
                   OR m.id::text = ANY(?::text[]))`,
          [importes, pagos[0] ?? '1900-01-01', pagos[pagos.length - 1] ?? '1900-01-01', DIAS_DE_VENTANA_DEL_ENVIO, enviados],
        );
        const usados = (await this.enviosVivos(trx)).porMovimiento;
        for (const x of rows as Record<string, string>[]) {
          salidas.set(x['id'], {
            id: x['id'], fecha: x['fecha'], concepto: x['concepto'], centavos: BigInt(x['salida']),
            centavosEntrada: BigInt(x['entrada']), cuentaBanco: x['cuenta'], unidaA: usados.get(x['id']) ?? null,
          });
        }
      }

      // `[CAH.1.8]` Lo que ya es la entrega de un préstamo, una baja o un cierre no se propone como envío.
      const ocupados = await movimientosUsados(trx);
      const soloSalidas = [...salidas.values()]
        .filter((x) => x.centavos > 0n && x.centavosEntrada === 0n && !usoQueNoEsEnvio(ocupados.get(x.id)));
      const propuesta = proponerEnvios(semanas, soloSalidas, DIAS_DE_VENTANA_DEL_ENVIO, deuda);
      const aCandidato = (x: CandidatoDelEnvio): SalidaCandidataHttp => ({
        movimientoId: x.id, fecha: x.fecha, concepto: x.concepto,
        cuentaBanco: salidas.get(x.id)?.cuentaBanco ?? '', centavos: x.centavos.toString(),
        reembolsoMinor: x.reembolsoMinor.toString(),
      });
      const porSemana = new Map(semanas.map((s) => [s.sabado, s]));
      return {
        estadoDeCuentaHasta: (hasta[0]?.hasta as string | null) ?? null,
        diasDeVentana: DIAS_DE_VENTANA_DEL_ENVIO,
        deudaDelFondoMinor: deuda.toString(),
        semanas: propuesta.map((p): EnvioDeLaSemanaHttp => {
          const s = porSemana.get(p.sabado);
          const mov = p.envio ? salidas.get(p.envio.movimientoId) : undefined;
          return {
            semana: p.sabado, pagadoEl: p.pagadoEl,
            ahorroMinor: p.ahorroMinor.toString(), prestamoMinor: p.prestamoMinor.toString(),
            estado: p.estado, candidatos: p.candidatos.map(aCandidato),
            reembolsoSugeridoMinor: p.reembolsoSugeridoMinor.toString(),
            envio: p.envio && s?.entryId ? {
              entryId: s.entryId, movimientoId: p.envio.movimientoId, centavos: p.envio.centavos.toString(),
              salidaMinor: (p.envio.centavos - s.reembolso).toString(), reembolsoMinor: s.reembolso.toString(),
              fecha: mov?.fecha ?? null, concepto: mov?.concepto ?? null, cuentaBanco: mov?.cuentaBanco ?? null,
              reversaPedida: s.reversaPedida, motivo: s.motivo, pedidaPor: s.pedidaPor,
            } : null,
          };
        }),
      };
    });
  }

  /**
   * `[CAH.1.1b]` **Registra el envío de una semana**: une la semana con la salida del banco que
   * Tesorería confirmó. Escribe un asiento: el fondo deja de deber lo enviado y el banco lo pierde.
   *
   * ⛔ Dos semanas no se pueden quedar con el mismo cheque: el candado por movimiento serializa a
   * quien intente unirlo a la vez, y el segundo ve que ya está usado. Repetir el mismo envío no
   * duplica: el libro devuelve el asiento que ya estaba.
   */
  async registrarEnvio(fecha: string, movimientoId: string, usuario: { id?: string }, tenantId?: string): Promise<ResultadoDeEnvioHttp> {
    const semana = this.sabado(fecha);
    if (!UUID_DE_USUARIO.test(String(movimientoId ?? ''))) {
      throw new BadRequestException({ codigo: 'movimiento_invalido', mensaje: 'Elige el movimiento del banco que mandó la semana al fondo.' });
    }
    const quien = this.quienPide(usuario);
    return this.enTenant(tenantId, async (trx) => {
      await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', [`cah:envio:movimiento:${movimientoId}`]);
      await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', [`cah:envio:semana:${semana}`]);
      await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', [CANDADO_DE_LA_DEUDA_DEL_FONDO]);

      const s = (await this.semanasParaEnviar(trx, semana)).get(semana)
        ?? { sabado: semana, pagadoEl: null, ahorroMinor: 0n, prestamoMinor: 0n, envio: null, entryId: null, reembolso: 0n, reversaPedida: false, motivo: null, pedidaPor: null };
      const { rows: movs } = await trx.raw(
        `SELECT m.id::text AS id, to_char(m.movement_date, 'YYYY-MM-DD') AS fecha, coalesce(m.concept, '') AS concepto,
                round(coalesce(m.amount_out, 0) * 100)::bigint::text AS salida,
                round(coalesce(m.amount_in, 0) * 100)::bigint::text AS entrada,
                coalesce(ba.alias, ba.bank || ' ' || ba.account_label, m.bank_account_id::text) AS cuenta
           FROM finance.bank_movements m
           LEFT JOIN finance.bank_accounts ba ON ba.id = m.bank_account_id
          WHERE m.id = ?::uuid AND m.deleted_at IS NULL AND m.tenant_id = current_setting('app.tenant_id', true)::uuid`,
        [movimientoId],
      );
      const m = movs[0] as Record<string, string> | undefined;
      if (!m) throw this.rechazoDelEnvio('movimiento_no_existe');
      // `[CAH.1.8]` Un movimiento atestigua una sola cosa: si ya es la entrega de un préstamo, una baja o un
      // cierre, no es el envío. Mismo candado que quien liga esas entregas.
      await formarseConElMovimiento(trx, m['id']);
      const otro = usoQueNoEsEnvio((await movimientosUsados(trx)).get(m['id']));
      if (otro) throw new UnprocessableEntityException({ codigo: 'movimiento_usado', mensaje: `Ese movimiento ya es ${otro.enPalabras}.` });
      await this.noConCierreAutorizado(trx);
      const unidaA = (await this.enviosVivos(trx)).porMovimiento.get(m['id']) ?? null;
      const deuda = await this.deudaDelFondo(trx);
      const motivo = motivoParaNoRegistrarEnvio(s, {
        id: m['id'], fecha: m['fecha'], centavosSalida: BigInt(m['salida']), centavosEntrada: BigInt(m['entrada']), unidaA,
      }, deuda);
      if (motivo) throw this.rechazoDelEnvio(motivo);
      if (s.envio && s.entryId) return { semana, entryId: s.entryId, nuevo: false };

      // Una versión nueva sólo sobre la reversa de la anterior: el libro lo exige (B42).
      const { rows: prev } = await trx.raw(
        `SELECT count(*)::int AS n FROM cashbook.entries
          WHERE event_kind = 'envio_fondo_ahorro' AND event_ref = ? AND reverses_entry_id IS NULL`,
        [`cah:envio:${semana}`],
      );
      const ctx: Contexto = {
        actor: { kind: 'persona', user_id: quien },
        valueAt: new Date(`${m['fecha']}T00:00:00.000Z`).toISOString(),
      };
      // `[CAH.1.4f]` Lo que no salió del banco se descontó de la deuda del fondo (ya validado contra ella).
      const reembolso = s.ahorroMinor - BigInt(m['salida']);
      const p = envioAlFondoDeCajaAhorro({
        semana, cuentaBanco: m['cuenta'], centavos: s.ahorroMinor, referencia: m['concepto'].slice(0, 120) || undefined,
        movimiento: m['id'], version: Number(prev[0]?.n ?? 0) + 1,
        ...(reembolso > 0n ? { reembolso } : {}),
      }, ctx);
      for (const c of p.cuentas) await trx.raw('SELECT cashbook.open_account(?::jsonb)', [JSON.stringify(c)]);
      const r = await trx.raw('SELECT cashbook.post_entry(?::jsonb) AS id', [JSON.stringify(p.asiento)]);
      this.logger.log(`[CAH.1.1b] semana ${semana}: envío registrado contra el movimiento ${m['id']}`);
      return { semana, entryId: String(r.rows[0].id), nuevo: true };
    });
  }

  /**
   * `[CAH.1.4f]` **Registra la semana sin transferencia**: lo que el fondo le debe a la empresa cubre
   * todo su ahorro, así que no sale nada del banco y todo se descuenta de esa deuda. Mismo asiento que
   * el envío (deshacerlo es el mismo carril), sin línea de banco ni movimiento.
   */
  async registrarEnvioSinTransferencia(fecha: string, usuario: { id?: string }, tenantId?: string): Promise<ResultadoDeEnvioHttp> {
    const semana = this.sabado(fecha);
    const quien = this.quienPide(usuario);
    return this.enTenant(tenantId, async (trx) => {
      await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', [`cah:envio:semana:${semana}`]);
      await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', [CANDADO_DE_LA_DEUDA_DEL_FONDO]);
      const s = (await this.semanasParaEnviar(trx, semana)).get(semana)
        ?? { sabado: semana, pagadoEl: null, ahorroMinor: 0n, prestamoMinor: 0n, envio: null, entryId: null, reembolso: 0n, reversaPedida: false, motivo: null, pedidaPor: null };
      // Repetir no duplica: la semana ya registrada así devuelve su asiento.
      if (s.envio && s.entryId && !s.envio.movimientoId) return { semana, entryId: s.entryId, nuevo: false };
      await this.noConCierreAutorizado(trx);
      const motivo = motivoParaNoDescontarTodo(s, await this.deudaDelFondo(trx));
      if (motivo) throw this.rechazoDelEnvio(motivo);

      const { rows: prev } = await trx.raw(
        `SELECT count(*)::int AS n FROM cashbook.entries
          WHERE event_kind = 'envio_fondo_ahorro' AND event_ref = ? AND reverses_entry_id IS NULL`,
        [`cah:envio:${semana}`],
      );
      const ctx: Contexto = {
        actor: { kind: 'persona', user_id: quien },
        valueAt: s.pagadoEl ? new Date(`${s.pagadoEl}T00:00:00.000Z`).toISOString() : new Date().toISOString(),
      };
      const p = envioAlFondoDeCajaAhorro({
        semana, cuentaBanco: '', centavos: s.ahorroMinor, reembolso: s.ahorroMinor, version: Number(prev[0]?.n ?? 0) + 1,
      }, ctx);
      for (const c of p.cuentas) await trx.raw('SELECT cashbook.open_account(?::jsonb)', [JSON.stringify(c)]);
      const r = await trx.raw('SELECT cashbook.post_entry(?::jsonb) AS id', [JSON.stringify(p.asiento)]);
      this.logger.log(`[CAH.1.4f] semana ${semana}: registrada sin transferencia, todo descontado de la deuda del fondo`);
      return { semana, entryId: String(r.rows[0].id), nuevo: true };
    });
  }

  /**
   * `[CAH.1.5]` Entre autorizar un cierre y registrar el regreso del fondo no entra un envío: el regreso
   * se fijó con lo retenido y la deuda de ese momento, y un envío cambiaría las dos.
   */
  private async noConCierreAutorizado(trx: Knex.Transaction): Promise<void> {
    const { rows } = await trx.raw(`SELECT folio FROM hr.savings_closings WHERE status = 'autorizado' LIMIT 1`);
    if (rows.length) {
      throw new ConflictException({
        codigo: 'cierre_autorizado',
        mensaje: `El cierre ${rows[0].folio} está autorizado y espera el regreso del fondo: el envío se registra después de ese regreso.`,
      });
    }
  }

  /** `[CAH.1.4f]` Lo que el fondo le debe hoy a la empresa por los préstamos que ella adelantó, en centavos. */
  private async deudaDelFondo(trx: Knex.Transaction): Promise<bigint> {
    const { rows } = await trx.raw(
      `SELECT coalesce(b.balance_minor, 0)::text AS saldo
         FROM cashbook.accounts a
         LEFT JOIN cashbook.account_balances b ON b.account_id = a.id
        WHERE a.code = ? AND a.tenant_id = current_setting('app.tenant_id', true)::uuid`,
      [CODIGO_DE_LA_DEUDA_DEL_FONDO],
    );
    return BigInt(String(rows[0]?.saldo ?? '0'));
  }

  /** Pide deshacer el envío de la semana. No revierte nada: espera la firma de otra persona. */
  async pedirReversaDeEnvio(fecha: string, motivo: string, usuario: { id?: string }, tenantId?: string): Promise<{ semana: string; pedida: boolean }> {
    const semana = this.sabado(fecha);
    const razon = motivoDeReverso(motivo);
    if (!razon) throw new BadRequestException({ codigo: 'reversa_sin_motivo', mensaje: 'Una reversa dice por qué. Escribe el motivo.' });
    const quien = this.quienPide(usuario);
    return this.enTenant(tenantId, async (trx) => {
      const e = (await this.enviosVivos(trx)).porSemana.get(semana);
      if (!e) {
        throw new UnprocessableEntityException({ codigo: 'semana_sin_envio', mensaje: `La semana del ${semana} no tiene envío registrado: no hay nada que deshacer.` });
      }
      const { rows: muertas } = await trx.raw(
        `SELECT count(*)::int AS n FROM cashbook.requests q
          WHERE q.event_kind = 'reversa' AND q.payload->>'reverses_entry_id' = ?
            AND (q.state IN ('rechazada', 'vencida') OR (q.state = 'pendiente' AND q.expires_at <= clock_timestamp()))`,
        [e.entryId],
      );
      await trx.raw(`SELECT cashbook.create_request(?::jsonb, clock_timestamp() + ?::interval)`, [
        JSON.stringify({ reverses_entry_id: e.entryId, reason: razon, request_id: llaveDeReverso(e.entryId, Number(muertas[0]?.n ?? 0)), actor: { kind: 'persona', user_id: quien }, lines: [] }),
        VIGENCIA_DE_REVERSA,
      ]);
      return { semana, pedida: !e.reversaPedida };
    });
  }

  /** Firma la reversa pedida del envío. ⛔ Quien la pidió no la firma: lo rechaza la base. */
  async autorizarReversaDeEnvio(fecha: string, usuario: { id?: string }, tenantId?: string): Promise<{ semana: string; autorizada: boolean }> {
    const semana = this.sabado(fecha);
    const quien = this.quienPide(usuario);
    return this.enTenant(tenantId, async (trx) => {
      const { rows } = await trx.raw(
        `SELECT q.id FROM cashbook.requests q
           JOIN cashbook.entries e ON e.id = (q.payload->>'reverses_entry_id')::uuid
          WHERE q.event_kind = 'reversa' AND q.state = 'pendiente' AND q.expires_at > clock_timestamp()
            AND e.event_kind = 'envio_fondo_ahorro' AND e.event_ref = ?
          ORDER BY q.created_at DESC LIMIT 1`,
        [`cah:envio:${semana}`],
      );
      if (!rows.length) {
        throw new UnprocessableEntityException({ codigo: 'sin_reversa_pedida', mensaje: `El envío de la semana del ${semana} no tiene ninguna reversa esperando firma.` });
      }
      try {
        await trx.raw('SELECT cashbook.authorize_request(?, ?, NULL)', [rows[0].id, quien]);
      } catch (e) {
        const pg = e as { constraint?: string; message?: string };
        const msg = (e instanceof Error ? e.message : String(e)).toLowerCase();
        if (pg?.constraint === 'cashbook_autoriza_quien_registra' || msg.includes('cashbook_autoriza_quien_registra')) {
          throw new UnprocessableEntityException({ codigo: 'autoriza_quien_registra', mensaje: 'Quien pidió la reversa no puede firmarla. La firma otra persona.' });
        }
        throw e;
      }
      return { semana, autorizada: true };
    });
  }

  private rechazoDelEnvio(m: MotivoDeRechazoDelEnvioHttp): UnprocessableEntityException {
    return new UnprocessableEntityException({ codigo: m, mensaje: motivoDelEnvioEnPalabras(m) });
  }

  // ───────────────────────────────────────────────────────────────────────────────────────────
  // `[CAH.1.4r]` LAS REGLAS DEL PRÉSTAMO — la tasa de cada plazo y el tope por persona
  // ───────────────────────────────────────────────────────────────────────────────────────────
  //
  // Decisión de Edgar (2026-12-26): arrancan con lo del formato pero son variables, y las fija
  // Dirección. Se dan de alta desde una fecha y la anterior se cierra el día antes; nunca se editan
  // ni se borran (lo frena también la base, `hr.savings_loan_rules_guardia`). ⛔ Las cifras no van en
  // una migración: el repo es público, así que entran por aquí, con quién las dictó.

  /** Las tasas y los topes, con en qué momento está cada uno, y lo que falta para prestar. NO escribe. */
  async verReglasDelPrestamo(tenantId?: string): Promise<ReglasDelPrestamoHttp> {
    return this.enTenant(tenantId, (trx) => this.leerReglas(trx));
  }

  /** Fija la tasa de un plazo, para socios o no socios, desde una fecha. También agrega un plazo nuevo. */
  async fijarTasaDelPrestamo(
    datos: { condicion: string; semanas: number; tasaPct: string; base: string; desde: string; autoridad: string; referencia?: string | null },
    usuario: { id?: string }, tenantId?: string,
  ): Promise<ResultadoDeReglaHttp> {
    const quien = this.quienPide(usuario);
    return this.enTenant(tenantId, async (trx) => {
      await this.unaReglaALaVez(trx, 'hr.savings_loan_terms');
      const { tasas } = await this.leerHistoria(trx);
      const r = this.exigirRegla(fijarTasa(tasas, {
        condicion: datos.condicion, weeks: Number(datos.semanas), ratePct: String(datos.tasaPct ?? ''),
        rateBasis: datos.base, desde: datos.desde, authority: datos.autoridad, decisionRef: datos.referencia ?? null,
      }, this.hoy()));
      if (r.cierre) await this.cerrarRegla(trx, 'hr.savings_loan_terms', r.cierre, quien);
      await trx.raw(
        `INSERT INTO hr.savings_loan_terms
           (tenant_id, applicant_kind, weeks, rate_pct, rate_basis, valid_from, authority, decision_ref, created_by, updated_by)
         VALUES (current_tenant_id(), ?, ?, ?::numeric, ?, ?::date, ?, ?, ?, ?)`,
        [r.alta.condicion, r.alta.weeks, r.alta.ratePct, r.alta.rateBasis, r.alta.validFrom,
          r.alta.authority, r.alta.decisionRef, quien, quien]);
      const a = r.alta;
      this.logger.log(`[CAH.1.4r] tasa ${a.condicion} ${a.weeks} semanas: ${a.ratePct} % ${a.rateBasis} desde ${a.validFrom}, dicta ${a.authority}`);
      const para = a.condicion === 'socio' ? 'socios' : 'quien no es socio';
      const como = a.rateBasis === 'semanal' ? 'por semana' : 'por todo el plazo';
      return {
        reglas: await this.leerReglas(trx),
        hecho: `La tasa de ${a.weeks} semanas para ${para} queda en ${a.ratePct} % ${como} desde el ${a.validFrom}.`
          + (r.cierre ? ` La anterior rige hasta el ${r.cierre.validTo}.` : ''),
      };
    });
  }

  /** Deja de ofrecer un plazo desde una fecha: su tasa se cierra el día antes. Lo ya prestado no cambia. */
  async dejarDeOfrecerPlazo(
    datos: { condicion: string; semanas: number; desde: string }, usuario: { id?: string }, tenantId?: string,
  ): Promise<ResultadoDeReglaHttp> {
    const quien = this.quienPide(usuario);
    return this.enTenant(tenantId, async (trx) => {
      await this.unaReglaALaVez(trx, 'hr.savings_loan_terms');
      const { tasas } = await this.leerHistoria(trx);
      const cierre = this.exigirRegla(dejarDeOfrecer(tasas, {
        condicion: datos.condicion, weeks: Number(datos.semanas), desde: datos.desde,
      }, this.hoy()));
      await this.cerrarRegla(trx, 'hr.savings_loan_terms', cierre, quien);
      this.logger.log(`[CAH.1.4r] deja de ofrecerse ${datos.condicion} ${datos.semanas} semanas desde ${datos.desde}`);
      const para = datos.condicion === 'socio' ? 'socios' : 'quien no es socio';
      return {
        reglas: await this.leerReglas(trx),
        hecho: `El plazo de ${datos.semanas} semanas para ${para} se ofrece hasta el ${cierre.validTo}. Lo ya prestado no cambia.`,
      };
    });
  }

  /** Fija el tope por persona desde una fecha. El que regía se cierra el día antes. */
  async fijarTopeDelPrestamo(
    datos: { maximoMinor: string; desde: string; autoridad: string; referencia?: string | null },
    usuario: { id?: string }, tenantId?: string,
  ): Promise<ResultadoDeReglaHttp> {
    const quien = this.quienPide(usuario);
    let maximo: bigint;
    try { maximo = BigInt(String(datos.maximoMinor ?? '')); }
    catch { throw new BadRequestException({ codigo: 'tope_invalido', mensaje: 'El tope va en centavos, como número entero.' }); }
    return this.enTenant(tenantId, async (trx) => {
      await this.unaReglaALaVez(trx, 'hr.savings_loan_limits');
      const { topes } = await this.leerHistoria(trx);
      const r = this.exigirRegla(fijarTope(topes, {
        maxAmountMinor: maximo, desde: datos.desde, authority: datos.autoridad, decisionRef: datos.referencia ?? null,
      }, this.hoy()));
      if (r.cierre) await this.cerrarRegla(trx, 'hr.savings_loan_limits', r.cierre, quien);
      await trx.raw(
        `INSERT INTO hr.savings_loan_limits
           (tenant_id, max_amount_minor, valid_from, authority, decision_ref, created_by, updated_by)
         VALUES (current_tenant_id(), ?, ?::date, ?, ?, ?, ?)`,
        [r.alta.maxAmountMinor.toString(), r.alta.validFrom, r.alta.authority, r.alta.decisionRef, quien, quien]);
      this.logger.log(`[CAH.1.4r] tope ${r.alta.maxAmountMinor} centavos desde ${r.alta.validFrom}, dicta ${r.alta.authority}`);
      return {
        reglas: await this.leerReglas(trx),
        hecho: `El tope por persona rige desde el ${r.alta.validFrom}.`
          + (r.cierre ? ` El anterior rige hasta el ${r.cierre.validTo}.` : ''),
      };
    });
  }

  /**
   * `[CAH.1.4p]` Fija el último sábado con descuento de un ciclo (V16, lo decide Finanzas). Si ese año
   * ya tenía cierre, lo corrige mientras ningún préstamo lo use; después la base lo frena también.
   */
  async fijarCierreDelCiclo(
    datos: { year: unknown; ultimoSabado: unknown; autoridad: unknown; referencia?: unknown },
    usuario: { id?: string }, tenantId?: string,
  ): Promise<ResultadoDeReglaHttp> {
    const quien = this.quienPide(usuario);
    return this.enTenant(tenantId, async (trx) => {
      await this.unaReglaALaVez(trx, 'hr.savings_cycles');
      const cierres = await leerCierres(trx);
      const r = this.exigirRegla(fijarCierre(cierres, {
        year: datos.year, ultimoSabado: datos.ultimoSabado, authority: datos.autoridad, decisionRef: datos.referencia,
      }, this.hoy()));
      if (r.corrige) {
        const u = await trx.raw(
          `UPDATE hr.savings_cycles SET last_deduction_on = ?::date, authority = ?, decision_ref = ?, updated_by = ?
            WHERE id = ? AND deleted_at IS NULL`,
          [r.lastDeductionOn, r.authority, r.decisionRef, quien, r.corrige]);
        if (Number((u as { rowCount?: number }).rowCount ?? 0) !== 1) {
          throw new UnprocessableEntityException({ codigo: 'regla_cambiada', mensaje: 'El cierre cambió mientras se guardaba. Vuelve a cargar y revisa.' });
        }
      } else {
        await trx.raw(
          `INSERT INTO hr.savings_cycles (tenant_id, year, last_deduction_on, authority, decision_ref, created_by, updated_by)
           VALUES (current_tenant_id(), ?, ?::date, ?, ?, ?, ?)`,
          [r.year, r.lastDeductionOn, r.authority, r.decisionRef, quien, quien]);
      }
      this.logger.log(`[CAH.1.4p] cierre del ciclo ${r.year}: ${r.lastDeductionOn}, dicta ${r.authority}`);
      return {
        reglas: await this.leerReglas(trx),
        hecho: `El ciclo ${r.year} cierra el ${r.lastDeductionOn}${r.corrige ? ' (corregido)' : ''}: ningún préstamo termina después.`,
      };
    });
  }

  /**
   * Los cambios a una misma tabla de reglas van de uno en uno por tenant: dos personas que fijan la
   * tasa del mismo plazo a la vez leerían la misma vigente y la segunda chocaría con el `EXCLUDE`.
   * Con el candado, la segunda ve la primera y su rechazo dice por qué. Se suelta al terminar.
   */
  private async unaReglaALaVez(trx: Knex.Transaction, tabla: string): Promise<void> {
    await trx.raw(`SELECT pg_advisory_xact_lock(hashtext(?), hashtext(current_tenant_id()::text))`, [tabla]);
  }

  /** Cierra una regla. ⛔ Si otra sesión la cerró primero, no se pisa: se rechaza. */
  private async cerrarRegla(trx: Knex.Transaction, tabla: string, cierre: { id: string; validTo: string }, quien: string): Promise<void> {
    const r = await trx.raw(
      `UPDATE ${tabla} SET valid_to = ?::date, updated_by = ?
        WHERE id = ? AND valid_to IS NULL AND deleted_at IS NULL`,
      [cierre.validTo, quien, cierre.id]);
    if (Number((r as { rowCount?: number }).rowCount ?? 0) !== 1) {
      throw new UnprocessableEntityException({
        codigo: 'regla_cambiada', mensaje: 'La regla vigente cambió mientras se guardaba. Vuelve a cargar y revisa.',
      });
    }
  }

  private exigirRegla<T>(r: ResultadoDeRegla<T>): T {
    if (r.ok) return r.valor;
    throw new UnprocessableEntityException({ codigo: r.motivo, mensaje: r.razon.charAt(0).toUpperCase() + r.razon.slice(1) + '.' });
  }

  /** Las dos historias, como las lee el dominio. Una sola lectura con la solicitud (`caja-de-ahorro-prestamo.lecturas.ts`). */
  private leerHistoria(trx: Knex.Transaction): Promise<{ tasas: TasaLeida[]; topes: TopeLeido[] }> {
    return leerHistoriaDeReglas(trx);
  }

  private async leerReglas(trx: Knex.Transaction): Promise<ReglasDelPrestamoHttp> {
    const hoy = this.hoy();
    const { tasas, topes } = await this.leerHistoria(trx);
    const cierres = await leerCierres(trx);
    const momento = (desde: string, hasta: string | null): MomentoDeLaReglaHttp =>
      hasta !== null && hasta < hoy ? 'cerrada' : desde > hoy ? 'programada' : 'vigente';
    const pct = ppmAPct;
    return {
      hoy,
      tasas: tasas.map((t): TasaDelPrestamoHttp => ({
        id: t.id, condicion: t.condicion, semanas: t.weeks, tasaPct: t.ratePct,
        base: t.rateBasis as BaseDeLaTasaHttp | 'anual',
        tasaDelPlazoPct: pct(tasaDelPlazoEnPpm(t.ratePct, t.rateBasis, t.weeks)),
        desde: t.validFrom, hasta: t.validTo, momento: momento(t.validFrom, t.validTo),
        autoridad: t.authority, referencia: t.decisionRef,
      })),
      topes: topes.map((l): TopeDelPrestamoHttp => ({
        id: l.id, maximoMinor: l.maxAmountMinor.toString(), desde: l.validFrom, hasta: l.validTo,
        momento: momento(l.validFrom, l.validTo), autoridad: l.authority, referencia: l.decisionRef,
      })),
      cierres: cierres.map((c): CierreDelCicloHttp => ({
        id: c.id, year: c.year, ultimoSabado: c.lastDeductionOn, autoridad: c.authority,
        referencia: c.decisionRef, enUso: c.enUso,
      })),
      faltaParaPrestar: loQueFaltaParaPrestar(tasas, topes, hoy, cierres),
    };
  }

  /**
   * Corre `fn` en una transacción con el tenant puesto.
   *
   * `[CAH.2.2]` ⭐ Y lo que el LIBRO rechaza sale con su nombre y su frase, por la misma traducción
   * que usa el servicio del libro (`traducirErrorDelLibro`), no como un 500. Medido contra Postgres
   * el 2026-12-16: firmar una reversa sin el puesto que firma caja daba `CASHBOOK_FIRMA_POR_PUESTO`
   * crudo, y en prod 12 de las 15 personas con la llave de firmar no tienen ese puesto. Lo que no es
   * del libro (una excepción HTTP ya armada, otro error de la base) pasa tal cual.
   */
  private enTenant<T>(tenantId: string | undefined, fn: (trx: Knex.Transaction) => Promise<T>): Promise<T> {
    if (tenantId) return this.tenantCtx.run({ tenantId }, () => this.tk.run(fn)).catch(traducirErrorDelLibro);
    this.tenantCtx.requireTenantId();
    return this.tk.run(fn).catch(traducirErrorDelLibro);
  }
}
