import { deepEqual } from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { Client } from "pg";
import { paginate } from "../../paginate.ts";
import { pgAdapter } from "../pg.ts";
import { sharedCases, uuid, type WalkCase, walk } from "./walk.ts";

// biome-ignore lint/complexity/useLiteralKeys: noPropertyAccessFromIndexSignature
const dbUrl = process.env["DB_URL"];

if (dbUrl === undefined) {
	throw new Error("DB_URL is not set");
}

const cases: WalkCase[] = [
	...sharedCases,
	{
		name: "uuid column",
		columnType: "uuid",
		values: [`'${uuid(3)}'`, "null", `'${uuid(1)}'`, `'${uuid(2)}'`],
	},
	{
		name: "timestamptz with nulls, before 1970 and microseconds",
		columnType: "timestamptz",
		type: "timestamp",
		values: [
			"null",
			"'1960-01-01Z'",
			"'2025-01-01 00:00:00.000002Z'",
			"'2025-01-01 00:00:00.000001Z'",
			"null",
		],
	},
	{
		name: "timestamptz over a daylight saving change",
		columnType: "timestamptz",
		type: "timestamp",
		values: [
			"'2025-10-26 01:10:00Z'",
			"'2025-10-26 00:50:00Z'",
			"'2025-10-26 01:20:00Z'",
		],
	},
	{
		name: "timestamp without time zone",
		columnType: "timestamp",
		type: "timestamp",
		values: [
			"'2025-10-26 02:50:00'",
			"'2025-10-26 02:10:00'",
			"null",
			"'2025-03-30 02:30:00'",
		],
	},
	{
		name: "enum",
		columnType: "walk_status",
		values: ["'open'", "null", "'closed'", "'open'"],
	},
	{
		name: "case insensitive collation",
		columnType: `text collate "en-x-icu"`,
		values: ["'b'", "'A'", "'a'", "'B'"],
	},
];

await describe("walking whole tables with postgres", async () => {
	const client = new Client({ connectionString: dbUrl });

	before(async () => {
		await client.connect();
		// every statement must see the same temporary tables and time zone
		await client.query("set search_path to pg_temp, public");
		await client.query("set timezone to 'Europe/Paris'");
		await client.query(
			"create type pg_temp.walk_status as enum ('open', 'closed')",
		);
	});

	after(async () => {
		await client.end();
	});

	for (const testCase of cases) {
		for (const order of ["asc", "desc"] as const) {
			for (const limit of [1, 2, 3]) {
				await it(`${testCase.name}, ${order}, pages of ${limit}`, async () => {
					await walk({
						dialect: "postgres",
						testCase,
						order,
						limit,
						execute: async (query) => (await client.query(query)).rows,
						fetchPage: async (options) => {
							const fragments = pgAdapter(options, paginate(options));
							const { rows } = await client.query(`
								select
									"id",
									${fragments.cursor} as "cursor",
									${fragments.hasNextPage} as "hasNextPage",
									${fragments.hasPreviousPage} as "hasPreviousPage"
								from "walk"
								where ${fragments.filter}
								order by ${fragments.order}
								limit ${limit}
							`);
							return rows;
						},
					});
				});
			}
		}
	}

	// the subqueries of the page flags must keep seeing the current row
	for (const tableName of [
		"subquery",
		"other_rows",
		"i",
		"public.walk_schema",
	]) {
		await it(`paginates a table named ${tableName}`, async () => {
			const table = tableName
				.split(".")
				.map((part) => `"${part}"`)
				.join(".");
			await client.query(`drop table if exists ${table}`);
			await client.query(`create table ${table} ("id" integer primary key)`);
			await client.query(`insert into ${table} values (1), (2), (3)`);

			const options = { tableName };
			const fragments = pgAdapter(options, paginate(options));
			const { rows } = await client.query(`
				select
					"id",
					${fragments.hasNextPage} as "hasNextPage",
					${fragments.hasPreviousPage} as "hasPreviousPage"
				from ${table}
				where ${fragments.filter}
				order by ${fragments.order}
			`);
			await client.query(`drop table ${table}`);

			deepEqual(rows, [
				{ id: 3, hasNextPage: true, hasPreviousPage: false },
				{ id: 2, hasNextPage: true, hasPreviousPage: true },
				{ id: 1, hasNextPage: false, hasPreviousPage: true },
			]);
		});
	}

	// the README asks to paginate a subquery to combine it with other conditions
	await it("paginates a filtered subquery", async () => {
		await client.query(
			`create temporary table "users" ("id" integer primary key, "tenant" text)`,
		);
		await client.query(
			`insert into "users" values (1, 'B'), (2, 'A'), (3, 'B'), (4, 'A')`,
		);

		const options = { tableName: "tenant_users" };
		const fragments = pgAdapter(options, paginate(options));
		const { rows } = await client.query(`
			with "tenant_users" as (select * from "users" where "tenant" = 'A')
			select
				"id",
				${fragments.hasNextPage} as "hasNextPage",
				${fragments.hasPreviousPage} as "hasPreviousPage"
			from "tenant_users"
			where ${fragments.filter}
			order by ${fragments.order}
		`);

		deepEqual(rows, [
			{ id: 4, hasNextPage: true, hasPreviousPage: false },
			{ id: 2, hasNextPage: false, hasPreviousPage: true },
		]);
	});
});
