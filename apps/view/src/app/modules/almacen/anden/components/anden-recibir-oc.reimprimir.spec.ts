import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { MessageService } from 'primeng/api';
import { Subject, of } from 'rxjs';
import type {
  EtiquetaCajaRecepcion, EtiquetasDeLoRecibidoResponse, EtiquetasParaLaPc, LoRecibidoEnLaOcResponse, OcParaRecibirDetalle,
  RenglonRecibido,
} from '@megadulces/contracts';
import { AndenRecibirOcComponent } from './anden-recibir-oc.component';
import { RecepcionOcService } from '../../recepcion-oc.service';
import { RecepcionEtiquetasSocketService } from '../../recepcion-etiquetas-socket.service';

const imprimir = vi.hoisted(() => vi.fn());
vi.mock('../../etiquetas-caja-impresion', () => ({ imprimirEtiquetasRecepcion: imprimir }));

/**
 * `[PQ.112.13]` E2b — «Etiquetas» en cada producto de «Lo recibido»: lo guardado sin PC abierta (o con la hoja atorada)
 * vuelve a sacar sus etiquetas. En la PC salen ahí, una vez; en el teléfono se mandan a la PC de la misma persona.
 */
const DETALLE = {
  sucursal: '01', folio: '0001234', doc_date: '2026-12-15', proveedor_nombre: 'DULCES DEL NORTE',
  productos: [{ sku: 'PQ2', nombre: 'Bombón', unidad_pedida: 'CJA', cajas_recibidas: 30, kilos_recibidos: null }],
  fuera_de_oc: [],
} as unknown as OcParaRecibirDetalle;
const renglon = (id: string, cajas: number, estado: 'vigente' | 'anulada'): RenglonRecibido => ({
  id, sku: 'PQ2', nombre: `Bombón ${id}`, fuera_de_oc: false, cajas, sueltas: 0, kilos: null, estado,
  recibido_por: 'yo', recibido_at: '2026-12-17T15:00:00Z', anulada_por: estado === 'anulada' ? 'yo' : null,
  anulada_motivo: estado === 'anulada' ? 'error' : null, puede_anular: estado === 'vigente',
} as unknown as RenglonRecibido);
const RECIBIDO = {
  sucursal: '01', folio: '0001234', total: 3, tope: 200, has_more: false, recibiendo: [],
  renglones: [renglon('a', 30, 'vigente'), renglon('b', 0, 'vigente'), renglon('c', 5, 'anulada')],
} as unknown as LoRecibidoEnLaOcResponse;
const ETQ = Array.from({ length: 30 }, (_, i) => ({ numero: String(4000000001 + i) })) as unknown as EtiquetaCajaRecepcion[];
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('[PQ.112.13] Recibir camión — Etiquetas de lo recibido', () => {
  let fixture: ComponentFixture<AndenRecibirOcComponent>;
  let cmp: AndenRecibirOcComponent;
  let api: Record<string, ReturnType<typeof vi.fn>>;
  let canal: { pcs: ReturnType<typeof signal<number | null>>; etiquetas$: Subject<EtiquetasParaLaPc>; conectar: ReturnType<typeof vi.fn>; desconectar: ReturnType<typeof vi.fn> };
  let toast: { add: ReturnType<typeof vi.fn> };
  const botones = () => Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('button.ro-etq'));

  async function montar(conMouse: boolean, pcs: number): Promise<void> {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: conMouse && q.includes('fine'), media: q }));
    canal = { pcs: signal<number | null>(pcs), etiquetas$: new Subject(), conectar: vi.fn(), desconectar: vi.fn() };
    toast = { add: vi.fn() };
    api = {
      sucursales: vi.fn(() => of({ sucursales: [{ codigo: '01', nombre: 'Padre Hidalgo' }] })),
      ocs: vi.fn(() => of({ sucursal: '01', tope: 50, has_more: false, ocs: [] })),
      oc: vi.fn(() => of(DETALLE)),
      recibido: vi.fn(() => of(RECIBIDO)),
      etiquetas: vi.fn(() => of({ nombre: 'Bombón a', etiquetas: ETQ, pcs_imprimiendo: pcs } as EtiquetasDeLoRecibidoResponse)),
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
    cmp.abrirOc('0001234');
    await tick();
    fixture.detectChanges();
  }

  beforeEach(() => imprimir.mockReset());
  afterEach(() => { fixture?.destroy(); vi.unstubAllGlobals(); });

  it('⛔ sólo lo vigente con cajas lleva «Etiquetas»: lo anulado y lo que no tiene cajas, no', async () => {
    await montar(true, 1);
    expect(botones().length).toBe(1);
  });

  it('⭐ en la PC salen ahí, una vez: lo que vuelve por el canal con la misma llave no se imprime otra vez', async () => {
    await montar(true, 1);
    botones()[0].click();
    await tick();
    expect(api['etiquetas']).toHaveBeenCalledWith('a', expect.stringMatching(/^reimp-a-\d+$/));
    expect(imprimir).toHaveBeenCalledTimes(1);
    expect(imprimir.mock.calls[0][0]).toHaveLength(30);
    const llave = api['etiquetas'].mock.calls[0][1] as string;
    canal.etiquetas$.next({ request_key: llave, nombre: 'Bombón a', etiquetas: ETQ });
    expect(imprimir).toHaveBeenCalledTimes(1);
  });

  it('⭐ en el teléfono no imprime: las manda a su PC y lo dice', async () => {
    await montar(false, 1);
    await cmp.etiquetasDe(RECIBIDO.renglones[0]);
    expect(imprimir).not.toHaveBeenCalled();
    expect(toast.add).toHaveBeenCalledWith(expect.objectContaining({ severity: 'success', summary: 'Mandadas a tu PC' }));
  });

  it('⛔ en el teléfono sin PC abierta avisa que la abra', async () => {
    await montar(false, 0);
    await cmp.etiquetasDe(RECIBIDO.renglones[0]);
    expect(toast.add).toHaveBeenCalledWith(expect.objectContaining({ severity: 'warn', summary: 'Sin PC abierta' }));
  });

  it('⛔ el doble toque no las manda dos veces', async () => {
    await montar(true, 1);
    await Promise.all([cmp.etiquetasDe(RECIBIDO.renglones[0]), cmp.etiquetasDe(RECIBIDO.renglones[0])]);
    expect(api['etiquetas']).toHaveBeenCalledTimes(1);
  });
});
