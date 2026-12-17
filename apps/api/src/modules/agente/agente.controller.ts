import { Body, Controller, Logger, Post, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { RequirePermissions, Permission, SinGodMode } from '@megadulces/platform-core';
import { quienPregunta, MAX_CARACTERES_PREGUNTA, AGENTE_URL_POR_OMISION } from './agente-reglas';

interface AuthedRequest {
  user?: { id?: string; username?: string; full_name?: string };
  /** express: 'close' avisa que el cliente se fue (dispara también al terminar bien). */
  on?: (ev: string, cb: () => void) => void;
}

/**
 * `[PAS.2.1]` Pregúntale a la Suite (ADR-137). La API NO piensa: pasa la pregunta al pod `agente`
 * (Claude Agent SDK, sólo lectura, `ops/agente/`) y devuelve su flujo de pasos tal cual.
 *
 * Aquí vive lo que el pod no puede saber: QUIÉN pregunta (el JWT) y si tiene la llave. El pod sólo
 * acepta a la API (NetworkPolicy `agente-quien-entra` + token compartido `agente-token`).
 *
 * Stream a mano, igual que Maat (ADR-045): POST + `text/event-stream`, `X-Accel-Buffering: no` y un
 * `: ping` cada 15 s, porque nginx corta a los 60 s sin bytes y una pregunta seria tarda minutos.
 */
@ApiTags('agente')
@ApiBearerAuth()
@Controller('agent')
export class AgenteController {
  private readonly logger = new Logger(AgenteController.name);

  @Post('questions')
  @ApiOperation({ summary: 'Pregúntale a la Suite: responde con el agente de sólo lectura, en stream SSE' })
  @RequirePermissions(Permission.PLATFORM_AGENTE_PREGUNTAR)
  // ⛔ Sin atajo de administrador: admin y superadmin (7 personas) pasarían por rol y verían nómina y
  // banco con el rol del agente. Sólo entra quien tiene la llave por persona, más `superoot` (D1).
  @SinGodMode()
  @Throttle({ long: { limit: 10, ttl: 60_000 } })
  async preguntar(
    @Req() req: AuthedRequest,
    @Res() res: Response,
    @Body() body: { question?: string },
  ): Promise<void> {
    const pregunta = String(body?.question ?? '').trim();
    if (!pregunta || pregunta.length > MAX_CARACTERES_PREGUNTA) {
      res.status(400).json({ message: `La pregunta va de 1 a ${MAX_CARACTERES_PREGUNTA} caracteres.` });
      return;
    }
    const token = process.env.AGENTE_TOKEN;
    if (!token) {
      // Sin el secreto `agente-token` montado, el agente está apagado: se dice, no se finge.
      res.status(503).json({ message: 'El agente no está encendido en este servidor.' });
      return;
    }
    const url = (process.env.AGENTE_URL || AGENTE_URL_POR_OMISION) + '/preguntas';
    const abortar = new AbortController();
    let clienteSeFue = false;
    req.on?.('close', () => {
      if (!res.writableEnded) {
        clienteSeFue = true;
        abortar.abort();
      }
    });

    let arriba: globalThis.Response;
    try {
      arriba = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ pregunta, quien: quienPregunta(req.user) }),
        signal: abortar.signal,
      });
    } catch (e) {
      if (clienteSeFue) return;
      this.logger.warn(`agente inalcanzable: ${(e as Error).message}`);
      res.status(502).json({ message: 'No pude hablar con el agente. Intenta en un momento.' });
      return;
    }
    if (arriba.status === 429) {
      res.status(429).json({ message: 'El agente está atendiendo otras preguntas; intenta en un momento.' });
      return;
    }
    if (!arriba.ok || !arriba.body) {
      // 401 aquí es un token desalineado entre la API y el pod: es nuestro, no de quien pregunta.
      this.logger.warn(`agente respondió ${arriba.status}`);
      res.status(502).json({ message: 'El agente no pudo atender la pregunta.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    (res as unknown as { flushHeaders?: () => void }).flushHeaders?.();
    const escribir = (s: string | Uint8Array) => {
      if (!clienteSeFue && !res.writableEnded) res.write(s);
    };
    const latido = setInterval(() => escribir(': ping\n\n'), 15_000);
    try {
      const lector = arriba.body.getReader();
      for (;;) {
        const { done, value } = await lector.read();
        if (done) break;
        escribir(value);
      }
    } catch (e) {
      if (!clienteSeFue) {
        this.logger.warn(`stream del agente cortado: ${(e as Error).message}`);
        escribir(`event: error\ndata: ${JSON.stringify({ motivo: 'Se cortó la conexión con el agente.' })}\n\n`);
      }
    } finally {
      clearInterval(latido);
      if (!res.writableEnded) res.end();
    }
  }
}
