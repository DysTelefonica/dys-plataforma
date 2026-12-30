-- Lista cerrada de permisos del rol de Condor en el PostgreSQL común (fase 1: solo lectura en los esquemas legacy).
-- <rol> es el rol de la aplicación, que además es dueño de su propio esquema «condor». Lo que no está aquí no lo puede hacer.
-- En condor_legacy, las 11 tablas zzbaja_* quedan estrictamente excluidas (0 acceso); las 18 tablas activas son de solo lectura.
-- expedientes_legacy, lanzadera_legacy y noconformidades_legacy permanecen estrictamente en solo lectura.
-- correos_legacy queda sin permisos hasta el cierre de #1741 y autorización expresa de SANEAMIENTO.
GRANT USAGE ON SCHEMA condor_legacy, expedientes_legacy, lanzadera_legacy, noconformidades_legacy TO <rol>;
GRANT SELECT ON condor_legacy.tbadjuntos, condor_legacy.tbcancelaciones, condor_legacy.tbdatoscdca, condor_legacy.tbdatoscdcasub, condor_legacy.tbdatospc, condor_legacy.tbdatospcsub TO <rol>;
GRANT SELECT ON condor_legacy.tbestados, condor_legacy.tbhistorialrechazos, condor_legacy.tblogcambios, condor_legacy.tblogerrores, condor_legacy.tblogestados, condor_legacy.tbmapeocampos TO <rol>;
GRANT SELECT ON condor_legacy.tbpeticionessub, condor_legacy.tbpeticionessubadjuntos, condor_legacy.tbrechazos, condor_legacy.tbsolicitudes, condor_legacy.tbtransiciones, condor_legacy.tbvalidacionrevision TO <rol>;
GRANT SELECT ON expedientes_legacy.tbexpedientes, expedientes_legacy.tbsuministradores, expedientes_legacy.tbexpedientessuministradores, expedientes_legacy.tbexpedientesresponsables TO <rol>;
GRANT SELECT (id, nombre, correousuario, usuariored) ON lanzadera_legacy.tbusuariosaplicaciones TO <rol>;
GRANT SELECT (correousuario, idaplicacion, esusuarioadministrador, esusuariocalidad, esusuarioeconomia, esusuariosecretaria, esusuariotecnico, esusuariosinacceso) ON lanzadera_legacy.tbusuariosaplicacionespermisos TO <rol>;
GRANT SELECT ON noconformidades_legacy.tbnoconformidades TO <rol>;
