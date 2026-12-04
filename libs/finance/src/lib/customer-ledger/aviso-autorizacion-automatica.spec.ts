/**
 * `[GP.A.3.c]` Pruebas de la ENTREGA del aviso. Lo que se prueba acá es lo que ADR-053 exige: que lo que
 * no salió quede escrito como no salido, y nunca como enviado.
 *
 * El texto del correo ya está probado aparte (`aviso-autorizacion-automatica.contract.spec`).
 */
import {
  AvisoAutorizacionAutomaticaService, LEER_SQL, MARCAR_AVISADOS, QUIEN_PUEDE_SQL,
} from './aviso-autorizacion-automatica.service';

type Fila = Record<string, unknown>;

const FILA: Fila = {
  id: 'a1', sucursal: '08', serie: 1, folio: '0004706', cliente: 'C1013', cliente_nombre: 'BERONICA SERVIN',
  importe_con_iva: '1234.50', cuando: '2026-12-03T18:30:00.000Z', limite: '50000', comprometido: '6563.44',
  estado: 'escrito', avisado_at: null, visto_at: null, visto_by: null,
};

/**
 * La base, falsa pero con la misma forma: `raw` contesta según el SQL que le toca. Así la prueba
 * ejercita el SQL real que va a prod, aunque no lo corra contra Postgres.
 */
const fakes = (opciones: { gente?: Fila[]; filas?: Fila[]; mailer?: unknown; extra?: string } = {}) => {
  const marcados: Array<{ resultado: Record<string, unknown>; ids: string[] }> = [];
  const trx = {
    raw: async (sql: string, binds?: unknown[]) => {
      if (sql.includes('identity.role_permissions')) return { rows: opciones.gente ?? [] };
      if (sql.startsWith('\n  UPDATE finance.order_authorizations') || sql.includes('SET avisado_at')) {
        const b = binds as [string, string[]];
        marcados.push({ resultado: JSON.parse(b[0]), ids: b[1] });
        return { rows: [] };
      }
      return { rows: opciones.filas ?? [] };
    },
  };
  const tk = { run: async (cb: (t: unknown) => unknown) => cb(trx) };
  const enviados: Array<Record<string, unknown>> = [];
  const mailer = opciones.mailer ?? {
    isConfigured: () => true,
    send: async (m: Record<string, unknown>) => { enviados.push(m); return { ok: true }; },
  };
  const svc = new AvisoAutorizacionAutomaticaService(tk as never, mailer as never);
  Object.defineProperty(svc, 'correosExtra', { get: () => (opciones.extra ?? '').split(',').map((s) => s.trim()).filter(Boolean) });
  Object.defineProperty(svc, 'liga', { get: () => undefined });
  return { svc, marcados, enviados };
};

describe('[GP.A.3.c] la entrega se MIDE, no se supone', () => {
  it('con destinatarios, el correo sale y la fila queda marcada «enviado»', async () => {
    const { svc, marcados, enviados } = fakes({
      filas: [FILA], gente: [{ username: 'a', nombre: 'Ana', email: 'ana@megadulces.com.mx' }],
    });
    expect(await svc.avisarPendientes()).toBe(1);
    expect(enviados).toHaveLength(1);
    expect(marcados[0].resultado['correo']).toBe('enviado');
    expect(marcados[0].ids).toEqual(['a1']);
  });

  it('⭐⭐ sin NADIE con correo, el aviso queda «omitido» con su motivo — nunca «enviado»', async () => {
    // El caso real de prod (2026-12-03): las dos personas de Crédito y cobranza, sin correo capturado.
    const { svc, marcados, enviados } = fakes({
      filas: [FILA],
      gente: [{ username: 'gloria_vera', nombre: 'Gloria Vera', email: null },
        { username: 'paula_alanis', nombre: 'Paula Alanis', email: null }],
    });
    await svc.avisarPendientes();
    expect(enviados).toEqual([]);
    expect(marcados[0].resultado['correo']).toBe('omitido');
    expect(String(marcados[0].resultado['motivo'])).toContain('correo capturado');
    expect(marcados[0].resultado['sin_correo']).toEqual(['Gloria Vera', 'Paula Alanis']);
  });

  it('⭐ y aun así la PANTALLA queda como entregada: es el canal que no depende del correo de nadie', async () => {
    const { svc, marcados } = fakes({ filas: [FILA], gente: [{ username: 'g', nombre: 'Gloria', email: null }] });
    await svc.avisarPendientes();
    expect(marcados[0].resultado['pantalla']).toBe('entregado');
  });

  it('⛔ con el SMTP apagado queda «omitido» diciendo que el correo está apagado, no un envío fingido', async () => {
    const { svc, marcados } = fakes({
      filas: [FILA], gente: [{ username: 'a', nombre: 'Ana', email: 'ana@megadulces.com.mx' }],
      mailer: { isConfigured: () => false, send: async () => ({ ok: true }) },
    });
    await svc.avisarPendientes();
    expect(marcados[0].resultado['correo']).toBe('omitido');
    expect(String(marcados[0].resultado['motivo'])).toContain('apagado');
  });

  it('⛔ si el SMTP RECHAZA, queda «fallo» con el error del servidor', async () => {
    const { svc, marcados } = fakes({
      filas: [FILA], gente: [{ username: 'a', nombre: 'Ana', email: 'ana@megadulces.com.mx' }],
      mailer: { isConfigured: () => true, send: async () => ({ ok: false, error: '535 autenticación rechazada' }) },
    });
    await svc.avisarPendientes();
    expect(marcados[0].resultado['correo']).toBe('fallo');
    expect(marcados[0].resultado['motivo']).toBe('535 autenticación rechazada');
  });

  it('⛔ CONTROL NEGATIVO: sin pedidos por avisar no se manda nada ni se marca nada', async () => {
    const { svc, marcados, enviados } = fakes({ filas: [] });
    expect(await svc.avisarPendientes()).toBe(0);
    expect(enviados).toEqual([]);
    expect(marcados).toEqual([]);
  });

  it('⛔ si la base revienta, NO lanza: el carril que ya autorizó no se puede caer por el aviso', async () => {
    const tk = { run: async () => { throw new Error('prod no contestó'); } };
    const svc = new AvisoAutorizacionAutomaticaService(tk as never, undefined);
    await expect(svc.avisarPendientes()).resolves.toBe(0);
  });

  it('⛔ el parámetro de correos sueltos entra, y se marca enviado aunque nadie tenga correo capturado', async () => {
    const { svc, marcados, enviados } = fakes({
      filas: [FILA], gente: [{ username: 'g', nombre: 'Gloria', email: null }],
      extra: 'credito@megadulces.com.mx',
    });
    await svc.avisarPendientes();
    expect((enviados[0]['to'] as string[])).toEqual(['credito@megadulces.com.mx']);
    expect(marcados[0].resultado['correo']).toBe('enviado');
    expect(marcados[0].resultado['sin_correo']).toEqual(['Gloria']); // se sigue diciendo
  });
});

describe('[GP.A.3.c] el SQL dice lo que debe decir', () => {
  it('⭐⭐ sólo avisa lo que de verdad PASÓ en Kepler: un intento rechazado no se avisa como autorizado', () => {
    expect(LEER_SQL).toContain("a.estado IN ('escrito', 'ya_estaba')");
  });

  it('⛔ y sólo lo AUTOMÁTICO: lo que decidió una persona no se le avisa a esa persona', () => {
    expect(LEER_SQL).toContain('a.automatica = true');
    expect(LEER_SQL).toContain("a.accion = 'autorizar'");
  });

  it('⛔ marcar avisado exige que NO estuviera avisado: dos pasadas encimadas no avisan dos veces', () => {
    expect(MARCAR_AVISADOS).toContain('avisado_at IS NULL');
  });

  it('⛔ el permiso se busca por las TRES vías, no sólo por el rol de la ficha', () => {
    expect(QUIEN_PUEDE_SQL).toContain('identity.users');
    expect(QUIEN_PUEDE_SQL).toContain('identity.user_roles');
    expect(QUIEN_PUEDE_SQL).toContain('identity.user_permissions');
  });

  it('⛔ y con `permissions -> CLAVE`, NO con el operador `?` de JSONB (knex no lo escapa: 42P18)', () => {
    expect(QUIEN_PUEDE_SQL).toContain("permissions -> 'FINANCE_PEDIDOS_AUTORIZAR'");
    expect(QUIEN_PUEDE_SQL).not.toMatch(/permissions\s*\?/);
  });

  it('⛔ el límite sale de la FOTO del momento de decidir, no del `kdud` de hoy', () => {
    expect(LEER_SQL).toContain("a.regla #>> '{numeros,limite}'");
  });
});
