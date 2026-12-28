import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComercialService } from '../comercial.service';
import { avisosDelCierre, textoDeConfirmarCierre } from './avisos-del-cierre';
import { ComercialInventoryCountComponent } from './comercial-inventory-count.component';
import { cantidadQueSePregunta } from './conteo-niveles';

const P = ComercialInventoryCountComponent.prototype as unknown as Record<string, (...a: unknown[]) => unknown>;

describe('[ICR.8E.13] [ICR.8E.17] lo que se pregunta antes de cerrar', () => {
  const igual = { clave: 'igual:a1', tipo: 'igual_a_otro', texto: 'Esto es igual a lo contado en TA01' };
  const vacio = { clave: 'vacio:b2', tipo: 'nivel_vacio_con_mapa', texto: 'TA022: ahí suele haber un producto', productos: ['Uno'] };
  const e409 = (avisos: unknown, code = 'CONFIRMA_EL_CIERRE') => ({ status: 409, error: { code, avisos } });

  it('sólo ese rechazo es una pregunta; el botón dice lo que se afirma', () => {
    expect(avisosDelCierre(e409([igual]))).toEqual([igual]);
    expect(avisosDelCierre(e409([igual], 'NIVELES_SIN_DECLARAR'))).toEqual([]);
    expect(avisosDelCierre(e409(undefined))).toEqual([]);
    expect(avisosDelCierre(null)).toEqual([]);
    expect(textoDeConfirmarCierre([igual])).toBe('Sí, es otra mercancía');
    expect(textoDeConfirmarCierre([vacio])).toBe('Sí, está vacío');
    expect(textoDeConfirmarCierre([vacio, vacio])).toBe('Sí, están vacíos');
    expect(textoDeConfirmarCierre([igual, vacio])).toBe('Sí, así está: cerrar');
  });

  const pantalla = () => {
    const c = Object.assign(Object.create(P), {
      preguntaCierre: signal<unknown>(null), cierreContestado: { aisle_id: null, claves: [] }, vaciosConfirmados: ['b9'],
      rackActual: () => ({ aisle_id: 'R1' }), focusCode: () => undefined,
    });
    return c;
  };

  it('«Sí» reintenta con lo contestado, y una segunda pregunta no olvida la primera', () => {
    const c = pantalla();
    const enviados: string[][] = [];
    const reintentar = () => enviados.push(c.contestadoAlCerrar('R1'));
    expect(c.preguntarAntesDeCerrar(e409([igual]), reintentar)).toBe(true);
    c.confirmarElCierre();
    expect(c.preguntarAntesDeCerrar(e409([vacio]), reintentar)).toBe(true);
    c.confirmarElCierre();
    expect(enviados).toEqual([['igual:a1'], ['igual:a1', 'vacio:b2']]);
    expect(c.contestadoAlCerrar('R2'), 'lo contestado no vale para otro anaquel').toEqual([]);
  });

  it('«Volver al anaquel» no manda nada y olvida lo contestado', () => {
    const c = pantalla();
    let veces = 0;
    c.preguntarAntesDeCerrar(e409([igual]), () => veces++);
    c.volverAlAnaquel();
    expect(veces).toBe(0);
    expect(c.preguntaCierre()).toBeNull();
    expect(c.contestadoAlCerrar('R1')).toEqual([]);
    expect(c.vaciosConfirmados).toEqual([]);
    expect(c.preguntarAntesDeCerrar(e409([], 'RACK_VACIO_CON_CAPTURAS'), () => veces++), 'otro error sigue su camino').toBe(false);
  });

  it('la lista viaja aunque esté vacía: dice que esta pantalla sabe contestar', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const http = TestBed.inject(HttpTestingController);
    TestBed.inject(ComercialService).rackFinish('F', 'A', { niveles_vacios: [], por_subir: 0, confirmados: [] }).subscribe();
    TestBed.inject(ComercialService).rackFinish('F', 'A', { vacio: true, por_subir: 0, confirmados: ['vacio:b2'] }).subscribe();
    const cuerpos = http.match((r) => r.url.endsWith('/rack/finish')).map((r) => r.request.body);
    expect(cuerpos).toEqual([
      { aisle_id: 'A', niveles_vacios: [], por_subir: 0, confirmados: [] },
      { aisle_id: 'A', vacio: true, por_subir: 0, confirmados: ['vacio:b2'] },
    ]);
    http.verify();
  });
});

describe('[ICR.8E.14] Contar: una cantidad enorme se pregunta', () => {
  it('desde 1,000, y en una captura mixta por parte, no por la suma', () => {
    expect(cantidadQueSePregunta([{ cantidad: 999 }])).toBeNull();
    expect(cantidadQueSePregunta([{ cantidad: 1000 }])).toEqual({ cantidad: 1000 });
    expect(cantidadQueSePregunta([{ cantidad: 600 }, { cantidad: 600 }])).toBeNull();
    expect(cantidadQueSePregunta([{ cantidad: null }])).toBeNull();
  });

  /** `submit` hasta donde decide si pregunta: `tira` es lo siguiente que lee, y avisa que siguió. */
  const pantalla = (qty: number) => Object.assign(Object.create(P), {
    noHayPedido: false, anaquelPorConfirmar: () => null, preguntaNiveles: () => null, selectedFolioId: () => 'F',
    codigoParaAnotar: () => '00123', sinNombre: () => false, partesAnteriores: () => [], corrigiendo: () => null,
    qty: () => qty, atenderEtiqueta: () => false, submitting: () => false, TOPE_CANTIDAD: 1_000_000, unidadEnviada: () => 'PZA',
    cantidadConfirmada: null, preguntaCantidad: signal<unknown>(null),
    tira: () => { throw new Error('SIGUIÓ'); },
  });

  it('92,174 no se anota sin contestar; con «Sí» sigue; otra cantidad vuelve a preguntar', async () => {
    const c = pantalla(92174);
    await c.submit();
    expect(c.preguntaCantidad()).toMatchObject({ cantidad: 92174, unidad: 'PZA' });
    c.cantidadConfirmada = c.preguntaCantidad().llave;
    c.preguntaCantidad.set(null);
    await expect(c.submit()).rejects.toThrow('SIGUIÓ');
    c.qty = () => 95766;
    await c.submit();
    expect(c.preguntaCantidad()).toMatchObject({ cantidad: 95766 });
  });

  it('CONTROL: 480 sigue sin preguntar', async () => {
    const c = pantalla(480);
    await expect(c.submit()).rejects.toThrow('SIGUIÓ');
    expect(c.preguntaCantidad()).toBeNull();
  });
});
