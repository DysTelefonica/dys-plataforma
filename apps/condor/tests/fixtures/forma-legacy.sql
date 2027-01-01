-- Forma de cada tabla `*_legacy` según el catálogo de PostgreSQL: solo estructura, nunca filas.
-- La usan la prueba del contrato y la orden que regenera `esquema-legacy.json`.
SELECT s.nspname || '.' || t.relname AS tabla, json_build_object(
  'columnas', (
    SELECT json_agg(json_build_object(
      'nombre', a.attname,
      'tipo', format_type(a.atttypid, a.atttypmod),
      'nulo', NOT a.attnotnull,
      'defecto', pg_get_expr(d.adbin, d.adrelid),
      'identidad', (
        SELECT format('%s AS %s START %s INCREMENT %s MIN %s MAX %s CACHE %s %s',
          CASE a.attidentity WHEN 'd' THEN 'BY DEFAULT' ELSE 'ALWAYS' END, q.seqtypid::regtype, q.seqstart,
          q.seqincrement, q.seqmin, q.seqmax, q.seqcache, CASE WHEN q.seqcycle THEN 'CYCLE' ELSE 'NO CYCLE' END)
        FROM pg_sequence q
        WHERE a.attidentity <> ''
          AND q.seqrelid = pg_get_serial_sequence(format('%I.%I', s.nspname, t.relname), a.attname)::regclass)
    ) ORDER BY a.attnum)
    FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
    WHERE a.attrelid = t.oid AND a.attnum > 0 AND NOT a.attisdropped),
  'restricciones', (
    SELECT coalesce(json_object_agg(k.conname, pg_get_constraintdef(k.oid) ORDER BY k.conname), '{}')
    FROM pg_constraint k WHERE k.conrelid = t.oid),
  'indices', (
    SELECT coalesce(json_object_agg(c.relname, pg_get_indexdef(i.indexrelid) ORDER BY c.relname), '{}')
    FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
    WHERE i.indrelid = t.oid AND NOT i.indisprimary)
) AS forma
FROM pg_class t JOIN pg_namespace s ON s.oid = t.relnamespace
WHERE s.nspname LIKE '%\_legacy' AND t.relkind IN ('r', 'p')
