-- Lista cerrada de permisos del rol de Seguridad en el PostgreSQL común (fase 3: lectura y escritura en las 21 tablas certificadas, tb0adjuntos, tb0registrosrelacionados y sus secuencias de identidad).
-- <rol> es el rol de la aplicación, que además es dueño de su propio esquema «seguridad». Lo que no está aquí no lo puede hacer.
-- Las 24 tablas zzbaja_* de seguridad_legacy quedan estrictamente excluidas (0 acceso).
-- tblog, tb0tiporegistros, tb0herramientadocayuda y lanzadera_legacy permanecen estrictamente en solo lectura.
-- tb0registrosrelacionados no tiene permiso UPDATE (las relaciones se crean o eliminan, nunca se modifican).
-- correos_legacy queda sin permisos hasta el cierre de #1741 y autorización expresa de SANEAMIENTO.
GRANT USAGE ON SCHEMA seguridad_legacy, lanzadera_legacy TO <rol>;
GRANT SELECT ON seguridad_legacy.tb0herramientadocayuda, seguridad_legacy.tb0tiporegistros, seguridad_legacy.tblog TO <rol>;
GRANT SELECT, INSERT, UPDATE, DELETE ON seguridad_legacy.tb0adjuntos TO <rol>;
GRANT SELECT, INSERT, DELETE ON seguridad_legacy.tb0registrosrelacionados TO <rol>;
GRANT USAGE, SELECT ON SEQUENCE seguridad_legacy.tb0adjuntos_idadjunto_seq, seguridad_legacy.tb0registrosrelacionados_idregistrorelacion_seq TO <rol>;
GRANT SELECT, INSERT, UPDATE, DELETE ON seguridad_legacy.tbacreditacionsistema, seguridad_legacy.tbbuzonte, seguridad_legacy.tbcertificados, seguridad_legacy.tbcorrespondencia, seguridad_legacy.tbcripto TO <rol>;
GRANT SELECT, INSERT, UPDATE, DELETE ON seguridad_legacy.tbensserviciostelefonica, seguridad_legacy.tbfichacontratista, seguridad_legacy.tbformacion, seguridad_legacy.tbhsemhses, seguridad_legacy.tbinformes TO <rol>;
GRANT SELECT, INSERT, UPDATE, DELETE ON seguridad_legacy.tbinspeccionesauditoriasseguridad, seguridad_legacy.tbinventariodocumentacionclasificada TO <rol>;
GRANT SELECT, INSERT, UPDATE, DELETE ON seguridad_legacy.tbmatclasificadoreciboentrega, seguridad_legacy.tbmatclasificadorecibotransporte, seguridad_legacy.tbmatclasificadosintegracion TO <rol>;
GRANT SELECT, INSERT, UPDATE, DELETE ON seguridad_legacy.tbnombramientojs, seguridad_legacy.tbnormativas, seguridad_legacy.tbplanesseguridad, seguridad_legacy.tbpoderesseguridad, seguridad_legacy.tbseguridadedificio, seguridad_legacy.tbsoldocclas TO <rol>;
GRANT USAGE, SELECT ON SEQUENCE seguridad_legacy.tbacreditacionsistema_idacreditacionsistema_seq, seguridad_legacy.tbbuzonte_idbuzonte_seq, seguridad_legacy.tbcertificados_idcertificado_seq, seguridad_legacy.tbcorrespondencia_idcorrespondencia_seq, seguridad_legacy.tbcripto_idcripto_seq TO <rol>;
GRANT USAGE, SELECT ON SEQUENCE seguridad_legacy.tbensserviciostelefonica_idens_seq, seguridad_legacy.tbfichacontratista_idfichacontratista_seq, seguridad_legacy.tbformacion_idformacion_seq, seguridad_legacy.tbhsemhses_idhsemhses_seq, seguridad_legacy.tbinformes_idinforme_seq TO <rol>;
GRANT USAGE, SELECT ON SEQUENCE seguridad_legacy.tbinspeccionesauditoriassegur_idinspeccionesauditoriassegur_seq, seguridad_legacy.tbinventariodocumentacionclas_idinventariodocumentacionclas_seq TO <rol>;
GRANT USAGE, SELECT ON SEQUENCE seguridad_legacy.tbmatclasificadoreciboentrega_idmatclasificadoreciboentrega_seq, seguridad_legacy.tbmatclasificadorecibotranspo_idmatclasificadorecibotranspo_seq, seguridad_legacy.tbmatclasificadosintegracion_idsmatclasificadosintegracion_seq TO <rol>;
GRANT USAGE, SELECT ON SEQUENCE seguridad_legacy.tbnombramientojs_idnombramientojs_seq, seguridad_legacy.tbnormativas_idnormativa_seq, seguridad_legacy.tbplanesseguridad_idplanseguridad_seq, seguridad_legacy.tbpoderesseguridad_idpoderesseguridad_seq, seguridad_legacy.tbseguridadedificio_idseguridadedificio_seq, seguridad_legacy.tbsoldocclas_idsoldocclas_seq TO <rol>;
GRANT SELECT (id, nombre, correousuario, usuariored) ON lanzadera_legacy.tbusuariosaplicaciones TO <rol>;
GRANT SELECT (correousuario, idaplicacion, esusuarioadministrador, esusuariocalidad, esusuarioeconomia, esusuariosecretaria, esusuariotecnico, esusuariosinacceso) ON lanzadera_legacy.tbusuariosaplicacionespermisos TO <rol>;
