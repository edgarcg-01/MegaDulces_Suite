import { TestBed } from '@angular/core/testing';
import { ConfirmationService, type Confirmation } from 'primeng/api';
import { of, throwError } from 'rxjs';
import type { PresaleRegisterOpenRequest, PresaleRegisterOpenResponse, PresaleRegisterStatus } from '@megadulces/contracts';
import { AlmacenPreventaService } from '../almacen-preventa.service';
import { CajaDeRutaComponent } from './caja-de-ruta.component';
import { errorDeAbrir, faltaEnCaptura, pesosDeTexto } from './caja-de-ruta.logica';

const cerrada: PresaleRegisterStatus = {
  branch: '01', branches: ['01'], register: 4, state: 'cerrada', opening: null, can_open: true, reasons: [],
  proposal: {
    cashiers: [{ code: 'CAJ1', name: 'CAJERA UNO', recent: true }, { code: 'CAJ2', name: 'CAJERA DOS', recent: false }],
    cashier_code: 'CAJ1', shift: '01', fund: 500, cash_warn: 50000, cash_max: 60000,
  },
};
const abierta: PresaleRegisterStatus = {
  ...cerrada, state: 'abierta_hoy', can_open: false, reasons: ['ya abierta'], proposal: null,
  opening: { number: 153, opened_on: '2026-12-17', opened_at: '07:01:09', cashier_code: 'CAJ1', cashier_name: 'CAJERA UNO' },
};

describe('[MCP.71] Caja de la ruta', () => {
  let estados: PresaleRegisterStatus[];
  let mandadas: PresaleRegisterOpenRequest[];
  let responde: () => PresaleRegisterOpenResponse;
  const pedidas: (string | null)[] = [];

  async function montar(...s: PresaleRegisterStatus[]) {
    estados = s;
    mandadas = [];
    pedidas.length = 0;
    TestBed.configureTestingModule({
      imports: [CajaDeRutaComponent],
      providers: [{
        provide: AlmacenPreventaService,
        useValue: {
          registerStatus: (b: string | null) => { pedidas.push(b); return of(estados.length > 1 ? estados.shift() : estados[0]); },
          registerOpen: (p: PresaleRegisterOpenRequest) => {
            mandadas.push(p);
            try { return of(responde()); } catch (e) { return throwError(() => e); }
          },
        },
      }],
    });
    const f = TestBed.createComponent(CajaDeRutaComponent);
    // Se confirma en el acto, para mirar qué se manda.
    const conf = f.debugElement.injector.get(ConfirmationService);
    const dichas: Confirmation[] = [];
    vi.spyOn(conf, 'confirm').mockImplementation((c) => { dichas.push(c); c.acceptEvent?.emit(); return conf; });
    f.detectChanges();
    await f.whenStable();
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    return { f, el, dichas, boton: () => el.querySelector<HTMLButtonElement>('button[type="submit"]'),
      volver: () => el.querySelector<HTMLButtonElement>('.cr-btn-2')!.click(), texto: () => (el.textContent ?? '').replace(/\s+/g, ' ') };
  }

  it('cerrada: propone todo, muestra el fondo y UN botón; confirma diciendo a quién y cuánto', async () => {
    responde = () => ({ status: 'abierta', branch: '01', register: 4, opening: 153, cashier_code: 'CAJ1', opened_at: '07:01:09' });
    const v = await montar(cerrada, abierta);
    expect(v.texto()).toContain('Fondo que le entregas: $500.00');
    expect(v.boton()?.disabled).toBe(false);
    v.boton()?.click();
    v.f.detectChanges();
    expect(v.dichas[0].message).toContain('CAJERA UNO · CAJ1');
    expect(v.dichas[0].message).toContain('$500.00');
    expect(v.dichas[0].defaultFocus).toBe('reject');
    expect(mandadas).toHaveLength(1);
    expect(mandadas[0]).toMatchObject({ branch: '01', register: 4, fund: 500, cashier_code: 'CAJ1', shift: '01', cash_warn: 50000, cash_max: 60000 });
    expect(mandadas[0].request_id).toMatch(/^[0-9a-f-]{36}$/);
    // Lo que queda a la vista sale de preguntarle otra vez a Kepler.
    expect(v.texto()).toContain('Caja 4 abierta: apertura 153');
    expect(v.texto()).toContain('cobra CAJERA UNO · desde las 07:01 del 17 dic · apertura 153');
    expect(v.boton()).toBeNull();
  });

  it('sin respuesta: no dice que no se abrió, y sólo tras volver a preguntar se puede repetir', async () => {
    responde = () => { throw { status: 0 }; };
    const v = await montar(cerrada);
    v.boton()?.click(); v.f.detectChanges();
    expect(v.texto()).toContain('No se sabe si la caja quedó abierta');
    expect(v.texto()).not.toContain('no se abrió');
    // Primero se vuelve a preguntar; abrir otra vez no está a la mano.
    expect(v.boton()).toBeNull();
    v.volver(); v.f.detectChanges();
    expect(v.texto()).toContain('sigue cerrada: puedes volver a abrirla');
    v.boton()?.click(); v.f.detectChanges();
    expect(mandadas).toHaveLength(2);
  });

  it('⭐ si no abrió, el reintento lleva lo que eligió, no lo propuesto', async () => {
    responde = () => ({ status: 'rechazada', branch: '01', reasons: ['Se está usando en Kepler'] });
    const v = await montar(cerrada);
    v.f.componentInstance.cambiar({ cajera: 'CAJ2', turno: '02', maximo: '70,000' });
    v.f.detectChanges();
    v.boton()?.click(); v.f.detectChanges();
    v.boton()?.click();
    expect(mandadas).toHaveLength(2);
    expect(mandadas[1]).toMatchObject({ cashier_code: 'CAJ2', shift: '02', cash_max: 70000 });
  });

  it('se perdió la respuesta pero sí abrió: queda lo que dice Kepler, sin el aviso de duda', async () => {
    responde = () => { throw { status: 0 }; };
    const v = await montar(cerrada, abierta);
    v.boton()?.click(); v.f.detectChanges();
    expect(v.texto()).not.toContain('No se sabe');
    expect(v.texto()).toContain('cobra CAJERA UNO');
  });

  it('abierta se puede volver a preguntar: después del corte ofrece el segundo turno', async () => {
    const v = await montar(abierta, cerrada);
    expect(v.boton()).toBeNull();
    v.volver(); v.f.detectChanges();
    expect(v.boton()?.textContent).toContain('Abrir caja 4');
  });

  it('rechazada: dice por qué, y el siguiente intento es otro', async () => {
    responde = () => ({ status: 'rechazada', branch: '01', reasons: ['El fondo cambió'] });
    const v = await montar(cerrada);
    v.boton()?.click(); v.f.detectChanges();
    expect(v.texto()).toContain('La caja no se abrió');
    expect(v.texto()).toContain('El fondo cambió');
    v.boton()?.click();
    expect(mandadas[1].request_id).not.toBe(mandadas[0].request_id);
  });

  it('sin cajera propuesta el botón está apagado y dice qué falta', async () => {
    const v = await montar({ ...cerrada, proposal: { ...cerrada.proposal!, cashier_code: null } });
    expect(v.boton()?.disabled).toBe(true);
    expect(v.texto()).toContain('Elige a la cajera');
  });

  it('la de ayer sin corte: lo dice y no ofrece abrir', async () => {
    const v = await montar({ ...abierta, state: 'abierta_otro_dia', reasons: ['Haz su corte en Kepler'], opening: { ...abierta.opening!, opened_on: '2026-12-16' } });
    expect(v.texto()).toContain('Falta el corte del 16 dic');
    expect(v.texto()).toContain('Haz su corte en Kepler');
    expect(v.boton()).toBeNull();
  });

  it('lo que nadie tocó se vuelve a proponer; el segundo turno del día se elige', async () => {
    const v = await montar(cerrada, { ...cerrada, proposal: { ...cerrada.proposal!, cashier_code: 'CAJ2', shift: null } });
    v.f.componentInstance.preguntar(true, false, true); v.f.detectChanges();
    expect(v.f.componentInstance.captura()).toMatchObject({ cajera: 'CAJ2', turno: '' });
    expect(v.boton()?.disabled).toBe(true);
    expect(v.texto()).toContain('elige cuál abres');
  });

  it('con varias sucursales pide elegir y pregunta por la elegida', async () => {
    const v = await montar({ ...cerrada, branch: null, branches: ['01', '05'], register: null, state: 'sin_caja', can_open: false, proposal: null, reasons: ['Elige la sucursal'] });
    expect(v.el.querySelector('#cr-suc, [inputid="cr-suc"]')).not.toBeNull();
    expect(v.boton()).toBeNull();
    estados = [{ ...cerrada, branch: '05', branches: ['05'] }];
    v.f.componentInstance.elegirSucursal('05');
    v.f.detectChanges();
    expect(pedidas).toEqual([null, '05']);
    // Y se puede cambiar: el selector sigue ahí con las dos.
    expect(v.f.componentInstance.sucursales()).toHaveLength(2);
    expect(v.el.querySelector('#cr-suc, [inputid="cr-suc"]')).not.toBeNull();
    expect(v.boton()).not.toBeNull();
  });

  it('el dinero tecleado: entiende comas de miles y no adivina «50,00»', () => {
    expect(['50,000', '$50000', '50000.5', '0', '1,234,567.89'].map(pesosDeTexto)).toEqual([50000, 50000, 50000.5, 0, 1234567.89]);
    expect(['50,00', '', '-1', '50.123', 'abc', '5,0000'].map(pesosDeTexto)).toEqual([null, null, null, null, null, null]);
    expect(faltaEnCaptura({ cajera: 'X', turno: '01', aviso: '70000', maximo: '60000' })).toContain('mayor');
  });

  it('un 403 sí se puede afirmar; un 500 no', () => {
    expect([errorDeAbrir({ status: 403 }).tono, errorDeAbrir({ status: 500 }).tono]).toEqual(['mal', 'duda']);
  });
});
