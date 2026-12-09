// Sin `import ... from 'vitest'`: la config usa `globals: true` (ver `allocation.spec.ts`).
import type { KeplerPickPoolRow } from '@megadulces/contracts';
import { armarListaSurtidor, cabecerasKeplerSql, type CabeceraLista, type FilaOlaViva } from './lista-surtidor';

/**
 * `[GP.ST.1]` La lista del surtidor. Merece prueba propia porque decide **quién puede tomar qué**:
 * si dice «libre» a un pedido que surte otra persona, dos surtidores caminan el mismo pedido (el
 * servidor lo frena con 409, pero la persona ya perdió el viaje); si dice «tomado» a uno libre, el
 * pedido se queda sin surtir y nadie lo ve. Es la misma regla de «Tomar siguiente» (`asignarOla`).
 */

const YO = '11111111-1111-1111-1111-111111111111';
const OTRO = '22222222-2222-2222-2222-222222222222';

const pool = (folio: string, x: Partial<KeplerPickPoolRow> = {}): KeplerPickPoolRow => ({
  id: `id-${folio}`,
  source: 'kepler',
  sucursal: '01',
  serie: 1,
  folio,
  code: `UD4001-${folio}`,
  fecha: '2026-12-09',
  hora: '10:00',
  origen: 'TELEMARK',
  estatus: 'AUTORIZADO',
  cliente_code: 'C1',
  customer_name: 'Cliente de ejemplo',
  total: 100,
  lines: 3,
  units: 10,
  tamano: 'tanda',
  sin_catalogo: 0,
  ...x,
});

const ola = (folio: string, x: Partial<FilaOlaViva> = {}): FilaOlaViva => ({
  sucursal: '01',
  serie: 1,
  folio,
  wave_id: `w-${folio}`,
  wave_code: `OLA-${folio}`,
  status: 'abierta',
  assigned_to: null,
  assigned_nombre: null,
  liberada_at: null,
  started_at: null,
  pedidos_en_ola: 1,
  ...x,
});

const cab = (folio: string, x: Partial<CabeceraLista> = {}): CabeceraLista => ({
  sucursal: '01',
  serie: 1,
  folio,
  fecha: '2026-12-09',
  hora: '09:00',
  estatus: 'AUTORIZADO',
  origen: 'TELEMARK',
  cliente_code: 'C2',
  destino_nombre: 'Abarrotes de ejemplo',
  importe: '250.50',
  vendedor_code: 'V1',
  vendedor_nombre: 'Vendedora de ejemplo',
  renglones: 4,
  ...x,
});

const arma = (p: Partial<Parameters<typeof armarListaSurtidor>[0]>) =>
  armarListaSurtidor({ pool: [], olas: [], cabeceras: [], userId: YO, origen: 'TELEMARK', ...p });

describe('armarListaSurtidor', () => {
  it('un pedido fuera de ola es libre y trae la vendedora de la cabecera', () => {
    const [r] = arma({ pool: [pool('0000001')], cabeceras: [cab('0000001')] });
    expect(r.estado).toBe('libre');
    expect(r.vendedor_nombre).toBe('Vendedora de ejemplo');
    expect(r.wave_id).toBeNull();
  });

  it('fuera de ola con claves sin catálogo no se puede tomar', () => {
    const [r] = arma({ pool: [pool('0000001', { sin_catalogo: 2 })] });
    expect(r.estado).toBe('sin_catalogo');
  });

  it('en una ola de otra persona es «tomado» y dice quién y desde cuándo', () => {
    const [r] = arma({
      olas: [ola('0000002', { assigned_to: OTRO, assigned_nombre: 'Otra persona', status: 'en_surtido', started_at: '2026-12-09T16:40:00Z' })],
      cabeceras: [cab('0000002')],
    });
    expect(r.estado).toBe('tomado');
    expect(r.tomado_por).toBe('Otra persona');
    expect(r.tomado_desde).toBe('2026-12-09T16:40:00.000Z');
  });

  it('en una ola mía es «tuyo»', () => {
    const [r] = arma({ olas: [ola('0000003', { assigned_to: YO, assigned_nombre: 'Yo', status: 'en_surtido' })], cabeceras: [cab('0000003')] });
    expect(r.estado).toBe('tuyo');
  });

  it('en una ola sin dueño: sola es libre; con otros pedidos es tanda', () => {
    const lista = arma({
      olas: [ola('0000004'), ola('0000005', { pedidos_en_ola: 3 })],
      cabeceras: [cab('0000004'), cab('0000005')],
    });
    expect(lista.find((r) => r.folio === '0000004')?.estado).toBe('libre');
    expect(lista.find((r) => r.folio === '0000005')?.estado).toBe('en_tanda');
  });

  it('en surtido sin dueño: sólo es libre si la consola la liberó (la misma regla de «Tomar siguiente»)', () => {
    const lista = arma({
      olas: [ola('0000006', { status: 'en_surtido' }), ola('0000007', { status: 'en_surtido', liberada_at: '2026-12-09T15:00:00Z' })],
      cabeceras: [cab('0000006'), cab('0000007')],
    });
    expect(lista.find((r) => r.folio === '0000006')?.estado).toBe('tomado');
    expect(lista.find((r) => r.folio === '0000007')?.estado).toBe('libre');
  });

  it('un pedido cancelado en Kepler no se ofrece, salvo que ya sea tuyo', () => {
    const lista = arma({
      olas: [ola('0000008'), ola('0000009', { assigned_to: YO, status: 'en_surtido' })],
      cabeceras: [cab('0000008', { estatus: 'CANCELADO' }), cab('0000009', { estatus: 'CANCELADO' })],
    });
    expect(lista.map((r) => r.folio)).toEqual(['0000009']);
  });

  it('filtra por origen, pero lo tuyo siempre aparece', () => {
    const lista = arma({
      pool: [pool('0000010', { origen: 'SUCURSAL' }), pool('0000011')],
      olas: [ola('0000012', { assigned_to: YO })],
      cabeceras: [cab('0000012', { origen: 'SUCURSAL' })],
    });
    expect(lista.map((r) => r.folio).sort()).toEqual(['0000011', '0000012']);
  });

  it('ordena lo más viejo primero: fecha, hora y folio', () => {
    const lista = arma({
      pool: [
        pool('0000020', { fecha: '2026-12-09', hora: '08:00' }),
        pool('0000021', { fecha: '2026-12-08', hora: '17:00' }),
        pool('0000022', { fecha: '2026-12-09', hora: null }),
      ],
    });
    expect(lista.map((r) => r.folio)).toEqual(['0000021', '0000020', '0000022']);
  });

  it('el importe de la cabecera llega como número', () => {
    const [r] = arma({ olas: [ola('0000030')], cabeceras: [cab('0000030', { importe: '1234.56' })] });
    expect(r.total).toBe(1234.56);
  });
});

describe('cabecerasKeplerSql', () => {
  it('lleva un VALUES con tres parámetros por llave', () => {
    const sql = cabecerasKeplerSql(3);
    expect((sql.match(/\(\?::text, \?::int, \?::text\)/g) ?? []).length).toBe(3);
  });
});
