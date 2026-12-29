import { ExecutionContext, Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/**
 * El limitador de peticiones de la API, que NO se mete en los canales de WebSocket.
 *
 * ⛔ El README de `@nestjs/throttler` v6 lo dice con todas las letras: *«Guard cannot be registered with the
 * `APP_GUARD` or `app.useGlobalGuards()`»*. Registrado así —como lo estaba desde el 2026-05-27— el guard también
 * corre en los `@SubscribeMessage` de los gateways, y ahí `switchToHttp().getResponse()` no existe:
 * `setResponseHeader` truena con *Cannot read properties of undefined (reading 'header')* **antes** del handler,
 * de modo que el mensaje del cliente nunca se atiende y el error sólo aparece en el log del servidor.
 *
 * *Cifra: medido en prod el 2026-12-29. Las dos únicas veces que alguien abrió «Recibir camión» ese día (09:40:42 y
 * 09:40:53) el handler `impresora` de `RecepcionEtiquetasGateway` murió acá, así que la PC del andén nunca entró a su
 * sala y no le llegó ni una etiqueta. Mismo camino para `watch` y `watch_followup` del monitor de inventario: 3 de los
 * 3 handlers de WebSocket de la Suite estaban muertos, y los 11 gateways restantes sólo se salvaban por no recibir
 * mensajes.*
 *
 * Por eso el límite se aplica **sólo a HTTP**. Los canales de WebSocket quedan sin limitador de peticiones —que es lo
 * que ya ocurría de hecho—; su puerta sigue siendo el token del handshake, que cada gateway verifica al conectar.
 * Si algún día hace falta limitarlos, la librería pide un guard aparte (`WsThrottlerGuard`) aplicado con `@UseGuards`
 * en el gateway, nunca por `APP_GUARD`.
 */
@Injectable()
export class LimitadorDePeticionesGuard extends ThrottlerGuard {
  async canActivate(context: ExecutionContext): Promise<boolean> {
    // `getType()` es 'http' | 'ws' | 'rpc' (y 'graphql' con ese driver). Sólo HTTP tiene respuesta que encabezar.
    if (context.getType<string>() !== 'http') return true;
    return super.canActivate(context);
  }
}
