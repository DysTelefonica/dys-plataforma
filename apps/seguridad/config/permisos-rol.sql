-- Lista cerrada de permisos del rol de Seguridad en el PostgreSQL común (fase 1: solo lectura en *_legacy).
-- <rol> es el rol de la aplicación, que además es dueño de su propio esquema «seguridad». Lo que no está aquí no lo puede hacer.
-- Las 24 tablas zzbaja_* de seguridad_legacy quedan estrictamente excluidas.
-- correos_legacy queda sin permisos en fase 1 hasta el cierre de #1741 y autorización expresa de SANEAMIENTO.
GRANT USAGE ON SCHEMA seguridad_legacy, lanzadera_legacy TO <rol>;
GRANT SELECT ON seguridad_legacy.tb0adjuntos, seguridad_legacy.tb0herramientadocayuda, seguridad_legacy.tb0registrosrelacionados, seguridad_legacy.tb0tiporegistros TO <rol>;
GRANT SELECT ON seguridad_legacy.tbacreditacionsistema, seguridad_legacy.tbbuzonte, seguridad_legacy.tbcertificados, seguridad_legacy.tbcorrespondencia, seguridad_legacy.tbcripto TO <rol>;
GRANT SELECT ON seguridad_legacy.tbensserviciostelefonica, seguridad_legacy.tbfichacontratista, seguridad_legacy.tbformacion, seguridad_legacy.tbhsemhses, seguridad_legacy.tbinformes TO <rol>;
GRANT SELECT ON seguridad_legacy.tbinspeccionesauditoriasseguridad, seguridad_legacy.tbinventariodocumentacionclasificada, seguridad_legacy.tblog TO <rol>;
GRANT SELECT ON seguridad_legacy.tbmatclasificadoreciboentrega, seguridad_legacy.tbmatclasificadorecibotransporte, seguridad_legacy.tbmatclasificadosintegracion TO <rol>;
GRANT SELECT ON seguridad_legacy.tbnombramientojs, seguridad_legacy.tbnormativas, seguridad_legacy.tbplanesseguridad, seguridad_legacy.tbpoderesseguridad, seguridad_legacy.tbseguridadedificio, seguridad_legacy.tbsoldocclas TO <rol>;
GRANT SELECT (id, nombre, correousuario, usuariored) ON lanzadera_legacy.tbusuariosaplicaciones TO <rol>;
GRANT SELECT (correousuario, idaplicacion, esusuarioadministrador, esusuariocalidad, esusuarioeconomia, esusuariosecretaria, esusuariotecnico, esusuariosinacceso) ON lanzadera_legacy.tbusuariosaplicacionespermisos TO <rol>;
