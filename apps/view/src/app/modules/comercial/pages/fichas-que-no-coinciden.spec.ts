import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';

import type { BandejaDivergencia, ClienteDivergente } from '@megadulces/contracts';
import { AltaClientesService } from '../alta-clientes.service';
import { ComercialFichasQueNoCoincidenComponent } from './comercial-fichas-que-no-coinciden.component';

/**
 * `[ALC.7.3]` **Lo que la pantalla DERIVA, que es lo que la hace útil.**
 *
 * El patrón medido en prod el 2026-12-09 es «ocho sucursales dicen lo mismo, una dice otra cosa»,
 * así que el renglón no lista valores: nombra **la sucursal que se sale**. Esa derivación es el
 * trabajo de la pantalla y por eso se prueba — incluido lo que NO debe hacer: inventar una mayoría
 * donde el dato no la tiene.
 */
const valor = (v: string, sucursales: string[], mayoria: boolean) => ({ valor: v, bases: sucursales.length, sucursales, mayoria });

const cliente = (x: Partial<ClienteDivergente>): ClienteDivergente => ({
  clave: '10065', nombre: 'AUTOMOTRIZ DEL CENTRO', viva: true, identidad: true,
  casillas: [{
    casilla: 'c10', rotulo: 'RFC', bases_con_dato: 9, bases_vacias: 0,
    valores: [valor('GAAE3604159S5', ['00', '01', '03'], true), valor('ACE800421QL5', ['02'], false)],
  }],
  ...x,
});

async function montar(clientes: ClienteDivergente[], conteo?: BandejaDivergencia['conteo']) {
  await TestBed.configureTestingModule({
    imports: [ComercialFichasQueNoCoincidenComponent],
    providers: [
      provideRouter([]),
      { provide: AltaClientesService, useValue: { divergenciaDeKepler: () => of({
        clientes,
        conteo: conteo ?? { identidad: clientes.filter((c) => c.viva && c.identidad).length,
                            contacto: clientes.filter((c) => c.viva && !c.identidad).length,
                            legado: clientes.filter((c) => !c.viva).length },
        truncada: false, kepler_as_of: '2026-12-09T12:00:00.000Z',
      } satisfies BandejaDivergencia) } },
    ],
  }).compileComponents();
  const fix = TestBed.createComponent(ComercialFichasQueNoCoincidenComponent);
  fix.detectChanges();
  return fix.componentInstance;
}

async function montarConDom(clientes: ClienteDivergente[]) {
  await TestBed.configureTestingModule({
    imports: [ComercialFichasQueNoCoincidenComponent],
    providers: [
      provideRouter([]),
      { provide: AltaClientesService, useValue: { divergenciaDeKepler: () => of({
        clientes,
        conteo: { identidad: clientes.length, contacto: 0, legado: 0 },
        truncada: false, kepler_as_of: '2026-12-09T12:00:00.000Z',
      } satisfies BandejaDivergencia) } },
    ],
  }).compileComponents();
  const fix = TestBed.createComponent(ComercialFichasQueNoCoincidenComponent);
  fix.detectChanges();
  await fix.whenStable();
  fix.detectChanges();
  return fix;
}

describe('[ALC.7.3] fichas que no coinciden', () => {
  it('nombra la sucursal que se sale, nunca su código', async () => {
    const c = cliente({});
    const cmp = await montar([c]);
    const texto = cmp.seSale(c);
    expect(texto).not.toBe('02');
    expect(texto).not.toMatch(/^\d+$/);
    expect(texto.length).toBeGreaterThan(2);
  });

  it('si se salen varias, las cuenta en vez de listarlas', async () => {
    const c = cliente({
      casillas: [{
        casilla: 'c10', rotulo: 'RFC', bases_con_dato: 9, bases_vacias: 0,
        valores: [valor('A', ['00', '01', '03', '04'], true), valor('B', ['02'], false), valor('C', ['05'], false)],
      }],
    });
    const cmp = await montar([c]);
    expect(cmp.seSale(c)).toBe('2 sucursales');
  });

  it('⛔ sin mayoría NO inventa una ganadora: lo dice', async () => {
    const c = cliente({
      casillas: [{
        casilla: 'c3', rotulo: 'Nombre', bases_con_dato: 2, bases_vacias: 7,
        valores: [valor('UNO', ['01'], false), valor('OTRO', ['02'], false)],
      }],
    });
    const cmp = await montar([c]);
    expect(cmp.seSale(c)).toBe('Ninguna coincide');
  });

  it('nombra dos casillas y cuenta el resto, para que el renglón se lea de un vistazo', async () => {
    const k = (rotulo: string) => ({ casilla: 'c', rotulo, bases_con_dato: 9, bases_vacias: 0,
                                     valores: [valor('A', ['00'], true)] });
    const dos = cliente({ casillas: [k('RFC'), k('Nombre')] });
    const cinco = cliente({ casillas: [k('RFC'), k('Nombre'), k('Estado'), k('Teléfono'), k('Email')] });
    const cmp = await montar([dos]);
    expect(cmp.queNoCoincide(dos)).toBe('RFC y Nombre');
    expect(cmp.queNoCoincide(cinco)).toBe('RFC, Nombre y 3 más');
  });

  it('abre en «no se sabe quién es»: lo de identidad primero, el legado fuera', async () => {
    const grave = cliente({ clave: '10065', identidad: true, viva: true });
    const leve = cliente({ clave: '10100', identidad: false, viva: true });
    const viejo = cliente({ clave: '00001', identidad: true, viva: false });
    const cmp = await montar([grave, leve, viejo]);
    expect(cmp.vista()).toBe('identidad');
    expect(cmp.filtrados().map((c) => c.clave)).toEqual(['10065']);
    cmp.vista.set('contacto');
    expect(cmp.filtrados().map((c) => c.clave)).toEqual(['10100']);
    cmp.vista.set('legado');
    expect(cmp.filtrados().map((c) => c.clave)).toEqual(['00001']);
  });

  it('las claves viejas no se esconden: tienen su cifra', async () => {
    const cmp = await montar([cliente({ clave: '00001', viva: false })]);
    const kpi = cmp.kpis().find((k) => k.drill === 'legado');
    expect(kpi?.value).toBe(1);
  });

  it('se busca por nombre y por clave', async () => {
    const cmp = await montar([cliente({})]);
    cmp.busqueda.set('automotriz');
    expect(cmp.filtrados().length).toBe(1);
    cmp.busqueda.set('10065');
    expect(cmp.filtrados().length).toBe(1);
    cmp.busqueda.set('zzzz');
    expect(cmp.filtrados().length).toBe(0);
  });

  /**
   * El pie del detalle dice DONDE se arregla, y la unica forma de que mienta es armar una frase
   * sin sujeto cuando no hay una sucursal que se salga. Las tres ramas se prueban.
   */
  it('el pie nombra la sucursal donde corregir', async () => {
    const c = cliente({});
    const cmp = await montar([c]);
    const pie = cmp.dondeCorregir(c);
    expect(pie).toContain(cmp.seSale(c));
    expect(pie).toMatch(/Kepler/);
  });

  it('sin mayoria no manda a una sucursal inventada', async () => {
    const c = cliente({
      casillas: [{
        casilla: 'c10', rotulo: 'RFC', bases_con_dato: 2, bases_vacias: 0,
        valores: [valor('A', ['00'], false), valor('B', ['01'], false)],
      }],
    });
    const cmp = await montar([c]);
    expect(cmp.seSale(c)).toBe('Ninguna coincide');
    const pie = cmp.dondeCorregir(c);
    expect(pie).not.toContain('Ninguna coincide');
    expect(pie).toMatch(/decide/i);
  });

  /**
   * ⛔ La prueba que faltaba, y que las otras nueve NO hacen: ninguna renderiza una fila, así que
   * las nueve pasaban con la tabla ROTA. `pTemplate="body"` está retirado en PrimeNG v22 y falla
   * **mudo** — sin error, sin warning, con el build en verde y la tabla vacía. Lo cazó la compuerta
   * `check:primeng`, no las pruebas. Esta mira el DOM para que no vuelva a depender de eso.
   */
  it('la fila se PINTA: la tabla no se queda vacia', async () => {
    const fix = await montarConDom([cliente({})]);
    const texto = (fix.nativeElement as HTMLElement).textContent ?? '';
    expect(texto).toContain('AUTOMOTRIZ DEL CENTRO');
    expect(texto).toContain('10065');
    expect((fix.nativeElement as HTMLElement).querySelectorAll('tbody tr').length).toBeGreaterThan(0);
  });
});
