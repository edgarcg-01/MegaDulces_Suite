import {
  BadRequestException, Body, ConflictException, Controller, Get, GoneException, HttpException, HttpStatus, Injectable, NotFoundException, Param, Post,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Knex } from 'knex';
import { Throttle } from '@nestjs/throttler';
import { warehouseName } from '@megadulces/contracts';
import { celularDeMexico, type FacturaPorQrTicket, type FacturaQrCatalogos, type PedidoFacturaQrBody, type PedidoFacturaQrResp } from '@megadulces/contracts/pos/protocolo-caja';
import { Public, TenantKnexService, validarRfc } from '@megadulces/platform-core';
import { estadoDelCpSat, regimenesSat, usoAdmitido, usosCfdiSat } from '../customer-onboarding/catalogos-sat';
import {
  datosDelUltimoCfdi, esCodigoFactura, hayPedido, huellaDeCodigo, insertarPedido, MENSAJE_SIN_TICKET, RFC_POR_CODIGO, rfcProbados,
  ticketPorHuella, venceDe, type DatosFiscales, type TicketDelCodigo,
} from './pos-factura-publica';

/** El tenant de Mega Dulces: el sitio público de la Suite es de un solo tenant. */
const MEGA_DULCES = '00000000-0000-0000-0000-00000000d01c';
const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * S6: el tenant lo fija el SERVIDOR, nunca la petición. Mismo criterio que los demás procesos sin sesión (la tienda, el
 * reclutamiento, las checadas): su variable propia, luego `DEFAULT_TENANT_ID`, luego Mega Dulces.
 */
export function tenantDeLaFacturaPublica(env: Record<string, string | undefined> = process.env): string {
  return env['FACTURA_PUBLICA_TENANT_ID'] || env['DEFAULT_TENANT_ID'] || MEGA_DULCES;
}

/** El RFC de «público en general»: no es un cliente al que se le facture desde aquí. */
const esGenerico = (rfc: string | null): boolean => !rfc || /^X[AE]XX010101000$/.test(rfc);

/**
 * `[PDV.VAL]` R1b y R1c — La página pública del ticket por el código de su QR. Sin sesión ni llave: el código es la
 * autorización (128 bits al azar que sólo tiene quien tiene el papel). Las reglas S1–S12 del anexo de la factura por QR.
 */
@Injectable()
export class PosFacturaPublicaService {
  constructor(private readonly tk: TenantKnexService) {}

  /** El ticket del código, o la MISMA respuesta para toda falla (S1, S2). La huella se calcula siempre. */
  private async ticket(codigo: string): Promise<{ tenantId: string; huella: string; t: TicketDelCodigo }> {
    const huella = huellaDeCodigo(String(codigo ?? ''));
    if (!esCodigoFactura(codigo)) throw new NotFoundException(MENSAJE_SIN_TICKET);
    const tenantId = tenantDeLaFacturaPublica();
    const t = await this.tk.run(tenantId, (trx) => ticketPorHuella(trx, tenantId, huella));
    if (!t) throw new NotFoundException(MENSAJE_SIN_TICKET);
    return { tenantId, huella, t };
  }

  async consultar(codigo: string, ahora = new Date()): Promise<FacturaPorQrTicket> {
    const { tenantId, t } = await this.ticket(codigo);
    const ya = await this.tk.run(tenantId, (trx) => hayPedido(trx, tenantId, t.event_id));
    return {
      sucursal: warehouseName(t.warehouse_code),
      fecha: t.fecha,
      total_con_impuestos: t.total_con_impuestos,
      estado: t.practica ? 'practica' : 'por_confirmar',
      solicitud: t.devuelto ? 'devuelto' : ya ? 'ya_tiene' : ahora > venceDe(t.fecha) ? 'vencida' : 'disponible',
      cliente_en_ticket: !esGenerico(t.cliente_rfc),
    };
  }

  /**
   * R1d — Los catálogos del SAT para el cliente nuevo (régimen y uso), los de Alta de clientes. Sólo con un código de
   * ticket válido: con cualquier otro, la misma respuesta que la consulta (S1, S2).
   */
  async catalogos(codigo: string): Promise<FacturaQrCatalogos> {
    const { tenantId } = await this.ticket(codigo);
    return this.tk.run(tenantId, async (trx) => ({ regimenes: await regimenesSat(trx), usos_cfdi: await usosCfdiSat(trx) }));
  }

  /**
   * R1c — El pedido. Sin datos, a nombre del cliente del ticket; con sólo el RFC, con los de su último CFDI; con los cinco,
   * validados con las reglas de Alta de clientes (S8). No escribe en Kepler (S7): lo emite quien factura (D5 a).
   */
  async pedir(codigo: string, body: PedidoFacturaQrBody, ahora = new Date()): Promise<PedidoFacturaQrResp> {
    const { tenantId, huella, t } = await this.ticket(codigo);
    if (body?.aviso_aceptado !== true) throw new BadRequestException('Para pedir tu factura, lee y acepta el aviso de privacidad.');
    // S16: devuelto gana sobre el plazo. `motivo` deja a la página distinguirlo del plazo vencido (los dos son 410).
    if (t.devuelto) throw new GoneException({ message: 'Este ticket se devolvió en la sucursal: ya no se puede facturar.', motivo: 'devuelto' });
    if (ahora > venceDe(t.fecha)) throw new GoneException('Ya pasó el plazo para pedirla aquí: pídela en la sucursal con tu ticket.');

    return this.tk.run(tenantId, async (trx) => {
      if (await hayPedido(trx, tenantId, t.event_id)) throw new ConflictException('Este ticket ya tiene una solicitud de factura.');

      const rfcEscrito = String(body.rfc ?? '').trim().toUpperCase();
      let datos: DatosFiscales | null;
      let origen: 'cliente_del_ticket' | 'ultimo_cfdi' | 'capturado';
      let aNombre: 'cliente_del_ticket' | 'rfc_conocido' | 'datos_escritos';

      if (!rfcEscrito) {
        // Sin RFC: a nombre del cliente que la cajera puso en el ticket. Sin él, hay que escribirlo.
        if (esGenerico(t.cliente_rfc)) throw new BadRequestException('Escribe el RFC al que va la factura.');
        datos = await datosDelUltimoCfdi(trx, tenantId, t.cliente_rfc!);
        if (!datos) return { estado: 'faltan_datos' } as const;
        origen = 'cliente_del_ticket'; aNombre = 'cliente_del_ticket';
      } else {
        const r = validarRfc(rfcEscrito);
        if (!r.ok) throw new BadRequestException(r.mensaje);
        if (r.generico) throw new BadRequestException('Ese es el RFC de público en general: escribe el RFC al que va la factura.');
        // S3: un código no sirve para averiguar qué RFC son clientes.
        if ((await rfcProbados(trx, tenantId, huella, r.rfc)) > RFC_POR_CODIGO) {
          throw new HttpException('Este ticket ya probó varios RFC. Pide tu factura en la sucursal.', HttpStatus.TOO_MANY_REQUESTS);
        }
        const escribioDatos = !!(body.razon_social || body.regimen_fiscal || body.uso_cfdi || body.codigo_postal);
        if (!escribioDatos) {
          datos = await datosDelUltimoCfdi(trx, tenantId, r.rfc);
          if (!datos) return { estado: 'faltan_datos' } as const;
          origen = 'ultimo_cfdi'; aNombre = 'rfc_conocido';
        } else {
          datos = await this.validarEscritos(trx, r.rfc, r.tipo, body);
          origen = 'capturado'; aNombre = 'datos_escritos';
        }
      }

      const correo = String(body.correo ?? '').trim();
      if (correo && !CORREO.test(correo)) throw new BadRequestException('El correo no tiene la forma nombre@dominio.');
      // R1d: «guardar mis datos» pide el celular; sin registrarse, el celular no se guarda (sólo lo que hace falta, S11).
      const registrar = body.registrar === true;
      const celular = registrar ? celularDeMexico(body.celular) : null;
      if (registrar && !celular) throw new BadRequestException('Escribe tu celular a 10 números para guardar tus datos.');
      const ok = await insertarPedido(trx, tenantId, {
        ...datos, tokenSha: huella, ticket: t, correo: correo || null, origen, vence: venceDe(t.fecha), registrar, celular,
      });
      if (!ok) throw new ConflictException('Este ticket ya tiene una solicitud de factura.');
      return { estado: 'recibido', a_nombre_de: aNombre, practica: t.practica } as const;
    });
  }

  /** S8: los cinco datos con los catálogos del SAT de Alta de clientes (`catalogos-sat.ts`). */
  private async validarEscritos(trx: Knex | Knex.Transaction, rfc: string, tipo: 'fisica' | 'moral', b: PedidoFacturaQrBody): Promise<DatosFiscales> {
    const razon = String(b.razon_social ?? '').trim().toUpperCase().replace(/\s+/g, ' ');
    const regimen = String(b.regimen_fiscal ?? '').trim();
    const uso = String(b.uso_cfdi ?? '').trim().toUpperCase();
    const cp = String(b.codigo_postal ?? '').trim();
    if (!razon) throw new BadRequestException('Falta la razón social, como viene en tu constancia.');
    const reg = (await regimenesSat(trx)).find((x) => x.clave === regimen);
    if (!reg) throw new BadRequestException('Elige tu régimen fiscal de la lista.');
    if (tipo === 'fisica' ? !reg.persona_fisica : !reg.persona_moral) {
      throw new BadRequestException(`El régimen ${reg.clave} no es para persona ${tipo === 'fisica' ? 'física' : 'moral'}.`);
    }
    if (!usoAdmitido(await usosCfdiSat(trx), uso, regimen)) throw new BadRequestException('El SAT no admite ese uso de CFDI con tu régimen.');
    if (!(await estadoDelCpSat(trx, cp))) throw new BadRequestException('Ese código postal no está en el catálogo del SAT.');
    return { rfc, razon_social: razon, regimen_fiscal: regimen, uso_cfdi: uso, codigo_postal: cp };
  }
}

/**
 * S3: límites propios, más apretados que el global, como la liga de depósitos (`/finance/deposito`: 10 consultas y 3
 * envíos por minuto): es una puerta sin sesión.
 */
@ApiTags('commercial-factura-publica')
@Controller('commercial/factura')
export class PosFacturaPublicaController {
  constructor(private readonly svc: PosFacturaPublicaService) {}

  @Public()
  @Throttle({ medium: { limit: 10, ttl: 60_000 } })
  @Get(':codigo')
  @ApiOperation({ summary: 'Lo que trae el papel de un ticket (sucursal, fecha, total) y si se puede pedir su factura. Sin sesión.' })
  consultar(@Param('codigo') codigo: string): Promise<FacturaPorQrTicket> {
    return this.svc.consultar(codigo);
  }

  @Public()
  @Throttle({ medium: { limit: 10, ttl: 60_000 } })
  @Get(':codigo/catalogos')
  @ApiOperation({ summary: 'Régimen fiscal y uso del CFDI del SAT, para el cliente nuevo de la página pública. Sólo con un código de ticket válido. Sin sesión.' })
  catalogos(@Param('codigo') codigo: string): Promise<FacturaQrCatalogos> {
    return this.svc.catalogos(codigo);
  }

  @Public()
  @Throttle({ medium: { limit: 3, ttl: 60_000 } })
  @Post(':codigo')
  @ApiOperation({ summary: 'Pide la factura de un ticket por el código de su QR. No timbra ni escribe en Kepler. Sin sesión.' })
  pedir(@Param('codigo') codigo: string, @Body() body: PedidoFacturaQrBody): Promise<PedidoFacturaQrResp> {
    return this.svc.pedir(codigo, body ?? { aviso_aceptado: false });
  }
}
