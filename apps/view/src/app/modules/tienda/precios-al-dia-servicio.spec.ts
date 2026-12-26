import { TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  VERIFICADOR_SNAPSHOT_FORMATO, huellaDelCatalogo, huellasDelCatalogo, huellasEnTexto,
  type VerificadorSnapshot, type VerificadorSnapshotItem,
} from '@megadulces/contracts';
import { OfflineDatabaseService } from '../../core/services/offline-database.service';
import { VerificadorService } from './verificador.service';

/**
 * `[PDV.AUT.5]` La caja pone su copia al día con sólo lo que cambió. El testigo de cada prueba es el catálogo del
 * «servidor» armado a mano: al terminar, la copia del equipo tiene que traer sus precios, no los que calcule el código.
 */
const item = (c: string, p: number, pv?: number): VerificadorSnapshotItem =>
  ({ c, b: ['750' + c], n: 'PROD ' + c, u: [{ u: 'PZA', p, s: p }], t: [16, 0], ...(pv === undefined ? {} : { pv }) } as unknown as VerificadorSnapshotItem);

const copiaLocal = (): VerificadorSnapshot => ({
  v: VERIFICADOR_SNAPSHOT_FORMATO, total: 3, sucursal: '04', generado: '2026-12-21T10:00:00.000Z',
  pr: ['BARCEL', 'BIMBO'],
  productos: [item('A', 10, 0), item('B', 20, 1), item('C', 30)],
});

/** El servidor: B subió a 25, C ya no está, D es nuevo con un proveedor que la copia no conoce. */
const servidor = (): VerificadorSnapshot => ({
  v: VERIFICADOR_SNAPSHOT_FORMATO, total: 3, sucursal: '04', generado: '2026-12-21T11:00:00.000Z',
  pr: ['RICOLINO', 'BARCEL', 'BIMBO'],
  productos: [item('A', 10, 1), item('B', 25, 2), item('D', 7, 0)],
});

const precioDe = (s: VerificadorSnapshot, c: string) =>
  (s.productos.find((x) => x.c === c) as unknown as { u: { p: number }[] } | undefined)?.u[0].p;

/** Lo que contesta `precios-de`: los productos pedidos con su proveedor reindexado a un diccionario propio. */
function preciosDe(srv: VerificadorSnapshot, claves: string[]) {
  const pr: string[] = [];
  const productos = claves.map((c) => srv.productos.find((x) => x.c === c)).filter(Boolean).map((it) => {
    const { pv, ...resto } = it!;
    if (pv === undefined) return resto;
    const nombre = srv.pr![pv];
    let i = pr.indexOf(nombre);
    if (i < 0) { i = pr.length; pr.push(nombre); }
    return { ...resto, pv: i };
  });
  const faltan = claves.filter((c) => !srv.productos.some((x) => x.c === c));
  return { v: srv.v, sucursal: '04', generado: srv.generado, huella: '', productos, pr, faltan };
}

describe('[PDV.AUT.5] precios al día por ticket', () => {
  let svc: VerificadorService;
  let http: HttpTestingController;
  const guardado = new Map<string, { datos: VerificadorSnapshot; ultima_sincronizacion: string }>();
  const offline = {
    guardarSnapshotPrecios: async (s: string, datos: VerificadorSnapshot) => { guardado.set(s, { datos, ultima_sincronizacion: new Date().toISOString() }); },
    getSnapshotPrecios: async (s: string) => guardado.get(s),
  };
  const siguiente = async (fin: string): Promise<TestRequest> => {
    for (let i = 0; i < 50; i++) {
      const m = http.match((q) => q.url.endsWith(fin));
      if (m.length) return m[0];
      await new Promise((r) => setTimeout(r, 0));
    }
    throw new Error('no llegó la petición a ' + fin);
  };
  const respuestaHuella = (srv: VerificadorSnapshot, huellaCaja: string) => {
    const h = huellasDelCatalogo(srv.productos, srv.pr ?? []);
    const huella = huellaDelCatalogo(h);
    return { v: srv.v, sucursal: '04', generado: srv.generado, huella, igual: huella === huellaCaja, ...(huella === huellaCaja ? {} : { h: huellasEnTexto(h) }) };
  };

  beforeEach(() => {
    guardado.clear();
    guardado.set('04', { datos: copiaLocal(), ultima_sincronizacion: '2026-12-21T10:00:00.000Z' });
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), VerificadorService, { provide: OfflineDatabaseService, useValue: offline }],
    });
    svc = TestBed.inject(VerificadorService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('copia igual a la del servidor: no baja ningún producto y anota la comprobación', async () => {
    const p = svc.ponerAlDia('04');
    const q = await siguiente('/kp/precios-huella');
    expect(q.request.headers.has('ngsw-bypass')).toBe(true);
    q.flush(respuestaHuella(copiaLocal(), q.request.params.get('huella')!));
    expect(await p).toBe('igual');
    expect(svc.snapshot()?.verificadoAl).toBeTruthy();
    expect(guardado.get('04')!.datos.generado).toBe('2026-12-21T10:00:00.000Z');
  });

  it('con cambios: pide SÓLO los distintos y la copia queda con los precios del servidor', async () => {
    const srv = servidor();
    const p = svc.ponerAlDia('04');
    const q = await siguiente('/kp/precios-huella');
    q.flush(respuestaHuella(srv, q.request.params.get('huella')!));
    const d = await siguiente('/kp/precios-de');
    const pedidas = d.request.params.get('c')!.split(',').sort();
    expect(pedidas).toEqual(['B', 'D']); // A no cambió (aunque su índice de proveedor sí), C se quitó
    d.flush(preciosDe(srv, pedidas));
    expect(await p).toBe('parcial');
    const c = guardado.get('04')!.datos;
    expect(c.productos.map((x) => x.c).sort()).toEqual(['A', 'B', 'D']);
    for (const k of ['A', 'B', 'D']) expect(precioDe(c, k)).toBe(precioDe(srv, k));
    const prov = (k: string) => { const it = c.productos.find((x) => x.c === k)!; return c.pr![it.pv!]; };
    expect([prov('A'), prov('B'), prov('D')]).toEqual(['BARCEL', 'BIMBO', 'RICOLINO']);
    expect(c.generado).toBe(srv.generado);
    expect(http.match((x) => x.url.endsWith('/kp/precios-todos')).length).toBe(0);
  });

  it('si la mezcla no da la huella del servidor, baja la copia completa (nunca se queda con una mezcla sin comprobar)', async () => {
    const srv = servidor();
    const p = svc.ponerAlDia('04');
    const q = await siguiente('/kp/precios-huella');
    q.flush(respuestaHuella(srv, q.request.params.get('huella')!));
    const d = await siguiente('/kp/precios-de');
    // La lista cambió entre las dos llamadas: B llega a 26, no al 25 que anunció la huella.
    const otra = servidor(); (otra.productos[1] as unknown as { u: { p: number }[] }).u[0].p = 26;
    d.flush(preciosDe(otra, d.request.params.get('c')!.split(',')));
    const t = await siguiente('/kp/precios-todos');
    t.flush(otra);
    expect(await p).toBe('completa');
    expect(precioDe(guardado.get('04')!.datos, 'B')).toBe(26);
  });

  it('servidor sin la ruta (404): la caja sigue con su copia, sin tocarla', async () => {
    const p = svc.ponerAlDia('04');
    (await siguiente('/kp/precios-huella')).flush({ message: 'no' }, { status: 404, statusText: 'Not Found' });
    expect(await p).toBe('fallo');
    expect(guardado.get('04')!.datos.generado).toBe('2026-12-21T10:00:00.000Z');
  });

  it('dos tickets seguidos no lanzan dos puestas al día', async () => {
    const p1 = svc.ponerAlDia('04');
    const p2 = svc.ponerAlDia('04');
    const q = await siguiente('/kp/precios-huella');
    q.flush(respuestaHuella(copiaLocal(), q.request.params.get('huella')!));
    expect(await p1).toBe('igual');
    expect(await p2).toBe('igual');
  });
});
