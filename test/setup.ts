// bun test の前に読み込まれる（bunfig.toml の [test].preload）
// 開発用 DB とは別のテスト専用 DB を作り直し、マイグレーションと seed を投入する
import { afterAll } from 'bun:test';
import pg from 'pg';

const base = process.env['DATABASE_URL'];
if (!base) throw new Error('DATABASE_URL is not set');

// postgresql://.../app → postgresql://.../app_test
const testUrl = new URL(base);
const testDbName = `${testUrl.pathname.slice(1)}_test`;
testUrl.pathname = `/${testDbName}`;

// 以降に import される db.ts がテスト DB を使うように、先に差し替える
process.env['DATABASE_URL'] = testUrl.toString();

// 1. テスト DB を作り直す（管理用の postgres DB に接続して実行）
const adminUrl = new URL(base);
adminUrl.pathname = '/postgres';
const admin = new pg.Client({ connectionString: adminUrl.toString() });
await admin.connect();
await admin.query(`DROP DATABASE IF EXISTS "${testDbName}" WITH (FORCE)`);
await admin.query(`CREATE DATABASE "${testDbName}"`);
await admin.end();

// 2. マイグレーションを適用（--db 指定なので db ref は動かない）
const migrate = Bun.spawnSync(['bun', 'prisma', 'db', 'migrate', '--db', testUrl.toString(), '--no-advance-ref'], {
  stdout: 'pipe',
  stderr: 'pipe',
});
if (migrate.exitCode !== 0) {
  throw new Error(`prisma db migrate failed:\n${migrate.stdout}\n${migrate.stderr}`);
}

// 3. seed を投入
const { db } = await import('../src/prisma/db');
const { seed } = await import('../src/prisma/seed');
await seed(db);

afterAll(async () => {
  await db.close();
});
