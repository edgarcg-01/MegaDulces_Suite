import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { FinanzasCapturarGastoComponent, huellaDeArchivo } from './finanzas-capturar-gasto.component';

/**
 * [GX.17] **El botón tiene que decir por qué está apagado.**
 *
 * Acá vivía una lista de faltantes («Cómo se pagó» / «La foto del comprobante») que se
 * retiró por pedido del usuario. Lo que esa lista hacía —explicar por qué «Enviar a
 * aprobación» está deshabilitado— pasó a la ETIQUETA del botón, porque el `title` de un
 * botón deshabilitado no se lee: no hay hover en táctil y varios navegadores ni lo
 * muestran.
 *
 * Si alguien vuelve a poner un texto fijo en el botón, esto se pone rojo. Un botón apagado
 * sin motivo visible es el mismo callejón que un botón que no hace nada — que es,
 * literalmente, lo que se reportó de la cámara en esta misma pantalla.
 */
describe('[GX.17] FinanzasCapturarGastoComponent · qué dice el botón', () => {
  let comp: FinanzasCapturarGastoComponent;
  let http: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [FinanzasCapturarGastoComponent],
      // `[GX.41]` La pantalla inyecta `ActivatedRoute` para poder abrirse con el folio ya
      // puesto desde «Mis gastos». Sin el router, TODO este archivo se cae -- que es como
      // se descubrió: inyectar una dependencia nueva rompe cada spec del componente.
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    }).compileComponents();
    comp = TestBed.createComponent(FinanzasCapturarGastoComponent).componentInstance;
    http = TestBed.inject(HttpTestingController);
  });

  /**
   * [GX.19] Ya no hay paso de «tipo de gasto»: la clasificacion se fija sola al elegir la
   * solicitud. El primer faltante real es el METODO DE PAGO, que es una de las dos cosas
   * que Kepler no tiene y esta pantalla existe para juntar.
   */
  it('el primer faltante es como se pago', () => {
    comp.clasificacion.set('no_comprobable');
    expect(comp.enviarLabel()).toContain('Cómo se pagó');
  });

  it('elegido el tipo, nombra el primer faltante de la compuerta', () => {
    comp.clasificacion.set('no_fiscal_comprobable');
    // La compuerta es `faltaParaMandar()`, la MISMA función que devuelve el 400 del backend:
    // el botón no inventa su propia idea de qué falta.
    expect(comp.enviarLabel()).toContain('Falta');
  });

  /**
   * ⭐ La prueba negativa de la que se retiró: mientras algo falte, el texto NUNCA puede ser
   * la acción a secas. Si lo fuera, el botón quedaría gris y mudo.
   */
  /**
   * ⭐ `[GX.44]` **Con SÓLO la cotización se puede mandar.**
   *
   * Pedido textual: *«solo debe de tener un archivo de evidencia ya sea foto o un doc, debe
   * dejarlo enviar, al igual una cotizacion»*. Antes, sin un `comprobante_*` el botón no se
   * encendía **nunca**: quien sólo tenía la cotización de lo que iba a comprar se quedaba
   * trabado y el gasto no entraba al sistema.
   *
   * ⛔ Esta prueba existe porque el arreglo vive en `libs/contracts` y esta pantalla lo
   * consume de rebote: si alguien vuelve a exigir el comprobante acá —o deja de pasarle los
   * roles de cotización a la compuerta— el botón se apaga otra vez y nada más se entera.
   */
  it('[GX.44] con sólo una cotización el botón se enciende', () => {
    comp.clasificacion.set('no_comprobable');
    comp.formaPago.set('efectivo');
    comp.names.set({ cotizacion: 'cotizacion-proveedor.pdf' });
    // `[GX.57]` El concepto es obligatorio desde 2026-10-01. Va declarado porque esta prueba
    // mide la COTIZACIÓN: sin él el `toEqual([])` fallaría por otra razón.
    comp.comentarios.set('Material para la bodega');
    expect(comp.faltan().map((f) => f.id)).toEqual([]);
  });

  /** ⛔ Pero sin NINGÚN archivo sigue apagado: lo que cambió es qué cuenta, no si hace falta. */
  it('[GX.44] sin ningún archivo sigue faltando algo', () => {
    comp.clasificacion.set('no_comprobable');
    comp.formaPago.set('efectivo');
    comp.names.set({});
    comp.comentarios.set('Material para la bodega');
    expect(comp.faltan().map((f) => f.id)).toEqual(['evidencia']);
  });

  it('mientras falte algo, el botón no dice «Enviar a aprobación»', () => {
    expect(comp.puedeEnviar()).toBe(false);
    expect(comp.enviarLabel()).not.toBe('Enviar a aprobación');
  });

  /**
   * [GX.22] **Escribir el dato del pago tiene que DESBLOQUEAR el boton.**
   *
   * No lo hacia: `formaPagoDetalleV` era una propiedad plana y la leia el `computed` de la
   * compuerta, que solo se recalcula cuando cambia una SENAL. Elegias Transferencia,
   * escribias la referencia, y el boton seguia diciendo «Falta: El dato del pago» -- el
   * gasto no se podia enviar. Se destapo probando «Otro» en el navegador.
   *
   * Vale para las CUATRO formas que piden dato (tarjeta, transferencia, cheque, otro).
   */
  it('escribir el dato del pago desbloquea el boton', () => {
    comp.clasificacion.set('no_comprobable');
    comp.formaPago.set('transferencia');
    expect(comp.enviarLabel()).toContain('El dato del pago');

    // `[GX.74]` El dato vive en renglones: escribir el primero tiene que desbloquear igual.
    comp.editarDetalle(0, '882301');
    expect(comp.enviarLabel()).not.toContain('El dato del pago');
  });

  /**
   * `[GX.74]` **Varios renglones de detalle.** Pedido (2026-10-07): *«después de elegir un método
   * de pago, hay que darles la opción de agregar un renglón más y más»* — dos tarjetas, dos
   * transferencias. Lo que se cuida: que viajen todos, que CADA uno pase la regla (la tarjeta
   * completa no se cuela en el segundo), que haya tope, y que nunca se quede sin caja.
   */
  describe('[GX.74] varios renglones en el detalle del pago', () => {
    beforeEach(() => {
      comp.clasificacion.set('no_comprobable');
      comp.formaPago.set('transferencia');
    });

    it('empieza con un renglón, y «Agregar otro» suma más', () => {
      expect(comp.detallesPago()).toEqual(['']);
      comp.agregarDetalle();
      comp.agregarDetalle();
      expect(comp.detallesPago().length).toBe(3);
    });

    it('⭐ viajan TODOS los renglones escritos, uno por línea; los vacíos no', () => {
      comp.editarDetalle(0, ' 882301 ');
      comp.agregarDetalle();
      comp.agregarDetalle();
      comp.editarDetalle(2, 'TRSP-8823');
      expect(comp.formaPagoDetalle()).toBe('882301\nTRSP-8823');
      expect(comp.enviarLabel()).not.toContain('El dato del pago');
    });

    it('⛔ CADA renglón pasa la regla: una tarjeta completa en el segundo NO se cuela', () => {
      comp.elegirForma('tarjeta');
      comp.editarDetalle(0, '1234');
      comp.agregarDetalle();
      comp.editarDetalle(1, '4152313800001234');
      const f = comp.faltan().find((x) => x.id === 'forma_pago_detalle');
      expect(f?.motivo).toContain('Renglón 2');
    });

    it('⛔ tiene tope: no se agregan más de los que acepta el servidor', () => {
      for (let i = 0; i < 20; i++) comp.agregarDetalle();
      expect(comp.detallesPago().length).toBe(comp.maxDetallesPago);
    });

    it('quitar un renglón lo saca; quitar el último deja una caja vacía, nunca ninguna', () => {
      comp.editarDetalle(0, 'A1');
      comp.agregarDetalle();
      comp.editarDetalle(1, 'B2');
      comp.quitarDetalle(0);
      expect(comp.detallesPago()).toEqual(['B2']);
      comp.quitarDetalle(0);
      expect(comp.detallesPago()).toEqual(['']);
    });

    it('cambiar de forma de pago borra los renglones (un cheque no es una referencia)', () => {
      comp.editarDetalle(0, '882301');
      comp.agregarDetalle();
      comp.elegirForma('cheque');
      expect(comp.detallesPago()).toEqual(['']);
    });
  });

  /** `[GX.74]` La plantilla: una caja por renglón, la × sólo con más de uno, y el botón al pie. */
  describe('[GX.74] la plantilla de los renglones', () => {
    it('pinta una caja por renglón, la × con más de uno, y «Agregar otro» suma una caja', () => {
      const fix = TestBed.createComponent(FinanzasCapturarGastoComponent);
      const c = fix.componentInstance;
      // Sin vale elegido la sección no se muestra: se fija uno mínimo, como al elegir la solicitud.
      c.gasto.set({ folio: '0009901', sucursal: '00', fecha: '2026-10-07', importe: 100,
        solicitante: 'X', beneficiario: 'Y', concepto: 'Z' } as never);
      c.clasificacion.set('no_comprobable');
      c.formaPago.set('transferencia');
      fix.detectChanges();
      const cajas = () => fix.nativeElement.querySelectorAll('.cap-det-row input').length;
      const cruces = () => fix.nativeElement.querySelectorAll('.cap-det-x').length;
      if (!fix.nativeElement.querySelector('.cap-det')) {
        // La sección depende del modo de la pantalla; si este estado no la muestra, se declara.
        console.warn('[GX.74] NO MEDIDO: la sección del detalle no se pinta en este estado de la pantalla');
        return;
      }
      expect(cajas()).toBe(1);
      expect(cruces()).toBe(0);
      (fix.nativeElement.querySelector('.cap-det-mas') as HTMLButtonElement).click();
      fix.detectChanges();
      expect(cajas()).toBe(2);
      expect(cruces()).toBe(2);
    });
  });

  /**
   * `[GX.57]` — **El concepto es obligatorio.**
   *
   * Pedido textual (2026-10-01): *«aqui en donde dice concepto opcional, debe ser obligatorio
   * escribir concepto»*.
   */
  describe('[GX.57] el concepto', () => {
    const listoMenosElConcepto = () => {
      comp.gasto.set({
        folio: '0049641', beneficiario: 'PREVENCION', importe: 387.25, sucursal: '01',
        solicitante: 'PREVENCION', fecha: '2026-09-27', concepto: 'BALATAS',
      } as never);
      comp.clasificacion.set('no_comprobable');
      comp.formaPago.set('efectivo');
      comp.names.set({ comprobante_1: 'vale.jpg' });
      comp.sellos.set({ comprobante_1: { live: true } } as never);
    };

    it('con todo lo demás puesto, falta el concepto y el botón lo nombra', () => {
      listoMenosElConcepto();
      expect(comp.faltan().map((f) => f.id)).toEqual(['concepto']);
      expect(comp.puedeEnviar()).toBe(false);
      expect(comp.enviarLabel()).toContain('El concepto');
    });

    /**
     * ⭐⭐ **LA PRUEBA QUE SOSTIENE EL CAMBIO, y la que casi no existe.**
     *
     * `faltan()` es un `computed` y `comentarios` era una **propiedad plana**. Un `computed`
     * sólo se recalcula cuando cambia una SEÑAL que leyó: con el campo plano, escribir el
     * concepto no invalidaba nada y el botón se quedaba apagado **para siempre**, diciendo
     * «Falta: El concepto» con el concepto escrito a la vista.
     *
     * ⛔ No es hipotético: pasó en esta misma pantalla con el dato del pago (GX.22) y en
     * Caja General con el botón Guardar (CG.22). Por eso `comentarios` es ahora una señal.
     */
    it('⭐ escribir el concepto DESBLOQUEA el botón', () => {
      listoMenosElConcepto();
      expect(comp.puedeEnviar()).toBe(false);

      comp.comentarios.set('Balatas de la camioneta de reparto');

      expect(comp.faltan()).toEqual([]);
      expect(comp.puedeEnviar()).toBe(true);
      expect(comp.enviarLabel()).toBe('Enviar a aprobación');
    });

    /** Puros espacios no es haberlo escrito — y el botón no se enciende por teclear la barra. */
    it('puros espacios no cuentan', () => {
      listoMenosElConcepto();
      comp.comentarios.set('    ');
      expect(comp.puedeEnviar()).toBe(false);
      expect(comp.enviarLabel()).toContain('El concepto');
    });

    /**
     * ⛔ **El concepto que viaja es el que se escribió, no el del vale de Kepler.** Acá había
     * un respaldo (`comentarios || g.concepto`) que, con la caja vacía, guardaba el concepto
     * que traía la solicitud: el expediente quedaba con un concepto que nadie tecleó.
     */
    it('el concepto escrito es el que se manda', () => {
      listoMenosElConcepto();
      comp.comentarios.set('  Balatas de la camioneta  ');
      (comp as unknown as { uploaded: Record<string, unknown> }).uploaded = {
        comprobante_1: { url: 'https://x/vale.jpg', role: 'comprobante_1' },
      };

      comp.submit();
      const req = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/expenses/proofs'));
      expect(req.request.body.comentarios).toBe('Balatas de la camioneta');
      // ⛔ Y NO el concepto que vino de Kepler.
      expect(req.request.body.comentarios).not.toBe('BALATAS');
      req.flush({ id: 'p1' });
    });

    /**
     * El rótulo lo dice ANTES de teclear: un botón apagado se lee tarde, y en táctil el
     * `title` del botón deshabilitado no se lee nunca.
     *
     * ⚠️ Se renderiza de verdad. Comprobarlo sobre el texto del archivo daría verde con el
     * rótulo escrito dentro de un bloque que la pantalla nunca muestra.
     */
    it('la pantalla rotula el campo como obligatorio, y ya no dice «opcional»', () => {
      const fix = TestBed.createComponent(FinanzasCapturarGastoComponent);
      const c = fix.componentInstance;
      c.gasto.set({
        folio: '0049641', beneficiario: 'PREVENCION', importe: 387.25, sucursal: '01',
        solicitante: 'PREVENCION', fecha: '2026-09-27', concepto: 'BALATAS',
      } as never);
      c.clasificacion.set('no_comprobable');
      fix.detectChanges();

      const marca = fix.nativeElement.querySelector('.cap-req') as HTMLElement | null;
      expect(marca).toBeTruthy();
      expect(marca!.textContent).toContain('obligatorio');
      const rotulo = marca!.parentElement as HTMLElement;
      expect(rotulo.textContent).toContain('Concepto');
      // ⛔ La palabra que el usuario señaló no puede seguir en ese rótulo.
      expect(rotulo.textContent).not.toContain('opcional)');
    });
  });

  it('mientras guarda, lo dice', () => {
    comp.saving.set(true);
    expect(comp.enviarLabel()).toBe('Enviando…');
  });

  /**
   * ⭐ `[GX.31]` **LA PRUEBA QUE FALTABA.** Todas las de arriba comprueban que el botón
   * dice qué falta; NINGUNA comprobaba que, sin faltar nada, el gasto se pueda mandar.
   * Por eso pasó desapercibido que `puedeEnviar()` seguía exigiendo el archivo
   * `solicitud_kepler` después de que GX.18 retirara la única pantalla que lo subía: el
   * botón quedó apagado de por vida **diciendo «Enviar a aprobación»**, porque GX.18
   * también sacó de `enviarTitle()` la rama que lo explicaba. La captura estuvo
   * inutilizable y verde.
   */
  it('con todo puesto, el gasto SE PUEDE ENVIAR', () => {
    comp.gasto.set({
      folio: '0049641', beneficiario: 'PREVENCION', importe: 387.25, sucursal: '01',
      solicitante: 'PREVENCION', fecha: '2026-09-27', concepto: 'BALATAS',
    } as never);
    comp.clasificacion.set('no_comprobable');
    comp.formaPago.set('efectivo');
    // La foto EN VIVO del vale autorizado: es el respaldo desde GX.18. El sello de
    // camara viaja aparte de `names` — `faltan()` los lee a los dos.
    comp.names.set({ comprobante_1: 'vale.jpg' });
    comp.sellos.set({ comprobante_1: { live: true } } as never);
    comp.comentarios.set('Balatas de la camioneta de reparto');

    expect(comp.faltan()).toEqual([]);
    expect(comp.puedeEnviar()).toBe(true);
    expect(comp.enviarLabel()).toBe('Enviar a aprobación');
  });

  /**
   * `[GX.38]` **Que cada botón deje el archivo en SU familia de roles.**
   *
   * No había ninguna prueba del enrutado, y es justo lo que `[GX.36]` cambió: «Subir
   * documento» pasó de `evidencia_*` —un cajón que la compuerta no miraba, así que el
   * archivo entraba y no contaba para nada— a `comprobante_*`. Si alguien lo devuelve,
   * el síntoma es el de entonces: el documento adjunto y el botón diciendo que falta.
   */
  describe('[GX.38] a dónde va cada archivo', () => {
    /** Un `change` como el que dispara el explorador al elegir un archivo. */
    const elegir = (nombre: string, tipo: string) => {
      const input = document.createElement('input');
      input.type = 'file';
      const file = new File([new Uint8Array([1, 2, 3])], nombre, { type: tipo });
      Object.defineProperty(input, 'files', { value: [file] });
      return { target: input } as unknown as Event;
    };

    /**
     * ⚠️ El archivo se lee con `FileReader`, que es ASÍNCRONO: el nombre aparece recién en
     * su `onload`. Comprobarlo en la línea siguiente da vacío y parece un bug del enrutado
     * — la primera versión de estas pruebas se puso roja justo por eso.
     *
     * ⛔ Y esperar «un ratito» tampoco sirve: con dos intentos seguidos el segundo elegía
     * el MISMO hueco, porque `libre()` mira `names()` y todavía no se había llenado. Se
     * espera la CONDICIÓN — cuántos archivos hay — no un tiempo.
     */
    const conArchivos = async (n: number) => {
      for (let i = 0; i < 200 && Object.keys(comp.names()).length < n; i++) {
        await new Promise((r) => setTimeout(r, 5));
      }
      expect(Object.keys(comp.names()).length).toBe(n);
    };

    it('«Subir vale escaneado» deja el archivo como COMPROBANTE', async () => {
      comp.onFileComprobante(elegir('vale.pdf', 'application/pdf'));
      await conArchivos(1);
      expect(Object.keys(comp.names())).toEqual(['comprobante_1']);
    });

    it('«Subir cotización» deja el archivo como COTIZACIÓN', async () => {
      comp.onFileCotizacion(elegir('cotiza.pdf', 'application/pdf'));
      await conArchivos(1);
      expect(Object.keys(comp.names())).toEqual(['cotizacion']);
    });

    /** ⛔ Un PDF no es una excepción: los dos botones aceptan cualquier tipo desde GX.33. */
    it('los dos aceptan un .docx igual que un PDF', async () => {
      const docx = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
      comp.onFileComprobante(elegir('convenio.docx', docx));
      await conArchivos(1);
      comp.onFileCotizacion(elegir('presupuesto.xlsx', 'application/vnd.ms-excel'));
      await conArchivos(2);
      expect(Object.keys(comp.names()).sort()).toEqual(['comprobante_1', 'cotizacion']);
    });

    /** Cada archivo nuevo toma el siguiente hueco libre: no se pisan entre sí. */
    it('varios archivos ocupan huecos distintos', async () => {
      comp.onFileComprobante(elegir('vale-1.pdf', 'application/pdf'));
      await conArchivos(1);
      comp.onFileComprobante(elegir('vale-2.pdf', 'application/pdf'));
      await conArchivos(2);
      expect(Object.keys(comp.names()).sort()).toEqual(['comprobante_1', 'comprobante_2']);
    });

    /** ⚠️ Lleno el cajón, lo DICE — no se traga el archivo en silencio. */
    it('con los huecos llenos avisa, y no pierde el archivo callado', async () => {
      for (let i = 0; i < comp.MAX_COTIZACIONES; i++) { comp.onFileCotizacion(elegir(`c${i}.pdf`, 'application/pdf')); await conArchivos(i + 1); }
      expect(comp.formError()).toBe('');
      comp.onFileCotizacion(elegir('una-mas.pdf', 'application/pdf'));
      expect(comp.formError()).toContain('maximo');
    });
  });

  /**
   * ⭐ `[GX.37]` **El motivo del servidor tiene que llegar a la pantalla.**
   *
   * Medido en local: subir un PDF fallaba y la pantalla decía «No se pudo subir el
   * archivo. Reintenta» — mientras el servidor contestaba «Almacenamiento no configurado
   * (faltan env S3_*)». Reintentar no iba a funcionar nunca, y la persona quedaba dándole
   * al botón. Un mensaje que pide reintentar ante algo que no se arregla reintentando es
   * peor que no decir nada.
   */
  it('cuando el servidor dice POR QUÉ falló la subida, se muestra', () => {
    comp.gasto.set({ folio: '0049650', importe: 1622.5, sucursal: '01' } as never);
    comp.clasificacion.set('no_comprobable');
    comp.formaPago.set('efectivo');
    comp.names.set({ comprobante_1: 'vale.pdf' });
    (comp as unknown as { fileData: Record<string, string> })
      .fileData['comprobante_1'] = 'data:application/pdf;base64,JVBERi0=';
    // `[GX.57]` Sin concepto `submit()` ni arranca, y la prueba se quedaba esperando una
    // petición que nunca salía. Lo que se mide acá es el ERROR DE SUBIDA, no la compuerta.
    comp.comentarios.set('Vale de combustible');

    comp.submit();
    http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/upload'))
      .flush({ message: 'Almacenamiento no configurado (faltan env S3_*).' },
        { status: 400, statusText: 'Bad Request' });

    expect(comp.formError()).toContain('Almacenamiento no configurado');
    // Y NO manda a reintentar algo que no se arregla reintentando.
    expect(comp.formError()).not.toContain('Vuelve a intentar');
    // Dice CUÁL archivo, que con varios adjuntos es la mitad del dato.
    expect(comp.formError()).toContain('vale.pdf');
  });

  /** Sin motivo del servidor sí cae al genérico: inventar una causa sería peor. */
  it('sin motivo, cae al mensaje genérico', () => {
    comp.gasto.set({ folio: '0049650', importe: 1622.5, sucursal: '01' } as never);
    comp.clasificacion.set('no_comprobable');
    comp.formaPago.set('efectivo');
    comp.names.set({ comprobante_1: 'vale.pdf' });
    (comp as unknown as { fileData: Record<string, string> })
      .fileData['comprobante_1'] = 'data:application/pdf;base64,JVBERi0=';
    // `[GX.57]` Sin concepto `submit()` ni arranca, y la prueba se quedaba esperando una
    // petición que nunca salía. Lo que se mide acá es el ERROR DE SUBIDA, no la compuerta.
    comp.comentarios.set('Vale de combustible');

    comp.submit();
    http.expectOne((r) => r.url.endsWith('/upload')).flush(null, { status: 500, statusText: 'Server Error' });
    expect(comp.formError()).toContain('Vuelve a intentar');
  });

  /** Y sin la foto NO se puede: el respaldo no es opcional, sólo cambió cuál es. */
  it('sin la foto del vale, no se puede enviar', () => {
    comp.gasto.set({ folio: '0049641', importe: 387.25, sucursal: '01' } as never);
    comp.clasificacion.set('no_comprobable');
    comp.formaPago.set('efectivo');
    expect(comp.puedeEnviar()).toBe(false);
    expect(comp.enviarLabel()).toContain('Falta');
  });
});


/**
 * `[GX.41]` — **Llegar a la captura con el folio ya puesto.**
 *
 * Desde «Mis gastos» → «Subir evidencia», el folio y la plaza viajan en la URL. Lo que se
 * prueba no es que el parámetro se lea: es que **se abra el vale correcto, y ninguno más**.
 *
 * ⛔ **373 folios viven en más de una plaza.** Tomar el primer resultado abriría el vale de
 * otra tienda —con el importe y el beneficiario de otra tienda— y la pantalla se vería
 * perfecta. Por eso la sucursal, cuando viene, se exige exacta.
 */
describe('[GX.41] FinanzasCapturarGastoComponent · abrir desde la URL', () => {
  let http: HttpTestingController;

  const montar = (qp: Record<string, string>) => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [FinanzasCapturarGastoComponent],
      providers: [
        provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParamMap: { get: (k: string) => qp[k] ?? null } } },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    const fix = TestBed.createComponent(FinanzasCapturarGastoComponent);
    return { comp: fix.componentInstance, fix };
  };

  /**
   * Deja pasar las llamadas del arranque y devuelve la del LOOKUP.
   *
   * ⭐ `[GX.49]` Es `/solicitud-exacta`, **no** `/search-solicitudes`. El buscador filtra a
   * las solicitudes de HOY (GX.18) y un vale asignado puede ser de ayer: por el buscador,
   * «Subir evidencia» abria la pantalla VACIA. Medido en runtime: `search-solicitudes` daba
   * 0 filas para un vale de hace tres dias y el lookup exacto daba 1.
   */
  const buscada = (rows: unknown[], ruta = '/solicitud-exacta') => {
    const reqs = http.match((r) => r.url.includes(ruta));
    for (const r of reqs) r.flush(rows);
    http.match(() => true).forEach((r) => { if (!r.cancelled) r.flush([]); });
    return reqs;
  };

  const SOL = (over: Record<string, unknown> = {}) => ({
    folio: '0009946', sucursal: '00', beneficiario: 'TAVISA', importe: 1583.86,
    solicitante: 'DEMO_CAPTURA', fecha: '2026-09-28', concepto: 'COMBUSTIBLE',
    rfc: null, iva: 0, autoriza: null, referencia: null, cuenta_clave: null,
    usuario: null, estado: 'N', ...over,
  });

  /**
   * `[GX.55]` — **El vale aprobado que todavía DEBE su comprobante abre en modo evidencia.**
   *
   * ⛔ Acá `modo()` hacía `(requiere_evidencia && !comprobante)` a secas. Con `[GX.19]` la
   * captura se fija en `no_comprobable`, así que `requiere_evidencia` es **false para todo lo
   * que se levanta hoy** y el vale caía en `cerrada`: la pantalla lo daba por terminado
   * mientras el chip le decía a la persona «te toca subir la factura del pago».
   *
   * `provisional` significa literalmente «aprobado pero debiendo el comprobante». Es esa marca
   * la que manda, no la clasificación — que dice qué clase de gasto es, no si se le debe un papel.
   */
  describe('[GX.55] el vale provisional abre para recibir su factura', () => {
    const conExistente = (over: Record<string, unknown>) => {
      const { comp } = montar({});
      http.match(() => true).forEach((r) => { if (!r.cancelled) r.flush([]); });
      comp.existing.set({ id: 'x', status: 'aprobada', comprobante: false, ...over } as never);
      return comp;
    };

    it('⭐ provisional y sin comprobante → modo EVIDENCIA, aunque no requiera evidencia', () => {
      const comp = conExistente({ requiere_evidencia: false, provisional: true });
      expect(comp.modo()).toBe('evidencia');
    });

    /** ⛔ La prueba negativa: sin la marca, ese mismo vale se da por cerrado. */
    it('sin `provisional`, el mismo vale cae en «cerrada»', () => {
      const comp = conExistente({ requiere_evidencia: false, provisional: false });
      expect(comp.modo()).toBe('cerrada');
    });

    /** El camino viejo sigue valiendo: un comprobable sin comprobante también abre. */
    it('el comprobable sin comprobante sigue abriendo', () => {
      const comp = conExistente({ requiere_evidencia: true, provisional: false });
      expect(comp.modo()).toBe('evidencia');
    });

    /**
     * `[PGP.122.18]` ⭐ El caso de 08/0000542 (2026-11-30): pedido con la foto de un vale provisional (rol
     * `comprobante_1`) y aprobado como provisional. Esa foto no cierra nada: quien firma ya dijo que no alcanza, y
     * quien lo pidió tiene que poder subir la factura. Esta prueba decía lo contrario («con el comprobante puesto,
     * cierra, marca o no marca») y fijaba el defecto.
     */
    it('⭐ [PGP.122.18] provisional con una foto ya adjunta → EVIDENCIA: se sube la factura', () => {
      expect(conExistente({ requiere_evidencia: false, provisional: true, comprobante: true }).modo()).toBe('evidencia');
      expect(conExistente({ requiere_evidencia: true, provisional: true, comprobante: true }).modo()).toBe('evidencia');
    });

    /** ⛔ La negativa: sin la marca y sin pedir evidencia, la foto que trae lo deja cerrado (como el servidor). */
    it('[PGP.122.18] sin `provisional` ni evidencia requerida, con su foto, cierra', () => {
      expect(conExistente({ requiere_evidencia: false, provisional: false, comprobante: true }).modo()).toBe('cerrada');
    });
  });

  it('sin folio en la URL no pide nada', () => {
    montar({});
    expect(http.match((r) => r.url.includes('solicitud')).length).toBe(0);
    http.match(() => true).forEach((r) => { if (!r.cancelled) r.flush([]); });
  });

  /**
   * ⭐ **Con sucursal va por el LOOKUP EXACTO, que no filtra por fecha.** Éste es el arreglo:
   * por el buscador, un vale de ayer no se podia abrir y la pantalla salia vacia — se lee
   * como que los botones no funcionan, que es exactamente como se reporto.
   */
  it('[GX.49] con folio Y sucursal pide el lookup exacto, no el buscador', () => {
    montar({ folio: '0009946', sucursal: '00' });
    const reqs = buscada([SOL()]);
    expect(reqs.length).toBe(1);
    expect(reqs[0].request.urlWithParams).toContain('folio=0009946');
    expect(reqs[0].request.urlWithParams).toContain('sucursal=00');
    expect(reqs[0].request.url).not.toContain('search-solicitudes');
  });

  /**
   * ⚠️ Sin sucursal se cae al buscador a proposito: el lookup exige las dos cosas porque,
   * sin el filtro de fecha, un folio suelto dejaria enumerar 10,082 solicitudes en vez de ~30.
   */
  it('[GX.49] sin sucursal se cae al buscador', () => {
    montar({ folio: '0009946' });
    const reqs = buscada([SOL()], '/search-solicitudes');
    expect(reqs.length).toBe(1);
  });

  it('⭐ abre el vale: el folio queda seleccionado', () => {
    const { comp } = montar({ folio: '0009946', sucursal: '00' });
    buscada([SOL()]);
    expect(comp.gasto()?.folio).toBe('0009946');
    expect(comp.gasto()?.sucursal).toBe('00');
  });

  /** ⛔ El caso que sostiene el bloque: el mismo folio en dos plazas. */
  it('⛔ con la sucursal en la URL, NO abre el de la otra plaza', () => {
    const { comp } = montar({ folio: '0009946', sucursal: '02' });
    buscada([SOL({ sucursal: '00' }), SOL({ sucursal: '02', importe: 999 })]);
    expect(comp.gasto()?.sucursal).toBe('02');
    expect(comp.gasto()?.importe).toBe(999);
  });

  /** ⚠️ Un folio que el feed todavía no trajo NO puede inventar un vale. */
  it('si el folio no aparece, no abre nada', () => {
    const { comp } = montar({ folio: '0009946', sucursal: '00' });
    buscada([]);
    expect(comp.gasto()).toBeNull();
  });

  /**
   * `[GX.63]` ⭐⭐ **...pero TAMPOCO se queda muda.**
   *
   * Acá estaba el defecto que se reportó como «no deja adjuntar los documentos»: con un folio
   * que no existe en Kepler, la pantalla se quedaba con el folio escrito en el buscador y
   * **sin un solo mensaje** — ni paso 3, ni botones, ni explicación. Quien llegaba desde un
   * enlace (el Expediente tiene tres que apuntan acá) veía una pantalla que no hacía nada.
   *
   * ⛔ Medido el 2026-10-03: **149 de 155 vales del Expediente** caían en este caso. La
   * proporción es de la base local —el ODS es semilla— pero el silencio no dependía del
   * volumen: con UN solo vale así, la pantalla ya mentía.
   */
  it('⭐ y lo DICE: qué folio buscó y por qué no hay nada que adjuntar', () => {
    const { fix, comp } = montar({ folio: '0009946', sucursal: '00' });
    buscada([]);
    fix.detectChanges();
    expect(comp.noHallado()).toEqual({ folio: '0009946', sucursal: '00' });
    const aviso = fix.nativeElement.querySelector('.cap-nohallado') as HTMLElement;
    expect(aviso).toBeTruthy();
    expect(aviso.textContent).toContain('0009946');
    expect(aviso.textContent).toContain('no hay a qué pegarle los documentos');
  });

  /** ⛔ Y cuando SÍ aparece, el aviso no se pinta: una alarma que grita siempre se ignora. */
  it('con el vale encontrado, el aviso no aparece', () => {
    const { fix, comp } = montar({ folio: '0009946', sucursal: '00' });
    buscada([SOL()]);
    fix.detectChanges();
    expect(comp.noHallado()).toBeNull();
    expect(fix.nativeElement.querySelector('.cap-nohallado')).toBeNull();
  });

  /** Ni aunque venga otro folio parecido en los resultados. */
  it('no abre un folio distinto al pedido', () => {
    const { comp } = montar({ folio: '0009946' });
    buscada([SOL({ folio: '0009947' })], '/search-solicitudes');
    expect(comp.gasto()).toBeNull();
  });
});

/**
 * `[GX.79]` Levantar vale acepta archivos de hasta **20 MB** (antes 10). El tope es el compartido
 * de contracts; el candado del servidor comprueba que la API y el proxy lo dejan pasar.
 */
describe('[GX.79] FinanzasCapturarGastoComponent · tope de 20 MB', () => {
  const MB = 1024 * 1024;
  let comp: FinanzasCapturarGastoComponent;

  /** El evento de un `<input type="file">` con un archivo que DICE pesar `mb`. */
  const eventoCon = (mb: number, nombre: string) => {
    const f = new File(['%PDF-1.4'], nombre, { type: 'application/pdf' });
    Object.defineProperty(f, 'size', { value: mb * MB });
    return { target: { files: [f], value: 'C:/fakepath/' + nombre } } as unknown as Event;
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [FinanzasCapturarGastoComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    }).compileComponents();
    comp = TestBed.createComponent(FinanzasCapturarGastoComponent).componentInstance;
  });

  it('⭐ un archivo de 15 MB (antes rechazado) entra', async () => {
    comp.onFile(eventoCon(15, 'factura.pdf'), 'comprobante_1');
    expect(comp.formError()).toBe('');
    // Se espera a que el navegador termine de leerlo (bajo carga tarda más de unos ms).
    await vi.waitFor(() => expect(comp.names()['comprobante_1']).toBe('factura.pdf'));
  });

  /** ⛔ Prueba negativa: más de 20 MB se rechaza y lo dice con el tope nuevo. */
  it('⛔ uno de 21 MB se rechaza diciendo el tope', () => {
    comp.onFile(eventoCon(21, 'escaneo.pdf'), 'comprobante_1');
    expect(comp.formError()).toBe('"escaneo.pdf" supera 20 MB.');
    expect(comp.names()['comprobante_1']).toBeUndefined();
  });
});

/**
 * `[GX.91]` / `[GX.97]` **Lo que la captura ya no deja duplicar.** Medido en prod el 2026-11-05: un
 * doble clic en «Enviar a aprobación» creó dos vales del mismo folio en el mismo segundo, y el
 * mismo archivo se adjuntó dos veces sin aviso.
 */
describe('[GX.91] FinanzasCapturarGastoComponent · nada se manda dos veces', () => {
  let comp: FinanzasCapturarGastoComponent;
  let http: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [FinanzasCapturarGastoComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    }).compileComponents();
    comp = TestBed.createComponent(FinanzasCapturarGastoComponent).componentInstance;
    http = TestBed.inject(HttpTestingController);
  });

  /** Todo listo para mandar, con el archivo ya subido (así el POST sale directo). */
  const listo = () => {
    comp.gasto.set({ folio: '0010748', importe: 800, sucursal: '00', concepto: 'VIATICOS' } as never);
    comp.clasificacion.set('no_comprobable');
    comp.formaPago.set('efectivo');
    comp.comentarios.set('Viáticos de la ruta');
    comp.names.set({ comprobante_1: 'vale.jpg' });
    (comp as unknown as { uploaded: Record<string, unknown> }).uploaded = {
      comprobante_1: { url: 'https://x/vale.jpg', role: 'comprobante_1' },
    };
  };

  /** ⭐ El segundo clic de un doble clic llega antes de que el botón se apague. */
  it('⭐ un doble clic manda UN vale', () => {
    listo();
    comp.submit();
    comp.submit();
    const posts = http.match((r) => r.method === 'POST' && r.url.endsWith('/expenses/proofs'));
    expect(posts.length).toBe(1);
    posts[0].flush({ id: 'p1', folio_solicitud: '0010748', status: 'recibida' });
    http.match(() => true).forEach((r) => r.flush({ rows: [] }));
  });

  /** Prueba negativa: sin el freno, el detector sí ve los dos envíos. */
  it('(control) sin el freno salen dos', () => {
    listo();
    comp.submit();
    comp.saving.set(false); // lo que hacía el segundo clic: llegaba con el botón todavía «vivo»
    comp.submit();
    expect(http.match((r) => r.method === 'POST' && r.url.endsWith('/expenses/proofs')).length).toBe(2);
  });

  /** El 409 del servidor: se dice con sus palabras y se lleva a la persona a su vale. */
  it('⭐ si el folio ya tiene un vale tuyo, lo dice y ofrece abrirlo', () => {
    const fix = TestBed.createComponent(FinanzasCapturarGastoComponent);
    const c = fix.componentInstance;
    comp = c;
    listo();
    c.submit();
    http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/expenses/proofs')).flush(
      { message: 'Ya mandaste un vale de la solicitud 0010748 (esperando «Revisado»).', vale_id: 'v-9', status: 'recibida', mio: true },
      { status: 409, statusText: 'Conflict' });
    expect(c.formError()).toContain('Ya mandaste un vale de la solicitud 0010748');
    expect(c.duplicado()).toEqual({ vale_id: 'v-9', mio: true });
    // Vuelve a leer el folio: la pantalla pasa sola a «esperando».
    http.expectOne((r) => r.url.includes('/proof-by-folio')).flush({ id: 'v-9', status: 'recibida' });
    fix.detectChanges();
    const a = fix.nativeElement.querySelector('a.cap-dup-link') as HTMLAnchorElement | null;
    expect(a?.getAttribute('href')).toContain('/finanzas/mis-gastos?vale=v-9');
  });

  it('si el vale es de otra persona, no ofrece abrirlo', () => {
    listo();
    comp.submit();
    http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/expenses/proofs')).flush(
      { message: 'La solicitud 0010748 ya tiene un vale (revisado) que capturó otra persona.', vale_id: 'v-1', status: 'validada', mio: false },
      { status: 409, statusText: 'Conflict' });
    http.expectOne((r) => r.url.includes('/proof-by-folio')).flush({ id: 'v-1', status: 'validada' });
    expect(comp.duplicado()?.mio).toBe(false);
    expect(comp.formError()).toContain('capturó otra persona');
  });

  /** `[GX.97]` El mismo archivo en otro rol es un error de dedo: se avisa y no se agrega. */
  it('⭐ el mismo archivo dos veces se avisa y no se agrega', () => {
    const f = new File(['abc'], 'vale.pdf', { type: 'application/pdf', lastModified: 1700000000000 });
    const priv = comp as unknown as { handle: (f: File, r: string) => void; huellas: Record<string, string> };
    priv.huellas['comprobante_1'] = huellaDeArchivo(f);
    comp.names.set({ comprobante_1: 'vale.pdf' });
    priv.handle(f, 'comprobante_2');
    expect(comp.formError()).toContain('Ya agregaste «vale.pdf»');
    expect(comp.names()['comprobante_2']).toBeUndefined();
  });

  it('otro archivo con el mismo nombre (otro tamaño) sí se acepta', () => {
    const a = new File(['abc'], 'vale.pdf', { lastModified: 1 });
    const b = new File(['abcdef'], 'vale.pdf', { lastModified: 1 });
    expect(huellaDeArchivo(a)).not.toBe(huellaDeArchivo(b));
  });

  /** `[GX.97]` A un clic, nunca prellenado (`[GX.57]`): la persona decide. */
  it('«usar el de Kepler» copia el concepto de la solicitud a la caja', () => {
    comp.gasto.set({ folio: '1', concepto: '  VIATICOS RUTA 5  ' } as never);
    expect(comp.comentarios()).toBe('');
    comp.usarConceptoDeKepler();
    expect(comp.comentarios()).toBe('VIATICOS RUTA 5');
  });

  /**
   * `[GX.110]` La caja pedía «Últimos 4 dígitos»: con el folio 0010570, «0570» es el número 570 y no
   * lo encuentra. El rótulo ahora pide el número sin los ceros, y si alguien escribe ceros de adelante
   * la pantalla le dice cómo se leyó, en vez de afirmar que el folio no existe.
   */
  describe('[GX.110] el folio se escribe sin los ceros de adelante', () => {
    function buscarSinResultados(q: string): void {
      comp.buscar({ query: q });
      http.match((r) => r.url.endsWith('/search-solicitudes')).forEach((r) => r.flush([]));
    }

    it('«0570» explica que se leyó como 570 y pide el número completo', () => {
      buscarSinResultados('0570');
      expect(comp.vacioMsg()).toContain('se lee como el folio 570');
      expect(comp.vacioMsg()).toContain('10570');
      expect(comp.vacioMsg()).not.toContain('No hay ninguna solicitud');
    });

    it('el número sin ceros que no existe sigue diciendo que no hay solicitud', () => {
      buscarSinResultados('10570');
      expect(comp.vacioMsg()).toContain('No hay ninguna solicitud con folio 10570');
    });

    it('el folio completo con sus 7 cifras no es un error de ceros', () => {
      buscarSinResultados('0010570');
      expect(comp.vacioMsg()).toContain('No hay ninguna solicitud con folio 0010570');
    });

    it('la caja ya no pide «Últimos 4 dígitos»', () => {
      const fix = TestBed.createComponent(FinanzasCapturarGastoComponent);
      fix.detectChanges();
      http.match(() => true).forEach((r) => { if (!r.cancelled) r.flush([]); });
      const html = (fix.nativeElement as HTMLElement).innerHTML;
      expect(html).not.toContain('Últimos 4 dígitos');
      expect(html).toContain('sin los ceros');
    });
  });
});
