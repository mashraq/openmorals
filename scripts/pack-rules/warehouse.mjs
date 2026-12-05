// The warehouse pack's rules (packs/warehouse.yaml), built here and written by rebuild.mjs. Never edit their
// `command:` by hand; change a list here, rebuild, then run cases/warehouse.cases.yaml.
//
// A database client counts only where a command starts (CLIPOS, as for the payment CLIs). A target is production
// when one of PROD_NAMES stands as a whole segment (no letter or digit right before or after it) in the client's own
// arguments, unquoted or in a quoted argument with no space in it (a host, a URL, a profile name), in one of
// ENV_VARS set just before the client, or in a backticked table reference inside a single-quoted statement. A
// statement is read inside the client's quoted arguments, or in a heredoc body after it, up to WIN characters,
// stopping at a line that starts with another client or at a git, gh or glab command after && || or ;.
import { CLIPOS } from './clients.mjs';

const BT = '`';
/** Names that mark a production target. Change this list and rebuild to use your own. */
export const PROD_NAMES = ['prod', 'production', 'prd', 'live'];
const ENV_VARS = ['PGHOST', 'PGDATABASE', 'PGSERVICE', 'DATABASE_URL', 'MYSQL_HOST', 'DBT_TARGET', 'SNOWFLAKE_CONNECTION', 'DATABRICKS_CONFIG_PROFILE'];
const WIN = 3000;

const PW = String.raw`(?<![a-z0-9])(?:` + PROD_NAMES.join('|') + String.raw`)(?![a-z0-9])`;

// one unit of a command segment: an escape, a plain character, or a quoted string taken whole
const SEGQ = String.raw`(?:\\[\s\S]|[^;&|\n\\'"]|'[^']*'|"(?:\\[\s\S]|[^"\\])*")`;
// a production name as an unquoted word, or inside a quoted argument with no space in it (a host, a URL, a profile)
const PWQ = '(?:' + PW + String.raw`|['"][^'"\s;&|]*?` + PW + String.raw`[^'"\s;&|]*['"])`;
// a table reference in backticks, inside a single-quoted statement, whose project or database is a production name
// (BigQuery's `analytics-prod.sales.orders`, MySQL's `prod_db`.`orders`)
const PWBT = String.raw`'[^']*?` + BT + String.raw`[\w.:$-]*?` + PW + String.raw`[\w.:$-]*` + BT;

const SQL_WORDS = String.raw`psql|mysql|mariadb|sqlcmd|clickhouse-client|clickhouse|trino|snowsql|snow|dbsqlcli|bq`;
const CLIENTS = SQL_WORDS + String.raw`|databricks|dbt`;
// a line that starts with another client, or a git, gh or glab command after && || or ;, ends a heredoc's reading
const WANY = String.raw`(?:(?!\n[ \t]*(?:` + CLIENTS + String.raw`)\s|(?:&&|\|\||;)\s*(?:git|gh|glab)\s)[\s\S])`;

const ENVPROD = String.raw`(?<=(?:^|[\s;&|(])(?:` + ENV_VARS.join('|') + String.raw`)=(?:"[^"\n]*` + PW + String.raw`[^"\n]*"|'[^'\n]*` + PW
  + String.raw`[^'\n]*'|[^\s;&|'"]*` + PW + String.raw`[^\s;&|'"]*)\s+(?:[A-Za-z_]\w*=(?:"[^"\n]*"|'[^'\n]*'|[^\s;&|'"]*)\s+){0,8})`;

/** A client word where a command starts, on a production target when `prod` is true. */
function at(words, prod) {
  const w = '(?:' + words + ')';
  const head = '(?=' + w + String.raw`\s)` + CLIPOS;
  if (!prod) return head + w + String.raw`(?=\s)`;
  return head + '(?:' + ENVPROD + '|(?=' + w + String.raw`\s` + SEGQ + '*?(?:' + PWQ + '|' + PWBT + ')))' + w + String.raw`(?=\s)`;
}

// a SQL client, with its statement-taking subcommand where it has one
function sqlAt(prod) {
  return at(SQL_WORDS, prod) + String.raw`(?:(?<=psql|mysql|mariadb|sqlcmd|clickhouse-client|trino|snowsql|dbsqlcli)|(?<=clickhouse)\s+client\b|(?<=snow)\s+sql\b|(?<=bq)(?:\s+-\S+)*\s+query\b)`;
}

/** The statement, read in the client's quoted arguments or in a heredoc body after it. */
function stmt(kw) {
  return '(?=' + SEGQ + String.raw`*?(?:'[^']*?|"(?:\\[\\"]|[^"])*?)(?:` + kw + ')|' + SEGQ + String.raw`*?(?<!<)<<(?!<)[^\n]*\n` + WANY + '{0,' + WIN + '}?(?:' + kw + '))';
}
// the rest of the client's own command segment holds this
function seg(s) {
  return '(?=' + SEGQ + '*?(?:' + s + '))';
}

const NAME = String.raw`(?:[\w.$]+|"[^"]*"|` + BT + '[^' + BT + String.raw`]*` + BT + String.raw`|\[[^\]]*\])(?:\.(?:[\w$]+|"[^"]*"|` + BT + '[^' + BT + ']*' + BT + String.raw`|\[[^\]]*\]))*`;
// a statement body up to its end (a ; or the closing quote), single-quoted literals taken whole
const BODY = String.raw`(?:[^;'"]|'[^']*')`;
const NOWHERE = '(?!' + BODY + String.raw`*?\bWHERE\b)`;
const UNSCOPED_UPDATE = String.raw`\bUPDATE\s+(?:ONLY\s+)?` + NAME + String.raw`(?:\s+(?:AS\s+)?\w+)?\s+SET\b` + NOWHERE;
const UNSCOPED_DELETE = String.raw`\bDELETE\s+FROM\s+(?:ONLY\s+)?` + NAME + NOWHERE;
const DESTROY_SQL = String.raw`\bDROP\s+(?:TABLE|SCHEMA|DATABASE|VIEW|MATERIALIZED\s+VIEW|CATALOG|WAREHOUSE|STAGE)\b|\bTRUNCATE\b|\bALTER\s+TABLE\s+` + NAME
  + String.raw`\s+DROP\b|\bCREATE\s+OR\s+REPLACE\s+TABLE\b|` + UNSCOPED_UPDATE + '|' + UNSCOPED_DELETE;
const WRITE_SQL = String.raw`\bINSERT\s+(?:INTO|OVERWRITE)\b|\bUPDATE\s+` + NAME + String.raw`(?:\s+(?:AS\s+)?\w+)?\s+SET\b|\bDELETE\s+FROM\b|\bMERGE\s+INTO\b|\bUPSERT\s+INTO\b`
  + String.raw`|\b(?:CREATE|ALTER|DROP)\s+(?:OR\s+REPLACE\s+)?(?:TEMP(?:ORARY)?\s+)?(?:TABLE|VIEW|MATERIALIZED\s+VIEW|SCHEMA|DATABASE|INDEX|FUNCTION|PROCEDURE|SEQUENCE|TRIGGER|STAGE|EXTENSION|TYPE)\b`
  + String.raw`|\bTRUNCATE\b|\bCOPY\s+` + NAME + String.raw`(?:\s*\([^)]*\))?\s+FROM\b|\bCALL\s+` + NAME + String.raw`\s*\(|\bEXEC(?:UTE)?\s+` + NAME + String.raw`|\bREFRESH\s+MATERIALIZED\s+VIEW\b|\bVACUUM\s+FULL\b`;
const EXPORT_SQL = String.raw`\bCOPY\s+(?:` + NAME + String.raw`(?:\s*\([^)]*\))?|\((?:[^()]|\([^()]*\))*\))\s+TO\s+(?!STDOUT\b|PSTDOUT\b)|\bEXPORT\s+DATA\b|\bUNLOAD\s*\(|\bCOPY\s+INTO\s+['"]?(?:@|s3://|gcs://|azure://)|\bGET\s+['"]?@|\bSELECT\b[^;]*?\bINTO\s+OUTFILE\b`;
const ACCESS_SQL = String.raw`\b(?:GRANT|REVOKE)\s+\w|\b(?:CREATE|ALTER|DROP)\s+(?:USER|ROLE|SHARE)\b`;

const BQ = String.raw`bq(?:\s+-\S+)*\s+`;
// a SQL client's statement could not be read: a file, input from a file, or a statement held in a variable
const UNREAD = String.raw`\s(?:-f|--file|-i|--input|--filename|--query-file)(?:=|\s+)[^\s-]|\s<\s*[^<\s]|\s(?:-c|--command|-e|--execute|-q|--query)(?:=|\s+)["']?(?:\$|` + BT + ')';

export const WAREHOUSE = {
  'wh-prod-destroy': [
    sqlAt(true) + stmt(DESTROY_SQL),
    at('bq', true) + String.raw`(?:\s+-\S+)*\s+rm\b`,
    at('bq', true) + String.raw`(?:\s+-\S+)*\s+load\b` + seg(String.raw`\s--replace(?:=true)?(?=\s|$)`),
    at('bq', true) + String.raw`(?:\s+-\S+)*\s+cp\b` + seg(String.raw`\s(?:-f|--force(?:=true)?)(?=\s|$)`),
    at('databricks', true) + String.raw`(?:\s+-\S+(?:\s+[^\s-]\S*)?)*\s+(?:fs\s+rm\b` + seg(String.raw`\s(?:-r|--recursive)(?=\s|$)`) + String.raw`|(?:tables|schemas|catalogs)\s+delete\b)`,
    at('dbt', true) + String.raw`(?:\s+-\S+)*\s+(?:run|build|seed)\b` + seg(String.raw`\s--full-refresh(?=\s|$)`),
  ].join('|'),
  // Each client's alternatives share one CLIPOS: V8 stops optimising a pattern over 20 KB (kRegExpTooLargeToOptimize),
  // and with one CLIPOS per alternative this rule passed it in 0.56.0 and ran three times slower on long input.
  'wh-prod-write': [
    sqlAt(true) + '(?:' + stmt(WRITE_SQL) + '|' + seg(UNREAD) + ')',
    at('bq', true) + String.raw`(?:\s+-\S+)*\s+(?:(?:load|cp|insert|mk|update)\b|query\b` + seg(String.raw`\s--destination_table\b`) + ')',
    at('dbt', true) + String.raw`(?:\s+-\S+)*\s+(?:run|build|seed|snapshot|run-operation)\b`,
    at('databricks', true) + String.raw`(?:\s+-\S+(?:\s+[^\s-]\S*)?)*\s+jobs\s+(?:run-now|submit)\b`,
  ].join('|'),
  'wh-export': [
    sqlAt(false) + stmt(EXPORT_SQL),
    at('bq', false) + String.raw`(?:\s+-\S+)*\s+extract\b`,
    at('databricks', false) + String.raw`(?:\s+-\S+(?:\s+[^\s-]\S*)?)*\s+fs\s+cp\b(?:\s+-\S+)*\s+dbfs:\S+\s+(?!dbfs:)[^\s-]`,
  ].join('|'),
  'wh-access': sqlAt(false) + stmt(ACCESS_SQL),
  'wh-unscoped-update': sqlAt(false) + stmt(UNSCOPED_UPDATE),
};
