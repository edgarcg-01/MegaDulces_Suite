import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import type { PagoPosible, ResultadoComprobanteCalendario } from '@megadulces/contracts/finance/validacion-pago';
import { ComprobantesEnBloqueStore, comoSeReconocio } from '../comprobantes-en-bloque.store';
import { ComprobantesEnBloqueComponent } from './comprobantes-en-bloque.component';

/**
 * `[PGP.261]` Los PDF del banco soltados juntos. Cuida lo que no puede pasar: que un PDF se pierda, que se mande dos veces,
 * que se ofrezca un pago que ya se ligó, que falte por resolver y no se vea, o que se pierda la tanda si el bloque se mueve.
 *
 * Vectores SINTÉTICOS (el repo es público).
 */
const pago = (id: string, o: Partial<PagoPosible> = {}): PagoPosible =>
  ({ id, dia: '2099-04-10', importe: 100, titulo: `PROVEEDOR ${id}`, facturas: ['F-100'], liga: true, motivo: null, ...o });
const respuesta = (o: Partial<ResultadoComprobanteCalendario> = {}): ResultadoComprobanteCalendario => ({
  estado: 'casa', pago_id: 'P1', comprobante_id: 'C1', motivo: null,
  lectura: { importe: 100, fecha: '2099-04-10', cuenta_origen: '1', beneficiario: 'PROVEEDOR SA', ocr_status: 'ok' },
  ocr: { monto: 100, fecha: '2099-04-10', concepto: 'FACT 100', cuenta_origen: '1', cuenta_destino: '072180001112223334', beneficiario: 'PROVEEDOR SA', clave_rastreo: null, banco_destino: null, metodo: null, ocr_status: 'ok' },
  ...o,
});
const pdf = (nombre: string, contenido = nombre, tipo = 'application/pdf') => new File([contenido], nombre, { type: tipo });

describe('[PGP.261] Los comprobantes del banco en bloque', () => {
  let fixture: ComponentFixture<ComprobantesEnBloqueComponent>;
  let store: ComprobantesEnBloqueStore;
  let http: HttpTestingController;
  let ligados: number;

  const crear = () => {
    fixture = TestBed.createComponent(ComprobantesEnBloqueComponent);
    fixture.componentRef.setInput('puede', true);
    fixture.detectChanges();
  };
  const texto = () => (fixture.nativeElement as HTMLElement).textContent?.replace(/\s+/g, ' ') ?? '';
  const botones = (t: RegExp) => Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button')).filter((b) => t.test(b.textContent ?? ''));
  const pintar = async () => { await new Promise((r) => setTimeout(r)); fixture.detectChanges(); };
  const lecturas = (): TestRequest[] => http.match((r) => r.method === 'POST' && r.url.endsWith('/finance/supplier-payments/calendario'));
  const soltar = async (...fs: File[]) => { await store.agregar(fs); fixture.detectChanges(); };
  const contestar = async (q: TestRequest, r: ResultadoComprobanteCalendario) => { q.flush(r); await pintar(); };

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ComprobantesEnBloqueComponent],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(), ComprobantesEnBloqueStore],
    });
    store = TestBed.inject(ComprobantesEnBloqueStore);
    http = TestBed.inject(HttpTestingController);
    ligados = 0;
    store.ligado$.subscribe(() => ligados++);
    crear();
  });
  afterEach(() => { http.verify(); fixture.destroy(); });

  it('⭐ lee todos, de tres en tres, y cada PDF se manda una sola vez', async () => {
    await soltar(...['a', 'b', 'c', 'd', 'e'].map((x) => pdf(`${x}.pdf`)));
    let qs = lecturas();
    expect(qs.length).toBe(3);
    expect(texto()).toContain('5 comprobantes');
    expect(texto()).toContain('faltan 5 por leer');
    await contestar(qs[0], respuesta({ pago: pago('P1') }));
    qs = [...qs.slice(1), ...lecturas()];
    expect(qs.length).toBe(3); // entró el cuarto
    for (const q of qs) await contestar(q, respuesta({ pago: pago('P2') }));
    for (const q of lecturas()) await contestar(q, respuesta({ pago: pago('P3') }));
    expect(lecturas().length).toBe(0);
    expect(ligados).toBe(5);
    expect(texto()).toContain('Ligados (5) · $500.00');
    expect(texto()).not.toContain('por leer');
  });

  it('⭐ el ligado dice de quién es, de qué día, qué facturas paga y con qué se reconoció', async () => {
    await soltar(pdf('a.pdf'));
    await contestar(lecturas()[0], respuesta({ pago: pago('P1', { facturas: ['F-1', 'F-2'] }), prueba: { por: 'folio', valor: '55120' }, sin_autorizar: true }));
    expect(comoSeReconocio({ por: 'folio', valor: '55120' }, ['F-55120'])).toBe('por su factura'); // ya está escrita en el renglón
    expect(comoSeReconocio(null)).toBe('ya estaba preparado');
    expect(texto()).toContain('PROVEEDOR P1');
    expect(texto()).toContain('facturas F-1, F-2');
    expect(texto()).toContain('por la factura 55120');
    expect(texto()).toContain('sin autorizar');
  });

  it('⭐ el que no se reconoce pregunta con su pago posible; al elegirlo se liga sin leer otra vez el PDF', async () => {
    await soltar(pdf('a.pdf'));
    await contestar(lecturas()[0], respuesta({ estado: 'falta_prueba', pago_id: null, motivo: 'MOTIVO DEL SERVIDOR', posibles: [pago('P7')] }));
    expect(ligados).toBe(0);
    expect(texto()).not.toContain('MOTIVO DEL SERVIDOR'); // la pregunta basta
    expect(texto()).toContain('Por resolver (1)');
    expect(texto()).toContain('¿Es el comprobante de este pago?');
    expect(texto()).toContain('cuenta ··3334');
    const [b] = botones(/Ligar pago/);
    b.click(); b.click(); // el segundo clic no manda nada
    const q = http.expectOne((r) => r.url.endsWith('/finance/supplier-payments/calendario/P7'));
    expect(q.request.body.already_read).toBe(true);
    expect(q.request.body.file_base64).toMatch(/^data:application\/pdf;base64,/);
    q.flush({ estado: 'ligado', pago_id: 'P7', comprobante_id: 'C', motivo: null, sin_autorizar: false, lectura: {} });
    await pintar();
    expect(ligados).toBe(1);
    expect(texto()).toContain('lo elegiste tú');
    expect(texto()).not.toContain('Por resolver');
  });

  it('⛔ si el servidor no lo liga, se queda por resolver y dice por qué en ese pago', async () => {
    await soltar(pdf('a.pdf'));
    await contestar(lecturas()[0], respuesta({ estado: 'varios', motivo: 'x', posibles: [pago('P7'), pago('P8')] }));
    expect(texto()).toContain('¿De cuál de estos pagos es?');
    botones(/Ligar pago/)[0].click();
    http.expectOne((r) => r.url.endsWith('/calendario/P7')).flush({ estado: 'no', pago_id: 'P7', comprobante_id: null, motivo: 'Este pago ya tiene su comprobante.', sin_autorizar: false, lectura: {} });
    await pintar();
    expect(texto()).toContain('Este pago ya tiene su comprobante.');
    expect(botones(/Ligar pago/).length).toBe(1);
    expect(ligados).toBe(0);
  });

  it('⛔ si falla la red al ligar, se queda la elección y se dice qué pasó', async () => {
    await soltar(pdf('a.pdf'));
    await contestar(lecturas()[0], respuesta({ estado: 'falta_prueba', motivo: 'x', posibles: [pago('P7')] }));
    botones(/Ligar pago/)[0].click();
    http.expectOne((r) => r.url.endsWith('/calendario/P7')).flush({ message: 'm' }, { status: 403, statusText: 'x' });
    await pintar();
    expect(texto()).toContain('No tienes permiso para registrar pagos.');
    expect(botones(/Ligar pago/).length).toBe(1);
  });

  it('⛔ un pago que ya se ligó a otro PDF de la tanda deja de ofrecerse', async () => {
    await soltar(pdf('a.pdf'), pdf('b.pdf'));
    const [qa, qb] = lecturas();
    await contestar(qa, respuesta({ estado: 'varios', motivo: 'x', posibles: [pago('P7'), pago('P8')] }));
    await contestar(qb, respuesta({ pago_id: 'P8', pago: pago('P8') }));
    expect(botones(/Ligar pago/).length).toBe(1);
    expect(texto()).toContain('Ya se ligó con b.pdf.');
    expect(texto()).toContain('¿Es el comprobante de este pago?');
  });

  it('⭐ al ligar uno, el foco pasa al siguiente que se puede ligar; nunca a «Quitar»', async () => {
    document.body.appendChild(fixture.nativeElement);
    await soltar(pdf('a.pdf'), pdf('b.pdf'), pdf('c.pdf'));
    const [qa, qb, qc] = lecturas();
    await contestar(qa, respuesta({ estado: 'falta_prueba', motivo: 'x', posibles: [pago('P1')] }));
    await contestar(qb, respuesta({ estado: 'sin_pago', motivo: 'x', posibles: [pago('P2', { liga: false, motivo: 'rebotó' })] }));
    await contestar(qc, respuesta({ estado: 'falta_prueba', motivo: 'x', posibles: [pago('P3')] }));
    for (const [id, sigue] of [['P1', 'Ligar c.pdf'], ['P3', '3 comprobantes']] as const) {
      const b = botones(/Ligar pago/)[0];
      b.focus(); b.click();
      http.expectOne((r) => r.url.endsWith('/calendario/' + id)).flush({ estado: 'ligado', pago_id: id, comprobante_id: 'C', motivo: null, sin_autorizar: false, lectura: {} });
      await pintar(); await pintar();
      const foco = document.activeElement;
      expect((foco?.getAttribute('aria-label') ?? foco?.textContent ?? '').trim()).toContain(sigue);
    }
  });

  it('⛔ los que no se pueden ligar dicen por qué y no traen botón', async () => {
    await soltar(pdf('a.pdf'));
    await contestar(lecturas()[0], respuesta({ estado: 'sin_pago', motivo: 'x', posibles: [pago('P7', { liga: false, motivo: 'Este pago rebotó.' })] }));
    expect(texto()).toContain('No se puede ligar a este pago:');
    expect(texto()).toContain('Este pago rebotó.');
    expect(botones(/Ligar pago/).length).toBe(0);
  });

  it('sin ningún pago por ese importe, lo dice con el monto y el día, y da la salida', async () => {
    await soltar(pdf('a.pdf'));
    await contestar(lecturas()[0], respuesta({ estado: 'sin_pago', motivo: 'x', posibles: [] }));
    expect(texto()).toMatch(/No hay un pago de \$100\.00 cerca del 10 abr/);
    expect(fixture.nativeElement.querySelector('a[href="/finanzas/pagos-comprobantes"]')?.getAttribute('target')).toBe('_blank');
  });

  it('⛔ lo que falla se reintenta, uno o todos, y no se pierde', async () => {
    await soltar(pdf('a.pdf'), pdf('b.pdf'));
    for (const q of lecturas()) { q.flush({}, { status: 500, statusText: 'x' }); await pintar(); }
    expect(texto()).toContain('Por resolver (2)');
    botones(/Reintentar \(2\)/)[0].click();
    await pintar();
    const qs = lecturas();
    expect(qs.length).toBe(2);
    await contestar(qs[0], respuesta({ estado: 'sin_lectura', motivo: 'No se pudo leer el comprobante: súbelo en PDF legible.' }));
    await contestar(qs[1], respuesta({ estado: 'ya_tiene', motivo: 'El pago cambió mientras se leía el comprobante: inténtalo otra vez.' }));
    expect(texto()).toContain('súbelo en PDF legible');
    expect(botones(/^\s*Reintentar\s*$/).length).toBe(2);
  });

  it('⛔ el mismo archivo dos veces no se lee dos veces, y lo que no es PDF no entra', async () => {
    await soltar(pdf('a.pdf', 'igual'), pdf('copia.pdf', 'igual'), pdf('foto.jpg', 'x', 'image/jpeg'));
    const qs = lecturas();
    expect(qs.length).toBe(1);
    expect(texto()).toContain('Es el mismo archivo que a.pdf.');
    expect(texto()).toContain('No se agregaron: foto.jpg (no es PDF).');
    await contestar(qs[0], respuesta({ estado: 'repetido', motivo: 'Ese mismo PDF ya está en la Suite, ligado a su pago.' }));
    expect(texto()).toContain('Ya estaban (2)');
    expect(ligados).toBe(0);
  });

  it('un .pdf que llega sin tipo se manda como PDF', async () => {
    await soltar(pdf('a.PDF', 'x', ''));
    const [q] = lecturas();
    expect(q.request.body.file_base64).toMatch(/^data:application\/pdf;base64,/);
    await contestar(q, respuesta({ pago: pago('P1') }));
  });

  it('⭐ si el bloque de pagos se mueve y el componente se vuelve a crear, la tanda sigue ahí', async () => {
    await soltar(pdf('a.pdf'), pdf('b.pdf'));
    const [qa, qb] = lecturas();
    await contestar(qa, respuesta({ estado: 'falta_prueba', motivo: 'x', posibles: [pago('P7')] }));
    fixture.destroy();
    crear();
    expect(botones(/Ligar pago/).length).toBe(1);
    await contestar(qb, respuesta({ pago: pago('P1') })); // y la lectura que iba a medias también llega
    expect(texto()).toContain('Ligados (1)');
    expect(ligados).toBe(1);
  });

  it('⛔ cerrar con algo por resolver pregunta, y a media lectura no se puede', async () => {
    await soltar(pdf('a.pdf'));
    const [q] = lecturas();
    expect(botones(/Cerrar/)[0].disabled).toBe(true);
    await contestar(q, respuesta({ estado: 'falta_prueba', motivo: 'x', posibles: [pago('P7')] }));
    botones(/Cerrar/)[0].click();
    fixture.detectChanges();
    expect(texto()).toContain('Queda 1 sin ligar.');
    expect(store.pdfs().length).toBe(1);
    botones(/Descartar/)[0].click();
    fixture.detectChanges();
    expect(store.pdfs().length).toBe(0);
  });

  it('⛔ sin permiso para registrar pagos no se ofrece', () => {
    fixture.componentRef.setInput('puede', false);
    fixture.detectChanges();
    expect(botones(/Comprobantes PDF/).length).toBe(0);
  });

  it('⛔ un PDF soltado fuera de lugar no abre el archivo encima de la pantalla', () => {
    const ev = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(ev, 'dataTransfer', { value: { types: ['Files'], dropEffect: 'copy' } });
    document.body.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
  });
});
