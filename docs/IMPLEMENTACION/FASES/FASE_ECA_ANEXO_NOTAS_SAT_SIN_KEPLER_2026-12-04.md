# Fase ECA · anexo NS — Las notas de crédito del SAT que Kepler no tiene

> Pedido de Francisco, 2026-12-04: *«en Administración y Finanzas › Finanzas › Deuda con proveedores, la revisión de
> las notas de crédito timbradas en el SAT que no tenemos visibilidad en Kepler — ya están manifestadas en ContPAQi»*.
> Anexo de la fase [ECA](FASE_ECA_ESTADO_CUENTA_ACREEDORES.md). El anexo CL de PGP lo dejó como
> **NO MEDIDO** («las notas de crédito del SAT (tipo E) contra las de Kepler», [§3.D](FASE_PGP_ANEXO_CUADRE_DE_LIBROS.md)).

```
OBJETIVO: que Finanzas vea, por proveedor, cada nota de crédito timbrada que Kepler no descontó, y deje
          dicho qué se hizo con ella (capturada en Kepler, reclamada al proveedor, no aplica).
MÉTRICA:  dinero en notas del SAT que Kepler no refleja — HOY (1-ene a 4-dic-2026): $1,408,037.68 en 250 grupos
          (neto por proveedor $888,564.48 en 28 proveedores) → META: cada grupo revisado (con marca) a 30 días de
          publicada la pestaña; lo que siga en facturas abiertas ($100,989.26 hoy), en cero.
CAPA TOPE: C3
ÁREA:      Finanzas
DUEÑO:     Francisco (pedido) · el PM ratifica
ESTADO:    🔨 (C0 ✅ medido; C1–C3 🧪 en código y probados, sin soltar)
```

## 1. Qué problema resuelve

El proveedor timbra una nota de crédito (CFDI de egreso, tipo `E`) que rebaja una factura. La contadora la registra en
ContPAQi, pero si nadie la captura en Kepler la factura queda debiendo el total y **se paga completa**. La Suite ya
tiene todo para verlo: el CFDI de la nota con su XML (`fiscal.cfdis`, del ADD de ContPAQi), la marca de ContPAQi
(`aso_contabilidad` o su UUID en `analytics.gl_poliza_lines`) y la deuda de Kepler (`kepler_ods.kdxe` / `kdxf`).

## 2. Qué NO incluye

- **No escribe en Kepler.** La nota la sigue capturando CxP en Kepler; la Suite sólo la señala y guarda la marca.
- **No cambia el importe de ningún pago** del Calendario. El aviso en el pago programado (como `[PGP.147]` «debe
  menos») quedó fuera de esta entrega por decisión de Francisco (D-NS1); queda como `[ECA.10.4]` ⬜.
- **No arregla el RFC de los acreedores** que no casan (`D0`): se declaran con su causa.

## 3. Lo medido (C0, prod sólo lectura, 2026-12-04)

**Universo:** notas de crédito recibidas, vigentes, timbradas del 1-ene al 4-dic-2026: **2,316 notas, $26,735,477.86**.
Receptor único `LOGL851014AQ5`. El 100 % trae XML y **2,271 (98 %) relacionan su factura** por SAT
(`CfdiRelacionados`, `TipoRelacion` 01 nota de crédito o 03 devolución; parser `relacionadosDeXml` de `[RE.62]`).

**Método.** Por la relación se arman **grupos** (componentes conexos nota ↔ factura: 1,929). Cada factura del grupo se
busca en Kepler (`kdxe` naturaleza `A`, tipos 10/20, del acreedor cuyo RFC es el emisor por `analytics.v_supplier_rfc`),
uno a uno por la mejor pareja mutua, en tres pasadas:

| Pasada | Regla | Control negativo | Real → control |
|---|---|---|---|
| importe | total del CFDI ±$1, o total − notas del grupo ±$1 (la factura capturada por el neto), −15…+75 días | importe de Kepler +$100 | 1,056 → 8 · 210 → 3 |
| folio | dígitos del folio del CFDI al final de la referencia `c16`, importe 0.6–1.05 del CFDI | folio + 1 | 782 → 84 (~11 % de ruido: se declara) |
| factor | proveedores que Kepler captura divididos entre un factor fijo, aprendido de lo casado por folio (≥ 5 pares): CD015 1.052 · CD024 1.099 · CC002 1.031 | factor × 1.01 | 27 → 1 |

Con la factura casada se compara **lo que el SAT rebajó** (las notas del grupo) contra **lo que Kepler rebajó**: las
notas y devoluciones aplicadas a esas facturas (`kdxf` cargos 55 y 40, sin cancelados `kdm1.c43 = 'C'`) más lo que
Kepler capturó por debajo del CFDI. Tolerancia: $1 o 0.1 % de las notas.

| Clase | Qué es | Grupos | Notas | Dinero de las notas | Falta en Kepler |
|---|---|---:|---:|---:|---:|
| A1 | Kepler aplicó la nota a su factura | 677 | 771 | $6,196,265.75 | — |
| A2 | Kepler capturó la factura por el neto | 262 | 283 | $2,132,661.85 | — |
| A3 | nota + neto | 136 | 149 | $1,447,431.36 | — |
| B | Kepler tiene una nota suelta del mismo importe (otra factura o sin aplicar) ⚠️ control 39 → 9 | 39 | 63 | $701,536.20 | — |
| N | la nota anula facturas que Kepler nunca registró: sin efecto | 38 | 45 | $3,514,191.69 | — |
| E | Kepler rebajó **más** que el SAT (notas internas sin CFDI) | 240 | 262 | $2,307,920.70 | — |
| **C1** | **NO en Kepler: la factura sigue debiendo la nota** | 30 | 36 | $139,407.72 | **$99,964.12** |
| **C2** | **NO en Kepler: la factura se pagó completa** | 207 | 263 | $1,960,909.83 | **$774,086.38** |
| **C3** | **NO en Kepler: parte abierta, parte pagada** | 1 | 2 | $4,784.79 | **$1,029.04** |
| **C4** | **NO en Kepler: la nota anula la factura y Kepler la pagó con dinero** | 12 | 12 | $545,562.08 | **$532,958.14** |
| D0 | el emisor no es acreedor en Kepler (RFC sin casar) | 93 | 133 | $1,698,188.29 | NO MEDIDO |
| D1 | la nota no relaciona factura | 21 | 21 | $342,916.56 | NO MEDIDO |
| D3 | no tenemos el CFDI de su factura (separada de D2 tras la revisión) | 0 | 0 | $0 | NO MEDIDO |
| D4 | su factura no tiene pareja en Kepler (todas o parte) | 173 | 276 | $5,743,701.04 | NO MEDIDO |

- **Lo que falta: $1,408,037.68 bruto.** Si a cada proveedor se le descuenta lo que Kepler rebajó de más en sus otras
  facturas (una nota aplicada a la factura equivocada aparece como C en un grupo y E en otro), quedan **$888,564.48 en
  28 proveedores**. La pantalla muestra el bruto por grupo y el neto por proveedor, con las dos cifras rotuladas.
- **$100,989.26 siguen en facturas abiertas** (Kepler dice que se deben): es lo que todavía se puede no pagar.
- **178 de 250 grupos** ya tienen todas sus notas en una póliza de ContPAQi; **51 ninguna** (casi todos de noviembre).
- **No se puede decir: $7.78 M (29 % del dinero)** — D0 + D1 + D4. Se declara en pantalla, nunca como cero.

**Costo de la lectura** (prod): 7 consultas, ~1.6 s en total. ⚠️ Buscar la factura con `upper(uuid)` tarda ~1 s sola;
por `uuid` tal cual, 60 ms con el mismo resultado (4,490 filas).

**Scripts de la medición:** fuera del repo (traen nombres e importes reales); su lógica es la de `[ECA.10.1]`.

## 4. Decisiones

| # | Decisión | Quién | Estado |
|---|---|---|---|
| D-NS1 | Alcance de la primera entrega: **ver + marcar cada nota** (capturada en Kepler · reclamada al proveedor · no aplica, con motivo). El aviso en el Calendario queda para después | Francisco, 2026-12-04 | ✅ |
| D-NS2 | Permisos: ver con `FINANCE_PAYMENTS_VER` (el de las demás pestañas de Deuda con proveedores); marcar con `FINANCE_PAYMENTS_GESTIONAR` (el de preparar pagos). Las dos ya están repartidas: sin migración de permisos (regla 20) | Claude (proceso) | ✅ |
| D-NS3 | Ventana por defecto: los últimos 365 días de timbrado; la pantalla puede pedir otra fecha de inicio (no antes de 2025-01-01) | Claude (diseño) | ✅ |
| D-NS4 | La marca es una decisión humana (HITL): tabla propia `finance.sat_credit_note_reviews`; cambiarla o quitarla deja la anterior como historia (`undone_at`), nada se borra | Claude (regla 2) | ✅ |

## 5. Las capas

### C0 · Dato
| # | Item | Estado | Verificado contra |
|---|---|---|---|
| ECA.10.0 | La nota → su factura → la factura en Kepler, con las clases de §3 | ✅ 2026-12-04 | tres controles negativos (§3) |

### C1 · Dominio
| # | Item | Estado | Prueba que lo ejerce |
|---|---|---|---|
| ECA.10.1 | El clasificador puro (`libs/finance/.../creditor-statements/notas-sat.engine.ts`): grupos, pasadas uno a uno, factor aprendido, clases, neto por proveedor | 🧪 2026-12-04 | 25 pruebas; mutantes 2/2; paridad del servicio real contra prod (C1 $99,964.12 idéntico) |

### C2 · API
| # | Item | Estado | ¿Escribe? | Prueba contra base real |
|---|---|---|---|---|
| ECA.10.2 | `GET /finance/sat-credit-notes` (lectura) · `PUT` y `DELETE /finance/sat-credit-notes/:uuid/review` (la marca) · migración de `finance.sat_credit_note_reviews` | 🧪 2026-12-04 | sí (la marca) | `test-newdb-eca10-notas-sat.js` 39/0 (Nest real, `app_runtime` + RLS, payload de la pantalla); mutantes 4/4 |

### C3 · UI — el diseño, antes de la plantilla (skill `diseno` §0a, los doce pasos)

1. **Propósito.** El acto que cierra: *dejar dicho qué se hace con cada nota de crédito timbrada que Kepler no
   descontó*. La frase: **«¿qué nota del SAT no ha descontado Kepler?»** (sin «y»: lo que se hace con ella es la marca).
2. **Quién entra.** Ven las mismas personas que el Estado de cuenta (`FINANCE_PAYMENTS_VER`: contabilidad, crédito y
   cobranza, dirección, finanzas, finanzas operativo, gerencia de compras, marketing, tesorería, auditor externo);
   marcan quienes preparan pagos (`FINANCE_PAYMENTS_GESTIONAR`). Medido en `ui_usage` (30 días): el Estado de cuenta se
   abre **28 de 30 días** (contabilidad, dirección, finanzas, finanzas operativo, gerencia y operaciones de compras) y
   «preparar» un pago en el Calendario lo hacen contabilidad, dirección y finanzas. Es de escritorio.
3. **El estado real.** 250 grupos que Kepler no descontó, $1.41 M; **$101 mil siguen en facturas abiertas** (lo único
   que todavía se puede no pagar) y el resto se pagó completo; 0 marcadas (la tabla es nueva); 29 % del dinero no se
   puede decir. ⭐ El primer dato que ve la persona es el abierto.
4. **Nivel 0, en este orden.** (a) El veredicto en una oración: cuánto no descontó Kepler, de cuántos proveedores,
   cuánto sigue abierto y cuántas notas van marcadas. (b) Cuatro cifras: en facturas abiertas · ya pagadas completas ·
   por marcar · no se puede decir. (c) La lista de lo que falta, **lo abierto primero** y luego por monto. Un solo
   botón por fila: abrir su detalle.
5. **Qué no ve.**

   | Pieza | Decisión | Por qué |
   |---|---|---|
   | Las notas que Kepler sí tiene (A1–A3) y las sin efecto (N, E) | sólo su total, en una línea al pie | no piden nada; contarlas deja ver que la revisión cubrió todo |
   | El neto por proveedor | en el detalle | es para negociar con un proveedor, no para elegir la fila |
   | El XML de la nota | fuera | no hay visor con este permiso: se ubica por UUID (paso 7) |
   | El método (pasadas, factores, controles) | ayuda de contexto | jerga |

6. **El mapa de desglose.**

   | Cifra | Dónde se abre | Qué contiene | De dónde sale |
   |---|---|---|---|
   | En facturas abiertas / ya pagadas | la lista, filtrada por su pestaña | los grupos de esa clase | `GET /finance/sat-credit-notes` |
   | La fila (lo que falta) | side-peek | cada nota con su marca; cada factura CFDI → Kepler con importe, notas aplicadas, pagado con dinero, saldo y cómo casó; lo que falta del proveedor, neto | el mismo GET |
   | La factura de Kepler | otra pantalla | el estado de cuenta del acreedor (`?acreedor=<clave>`) | `GET /finance/creditor-statements/:codigo` |
   | Por marcar | la lista en «Por marcar» | las notas sin marca | el mismo GET |
   | No se puede decir | su sección | cada grupo con el porqué | el mismo GET |

7. **Accesibilidad de la información.** Todo a un clic (la fila abre el detalle; el detalle tiene la marca). Busca por
   proveedor, clave, folio de la nota o de la factura y UUID (`coincideBusqueda`). Por nombre, nunca por código: la
   sucursal con `| sucursal`. Teclado: la fila se abre con Enter; las marcas son botones. El estado nunca sólo por
   color (`p-tag` con texto). ⭐ **El documento fuente:** la nota y su factura se UBICAN por su UUID (copiable) y su
   serie-folio del proveedor; la factura de Kepler por sucursal, tipo y folio. **Verlas** (PDF/XML) no se puede desde
   aquí: se declara en «Lo que esta pantalla no dice».
8. **Ligas con otros procesos.** Viene del SAT por ContPAQi (la marca «en ContPAQi» va por nota) y de Kepler (la
   factura y lo aplicado). Va a: Cuentas por pagar la captura en Kepler (fuera de la Suite); el estado de cuenta del
   acreedor (liga); el Calendario de pagos (`[ECA.10.4]`, después).
9. **¿Le toca a esta pantalla?** Sí: es deuda que se mira antes de pagar (Deuda con proveedores, `[NAV.7]`), como
   Anticipos. Capturar la nota es de Kepler; descontarla del pago, del Calendario.
10. **La maqueta.**

    ```
    Notas del SAT sin Kepler (?)                                  [hace 1 min] [↻]
    Las notas de crédito que el proveedor timbró y Kepler no descontó de su factura.
    [Estado de cuenta] [Cuadre y deuda] [Cuentas por pagar] [Anticipos] [Notas del SAT]
    Kepler no descontó 313 notas de crédito por $1,407,928 (con impuestos) de 41 proveedores;
    $100,989 siguen en facturas abiertas. Marcadas: 0 de 313.
    EN FACTURAS ABIERTAS $101k | YA PAGADAS COMPLETAS $1.31M | POR MARCAR 313 | NO SE PUEDE DECIR $7.8M
    [Buscar proveedor, folio o UUID]          [Por marcar 313 | Marcadas 0 | Todas 313]
    Proveedor      Nota del SAT          Su factura en Kepler        Qué pasó              Falta     Marca
    ANAHUAC (CC009) PrimNC110663 8-sep   Padre Hidalgo 20-0009640    Sigue debiendo la nota $23,731   —
    …
    Probablemente en Kepler (40) · No se puede decir (289)   ← secciones con su tabla
    Sí están en Kepler: 1,073 grupos ($9.8 M) · sin efecto: 278 ($5.8 M)   · Lo que esta pantalla no dice
    ```
11. **Criterios de aceptación** (`auditoria-diseno/VALORES.md`): el veredicto es lo primero y domina por tamaño; todo
    importe dice «con impuestos»; cargando ≠ vacío ≠ error (`app-load-state`); edad del dato visible; la marca se ve al
    instante y el botón se deshabilita al primer clic; «no aplica» no se envía sin motivo; sin scroll horizontal de la
    página a 390 px; 44 px al dedo; claro y oscuro.
12. **Lo que la interfaz NO puede resolver.** 29 % del dinero (D0, D1, D4) no se puede clasificar: RFC del acreedor que
    no casa (La Costeña es casi todo D0) y facturas sin pareja en Kepler. Si lo «pagado completo» salió así del banco
    (o Tesorería pagó por el neto y Kepler no lo registró) es **NO MEDIDO**: pide el cruce con el banco.

| # | Item | Estado | `check:pantalla` antes → después |
|---|---|---|---|
| ECA.10.3 | Pestaña «Notas del SAT» en Deuda con proveedores + `?acreedor=` en el Estado de cuenta | 🧪 2026-12-04 | 0 → 0 (Estado de cuenta: 2 en deuda previa → 2) · visual en 4 perfiles en verde |
| ECA.10.4 | Aviso en el pago programado del Calendario (fuera de esta entrega, D-NS1) | ⬜ | — |
| ECA.10.5 | Las notas dentro del estado de cuenta del acreedor (§7) | 🧪 2026-12-05 | Estado de cuenta: 2 en deuda previa → 2 · pestaña 0 → 0 |

## 6. Revisión independiente del diff (2026-12-04, antes del PR)

Un agente con ojos frescos leyó el diff contra `origin/main`. No encontró fallas de seguridad, de RLS, de permisos ni de SQL en el camino principal. Lo que encontró, y cómo quedó:

| # | Hallazgo | Nivel | Arreglo | Prueba |
|---|---|---|---|---|
| 1 | Con un RFC de dos claves en Kepler, el nombre, el neto y la liga eran de la primera clave en orden alfabético, no de la que tiene la factura | confirmado; en prod, 2 grupos de 2026 (VIDIS) | el acreedor de la factura casada va primero; cada factura de Kepler dice su acreedor | spec + mutante (orden alfabético → rojo); Postgres real |
| 2 | Una factura saldada con un anticipo (cargo 60) no contaba como pagada: una nota que la anula salía C2 en vez de C4 | confirmado; 0 casos en 2026 | `dinero` = cargos 25, 26 y 60 | Postgres real: caso sembrado → C4 |
| 3 | «Relaciona algo que no es una factura» cuando en realidad no tenemos su CFDI | confirmado; 0 casos hoy | clase nueva D3 «no tenemos el CFDI de su factura» | spec |
| 4 | Una factura del CFDI sin fecha tiraba la lectura entera (500) | plausible | el día nulo no casa ni truena: D4 | spec |
| 5 | El `down()` contaba con RLS forzada: un rol sin bypass vería 0 marcas y borraría la tabla | plausible | `SET LOCAL row_security = off` antes de contar: ese rol truena en vez de contar 0 | superusuario con 1 marca conserva; `app_runtime` truena |
| 6 | La pastilla decía «cargado hace N» con la hora del caché, y «Volver a leer» no releía Kepler | confirmado | `measures="data"` (la edad del dato); `refresh=1` invalida la lectura guardada | Postgres real: la 2ª lectura sale del caché; `refresh=1` relee |
| 7 | El emparejamiento se cortaba a las 12 rondas sin decirlo | plausible | sin tope: el par de menor costo siempre es mutuo, cada ronda casa uno | spec: cadena de 20 + mutante (tope 12 → rojo) |

Además, al volver a la prueba visual apareció uno más, propio: la pantalla leía `clases.D3.monto` sin protegerse, y con la
respuesta de la API anterior (sin D3) se caía. Como la vista y la API se despliegan como imágenes distintas, eso pasaría
unos segundos en cada despliegue. Ahora una clase que no viene cuenta como cero; la prueba visual corrió con la respuesta
vieja y con la nueva, las dos en verde.

Medido en prod tras los arreglos (2026, sólo lectura): mismas clases y mismo faltante ($1,407,927.80). La lectura completa:
**≈2 s** en 5 de 7 corridas (notas 0.75–0.9 s, RFC 0.3–0.4 s, Kepler 0.3–0.4 s); **dos corridas de 22 y 27 s con prod
cargado** — por eso el caché de 3 minutos.

## 7. ECA.10.5 · Las notas dentro del estado de cuenta (pedido de Francisco, 2026-12-05)

> *«Necesitamos llevar esta información al estado de cuenta de proveedores, como parte del estado de cuenta.»*

La pestaña «Notas del SAT» contesta la pregunta de toda la empresa (¿qué notas no tiene Kepler?). El estado de cuenta
contesta la de **un** acreedor: *¿cuánto le debemos, factura por factura?* Mientras la nota del SAT viva en otra pestaña,
quien abre el estado de cuenta para pagar ve el saldo de Kepler **sin** la nota y paga de más. Esta entrega la pone donde
se decide el pago.

### 7.1 Lo medido (C0, prod sólo lectura, 2026-12-05, ventana de un año)

| Medición | Resultado |
|---|---|
| Grupos «Kepler no la tiene» (C1–C4) | **264**, en **41 acreedores**; 0 con facturas de dos claves |
| De ésos, con la nota todavía en una factura abierta | **33 grupos en 19 acreedores** |
| ¿El estado de cuenta (sólo con saldo) pinta esas 33 facturas? | **33 de 33**, por sucursal + tipo + folio; **0 ambiguas** sin el subtipo |
| ¿Con el mismo saldo que calcula el motor de notas? | **33 de 33** (±$0.01): las dos lecturas de `kdxe`/`kdxf` coinciden |
| Control negativo (el folio con una letra de más) | **0** encontradas |
| Grupos C que no caerían en ningún estado de cuenta | **0** |
| «Probablemente en Kepler» (B) / «no se puede decir» (D) con acreedor | 51 de 51 / 343 de 445 (el resto es D0: el RFC no es de ningún acreedor) |
| Uso del estado de cuenta (`ui_usage`, 30 días) | **1,204** aperturas en 28 días: finanzas, compras, contabilidad, dirección |
| Tiempo del estado de cuenta, por acreedor | mediana 47 ms, máx. 135 ms |

### 7.2 Los doce pasos del diseño (skill `diseno` §0a)

1. **Propósito.** El estado de cuenta cierra el acto de *pagar bien a un acreedor*. Prueba de la frase: «¿cuánto le
   debemos de verdad a este acreedor, factura por factura?» — una pregunta; la nota del SAT es parte del «de verdad».
2. **Quién entra.** Los mismos roles que ya lo abren (1,204 veces en 30 días); todos tienen `FINANCE_PAYMENTS_VER`, que es
   el permiso de las notas. Marcar pide `FINANCE_PAYMENTS_GESTIONAR` (repartido): sin él se ve, no se marca.
3. **El estado real.** 19 acreedores tienen hoy una factura abierta que el proveedor ya rebajó ante el SAT. En el estado
   de cuenta de hoy esa factura se ve completa y con «Agendar».
4. **Qué ve, en qué orden (nivel 0).** En la fila de totales: *Notas del SAT sin descontar* y *Saldo descontándolas*.
   Bajo cada factura afectada, una franja: qué nota es, por cuánto y qué hacer («descuéntala antes de pagar» o «ya se
   pagó: cóbrala»), con su marca. Sin clic.
5. **Qué no ve.** Las notas que Kepler sí tiene (A*, N, E) no se listan: no cambian lo que se debe. Lo «probable» (B) y lo
   que no se puede decir (D*) quedan al final, plegado, con su conteo: no deciden el pago pero no se esconden.
6. **Mapa de desglose.**

   | Cifra | Se abre en | Qué contiene | Endpoint |
   |---|---|---|---|
   | Notas del SAT sin descontar | la sección del final | cada grupo del acreedor, con nota, factura y marca | `GET /finance/sat-credit-notes/acreedor/:codigo` (nuevo, filtra la misma lectura) |
   | Franja bajo la factura | panel lateral | la explicación, las notas con su UUID y marca, la factura del CFDI y la de Kepler | el mismo |
   | Saldo descontándolas | su propia fórmula, escrita al lado | saldo de Kepler − el neto de lo que falta (sin «no aplica» ni lo que Kepler movió después de la lectura); lo que no resta se dice al lado | derivado |
   | Una fila de la sección | panel lateral | lo mismo que la franja | el mismo |

7. **Accesibilidad.** La franja no depende del color (icono + texto). El buscador de documentos encuentra la factura por
   el folio o el UUID de su nota del SAT. El panel es el de la pestaña: copiar el UUID para ubicar el PDF en el portal
   del SAT o en ContPAQi (no hay visor). Botones a 44 px con el dedo.
8. **Ligas.** La franja convive con la del Calendario (`[ECA.8]`): una dice qué está programado, la otra cuánto no se
   debería pagar. El aviso **dentro** del Calendario sigue siendo ECA.10.4 ⬜.
9. **¿Le toca a esta pantalla?** Sí: es donde se decide el pago de un acreedor. La pestaña sigue siendo la bandeja de
   toda la empresa. **El detalle y la marca son UN componente compartido** (`NotaSatDetalleComponent`): marcar en
   cualquiera de las dos pantallas es lo mismo, y no hay una segunda copia de la lógica (ADR-056).
10. **Maqueta.**

    ```
    Pendiente $X · Vencido $X · Pagos sin aplicar $X · Saldo $X · Notas del SAT sin descontar −$Y (3 notas) · Saldo descontándolas $Z
    ┌ Suc ─ Documento ─── Folio ─ Fecha ─ Referencia ─ Importe ─ Vence ─ Saldo ─ [PDF][Agendar] ┐
    │ 05  Aplica OE      1234    12/11   …            $10,000   12/12   $10,000                   │
    │   ⚠ Nota de crédito del SAT A-88 del 20-nov por $1,200 que Kepler no descontó:              │
    │     descuéntala antes de pagar · Reclamada al proveedor (Ana, 3-dic)        [Revisar →]     │
    └─────────────────────────────────────────────────────────────────────────────────────────────┘
    Notas del SAT que Kepler no descontó · 3 · falta $Y (con impuestos) · leídas a las 10:32
      Nota · Su factura en Kepler · Qué pasó · Falta · Marca            (fila → panel)
      ▸ Además: 1 probablemente en Kepler · 2 no se pueden revisar
    ```

11. **Criterios de aceptación.** (a) Las 33 facturas abiertas medidas muestran su franja; (b) una factura sin nota no
    muestra nada; (c) si la lectura del SAT falla, la fila de totales dice «no se pudieron leer» y no pinta $0; (d) marcar
    desde el estado de cuenta cambia la franja al instante y se ve igual en la pestaña; (e) `check:pantalla` sin fallas
    nuevas; (f) prueba visual en escritorio, Fold 7, celular y oscuro.
12. **Lo que la interfaz no puede resolver.** Las notas timbradas hace más de un año no se leen. Un grupo D se muestra en
    cada clave de Kepler que tenga ese RFC (no se sabe a cuál toca). El saldo «descontándolas» es una cuenta de la Suite,
    no un saldo de Kepler: lo dice al lado.

### 7.3 Decisiones (de diseño y proceso, tomadas por Claude y anunciadas)

- **El saldo de Kepler no cambia.** Lo nuevo es otra cifra, *saldo si Kepler las descontara*, rotulada como cuenta de
  la Suite. Resta el **neto** de lo que falta (lo de facturas abiertas y lo de facturas ya pagadas, menos lo que Kepler
  rebajó de más en otras facturas del proveedor) y NO resta lo marcado «no aplica» ni lo de facturas que Kepler movió
  después de leer las notas (§7.4, hallazgo 3); lo que deja fuera lo dice al lado. Con «todo el periodo» no se dibuja.
- **La lectura llega aparte**, como la factura en PDF (`[ECA.9]`): el estado de cuenta se pinta ya, y las notas llegan
  cuando la lectura del SAT termina (≈2 s; de caché, al instante). Si falla, se declara.
- **«Actualizar» no tira la lectura guardada del SAT** (3 min): releerla cuesta de 2 a 27 s para todos. La sección dice a
  qué hora se leyó; «Volver a leer» vive en la pestaña.

### 7.4 Revisión independiente del diff (2026-12-05, antes del PR)

Un agente con ojos frescos leyó el diff. Lo que encontró y cómo quedó:

| # | Hallazgo | Nivel | Arreglo | Prueba |
|---|---|---|---|---|
| 1 | Un acreedor cuyo RFC no está en Kepler nunca puede tener notas, y la pantalla decía «Kepler tiene todas las del último año» | **confirmado y grande**: 263 de 723 acreedores con facturas en el año no tienen RFC en Kepler (prod, 2026-12-05) | el endpoint dice con qué RFC buscó (`rfcs`, 130–215 ms por clave); sin RFC: «no se pueden buscar»; con RFC y sin faltantes: «ninguna falta entre las que se pudieron seguir» | Postgres real (clave sin RFC → `rfcs: []`); vista; mutante |
| 2 | Una nota que abarca dos facturas decía «descuéntala» bajo las dos: se descontaría dos veces | plausible; 11 grupos abarcan varias facturas, 0 con dos abiertas hoy | la franja dice «la nota abarca N facturas (…): se descuenta una sola vez»; el total la cuenta una vez | vista |
| 3 | «Saldo si Kepler las descontara» restaba con la lectura guardada (3 min): si alguien la capturó en Kepler y pulsó «Actualizar», se restaba dos veces; y no restaba lo que Kepler rebajó de más en otras facturas (el neto del panel) | confirmado: 28 de 41 proveedores tienen algo rebajado de más | se compara el saldo VIVO de cada factura con el de la lectura: si Kepler la movió, la franja lo dice y no se resta; se resta el neto | vista + 2 mutantes |
| 4 | Con el caché vencido, cinco acreedores abiertos seguidos lanzaban cinco lecturas de 2–27 s contra el ODS | plausible | la lectura en curso se comparte por tenant y llave; el estado de cuenta cancela la petición anterior | Postgres real: tres a la vez → UNA lectura; mutante |
| 5 | Cerrar el panel a media marca perdía la marca en pantalla (la petición vivía en el panel) | confirmado | la marca la guarda `NotasSatMarcasService` (raíz) y avisa a las dos pantallas aunque el panel ya no exista | spec + mutante |
| 6 | La región `status` del panel se ocultaba vacía con `display:none`: el primer aviso podía no anunciarse | plausible | sin esa regla | — |
| 7 | Lo marcado «no aplica» seguía contando en «se descuentan / se cobran» | nit | abierto y pagado sin «no aplica»; lo que no se resta se dice aparte | spec |
| 8 | La conexión panel ↔ pantalla no se ejercía; el motivo no se tecleaba | nit | spec que marca DESDE el panel del estado de cuenta y que teclea el motivo | spec |
| 9 | Cambiar de tipo de acreedor no limpiaba las notas | nit | se limpian | — |
