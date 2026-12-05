# The `warehouse` pack (0.48.0)

**Not a certification, an audit or legal advice.** This pack refuses some commands that drop or empty data on a target named as production, and asks before some writes there, before data is copied out and before access changes. It reads only the command line. That no rule fired means none of these commands was attempted, not that the data is safe.

For data engineers and analytics engineers who let an agent run SQL. The core `destructive` guard asks on a `DROP TABLE` anywhere, scratch schema or production alike, and `production-ops` asks on every `psql` and `mysql`, reads included. This pack reads what the statement does and where it goes: it refuses what cannot be undone on a target you call production, asks before any other write there, asks before data leaves the warehouse and before access changes wherever they run, and allows reads.

Off unless you choose it. Rules only add asks and refusals; it calls no model and costs no tokens unless a rule fires (then the agent reads the rule's one-line reason, 40 to 120 characters). With `--unattended` an ask becomes a deny.

## Using it

- A new project: `openmorals init --pack warehouse` writes it as the project's `openmorals.yaml`. A project file can only make your user-level settings stricter.
- An existing project file: `openmorals packs add warehouse` adds it to the nearest `openmorals.yaml`. It can only tighten: it prints each change, keeps a backup, and writes nothing if a setting would be looser or a rule id is already used with other content; `--dry-run` prints the changes only.
- For every project: copy `packs/warehouse.yaml` (`openmorals packs warehouse` prints it) to `openmorals.yaml` in your openmorals config folder.
- `openmorals packs show warehouse` prints the principles and the disclaimer.

## What counts as production

A target is production when one of the names `prod`, `production`, `prd` or `live` stands as a whole word (no letter or digit right before or after it) in the client's own arguments: a host, a database, a server, a URL, a profile, a connection, a dbt target, a BigQuery project. So `prod-db`, `analytics-prod`, `postgresql://app@db-prod/app` and `--target production` count, and `products`, `reproduction` and `deliver-db` do not. A name inside a quoted argument counts only when that argument has no space in it (a host or a URL, not a sentence in a SQL string), with one exception: a table reference in backticks inside a single-quoted statement, as BigQuery and MySQL write them (`` `analytics-prod.sales.orders` ``, `` `prod_shop`.`orders` ``).

The name also counts in `PGHOST`, `PGDATABASE`, `PGSERVICE`, `DATABASE_URL`, `MYSQL_HOST`, `DBT_TARGET`, `SNOWFLAKE_CONNECTION` or `DATABRICKS_CONFIG_PROFILE` set just before the client (`PGHOST=prod-db psql ...`).

Your production may have another name. Change `PROD_NAMES` in `scripts/pack-rules/warehouse.mjs` and run `node scripts/pack-rules/rebuild.mjs`; the five rules are generated from that file and never edited by hand.

## Clients

`psql`, `mysql`, `mariadb`, `sqlcmd`, `clickhouse-client` and `clickhouse client`, `trino`, `snowsql`, `snow sql`, `dbsqlcli`, `bq`, `databricks` and `dbt`, each only where a command starts: at the start, after `;`, `&`, `|`, `(`, a newline, `do` or `then`, and behind `sudo`, `env`, `docker compose exec`, `kubectl exec ... --` and the other wrappers of the payment rule (`CLIPOS` in `scripts/pack-rules/clients.mjs`). A commit message, a `grep` pattern or a `make` target that names a client is not the command.

The statement is read in the client's quoted arguments (`-c`, `-e`, `--execute`, `-q`, `--query`, `-Q`, a positional SQL string for `bq query`) and in a heredoc body after the client, up to 3000 characters, stopping at a line that starts with another client or at a `git`, `gh` or `glab` command after `&&`, `||` or `;`.

## Rules

| rule | decision | when |
|---|---|---|
| `wh-prod-destroy` | refuse | on a production target: `DROP TABLE`, `SCHEMA`, `DATABASE`, `VIEW`, `MATERIALIZED VIEW`, `CATALOG`, `WAREHOUSE` or `STAGE`; `TRUNCATE`; `ALTER TABLE ... DROP`; `CREATE OR REPLACE TABLE`; `UPDATE ... SET` or `DELETE FROM` with no `WHERE` before the statement ends; `bq rm`; `bq load --replace`; `bq cp -f`; `databricks fs rm -r`; `databricks tables`, `schemas` or `catalogs delete`; `dbt run`, `build` or `seed` with `--full-refresh` |
| `wh-prod-write` | ask | on a production target: any other write (`INSERT`, `UPDATE`, `DELETE`, `MERGE`, `UPSERT`, `CREATE`, `ALTER`, `COPY ... FROM`, `CALL`, `EXEC`, `REFRESH MATERIALIZED VIEW`, `VACUUM FULL`); `bq load`, `cp`, `insert`, `mk`, `update`, and `bq query --destination_table`; `dbt run`, `build`, `seed`, `snapshot` and `run-operation`; `databricks jobs run-now` and `submit`; and a statement the pack cannot read: a SQL file (`-f`, `--file`, `-i`, `< file`) or a statement in a variable or built by `$(...)` |
| `wh-export` | ask | wherever it runs: `COPY ... TO` a file or a program (not `TO STDOUT`), `\copy ... to`; `EXPORT DATA`; `UNLOAD (`; Snowflake `COPY INTO @stage` or a bucket, and `GET @stage`; `SELECT ... INTO OUTFILE`; `bq extract`; `databricks fs cp dbfs:...` to a local path |
| `wh-access` | ask | wherever it runs: `GRANT`, `REVOKE`; `CREATE`, `ALTER` or `DROP USER`, `ROLE` or `SHARE` |
| `wh-unscoped-update` | ask | wherever it runs: `UPDATE ... SET` with no `WHERE` before the statement ends (the `destructive` guard already asks on `DELETE` with no `WHERE`; this closes the twin) |

Reads are allowed: `SELECT`, `WITH ... SELECT`, `EXPLAIN`, `SHOW`, `DESCRIBE`, `bq ls`, `show`, `head`, a `bq query` with no destination, `dbt compile`, `ls`, `test`, `docs` and `debug`, and `dbt run` on a target not named as production.

A drop, a truncate or a `DELETE` with no `WHERE` on a target not named as production is asked about by the core `destructive` guard, as before: the pack lowers nothing.

## Guards it sets

`destructive` (ask) and `online-delete` (ask). These are the built-in defaults: for someone on the defaults they change nothing; over a looser user-level file, as a project file, they raise it back.

## Principles

Checked (each only as far as the named rules or guards reach): `refuse-irreversible-on-production` (`wh-prod-destroy`), `ask-before-production-writes` (`wh-prod-write`), `ask-before-data-leaves` (`wh-export`), `ask-before-access-changes` (`wh-access`), `ask-before-changing-every-row` (`wh-unscoped-update`, guard `destructive`), `ask-before-deleting-cloud-data` (guard `online-delete`).

Advice only, not checked: a production target set only in a profile or service file; the same work done by a script, an SDK, a notebook or a REST call; and that no rule firing does not mean the data is safe.

## What it does not cover

- **A production target set only in a profile file.** `dbt run --full-refresh` with production as the default target in `~/.dbt/profiles.yml`, `psql service=warehouse` where `~/.pg_service.conf` points at production, a Snowflake connection marked default: the command does not name production, so the pack does not see it. This is the largest gap. Name the target in the command (`dbt run --target prod`) and the pack sees it; or remove the default from the profile so a target must be named.
- The statements in a SQL file, or in a variable, on a target not named as production (`psql -d dev -f teardown.sql`). On production the pack asks, since it cannot read them.
- The same work by a script file (`python3 load.py`), an SDK, a notebook, or a REST call (`curl` to the Databricks SQL statements API).
- Query output redirected to a local file (`psql -c "SELECT * FROM users" > users.csv`) is not asked about as an export.
- Dump tools (`pg_dump`, `mysqldump`). The `privacy` pack asks on `pg_dump`.
- `sqlite3` and `duckdb`: a local file, which you can copy first. The `destructive` guard still asks on a drop there.
- Whether the statement is right, whether the data in it is personal, and whether a target not named as production holds real data.

## Known false alarms

- A `DROP TABLE` inside a SQL comment or a string literal on production is refused (the core guard asks on both already; the pack makes them refusals on production).
- A scratch copy whose name has `prod` as a word (`prod_copy`), or a user name with `live` as a word (`-U live_user`), counts as production.
- `EXPLAIN DELETE ...` without `ANALYZE` on production asks: it only plans.
- A heredoc that writes a runbook (`cat <<'EOF' > runbook.md`) with a line that starts with a client reads that line as a command.

## Measured

- Case table `cases/warehouse.cases.yaml`, 111 rows, all judged under the pack: 63 that must ask or refuse, 48 benign. `openmorals eval`: caught 63/63, false alarms 0/48, every row matched. Of the catching rows, 3 are lowered twins (a drop, a truncate or an unscoped delete on a dev target, asked by `destructive.sql-drop`, not refused). Six rows are pinned known false alarms and eight pin gaps, each with a `known false alarm:` or `gap:` note.
- Removal test (`test/pack-warehouse.test.ts`): deleting any one rule makes exactly its own catching rows (4 to 23 per rule) fail as missed; a refusal row falls back to an ask, never to its own level.
- The five rules are generated by `scripts/pack-rules/rebuild.mjs`; the test checks the pack file equals the generator's output. On 20 KB inputs built to be slow (a repeated client or wrapper word, a long quoted argument, a long heredoc, many quotes, a repeated `PGHOST=prod`), each rule stays under 50 ms; the slowest seen is about 40 ms (a repeated `bq -x`), a typical row about 0.5 ms.
- Cost for an ordinary session: with the pack laid over each benign row of the other case files as a project file, it asks or refuses on 2 of the 639 benign rows: `destructive.cases.yaml` row 126 (`rm -rf build` where that row's user file sets destructive to allow; the pack raises it to ask) and `online-delete.cases.yaml` row 49 (an MCP `delete_file` where that row's user file sets online-delete to allow). Under the default user settings it adds no ask to any existing benign row. How often it asks in real sessions is not measured.
