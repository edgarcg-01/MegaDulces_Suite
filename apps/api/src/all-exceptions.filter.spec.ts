/**
 * `[OPS.ERR.1]` Los errores 500 de la API llegan a GlitchTip.
 *
 * Medido el 2026-12-11: GlitchTip tenía 2 eventos en toda su vida (los de la prueba de conexión).
 * `instrument.ts` llevaba desde 2026-08 sin importarse y este filtro sólo escribía al log del pod,
 * que se pierde en cada despliegue. Estas pruebas frenan las dos formas de volver a perderlos.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { BadRequestException, InternalServerErrorException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const captureException = vi.fn();
vi.mock('@sentry/nestjs', () => ({ captureException: (...a: unknown[]) => captureException(...a) }));

import { AllExceptionsFilter } from './all-exceptions.filter';

function hostFalso() {
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn(), headersSent: false };
  const req = { method: 'GET', originalUrl: '/api/prueba' };
  return {
    switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }),
    getArgByIndex: (i: number) => [req, res][i],
    getArgs: () => [req, res],
    getType: () => 'http',
  } as never;
}

function filtro() {
  const adapter = { reply: vi.fn(), isHeadersSent: () => false, end: vi.fn() };
  const f = new AllExceptionsFilter(adapter as never);
  vi.spyOn(f['logger'], 'error').mockImplementation(() => undefined);
  return f;
}

describe('AllExceptionsFilter → GlitchTip', () => {
  beforeEach(() => captureException.mockClear());

  it('un 500 se manda a GlitchTip con su ruta', () => {
    filtro().catch(new Error('se cayó la consulta'), hostFalso());
    expect(captureException).toHaveBeenCalledTimes(1);
    const [err, ctx] = captureException.mock.calls[0];
    expect((err as Error).message).toBe('se cayó la consulta');
    expect(ctx).toEqual({ tags: { route: 'GET /api/prueba', status: '500' } });
  });

  it('un HttpException 5xx también se manda', () => {
    filtro().catch(new InternalServerErrorException('x'), hostFalso());
    expect(captureException).toHaveBeenCalledTimes(1);
  });

  it('un 4xx NO se manda: es del cliente, no un defecto', () => {
    filtro().catch(new BadRequestException('mal'), hostFalso());
    expect(captureException).not.toHaveBeenCalled();
  });
});

describe('main.ts carga Sentry antes que Nest', () => {
  const main = readFileSync(join(__dirname, 'main.ts'), 'utf8');
  it('importa ./instrument', () => {
    expect(main).toMatch(/^import '\.\/instrument';$/m);
  });
  it('y lo importa antes que cualquier módulo de Nest', () => {
    const i = main.search(/^import '\.\/instrument';$/m);
    const nest = main.search(/^import .* from '@nestjs\//m);
    expect(i).toBeGreaterThan(-1);
    expect(i).toBeLessThan(nest);
  });
});
