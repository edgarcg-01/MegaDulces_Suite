import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EmbarqueDeRuta } from '@megadulces/contracts/pos/ruta-directa';
import { CamionRutaService } from './camion-ruta.service';
import { mundo, prender, registrado, type Mundo } from './prueba-caja-ruta';
import type { VentaRutaService } from './venta-ruta.service';

const PZA = '7501000000011', CHICLE = '7501000000028', DOS = '7501000000099';
const EMB: EmbarqueDeRuta = { serie: 'E', folio: '900', fecha: '2026-12-28', renglones: [
  { sku: 'A1', producto: 'Paleta de prueba', unidad: 'CJA', cantidad: 6 },
  { sku: 'B2', producto: 'Chicle de prueba', unidad: 'PZA', cantidad: 20 },
] };
let m: Mundo, v: VentaRutaService, c: CamionRutaService;
/** Prender el equipo como lo hace la pantalla: la venta y luego lo que quedó a medias en el camión. */
const encender = async () => { v = await prender(m); c = TestBed.inject(CamionRutaService); c.recuperar(); };
const libro = async (k: string) => (await m.almacen.desdeElUltimo([])).filter((e) => e.kind === k);
const contarTodo = () => { c.empezarCarga(c.embarques()[0]); c.contar('6'); c.contar('20'); };
beforeEach(async () => { localStorage.clear(); m = mundo(); m.central.embarques = [EMB]; await registrado(m); await encender(); await v.empezarDia({}); await c.abrir(); });

describe('[RD.CAJA.6] la carga', () => {
  it('se cuenta a ciegas: si no coincide pide otra vez sin decir cuánto; la segunda se respeta', () => {
    c.empezarCarga(c.embarques()[0]);
    const no = c.contar('5'); expect(no).toContain('otra vez'); expect(no).not.toContain('6'); expect(c.contados()).toBe(0);
    expect(c.contar('5')).toBeNull(); expect(c.actual()?.sku).toBe('B2');
    expect(c.contar('20')).toBeNull(); expect(v.vista()).toBe('firmar-carga');
    expect(c.noCoinciden()).toMatchObject([{ sku: 'A1', cantidad: 6, subio: 5 }]);
  });
  it('vacío, texto o negativo no es un conteo; cero sí', () => {
    c.empezarCarga(c.embarques()[0]);
    for (const t of ['', 'x', '-1', '1.2345']) expect(c.contar(t)).toContain('Escribe');
    c.contar('0'); expect(c.contar('0')).toBeNull(); expect(c.renglonesContados()[0].subio).toBe(0);
  });
  it('firmada con PIN sube con quién firmó y ya no se ofrece, aunque la central todavía la mande', async () => {
    contarTodo(); await c.firmar('480913');
    const [e] = await libro('carga_recibida'); expect(e.authorized_by).toBe('SUPER1');
    expect(e.payload).toMatchObject({ ruta: '21', serie: 'E', folio: '900', practica: true }); expect(v.vista()).toBe('camion'); expect(v.aMedias()).toBe('');
    await c.bajar(); expect(c.embarques()).toEqual([]);
  });
  it('el PIN malo no guarda nada y lo contado sigue', async () => {
    contarTodo(); await c.firmar('111111'); expect(await libro('carga_recibida')).toHaveLength(0); expect(c.completa()).toBe(true); expect(v.aviso()?.texto).toContain('PIN');
  });
  it('sin quien firme se guarda, y dice que falta', async () => {
    contarTodo(); await c.asentar(); const [e] = await libro('carga_recibida');
    expect(e.authorized_by).toBeNull(); expect(e.payload['autorizacion']).toBe('pendiente_supervisor'); expect(v.aviso()?.texto).toContain('sin firma');
  });
  it('dos toques seguidos la guardan una sola vez', async () => { contarTodo(); await Promise.all([c.asentar(), c.asentar()]); expect(await libro('carga_recibida')).toHaveLength(1); });
  it('si otra ventana ya la recibió, no se guarda otra vez', async () => {
    contarTodo(); const copia = c.carga()!; await c.asentar(); c.carga.set(copia); v.ir('firmar-carga'); await c.asentar();
    expect(await libro('carga_recibida')).toHaveLength(1); expect(v.aviso()?.texto).toContain('ya se había recibido');
  });
  it('se apaga a medio contar: al prender sigue donde iba, y no deja cerrar el día', async () => {
    c.empezarCarga(c.embarques()[0]); c.contar('6'); await encender();
    expect(c.carga()?.contados).toEqual({ 0: 6 }); v.abrirCorte(); expect(v.vista()).not.toBe('corte'); expect(v.aviso()?.texto).toContain('900');
    v.ir('camion'); c.seguirCarga(); expect(c.actual()?.sku).toBe('B2');
  });
  it('sin señal se cuenta con el embarque ya bajado; sin haberlo bajado lo dice', async () => {
    m.offline.set(true); await encender(); await c.abrir(); expect(c.fallo()).toContain('ya bajó'); contarTodo(); await c.asentar(); expect(await libro('carga_recibida')).toHaveLength(1);
    localStorage.clear(); await encender(); await c.abrir(); expect(c.embarques()).toEqual([]); expect(c.fallo()).toContain('Conéctate');
  });
  it('contar otra vez borra lo contado, para no copiarlo', () => { contarTodo(); c.recontar(0); expect(c.carga()?.contados).toEqual({ 1: 20 }); expect(c.actual()?.sku).toBe('A1'); expect(v.vista()).toBe('carga'); });
  it('el lector lleva al producto y nunca entra como cantidad', async () => {
    c.empezarCarga(c.embarques()[0]); await c.leer(CHICLE); expect(c.actual()?.sku).toBe('B2'); expect(c.contados()).toBe(0);
    await c.leer('7501000000042'); expect(v.aviso()?.texto).toContain('no viene en el embarque'); expect(v.lineas()).toHaveLength(0);
  });
});

describe('[RD.CAJA.6] el regreso', () => {
  it('escanear la caja elige la caja; pide cantidad y motivo; lo repetido se junta', async () => {
    c.empezarRegreso(); await c.leer('7501000000012'); expect(c.porBajar()).toMatchObject({ sku: 'A1', unidad: 'CJA' });
    expect(c.anotarRegreso(0, 'Dañado')).toContain('cuántos'); expect(c.anotarRegreso(1.5, 'Dañado')).toContain('decimales'); expect(c.anotarRegreso(2, '')).toContain('por qué');
    expect(c.anotarRegreso(2, 'Dañado')).toBeNull(); await c.leer('7501000000012'); c.anotarRegreso(1, 'Dañado');
    expect(c.regreso()).toMatchObject([{ sku: 'A1', unidad: 'CJA', cantidad: 3, motivo: 'Dañado' }]);
  });
  it('un código de varios productos no adivina', async () => { c.empezarRegreso(); await c.leer(DOS); expect(c.porBajar()).toBeNull(); expect(v.aviso()?.texto).toContain('varios'); });
  it('se entrega con firma; vacío no guarda nada', async () => {
    v.ir('firmar-regreso'); await c.asentar(); expect(await libro('mercancia_regresada')).toHaveLength(0);
    c.empezarRegreso(); await c.leer(PZA); c.anotarRegreso(4, 'No se vendió'); expect(v.aMedias()).toContain('regresa');
    v.ir('firmar-regreso'); await c.firmar('480913'); const [e] = await libro('mercancia_regresada');
    expect(e.authorized_by).toBe('SUPER1'); expect(c.regreso()).toEqual([]); expect(v.aMedias()).toBe('');
  });
  it('sube a la central con la misma cadena que las ventas', async () => {
    c.empezarRegreso(); await c.leer(PZA); c.anotarRegreso(4, 'No se vendió'); v.ir('firmar-regreso'); await c.asentar();
    await vi.waitFor(() => expect([...m.central.eventos.values()].map((e) => e.kind)).toEqual(['turno_abierto', 'mercancia_regresada']));
  });
});
