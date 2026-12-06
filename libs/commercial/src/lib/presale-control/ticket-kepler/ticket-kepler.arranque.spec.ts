import 'reflect-metadata';

import { PresaleControlModule } from '../presale-control.module';
import { PresaleControlService } from '../presale-control.service';
import { KeplerTicketPreventaSinkAdapter } from './kepler-ticket-preventa-sink.adapter';
import { PresaleKeplerTicketController } from './ticket-kepler.controller';
import { TicketKeplerService } from './ticket-kepler.service';

/**
 * `[MCP.40.2.2]` — **Que compile no es que arranque** (el incidente de #414 y el de `[CB.53.1]`).
 *
 * El servicio de «Cobrar en Kepler» pide cuatro cosas: `TenantKnexService` y `TenantContextService` (globales de la app,
 * las mismas que ya pide `PresaleControlService` en este módulo), `PresaleControlService` y el escritor
 * `KeplerTicketPreventaSinkAdapter`. Las dos últimas tienen que estar al alcance del módulo: si no, Nest no arranca y el
 * typecheck no lo ve. Como en `finance-bank.module.arranque.spec.ts`, se lee el grafo de los decoradores (vitest transpila
 * sin `emitDecoratorMetadata`, así que `design:paramtypes` llega vacío).
 */
const meta = <T>(clave: string, objetivo: unknown): T[] => (Reflect.getMetadata(clave, objetivo as object) as T[] | undefined) ?? [];
const alcance = (modulo: unknown): Set<unknown> => {
  const out = new Set<unknown>(meta<unknown>('providers', modulo));
  for (const imp of meta<unknown>('imports', modulo)) for (const exp of meta<unknown>('exports', imp)) out.add(exp);
  return out;
};

describe('[MCP.40.2.2] el grafo de PresaleControlModule cierra con «Cobrar en Kepler»', () => {
  it('el constructor del servicio sigue tomando sus CUATRO dependencias', () => {
    expect(TicketKeplerService.length).toBe(4);
  });

  it('⛔ el servicio, la mesa y el escritor los provee este mismo módulo (#414)', () => {
    const a = alcance(PresaleControlModule);
    expect(a.has(TicketKeplerService)).toBe(true);
    expect(a.has(PresaleControlService)).toBe(true);
    expect(a.has(KeplerTicketPreventaSinkAdapter)).toBe(true);
  });

  it('el controlador está registrado (si no, la ruta no existe)', () => {
    expect(meta<unknown>('controllers', PresaleControlModule)).toContain(PresaleKeplerTicketController);
  });

  it('el escritor no toma dependencias inyectadas (arma sus conexiones por sucursal)', () => {
    expect(KeplerTicketPreventaSinkAdapter.length).toBe(0);
  });

  it('PRUEBA NEGATIVA: sin el escritor entre los providers, la comprobación se pone roja', () => {
    class ModuloSinEscritor {}
    Reflect.defineMetadata('providers', [PresaleControlService, TicketKeplerService], ModuloSinEscritor);
    Reflect.defineMetadata('imports', [], ModuloSinEscritor);
    expect(alcance(ModuloSinEscritor).has(KeplerTicketPreventaSinkAdapter)).toBe(false);
  });
});
