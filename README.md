# pg-ination

![NPM](https://img.shields.io/npm/l/pg-ination)
![NPM](https://img.shields.io/npm/v/pg-ination)
![GitHub Workflow Status](https://github.com/gjuchault/pg-ination/actions/workflows/pg-ination.yml/badge.svg?branch=main)

A utility to have arbitrary ordering with cursor based pagination, as well as next and previous page checks

- [Options](#options)
- [Adapter result](#adapter-result)
- [Usage](#usage)
- [node-postgres](#node-postgres)
- [bun.sh](#bunsh)
- [slonik](#slonik)
- [postgres](#postgres)
- [drizzle](#drizzle)
- [sqlite](#sqlite)
- [Subquery pattern](#subquery-pattern)
- [Nulls](#nulls)
- [Security](#security)
- [Invalid input](#invalid-input)
- [Performance](#performance)
- [Session settings](#session-settings)
- [Migrating from version 2](#migrating-from-version-2)

**Limitations**:

- You must have a unique, always-increasing `id` field (eg. UUIDv7)
- `tableName` must be exactly what you paginate: `hasNextPage` and `hasPreviousPage` look at all of its rows. To sort by a field that does not come directly from the table, **or to add your own conditions** (eg. `where "tenant_id" = 1`), [paginate a subquery](#subquery-pattern)
- The table can not be aliased (eg. `from "users" as "u"`)
- With sqlite, numbers below 1e-80 or above 1e+115 can not be used as cursors, as sqlite does not read them back exactly

## Options

```ts
interface PaginateOptions {
  /**
   * the table where your data lives
   */
  tableName: string;
  /**
   * the user cursor input, can be either after, before or undefined
   */
  pagination?: { after: string } | { before: string } | undefined;
  /**
   * the user ordering input, can be either column and order or undefined
   */
  orderBy?:
    | {
        column: string;
        order: "asc" | "desc";
        /**
         * @deprecated it is not needed anymore, as values are compared with the type of the column
         */
        type?: "numeric" | "timestamp" | "text" | undefined;
        /**
         * set it to `false` when the column can not be null, so that an index on `(column, id)` can be fully used.
         * Rows having a null would be skipped. Defaults to `true`
         */
        nullable?: boolean | undefined;
      }
    | undefined;
}
```

## Adapter result

```ts
interface AdapterResult<Fragment> {
  /**
   * the cursor fragment (eg. `select ${cursor} as cursor`)
   */
  cursor: Fragment;
  /**
   * the filter fragment (eg. `where ${filter}`)
   */
  filter: Fragment;
  /**
   * the order fragment (eg. `order by ${order}`)
   */
  order: Fragment;
  /**
   * the hasNextPage fragment (eg. `select ${hasNextPage} as "hasNextPage"`)
   */
  hasNextPage: Fragment;
  /**
   * the hasPreviousPage fragment (eg. `select ${hasPreviousPage} as "hasPreviousPage"`)
   */
  hasPreviousPage: Fragment;
}
```

## Usage

```ts
// create search params
function paginate(options: PaginateOptions): PaginateResult;

// convert search params into SQL fragments with `pgAdapter`, `bunAdapter`, etc.
function adapter(
  options: PaginateOptions,
  result: PaginateResult
): AdapterResult;

// puts the rows back in the requested order, given the same options as `paginate`
function toSorted<T>(rows: T[], options: PaginateOptions): T[];
```

### node-postgres

```ts
import { Client } from "pg";
import { paginate, type PaginateOptions, toSorted } from "pg-ination";
import { pgAdapter } from "pg-ination/adapters/pg";

const options: PaginateOptions = {
  tableName: "users",
  orderBy: { column: "name", order: "desc" },
};
const fragments = pgAdapter(options, paginate(options));

const client = new Client(process.env["DB_URI"]);
await client.connect();

// Fragments are escaped already
const { rows } = await client.query(`
  select
    "id",
    ${fragments.cursor} as "cursor",
    ${fragments.hasNextPage} as "hasNextPage",
    ${fragments.hasPreviousPage} as "hasPreviousPage"
  from "users"
  where ${fragments.filter}
  order by ${fragments.order}
  limit 3
`);

// the query returns rows backwards when using a `before` cursor
// hence you should always call `toSorted()` with the same options as `paginate()`
const users = toSorted(rows, options);

// use with { after: nextPageCursor }
const nextPageCursor = users.at(-1)?.cursor;
// use with { before: previousPageCursor }
const previousPageCursor = users.at(0)?.cursor;
```

### bun.sh

```ts
import { SQL } from "bun";
import { paginate, type PaginateOptions, toSorted } from "pg-ination";
import { bunAdapter } from "pg-ination/adapters/bun";

const options: PaginateOptions = {
  tableName: "users",
  orderBy: { column: "name", order: "desc" },
};
const fragments = bunAdapter(options, paginate(options));

const sql = new SQL(process.env["DB_URI"]);

// Fragments are escaped already
const rows = await sql`
  select
    "id",
    ${fragments.cursor} as "cursor",
    ${fragments.hasNextPage} as "hasNextPage",
    ${fragments.hasPreviousPage} as "hasPreviousPage"
  from "users"
  where ${fragments.filter}
  order by ${fragments.order}
  limit 3
`;

// the query returns rows backwards when using a `before` cursor
// hence you should always call `toSorted()` with the same options as `paginate()`
const users = toSorted(rows, options);

// use with { after: nextPageCursor }
const nextPageCursor = users.at(-1)?.cursor;
// use with { before: previousPageCursor }
const previousPageCursor = users.at(0)?.cursor;
```

### slonik

```ts
import { createPool, sql } from "slonik";
import { paginate, type PaginateOptions, toSorted } from "pg-ination";
import { slonikAdapter } from "pg-ination/adapters/slonik";

const options: PaginateOptions = {
  tableName: "users",
  orderBy: { column: "name", order: "desc" },
};
const fragments = slonikAdapter(options, paginate(options));

const pool = await createPool(process.env["DB_URI"]);

// Fragments are escaped already
const rows = await pool.any(sql.unsafe`
  select
    "id",
    ${fragments.cursor} as "cursor",
    ${fragments.hasNextPage} as "hasNextPage",
    ${fragments.hasPreviousPage} as "hasPreviousPage"
  from "users"
  where ${fragments.filter}
  order by ${fragments.order}
  limit 3
`);

// the query returns rows backwards when using a `before` cursor
// hence you should always call `toSorted()` with the same options as `paginate()`
const users = toSorted(rows, options);

// use with { after: nextPageCursor }
const nextPageCursor = users.at(-1)?.cursor;
// use with { before: previousPageCursor }
const previousPageCursor = users.at(0)?.cursor;
```

### postgres

```ts
import postgres from "postgres";
import { paginate, type PaginateOptions, toSorted } from "pg-ination";
import { postgresAdapter } from "pg-ination/adapters/postgres";

const options: PaginateOptions = {
  tableName: "users",
  orderBy: { column: "name", order: "desc" },
};
const fragments = postgresAdapter(options, paginate(options));

const sql = postgres(process.env["DB_URI"]);

// Fragments are escaped already
const rows = await sql`
  select
    "id",
    ${fragments.cursor} as "cursor",
    ${fragments.hasNextPage} as "hasNextPage",
    ${fragments.hasPreviousPage} as "hasPreviousPage"
  from "users"
  where ${fragments.filter}
  order by ${fragments.order}
  limit 3
`;

// the query returns rows backwards when using a `before` cursor
// hence you should always call `toSorted()` with the same options as `paginate()`
const users = toSorted(rows, options);

// use with { after: nextPageCursor }
const nextPageCursor = users.at(-1)?.cursor;
// use with { before: previousPageCursor }
const previousPageCursor = users.at(0)?.cursor;
```

### drizzle

```ts
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { paginate, type PaginateOptions, toSorted } from "pg-ination";
import { drizzleAdapter } from "pg-ination/adapters/drizzle";

const options: PaginateOptions = {
  tableName: "users",
  orderBy: { column: "name", order: "desc" },
};
const fragments = drizzleAdapter(options, paginate(options));

const pool = new Pool({ connectionString: process.env["DB_URI"] });
const db = drizzle(pool);

// Fragments are escaped already
const { rows } = await db.execute(sql`
  select
    "id",
    ${fragments.cursor} as "cursor",
    ${fragments.hasNextPage} as "hasNextPage",
    ${fragments.hasPreviousPage} as "hasPreviousPage"
  from "users"
  where ${fragments.filter}
  order by ${fragments.order}
  limit 3
`);

// the query returns rows backwards when using a `before` cursor
// hence you should always call `toSorted()` with the same options as `paginate()`
const users = toSorted(rows, options);

// use with { after: nextPageCursor }
const nextPageCursor = users.at(-1)?.cursor;
// use with { before: previousPageCursor }
const previousPageCursor = users.at(0)?.cursor;
```

### sqlite

```ts
import { DatabaseSync } from "node:sqlite";
import { paginate, type PaginateOptions, toSorted } from "pg-ination";
import { sqliteAdapter } from "pg-ination/adapters/sqlite";

const options: PaginateOptions = {
  tableName: "users",
  orderBy: { column: "name", order: "desc" },
};
const fragments = sqliteAdapter(options, paginate(options));

const database = new DatabaseSync("database.sqlite");

// Fragments are escaped already
// sqlite has no booleans: hasNextPage and hasPreviousPage are 0 or 1
const rows = database
  .prepare(
    `
      select
        "id",
        ${fragments.cursor} as "cursor",
        ${fragments.hasNextPage} as "hasNextPage",
        ${fragments.hasPreviousPage} as "hasPreviousPage"
      from "users"
      where ${fragments.filter}
      order by ${fragments.order}
      limit 3
    `
  )
  .all();

// the query returns rows backwards when using a `before` cursor
// hence you should always call `toSorted()` with the same options as `paginate()`
const users = toSorted(rows, options);

// use with { after: nextPageCursor }
const nextPageCursor = users.at(-1)?.cursor;
// use with { before: previousPageCursor }
const previousPageCursor = users.at(0)?.cursor;
```

### Subquery pattern

Use it to sort by a computed or joined field, or to add your own conditions. `not materialized` is for postgres, [to use indexes](#performance). Conditions must go inside of the subquery, otherwise `hasNextPage` and `hasPreviousPage` would take excluded rows into account.

```ts
const paginateOptions: PaginateOptions = {
  tableName: "table_sq",
  pagination,
  orderBy: { column: "foo", order: "asc", type: "numeric" },
};
const paginateResult = paginate(paginateOptions);
const adapterResult = xAdapter(paginateOptions, paginateResult);

const result = await query(sql`
  with "table_sq" as not materialized (
    select
      "table"."id",
      "table"."name",
      "table"."created_at",
      "joined_table"."foo"
    from "table"
    left join "joined_table"
      on "joined_table"."table_id" = "table"."id"
    where "table"."tenant_id" = 1
  )
  select
    *,
    ${adapterResult.cursor} as "cursor",
    ${adapterResult.hasNextPage} as "hasNextPage",
    ${adapterResult.hasPreviousPage} as "hasPreviousPage"
  from "table_sq"
  where ${adapterResult.filter}
  order by ${adapterResult.order}
  limit 5
`);
```

## Nulls

Nulls are sorted like the database does by default: postgres considers them larger than any other value (last when ascending), sqlite smaller (first when ascending).

## Security

Fragments are escaped, but `orderBy.column` decides which column is read, and cursors hold its value in clear. If it comes from the user, only accept columns they are allowed to see:

```ts
const sortableColumns = ["name", "created_at"];

if (!sortableColumns.includes(column)) {
  throw new Error("Can not sort by this column");
}
```

## Invalid input

`paginate()` throws a `PaginationInputError` when given a malformed cursor or invalid options, which you can turn into a 400 response. A well-formed cursor may still be rejected by postgres if its values do not fit the type of the columns (eg. `after: "foo"` with a uuid).

Cursors are opaque strings: do not build or parse them. Remember to encode them in URLs.

## Performance

- Create an index on `("column", "id")`. Without it, the whole table has to be sorted for the page, and once more for each of `hasNextPage` and `hasPreviousPage`
- If the column can not be null, also pass `nullable: false` in `orderBy`: otherwise the query has to look for nulls too, which prevents postgres from jumping straight to the cursor in some directions
- With postgres, use `with "table_sq" as not materialized (...)` in the [subquery pattern](#subquery-pattern). The subquery is read several times, so postgres would otherwise compute all of its rows first, without using indexes
- Cursors are part of the text of queries. With the postgres and bun drivers, which prepare every query, disable it to avoid keeping one prepared statement per cursor: `postgres(url, { prepare: false })` or `new SQL(url, { prepare: false })`

## Session settings

With postgres, cursors hold values as text, so all the connections must share the same `DateStyle` and `TimeZone`. `DateStyle` should be `ISO`, and `extra_float_digits` positive when sorting by floats: these are the defaults.

## Migrating from version 2

- Cursors have a new format when using `orderBy`. The ones from version 2 are rejected with a `PaginationInputError`: start again from the first page
- `toSorted(rows, orderBy)` becomes `toSorted(rows, options)`, with the options given to `paginate()`. It must be given the rows in the order of the query
- `PaginateResult` has a new shape, and the `Filter` and `Order` types are gone. This only matters if you wrote your own adapter
- The cursor is always a string, even with integer ids
- Invalid options now throw instead of being ignored
- Drivers are optional peer dependencies: npm does not install them anymore, so make sure yours is in your dependencies

## Why is `toSorted()` needed?

When going backwards, keeping the initial order would mean selecting last rows.
Example:

```sql
-- first page: F, E
select name
from unnest(array['A', 'B', 'C', 'D', 'E', 'F']) as name
order by name DESC
limit 2;

-- second page: D, C
select name
from unnest(array['A', 'B', 'C', 'D', 'E', 'F']) as name
where name < 'E'
order by name DESC
limit 2;


-- third page: B, A
select name
from unnest(array['A', 'B', 'C', 'D', 'E', 'F']) as name
where name < 'C'
order by name DESC
limit 2;

-- now pressing back to second page, keeping the same order
-- this incorrectly returns F, E
select name
from unnest(array['A', 'B', 'C', 'D', 'E', 'F']) as name
where name > 'B'
order by name DESC
limit 2;

-- so instead we sort ascending since we're going backwards
-- this returns C, D which we can reverse to get D, C
select name
from unnest(array['A', 'B', 'C', 'D', 'E', 'F']) as name
where name > 'B'
order by name ASC
limit 2;
```
