import 'reflect-metadata';
import { Reflector } from '@nestjs/core';
import { ExecutionContext } from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { LimitadorDePeticionesGuard } from './limitador-de-peticiones.guard';
import { LIMITADORES } from '../decorators/limites-de-peticiones';

/**
 * `[PQ.112.13]` El limitador de peticiones NO corre en los canales de WebSocket.
 *
 * Medido en prod el 2026-12-29: el `ThrottlerGuard` crudo estaba puesto como `APP_GUARD`, contra lo que su propio
 * README advierte, y mataba los `@SubscribeMessage` de los gateways antes del handler. Acá el contexto de WebSocket
 * es FIEL al de producción —`switchToHttp()` devuelve `undefined`, como en Nest—, de modo que si alguien quita la
 * guarda de contexto este archivo vuelve a dar el mismo `TypeError … (reading 'header')` que estaba en el log.
 *
 * ⛔ Las dos pruebas de HTTP son la cara negativa: si alguien "arregla" esto devolviendo `true` siempre, el límite de
 * peticiones de toda la API se apagaría en silencio y nada lo diría. Por eso no alcanza con contar: se comprueba
 * también que un cliente bloqueado reciba su 429.
 */

/** Un almacén de cuentas falso que anota si lo llamaron y con qué. */
function almacenFalso(bloqueado = false) {
  const llamadas: string[] = [];
  return {
    llamadas,
    increment: async (key: string, ttl: number, limit: number) => {
      llamadas.push(key);
      return {
        totalHits: bloqueado ? limit + 1 : 1,
        timeToExpire: ttl,
        isBlocked: bloqueado,
        timeToBlockExpire: bloqueado ? ttl : 0,
      };
    },
  };
}

/** Un contexto de WebSocket como el que arma Nest: `switchToHttp()` existe, pero no devuelve nada. */
function contextoWs(): ExecutionContext {
  return {
    getType: () => 'ws',
    getHandler: () => function impresora() { /* el handler del gateway */ },
    getClass: () => class RecepcionEtiquetasGateway {},
    switchToHttp: () => ({
      getRequest: () => undefined,
      getResponse: () => undefined,
      getNext: () => undefined,
    }),
    switchToWs: () => ({ getClient: () => ({ handshake: { address: '10.0.0.9' } }), getData: () => ({}) }),
  } as unknown as ExecutionContext;
}

/** Un contexto HTTP con la respuesta que el limitador necesita encabezar. */
function contextoHttp() {
  const encabezados: Record<string, unknown> = {};
  const ctx = {
    getType: () => 'http',
    getHandler: () => function listar() { /* un endpoint cualquiera */ },
    getClass: () => class UnControlador {},
    switchToHttp: () => ({
      getRequest: () => ({ ip: '10.0.0.9', ips: [], headers: {} }),
      getResponse: () => ({ header: (k: string, v: unknown) => { encabezados[k] = v; } }),
      getNext: () => undefined,
    }),
  } as unknown as ExecutionContext;
  return { ctx, encabezados };
}

function armar(almacen: ReturnType<typeof almacenFalso>) {
  const guard = new LimitadorDePeticionesGuard(
    { throttlers: LIMITADORES.map((l) => ({ ...l })) } as never,
    almacen as never,
    new Reflector(),
  );
  // El guard arma sus limitadores en onModuleInit(), no en el constructor: sin esto no mide nada y el test miente.
  guard.onModuleInit();
  return guard;
}

describe('[PQ.112.13] el limitador de peticiones sólo se mete con HTTP', () => {
  it('en un canal de WebSocket deja pasar y NO toca el almacén (era el TypeError de prod)', async () => {
    const almacen = almacenFalso();
    await expect(armar(almacen).canActivate(contextoWs())).resolves.toBe(true);
    expect(almacen.llamadas, 'el limitador no debe contar mensajes de WebSocket').toHaveLength(0);
  });

  it('⛔ negativa: en HTTP SÍ cuenta y SÍ encabeza — si esto cae, el límite de la API quedó apagado', async () => {
    const almacen = almacenFalso();
    const { ctx, encabezados } = contextoHttp();
    await expect(armar(almacen).canActivate(ctx)).resolves.toBe(true);
    expect(almacen.llamadas.length, 'una cuenta por limitador').toBe(LIMITADORES.length);
    expect(Object.keys(encabezados).length, 'los encabezados del límite').toBeGreaterThan(0);
  });

  it('⛔ negativa: en HTTP un cliente pasado del límite recibe su 429', async () => {
    const almacen = almacenFalso(true);
    const { ctx } = contextoHttp();
    await expect(armar(almacen).canActivate(ctx)).rejects.toThrow(ThrottlerException);
  });
});
