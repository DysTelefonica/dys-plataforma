-- Preparación de datos sintéticos para el caso BU41 (uat/datos/casos-busqueda.json).
-- Solo para la base local con datos de prueba (`ALLOW_DEV_SEED=1 pnpm db:seed`); no se ejecuta nunca
-- contra datos reales. La aplica el propio caso, y no `global-setup.ts`: dos expedientes más cambiarían los totales
-- que esperan los demás casos del buscador. Es repetible: deja los dos como al principio. Se lanza con:
--   docker compose exec -T db psql -U expedientes -d expedientes < uat/datos/preparacion-busqueda-propio-padre.sql

-- P1: un Acuerdo Marco (9451) y un Lote (9452) que son su propio padre, como los puede dejar el Access.
INSERT INTO expedientes_legacy.tbexpedientes
  (idexpediente, idexpedientepadre, titulo, codexp, nemotecnico, esam, eslote, esbasado, esexpediente,
   aplicaestado, agedysaplica, ambito, hpsaplica, postagedo, tipo, tipoinforme, estado)
VALUES
  (9451, 9451, 'Acuerdo marco que figura como su propio padre', 'UAT-PROPIO-AM', 'UATPROPIOAM', 'Sí', 'No', 'No', 'No',
   'Sí', 'No', 'DEFENSA', 'No', 'Sí', 'Acuerdo Marco', 'AM', 'Oferta'),
  (9452, 9452, 'Lote que figura como su propio padre', 'UAT-PROPIO-LO', 'UATPROPIOLO', 'No', 'Sí', 'No', 'No',
   'Sí', 'No', 'DEFENSA', 'No', 'Sí', 'Lote', 'Lote', 'Oferta')
ON CONFLICT (idexpediente) DO UPDATE SET
  idexpedientepadre = excluded.idexpedientepadre, esam = excluded.esam, eslote = excluded.eslote,
  esbasado = excluded.esbasado, esexpediente = excluded.esexpediente, tipo = excluded.tipo;
