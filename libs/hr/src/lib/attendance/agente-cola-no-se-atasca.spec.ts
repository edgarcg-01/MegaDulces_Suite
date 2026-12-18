/**
 * `[RH.31.3]` Un renglón que la API rechaza siempre no frena la cola del lector, y una cola atorada no sale en verde.
 *
 * Corre el código REAL de `cola.js` (sobre SQLite de verdad: el `node:sqlite` de Node, con la forma de `better-sqlite3`,
 * que sólo está en la imagen del lector) y de `reloj.js` (`vaciarCola`, `aislarRechazo`, `problemaDeCola`). La API es un
 * doble. ⛔ Prueba negativa hecha a mano: sin la llamada a `aislarRechazo` el primer caso del lector sale rojo (0 enviadas
 * después del renglón malo).
 */
import path from 'path';
import { DatabaseSync } from 'node:sqlite';

const AGENTE = path.resolve(__dirname, '../../../../../database/importers/checadores/agente');
const { ErrorEnvio } = require(path.join(AGENTE, 'enviar.js'));

/** `better-sqlite3` sobre `node:sqlite`: lo que usa `cola.js` y nada más. */
class SqliteComoBetter {
  private d: DatabaseSync;
  constructor(ruta: string) { this.d = new DatabaseSync(ruta); }
  pragma(s: string) { this.d.exec(`PRAGMA ${s}`); }
  exec(s: string) { this.d.exec(s); }
  prepare(sql: string) {
    const st = this.d.prepare(sql);
    return {
      run: (...a: never[]) => ({ changes: Number(st.run(...a).changes) }),
      get: (...a: never[]) => st.get(...a),
      all: (...a: never[]) => st.all(...a),
    };
  }
  transaction<T extends unknown[], R>(fn: (...a: T) => R) {
    return (...a: T): R => {
      this.d.exec('BEGIN');
      try { const r = fn(...a); this.d.exec('COMMIT'); return r; } catch (e) { this.d.exec('ROLLBACK'); throw e; }
    };
  }
  close() { this.d.close(); }
}

const Modulo = require('module') as { _load: (req: string, ...r: unknown[]) => unknown };
const cargaOriginal = Modulo._load;
const RUTAS = ['cola.js', 'reloj.js'].map((f) => path.join(AGENTE, f));
Modulo._load = function (req: string, ...r: unknown[]) {
  if (req === 'better-sqlite3') return SqliteComoBetter;
  if (req === 'node-zklib' || req.startsWith('node-zklib/')) return function ZKVacio() { /* sin reloj */ };
  return cargaOriginal.call(this, req, ...r);
};
RUTAS.forEach((r) => delete require.cache[r]);
const { Cola } = require(RUTAS[0]);
const { RelojJob, RECHAZOS_PARA_AISLAR } = require(RUTAS[1]);
RUTAS.forEach((r) => delete require.cache[r]);
Modulo._load = cargaOriginal;

const checadas = (n: number, malo?: number) => Array.from({ length: n }, (_, i) => ({
  codigo: i === malo ? 'X' : String(100 + i), fechaHora: `2026-12-15T16:${String(i).padStart(2, '0')}:00`, tipo: 0,
}));

describe('[RH.31.3] la cola — apartar sin borrar', () => {
  it('lo apartado deja de salir, no se borra, y el resumen lo cuenta', () => {
    const cola = new Cola(':memory:');
    cola.encolar('S1', checadas(5));
    const [a, ...resto] = cola.pendientes('S1', 10);
    cola.apartar([a.id], 'la API contestó 500');
    expect(cola.pendientes('S1', 10).map((f: { id: number }) => f.id)).toEqual(resto.map((f) => f.id));
    expect(cola.resumen('S1')).toMatchObject({ esperan: 4, apartadas: 1 });
    expect(cola.estado().total).toBe(5);                                  // sigue en la cola
    cola.confirmar(resto.map((f) => f.id));
    expect(cola.seriesPendientes()).toEqual([]);                          // lo apartado no cuenta como pendiente
  });

  it('una cola.db de antes (sin las columnas nuevas) se abre, las agrega y conserva lo que esperaba', () => {
    const ruta = path.join(require('os').tmpdir(), `cola-rh31-${process.pid}-${Date.now()}.db`);
    const vieja = new DatabaseSync(ruta);
    vieja.exec(`CREATE TABLE pendientes (id INTEGER PRIMARY KEY AUTOINCREMENT, serie TEXT NOT NULL, codigo TEXT NOT NULL,
      fecha_hora TEXT NOT NULL, tipo INTEGER, origen TEXT NOT NULL DEFAULT 'stream', creado_en TEXT NOT NULL, enviado_en TEXT,
      UNIQUE (serie, codigo, fecha_hora));
      INSERT INTO pendientes (serie, codigo, fecha_hora, creado_en) VALUES ('S1','7','2026-12-15T10:00:00','2026-12-15T10:00:01Z');`);
    vieja.close();
    const cola = new Cola(ruta);
    expect(cola.pendientes('S1', 10)).toHaveLength(1);
    cola.cerrar();
    require('fs').rmSync(ruta, { force: true });
  });
});

describe('[RH.31.3] el lector — un renglón malo no frena a los demás', () => {
  let cola: InstanceType<typeof Cola>;
  let enviadas: string[];
  let latidos: Array<{ error?: string }>;
  let apiSana: boolean;
  let fallo: () => Error;
  let job: InstanceType<typeof RelojJob>;

  beforeEach(() => {
    cola = new Cola(':memory:');
    enviadas = []; latidos = []; apiSana = true;
    fallo = () => new ErrorEnvio('la API contestó 500: dato inválido', { status: 500 });
    job = new RelojJob({ serie: 'S1', ip: '10.0.0.1', puerto: 4370, alias: 'PH' }, {
      cola,
      enviador: {
        enviarLote: async (l: { checadas: Array<{ codigo: string }> }) => {
          if (l.checadas.some((c) => c.codigo === 'X')) throw fallo();
          enviadas.push(...l.checadas.map((c) => c.codigo));
          return { ok: true };
        },
        apiResponde: async () => apiSana,
        latido: async (_s: string, x: { error?: string }) => { latidos.push(x); },
        siguienteEspera: () => 1e9, reiniciarEspera: () => undefined, callado: () => 0,
      },
      intervalos: {}, log: () => undefined,
    });
  });
  afterEach(() => { clearTimeout(job.timers.envio); cola.cerrar(); });

  /** Lo que hace el temporizador de reintento, sin esperar. */
  const intentar = async (veces: number) => { for (let i = 0; i < veces; i++) { clearTimeout(job.timers.envio); job.timers.envio = null; await job.vaciarCola(); } };

  it('⭐ con la API sana, tras 3 rechazos aparta SÓLO el renglón malo y manda todo lo demás', async () => {
    cola.encolar('S1', checadas(40, 23));
    await intentar(RECHAZOS_PARA_AISLAR);
    expect(enviadas).toHaveLength(39);
    expect(enviadas).not.toContain('X');
    expect(cola.resumen('S1')).toMatchObject({ esperan: 0, apartadas: 1 });
    expect(latidos.at(-1)?.error).toMatch(/1 checada\(s\) apartadas/);
    expect(job.tamLote).toBeNull();                                        // vuelve al tamaño normal
  });

  it('⛔ NEGATIVA — con 2 rechazos todavía no aparta nada', async () => {
    cola.encolar('S1', checadas(10, 0));
    await intentar(RECHAZOS_PARA_AISLAR - 1);
    expect(cola.resumen('S1').apartadas).toBe(0);
  });

  it('⛔ NEGATIVA — si la API está caída no es un dato malo: no aparta nada', async () => {
    apiSana = false;
    cola.encolar('S1', checadas(10, 3));
    await intentar(10);
    expect(cola.resumen('S1')).toMatchObject({ esperan: 10, apartadas: 0 });
  });

  it('⛔ NEGATIVA — un corte de red (sin respuesta) ni la llave rechazada apartan nada', async () => {
    cola.encolar('S1', checadas(10, 3));
    fallo = () => new Error('fetch failed');
    await intentar(5);
    fallo = () => new ErrorEnvio('token rechazado', { status: 401, reintentable: true });
    await intentar(5);
    expect(cola.resumen('S1').apartadas).toBe(0);
  });

  it('⭐ el latido del vigía dice que la cola está atorada (no sale limpio, que lo pinta en verde)', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-15T16:00:00Z'));
    cola.encolar('S1', checadas(3));
    expect(job.problemaDeCola()).toBeNull();                               // recién encolado: va en camino
    vi.setSystemTime(new Date('2026-12-15T16:16:00Z'));
    expect(job.problemaDeCola()).toMatch(/3 checada\(s\) esperan envío desde hace 16 min/);
    vi.useRealTimers();
  });
});
