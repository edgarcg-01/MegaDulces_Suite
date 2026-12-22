/**
 * `[RH.31.10]` Una relectura más larga, pedida por el entorno (HR_AGENT_RELEER_DESDE), para recuperar lo que una caída
 * larga dejó fuera de la ventana de 36 h.
 *
 * El caso (medido en prod el 22-dic-2026): el cable de PH falló del 15 al 21-dic. Al volver, la marca de agua ya iba en
 * el 21-dic 15:48 (lo avisado en vivo la sube), así que la lectura completa sólo mandaba desde el 20-dic 03:48 y lo del
 * 15 al 19 —que el reloj sí tiene en su memoria— no llegaba nunca. Y al desplegar, el reinicio olvida la caída.
 *
 * Corre el código REAL del lector (`reloj.js`, `config.js`); sólo el reloj, la red y la cola son dobles.
 * ⛔ Prueba negativa: sin el pedido, el mismo escenario deja fuera lo del 15 al 19 (segundo caso).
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

const Modulo = require('module') as { _load: (req: string, ...r: unknown[]) => unknown };
const cargaOriginal = Modulo._load;
const RUTA = path.join(AGENTE, 'reloj.js');
Modulo._load = function (req: string, ...r: unknown[]) {
  if (req === 'node-zklib' || req.startsWith('node-zklib/')) return function ZKVacio() { /* sin reloj */ };
  const m = cargaOriginal.call(this, req, ...r) as Record<string, unknown>;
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
Modulo._load = cargaOriginal;
const { releerDesdeDelEntorno, configDelEntorno } = require(path.join(AGENTE, 'config.js'));

const H = 60 * 60_000;
const checar = (codigo: string, cuando: Date) => memoria.push({ deviceUserId: codigo, recordTime: cuando });

describe('[RH.31.10] HR_AGENT_RELEER_DESDE — leer el entorno', () => {
  it('reloj=AAAA-MM-DD, separados por coma, con el formato de la marca de agua', () => {
    expect(releerDesdeDelEntorno(' 192.168.10.2 = 2026-12-14 ,ABC123=2026-12-01')).toEqual({
      '192.168.10.2': '2026-12-14 00:00:00', ABC123: '2026-12-01 00:00:00',
    });
  });

  it('⛔ lo mal escrito se ignora renglón por renglón (no tumba al lector)', () => {
    expect(releerDesdeDelEntorno('PH=2026-02-30,PH2=14-12-2026,=2026-12-14,PH3,PH4=2026-12-14')).toEqual({
      PH4: '2026-12-14 00:00:00',
    });
    expect(releerDesdeDelEntorno(undefined)).toEqual({});
    expect(releerDesdeDelEntorno('')).toEqual({});
  });

  it('llega a los intervalos que reciben los relojes', () => {
    const c = configDelEntorno({ HR_AGENT_API_URL: 'http://x', HR_INGEST_KEY: 'k', HR_AGENT_RELEER_DESDE: 'PH=2026-12-14' });
    expect(c.intervalos.releerDesde).toEqual({ PH: '2026-12-14 00:00:00' });
    expect(configDelEntorno({ HR_AGENT_API_URL: 'http://x', HR_INGEST_KEY: 'k' }).intervalos.releerDesde).toEqual({});
  });
});

describe('[RH.31.10] la primera lectura completa manda desde la fecha pedida', () => {
  let job: InstanceType<typeof RelojJob>;
  let cola: Map<string, string>;
  let marca: string | null;

  const crear = (releerDesde: Record<string, string> = {}) => {
    job = new RelojJob({ serie: 'PH1', ip: '10.0.0.1', puerto: 4370, alias: 'PH' }, {
      cola: {
        encolar: (_s: string, filas: Array<{ codigo: string; fechaHora: string }>) => {
          let n = 0;
          for (const f of filas) { const k = `${f.codigo}|${f.fechaHora}`; if (!cola.has(k)) { cola.set(k, f.fechaHora); n++; } }
          return n;
        },
        marca: () => (marca ? { ultima_fecha_hora: marca } : null),
        pendientes: () => [], confirmar: () => undefined, subirMarca: () => undefined,
      },
      enviador: {
        enviarLote: async () => ({ ok: true }), callado: () => 0, latido: async () => undefined,
        siguienteEspera: () => 1e9, reiniciarEspera: () => undefined,
      },
      intervalos: { corregirHora: false, releerDesde }, log: () => undefined,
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
    memoria = []; cola = new Map(); leer.mockClear();
    // En la memoria del reloj: 10 checadas por día del 15 al 22-dic, a las 08:00, 09:00 … 17:00.
    for (let d = 15; d <= 22; d++) for (let h = 0; h < 10; h++) checar(String(100 + h), new Date(2026, 11, d, 8 + h));
    marca = fmt(new Date('2026-12-21T15:48:00')).fechaHora;   // la que dejó lo avisado al volver
  });
  afterEach(() => { clearInterval(job.timers.keepalive); vi.useRealTimers(); });

  it('⭐ el caso de PH: con «10.0.0.1=2026-12-14» llega todo lo del 15 al 19-dic', async () => {
    crear(releerDesdeDelEntorno('10.0.0.1=2026-12-14'));
    expect(job.releerDesde).toBe('2026-12-14 00:00:00');
    await job.reconectar('arranque');
    await job.backfill('lectura inicial');
    expect(leer).toHaveBeenCalledTimes(1);
    expect(entre('2026-12-15', '2026-12-20')).toBe(50);
    expect(entre('2026-12-15', '2026-12-23')).toBe(80);
    expect(job.releerDesde).toBeNull();                         // ya está en la cola: no se repite en la siguiente vuelta
  });

  it('⛔ NEGATIVA — sin el pedido, lo del 15 al 19 se queda fuera (la ventana de 36 h desde la marca)', async () => {
    crear();
    expect(job.releerDesde).toBeNull();
    await job.reconectar('arranque');
    await job.backfill('lectura inicial');
    expect(entre('2026-12-15', '2026-12-20')).toBe(0);
    expect(entre('2026-12-20', '2026-12-23')).toBe(30);         // desde el 20-dic 03:48: 20, 21 y 22 completos
  });

  it('se reconoce por serie o por alias, y el pedido de OTRO reloj no lo toca', async () => {
    crear({ PH1: '2026-12-10 00:00:00' });
    expect(job.releerDesde).toBe('2026-12-10 00:00:00');
    crear({ PH: '2026-12-11 00:00:00' });
    expect(job.releerDesde).toBe('2026-12-11 00:00:00');
    crear({ '192.168.50.12': '2026-12-14 00:00:00', OTRO: '2026-12-14 00:00:00' });
    expect(job.releerDesde).toBeNull();
  });

  it('si la lectura falla (cable), el pedido se conserva para el siguiente intento', async () => {
    crear(releerDesdeDelEntorno('PH=2026-12-14'));
    await job.reconectar('arranque');
    leer.mockRejectedValueOnce(new Error('se cortó la conexión'));
    await job.backfill('lectura inicial');
    expect(job.releerDesde).toBe('2026-12-14 00:00:00');
    expect(cola.size).toBe(0);
    await job.backfill('reintento');
    expect(entre('2026-12-15', '2026-12-20')).toBe(50);
    expect(job.releerDesde).toBeNull();
  });
});
