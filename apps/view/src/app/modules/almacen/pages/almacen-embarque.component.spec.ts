import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { codigoDeBulto, folioDeEtiqueta, leerCodigoBulto, type EmbarqueCarga, type EmbarqueUnidad } from '@megadulces/contracts';
import { AlmacenEmbarqueComponent } from './almacen-embarque.component';
import { EmbarqueService } from '../embarque.service';
import { codigoEtiqueta } from '../checado-etiquetas';
import { estibaInicial, estibasDe, filtrarUnidades, leerCampo, textoPendiente, tonoDeAcomodo, tonoDeEscaneo } from './almacen-embarque.util';

/**
 * `[GP.15]` `[GP.ST.6]` La pantalla de embarque: lo que decide sin servidor, la etiqueta que lee (la MISMA que
 * imprime el checado) y su comportamiento en piso: foco, estiba, «Terminar carga» y sus estados.
 */

describe('[GP.ST.6] la etiqueta que se lee es la que imprime el checado', () => {
  it('⭐ codigoDeBulto (servidor) == codigoEtiqueta (impresión) para folios de todas las formas', () => {
    const pedidos = ['UD4001-0002840', 'UD4012-1234567', 'UD4001-99', 'UD4001-123456789', 'PD-42', 'X'];
    for (const p of pedidos) {
      for (const n of [1, 9, 12, 120, 9999]) {
        expect(codigoDeBulto(p, 'C', n)).toBe(codigoEtiqueta(p, 'C', n));
        expect(codigoDeBulto(p, 'P', n)).toBe(codigoEtiqueta(p, 'P', n));
        const l = leerCodigoBulto(codigoEtiqueta(p, 'P', n));
        expect(l.ok && l.folio).toBe(folioDeEtiqueta(p));
      }
    }
  });
});

describe('[GP.15] lo que la pantalla decide sola', () => {
  it('tono: contado = bien; ya estaba = aviso; lo demás = no se contó', () => {
    expect(tonoDeEscaneo('cargado')).toBe('bien');
    expect(tonoDeEscaneo('ya_cargado')).toBe('aviso');
    expect(tonoDeEscaneo('otra_unidad')).toBe('mal');
    expect(tonoDeEscaneo('estiba_invalida')).toBe('mal');
    expect(tonoDeAcomodo('movido')).toBe('bien');
    expect(tonoDeAcomodo('ya_estaba')).toBe('aviso');
    expect(tonoDeAcomodo('ya_cargado')).toBe('mal');
  });

  it('el campo distingue posición de bulto', () => {
    expect(leerCampo(' e3 ')).toEqual({ tipo: 'posicion', code: 'E03' });
    expect(leerCampo('000284020003')).toEqual({ tipo: 'bulto', codigo: '000284020003' });
    expect(leerCampo('   ')).toEqual({ tipo: 'vacio' });
  });

  it('estibas: del 1 al N; sin estibas, ninguna (nunca se inventan); la elegida se conserva si existe', () => {
    expect(estibasDe(4)).toEqual([1, 2, 3, 4]);
    expect(estibasDe(null)).toEqual([]);
    expect(estibasDe(0)).toEqual([]);
    expect(estibaInicial(3, 4)).toBe(3);
    expect(estibaInicial(5, 4)).toBeNull();
    expect(estibaInicial(null, 1)).toBe(1);
  });

  it('lo pendiente se dice con palabras', () => {
    expect(textoPendiente({ cargados: 0, total_bultos: 0, pedidos: [] })).toBe('Sin pedidos asignados');
    expect(textoPendiente({ cargados: 11, total_bultos: 12, pedidos: [{} as never] })).toBe('Falta 1 bulto');
    expect(textoPendiente({ cargados: 12, total_bultos: 12, pedidos: [{} as never] })).toBe('Todo arriba');
  });

  it('busca la unidad por número o placa', () => {
    const u = [{ etiqueta: '12 · ABC1234', placa: 'ABC1234', economico: '12', kepler_code: '00012' }, { etiqueta: 'XYZ9', placa: 'XYZ9', economico: null, kepler_code: null }] as EmbarqueUnidad[];
    expect(filtrarUnidades(u, 'abc').map((x) => x.placa)).toEqual(['ABC1234']);
    expect(filtrarUnidades(u, '')).toHaveLength(2);
  });
});

const UNIDAD: EmbarqueUnidad = { id: 'v1', etiqueta: '12 · ABC1234', placa: 'ABC1234', economico: '12', kepler_code: '00012', estibas: 4, carga_abierta: null };
const P = 'UD4001-0002840';
function carga(cargados: boolean[], extra: Partial<EmbarqueCarga> = {}): EmbarqueCarga {
  const total = cargados.length;
  const n = cargados.filter(Boolean).length;
  return {
    id: 'L1', status: 'abierta', warehouse_id: 'w-01', unidad: { id: 'v1', etiqueta: '12 · ABC1234', estibas: 4, kepler_code: '00012' },
    abierta_por: 'Almacén', abierta_at: new Date().toISOString(), terminada_at: null,
    pedidos: [{
      load_order_id: 'lo1', check_id: 'c1', order_code: P, destino: 'Abarrotes de prueba', parada: null, ruta: null, parada_fuente: 'no_medido',
      bultos: cargados.map((c, i) => ({ tipo: 'C', numero: i + 1, n: i + 1, total, codigo: codigoDeBulto(P, 'C', i + 1), etiqueta: `${i + 1}/${total}`, cargado: c, estiba: c ? 2 : null, posicion: null })),
      cargados: n, total, completo: n === total, cargado_at: null,
    }],
    total_bultos: total, cargados: n, puede_terminar: n === total,
    faltan: n === total ? [] : [`${P}: ${cargados.map((c, i) => (c ? null : `${i + 1}/${total}`)).filter(Boolean).join(', ')}`],
    recientes: [], ...extra,
  };
}

describe('[GP.15] [GP.ST.6] la pantalla en piso', () => {
  let fix: ComponentFixture<AlmacenEmbarqueComponent>;
  let api: Record<string, ReturnType<typeof vi.fn>>;
  const el = (): HTMLElement => fix.nativeElement as HTMLElement;
  const texto = (): string => el().textContent?.replace(/\s+/g, ' ') ?? '';
  const render = (): void => fix.detectChanges();
  const boton = (label: string): HTMLButtonElement | undefined =>
    [...el().querySelectorAll('button')].find((b) => b.textContent?.replace(/\s+/g, ' ').trim() === label) as HTMLButtonElement | undefined;

  async function montar(over: Record<string, ReturnType<typeof vi.fn>> = {}): Promise<void> {
    api = {
      almacenes: vi.fn(() => of([{ id: 'w-01', code: '01', nombre: 'Padre Hidalgo' }])),
      unidades: vi.fn(() => of({ warehouse: { id: 'w-01', code: '01', nombre: 'Padre Hidalgo' }, unidades: [UNIDAD] })),
      abrirCarga: vi.fn(() => of(carga([true, false]))),
      escanear: vi.fn(() => of({ resultado: 'cargado', mensaje: `2/2 de ${P} → estiba 2.`, pedido_completo: P, carretas_liberadas: ['C07'], carga: carga([true, true]) })),
      terminar: vi.fn(() => of(carga([true, true], { status: 'terminada', puede_terminar: false }))),
      ...over,
    };
    await TestBed.configureTestingModule({
      imports: [AlmacenEmbarqueComponent],
      providers: [{ provide: EmbarqueService, useValue: api }],
    }).compileComponents();
    fix = TestBed.createComponent(AlmacenEmbarqueComponent);
    render();
    await fix.whenStable();
    render();
  }

  function escanear(code: string): void {
    const input = el().querySelector('#em-codigo') as HTMLInputElement;
    input.value = code;
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    render();
  }

  afterEach(() => TestBed.resetTestingModule());

  it('con una sola sucursal, la nombra y muestra las unidades', async () => {
    await montar();
    expect(texto()).toContain('Padre Hidalgo');
    expect(texto()).toContain('12 · ABC1234');
    expect(texto()).toContain('4 estibas');
  });

  it('⭐ GP.ST.6: con un bulto pendiente «Terminar carga» no se habilita y dice cuál falta', async () => {
    await montar();
    boton('12 · ABC1234 4 estibas')!.click();
    render();
    expect(texto()).toContain('1 de 2 bultos arriba');
    expect(boton('Terminar carga')!.disabled).toBe(true);
    expect(texto()).toContain(`${P}: 2/2`);
  });

  it('⭐ escanear manda el código con la estiba elegida, dice la respuesta y habilita terminar al completar', async () => {
    await montar();
    boton('12 · ABC1234 4 estibas')!.click();
    render();
    boton('2')!.click();
    render();
    escanear(' ' + codigoDeBulto(P, 'C', 2) + ' ');
    expect(api['escanear']).toHaveBeenCalledWith('L1', codigoDeBulto(P, 'C', 2), 2);
    expect(texto()).toContain('Listo.');
    expect(boton('Terminar carga')!.disabled).toBe(false);
    boton('Terminar carga')!.click();
    render();
    expect(api['terminar']).toHaveBeenCalledTimes(1);
    expect(texto()).toContain('Carga terminada');
  });

  it('NEGATIVA: lo que el servidor no cuenta se dice como «No se contó», no como listo', async () => {
    await montar({
      escanear: vi.fn(() => of({ resultado: 'otra_unidad', mensaje: 'Este bulto es de otro pedido, que va en la unidad 7. No se sube aquí.', pedido_completo: null, carretas_liberadas: [], carga: carga([true, false]) })),
    });
    boton('12 · ABC1234 4 estibas')!.click();
    render();
    escanear(codigoDeBulto('UD4001-0000001', 'C', 1));
    expect(texto()).toContain('No se contó.');
    expect(texto()).not.toContain('Listo.');
    expect(boton('Terminar carga')!.disabled).toBe(true);
  });

  it('NEGATIVA: dos Enter seguidos mientras responde el servidor mandan UN escaneo', async () => {
    let responder: ((v: unknown) => void) | null = null;
    await montar({ escanear: vi.fn(() => ({ subscribe: (o: { next: (v: unknown) => void }) => { responder = o.next; } })) });
    boton('12 · ABC1234 4 estibas')!.click();
    render();
    escanear(codigoDeBulto(P, 'C', 2));
    escanear(codigoDeBulto(P, 'C', 2));
    expect(api['escanear']).toHaveBeenCalledTimes(1);
    expect(responder).not.toBeNull();
  });

  it('estados: sin permiso no se pinta como «sin sucursal»; un error ofrece reintentar', async () => {
    await montar({ almacenes: vi.fn(() => throwError(() => ({ status: 403 }))) });
    expect(texto()).toContain('No tienes permiso para cargar unidades');
    TestBed.resetTestingModule();
    await montar({ almacenes: vi.fn(() => throwError(() => ({ status: 0 }))) });
    expect(texto()).toContain('No se pudieron cargar tus sucursales');
    expect(boton('Reintentar')).toBeTruthy();
  });

  it('una unidad sin estibas pide cuántas tiene, sin botones de estiba inventados', async () => {
    await montar({ abrirCarga: vi.fn(() => of(carga([false], { unidad: { id: 'v1', etiqueta: '12 · ABC1234', estibas: null, kepler_code: null } }))) });
    boton('12 · ABC1234 4 estibas')!.click();
    render();
    expect(texto()).toContain('¿Cuántas estibas tiene esta unidad?');
    expect(el().querySelectorAll('.em-estiba').length).toBe(0);
  });
});
