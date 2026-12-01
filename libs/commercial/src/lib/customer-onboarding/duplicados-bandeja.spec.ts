import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { CustomerOnboardingService, type ActorAlta } from './customer-onboarding.service';

/**
 * `[ALC.6.2]` **La bandeja de duplicados que YA existen**: qué se acepta como decisión y qué se
 * rechaza entero.
 *
 * Medido en prod el 2026-12-01 (maestro del concentrador, 2,615 clientes): **39 grupos, 81 claves**,
 * 22 con el mismo nombre, 18 claves con saldo abierto. La bandeja abre en 46 ms.
 *
 * ⛔⛔ Lo que esta prueba protege sobre todo: **la decisión NO escribe en Kepler**. Se registra el
 * acuerdo y la baja la ejecuta una persona en el ERP. Si alguien conecta aquí un sink, estas
 * pruebas no lo cazan: lo caza que `KeplerClienteSinkAdapter` no está inyectado en este camino.
 */

const ACTOR: ActorAlta = { userId: 'u1', roleName: 'superadmin', puedeCredito: false, puedeAlta: true };

/** El servicio con el SQL simulado: se anota qué se habría escrito. */
function armar(opciones: { migrada?: boolean; rfcsDelGrupo?: string[] } = {}) {
  const escrituras: Array<{ sql: string; bind: unknown[] }> = [];
  const svc = Object.create(CustomerOnboardingService.prototype) as CustomerOnboardingService;
  Object.assign(svc as object, {
    tenantCtx: { get: () => ({ userId: 'u1' }) },
    logger: { log: () => undefined },
    duplicadosDeKepler: async () => ({ grupos: [], clientes_en_kepler: 2615, migrada: true, puede_decidir: true }),
    tk: {
      run: async (fn: (trx: unknown) => Promise<unknown>) => fn({
        raw: async (sql: string, bind: unknown[] = []) => {
          if (sql.includes('to_regclass')) return { rows: [{ hay: opciones.migrada !== false }] };
          if (sql.includes('alc:duplicados-rfc-del-grupo')) {
            return { rows: (opciones.rfcsDelGrupo ?? ['XYZA900101003']).map((rfc) => ({ rfc })) };
          }
          escrituras.push({ sql, bind });
          return { rows: [] };
        },
      }),
    },
  });
  return { svc, escrituras };
}

describe('[ALC.6.2] la decisión sobre un grupo de duplicados', () => {
  it('«revisado» guarda la clave que se conserva y las demás quedan por retirar', async () => {
    const { svc, escrituras } = armar();
    await svc.decidirDuplicado(
      { claves: ['10045', '10226', '10667'], estado: 'revisado', clave_conservar: '10045', nota: 'la vieja ya no se usa' },
      ACTOR,
    );
    expect(escrituras).toHaveLength(1);
    const [, estado, conservar, retirar, nota] = escrituras[0].bind as [string, string, string, string[], string];
    expect(estado).toBe('revisado');
    expect(conservar).toBe('10045');
    expect(retirar).toEqual(['10226', '10667']);
    expect(nota).toBe('la vieja ya no se usa');
  });

  it('«no es duplicado» se guarda sin clave a conservar: es una decisión válida', async () => {
    const { svc, escrituras } = armar();
    await svc.decidirDuplicado({ claves: ['10045', '10226'], estado: 'no_es_duplicado' }, ACTOR);
    expect((escrituras[0].bind as unknown[])[1]).toBe('no_es_duplicado');
  });

  it('⛔⛔ NEGATIVA: la decisión NO escribe en Kepler, sólo en la tabla de decisiones', async () => {
    const { svc, escrituras } = armar();
    await svc.decidirDuplicado({ claves: ['10045', '10226'], estado: 'revisado', clave_conservar: '10045' }, ACTOR);
    for (const e of escrituras) {
      expect(e.sql, 'ninguna escritura toca el maestro de Kepler').not.toMatch(/md\.kdud|kepler_ods\.kdud\s+SET|INSERT INTO md\./);
      expect(e.sql).toContain('commercial.customer_duplicate_reviews');
    }
  });

  it('⛔ NEGATIVA: «revisado» sin decir cuál se conserva no pasa', async () => {
    const { svc, escrituras } = armar();
    await expect(svc.decidirDuplicado({ claves: ['10045', '10226'], estado: 'revisado' }, ACTOR))
      .rejects.toThrow(BadRequestException);
    expect(escrituras).toEqual([]);
  });

  it('⛔ NEGATIVA: conservar una clave que no es del grupo no pasa', async () => {
    const { svc, escrituras } = armar();
    await expect(svc.decidirDuplicado({ claves: ['10045', '10226'], estado: 'revisado', clave_conservar: '99999' }, ACTOR))
      .rejects.toThrow(/no es de este grupo/);
    expect(escrituras).toEqual([]);
  });

  it('⛔ NEGATIVA: una sola clave no es un grupo', async () => {
    const { svc, escrituras } = armar();
    await expect(svc.decidirDuplicado({ claves: ['10045'], estado: 'no_es_duplicado' }, ACTOR))
      .rejects.toThrow(/al menos dos claves/);
    expect(escrituras).toEqual([]);
  });

  it('⛔ NEGATIVA: claves de dos grupos distintos se rechazan enteras', async () => {
    const { svc, escrituras } = armar({ rfcsDelGrupo: ['XYZA900101003', 'QWER880215107'] });
    await expect(svc.decidirDuplicado({ claves: ['10045', '20350'], estado: 'no_es_duplicado' }, ACTOR))
      .rejects.toThrow(/no son un solo grupo/);
    expect(escrituras).toEqual([]);
  });

  it('⛔ NEGATIVA: claves sin un RFC propio en común no son duplicados', async () => {
    const { svc, escrituras } = armar({ rfcsDelGrupo: ['XAXX010101000'] });
    await expect(svc.decidirDuplicado({ claves: ['10045', '20350'], estado: 'no_es_duplicado' }, ACTOR))
      .rejects.toThrow(/no comparten un RFC propio/);
    expect(escrituras).toEqual([]);
  });

  it('⛔ NEGATIVA: sin la llave de alta no se decide nada', async () => {
    const { svc, escrituras } = armar();
    await expect(svc.decidirDuplicado({ claves: ['10045', '10226'], estado: 'no_es_duplicado' }, { ...ACTOR, puedeAlta: false }))
      .rejects.toThrow(ForbiddenException);
    expect(escrituras).toEqual([]);
  });

  it('⛔ NEGATIVA: sin la tabla en la base se dice, no se finge', async () => {
    const { svc, escrituras } = armar({ migrada: false });
    await expect(svc.decidirDuplicado({ claves: ['10045', '10226'], estado: 'no_es_duplicado' }, ACTOR))
      .rejects.toThrow(ConflictException);
    expect(escrituras).toEqual([]);
  });

  it('⛔ NEGATIVA: un estado inventado no pasa', async () => {
    const { svc } = armar();
    await expect(svc.decidirDuplicado(
      { claves: ['10045', '10226'], estado: 'fusionado' as unknown as 'revisado' }, ACTOR,
    )).rejects.toThrow(BadRequestException);
  });
});

describe('[ALC.6.2] el movimiento se mide aparte', () => {
  it('una clave sin ventas devuelve 0 documentos y sin fecha: medido, no dibujado', async () => {
    const svc = Object.create(CustomerOnboardingService.prototype) as CustomerOnboardingService;
    Object.assign(svc as object, {
      tk: { run: async (fn: (trx: unknown) => Promise<unknown>) => fn({
        raw: async () => ({ rows: [{ clave: '10045', ultima_venta: '2026-11-30', documentos: 7 }] }),
      }) },
    });
    const r = await svc.movimientoDeGrupo(['10045', '10226']);
    expect(r).toEqual([
      { clave: '10045', nombre: '', codigo_postal: null, saldo: null, bases: 0, ultima_venta: '2026-11-30', documentos: 7 },
      { clave: '10226', nombre: '', codigo_postal: null, saldo: null, bases: 0, ultima_venta: null, documentos: 0 },
    ]);
  });

  it('⛔ NEGATIVA: sin claves no se consulta nada', async () => {
    const svc = Object.create(CustomerOnboardingService.prototype) as CustomerOnboardingService;
    Object.assign(svc as object, { tk: { run: async () => { throw new Error('no debió consultar'); } } });
    await expect(svc.movimientoDeGrupo([])).rejects.toThrow(BadRequestException);
  });
});
