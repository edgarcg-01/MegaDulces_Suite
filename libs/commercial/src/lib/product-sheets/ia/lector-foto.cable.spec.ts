/**
 * `[NP.7.L.11d]` La frontera entre el cable nuevo y el normalizador. Lo que se prueba acá es que la
 * traducción no pierde ni inventa: la evidencia llega a su campo, la tabla nutrimental vuelve a sus
 * nombres con unidad, y un campo sin cita se descarta en vez de colarse sin respaldo.
 *
 * ⛔ Cada caso pasa por `normalizarLectura`, no por el adaptador solo: lo que importa no es la forma
 * intermedia sino la `LecturaFotoV1` que se guarda, que es lo que no cambió al cambiar el cable.
 */
import { adaptarCableALecturaV1 } from './lector-foto.cable';
import { normalizarLectura } from './lector-foto.normalizar';
import { LECTURA_FOTO_VERSION, NOMBRES_CAMPOS } from './lectura-foto.contract';

const VALORES_VACIOS = {
  marca: '', denominacion: '', nombre_comercial: '', variante: '', edicion: '', fabricante: '',
  contenido_neto: { cantidad: 0, unidad: 'g' }, piezas: 0, contenido_por_pieza: { cantidad: 0, unidad: 'g' },
  sellos_nom051: [], leyendas_nom051: [], alergenos: [], puede_contener: [], alergenos_otros: [],
  ingredientes: '', codigo_barras_visible: '', pais_origen: '', conservacion: '',
  empaque_tipo: '', empaque_material: '', empaque_colores: [],
};

const cable = (extra: Record<string, unknown> = {}, valores: Record<string, unknown> = {}) => ({
  version: LECTURA_FOTO_VERSION,
  persona_visible: false,
  rostro_visible: false,
  legible: 'si',
  motivo_no_legible: '',
  nivel_fisico: 'pieza',
  texto_literal: ['CHOCOLATITO'],
  valores: { ...VALORES_VACIOS, ...valores },
  nutricion_base: { cantidad: 100, unidad: 'g' },
  nutricion: [],
  evidencias: [{ campo: 'nivel_fisico', cita: 'pieza suelta', confianza: 'alta' }],
  ...extra,
});

const leer = (c: unknown) => normalizarLectura(adaptarCableALecturaV1(c));

describe('[NP.7.L.11d] el cable nuevo llega a LecturaFotoV1 sin perder ni inventar', () => {
  it('un campo con valor Y cita llega con su evidencia y su confianza', () => {
    const r = leer(cable(
      { evidencias: [{ campo: 'marca', cita: 'CHOCOLATITO', confianza: 'alta' }] },
      { marca: 'Chocolatito' },
    ));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.lectura.campos.marca).toEqual({ valor: 'Chocolatito', evidencia: 'CHOCOLATITO', confianza: 'alta' });
  });

  it('⭐ un campo con valor pero SIN cita se descarta: sin evidencia no se le cree (regla 11)', () => {
    const r = leer(cable({ evidencias: [] }, { marca: 'Chocolatito' }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.lectura.campos.marca).toBeNull();
  });

  it('el relleno de «campo ausente» sigue siendo null, campo por campo', () => {
    const r = leer(cable());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    for (const k of NOMBRES_CAMPOS) expect(r.lectura.campos[k], k).toBeNull();
  });

  it('una cita repetida se queda con la PRIMERA: repetir no agrega evidencia', () => {
    const r = leer(cable(
      {
        evidencias: [
          { campo: 'marca', cita: 'la primera', confianza: 'alta' },
          { campo: 'marca', cita: 'la segunda', confianza: 'baja' },
        ],
      },
      { marca: 'Chocolatito' },
    ));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.lectura.campos.marca?.evidencia).toBe('la primera');
  });

  it('⭐ la tabla nutrimental vuelve a sus nombres con unidad, y convierte g ↔ mg cuando el nombre la fija', () => {
    const r = leer(cable({
      evidencias: [{ campo: 'nutricion', cita: 'Información nutrimental', confianza: 'alta' }],
      nutricion: [
        { nutriente: 'kcal', cantidad: 520, unidad: 'kcal' },
        { nutriente: 'proteinas', cantidad: 6.2, unidad: 'g' },
        { nutriente: 'sodio', cantidad: 0.12, unidad: 'g' },      // el papel lo imprime en g → sodio_mg
        { nutriente: 'grasas_trans', cantidad: 300, unidad: 'mg' }, // ya viene en mg
      ],
    }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.lectura.campos.nutricion?.valor).toEqual({
      base: { cantidad: 100, unidad: 'g' },
      kcal: 520, proteinas_g: 6.2, grasas_totales_g: null, grasas_saturadas_g: null, grasas_trans_mg: 300,
      carbohidratos_g: null, azucares_g: null, azucares_anadidos_g: null, fibra_g: null, sodio_mg: 120,
    });
  });

  it('⭐ un «0 g» impreso es un dato, no una ausencia', () => {
    const r = leer(cable({
      evidencias: [{ campo: 'nutricion', cita: 'Grasas trans 0 g', confianza: 'alta' }],
      nutricion: [{ nutriente: 'grasas_trans', cantidad: 0, unidad: 'g' }],
    }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.lectura.campos.nutricion?.valor.grasas_trans_mg).toBe(0);
  });

  it('un renglón con una unidad que ese nutriente no admite se descarta: no se adivina ni se pone 0', () => {
    const r = leer(cable({
      evidencias: [{ campo: 'nutricion', cita: 'Energía 2180 kJ', confianza: 'alta' }],
      nutricion: [
        { nutriente: 'sodio', cantidad: 2180, unidad: 'kcal' }, // kcal no convierte a mg
        { nutriente: 'kcal', cantidad: 520, unidad: 'kcal' },
      ],
    }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.lectura.campos.nutricion?.valor.sodio_mg).toBeNull();
    expect(r.lectura.campos.nutricion?.valor.kcal).toBe(520);
  });

  it('el empaque se rearma de sus tres partes planas', () => {
    const r = leer(cable(
      { evidencias: [{ campo: 'empaque', cita: 'bolsa metalizada', confianza: 'media' }] },
      { empaque_tipo: 'bolsa', empaque_material: 'metalizado', empaque_colores: ['rojo', 'Rojo', 'dorado'] },
    ));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.lectura.campos.empaque?.valor).toEqual({ tipo: 'bolsa', material: 'metalizado', colores: ['rojo', 'dorado'] });
  });

  it('⭐ el nivel físico se cita como cualquier otro campo, y sin su cita no se le cree', () => {
    const conCita = leer(cable());
    expect(conCita.ok).toBe(true);
    if (!conCita.ok) return;
    expect(conCita.lectura.nivel_fisico).toEqual({ valor: 'pieza', evidencia: 'pieza suelta', confianza: 'alta' });

    const sinCita = leer(cable({ evidencias: [] }));
    expect(sinCita.ok).toBe(true);
    if (!sinCita.ok) return;
    expect(sinCita.lectura.nivel_fisico.valor).toBe('pieza');
    expect(sinCita.lectura.nivel_fisico.confianza).toBe('baja');
  });

  it('⛔ rostro_visible que no es booleano invalida la lectura: el adaptador no lo supone false', () => {
    const r = leer(cable({ rostro_visible: 'no' }));
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toContain('rostro_visible');
  });

  it('prueba negativa del adaptador: lo que NO trae `valores` pasa de largo y lo juzga el normalizador', () => {
    // Sin `valores` no es el cable nuevo: el adaptador no lo toca y el normalizador lo rechaza por lo suyo.
    expect(adaptarCableALecturaV1({ hola: 1 })).toEqual({ hola: 1 });
    expect(adaptarCableALecturaV1(null)).toBeNull();
    const r = leer({ hola: 1 });
    expect(r.ok).toBe(false);
  });
});
