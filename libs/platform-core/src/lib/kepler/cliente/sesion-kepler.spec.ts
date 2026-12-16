/**
 * `[CC.40]` La sesión por turnos con el servidor de Kepler. Lo esperado sale de lo medido contra la 08 el
 * 2026-12-11 (no de este código): la cabecera va sólo en el primer turno, cada turno siguiente lleva sólo sus
 * comandos y se manda al recibir la respuesta del anterior. Aquí, un servidor simulado en 127.0.0.1.
 */
import { createServer, type Server } from 'node:net';
import { abrirSesionKepler, comandoReinicio, comandosXsp } from './conexion';
import { SERVICIO_CONSULTA, comandoEjecutarConsulta } from './consultas';
import { CODIGO_COMANDO, CODIGO_RESET, desenmarcar, enmarcar, leerMensaje } from './mensaje';

// Una respuesta `u32 u32 hijos end` con `resLib/ok`, codificada aquí aparte.
const cad = (s: string): number[] => {
  const out = [s.length & 255, (s.length >> 8) & 255, 0, 0];
  for (let k = 0; k < s.length; k++) out.push(s.charCodeAt(k) & 255, s.charCodeAt(k) >> 8);
  return out;
};
const respuestaOk = (n: number): Uint8Array =>
  new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, ...cad('elm'), ...cad('resLib'), ...cad(String(n)), ...cad('elm'), ...cad('ok'), ...cad('1'), ...cad('end'), ...cad('end'), ...cad('end')]);

const u32 = (b: Uint8Array, p = 0): number => b[p] | (b[p + 1] << 8) | (b[p + 2] << 16) | (b[p + 3] << 24);

/** Un servidor que guarda cada turno recibido y contesta según `contestar(turno)` (false = se calla). */
function servidor(contestar: (turno: number) => boolean): Promise<{ srv: Server; puerto: number; turnos: Uint8Array[] }> {
  const turnos: Uint8Array[] = [];
  const srv = createServer((c) => {
    let buf = Buffer.alloc(0);
    c.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      const r = desenmarcar(new Uint8Array(buf));
      if (!r) return;
      buf = Buffer.alloc(0);
      turnos.push(r.mensaje);
      if (contestar(turnos.length)) c.write(enmarcar(respuestaOk(turnos.length)));
    });
  });
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok({ srv, puerto: (srv.address() as { port: number }).port, turnos })));
}

const sesion = (puerto: number) => ({ host: '127.0.0.1', puerto, usuario: 'U', contrasena: 'P', rol: 'R' });
const llamada = (funcion: string) => comandosXsp({ libreria: 'L', funcion, argumentos: ['08'] });

describe('[CC.40] la sesión con Kepler va por turnos', () => {
  it('la cabecera va sólo en el primer turno; los siguientes llevan sólo sus comandos', async () => {
    const { srv, puerto, turnos } = await servidor(() => true);
    const ses = abrirSesionKepler(sesion(puerto), 'FE4Cobro.kpl');
    try {
      await ses.pedir(llamada('Uno'));
      await ses.pedir([comandoReinicio(), ...llamada('Dos')]);
    } finally {
      ses.cerrar();
      srv.close();
    }
    expect(turnos).toHaveLength(2);
    const primero = leerMensaje(turnos[0]);
    expect(primero.cabecera.find((h) => h.tipo === 'att' && h.nombre === 'usr')).toBeTruthy();
    expect(primero.cabecera.find((h) => h.tipo === 'att' && h.nombre === 'page')).toMatchObject({ valor: 'FE4Cobro.kpl' });
    // El segundo turno empieza directo con un comando (el rst, código 9), sin servicio ni cabecera.
    expect(u32(turnos[1])).toBe(CODIGO_RESET);
    expect(turnos[1].length).toBeLessThan(turnos[0].length);
  });

  it('el segundo turno no sale hasta que llega la respuesta del primero', async () => {
    let soltar: () => void = () => undefined;
    const espera = new Promise<void>((r) => (soltar = r));
    const turnos: Uint8Array[] = [];
    const srv = createServer((c) => {
      let buf = Buffer.alloc(0);
      c.on('data', async (d) => {
        buf = Buffer.concat([buf, d]);
        const r = desenmarcar(new Uint8Array(buf));
        if (!r) return;
        buf = Buffer.alloc(0);
        turnos.push(r.mensaje);
        if (turnos.length === 1) await espera;
        c.write(enmarcar(respuestaOk(turnos.length)));
      });
    });
    await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', () => ok()));
    const ses = abrirSesionKepler(sesion((srv.address() as { port: number }).port), 'p');
    const p1 = ses.pedir(llamada('Uno'));
    await new Promise((r) => setTimeout(r, 50));
    await expect(ses.pedir(llamada('Dos'))).rejects.toThrow(/esperando respuesta/);
    expect(turnos).toHaveLength(1);
    soltar();
    await p1;
    await ses.pedir(llamada('Dos'));
    expect(turnos).toHaveLength(2);
    expect(u32(turnos[1])).toBe(CODIGO_COMANDO);
    ses.cerrar();
    srv.close();
  });

  it('la conexión de consultas se abre con su servicio; la de las librerías, con el suyo', async () => {
    const { srv, puerto, turnos } = await servidor(() => true);
    for (const servicio of [undefined, SERVICIO_CONSULTA]) {
      const ses = abrirSesionKepler(sesion(puerto), 'p', servicio);
      await ses.pedir([comandoEjecutarConsulta()]);
      ses.cerrar();
    }
    srv.close();
    expect(turnos.map((x) => leerMensaje(x).servicio)).toEqual(['Servicio80', 'Servicio7']);
  });

  it.each([['una trama', Number.POSITIVE_INFINITY, 1], ['una trama, de 7 en 7 bytes', Number.POSITIVE_INFINITY, 7], ['tramas de 24 bytes, de 5 en 5', 24, 5], ['tramas de 24 bytes, de golpe', 24, 9999]])(
    'junta la respuesta como llegue: %s', async (_n, trama, pedazo) => {
      const srv = createServer((c) => {
        c.setNoDelay(true);
        let turno = 0;
        c.on('data', async () => {
          const t = enmarcar(respuestaOk(++turno), trama);
          for (let p = 0; p < t.length; p += pedazo) {
            c.write(t.subarray(p, p + pedazo));
            await new Promise((r) => setImmediate(r));
          }
        });
      });
      await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', () => ok()));
      const ses = abrirSesionKepler(sesion((srv.address() as { port: number }).port), 'p');
      const r = [await ses.pedir(llamada('Uno')), await ses.pedir(llamada('Dos'))];
      ses.cerrar();
      srv.close();
      expect(r.map((x) => Buffer.from(x))).toEqual([1, 2].map((n) => Buffer.from(respuestaOk(n))));
    });

  it('un turno sin respuesta cierra la sesión y avisa que pudo haberse ejecutado', async () => {
    const { srv, puerto } = await servidor((n) => n === 1);
    const ses = abrirSesionKepler(sesion(puerto), 'p');
    await ses.pedir(llamada('Uno'));
    await expect(ses.pedir(llamada('Dos'), 200)).rejects.toThrow(/pudo haberse ejecutado/);
    await expect(ses.pedir(llamada('Tres'))).rejects.toThrow(/cerrada/);
    srv.close();
  });
});
