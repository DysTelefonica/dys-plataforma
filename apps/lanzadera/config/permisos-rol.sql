-- Lista cerrada de permisos del rol de la Lanzadera en el PostgreSQL común. <rol> es el rol de la aplicación.
-- La web da de alta a las personas: INSERT solo de estas columnas (nunca password ni passincialplana), sin UPDATE ni DELETE.
-- El id sale de la identidad: no hace falta permiso sobre su secuencia (lo comprueba tests/rol-lectura.test.ts).
-- Nunca password, passincialplana ni tbaplicaciones.pass. tests/rol-lectura.test.ts ejecuta estas líneas.
GRANT USAGE ON SCHEMA lanzadera_legacy TO <rol>;
GRANT SELECT (correousuario, esadministrador, activado, fechabaja, fechabloqueo) ON lanzadera_legacy.tbusuariosaplicaciones TO <rol>;
GRANT SELECT (correousuario, idaplicacion, esusuarioadministrador, esusuariocalidad, esusuarioeconomia, esusuariosecretaria, esusuariotecnico, esusuariosinacceso, esusuariocalidadavisos) ON lanzadera_legacy.tbusuariosaplicacionespermisos TO <rol>;
GRANT INSERT (correousuario, nombre, fechaalta, activado, tienequecambiarlacontrasenia, usuarioimborrable, esadministrador, permisosasignados, passwordnuncacaduca, mantenerlanzaderaabierta, paratareasprogramadas, fechabaja, fechabloqueo) ON lanzadera_legacy.tbusuariosaplicaciones TO <rol>;
