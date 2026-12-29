/**
 * `[MCP.89]` Lo ya cobrado en el OTRO registro del cliente: el escritor lo mira antes de escribir y la mesa lo ofrece para ligar.
 */
import { PresaleControlService } from './presale-control.service';
import { KeplerTicketPreventaSinkAdapter } from './ticket-kepler/kepler-ticket-preventa-sink.adapter';

describe('[MCP.89] el ticket que está en el otro registro', () => {
  it('⭐ el escritor busca en cada clave y sólo devuelve el del mismo total', async () => {
    const buscadas: string[] = [];
    class Escritor extends KeplerTicketPreventaSinkAdapter {
      protected override async ticketsAMano(...a: Parameters<KeplerTicketPreventaSinkAdapter['ticketsAMano']>) {
        buscadas.push(a[3]);
        return [{ folioDigital: `${a[3]}-A`, fecha: '2026-12-20', total: 100 }, { folioDigital: `${a[3]}-B`, fecha: '2026-12-20', total: 250 }];
      }
      buscar(claves: string[]) { return this.ticketsEnOtrosRegistros(null as never, '01', 4, claves, 100, '2026-12-20'); }
    }
    const r = await new Escritor().buscar(['90002', '90003']);
    expect(buscadas).toEqual(['90002', '90003']);
    expect(r.map((x) => [x.folioDigital, x.otroRegistro])).toEqual([['90002-A', '90002'], ['90003-A', '90003']]);
    expect(await new Escritor().buscar([])).toEqual([]);
  });

  const cand = (folio: string, compartidos: number) => ({
    folio_digital: folio, fecha: '2026-12-20', caja: 4, total: 100, cashier_name: null, shared_products: compartidos, order_products: 3, linked_to_order_code: null,
  });
  function mesa(otros: string[], porClave: Record<string, unknown[]>) {
    const svc = new PresaleControlService({} as never, {} as never, {} as never) as unknown as {
      buscarCandidatos: (...a: unknown[]) => Promise<unknown[]>;
      candidatosDeLaMesa: (...a: unknown[]) => Promise<Array<{ folio_digital: string; other_record_code?: string }>>;
    };
    svc.buscarCandidatos = async (_t, _n, fila) => porClave[(fila as { erp_customer_code: string }).erp_customer_code] ?? [];
    const trx = { raw: async () => ({ rows: otros.map((clave) => ({ clave, nombre: 'X', telefono: null, activo: true })) }) };
    return svc.candidatosDeLaMesa(trx, 't', { customer_id: 'c', branch: '01', erp_customer_code: '90001' }, '2026-12-20', '2026-12-21');
  }
  it('⭐ ofrece el del otro registro diciendo su clave, y el que más se parece va primero', async () => {
    const r = await mesa(['90002'], { '90001': [cand('01UD1004-1', 0)], '90002': [cand('01UD1004-2', 3)] });
    expect(r.map((x) => [x.folio_digital, x.other_record_code])).toEqual([['01UD1004-2', '90002'], ['01UD1004-1', undefined]]);
  });
  it('NEGATIVO: del otro registro no ofrece un ticket sin productos en común; con uno solo, lo de siempre', async () => {
    expect((await mesa(['90002'], { '90001': [], '90002': [cand('01UD1004-2', 0)] }))).toEqual([]);
    expect((await mesa([], { '90001': [cand('01UD1004-1', 0)] })).map((x) => x.folio_digital)).toEqual(['01UD1004-1']);
  });
});
