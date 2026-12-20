import postgres from "postgres";

let sqlClient: ReturnType<typeof postgres> | undefined;

export function getSql() {
  if (!sqlClient) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("Missing DATABASE_URL.");
    sqlClient = postgres(url, {
      max: 10,
      fetch_types: false,
      prepare: false,
      ssl: "require",
    });
  }
  return sqlClient;
}
