/**
 * `[UB.VN.9]` El diálogo de la baja, MONTADO. La lógica pura ya se prueba aparte
 * (`ubicaciones-baja.logica.spec.ts`); acá va lo que esa prueba no puede ver:
 *
 *  - que la barra de «Volver a darlas de alta» exista de verdad en el DOM, con su botón. Es lo que
 *    costó el rediseño: el aviso iba a salir en un `p-toast`, y el `p-toast` de esta app NO pinta
 *    botones — habría prometido una acción invisible.
 *  - que el motivo del servidor llegue EN PALABRAS a la pantalla, y en particular los dos 409 que
 *    frenan la baja (con existencia, y existencia no medida).
 *  - que un segundo toque no mande la escritura dos veces.
 */
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { MessageService } from 'primeng/api';
import { Subject, of, throwError, type Observable } from 'rxjs';
import type { SetLocationEstadoBody, SetLocationEstadoResult } from '@megadulces/contracts';

import { UbicacionesBajaComponent } from './ubicaciones-baja.component';
import { AlmacenUbicacionesCatalogoService } from '../almacen-ubicaciones-catalogo.service';

const OK = (cambiadas: number, quitadas = 0): SetLocationEstadoResult => ({
  estado: 'baja', cambiadas, ya_estaban: 0, asignaciones_quitadas: quitadas, ubicaciones: [],
});

function montar(resp: (b: SetLocationEstadoBody) => Observable<SetLocationEstadoResult>) {
  const mandados: SetLocationEstadoBody[] = [];
  const svc = { setEstado: (b: SetLocationEstadoBody) => { mandados.push(b); return resp(b); } };
  const avisos: Array<Record<string, unknown>> = [];
  TestBed.configureTestingModule({
    imports: [UbicacionesBajaComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: AlmacenUbicacionesCatalogoService, useValue: svc },
      { provide: MessageService, useValue: { add: (m: Record<string, unknown>) => avisos.push(m) } },
    ],
  });
  const fx = TestBed.createComponent(UbicacionesBajaComponent);
  fx.componentRef.setInput('warehouseId', 'w1');
  fx.componentRef.setInput('alcance', { tipo: 'rack', rack: 'TA01' });
  fx.componentRef.setInput('ubicaciones', [
    { code: 'TA011', estado: 'activa', productos: 3 },
    { code: 'TA012', estado: 'activa', productos: 0 },
  ]);
  fx.detectChanges();
  return { fx, c: fx.componentInstance, mandados, avisos };
}

const txt = (fx: { nativeElement: HTMLElement }) => (fx.nativeElement.textContent ?? '').replace(/\s+/g, ' ');

describe('[UB.VN.9] el diálogo de la baja, montado', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('abre con la cuenta por delante y el botón apagado hasta que hay motivo', () => {
    const { c } = montar(() => of(OK(2)));
    expect(c.frase()).toContain('Se dan de baja 2 ubicaciones de el rack TA01');
    expect(c.falta()).toBe('Escribe por qué se dan de baja.');
    c.confirmar();
    expect(c.guardando()).toBe(false);
  });

  it('⛔ confirmar sin motivo NO manda nada al servidor', () => {
    const { c, mandados } = montar(() => of(OK(2)));
    c.confirmar();
    expect(mandados).toEqual([]);
  });

  it('con motivo manda la baja con confirmo y el rack, y NO manda bin_ids', () => {
    const { c, mandados } = montar(() => of(OK(2, 3)));
    c.motivo.set('No existe en el piso');
    c.confirmar();
    expect(mandados).toEqual([{ warehouse_id: 'w1', estado: 'baja', motivo: 'No existe en el piso', confirmo: true, racks: ['TA01'] }]);
  });

  it('⛔⛔ después de la baja, la BARRA con «Volver a darlas de alta» está en el DOM de verdad', () => {
    const { fx, c } = montar(() => of(OK(2, 3)));
    c.motivo.set('No existe en el piso');
    c.confirmar();
    fx.detectChanges();
    const barra = fx.nativeElement.querySelector('.ubb-bar') as HTMLElement | null;
    expect(barra).not.toBeNull();
    const boton = [...fx.nativeElement.querySelectorAll('.ubb-bar button')] as HTMLButtonElement[];
    expect(boton.some((b) => (b.textContent ?? '').includes('Volver a darlas de alta'))).toBe(true);
    // Y dice lo que NO devuelve: el rótulo no promete más de lo que hace.
    const enLaBarra = (barra?.textContent ?? '').replace(/\s+/g, ' ');
    expect(enLaBarra).toContain('3 productos se quedaron sin lugar');
    expect(enLaBarra).toContain('NO los devuelve');
  });

  it('el botón de la barra vuelve a dar de alta SIN motivo ni confirmo, y la barra se va', () => {
    const { fx, c, mandados } = montar(() => of(OK(2, 3)));
    c.motivo.set('No existe en el piso');
    c.confirmar();
    fx.detectChanges();
    (fx.nativeElement.querySelector('.ubb-bar button') as HTMLButtonElement).click();
    fx.detectChanges();
    expect(mandados[1]).toEqual({ warehouse_id: 'w1', estado: 'activa', racks: ['TA01'] });
    expect(fx.nativeElement.querySelector('.ubb-bar')).toBeNull();
  });

  it('⛔ sin asignaciones quitadas la barra NO amenaza con perder productos', () => {
    const { fx, c } = montar(() => of(OK(2, 0)));
    c.motivo.set('No existe en el piso');
    c.confirmar();
    fx.detectChanges();
    const barra = (fx.nativeElement.querySelector('.ubb-bar')?.textContent ?? '').replace(/\s+/g, ' ');
    expect(barra).toContain('No había producto asignado');
    expect(barra).not.toContain('sin lugar');
  });

  it('⛔⛔ el 409 con existencia llega EN PALABRAS a la pantalla, no como código', () => {
    const { fx, c } = montar(() => throwError(() => ({
      status: 409,
      error: { code: 'UBICACION_CON_EXISTENCIA', message: 'No se dan de baja: 2 productos asignados ahí tienen existencia (PALETA PAYASO, CHICLE BOLA). Búscalos y cámbialos de lugar primero.' },
    })));
    c.motivo.set('No existe en el piso');
    c.confirmar();
    fx.detectChanges();
    expect(c.error()).toContain('PALETA PAYASO');
    expect(txt(fx)).toContain('cámbialos de lugar primero');
    expect(txt(fx)).not.toContain('UBICACION_CON_EXISTENCIA');
    // Y no se ofrece deshacer algo que no pasó.
    expect(fx.nativeElement.querySelector('.ubb-bar')).toBeNull();
  });

  it('⛔ «no se pudo medir la existencia» también se dice, no se calla ni se trata como cero', () => {
    const { c } = montar(() => throwError(() => ({
      status: 409,
      error: { code: 'EXISTENCIA_NO_MEDIDA', message: 'No se pudo leer la existencia de los productos asignados; no se da de baja sin saberlo. Intenta en un momento.' },
    })));
    c.motivo.set('No existe en el piso');
    c.confirmar();
    expect(c.error()).toContain('no se da de baja sin saberlo');
  });

  it('el 403 nombra el permiso de ESTA acción, no el de inventario que diría el traductor común', () => {
    const a = montar(() => throwError(() => ({ status: 403 })));
    a.c.motivo.set('No existe en el piso'); a.c.confirmar();
    expect(a.c.error()).toContain('permiso de gestionar ubicaciones');
    expect(a.c.error()).not.toContain('asignar layout');
  });

  it('⛔ una petición que NO LLEGÓ no se reporta como falla del servidor: manda a revisar la red', () => {
    const a = montar(() => throwError(() => ({ status: 0 })));
    a.c.motivo.set('No existe en el piso'); a.c.confirmar();
    expect(a.c.error()).toContain('No hubo respuesta del servidor');
    expect(a.c.error()).toContain('conexión');
  });

  it('un 500 da el número para reportarlo, y nunca la palabra «Error» sola', () => {
    const a = montar(() => throwError(() => ({ status: 500, error: { message: 'Internal server error' } })));
    a.c.motivo.set('No existe en el piso'); a.c.confirmar();
    expect(a.c.error()).toContain('error 500');
    expect(a.c.error()).toContain('avisa a sistemas');
    expect(a.c.error()).not.toContain('Internal server error');
  });

  it('⛔ el doble toque NO manda la baja dos veces', () => {
    const lento = new Subject<SetLocationEstadoResult>();
    const { c, mandados } = montar(() => lento.asObservable());
    c.motivo.set('No existe en el piso');
    c.confirmar();
    c.confirmar();
    c.confirmar();
    expect(mandados.length).toBe(1);
    expect(c.guardando()).toBe(true);
    lento.next(OK(2)); lento.complete();
    expect(c.guardando()).toBe(false);
  });

  it('⛔ el doble toque tampoco repite el alta', () => {
    const lento = new Subject<SetLocationEstadoResult>();
    let n = 0;
    const { c, mandados } = montar(() => (n++ === 0 ? of(OK(2, 1)) : lento.asObservable()));
    c.motivo.set('No existe en el piso');
    c.confirmar();
    c.volverAAlta({ tipo: 'rack', rack: 'TA01' });
    c.volverAAlta({ tipo: 'rack', rack: 'TA01' });
    expect(mandados.length).toBe(2);
  });
});

/**
 * `[UB.VN.12]` El mismo diálogo, en modo ALTA. Lo que la lógica pura no puede ver: que el diálogo
 * montado cambie de cara, que mande `activa` SIN motivo ni confirmación, y que el texto que se va
 * a borrar llegue al DOM — porque es la última vez que alguien lo puede leer.
 */
describe('[UB.VN.12] el mismo diálogo, dando de ALTA', () => {
  afterEach(() => TestBed.resetTestingModule());

  function montarAlta(resp: (b: SetLocationEstadoBody) => Observable<SetLocationEstadoResult>) {
    const mandados: SetLocationEstadoBody[] = [];
    const svc = { setEstado: (b: SetLocationEstadoBody) => { mandados.push(b); return resp(b); } };
    const avisos: Array<Record<string, unknown>> = [];
    TestBed.configureTestingModule({
      imports: [UbicacionesBajaComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: AlmacenUbicacionesCatalogoService, useValue: svc },
        { provide: MessageService, useValue: { add: (m: Record<string, unknown>) => avisos.push(m) } },
      ],
    });
    const fx = TestBed.createComponent(UbicacionesBajaComponent);
    fx.componentRef.setInput('warehouseId', 'w1');
    fx.componentRef.setInput('accion', 'alta');
    fx.componentRef.setInput('alcance', { tipo: 'rack', rack: 'TH01' });
    fx.componentRef.setInput('ubicaciones', [
      { code: 'TH011', estado: 'baja', productos: 0, motivo_estado: 'MAL UBICADO' },
      { code: 'TH012', estado: 'baja', productos: 0, motivo_estado: 'porque no existe esta ubicación' },
    ]);
    fx.detectChanges();
    return { fx, c: fx.componentInstance, mandados, avisos };
  }

  it('el diálogo dice ALTA y su botón también, no el de la baja', () => {
    const { fx } = montarAlta(() => of(OK(2)));
    expect(txt(fx)).toContain('Dar de alta');
    expect(txt(fx)).not.toContain('Dar de baja');
  });

  it('⛔ nombra ENTERA cada razón que va a borrar: el servidor la pone en nulo y no hay historial', () => {
    const { fx } = montarAlta(() => of(OK(2)));
    const t = txt(fx);
    expect(t).toContain('MAL UBICADO');
    expect(t).toContain('porque no existe esta ubicación');
  });

  it('⛔ no pide motivo ni manda confirmo: el alta no los lleva', () => {
    const { c, mandados } = montarAlta(() => of(OK(2)));
    c.confirmarAlta();
    expect(mandados).toEqual([{ warehouse_id: 'w1', estado: 'activa', racks: ['TH01'] }]);
  });

  it('⛔ el segundo toque NO manda la escritura dos veces', () => {
    const pendiente = new Subject<SetLocationEstadoResult>();
    const { c, mandados } = montarAlta(() => pendiente.asObservable());
    c.confirmarAlta();
    c.confirmarAlta();
    expect(mandados.length).toBe(1);
  });

  it('⛔ con TODAS ya activas no manda nada: no se promete un cambio que no ocurre', () => {
    const { fx, c, mandados } = montarAlta(() => of(OK(0)));
    fx.componentRef.setInput('ubicaciones', [{ code: 'TH011', estado: 'activa', productos: 0 }]);
    fx.detectChanges();
    expect(c.faltaAlta()).toBe('No hay ninguna ubicación que dar de alta.');
    c.confirmarAlta();
    expect(mandados.length).toBe(0);
  });

  it('si el servidor dice que no, el porqué llega EN PALABRAS al diálogo y no se cierra en falso', () => {
    const { c } = montarAlta(() => throwError(() => ({ status: 403 })));
    c.confirmarAlta();
    expect(c.error()).toContain('permiso de gestionar ubicaciones');
    expect(c.guardando()).toBe(false);
  });
});
