-- Lista cerrada de permisos del rol de la Lanzadera en el PostgreSQL común. <rol> es el rol de la aplicación.
-- La web da de alta a las personas: INSERT solo de estas columnas (nunca password ni passincialplana), y modifica sus datos: UPDATE solo de las nueve columnas que se editan, de fechabaja (se vacía al reactivar) y de observaciones (quién hizo el último cambio), que la web escribe y nunca lee; sin DELETE sobre esa tabla.
-- Y gestiona sus permisos por aplicación: INSERT y UPDATE de los siete indicadores (no de la clave) y DELETE de la fila.
-- El id sale de la identidad: no hace falta permiso sobre su secuencia (lo comprueba tests/rol-lectura.test.ts).
-- Las aplicaciones no se crean ni se borran: SELECT columna a columna de tbaplicaciones y UPDATE solo de las quince de la ficha que se editan, sin INSERT ni DELETE.
-- La cola común de correo es de solo añadir, y solo las columnas que rellena la web (nunca fechaenvio, adjuntos ni observaciones): sin SELECT, UPDATE ni DELETE.
-- Su numeración la da la identidad de la tabla: tampoco hace falta permiso sobre su secuencia.
-- Nunca password, passincialplana ni tbaplicaciones.pass. tests/rol-lectura.test.ts ejecuta estas líneas.
GRANT USAGE ON SCHEMA lanzadera_legacy TO <rol>;
GRANT SELECT (id, correousuario, nombre, usuariored, esadministrador, activado, fechaalta, fechabaja, fechabloqueo, matricula, telefono, movil, jefedelusuario) ON lanzadera_legacy.tbusuariosaplicaciones TO <rol>;
GRANT SELECT (idaplicacion, nombreaplicacion, nombrecorto, nombreejecutable, nombrearchivodatos, nombrecarpeta, nombrefuncionpublicacion, nombrecarpetatemporal, tituloaplicacion, nombreiconoparaarbol, nombreicono, nombreiconolanzadera, ejecucionenoficina, nombrecarpetadocumentacion, nombredirectorioiconos, nombredirectorioayuda, nombredirectoriorecursos, urldirectorioiconoaplicacion, enpruebas, coniconoenlanzadera, comando) ON lanzadera_legacy.tbaplicaciones TO <rol>;
GRANT UPDATE (nombreaplicacion, nombrecorto, nombreejecutable, nombrearchivodatos, nombrecarpeta, nombrecarpetatemporal, nombreicono, nombreiconolanzadera, nombreiconoparaarbol, ejecucionenoficina, nombrecarpetadocumentacion, nombredirectorioiconos, nombredirectoriorecursos, enpruebas, coniconoenlanzadera) ON lanzadera_legacy.tbaplicaciones TO <rol>;
GRANT SELECT (correousuario, idaplicacion, esusuarioadministrador, esusuariocalidad, esusuarioeconomia, esusuariosecretaria, esusuariotecnico, esusuariosinacceso, esusuariocalidadavisos) ON lanzadera_legacy.tbusuariosaplicacionespermisos TO <rol>;
GRANT INSERT (correousuario, nombre, fechaalta, activado, tienequecambiarlacontrasenia, usuarioimborrable, esadministrador, permisosasignados, passwordnuncacaduca, mantenerlanzaderaabierta, paratareasprogramadas, fechabaja, fechabloqueo, matricula, usuariored, telefono, movil, jefedelusuario, observaciones) ON lanzadera_legacy.tbusuariosaplicaciones TO <rol>;
GRANT UPDATE (nombre, matricula, usuariored, telefono, movil, jefedelusuario, esadministrador, activado, fechabaja, fechabloqueo, observaciones) ON lanzadera_legacy.tbusuariosaplicaciones TO <rol>;
GRANT INSERT (correousuario, idaplicacion, esusuarioadministrador, esusuariocalidad, esusuarioeconomia, esusuariosecretaria, esusuariotecnico, esusuariosinacceso, esusuariocalidadavisos) ON lanzadera_legacy.tbusuariosaplicacionespermisos TO <rol>;
GRANT UPDATE (esusuarioadministrador, esusuariocalidad, esusuarioeconomia, esusuariosecretaria, esusuariotecnico, esusuariosinacceso, esusuariocalidadavisos) ON lanzadera_legacy.tbusuariosaplicacionespermisos TO <rol>;
GRANT DELETE ON lanzadera_legacy.tbusuariosaplicacionespermisos TO <rol>;
GRANT USAGE ON SCHEMA correos_legacy TO <rol>;
GRANT INSERT (aplicacion, originador, destinatarios, destinatariosconcopia, destinatariosconcopiaoculta, asunto, cuerpo, cuerpohtml, fechagrabacion) ON correos_legacy.tbcorreosenviados TO <rol>;
