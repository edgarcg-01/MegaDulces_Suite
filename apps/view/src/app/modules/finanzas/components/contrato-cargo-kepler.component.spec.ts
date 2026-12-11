import { describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { of, throwError } from 'rxjs';
import type { ContratoCargo, FormaKepler, GuardarPlantillaKeplerBody, PlantillaKeplerDelContratoResponse, PlantillaKeplerDeRenglon } from '@megadulces/contracts';
import { ContratoCargoKeplerComponent } from './contrato-cargo-kepler.component';
import { ContratosCargoService } from '../contratos-cargo.service';

/** jsdom no implementa ResizeObserver y PrimeNG lo usa al montar el botón. */
class ResizeObserverStub {
  observe(): void { /* no-op */ }
  unobserve(): void { /* no-op */ }
  disconnect(): void { /* no-op */ }
}
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= ResizeObserverStub;

/**
 * `[PGP.216.1]` La sección «Cómo se captura en Kepler» del detalle de un contrato. Las negativas que importan: sin el dato
 * de Kepler no se ofrece confirmar (y lo confirmado se sigue viendo); una confirmación que falla en un concepto no tumba a
 * los demás ni borra lo que la persona eligió; volver a leer el mismo contrato no borra lo elegido; sin la clave no hay
 * botones; y una forma que no es la más usada lo dice.
 */
const A: FormaKepler = { acreedor: 'GAR001', sucursal: '00', modo: 'gasto', concepto: '115', cuenta: '602-001', proyecto: '1-20-26-02', departamento: '1-01-10-20', documento: null };
const B: FormaKepler = { ...A, proyecto: '1-20-26-03' };

const renglon = (id: string, over: Partial<PlantillaKeplerDeRenglon> = {}): PlantillaKeplerDeRenglon => ({
  renglon_id: id, descripcion: `Renta ${id}`,
  historia: {
    calidad: 'firme', cargos: 5, legibles: 4, sin_documento: 0, ilegibles: [{ motivo: 'el pago es por otro importe', cargos: 1 }],
    formas: [{ forma: A, veces: 3, ultima: '2026-11-05', gasto: { sucursal: '00', folio: '0000611' } }, { forma: B, veces: 1, ultima: '2026-10-05', gasto: { sucursal: '00', folio: '0000510' } }],
    propuesta: A,
  },
  guardada: null,
  ...over,
});
const respuesta = (renglones: PlantillaKeplerDeRenglon[], over: Partial<PlantillaKeplerDelContratoResponse> = {}): PlantillaKeplerDelContratoResponse => ({
  contrato_id: 'c-1', medido: true, motivo: null, desde: '2025-12-09', hasta: '2026-12-09', renglones, cargos_sin_renglon: 0,
  tipo_sugerido: { tipo: 'arrendamiento', porque: 'arrendamiento vehicular, cuenta 602-001' },
  nombres: { acreedores: { '00|GAR001': 'ARRENDADORA PRUEBA' }, conceptos: { '00|115': 'ARRENDAMIENTO VEHICULAR' }, proyectos: {}, departamentos: {} },
  ...over,
});
const contrato = (estado: ContratoCargo['estado'] = 'propuesto') => ({ id: 'c-1', estado, kepler_acreedor: null, sucursal: null } as unknown as ContratoCargo);

const CATALOGO = { sucursal: '00', medido: true, acreedores: [{ codigo: 'GAR001', nombre: 'ARRENDADORA PRUEBA' }], conceptos: [], proyectos: [], departamentos: [] };

function montar(res: PlantillaKeplerDelContratoResponse, opts: {
  puede?: boolean; estado?: ContratoCargo['estado']; guardar?: (b: GuardarPlantillaKeplerBody) => unknown; catalogo?: () => unknown;
} = {}) {
  const api = {
    plantillaKepler: vi.fn(() => of(res)),
    guardarPlantillaKepler: vi.fn((_id: string, b: GuardarPlantillaKeplerBody) => opts.guardar ? opts.guardar(b) : of(res)),
    catalogoKepler: vi.fn(() => (opts.catalogo ? opts.catalogo() : of(CATALOGO))),
  };
  TestBed.configureTestingModule({
    imports: [ContratoCargoKeplerComponent],
    providers: [provideZonelessChangeDetection(), { provide: ContratosCargoService, useValue: api }],
  });
  const fx = TestBed.createComponent(ContratoCargoKeplerComponent);
  const tipos: unknown[] = [];
  fx.componentInstance.tipoSugerido.subscribe((t) => tipos.push(t));
  fx.componentRef.setInput('contrato', contrato(opts.estado));
  fx.componentRef.setInput('puedeGestionar', opts.puede ?? true);
  fx.componentRef.setInput('hoy', '2026-12-09');
  fx.detectChanges();
  TestBed.flushEffects();
  fx.detectChanges();
  return { fx, cmp: fx.componentInstance, el: fx.nativeElement as HTMLElement, api, tipos };
}

describe('ContratoCargoKeplerComponent · [PGP.216.1]', () => {
  it('firme: prellena con la forma de la historia, por su nombre, con «3 de 4 cargos que se dejan leer (5…)» y el último gasto por su folio', () => {
    const { el, tipos } = montar(respuesta([renglon('r1')]));
    const txt = el.textContent ?? '';
    expect(txt).toContain('Cómo se captura en Kepler');
    expect(txt).toContain('ARRENDADORA PRUEBA');
    expect(txt).toContain('ARRENDAMIENTO VEHICULAR');
    expect(txt).toContain('3 de 4 cargos que se dejan leer (5 en el último año)');
    expect(txt).not.toContain('Firme');
    expect(txt).not.toContain('La forma más usada es otra');
    expect(txt).toContain('Por confirmar');
    expect(txt).toContain('en CEDIS');
    expect(txt).toContain('X-A-10 0000611');
    expect(txt).toContain('1 cargo no se deja leer: el pago es por otro importe');
    expect(txt).toContain('0 de 1 concepto con la plantilla confirmada');
    expect(txt).toContain('Confirmar plantilla');
    expect(tipos).toEqual([{ tipo: 'arrendamiento', porque: 'arrendamiento vehicular, cuenta 602-001' }]);
  });

  it('[negativa] sin el dato de Kepler lo dice, NO ofrece confirmar, y lo confirmado se sigue viendo', () => {
    const guardada = { acreedor: 'GAR001', sucursal: '00', modo: 'gasto' as const, concepto: '115', proyecto: '1-20-26-02', departamento: '1-01-10-20', documento: null, confirmada: { por: 'tesoreria', el: '2026-12-09T16:00:00Z' } };
    const { el } = montar(respuesta([renglon('r1', { historia: null, guardada })], { medido: false, motivo: 'esta base no tiene el ODS de Kepler' }));
    const txt = el.textContent ?? '';
    expect(txt).toContain('Sin dato de Kepler');
    expect(txt).not.toContain('esta base no tiene el ODS');
    expect(txt).not.toContain('Sin historia');
    expect(txt).toContain('Confirmó tesoreria');
    expect(txt).not.toContain('Confirmar plantilla');
    expect(txt).not.toContain('Corregir');
  });

  it('ambigua: no prellena; «Usar esta forma» la elige y entonces se puede confirmar', () => {
    const { cmp, fx, el } = montar(respuesta([renglon('r1', { historia: { ...renglon('r1').historia!, calidad: 'ambigua', propuesta: null } })]));
    expect(el.textContent).toContain('Sin elegir');
    expect(el.textContent).toContain('La historia no deja una sola forma');
    expect(cmp.listas()).toHaveLength(0);
    cmp.usar('r1', renglon('r1').historia!.formas[1]);
    fx.detectChanges();
    expect(cmp.listas().map((x) => x.e.proyecto)).toEqual(['1-20-26-03']);
    expect(cmp.sucio()).toBe(true);
    // La elegida es la de 1 vez, no la de 3: se dice, para no confirmar una minoritaria creyendo lo contrario.
    expect(el.textContent).toContain('La forma más usada es otra: está abajo.');
  });

  it('[negativa] volver a leer el MISMO contrato (al guardarlo o subir su PDF) conserva lo elegido sin confirmar', () => {
    const { cmp, fx, api } = montar(respuesta([renglon('r1')]));
    cmp.usar('r1', renglon('r1').historia!.formas[1]);
    cmp.recargar();
    fx.detectChanges();
    expect(api.plantillaKepler).toHaveBeenCalledTimes(2);
    expect(cmp.elegidas()['r1']?.proyecto).toBe('1-20-26-03');
    expect(cmp.sucio()).toBe(true);
    // Descartar sí vuelve a lo que dice la base.
    cmp.descartar(cmp.datos()!.renglones[0]);
    expect(cmp.elegidas()['r1']?.proyecto).toBe('1-20-26-02');
    expect(cmp.sucio()).toBe(false);
  });

  it('a mano: lo que falta se dice hasta que se toca un campo, y el acreedor se elige del catálogo por nombre', () => {
    const { cmp, fx, el, api } = montar(respuesta([renglon('r1', { historia: { ...renglon('r1').historia!, calidad: 'ambigua', propuesta: null } })]));
    cmp.corregir(cmp.datos()!.renglones[0]);
    fx.detectChanges();
    expect(el.textContent).not.toContain('Elige la sucursal de Kepler.');
    cmp.poner('r1', 'sucursal', '00');
    fx.detectChanges();
    expect(api.catalogoKepler).toHaveBeenCalledWith('00');
    expect(el.textContent).toContain('Falta el acreedor del gasto en Kepler.');
    expect(cmp.opciones('00', 'acreedores')).toEqual([{ label: 'ARRENDADORA PRUEBA · GAR001', value: 'GAR001' }]);
    cmp.poner('r1', 'acreedor', 'gar001');
    expect(cmp.elegidas()['r1']?.acreedor).toBe('GAR001');
  });

  it('[negativa] el catálogo que no se pudo pedir ofrece reintentar y no se guarda como «sin dato»', () => {
    let falla = true;
    const { cmp, fx, el, api } = montar(respuesta([renglon('r1')]), { catalogo: () => (falla ? throwError(() => ({ status: 0 })) : of(CATALOGO)) });
    cmp.corregir(cmp.datos()!.renglones[0]);
    fx.detectChanges();
    expect(el.textContent).toContain('No se pudo cargar el catálogo de Kepler de CEDIS');
    expect(cmp.catalogos()['00']).toBeUndefined();
    falla = false;
    cmp.catalogo('00');
    fx.detectChanges();
    expect(api.catalogoKepler).toHaveBeenCalledTimes(2);
    expect(cmp.catalogoFallo()['00']).toBeUndefined();
    expect(el.textContent).not.toContain('No se pudo cargar el catálogo');
  });

  it('[negativa] un concepto que falla no tumba al otro: «1 confirmada · 1 no», y el que falló conserva lo elegido', () => {
    const r1 = renglon('r1');
    const r2 = renglon('r2');
    const ok = respuesta([{ ...r1, guardada: { ...A, documento: null, confirmada: { por: 'tesoreria', el: '2026-12-09T16:00:00Z' } } }, r2]);
    const { cmp, fx, el, api } = montar(respuesta([r1, r2]), {
      guardar: (b) => b.renglon_id === 'r1' ? of(ok) : throwError(() => ({ status: 400, error: { message: 'El proyecto 1-20-26-03 no está en el catálogo de Kepler de la 00.' } })),
    });
    cmp.usar('r2', r2.historia!.formas[1]);
    cmp.confirmar();
    fx.detectChanges();
    expect(api.guardarPlantillaKepler).toHaveBeenCalledTimes(2);
    expect(cmp.enviando()).toBe(false);
    expect(cmp.hecho()).toContain('Quedó confirmada 1 plantilla · 1 no');
    expect(el.textContent).toContain('No se confirmó: El proyecto 1-20-26-03 no está en el catálogo');
    expect(cmp.elegidas()['r2']?.proyecto).toBe('1-20-26-03');
    expect(cmp.estado(ok.renglones[0])).toBe('confirmada');
  });

  it('[negativa] sin la clave de Tesorería no hay botones, y se dice de quién es', () => {
    const { el } = montar(respuesta([renglon('r1')]), { puede: false, estado: 'confirmado' });
    const txt = el.textContent ?? '';
    expect(txt).not.toContain('Confirmar plantilla');
    expect(txt).not.toContain('Usar esta forma');
    expect(txt).toContain('Confirmar la plantilla es de Tesorería y Finanzas');
  });

  it('[negativa] un contrato terminado no se confirma, y no deja nada «sin guardar» que preguntar al cerrar', () => {
    const { cmp, el } = montar(respuesta([renglon('r1')]), { estado: 'terminado' });
    expect(el.textContent).not.toContain('Confirmar plantilla');
    expect(el.textContent).not.toContain('Por confirmar');
    expect(el.textContent).toContain('ya no está vigente');
    cmp.usar('r1', renglon('r1').historia!.formas[1]);
    expect(cmp.sucio()).toBe(false);
  });

  // Auditoría visual 2026-12-09: las formas ambiguas repetían acreedor, concepto y sucursal, y lo único distinto (el
  // proyecto) quedaba a media línea; sin el dato de Kepler, la línea confirmada era una fila de claves sin decir qué es cada una.
  const textos = (el: HTMLElement, sel: string) => [...el.querySelectorAll(sel)].map((x) => (x.textContent ?? '').replace(/\s+/g, ' ').trim());
  const C: FormaKepler = { ...A, proyecto: '1-20-26-04' };

  it('ambigua con tres formas: lo que comparten se dice una vez y cada una empieza por lo que la distingue', () => {
    const h = renglon('r1').historia!;
    const formas = [...h.formas, { forma: C, veces: 1, ultima: '2026-09-05', gasto: { sucursal: '00', folio: '0000420' } }];
    const nombres = { ...respuesta([]).nombres, proyectos: { '00|1-20-26-03': 'FLOTILLA VENTAS' } };
    const { el } = montar(respuesta([renglon('r1', { historia: { ...h, calidad: 'ambigua', propuesta: null, formas } })], { nombres }));
    expect(textos(el, '.pk-comun')).toEqual(['Las 3 comparten: ARRENDADORA PRUEBA · ARRENDAMIENTO VEHICULAR · Departamento 1-01-10-20 · en CEDIS']);
    expect(textos(el, '.pk-otras li .pk-o-t')).toEqual(['Proyecto 1-20-26-02', 'Proyecto FLOTILLA VENTAS', 'Proyecto 1-20-26-04']);
    // El botón lleva la forma completa: quien usa lector de pantalla oye qué elige, no sólo el proyecto.
    expect([...el.querySelectorAll('.pk-otras li button')].map((b) => b.getAttribute('aria-label'))[1])
      .toBe('Usar esta forma: ARRENDADORA PRUEBA · ARRENDAMIENTO VEHICULAR · FLOTILLA VENTAS · Departamento 1-01-10-20 · en CEDIS');
  });

  it('con una forma elegida, la otra se dice contra ella; mientras se corrige, completa (no se mueve al teclear)', () => {
    const { cmp, fx, el } = montar(respuesta([renglon('r1')]));
    expect(textos(el, '.pk-comun')).toEqual(['Igual que la de arriba: ARRENDADORA PRUEBA · ARRENDAMIENTO VEHICULAR · Departamento 1-01-10-20 · en CEDIS']);
    expect(textos(el, '.pk-otras li .pk-o-t')).toEqual(['Proyecto 1-20-26-03']);
    cmp.corregir(cmp.datos()!.renglones[0]);
    fx.detectChanges();
    expect(textos(el, '.pk-comun')).toEqual([]);
    expect(textos(el, '.pk-otras li .pk-o-t')).toEqual(['ARRENDADORA PRUEBA · ARRENDAMIENTO VEHICULAR · Proyecto 1-20-26-03 · Departamento 1-01-10-20 · en CEDIS']);
  });

  it('[negativa] sin el dato de Kepler, la línea confirmada no deja claves sueltas: cada una dice qué es', () => {
    const guardada = { acreedor: 'GAR001', sucursal: '00', modo: 'gasto' as const, concepto: '115', proyecto: '1-20-26-02', departamento: '1-01-10-20', documento: null, confirmada: { por: 'tesoreria', el: '2026-12-09T16:00:00Z' } };
    const sinNombres = { acreedores: {}, conceptos: {}, proyectos: {}, departamentos: {} };
    const sin = montar(respuesta([renglon('r1', { historia: null, guardada })], { medido: false, motivo: 'esta base no tiene el ODS de Kepler', nombres: sinNombres }));
    expect(textos(sin.el, '.pk-linea')).toEqual(['Acreedor GAR001 · CEDIS · Gasto con su pago · Concepto 115 · Proyecto 1-20-26-02 · Departamento 1-01-10-20']);
    TestBed.resetTestingModule();
    // Control: con el nombre, el nombre solo (sin rótulo); la clave sin nombre sigue diciendo qué es.
    const con = montar(respuesta([renglon('r1', { guardada })]));
    expect(textos(con.el, '.pk-linea')).toEqual(['ARRENDADORA PRUEBA · CEDIS · Gasto con su pago · ARRENDAMIENTO VEHICULAR · Proyecto 1-20-26-02 · Departamento 1-01-10-20']);
  });
});
