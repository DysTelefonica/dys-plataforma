# no-conformidades-web

Gestión de no conformidades. La web cuelga de `/nc/`; la puerta quita el prefijo, así que el servidor solo conoce `/api/...` y `/`.

## Cómo se entra

Solo con el pase de la Lanzadera (aplicación `nc`): no hay inicio de sesión ni sesiones propias. Sin `LANZADERA_JWKS` la aplicación solo arranca con `NODE_ENV` igual a `development` o `test`, con una persona simulada.

Con `DATABASE_URL`, quien usa «Ver como» en la Lanzadera entra en solo lectura con los permisos de la persona vista: un aviso lo dice en pantalla, toda escritura se rechaza (403) y cada petición a la API queda en `noconformidades.auditoria` con los identificadores de las dos personas, nunca sus nombres, y el de correlación, que lleva a su resultado en el registro. A esa tabla la aplicación solo añade filas. Si no se puede anotar, la petición no se atiende (500). Con «Actuar como» es igual, salvo que puede escribir lo que pueda esa persona, confirmando cada escritura (`X-Confirmar-Actuar: 1`; si no, 428). Sin `DATABASE_URL` no se entra en ninguno de los dos modos (403).

Solo escriben Calidad y los administradores: a los demás, cualquier escritura en la API les responde 403.

| Variable                    | Valor                                                                                                                                                                               |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `LANZADERA_JWKS`            | JSON con las claves públicas de la Lanzadera. Obligatoria fuera de `development` y `test`.                                                                                          |
| `DATABASE_URL`              | Cadena de conexión de PostgreSQL. Opcional: sin ella no hay búsqueda, alta, edición, «Ver como» ni «Actuar como».                                                                   |
| `ANEXOS_FS_RAIZ`            | Carpeta de los documentos: la «Anexos» del Access. El servidor necesita leer, escribir y borrar en ella. Opcional: sin ella los documentos no se descargan ni se cambian.           |
| `ANEXOS_MAX_MB`             | Tamaño máximo de un fichero, en MB, de 1 a 50. Por defecto, 50. Se lee entero en memoria, y el proxy de delante tiene que admitirlo.                                                |
| `ANEXOS_AUDITORIAS_FS_RAIZ` | La de los de auditoría: la «Anexos Auditorias» del Access. Igual: también se escribe y se borra en ella.                                                                            |
| `PLANTILLAS_FS_RAIZ`        | Carpeta con las plantillas de los informes Word: la `recursos\Plantillas` del Access. Solo se lee. Opcional: sin ella no hay informes. No van en el repositorio.                    |
| `CORREO_COPIA_OCULTA`       | Copia oculta de cada correo, como la que el Access lleva en el código. Opcional.                                                                                                    |
| `CORREO_ERRORES`            | A quién se avisa de los errores inesperados, con las direcciones separadas por punto y coma. Opcional: sin ella, solo quedan en el registro.                                        |
| `CORREO_DESTINATARIOS`      | Solo con `reales` los correos van a sus destinatarios. Si falta o dice otra cosa, van solo a quien los manda, sin copia ni copia oculta y con un aviso, y los errores no se avisan. |
| `ENTORNO_PRUEBAS`           | Con `1`, todas las páginas avisan de que los datos no son reales. Solo admite `0` o `1`; vacía o sin ella, `0`. No cambia a quién van los correos: eso es `CORREO_DESTINATARIOS`.   |
| `NODE_ENV`                  | Sin valor se trata como `production`.                                                                                                                                               |
| `PORT`                      | Por defecto, 8000.                                                                                                                                                                  |
| `APP_COMMIT`                | Versión que devuelve `GET /api/healthz`.                                                                                                                                            |

Los permisos del rol de `DATABASE_URL` en la base común son los de `config/permisos-rol.sql`, y ninguno más.

## Buscar no conformidades de proyecto

Son de lectura; sin `DATABASE_URL` responden 503. Los contratos, que comparten el servidor y la web, están en `src/shared/nc-proyecto.ts` y `src/shared/ficha-proyecto.ts`.

- `GET /api/nc-proyecto`: la lista, con filtros que se cumplen todos a la vez, orden y páginas. Un parámetro no válido responde 400 y dice cuál es. Con filtro de estado, `enOtrosEstados` dice cuántas más cumplen los demás filtros.
- `GET /api/nc-proyecto/opciones`: los valores de los filtros y, en `inicial`, aquellos con los que empieza la persona: «Abiertas» y, si es técnico, las suyas como jefe de proyecto. Se pueden quitar.
- `GET /api/nc-proyecto/exportar.xlsx`: un Excel con todas las que cumplen los filtros, en el orden de la lista y sin páginas. Con más de 10.000 responde 400 y pide acotar la búsqueda.
- `GET /api/nc-proyecto/:id/informe.docx` y `GET /api/nc-proyecto/informe.docx`: el informe Word del Access, de una o de todas las que cumplen los filtros, cada una en su página. Las hay iguales en `/api/nc-auditoria`, y de listas en `/api/seguimiento/proyecto/tareas` y `/api/seguimiento/proyecto/revision`. Con más de 1.000, 400; sin las plantillas, 503.
- `GET /api/nc-proyecto/:id`: la ficha entera. El motivo de borrado no se envía a un técnico. De una vinculada, las acciones con sus tareas, las fechas de cierre, el control de eficacia, lo que falta por completar y otros datos son los que tiene ahora la original (la lista, en `src/shared/ficha-proyecto.ts`). `estado` es el suyo y `original.estado`, el de la original, que es el que se ve si la vinculada no está borrada. Si la original está borrada, `original.borrada` es `true` y `original.estado`, el que tendría si no lo estuviera: también es el que se ve en la búsqueda. En la búsqueda, su estado y su cierre también son los de la original, pero se filtra, se ordena y se exporta a Excel por los propios. Leer no guarda nada. El correo y el informe Word no cambian: llevan sus propias acciones.
- `GET /api/nc-proyecto/:id/riesgos`: los riesgos del expediente, solo para Calidad y administradores: los que no están retirados de su última edición, la mayor de todos sus proyectos (`candidato`), y los demás que la no conformidad tiene asociados. `falta` dice si no hay expediente o si no tiene proyectos con ediciones. En la ficha, `general.riesgos` son solo los asociados con código, con `retirado` y `otraEdicion` si toca; a un técnico le llegan sin esos avisos.
- `GET /api/nc-proyecto/documentos/:id`: descarga el fichero de un documento, por el identificador del documento. Si el fichero no está en la carpeta, responde 404 y lo dice.
- `GET /api/nc-proyecto/:id/historial`, `GET /api/nc-proyecto/acciones/:id/historial` y `GET /api/nc-proyecto/tareas/:id/historial`: el histórico de cambios. El de una NC solo lo ven Calidad y los administradores.

El alta, solo para Calidad y administradores (contratos en `src/shared/alta-proyecto.ts`). Su pantalla está en `/nc/nueva`:

- `GET /api/nc-proyecto/alta/opciones`: los tipos, los responsables de Calidad y los jefes de proyecto entre los que se elige. De cada persona, `valor` es lo que se guarda.
- `GET /api/expedientes`: la búsqueda de expedientes, por identificador, nemotécnico o título (`q`) y por responsable de Calidad (`calidad`), en páginas. También la usan los filtros de la búsqueda y de Seguimiento, así que esta la tiene cualquiera con acceso; a un técnico le llegan sin personas ni jurídicas.
- `POST /api/nc-proyecto`: crea la no conformidad y responde 201 con su `id` y su `codigo`. Si falta algo o no es válido, responde 400 con todo a la vez: `campos` lleva un mensaje por cada campo. Si quien la crea no tiene usuario de red, responde 409 y no guarda nada.

El alta de una vinculada a otra, solo para Calidad y administradores (contrato en `src/shared/vinculada-proyecto.ts`). Su pantalla está en `/nc/proyecto/<id>/vinculada`:

- `GET /api/nc-proyecto/:id/vinculada`: lo que necesita su formulario de la original `:id`. `original.borrada` dice si está borrada; `valores` son los cuatro campos que se eligen, tal como empiezan; `expediente`, el de la original, y `copiado`, lo que se va a copiar de ella.
- `POST /api/nc-proyecto/:id/vinculada`, con `idExpediente`, `descripcion`, `fechaApertura` y `detectadoPor`: la crea y responde 201 con su `id` y su `codigo`. El responsable de Calidad y el jefe de proyecto son los del expediente. Copia de la original, que no cambia, el resto de los datos, el estado, la nota y las acciones con sus tareas; no los documentos, los riesgos ni las replanificaciones. Lo copiado se guarda, pero la ficha enseña lo de la original. La descripción se guarda tal como se escribe. Lo que falta o no vale, 400, como en el alta; la apertura tampoco puede ser anterior a la de la original. Si la original está borrada hay que confirmarlo: sin `borrada` en la cabecera `X-Confirmar-Cambio`, 409 con `codigo: "sin-confirmar"` y no se guarda nada (contrato en `src/shared/confirmar.ts`). La nueva nace sin borrar, sin el motivo del borrado y con el estado que le toca por lo copiado.

La edición de los datos generales, solo para Calidad y administradores (contratos en `src/shared/edicion-proyecto.ts`). Su pantalla está en `/nc/proyecto/<id>/editar`, dentro de la ficha:

- `GET /api/nc-proyecto/:id/edicion`: los campos del alta como están guardados (`valores`), el expediente y, en `vinculadaA`, la original si es una vinculada. En ese caso, la causa, el tipo, la entidad responsable, el vehículo y el control de eficacia, con el motivo de que no lo requiera, son los que tiene ahora la original.
- `PUT /api/nc-proyecto/:id`, con `base` (los `valores` tal como se abrieron) y `valores` (los que se quieren guardar): responde 200 con el `codigo`, `estadoAntes` y `estado`. Lo que falta o no vale, 400, como en el alta; un valor antiguo que ya no se ofrece vale si no se cambia. Si está borrada o no hay cambios, 409. Si otra persona ha cambiado alguno de esos campos desde que se abrió, no se guarda nada: 409 con `codigo: "cambiada"`, quién y cuándo según el histórico, y los `valores` de ahora. De una vinculada solo se guardan sus propios campos; los demás no se tienen en cuenta.

El control de eficacia, solo para Calidad y administradores (contrato en `src/shared/control-eficacia.ts`):

- `PUT /api/nc-proyecto/:id/control-eficacia`, con `base` (la `eficacia` de la ficha tal como se abrió) y `valores` (lo que se quiere guardar). Los dos llevan siempre los cinco campos, y lo que no tiene valor va como `""`: `fechaPrevista` y `control`, que son el plan, y `fecha`, `resultado` y `conforme`, que son el resultado. Con los tres últimos vacíos se quita el resultado y se conserva el plan. Con los dos del plan vacíos, si había alguno, tampoco se borra: se conserva como estaba y se quita el resultado; si no lo había, 409, porque no hay nada que guardar. Si además llega otro resultado, 400: falta el plan. Responde como la edición: 200 con el `codigo`, `estadoAntes` y `estado`; 400 con todo lo que falta o no vale en `campos`, y 409 con `codigo: "cambiada"` si otra persona ha cambiado alguno de los cinco. El plan se puede guardar a medias mientras no haya resultado; con algo del resultado, hacen falta los cinco. «Sí» en `conforme` pide que haya acciones y que todas tengan sus tareas terminadas, salvo que solo cambie el plan. Si está borrada, es una vinculada o no tiene marcado que requiere control de eficacia, 409 con el motivo.

La nota y la marca de borrada, solo para Calidad y administradores (contratos en `src/shared/notas-borrado-proyecto.ts`). Las cuatro escrituras responden 200 como la edición:

- `PUT /api/nc-proyecto/:id/nota`, con `base` (la nota que se miraba) y `nota`, la guarda; `DELETE` en la misma ruta, con `base` en el cuerpo, la quita, y su texto queda en el histórico. Si la nota ya no es `base`, no se guarda nada: 409 con `codigo: "cambiada"`, quién, cuándo y la `nota` de ahora. También responden 409 si está borrada o vinculada (su nota es la de la original), si no hay cambios o si no hay nota que quitar.
- `POST /api/nc-proyecto/:id/borrado`, con `motivo`, la marca como borrada en cualquier estado; `DELETE` en la misma ruta, sin cuerpo, la habilita. El estado se recalcula. Si ya está borrada, o si no lo está, 409.
- `GET /api/nc-proyecto/:id/vinculadas`: las vinculadas a ella que no están borradas, por código. Borrar la original no las cambia.

Las acciones correctivas, solo para Calidad y administradores (contratos en `src/shared/acciones-proyecto.ts`):

- `POST /api/nc-proyecto/:id/acciones`, con `accion`, `responsable` y `notas`: la crea con el número siguiente y responde 201 con su `id`, su `numero` y, de la no conformidad, el `codigo`, `estadoAntes` y `estado`. Solo `accion` es obligatoria. `responsable` es el `valor` de uno de los jefes de proyecto de `GET /api/nc-proyecto/alta/opciones`, o vacío. Lo que falta o no vale, o si ya hay otra acción igual en la no conformidad, 400 con todo en `campos`. Si a la no conformidad le faltan datos generales, 409.
- `GET /api/nc-proyecto/:id/acciones/:accion/edicion`: su `numero`, los tres campos como están guardados, los identificadores de sus `tareas`, cuántos `documentos` y `replanificaciones` tienen entre todas y la `huella` que hace falta para borrarla.
- `PUT /api/nc-proyecto/:id/acciones/:accion`, con `base` (los tres campos como están guardados, `responsable` también con su `valor`) y `valores`: responde 200 con el `codigo`, `estadoAntes` y `estado` de la no conformidad. Un responsable antiguo que ya no se ofrece vale si no se cambia. Si no hay cambios, 409; si otra persona ha cambiado alguno de los tres, 409 con `codigo: "cambiada"`, como en la edición.

Las tareas de una acción, también solo para Calidad y administradores (contratos en `src/shared/tareas-proyecto.ts`):

- `POST /api/nc-proyecto/:id/acciones/:accion/tareas`, con `tarea`, `inicio`, `finPrevisto`, `finReal`, `responsable` y `notas`: la crea con el número siguiente de su acción y responde 201 como el alta de una acción. Solo `tarea` es obligatoria, y no puede repetirse en la acción. Las fechas van como AAAA-MM-DD o `""`. Sin `responsable`, toma el de la acción. El inicio y el fin previsto van juntos; el inicio y el fin real no pueden ser posteriores a hoy, ni el fin real anterior al inicio. Para terminarla hace falta un documento suyo (`evidencia` en `campos`), así que solo se crea ya terminada si se manda a la vez. Si a la no conformidad le faltan datos generales, 409.
- `GET /api/nc-proyecto/:id/tareas/:tarea/edicion`: su `numero`, su `accion`, los seis campos como están guardados, cuántos `documentos` y `replanificaciones` tiene y la `huella` que hace falta para borrarla.
- `PUT /api/nc-proyecto/:id/tareas/:tarea`, con `base`, `valores` y `motivo`: responde como la edición de una acción. Si se cambia el fin previsto que ya tenía por otro, `motivo` es obligatorio y se guarda una replanificación; si no, `motivo` no cuenta. Sin fin real, se pueden quitar a la vez el inicio y el fin previsto: vuelve a estar registrada, sin replanificación.
- Las dos escrituras admiten, además de JSON, `multipart/form-data` para adjuntar la evidencia a la vez, todo o nada: `datos`, ese mismo JSON como texto; `evidencia`, el fichero, y `tituloEvidencia`, que si falta es el nombre del fichero sin extensión.

Borrarlas, también solo para Calidad y administradores (contratos en `src/shared/borrado-acciones-proyecto.ts`). Las dos rutas llevan en el cuerpo la `base`, los campos y la `huella` tal como los dio `/edicion` a quien borra, y responden 200 con el `codigo`, `estadoAntes` y `estado` de la no conformidad. La `huella` es opaca y cambia si cambia algo de lo que se va a borrar: la tarea, sus documentos o sus replanificaciones y, si se borra una acción, también ella y cualquiera de sus tareas. No cuentan el estado ni las fechas que se calculan. Si ya no es lo guardado, no se borra nada: 409 con `codigo: "cambiada"`, quién y cuándo según lo anotado en el histórico desde que se leyó (`null` si no consta), y lo que daría ahora `/edicion`, con cada tarea entera en `tareas`. Con la `huella` del 409 se puede volver a confirmar.

- `DELETE /api/nc-proyecto/:id/tareas/:tarea`, con los seis campos y la `huella` en `base`: borra la tarea y sus replanificaciones.
- `DELETE /api/nc-proyecto/:id/acciones/:accion`, con los tres campos y la `huella` en `base`: borra la acción, sus tareas y las replanificaciones de estas.

Los números no se rehacen. Los documentos de las tareas borradas se conservan: pasan a la no conformidad, y su ficha los da con `deTareaEliminada: true`. Si su título se repite allí, se le añade de qué tarea era: «(tarea 1.2)», o «(tarea sin número)» si le falta el suyo o el de su acción. Lo borrado queda entero en el histórico de la no conformidad.

Las escrituras de acciones y de tareas recalculan lo guardado de la acción y el estado de la no conformidad. Si está borrada o es una vinculada, 409. No cambian nada en sus vinculadas.

Los documentos de la no conformidad y de sus tareas, también solo para Calidad y administradores (contratos en `src/shared/documentos-proyecto.ts`):

- `POST /api/nc-proyecto/:id/documentos` y `POST /api/nc-proyecto/:id/tareas/:tarea/documentos`, como `multipart/form-data` con `titulo` y `fichero`: responden 201 con el `id`, el `titulo` y el `archivo`. El título no puede repetirse entre los de la no conformidad y los de todas sus tareas, sin distinguir mayúsculas; el mensaje dice dónde está el otro. Lo que falta o no vale, también la extensión, 400 con todo en `campos`; un fichero demasiado grande, 413. El nombre del fichero lo pone el servidor, con el identificador del documento, y nunca sustituye a otro. Si no se puede escribir, 502 y no se guarda nada.
- `PUT /api/nc-proyecto/:id/documentos/:documento`, con `base` (el título que se miraba) y `titulo`: cambia solo el título, con la misma regla, y responde 200 como el alta. En una de auditoría tampoco puede ser el de un documento propio de su auditoría.
- `DELETE` en la misma ruta, con `base`: responde 200 con `ficheroEliminado` y `aviso`. El documento se elimina aunque su fichero no se pueda borrar; entonces, o si lo usa otro documento, `ficheroEliminado` es `false` y `aviso` dice por qué. El único documento de una tarea terminada no se puede eliminar: 409; en auditoría, solo confirmándolo.

La web enseña y comprueba antes de enviar las extensiones y un máximo de 50 MB, el valor por defecto de `ANEXOS_MAX_MB`. Con otro valor, el límite que cuenta es el del servidor, pero la web no lo sabe: no deja enviar más de 50 MB.

Las cuatro sirven también en una cerrada y no cambian su estado. Si el título ya no es `base`, 409 con `codigo: "cambiada"` y el `titulo` de ahora. Si está borrada o es una vinculada, 409. Sin la carpeta, 503. Desde la ficha de una vinculada, Calidad puede añadir un documento a una tarea de la original: usa la ruta de la original, y no se ofrece si esta está borrada o también es una vinculada (`original.vinculada` en la ficha).

Los correos de una no conformidad, solo para Calidad y administradores (contratos en `src/shared/correos.ts`). La web solo añade una fila a la cola común, `correos_legacy.tbcorreosenviados`; los envía el programa de siempre. Cuelgan de `/api/nc-proyecto/:id` y de `/api/nc-auditoria/:id`:

- `GET .../pagina`: esa misma ficha como página, para verla en el navegador. En proyectos, para cualquiera.
- `GET .../correo`: el `para`, la `copia` y el `asunto` con los que se abre la ventana y, en una instalación de pruebas, un `aviso` con a quién va de verdad. En proyecto se propone al jefe de proyecto; en auditoría, a nadie.
- `POST .../correo`, con esos tres y una clave, `intento` (repetir lo mismo con ella no pone otra fila): lo pone en la cola con la ficha en el cuerpo. Sin destinatarios, sin asunto o con una dirección mal escrita, 400 con el mensaje en `campos`.
- `POST .../aviso-alta`: el aviso a Calidad, con copia a quien la ha dado de alta. Lo pide la pantalla al salir de la ficha recién creada. Sin acciones no se pone en la cola y `aviso` dice por qué, salvo que una de auditoría no las requiera.

Los tipos de las no conformidades de proyecto, solo para Calidad y administradores (contratos en `src/shared/tipos-proyecto.ts`). Su pantalla está en `/nc/tipos`:

- `GET /api/tipos`: su `id`, su `nombre` y, en `usos`, cuántas no conformidades lo tienen, también borradas. Por nombre.
- `POST /api/tipos`, con `nombre`: lo crea y responde 201 con el tipo. Si falta, es demasiado largo o ya lo tiene otro, sin distinguir mayúsculas, 400 con el mensaje en `campos`.
- `PUT /api/tipos/:id`, con `base` (el nombre que se miraba) y `nombre`: responde 200 con el tipo. Todas las que cuenta `usos` pasan a enseñar el nombre nuevo.
- `DELETE /api/tipos/:id`, con `base`: responde 200 con su `id` y su `nombre`. Si lo usa alguna no conformidad, también borrada, 409.

Si el nombre ya no es `base`, 409 con `codigo: "cambiada"` y el `nombre` de ahora. Las tres escrituras quedan en el histórico, sin decir de qué no conformidad: no son de ninguna.

Los indicadores de proyecto, solo para Calidad y administradores (contratos en `src/shared/indicadores.ts`). Su pantalla está en `/nc/indicadores`:

- `GET /api/indicadores`, con `anio` y `semestre` (1 o 2; si faltan, los de hoy): cuántas no conformidades sin borrar se abrieron en el periodo (`ABIERTAS`), se replanificaron retrasando su fecha máxima (`REPLAN`), estuvieron abiertas en algún momento (`DURANTE`) o tienen en él su última decisión de riesgo (`RIESGO`). El primer día y el último entran enteros.
- `GET /api/indicadores/:clave/excel`, con los mismos parámetros: el Excel del Access con las que cuenta ese indicador, una por fila. El de `REPLAN` lleva otra hoja con sus replanificaciones. Si no hay ninguna, 400 y no hay fichero.

De auditorías, solo para Calidad y administradores (contratos en `src/shared/auditorias.ts`):

- `GET /api/auditorias`: las auditorías, por año y tipo, con cuántas no conformidades tiene cada una y sus documentos.
- `GET /api/nc-auditoria` y `GET /api/nc-auditoria/opciones`: la lista de sus no conformidades y los valores de los filtros, como las de proyecto. En `inicial`, «Abiertas» y la persona como responsable de implantación, aunque no esté entre los `responsables`.
- `GET /api/nc-auditoria/:id` y sus tres históricos (`/:id/historial`, `/acciones/:id/historial` y `/tareas/:id/historial`): la ficha de una, como la de proyecto.
- `GET /api/nc-auditoria/documentos/:id`: descarga el fichero de un documento de auditoría, como el de proyecto.

Crear, cambiar y eliminar una auditoría, y sus documentos propios, también solo para Calidad y administradores (contratos en `src/shared/edicion-auditoria.ts` y `src/shared/documentos-proyecto.ts`). Lo guardado, y cuántas no conformidades y documentos tiene, sale de `GET /api/auditorias`. No se anotan en ningún histórico.

- `POST /api/auditorias`, con `tipo` («Interna» o «Externa»), `fechaInicio` y `fechaFin` (AAAA-MM-DD): responde 201 con su `id` y su `nombre`, el año de inicio y el tipo. Lo que falta o no vale, 400 con todo en `campos`.
- `PUT /api/auditorias/:id`, con `base` (los tres campos que se miraban; lo que no tiene valor, `""`) y `valores`: responde 200 igual. Si no hay cambios, 409. Si cambiaría el nombre, que es el de la carpeta de sus documentos, y tiene alguno, propio, de sus no conformidades o de sus tareas, 409.
- `DELETE` en la misma ruta, con `base` y `documentos` (los `id` de los que se estaban viendo): si han cambiado los campos o tiene algún documento que no se veía, 409 con `valores` y `documentos` de ahora, sin borrar nada. Si no, responde 200 con `ficherosNoEliminados` y `aviso`. Borra la auditoría, sus documentos y los ficheros de estos; la carpeta se queda. Los que no se pueden borrar, o usa otro documento, se cuentan y `aviso` lo dice. Si tiene alguna no conformidad, también borrada, 409. Si tiene ficheros y falta la carpeta de anexos, 503.
- `POST /api/auditorias/:id/documentos` y `PUT` y `DELETE /api/auditorias/:id/documentos/:documento`: como los de proyecto. El título no se repite entre los propios de la auditoría.

Si ya no es lo guardado, 409 con `codigo: "cambiada"` y lo que hay ahora; `quien` y `cuando` van a `null`.

Lo que se escribe en una no conformidad de auditoría, también solo para Calidad y administradores (contratos en `src/shared/escritura-nc-auditoria.ts`):

- `GET /api/nc-auditoria/alta/opciones`: los tipos, los puntos de la norma y las personas que se ofrecen como responsables de la implantación. El punto y el responsable también se pueden escribir a mano.
- `POST /api/auditorias/:id/nc`: la crea en la auditoría `:id` con el número siguiente de su tipo y responde 201 con su `id`, su `numero` y su `tipo`. Lo que falta o no vale, 400 con todo en `campos`. Un punto de la norma nuevo se añade a la lista.
- `GET /api/nc-auditoria/:id/edicion`: su `auditoria`, su `numero` y los campos del alta como están guardados (`valores`).
- `PUT /api/nc-auditoria/:id`, con `base` y `valores`: como la edición de una de proyecto. Responde 200 con el `id`, el `numero`, el `tipo`, `estadoAntes`, `estado` y un `aviso`. Si cambia el tipo, conserva su número; si en la auditoría ya hay otra de ese tipo con ese número, 409 con `codigo: "numero-repetido"` y el siguiente libre en `numero`, y no se guarda nada. Para aceptarlo se repite la petición con ese `numero`: si ya no es el siguiente, otra vez 409 con el nuevo; si el suyo ha quedado libre, lo conserva. Con el número cambian de carpeta los ficheros de sus documentos y de los de sus tareas; si no se pueden copiar, 502 o 503 y no se guarda nada. `aviso` dice qué documentos no tenían ya su fichero y de cuáles no se ha podido quitar el original de la carpeta de antes; si no hay nada que decir, `null`. Si deja de requerir acciones, queda cerrada en su fecha de apertura; las acciones que tuviera se conservan.
- `PUT /api/nc-auditoria/:id/control-eficacia`, `PUT` y `DELETE /api/nc-auditoria/:id/nota`, y `POST` y `DELETE /api/nc-auditoria/:id/borrado`: como los de proyecto, con la respuesta de la edición, sin `aviso`.
- `POST /api/nc-auditoria/:id/acciones`, `PUT /api/nc-auditoria/:id/acciones/:accion` y `GET` en `.../:accion/edicion`: como los de proyecto. El responsable es obligatorio: el `valor` de uno de los de `alta/opciones` u otro nombre escrito a mano, en una línea y de hasta 255 caracteres. Si en el alta no llega ninguno, se guarda el de la implantación.
- `POST /api/nc-auditoria/:id/acciones/:accion/tareas`, `PUT /api/nc-auditoria/:id/tareas/:tarea` y `GET` en `.../:tarea/edicion`: como los de proyecto, también con la evidencia a la vez y con la replanificación. El responsable también se puede escribir a mano.
- `DELETE /api/nc-auditoria/:id/tareas/:tarea` y `DELETE /api/nc-auditoria/:id/acciones/:accion`: como los de proyecto, con la respuesta de la edición, también con su `aviso`. Los documentos también se conservan en la no conformidad, pero la ficha no dice que eran de una tarea eliminada, y sus ficheros pasan a la carpeta de ella con otro nombre. Si alguno no se puede copiar, 502 y no se borra nada; si falta la carpeta de anexos y hay ficheros que pasar, 503. `aviso` dice qué documentos no tenían ya su fichero y de cuáles no se ha podido quitar el original de la carpeta de la tarea; si no hay nada que decir, `null`. El original que usa otro documento se queda donde está.
- `POST /api/nc-auditoria/:id/documentos` y `/tareas/:tarea/documentos`, y `PUT` y `DELETE /api/nc-auditoria/:id/documentos/:documento`: como los de proyecto. Los ficheros van en la carpeta de su no conformidad o de su tarea, dentro de la de la auditoría, y se crean si faltan. La comparten las del mismo número: el fichero que usa otro documento de esa carpeta no se borra. El único documento de una tarea terminada sí se puede eliminar, confirmándolo: sin `evidencia` en la cabecera `X-Confirmar-Cambio`, 409 con `codigo: "sin-confirmar"` y no cambia nada (contrato en `src/shared/confirmar.ts`). Queda en el histórico de la tarea que era la única.

Al dar de alta una acción o una tarea, el 201 lleva su `id` y su `numero` y, de la no conformidad, el `tipo`, `estadoAntes` y `estado`. A una que no requiere acciones no se le puede añadir, cambiar ni borrar ninguna acción ni tarea, ni añadir documentos a sus tareas: 409. Las que ya tuviera se conservan y se ven.

Una de auditoría borrada se puede cambiar en parte, confirmándolo: sin `borrada` en la cabecera `X-Confirmar-Cambio`, 409 con `codigo: "sin-confirmar"` y no se guarda nada. Vale para la nota, el control de eficacia, añadir y borrar acciones y tareas, los documentos de sus tareas y añadir uno a la no conformidad. Sigue borrada y queda en el histórico. Editar una acción o una tarea, cambiar o eliminar un documento de la propia no conformidad y editar los datos generales, 409. Si además no requiere acciones, solo se puede cambiar su nota y añadirle documentos. Si hacen falta las dos confirmaciones, `borrada,evidencia`.

Las pantallas:

- `/nc/auditorias`: la lista, desde la que se crea, se cambia y se elimina una auditoría. `/nc/nueva-auditoria` es la misma con la ventana de crearla abierta.
- `/nc/auditorias/<id>/documentos`: sus documentos propios.
- `/nc/nueva-nc-auditoria`: el alta de una no conformidad, con `?auditoria=<id>` si se viene de una auditoría; sin él, se elige.
- `/nc/nc-auditoria` y `/nc/nc-auditoria/<id>`: la búsqueda y la ficha, en la que se cambia lo mismo que en la de proyecto. `/nc/nc-auditoria/<id>/editar`, el formulario de los datos generales, dentro de la ficha.

Las pestañas de la ficha son las mismas para las dos clases: `abrirNc`, en `src/web/edicion-ficha.ts`, dice en qué se distinguen, y `src/web/api-ficha.ts`, de qué ruta cuelgan.

La pantalla está en `/nc/proyecto` y cada no conformidad, en `/nc/proyecto/<id>`. En la ficha, Calidad y los administradores cambian las acciones, las tareas, el control de eficacia, la nota y los documentos, y la marcan como borrada o la habilitan; los datos generales, en `/nc/proyecto/<id>/editar`. Los filtros, el orden y la página van en la dirección, y las personas, por su identificador. Una dirección sin nada empieza con los filtros de `inicial`; con todos quitados lleva `estado=todos`, que no llega a la API.

Seguimiento, de proyecto para cualquiera con acceso y de auditoría solo para Calidad y administradores (contratos en `src/shared/seguimiento.ts`):

- `GET /api/seguimiento/<proyecto|auditoria>/tareas` y `/revision`: las dos listas, con las consultas del Access. `estado=PENDIENTES` es con lo que se empieza; sin `estado`, todas. Una tarea que vence hoy sale como pendiente de replanificar solo con `PENDIENTES` o `PTEREPLANIFICAR`; sin ese filtro, en el Excel y en su ficha sigue activa hasta mañana.
- `GET /api/resumen`: los totales para la portada de la Lanzadera (contrato en `src/shared/resumen.ts`), con lo que «Inicio» enseña a esa persona. En «Ver como» no se anota: mirar la portada no es entrar.
- `GET /api/seguimiento/<proyecto|auditoria>/inicial`: los filtros con los que empieza la persona.
- `GET /api/seguimiento/proyecto/tareas/exportar.xlsx`: el Excel de las tareas que cumplen los filtros, como el del Access.
- `GET /api/seguimiento/contador`: tareas más no conformidades pendientes, las propias y todas. Solo Calidad y administradores.

El estado y la fecha de cierre se calculan al leer (`src/server/estado.ts`). Los textos se buscan sin distinguir mayúsculas, pero sí tildes, como en el Access.

## Desarrollar y probar

```sh
pnpm install                                          # en la raíz del monorepo
pnpm --filter no-conformidades-web typecheck          # compila antes los paquetes comunes, que las pruebas necesitan
pnpm --filter no-conformidades-web test --project sin-base   # no necesita Docker
pnpm --filter no-conformidades-web test               # todas: `tests/bd` y el contrato necesitan Docker
NODE_ENV=development pnpm --filter no-conformidades-web dev   # http://localhost:5173/nc/
```

## Base de datos

El servidor la usa para la búsqueda, para el alta y la edición, que escriben en `noconformidades_legacy` como el Access, y para la auditoría de «Ver como» y «Actuar como»: arranca sin ella. La imagen, si tiene `DATABASE_URL`, aplica al arrancar las migraciones del esquema propio, nunca la réplica. A mano, también con `DATABASE_URL`:

```sh
pnpm --filter no-conformidades-web db:migrate           # solo el esquema propio, `noconformidades`
pnpm --filter no-conformidades-web db:migrate:replica   # además, los esquemas `*_legacy`: solo en bases desechables
pnpm --filter no-conformidades-web db:seed              # datos inventados: solo en una base creada con la réplica
```

La réplica crea `noconformidades_legacy` y las tablas de `expedientes_legacy`, `gestion_riesgos_legacy` y `lanzadera_legacy` que la aplicación solo lee. Se niega en una base con el ajuste `noconformidades.base_comun = 'on'` o si alguno de esos esquemas ya tiene tablas que no creó ella. Las migraciones solo añaden: no borran, no cambian de tipo y no se deshacen.

La semilla se niega, sin escribir nada, en una base marcada como común o si en el registro de la réplica no consta que ella creó las tablas. Las fechas se calculan respecto al día en que se siembra. Repetirla con otra lista solo añade a las personas nuevas: lo demás no se cambia ni se devuelve, porque alguien puede haberlo cambiado o eliminado en la web. También se niega si hay no conformidades y no las puso ella. Para tener fechas al día, se crea otra base.

Con `--personas <fichero.json>`, los datos se reparten entre las personas de una Lanzadera de pruebas, para que «lo suyo» coincida con quien entra: `[{"id": 12, "nombre": "…", "papel": "tecnico" | "calidad" | "administrador"}]`. El identificador es el que lleva el pase. Los dos primeros técnicos y las dos primeras personas de Calidad se reparten las no conformidades; las demás personas existen sin ninguna suya. Ese fichero no se guarda en ningún repositorio.

## UAT

`pnpm --filter no-conformidades-web uat` compila la aplicación y la prueba en Chromium con Playwright, siempre sin ventana, detrás de una puerta de prueba (`uat/puerta.ts`). Los casos están en `uat/datos/casos-*.json`. No se ejecuta en la CI. El informe (`informe.html`) y las evidencias quedan en `uat/.resultados/`, que Git ignora y cada ejecución borra.

**Necesita Docker**: la búsqueda se prueba contra un `postgres:16` desechable, el mismo de las pruebas (`@dys/pruebas-pg`), con la réplica y la semilla. Los casos del alta, los de la edición, los del alta vinculada, los de los tipos y los que cambian las demás pestañas de la ficha, que escriben, tienen cada grupo el suyo, con su carpeta de documentos; los que escriben en las auditorías usan el del alta. Se crea en un puerto libre de `127.0.0.1` y se retira al terminar; si la ejecución se corta, el contenedor que quede se llama `no-conformidades-web-uat-*`. La entrada, el menú y el aviso de que falta la base se prueban sin ella. La primera vez hace falta también el navegador: `pnpm --filter no-conformidades-web exec playwright install chromium`.
