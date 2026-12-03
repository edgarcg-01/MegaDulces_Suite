import { describe, expect, it } from 'vitest';
import type { HrDocumentoDto } from '@megadulces/contracts';
import { MAX_BYTES, filasDelExpediente, problemaDelArchivo } from './persona-expediente.component';

const doc = (llave: string, slot: string, vigente = true): HrDocumentoDto => ({
  llave, slot, file_name: `${slot}.pdf`, content_type: 'application/pdf', url: vigente ? 'https://x/y' : null, en_bucket: true,
  origen: 'suite', recibido_en: '2026-12-03T10:00:00Z', subido_por_nombre: 'rh', vigente,
  retired_at: vigente ? null : '2026-12-03T11:00:00Z', retired_by_name: null, retire_reason: vigente ? null : 'era de otra persona',
});

describe('[AU.45] Expediente en la ficha', () => {
  const cas = [{ key: 'ine', label: 'INE', obligatorio: true }, { key: 'licencia', label: 'Licencia', obligatorio: false }];

  it('cada casillero muestra su vigente; un retirado no cuenta', () => {
    const f = filasDelExpediente(cas, [doc('a', 'ine', false), doc('b', 'ine')]);
    expect(f[0].doc?.llave).toBe('b');
    expect(f[0].cuantos).toBe(1);
    expect(f[1].doc).toBeNull();
  });

  it('sólo retirados = falta', () => {
    expect(filasDelExpediente(cas, [doc('a', 'ine', false)])[0].doc).toBeNull();
  });

  it('valida el archivo antes de subirlo, igual que el servidor', () => {
    expect(problemaDelArchivo({ size: 0, type: 'application/pdf' })).toMatch(/vacío/);
    expect(problemaDelArchivo({ size: MAX_BYTES + 1, type: 'application/pdf' })).toMatch(/10 MB/);
    expect(problemaDelArchivo({ size: 10, type: 'application/zip' })).toMatch(/PDF o imagen/);
    expect(problemaDelArchivo({ size: 10, type: 'image/jpeg' })).toBeNull();
    expect(problemaDelArchivo({ size: 10, type: 'application/pdf' })).toBeNull();
  });
});
