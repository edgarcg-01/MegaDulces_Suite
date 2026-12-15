/**
 * `[PDV.AUT]` AUT.3 R1 — El límite de gaveta sale de la Suite (con dueño y vigencia) y viaja en el turno. Los actos se
 * arman con las MISMAS funciones que la pantalla y se sellan con `LibroCaja`: la prueba cruza acto → libro → turno.
 */
import { createHash, randomUUID } from 'node:crypto';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { problemasDelEvento, type EventoCaja, type LimiteGavetaRespuesta, type RespuestaLoteCaja } from '@megadulces/contracts/pos/protocolo-caja';
import { AlmacenEnMemoria, LibroCaja } from './libro-caja';
import { actoTurnoAbierto } from './actos-caja';
import { turnoDelLibro } from './turno-del-libro';
import {
  guardarLimite, leerLimiteGuardado, limiteDelActo, limiteQueRige, llaveDelLimite, nivelDeGaveta, type LimiteDelTurno,
} from './limite-gaveta';
import { LimiteGavetaService } from './limite-gaveta.service';

const CAJA = '7b0e4a52-1c3d-4e5f-8a9b-0c1d2e3f4a5b';
const LIM: LimiteDelTurno = { id: 'regla-1', aviso: 1000, maximo: 1500, alcance: 'sucursal' };
const resp = (o: Partial<NonNullable<LimiteGavetaRespuesta['limite']>> | null = {}): LimiteGavetaRespuesta => ({
  device_id: CAJA, warehouse_code: '04', fecha: '2026-12-15', generated_at: '2026-12-15T15:00:00.000Z',
  freshness: { data_as_of: '2026-12-15T15:00:00.000Z', status: 'fresh', stale: false, age_human: 'segundos', inputs: [] },
  limite: o === null ? null : { id: 'regla-1', aviso: 1000, maximo: 1500, moneda: 'MXN', alcance: 'sucursal', vigente_desde: '2026-12-01', vigente_hasta: null, ...o },
});

const todoNuevo = (evs: EventoCaja[]): RespuestaLoteCaja => {
  const max = Math.max(...evs.map((e) => e.seq));
  return { device_id: evs[0].device_id, marca: max, max, huecos: [], resultados: evs.map((e) => ({ event_id: e.event_id, seq: e.seq, estado: 'nuevo' as const })) };
};
function libro() {
  return new LibroCaja(new AlmacenEnMemoria(), {
    sha256: async (t) => createHash('sha256').update(t, 'utf8').digest('hex'),
    uuid: randomUUID, ahora: () => new Date('2026-12-15T09:00:00-06:00'),
    candado: (_n, fn) => fn(), subir: async (_id, evs) => todoNuevo(evs),
  });
}

describe('[PDV.AUT] AUT.3 — el nivel de la gaveta con el límite del turno', () => {
  it('sin límite fijado se dice (sin_limite), aunque haya mucho efectivo: no se inventa un número (DL3)', () => {
    expect(nivelDeGaveta(1_000_000, null)).toBe('sin_limite');
  });

  it('los umbrales: debajo del aviso ok; desde el aviso, aviso; desde el máximo, máximo', () => {
    expect([999.99, 1000, 1499.99, 1500, 2000].map((e) => nivelDeGaveta(e, LIM))).toEqual(['ok', 'aviso', 'aviso', 'maximo', 'maximo']);
  });
});

describe('[PDV.AUT] AUT.3 — qué límite rige hoy', () => {
  it('el de este equipo, vigente hoy', () => {
    expect(limiteQueRige(resp(), CAJA, '2026-12-15')).toEqual(LIM);
  });

  it('vigente_hasta es exclusivo: el día que termina ya no rige; el día antes, sí', () => {
    expect(limiteQueRige(resp({ vigente_hasta: '2026-12-15' }), CAJA, '2026-12-15')).toBeNull();
    expect(limiteQueRige(resp({ vigente_hasta: '2026-12-16' }), CAJA, '2026-12-15')).toEqual(LIM);
  });

  it('NEGATIVA: lo de otro equipo, lo que no empieza todavía y la respuesta sin límite no rigen', () => {
    expect(limiteQueRige(resp(), 'otra-caja', '2026-12-15')).toBeNull();
    expect(limiteQueRige(resp({ vigente_desde: '2026-12-16' }), CAJA, '2026-12-15')).toBeNull();
    expect(limiteQueRige(resp(null), CAJA, '2026-12-15')).toBeNull();
    expect(limiteQueRige(null, CAJA, '2026-12-15')).toBeNull();
  });
});

describe('[PDV.AUT] AUT.3 — el límite viaja en el turno (DL4)', () => {
  it('el turno_abierto lleva su límite, la central lo aceptaría, y al rearmar el turno vuelve igual', async () => {
    const l = libro();
    await l.registrada('04', 'Caja 1');
    const ev = await l.anotar(actoTurnoAbierto('CAJERA1', { '500': 2 }, LIM));
    expect(problemasDelEvento(ev)).toEqual([]);
    expect(ev.payload['limite_gaveta']).toEqual({ id: 'regla-1', aviso: 1000, maximo: 1500, alcance: 'sucursal', moneda: 'MXN' });
    expect((await l.turnoAbierto())?.limite).toEqual(LIM);
  });

  it('sin límite fijado, el turno lo dice con null (no lo omite) y se rearma sin límite', async () => {
    const l = libro();
    await l.registrada('04', 'Caja 1');
    const ev = await l.anotar(actoTurnoAbierto('CAJERA1', { '500': 2 }, null));
    expect('limite_gaveta' in ev.payload).toBe(true);
    expect(ev.payload['limite_gaveta']).toBeNull();
    expect((await l.turnoAbierto())?.limite).toBeNull();
  });

  it('un turno anterior a AUT.3 (sin la llave) se rearma sin límite', () => {
    const base = { v: 1, device_id: 'd', warehouse_code: '04', actor: 'C', authorized_by: null, prev_hash: null, hash: 'h', occurred_at: '2026-12-15T09:00:00-06:00' };
    const t = turnoDelLibro([{ ...base, event_id: 'a', seq: 1, kind: 'turno_abierto', payload: { fondo: 100 } }] as EventoCaja[]);
    expect(t?.limite).toBeNull();
  });

  it('NEGATIVA: un límite a medias en el turno frena; no se adivina', () => {
    expect(() => limiteDelActo({ id: 'x', aviso: 'mucho', maximo: 2, alcance: 'sucursal' })).toThrow(/incompleto/);
    expect(() => limiteDelActo({ aviso: 1, maximo: 2, alcance: 'sucursal' })).toThrow(/incompleto/);
    expect(() => limiteDelActo({ id: 'x', aviso: 1, maximo: 2, alcance: 'otra' })).toThrow(/incompleto/);
  });
});

describe('[PDV.AUT] AUT.3 — lo guardado en el equipo', () => {
  const almacen = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, m };
  };

  it('se guarda por equipo y se lee igual', () => {
    const s = almacen();
    guardarLimite(s, resp());
    expect(leerLimiteGuardado(s, CAJA)).toEqual(resp());
    expect([...s.m.keys()]).toEqual([llaveDelLimite(CAJA)]);
  });

  it('NEGATIVA: nada guardado, basura o lo de otro equipo bajo esta llave: null', () => {
    const s = almacen();
    expect(leerLimiteGuardado(s, CAJA)).toBeNull();
    s.setItem(llaveDelLimite(CAJA), '{no es json');
    expect(leerLimiteGuardado(s, CAJA)).toBeNull();
    s.setItem(llaveDelLimite(CAJA), JSON.stringify({ ...resp(), device_id: 'otra' }));
    expect(leerLimiteGuardado(s, CAJA)).toBeNull();
    expect(leerLimiteGuardado(undefined, CAJA)).toBeNull();
  });
});

describe('[PDV.AUT] AUT.3 — la caja lo baja de la central, saltando el service worker', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), LimiteGavetaService] });
    globalThis.localStorage?.removeItem(llaveDelLimite(CAJA));
  });
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('pide el de su equipo con ngsw-bypass y lo guarda para trabajar sin red', async () => {
    const svc = TestBed.inject(LimiteGavetaService);
    const http = TestBed.inject(HttpTestingController);
    const p = svc.bajar(CAJA);
    const req = http.expectOne((q) => q.url.endsWith('/commercial/pos/cash-limits/current'));
    expect(req.request.params.get('device_id')).toBe(CAJA);
    expect(req.request.headers.has('ngsw-bypass')).toBe(true);
    req.flush(resp());
    expect(await p).toEqual(resp());
    expect(svc.guardado(CAJA)).toEqual(resp());
  });
});
