import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Observable, of } from 'rxjs';
import type { CargaAbierta, CerrarCargaRequest, CierreDeCarga, ConteoDeCarga, ResultadoDeCarga } from '@megadulces/contracts';
import { AuthService } from '../../../../core/services/auth.service';
import { ReceivingLoadService } from '../../receiving-load.service';
import { CargaEnCursoService } from './carga-en-curso.service';
import { porResolver } from './conteo-de-carga';

// `[PQ.199]` Anexo T.8 (DT41): la caja que llega sin etiqueta se etiqueta al cerrar, con la caducidad que se da aquí.

const ABIERTA: CargaAbierta = {
  session_ids: ['s1'], warehouse_code: '01', warehouse_name: 'Padre Hidalgo', origin: '00', origin_name: 'CEDIS',
  products: [], last: null, revealed: false,
};

class Servidor {
  pedidos: CerrarCargaRequest[] = [];
  porEtiquetar = [{ sku: '98B705', name: 'GALLETA', boxes: 3 }, { sku: '98A025', name: 'PALETA', boxes: 1 }];
  contado(): Observable<ConteoDeCarga> { return of({ products: [], last: null, revealed: false }); }
  terminar(): Observable<ResultadoDeCarga> {
    return of({
      revision: 'r1', matched: 2, differences: [], crossed: [], not_arrived: [],
      arrived: [{ session_id: 's1', folio: 's1', shipment: '0001' }], to_label: this.porEtiquetar, labeled_boxes: 2,
    });
  }
  cerrar(d: CerrarCargaRequest): Observable<CierreDeCarga> {
    this.pedidos.push(d);
    return of({ closed: [{ session_id: 's1', folio: 's1', shipment: '0001' }], failed: [], not_arrived: [], to_report: [], claimed: 0, not_stocked: [], labels: [], pcs_printing: 0 });
  }
}

describe('[PQ.199] la caducidad de las cajas sin etiqueta, al cerrar la carga', () => {
  let srv: Servidor;
  const nuevo = (): CargaEnCursoService => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: ReceivingLoadService, useValue: srv }, { provide: AuthService, useValue: { user: signal({ sub: 'ana' }) } }],
    });
    const s = TestBed.inject(CargaEnCursoService);
    s.entrar(ABIERTA);
    return s;
  };

  beforeEach(() => {
    localStorage.clear();
    srv = new Servidor();
  });

  it('dice qué producto falta, y se completa con un mes o con «no trae»', () => {
    const s = nuevo();
    s.terminar();
    expect(s.faltanCaducidades().map((p) => p.sku)).toEqual(['98B705', '98A025']);
    s.anotarCaducidad('98B705', '2027-08');
    s.anotarCaducidad('98A025', null);
    expect(s.faltanCaducidades()).toEqual([]);
    s.anotarCaducidad('98A025', undefined); // se borró el campo: vuelve a faltar
    expect(s.faltanCaducidades().map((p) => p.sku)).toEqual(['98A025']);
  });

  it('⭐ al cerrar manda la caducidad de cada producto en el último día de su mes, y null si no trae', () => {
    const s = nuevo();
    s.terminar();
    s.anotarCaducidad('98B705', '2027-02');
    s.anotarCaducidad('98A025', null);
    s.cerrar();
    expect(srv.pedidos).toEqual([{ session_ids: ['s1'], revision: 'r1', expiries: [{ sku: '98B705', expiry: '2027-02-28' }, { sku: '98A025', expiry: null }] }]);
  });

  it('sin nada por etiquetar, el cierre es el de siempre', () => {
    srv.porEtiquetar = [];
    const s = nuevo();
    s.terminar();
    s.cerrar();
    expect(srv.pedidos).toEqual([{ session_ids: ['s1'], revision: 'r1' }]);
  });

  it('otra carga empieza sin las caducidades de la anterior', () => {
    const s = nuevo();
    s.terminar();
    s.anotarCaducidad('98B705', '2027-08');
    s.entrar({ ...ABIERTA, session_ids: ['s2'] });
    expect(s.caducidades()).toEqual({});
  });

  it('en el teléfono no se imprime nada; lo hace la PC', () => {
    const s = nuevo();
    expect(s.imprimeAqui).toBe(false);
    s.imprimirEtiquetas([{ request_key: 'pq199:s1:98B705', nombre: 'GALLETA', etiquetas: [{} as never] }]);
    expect(s.ultimaTanda()).toEqual([]);
  });
});

describe('[PQ.199] la etiqueta de una caja que no se cuenta', () => {
  const op = { uuid: 'u1', barcode: '4000000123', qty: 1, ids: ['s1'], de: 'CEDIS', tipo: 'leer' } as never;

  it('dice cuál caja y por qué, y no ofrece reintentar', () => {
    const p = porResolver(op, { status: 409, error: { error: 'caja_ya_contada', name: 'GALLETA', message: 'La caja 3 de GALLETA ya se contó.' } });
    expect(p).toMatchObject({ razon: 'caja', name: 'GALLETA', texto: 'La caja 3 de GALLETA ya se contó.' });
  });

  it('la que no existe también', () => {
    expect(porResolver(op, { status: 404, error: { error: 'caja_desconocida', message: 'La caja 4000000123 no está registrada en la Suite.' } }).razon).toBe('caja');
  });
});
