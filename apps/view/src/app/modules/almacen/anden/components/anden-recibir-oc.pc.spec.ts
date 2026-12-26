import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { MessageService } from 'primeng/api';
import { Subject, of } from 'rxjs';
import type {
  EtiquetaCajaRecepcion, EtiquetasParaLaPc, LecturaEnLaOc, OcParaRecibirDetalle, RegistrarRecibidoRequest,
  RegistrarRecibidoResponse,
} from '@megadulces/contracts';
import { AndenRecibirOcComponent } from './anden-recibir-oc.component';
import { RecepcionOcService } from '../../recepcion-oc.service';
import { RecepcionEtiquetasSocketService } from '../../recepcion-etiquetas-socket.service';

const imprimir = vi.hoisted(() => vi.fn());
vi.mock('../../etiquetas-caja-impresion', () => ({ imprimirEtiquetasRecepcion: imprimir }));

/**
 * `[PQ.112.13]` E2b (DR16) — el teléfono escanea y la PC del andén imprime. Con un doble del canal: lo que se cuida es
 * que el teléfono diga si hay PC antes de escanear, que la PC imprima lo que llega una sola vez por envío y que el
 * teléfono avise si sus etiquetas no salieron.
 */
const DETALLE = {
  sucursal: '01', folio: '0001234', doc_date: '2026-12-15', proveedor_nombre: 'DULCES DEL NORTE',
  productos: [{ sku: 'PQ2', nombre: 'Bombón', unidad_pedida: 'CJA', cajas_recibidas: 0, kilos_recibidos: null }],
  fuera_de_oc: [],
} as unknown as OcParaRecibirDetalle;
const PRODUCTO: LecturaEnLaOc = {
  tipo: 'producto', sku: 'PQ2', nombre: 'Bombón', unidad_pedida: 'CJA', caja: { unidad: 'PZA', uxc: 40 },
  unidad_base: 'PZA', liga_pendiente: false, fuera_de_oc: false,
};
const ETQ = [{ numero: '4000000001' }] as unknown as EtiquetaCajaRecepcion[];
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('[PQ.112.13] Recibir camión — el teléfono escanea y la PC imprime', () => {
  let fixture: ComponentFixture<AndenRecibirOcComponent>;
  let cmp: AndenRecibirOcComponent;
  let api: Record<string, ReturnType<typeof vi.fn>>;
  let canal: { pcs: ReturnType<typeof signal<number | null>>; etiquetas$: Subject<EtiquetasParaLaPc>; conectar: ReturnType<typeof vi.fn>; desconectar: ReturnType<typeof vi.fn> };
  let toast: { add: ReturnType<typeof vi.fn> };
  const texto = () => (fixture.nativeElement as HTMLElement).textContent ?? '';

  async function montar(conMouse: boolean, pcs: number | null, pcsAlGuardar = 1): Promise<void> {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: conMouse && q.includes('fine'), media: q }));
    canal = { pcs: signal<number | null>(pcs), etiquetas$: new Subject(), conectar: vi.fn(), desconectar: vi.fn() };
    toast = { add: vi.fn() };
    api = {
      sucursales: vi.fn(() => of({ sucursales: [{ codigo: '01', nombre: 'Padre Hidalgo' }] })),
      ocs: vi.fn(() => of({ sucursal: '01', tope: 50, has_more: false, ocs: [] })),
      oc: vi.fn(() => of(DETALLE)),
      recibido: vi.fn(() => of({ sucursal: '01', folio: '0001234', total: 0, tope: 200, has_more: false, recibiendo: [], renglones: [] })),
      leer: vi.fn(() => of(PRODUCTO)),
      registrar: vi.fn((_f: string, pedido: RegistrarRecibidoRequest) => of({
        recibido: { id: 'r3', sku: 'PQ2', nombre: 'Bombón', fuera_de_oc: false, sueltas: 0, kilos: null, estado: 'vigente' },
        cajas: [{}], etiquetas: ETQ, repetido: false, pcs_imprimiendo: pcsAlGuardar, _llave: pedido.request_key,
      } as unknown as RegistrarRecibidoResponse)),
    };
    await TestBed.configureTestingModule({
      imports: [AndenRecibirOcComponent],
      providers: [
        { provide: RecepcionOcService, useValue: api },
        { provide: RecepcionEtiquetasSocketService, useValue: canal },
        { provide: MessageService, useValue: toast },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(AndenRecibirOcComponent);
    cmp = fixture.componentInstance;
    fixture.detectChanges();
    await tick();
    fixture.detectChanges();
  }

  async function guardarUnaCaja(): Promise<string> {
    cmp.abrirOc('0001234');
    await tick();
    cmp.escaneo.set('7501111111111');
    await cmp.leer();
    cmp.anotar('2027-08');
    expect(await cmp.guardar()).toBe(true);
    fixture.detectChanges();
    return (api['registrar'].mock.calls.at(-1)![1] as RegistrarRecibidoRequest).request_key;
  }

  beforeEach(() => imprimir.mockReset());
  afterEach(() => { fixture?.destroy(); vi.unstubAllGlobals(); });

  it('⭐ en el teléfono sin PC abierta, antes de escanear dice que abra la liga en la PC; con PC, que ahí salen', async () => {
    await montar(false, 0);
    expect(canal.conectar).toHaveBeenCalledWith(false);
    expect(texto()).toContain('Abre Recibir compra en la PC del andén con tu usuario');
    canal.pcs.set(1);
    fixture.detectChanges();
    expect(texto()).toContain('Las etiquetas salen en tu PC del andén');
    expect(texto()).not.toContain('Abre Recibir compra en la PC');
  });

  it('⛔ en el teléfono no se imprime; si ninguna PC las recibió, lo avisa', async () => {
    await montar(false, 0, 0);
    await guardarUnaCaja();
    expect(imprimir).not.toHaveBeenCalled();
    expect(toast.add).toHaveBeenCalledWith(expect.objectContaining({ severity: 'warn', summary: 'Sin etiquetas' }));
  });

  it('⭐ la PC se anuncia como impresora e imprime lo que guarda el teléfono, una vez por envío', async () => {
    await montar(true, 1);
    expect(canal.conectar).toHaveBeenCalledWith(true);
    canal.etiquetas$.next({ request_key: 'K-TEL', nombre: 'Bombón', etiquetas: ETQ });
    canal.etiquetas$.next({ request_key: 'k-tel', nombre: 'Bombón', etiquetas: ETQ });
    fixture.detectChanges();
    expect(imprimir).toHaveBeenCalledTimes(1);
    expect(texto()).toContain('1 etiqueta de Bombón');
  });

  it('⛔ lo guardado en la misma PC no sale dos veces (por su respuesta y por el canal)', async () => {
    await montar(true, 1);
    const llave = await guardarUnaCaja();
    canal.etiquetas$.next({ request_key: llave, nombre: 'Bombón', etiquetas: ETQ });
    expect(imprimir).toHaveBeenCalledTimes(1);
  });
});
