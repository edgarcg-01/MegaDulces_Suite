# Fase PQ · Anexo C — Calendario de compras: que ningún proveedor se quede rezagado

> Anexo de [`FASE_PQ_PEDIDO_VERDAD_Y_CIERRE.md`](FASE_PQ_PEDIDO_VERDAD_Y_CIERRE.md), frente **F2** (agenda de
> proveedores). Reemplaza el alcance de **PQ.3** y lo parte en **PQ.3.1–PQ.3.14**; absorbe la pestaña Ciclo
> de **PQ.4** y la fuente del aviso de **PQ.5**. Método: [`METODO_DE_TRABAJO.md`](../../METODO_DE_TRABAJO.md).
> Las decisiones de este anexo se numeran **DC1–DC64** para no confundirlas con las D del plan base.
> ⭐ **Revisión (PQ.3.9 y PQ.3.30): a quién le debemos la revisión de negocio, con qué números, y DC47–DC50: §10.21.**
> ⭐ **La ficha del lado venta (PQ.3.30), lo que se midió y DC51–DC52 (qué periodo y qué bloques salen ya): §10.22.**
> ⭐ **El plan de trabajo anual (PQ.3.11), a quién se le debe y qué acuerdos cuentan (DC53–DC54): §10.23.**
> ⭐ **La liga de los acuerdos de Mercadotecnia con su MKTN001 (PQ.3.10.2, DC55–DC56) y lo que le toca a MKT: §10.24.**
> ⭐ **Las visitas por WhatsApp (PQ.3.13): horario de visitas, ofrecer horarios y pedir visita (DC57–DC60): §10.25.**
> ⭐ **La invitación de Citas por correo y «agregar a mi calendario» (PQ.3.12, DC61–DC64), y la visita elegida por
> WhatsApp que también invita (PQ.3.12.1): §10.26.**
> ⭐ **Los contactos del proveedor en su ficha: ejecutivo, cobranza, Mercadotecnia y gerente (PQ.3.32, DC65–DC68): §10.27.**
> ⭐ **Varios ejecutivos por proveedor, cada uno con sus sucursales (PQ.3.33, DC69–DC72): §10.28.** Validadas por
> Edgar el 2026-12-14; R1 en código y con su prueba visual.
> ⭐ **Cómo se revisa (reglas por alcance: corporativo, zona o sucursal) y las visitas por WhatsApp: §10.**
> ⭐ **El apartado se llama «Proveedores» (DC32, 2026-11-24): Calendario · Citas · Revisión · Acuerdos · Listas de
> precios. Cómo quedó en el menú y qué apartado es cada item: §10.14.**
> ⭐ **Lo que sigue —la maqueta del 20-nov repartida en los apartados, el orden de construcción y la base de Citas— y
> Parámetros por proveedor a profundizar: §10.15.**
> ⭐ **Parámetros por proveedor, decidido el 2026-11-25 (manda el Calendario, mínimo pactado ≠ pedido típico, entrega y fill
> rate medidos, pestaña «Condiciones»): §10.16.**

```
OBJETIVO: sustituir la hoja «2026» del Excel de Compras (la brújula del equipo para no dejar
          proveedores rezagados) por un calendario en la Suite donde todos los proveedores tienen
          ciclo y el estado de cada uno sale de Kepler, no de un color puesto a mano.
MÉTRICA:  proveedores con compra en los últimos 12 meses y ciclo DEFINIDO por la gerencia de compras, HOY
          (2026-11-10): 0 de 356 (sin las 9 claves de sucursal propia; la Suite no tiene captura de
          ciclo usada: 0 manuales).
          → META: 356 de 356 (DC5: todos entran en ciclo) y la hoja 2026 deja de usarse.
CAPA TOPE: C3 (pantalla Compras › Proveedores › Calendario; hasta el 2026-11-25, Compras › Calendario de compras)
ÁREA:      Compras (operan) · Dirección (consulta) · sucursales (compras locales)
DUEÑO:     Francisco (negocio)
ESTADO:    🔨 — PQ.3.1–PQ.3.6 🧪 (vista, base, dominio, API, pantalla, permisos y alcance); dentro de PQ (🔨), no abre fase.
```

Medido en `pg-prod` (`system_identifier` 7688376744939610156), **sólo lectura**, usuario nominal,
2026-11-10. La hoja de Excel se leyó fuera del repo (no se importa: regla 1; sirve de **testigo**).
⚠️ Repo público: aquí van conteos y puestos, nunca nombres de personas ni montos.

---

## 1. Qué problema resuelve

La hoja 2026 es un bloque por día hábil (219 días, 1,487 renglones, 293 nombres de proveedor): debajo
de cada fecha, los proveedores a los que toca pedirles y, por sucursal, un **color** (se pasó · no se
pasó · requisición · traspaso). Al pedir, el comprador **escribe al proveedor en su siguiente fecha**;
por eso la hoja ya llega al 28-dic. En la hoja (la revisión corporativa) es «cada N días», no día
fijo: de 118 proveedores con 4+ apariciones, sólo 12 caen ≥ 70 % el mismo día de la semana. En la
compra local de cada sucursal sí hay día fijo (§10.2).

La Suite ya tiene la agenda por proveedor (PQ.4, pestaña Ciclo de Pedido) y el aviso «hoy te toca»
(PQ.5), y **no la sustituyó**:

| Medido | Valor |
|---|---|
| Uso de la agenda (`worklist/proveedores`, 30 d) | 39 consultas en 9 días |
| Ciclos capturados a mano en la Suite | 0 (proveedores y canales) |
| Ciclo de la agenda (entregas por almacén) contra el del Excel | razón mediana **0.59**: marca vencido antes de tiempo |
| Ciclo por rondas de órdenes de Kepler (X-A-35, toda la red; la vista PQ.3.1) contra el del Excel | razón mediana 0.82; **42 %** dentro de ±30 %, 74 % dentro de ±50 % |
| «Se pasó el pedido» (verde) con documento X-A-30/35 de Kepler a ±3 días | **67–70 %** (tres sucursales), 57 % (la cuarta); el rojo, 30–39 % |
| Lo mismo contra requisiciones de la Suite | 27 % (el pedido se arma también fuera de la Suite) |

Conclusión: el **estado** del día se puede derivar de Kepler; el **ciclo** no se puede adivinar (Kepler
lo propone, Compras lo confirma: es la D5 ya firmada).

## 2. Qué NO incluye

- El plan comercial con proveedores (TOP semanal, folleto, eventos): es de Mercadotecnia (Francisco,
  2026-11-10). Las temporadas siguen en PQ.94.
- Cambiar la cantidad sugerida con el ciclo confirmado: va en **PQ.6** con antes/después (DC3).
- Importar la hoja de Excel (regla 1). Se usa como control en el paralelo (PQ.3.7).
- Escribir en Kepler.
- Las **citas de entrega** en el almacén: son operación y viven en el WMS (`FASE_WMS` WMS.9, «Citas de
  recepción, muelles, ASN»). Las citas de este calendario son de **relación con el proveedor** (§9).
- El detalle del plan de Mercadotecnia (TOP semanal, folleto, eventos): vive en su acuerdo MKTN001
  (`commercial.promo_agreements`). Aquí sólo el plan de trabajo anual y sus acuerdos, **ligados** (§9).

## 3. Las capas

### C0 · Dato
- **Derivado (vista `commercial.v_purchase_calendar_proposal`, PQ.3.1 🧪):** sobre
  `analytics.erp_purchase_orders` (el decode canónico de la OC X-A-35), por clave de proveedor de
  Kepler y sin las claves de sucursal propia (`TI*`): las **rondas** de OC vivas en 365 días (una ronda
  = las OC dentro de 4 días desde la PRIMERA; elegido contra la hoja entre varias ventanas), el
  **ciclo propuesto** (mediana entre rondas, con 4+ rondas; `compra_continua` si las rondas van
  pegadas), la última ronda por sucursal y la próxima fecha.
  Medido (2026-11-10): 338 claves con OC viva; 241 con ciclo propuesto, 4 en compra continua, 47 con
  2–3 rondas y 46 con una (esos 97 los define a mano la gerencia de compras). ~200–300 ms.
- **Dato propio (tabla nueva, `tenant_id` + auditoría):** las **reglas de revisión** que define la
  gerencia de compras (DC8): proveedor × alcance (corporativo · zona · sucursal) × patrón (días de la
  semana · días del mes · cada N días) × quién revisa (§10.1), quién y cuándo; y el «hoy no se pide»
  con motivo y nueva fecha. Nada se copia de Kepler.

### C1 · Dominio
- Próxima fecha **por regla** (§10.3): el siguiente día de la semana o del mes de la regla, o la última
  ronda de Kepler + N días; la propuesta de Kepler sin confirmar se marca «sin confirmar».
- **Rezagado** = próxima fecha vencida y sin X-A-30/35 del proveedor desde entonces. Medición inicial
  con el ciclo propuesto de la vista PQ.3.1, **sin validar**: 63 rezagados (> 3 d), 39 (> 14 d); 46
  tocan esta semana (±3 d).
  Incluye proveedores de temporada y los que dejaron de surtir: el calendario los distingue.
- «Hoy no se pide» recorre la fecha y deja el motivo; nunca borra al proveedor del calendario.

### C2 · API
- `GET` calendario (día, semana, mes) en una sola respuesta, con el estado por sucursal ya calculado
  en SQL (sin una llamada por proveedor). < 500 ms.
- `POST` ciclo confirmado y `POST` «hoy no se pide». ⛔ Regla 13: probados contra base real con el
  payload de la pantalla (CI, `pruebas-db`).

### C3 · UI (skill `diseno`; cinco preguntas, §0b)
1. **Qué ve y en qué orden:** los **rezagados** (días de atraso), después **los que tocan hoy**,
   después los próximos 7 días. Por proveedor: sucursales y su estado en palabras («OC 00/0007265 del
   10-nov», «requisición», «sin pedido», «por traspaso»), ciclo y si está confirmado.
2. **Qué no ve:** los colores a mano; la historia completa del proveedor (a un clic); las cantidades
   (están en Pedido).
3. **Accesibilidad:** por nombre de proveedor y de sucursal, nunca por código; buscable; el estado con
   palabra, no sólo color.
4. **Ligado a otro proceso:** **«Armar pedido» abre Pedido con el proveedor y sus sucursales ya
   puestos** (ya existe en PQ.4: se reutiliza); el aviso de Pedido «hoy te toca» lee este calendario.
5. **¿Le toca a este proceso?** Sí: confirmar ciclo, posponer con motivo y armar. El pedido se hace en
   Pedido, no aquí.

**Dónde vive:** menú Compras, grupo **Compra**, renglón propio **«Calendario de compras»** entre Alertas
de abasto y Pedido (se mira antes de pedir; D2 ya pedía la agenda como entrada). Reemplaza la pestaña
Ciclo de Pedido: una sola agenda.

## 4. Decisiones

| # | Decisión | Estado |
|---|---|---|
| DC1 | Las columnas del Excel son las sucursales (antes se revisaba por almacén). Con Pedido la compra se concentra: el calendario es **por proveedor** y el estado por sucursal es información derivada, no captura | ✅ Francisco, 2026-11-10 |
| DC2 | El ciclo se captura **en el calendario** | ✅ Francisco, 2026-11-10 |
| DC3 | El ciclo confirmado **no** cambia la cantidad sugerida hasta PQ.6 (antes/después, commit aparte). Por eso vive en su propia tabla, no en `catalog.suppliers.cadence_days_override` ni en `replenishment_channel`, que ya alimentan al motor | 🟡 Claude, por regla 15; Francisco puede revertirla |
| DC4 | Desde el calendario, «Armar pedido» abre Pedido con el proveedor ya seleccionado | ✅ Francisco, 2026-11-10 |
| DC5 | **Todos** los proveedores entran en ciclo. Universo: los que tienen compra en Kepler en los últimos 12 meses, sin las claves de sucursal propia (356 hoy; 338 con OC viva salen de la vista PQ.3.1, las otras 18 se agregan con ciclo a mano); uno nuevo entra con su primera compra | ✅ Francisco (todos) · universo propuesto por Claude |
| DC6 | Quién entra (ver §4.1) | ✅ Francisco, 2026-11-10 · faltan 3 puestos por confirmar |
| DC7 | Permisos nuevos (ADR-054, una clave por acción): `COMPRAS_CALENDARIO_VER` (consultar), `COMPRAS_CALENDARIO_GESTIONAR` (posponer con motivo) y `COMPRAS_CALENDARIO_CICLO` (definir el ciclo). `COMPRAS_PEDIDO_VER` ya lo tienen 29 roles (cajeros, rutas…), demasiado ancho para esto. «Armar pedido» sigue gateado por los permisos de Pedido | 🟡 Claude |
| DC8 | **Los ciclos los define la gerencia de compras** (rol `gerente_compras`), también los de compra local. Los demás puestos no definen ciclo: consultan, posponen y arman | ✅ Francisco, 2026-11-10 |
| DC9 | El calendario también lleva la **agenda con el proveedor**: citas con ejecutivos, revisiones de negocio y planes de trabajo (§9). Compras, Mercadotecnia y Finanzas agendan, todas en la misma agenda | ✅ Francisco, 2026-11-20 |
| DC10 | **Revisión de negocio trimestral** para los proveedores que hacen el 80 % de la compra (47 de 340, medido 2026-11-20); el resto, cuando se pida. La periodicidad por proveedor la fija la gerencia de compras, como el ciclo | ✅ Francisco, 2026-11-20 |
| DC11 | La ficha de la revisión de negocio incluye **share, desempeño por categoría, principales clientes, pisos de venta y canales**, además de compra, surtido, rezago, deuda y acuerdos (§9.2) | ✅ Francisco, 2026-11-20 |
| DC12 | **Plan de trabajo anual** por proveedor, con acuerdos por área; lo de Mercadotecnia se liga a su acuerdo MKTN001 | ✅ Francisco, 2026-11-20 |
| DC13 | Las reuniones mandan **invitación de calendario** a los participantes | ✅ Francisco, 2026-11-20 |
| DC14 | El seguimiento del día es **por proveedor** (compras locales, por sucursal); «hoy no se pide» con motivo de lista (ya hay pedido · en cotización · bloqueado · no hace falta · importación · otro); **sin cierre de día**: lo no resuelto amanece rezagado | ✅ Francisco, 2026-11-20 (aceptó la propuesta) |
| DC15 | El **tiempo de entrega** se mide desde Kepler (OC X-A-35 → entrada X-A-40), no se captura; absorbe la medición de PQ.77 | ✅ Francisco, 2026-11-20 (aceptó la propuesta) |
| DC16 | Por Finanzas entran **Tesorería o el Analista de Egresos**, para la revisión de **cartera y pagos** con el proveedor (§9.6) | ✅ Francisco, 2026-11-20 |
| DC17 | La revisión va **por regla de calendario con alcance**: corporativo (todas las sucursales), zona o sucursal. Un proveedor puede tener varias reglas, una por alcance, y cada regla dice quién revisa (§10.1). Refina DC1 y DC14 | ✅ Francisco, 2026-11-20 |
| DC18 | Tres patrones de regla: **días de la semana** (cada miércoles), **días del mes** (el 15 y el último) y **cada N días** (la propuesta de Kepler, §3) | ✅ Francisco, 2026-11-20 (los dos primeros, con sus ejemplos; el tercero ya estaba) |
| DC19 | En «días del mes», si la fecha cae en sábado o domingo **se adelanta al viernes**, para que «el último» no se pase al mes siguiente. Los días de la semana pueden incluir el sábado si el proveedor pasa ese día. Los feriados se mueven a mano mientras no haya calendario de días inhábiles (§10.3) | ✅ Francisco, 2026-11-20 (aceptó la propuesta: «me gustó»); se puede cambiar a «al lunes» por regla |
| DC20 | Las **visitas** se coordinan por WhatsApp en los dos sentidos: el proveedor la pide y se le ofrecen fechas y horas; Compras la pide después de una revisión, con motivo. La Suite arma el mensaje con los horarios libres y abre WhatsApp con el texto escrito (`wa.me`), sin BSP (§10.4) | ✅ Francisco, 2026-11-20 (el proceso; aceptó la propuesta sin BSP) |
| DC21 | Quien recibe visitas declara su **horario de visitas**. Los horarios que se ofrecen son ese horario menos sus reuniones; sin horario declarado, la Suite no inventa huecos | ✅ Francisco, 2026-11-20 (aceptó la propuesta) |
| DC22 | Las dos **gerencias de zona con rol de plataforma** ven todo el calendario (modo dios), no sólo su zona. Recortarlas es una regla de usuario en el área `compras`, que es también la de Pedido, donde ese rol aprueba requisiciones a diario: el recorte les cambiaría Pedido. Propuesta: dejarlo así; si se quiere el recorte, se decide para las dos pantallas (§10.7) | ✅ Francisco, 2026-11-21 (aceptó la propuesta) |
| DC23 | El rol `compras` (comprador y auxiliar, 2 personas) **ve y marca**. No estaba en §4.1; se agregó porque el comprador es quien revisa al proveedor | ✅ Francisco, 2026-11-21 (aceptó la propuesta) |
| DC24 | La gerencia de compras de Canindo y Zamora Centro **no se recorta** a 05–06: define reglas para todas (DC8) y un recorte de alcance le quitaría las corporativas. «Abre en 05 y 06» queda como búsqueda («Zamora», «Canindo»); un filtro que se recuerde sería otro item | ✅ Francisco, 2026-11-21 (aceptó la propuesta) |
| DC25 | El conocimiento para definir reglas lo tienen **dos personas**: la jefa actual de compras (`gerente_compras`) y quien llevaba antes la gerencia, hoy en operaciones de compras (`compras_operaciones`, rol de **una** sola persona, que ve y marca pero no define). El resto del equipo ejecuta (Francisco, 2026-11-21). **Define la jefa actual**: no se le da `COMPRAS_CALENDARIO_CICLO` a `compras_operaciones`. Como la clave la tiene otra persona de `gerente_compras` y el modo dios también define, se rastrea **quién definió y quién cambió** cada regla (PQ.3.17). Refina DC8 (§10.9) | ✅ Francisco, 2026-11-22 («Arizbeth o hacer un tracking de quién definió reglas»: las dos) |
| DC26 | **Mantenimiento**: el patrón lo decide la jefa de compras (DC25). Si un comprador no avanzó, **pospone** («hoy no se pide» con nueva fecha) o hace una **revisión extemporánea** (las dos ya existen), o **ajusta la regla sólo para su sucursal o zona** (PQ.3.19: nueva clave por ADR-054, limitada a su alcance de escritura, nunca la corporativa; falta decidir si la de sucursal o zona reemplaza a la corporativa en esas sucursales o se revisa aparte, §10.1). Con el rastro de quién cambió qué (PQ.3.17) | ✅ Francisco, 2026-11-22 |
| DC27 | **Los ocasionales se deciden en bloque** (PQ.3.18 c): a cada proveedor de una o pocas compras en 12 meses, sin día fijo y sin regla, se le define una regla para todas las sucursales «cada 180 días» y queda **fuera de ciclo 26 semanas** con el motivo «Ocasional: una o pocas compras en 12 meses». Así no amanecen rezagados y en esa fecha regresan solos a «Por revisar», para ver si siguen siendo ocasionales. Son 94 proveedores, el 1.8 % de la compra. Alternativa descartada: «cada 90 días» sin sacarlos del ciclo, porque muchos amanecerían rezagados el primer día | 🟡 Claude, 2026-11-22 (Francisco: «continúa» sin elegir; se tomó la recomendada). Se puede revertir: cada regla se cambia o se da de baja |
| DC28 | **Varias zonas o sucursales en una captura** (PQ.3.21): casillas en vez de una lista, y se guarda **una regla por lugar**, todas a la vez o ninguna. Cada una se atiende con lo de su lugar, así se ve si a una zona no se le pidió; cada encargado ve la suya, y la base no cambia. Descartado: una regla que cubra varias zonas (una OC en cualquiera daría por atendida a todas y no se vería la zona sin revisar) | ✅ Francisco, 2026-11-24 |
| DC29 | **La cadencia de «días de la semana»** (PQ.3.15): cada semana · cada 2 · cada 3 · una vez al mes · cada 6 semanas, en el orden en que la pidieron los usuarios. «Cada N semanas» cuenta desde «a partir del» y no se mueve con la actividad de Kepler. «Una vez al mes» = el 1º, 2º, 3º, 4º o último de ese día en el mes (12 al año). Descartado «cada 4 semanas»: 13 al año, y se corre de semana del mes. Reemplaza el alcance de PQ.3.15 (que decía 2, 3 o 4) | ✅ Francisco, 2026-11-24 |
| DC30 | **El responsable de una regla** (PQ.3.22): una persona activa con la llave efectiva de marcar que escribe en **todas** las sucursales de la regla (así siempre la ve y la atiende), con el filtro «Mis revisiones». Sin las cuentas de sistema (superadmin, admin), como en `receipt-devueltas` | ✅ Francisco, 2026-11-24 |
| DC31 | Las cinco mejoras van en **un PR** (tocan los mismos archivos; el PR separa cada una con su item) | ✅ Francisco, 2026-11-24 |
| DC32 | **El apartado se llama «Proveedores»** y en él viven **Calendario, Citas, Revisión, Acuerdos y Listas de precios del proveedor** (esta última, hoy un marcador vacío en Catálogo). Lectura de los cuatro nuevos contra este anexo y el P: Citas = reuniones con ejecutivos y visitas (§9.1, §10.4); Revisión = la revisión de negocio y su ficha (§9.2); Acuerdos = lo pactado y el plan de trabajo (§9.3–§9.4); Listas de precios = `[PQ.155]` (anexo P, DP4). Cómo quedó: §10.14 | ✅ jefa de compras, Edgar y Francisco, 2026-11-24 (el nombre y los apartados) · ✅ la lectura, Francisco 2026-11-25: son los tableros de la maqueta del 20-nov (§10.15) |
| DC33 | **Parámetros por proveedor y Parámetros de compra se profundizan aparte** (Francisco, 2026-11-25: *«lo podemos profundizar»*). Mientras tanto siguen en Parámetros de compra. Lo medido para esa plática: §10.15 | ✅ sesión hecha el mismo día (Francisco: «ahora»): DC35–DC39, §10.16 |
| DC34 | **Cómo se reparte la maqueta y en qué orden se construye** (§10.15): la agenda de la semana, con los tres tipos de reunión, y las visitas por WhatsApp van en **Citas**; la lista «revisiones de negocio por programar» y la ficha, en **Revisión**; los acuerdos y el plan de trabajo, en **Acuerdos**. Primero Citas (la reunión es la raíz de lo demás), luego Acuerdos, luego la ficha | 🟡 Claude, 2026-11-25 (diseño y orden; Francisco puede moverlo) |
| DC35 | **Manda el Calendario.** Donde la gerencia definió una regla, el aviso «Hoy te toca» de Pedido la lee (PQ.3.24); el número del sugerido la toma después, en un cambio aparte con antes/después (PQ.6, regla 15). Sin regla, se ve la propuesta de Kepler marcada «sin confirmar». Reemplaza a DC3 cuando llegue PQ.6 | ✅ Francisco, 2026-11-25 |
| DC36 | **El mínimo del proveedor no es el pedido típico.** «Mínimo del proveedor» = condición pactada (monto o cajas para surtir o para flete gratis), la captura Compras con quién y cuándo, y Pedido avisa si no se alcanza (PQ.3.26). «Pedido típico» = lo que el sistema calcula del historial, sólo información y con su nombre (PQ.3.25). Hoy la pantalla llama «Mín $ / Mín cajas» al pedido típico | ✅ Francisco, 2026-11-25 («sí, algunos» imponen mínimo) |
| DC37 | **El tiempo de entrega y el fill rate se miden, no se capturan**: de Kepler, OC → entrada por proveedor y sucursal (amplía DC15) y lo pedido contra lo recibido. Se ven en las condiciones del proveedor y el motor usa el real; se retira su captura (PQ.3.27) | ✅ Francisco, 2026-11-25 |
| DC38 | **Pestaña «Condiciones» en Proveedores** (la sexta): mínimo pactado, tiempo de entrega y fill rate reales, pedido típico, ciclo (la regla del Calendario) y plazo de pago. Parámetros de compra se queda con lo del motor: Categorías, Red de abasto y los ajustes globales (PQ.3.28) | ✅ Francisco, 2026-11-25 · 🟡 falta el OK de la jefa de compras y de Edgar: en la junta del 24-nov se acordaron cinco pestañas |
| DC41 | **Quién entra a Citas** (PQ.3.8, §10.19): agendan **Compras** (gerencia, compras, Compras Morelia y auxiliares: 10 personas), **Mercadotecnia** (4) y **Tesorería** (1); **Dirección** (3) consulta. Encargados de tienda y almacenistas **no**: su trato con el proveedor es la entrega y el pedido del Calendario. Una sola agenda para todos (DC9). Llaves `COMPRAS_CITAS_VER` y `COMPRAS_CITAS_AGENDAR` | ✅ Francisco, 2026-11-26 («sin tiendas») |
| DC42 | **La invitación por correo (PQ.3.12) espera al final del módulo Proveedores**, y la conexión con Gmail la afina Edgar. Mientras, Citas agenda sin mandar invitación. Medido ese día (§9.5): el correo de la Suite nunca ha salido (Google rechaza los 79 intentos por falta de contraseña de aplicación) y sólo 1 de las 18 personas de Citas tiene correo registrado | ✅ Francisco, 2026-11-26 («lo dejamos pendiente») |
| DC40 | **La requisición de compra de la Suite atiende la revisión, en la sucursal a la que va** (PQ.3.29, §10.18): cuenta desde que se crea —cualquier estado menos borrador y cancelada—, el día en que se creó, en la sucursal DESTINO de cada renglón (sin destino, la que emite), sin esperar la OC de Kepler. No escribe marcas: el calendario la lee; si se cancela, deja de contar sola. Feedback de Compras del 2026-11-25: «cuando revisen el proveedor y salga requisición, que lo marque como revisado» | ✅ Francisco, 2026-11-25 («desde que se crea») |
| DC43 | **El acuerdo que le toca al proveedor lo sigue quien organizó la cita** (PQ.3.10, §10.20): se guarda el nombre de la persona del proveedor y el pendiente le aparece en «Mi trabajo» al organizador de la reunión. Ningún acuerdo queda sin dueño en la Suite | ✅ Francisco, 2026-11-26 |
| DC44 | **Los acuerdos los manejan los que agendan Citas** (PQ.3.10): crean, cambian y cierran los 7 roles con `COMPRAS_CITAS_AGENDAR`; Dirección (sólo `COMPRAS_CITAS_VER`) los ve. Sin llaves nuevas: nadie vuelve a entrar. Cada responsable cierra el suyo con una nota | ✅ Francisco, 2026-11-26 |
| DC45 | **Un acuerdo siempre sale de una reunión** (PQ.3.10, DC34): la reunión es la raíz. Para un acuerdo de una llamada rápida se agenda la cita y se marca realizada | ✅ Francisco, 2026-11-26 |
| DC46 | **Las ligas por área van en un segundo tramo** (PQ.3.10): primero el acuerdo con su área, responsable, fecha, estado y cierre con nota, en «Mi trabajo»; las ligas (Mercadotecnia → MKTN001, Finanzas → condición de pago, Compras → ciclo, mínimo o precio) después, una por una y medidas | ✅ Francisco, 2026-11-26 |
| DC47 | **El periodo de la revisión de negocio es el de calendario** (PQ.3.9, §10.21): trimestral = ene–mar, abr–jun, jul–sep, oct–dic; a un proveedor le falta su revisión si no tiene una hecha o agendada dentro del periodo en curso. Semestral y anual, por semestre y año | ✅ Francisco, 2026-11-29 |
| DC48 | **La venta de un producto se cuenta para el proveedor de su línea en el catálogo** (PQ.3.30): no se reparte por lo comprado, como en TDA.A2 (una venta no sabe de qué entrega salió). Cierra R5 para la ficha | ✅ Francisco, 2026-11-29 |
| DC49 | **La cartera en la ficha: totales para todos, detalle para Tesorería** (PQ.3.9): saldo, vencido y lo programado los ve quien ve Citas; el detalle por factura y pago, sólo con la llave de Pagos | ✅ Francisco, 2026-11-29 |
| DC50 | **El share es la parte del proveedor en la venta de su categoría dentro de Mega Dulces** (PQ.3.30): el de mercado externo sólo si el proveedor lo trae, marcado como dato suyo | ✅ Francisco, 2026-11-29 |
| DC51 | **La ficha de venta sale ya con lo que las vistas rápidas miden bien** (PQ.3.30, §10.22): venta y margen por categoría, share y pisos de venta, **sin el contado no fiscal (`U-D-12`)**, porque ahí Kepler mezcla la re-factura de las rutas vecinales con venta real y sólo se separan renglón por renglón; lo que queda fuera se dice con su monto. Canal y principales clientes, declarados hasta su base (PQ.3.31) | ✅ Francisco, 2026-11-30 |
| DC52 | **El periodo de la venta en la ficha** (PQ.3.30): el trimestre de calendario que cerró (DC47) cuando Kepler lo cubre entero en las 9 sucursales; si no, el trimestre en curso a la fecha, y la ficha dice por qué | ✅ Francisco, 2026-11-30 |
| DC53 | **El plan de trabajo anual se le debe al 80 % de la compra** (PQ.3.11, §10.23): los mismos que llevan la revisión trimestral por su peso (DC10); la pantalla dice cuántos no tienen plan del año y ofrece agendarlo. Los demás pueden tenerlo, pero no cuentan como faltantes | ✅ Francisco, 2026-11-30 |
| DC54 | **El avance del plan cuenta sólo los acuerdos de sus reuniones de plan de trabajo de ese año** (PQ.3.11, DC12, §9.4): lo que sale de una revisión o de una cita sigue en Acuerdos, pero no mueve el avance del plan | ✅ Francisco, 2026-11-30 |
| DC55 | **La liga Mercadotecnia → MKTN001 se construye desde Compras** (PQ.3.10.2, §10.24; segundo tramo de DC46 para MKT): vive en el acuerdo (`supplier_agreements.promo_agreement_id`), no en la tabla de Mercadotecnia; un acuerdo, a lo más un MKTN001, y un MKTN001, a lo más un acuerdo; se liga a mano desde el detalle del acuerdo. El módulo de Mercadotecnia no se toca: a su dev se le deja escrito cómo usarla | ✅ Francisco, 2026-12-01 |
| DC56 | **El acuerdo de Mercadotecnia se cumple a mano, con nota** (PQ.3.10.2): la liga con su MKTN001 se ve, pero no se exige para cumplir ni cierra nada sola (no todo acuerdo de Mercadotecnia es una promoción) | ✅ Francisco, 2026-12-01 |
| DC57 | **Los horarios ofrecidos se apartan** mientras el proveedor contesta (PQ.3.13, §10.25): no se le ofrecen a otro proveedor. La oferta se vence sola cuando sus horarios ya pasaron (no se guarda «vencida»: se deriva) | ✅ Francisco, 2026-12-01 |
| DC58 | **Un ejecutivo por proveedor** (nombre y WhatsApp), el que atiende a Compras: se captura la primera vez, se recuerda y se corrige en su lugar con quién y cuándo | ✅ Francisco, 2026-12-01 |
| DC59 | **Lo que dura cada visita**, para calcular los huecos: cita con ejecutivo 1 h; revisión de negocio 1 h 30; plan de trabajo 2 h | ✅ Francisco, 2026-12-01 |
| DC60 | **Se ofrecen los tres primeros huecos libres a partir de mañana**, aunque caigan el mismo día | ✅ Francisco, 2026-12-01 |
| DC61 | **PQ.3.12 se retoma (deja la espera de DC42) con dos piezas**: «Agregar a mi calendario» (el `.ics` se descarga y sirve HOY, sin correo) y el envío por correo armado, que mientras el correo de la Suite no salga dice «no salió» con su porqué y se enciende solo cuando Sistemas ponga la contraseña de aplicación | ✅ Francisco, 2026-12-02 |
| DC62 | **A quién le llega**: a la gente de Mega Dulces de la reunión con correo, a quien la organiza y a la gente del proveedor con correo. El correo del proveedor se captura en su renglón de la reunión (opcional) | ✅ Francisco, 2026-12-02 |
| DC63 | **El correo de cada persona de Mega Dulces lo escribe ella, la primera vez**: si va a la reunión y no tiene, la Suite se lo pide en el detalle y lo guarda en su usuario (la misma fuente que los avisos de Mesa de Servicio). A quien no tiene correo se le dice que no le llegó; nunca se adivina a partir del usuario | ✅ Francisco, 2026-12-02 |
| DC64 | **La invitación se actualiza sola**: reprogramar manda la nueva hora (el calendario la mueve, no la duplica), confirmar la confirma, cancelar la quita del calendario de cada quien, y a quien se quitó de la reunión y ya la tenía le llega su cancelación | ✅ Francisco, 2026-12-02 |
| DC65 | **La ficha del proveedor lleva cuatro papeles de contacto**, cada uno con nombre, correo y WhatsApp: el **ejecutivo de ventas** (el que atiende a Compras y va a las citas), **cobranza**, **Mercadotecnia** y el **gerente** | ✅ Francisco, 2026-12-05 |
| DC66 | **Una persona por papel**, como ya funcionan el ejecutivo (DC58) y la cobranza del aviso de pago: si cambia, se corrige en su lugar y queda quién y cuándo | ✅ Francisco, 2026-12-05 |
| DC67 | **Escribe quien agenda Citas** (todos los papeles); **Finanzas** sigue corrigiendo la cobranza desde el aviso de pago, como hoy | ✅ Francisco, 2026-12-05 |
| DC68 | **Citas propone a la gente del proveedor desde la ficha** (con su correo, para que la invitación le llegue) y **lo que se escribe en la cita con su papel se recuerda en la ficha** | ✅ Francisco, 2026-12-05 |
| DC39 | **Se retira `import-supplier-params.js`**: el ciclo del motor y el pedido típico salen de una vista derivada de Kepler (regla 1, cero importers). Los valores que nadie sabe quién puso (172 ciclos y 255 mínimos «desconocido») no se promueven a «mínimo pactado»: se declaran y se le muestran a Compras para que capture los reales (PQ.3.25) | 🟡 Claude, 2026-11-25 (técnica, por regla 1) |

### 4.1 Quién entra (DC6), medido contra los roles de prod

| Puesto (Francisco) | Rol en prod | Permiso propuesto |
|---|---|---|
| Gerencia de compras (define los ciclos, DC8) | `gerente_compras` | ver · gestionar · **ciclo** |
| Compras Morelia | `compras_operaciones` (almacén 08) | ver · gestionar |
| Compras Canindo y Zamora Centro | `gerente_compras` (✅ Francisco 2026-11-10) | ver · gestionar · ciclo (por rol); el calendario abre en 05 y 06 con una regla de alcance del área (PQ.3.6) |
| Recepción de mercancía Padre Hidalgo | `auxiliar_compras` (✅ Francisco 2026-11-10) | ver · gestionar |
| Gerentes de zona (3) | rol de plataforma, puesto `jefe_zona` (✅ Francisco 2026-11-10) | ver. Su zona en el calendario con una regla de alcance del área, como `[COT.20]`: 07–08 · 05–06 · 01–04 |
| Dirección General y Dirección Comercial | `direccion` | ver |
| Encargados de sucursal (compras locales) | `encargado_tienda` | ver · gestionar, sólo los proveedores de su sucursal |
| Almacenistas de sucursal (compras locales) | `almacenista` | ver · gestionar, sólo los proveedores de su sucursal |

DC8 se sostiene con la **bitácora**, no sólo con el permiso: la tabla de ciclos guarda quién lo definió
y la pantalla lo muestra («definido por gerencia de compras» o por otro puesto). Los dos puestos con
`gerente_compras` pueden definir ciclo.

Compras locales: en Kepler sólo 5 claves compran en una sola sucursal fuera del CEDIS;
las compras de tienda en Wincaja (`WIN_C`) **NO MEDIDAS** todavía para el calendario.

## 5. Riesgos y bloqueos

- **R1** El ciclo de Kepler no reproduce el del Excel en 60 % de los proveedores: por eso se confirma.
  Mientras no se confirme, el calendario lo dice («sin confirmar»), no lo calla.
- **R2** Rezagado incluye proveedores de temporada o dados de baja: necesitan «fuera de ciclo hasta
  <fecha>» con motivo, no quedarse rojos para siempre.
- **R3** ~~Los 3 puestos sin rol claro~~ — contestado por Francisco el 2026-11-10 (§4.1). Queda: las
  reglas de alcance por área para la gerencia de Canindo/Zamora y los 3 gerentes de zona.
- **R4** 24 claves con OC viva en Kepler sólo tienen una ficha **borrada** en la Suite: la
  consolidación de duplicados del 2026-07-20 dejó viva otra ficha con otra clave. La vista lo declara
  (`supplier_record`), no casa por nombre. El arreglo del catálogo toca más módulos: dueño por decidir.
- **R5** En 62 de las 314 claves con ficha viva, el proveedor de la OC no es el `supplier_id` de esos productos en Pedido:
  «Armar pedido» lo resuelve en PQ.3.5.
- ~~**R6** Compras locales sin documento en Kepler~~ — **cerrado** (Francisco, 2026-11-20: el proveedor
  de botanas *«era un ejemplo ficticio»*, así que sus 2 recepciones en Yurécuaro y 0 en Canindo no son
  un hueco). Queda la regla general de §10.3: si una compra no deja documento en Kepler, la marca quien
  revisa («se pidió fuera de Kepler»).
- **R7** En el CEDIS, el día fijo es el de **recepción**: 28 de los 31 proveedores con entrega
  concentrada caen en miércoles, pero sólo el 37 % de sus OC sale ese día. No se propone como día de
  revisión; las citas de entrega son del WMS (§2).

## 6. Items (en el tracker como PQ.3.1–PQ.3.30)

| # | Entregable | Capa |
|---|---|---|
| PQ.3.1 | Vista derivada: rondas de OC por proveedor, ciclo propuesto, última ronda por sucursal y próxima fecha. Control contra la hoja 2026: ±30 % en ≥ 40 % | C0 |
| PQ.3.2 | Tablas de **reglas de revisión** (proveedor × alcance × patrón × quién revisa, §10.1) y de «hoy no se pide»; migración generada | C0→C1 |
| PQ.3.3 | Próxima fecha **por regla** (tres patrones y corrimiento de fin de semana, §10.3), rezagado y posponer, en dominio; estado del día por regla (control: el verde de la hoja con documento de Kepler ≥ 67 %); prueba con negativa (un rezagado que no lo es; dos sucursales con dos días distintos; el «último» que cae en domingo) | C1 |
| PQ.3.4 | API del calendario y las dos escrituras, probadas contra base real con el payload de la pantalla | C2 |
| PQ.3.5 | Pantalla «Calendario de compras» (Hoy · Semana · Mes · Sin ciclo), «Armar pedido» hacia Pedido; reemplaza la pestaña Ciclo; el aviso de Pedido lee el calendario | C3 |
| PQ.3.6 | Permisos repartidos según §4.1 (regla 20) y alcance por sucursal para compras locales | C2/C3 |
| PQ.3.7 | Paralelo de 2 semanas contra la hoja 2026: cada día, lo que lista el Excel sale en el calendario; con eso se retira la hoja | — |
| PQ.3.8 | **Agenda con el proveedor** (§9.1): reuniones (cita con ejecutivo · revisión de negocio · plan de trabajo) con participantes internos y del proveedor, temas y minuta; periodicidad de la revisión por proveedor (DC10). Pestaña **«Citas»** del apartado Proveedores (DC32; antes «Agenda con proveedores»). **C0–C3 en código** (§10.15, §10.19; DC41): la periodicidad (DC10) pasa a PQ.3.9 | C0→C3 |
| PQ.3.9 | **Revisión de negocio: la lista «por programar» y la ficha del lado proveedor** (§9.2, §10.21; DC10, DC47, DC49): la periodicidad por proveedor (sin fila, el 80 % de la compra es trimestral), la situación del periodo de calendario y la ficha derivada sin capturar —compra, regla, reuniones y acuerdos, condición pactada, cartera, surtido con su fecha, acuerdos MKT—; lo que no se pueda medir, se declara. Pestaña **«Revisión»** del apartado Proveedores (DC32) | C0→C3 |
| PQ.3.10 | **Acuerdos** con área, responsable y fecha (§9.3) sobre el contrato único de tareas (OR.4, sin quinta tabla); aparecen en «Mi trabajo»; la reunión siguiente abre con los pendientes. Pestaña **«Acuerdos»** del apartado Proveedores (DC32) | C0→C3 |
| PQ.3.10.2 | **La liga de Mercadotecnia con su MKTN001** (§10.24; DC12, DC55, DC56): el acuerdo de Mercadotecnia dice con qué MKTN001 se cumple; se liga desde su detalle; la ficha de Revisión y el plan lo cuentan | C0→C3 |
| PQ.3.11 | **Plan de trabajo anual** por proveedor (§9.4): sus acuerdos por área; los de Mercadotecnia ligados a MKTN001. Vive en «Acuerdos» (DC32) | C1→C3 |
| PQ.3.12 | **Invitación de calendario** (§9.5, §10.26; DC13, DC42, DC61–DC64): `.ics` por correo (Google Workspace / Outlook) con el puerto de correo existente y «agregar a mi calendario». La contraseña de aplicación del correo la pone Sistemas (regla 7) | C2 |
| PQ.3.12.1 | **La visita elegida en «Visitas por WhatsApp» también invita** (§10.26; DC62, DC64): «Eligió este» manda la invitación de Citas, después de guardar y sin frenar la visita; el aviso dice qué pasó con el correo | C2→C3 |
| PQ.3.13 | **Visitas por WhatsApp** (§10.4, §10.25; DC20, DC21, DC57–DC60): horario de visitas por persona, «Ofrecer horarios» y «Pedir visita» (con motivo); el mensaje sale por `wa.me` con el ayudante que ya existe, movido a `libs/`; el contacto del ejecutivo es dato propio | C0→C3 |
| PQ.3.14 | La vista propone **día fijo por sucursal** donde la entrega y la OC caen el mismo día de la semana (16 pares medidos, 84 %). En el CEDIS no lo propone: ahí es día de recepción (37 %, R7) | C0 |
| PQ.3.15 | **La cadencia de «días de la semana»** (§10.9, §10.12, DC29): cada semana, cada 2, 3 o 6 semanas a partir de una fecha, o una vez al mes (1º–4º o último); «un lunes sí y otro no» no se mueve con la actividad de Kepler | C0→C3 |
| PQ.3.16 | **La siguiente fecha la pone quien pide** (§10.9), como en la hoja; «cada N días» no cae en domingo; se decide de qué se cuenta «cada N» (OC u OC y entrada), con antes/después | C0→C3 |
| PQ.3.17 | **Quién definió y quién cambió cada regla** (DC25): la regla dice quién la creó y quién la cambió por última vez; el historial de cambios (de qué a qué) se decide en C0 sin inventar una tabla de historial propia (ADR-056) | C0→C3 |
| PQ.3.18 | **El embudo de llenado en «Sin regla»** (§10.10): la lista por escalón (dinero y operaciones), el medidor de adopción en % de la compra y de las OC, y la decisión en bloque para los ocasionales | C2→C3 |
| PQ.3.19 | **El comprador ajusta la regla de su sucursal o zona** (DC26): clave nueva, sólo dentro de su alcance de escritura, nunca la corporativa; con rastro (PQ.3.17) | C1→C3 |
| PQ.3.20 | **El manual de capacitación, dentro de la Suite** (§10.11): botón «Manual» en el encabezado del calendario que abre `assets/manuales/calendario-compras.html` en otra pestaña; primitivo `app-manual-link`; un candado compara los rótulos de la pantalla con los del manual | C3 |
| PQ.3.21 | **Varias zonas o sucursales con casillas** (§10.12, DC28): «Por zona» y «Por sucursal» (antes «Una zona», «Una sucursal»); una regla por lugar, todas o ninguna; corregir no cambia el lugar | C2→C3 |
| PQ.3.22 | **El responsable de la regla y «Mis revisiones»** (§10.12, DC30): sólo quien puede marcar y escribe en todas las sucursales de la regla; la API lo exige al guardar | C2→C3 |
| PQ.3.23 | **El apartado «Proveedores»** (§10.14, DC32): la entrada «Calendario de compras» del menú pasa a «Proveedores» con su barra de pestañas (`proveedores-tabs.ts`); hoy sólo Calendario, y cada apartado entra a la barra cuando tenga pantalla; la pestaña «Proveedores» de Parámetros de compra pasa a «Por proveedor»; el manual enseña la ruta nueva | C3 |
| PQ.3.24 | **El aviso «Hoy te toca» de Pedido lee el Calendario** (DC35, §10.16): donde hay regla, la regla; sin regla, la propuesta de Kepler marcada «sin confirmar». Antes/después del aviso con la misma consulta | C2→C3 |
| PQ.3.25 | **Pedido típico y ciclo del motor, derivados** (DC36, DC39): vista sobre Kepler que retira `import-supplier-params.js`; la pantalla dice «Pedido típico», no «Mín»; los valores de origen desconocido se declaran | C0→C3 |
| PQ.3.26 | **El mínimo del proveedor, pactado** (DC36): monto o cajas, con motivo (para surtir o flete gratis), quién y cuándo; Pedido avisa cuando no se alcanza | C0→C3 |
| PQ.3.27 | **Tiempo de entrega y fill rate reales** (DC15, DC37): por proveedor y sucursal, desde Kepler; el motor usa el real (cambia números: antes/después, commit aparte); se retira la captura | C0→C1 |
| PQ.3.28 | **La pestaña «Condiciones»** (DC38): las condiciones de cada proveedor en un lugar; Parámetros de compra queda con lo del motor. Espera el OK de la jefa de compras y de Edgar | C3 |
| PQ.3.29 | **La requisición de la Suite atiende la revisión en la sucursal destino** (DC40, §10.18): actividad nueva del calendario, sin marcas automáticas | C0→C3 |
| PQ.3.30 | **La ficha de revisión, lado venta** (§10.21; DC48, DC50): venta y margen por categoría, share dentro de la categoría, principales clientes, pisos de venta y canales, con la línea del catálogo como proveedor; cada bloque medido contra su fuente antes de pintarse | C0→C3 |
| PQ.3.31 | **La base de la venta renglón por renglón para la ficha** (§10.22, DC51): canal y principales clientes sin la re-factura vecinal. La línea canónica (`v_kepler_sales_lines`) tarda 12–14 s en vivo y no hay vista materializada con cliente; materializarla es una 2ª materialización de la venta (regla 2) o extender la del sell-out (que cambia cifras publicadas): **la decide Edgar** | C0→C3 |
| PQ.3.32 | **Los contactos del proveedor en su ficha** (§10.27; DC65–DC67): un directorio por papel (ejecutivo, cobranza, Mercadotecnia, gerente) sobre el contacto que ya existía (`[PGP.193]`), y la sección «Contactos» en la ficha de Revisión, con el correo y los teléfonos de Kepler como referencia | C0→C3 |
| PQ.3.32.1 | **Visitas y el aviso de pago leen y escriben el directorio** (§10.27; DC58, DC67): el ejecutivo y la cobranza dejan de vivir aparte | C1–C2 |
| PQ.3.32.2 | **Citas propone a la gente del proveedor desde la ficha** (§10.27; DC68): cada renglón del proveedor puede llevar su papel y lo escrito con papel se recuerda en la ficha | C0→C3 |
| PQ.3.33 | **Varios ejecutivos en la ficha del proveedor** (§10.28; DC69, DC70): cada ejecutivo con las sucursales que atiende (atajo por plaza, la zona de compra), una sucursal un ejecutivo, y la ficha dice qué sucursales quedan sin ejecutivo | C0→C3 |
| PQ.3.33.1 | **Citas y Visitas con varios ejecutivos** (§10.28; DC71, DC72): Citas los ofrece con su plaza, Visitas propone por la sucursal de quien recibe, y lo nuevo se agrega «sin plaza» | C1–C3 |

## 7. Definición de Terminado

1. 356 de 356 proveedores del universo con al menos una regla de revisión definida (o «fuera de ciclo»
   con motivo).
2. El estado de hoy por sucursal sale de Kepler y concuerda con la hoja en el paralelo.
3. Permisos repartidos en prod a los puestos de §4.1.
4. La hoja 2026 se deja de usar (lo confirma la gerencia de compras).
5. Lo no medido se declara.

## 8. Bitácora

| Fecha | Qué | Quién |
|---|---|---|
| 2026-11-10 | Lectura de la hoja 2026 y cruces contra Kepler y la Suite; DC1, DC2, DC4–DC6 y DC8 de Francisco; plan escrito | Francisco + sesión Claude |
| 2026-11-10 | **PQ.3.1 🧪**: vista `commercial.v_purchase_calendar_proposal` (mig `20261110015037`, sin aplicar). Primera versión: rondas ENCADENADAS (cada OC contra la anterior), 48 % en ±30 % contra la hoja. La primera versión tardaba 106 s (CTEs unidos); se reescribió | sesión Claude |
| 2026-11-10 | **Revisión independiente** (otro agente) antes del PR: la ronda encadenada juntaba a quien se le pide a diario en UNA ronda de 313 días («una compra» con 366 OC) y dejaba próximas fechas antes de la última OC; 9 claves eran sucursales propias (`TI*`); 4 huecos en la prueba. Corregido: la ronda se acota desde su INICIO (recursión sobre los días de cada proveedor), `compra_continua` sin ciclo para rondas pegadas, fuera las `TI`, `last_order_date`. Contra la hoja con la regla corregida: 42 % en ±30 %, 74 % en ±50 % (la versión encadenada ganaba en el control porque fallaba justo con proveedores que la hoja no tiene). Universo 338 (de 356); 241 propuesto · 4 compra continua · 47 pocas · 46 una; 24 fichas borradas; ~200–300 ms. Prueba 17/17 contra prod, 8 mutantes + 1 del cruce de fichas en rojo | sesión Claude |
| 2026-11-20 | **Alcance ampliado** (DC9–DC15, §9): el calendario lleva también la agenda con el proveedor —citas con ejecutivos, revisiones de negocio y planes de trabajo entre proveedor, Compras, MKT y Finanzas—; las citas de entrega se quedan en el WMS. Medido: 10 proveedores = 50 % de la compra, 47 = 80 %, 89 = 90 % (de 340); 0 acuerdos MKTN001 capturados; el puerto de correo no admite adjuntos | Francisco + sesión Claude |
| 2026-11-20 | **Cómo se revisa** (DC17–DC21, §10): reglas de calendario por alcance (corporativo · zona · sucursal) con tres patrones, y visitas por WhatsApp en los dos sentidos. Medido: 159 de 329 proveedores reciben en más de una plaza; 16 pares (proveedor, sucursal) con día fijo, y su OC cae ese día en el 84 % de los casos; en el CEDIS el día fijo es de recepción (37 %); el proveedor de botanas del ejemplo casi no deja documento en las dos sucursales (R6) | Francisco + sesión Claude |
| 2026-11-20 | **PQ.3.2 🧪 · PQ.3.3 🔨** (§10.5): tablas de reglas y marcas (mig `20261120130156`, sin aplicar) probadas contra Postgres real, 44 ✔ y 4 mutantes en rojo; la trampa del NULL en el CHECK cazada antes de salir. Dominio de fechas y estado en el contrato, 22 ✔ y 5 mutantes en rojo. R6 cerrado: el proveedor de botanas era un ejemplo | sesión Claude |
| 2026-11-20 | **PQ.3.3 🧪 · PQ.3.4 🧪** (§10.5): la actividad de Kepler por alcance, elegida contra la hoja (OC también canceladas + entrada: 67 % del verde, 38 % del rojo; cumple el control), 445–494 ms en prod; la API (6 rutas, 3 permisos declarados) probada con el repositorio real como `app_runtime`, 26 ✓ y 3 mutantes en rojo. Hallazgo: hay proveedores quincenales en sucursal (PQ.3.14 debe proponer el periodo) | sesión Claude |
| 2026-11-20 | **PQ.3.6 🧪** (§10.7): las tres claves repartidas por migración (sin aplicar) y el alcance por sucursal en la API: cada quien ve y escribe sólo las reglas que caben en sus sucursales; el almacenista queda recortado a la suya sólo en Compras (medido: ninguno usó una ruta de Compras en 60 días). Tres decisiones propuestas (DC22–DC24) | sesión Claude |
| 2026-11-20 | **PQ.3.5 🧪** (§10.6): la pantalla, con las preguntas de diseño escritas antes; probada en local contra Docker en los tres perfiles (escritorio, Fold 7 abierto, celular) y en oscuro, con las cuatro escrituras hechas desde la pantalla. Hallazgo en la base: los privilegios por defecto de `commercial` le daban DELETE a `app_runtime`; la migración ahora lo revoca (sin el REVOKE, la prueba se pone en rojo) | Francisco (autorizó levantar los servidores) + sesión Claude |
| 2026-11-21 | **DC22–DC24 ✅** (Francisco, como se propusieron): las gerencias de zona con rol de plataforma siguen viendo todo el calendario (recortarlas cambiaría también Pedido); el rol `compras` ve y marca; la gerencia de compras de Canindo y Zamora Centro no se recorta a 05–06. |
| 2026-11-21 | **La hoja de las próximas semanas contra la Suite** (§10.9): 27 proveedores (28 reglas), 6 de ellos ubicados por la marca en la descripción del artículo. Simulado con el código real contra Kepler (sólo lectura): 23 de 50 fechas iguales (semanales 21 de 24, quincenales 0 de 7, fecha única 2 de 19). Se abren PQ.3.15 y PQ.3.16; DC25 propuesta | Francisco + sesión Claude |
| 2026-11-22 | **DC25 ✅**: define la jefa actual de compras (no se reparte la clave a `compras_operaciones`) y se rastrea quién definió y quién cambió cada regla → **PQ.3.17**. Las 5 reglas semanales las captura ella desde la pantalla | Francisco + sesión Claude |
| 2026-11-22 | **DC26 ✅** y **PQ.3.19**: el patrón lo decide la jefa de compras; el comprador pospone, revisa fuera de fecha (ya existen) o ajusta la regla sólo para su sucursal o zona (nuevo) | Francisco + sesión Claude |
| 2026-11-22 | **El embudo de llenado** (§10.10): 340 proveedores, 0 reglas; dinero y operaciones no ordenan igual (50 % de la compra = 10 proveedores, 50 % de las OC = 22); escalón 1 = 62 proveedores, 82.8 % de la compra y 65.8 % de las OC. Se abre **PQ.3.18**. PQ.3.14 ✅ (en prod con #591) | Francisco + sesión Claude |
| 2026-11-22 | **PQ.3.18 (c): prueba visual, 0 fallas (35 ✓)** en 3 perfiles + oscuro. Escribió una vez (201, las dos reglas fuera de ciclo). Encontró el botón del escalón 3 en 28 px con el dedo y se corrigió | Francisco (autorizó levantar la API local) + sesión Claude |
| 2026-11-22 | **PQ.3.18 (c) 🔨 · DC27 🟡**: los ocasionales en bloque (regla «cada 180 días» y fuera de ciclo 26 semanas), API y pantalla con pruebas contra Postgres real (50 ✓, 4 mutantes) y de pantalla (18 ✔, 3 mutantes). Falta la prueba visual (pide autorización) | sesión Claude |
| 2026-11-22 | **PQ.3.18 🧪**: el orden y el medidor del embudo en «Sin regla», sin migración. Control en prod con el repo real = medición independiente (0 escalones distintos); dominio 36 ✔ (5 mutantes), vista 26 ✔, componente 14 ✔ (3 mutantes), Postgres real 45 ✓. Falta la decisión en bloque de los ocasionales, la prueba visual y el PR | sesión Claude |
| 2026-11-23 | **PQ.3.20 🧪** (§10.11): el manual de capacitación vive en la pantalla (botón «Manual», otra pestaña) como archivo del repo; `app-manual-link` compartido; el candado de rótulos (65 en `origin/main`, todos en el manual; mutante en rojo), la prueba visual del manual en 3 perfiles + oscuro (0 fallas tras subir a 44 px los objetivos táctiles) y la del botón en la pantalla viva por puesto (0 fallas). Falta el PR (con `main` en rojo por `a9a843a95`) | Francisco (pidió el manual y dónde vive) + sesión Claude |
| 2026-11-24 | **PQ.3.15 🧪 · PQ.3.21 🧪 · PQ.3.22 🧪** (§10.12): las primeras mejoras que pidieron los usuarios al día siguiente de salir a prod: varias zonas o sucursales con casillas (una regla por lugar), la cadencia de los días de la semana (cada 2, 3 o 6 semanas, o una vez al mes) y el responsable con «Mis revisiones». DC28–DC31 de Francisco. Migración `20261124133043` (la prueba contra Postgres real encontró un defecto en ella, ya corregido). 23 ✓ contra Postgres, 7 mutantes en rojo; prueba visual ✔ en 3 perfiles y oscuro | Francisco (lo pidieron los usuarios) + sesión Claude |
| 2026-11-25 | **DC32 · PQ.3.23 🧪** (§10.14): el apartado se llama «Proveedores» (lo acordaron la jefa de compras, Edgar y Francisco el 24-nov) con Calendario, Citas, Revisión, Acuerdos y Listas de precios; en el menú hoy sólo el Calendario, y cada apartado entra cuando tenga pantalla. «Parámetros de compra › Proveedores» pasa a «Por proveedor». 5 ✓, 3 mutantes en rojo; falta la prueba visual. Por confirmar: que «Citas» sean las reuniones con el ejecutivo (no la cita de entrega, PQ.156) y el rótulo «Revisión de negocio» | Francisco + sesión Claude |
| 2026-11-25 | **DC32 ✅ · DC33 🟡 · DC34 🟡** (§10.15): Citas y Revisión son los tableros de la maqueta del 20-nov; Parámetros por proveedor se profundiza aparte (medido: se consulta y nadie escribe desde su pantalla en 60 días; tiempo de entrega y fill rate en 0 de 1,034 fichas). Orden: Citas → Acuerdos → ficha de Revisión. **PQ.3.8 🔨**: la base de Citas | Francisco + sesión Claude |
| 2026-11-25 | **DC33 ✅ · DC35–DC38 ✅ · DC39 🟡** (§10.16): sesión de Parámetros por proveedor. Medido: tres ciclos para el mismo proveedor (regla del Calendario, ciclo por canal del aviso de Pedido, ciclo del motor) que no coinciden en ninguno de los 12 con regla corporativa; el «mínimo» es el pedido típico calculado; tiempo de entrega y fill rate sin captura. Decidido: manda el Calendario, mínimo pactado aparte del pedido típico, entrega y fill rate medidos, pestaña «Condiciones». Items PQ.3.24–PQ.3.28 | Francisco + sesión Claude |
| 2026-11-26 | **PQ.3.8 · prueba visual ✔** (§10.19): 116 comprobaciones en escritorio, Fold 7, celular y oscuro, con agendar, minuta, confirmar, cancelar y editar por la pantalla y leídos en la API. Destapó íconos que PrimeNG 22 ya no dibuja (AUD-UI.5: 29 botones vacíos en otras 18 pantallas), botones bajo 44 px al dedo, el buscador angosto y el renglón vacío del proveedor que frenaba el guardado; arreglados |
| 2026-11-26 | **DC41 ✅ · PQ.3.8 🧪 C1–C3** (§10.19): Francisco eligió quién entra («sin tiendas»: agendan Compras, Mercadotecnia y Tesorería; Dirección consulta; 18 personas medidas). El dominio (situación derivada: una abierta que ya terminó «pasó sin minuta», nunca realizada; acciones por estado y hora; choques de horario), la API `compras/proveedores/citas` (nueve rutas, dos llaves, mig de reparto 20261126013618) y la pantalla `/compras/citas` (segunda pestaña de Proveedores). La prueba contra Postgres real destapó que la gente guardada junta salía en orden al azar |
| 2026-11-26 | **DC42 ✅ · PQ.3.12 ⏸️** (§9.5): la invitación por correo espera al final del módulo Proveedores y la conexión con Gmail la afina Edgar. Medido en prod (sólo lectura): el SMTP está configurado pero Google rechaza los 79 intentos del 7-oct al 25-nov por falta de contraseña de aplicación; 1 de las 18 personas de Citas tiene correo registrado | Francisco + sesión Claude |
| 2026-11-24 | **PQ.3.18 (c) al día con `main`**: rearmado encima de PQ.3.15, PQ.3.21 y PQ.3.22 sin cambiar su código; el manual enseña «Sacar del ciclo a los N» y su diálogo (el candado pasa); re-probado contra Postgres real con todo junto (50 ✓ · 23 ✓ · 18 ✓). Va en su propio PR, sin migración | sesión Claude |
| 2026-11-24 | **PQ.3.15 ✅ · PQ.3.21 ✅ · PQ.3.22 ✅** en prod: `/api/health` sirve `b995d6a2a` (#617) y la migración `20261124133043` está aplicada con sus 3 columnas (sólo lectura). Todavía ninguna de las 16 reglas vivas usa la cadencia nueva ni tiene responsable: se mide el uso, no sólo la llegada | sesión Claude |
| 2026-11-24 | **PQ.3.17 🧪** (§10.13): quién definió, quién cambió y de qué a qué, sin tabla propia: las reglas se suman a `analytics.master_data_history` con un disparador (mig `20261124231747`), cada escritura declara quién, y sin disparador el historial se declara no medido. 13 ✓ contra Postgres real, 8 mutantes en rojo. Falta la prueba visual y su PR (después del de (c)) | sesión Claude |
| 2026-11-25 | **PQ.3.17 · prueba visual ✔** (§10.13): dos gerencias escriben por pantalla sobre la misma regla y el detalle dice las dos, con el de qué a qué; escritorio, Fold 7, celular y oscuro; sin el disparador, la pantalla lo declara. 40/40; con (c) en la misma corrida, lo de un alta en bloque ya no sale como «Cambios». Va en el mismo PR que (c) | sesión Claude |
| 2026-11-25 | **DC40 ✅ · PQ.3.29 🧪** (§10.18): feedback de Compras —que la requisición marque al proveedor como revisado—. Medido: la compra sale de una sucursal y va a otras (253 de 425 requisiciones en 30 días), así que la OC de Kepler no caía en la sucursal de la regla; las 4 marcas «se pidió fuera de Kepler» de 30 días tenían su requisición. La requisición cuenta desde que se crea, en la sucursal destino. Antes/después en prod: «toca hoy» 1 → 0 y «sin ancla» 1 → 0 | Francisco (feedback de Compras) + sesión Claude |
| 2026-11-26 | **DC43–DC46 ✅ · PQ.3.10 🔨** (§10.20): Francisco decidió los acuerdos —el del proveedor lo sigue el organizador de la cita, los manejan los que agendan Citas, siempre salen de una reunión y las ligas por área van después—. El acuerdo es la novena fuente del contrato único de tareas (ADR-128). Medido antes de construir: 0 citas en prod (Citas salió el 2026-11-26) |
| 2026-11-29 | **PQ.3.10 ✅ · DC47–DC50 ✅ · PQ.3.9 🔨 · PQ.3.30 ⬜** (§10.21): Acuerdos en prod (#650, mig batch 1280). La Revisión, medida antes de diseñar: el 80 % de la compra son 48 proveedores y ninguno tiene revisión; la tendencia anual no se puede medir (OC en firme desde enero de 2026, sucursales escalonadas); el cumplimiento de surtido no se refresca desde el 2026-10-02. Francisco decidió el periodo de calendario, la venta por la línea del catálogo, la cartera (totales para todos, detalle para Tesorería) y el share dentro de la categoría. La ficha se parte: el lado proveedor (PQ.3.9) y el de venta (PQ.3.30) | Francisco + sesión Claude |
| 2026-11-30 | **DC51–DC52 ✅ · PQ.3.30 🔨 · PQ.3.31 ⬜** (§10.22): el lado venta, medido antes de construir. Kepler cubre las 9 sucursales desde el 30 de septiembre; la re-factura vecinal infla la línea de 18 de los 45 proveedores con venta en más de 3 % (hasta 14.4 %) y sólo se separa renglón por renglón, igual que el cliente. Francisco eligió sacar ya venta, margen, share y pisos sin el `U-D-12`, con canal y clientes declarados (su base es PQ.3.31), y el trimestre cerrado si Kepler lo cubre entero o el en curso a la fecha | Francisco + sesión Claude |
| 2026-11-30 | **DC53–DC54 ✅ · PQ.3.11 🔨** (§10.23): el plan de trabajo anual, medido antes de construir: 0 reuniones y 0 acuerdos guardados (Citas se abrió 9 veces en 2 días, Acuerdos 2), 0 acuerdos MKTN001. Francisco decidió que el plan se le debe al 80 % de la compra y que su avance cuenta sólo los acuerdos de sus reuniones de plan | Francisco + sesión Claude |
| 2026-12-01 | **DC55–DC56 ✅ · PQ.3.10.2 🧪** (§10.24): Francisco pidió validar que los acuerdos de Mercadotecnia de Citas estuvieran ligados a los MKTN001 de MKT. Medido en prod: no lo estaban (DC46 lo había dejado para un segundo tramo), 0 MKTN001 y sin alta en pantalla en MKT. Se construyó la liga del lado de Compras, sin tocar el módulo de MKT | Francisco + sesión Claude |
| 2026-12-01 | **DC57–DC60 ✅ · PQ.3.13 🧪** (§10.25): las visitas por WhatsApp, medido antes de construir: Citas con 4 días de uso y 9 reuniones (todas de una persona), 15 personas agendan, 0 horarios de visita y 0 ofertas; del ejecutivo no hay nada (Kepler trae un teléfono en 146 de 1,044 claves del catálogo, sin probar de quién es). Francisco decidió apartar lo ofrecido, un ejecutivo por proveedor, la duración por tipo y los tres primeros huecos | Francisco + sesión Claude |
| 2026-12-02 | **PQ.3.13 · prueba visual 115 ✓ · 0 ✗** (§10.25): tres perfiles y oscuro; arregló «Ver la visita» (el enlace a la misma página no abría el detalle), el horario que veía Dirección, los 44 px y el centrado de los campos en táctil y «Se agendó el …» | sesión Claude |
| 2026-12-02 | **DC61–DC64 ✅ · PQ.3.12 🧪** (§10.26): la invitación de Citas por correo, medido antes de construir: el correo de la Suite nunca ha salido (143 intentos, 143 fallas, hoy igual), 1 de las 18 personas de Citas tiene correo (2 de 302 activos) y las 18 pueden registrarlo en Mesa de Servicio. Francisco decidió las dos piezas (calendario hoy, correo cuando Sistemas lo encienda), a quién le llega, que cada quien escribe su correo y que la invitación se actualiza sola | Francisco + sesión Claude |
| 2026-12-02 | **PQ.3.12 · prueba visual 121/0** (§10.26): escritorio, Fold 7, celular y oscuro, con un servidor de correo falso y local (primero como Google sin contraseña de aplicación, después aceptando). Encontró y se arregló: la secuencia no subía en una reunión de antes de PQ.3.12 (las 10 de prod), quien la recibió por «mandarla otra vez» y se quitó no recibía su cancelación, el título distinto al de las otras secciones, lo que pasó dicho dos veces y «No le llega» en una cancelada | Francisco + sesión Claude |
| 2026-12-04 | **PQ.3.12.1 🧪** (§10.26): Francisco pidió conectar la invitación a las visitas por WhatsApp. «Eligió este» agendaba sin invitación (usa el repositorio de Citas); ahora manda la de Citas después de guardar, a quien recibe y a quien la marcó, y el aviso dice qué pasó con el correo. Del ejecutivo, que sólo tiene WhatsApp, se dice que no le llega | Francisco + sesión Claude |
| 2026-12-04 | **§10.26 corregido: el correo de la Suite ya sale** (`OBS.0.2`, desde el 3-dic). Medido en prod, sólo lectura: falló hasta las 12:53 del 3-dic y desde las 16:55 salió 4 de 4. Lo que decía «sale cuando Sistemas ponga la contraseña» quedó tachado; al soltar PQ.3.12, las invitaciones llegan de verdad | sesión Claude |
| 2026-12-04 | **PQ.3.12 ✅ · PQ.3.12.1 ✅** en prod: #685 fusionado (`d7f024e59`), `/api/health` sirve `2edde801c` (lo contiene) y la migración `20261202160634` está aplicada (batch 1341) con su RLS forzada (sólo lectura). Las tres rutas nuevas contestan 401 sin sesión; una que no existe, 404. Todavía **0 invitaciones**: nadie agendó ni marcó una visita desde que arrancó esa versión, y la misma lectura ve las 11 reuniones de Citas, así que el cero no lo pone la RLS. La primera invitación real se mide cuando ocurra; no se supone. |
| 2026-12-05 | **DC65–DC68 ✅ · PQ.3.32 ⬜** (§10.27): Francisco pidió los contactos en la ficha del proveedor. Medido antes: Kepler trae correo en 7 de 439 proveedores de compra; la Suite guarda pedazos del contacto en tres lugares (cobranza 14, ejecutivo 1, gente de reuniones 11 sin correo). Se decide un directorio por papel sobre el que ya existía, sin tabla nueva (ADR-056). |
| 2026-12-05 | **PQ.3.32 🧪 · PQ.3.32.1 🧪 · PQ.3.32.2 🧪** (§10.27): el directorio por papel sobre la cobranza del aviso de pago (migración `20261205092958`), la sección «Contactos» en la ficha de Revisión, Visitas y el aviso de pago en el directorio, y Citas propone al ejecutivo con su correo. API 39/0, Visitas 57/0, aviso 22/0, 15 de 15 mutantes, vista 103/103. Prueba visual 135/0 (3 perfiles + oscuro): encontró 4 defectos de acomodo, corregidos. |
| 2026-12-13 | **DC69–DC72 propuesta · PQ.3.33 ⬜ · PQ.3.33.1 ⬜** (§10.28): Francisco pidió varios ejecutivos por proveedor (uno atiende con dos: La Piedad y Zamora / Morelia) y propuso DC69–DC72; espera a Edgar. Medido: Kepler no distingue ejecutivos por sucursal (0 de 441 proveedores de compra); la ficha ya tiene 23 contactos, 8 desde que salió. Mediano: sin código hasta el «sí». |
| 2026-12-14 | **DC69–DC72 ✅ · PQ.3.33 🔨** (§10.28): Edgar validó las cuatro y dio el «sí» a R1 (por Francisco). Zona de compra medida en prod: cuatro plazas cubren las 9 sucursales. R1 en código: la primera migración, agregar y corregir ejecutivos con sus sucursales, y la ficha. DC72 pasa a R2 porque rompía la prueba de Visitas que ya existía. Base efímera: 290/0 con la llave vieja, concurrencia 12/0, vista 91/91 (con Revisión y Citas); auditoría de la sección corregida en lo de R1. Falta la prueba visual. | Francisco + sesión Claude |
| 2026-12-14 | **PQ.3.33 🧪 · prueba visual 255 ✓ · 0 ✗** (§10.28): escritorio, Fold 7, celular y oscuro, con el servicio real contra la base efímera y las dos llaves. Encontró las casillas de 20 px al dedo y «la atiende …» repetido en cada sucursal de una plaza; arreglados. | Francisco (pidió la prueba) + sesión Claude |

---

## 9. Agenda con el proveedor (alcance ampliado, 2026-11-20)

Francisco: *«aquí entrarían las citas con ejecutivos, revisiones de negocios y planes de trabajo entre
proveedor, compras, mkt y finanzas; las citas del wms ya son parte del proceso de operación»*.

Todo vive en la misma entrada del menú, que desde DC32 (2026-11-24) se llama **«Proveedores»** y tiene cinco
apartados (§10.14). Antes eran «tres capas» con las pestañas «Agenda con proveedores» y «Acuerdos»:

| Apartado (pestaña) | Qué resuelve | Items |
|---|---|---|
| **Calendario** (§1–§6, §10) | A quién toca pedirle y quién va rezagado (sustituye la hoja 2026) | PQ.3.1–PQ.3.7, PQ.3.14–PQ.3.22 |
| **Citas** (§9.1, §10.4) | Citas con ejecutivos y visitas, con su invitación | PQ.3.8, PQ.3.12, PQ.3.13 |
| **Revisión** (§9.1–§9.2) | La revisión de negocio con el proveedor y su ficha | PQ.3.8 (la reunión), PQ.3.9 (la ficha) |
| **Acuerdos** (§9.3–§9.4) | Que lo pactado tenga dueño, fecha y se cierre; el plan de trabajo del año | PQ.3.10, PQ.3.11 |
| **Listas de precios** (anexo P) | La lista del proveedor, con vigencia; cada cambio lo autoriza el comprador | `[PQ.155]` |

### 9.1 Las reuniones

| Tipo | Para qué | Quién participa | Cuándo |
|---|---|---|---|
| **Cita con ejecutivo** | Visita o llamada: precios, lanzamientos, problemas de surtido | Compras (+ MKT o Finanzas si hace falta) | Cuando se agenda |
| **Revisión de negocio** | Cómo vamos con ese proveedor, con números (§9.2) | Compras, MKT y Finanzas | Trimestral para los 47 proveedores del 80 % de la compra; el resto a pedido (DC10) |
| **Plan de trabajo** | Qué se compromete cada área con el proveedor en el año | Compras, MKT y Finanzas | Anual (DC12) |

Cada reunión: proveedor (clave de Kepler, como la vista PQ.3.1), tipo, fecha y hora, participantes de la
Suite (usuarios) y del proveedor (nombre y contacto del ejecutivo), temas; después, una **minuta corta**
y sus **acuerdos** (§9.3). Agenda cualquiera de las tres áreas (DC9). Dato propio de la Suite (las
reuniones no dejan rastro en Kepler): tabla con `tenant_id` + auditoría; los datos de contacto del
ejecutivo viven en la base, nunca en un `.md` (repo público).

### 9.2 La ficha de la revisión de negocio (DC11) — se deriva, no se captura

Cada bloque se mide contra su fuente **antes** de pintarse; el que no se pueda medir sale declarado,
nunca en cero (regla 11).

| Bloque | De dónde sale | Estado al 2026-11-20 |
|---|---|---|
| Compra de 12 meses y tendencia | `analytics.erp_purchase_orders` (OC vivas) | medido para el corte del 80 % |
| Venta y margen de su línea, **por categoría** | venta canónica `U-D` 8 / 10 / 12 con sus excepciones (`VERDAD_ABSOLUTA` §4), producto → proveedor y → categoría | por medir. ⚠️ En 62 de 314 claves el proveedor de la OC no es el del producto (R5): hay que decidir con cuál se cuenta |
| **Share** | Participación del proveedor en la venta de su categoría **dentro de Mega Dulces**. El share de mercado externo sólo si el proveedor lo trae, como dato suyo y marcado así | interpretación por confirmar |
| **Principales clientes** | Venta por cliente en los documentos de Kepler que traen cliente (mayoreo, telemarketing, ruta); el ticket de mostrador no trae cliente | por medir |
| **Pisos de venta** | Venta por sucursal y tienda | por medir |
| **Canales** | Canal canónico (`VERDAD_ABSOLUTA` §23: el canal del presupuesto ya se arbitró una vez) | por medir |
| Cumplimiento de surtido | Fill rate OC ↔ vale (`[RA-DYN.U5]`, ya existe) | existe |
| Rezago en el calendario | Vista PQ.3.1 + reglas de PQ.3.3 | con PQ.3.3 |
| Tiempo de entrega real | OC X-A-35 → entrada X-A-40 (DC15) | por medir |
| Cartera y pagos (la revisa Tesorería, DC16) | ECA, los pagos programados (Calendario de Pagos) y la condición pactada de PGP | existe |
| Acuerdos de Mercadotecnia y su avance | `commercial.promo_agreements` + su avance de sell-out | existe; **0 acuerdos capturados** |
| Acuerdos pendientes de la reunión anterior | §9.3 | con PQ.3.10 |

### 9.3 Los acuerdos

Cada acuerdo: reunión de origen, área (Compras · MKT · Finanzas · proveedor), responsable, fecha
compromiso, estado y cierre con nota. Le aparece al responsable en «Mi trabajo». ⛔ **No es una tabla
de tareas nueva**: el contrato único de tareas (`[OR.4]`, `libs/contracts/src/work/task.contract.ts`)
prohíbe la quinta, y una compuerta la detecta. Antes de C0 se mide si una de las cuatro existentes la
recibe o si el contrato se extiende declarándola; la decisión va a un ADR. Los acuerdos de cada área
se **ligan** a lo que ya existe: MKT → su MKTN001; Finanzas → la condición de pago pactada; Compras →
ciclo, mínimos y precio del proveedor.

### 9.4 El plan de trabajo anual

Uno por proveedor y año (DC12): la reunión de plan de trabajo y sus acuerdos, agrupados por área. El
avance se lee de los acuerdos (cerrados contra el total) y, para MKT, del avance de sell-out de cada
MKTN001. No se re-captura nada que ya tenga casa.

### 9.5 La invitación de calendario (DC13)

La organización opera Google Workspace (`@megadulces.com.mx`) y la Suite ya tiene un puerto de correo
con adaptador SMTP (`libs/contracts/src/ports/mailer.port.ts`). La invitación sale como **`.ics` por
correo**, que abren Google Calendar y Outlook. Hace falta:
- extender `MailMessage` con un adjunto opcional (aditivo: los que ya mandan correo no cambian);
- ~~NO MEDIDO: si el SMTP está configurado en prod~~ **Medido el 2026-11-26** (sólo lectura,
  `servicedesk.notification_log`): el SMTP **está configurado pero Google lo rechaza**. Los 79 intentos del
  7-oct al 25-nov fallaron con `534-5.7.9 Application-specific password required`, y **nunca ha salido un
  correo** (es el bloqueo #4 de `ops/prod/README.md` §6). Falta la contraseña de aplicación en `SMTP_PASS`
  (credenciales, regla 7: Edgar);
- **los correos de la gente**: de las 18 personas con acceso a Citas (DC41), **1** tiene correo en
  `identity.users.email` (2 de 1,275 usuarios activos). De la gente del proveedor, Citas guarda nombre y
  puesto, **no** correo: hace falta el campo.

⏸️ **En espera (DC42, 2026-11-26):** se retoma al terminar el módulo Proveedores, y la conexión con Gmail
la afina Edgar.

▶️ **Retomada el 2026-12-02 (DC61–DC64): §10.26.** El correo sigue sin salir; mientras tanto la invitación lo dice y
«Agregar a mi calendario» funciona sin correo.

Sin correo configurado, la reunión se guarda igual y lo dice («invitación no enviada: correo apagado»),
nunca finge que avisó.

### 9.6 Permisos

Los de §4.1, más Mercadotecnia (`jefe_marketing`, `marketing`) y Finanzas (DC16): consultar la
agenda, agendar sus reuniones y responder sus acuerdos. Regla 20: no está entregado hasta que esté
repartido.

| Puesto (Francisco) | En prod (2026-11-20) | Permiso |
|---|---|---|
| Tesorería | rol `tesoreria`, puesto `tesoreria` («Jefe de Tesorería»): 1 persona | ver · gestionar |
| Analista de Egresos | puesto `analista_egresos` (departamento Tesorería): **0 personas y sin rol propuesto** | ⚠️ quien ocupe el puesto necesita el rol `tesoreria` o el permiso por persona; se reparte al asignarlo |

---

## 10. Cómo se revisa: reglas por alcance y visitas (2026-11-20)

Francisco: *«la revisión se hace por calendario, y ese calendario funciona por corporativo, por zona o
por sucursal»*. Sus ejemplos:

- La gerencia de compras revisa a un proveedor grande de confitería **dos veces al mes, el 15 y el
  último día**, para **todas** las sucursales. La fecha se mueve para caer de lunes a viernes.
- Un proveedor de botanas pasa **cada miércoles a Yurécuaro** y ahí se le pide. **Sólo** Yurécuaro lo
  revisa, sea fin de mes o no. El mismo proveedor pasa **los martes a Canindo**, y sólo Canindo lo
  revisa.

### 10.1 La regla (DC17, DC18)

Una regla es **proveedor × alcance × patrón × quién revisa**:

| Pieza | Valores |
|---|---|
| Alcance | **Corporativo** (todas las sucursales) · **Zona** (las sucursales de una zona) · **Sucursal** (una) |
| Patrón | **Días de la semana** (cada miércoles) · **Días del mes** (el 15 y el último) · **Cada N días** (lo que propone Kepler, §3) |
| Quién revisa | Corporativo: la gerencia de compras · Zona: la gerencia de zona · Sucursal: la propia sucursal (encargado o almacenista, compra local) |

- Un proveedor puede tener **varias reglas**, una por alcance. El de botanas tiene una el miércoles en
  Yurécuaro y otra el martes en Canindo, además de la corporativa si la hay. Las reglas no se suman:
  cada una se revisa por separado, y la sucursal sólo ve las suyas.
- DC8 sigue vigente: todas las reglas las define la gerencia de compras, incluidas las de sucursal. La
  regla dice quién **revisa**, no quién la define.

### 10.2 Lo que dice Kepler (medido 2026-11-20, recepciones y OC vivas de 12 meses)

| Medido | Valor |
|---|---|
| Proveedores que reciben en más de una plaza | **159 de 329** (93 en tres o más): la regla por plaza es común, no una excepción |
| Pares (proveedor, plaza) con 8 o más días de recepción y ≥ 70 % el mismo día de la semana | **16 de 194 en sucursales** · 31 de 110 en el CEDIS |
| En esos 16 pares de sucursal, días con OC que caen ese mismo día | **84 %** (143 de 171): el proveedor pasa, se le pide y entrega el mismo día. Es el patrón del ejemplo de botanas |
| En los 31 del CEDIS, días con OC que caen ese día | 37 %: en el CEDIS el día fijo es el de **recepción** (28 de 31 caen en miércoles), no el de revisión (R7) |
| El mismo proveedor, otra sucursal, otro día | Tostadas Guadalupe: miércoles en La Piedad Abastos (8 de 8 días) y viernes en Yurécuaro (13 de 13) |
| Proveedor del ejemplo «el 15 y el último» | 28 rondas de OC en 12 meses (≈ 2.3 al mes), coherente con dos revisiones al mes. Pero la OC sale en los días **siguientes** a la revisión, así que el día de la revisión no se ve. La vista propone «cada 8 días»: el patrón «días del mes» se **captura**, no se adivina |
| Proveedor del ejemplo de botanas | Ejemplo **ilustrativo** (Francisco): la medición de ese proveedor no aplica (R6 cerrado) |

### 10.3 Próxima fecha y estado del día (DC19)

- **Días de la semana:** el siguiente día de la lista a partir de hoy. Puede ser sábado si el
  proveedor pasa ese día (un proveedor de bolsas cae en sábado en Canindo el 76 % de las veces).
- **Días del mes:** el siguiente día de la lista; «el último» es el último día del mes. Si cae en sábado
  o domingo, se adelanta al viernes.
- **Cada N días:** la última ronda de OC (vista PQ.3.1) más N, como hoy.
- **Feriados:** la Suite no tiene un calendario de días inhábiles. Presupuestos trae una lista fija en
  una migración y la app del vendedor sólo salta el domingo. Queda como **deuda con nombre**: un
  calendario de días inhábiles compartido en `libs/` (ADR-056). Mientras tanto, la fecha se mueve a mano
  con «hoy no se pide» (DC14).
- **Estado del día, por regla:** si hay documento de Kepler (X-A-30/35) del proveedor en la plaza de la
  regla, cuenta como «se pidió». Si no, quien revisa lo marca: «se pidió fuera de Kepler» o «hoy no se
  pide», con motivo. Lo que nadie marca amanece rezagado.

### 10.4 Visitas por WhatsApp (DC20, DC21)

Francisco: *«cuando un proveedor llama para agendar visita, se hace a través de un mensaje por
WhatsApp y se le dan fechas y horas disponibles; después de una revisión, si uno necesita que el
proveedor venga por alguna causa mayor, se le habla y se le solicita visita»*.

| Flujo | Quién empieza | En la Suite |
|---|---|---|
| **El proveedor pide visita** | El ejecutivo, por WhatsApp | «Ofrecer horarios»: la Suite toma los huecos libres de quien recibe (su horario de visitas menos sus reuniones), arma el mensaje con los tres siguientes y abre WhatsApp con el texto escrito. Cuando el ejecutivo contesta, se marca el horario que eligió: la visita queda en la agenda y sale la invitación (§9.5) |
| **Mega Dulces pide visita** | Quien revisa, después de una revisión | «Pedir visita» desde la revisión o desde un acuerdo: el motivo es obligatorio y el mensaje lleva los mismos horarios. La visita queda «por confirmar» hasta que el ejecutivo elige |

- **Sin BSP.** El proveedor de WhatsApp sigue sin decidirse (ADR-006, Fase F ⏸️). El mensaje sale del
  WhatsApp de quien agenda, con un enlace `wa.me` y el texto ya escrito. La Suite **no lee** la
  respuesta: la persona marca el horario elegido. El ayudante ya existe (`linkWhatsApp` en
  `apps/vendor/src/app/modules/vendor/cotizacion.ts`); se **mueve a `libs/`** para que lo usen las dos
  apps, en vez de copiarlo (ADR-056).
- **Contacto del ejecutivo** (nombre y WhatsApp): es dato propio de la Suite. Kepler trae un número en el
  catálogo de acreedores (`kdxd.c7`) para 69 de los 340 proveedores con compra, **sin probar** que sea
  el del ejecutivo (puede ser el conmutador). Se muestra como «teléfono en Kepler» para copiarlo, pero
  nunca se usa solo. Los contactos viven en la base, nunca en un `.md`.
- **Horario de visitas** por persona que recibe (por ejemplo, martes y jueves de 10 a 14), con una
  duración por tipo de reunión. Sin horario declarado, «Ofrecer horarios» lo dice en vez de inventar
  huecos.

### 10.5 Cómo quedó (PQ.3.2 🧪 · PQ.3.3 🧪 · PQ.3.4 🧪, 2026-11-20)

**Base** (migración `20261120130156`, sin aplicar en prod):
- `commercial.purchase_review_rules`: proveedor por **clave de Kepler** (como la vista PQ.3.1; un FK a
  la ficha dejaría fuera las 24 claves con ficha borrada), alcance (`corporate` · `zone` · `branch`),
  patrón (`weekdays` ISO 1–7 · `month_days` 1–31 + «el último» · `every_n_days` 1–365), corrimiento de
  fin de semana (`friday` por defecto · `monday`), quién revisa (opcional), «fuera de ciclo hasta» con
  motivo, y baja con `deleted_at`/`deleted_by` (nunca DELETE). **Una regla viva por proveedor y
  alcance.** La zona es el `zona_code` de `analytics.v_branch_zone` (medido: LP = PH, 8 Esquinas, La
  Piedad Abastos, Yurécuaro · ZAM = Zamora Centro, Canindo · MOR = Madero, Abastos).
- `commercial.purchase_review_marks`: una marca por regla y fecha, «se pidió fuera de Kepler» u «hoy no
  se pide» con motivo de lista (DC14), nota obligatoria si es «otro», y la nueva fecha si se pospone.
- ⚠️ **El DELETE que llega por defecto (2026-11-20, PQ.3.5):** los privilegios por defecto del esquema
  `commercial` le dan a `app_runtime` `arwd` (también DELETE). El `GRANT SELECT, INSERT, UPDATE` no lo quita:
  hacía falta `REVOKE DELETE, TRUNCATE`. La primera prueba no lo vio porque corrió en una base temporal sin esos
  privilegios por defecto; contra la base local de Docker, `app_runtime` borraba reglas y marcas (2 ✘). Con el
  REVOKE: 44 ✔ en esa misma base.
- ⚠️ **La trampa del NULL:** un CHECK que da NULL deja pasar la fila. La primera versión aceptaba «días
  de la semana» sin días; el CHECK del patrón va envuelto en `COALESCE(…, false)`. La prueba lo intenta
  a propósito y demuestra en la misma base que la versión ingenua da NULL.
- Prueba `test-newdb-pq3-2-reglas-revision.js`: 44 ✔ contra Postgres real como `app_runtime` (up dos
  veces, down, y NO MEDIDO sin tablas); **4 mutantes en rojo** (sin COALESCE entran 5 reglas inválidas;
  un motivo de menos; DELETE concedido; sin el índice único).

**Dominio** (`libs/contracts/src/http/purchase-calendar.contract.ts`, funciones puras para la API y
para la vista previa de la pantalla), con decisiones técnicas de Claude:
- Un día que el mes no tiene (31 de noviembre, 30 de febrero) **se salta**; para fin de mes está «el
  último».
- Un pedido atiende primero la última fecha vencida si quedó sin atender (**pedido tarde**) y, si no, la
  siguiente a **≤ 3 días** (pedido adelantado).
- El estado lo decide la fecha más reciente: un fallo viejo ya cubierto **no** es rezago de hoy.
- Una regla no debe fechas de antes de existir (`vigente_desde`); la búsqueda mira 62 días atrás.
- «Cada N días» sin ancla no inventa fecha: sale `sin_ancla`.
- Prueba `purchase-calendar.spec.ts`: 22 ✔, **5 mutantes en rojo**. `sumarDias` y `diasEntre` se
  reusan de los contratos que ya los tenían (ADR-056).

**Actividad de Kepler por alcance** (`libs/commercial/src/lib/purchase-calendar/purchase-calendar.sql.ts`).
Qué cuenta como «atendido», elegido contra la hoja (por celda sucursal-día, jul–nov, documento a ±3 días):

| Fuente | Verde (n = 1,382) | Rojo (n = 312) |
|---|---:|---:|
| OC viva (X-A-35, estatus ≠ C) | 54 % | 30 % |
| OC incluidas las **canceladas** | 66 % | 34 % |
| OC viva + entrada aplicada (X-A-20) | 57 % | 34 % |
| Requisición (X-A-30) o vale (X-A-37) | no suman ni un caso | — |
| **Elegida: OC (también canceladas) + entrada** | **67 %** ✅ (control ≥ 67 %) | 38 % |
| La misma, con la ventana del dominio (3 días antes, tarde hasta la siguiente) | 74 % | 43 % |

- La OC **cancelada** cuenta: cancelarla no deshace que se revisó al proveedor (12 puntos del verde son
  OC canceladas después). La fuente viaja con el dato (`oc_cancelada`), así que la pantalla lo puede decir.
- El 67 % del 10-nov salía de `kdm1` crudo (X-A-30/35), que incluye las canceladas: se reproduce con las
  vistas canónicas (`erp_purchase_orders`, `erp_goods_receipts`) sin tocar `kdm1`.
- ⏱ La OC cuesta 41 ms con un año completo y la entrada 1.7 s con un año, pero 0.36 s con 62 días. La OC
  se lee un año (ancla de «cada N días») y la entrada sólo en la ventana: **445–494 ms** con las 340
  claves (medido en prod, sólo lectura). La propuesta de Kepler (~270 ms) va en su propio endpoint.
- La zona de una regla son las sucursales de su `zona_code`; el nombre sale de `zona_origen` («La Piedad»),
  no de `zona_nombre` («LA PIEDAD RD»).
- **Hallazgo para PQ.3.14:** Tostadas Guadalupe en Yurécuaro entrega **un viernes sí y otro no** (2, 16 y
  30 de octubre, 13 de noviembre). «Cada viernes» la marcaría rezagada la mitad de las semanas: la propuesta
  de día fijo tiene que proponer también el periodo (semanal = días de la semana; quincenal = cada 14 días).

**API (PQ.3.4)** — `compras/calendario`, módulo `PurchaseCalendarModule`:

| Ruta | Permiso | Qué hace |
|---|---|---|
| `GET /compras/calendario` | VER · GESTIONAR · CICLO | Reglas con su estado de hoy, alcance en palabras, quién revisa, última actividad (con fuente) y última marca; resumen por estado y la fuente dicha |
| `GET /compras/calendario/propuestas` | igual | Lo que Kepler propone (vista PQ.3.1) para los proveedores sin regla |
| `POST …/reglas` | CICLO | Define la regla; si ya hay una viva en ese alcance, **reemplaza** su patrón (mismo id, conserva marcas) |
| `POST …/reglas/:id/baja` | CICLO | Baja con quién y cuándo (UPDATE, nunca DELETE) |
| `POST …/reglas/:id/fuera-de-ciclo` | CICLO | Sale del ciclo hasta una fecha, con motivo (R2); `hasta: null` la regresa |
| `POST …/reglas/:id/marcas` | GESTIONAR | «Se pidió fuera de Kepler» u «hoy no se pide» con motivo; la misma fecha otra vez la **corrige** |

- Permisos nuevos en el enum (DC7): `COMPRAS_CALENDARIO_VER` · `_GESTIONAR` · `_CICLO`. ⚠️ **Declarados,
  no repartidos**: eso es PQ.3.6 (regla 20), junto con el alcance por sucursal de quien marca.
- Quién escribió se guarda por **id de usuario**, no por username (un username se puede renombrar, AU.34).
- Pruebas: `purchase-calendar.domain.spec.ts` (9) y `purchase-calendar.arranque.spec.ts` (12: registro,
  método, camino y permiso de las 6 rutas, con negativa) · `test-newdb-pq3-4-calendario-api.js` (regla 13):
  26 ✓ (29 ✓ con PQ.3.5) contra Postgres real como `app_runtime` con el payload de la pantalla, 3 mutantes del repositorio en
  rojo; en una base sin ODS de Kepler la consulta de actividad sale NO MEDIDO (se midió en prod).

**Falta:** PQ.3.6 (repartir permisos y alcance por sucursal), PQ.3.14 (proponer día fijo y periodo), aplicar
la migración en prod (Edgar). La pantalla (PQ.3.5) quedó en §10.6.

### 10.6 La pantalla (PQ.3.5): las preguntas antes de construir (skill `diseno` §0a/§0b)

1. **Propósito.** El acto que cierra: *¿a qué proveedor le debo la revisión hoy, y dónde?* (una pregunta,
   sin «y» de otra). Definir reglas es el acto de la gerencia, en su propia vista.
2. **Quién entra.** §4.1. Ruta nueva: sin uso que medir en `ui_usage`.
3. **El estado real (prod, 2026-11-20).** 0 reglas (la tabla todavía no existe en prod) y 340 claves con compra
   en Kepler sin regla. El primer día el trabajo **no** es revisar: es definir reglas. Por eso, sin reglas, la
   pantalla abre en «Sin regla»; con reglas, en «Por revisar».
4. **Qué se ve primero (nivel 0).** La respuesta en una línea («Se deben N revisiones: R rezagadas, la más
   atrasada desde el …; T tocan hoy. K proveedores con compra no tienen regla»), las cuentas por estado y la
   lista de lo que se debe, **el más atrasado arriba** (el orden lo da la API).
5. **Qué no se ve.**

   | Pieza | Decisión | Por qué |
   |---|---|---|
   | Los colores a mano de la hoja | fuera | el estado se deriva de Kepler o de la marca |
   | Cantidades del pedido | fuera | viven en Pedido; «Abrir en Pedido» lleva ahí |
   | Historia completa de marcas | fuera (nivel 3, pendiente) | la fila dice la última atención y la última marca |
   | Reglas al día, en «Por revisar» | fuera | están en «Semana», «Mes» y «Reglas» |
   | Quién revisa (persona) en el formulario | fuera en esta entrega | sin elegir, revisa el puesto del alcance (§10.1); elegir a la persona va con el alcance por sucursal (PQ.3.6) |

6. **Mapa de desglose.**

   | Cifra | Se abre en | Contiene | Fuente |
   |---|---|---|---|
   | Rezagadas · tocan hoy · sin fecha base | «Por revisar» | una fila por regla, con desde cuándo se debe | `GET /compras/calendario` |
   | Al día | «Semana» / «Mes» | las fechas que vienen, por día | el mismo, con `fechasDeLaRegla` en la vista |
   | Fuera de ciclo | «Reglas» | hasta cuándo y por qué | el mismo |
   | Sin regla | «Sin regla» | lo que propone Kepler por proveedor | `GET /compras/calendario/propuestas` |
   | Última atención de una regla | la fila | OC, OC cancelada, entrada o marca, con fecha | el mismo |

7. **Accesibilidad.** Proveedor por nombre (la clave de Kepler debajo) y sucursal o zona por nombre, nunca por
   código. Un buscador para todas las vistas (proveedor, clave o lugar). El estado lleva palabra, no sólo
   color. Documento fuente: la OC o la entrada se nombran con su fecha y su tipo; el folio no viaja todavía
   en la respuesta (pendiente con nombre).
8. **Ligas.** Viene de Kepler (OC y entradas) y de la vista PQ.3.1 (propuesta). Va a **Pedido**: «Abrir en
   Pedido» deja puestos al proveedor y las sucursales del alcance (`?supplier_id=&warehouse_ids=`). Si la clave
   de Kepler no tiene productos en Pedido (R5), el botón no se ofrece y la fila lo dice.
9. **¿Le toca a esta pantalla?** Sí: ver lo que se debe, marcar el día, definir reglas, sacarlas del ciclo y
   darlas de baja. El pedido se arma en Pedido. La pestaña Ciclo de Pedido y su aviso siguen hasta el
   paralelo (PQ.3.7): reemplazarlas antes sería quitar algo que funciona por algo sin probar con uso.
10. **Maqueta.** La del artefacto (Ciclos), con las vistas Por revisar · Semana · Mes · Reglas · Sin regla.
11. **Criterios.** Objetivos táctiles de 44 px en `pointer: coarse`; nada se sale a 390 px; la tabla se apila;
    los tres perfiles de prueba (escritorio, Fold 7 abierto, celular); claro y oscuro.
12. **Lo que la interfaz no resuelve.** La migración sin aplicar en prod; los permisos sin repartir (PQ.3.6);
    el folio de la OC en la fila; R5 (clave de Kepler sin productos en Pedido).

**Cómo quedó (PQ.3.5 🧪, 2026-11-20).** `/compras/calendario`, renglón «Calendario de compras» en Compras ›
Compra, justo antes de Pedido (ruta y menú aceptan VER, GESTIONAR o CICLO).

| Pieza | Qué hace |
|---|---|
| Respuesta + cifras | «Se deben N revisiones: R rezagadas (la más atrasada, … desde el …) y T tocan hoy…»; cada cifra abre su vista |
| Por revisar · Semana · Mes · Reglas · Sin regla | Semana y Mes usan `fechasDeLaRegla` del contrato (las mismas fechas que la API); sin reglas abre en «Sin regla» |
| Detalle (side-peek) | estado, patrón, las 4 siguientes, quién revisa, última atención y última marca, quién definió; acciones |
| Definir / corregir / otra regla | alcance (todas · zona · sucursal, por nombre), patrón con días tocables, vista previa de las siguientes 4, aviso si reemplaza otra regla o si al cambiar de lugar se crea una nueva; conserva quién revisa |
| Marcar | fecha (hasta 14 días adelante), «se pidió fuera de Kepler» u «hoy no se pide» con motivo de lista y nueva fecha |
| Sacar del ciclo / regresar · Dar de baja | con motivo; la baja va aparte, en rojo, con confirmación |
| Abrir en Pedido | `?supplier_id=&warehouse_ids=` (Pedido ya leía `warehouse_ids`; ahora también `supplier_id`, y una regla corporativa abre con todas las sucursales). Sin productos en Pedido para esa clave, el botón no sale y la pantalla lo dice |

API: el calendario trae además las zonas con sus sucursales (las mismas con que valida), la nota de la regla y,
por regla, la ficha y los almacenes para Pedido. Pruebas: `calendario-compras-reglas.spec.ts` 15 ✔ (vista) ·
dominio 11 + arranque 12 ✔ · `test-newdb-pq3-4-calendario-api.js` **29 ✓** (zonas, almacenes por alcance —un
mutante que devuelve todos los almacenes se pone en rojo— y la consulta de actividad ya corre también en local).

**Prueba visual** (Docker local, API en :3338 y vista en :4204, autorizado por Francisco esta vez; datos
sembrados en local con 8 reglas en los cinco estados y deshechos al terminar):

| Perfil | Resultado |
|---|---|
| Escritorio 1440×900, claro y oscuro | sin desplazamiento lateral, nada fuera; las cuatro escrituras desde la pantalla (definir una regla de sucursal, marcar, sacar del ciclo con fecha tecleada, dar de baja) guardaron y la respuesta se recalculó |
| Fold 7 abierto 750×832, táctil | **encontró**: la tabla medía 62rem y los botones quedaban fuera; Marcar/Definir de 28 px; buscador y campos del diálogo de 35–38 px. Corregido (tabla de 40rem, 44 px en táctil) y vuelto a medir: limpio |
| Celular 390×844, táctil | la tabla se apila; limpio tras las mismas correcciones |
| Consola | sin errores en los tres |

**Declarado, sin resolver aquí:**
- La «×» de cerrar de los diálogos mide 36 px en táctil: es de todos los diálogos de la Suite, no de esta pantalla.
- En celular, la respuesta y las seis cifras ocupan la primera pantalla; la lista empieza abajo.
- «Abrir en Pedido» **sin validación visual**: la base local no tiene productos en Pedido, así que el enlace no
  se ofreció; la lectura de `supplier_id` en Pedido no se ejerció en el navegador.
- Elegir a la persona que revisa no está en el formulario (revisa el puesto del alcance; se conserva la que
  hubiera). La pestaña Ciclo de Pedido y su aviso siguen hasta el paralelo (PQ.3.7).
- Observación fuera de esta pantalla: en local, tras entrar, el token desaparece del navegador a los pocos
  segundos y una recarga pide entrar otra vez. No se investigó.

### 10.7 Quién lo ve y dónde (PQ.3.6 🧪, 2026-11-20)

**La regla del alcance.** Una regla del calendario se ve y se escribe si **cabe completa** en las sucursales de
la persona (`ScopeService`, área `compras`, la misma de Pedido). Es lo de §10.1, «la sucursal sólo ve las suyas»:

| Quién (alcance) | Ve y marca |
|---|---|
| Todas las sucursales (`all`) | todas las reglas, también las corporativas |
| Una zona (sus sucursales) | las de su zona y las de cada una de sus sucursales; no la corporativa |
| Una sucursal (`own`) | sólo las de su sucursal; ni la de su zona ni la corporativa, que revisan otros |
| Sin sucursal en su ficha | nada, y la pantalla lo dice («tu ficha no tiene sucursal»), no «no hay reglas» |

El resumen y la respuesta cuentan sólo lo que la persona ve, y una línea bajo la respuesta dice que la lista
está recortada («Ves sólo las reglas de Yurécuaro…»). Marcar, sacar del ciclo, dar de baja o definir fuera del
alcance de escritura se rechaza con 403 y el nombre del alcance. Sin alcance dicho, el repositorio no supone
«todas»: falla (fail-closed).

**Permisos** (migración `20261120180734`, sin aplicar; va **después** de `20261120130156`; la gente vuelve a
entrar para recibirlos). Personas activas medidas en prod (sólo lectura) el 2026-11-20:

| Rol | Personas | Ver | Marcar | Ciclo |
|---|---:|:-:|:-:|:-:|
| `gerente_compras` | 2 | ✓ | ✓ | ✓ |
| `compras` (DC23) | 2 | ✓ | ✓ | |
| `compras_operaciones` | 1 | ✓ | ✓ | |
| `auxiliar_compras` | 5 | ✓ | ✓ | |
| `encargado_tienda` (su sucursal) | 10 | ✓ | ✓ | |
| `almacenista` (su sucursal) | 9 | ✓ | ✓ | |
| `direccion` | 3 | ✓ | | |

**El alcance que ya tenían, medido** (`identity.role_scopes` / `user_scopes`):
- `encargado_tienda`: `own` en todas las áreas, y los 10 tienen sucursal en su ficha. Nada que cambiar.
- `almacenista`: `all` en todas las áreas, así que habría visto y marcado las reglas de las 9 sucursales. La
  migración le pone `own` **sólo en Compras**. Ninguno usó una ruta de Compras en 60 días (`analytics.ui_usage`;
  Pedido no lo tienen), así que el recorte no les quita nada de hoy. ⚠️ 4 de los 9 no tienen sucursal en su ficha
  (entre ellos jefatura de CEDIS y un auxiliar de logística): no ven reglas hasta que se les asigne.
- Gerencias de zona: la de Morelia ya tiene sus dos sucursales en todas las áreas, así que ve la zona Morelia y
  las reglas de Madero y Abastos. Las otras dos tienen rol de plataforma (modo dios) y ven todo (DC22).
- La gerencia de compras de Canindo y Zamora Centro ve y define en todas (DC24).

**La pantalla** (skill `diseno`, las cinco preguntas de §0b):
1. *Qué ve y en qué orden:* lo de PQ.3.5, recortado a sus sucursales, con la línea del alcance pegada a la respuesta (terciaria).
2. *Qué no ve:* quien no define ciclos ya no tiene la vista «Sin regla» ni su cifra, ni por URL: son proveedores
   sin regla de toda la empresa, que no puede atender. La propuesta de Kepler (~0.3 s) tampoco se le pide.
3. *Accesibilidad:* sin cambios contra PQ.3.5.
4. *Ligas:* el alcance es el de Pedido (misma área), así que «Abrir en Pedido» lleva a lo que también puede ver ahí.
5. *¿Le toca?:* sí; los puestos de §4.1.

**Pruebas:**
- Dominio y arranque, 33 ✔: reglas que caben por alcance (sucursal, zona, todas, sin sucursal), recorte del
  resumen y el 403. Un mutante que deja pasar con compartir UNA sucursal pone 4 en rojo. El build de la API
  emite `ScopeService` en los `design:paramtypes` del servicio (`#414`).
- Vista, 18 ✔: el texto del alcance, con negativa (sin sucursal no se lee como «no hay reglas»).
- `test-newdb-pq3-4-calendario-api.js` **38 ✓** contra Postgres real como `app_runtime`: ver sólo su sucursal o
  su zona, y marcar, sacar del ciclo, dar de baja y definir fuera de alcance rechazados sin escribir. Un mutante
  que no revisa el alcance al escribir pone 5 en rojo. La base local tiene una sola sucursal en su zona: «la de su
  zona no la ve» se probó en el dominio, no en Postgres.
- `test-newdb-pq3-6-calendario-permisos.js` **18 ✓**: el reparto, idempotente, sin pisar una clave en `false` ni
  una regla puesta a mano; el almacenista `own` sólo en Compras con la precedencia real (`elegirRegla`); el
  `down` quita exactamente lo suyo. Un mutante que también recorta su regla general pone 2 en rojo.

**Prueba visual de punta a punta (2026-11-20, pedida por Francisco antes del PR).** Se hizo contra la API y la
base LOCALES de Docker (nunca prod), con las dos migraciones aplicadas por su `up()` real y un usuario de prueba
local por puesto. Hubo tres perfiles para quien trabaja en piso: escritorio 1440×900, Fold 7 abierto 750×832
táctil y celular 390×844 táctil.

| Puesto (prueba) | Lo que vio |
|---|---|
| Gerencia de compras | las 8 reglas, sin línea de alcance, con «Sin regla» |
| Encargado de Yurécuaro (04) | 1 regla (la suya) y la línea «Ves sólo las reglas de Yurécuaro…»; sin «Sin regla», tampoco con `?vista=sin_regla` |
| Encargado de Zamora Centro (05) | «Todavía no hay reglas de revisión para Zamora Centro…» |
| Compras con alcance 05+06 | sólo la regla de zona Zamora; «Ves sólo las reglas de Zamora Centro y Canindo…» |
| Almacenista sin sucursal | una sola frase (ver el arreglo 3) |
| Almacenista de Morelia Madero (07) | su regla (fuera de ciclo), sin botón para marcar |
| Dirección | las 8 reglas, sin un solo botón de marcar y sin «Sin regla» |

**El flujo de punta a punta:** el encargado marcó su revisión con la pantalla («se pidió fuera de Kepler»), le quedó
«Hoy no se debe ninguna revisión», y la gerencia vio esa regla «Al día» con la marca del viernes. Con la URL a
mano, el encargado intentó marcar la regla de todas las sucursales: **403** con el mensaje que nombra el alcance.

Ninguna vista ni diálogo desborda en ningún perfil. Los campos del diálogo «Marcar» miden 44 px en táctil. La
línea de alcance en oscuro: zinc-400 sobre `#09090b`.

**Lo que la prueba encontró y se arregló en este mismo item:**
1. **«Sin regla» salía por la API a quien no define ciclos.** La pantalla la escondía, pero
   `GET /compras/calendario/propuestas` pedía sólo VER, y un encargado obtenía los 2 proveedores de toda la
   empresa. Ahora pide `COMPRAS_CALENDARIO_CICLO`. Medido en vivo: encargado y dirección reciben 403 y la gerencia
   200. El arranque lo afirma («NO basta VER ni GESTIONAR»), y un mutante que regresa VER lo pone en rojo.
2. **Los 4 `::ng-deep` de PQ.3.5** subían `check:cascada` de 580 a 584 y frenaban el pre-push de todos.
   - La regla de 44 px ahora apunta a los **anfitriones** (`.cc-form p-select`, `p-datepicker`, `p-inputnumber`),
     en el CSS del componente. Su anfitrión es la caja (`cx('root')`) y lleva el atributo del componente, así que no
     hace falta `::ng-deep`.
   - Medido: escritorio 35 px, sin cambio; Fold 7 y celular, 44 px en la caja, el input y el botón; el texto del
     `p-select` queda centrado.
   - Primero se movió a `styles.css`, pero esa hoja ya trae 6 transiciones de layout. Con `main` en 49 contra el tope
     de 48 de `check:motion` (lo subió `fe1882888`, RH.17.1), el pre-push frena a quien toque `styles.css`, aunque
     no agregue ninguna. Por eso se quedó en el componente.
3. **Sin sucursal, la pantalla lo decía tres veces** (respuesta, línea de alcance y vacío), con cinco ceros y vistas
   que no le sirven. Ahora queda una sola frase, sin tira, sin vistas y sin buscador.

**Hallazgos fuera de este item** (no se tocan aquí):
- La «X» de cerrar de todo `p-dialog` mide 36 px en táctil y no tiene nombre para lector de pantalla.
- **El interceptor cierra cualquier sesión ante cualquier 401** (`auth.interceptor.ts`), también ante el de una
  petición que salió SIN token. Al dar clic en «Iniciar sesión», el aviso de uso de `/login` sale sin token. Si su
  401 llega después del 201 del login, borra la sesión recién abierta y la persona vuelve al login con «tu sesión
  expiró». La prueba lo reprodujo con un robot que entra en milisegundos. **No se midió en prod.**

**Falta:** elegir a la persona que revisa en el formulario. Las migraciones ya están en prod (abajo) y DC22–DC24
las aprobó Francisco el 2026-11-21 tal como se propusieron.

**En prod (2026-11-21):** #588 (squash `51a1d9238`); migraciones en los lotes 1230 y 1231; los 7 roles con sus
claves y `_CICLO` sólo en `gerente_compras`. Al soltar: 0 reglas, 0 marcas.

### 10.8 El día fijo por sucursal (PQ.3.14, 2026-11-21)

Con 0 reglas en prod, la gerencia tiene que definir las de ~340 proveedores. «Sin regla» ya trae la propuesta
corporativa de Kepler («cada N días»). PQ.3.14 agrega la propuesta **de sucursal**: donde el proveedor pasa, se le
pide y entrega el mismo día de la semana, la regla ya viene armada y definirla es aceptarla.

**La fuente, sin vista nueva ni migración.** Es la MISMA consulta de actividad del calendario
(`SQL_ACTIVIDAD_KEPLER`: OC también canceladas + entradas, por plaza), leída 12 meses, y una función pura en el
dominio (`diaFijoDeActividad`). Medido en prod (sólo lectura) el 2026-11-21:

| Medido | Valor |
|---|---|
| Costo de la consulta, 340 claves, 12 meses | **1.2 s** (dos corridas) |
| Sólo la OC, sin la entrada | no sirve: no ve 9 de los 16 pares (la compra local entra sin OC), y sin el filtro por clave tarda 95 s |
| Pares (proveedor, sucursal) con ≥ 8 días y ≥ 70 % el mismo día, fuera del CEDIS | 15: 14 con periodo de 7, 14, 21 o 28 días y 1 irregular (cada 49) |
| Con «sigue con ese ritmo» (≥ la mitad de las fechas que tocaban en las últimas 13 semanas) | **12 reglas para 10 proveedores**: 8 cada semana, 2 cada 14 días, 1 cada 21 y 1 cada 28 |

**El criterio, y por qué cada pieza:**
- ≥ 8 días con orden o entrada en 12 meses: con menos, cualquier día «es fijo».
- ≥ 70 % en el mismo día: el umbral con el que se midieron los 16 pares de §10.2.
- El periodo es la mediana entre esos días, si es 7, 14, 21 o 28. Cada 14 cubre al proveedor de tostadas de
  Yurécuaro (13 de 13 viernes, uno sí y otro no), que es el ejemplo de §10.2. Otro intervalo no es un día fijo.
- **Sigue con ese ritmo.** La primera versión pedía sólo «su última vez no tiene más de tres periodos». El
  **control** la tumbó: se corrió cada regla propuesta con `estadoDeRegla` sobre los últimos 180 días. Un par con
  racha semanal en abril y una OC suelta hoy habría amanecido **rezagado 97 de cada 100 días**. Con el ritmo
  reciente queda fuera, igual que un par mensual con 1 de 3. Las 12 que quedan amanecen rezagadas entre el 3 % y
  el 36 % de los días, contando que nadie marcó nada.
- Sólo sucursales con zona. En el CEDIS el día fijo es el de recepción, no el de revisión (R7).
- `cada 7` se guarda como «días de la semana»; 14, 21 y 28 como «cada N días», contando desde la última actividad
  de esa sucursal (la del alcance de la regla, no la corporativa).

**Las cinco preguntas** (skill `diseno` §0b), antes de la plantilla:
1. *Qué ve y en qué orden:* en «Sin regla», bajo lo que Kepler propone para la empresa, una línea por sucursal con
   día fijo («Yurécuaro: un viernes sí y otro no · 5 de 6 viernes en las últimas 13 semanas»). La línea es el
   botón, y abre el formulario ya lleno: sucursal, patrón y fecha base.
2. *Qué no ve:* el CEDIS, los irregulares, los que perdieron el ritmo y el detalle de 12 meses. Ese detalle va en
   el formulario, en una frase.
3. *Accesibilidad:* un clic del renglón al formulario lleno. El formulario muestra las próximas fechas antes de
   guardar. El buscador ya encuentra por nombre de sucursal.
4. *Ligas:* la regla guardada sale en «Reglas» y la ve el encargado de esa sucursal (alcance de PQ.3.6).
   Definir primero la regla corporativa **no** borra la propuesta de sucursal. El proveedor sigue en la lista
   como «ya tiene N reglas» mientras le falte la de esa sucursal, y no cuenta como «sin regla».
5. *¿Le toca?* Sí: «Sin regla» es donde nacen las reglas, y sólo quien define ciclos la ve.

**Si la consulta de 12 meses falla**, por ejemplo en una base sin el ODS de Kepler o por un tiempo agotado:
- Va en un SAVEPOINT.
- La respuesta declara `dia_fijo.measured: false` con su nota, y la pantalla lo dice.
- La propuesta por ciclo se entrega igual, y la causa queda en el registro de la API.
- Probado rompiendo a propósito la columna de plaza dentro de una transacción revertida en Postgres local: se
  declaró «no medido» y la transacción siguió viva.

**Pruebas (🧪, 2026-11-21):**
- **Dominio, 29 ✔.** Controles con pares medidos: un viernes sí y otro no se lee cada 14, y cada 49 días no es un
  día fijo. Bordes exactos: 70 % y 67 %, 8 días, el ritmo reciente con 7 de 13 y con 6 de 13. El CEDIS y una plaza
  que no es sucursal quedan fuera. El reparto `repartirPropuestas` no deja que la regla corporativa borre la de
  sucursal. Cinco mutantes en rojo: umbral de 60 %, sin ritmo reciente, también el CEDIS, cualquier periodo y sin
  filtrar por la regla de sucursal.
- **La función real sobre la actividad de prod** (JSON leído en sólo lectura) da las 12 reglas para 10
  proveedores de la tabla de arriba.
- **Vista, 21 ✔** (el texto del día fijo) y **componente, 8 ✔**. El componente pinta la línea, el clic deja el
  formulario lleno con la fecha base de la sucursal y la vista previa da el viernes 27 de noviembre. El que ya
  tiene regla sigue en la lista y no cuenta como «sin regla». Si no se midió, se dice. Guardar desde «Sin regla»
  no abre el detalle y el aviso dice la sucursal; desde «Reglas» sí lo abre. Tres mutantes en rojo: la
  evidencia que se queda pegada, las pendientes que se pierden y el detalle abierto de nuevo en «Sin regla».
- **`test-newdb-pq3-4-calendario-api.js`, 41 ✓**, contra Postgres real como `app_runtime`. El día fijo se declara
  (`measured` igual a si la base tiene la actividad) y las dos listas salen con las columnas reales.
- **Prueba negativa en Postgres local.** Con la columna de plaza rota dentro de una transacción revertida, el día
  fijo se declara no medido, la propuesta por ciclo sigue y la transacción sigue viva.
- `check:pantalla compras-calendario` tipa y cumple las 10 reglas. `nx build view` (desarrollo) compila.

**Prueba visual de punta a punta (2026-11-21, Docker local, API y vista locales; 0 fallas):**
- **Datos.** Se sembraron OC de prueba en el `kdm1` local para dos proveedores:
  - uno sin regla, con viernes por medio en Yurécuaro (5 de 6 recientes) y cada martes en Morelia Madero;
  - otro con regla corporativa, con cada jueves en Morelia Abastos y cada lunes en el CEDIS, que no debe salir.
  - **Control:** antes de la pantalla, `leerPropuestas` sobre esa base devolvió exactamente esas tres sucursales.
- **Quién lo ve.** Entró la gerencia de compras; el encargado de sucursal pide la propuesta y recibe 403.
- **Tres perfiles:** escritorio 1440×900, Fold 7 abierto 750×832 táctil y celular 390×844 táctil.
  - Sin desplazamiento lateral y nada fuera de la pantalla.
  - Con el dedo, todo mide 44 px o más, salvo la X de cerrar del diálogo, que mide 36 px.
- **El flujo.** Se aceptaron las tres propuestas una tras otra:
  - cada una guardó con 201;
  - el renglón cambió («ya tiene 1 regla; falta la de su sucursal»);
  - al final los dos proveedores salieron de la lista, y «Reglas» muestra las 3 de sucursal con su encargado y «Al día».
- **Teclado.** Tab llega a la línea, con anillo de foco, y Enter abre el diálogo armado.
- **Modo oscuro:** revisado en la captura.
- **Lo que encontró, ya corregido:**
  - **En el celular la celda «Kepler propone» salía en cuatro columnas de una palabra.** La tabla apilada (`.dt-stack`)
    hace flex la celda, y cada línea era un hijo. Ahora las celdas de varias líneas van en un solo hijo
    (`.cc-celda`). Se mide que las líneas queden apiladas: misma orilla y cada una más abajo. Control: al quitar el
    envoltorio en la página, la medición da «no apilado».
  - **Guardar desde «Sin regla» abría el detalle encima de la lista:** un clic más por cada propuesta. Ya no se
    abre ahí. El aviso dice dónde quedó la regla: «Regla creada: … en Yurécuaro, cada 14 días.»
  - «(la última, vie 13 nov) .» traía un espacio de más antes del punto.
- **Lo que no es de esta pieza (declarado):**
  - La X de cerrar los diálogos de PrimeNG mide 36 px con el dedo en todos los diálogos (ya estaba en PQ.3.5/3.6).
    Arreglarla es de la hoja global. «Cancelar» sí mide 44 px.
  - La campana de avisos pide `finance/goods-receipts/devueltas`, y la API local da 404 («Cannot GET»).

### 10.9 La hoja de las próximas semanas contra la Suite (2026-11-21)

Francisco compartió la hoja con las fechas de las próximas semanas (18-nov → 28-dic: 17 días, 30 nombres,
27 proveedores; uno se revisa en dos alcances, así que son 28 reglas) para cargarla y que la gerencia llegue a un calendario con lo que ya conoce. **La hoja no se
importa** (§2, regla 1): se simuló qué reglas la reproducen con el código real del calendario
(`armarCalendario`, cargado por ts-node como en `test-newdb-pq3-4`) contra la actividad de Kepler en prod, en
sólo lectura y sin escribir nada.

**Quién es quién.**
- 21 proveedores salen por el nombre de su ficha.
- 6 nombres son marcas, nombres comerciales o razones sociales viejas: «identificadores cotidianos; lo
  correcto es la línea del catálogo» (Francisco). En Kepler, la «línea» (`kdii.c3` → `kdig`) guarda razones
  sociales viejas, no la marca: la marca vive en la **descripción del artículo**. Por ahí se ubicaron: los
  artículos cuya descripción lleva la marca → a qué proveedor se les compró en 12 meses (líneas de OC).
  - **Control:** dos proveedores conocidos dan su clave.
  - Los 6 salen con un proveedor claro (entre 12 de 14 y 22 de 25 de sus artículos), sin contar las claves
    de sucursal propia ni una clave que aparece en casi todas las marcas.
  - En uno, la ficha con el nombre de la marca no tiene compra en 12 meses: la marca se le compra a otro
    proveedor.
- ⛔ Un cruce por **coincidencia de fechas** (OC a ±3 días de las de la hoja) **no pasó su control** y se
  descartó: a un proveedor de compra frecuente todo le coincide, y los dos conocidos no salían arriba.

**Qué reproduce la Suite** (fechas de la hoja del 21-nov al 28-dic):

| Cómo los revisa la hoja | Reglas | Fechas de la hoja que la Suite da igual |
|---|---:|---:|
| Cada semana, el mismo día | 5 | **21 de 24** (2 a un día; 1 viernes extra de la hoja) |
| Cada 2 semanas, el mismo día | 3 | **0 de 7**: «cada 14 días» cuenta desde la última actividad, que no cae ese día → PQ.3.15 |
| Una sola fecha próxima, que elige el comprador en cada ronda | 20 | **2 de 19** con el ciclo de 12 meses de Kepler → PQ.3.16 |
| **Total** | **28** | **23 de 50 (46 %)** |

- **De qué se cuenta «cada N días».** El §10.3 dice «la última ronda de OC»; el código toma la última OC
  **o entrada** (`actividadDeLaRegla`). Anclar sólo en la OC no cambia el total (23 de 43 sobre las primeras
  22 reglas) pero sí mueve fechas sueltas: la entrada no es la causa del desacuerdo. Se decide en
  PQ.3.16, con antes/después (regla 15).
- **Fin de semana.** Las reglas «cada N días» darían 49 fechas: 8 en sábado y **3 en domingo**. El
  corrimiento de fin de semana (DC19) sólo aplica a «días del mes».
- **Feriados.** Las semanales de viernes marcan el 25-dic. Mientras no haya calendario de días inhábiles
  (§10.3, deuda con nombre), ese día se marca «hoy no se pide».

**Qué se carga.** Sólo las 5 semanales, por la API de la pantalla, con la sesión de quien define reglas
(DC8) y una nota de origen. **Las captura la jefa de compras desde la pantalla** (Francisco, 2026-11-22), así quedan
definidas por ella; al 22-nov, nada se escribió en prod. Las otras 23 esperan a PQ.3.15 y PQ.3.16: cargadas hoy, la Suite mostraría fechas
que contradicen la hoja, lo contrario de lo que se busca. Los nombres y claves viven fuera del repo (es
público), en el scratch de la sesión.

**Quién define (DC25).** `COMPRAS_CALENDARIO_CICLO` lo tiene sólo `gerente_compras` (2 personas, medido
en prod). De las dos personas con el conocimiento, una está en ese rol y la otra en `compras_operaciones`,
que ve y marca pero no define. Decidido (2026-11-22): define la jefa actual, y se rastrea quién definió y quién
cambió cada regla. **Medido:** la base ya guarda `created_by`, `updated_by` y `deleted_by`, pero la pantalla sólo
dice «Definida por» con quien la CREÓ: si otra persona cambia el patrón (guardar sobre una regla viva la
reemplaza), sigue nombrando a la primera, y eso afirma lo que no es. El patrón anterior no se guarda en ningún
lado. El repo no tiene un historial genérico (cada módulo tiene el suyo) → PQ.3.17.

### 10.10 El embudo de llenado (2026-11-22)

Francisco: *«un embudo de decisiones para llevar el avance de adopción del calendario en relación a importancia
económica y número de operaciones, para el rápido llenado; una vez lleno, se estarían editando las reglas como
hoy cada quien llenaba el Drive»*.

**Medido el 2026-11-22 en prod (sólo lectura), con el código real del calendario** (`leerCalendario` y
`leerPropuestas`) y las OC vivas de 12 meses (X-A-35, estatus ≠ C, sin claves de sucursal propia): 340
proveedores, 10,382 OC, **0 reglas vivas**.

**Las dos importancias no ordenan igual:**

| | Para el 50 % | Para el 80 % |
|---|---:|---:|
| De la **compra** (monto) | 10 proveedores | 48 |
| De las **OC** (operaciones) | 22 proveedores | 84 |

De los 22 que hacen la mitad de las OC, sólo 8 pesan en dinero: los otros 14 son compra local de todos los
días, poca plata y mucho trabajo. Ordenar sólo por dinero los dejaría al final.

**El embudo (tres escalones, en este orden):**

| Escalón | Quiénes | Proveedores | % de la compra | % de las OC | Decisión que lo saca |
|---|---|---:|---:|---:|---|
| 1 | Los que hacen el 80 % de la compra **o** el 50 % de las OC | **62** | **82.8** | **65.8** | 55 confirmar el ciclo de Kepler · 3 aceptar día fijo · 4 compra continua (días de la semana) |
| 2 | El resto con compra recurrente | 184 | 15.4 | 32.4 | 177 confirmar el ciclo · 7 aceptar día fijo |
| 3 | Ocasionales (una o pocas compras en 12 meses) | 94 | 1.8 | 1.8 | en bloque: ciclo largo o «fuera de ciclo» con motivo |

- **Avance de la adopción** = proveedores con decisión (regla viva o fuera de ciclo), en % de la compra y % de
  las OC; después, cuántos de ellos están **al día**. Hoy: 0 de 340 (0 %).
- De los 62 del escalón 1, unos 36 aparecen en la hoja 2026 (cruce aproximado por nombre del 10-nov): la
  Suite cubriría proveedores que la hoja no tiene.
- **Lo que no está medido:** cuánto tarda cada decisión en la pantalla (estimado: un diálogo por proveedor).

**Después del llenado (fase 2):** las reglas se mantienen como hoy se llena el Drive. Lo decidió Francisco (DC26, abajo).

**En la Suite: PQ.3.18.** El embudo vive en «Sin regla» para que el avance sea el de hoy y no una foto:
- la lista ordenada por escalón;
- el medidor de adopción («con regla: N de 340 · X % de la compra · Y % de las OC»);
- la decisión en bloque para los ocasionales.

Mientras tanto, la medición se repite a pedido con el script de la sesión, sin escribir en prod.

**PQ.3.18: las preguntas antes de construir** (skill `diseno` §0a, 2026-11-22):

1. **Propósito.** «¿A qué proveedor le defino la regla ahora, y cuánto llevo?». Cierra el acto de *definir la siguiente
   regla que más pesa*.
2. **Quién entra.** Quien define reglas: `gerente_compras` (2 personas) y el modo dios (Francisco, Dirección). Uso
   medido el 21-nov: una consulta al calendario (Dirección), 0 reglas.
3. **Estado real.** 0 de 340 proveedores con regla. El trabajo está detenido en el primer paso: nadie sabe por dónde
   empezar. La lista de hoy va por la siguiente fecha que propone Kepler, no por lo que pesa.
4. **Qué ve primero (nivel 0).** Una línea: «Con regla: N de 340 proveedores · X % de la compra · Y % de las OC».
   Debajo, los tres escalones con su avance. La lista empieza por el escalón 1, de mayor a menor peso.
5. **Qué no ve.** El monto en pesos: el peso va en % de la compra, porque decide igual y no expone cifras. Los
   proveedores con regla no se listan uno por uno: ya están en «Reglas».
6. **Mapa de desglose.**

   | Cifra | Dónde se abre | Qué contiene |
   |---|---|---|
   | Avance total | — | es la suma de los escalones de abajo |
   | Avance de un escalón | un clic: la lista se filtra a ese escalón | sus proveedores sin regla |
   | Peso de un proveedor (% compra · OC) | su renglón | rondas de 12 meses y la propuesta de Kepler |
   | Proveedor | «Definir regla» (ya existe) | el diálogo con la propuesta armada |

7. **Accesibilidad.** Cada escalón es un botón con nombre («Ver sólo el escalón 1»), alcanzable con Tab. El escalón
   también va en texto, no sólo en color. El buscador sigue igual.
8. **Ligas.** Viene de Kepler (OC X-A-35, la vista PQ.3.1) y va a la regla («Definir regla» → «Reglas»).
9. **¿Le toca a esta pantalla?** Sí: «Sin regla» es donde se definen las reglas. No se crea otra pantalla.
10. **Maqueta.**

    ```
    Con regla: 0 de 340 proveedores · 0 % de la compra · 0 % de las OC
    [Escalón 1 · 80 % de la compra o 50 % de las OC]  0 de 62 · 0 de 82.8 % de la compra · 0 de 65.8 % de las OC
    [Escalón 2 · el resto con compra recurrente]       0 de 184 · …
    [Escalón 3 · ocasionales]                          0 de 94 · …
    Proveedor | Peso (% compra · OC · rondas) | Kepler propone | Última orden | Sucursales | Definir regla
    ```

    Cambia contra hoy: el medidor, el orden y la columna «Peso», que absorbe «Rondas en 12 meses». Se conserva todo lo
    demás, incluido el día fijo por sucursal (PQ.3.14).
11. **Criterios.**
    - El medidor cuadra con una consulta independiente.
    - Con cero reglas dice 0 %, no vacío.
    - Una regla dada de baja sale del avance (prueba negativa).
    - Si la compra de 12 meses no se puede leer, se **declara** («el peso no se midió») y la lista sigue en el orden
      de hoy.
12. **Lo que no resuelve.**
    - La decisión en bloque de los ocasionales necesita definir qué regla llevan: ciclo largo, o «fuera de ciclo» con
      motivo (que exige una regla antes). **Queda para después de esa decisión.**
    - El peso es el monto de las OC vivas, no lo recibido.

**Después del llenado (DC26, Francisco 2026-11-22).**
- El **patrón lo decide la jefa de compras**.
- Si un comprador no avanzó, puede:
  - **posponer** («hoy no se pide» con nueva fecha; ya existe);
  - hacer una **revisión extemporánea** (marcar «se pidió fuera de Kepler» en cualquier fecha, o que caiga la OC;
    ya cuenta como atendida);
  - **ajustar la regla sólo para su sucursal o su zona** (nuevo → PQ.3.19).

**Cómo quedó (PQ.3.18 🧪, 2026-11-22): (a) el orden y (b) el medidor. Sin migración ni vista nueva.**
- **API.** `GET /compras/calendario/propuestas` trae `embudo` (avance total y por escalón, en % de la compra y de las
  OC) y el `peso` de cada propuesta (escalón, % de la compra, OC de 12 meses). La lista llega ordenada por escalón y
  peso.
  - La compra de 12 meses es una consulta nueva (`SQL_COMPRA_DOCE_MESES`, OC vivas) dentro de un SAVEPOINT. Si falla,
    se declara `embudo.measured: false` con nota, y la lista queda en el orden de Kepler.
  - El escalón lo calcula una función pura (`armarEmbudo`). Es del proveedor, no de si ya tiene regla.
- **Pantalla.** En «Sin regla» va primero «Con regla: N de 340 proveedores · X % de la compra · Y % de las OC», y
  debajo los tres escalones.
  - Cada escalón es un botón que filtra la lista a ése (`aria-pressed`, y lo dice); otro clic vuelve a todos.
  - La columna «Peso en la compra» absorbe a «Rondas en 12 meses».
  - Sin la compra medida, lo dice en vez de pintar 0 %.
- **Control en prod (sólo lectura).** El repositorio real da lo mismo que la medición independiente de la sesión:
  62/184/94 proveedores, 82.8/15.4/1.8 % de la compra, 65.8/32.4/1.8 % de las OC y **0 proveedores en un escalón
  distinto**. Las propuestas tardan 2.9 s en prod con la compra incluida.
- **Pruebas.**
  - Dominio: 36 ✔. Cinco mutantes en rojo: sólo por dinero, umbral de 70 %, ocasional con día fijo, contar sin reglas
    vivas, y entrar al cruzar el umbral.
  - Vista: 27 ✔. Componente: 14 ✔, con 3 mutantes en rojo (sin orden, filtro que no filtra, escalón que no se suelta).
  - `test-newdb-pq3-4`: 45 ✓ contra Postgres real, con la negativa «definir una regla sube el avance; darla de baja lo
    regresa».
  - Negativa local: con la consulta de la compra rota, el embudo se declara no medido y la transacción sigue viva; sin
    el SAVEPOINT, la prueba se pone roja.
  - `check:pantalla` tipa y cumple las 10 reglas. `nx build view` (desarrollo) compila.
- **Prueba visual de punta a punta (2026-11-22, Docker local, API y vista locales; 0 fallas, 43 ✓).** Francisco
  autorizó levantar los servidores.
  - **Datos.** La base local preparada como en PQ.3.14 (8 reglas de muestra, 9 sucursales con zona, OC sembradas):
    10 proveedores con compra, 7 con regla.
  - **Control.** Antes de abrir la pantalla, el total de la API cuadra con un conteo independiente en la base (7 de 10).
    La línea de la pantalla se compara contra la misma fórmula escrita aparte.
  - **Perfiles:** escritorio 1440×900, Fold 7 abierto 750×832 táctil, celular 390×844 táctil, y escritorio en oscuro.
    Sin desplazamiento lateral, nada fuera de la pantalla, y lo nuevo mide 44 px o más con el dedo.
  - **Flujo.**
    - El escalón 1 filtra la lista a sus 2 proveedores y lo dice; otro clic regresa a los 4.
    - Con teclado, Tab llega al escalón con anillo de foco y Enter filtra.
    - En el celular, el peso queda apilado bajo su rótulo.
    - **Escribe una vez:** definir desde la pantalla la regla del primero de la lista (36.4 % de la compra) da 201, y el
      medidor pasa de «7 de 10 · 58.9 % de la compra · 72 % de las OC» a «8 de 10 · 95.3 % · 78.3 %».
  - **Lo que encontró, ya corregido:**
    - **En el celular el % se separaba de su número** («68.1» en un renglón y «% de las OC» en el siguiente). Ahora va
      un espacio que no se parte (U+00A0), también en el nombre de los escalones. La prueba mide que llegue así al
      DOM. ⚠️ El primer lector de la prueba lo ocultaba: normalizaba con `s`, que también se come ese espacio.
    - **Un escalón vacío decía «0 de 0 proveedores · 0 % de 0 %…».** Ahora dice «Ningún proveedor en este escalón».
    - **El embudo quedaba pegado a la nota de abajo**, y la línea «Viendo sólo el escalón…» quedaba entre dos notas.
      Ahora el embudo tiene aire, y el filtro se dice pegado a la tabla que filtra.
  - **Lo que no es de esta pieza (declarado):** la campana de avisos pide `finance/goods-receipts/devueltas` y la API
    local da 404, igual que en PQ.3.14. No se vio en prod con datos reales.
  - La base local se dejó como estaba: las reglas que escribió la prueba se borraron, y la preparación se deshizo en
    orden inverso.
- **Enviado como #602** (2026-11-22, sin migración). En el CI pasaron las obligatorias; el rojo de Lint & test es heredado de `main` (`f5cf83019`, con los mismos tres rojos).

**Cómo quedó (c), los ocasionales en bloque (DC27, 2026-11-22; va en su propio PR, después de #602):**
- **API.** `POST /compras/calendario/reglas/ocasionales` con `{ supplier_codes }` (las claves que muestra la pantalla).
  - El servidor vuelve a medir el embudo y **sólo toca las que HOY son ocasionales sin regla**. A cada una le pone la
    regla corporativa «cada 180 días» y la saca del ciclo 26 semanas, con motivo y con quién. Las demás las devuelve
    como omitidas, con su motivo.
  - Pide `COMPRAS_CALENDARIO_CICLO` y alcance de escritura en todas las sucursales.
  - Todo en una transacción. Sin el embudo medido, no escribe a ciegas.
- **Pantalla.** En el escalón 3, el botón «Sacar del ciclo a los N» (sólo si hay ocasionales sin regla).
  - Antes de hacer nada, el diálogo dice qué va a hacer: la regla, la fecha de regreso, el motivo y unos nombres.
  - Al guardar, el aviso dice cuántos quedaron, hasta cuándo, y cuántos no se tocaron.
- **Pruebas.**
  - Contrato: 24 ✔. Arranque: la ruta nueva con su permiso.
  - `test-newdb-pq3-4`: 50 ✓ contra Postgres real, con un ocasional sembrado en el ODS dentro de la transacción
    (se revierte). Verifica:
    - la regla y su fuera de ciclo, con quién;
    - la clave no ocasional, omitida y sin tocar;
    - repetir no duplica;
    - en el calendario sale «fuera de ciclo»;
    - sin alcance de todas, 403, también con una lista sin ningún ocasional.
  - Cuatro mutantes en rojo: escribir cualquier clave, no exigir el alcance, no sacar del ciclo, aceptar la lista vacía.
  - Vista: 29 ✔. Componente: 18 ✔, con 3 mutantes en rojo (mandar todas las claves, botón sin ocasionales, cerrar el
    diálogo al fallar).
  - `check:pantalla` cumple; `nx build view` y `nx build api` compilan.
- **Prueba visual de (c), de punta a punta (2026-11-22; Francisco: «inicia prueba visual»; Docker local, API y vista
  locales): 0 fallas (35 ✓).** Se sembraron dos ocasionales de una sola OC en el ODS local.
  - **API.** Salen como ocasionales sin regla. El encargado (sin la clave) recibe 403, y tras el 403 siguen los dos sin
    regla.
  - **Perfiles:** escritorio, Fold 7 abierto y celular táctiles, y escritorio en oscuro.
    - El botón dice «Sacar del ciclo a los 2».
    - El diálogo dice, antes de hacer nada, la regla, la fecha de regreso (hoy + 182 días), el motivo y a quién toca.
    - El diálogo cabe en la pantalla, y Cancelar cierra sin escribir.
    - Con teclado, Tab llega al botón con indicador de foco, Enter abre el diálogo y Escape lo cierra.
  - **Escribe una vez.** Responde 201 con `definidas: 2`.
    - El aviso dice cuántos quedaron, hasta cuándo y con qué regla.
    - El escalón 3 queda «2 de 2» y el botón desaparece.
    - En la API las dos reglas son corporativas, «cada 180 días», fuera de ciclo hasta la fecha y con motivo, y
      «Reglas» las muestra así.
  - **Encontró, ya corregido:** con el dedo, el botón del escalón 3 medía **28 px**, porque vive en el embudo, fuera de
    `.cc-acc`, y no le alcanzaba la regla táctil. Ahora mide 44.
  - **Declarado:** la X de cerrar de PrimeNG mide 36 px con el dedo, como en todos los diálogos.
  - La base local se dejó como estaba.
- **Al día con `main` (2026-11-24).** #602 ya está en prod con (a) y (b), y `main` ya trae PQ.3.15, PQ.3.21 y PQ.3.22
  (#617), que tocan los mismos archivos. (c) se rearmó encima sin cambiar su código: los choques eran métodos nuevos uno
  junto a otro e importaciones reacomodadas.
  - **El manual enseña el botón** (lección G2): el botón en la figura del embudo, el bloque «Los ocasionales, de una
    vez» con lo que hace el diálogo, la fila «Compra una o pocas veces al año» de «¿Cada cuándo?», y sale de las dos
    listas de lo que todavía no está en la Suite. El candado del manual pasa; sin esas líneas se ponía en rojo por
    «Sacar del ciclo a los ocasionales».
  - **Re-probado con todo junto:** `test-newdb-pq3-4` 50 ✓, `test-newdb-pq3-21` 23 ✓ y `test-newdb-pq3-6` 18 ✓ contra Postgres real; `libs/contracts` 45 ✔ y
    `libs/commercial` 53 ✔ (calendario); pantalla, reglas y manual 52 ✔.
  - **Falta:** el PR, su CI, el merge, soltar (sin migración) y verlo en prod.

### 10.11 El manual de capacitación (PQ.3.20, 2026-11-23)

Francisco pidió un manual «muy gráfico para capacitar desde 0 al personal» y, ya hecho, *«¿en qué parte de la Suite va a
vivir el manual?»*.

- **Qué es.** Un HTML en `apps/view/src/assets/manuales/calendario-compras.html`, en dos partes:
  - la **Parte 1**, para todos: palabras, pantalla, estados, rutina, marcar, detalle, «Semana» y «Mes»;
  - la **Parte 2**, para la gerencia: el embudo, qué regla va, definir con los tres patrones, varias reglas, corregir,
    pausar o dar de baja y su revisión semanal.
  - Lleva maquetas con los rótulos exactos de la pantalla, casos, dos autoevaluaciones y la guía para quien capacita.
  - Los proveedores de los ejemplos son inventados. Las cifras son conteos y porcentajes, como en este anexo, sin
    montos ni nombres de personas.
- **Dónde vive** (decisión de diseño, sesión Claude): en la propia pantalla, con el botón «Manual» del encabezado, que lo
  abre en otra pestaña para que la pantalla de trabajo se quede donde estaba. Descartado:
  - **un marco dentro de la Suite:** `nginx.conf` no deja enmarcar la app ni a sí misma (`X-Frame-Options: DENY` y
    `frame-ancestors 'none'`; aflojarlo es la decisión abierta `[AU.33]`, de una persona);
  - **Tareas › «Manual por puesto»:** son las normas de operación de cada puesto, no el uso de una pantalla;
  - **sólo fuera de la Suite:** el personal de compras y de las sucursales no tiene cuenta en la herramienta donde se
    redactó.
- **Cómo se sirve.** nginx lo da por `location /` con `no-cache` (el regex de assets de larga caché no incluye
  `.html`). La CSP ya admite su script en línea y sus fuentes. El service worker lo guarda en el grupo «assets» y lo
  renueva con cada despliegue. Sigue el tema que la persona eligió en la Suite (mismas claves que `ThemeService`).
- **El primitivo (ADR-056).** `app-manual-link`, en `shared/components/manual-link/`: la siguiente pantalla con manual
  pone su HTML en `assets/manuales/` y una línea en su encabezado. Mide 44 px con el dedo, y su nombre accesible dice
  qué manual es y que se abre aparte.
- **Las cinco preguntas** (skill `diseno` §0b):
  1. *Qué ve y en qué orden:* la pantalla no cambia. «Manual» es terciario, junto a «cargado ahora», y no compite con la
     respuesta ni con «Marcar».
  2. *Qué no ve:* ni un recorrido guiado ni un aviso fijo de «¿eres nuevo?» que estorbe a quien ya la usa.
  3. *Accesibilidad:* a un clic, desde la pantalla de la que habla; con teclado (es un enlace); nombre accesible completo.
  4. *Ligas:* con la capacitación (la guía para quien capacita va dentro del manual).
  5. *¿Le toca?:* sí. El manual es de esta pantalla y lo ve quien ve el calendario, con el mismo permiso; no pide clave
     nueva.
- **El candado** (`calendario-compras-manual.spec.ts`). Saca de la pantalla sus rótulos y exige que cada uno esté en el
  manual. Lee de su código las opciones, las cifras, los botones, los rótulos de los formularios, las columnas, los
  títulos de los diálogos, los estados, los motivos y los escalones. En `origin/main` son 65, y todos están.
  - Control: un rótulo inventado no está en el manual.
  - Mutante: un manual sin «Pasa al lunes» y «Fuera de ciclo hasta» da rojo y los nombra.
  - La negativa real la dio el árbol local: el diálogo de PQ.3.18 (c), «Sacar del ciclo a los ocasionales», lo puso en
    rojo solo. **Cuando (c) se envíe, su PR tiene que enseñar ese botón en el manual.** Hecho en ese PR (2026-11-24).
- **Pruebas.**
  - El botón, 3 ✔. El componente del calendario, 18 ✔. El candado, verde contra `origin/main`.
  - `check:pantalla` cumple las 10 reglas. «Sin emojis», plantillas, estilos y tokens, en verde.
  - El «✓» del manual cae en el rango de la compuerta «sin emojis»; se cambió por «Sí» y una palomita de CSS.
  - Prueba visual del manual como archivo, sin servidores: tres perfiles, oscuro y el tema elegido en la Suite mandando
    sobre el del sistema. Las autoevaluaciones aprueban con 8 de 8 y 5 de 6; una respuesta mal manda a su lección; el
    avance sobrevive a recargar.
  - Encontró los objetivos táctiles del índice en 34 px y la liga de regreso en 18; ahora miden 44. Después, 0 fallas.
- **Prueba del botón en la pantalla viva** (2026-11-23; Francisco: «si levanta»; Docker local, API y vista locales):
  **0 fallas**, sin errores de consola.
  - En escritorio, Fold 7 abierto, celular y escritorio en oscuro, el botón va junto a «cargado ahora». Mide 44 px con
    el dedo y 28 con mouse, no empuja nada fuera del ancho y recibe el foco del teclado.
  - Abre el manual en **otra pestaña** y la pantalla de trabajo se queda donde estaba. El manual sale en el tema de la
    Suite, también con el sistema en claro y la Suite en oscuro, y su liga de regreso lleva al calendario.
  - Lo ven también el encargado de tienda, el almacenista sin sucursal y Dirección.
  - Para que la vista compile con `main` en rojo, durante la prueba hubo un archivo vacío **temporal** en lugar de
    `./http/autoabasto-ordenes`. Se borró al terminar, y la base local quedó como estaba.
- **No medido.** `nx build view`: `main` está en rojo desde `a9a843a95`, porque el índice de contratos exporta
  `./http/autoabasto-ordenes`, un archivo que no está en el repo. Las pruebas unitarias corrieron con ese import
  reemplazado por un módulo vacío, fuera del árbol.
- **Mantenimiento.** El archivo del repo es la fuente. Si un PR cambia un rótulo de la pantalla, el candado pide
  cambiarlo en el manual en el mismo PR.

### 10.12 Las primeras mejoras de los usuarios (PQ.3.15, PQ.3.21, PQ.3.22 · 2026-11-24)

Al día siguiente de salir a prod, los usuarios pidieron, por Francisco:

1. *«Cuando la revisión se hace por zonas, hay ocasiones que se hacen de dos zonas: La Piedad y Zamora, o Morelia y La
   Piedad. Hoy sólo deja elegir una zona; con casillas sería mejor.»* Lo mismo con las sucursales.
2. Bajo los días de la semana, la cadencia: *«cada semana, cada 2 semanas, cada 3 semanas, 1 vez al mes y cada 6 semanas»*.
3. *«Un responsable de la revisión, para dar seguimiento.»*
4. Los rótulos «Por zona» y «Por sucursal».

**Medido en prod** (sólo lectura, 24-nov): 9 reglas vivas, todas capturadas ese día, de las que 6 eran de zona y 3 de
todas las sucursales; ninguna con responsable y 0 marcas. Un proveedor ya tenía dos reglas iguales (martes), una en La
Piedad y otra en Zamora: era el rodeo para «dos zonas». Las decisiones son DC28–DC31 (§4).

**Decisiones de diseño** (sesión Claude):
- **«Corregir la regla» ya no cambia el lugar:** lo muestra fijo. Antes, cambiarlo creaba otra regla y dejaba viva la
  anterior (había un aviso para eso); con casillas sería todavía más confuso. Para otro lugar está «Otra regla para este
  proveedor».
- **El día fijo «un viernes sí y otro no»** ahora abre como viernes cada 2 semanas, a partir de la última orden o entrada
  de esa sucursal (antes, «cada 14 días»). Es el criterio de PQ.3.15.

**Las cinco preguntas** (skill `diseno` §0b):
1. *Qué ve y en qué orden:* el formulario conserva su orden (dónde → cuándo → nota). Las casillas van donde estaba la
   lista, la cadencia pegada a los días y el responsable antes de la nota.
2. *Qué no ve:* la cadencia sólo con días de la semana; «A partir del» sólo con cada N semanas; «¿Cuál del mes?» sólo
   con una vez al mes; «Mis revisiones» sólo si eres responsable de alguna regla.
3. *Accesibilidad:* casillas reales (`p-checkbox` con su etiqueta, así que el renglón entero es objetivo: 44 px con el
   dedo); el filtro es un botón con `aria-pressed`; el responsable se busca por nombre.
4. *Ligas:* la regla queda ligada a una persona, y «Mis revisiones» lleva a cada quien a lo suyo.
5. *¿Le toca?:* sí, en el formulario de la regla y en la lista; no hace falta pantalla nueva.

**Cómo quedó:**
- **C0.** Migración `20261124133043`: `week_interval` (2, 3, 6), `week_anchor` (date) y `month_week` (1–5),
  con un CHECK con las mismas listas que el contrato. Sólo valen en «días de la semana».
- **C1, el contrato.**
  - `fechasDeLaRegla` respeta la cadencia: no hay fechas antes de la ancla, y las semanas van de lunes a domingo.
  - `validarCaptura` y `reglasDeLaCaptura` arman una regla por lugar.
  - `puedeSerResponsable` hace la misma cuenta que `reglaEnAlcance`.
  - `patronDelDiaFijo` guarda cada 2, 3 o 6 semanas con su ancla.
- **C2, la API.**
  - `POST reglas` acepta `zone_codes` y `branch_codes`. Revisa el alcance de **todos** los lugares antes de
    escribir el primero y devuelve `reglas` (una por lugar).
  - El responsable se exige al guardar: activo, con la llave efectiva (`permisoEfectivoSql`) y escribiendo en todas
    las sucursales. Su alcance lo resuelve `ScopeService.forUser` fuera de la transacción.
  - `GET responsables` (pide CICLO) lista a quién se puede ofrecer.
- **C3, la pantalla.** Casillas por zona y por sucursal, «¿Cada cuánto?» con «A partir del» o «¿Cuál del mes?»,
  «Responsable (opcional)», «Mis revisiones (N)», y «Responsable:» en la lista y en el detalle. El manual se puso al día
  en el mismo cambio (su candado lo exigía).

**Pruebas:**
- **Contrato:** 45 ✔ (21 nuevas), con fechas reales; por ejemplo, diciembre de 2026 trae cinco martes, así que el cuarto no es el último.
- ⭐ **El criterio de PQ.3.15, cumplido:** las 3 quincenales de día fijo de la hoja de Compras (§10.9) dan **7 de 7** fechas iguales; con «cada 14 días» daban 0 de 7. Queda como prueba del contrato.
- **Comercial:** 53 ✔, incluida la ruta nueva en el arranque.
- **Pantalla:** `calendario-compras-captura.spec.ts` y `compras-calendario.mejoras.spec.ts`, 16 ✔; el componente, 18 ✔.
- **`test-newdb-pq3-21-calendario-mejoras.js` contra Postgres real, como `app_runtime`: 23 ✓.**
  - ⭐ **Encontró un defecto de la migración:** reusar el mismo `knex.schema` para varios `hasColumn` acumula las
    instrucciones, y `week_anchor` no se creaba. Ya está corregido.
  - Dos negativas: un lugar fuera de alcance y no se escribe ninguno; un responsable sin llave, sin ver el lugar o sin
    alcance resuelto se rechaza.
- **`test-newdb-pq3-4`:** 50 ✓; ahora aplica también la migración nueva.
- **Siete mutantes en rojo:**
  - sin la revisión previa del alcance;
  - el responsable no tiene que ver los lugares;
  - sin la llave;
  - el CHECK acepta cualquier cadencia;
  - la cadencia no filtra semanas;
  - la pantalla manda una sola zona;
  - la pantalla ofrece a cualquiera como responsable.
- **`check:pantalla` cumple.** «Sin emojis», plantillas, estilos y tokens, en verde.
- **Prueba visual** (24-nov): la pantalla viva contra la API local, sobre la base local con el catálogo real y la
  migración aplicada con su `up()` real; escritorio, Fold 7 abierto y celular, más el modo oscuro; 0 errores de consola.
  - *Escritorio, gerencia de compras:*
    - el día fijo «un viernes sí y otro no» abre en «Por sucursal», viernes, «Cada 2 semanas»; al guardar dice «Regla
      creada: … en Yurécuaro, cada 2 semanas, en viernes.»;
    - dos zonas marcadas dicen «2 reglas de …, cada martes: zona La Piedad (nueva) y zona Zamora (nueva).», y en la base
      quedan las dos;
    - con La Piedad y Zamora marcadas, «Responsable» sólo ofrece a quien escribe en las dos;
    - al corregir, el lugar se ve fijo; con «Una vez al mes · Último» y el encargado de esa sucursal como responsable
      dice «Regla actualizada: … el último viernes de cada mes.».
  - *Negativas en la pantalla:* sin sucursal marcada, «Elige al menos una sucursal.»; con un responsable que no ve todas
    las sucursales, «… no ve todas las sucursales de esta regla: elige a otra persona o quítala.» y «Guardar la regla»
    apagado.
  - *Negativas en la API directa:* 400 con un responsable que no ve la zona; 400 «Elige al menos una zona.»; 403 a un
    encargado en `GET responsables`. La lista de responsables trae al encargado sólo con su sucursal y deja fuera a
    quien no tiene la llave de marcar.
  - *Celular, encargado de sucursal:* «Mis revisiones (1)» filtra a su regla, con 44 px al dedo y sin desplazamiento
    lateral. En el Fold 7 y en el celular el diálogo cabe, con casillas, días y opciones de 44 px.
  - *El manual:* el botón «Manual» abre el que ya enseña «Por zona», «¿Cada cuánto?» y «Mis revisiones».
  - El último paso del guion falló por el guion (el panel de detalle tapaba el botón «Manual»); se midió aparte, con la
    pantalla limpia: ✓.
### 10.14 El apartado «Proveedores» (PQ.3.23 · DC32 · 2026-11-25)
Francisco, 2026-11-25: *«ayer platicando con la jefa de compras y Edgar (PM), llegamos a la conclusión que este módulo
se llame proveedores, y los apartados que viven aquí serían calendario, citas, revisión, acuerdos, listas de precios
del proveedor (hoy en catálogo)»*.
**Qué es cada apartado y dónde está hoy**
| Apartado | Qué es (lectura de este anexo y del P) | Items | Hoy |
|---|---|---|---|
| **Calendario** | A quién toca pedirle, dónde y quién va rezagado | PQ.3.1–PQ.3.22 | en prod, `/compras/calendario` |
| **Citas** | Reuniones con el ejecutivo del proveedor y visitas por WhatsApp, con su invitación (§9.1, §9.5, §10.4) | PQ.3.8, PQ.3.12, PQ.3.13 | ⬜ sin código |
| **Revisión** | La revisión de negocio y su ficha derivada (§9.1–§9.2) | PQ.3.8 (la reunión), PQ.3.9 (la ficha) | ⬜ sin código |
| **Acuerdos** | Lo pactado con dueño y fecha, y el plan de trabajo del año (§9.3–§9.4); los de Mercadotecnia se ligan a su MKTN001 (`/comercial/acuerdos`, que sigue siendo de Mercadotecnia) | PQ.3.10, PQ.3.11 | ⬜ sin código |
| **Listas de precios** | La lista del proveedor: la mantiene él, con vigencia, y cada cambio lo autoriza el comprador (anexo P, DP4) | `[PQ.155]` (⚠️ DP1) | ⬜ sin código. En Catálogo sólo hay el marcador `/compras/catalogo/listas-precios` («Contenido por desarrollar»), que dejó de ser pestaña con `[PF.12.1]` |
**Por confirmar (🟡 en DC32)** — ✅ **contestado el 2026-11-25**: Francisco remitió a la maqueta del 20-nov; Citas y
Revisión son sus tableros (§10.15) y Parámetros se profundiza aparte (DC33). Lo de abajo queda como estaba escrito.
- **Citas.** Este anexo dejó las citas de entrega en el almacén (§2), y el anexo P hace de la cita de entrega un acto de
  la Suite (`[PQ.156]`, DP7: ventanas que abre el almacén; el Andén la recibe). La lectura de aquí: «Citas» de
  Proveedores = las reuniones con el ejecutivo, y la cita de entrega sigue en el Andén. Si en la junta se pensó en las
  citas de entrega, PQ.156 se muda a esta pestaña.
- **Revisión.** La revisión de negocio (§9.1–§9.2), no la revisión del día (ésa es «Mis revisiones», dentro del
  Calendario) ni «Revisión de facturas» (Recepción y pago). Como ese renglón ya está en el menú de Compras, se propone
  rotular la pestaña «Revisión de negocio» cuando nazca.
- **Parámetros por proveedor** (tiempo de entrega, ciclo del motor, mínimo, fill rate) no está entre los cinco y sigue
  en Parámetros de compra. Llevarlo a Proveedores sería una sexta pestaña, a decidir aparte.
**Las preguntas antes de tocar la pantalla (skill `diseno` §0b)**
1. *Qué ve al entrar y en qué orden:* lo mismo que hoy, el Calendario: es el único apartado con pantalla y el de uso
   diario (`analytics.ui_usage`, 2026-11-25: 50 lecturas en 4 de los últimos 30 días; gerencia de compras, operaciones
   de compras y Dirección). Cambian el nombre de la entrada y la migaja («Compras / Proveedores»).
2. *Qué no ve:* pestañas de lo que no existe. Mostrar los cuatro apartados sin pantalla repetiría el «Contenido por
   desarrollar» que `[PF.12.1]` sacó del Catálogo. Con una sola pestaña la barra no se pinta.
3. *Accesibilidad:* el mismo clic (la entrada lleva directo al Calendario) y la misma URL: marcadores, la liga del
   manual y «Abrir en Pedido» siguen sirviendo.
4. *Ligas:* la entrada sigue justo antes de Pedido, que es a donde lleva el Calendario.
5. *¿Le toca?* Sí. Las tres llaves del calendario (DC7) son las de la entrada: nadie gana ni pierde acceso, sin
   permisos nuevos ni re-login.
**Cómo quedó (🧪, 2026-11-25)**
- `apps/view/src/app/modules/compras/proveedores-tabs.ts`: `PROVEEDORES_LABEL` y `PROVEEDORES_TABS`, hoy sólo
  «Calendario» con las tres llaves en `anyOf`. El menú, la barra y la migaja leen de ahí; cada apartado entra cuando
  tenga pantalla.
- Menú: «Calendario de compras» → **«Proveedores»** (icono `pi-building`), en el mismo lugar.
- La página del Calendario pinta `<app-page-tabs>` (escondida mientras haya una pestaña; `check-sidebar-tabs` pide que
  alguna página pinte la barra de cada entrada con `tabs:`). Su título sigue siendo «Calendario de compras».
- Parámetros de compra: la pestaña «Proveedores» pasa a **«Por proveedor»** (`[AUD-A5]`: dos lugares del mismo menú
  con el mismo nombre). Misma ruta (`/compras/proveedores`) y mismo permiso.
- El manual enseña la ruta nueva del menú y la migaja (9 lugares) y su fecha pasa al 25-nov.
- No cambia: URLs, permisos, API ni base. Sin migración.
**Verificación**
- `proveedores-tabs.spec.ts` 5 ✓: ninguna pestaña del menú de Compras se llama «Proveedores»; ninguna pestaña del
  apartado abre un marcador vacío (los marcadores se leen de `app.routes.ts`; control: los 4 de hoy); cualquiera de las
  tres llaves lleva al Calendario y sin ellas la entrada no se pinta; el Calendario vive en un solo apartado. **3
  mutantes en rojo** (Parámetros vuelve a «Proveedores», una pestaña a `listas-precios`, se cae la llave CICLO); el
  control, en verde; los archivos se restauraron y se verificaron por hash.
- Compras + layout + pestañas: 84 archivos, 1,171 ✓ · `core` y rutas: 24 archivos, 266 ✓ · `tsgo` 0 errores ·
  plantillas typechequean · `check:pantalla compras-calendario` 0 fallas antes y después · `check-sidebar-tabs` 147
  pestañas con entrada (+1) y las mismas 2 fallas heredadas de Contabilidad.
- **Prueba visual ✔ (2026-11-25, local: API contra Docker y vista)**: el menú dice «Proveedores» justo antes de Pedido
  (también en la barra inferior del celular), la migaja dice «Proveedores», el Calendario no pinta barra con una sola
  pestaña y Parámetros de compra tiene «Por proveedor» (ninguna pestaña «Proveedores»), en escritorio.

### 10.15 Lo que sigue en «Proveedores»: la maqueta repartida, el orden y la base de Citas (2026-11-25)

Francisco, 2026-11-25: *«si retomamos las maquetas que me presentaste sobre el calendario de compras, ahí existían estos
módulos y es lo que tenemos que seguir construyendo desde el nuevo nombre "proveedores"; el tema de parámetros de
proveedor y de compra lo podemos profundizar»*.

La referencia es la maqueta del 2026-11-20 (privada, fuera del repo: sus reuniones, acuerdos y contactos son de ejemplo).
Sus cinco tableros, en los apartados de DC32 (DC34):

| Tablero de la maqueta | Apartado | Items | Qué trae |
|---|---|---|---|
| Ciclos: reglas por alcance | **Calendario** | PQ.3.2–PQ.3.22 | en prod |
| Agenda con proveedores | **Citas** | PQ.3.8 | la semana de reuniones (cita con ejecutivo · revisión de negocio · plan de trabajo), filtro por tipo, el detalle con participantes de las dos partes, temas, el calendario de revisión del proveedor y los acuerdos pendientes de la reunión anterior; reprogramar y escribir la minuta |
| Visita por WhatsApp | **Citas** | PQ.3.13 | el proveedor pide visita o Mega Dulces la pide con motivo; horarios libres de quien recibe; mensaje por `wa.me`; marcar el horario que eligió |
| Revisiones de negocio por programar + Ficha de revisión | **Revisión** | PQ.3.9 | los proveedores del 80 % de la compra sin revisión en el trimestre (DC10) y la ficha derivada (§9.2) |
| Acuerdos | **Acuerdos** | PQ.3.10, PQ.3.11 | vencidos y de la semana primero, por área, de qué reunión salió y a qué se liga; el plan de trabajo del año |

En la maqueta la lista «por programar» vivía debajo de la agenda; aquí pasa a Revisión, que es la pregunta que contesta
(*¿a quién le debemos la revisión del trimestre?*). La agenda de Citas sigue mostrando las revisiones ya agendadas,
porque son reuniones de la semana.

**El orden (DC34)**

1. **Citas — PQ.3.8.** La reunión es la raíz: la revisión de negocio y el plan de trabajo son reuniones, y cada acuerdo
   sale de una. Todo es dato propio (las reuniones no dejan rastro en Kepler) y las decisiones están tomadas (DC9,
   DC10, DC13).
2. **Acuerdos — PQ.3.10 y PQ.3.11.** Cada acuerdo cuelga de su reunión. Antes de su C0, el ADR que lo declara como
   fuente del contrato único de tareas (`[OR.4]`: hoy 8 fuentes declaradas; la novena se declara ahí, como hicieron MS,
   DP y MDT), para que le aparezca a su responsable en «Mi trabajo».
3. **Revisión — PQ.3.9.** La ficha se mide bloque por bloque (§9.2): sale con lo que ya tiene fuente (compra de 12
   meses, ciclo, surtido, cartera y pagos, acuerdos) y lo demás declarado «por medir».
4. **Visitas por WhatsApp — PQ.3.13**, sobre la agenda. Decide el contacto del ejecutivo: ya existe
   `finance.supplier_collection_contacts` (el contacto de cobranza, `[PGP.193]`), así que se mide si se extiende con el
   papel del contacto antes de abrir otra tabla de contactos (ADR-056).
5. **Invitación `.ics` — PQ.3.12**: espera que Edgar confirme el correo de salida en prod (credenciales, regla 7).
6. **Listas de precios — `[PQ.155]`**: vive en el anexo P y espera DP1 (Edgar).

Cada apartado entra a `proveedores-tabs.ts` —y con eso al menú— cuando tenga pantalla (`[PF.12.1]`).

**Parámetros por proveedor y de compra, para profundizar (DC33)** — medido en prod, sólo lectura, 2026-11-25:

- La pantalla «Por proveedor» se consulta y **nadie escribe desde ella**: su lectura (`/api/commercial/replenishment/
  suppliers`) tuvo 31 llamadas en 15 de los últimos 60 días; sus dos escrituras (tiempo de entrega y parámetros de
  pedido), **0**.
- En las 1,034 fichas vivas de `catalog.suppliers`: ciclo del motor (`cadence_days_override`) 300, mínimo en monto 300,
  mínimo en cajas 275; **tiempo de entrega 0, fill rate 0, cobertura 0**. Quién y cómo capturó los 300 **no está
  medido**: `updated_at` no lo dice.
- El choque a resolver en esa plática: el ciclo del motor (`cadence_days_override`, que sí alimenta al sugerido) y la
  regla del Calendario (que no lo alimenta hasta PQ.6, DC3) dicen cosas parecidas en dos lugares.

**La base de Citas (PQ.3.8 · C0)**

Dos tablas propias en `commercial` (regla 18: `tenant_id`, auditoría, RLS forzado; `app_runtime` sin DELETE: una
reunión se cancela con motivo, un participante se quita con fecha):

- **`commercial.supplier_meetings`** — una reunión con un proveedor: la clave de Kepler (`supplier_code`, la misma de
  las reglas del Calendario y de la vista PQ.3.1); el tipo (cita con ejecutivo · revisión de negocio · plan de trabajo,
  §9.1); el estado (por confirmar · agendada · realizada · cancelada); inicio y fin; la modalidad (en persona ·
  llamada · videollamada) y el lugar; los temas en orden; quién la organiza; el año del plan (sólo y siempre en el plan
  de trabajo, DC12); la minuta, con quién y cuándo.
  - *Realizada* exige la minuta (§9.1: «después, una minuta corta»): una reunión que ya pasó sin minuta se ve como
    tal, no se da por hecha.
  - *Cancelada* exige el motivo.
- **`commercial.supplier_meeting_participants`** — quién va: por Mega Dulces, un usuario de la Suite con su área
  (Compras, Mercadotecnia, Finanzas o Dirección, DC9 y DC16); por el proveedor, nombre y puesto. Un usuario no se
  repite en la misma reunión.

Lo que **no** entra en esta base, y dónde va: el teléfono y el correo del ejecutivo (PQ.3.13, con la decisión de
arriba), la periodicidad de la revisión por proveedor (PQ.3.9, junto con la lista «por programar»), la invitación
(PQ.3.12) y los acuerdos (PQ.3.10).

El vocabulario vive en `libs/contracts/src/http/supplier-meetings.contract.ts` y los CHECK aceptan exactamente sus
listas: lo vigila la prueba contra Postgres real.

**Cómo quedó la base de Citas (PQ.3.8 · C0 🧪, 2026-11-25)**

- Contrato `supplier-meetings.contract.ts` (tipos, estados, modalidades, lados, áreas y sus etiquetas) y migración
  `20261125203927` (generada; sin aplicar en prod: va antes de soltar el PR que la lleve).
- `database/tests/test-newdb-pq3-8-agenda-proveedor.js`, contra Postgres real (Docker local, base nueva), como
  `app_runtime`: **51 ✔**. Las cinco listas del contrato = los CHECK; los seis casos de la maqueta entran (los temas se
  leen en orden); 22 negativas de la reunión y 12 de los participantes; la trampa del NULL en los temas con su control
  en la misma base; un usuario una vez por reunión (quitarlo con fecha lo libera); `app_runtime` cancela y escribe la
  minuta con UPDATE pero no borra; RLS y WITH CHECK con otro tenant.
- **5 mutantes en rojo** (temas con la expresión ingenua, sin `REVOKE DELETE`, la minuta sin quién ni cuándo, sin el
  índice único del participante, el contrato con un tipo que la base no acepta); control en verde; archivos
  restaurados y verificados por hash.
- ⭐ **El mutante «sin `REVOKE DELETE`» salió verde la primera vez**: la base local no da `DELETE` por defecto en
  `commercial`, y prod sí (`app_runtime=arwd/postgres`, medido el 2026-11-25). Sin eso, «no puede borrar» pasaba por
  la base, no por la migración. La prueba ahora lo **declara NO MEDIDO** cuando la base no replica a prod; con los
  privilegios de prod replicados, el mutante se pone en rojo.
- `up()` real dos veces (idempotente); `down()` con una reunión capturada la conserva (regla 5) y vacía la quita.
- `check:mig-colisiones --solo-git` sin colisiones (la lectura de prod no se hizo: el análisis es parcial y así se
  declara); `tsgo` sin errores.
- Sigue: C1 (el dominio: la semana, qué reunión pasó sin minuta, los pendientes de la anterior) y C2 (la API con sus
  permisos, ADR-054), después la pantalla.

### 10.16 Parámetros por proveedor: lo que se decidió (DC33–DC39 · 2026-11-25)

Francisco pidió la sesión de inmediato («ahora»). Se partió de lo medido, no de la pantalla.

**Lo medido** (pg-prod 7688376744939610156, sólo lectura, 2026-11-25)

| Parámetro (`catalog.suppliers`) | Quién lo pone | Para qué lo usa el sistema | Estado |
|---|---|---|---|
| Ciclo del motor (`cadence_days_override` + `colchon_days`) | `import-supplier-params.js` (RA-PRO.10) lo calcula del historial; la pantalla puede pisarlo | El objetivo por ciclo de «Qué toca» y de la agenda por proveedor (`cadenceTarget()`) | 300 fichas: 115 «derivado», **172 «desconocido»** (había un valor que no coincidía con lo derivable: el importer ya no lo toca), 13 sin clasificar |
| «Mín $ / Mín cajas» (`min_order_amount`, `min_order_boxes`) | el mismo importer | Sólo informa en Pedido «cuánto llevas contra lo normal» (RA-PRO.69): **es el pedido típico, no un mínimo del proveedor** | 300 y 275 fichas; 255 y 209 «desconocido» |
| Tiempo de entrega (`lead_time_days`) | nadie | El motor usa 7 días, o lo que deduce de Kepler para la cobertura | **0 de 1,034**; tampoco por canal (0 de 2,390) |
| Fill rate (`fill_rate_override`) | nadie | Infla el sugerido; el automático (historial de OC y vales) sí trabaja | 0 capturados |
| Ajustes globales (`commercial.replenishment_settings`) | la pantalla | Cobertura por omisión 30 días, ventana del fill rate 180, etc. | sin cambios desde el 2026-07-28 |

La pantalla «Por proveedor» se consulta (31 lecturas en 15 de los últimos 60 días) y **nadie escribe desde ella** (0).

**Tres ciclos para el mismo proveedor.** El aviso «Hoy te toca pedirle a N proveedores» de Pedido (PQ.5) no lee el
Calendario, como pedía PQ.3.5: lee el ciclo **por canal** (`commercial.replenishment_channel.next_due_date`). Hoy dice
**121 vencidos + 22 hoy** de 233 proveedores con ciclo por canal. Para los 12 proveedores con regla corporativa en el
Calendario, en **ninguno** coinciden los tres. Tres ejemplos:

| Proveedor | Regla del Calendario (la gerencia) | Ciclo por canal (aviso de Pedido) | Ciclo del motor |
|---|---|---|---|
| Proveedor A | cada lunes | 25 días | 30 |
| Proveedor B | cada 17 días | 41 | 35 |
| Proveedor C | el 23 de cada mes | 6 | 8 |

**Lo que se decidió**

- **DC35 — Manda el Calendario.** El aviso de Pedido lee la regla donde la hay (PQ.3.24); el sugerido la toma en PQ.6,
  aparte y con antes/después. Sin regla, la propuesta de Kepler sale «sin confirmar».
- **DC36 — Mínimo pactado ≠ pedido típico.** Algunos proveedores sí imponen mínimo (para surtir o para flete gratis):
  se captura como condición, con quién y cuándo, y Pedido avisa si no se alcanza (PQ.3.26). El pedido típico sigue
  calculándose, pero se llama así y sólo informa (PQ.3.25).
- **DC37 — Tiempo de entrega y fill rate se miden** de Kepler por proveedor y sucursal; el motor usa el real y la
  captura se retira (PQ.3.27, cambia números: commit aparte con antes/después).
- **DC38 — Pestaña «Condiciones»** en Proveedores con todo lo de arriba más el plazo de pago (PQ.3.28). Parámetros de
  compra se queda con Categorías, Red de abasto y los ajustes globales. ⚠️ Es una sexta pestaña: falta el OK de la
  jefa de compras y de Edgar.
- **DC39 — Se retira el importer** (regla 1): ciclo del motor y pedido típico salen de una vista derivada. Los valores
  «desconocido» no se promueven a mínimo pactado: se declaran.

**El orden.** PQ.3.24 va primero: es chico y hoy Pedido y el Calendario le dicen a la misma persona cosas distintas
sobre a quién le toca pedir. Después sigue Citas (PQ.3.8 C1–C3) y, en paralelo de datos, PQ.3.25 y PQ.3.27 (C0).
PQ.3.26 y PQ.3.28 esperan el OK de la sexta pestaña.
### 10.17 El aviso de Pedido lee el Calendario (PQ.3.24 · DC35 · 2026-11-25)

**Las preguntas antes de tocar la pantalla (skill `diseno` §0b)**

1. *Qué ve y en qué orden:* primero lo que confirmó la gerencia —«Hoy te toca pedirle a N proveedores según el
   Calendario: R rezagados · H de hoy»— y debajo, en segundo plano, lo que sólo propone Kepler: «Sin regla todavía: M
   proveedores que el ciclo de Kepler da por vencidos (V) o de hoy (H), sin confirmar». El orden es el de la confianza.
2. *Qué no ve:* canales («637 canales vencidos» y la nota «un canal es un proveedor en una sucursal»): quien pide
   piensa en proveedores. Tampoco «los próximos 7 días»: no decide nada hoy.
3. *Accesibilidad:* un clic al Calendario («Abrir el Calendario», sólo a quien tiene una de sus tres llaves: a los
   demás la ruta les da 403) y un clic a la pestaña Ciclo («Ver el ciclo»), que sigue listando los canales.
4. *Ligas:* el Calendario, donde vive la regla; el Ciclo, donde viven los canales sin regla.
5. *¿Le toca?* Sí: es Pedido, donde se pide. Lo abren 16 puestos (1,913 lecturas en 30 días, medido 2026-11-25), la
   mayoría sin llaves del Calendario: por eso el aviso es un endpoint propio que también lee quien sólo tiene
   `COMPRAS_PEDIDO_VER` (son conteos, con su alcance).

**Cómo quedó (🧪)**

- `GET /api/compras/calendario/aviso` (`leerAviso`): con regla = el MISMO calendario que ve quien pregunta (su
  alcance, PQ.3.6), contado por proveedor (rezagado si alguna regla lo está; si no, de hoy); sin regla = los canales
  de compra que ninguna regla viva cubre —por clave de Kepler o por la ficha de Pedido que resolvió la regla (R5),
  dentro del alcance de la regla— con las MISMAS condiciones del KPI de `worklist`, cada proveedor una vez por su canal
  más atrasado. Los canales van en un SAVEPOINT: si fallan, `sin_regla.measured: false` y la pantalla lo dice.
- La cobertura se mide contra TODAS las reglas vivas: un proveedor con regla corporativa no sale «sin regla» en la
  sucursal de un encargado, y tampoco en su «con regla» (el encargado no ve las corporativas, igual que en el
  Calendario). Para cada persona, el aviso dice lo mismo que su Calendario.
- Pedido (`compras-pedido-real`): el aviso usa `CalendarioComprasService.aviso()`; ya no lee `worklist`. La pestaña
  Ciclo no cambia.

**Antes y después** (pg-prod 7688376744939610156, sólo lectura, con el repo real, 2026-11-25)

| | Antes (ciclo por canal) | Después |
|---|---|---|
| Con regla (Calendario) | mezclados con el resto | **0 rezagados · 1 de hoy** (21 proveedores con regla) |
| Sin regla (sin confirmar) | 121 vencidos + 22 de hoy, todos juntos; un proveedor vencido en una sucursal y de hoy en otra contaba en los dos | **114 vencidos + 16 de hoy** |
| Una sucursal (04) | — | con regla: 1 proveedor, al día · sin regla: 3 vencidos |
| Sin alcance | — | ceros |

- **Control independiente** (SQL a mano, cobertura por clave): 115 contra 114. La diferencia es **un** proveedor que
  Kepler marcó «no usar» y que Pedido ya excluye (`[PQ.145]`); el repo y el control coinciden en los demás.
- **Tiempo:** 2.7 s para toda la empresa y 1.7 s para una sucursal: lee el calendario completo con su actividad de
  Kepler. Se carga aparte y no frena la pantalla de Pedido; si hace falta, se aligera después.

**Lo que no hace:** no quita la pestaña Ciclo (PQ.3.5 lo pedía y sigue pendiente) ni cambia el sugerido (PQ.6).

**Prueba visual ✔ (PQ.3.23 y PQ.3.24, 2026-11-25, local: API :3338 contra Docker y vista :4203)** — 84 ✓, 0 fallas:

- **Respuesta conocida:** se sembraron 9 canales de compra (cubiertos por regla corporativa, de sucursal y de zona; uno
  de zona en OTRA zona; uno de sucursal en otra sucursal; un proveedor vencido en una sucursal y de hoy en otra; uno
  que vence en 5 días). La API contestó exactamente lo sembrado para la gerencia (2 vencidos + 2 de hoy), el encargado
  de 04 (1 + 0) y un usuario con sólo Pedido en 04 y 05 (2 + 1); «con regla» cuadra con el Calendario de la misma
  persona (7 proveedores; 3 con alguna regla rezagada).
- **El aviso dice lo que dice la API**, palabra por palabra, en escritorio, Fold 7, celular y oscuro (contraste ≥ 5.87:1);
  quien sólo tiene Pedido no ve «Abrir el Calendario» (la API del Calendario le da 403); el enlace lleva al Calendario
  y «Ver el ciclo» a la pestaña Ciclo; sin desplazamiento lateral.
- **PQ.3.23:** el menú dice «Proveedores» justo antes de Pedido (también en la barra inferior del celular), la migaja
  dice «Proveedores», el Calendario no pinta barra con una sola pestaña, y Parámetros de compra tiene «Por proveedor»
  (ninguna pestaña «Proveedores»).
- **Encontró y se corrigió:** (1) con el dedo, «Abrir el Calendario» y «Ver el ciclo» medían **24 px** (el segundo ya
  venía así): ahora 44 (`--tap-min`, sólo táctil); (2) en el celular los dos enlaces se comían la mitad del ancho y el
  aviso quedaba en **9 renglones** angostos: ahora el texto toma el ancho y los enlaces bajan (4 renglones; Fold 7, 3).
  El criterio «≤ 5 renglones» tiene su negativa: con el acomodo viejo inyectado, el celular da 9 y la prueba lo atrapa.
- Visto de paso, ajeno a este item: en el Fold 7 el encabezado de la tabla de Pedido encima «EN CAMINO» con «VALOR
  EXIST.» (columna fija). No se tocó.

### 10.18 La requisición de la Suite atiende la revisión en la sucursal destino (PQ.3.29 · DC40 · 2026-11-25)

Feedback de Compras (Francisco, 2026-11-25): *«cuando revisen en el calendario el proveedor y salga requisición,
automáticamente lo marque como revisado»*.

**Lo medido** (pg-prod, sólo lectura, 2026-11-25)

- La requisición pasa a OC de Kepler casi siempre el mismo día (mediana 0 días, 90 % en menos de 17 h; 382 de 30
  días) y las OC que escribe la Suite están en la copia que lee el calendario (115 de 115 en 7 días). **No es retraso.**
- **Es la sucursal:** la compra se concentra. En 30 días, 253 de 425 requisiciones de compra llevan renglones a otra
  sucursal que la que emite, y la OC de Kepler nace en la que emite. El calendario busca la actividad en la sucursal de
  la regla y no la encontraba.
- El caso del día: un proveedor con regla en cada sucursal recibió 5 requisiciones, todas emitidas por la 08, con
  renglones para 06, 01, 03, 04 y 05. Compras marcó a mano 06, 01, 03 y 04 «se pidió fuera de Kepler» —«sí se pasó en
  la Suite pero no lo marcó»—, 05 seguía «toca hoy» y 02 (sin requisición) se marcó «no hace falta». Las 4 marcas
  «fuera de Kepler» de 30 días tenían su requisición.

**La regla (DC40, Francisco: «desde que se crea»)**

- Cuenta la requisición de **compra** (sin almacén origen), en cualquier estado menos borrador y cancelada, el día en
  que se creó (hora de México), en la **sucursal destino** de cada renglón de compra; un renglón sin destino cuenta en
  la sucursal que emite. Los renglones de traspaso no cuentan.
- **No escribe marcas.** El calendario la lee como una fuente más de actividad («Requisición de la Suite»), igual que
  la OC y la entrada. Si se cancela, deja de contar sola: no hay nada que deshacer.
- El mismo día, la OC de Kepler gana como «última atención» (es la evidencia más fuerte).
- R5: la requisición cuenta para la clave de su ficha y para la de la regla que resolvió esa ficha de Pedido.
- No es la requisición de **Kepler** (X-A-30), que el 2026-11-20 no sumó nada contra la hoja: la de la Suite dice a
  dónde va cada renglón, y eso es lo que faltaba.
- El día fijo de «Sin regla» (PQ.3.14) no la usa: mide cuándo pasa el proveedor, y eso lo dice Kepler.

**Antes y después** (prod, sólo lectura, repo real, 2026-11-25): «toca hoy» 1 → 0 (la regla de la 05, atendida por su
requisición) · «sin ancla» 1 → 0 (una regla de zona, anclada por una requisición del 3-nov) · al día 28 → 30. Las 4
reglas que se marcaron a mano ese día ahora dicen «Requisición de la Suite». La de 02 conserva su «no hace falta».
`leerCalendario` con requisiciones: 1.3 s.

**Verificación**

- Dominio: 5 pruebas nuevas (69 ✔ en el calendario): la fila de requisición, R5, el caso del día (con su control: sin
  requisiciones las tres «tocan hoy»), la negativa de otra sucursal destino y el desempate con la OC.
- `test-newdb-pq3-29-requisicion-atiende.js`, Postgres real como `app_runtime`: **13 ✓**. Cuenta en las sucursales
  destino y no en la que emite; sin destino, en la que emite; cancelada, borrador, traspaso y renglón de traspaso no
  cuentan; fuera de la ventana no suma fecha; por ficha (R5); y `leerCalendario` deja al día la regla con requisición y
  NO la que sólo tiene una cancelada.
- Pantalla y manual: el rótulo «Requisición de la Suite» y su explicación.
- **7 mutantes en rojo** (canceladas y borradores, la sucursal que emite, renglones de traspaso, el calendario sin
  requisiciones, R5, el rótulo, el manual); control en verde; restaurados por hash. El del manual salió VERDE la primera
  vez: el candado de rótulos no miraba las fuentes de «Última atención». Ahora las incluye (`FUENTE_ACTIVIDAD`) y el
  mutante se pone en rojo.
- **Prueba visual ✔** (local, API :3338 contra Docker, vista :4203, 2026-11-25): con una requisición sembrada que emite la 08
  y va a Yurécuaro, la regla de ese proveedor queda al día y «Reglas» dice «Requisición de la Suite» en «Última
  atención», en escritorio y celular; una regla sin requisición no lo dice (control); sin desplazamiento lateral.

### 10.19 Citas: el dominio, la API y la pantalla (PQ.3.8 · C1–C3 · DC41 · 2026-11-26)
Francisco, 2026-11-26: *«sigue con citas»*. Sobre la base de C0 (§10.15), las tres capas que faltaban.
**Quién entra (DC41)** — medido en prod (sólo lectura), personas activas por rol:
| Puesto | Rol | Personas | Llave |
|---|---|---:|---|
| Gerencia de compras, compras, Compras Morelia, auxiliares | `gerente_compras`, `compras`, `compras_operaciones`, `auxiliar_compras` | 10 | ver · agendar |
| Mercadotecnia | `jefe_marketing`, `marketing` | 4 | ver · agendar |
| Tesorería (DC16) | `tesoreria` | 1 | ver · agendar |
| Dirección | `direccion` | 3 | ver |
Encargados de tienda (10) y almacenistas (9) no entran: la alternativa «como dice §9.6» los incluía y Francisco eligió
«sin tiendas». El puesto «Analista de Egresos» (DC16) sigue con 0 personas y sin rol: quien lo ocupe necesita
`tesoreria` o la llave por persona. La migración `20261126013618` reparte las dos llaves (sólo agrega donde faltan; no
pisa un `false` puesto a mano).
**Las cinco preguntas (skill `diseno` §0b), contestadas antes de la plantilla**
1. **Qué ve y en qué orden.** La respuesta —cuántas reuniones hay en la semana, cuántas pasaron sin minuta y cuántas
   siguen por confirmar (estas dos, de cualquier semana: son lo pendiente)— y debajo la semana de lunes a domingo, por
   hora, con el día pintado en el primer renglón de cada día. «Agendar reunión» arriba.
2. **Qué no ve.** Una rejilla de horas (con pocas reuniones sería casi toda vacía), las cifras del proveedor (Revisión,
   PQ.3.9), los acuerdos (PQ.3.10) ni la lista «por programar» (Revisión). La cancelada sí: en su día, atenuada y con su
   etiqueta, porque dice «ya no vayas».
3. **Accesibilidad.** El detalle a un clic (side-peek): temas en orden, la gente de las dos partes, los choques de
   horario y la minuta de la reunión ANTERIOR con el mismo proveedor. Semana anterior y siguiente; filtro por tipo con
   su conteo. Todo con teclado; la situación siempre en palabras.
4. **Ligas.** Cada reunión trae la anterior realizada con ese proveedor. **No** liga todavía a la regla del Calendario
   ni a Pedido: declarado aquí, entra cuando haga falta abrir uno desde el otro.
5. **¿Le toca a esta pantalla?** La agenda vive aquí; la revisión «por programar» y su ficha, en Revisión; las visitas
   por WhatsApp (PQ.3.13) entrarán sobre esta misma agenda.
**El dominio (C1)** — `libs/commercial/src/lib/supplier-meetings/supplier-meetings.domain.ts`, sin base:
- La **situación** se deriva del estado y del reloj: por confirmar · agendada · en curso · **pasó sin minuta** ·
  realizada · cancelada. Una reunión abierta que ya terminó **nunca** se da por realizada (§9.1).
- Las **acciones** por estado y hora: la misma regla arma los botones y frena la escritura. Realizada y cancelada son
  finales (la minuta no se reescribe; una cancelada no revive: se agenda otra); la minuta, sólo ya empezada.
- Agendar: fecha hasta 90 días atrás (para registrar una que ya pasó y escribir su minuta) y dos años adelante; horas
  del mismo día y no más de 12 h; hasta 20 temas; el año sólo y siempre en el plan de trabajo; **al menos una persona
  de Mega Dulces**; un usuario una vez.
- Editar recibe la lista completa de gente: el que falta se **quita con fecha** y el que cambió se quita y se agrega (los
  renglones no se editan). **Choques**: la misma persona en dos reuniones abiertas que se enciman y no han terminado;
  avisa, no impide.
**La API (C2)** — `compras/proveedores/citas`, la hora es de la Ciudad de México y la base guarda el instante:
| Ruta | Llave | Qué hace |
| `GET /` (`?semana=`) | ver o agendar | la semana (lunes a domingo) + las que pasaron sin minuta, de cualquier semana (hasta 50, con el total) + cuántas por confirmar |
| `GET /:id` | ver o agendar | la reunión, sus choques del día y la anterior **realizada** con el mismo proveedor |
| `GET /opciones` | agendar | quién puede ir: quien ve la agenda (por rol o por persona), con el área que propone su puesto |
| `GET /proveedores?q=` | agendar | el buscador común (`applySmartSearch`) por nombre o clave; también la clave con sólo ficha borrada (R4); sin internos |
| `POST /`, `/:id/editar`, `/:id/confirmar`, `/:id/minuta`, `/:id/cancelar` | agendar | las escrituras; quien agenda organiza; quién y cuándo quedan en cada una |
Sin alcance por sucursal: la reunión es con el proveedor, no con una tienda (una sola agenda, DC9).
**La pantalla (C3)** — `/compras/citas`, segunda pestaña de Proveedores (`proveedores-tabs.ts`). Quien sólo tiene las
llaves de Citas (Mercadotecnia, Tesorería, Dirección) entra al apartado por ahí; con las del Calendario, abre en el
Calendario. El diálogo de agendar va en bloques con título (Miller): con quién y para qué · cuándo y dónde · temas ·
quién va por Mega Dulces · quién va por el proveedor. Quien agenda va propuesto con el área de su puesto. Escribir la
minuta avisa que la reunión queda realizada y ya no se cambia; cancelar pide el motivo y no borra nada.
**Pruebas**
- Dominio: **27** (vitest); **6 mutantes** en rojo.
- `database/tests/test-newdb-pq3-8-citas-api.js`, contra Postgres real con el repositorio y el servicio REALES como
  `app_runtime` y el payload de la pantalla: **43 ✓ · 0 ✗** — 10:00 MX = 16:00Z, gente en orden estable, choques al
  guardar y en el detalle, 6 negativas sin guardar nada, la llave por persona cuenta, la clave con sólo ficha borrada se
  agenda, editar (quitado con fecha y quién; un participante que ya no está = 409), confirmar/minuta/cancelar con sus
  409, «pasó sin minuta», la anterior realizada, el buscador sin internos, otro tenant 404 y RLS sin filtro, y el
  `design:paramtypes` que emite TypeScript. **8 mutantes** del repositorio en rojo (uno por choque con el índice único:
  la prueba truena en vez de fallar una aserción). Transacción que se revierte.
- Arranque por metadata **18** (nueve rutas con su método, camino y llave; ni una más; negativa sin decorador).
- Vista: **16** de las funciones puras + **9** de la pantalla montada + 2 nuevas del apartado; **5 mutantes** en rojo.
- Reparto: up/up/down local en una transacción que se revierte, 7/7 (la base local no tiene el rol `tesoreria`: 3 de los
  4 roles revisados).
- `tsgo` 0 errores · `check:templates-types --all` sin errores (encontró `[minLength]`, que en este PrimeNG es
  `minQueryLength`) · `check:pantalla compras-citas` 10 de 10 reglas · `lint:boundary` verde · `check-sidebar-tabs`
  148 pestañas con las mismas 2 fallas heredadas de Contabilidad.
**La prueba visual (2026-11-26)** — API y vista locales contra Docker, con usuarios de prueba por puesto y siete
reuniones sembradas por la misma API (respuesta conocida). **116 comprobaciones, todas en verde**, en escritorio 1440,
Fold 7 abierto 750 (táctil), celular 390 (táctil) y escritorio oscuro: la respuesta y las tres cifras, el orden por día y
hora, el choque marcado en las dos que se enciman, el detalle con la minuta anterior, las semanas (cruzando de mes) y el
filtro por tipo. Por la pantalla se agendó, se escribió una minuta, se confirmó, se canceló desde el detalle y se editó, y
cada escritura se leyó después en la API (12:00 de México = 18:00Z). Dirección ve todo sin un solo botón; el encargado
cae en «sin acceso» y la API le dice 403; Mercadotecnia agenda desde el celular. Contraste ≥ 4.5:1 en oscuro.
Lo que encontró, ya arreglado:
- **Íconos que no se dibujaban.** En PrimeNG 22 `pButton` ya no tiene `icon` (ni `label`): las flechas de semana y las
  ✕ para quitar medían 18×10 px y no se veían. El ícono va dentro del botón con `[iconOnly]`. El mismo defecto vive en
  otras 18 pantallas: **AUD-UI.5**.
- **Al dedo**, «Cancelar la reunión» medía 28 px y los botones del pie de los diálogos 35: todo botón de la pantalla
  mide 44 px con puntero grueso. Quedan dos piezas internas de PrimeNG bajo 44 (la ✕ del diálogo, 36, y el botón del
  calendario, 36 de ancho), cada una con una alternativa grande en el mismo diálogo («Cerrar sin guardar» y el campo).
- **El buscador de proveedor** no ocupaba el ancho y cortaba el nombre elegido (`[fluid]`); **la ✕ de un tema** caía
  sola en otro renglón en el celular; **los temas** no llevaban su número (el preflight de Tailwind quita la viñeta);
  **«nombre· área»** salía pegado.
- **El renglón vacío del proveedor frenaba el guardado.** El diálogo abre con uno, y muchas veces no se sabe quién viene:
  un renglón NUEVO que nadie llenó ya no cuenta ni se manda; uno a medias (puesto sin nombre) sí se revisa.
**Lo que destapó una prueba.** La gente guardada en una misma transacción comparte `created_at`, y la lista salía en
orden al azar. Ahora se ordena por área (el orden del contrato) y nombre, y después el proveedor por nombre.
**Lo que NO incluye (declarado)**
- Los acuerdos (PQ.3.10), la invitación `.ics` (PQ.3.12), las visitas por WhatsApp (PQ.3.13) y la periodicidad de la
  revisión por proveedor (DC10, pasa a PQ.3.9 con la lista «por programar»).
- El manual de Citas; la liga a la regla del Calendario y a Pedido.
- `docs/MATRIZ_ACCESOS.md` se regenera desde prod **después** de aplicar el reparto.
**Para soltar** — a mano y en este orden: `20261125203927` (las tablas, PR #628) y `20261126013618` (el reparto: sólo
datos, la compuerta del despliegue la frena si no se aplica). Después, esas 18 personas vuelven a entrar (la llave viaja
en el JWT).

### 10.13 Quién definió, quién cambió y de qué a qué (PQ.3.17 · 2026-11-24)

**El problema (DC25).** El detalle de una regla decía «Definida por X el Y» con quien la CREÓ. Si otra persona cambiaba
el patrón (guardar sobre una regla viva la reemplaza), seguía nombrando sólo a X: la pantalla afirmaba lo que no era. Y el
patrón anterior se perdía: la regla sólo guarda el último `updated_by` / `updated_at`, que además se mueven igual al
sacarla del ciclo que al cambiar el patrón.

**Medido en prod (sólo lectura, 2026-11-24):**
- 16 reglas vivas de 2 personas; 2 se tocaron después de crearse (las dos por quien las creó); ninguna la cambió otra
  persona; ninguna dada de baja.
- `analytics.master_data_history` (VP.3.1) ya existe y ya vigila 14 tablas (precios, reorden, caja, libro de efectivo)
  con un disparador genérico al que se le pasan las columnas. `app_runtime` tiene INSERT, SELECT, la secuencia y el
  esquema; la función no es SECURITY DEFINER.

**Decisión (técnica, de Claude): sin tabla de historial propia (ADR-056).** Las reglas se suman al log compartido con
un disparador (migración `20261124231747`, sólo `CREATE TRIGGER`). Cada escritura de la API declara quién es
(`app.actor`, local a la transacción, como los importers en VP.3.2). Se vigila también `updated_at`: así toda escritura
deja su fila, aun la que guarda lo mismo, y «el último cambio no está en el historial» sólo puede querer decir que es
de antes de la migración.

**Las preguntas antes de construir** (skill `diseno` §0b):
1. *Qué ve y en qué orden.* En el detalle de la regla, sección «La regla»: quién la definió y cuándo; si alguien la tocó
   después, «Último cambio: quién, el día»; debajo, «Cambios», el más nuevo primero: día · quién, y qué cambió en
   palabras (el patrón entero antes → después, el responsable por nombre, fuera de ciclo con su motivo, la nota, la baja).
2. *Qué no.* Ni ids, ni nombres de columna, ni JSON, ni la hora; nada en la lista principal (al revisar no se busca eso).
3. *Accesibilidad.* A un clic (abrir la regla); una lista ordenada, cada renglón su propio elemento; sin color; nombres
   de personas, no ids; «sin nombre declarado» cuando una escritura no dijo quién; los 10 más recientes y cuántos hay.
4. *Ligas.* DC25 (define la jefa de compras) y PQ.3.19 (el comprador ajusta la regla de su sucursal): el rastro que
   PQ.3.19 necesita es éste.
5. *¿Le toca?* Sí: el detalle de la regla es donde ya se dice quién la definió.

**Cómo quedó (🧪; viaja en el mismo PR que (c), que toca los mismos archivos):**
- **Migración** `20261124231747`: el disparador sobre `commercial.purchase_review_rules` (patrón completo, responsable,
  fuera de ciclo, nota, baja y `updated_at`). Verifica que existan las columnas y el log antes de crearlo; `down()` lo
  quita y la historia escrita se queda. ⚠️ Sólo crea un disparador: la compuerta del despliegue la clasifica NO_MEDIDO,
  así que se aplica ANTES de soltar.
- **API.** `GET /compras/calendario` trae por regla `ultimo_cambio` (de la regla misma: quién y cuándo) y `cambios` (los 10
  más nuevos del log, con `antes` / `despues` y los nombres de los responsables), más `historial: { measured, note }`. La
  lectura va en un SAVEPOINT y primero mira que el disparador esté activo: si no, el historial se DECLARA no medido y no
  se manda `cambios` (nunca «sin cambios» por defecto). Guardar, sacar del ciclo y dar de baja declaran quién.
- **Contrato.** `historialDeLaRegla` reconstruye la regla entera antes y después de cada cambio (hacia atrás desde la de
  hoy; lo que el cambio trae manda sobre lo reconstruido) y `ultimoCambioSinHistorial` dice si el último cambio es de
  antes del historial.
- **Pantalla.** «Último cambio: …, el …» y la lista «Cambios» en el detalle. Un último cambio sin fila se dice: «Ese último
  cambio es de antes de que se guardara el historial: se sabe quién y cuándo, no de qué a qué.» Las 2 reglas tocadas en
  prod lo van a decir así.
- **Manual.** La figura del detalle con «Último cambio» y «Cambios», su leyenda, el consejo «Quién la definió», y sale de
  «Lo que viene para la gerencia».
- **Pruebas.**
  - `test-newdb-pq3-17` contra Postgres real, como `app_runtime`: **13 ✓**. Una regla recién definida no tiene último
    cambio; otra persona cambia el patrón y la regla nombra a las dos, con el antes y el después; una tercera escritura de
    otra persona se le atribuye a ella (el actor no se hereda de la anterior); guardar lo mismo deja su fila; sin declarar
    quién queda en `null`; la baja queda con quién; NEGATIVA: sin el disparador, se declara no medido.
  - Sin regresión: `test-newdb-pq3-4` 50 ✓, `pq3-21` 23 ✓, `pq3-6` 18 ✓.
  - Contrato 51 ✔, dominio 56 ✔, vista y pantalla 78 ✔ (con el candado del manual).
  - **8 mutantes en rojo:** fuera de ciclo sin declarar quién; sin disparador dice «medido»; la migración sin
    `updated_at`; el dominio manda cambios sin historial medido; el «antes» sin reconstruir; sin último cambio dice que
    falta historial; la vista pinta sin historial medido; la pantalla sin «Último cambio».
  - `check:pantalla` cumple.
  - **Prueba visual (2026-11-25), 40/40**, contra la API local y Postgres de Docker con la migración aplicada por su `up()`
    real y usuarios de prueba locales:
    - Controles antes de escribir: la regla nunca cambiada sólo dice «Definida por»; la cambiada antes del disparador
      dice quién y cuándo y la frase «de antes de que se guardara el historial», sin inventar «Cambios».
    - Escritura real por pantalla de **dos gerencias** sobre la misma regla: una corrige el patrón y pone responsable, la
      otra la saca del ciclo. La base guarda dos filas escritas por `app_runtime`, cada una con su actor; el detalle dice
      «Último cambio» de la segunda, «Definida por» sigue siendo quien la creó, y «Cambios» trae los dos pasos, el más
      nuevo primero, con el paso viejo leyéndose igual (patrón de martes y viernes a jueves y viernes; responsable de
      nadie a la gerencia).
    - Fold 7 y celular táctiles: los pasos caben (sin desplazamiento lateral), letra ≥ 12 px, botones del detalle ≥ 44 px.
      Escritorio oscuro: contraste de «Cambios» ≥ 6.9:1.
    - **Negativa:** sin el disparador, la API declara `historial.measured: false` (sin `cambios`, no una lista vacía) y
      la pantalla muestra «Último cambio» con el aviso; al reponerlo, los dos cambios vuelven.
  - **Con (c) en la misma corrida:** «Sacar del ciclo a los N» define la regla y la saca del ciclo en UNA transacción, y
    el detalle mostraba «Cambios» (la salida del ciclo) sin «Último cambio»: dos piezas de la pantalla contestaban
    «¿se cambió?» con reglas distintas. Ahora lo escrito en la misma transacción del alta es parte del alta, con la misma
    regla que «Último cambio» (`changed_at > created_at + 1 s`); la fila se queda en el log. `test-newdb-pq3-17` **14 ✓**
    y su mutante (sin el filtro) en rojo; la prueba visual de (c) lo confirma en la pantalla.
  - **Revisión independiente** (otra sesión, sin mis conclusiones), sin bloqueantes. Encontró que un usuario sin nombre en
    `identity.users` salía como «sin nombre declarado», que en la pantalla quiere decir «escrito fuera de la Suite»: ahora
    `null` es SÓLO la escritura que no dijo quién, y un usuario sin nombre dice «sin nombre registrado».
    `test-newdb-pq3-17` **15 ✓** y su mutante en rojo.
- **Deuda con nombre** (de la misma revisión; de borde, y sin código que no se pueda probar de forma determinista):
  - `[PQ.3.17.d1]` «Último cambio» sale de la regla y «Cambios» del log: una escritura a mano (SQL fuera de la API, que
    no mueve `updated_by`/`updated_at`) los puede desalinear. Con historial medido, «Último cambio» podría salir del log.
  - `[PQ.3.17.d2]` Lo cambiado antes del disparador no está en el log. Hoy son 2 reglas en prod: cuando se vuelvan a
    cambiar, el aviso «de antes del historial» se va y la lista no dice que le faltan los cambios de antes.
  - `[PQ.3.18.c1]` Concurrencia en «Sacar del ciclo a los N»: si otra gerencia define la regla de un ocasional entre la
    lectura y la escritura, se reemplaza en vez de omitirse. Pide dos gerencias en el mismo segundo sobre el escalón 3.
  - `[PQ.3.18.c2]` Si la actividad de 12 meses (día fijo) no se pudo medir y la compra sí, un proveedor de pocas compras
    con día fijo cae al escalón 3. El diálogo lo nombra antes de guardar.
  - `[PQ.3.18.c3]` La fecha del diálogo sale de la carga de la pantalla: abierta pasada la medianoche promete un día
    antes; el aviso final dice la fecha real del servidor.
- **Falta:** el merge (va en el mismo PR que (c)), la migración `20261124231747` antes de soltar y verlo en prod.

### 10.20 Acuerdos: lo que se decide en una reunión, con dueño y fecha (PQ.3.10 · DC43–DC46 · ADR-128 · 2026-11-26)

**Para qué.** Una reunión con el proveedor termina en compromisos: «el proveedor manda su lista el viernes», «Finanzas
revisa el plazo de pago», «Mercadotecnia arma la exhibición de diciembre». Hoy se pierden en un correo o en la libreta.
Un acuerdo es **un compromiso con dueño, fecha y cierre**, que le aparece a su responsable en «Mi trabajo» y con el que
abre la reunión siguiente.

**Medido antes de construir** (pg-prod 7688376744939610156, sólo lectura, 2026-11-26): Citas salió el 2026-11-26 y tiene
**0 reuniones** guardadas; sus llaves llegaron a 18 personas, que tienen que volver a entrar. Acuerdos se construye sobre
una pantalla que todavía nadie usó: la primera medición de uso real es de Citas, no de Acuerdos.

**El dato (C0) — `commercial.supplier_agreements`, dato propio** (las reuniones no dejan rastro en Kepler):
- `meeting_id` **obligatorio** (DC45), con llave compuesta `(tenant_id, meeting_id)` a `supplier_meetings`. El
  proveedor **no se copia**: se deriva de la reunión (ADR-056).
- `area`: `compras` · `marketing` · `finanzas` · `direccion` (las de los participantes de Citas) · `supplier` (el
  proveedor). `description`: qué se acordó, en una línea larga (no vacía).
- `assigned_to` (uuid, **siempre** una persona de la Suite): el responsable. Si el área es `supplier`, es quien organizó
  la cita (DC43) y `supplier_contact` guarda el nombre de la persona del proveedor (obligatorio en ese caso, prohibido en
  los demás: CHECK).
- `assigned_by` (uuid) y `assigned_at`; `due_date` (fecha compromiso, obligatoria).
- `status` en el canónico del contrato: `pending` · `in_progress` · `done` · `cancelled`. **Cerrar exige nota**:
  `done`/`cancelled` ⇔ `closed_at`, `closed_by` y `closing_note` no vacía (CHECK).
- `tenant_id` + RLS por tenant; `app_runtime` lee, inserta y actualiza, **no borra** (un acuerdo se cancela).

**La regla (C1).** Sólo una reunión **realizada** (con minuta) recibe acuerdos: lo acordado sale de lo que pasó, y la
minuta ya la exige Citas para marcarla realizada. Una cancelada no recibe. El responsable interno se elige entre las
personas que AGENDAN Citas (DC44: cada responsable cierra el suyo; quien sólo ve no podría); el del proveedor lo pone el servidor (el organizador), no la pantalla. Cambiar responsable o
fecha deja quién y cuándo.

**Mi trabajo (ADR-128).** `commercial.supplier_agreements` es la **novena** fuente de `FUENTES_TAREA` (`[OR.4]`), con
su adaptador (sin dialecto: ya guarda el canónico) y su entrada en «Mi trabajo» que lleva a Proveedores › Acuerdos. Sin
quinta tabla de tareas: el acuerdo ES la tarea de su responsable, como el ticket de la Mesa (ADR-081) y el vale (MDT).

**Lo que NO hace este tramo** (DC46): las ligas por área; el plan de trabajo anual (`[PQ.3.11]`); avisos por correo o
WhatsApp; acuerdos sin reunión.

**El orden:** C0 (tabla, prueba contra Postgres real con negativas y mutantes) → C1 (dominio) → C2 (API con las llaves de
Citas, DC44) → C3 (la pestaña «Acuerdos»: vencidos y de la semana primero, por área, con la reunión de origen; y en el
detalle de cada cita, sus acuerdos). Antes de C3, las preguntas de la skill `diseno` §0a por escrito.

### 10.21 Revisión: a quién le debemos la revisión de negocio y con qué números llegamos (PQ.3.9 · 2026-11-29)

Medido antes de diseñar (pg-prod, sólo lectura, 2026-11-29):

- **El 80 % de la compra de 12 meses son 48 proveedores** de 341 claves (80.3 %); 50 % = 10 y 90 % = 89. Es el mismo
  cálculo del embudo (§10.10, `SQL_COMPRA_DOCE_MESES`: OC vivas, sin canceladas).
- **Revisiones de negocio en la Suite: 0** (`commercial.supplier_meetings` sin filas; Citas salió el 2026-11-26). Hoy los
  48 están «por programar».
- **La tendencia contra el año anterior NO se puede medir.** `analytics.erp_purchase_orders` trae OC desde 2025-01, pero
  la historia en firme empieza en **enero de 2026** y las sucursales entran escalonadas: 3 en enero, 4 en febrero, 5 en
  marzo, 6 en junio, 7 en agosto y las 9 desde septiembre. De los 48, sólo 10 tienen compra en los 12 meses anteriores.
  Comparar contra eso sería comparar contra sucursales que no estaban: la ficha lo declara, no lo dibuja.
- Del Calendario: 41 reglas vivas en 32 proveedores; **11 de los 48** tienen regla.
- La llave del ciclo (`COMPRAS_CALENDARIO_CICLO`, DC8/DC25) la tiene sólo `gerente_compras` (2 personas): es la misma
  gerencia que DC10 nombra para fijar la periodicidad.

**Las fuentes del lado proveedor, medidas** (§9.2; ninguna ficha ni endpoint junta hoy todo de un proveedor):

| Bloque | Fuente que ya existe | Medido el 2026-11-29 | Qué hace la ficha |
|---|---|---|---|
| Compra de 12 meses | `analytics.erp_purchase_orders` (el SQL del embudo) | 48 de 48 | por mes, con su peso en la compra; la cobertura por sucursal dicha |
| Tendencia | la misma | historia desde enero de 2026, sucursales escalonadas | **no se mide**: se declara por qué |
| Cumplimiento de surtido | `analytics.v_supplier_fill_rate` (matvista `mv_supplier_fill_rate`) | **calculada el 2026-10-02 y nunca refrescada** (58 días); 30 de 48 con dato; el proveedor sale por nombre, no por clave; sin impuestos; no separa lo que cancelamos de lo que no surtió | va con su fecha («al 2 de octubre») y sus límites; refrescarla es hallazgo aparte |
| Tiempo de entrega | ninguna válida: en Kepler el 73 % de las OC se capturan el mismo día que la entrada | — | **no se mide**: es PQ.3.27 |
| Cartera y pagos (DC16) | `finance/creditor-statements/:codigo` (ECA, clave de Kepler) y el Calendario de Pagos | existe; pide `FINANCE_PAYMENTS_VER` | los totales (saldo, vencido, programado) a todos los que ven Citas; el detalle por factura y pago, sólo con la llave de Pagos (DC49) |
| Condición pactada | `commercial/supplier-credit-terms` | 12 de 47 fichas con plazo | el plazo pactado o «sin plazo capturado» |
| Acuerdos de Mercadotecnia | `commercial.promo_agreements` | **0** capturados; el proveedor es texto libre | «0 acuerdos MKTN001»; la liga es DC46 |
| Reuniones y acuerdos | Citas y Acuerdos (PQ.3.8, PQ.3.10) | 0 y 0 | las anteriores y lo abierto |
| Regla del Calendario | `commercial.purchase_review_rules` | 11 de 48 con regla | su regla y su estado de hoy, o «sin regla» |

**Los doce pasos (skill `diseno` §0a)**

1. **Propósito.** La pestaña contesta *«¿a qué proveedor le debemos la revisión de negocio de este periodo?»*. La ficha
   del proveedor contesta otra pregunta (*«¿cómo vamos con él?»*) y por eso es el detalle, no la pantalla.
2. **Quién entra.** Los mismos de Citas (DC41): `COMPRAS_CITAS_VER` (8 roles, 18 personas) consulta; agendar la revisión
   es agendar una cita (`COMPRAS_CITAS_AGENDAR`, 7 roles). La periodicidad la fija `COMPRAS_CALENDARIO_CICLO` (DC10).
3. **El estado real.** 48 por programar, 0 agendadas, 0 hechas. El cuello no es la pantalla: es que nadie ha agendado una
   revisión. Por eso lo primero que se ve es cuántos faltan y cuánto pesan, con el botón para agendar.
4. **Nivel 0.** La respuesta (*«48 proveedores, el 80 % de la compra, sin revisión este trimestre · quedan 32 días»*) y la
   lista **por peso en la compra, de mayor a menor** (lo que más pesa, primero): proveedor, peso, última revisión
   («nunca»), la agendada si hay, acuerdos abiertos y **Agendar revisión** (abre el formulario de Citas con el proveedor
   y el tipo puestos).
5. **Qué no ve.** Los proveedores «a pedido» (fuera del 80 % y sin periodicidad fijada) no están en la lista: quedan a
   un clic, con su conteo. Las revisiones ya hechas del periodo bajan a su propio filtro.
6. **Desglose.** Cada cifra de arriba filtra la lista (por programar · agendadas · hechas · a pedido). La fila abre la
   **ficha** del proveedor (side-peek). La ficha liga a Citas (sus reuniones), a Acuerdos (`?proveedor=`) y al
   Calendario (sus reglas).
7. **Accesibilidad.** Por nombre y clave, con el buscador común; el peso con su %; «nunca» es texto, no un guion.
8. **Ligas.** Viene del embudo del Calendario (el mismo 80 %); va a Citas (la revisión es una reunión de tipo
   `business_review`) y de ahí a sus acuerdos.
9. **¿Le toca a esta pantalla?** La lista «por programar» y la periodicidad viven aquí (DC34). La reunión y su minuta, en
   Citas; los acuerdos, en Acuerdos.
10. **Maqueta.** La del 2026-11-20 (tableros «Revisiones de negocio por programar» y «Ficha de revisión»).
11. **Criterios.** (abajo, por capa)
12. **Lo que la interfaz no puede resolver.** La tendencia anual (historia de OC desde enero de 2026, sucursales
    escalonadas); el tiempo de entrega (PQ.3.27); el cumplimiento de surtido al día (la matvista no se refresca); los
    bloques de venta, que son PQ.3.30.

**Lo que decidió Francisco el 2026-11-29 (DC47–DC50, todas como se propusieron)**

- **DC47 — El periodo es el de calendario.** Trimestral = ene–mar, abr–jun, jul–sep, oct–dic; a un proveedor le falta su
  revisión si no tiene una hecha o agendada dentro del trimestre en curso. Semestral y anual, igual, por semestre y año.
  La revisión discute el periodo que cerró; el primer día de cada trimestre los trimestrales vuelven a «por programar».
- **DC48 — La venta de un producto se cuenta para el proveedor de su línea en el catálogo** (`catalog.products.supplier_id`,
  de `kdpv`), no se reparte por lo comprado. Es el precedente de TDA.A2: una venta no sabe de qué entrega salió (el 94.8 %
  de la venta es de productos que llegan de más de un proveedor). Cierra R5 para la ficha.
- **DC49 — La cartera: totales para todos, detalle para Tesorería.** Saldo, vencido y lo programado los ve quien ve Citas
  (Compras ya ve esos totales en Pedido); el detalle por factura y por pago, sólo con `FINANCE_PAYMENTS_VER`.
- **DC50 — El share es su parte de la venta de su categoría dentro de Mega Dulces** (tipo y grupo de Kepler). El share
  de mercado externo sólo si el proveedor lo trae, marcado como dato suyo.

**Dos tramos, porque las fuentes no están igual de listas**

- **PQ.3.9 — la lista y la ficha del lado proveedor**: «por programar» con la periodicidad, y la ficha con compra, regla
  del Calendario, reuniones y acuerdos, condición pactada, cartera (DC49), surtido con su fecha y los acuerdos de
  Mercadotecnia. Lo que no se mide (tendencia anual, tiempo de entrega) se declara en la ficha, con su porqué.
- **PQ.3.30 — la ficha del lado venta** (DC48, DC50): venta y margen por categoría, share, principales clientes, pisos de
  venta y canales. Sus trampas ya medidas: el margen sale de `v_margin_standard_daily` (nunca de `mv_sales_blended`, que
  repite el markup); la re-factura vecinal (`U-D-12`) se excluye con `es_refactura`; los 12 meses mezclan Kepler con
  impuestos y Wincaja sin ellos (AUD-DAT.33), así que todo monto dice su base; el canal va con `LEFT JOIN` al mapa
  (VERDAD §23); la categoría de `catalog.products.category_id` no sirve (38 % repite el proveedor).

**La base (C0 de PQ.3.9): `commercial.supplier_review_cadence`**

La periodicidad es dato propio (DC10: la fija la gerencia de compras) y no tiene casa: las reglas del Calendario son de
revisión de PEDIDO, otra cosa. Una tabla chica, sólo para las excepciones:

- `supplier_code` (la clave de Kepler, como las reglas y las citas) y `period`: `quarter` · `semester` · `year` ·
  `on_request` («a pedido»: sale de la lista aunque pese). Una viva por proveedor.
- `note` (por qué, opcional); `tenant_id`, auditoría, `deleted_at`/`deleted_by` (se quita con fecha, nunca con DELETE);
  RLS forzado; `app_runtime` sin `DELETE` ni `TRUNCATE`.
- **Sin fila, manda el peso**: el 80 % de la compra de 12 meses es trimestral (DC10) y el resto, a pedido. Así la tabla
  arranca vacía y la lista ya sirve; la gerencia sólo escribe lo que se sale de la regla.
- La escribe `COMPRAS_CALENDARIO_CICLO` (la misma llave del ciclo, DC8/DC25): sin llaves nuevas.

**Criterios de aceptación**

- C0: los CHECK aceptan exactamente los periodos del contrato; una viva por proveedor; `app_runtime` no borra; RLS por
  tenant; probado contra Postgres real con sus mutantes.
- C1: el trimestre, semestre y año de una fecha de México; la situación (por programar · agendada · hecha · pasó sin
  minuta) sale de las reuniones `business_review` del periodo; el 80 % con la misma regla del embudo.
- C2: la lista y la ficha con las llaves de Citas; la periodicidad con la del ciclo; la cartera según DC49; cada bloque
  que falle se declara (`measured: false`), nunca en cero.
- C3: la respuesta arriba, la lista por peso, «Agendar revisión» abre Citas con el proveedor y el tipo puestos; prueba
  visual en 3 perfiles.

### 10.22 La ficha del lado venta: lo que se midió y lo que sale ya (PQ.3.30 · DC51–DC52 · 2026-11-30)

Medido antes de construir (pg-prod, sólo lectura, 2026-11-30, ventana 1-oct → 29-nov):

- **Kepler cubre las 9 sucursales desde el 30 de septiembre** (`analytics.v_branch_erp_cutover`: la última en cambiarse
  fue la `00`). Antes, 6 sucursales vendían parte del tiempo en Wincaja, sin costo por renglón ni cliente. Por eso el
  trimestre jul–sep no está completo en Kepler y una comparación contra el trimestre anterior todavía no se puede hacer.
- **El margen** (`analytics.v_margin_standard_daily`, VERDAD §16): el **100 %** de la venta neta de la ventana trae costo
  (del renglón o de la ficha). Venta **sin impuestos** (IVA e IEPS fuera por renglón).
- **La categoría** (`analytics.v_product_taxonomy`, tipo y grupo de Kepler, DC50): el **99 %** de la venta tiene tipo;
  «NO APLICA» es un valor real (~9 % de la venta), no un hueco. Tipo y grupo no son jerarquía: la categoría es el PAR.
- **La línea del catálogo** (DC48): **45 de los 48** proveedores del 80 % tienen venta en su línea.
- ⛔ **La re-factura de las rutas vecinales** (`U-D-12` que re-emite el ticket, VEC.7): en la ventana es ~2.8 % de la venta
  de Kepler y ~36 % del canal vecinal; en la línea de cada proveedor, **mediana 2.4 %, p90 6.7 %, máximo 14.4 %; 18 de los
  45 pasan de 3 %**. En las vistas rápidas va mezclada con el contado no fiscal real (`U-D-12` fuera de las rutas, ~1.9 %
  de la venta): la vista del margen no trae la marca y la del sell-out la mete en «Vecinal». Sólo la separa la línea
  canónica (`analytics.v_kepler_sales_lines.es_refactura`), renglón por renglón.
- **El cliente** sólo existe en esa misma línea: «CONTADO» es el 95 % del mostrador, y en la línea de cada proveedor la
  venta con cliente identificado va del **15 % al 60 %** (mediana 39 %).
- ⛔ **La línea canónica no sirve para abrir una ficha**: es una vista en vivo sobre `kdm1`/`kdm2`; una pasada por la
  ventana tarda **12–14 s**, y acotada a los SKUs de un proveedor el planificador elige un plan que pasó de **300 s** (lo
  cortó su `statement_timeout`). No hay ninguna vista materializada con cliente.
- La consulta de la ficha con las vistas rápidas: **0.5–2.6 s la línea + 0.6–1.2 s las categorías** (tres proveedores,
  del más grande al más chico). Cuadra: la suma de sus categorías = la venta de la línea, al centavo; ninguna categoría con
  share mayor a 100 %.

**Lo que decidió Francisco el 2026-11-30**

- **DC51 — Sale ya lo que las vistas rápidas miden bien.** Venta y margen por categoría, share en la categoría y pisos de
  venta, **sin el `U-D-12`**: con eso la re-factura no infla nada; el contado no fiscal real queda fuera y la ficha dice
  cuánto fue. Canal y principales clientes se **declaran** («no medido», con su porqué) hasta que exista su base:
  **PQ.3.31**, que es materializar la venta renglón por renglón (2ª materialización, regla 2) o extender la del sell-out
  (cambia cifras publicadas). Esa la decide Edgar.
- **DC52 — El periodo.** El trimestre de calendario que cerró (DC47) cuando Kepler lo cubre entero; si no, el trimestre en
  curso a la fecha, y la ficha lo dice. Hoy sale del 1 de octubre a ayer; desde enero de 2027, oct–dic 2026.

**Cómo queda (los doce pasos, en corto)**

1. **Propósito.** El bloque contesta *«¿cómo se vende lo de este proveedor en Mega Dulces?»*: es la otra mitad de la
   ficha, la que se lleva a la mesa con el proveedor.
2. **Quién entra.** Los mismos de la Revisión (`COMPRAS_CITAS_VER` o `COMPRAS_CITAS_AGENDAR`): sin llaves nuevas.
3. **Estado real.** 0 revisiones hechas; nadie ve hoy la venta de un proveedor junta con su compra.
4. **Nivel 0 (en la ficha).** Venta del periodo sin impuestos y su margen, con el periodo dicho («oct–dic 2026, a la
   fecha») y lo que quedó fuera (`U-D-12`).
5. **Qué no ve.** La venta por SKU (eso es Tienda › Análisis, TDA.A2), la comparación contra el periodo anterior (no hay
   periodo completo con qué) y el share de mercado externo (sólo si el proveedor lo trae).
6. **Desglose.** Categorías: tipo › grupo, venta, margen y share, las que juntan el 80 % de su venta y el resto a un clic.
   Pisos: cada sucursal y las rutas de reparto juntas, con su parte de la venta del proveedor.
7. **Accesibilidad.** Todo monto dice su base («sin impuestos»); el % sin dato dice «sin dato».
8. **Ligas.** Viene de la lista de Revisión; la ficha es la misma (side-peek), este bloque llega aparte.
9. **¿Le toca?** Sí: DC11 lo pidió en la ficha. El análisis fino por producto vive en Tienda.
10. **Maqueta.** La «Ficha de revisión» del 2026-11-20, bloques de venta.
11. **Criterios.** Abajo.
12. **Lo que no puede resolver.** Canal y clientes sin re-factura (PQ.3.31); la tendencia (no hay periodo anterior
    completo en Kepler); la línea es la de HOY: si a un producto le cambian el proveedor, su venta se re-atribuye sola.

**La API**: `GET compras/proveedores/revision/:codigo/venta`, **aparte de la ficha** (1–4 s), para que el lado proveedor
no espere a la venta. Devuelve `venta` (medida o declarada), `canales` y `clientes` (declarados, DC51).

**Criterios de aceptación**

- C1: la ventana (DC52) con sus bordes: trimestre cerrado cubierto, cambio de sistema dentro del trimestre, primer día del
  trimestre, ninguna sucursal con corte; la venta por categoría y por piso suma la de la línea; el share es contra su PAR
  tipo › grupo y nunca pasa de 100 % sin decirlo; las rutas se juntan en un renglón.
- C2: contra Postgres real como `app_runtime`, con sustitutos de las vistas de margen y de corte que tienen SUS columnas: el
  `U-D-12` fuera y su monto dicho, el share contra toda la categoría (de cualquier proveedor), la clave que no existe 404;
  y el repositorio REAL en sólo lectura contra prod con los mismos cuadres.
- C3: el bloque en la ficha con su propio estado de carga, la base de impuestos en cada monto, el periodo dicho, canal y
  clientes declarados; prueba visual en 3 perfiles y oscuro.

### 10.23 El plan de trabajo anual: a quién se le debe y cómo va (PQ.3.11 · DC53–DC54 · 2026-11-30)

Medido antes de construir (pg-prod, sólo lectura, 2026-11-30):

- **0 reuniones** guardadas en Citas (de ningún tipo) y **0 acuerdos**. Citas se abrió **9 veces en 2 días**
  (`compras_operaciones`, `direccion`, `gerente_compras`) y Acuerdos **2**: la gente ya entra, todavía no captura.
- **0 acuerdos MKTN001** (`commercial.promo_agreements`): la liga del plan con Mercadotecnia (DC12) no tiene con qué
  medirse, y además es el segundo tramo de DC46. Se declara.
- Citas ya guarda el **año del plan** (`supplier_meetings.work_plan_year`, sólo y siempre en el plan de trabajo, 2025–2100)
  y no limita a uno por proveedor y año: el plan de un año son **sus reuniones de plan de trabajo de ese año** (el
  arranque y, si hay, sus seguimientos).

**Lo que decidió Francisco el 2026-11-30**

- **DC53 — A quién se le debe.** Al 80 % de la compra de 12 meses, con la MISMA consulta y la MISMA regla que la Revisión
  (DC10). La pantalla dice cuántos de ellos no tienen plan del año y ofrece «Agendar plan de trabajo» (Citas con el
  proveedor, el tipo y el año puestos). Los demás pueden tenerlo y se ven, pero no cuentan como faltantes.
- **DC54 — Qué cuenta.** Sólo los acuerdos de sus reuniones de plan de trabajo de ese año. Lo que sale de una revisión o
  de una cita sigue en Acuerdos y no mueve el avance del plan.

**Cómo queda (los doce pasos, en corto)**

1. **Propósito.** *«¿Con qué proveedor nos falta el plan del año, y cómo va lo que pactamos en él?»*. El acto que cierra:
   agendar el plan al que le falta, o abrir el acuerdo atrasado.
2. **Quién entra.** Los de Citas y Acuerdos (DC41, DC44): `COMPRAS_CITAS_VER` o `COMPRAS_CITAS_AGENDAR`. Sin llaves nuevas.
3. **Estado real.** 0 planes: el primer uso será agendarlos. Por eso arriba va cuántos faltan del 80 %.
4. **Nivel 0.** En la pestaña Acuerdos, la vista «Plan de trabajo» con el año: la respuesta (*«Faltan 48 de 48 planes de
   trabajo 2027 del 80 % de la compra»*), la lista con lo que falta primero (por peso) y después los que tienen plan
   (lo atrasado primero): proveedor, peso, situación del plan (sin plan · agendado · pasó sin minuta · hecho), avance
   («3 de 5 cumplidos») y vencidos.
5. **Qué no ve.** Los acuerdos de revisiones y citas (DC54: siguen en la vista de Acuerdos); el avance de sell-out de cada
   MKTN001 (DC46, segundo tramo; hoy 0 acuerdos MKTN001), declarado.
6. **Desglose.** La fila abre el plan en side-peek: sus reuniones (a Citas), el avance por área (compras, Mercadotecnia,
   Finanzas, Dirección, el proveedor) y cada acuerdo con su responsable, fecha y estado.
7. **Accesibilidad.** Buscador común; la situación en palabras; el avance como «N de M», no sólo una barra.
8. **Ligas.** Viene de Citas (la reunión de plan) y de Acuerdos; va a Citas a agendar o a abrir la reunión.
9. **¿Le toca?** Sí: DC32 lo puso en Acuerdos. Capturar o cerrar acuerdos sigue en la vista de Acuerdos y en la reunión.
10. **Maqueta.** La de Revisión: respuesta, tira, barra, tabla densa + side-peek.
11. **Criterios.** Abajo.
12. **Lo que no resuelve.** La liga con MKTN001 (DC46) y los avisos (correo, PQ.3.12).

**La API**: `GET compras/proveedores/acuerdos/plan?anio=AAAA` (los años que se ofrecen: el en curso, el siguiente y los
que ya tienen plan). Sin tabla nueva: lee `supplier_meetings` (tipo y año), `supplier_agreements` y el peso de la Revisión.

**Criterios de aceptación**

- C1: la situación del plan con la regla de Citas (hecho manda sobre sin minuta y agendado; la cancelada no cuenta); el
  avance cuenta cumplidos contra el total sin cancelados, por área; el orden (falta primero, por peso; luego lo atrasado).
- C2: contra Postgres real como `app_runtime`: el 80 % con la consulta real; un acuerdo de una revisión NO entra al plan;
  una reunión de plan de OTRO año tampoco; la cancelada no hace plan; sin la compra medida, nadie «falta» y se dice; con
  otro tenant, nada.
- C3: la vista en Acuerdos con la respuesta arriba, «Agendar plan de trabajo» sólo con la llave de agendar; prueba visual
  en 3 perfiles y oscuro.

### 10.24 La liga de Mercadotecnia con su MKTN001 (PQ.3.10.2 · DC55–DC56 · 2026-12-01)

**El pedido.** Francisco, 2026-12-01, antes de seguir: validar que los acuerdos de Mercadotecnia que salen de una
reunión (Citas › Acuerdos) estén ligados a los acuerdos con proveedor de Mercadotecnia (formato MKTN001, Promociones MKT
› Acuerdos, `commercial.promo_agreements`, `[MKT.1]`).

**Lo medido** (prod, sólo lectura, `system_identifier` verificado):

| Hecho | Cifra |
|---|---|
| ¿Algo une las dos tablas? | **No**: ni `supplier_agreements` ni `promo_agreements` tienen una columna que apunte a la otra. DC46 dejó «Mercadotecnia → MKTN001» para un segundo tramo, y el plan (PQ.3.11) lo declaraba |
| Acuerdos de Citas | 2 (1 de Mercadotecnia, de prueba; 1 de Dirección) |
| MKTN001 en la Suite | **0**. MKT no tiene alta en pantalla: su alta (`[MKT.41]`) está en el plan de MKT del 2026-11-20, sin código |
| El proveedor del MKTN001 | sólo texto: `supplier_id` existe sin llave y **ningún camino lo escribe** |
| Las claves de proveedor de Citas | las 9 existen en `catalog.suppliers` |
| La ficha de Revisión (PQ.3.9) | contaba los MKTN001 «del proveedor» sólo por `supplier_id`: con el alta de hoy habría dado 0 siempre |

**Decisiones:** DC55 (la liga se construye desde Compras, en nuestra tabla) y DC56 (se cumple a mano, con nota).

**Cómo quedó:**

- **C0** — migración `20261201194218`: `promo_agreement_id`, `promo_linked_by` y `promo_linked_at` en
  `commercial.supplier_agreements`; llave compuesta a `promo_agreements` con `ON DELETE SET NULL (promo_agreement_id)`
  (no le pone candado al módulo de MKT, que borra con `deleted_at`); CHECK «sólo Mercadotecnia» y «una liga dice quién y
  cuándo»; índice único parcial: un MKTN001 cumple a lo más un acuerdo. Columnas nulas: ningún camino de inserción cambia.
- **C1** — `supplier-agreements.mktn.domain.ts`: qué acuerdo se liga (Mercadotecnia, no cancelado), qué MKTN001 se le liga
  (no borrado, no cancelado, no de otro proveedor, no el que ya cumple otro acuerdo), ligar dos veces no reescribe, uno
  ligado no cambia de área, el orden para elegir (mismo proveedor primero, después los que sólo traen el texto).
- **C2** — `GET …/acuerdos/:id/mktn001` (su liga y a cuáles; los que no se ofrecen, contados por su razón; con 0 en la
  Suite, se dice), `POST …/:id/mktn001` (`{ promo_agreement_id }`) y `POST …/:id/mktn001/quitar`. Las llaves de Citas,
  sin llaves nuevas. Cada acuerdo trae `mktn001` en la lista, en la reunión y en el plan.
- **C3** — en el detalle del acuerdo de Mercadotecnia, «Su MKTN001»: con liga, folio y estado, vigencia, mecánica, quién lo
  ligó, «Quitar la liga» y «Abrir Promociones MKT» (sólo a quien tiene su llave; su pantalla no abre uno por id todavía);
  sin liga, por qué no hay qué ligar o «Ligar su MKTN001» (lista con radios, buscador común, el único ya elegido). En
  Citas, el renglón del acuerdo dice «MKTN001 …» o «Sin MKTN001». El plan dice cuántos de sus acuerdos de Mercadotecnia
  ya tienen su MKTN001. La ficha de Revisión cuenta también el MKTN001 sin clave que cumple un acuerdo de ese proveedor,
  y ya no cuenta los borrados.

**Verificado:** dominio 14 ✔ · API contra Postgres 37 ✓ · 0 ✗ (con el payload de la pantalla; 10 negativas sin guardar; el
CHECK y el índice único escribiendo directo) · 9 de 9 mutantes en rojo (dominio, repositorio, Revisión y migración) ·
regresión: Acuerdos 47/0, Plan 21/0, Revisión 45/0 · vista 71 ✔ y 5 de 5 mutantes · `check:pantalla` 0 fallas en Acuerdos
y Citas · plantillas tipadas · **prueba visual ✔ 76 ✓ · 0 ✗ (con permiso de Francisco, 2026-12-01, copia limpia de `origin/main` + los dos commits contra Docker: escritorio, Fold 7, celular y oscuro)**, con PQ.3.10.1: ligar y quitar por la pantalla, la lista para elegir, el renglón de Citas, Dirección (ve y va a Promociones MKT, no liga), 44 px al dedo, contraste, nada se sale de lado. La prueba encontró que la minuta decía el día de UTC («La escribió … el miércoles 2» a las 20:50 del martes 1): se corrigió con `fechaMx`. La migración se aplica antes de soltar.

**Para Mercadotecnia** (`[MKT.32]`, `[MKT.41]`; dev de MKT) — la liga ya existe y es de lectura libre para su módulo:

1. Su alta puede **nacer ligada**: si el MKTN001 sale de un acuerdo de Citas, escribir en ese acuerdo
   `promo_agreement_id`, `promo_linked_by` y `promo_linked_at` (o dejar que Compras lo ligue desde el acuerdo).
2. Guardar `supplier_id` (`[MKT.32]`) hace que «Mismo proveedor» funcione y que el de otro proveedor ya no se ofrezca.
3. Su pantalla podría abrir un MKTN001 por id (p. ej. `/mkt/acuerdos?acuerdo=<id>`): hoy la liga desde Compras lleva a la
   lista y se busca por folio.
4. Su expediente puede decir «De la reunión con el proveedor del día …» leyendo la liga (índice `ux_supplier_agreements_promo`).

**Lo que no resuelve:** el avance de sell-out de cada MKTN001 (`[MKT.33]`, de MKT) y que la liga se haga sola (nadie
adivina qué MKTN001 cumple qué acuerdo: lo decide una persona).

### 10.25 Visitas por WhatsApp: horario, ofrecer horarios y pedir visita (PQ.3.13 · DC57–DC60 · 2026-12-01)

**Lo medido antes de construir** (prod, sólo lectura, `system_identifier` verificado):

| Hecho | Cifra |
|---|---|
| Uso de Citas (30 días) | 4 días; 9 reuniones agendadas, todas citas con ejecutivo, todas de Gerencia de compras |
| Quién agenda Citas (y puede recibir visitas) | 15 personas activas en 7 puestos |
| Visitas coordinadas desde la Suite | **0**: ningún horario de visita, ninguna oferta (la métrica con que abre) |
| El ejecutivo del proveedor | nada guardado. `kepler_ods.kdxd.c7` tiene forma de teléfono (10 dígitos, con o sin guiones) en 146 de 1,044 claves del catálogo, una fila por sucursal; no se sabe si es del ejecutivo o del conmutador. `finance.supplier_collection_contacts` (13) es de COBRANZA, otra persona |
| El enlace de WhatsApp | ya existe en `libs`: `ligaWhatsApp` y `normalizarWhatsApp` del aviso de pago (`[PGP.193]`); se reusan (ADR-056) |
| `app_runtime` lee `kepler_ods.kdxd` en prod | sí |

**Decisiones:** DC57 (lo ofrecido se aparta; la oferta se vence sola), DC58 (un ejecutivo por proveedor), DC59 (1 h ·
1 h 30 · 2 h) y DC60 (los tres primeros huecos desde mañana).

**Cómo quedó:**

- **C0** — migración `20261201220849`, cuatro tablas de dato propio con `tenant_id`, auditoría y RLS forzado; a
  `app_runtime` se le revoca el DELETE (nada se borra):
  - `supplier_visit_hours`: el horario de quien recibe (día ISO y horas de México); guardar reemplaza y lo anterior se
    quita con fecha;
  - `supplier_executives`: uno por proveedor (índice único), WhatsApp normalizado (CHECK `^52[0-9]{10}$`);
  - `supplier_visit_offers`: quién la pidió (el proveedor, o Mega Dulces con motivo: CHECK), quién recibe, a quién se le
    mandó (como se mandó), el mensaje, el año si es plan de trabajo; espera → agendada (con su reunión de Citas) o
    cancelada (con nota);
  - `supplier_visit_offer_slots`: los tres horarios ofrecidos.
- **C1** — `supplier-visits.domain.ts`: el horario (ordenado; los rangos del mismo día no se enciman; al menos una hora);
  los huecos (horario menos lo ocupado, paso de 30 min, la duración del tipo, los tres primeros, lo recién propuesto
  también ocupa); por qué faltan (sin horario no se inventan); validar la oferta (motivo, WhatsApp de México, año del
  plan); la situación (vencida = todos sus horarios ya empezaron); elegir y cancelar. El mensaje (`mensajeVisita`) vive
  en el contrato: lo arma el servidor y lo puede mostrar la pantalla.
- **C2** — `compras/proveedores/visitas` con las llaves de Citas, sin llaves nuevas: `GET` lista, `GET/POST horario`,
  `GET huecos`, `GET ejecutivo/:codigo` (con los teléfonos de Kepler; `null` si no se pudo leer), `POST` ofrecer,
  `POST :id/elegir` y `POST :id/cancelar`. Los huecos se calculan en el servidor al ofrecer, con candado por quien recibe
  (dos ofertas a la vez no se llevan el mismo horario). Lo ocupado: sus reuniones abiertas de Citas (organiza o va) y lo
  que ofreció y espera (DC57). **Elegir agenda con el `agendar` de Citas** (sus mismas reglas y choques), no con un
  INSERT propio.
- **C3** — la tercera vista de Citas, «Visitas por WhatsApp» (`?vista=visitas`, `VisitasWhatsappComponent`):
  - la respuesta (cuántas esperan, cuántas se vencieron) y «Tu horario de visitas» en una línea, con su botón;
  - «Ofrecer horarios» y «Pedir visita»: el proveedor (con su ejecutivo guardado y los teléfonos de Kepler para copiar),
    el tipo, quién recibe, el motivo y los horarios que se le ofrecerán; lo que falta se dice antes de mandar. Al
    guardar, el mensaje listo con «Abrir WhatsApp» y «Copiar mensaje» (el enlace no se abre solo: los navegadores bloquean
    una ventana que no sale de un clic);
  - la lista: proveedor, quién la pidió, los tres horarios con «Eligió este» (lo que ya pasó se dice), a quién y cuándo
    se mandó, «Abrir WhatsApp» y «Cancelar» con nota; las cerradas hace poco, con la liga a la visita en Citas;
  - al marcar el elegido, la visita se abre en su detalle de Citas;
  - «Pedir visita por WhatsApp» desde la ficha de Revisión (revisión de negocio) y desde un acuerdo abierto (con lo
    acordado como motivo y la liga al acuerdo).

**Verificado:** dominio 19 ✔ y arranque 13 ✔ · API contra Postgres **45 ✓ · 0 ✗** (con el payload de la pantalla; las
negativas; el CHECK, el índice único y el DELETE negado escribiendo directo; RLS con otro tenant) · **11 de 11 mutantes**
del servidor en rojo (dominio, repositorio y migración, el del REVOKE con los privilegios por omisión de prod) · vista
**6 de 6** mutantes · `check:pantalla` 0 fallas en Citas, Acuerdos y Revisión · plantillas tipadas. La migración se aplica antes de soltar.

**Prueba visual (2026-12-02): 115 ✓ · 0 ✗**, sobre origin/main + este cambio (API contra el Postgres local, horarios esperados
calculados por un simulador propio, no por el dominio), en escritorio 1440, Fold 7 750 y celular 390 (táctiles) y oscuro:
el horario, ofrecer, pedir, desde un acuerdo y desde Revisión, «Eligió este», cancelar y Dirección en consulta. Encontró
cuatro cosas, arregladas con su prueba (las tres de la vista en rojo con el código anterior):

- «Ver la visita en Citas» era un **enlace a la misma página**: cambiaba la dirección y no abría nada (Citas lee la
  dirección sólo al entrar). Ahora es un botón que le pide a Citas abrir su detalle.
- Dirección, que sólo consulta, leía «No tienes horario de visitas…»: la línea del horario es sólo para quien recibe.
- En táctil, los campos de los diálogos medían 35–38 px: ahora 44; y el texto de los selectores, que al crecer se quedaba
  arriba (5 px de desvío), va centrado (1 px; el instrumento se probó con el desvío de antes).
- En «Cerradas hace poco», «Agendada el miércoles…» se leía como la fecha de la visita: dice «Se agendó el …».

**Lo que no resuelve:** la Suite no lee la respuesta del proveedor (no hay BSP, ADR-006): la persona marca la que
eligió. La invitación por correo es PQ.3.12 (en espera, DC42). El horario lo declara cada quien: nadie lo pone por otro.

### 10.26 La invitación de Citas por correo y «agregar a mi calendario» (PQ.3.12 · DC61–DC64 · 2026-12-02)

**Lo medido antes de construir** (prod, sólo lectura, `system_identifier` verificado):

| Hecho | Cifra |
|---|---|
| El correo de la Suite (`servicedesk.notification_log`) | **nunca ha salido**: 143 intentos, 143 fallas, también hoy (`534-5.7.9 Application-specific password required`). La contraseña de aplicación es credencial: la pone Sistemas (regla 7) |
| Quién tiene correo | 1 de las 18 personas que entran a Citas; 2 de 302 usuarios activos. Sólo `identity.users.email`: no hay otra fuente |
| Dónde se registra el correo hoy | la pantalla de avisos de Mesa de Servicio (`/service-desk/me/preferences`); las 18 personas de Citas tienen su llave (`SERVICIO_REPORTAR`) |
| Del proveedor | Citas guarda nombre y puesto, sin correo |
| Reuniones en Citas | 10 |

**Decisiones:** DC61 (las dos piezas: el calendario sirve hoy, el correo se enciende solo), DC62 (a quién le llega), DC63
(cada quien escribe su correo; nunca se adivina), DC64 (la invitación se actualiza sola).

**Cómo quedó:**

- **C0** — migración `20261202160634`:
  - `supplier_meeting_participants.email`: nula y sin valor por omisión (regla 14); un CHECK la permite sólo del lado
    del proveedor y con forma de correo;
  - `supplier_meeting_invitations`: cada intento (motivo, método, secuencia, a quién —con su correo, para poder
    cancelarle después—, a quién no le llegó, qué contestó el correo). Orden por identidad (`orden`), no por hora: en
    una transacción `now()` no cambia (lo encontró la prueba contra Postgres). RLS forzado; `app_runtime` sólo agrega
    (se revoca UPDATE y DELETE).
- **Plataforma** — `armarIcs` (`libs/platform-core/src/lib/calendar/ics.ts`, ADR-056): iCalendar RFC 5545/5546 con
  CRLF, renglones doblados a 75 bytes, texto escapado e instantes en UTC. El puerto de correo gana `calendario` y
  `remitente()` (aditivos); el adaptador SMTP la manda como `icalEvent` (Gmail y Outlook la muestran con «Sí / No / Quizás»).
- **C1** — `supplier-meetings.invitacion.ts`: a quién (la gente con correo, sin repetir, y quien organiza), la
  secuencia (sube con cada versión: agendar, cambiar, confirmar, cancelar; mandarla otra vez usa la vigente), a quién se
  le cancela (estaba en la última versión que pudo llegar y ya no va), el estado en el calendario (por confirmar =
  tentativa), el texto y el porqué en palabras (el error crudo del servidor se queda en la base).
- **C2** — después de agendar, cambiar, confirmar o cancelar, la invitación sale en OTRA transacción y nunca frena la
  reunión (espera al correo 15 s; si no contesta, «puede que haya salido»). Sin correo de quien organiza, el organizador
  es el buzón de la Suite. Rutas nuevas con las llaves de Citas: `GET :id/calendario` (ver o agendar; el `.ics` sin
  correos) y `POST :id/invitacion` (agendar; mandarla otra vez). El detalle trae `invitacion`.
- **C3** — en el detalle de la reunión, «Invitación por correo»: si llegó (a cuántas personas, cuándo, por qué cambio)
  o por qué no; a quién no le llega por no tener correo; «Agregar a mi calendario» y «Mandar la invitación»; si yo voy
  y no tengo correo, aquí mismo lo escribo. En «Agendar», el correo (opcional) de quien va por el proveedor; al
  guardar, el aviso dice qué pasó con la invitación. Ningún correo se publica en el detalle.

**Verificado:** dominio y `.ics` (vitest) · API contra Postgres **43 ✓ · 0 ✗** con un doble del correo (apagado,
Google sin contraseña, funcionando, sin contestar) · **17 de 17 mutantes** del servidor en rojo y **10 de 10** de la
vista · regresión de Citas, Acuerdos, Revisión, plan y visitas sin rojos. La migración va antes de soltar.

**Prueba visual (2026-12-02): 121 ✓ · 0 ✗** en escritorio, Fold 7 (750, táctil), celular (390, táctil) y oscuro, contra
la API y la vista de una copia limpia de `origin/main` + este cambio, con la base local. El correo fue a un servidor
**falso y local** que primero contesta como Google sin contraseña de aplicación (lo que pasa hoy en prod) y después
acepta, para leer cada `.ics` que habría salido. Recorrido por la pantalla: la reunión sin invitación, «Agregar a mi
calendario» (el archivo: CRLF, 75 bytes por renglón, la hora en UTC, sin un solo correo), mi correo mal y bien escrito,
mandarla (no salió → salió), cambiar la hora y el correo del proveedor, quitar a quien la tenía, confirmar, descargarla
otra vez y cancelar; Dirección (la agrega, no la manda); Compras sin correo en los perfiles (44 px, sin desbordes,
contraste ≥ 4.5:1, teclado de correo). Lo que encontró:
- **La secuencia no subía en una reunión de antes de PQ.3.12.** Su primera invitación es «mandarla otra vez» (secuencia
  0) y el cambio que le seguía salía con 0 otra vez: el calendario puede darlo por visto y quedarse con la hora vieja. Las
  10 reuniones de prod son de antes. Ahora una versión nueva supera a toda secuencia ya mandada.
- **Quien la recibió por «mandarla otra vez» y luego se quitó no recibía su cancelación** (la regla miraba sólo la última
  versión; también fallaba si esa versión no salió). Ahora la tiene quien estuvo en un envío que pudo llegar y no recibió
  después su cancelación. Las dos reglas, con prueba unitaria, contra Postgres y su mutante en rojo.
- **El título «Invitación por correo» no se parecía a los de las otras secciones** del detalle (el estilo del padre no
  entra al componente): ahora mide igual, comprobado con el estilo calculado y su negativa.
- **Después de «Mandar la invitación» lo mismo se decía dos veces** (el estado y un aviso). Queda el estado, que se
  anuncia al lector de pantalla.
- **En una reunión cancelada seguía «No le llega a … no tienen correo»**, que ya no le sirve a nadie: sólo se dice
  mientras está abierta.

**Lo que no resuelve:**
- ~~El correo sale cuando Sistemas ponga la contraseña de aplicación~~ → **desde el 2026-12-03 el correo de la Suite
  sale** (`OBS.0.2`, fuera de este anexo). Medido en prod el 2026-12-04, sólo lectura: el 3-dic falló 8 veces hasta las
  12:53 y desde las 16:55 salió 4 de 4, sin fallas después. **Al soltar, las invitaciones llegan de verdad** a quien
  tenga correo registrado (2 de 302 usuarios activos, medido por `OBS.0.2`) y al proveedor al que se le escriba el suyo.
  Si un día vuelve a fallar, cada invitación lo dice con su porqué.
- Las respuestas («Sí / No») llegan al correo de quien organiza; la Suite no las lee.
- ~~Una visita agendada desde «Visitas por WhatsApp» (PQ.3.13, ya en `main`) todavía no manda invitación~~ →
  **resuelto en PQ.3.12.1**, abajo.

**PQ.3.12.1 — la visita elegida en «Visitas por WhatsApp» también invita (2026-12-04, pedido de Francisco).**

- **El hueco:** «Eligió este» agenda con el `agendar` del repositorio de Citas, en la misma transacción que cierra la
  oferta (§10.25: así la visita sigue las reglas de Citas sin un INSERT propio). La invitación vive en el servicio de
  Citas, no en el repositorio: la visita quedaba en la agenda y a nadie le llegaba al calendario.
- **Cómo quedó (C2):** el servicio de Visitas, después de guardar la visita (otra transacción), pide la misma invitación
  que «Agendar» en Citas (motivo «agendada», `REQUEST`, secuencia 0) y nunca la frena. Le llega a quien recibe la visita y
  a quien marcó «Eligió este» (organiza), con su correo (DC62/DC63). **El ejecutivo sólo tiene WhatsApp:** la invitación
  dice que a él no le llega; si se le escribe su correo en la reunión de Citas, el cambio se la manda (DC64). El módulo de
  Citas exporta su servicio de invitación y el de Visitas lo importa: una sola instancia, sin copiar nada (ADR-056).
- **C3:** el aviso de «Eligió este» agrega lo que pasó con el correo, con la misma frase que al agendar en Citas («La
  invitación salió a 2 personas.» / «… no salió: …»). El detalle de la reunión, que Citas abre enseguida, ya dice a quién
  no le llega. Sin piezas nuevas en la pantalla.
- **Verificado:** arranque y unitarias (guarda y DESPUÉS invita; si no se agenda, no se invita; armado a mano, sin
  invitación) · API contra Postgres **53 ✓ · 0 ✗**, con el contenedor REAL de Nest: la invitación es `@Optional`, y si el
  módulo de Citas no la exportara Nest inyectaría nada sin avisar y el correo dejaría de salir en silencio — la prueba
  exige la misma instancia · correo funcionando, rechazado como Google y apagado (la visita queda agendada en los tres) ·
  vista 19/19 · **7 de 7 mutantes** en rojo (11 de 11 cruces con la prueba que cuida cada pieza). Sin migración nueva (usa la de PQ.3.12).
- **Prueba visual (2026-12-04): 74 ✓ · 0 ✗**, sobre una copia limpia del árbol de #685 + este cambio, con la base local
  y el correo a un servidor falso local. Gerencia ofrece y marca, Compras recibe (los dos con correo; el ejecutivo sólo
  WhatsApp). Escritorio: «salió a 2 personas», el detalle lo repite y dice que al ejecutivo no le llega, y el `.ics` que
  llegó trae el UID de esa reunión, la hora en UTC, quien organiza y a los dos invitados (no al ejecutivo). Fold 7 con
  Google rechazando: la visita queda agendada y el aviso dice por qué no salió. Celular: Compras marca la suya («salió a
  1 persona»: recibe y organiza). Oscuro: contraste del aviso 19:1. Dirección no marca nada. «Eligió este» mide 44 px
  en táctil, nada se desborda y el aviso se anuncia al lector de pantalla. No encontró defectos.
- **Lo que no resuelve:** la invitación llega sólo a quien tiene correo registrado (2 de 302 usuarios activos); a los
  demás, el detalle de la reunión les dice que no les llega. Pedirle el correo al ejecutivo al ofrecer los horarios sería
  otra decisión (DC58 guarda nombre y WhatsApp).

### 10.27 Los contactos del proveedor en su ficha (PQ.3.32 · DC65–DC68 · 2026-12-05)

Pedido de Francisco (2026-12-05): *«la ficha del proveedor: contacto, correo, WhatsApp, cobranza, contacto MKT,
gerente»*. Sale de lo que se midió al cerrar PQ.3.12: la invitación ya sale de prod, pero **no tiene a quién llegarle**.

**Lo medido antes de construir** (prod, sólo lectura, `system_identifier` verificado, 2026-12-05):

| Hecho | Cifra |
|---|---|
| Kepler, catálogo de acreedores (`kdxd`, forma `cxpcatpropag`) | rótulos de pantalla: `c11` «Correo», `c7`–`c9` «Tel 1–3», `c12` «Agente». De **439** claves de compra (`C…`), **7** traen correo y 89 algún teléfono (de quién, Kepler no lo dice); `c12` es un código numérico de 3 dígitos, no una persona del proveedor. El correo no difiere entre bases (0 claves). `c30`/`c31`/`c33` traen correos y no están en la forma: **no se usan** (regla 0) |
| Contacto de cobranza (`finance.supplier_collection_contacts`, `[PGP.193]`) | 14 proveedores: 13 con nombre, 4 con correo, 13 con WhatsApp. Lo escribe el aviso de pago |
| Ejecutivo (`commercial.supplier_executives`, `[PQ.3.13]`) | 1 proveedor, con WhatsApp |
| Gente del proveedor en reuniones (`supplier_meeting_participants`) | 11 renglones de 11 proveedores, **0 con correo**, 1 con puesto |
| Acuerdos con el contacto del proveedor | 8 acuerdos, 0 con contacto |

Tres lugares guardan pedazos del mismo contacto, cada uno por su lado, y ninguno se ve en la ficha. La invitación
de una reunión no llega a nadie del proveedor.

**Decisiones de Francisco (2026-12-05):** DC65 (cuatro papeles), DC66 (uno por papel), DC67 (quién escribe) y DC68
(Citas propone desde la ficha y lo nuevo se recuerda).

**Decisiones técnicas (las toma la sesión y las anuncia):**

- **Un solo directorio, el que ya existe** (ADR-056): `finance.supplier_collection_contacts` gana la columna `role`
  (`ejecutivo` · `cobranza` · `mercadotecnia` · `gerente`; lo que ya hay es `cobranza`) y su llave única pasa de
  (proveedor) a (proveedor, papel). No se abre una cuarta tabla de contactos ni se copia ninguna (regla 2). El nombre
  de la tabla se queda (renombrarla rompe al código que corre mientras se despliega); su `COMMENT` dice lo que es.
- **El ejecutivo se muda al directorio**: la fila de `commercial.supplier_executives` pasa como papel `ejecutivo` y
  Visitas lee y escribe el directorio. La tabla vieja **no se borra** (regla 5): queda sin lector ni escritor, con su
  `COMMENT` de retirada. **Deuda con nombre:** quitarla cuando Edgar lo autorice.
- **⚠️ Mientras se despliega:** con la migración aplicada y el código viejo corriendo, «Avisar» de un pago con un
  contacto escrito falla (el código viejo pide la llave vieja) y se reintenta en cuanto despliega. Por eso la
  migración se aplica **justo antes de soltar**.
- **Sin llave nueva**: leer con las de Citas (como la ficha); escribir con «Agendar Citas». Finanzas sigue
  corrigiendo la cobranza donde ya lo hace, en el aviso de pago (DC67).
- **Lo de Kepler se muestra, no se copia**: el correo (`c11`) y los teléfonos (`c7`–`c9`) se leen del ODS en vivo,
  como referencia y diciendo que Kepler no sabe de quién son.

**Antes de la pantalla (las cinco preguntas, `diseno` §0b):**

1. **Qué ve y en qué orden:** en la ficha, después de los botones de agendar (que van a usar estos contactos), una
   sección «Contactos» con los cuatro papeles siempre en el mismo orden (ejecutivo, cobranza, Mercadotecnia,
   gerente): nombre, correo y WhatsApp, y quién lo corrigió y cuándo. El papel sin contacto se dice («Sin contacto»),
   no se esconde.
2. **Qué no ve:** el historial de cambios (sólo el último), los correos de Kepler que la forma no rotula.
3. **Accesibilidad:** a cero clics desde la ficha; «Escribir a…» por WhatsApp o correo sale de la fila; corregir es un
   botón por papel que abre un diálogo de tres campos con lo que ya hay.
4. **Ligas:** el directorio es lo que leen Visitas (el ejecutivo), el aviso de pago (la cobranza) y Citas (la gente
   del proveedor que propone y su correo para la invitación).
5. **¿Le toca a esta pantalla?** Sí: la ficha es el lugar del proveedor. Citas y Visitas no editan el directorio a la
   vista: lo recuerdan al guardar (DC58, DC68).

**Items:**

- **PQ.3.32** — el directorio por papel (C0–C2) y la sección «Contactos» de la ficha de Revisión (C3), con lo de
  Kepler como referencia.
- **PQ.3.32.1** — Visitas (el ejecutivo) y el aviso de pago (la cobranza) leen y escriben el directorio.
- **PQ.3.32.2** — Citas propone a la gente del proveedor desde la ficha, cada renglón del proveedor puede llevar su
  papel y, al guardar, lo escrito con papel se recuerda en la ficha (DC68).


**Cómo quedó (2026-12-05):**

- **C0** — migración `20261205092958`: `finance.supplier_collection_contacts` gana `role` (lo que había es
  `cobranza`; nula nunca), la llave (proveedor, papel) en lugar de (proveedor), y CHECK de papel, WhatsApp (52 + 10),
  correo (la misma forma que PQ.3.12) y nombre. El ejecutivo de PQ.3.13 se muda como papel `ejecutivo` (una vez, sin
  pisar a uno que ya esté) y `commercial.supplier_executives` queda retirada con su COMMENT. En Citas,
  `supplier_meeting_participants.contact_role` (nula; sólo del proveedor). `row_security = off`: un rol que no salta la
  RLS truena en vez de mudar cero filas. Su `down`, con papeles que no son cobranza, conserva todo (regla 5).
- **C1** — `libs/contracts/src/http/supplier-contacts.contract.ts`: los cuatro papeles con su rótulo y su uso, la forma
  de la ficha y la validación (la MISMA en la pantalla y en la API, con `normalizarCorreo`/`normalizarWhatsApp` del
  aviso de pago). `libs/commercial/src/lib/supplier-contacts/`: el dominio (`fusionarContacto`: otra persona
  reemplaza, la misma completa, un campo vacío no borra) y el repositorio, el único INSERT/UPDATE del directorio desde
  `commercial` (sólo reescribe si algo cambió).
- **C2** — `GET /compras/proveedores/contactos/:codigo` (ver o agendar Citas) y `PUT …/:codigo/:papel` (agendar Citas;
  los tres vacíos lo quitan, la fila se queda). Sin llave nueva. Visitas lee y recuerda al ejecutivo en el directorio;
  el aviso de pago escribe y lee SÓLO la cobranza; Citas guarda el papel y recuerda lo escrito con papel (al editar,
  sólo lo agregado: una ficha corregida después no se reescribe). «Eligió este» lleva al ejecutivo con su papel y,
  si en la ficha es la misma persona, con su correo: la invitación le llega.
- **C3** — `app-contactos-proveedor` en la ficha de Revisión, bajo los botones que lo usan: la línea de cuántos papeles
  y cuántos con correo, los cuatro en orden, correo y WhatsApp que se abren, quién y cuándo, «Corregir»/«Agregar» sólo
  con la llave de agendar, lo de Kepler al final. En Citas: cada quien del proveedor en dos renglones (nombre y puesto; correo y su papel); al elegir el
  proveedor de una reunión nueva, su ejecutivo de la ficha propuesto con su correo; los demás de la ficha a un clic;
  el detalle dice el papel.

**Verificado:** API contra Postgres real (`test-newdb-pq3-32-contactos-api.js`) **39 ✓ · 0 ✗** con el contenedor real de Nest: la migración dos veces y su `down`, la ficha (los cuatro papeles, Kepler en vivo), corregir y quitar con quién y cuándo, recordar (la misma persona completa, otra reemplaza), Citas recuerda lo escrito con papel y no reescribe una ficha corregida después, 7 negativas de API y 7 de base, RLS con otro tenant · Visitas **57 ✓ · 0 ✗** (el ejecutivo en el directorio; con su correo en la ficha, la invitación de «Eligió este» le llega a él) · aviso de pago **22 ✓ · 0 ✗** (escribe y lee SÓLO la cobranza; el ejecutivo del mismo proveedor, intacto) · Citas 44/0 y 51/0, invitación 43/0, Acuerdos 47/0 y 33/0 · **15 de 15 mutantes** en rojo (21 cruces; dos sobrevivieron primero por huecos de la prueba —`now()` no cambia en una transacción; la llave vieja ya no existía en la base local— y se cerraron) · unitarias: `commercial` 174/174, `contracts` 10/10, vista 103/103 · `tsc` de `contracts`, `commercial`, `finance` y la API sin errores en lo tocado · plantillas (`check:templates-types --files=`) sin errores, con su negativa en rojo (TS2339) · `check:pantalla compras`: 0 nuevas; Citas y Revisión cumplen las 10 reglas; la sección nueva no es página (Q.1 la cubre su línea de respuesta, §9 la edad va por contacto) · lint en líneas nuevas: sólo el ciclo `api → commercial → database` de `app.module.ts`, que es del grafo local (el mismo renglón pasó en verde en el CI de #680) · **prueba visual 135 ✓ · 0 ✗** (escritorio 1440, Fold 7 abierto 750 y celular 390 táctiles, escritorio oscuro; contra la API local de Docker servida desde una copia limpia del commit; el correo a un servidor falso local): la ficha agrega, corrige y quita con quién y cuándo, detiene un correo mal escrito con el mismo porqué que la API sin mandar nada, y dirección la ve sin poder corregirla; desde «Agendar la revisión», Citas propone al ejecutivo con su correo, agrega a la gerente a un clic, detiene el papel repetido, recuerda a la persona nueva de Mercadotecnia y la invitación le llega a 3 del proveedor; cambiar de proveedor reemplaza la propuesta que nadie tocó y respeta la que sí; «Eligió este» le llega al ejecutivo. Encontró 3 defectos de acomodo que ninguna compuerta mide —la sección sin aire (dentro de `app-load-state` el gap no llega), el «·» colgado al dedo, y en Citas el cuarto campo cortaba nombre, correo y papel— y uno que trajo su propio arreglo (el ✕ a 28 px al dedo); cada medición nueva se vio en rojo antes del arreglo.

**No medido:** la visual en los equipos de verdad (se emularon los tres perfiles en Chrome); cómo pintan Gmail y Outlook la invitación que ahora le llega al proveedor; las pruebas de Revisión y MKTN001 contra Postgres en la base local (les falta su vista de la propuesta y la periodicidad: NO MEDIDO; no tocan contactos).

**Lo que no resuelve:** a la gente de Mega Dulces sin correo no le llega la invitación (DC63: lo escribe cada quien);
el contacto del proveedor en los acuerdos sigue siendo un nombre suelto (8 acuerdos, 0 con contacto); la ficha no trae
contactos que nadie ha escrito: hay que capturarlos (Kepler sólo trae correo de 7 proveedores de compra).

### 10.28 Varios ejecutivos por proveedor (PQ.3.33 · DC69–DC72 · 2026-12-13)

**El pedido (Francisco, 2026-12-13):** hay proveedores con más de un ejecutivo, y ya pasó: uno atiende con dos, uno
para La Piedad y Zamora y otro para Morelia. La ficha de §10.27 guarda uno por papel (DC66): el segundo reemplaza al
primero.

**Medido en prod, sólo lectura (2026-12-13):**
- **Kepler no lo sabe.** La ficha del acreedor existe por sucursal (`kdxd.sucursal`), pero ese proveedor tiene el mismo
  agente (`c12`) en las 9 sucursales, sin correo ni teléfono, y de 441 proveedores de compra **0** cambian de correo o de
  agente según la sucursal. Quién atiende cada plaza lo sabe Compras: hay que capturarlo.
- **La ficha ya se usa:** 23 contactos (17 de cobranza, 3 ejecutivos, 2 gerentes, 1 de Mercadotecnia), 8 de ellos
  capturados desde que salió §10.27. La migración `20261205092958` está en el ledger de prod.
- En Citas, 1 de 11 proveedores con reuniones ya llevó a dos personas distintas; en Visitas, 1 proveedor y una persona.
- **La plaza ya existe como dato editable:** la zona de compra de cada almacén (`commercial.warehouses.purchase_zone`,
  `[RA-PRO.48]`). **Medida en prod el 2026-12-14**, sólo lectura: cuatro plazas que cubren las 9 sucursales —
  Corporativo (00), La Piedad (01–04), Zamora (05–06) y Morelia (07–08)—, una base de compra por plaza (00, 01, 06, 08),
  y ninguna sucursal con proveedores en Kepler queda sin plaza. Los 13 almacenes sin zona son camiones de reparto.
  Un almacén dado de baja sigue con `active = true` y zona Morelia: la ficha lee `deleted_at IS NULL`, no sólo `active`.
- **El caso del pedido ya está en la ficha:** el proveedor tiene sus cuatro papeles capturados desde el 8-dic, con un
  ejecutivo. Con el código de hoy, capturar al segundo **reemplaza** al primero (DC66): hasta R1, el segundo no se captura.
- **El CEDIS es su propia plaza** y el pedido no lo nombra (un ejecutivo para La Piedad y Zamora, otro para Morelia):
  al capturar, Compras dice quién lo atiende; si nadie, la ficha lo marca «sin ejecutivo» (DC70).

**Decisiones — propuesta de Francisco (2026-12-13); Edgar las validó el 2026-12-14, las cuatro, y dio el «sí» a R1
(por Francisco, en la tarjeta de decisión). DC72 entra en R2 (ver «R1, en código»):**

| | Propuesta |
|---|---|
| **DC69** | Sólo el **ejecutivo de ventas** puede ser más de uno. Cobranza, Mercadotecnia y gerente siguen uno por proveedor (DC66 sigue para ellos): el aviso de pago manda a una sola cobranza. |
| **DC70** | Cada ejecutivo dice **qué sucursales atiende**, con atajo por plaza (la zona de compra). **Una sucursal, un ejecutivo** por proveedor, para que la Suite sepa a quién proponer. La ficha dice qué sucursales quedan sin ejecutivo. |
| **DC71** | **Citas:** con un ejecutivo lo propone como hoy (DC68); con varios no adivina, porque la reunión no dice sucursal: los ofrece a un clic, cada uno con su plaza. **Visitas** propone al de la sucursal de quien recibe la visita; si no se sabe, los ofrece. «Eligió este» busca el correo entre todos los ejecutivos de la ficha. |
| **DC72** | Lo que Citas o Visitas recuerdan con papel de ejecutivo: si el nombre coincide con uno de la ficha, completa su correo y su WhatsApp; si es otra persona, **se agrega «sin plaza»** y la ficha lo marca para asignarle sucursales. Ya no reemplaza: con varios no se sabe a cuál. |

**La ficha (método §A.4):**
- **Acto:** que la ficha del proveedor guarde a cada ejecutivo con las sucursales que atiende.
- **Quién:** Compras y gerencia de Compras, que agendan Citas y Visitas, en su computadora. Finanzas no cambia (DC69).
- **Cuándo:** al capturar o corregir la ficha y al agendar; no es un evento con gente a la vez.
- **Tamaño: mediano.** Cambia la regla «uno por papel» que Citas y Visitas ya leen, y escribe. No es módulo nuevo ni
  escribe en Kepler. No se escribe código sin el «sí» de Edgar.
- **Heredado:** la llave (proveedor, papel) con la que el aviso de pago escribe la cobranza; Citas propone «al»
  ejecutivo; Visitas precarga y recuerda «al» ejecutivo; «Eligió este» busca «su» correo; `fusionarContacto` reemplaza
  a otra persona.
- **Técnicas, que se anuncian:** dos migraciones. La primera agrega lo nuevo sin quitar la llave vieja; la segunda la
  quita cuando el código nuevo ya corre en prod. Desde el 2026-12-08 una migración empujada se aplica sola, ya no se
  elige el momento, y en §10.27 la llave nueva rompía «Avisar» en esa ventana. La cobertura se guarda por sucursal; la
  plaza es el atajo para capturarla y sale de la zona de compra, no del código.
- **No lo resuelve:** Kepler no dice quién atiende cada plaza; la reunión de Citas sigue sin sucursal.
- **Rebanadas:** **R1 (PQ.3.33)**, la ficha acepta varios ejecutivos con sus sucursales; la usa primero alguien de
  Compras con el proveedor de los dos ejecutivos. **R2 (PQ.3.33.1)**, Citas y Visitas los usan (DC71, DC72), después
  de que R1 se use.
- **Pruebas:** la regla «una sucursal, un ejecutivo» con un caso que la cumple y otro que la rompe; la API contra base
  real con el rol de la app (dos ejecutivos, traslape rechazado, el aviso de pago intacto, la primera migración con el
  código viejo corriendo); la simulación del proceso (dos personas corrigen la misma ficha, un ejecutivo sin plaza,
  Citas con 0, 1 y 2 ejecutivos, una sucursal que nadie cubre); la prueba visual en los tres perfiles; y el ensayo, en
  el que alguien de Compras captura a los dos ejecutivos.

**R1, en código (2026-12-14):**
- **C0.** Migración `20261214125210`: la llave parcial (uno por papel salvo el ejecutivo) **junto a** la vieja, que no
  se quita; `finance.supplier_contact_branches` con su llave compuesta al contacto, RLS forzada y sin `DELETE` para la
  app. Quitar una sucursal la suelta con quién y cuándo: nada se borra. La segunda migración (quitar la llave vieja)
  queda fuera del repo hasta que el código de R1 corra en prod.
- **C1–C2.** Agregar y corregir un ejecutivo por su id con sus sucursales (`POST …/ejecutivos`,
  `PUT …/ejecutivos/:id`, la llave de agendar). Una sucursal, un ejecutivo: el 409 nombra a quién la tiene. El doble
  envío no duplica; quitarlo suelta sus sucursales; agregar otro reusa la fila del quitado. Mientras la llave vieja
  siga, agregar un segundo da 409 con qué hacer. El aviso de pago escribe la cobranza con el predicado de la llave
  parcial: el mismo SQL corre antes y después de la segunda migración.
- **DC72 pasa a R2.** Con DC72 (otra persona entra «sin plaza»), la prueba de Visitas que ya existía (DC58: el ejecutivo
  se corrige en su lugar) falla. R1 deja la regla de antes mientras haya uno —la misma persona completa; con uno, otra
  persona lo reemplaza— y con varios no adivina: no cambia nada.
- **C3.** La ficha dice a quién atiende cada ejecutivo en palabras («Atiende La Piedad y Zamora»; una plaza de una sola
  sucursal, por su sucursal: «CEDIS») y qué sucursales quedan sin ejecutivo. El diálogo marca por plaza o por sucursal;
  la que atiende otro ejecutivo sale apagada y con su nombre (si atiende la plaza entera, se dice una vez, en la plaza);
  sin ninguna marcada, una línea dice qué significa (el único
  atiende todas). **Las casillas y «Agregar otro ejecutivo» aparecen cuando la base admite varios**; antes, la ficha se
  ve y se corrige como en §10.27 (lo encontró la auditoría: unas casillas vacías decían «ninguna» donde la ficha dice
  «todas», sin poder capturar al otro). Uno solo y sin sucursales se ve como antes.
- **Auditoría de la sección entera** (agente nuevo, leyendo el código): se corrigieron lo de PQ.3.33 —las casillas
  antes de tiempo, «Sin plaza asignada» → «Sin sucursales asignadas», botones neutros, el lector de pantalla distingue a
  qué ejecutivo corrige cada botón, el alta se titula «Nuevo ejecutivo»—. Quedan, de §10.27 y ya en prod: quitar
  vaciando los tres campos sin confirmar ni deshacer, Esc pierde lo escrito sin preguntar, «papeles» en la línea de
  arriba, la línea de Kepler que explica, «Guardar» sin objeto. Son un item aparte, no de R1.
- **Probado** en una base efímera propia (Postgres 18 con todas las migraciones), nunca en prod. Con la llave vieja,
  siete baterías de base: **290 ✓ · 0 ✗**. Sin ella (como queda tras la segunda migración), verdes salvo un renglón de
  la prueba de Visitas que afirma que la base rechaza dos ejecutivos: es justo lo que DC69 cambia, y se cambia en el PR
  de la segunda migración, con permiso. Concurrencia, dos transacciones a la vez en los dos estados de la llave:
  **12 ✓ · 0 ✗** (la segunda espera y ve lo que dejó la primera). Unitarias: dominio 94, contrato 17, vista 93 (con Revisión y Citas).
- **Prueba visual (2026-12-14): 255 ✓ · 0 ✗**, sin servidor de API: la vista (build de una copia limpia del commit)
  servida desde disco, y los contactos contestados por el servicio real contra la base efímera, con el rol de la app.
  Escritorio, Fold 7, celular y oscuro; en cada uno, con la llave vieja (la ficha se ve y se guarda como antes, por el
  camino de siempre) y sin ella (dos ejecutivos con «Atiende …» y «Sin ejecutivo: CEDIS»; agregar a otro con CEDIS;
  quitarle a uno una sucursal deja su plaza a medias; dos personas a la vez: el 409 dice quién la tiene y lo capturado
  se conserva; un ejecutivo solo atiende todas). Midió desborde, 44 px al dedo, que el diálogo quepa con «Guardar» a la
  vista y el contraste (con sus controles), y que ninguna sucursal salga por su número. Encontró dos cosas, arregladas:
  la casilla recibía el toque en 20 px (ahora su renglón entero) y «la atiende Ana López» se repetía en las seis
  sucursales de sus dos plazas. La corrida negativa (defectos inyectados) dio 11 ✗, en lo inyectado.
- **Falta:** el CI (el PR), el ensayo con Compras y la segunda migración.
