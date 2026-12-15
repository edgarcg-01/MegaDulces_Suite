import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import type { CobrosClientesDto, CobrosSinTimbreDto, RegistroCobroClienteDto } from '@megadulces/contracts';
import type { Knex } from 'knex';

import { armarCobrosClientes, conRegistro, propuestaDelDeposito } from './cobros-clientes.armado';
import { leerHechosCobrosClientes } from './cobros-clientes.query';
import {
  bitacoraAltasKnex, catalogoSatKepler, claveDeBancoEnSucursal, formasEnElCatalogo, leerAltasEscritas, leerRenglonParaAlta, nombreDeSucursalKepler,
  registrosDelRango,
} from './registrar-cobro.bitacora';
import { cobrosSinTimbre, HORAS_PARA_AVISAR } from './sin-timbre';
import { CobroClienteKeplerAdapter } from './registrar-cobro.kepler';
import { registrarCobroCliente } from './registrar-cobro.motor';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
/** Más de dos meses de depósitos ya no es una bandeja: es un reporte, y lee demasiado. */
const DIAS_MAXIMOS = 62;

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
    return { ...conRegistro(b, registros, new Set(this.kepler.encendidas()), new Set(formas)), sin_timbre: cobrosSinTimbre(escritas, new Date()) };
  }

  /** `[CAU.1.6]` Los cobros de la Suite que Kepler no timbró, a las 48 h: lo que cuenta la campana. */
  async sinTimbre(): Promise<CobrosSinTimbreDto> {
    const tenantId = this.tenantCtx.requireTenantId();
    const escritas = await this.tk.run(tenantId, (trx) => leerAltasEscritas(trx));
    return { cobros: cobrosSinTimbre(escritas, new Date()), desde_horas: HORAS_PARA_AVISAR };
  }

  /** `[CAU.1.3]` Registra en Kepler el cobro del depósito `lineKey` (o lo ensaya sin `DocNew`). */
  async registrar(lineKey: string, ensayo: boolean): Promise<RegistroCobroClienteDto> {
    const key = String(lineKey ?? '').trim();
    if (!key) throw new BadRequestException('Falta el renglón del banco');
    const tenantId = this.tenantCtx.requireTenantId();
    const usuarioId = this.tenantCtx.get()?.userId ?? null;
    const run = <T>(fn: (trx: Knex.Transaction) => Promise<T>): Promise<T> => this.tk.run(tenantId, fn);

    const leido = await this.tk.run(tenantId, async (trx) => {
      const renglon = await leerRenglonParaAlta(trx, key);
      if (!renglon) return null;
      const hechos = await leerHechosCobrosClientes(trx, tenantId, renglon.fecha, renglon.fecha);
      const propuesta = propuestaDelDeposito(hechos, key);
      if (!propuesta) return null;
      const lista = propuesta.estado === 'lista';
      return {
        renglon, propuesta,
        banco: lista ? await claveDeBancoEnSucursal(trx, renglon.id, propuesta.sucursal) : null,
        nombreSucursal: lista ? await nombreDeSucursalKepler(trx, propuesta.sucursal) : null,
        catalogo: lista ? await catalogoSatKepler(trx, propuesta.sucursal) : { regimenes: {}, formas: {} },
      };
    });
    if (!leido) throw new NotFoundException('Ese depósito no está en la descarga del banco');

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
    this.logger.log(`[CAU.1.3] ${ensayo ? 'ensayo ' : ''}${key} → ${r.estado}${r.folio ? ` ${r.folio}` : ''}${r.motivo ? `: ${r.motivo}` : ''}`);
    return { estado: r.estado, folio: r.folio, uuid: r.uuid, motivo: r.motivo };
  }
}
