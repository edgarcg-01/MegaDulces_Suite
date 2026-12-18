/**
 * `[RH.31.1]` Lo que se checa con la sesión caída se relee de la memoria del reloj al volver.
 *
 * El caso (medido en prod el 17-dic-2026): el reloj de PH perdió la conexión el 15-dic a las 16:29 y volvió el 16 a las
 * 07:27. Al reconectar, el lector daba por «visto» lo que el reloj tenía en ese momento, y como el reloj AVISA cada
 * checada, la relectura horaria se saltaba: la tarde del 15 nunca llegó (48 checadas contra 110–150 de un día normal).
 *
 * Corre el código REAL del lector (`reloj.js`: `reconectar`, `vigilar`, `backfill`); sólo el reloj, la red y la cola son
 * dobles. ⛔ Prueba negativa hecha a mano: con la línea vieja (`this.conteoVisto = this.infoReloj.logCounts` en cada
 * reconexión) el primer caso sale rojo con 0 checadas de la caída en la cola.
 */
import path from 'path';

const AGENTE = path.resolve(__dirname, '../../../../../database/importers/checadores/agente');

type Log = { deviceUserId: string; recordTime: Date };
let memoria: Log[] = [];                       // lo que el reloj tiene guardado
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

const MIN = 60_000;
const H = 60 * MIN;
const checar = (codigo: string, cuando: Date) => memoria.push({ deviceUserId: codigo, recordTime: cuando });
const enMemoriaEntre = (desde: Date, n: number, cada = MIN) =>
  Array.from({ length: n }, (_, i) => checar(String(100 + i), new Date(desde.getTime() + i * cada)));

describe('[RH.31.1] lo checado con la sesión caída no se pierde', () => {
  let job: InstanceType<typeof RelojJob>;
  let cola: Map<string, string>;               // clave → fechaHora de lo encolado
  let marca: string | null;

  const crear = (intervalos: Record<string, unknown> = {}) => {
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
      intervalos: { corregirHora: false, ...intervalos }, log: () => undefined,
    });
    job.corriendo = true;
    job.horaNoAntesDe = Infinity;
    job.listaNoAntesDe = Infinity;
    job.atenderComandos = async () => undefined;
    job.soltarSocket = async () => undefined;
    job.leerListaUsuarios = async () => [];
  };
  const deLaCaida = (desde: Date, hasta: Date) =>
    [...cola.values()].filter((f) => f >= fmt(desde).fechaHora && f < fmt(hasta).fechaHora).length;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date('2026-12-15T16:29:53'));
    memoria = []; cola = new Map(); leer.mockClear();
    enMemoriaEntre(new Date('2026-12-15T07:28:00'), 48, 10 * MIN);   // lo que sí llegó en vivo
    marca = fmt(new Date('2026-12-15T16:29:53')).fechaHora;
    crear();
  });
  afterEach(() => { clearInterval(job.timers.keepalive); vi.useRealTimers(); });

  it('⭐ el caso de PH: lo checado de 16:30 a 23:59 con la sesión caída llega al volver', async () => {
    await job.reconectar('arranque');
    const caida = new Date('2026-12-15T16:30:00');
    enMemoriaEntre(caida, 30, 15 * MIN);                       // la tarde que se perdía
    vi.setSystemTime(new Date('2026-12-16T07:27:00'));
    await job.reconectar('sesión perdida');
    await job.vigilar();                                       // sin vuelta de gracia: eso nunca se avisó
    expect(leer).toHaveBeenCalledTimes(1);
    expect(deLaCaida(caida, new Date('2026-12-16T00:00:00'))).toBe(30);
  });

  it('⭐ una caída de más de 36 h también: se relee desde la marca que había AL CAER, no la de ahora', async () => {
    await job.reconectar('arranque');
    const caida = new Date('2026-12-15T16:30:00');
    enMemoriaEntre(caida, 10, H);                              // 16:30 del 15 a 01:30 del 16
    vi.setSystemTime(new Date('2026-12-17T10:00:00'));         // 41 h después
    await job.reconectar('sesión perdida');
    marca = fmt(new Date('2026-12-17T10:00:00')).fechaHora;    // lo avisado tras volver ya subió la marca
    await job.vigilar();
    expect(deLaCaida(caida, new Date('2026-12-16T02:00:00'))).toBe(10);
  });

  it('⛔ NEGATIVA — sin checadas durante la caída, reconectar no relee la memoria', async () => {
    await job.reconectar('arranque');
    await job.reconectar('sesión perdida');
    await job.vigilar();
    await job.vigilar();
    expect(leer).not.toHaveBeenCalled();
  });

  it('⛔ NEGATIVA — si le vaciaron la memoria (cuenta menos), cuenta desde ahí y no relee', async () => {
    await job.reconectar('arranque');
    memoria = memoria.slice(0, 5);
    await job.reconectar('sesión perdida');
    expect(job.conteoVisto).toBe(5);
    await job.vigilar();
    await job.vigilar();
    expect(leer).not.toHaveBeenCalled();
  });

  it('recién releído, espera 2 min antes de volver a leer; mientras, nada se da por visto', async () => {
    await job.reconectar('arranque');
    enMemoriaEntre(new Date('2026-12-15T16:30:00'), 3);
    await job.reconectar('sesión perdida');
    await job.vigilar();                                       // 1ª relectura (y reconecta al terminar)
    expect(leer).toHaveBeenCalledTimes(1);
    checar('999', new Date('2026-12-15T16:40:00'));            // checó mientras se releía: el reloj no lo avisó
    await job.reconectar('sesión perdida');
    await job.vigilar();
    expect(leer).toHaveBeenCalledTimes(1);                     // dentro de la pausa
    vi.setSystemTime(Date.now() + 2 * MIN);
    await job.vigilar();
    expect(leer).toHaveBeenCalledTimes(2);
    expect([...cola.keys()].some((k) => k.startsWith('999|'))).toBe(true);
  });

  it('un reloj que NO avisa también recupera la caída (lee en cuanto ve el conteo subir)', async () => {
    crear({ avisos: false });
    await job.reconectar('arranque');
    const caida = new Date('2026-12-15T16:30:00');
    enMemoriaEntre(caida, 4);
    await job.reconectar('sesión perdida');
    await job.vigilar();
    expect(deLaCaida(caida, new Date('2026-12-15T17:00:00'))).toBe(4);
  });
});
