import { deepEqual } from "node:assert/strict";
import type { PaginateOptions } from "../../paginate.ts";
import { toSorted } from "../../sort.ts";

export type Dialect = "postgres" | "sqlite";

export interface WalkRow {
	id: string;
	cursor: string;
	hasNextPage: boolean;
	hasPreviousPage: boolean;
}

export interface WalkCase {
	name: string;
	columnType: string;
	idType?: string;
	/** SQL literals, in insertion (hence id) order */
	values: string[];
	column?: string;
	type?: "numeric" | "timestamp" | "text";
	nullable?: boolean;
	noOrder?: boolean;
}

export const uuid = (index: number): string =>
	`00000000-0000-7000-8000-${String(index).padStart(12, "0")}`;

/** Cases where a naive cursor skips, repeats or rejects rows. */
export const sharedCases: WalkCase[] = [
	{ name: "text", columnType: "text", values: ["'b'", "'a'", "'d'", "'c'"] },
	{
		name: "nulls mixed with values",
		columnType: "text",
		values: ["'A'", "null", "'B'", "null", "'C'", "null"],
	},
	{
		name: "only nulls",
		columnType: "text",
		values: ["null", "null", "null", "null"],
	},
	{
		name: "empty strings, nulls and values around '1'",
		columnType: "text",
		values: ["''", "null", "'0'", "''", "'1'", "null", "'2'"],
	},
	{
		name: "commas, quotes and json syntax",
		columnType: "text",
		values: ["'Doe, B'", "'Doe, A'", '\'["x","y"]\'', "'it''s'", "'Z'"],
	},
	{
		name: "values named after identifiers",
		columnType: "text",
		values: ["'x'", "'walk'", "'v'", "'walk.v'", "'id'", "'a'"],
	},
	{
		name: "backslashes",
		columnType: "text",
		values: ["'a'", "'b\\c'", "'b\\\\d'", "'e'"],
	},
	{
		name: "digits sorted as text",
		columnType: "text",
		values: ["'10'", "'9'", "'8'", "'100'"],
	},
	{
		name: "mixed case",
		columnType: "text",
		values: ["'B'", "'a'", "'c'", "'D'"],
	},
	{
		name: "equal values with integer ids",
		columnType: "text",
		idType: "integer",
		values: Array.from({ length: 12 }, () => "'x'"),
	},
	{
		name: "integer ids without ordering",
		columnType: "text",
		idType: "integer",
		values: Array.from({ length: 12 }, () => "'x'"),
		noOrder: true,
	},
	{
		name: "integers without a type",
		columnType: "integer",
		values: ["100", "9", "null", "-5", "0", "20", "1"],
	},
	{
		name: "numerics",
		columnType: "numeric",
		type: "numeric",
		values: ["100", "9.5", "null", "-5", "0", "20", "0.1"],
	},
	{
		name: "big integers",
		columnType: "bigint",
		type: "numeric",
		values: ["9007199254740993", "9007199254740992", "9007199254740994"],
	},
	{
		name: "floats",
		columnType: "double precision",
		type: "numeric",
		values: ["0.30000000000000004", "0.3", "0.1", "1e300", "1e-300", "-2.5"],
	},
	{
		name: "not nullable column",
		columnType: "integer not null",
		nullable: false,
		values: ["3", "1", "2", "2"],
	},
	{
		name: "ordering by id",
		columnType: "text",
		column: "id",
		values: ["'a'", "'b'", "'c'", "'d'"],
	},
];

/** What could get lost or misread between an adapter and its driver */
export const adapterCases: WalkCase[] = [
	{
		name: "nulls mixed with values",
		columnType: "text",
		values: ["'A'", "null", "'B'", "null", "'C'"],
	},
	{
		name: "values looking like placeholders or syntax",
		columnType: "text",
		values: [
			"'$slonik_1'",
			"'$1'",
			"'$slonik_2 \\ it''s'",
			"'?'",
			"':a'",
			"'Doe, A'",
			"'a\\b'",
		],
	},
	{
		name: "integers",
		columnType: "integer",
		idType: "integer",
		values: ["100", "9", "null", "20", "9"],
	},
];

/**
 * Walks a whole table forwards then backwards, and checks every row, its position and its page flags
 * against the full ordered table.
 */
export async function walk({
	dialect,
	testCase,
	order,
	limit,
	execute,
	fetchPage,
	tableName = "walk",
}: {
	dialect: Dialect;
	testCase: WalkCase;
	order: "asc" | "desc";
	limit: number;
	execute: (query: string) => Promise<{ id?: unknown }[]>;
	fetchPage: (options: PaginateOptions, limit: number) => Promise<WalkRow[]>;
	tableName?: string;
}): Promise<void> {
	const table = `"${tableName}"`;
	const idType = testCase.idType ?? (dialect === "postgres" ? "uuid" : "text");

	await execute(`drop table if exists ${table}`);
	await execute(
		`create table ${table} ("id" ${idType} primary key, "v" ${testCase.columnType})`,
	);
	for (const [index, value] of testCase.values.entries()) {
		const id =
			testCase.idType === "integer" ? index + 1 : `'${uuid(index + 1)}'`;
		await execute(`insert into ${table} values (${id}, ${value})`);
	}

	const column = testCase.column ?? "v";
	const expected = (
		await execute(
			testCase.noOrder
				? `select "id" from ${table} order by "id" desc`
				: `select "id" from ${table} order by "${column}" ${order}, "id" ${order}`,
		)
	).map((row) => String(row.id));

	const orderBy = testCase.noOrder
		? undefined
		: {
				column,
				order,
				type: testCase.type,
				...(testCase.nullable === undefined
					? {}
					: { nullable: testCase.nullable }),
			};

	const collect = async (direction: "after" | "before", start?: string) => {
		const seen: string[] = [];
		let cursor = start;
		for (let page = 0; page <= expected.length; page += 1) {
			const pagination =
				cursor === undefined
					? undefined
					: direction === "after"
						? { after: cursor }
						: { before: cursor };
			const options: PaginateOptions = { tableName, orderBy, pagination };
			const rows = toSorted(await fetchPage(options, limit), options);

			for (const row of rows) {
				const position = expected.indexOf(String(row.id));
				deepEqual(
					[Boolean(row.hasPreviousPage), Boolean(row.hasNextPage)],
					[position > 0, position < expected.length - 1],
					`flags of row ${position} (${direction})`,
				);
			}

			const ids = rows.map((row) => String(row.id));
			if (direction === "after") {
				seen.push(...ids);
			} else {
				seen.unshift(...ids);
			}

			const next = direction === "after" ? rows.at(-1) : rows.at(0);
			if (next === undefined) {
				return { seen, last: cursor };
			}
			cursor = next.cursor;
		}
		throw new Error(`endless pagination: ${seen.join(" ")}`);
	};

	const forwards = await collect("after");
	deepEqual(forwards.seen, expected, "forwards");
	const backwards = await collect("before", forwards.last);
	deepEqual(backwards.seen, expected.slice(0, -1), "backwards");
}
