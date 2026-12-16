import { vi } from 'vitest';

/**
 * `[PQ.196.1]` La repartición en el panel de la orden: no dice «Cuadra» con la cantidad de antes, y la hoja se saca con
 * datos recién leídos, no con los que el panel trae desde que se abrió. Monta la pantalla entera. Vectores inventados.
 */
const hojas: unknown[] = [];
vi.mock('../reparticion-pdf', async (original) => ({
  ...(await original<typeof import('../reparticion-pdf')>()),
  generarReparticionPdf: async (d: unknown) => { hojas.push(d); },
}));

import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import type { ReparticionCompraDto } from '@megadulces/contracts';
import { PermissionsService } from '../../../core/services/permissions.service';
import { Permission } from '../../../core/constants/permissions';
import { ComprasOcAbiertasComponent } from './compras-oc-abiertas.component';

const FOLIO = '0000101';
const FILA = {
  almacen: '00', folio: FOLIO, fecha_oc: '2026-12-10', proveedor: 'DULCES DE PRUEBA', proveedor_codigo: 'CA001', estatus: 'N',
  dias: 5, lineas: 1, valor: 10000, prob: 80, seguimiento: null, estado_cadena: null, pendiente_en_erp: true, requisicion: null,
};
const LISTA = { rows: [FILA], total: 1, mostradas: 1, truncado: false, total_minimo: false, total_valor: 0, valor_esperado: 0,
  seguimiento_habilitado: true, curva: [], por_clase: {}, por_seguimiento: {} };
const DETALLE = {
  orden: { sucursal: '00', folio: FOLIO, fecha: '2026-12-10', vence: null, dias: 5, proveedor: 'DULCES DE PRUEBA', proveedor_rfc: null,
    condicion_pago: null, concepto: null, referencia: null, estatus_kepler: 'N', monto: 10000 },
  recibido: 0, lineas: [], recepciones: [], recepciones_descartadas: { n: 0, monto: 0 }, historia: [],
};
const reparto = (cuadre: Partial<ReparticionCompraDto['cuadre']> = {}, o: Partial<ReparticionCompraDto> = {}): ReparticionCompraDto => ({
  estado: 'repartida', motivo: null,
  requisicion: { id: 'r1', folio: 'RQ-2026-00001', recibe: { code: '00', nombre: 'CEDIS' } },
  orden: { sucursal: '00', folio: FOLIO, estatus_kepler: 'N' },
  sucursales: [{ code: '01', nombre: 'Padre Hidalgo', recibe: false }, { code: '02', nombre: 'La Piedad', recibe: false }],
  renglones: [{ sku: '70001', nombre: 'PALETA DE PRUEBA', cajas: 37, por_sucursal: { '01': 20, '02': 17 },
    factor: { unidades_por_caja: 50, unidad: 'pz', fuente: 'orden' }, orden_cajas: 37, aviso: null }],
  total: { cajas: 37, por_sucursal: { '01': 20, '02': 17 }, en_unidad: [{ unidad: 'pz', cantidad: 1850 }], sin_factor: 0 },
  cuadre: { medido: true, cuadra: true, sin_medir: null, solo_en_orden: [], edicion: null, ...cuadre },
  ...o,
});
const EN_CAMINO = {
  cuadra: null, edicion_sin_reflejar: true, sin_medir: 'Kepler aún muestra la cantidad anterior de 1 producto.',
  edicion: { motivo: 'El proveedor sólo tiene 30', por: 'compras1', en: '2026-12-14T18:00:00.000Z' },
};

function montar(d: ReparticionCompraDto) {
  hojas.length = 0;
  TestBed.configureTestingModule({
    imports: [ComprasOcAbiertasComponent],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide: PermissionsService, useValue: {
        isAdmin: () => false, isSuperadmin: () => false,
        has: (k: string) => k === Permission.COMPRAS_PEDIDO_VER, hasExplicit: (k: string) => k === Permission.COMPRAS_PEDIDO_VER,
        hasAny: (...ks: string[]) => ks.includes(Permission.COMPRAS_PEDIDO_VER),
      } }],
  });
  const fixture = TestBed.createComponent(ComprasOcAbiertasComponent);
  const http = TestBed.inject(HttpTestingController);
  fixture.detectChanges();
  http.match((r) => /open-purchase-orders(\?|$)/.test(r.url)).forEach((r) => r.flush(LISTA));
  http.match(() => true);
  fixture.detectChanges();
  const c = fixture.componentInstance;
  const el = fixture.nativeElement as HTMLElement;
  const repartos = (): TestRequest[] => http.match((r) => r.url.endsWith('/allocation'));
  const detalles = (): TestRequest[] => http.match((r) => r.url.endsWith(`open-purchase-orders/00/${FOLIO}`));
  c.abrirDetalle(c.filas()[0]);
  detalles().forEach((r) => r.flush(DETALLE));
  const [primera] = repartos();
  primera.flush(d);
  fixture.detectChanges();
  const texto = () => (el.textContent ?? '').replace(/\s+/g, ' ');
  const boton = (rotulo: string) => [...el.querySelectorAll('button')].find((b) => b.textContent?.includes(rotulo)) as HTMLButtonElement | undefined;
  return { fixture, c, repartos, detalles, texto, boton, flush: () => new Promise((r) => setTimeout(r)) };
}

describe('[PQ.196.1] OC abiertas: la repartición', () => {
  it('CONTROL: si cuadra, lo dice y no pide volver a leer', () => {
    const { texto, boton } = montar(reparto());
    expect(texto()).toContain('Cuadra con la orden de Kepler.');
    expect(boton('Volver a leer')).toBeUndefined();
  });

  it('recién editada: no dice «Cuadra», dice qué falta y el botón vuelve a leer la orden', () => {
    const { texto, boton, repartos, detalles } = montar(reparto(EN_CAMINO));
    expect(texto()).not.toContain('Cuadra con la orden');
    expect(texto()).toContain('Kepler aún muestra la cantidad anterior de 1 producto.');
    expect(texto()).toContain('El proveedor sólo tiene 30');
    boton('Volver a leer')!.click();
    expect(repartos()).toHaveLength(1);
    expect(detalles()).toHaveLength(1);
  });

  it('al sacar la hoja se vuelve a leer: imprime lo de ahora y el panel queda igual que la hoja', async () => {
    const { fixture, c, repartos, texto, flush } = montar(reparto());
    c.imprimirReparticion();
    expect(hojas, 'imprimió lo que el panel traía de antes').toHaveLength(0);
    const ahora = reparto(EN_CAMINO);
    const [otra] = repartos();
    otra.flush(ahora);
    await flush();
    fixture.detectChanges();
    expect(hojas).toEqual([ahora]);
    expect(texto()).not.toContain('Cuadra con la orden');
    expect(c.pdfFolio()).toBeNull();
  });

  it('dos clics seguidos sacan una sola hoja', async () => {
    const { c, repartos, flush } = montar(reparto());
    c.imprimirReparticion();
    c.imprimirReparticion();
    const pedidas = repartos();
    expect(pedidas).toHaveLength(1);
    pedidas[0].flush(reparto());
    await flush();
    expect(hojas).toHaveLength(1);
  });

  it('si mientras tanto se canceló, no sale hoja y dice por qué', async () => {
    const { fixture, c, repartos, flush } = montar(reparto());
    c.imprimirReparticion();
    repartos()[0].flush(reparto({ cuadra: null }, { estado: 'cancelada', motivo: 'La orden está cancelada en Kepler.' }));
    await flush();
    fixture.detectChanges();
    expect(hojas).toHaveLength(0);
    expect(c.pdfError()).toBe('Sin hoja de repartición. La orden está cancelada en Kepler.');
    expect(c.pdfFolio()).toBeNull();
  });

  it('si la lectura falla, no imprime lo viejo: lo dice y deja volver a intentar', () => {
    const { c, repartos } = montar(reparto());
    c.imprimirReparticion();
    repartos()[0].flush('x', { status: 500, statusText: 'error' });
    expect(hojas).toHaveLength(0);
    expect(c.pdfError()).toBe('No se generó el PDF de repartición. Vuelve a intentar.');
    c.imprimirReparticion();
    expect(repartos()).toHaveLength(1);
  });
});
