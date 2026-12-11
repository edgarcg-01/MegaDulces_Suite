/**
 * `[MCP.40]` Con qué estado del pedido se registra la entrega en la guía de carga.
 *
 * El caso que la creó, medido en prod (sólo lectura) el 2026-12-11: PD-2026-03546 iba cargado en la
 * guía GDC-2026-00011 con su ticket 01UD1004-0004206 ya escrito en Kepler; la vendedora lo marcó
 * «Entregado» desde Pendientes (13:43:36, `confirmed` → `fulfilled`) y la entrega en la guía lo
 * rechazó tres veces: «está fulfilled: no lo entregues, regrésalo a caja». Cada regla, con su negativa.
 */
import { entregableEnGuia } from './presale-control.engine';

describe('entregableEnGuia', () => {
  it('confirmed: lo normal, la entrega en la guía no toca el estado del pedido', () => {
    expect(entregableEnGuia('confirmed')).toBe(true);
  });

  it('fulfilled: marcado «Entregado» en Pendientes estando cargado; es el mismo hecho y se registra', () => {
    expect(entregableEnGuia('fulfilled')).toBe(true);
  });

  it('cancelled no se entrega: regresa a caja', () => {
    expect(entregableEnGuia('cancelled')).toBe(false);
  });

  it('draft y pending_approval no son pedido agendado: no se entregan', () => {
    expect(entregableEnGuia('draft')).toBe(false);
    expect(entregableEnGuia('pending_approval')).toBe(false);
  });

  it('sin estado, o con otro tipo, no se entrega', () => {
    expect(entregableEnGuia(undefined)).toBe(false);
    expect(entregableEnGuia(null)).toBe(false);
    expect(entregableEnGuia('')).toBe(false);
    expect(entregableEnGuia('FULFILLED')).toBe(false);
    expect(entregableEnGuia(1)).toBe(false);
  });
});
