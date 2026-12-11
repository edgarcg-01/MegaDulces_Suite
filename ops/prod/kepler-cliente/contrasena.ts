/**
 * `[CC.40]` La contraseña del usuario de Kepler entra por stdin (o se pide sin mostrarla en una terminal) y
 * nunca se imprime ni se guarda.
 */
export async function leerStdin(): Promise<string> {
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
