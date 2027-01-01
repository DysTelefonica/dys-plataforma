-- Lista cerrada de permisos del rol de No Conformidades en el PostgreSQL común. <rol> es el rol de la aplicación, que además es
-- el dueño de su propio esquema «noconformidades». Lo que no está aquí no lo puede hacer.
-- Las no conformidades y el historial no se borran nunca. Los id salen de la identidad: no hace falta permiso sobre su secuencia.
-- La cola de correo es de solo añadir: ni leer, ni cambiar, ni borrar.
-- Los recorridos de uat/ usan la web con un rol que solo tiene estas líneas, y tests/bd/permisos-rol.test.ts prueba lo cerrado.
GRANT USAGE ON SCHEMA noconformidades_legacy, expedientes_legacy, gestion_riesgos_legacy, lanzadera_legacy, correos_legacy TO <rol>;
GRANT SELECT, INSERT, UPDATE ON noconformidades_legacy.tbnoconformidades, noconformidades_legacy.tbnoconformidadesauditoria TO <rol>;
GRANT SELECT, INSERT, UPDATE, DELETE ON noconformidades_legacy.tbncaccioncorrectivas, noconformidades_legacy.tbncaccionesrealizadas, noconformidades_legacy.tbncdocumentos TO <rol>;
GRANT SELECT, INSERT, UPDATE, DELETE ON noconformidades_legacy.tbncauditoriaaccioncorrectivas, noconformidades_legacy.tbncauditoriaaccionesrealizadas TO <rol>;
GRANT SELECT, INSERT, UPDATE, DELETE ON noconformidades_legacy.tbauditorias, noconformidades_legacy.tbdocumentosauditorias, noconformidades_legacy.tbtiposncproyectos TO <rol>;
GRANT SELECT, INSERT, DELETE ON noconformidades_legacy.tbreplanificacionesproyecto, noconformidades_legacy.tbreplanificacionesauditoria TO <rol>;
GRANT SELECT, INSERT ON noconformidades_legacy.tbauxpuntonorma TO <rol>;
GRANT SELECT, INSERT ON noconformidades_legacy.tblog, noconformidades_legacy.tblogauditoria TO <rol>;
GRANT SELECT ON expedientes_legacy.tbexpedientes, expedientes_legacy.tbexpedientesjuridicas, expedientes_legacy.tbexpedientesresponsables, expedientes_legacy.tbjuridicas TO <rol>;
GRANT SELECT ON gestion_riesgos_legacy.tbriesgos, gestion_riesgos_legacy.tbriesgosnc TO <rol>;
GRANT SELECT (idproyecto, idexpediente) ON gestion_riesgos_legacy.tbproyectos TO <rol>;
GRANT SELECT (idedicion, idproyecto) ON gestion_riesgos_legacy.tbproyectosediciones TO <rol>;
GRANT SELECT (id, nombre, correousuario, usuariored) ON lanzadera_legacy.tbusuariosaplicaciones TO <rol>;
GRANT SELECT (correousuario, idaplicacion, esusuariocalidad) ON lanzadera_legacy.tbusuariosaplicacionespermisos TO <rol>;
GRANT INSERT ON correos_legacy.tbcorreosenviados TO <rol>;
