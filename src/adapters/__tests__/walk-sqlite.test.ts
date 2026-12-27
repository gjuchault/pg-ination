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
});
