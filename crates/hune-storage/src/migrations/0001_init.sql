-- Schema 1: settings of the database itself. Each later milestone adds its
-- tables in its own migration.
CREATE TABLE meta (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
) STRICT;
