import { leerEventos, motivoDelError, motivoDelCorte } from './agente-suite.service';

describe('[PAS.3.1] leerEventos', () => {
  it('lee pasos y la respuesta, y salta el latido', () => {
    const t = 'event: paso\ndata: {"texto":"consultando producción"}\n\n: ping\n\nevent: respuesta\ndata: {"ok":true,"respuesta":"4,181","motivo":null,"costo_usd":0.21,"vueltas":3,"ms":15000}\n\n';
    const r = leerEventos(t);
    expect(r.eventos).toEqual([
      { tipo: 'paso', texto: 'consultando producción' },
      { tipo: 'respuesta', datos: { ok: true, respuesta: '4,181', motivo: null, costo_usd: 0.21, vueltas: 3, ms: 15000 } },
    ]);
    expect(r.consumido).toBe(t.length);
  });

  it('⛔ NEGATIVA: un bloque a medias no se pierde ni se lee antes de tiempo', () => {
    const a = 'event: paso\ndata: {"texto":"uno"}\n\nevent: paso\ndata: {"tex';
    const r1 = leerEventos(a);
    expect(r1.eventos).toEqual([{ tipo: 'paso', texto: 'uno' }]);
    const resto = a.slice(r1.consumido) + 'to":"dos"}\n\n';
    expect(leerEventos(resto).eventos).toEqual([{ tipo: 'paso', texto: 'dos' }]);
  });

  it('el error trae su motivo', () => {
    expect(leerEventos('event: error\ndata: {"motivo":"cortada"}\n\n').eventos).toEqual([{ tipo: 'error', motivo: 'cortada' }]);
  });
});

describe('[PAS.3.1] el error se dice en palabras, nunca en JSON', () => {
  it('⛔ NEGATIVA: el cuerpo de texto con JSON no se pinta crudo', () => {
    const m = motivoDelError({ status: 503, error: '{"statusCode":503,"message":"El agente no está encendido en este servidor."}' });
    expect(m).toBe('El agente no está encendido en este servidor.');
    expect(m).not.toContain('{');
  });
  it('403 nombra la llave de esta pantalla, no otra', () => {
    expect(motivoDelError({ status: 403, error: '' })).toContain('Pregúntale a la Suite');
  });
  it('sin respuesta no culpa al servidor', () => {
    expect(motivoDelError({ status: 0 })).toContain('Revisa la conexión');
  });
  it('el corte por tiempo máximo pide acotar, no reintentar igual', () => {
    expect(motivoDelCorte('cortada (tiempo máximo o el cliente se fue)')).toContain('15 min');
    expect(motivoDelCorte('otra cosa')).toContain('Intenta de nuevo');
  });
});
