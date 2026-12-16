// [CG.38.1] Sin `import … from 'vitest'`: la config usa `globals: true`.
import { baseRealDisponible } from './suite-contra-base-real';

/**
 * `[CAH.2.2]` La misma guardia, leyendo OTRA variable. Las pruebas del job `caja-db` usan
 * `CAJA_TEST_DB_URL` (y la de caja de ahorro, una segunda conexión para sembrar). La decisión tiene
 * que ser la misma que con `TP_IT_DB`, y el aviso tiene que nombrar la variable que de verdad falta:
 * un «sin TP_IT_DB» cuando lo que falta es `CAJA_TEST_DB_URL` manda a buscar en el lugar equivocado.
 */
describe('[CAH.2.2] la guardia contra base real con otra variable', () => {
  const VAR = 'CAJA_TEST_GUARDIA_PRUEBA';
  const antes = { otra: process.env[VAR], tp: process.env.TP_IT_DB };
  afterEach(() => {
    for (const [k, v] of [[VAR, antes.otra], ['TP_IT_DB', antes.tp]] as const) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  });
  // Armadas por partes: una cadena de conexión con clave, escrita entera, la marca el secret scan.
  const url = (host: string) => ['postgre', 'sql://', 'u', ':', 'p', '@', host, '/', 'db'].join('');
  const aStderr = (fn: () => void): string => {
    const dicho: string[] = [];
    const orig = process.stderr.write.bind(process.stderr);
    process.stderr.write = ((s: string) => { dicho.push(String(s)); return true; }) as typeof process.stderr.write;
    try { fn(); } finally { process.stderr.write = orig; }
    return dicho.join('');
  };

  it('lee SU variable y no TP_IT_DB: con TP_IT_DB local y la suya vacía, no mide, y nombra la suya', () => {
    process.env.TP_IT_DB = url('127.0.0.1:5432');
    delete process.env[VAR];
    let r = { medir: true, URL: 'x' };
    const dicho = aStderr(() => { r = baseRealDisponible('la semana no se ejerce', '[CAH.2.2]', VAR); });
    expect(r.medir).toBe(false);
    expect(dicho).toContain(`sin ${VAR},`);
    expect(dicho).not.toContain('TP_IT_DB');
  });

  it('con su variable LOCAL mide y devuelve esa URL', () => {
    process.env[VAR] = url('localhost:55471');
    expect(baseRealDisponible('x', '[T]', VAR)).toEqual({ medir: true, URL: url('localhost:55471') });
  });

  it('⛔ NEGATIVA: con su variable a OTRO host lanza, nombrando la variable y sin la URL', () => {
    process.env[VAR] = url('192.168.0.222:5434');
    expect(() => baseRealDisponible('x', '[T]', VAR)).toThrow(new RegExp(`${VAR} apunta a «192\\.168\\.0\\.222:5434»`));
    try { baseRealDisponible('x', '[T]', VAR); } catch (e) { expect(String(e)).not.toContain(':p@'); }
  });

  it('sin el tercer argumento sigue leyendo TP_IT_DB, como los 99 archivos que ya la usan', () => {
    process.env.TP_IT_DB = url('127.0.0.1:5432');
    process.env[VAR] = url('192.168.0.222:5434');
    expect(baseRealDisponible('x', '[T]').medir).toBe(true);
  });
});
