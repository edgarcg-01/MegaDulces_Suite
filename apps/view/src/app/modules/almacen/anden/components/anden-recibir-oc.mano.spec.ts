import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import type { LecturaEnLaOc, LoRecibidoEnLaOcResponse, OcParaRecibirDetalle, ProductoEnElVale, RegistrarRecibidoRequest, RegistrarRecibidoResponse } from '@megadulces/contracts';
import { CountFocusService } from '../../../../core/services/count-focus.service';
import { mesEnPalabras } from '../meses-para-tocar';
import { AndenRecibirOcComponent } from './anden-recibir-oc.component';
import { RecepcionOcService } from '../../recepcion-oc.service';

/**
 * `[PQ.112.13]` «Recibir compra» en el equipo de mano (Edgar, 2026-12-29: ver toda la información «sin necesidad de clic y scroll»).
 * Aquí se cuentan los toques y que el teclado de Android nunca se pida; el alto y el scroll se midieron en la N60.
 */
const cant = (cajas: number) => ({ cajas, sueltas: 0, kilos: null, base: cajas * 40 });
const enVale = (trae: number, falta: number): ProductoEnElVale => ({ trae: cant(trae), falta: cant(falta) });
const detalle = (chicle = 12, regaliz = 2): OcParaRecibirDetalle => ({
  sucursal: '01', folio: '0001234', doc_date: '2026-12-15', proveedor_nombre: 'DULCES DEL NORTE', vale: { folio: 'V-9' }, vales: 1, fuera_de_oc: [],
  productos: [
    { sku: 'PQ2', nombre: 'Chicle menta', unidad_pedida: 'CJA', cajas_recibidas: 12 - chicle, kilos_recibidos: null, unidad_base: 'PZA', vale: enVale(12, chicle) },
    { sku: 'PQ7', nombre: 'Regaliz rojo', unidad_pedida: 'CJA', cajas_recibidas: 2 - regaliz, kilos_recibidos: null, unidad_base: 'PZA', vale: enVale(2, regaliz) },
  ],
} as unknown as OcParaRecibirDetalle);
const lectura = (sku: string, nombre: string, cajas: number): LecturaEnLaOc => ({
  tipo: 'producto', sku, nombre, unidad_pedida: 'CJA', caja: { unidad: 'CJA', uxc: 40 }, unidad_base: 'PZA', liga_pendiente: false, fuera_de_oc: false,
  vale: { folio: 'V-9', ...enVale(cajas, cajas) },
});
const CHICLE = lectura('PQ2', 'Chicle menta', 12);
const REGALIZ = lectura('PQ7', 'Regaliz rojo', 2);
const NADA = { sucursal: '01', folio: '0001234', total: 0, tope: 200, has_more: false, recibiendo: [], renglones: [] } as unknown as LoRecibidoEnLaOcResponse;
const guardado = (p: RegistrarRecibidoRequest): RegistrarRecibidoResponse => ({
  recibido: { id: 'r3', sku: p.sku, nombre: p.sku === 'PQ2' ? 'Chicle menta' : 'Regaliz rojo', sueltas: 0, kilos: null, estado: 'vigente' },
  cajas: p.cajas.map(() => ({})), etiquetas: [], repetido: false,
} as unknown as RegistrarRecibidoResponse);
const tick = () => new Promise((r) => setTimeout(r, 0));
const ANIO = new Date().getFullYear() + 1;
const [UNO, DOS] = [`${ANIO}-08`, `${ANIO + 1}-02`];

describe('Recibir compra en el equipo de mano', () => {
  let fixture: ComponentFixture<AndenRecibirOcComponent>;
  let cmp: AndenRecibirOcComponent;
  let api: Record<string, ReturnType<typeof vi.fn>>;
  let toques = 0;
  const raiz = () => fixture.nativeElement as HTMLElement;
  const texto = () => (raiz().textContent ?? '').replace(/\s+/g, ' ');
  /** Lo que se ve: sin lo que sólo oye el lector de pantalla. */
  const visible = () => { const c = raiz().cloneNode(true) as HTMLElement; c.querySelectorAll('.ro-vivo').forEach((x) => x.remove()); return (c.textContent ?? '').replace(/\s+/g, ' '); };
  const ver = async () => { fixture.detectChanges(); await tick(); await tick(); fixture.detectChanges(); };
  const boton = (t: string) => Array.from(raiz().querySelectorAll('button')).find((b) => b.getAttribute('aria-label') === t || (b.textContent ?? '').replace(/\s+/g, ' ').trim() === t);
  const tocar = async (...ts: string[]) => {
    for (const t of ts) {
      const b = boton(t);
      if (!b || b.disabled) throw new Error(`No se puede tocar «${t}». Hay: ${Array.from(raiz().querySelectorAll('button')).map((x) => x.textContent?.trim()).join(' | ')}`);
      toques++;
      b.click();
      await ver();
    }
  };
  const pasar = async (codigo: string, n = 1) => { for (let i = 0; i < n; i++) { cmp.escaneo.set(codigo); await cmp.leer(); } await ver(); };
  const pedidos = () => api['registrar'].mock.calls.map((c) => c[1] as RegistrarRecibidoRequest);

  beforeEach(async () => {
    localStorage.clear();
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(pointer: coarse)', media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
    api = {
      sucursales: vi.fn(() => of({ sucursales: [{ codigo: '01', nombre: 'Padre Hidalgo' }] })),
      ocs: vi.fn(() => of({ sucursal: '01', tope: 50, has_more: false, ocs: [] })),
      oc: vi.fn(() => of(detalle())), recibido: vi.fn(() => of(NADA)),
      leer: vi.fn((_f: string, _s: string, codigo: string) => of(codigo === '7507' ? REGALIZ : CHICLE)),
      producto: vi.fn((_f: string, _s: string, sku: string) => of(sku === 'PQ7' ? REGALIZ : CHICLE)),
      registrar: vi.fn((_f: string, p: RegistrarRecibidoRequest) => of(guardado(p))),
      cierre: vi.fn(() => of({ cierre: null, renglones: [], diferencias: [], vales: 1, vale: null })),
    };
    await TestBed.configureTestingModule({ imports: [AndenRecibirOcComponent], providers: [{ provide: RecepcionOcService, useValue: api }] }).compileComponents();
    fixture = TestBed.createComponent(AndenRecibirOcComponent);
    cmp = fixture.componentInstance;
    fixture.componentRef.setInput('sucursalInicial', '01');
    await ver();
    cmp.abrirOc('0001234');
    await ver();
    toques = 0;
  });
  afterEach(() => { fixture.destroy(); vi.unstubAllGlobals(); });

  it('⭐ lo normal: escanear, tocar el mes y guardar. Dos toques y nada que teclear', async () => {
    await pasar('7502');
    // Todo lo que decide, a la vista: qué es, cuánto trae el vale y cuántas se van a guardar.
    for (const t of ['Chicle menta', 'Vale V-9: 12 cajas', 'Cajas que llegaron', 'Anota la caducidad']) expect(texto()).toContain(t);
    // El único campo es el del escaneo, y no pide el teclado de Android.
    const campos = Array.from(raiz().querySelectorAll('input, textarea'));
    expect(campos.map((c) => c.getAttribute('inputmode'))).toEqual(['none']);
    await tocar(mesEnPalabras(UNO));
    await tocar(Array.from(raiz().querySelectorAll('button')).find((b) => b.textContent?.includes('Guardar 12 cajas'))!.textContent!.trim());
    expect(toques).toBe(2);
    expect(pedidos()).toHaveLength(1);
    expect(pedidos()[0]).toMatchObject({ sku: 'PQ2', conteo: 'vale', vale: { folio: 'V-9', falta: 480 } });
    expect(pedidos()[0].cajas.map((c) => c.caducidad)).toEqual(Array(12).fill(`${UNO}-31`));
    expect(texto()).toContain('Guardado: 12 cajas de Chicle menta');
  });

  it('⭐ llegaron 11: un toque en − y dice cuánto va de menos', async () => {
    await pasar('7502');
    await tocar('Quitar 1. Cajas que llegaron');
    expect(texto()).toContain('1 caja menos que en el vale');
    await tocar(mesEnPalabras(UNO));
    await cmp.guardar();
    expect(pedidos()[0]).toMatchObject({ conteo: 'tecleado' });
    expect(pedidos()[0].cajas).toHaveLength(11);
  });

  it('con las teclas de la app, el primer número reemplaza al del vale', async () => {
    await pasar('7502');
    await tocar('Cajas que llegaron: 12. Cambiar', '1', '0', 'Listo');
    expect(cmp.enCurso()?.totalTecleado).toBe(10);
    expect(boton(mesEnPalabras(UNO))).toBeTruthy();
  });

  it('⭐ dos caducidades: 8 y 4, sin salir de la pantalla', async () => {
    await pasar('7502');
    await tocar(mesEnPalabras(UNO), 'Otra fecha', '8', 'Listo');
    expect(texto()).toContain('faltan 4');
    await tocar(mesEnPalabras(DOS));
    await cmp.guardar();
    expect(pedidos()[0].cajas.map((c) => c.caducidad?.slice(0, 7))).toEqual([...Array(8).fill(UNO), ...Array(4).fill(DOS)]);
  });

  it('⛔ 12 en la primera fecha no deja ninguna para la otra: lo dice y no reparte', async () => {
    await pasar('7502');
    await tocar(mesEnPalabras(UNO), 'Otra fecha', '1', '2', 'Listo');
    expect(texto()).toContain('Tienen que ser entre 1 y 11.');
    expect(cmp.enCurso()?.cajas).toHaveLength(0);
  });

  it('⛔ pasó 3 y el vale dice 12: se pregunta al guardar, y contestar guarda', async () => {
    await pasar('7502', 3);
    expect(texto()).not.toContain('¿Cuántas llegaron?');
    await tocar(mesEnPalabras(UNO));
    expect(await cmp.guardar()).toBe(false);
    await ver();
    expect(texto()).toContain('Pasaste 3 cajas por la pistola. ¿Cuántas llegaron?');
    expect(pedidos()).toHaveLength(0);
    // Lo que ya decía la pantalla va primero.
    expect(Array.from(raiz().querySelectorAll('.pt-q button')).map((b) => b.textContent?.trim())).toEqual(['Guardar 12 cajas', 'Guardar 3 cajas']);
    await tocar('Guardar 3 cajas');
    expect(pedidos()).toHaveLength(1);
    expect(pedidos()[0].cajas).toHaveLength(3);
  });

  it('⛔ con piezas sueltas en el vale, cada respuesta dice todo lo que guarda', async () => {
    const v = { cajas: 12, sueltas: 6, kilos: null, base: 486 };
    api['leer'].mockReturnValue(of({ ...CHICLE, vale: { folio: 'V-9', trae: v, falta: v } } as LecturaEnLaOc));
    api['oc'].mockReturnValue(of({ ...detalle(), productos: [{ ...detalle().productos[0], vale: { trae: v, falta: v } }] }));
    await pasar('7502', 3);
    await tocar(mesEnPalabras(UNO));
    await cmp.guardar();
    await ver();
    await tocar('Guardar 3 cajas y 6 pz');
    expect(pedidos()[0]).toMatchObject({ sueltas: 6 });
    expect(pedidos()[0].cajas).toHaveLength(3);
  });

  it('⛔ repartir en dos fechas una cantidad que no cuadra con la pistola: primero cuántas llegaron', async () => {
    await pasar('7502', 3);
    await tocar(mesEnPalabras(UNO), 'Otra fecha');
    // Aquí contestar no guarda, y el botón no lo promete.
    expect(texto()).toContain('Pasaste 3 cajas por la pistola. ¿Cuántas llegaron?');
    expect(boton('Guardar 12 cajas')).toBeFalsy();
    await tocar('12 cajas');
    expect(pedidos()).toHaveLength(0);
    expect(texto()).toContain('¿Cuántas cajas son');
    expect(texto()).not.toContain('¿Cuántas llegaron?');
    // A medio repartir tampoco se guarda con Enter.
    expect(await cmp.guardar()).toBe(false);
    expect(pedidos()).toHaveLength(0);
    await tocar('8', 'Listo', mesEnPalabras(DOS));
    await cmp.guardar();
    expect(pedidos()[0].cajas).toHaveLength(12);
  });

  it('⭐ tres caducidades: 6, 4 y 2', async () => {
    const TRES = `${ANIO + 1}-05`;
    await pasar('7502');
    await tocar(mesEnPalabras(UNO), 'Otra fecha', '6', 'Listo', mesEnPalabras(DOS), 'Otra fecha', '4', 'Listo', mesEnPalabras(TRES));
    expect(boton('Una sola fecha')).toBeTruthy();
    await cmp.guardar();
    expect(pedidos()[0].cajas.map((c) => c.caducidad?.slice(0, 7))).toEqual([...Array(6).fill(UNO), ...Array(4).fill(DOS), ...Array(2).fill(TRES)]);
  });

  it('⛔ cada caja que pasa se ve, aunque no mueva la cantidad', async () => {
    await pasar('7502');
    expect(texto()).not.toContain('por la pistola');
    await pasar('7502', 2);
    expect(texto()).toContain('3 cajas por la pistola');
    expect(cmp.enCurso()?.totalTecleado).toBe(12);
  });

  it('⛔ los kilos: otros que los del vale se guardan, y escanearlo otra vez lo dice', async () => {
    const v = { cajas: 0, sueltas: 0, kilos: 20, base: 20 };
    api['leer'].mockReturnValue(of({ ...CHICLE, unidad_base: 'KG', caja: null, vale: { folio: 'V-9', trae: v, falta: v } } as LecturaEnLaOc));
    await pasar('7502');
    await pasar('7502');
    expect(texto()).toContain('Ya está abierto: ajusta la cantidad.');
    await tocar('Quitar 1. Kilos que llegaron', 'Quitar 1. Kilos que llegaron');
    expect(texto()).not.toContain('Ya está abierto');
    await tocar('Guardar 18 kg');
    expect(pedidos()[0]).toMatchObject({ kilos: 18, cajas: [], conteo: 'tecleado' });
  });

  it('⛔ aparece otro vale con el producto abierto: no baja a 1 ni se guarda sin decir cuántas', async () => {
    await pasar('7502');
    await tocar(mesEnPalabras(UNO));
    api['oc'].mockReturnValue(of({ ...detalle(), vale: null, vales: 2, productos: detalle().productos.map((p) => ({ ...p, vale: null })) }));
    await cmp.cargarOc(true);
    await ver();
    expect(texto()).toContain('Esta compra tiene 2 vales en Kepler: cuenta lo que llegó.');
    expect(await cmp.guardar()).toBe(false);
    await ver();
    // Se confirma con un toque, o se escribe otra.
    await tocar('12 cajas');
    expect(await cmp.guardar()).toBe(true);
    expect(pedidos()[0]).toMatchObject({ vale: null, conteo: 'tecleado' });
    expect(pedidos()[0].cajas).toHaveLength(12);
  });

  it('⛔ se fue el vale y pasa las 9 que hay: se ven, y guarda 9', async () => {
    await pasar('7502');
    await tocar(mesEnPalabras(UNO));
    api['oc'].mockReturnValue(of({ ...detalle(), vale: null, vales: 0, productos: detalle().productos.map((p) => ({ ...p, vale: null })) }));
    await cmp.cargarOc(true);
    await pasar('7502', 8);
    expect(texto()).toContain('Pasaste 9 cajas por la pistola. ¿Cuántas llegaron?');
    await tocar('9 cajas');
    await pasar('7502');
    expect(await cmp.guardar()).toBe(true);
    expect(pedidos()[0].cajas).toHaveLength(10);
  });

  it('⛔ el error de antes no tapa lo que cambió después; el del rechazo que se acaba de recibir, sí se queda', async () => {
    const motivo = 'Ya se registró una parte de este producto: faltan 7 cajas. Revisa la cantidad.';
    api['registrar'].mockReturnValueOnce(throwError(() => ({ status: 409, error: { message: motivo } })));
    await pasar('7502');
    await tocar(mesEnPalabras(UNO));
    api['oc'].mockReturnValue(of(detalle(7)));
    await cmp.guardar();
    await ver();
    expect(visible()).toContain(motivo);
    api['oc'].mockReturnValue(of(detalle(4)));
    await cmp.cargarOc(true);
    await ver();
    expect(visible()).toContain('Cambió lo que falta: faltan 4 cajas.');
    expect(visible()).not.toContain('faltan 7 cajas');
  });

  it('⛔ «ya está abierto» tampoco tapa lo que cambió', async () => {
    const v = { cajas: 0, sueltas: 0, kilos: 20, base: 20 };
    const queda = { ...v, kilos: 15, base: 15 };
    api['leer'].mockReturnValue(of({ ...CHICLE, unidad_base: 'KG', caja: null, vale: { folio: 'V-9', trae: v, falta: v } } as LecturaEnLaOc));
    await pasar('7502', 2);
    api['oc'].mockReturnValue(of({ ...detalle(), productos: [{ ...detalle().productos[0], unidad_base: 'KG', vale: { trae: v, falta: queda } }] }));
    await cmp.cargarOc(true);
    await ver();
    expect(visible()).toContain('Cambió lo que falta');
    expect(visible()).not.toContain('Ya está abierto');
  });

  it('⛔ ya se registró completo: un solo mensaje, y dice qué hacer', async () => {
    const motivo = 'Este producto ya se registró completo: está en «Lo recibido». Si de verdad llegaron más, escribe cuántas.';
    api['registrar'].mockReturnValueOnce(throwError(() => ({ status: 409, error: { message: motivo } })));
    await pasar('7502');
    await tocar(mesEnPalabras(UNO));
    api['oc'].mockReturnValue(of(detalle(0)));
    await cmp.guardar();
    await ver();
    expect(texto()).toContain(motivo);
    expect(visible()).not.toContain('Ya se recibió completo: 12 cajas');
    await tocar('Agregar 1. Cajas que llegaron');
    expect(boton(`Guardar 1 caja · ${cmp.textoMes(UNO)}`)).toBeTruthy();
  });

  it('⛔ sin respuesta, otra caja no se cuenta: el envío se repite igual', async () => {
    api['registrar'].mockReturnValueOnce(throwError(() => ({ status: 0 })));
    await pasar('7502', 2);
    await tocar(mesEnPalabras(UNO), 'Cajas que llegaron: 12. Cambiar', '2', 'Listo');
    await cmp.guardar();
    await pasar('7502');
    expect(texto()).toContain('Esta caja no se contó. Guarda otra vez este producto y vuelve a pasarla.');
    await cmp.guardar();
    expect(pedidos()[1]).toEqual(pedidos()[0]);
  });

  it('⭐ al guardar con otro producto pendiente, también se ve que quedó guardado', async () => {
    await pasar('7507');
    await tocar(mesEnPalabras(UNO));
    await pasar('7502');
    await tocar(mesEnPalabras(UNO));
    await cmp.guardar();
    await ver();
    expect(cmp.enCurso()?.sku).toBe('PQ7');
    expect(visible()).toContain('Guardado: 12 cajas de Chicle menta');
    await tocar('Agregar 1. Cajas que llegaron');
    expect(visible()).not.toContain('Guardado:');
  });

  it('⭐ la lista dice que la cantidad es lo que falta; lo recibido que no viene en el vale no se confunde', async () => {
    expect(raiz().querySelector('.ro-cab')?.textContent).toContain('Faltan');
    const [chicle, regaliz] = detalle().productos;
    api['oc'].mockReturnValue(of({ ...detalle(), productos: [chicle, { ...regaliz, vale: null, cajas_recibidas: 3 }] }));
    await cmp.cargarOc(true);
    await ver();
    expect(Array.from(raiz().querySelectorAll('.ro-tocar .ro-prod-n')).map((x) => x.textContent?.trim())).toEqual(['12 cajas', 'Van 3 cajas']);
  });

  it('⛔ si el refresco solo falla, la lista lo dice; al volver, se quita', async () => {
    api['recibido'].mockReturnValueOnce(throwError(() => ({ status: 0 })));
    await cmp.cargarOc(true);
    await ver();
    expect(texto()).toContain('No se pudo actualizar: puede faltar lo que registraron otras personas.');
    await cmp.cargarOc(true);
    await ver();
    expect(texto()).not.toContain('No se pudo actualizar');
  });

  it('⛔ sin vale, borrar a 0 y volver a sumar va de uno en uno', async () => {
    api['leer'].mockReturnValue(of({ ...CHICLE, vale: null } as LecturaEnLaOc));
    api['oc'].mockReturnValue(of({ ...detalle(), vale: null, vales: 0, productos: detalle().productos.map((p) => ({ ...p, vale: null })) }));
    await cmp.cargarOc(true);
    await pasar('7502', 3);
    await tocar('Cajas que llegaron: 3. Cambiar', '0', 'Listo');
    const serie: string[] = [];
    for (let i = 0; i < 4; i++) { await tocar('Agregar 1. Cajas que llegaron'); serie.push(raiz().querySelector('.ct-n')!.textContent!.trim()); }
    expect(serie).toEqual(['1', '2', '3', '4']);
  });

  it('⭐ antes de cerrar: lo que no cuadra arriba, con su cuenta y lo que pasa después', async () => {
    const caja = { unidad: 'CJA', uxc: 40 };
    const x = (sku: string, recibido: number, en_vale: number) => ({ sku, nombre: sku, recibido, unidad_base: 'PZA', en_vale, unidad_vale: 'PZA', caja, cuadra: recibido === en_vale });
    api['cierre'].mockReturnValue(of({ sucursal: '01', folio: '0001234', cierre: null, escribe_la_suite: true, vale: { folio: 'V-9', estado: 'N' }, vales: 1, caducidad_mas_proxima: null,
      renglones: [x('CUADRA', 40, 40), x('FALTA', 440, 480)], diferencias: ['FALTA: el vale trae 480 PZA y se recibieron 440'] }));
    cmp.abrirCierre();
    await ver();
    const dlg = (document.querySelector('p-dialog .p-dialog, .p-dialog') as HTMLElement).textContent!.replace(/\s+/g, ' ');
    const orden = ['1 no cuadra · 1 cuadra', 'Después ya no se registra', 'FALTA', '11 cajas', 'Vale: 12 cajas', 'CUADRA'].map((t) => dlg.indexOf(t));
    expect(orden.every((n) => n >= 0)).toBe(true);
    expect(orden).toEqual([...orden].sort((a, b) => a - b));
  });

  it('⛔ lo que se escanea mientras se guarda no se pierde: se abre en cuanto termina', async () => {
    const lento = new Subject<RegistrarRecibidoResponse>();
    api['registrar'].mockReturnValueOnce(lento);
    await pasar('7502');
    await tocar(mesEnPalabras(UNO));
    const listo = cmp.guardar();
    await pasar('7507');
    expect(cmp.enCurso()?.sku).toBe('PQ2');
    lento.next(guardado(pedidos()[0]));
    lento.complete();
    await listo;
    await ver();
    expect(cmp.enCurso()).toMatchObject({ sku: 'PQ7', totalTecleado: 2, escaneadas: 1 });
  });

  it('⛔ no hubo respuesta: dice que se guarde otra vez y que lo escaneado mientras tanto se pase de nuevo', async () => {
    const lento = new Subject<RegistrarRecibidoResponse>();
    api['registrar'].mockReturnValueOnce(lento);
    await pasar('7502');
    await tocar(mesEnPalabras(UNO));
    const listo = cmp.guardar();
    await pasar('7507');
    lento.error({ status: 0 });
    expect(await listo).toBe(false);
    await ver();
    expect(texto()).toContain('No hubo respuesta: guarda otra vez. Si ya había quedado, no se repite. Otra lectura no se contó: pásala otra vez.');
    expect(await cmp.guardar()).toBe(true);
    expect(pedidos()[1]).toEqual(pedidos()[0]);
    await ver();
    expect(cmp.enCurso()).toBeNull();
  });

  it('⛔ el error de un producto no se queda pegado en el siguiente', async () => {
    api['registrar'].mockReturnValueOnce(throwError(() => ({ status: 400, error: { message: 'Esa fecha no va.' } })));
    await pasar('7502');
    await tocar(mesEnPalabras(UNO));
    await cmp.guardar();
    await ver();
    expect(texto()).toContain('Esa fecha no va.');
    await pasar('7507');
    expect(texto()).not.toContain('Esa fecha no va.');
    expect(boton('1 sin guardar')).toBeTruthy();
  });

  it('descartar se confirma, y «Seguir aquí» no pierde nada', async () => {
    await pasar('7502');
    await tocar(mesEnPalabras(UNO), 'Descartar');
    expect(texto()).toContain('Lo de este producto se pierde.');
    await tocar('Seguir aquí');
    expect(cmp.enCurso()?.mesPropuesto).toBe(UNO);
    await tocar('Descartar');
    await tocar('Descartar');
    expect(cmp.enCurso()).toBeNull();
  });

  it('⛔ «Cerrar recepción» no compite con lo que falta: sólo va al frente cuando ya no falta nada', async () => {
    api['recibido'].mockReturnValue(of({ ...NADA, total: 1, renglones: [{ id: 'r1', sku: 'PQ2', nombre: 'Chicle menta', cajas: 12, sueltas: 0, kilos: null, unidad_base: 'PZA', estado: 'vigente', caducidades: [], conteo: 'vale', recibido_por: 'x', recibido_at: '2026-12-29T18:00:00Z', puede_anular: true, fuera_de_oc: false }] } as unknown as LoRecibidoEnLaOcResponse));
    api['oc'].mockReturnValue(of(detalle(0, 2)));
    await cmp.cargarOc(true);
    await ver();
    expect(cmp.faltaDelVale()).toBe(true);
    api['oc'].mockReturnValue(of(detalle(0, 0)));
    await cmp.cargarOc(true);
    await ver();
    expect(cmp.faltaDelVale()).toBe(false);
  });

  it('usa toda la pantalla mientras se recibe, y la devuelve al salir', () => {
    const marco = TestBed.inject(CountFocusService);
    expect(marco.sinMarco()).toBe(true);
    fixture.destroy();
    expect(marco.sinMarco()).toBe(false);
  });
});
