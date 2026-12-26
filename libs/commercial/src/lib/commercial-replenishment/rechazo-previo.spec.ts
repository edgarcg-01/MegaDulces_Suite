// Sin `import ... from 'vitest'`: la config usa `globals: true` (ver requisicion-oc.spec.ts).
import { readFileSync } from 'fs';
import { join } from 'path';
import { MOTIVO_YA_EN_KEPLER, rechazoPrevio, type RequisicionDocYaEnKeplerDto } from '@megadulces/contracts';
import { CommercialReplenishmentService, motivoSinRespuesta } from './commercial-replenishment.service';
import { conRechazoPrevio, motivoYaEnKepler } from './ya-en-kepler';

/**
 * `[PQ.202]` El aviso del duplicado conserva el rechazo que ya había. El caso es RQ-2026-05245
 * (2026-12-22): rechazada por la ficha de un producto y, minutos después, frenada por otra compra.
 */
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const ID = '11111111-2222-4333-8444-555555555555';
const DOC: RequisicionDocYaEnKeplerDto = {
  tipo: 'requisicion', sucursal: '01', folio: '0000279', fecha: '2026-12-22', suite: true, referencia: 'RQ-2026-05248',
  estado: 'A', total_ci: 1000, en_comun: 18, ligada_a: 'RQ-2026-05248',
};
const FRENO = motivoYaEnKepler([DOC]);
const RECHAZO = '1 renglón(es) no se pueden escribir: la ficha de Kepler (sucursal 01) no dice cuántas piezas trae la caja de 17456. '
  + 'No se escribió nada en Kepler: completa la caja en esa ficha, o captura la orden a mano allá.';

describe('[PQ.202] el texto', () => {
  it('⭐ conserva los dos motivos, y las pantallas siguen reconociendo el duplicado', () => {
    const m = conRechazoPrevio(FRENO, RECHAZO);
    expect(m.startsWith(FRENO)).toBe(true);
    expect(rechazoPrevio(m)).toBe(RECHAZO);
    // La expresión se lee de la pantalla, no se copia: si allá cambia, esta prueba lo nota.
    const pant = readFileSync(join(__dirname, '..', '..', '..', '..', '..', 'apps', 'view', 'src', 'app', 'modules', 'compras', 'requisicion-en-kepler.ts'), 'utf8');
    const rx = /const RX_FRENO = \/(.+)\/;/.exec(pant);
    expect(rx).not.toBeNull();
    expect(new RegExp(rx![1]).exec(m)?.[1]).toBe('requisición 0000279 del 22-12 (la mandó la Suite con la RQ-2026-05248)');
  });

  it('repetirlo no duplica, y si cambian los documentos el rechazo sigue', () => {
    const m = conRechazoPrevio(FRENO, RECHAZO);
    expect(conRechazoPrevio(FRENO, m)).toBe(m);
    const otro = motivoYaEnKepler([{ ...DOC, folio: '0000300' }]);
    expect(conRechazoPrevio(otro, m)).toBe(conRechazoPrevio(otro, RECHAZO));
  });

  it('NEGATIVA: sin rechazo previo queda igual que antes', () => {
    for (const a of [null, undefined, '', '  ', FRENO, 'No se envió: Kepler ya tiene OC 1 de este proveedor en esta sucursal. No hay que hacer nada más.']) {
      expect(conRechazoPrevio(FRENO, a)).toBe(FRENO);
    }
    expect(rechazoPrevio(FRENO)).toBeNull();
    expect(rechazoPrevio(RECHAZO)).toBeNull();
    expect(FRENO.startsWith(MOTIVO_YA_EN_KEPLER)).toBe(true);
  });

  it('NEGATIVA: lo pasajero no se conserva', () => {
    const cab = { estado: 'approved', wname: 'Padre Hidalgo', approved_at: '2026-12-23T02:23:58Z' };
    for (const a of [
      motivoSinRespuesta(cab, 'compra', '01', new Error('connection timeout')),
      motivoSinRespuesta(cab, 'compra', '01', new Error('algo raro')),
      'La escritura a Kepler de la sucursal 01 (compra) está apagada desde la Suite',
      'Tope diario del servidor 01 alcanzado: 5 de 5 requisiciones hoy',
      'La Suite no tiene conexión con Kepler de Padre Hidalgo',
      'No se sabe si quedó en Kepler (falló al confirmar: x)',
    ]) expect(conRechazoPrevio(FRENO, a)).toBe(FRENO);
  });
});

/** Un servicio con una sola requisición en memoria: el `kepler_error` se lee y se escribe de verdad. */
function armar(inicial: string | null, entreLecturaYEscritura?: string) {
  const fila = { kepler_error: inicial };
  const trx: any = () => {
    let esperado: { v: unknown } | null = null;
    const b: any = new Proxy({}, { get(_t, p) {
      if (p === 'then') return undefined;
      if (p === 'first') return async () => ({ ...fila });
      if (p === 'whereRaw') return (_s: string, v: unknown[]) => { esperado = { v: v[0] }; return b; };
      if (p === 'update') return async (set: { kepler_error: string }) => {
        if (esperado && esperado.v !== fila.kepler_error) return 0;
        Object.assign(fila, set); return 1;
      };
      return () => b;
    } });
    return b;
  };
  trx.raw = async (sql: string) => {
    const rows = sql.includes('ya_en_kepler') ? [{ id: ID, kepler_error: fila.kepler_error, ya_en_kepler: [DOC] }] : [{ docs: [DOC] }];
    if (entreLecturaYEscritura) fila.kepler_error = entreLecturaYEscritura;
    return { rows };
  };
  const tk = { run: async (fn: (t: unknown) => unknown) => fn(trx) };
  const entregar = vi.fn();
  const svc: any = new CommercialReplenishmentService(tk as never,
    { requireTenantId: () => TENANT, get: () => ({ tenantId: TENANT, userId: null }) } as never, {} as never, {} as never,
    { entregar, disponible: async () => true } as never);
  return { svc, fila, entregar };
}

describe('[PQ.202] los dos caminos que escriben el freno', () => {
  it('⭐ el botón «Reintentar» conserva el rechazo y no le habla a Kepler', async () => {
    const { svc, fila, entregar } = armar(RECHAZO);
    await expect(svc.pushToKepler(ID)).rejects.toThrow('17456');
    expect(rechazoPrevio(fila.kepler_error)).toBe(RECHAZO);
    expect(entregar).not.toHaveBeenCalled();
  });

  it('⭐ el reintento automático también, y una segunda vuelta no lo cambia', async () => {
    const { svc, fila } = armar(RECHAZO);
    await svc.reintentarKepler(TENANT);
    const uno = fila.kepler_error;
    expect(rechazoPrevio(uno)).toBe(RECHAZO);
    await svc.reintentarKepler(TENANT);
    expect(fila.kepler_error).toBe(uno);
  });

  it('⛔ un rechazo anotado mientras corre el reintento automático no se pisa', async () => {
    const { svc, fila } = armar(null, RECHAZO);
    await svc.reintentarKepler(TENANT);
    expect(fila.kepler_error).toBe(RECHAZO);
  });
});
