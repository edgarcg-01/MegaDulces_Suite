/**
 * `[OPS.SEC.1]` Swagger no contesta a lo que entra por el tunel de Cloudflare (internet), y si a la red
 * de la oficina. Ver `swagger-solo-en-la-red.ts`.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it, vi } from 'vitest';
import type { NextFunction, Request, Response } from 'express';
import { swaggerSoloEnLaRed } from './swagger-solo-en-la-red';

function pedir(path: string, headers: Record<string, string> = {}) {
  const res = { status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  const next = vi.fn();
  swaggerSoloEnLaRed('api')({ path, headers } as unknown as Request, res as unknown as Response, next as NextFunction);
  return { res, next };
}

describe('[OPS.SEC.1] Swagger solo en la red de la oficina', () => {
  it('desde internet (con cf-connecting-ip): /api/docs y /api/docs-json contestan 404', () => {
    for (const p of ['/api/docs', '/api/docs/', '/api/docs-json']) {
      const { res, next } = pedir(p, { 'cf-connecting-ip': '203.0.113.7' });
      expect(res.status).toHaveBeenCalledWith(404);
      expect(next).not.toHaveBeenCalled();
    }
  });

  it('[negativa] desde la red (sin el encabezado): Swagger sigue', () => {
    const { res, next } = pedir('/api/docs-json');
    expect(next).toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
  });

  it('[negativa] desde internet, las demas rutas no se tocan', () => {
    const { res, next } = pedir('/api/health', { 'cf-connecting-ip': '203.0.113.7' });
    expect(next).toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
  });

  it('main.ts lo monta ANTES de publicar Swagger', () => {
    const main = readFileSync(join(__dirname, 'main.ts'), 'utf8');
    const uso = main.indexOf('app.use(swaggerSoloEnLaRed(apiPrefix))');
    const setup = main.indexOf('SwaggerModule.setup(');
    expect(uso).toBeGreaterThan(0);
    expect(uso).toBeLessThan(setup);
  });
});
