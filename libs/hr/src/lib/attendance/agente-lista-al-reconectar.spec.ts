/**
 * `[RH.30.2]` Quien se registra en el checador con la conexión caída, o recibe su nombre después, llega a la Suite sin
 * tener que checar.
 *
 * Corre el código REAL del lector (`reloj.js`), incluida `reconectar`; sólo el reloj, la red y la cola son simulados.
 */
import path from 'path';

const AGENTE = path.resolve(__dirname, '../../../../../database/importers/checadores/agente');
const { ErrorEnvio } = require(path.join(AGENTE, 'enviar.js'));

type Usuario = { userId: string; name: string };
const equipo = { logCounts: 500, userCounts: 0 };
const sesion = () => ({ getInfo: async () => ({ ...equipo }), zklibTcp: {} });

// `node-zklib` sólo está en la imagen del lector; lo que abre conexiones se cambia por dobles. Se restaura enseguida.
const Modulo = require('module') as { _load: (req: string, ...r: unknown[]) => unknown };
const cargaOriginal = Modulo._load;
const RUTA = path.join(AGENTE, 'reloj.js');
Modulo._load = function (req: string, ...r: unknown[]) {
  if (req === 'node-zklib' || req.startsWith('node-zklib/')) return function ZKVacio() { /* sin reloj */ };
  const m = cargaOriginal.call(this, req, ...r) as Record<string, unknown>;
  if (req === './descubrir') return { ...m, descubrir: async () => ({ ip: '10.0.0.1', cambio: false }) };
  if (req === './zk/lectura-verificada') return { ...m, conectar: async () => sesion(), cerrar: async () => undefined };
  if (req === './zk/eventos') return { ...m, escucharAvisosDelReloj: () => () => undefined };
  return m;
};
delete require.cache[RUTA];
const { RelojJob } = require(RUTA);
delete require.cache[RUTA];
Modulo._load = cargaOriginal;

const MIN = 60_000;

describe('[RH.30.2] la lista de usuarios al reconectar y cada 10 min', () => {
  let job: InstanceType<typeof RelojJob>;
  let usuarios: Usuario[];
  let lotes: Array<{ usuarios: Array<{ codigo: string; nombre: string }>; checadas: unknown[]; completa: boolean }>;
  let falla: unknown;
  let leer: ReturnType<typeof vi.fn>;

  const registrar = (userId: string, name: string) => { usuarios.push({ userId, name }); equipo.userCounts = usuarios.length; };
  const pasan = (min: number) => vi.setSystemTime(Date.now() + min * MIN);
  const ultimos = () => lotes[lotes.length - 1].usuarios;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date('2026-12-16T08:00:00'));
    usuarios = []; lotes = []; falla = null;
    registrar('108', 'PRUEBA A');
    job = new RelojJob({ serie: 'S1', ip: '10.0.0.1', puerto: 4370, alias: 'Prueba' }, {
      cola: { encolar: () => 0 },
      enviador: {
        enviarLote: async (l: never) => { if (falla) throw falla; lotes.push(l); return { ok: true }; },
        callado: () => 0, latido: async () => undefined, siguienteEspera: () => 1e6,
      },
      intervalos: { corregirHora: false }, log: () => undefined,
    });
    job.corriendo = true;
    job.horaNoAntesDe = Infinity;
    job.atenderComandos = async () => undefined;
    leer = vi.fn(async () => usuarios.map((u) => ({ ...u })));
    job.leerListaUsuarios = leer;
    await job.reconectar('arranque');
    await job.vigilar();
  });
  afterEach(() => { clearInterval(job.timers.keepalive); vi.useRealTimers(); });

  it('al arrancar manda la lista una vez, sin checadas ni marca de lectura completa', async () => {
    await job.vigilar();
    expect(lotes).toHaveLength(1);
    expect(lotes[0]).toMatchObject({ usuarios: [{ codigo: '108', nombre: 'PRUEBA A' }], checadas: [], completa: false });
  });

  it('⭐ se registra con la conexión CAÍDA: llega al reconectar, sin checar', async () => {
    registrar('109', 'PRUEBA B');
    await job.reconectar('sesión perdida');
    await job.vigilar();
    expect(lotes).toHaveLength(2);
    expect(ultimos()).toContainEqual({ codigo: '109', nombre: 'PRUEBA B' });
  });

  it('⭐ le ponen el nombre después (mismo conteo): llega en la revisión de los 10 min, no antes', async () => {
    registrar('109', '');
    await job.vigilar();
    expect(ultimos()).toContainEqual({ codigo: '109', nombre: 'Empleado 109' });
    usuarios[1].name = 'PRUEBA B';
    pasan(9);
    await job.vigilar();
    expect(lotes).toHaveLength(2);
    pasan(1);
    await job.vigilar();
    expect(lotes).toHaveLength(3);
    expect(ultimos()).toContainEqual({ codigo: '109', nombre: 'PRUEBA B' });
  });

  it('⛔ si nada cambió no manda nada, aunque reconecte, pase una hora o el reloj dé otro orden', async () => {
    registrar('109', 'PRUEBA B');
    await job.vigilar();
    const antes = lotes.length;
    usuarios.reverse();
    for (let i = 0; i < 6; i++) { pasan(10); await job.reconectar('sesión perdida'); await job.vigilar(); }
    expect(leer.mock.calls.length).toBeGreaterThan(antes);
    expect(lotes).toHaveLength(antes);
  });

  it('la Suite no contesta: no se da por mandada y se reintenta a los 5 min', async () => {
    registrar('109', 'PRUEBA B');
    falla = new ErrorEnvio('la API contestó 503', { status: 503 });
    await job.reconectar('sesión perdida');
    await job.vigilar();
    falla = null;
    await job.vigilar();
    expect(lotes).toHaveLength(1);
    pasan(5);
    await job.vigilar();
    expect(ultimos()).toContainEqual({ codigo: '109', nombre: 'PRUEBA B' });
  });

  it('un 409 (reloj sin dar de alta) no se repite en cada revisión', async () => {
    registrar('109', 'PRUEBA B');
    const enviar = vi.fn(async () => { throw new ErrorEnvio('serie sin registrar', { status: 409, reintentable: false }); });
    job.enviador.enviarLote = enviar;
    await job.vigilar();
    for (let i = 0; i < 3; i++) { pasan(10); await job.vigilar(); }
    expect(enviar).toHaveBeenCalledTimes(1);
  });

  it('⛔ un reloj que no contesta la lista no pierde la sesión cada 5 min: en 4 h se intenta 7 veces, y se recupera solo', async () => {
    leer.mockClear();
    leer.mockRejectedValue(new Error('no contestó'));
    registrar('109', 'PRUEBA B');
    for (let m = 0; m < 240; m++) { await job.vigilar(); pasan(1); }
    expect(leer).toHaveBeenCalledTimes(7);          // minutos 0, 5, 15, 35, 75, 135 y 195 (cada 5 min serían 48)
    expect(job.ocupado).toBe(false);
    leer.mockImplementation(async () => usuarios);
    pasan(60);
    await job.vigilar();
    expect(ultimos()).toContainEqual({ codigo: '109', nombre: 'PRUEBA B' });
  });
});
