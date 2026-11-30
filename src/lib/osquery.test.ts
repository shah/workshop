import { expect, test } from "bun:test";
import {
  columnsQuery,
  isTableName,
  parseTables,
  tableQuery,
} from "./osquery.ts";

test("parses .tables output in both styles and ignores noise", () => {
  const out =
    "  => processes\n  => users\r\n  => processes\nSome banner text here\n\nacpi_tables\n";
  expect(parseTables(out)).toEqual(["acpi_tables", "processes", "users"]);
});

test("table names are plain identifiers only", () => {
  expect(isTableName("listening_ports")).toBe(true);
  expect(isTableName("x; drop table y")).toBe(false);
  expect(isTableName("a'b")).toBe(false);
  expect(tableQuery("users")).toBe("select * from users limit 50;");
  expect(columnsQuery("users")).toContain("pragma_table_info('users')");
  expect(() => tableQuery("x y")).toThrow();
});
