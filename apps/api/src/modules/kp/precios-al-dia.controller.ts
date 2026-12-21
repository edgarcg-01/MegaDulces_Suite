import { Controller, Get, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Public, ZodValidationPipe } from '@megadulces/platform-core';
import {
  type VerificadorHuellaRespuesta, type VerificadorPreciosDe,
  VerificadorHuellaQuery, VerificadorPreciosDeQuery, PRECIOS_DE_TOPE,
} from '@megadulces/contracts';
import { PreciosAlDiaService } from './precios-al-dia.service';

/**
 * ⛔ Alias SOLO-TIPO en los parámetros decorados: con el nombre del esquema (que también es un valor) Swagger tumba el
 * arranque de la API (ver el comentario de `kp.controller.ts`). La prueba negativa está en `precios-al-dia.controller.spec.ts`.
 */
type HuellaQuery = VerificadorHuellaQuery;
type PreciosDeQuery = VerificadorPreciosDeQuery;

/**
 * `[PDV.AUT.5]` Precios al día por ticket. Rutas PÚBLICAS de sólo lectura, como `/kp/precios-todos` (la caja y los
 * verificadores las usan igual); sólo precios de venta, nunca costos.
 */
@Controller('kp')
export class PreciosAlDiaController {
  constructor(private readonly preciosAlDia: PreciosAlDiaService) {}

  /**
   * ¿Cambió algún precio? La caja de la Suite pregunta en cada ticket nuevo con la huella de su copia. Igual: contesta
   * poco más que la huella. Distinta: manda las huellas por producto para que la caja pida sólo lo que cambió. Sale de la
   * lista que el servidor guarda por sucursal, que se rearma sólo cuando el ODS cambió.
   * GET /api/kp/precios-huella?sucursal=04&huella=…
   * Tope: 600 cada 10 min por IP (las cajas de una sucursal salen por la misma IP; una caja pregunta una vez por ticket).
   */
  @Throttle({ long: { limit: 600, ttl: 600_000 } })
  @Public()
  @Get('precios-huella')
  getPreciosHuella(@Query(new ZodValidationPipe(VerificadorHuellaQuery)) query: HuellaQuery): Promise<VerificadorHuellaRespuesta> {
    return this.preciosAlDia.huella(query.sucursal, query.huella);
  }

  /**
   * Sólo los productos que la caja pidió, de la misma lista con la que comparó.
   * GET /api/kp/precios-de?sucursal=04&c=00610,01234 (hasta `PRECIOS_DE_TOPE` claves por vuelta).
   */
  @Throttle({ long: { limit: 200, ttl: 600_000 } })
  @Public()
  @Get('precios-de')
  getPreciosDe(@Query(new ZodValidationPipe(VerificadorPreciosDeQuery)) query: PreciosDeQuery): Promise<VerificadorPreciosDe> {
    const claves = [...new Set(query.c.split(',').filter(Boolean))].slice(0, PRECIOS_DE_TOPE);
    return this.preciosAlDia.preciosDe(query.sucursal, claves);
  }
}
