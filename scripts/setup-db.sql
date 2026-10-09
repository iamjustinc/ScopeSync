-- Creates the ScopeSync database role and databases if they do not exist yet.
-- Safe to re-run: it never drops or changes existing roles or databases.
--
-- Run as a PostgreSQL superuser, for example:
--   macOS (Homebrew / Postgres.app):  psql -d postgres -f scripts/setup-db.sql
--   Windows / Linux:                  psql -U postgres -d postgres -f scripts/setup-db.sql
-- Optional: -v prefix=othername to create othername, othername_test, othername_e2e.
\set ON_ERROR_STOP on
\if :{?prefix}
\else
  \set prefix scopesync
\endif

-- Local development credentials only (matches .env.example). Use your own for shared environments.
SELECT 'CREATE ROLE scopesync LOGIN CREATEDB PASSWORD ''scopesync_dev'''
 WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'scopesync') \gexec

SELECT format('CREATE DATABASE %I OWNER scopesync', d)
  FROM unnest(ARRAY[:'prefix', :'prefix' || '_test', :'prefix' || '_e2e']) AS d
 WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = d) \gexec

\echo 'ScopeSync databases are ready.'
