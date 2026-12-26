import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { MessageService } from 'primeng/api';
import { Subject, of, throwError } from 'rxjs';
import type { EtiquetaCajaRecepcion, LecturaEnLaOc, LoRecibidoEnLaOcResponse, OcParaRecibirDetalle, RegistrarRecibidoRequest } from '@megadulces/contracts';
import { AndenRecibirOcComponent } from './anden-recibir-oc.component';
import { RecepcionOcService } from '../../recepcion-oc.service';
import { RecepcionEtiquetasSocketService } from '../../recepcion-etiquetas-socket.service';

const imprimir = vi.hoisted(() => vi.fn());
vi.mock('../../etiquetas-caja-impresion', () => ({ imprimirEtiquetasRecepcion: imprimir }));

/**
 * La lista de Padre Hidalgo del 2026-12-24, por la pantalla: escribir la fecha (12), corregirla sin volver a pasar las
 * cajas, antes y después de guardar (14), y recibir lo que no trae código ni caja (16).
 */
const DETALLE = {
  sucursal: '01', folio: '0001304', doc_date: '2026-12-23', proveedor_nombre: 'LUPITA', fuera_de_oc: [],
  productos: [
    { sku: '51016', nombre: 'Cuerito entero', unidad_pedida: 'CJA', cajas_recibidas: 0, kilos_recibidos: null },
    { sku: '83403', nombre: 'Papa Juanita', unidad_pedida: 'PZA', cajas_recibidas: 0, kilos_recibidos: null },
  ],
} as unknown as OcParaRecibirDetalle;
const RECIBIDO = {
  sucursal: '01', folio: '0001304', total: 3, tope: 200, has_more: false, recibiendo: [],
  renglones: [
    { id: 'a', nombre: 'Una fecha', cajas: 10, caducidades: [{ caducidad: '2027-04-30', cajas: 10 }], puede_anular: true },
    { id: 'b', nombre: 'Dos fechas', cajas: 5, caducidades: [{ caducidad: '2027-04-30', cajas: 3 }, { caducidad: null, cajas: 2 }], puede_anular: true },
    { id: 'c', nombre: 'De otra persona', cajas: 4, caducidades: [{ caducidad: '2027-04-30', cajas: 4 }], puede_anular: false },
  ].map((x) => ({ sku: x.id, fuera_de_oc: false, sueltas: 0, unidad_base: 'PAQ', kilos: null, estado: 'vigente', recibido_por: 'yo', recibido_at: '2026-12-24T15:00:00Z', anulada_por: null, anulada_motivo: null, ...x })),
} as unknown as LoRecibidoEnLaOcResponse;
const LECTURAS: Record<string, LecturaEnLaOc> = {
  '51016': { tipo: 'producto', sku: '51016', nombre: 'Cuerito entero', unidad_pedida: 'CJA', caja: { unidad: 'CJA', uxc: 15 }, unidad_base: 'PAQ', liga_pendiente: false, fuera_de_oc: false },
  '83403': { tipo: 'producto', sku: '83403', nombre: 'Papa Juanita', unidad_pedida: 'PZA', caja: null, unidad_base: 'PZA', liga_pendiente: false, fuera_de_oc: false },
};
const ETQ = [{ numero: '4000000001' }] as unknown as EtiquetaCajaRecepcion[];
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('Recibir compra — los puntos de Padre Hidalgo del 24 de diciembre', () => {
  let fixture: ComponentFixture<AndenRecibirOcComponent>;
  let cmp: AndenRecibirOcComponent;
  let api: Record<string, ReturnType<typeof vi.fn>>;
  const el = () => fixture.nativeElement as HTMLElement;
  const texto = () => (el().textContent ?? '').replace(/\s+/g, ' ');
  const boton = (t: string, raiz: ParentNode = el()) =>
    Array.from(raiz.querySelectorAll<HTMLButtonElement>('button')).find((b) => (b.textContent ?? '').replace(/\s+/g, ' ').includes(t));
  const pinta = async () => { await tick(); fixture.detectChanges(); };

  beforeEach(async () => {
    localStorage.clear();
    imprimir.mockClear();
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T18:00:00Z') });
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('fine'), media: q })); // la PC, que imprime
    api = {
      sucursales: vi.fn(() => of({ sucursales: [{ codigo: '01', nombre: 'Padre Hidalgo' }] })),
      ocs: vi.fn(() => of({ sucursal: '01', tope: 50, has_more: false, ocs: [] })),
      oc: vi.fn(() => of(DETALLE)),
      recibido: vi.fn(() => of(RECIBIDO)),
      cierre: vi.fn(() => of({ cierre: null, renglones: [], diferencias: [], vales: 0, vale: null })),
      leer: vi.fn((_f: string, _s: string, c: string) => of(LECTURAS[c])),
      producto: vi.fn((_f: string, _s: string, c: string) => of(LECTURAS[c])),
      registrar: vi.fn((_f: string, b: RegistrarRecibidoRequest) => of({
        recibido: { id: 'n', sku: b.sku, nombre: b.sku, fuera_de_oc: false, sueltas: b.sueltas ?? 0, kilos: null, estado: 'vigente' },
        cajas: b.cajas, etiquetas: [], repetido: false,
      })),
      corregirFecha: vi.fn(() => of({ nombre: 'Una fecha', etiquetas: ETQ, pcs_imprimiendo: 0 })),
    };
    await TestBed.configureTestingModule({
      imports: [AndenRecibirOcComponent],
      providers: [
        { provide: RecepcionOcService, useValue: api },
        { provide: RecepcionEtiquetasSocketService, useValue: { pcs: signal(1), etiquetas$: new Subject(), conectar: vi.fn(), desconectar: vi.fn() } },
        { provide: MessageService, useValue: { add: vi.fn() } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(AndenRecibirOcComponent);
    cmp = fixture.componentInstance;
    fixture.detectChanges();
    await tick();
    cmp.abrirOc('0001304');
    await pinta();
  });
  afterEach(() => { fixture.destroy(); vi.useRealTimers(); vi.unstubAllGlobals(); });

  const teclear = async (t: string, raiz: ParentNode = el()) => {
    const i = raiz.querySelector<HTMLInputElement>('app-campo-fecha input')!;
    i.value = t;
    i.dispatchEvent(new Event('input'));
    await pinta();
  };
  const tocar = async (nombre: string) => { boton(nombre)!.click(); await pinta(); await pinta(); };

  /** Como el lector: una tecla tras otra, sin pausa, y Enter. `campo` recibe el foco. */
  const disparar = async (codigo: string, i: HTMLInputElement) => {
    for (const n of codigo) {
      i.dispatchEvent(new InputEvent('beforeinput', { data: n, inputType: 'insertText' }));
      i.value += n;
      i.dispatchEvent(new InputEvent('input', { data: n }));
    }
    i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await pinta();
    await pinta();
  };
  const escanear = async (codigo: string) => { cmp.leerCodigo(codigo); await pinta(); await pinta(); };
  const sumarCaja = async () => { boton('Sumar caja')!.click(); await pinta(); };
  const meses = () => cmp.enCurso()?.cajas.map((c) => c.mes);

  it('⭐ 16 y 12: sin código se toca el producto, cada caja se suma con un toque y la fecha se escribe; va sin código al servidor', async () => {
    await tocar('Cuerito entero');
    expect(api['producto']).toHaveBeenCalledWith('0001304', '01', '51016'); // por su clave, no como código
    expect(meses()).toEqual([]);
    expect(el().querySelector('app-campo-fecha')).toBeNull(); // sin cajas, la fecha no es de nada
    await sumarCaja();
    await teclear('0827');
    await sumarCaja();
    expect(cmp.enCurso()?.cajas).toEqual([{ mes: '2027-08' }, { mes: '2027-08' }]);
    await cmp.guardar();
    expect(api['registrar'].mock.calls[0][1]).toMatchObject({
      sku: '51016', codigo_escaneado: null, conteo: 'escaneado',
      cajas: [{ consecutivo: 1, caducidad: '2027-08-31' }, { consecutivo: 2, caducidad: '2027-08-31' }],
    });
  });

  it('⭐ 16: el producto sin caja en Kepler no nace con «caja 1»: pide cuántas llegaron y se guarda', async () => {
    await tocar('Papa Juanita');
    expect(cmp.enCurso()?.cajas).toEqual([]);
    expect(texto()).toContain('No lleva etiqueta');
    expect(texto()).toContain('Piezas que llegaron');
    expect(el().querySelector('app-campo-fecha')).toBeNull();
    cmp.cambiarSueltas('24');
    await cmp.guardar();
    expect(api['registrar'].mock.calls[0][1]).toMatchObject({ sku: '83403', cajas: [], sueltas: 24 });
  });

  it('⭐ tocarlo y después escanearlo cuenta UNA caja; escaneado, tocarlo deja sumar la que no trae código', async () => {
    await tocar('Cuerito entero');
    await escanear('51016');
    expect(cmp.enCurso()?.cajas.length).toBe(1);
    expect(cmp.enCurso()?.codigo).toBe('51016');
    await tocar('Papa Juanita');
    boton('SKU 51016')!.click();
    await pinta();
    expect(cmp.enCurso()?.sku).toBe('51016');
    expect(cmp.enCurso()?.cajas.length).toBe(1);
    await sumarCaja();
    expect(cmp.enCurso()?.cajas.length).toBe(2);
  });

  it('CONTROL: lo que se escanea no ofrece «Sumar caja»', async () => {
    await escanear('51016');
    expect(cmp.enCurso()?.cajas.length).toBe(1);
    expect(boton('Sumar caja')).toBeUndefined();
  });

  it('⭐ 11: se escanea una y se escribe el total, aunque sean 5; el campo empieza vacío, con el foco, y dice que la cuenta', async () => {
    document.body.appendChild(el());
    await escanear('51016');
    await teclear('0827');
    boton('Escribir el total')!.click();
    await pinta();
    await pinta();
    const total = el().querySelector<HTMLInputElement>('input[data-campo="total"]')!;
    expect(total.value).toBe('');
    expect(document.activeElement).toBe(total);
    expect(texto()).toContain('Total de cajas, con la ya escaneada');
    await cmp.guardar(); // vacío no se guarda
    expect(api['registrar']).not.toHaveBeenCalled();
    total.value = '5';
    total.dispatchEvent(new Event('input'));
    await pinta();
    expect(boton('Guardar 5 cajas')!.disabled).toBe(false);
    await cmp.guardar();
    const b = api['registrar'].mock.calls[0][1];
    expect([b.conteo, b.cajas.length]).toEqual(['tecleado', 5]);
    expect(b.cajas.every((c: { caducidad: string }) => c.caducidad === '2027-08-31')).toBe(true);
  });

  it('«Lo recibido» dice cuáles se guardaron con el total escrito', async () => {
    expect(texto()).not.toContain('total escrito'); // CONTROL: escaneado, y lo de antes de que se guardara, no dicen nada
    const [a, b, c] = RECIBIDO.renglones;
    api['recibido'].mockReturnValue(of({ ...RECIBIDO, renglones: [{ ...a, conteo: 'tecleado' }, { ...b, conteo: 'escaneado' }, { ...c, conteo: null }] }));
    await cmp.cargarOc();
    await pinta();
    expect(texto().split('total escrito')).toHaveLength(2);
  });

  it('⛔ un total menor que lo escaneado lo dice y no guarda; lo escrito no se descarta sin preguntar', async () => {
    await escanear('51016');
    await teclear('0827');
    await escanear('51016');
    cmp.teclearTotal();
    cmp.cambiarTotal('1');
    await pinta();
    expect(texto()).toContain('Ya escaneaste 2 cajas: el total las incluye y no puede ser menor.');
    expect(boton('Guardar 2 cajas')!.disabled).toBe(true);
    await tocar('Papa Juanita');
    await tocar('Cuerito entero');
    cmp.descartar(false);
    expect(cmp.confirmandoDescarte()).toBe(true);
  });

  it('⭐ el lector con el foco en las piezas: cuenta la caja y no vuelve el código una cantidad', async () => {
    await escanear('51016');
    const piezas = el().querySelector<HTMLInputElement>('input[data-campo="sueltas"]')!;
    piezas.value = '3';
    piezas.dispatchEvent(new Event('input'));
    await disparar('51016', piezas);
    expect(cmp.enCurso()?.sueltas).toBe(3);
    expect(piezas.value).toBe('3');
    expect(cmp.enCurso()?.cajas.length).toBe(2);
  });

  it('⭐ el lector con el foco en la fecha: cuenta la caja y la fecha queda igual, aunque el código empiece como una (0827…)', async () => {
    await escanear('51016');
    LECTURAS['0827512345'] = LECTURAS['51016'];
    await disparar('0827512345', el().querySelector<HTMLInputElement>('app-campo-fecha input')!);
    await new Promise((r) => setTimeout(r, 200));
    fixture.detectChanges();
    expect(api['leer']).toHaveBeenLastCalledWith('0001304', '01', '0827512345');
    expect(meses()).toEqual([undefined, undefined]);
    expect(el().querySelector<HTMLInputElement>('app-campo-fecha input')!.value).toBe('');
  });

  it('⭐ lo recibido por piezas cuenta como recibido en la lista de la orden', async () => {
    expect(texto()).toContain('0 de 2 con algo recibido'); // CONTROL
    const [cuerito, papa] = DETALLE.productos;
    api['oc'].mockReturnValue(of({ ...DETALLE, productos: [cuerito, { ...papa, sueltas_recibidas: 24, unidad_base: 'PZA' }] }));
    await cmp.cargarOc();
    await pinta();
    expect(texto()).toContain('1 de 2 con algo recibido');
    expect(texto()).toContain('24 pz sin caja');
  });

  it('tocar una caja y escribir su fecha llena también las que faltaban; otra caja escaneada suelta la que se editaba', async () => {
    await escanear('51016');
    await escanear('51016');
    cmp.editarCaja(0);
    await pinta();
    await teclear('0827');
    expect(meses()).toEqual(['2027-08', '2027-08']);
    cmp.editarCaja(1);
    await escanear('51016');
    expect(cmp.cajaEditada()).toBeNull();
  });

  it('⭐ con la fecha a medio escribir no se guarda con la anterior', async () => {
    await escanear('51016');
    await teclear('0827');
    expect(cmp.motivoNoGuarda()).toBeNull(); // CONTROL
    await teclear('09/2');
    expect(cmp.motivoNoGuarda()).toBe('Termina de escribir la fecha.');
    expect(await cmp.guardar()).toBe(false);
    expect(api['registrar']).not.toHaveBeenCalled();
    await teclear('0825'); // ya pasó
    expect(cmp.motivoNoGuarda()).toBe('Termina de escribir la fecha.');
    await teclear('0927');
    expect(cmp.motivoNoGuarda()).toContain('ya escaneadas'); // y falta decir qué pasa con la primera
  });

  it('lo disparado mientras el servidor contesta se cuenta después; si la lectura pide algo, se dice que no se contó', async () => {
    const lento = new Subject<LecturaEnLaOc>();
    api['leer'].mockReturnValueOnce(lento);
    cmp.leerCodigo('51016');
    cmp.leerCodigo('51016');
    cmp.leerCodigo('51016');
    lento.next(LECTURAS['51016']);
    lento.complete();
    await pinta();
    await pinta();
    expect(cmp.enCurso()?.cajas.length).toBe(3);
    const otro = new Subject<LecturaEnLaOc>();
    api['leer'].mockReturnValueOnce(otro);
    cmp.leerCodigo('999999');
    cmp.leerCodigo('51016');
    otro.next({ tipo: 'desconocido', codigo: '999999' });
    otro.complete();
    await pinta();
    await pinta();
    expect(cmp.enCurso()?.cajas.length).toBe(3);
    expect(texto()).toContain('Otra lectura no se contó: pásala otra vez.');
  });

  it('⛔ si el primer código no se pudo leer, se dice junto al campo aunque no haya producto al frente', async () => {
    api['leer'].mockReturnValueOnce(throwError(() => ({ status: 0 })));
    await escanear('51016');
    expect(cmp.enCurso()).toBeNull();
    expect(el().querySelector('.ro-error')?.textContent).toBeTruthy();
  });

  it('⭐ 14, sin guardar: al cambiar la fecha pregunta por las cajas ya escaneadas, y sin contestar no se guarda', async () => {
    await escanear('51016');
    await teclear('0827');
    await escanear('51016');
    expect(boton('Cambiarlas')).toBeUndefined(); // CONTROL: con una sola fecha no se pregunta nada
    await teclear('0927');
    await escanear('51016'); // otra caja no se lleva la pregunta
    expect(meses()).toEqual(['2027-08', '2027-08', '2027-09']);
    expect(texto()).toContain('2 cajas ya escaneadas dicen AGO 27');
    expect(await cmp.guardar()).toBe(false);
    expect(api['registrar']).not.toHaveBeenCalled();
    boton('Cambiarlas a SEP 27')!.click();
    await pinta();
    expect(meses()).toEqual(['2027-09', '2027-09', '2027-09']);
    expect(boton('Cambiarlas')).toBeUndefined();
    expect(cmp.motivoNoGuarda()).toBeNull();
  });

  it('⭐ 14: «Dejarlas así» respeta dos fechas de verdad, y la siguiente pregunta no las vuelve a tocar', async () => {
    await escanear('51016');
    await teclear('0827');
    await escanear('51016');
    await teclear('0927');
    boton('Dejarlas así')!.click();
    await pinta();
    await escanear('51016');
    await teclear('1027');
    expect(texto()).toContain('1 caja ya escaneada dice SEP 27');
    boton('Cambiarla a OCT 27')!.click();
    await pinta();
    expect(meses()).toEqual(['2027-08', '2027-08', '2027-10']);
  });

  it('⭐ 14, ya guardado: «Corregir fecha» manda la que estaba y la correcta, e imprime una vez las etiquetas nuevas', async () => {
    cmp.pedirCorreccion(RECIBIDO.renglones[0]);
    fixture.detectChanges();
    expect(cmp.sePuedeCorregir()).toBe(false);
    cmp.fechaBuena.set('2027-04');
    expect(cmp.sePuedeCorregir()).toBe(false); // la misma fecha no es una corrección
    cmp.fechaBuena.set('2027-08');
    cmp.buenaAMedias.set(true); // se arrepintió y dejó otra a medio escribir
    expect(cmp.sePuedeCorregir()).toBe(false);
    cmp.buenaAMedias.set(false);
    await cmp.corregirFecha();
    expect(api['corregirFecha']).toHaveBeenCalledWith('a', expect.objectContaining({ de: '2027-04-30', a: '2027-08-31' }));
    expect(imprimir).toHaveBeenCalledTimes(1);
    expect(imprimir).toHaveBeenCalledWith(ETQ);
    expect(cmp.corrigiendo()).toBeNull();
  });

  it('con dos fechas en el renglón, primero se escoge cuál está mal; «sin caducidad» también se corrige', async () => {
    cmp.pedirCorreccion(RECIBIDO.renglones[1]);
    cmp.fechaBuena.set('2027-08');
    expect(cmp.sePuedeCorregir()).toBe(false);
    cmp.fechaMala.set(null);
    expect(cmp.sePuedeCorregir()).toBe(true);
    await cmp.corregirFecha();
    expect(api['corregirFecha']).toHaveBeenCalledWith('b', expect.objectContaining({ de: null, a: '2027-08-31' }));
  });

  it('⛔ si el servidor se niega, el diálogo sigue abierto con el motivo y no se imprime nada', async () => {
    api['corregirFecha'].mockReturnValue(throwError(() => ({ status: 409, error: { message: 'Ya no hay cajas con esa fecha: revisa la lista.' } })));
    cmp.pedirCorreccion(RECIBIDO.renglones[0]);
    cmp.fechaBuena.set('2027-08');
    await cmp.corregirFecha();
    expect(cmp.errorCorregir()).toContain('Ya no hay cajas');
    expect(cmp.corrigiendo()).not.toBeNull();
    expect(imprimir).not.toHaveBeenCalled();
  });

  it('lo recibido dice su caducidad, y sólo se corrige lo que esa persona puede cambiar', () => {
    expect(texto()).toContain('Caduca ABR 27');
    expect(texto()).toContain('3 cajas: ABR 27 · 2 cajas: Sin caducidad');
    expect(Array.from(el().querySelectorAll('button')).filter((b) => b.textContent?.includes('Corregir fecha') && b.classList.contains('ro-etq')).length).toBe(2);
  });
});
