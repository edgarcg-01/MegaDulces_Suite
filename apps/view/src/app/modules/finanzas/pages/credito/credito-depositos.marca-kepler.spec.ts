import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import type { DepositoCobro, DepositosRespuesta } from '@megadulces/contracts';
import { CreditoDepositosService } from '../../credito-depositos.service';
import { FinanzasCreditoDepositosComponent } from './finanzas-credito-depositos.component';
import {
  aParametros, avisosNoMedido, filtrar, keplerDeParametros, opcionesKepler, resumir, textoDuplicado, textoKepler, universo,
} from './credito-depositos.shared';

/**
 * `[CAU.8.6]` La marca de Kepler en «Depósitos»: cada cobro dice si lo escribió la Suite o se capturó a mano, el capturado a mano
 * que podría repetir uno de la Suite lo dice, y el filtro por quién lo escribió acota toda la pantalla (la tira y la lista cuentan
 * lo mismo). Archivo aparte para no tocar las pruebas que ya estaban en `main`.
 */

const HOY = '2026-12-21';

function cobro(p: Partial<DepositoCobro> & { folio: string }): DepositoCobro {
  return {
    sucursal: '08', fecha: '2026-12-19', fecha_documento: '2026-12-19', dias: 2, cliente_code: 'C2061', cliente_nombre: 'Cliente uno',
    vendedor_code: 'V1', vendedor_nombre: 'Vendedor uno', monto: 13948, cuenta: '4176', cuenta_nombre: 'BBVA 4176',
    cuenta_bancos: 'BBVA 4176', libro_hasta: '2026-12-20', clase: 'falta_depositar', estado: 'falta', motivo: null, renglones: [], posibles: [],
    antes_del_rango: false, escrito_por: 'mano', duplica_a: null, ...p,
  } as DepositoCobro;
}

const LISTA: DepositoCobro[] = [
  cobro({ folio: '0000780', escrito_por: 'suite', clase: 'en_banco', estado: 'en_banco' }),
  cobro({ folio: '0000816', duplica_a: '0000780' }),
  cobro({ folio: '0000900', monto: 500 }),
  cobro({ folio: '0000901', escrito_por: null, monto: 7 }),
];

describe('[CAU.8.6] el filtro «Quién lo escribió en Kepler»', () => {
  it('cada opción cuenta lo que la lista va a mostrar; el cobro sin dato sólo cuenta en «Todos»', () => {
    const o = opcionesKepler(LISTA);
    expect(o).toEqual([
      { value: '', label: 'Todos', count: 4 }, { value: 'suite', label: 'La Suite', count: 1 }, { value: 'mano', label: 'A mano', count: 2 },
    ]);
    for (const op of o.slice(1)) {
      expect(filtrar(LISTA, { clase: 'todos', sucursal: null, kepler: op.value as 'suite' | 'mano' }).length).toBe(op.count);
    }
  });

  it('acota también la respuesta de arriba: con «A mano», el resumen no cuenta el de la Suite', () => {
    const mano = resumir(filtrar(LISTA, { clase: 'todos', sucursal: null, kepler: 'mano' }));
    expect(mano.total.cobros).toBe(2);
    expect(mano.en_banco.cobros).toBe(0);
  });

  it('sin filtro de Kepler, se comporta como antes', () => {
    expect(filtrar(LISTA, { clase: 'todos', sucursal: null }).length).toBe(4);
    expect(filtrar(LISTA, { clase: 'todos', sucursal: null, kepler: 'todos' }).length).toBe(4);
  });

  it('va y vuelve en la dirección; un valor raro es «todos»', () => {
    const p = aParametros({ desde: null, hasta: null, clase: 'falta_depositar', sucursal: null, q: '', kepler: 'mano' });
    expect(p).toEqual({ kepler: 'mano' });
    expect(keplerDeParametros(new URLSearchParams(p))).toBe('mano');
    expect(keplerDeParametros(new URLSearchParams('kepler=credito'))).toBe('todos');
    expect(aParametros({ desde: null, hasta: null, clase: 'falta_depositar', sucursal: null, q: '', kepler: 'todos' })).toEqual({});
  });

  it('el universo lo dice', () => {
    const r = { desde: '2026-10-22', hasta: HOY, hoy: HOY, conciliacion_desde: '2026-08-01' };
    expect(universo(r, null, 'suite')).toContain('que escribió la Suite en Kepler');
    expect(universo(r, null, 'mano')).toContain('capturados a mano en Kepler');
    expect(universo(r, null)).not.toContain('Kepler');
  });
});

describe('[CAU.8.6] los textos', () => {
  it('sin dato no es «a mano»', () => {
    expect(textoKepler({ escrito_por: 'suite' })).toBe('Lo escribió la Suite');
    expect(textoKepler({ escrito_por: 'mano' })).toBe('Capturado a mano');
    expect(textoKepler({ escrito_por: null })).toBe('Sin dato');
    expect(textoKepler({})).toBe('Sin dato');
  });

  it('el posible duplicado nombra el cobro de la Suite y dice qué revisar', () => {
    expect(textoDuplicado({ duplica_a: '0000780' })).toContain('0000780');
    expect(textoDuplicado({ duplica_a: '0000780' })).toContain('Revisa si es el mismo depósito');
    expect(textoDuplicado({ duplica_a: null })).toBeNull();
  });

  it('si la bitácora no se leyó, la pantalla lo avisa', () => {
    expect(avisosNoMedido(['escritos'])[0]).toContain('«Sin dato»');
    expect(avisosNoMedido([])).toEqual([]);
  });
});

function respuestaCon(cobros: DepositoCobro[], noMedido: DepositosRespuesta['no_medido'] = []): DepositosRespuesta {
  const cero = { cobros: 0, monto: 0 };
  return {
    hoy: HOY, desde: '2026-10-22', hasta: HOY, conciliacion_desde: '2026-08-01', dias_viejo: 30, calculado_en: `${HOY}T16:00:00.000Z`,
    freshness: { data_as_of: `${HOY}T16:00:00.000Z`, status: 'fresh', stale: false, age_human: '1 min', inputs: [] },
    rango: { en_banco: cero, falta_depositar: cero, falta_ligar: cero, no_se_sabe: cero, otro: cero, total: cero },
    antes_del_rango: { falta_depositar: cero, falta_ligar: cero, no_se_sabe: cero, otro: cero },
    no_medido: noMedido, sucursales: [], cuentas_sin_descarga: [], cobros,
  } as DepositosRespuesta;
}

async function montar(r: DepositosRespuesta): Promise<HTMLElement> {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [FinanzasCreditoDepositosComponent],
    providers: [
      provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap({ clase: 'todos' }) } } },
      { provide: CreditoDepositosService, useValue: { depositos: () => of(r) } },
    ],
  });
  const f = TestBed.createComponent(FinanzasCreditoDepositosComponent);
  f.detectChanges();
  await f.whenStable();
  f.detectChanges();
  return f.nativeElement as HTMLElement;
}

describe('[CAU.8.6] la pantalla pinta la marca', () => {
  it('cada renglón dice quién lo escribió, y el posible duplicado lo dice en su renglón', async () => {
    const el = await montar(respuestaCon(LISTA));
    const marcas = [...el.querySelectorAll('app-marca-kepler .mk')].map((m) => m.getAttribute('data-quien'));
    expect(marcas.filter((q) => q === 'suite').length).toBe(1);
    expect(marcas.filter((q) => q === 'mano').length).toBe(2);
    expect(el.textContent).toContain('Podría repetir el 0000780');
    expect(el.textContent).toContain('Sin dato');
    expect(el.textContent).toContain('Quién lo escribió en Kepler');
  });

  it('sin bitácora no ofrece el filtro ni pinta «a mano»', async () => {
    const el = await montar(respuestaCon(LISTA.map((c) => ({ ...c, escrito_por: null, duplica_a: null })), ['escritos']));
    expect(el.querySelectorAll('app-marca-kepler').length).toBe(0);
    expect(el.textContent).not.toContain('Quién lo escribió en Kepler;');
    expect(el.textContent).toContain('No se pudo leer qué cobros escribió la Suite');
  });
});
