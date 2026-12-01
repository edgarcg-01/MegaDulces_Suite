import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import type { TableroEscrituraAlta } from '@megadulces/contracts';
import { CustomerOnboardingService, type ActorAlta } from './customer-onboarding.service';
import { SERVIDORES_CLIENTE, ZONA_DE_SUCURSAL } from './kepler-cliente.armador';

/**
 * `[ALC.5]` **Encender la escritura de clientes a Kepler por zona, por sucursal o por varias.**
 *
 * Pedido de Edgar (2026-12-01): *«que se pueda ser por zona, sucursales una o varias… y en un
 * futuro poder editarlo»*. Lo que se fija aquí es la REGLA, no el SQL: a qué sucursales se aplica
 * lo que se pide, y qué se rechaza entero en vez de aplicarse a medias.
 *
 * ⛔ La prueba negativa que importa: una sucursal fuera del alcance **no escribe ninguna** (no se
 * aplica «lo que se pudo»). Sin esa línea, el `expect` de abajo se pone rojo.
 */

const TABLERO = (encendidas: string[] = [], editables = ['01', '02', '03', '04', '05', '06', '07', '08']): TableroEscrituraAlta => ({
  migrada: true,
  puede_editar: true,
  concentrador: { servidor: 'SC', configurado: true, motivo: null },
  zonas: [
    { zona: '10000', nombre: 'La Piedad', sucursales: ['01', '02', '03', '04'].map((s) => suc(s, encendidas, editables)) },
    { zona: '30000', nombre: 'Zamora', sucursales: ['05', '06'].map((s) => suc(s, encendidas, editables)) },
    { zona: '20000', nombre: 'Morelia', sucursales: ['07', '08'].map((s) => suc(s, encendidas, editables)) },
    { zona: 'SIN_ZONA', nombre: 'Sin zona', sucursales: [suc('00', encendidas, editables)] },
  ],
});

const suc = (sucursal: string, encendidas: string[], editables: string[]) => ({
  sucursal, nombre: `Sucursal ${sucursal}`, encendida: encendidas.includes(sucursal), tope_dia: 1,
  nota: null, actualizado_el: null, actualizado_por: null, conexion_ok: true, falta: null, altas_hoy: 0,
  editable: editables.includes(sucursal),
});

const ACTOR: ActorAlta = { userId: 'u1', roleName: 'superadmin', puedeCredito: false, puedeKepler: true };

/** El servicio con el SQL reemplazado: se anota a qué sucursales se habría escrito. */
function armar(tablero: TableroEscrituraAlta) {
  const escritas: Array<{ sucursal: string; encendida: boolean; tope: number | null }> = [];
  const svc = Object.create(CustomerOnboardingService.prototype) as CustomerOnboardingService;
  Object.assign(svc as object, {
    tenantCtx: { get: () => ({ userId: 'u1' }) },
    logger: { log: () => undefined },
    tableroEscritura: async () => tablero,
    tk: {
      run: async (fn: (trx: unknown) => Promise<unknown>) => fn({
        raw: async (_sql: string, bind: unknown[]) => {
          escritas.push({ sucursal: String(bind[0]), encendida: bind[1] === true, tope: bind[2] as number | null });
          return { rows: [] };
        },
      }),
    },
  });
  return { svc, escritas };
}

describe('[ALC.5] la escritura a Kepler se enciende por zona o por sucursal', () => {
  it('una zona enciende sus sucursales, y sólo ésas', async () => {
    const { svc, escritas } = armar(TABLERO());
    await svc.fijarEscritura({ zonas: ['10000'], encendida: true }, ACTOR);
    expect(escritas.map((e) => e.sucursal).sort()).toEqual(['01', '02', '03', '04']);
    expect(escritas.every((e) => e.encendida)).toBe(true);
  });

  it('varias zonas y una sucursal suelta se suman, sin repetir', async () => {
    const { svc, escritas } = armar(TABLERO());
    await svc.fijarEscritura({ zonas: ['10000', '20000'], sucursales: ['01', '05'], encendida: true }, ACTOR);
    expect(escritas.map((e) => e.sucursal).sort()).toEqual(['01', '02', '03', '04', '05', '07', '08']);
  });

  it('el código de zona llega tal cual de la pantalla, con espacios o sin ellos', async () => {
    const { svc, escritas } = armar(TABLERO());
    await svc.fijarEscritura({ zonas: [' 20000 '], encendida: true }, ACTOR);
    expect(escritas.map((e) => e.sucursal).sort()).toEqual(['07', '08']);
  });

  it('apagar sin decir tope CONSERVA el tope de cada sucursal (apagar no borra el freno)', async () => {
    const { svc, escritas } = armar(TABLERO(['07', '08']));
    await svc.fijarEscritura({ zonas: ['20000'], encendida: false }, ACTOR);
    expect(escritas).toEqual([
      { sucursal: '07', encendida: false, tope: 1 },
      { sucursal: '08', encendida: false, tope: 1 },
    ]);
  });

  it('el tope que se manda gana, y `null` lo quita', async () => {
    const { svc, escritas } = armar(TABLERO());
    await svc.fijarEscritura({ zonas: ['20000'], encendida: true, tope_dia: 5 }, ACTOR);
    expect(escritas.map((e) => e.tope)).toEqual([5, 5]);
    const b = armar(TABLERO());
    await b.svc.fijarEscritura({ sucursales: ['08'], encendida: true, tope_dia: null }, ACTOR);
    expect(b.escritas).toEqual([{ sucursal: '08', encendida: true, tope: null }]);
  });

  it('⛔ NEGATIVA: una sucursal fuera del alcance no enciende NINGUNA', async () => {
    const { svc, escritas } = armar(TABLERO([], ['07', '08']));
    await expect(svc.fijarEscritura({ zonas: ['10000', '20000'], encendida: true }, ACTOR)).rejects.toThrow(ForbiddenException);
    expect(escritas).toEqual([]);
  });

  it('⛔ NEGATIVA: una zona que no existe se dice con las que sí —POR NOMBRE— y no escribe nada', async () => {
    const { svc, escritas } = armar(TABLERO());
    // Edgar, 2026-12-01: «siempre se debe mostrar por nombre». El mensaje lista «La Piedad»,
    // nunca «10000»: el código es la llave de la máquina, no lo que lee una persona.
    await expect(svc.fijarEscritura({ zonas: ['URUAPAN'], encendida: true }, ACTOR))
      .rejects.toThrow(/no existe.*La Piedad, Zamora, Morelia/s);
    await expect(svc.fijarEscritura({ zonas: ['URUAPAN'], encendida: true }, ACTOR)).rejects.not.toThrow(/10000|20000|30000/);
    expect(escritas).toEqual([]);
  });

  it('⛔ NEGATIVA: una sucursal fuera del alcance se nombra, no se numera', async () => {
    const { svc } = armar(TABLERO([], ['07', '08']));
    await expect(svc.fijarEscritura({ sucursales: ['01'], encendida: true }, ACTOR))
      .rejects.toThrow(/Padre Hidalgo/);
  });

  it('⛔ NEGATIVA: una sucursal que no existe tampoco pasa', async () => {
    const { svc, escritas } = armar(TABLERO());
    await expect(svc.fijarEscritura({ sucursales: ['99'], encendida: true }, ACTOR)).rejects.toThrow(BadRequestException);
    expect(escritas).toEqual([]);
  });

  it('⛔ NEGATIVA: sin zonas ni sucursales no se enciende «todo» por descuido', async () => {
    const { svc, escritas } = armar(TABLERO());
    await expect(svc.fijarEscritura({ encendida: true }, ACTOR)).rejects.toThrow(BadRequestException);
    expect(escritas).toEqual([]);
  });

  it('⛔ NEGATIVA: sin la llave de Kepler no se cambia nada', async () => {
    const { svc, escritas } = armar(TABLERO());
    await expect(svc.fijarEscritura({ zonas: ['10000'], encendida: true }, { ...ACTOR, puedeKepler: false })).rejects.toThrow(ForbiddenException);
    expect(escritas).toEqual([]);
  });

  it('⛔ NEGATIVA: un tope de 0 o fraccionario no pasa (apagar es `encendida:false`, no tope 0)', async () => {
    const { svc } = armar(TABLERO());
    await expect(svc.fijarEscritura({ zonas: ['10000'], encendida: true, tope_dia: 0 }, ACTOR)).rejects.toThrow(BadRequestException);
    await expect(svc.fijarEscritura({ zonas: ['10000'], encendida: true, tope_dia: 1.5 }, ACTOR)).rejects.toThrow(BadRequestException);
  });

  it('⛔ NEGATIVA: sin el interruptor en la base se dice, no se finge', async () => {
    const { svc, escritas } = armar({ ...TABLERO(), migrada: false });
    await expect(svc.fijarEscritura({ zonas: ['10000'], encendida: true }, ACTOR)).rejects.toThrow(ConflictException);
    expect(escritas).toEqual([]);
  });
});

/**
 * `[ALC.5]` **La zona sale del ODS, y donde no la hay no se inventa.**
 *
 * El catálogo (código → nombre) es `kepler_ods.kduk` del concentrador; la pertenencia es
 * `ZONA_DE_SUCURSAL`, la misma con la que el armador decide la serie de la clave. Contrastado el
 * 2026-12-01 contra un hecho independiente —la zona de los clientes que compraron en cada sucursal
 * en 30 días— : 8 de 8 iguales, pureza 95.8 %–100 %.
 */
describe('[ALC.5] la zona viene del ODS, no de una tabla tecleada', () => {
  it('las ocho sucursales de venta tienen su zona de Kepler, y son las tres medidas', () => {
    expect(['01', '02', '03', '04'].map((s) => ZONA_DE_SUCURSAL[s])).toEqual(['10000', '10000', '10000', '10000']);
    expect(['05', '06'].map((s) => ZONA_DE_SUCURSAL[s])).toEqual(['30000', '30000']);
    expect(['07', '08'].map((s) => ZONA_DE_SUCURSAL[s])).toEqual(['20000', '20000']);
  });

  it('⛔ CEDIS no tiene zona y NO se le inventa una: cae en «Sin zona»', () => {
    expect(ZONA_DE_SUCURSAL['00']).toBeUndefined();
  });

  it('el universo del panel son los servidores donde escribe el sink, sin el concentrador', () => {
    expect(SERVIDORES_CLIENTE.filter((s) => s !== 'SC')).toEqual(['00', '01', '02', '03', '04', '05', '06', '07', '08']);
  });
});
