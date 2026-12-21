import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  VEREDICTOS, normalizarRevision, rechazoDeRevision, revisionVigente, type RevisionGuardada,
} from './commission-revision.service';
import { CommercialCommissionsService } from './commercial-commissions.service';

/**
 * `[RD.C1.6]` La revisión de Prevención. El candado vive en un disparador de la base (lo ejerce el
 * ensayo en prod con ROLLBACK); acá se prueba lo que no necesita base: qué revisión vale, qué se acepta
 * de la pantalla y que el rechazo del disparador llegue como 409 con su texto.
 */

const KEY = '7f0c8f9e-1b2c-4d3e-8f4a-5b6c7d8e9f00';
const fila = (p: Partial<RevisionGuardada>): RevisionGuardada => ({
  id: 'a', run_id: 'r1', verdict: 'visto_bueno', note: null, total_a_pagar: 1, total_neto: 1,
  created_at: '2026-12-21T10:00:00.000000', created_by: 'u1', created_by_name: 'Ana', ...p,
});

describe('[RD.C1.6] la revisión que vale', () => {
  it('es la última de ESA corrida: una devuelta después de un visto bueno lo anula', () => {
    const h = [
      fila({ id: 'a', verdict: 'visto_bueno', created_at: '2026-12-21T10:00:00.000000' }),
      fila({ id: 'b', verdict: 'devuelta', note: 'la 505 sin chofer', created_at: '2026-12-21T11:00:00.000000' }),
    ];
    expect(revisionVigente(h, 'r1')?.verdict).toBe('devuelta');
  });

  it('⛔ la de una corrida anterior NO vale para la nueva (recalcular borra la corrida y crea otra)', () => {
    const h = [fila({ run_id: 'vieja', verdict: 'visto_bueno' })];
    expect(revisionVigente(h, 'nueva')).toBeNull();
  });

  it('control: sin revisiones no hay vigente', () => {
    expect(revisionVigente([], 'r1')).toBeNull();
  });
});

describe('[RD.C1.6] lo que se acepta de la pantalla', () => {
  it('un visto bueno no pide motivo', () => {
    expect(normalizarRevision({ verdict: 'visto_bueno', idempotency_key: KEY })).toEqual(
      { verdict: 'visto_bueno', note: null, idempotency_key: KEY });
  });

  it('⛔ devolver sin decir por qué se rechaza', () => {
    expect(() => normalizarRevision({ verdict: 'devuelta', note: '  ', idempotency_key: KEY }))
      .toThrow(BadRequestException);
    expect(() => normalizarRevision({ verdict: 'devuelta', note: 'mal', idempotency_key: KEY }))
      .toThrow(/escribe qué hay que revisar/);
  });

  it('devolver con motivo pasa, sin espacios de sobra', () => {
    expect(normalizarRevision({ verdict: 'devuelta', note: '  la 505 no tiene chofer ', idempotency_key: KEY }).note)
      .toBe('la 505 no tiene chofer');
  });

  it('un veredicto inventado o sin llave de idempotencia se rechaza', () => {
    expect(() => normalizarRevision({ verdict: 'aprobada' as never, idempotency_key: KEY })).toThrow(BadRequestException);
    expect(() => normalizarRevision({ verdict: 'visto_bueno', idempotency_key: 'x' })).toThrow(BadRequestException);
  });

  it('la lista de veredictos es la misma que la del CHECK de la migración', () => {
    const mig = readFileSync(join(__dirname,
      '../../../../../database/migrations-newdb/20261221075833_rd_commission_revision_de_prevencion.js'), 'utf8');
    const m = mig.match(/const VEREDICTOS = \[([^\]]*)\]/);
    expect(m).not.toBeNull();
    const enMigracion = (m?.[1] ?? '').split(',').map((s) => s.trim().replace(/'/g, '')).filter(Boolean);
    expect(enMigracion).toEqual([...VEREDICTOS]);
    // El prefijo que el servicio traduce es el que la función de la base lanza.
    expect(mig).toContain("RAISE EXCEPTION 'RD_REVISION: Prevención no ha revisado");
  });
});

describe('[RD.C1.6] el rechazo del disparador llega como 409 con su texto', () => {
  it('reconoce el prefijo aunque Postgres le anteponga el comando', () => {
    const e = new Error('update "commission_runs" set ... - RD_REVISION: Prevención no ha revisado esta corrida.');
    expect(rechazoDeRevision(e)).toBe('Prevención no ha revisado esta corrida.');
    expect(rechazoDeRevision(new Error('otra cosa'))).toBeNull();
    expect(rechazoDeRevision(null)).toBeNull();
  });

  function servicioQueFalla(error: Error) {
    const qb: Record<string, (...a: unknown[]) => unknown> = {
      where: () => qb, whereNull: () => qb,
      first: async () => ({ id: 'r1', status: 'borrador', created_by: 'otro', gates: [] }),
      distinct: async () => [],
      update: async () => { throw error; },
    };
    const trx = Object.assign(() => qb, { fn: { now: () => 'now()' } });
    const tk = { run: async (cb: (t: unknown) => unknown) => cb(trx) } as never;
    const tenantCtx = { get: () => ({ userId: 'beto' }), requireTenantId: () => 't1' } as never;
    return new CommercialCommissionsService(tk, tenantCtx);
  }

  it('⛔ PRUEBA NEGATIVA: sin visto bueno, aprobar responde 409 con el texto del disparador', async () => {
    const svc = servicioQueFalla(new Error('update ... - RD_REVISION: Prevención no ha revisado esta corrida. Se aprueba después de su visto bueno.'));
    const p = svc.setStatus('r1', 'aprobado');
    await expect(p).rejects.toBeInstanceOf(ConflictException);
    await expect(svc.setStatus('r1', 'aprobado')).rejects.toThrow(/^Prevención no ha revisado esta corrida/);
  });

  it('control: un error que no es del disparador sale tal cual, no se disfraza de 409', async () => {
    const otro = new Error('connection terminated');
    await expect(servicioQueFalla(otro).setStatus('r1', 'aprobado')).rejects.toBe(otro);
  });
});
