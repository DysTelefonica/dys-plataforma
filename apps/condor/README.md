# condor-web

Condor (gestión de solicitudes PC, CD_CA, CD_CA_SUB y PC_SUB, flujo de estados, revisión de calidad, adjuntos por etapa y peticiones a subcontratistas). La web cuelga de `/condor/`; la puerta quita el prefijo, así que el servidor solo conoce `/api/...` y `/`.

## Cómo se entra

Solo con el pase firmado de la Lanzadera (aplicación `condor`, `IDAplicacion = 23`, perfiles Administrador, Calidad y Técnico): no hay inicio de sesión ni sesiones propias.

Con `DATABASE_URL`, el servidor acepta «Ver como» y «Actuar como» y anota en `condor.auditoria` cada petición a `/api` y cada escritura, pero no los ficheros de la pantalla. Sin ella, las rechaza.

`GET /api/solicitudes` admite `q`, `soloPendientes`, `soloMias`, `pagina`, `porPagina` y los filtros avanzados: `tipo`, `estado` (uno o varios números: `3,8`), `responsableTecnico`, `responsableCalidad` y `suministrador` (números). Para no filtrar, omita el parámetro. Como en el Access, `soloPendientes` anula `estado`, y `soloMias`, siempre activo para el Técnico, anula los dos de responsable. Cualquier otro parámetro o valor responde 400. El Técnico solo recibe las suyas. Necesita `DATABASE_URL`: sin ella responde 503. El rol de la base necesita los permisos de `config/permisos-rol.sql`.

`GET /api/solicitudes/opciones` da a Administración y Calidad las opciones de los filtros, con número y nombre: `tipos`, `estados`, `responsablesTecnicos`, `responsablesCalidad` y `suministradores`. Al Técnico le responde 403: en el Access no tiene filtros avanzados.

`GET /api/solicitudes/:id` da el resumen de una solicitud, en solo lectura. Como en el Access, cualquier perfil abre cualquiera, también el Técnico. Las fechas van sin zona horaria, como están guardadas. `idPeticion` es la petición de sub-suministrador vinculada: la de menor número si hay varias, o nulo. Si el número no es válido responde 400; si la solicitud no existe, 404; y sin `DATABASE_URL`, 503. `motivoRechazo` es el motivo del rechazo de Calidad, solo en Desarrollo Técnico: nulo si el Access no lo ofrece. `descripcionEstado` es la descripción del estado actual, y `avisoEstado`, el título y el texto del recuadro que el Access añade tras ese rechazo, o nulo; en Aprobada y Rechazada lo lleva siempre, sin título, y en Desarrollo Técnico depende del perfil de la persona y de si ya hay cambios.

`GET /api/solicitudes/:id/cambios-rechazo` da los cambios hechos tras el último rechazo de Calidad, con el mismo acceso y los mismos errores. Van en dos bloques, con el valor anterior y el nuevo, sin escapar; nulo si está vacío. Cada campo lleva su persona y su fecha; las de la cabecera son las del cambio más reciente. Si el Access no los ofrece (`verCambiosRechazo` del resumen), no hay cambios. `ilegible` indica que lo guardado no se puede leer; en ese caso se ofrecen también en Desarrollo Técnico.

`GET /api/solicitudes/:id/historial` da los tiempos y el historial de una solicitud, con el mismo acceso y los mismos errores. Las duraciones van en minutos, contados como en el Access. `tiempoCiclo.enCurso` indica si sigue abierta: entonces cuenta hasta la hora de Madrid, sea cual sea la zona del servidor. `estados` trae todos los del catálogo, con su descripción; `detalle` solo lo llevan los anteriores al actual; su `idAdjunto` es el último documento guardado con el nombre de ese estado, o nulo. `rechazos` son los rechazos de Calidad, activos o no, del más reciente al más antiguo; cada uno lleva en `cambios` los suyos, como en `/cambios-rechazo`, o nulo si no se guardó ninguno. `enviosRac` son los envíos al RAC, de la última vuelta a la primera; `resultado` es `APROBADO`, `COMENTARIOS` o `PENDIENTE`, e `idAdjunto` es el documento, si lo hay, aunque ese adjunto ya no exista. Los textos van como están guardados, sin escapar: escápelos al mostrarlos.

`GET /api/solicitudes/:id/adjuntos` da en `adjuntos` los de una solicitud, del más reciente al más antiguo, con el mismo acceso y los mismos errores. Los valores van como están guardados, sin escapar, y nulos si faltan. `etapaNombre` es el nombre del estado cuando `etapa` es su número, y nulo en los demás casos. Si el nombre guardado lleva una ruta, solo da el del fichero.

`GET /api/solicitudes/:id/datos` da los datos específicos de una solicitud, por pestañas, con el mismo acceso y los mismos errores. Trae las seis: `general`, `detalle`, `motivos`, `aprobacion`, `rac` y `autoridad`; sus campos dependen de `tipo`, y si no es uno de los cuatro responde 404. `pestanaInicial` es la que abre el Access en el estado actual. Los textos van como están guardados, sin escapar: nulos si faltan y vacíos si se guardaron vacíos. `guardados` es falso si todavía no hay nada guardado: entonces `general` trae lo que calcula el Access, pero los nombres de empresa que calcula (`nombreDir` en `PC_SUB`, `suministradorNombreDir` en `CD_CA`, y `suministradorPrincipalNombreDir` y `subsuministradorNombreDir` en `CD_CA_SUB`) van sin la dirección, que el Access toma de su propia configuración, y sin contar las empresas que no tienen nombre; `requiereModificacionContrato` va falso, como el «No» que enseña el Access; en las demás pestañas las casillas son falsas y los textos, nulos. `incidenciaCoste` e `incidenciaPlazo` (`Aumentará`, `Disminuirá`, `No Variará`), `impactoClasificacion` (`MAYOR`, `MENOR`), `cambioAfectaAMaterial` (`Material ya entregado`, `Material por entregar`) y `decisionFinal` (`APROBADO`, `NO APROBADO`) también van como están guardados: la pantalla debe compararlos sin distinguir mayúsculas de minúsculas y, con cualquier otro valor, no marcar ninguna opción. En `CD_CA` y `CD_CA_SUB` vale lo mismo para `impactoCoste` (`AUMENTARÁ`, `DISMINUIRÁ`, `NO VARIARÁ`), `clasificacionNc` (`MAYOR`, `MENOR`) y `decisionFinal`. Mientras falte `impactoCoste`, la pestaña de motivos no se ha guardado nunca: `esAutoridadDiseno` es nulo y la pantalla no debe marcar tampoco `clasificacionNc`. `aplicaRespProduccion`, `aplicaRespDisenio` y `aplicaRepresentanteSum` no se guardan: son verdaderos cuando su firma tiene nombre (en `CD_CA_SUB`, el Access enseña siempre «No»). `observacionesRac` de `PC_SUB` son los comentarios importados de Word: el Access los guarda, pero no los muestra en ese tipo; la web sí, aparte de `observacionesRacDelegador`. `rechazoCalidad` son los comentarios del aviso de rechazo, solo en Modificación, o nulo.

`GET /api/solicitudes/:id/requisitos` da en `requisitos` los del estado actual, en el orden del Access, con el mismo acceso y los mismos errores. Cada uno lleva una `clave` fija, el `texto` que se muestra y su `estado`: `cumplido`, `pendiente` o `manual`, que no lo comprueba nadie. Solo cuenta lo guardado, no lo que `/datos` calcula cuando `guardados` es falso. La lista va vacía en Aprobada y Rechazada, y en Desarrollo Técnico tras un rechazo de Calidad, donde el Access enseña en su lugar el recuadro de `avisoEstado`.

`GET /api/peticiones` lista las peticiones de sub-suministradores, de la más reciente a la más antigua. Como en el Access, todos los perfiles las ven todas, también el Técnico. Admite `subsuministrador`, `expediente` y `responsableCalidad` (números), `fechaDesde` y `fechaHasta` (`AAAA-MM-DD`, los dos días incluidos; vacía no filtra), `resultado` (`APROBADA` o `RECHAZADA`), `vinculacion` (`VINCULADA` o `PENDIENTE`), `pagina` y `porPagina`. Cualquier otro parámetro o valor responde 400, y sin `DATABASE_URL`, 503. Los valores van como están guardados: `idSolicitud` es nulo si la petición está pendiente de vincular.

`GET /api/peticiones/opciones` da a todos los perfiles las opciones de esos filtros, con número y nombre: `subsuministradores` y `expedientes`, solo los que tienen alguna petición, y `responsablesCalidad`, los activos.

`GET /api/peticiones/:id` da la ficha de una petición, en solo lectura y a cualquier perfil. `cadenaContratacion` trae una lista de empresas por cada empresa del grupo, desde la raíz hasta ella. `documento` lleva el número y el nombre del documento original, sin su ruta, o nulo. Los errores son como los del resumen de una solicitud. Tampoco se abre, y responde 404, si falta su expediente, aunque el listado la muestre.

`GET /api/solicitudes/:id/adjuntos/:idAdjunto` descarga un adjunto de esa solicitud, también el documento de un estado o de un envío al RAC, con el número que da `/historial`. `GET /api/peticiones/:id/documento` descarga el documento original de una petición. Tienen el acceso y los errores de su ficha, y siempre se descargan: el navegador no los abre. Si el adjunto no existe o es de otra solicitud responden 404; si falta el fichero, también, con otro texto; si no se puede leer, 502; y sin carpeta, 503. Del nombre guardado solo cuenta el del fichero, sin su ruta.

La carpeta se indica con `ANEXOS_ALMACEN=fs` y `ANEXOS_FS_RAIZ`: las dos o ninguna. Como en Expedientes, la raíz es la carpeta que contiene `ANEXOS`; dentro de `ANEXOS` están los ficheros de solicitudes y peticiones, todos juntos. Basta con permiso de lectura. Sin ellas el servidor arranca y solo fallan las descargas.

`GET /api/expedientes` lista los expedientes con PECAL, del número más alto al más bajo. Como la consulta del Access, es solo para Administración: a Calidad y al Técnico les responde 403. Admite `q` (todas las palabras, en el nemotécnico o el código), `responsableCalidad` y `jefeProyecto` (números), `pagina` y `porPagina`. Las opciones de esos dos filtros son `responsablesCalidad` y `responsablesTecnicos` de `GET /api/solicitudes/opciones`. Si hay varios jefes de proyecto o varios RAC, da el de menor número; lo que falta va nulo. Cualquier otro parámetro o valor responde 400, y sin `DATABASE_URL`, 503.

`GET /api/expedientes/:id` da la ficha de un expediente, en solo lectura. Administración y Calidad abren los que tienen PECAL o alguna petición de sub-suministrador; el Técnico, solo los que tienen alguna petición. Cualquier otro responde 404, igual que si no existiera. Los valores van como están guardados: lo que falta va nulo, y `contratistas` y `subcontratistas`, como lista vacía. Con varios jefes de proyecto o varios RAC, da el de menor número. Si el número no es válido responde 400, y sin `DATABASE_URL`, 503.

`GET /api/registros/cambios` lista el registro de cambios del Access, en solo lectura y del más reciente al más antiguo. Es solo para Administración: a los demás perfiles les responde 403. Admite `usuario` y `tabla`, que tienen que coincidir enteros, sin distinguir mayúsculas pero sí tildes; `registro` (el número de la fila cambiada), `pagina` y `porPagina`. Cualquier otro parámetro o valor responde 400, y sin `DATABASE_URL`, 503. Cada fila lleva ya todo el detalle, con los textos enteros, como están guardados y sin escapar: escápelos al mostrarlos. `suplantadoPor` es quien suplantaba a `usuario`, y va vacío o nulo si nadie lo hacía. `GET /api/registros/cambios/opciones` da los valores guardados de `usuarios` y `tablas`, con el mismo acceso.

`GET /api/registros/errores` lista el registro de errores del Access, con el mismo acceso, orden, paginación y errores que el de cambios. Admite `usuario` y `modulo`, que se comparan igual que allí, y `procedimiento`, que basta con que esté contenido; `%` y `_` no son comodines. Cada fila lleva todo el detalle, con los textos como están guardados y sin escapar. `descripcionError` puede contener rutas de ficheros o de servidores y, como en el Access, solo se enseña a Administración. `suplantadoPor` puede faltar aunque alguien suplantara: el Access no lo guarda en todos los errores. `GET /api/registros/errores/opciones` da los valores guardados de `usuarios` y `modulos`, también solo a Administración.

## Desarrollo y pruebas

Desde la raíz del monorepo:

```sh
pnpm install
pnpm --filter condor-web dev
pnpm --filter condor-web check
pnpm --filter condor-web typecheck
pnpm --filter condor-web test
pnpm --filter condor-web build
pnpm --filter condor-web uat
```

`test` necesita Docker: levanta un PostgreSQL desechable para `tests/bd/`. Sin Docker, `pnpm --filter condor-web exec vitest run --project sin-base`.

`DATABASE_URL=… pnpm --filter condor-web db:migrate` crea o actualiza el esquema propio `condor`. No toca los esquemas `*_legacy`. En el PostgreSQL común lo ejecuta un rol propio, dueño de `condor`, y nunca el de la aplicación, que podría borrar la auditoría. Después, quien administre la base aplica `config/permisos-rol.sql` al rol de la aplicación.

`DATABASE_URL=… pnpm --filter condor-web db:migrate:replica` crea además una réplica vacía de las tablas legacy que usa Condor. Solo vale para bases desechables: se niega si la base lleva la marca `condor.base_comun` o si esos esquemas ya tienen tablas.

`DATABASE_URL=… pnpm --filter condor-web db:seed` llena esa réplica con datos inventados. Los estados y las transiciones son provisionales: no están copiados del catálogo real y no sirven para comprobar la paridad con el Access.
