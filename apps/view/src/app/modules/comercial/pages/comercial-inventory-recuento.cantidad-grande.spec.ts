import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { ComercialInventoryRecuentoComponent } from './comercial-inventory-recuento.component';
import type { FolioDondeRecuento, Siguiente13, TareaCiega13 } from '../components/trece-mas-trece.api';

/** `[ICR.8E.14]` Recontar pregunta antes de mandar una cantidad que parece una clave, igual que Contar. */
const F1 = '33333333-3333-3333-3333-333333333333';
const folio: FolioDondeRecuento = { id: F1, folio: 'INV-1', status: 'counting', sucursal: 'La Piedad Abastos', es_prueba: false, papeles: ['recounter'] };
const tarea: TareaCiega13 = {
  tarea_id: 't1', tipo: 'dirigido', pide: 'cantidad',
  producto: { item_id: 'i1', product_id: 'p1', sku: '7501', nombre: 'Chocolate de prueba', unidad: 'PZA', unidades: [{ unidad: 'PZA', factor: 1 }, { unidad: 'CJA', factor: 24 }] },
  anaquel: null, nivel: null, donde_se_anoto: [{ id: 'b1', codigo: 'BR01' }], niveles: [], tomada_desde: null,
};
const sig: Siguiente13 = { estado: 'asignada', tarea, motivo: null, rechazos: {} };

describe('[ICR.8E.14] Recontar: una cantidad enorme se pregunta', () => {
  let http: HttpTestingController;
  const montar = async () => {
    await TestBed.configureTestingModule({
      imports: [ComercialInventoryRecuentoComponent],
      providers: [
        provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({}), queryParamMap: convertToParamMap({}) } } },
      ],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    const f = TestBed.createComponent(ComercialInventoryRecuentoComponent);
    f.detectChanges();
    http.expectOne((r) => r.url.endsWith('/trece/mios')).flush([folio]);
    f.detectChanges();
    http.expectOne((r) => r.url.endsWith(`/counts/${F1}/trece/recuento/siguiente`)).flush(sig);
    f.detectChanges();
    return f;
  };
  type F = Awaited<ReturnType<typeof montar>>;
  const texto = (f: F): string => (f.nativeElement.textContent ?? '').replace(/\s+/g, ' ');
  const tocar = (f: F, etiqueta: string) => {
    const b = ([...f.nativeElement.querySelectorAll('button')] as HTMLButtonElement[]).find((x) => (x.textContent ?? '').trim() === etiqueta);
    if (!b) throw new Error(`no está el botón «${etiqueta}»`);
    b.click();
    f.detectChanges();
  };
  const teclear = async (f: F, valor: string) => {
    await f.whenStable();
    const inp = f.nativeElement.querySelector('input.rc-num') as HTMLInputElement;
    inp.value = valor;
    inp.dispatchEvent(new Event('input'));
    f.detectChanges();
  };
  const hacer = () => http.match((r) => r.url.endsWith(`/counts/${F1}/trece/recuento/t1/hacer`));
  afterEach(() => { http?.verify({ ignoreCancelled: true }); TestBed.resetTestingModule(); });

  it('pregunta con miles, y sólo «Sí» manda lo tecleado', async () => {
    const f = await montar();
    await teclear(f, '92174');
    tocar(f, 'Listo');
    expect(hacer()).toHaveLength(0);
    expect(texto(f)).toContain('¿Seguro que son 92,174 piezas? Revisa que no sea una clave o un código.');
    tocar(f, 'Sí, son 92,174 piezas');
    const r = hacer();
    expect(r).toHaveLength(1);
    expect(r[0].request.body).toEqual({ cantidad: 92174 });
  });

  it('«Corregir» no manda nada y deja escribir otra', async () => {
    const f = await montar();
    await teclear(f, '92174');
    tocar(f, 'Listo');
    tocar(f, 'Corregir');
    expect(hacer()).toHaveLength(0);
    await teclear(f, '92');
    tocar(f, 'Listo');
    expect(hacer().map((r) => r.request.body)).toEqual([{ cantidad: 92 }]);
  });

  it('CONTROL: 999 no pregunta', async () => {
    const f = await montar();
    await teclear(f, '999');
    tocar(f, 'Listo');
    expect(hacer().map((r) => r.request.body)).toEqual([{ cantidad: 999 }]);
  });
});
