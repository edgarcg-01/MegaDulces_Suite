import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { MetricStripComponent, MetricStripItem, MetricStripMode } from './metric-strip.component';

/**
 * La ausencia NO se pinta como cero (ADR-056).
 *
 * `MetricStripItem.value` admite `string`, y la rama numérica del strip pasa por
 * `num()` = `Number(value) || 0`. Un llamador que manda `'—'` y se olvida de
 * `format: 'text'` termina pintando **0** — con la bajada explicando por qué no
 * hay dato justo al lado. Pasó de verdad en `/compras/pedido`: el KPI
 * "Inventario" mostraba `0` con la bajada "sin demanda medida".
 *
 * `isText()` cierra esa puerta en el componente, no en cada llamador.
 * Las dos primeras pruebas son las NEGATIVAS: si alguien revierte la guarda,
 * se ponen rojas.
 */
describe('MetricStripComponent · isText (la ausencia no se dibuja como 0)', () => {
  // El componente declara sus entradas con `input()`, que exige contexto de inyección: un
  // `new` pelado tira NG0203 y la suite entera no arranca.
  let c: MetricStripComponent;
  beforeEach(() => {
    TestBed.configureTestingModule({});
    c = TestBed.runInInjectionContext(() => new MetricStripComponent());
  });
  const item = (v: MetricStripItem['value'], format?: MetricStripItem['format']): MetricStripItem =>
    ({ label: 'x', value: v, format });

  it('trata el guion como TEXTO aunque el llamador no declare format', () => {
    expect(c.isText(item('—'))).toBe(true);
    // La prueba negativa de verdad: lo que se evita es este 0.
    expect(c.num(item('—'))).toBe(0);
  });

  it('trata la cadena vacía como TEXTO (Number("") es 0 y es finito)', () => {
    expect(c.isText(item(''))).toBe(true);
    expect(c.isText(item('   '))).toBe(true);
  });

  it('respeta format: "text" cuando el llamador sí lo declara', () => {
    expect(c.isText(item('Sucursal 01', 'text'))).toBe(true);
  });

  it('NO desvía a texto los valores realmente numéricos', () => {
    expect(c.isText(item(42))).toBe(false);
    expect(c.isText(item(0))).toBe(false);          // un cero MEDIDO sí es un cero
    expect(c.isText(item(-3.5))).toBe(false);
    expect(c.isText(item('42'))).toBe(false);       // numérico en string
    expect(c.isText(item('0'))).toBe(false);
  });

  it('un número con formato de moneda sigue por la rama numérica', () => {
    expect(c.isText(item(1240, 'currency'))).toBe(false);
  });
});

/**
 * `[VP.MS]` El estado de MEDICIÓN es ortogonal al tono, y `no_medido` inhabilita el tono.
 *
 * Medido el 2026-10-08, antes de que esto existiera: 85 pantallas usan este organismo y hay
 * 22 sitios con `tone: 'ok'` clavado sin condición. El freno vive en el componente y no en
 * cada llamador, porque una regla que depende de que 85 se acuerden no es una regla.
 *
 * Las pruebas marcadas NEGATIVA se ponen rojas si alguien revierte la guarda.
 */
describe('MetricStripComponent · estado de medicion (VP.MS)', () => {
  let c: MetricStripComponent;
  beforeEach(() => {
    TestBed.configureTestingModule({});
    c = TestBed.runInInjectionContext(() => new MetricStripComponent());
  });
  const it_ = (p: Partial<MetricStripItem>): MetricStripItem => ({ label: 'x', value: 1, ...p });

  it('NEGATIVA: no_medido NO puede pedir verde', () => {
    // Esto es el `cfg ? classify : 'ok'` que la Fase VP documento, cerrado en el componente.
    expect(c.effTone(it_({ state: 'no_medido', tone: 'ok' }))).toBe('muted');
    expect(c.effTone(it_({ state: 'no_medido', tone: 'bad' }))).toBe('muted');
    expect(c.effTone(it_({ state: 'no_medido' }))).toBe('muted');
  });

  it('NEGATIVA: parcial y derivado CONSERVAN su tono', () => {
    // Si se neutralizaran tambien, se escoderia el juicio en vez de calificarlo: una cifra
    // parcial puede ser buena o mala DENTRO de lo que cubre.
    expect(c.effTone(it_({ state: 'parcial', tone: 'ok' }))).toBe('ok');
    expect(c.effTone(it_({ state: 'derivado', tone: 'bad' }))).toBe('bad');
    expect(c.effTone(it_({ state: 'medido', tone: 'ok' }))).toBe('ok');
  });

  it('no cambia nada para quien no declara estado (es aditivo)', () => {
    expect(c.effTone(it_({ tone: 'ok' }))).toBe('ok');
    expect(c.effTone(it_({}))).toBe('default');
  });

  it('derivado se muestra CON su metodo', () => {
    expect(c.stateText(it_({ state: 'derivado', method: 'proxy_canal' }))).toBe('derivado · proxy_canal');
    expect(c.stateText(it_({ state: 'no_medido' }))).toBe('no medido');
  });

  it('NEGATIVA: un derivado SIN metodo se declara, no se calla', () => {
    // Callarlo lo volveria indistinguible de un derivado bien documentado.
    expect(c.stateTitle(it_({ state: 'derivado' }))).toContain('sin método declarado');
    expect(c.stateTitle(it_({ state: 'derivado', method: 'estacional' }))).toBeNull();
    expect(c.stateTitle(it_({ state: 'parcial', stateNote: 've el 11.8%' }))).toBe('ve el 11.8%');
  });
});

/**
 * `[ETQ-CAMBIOS.10]` Densidad compacta: cada métrica en UNA línea. Es ADITIVA — el default no
 * puede cambiar nada para las pantallas que ya usan el organismo, y la versión compacta no puede
 * perder ninguna métrica (ahorrar alto no es quitar información).
 */
describe('MetricStripComponent · densidad compacta (ETQ-CAMBIOS.10)', () => {
  const items: MetricStripItem[] = [
    { label: 'Para reimprimir', value: 101, format: 'number', sub: 'etiquetas' },
    { label: 'Subieron', value: 90, format: 'number', tone: 'bad' },
    { label: 'Bajaron', value: 10, format: 'number', tone: 'ok' },
    { label: 'Sin precio', value: 1, format: 'number', tone: 'warn', sub: 'el ERP se lo quitó' },
  ];
  const montar = (density?: 'normal' | 'compact') => {
    TestBed.configureTestingModule({});
    const fix = TestBed.createComponent(MetricStripComponent);
    fix.componentRef.setInput('items', items);
    if (density) fix.componentRef.setInput('density', density);
    fix.detectChanges();
    return fix.nativeElement as HTMLElement;
  };

  it('el default NO es compacto: las pantallas que ya lo usan no cambian', () => {
    expect(montar().querySelector('.ms')?.classList.contains('ms--compact')).toBe(false);
  });

  it('compact marca el contenedor, sin quitar el modo', () => {
    const ms = montar('compact').querySelector('.ms')!;
    expect(ms.classList.contains('ms--compact')).toBe(true);
    expect(ms.classList.contains('ms--strip')).toBe(true);
  });

  it('NEGATIVA: compactar no pierde ninguna métrica ni su nota', () => {
    const el = montar('compact');
    expect(el.querySelectorAll('.ms-item')).toHaveLength(4);
    const t = el.textContent ?? '';
    for (const l of ['Para reimprimir', 'Subieron', 'Bajaron', 'Sin precio']) expect(t).toContain(l);
    expect(t).toContain('el ERP se lo quitó');
  });
});

/**
 * [LC.21] El desglose: una tarjeta con `drill` se abre; una sin `drill` es la de siempre.
 * La negativa va primero: 131 pantallas montan el strip y ninguna pidió que sus tarjetas se abran.
 */
describe('MetricStripComponent · desglose (LC.21)', () => {
  const montar = (items: MetricStripItem[]) => {
    TestBed.configureTestingModule({});
    const fix = TestBed.createComponent(MetricStripComponent);
    fix.componentRef.setInput('items', items);
    const emitidas: string[] = [];
    fix.componentInstance.drill.subscribe((k: string) => emitidas.push(k));
    fix.detectChanges();
    return { el: fix.nativeElement as HTMLElement, emitidas };
  };

  it('⛔ sin `drill` la tarjeta no es botón, no se enfoca y el clic no emite nada', () => {
    const { el, emitidas } = montar([{ label: 'Pólizas', value: 10, format: 'number' }]);
    const t = el.querySelector('.ms-item') as HTMLElement;
    expect(t.getAttribute('role')).toBeNull();
    expect(t.getAttribute('tabindex')).toBeNull();
    expect(t.classList.contains('is-drill')).toBe(false);
    t.click();
    expect(emitidas).toEqual([]);
  });

  it('con `drill` es un botón accesible y emite su llave con clic y con Enter', () => {
    const { el, emitidas } = montar([
      { label: 'Pólizas', value: 10, format: 'number' },
      { label: 'No cuadran', value: 3, format: 'number', drill: 'descuadre' },
    ]);
    const [sin, con] = Array.from(el.querySelectorAll('.ms-item')) as HTMLElement[];
    expect(sin.getAttribute('role')).toBeNull();
    expect(con.getAttribute('role')).toBe('button');
    expect(con.getAttribute('tabindex')).toBe('0');
    expect(con.getAttribute('aria-label')).toBe('Ver el detalle de No cuadran');
    con.click();
    con.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(emitidas).toEqual(['descuadre', 'descuadre']);
  });
});

/**
 * [UB.RF.48] Un contenedor se mide como si no tuviera hijos. Cuando la tira toma su ancho de su
 * contenido (en una fila flex, sin ancho propio), declararla contenedor la deja en 0 px y la
 * `@container` la parte en dos columnas vacías con las cifras encimadas: así se veía el encabezado
 * de «Pagos del día» el 2026-12-12. jsdom no calcula layout, así que se prueba la decisión (la
 * clase del host), que la regla que la cumple siga en los estilos (sin contar comentarios) y que
 * las tiras que viven en una fila sigan apagándolo.
 */
describe('MetricStripComponent · contenedor del diseño de celular (UB.RF.48)', () => {
  const sinContenedor = (o: { density?: 'normal' | 'compact'; mode?: MetricStripMode; contenedor?: boolean } = {}) => {
    TestBed.configureTestingModule({});
    const fix = TestBed.createComponent(MetricStripComponent);
    fix.componentRef.setInput('items', [{ label: 'Tope del día', value: 5113587, format: 'currency2' }]);
    if (o.density) fix.componentRef.setInput('density', o.density);
    if (o.mode) fix.componentRef.setInput('mode', o.mode);
    if (o.contenedor !== undefined) fix.componentRef.setInput('contenedor', o.contenedor);
    fix.detectChanges();
    return (fix.nativeElement as HTMLElement).classList.contains('ms-sin-contenedor');
  };

  it('por omisión la normal no lleva la clase que apaga el contenedor', () => {
    expect(sinContenedor()).toBe(false);
  });

  it('por omisión la compacta tampoco: la de bloque conserva su rejilla de celular', () => {
    expect(sinContenedor({ density: 'compact' })).toBe(false);
  });

  it('NEGATIVA: la normal que vive en una fila lo apaga con [contenedor]="false"', () => {
    expect(sinContenedor({ contenedor: false })).toBe(true);
  });

  it('NEGATIVA: la compacta que vive en una fila también (en Pagos medía 0 px)', () => {
    expect(sinContenedor({ density: 'compact', contenedor: false })).toBe(true);
  });

  it('NEGATIVA: la composición nunca es contenedor (la @container no le aplica)', () => {
    expect(sinContenedor({ mode: 'composition' })).toBe(true);
  });

  it('NEGATIVA: los estilos, sin comentarios, declaran sólo esos dos container-type', () => {
    const fuente = readFileSync(join(__dirname, 'metric-strip.component.ts'), 'utf8');
    const css = (fuente.match(/styles:\s*\[`([\s\S]*?)`\]/)?.[1] ?? '').replace(/\/\*[\s\S]*?\*\//g, '');
    const declaraciones = [...css.matchAll(/([^{}]+)\{[^}]*container-type:\s*([\w-]+)/g)].map((m) => `${m[1].trim()} -> ${m[2]}`);
    expect(declaraciones).toEqual([':host -> inline-size', ':host(.ms-sin-contenedor) -> normal']);
  });

  it('NEGATIVA: las 13 tiras que viven en una fila siguen pasando [contenedor]="false"', () => {
    const enFila: [string, string][] = [
      ['finanzas/pages/finanzas-calendario-pagos.component.ts', 'El tope del día'],
      ['compras/lo-pedido.component.ts', 'Lo pedido, en cifras'],
      ['compras/pages/compras-catalogo-precios.component.ts', 'Lista de precios'],
      ['compras/pages/compras-costos-matriz.component.ts', 'Coincidencia de '],
      ['compras/pages/compras-mantenimiento-diferencias.component.ts', 'Coincidencia de la ficha'],
      ['compras/pages/compras-mantenimiento-en-ceros.component.ts', 'Costo o precio en cero'],
      ['compras/pages/compras-mantenimiento-sin-clasificar.component.ts', 'Sin clasificar'],
      ['tienda/pages/tienda-cambios-precio.component.ts', 'Resumen del día'],
      ['logistica/pages/logistica-actividad.component.ts', 'Actividad del día'],
      ['comercial/components/alta-clientes-duplicados.component.ts', 'Clientes repetidos en Kepler'],
      ['comercial/components/alta-clientes-escritura.component.ts', 'Sucursales que dan de alta clientes en Kepler'],
      ['comercial/pages/comercial-visitas-dia.component.ts', 'Visitas del día'],
      ['compras/pages/compras-kepler-escritura.component.ts', 'Sucursales que escriben en Kepler'],
    ];
    const sinApagar = enFila
      .filter(([archivo, rotulo]) => {
        const fuente = readFileSync(join(__dirname, '../../../modules', archivo), 'utf8');
        const etiqueta = [...fuente.matchAll(/<app-metric-strip\b[^>]*>/g)].map((m) => m[0]).find((t) => t.includes(rotulo));
        return !etiqueta?.includes('[contenedor]="false"');
      })
      .map(([archivo]) => archivo);
    expect(sinApagar).toEqual([]);
  });
});
