import type { PeticionAltaCobroCfdi } from '../../customer-ledger/cobro-docnew.escritor';
import type { PropuestaCobro } from './propuesta-cobro';
import {
  folioDeKepler, registrarCobroCliente, type AltaEnKepler, type BitacoraAltas, type CamposAlta, type DepositoAlta, type FilaAlta, type KeplerAltas, type NuevaAlta,
} from './registrar-cobro.motor';

/** `[CAU.1.3]` El motor del alta, con la bitácora en memoria y Kepler de mentira. Cuentas y folios inventados. */

const AHORA = { hoy: '2026-12-14', hora: '19:05', iso: '2026-12-15T01:05:00.000Z' };

const lista = (o: Partial<Extract<PropuestaCobro, { estado: 'lista' }>> = {}): PropuestaCobro => ({
  estado: 'lista', line_key: 'L1', sucursal: '06', cliente: 'C2023', por: 'codigo', evidencia: 'MD06C2023', importe: 1160,
  factura: { doc_code: 'UD0801', folio: '0000951', importe: 1160, saldo: 1160, fecha: '2026-12-01', vencimiento: null },
  forma_pago: '01', ...o,
});
const deposito = (o: Partial<DepositoAlta> = {}): DepositoAlta =>
  ({ statement_line_id: 'S1', fecha: '2026-12-13', hora: '09:16', propuesta: lista(), banco: '4166', formas: { '01': 'Efectivo' }, ...o });

function bitacoraEnMemoria(inicial: FilaAlta[] = []) {
  const filas = new Map(inicial.map((f) => [f.statement_line_id, { ...f }]));
  const reclamos: NuevaAlta[] = [];
  const b: BitacoraAltas = {
    leer: async (id) => (filas.has(id) ? { ...filas.get(id)! } : null),
    reclamar: async (n, previo) => {
      const hoy = filas.get(n.statement_line_id);
      if (!previo) {
        if (hoy) return false;
      } else if (!hoy || hoy.status !== previo.status || hoy.attempts !== previo.attempts) {
        return false;
      }
      reclamos.push(n);
      filas.set(n.statement_line_id, {
        statement_line_id: n.statement_line_id, status: 'escribiendo', attempts: (hoy?.attempts ?? 0) + 1,
        kepler_folio: null, kepler_uuid: null, note: null, updated_at: AHORA.iso,
      });
      return true;
    },
    guardar: async (id, c: CamposAlta) => { filas.set(id, { ...filas.get(id)!, ...c }); },
  };
  return { b, filas, reclamos };
}

function keplerDeMentira(o: { encendida?: boolean; vivos?: { folio: string; estatus: string }[][]; alta?: AltaEnKepler | Error } = {}) {
  const llamadas: { ensayo: boolean; p: PeticionAltaCobroCfdi }[] = [];
  let vuelta = 0;
  const k: KeplerAltas = {
    encendida: () => (o.encendida === false ? { encendida: false, motivo: 'KEPLER_COBRO_CFDI_BANCO_ESCRITURA_06 no está «encendida»' } : { encendida: true, motivo: null }),
    vivos: async () => (o.vivos ? o.vivos[Math.min(vuelta++, o.vivos.length - 1)] : []),
    alta: async (p, x) => {
      llamadas.push({ ensayo: x.ensayo, p });
      if (o.alta instanceof Error) throw o.alta;
      if (x.ensayo) return { preparada: true, resultado: { estado: 'ensayada', motivo: 'ok' } };
      return o.alta ?? { preparada: true, resultado: { estado: 'alta', folio: '0000672', uuid: 'AAAA-BBBB' } };
    },
  };
  return { k, llamadas };
}

const correr = (d: DepositoAlta, b: BitacoraAltas, k: KeplerAltas, ensayo = false) => registrarCobroCliente(d, { bitacora: b, kepler: k, ahora: AHORA }, { ensayo });

describe('registrarCobroCliente', () => {
  it('da de alta, guarda el folio y el UUID', async () => {
    const { b, filas, reclamos } = bitacoraEnMemoria();
    const { k, llamadas } = keplerDeMentira();
    const r = await correr(deposito(), b, k);
    expect(r).toMatchObject({ estado: 'escrito', folio: '0000672', uuid: 'AAAA-BBBB' });
    expect(filas.get('S1')).toMatchObject({ status: 'escrito', kepler_folio: '0000672', attempts: 1, written_at: AHORA.iso });
    expect(reclamos[0]).toMatchObject({ kepler_branch: '06', customer_code: 'C2023', invoice_docto: 'UD0801-0000951', bank_key: '4166', amount: 1160, payment_form: '01' });
    expect(llamadas).toHaveLength(1);
  });

  it('el segundo clic no manda otra alta: devuelve lo que ya está', async () => {
    const { b } = bitacoraEnMemoria();
    const { k, llamadas } = keplerDeMentira();
    await correr(deposito(), b, k);
    const r = await correr(deposito(), b, k);
    expect(r).toMatchObject({ estado: 'ya_estaba', folio: '0000672' });
    expect(llamadas).toHaveLength(1);
  });

  it('dos clics a la vez: sólo uno reclama y manda el alta', async () => {
    const { b } = bitacoraEnMemoria();
    const { k, llamadas } = keplerDeMentira();
    const [x, y] = await Promise.all([correr(deposito(), b, k), correr(deposito(), b, k)]);
    expect([x.estado, y.estado].sort()).toEqual(['escrito', 'ocupado']);
    expect(llamadas).toHaveLength(1);
  });

  it('si Kepler ya tiene el cobro vivo, lo cede y no da de alta otro', async () => {
    const { b, filas } = bitacoraEnMemoria();
    const { k, llamadas } = keplerDeMentira({ vivos: [[{ folio: '0000660', estatus: '' }, { folio: '0000650', estatus: 'C' }]] });
    const r = await correr(deposito(), b, k);
    expect(r).toMatchObject({ estado: 'cedido', folio: '0000660' });
    expect(filas.get('S1')?.status).toBe('cedido');
    expect(llamadas).toHaveLength(0);
  });

  it('dos cobros vivos por el mismo importe: no elige, lo rechaza para revisar', async () => {
    const { b } = bitacoraEnMemoria();
    const { k, llamadas } = keplerDeMentira({ vivos: [[{ folio: '0000660', estatus: '' }, { folio: '0000661', estatus: '' }]] });
    const r = await correr(deposito(), b, k);
    expect(r.estado).toBe('rechazado');
    expect(llamadas).toHaveLength(0);
  });

  it('una respuesta ilegible queda en duda; la vuelta siguiente verifica y lo da por escrito sin repetir', async () => {
    const { b, filas } = bitacoraEnMemoria();
    const uno = keplerDeMentira({ alta: { preparada: true, resultado: { estado: 'incierta', motivo: 'se cortó' } } });
    expect((await correr(deposito(), b, uno.k)).estado).toBe('en_duda');
    expect(filas.get('S1')?.status).toBe('en_duda');
    const dos = keplerDeMentira({ vivos: [[{ folio: '0000672', estatus: '' }]] });
    const r = await correr(deposito(), b, dos.k);
    expect(r).toMatchObject({ estado: 'escrito', folio: '0000672' });
    expect(dos.llamadas).toHaveLength(0);
  });

  it('una excepción del escritor es en duda, nunca rechazo', async () => {
    const { b } = bitacoraEnMemoria();
    const { k } = keplerDeMentira({ alta: new Error('ECONNRESET') });
    expect((await correr(deposito(), b, k)).estado).toBe('en_duda');
  });

  it('alta sin folio en la respuesta: lo busca en Kepler', async () => {
    const { b } = bitacoraEnMemoria();
    const { k } = keplerDeMentira({ vivos: [[], [{ folio: '0000673', estatus: '' }]], alta: { preparada: true, resultado: { estado: 'alta', folio: null, uuid: null } } });
    expect(await correr(deposito(), b, k)).toMatchObject({ estado: 'escrito', folio: '0000673' });
  });

  it('Kepler lo rechaza: queda rechazado con su error, y otro clic lo vuelve a intentar', async () => {
    const { b, filas } = bitacoraEnMemoria();
    const malo = keplerDeMentira({ alta: { preparada: true, resultado: { estado: 'rechazada', error: 'Factura saldada' } } });
    expect(await correr(deposito(), b, malo.k)).toMatchObject({ estado: 'rechazado', motivo: 'Kepler no lo dio de alta: Factura saldada' });
    const bueno = keplerDeMentira();
    expect((await correr(deposito(), b, bueno.k)).estado).toBe('escrito');
    expect(filas.get('S1')?.attempts).toBe(2);
  });

  it('sin preparar (sin enviar) queda rechazado y Kepler no escribió', async () => {
    const { b } = bitacoraEnMemoria();
    const { k } = keplerDeMentira({ alta: { preparada: false, motivo: 'El banco «4166» no está en el catálogo de Kepler 06' } });
    expect(await correr(deposito(), b, k)).toMatchObject({ estado: 'rechazado', motivo: /catálogo/ });
  });

  it('apagado: no escribe ni deja renglón', async () => {
    const { b, filas } = bitacoraEnMemoria();
    const { k, llamadas } = keplerDeMentira({ encendida: false });
    expect(await correr(deposito(), b, k)).toMatchObject({ estado: 'apagado', motivo: /ESCRITURA_06/ });
    expect(filas.size).toBe(0);
    expect(llamadas).toHaveLength(0);
  });

  it('el ensayo corre apagado, sin DocNew y sin renglón', async () => {
    const { b, filas } = bitacoraEnMemoria();
    const { k, llamadas } = keplerDeMentira({ encendida: false });
    expect((await correr(deposito(), b, k, true)).estado).toBe('ensayado');
    expect(llamadas).toEqual([expect.objectContaining({ ensayo: true })]);
    expect(filas.size).toBe(0);
  });

  it('una propuesta a mano no llega a Kepler', async () => {
    const { b } = bitacoraEnMemoria();
    const { k, llamadas } = keplerDeMentira();
    const aMano: PropuestaCobro = { estado: 'a_mano', line_key: 'L1', motivo: 'sin_factura_exacta', cuentas: [], por: 'codigo', evidencia: 'C2023', importe: 5 };
    expect((await correr(deposito({ propuesta: aMano }), b, k)).estado).toBe('no_listo');
    expect(llamadas).toHaveLength(0);
  });

  it('un renglón escribiendo de hace rato se trata como en duda: se verifica antes de repetir', async () => {
    const viejo: FilaAlta = { statement_line_id: 'S1', status: 'escribiendo', attempts: 1, kepler_folio: null, kepler_uuid: null, note: null, updated_at: '2026-12-15T00:30:00.000Z' };
    const { b } = bitacoraEnMemoria([viejo]);
    const { k, llamadas } = keplerDeMentira({ vivos: [[{ folio: '0000672', estatus: '' }]] });
    expect(await correr(deposito(), b, k)).toMatchObject({ estado: 'escrito', folio: '0000672' });
    expect(llamadas).toHaveLength(0);
  });

  it('un renglón escribiendo de hace un minuto está ocupado', async () => {
    const reciente: FilaAlta = { statement_line_id: 'S1', status: 'escribiendo', attempts: 1, kepler_folio: null, kepler_uuid: null, note: null, updated_at: '2026-12-15T01:04:00.000Z' };
    const { b } = bitacoraEnMemoria([reciente]);
    const { k, llamadas } = keplerDeMentira();
    expect((await correr(deposito(), b, k)).estado).toBe('ocupado');
    expect(llamadas).toHaveLength(0);
  });
});

describe('folioDeKepler', () => {
  it.each([['0000672', '0000672'], ['UA0701-0000672', '0000672'], [' 0000672 ', '0000672'], ['672', null], [null, null]])('%s → %s', (x, y) => {
    expect(folioDeKepler(x)).toBe(y);
  });
});
