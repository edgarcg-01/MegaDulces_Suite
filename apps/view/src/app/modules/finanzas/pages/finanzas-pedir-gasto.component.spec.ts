import { ComponentFixture, TestBed } from '@angular/core/testing';
import { LOCALE_ID } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { registerLocaleData } from '@angular/common';
import localeEsMx from '@angular/common/locales/es-MX';
import { provideRouter } from '@angular/router';
import { By } from '@angular/platform-browser';
import { ConfirmationService, MessageService, type Confirmation } from 'primeng/api';
import { Select } from 'primeng/select';
import { sucursalPropuesta, type FacturaPorRegistrar, type FaltanteSolicitud, type LecturaDelComprobante, type PrecargaDeLaSolicitud } from '@megadulces/contracts';
import { FinanzasPedirGastoComponent } from './finanzas-pedir-gasto.component';
import { PermissionsService } from '../../../core/services/permissions.service';
import { campoQueFalta, enLista, loQueReemplaza, origenDelRenglon, sinBaseTexto, textoDelPlazo, type RenglonEnCaptura } from './pedir-gasto.ayudas';

/**
 * `[PGP.123]` S.13 + `[PGP.122]` S.17 — Candado de «Registrar o pedir un gasto».
 *  · S.13 (anexo S §14): cada campo del renglón dice SU origen (H1), «¿reemplazo?» nace con el foco en «No» (H7) y
 *    nombra sólo lo que hay (H19), y con la factura del SAT la foto deja de ser la acción principal y el foco va a lo
 *    que falta (H20).
 *  · S.17 (anexo S §15, Francisco 2026-11-16): el orden base → proveedor (y SUS facturas del SAT) → comprobante →
 *    qué y cuánto → cómo se paga; con un almacén la base es fija y con varios se elige (DS27); «Usar esta factura» no
 *    borra al proveedor ni su hábito (DS29); el plazo vuelve fecha de pago (DS30); la información de pago es opcional y
 *    se valida (DS31).
 * Datos sintéticos (repo público).
 */
const VACIO: RenglonEnCaptura = { concepto: null, proyecto: null, departamento: null, importe: null };
const LLENO: RenglonEnCaptura = { concepto: 'GAS', proyecto: 'P1', departamento: 'D1', importe: 431.03 };
const falta = (id: FaltanteSolicitud['id'], label = 'x'): FaltanteSolicitud => ({ id, label, motivo: 'm' });
/** Una CLABE con su dígito de control bien (regla de Banxico) y la misma con el último dígito mal. */
const CLABE = '012180001234567899';
const CLABE_MALA = '012180001234567890';

describe('[PGP.122] pedir-gasto · las reglas puras', () => {
  it('enLista: «a», «a y b», «a, b y c», y «e» antes de «i»', () => {
    expect(enLista([])).toBe('');
    expect(enLista(['el folio'])).toBe('el folio');
    expect(enLista(['el folio', 'el acreedor'])).toBe('el folio y el acreedor');
    expect(enLista(['concepto', 'proyecto', 'departamento', 'importe'])).toBe('concepto, proyecto, departamento e importe');
    expect(enLista(['a', 'hielo'])).toBe('a y hielo');
  });

  it('H1 · cada campo del renglón con SU origen (el hábito no se rotula como factura)', () => {
    expect(origenDelRenglon({ concepto_1: 'habito', proyecto_1: 'habito', departamento_1: 'habito', importe_1: 'cfdi', renglon_1: 'cfdi' }, 1))
      .toBe('Concepto, proyecto y departamento: como la última vez · importe: de la factura del SAT');
    expect(origenDelRenglon({ importe_1: 'cfdi' }, 1)).toBe('Importe: de la factura del SAT');
    // Lo que escribió la persona no se rotula; sin nada de la Suite, no hay línea.
    expect(origenDelRenglon({ concepto_1: 'persona', proyecto_1: 'habito' }, 1)).toBe('Proyecto: como la última vez');
    expect(origenDelRenglon({ concepto_1: 'persona', renglon_1: 'habito' }, 1)).toBeNull();
    expect(origenDelRenglon({ concepto_1: 'habito' }, 2)).toBeNull();
  });

  it('S.17 DS29 · «Usar esta factura» sólo nombra lo del comprobante que reemplaza (nunca al proveedor)', () => {
    const base = { archivo: null, folio: '', uuid: null, fuentes: {} };
    expect(loQueReemplaza(base, 'u1')).toEqual([]);
    // El proveedor y su hábito NO cuentan: elegir al proveedor y luego su factura es el camino normal.
    expect(loQueReemplaza({ ...base, fuentes: { acreedor: 'persona', concepto_1: 'habito', forma_pago: 'habito' } }, 'u1')).toEqual([]);
    expect(loQueReemplaza({ ...base, archivo: { live: true }, folio: 'T-1', fuentes: { folio: 'persona' } }, 'u1')).toEqual(['la foto', 'el folio']);
    expect(loQueReemplaza({ ...base, archivo: { live: false } }, 'u1')).toEqual(['el archivo']);
    expect(loQueReemplaza({ ...base, uuid: 'u0', folio: 'A-1', fuentes: { folio: 'cfdi' } }, 'u1')).toEqual(['la otra factura del SAT']);
    // La misma factura otra vez no reemplaza nada.
    expect(loQueReemplaza({ ...base, uuid: 'u1', folio: 'A-1', fuentes: { folio: 'cfdi' } }, 'u1')).toEqual([]);
    expect(loQueReemplaza({ ...base, fuentes: { importe_1: 'persona', iva: 'persona', fecha: 'persona' } }, 'u1')).toEqual(['la fecha', 'el importe', 'el IVA']);
  });

  it('S.17 · el primer campo que falta, en el orden NUEVO de la pantalla (proveedor → comprobante → renglón → pago)', () => {
    // El proveedor (2) va antes que el comprobante (3).
    expect(campoQueFalta([falta('fecha_documento'), falta('acreedor')], [LLENO])).toBe('pg-acreedor');
    // El comprobante (3) antes que el renglón (4).
    expect(campoQueFalta([falta('renglon', 'Renglón 1'), falta('fecha_documento')], [{ ...LLENO, proyecto: null }])).toBe('pg-fecha');
    expect(campoQueFalta([falta('forma_pago'), falta('iva')], [LLENO])).toBe('pg-iva');
    expect(campoQueFalta([falta('forma_pago')], [LLENO])).toBe('pg-como');
    // La información de pago va al final, después de la forma de pago.
    expect(campoQueFalta([falta('pago_correo'), falta('pago_cuenta')], [LLENO])).toBe('pg-cuenta');
    expect(campoQueFalta([falta('pago_correo'), falta('forma_pago')], [LLENO])).toBe('pg-como');
    // En el renglón, el primer campo vacío de izquierda a derecha; el renglón 1 antes que el 2.
    expect(campoQueFalta([falta('renglon', 'Renglón 2'), falta('importe', 'Renglón 1')], [{ ...LLENO, importe: null }, VACIO])).toBe('pg-imp-0');
    expect(campoQueFalta([falta('alcance', 'Renglón 1')], [LLENO])).toBe('pg-con-0');
    expect(campoQueFalta([falta('alcance', 'Fuera de la primera versión')], [LLENO])).toBe('pg-acreedor');
    expect(campoQueFalta([], [LLENO])).toBeNull();
    // [PGP.122.20] El recibo de un impuesto lleva a SU aviso (con el bloque centrado, el aviso quedaba bajo la barra), después del proveedor.
    expect(campoQueFalta([falta('fecha_documento'), falta('recibo')], [LLENO])).toBe('pg-recibo');
    expect(campoQueFalta([falta('recibo'), falta('acreedor')], [LLENO])).toBe('pg-acreedor');
    // [PGP.122.24] El presupuesto de otro año lleva al selector de proyecto de SU renglón, aunque el renglón esté lleno.
    expect(campoQueFalta([falta('proyecto', 'Renglón 2')], [LLENO, LLENO])).toBe('pg-pro-1');
    expect(campoQueFalta([falta('proyecto', 'Renglón 1'), falta('forma_pago')], [LLENO])).toBe('pg-pro-0');
  });

  it('S.17 DS27 · sin base dice por qué y qué hacer (Sistemas, o «Tengo un folio de Kepler»)', () => {
    expect(sinBaseTexto('sin_almacen')).toContain('pídele a Sistemas');
    expect(sinBaseTexto('una')).toContain('tu almacén');
    expect(sinBaseTexto('varias')).toContain('tus almacenes');
    for (const a of ['sin_almacen', 'ninguna', 'una', 'varias', 'todas', null] as const) expect(sinBaseTexto(a)).toContain('Tengo un folio de Kepler');
  });

  it('S.17 DS30 · la línea del plazo, en llano', () => {
    const fl = (d: string) => d;
    expect(textoDelPlazo({ dias: 0, fecha: '2026-11-16', vencio: null, desde: 'hoy', fechaLarga: fl })).toBe('De contado: se pide para hoy.');
    expect(textoDelPlazo({ dias: 30, fecha: '2026-12-10', vencio: null, desde: 'documento', fechaLarga: fl })).toBe('Se paga el 2026-12-10: 30 días después del documento.');
    expect(textoDelPlazo({ dias: 15, fecha: '2026-12-01', vencio: null, desde: 'hoy', fechaLarga: fl })).toBe('Se paga el 2026-12-01: 15 días después de hoy.');
    expect(textoDelPlazo({ dias: 7, fecha: '2026-11-16', vencio: '2026-10-27', desde: 'documento', fechaLarga: fl })).toBe('Venció el 2026-10-27 (7 días después del documento): se pide para hoy.');
    expect(textoDelPlazo({ dias: null, fecha: null, vencio: null, desde: 'hoy', fechaLarga: fl })).toBe('Elige la fecha de pago.');
  });
});

const dia = (n = 0) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const hoy = dia(0);
const ACREEDOR = { clave: 'GZS13A', nombre: 'GASOLINERA DE PRUEBA', via: 'tal_cual' as const, en_la_sucursal: true, registrable: true, por_que_no: null };
const PROVEEDOR = { clave: 'GZS13A', nombre: 'GASOLINERA DE PRUEBA', rfc: 'QZA991231AA1', usos: 3 };
const F = (over: Partial<FacturaPorRegistrar> = {}): FacturaPorRegistrar => ({
  uuid: '5a5a0001-0000-4000-8000-000000000001', emisor_rfc: 'QZA991231AA1', emisor_nombre: 'GASOLINERA DE PRUEBA', serie_folio: 'A-501',
  fecha: hoy, dias: 0, total: 500, subtotal: 431.03, descuento: 0, iva: 68.97, metodo_pago: 'PUE', forma_pago: '04',
  acreedores: [ACREEDOR], sucursal: sucursalPropuesta(new Map([['06', 5]])), contabilizada: false, motivo: 'm', avisos: [], fuera_de_norma: null, ...over,
});
const PRECARGA = (forma_pago: string | null, extra: Partial<PrecargaDeLaSolicitud> = {}): PrecargaDeLaSolicitud => ({
  acreedor: null, alcance: { dentro: true }, conceptos: [{ codigo: 'GAS', nombre: 'GASOLINA', cuenta: '601-001', fuera_de_alcance: null, usos: 3 }],
  ultimo: { concepto: 'GAS', proyecto: 'P1', departamento: 'D1', fecha: '2026-11-01' }, forma_pago, plazo: null, pago: null, ...extra,
});
const BANDEJA = (por_registrar: FacturaPorRegistrar[] = []) => ({ sucursal: '06', desde: '2026-10-01', ultima_llegada: null, horas_sin_llegadas: null, por_registrar,
  registradas: [], descartadas: [], sin_sucursal_clara: 0, declarado: [] });

describe('[PGP.122] S.17 FinanzasPedirGastoComponent · base, proveedor y sus facturas, y cómo se paga', () => {
  let fix: ComponentFixture<FinanzasPedirGastoComponent>;
  let c: FinanzasPedirGastoComponent;
  let http: HttpTestingController;
  let confirmar: ConfirmationService;

  // jsdom no implementa `scrollIntoView` (los navegadores sí): se pone uno vacío sólo mientras corre este archivo.
  const sinScroll = !Element.prototype.scrollIntoView;
  beforeAll(() => {
    registerLocaleData(localeEsMx);
    if (sinScroll) Element.prototype.scrollIntoView = function () { /* jsdom */ };
  });
  afterAll(() => { if (sinScroll) delete (Element.prototype as Partial<Element>).scrollIntoView; });
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [FinanzasPedirGastoComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), ConfirmationService, { provide: LOCALE_ID, useValue: 'es-MX' }],
    });
    http = TestBed.inject(HttpTestingController);
    confirmar = TestBed.inject(ConfirmationService);
  });
  afterEach(() => {
    // La revisión de duplicados sale sola 400 ms después de elegir acreedor y total: no es de estas pruebas.
    http.match((r) => r.url.endsWith('/duplicados'));
    // [PGP.122.20] «Usar esta factura» pregunta si es el recibo de un impuesto: sólo lo contestan las pruebas de eso.
    http.match((r) => r.url.endsWith('/recibo-de-impuesto'));
    http.verify();
  });

  const pide = (fin: string) => http.expectOne((r) => r.url.endsWith(fin));
  const txt = () => (fix.nativeElement as HTMLElement).textContent ?? '';
  const montar = () => {
    fix = TestBed.createComponent(FinanzasPedirGastoComponent);
    c = fix.componentInstance;
    fix.detectChanges();
  };
  /** Lo que pasa al abrir una base: la puerta, el catálogo, los frecuentes y la bandeja del SAT. */
  const abrirBase = (s: string, facturas: FacturaPorRegistrar[] = [], extra: object[] = []) => {
    pide('/disponibilidad').flush({ sucursal: s, disponible: true, motivos: [] });
    pide('/catalogo').flush({ sucursal: s, conceptos: [{ codigo: 'GAS', nombre: 'GASOLINA', cuenta: '601-001', fuera_de_alcance: null }, ...extra],
      proyectos: [{ codigo: 'P1', nombre: 'GENERAL' }], departamentos: [{ codigo: 'D1', nombre: 'ADMINISTRACION' }] });
    pide('/acreedores').flush([]);
    fix.detectChanges();
    pide('/facturas-sat').flush({ ...BANDEJA(facturas), sucursal: s });
    fix.detectChanges();
  };
  /** Una persona con un solo almacén (la 06): la base queda fija y se abre sola. */
  const abrir = (facturas: FacturaPorRegistrar[] = []) => {
    montar();
    pide('/abiertas').flush({ sucursales: ['06'], alcance: 'una' });
    abrirBase('06', facturas);
  };
  /** Elige al proveedor y contesta su hábito. */
  const elegir = (precarga = PRECARGA(null)) => {
    c.elegirAcreedor(PROVEEDOR);
    pide('/precarga').flush(precarga);
    fix.detectChanges();
  };
  const espera = () => new Promise((r) => setTimeout(r, 0));

  it('R14 · el concepto que aquí va a otro rubro que en CEDIS no se ofrece, pero se DICE; y si es el de siempre del proveedor, se dice eso', () => {
    const MOTIVO = 'CAPITAN DE MARCA (074) va a la cuenta 102 en el Kepler de esta sucursal y a 606-014 en CEDIS: no se puede pedir hasta que Contabilidad corrija el catálogo';
    montar();
    pide('/abiertas').flush({ sucursales: ['06'], alcance: 'una' });
    abrirBase('06', [], [{ codigo: '074', nombre: 'CAPITAN DE MARCA.', cuenta: '102', fuera_de_alcance: null, distinto_de_cedis: MOTIVO }]);
    expect(c.conceptos().map((x) => x.codigo)).toEqual(['GAS']);
    expect(txt()).toContain(`No se ofrece: ${MOTIVO}`);
    elegir(PRECARGA(null, {
      conceptos: [{ codigo: '074', nombre: 'CAPITAN DE MARCA.', cuenta: '102', fuera_de_alcance: null, distinto_de_cedis: MOTIVO, usos: 5 }],
      ultimo: { concepto: '074', proyecto: 'P1', departamento: 'D1', fecha: '2026-11-01' },
    }));
    expect(c.renglones()[0].concepto).toBeFalsy();
    expect(txt()).toContain(`El concepto que usa este proveedor no se ofrece aquí: ${MOTIVO}`);
    expect(txt()).not.toContain('No se ofrece: '); // un solo aviso, no dos
  });

  it('[PGP.122.24] sin ni un presupuesto del año en la base, la pantalla dice que se los pida a Contabilidad (el riesgo del 1-ene)', () => {
    abrir();
    c.hoyIso.set('2027-01-04');
    const cat = (proyectos: Array<{ codigo: string; nombre: string; de_otro_ano?: string }>) =>
      c.catalogo.set({ sucursal: '06', conceptos: [], departamentos: [], proyectos });
    const DIC = { codigo: '1-44-26-12', nombre: 'PRESUPUESTO DIC', de_otro_ano: 'Es el presupuesto de 2026: elige uno de 2027' };
    // Lo que sí se puede elegir es un proyecto SIN año (1-02-30-00): sigue sin haber presupuestos de 2027, y se dice.
    cat([DIC, { codigo: '1-02-30-00', nombre: 'FIJO' }]);
    expect(c.sinPresupuestosDelAno()).toMatch(/^\S.* todavía no tiene presupuestos de 2027 en Kepler: pídeselos a Contabilidad$/);
    // ⛔ NEGATIVA — con uno de 2027, o sin nada deshabilitado, no hay aviso.
    cat([DIC, { codigo: '1-44-27-01', nombre: 'PRESUPUESTO ENE' }]);
    expect(c.sinPresupuestosDelAno()).toBeNull();
    cat([{ codigo: '1-02-30-00', nombre: 'FIJO' }]);
    expect(c.sinPresupuestosDelAno()).toBeNull();
  });

  it('[PGP.122.14] lo que no se puede pedir (SUA, sin cuenta) sale al final, deshabilitado y con su motivo; nada se propone con eso', () => {
    // [PGP.122.17] El ejemplo era el 364 (activo fijo); desde DS47 el activo entra con su formulario: ahora es el SUA.
    const SUA = 'La cuenta 601-015 es de SUA, no de gasto: ese renglón se captura en Kepler';
    const SIN = 'Le falta la cuenta contable en el catálogo de Kepler de 06: se podrá pedir cuando Contabilidad la ponga';
    montar();
    pide('/abiertas').flush({ sucursales: ['06'], alcance: 'una' });
    abrirBase('06', [], [
      { codigo: '047', nombre: 'SUA', cuenta: '601-015', fuera_de_alcance: SUA },
      { codigo: '274', nombre: 'ALINEACION Y BALANCEO', cuenta: '', fuera_de_alcance: SIN },
      { codigo: 'AGU', nombre: 'AGUA', cuenta: '601-002', fuera_de_alcance: null },
    ]);
    // El selector trae TODO el catálogo: lo que se puede pedir primero, lo que no al final y con su motivo.
    expect(c.opcionesConcepto().map((x) => [x.codigo, x.bloqueado])).toEqual([['GAS', false], ['AGU', false], ['047', true], ['274', true]]);
    expect(c.opcionesConcepto().find((x) => x.codigo === '047')?.motivo).toBe(SUA);
    expect(c.opcionesConcepto().find((x) => x.codigo === '274')?.motivo).toBe(SIN);
    // Y el p-select del renglón los recibe deshabilitados (buscar «364» lo encuentra, pero no se puede elegir).
    const sel = fix.debugElement.queryAll(By.directive(Select)).map((d) => d.componentInstance as Select).find((s) => s.inputId() === 'pg-con-0');
    expect(sel?.optionDisabled()).toBe('bloqueado');
    expect(sel?.options()?.map((o: { codigo: string }) => o.codigo)).toEqual(['GAS', 'AGU', '047', '274']);
    expect(sel?.isOptionDisabled(sel.options()![2])).toBe(true);
    // Lo que la pantalla propone sola sale únicamente de lo que se puede pedir.
    expect(c.conceptos().map((x) => x.codigo)).toEqual(['GAS', 'AGU']);
    // Si el concepto de siempre del proveedor no se puede pedir aquí, no se pone y se dice por qué.
    elegir(PRECARGA(null, {
      conceptos: [{ codigo: '047', nombre: 'SUA', cuenta: '601-015', fuera_de_alcance: SUA, usos: 2 }],
      ultimo: { concepto: '047', proyecto: 'P1', departamento: 'D1', fecha: '2026-11-01' },
    }));
    expect(c.renglones()[0].concepto).toBeFalsy();
    expect(txt()).toContain(`El concepto que usa este proveedor no se ofrece aquí: ${SUA}`);
  });

  describe('[PGP.122.17] la compra de un activo (anexo S §20)', () => {
    const ACT = { codigo: '364', nombre: 'PC VERIFICADOR DE PRECIO.', cuenta: '150-002', fuera_de_alcance: null, activo: { grupo: 'ECE', nombre: 'EQUIPO DE COMPUTO ELECTRONICO', tasa: 30, vida_meses: 40 } };
    const SIN_GRUPO = { codigo: '213', nombre: 'HERRAMIENTAS Y EQUIPO', cuenta: '150-009', fuera_de_alcance: null, activo: { grupo: null, nombre: null, tasa: null, vida_meses: null } };
    const preparar = (factura = F({ total: 11600, subtotal: 10000, iva: 1600 })) => {
      montar();
      pide('/abiertas').flush({ sucursales: ['06'], alcance: 'una' });
      abrirBase('06', [factura], [ACT, SIN_GRUPO]);
      elegir(PRECARGA('transferencia'));
      c.usarFactura(factura);
      fix.detectChanges();
    };
    const bloque = () => (fix.nativeElement as HTMLElement).querySelector('.pg-activo')?.textContent?.replace(/\s+/g, ' ') ?? '';
    const activoFalta = () => c.faltan().filter((f) => f.id === 'activo').map((f) => f.motivo);

    it('un concepto de gasto no abre nada; uno de activo abre «Compra de activo» con su grupo y vida fiscal de Kepler', () => {
      preparar();
      expect((fix.nativeElement as HTMLElement).querySelector('.pg-activo')).toBeNull();
      c.cambiarRenglon(0, 'concepto', '364'); fix.detectChanges();
      expect(bloque()).toContain('Compra de activo · renglón 1');
      expect(bloque()).toContain('Grupo: Equipo de computo electronico · vida fiscal 40 meses (30 % al año), de Kepler.');
      expect(c.renglones()[0].activo).toEqual({ tipo: null, descripcion: '', cantidad: 1, lugar: '' });
      // Sin grupo en Kepler (DS54) se dice; no se inventa una tasa.
      c.cambiarRenglon(0, 'concepto', '213'); fix.detectChanges();
      expect(bloque()).toContain('Contabilidad aún no lo define en Kepler');
      // De vuelta a un concepto de gasto, el bloque se va.
      c.cambiarRenglon(0, 'concepto', 'GAS'); fix.detectChanges();
      expect(c.renglones()[0].activo).toBeNull();
      expect((fix.nativeElement as HTMLElement).querySelector('.pg-activo')).toBeNull();
    });

    it('⭐ primero la pregunta; «reparación, refacción o consumible» es gasto y «Cambiar el concepto» lo quita', () => {
      preparar();
      c.cambiarRenglon(0, 'concepto', '364'); fix.detectChanges();
      expect(activoFalta()[0]).toMatch(/bien nuevo o es una reparación/);
      c.cambiarActivo(0, 'tipo', 'gasto'); fix.detectChanges();
      expect(bloque()).toContain('Una reparación, refacción o consumible es gasto, no activo');
      expect(activoFalta()[0]).toMatch(/es gasto, no activo/);
      c.cambiarConceptoAGasto(0); fix.detectChanges();
      expect(c.renglones()[0].concepto).toBeNull();
      expect(c.renglones()[0].activo).toBeNull();
    });

    it('⭐ DS53: con $5,000 o menos por unidad es gasto (lo dice junto a cuántos); con más se puede pedir y el envío lleva el activo', () => {
      preparar();
      c.cambiarRenglon(0, 'concepto', '364');
      c.cambiarActivo(0, 'tipo', 'bien');
      c.cambiarActivo(0, 'descripcion', 'PC verificador de precio, marca X, modelo Y');
      c.cambiarActivo(0, 'cantidad', 2); fix.detectChanges();
      expect(bloque()).toContain('— es gasto, no activo');
      expect(activoFalta()[0]).toContain('cada uno es gasto');
      c.cambiarActivo(0, 'cantidad', 1); c.cambiarActivo(0, 'lugar', 'Piso de venta'); fix.detectChanges();
      expect(bloque()).not.toContain('es gasto, no activo');
      expect(c.faltan()).toEqual([]);
      c.enviar();
      const req = http.expectOne((x) => x.method === 'POST' && x.url.endsWith('/finance/expenses/solicitudes'));
      expect(req.request.body.renglones[0].activo).toEqual({ tipo: 'bien', descripcion: 'PC verificador de precio, marca X, modelo Y', cantidad: 1, lugar: 'Piso de venta' });
      req.flush({ id: 'x', status: 'recibida', kepler_request_status: 'pending', total: 11600, retroactiva: false, duplicados: [] });
      fix.detectChanges();
      pide('/facturas-sat').flush(BANDEJA());
    });

    it('el concepto de siempre del proveedor puede ser de activo: su bloque nace como al elegirlo a mano (cuántos = 1)', () => {
      montar();
      pide('/abiertas').flush({ sucursales: ['06'], alcance: 'una' });
      abrirBase('06', [], [ACT, SIN_GRUPO]);
      elegir(PRECARGA(null, { conceptos: [{ ...ACT, usos: 4 }], ultimo: { concepto: '364', proyecto: 'P1', departamento: 'D1', fecha: '2026-11-01' } }));
      expect(c.renglones()[0].concepto).toBe('364');
      expect(c.renglones()[0].activo).toEqual({ tipo: null, descripcion: '', cantidad: 1, lugar: '' });
      expect(bloque()).toContain('Compra de activo · renglón 1');
      expect(activoFalta()[0]).toMatch(/bien nuevo o es una reparación/);
    });

    it('el renglón de gasto no manda activo', () => {
      preparar();
      expect(c.faltan()).toEqual([]);
      c.enviar();
      const req = http.expectOne((x) => x.method === 'POST' && x.url.endsWith('/finance/expenses/solicitudes'));
      expect(req.request.body.renglones[0].activo).toBeUndefined();
      req.flush({ id: 'x', status: 'recibida', kepler_request_status: 'pending', total: 11600, retroactiva: false, duplicados: [] });
      fix.detectChanges();
      pide('/facturas-sat').flush(BANDEJA());
    });
  });
  describe('[PGP.122.19] los impuestos y el SUA, sólo Contabilidad (anexo S §22)', () => {
    // Datos sintéticos (repo público): ni registro patronal ni línea de captura reales.
    const SUA = { codigo: '047', nombre: 'SUA', cuenta: '601-015', fuera_de_alcance: null };
    const ISN = { codigo: '046', nombre: 'IMPUESTO 3% SOBRE SUELDO', cuenta: '763-001', fuera_de_alcance: null };
    const AUTORIDAD = { clave: 'GS008', nombre: 'SISTEMA UNICO DE AUTODETERMINACION (SUA)', rfc: null, usos: 0 };
    const LIMITE = dia(5);
    const LECTURA = {
      legible: true, motivo: null, avisos: [], acreedor: AUTORIDAD,
      leido: { autoridad: 'IMSS', tipo: 'imss' as const, entidad: null, periodo: '2026-10', periodo_impreso: '10-2026', importe: 1000, desglose: [],
        fecha_limite: LIMITE, fecha_limite_impresa: 'x', referencia: 'ABC-123', clabe: CLABE, folio: 'F-1', registro: 'X99' },
    };
    const conClave = () => TestBed.inject(PermissionsService).load({ FINANCE_EXPENSES_IMPUESTOS: true }, 'contabilidad');
    const abrirComo = (clave: boolean) => {
      if (clave) conClave();
      montar();
      pide('/abiertas').flush({ sucursales: ['06'], alcance: 'una' });
      abrirBase('06', [], [SUA, ISN]);
    };
    /** Sube el documento: el archivo, su lectura y el reparto anterior de esa autoridad (del registro leído). */
    const leerDocumento = (reparto: PrecargaDeLaSolicitud['reparto'], origen: PrecargaDeLaSolicitud['reparto_origen'] = undefined) => {
      c.alCapturar({ dataUrl: 'data:application/pdf;base64,AAAA', capturedAt: '2026-12-02T10:00:00' });
      const sube = http.expectOne((r) => r.url.endsWith('/upload'));
      expect(sube.request.body.role).toBe('cotizacion');
      sube.flush({ url: 'https://archivos.prueba.invalid/sua.pdf', public_id: 'p/sua', kind: 'pdf' });
      pide('/leer-formato-de-pago').flush(LECTURA);
      const pre = http.expectOne((r) => r.url.endsWith('/precarga'));
      expect(pre.request.params.get('registro')).toBe('X99');
      pre.flush(PRECARGA('transferencia', { conceptos: [{ ...SUA, usos: 2 }], ultimo: { concepto: '047', proyecto: 'P1', departamento: 'D1', fecha: '2026-11-01' }, reparto, reparto_origen: origen }));
      fix.detectChanges();
    };
    /** Cambia el documento por otro y contesta su lectura (sin pedir el hábito: eso lo decide cada prueba). */
    const cambiarDocumento = (lectura: object) => {
      c.alCapturar({ dataUrl: 'data:application/pdf;base64,BBBB', capturedAt: '2026-12-02T10:05:00' });
      http.expectOne((r) => r.url.endsWith('/upload')).flush({ url: 'https://archivos.prueba.invalid/otro.pdf', public_id: 'p/otro', kind: 'pdf' });
      pide('/leer-formato-de-pago').flush(lectura);
      fix.detectChanges();
    };
    const DOS = [{ concepto: '047', proyecto: 'P1', departamento: 'D1', importe: 600 }, { concepto: '047', proyecto: 'P1', departamento: 'D1', importe: 400 }];

    it('⭐ prueba visual: cambiar el documento borra lo que llenó el ANTERIOR (y su autoridad y su reparto); lo escrito se queda', () => {
      abrirComo(true);
      c.cambiarModo('impuesto'); fix.detectChanges();
      leerDocumento(DOS);
      expect(c.renglones()).toHaveLength(2);
      c.impReferencia.set('LA-QUE-TECLEE'); c.marcar('imp_ref');
      // Una impresión de Kepler: no se pudo leer. Antes, el total, la autoridad y la línea del anterior seguían diciendo
      // «leído del documento de la autoridad» con otro documento adjunto.
      cambiarDocumento({ legible: false, motivo: 'No se pudo leer como documento de pago de la autoridad: captura los datos a mano', leido: null, acreedor: null, avisos: [] });
      expect(c.impTotal()).toBeNull();
      expect(c.impPeriodo()).toBeNull();
      expect(c.impLimite()).toBeNull();
      expect(c.impFolio()).toBe('');
      expect(c.pagoCuenta()).toBe('');
      expect(c.acreedorSel()).toBeNull();
      expect(c.renglones()).toHaveLength(1);
      expect(c.renglones()[0].porcentaje ?? null).toBeNull();
      expect(c.fuente('imp_total')).toBeNull();
      expect(txt()).not.toContain('leído del documento de la autoridad');
      // Lo que tecleó la persona no se toca.
      expect(c.impReferencia()).toBe('LA-QUE-TECLEE');
    });

    it('⭐ prueba visual: un documento legible de OTRA autoridad cambia la autoridad (no deja la vieja con la línea nueva)', () => {
      abrirComo(true);
      c.cambiarModo('impuesto'); fix.detectChanges();
      leerDocumento(DOS);
      const MICH = { clave: 'GS010', nombre: 'SECRETARIA DE FINANZAS DE MICHOACAN', rfc: null, usos: 0 };
      cambiarDocumento({ ...LECTURA, acreedor: MICH, leido: { ...LECTURA.leido, autoridad: 'Michoacán', tipo: 'estatal', referencia: 'XYZ-9', registro: null, clabe: null, importe: 2500 } });
      const pre = http.expectOne((r) => r.url.endsWith('/precarga'));
      expect(pre.request.params.get('acreedor')).toBe('GS010');
      pre.flush(PRECARGA(null, { conceptos: [{ ...ISN, usos: 1 }], ultimo: { concepto: '046', proyecto: 'P1', departamento: 'D1', fecha: '2026-11-01' } }));
      fix.detectChanges();
      expect(c.acreedorSel()?.clave).toBe('GS010');
      expect(c.impReferencia()).toBe('XYZ-9');
      expect(c.impTotal()).toBe(2500);
      expect(c.renglones().map((r) => r.concepto)).toEqual(['046']);
    });

    it('⭐ prueba visual: el reparto dice de qué folio salió y si fue por el registro; sin historia del registro, lo dice', () => {
      abrirComo(true);
      c.cambiarModo('impuesto'); fix.detectChanges();
      leerDocumento(DOS, { folio: '0000123', fecha: '2026-11-03', por_registro: true });
      expect(txt()).toContain('Como la última solicitud de este registro (X99) en Kepler, folio 0000123 del');
      // El encabezado ya lo dice: los renglones no lo repiten («…y porcentaje: como la última vez» salía en cada uno).
      expect(txt()).not.toContain('porcentaje: como la última vez');
      // Si alguien cambia un renglón, ése sí dice qué quedó como la última vez.
      c.cambiarRenglon(1, 'porcentaje', 40); fix.detectChanges();
      expect(c.origenRenglonImp(1)).toContain('como la última vez');
      expect(c.origenRenglonImp(0)).toBeNull();
    });

    it('prueba visual: si el registro leído no tiene historia, se dice antes de proponer la última a la autoridad', () => {
      abrirComo(true);
      c.cambiarModo('impuesto'); fix.detectChanges();
      leerDocumento(DOS, { folio: '0000456', fecha: '2026-11-20', por_registro: false });
      expect(txt()).toContain('No hay una solicitud anterior de este registro (X99): se propone la última a esta autoridad en Kepler, folio 0000456 del');
    });

    it('prueba visual: en un impuesto lo que falta del pago se dice en futuro («cómo se va a pagar»); en un gasto, igual que siempre', () => {
      abrirComo(true);
      // Un gasto ya hecho: igual que siempre.
      expect(c.faltan().find((f) => f.id === 'forma_pago')?.motivo).toBe('falta declarar cómo se pagó el gasto (efectivo, tarjeta, transferencia, cheque, vales u otro)');
      c.cambiarModo('impuesto'); fix.detectChanges();
      leerDocumento(DOS);
      c.formaPago.set(''); fix.detectChanges();
      expect(c.faltan().map((f) => f.motivo)).toEqual(['falta elegir cómo se va a pagar (transferencia, cheque, efectivo, tarjeta, vales u otro)']);
      expect(c.faltan().map((f) => f.label)).toEqual(['Cómo se va a pagar']);
    });

    it('⭐ sin la clave no hay pregunta: el formulario de siempre (y el servidor bloquea los conceptos de impuesto)', () => {
      abrirComo(false);
      expect((fix.nativeElement as HTMLElement).querySelector('.pg-modo')).toBeNull();
      expect(c.esImpuesto()).toBe(false);
    });

    it('con la clave: «Un impuesto o el SUA» ofrece sólo conceptos de impuesto y el de gasto dice dónde está', () => {
      abrirComo(true);
      expect((fix.nativeElement as HTMLElement).querySelector('.pg-modo')).not.toBeNull();
      // En un gasto, el de impuesto se dice pero no se elige.
      expect(c.opcionesConcepto().find((x) => x.codigo === '047')?.motivo).toBe('Es un impuesto: elige «Un impuesto o el SUA» arriba');
      c.cambiarModo('impuesto'); fix.detectChanges();
      expect(c.tipo()).toBe('formato_pago');
      expect(c.conceptos().map((x) => x.codigo)).toEqual(['047', '046']);
      expect(c.opcionesConcepto().find((x) => x.codigo === 'GAS')?.motivo).toBe('No es un impuesto: elige «Un gasto» arriba');
      expect(txt()).toContain('El documento de la autoridad');
      expect(txt()).not.toContain('Con facturas del SAT');
    });

    it('⭐ DS65/DS66: el documento llena la autoridad y lo de pagar; el reparto anterior llega como porcentajes que suman 100', () => {
      abrirComo(true);
      c.cambiarModo('impuesto'); fix.detectChanges();
      leerDocumento([{ concepto: '047', proyecto: 'P1', departamento: 'D1', importe: 1 }, { concepto: '047', proyecto: 'P1', departamento: 'D1', importe: 1 }, { concepto: '047', proyecto: 'P1', departamento: 'D1', importe: 1 }]);
      expect(c.acreedorSel()?.clave).toBe('GS008');
      expect(c.impTotal()).toBe(1000);
      expect(c.impuestoDto()).toEqual({ periodo: '2026-10', referencia: 'ABC-123', fecha_limite: LIMITE, folio: 'X99' });
      expect(c.pagoCuenta()).toBe(CLABE);
      expect(c.renglones().map((r) => r.porcentaje)).toEqual([33.34, 33.33, 33.33]);
      // Al centavo y la suma da el total.
      expect(c.repartoImpuesto()).toEqual([333.4, 333.3, 333.3]);
      expect(c.totales().total).toBe(1000);
      expect(txt()).toContain('Como la última solicitud a esta autoridad');
      expect(txt()).toContain('leído del documento de la autoridad');
    });

    it('⭐ lo que falta se dice en términos del reparto (no «el importe»), y el envío lleva el impuesto', () => {
      abrirComo(true);
      c.cambiarModo('impuesto'); fix.detectChanges();
      leerDocumento([{ concepto: '047', proyecto: 'P1', departamento: 'D1', importe: 600 }, { concepto: '047', proyecto: 'P1', departamento: 'D1', importe: 400 }]);
      c.cambiarRenglon(1, 'porcentaje', 30); fix.detectChanges();
      expect(c.faltan().map((f) => f.motivo)).toEqual(['los porcentajes suman 90 %: tienen que dar 100 %']);
      c.cambiarRenglon(1, 'porcentaje', 40); fix.detectChanges();
      expect(c.faltan()).toEqual([]);
      c.enviar();
      const req = http.expectOne((x) => x.method === 'POST' && x.url.endsWith('/finance/expenses/solicitudes'));
      const b = req.request.body;
      expect(b.iva).toBe(0);
      expect(b.renglones.map((r: { importe: number }) => r.importe)).toEqual([600, 400]);
      expect(b.comprobante).toEqual({ tipo: 'formato_pago', folio: 'X99', fecha: null, uuid: null, periodo: '2026-10' });
      expect(b.impuesto).toEqual({ periodo: '2026-10', referencia: 'ABC-123', fecha_limite: LIMITE, folio: 'X99' });
      expect(b.files[0].role).toBe('cotizacion');
      expect(b.necesita_para).toBe(LIMITE);
      expect(b.pago.cuenta).toBe(CLABE);
      expect(b.fuentes.imp_total).toBe('formato');
      expect(b.fuentes.porcentaje_2).toBe('persona');
      req.flush({ id: 'x', status: 'recibida', kepler_request_status: 'pending', total: 1000, retroactiva: false, duplicados: [] });
      fix.detectChanges();
      // El modo se queda para el siguiente impuesto; lo del documento se va.
      expect(c.esImpuesto()).toBe(true);
      expect(c.impTotal()).toBeNull();
    });

    it('cambiar de modo con algo capturado pregunta, con el foco en «No»', () => {
      abrirComo(true);
      c.elegirAcreedor(PROVEEDOR);
      pide('/precarga').flush(PRECARGA(null));
      fix.detectChanges();
      const spy = vi.spyOn(confirmar, 'confirm');
      c.cambiarModo('impuesto');
      expect(spy).toHaveBeenCalledTimes(1);
      expect((spy.mock.calls[0][0] as Confirmation).defaultFocus).toBe('reject');
      expect(c.modo()).toBe('gasto');
      (spy.mock.calls[0][0] as Confirmation).accept?.();
      fix.detectChanges();
      expect(c.modo()).toBe('impuesto');
      expect(c.acreedorSel()).toBeNull();
    });
  });

  it('DS27 · con un solo almacén la base es fija y no se pregunta', () => {
    abrir();
    const base = (fix.nativeElement as HTMLElement).querySelector('#pg-base')!;
    expect(base.querySelector('p-selectbutton, p-select')).toBeNull();
    expect(base.textContent).toContain('06 Canindo');
    expect(c.sucursal()).toBe('06');
  });

  it('DS27 · con varios almacenes nada se abre hasta elegir la base, y no se preselecciona ninguna', () => {
    montar();
    pide('/abiertas').flush({ sucursales: ['07', '08'], alcance: 'varias' });
    fix.detectChanges();
    expect(c.sucursal()).toBe('');
    expect(txt()).toContain('Elige la base para empezar.');
    http.expectNone((r) => r.url.endsWith('/disponibilidad'));
    const base = (fix.nativeElement as HTMLElement).querySelector('#pg-base p-selectbutton')!;
    expect(base.textContent).toContain('07 Morelia Madero');
    expect(base.textContent).toContain('08 Morelia Abastos');
    c.cambiarSucursal('08');
    abrirBase('08');
    expect(c.disponible()).toBe(true);
  });

  it('⛔ DS27 · sin almacén en su ficha no se ofrece ninguna base y dice que lo arregla Sistemas', () => {
    montar();
    pide('/abiertas').flush({ sucursales: [], alcance: 'sin_almacen' });
    fix.detectChanges();
    expect(c.sucursal()).toBe('');
    expect(txt()).toContain('pídele a Sistemas');
    http.expectNone((r) => r.url.endsWith('/disponibilidad'));
  });

  it('el orden de la pantalla: base → franja → proveedor (con su bandeja) → comprobante → qué y cuánto → cómo se paga', () => {
    abrir();
    const raiz = fix.nativeElement as HTMLElement;
    const orden = ['#pg-base', 'app-metric-strip', '#pg-prov-t', 'app-facturas-sat-bandeja', '#pg-documento', '#pg-que', '#pg-como']
      .map((s) => raiz.querySelector(s)!);
    for (let i = 1; i < orden.length; i++) expect(orden[i - 1].compareDocumentPosition(orden[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // La bandeja vive dentro del paso «Proveedor».
    expect(raiz.querySelector('#pg-prov-t')!.closest('fieldset')!.contains(raiz.querySelector('app-facturas-sat-bandeja'))).toBe(true);
    // «Se necesita pagar el» ya no está en «Más datos»: ahora es el plazo.
    expect(raiz.querySelector('#pg-necesita')).toBeNull();
  });

  it('DS29 · usar la factura del proveedor elegido no pregunta ni toca al proveedor ni su hábito', async () => {
    abrir([F()]);
    elegir(PRECARGA('efectivo'));
    const spy = vi.spyOn(confirmar, 'confirm');
    c.usarFactura(F());
    fix.detectChanges();
    await espera();
    expect(spy).not.toHaveBeenCalled();
    http.expectNone((r) => r.url.endsWith('/precarga')); // el mismo proveedor: no se vuelve a pedir su hábito
    expect(c.acreedorSel()?.clave).toBe('GZS13A');
    expect(c.renglones()[0]).toMatchObject({ concepto: 'GAS', proyecto: 'P1', departamento: 'D1', importe: 431.03 });
    expect(c.cfdiUuid()).toBe(F().uuid);
    expect(c.formaPago()).toBe('efectivo');
    expect(c.faltan()).toEqual([]);
    // Nada falta: el foco va a «Qué es y cuánto» (el concepto y el área, que son lo que se revisa).
    expect(document.activeElement?.id).toBe('pg-que');
  });

  it('⛔ [PGP.226] una factura fuera de la norma fiscal no llena el comprobante: avisa con el mismo texto que el servidor', () => {
    abrir([F()]);
    elegir(PRECARGA('efectivo'));
    const NORMA = 'Régimen 601: necesita la autorización de Administración o Contabilidad (se decide en Finanzas › Facturas fuera de norma)';
    const avisos = vi.spyOn(fix.debugElement.injector.get(MessageService), 'add');
    const spy = vi.spyOn(confirmar, 'confirm');
    c.usarFactura(F({ fuera_de_norma: NORMA }));
    expect(c.cfdiUuid()).not.toBe(F().uuid);
    expect(spy).not.toHaveBeenCalled();
    expect(avisos).toHaveBeenCalledWith(expect.objectContaining({ severity: 'warn', summary: 'Esta factura no sirve para un gasto', detail: NORMA }));
    // Control: la misma factura sin el freno sí se usa.
    c.usarFactura(F());
    expect(c.cfdiUuid()).toBe(F().uuid);
  });

  it('H7 · H19 · DS29: con un comprobante capturado pregunta antes, con el foco en «No», y nombra sólo eso', () => {
    abrir([F()]);
    elegir();
    let opciones: Confirmation | undefined;
    vi.spyOn(confirmar, 'confirm').mockImplementation((o: Confirmation) => { opciones = o; return confirmar; });
    c.folioDoc.set('T-77');
    c.marcar('folio');
    c.usarFactura(F());
    expect(opciones?.defaultFocus).toBe('reject');
    expect(opciones?.acceptButtonStyleClass).not.toMatch(/danger|primary/);
    expect(opciones?.message).toContain('reemplaza el folio. El proveedor y lo demás se quedan.');
    expect(opciones?.message).not.toContain('foto');
    expect(c.cfdiUuid()).toBeNull(); // hasta que diga que sí
  });

  it('H1 · H20 · DS28: el proveedor desde sus facturas; cada campo dice su origen, la foto pasa a opcional y el foco va a lo que falta', async () => {
    abrir([F()]);
    c.elegirDesdeFactura({ clave: 'GZS13A', nombre: 'GASOLINERA DE PRUEBA', rfc: 'QZA991231AA1' });
    pide('/precarga').flush(PRECARGA(null));
    fix.detectChanges();
    expect(c.fuente('acreedor')).toBe('de la factura del SAT');
    c.usarFactura(F());
    fix.detectChanges();
    await espera();
    expect(c.origenRenglon(0)).toBe('Concepto, proyecto y departamento: como la última vez · importe: de la factura del SAT');
    const camara = fix.nativeElement.querySelector('.cv-abrir') as HTMLButtonElement;
    expect(camara.classList.contains('is-sec')).toBe(true);
    expect(camara.textContent).toContain('Tomar foto (opcional)');
    // La factura y el hábito llenaron todo menos la forma de pago: el foco va ahí.
    expect(c.faltan().map((f) => f.id)).toEqual(['forma_pago']);
    expect(document.activeElement?.id).toBe('pg-como');
  });

  it('H20 · sin factura casada al SAT, «Tomar foto» sigue siendo el botón principal', () => {
    abrir();
    const camara = fix.nativeElement.querySelector('.cv-abrir') as HTMLButtonElement;
    expect(camara.classList.contains('is-sec')).toBe(false);
    expect(camara.textContent?.trim()).toBe('Tomar foto');
  });

  it('DS30 · el plazo del catálogo de Kepler: cuenta desde la factura y viaja como fecha de pago', () => {
    abrir([F()]);
    elegir(PRECARGA('transferencia', { plazo: { dias: 15, fuente: 'catalogo' } }));
    c.usarFactura(F());
    fix.detectChanges();
    expect(c.plazoSel()).toBe('15');
    expect(c.necesitaParaIso()).toBe(dia(15));
    expect(c.textoPlazo()).toContain('15 días después del documento');
    expect(c.fuente('plazo')).toBe('del catálogo de Kepler');
    // De contado no manda fecha: Kepler pone la de solicitud, como hoy.
    c.elegirPlazo('0');
    expect(c.necesitaParaIso()).toBeNull();
    expect(c.textoPlazo()).toBe('De contado: se pide para hoy.');
  });

  it('⛔ DS30 · un plazo ya vencido se pide para hoy y lo dice', () => {
    abrir();
    c.fechaDoc.set(new Date(`${dia(-40)}T12:00:00`));
    c.elegirPlazo('30');
    expect(c.necesitaParaIso()).toBe(hoy);
    expect(c.textoPlazo()).toMatch(/^Venció el .+ \(30 días después del documento\): se pide para hoy\.$/);
  });

  it('DS31 · la información de pago nace cerrada; «Agregar información de pago» la abre; lo mal escrito bloquea y se dice', () => {
    abrir();
    expect(c.pagoAbierto()).toBe(false);
    const boton = [...(fix.nativeElement as HTMLElement).querySelectorAll('button')].find((b) => b.textContent?.includes('Agregar información de pago'))!;
    boton.click();
    fix.detectChanges();
    expect(c.pagoAbierto()).toBe(true);
    expect((fix.nativeElement as HTMLElement).querySelector('#pg-cuenta')).not.toBeNull();
    c.pagoCuenta.set(CLABE_MALA);
    expect(c.faltan().map((f) => f.id)).toContain('pago_cuenta');
    expect(c.textoCuenta()).toContain('dígito de control');
    c.pagoCuenta.set('0121 8000 1234 5678 99');
    expect(c.faltan().map((f) => f.id)).not.toContain('pago_cuenta');
    expect(c.textoCuenta()).toBe('CLABE con su dígito de control correcto');
    c.pagoCorreo.set('pagos@proveedor');
    expect(c.faltan().map((f) => f.id)).toContain('pago_correo');
    // «Quitar» la vacía y no viaja.
    c.quitarPago();
    expect(c.pagoAbierto()).toBe(false);
    expect(c.pagoDto()).toBeNull();
  });

  it('DS31 · si el acreedor ya la trae (el correo de Kepler, la cuenta de la última vez), nace abierta con su origen', () => {
    abrir();
    elegir(PRECARGA(null, { pago: { cuenta: CLABE, banco: 'BBVA', correo: 'pagos@proveedor.com.mx', fuente_cuenta: 'habito', fuente_correo: 'catalogo' } }));
    expect(c.pagoAbierto()).toBe(true);
    expect(c.pagoCuenta()).toBe(CLABE);
    expect(c.textoCuenta()).toBe('CLABE con su dígito de control correcto · como la última vez');
    expect(c.fuente('pago_correo')).toBe('del catálogo de Kepler');
  });

  it('el payload de la pantalla lleva la información de pago y la fecha de pago del plazo', () => {
    abrir([F()]);
    elegir(PRECARGA('transferencia', { plazo: { dias: 30, fuente: 'habito' } }));
    c.usarFactura(F());
    c.abrirPago();
    c.pagoCuenta.set('0121 8000 1234 5678 99');
    c.pagoBanco.set('BBVA');
    c.pagoCorreo.set('pagos@proveedor.com.mx');
    fix.detectChanges();
    expect(c.faltan()).toEqual([]);
    c.enviar();
    const req = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/finance/expenses/solicitudes'));
    expect(req.request.body.necesita_para).toBe(dia(30));
    expect(req.request.body.pago).toEqual({ cuenta: '0121 8000 1234 5678 99', banco: 'BBVA', correo: 'pagos@proveedor.com.mx' });
    expect(req.request.body.comprobante).toMatchObject({ tipo: 'cfdi', uuid: F().uuid });
    req.flush({ id: 'x', status: 'recibida', kepler_request_status: 'pending', total: 500, retroactiva: false, duplicados: [] });
    // Al mandarse, la bandeja se vuelve a leer (la factura usada sale sola) y la solicitud vuelve al plazo de contado.
    fix.detectChanges();
    pide('/facturas-sat').flush(BANDEJA());
    expect(c.plazoSel()).toBe('0');
    expect(c.pagoAbierto()).toBe(false);
  });

  /**
   * `[PGP.122.9]` modern-web-guidance (forms, required-field-feedback, accessible-error-announcement): no se regaña
   * antes de intentar, el botón no se bloquea por validación, al intentar se marca lo que falta y el foco va al
   * resumen; el rechazo del servidor se queda escrito (un toast se cerraba solo a los 3–8 s).
   */
  it('[PGP.122.9] sin intentar no hay resumen ni campos marcados, y «Mandar a firma» NO está deshabilitado', () => {
    abrir([]);
    fix.detectChanges();
    expect(c.faltan().length).toBeGreaterThan(0);
    expect(fix.nativeElement.querySelector('#pg-faltan')).toBeNull();
    expect(c.mal('pg-acreedor')).toBe(false);
    const boton = fix.nativeElement.querySelector('.pg-barra button') as HTMLButtonElement;
    expect(boton.disabled).toBe(false);
  });

  it('[PGP.122.9] al intentar con faltantes: no se manda nada, sale el resumen con el foco y se marcan los campos', async () => {
    abrir([]);
    fix.detectChanges();
    c.enviar();
    fix.detectChanges();
    await espera();
    http.expectNone((r) => r.method === 'POST' && r.url.endsWith('/finance/expenses/solicitudes'));
    const resumen = fix.nativeElement.querySelector('#pg-faltan') as HTMLElement;
    expect(resumen).not.toBeNull();
    expect(resumen.querySelectorAll('button.pg-faltan-ir').length).toBe(c.faltan().length);
    expect(document.activeElement?.id).toBe('pg-faltan');
    expect(c.mal('pg-acreedor')).toBe(true);
    expect(c.mal('pg-con-0')).toBe(true);
  });

  it('[PGP.122.9] el rechazo del servidor queda escrito junto al botón (role=alert) hasta volver a mandar', () => {
    abrir([F()]);
    elegir(PRECARGA('transferencia'));
    c.usarFactura(F());
    fix.detectChanges();
    expect(c.faltan()).toEqual([]);
    c.enviar();
    http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/finance/expenses/solicitudes'))
      .flush({ message: 'El acreedor no existe en esta base' }, { status: 400, statusText: 'Bad Request' });
    fix.detectChanges();
    const err = fix.nativeElement.querySelector('.pg-error[role=alert]') as HTMLElement;
    expect(err?.textContent).toContain('El acreedor no existe en esta base');
    c.enviar();
    expect(c.errorEnvio()).toBeNull();
    http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/finance/expenses/solicitudes'));
  });

  /**
   * `[PGP.122.13]` La fecha que propone el lector va con lo que dice el papel, y lo que leyó y no es fecha se DICE en vez
   * de proponerse. Medido el 2026-11-21: las dos primeras solicitudes de usuarios traían la fecha mal leída y las dos
   * personas la corrigieron a mano; lo leído no se guardaba, así que no se podía medir cuánto pasa.
   */
  const LECTURA = (leido: Partial<NonNullable<LecturaDelComprobante['leido']>>): LecturaDelComprobante => ({
    legible: true, motivo: null, acreedor: null, cfdi: null,
    leido: { total: 116, subtotal: 100, iva: 16, fecha: null, fecha_impresa: null, folio: '102933', rfc: null, comercio: 'X', ...leido },
  });
  const leer = (l: LecturaDelComprobante) => {
    c.lectura.set(l);
    (c as unknown as { aplicarLectura(x: LecturaDelComprobante): void }).aplicarLectura(l);
    fix.detectChanges();
  };
  const campoFecha = () => (fix.nativeElement as HTMLElement).querySelector('#pg-fecha')?.closest('.pg-campo')?.textContent ?? '';

  it('[PGP.122.13] la fecha que propone el lector va con lo impreso en el comprobante, para compararla de un vistazo', () => {
    abrir();
    leer(LECTURA({ fecha: '2026-11-20', fecha_impresa: '20/11/26' }));
    expect(c.fuente('fecha')).toBe('leído del comprobante');
    expect(campoFecha()).toContain('leído del comprobante: «20/11/26»');
  });

  it('[PGP.122.13] lo que el servidor no propuso (incompleto, futuro o con el año mal) no se pone: se dice qué se leyó y por qué', () => {
    abrir();
    // «26/11/21»: el año mal leído —el caso de las dos primeras usuarias— queda a años de hoy y el servidor no lo propone.
    leer(LECTURA({ fecha: null, fecha_impresa: '26/11/21' }));
    expect(c.fechaDoc()).toBeNull();
    expect(campoFecha()).toContain('Se leyó «26/11/21», pero no se propone (sólo una fecha completa de los últimos 30 días): escríbela viendo el comprobante.');
    // Dice «se leyó», no «el comprobante dice»: la lectura puede estar mal.
    expect(campoFecha()).not.toContain('El comprobante dice');
    // En cuanto la persona escribe una, el aviso se va.
    c.fechaDoc.set(new Date(2026, 10, 20, 12));
    fix.detectChanges();
    expect(campoFecha()).not.toContain('Se leyó');
  });

  it('[PGP.122.13] el payload lleva lo que propuso el lector (limpio), para medir cuánto se corrige', () => {
    abrir([F()]);
    elegir(PRECARGA('transferencia'));
    c.usarFactura(F());
    // «Usar esta factura» descarta la foto Y su lectura (ya no es el documento): por eso la lectura va después.
    expect(c.lectura()).toBeNull();
    c.lectura.set(LECTURA({ fecha: '2026-11-20', fecha_impresa: '20/11/26', total: 580, folio: 'A-1' }));
    fix.detectChanges();
    expect(c.faltan()).toEqual([]);
    c.enviar();
    const req = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/finance/expenses/solicitudes'));
    expect(req.request.body.lectura).toEqual({ fecha: '2026-11-20', fecha_impresa: '20/11/26', total: 580, folio: 'A-1' });
    req.flush({ id: 'x', status: 'recibida', kepler_request_status: 'pending', total: 500, retroactiva: false, duplicados: [] });
    fix.detectChanges();
    pide('/facturas-sat').flush(BANDEJA());
  });

  /**
   * `[PGP.122.20]` DS69 — Lo que encontró la prueba en prod (2026-12-02): el recibo del impuesto sobre nómina (la factura que
   * el Estado emite DESPUÉS de cobrar), ya pedido y gastado en otra base, salía «Listo para firma» con el concepto del
   * refrendo de placas que el hábito proponía «como la última vez». Datos sintéticos.
   */
  const RECIBO: LecturaDelComprobante = {
    legible: true, motivo: null, acreedor: null,
    leido: { total: 9100, subtotal: 9100, iva: 0, fecha: hoy, fecha_impresa: null, folio: 'R-1', rfc: 'GEQ850101AA1', comercio: 'GOBIERNO DEL ESTADO' },
    cfdi: { uuid: '5a5a0002-0000-4000-8000-000000000002', folio: 'R-1', fecha: hoy, subtotal: 9100, descuento: 0, iva: 0, retenidos: 0, total: 9100 },
    recibo: { tipo: 'isn', que: 'del impuesto sobre nómina' },
    ya_pedido: [{ donde: 'kepler', id: null, sucursal: '08', folio: '0000416', fecha: '2026-11-13', total: 9100, nota: 'PERIODO: 10-2026', gasto: { folio: '0000380', fecha: '2026-11-17' } }],
  };
  const REFRENDO = PRECARGA('transferencia', { conceptos: [{ codigo: 'GAS', nombre: 'REFRENDO PLACAS', cuenta: '602-013', fuera_de_alcance: null, usos: 1 }] });

  it('[PGP.122.20] ⭐ el recibo de un impuesto ya pagado frena el envío, nombra su solicitud y su gasto; el concepto «de siempre» no se propone', () => {
    abrir();
    leer(RECIBO);
    elegir(REFRENDO);
    expect(c.renglones()[0].concepto).toBeFalsy(); // el hábito no puso el refrendo
    expect(c.faltan()[0].id).toBe('recibo');
    expect(c.faltan()[0].motivo).toContain('Su solicitud: X-A-15 08/0000416 del 13/11/2026 (PERIODO: 10-2026)');
    expect(txt()).toContain('Esta factura es el recibo del impuesto sobre nómina, ya pagado: no se pide otra vez.');
    expect(txt()).toContain('X-A-15 08/0000416 del 13/11/2026 (PERIODO: 10-2026), $9,100.00 con impuestos; gasto X-A-10 08/0000380 del 17/11/2026');
    expect(txt()).not.toContain('Listo para firma');
    // La región de estado del archivo (la que existe siempre) es la que lo anuncia.
    expect(c.estadoLectura()).toBe('Leído: es el recibo de un impuesto ya pagado, no se pide otra vez (abajo dice por qué)');
  });

  it('[PGP.122.20] si el hábito ya había puesto el concepto (proveedor antes que el archivo), el recibo lo quita', () => {
    abrir();
    elegir(REFRENDO);
    expect(c.renglones()[0].concepto).toBe('GAS');
    leer(RECIBO);
    expect(c.renglones()[0].concepto).toBeNull();
    expect(c.origenRenglon(0) ?? '').not.toContain('Concepto');
  });

  it('⛔ NEGATIVA [PGP.122.20] — el concepto que eligió la persona no se borra solo (y el envío se frena igual)', () => {
    abrir();
    elegir(REFRENDO);
    c.cambiarRenglon(0, 'concepto', 'GAS');
    leer(RECIBO);
    expect(c.renglones()[0].concepto).toBe('GAS');
    expect(c.faltan()[0].id).toBe('recibo');
  });

  it('⛔ NEGATIVA [PGP.122.20] — una factura que no es recibo de un impuesto (el refrendo) no se frena y el hábito propone su concepto', () => {
    abrir();
    leer({ ...RECIBO, recibo: undefined, ya_pedido: undefined });
    elegir(REFRENDO);
    expect(c.renglones()[0].concepto).toBe('GAS');
    expect(c.faltan().some((f) => f.id === 'recibo')).toBe(false);
    expect(txt()).not.toContain('Esta factura es el recibo');
  });

  it('[PGP.122.20] si no se pudo buscar su solicitud lo dice así, no «no se encontró», y frena igual', () => {
    abrir();
    leer({ ...RECIBO, ya_pedido: null });
    expect(txt()).toContain('No se pudo revisar su solicitud en Kepler.');
    expect(txt()).not.toContain('No se encontró');
    expect(c.faltan()[0].id).toBe('recibo');
    // Sin solicitud (se buscó y no está), en el SUA dice por qué casi nunca casa por importe.
    leer({ ...RECIBO, recibo: { tipo: 'imss', que: 'de las cuotas del IMSS (el SUA)' }, ya_pedido: [] });
    expect(txt()).toContain('No se encontró su solicitud por el mismo importe en las 9 bases (el SUA se pide por base');
  });

  it('[PGP.122.20] DS68 · el aviso de duplicados ya no dice «hoy»: cada una con su base, fecha y gasto; lo que ya nombra el recibo no se repite', () => {
    abrir();
    leer(RECIBO);
    c.duplicados.set([RECIBO.ya_pedido![0], { donde: 'kepler', id: null, sucursal: '00', folio: '0011026', fecha: '2026-11-25', total: 9100, nota: null, gasto: null }]);
    fix.detectChanges();
    expect(c.duplicadosVisibles().map((d) => d.folio)).toEqual(['0011026']);
    expect(txt()).toContain('Ya hay otra solicitud al mismo acreedor por el mismo total.');
    expect(txt()).toContain('X-A-15 00/0011026 del 25/11/2026, $9,100.00 con impuestos; sin gasto ligado');
    expect(txt()).not.toContain('por el mismo total hoy');
  });

  it('[PGP.122.20] (revisión del PR) la factura de la BANDEJA que es el recibo de un impuesto también frena: se pregunta al servidor', () => {
    const RECIBO_F = F({ uuid: '5a5a0004-0000-4000-8000-000000000c01', serie_folio: 'R-c01', total: 9100, subtotal: 9100, iva: 0 });
    abrir([RECIBO_F]);
    elegir(REFRENDO);
    expect(c.renglones()[0].concepto).toBe('GAS');
    c.usarFactura(RECIBO_F);
    const req = http.expectOne((r) => r.url.endsWith('/recibo-de-impuesto'));
    expect(req.request.params.get('uuid')).toBe(RECIBO_F.uuid);
    expect(req.request.params.get('sucursal')).toBe('06');
    req.flush({ recibo: { tipo: 'isn', que: 'del impuesto sobre nómina' }, ya_pedido: RECIBO.ya_pedido });
    fix.detectChanges();
    expect(c.faltan()[0].id).toBe('recibo');
    expect(c.renglones()[0].concepto).toBeNull(); // el hábito (refrendo) se quita
    expect(txt()).toContain('Esta factura es el recibo del impuesto sobre nómina, ya pagado: no se pide otra vez.');
    expect(txt()).not.toContain('Listo para firma');
  });

  it('⛔ NEGATIVA [PGP.122.20] — una factura de la bandeja que no es recibo no se frena ni pierde su concepto', () => {
    abrir([F()]);
    elegir(REFRENDO);
    c.usarFactura(F());
    http.expectOne((r) => r.url.endsWith('/recibo-de-impuesto')).flush({ recibo: null, ya_pedido: null });
    fix.detectChanges();
    expect(c.faltan().some((f) => f.id === 'recibo')).toBe(false);
    expect(c.renglones()[0].concepto).toBe('GAS');
  });

  it('⛔ NEGATIVA [PGP.122.20] — si la pregunta de la bandeja falla no se afirma nada (el 400 de crear sigue siendo la compuerta)', () => {
    abrir([F()]);
    elegir(REFRENDO);
    c.usarFactura(F());
    http.expectOne((r) => r.url.endsWith('/recibo-de-impuesto')).flush('caído', { status: 500, statusText: 'Error' });
    fix.detectChanges();
    expect(c.faltan().some((f) => f.id === 'recibo')).toBe(false);
    expect(c.renglones()[0].concepto).toBe('GAS');
    expect(txt()).not.toContain('Esta factura es el recibo');
  });
});

describe('[PGP.122.21] el buscador de acreedores explica el vacío en vez de negar la existencia', () => {
  /*
   * ⛔ El caso que lo originó (Edgar, 2026-12-04): tecleó `GN001` en CEDIS y la pantalla contestó
   * «Sin acreedores de gasto con eso en esta base». Es falso: medido ese día, `GN001` está en el
   * catálogo de Kepler de las NUEVE bases. Lo que pasa es que está FUERA DEL ALCANCE (DS3: la
   * nómina tiene su propio flujo). Un rótulo que niega lo que existe manda a buscar el defecto
   * donde no está — y acá mandó a revisar el catálogo de Kepler, que estaba bien.
   */
  let fix: ComponentFixture<FinanzasPedirGastoComponent>;
  let c: FinanzasPedirGastoComponent;

  // Este describe es HERMANO del de arriba, no hijo: no hereda su TestBed. Sin esta
  // configuracion el componente no se puede construir -- NG0201 por ConfirmationService,
  // que en la app provee `app.config.ts` -- y las seis pruebas de abajo fallan por el
  // andamio, no por el producto. Medido el 2026-12-04, al destrabar `Lint & test`.
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [FinanzasPedirGastoComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), ConfirmationService, { provide: LOCALE_ID, useValue: 'es-MX' }],
    });
  });

  beforeEach(() => {
    fix = TestBed.createComponent(FinanzasPedirGastoComponent);
    c = fix.componentInstance;
  });

  // ⛔ Esta prueba decia lo contrario hasta el 2026-12-04: afirmaba que la nomina se
  //    declaraba fuera de alcance «con su propio flujo». `[PGP.122.22]` derogo esa regla
  //    por pedido de Edgar -- la nomina YA se puede pedir --, asi que ahora se verifica
  //    justo lo contrario: GN001 no se juzga fuera de alcance. Si la busqueda no trae
  //    nada, el mensaje es el generico, el mismo que cualquier clave que no esta.
  it('⭐ [PGP.122.22] la nomina YA NO se declara fuera de alcance', () => {
    c.ultimaBusqueda.set('GN001');
    expect(c.mensajeSinAcreedores()).not.toContain('su propio flujo');
    expect(c.mensajeSinAcreedores()).toBe('Sin acreedores de gasto con eso en esta base');
  });

  it('las comisiones bancarias también dicen su motivo', () => {
    c.ultimaBusqueda.set('GB010');
    expect(c.mensajeSinAcreedores()).toContain('estado de cuenta');
  });

  it('una clave que NO es de gasto dice que se captura en Kepler', () => {
    c.ultimaBusqueda.set('C0123');
    expect(c.mensajeSinAcreedores()).toContain('Kepler');
  });

  it('⛔ NEGATIVA: un acreedor de gasto que de verdad no está sigue diciendo «no hay» — el mensaje nuevo no se come al viejo', () => {
    c.ultimaBusqueda.set('G9999');
    expect(c.mensajeSinAcreedores()).toBe('Sin acreedores de gasto con eso en esta base');
  });

  it('⛔ NEGATIVA: un NOMBRE libre no se juzga como clave (un proveedor que se llame «GN001 SA» no existe, pero «walmart» sí)', () => {
    c.ultimaBusqueda.set('walmart');
    expect(c.mensajeSinAcreedores()).toBe('Sin acreedores de gasto con eso en esta base');
  });

  it('⛔ NEGATIVA: si la búsqueda FALLÓ, eso gana — no se confunde un error de red con un alcance', () => {
    c.ultimaBusqueda.set('GN001');
    c.buscarFallo.set(true);
    expect(c.mensajeSinAcreedores()).toBe('No se pudo buscar: intenta otra vez');
  });
});
