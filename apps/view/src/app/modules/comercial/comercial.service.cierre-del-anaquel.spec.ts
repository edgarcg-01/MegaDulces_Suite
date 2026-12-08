import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '../../../environments/environment';
import { ComercialService } from './comercial.service';

/**
 * ⛔ `[ICR.13+13.O5]` (D5) **Qué viaja al cerrar un anaquel.**
 *
 * El servidor no puede ver la cola del teléfono: en un inventario 13+13 se niega a cerrar si el teléfono no DICE
 * cuántas capturas le faltan por subir (`por_subir`), y con más de cero también. Si este servicio se comiera el
 * dato, el cierre de un 13+13 contestaría 409 siempre — y si lo inventara, el servidor creería un cero que nadie
 * contó. Lo que se prueba es el borde: el cuerpo del POST, en los tres caminos del cierre.
 */
describe('[ICR.13+13.O5] ComercialService.rackFinish: el cierre dice cuántas capturas faltan por subir', () => {
  const URL = `${environment.apiUrl}/commercial/inventory/counts/F/rack/finish`;
  let svc: ComercialService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    svc = TestBed.inject(ComercialService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  const cuerpoDe = (opciones?: Parameters<ComercialService['rackFinish']>[2]) => {
    svc.rackFinish('F', 'A', opciones).subscribe();
    const req = http.expectOne(URL);
    expect(req.request.method).toBe('POST');
    req.flush({});
    return req.request.body;
  };

  it('⛔ por niveles: viajan la lista de vacíos y `por_subir`', () => {
    expect(cuerpoDe({ niveles_vacios: ['b1'], por_subir: 0 })).toEqual({ aisle_id: 'A', niveles_vacios: ['b1'], por_subir: 0 });
    // La lista vacía TAMBIÉN viaja: dice que esta pantalla cuenta por nivel.
    expect(cuerpoDe({ niveles_vacios: [], por_subir: 0 })).toEqual({ aisle_id: 'A', niveles_vacios: [], por_subir: 0 });
  });

  it('⛔ «Está vacío» y el anaquel sin niveles también lo dicen', () => {
    expect(cuerpoDe({ vacio: true, por_subir: 0 })).toEqual({ aisle_id: 'A', vacio: true, por_subir: 0 });
    expect(cuerpoDe({ por_subir: 0 })).toEqual({ aisle_id: 'A', por_subir: 0 });
  });

  it('el número viaja TAL CUAL: no se redondea a cero ni se esconde', () => {
    expect(cuerpoDe({ niveles_vacios: [], por_subir: 3 })).toEqual({ aisle_id: 'A', niveles_vacios: [], por_subir: 3 });
  });

  it('CONTROL: sin el dato, el cuerpo no trae la llave (no se inventa un cero)', () => {
    expect(cuerpoDe()).toEqual({ aisle_id: 'A' });
    expect(cuerpoDe({ niveles_vacios: ['b1'] })).toEqual({ aisle_id: 'A', niveles_vacios: ['b1'] });
    expect(cuerpoDe({ vacio: true })).toEqual({ aisle_id: 'A', vacio: true });
  });
});
