import { SQL } from "bun";

import { type PaginateOptions, paginate } from "../../paginate.ts";
import { toSorted } from "../../sort.ts";
import { bunAdapter } from "../bun.ts";
import {
	pgCursor as cursor,
	goingBackwards,
	paginationTestData,
	paginationTestNullData,
} from "./helpers.ts";
import { adapterCases, walk } from "./walk.ts";

// biome-ignore lint/complexity/useLiteralKeys: noPropertyAccessFromIndexSignature
const dbUrl = process.env["DB_URL"];

if (dbUrl === undefined) {
	throw new Error("DB_URL is not set");
}

const { afterAll, beforeAll, describe, expect, test } = await import(
	"bun:test"
);

type QueryResult<ExtraField extends string | undefined> = {
	cursor: string;
	hasNextPage: boolean;
	hasPreviousPage: boolean;
} & { [Key in Exclude<ExtraField, undefined>]: string | null };

async function query<ExtraField extends string | undefined>({
	sql,
	options,
	extraField,
}: {
	sql: SQL;
	options: PaginateOptions;
	extraField?: ExtraField;
}): Promise<QueryResult<ExtraField>[]> {
	const result = paginate(options);
	const adapterResult = bunAdapter(options, result);

	const data = await sql`
			select
				${extraField !== undefined ? sql`${sql(extraField)},` : sql``}
				${adapterResult.cursor} as "cursor",
				${adapterResult.hasNextPage} as "hasNextPage",
				${adapterResult.hasPreviousPage} as "hasPreviousPage"
			from ${sql(options.tableName)}
			where ${adapterResult.filter}
			order by ${adapterResult.order}
			limit 3
		`;

	return data;
}

describe("bunAdapter", async () => {
	describe("given no ordering", () => {
		let sql: SQL;
		let tableName: string;

		beforeAll(async () => {
			sql = new SQL(dbUrl);
			tableName = "data-bun-no-ordering";
			await paginationTestData({
				sql: (query, ...args) => sql(query, ...args),
				tableName: sql(tableName),
			});
		});

		afterAll(async () => {
			await sql.close();
		});

		test("when called getting first page", async () => {
			const first3 = await query({
				options: {
					tableName,
					pagination: undefined,
					orderBy: undefined,
				},
				extraField: "id",
				sql,
			});

			expect(first3).toEqual([
				{
					id: "00000001-0000-0009-0000-000000000009",
					cursor: "00000001-0000-0009-0000-000000000009",
					hasNextPage: true,
					hasPreviousPage: false,
				},
				{
					id: "00000001-0000-0008-0000-000000000008",
					cursor: "00000001-0000-0008-0000-000000000008",
					hasNextPage: true,
					hasPreviousPage: true,
				},
				{
					id: "00000001-0000-0007-0000-000000000007",
					cursor: "00000001-0000-0007-0000-000000000007",
					hasNextPage: true,
					hasPreviousPage: true,
				},
			]);

			expect(toSorted(first3, {})).toEqual(first3);
		});

		test("when called getting second page", async () => {
			const next3 = await query({
				options: {
					tableName,
					pagination: { after: "00000001-0000-0007-0000-000000000007" },
					orderBy: undefined,
				},
				extraField: "id",
				sql,
			});

			expect(next3).toEqual([
				{
					id: "00000001-0000-0006-0000-000000000006",
					cursor: "00000001-0000-0006-0000-000000000006",
					hasNextPage: true,
					hasPreviousPage: true,
				},
				{
					id: "00000001-0000-0005-0000-000000000005",
					cursor: "00000001-0000-0005-0000-000000000005",
					hasNextPage: true,
					hasPreviousPage: true,
				},
				{
					id: "00000001-0000-0004-0000-000000000004",
					cursor: "00000001-0000-0004-0000-000000000004",
					hasNextPage: true,
					hasPreviousPage: true,
				},
			]);

			expect(toSorted(next3, {})).toEqual(next3);
		});

		test("when called getting back to first page", async () => {
			const first3 = await query({
				options: {
					tableName,
					pagination: undefined,
					orderBy: undefined,
				},
				extraField: "id",
				sql,
			});

			const prev3 = await query({
				options: {
					tableName,
					pagination: { before: "00000001-0000-0006-0000-000000000006" },
					orderBy: undefined,
				},
				extraField: "id",
				sql,
			});

			expect(prev3).toEqual(first3.toReversed());
			expect(toSorted(prev3, goingBackwards)).toEqual(first3);
		});

		// this test ensures the sorting is not inferring with the pagination
		// (ie. that by returning the first page because of the ordering hides
		// the fact that the previous page should be actually be done thanks to
		// before/after)
		test("when called getting back to middle page", async () => {
			const prev3 = await query({
				options: {
					tableName,
					pagination: { before: "00000001-0000-0005-0000-000000000005" },
					orderBy: undefined,
				},
				extraField: "id",
				sql,
			});

			expect(prev3).toEqual([
				{
					id: "00000001-0000-0006-0000-000000000006",
					cursor: "00000001-0000-0006-0000-000000000006",
					hasNextPage: true,
					hasPreviousPage: true,
				},
				{
					id: "00000001-0000-0007-0000-000000000007",
					cursor: "00000001-0000-0007-0000-000000000007",
					hasNextPage: true,
					hasPreviousPage: true,
				},
				{
					id: "00000001-0000-0008-0000-000000000008",
					cursor: "00000001-0000-0008-0000-000000000008",
					hasNextPage: true,
					hasPreviousPage: true,
				},
			]);
			expect(toSorted(prev3, goingBackwards)).toEqual([
				{
					id: "00000001-0000-0008-0000-000000000008",
					cursor: "00000001-0000-0008-0000-000000000008",
					hasNextPage: true,
					hasPreviousPage: true,
				},
				{
					id: "00000001-0000-0007-0000-000000000007",
					cursor: "00000001-0000-0007-0000-000000000007",
					hasNextPage: true,
					hasPreviousPage: true,
				},
				{
					id: "00000001-0000-0006-0000-000000000006",
					cursor: "00000001-0000-0006-0000-000000000006",
					hasNextPage: true,
					hasPreviousPage: true,
				},
			]);
		});

		test("when called getting the last page", async () => {
			const last3 = await query({
				options: {
					tableName,
					pagination: { after: "00000001-0000-0004-0000-000000000004" },
					orderBy: undefined,
				},
				extraField: "id",
				sql,
			});

			expect(last3).toEqual([
				{
					id: "00000001-0000-0003-0000-000000000003",
					cursor: "00000001-0000-0003-0000-000000000003",
					hasNextPage: true,
					hasPreviousPage: true,
				},
				{
					id: "00000001-0000-0002-0000-000000000002",
					cursor: "00000001-0000-0002-0000-000000000002",
					hasNextPage: true,
					hasPreviousPage: true,
				},
				{
					id: "00000001-0000-0001-0000-000000000001",
					cursor: "00000001-0000-0001-0000-000000000001",
					hasNextPage: false,
					hasPreviousPage: true,
				},
			]);
			expect(toSorted(last3, {})).toEqual(last3);
		});
	});

	describe("given arbitrary order, asc", () => {
		let sql: SQL;
		let tableName: string;

		beforeAll(async () => {
			sql = new SQL(dbUrl);
			tableName = "data-bun-arbitrary-ordering-asc";
			await paginationTestData({
				sql: (query, ...args) => sql(query, ...args),
				tableName: sql(tableName),
			});
		});

		afterAll(async () => {
			await sql.close();
		});

		test("when called getting first page", async () => {
			const first3 = await query({
				options: {
					tableName,
					pagination: undefined,
					orderBy: { column: "name", order: "asc" },
				},
				extraField: "name",
				sql,
			});

			expect(first3).toEqual([
				{
					name: "AAAA",
					cursor: cursor("AAAA", "00000001-0000-0001-0000-000000000001"),
					hasNextPage: true,
					hasPreviousPage: false,
				},
				{
					name: "BBBB",
					cursor: cursor("BBBB", "00000001-0000-0002-0000-000000000002"),
					hasNextPage: true,
					hasPreviousPage: true,
				},
				{
					name: "CCCC",
					cursor: cursor("CCCC", "00000001-0000-0003-0000-000000000003"),
					hasNextPage: true,
					hasPreviousPage: true,
				},
			]);
			expect(toSorted(first3, {})).toEqual(first3);
		});

		test("when called getting second page", async () => {
			const next3 = await query({
				options: {
					tableName,
					pagination: {
						after: cursor("CCCC", "00000001-0000-0003-0000-000000000003"),
					},
					orderBy: { column: "name", order: "asc" },
				},
				extraField: "name",
				sql,
			});

			expect(next3).toEqual([
				{
					name: "DDDD",
					cursor: cursor("DDDD", "00000001-0000-0004-0000-000000000004"),
					hasNextPage: true,
					hasPreviousPage: true,
				},
				{
					name: "EEEE",
					cursor: cursor("EEEE", "00000001-0000-0005-0000-000000000005"),
					hasNextPage: true,
					hasPreviousPage: true,
				},
				{
					name: "FFFF",
					cursor: cursor("FFFF", "00000001-0000-0006-0000-000000000006"),
					hasNextPage: true,
					hasPreviousPage: true,
				},
			]);
			expect(toSorted(next3, {})).toEqual(next3);
		});

		test("when called getting back to first page", async () => {
			const first3 = await query({
				options: {
					tableName,
					pagination: undefined,
					orderBy: { column: "name", order: "asc" },
				},
				extraField: "name",
				sql,
			});

			const prev3 = await query({
				options: {
					tableName,
					pagination: {
						before: cursor("DDDD", "00000001-0000-0004-0000-000000000004"),
					},
					orderBy: { column: "name", order: "asc" },
				},
				extraField: "name",
				sql,
			});

			expect(prev3).toEqual(first3.toReversed());
			expect(toSorted(prev3, goingBackwards)).toEqual(first3);
		});

		// this test ensures the sorting is not inferring with the pagination
		// (ie. that by returning the first page because of the ordering hides
		// the fact that the previous page should be actually be done thanks to
		// before/after)
		test("when called getting back to middle page", async () => {
			const prev3 = await query({
				options: {
					tableName,
					pagination: {
						before: cursor("EEEE", "00000001-0000-0005-0000-000000000005"),
					},
					orderBy: { column: "name", order: "asc" },
				},
				extraField: "name",
				sql,
			});

			expect(prev3).toEqual(
				[
					{
						name: "BBBB",
						cursor: cursor("BBBB", "00000001-0000-0002-0000-000000000002"),
						hasNextPage: true,
						hasPreviousPage: true,
					},
					{
						name: "CCCC",
						cursor: cursor("CCCC", "00000001-0000-0003-0000-000000000003"),
						hasNextPage: true,
						hasPreviousPage: true,
					},
					{
						name: "DDDD",
						cursor: cursor("DDDD", "00000001-0000-0004-0000-000000000004"),
						hasNextPage: true,
						hasPreviousPage: true,
					},
				].toReversed(),
			);
			expect(toSorted(prev3, goingBackwards)).toEqual([
				{
					name: "BBBB",
					cursor: cursor("BBBB", "00000001-0000-0002-0000-000000000002"),
					hasNextPage: true,
					hasPreviousPage: true,
				},
				{
					name: "CCCC",
					cursor: cursor("CCCC", "00000001-0000-0003-0000-000000000003"),
					hasNextPage: true,
					hasPreviousPage: true,
				},
				{
					name: "DDDD",
					cursor: cursor("DDDD", "00000001-0000-0004-0000-000000000004"),
					hasNextPage: true,
					hasPreviousPage: true,
				},
			]);
		});

		test("when called getting the last page", async () => {
			const last3 = await query({
				options: {
					tableName,
					pagination: {
						after: cursor("FFFF", "00000001-0000-0006-0000-000000000006"),
					},
					orderBy: { column: "name", order: "asc" },
				},
				extraField: "name",
				sql,
			});

			expect(last3).toEqual([
				{
					name: "GGGG",
					cursor: cursor("GGGG", "00000001-0000-0007-0000-000000000007"),
					hasNextPage: true,
					hasPreviousPage: true,
				},
				{
					name: "HHHH",
					cursor: cursor("HHHH", "00000001-0000-0008-0000-000000000008"),
					hasNextPage: true,
					hasPreviousPage: true,
				},
				{
					name: "IIII",
					cursor: cursor("IIII", "00000001-0000-0009-0000-000000000009"),
					hasNextPage: false,
					hasPreviousPage: true,
				},
			]);
			expect(toSorted(last3, {})).toEqual(last3);
		});
	});

	describe("given arbitrary order, desc", () => {
		let sql: SQL;
		let tableName: string;

		beforeAll(async () => {
			sql = new SQL(dbUrl);
			tableName = "data-bun-arbitrary-ordering-desc";
			await paginationTestData({
				sql: (query, ...args) => sql(query, ...args),
				tableName: sql(tableName),
			});
		});

		afterAll(async () => {
			await sql.close();
		});

		test("when called getting first page", async () => {
			const first3 = await query({
				options: {
					tableName,
					pagination: undefined,
					orderBy: { column: "name", order: "desc" },
				},
				extraField: "name",
				sql,
			});

			expect(first3).toEqual([
				{
					name: "IIII",
					cursor: cursor("IIII", "00000001-0000-0009-0000-000000000009"),
					hasNextPage: true,
					hasPreviousPage: false,
				},
				{
					name: "HHHH",
					cursor: cursor("HHHH", "00000001-0000-0008-0000-000000000008"),
					hasNextPage: true,
					hasPreviousPage: true,
				},
				{
					name: "GGGG",
					cursor: cursor("GGGG", "00000001-0000-0007-0000-000000000007"),
					hasNextPage: true,
					hasPreviousPage: true,
				},
			]);
			expect(toSorted(first3, {})).toEqual(first3);
		});

		test("when called getting second page", async () => {
			const next3 = await query({
				options: {
					tableName,
					pagination: {
						after: cursor("GGGG", "00000001-0000-0007-0000-000000000007"),
					},
					orderBy: { column: "name", order: "desc" },
				},
				extraField: "name",
				sql,
			});

			expect(next3).toEqual([
				{
					name: "FFFF",
					cursor: cursor("FFFF", "00000001-0000-0006-0000-000000000006"),
					hasNextPage: true,
					hasPreviousPage: true,
				},
				{
					name: "EEEE",
					cursor: cursor("EEEE", "00000001-0000-0005-0000-000000000005"),
					hasNextPage: true,
					hasPreviousPage: true,
				},
				{
					name: "DDDD",
					cursor: cursor("DDDD", "00000001-0000-0004-0000-000000000004"),
					hasNextPage: true,
					hasPreviousPage: true,
				},
			]);
			expect(toSorted(next3, {})).toEqual(next3);
		});

		test("when called getting back to first page", async () => {
			const first3 = await query({
				options: {
					tableName,
					pagination: undefined,
					orderBy: { column: "name", order: "desc" },
				},
				extraField: "name",
				sql,
			});

			const prev3 = await query({
				options: {
					tableName,
					pagination: {
						before: cursor("FFFF", "00000001-0000-0006-0000-000000000006"),
					},
					orderBy: { column: "name", order: "desc" },
				},
				extraField: "name",
				sql,
			});

			expect(prev3).toEqual(first3.toReversed());
			expect(toSorted(prev3, goingBackwards)).toEqual(first3);
		});

		// this test ensures the sorting is not inferring with the pagination
		// (ie. that by returning the first page because of the ordering hides
		// the fact that the previous page should be actually be done thanks to
		// before/after)
		test("when called getting back to middle page", async () => {
			const prev3 = await query({
				options: {
					tableName,
					pagination: {
						before: cursor("EEEE", "00000001-0000-0005-0000-000000000005"),
					},
					orderBy: { column: "name", order: "desc" },
				},
				extraField: "name",
				sql,
			});

			expect(prev3).toEqual(
				[
					{
						name: "HHHH",
						cursor: cursor("HHHH", "00000001-0000-0008-0000-000000000008"),
						hasNextPage: true,
						hasPreviousPage: true,
					},
					{
						name: "GGGG",
						cursor: cursor("GGGG", "00000001-0000-0007-0000-000000000007"),
						hasNextPage: true,
						hasPreviousPage: true,
					},
					{
						name: "FFFF",
						cursor: cursor("FFFF", "00000001-0000-0006-0000-000000000006"),
						hasNextPage: true,
						hasPreviousPage: true,
					},
				].toReversed(),
			);
			expect(toSorted(prev3, goingBackwards)).toEqual([
				{
					name: "HHHH",
					cursor: cursor("HHHH", "00000001-0000-0008-0000-000000000008"),
					hasNextPage: true,
					hasPreviousPage: true,
				},
				{
					name: "GGGG",
					cursor: cursor("GGGG", "00000001-0000-0007-0000-000000000007"),
					hasNextPage: true,
					hasPreviousPage: true,
				},
				{
					name: "FFFF",
					cursor: cursor("FFFF", "00000001-0000-0006-0000-000000000006"),
					hasNextPage: true,
					hasPreviousPage: true,
				},
			]);
		});

		test("when called getting the last page", async () => {
			const last3 = await query({
				options: {
					tableName,
					pagination: {
						after: cursor("DDDD", "00000001-0000-0004-0000-000000000004"),
					},
					orderBy: { column: "name", order: "desc" },
				},
				extraField: "name",
				sql,
			});

			expect(last3).toEqual([
				{
					name: "CCCC",
					cursor: cursor("CCCC", "00000001-0000-0003-0000-000000000003"),
					hasNextPage: true,
					hasPreviousPage: true,
				},
				{
					name: "BBBB",
					cursor: cursor("BBBB", "00000001-0000-0002-0000-000000000002"),
					hasNextPage: true,
					hasPreviousPage: true,
				},
				{
					name: "AAAA",
					cursor: cursor("AAAA", "00000001-0000-0001-0000-000000000001"),
					hasNextPage: false,
					hasPreviousPage: true,
				},
			]);
			expect(toSorted(last3, {})).toEqual(last3);
		});
	});

	describe("given arbitrary order with null values", async () => {
		let sql: SQL;
		let tableName: string;

		beforeAll(async () => {
			sql = new SQL(dbUrl);
			tableName = "data-bun-null-values";
			await paginationTestNullData({
				sql: (query, ...args) => sql(query, ...args),
				tableName: sql(tableName),
			});
		});

		afterAll(async () => {
			await sql.end();
		});

		test("when called getting first page", async () => {
			const first3 = await query({
				sql,
				options: {
					tableName,
					pagination: undefined,
					orderBy: { column: "name", order: "asc" },
				},
				extraField: "name",
			});

			expect(first3).toEqual([
				{
					name: null,
					cursor: cursor(null, "00000001-0000-0001-0000-000000000001"),
					hasNextPage: true,
					hasPreviousPage: false,
				},
				{
					name: null,
					cursor: cursor(null, "00000001-0000-0002-0000-000000000002"),
					hasNextPage: true,
					hasPreviousPage: true,
				},
				{
					name: null,
					cursor: cursor(null, "00000001-0000-0003-0000-000000000003"),
					hasNextPage: true,
					hasPreviousPage: true,
				},
			]);

			expect(toSorted(first3, {})).toEqual(first3);
		});

		test("when called getting second page", async () => {
			const next3 = await query({
				sql,
				options: {
					tableName,
					pagination: {
						after: cursor(null, "00000001-0000-0003-0000-000000000003"),
					},
					orderBy: { column: "name", order: "asc" },
				},
				extraField: "name",
			});

			expect(toSorted(next3, {})).toEqual([
				{
					cursor: cursor(null, "00000001-0000-0004-0000-000000000004"),
					hasNextPage: true,
					hasPreviousPage: true,
					name: null,
				},
				{
					cursor: cursor(null, "00000001-0000-0005-0000-000000000005"),
					hasNextPage: true,
					hasPreviousPage: true,
					name: null,
				},
				{
					cursor: cursor(null, "00000001-0000-0006-0000-000000000006"),
					hasNextPage: true,
					hasPreviousPage: true,
					name: null,
				},
			]);

			expect(toSorted(next3, {})).toEqual(next3);
		});

		test("when called getting back to first page", async () => {
			const first3 = await query({
				sql,
				options: {
					tableName,
					pagination: undefined,
					orderBy: { column: "name", order: "asc" },
				},
				extraField: "id",
			});

			const first3Sorted = toSorted(first3, {});

			const next3 = await query({
				sql,
				options: {
					tableName,
					pagination: { after: first3Sorted.at(2)?.cursor ?? "" },
					orderBy: { column: "name", order: "asc" },
				},
				extraField: "id",
			});

			const next3Sorted = toSorted(next3, {});

			const prev3 = await query({
				sql,
				options: {
					tableName,
					pagination: { before: next3Sorted[0]?.cursor ?? "" },
					orderBy: { column: "name", order: "asc" },
				},
				extraField: "id",
			});
			const prev3Sorted = toSorted(prev3, goingBackwards);

			// In this specific case, we need to sort all the time since we can't sort ascending by name (since name is null)
			// the fallback is to sort by id in either direction, as long as we're consistent
			expect(prev3Sorted).toEqual(first3Sorted);
		});

		// this test ensures the sorting is not inferring with the pagination
		// (ie. that by returning the first page because of the ordering hides
		// the fact that the previous page should be actually be done thanks to
		// before/after)
		test("when called getting back to middle page", async () => {
			const prev3 = await query({
				sql,
				options: {
					tableName,
					pagination: {
						before: cursor(null, "00000001-0000-0005-0000-000000000005"),
					},
					orderBy: { column: "name", order: "asc" },
				},
				extraField: "id",
			});

			expect(toSorted(prev3, goingBackwards)).toEqual([
				{
					cursor: cursor(null, "00000001-0000-0002-0000-000000000002"),
					hasNextPage: true,
					hasPreviousPage: true,
					id: "00000001-0000-0002-0000-000000000002",
				},
				{
					cursor: cursor(null, "00000001-0000-0003-0000-000000000003"),
					hasNextPage: true,
					hasPreviousPage: true,
					id: "00000001-0000-0003-0000-000000000003",
				},
				{
					cursor: cursor(null, "00000001-0000-0004-0000-000000000004"),
					hasNextPage: true,
					hasPreviousPage: true,
					id: "00000001-0000-0004-0000-000000000004",
				},
			]);
		});

		test("when called getting the last page", async () => {
			const last3 = await query({
				sql,
				options: {
					tableName,
					pagination: {
						after: cursor(null, "00000001-0000-0004-0000-000000000004"),
					},
					orderBy: { column: "name", order: "asc" },
				},
				extraField: "id",
			});

			expect(toSorted(last3, {})).toEqual([
				{
					cursor: cursor(null, "00000001-0000-0005-0000-000000000005"),
					hasNextPage: true,
					hasPreviousPage: true,
					id: "00000001-0000-0005-0000-000000000005",
				},
				{
					cursor: cursor(null, "00000001-0000-0006-0000-000000000006"),
					hasNextPage: true,
					hasPreviousPage: true,
					id: "00000001-0000-0006-0000-000000000006",
				},
				{
					cursor: cursor(null, "00000001-0000-0007-0000-000000000007"),
					hasNextPage: true,
					hasPreviousPage: true,
					id: "00000001-0000-0007-0000-000000000007",
				},
			]);
		});
	});
});

describe("walking whole tables with bun", () => {
	// a single connection, for every query to see the same tables
	const sql = new SQL(dbUrl, { max: 1 });

	afterAll(async () => {
		await sql.close();
	});

	for (const [index, testCase] of adapterCases.entries()) {
		for (const order of ["asc", "desc"] as const) {
			test(`${testCase.name}, ${order}`, async () => {
				await walk({
					dialect: "postgres",
					// bun caches query plans, which depend on the column types
					tableName: `walk-bun-${index}`,
					testCase,
					order,
					limit: 2,
					execute: async (query) => Array.from(await sql.unsafe(query)),
					fetchPage: async (options, limit) => {
						const fragments = bunAdapter(options, paginate(options));
						return await sql`
							select
								"id",
								${fragments.cursor} as "cursor",
								${fragments.hasNextPage} as "hasNextPage",
								${fragments.hasPreviousPage} as "hasPreviousPage"
							from ${sql(options.tableName)}
							where ${fragments.filter}
							order by ${fragments.order}
							limit ${limit}
						`;
					},
				});
			});
		}
	}
});
