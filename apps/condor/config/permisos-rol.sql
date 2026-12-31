-- Lista cerrada de permisos del rol de Condor en el PostgreSQL común: solo lectura, y solo de lo que lee la aplicación.
-- <rol> es el rol de la aplicación. Tiene que ejecutar él mismo las migraciones web: así es dueño de condor.auditoria y puede anotar en ella.
-- Lo que no está aquí no lo puede hacer.
GRANT USAGE ON SCHEMA condor_legacy, expedientes_legacy, lanzadera_legacy TO <rol>;
GRANT SELECT (idsolicitud, idexpediente, tiposolicitud, codigosolicitud, idestadointerno, fechacreacion) ON condor_legacy.tbsolicitudes TO <rol>;
GRANT SELECT (idestado, nombreestado, orden) ON condor_legacy.tbestados TO <rol>;
GRANT SELECT (idexpediente, codexp, nemotecnico, idresponsablecalidad, pecal) ON expedientes_legacy.tbexpedientes TO <rol>;
GRANT SELECT (idexpediente, idusuario, esjefeproyecto) ON expedientes_legacy.tbexpedientesresponsables TO <rol>;
GRANT SELECT (id, nombre, fechabaja, correousuario) ON lanzadera_legacy.tbusuariosaplicaciones TO <rol>;
GRANT SELECT (correousuario, idaplicacion, esusuariocalidad) ON lanzadera_legacy.tbusuariosaplicacionespermisos TO <rol>;
GRANT SELECT (idexpediente, idsuministrador) ON expedientes_legacy.tbexpedientessuministradores TO <rol>;
GRANT SELECT (idsuministrador, nombre, nemotecnico) ON expedientes_legacy.tbsuministradores TO <rol>;
