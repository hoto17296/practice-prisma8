// 初期データの投入スクリプト（何度実行しても同じ状態になる）
// 実行: bun run db:seed（テストからは seed(db) を呼ぶ）
import type { UserMetadataInput } from './contract.d';
import { db } from './db';

// value object の任意メンバーは ORM の入力型ではキー必須（値は null 可）
const users: { email: string; username: string; name: string; metadata?: UserMetadataInput }[] = [
  {
    email: 'alice@example.com',
    username: 'alice',
    name: 'Alice',
    metadata: { theme: 'dark', locale: 'ja-JP', newsletter: true, lastLoginIp: null },
  },
  {
    // metadata を省略 → DB のデフォルト値 {} が入る
    email: 'bob@example.com',
    username: 'bob',
    name: 'Bob',
  },
];

const tags = ['prisma', 'typescript', 'postgres', 'bun'];

const posts = [
  {
    author: 'alice@example.com',
    title: 'Prisma 8 を試してみた',
    content: 'コントラクト中心の新しい Prisma を触ってみました。',
    tags: ['prisma', 'typescript'],
  },
  {
    author: 'alice@example.com',
    title: 'Postgres の jsonb に型を付ける',
    content: 'value object を使うと jsonb の形を CHECK 制約で守れます。',
    tags: ['prisma', 'postgres'],
  },
  {
    author: 'bob@example.com',
    title: 'Bun で TypeScript を直接実行する',
    content: null,
    tags: ['bun', 'typescript'],
  },
];

export async function seed(client: typeof db) {
  await client.transaction(async (tx) => {
    // User: email で upsert（既存なら内容を更新）
    const userIds = new Map<string, number>();
    for (const { email, ...rest } of users) {
      const user = await tx.orm.public.User.upsert({
        create: { email, ...rest },
        update: rest,
        conflictOn: { email },
      });
      userIds.set(email, user.id);
    }

    // Tag: name で upsert（既存ならそのまま）
    const tagIds = new Map<string, number>();
    for (const name of tags) {
      const tag = await tx.orm.public.Tag.upsert({
        create: { name },
        update: {},
        conflictOn: { name },
      });
      tagIds.set(name, tag.id);
    }

    // Post: ユニークキーがないので「同じ著者・同じタイトル」が無いときだけ作成
    for (const post of posts) {
      const authorId = userIds.get(post.author)!;
      const exists = await tx.orm.public.Post.where({ authorId, title: post.title }).first();
      if (exists) continue;

      await tx.orm.public.Post.create({
        title: post.title,
        content: post.content,
        authorId,
        tags: (t) => t.connect(post.tags.map((name) => ({ id: tagIds.get(name)! }))),
      });
    }
  });
}

// bun src/prisma/seed.ts として直接実行されたときだけ投入して終了する
if (import.meta.main) {
  await seed(db);

  // 件数は aggregate で数える（collection に count() 終端は無い）
  const summary = {
    users: (await db.orm.public.User.aggregate((a) => ({ n: a.count() }))).n,
    tags: (await db.orm.public.Tag.aggregate((a) => ({ n: a.count() }))).n,
    posts: (await db.orm.public.Post.aggregate((a) => ({ n: a.count() }))).n,
  };
  console.log('Seeded:', summary);

  await db.close();
}
