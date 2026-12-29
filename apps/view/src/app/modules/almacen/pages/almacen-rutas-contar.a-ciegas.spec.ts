import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { of } from 'rxjs';
import { ComercialService } from '../../comercial/comercial.service';
import { AlmacenRutasContarComponent } from './almacen-rutas-contar.component';

/** `[RD.CAJA.7]` El conteo del camión es a ciegas. Se ejerce la pantalla; los valores están hechos a mano. */
const linea = (sku: string, producto: string, esperado: number, barcode: string | null = null) =>
  ({ sku, producto, unidad: 'PAQ', esperado, costo_unitario: 10, importe: esperado * 10, barcode });

function montar(lines = [linea('08057', 'PALETA', 7731, '7501234567890'), linea('100871', 'CHICLE', 4482)]) {
  localStorage.clear();
  const enviados: { lines: { sku: string; qty: number }[] }[] = [];
  const api = {
    routeCountSheet: () => of({ route_no: '21', foto_fecha: '2026-12-28', renglones: lines.length, lines, hoy: '2026-12-28' }),
    registerRouteCount: (b: { lines: { sku: string; qty: number }[] }) => { enviados.push(b); return of({ count_id: 'x', route_no: '21', count_date: '2026-12-28', renglones: b.lines.length, importe_sumado: 0, importe_declarado: null, cuadra: null, aviso: '' }); },
  };
  TestBed.configureTestingModule({
    imports: [AlmacenRutasContarComponent],
    providers: [
      { provide: ComercialService, useValue: api }, { provide: Router, useValue: { navigate: () => Promise.resolve(true) } },
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ ruta: '21' }) } } },
    ],
  });
  const f = TestBed.createComponent(AlmacenRutasContarComponent);
  f.detectChanges();
  const c = f.componentInstance;
  const texto = () => { f.detectChanges(); return (f.nativeElement as HTMLElement).textContent ?? ''; };
  const contar = (t: string) => { c.borrador.set(t); c.confirmar(); };
  return { c, texto, contar, enviados };
}
const sinComas = (t: string) => t.replace(/,/g, '');

describe('[RD.CAJA.7] contar el camión a ciegas', () => {
  it('no enseña cuánto debería haber: ni al contar, ni al pedir otra vez, ni en la revisión', () => {
    const m = montar();
    const vistas = [m.texto()];
    m.contar('5'); vistas.push(m.texto());
    m.contar('5'); vistas.push(m.texto());
    m.contar('4482'); m.c.irARevision(); vistas.push(m.texto());
    expect(m.c.fase()).toBe('revision');
    for (const v of vistas.slice(0, 3)) expect(sinComas(v)).not.toMatch(/7731|4482/);
    expect(sinComas(vistas[3])).not.toContain('7731');
    m.c.cerrar();
    expect(sinComas(m.texto())).toContain('7731'); // ya registrado, la comparación sí sale
  });

  it('si no coincide pide contar otra vez, una sola vez, y se queda con lo segundo', () => {
    const m = montar();
    m.contar('7000');
    expect(m.c.renglones()[0].estado).toBe('pendiente');
    expect(m.texto()).toContain('Cuenta este producto otra vez');
    expect(m.texto()).not.toMatch(/sobra|falta(?!n)|de más|de menos/i);
    m.contar('7001');
    expect(m.c.renglones()[0]).toMatchObject({ estado: 'difiere', contado: 7001 });
    expect(m.c.otraVez()).toBe(false);
  });

  it('si coincide a la primera, sigue al que falta', () => {
    const m = montar();
    m.contar('7731');
    expect(m.c.renglones()[0]).toMatchObject({ estado: 'igual', contado: 7731 });
    expect(m.c.actual()?.sku).toBe('100871');
  });

  it('«No hay ninguna» también se cuenta dos veces y viaja como cero', () => {
    const m = montar();
    m.c.marcarCero();
    expect(m.c.renglones()[0].estado).toBe('pendiente');
    m.c.marcarCero();
    m.contar('4482'); m.c.irARevision(); m.c.cerrar();
    expect(m.enviados[0].lines).toEqual([expect.objectContaining({ sku: '08057', qty: 0 }), expect.objectContaining({ sku: '100871', qty: 4482 })]);
  });

  it('un código escaneado con el cursor en la cantidad lleva a su producto y nunca entra como cantidad', () => {
    const m = montar();
    m.c.irA(1);
    m.contar('7501234567890');
    expect(m.c.actual()?.sku).toBe('08057');
    m.contar('7509999999999');
    expect(m.texto()).toContain('no está en la hoja');
    expect(m.c.renglones().every((r) => r.estado === 'pendiente')).toBe(true);
  });

  it('una cantidad con coma o letras no se adivina', () => {
    const m = montar();
    for (const t of ['1,000', '5a', '-3']) m.contar(t);
    expect(m.texto()).toContain('Escribe sólo el número');
    expect(m.c.renglones()[0].estado).toBe('pendiente');
  });
});
