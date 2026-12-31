import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MasAyudantesComponent } from './mas-ayudantes.component';
import {
  conAyudanteEn, conAyudanteNuevo, conLugarNuevo, conQuienOcupa, idsParaEnviar, opcionesDelLugar, personasEnLugares,
  puedeAgregarAyudante, sinLugar, type LugarDeAyudante, type OpcionDeAyudante,
} from './mas-ayudantes.logic';

/** `[EMB.MAS-AYUDANTES]` La pieza «Más ayudantes» (del 3 al 6) y sus reglas. Personas inventadas. */

const PADRON: OpcionDeAyudante[] = [
  { value: 'p1', label: 'Persona Uno' },
  { value: 'p2', label: 'Persona Dos' },
  { value: 'p3', label: 'Persona Tres' },
  { value: 'p4', label: 'Persona Cuatro' },
  { value: 'p5', label: 'Persona Cinco' },
  { value: 'p6', label: 'Persona Seis' },
  { value: 'p7', label: 'Persona Siete' },
];

describe('mas-ayudantes.logic', () => {
  it('abre otro lugar sólo con los ayudantes 1 y 2, y hasta 4 extras (6 en total)', () => {
    expect(puedeAgregarAyudante([], false)).toBe(false);
    expect(puedeAgregarAyudante([], true)).toBe(true);
    expect(puedeAgregarAyudante(['a', 'b', 'c'], true)).toBe(true);
    expect(puedeAgregarAyudante(['a', 'b', 'c', 'd'], true)).toBe(false);
    expect(conLugarNuevo(['a', 'b', 'c', 'd'])).toEqual(['a', 'b', 'c', 'd']);
    expect(conLugarNuevo(['a'])).toEqual(['a', null]);
  });

  it('elige, vacía y quita: al quitar, los de abajo suben un lugar', () => {
    expect(conAyudanteEn([null, 'b'], 0, 'a')).toEqual(['a', 'b']);
    expect(conAyudanteEn(['a', 'b'], 1, null)).toEqual(['a', null]);
    expect(conAyudanteEn(['a'], 5, 'x')).toEqual(['a']);
    expect(sinLugar(['a', 'b', 'c'], 1)).toEqual(['a', 'c']);
  });

  it('la alta rápida llena el primer lugar vacío, si no abre uno, y no duplica ni pasa del tope', () => {
    expect(conAyudanteNuevo(['a', null, 'c'], 'n')).toEqual(['a', 'n', 'c']);
    expect(conAyudanteNuevo(['a'], 'n')).toEqual(['a', 'n']);
    expect(conAyudanteNuevo(['a', 'n'], 'n')).toEqual(['a', 'n']);
    expect(conAyudanteNuevo(['a', 'b', 'c', 'd'], 'n')).toEqual(['a', 'b', 'c', 'd']);
    expect(conAyudanteNuevo(['a'], null)).toEqual(['a']);
  });

  it('no ofrece a quien ya va en el viaje (chofer, 1, 2 u otro extra), pero conserva al de ese lugar', () => {
    const lugares: LugarDeAyudante[] = ['p4', 'p5'];
    const ids = (i: number) => opcionesDelLugar(PADRON, lugares, i, ['p1', 'p2', 'p3']).map((o) => o.value);
    expect(ids(0)).toEqual(['p4', 'p6', 'p7']);
    expect(ids(1)).toEqual(['p5', 'p6', 'p7']);
  });

  it('manda los ids en orden, sin lugares vacíos', () => {
    expect(idsParaEnviar(['a', null, ' b ', ''])).toEqual(['a', 'b']);
    expect(idsParaEnviar([])).toEqual([]);
  });

  it('no abre otro lugar mientras haya uno vacío: primero se elige a la persona, y el tope cuenta personas', () => {
    expect(puedeAgregarAyudante(['a', null], true)).toBe(false);
    expect(puedeAgregarAyudante([null], true)).toBe(false);
    // CONTROL: lleno y debajo del tope, sí.
    expect(puedeAgregarAyudante(['a', 'b'], true)).toBe(true);
    expect(personasEnLugares(['a', null, ' ', 'b'])).toBe(2);
    expect(personasEnLugares([])).toBe(0);
  });

  it('quien ya ocupa el lugar sale aunque la lista no lo traiga: con su nombre y una marca, o fuera del padrón', () => {
    const soloTres = PADRON.slice(0, 3);
    // Persona Cinco no se ofrece en este lugar, pero la pantalla sí la conoce: va primero, con la marca.
    expect(opcionesDelLugar(soloTres, ['p5'], 0, [], PADRON).map((o) => o.label))
      .toEqual(['Persona Cinco (fuera de la lista)', 'Persona Uno', 'Persona Dos', 'Persona Tres']);
    // x9 no está en ningún padrón que conozca la pantalla.
    expect(opcionesDelLugar(soloTres, ['x9'], 0, [], PADRON)[0]).toEqual({ value: 'x9', label: 'Persona fuera del padrón activo' });
    // Sólo el de ESE lugar: el ocupante del otro lugar no se cuela.
    expect(opcionesDelLugar(soloTres, ['p5', 'x9'], 1, [], PADRON).map((o) => o.value)).toEqual(['x9', 'p1', 'p2', 'p3']);
    // CONTROL: si ya está en la lista (o el lugar está vacío), la lista no cambia.
    expect(conQuienOcupa(soloTres, 'p2', PADRON)).toEqual(soloTres);
    expect(conQuienOcupa(soloTres, null, PADRON)).toEqual(soloTres);
  });
});

describe('MasAyudantesComponent', () => {
  function montar(entrada: {
    lugares?: LugarDeAyudante[]; conAyudantes1y2?: boolean; ocupados?: string[]; opciones?: OpcionDeAyudante[]; padron?: OpcionDeAyudante[];
  }) {
    TestBed.configureTestingModule({ imports: [MasAyudantesComponent] });
    const f = TestBed.createComponent(MasAyudantesComponent);
    f.componentRef.setInput('opciones', entrada.opciones ?? PADRON);
    if (entrada.padron) f.componentRef.setInput('padron', entrada.padron);
    f.componentRef.setInput('lugares', entrada.lugares ?? []);
    f.componentRef.setInput('conAyudantes1y2', entrada.conAyudantes1y2 ?? false);
    f.componentRef.setInput('ocupados', entrada.ocupados ?? []);
    f.detectChanges();
    const emitidos: LugarDeAyudante[][] = [];
    f.componentInstance.lugaresChange.subscribe((l) => emitidos.push(l));
    const el = f.nativeElement as HTMLElement;
    const boton = (texto: string) =>
      Array.from(el.querySelectorAll('button')).find((b) => (b.textContent ?? '').includes(texto)) as HTMLButtonElement | undefined;
    return { f, c: f.componentInstance, el, emitidos, boton };
  }

  it('en el viaje común (sin los ayudantes 1 y 2 y sin extras) no pinta nada', () => {
    const { el } = montar({});
    expect(el.querySelector('.ma')).toBeNull();
  });

  it('con los ayudantes 1 y 2, ofrece «Agregar otro ayudante» y abre el lugar del ayudante 3', () => {
    const { el, emitidos, boton } = montar({ conAyudantes1y2: true });
    expect(el.querySelector('[role="group"]')?.getAttribute('aria-label')).toBe('Más ayudantes');
    const agregar = boton('Agregar otro ayudante');
    expect(agregar?.disabled).toBe(false);
    agregar?.click();
    expect(emitidos).toEqual([[null]]);
  });

  it('pinta un renglón por lugar, rotulado desde el ayudante 3, con su botón para quitarlo', () => {
    const { el, emitidos } = montar({ conAyudantes1y2: true, lugares: ['p4', 'p5'] });
    const rotulos = Array.from(el.querySelectorAll('label.ma-label')).map((l) => (l.textContent ?? '').trim());
    expect(rotulos).toEqual(['Ayudante 3', 'Ayudante 4']);
    (el.querySelector('button[aria-label="Quitar al ayudante 3"]') as HTMLButtonElement).click();
    expect(emitidos).toEqual([['p5']]);
  });

  it('con 4 extras ya no deja agregar y dice el tope', () => {
    const { el, boton } = montar({ conAyudantes1y2: true, lugares: ['p4', 'p5', 'p6', 'p7'] });
    expect(boton('Agregar otro ayudante')?.disabled).toBe(true);
    expect(el.querySelector('.ma-nota')?.textContent).toContain('Caben hasta 6 ayudantes por viaje.');
  });

  it('si quitaron al ayudante 1 o 2, conserva los extras a la vista y no deja agregar; el porqué lo dice la pantalla', () => {
    const { el, boton } = montar({ conAyudantes1y2: false, lugares: ['p4'] });
    expect(el.querySelectorAll('label.ma-label').length).toBe(1);
    expect(boton('Agregar otro ayudante')?.disabled).toBe(true);
    // Con alguien elegido, la pantalla lo dice en sus errores (junto a «Guardar»): la pieza no lo repite.
    expect(el.querySelector('.ma-nota')).toBeNull();
  });

  it('con los lugares vacíos y sin los ayudantes 1 y 2, la pieza dice por qué no deja agregar', () => {
    const { el, boton } = montar({ conAyudantes1y2: false, lugares: [null] });
    expect(boton('Agregar otro ayudante')?.disabled).toBe(true);
    expect(el.querySelector('.ma-nota')?.textContent).toContain('Captura primero a los ayudantes 1 y 2.');
  });

  it('elegir a una persona avisa la lista completa, en orden', () => {
    const { c, emitidos } = montar({ conAyudantes1y2: true, lugares: ['p4', null], ocupados: ['p1', 'p2', 'p3'] });
    c.elegir(1, 'p6');
    expect(emitidos).toEqual([['p4', 'p6']]);
    expect(c.opcionesDe(1).map((o) => o.value)).toEqual(['p5', 'p6', 'p7']);
  });

  it('con un lugar vacío no deja abrir otro: primero se elige a la persona', () => {
    const { boton, emitidos, c } = montar({ conAyudantes1y2: true, lugares: ['p4', null] });
    expect(boton('Agregar otro ayudante')?.disabled).toBe(true);
    c.agregar();
    expect(emitidos).toEqual([]);
  });

  it('la nota del tope cuenta personas, no renglones: con 3 personas y un renglón vacío no dice que ya no caben', () => {
    const { el, boton } = montar({ conAyudantes1y2: true, lugares: ['p4', 'p5', 'p6', null] });
    expect(boton('Agregar otro ayudante')?.disabled).toBe(true);
    expect(el.querySelector('.ma-nota')).toBeNull();
  });

  it('un lugar ocupado por alguien que la lista no ofrece no se ve vacío: dice su nombre, o que está fuera del padrón', async () => {
    const { f, el } = montar({ conAyudantes1y2: true, lugares: ['p5', 'x9'], opciones: PADRON.slice(0, 3), padron: PADRON });
    // ngModel escribe el valor en la lista en la vuelta siguiente: se espera a que lo haga y se vuelve a pintar.
    await f.whenStable();
    f.detectChanges();
    // Lo que pinta cada lista cerrada (PrimeNG pone el placeholder si el valor no está entre las opciones).
    const visto = (id: string) => (el.querySelector(`#${id}`)?.textContent ?? '').replace(/\s+/g, ' ').trim();
    expect(visto('ma-0')).toBe('Persona Cinco (fuera de la lista)');
    expect(visto('ma-1')).toBe('Persona fuera del padrón activo');
  });

  it('cada lista se llama como su lugar para el lector de pantalla («Ayudante 3», «Ayudante 4»), elegida o no', () => {
    const { el } = montar({ conAyudantes1y2: true, lugares: ['p4', null] });
    // El nombre accesible sale de aria-labelledby (gana a aria-label): se lee del DOM, del rótulo al que apunta.
    const nombres = Array.from(el.querySelectorAll('[role="combobox"]')).map((combo) =>
      (combo.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter(Boolean)
        .map((id) => (el.querySelector(`#${id}`)?.textContent ?? '').trim()).join(' '));
    expect(nombres).toEqual(['Ayudante 3', 'Ayudante 4']);
  });
});

/**
 * Con teclado: la pieza no guarda los lugares (los recibe de vuelta de la pantalla), así que se monta dentro de un
 * anfitrión que hace lo mismo que Guías y Pagos. Sin zona, como corre la app.
 */
@Component({
  standalone: true,
  imports: [MasAyudantesComponent],
  template: `<app-mas-ayudantes prefijo="t" [lugares]="lugares()" (lugaresChange)="lugares.set($event)" [opciones]="opciones" [conAyudantes1y2]="con1y2()" />`,
})
class AnfitrionDePrueba {
  readonly lugares = signal<LugarDeAyudante[]>([]);
  readonly con1y2 = signal(true);
  readonly opciones = PADRON;
}

describe('MasAyudantesComponent con teclado: a dónde va el foco', () => {
  function montarEnPantalla(lugares: LugarDeAyudante[], con1y2 = true) {
    TestBed.configureTestingModule({ imports: [AnfitrionDePrueba], providers: [provideZonelessChangeDetection()] });
    const f = TestBed.createComponent(AnfitrionDePrueba);
    f.componentInstance.lugares.set(lugares);
    f.componentInstance.con1y2.set(con1y2);
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    const boton = (texto: string) =>
      Array.from(el.querySelectorAll('button')).find((b) => (b.textContent ?? '').includes(texto)) as HTMLButtonElement;
    const quitar = (n: number) => el.querySelector(`button[aria-label="Quitar al ayudante ${n}"]`) as HTMLButtonElement;
    /** Como Enter con el teclado: el foco está en el botón y lo aprieta. */
    const apretar = async (b: HTMLButtonElement) => {
      b.focus();
      b.click();
      f.detectChanges();
      await f.whenStable();
    };
    return { el, boton, quitar, apretar, pantalla: f.componentInstance };
  }

  it('al quitar el último renglón, el foco va a «Agregar otro ayudante» y no cae fuera de la pieza', async () => {
    const { boton, quitar, apretar, pantalla } = montarEnPantalla(['p4', 'p5']);
    await apretar(quitar(4));
    expect(pantalla.lugares()).toEqual(['p4']);
    expect(document.activeElement).toBe(boton('Agregar otro ayudante'));
  });

  it('al quitar uno de en medio, el foco NO se queda en el «Quitar» que ahora es de la persona de abajo', async () => {
    const { boton, quitar, apretar, pantalla } = montarEnPantalla(['p4', 'p5', 'p6']);
    const delMedio = quitar(4);
    await apretar(delMedio);
    expect(pantalla.lugares()).toEqual(['p4', 'p6']);
    // Ese botón sigue en la página (track $index), ahora para Persona Seis: un segundo Enter la quitaría.
    expect(quitar(4)).toBe(delMedio);
    expect(document.activeElement).not.toBe(delMedio);
    expect(document.activeElement).toBe(boton('Agregar otro ayudante'));
  });

  it('si «Agregar otro ayudante» está apagado, el foco va a la lista del renglón que quedó en su lugar', async () => {
    const { el, boton, quitar, apretar, pantalla } = montarEnPantalla(['p4', 'p5'], false);
    await apretar(quitar(3));
    expect(pantalla.lugares()).toEqual(['p5']);
    expect(boton('Agregar otro ayudante').disabled).toBe(true);
    expect(document.activeElement).toBe(el.querySelector('#t-0'));
  });

  it('con «Agregar otro ayudante» apagado, quitar el ÚLTIMO renglón lleva el foco a la lista que quedó arriba, no fuera', async () => {
    const { el, boton, quitar, apretar, pantalla } = montarEnPantalla(['p4', 'p5'], false);
    await apretar(quitar(4));
    expect(pantalla.lugares()).toEqual(['p4']);
    expect(boton('Agregar otro ayudante').disabled).toBe(true);
    expect(document.activeElement).toBe(el.querySelector('#t-0'));
  });

  it('al agregar, el foco va a la lista del lugar nuevo (ahí se elige a la persona)', async () => {
    const { el, boton, apretar, pantalla } = montarEnPantalla(['p4']);
    await apretar(boton('Agregar otro ayudante'));
    expect(pantalla.lugares()).toEqual(['p4', null]);
    expect(document.activeElement).toBe(el.querySelector('#t-1'));
  });
});
