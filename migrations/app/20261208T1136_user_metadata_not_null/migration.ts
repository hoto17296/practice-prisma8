#!/usr/bin/env -S bun
import type { Contract as End } from '../../snapshots/b4fd747a2ff429ce70f8796d7503953abe599a2428b9ccb3581356bb3469183e/contract';
import endContract from '../../snapshots/b4fd747a2ff429ce70f8796d7503953abe599a2428b9ccb3581356bb3469183e/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/c0ff126d13d2b0d659349875cbaadd23667a4f9805f9bf499797eb4a6ba31ab7/contract';
import startContract from '../../snapshots/c0ff126d13d2b0d659349875cbaadd23667a4f9805f9bf499797eb4a6ba31ab7/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  col,
  lit,
  sql,
} from '@prisma/orm-postgres/migration';
import postgres from '@prisma/orm-postgres/runtime';
import { contractFromJson } from '@prisma/orm-postgres/static';

// end contract 上の型付き SQL ビルダー（遅延接続なのでここでは接続しない）
const { sql: db, contract } = postgres({ contract: contractFromJson<End>(endContract) });

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.dropCheckConstraint({
        schema: 'public',
        table: 'User',
        constraint: 'User_metadata_shape_8174cce7',
      }),
      this.dataTransform(contract, 'handle-nulls-User-metadata', {
        backfillsColumn: { schema: 'public', table: 'User', column: 'metadata' },
        // NULL の行が残っていれば「作業あり」
        check: () => db.public.User.select('id').where((f, fns) => fns.eq(f.metadata, null)).limit(1),
        // NULL を空オブジェクトで埋める
        run: () => db.public.User.update({ metadata: {} }).where((f, fns) => fns.eq(f.metadata, null)),
      }),
      this.setNotNull({ schema: 'public', table: 'User', column: 'metadata' }),
      this.setDefault({
        schema: 'public',
        table: 'User',
        column: col('metadata', 'jsonb', { default: lit({}), codecRef: { codecId: 'pg/jsonb@1' } }),
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'User',
        constraint: 'User_metadata_shape_34b34cf0',
        expression: sql`jsonb_path_match("metadata", 'strict $.type() == "object" && !exists($.keyvalue() ? (@.key == "lastLoginIp" && !(@.value.type() == "null" || (@.value.type() == "string")))) && !exists($.keyvalue() ? (@.key == "locale" && !(@.value.type() == "null" || (@.value.type() == "string")))) && !exists($.keyvalue() ? (@.key == "newsletter" && !(@.value.type() == "null" || (@.value.type() == "boolean")))) && !exists($.keyvalue() ? (@.key == "theme" && !(@.value.type() == "null" || (@.value.type() == "string")))) && !exists($.keyvalue() ? (@.key != "lastLoginIp" && @.key != "locale" && @.key != "newsletter" && @.key != "theme"))') IS TRUE`,
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
