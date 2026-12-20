import { getSql } from "@/integrations/neon/client.server";

type Filter = {
  column: string;
  operator: "eq" | "neq" | "ilike" | "in" | "lt" | "gte";
  value: unknown;
};

type QueryResult = { data: unknown; error: Error | null };

function normalizeValue(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(normalizeValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, normalizeValue(item)]),
    );
  }
  return value;
}

function identifier(value: string): string {
  if (!/^[a-z_][a-z0-9_]*$/i.test(value)) {
    throw new Error(`Invalid SQL identifier: ${value}`);
  }
  return `"${value}"`;
}

export class SqlQueryBuilder implements PromiseLike<QueryResult> {
  private operation: "select" | "insert" | "update" | "delete" | "upsert" = "select";
  private columns = "*";
  private values: Record<string, unknown> | Record<string, unknown>[] = {};
  private filters: Filter[] = [];
  private orderColumn: string | null = null;
  private ascending = true;
  private rowLimit: number | null = null;
  private ignoreDuplicates = false;

  constructor(private readonly table: string) {}

  select(columns = "*") {
    this.columns = columns;
    return this;
  }

  insert(values: Record<string, unknown> | Record<string, unknown>[] | never) {
    this.operation = "insert";
    this.values = values as Record<string, unknown> | Record<string, unknown>[];
    return this;
  }

  update(values: Record<string, unknown>) {
    this.operation = "update";
    this.values = values;
    return this;
  }

  upsert(values: Record<string, unknown>, options?: { onConflict?: string; ignoreDuplicates?: boolean }) {
    this.operation = "upsert";
    this.values = values;
    this.ignoreDuplicates = options?.ignoreDuplicates === true;
    return this;
  }

  delete() {
    this.operation = "delete";
    return this;
  }

  eq(column: string, value: unknown) {
    this.filters.push({ column, operator: "eq", value });
    return this;
  }

  neq(column: string, value: unknown) {
    this.filters.push({ column, operator: "neq", value });
    return this;
  }

  ilike(column: string, value: unknown) {
    this.filters.push({ column, operator: "ilike", value });
    return this;
  }

  in(column: string, value: unknown[]) {
    this.filters.push({ column, operator: "in", value });
    return this;
  }

  lt(column: string, value: unknown) {
    this.filters.push({ column, operator: "lt", value });
    return this;
  }

  gte(column: string, value: unknown) {
    this.filters.push({ column, operator: "gte", value });
    return this;
  }

  order(column: string, options?: { ascending?: boolean }) {
    this.orderColumn = column;
    this.ascending = options?.ascending !== false;
    return this;
  }

  limit(value: number) {
    this.rowLimit = value;
    return this;
  }

  async maybeSingle(): Promise<QueryResult> {
    const result = await this.execute();
    if (result.error) return result;
    const rows = result.data as unknown[];
    return { data: rows[0] ?? null, error: null };
  }

  async single(): Promise<QueryResult> {
    const result = await this.execute();
    if (result.error) return result;
    const rows = result.data as unknown[];
    if (rows.length !== 1) {
      return { data: null, error: new Error(`Expected one row, received ${rows.length}.`) };
    }
    return { data: rows[0], error: null };
  }

  then<TResult1 = QueryResult, TResult2 = never>(
    onfulfilled?: ((value: QueryResult) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected);
  }

  private async execute(): Promise<QueryResult> {
    try {
      const sql = getSql();
      const table = identifier(this.table);
      const params: unknown[] = [];
      const buildWhere = () =>
        this.filters
          .map((filter) => {
          const column = identifier(filter.column);
          if (filter.operator === "in") {
            const values = filter.value as unknown[];
            if (values.length === 0) return "FALSE";
            const placeholders = values.map((value) => {
              params.push(value);
              return `$${params.length}`;
            });
            return `${column} IN (${placeholders.join(", ")})`;
          }
          params.push(filter.value);
          const operator =
            filter.operator === "eq" ? "=" :
            filter.operator === "neq" ? "<>" :
            filter.operator === "ilike" ? "ILIKE" :
            filter.operator === "gte" ? ">=" :
            "<";
          return `${column} ${operator} $${params.length}`;
        })
        .join(" AND ");

      const orderClause = this.orderColumn
        ? ` ORDER BY ${identifier(this.orderColumn)} ${this.ascending ? "ASC" : "DESC"}`
        : "";
      const limitClause = this.rowLimit !== null ? ` LIMIT ${this.rowLimit}` : "";

      if (this.operation === "select") {
        const where = buildWhere();
        const whereClause = where ? ` WHERE ${where}` : "";
        const selectColumns = this.columns === "*" ? "*" : this.columns
          .split(",")
          .map((column) => identifier(column.trim()))
          .join(", ");
        const query = `SELECT ${selectColumns} FROM ${table}${whereClause}${orderClause}${limitClause}`;
        const rows = await sql.unsafe(query, params);
        return { data: normalizeValue(rows), error: null };
      }

      if (this.operation === "insert" || this.operation === "upsert") {
        const rows = Array.isArray(this.values) ? this.values : [this.values];
        const keys = Object.keys(rows[0] ?? {});
        const insertColumns = keys.map(identifier).join(", ");
        const insertValues = rows.map((row) => {
          const placeholders = keys.map((key) => {
            params.push(row[key]);
            return `$${params.length}`;
          });
          return `(${placeholders.join(", ")})`;
        });
        const conflict = this.operation === "upsert"
          ? this.ignoreDuplicates
            ? " ON CONFLICT DO NOTHING"
            : ` ON CONFLICT (${identifier("id")}) DO UPDATE SET ${keys
              .filter((key) => key !== "id")
              .map((key) => `${identifier(key)} = EXCLUDED.${identifier(key)}`)
              .join(", ")}`
          : "";
        const returning = this.columns === "*" ? "*" : this.columns
          .split(",")
          .map((column) => identifier(column.trim()))
          .join(", ");
        const query = `INSERT INTO ${table} (${insertColumns}) VALUES ${insertValues.join(", ")}${conflict} RETURNING ${returning}`;
        const result = await sql.unsafe(query, params);
        return { data: normalizeValue(result), error: null };
      }

      if (this.operation === "update") {
        const entries = Object.entries(this.values as Record<string, unknown>);
        const assignments = entries.map(([key, value]) => {
          params.push(value);
          return `${identifier(key)} = $${params.length}`;
        });
        const where = buildWhere();
        const whereClause = where ? ` WHERE ${where}` : "";
        const query = `UPDATE ${table} SET ${assignments.join(", ")}${whereClause} RETURNING *`;
        const result = await sql.unsafe(query, params);
        return { data: normalizeValue(result), error: null };
      }

      const where = buildWhere();
      const whereClause = where ? ` WHERE ${where}` : "";
      const query = `DELETE FROM ${table}${whereClause} RETURNING *`;
      const result = await sql.unsafe(query, params);
      return { data: normalizeValue(result), error: null };
    } catch (error) {
      return { data: null, error: error instanceof Error ? error : new Error(String(error)) };
    }
  }
}

export const sqlDb = {
  from(table: string) {
    return new SqlQueryBuilder(table);
  },
};
