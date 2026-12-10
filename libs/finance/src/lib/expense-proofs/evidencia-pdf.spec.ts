import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Readable } from 'node:stream';
import { Permission } from '@megadulces/platform-core';
import { ExpenseProofsService } from './expense-proofs.service';

const LLAVE = 'finance/tenant-a/expense-proofs/comprobante.pdf';
const CAPTURISTA = { username: 'capturista', full_name: 'Capturista de prueba' };

function montar(files: unknown = [{ kind: 'pdf', public_id: LLAVE }]) {
  const servicio = Object.create(ExpenseProofsService.prototype) as ExpenseProofsService;
  const fuente = { stream: Readable.from(['%PDF']), length: 4 };
  const readStream = vi.fn(async () => fuente);
  Object.assign(servicio, {
    tenantCtx: { requireTenantId: () => 'tenant-a' },
    tk: { run: (fn: (trx: unknown) => unknown) => fn(() => ({
      where: () => ({ first: async () => ({ created_by: CAPTURISTA.username, files }) }),
    })) },
    storage: { readStream },
  });
  return { servicio, readStream, fuente };
}

describe('lectura de un PDF del vale', () => {
  it('transmite el PDF al dueño, incluso con adjuntos históricos sin public_id', async () => {
    const { servicio, readStream, fuente } = montar(JSON.stringify([{ url: LLAVE }]));
    await expect(servicio.evidenciaPdf('v1', LLAVE, CAPTURISTA)).resolves.toBe(fuente);
    expect(readStream).toHaveBeenCalledOnce();
    expect(readStream).toHaveBeenCalledWith(LLAVE);
  });

  it('permite que un aprobador lea el comprobante', async () => {
    const { servicio, fuente } = montar();
    await expect(servicio.evidenciaPdf('v1', LLAVE, {
      username: 'aprobador', permissions: { [Permission.FINANCE_EXPENSES_COMPROBAR]: true },
    })).resolves.toBe(fuente);
  });

  it('un capturista ajeno no llega al almacenamiento', async () => {
    const { servicio, readStream } = montar();
    await expect(servicio.evidenciaPdf('v1', LLAVE, { username: 'ajeno', full_name: 'Otra persona' }))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(readStream).not.toHaveBeenCalled();
  });

  it.each([
    'finance/tenant-a/expense-proofs/otro.pdf',
    'finance/tenant-b/expense-proofs/comprobante.pdf',
    'finance/tenant-a/expense-proofs/imagen.jpg',
  ])('rechaza archivos ajenos al vale, a la empresa o de otro tipo (%s)', async (archivo) => {
    const { servicio, readStream } = montar([
      { public_id: LLAVE, kind: 'pdf' },
      { public_id: 'finance/tenant-b/expense-proofs/comprobante.pdf', kind: 'pdf' },
      { public_id: 'finance/tenant-a/expense-proofs/imagen.jpg', kind: 'image' },
    ]);
    await expect(servicio.evidenciaPdf('v1', archivo, CAPTURISTA)).rejects.toBeInstanceOf(NotFoundException);
    expect(readStream).not.toHaveBeenCalled();
  });
});
