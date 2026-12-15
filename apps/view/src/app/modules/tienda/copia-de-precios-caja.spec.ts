import { TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { VERIFICADOR_SNAPSHOT_FORMATO } from '@megadulces/contracts';
import { OfflineDatabaseService } from '../../core/services/offline-database.service';
import {
  COPIA_CAJA_VIEJA_MS, REFRESCO_COPIA_CAJA_MS, VerificadorService, copiaSirveParaCobrar, tasasDeItem,
} from './verificador.service';

/**
 * `[PDV.AUT.1]` La caja de la Suite cobra desde la copia de precios guardada en el equipo (decisión DI de Edgar,
 * 2026-12-15), no preguntándole a la central en cada escaneo. Lo que se prueba es lo que podría romperse en silencio:
 *
 *  1. **Sin red cobra igual**: la copia contesta sin ninguna petición HTTP.
 *  2. **Las tasas salen de la copia** (formato 6); una copia sin tasas no sirve para cobrar y la caja pregunta a la
 *     central. Antes anotaba 0 % de IVA e IEPS en el libro.
 *  3. **Un código en dos productos se declara**, igual que en vivo (`[TDA.9]`): la copia ya no elige el primero.
 *  4. **El refresco**: cada 30 min (DA1 de Edgar), y la copia se dice vieja pasados 45.
 */

const COPIA = {
  v: VERIFICADOR_SNAPSHOT_FORMATO,
  total: 3,
  sucursal: '04',
  generado: '2026-12-15T16:00:00.000Z',
  productos: [
    { c: '17083', b: ['7501030459736'], n: 'PALETA PAYASO', u: [{ u: 'PZA', p: 18.5, s: 15.95 }], t: [16, 8] as [number, number] },
    { c: '33252', b: ['7503008008816'], n: 'MERENGUES FANY/20', u: [{ u: 'PZA', p: 28.36, s: 24.45 }], t: [16, 0] as [number, number] },
    { c: '33259', b: ['7503008008816'], n: 'KOKITO ALFAJOR 227G', u: [{ u: 'PZA', p: 31.83, s: 27.44 }], t: [0, 0] as [number, number] },
  ],
};

class OfflineFake {
  guardado = new Map<string, { datos: unknown; version: string; ultima_sincronizacion: string }>();
  async guardarSnapshotPrecios(sucursal: string, datos: unknown, version: string): Promise<void> {
    this.guardado.set(sucursal, { datos, version, ultima_sincronizacion: new Date().toISOString() });
  }
  async getSnapshotPrecios(sucursal: string): Promise<any> {
    return this.guardado.get(sucursal);
  }
}

describe('[PDV.AUT.1] la caja cobra desde la copia de precios del equipo', () => {
  let svc: VerificadorService;
  let http: HttpTestingController;
  let offline: OfflineFake;

  beforeEach(() => {
    offline = new OfflineFake();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), VerificadorService, { provide: OfflineDatabaseService, useValue: offline }],
    });
    svc = TestBed.inject(VerificadorService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  const sembrar = (copia: object = COPIA) =>
    offline.guardarSnapshotPrecios('04', copia, '2026-12-15T16:00:00.000Z');

  it('sin red: contesta desde la copia, con las tasas de la copia, sin ninguna petición', async () => {
    await sembrar();
    const r = await svc.buscarEnEquipo('7501030459736', '04');
    expect(r?.estado).toBe('encontrado');
    if (r?.estado !== 'encontrado') return;
    expect(r.origen).toBe('equipo');
    expect(r.motivoRespaldo).toBeUndefined();
    expect(r.producto.codigo).toBe('17083');
    expect([r.producto.iva_pct, r.producto.ieps_pct]).toEqual([16, 8]);
    expect(r.codigoAmbiguo).toBe(false);
    http.expectNone(() => true); // el control de «sin red»: no salió ninguna petición
  });

  it('un 0 % de la copia es un 0 medido, no un hueco', async () => {
    await sembrar();
    const r = await svc.buscarEnEquipo('33259', '04');
    expect(r?.estado === 'encontrado' && [r.producto.iva_pct, r.producto.ieps_pct]).toEqual([0, 0]);
  });

  it('el código en dos productos se declara con sus candidatos; la clave sola no es ambigua', async () => {
    await sembrar();
    const r = await svc.buscarEnEquipo('7503008008816', '04');
    expect(r?.estado === 'encontrado' && r.codigoAmbiguo).toBe(true);
    expect(r?.estado === 'encontrado' && r.candidatos?.map((c) => c.codigo).sort()).toEqual(['33252', '33259']);
    const porClave = await svc.buscarEnEquipo('33259', '04');
    expect(porClave?.estado === 'encontrado' && porClave.codigoAmbiguo).toBe(false);
  });

  it('no encontrado en la copia es una respuesta de la copia, no una caída', async () => {
    await sembrar();
    const r = await svc.buscarEnEquipo('9999999999999', '04');
    expect(r).toMatchObject({ estado: 'no_encontrado', origen: 'equipo' });
  });

  it('una copia de formato anterior (sin tasas) no sirve para cobrar: la caja pregunta a la central', async () => {
    await sembrar({ ...COPIA, v: 5, productos: COPIA.productos.map(({ t: _t, ...p }) => p) });
    expect(await svc.buscarEnEquipo('17083', '04')).toBeNull();
  });

  it('sin copia, o de otra sucursal, tampoco', async () => {
    expect(await svc.buscarEnEquipo('17083', '04')).toBeNull();
    await sembrar();
    expect(await svc.buscarEnEquipo('17083', '01')).toBeNull();
  });

  it('las tasas: un arreglo de dos números o nada; nunca un 0 inventado', () => {
    expect(tasasDeItem({ t: [16, 8] })).toEqual({ iva_pct: 16, ieps_pct: 8 });
    expect(tasasDeItem({})).toEqual({ iva_pct: null, ieps_pct: null });
    expect(tasasDeItem({ t: [16] as unknown as [number, number] })).toEqual({ iva_pct: null, ieps_pct: null });
  });

  it('copiaSirveParaCobrar: la edad no la invalida (sin red se sigue vendiendo); el formato y la sucursal sí', () => {
    const e = { sucursal: '04', total: 3, generado: '2020-01-01T00:00:00Z', descargadoAl: '2020-01-01T00:00:00Z', formatoAnterior: false };
    expect(copiaSirveParaCobrar(e, '04')).toBe(true);
    expect(copiaSirveParaCobrar({ ...e, formatoAnterior: true }, '04')).toBe(false);
    expect(copiaSirveParaCobrar(e, '01')).toBe(false);
    expect(copiaSirveParaCobrar({ ...e, total: 0 }, '04')).toBe(false);
    expect(copiaSirveParaCobrar(null, '04')).toBe(false);
  });

  it('el refresco es cada 30 min (DA1) y la copia se dice vieja pasados 45', () => {
    expect(REFRESCO_COPIA_CAJA_MS).toBe(30 * 60_000);
    expect(COPIA_CAJA_VIEJA_MS).toBe(45 * 60_000);
  });

  it('asegurarSnapshot con el plazo de la caja vuelve a bajar una copia de más de 30 min', async () => {
    offline.guardado.set('04', { datos: COPIA, version: 'x', ultima_sincronizacion: new Date(Date.now() - 31 * 60_000).toISOString() });
    const p = new Promise((ok) => svc.asegurarSnapshot('04', REFRESCO_COPIA_CAJA_MS).subscribe(ok));
    await new Promise((r) => setTimeout(r, 0));
    const req = http.expectOne((q) => q.url.endsWith('/kp/precios-todos'));
    expect(req.request.params.get('sucursal')).toBe('04');
    req.flush({ ...COPIA, generado: new Date().toISOString() });
    await p;
  });
});
