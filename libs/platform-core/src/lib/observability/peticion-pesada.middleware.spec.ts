import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import {
  anotarPeticionPesada,
  rutaSinDatos,
  umbralesDelEntorno,
  type UmbralesDePeticionPesada,
} from './peticion-pesada.middleware';

/**
 * `[OPS.CD.7]` El instrumento que dice QUÉ petición se come la memoria.
 *
 * ⛔ Las dos pruebas que importan son negativas, y por razones distintas: una petición liviana NO debe anotarse
 * (si no, el log se llena y el instrumento deja de servir), y la petición que entra con el proceso ya en peligro SÍ
 * debe anotarse ANTES de atenderse — porque la que mata al proceso nunca termina, y si sólo midiéramos al final
 * esa única petición sería invisible. Si alguien quita esa señal, el tercer caso cae.
 */
const MB = 1024 * 1024;
const UMBRALES: UmbralesDePeticionPesada = { creceMb: 64, respuestaMb: 8, peligroMb: 1000 };

function espia() {
  const dichos: string[] = [];
  const logger = { warn: (m: string) => dichos.push(m) } as unknown as Logger;
  return { dichos, logger };
}

/** Un par petición/respuesta de Express, con el RSS que va a leer el instrumento. */
function correr(opts: {
  url: string;
  rssAntes: number;   // MB
  rssDespues: number; // MB
  respuestaMb?: number;
  metodo?: string;
}) {
  const { dichos, logger } = espia();
  let alTerminar: (() => void) | undefined;
  let siguienteLlamado = false;
  let leidas = 0;
  const rss = () => (leidas++ === 0 ? opts.rssAntes : opts.rssDespues) * MB;

  const mw = anotarPeticionPesada({ logger, umbrales: UMBRALES, rss });
  mw(
    { method: opts.metodo ?? 'GET', originalUrl: opts.url },
    {
      statusCode: 200,
      getHeader: () => String((opts.respuestaMb ?? 0) * MB),
      on: (_e: 'finish', f: () => void) => (alTerminar = f),
    },
    () => (siguienteLlamado = true),
  );
  alTerminar?.();
  return { dichos, siguienteLlamado };
}

describe('[OPS.CD.7] anotar la petición que se come la memoria', () => {
  it('⛔ negativa: una petición liviana NO se anota (si no, el log se vuelve inútil)', () => {
    const { dichos, siguienteLlamado } = correr({ url: '/api/health', rssAntes: 400, rssDespues: 402 });
    expect(dichos, 'nada que anotar').toEqual([]);
    expect(siguienteLlamado, 'y la petición sigue su curso').toBe(true);
  });

  it('una petición que hace crecer la memoria por encima del umbral se anota con su ruta', () => {
    const { dichos } = correr({ url: '/api/commercial/inventory/existencia/export', rssAntes: 400, rssDespues: 900 });
    expect(dichos).toHaveLength(1);
    expect(dichos[0]).toContain('/api/commercial/inventory/existencia/export');
    expect(dichos[0]).toContain('creció 500 MB');
  });

  it('⛔ negativa: con el proceso YA en peligro se anota AL ENTRAR — es la única señal que sobrevive al OOM', () => {
    // Esta petición nunca termina (el proceso muere): sólo se dispara la señal de entrada.
    const { dichos, logger } = espia();
    const rss = () => 1200 * MB;
    const mw = anotarPeticionPesada({ logger, umbrales: UMBRALES, rss });
    mw(
      { method: 'GET', originalUrl: '/api/trece/estado' },
      { statusCode: 200, getHeader: () => null, on: () => undefined },
      () => undefined,
    );
    expect(dichos, 'tiene que haber quedado el rastro antes de morir').toHaveLength(1);
    expect(dichos[0]).toContain('ENTRA en zona de peligro');
    expect(dichos[0]).toContain('/api/trece/estado');
  });

  it('una respuesta enorme se anota aunque la memoria no haya crecido', () => {
    const { dichos } = correr({ url: '/api/reports/dump', rssAntes: 400, rssDespues: 405, respuestaMb: 40 });
    expect(dichos).toHaveLength(1);
    expect(dichos[0]).toContain('respuesta 40.0 MB');
  });

  it('⛔ lo que viaja en la consulta NO llega al log: ahí van datos del negocio', () => {
    const { dichos } = correr({ url: '/api/finance/pagos?rfc=XAXX010101000&monto=12345', rssAntes: 400, rssDespues: 900 });
    expect(dichos[0]).toContain('/api/finance/pagos');
    expect(dichos[0]).not.toContain('XAXX010101000');
    expect(dichos[0]).not.toContain('12345');
    expect(rutaSinDatos({ originalUrl: '/a/b?c=d' })).toBe('/a/b');
  });

  it('los umbrales se pueden mover por entorno sin volver a desplegar', () => {
    expect(umbralesDelEntorno({} as NodeJS.ProcessEnv)).toEqual({ creceMb: 64, respuestaMb: 8, peligroMb: 1000 });
    expect(umbralesDelEntorno({ PETICION_PESADA_CRECE_MB: '10' } as never).creceMb).toBe(10);
    expect(umbralesDelEntorno({ PETICION_PESADA_CRECE_MB: 'ni' } as never).creceMb, 'basura = el de siempre').toBe(64);
  });
});
