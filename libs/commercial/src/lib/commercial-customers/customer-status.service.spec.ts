import { CustomerStatusService } from './customer-status.service';

/**
 * `[ALC.7.13]` El verbo de la baja, contra una base fingida. Lo que se ejerce acá es la **decisión**
 * (qué se asienta, qué no y qué contesta), no el SQL: eso se prueba contra base real en R2.
 */

interface Estado {
  bases: number | null;
  vigente: Record<string, unknown> | null;
  insertados: Record<string, unknown>[];
  candados: string[];
  ligaCliente: string | null;
}

function baseFingida(e: Estado) {
  const consulta = (tabla: string) => {
    const q: any = {
      _w: {} as Record<string, unknown>,
      where(w: Record<string, unknown>) { Object.assign(q._w, w); return q; },
      whereRaw() { return q; },
      whereNull() { return q; },
      first() {
        if (tabla === 'commercial.v_customer_status') return Promise.resolve(e.vigente ?? undefined);
        if (tabla === 'commercial.customers') return Promise.resolve(e.ligaCliente ? { id: e.ligaCliente } : undefined);
        return Promise.resolve(undefined);
      },
      insert(fila: Record<string, unknown>) { e.insertados.push(fila); return q; },
      returning() { return Promise.resolve([{ id: 'ev-1' }]); },
    };
    return q;
  };
  const trx: any = (tabla: string) => consulta(tabla);
  trx.raw = (sql: string, v?: unknown[]) => {
    if (sql.includes('pg_advisory_xact_lock')) { e.candados.push(String(v?.[0])); return Promise.resolve({ rows: [] }); }
    if (sql.includes('kepler_ods.kdud')) {
      if (e.bases === null) return Promise.reject(new Error('el ODS no contestó'));
      return Promise.resolve({ rows: [{ n: e.bases }] });
    }
    return Promise.resolve({ rows: [] });
  };
  return trx;
}

function servicio(parcial: Partial<Estado> = {}) {
  const e: Estado = { bases: 9, vigente: null, insertados: [], candados: [], ligaCliente: null, ...parcial };
  const tk = { run: (fn: (trx: unknown) => unknown) => fn(baseFingida(e)) } as any;
  const ctx = { get: () => ({ userId: 'u-1' }) } as any;
  return { svc: new CustomerStatusService(tk, ctx), e };
}

const BAJA = { erp_customer_code: ' c00123 ', motivo: 'cerró el local', confirmar_avisos: true };

describe('[ALC.7.13] asentar una baja', () => {
  it('asienta una fila, con la clave normalizada y el motivo recortado', async () => {
    const { svc, e } = servicio();
    const r = await svc.cambiar('baja', BAJA);
    expect(r.resultado).toBe('asentado');
    expect(e.insertados).toHaveLength(1);
    expect(e.insertados[0]['erp_customer_code']).toBe('C00123');
    expect(e.insertados[0]['action']).toBe('baja');
    expect(e.insertados[0]['created_by']).toBe('u-1');
  });

  it('⭐ nace pendiente en Kepler, y lo dice: no se pinta de verde', async () => {
    const { svc, e } = servicio();
    const r = await svc.cambiar('baja', BAJA);
    expect(e.insertados[0]['kepler_status']).toBe('pendiente');
    expect(r.kepler_pendiente).toBe(true);
  });

  it('toma un candado por clave: el doble clic no asienta dos veces', async () => {
    const { svc, e } = servicio();
    await svc.cambiar('baja', BAJA);
    expect(e.candados).toEqual(['alc713:C00123']);
  });

  it('liga a la ficha de la Suite cuando esa clave tiene una', async () => {
    const { svc, e } = servicio({ ligaCliente: 'cli-9' });
    await svc.cambiar('baja', BAJA);
    expect(e.insertados[0]['customer_id']).toBe('cli-9');
  });

  it('y la deja en nulo cuando no la tiene: la mitad del maestro no está en la Suite', async () => {
    const { svc, e } = servicio();
    await svc.cambiar('baja', BAJA);
    expect(e.insertados[0]['customer_id']).toBeNull();
  });
});

describe('[ALC.7.13] lo que NO se asienta', () => {
  it('sin motivo se rechaza y no escribe nada', async () => {
    const { svc, e } = servicio();
    const r = await svc.cambiar('baja', { ...BAJA, motivo: ' ' });
    expect(r.resultado).toBe('rechazado');
    expect(e.insertados).toHaveLength(0);
    expect(r.hallazgos.some((h) => h.campo === 'motivo' && h.gravedad === 'bloquea')).toBe(true);
  });

  it('una clave que no está en ninguna base se rechaza', async () => {
    const { svc, e } = servicio({ bases: 0 });
    const r = await svc.cambiar('baja', BAJA);
    expect(r.resultado).toBe('rechazado');
    expect(e.insertados).toHaveLength(0);
  });

  it('⭐ un aviso sin reconocer frena el acto: un aviso que nadie acusa es un aviso que nadie leyó', async () => {
    const { svc, e } = servicio();
    const r = await svc.cambiar('baja', { ...BAJA, confirmar_avisos: false });
    expect(r.resultado).toBe('rechazado');
    expect(e.insertados).toHaveLength(0);
    expect(r.hallazgos.some((h) => h.campo === 'kepler')).toBe(true);
  });
});

describe('[ALC.7.13] repetir no duplica', () => {
  const YA_DE_BAJA = { status: 'baja', last_action: 'baja', last_reason: 'cerró', since: '2026-12-01T00:00:00Z', by_user: 'u-0', kepler_status: 'pendiente' };

  it('dar de baja lo que ya está de baja contesta ya_estaba y no escribe', async () => {
    const { svc, e } = servicio({ vigente: YA_DE_BAJA });
    const r = await svc.cambiar('baja', BAJA);
    expect(r.resultado).toBe('ya_estaba');
    expect(e.insertados).toHaveLength(0);
  });

  it('reactivar lo que está activo contesta ya_estaba y no escribe', async () => {
    const { svc, e } = servicio();
    const r = await svc.cambiar('reactivacion', BAJA);
    expect(r.resultado).toBe('ya_estaba');
    expect(e.insertados).toHaveLength(0);
  });

  it('reactivar lo que está de baja SÍ asienta: se revierte, no se corrige (ley 3)', async () => {
    const { svc, e } = servicio({ vigente: YA_DE_BAJA });
    const r = await svc.cambiar('reactivacion', { ...BAJA, motivo: 'volvió a abrir' });
    expect(r.resultado).toBe('asentado');
    expect(e.insertados[0]['action']).toBe('reactivacion');
  });
});

describe('[ALC.7.13] cuando el ODS no contesta', () => {
  it('⭐ no se trata como cero bases: avisa y deja asentar', async () => {
    const { svc, e } = servicio({ bases: null });
    const r = await svc.cambiar('baja', BAJA);
    expect(r.resultado).toBe('asentado');
    expect(r.estado.bases_kepler).toBeNull();
    expect(e.insertados).toHaveLength(1);
  });
});

describe('[ALC.7.13] el estado vigente', () => {
  it('una clave sin un solo evento está activa', async () => {
    const { svc } = servicio();
    const s = await svc.estado('c00123');
    expect(s).toMatchObject({ erp_customer_code: 'C00123', status: 'activo', ultima_accion: null });
  });
});
