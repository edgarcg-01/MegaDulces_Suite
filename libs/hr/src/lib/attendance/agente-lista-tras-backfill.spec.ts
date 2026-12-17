/**
 * `[RH.30.8]` El backfill ya manda la lista de usuarios que acaba de leer: la reconexión que le sigue no la vuelve a leer
 * (era otro minuto con el reloj ocupado, en cada cambio de turno). A los 10 min, la revisión de siempre.
 *
 * Corre el código REAL del lector (`reloj.js`), incluidos `backfill` y `reconectar`; sólo el reloj, la red y la cola son simulados.
 */
import path from 'path';

const AGENTE = path.resolve(__dirname, '../../../../../database/importers/checadores/agente');
const { ErrorEnvio } = require(path.join(AGENTE, 'enviar.js'));

type Usuario = { userId: string; name: string };
const equipo = { logCounts: 500, userCounts: 0 };
let usuarios: Usuario[] = [];   // lo que el reloj tiene registrado (lo lee el doble de la lectura verificada)
const sesion = () => ({ getInfo: async () => ({ ...equipo }), zklibTcp: {} });

// `node-zklib` sólo está en la imagen del lector; lo que abre conexiones se cambia por dobles. Se restaura enseguida.
const Modulo = require('module') as { _load: (req: string, ...r: unknown[]) => unknown };
const cargaOriginal = Modulo._load;
const RUTA = path.join(AGENTE, 'reloj.js');
Modulo._load = function (req: string, ...r: unknown[]) {
  if (req === 'node-zklib' || req.startsWith('node-zklib/')) return function ZKVacio() { /* sin reloj */ };
  const m = cargaOriginal.call(this, req, ...r) as Record<string, unknown>;
  if (req === './descubrir') return { ...m, descubrir: async () => ({ ip: '10.0.0.1', cambio: false }) };
  if (req === './zk/lectura-verificada') return {
    ...m, conectar: async () => sesion(), cerrar: async () => undefined,
    leerVerificado: async () => ({ serie: null, info: { ...equipo }, horaReloj: null, logs: [], users: usuarios.map((u) => ({ ...u })) }),
  };
  if (req === './zk/eventos') return { ...m, escucharAvisosDelReloj: () => () => undefined };
  return m;
};
delete require.cache[RUTA];
const { RelojJob } = require(RUTA);
delete require.cache[RUTA];
Modulo._load = cargaOriginal;

const MIN = 60_000;

describe('[RH.30.8] la lista tras el backfill', () => {
  let job: InstanceType<typeof RelojJob>;
  let lotes: Array<{ usuarios: Array<{ codigo: string; nombre: string }> }>;
  let leer: ReturnType<typeof vi.fn>;
  const registrar = (userId: string, name: string) => { usuarios.push({ userId, name }); equipo.userCounts = usuarios.length; };

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date('2026-12-16T08:00:00'));
    usuarios = []; lotes = [];
    registrar('108', 'PRUEBA A');
    job = new RelojJob({ serie: 'S1', ip: '10.0.0.1', puerto: 4370, alias: 'Prueba' }, {
      cola: { encolar: () => 0, marca: () => null, pendientes: () => [] },
      enviador: {
        enviarLote: async (l: never) => { lotes.push(l); return { ok: true }; },
        callado: () => 0, latido: async () => undefined, siguienteEspera: () => 1e6,
      },
      intervalos: { corregirHora: false }, log: () => undefined,
    });
    job.corriendo = true;
    job.horaNoAntesDe = Infinity;
    job.atenderComandos = async () => undefined;
    job.soltarSocket = async () => undefined;
    leer = vi.fn(async () => usuarios.map((u) => ({ ...u })));
    job.leerListaUsuarios = leer;
  });
  afterEach(() => { clearInterval(job.timers.keepalive); vi.useRealTimers(); });

  it('⭐ el backfill manda la lista y la reconexión que sigue no la vuelve a leer', async () => {
    registrar('109', 'PRUEBA B');
    await job.backfill('prueba');
    await job.vigilar();
    expect(lotes.some((l) => l.usuarios.some((u) => u.codigo === '109'))).toBe(true);
    expect(leer).not.toHaveBeenCalled();
  });
  it('⛔ NEGATIVA — a los 10 min sí la revisa, y una reconexión normal (sin backfill) también', async () => {
    await job.backfill('prueba');
    vi.setSystemTime(Date.now() + 10 * MIN);
    await job.vigilar();
    expect(leer).toHaveBeenCalledTimes(1);
    await job.reconectar('sesión perdida');
    await job.vigilar();
    expect(leer).toHaveBeenCalledTimes(2);
  });
});
