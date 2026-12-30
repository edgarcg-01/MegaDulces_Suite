/**
 * `[CSU.GL.6.1]` La global de la semana: la regla del periodo, la solicitud y lo que se le pregunta a Kepler. Lo esperado sale de
 * las decisiones firmadas de R6 (anexo TF §8i: D15 la semana de lunes a domingo cortada al fin de mes, D17 la fecha de su último
 * día, D21 a) y de la «Semanal» real `04/0000320` del 2026-12-28 (`k_periodo` «Semanal» `02`, `k_fecha` y `k_vence` en su último
 * día). La comparación byte por byte contra esa solicitud corre fuera del repo, porque lleva importes: aquí, tickets inventados.
 */
import {
  atributoDeCampo as a, campoKepler as v, escribirComandos, escribirMensaje, hijoKepler as hijo, MensajeSinEnviar, valorKepler as valor,
  type abrirSesionKepler, type ConsultaKepler, type KComando, type KHijo, type KNodo,
} from '@megadulces/platform-core';
import {
  armarDocNewGlobal, motivoDeLaFecha, motivoDelPeriodo, periodoDeLaGlobal, periodoSemanal, type EntradaDocNewGlobal, type PeriodoGlobal,
} from './factura-global-docnew.armador';
import { globalesDelDia, pedirFacturaGlobal, prepararFacturaGlobal, primerTurno, type ContextoFacturaGlobal, type PeticionFacturaGlobal } from './factura-global.escritor';

const semana = (desde: string, hasta: string): PeriodoGlobal => ({ desde, hasta, periodicidad: 'semanal' });

describe('[CSU.GL.6.1] el periodo de la semana', () => {
  it.each([
    ['una semana entera', '2027-01-06', '2027-01-04', '2027-01-10'],
    ['la que cruza de mes, su lado de marzo', '2027-03-30', '2027-03-29', '2027-03-31'],
    ['la que cruza de mes, su lado de abril', '2027-04-02', '2027-04-01', '2027-04-04'],
    ['la que cruza de año, su lado de diciembre', '2026-12-29', '2026-12-28', '2026-12-31'],
    ['la que cruza de año, su lado de enero', '2027-01-02', '2027-01-01', '2027-01-03'],
    ['un mes que acaba en lunes deja una semana de un día', '2027-05-31', '2027-05-31', '2027-05-31'],
    ['un mes que empieza en domingo, también', '2027-08-01', '2027-08-01', '2027-08-01'],
    ['febrero de un año bisiesto', '2028-02-29', '2028-02-28', '2028-02-29'],
    ['un fin de mes en domingo', '2027-02-28', '2027-02-22', '2027-02-28'],
  ])('%s', (_n, dia, desde, hasta) => {
    expect(periodoSemanal(dia)).toEqual(semana(desde, hasta));
    // Cualquier día del pedazo da el mismo pedazo.
    expect(periodoSemanal(desde)).toEqual(semana(desde, hasta));
  });

  it('se pide desde el día siguiente al cierre y hasta dos días después', () => {
    const s = semana('2027-01-04', '2027-01-10');
    expect(motivoDelPeriodo(s, '2027-01-10')).toMatch(/todavía no cierra: se pide a partir del 2027-01-11/);
    expect(motivoDelPeriodo(s, '2027-01-11')).toBeNull();
    expect(motivoDelPeriodo(s, '2027-01-12')).toBeNull();
    expect(motivoDelPeriodo(s, '2027-01-13')).toMatch(/3 días del cierre/);
  });

  it('la que cierra el último día del mes se pide ya en el mes siguiente, y la de diciembre, en enero', () => {
    expect(motivoDelPeriodo(semana('2027-01-25', '2027-01-31'), '2027-02-01')).toBeNull();
    expect(motivoDelPeriodo(semana('2027-01-25', '2027-01-31'), '2027-02-02')).toBeNull();
    expect(motivoDelPeriodo(semana('2026-12-28', '2026-12-31'), '2027-01-01')).toBeNull();
  });

  it.each([
    ['que no empieza en lunes', semana('2027-01-05', '2027-01-10')],
    ['que no acaba en domingo', semana('2027-01-04', '2027-01-09')],
    ['que cruza de mes', semana('2027-03-29', '2027-04-04')],
  ])('se niega un periodo %s', (_n, p) => {
    expect(motivoDelPeriodo(p, '2027-04-05')).toMatch(/no es una semana/);
  });

  it('la diaria no cambia: dice lo mismo que antes, y no puede ser de más de un día', () => {
    for (const [dia, hoy] of [['2026-12-14', '2026-12-15'], ['2026-12-12', '2026-12-15'], ['2026-11-30', '2026-12-01'], ['2026-12-16', '2026-12-15']]) {
      expect(motivoDelPeriodo({ desde: dia, hasta: dia, periodicidad: 'diaria' }, hoy)).toBe(motivoDeLaFecha(dia, hoy));
    }
    expect(motivoDelPeriodo({ desde: '2026-12-13', hasta: '2026-12-14', periodicidad: 'diaria' }, '2026-12-15')).toMatch(/un solo día/);
    expect(periodoDeLaGlobal({ dia: '2026-12-14' })).toEqual({ desde: '2026-12-14', hasta: '2026-12-14', periodicidad: 'diaria' });
  });
});

// ── la solicitud ───────────────────────────────────────────────────────────────────────────

interface T { folio: string; fecha: string; precio?: number }
const doc = (t: T) => `UD1003-${t.folio}`;
/** Lo que contesta `k_docto` por un ticket, con el nombre que le dio quien preguntó. */
const datDe = (t: T, nombre: string): KHijo =>
  v(nombre, '', [
    v('k_moneda', 'PESOS'), v('k_fecha', t.fecha.replace(/-/g, '/')), v('k_clave', 'CONTADO'), v('k_iva', '0'), v('k_ieps', '0'), v('k_monto', String(t.precio ?? 10)),
    v('k_desc1', '0'), v('k_desc2'), v('k_desc3'), v('k_paridad', '1'), v('k_status', 'N'), v('k_docto', doc(t)),
    v('k_mov', '', [v('r0', '', [v('k_parte', 'P1'), v('k_precio', String(t.precio ?? 10)), v('k_iva', '0'), v('k_moneda', 'PESOS'), v('k_folPrv', t.folio), v('k_Q', '1'), v('k_QO', '1'), v('k_paridad', '1')])]),
  ]);
const respuesta = (ts: T[]): KNodo => ({
  nombre: '', valor: '',
  hijos: ts.flatMap((t, i) => [
    datDe(t, `dat${i}`),
    v(`dat2UD1003`, '', [a('m16', '99'), v('ok', '1')]),
    v(`cc${i}`, '', [a('c80', '247'), v('ok', '1')]),
  ]),
});
/** Como la `0000320`: tickets del 24, el 26 y el 27, en la semana del 21 al 27, pedida el 28. */
const DE_LA_SEMANA: T[] = [{ folio: '0000001', fecha: '2026-12-24' }, { folio: '0000002', fecha: '2026-12-26' }, { folio: '0000003', fecha: '2026-12-27', precio: 25 }];
const entrada = (ts: T[], c: Partial<EntradaDocNewGlobal> = {}): EntradaDocNewGlobal => ({
  sucursal: { codigo: '04', nombre: 'SUCURSAL PRUEBA' },
  almacen: { codigo: '1', nombre: 'ALMACEN' },
  folioSiguiente: 'UD0601-0000123',
  dia: '2026-12-27',
  semanaDesde: '2026-12-21',
  cliente: { nombre: 'PUBLICO EN GENERAL', agente: { codigo: '10001', nombre: 'VENDEDOR PRUEBA' } },
  regimenes: { '616': 'Sin obligaciones fiscales' },
  tickets: ts.map((t) => ({ caja: '3', folio: t.folio, importe: t.precio ?? 10 })),
  respuesta: respuesta(ts),
  sesion: { usuario: 'SUITE', rol: 'ROL', nombreUsuario: 'Usuario Prueba', fechaServidor: '2026-12-28', sucursalDeTrabajo: '04' },
  ...c,
});
const armado = (e: EntradaDocNewGlobal) => {
  const r = armarDocNewGlobal(e);
  if (!r.ok) throw new Error(r.motivo);
  return r.valor;
};
const bytesDe = (n: KNodo): Buffer => Buffer.from(escribirComandos([{ codigo: 0, nodo: n }]));
const conCampo = (f: KNodo, campo: KHijo): KNodo => ({ ...f, hijos: f.hijos.map((h) => (h.tipo === 'elm' && campo.tipo === 'elm' && h.nodo.nombre === campo.nodo.nombre ? campo : h)) });

describe('[CSU.GL.6.1] la solicitud de la semana', () => {
  it('dice «Semanal» 02 y lleva la fecha del último día, también en el vencimiento, con tickets de varios días', () => {
    const x = armado(entrada(DE_LA_SEMANA));
    const f = x.formulario;
    expect([valor(hijo(f, 'k_periodo'), 'r0'), valor(hijo(f, 'k_periodo'), 'r1'), valor(hijo(f, 'k_periodo'), 'p1')]).toEqual(['Semanal', '02', '02']);
    expect([valor(f, 'k_fecha'), valor(f, 'k_vence'), valor(hijo(f, 'k_meses'), 'r1'), valor(hijo(f, 'k_yearFG'), 'r0')]).toEqual(['2026-12-27', '2026-12-27', '12', '2026']);
    expect([x.totales.total, x.renglones]).toEqual([45, 3]);
  });

  it('es la misma solicitud que la diaria salvo k_periodo, byte por byte', () => {
    const delDia = DE_LA_SEMANA.map((t) => ({ ...t, fecha: '2026-12-27' }));
    const s = armado(entrada(delDia)).formulario;
    const d = armado(entrada(delDia, { semanaDesde: undefined })).formulario;
    expect(bytesDe(s).equals(bytesDe(d))).toBe(false);
    const periodoDiario = d.hijos.find((h) => h.tipo === 'elm' && h.nodo.nombre === 'k_periodo')!;
    expect(bytesDe(conCampo(s, periodoDiario)).equals(bytesDe(d))).toBe(true);
  });

  it('el cierre de diciembre pedido en enero conserva su mes y su año', () => {
    const ts = [{ folio: '0000001', fecha: '2026-12-29' }, { folio: '0000002', fecha: '2026-12-31' }];
    const f = armado(entrada(ts, { dia: '2026-12-31', semanaDesde: '2026-12-28', sesion: { ...entrada([]).sesion, fechaServidor: '2027-01-01' } })).formulario;
    expect([valor(f, 'k_fecha'), valor(hijo(f, 'k_meses'), 'r0'), valor(hijo(f, 'k_meses'), 'r1'), valor(hijo(f, 'k_yearFG'), 'r0')]).toEqual(['2026-12-31', 'Diciembre', '12', '2026']);
  });

  it.each<[string, EntradaDocNewGlobal, RegExp]>([
    ['un ticket de antes de la semana', entrada([...DE_LA_SEMANA, { folio: '0000004', fecha: '2026-12-20' }]), /es del 2026\/12\/20, fuera de la semana del 2026-12-21 al 2026-12-27/],
    ['un ticket de después de la semana', entrada([{ folio: '0000004', fecha: '2026-12-28' }]), /fuera de la semana/],
    ['la semana antes de que cierre', entrada(DE_LA_SEMANA, { sesion: { ...entrada([]).sesion, fechaServidor: '2026-12-27' } }), /todavía no cierra/],
    ['la semana tres días tarde', entrada(DE_LA_SEMANA, { sesion: { ...entrada([]).sesion, fechaServidor: '2026-12-30' } }), /3 días del cierre/],
    ['un periodo que no es una semana', entrada(DE_LA_SEMANA, { semanaDesde: '2026-12-22' }), /no es una semana/],
  ])('se niega %s', (_n, e, motivo) => {
    expect(armarDocNewGlobal(e)).toMatchObject({ ok: false, motivo: expect.stringMatching(motivo) });
  });
});

// ── lo que se le pregunta a Kepler ─────────────────────────────────────────────────────────

/** Un Kepler sin red: su base (`pg`) y su servidor (`abrirSesion`) contestan desde la misma lista. */
function keplerFalso(ts: T[], globales: { folio: string; total: string; tickets: number; llaves?: string[] }[] = [], docNew?: () => never) {
  const consultas: { sql: string; params: unknown[] }[] = [];
  const turnos: KComando[][] = [];
  const pg: ConsultaKepler = {
    query: async (sql, params = []) => {
      consultas.push({ sql, params });
      const filas = (rows: object[]) => ({ rows: rows as Record<string, unknown>[], rowCount: rows.length });
      if (/c4 = 6 AND h\.c9/.test(sql)) return filas(globales);
      if (/c4 = 10/.test(sql)) return filas(ts.map((t) => ({ caja: '3', folio: t.folio })));
      if (/sqliov/.test(sql)) return filas([{ c4: '122' }]);
      if (/max\(c6/.test(sql)) return filas([{ m: 122 }]);
      throw new Error(`consulta no esperada: ${sql}`);
    },
  };
  const contestar = (n: KNodo): KHijo[] => {
    const args = n.hijos.map((h) => (h.tipo === 'elm' ? h.nodo : undefined));
    const x = (i: number) => args[i]?.valor ?? '';
    if (n.nombre === 'sp' && x(0) === 'k_doctosPrv') return [v('ok', '1', [a('code', '1'), a('mssg', 'connected')]), v('dat')];
    if (n.nombre === 'sp') {
      const t = ts.find((q) => q.folio === x(7));
      return t ? [datDe(t, x(1))] : [];
    }
    if (n.nombre === 'search') {
      const alias = x(0).split(',')[0];
      if (alias.startsWith('dat2')) return [v(alias, '', [a('m16', '99'), v('ok', '1')])];
      if (alias.startsWith('cc')) return [v(alias, '', [a('c80', '247'), v('ok', '1')])];
      return [v(alias, '', [a('z3', '247'), a('z4', '0'), v('ok', '1')])];
    }
    if (n.nombre === 'xsp' && x(1) === 'ObtenConfiguracion') return [v('ok', '1'), v('resLib', '', [v('ok', '1')])];
    if (n.nombre === 'xsp' && x(1) === 'DocNew' && docNew) docNew();
    return [];
  };
  const abrirSesion = (() => ({
    pedir: async (comandos: KComando[]) => {
      turnos.push(comandos);
      const hijos = comandos.flatMap((c) => contestar(c.nodo));
      return escribirMensaje({ servicio: '', marcas: [0, 0], cabecera: hijos, comandos: [] }).slice(4);
    },
    cerrar: () => undefined,
  })) as unknown as typeof abrirSesionKepler;
  const ctx: ContextoFacturaGlobal = {
    kepler: pg,
    sesion: { host: '127.0.0.1', usuario: 'SUITE', contrasena: 'P', rol: 'ROL', nombreUsuario: 'Suite' },
    encabezado: { nombreSucursal: 'PRUEBA', almacen: { codigo: '1', nombre: 'ALMACEN' }, cliente: { nombre: 'PUBLICO', agente: { codigo: '1', nombre: 'V' } }, regimenes: { '616': 'Sin obligaciones fiscales' } },
    hoy: '2026-12-28',
    abrirSesion,
  };
  return { ctx, consultas, turnos };
}
const peticionSemanal = (ts: T[]): PeticionFacturaGlobal => ({
  sucursal: '04', dia: '2026-12-27', semanaDesde: '2026-12-21', fuera: [], tickets: ts.map((t) => ({ caja: '3', folio: t.folio, importe: t.precio ?? 10 })),
});
const argumentos = (c: KComando): string[] => c.nodo.hijos.map((h) => (h.tipo === 'elm' ? h.nodo.valor : ''));

describe('[CSU.GL.6.1] lo que se le pregunta a Kepler por la semana', () => {
  it('la lista de tickets se pide por el rango de la semana; la del día, por el día', () => {
    const lista = (p: PeticionFacturaGlobal) => argumentos(primerTurno(p).find((c) => c.nodo.nombre === 'sp')!);
    expect(lista(peticionSemanal(DE_LA_SEMANA))[2]).toBe("fec:'2026-12-21'-'2026-12-27'");
    expect(lista({ ...peticionSemanal(DE_LA_SEMANA), semanaDesde: undefined })[2]).toBe("fec:'2026-12-27'-'2026-12-27'");
  });

  it('las globales que ya hay y los tickets que Kepler tiene se buscan en toda la semana', async () => {
    const k = keplerFalso(DE_LA_SEMANA);
    const r = await prepararFacturaGlobal(k.ctx, peticionSemanal(DE_LA_SEMANA));
    expect(r).toMatchObject({ ok: true });
    const globales = k.consultas.find((c) => /c4 = 6 AND h\.c9/.test(c.sql))!;
    const tickets = k.consultas.find((c) => /c4 = 10/.test(c.sql))!;
    expect([globales.sql, tickets.sql].every((s) => /BETWEEN/.test(s))).toBe(true);
    // `[CSU.GL.6.2]` y las que ya tomaron alguno de sus tickets, en la ventana de la Suite (5 días antes, 15 después).
    expect(globales.params).toEqual(['04', '2026-12-27', '2026-12-21', ['3|0000001', '3|0000002', '3|0000003'], 5, 15]);
    expect(tickets.params).toEqual(['04', '2026-12-27', ['N', 'A', 'R'], '2026-12-21']);
    expect(argumentos(k.turnos[0].find((c) => c.nodo.nombre === 'sp')!)[2]).toBe("fec:'2026-12-21'-'2026-12-27'");
    if (r.ok) expect(valor(hijo(r.valor.formulario, 'k_periodo'), 'r1')).toBe('02');
  });

  it('globalesDelDia sin el primer día busca el día, como antes', async () => {
    const k = keplerFalso([]);
    await globalesDelDia(k.ctx.kepler, '04', '2026-12-14');
    expect(k.consultas[0].params).toEqual(['04', '2026-12-14', '2026-12-14', [], 5, 15]);
  });

  it('D21 a: si un día de la semana ya tiene global, la semana no se pide y se dice cuál', async () => {
    const k = keplerFalso(DE_LA_SEMANA, [{ folio: '0000318', total: '10.00', tickets: 1, llaves: ['1|0000999'] }]);
    const r = await prepararFacturaGlobal(k.ctx, peticionSemanal(DE_LA_SEMANA));
    expect(r).toMatchObject({ ok: false, motivo: expect.stringMatching(/Esa semana ya tiene global en Kepler \(0000318\): no se pide la semana/) });
    expect(k.turnos).toHaveLength(0);
  });

  it('una solicitud que no se pudo partir en tramas no salió: queda «sin enviar», no en duda', async () => {
    const k = keplerFalso(DE_LA_SEMANA, [], () => { throw new MensajeSinEnviar('Kepler 127.0.0.1: no se mandó nada, una cadena no cabe en una trama'); });
    const p = await prepararFacturaGlobal(k.ctx, peticionSemanal(DE_LA_SEMANA));
    if (!p.ok) throw new Error(p.motivo);
    const r = await pedirFacturaGlobal(k.ctx, p.valor, { encendida: true });
    expect(r).toMatchObject({ estado: 'sin_enviar', motivo: 'La solicitud no se pudo mandar a Kepler' });
  });
});
