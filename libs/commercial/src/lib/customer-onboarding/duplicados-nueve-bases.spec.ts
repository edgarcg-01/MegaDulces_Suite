import { BadRequestException, ConflictException } from '@nestjs/common';
import type { GrupoDuplicado } from '@megadulces/contracts';
import { CustomerOnboardingService, type ActorAlta } from './customer-onboarding.service';
import { ordenDeRevision } from './duplicados';

/**
 * `[ALC.10.4.2]` La bandeja de repetidos lee los grupos de las nueve bases, y una decisión vale
 * mientras hable del grupo completo (D-g, Edgar 2026-12-16).
 */

const ACTOR: ActorAlta = { userId: 'u1', roleName: 'superadmin', puedeCredito: false, puedeAlta: true };

type Fila = Record<string, unknown>;
const clave = (rfc: string, c: string, p: Fila = {}): Fila => ({
  rfc, clave: c, nombre: `Cliente ${c}`, codigo_postal: null, bases: 9, saldo: null, activa: true, activas: 2,
  mismo_nombre: false, decision: 'pending', ...p,
});

function armar(o: { filas?: Fila[]; decisiones?: Fila[]; delGrupo?: Fila[]; guardado?: Fila } = {}) {
  const sql: string[] = [];
  const svc = Object.create(CustomerOnboardingService.prototype) as CustomerOnboardingService;
  Object.assign(svc as object, {
    tenantCtx: { get: () => ({ userId: 'u1' }) },
    logger: { log: () => undefined },
    tk: { run: async (fn: (trx: unknown) => Promise<unknown>) => fn({
      raw: async (q: string) => {
        sql.push(q);
        if (q.includes('to_regclass')) return { rows: [{ hay: true }] };
        if (q.includes('alc:duplicados-existentes')) return { rows: o.filas ?? [] };
        if (q.includes('alc:duplicados-decisiones')) return { rows: o.decisiones ?? [] };
        if (q.includes('alc:clientes-total')) return { rows: [{ n: 3000 }] };
        if (q.includes('alc:duplicados-rfc-del-grupo')) return { rows: o.delGrupo ?? [{ rfc: 'XYZA900101003', faltan: [], sobran: [] }] };
        return { rows: o.guardado ? [o.guardado] : [] };
      },
    }) },
  });
  return { svc, sql };
}

describe('[ALC.10.4.2] la bandeja sale de la misma vista que el avance', () => {
  it('lee los grupos de la vista de resolución, no los recalcula', async () => {
    const { svc, sql } = armar();
    await svc.duplicadosDeKepler(ACTOR);
    const q = sql.find((s) => s.includes('alc:duplicados-existentes')) ?? '';
    expect(q).toContain('commercial.v_customer_identity_resolution');
    expect(q, 'ya no se queda en el concentrador').not.toContain("sucursal = '00'");
  });

  it('cada clave dice si vende y cada grupo cuántas venden', async () => {
    const { svc } = armar({ filas: [
      clave('R1', '10045', { activa: true, activas: 1 }), clave('R1', '10226', { activa: false, activas: 1 }),
    ] });
    const { grupos } = await svc.duplicadosDeKepler(ACTOR);
    expect(grupos).toHaveLength(1);
    expect(grupos[0].activas).toBe(1);
    expect(grupos[0].claves.map((c) => c.activa)).toEqual([true, false]);
  });

  it('una decisión vigente se muestra con quién y cuándo', async () => {
    const { svc } = armar({
      filas: [clave('R1', '10045', { decision: 'same' }), clave('R1', '10226', { decision: 'same' })],
      decisiones: [{ rfc_norm: 'R1', estado: 'revisado', clave_conservar: '10045', claves_retirar: ['10226'], nota: null, decidido_el: '2026-12-16T18:00:00Z', decidido_por_nombre: 'Perla' }],
    });
    const [g] = (await svc.duplicadosDeKepler(ACTOR)).grupos;
    expect(g).toMatchObject({ estado: 'revisado', clave_conservar: '10045', decidido_por_nombre: 'Perla', reabierto: false });
  });

  it('⛔ NEGATIVA: si entró otra clave, la decisión vieja ya no se pinta como vigente', async () => {
    const { svc } = armar({
      filas: ['10045', '10226', 'C1003'].map((c) => clave('R1', c, { decision: 'reopened' })),
      decisiones: [{ rfc_norm: 'R1', estado: 'revisado', clave_conservar: '10045', claves_retirar: ['10226'], nota: null, decidido_el: '2026-12-16T18:00:00Z', decidido_por_nombre: 'Perla' }],
    });
    const [g] = (await svc.duplicadosDeKepler(ACTOR)).grupos;
    expect(g).toMatchObject({ estado: 'pendiente', reabierto: true, clave_conservar: null, decidido_por_nombre: null });
  });
});

describe('[ALC.10.4.2] en qué orden se revisan', () => {
  const g = (c: string, p: Partial<GrupoDuplicado>): GrupoDuplicado => ({
    claves: [{ clave: c }] as GrupoDuplicado['claves'], mismo_nombre: false, pareja_clave_vieja: false, estado: 'pendiente',
    clave_conservar: null, claves_retirar: [], nota: null, decidido_por_nombre: null, decidido_el: null, activas: 2,
    reabierto: false, ...p,
  });

  it('primero lo pendiente con una sola clave que vende; lo que no vende y lo decidido, al final', () => {
    const lista = [
      g('decidido', { estado: 'revisado', activas: 1 }), g('muerto', { activas: 0 }), g('dos-vivas', { activas: 2 }),
      g('una-viva', { activas: 1 }), g('una-viva-mismo-nombre', { activas: 1, mismo_nombre: true }),
    ];
    expect(lista.sort(ordenDeRevision).map((x) => x.claves[0].clave))
      .toEqual(['una-viva-mismo-nombre', 'una-viva', 'dos-vivas', 'muerto', 'decidido']);
  });
});

describe('[ALC.10.4.2] se decide sobre el grupo completo', () => {
  const escribio = (sql: string[]) => sql.some((s) => /INSERT INTO/.test(s));

  it('contesta sólo el grupo decidido, sin volver a leer la bandeja', async () => {
    const { svc, sql } = armar({ guardado: { decidido_el: '2026-12-16T18:00:00Z', decidido_por_nombre: 'Perla' } });
    const r = await svc.decidirDuplicado({ claves: ['10045', '10226'], estado: 'revisado', clave_conservar: '10045', nota: ' la vieja ' }, ACTOR);
    expect(r).toEqual({
      estado: 'revisado', clave_conservar: '10045', claves_retirar: ['10226'], nota: 'la vieja',
      decidido_por_nombre: 'Perla', decidido_el: '2026-12-16T18:00:00.000Z',
    });
    expect(sql.some((s) => s.includes('alc:duplicados-existentes'))).toBe(false);
  });

  it('⛔ NEGATIVA: si falta una clave del grupo no se guarda, y dice cuál', async () => {
    const { svc, sql } = armar({ delGrupo: [{ rfc: 'XYZA900101003', faltan: ['C1003'], sobran: [] }] });
    const p = svc.decidirDuplicado({ claves: ['10045', '10226'], estado: 'no_es_duplicado' }, ACTOR);
    await expect(p).rejects.toThrow(ConflictException);
    await expect(p).rejects.toThrow(/C1003/);
    expect(escribio(sql)).toBe(false);
  });

  it('⛔ NEGATIVA: una clave que no comparte el RFC no entra de contrabando', async () => {
    const { svc, sql } = armar({ delGrupo: [{ rfc: 'XYZA900101003', faltan: [], sobran: ['20350'] }] });
    await expect(svc.decidirDuplicado({ claves: ['10045', '20350'], estado: 'no_es_duplicado' }, ACTOR)).rejects.toThrow(BadRequestException);
    expect(escribio(sql)).toBe(false);
  });
});

describe('[ALC.10.4.1] fichas que no coinciden: las claves de crédito están vivas', () => {
  it('C1xxx y CR1xxx cuentan como vivas; las de dos y tres dígitos y las de ceros, como viejas', async () => {
    const svc = Object.create(CustomerOnboardingService.prototype) as CustomerOnboardingService;
    const claves = ['10065', 'C1120', 'CR2123', '97', '00976', 'VTA-1'];
    Object.assign(svc as object, { tk: { run: async (fn: (trx: unknown) => Promise<unknown>) => fn({
      raw: async (q: string) => ({ rows: q.includes('v_cliente_divergencia_kepler')
        ? claves.map((c) => ({ clave: c, casilla: 'c10', rotulo: 'RFC', valores: [], bases_con_dato: 2, bases_vacias: 0, nombre: c, bases: [] })) : [{}] }),
    }) } });
    const { clientes } = await svc.divergenciaDeKepler({ ...ACTOR, puedeKepler: true });
    expect(Object.fromEntries(clientes.map((c) => [c.clave, c.viva])))
      .toEqual({ '10065': true, C1120: true, CR2123: true, '97': false, '00976': false, 'VTA-1': false });
  });
});
