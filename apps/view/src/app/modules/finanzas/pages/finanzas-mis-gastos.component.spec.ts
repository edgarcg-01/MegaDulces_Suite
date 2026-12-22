import { ComponentFixture, TestBed } from '@angular/core/testing';
import { LOCALE_ID } from '@angular/core';
import { registerLocaleData } from '@angular/common';
import localeEsMx from '@angular/common/locales/es-MX';
import { provideHttpClient } from '@angular/common/http';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { FinanzasMisGastosComponent } from './finanzas-mis-gastos.component';
import type { ExpedienteDelDia, ExpenseProofsReport } from '../comprobaciones.service';
import { BuscadorGastosEstado } from '../components/buscador-gastos.estado';
import { PermissionsService } from '../../../core/services/permissions.service';

/**
 * `[GX.33]` / `[GX.97]` Candado de **Mis gastos**, la pantalla de quien LEVANTA el gasto.
 *
 * v2 (2026-11-06): una lista con un filtro por **a quién le toca** — Te toca · Esperan a Finanzas ·
 * Esperan a Kepler · Cerrados. Lo que cuida: que no afirme lo que no sabe (un error no es «no
 * levantaste nada», un corte se declara), que lo terminado salga aunque Kepler haya cancelado la
 * solicitud (`[GX.92]`), y que el recorte a lo propio no viva acá.
 */

const FILA = (over: Partial<ExpenseProofsReport['rows'][number]> = {}) => ({
  id: 'p1', solicitante: 'PREVENCION', departamento: 'PREVENCION', departamento_code: null,
  sucursal: '01', fecha_gasto: '2026-09-25', folio_solicitud: '0049641', proveedor: 'CAPUFE',
  importe: 387.25, files: [], comentarios: null, status: 'recibida', validated_by: null,
  validated_at: null, motivo_rechazo: null, created_by: 'demo_captura',
  created_at: '2026-09-25T15:00:00.000Z', ...over,
}) as ExpenseProofsReport['rows'][number];

const REPORTE = (over: Partial<ExpenseProofsReport> = {}): ExpenseProofsReport => ({
  kpis: { total: 3, recibidas: 2, validadas: 1, rechazadas: 0, en_revision: 0 },
  rows: [FILA(), FILA({ id: 'p2', status: 'validada', folio_solicitud: '0049651', etapa: 'ejercido', gasto_folios: ['0008879'] })],
  ...over,
});

describe('FinanzasMisGastosComponent', () => {
  let fix: ComponentFixture<FinanzasMisGastosComponent>;
  let c: FinanzasMisGastosComponent;
  let http: HttpTestingController;
  let queryVale: string | null = null;

  beforeAll(() => registerLocaleData(localeEsMx));

  beforeEach(() => {
    queryVale = null;
    TestBed.configureTestingModule({
      imports: [FinanzasMisGastosComponent],
      // `[GX.41]` El router va de verdad: los botones son `routerLink` con queryParams, y con un
      // doble no se podría comprobar que el folio Y la sucursal viajan.
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), { provide: LOCALE_ID, useValue: 'es-MX' },
        BuscadorGastosEstado,
        { provide: ActivatedRoute, useValue: { snapshot: { get queryParamMap() { return convertToParamMap(queryVale ? { vale: queryVale } : {}); } } } }],
    });
    http = TestBed.inject(HttpTestingController);
  });

  // [PGP.123] G-AUD.16: el panel de un vale validado pide su gasto (X-A-10) él mismo; aquí se contesta vacío.
  afterEach(() => { for (const r of http.match((x) => x.url.endsWith('/gasto-kepler'))) if (!r.cancelled) r.flush(null); http.verify(); });

  const montar = (r: ExpenseProofsReport | null = REPORTE()) => {
    fix = TestBed.createComponent(FinanzasMisGastosComponent);
    c = fix.componentInstance;
    const req = http.expectOne((x) => x.url.includes('/finance/expenses/proofs/mine'));
    if (r) req.flush(r); else req.flush('boom', { status: 500, statusText: 'Server Error' });
    fix.detectChanges();
    return req;
  };
  const txt = () => fix.nativeElement.textContent as string;
  const ver = (filtro: string) => { c.elegir(filtro); fix.detectChanges(); };

  /**
   * ⭐ El recorte a lo propio lo hace el SERVIDOR (`/mine`, por token). Si esta pantalla
   * pidiera la colección y filtrara acá, un error suyo mostraría el gasto ajeno.
   */
  it('pide /mine, no la colección', () => {
    const req = montar();
    expect(req.request.method).toBe('GET');
    expect(req.request.url).toContain('/mine');
  });

  it('muestra lo levantado, con su folio y su proveedor', () => {
    montar();
    expect(txt()).toContain('0049641');
    expect(txt()).toContain('CAPUFE');
  });

  /** ⭐ La única acción primaria: antes «Mis gastos» no tenía entrada a la captura. */
  // `[PGP.122.10]` Se llama como su pestaña: «Capturar gasto» no decía que ahí también se pide.
  it('⭐ ofrece «Pedir un gasto», que lleva a la captura', () => {
    montar();
    const a = fix.nativeElement.querySelector('a.mg-capturar') as HTMLAnchorElement;
    expect(a?.textContent).toContain('Pedir un gasto');
    expect(a?.getAttribute('href')).toBe('/finanzas/gastos');
  });

  /** ⛔ Un error NO es «no levantaste nada»: esa afirmación manda a capturar de nuevo. */
  it('⛔ un error se dice, no se disfraza de lista vacía', () => {
    montar(null);
    expect(c.error()).not.toBe('');
    expect(txt()).toContain('No se pudieron cargar tus gastos');
    expect(txt()).not.toContain('Nada te toca');
  });

  describe('[GX.97] el filtro por a quién le toca', () => {
    const MEZCLA = () => REPORTE({
      rows: [
        FILA({ id: 'r1', status: 'rechazada', folio_solicitud: '0000001', motivo_rechazo: 'Falta la factura', sucursal: '02' }),
        FILA({ id: 'a1', status: 'aprobada', folio_solicitud: '0000002', provisional: true }),
        FILA({ id: 'e1', status: 'recibida', folio_solicitud: '0000003' }),
        FILA({ id: 'k1', status: 'validada', folio_solicitud: '0000004', etapa: 'autorizado', gasto_folios: [] }),
        FILA({ id: 'c1', status: 'validada', folio_solicitud: '0000005', etapa: 'cancelado_kepler', gasto_folios: [] }),
        FILA({ id: 'c2', status: 'validada', folio_solicitud: '0000006', etapa: 'ejercido', gasto_folios: ['0008879'] }),
      ],
      asignados: [{ sucursal: '00', folio: '0000007', fecha: '2026-10-01', importe: 100, solicita: 'X', destinatario: 'PROV ASIGNADO', concepto: 'C', estado: 'A', aplicada: false, vinculado_por: 'solicita' }],
    });

    it('cuenta cada lado, y el conteo va DENTRO del filtro', () => {
      montar(MEZCLA());
      expect(c.opciones().map((o) => [o.value, o.count])).toEqual([['tu', 3], ['finanzas', 1], ['kepler', 1], ['cerrado', 2]]);
    });

    it('arranca en lo que te toca, con la respuesta arriba', () => {
      montar(MEZCLA());
      expect(c.filtro()).toBe('tu');
      expect(txt()).toContain('Te tocan 3 vales.');
    });

    it('sin nada que te toque, arranca en el primer lado con algo (no obliga a dar un clic)', () => {
      montar(REPORTE({ rows: [FILA({ status: 'recibida' })] }));
      expect(c.filtro()).toBe('finanzas');
      expect(txt()).toContain('Nada te toca.');
    });

    it('el devuelto dice su motivo, en rojo, y ofrece capturarlo de nuevo con su folio y sucursal', () => {
      montar(MEZCLA());
      expect(txt()).toContain('Te lo devolvieron: Falta la factura. Captúralo de nuevo.');
      expect(fix.nativeElement.querySelector('.mg-mal')).not.toBeNull();
      const a = [...fix.nativeElement.querySelectorAll('a')].find((x) => (x as HTMLElement).textContent?.includes('Capturar de nuevo')) as HTMLAnchorElement;
      expect(a.getAttribute('href')).toContain('folio=0000001');
      expect(a.getAttribute('href')).toContain('sucursal=02');
    });

    it('el aprobado que debe la factura lo dice, y su botón es «Subir la factura»', () => {
      montar(MEZCLA());
      expect(txt()).toContain('Te toca subir la factura del pago');
      expect(txt()).toContain('Subir la factura');
    });

    it('[GX.46] el asignado no abre el visor (no tiene expediente); ofrece subir la evidencia', () => {
      montar(MEZCLA());
      const folios = [...fix.nativeElement.querySelectorAll('button.mg-folio')].map((b) => (b as HTMLElement).textContent?.trim());
      expect(folios).not.toContain('0000007');
      expect(txt()).toContain('0000007');
      expect(txt()).toContain('Falta que subas la evidencia');
    });

    it('lo revisado sin gasto espera a Kepler y dice a qué', () => {
      montar(MEZCLA());
      ver('kepler');
      expect(txt()).toContain('0000004');
      expect(txt()).toContain('Autorizada: falta generar el gasto en Kepler');
    });

    /** ⭐ El defecto medido: la solicitud cancelada no cerraba nunca. */
    it('⭐ lo revisado con la solicitud cancelada en Kepler está en Cerrados, y dice por qué', () => {
      montar(MEZCLA());
      ver('cerrado');
      expect(txt()).toContain('0000005');
      expect(txt()).toContain('Solicitud cancelada en Kepler');
      expect(txt()).toContain('0000006');
      expect(txt()).toContain('0008879');
    });

    /**
     * `[PGP.123]` G.15 — Observación de usuario (2026-11-21): «Folio» era el de la solicitud y el de la comprobación vivía
     * como «XA1001-…» debajo de «Cómo cerró»; costó encontrarlo. Ahora cada uno tiene su columna, uno junto al otro.
     */
    describe('[PGP.123] G.15 el folio de la solicitud y el de la comprobación, cada uno con su columna', () => {
      const encabezados = () => [...fix.nativeElement.querySelectorAll('th')].map((t) => (t as HTMLElement).textContent?.trim());
      const fila = (folio: string) => [...fix.nativeElement.querySelectorAll('tbody tr')]
        .find((tr) => (tr as HTMLElement).textContent?.includes(folio)) as HTMLElement;
      const comprobacion = (folio: string) => (fila(folio).querySelector('td.mg-c-comp') as HTMLElement | null)?.textContent?.trim();

      it('en Cerrados: «Folio de solicitud» y junto «Folio de comprobación», con el X-A-10 en su celda (ya no «XA1001-…» abajo)', () => {
        montar(MEZCLA());
        ver('cerrado');
        const th = encabezados();
        expect(th[0]).toBe('Folio de solicitud');
        expect(th[1]).toBe('Folio de comprobación');
        expect(comprobacion('0000006')).toBe('0008879');
        expect(txt()).not.toContain('XA1001-');
        // La cancelada en Kepler no tiene comprobación: la celda lo dice sin inventar un folio.
        expect(comprobacion('0000005')).toContain('sin comprobación todavía');
      });

      it('con 8 columnas dice qué hace en estrecho: se apila (dt-scope + dt-stack), cada celda con su rótulo y role=cell', () => {
        montar(MEZCLA());
        ver('cerrado');
        const raiz = fix.nativeElement as HTMLElement;
        expect(raiz.querySelector('.mg.dt-scope')).not.toBeNull();
        expect(raiz.querySelector('p-table.dt-stack')).not.toBeNull();
        const celdas = [...fila('0000006').querySelectorAll(':scope > td')] as HTMLElement[];
        expect(celdas.every((td) => td.getAttribute('role') === 'cell')).toBe(true);
        // La identidad (el folio) y la acción no llevan rótulo; las demás, el de su columna.
        expect(celdas[0].classList.contains('dt-id')).toBe(true);
        expect(celdas[0].hasAttribute('data-label')).toBe(false);
        expect(celdas.map((td) => td.getAttribute('data-label')).filter(Boolean)).toEqual(['Folio de comprobación', 'Proveedor', 'Etapa', 'Cómo cerró', 'Se mandó', 'Importe']);
        expect(celdas[celdas.length - 1].classList.contains('dt-actions')).toBe(true);
      });

      it('en Esperan a Kepler la columna está (es lo que falta); en Te toca y Esperan a Finanzas no (todavía no puede haberla)', () => {
        montar(MEZCLA());
        ver('kepler');
        expect(encabezados()).toContain('Folio de comprobación');
        expect(comprobacion('0000004')).toContain('sin comprobación todavía');
        ver('tu');
        expect(encabezados()).toContain('Folio de solicitud');
        expect(encabezados()).not.toContain('Folio de comprobación');
        ver('finanzas');
        expect(encabezados()).not.toContain('Folio de comprobación');
      });

      it('el gasto que la Suite acaba de generar (G.14) sale en la columna aunque el ODS todavía no lo vea; el cancelado no', () => {
        const GK = (gasto: object) => ({ comprobacion: { listo: false, quien: 'nadie', texto: '' }, escritura: { abierta: true, motivo: null, detalle: null }, gasto });
        montar(REPORTE({ rows: [
          FILA({ id: 'g1', status: 'validada', folio_solicitud: '0000222', etapa: 'autorizado', gasto_folios: [],
            gasto_kepler: GK({ status: 'written', folio: '0000178', poliza: 'kdc22611/D/5498', nota: null }) } as never),
          FILA({ id: 'g2', status: 'validada', folio_solicitud: '0000099', etapa: 'autorizado', gasto_folios: [],
            gasto_kepler: GK({ status: 'cancelled', folio: '0000093', poliza: null, nota: 'Kepler canceló el gasto' }) } as never),
        ] }));
        ver('kepler');
        expect(comprobacion('0000222')).toBe('0000178');
        expect(comprobacion('0000099')).toContain('sin comprobación todavía');
      });
    });

    it('lo que sigue sin cerrar suma te toca + Finanzas + Kepler, nunca lo cerrado', () => {
      montar(MEZCLA());
      // 4 filas abiertas de 387.25 + el asignado de 100
      expect(c.sinCerrar()).toBeCloseTo(387.25 * 4 + 100, 2);
    });

    it('⛔ un estado que no sabe ubicar lo avisa', () => {
      montar(REPORTE({ rows: [FILA({ status: 'raro' })] }));
      expect(txt()).toContain('con un estado que esta pantalla no sabe ubicar');
    });
  });

  /** `[GX.95]` Un corte se DICE. Sin el campo (servidor viejo) no se afirma nada. */
  describe('[GX.95] los cortes declarados', () => {
    it('cerrados recortados: lo dice, con el total del servidor', () => {
      montar(REPORTE({ cerrados_truncados: true, kpis: { total: 400, recibidas: 0, validadas: 354, rechazadas: 0 } }));
      expect(txt()).toContain('hay 354 en total');
    });

    it('asignados recortados: lo dice', () => {
      montar(REPORTE({ asignados_truncados: true }));
      expect(txt()).toContain('Kepler te asignó más solicitudes de las que caben');
    });

    it('sin los campos no se afirma ni que está completa ni que está cortada', () => {
      montar(REPORTE());
      expect(c.cortes()).toEqual([]);
    });
  });

  describe('[GX.97] la búsqueda', () => {
    it('quien sólo captura tiene su caja; espera a que deje de escribir', () => {
      vi.useFakeTimers();
      try {
        TestBed.inject(PermissionsService).load({ FINANCE_EXPENSES_CAPTURAR: true }, 'capturista', 'jwt');
        montar();
        expect(fix.nativeElement.querySelector('input[type=search]')).not.toBeNull();
        c.escribir('pape');
        c.escribir('papeleria');
        http.expectNone((x) => x.url.includes('/mine'));
        vi.advanceTimersByTime(450);
        const req = http.expectOne((x) => x.url.includes('/mine'));
        expect(req.request.params.get('search')).toBe('papeleria');
        req.flush(REPORTE());
      } finally { vi.useRealTimers(); }
    });

    /** `[GX.88]` Quien aprueba ya tiene el buscador de arriba: una sola caja por pestaña. */
    /** `[GX.101]` Quien aprueba tiene el buscador de gastos junto al título: UNA caja, no dos. */
    it('⛔ quien aprueba tiene UNA caja: la del buscador de gastos, junto al título', () => {
      TestBed.inject(PermissionsService).load({ FINANCE_EXPENSES_COMPROBAR: true }, 'tesoreria', 'jwt');
      montar();
      const cajas = fix.nativeElement.querySelectorAll('input[type=search]');
      expect(cajas.length).toBe(1);
      expect((cajas[0] as HTMLElement).closest('.surf-page-head app-buscador-gastos')).not.toBeNull();
    });
  });

  /** `[GX.91]` La captura manda aquí con ?vale=<id> cuando el folio ya tenía un vale tuyo. */
  it('[GX.91] con ?vale=<id> abre ese vale (si es tuyo, o sea si vino en la lista)', () => {
    queryVale = 'p1';
    montar();
    expect(c.abierto()?.id).toBe('p1');
  });

  it('[GX.91] con ?vale de un vale que no es tuyo no abre nada', () => {
    queryVale = 'ajeno';
    montar();
    expect(c.abierto()).toBeNull();
  });

  /**
   * `[GX.73]` **El refresco en segundo plano.** Que refresque, que NO parpadee ni pise la lista
   * buena con un error, que no le cambie la fila a quien la está leyendo, que no se encimen dos
   * pedidos — y `[GX.97]` que un fallo se DIGA.
   */
  describe('[GX.73] el refresco en segundo plano', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());
    const pedidoMine = () => http.expectOne((x) => x.url.includes('/finance/expenses/proofs/mine'));

    it('⭐ al minuto vuelve a pedir lo suyo y aplica el estado nuevo', () => {
      montar();
      vi.advanceTimersByTime(60_000);
      const req = pedidoMine();
      expect(c.cargando()).toBe(false); // sin aviso de carga: la lista no parpadea
      req.flush(REPORTE({ rows: [FILA({ status: 'aprobada' })] }));
      expect(c.filas()[0].status).toBe('aprobada');
    });

    it('⛔ con un vale abierto NO refresca (no le mueve la fila a quien la lee)', () => {
      montar();
      c.abrir(FILA());
      vi.advanceTimersByTime(60_000);
      http.expectNone((x) => x.url.includes('/mine'));
    });

    it('⛔ un refresco que falla NO pisa la lista buena, pero lo DICE', () => {
      montar();
      vi.advanceTimersByTime(60_000);
      pedidoMine().flush('boom', { status: 500, statusText: 'Server Error' });
      fix.detectChanges();
      expect(c.error()).toBe('');
      expect(c.filas().length).toBe(2);
      expect(txt()).toContain('No se pudo actualizar a las');
    });

    it('el siguiente refresco que sale bien quita el aviso', () => {
      montar();
      vi.advanceTimersByTime(60_000);
      pedidoMine().flush('boom', { status: 500, statusText: 'Server Error' });
      vi.advanceTimersByTime(60_000);
      pedidoMine().flush(REPORTE());
      expect(c.refrescoFallo()).toBeNull();
    });

    it('⛔ no encima dos refrescos: si el anterior sigue en vuelo, espera', () => {
      montar();
      vi.advanceTimersByTime(60_000);
      const primero = pedidoMine();
      vi.advanceTimersByTime(60_000);
      http.expectNone((x) => x.url.includes('/mine'));
      primero.flush(REPORTE());
    });
  });

  /**
   * `[GX.88]` **El buscador de gastos vive ARRIBA de las pestañas** (en el shell). En Mis gastos
   * sólo lo tiene quien aprueba; el vale elegido se abre aquí con lo que esta pantalla ofrece.
   */
  describe('[GX.88] el buscador de arriba', () => {
    const estado = () => TestBed.inject(BuscadorGastosEstado);
    const conPermiso = () => TestBed.inject(PermissionsService).load({ FINANCE_EXPENSES_COMPROBAR: true }, 'tesoreria', 'jwt');

    /** `[GX.101]` El encabezado (con la caja) se queda; lo de abajo se cambia por los resultados. */
    it('con una búsqueda activa, la lista se cambia por los resultados — el encabezado y el visor no', () => {
      conPermiso();
      montar();
      estado().busqueda.set('papeleria');
      fix.detectChanges();
      expect(c.buscandoArriba()).toBe(true);
      expect(fix.nativeElement.querySelector('.surf-page-head app-buscador-gastos')).not.toBeNull();
      expect(fix.nativeElement.querySelector('app-segmented')).toBeNull();
      expect(fix.nativeElement.querySelector('app-vale-gasto-peek')).not.toBeNull();
      estado().limpiar();
      fix.detectChanges();
      expect(fix.nativeElement.querySelector('app-segmented')).not.toBeNull();
    });

    it('⛔ quien sólo captura no busca: la pantalla nunca se esconde', () => {
      TestBed.inject(PermissionsService).load({ FINANCE_EXPENSES_CAPTURAR: true }, 'capturista', 'jwt');
      montar();
      estado().busqueda.set('papeleria');
      fix.detectChanges();
      expect(c.buscandoArriba()).toBe(false);
      expect(fix.nativeElement.querySelector('.surf-page-head')).not.toBeNull();
    });

    it('el vale elegido se abre aquí: se ve y se le puede sumar evidencia', () => {
      conPermiso();
      montar();
      estado().abrir({ id: 'x1', folio_solicitud: '0010287', status: 'aprobada', files: [] } as unknown as ExpedienteDelDia);
      expect(c.abierto()?.id).toBe('x1');
      // [PGP.122.23] Cancelar se ofrece siempre en Mis gastos; el panel sólo lo pinta si el vale trae su cancelacion (lo
      // manda /mine): el que llega del buscador no la trae, así que ahí no se ve.
      expect(c.accionesDelVale()).toEqual(['agregar_evidencia', 'cancelar_solicitud']);
    });

    it('un rechazado elegido no ofrece sumar evidencia', () => {
      conPermiso();
      montar();
      estado().abrir({ id: 'x2', status: 'rechazada', files: [] } as unknown as ExpedienteDelDia);
      expect(c.accionesDelVale()).toEqual(['cancelar_solicitud']);
    });
    // `[GX.116]` «Editar» sólo donde el servidor dejaría guardar: la solicitud que nació en la Suite no lo ofrece.
    it('[GX.116] el vale capturado que espera firma ofrece Editar; la solicitud que nació en la Suite, no', () => {
      conPermiso();
      montar();
      estado().abrir({ id: 'x3', status: 'recibida', origen: 'humano', files: [] } as unknown as ExpedienteDelDia);
      expect(c.accionesDelVale()).toContain('editar');
      estado().abrir({ id: 'x4', status: 'recibida', origen: 'solicitud', files: [] } as unknown as ExpedienteDelDia);
      expect(c.accionesDelVale()).not.toContain('editar');
      // Ya aprobado: ninguno.
      estado().abrir({ id: 'x5', status: 'aprobada', origen: 'humano', files: [] } as unknown as ExpedienteDelDia);
      expect(c.accionesDelVale()).not.toContain('editar');
    });
  });

  /**
   * `[GX.106]` **La fecha en que se mandó, en vez de los días** (pedido del usuario, 2026-11-09: «lo de
   * días cámbialo por la fecha en que se mandó»). Los días quedan sólo para lo atorado, en palabras.
   */
  /** `[PGP.123]` G-RED.2 — La barrita de la ruta en cada fila: los mismos pasos que el panel, en palabras para el lector. */
  describe('[PGP.123] G-RED.2 la barrita de la ruta en la fila', () => {
    const segs = (folio: string) => {
      const fila = [...fix.nativeElement.querySelectorAll('tr')].find((tr: Element) => tr.textContent?.includes(folio)) as HTMLElement;
      return [...fila.querySelectorAll('.rm-seg')].map((s) => s.getAttribute('data-estado'));
    };

    // G-PAG.1 (2026-11-30): seis, con el pago al final.
    it('un aprobado: seis segmentos, el comprobante toca ahora, y el lector oye el paso', () => {
      montar(REPORTE({ rows: [FILA({ id: 'r1', status: 'aprobada', folio_solicitud: '0000301' })] }));
      ver('tu');
      expect(segs('0000301')).toEqual(['hecho', 'hecho', 'actual', 'pendiente', 'pendiente', 'pendiente']);
      expect(txt()).toContain('Paso 3 de 6, Comprobante: toca ahora');
      expect(txt()).toContain('Pendiente de comprobación');
      // [GZ.5d] La barra la dibuja <app-ruta-mini>; lo que se cuida es que siga siendo decoración
      // del texto: la barra es aria-hidden y el resumen viaja al lado para el lector.
      const mini = fix.nativeElement.querySelector('app-ruta-mini .rm-barra') as HTMLElement;
      expect(mini.getAttribute('aria-hidden')).toBe('true');
    });

    it('⛔ un cerrado sin el gasto de Kepler en la respuesta: el último segmento es «sin leer», no «hecho»', () => {
      montar(REPORTE({ rows: [FILA({ id: 'r2', status: 'validada', folio_solicitud: '0000302', etapa: 'autorizado', gasto_folios: [] })] }));
      ver('kepler');
      expect(segs('0000302')[4]).toBe('sin_medir');
      expect(txt()).not.toContain('Ruta terminada');
    });

    /**
     * G-PAG.1 — El gasto escrito ya no cierra la fila: mientras el cargo tenga saldo, el sexto segmento dice que
     * falta el pago. Es el caso del vale 0000154 de Yurécuaro, medido en prod el 2026-11-30 (saldo $960.00).
     */
    it('cerrado con el gasto escrito y el cargo abierto: el sexto segmento dice que falta el pago', () => {
      const conPago = {
        comprobacion: { listo: false, quien: 'nadie', texto: '' },
        escritura: { abierta: true, motivo: null, detalle: null },
        gasto: { id: 'g', status: 'written', folio: '0000132', poliza: 'kdc22611/D/482', fecha: null, nota: null, intentos: 0, siguiente: null },
        pago: { importe: 960, saldo: 960, pagado: false, parcial: false, documento: null, fecha: null, aplicaciones: 0 },
      };
      montar(REPORTE({ rows: [FILA({ id: 'r3', status: 'validada', folio_solicitud: '0000154', etapa: 'ejercido', gasto_folios: [], gasto_kepler: conPago } as never)] }));
      ver('kepler');
      expect(segs('0000154')).toEqual(['hecho', 'hecho', 'hecho', 'hecho', 'hecho', 'actual']);
      expect(txt()).toContain('Paso 6 de 6, Pago: toca ahora');
      expect(txt()).not.toContain('Ruta terminada');
    });

    it('⛔ la solicitud de Kepler sin vale no tiene barrita: no se le inventa una ruta', () => {
      montar(REPORTE({ rows: [], asignados: [{ sucursal: '00', folio: '0000007', fecha: '2026-10-01', importe: 100, solicita: 'X', destinatario: 'PROV ASIGNADO', concepto: 'C', estado: 'A', aplicada: false, vinculado_por: 'solicita' }] }));
      ver('tu');
      expect(txt()).toContain('0000007');
      expect(fix.nativeElement.querySelectorAll('.rm-seg').length).toBe(0);
    });
  });

  describe('[GX.106] la fecha en que se mandó', () => {
    const ASIGNADO = { sucursal: '00', folio: '0000007', fecha: '2026-10-01', importe: 100, solicita: 'X', destinatario: 'PROV ASIGNADO', concepto: 'C', estado: 'A', aplicada: false, vinculado_por: 'solicita' as const };
    const encabezados = () => [...fix.nativeElement.querySelectorAll('th')].map((t) => (t as HTMLElement).textContent?.trim());
    const fila = (folio: string) => [...fix.nativeElement.querySelectorAll('tbody tr')]
      .find((tr) => (tr as HTMLElement).textContent?.includes(folio)) as HTMLElement;
    const envio = (folio: string) => fila(folio).querySelector('.mg-c-env') as HTMLElement;
    const fecha = (folio: string) => envio(folio).querySelector('.mg-fecha')?.textContent?.trim();

    it('la columna dice «Se mandó» con la fecha; ya no hay «Días»', () => {
      montar(REPORTE({ rows: [FILA({ status: 'recibida', created_at: '2026-09-25T15:00:00.000Z' })] }));
      expect(encabezados()).toContain('Se mandó');
      expect(encabezados()).not.toContain('Días');
      expect(fecha('0049641')).toBe('25/09/26');
    });

    it('⛔ lo mandado en la noche es de ese día, no del siguiente (la marca llega en UTC)', () => {
      // 2026-10-02 03:30 UTC = 2026-10-01 21:30 en México.
      montar(REPORTE({ rows: [FILA({ status: 'recibida', created_at: '2026-10-02T03:30:00.000Z' })] }));
      expect(fecha('0049641')).toBe('01/10/26');
    });

    it('la fecha del gasto va rotulada; la solicitud de Kepler sin vale no la repite', () => {
      montar(REPORTE({
        rows: [FILA({ status: 'aprobada', fecha_gasto: '2026-09-20', created_at: '2026-09-25T15:00:00.000Z' })],
        asignados: [ASIGNADO],
      }));
      expect(fila('0049641').textContent).toContain('gastado el 20/09/26');
      expect(fecha('0049641')).toBe('25/09/26');
      expect(fecha('0000007')).toBe('01/10/26');
      expect(fila('0000007').textContent).not.toContain('gastado el');
    });

    it('[GX.108] la solicitud de Kepler capturada hoy con fecha vieja: «Se mandó» es la captura, y el documento sólo se muestra', () => {
      const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
      montar(REPORTE({ rows: [], asignados: [{ ...ASIGNADO, fecha: '2026-01-15', capturado: hoy }] }));
      const [a, m, d] = hoy.split('-');
      expect(fecha('0000007')).toBe(`${d}/${m}/${a.slice(2)}`);
      // ⛔ No «hace 300 días»: se mandó hoy.
      expect(envio('0000007').querySelector('.mg-atorado')).toBeNull();
      expect(fila('0000007').textContent).toContain('documento del 15/01/26');
    });

    it('[GX.108] sin fecha de captura (servidor viejo) se usa la del documento, y no se repite', () => {
      montar(REPORTE({ rows: [], asignados: [{ ...ASIGNADO, capturado: null }] }));
      expect(fecha('0000007')).toBe('01/10/26');
      expect(fila('0000007').textContent).not.toContain('documento del');
    });

    it('lo abierto de más de un mes dice cuántos días lleva, en palabras; lo reciente, no', () => {
      montar(REPORTE({ rows: [
        FILA({ id: 'v', status: 'recibida', folio_solicitud: '0000111', created_at: '2026-01-05T15:00:00.000Z' }),
        FILA({ id: 'n', status: 'recibida', folio_solicitud: '0000222', created_at: new Date().toISOString() }),
      ] }));
      expect(envio('0000111').querySelector('.mg-atorado')?.textContent).toMatch(/hace \d+ días/);
      expect(envio('0000222').querySelector('.mg-atorado')).toBeNull();
    });

    it('⛔ lo cerrado no está atorado aunque sea viejo', () => {
      montar(REPORTE({ rows: [FILA({ id: 'c', status: 'validada', folio_solicitud: '0000333', etapa: 'ejercido', gasto_folios: ['0008879'], created_at: '2026-01-05T15:00:00.000Z' })] }));
      ver('cerrado');
      expect(fecha('0000333')).toBe('05/01/26');
      expect(envio('0000333').querySelector('.mg-atorado')).toBeNull();
    });

    it('lo abierto va del que se mandó primero al último: por la fecha que se ve', () => {
      montar(REPORTE({ rows: [
        // El gasto de «a» es más viejo, pero «b» se mandó antes: manda la fecha en que se mandó.
        FILA({ id: 'a', status: 'recibida', folio_solicitud: '0000444', fecha_gasto: '2026-09-01', created_at: '2026-10-05T15:00:00.000Z' }),
        FILA({ id: 'b', status: 'recibida', folio_solicitud: '0000555', fecha_gasto: '2026-09-20', created_at: '2026-09-21T15:00:00.000Z' }),
      ] }));
      expect(c.visibles().map((f) => f.folio)).toEqual(['0000555', '0000444']);
    });
  });

  /**
   * `[PGP.123]` G.14 (D1/D2 de Edgar, 2026-11-21) — **Quien pidió el gasto lo genera en Kepler con un clic.** El servidor
   * manda en `/mine` lo mismo que la cola (`gasto_kepler`); la pantalla ofrece «Generar gasto · $importe» sólo donde de
   * verdad se puede, y nada se escribe solo.
   */
  describe('[PGP.123] G.14 «Generar gasto» para quien lo pidió', () => {
    const ABIERTA = { abierta: true, motivo: null, detalle: null };
    const CERRADA = { abierta: false, motivo: 'La escritura de gastos a Kepler todavía está apagada en esta base', detalle: 'x' };
    const KEP = (id: string, folio: string, escritura: typeof ABIERTA | typeof CERRADA) => FILA({
      id, status: 'validada', folio_solicitud: folio, etapa: 'autorizado', gasto_folios: [], importe: 250,
      gasto_kepler: { comprobacion: { listo: true, fecha: '2026-11-20' }, escritura, gasto: null },
    });
    const boton = () => [...fix.nativeElement.querySelectorAll('button')].find((b: Element) => /^s*Generar gasto · /.test(b.textContent ?? '')) as HTMLButtonElement | undefined;

    it('listo y en una base que escribe: el botón lleva la cifra y manda el POST de ESE vale; dos clics, un POST', () => {
      montar(REPORTE({ rows: [KEP('g1', '0000901', ABIERTA)] }));
      ver('kepler');
      expect(boton()?.textContent).toContain('Generar gasto · $250.00');
      expect(txt()).toContain('Listo para generar su gasto en Kepler con un clic');
      boton()!.click();
      boton()!.click();
      fix.detectChanges();
      const reqs = http.match((r) => r.method === 'POST' && r.url.endsWith('/finance/expenses/proofs/g1/reintentar-gasto'));
      expect(reqs.length).toBe(1);
      expect(boton()?.disabled).toBe(true);
      reqs[0].flush({ id: 'g1', status: 'written', folio: '0000125', poliza: 'kdc22611/D/6', fecha: '2026-11-20', nota: null, intentos: 1, siguiente: null });
      http.expectOne((x) => x.url.includes('/finance/expenses/proofs/mine')).flush(REPORTE({ rows: [] }));
      fix.detectChanges();
      expect(txt()).toContain('Gasto generado en Kepler: X-A-10 0000125 · póliza D 6 (nov 2026).');
      expect(c.generando()).toBeNull();
    });

    it('⛔ lo listo en una base cerrada no ofrece el botón: dice por qué', () => {
      montar(REPORTE({ rows: [KEP('g2', '0000902', CERRADA)] }));
      ver('kepler');
      expect(boton()).toBeUndefined();
      expect(txt()).toContain('Lista para generar, pero la escritura de gastos a Kepler todavía está apagada en esta base');
    });

    it('G.16: con la lectura distinta, «Ya lo comparé · Generar» manda lectura_comparada; sin ella no hay botón de generar', () => {
      montar(REPORTE({ rows: [FILA({ id: 'l1', status: 'validada', folio_solicitud: '0000904', etapa: 'autorizado', gasto_folios: [], importe: 250,
        gasto_kepler: { comprobacion: { listo: false, motivo: 'lectura_distinta', quien: 'sucursal', texto: 'La lectura del comprobante dice $6,000.00 y la solicitud $250.00: compáralos antes de generar el gasto' }, escritura: ABIERTA, gasto: null } })] }));
      ver('kepler');
      expect(boton()).toBeUndefined();
      const comparar = [...fix.nativeElement.querySelectorAll('button')].find((b: Element) => /Ya lo comparé · Generar \$250\.00/.test(b.textContent ?? '')) as HTMLButtonElement;
      expect(comparar).toBeTruthy();
      expect(txt()).toContain('compáralos antes de generar el gasto');
      comparar.click();
      const r = http.expectOne((x) => x.method === 'POST' && x.url.endsWith('/l1/reintentar-gasto'));
      expect(r.request.body).toEqual({ lectura_comparada: true });
      r.flush({ id: 'l1', status: 'written', folio: '0000132', poliza: 'kdc22611/D/9', fecha: '2026-11-21', nota: null, intentos: 1, siguiente: null });
      http.expectOne((x) => x.url.includes('/finance/expenses/proofs/mine')).flush(REPORTE({ rows: [] }));
    });

    /** `[PGP.123]` G-AUD.14 — Lo que Kepler canceló: «Generar otra vez» gris, y el segundo clic confirma; nunca «Generar gasto». */
    it('G-AUD.14: un gasto cancelado en Kepler pide confirmar antes de escribir otro', () => {
      montar(REPORTE({ rows: [FILA({ id: 'x1', status: 'validada', folio_solicitud: '0000905', etapa: 'autorizado', gasto_folios: [], importe: 250,
        gasto_kepler: { comprobacion: { listo: true, fecha: '2026-11-20' }, escritura: ABIERTA,
          gasto: { id: 'x1', status: 'cancelled', folio: null, poliza: null, fecha: null, nota: 'Kepler canceló el gasto X-A-10 0000091 (póliza kdc22611/D/370): el vale vuelve a esperar su gasto; la Suite no lo reescribe sola («Reintentar el gasto»)', intentos: 1, siguiente: null } } })] }));
      ver('kepler');
      const porTexto = (rx: RegExp) => [...fix.nativeElement.querySelectorAll('button')].find((b: Element) => rx.test(b.textContent ?? '')) as HTMLButtonElement | undefined;
      expect(boton()).toBeUndefined();
      expect(txt()).not.toContain('Reintentar el gasto');
      porTexto(/Generar otra vez · \$250\.00/)!.click();
      fix.detectChanges();
      http.expectNone((r) => r.url.endsWith('/reintentar-gasto'));
      porTexto(/Sí, escribir otro · \$250\.00/)!.click();
      const r = http.expectOne((x) => x.method === 'POST' && x.url.endsWith('/x1/reintentar-gasto'));
      expect(r.request.body).toEqual({});
      r.flush({ id: 'x1', status: 'written', folio: '0000140', poliza: 'kdc22611/D/11', fecha: '2026-11-23', nota: null, intentos: 2, siguiente: null });
      http.expectOne((x) => x.url.includes('/finance/expenses/proofs/mine')).flush(REPORTE({ rows: [] }));
    });

    /**
     * G-RED.1b (H2 de la auditoría con Playwright) — El panel decía «si fue un error, “Generar otra vez”» y el botón sólo
     * estaba en la fila. Ahora el panel lo trae, con el mismo doble clic, usa el gasto que ya vino en la fila (no lo vuelve a
     * pedir) y, al recargar, la ruta del panel dice lo que acaba de pasar.
     */
    it('G-RED.1b: «Generar otra vez» también desde el panel, y el panel se pone al día', () => {
      const CANCELADO = FILA({ id: 'x2', status: 'validada', folio_solicitud: '0000906', etapa: 'autorizado', gasto_folios: [], importe: 250,
        gasto_kepler: { comprobacion: { listo: true, fecha: '2026-11-20' }, escritura: ABIERTA,
          gasto: { id: 'x2', status: 'cancelled', folio: null, poliza: null, fecha: null, nota: 'Kepler canceló su gasto', intentos: 1, siguiente: null } } });
      montar(REPORTE({ rows: [CANCELADO] }));
      c.abrir(CANCELADO);
      fix.detectChanges();
      expect(http.match((x) => x.url.endsWith('/gasto-kepler')).length).toBe(0);
      const panel = () => fix.nativeElement.querySelector('app-vale-gasto-peek') as HTMLElement;
      const enPanel = (rx: RegExp) => [...panel().querySelectorAll('button')].find((b: Element) => rx.test(b.textContent ?? '')) as HTMLButtonElement | undefined;
      enPanel(/Generar otra vez · \$250\.00/)!.click();
      fix.detectChanges();
      http.expectNone((r) => r.url.endsWith('/reintentar-gasto'));
      enPanel(/Sí, escribir otro gasto · \$250\.00/)!.click();
      const r = http.expectOne((x) => x.method === 'POST' && x.url.endsWith('/x2/reintentar-gasto'));
      r.flush({ id: 'x2', status: 'written', folio: '0000141', poliza: 'kdc22611/D/12', fecha: '2026-11-23', nota: null, intentos: 2, siguiente: null });
      const escrito = { ...CANCELADO, gasto_kepler: { ...CANCELADO.gasto_kepler!, gasto: { ...CANCELADO.gasto_kepler!.gasto!, status: 'written', folio: '0000141', poliza: 'kdc22611/D/12' } } };
      http.expectOne((x) => x.url.includes('/finance/expenses/proofs/mine')).flush(REPORTE({ rows: [escrito as typeof CANCELADO] }));
      fix.detectChanges();
      expect(panel().textContent).toContain('Folio 0000141 · póliza D 12 (nov 2026)');
    });

    it('si no se genera, dice el motivo del servidor (no un «listo» falso)', () => {
      montar(REPORTE({ rows: [KEP('g3', '0000903', ABIERTA)] }));
      ver('kepler');
      boton()!.click();
      http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/g3/reintentar-gasto'))
        .flush({ id: 'g3', status: 'pending', folio: null, poliza: null, fecha: null, nota: 'El vale es por $250.00 y la solicitud por $300.00', intentos: 0, siguiente: null });
      http.expectOne((x) => x.url.includes('/finance/expenses/proofs/mine')).flush(REPORTE({ rows: [] }));
      fix.detectChanges();
      expect(txt()).toContain('Todavía no se genera: El vale es por $250.00 y la solicitud por $300.00.');
    });
  });
});
