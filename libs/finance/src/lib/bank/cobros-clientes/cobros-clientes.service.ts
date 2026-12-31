import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import type {
  CobrosClientesDto, CobrosDeClienteDto, CobrosEscritosPorSuiteDto, CobrosSinTimbreDto, CuentaCobrosDeCreditoDto, DepositosSinClienteDto, PagosPendientesDto,
  RegistroCobroClienteDto,
} from '@megadulces/contracts';
import type { Knex } from 'knex';

import { armarSinCliente, asignarCliente, porQueNoSeAsigna } from './asignar-cliente';
import { leerCuentaDelRenglon, leerCuentasConMarca, leerCuentasDeLosDepositos, marcarCuenta, type CuentaDelRenglon } from './asignar-cliente.query';
import {
  armarCobrosClientes, candidatosRepartoSinClic, candidatosSinClic, cobroDelDepositoEnKepler, conRegistro, conReparto, cuentasParaRepartir, facturasDeLaCuenta, facturasParaRepartir, pendientesPorCliente, propuestaDelDeposito, renglonesDeLaCuenta,
} from './cobros-clientes.armado';
import { leerDepositos, leerHechosCobrosClientes } from './cobros-clientes.query';
import { leerCodigosDeCliente, repartirCobro, rfcQueIdentifica, type EleccionDeReparto } from './propuesta-cobro';
import {
  TABLA_ALTAS, bitacoraAltasKnex, catalogoSatKepler, claveDeBancoEnSucursal, formasEnElCatalogo, leerAltasEscritas, leerCobrosEscritos, leerRenglonParaAlta, nombreDeSucursalKepler,
  registrosDelRango,
} from './registrar-cobro.bitacora';
import { cobrosSinTimbre, HORAS_PARA_AVISAR } from './sin-timbre';
import { CobroClienteKeplerAdapter } from './registrar-cobro.kepler';
import { registrarCobroCliente } from './registrar-cobro.motor';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
/** Más de dos meses de depósitos ya no es una bandeja: es un reporte, y lee demasiado. */
const DIAS_MAXIMOS = 62;
/** `[CAU.1.7]` Cuántos días de pagos del banco ve Crédito en el detalle de un cliente. */
const DIAS_DEL_CLIENTE = 30;
/** `[CAU.1.7]` Cuántos días hacia atrás mira la pasada sin clic: lo de la última semana; lo más viejo, con clic. */
const DIAS_SIN_CLIC = 7;

const restarDias = (dia: string, n: number): string => {
  const x = new Date(`${dia}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() - n);
  return x.toISOString().slice(0, 10);
};
const unicos = <T>(xs: readonly T[]): T[] => [...new Set(xs)];

/** Hoy, la hora y el instante, en la hora de México (la de Kepler). */
function ahoraMx(): { hoy: string; hora: string; iso: string } {
  const d = new Date();
  return {
    hoy: new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(d),
    hora: new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Mexico_City', hour: '2-digit', minute: '2-digit', hour12: false }).format(d),
    iso: d.toISOString(),
  };
}

/**
 * `[CAU.1.4]` — **Los cobros de clientes que el banco prueba.** La bandeja sólo lee: la propuesta de cada depósito y lo
 * que la persona ya tecleó en Kepler.
 * `[CAU.1.3]` — **Y el alta de uno**, con su llave (`FINANCE_BANK_COBRO_CLIENTE_REGISTRAR`), su bitácora y el
 * interruptor de la sucursal, que nace apagado. La propuesta la recalcula el servidor; la pantalla sólo dice cuál.
 * Plan: docs/IMPLEMENTACION/FASES/FASE_CAU_COBRANZA_AUTOMATICA.md §3 R1.
 */
@Injectable()
export class CobrosClientesService {
  private readonly logger = new Logger(CobrosClientesService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly kepler: CobroClienteKeplerAdapter,
  ) {}

  async bandeja(desde: string, hasta: string): Promise<CobrosClientesDto> {
    return (await this.bandejaConHechos(desde, hasta)).bandeja;
  }

  /** La bandeja y lo que se leyó para armarla: `pendientes` lo vuelve a usar para saber qué se puede repartir. */
  private async bandejaConHechos(desde: string, hasta: string) {
    if (!FECHA.test(desde) || !FECHA.test(hasta) || desde > hasta) throw new BadRequestException('date_from y date_to: YYYY-MM-DD, en orden');
    const dias = (Date.parse(`${hasta}T12:00:00Z`) - Date.parse(`${desde}T12:00:00Z`)) / 86_400_000;
    if (dias > DIAS_MAXIMOS) throw new BadRequestException(`el rango es de ${DIAS_MAXIMOS} días como máximo`);
    const tenantId = this.tenantCtx.requireTenantId();
    const { hechos, registros, formas, escritas } = await this.tk.run(tenantId, async (trx) => ({
      hechos: await leerHechosCobrosClientes(trx, tenantId, desde, hasta),
      registros: await registrosDelRango(trx, desde, hasta),
      formas: await formasEnElCatalogo(trx),
      escritas: await leerAltasEscritas(trx),
    }));
    const b = armarCobrosClientes(hechos, desde, hasta);
    const activas = new Set(this.kepler.encendidas());
    const formasMedidas = new Set(formas);
    const bandeja: CobrosClientesDto = { ...conRegistro(b, registros, activas, formasMedidas), sin_timbre: cobrosSinTimbre(escritas, new Date()) };
    return { bandeja, hechos, activas, formasMedidas };
  }

  /**
   * `[CAU.1.7]` Los clientes con pagos del banco por registrar (últimos `DIAS_DEL_CLIENTE`), para la lista de Crédito:
   * la bandeja entera, contada por cliente. Tarda lo que la bandeja (3 a 5 s, medido el 2026-12-16): la pantalla la pide
   * aparte y no espera por ella.
   */
  async pendientes(): Promise<PagosPendientesDto> {
    const hasta = ahoraMx().hoy;
    const desde = restarDias(hasta, DIAS_DEL_CLIENTE);
    const { bandeja, hechos, activas, formasMedidas } = await this.bandejaConHechos(desde, hasta);
    const textos = new Map(hechos.depositos.map((d) => [d.line_key, d.textos]));
    const clientes = pendientesPorCliente(bandeja.renglones, (x) => cuentasParaRepartir(x, hechos, textos, activas, formasMedidas));
    return { desde, hasta, dias: DIAS_DEL_CLIENTE, clientes };
  }

  /**
   * `[CAU.1.7]` Los pagos del banco de UN cliente (últimos `DIAS_DEL_CLIENTE`), para su detalle en Crédito. La misma
   * propuesta que la bandeja, leída sólo de lo que toca a ese cliente (ver `RecorteDeHechos`): la bandeja entera tarda
   * de 3 a 5 s y el detalle se abre ~1,300 veces al mes (medido el 2026-12-16).
   */
  async delCliente(sucursal: string, cliente: string): Promise<CobrosDeClienteDto> {
    const suc = String(sucursal ?? '').trim();
    const cli = String(cliente ?? '').trim();
    if (!/^\d{2}$/.test(suc) || !cli || cli.length > 20) throw new BadRequestException('sucursal (2 dígitos) y cliente');
    const hasta = ahoraMx().hoy;
    const desde = restarDias(hasta, DIAS_DEL_CLIENTE);
    const vacio: CobrosDeClienteDto = { sucursal: suc, cliente: cli, desde, hasta, dias: DIAS_DEL_CLIENTE, renglones: [], registro_activo: this.kepler.encendidas().sort(), sin_timbre: [], open_invoices: [] };
    const tenantId = this.tenantCtx.requireTenantId();
    const leido = await this.tk.run(tenantId, async (trx) => {
      const ficha = (await trx.raw(
        `SELECT btrim(c2) AS codigo, nullif(btrim(c10), '') AS rfc FROM kepler_ods.kdud
          WHERE sucursal = ? AND upper(btrim(c2)) = upper(?) LIMIT 1`,
        [suc, cli],
      )).rows[0] as { codigo: string; rfc: string | null } | undefined;
      const escritas = await leerAltasEscritas(trx);
      if (!ficha) return { ficha: null, escritas };
      const rfc = rfcQueIdentifica(ficha.rfc);
      const deposito = { codigo: ficha.codigo, rfc };
      const depositos = await leerDepositos(trx, desde, hasta, deposito);
      if (!depositos.length) return { ficha, escritas };
      // Las fichas de TODOS los códigos y RFC que esos depósitos traen: así «varias cuentas» y «RFC de varios» salen igual.
      const codigos = unicos([ficha.codigo.toUpperCase(), ...depositos.flatMap((d) => leerCodigosDeCliente(d.textos).map((c) => c.codigo))]);
      const rfcs = unicos([rfc, ...depositos.map((d) => rfcQueIdentifica(d.rfc_ordenante))].filter((r): r is string => !!r));
      const importes = unicos(depositos.map((d) => Math.round(Number(d.importe) * 100) / 100));
      return {
        ficha, escritas,
        hechos: await leerHechosCobrosClientes(trx, tenantId, desde, hasta, { deposito, fichas: { codigos, rfcs }, importes }),
        registros: await registrosDelRango(trx, desde, hasta),
        formas: await formasEnElCatalogo(trx),
      };
    });
    const codigo = leido.ficha?.codigo ?? cli;
    const sin_timbre = cobrosSinTimbre(leido.escritas, new Date()).filter((s) => s.sucursal === suc && s.cliente.trim().toUpperCase() === codigo.toUpperCase());
    if (!('hechos' in leido) || !leido.hechos) return { ...vacio, cliente: codigo, sin_timbre };
    const activas = new Set(this.kepler.encendidas());
    const formas = new Set(leido.formas);
    const b = conRegistro(armarCobrosClientes(leido.hechos, desde, hasta), leido.registros, activas, formas);
    // `[CAU.4.5]` Lo que no cuadra con una sola factura se puede repartir aquí, entre sus facturas vivas.
    const renglones = conReparto(renglonesDeLaCuenta(b.renglones, suc, codigo), leido.hechos, suc, codigo, activas, formas);
    return { ...vacio, cliente: codigo, renglones, registro_activo: b.registro_activo, sin_timbre, open_invoices: facturasParaRepartir(leido.hechos, suc, codigo) };
  }

  /** `[CAU.1.6]` Los cobros de la Suite que Kepler no timbró, a las 48 h: lo que cuenta la campana. */
  /**
   * `[CAU.1.8]` «Escritas por la Suite»: lo que la Suite intentó registrar en Kepler en los últimos `dias` (sola o con
   * clic), con lo que pasó, y cuánto del tope de hoy ya se usó. Sólo lee.
   */
  async escritas(dias: number): Promise<CobrosEscritosPorSuiteDto> {
    const n = Math.trunc(Number(dias));
    if (!Number.isFinite(n) || n < 1 || n > DIAS_MAXIMOS) throw new BadRequestException(`dias: de 1 a ${DIAS_MAXIMOS}`);
    const hasta = ahoraMx().hoy;
    const desde = restarDias(hasta, n - 1);
    const tenantId = this.tenantCtx.requireTenantId();
    const cobros = await this.tk.run(tenantId, (trx) => leerCobrosEscritos(trx, desde));
    return { desde, hasta, cobros, hoy: { tope: this.kepler.topeSinClic(), usados: await this.intentosSinClicDeHoy(hasta) }, desde_horas: HORAS_PARA_AVISAR };
  }

  /**
   * `[CAU.8.12]` El grupo «Sin cliente»: los depósitos sin clave ni RFC de las cuentas que reciben cobros de crédito
   * (D-A4), que la conciliación no ligó y la Suite no registró (D-A1), con la propuesta por importe y los cobros
   * iguales de Kepler. Lee lo mismo que la bandeja (3 a 5 s): la pantalla lo pide aparte.
   */
  async sinCliente(desde: string, hasta: string): Promise<DepositosSinClienteDto> {
    if (!FECHA.test(desde) || !FECHA.test(hasta) || desde > hasta) throw new BadRequestException('date_from y date_to: YYYY-MM-DD, en orden');
    const dias = (Date.parse(`${hasta}T12:00:00Z`) - Date.parse(`${desde}T12:00:00Z`)) / 86_400_000;
    if (dias > DIAS_MAXIMOS) throw new BadRequestException(`el rango es de ${DIAS_MAXIMOS} días como máximo`);
    const tenantId = this.tenantCtx.requireTenantId();
    const registro_activo = this.kepler.encendidas().sort();
    const leido = await this.tk.run(tenantId, async (trx) => {
      const marcadas = (await leerCuentasConMarca(trx)).filter((c) => c.desde).length;
      const cuentas = marcadas ? await leerCuentasDeLosDepositos(trx, desde, hasta) : new Map<string, CuentaDelRenglon>();
      if (!cuentas.size) return { marcadas, cuentas, hechos: null, registros: new Map() };
      return { marcadas, cuentas, hechos: await leerHechosCobrosClientes(trx, tenantId, desde, hasta), registros: await registrosDelRango(trx, desde, hasta) };
    });
    if (!leido.hechos) return { desde, hasta, renglones: [], cuentas_marcadas: leido.marcadas, registro_activo, cartera_al: null };
    const renglones = armarSinCliente(leido.hechos, leido.cuentas, new Set(leido.registros.keys()));
    return { desde, hasta, renglones, cuentas_marcadas: leido.marcadas, registro_activo, cartera_al: leido.hechos.cartera_al };
  }

  /** `[CAU.8.12]` Las cuentas del banco con su marca de cobros de crédito (D-A4). */
  async cuentasCobrosDeCredito(): Promise<CuentaCobrosDeCreditoDto[]> {
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(tenantId, (trx) => leerCuentasConMarca(trx));
  }

  /** `[CAU.8.12]` Crédito pone (desde un día) o quita (`null`) la marca de una cuenta. Repetirlo deja lo mismo. */
  async marcarCobrosDeCredito(id: string, since: string | null): Promise<CuentaCobrosDeCreditoDto> {
    const cuentaId = String(id ?? '').trim();
    if (!/^[0-9a-f-]{36}$/i.test(cuentaId)) throw new BadRequestException('La cuenta no es válida');
    if (since !== null && (!FECHA.test(since) || Number.isNaN(Date.parse(`${since}T12:00:00Z`)))) throw new BadRequestException('since: YYYY-MM-DD, o null para quitar la marca');
    if (since !== null && since > ahoraMx().hoy) throw new BadRequestException('La marca no puede empezar en un día que no ha llegado');
    const tenantId = this.tenantCtx.requireTenantId();
    const actor = this.tenantCtx.get()?.userId ?? null;
    return this.tk.run(tenantId, async (trx) => {
      if (!(await marcarCuenta(trx, cuentaId, since, actor))) throw new NotFoundException('La cuenta no existe o no es de banco');
      const c = (await leerCuentasConMarca(trx)).find((x) => x.id === cuentaId);
      if (!c) throw new NotFoundException('La cuenta no existe o no es de banco');
      this.logger.log(`[CAU.8.12] ${c.cuenta}: ${since ? `recibe cobros de crédito desde ${since}` : 'ya no recibe cobros de crédito'} (por ${actor ?? 'nadie'})`);
      return c;
    });
  }

  async sinTimbre(): Promise<CobrosSinTimbreDto> {
    const tenantId = this.tenantCtx.requireTenantId();
    const escritas = await this.tk.run(tenantId, (trx) => leerAltasEscritas(trx));
    return { cobros: cobrosSinTimbre(escritas, new Date()), desde_horas: HORAS_PARA_AVISAR };
  }

  /**
   * `[CAU.1.7]` Sin clic: los depósitos listos de los últimos `DIAS_SIN_CLIC` que nadie ha intentado registrar, de las
   * sucursales con el interruptor sin clic encendido, se registran solos. Uno por uno (una sesión de Kepler a la vez) y
   * por el MISMO motor del botón: busca en Kepler antes de reclamar, y la bitácora por renglón hace que repetirlo no
   * duplique. Lo rechazado o en duda NO se reintenta solo: espera a una persona. Lo que no alcance (Kepler caído, el
   * proceso reiniciado) sigue «listo», con su botón en Crédito, y la pasada siguiente lo vuelve a ver.
   */
  async pasadaSinClic(): Promise<{ apagado: boolean; candidatos: number; cuenta: Record<string, number> }> {
    const cuenta: Record<string, number> = {};
    if (!this.kepler.encendidas().some((s) => this.kepler.sinClic(s))) return { apagado: true, candidatos: 0, cuenta };
    const hasta = ahoraMx().hoy;
    const desde = restarDias(hasta, DIAS_SIN_CLIC);
    const b = await this.bandeja(desde, hasta);
    // Primero lo que cuadra con una factura; después `[CAU.4.6]` lo que la Suite reparte sola. Los dos de lo más viejo a
    // lo más nuevo, y los dos dentro del mismo tope.
    const candidatos: Array<{ key: string; reparto: EleccionDeReparto | null }> = [
      ...candidatosSinClic(b.renglones, (s) => this.kepler.sinClic(s)).map((key) => ({ key, reparto: null })),
      ...(await this.repartosSinClic(desde, hasta)).map((c) => ({ key: c.renglon, reparto: c.eleccion })),
    ];
    // `[CAU.1.8]` El tope del día: lo que la Suite ya intentó sola hoy cuenta, salga como salga. Lo que no cabe se queda
    // «por registrar», con su botón, y entra mañana o con un clic.
    const restan = Math.max(0, this.kepler.topeSinClic() - (candidatos.length ? await this.intentosSinClicDeHoy(hasta) : 0));
    if (candidatos.length > restan) cuenta['tope'] = candidatos.length - restan;
    for (const { key, reparto } of candidatos.slice(0, restan)) {
      let estado: string;
      try {
        estado = (await (reparto ? this.registrar(key, false, 'sin_clic', reparto) : this.registrar(key, false, 'sin_clic'))).estado;
      } catch (e) {
        estado = 'error';
        this.logger.warn(`[CAU.1.7] sin clic ${key}: ${(e as Error).message}`);
      }
      const k = reparto ? `reparto ${estado}` : estado;
      cuenta[k] = (cuenta[k] ?? 0) + 1;
    }
    return { apagado: false, candidatos: candidatos.length, cuenta };
  }

  /**
   * `[CAU.4.6]` Los depósitos que la Suite reparte sola, con su elección. Sólo lee si alguna sucursal tiene encendido el
   * reparto sin clic: con todo apagado no cuesta nada.
   */
  protected async repartosSinClic(desde: string, hasta: string): Promise<Array<{ renglon: string; eleccion: EleccionDeReparto }>> {
    if (!this.kepler.encendidas().some((s) => this.kepler.repartoSinClic(s))) return [];
    const { bandeja, hechos, activas, formasMedidas } = await this.bandejaConHechos(desde, hasta);
    return candidatosRepartoSinClic(bandeja.renglones, hechos, activas, formasMedidas, (s) => this.kepler.repartoSinClic(s));
  }

  /**
   * `[CAU.1.8]` Cuántos registros empezó hoy la Suite sola (sin persona: `created_by` nulo), en todas las sucursales.
   * Cuenta el intento, no el resultado: un rechazado también gastó su lugar del día.
   */
  protected async intentosSinClicDeHoy(hoy: string): Promise<number> {
    const tenantId = this.tenantCtx.requireTenantId();
    return this.tk.run(tenantId, async (trx) => {
      const r = await trx.raw(
        `SELECT count(*)::int AS n FROM ${TABLA_ALTAS}
          WHERE created_by IS NULL AND created_at >= (?::date)::timestamp AT TIME ZONE 'America/Mexico_City'`,
        [hoy],
      );
      return Number(r.rows[0]?.n ?? 0);
    });
  }

  /**
   * `[CAU.1.3]` Registra en Kepler el cobro del depósito `lineKey` (o lo ensaya sin `DocNew`).
   * `[CAU.4.5]` Con `reparto`, el que escogió la persona: el servidor lo rehace con `repartirCobro` y niega lo que no cuadra.
   */
  async registrar(lineKey: string, ensayo: boolean, origen: 'clic' | 'sin_clic' = 'clic', reparto: EleccionDeReparto | null = null): Promise<RegistroCobroClienteDto> {
    const key = String(lineKey ?? '').trim();
    if (!key) throw new BadRequestException('Falta el renglón del banco');
    const tenantId = this.tenantCtx.requireTenantId();
    const usuarioId = this.tenantCtx.get()?.userId ?? null;
    const run = <T>(fn: (trx: Knex.Transaction) => Promise<T>): Promise<T> => this.tk.run(tenantId, fn);

    const leido = await this.tk.run(tenantId, async (trx) => {
      const renglon = await leerRenglonParaAlta(trx, key);
      if (!renglon) return null;
      const hechos = await leerHechosCobrosClientes(trx, tenantId, renglon.fecha, renglon.fecha);
      const base = propuestaDelDeposito(hechos, key);
      if (!base) return null;
      let propuesta = base;
      let negado: string | null = null;
      // `[CAU.4.5]` Un reparto de un depósito que Kepler ya tiene cobrado se niega AQUÍ, no sólo en la pantalla: sería un
      // segundo complemento de pago por el mismo dinero (medido el 2026-12-19: tres, por centavos de redondeo).
      const yaEnKepler = reparto
        ? cobroDelDepositoEnKepler({
          cuentas: [...(base.estado === 'a_mano' ? base.cuentas : []), { sucursal: String(reparto.sucursal ?? '').trim(), cliente: String(reparto.cliente ?? '') }],
          importe: base.importe, fecha_banco: renglon.fecha,
        }, hechos.cobros)
        : null;
      // `[CAU.8.12]` Un depósito sin clave ni RFC: el cliente lo asigna Crédito, sólo con clic (D-A2) y sólo si pasa D-A1
      // aquí, en el servidor: su cuenta recibe cobros de crédito y la conciliación no lo ligó a otro documento.
      const sinCliente = !!reparto && base.estado === 'a_mano' && base.motivo === 'sin_referencia';
      const noSeAsigna = sinCliente ? porQueNoSeAsigna({ base, fecha: renglon.fecha, origen, cuenta: await leerCuentaDelRenglon(trx, key) }) : null;
      if (noSeAsigna) {
        negado = noSeAsigna;
      } else if (yaEnKepler) {
        negado = `Kepler ya tiene este depósito: el cobro ${yaEnKepler.folio} por $${Number(yaEnKepler.total).toFixed(2)}. No se reparte otra vez`;
      } else if (reparto && sinCliente) {
        const deposito = hechos.depositos.find((x) => x.line_key === key);
        const r = asignarCliente(base, deposito?.textos ?? [], reparto, facturasDeLaCuenta(hechos, String(reparto.sucursal ?? '').trim(), String(reparto.cliente ?? '')));
        if (r.ok) propuesta = r.propuesta; else negado = r.motivo;
      } else if (reparto) {
        const deposito = hechos.depositos.find((x) => x.line_key === key);
        const r = repartirCobro(base, deposito?.textos ?? [], reparto, facturasDeLaCuenta(hechos, String(reparto.sucursal ?? '').trim(), String(reparto.cliente ?? '')));
        if (r.ok) propuesta = r.propuesta; else negado = r.motivo;
      }
      const lista = !negado && propuesta.estado === 'lista' ? propuesta : null;
      return {
        renglon, propuesta, negado,
        banco: lista ? await claveDeBancoEnSucursal(trx, renglon.id, lista.sucursal) : null,
        nombreSucursal: lista ? await nombreDeSucursalKepler(trx, lista.sucursal) : null,
        catalogo: lista ? await catalogoSatKepler(trx, lista.sucursal) : { regimenes: {}, formas: {} },
      };
    });
    if (!leido) throw new NotFoundException('Ese depósito no está en la descarga del banco');
    if (leido.negado) {
      this.logger.log(`[CAU.4.5] reparto negado ${key}: ${leido.negado}`);
      return { estado: 'no_listo', folio: null, uuid: null, motivo: leido.negado };
    }
    // Sin clic sólo actúa sobre lo listo de una sucursal con ese interruptor; lo demás ni se intenta (no reclama la bitácora).
    if (origen === 'sin_clic' && (leido.propuesta.estado !== 'lista' || !this.kepler.sinClic(leido.propuesta.sucursal))) {
      return { estado: leido.propuesta.estado === 'lista' ? 'apagado' : 'no_listo', folio: null, uuid: null, motivo: 'sin clic: no aplica' };
    }
    // `[CAU.4.6]` Un reparto sin persona sólo en la sucursal con su interruptor de reparto sin clic.
    if (origen === 'sin_clic' && reparto && leido.propuesta.estado === 'lista' && !this.kepler.repartoSinClic(leido.propuesta.sucursal)) {
      return { estado: 'apagado', folio: null, uuid: null, motivo: 'reparto sin clic: apagado en esta sucursal' };
    }

    const ahora = ahoraMx();
    const r = await registrarCobroCliente(
      { statement_line_id: leido.renglon.id, fecha: leido.renglon.fecha, hora: leido.renglon.hora, propuesta: leido.propuesta, banco: leido.banco, formas: leido.catalogo.formas },
      {
        bitacora: bitacoraAltasKnex(run, tenantId, usuarioId),
        kepler: {
          encendida: (s) => this.kepler.encendida(s),
          vivos: (p) => this.kepler.vivos(p),
          alta: (p, o) => (leido.nombreSucursal
            ? this.kepler.alta(p, o, leido.nombreSucursal, ahora.hoy, leido.catalogo.regimenes)
            : Promise.resolve({ preparada: false as const, motivo: `Sin el nombre de la sucursal ${p.sucursal} en Kepler` })),
        },
        ahora,
      },
      { ensayo },
    );
    this.logger.log(`[CAU.1.3] ${origen === 'sin_clic' ? 'sin clic ' : ''}${ensayo ? 'ensayo ' : ''}${key} → ${r.estado}${r.folio ? ` ${r.folio}` : ''}${r.motivo ? `: ${r.motivo}` : ''}`);
    return { estado: r.estado, folio: r.folio, uuid: r.uuid, motivo: r.motivo };
  }
}
