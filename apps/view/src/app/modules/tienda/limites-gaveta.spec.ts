import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { ConfirmationService } from 'primeng/api';
import type { LimitesGavetaRespuesta, ReglaGaveta } from '@megadulces/contracts/pos/protocolo-caja';
import { environment } from '../../../environments/environment';
import { TiendaLimitesGavetaComponent } from './pages/tienda-limites-gaveta.component';
import {
  cuentaDeCajas, faltaEnElLimite, historialDe, pesosTecleados, renglonesDeLimites, vigenciaEnPalabras,
} from './limites-gaveta-formato';

/**
 * `[PDV.AUT]` AUT.3 R2 — La pantalla «Límites de la gaveta». Los valores esperados están escritos a mano a partir de la
 * respuesta de ejemplo de abajo (dos sucursales con cajas, una sin cajas ni reglas).
 */
const URL = `${environment.apiUrl}/commercial/pos/cash-limits`;
const C1 = '11111111-1111-4111-8111-111111111111';
const C2 = '22222222-2222-4222-8222-222222222222';
const C9 = '99999999-9999-4999-8999-999999999999';

function regla(p: Partial<ReglaGaveta>): ReglaGaveta {
  return {
    id: 'r', device_id: null, caja: null, aviso: 1000, maximo: 1500, moneda: 'MXN', vigente_desde: '2026-12-01',
    vigente_hasta: null, estado: 'rige', fijada_por: 'claudia', motivo: 'm', fijada_el: '2026-12-01T15:00:00.000Z',
    terminada_por: null, anulada_por: null, motivo_anulacion: null, ...p,
  };
}

/** 01: regla de sucursal + la caja 2 con la suya; 04: dos cajas... una, sin regla; 08: nada. */
const RESP: LimitesGavetaRespuesta = {
  fecha: '2026-12-15',
  sucursales: [
    {
      warehouse_code: '01', nombre: 'Padre Hidalgo',
      cajas: [{ device_id: C1, label: 'Caja 1' }, { device_id: C2, label: 'Caja 2' }],
      reglas: [
        regla({ id: 'c2', device_id: C2, caja: 'Caja 2', aviso: 500, maximo: 900 }),
        regla({ id: 's-nueva', aviso: 2000, maximo: 3000, vigente_desde: '2026-12-10' }),
        regla({ id: 's-anulada', aviso: 2100, maximo: 3000, vigente_desde: '2026-12-10', estado: 'anulada', anulada_por: 'claudia', motivo_anulacion: 'Se cambió el mismo día: dedo' }),
        regla({ id: 's-vieja', vigente_desde: '2026-12-01', vigente_hasta: '2026-12-10', estado: 'termino', terminada_por: 'claudia' }),
      ],
    },
    { warehouse_code: '04', nombre: 'Yurécuaro', cajas: [{ device_id: C9, label: 'Caja 1' }], reglas: [] },
    { warehouse_code: '08', nombre: 'Morelia', cajas: [], reglas: [] },
  ],
};

describe('[PDV.AUT] AUT.3 R2 — lo que calcula la pantalla de límites', () => {
  const nombre = (c: string) => ({ '01': 'Padre Hidalgo', '04': 'Yurécuaro', '08': 'Morelia' } as Record<string, string>)[c];

  it('un renglón por lugar con regla; primero la sucursal con cajas sin límite; sin cajas ni reglas, fuera', () => {
    const r = renglonesDeLimites(RESP, nombre);
    expect(r.map((x) => [x.warehouse_code, x.para, x.regla?.id ?? null, x.cajasQueLaToman, x.cajasSinLimite])).toEqual([
      ['04', 'Toda la sucursal', null, 1, 1],
      ['01', 'Toda la sucursal', 's-nueva', 1, 0],
      ['01', 'Caja 2', 'c2', 1, 0],
    ]);
  });

  it('cuenta las cajas vivas y las que no tienen ningún límite (ni propio ni de su sucursal)', () => {
    expect(cuentaDeCajas(RESP)).toEqual({ cajas: 3, sinLimite: 1 });
    expect(cuentaDeCajas(null)).toEqual({ cajas: 0, sinLimite: 0 });
  });

  it('el historial de un lugar no mezcla la regla de una caja con la de su sucursal', () => {
    expect(historialDe(RESP, '01', null).map((x) => x.id)).toEqual(['s-nueva', 's-anulada', 's-vieja']);
    expect(historialDe(RESP, '01', C2).map((x) => x.id)).toEqual(['c2']);
  });

  it('acepta los pesos como se teclean y no adivina lo ambiguo', () => {
    expect(pesosTecleados('1,250.50')).toBe(1250.5);
    expect(pesosTecleados(' $1250 ')).toBe(1250);
    expect(pesosTecleados('15,000')).toBe(15000);
    for (const malo of ['', '0', '-5', '12,50', '1.234', '1,2345', 'diez', '10.005']) expect(pesosTecleados(malo)).toBeNull();
  });

  it('dice lo primero que falta para fijar, y que fijar lo mismo que rige no hace nada', () => {
    const c = { sucursal: '01', aviso: '1000', maximo: '1500', motivo: 'm' };
    expect(faltaEnElLimite({ ...c, sucursal: null }, null)).toBe('Elige la sucursal.');
    expect(faltaEnElLimite({ ...c, aviso: '' }, null)).toBe('Escribe el aviso en pesos.');
    expect(faltaEnElLimite({ ...c, maximo: '1000' }, null)).toBe('El máximo tiene que ser mayor que el aviso.');
    expect(faltaEnElLimite({ ...c, motivo: ' ' }, null)).toBe('Escribe por qué.');
    expect(faltaEnElLimite(c, regla({ aviso: 1000, maximo: 1500 }))).toBe('Ese límite ya es el que rige.');
    expect(faltaEnElLimite(c, null)).toBe('');
  });

  it('la vigencia en palabras: el último día que rigió es el anterior al fin (exclusivo)', () => {
    expect(vigenciaEnPalabras(regla({ vigente_desde: '2026-12-01', vigente_hasta: '2026-12-10', estado: 'termino' }))).toBe('del 1 dic 2026 al 9 dic 2026');
    expect(vigenciaEnPalabras(regla({ vigente_desde: '2026-12-31', vigente_hasta: '2027-01-01', estado: 'termino' }))).toBe('del 31 dic 2026 al 31 dic 2026');
    expect(vigenciaEnPalabras(regla({ vigente_desde: '2026-12-10' }))).toBe('desde 10 dic 2026');
    expect(vigenciaEnPalabras(regla({ vigente_desde: '2026-12-10', estado: 'anulada' }))).toBe('anulada el 10 dic 2026');
  });
});

describe('[PDV.AUT] AUT.3 R2 — TiendaLimitesGavetaComponent', () => {
  async function montar() {
    TestBed.configureTestingModule({
      imports: [TiendaLimitesGavetaComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    const fixture = TestBed.createComponent(TiendaLimitesGavetaComponent);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    const lista = http.expectOne((q) => q.url === URL && q.method === 'GET');
    expect(lista.request.headers.get('ngsw-bypass')).toBe('true');
    lista.flush(RESP);
    await fixture.whenStable();
    fixture.detectChanges();
    /** Tras guardar, la lista se vuelve a pedir (rxResource.reload, asíncrono). */
    const recarga = async () => {
      TestBed.tick();
      http.expectOne((q) => q.url === URL && q.method === 'GET').flush(RESP);
      await fixture.whenStable();
    };
    return { fixture, http, comp: fixture.componentInstance, recarga };
  }

  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    TestBed.resetTestingModule();
  });

  it('arriba, cuántas cajas y cuántas sin límite; la sucursal sin límite lo dice en palabras', async () => {
    const { fixture } = await montar();
    const texto = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(texto).toContain('3 cajas');
    expect(texto).toContain('1 sin límite');
    expect(texto).toContain('Sin límite');
    expect(texto).toContain('$2,000.00');
  });

  it('NEGATIVA: cada renglón tiene una celda por columna y ninguna se sale de la tabla (visto en prod: los «—» se apilaban)', async () => {
    const { fixture } = await montar();
    const raiz = fixture.nativeElement as HTMLElement;
    const columnas = raiz.querySelectorAll('thead th').length;
    const filas = [...raiz.querySelectorAll('tbody tr')];
    expect(filas.length).toBeGreaterThan(0);
    for (const tr of filas) {
      const celdas = [...tr.querySelectorAll(':scope > td')];
      expect(celdas.length).toBe(columnas);
      for (const td of celdas) expect(getComputedStyle(td).display).not.toBe('block');
    }
  });

  it('quitar pide confirmación con el botón de peligro y «Cancelar» discreto', async () => {
    const { fixture, comp } = await montar();
    const conf = fixture.debugElement.injector.get(ConfirmationService);
    let pedido: Parameters<ConfirmationService['confirm']>[0] | undefined;
    conf.confirm = (c) => { pedido = c; return conf; };
    comp.motivoQuitar.set('ya no aplica');
    comp.confirmarQuitar(RESP.sucursales[0].reglas[0]);
    expect(pedido?.acceptButtonProps).toMatchObject({ severity: 'danger' });
    expect(pedido?.rejectButtonProps).toMatchObject({ severity: 'secondary', text: true });
  });

  it('desde un renglón la sucursal y la caja vienen puestas; el envío lleva los pesos como número', async () => {
    const { comp, http, recarga } = await montar();
    comp.abrirAlta('01', C2);
    expect(comp.actualDelAlta()?.id).toBe('c2');
    comp.altaAviso.set('1,250.50');
    comp.altaMaximo.set('$2000');
    comp.altaMotivo.set('temporada');
    expect(comp.faltaEnElAlta()).toBe('');
    comp.fijar();
    const req = http.expectOne((q) => q.url === URL && q.method === 'POST');
    expect(req.request.body).toMatchObject({ warehouse_code: '01', device_id: C2, aviso: 1250.5, maximo: 2000, motivo: 'temporada' });
    expect(req.request.body.id).toMatch(/^[0-9a-f-]{36}$/);
    req.flush({ regla: null, reemplazo: { id: 'c2', estado: 'termino' }, nuevo: true });
    await recarga();
  });

  it('NEGATIVA: el doble clic no manda dos envíos', async () => {
    const { comp, http, recarga } = await montar();
    comp.abrirAlta('04', null);
    comp.altaAviso.set('1000'); comp.altaMaximo.set('1500'); comp.altaMotivo.set('m');
    comp.fijar();
    comp.fijar();
    const reqs = http.match((q) => q.url === URL && q.method === 'POST');
    expect(reqs.length).toBe(1);
    reqs[0].flush({ regla: null, reemplazo: null, nuevo: true });
    await recarga();
  });

  it('si el servidor rechaza, el siguiente intento va con otro identificador; sin respuesta, con el mismo', async () => {
    const { comp, http, recarga } = await montar();
    comp.abrirAlta('04', null);
    comp.altaAviso.set('1000'); comp.altaMaximo.set('1500'); comp.altaMotivo.set('m');
    comp.fijar();
    const a = http.expectOne((q) => q.method === 'POST');
    const idA = a.request.body.id;
    a.flush({ message: 'Otra persona acaba de cambiar ese límite.' }, { status: 409, statusText: 'Conflict' });
    comp.fijar();
    const b = http.expectOne((q) => q.method === 'POST');
    expect(b.request.body.id).not.toBe(idA);
    const idB = b.request.body.id;
    b.error(new ProgressEvent('error'), { status: 0 });
    comp.fijar();
    const c = http.expectOne((q) => q.method === 'POST');
    expect(c.request.body.id).toBe(idB);
    c.flush({ regla: null, reemplazo: null, nuevo: true });
    await recarga();
  });
});
