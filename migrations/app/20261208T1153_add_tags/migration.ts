#!/usr/bin/env -S bun
import type { Contract as End } from '../../snapshots/3c841022eef2272e85a8448362b8053e12674a2cd3edc8f4590a1a7fcd6d4e71/contract';
import endContract from '../../snapshots/3c841022eef2272e85a8448362b8053e12674a2cd3edc8f4590a1a7fcd6d4e71/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/b4fd747a2ff429ce70f8796d7503953abe599a2428b9ccb3581356bb3469183e/contract';
import startContract from '../../snapshots/b4fd747a2ff429ce70f8796d7503953abe599a2428b9ccb3581356bb3469183e/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, primaryKey } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createTable({
        schema: 'public',
        table: 'PostTag',
        columns: [
          col('postId', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('tagId', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [primaryKey(['postId', 'tagId'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'Tag',
        columns: [
          col('id', 'SERIAL', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.addUnique({
        schema: 'public',
        table: 'Tag',
        constraint: 'Tag_name_key',
        columns: ['name'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'PostTag',
        index: 'PostTag_tagId_idx_86854244',
        columns: ['tagId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'PostTag',
        foreignKey: {
          name: 'PostTag_tagId_fkey',
          columns: ['tagId'],
          references: { schema: 'public', table: 'Tag', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'PostTag',
        foreignKey: {
          name: 'PostTag_postId_fkey',
          columns: ['postId'],
          references: { schema: 'public', table: 'Post', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
