-- Lista cerrada de permisos del rol de Condor en el PostgreSQL común: leer lo que usa la aplicación y anotar la auditoría. Ejecútelo después de las migraciones; se puede repetir.
-- <rol> es el rol de la aplicación. No es el que ejecuta las migraciones: ese es dueño del esquema «condor», y un dueño podría borrar la auditoría.
-- Lo que no está aquí no lo puede hacer.
GRANT USAGE ON SCHEMA condor, condor_legacy, expedientes_legacy, lanzadera_legacy, noconformidades_legacy TO <rol>;
GRANT INSERT (momento, actor_id, sujeto_id, modo, metodo, ruta, correlacion) ON condor.auditoria TO <rol>;
GRANT SELECT (idsolicitud, idexpediente, tiposolicitud, codigosolicitud, idestadointerno, fechacreacion, usuariocreacion, idncasociada, revisioncalidadestado, revisioncalidadcomentarios) ON condor_legacy.tbsolicitudes TO <rol>;
GRANT SELECT (idestado, nombreestado, descripcion, orden, esestadofinal) ON condor_legacy.tbestados TO <rol>;
GRANT SELECT (idsolicitud, idestadoanterior, idestadonuevo, fechatransicion, usuariotransicion, idlogestado) ON condor_legacy.tblogestados TO <rol>;
GRANT SELECT (idsolicitud, esactivo, idrechazo, fecharechazo, motivoprincipal, comentarios, usuariorechazo, cambiostecnico) ON condor_legacy.tbrechazos TO <rol>;
GRANT SELECT (idsolicitud, ordinal, id, fechaenvio, fecharecepcion, resultado, comentarios, usuario, idadjunto) ON condor_legacy.tbvalidacionrevision TO <rol>;
GRANT SELECT (idadjunto, idsolicitud, etapawf, nombrearchivo, fechasubida, descripcion, tipoaccion) ON condor_legacy.tbadjuntos TO <rol>;
GRANT SELECT (iddatospc, idsolicitud, refcontratoinspeccionoficial, refsuministrador, denominacioncontrato, suministradornombredir, objetocontrato, descripcionmaterialafectado, numplanoespecificacion, descripcionpropuestacambio, motivocorregirdeficiencias, motivomejorarcapacidad, motivoaumentarnacionalizacion, motivomejorarseguridad, motivomejorarfiabilidad, motivomejorarcosteeficacia, motivootros, motivootrosdetalle, incidenciacoste, incidenciaplazo, incidenciaseguridad, incidenciafiabilidad, incidenciamantenibilidad, incidenciaintercambiabilidad, incidenciavidautilalmacen, incidenciafuncionamientofuncion, impactoclasificacion, cambioafectaamaterial, firmaoficinatecnicanombre, firmarepsuministradornombre, raccodigo, racnombre, observacionesrac, obsaprobacionautoridaddiseno, nombreautoridaddiseno, decisionfinal, obsdecisionfinal, nombrefirmantefinal) ON condor_legacy.tbdatospc TO <rol>;
GRANT SELECT (iddatospcsub, idsolicitud, refcontratoinspeccionoficial, refsubsuministrador, denominacioncontrato, subsuministradornombredir, objetocontrato, descripcionmaterialafectado, numplanoespecificacion, descripcionpropuestacambio, motivocorregirdeficiencias, motivomejorarcapacidad, motivoaumentarnacionalizacion, motivomejorarseguridad, motivomejorarfiabilidad, motivomejorarcosteeficacia, motivootros, motivootrosdetalle, incidenciacoste, incidenciaplazo, incidenciaseguridad, incidenciafiabilidad, incidenciamantenibilidad, incidenciaintercambiabilidad, incidenciavidautilalmacen, incidenciafuncionamientofuncion, impactoclasificacion, cambioafectaamaterial, firmaoficinatecnicasubsuministradornombre, firmarepsubsuministradornombre, raccodigo, racnombre, observacionesrac, observacionesracdelegador, racnombredelegador, obsaprobacionautoridaddiseno, nombreautoridaddiseno, decisionfinal, obsdecisionfinal, nombrefirmantefinal) ON condor_legacy.tbdatospcsub TO <rol>;
GRANT SELECT (idcancelacion, idsolicitud, motivo, fechacancelacion, usuariocancelacion, fecharehabilitacion) ON condor_legacy.tbcancelaciones TO <rol>;
GRANT SELECT (idpeticionsub, idexpediente, idsuministrador, tipopeticion, resultadoevaluacion, idsolicitud, fechacreacion) ON condor_legacy.tbpeticionessub TO <rol>;
GRANT SELECT (idpeticionsubadjunto, idpeticionsub, nombrearchivo) ON condor_legacy.tbpeticionessubadjuntos TO <rol>;
GRANT SELECT (idnoconformidad, codigonoconformidad) ON noconformidades_legacy.tbnoconformidades TO <rol>;
GRANT SELECT (idexpediente, codexp, nemotecnico, idresponsablecalidad, pecal, fechainiciocontrato, fechafincontrato, titulo, codexplargo, codigoactividad, fechafingarantia, objetocontrato) ON expedientes_legacy.tbexpedientes TO <rol>;
GRANT SELECT (idexpediente, idusuario, esjefeproyecto) ON expedientes_legacy.tbexpedientesresponsables TO <rol>;
GRANT SELECT (idexpediente, idrac) ON expedientes_legacy.tbexpedientesracs TO <rol>;
GRANT SELECT (idrac, rac) ON expedientes_legacy.tbracs TO <rol>;
GRANT SELECT (id, nombre, fechabaja, correousuario) ON lanzadera_legacy.tbusuariosaplicaciones TO <rol>;
GRANT SELECT (correousuario, idaplicacion, esusuariocalidad) ON lanzadera_legacy.tbusuariosaplicacionespermisos TO <rol>;
GRANT SELECT (idexpedientesuministrador, idexpediente, idsuministrador, contratistaprincipal, subcontratista, idpadre) ON expedientes_legacy.tbexpedientessuministradores TO <rol>;
GRANT SELECT (idsuministrador, nombre, nemotecnico, consorciopropio) ON expedientes_legacy.tbsuministradores TO <rol>;
