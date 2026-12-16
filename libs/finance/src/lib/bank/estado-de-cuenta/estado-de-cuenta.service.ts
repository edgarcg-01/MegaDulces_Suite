import * as crypto from 'node:crypto';
import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { Knex } from 'knex';
import { TenantKnexService, TenantContextService, todayMx } from '@megadulces/platform-core';
import { describirArchivo, describirNoLeidos, leerEstadoDeCuenta, type Banco, type EstadoDeCuentaLeido, type MovimientoBanco } from './lectores';
import { saldosConocidos } from './saldo-conocido.query';
import { compararContraElLibro, type ClasificarSinLibro, type CuentaContraElLibro, type RenglonComparable, type SucursalesContraElLibro } from './contra-el-libro';
import { cuadreDeLaDescarga, type CuadreDeLaDescarga } from './cuadre-de-la-descarga';
import { cuadresDeLaDescarga, testigoDeEntrada } from './cuadre-de-cuentas.query';
import { probarCuentasPorCadena, type ArchivoEnCadena, type ComoSeComproboLaCuenta } from './cadena-de-la-cuenta';
import { leerLigasDelLibro, religarAlBanco, type Religado } from './religar';
import { clasificarRenglon } from './clasificador';
import { MapaDeSucursal, sucursalDelCatalogo } from './sucursal';
import { leerReglaDelLibro } from './descarga-en-movimientos.query';
import { avisarBancos } from '../aviso-bancos';
import { avisarCobrosClientes } from '../cobros-clientes/aviso-cobros-clientes';
import { refrescarEncabezadosDelBanco } from './encabezado-del-banco';
import { columnasDelDocumento } from './motor-de-categoria.aplicar';
import { completaElConcepto, huellaDe, huellaGuardada, marcarYaCargados, type RenglonGuardado } from './renglones-repetidos';
import { anclarHistorico, type HistoricoAnclado } from './anclaje-del-historico';

/**
 * `[CB.58]` Subir el estado de cuenta descargado de la banca, en dos pasos: REVISAR (no escribe)
 * y CONFIRMAR (escribe sólo si la revisión no tiene motivos de bloqueo).
 *
 * Escribe en `finance.bank_statement_files/lines` (CB.56), NO en `bank_movements`: durante el mes
 * en paralelo el libro y el banco conviven y se comparan (CB.60); los lectores de `bank_movements`
 * no ven nada de esto, así que ningún total sale doble.
 *
 * La cuenta: Santander la trae en el archivo; BBVA, Banorte y BanBajío no. Entonces la elige quien
 * sube y el sistema la ATESTIGUA: el saldo inicial del archivo debe ser el último saldo conocido
 * de esa cuenta (así se identificó BB 4166 en las muestras del 2026-11-05). Si no hay con qué
 * comparar, se acepta y queda declarado `sin_testigo`, nunca como comprobado.
 */

/** El banco que detecta el lector → el `bank` de `finance.bank_accounts` (medido en prod). */
const BANCO_EN_CUENTAS: Readonly<Record<Banco, string>> = {
  santander: 'SANTANDER', banorte: 'BANORTE', bbva: 'BBVA', banbajio: 'BBAJIO', banamex: 'BANAMEX',
};

export type ComoSeFijoLaCuenta = 'en_archivo' | 'saldo_continuo' | 'sin_testigo';

export interface SubirEstadoDeCuentaBody {
  file_base64?: string;
  file_name?: string;
  /** Obligatoria si el archivo no trae la cuenta (todos menos Santander). */
  bank_account_id?: string;
  /** Sin testigo (nada termina en el saldo inicial), la persona confirma a mano que la cuenta es ésa. */
  aceptar_sin_testigo?: boolean;
}

export interface CuentaCandidata {
  id: string;
  alias: string;
  saldo_conocido: number | null;
  /** El saldo inicial del archivo es exactamente su último saldo conocido. */
  coincide: boolean;
}

export interface RevisionEstadoDeCuenta {
  banco: Banco;
  archivo: string | null;
  cuenta_en_archivo: string | null;
  cliente_en_archivo: string | null;
  cuenta: { id: string; alias: string } | null;
  como_se_fijo: ComoSeFijoLaCuenta | null;
  candidatas: CuentaCandidata[];
  desde: string | null;
  hasta: string | null;
  movimientos: number;
  nuevos: number;
  ya_cargados: number;
  saldo_inicial: number | null;
  saldo_final: number | null;
  total_abonos: number;
  total_cargos: number;
  cuadra: boolean;
  eslabones_rotos: number[];
  totales_declarados_coinciden: boolean | null;
  no_leidos: { linea: number; motivo: string }[];
  /** Si hay motivos, `confirmar` se niega. Cada motivo es una frase para la pantalla. */
  motivos_bloqueo: string[];
  /** `[CB.100]` Lo que la persona debe saber y no bloquea (p. ej. con qué se ancló el saldo y qué omite el archivo). */
  avisos: string[];
  puede_confirmar: boolean;
  /** Este MISMO archivo (por su sha1) ya se guardó: confirmar no escribe nada nuevo. */
  ya_subido: { archivo_id: string; subido_el: string; subido_por: string | null } | null;
}

/** `GET statement-files`: la lista (con tope) y, aparte, cada cuenta de banco activa con hasta dónde llega. */
export interface ArchivosDelBanco {
  archivos: Record<string, unknown>[];
  /** Cuántos archivos hay en total: si es mayor que `archivos.length`, la lista está recortada. */
  total: number;
  tope: number;
  /**
   * `hasta` es el día del ÚLTIMO MOVIMIENTO de la cuenta (una cuenta quieta no avanza aunque se baje a diario);
   * `ultima_subida` es cuándo se guardó su descarga más reciente: eso dice si la cuenta ya se subió hoy (CB.63).
   */
  cuentas: { id: string; bank: string; alias: string; hasta: string | null; ultima_subida: string | null; archivos: number;
    /** [BFU.1.3] Archivos que nadie pudo comprobar de qué cuenta son: ni al subirlos ni después por la cadena de saldos. */
    sin_testigo: number;
    /** [BFU.1.3] Aceptados sin testigo y probados después por la cadena de saldos (VERDAD §39.3). */
    por_cadena: number;
    con_lector: boolean }[];
}

const pesos = (centavos: number) => Math.round(centavos) / 100;

/** La misma línea bajada en dos archivos que se enciman produce la misma llave. */
export function llaveDeLinea(cuentaId: string, m: MovimientoBanco): string {
  const concepto = m.concepto.replace(/\s+/g, ' ').trim().toUpperCase();
  return crypto.createHash('sha1')
    .update([cuentaId, m.fecha, m.cargo_centavos, m.abono_centavos, m.saldo_centavos, concepto].join('|'))
    .digest('hex');
}

/** ¿La cuenta del archivo (p. ej. `65507301604`) es esta cuenta (`account_label` = `1604`)? */
export function cuentaCoincide(numeroEnArchivo: string, accountLabel: string): boolean {
  const n = numeroEnArchivo.replace(/\D/g, '');
  const l = accountLabel.replace(/\D/g, '');
  return l.length >= 3 && n.endsWith(l);
}

@Injectable()
export class EstadoDeCuentaService {
  private readonly logger = new Logger(EstadoDeCuentaService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
  ) {}

  private decodificar(body: SubirEstadoDeCuentaBody): Buffer {
    const b64 = String(body?.file_base64 || '').replace(/^data:[^,]*,/, '');
    const buf = Buffer.from(b64, 'base64');
    if (!buf.length) throw new BadRequestException('archivo vacío');
    return buf;
  }

  /**
   * Último saldo conocido ANTES del primer día del archivo: primero el banco, si no, el libro.
   * `[PGP.218]` La regla vive en `saldosConocidos` (la usa también el Calendario de pagos): un primitivo, no dos.
   */
  private async saldoConocido(trx: Knex.Transaction, cuentaId: string, antesDe: string): Promise<number | null> {
    return (await saldosConocidos(trx, [cuentaId], antesDe)).get(cuentaId)?.saldo ?? null;
  }

  /**
   * `[CB.100]` Un archivo sin saldo por renglón (el histórico .xlsx de BBVA) se ancla en la descarga del banco ya
   * guardada de la cuenta: el saldo con que abre el archivo que trae su día más viejo, lo guardado en los días que
   * trae el histórico y el cierre del libro antes de lo que entraría. La regla vive en `anclarHistorico`.
   */
  private async anclarHistoricoEn(trx: Knex.Transaction, cuentaId: string, movimientos: readonly MovimientoBanco[]): Promise<HistoricoAnclado> {
    const fechas = movimientos.map((m) => m.fecha).sort();
    const desde = fechas[0], hasta = fechas[fechas.length - 1];
    const primero = await trx('finance.bank_statement_lines as l').join('finance.bank_statement_files as f', 'f.id', 'l.file_id')
      .where('l.bank_account_id', cuentaId).orderBy([{ column: 'l.movement_date' }, { column: 'f.created_at' }])
      .first(trx.raw("to_char(l.movement_date, 'YYYY-MM-DD') as fecha"), 'f.opening_balance', 'f.file_name', 'f.balance_ok') as
      { fecha: string; opening_balance: string; file_name: string | null; balance_ok: boolean } | undefined;
    const ultimo = await trx('finance.bank_statement_lines').where({ bank_account_id: cuentaId })
      .first(trx.raw("to_char(max(movement_date), 'YYYY-MM-DD') as fecha")) as { fecha: string | null } | undefined;
    const guardados = (await trx('finance.bank_statement_lines').where({ bank_account_id: cuentaId }).whereBetween('movement_date', [desde, hasta])
      .select(trx.raw("to_char(movement_date, 'YYYY-MM-DD') as fecha"), 'amount_in', 'amount_out'))
      .map((g: { fecha: string; amount_in: string; amount_out: string }) => ({ fecha: g.fecha, abono_centavos: Math.round(Number(g.amount_in) * 100), cargo_centavos: Math.round(Number(g.amount_out) * 100) }));
    const ancla = primero ? { fecha: primero.fecha, saldo_centavos: Math.round(Number(primero.opening_balance) * 100), archivo: primero.file_name, cuadra: primero.balance_ok === true } : null;
    // El testigo de la entrada: el cierre de la cuenta antes del primer día que entraría (sólo si algo entra).
    const testigo = ancla && desde < ancla.fecha ? await testigoDeEntrada(trx, cuentaId, desde) : null;
    return anclarHistorico({
      movimientos, guardados, ancla, ultimo_guardado: ultimo?.fecha ?? null,
      testigo: testigo ? { fecha: testigo.fecha, saldo_centavos: Math.round(testigo.saldo * 100) } : null,
    });
  }

  private async revisarEn(trx: Knex.Transaction, leido: EstadoDeCuentaLeido, body: SubirEstadoDeCuentaBody, sha1: string): Promise<RevisionEstadoDeCuenta & { _lineas: LineaRevisada[] }> {
    const motivos: string[] = [];
    const ctl = leido.control;
    const desde = leido.movimientos[0]?.fecha ?? null;
    const hasta = leido.movimientos[leido.movimientos.length - 1]?.fecha ?? null;
    const inicial = ctl ? pesos(ctl.saldo_inicial_centavos) : null;

    const cuentasDelBanco: { id: string; alias: string | null; account_label: string }[] = await trx('finance.bank_accounts')
      .where({ bank: BANCO_EN_CUENTAS[leido.banco], kind: 'bank', active: true })
      .select('id', 'alias', 'account_label').orderBy('account_label');
    const candidatas: CuentaCandidata[] = [];
    if (desde) {
      for (const c of cuentasDelBanco) {
        const saldo = await this.saldoConocido(trx, c.id, desde);
        candidatas.push({ id: c.id, alias: c.alias || c.account_label, saldo_conocido: saldo, coincide: saldo !== null && inicial !== null && Math.round(saldo * 100) === Math.round(inicial * 100) });
      }
    }

    let cuenta: { id: string; alias: string } | null = null;
    let como: ComoSeFijoLaCuenta | null = null;
    if (leido.cuenta) {
      const enArchivo = cuentasDelBanco.filter((c) => cuentaCoincide(leido.cuenta!, c.account_label));
      if (enArchivo.length !== 1) motivos.push(`la cuenta del archivo (${leido.cuenta}) no corresponde a una sola cuenta ${BANCO_EN_CUENTAS[leido.banco]} registrada`);
      else {
        cuenta = { id: enArchivo[0].id, alias: enArchivo[0].alias || enArchivo[0].account_label };
        como = 'en_archivo';
        if (body.bank_account_id && body.bank_account_id !== cuenta.id) motivos.push(`el archivo es de la cuenta ${cuenta.alias}, no de la elegida`);
      }
    } else if (body.bank_account_id) {
      const elegida = cuentasDelBanco.find((c) => c.id === body.bank_account_id);
      if (!elegida) motivos.push(`la cuenta elegida no es una cuenta ${BANCO_EN_CUENTAS[leido.banco]} activa: el archivo es de ${BANCO_EN_CUENTAS[leido.banco]}`);
      else {
        cuenta = { id: elegida.id, alias: elegida.alias || elegida.account_label };
        const cand = candidatas.find((c) => c.id === elegida.id);
        const otraCoincide = candidatas.find((c) => c.coincide && c.id !== elegida.id);
        if (cand?.coincide) como = 'saldo_continuo';
        else if (otraCoincide) motivos.push(`el saldo inicial ($${inicial}) es el último saldo conocido de ${otraCoincide.alias}, no de ${cuenta.alias}`);
        else como = 'sin_testigo';
      }
    } else {
      motivos.push('el archivo no dice de qué cuenta es: elige la cuenta');
    }

    if (!leido.movimientos.length) motivos.push('el archivo no trae movimientos');
    const noLeidos = describirNoLeidos(leido.no_leidos);
    if (noLeidos) motivos.push(noLeidos);
    if (ctl && !ctl.cuadra) motivos.push(`el saldo no encadena en ${ctl.eslabones_rotos.length} renglón(es): falta o sobra algo en la descarga`);
    if (leido.declarado?.coinciden === false) motivos.push('los totales que declara el banco no coinciden con los movimientos leídos');
    const hoy = todayMx();
    const futuros = leido.movimientos.filter((m) => m.fecha > hoy).length;
    if (futuros) motivos.push(`${futuros} movimiento(s) con fecha posterior a hoy`);

    // [CB.100] Sin saldo por renglón (el histórico .xlsx de BBVA): entra sólo lo que ancla la descarga del banco guardada.
    const anclado = leido.saldo_calculado && cuenta && leido.movimientos.length ? await this.anclarHistoricoEn(trx, cuenta.id, leido.movimientos) : null;
    if (anclado) motivos.push(...anclado.motivos);

    const lineas: LineaRevisada[] = !cuenta ? []
      : (anclado ? anclado.nuevos : leido.movimientos).map((m) => ({ m, llave: llaveDeLinea(cuenta!.id, m), existe: false, mismo_que: null }));
    if (cuenta && lineas.length && !anclado) {
      // [BFU.3.4] Ya está guardado si casa por llave (mismo texto) o por huella (día, cargo, abono y saldo): BBVA
      // completa después la referencia de los depósitos y el mismo renglón llega con otro concepto.
      const fechas = lineas.map((l) => l.m.fecha).sort();
      const guardados: RenglonGuardado[] = (await trx('finance.bank_statement_lines')
        .where({ bank_account_id: cuenta.id }).whereBetween('movement_date', [fechas[0], fechas[fechas.length - 1]])
        .select('id', 'line_key', 'concept', 'amount_in', 'amount_out', 'running_balance', trx.raw("to_char(movement_date, 'YYYY-MM-DD') as fecha"))
        .orderBy([{ column: 'movement_date' }, { column: 'seq' }]))
        .map((r: { id: string; line_key: string; concept: string; fecha: string; amount_in: string; amount_out: string; running_balance: string }) =>
          ({ id: r.id, line_key: r.line_key, concept: r.concept, huella: huellaGuardada(r) }));
      const marcas = marcarYaCargados(lineas.map((l) => ({ llave: l.llave, concepto: l.m.concepto, huella: huellaDe(l.m) })), guardados);
      lineas.forEach((l, i) => { l.existe = marcas[i].existe; l.mismo_que = marcas[i].mismo_que; });
    }
    const yaCargados = anclado ? anclado.ya_cargados : lineas.filter((l) => l.existe).length;
    const previo = await trx('finance.bank_statement_files').where({ file_sha1: sha1 }).first('id', 'created_at', 'created_by');
    // [CB.100] Del histórico, el archivo guardado describe SÓLO lo que entra: su rango, saldos y totales son los de lo
    // anclado (lo demás ya lo describe la descarga .exp). Así el cuadre entre archivos lo encadena con la descarga.
    const entra = anclado?.nuevos ?? [];
    const suma = (k: 'abono_centavos' | 'cargo_centavos') => pesos(entra.reduce((s, m) => s + m[k], 0));

    return {
      banco: leido.banco, archivo: body.file_name ?? null, cuenta_en_archivo: leido.cuenta, cliente_en_archivo: leido.cliente,
      cuenta, como_se_fijo: como, candidatas,
      desde: entra.length ? entra[0].fecha : desde, hasta: entra.length ? entra[entra.length - 1].fecha : hasta,
      movimientos: leido.movimientos.length, nuevos: anclado ? entra.length : lineas.length ? lineas.length - yaCargados : 0, ya_cargados: yaCargados,
      saldo_inicial: anclado ? (anclado.abre_centavos === null ? null : pesos(anclado.abre_centavos)) : inicial,
      saldo_final: anclado ? (anclado.cierra_centavos === null ? null : pesos(anclado.cierra_centavos)) : ctl ? pesos(ctl.saldo_final_centavos) : null,
      total_abonos: anclado ? suma('abono_centavos') : ctl ? pesos(ctl.abonos_centavos) : 0,
      total_cargos: anclado ? suma('cargo_centavos') : ctl ? pesos(ctl.cargos_centavos) : 0,
      cuadra: anclado ? anclado.cuadra : !!ctl?.cuadra, eslabones_rotos: ctl?.eslabones_rotos ?? [],
      totales_declarados_coinciden: leido.declarado?.coinciden ?? null,
      no_leidos: leido.no_leidos.map(({ linea, motivo }) => ({ linea, motivo })),
      motivos_bloqueo: motivos,
      // [CB.105] Lo que se aceptó a pesar de una discrepancia del banco (el conteo de BanBajío) se dice, no se calla.
      avisos: [...(anclado?.avisos ?? []), ...(leido.declarado?.nota ? [leido.declarado.nota] : [])], puede_confirmar: motivos.length === 0 && !!cuenta && !!como,
      ya_subido: previo ? { archivo_id: previo.id, subido_el: new Date(previo.created_at).toISOString(), subido_por: previo.created_by ?? null } : null,
      _lineas: lineas,
    };
  }

  private async leer(buf: Buffer): Promise<EstadoDeCuentaLeido> {
    let leido: EstadoDeCuentaLeido | null;
    try { leido = await leerEstadoDeCuenta(buf); } catch { throw new BadRequestException('no se pudo leer el archivo'); }
    if (!leido) throw new BadRequestException(`formato no reconocido: no es una descarga de Santander, Banorte, BBVA, BanBajío ni Banamex (el archivo ${describirArchivo(buf)})`);
    return leido;
  }

  /** Paso 1: qué entraría, sin escribir nada. */
  async revisar(body: SubirEstadoDeCuentaBody): Promise<RevisionEstadoDeCuenta> {
    this.tenantCtx.requireTenantId();
    const buf = this.decodificar(body);
    const sha1 = crypto.createHash('sha1').update(buf).digest('hex');
    const leido = await this.leer(buf);
    const { _lineas, ...rev } = await this.tk.run((trx) => this.revisarEn(trx, leido, body, sha1));
    void _lineas;
    return rev;
  }

  /** Paso 2: escribe el archivo y sus renglones nuevos. El mismo archivo dos veces no duplica nada. */
  async confirmar(body: SubirEstadoDeCuentaBody, actor?: string): Promise<RevisionEstadoDeCuenta & { archivo_id: string; ya_existia: boolean }> {
    const tenantId = this.tenantCtx.requireTenantId();
    const buf = this.decodificar(body);
    const sha1 = crypto.createHash('sha1').update(buf).digest('hex');
    const leido = await this.leer(buf);
    return this.tk.run(async (trx) => {
      const { _lineas, ...rev } = await this.revisarEn(trx, leido, body, sha1);
      if (rev.ya_subido) return { ...rev, archivo_id: rev.ya_subido.archivo_id, ya_existia: true };
      if (rev.como_se_fijo === 'sin_testigo' && body.aceptar_sin_testigo !== true) {
        throw new BadRequestException({ message: 'el estado de cuenta no se puede guardar', motivos: [`no hay con qué comprobar que el archivo es de ${rev.cuenta?.alias}: confírmalo antes de guardar`] });
      }
      if (!rev.puede_confirmar || !rev.cuenta || !rev.como_se_fijo || !rev.desde || !rev.hasta || rev.saldo_inicial === null || rev.saldo_final === null) {
        throw new BadRequestException({ message: 'el estado de cuenta no se puede guardar', motivos: rev.motivos_bloqueo });
      }
      const [archivo] = await trx('finance.bank_statement_files').insert({
        tenant_id: tenantId, bank_account_id: rev.cuenta.id, bank: rev.banco, file_name: body.file_name ?? null, file_sha1: sha1,
        date_from: rev.desde, date_to: rev.hasta, lines_in_file: rev.movimientos, lines_new: rev.nuevos,
        opening_balance: rev.saldo_inicial, closing_balance: rev.saldo_final, total_in: rev.total_abonos, total_out: rev.total_cargos,
        balance_ok: rev.cuadra, declared_ok: rev.totales_declarados_coinciden, account_check: rev.como_se_fijo,
        created_by: actor ?? null, updated_by: actor ?? null,
      }).returning('id');
      const archivoId = (archivo?.id ?? archivo) as string;
      const filas = _lineas.map((l, seq) => ({ ...l, seq })).filter((l) => !l.existe).map(({ m, llave, seq }) => ({
        tenant_id: tenantId, file_id: archivoId, bank_account_id: rev.cuenta!.id, line_no: m.linea, seq,
        movement_date: m.fecha, movement_time: m.hora, concept: m.concepto,
        amount_in: pesos(m.abono_centavos), amount_out: pesos(m.cargo_centavos), running_balance: pesos(m.saldo_centavos),
        reference: m.referencia, tracking_key: m.clave_rastreo, counterparty_account: m.contraparte_cuenta,
        counterparty_rfc: m.contraparte_rfc, counterparty_name: m.contraparte_nombre, raw_line: m.texto_original,
        line_key: llave, created_by: actor ?? null, updated_by: actor ?? null,
      }));
      let insertadas = 0;
      const completados = await this.completarConceptos(trx, rev.cuenta.id, _lineas, actor);
      for (let i = 0; i < filas.length; i += 500) {
        const r = await trx('finance.bank_statement_lines').insert(filas.slice(i, i + 500))
          .onConflict(['tenant_id', 'bank_account_id', 'line_key']).ignore().returning('id');
        insertadas += r.length;
      }
      // [CAU.1.7] Entraron abonos: el worker mira si hay cobros de clientes por registrar sin clic. Dentro de la
      // transacción: Postgres entrega el aviso sólo si lo guardado se confirma.
      const abonos = filas.filter((f) => Number(f.amount_in) > 0).length;
      if (insertadas && abonos) await avisarCobrosClientes(trx, { abonos });
      if (insertadas !== rev.nuevos) {
        await trx('finance.bank_statement_files').where({ id: archivoId }).update({ lines_new: insertadas, updated_at: trx.fn.now() });
      }
      this.logger.log(`[CB.58] ${rev.banco} ${rev.cuenta.alias} ${rev.desde}..${rev.hasta}: ${insertadas} nuevos de ${rev.movimientos} (${rev.como_se_fijo}), ${completados} con la referencia completada`);
      // [CB.60b] Si la cuenta ya usa el banco, lo nuevo entra a los movimientos de Bancos en la misma transacción.
      const desdeBanco = await this.bancoDesde(trx, rev.cuenta.id);
      const alimentado = desdeBanco ? await this.alimentarDesdeElBanco(trx, tenantId, rev.cuenta.id, desdeBanco, actor) : null;
      return { ...rev, nuevos: insertadas, ya_cargados: rev.movimientos - insertadas, archivo_id: archivoId, ya_existia: false, alimentado };
    });
  }

  /**
   * `[BFU.3.4]` El renglón que ya estaba guardado con un concepto más corto (BBVA agrega la referencia días después)
   * toma el concepto completo, en la descarga y en su movimiento de Bancos si la cuenta ya usa el banco. La llave no
   * cambia: es la identidad del renglón (y la del movimiento, `banco:` + llave). Si el movimiento no tenía sucursal y
   * la referencia nueva la da el catálogo, se la pone. Si el texto nuevo NO extiende al guardado, no se toca.
   */
  private async completarConceptos(trx: Knex.Transaction, cuentaId: string, lineas: readonly LineaRevisada[], actor?: string): Promise<number> {
    const aCompletar = lineas.filter((l) => l.mismo_que && completaElConcepto(l.mismo_que.concept, l.m.concepto));
    if (!aCompletar.length) return 0;
    const catalogo = new Map<string, string>((await trx('finance.bank_branch_keys').where({ bank_account_id: cuentaId, active: true })
      .select('key_type', 'key_value', 'sucursal')).map((k: { key_type: string; key_value: string; sucursal: string }) => [`${k.key_type}|${k.key_value}`, k.sucursal]));
    for (const l of aCompletar) {
      const g = l.mismo_que!;
      await trx('finance.bank_statement_lines').where({ id: g.id }).update({
        concept: l.m.concepto, reference: l.m.referencia, raw_line: l.m.texto_original, updated_by: actor ?? null, updated_at: trx.fn.now(),
      });
      const suc = sucursalDelCatalogo({ amount_in: pesos(l.m.abono_centavos), concepto: l.m.concepto, referencia: l.m.referencia }, catalogo);
      await trx('finance.bank_movements').where({ bank_account_id: cuentaId, client_uuid: `banco:${g.line_key}` }).whereNull('deleted_at')
        .update({ concept: l.m.concepto, ...(suc ? { sucursal: trx.raw('coalesce(sucursal, ?)', [suc.sucursal]) } : {}), updated_at: trx.fn.now() });
    }
    return aCompletar.length;
  }

  /**
   * Lo que ya se subió (del más reciente al más viejo, con tope declarado) y, aparte y SIN tope, hasta
   * dónde llega cada cuenta de banco activa: el resumen no puede salir de una lista recortada.
   */
  async archivos(limit = 100): Promise<ArchivosDelBanco> {
    this.tenantCtx.requireTenantId();
    const tope = Math.min(Math.max(1, limit), 500);
    return this.tk.run(async (trx) => {
      const archivos = await trx('finance.bank_statement_files as f')
        .join('finance.bank_accounts as a', 'a.id', 'f.bank_account_id')
        .select('f.id', 'f.bank_account_id', 'f.bank', 'a.alias', 'a.account_label', 'f.file_name',
          // La fecha como texto: sin setTypeParser, un `date` llega como Date y el JSON lo corre de día.
          trx.raw("to_char(f.date_from, 'YYYY-MM-DD') as date_from"), trx.raw("to_char(f.date_to, 'YYYY-MM-DD') as date_to"),
          'f.lines_in_file', 'f.lines_new', 'f.opening_balance', 'f.closing_balance', 'f.total_in', 'f.total_out',
          'f.balance_ok', 'f.declared_ok', 'f.account_check', 'f.created_at', 'f.created_by')
        .orderBy('f.created_at', 'desc').limit(tope);
      const [{ n }] = await trx('finance.bank_statement_files').count('* as n');
      const conLector = Object.values(BANCO_EN_CUENTAS);
      const cuentas = await trx('finance.bank_accounts as a')
        .leftJoin('finance.bank_statement_files as f', 'f.bank_account_id', 'a.id')
        .where({ 'a.kind': 'bank', 'a.active': true })
        .groupBy('a.id', 'a.bank', 'a.alias', 'a.account_label')
        .select('a.id', 'a.bank', trx.raw('coalesce(a.alias, a.account_label) as alias'),
          trx.raw("to_char(max(f.date_to), 'YYYY-MM-DD') as hasta"), trx.raw('max(f.created_at) as ultima_subida'),
          trx.raw('count(f.id)::int as archivos'),
          trx.raw("count(f.id) FILTER (WHERE f.account_check = 'sin_testigo')::int as sin_testigo"))
        .orderBy('alias');
      // [BFU.1.3] Lo que se aceptó «sin testigo» se prueba después por la cadena de saldos (VERDAD §39.3), sobre
      // TODOS los archivos de esas cuentas (no sobre la lista recortada) y lo que la cuenta tuvo en el libro.
      const { prueba, cuentaDe } = await this.probarPorCadena(trx);
      return {
        archivos: (archivos as { id: string }[]).map((a) => ({ ...a, cuenta_probada: prueba.get(a.id) ?? null })),
        total: Number(n), tope,
        cuentas: cuentas.map((c: { id: string; bank: string; alias: string; hasta: string | null; ultima_subida: string | null; archivos: number; sin_testigo: number }) => {
          // ⛔ Array.from, NO spread: webpack baja `[...map.entries()]` a `[iterador]` y el conteo saldría mal.
          const porCadena = Array.from(prueba.entries()).filter(([id, p]) => p === 'cadena' && cuentaDe.get(id) === c.id).length;
          // `sin_testigo` sigue diciendo «sin poder comprobar la cuenta»: ahora cuenta sólo los que tampoco prueba la cadena.
          return { ...c, sin_testigo: Math.max(0, c.sin_testigo - porCadena), por_cadena: porCadena, con_lector: conLector.includes(c.bank) };
        }),
      };
    });
  }

  /**
   * `[BFU.1.3]` Prueba por la cadena de saldos los archivos aceptados sin testigo. Sólo lee; si no hay ninguno, no
   * consulta nada más. Ventana: los 7 días previos al primer archivo sin testigo de cada cuenta.
   */
  private async probarPorCadena(trx: Knex.Transaction): Promise<{ prueba: Map<string, ComoSeComproboLaCuenta>; cuentaDe: Map<string, string> }> {
    const cuentas = (await trx('finance.bank_statement_files').where('account_check', 'sin_testigo')
      .groupBy('bank_account_id').select('bank_account_id', trx.raw("to_char(min(date_from) - 7, 'YYYY-MM-DD') as desde"))) as { bank_account_id: string; desde: string }[];
    if (!cuentas.length) return { prueba: new Map(), cuentaDe: new Map() };
    const ids = cuentas.map((c) => c.bank_account_id);
    const desde = cuentas.map((c) => c.desde).sort()[0];
    const archivos = (await trx('finance.bank_statement_files').whereIn('bank_account_id', ids)
      .select('id', 'bank_account_id', 'account_check', trx.raw("to_char(date_from, 'YYYY-MM-DD') as date_from"), 'opening_balance')) as
      { id: string; bank_account_id: string; account_check: ArchivoEnCadena['check']; date_from: string; opening_balance: string | number }[];
    const lineas = (await trx('finance.bank_statement_lines').whereIn('bank_account_id', ids).where('movement_date', '>=', desde)
      .select('file_id', 'bank_account_id', trx.raw("to_char(movement_date, 'YYYY-MM-DD') as fecha"), 'running_balance')) as
      { file_id: string; bank_account_id: string; fecha: string; running_balance: string | number }[];
    // El libro (lo que no entró del banco): sólo renglones con saldo, en la misma ventana.
    const libro = (await trx('finance.bank_movements').whereIn('bank_account_id', ids).where('movement_date', '>=', desde)
      .whereNull('deleted_at').whereNotNull('running_balance').where((q) => q.whereNull('sync_source').orWhereNot('sync_source', 'banco'))
      .select('bank_account_id', trx.raw("to_char(movement_date, 'YYYY-MM-DD') as fecha"), 'running_balance')) as
      { bank_account_id: string; fecha: string; running_balance: string | number }[];
    // La cuenta de cada archivo, para contar por cuenta sin otra consulta (local: el servicio es único para todas las peticiones).
    const cuentaDe = new Map(archivos.map((a) => [a.id, a.bank_account_id] as const));
    const prueba = probarCuentasPorCadena(
      archivos.map((a) => ({ id: a.id, cuenta: a.bank_account_id, check: a.account_check, desde: a.date_from, apertura: Number(a.opening_balance) })),
      [
        ...lineas.map((l) => ({ archivo: l.file_id, cuenta: l.bank_account_id, fecha: l.fecha, saldo: Number(l.running_balance) })),
        ...libro.map((m) => ({ archivo: null, cuenta: m.bank_account_id, fecha: m.fecha, saldo: Number(m.running_balance) })),
      ],
    );
    return { prueba, cuentaDe };
  }

  /**
   * `[CB.60]` Cada cuenta con descarga, contra el libro, día por día (ver `contra-el-libro.ts`). Sólo lee.
   * La ventana va por la fecha del movimiento (últimos `dias`); el libro se lee 3 días más atrás
   * porque el pareo con fecha distinta lo necesita.
   */
  async contraElLibro(dias = 45, hoy = todayMx()): Promise<{ desde: string; cuentas: CuentaComparada[] }> {
    this.tenantCtx.requireTenantId();
    const desde = this.ventana(dias, hoy);
    return this.tk.run(async (trx) => ({ desde, cuentas: await this.compararEn(trx, desde, undefined, undefined, hoy) }));
  }

  private ventana(dias: number, hoy: string): string {
    const n = Math.min(Math.max(1, Math.trunc(dias) || 45), 120);
    const d = new Date(`${hoy}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - n);
    return d.toISOString().slice(0, 10);
  }

  /**
   * `[CB.73]` **El cuadre**: cada cuenta de banco activa con el cuadre de su descarga (ver `cuadre-de-la-descarga.ts`),
   * desde cuándo usa el banco y, para la confirmación, la sucursal que se aprendió del historial del libro. Sólo lee.
   * Reemplaza a «contra el libro» como lo que decide si una cuenta puede usar el banco (Edgar, 2026-11-17).
   */
  async cuadre(hoy = todayMx()): Promise<{ cuentas: CuentaEnCuadre[] }> {
    this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      const conBanco = await this.conColumnaBanco(trx);
      const activas: { id: string; alias: string; banco_desde: string | null }[] = await trx('finance.bank_accounts')
        .where({ kind: 'bank', active: true })
        .select('id', trx.raw('coalesce(alias, account_label) as alias'),
          trx.raw(conBanco ? "to_char(statement_source_since, 'YYYY-MM-DD') as banco_desde" : 'null::text as banco_desde'))
        .orderByRaw('coalesce(alias, account_label)');
      const cuadres = await this.cuadreDe(trx, activas.map((a) => a.id), hoy);
      const comparadas = new Map((await this.compararEn(trx, this.ventana(45, hoy), undefined, undefined, hoy)).map((c) => [c.id, c]));
      return {
        cuentas: activas.map((a) => ({
          id: a.id, alias: a.alias, banco_desde: a.banco_desde,
          cuadre: cuadres.get(a.id) ?? cuadreDeLaDescarga([], [], null, hoy),
          sucursales: comparadas.get(a.id)?.sucursales ?? null,
        })),
      };
    });
  }

  /**
   * `[CB.73]` El cuadre de la descarga por cuenta: sus archivos (con el saldo con que abre y cierra cada uno), los saldos
   * de sus renglones y el testigo de la entrada = el cierre de la cuenta el último día ANTES de su primer renglón (lo
   * que la cuenta traía, reconstruido por la cadena de saldos; sin contar lo que metió el propio banco).
   */
  private cuadreDe(trx: Knex.Transaction, ids: readonly string[], hoy: string): Promise<Map<string, CuadreDeLaDescarga>> {
    return cuadresDeLaDescarga(trx, ids, hoy);
  }

  /** `[CB.60b]` ¿Existe ya la columna? La API puede desplegarse antes que la migración: sin columna, nada usa el banco. */
  private async conColumnaBanco(trx: Knex.Transaction): Promise<boolean> {
    return trx.schema.withSchema('finance').hasColumn('bank_accounts', 'statement_source_since');
  }

  /** `[CB.60b]` Desde qué día manda el banco en la cuenta (`null` = sigue con el libro). */
  private async bancoDesde(trx: Knex.Transaction, cuentaId: string): Promise<string | null> {
    if (!(await this.conColumnaBanco(trx))) return null;
    const r = await trx('finance.bank_accounts').where({ id: cuentaId })
      .first(trx.raw("to_char(statement_source_since, 'YYYY-MM-DD') as desde"));
    return (r as { desde: string | null } | undefined)?.desde ?? null;
  }

  /**
   * La descarga contra el libro, por cuenta. `soloCuenta` + `mapa`: para «usar el banco», que necesita lo que
   * se aprendió de la sucursal. ⛔ El lado libro EXCLUYE lo que el propio banco alimentó (`sync_source = 'banco'`):
   * comparar el banco contra sí mismo daría «cuadra» siempre.
   */
  private async compararEn(trx: Knex.Transaction, desde: string, soloCuenta?: string, mapa?: MapaDeSucursal, hoy = todayMx()): Promise<CuentaComparada[]> {
    const banco = await trx('finance.bank_statement_lines')
      .where('movement_date', '>=', desde)
      .modify((q) => { if (soloCuenta) q.where('bank_account_id', soloCuenta); })
      .select('id', 'bank_account_id', trx.raw("to_char(movement_date, 'YYYY-MM-DD') as fecha"), 'amount_in', 'amount_out', 'running_balance', 'concept as concepto', 'reference as referencia');
    const ids: string[] = Array.from(new Set((banco as { bank_account_id: string }[]).map((b) => b.bank_account_id)));
    if (!ids.length) return [];
    // [CB.61] Cada renglón del libro trae su categoría y el documento de Kepler con que casó (el de
    // mayor importe), con la entidad del documento: con eso se clasifica el renglón del banco sin M/C.
    // La entidad vive en la vista derivada del ODS; sin ODS (CI, desarrollo) la vista no la tiene y
    // va nula: el renglón pierde la señal de proveedor/nómina, no la consulta.
    // [BFU.2.10] La entidad y el nombre congelado del documento, del mismo primitivo que usa el motor al categorizar.
    const { entidad, beneficiario } = await columnasDelDocumento(trx);
    const libro = await trx('finance.bank_movements as bm')
      .leftJoin('finance.movement_categories as mc', 'mc.id', 'bm.category_id')
      .joinRaw(`left join lateral (
          select r.kepler_doc_tipo as doc_tipo, ${entidad} as entidad, ${beneficiario} as beneficiario
            from finance.bank_recon_matches r where r.bank_movement_id = bm.id
           order by r.kepler_amount desc limit 1) k on true`)
      .whereIn('bm.bank_account_id', ids).whereNull('bm.deleted_at').whereNot('bm.sync_source', 'banco')
      .andWhere('bm.movement_date', '>=', trx.raw("?::date - 3", [desde]))
      .select('bm.id', 'bm.bank_account_id', trx.raw("to_char(bm.movement_date, 'YYYY-MM-DD') as fecha"), 'bm.amount_in', 'bm.amount_out',
        'bm.running_balance', 'bm.concept as concepto', 'mc.code as categoria', 'k.doc_tipo', 'k.entidad', 'k.beneficiario', 'bm.sucursal');
    const reglaDelLibro = await this.reglaDelLibro(trx);
    const clasificar: ClasificarSinLibro = (b, par) => clasificarRenglon(
      { amount_in: b.amount_in, amount_out: b.amount_out, concepto: b.concepto, doc_tipo: par.doc_tipo, entidad: par.entidad, beneficiario: par.beneficiario }, reglaDelLibro);
    const conBanco = await this.conColumnaBanco(trx);
    const cuentas = new Map<string, { alias: string; banco_desde: string | null }>((await trx('finance.bank_accounts').whereIn('id', ids)
      .select('id', trx.raw('coalesce(alias, account_label) as alias'),
        trx.raw(conBanco ? "to_char(statement_source_since, 'YYYY-MM-DD') as banco_desde" : 'null::text as banco_desde')))
      .map((a: { id: string; alias: string; banco_desde: string | null }) => [a.id, { alias: a.alias, banco_desde: a.banco_desde }]));
    const de = (rows: (RenglonComparable & { bank_account_id: string })[], id: string) => rows.filter((r) => r.bank_account_id === id);
    // [CB.60b] Una cuenta que ya usa el banco se compara sólo hasta el día anterior a `banco_desde`: desde ahí el
    // libro ya no entra, y juzgar esos días los pintaría «sin libro» para siempre. La cuenta sigue en la lista con su fecha.
    // [CB.73] Esta comparación ya NO decide si la cuenta puede usar el banco (eso es el cuadre): queda para aprender la
    // sucursal del historial del libro al pasarla.
    return ids.map((id) => {
      const bd = cuentas.get(id)?.banco_desde ?? null;
      return {
        id, alias: cuentas.get(id)?.alias ?? id, banco_desde: bd,
        ...compararContraElLibro(de(banco, id), de(libro, id), clasificar, id === soloCuenta ? mapa : undefined, bd),
      };
    }).sort((a, b) => a.alias.localeCompare(b.alias));
  }

  private async reglaDelLibro(trx: Knex.Transaction): Promise<(concepto: string) => string> {
    return leerReglaDelLibro(trx);
  }

  /**
   * `[CB.60b]` **Usar el banco** en una cuenta (decisiones firmadas por Edgar, 2026-11-11: la decide una persona).
   * Desde `[CB.73]` (Edgar, 2026-11-17: «usar cuadre en vez del libro») sólo si **la descarga cuadra**: sigue de
   * punta a punta por saldos y abre en el saldo con que la cuenta cerró antes. El banco manda desde el PRIMER día de
   * la descarga. Ya no cuenta ni la racha de días contra el libro (CB.60b) ni el último día del libro (CB.67). En UNA transacción:
   *  1. guarda el catálogo de llaves → sucursal aprendido del historial del libro, confirmado por quien pulsa;
   *  2. desde el primer día de la descarga, marca borrados los renglones del LIBRO de la cuenta (el banco trae
   *     esos días completos) — lo anterior no se toca;
   *  3. mete a `bank_movements` los renglones de la descarga desde ese día, con categoría y sucursal;
   *  4. fija `statement_source_since`: de ahí en adelante cada descarga guardada entra sola, y la carga del
   *     libro ignora esa cuenta desde esa fecha (y lo dice).
   */
  async usarElBanco(cuentaId: string, actor?: string, hoy = todayMx()): Promise<UsoDelBanco> {
    const tenantId = this.tenantCtx.requireTenantId();
    if (!cuentaId) throw new BadRequestException('bank_account_id requerido');
    if (!actor) throw new BadRequestException('usar el banco lo decide una persona: falta quién');
    return this.tk.run(async (trx) => {
      if (!(await this.conColumnaBanco(trx))) throw new BadRequestException('falta aplicar la migración CB.60b (usar el banco)');
      const cuenta = await trx('finance.bank_accounts').where({ id: cuentaId, kind: 'bank' })
        .first('id', trx.raw('coalesce(alias, account_label) as alias'), trx.raw("to_char(statement_source_since, 'YYYY-MM-DD') as desde"));
      if (!cuenta) throw new BadRequestException('la cuenta no existe o no es de banco');
      if (cuenta.desde) return { cuenta: cuenta.alias, desde: cuenta.desde, ya_estaba: true, llaves: 0, libro_borrados: 0, ...SIN_ALIMENTAR, religados: 0, sin_religar: [] };
      // La sucursal se aprende del historial del libro (la S de los renglones que casan con el banco).
      const mapa = new MapaDeSucursal();
      await this.compararEn(trx, this.ventana(120, hoy), cuentaId, mapa, hoy);
      // [CB.73] Lo que decide es el cuadre de la descarga, no el libro.
      const cuadre = (await this.cuadreDe(trx, [cuentaId], hoy)).get(cuentaId);
      const desde = cuadre?.cuadra ? cuadre.desde : null;
      if (!desde) {
        throw new BadRequestException({ message: `${cuenta.alias} todavía no puede usar el banco`,
          motivos: [cuadre?.motivo ?? 'la cuenta no tiene descarga subida'] });
      }
      const llaves = mapa.llavesPuras();
      for (let i = 0; i < llaves.length; i += 500) {
        await trx('finance.bank_branch_keys').insert(llaves.slice(i, i + 500).map((k) => ({
          tenant_id: tenantId, bank_account_id: cuentaId, key_type: k.tipo, key_value: k.valor, sucursal: k.sucursal, seen: k.veces,
          confirmed_by: actor, created_by: actor, updated_by: actor,
        })));
      }
      // [BFU.2.5] Antes de borrar: lo que está colgado de los renglones del libro que se van a reemplazar.
      const conLigas = await leerLigasDelLibro(trx, cuentaId, desde);
      const libroBorrados = await trx('finance.bank_movements')
        .where({ bank_account_id: cuentaId }).where('movement_date', '>=', desde)
        .whereIn('sync_source', ['upload', 'sheet']).whereRaw("client_uuid NOT LIKE 'whatsapp:%'").whereNull('deleted_at')
        .update({ deleted_at: trx.fn.now(), recon_status: 'ignored', updated_at: trx.fn.now() });
      await trx('finance.bank_accounts').where({ id: cuentaId })
        .update({ statement_source_since: desde, statement_source_set_by: actor, statement_source_set_at: trx.fn.now(), updated_at: trx.fn.now() });
      const alimentado = await this.alimentarDesdeElBanco(trx, tenantId, cuentaId, desde, actor);
      // [BFU.2.5] Y después de meter el banco: cada liga pasa a su renglón del banco (mismo pareo que la compuerta).
      const religado = await religarAlBanco(trx, cuentaId, desde, conLigas);
      this.logger.log(`[CB.60b] ${cuenta.alias} usa el banco desde ${desde} (por ${actor}): ${llaves.length} llaves, ${libroBorrados} del libro borrados, ${alimentado.metidos} del banco, ${religado.religados} religados, ${religado.sin_pareja.length} sin pareja`);
      return { cuenta: cuenta.alias, desde, ya_estaba: false, llaves: llaves.length, libro_borrados: libroBorrados, ...alimentado,
        religados: religado.religados, sin_religar: religado.sin_pareja };
    });
  }

  /**
   * `[CB.60b]` Los renglones de la descarga de una cuenta, desde `desde`, a `bank_movements`: `sync_source = 'banco'`,
   * `classified_by = 'banco'` (la reclasificación por reglas del libro no los toca), `client_uuid = 'banco:' + line_key`
   * (el mismo renglón no entra dos veces). Categoría del clasificador sin M/C; sucursal del catálogo confirmado.
   * Los renglones en $0.00 no entran (no mueven dinero). Quedan `pending` para la conciliación con Kepler.
   */
  private async alimentarDesdeElBanco(trx: Knex.Transaction, tenantId: string, cuentaId: string, desde: string, actor?: string): Promise<Alimentado> {
    const lineas = await trx('finance.bank_statement_lines').where({ bank_account_id: cuentaId }).where('movement_date', '>=', desde)
      .select(trx.raw("to_char(movement_date, 'YYYY-MM-DD') as fecha"), 'concept', 'reference', 'amount_in', 'amount_out', 'running_balance', 'line_key')
      .orderBy([{ column: 'movement_date' }, { column: 'seq' }]);
    const reglaDelLibro = await this.reglaDelLibro(trx);
    const categorias = new Map<string, string>((await trx('finance.movement_categories').select('id', 'code')).map((r: { id: string; code: string }) => [r.code, r.id]));
    const catalogo = new Map<string, string>((await trx('finance.bank_branch_keys').where({ bank_account_id: cuentaId, active: true })
      .select('key_type', 'key_value', 'sucursal')).map((k: { key_type: string; key_value: string; sucursal: string }) => [`${k.key_type}|${k.key_value}`, k.sucursal]));
    const estados = new Map<string, string>();
    const res: Alimentado = { metidos: 0, en_cero: 0, sin_categoria: 0, sin_sucursal: 0 };
    const filas: Record<string, unknown>[] = [];
    for (const l of lineas as { fecha: string; concept: string; reference: string | null; amount_in: string; amount_out: string; running_balance: string; line_key: string }[]) {
      if (Math.round(Number(l.amount_in) * 100) === 0 && Math.round(Number(l.amount_out) * 100) === 0) { res.en_cero++; continue; }
      const periodo = l.fecha.slice(0, 7);
      if (!estados.has(periodo)) {
        await trx('finance.bank_statements').insert({ tenant_id: tenantId, bank_account_id: cuentaId, period: periodo, source_file: 'banco',
          status: 'imported', imported_at: trx.fn.now(), imported_by: actor ?? null }).onConflict(['tenant_id', 'bank_account_id', 'period']).ignore();
        const st = await trx('finance.bank_statements').where({ bank_account_id: cuentaId, period: periodo }).first('id');
        estados.set(periodo, (st as { id: string }).id);
      }
      const cat = clasificarRenglon({ amount_in: l.amount_in, amount_out: l.amount_out, concepto: l.concept }, reglaDelLibro).categoria;
      const suc = sucursalDelCatalogo({ amount_in: l.amount_in, concepto: l.concept, referencia: l.reference }, catalogo);
      if (cat === 'sin_clasificar') res.sin_categoria++;
      if (!suc) res.sin_sucursal++;
      filas.push({
        tenant_id: tenantId, statement_id: estados.get(periodo), bank_account_id: cuentaId, movement_date: l.fecha,
        category_id: cat === 'sin_clasificar' ? null : categorias.get(cat) ?? null, classified_by: 'banco', sync_source: 'banco',
        sucursal: suc?.sucursal ?? null, concept: l.concept, amount_in: l.amount_in, amount_out: l.amount_out, running_balance: l.running_balance,
        client_uuid: `banco:${l.line_key}`, source_file: 'banco',
      });
    }
    for (let i = 0; i < filas.length; i += 500) {
      const r = await trx('finance.bank_movements').insert(filas.slice(i, i + 500)).onConflict(['tenant_id', 'client_uuid']).ignore().returning('id');
      res.metidos += r.length;
    }
    // ⛔ Array.from, NO spread: webpack baja `[...map.keys()]` a `[iterador]` (feedback_webpack_set_spread_downlevel).
    const periodos = Array.from(estados.keys());
    // [CB.75] El encabezado del periodo (saldos y totales) se deriva de los movimientos: sin esto quedaba vacío y
    // Cuentas, Cuadre 3 vías, ContPAQi y Conciliación leían cero. Se re-deriva aunque no haya entrado nada nuevo: al
    // pasar la cuenta, el libro de esos días se acaba de borrar y los totales cambiaron igual.
    await refrescarEncabezadosDelBanco(trx, cuentaId, periodos);
    // La conciliación con Kepler corre al llegar el dato (CB.53), no al apretar un botón: el aviso sale al confirmar.
    if (res.metidos) await avisarBancos(trx, { origen: 'descarga', cuenta: cuentaId, periodos });
    return res;
  }

}

/** Un renglón del archivo en la revisión: su llave, si ya está guardado y, si lo está con otro concepto, cuál. */
interface LineaRevisada { m: MovimientoBanco; llave: string; existe: boolean; mismo_que: RenglonGuardado | null }

/** `[CB.60b]` Lo que hizo alimentar `bank_movements` desde la descarga. */
export interface Alimentado { metidos: number; en_cero: number; sin_categoria: number; sin_sucursal: number }
const SIN_ALIMENTAR: Alimentado = { metidos: 0, en_cero: 0, sin_categoria: 0, sin_sucursal: 0 };

export interface UsoDelBanco extends Alimentado {
  cuenta: string; desde: string; ya_estaba: boolean; llaves: number; libro_borrados: number;
  /** [BFU.2.5] Renglones del libro cuyas ligas (pagos, confirmaciones, capturas, cliente, categoría manual) pasaron al banco. */
  religados: number;
  /** [BFU.2.5] Los que tenían algo colgado y no tienen pareja en el banco: su liga queda en el renglón reemplazado. */
  sin_religar: Religado['sin_pareja'];
}

export type CuentaComparada = CuentaContraElLibro & { id: string; alias: string; banco_desde: string | null };

/** `[CB.73]` Una cuenta en «Cuadre»: su descarga cuadra o no, desde cuándo usa el banco y lo aprendido de la sucursal. */
export interface CuentaEnCuadre {
  id: string; alias: string; banco_desde: string | null;
  cuadre: CuadreDeLaDescarga;
  /** La sucursal aprendida del historial del libro (para la confirmación); `null` si la cuenta no tiene con qué compararse. */
  sucursales: SucursalesContraElLibro | null;
}
