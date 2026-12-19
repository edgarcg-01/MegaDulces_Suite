/**
 * `[MCP.71]` **Ensayo de abrir la caja de la ruta contra el Kepler vivo, desde `md`, con ROLLBACK.** Corre el escritor REAL.
 *
 *   node ops/prod/ensayo-ticket-preventa/empaquetar.js <salida.cjs> ensayo-apertura.ts
 *
 * Con la caja CERRADA (antes de abrir o después del corte). Entrada por stdin, una línea cada una:
 *   1. la URL de `kepler_push` del servidor de la sucursal (nunca en la línea de comandos)
 *   2. JSON: { "sucursal": "01", "caja": 4, "abre": "<clave>", "cajera": "<clave>", "turno": "01", "aviso": 0, "maximo": 0 }
 *
 * Sale con 0 si el renglón se armó y Kepler quedó igual, 1 si no se pudo, y 2 si los turnos cambiaron (no debe pasar nunca).
 */
import * as readline from 'node:readline';

import type { EntregaApertura } from '../../../libs/commercial/src/lib/presale-control/caja-ruta/kepler-apertura-caja-sink.adapter';
import { KeplerAperturaCajaEnsayo } from '../../../libs/commercial/src/lib/presale-control/caja-ruta/kepler-apertura-caja-sink.ensayo';

export async function ensayar(url: string, e: Omit<EntregaApertura, 'dia' | 'hora'>): Promise<number> {
  const w = new KeplerAperturaCajaEnsayo({ [`KEPLER_PUSH_URL_${e.sucursal}`]: url });
  try {
    const antes = await w.estado(e.sucursal, e.caja);
    if (!antes) { console.log('ROJO: Kepler no contestó.'); return 1; }
    const resultado = await w.abrir({ ...e, ...w.ahora });
    const despues = await w.estado(e.sucursal, e.caja);
    console.log(JSON.stringify({ antes: antes.ultimo, resultado, renglon: w.renglon, despues: despues?.ultimo }, null, 1));
    if (JSON.stringify(antes) !== JSON.stringify(despues)) {
      console.log('ALTO: los turnos cambiaron durante el ensayo. Revisa si alguien abrió la caja en Kepler.');
      return 2;
    }
    const verde = resultado.estado === 'abierta' && !!w.renglon;
    console.log(verde ? 'VERDE: el renglón se armó y no quedó nada escrito.' : 'ROJO: ver resultado.');
    return verde ? 0 : 1;
  } finally {
    await w.onModuleDestroy();
  }
}

async function main(): Promise<void> {
  const lineas: string[] = [];
  for await (const l of readline.createInterface({ input: process.stdin })) if (l.trim()) lineas.push(l.trim());
  if (lineas.length < 2) throw new Error('Faltan las dos líneas de entrada: la URL y el JSON de la apertura');
  process.exitCode = await ensayar(lineas[0], JSON.parse(lineas[1]) as Omit<EntregaApertura, 'dia' | 'hora'>);
}

if (require.main === module) main().catch((e) => { console.error('ERROR', (e as Error).message); process.exit(1); });
