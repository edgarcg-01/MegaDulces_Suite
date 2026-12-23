# Fase GP — Anexo ST: el pedido de Telemarketing del surtido a la carga

> Anexo de [`FASE_GP_PLAN_IMPLEMENTACION.md`](FASE_GP_PLAN_IMPLEMENTACION.md), dirigido al PM.
> **Propuesta del 2026-12-09. Nada de esto tiene código**: se pide el visto bueno antes de construir.
>
> **El pedido.** Que el pedido de Telemarketing se trabaje en el almacén como ya se trabaja el de
> preventa: cuando la cotización se vuelve pedido, le llega al surtidor; el surtidor lo escoge, lo surte
> y puede ajustarlo (no hubo, hubo menos, una caja que se completa con piezas); al terminar imprime una
> hoja con QR; el checador ve que hubo cambios y los revisa; y quien carga la mercancía escanea cada
> hoja al subirla al camión.
>
> **Cómo se lee este anexo.** Casi todo el recorrido **ya está en el plan de GP** (E2–E4, ADR-117,
> D10–D28). Aquí sólo va **lo que Telemarketing agrega o cambia**, para no pedir dos veces lo que el
> plan ya tiene firmado. Hay una maqueta interactiva por persona (surtidor, checador, carga de
> mercancía, vendedora), privada: la liga va en la tarjeta, no en este repo.
>
> **Cifras.** Las «HOY» se midieron el **2026-12-08 en `pg-prod`, sólo lectura**, últimos 30 días, en
> una sesión de investigación cuyas consultas viven fuera del repo. **Se re-miden con la misma consulta
> al abrir el frente.** Lo que no se midió dice NO MEDIDO.

---

## 0. En una pantalla

- **Hoy la Suite lleva el pedido de Telemarketing hasta Autorizar, y de ahí al camión todo es papel y
  Kepler.** Surtir Telemarketing en la Suite registra 8 olas en toda su historia (la última el 4-nov) y
  Checar, 0 usos.
- **El plan de GP ya resuelve el hueco grande:** escribir SURTIDO, CHECADO y EMBARCADO en Kepler
  (GP.12), la carreta que identifica el pedido (GP.11), checar escaneando la carreta (GP.13) y cargar
  escaneando (GP.15), con piloto en **Padre Hidalgo** (D28).
- **Lo que pide Telemarketing y el plan no tiene** son seis piezas (§3): la lista para escoger el
  pedido, los ajustes al surtir con **caja por piezas**, el **aviso a la vendedora**, la **hoja carta
  con QR** por carreta o tarima, **los cambios primero** en el checado y **cargar escaneando la hoja**.
- **Dos choques con decisiones ya firmadas** (§4): la etiqueta (D12 arma los bultos en el checado) y
  qué se escanea al cargar (GP.15.3 escanea cada bulto). Los decide el PM.
- **Lo que no cambia:** la Suite no inventa otro surtido, otro checado ni otra carreta; todo se monta
  sobre GP.10–GP.15.

| | HOY (2026-12-08) | META propuesta (piloto Padre Hidalgo) |
|---|---|---|
| Pedidos de Telemarketing surtidos en la Suite | 8 olas en toda la historia | 90 % durante el piloto (la misma meta de la fase, D28/E5) |
| Embarcados de Telemarketing con checador distinto de quien surtió (sucursal 01) | ≤ 17 % (83 % sin checador: 528 de 639) | 100 % |
| Pedidos con cambio al surtir que la vendedora vio antes de la carga | NO MEDIDO (no existe el aviso) | 100 % |
| Unidades de carga escaneadas al subir al camión | 0 (no existe) | 100 % |

---

## 1. Qué problema resuelve y para quién

| Persona | Hoy | Con este anexo |
|---|---|---|
| **Surtidor** | Trabaja con papel; en la Suite sólo puede «tomar el siguiente» de una ola | Escoge su pedido de una lista por día y por vendedora; ajusta lo que no hubo con motivo; imprime la hoja |
| **Checador** | Checar en la Suite nunca arrancó (0 usos) | El pedido le llega marcado «Con cambios (n)» y confirma cada cambio antes que lo demás |
| **Carga de mercancía** | Nada en la Suite | Escanea la hoja de cada carreta o tarima; la Suite avisa la que falta o la que va en otro camión |
| **Vendedora de Telemarketing** | Se entera del cambio cuando el cliente reclama | Ve el aviso con lo cambiado y el importe antes y después, y avisa al cliente antes de la carga |

**Por qué importa el aviso:** cuando el surtidor cambia «1 caja» por «20 piezas», el precio por pieza
de Kepler suele ser distinto al de la caja. El cliente aceptó un importe en la cotización; si nadie le
avisa, el reclamo llega con la factura.

---

## 2. Lo que el plan de GP ya cubre (no se pide otra vez)

| Lo que pide Telemarketing | Ya está en el plan | Dónde |
|---|---|---|
| Que Kepler se entere de lo surtido, checado y embarcado | GP.12.1, GP.12.2, GP.12.4, GP.12.5 (ADR-117, firmado) | plan §5–§6 |
| Lo que no se pudo escribir en Kepler no se pierde | GP.12.3: bandeja con motivo y reintentar | plan §5 |
| El motivo de cada diferencia | GP.12.0c: se reusa `MOTIVOS_SURTIDO` y `MOTIVOS_CAJA` (`libs/contracts/src/http/presale-picking.contract.ts`) | plan §2 |
| El importe correcto cuando baja la cantidad | GP.12.0d: Kepler recalcula y la Suite lo reproduce al centavo con `totalesCotizacion` | plan §2 |
| Identificar el pedido en el piso | GP.11: carreta o carrito con código, tomada al empezar a surtir (`surtir-carreta.component.ts`) | plan §4 |
| Quien surtió no checa | GP.13.1 y la regla que ya existe en `checado.service.ts` | plan §5 |
| Checar renglón por renglón escaneando la carreta | GP.13.2, GP.13.3 (D10, D11) | plan §5 |
| Qué pedido va en qué camión | GP.15.2: el transporte se asigna **antes** de cargar (D19) | plan §6 |
| La carreta se libera al cargar | GP.15.3 (D22) | plan §6 |
| Sucursal piloto | Padre Hidalgo (D28) | plan §2 |

---

## 3. Lo que Telemarketing agrega (items nuevos)

Códigos provisionales `GP.ST.n`. Cada uno se monta sobre el item de GP que se indica.

| # | Resultado | Capa | Se monta sobre | ¿Escribe? |
|---|---|---|---|---|
| **GP.ST.1** | **Lista para escoger el pedido**, en vez de sólo «tomar el siguiente» (`picking.service.ts:597`). Separada por día y por vendedora; lo atrasado se ve arriba. Al tomarlo, nadie más lo abre y se dice quién lo tiene. Sale del mismo pool de pedidos `AUTORIZADO` de Kepler (`kepler-origen.ts`); la cotización sólo **agrega** la vendedora (D-T2) | C1→C3 | GP.10.2, GP.11.3 | sí (tomar) |
| **GP.ST.2** | **Ajustes al surtir:** «Completo» con un toque; «Ajustar» = *no hubo* · *menos* · *caja por piezas*, siempre con motivo. Caja por piezas: sólo el mismo producto, el precio por pieza lo pone Kepler, y abajo del umbral (D-T3) pide confirmar con la vendedora. Lo pedido nunca se borra: se guarda junto a lo surtido, con quién y cuándo. Antes de terminar, un resumen de los cambios | C1→C3 | GP.12.1 | sí |
| **GP.ST.3** | **Aviso a la vendedora** en el seguimiento de su cotización (`quote-tracking.service.ts`): qué cambió, el importe antes y después **con impuestos**, y «Ya le avisé al cliente» | C1→C3 | GP.10.1b | sí (acuse) |
| **GP.ST.4** | **Hoja carta con QR**, una por carreta, carrito o tarima, al terminar de surtir. Arriba, el folio y «Tarima 1 de 2»; al centro, el QR; debajo, el cliente en la letra más grande. **Sin lista de productos y sin precios:** el detalle se ve escaneando. El QR es una liga firmada que abre el pedido **como está hoy**; extiende la de preventa (`etiqueta-pedido.service.ts`, `[MCP.36]`), que hoy sólo acepta folios `PD-`. Se vuelve a descargar desde el pedido; se guarda quién la imprimió y cuándo | C2/C3 | GP.11 | sí (registro de impresión) |
| **GP.ST.5** | **Checado con los cambios primero:** el pedido llega «Con cambios (n)»; adentro, cada cambio muestra *pedido → surtido → motivo* y se confirma («Cuadra» / «No cuadra», con motivo). Lo que no cambió viene como «Está bien» y sólo se marca la excepción | C3 | GP.13.3 | 🧪 local 2026-12-14: el cambio se DERIVA de la ola (asignado ≠ pedido, motivo del surtidor), sólo en olas TELEMARK; la revisión del checador se guarda en `commercial.order_check_change_reviews` (mig. `20261214235707`, sin aplicar; sin ella la función queda apagada). `POST /almacen/checado/:id/cambios/:productId` (ALMACEN_CHECADO_GESTIONAR), «No cuadra» con el catálogo `MOTIVOS_CAJA`. «Terminar checado» no se habilita ni lo acepta el servidor (409) con un cambio sin confirmar; un «No cuadra» cuenta como diferencia y **no se encola CHECADO** a Kepler. 📏 9 IT (base local, app_runtime) + 23 unitarias + 9 de pantalla; 5 mutantes en rojo. Sin prod ni validación visual |
| **GP.ST.6** | **Cargar escaneando la hoja** de cada carreta o tarima: sólo sube lo checado, avisa la hoja que va en otro camión o que ya se escaneó, y no deja terminar con hojas pendientes. Lo hace el almacén, no el chofer | C1→C3 | GP.15.2, GP.15.3 (ver D-T6) | 🧪 local 2026-12-14: `/almacen/embarque` escanea la etiqueta del bulto (`leerCodigoBulto`), sólo sube lo checado y asignado a esa unidad, avisa repetidos y de otra unidad, y no termina con pendientes |

### Criterios de aceptación (los que deciden si el item sirve)

**GP.ST.1** — *Dado* dos surtidores frente a la lista, *cuando* los dos tocan «Surtir» en el mismo
pedido, *entonces* sólo uno lo toma y el otro ve «Lo surte <nombre> desde <hora>».

**GP.ST.2** — *Dado* un renglón «1 caja de 24 piezas» y en el anaquel hay 20, *cuando* el surtidor
elige «Caja por piezas» y captura 20, *entonces* el renglón queda «pedido 1 caja · surtido 20 piezas ·
caja por piezas», con el precio por pieza de Kepler, y el pedido llega al checado como «Con cambios (1)».
*Dado* el mismo caso con 10 piezas (abajo del umbral), *entonces* no se guarda sin la confirmación.

**GP.ST.3** — *Dado* un pedido surtido con un cambio, *cuando* la vendedora abre sus pedidos, *entonces*
ve el aviso con el importe antes y después con impuestos, antes de que el pedido se cargue.

**GP.ST.4** — *Dado* un pedido en 2 tarimas, *cuando* el surtidor imprime, *entonces* salen 2 hojas
(«Tarima 1 de 2», «Tarima 2 de 2») y escanear cualquiera abre el pedido vigente; si el checado corrige
una cantidad después, el QR muestra la corregida.

**GP.ST.5** — *Dado* un pedido con 2 cambios, *cuando* el checador intenta terminar sin confirmar uno,
*entonces* «Terminar checado» no se habilita.

**GP.ST.6** — *Dado* un camión con un pedido de 2 tarimas, *cuando* sólo se escanea una, *entonces*
«Terminar carga» no se habilita y la pantalla dice cuál falta. *Dado* una hoja de un pedido asignado a
otro camión, *cuando* se escanea, *entonces* avisa y no la cuenta.

---

## 4. Lo que choca con el plan de GP (lo decide el PM)

| Tema | Lo firmado en GP | Lo que pide Telemarketing | Propuesta |
|---|---|---|---|
| **Etiqueta** | D12: los bultos se arman y etiquetan en el checado (TSC, 32 × 48 mm, `checado-etiquetas.ts`) | Hoja carta al terminar de surtir, una por carreta o tarima | **Las dos:** la hoja acompaña a la unidad de carga desde el surtido hasta el camión (la carreta se libera al cargar, D22, y su cartel no viaja); los bultos sueltos conservan su etiqueta |
| **Qué se escanea al cargar** | GP.15.3: cada bulto y su estiba | Una hoja por tarima o carreta | Escanear la hoja por tarima, y el bulto sólo cuando va suelto (menos escaneos, mismo control de «falta uno») |
| **Tarima** | El catálogo de GP.11.1 conoce carreta y carrito | El pedido grande va en tarima | Extender el `tipo` de GP.11.1 con `tarima` (regla 2: no otra tabla) |
| **Caja por piezas** | D27: los surtidos con diferencia se escriben en un segundo tiempo; GP.12.0a midió que Kepler cambia la unidad **borrando y recreando** el renglón | Cambiar la unidad al surtir | Entra en el segundo tiempo de D27; mientras, va a la bandeja de GP.12.3 |
| **Escanear = Completo** | GP.RF.33 (decisión de Edgar, 2026-11-17): escanear la presentación pedida marca el renglón **Completo** | Escanear abre «¿Cuánto surtiste?» vacío; sin «Completo» de un toque; lo que falta lleva un motivo **elegido** (sin uno por omisión) | Así en los surtidos de Kepler (Telemarketing); **Preventa sigue con GP.RF.33**. Ver D-T9 |

---

## 5. Decisiones

| # | Decisión | Opciones | Recomendación | Quién |
|---|---|---|---|---|
| **D-T1** | ¿Se abre como frente de GP, con Telemarketing primero en Padre Hidalgo? | sí · después de E4 · no | **Sí**, sobre E2–E4 ya planeadas; no abre etapa nueva | PM |
| **D-T2** | ¿De dónde salen los pedidos de la lista? | a) el pool de Kepler, enriquecido con la cotización · b) sólo los que vienen de una cotización | **a)**: b) deja fuera el 15 % capturado directo en Kepler (240 de 1,596), que seguiría en papel | PM |
| **D-T3** | ¿Desde qué % de la caja se acepta «caja por piezas» sin confirmar con la vendedora? | 80 % · 90 % · siempre confirmar | Que lo fije el dueño de piso del piloto | Dueño de piso |
| **D-T4** | ¿Caja por piezas entra en el segundo tiempo de D27? | sí · se prohíbe al surtir y sólo se permite en el checado | **Sí**, con la bandeja de GP.12.3 mientras tanto | Quien firmó ADR-117 |
| **D-T5** | ¿Hoja carta además de las etiquetas de bulto de D12? | además · en lugar de | **Además** (§4) | PM |
| **D-T6** | ¿Al cargar se escanea la hoja o cada bulto? | hoja por tarima · cada bulto (GP.15.3) | Hoja por tarima; bulto sólo si va suelto | Dueño de piso |
| **D-T7** | ¿Quién avisa al cliente del cambio, y antes de qué? | la vendedora, antes de la carga · nadie (como hoy) | **La vendedora, antes de la carga** | PM / Comercial |
| **D-T8** | ¿Hay impresora de hojas donde se surte en Padre Hidalgo? | — | Verificarlo antes de construir GP.ST.4 | Dueño de piso |
| **D-T9** | En los surtidos de Telemarketing, ¿escanear marca Completo (GP.RF.33) o abre la cantidad para teclear lo surtido? | a) cantidad tecleada, sin «Completo» de un toque y con motivo elegido · b) GP.RF.33 como hoy | **a)**, pedido de Desarrollo el 2026-12-09 («que escaneen, tecleen lo que surtieron y, si hubo menos, lo arreglen»): lo que se guarda es lo contado, no lo pedido. Cuesta un número por renglón. Construido en local. ✅ **FIRMADA: a) — Edgar, 2026-12-11**: en Telemarketing se teclea lo surtido, con motivo elegido; **Preventa sigue con GP.RF.33**, sin cambio | Edgar (dueño de GP.RF.33) |

---

## 6. Lo que NO incluye

- El proceso de preventa (D9 lo deja igual).
- Escribir la *Salida por Embarque* ni la factura en Kepler (D26: siguen en Kepler).
- La app del chofer: la carga la hace el almacén; el chofer recibe el camión cargado (eso es de la fase VJ).
- Una pantalla de corrección para Facturación: con ADR-117 la Suite escribe en Kepler y lo que falla va
  a la bandeja de GP.12.3.

---

## 7. Riesgos

| Riesgo | Cómo se nota | Qué lo destraba |
|---|---|---|
| La lista se queda vacía igual que Checar | Pedidos `AUTORIZADO` en Kepler que no aparecen en la lista | GP.ST.1 lee el mismo pool que la consola (GP.10.2) y se cuadra contra ella |
| La hoja se moja, se rompe o queda bajo el emplayado | Tarimas sin escanear en la carga | Funda o mica, y la hoja por fuera del emplayado |
| El cliente recibe piezas a otro precio sin saberlo | Reclamos al facturar | GP.ST.3 y D-T7 |
| El piso sigue con papel aunque la Suite funcione | La métrica de E5 no sube | El dueño de piso del piloto (GP.8.0, todavía sin nombre) |

---

## 8. Bitácora

| Fecha | Qué |
|---|---|
| 2026-12-09 | Propuesta escrita como diferencia contra el plan de GP, después de una maqueta por persona revisada con el dev. Sin código. Espera D-T1 del PM |
| 2026-12-09 | **Construido en local, sin push** (el dev decidió adelantarlo para enseñarlo; el PR espera su luz verde y D-T1). **GP.ST.1** 🧪: `GET reparto/surtido/lista` y `POST reparto/surtido/tomar` (`lista-surtidor.ts`, `PickingService.listaSurtidor/tomarPedido`) y la lista en Surtir › Telemarketing (`surtir-lista-tlmk.component.ts`), por día y por vendedora. **GP.ST.2 (motivo)** 🧪: `wave_lines.reason_code` (migración `20261209110108`, aplicada SÓLO en la base local) y el motivo obligatorio en olas de Telemarketing. Pruebas: 11 de la regla de la lista (una mutación la pone en rojo), 7 de integración contra la base local con el servicio real (dos surtidores, un pedido: el segundo recibe 409; motivo obligatorio y guardado), 9 de la pantalla. Caja por piezas, hoja carta, checado, aviso y carga: pendientes. Sin validación visual todavía |
| 2026-12-09 | **GP.ST.1, otro objetivo para la pantalla** (pedido de Desarrollo, con maqueta `docs/maquetas/GP-ST-surtir-telemarketing-pulido.html`): Surtir › Telemarketing **es la lista de pedidos por tomar**, no un botón. Sólo los de HOY; un calendario (PrimeNG) abre los días anteriores dentro de la ventana de 7 días que ya trae la lista (lo anterior lo sigue diciendo la nota de atorados), y lo que quedó sin surtir de otro día se avisa arriba con su fecha (`[MCP.24]`). Lo que surte otra persona va plegado; lo tuyo, arriba con «Seguir surtiendo». «Tomar siguiente» pasa a enlace («Tomar el que más urge»); al terminar, «Ver pedidos». Sin cambio de servidor. Cifras con `app-metric-strip` y edad con `app-freshness-pill` (check:pantalla: 13 de 13). ⚠️ «Ya surtidos» de un día anterior NO se muestra: la lista no trae lo surtido. Pruebas: 13 de la lógica (mutación en rojo), 135 de Surtir, 1279 de almacén+reparto; tipos de plantilla en verde con su prueba negativa. **Sin validación visual** (la pantalla local no estaba levantada) |
| 2026-12-09 | Vista en el view local con `/api` simulado en el navegador (nada llegó a la API): el calendario no se cerraba con Escape ni al tocar fuera, y el cliente salía cortado a 46rem; corregidos (`6eb0aadc0`). |
| 2026-12-09 | **GP.ST.2, surtir con cantidad** (pedido de Desarrollo; contradice GP.RF.33 en Telemarketing → **D-T9, ✅ firmada por Edgar el 2026-12-11: opción a)**): en los surtidos de Kepler, escanear abre «¿Cuánto surtiste?» vacío (no marca), el renglón ya no tiene «Completo» de un toque sino «Teclear cuánto surtí», y si fue menos el motivo se elige DENTRO del editor, sin uno por omisión: «Guardar» y «Terminé de surtir» esperan. «No había nada» pone 0 y también pide motivo. Al guardar, el foco vuelve al escáner. Preventa sin cambio (sus pruebas de GP.RF.33 siguen en verde). Pruebas: Surtir 138 (+2), almacén+reparto 1277; mutación (guardar sin motivo) en rojo en 4 pruebas; tipos de plantilla en verde. Visto en el view local con `/api` simulado: escanear la caja → «2» de 3 CJA → motivo → guarda 48 PZA con `no_localizado`, foco al escáner, sin errores a 1280 y 390 px. Caja por piezas: E1b, aparte |
| 2026-12-10 | **GP.ST.3 · R1, el pedido largo en el celular** (maqueta `docs/maquetas/GP-ST-surtir-renglones-pedido-largo.html`; ficha mediana, **«sí» de Edgar transmitido de palabra por el dev el 2026-12-10**, sin texto escrito todavía). Sólo pantalla, sólo Telemarketing; Preventa sin cambio. (1) El renglón pendiente es **un botón compacto**: cantidad, producto, clave, ubicación si la hay y existencia de Kepler; tocarlo abre «¿Cuánto surtiste?». (2) **Cajas completas + piezas sueltas** cuando la presentación es otra unidad, el factor del renglón es entero y la base no se pesa: 1 CJA y 7 PZA se guardan como 32 PZA (el servidor ya guarda en la base: sin cambio de API); los bultos de peso siguen con una casilla. (3) Tras guardar, **8 s de aviso con «Corregir»** — no «deshacer»: `pickLine` no regresa un renglón a pendiente. (4) Al pasar por todos, **la lista de lo que faltó**, cada uno corregible de un toque. (5) El encabezado suma el pedido por unidad y dice «Sin ubicación dada de alta» una vez. Pruebas: Surtir 155 (+17, siete negativas), con revisión de preventa 223 en verde; tipos de plantilla en verde; `check:pantalla` 0 nuevas. **Sin validación visual** (el stack local no estaba levantado). Pendiente D7 (Edgar): cómo leen «1 CJA y 7 PZA» checado, vendedora y Facturación — NO RECORRIDO. R2 (orden de captura, migración) y R3 (proveedor) aparte |
| 2026-12-11 | **La lista de Telemarketing se recarga sola** (pedido de Desarrollo: «cuando un pedido esté aprobado, que salga rápido en la bandeja de los surtidores»). Medido en prod (sólo lectura): la lista sólo muestra `AUTORIZADO` de 7 días, sea capturado en Kepler o desde la Suite; la cabecera llega al ODS en un carril de ~1 s (`ops/k3s/27-ods-live-caja`, NO medido directo); **el atraso lo ponía la pantalla**: cargaba una vez al entrar y no se volvía a pedir sin «Actualizar». Ahora pide cada 30 s (la cadencia de Preventa) sólo con la pestaña visible y con señal, pide al volver a la pestaña, una recarga que falla no borra la lista (la pastilla de frescura sigue contando), y lo que llega con la lista abierta se marca «Nuevo» y se anuncia al lector de pantalla. Chico, sólo C3. Pruebas: 9 nuevas en `surtir-lista-tlmk.component.spec.ts` (sin el reloj fallan 5; sin la regla del fallo, 1), Surtir y lista 187 en verde, `check:pantalla` 0 nuevas. Visto en el view local con `/api` simulado y el reloj acortado en el navegador de prueba, a 1280 y 390 px. **No visto con un pedido real autorizado en vivo** (ley 15): falta que un surtidor lo vea llegar. Lo que NO resuelve: lo que el almacén surte en Kepler antes de que alguien lo tome desaparece en cuanto pasa a SURTIDO |
| 2026-12-13 | **GP.ST.7 y GP.ST.8, construidos en local, sin push** (pedido de Telemarketing del 2026-12-12, ver §9; chicos, sólo C3 y papel). **GP.ST.7** 🧪: al pedir la carreta, Surtir muestra las **libres** del almacén por tipo (carritos / carretas), cada una un botón de 44 px que la toma por el mismo camino que escanearla (`surtir-carreta.component.ts`, lee `GET /warehouse/carts`, que el surtidor ya puede leer con `COMMERCIAL_PICKING_VER`); las ocupadas, plegadas con su pedido, quién y desde cuándo; la hora de lectura y «Actualizar». Si la lista falla, el campo sigue sirviendo y se dice. Pruebas: 7 nuevas en `surtir-carreta-libres.spec.ts` (sin el filtro de «activa», 1 en rojo); las 7 de GP.11.5 sin tocar y en verde; tipos de plantilla (`ngc`) sin errores; `check:pantalla` 123 → 123, 0 nuevas. **GP.ST.8** 🧪: la etiqueta del bulto en el rollo amarillo de las ubicaciones (`etiqueta-bulto.ts`, 55 × 25 y 60 × 29): cliente y folio · número grande, tipo y qué lleva · barras de 12 dígitos del checado, caja negra con parada y unidad («P — / U —» si no hay) y, sólo en paquetería, QR de 10.5 mm. **No la llama nadie todavía** (GP.ST.9). Pruebas: 16 (geometría en los dos rollos; una liga web en el QR la pone en rojo). Salida real impresa a PDF (3 hojas del tamaño del rollo) y decodificada: las 3 barras y el QR leen en los dos rollos. **No impresa en la TSC** ni vista en el view local: la API local apunta a prod y tomar una carreta escribe |
| 2026-12-13 | **GP.ST.7 visto en el view local con `/api` simulado** (todo `/api` contestado en el navegador, service worker bloqueado; nada llegó a la API), a 1280 y 390 px, con 15 carritos y 10 carretas de ejemplo: libres por tipo · «Ocupadas» desplegada · un toque toma el carrito · «Agregar otra» ya no lo ofrece · otro se lo llevó un segundo antes · la lista no carga. Sin errores de consola ni desborde. Aparecieron dos defectos y se corrigieron (`f387c096f`): «Ocupadas» no tenía flecha y no parecía desplegable; tras el rechazo, el campo se quedaba con el número que ya no servía. +2 pruebas (sin el arreglo, 1 en rojo). **No visto con datos reales** ni en el teléfono de un surtidor (ley 15) |
| 2026-12-13 | **GP.ST.8 habla las unidades del pedido, y el checado visto con `/api` simulado.** La etiqueta amarilla se numera como el checado: la paquetería «P1, P2…» y lo cerrado «1/7 … 7/7» sobre todo el pedido aunque mezcle cajas, bultos y cubetas, con el empaque escrito (CAJA, BULTO, CUBETA; una clave desconocida sale tal cual). Toma lo que el servidor ya manda (`bultoDeCajaP`, `bultoDeCerrada` sobre `ChecadoEtiquetaP` / `ChecadoEtiquetaCJ`): mismo número grande y mismo código de barras que la etiqueta de hoy. La parada dice «PARADA 4» y no «P4», que se confundía con la caja P4; el camión pasa al renglón del folio. Pruebas: 25 (de 16; el spec es de esta misma sesión, no estaba en `main`); dos mutaciones en rojo; la caja negra sin QR se desbordaba 0.45 mm y la prueba nueva lo cazó. Salida real a PDF: 6 hojas por rollo y las 7 lecturas (6 barras y el QR de P1) decodifican en los dos. Pantalla real del checado en local con `/api` simulado, a 390 y 1280 px, con un pedido mixto y una paquetería: sin errores; lo que imprime hoy (GP.4) se capturó de `printIsolated`. Hallazgo: la etiqueta de hoy no dice el empaque, sólo el producto. ⚠️ **Corrección (misma tarde):** ese pedido traía una bolsa como unidad cerrada y la pantalla dijo «1 bol»; eso lo fabricó el dato simulado: para el servidor sólo CJA, BTO y CUB son cerradas (`UNIDADES_CERRADAS`, `libs/commercial/src/lib/shared/kdii-codigo.ts`) y la bolsa va a la paquetería. Se corrigieron el spec y los comentarios; la pregunta queda como D-T16 **Sigue sin conectarse al checado** (GP.ST.9, espera el «sí»); **no impresa en la TSC** |
| 2026-12-13 | **Simulador del flujo completo, fuera del repo** (scratchpad del dev): tres ventanas — surtidor (`/almacen/surtir`), checadora (`/almacen/checar`) y simulador (recorrido, botón de Facturación, hoja de códigos e impresora) — con las pantallas reales del view local y todo `/api` contestado en el navegador (websockets cerrados; nada llega a la API). Las reglas del checado se copiaron de `checado.service.ts` para imitarlo. Prueba automática de punta a punta: surtir 7 renglones con carreta → el checado dice que espera a Facturación → Facturación (simulada) → checar con un código ajeno, uno que sobra y dos cajas P → terminar → 3 trabajos a la impresora, cada uno junto a su etiqueta amarilla. Hallazgo: **Surtir con un solo almacén y una cuenta sin almacén asignado dice «Elige tu almacén» y no muestra con qué elegirlo** (el selector sólo sale con 2 o más y no toma el único, como sí hace Checar en `almacen-checar.component.ts:498`); no se tocó |
| 2026-12-14 | **Surtir con un solo almacén ya no pide «Elige tu almacén» sin selector** (`bb3cae099`, GP.ST.1): sin almacén guardado ni uno de la cuenta que coincida, toma el único, igual que Checar. Con 2 o más sigue pidiendo elegir (la prueba negativa existente no cambió). Spec de Surtir 159/159; se agregó un `it.each` de 2 casos que sale rojo sin el arreglo (ley 16: prueba nueva, ninguna existente cambió). `check:pantalla almacen`: 0 nuevas. Mirado en local con `/api` simulado (view reiniciado, cuenta sin almacén, un almacén): sale «Padre Hidalgo» arriba y la lista de Telemarketing con su «Tomar», sin «Elige tu almacén». No mirado en prod con una cuenta real |
| 2026-12-14 | **El recorrido de un pedido de Telemarketing por las ocho pantallas de Kepler, leído en el ODS** (§10, para el PM). Se hizo en el Kepler vivo de la 01, no en uno de pruebas, y la factura quedó timbrada: cancelarla lo decide Facturación. Lectura en sólo lectura, con el `system_identifier` de prod verificado, del pedido, su `U-D-41` y su `U-D-08`. Nuevo: el chofer está en `kdm1.c84`; las cantidades por etapa (`kdm2.c51`–`c54`) van en la presentación; los responsables son claves de Kepler. Todo indica que la guía nace en la asignación de transporte (P-GP.9), pero falta una foto antes y después para atribuir cada columna a su pantalla. Sin código. Abre D-K1–D-K4 para Edgar |
| 2026-12-14 | **GP.ST.9 conectado en local, sin commit, y ficha §12 para Edgar.** «Sí» de Edgar a conectar la etiqueta amarilla, transmitido de palabra por el dev, sin texto escrito. En Checar (`almacen-checar.component.ts`): «Papel de etiquetas» por equipo (rollo de 3, amarillo 55 × 25 o 60 × 29; se recuerda en el navegador y lo que no se reconoce vuelve al rollo de 3); cerrar caja P, terminar y reimprimir mandan la amarilla con `bultoDeCajaP` / `bultoDeCerrada`; si no imprime, el aviso sugiere el rollo de 3. Además, el bloque de cantidad quedó como un grupo con rótulo y dice cuándo está armado («La próxima lectura cuenta 5 iguales»). Pruebas de Checar: 26 de 26 en verde sin cambiar ninguna; **faltan las del papel amarillo**. **No mirado**: el view local no compila por un export duplicado de otra sesión (`SIN_UNIDAD`, `libs/contracts/src/index.ts`). Al revisarlo con el dev salieron dos cambios de regla que mueven cuándo y con qué número se imprime: el «n/N» debe contar las cajas P y la caja se reconoce por la unidad del pedido → **§12, mediana, espera el «sí»**; GP.ST.9 no se commitea antes |
| 2026-12-14 | **GP.ST.14 y GP.ST.15 construidos en local, con GP.ST.9** («sí» de Edgar de palabra, D-T17 a; §12). Servidor (`checado.service.ts`): `unidadDeLectura` cuenta como caja la pieza de un renglón pedido en CJA/BTO/CUB mientras falte una caja completa, con la excepción `sueltas` («Va suelta»); `como_cajas` se sigue aceptando. `etiquetasCJ(…, cajasP)` y `etiquetasPEnPedido` dan una sola cuenta de bultos («1/12 … 10/12», las cajas P al final «11/12»). Cerrar la caja P ya no la etiqueta: `label_printed_at` lo pone terminar, que devuelve `etiquetas_p` (campos nuevos opcionales en el contrato; el código de barras no cambia). Pantalla: sin «Son cajas cerradas»; todo se imprime en una sola tanda al terminar, en el papel del equipo; la caja P dice «3/3 · P1» (rollo de 3) o «3/3» y «PAQUETERÍA P1» (amarilla). Pruebas: servidor 38 (15 nuevas, dos mutaciones en rojo), pantalla y etiquetas 63 (7 nuevas, dos mutaciones en rojo); tipos de plantilla en verde; `check:pantalla almacen` 123 → 123, 0 nuevas. Etiqueta amarilla pintada con el peor caso («120/120», «PAQUETERÍA P12») en los dos rollos: nada se sale. **Ley 16: se cambiaron dos pruebas que ya existían** en `almacen-checar.component.spec.ts`, porque probaban la regla vieja («son cajas» y «cerrar la caja P imprime»). **No mirado**: ni la pantalla (el view local no compila por un export duplicado de otra sesión), ni contra base real, ni impreso en la TSC; el simulador del dev (fuera del repo) copia las reglas viejas del checado |

---

## 9. Etiquetas, carretas libres y acomodo en el camión (pedido de Telemarketing, 2026-12-12)

> Ficha para Edgar. **Tamaño: grande** (§A.5): cinco papeles (surtidor, checadora, quien carga, coordinador de
> embarques, chofer), una vista nueva en C0 y una pantalla nueva. Sólo GP.ST.7 y GP.ST.8 se construyeron (chicos,
> sin servidor nuevo); **lo demás espera el «sí»**. Maqueta: `GP-ST-etiquetas-y-acomodo.html` (en el equipo del
> dev, todavía fuera del repo).

**Lo que pidió Telemarketing**, en sus palabras: carritos y carretas con número, y que al surtidor se le diga
cuáles están libres · que al checar una bolsa, una paquetería o un bulto **salga su etiqueta sola** · que la
paquetería (varios paquetes sueltos empacados en una caja) **se pueda escanear para ver qué lleva** · que el camión
se cargue en el orden de la ruta: **el primer cliente, pegado a la puerta (se carga al último); el último, al fondo
(se carga primero)** · los papeles separados, para pulirlos uno por uno.

| Item | Qué | Capas | Depende de | Estado |
|---|---|---|---|---|
| **GP.ST.7** | Carretas y carritos **libres** al pedir la carreta en Surtir | C3 | GP.11.5 | 🧪 local |
| **GP.ST.8** | La **etiqueta del bulto** en el rollo amarillo (55 × 25 / 60 × 29) | C3 (papel) | — | 🧪 local, sin conectar |
| **GP.ST.9** | La etiqueta sale **sola al cerrar** la bolsa, la paquetería o el bulto en el checado. Desde §12 (D-T17 a): todas salen al terminar, en el papel de cada equipo | C2→C3 | GP.ST.8, D-T12 | 🧪 local |
| **GP.ST.10** | **Unidad y parada** de cada pedido abierto: `kdm1.c83` (unidad) y la ruta del domicilio de entrega (`kdm1.c10` + `c85` → `kdudent.c13`) con su orden en `kdm_rutas2.c4` (`ERP_KEPLER.md`, tabla de la guía). Hoy el orden sólo existe ya embarcado (`analytics.erp_shipment_stops.orden_visita`) | C0→C2 | D-T10, D-T11 | 🧪 local 2026-12-14: vista `analytics.erp_order_stops` (mig. `20261214155939`, sin aplicar) y `paradasDePedidos`. Simulada en base local (99 de 99 paradas = su embarque, sintéticos). ⚠️ NO MEDIDO contra el testigo en prod, y **riesgo D1:** el Surtido pone `c83` en 0 y el checado lo vacía, así que antes de embarcar casi ningún pedido trae unidad |
| **GP.ST.11** | **Ver qué lleva una paquetería** escaneando su etiqueta: los escaneos del checado ya guardan producto, unidad y cantidad por paquete (`commercial.check_scans`); falta el endpoint por código y la pantalla | C2→C3 | GP.ST.9, D-T13 | 🧪 local 2026-12-14: `GET /almacen/bulto/contenido` (ALMACEN_EMBARQUE_GESTIONAR o ALMACEN_CHECADO_GESTIONAR, sólo lee) da pedido, etiqueta «n/N», dónde está (posición o unidad y estiba) y qué lleva; regla pura `contenidoDeBulto`. En /almacen/embarque, modo «Ver un bulto». 📏 8 + 7 pruebas (5 rojas a propósito); check:pantalla 0 nuevas. Sin base real ni validación visual |
| **GP.ST.12** | **Plan de carga**: los bultos de la unidad en el orden inverso de las paradas (1.º en cargarse = última parada), con lo pendiente a la vista; el escaneo de carga es GP.ST.6 / GP.15.3 | C1→C3 | GP.ST.10, D-T6 | 🧪 local 2026-12-14 (C1–C2): `planDeCarga` (regla pura, 13 pruebas, 6 rotas a propósito) + `GET /reparto/embarque-ruta/plan-de-carga`. Sin pantalla. Depende de D1 (la unidad) |
| **GP.ST.13** | **Los papeles**: quien carga no tiene rol en la Suite, y el puesto de checador no tiene personas (`MATRIZ_ACCESOS.md`) | C4 (permisos) | — | 🧪 local 2026-12-14: mig `20261214235847` (sólo datos, sin aplicar): rol `cargador` (`ALMACEN_EMBARQUE_GESTIONAR` + `SERVICIO_REPORTAR`, sin checar ni surtir) con alcance a su sucursal y zona, puesto `cargador_unidades` bajo Embarques **sin personas** (las asigna RH), y la clave a `encargado_bodega` (GP.15.4; `almacenista` y `coordinador_embarques` la reciben en `20261214155909`). `checador` ya tiene Checar y la API de «Ver un bulto», pero **no la pantalla** (está dentro de /almacen/embarque): decisión. 7 pruebas en base local (3 negativas), 3 mutantes en rojo. ⚠️ Sólo datos: aplicarla antes del merge. NO MEDIDO en prod; `MATRIZ_ACCESOS.md` sin regenerar (lee prod) |

**Rebanadas** (cada una probada y simulada antes de que la use una persona, §A.3b): R1 GP.ST.10 (vista de unidad
y parada, arbitrada contra la guía de reparto ya embarcada) → R2 GP.ST.9 + GP.ST.8 en el checado → R3 GP.ST.11 →
R4 GP.ST.12. GP.ST.7 puede ir sola, antes.

**Decisiones**

| # | Decisión | Opciones | Recomendación | Quién |
|---|---|---|---|---|
| **D-T10** | ¿Cuándo queda fija la unidad de un pedido? | a) la que trae Kepler al autorizar (`c83`) · b) la pone Embarques al armar el camión | **a)** como punto de partida, y Embarques la cambia: es lo que Kepler ya hace | Coordinación de embarques |
| **D-T11** | ¿El chofer sigue el orden de visita de Kepler (`kdm_rutas2.c4`)? | sí · lo reordena Embarques por día | Medirlo contra rutas ya entregadas antes de decidir | Logística |
| **D-T12** | El checado sólo recibe lo surtido **en la Suite**; Telemarketing surte en Kepler | a) checar también lo que Kepler marcó SURTIDO · b) esperar a que todo se surta en la Suite | **a)**: sin eso, GP.ST.9 no tiene a quién etiquetar | Edgar (dueño de GP.4) |
| **D-T13** | ¿Quién puede ver qué lleva una paquetería? | almacén y embarques · también el chofer y el cliente (liga pública) | **Almacén y embarques, dentro de la Suite**: una liga pública necesita un QR de ≥ 11 mm que no cabe en 55 × 25 junto a las barras | Edgar |
| **D-T14** | ¿La hoja carta de GP.ST.4 sigue? | además de la etiqueta · se reemplaza por el número de carreta (GP.11) y la etiqueta del bulto | **Se reemplaza**: Telemarketing aclaró que quiere carretas con número y saber cuáles están libres, no una hoja por pedido | PM |
| **D-T15** | ¿Rollo amarillo (el de ubicaciones) o uno blanco para los bultos? | amarillo · blanco | Amarillo para la prueba (ya está en la TSC); que lo decida el dueño de piso después de imprimir la hoja de prueba | Dueño de piso |
| **D-T16** | ¿Una bolsa (BOL) lleva su propia etiqueta? Hoy el servidor sólo cierra CJA, BTO y CUB: la bolsa va a la caja P con la paquetería | va a la paquetería (como hoy) · lleva la suya, como un bulto | Preguntar a Telemarketing y al dueño de piso con un caso real: una bolsa de 1 kg cabe en la caja P; una de 25 kg, no | Telemarketing y dueño de piso |

**Lo que no se midió:** la hoja de prueba no se ha impreso en la TSC ni leído con la pistola y un celular de piso;
cuántas carretas y carritos hay dados de alta hoy en Padre Hidalgo (prod sin conexión desde el 2026-12-13); si
`kdm1.c83` viene lleno en los pedidos de Telemarketing al autorizar.

---

## 10. Cómo se hace hoy en Kepler, de punta a punta (recorrido del 2026-12-14)

> Para el PM. Contexto para escribir en Kepler (ADR-117, GP.12): **no propone nada nuevo**. Agrega evidencia a
> GP.12.0a y a dos preguntas abiertas, **P-GP.9** (asignación de transporte) y **P-GP.11** (responsables).

**Qué se hizo:** Desarrollo recorrió un pedido de Telemarketing de una caja por las ocho pantallas de Kepler en
Padre Hidalgo, de las 12:13 a las 12:33. Se tomó una captura de cada pantalla y de cada confirmación. Después se leyó
el resultado en el ODS de prod, en sólo lectura (`system_identifier` verificado): el pedido (`U-D-40`), su salida
(`U-D-41`) y su factura (`U-D-08`).

⚠️ **Se hizo en el Kepler vivo de la 01, no en uno de pruebas.** La salida movió inventario y la factura quedó
timbrada. Cancelarla y regresar el inventario lo decide Facturación. Es el riesgo que GP.12.2 evita al exigir un
Kepler de pruebas.

| # | Pantalla de Kepler | Queda | Quién lo hace hoy en la Suite | ADR-117 |
|---|---|---|---|---|
| 1 | Alta de pedido | `U-D-40` CREADO | La cotización, con `kepler-pedido-tlmk-sink.adapter.ts` | ya escribe |
| 2 | Autorizar (dentro del límite) | AUTORIZADO (`kdm1.c11`) | El panel de Crédito; el motor GP.A.3 🔨 | enmienda del 2026-11-20 |
| 3 | Estatus Surtido | SURTIDO | Surtir, sólo en la Suite | GP.12.1 + GP.12.2 ⬜ |
| 4 | Estatus Checado | CHECADO | Checar | GP.12.4 ⬜ |
| 5 | Estatus Embarque | EMBARCADO, `c43 = A` | — | GP.12.5 ⬜ |
| 6 | Asignación de transporte | unidad, chofer y guía | — | **P-GP.9** |
| 7 | Salida por Embarque | `U-D-41`, saca inventario; `c43 = F` | — | sigue en Kepler (D26) |
| 8 | Factura CFDI | `U-D-08`, con la `U-D-41` como documento previo | — | sigue en Kepler (D26) |

**Lo que dice el ODS sobre el pedido ya cerrado.** Cada valor se buscó por su contenido en la fila:

| Dato en pantalla | Columna | Nota |
|---|---|---|
| Unidad de transporte | `kdm1.c83` | La «unidad» de D-T10 |
| **Chofer** | **`kdm1.c84`** | **Nuevo.** GP.12.0a sólo sabía que se pone en `'0'` al surtir |
| Guía de embarque | `kdm1.c86` | El mismo número en la `U-D-41` |
| Responsable de surtido / checado / embarque | `kdm1.c100` / `c102` / `c103` | **Claves de dos dígitos del catálogo de Kepler**, no personas de la Suite (P-GP.11). La `U-D-41` las copia en `c80`–`c82` |
| Quien capturó | `kdm1.c67` | NO MEDIDO: no se sabe si es el usuario de Kepler o la licencia |
| Hora de la última captura de estatus | `kdm1.c69` | Quedó con la hora del embarque, 12:21. La asignación (12:23) y la salida (12:25) no la movieron |
| Ubicación de surtido / checado / embarque | `kdm2.c59` / `c60` / `c61` | Como en GP.12.0a |
| Cantidad pedida / surtida / checada / embarcada | `kdm2.c51` / `c52` / `c53` / `c54` | **En la presentación** (`c55`, aquí CJA), no en la base (`c9`, aquí 8 PZA) |
| Ruta | — | No está en el documento: vive en la asignación (`kdm_rutas*`) |
| Documento de origen | `U-D-41` `c36`–`c39` → el pedido; `U-D-08` `c36`–`c39` → la `U-D-41` | La cadena pedido → salida → factura |
| Saldo | `U-D-08.c42` | El cargo al cliente vive en la factura; el pedido queda con saldo 0 |

**Lo que cambia para el plan:**
- **P-GP.9.** La guía ya existía antes de dar la salida: en la captura de las 12:24 la pantalla de salida la trae
  llena antes de guardar. Por eso todo indica que **la escribe la Asignación de transporte**, junto con la unidad
  (`c83`) y el chofer (`c84`), y que la salida sólo la copia.
  - Con un solo caso ya cerrado no se puede atribuir cada columna a su pantalla. Confirmarlo pide una foto antes y
    después de la asignación, como en GP.12.0a.
- **GP.12.0e.** El permiso de `UPDATE` sobre `c83`–`c85` incluye el chofer (`c84`), y `c86` (la guía) queda fuera a
  propósito. Las dos cosas siguen bien mientras la asignación de transporte siga en Kepler.
- **Cantidades.** Cuando la Suite escriba `c52`–`c54`, va **en la presentación del renglón** (`c55`), como ya decía
  GP.12.1.

**Las decisiones que abre (D-K1 a D-K4)** están en la ficha de §11.

---

## 11. Ficha para Edgar — la Suite escribe en Kepler el estatus del pedido de Telemarketing (GP.12)

> **Espera tu firma.** Es **grande**, así que no se escribe código antes del «sí». ADR-117 ya decidió *qué* se escribe; esta
> ficha pide abrir *el cómo* y firmar D-K1 a D-K4. Evidencia: plan de GP §2.2 (GP.12.0a) y §10 de este anexo.

```
FICHA: GP.12 — el estatus del pedido de Telemarketing en Kepler lo escribe la Suite
1. Acto:       que Kepler quede en SURTIDO, CHECADO o EMBARCADO cuando esa etapa termina en la Suite, sin recaptura
2. Quién:      surtidor y checadora de Padre Hidalgo (piso; celular o PC con pistola) · Facturación, que da la salida
               y la factura en Kepler · Crédito, indirecto. Cuántas personas: NO MEDIDO (falta contar los puestos en la 01)
3. Cuándo:     sin fecha. Primero la copia de Kepler (D-K2), luego el piloto en la 01. No es un evento con gente a la vez
4. Tamaño:     GRANDE. Escribe en Kepler, lo usan tres papeles o más y maneja cantidades e importes
5. Datos:      columnas por etapa medidas en prod (71 cambios de estatus, 2026-11-19) y en un recorrido de punta a punta
               (2026-12-14). La cantidad de cada etapa (kdm2.c51–c54) va EN LA PRESENTACIÓN (c55), y su equivalente
               en la base es c9 con el factor c58. El importe lo calcula totalesCotizacion: 2,889 de 2,890 pedidos
               embarcados al centavo. Testigo: la fila que Kepler deja cuando lo captura una persona
6. Heredado:   ADR-086, enmendado por ADR-117 · el carril kepler_push con interruptor por sucursal (PQ.110 y GP.A.2
               ya lo usan) · los permisos de GP.12.0e, escritos y sin aplicar · «Por capturar en Kepler», que pasa
               a ser la bandeja de lo no escrito (GP.12.3) · Checar abre sólo con SURTIDO en Kepler (GP.13.1) ·
               personas capturando el mismo pedido en Kepler: la Suite repite en el WHERE el estatus que leyó; si no
               coincide, no pisa y va a la bandeja
7. Decisiones: D-K1 a D-K4 (abajo). No resuelve: la salida por embarque ni la factura (siguen en Kepler, D26) ·
               el costo kdm2.c62/c63 y kdm1.c30/c63/c88, que se imitan sin saber qué significan · cancelar la
               factura de prueba del 14-dic (Facturación)
8. Rebanadas:  R1 SURTIDO sin diferencias, en la 01, para un surtidor. Facturación confirma en Kepler que no recapturó
               R2 SURTIDO con diferencias: borra los renglones en cero, renumera y recalcula el importe (D27)
               R3 CHECADO (GP.12.4 + GP.13.1)
               R4 EMBARCADO (GP.12.5; depende de GP.14 y GP.15)
9. Pruebas:    el armador puro (pedido + surtido → columnas), con mutantes en rojo · contra la copia: interruptor
               apagado → no escribe (prueba negativa) · doble envío → una sola escritura · alguien lo movió en Kepler
               → 0 filas y bandeja · sucursal sin permiso → se niega · fila escrita por la Suite = fila que deja
               Kepler, columna por columna · escala: un día de pedidos de la 01. Simulacro: sin fecha; con un
               surtidor real sobre la copia, después de D-K2
```

| # | Decisión | Opciones | Recomendación | Por qué |
|---|---|---|---|---|
| **D-K1** | ¿Se abre E3, primera parte (GP.12.1 + GP.12.2)? | a) sí, sólo R1 · b) esperar | **a)** | Es la única rebanada que no mueve dinero ni borra renglones; lo demás ya está medido y firmado |
| **D-K2** | ¿Contra qué Kepler se prueba antes de la 01? | a) una copia de `md_01` levantada por Sistemas · b) ensayo con ROLLBACK en el vivo, como GP.A.2 | **a)** | El recorrido del 14-dic acabó en el vivo y dejó una factura timbrada. Con escritura en sitio y borrado de renglones, un ROLLBACK no prueba lo que pasa después del COMMIT |
| **D-K3** | ¿Quién figura como responsable (`kdm1.c100`/`c102`/`c103`) cuando escribe la Suite? (P-GP.11) | a) la clave de Kepler de la persona que surtió o checó · b) una clave fija «SUITE» | **a)** | Kepler ya lleva la cuenta por persona en claves de dos dígitos, y con b) se pierde quién lo hizo. Pide el catálogo de responsables de la 01 y el puente persona → clave |
| **D-K4** | ¿La asignación de transporte (unidad, chofer y guía) se queda en Kepler? (P-GP.9) | a) sí, por ahora · b) la hace la Suite y la escribe | **a)** | Todo indica que la guía nace ahí y que la salida, que sigue en Kepler, la copia. Moverla es otra escritura y otra decisión |

**Antes de R1 hace falta:** tu «sí» a D-K1 y D-K2 · que el PM corra los permisos de GP.12.0e · la copia de Kepler (D-K2) ·
y para D-K3, el catálogo de responsables de la 01.

### 11.1 Actualización del 2026-12-14 — lo que queda de GP.12 (R1, R2 y la bandeja GP.12.3)

> **Para firmar por escrito.** El dev transmitió de palabra tu «sí» a todo el frente de embarque. Con ese «sí», R3
> (CHECADO, GP.12.4) y R4 (EMBARCADO, GP.12.5) se construyeron y van en el PR #774. **Las dos nacen con el interruptor
> apagado y no se ha escrito nada en Kepler.** Esta actualización pide la misma firma, por escrito, para lo que falta.

**Lo que ya está y no se repite:**
- El patrón de escritura: una regla pura que decide y arma las sentencias, y un adaptador común
  (`KeplerPedidoEstatusBase`).
- Cada escritura bloquea el pedido con `FOR UPDATE NOWAIT`, revisa los permisos por columna y exige que cada sentencia
  afecte exactamente las filas esperadas: si no, todo se deshace.
- La bandeja va por pedido, con interruptor y tope diario por sucursal (`pasadaDeBandeja`), y la regla de qué hacer con
  cada resultado (escrito, rechazado, en duda, reintento).
- La simulación por papeles de punta a punta: 10/10 contra Postgres real.

**Lo que se construye ahora, con el mismo patrón:**

| Rebanada | Qué escribe (plan §2.2, medido el 2026-11-19) | Interruptor |
|---|---|---|
| **R1 · GP.12.1 + GP.12.2** — SURTIDO sin diferencias | `kdm1.c11` = SURTIDO, `c69` = hora. `kdm2.c52` = `c56` (la cantidad vigente, en la presentación `c55`; es lo que hoy copia «Estatus Surtido», 45,320 de 45,551 renglones). Sólo si todos los renglones se surtieron completos y sin motivo. No recalcula ni borra nada | `surtido_pedido`, apagado, 01, tope 1 |
| **R2** — SURTIDO con diferencias (D27, segundo tiempo) | Lo de R1, más la surtida real por renglón. Los renglones en cero se borran y los demás se renumeran (`c7`). Se recalculan `c13`–`c16` y `c42` con `totalesCotizacion` (GP.12.0d: 509 de 509 con diferencia, al centavo) | `surtido_pedido_diferencias`, **otro** interruptor, apagado |
| **GP.12.3** — la bandeja | «Por capturar en Kepler» pasa a ser **una sola bandeja** de lo que la Suite no pudo escribir (SURTIDO, CHECADO y EMBARCADO), con su motivo y «Reintentar». Ley 9: no tres bandejas | — |

**Lo que decido como herramienta (se anuncia, no se pregunta):**
- **D-K2:** mientras no exista la copia de `md_01`, el ensayo corre con ROLLBACK sobre tablas temporales (como
  GP.12.4) y sólo con `KEPLER_ENSAYO=1`. Nada se enciende sin la copia o sin tu firma.
- **D-K3:** hasta tener el catálogo de responsables, la Suite **no escribe** `c67`, `c100`, `c102` ni `c103`. Es lo
  mismo que hacen R3 y R4: lo que no tiene puente no se inventa.
- **D-K4:** el transporte se queda en Kepler.
- Las columnas sin decodificar (`kdm1.c30`, `c63`, `c83`/`c84`, `c88`; `kdm2.c59`, `c62`/`c63`) **no se imitan**:
  se quedan como están. Si Facturación ve una diferencia contra lo que deja Kepler a mano, se agrega con su prueba.

**Lo que NO entra, con su porqué:**
- **CHECADO y EMBARCADO con diferencias.** Un cambio de unidad en el checado es borrar el renglón y volver a crearlo
  (§2.2), y el renglón nuevo trae columnas sin decodificar. Hace falta otra foto antes/después.
- **`c61` (estiba), `c85` (domicilio) y `c103` en EMBARCADO.** No se conoce el formato de `c61`, falta el puente a
  `kdudent` para `c85`, y `c103` es P-GP.11.

**Para firmar:** D-K1 (abrir R1) · R2 con su interruptor aparte · D-K3 con el catálogo de responsables de la 01, o la
clave fija · que el PM corra GP.12.0e.

---

## 12. Ficha para Edgar — el checado cuenta todos los bultos y reconoce la caja por el pedido (GP.ST.14, GP.ST.15)

> **«Sí» de Edgar el 2026-12-14**, transmitido de palabra por el dev, con **D-T17 opción a**. D-T18 y D-T19 no se
> firmaron aparte: se construyó con lo recomendado (la caja P sigue por triplicado; un pedido en piezas sale suelto).
> Es **mediana**: cambia dos reglas del checado que ya leen la checadora, quien carga y el chofer, y
> decide a qué bulto va cada cantidad. Sale de revisar con el dev la conexión de la etiqueta amarilla (GP.ST.9, con
> «sí» de palabra para conectarla), y las dos cambian *cuándo* y *con qué número* se imprime. Por eso van juntas y
> GP.ST.9 no se commitea hasta que firmes. Sin código todavía.

**Lo que pasa hoy** (`libs/commercial/src/lib/commercial-picking/checado.service.ts`):

- **Dos numeraciones en el mismo pedido.** Lo cerrado (CJA, BTO, CUB; `UNIDADES_CERRADAS` en `kdii-codigo.ts`) sale
  «1/10 … 10/10» al terminar (`etiquetasCJ`, decisión del 2026-10-08 en GP.4). La paquetería —paquetes, bolsas y
  piezas sueltas— va a la caja P y se etiqueta **al cerrarla**, a media revisión, como «P1», «P2», por triplicado.
  Un pedido de 10 cajas y 2 cajas P lleva 12 bultos, pero las etiquetas dicen «de 10»: quien carga cuenta 10.
- **La caja sin código propio depende de una casilla.** Si se escanea el código de la caja, el servidor ya sabe que
  es caja. Si la caja no lo trae, la checadora escanea la pieza de adentro y, si no marca «Son cajas cerradas»
  (`como_cajas`), se cuenta 1 pieza y va a la caja P.

**Lo que se propone**

| Item | Qué | Capas |
|---|---|---|
| **GP.ST.14** | «n/N» cuenta **todos** los bultos: N = cerradas + cajas P. Las cerradas primero; las de paquetería al final, con su marca: «11/12 · P1». El código de barras no cambia (`codigoEtiqueta`, tipo + número propio): hoy nadie lo vuelve a leer | C1 (`etiquetasCJ` y el cierre) → C3 (impresión) |
| **GP.ST.15** | **La unidad del pedido decide si es caja.** Al escanear la pieza de un renglón pedido en CJA, BTO o CUB, mientras falte al menos una caja completa se cuenta 1 caja cerrada; lo que no completa una caja va suelto a la caja P. Pedido en PAQ, BOL o PZA: suelto, como hoy. La casilla «Son cajas cerradas» se quita y queda la excepción «Esta va suelta» | C1 (`escanear`) → C3 (el bloque de cantidad) |

```
FICHA: GP.ST.14 + GP.ST.15 — el checado cuenta todos los bultos y reconoce la caja por la unidad del pedido
1. Acto:       que cada bulto de un pedido diga «n de N» con N = todos sus bultos, sin que la checadora marque si es caja
2. Quién:      checadora de Padre Hidalgo (PC con pistola) · quien carga y el chofer, que cuentan los bultos ·
               cuántas personas: NO MEDIDO
3. Cuándo:     antes de que salgan pedidos de Telemarketing con la etiqueta amarilla (GP.ST.9). Sin evento con gente
4. Tamaño:     MEDIANO. Dos papeles o más leen la etiqueta; decide a qué bulto va cada cantidad; cambia una regla
               de GP.4 que ya existe
5. Datos:      no hay tabla ni columna nueva. Lo que se lee ya está en order_check_lines (unidad_pedida, unidad_mayor,
               factor_mayor), check_scans y check_packages. Testigo: lo que hay físicamente en la mesa del checado
6. Heredado:   etiquetasCJ (numeración 1/N) · el cierre de la caja P, que hoy imprime en el momento · el «sobra» del
               escaneo (lo que se pasa no se cuenta) · Deshacer, que ya existe y no deshace lo que va en una caja P
               cerrada · la etiqueta amarilla de GP.ST.8 (bultoDeCajaP, bultoDeCerrada), que ya pinta lo que le dan
7. Decisiones: D-T17 a D-T19 (abajo). No resuelve: la bolsa como bulto propio (D-T16) · la parada y la unidad en la
               etiqueta (GP.ST.10)
8. Rebanadas:  R1 GP.ST.15 en el servidor y la pantalla: la caja se reconoce sola; la numeración sigue como hoy
               R2 GP.ST.14: numeración única y el momento de imprimir (D-T17)
               R3 GP.ST.9 encima: el papel amarillo por equipo, ya escrito y sin commit
9. Pruebas:    regla pura del servidor, con mutantes en rojo: pedido 2 CJA + pieza escaneada → 1 CJA · pedido
               2 CJA con 1 caja ya contada y 10 piezas por checar → suelta · pedido en PAQ → suelto · «Esta va
               suelta» → suelto aunque el pedido sea en cajas · 10 cerradas + 2 cajas P → 1/12 … 12/12 · sin cajas
               P → 1/10 igual que hoy (negativa) · las barras no cambian. Contra la base local con el servicio real:
               un pedido completo de punta a punta. Simulacro: el simulador de tres ventanas del dev (§8, 2026-12-13)
               con un pedido de 10 cajas, paquetes y piezas, antes de que lo use una checadora
```

| # | Decisión | Opciones | Recomendación | Por qué |
|---|---|---|---|---|
| **D-T17** | ¿Cuándo se imprime la etiqueta de la caja P, si su número depende del total? | a) todas juntas al terminar; al cerrar la caja P sólo se registra lo que lleva · b) al cerrarla sale «P1» y al terminar otra con «11/12» | **a)** | El total sólo se sabe al terminar, y las cerradas ya se imprimen ahí. b) imprime doble. Lo malo de a): con dos cajas P en la mesa, quedan sin etiqueta un rato |
| **D-T18** | En el papel amarillo, ¿la caja P lleva 3 etiquetas (dos en la caja, una en la hoja del pedido, como el rollo de 3) o una? | 3 · 1 | **Preguntar al dueño de piso** con la hoja de prueba impresa en la TSC (D-T15) | Hoy se copió el triplicado; si la amarilla es una por bulto, sobran dos hojas por caja P |
| **D-T19** | Pedido en piezas que justo completa cajas enteras (384 PZA = 2 CJA): ¿caja o suelto? | a) suelto: manda la unidad del pedido · b) caja, si la cantidad es múltiplo exacto | **a)** | Es lo que pidió el dev (manda la unidad del pedido). b) adivina por la cantidad, y se puede abrir después si la checadora lo pide |

**Lo que no se midió:** cuántas veces la checadora usa hoy «Son cajas cerradas» o una cantidad mayor a 1 (se lee en
`commercial.check_scans` en sólo lectura, con permiso); cuántos pedidos de Telemarketing se piden en CJA contra PAQ o PZA;
si en la 01 hay cajas que traen su propio código de barras dado de alta en Kepler.

## 13. Ficha para Edgar — surtir aguanta los cortes de señal (GP.ST.16)

> **«Sí» de Edgar el 2026-12-15**, transmitido de palabra por el dev, con **D-T20 a)** y **D-T21 a)**. Pedido del dev ese
> mismo día: el surtidor camina por la bodega y la señal se corta unos segundos. Es **mediana**: un solo papel, pero
> escribe cantidades (método §A.5).
>
> **Lo que cambió al construir:** la cola vive en `localStorage`, no en IndexedDB: son pocos renglones, la pantalla ya
> guardaba ahí lo de preventa y también sobrevive a cerrar la pestaña. Y la cola sólo hizo falta en Telemarketing: el
> pedido de Sucursal (preventa) ya guardaba lo marcado en el equipo y lo manda todo al terminar.

**Lo que pasa hoy** (`apps/view/src/app/modules/almacen/pages/almacen-surtir.component.ts`):

- Cada renglón se guarda al marcarlo (`marcar` → `api.pick`). Sin señal, sale «No se guardó. Vuelve a intentar.» y lo
  marcado **se pierde**: el surtidor tiene que acordarse y volver a marcarlo.
- La banda de «Sin conexión» dice *«Lo que marques no se va a guardar hasta que vuelva la señal»*: **promete un
  reintento que no existe** (ley 12). Se corrige con este item.
- El servidor guarda la cantidad como valor fijo (`qty_picked` en `picking.service.ts`), no como suma: reenviar el mismo
  renglón no duplica. El reintento es seguro sin cambiar C1 ni C2.

| | |
|---|---|
| **Acto** | Lo que el surtidor marca sin señal se guarda solo cuando vuelve |
| **Quién** | Surtidor, en el teléfono o la terminal, caminando por la bodega |
| **Capas** | C3 toca (cola en el equipo) · C1/C2 sólo leen (el endpoint ya aguanta el reintento) · C0 y C4 no aplican |
| **Plan** | Una cola por renglón en IndexedDB que guarda sólo la última cantidad. Se reintenta al volver la señal y cada pocos segundos. Cada renglón muestra «pendiente de enviar» y la banda dice cuántos faltan. «Terminar surtido» se bloquea mientras queden pendientes |
| **Fuera** | Tomar un pedido y terminar el surtido siguen pidiendo señal: reparten trabajo entre personas y ahí chocarían. Checar y cargar, después y aparte |
| **Pruebas** | Unitarias de la cola: corte, reintento, dos cambios al mismo renglón (gana el último), cerrar con pendientes, 409 al volver. Simulacro en el navegador con la red apagada a mitad de un surtido |
| **Riesgo** | Sin señal, el surtido se canceló o lo tomó otro. Al volver, el 409 avisa qué renglones no entraron; nada se descarta en silencio |

| | Pregunta | Opciones | Recomiendo |
|---|---|---|---|
| **D-T20** | Si cierra la pestaña o se apaga el equipo con pendientes, ¿se conservan? | a) sí, en IndexedDB · b) se pierden y se avisa | **a)** |
| **D-T21** | ¿Qué surtidos? | a) Telemarketing, preventa y sucursal (mismo guardado) · b) sólo Telemarketing | **a)** |

**Lo que no se midió:** cuántas veces falla hoy el guardado de un renglón por falta de red (se leería de la telemetría
de errores de la pantalla, en sólo lectura) y en qué sucursal pasa más.

## 14. Lo que falta para que la Suite escriba los estatus, y para checar y cargar con cortes de señal (2026-12-15)

> **Para Edgar.** El código de SURTIDO, CHECADO y EMBARCADO sin diferencias ya está en producción (#774 y #787), con los
> interruptores apagados de origen. Nunca se ha escrito un estatus en un Kepler real. §14.1 es el orden para encender lo que ya
> existe; §14.2 a §14.4 son fichas de lo que falta construir y **esperan tu «sí»**. Sin código.

### 14.1 Orden para encender, en la 01

| # | Paso | Quién | Se sabe que quedó porque… |
|---|---|---|---|
| 1 | Firma escrita de §11.1 (R1 y, aparte, R2: borra renglones) | Edgar | Está escrita en §11.1 |
| 2 | Correr `ops/prod/kepler-grants/gp120e_estatus_pedido.sql` | PM | La consulta «verificar» del archivo da verdadero. Comparado con el código el 2026-12-15: cubre todas las columnas que se escriben hoy. El `DELETE` en `kdm2` ya está desde D40, según el mismo archivo |
| 3 | Copia de `md_01` y los tres ensayos (`kepler-pedido-{surtido,checado,embarcado}.ensayo.spec.ts`, `KEPLER_ENSAYO=1`) | PM | Los tres corren y no se saltan |
| 4 | Confirmar en la base las cuatro migraciones del #787 | PM | Aparecen en `public.knex_migrations` |
| 5 | Avisar a Almacén y Facturación desde qué día **ya no se captura en Kepler** el estatus de esos pedidos | Edgar | Sin este paso, el aviso «ya están checados en Kepler sin haber pasado por aquí» sigue saliendo |
| 6 | Encender `surtido_pedido` con tope 1, y al día siguiente comparar el pedido en Kepler contra uno capturado a mano | Edgar | Mismo estatus, cantidades e importe |
| 7 | Encender `checado_pedido`; después `embarcado_pedido`, que exige que el CHECADO lo haya escrito la Suite | Edgar | Igual que el 6 |
| 8 | Subir el tope. `surtido_pedido_diferencias`, al final | Edgar | «Por capturar en Kepler» sin rechazos nuevos |

Para detenerlo se apaga el interruptor: lo pendiente espera en la bandeja y Facturación captura en Kepler como hoy.

### 14.2 GP.12.6 — Lo que no se pudo escribir se reintenta solo

- **Hoy:** la pasada corre cuando alguien termina un surtido, un checado o una carga, o da «Reintentar». Si Kepler no
  contesta en el último pedido del día, ese estatus espera hasta el siguiente, sin que nadie lo haya decidido.
- **Acto:** un estatus pendiente llega a Kepler sin que una persona haga nada. **Tamaño: mediano** (escribe en Kepler por
  un carril que ya existe; no cambia qué se escribe).
- **Plan:** un reloj cada 5 minutos que llama a las tres pasadas en orden (surtido, checado, embarcado). Sólo toca lo
  `pendiente`: lo rechazado y lo dudoso siguen pidiendo una persona. Respeta interruptor y tope, y el reclamo por fila ya
  impide que dos pasadas escriban lo mismo.
- **Pruebas:** con el interruptor apagado no llama a Kepler; dos relojes a la vez escriben una sola vez; Kepler caído y de vuelta.
- **Construido el 2026-12-18 por EVENTO, no por reloj** (regla de Edgar «ningún cron»): cada acto del almacén corre las tres
  pasadas en orden. Lo que falla en el último acto del día espera al primero del siguiente. Ver `[GP.12.6]` en el tracker.

### 14.3 GP.12.7 — Escribir también los pedidos con diferencias

- **Hoy se capturan a mano:** un renglón surtido en parte, y un checado o embarque con cambios.
- **Tamaño: grande** (escribe en Kepler, mueve importes y pueden borrarse o agregarse renglones).
- **Primero se mide.** Nadie ha visto qué deja Kepler en `c56`, `c9` y `c13` al surtir en parte. El medidor quedó hecho el
  2026-12-15: `database/scripts/foto-estatus-pedido.js` (sólo lee; 7 controles, 3 roturas a propósito detectadas). Se corre
  en horario de piso con la cuenta de sólo lectura: `--cada=5 --horas=3`. **No se ha corrido en producción.**
- **Rebanadas:** R2b surtido en parte → R3b checado con cantidad menor o en cero → R4b embarque igual → al final, agregar
  producto o cambiar de unidad, que en Kepler es borrar y volver a crear el renglón.
- **Permisos:** si la foto confirma que Kepler cambia `kdm2.c56`, `c9` o `c13`, hace falta otro GRANT: gp120e no los da.

### 14.4 GP.ST.17 y GP.ST.18 — Checar y cargar aguantan los cortes de señal

| | **GP.ST.17 · Checar** | **GP.ST.18 · Cargar la unidad** |
|---|---|---|
| **¿Reenviar duplica?** | **Sí.** Cada escaneo suma: si se guardó y sólo se perdió la respuesta, reenviarlo cuenta doble | No: el servidor contesta «ya cargado», con índice único por bulto vivo |
| **Plan** | C0: `commercial.check_scans` guarda una llave por escaneo, única. C2: una llave repetida devuelve lo ya guardado. C3: cola **en orden** con «por enviar», y no se termina con pendientes | Sólo C3: la misma cola en orden |
| **Lo difícil** | El servidor es quien dice «no va en este pedido» o «ya están todas». Sin señal, la checadora no lo sabe | Sin señal no se sabe si el bulto es de esa unidad |
| **Tamaño** | Mediano, con migración | Mediano |

| | Pregunta | Opciones | Recomiendo |
|---|---|---|---|
| **D-K5** | ¿Se construye GP.12.6 antes de subir el tope? | a) sí · b) después | **a)**: sin él, un corte de Kepler deja estatus detenidos |
| **D-T22** | Sin señal, ¿la checadora sigue escaneando? | a) sólo se guarda el escaneo que iba en camino y se espera la señal · b) sigue, y los errores salen al volver | **a)**: checar existe para encontrar el error con la caja en la mano; con b) aparecería cuando la caja ya se cerró |
| **D-T23** | Sin señal, ¿quien carga sigue? | igual que D-T22 | **a)**: un bulto en la unidad equivocada cuesta bajarlo |
| **D-T24** | ¿En qué orden? | a) GP.12.6, GP.ST.17, GP.ST.18, GP.12.7 · b) otro | **a)** |
