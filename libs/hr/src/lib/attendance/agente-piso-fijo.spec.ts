/**
 * `[RH.31.11]` El piso fijo: cada lectura completa del reloj manda AL MENOS los últimos 7 días, aunque la marca de agua
 * vaya adelante. Es lo que hace que una caída de red se reponga SOLA, sin una solución nueva cada vez.
 *
 * El caso (medido en prod el 23-dic-2026): el cable de PH falló del 15 al 21-dic. Lo avisado en vivo al volver subió la
 * marca al 21-dic 15:48, la ventana de 36 h dejó fuera del 15 al 19, y el lector no
 * vuelve atrás de la marca menos 36 h: la memoria del reloj tenía la semana completa y la Suite, una fracción.
 *
 * Corre el código REAL del lector (`reloj.js`, `config.js`); sólo el reloj, la red y la cola son dobles.
 * ⛔ Prueba negativa: con el piso apagado (0), el mismo escenario deja fuera lo del 16 al 19.
 */
import path from 'path';

const AGENTE = path.resolve(__dirname, '../../../../../database/importers/checadores/agente');

type Log = { deviceUserId: string; recordTime: Date };
let memoria: Log[] = [];
const equipo = () => ({ logCounts: memoria.length, userCounts: 1 });
const sesion = () => ({ getInfo: async () => equipo(), zklibTcp: {} });
let fmt: (d: Date) => { fechaHora: string } = () => ({ fechaHora: '' });
const leer = vi.fn(async () => ({
  serie: null, info: equipo(), horaReloj: null, logs: memoria.map((l) => ({ ...l })), users: [{ userId: '96', name: 'X' }],
}));

// Se sustituye `Module.prototype.require` y no `Module._load`: Bun ignora `_load` y buscaría la librería real.
const Modulo = require('module') as { prototype: { require: (req: string) => unknown } };
const cargaOriginal = Modulo.prototype.require;
const RUTA = path.join(AGENTE, 'reloj.js');
Modulo.prototype.require = function (req: string) {
  if (req === 'node-zklib' || req.startsWith('node-zklib/')) return function ZKVacio() { /* sin reloj */ };
  const m = cargaOriginal.call(this, req) as Record<string, unknown>;
  if (req === './descubrir') return { ...m, descubrir: async () => ({ ip: '10.0.0.1', cambio: false }) };
  if (req === './zk/lectura-verificada') {
    fmt = m['fmt'] as typeof fmt;
    return { ...m, conectar: async () => sesion(), cerrar: async () => undefined, leerVerificado: leer };
  }
  if (req === './zk/eventos') return { ...m, escucharAvisosDelReloj: () => () => undefined };
  return m;
};
delete require.cache[RUTA];
const { RelojJob } = require(RUTA);
delete require.cache[RUTA];
Modulo.prototype.require = cargaOriginal;
const { configDelEntorno } = require(path.join(AGENTE, 'config.js'));

const checar = (codigo: string, cuando: Date) => memoria.push({ deviceUserId: codigo, recordTime: cuando });

describe('[RH.31.11] HR_AGENT_PISO_DIAS — leer el entorno', () => {
  const base = { HR_AGENT_API_URL: 'http://x', HR_INGEST_KEY: 'k' };
  it('7 días si no se dice; el número que se diga; «0» lo apaga', () => {
    expect(configDelEntorno(base).intervalos.pisoDias).toBe(7);
    expect(configDelEntorno({ ...base, HR_AGENT_PISO_DIAS: '14' }).intervalos.pisoDias).toBe(14);
    expect(configDelEntorno({ ...base, HR_AGENT_PISO_DIAS: '0' }).intervalos.pisoDias).toBe(0);
  });
  it('⛔ lo mal escrito no lo apaga: vuelve a 7', () => {
    expect(configDelEntorno({ ...base, HR_AGENT_PISO_DIAS: 'siete' }).intervalos.pisoDias).toBe(7);
    expect(configDelEntorno({ ...base, HR_AGENT_PISO_DIAS: '-3' }).intervalos.pisoDias).toBe(7);
  });
});

describe('[RH.31.11] cada lectura completa repone sola lo que falte de los últimos 7 días', () => {
  let job: InstanceType<typeof RelojJob>;
  let cola: Map<string, string>;
  let marca: string | null;
  let encoladas: number[];

  const crear = (pisoDias?: number) => {
    job = new RelojJob({ serie: 'PH1', ip: '10.0.0.1', puerto: 4370, alias: 'PH' }, {
      cola: {
        encolar: (_s: string, filas: Array<{ codigo: string; fechaHora: string }>) => {
          let n = 0;   // como la cola real: UNIQUE (serie, codigo, fecha_hora)
          for (const f of filas) { const k = `${f.codigo}|${f.fechaHora}`; if (!cola.has(k)) { cola.set(k, f.fechaHora); n++; } }
          encoladas.push(n);
          return n;
        },
        marca: () => (marca ? { ultima_fecha_hora: marca } : null),
        pendientes: () => [], confirmar: () => undefined, subirMarca: () => undefined,
      },
      enviador: {
        enviarLote: async () => ({ ok: true }), callado: () => 0, latido: async () => undefined,
        siguienteEspera: () => 1e9, reiniciarEspera: () => undefined,
      },
      intervalos: { corregirHora: false, releerDesde: {}, ...(pisoDias === undefined ? {} : { pisoDias }) }, log: () => undefined,
    });
    job.corriendo = true;
    job.horaNoAntesDe = Infinity;
    job.listaNoAntesDe = Infinity;
    job.atenderComandos = async () => undefined;
    job.soltarSocket = async () => undefined;
    job.leerListaUsuarios = async () => [];
  };
  const entre = (desde: string, hasta: string) =>
    [...cola.values()].filter((f) => f >= desde && f < hasta).length;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date('2026-12-22T17:30:00'));
    memoria = []; cola = new Map(); encoladas = []; leer.mockClear();
    // En la memoria del reloj: 10 checadas por día del 10 al 22-dic, a las 08:00, 09:00 … 17:00.
    for (let d = 10; d <= 22; d++) for (let h = 0; h < 10; h++) checar(String(100 + h), new Date(2026, 11, d, 8 + h));
    marca = fmt(new Date('2026-12-21T15:48:00')).fechaHora;   // la que dejó lo avisado al volver
  });
  afterEach(() => { clearInterval(job.timers.keepalive); vi.useRealTimers(); });

  it('⭐ el caso de PH, tras un reinicio que olvidó la caída: llega del 16 al 22 sin pedir nada', async () => {
    crear(7);
    expect(job.releerDesde ?? null).toBeNull();                          // nadie pidió nada: es la lectura de cada hora
    await job.reconectar('arranque');
    await job.backfill('programado');
    expect(entre('2026-12-16', '2026-12-20')).toBe(40);          // el hueco: 16, 17, 18 y 19 completos
    expect(entre('2026-12-20', '2026-12-23')).toBe(30);
    expect(entre('2026-12-15 17:30', '2026-12-16')).toBe(0);     // el piso es «hace 7 días» exactos: 15-dic 17:30
  });

  it('⛔ NEGATIVA — con el piso apagado (0), el hueco del 16 al 19 se queda fuera', async () => {
    crear(0);
    await job.reconectar('arranque');
    await job.backfill('programado');
    expect(entre('2026-12-16', '2026-12-20')).toBe(0);
    expect(entre('2026-12-20', '2026-12-23')).toBe(30);          // sólo la ventana de 36 h desde la marca
  });

  it('la vuelta siguiente no repite nada: lo ya encolado no se vuelve a encolar', async () => {
    crear(7);
    await job.reconectar('arranque');
    await job.backfill('programado');
    await job.backfill('programado');
    expect(encoladas[0]).toBe(70);                               // del 16 al 22-dic: 7 días × 10 (el 15 cae antes de las 17:30)
    expect(encoladas[1]).toBe(0);
  });

  it('⛔ lo de MÁS de 7 días no lo repone el piso (para eso está el aviso a RH)', async () => {
    crear(7);
    await job.reconectar('arranque');
    await job.backfill('programado');
    expect(entre('2026-12-10', '2026-12-15')).toBe(0);
  });

  it('sin el dato en la configuración, el lector se comporta como antes (piso apagado)', async () => {
    crear();
    await job.reconectar('arranque');
    await job.backfill('programado');
    expect(entre('2026-12-16', '2026-12-20')).toBe(0);
  });
});
