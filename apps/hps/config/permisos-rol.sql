-- Lista cerrada de permisos del rol de HPS en el PostgreSQL común (fase 1: solo lectura en los esquemas legacy).
-- <rol> es el rol de la aplicación, que además es dueño de su propio esquema «hps». Lo que no está aquí no lo puede hacer.
-- En hpst_legacy, las tablas en cuarentena tbusuariosentidades y tbhpsequivalencia quedan estrictamente excluidas (0 acceso).
-- hpst_legacy.tbusuarioanexos queda sin permisos: ninguna función la lee ni la escribe.
-- En solicitudes_hps_legacy, las 3 tablas zzbaja_* quedan estrictamente excluidas (0 acceso) y tbcorreosenviados permanece en solo lectura histórica.
-- expedientes_legacy y lanzadera_legacy permanecen estrictamente en solo lectura.
-- correos_legacy queda sin permisos hasta la activación autorizada de la cola común de correo.
GRANT USAGE ON SCHEMA hpst_legacy, solicitudes_hps_legacy, expedientes_legacy, lanzadera_legacy TO <rol>;
GRANT SELECT ON hpst_legacy.tbanexosusuarioshistoricos, hpst_legacy.tbanexosusuarioshps, hpst_legacy.tbanexosusuariossica, hpst_legacy.tbanexosusuariossubcontratas, hpst_legacy.tbauxcursos, hpst_legacy.tbconfiguracionusuariosaccesolocal, hpst_legacy.tbconsultas, hpst_legacy.tbhps, hpst_legacy.tbhpsgrado, hpst_legacy.tbhpssubcontratas, hpst_legacy.tbjuridicascontratacion, hpst_legacy.tbmotivohps, hpst_legacy.tbobservaciones, hpst_legacy.tbobservacioneshistoricas, hpst_legacy.tbusuarios, hpst_legacy.tbusuarioshistoricos, hpst_legacy.tbusuariossica, hpst_legacy.tbusuariossubcontratas TO <rol>;
GRANT SELECT ON solicitudes_hps_legacy.tbconfiguracion, solicitudes_hps_legacy.tbcorreosenviados, solicitudes_hps_legacy.tbjustificaciones, solicitudes_hps_legacy.tblogsgeneral, solicitudes_hps_legacy.tbresponsables, solicitudes_hps_legacy.tbsolicitudes, solicitudes_hps_legacy.tbsolicitudesfechas, solicitudes_hps_legacy.tbultimocambio TO <rol>;
GRANT SELECT ON expedientes_legacy.tbexpedientes, expedientes_legacy.tbsuministradores, expedientes_legacy.tbexpedientessuministradores TO <rol>;
GRANT SELECT (id, nombre, correousuario, usuariored) ON lanzadera_legacy.tbusuariosaplicaciones TO <rol>;
GRANT SELECT (correousuario, idaplicacion, esusuarioadministrador, esusuariocalidad, esusuarioeconomia, esusuariosecretaria, esusuariotecnico, esusuariosinacceso) ON lanzadera_legacy.tbusuariosaplicacionespermisos TO <rol>;
