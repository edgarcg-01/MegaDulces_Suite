/**
 * `[CC.40]` El escritor del alta por `DocNew`. Lo esperado sale del script de la pantalla de Kepler
 * (`FE4Cobro.kpl`): `Ejecuta` da por buena el alta sólo con `resLib/ok` = 1 y muestra `resLib/errStr` si no;
 * `Fecha` no deja fechar a futuro ni más de 72 h atrás. Nada aquí habla con un Kepler de verdad.
 */
import type { KComando, KHijo, KNodo } from '@megadulces/platform-core';
import { armarDocNewCobro } from './cobro-docnew.armador';
import { clienteDePrueba } from './cobro-docnew.cliente-de-prueba';
import {
  darDeAltaCobroCfdi,
  leerResultadoDocNew,
  prepararAltaCobroCfdi,
  validarFechaDelCobro,
  type AltaPreparada,
  type ContextoAltaKepler,
  type PeticionAltaCobroCfdi,
} from './cobro-docnew.escritor';

const e = (nombre: string, valor = '', hijos: KHijo[] = []): KHijo => ({ tipo: 'elm', nodo: { nombre, valor, hijos } });
const at = (nombre: string, valor: string): KHijo => ({ tipo: 'att', nombre, valor });
const raiz = (hijos: KHijo[]): KNodo => ({ nombre: '', valor: '', hijos });

const peticion: PeticionAltaCobroCfdi = {
  sucursal: '08',
  cliente: 'C9999',
  fecha: '2026-12-11',
  banco: '1234',
  pagos: [{ docto: 'UD0801-0000001', monto: 100.5 }],
  pago: { fecha: '2026-12-10', hora: '10:00', formaPago: { clave: '01', descripcion: 'Efectivo' } },
};

function contexto(filas: { vivos?: unknown[]; banco?: unknown[] } = {}, enviar?: ContextoAltaKepler['enviar']) {
  const llamadas: string[] = [];
  const ctx: ContextoAltaKepler = {
    kepler: {
      async query(sql: string) {
        llamadas.push(sql);
        if (sql.includes('md.kdb1')) {
          const rows = (filas.banco ?? [{ codigo: '1234', nombre: 'BANCO 1234', moneda: 'PESOS' }]) as Record<string, unknown>[];
          return { rows, rowCount: rows.length };
        }
        if (sql.includes('md.sqliov')) return { rows: [{ c4: '10' }], rowCount: 1 };
        if (sql.includes('max(c6')) return { rows: [{ m: 9 }], rowCount: 1 };
        const rows = (filas.vivos ?? []) as Record<string, unknown>[];
        return { rows, rowCount: rows.length };
      },
    },
    nombreSucursal: 'Sucursal de prueba',
    sesion: { host: '127.0.0.1', usuario: 'u', contrasena: 'x', rol: 'R', nombreUsuario: 'Prueba' },
    hoy: '2026-12-11',
    regimenes: { '616': 'Sin obligaciones fiscales' },
    enviar,
  };
  return { ctx, llamadas };
}

describe('[CC.40] la respuesta de DocNew se lee como la lee la pantalla', () => {
  it('ok = 1 es alta, con el folio de resDoc y el UUID del timbre', () => {
    const r = leerResultadoDocNew(raiz([
      e('ok', '1'),
      e('resLib', '', [
        e('ok', '1'),
        e('resDoc', '', [e('ok', '1'), e('folio', '0000670')]),
        e('KDMX', '', [e('CFDI', '', [e('resLibFE', '', [e('tfd:TimbreFiscalDigital', '', [at('UUID', 'AAAA-BBBB')])])])]),
      ]),
    ]));
    expect(r).toEqual({ estado: 'alta', folio: '0000670', uuid: 'AAAA-BBBB' });
  });

  it('ok distinto de 1 es rechazo, con el errStr de Kepler', () => {
    expect(leerResultadoDocNew(raiz([e('resLib', '', [e('ok', '0'), e('errStr', 'El PAC no respondió')])])))
      .toEqual({ estado: 'rechazada', error: 'El PAC no respondió' });
  });

  it('un rechazo sin errStr dice lo que dice la pantalla', () => {
    expect(leerResultadoDocNew(raiz([e('resLib', '', [e('ok', '0')])])))
      .toEqual({ estado: 'rechazada', error: 'La librería no trajo resultados (libKDoc,DocNew)' });
  });

  it('sin resLib, o sin ok, es incierto: no se da por fallida ni por hecha', () => {
    expect(leerResultadoDocNew(raiz([e('ok', '1')])).estado).toBe('incierta');
    expect(leerResultadoDocNew(raiz([e('resLib', '', [e('errStr', 'x')])])).estado).toBe('incierta');
  });

  it('el ok de la conexión (fuera de resLib) no cuenta como alta', () => {
    expect(leerResultadoDocNew(raiz([e('ok', '1'), e('resLib', '')])).estado).toBe('incierta');
  });
});

describe('[CC.40] la fecha del cobro sigue la regla de la pantalla', () => {
  it('hoy y tres días atrás pasan', () => {
    expect(validarFechaDelCobro('2026-12-11', '2026-12-11')).toBeNull();
    expect(validarFechaDelCobro('2026-12-08', '2026-12-11')).toBeNull();
  });
  it('a futuro, o cuatro días atrás, no', () => {
    expect(validarFechaDelCobro('2026-12-12', '2026-12-11')).toMatch(/futura/);
    expect(validarFechaDelCobro('2026-12-07', '2026-12-11')).toMatch(/4 días/);
  });
});

describe('[CC.40] preparar sólo lee, y se niega antes de pedirle nada a Kepler', () => {
  it('si ya hay un cobro vivo del mismo importe, no pide los datos del cliente', async () => {
    let pidio = false;
    const { ctx } = contexto({ vivos: [{ folio: '0000669' }] }, async () => { pidio = true; return new Uint8Array(); });
    const r = await prepararAltaCobroCfdi(ctx, peticion);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.motivo).toMatch(/0000669/);
    expect(pidio).toBe(false);
  });

  it('un banco que no está en el catálogo frena', async () => {
    const { ctx } = contexto({ banco: [] });
    const r = await prepararAltaCobroCfdi(ctx, peticion);
    expect(r.ok).toBe(false);
  });

  it('si Kepler no contesta los datos del cliente, se niega con el motivo', async () => {
    const { ctx } = contexto({}, async () => { throw new Error('ECONNREFUSED'); });
    const r = await prepararAltaCobroCfdi(ctx, peticion);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.motivo).toMatch(/ECONNREFUSED/);
  });

  it('no escribe: ninguna consulta es INSERT, UPDATE ni DELETE, ni toma candados', async () => {
    const { ctx, llamadas } = contexto({}, async () => { throw new Error('alto'); });
    await prepararAltaCobroCfdi(ctx, peticion);
    expect(llamadas.length).toBeGreaterThan(0);
    for (const sql of llamadas) expect(sql).not.toMatch(/\b(INSERT|UPDATE|DELETE|FOR UPDATE)\b/i);
  });
});

// ── una respuesta del servidor, codificada aquí aparte (no con el escritor del repo) ──
const cad = (s: string): number[] => {
  const out = [s.length & 255, (s.length >> 8) & 255, (s.length >> 16) & 255, (s.length >>> 24) & 255];
  for (let k = 0; k < s.length; k++) out.push(s.charCodeAt(k) & 255, s.charCodeAt(k) >> 8);
  return out;
};
const codHijos = (hijos: KHijo[]): number[] => [
  ...hijos.flatMap((h) => (h.tipo === 'att' ? [...cad('att'), ...cad(h.nombre), ...cad(h.valor)] : [...cad('elm'), ...cad(h.nodo.nombre), ...cad(h.nodo.valor), ...codHijos(h.nodo.hijos)])),
  ...cad('end'),
];
const respuesta = (hijos: KHijo[]): Uint8Array => new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, ...codHijos(hijos)]);
const ok = () => respuesta([e('ok', '1'), e('resLib', '', [e('ok', '1'), e('docParams')])]);
const reinicio = () => respuesta([]);
const datosDe = (c: KNodo) => respuesta([e('ok', '1'), { tipo: 'elm', nodo: c }]);

function sesionFalsa(respuestas: Array<Uint8Array | Error>) {
  const pedidos: string[] = [];
  let abierta = 0;
  let cerradas = 0;
  const abrir = () => {
    abierta++;
    return {
      async pedir(cmds: KComando[]) {
        const xsp = cmds.find((c) => c.nodo.nombre === 'xsp');
        const fn = xsp ? (xsp.nodo.hijos[1] as { nodo: KNodo }).nodo.valor : '';
        const rst = cmds.some((c) => c.nodo.nombre === 'rst');
        pedidos.push(rst && fn ? `rst+${fn}` : rst ? 'rst' : fn);
        const r = respuestas.shift();
        if (!r || r instanceof Error) throw r ?? new Error('sin respuesta');
        return r;
      },
      cerrar() {
        cerradas++;
      },
    };
  };
  return { pedidos, abrir, abiertas: () => abierta, cerradas: () => cerradas };
}

const entrada = {
  sucursal: { codigo: '08', nombre: 'Sucursal Prueba' },
  folioSiguiente: 'UA0701-0000123',
  banco: { codigo: '1234', nombre: 'BANCO 1234', moneda: 'PESOS' },
  fecha: '2026-12-11',
  pagos: [{ docto: 'UD0801-0000001', monto: 580 }],
  pago: { fecha: '2026-12-10', hora: '14:55', formaPago: { clave: '01', descripcion: 'Efectivo' } },
  sesion: { usuario: 'U1', rol: 'ROL', nombreUsuario: 'Usuario Prueba', fechaServidor: '2026-12-11' },
  regimenes: { '616': 'Sin obligaciones fiscales' },
};
function preparada(): AltaPreparada {
  const r = armarDocNewCobro({ cliente: clienteDePrueba(), ...entrada });
  if (!r.ok) throw new Error(r.motivo);
  return { peticion: { ...peticion, cliente: 'C9999', pagos: entrada.pagos }, entrada, formulario: r.formulario, monto: r.monto, folioPrevisto: '0000123', banco: entrada.banco };
}
const conSesion = (abrir: ContextoAltaKepler['abrirSesion']) => ({ ...contexto().ctx, abrirSesion: abrir });

describe('[CC.40] dar de alta: la secuencia de la pantalla en una sola sesión', () => {
  it('configuración → cliente → reinicio → configuración → DocNew, y lee el alta', async () => {
    const docnew = respuesta([e('ok', '1'), e('resLib', '', [e('ok', '1'), e('resDoc', '', [e('folio', '0000123')])])]);
    const s = sesionFalsa([ok(), datosDe(clienteDePrueba()), reinicio(), ok(), docnew]);
    const r = await darDeAltaCobroCfdi(conSesion(s.abrir as never), preparada(), { encendida: true });
    // El reinicio va solo: junto con la configuración, la 08 contesta el reinicio y pierde la configuración.
    expect(s.pedidos).toEqual(['ObtenConfiguracion', 'GetDatosCliente', 'rst', 'ObtenConfiguracion', 'DocNew']);
    expect(r).toEqual({ estado: 'alta', folio: '0000123', uuid: null });
    expect(s.cerradas()).toBe(1);
  });

  it('el ensayo corre los cuatro turnos previos y NO manda DocNew', async () => {
    const s = sesionFalsa([ok(), datosDe(clienteDePrueba()), reinicio(), ok()]);
    const r = await darDeAltaCobroCfdi(conSesion(s.abrir as never), preparada(), { encendida: false, ensayo: true });
    expect(r.estado).toBe('ensayada');
    expect(s.pedidos).toEqual(['ObtenConfiguracion', 'GetDatosCliente', 'rst', 'ObtenConfiguracion']);
  });

  it('si tras el reinicio la configuración no contesta ok, DocNew no se manda (medido en la 08)', async () => {
    const s = sesionFalsa([ok(), datosDe(clienteDePrueba()), reinicio(), reinicio()]);
    const r = await darDeAltaCobroCfdi(conSesion(s.abrir as never), preparada(), { encendida: true });
    expect(r.estado).toBe('sin_enviar');
    expect(s.pedidos).not.toContain('DocNew');
  });

  it('con el interruptor apagado no abre la sesión', async () => {
    const s = sesionFalsa([]);
    const r = await darDeAltaCobroCfdi(conSesion(s.abrir as never), preparada(), { encendida: false });
    expect(r.estado).toBe('apagada');
    expect(s.abiertas()).toBe(0);
  });

  it('si Kepler no da la configuración, DocNew no se manda', async () => {
    const s = sesionFalsa([respuesta([e('resLib', '', [e('ok', '0')])])]);
    const r = await darDeAltaCobroCfdi(conSesion(s.abrir as never), preparada(), { encendida: true });
    expect(r.estado).toBe('sin_enviar');
    expect(s.pedidos).not.toContain('DocNew');
  });

  it('si los datos del cliente cambiaron desde que se preparó, DocNew no se manda', async () => {
    const cambiado = clienteDePrueba();
    const saldo = (cambiado.hijos.find((h) => h.tipo === 'elm' && h.nodo.nombre === 'saldo') as { nodo: KNodo }).nodo;
    (saldo.hijos[1] as { nodo: KNodo }).nodo.valor = '11920.5';
    const s = sesionFalsa([ok(), datosDe(cambiado)]);
    const r = await darDeAltaCobroCfdi(conSesion(s.abrir as never), preparada(), { encendida: true });
    expect(r.estado).toBe('sin_enviar');
    if (r.estado === 'sin_enviar') expect(r.motivo).toMatch(/cambiaron/);
    expect(s.pedidos).not.toContain('DocNew');
  });

  it('si un turno previo no contesta, DocNew no se manda y se sabe que no se escribió', async () => {
    const s = sesionFalsa([ok(), new Error('el servidor cerró la sesión sin contestar el turno')]);
    const r = await darDeAltaCobroCfdi(conSesion(s.abrir as never), preparada(), { encendida: true });
    expect(r.estado).toBe('sin_enviar');
    expect(s.pedidos).toEqual(['ObtenConfiguracion', 'GetDatosCliente']);
  });

  it('si DocNew se queda sin respuesta, es incierto y pide verificar antes de repetir', async () => {
    const s = sesionFalsa([ok(), datosDe(clienteDePrueba()), reinicio(), ok(), new Error('sin respuesta en 180000 ms')]);
    const r = await darDeAltaCobroCfdi(conSesion(s.abrir as never), preparada(), { encendida: true });
    expect(r.estado).toBe('incierta');
    if (r.estado === 'incierta') expect(r.motivo).toMatch(/verificar en Kepler/);
  });

  it('un rechazo de DocNew trae el errStr de Kepler', async () => {
    const s = sesionFalsa([ok(), datosDe(clienteDePrueba()), reinicio(), ok(), respuesta([e('resLib', '', [e('ok', '0'), e('errStr', 'Fecha fuera de periodo')])])]);
    const r = await darDeAltaCobroCfdi(conSesion(s.abrir as never), preparada(), { encendida: true });
    expect(r).toEqual({ estado: 'rechazada', error: 'Fecha fuera de periodo' });
  });
});
