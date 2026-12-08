// Prisma 8 のさまざまな読み取りクエリを、seed データに対する期待値つきで示すテスト
// 実行: bun run test（test/setup.ts がテスト専用 DB を用意する）
//
// seed データ（src/prisma/seed.ts）
//   User: alice（metadata あり）, bob（metadata = {}）
//   Tag : prisma, typescript, postgres, bun
//   Post: alice「Prisma 8 を試してみた」        [prisma, typescript]
//         alice「Postgres の jsonb に型を付ける」 [prisma, postgres]
//         bob  「Bun で TypeScript を直接実行する」[bun, typescript]（content = null）
import { describe, expect, test } from 'bun:test';
import type { ResultType } from '@prisma/orm-postgres/components/runtime';
import type { Scalars, Shape } from '@prisma/orm-postgres/family-contract/types';
import { and, not, or } from '@prisma/orm-postgres/orm-client';
import type { Models } from '../src/prisma/contract.d';
import { db } from '../src/prisma/db';

const PRISMA = 'Prisma 8 を試してみた';
const JSONB = 'Postgres の jsonb に型を付ける';
const BUN = 'Bun で TypeScript を直接実行する';

const titles = (rows: readonly { title: string }[]) => rows.map((r) => r.title);

// ---------------------------------------------------------------------------
describe('ORM の基本（db.orm.<schema>.<Model>）', () => {
  test('all() で全件、スカラー列がすべて返る', async () => {
    const users = await db.orm.public.User.all();
    expect(users).toHaveLength(2);
    expect(Object.keys(users[0]!).sort()).toEqual(
      ['createdAt', 'email', 'id', 'metadata', 'name', 'updatedAt', 'username'],
    );
  });

  test('first({ pk }) で主キー検索、無ければ null', async () => {
    const alice = await db.orm.public.User.where({ email: 'alice@example.com' }).firstOrThrow();
    expect(await db.orm.public.User.first({ id: alice.id })).toMatchObject({ name: 'Alice' });
    expect(await db.orm.public.User.first({ id: -1 })).toBeNull();
  });

  test('firstOrThrow() は見つからないと RUNTIME.NO_ROWS', async () => {
    await expect(db.orm.public.User.firstOrThrow({ id: -1 })).rejects.toMatchObject({ code: 'RUNTIME.NO_ROWS' });
  });

  test('select() で列を絞ると、結果の型もその列だけになる', async () => {
    const rows = await db.orm.public.User.select('id', 'email').all();
    expect(Object.keys(rows[0]!).sort()).toEqual(['email', 'id']);
  });
});

// ---------------------------------------------------------------------------
describe('絞り込み（where）', () => {
  test('オブジェクト形式は等価比較', async () => {
    const rows = await db.orm.public.User.where({ email: 'bob@example.com' }).select('name').all();
    expect(rows).toEqual([{ name: 'Bob' }]);
  });

  test('ラムダ形式で演算子（ilike）', async () => {
    const rows = await db.orm.public.Post.where((p) => p.title.ilike('%prisma%')).select('title').all();
    expect(titles(rows)).toEqual([PRISMA]);
  });

  test('in / isNull', async () => {
    const tags = await db.orm.public.Tag.where((t) => t.name.in(['bun', 'postgres']))
      .orderBy((t) => t.name.asc())
      .select('name')
      .all();
    expect(tags.map((t) => t.name)).toEqual(['bun', 'postgres']);

    const noContent = await db.orm.public.Post.where((p) => p.content.isNull()).select('title').all();
    expect(titles(noContent)).toEqual([BUN]);
  });

  test('where を連結すると AND になる', async () => {
    const rows = await db.orm.public.Post.where((p) => p.content.isNotNull())
      .where((p) => p.title.ilike('%jsonb%'))
      .select('title')
      .all();
    expect(titles(rows)).toEqual([JSONB]);
  });

  test('and / or / not で組み合わせる', async () => {
    const rows = await db.orm.public.Post.where((p) =>
      and(or(p.title.ilike('%jsonb%'), p.title.ilike('%bun%')), not(p.content.isNull())),
    )
      .select('title')
      .all();
    expect(titles(rows)).toEqual([JSONB]);
  });
});

// ---------------------------------------------------------------------------
describe('リレーションで絞り込む（some / none / every）', () => {
  test('some: postgres タグが付いた投稿（N:M）', async () => {
    const rows = await db.orm.public.Post.where((p) => p.tags.some((t) => t.name.eq('postgres')))
      .select('title')
      .all();
    expect(titles(rows)).toEqual([JSONB]);
  });

  test('none: 本文のない投稿を 1 件も持たないユーザー', async () => {
    const rows = await db.orm.public.User.where((u) => u.posts.none((p) => p.content.isNull()))
      .select('email')
      .all();
    expect(rows).toEqual([{ email: 'alice@example.com' }]);
  });

  test('every: 全投稿に本文があるユーザー', async () => {
    const rows = await db.orm.public.User.where((u) => u.posts.every((p) => p.content.isNotNull()))
      .select('email')
      .all();
    expect(rows).toEqual([{ email: 'alice@example.com' }]);
  });
});

// ---------------------------------------------------------------------------
describe('並び替え・ページング', () => {
  test('orderBy + limit / offset', async () => {
    const rows = await db.orm.public.Post.orderBy((p) => p.title.asc()).offset(1).limit(1).select('title').all();
    expect(titles(rows)).toEqual([JSONB]);
  });

  test('to-one リレーションの値で並び替え（著者のメール降順 → タイトル昇順）', async () => {
    const rows = await db.orm.public.Post.orderBy([(p) => p.author.email.desc(), (p) => p.title.asc()])
      .select('title')
      .all();
    expect(titles(rows)).toEqual([BUN, JSONB, PRISMA]);
  });

  test('to-many リレーションの件数で並び替え（投稿の多い順）', async () => {
    const rows = await db.orm.public.User.orderBy((u) => u.posts.count().desc()).select('email').all();
    expect(rows.map((r) => r.email)).toEqual(['alice@example.com', 'bob@example.com']);
  });

  test('cursor で続きのページ', async () => {
    const byTitle = db.orm.public.Post.orderBy((p) => p.title.asc()).select('title');
    const page1 = await byTitle.limit(2).all();
    const page2 = await byTitle.cursor({ title: page1.at(-1)!.title }).limit(2).all();
    expect(titles(page1)).toEqual([BUN, JSONB]);
    expect(titles(page2)).toEqual([PRISMA]);
  });
});

// ---------------------------------------------------------------------------
describe('リレーションの読み込み（include）', () => {
  test('to-one: Post → author', async () => {
    const post = await db.orm.public.Post.where({ title: BUN })
      .select('title')
      .include('author', (a) => a.select('email'))
      .firstOrThrow();
    expect(post).toEqual({ title: BUN, author: { email: 'bob@example.com' } });
  });

  test('N:M: Post → tags（中間テーブルは自動でたどる）', async () => {
    const post = await db.orm.public.Post.where({ title: PRISMA })
      .include('tags', (t) => t.select('name').orderBy((t) => t.name.asc()))
      .select('title')
      .firstOrThrow();
    expect(post.tags).toEqual([{ name: 'prisma' }, { name: 'typescript' }]);
  });

  test('ネスト: User → posts → tags、枝ごとに並び替え・件数制限', async () => {
    const users = await db.orm.public.User.orderBy((u) => u.email.asc())
      .select('email')
      .include('posts', (p) =>
        p
          .select('title')
          .orderBy((p) => p.title.asc())
          .limit(1)
          .include('tags', (t) => t.select('name').orderBy((t) => t.name.asc())),
      )
      .all();
    expect(users).toEqual([
      { email: 'alice@example.com', posts: [{ title: JSONB, tags: [{ name: 'postgres' }, { name: 'prisma' }] }] },
      { email: 'bob@example.com', posts: [{ title: BUN, tags: [{ name: 'bun' }, { name: 'typescript' }] }] },
    ]);
  });

  test('include の中で集計（count など）すると、配列ではなく値になる', async () => {
    const users = await db.orm.public.User.orderBy((u) => u.email.asc())
      .select('email')
      .include('posts', (p) => p.count())
      .all();
    expect(users).toEqual([
      { email: 'alice@example.com', posts: 2 },
      { email: 'bob@example.com', posts: 1 },
    ]);
  });

  test('combine で 1 つのリレーションから複数のビュー', async () => {
    const alice = await db.orm.public.User.where({ email: 'alice@example.com' })
      .select('email')
      .include('posts', (p) =>
        p.combine({
          first: p.select('title').orderBy((x) => x.title.asc()).limit(1),
          total: p.count(),
        }),
      )
      .firstOrThrow();
    expect(alice.posts).toEqual({ first: [{ title: JSONB }], total: 2 });
  });
});

// ---------------------------------------------------------------------------
describe('集計（aggregate / groupBy）', () => {
  test('aggregate', async () => {
    const result = await db.orm.public.Post.aggregate((a) => ({
      count: a.count(),
      firstTitle: a.min('title'),
      lastTitle: a.max('title'),
    }));
    expect(result).toEqual({ count: 3, firstTitle: BUN, lastTitle: PRISMA });
  });

  test('groupBy + having（著者ごとの投稿数、2 件以上）', async () => {
    const alice = await db.orm.public.User.where({ email: 'alice@example.com' }).firstOrThrow();
    const rows = await db.orm.public.Post.groupBy('authorId')
      .having((h) => h.count().gte(2))
      .aggregate((a) => ({ posts: a.count() }));
    expect(rows).toEqual([{ authorId: alice.id, posts: 2 }]);
  });
});

// ---------------------------------------------------------------------------
describe('jsonb（value object）', () => {
  test('型付きのオブジェクトとして読める', async () => {
    const alice = await db.orm.public.User.where({ email: 'alice@example.com' }).select('metadata').firstOrThrow();
    expect(alice.metadata.theme).toBe('dark');
    expect(alice.metadata.newsletter).toBe(true);

    const bob = await db.orm.public.User.where({ email: 'bob@example.com' }).select('metadata').firstOrThrow();
    // DB のデフォルト値 {} がそのまま返る。
    // 注意: 型では各キーが必ずある（値は null 可）ことになっているが、実際はキーが無い（undefined）
    expect(bob.metadata as unknown).toEqual({});
    expect(bob.metadata.theme).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
describe('SQL ビルダー（db.sql.<schema>.<table>）', () => {
  test('JOIN（plan を組み立てて db.query で実行）', async () => {
    const plan = db.sql.public.Post.as('p')
      .innerJoin(db.sql.public.User.as('u'), (f, fns) => fns.eq(f.p.authorId, f.u.id))
      .select((f) => ({ title: f.p.title, author: f.u.email }))
      .orderBy((f) => f.p.title, { direction: 'asc' })
      .build();
    expect(await db.query(plan)).toEqual([
      { title: BUN, author: 'bob@example.com' },
      { title: JSONB, author: 'alice@example.com' },
      { title: PRISMA, author: 'alice@example.com' },
    ]);
  });

  test('計算列（fns.raw に codec を指定）', async () => {
    const plan = db.sql.public.Post.select('title')
      .select('upper', (f, fns) => fns.raw`upper(${f.title})`.returns('pg/text@1'))
      .where((f, fns) => fns.eq(f.title, BUN))
      .build();
    expect(await db.query(plan)).toEqual([{ title: BUN, upper: 'BUN で TYPESCRIPT を直接実行する' }]);
  });
});

// ---------------------------------------------------------------------------
describe('生 SQL（db.raw.sql）', () => {
  test('ウィンドウ関数。returnsRow で列の codec を宣言する（int8 は bigint で返る）', async () => {
    const plan = db.raw.sql`
      SELECT p."title", row_number() OVER (PARTITION BY p."authorId" ORDER BY p."title") AS "nth"
      FROM "public"."Post" p
      ORDER BY p."title"
    `
      .returnsRow({ title: 'pg/text@1', nth: 'pg/int8@1' })
      .build();
    expect(await db.query(plan)).toEqual([
      { title: BUN, nth: 1n },
      { title: JSONB, nth: 1n },
      { title: PRISMA, nth: 2n },
    ]);
  });
});

// ---------------------------------------------------------------------------
describe('実行される SQL を見る（toSql）', () => {
  test('include は json_agg のサブクエリ、N:M の some は EXISTS になる', () => {
    const { sql, params } = db.toSql(
      db.orm.public.Post.where((p) => p.tags.some((t) => t.name.eq('prisma')))
        .select('title')
        .include('tags', (t) => t.select('name'))
        .prepared.all().plan,
    );
    expect(sql).toContain('json_agg');
    expect(sql).toContain('EXISTS');
    expect(sql).toContain('"PostTag"');
    expect(params).toEqual(['prisma']);
  });
});

// ---------------------------------------------------------------------------
describe('結果の型を名前で扱う', () => {
  // モデル全体（リレーション込み）/ スカラー列だけ
  type User = Models.public_User;
  type UserRow = Scalars<User>;
  // API レスポンスの型をモデルから宣言（email を除き、posts は id と title だけ）
  type UserResponse = Shape<User, { '-': 'email'; posts: { '+': 'id' | 'title' } }>;
  // クエリから結果の型を取り出す
  const postsWithTags = () => db.orm.public.Post.select('title').include('tags', (t) => t.select('name'));
  type PostWithTags = ResultType<ReturnType<typeof postsWithTags>>;

  test('Scalars / Shape / ResultType', async () => {
    const row: UserRow = await db.orm.public.User.where({ email: 'bob@example.com' }).firstOrThrow();

    const res: UserResponse = await db.orm.public.User.where({ email: 'bob@example.com' })
      .select('id', 'username', 'name', 'metadata', 'createdAt', 'updatedAt')
      .include('posts', (p) => p.select('id', 'title'))
      .firstOrThrow();

    const posts: PostWithTags[] = await postsWithTags().all();

    expect(row.email).toBe('bob@example.com');
    expect(res.posts.map((p) => p.title)).toEqual([BUN]);
    expect(posts).toHaveLength(3);
  });
});
