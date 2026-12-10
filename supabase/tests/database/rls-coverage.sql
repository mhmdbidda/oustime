BEGIN;

SELECT plan(2);

SELECT is_empty(
  $$
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
      AND rowsecurity = false
  $$,
  'every public table has row level security enabled'
);

SELECT is_empty(
  $$
    SELECT tablename
    FROM pg_tables tables
    WHERE tables.schemaname = 'public'
      AND NOT EXISTS (
        SELECT 1
        FROM pg_policies policies
        WHERE policies.schemaname = 'public'
          AND policies.tablename = tables.tablename
      )
  $$,
  'every public table has at least one RLS policy'
);

SELECT * FROM finish();
ROLLBACK;
