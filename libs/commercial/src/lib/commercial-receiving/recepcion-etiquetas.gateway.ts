import { Injectable, Logger } from '@nestjs/common';
import {
  ConnectedSocket, OnGatewayConnection, OnGatewayDisconnect, SubscribeMessage, WebSocketGateway, WebSocketServer,
} from '@nestjs/websockets';
import { JwtService } from '@nestjs/jwt';
import type { Server, Socket } from 'socket.io';
import { Permission, isPlatformAdminRole } from '@megadulces/platform-core';
import type { EtiquetasParaLaPc } from '@megadulces/contracts';

/** Las salas de una persona: la de todos sus equipos y la de sus PC que imprimen. */
export function salaDePersona(tenantId: string, username: string): string {
  return `tenant:${tenantId}:recibe:${username.trim().toLowerCase()}`;
}
export function salaDeSusPc(tenantId: string, username: string): string {
  return `${salaDePersona(tenantId, username)}:pc`;
}

/**
 * `[PQ.112.13]` E2b (DR16: el teléfono escanea y la PC del andén imprime) — el canal entre los equipos de UNA persona.
 *
 * Namespace `/recepcion` (path `/reports/socket.io`, como los demás). Handshake con el JWT en `auth.token` y la llave
 * de Entradas (`COMMERCIAL_INVENTORY_RECIBIR`). Cada equipo se une a la sala de su persona; la PC que abre «Recibir
 * camión» se anuncia con `impresora` y entra además a la sala de sus PC. Al guardar un producto (en cualquier equipo),
 * el servidor manda sus etiquetas a esa sala y dice a cuántas PC llegaron; la PC las imprime una vez por envío.
 * Sólo los equipos de la misma persona: una etiqueta nunca sale en la PC de otro.
 */
@WebSocketGateway({ namespace: '/recepcion', cors: { origin: '*', credentials: true } })
@Injectable()
export class RecepcionEtiquetasGateway implements OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(RecepcionEtiquetasGateway.name);

  @WebSocketServer() server!: Server;

  constructor(private readonly jwt: JwtService) {}

  handleConnection(client: Socket): void {
    const token = this.token(client);
    let payload: { tenant_id?: string; username?: string; role_name?: string; permissions?: Record<string, boolean> } | null = null;
    try { payload = token ? this.jwt.verify(token) : null; } catch { payload = null; }
    const tenantId = payload?.tenant_id;
    const username = payload?.username?.trim();
    const puede = isPlatformAdminRole(payload?.role_name) || payload?.permissions?.[Permission.COMMERCIAL_INVENTORY_RECIBIR] === true;
    if (!tenantId || !username || !puede) {
      client.emit('auth_error', { reason: !tenantId || !username ? 'invalid_token' : 'forbidden' });
      client.disconnect(true);
      return;
    }
    client.data = { tenantId, username, impresora: false };
    void client.join(salaDePersona(tenantId, username));
    void this.avisarPcs(tenantId, username);
  }

  handleDisconnect(client: Socket): void {
    const d = client.data as { tenantId?: string; username?: string; impresora?: boolean } | undefined;
    if (d?.tenantId && d.username && d.impresora) void this.avisarPcs(d.tenantId, d.username);
  }

  /** La PC que abre «Recibir camión» se anuncia: desde aquí le llegan las etiquetas de su persona. */
  @SubscribeMessage('impresora')
  async impresora(@ConnectedSocket() client: Socket): Promise<{ ok: boolean }> {
    const d = client.data as { tenantId?: string; username?: string; impresora?: boolean } | undefined;
    if (!d?.tenantId || !d.username) return { ok: false };
    d.impresora = true;
    await client.join(salaDeSusPc(d.tenantId, d.username));
    await this.avisarPcs(d.tenantId, d.username);
    return { ok: true };
  }

  /** Manda las etiquetas de un producto a las PC de la persona; devuelve a cuántas llegó. Nunca lanza. */
  async enviar(tenantId: string, username: string | null, evento: EtiquetasParaLaPc): Promise<number> {
    if (!this.server || !username || !evento.etiquetas.length) return 0;
    try {
      const sala = salaDeSusPc(tenantId, username);
      const n = (await this.server.in(sala).fetchSockets()).length;
      if (n) this.server.to(sala).emit('etiquetas', evento);
      return n;
    } catch (e) {
      this.logger.warn(`[PQ.112.13] no se pudieron mandar las etiquetas de ${evento.request_key} a la PC: ${(e as Error).message}`);
      return 0;
    }
  }

  private async avisarPcs(tenantId: string, username: string): Promise<void> {
    if (!this.server) return;
    try {
      const n = (await this.server.in(salaDeSusPc(tenantId, username)).fetchSockets()).length;
      this.server.to(salaDePersona(tenantId, username)).emit('pcs', { pcs: n });
    } catch (e) {
      this.logger.warn(`[PQ.112.13] no se pudo contar las PC de ${username}: ${(e as Error).message}`);
    }
  }

  private token(client: Socket): string | null {
    const a = client.handshake?.auth?.token;
    if (typeof a === 'string' && a.length > 10) return a;
    const h = client.handshake?.headers?.authorization;
    return typeof h === 'string' && h.startsWith('Bearer ') ? h.slice(7) : null;
  }
}
