import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { ColaDeDeposito, DepositoPorIdentificarDto, RespuestaDePersona } from '@megadulces/contracts';

import { DeQuienEsDepositoComponent } from './de-quien-es-deposito.component';

/** `[CSU.51]` R1 — **¿De quién es?**: qué se puede contestar, qué falta y qué se manda. Nombres, cuentas y cifras inventados. */
const deposito = (x: Partial<DepositoPorIdentificarDto> = {}): DepositoPorIdentificarDto => ({
  id: 'a', banco: 'BBVA', cuenta: '1111', fecha: '2026-11-20', importe: 1000, como_entro: 'Efectivo en ventanilla', referencia: '77', dice: null, texto: 'DEPOSITO EN EFECTIVO', cola: 'tiendas',
  puede_ser_de_otro: false, pista: null, pasado: null, ...x,
});
const DULCERIA = { sucursal: '03', cliente: 'C001', nombre: 'Dulcería Inventada' };
const ABARROTES = { sucursal: '06', cliente: 'C001', nombre: 'Abarrotes de Ejemplo' };

function montar(x: { depositos?: DepositoPorIdentificarDto[]; lista?: ColaDeDeposito; colas?: ColaDeDeposito[]; corrige?: unknown } = {}) {
  TestBed.configureTestingModule({ imports: [DeQuienEsDepositoComponent], providers: [provideHttpClient(), provideHttpClientTesting()] });
  const f = TestBed.createComponent(DeQuienEsDepositoComponent), c = f.componentInstance;
  const poner = (k: string, v: unknown) => { f.componentRef.setInput(k, v); f.detectChanges(); };
  f.componentRef.setInput('lista', x.lista ?? 'tiendas');
  f.componentRef.setInput('colas', x.colas ?? ['tiendas']);
  f.componentRef.setInput('sucursales', ['06', '00', '03']);
  f.componentRef.setInput('corrige', x.corrige ?? null);
  poner('depositos', x.depositos ?? [deposito()]);
  const enviados: RespuestaDePersona[] = [], pasados: unknown[] = [];
  c.identificar.subscribe((r) => enviados.push(r));
  c.pasar.subscribe((p) => pasados.push(p));
  const el = f.nativeElement as HTMLElement;
  return { f, c, poner, enviados, pasados, el, texto: () => (el.textContent ?? '').replace(/\s+/g, ' '), http: TestBed.inject(HttpTestingController) };
}

describe('[CSU.51] ¿De quién es?, una sucursal', () => {
  it('no manda nada hasta tener sucursal y día, y dice cuál falta', () => {
    const { c, enviados, el, f } = montar();
    const boton = () => el.querySelector<HTMLButtonElement>('button[type=submit]');
    expect([c.falta(), boton()?.disabled]).toEqual(['Elige la sucursal y el día de la venta', true]);
    c.enviar();
    c.sucursal.set('06');
    expect(c.falta()).toBe('Elige el día de la venta');
    c.enviar();
    expect(enviados).toEqual([]);
    c.dia.set('2026-11-19');
    f.detectChanges();
    expect([c.falta(), boton()?.disabled, c.boton()]).toEqual([null, false, 'Identificar (1)']);
    c.enviar();
    expect(enviados).toEqual([{ tipo: 'tienda', sucursal: '06', dias: [{ dia_venta: '2026-11-19' }] }]);
  });

  it('conserva la sucursal y el día al siguiente clic, y suelta el día si cambia la fecha del depósito', () => {
    const { c, poner } = montar();
    c.sucursal.set('06');
    c.dia.set('2026-11-19');
    poner('depositos', []);
    poner('depositos', [deposito({ id: 'b' })]);
    expect([c.sucursal(), c.dia(), c.tocado()]).toEqual(['06', '2026-11-19', false]);
    poner('depositos', [deposito({ id: 'c', fecha: '2026-11-23' })]);
    expect([c.sucursal(), c.dia()]).toEqual(['06', null]);
  });

  it('un depósito de varios días se reparte: el último renglón lleva lo que falta, y no se envía si no suma', () => {
    const { c, enviados } = montar();
    c.sucursal.set('03');
    c.dia.set('2026-11-19');
    c.repartir();
    const campo = document.createElement('input');
    campo.value = '$600';
    c.escribirImporte(0, campo);
    expect([campo.value, c.renglones()?.[1].importe, c.textoFalta()]).toEqual(['600.00', '400.00', 'Suma completa']);
    expect(c.falta()).toBe('Elige cada día de venta');
    c.ponerRenglon(1, { dia: '2026-11-18' });
    c.enviar();
    expect(enviados).toEqual([{ tipo: 'tienda', sucursal: '03', dias: [{ dia_venta: '2026-11-19', importe: 600 }, { dia_venta: '2026-11-18', importe: 400 }] }]);
    campo.value = '300';
    c.escribirImporte(1, campo);
    expect([c.textoFalta(), c.falta()]).toEqual(['Faltan $100.00', 'Los importes tienen que sumar el depósito']);
    c.enviar();
    expect(enviados.length).toBe(1);
  });

  it('marcar otro depósito no borra el reparto: al quedar solo otra vez, regresa; en otro depósito no aparece', () => {
    const { c, poner } = montar(), a = deposito(), b = deposito({ id: 'b' });
    expect(c.aMedias()).toBe(false);
    c.sucursal.set('03');
    c.dia.set('2026-11-19');
    // Elegir sucursal y día es un clic: salir no pregunta. Repartir sí.
    expect(c.aMedias()).toBe(false);
    c.repartir();
    c.ponerRenglon(0, { importe: '600.00', tocado: true });
    expect(c.aMedias()).toBe(true);
    poner('depositos', [a, b]);
    expect([c.renglones(), c.aMedias()]).toEqual([null, false]);
    poner('depositos', []);
    expect(c.aMedias()).toBe(false);
    poner('depositos', [b]);
    expect(c.renglones()).toBeNull();
    poner('depositos', [a]);
    expect(c.renglones()?.map((r) => r.importe)).toEqual(['600.00', '400.00']);
  });

  it('con varios depósitos la venta es de un solo día: no ofrece repartir', () => {
    const { texto, poner } = montar();
    expect(texto()).toMatch(/Son varios días de venta/);
    poner('depositos', [deposito(), deposito({ id: 'b', cuenta: '2222', importe: 0.1 })]);
    expect(texto()).not.toMatch(/Son varios días de venta/);
    expect(texto()).toMatch(/\$1,000\.10 ?2 depósitos de 2 cuentas/);
  });
});

describe('[CSU.51] ¿De quién es?, un cliente', () => {
  const conPista = deposito({ cola: 'telemarketing', pista: { texto: 'C001', clientes: [DULCERIA, ABARROTES] } });

  it('la clave que es de dos clientes se pregunta; no se elige sola', () => {
    const { c, texto, enviados, f } = montar({ depositos: [conPista], lista: 'telemarketing', colas: ['telemarketing'] });
    expect([c.tipo(), c.cliente(), c.falta()]).toEqual(['cliente', null, 'Elige el cliente']);
    expect(texto()).toMatch(/La clave C001 es de dos clientes.*Dulcería Inventada.*Abarrotes de Ejemplo/);
    c.cliente.set(ABARROTES);
    f.detectChanges();
    c.enviar();
    expect(enviados).toEqual([{ tipo: 'cliente', sucursal: '06', cliente: 'C001' }]);
  });

  it('el cliente no pasa al siguiente depósito', () => {
    const { c, poner } = montar({ depositos: [conPista], lista: 'telemarketing', colas: ['telemarketing'] });
    c.cliente.set(DULCERIA);
    poner('depositos', [conPista, deposito({ id: 'b', cola: 'telemarketing' })]);
    expect(c.cliente()).toEqual(DULCERIA);
    poner('depositos', [deposito({ id: 'c', cola: 'telemarketing' })]);
    expect(c.cliente()).toBeNull();
  });

  it('busca al dejar de teclear, y un fallo se dice: no es «ninguno»', () => {
    vi.useFakeTimers();
    try {
      const { c, f, http, texto } = montar({ depositos: [deposito({ cola: 'telemarketing' })], lista: 'telemarketing', colas: ['telemarketing'] });
      const buscar = (q: string) => { c.q.set(q); f.detectChanges(); vi.advanceTimersByTime(350); return http.expectOne((r) => r.url.endsWith('/customers') && r.params.get('q') === q); };
      buscar('dulc').flush([DULCERIA]);
      f.detectChanges();
      expect(c.opciones()).toEqual([DULCERIA]);
      buscar('nadie').flush([]);
      f.detectChanges();
      expect(texto()).toMatch(/Ningún cliente con ese nombre o clave/);
      // Si la búsqueda topó, se dice: el que falta no es que no exista.
      buscar('abarrotes').flush(Array.from({ length: 20 }, (_, i) => ({ sucursal: '03', cliente: `C1${i}`, nombre: `Abarrotes ${i}` })));
      expect(c.avisoBusqueda()).toBe('Se ven 20. Si no está, escribe más del nombre.');
      buscar('otro').flush({ message: 'x' }, { status: 500, statusText: 'x' });
      f.detectChanges();
      expect(c.avisoBusqueda()).not.toMatch(/Ningún cliente/);
      expect(c.avisoBusqueda()).not.toBe('');
      // Con una letra no se busca.
      c.q.set('a'); f.detectChanges(); vi.advanceTimersByTime(350);
      http.verify();
    } finally { vi.useRealTimers(); }
  });
});

describe('[CSU.51] ¿De quién es?, lo que no le toca', () => {
  it('quien sólo tiene sucursales puede pasarlo con una nota, no contestarlo', () => {
    const { c, f, enviados, pasados, texto } = montar();
    c.tipo.set('cliente');
    c.escribirNota('  Es de la dulcería  ');
    f.detectChanges();
    expect([c.puede(), c.boton(), c.falta()]).toEqual([false, 'Pasar a telemarketing', null]);
    expect(texto()).not.toMatch(/Nombre o clave/);
    c.enviar();
    expect([enviados, pasados]).toEqual([[], [{ a: 'telemarketing', nota: 'Es de la dulcería' }]]);
  });

  it('la nota sigue ahí al agregar un depósito o al soltarlos y volver a marcarlos; en otros depósitos no', () => {
    const { c, poner } = montar(), a = deposito(), b = deposito({ id: 'b' });
    c.tipo.set('cliente');
    c.escribirNota('Es de la dulcería');
    expect(c.aMedias()).toBe(true);
    poner('depositos', [a, b]);
    expect(c.nota()).toBe('Es de la dulcería');
    poner('depositos', []);
    expect(c.aMedias()).toBe(false);
    poner('depositos', [a]);
    expect(c.nota()).toBe('Es de la dulcería');
    poner('depositos', [deposito({ id: 'z' })]);
    expect(c.nota()).toBe('');
  });

  it('Tesorería contesta de todo, y también puede pasarlo a quien sí sabe', () => {
    const { c } = montar({ lista: 'tesoreria', colas: ['tiendas', 'telemarketing', 'tesoreria'] });
    expect([c.tipo(), c.puede(), c.otraLista()]).toEqual(['no_es_venta', true, null]);
    c.tipo.set('tienda');
    expect([c.puede(), c.otraLista()]).toEqual([true, 'tiendas']);
  });

  it('el motivo no pasa al siguiente depósito', () => {
    const { c, poner, enviados } = montar({ lista: 'tesoreria', colas: ['tiendas', 'telemarketing', 'tesoreria'] });
    c.motivo.set('prestamo_recibido');
    c.enviar();
    expect(enviados).toEqual([{ tipo: 'no_es_venta', categoria: 'prestamo_recibido' }]);
    poner('depositos', [deposito({ id: 'z' })]);
    expect([c.motivo(), c.falta()]).toEqual([null, 'Elige qué es']);
  });
});

describe('[CSU.51] ¿De quién es?, al corregir', () => {
  it('abre con lo que hoy dice, no ofrece lo que no le toca y no se pasa a nadie', () => {
    const destino = { tipo: 'tienda', partes: [{ sucursal: '03', dia_venta: '2026-11-19', importe: 1000 }], dias_posibles: [] };
    const { c, texto } = montar({ corrige: { destino, cliente_nombre: null } });
    expect([c.tipo(), c.sucursal(), c.dia(), c.boton(), c.falta(), c.tocado()]).toEqual(['tienda', '03', '2026-11-19', 'Guardar corrección', null, false]);
    expect(c.tipos().map((t) => t.value)).toEqual(['tienda']);
    expect(texto()).not.toMatch(/Pasar a/);
  });

  it('un reparto guardado se abre repartido', () => {
    const partes = [{ sucursal: '03', dia_venta: '2026-11-19', importe: 600 }, { sucursal: '03', dia_venta: '2026-11-18', importe: 400 }];
    const { c } = montar({ corrige: { destino: { tipo: 'tienda', partes, dias_posibles: [] }, cliente_nombre: null } });
    expect(c.renglones()?.map((r) => [r.dia, r.importe])).toEqual([['2026-11-19', '600.00'], ['2026-11-18', '400.00']]);
    expect([c.textoFalta(), c.falta()]).toEqual(['Suma completa', null]);
  });
});
