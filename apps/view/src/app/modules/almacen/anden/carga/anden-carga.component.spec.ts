import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Observable, Subject, of, throwError } from 'rxjs';
import type {
  AbrirCargaRequest, CargaAbierta, CerrarCargaRequest, CierreDeCarga, DiferenciaDeCarga, EmbarquePorRecibir, LecturaEnCarga, LeerEnCargaRequest, ResultadoDeCarga,
} from '@megadulces/contracts';
import { AuthService } from '../../../../core/services/auth.service';
import { HapticService } from '../../../../core/services/haptic.service';
import { ReceivingLoadService } from '../../receiving-load.service';
import { hoyMexico } from '../dia-mx';
import { AndenCargaComponent, DestinoDeCarga } from './anden-carga.component';
import { CargaEnCursoService } from './carga-en-curso.service';

const emb = (i: number, x: Partial<EmbarquePorRecibir> = {}): EmbarquePorRecibir => ({
  ref: `08/UD41/00${i}/000${i}`, shipment: `000${i}`, day: hoyMexico(), counting: false, ...x,
});
const de = (i: number) => ({ session_id: `v${i}`, folio: `VE-${i}`, shipment: `000${i}` });
const FALTA: DiferenciaDeCarga = {
  sku: 'S1', name: 'Paleta', kind: 'faltante', unit: 'PAQ', expected: 110, counted: 22, pack: { unit: 'CJA', factor: 22 }, factor_mismatch: false, shipments: ['0001', '0002'],
};
const SOBRA: DiferenciaDeCarga = { sku: 'S2', name: 'Chicle', kind: 'sobrante', unit: 'PAQ', expected: 0, counted: 1, pack: null, factor_mismatch: true, shipments: [] };
const resultado = (x: Partial<ResultadoDeCarga> = {}): ResultadoDeCarga => ({
  revision: 'r1', matched: 35, differences: [FALTA, SOBRA], crossed: [], arrived: [de(1), de(2)], not_arrived: [de(3)], ...x,
});
const cierre = (x: Partial<CierreDeCarga> = {}): CierreDeCarga => ({
  closed: [de(1), de(2)], failed: [], not_arrived: [de(3)], to_report: [SOBRA], claimed: 1, not_stocked: [], ...x,
});
const NOMBRES: Record<string, [string, string, number]> = { '1': ['Paleta', 'CJA', 22], '2': ['Chicle', 'PAQ', 1] };

describe('[PQ.190] recibir una carga de traspaso', () => {
  let fx: ComponentFixture<AndenCargaComponent>;
  let abiertas: AbrirCargaRequest[];
  let leidas: LeerEnCargaRequest[];
  let embarques: EmbarquePorRecibir[];
  let rechazo: unknown;
  let alAbrir: () => Observable<CargaAbierta>;
  let alTerminar: () => Observable<ResultadoDeCarga>;
  let alCerrar: () => Observable<CierreDeCarga>;
  let pasos: string[];
  let svc: CargaEnCursoService;

  const el = (): HTMLElement => fx.nativeElement;
  const texto = (): string => (el().textContent ?? '').replace(/\s+/g, ' ');
  const boton = (t: string): HTMLButtonElement | undefined =>
    [...el().querySelectorAll('button')].find((b) => (b.textContent ?? '').replace(/\s+/g, ' ').includes(t));
  const pintar = async (): Promise<void> => {
    await new Promise((r) => setTimeout(r));
    fx.detectChanges();
  };
  /** El lector: escribe el código en el campo y manda Enter. */
  const escanear = async (codigo: string): Promise<void> => {
    const campo = el().querySelector<HTMLInputElement>('.sf-in')!;
    campo.value = codigo;
    campo.dispatchEvent(new Event('input'));
    campo.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter' }));
    await pintar();
  };
  const tocar = async (t: string): Promise<void> => {
    const b = boton(t);
    if (!b) throw new Error(`no hay botón «${t}» en: ${texto()}`);
    b.click();
    await pintar();
  };

  const montar = async (destino: Partial<DestinoDeCarga> = {}): Promise<void> => {
    const deshechas: string[] = [];
    TestBed.configureTestingModule({
      imports: [AndenCargaComponent],
      providers: [
        { provide: AuthService, useValue: { user: signal({ sub: 'ana' }) } },
        { provide: HapticService, useValue: { impact: () => undefined, notification: () => undefined } },
        {
          provide: ReceivingLoadService,
          useValue: {
            embarques: () => of({ warehouse_code: '07', warehouse_name: 'Morelia Madero', origin: '08', origin_name: 'Morelia Abastos', shipments: embarques }),
            abrir: (d: AbrirCargaRequest) => { abiertas.push(d); return alAbrir(); },
            contado: () => of({ products: svc.productos(), last: svc.ultima()?.lectura ?? null, revealed: svc.revelada() }),
            deshacer: (d: { client_uuid: string }) => {
              deshechas.push(d.client_uuid);
              return of({ ...lectura(leidas.find((l) => l.client_uuid === d.client_uuid)!) });
            },
            leer: (d: LeerEnCargaRequest) => {
              if (rechazo && d.line_qty == null) return throwError(() => rechazo);
              leidas.push(d);
              return of(lectura(d));
            },
            recontar: () => of({ products: [], last: null, revealed: svc.revelada() }),
            terminar: () => { pasos.push('terminar'); return alTerminar(); },
            cerrar: (d: CerrarCargaRequest) => { pasos.push(`cerrar ${d.revision}`); return alCerrar(); },
          },
        },
      ],
    });
    svc = TestBed.inject(CargaEnCursoService);
    fx = TestBed.createComponent(AndenCargaComponent);
    fx.componentRef.setInput('destino', { warehouse: '07', origin: '08', origin_name: 'Morelia Abastos', ...destino });
    fx.detectChanges();
    await pintar();
  };
  const lectura = (d: LeerEnCargaRequest): LecturaEnCarga => {
    const [name, unit, factor] = NOMBRES[d.barcode] ?? ['Cacahuate', 'KG', 1];
    const qty = d.line_qty ?? d.qty ?? 1;
    return {
      client_uuid: d.client_uuid, barcode: d.barcode, sku: `S${d.barcode}`, name, qty, unit, line_qty: qty * factor,
      line_unit: unit === 'KG' ? 'KG' : 'PAQ', by_hand: d.line_qty != null, repeated: false,
    };
  };

  beforeEach(() => {
    localStorage.clear();
    abiertas = [];
    leidas = [];
    embarques = [emb(1), emb(2), emb(3)];
    rechazo = null;
    pasos = [];
    alTerminar = () => of(resultado());
    alCerrar = () => of(cierre());
    alAbrir = () => of({
      session_ids: ['a', 'b'], warehouse_code: '07', warehouse_name: 'Morelia Madero', origin: '08', origin_name: 'Morelia Abastos',
      products: [], last: null, revealed: false,
    });
  });
  afterEach(() => svc.salir());

  describe('cuáles vienen en el camión (DT29)', () => {
    it('dos toques seguidos abren la carga una sola vez', async () => {
      alAbrir = () => new Subject<CargaAbierta>();
      await montar();
      const b = boton('Contar 3 embarques')!;
      b.click();
      b.click();
      expect(abiertas).toHaveLength(1);
    });

    it('vienen todos marcados, con folio y día; se desmarca el que no llegó y sólo se abren los demás', async () => {
      await montar();
      const casillas = [...el().querySelectorAll<HTMLInputElement>('input[type=checkbox]')];
      expect(casillas.map((c) => c.checked)).toEqual([true, true, true]);
      expect(texto()).toContain('Embarque 0001');
      expect(texto()).toContain('salió hoy');
      casillas[1].click();
      await pintar();
      await tocar('Contar 2 embarques');
      expect(abiertas).toEqual([{ warehouse: '07', origin: '08', shipments: [embarques[0].ref, embarques[2].ref] }]);
      expect(texto()).toContain('recibe Morelia Madero');
    });

    it('si alguien ya cuenta, vienen marcados sólo los suyos; desde «Incompletos» se entra directo', async () => {
      embarques = [emb(1, { counting: true }), emb(2)];
      await montar();
      expect(boton('Contar 1 embarque')).toBeTruthy();
      expect(texto()).toContain('ya se está contando');
      TestBed.resetTestingModule();
      await montar({ seguir: true });
      expect(abiertas).toEqual([{ warehouse: '07', origin: '08', shipments: [embarques[0].ref] }]);
      expect(el().querySelector('.sf-in')).toBeTruthy();
    });

    it('desde «Incompletos», si nadie lleva nada contado, se pregunta y no se abre solo', async () => {
      await montar({ seguir: true });
      expect(abiertas).toEqual([]);
      expect(texto()).toContain('¿Cuáles vienen en el camión?');
    });

    it('sin ninguno marcado no se puede abrir', async () => {
      await montar();
      await tocar('Desmarcar todos');
      expect(boton('Marca los que vienen')!.disabled).toBe(true);
    });

    it('uno ya no estaba por recibir: se dice, la lista se vuelve a leer y no se pierde la pantalla', async () => {
      await montar();
      alAbrir = () => throwError(() => ({ status: 409, error: { error: 'embarque_no_pendiente' } }));
      embarques = [emb(1), emb(3)];
      await tocar('Contar 3 embarques');
      expect(texto()).toContain('El embarque 0002 ya no está por recibir.');
      expect(boton('Contar 2 embarques')).toBeTruthy();
    });

    it('cuando uno ya no está, lo que se había desmarcado sigue desmarcado', async () => {
      embarques = [emb(1), emb(2), emb(3), emb(4)];
      await montar();
      el().querySelectorAll<HTMLInputElement>('input[type=checkbox]')[3].click();
      await pintar();
      alAbrir = () => throwError(() => ({ status: 409, error: { error: 'embarque_no_pendiente' } }));
      embarques = [emb(3), emb(4)];
      await tocar('Contar 3 embarques');
      expect(texto()).toContain('Los embarques 0001 y 0002 ya no están por recibir.');
      expect(boton('Contar 1 embarque')).toBeTruthy();
    });

    it('el regreso dice a dónde lleva', async () => {
      await montar();
      expect(boton('← Sucursales')).toBeTruthy();
      fx.componentRef.setInput('regreso', 'Morelia Madero');
      fx.detectChanges();
      expect(boton('← Morelia Madero')).toBeTruthy();
      await tocar('Contar 3 embarques');
      expect(boton('← Morelia Madero')).toBeTruthy();
    });
  });

  describe('contar', () => {
    const contando = async (): Promise<void> => { await montar(); await tocar('Contar 3 embarques'); };

    it('cada lectura dice qué es y cuánto suma, y deja el campo libre', async () => {
      await contando();
      await escanear('1');
      expect(texto()).toContain('+1 caja');
      expect(texto()).toContain('= 22 paquetes');
      expect(el().querySelector<HTMLInputElement>('.sf-in')!.value).toBe('');
      await escanear('2');
      expect(leidas.map((l) => [l.barcode, l.qty])).toEqual([['1', 1], ['2', 1]]);
      // Lo último leído, arriba.
      expect([...el().querySelectorAll('.ac-prod-nm')].map((x) => x.textContent)).toEqual(['Chicle', 'Paleta']);
    });

    it('el teclado del teléfono no sale solo en cada lectura', async () => {
      await contando();
      const campo = el().querySelector('.sf-in')!;
      expect(campo.getAttribute('inputmode')).toBe('none');
      await tocar('Escribir código');
      expect(campo.getAttribute('inputmode')).toBe('text');
    });

    it('varias iguales: +10 +10 son 20, y queda una sola lectura de 20', async () => {
      await contando();
      await escanear('1');
      await tocar('Varias iguales');
      await tocar('+10');
      await tocar('+10');
      await tocar('Guardar 20 cajas');
      expect(leidas.at(-1)).toMatchObject({ barcode: '1', qty: 20 });
      expect(texto()).toContain('+20 cajas');
      expect(texto()).not.toContain('21');
    });

    it('leer otra caja con «varias iguales» abierto guarda primero lo que ya se había puesto', async () => {
      await contando();
      await escanear('1');
      await tocar('Varias iguales');
      await tocar('+5');
      await escanear('2');
      expect(leidas.map((l) => [l.barcode, l.qty])).toEqual([['1', 1], ['1', 5], ['2', 1]]);
    });

    it('un código que cae en el número de iguales no se toma como cantidad', async () => {
      await contando();
      await escanear('1');
      await tocar('Varias iguales');
      await tocar('Escribir número');
      const n = el().querySelector<HTMLInputElement>('.ac-cuantas .ac-in')!;
      // Como lo manda el lector: tecla por tecla. Las cuatro primeras solas sí parecen una cantidad.
      const teclear = async (t: string): Promise<void> => {
        n.value = '';
        for (const c of t) {
          n.value += c;
          n.dispatchEvent(new Event('input'));
          fx.detectChanges();
        }
        await pintar();
      };
      const enter = async (): Promise<void> => { n.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); await pintar(); };
      await teclear('7501234567890');
      expect(boton('Escribe cuántas son')!.disabled).toBe(true);
      await enter();
      expect(leidas).toHaveLength(1);
      expect(n.value).toBe('1');
      expect(texto()).toContain('Escribe una cantidad, hasta 9,999.');
      expect(boton('Guardar 1 caja')).toBeTruthy();
      await teclear('48');
      expect(boton('Guardar 48 cajas')!.disabled).toBe(false);
      await enter();
      expect(leidas.at(-1)).toMatchObject({ qty: 48 });
    });

    it('un código a medias en el número y luego otra caja: no se guarda ninguna cantidad inventada', async () => {
      await contando();
      await escanear('1');
      await tocar('Varias iguales');
      await tocar('Escribir número');
      const n = el().querySelector<HTMLInputElement>('.ac-cuantas .ac-in')!;
      for (const v of ['7', '75', '750', '7501', '75012']) {
        n.value = v;
        n.dispatchEvent(new Event('input'));
        fx.detectChanges();
      }
      await escanear('2');
      expect(leidas.map((l) => [l.barcode, l.qty])).toEqual([['1', 1], ['2', 1]]);
    });

    it('dos cajas iguales seguidas cambian lo que se ve: dice cuántas van', async () => {
      await contando();
      await escanear('1');
      expect(texto()).toContain('Van 1 caja');
      await escanear('1');
      expect(texto()).toContain('Van 2 cajas');
    });

    it('con cajas ya contadas no pide «la primera»', async () => {
      await contando();
      expect(texto()).toContain('Escanea la primera caja.');
      svc.productos.set([{ sku: 'A', name: 'Otra', by_unit: [{ unit: 'CJA', qty: 1 }], line_qty: 1, line_unit: 'CJA', last_at: 't' }]);
      await pintar();
      expect(texto()).toContain('Escanea la siguiente caja.');
    });

    it('tocar un producto con el dedo no deja sordo al lector; con el teclado el foco se queda en el renglón', async () => {
      await contando();
      await escanear('1');
      const campo = el().querySelector<HTMLInputElement>('.sf-in')!;
      const renglon = el().querySelector<HTMLButtonElement>('.ac-prod')!;
      document.body.append(el());
      // El foco que pidió la lectura ya llegó: lo que se mide es sólo el toque.
      await pintar();
      await pintar();
      renglon.focus();
      renglon.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
      await pintar();
      await pintar();
      expect(document.activeElement).toBe(campo);
      renglon.focus();
      renglon.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
      await pintar();
      await pintar();
      renglon.focus();
      renglon.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
      await pintar();
      await pintar();
      expect(document.activeElement).toBe(renglon);
      // Y aun ahí, la primera tecla del lector trae el foco al campo. El espacio no: oprime el botón.
      document.dispatchEvent(new KeyboardEvent('keydown', { key: ' ' }));
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true }));
      expect(document.activeElement).toBe(renglon);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: '7' }));
      expect(document.activeElement).toBe(campo);
      // Tocar un botón devuelve el foco un instante después: si el lector ya va a media caja, no se le borra lo escrito.
      campo.value = '750';
      campo.setSelectionRange(3, 3);
      await tocar('Varias iguales');
      await pintar();
      expect([campo.value, campo.selectionStart, campo.selectionEnd]).toEqual(['750', 3, 3]);
      campo.value = '';
    });

    it('lo que no suma se dice en grande y no como si hubiera sumado; con la siguiente lectura queda en «Por resolver»', async () => {
      await contando();
      await escanear('1');
      rechazo = { status: 404, error: { error: 'codigo_desconocido' } };
      await escanear('999');
      expect(texto()).toContain('No se sumó');
      expect(texto()).toContain('Lee otra etiqueta o escribe C y la clave del producto.');
      expect(texto()).not.toContain('+1 caja');
      expect(texto()).not.toContain('Por resolver');
      rechazo = null;
      await escanear('2');
      expect(texto()).toContain('Por resolver 1');
      expect(texto()).toContain('+1 paquete');
      await tocar('Quitar');
      expect(texto()).not.toContain('999');
    });

    it('la etiqueta no dice cuánto trae: se escribe en la unidad que pidió el servidor', async () => {
      await contando();
      rechazo = { status: 409, error: { error: 'contar_a_mano', name: 'Cacahuate', unidad_del_renglon: 'KG' } };
      await escanear('5');
      expect(texto()).toContain('Falta la cantidad');
      const campo = el().querySelector<HTMLInputElement>('.ac-mano .ac-in')!;
      campo.value = '7501234567890';
      await tocar('Guardar');
      expect(leidas).toEqual([]);
      campo.value = '12,5';
      await tocar('Guardar');
      expect(leidas[0]).toMatchObject({ barcode: '5', line_qty: 12.5, line_unit: 'KG' });
      expect(texto()).toContain('+12.5 kg');
      expect(boton('Varias iguales')).toBeUndefined();
    });

    it('deshacer quita la lectura entera y lo dice', async () => {
      await contando();
      await escanear('1');
      await tocar('Deshacer');
      expect(texto()).toContain('Se quitó 1 caja');
      expect(texto()).toContain('0 productos');
    });

    it('contar de cero pide confirmarlo y dice qué pasa', async () => {
      await contando();
      await escanear('1');
      el().querySelector<HTMLButtonElement>('.ac-prod')!.click();
      await pintar();
      expect(texto()).toContain('vuelve a cero');
      await tocar('Contar de cero');
      expect(texto()).toContain('0 productos');
    });

    it('la carga se cerró en otro equipo: ya no se lee, y se dice', async () => {
      await contando();
      rechazo = { status: 409, error: { error: 'carga_cerrada' } };
      await escanear('1');
      expect(texto()).toContain('Esta carga ya se cerró');
      expect(el().querySelector('.sf-in')).toBeNull();
      // La caja que no entró se queda a la vista.
      expect(texto()).toContain('Por resolver 1');
    });
  });

  describe('terminar, ver las diferencias y cerrar (R3)', () => {
    const contada = async (): Promise<void> => { await montar(); await tocar('Contar 3 embarques'); await escanear('1'); };
    const diferencias = async (): Promise<void> => { await contada(); await tocar('Terminé de contar'); await tocar('Ver diferencias'); };
    const ALGUIEN_CONTO = 'Alguien contó algo después';

    it('sin nada contado no se ofrece terminar', async () => {
      await montar();
      await tocar('Contar 3 embarques');
      expect(boton('Terminé de contar')).toBeUndefined();
      await escanear('1');
      expect(boton('Terminé de contar')).toBeTruthy();
    });

    it('⭐ la primera vez se confirma antes de destapar lo embarcado; «Seguir contando» no destapa nada', async () => {
      await contada();
      await tocar('Terminé de contar');
      expect(texto()).toContain('¿Ya contaste todo lo que bajó?');
      expect(pasos).toEqual([]);
      await tocar('Seguir contando');
      expect(texto()).not.toContain('¿Ya contaste todo');
      await tocar('Terminé de contar');
      await tocar('Ver diferencias');
      expect(pasos).toEqual(['terminar']);
      expect(texto()).toContain('2 diferencias');
    });

    it('escanear otra caja con la pregunta abierta la cierra y cuenta', async () => {
      await contada();
      await tocar('Terminé de contar');
      await escanear('2');
      expect(leidas).toHaveLength(2);
      expect(texto()).not.toContain('¿Ya contaste todo');
      expect(pasos).toEqual([]);
    });

    it('si ya se habían visto, terminar otra vez no pregunta', async () => {
      await diferencias();
      await tocar('← Seguir contando');
      await tocar('Terminé de contar');
      expect(pasos).toEqual(['terminar', 'terminar']);
      expect(texto()).toContain('2 diferencias');
    });

    it('⭐ con una lectura por resolver no se puede, y dice qué hacer', async () => {
      await contada();
      rechazo = { status: 404, error: { error: 'codigo_desconocido' } };
      await escanear('999');
      expect(boton('Terminé de contar')!.disabled).toBe(true);
      expect(texto()).toContain('Para terminar, resuelve o quita la lectura que no se sumó.');
      await escanear('998');
      expect(texto()).toContain('las 2 lecturas que no se sumaron');
      await tocar('Quitar');
      await tocar('Quitar');
      expect(boton('Terminé de contar')!.disabled).toBe(false);
    });

    it('sin conexión no se puede, y lo dice; la pregunta abierta no deja pasar', async () => {
      await contada();
      await tocar('Terminé de contar');
      svc.sinRed.set(true);
      await pintar();
      expect(texto()).toContain('Para terminar hace falta conexión.');
      expect(boton('Ver diferencias')).toBeUndefined();
      expect(boton('Terminé de contar')!.disabled).toBe(true);
    });

    it('mientras se dice cuántas iguales son, sólo hay un botón principal', async () => {
      await contada();
      await tocar('Varias iguales');
      expect(boton('Terminé de contar')).toBeUndefined();
    });

    it('si no se pudieron buscar se dice por qué y se reintenta ahí mismo', async () => {
      await contada();
      alTerminar = () => throwError(() => ({ status: 0 }));
      await tocar('Terminé de contar');
      await tocar('Ver diferencias');
      expect(texto()).toContain('Sin conexión. Reintenta al volver la señal.');
      alTerminar = () => of(resultado());
      await tocar('Ver diferencias');
      expect(texto()).toContain('2 diferencias');
    });

    it('⭐ las diferencias: qué falta, qué sobra, en cajas, de qué embarque y qué no llegó', async () => {
      await diferencias();
      const t = texto();
      for (const x of [
        'De Morelia Abastos · 35 productos cuadran', 'Faltan 1', '4 cajas', 'Contaste 1 caja, venían 5 cajas', 'S1 · Embarques 0001 y 0002',
        'Sobran 1', '1 paquete', 'No venía en ningún embarque', 'El embarque y el catálogo no coinciden en cuánto trae.',
        'No llegó 1', 'Embarque 0003', 'Sigue pendiente',
      ]) expect(t).toContain(x);
    });

    it('sin diferencias lo dice; si faltó un embarque no dice que todo cuadra', async () => {
      alTerminar = () => of(resultado({ differences: [], not_arrived: [] }));
      await diferencias();
      expect(texto()).toContain('Todo cuadra');
      alTerminar = () => of(resultado({ differences: [] }));
      await tocar('← Seguir contando');
      await tocar('Terminé de contar');
      expect(texto()).toContain('Lo que llegó cuadra');
      expect(texto()).not.toContain('Todo cuadra');
    });

    it('⭐ el producto que cuadra en total y no por embarque se enseña antes de cerrar', async () => {
      alTerminar = () => of(resultado({
        differences: [], not_arrived: [],
        crossed: [{ sku: 'S1', name: 'Paleta', unit: 'PZA', shipments: [{ shipment: '0001', expected: 20, counted: 27 }, { shipment: '0002', expected: 16, counted: 9 }] }],
      }));
      await diferencias();
      for (const x of ['1 diferencia', '34 productos cuadran', 'No cuadran por embarque 1', 'Embarque 0001: 7 piezas de más', 'Embarque 0002: faltan 7 piezas']) expect(texto()).toContain(x);
      await tocar('Cerrar recepción');
      expect(texto()).toContain('Lo que falta se reclama a Morelia Abastos.');
    });

    it('contar de cero regresa a contar y dice cuál; lo que no se contó no se puede poner en cero', async () => {
      alTerminar = () => of(resultado({ differences: [FALTA, { ...FALTA, sku: 'S9', name: 'Gomita', counted: 0 }] }));
      await diferencias();
      expect([...el().querySelectorAll('button')].filter((b) => b.textContent!.includes('Contar de cero'))).toHaveLength(1);
      await tocar('Contar de cero');
      expect(texto()).toContain('Cuenta de nuevo · Paleta');
      await escanear('1');
      expect(texto()).not.toContain('Cuenta de nuevo');
    });

    it('⭐ la caja que apareció se escanea desde las diferencias: cuenta y regresa a contar', async () => {
      await diferencias();
      await escanear('2');
      expect(leidas).toHaveLength(2);
      expect(texto()).toContain('+1 paquete');
      expect(boton('Cerrar recepción')).toBeUndefined();
    });

    it('⭐ cerrar se confirma con lo que va a pasar, y cierra con la revisión que se vio', async () => {
      await diferencias();
      await tocar('Cerrar recepción');
      expect(pasos).toEqual(['terminar']);
      expect(texto()).toContain('Se reciben 2 embarques y entran a la existencia. Lo que falta se reclama a Morelia Abastos. No se puede deshacer.');
      await tocar('Revisar');
      expect(texto()).not.toContain('No se puede deshacer');
      await tocar('Cerrar recepción');
      await tocar('Sí, cerrar');
      expect(pasos).toEqual(['terminar', 'cerrar r1']);
      for (const x of [
        '2 embarques recibidos', 'De Morelia Abastos', '1 no llegó', 'Embarque 0003', '1 faltante reclamado a Morelia Abastos',
        '1 por reportar a Morelia Abastos', '1 paquete de más', 'Inventario › Por fechar',
      ]) expect(texto()).toContain(x);
      expect(texto()).not.toContain('sin entrar a la existencia');
    });

    it('si nada falta, no dice que se va a reclamar', async () => {
      alTerminar = () => of(resultado({ differences: [SOBRA] }));
      await diferencias();
      await tocar('Cerrar recepción');
      expect(texto()).not.toContain('se reclama');
      expect(texto()).toContain('No se puede deshacer.');
    });

    it('mientras se cierra no se escanea, no se regresa y no se cierra dos veces', async () => {
      await diferencias();
      alCerrar = () => new Subject<CierreDeCarga>();
      await tocar('Cerrar recepción');
      await tocar('Sí, cerrar');
      expect(el().querySelector('.sf-in')).toBeNull();
      expect([boton('Cerrando…')!.disabled, boton('← Seguir contando')!.disabled, boton('Contar de cero')!.disabled]).toEqual([true, true, true]);
    });

    it('no llegó ningún embarque: no hay qué cerrar', async () => {
      alTerminar = () => of(resultado({ arrived: [], differences: [SOBRA] }));
      await diferencias();
      expect(texto()).toContain('No llegó ningún embarque: no hay nada que cerrar.');
      expect(boton('Cerrar recepción')).toBeUndefined();
    });

    it('⭐ alguien contó después: no cierra, y pide ver las diferencias otra vez antes de volver a ofrecerlo', async () => {
      await diferencias();
      alCerrar = () => throwError(() => ({ status: 409, error: { error: 'conteo_cambio', message: 'x' } }));
      await tocar('Cerrar recepción');
      await tocar('Sí, cerrar');
      expect(texto()).toContain(ALGUIEN_CONTO);
      expect(boton('cerrar')).toBeUndefined();
      alTerminar = () => of(resultado({ revision: 'r2', differences: [SOBRA] }));
      await tocar('Actualizar diferencias');
      expect(texto()).toContain('1 diferencia');
      expect(texto()).not.toContain(ALGUIEN_CONTO);
      alCerrar = () => of(cierre());
      await tocar('Cerrar recepción'); // son otras diferencias: se vuelve a confirmar
      await tocar('Sí, cerrar');
      expect(pasos.at(-1)).toBe('cerrar r2');
    });

    it('se cortó la conexión al cerrar: se dice que reintentar no repite', async () => {
      await diferencias();
      alCerrar = () => throwError(() => ({ status: 0 }));
      await tocar('Cerrar recepción');
      await tocar('Sí, cerrar');
      expect(texto()).toContain('Reintenta: lo que ya cerró no se repite.');
      alCerrar = () => of(cierre());
      await tocar('Sí, cerrar');
      expect(texto()).toContain('2 embarques recibidos');
    });

    it('⭐ uno no cerró: dice cuál, por qué, y reintenta; lo que no entró a la existencia también se dice', async () => {
      await diferencias();
      alCerrar = () => of(cierre({ closed: [de(1)], failed: [{ ...de(2), reason: 'Falta autorizar un lote' }], not_stocked: [{ sku: 'S2', name: 'Chicle' }, { sku: 'S3', name: null }] }));
      await tocar('Cerrar recepción');
      await tocar('Sí, cerrar');
      for (const x of ['1 embarque recibido', '1 embarque no cerró', 'Embarque 0002', 'Falta autorizar un lote', '2 sin entrar a la existencia', 'S2 no está en el catálogo', 'S3No está en el catálogo']) expect(texto()).toContain(x);
      expect(boton('Siguiente carga')).toBeUndefined();
      alCerrar = () => of(cierre());
      await tocar('Reintentar');
      expect(pasos).toEqual(['terminar', 'cerrar r1', 'cerrar r1']);
      expect(texto()).toContain('2 embarques recibidos');
      let volvio = 0;
      fx.componentInstance.volver.subscribe(() => volvio++);
      await tocar('Siguiente carga');
      expect([volvio, svc.carga()]).toEqual([1, null]);
    });

    it('no cerró ninguno: no dice que recibió, y se puede seguir contando', async () => {
      await diferencias();
      alCerrar = () => of(cierre({ closed: [], failed: [{ ...de(1), reason: 'Faltan fechas' }], claimed: 0 }));
      await tocar('Cerrar recepción');
      await tocar('Sí, cerrar');
      expect(texto()).toContain('No se recibió ningún embarque');
      expect(texto()).not.toContain('por reportar');
      expect(texto()).not.toContain('Por fechar');
      await tocar('Seguir contando');
      expect(el().querySelector('.sf-in')).toBeTruthy();
      expect(boton('Terminé de contar')).toBeTruthy();
    });

    it('si al recargar ya estaba cerrada, lo dice y no se queda «cargando lo contado»', async () => {
      await contada();
      svc.leido.set(false);
      svc.cerrada.set(true);
      await pintar();
      expect(texto()).toContain('Esta carga ya se cerró');
      expect(texto()).not.toContain('Cargando lo contado');
    });

    it('al reintentar, la carga ya era otra: se vuelve a abrir en vez de insistir', async () => {
      await diferencias();
      alCerrar = () => of(cierre({ closed: [de(1)], failed: [{ ...de(2), reason: 'x' }] }));
      await tocar('Cerrar recepción');
      await tocar('Sí, cerrar');
      alCerrar = () => throwError(() => ({ status: 409, error: { error: 'conteo_cambio' } }));
      await tocar('Reintentar');
      expect(texto()).toContain('La carga cambió. Ábrela otra vez para recibir lo que falta.');
      expect(boton('Reintentar')).toBeUndefined();
      expect(boton('Volver')).toBeTruthy();
    });
  });
});
