import { Database } from 'bun:sqlite';

/** The parts of expo-sqlite the stores use, backed by bun:sqlite so migrations run against real SQLite. */
export function fakeExpoSqlite(files = new Map()) {
  const wrap = (db) => {
    const args = (params) => (params.length === 1 && Array.isArray(params[0]) ? params[0] : params);
    const api = {
      execAsync: async (sql) => void db.exec(sql),
      runAsync: async (sql, ...params) => db.query(sql).run(...args(params)),
      getFirstAsync: async (sql, ...params) => db.query(sql).get(...args(params)) ?? null,
      getAllAsync: async (sql, ...params) => db.query(sql).all(...args(params)),
      withExclusiveTransactionAsync: async (task) => {
        db.exec('BEGIN');
        try { await task(api); db.exec('COMMIT'); } catch (error) { db.exec('ROLLBACK'); throw error; }
      },
    };
    return api;
  };
  return {
    files,
    openDatabaseAsync: async (name) => {
      if (!files.has(name)) files.set(name, new Database(':memory:'));
      return wrap(files.get(name));
    },
  };
}
