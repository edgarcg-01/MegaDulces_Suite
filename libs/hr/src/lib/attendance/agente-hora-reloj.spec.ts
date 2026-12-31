/**
 * `[RH.26.3]` La fecha del reloj se arregla sola.
 *
 * Caso: el reloj de Zamora Catedral perdió la fecha dos veces de noche (23→24 y 26→27 de noviembre) y siguió 48 h
 * atrás hasta el 9 de diciembre (medido en prod ese día). El lector leía su hora y sólo lo escribía en su log.
 * Ahora el vigía la revisa cada 10 min, se la corrige y la relee.
 *
 * Se prueba el código REAL del lector (`database/importers/checadores/agente`), con el reloj simulado.
 */
import path from 'path';

const RAIZ = path.resolve(__dirname, '../../../../..');
const AGENTE = path.join(RAIZ, 'database/importers/checadores/agente');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { configDelEntorno } = require(path.join(AGENTE, 'config.js'));
const ENTORNO = { HR_AGENT_API_URL: 'http://api:10000/api/hr/attendance/ingest/mt', HR_INGEST_KEY: 'k' };
const corregirHoraCon = (v?: string): boolean =>
  configDelEntorno(v === undefined ? ENTORNO : { ...ENTORNO, HR_AGENT_CORREGIR_HORA: v }).intervalos.corregirHora;
// `node-zklib` sólo está en la imagen del lector: se carga una de mentira con los dos códigos que usa la hora
// (los de node-zklib 1.3.0: CMD_GET_TIME 201, CMD_SET_TIME 202) y se restaura enseguida.
// Se sustituye `Module.prototype.require` y no `Module._load`: Bun ignora `_load` y buscaría la librería real.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const Modulo = require('module') as { prototype: { require: (req: string) => unknown } };
const cargaOriginal = Modulo.prototype.require;
const ZK_FALSO = Object.assign(function ZKVacio() { /* sin reloj */ }, { COMMANDS: { CMD_GET_TIME: 201, CMD_SET_TIME: 202 } });
Modulo.prototype.require = function (req: string) {
  return req === 'node-zklib' || req.startsWith('node-zklib/') ? ZK_FALSO : cargaOriginal.call(this, req);
};
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { RelojJob } = require(path.join(AGENTE, 'reloj.js'));
// eslint-disable-next-line @typescript-eslint/no-var-requires
const hora = require(path.join(AGENTE, 'zk/hora.js'));
Modulo.prototype.require = cargaOriginal;

const DIA = 24 * 3600 * 1000;

/** Un reloj que dice `desfaseMs` respecto del servidor y que, si `acepta`, toma la hora que se le pone. */
function armar(opts: { desfaseMs: number; acepta?: boolean; corregirHora?: boolean }) {
  let desfase = opts.desfaseMs;
  const logs: string[] = [];
  const job = new RelojJob({ serie: 'S1', ip: '10.0.0.1', puerto: 4370, alias: 'Catedral' },
    { cola: { encolar: () => 0 }, enviador: { callado: () => 0, latido: vi.fn() },
      intervalos: opts.corregirHora === undefined ? {} : { corregirHora: opts.corregirHora }, log: (m: string) => logs.push(m) });
  job.corriendo = true;
  job.zk = { getInfo: async () => ({ logCounts: 10, userCounts: 5 }) };
  job.usuariosVistos = 5;
  const leer = vi.fn(async () => new Date(Date.now() + desfase));
  const poner = vi.fn(async (_f: Date) => { if (opts.acepta !== false) desfase = 0; });
  job.leerHoraDelReloj = leer;
  job.ponerHoraDelReloj = poner;
  job.reconectar = vi.fn(async () => { job.zk = null; });
  return { job, leer, poner, logs };
}

describe('[RH.26.3] la regla: cuándo se le corrige la hora a un reloj', () => {
  const ahora = new Date(2026, 11, 9, 14, 30, 15);

  it('⭐ 48 h atrás (Zamora Catedral) → corregir; 1 min → nada; 3 min adelantado → corregir', () => {
    expect(hora.decidirAjusteHora(new Date(ahora.getTime() - 2 * DIA), ahora)).toEqual({ accion: 'corregir', desfaseSeg: -172800 });
    expect(hora.decidirAjusteHora(new Date(ahora.getTime() + 60_000), ahora)).toEqual({ accion: 'nada', desfaseSeg: 60 });
    expect(hora.decidirAjusteHora(new Date(ahora.getTime() + 180_000), ahora).accion).toBe('corregir');
  });

  it('⛔ sin la hora del reloj no se corrige a ciegas, y con la hora del SERVIDOR absurda no se toca nada', () => {
    expect(hora.decidirAjusteHora(null, ahora).accion).toBe('sin_dato');
    expect(hora.decidirAjusteHora(new Date(NaN), ahora).accion).toBe('sin_dato');
    expect(hora.decidirAjusteHora(new Date(2000, 0, 1), new Date(2000, 0, 3)).accion).toBe('servidor_no_confiable');
  });

  it('la fecha codificada del protocolo ida y vuelta (fin de mes, fin de año, año bisiesto)', () => {
    for (const f of [ahora, new Date(2026, 11, 31, 23, 59, 59), new Date(2027, 0, 1, 0, 0, 0), new Date(2028, 1, 29, 7, 4, 0)]) {
      expect(hora.decodificarHoraZk(hora.codificarHoraZk(f)).getTime()).toBe(f.getTime());
    }
    expect(() => hora.codificarHoraZk(new Date(1999, 0, 1))).toThrow(/fuera de lo que el reloj guarda/);
  });

  it('se dice en palabras: «2 días atrasado», «6 min adelantado»', () => {
    expect(hora.describirDesfase(-172800)).toBe('2 días atrasado');
    expect(hora.describirDesfase(360)).toBe('6 min adelantado');
  });

  it('⭐ poner la hora manda CMD_SET_TIME con la fecha codificada, y si el reloj no contesta «aceptado» lo dice', async () => {
    const f = new Date(2026, 11, 9, 14, 30, 15);
    const zk = { executeCmd: vi.fn(async () => { const b = Buffer.alloc(8); b.writeUInt16LE(2000, 0); return b; }) };
    await hora.ponerHoraReloj(zk, f);
    const [cmd, datos] = zk.executeCmd.mock.calls[0] as unknown as [number, Buffer];
    expect(cmd).toBe(202);
    expect(datos.readUInt32LE(0)).toBe(hora.codificarHoraZk(f));
    const rechaza = { executeCmd: vi.fn(async () => { const b = Buffer.alloc(8); b.writeUInt16LE(2001, 0); return b; }) };
    await expect(hora.ponerHoraReloj(rechaza, f)).rejects.toThrow(/no aceptó la hora \(contestó 2001\)/);
  });
});

describe('[RH.26.3] el vigía le corrige la hora al reloj', () => {
  it('⭐ un reloj 48 h atrás: se le pone la hora UNA vez, se relee y queda dicho en el log', async () => {
    const r = armar({ desfaseMs: -2 * DIA });
    await r.job.vigilar();
    expect(r.poner).toHaveBeenCalledTimes(1);
    expect(Math.abs((r.poner.mock.calls[0][0] as Date).getTime() - Date.now())).toBeLessThan(5000);   // la hora del servidor
    expect(r.leer).toHaveBeenCalledTimes(2);                                                           // antes y después
    expect(r.logs.join('\n')).toMatch(/🕒 hora corregida: el reloj iba 2 días atrasado/);
    expect(r.job.ocupado).toBe(false);                                                                 // suelta el candado
    await r.job.vigilar();                                                                             // la siguiente vuelta no la vuelve a leer
    expect(r.leer).toHaveBeenCalledTimes(2);
  });

  it('control: un reloj a tiempo (40 s) se lee y NO se toca', async () => {
    const r = armar({ desfaseMs: 40_000 });
    await r.job.vigilar();
    expect(r.leer).toHaveBeenCalledTimes(1);
    expect(r.poner).not.toHaveBeenCalled();
    expect(r.logs.join('\n')).not.toMatch(/hora/);
  });

  it('encendido por omisión; sólo «0» lo apaga', () => {
    expect(corregirHoraCon()).toBe(true);
    expect(corregirHoraCon('1')).toBe(true);
    expect(corregirHoraCon('0')).toBe(false);
  });

  it('⛔ HR_AGENT_CORREGIR_HORA=0: lo dice y no le pone la hora', async () => {
    const r = armar({ desfaseMs: -2 * DIA, corregirHora: corregirHoraCon('0') });
    await r.job.vigilar();
    expect(r.poner).not.toHaveBeenCalled();
    expect(r.logs.join('\n')).toMatch(/2 días atrasado y corregirlo está apagado/);
  });

  it('⛔ el reloj no toma la hora: no se da por corregido, se pide revisar el equipo', async () => {
    const r = armar({ desfaseMs: -2 * DIA, acepta: false });
    await r.job.vigilar();
    expect(r.logs.join('\n')).not.toMatch(/hora corregida/);
    expect(r.logs.join('\n')).toMatch(/sigue 2 días atrasado: revisar el equipo/);
  });

  it('⛔ el reloj no contesta la hora a tiempo: tira la sesión y reconecta (como el vigía), sin poner nada', async () => {
    const r = armar({ desfaseMs: 0 });
    r.leer.mockRejectedValueOnce(new Error('la hora del reloj no contestó en 15 s'));
    await r.job.vigilar();
    expect(r.poner).not.toHaveBeenCalled();
    expect(r.job.reconectar).toHaveBeenCalledWith('después de revisar la hora');
  });

  it('un error que no es de tiempo (respuesta rara) se dice y la sesión sigue', async () => {
    const r = armar({ desfaseMs: 0 });
    r.leer.mockRejectedValueOnce(new Error('respuesta de hora inesperada'));
    await r.job.vigilar();
    expect(r.job.reconectar).not.toHaveBeenCalled();
    expect(r.logs.join('\n')).toMatch(/⚠ hora del reloj: respuesta de hora inesperada/);
  });
});
