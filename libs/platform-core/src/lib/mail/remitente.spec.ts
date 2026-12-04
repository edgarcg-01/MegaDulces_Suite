import { motivoParaRechazar, nombreVisible, remitenteDe, type BuzonRemitente } from './remitente';

/**
 * `[OBS.0.3]` — Las pruebas del buzón de salida.
 *
 * ⭐ El control que importa acá no es «encuentra el buzón»: es que **el orden de precedencia sea el que
 * dice la regla de negocio**, porque invertirlo no rompe nada visible — simplemente manda el correo de
 * Contabilidad a nombre de la sucursal donde esa persona está sentada, y eso se descubre cuando un
 * proveedor contesta al lugar equivocado.
 */

const BUZONES: BuzonRemitente[] = [
  { scope: 'department', scope_key: 'contabilidad', email: 'conta@ejemplo.mx', display_name: 'Contabilidad · Mega Dulces' },
  { scope: 'department', scope_key: 'logistica', email: 'logi@ejemplo.mx', display_name: 'Logística · Mega Dulces' },
  { scope: 'warehouse', scope_key: '06', email: 'suc06@ejemplo.mx', display_name: 'Sucursal Canindo · Mega Dulces' },
  { scope: 'user', scope_key: 'u-1', email: 'propio@ejemplo.mx', display_name: 'Quien Sea · Mega Dulces' },
];

describe('[OBS.0.3] de qué buzón sale un correo', () => {
  it('el área gana sobre la sucursal: Contabilidad manda desde Contabilidad aunque esté sentada en una tienda', () => {
    const r = remitenteDe({ department_code: 'contabilidad', warehouse_code: '06' }, BUZONES);
    expect(r?.email).toBe('conta@ejemplo.mx');
    expect(r?.por).toBe('department');
  });

  it('sin buzón de área cae a la sucursal: así resuelven tienda y cajas, que son 72 personas', () => {
    const r = remitenteDe({ department_code: 'tienda', warehouse_code: '06' }, BUZONES);
    expect(r?.email).toBe('suc06@ejemplo.mx');
    expect(r?.por).toBe('warehouse');
  });

  it('la asignación individual gana sobre las dos: para eso se pone', () => {
    const r = remitenteDe({ id: 'u-1', department_code: 'contabilidad', warehouse_code: '06' }, BUZONES);
    expect(r?.email).toBe('propio@ejemplo.mx');
    expect(r?.por).toBe('user');
  });

  it('NEGATIVA: sin área ni sucursal devuelve null — son 153 de 279 personas y NO es un error', () => {
    expect(remitenteDe({}, BUZONES)).toBeNull();
    expect(remitenteDe({ department_code: '  ', warehouse_code: null }, BUZONES)).toBeNull();
  });

  it('NEGATIVA: un área que no tiene buzón no inventa otro — compras quedó fuera a propósito', () => {
    expect(remitenteDe({ department_code: 'compras' }, BUZONES)).toBeNull();
  });

  it('NEGATIVA: una fila con el correo vacío se ignora, no se usa como remitente', () => {
    const rotos: BuzonRemitente[] = [
      { scope: 'department', scope_key: 'rh', email: '   ', display_name: 'RH' },
    ];
    expect(remitenteDe({ department_code: 'rh' }, rotos)).toBeNull();
  });

  it('el código de área se compara sin importar mayúsculas ni espacios de más', () => {
    expect(remitenteDe({ department_code: ' Contabilidad ' }, BUZONES)?.por).toBe('department');
  });

  it('⛔ el nombre visible no puede partir la cabecera: se le quitan comillas, < > y saltos', () => {
    const malicioso = nombreVisible(
      { email: 'x@y.mx', display_name: 'Conta"\r\nBcc: alguien@otro.mx <x>', por: 'department' },
      'Mega Dulces'
    );
    expect(malicioso).not.toContain('"');
    expect(malicioso).not.toContain('<');
    expect(malicioso).not.toContain('\n');
    expect(malicioso).not.toContain('\r');
  });

  it('sin buzón, el nombre visible es el general', () => {
    expect(nombreVisible(null, 'Mega Dulces')).toBe('Mega Dulces');
  });
});

describe('[OBS.0.5] qué asignación de buzón se rechaza antes de tocar la base', () => {
  const buena = { scope: 'department', scope_key: 'contabilidad', email: 'conta@ejemplo.mx', display_name: 'Contabilidad' };

  it('una asignación completa pasa', () => {
    expect(motivoParaRechazar(buena)).toBeNull();
  });

  it('NEGATIVA: un alcance inventado no se escribe — la tabla tiene un CHECK, pero el aviso llega antes', () => {
    expect(motivoParaRechazar({ ...buena, scope: 'sucursales' })).toContain('Alcance');
  });

  it('⛔ NEGATIVA: un correo sin arroba o sin dominio se rechaza acá y no horas después', () => {
    for (const malo of ['conta', 'conta@', '@ejemplo.mx', 'conta@ejemplo', 'con ta@ejemplo.mx', '']) {
      expect(motivoParaRechazar({ ...buena, email: malo }), `debía rechazar «${malo}»`).toContain('correo');
    }
  });

  it('NEGATIVA: sin nombre visible se rechaza — si no, el correo llega firmado por una dirección', () => {
    expect(motivoParaRechazar({ ...buena, display_name: '   ' })).toContain('nombre');
  });

  it('NEGATIVA: sin a quién, tampoco', () => {
    expect(motivoParaRechazar({ ...buena, scope_key: '' })).toContain('quién');
  });
});
