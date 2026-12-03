import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { Subject } from 'rxjs';
import { MessageService } from 'primeng/api';
import { FinanzasSolicitudesComponent } from './finanzas-solicitudes.component';
import { ExpenseProofsSocketService } from '../expense-proofs-socket.service';
import type { ExpenseRequestRow, ExpenseRequestsReport } from '../../comercial/comercial.service';

/**
 * `[GZ.5]` Candado del rediseño de **Gastos** (`/finanzas/gastos-tablero`): la pantalla
 * dejó de navegarse por la etapa de Kepler y pasó a navegarse por **a quién le toca** el
 * siguiente paso, que es el patrón de `/finanzas/mis-gastos`.
 *
 * Lo que cuida es lo que haría perder trabajo o publicar un número que no es:
 *
 * 1. **Abre en «Todas»** (decisión de Edgar, 2026-12-03). Si un día vuelve a abrir en una
 *    bandeja, la gente ve una porción y cree que es el total.
 * 2. **Las bandejas suman el total**: una etapa que cayera en dos —o en ninguna— haría que
 *    el encabezado y la tabla contaran universos distintos sin avisarlo.
 * 3. **Cada fila dice a quién le toca**, con palabra y no sólo con color.
 * 4. ⛔ **El tope se declara** cuando `kpis.total` (un COUNT(*) del universo) supera a las
 *    filas traídas — y **NO** se declara cuando coinciden. Las dos direcciones, porque un
 *    aviso que sale siempre deja de leerse y uno que no sale nunca es el que costó
 *    `[CG.127]`: 248 movimientos publicados, 100 pintados, 148 invisibles.
 * 5. **El link viejo sigue abriendo donde prometía**: `?etapa=capturar` cae en la bandeja
 *    que contiene esa etapa, no en un estado por omisión silencioso.
 */

const FILA = (over: Partial<ExpenseRequestRow> = {}): ExpenseRequestRow => ({
  folio: over.folio ?? Math.random().toString(36).slice(2),
  sucursal: '02',
  sucursal_nombre: 'La Piedad',
  fecha: '2026-12-01',
  importe: 100,
  solicitante: 'A. MENDOZA',
  beneficiario: 'CFE',
  acreedor: 'CFE',
  concepto: 'Energia electrica',
  estado: 'A',
  aplicada: false,
  gasto_folio: null,
  lead_days: null,
  cuenta_clave: null,
  cuenta_grupo: null,
  ...over,
} as ExpenseRequestRow);

const REPORTE = (rows: ExpenseRequestRow[], total?: number): ExpenseRequestsReport => ({
  kpis: {
    total: total ?? rows.length,
    importe: rows.reduce((a, b) => a + Number(b.importe || 0), 0),
    pendientes: 0, pendientes_importe: 0, aplicadas: 0,
  },
  rows,
});

describe('[GZ.5] Gastos: las bandejas ordenan por a quién le toca', () => {
  let http: HttpTestingController;

  /** Monta la pantalla y contesta TODO lo que pide al arrancar, no sólo las solicitudes. */
  function montar(reporte: ExpenseRequestsReport, params: Record<string, string> = {}) {
    TestBed.configureTestingModule({
      imports: [FinanzasSolicitudesComponent],
      providers: [
        provideHttpClient(), provideHttpClientTesting(), provideRouter([]), MessageService,
        // El socket real abriría una conexión de verdad desde la prueba.
        { provide: ExpenseProofsSocketService, useValue: { connected: signal(false), change$: new Subject(), connect: () => undefined, disconnect: () => undefined } },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(params) } } },
      ],
    });
    const fix = TestBed.createComponent(FinanzasSolicitudesComponent);
    fix.detectChanges();
    http = TestBed.inject(HttpTestingController);
    for (const req of http.match(() => true)) {
      const u = req.request.url;
      if (u.includes('expenses/requests')) req.flush(reporte);
      else if (u.includes('sin-folio')) req.flush({ kpis: { total: 0, importe: 0 }, rows: [] });
      else if (u.includes('sucursales')) req.flush([]);
      else if (u.includes('filters')) req.flush({ areas: [] });
      else req.flush({});
    }
    fix.detectChanges();
    return fix;
  }

  afterEach(() => http?.verify({ ignoreCancelled: true }));

  it('abre en «Todas», no en una bandeja: una porción no se puede leer como el total', () => {
    const c = montar(REPORTE([FILA()])).componentInstance;
    expect(c.etapa()).toBe('todas');
    expect(c.visibles().length).toBe(1);
  });

  it('cada etapa cae en UNA bandeja y las bandejas suman el total', () => {
    // Una fila de cada clase, construidas por lo que el clasificador mira: estado y aplicada.
    const filas = [
      FILA({ folio: 'A1', estado: 'N', aplicada: false }),   // por autorizar  -> Kepler
      FILA({ folio: 'A2', estado: 'A', aplicada: false }),   // por ejercer    -> Kepler
      FILA({ folio: 'A3', estado: 'A', aplicada: true }),    // sin expediente -> quien gastó
      FILA({ folio: 'A4', estado: 'C', aplicada: true }),    // cancelada      -> cerrados
    ];
    const c = montar(REPORTE(filas)).componentInstance;
    const n = c.conteos();
    expect(n['kepler'].n).toBe(2);
    expect(n['quien_gasto'].n).toBe(1);
    expect(n['cerrados'].n).toBe(1);
    expect(n['finanzas'].n).toBe(0);
    // La suma de las bandejas ES el total: ni una fila contada dos veces ni perdida.
    expect(n['kepler'].n + n['quien_gasto'].n + n['finanzas'].n + n['cerrados'].n).toBe(n['todas'].n);
    expect(n['todas'].n).toBe(filas.length);
  });

  it('el titular nombra a quien le toca, y dice que el monto lleva impuestos', () => {
    const c = montar(REPORTE([FILA({ estado: 'A', aplicada: true, importe: 500 })])).componentInstance;
    expect(c.lead()).toContain('espera a quien lo hizo');
    expect(c.lead()).toContain('con impuestos');
  });

  it('la fila dice a quién le toca con PALABRA, no sólo con color', () => {
    const c = montar(REPORTE([FILA()])).componentInstance;
    expect(c.tocaA(FILA({ estado: 'N', aplicada: false })).label).toBe('Kepler');
    expect(c.tocaA(FILA({ estado: 'A', aplicada: true })).label).toBe('Quien gastó');
    expect(c.tocaA(FILA({ estado: 'C', aplicada: true })).label).toBe('Cancelada');
  });

  /**
   * ⛔ `[GZ.5d]` **La columna es la ETAPA, como en Mis gastos** (Edgar, 2026-12-03). Lo que se
   * cuida: que el nombre y la barrita digan el MISMO paso, que una cancelada no se dibuje como
   * avanzada (Kepler no guarda dónde se canceló) y que a quién le toca —lo que decía la columna
   * anterior— siga llegando al lector de pantalla.
   */
  describe('[GZ.5d] la columna Etapa', () => {
    const fix = () => montar(REPORTE([FILA()])).componentInstance;

    it('nombra la etapa y marca el paso que toca, con la barrita del mismo largo siempre', () => {
      const c = fix();
      const casos: [Partial<ExpenseRequestRow>, string, number][] = [
        [{ estado: 'N', aplicada: false }, 'Por autorizar', 1],
        [{ estado: 'A', aplicada: false }, 'Por ejercer', 2],
        [{ estado: 'A', aplicada: true }, 'Por capturar', 3],
      ];
      for (const [patch, nombre, paso] of casos) {
        const f = FILA(patch);
        expect(c.nombreDeEtapa(f)).toBe(nombre);
        const ruta = c.rutaDeFila(f);
        expect(ruta.length).toBe(5);
        expect(ruta[paso - 1]).toBe('actual');
        expect(ruta.filter((s: string) => s === 'hecho').length).toBe(paso - 1);
        expect(c.resumenDeFila(f)).toContain(`Paso ${paso} de 5`);
      }
    });

    it('⛔ una cancelada NO se dibuja como avanzada: se corta, y lo dice', () => {
      const c = fix();
      const f = FILA({ estado: 'C', aplicada: true });
      expect(c.nombreDeEtapa(f)).toBe('Cancelada');
      expect(c.rutaDeFila(f)).toEqual(['mal', 'cortado', 'cortado', 'cortado', 'cortado']);
      expect(c.resumenDeFila(f)).toContain('la ruta termina');
      // Y una cerrada sí tiene sus cinco pasos hechos: cerrado y cancelado no son lo mismo.
      expect(c.resumenDeFila(FILA({ estado: 'A', aplicada: true, folio: 'Z9' }))).not.toContain('termina');
    });

    it('⛔ a quién le toca no se pierde al quitar la pastilla: viaja en el texto del lector', () => {
      const c = fix();
      expect(c.resumenDeFila(FILA({ estado: 'N', aplicada: false }))).toContain('Le toca a Kepler');
      expect(c.resumenDeFila(FILA({ estado: 'A', aplicada: true }))).toContain('Le toca a Quien gastó');
    });

    /**
     * ⛔ Los métodos pueden estar bien y la columna no pintarse: la anterior sólo existía en la
     * bandeja «Todas». Esto mira la PANTALLA — el encabezado, los cinco tramos de la barrita y
     * que la barra sea decoración del texto (aria-hidden), estando en una bandeja cualquiera.
     */
    it('⛔ la columna se PINTA, también dentro de una bandeja', () => {
      const f = montar(REPORTE([FILA({ folio: 'B1', estado: 'N', aplicada: false })]), { etapa: 'kepler' });
      const el = f.nativeElement as HTMLElement;
      const ths = [...el.querySelectorAll('th')].map((t) => (t as HTMLElement).textContent?.trim());
      expect(ths).toContain('Etapa');
      expect(ths).not.toContain('Le toca a');
      expect(el.querySelectorAll('app-ruta-mini .rm-seg').length).toBe(5);
      expect(el.querySelector('app-ruta-mini .rm-barra')?.getAttribute('aria-hidden')).toBe('true');
      expect(el.textContent).toContain('Por autorizar');
    });
  });

  it('⛔ declara el tope cuando faltan filas, y NO lo declara cuando no faltan', () => {
    // Negativo primero: sin truncamiento, ningún aviso. Un aviso permanente no se lee.
    const sano = montar(REPORTE([FILA(), FILA()])).componentInstance;
    expect(sano.tope().truncado).toBe(false);
    expect(sano.leadContexto()).not.toContain('cargados');
    TestBed.resetTestingModule();

    // Positivo: el COUNT(*) del universo dice 1270 y sólo llegaron 2.
    const topado = montar(REPORTE([FILA(), FILA()], 1270)).componentInstance;
    expect(topado.tope()).toMatchObject({ total: 1270, cargadas: 2, truncado: true });
    expect(topado.leadContexto()).toContain('2 cargados de 1270');
  });

  it('un link viejo con una etapa de Kepler cae en la bandeja que la contiene', () => {
    const c = montar(REPORTE([FILA()]), { etapa: 'capturar' }).componentInstance;
    expect(c.etapa()).toBe('quien_gasto');
  });
});
