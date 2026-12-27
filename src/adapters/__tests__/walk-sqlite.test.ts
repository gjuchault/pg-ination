import { deepEqual } from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { describe, it } from "node:test";
import { paginate } from "../../paginate.ts";
import { sqliteAdapter } from "../sqlite.ts";
import { sharedCases, type WalkCase, type WalkRow, walk } from "./walk.ts";

const cases: WalkCase[] = [
	...sharedCases,
	{
		name: "nocase collation",
		columnType: "text collate nocase",
		values: ["'a'", "'B'", "'A'", "null", "'c'"],
	},
	{
		name: "numbers in a column without affinity",
		columnType: "",
		type: "numeric",
		values: ["100", "9", "null", "20.5", "1"],
	},
	{
		name: "every type in the same column",
		columnType: "",
		values: ["'10'", "9", "x'41'", "null", "2.5", "'9'", "x''", "10", "''"],
	},
	{
		name: "texts looking like typed cursors, or with a null byte",
		columnType: "text",
		values: ["'~i1'", "'~'", "'~t~x41'", "char(97, 0, 98)", "'a'", "'~u00'"],
	},
	{
		name: "largest integers",
		columnType: "integer",
		values: ["9223372036854775807", "-9223372036854775807 - 1", "0"],
	},
	{
		name: "infinity",
		columnType: "real",
		values: ["9e999", "-9e999", "1.5", "3"],
	},
];

await describe("walking whole tables with sqlite", async () => {
	const database = new DatabaseSync(":memory:");
	const all = (query: string) => {
		const statement = database.prepare(query);
		statement.setReadBigInts(true);
		return statement.all();
	};

	for (const testCase of cases) {
		for (const order of ["asc", "desc"] as const) {
			for (const limit of [1, 2, 3]) {
				await it(`${testCase.name}, ${order}, pages of ${limit}`, async () => {
					await walk({
						dialect: "sqlite",
						testCase,
						order,
						limit,
						execute: async (query) => all(query),
						fetchPage: async (options) => {
							const fragments = sqliteAdapter(options, paginate(options));
							return all(`
								select
									"id",
									${fragments.cursor} as "cursor",
									${fragments.hasNextPage} as "hasNextPage",
									${fragments.hasPreviousPage} as "hasPreviousPage"
								from "walk"
								where ${fragments.filter}
								order by ${fragments.order}
								limit ${limit}
							`) as unknown as WalkRow[];
						},
					});
				});
			}
		}
	}

	// computed ids have no affinity: sqlite does not convert what they are compared to
	for (const { name, ids, order } of [
		{
			name: "blob",
			ids: "select x'41' id union select x'42' union select x'43'",
		},
		{
			name: "computed integer",
			ids: "select 2 id union select 3 union select 12",
		},
		{
			name: "computed real",
			ids: "select 2.5 id union select 3.5 union select 12.5",
		},
		{
			name: "computed text",
			ids: "select '' id union select '~i1' union select 'a'",
		},
	].flatMap((ids) => [
		{ ...ids, order: undefined },
		{ ...ids, order: "asc" as const },
		{ ...ids, order: "desc" as const },
	])) {
		await it(`${name} ids, ordering ${order}`, () => {
			const orderBy = order === undefined ? undefined : { column: "v", order };
			const query = (rest: string) =>
				all(`with "ids" as (select id, 1 as v from (${ids})) ${rest}`);
			const expected = query(
				`select hex(id) as id from "ids" order by "ids".id ${order ?? "desc"}`,
			).map(({ id }) => id);

			const seen: unknown[] = [];
			let pagination: { after: string } | undefined;
			for (let page = 0; page < expected.length; page += 1) {
				const options = { tableName: "ids", orderBy, pagination };
				const fragments = sqliteAdapter(options, paginate(options));
				const [row] = query(`
					select hex(id) as id, ${fragments.cursor} as "cursor"
					from "ids"
					where ${fragments.filter}
					order by ${fragments.order}
					limit 1
				`);
				const { id, cursor } = row ?? {};
				seen.push(id);
				pagination = { after: String(cursor) };
			}

			deepEqual(seen, expected);
		});
	}

	await it("still reads the cursors of version 3.0.0", () => {
		for (const { cursor, type } of [
			{ cursor: '["2","1"]', type: undefined },
			{ cursor: '["2","1"]', type: "numeric" as const },
		]) {
			const options = {
				tableName: "legacy",
				orderBy: { column: "v", order: "asc" as const, type },
				pagination: { after: cursor },
			};
			const { filter } = sqliteAdapter(options, paginate(options));
			database.exec(
				"create table if not exists legacy (id integer primary key, v integer)",
			);
			database.exec("insert or ignore into legacy values (1, 2), (2, 10)");

			deepEqual(
				all(`select id from legacy where ${filter}`).map(({ id }) => id),
				[2n],
			);
		}
	});

	await it("never reads a forged type as sql", () => {
		for (const cursor of ["~i1 or 1=1", "~r1.0 or 1", "~x41' or '1", "~u4"]) {
			const options = { tableName: "t", pagination: { after: cursor } };

			deepEqual(
				sqliteAdapter(options, paginate(options)).filter,
				`("t"."id") < ('${cursor.replaceAll("'", "''")}')`,
			);
		}
	});
});
