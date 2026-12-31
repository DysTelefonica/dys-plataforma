-- Lista cerrada de permisos del rol de Condor en el PostgreSQL común: solo lectura, y solo de lo que lee la aplicación.
-- <rol> es el rol de la aplicación. Tiene que ejecutar él mismo las migraciones web: así es dueño de condor.auditoria y puede anotar en ella.
-- Lo que no está aquí no lo puede hacer.
GRANT USAGE ON SCHEMA condor_legacy, expedientes_legacy, lanzadera_legacy TO <rol>;
GRANT SELECT ON condor_legacy.tbsolicitudes, condor_legacy.tbestados TO <rol>;
GRANT SELECT ON expedientes_legacy.tbexpedientes, expedientes_legacy.tbexpedientesresponsables TO <rol>;
GRANT SELECT (id, nombre) ON lanzadera_legacy.tbusuariosaplicaciones TO <rol>;
