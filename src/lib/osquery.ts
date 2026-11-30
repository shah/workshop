/** Helpers for `workshop osq`: parsing what osqueryi prints, and building the queries it runs. */

/** `.tables` prints one `  => name` per line; some builds print just the names. */
export function parseTables(output: string): string[] {
  const names = new Set<string>();
  for (const line of output.split(/\r?\n/)) {
    const match = /^\s*(?:=>\s*)?([a-z_][a-z0-9_]*)\s*$/i.exec(line);
    if (match?.[1]) names.add(match[1]);
  }
  return [...names].sort();
}

/** A table name is a plain identifier, so it is safe to put in a query. */
export function isTableName(name: string): boolean {
  return /^[a-z_][a-z0-9_]*$/i.test(name);
}

export function tableQuery(name: string, limit = 50): string {
  if (!isTableName(name)) throw new Error(`Not a table name: ${name}`);
  return `select * from ${name} limit ${limit};`;
}

export function columnsQuery(name: string): string {
  if (!isTableName(name)) throw new Error(`Not a table name: ${name}`);
  return `select name, type from pragma_table_info('${name}');`;
}
