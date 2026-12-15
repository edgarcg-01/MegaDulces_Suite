import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import {
  CommercialCustomersService,
  CreateCustomerDto,
  UpdateCustomerDto,
} from './commercial-customers.service';
import { CustomerStatusService } from './customer-status.service';
import { CustomerFieldService } from './customer-field.service';
import { CustomerMaestroService, normalizarVista } from './customer-maestro.service';
import type {
  CasillaAntesDelCambio,
  CambioFichaClienteBody,
  ResultadoCambioFicha,
  BusquedaMaestro,
  CambioEstadoClienteBody,
  EstadoClienteVigente,
  FichaClienteMaestro,
  ResultadoCambioEstadoCliente,
  ResumenDeCartera,
} from '@megadulces/contracts';
import { RolesGuard } from '@megadulces/platform-core';
import { RequirePermissions } from '@megadulces/platform-core';
import { RequireAnyPermission } from '@megadulces/platform-core';
import { Permission } from '@megadulces/platform-core';

/**
 * CRUD de clientes B2B. Todos los endpoints respetan tenant context via
 * AsyncLocalStorage (poblado por TenantContextInterceptor en cada request).
 * Reads gateados por COMMERCIAL_CUSTOMERS_VER; mutaciones por COMMERCIAL_CUSTOMERS_GESTIONAR.
 * Ownership scoping para customer_b2b vive en el service (list y findById).
 */
@ApiTags('commercial-customers')
@ApiBearerAuth()
@UseGuards(RolesGuard)
@Controller('commercial/customers')
export class CommercialCustomersController {
  constructor(
    private readonly service: CommercialCustomersService,
    private readonly estados: CustomerStatusService,
    private readonly fichas: CustomerFieldService,
    private readonly maestro: CustomerMaestroService,
  ) {}

  // ── [ALC.7.14] La ficha de cualquier cliente del maestro ──────────────────────────────
  // Van ANTES de `:id` a propósito: `maestro` es un segmento, y si quedaran después, la ruta de
  // un solo parámetro se los comería y "maestro" entraría como un id.

  @Get('maestro')
  @RequireAnyPermission(Permission.COMMERCIAL_CUSTOMERS_VER, Permission.COMMERCIAL_CUSTOMERS_BAJA)
  @ApiOperation({
    summary:
      '[ALC.7.14] Busca en el maestro (3,205 claves del ODS) por clave, nombre o RFC. `vista` = todas | no_coinciden | sin_ficha | bajas. Devuelve el total, el tope y el tamaño de cada vista: una lista que se corta lo dice',
  })
  buscarEnMaestro(
    @Query('q') q?: string,
    @Query('vista') vista?: string,
    @Query('solo_bajas') soloBajas?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ): Promise<BusquedaMaestro> {
    // `solo_bajas` es la forma vieja y sigue valiendo: una pantalla desplegada no se rompe porque
    // el servidor aprendió un parámetro nuevo. `vista` gana cuando viene.
    const pedida =
      vista ?? (soloBajas === 'true' || soloBajas === '1' ? 'bajas' : 'todas');
    return this.maestro.buscar(
      q,
      normalizarVista(pedida),
      Number(page) || 1,
      Number(pageSize) || undefined,
    );
  }

  @Get('maestro/:code')
  @RequireAnyPermission(Permission.COMMERCIAL_CUSTOMERS_VER, Permission.COMMERCIAL_CUSTOMERS_BAJA)
  @ApiOperation({
    summary:
      '[ALC.7.14] La ficha de una clave: qué dice cada base, si las bases no coinciden, y su estado vigente. null si no existe',
  })
  fichaDelMaestro(@Param('code') code: string): Promise<FichaClienteMaestro | null> {
    return this.maestro.ficha(code);
  }

  // ── [ALC.7.13] La baja del maestro, llaveada por la CLAVE de Kepler ───────────────────
  // Van antes de `:id` a propósito: son de tres segmentos y no chocan, pero así nadie las
  // deja después, detrás de una ruta de un solo segmento, el día que alguien reordene.

  @Get('by-erp/:code/status')
  @RequireAnyPermission(Permission.COMMERCIAL_CUSTOMERS_VER, Permission.COMMERCIAL_CUSTOMERS_BAJA)
  @ApiOperation({ summary: '[ALC.7.13] Estado vigente de una clave del maestro; sin eventos = activo' })
  estadoPorClave(@Param('code') code: string): Promise<EstadoClienteVigente> {
    return this.estados.estado(code);
  }

  @Post('by-erp/:code/deactivate')
  @RequirePermissions(Permission.COMMERCIAL_CUSTOMERS_BAJA)
  @ApiOperation({ summary: '[ALC.7.13] Dar de baja una ficha del maestro. No apaga nada en Kepler todavía' })
  darDeBaja(
    @Param('code') code: string,
    @Body() body: Omit<CambioEstadoClienteBody, 'erp_customer_code'>,
  ): Promise<ResultadoCambioEstadoCliente> {
    return this.estados.cambiar('baja', { ...body, erp_customer_code: code });
  }

  @Post('by-erp/:code/reactivate')
  @RequirePermissions(Permission.COMMERCIAL_CUSTOMERS_BAJA)
  @ApiOperation({ summary: '[ALC.7.13] Revertir una baja: no se corrige el evento, se asienta otro (ley 3)' })
  reactivar(
    @Param('code') code: string,
    @Body() body: Omit<CambioEstadoClienteBody, 'erp_customer_code'>,
  ): Promise<ResultadoCambioEstadoCliente> {
    return this.estados.cambiar('reactivacion', { ...body, erp_customer_code: code });
  }

  // ── [ALC.7.2] La U del ciclo: corregir la identidad de una ficha ──────────────────────
  // Llave propia y no GESTIONAR: medido el 2026-12-12, a GESTIONAR la alcanzan 10 puestos,
  // entre ellos cajero, marketing y telemarketing. Esto escribe en las nueve bases.

  @Get('by-erp/:code/fields')
  @RequireAnyPermission(Permission.COMMERCIAL_CUSTOMERS_VER, Permission.COMMERCIAL_CUSTOMERS_CORREGIR)
  @ApiOperation({ summary: '[ALC.7.2] Qué dice cada casilla de identidad EN CADA BASE, antes de corregir' })
  casillasAntes(@Param('code') code: string): Promise<CasillaAntesDelCambio[]> {
    return this.fichas.antes(code);
  }

  @Post('by-erp/:code/fields')
  @RequirePermissions(Permission.COMMERCIAL_CUSTOMERS_CORREGIR)
  @ApiOperation({ summary: '[ALC.7.2] Corregir la identidad de una ficha. No escribe en Kepler todavía' })
  corregirFicha(
    @Param('code') code: string,
    @Body() body: Omit<CambioFichaClienteBody, 'erp_customer_code'>,
  ): Promise<ResultadoCambioFicha> {
    return this.fichas.corregir({ ...body, erp_customer_code: code });
  }

  @Post()
  @RequirePermissions(Permission.COMMERCIAL_CUSTOMERS_GESTIONAR)
  @ApiOperation({ summary: 'Crear customer B2B' })
  create(@Body() body: CreateCustomerDto) {
    return this.service.create(body);
  }

  @Post('from-store')
  @RequirePermissions(Permission.COMMERCIAL_CUSTOMERS_GESTIONAR)
  @ApiOperation({
    summary: 'J.6.2: promover una tienda de Trade Marketing a cliente comercial (idempotente)',
  })
  createFromStore(
    @Body() body: {
      store_id: string;
      code?: string;
      name?: string;
      default_price_list_id?: string;
      credit_limit?: number;
    },
  ) {
    return this.service.createFromStore(body);
  }

  @Get()
  // La app del vendedor busca clientes acá (esté o no en su cartera). supervisor_ventas
  // no tiene CUSTOMERS_VER → aceptamos VENDOR_APP_ACCESS. customer_b2b queda scopeado a
  // su propio customer en el service.
  @RequireAnyPermission(Permission.COMMERCIAL_CUSTOMERS_VER, Permission.VENDOR_APP_ACCESS)
  @ApiOperation({
    summary:
      'Listar customers (paginado, búsqueda por name/code/rfc/email). customer_b2b solo ve su propio customer (scoping forzado en service).',
  })
  list(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('search') search?: string,
    @Query('active') active?: string,
    @Query('mine') mine?: string,
    // [VS.1] Pestaña "Clientes otras rutas" del buscador del vendedor.
    @Query('exclude_mine') excludeMine?: string,
  ) {
    return this.service.list({
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
      search,
      active: active === undefined ? undefined : active === 'true',
      mine: mine === 'true',
      excludeMine: excludeMine === 'true',
    });
  }

  @Get('me')
  @RequirePermissions(Permission.COMMERCIAL_CUSTOMERS_VER)
  @ApiOperation({
    summary:
      'Portal B2B: devuelve el customer linkeado al JWT (users.customer_id). Null si el user no es customer_b2b.',
  })
  findMine() {
    return this.service.findMine();
  }

  @Get('stats/summary')
  @RequirePermissions(Permission.COMMERCIAL_CUSTOMERS_VER)
  @ApiOperation({
    summary: 'Resumen de la cartera, contado sobre TODAS las fichas.',
    description:
      'Cada cifra viaja con el universo sobre el que se contó. Existe porque la pantalla las ' +
      'derivaba de una página de 200 filas: publicaba 200 de 2,050 fichas y un crédito de ' +
      '$20,000 donde la cartera suma $315,000 (medido en prod el 2026-12-12).',
  })
  resumenDeCartera(): Promise<ResumenDeCartera> {
    return this.service.resumenDeCartera();
  }

  @Get('stats/new-daily')
  @RequirePermissions(Permission.COMMERCIAL_CUSTOMERS_VER)
  @ApiOperation({
    summary: 'Altas de clientes por día, una barra por día.',
    description: 'Los días sin altas vienen en cero: la serie no tiene huecos que finjan ser días contiguos.',
  })
  newDaily(@Query('days') days?: string) {
    return this.service.newDaily(days ? parseInt(days, 10) || 30 : 30);
  }

  @Get(':id')
  // Interfaz vendedor (preventa) independiente: la toma de pedido lee el cliente
  // con su propio permiso VENDOR_APP_ACCESS, sin exigir el del proyecto Comercial.
  @RequireAnyPermission(Permission.COMMERCIAL_CUSTOMERS_VER, Permission.VENDOR_APP_ACCESS)
  @ApiOperation({
    summary:
      'Obtener customer por id. customer_b2b solo puede leer SU propio customer (ownership check en service).',
  })
  findOne(@Param('id') id: string) {
    return this.service.findById(id);
  }

  @Patch(':id')
  @RequirePermissions(Permission.COMMERCIAL_CUSTOMERS_GESTIONAR)
  @ApiOperation({ summary: 'Actualizar customer (parcial)' })
  update(@Param('id') id: string, @Body() body: UpdateCustomerDto) {
    return this.service.update(id, body);
  }

  @Delete(':id')
  @RequirePermissions(Permission.COMMERCIAL_CUSTOMERS_GESTIONAR)
  @ApiOperation({ summary: 'Soft-delete customer (deleted_at + active=false)' })
  remove(@Param('id') id: string) {
    return this.service.softDelete(id);
  }

  @Post(':id/portal-access')
  @RequirePermissions(Permission.COMMERCIAL_CUSTOMERS_GESTIONAR)
  @ApiOperation({
    summary:
      'J.6.3: crea user Portal B2B vinculado al customer. Devuelve password temporal una sola vez.',
  })
  createPortalAccess(
    @Param('id') customerId: string,
    @Body() body: { username?: string; password?: string },
  ) {
    return this.service.createPortalAccess(customerId, body || {});
  }

  @Post(':id/portal-access/reset-password')
  @RequirePermissions(Permission.COMMERCIAL_CUSTOMERS_GESTIONAR)
  @ApiOperation({
    summary:
      'J.6.3b: resetea el password del acceso Portal B2B. Devuelve nuevo password temporal una sola vez.',
  })
  resetPortalPassword(
    @Param('id') customerId: string,
    @Body() body: { password?: string },
  ) {
    return this.service.resetPortalPassword(customerId, body || {});
  }
}
