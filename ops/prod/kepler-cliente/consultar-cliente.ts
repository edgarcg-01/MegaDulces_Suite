/**
 * `[CC.40]` Sonda de SÓLO LECTURA del cliente de Kepler: llama `FE4LibPrPagos.GetDatosCliente` —la misma
 * función que usa la pantalla de Cobros al teclear el cliente— y deja la respuesta en un archivo para
 * medir su forma. No escribe nada: es una consulta de la librería del servidor, sin `DocNew`.
 *
 *   node ops/prod/kepler-cliente/empaquetar.js consultar-cliente.ts /tmp/consultar.cjs
 *   printf '%s\n' '<contraseña del usuario de Kepler>' | node consultar.cjs <host> <usuario> <rol> <sucursal> <cliente> <fecha> <salida.bin>
 *
 * La contraseña entra por stdin y no se imprime. La salida queda en el archivo indicado (puede traer
 * datos del cliente: se lee y se borra, no se sube al repo); por pantalla sólo van los nombres de los
 * elementos y cuántas facturas trae.
 */
import { writeFileSync } from 'node:fs';
import { cadenasDeRespuesta, enviarAKepler, mensajeXsp } from '../../../libs/platform-core/src/lib/kepler/cliente/conexion';

async function leerStdin(): Promise<string> {
  if (process.stdin.isTTY) {
    // En una terminal: se pide sin mostrarla.
    process.stderr.write('Contraseña de Kepler (no se muestra): ');
    process.stdin.setRawMode(true);
    let s = '';
    for await (const p of process.stdin) {
      for (const ch of (p as Buffer).toString('utf8')) {
        if (ch === '\r' || ch === '\n') {
          process.stdin.setRawMode(false);
          process.stdin.pause();
          process.stderr.write('\n');
          return s;
        }
        if (ch === '\u0003') process.exit(130);
        if (ch === '\u0008' || ch === '\u007f') s = s.slice(0, -1);
        else s += ch;
      }
    }
    return s;
  }
  const partes: Buffer[] = [];
  for await (const p of process.stdin) partes.push(p as Buffer);
  return Buffer.concat(partes).toString('utf8').replace(/\r?\n$/, '');
}

(async () => {
  const [host, usuario, rol, sucursal, cliente, fecha, salida] = process.argv.slice(2);
  if (!salida) throw new Error('Uso: consultar.cjs <host> <usuario> <rol> <sucursal> <cliente> <fecha> <salida.bin>');
  const contrasena = await leerStdin();
  if (!contrasena) throw new Error('falta la contraseña por stdin');
  const sesion = { host, usuario, contrasena, rol };
  const m = mensajeXsp(sesion, 'FE4Cobro.kpl', 'FE4LibPrPagos', 'GetDatosCliente', [sucursal, cliente, fecha, '1']);
  const t0 = Date.now();
  const r = await enviarAKepler(sesion, m, { tiempoMaximoMs: 30_000 });
  writeFileSync(salida, r);
  const c = cadenasDeRespuesta(r);
  const nombres = [...new Set(c.filter((x) => /^[a-zA-Z_][\w:]{1,30}$/.test(x)))];
  const ok = c.indexOf('ok');
  console.log(JSON.stringify({
    ms: Date.now() - t0,
    bytes: r.length,
    ok_siguiente: ok >= 0 ? c.slice(ok, ok + 3) : null,
    facturas_k_docto: c.filter((x) => x === 'k_docto').length,
    errStr: c.includes('errStr') ? c[c.indexOf('errStr') + 1]?.slice(0, 200) : null,
    nombres: nombres.slice(0, 120),
  }, null, 1));
})().catch((e) => { console.error('ERROR', e.message); process.exit(1); });
