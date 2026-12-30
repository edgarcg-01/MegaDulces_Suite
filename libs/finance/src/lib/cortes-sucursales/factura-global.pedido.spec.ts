import * as path from 'node:path';

import {
  cambioDesdeQueLoVio, cambioDesdeQueSePidio, camposDeLaConclusion, camposDeLaVerificacion, configuracionGlobal, MINUTOS_ESCRIBIENDO, MINUTOS_PENDIENTE,
  MINUTOS_PARA_DESCARTAR, motivoParaNoDescartar, OCUPAN_EL_DIA, pedidoDe, pedidoDto, queLeToca, ultimoPorDia, type EstadoPedidoGlobal, type FilaPedidoGlobal,
} from './factura-global.pedido';
import { DIAL_FACTURA_GLOBAL, FacturaGlobalKeplerAdapter, sesionDeGlobal } from './factura-global.kepler';

const AHORA = '2026-12-16T15:00:00.000Z';
const hace = (min: number): string => new Date(Date.parse(AHORA) - min * 60_000).toISOString();
const T = [{ caja: '1', folio: '0000001', importe: 10.1 }, { caja: '3', folio: '0000002', importe: 0.2 }];

describe('[CSU.GL.3.2] lo que se pide es lo que la persona vio', () => {
  it('suma en centavos', () => {
    expect(pedidoDe(T)).toEqual({ tickets: 2, amount: 10.3, request: T });
  });
  it('igual a lo que vio: sigue; un ticket menos o un centavo distinto: se le dice el nuevo total', () => {
    expect(cambioDesdeQueLoVio({ tickets: 2, total: 10.3 }, pedidoDe(T))).toBeNull();
    expect(cambioDesdeQueLoVio({ tickets: 3, total: 10.3 }, pedidoDe(T))).toMatch(/ahora son 2 tickets por \$10\.30 y en la pantalla había 3 tickets/);
    expect(cambioDesdeQueLoVio({ tickets: 2, total: 10.31 }, pedidoDe(T))).toMatch(/Actualiza y vuelve a confirmar/);
  });
  it('entre pedirla y mandarla: los mismos tickets por lo mismo, en cualquier orden', () => {
    expect(cambioDesdeQueSePidio(T, [T[1], T[0]])).toBeNull();
    for (const hay of [[T[0]], [...T, { caja: '1', folio: '0000009', importe: 1 }], [T[0], { ...T[1], importe: 0.21 }], [T[0], { ...T[1], caja: '4' }]]) {
      expect(cambioDesdeQueSePidio(T, hay)).toMatch(/cambiaron desde que se pidió/);
    }
  });
});

describe('[CSU.GL.3.2] qué le toca a cada pedido en una vuelta del worker', () => {
  const f = (status: EstadoPedidoGlobal, min: number) => queLeToca({ status, requested_at: hace(min), updated_at: hace(min) }, AHORA);
  it('recién pedido se manda; el que nadie mandó en una hora caduca (no se timbra por sorpresa)', () => {
    expect(f('pendiente', 1)).toBe('pedir');
    expect(f('pendiente', MINUTOS_PENDIENTE + 1)).toBe('caducar');
  });
  it('⛔ lo que se estaba pidiendo y se quedó a medias NO se vuelve a mandar: pasa a duda, y la duda sólo se busca', () => {
    expect(f('escribiendo', 1)).toBeNull();
    expect(f('escribiendo', MINUTOS_ESCRIBIENDO + 1)).toBe('poner_en_duda');
    expect(f('en_duda', 1)).toBe('verificar');
    expect(f('en_duda', 100_000)).toBe('verificar');
  });
  it('lo terminado no se toca', () => {
    for (const s of ['escrito', 'rechazado', 'descartado', 'de_baja'] as const) expect(f(s, 100_000)).toBeNull();
  });
});

describe('[CSU.GL.3.2] qué queda escrito', () => {
  it('lo que concluyó el escritor', () => {
    expect(camposDeLaConclusion({ estado: 'escrita', folio: '0000313', uuid: 'U', poliza: '197', total: 10.3, avisos: [] }, AHORA))
      .toEqual({ status: 'escrito', kepler_folio: '0000313', kepler_uuid: 'U', kepler_policy: '197', kepler_total: 10.3, written_at: AHORA, note: 'Quedó en Kepler con el folio 0000313' });
    expect(camposDeLaConclusion({ estado: 'escrita', folio: '0000313', uuid: null, poliza: null, total: 9, avisos: ['a', 'b'] }, AHORA).note).toMatch(/hay que revisarla: a; b/);
    expect(camposDeLaConclusion({ estado: 'rechazada', error: 'sin timbres' }, AHORA)).toEqual({ status: 'rechazado', note: 'Kepler no la hizo: sin timbres' });
    expect(camposDeLaConclusion({ estado: 'sin_enviar', motivo: 'caja 1 abierta' }, AHORA)).toEqual({ status: 'rechazado', note: 'No se mandó: caja 1 abierta' });
    expect(camposDeLaConclusion({ estado: 'en_duda', motivo: 'no contestó' }, AHORA)).toEqual({ status: 'en_duda', note: 'no contestó' });
    // Lo técnico va aparte: la nota la lee quien la pidió.
    for (const estado of ['en_duda', 'sin_enviar'] as const) {
      const c = camposDeLaConclusion({ estado, motivo: 'Kepler no contesta', detalle: 'ECONNREFUSED' }, AHORA);
      expect([c.detalle, c.note.includes('ECONN')]).toEqual(['ECONNREFUSED', false]);
    }
  });
  it('una en duda sólo es la nuestra si Kepler tiene una, con los mismos tickets', () => {
    const g = { folio: '0000313', total: '10.30', tickets: 2, llaves: ['1|0000001', '3|0000002'] };
    expect(camposDeLaVerificacion({ request: T }, [g], AHORA)).toMatchObject({ status: 'escrito', kepler_folio: '0000313', kepler_total: 10.3, written_at: AHORA });
    expect(camposDeLaVerificacion({ request: T }, [], AHORA)).toBeNull();
    expect(camposDeLaVerificacion({ request: [...T, { caja: '3', folio: '0000003', importe: 1 }] }, [g], AHORA)).toBeNull();
    expect(camposDeLaVerificacion({ request: T }, [g, { ...g, folio: '0000314' }], AHORA)).toBeNull();
  });
  it('⛔ una en duda sólo se descarta si Kepler contesta que no tiene la nuestra y ya pasó el tiempo en que podía aparecer', () => {
    const f = (status: EstadoPedidoGlobal, min = MINUTOS_PARA_DESCARTAR + 1) => ({ status, request: T, updated_at: hace(min) });
    const g = { folio: '0000313', total: '10.30', tickets: 2, llaves: ['1|0000001', '3|0000002'] };
    expect(motivoParaNoDescartar(f('en_duda'), [], AHORA)).toBeNull();
    expect(motivoParaNoDescartar(f('en_duda'), null, AHORA)).toMatch(/Kepler no contesta/);
    expect(motivoParaNoDescartar(f('en_duda'), [g], AHORA)).toMatch(/Kepler sí la tiene, con el folio 0000313/);
    // Recién quedó en duda (a las 08:50 de México): Kepler la puede estar haciendo todavía, y pedir otra timbraría dos veces.
    expect(motivoParaNoDescartar(f('en_duda', 10), [], AHORA)).toMatch(/puede seguir haciéndola\. Vuelve a buscarla a las 09:05/);
    // Otra global de ese día, con otros tickets, no es la nuestra: no la deja atorada.
    expect(motivoParaNoDescartar(f('en_duda'), [{ ...g, tickets: 1, llaves: ['1|0000001'] }], AHORA)).toBeNull();
    expect(motivoParaNoDescartar(f('pendiente', 0), null, AHORA)).toBeNull();
    for (const status of ['escribiendo', 'escrito', 'rechazado'] as const) expect(motivoParaNoDescartar(f(status), [], AHORA)).not.toBeNull();
  });
  it('[CSU.GL.4] la pantalla ve el último pedido de cada sucursal y día, sin la lista de tickets', () => {
    const fila = (o: Partial<FilaPedidoGlobal>): FilaPedidoGlobal => ({
      id: 'a', sucursal: '04', sale_date: '2026-12-15', status: 'rechazado', tickets: 2, amount: 10.3, request: T, attempts: 1, kepler_folio: null, kepler_uuid: null,
      kepler_policy: null, kepler_total: null, note: 'n', requested_by_name: 'ana', requested_at: hace(60), updated_at: hace(50), written_at: null, ...o,
    });
    const u = ultimoPorDia([fila({}), fila({ id: 'c', sucursal: '08' }), fila({ id: 'b', status: 'escrito', kepler_folio: '0000313', requested_at: hace(5) })]);
    expect(u.map((x) => x.id).sort()).toEqual(['b', 'c']);
    expect(pedidoDto(fila({ id: 'b', status: 'escrito', kepler_folio: '0000313', kepler_policy: '197', kepler_total: 10.3 }))).toEqual({
      id: 'b', sucursal: '04', fecha: '2026-12-15', estado: 'escrito', tickets: 2, importe: 10.3, folio: '0000313', uuid: null, poliza: '197', total: 10.3, nota: 'n',
      pidio: 'ana', pedida: hace(60), cambio: hace(50),
    });
  });
});

describe('[CSU.GL.3.2] los candados', () => {
  it('nace apagada: sin renglón, o con el renglón apagado, no se pide', () => {
    expect(configuracionGlobal('04', { motivos: [] }, null, 0)).toMatchObject({ encendida: false });
    expect(configuracionGlobal('04', { motivos: [] }, { encendida: false, tope_dia: 1 }, 0).motivos[0]).not.toMatch(/04/);
    expect(configuracionGlobal('04', { motivos: [] }, { encendida: true, tope_dia: 1 }, 0)).toEqual({ encendida: true, motivos: [], tope_lleno: false, tope_dia: 1, pedidas_hoy: 0 });
  });
  it('el tope del día, y lo que le falta al proceso', () => {
    const llena = configuracionGlobal('04', { motivos: [] }, { encendida: true, tope_dia: 1 }, 1);
    expect(llena.motivos[0]).toMatch(/tope de hoy \(1\)/);
    expect(llena).toMatchObject({ encendida: false, tope_lleno: true });
    expect(configuracionGlobal('04', { motivos: [] }, { encendida: true, tope_dia: null }, 9).encendida).toBe(true);
    // Qué variable falta no es para quien la pide: va en `detalle`.
    const sinSecreto = configuracionGlobal('04', { motivos: ['FALTA_X'] }, { encendida: true, tope_dia: null }, 0);
    expect(sinSecreto).toMatchObject({ encendida: false, tope_lleno: false, detalle: 'FALTA_X' });
    expect(sinSecreto.motivos.join()).not.toMatch(/FALTA_X/);
  });
  it('el secreto: el dial y el usuario PROPIO de Kepler; el de los cobros no sirve, y nada de lo que se dice trae su valor', () => {
    const cobros = { KEPLER_PUSH_URL_04: 'postgres://kepler_push@10.0.0.4:5432/md_04?password=clavePG', KEPLER_COBRO_USUARIO: 'X', KEPLER_COBRO_CONTRASENA: 'Y', KEPLER_COBRO_ROL: 'Z', KEPLER_COBRO_NOMBRE: 'W' };
    const propio = { ...cobros, KEPLER_GLOBAL_USUARIO: 'SUITE', KEPLER_GLOBAL_CONTRASENA: 'claveKepler', KEPLER_GLOBAL_ROL: 'R', KEPLER_GLOBAL_NOMBRE: 'Suite' };
    const con = (env: Record<string, string>) => new (class extends FacturaGlobalKeplerAdapter { protected override get env() { return env; } })().motivos('04');
    expect(con({}).join()).toMatch(new RegExp(DIAL_FACTURA_GLOBAL));
    expect(con({ ...cobros, [DIAL_FACTURA_GLOBAL]: 'encendida' }).join()).toMatch(/KEPLER_GLOBAL_USUARIO/);
    expect(con(propio)).toEqual([`${DIAL_FACTURA_GLOBAL} no está «encendida»`]);
    expect(con({ ...propio, [DIAL_FACTURA_GLOBAL]: 'encendida' })).toEqual([]);
    expect(con({ ...propio, KEPLER_GLOBAL_NOMBRE: '' }).join()).not.toMatch(/clave/);
    expect(sesionDeGlobal('04', propio)).toEqual({ ok: true, valor: { host: '10.0.0.4', usuario: 'SUITE', contrasena: 'claveKepler', rol: 'R', nombreUsuario: 'Suite' } });
  });
  it('la migración y el código dicen los mismos estados', () => {
    const m = require(path.resolve(__dirname, '../../../../../database/migrations-newdb/20261215194457_csugl32_bitacora_e_interruptor_factura_global.js')) as { ESTADOS: string[]; OCUPAN_EL_DIA: string[] };
    expect([...m.OCUPAN_EL_DIA].sort()).toEqual([...OCUPAN_EL_DIA].sort());
    expect(m.ESTADOS).toEqual(expect.arrayContaining([...OCUPAN_EL_DIA, 'rechazado', 'descartado', 'de_baja']));
  });
});
