/**
 * `[RH.31.4]` `[RH.31.5]` `[RH.31.7]` Las piezas chicas de «el reloj no pierde checadas».
 *   · RH.31.4 — si el reloj no contestaba al arrancar el lector, la lectura inicial se vuelve a intentar (antes, nunca).
 *   · RH.31.5 — una checada con fecha imposible no deja la marca de agua en el futuro, y la API la guarda y la dice.
 *   · RH.31.7 — un renombrado que se rindió regresa al nombre que el reloj TIENE (el del respaldo).
 * El lector corre su código REAL (`reloj.js`); sólo el reloj, la red y la cola son dobles.
 */
import path from 'path';
import { avisoFechaImposible, checadasConFechaImposible } from './ingest-batch';
import { nombreDelRespaldo } from './logic/relojes';

const AGENTE = path.resolve(__dirname, '../../../../../database/importers/checadores/agente');
let leeBien = false;
const leer = vi.fn(async () => {
  if (!leeBien) throw new Error('no hay ningún equipo con el 4370 abierto');
  return { serie: null, info: { logCounts: 0, userCounts: 0 }, horaReloj: null, logs: [], users: [] };
});
const Modulo = require('module') as { _load: (req: string, ...r: unknown[]) => unknown };
const cargaOriginal = Modulo._load;
const RUTA = path.join(AGENTE, 'reloj.js');
Modulo._load = function (req: string, ...r: unknown[]) {
  if (req === 'node-zklib' || req.startsWith('node-zklib/')) return function ZKVacio() { /* sin reloj */ };
  const m = cargaOriginal.call(this, req, ...r) as Record<string, unknown>;
  if (req === './descubrir') return { ...m, descubrir: async () => ({ ip: '10.0.0.1', cambio: false }) };
  if (req === './zk/lectura-verificada') return {
    ...m, conectar: async () => ({ getInfo: async () => ({ logCounts: 0, userCounts: 0 }), zklibTcp: {} }),
    cerrar: async () => undefined, leerVerificado: leer,
  };
  if (req === './zk/eventos') return { ...m, escucharAvisosDelReloj: () => () => undefined };
  return m;
};
delete require.cache[RUTA];
const { RelojJob, marcaDelLote } = require(RUTA);
delete require.cache[RUTA];
Modulo._load = cargaOriginal;

describe('[RH.31.5] la marca de agua no se va al futuro', () => {
  const ahora = new Date('2026-12-17T10:00:00').getTime();
  const f = (fechaHora: string) => ({ fechaHora });
  it('⭐ una checada fechada en 2099 no mueve la marca: sube a la más nueva POSIBLE', () => {
    expect(marcaDelLote([f('2026-12-17T09:00:00'), f('2099-01-01T00:00:00'), f('2026-12-17T09:30:00')], ahora)).toBe('2026-12-17T09:30:00');
  });
  it('un reloj adelantado unas horas sí cuenta (es una checada real)', () => {
    expect(marcaDelLote([f('2026-12-17T15:00:00')], ahora)).toBe('2026-12-17T15:00:00');
  });
  it('⛔ NEGATIVA — sólo fechas imposibles (2000 o 2099): null, la marca se queda donde estaba', () => {
    expect(marcaDelLote([f('2000-01-01T08:00:00'), f('2099-01-01T08:00:00')], ahora)).toBeNull();
  });
});

describe('[RH.31.5] la API guarda y dice las checadas con fecha imposible', () => {
  const limiteLocal = '2026-12-18 10:00:00';
  it('separa las de antes de 2001 y las de más de un día adelante; las buenas y las mal formadas no', () => {
    const r = checadasConFechaImposible([
      { codigo: '1', fechaHora: '2026-12-17T08:00:00' }, { codigo: '2', fechaHora: '2000-01-01T08:00:00' },
      { codigo: '3', fechaHora: '2099-01-01T08:00:00' }, { codigo: '4', fechaHora: 'basura' }, { codigo: '', fechaHora: '2000-01-01T08:00:00' },
    ], { limiteLocal });
    expect(r.map((c) => c.codigo)).toEqual(['2', '3']);
    expect(avisoFechaImposible(r)).toMatch(/^2 checada\(s\) con fecha imposible \(p\. ej\. 2000-01-01 08:00:00\)/);
  });
  it('⛔ NEGATIVA — sin imposibles no hay aviso (el reloj queda sin error)', () => {
    expect(avisoFechaImposible(checadasConFechaImposible([{ codigo: '1', fechaHora: '2026-12-17T08:00:00' }], { limiteLocal }))).toBeNull();
  });
});

describe('[RH.31.7] el nombre que el reloj tiene, del respaldo', () => {
  it('lee el nombre del respaldo del agente, sin ceros de relleno', () => {
    expect(nombreDelRespaldo({ uid: 7, userId: '15', nombre: 'PERSONA PRUEBA\u0000\u0000' })).toBe('PERSONA PRUEBA');
  });
  it('⛔ NEGATIVA — sin respaldo o sin nombre: null (no se adivina)', () => {
    expect(nombreDelRespaldo(null)).toBeNull();
    expect(nombreDelRespaldo({ uid: 7 })).toBeNull();
    expect(nombreDelRespaldo('texto')).toBeNull();
  });
});

describe('[RH.31.4] la lectura inicial se reintenta si el reloj no contestaba al arrancar', () => {
  let job: InstanceType<typeof RelojJob>;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'setImmediate'] });
    vi.setSystemTime(new Date('2026-12-17T07:00:00'));
    leeBien = false; leer.mockClear();
    job = new RelojJob({ serie: 'PH1', ip: '10.0.0.1', puerto: 4370, alias: 'PH' }, {
      cola: { encolar: () => 0, marca: () => null, pendientes: () => [], confirmar: () => undefined, subirMarca: () => undefined },
      enviador: { enviarLote: async () => ({ ok: true }), callado: () => 0, latido: async () => undefined, siguienteEspera: () => 1e9 },
      intervalos: { corregirHora: false, backfillMin: 60 }, log: () => undefined,
    });
    job.horaNoAntesDe = Infinity;
    job.listaNoAntesDe = Infinity;
    job.atenderComandos = async () => undefined;
    job.soltarSocket = async () => undefined;
  });
  afterEach(async () => { job.corriendo = false; for (const t of Object.values(job.timers)) { clearInterval(t as never); clearTimeout(t as never); } vi.useRealTimers(); });

  it('⭐ falla al arrancar; al volver la sesión (pasada la pausa) se reintenta y queda hecha', async () => {
    await job.arrancar(0);
    await vi.advanceTimersByTimeAsync(0);                     // la lectura inicial: el reloj no contesta
    expect(leer).toHaveBeenCalledTimes(1);
    expect(job.backfillInicialHecho).toBe(false);
    leeBien = true;
    vi.setSystemTime(Date.now() + 3 * 60_000);
    await job.reconectar('sesión perdida');
    await vi.advanceTimersByTimeAsync(0);
    expect(leer).toHaveBeenCalledTimes(2);
    expect(job.backfillInicialHecho).toBe(true);
  });

  it('⭐ en un reloj que avisa, la relectura de cada hora la reintenta mientras no salga (después ya no)', async () => {
    await job.arrancar(0);
    await vi.advanceTimersByTimeAsync(0);
    leeBien = true;
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(job.backfillInicialHecho).toBe(true);
    const n = leer.mock.calls.length;
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(leer.mock.calls.length).toBe(n);                   // ya salió: el árbitro de avisos manda
  });

  it('⛔ NEGATIVA — recién fallada, una reconexión inmediata NO encadena otra lectura (pausa de 2 min)', async () => {
    await job.arrancar(0);
    await vi.advanceTimersByTimeAsync(0);
    const n = leer.mock.calls.length;
    await job.reconectar('sesión perdida');
    await vi.advanceTimersByTimeAsync(0);
    expect(leer.mock.calls.length).toBe(n);
  });
});
