-- Lista cerrada de permisos del rol de la Lanzadera en el PostgreSQL común. <rol> es el rol de la aplicación.
-- Nunca password, passincialplana ni tbaplicaciones.pass. tests/rol-lectura.test.ts ejecuta estas líneas.
GRANT USAGE ON SCHEMA lanzadera_legacy TO <rol>;
GRANT SELECT (correousuario, esadministrador, activado, fechabaja, fechabloqueo) ON lanzadera_legacy.tbusuariosaplicaciones TO <rol>;
GRANT SELECT (correousuario, idaplicacion, esusuarioadministrador, esusuariocalidad, esusuarioeconomia, esusuariosecretaria, esusuariotecnico, esusuariosinacceso, esusuariocalidadavisos) ON lanzadera_legacy.tbusuariosaplicacionespermisos TO <rol>;
