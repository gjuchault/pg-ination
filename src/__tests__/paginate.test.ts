import { deepEqual, throws } from "node:assert/strict";
import { describe, test } from "node:test";
import { PaginationInputError } from "../errors.ts";
import { type PaginateOptions, paginate } from "../paginate.ts";

const id = { column: "id", type: "text", nullable: false };
const name = { column: "name", type: "text", nullable: true };

await describe("paginate()", async () => {
	await test("sorts by descending id by default", () => {
		deepEqual(paginate({ tableName: "data" }), {
			tableName: "data",
			keys: [id],
			filter: undefined,
			order: "desc",
			hasNextPage: { operator: "<" },
			hasPreviousPage: { operator: ">" },
		});
	});

	await test("takes the cursor as is without ordering", () => {
		deepEqual(
			paginate({ tableName: "data", pagination: { after: '["a", "b"]' } })
				.filter,
			{ operator: "<", values: ['["a", "b"]'] },
		);
	});

	for (const { order, reversed, next, previous } of [
		{ order: "asc", reversed: "desc", next: ">", previous: "<" },
		{ order: "desc", reversed: "asc", next: "<", previous: ">" },
	] as const) {
		const orderBy = { column: "name", order };
		const flags = {
			hasNextPage: { operator: next },
			hasPreviousPage: { operator: previous },
		};

		await test(`goes forwards, ${order}`, () => {
			deepEqual(
				paginate({
					tableName: "data",
					orderBy,
					pagination: { after: '["Doe, A", "1"]' },
				}),
				{
					tableName: "data",
					keys: [name, id],
					filter: { operator: next, values: ["Doe, A", "1"] },
					order,
					...flags,
				},
			);
		});

		await test(`goes backwards in reverse order, ${order}`, () => {
			deepEqual(
				paginate({
					tableName: "data",
					orderBy,
					pagination: { before: '[null, "1"]' },
				}),
				{
					tableName: "data",
					keys: [name, id],
					filter: { operator: previous, values: [null, "1"] },
					order: reversed,
					...flags,
				},
			);
		});
	}

	const orderBy = { column: "name", order: "asc" };
	const invalidOptions: Record<string, unknown> = {
		"an empty table name": { tableName: "" },
		"an empty schema": { tableName: "a..b" },
		"a table name with a null byte": { tableName: "a\0" },
		"a null orderBy": { orderBy: null },
		"a null pagination": { pagination: null },
		"a nullable which is not a boolean": {
			orderBy: { ...orderBy, nullable: "false" },
		},
		"an unknown order": { orderBy: { column: "name", order: "ASC" } },
		"an unknown type": { orderBy: { ...orderBy, type: "date" } },
		"an empty column": { orderBy: { ...orderBy, column: "" } },
		"both cursors": { pagination: { after: "1", before: "2" } },
		"no cursor": { pagination: {} },
		"an empty cursor": { pagination: { after: "" } },
		"a numeric cursor": { pagination: { after: 1 } },
		"a cursor with a null byte": { pagination: { after: "\0" } },
		"a cursor from version 2": { orderBy, pagination: { after: "Doe,1" } },
		"a cursor missing its id": { orderBy, pagination: { after: '["Doe"]' } },
		"a cursor with a null id": {
			orderBy,
			pagination: { after: '["Doe", null]' },
		},
		"a cursor which is not made of text": {
			orderBy,
			pagination: { after: "[1, 2]" },
		},
		"a cursor which is not an array": { orderBy, pagination: { after: "{}" } },
	};

	for (const [description, options] of Object.entries(invalidOptions)) {
		await test(`rejects ${description}`, () => {
			throws(
				() =>
					paginate({
						tableName: "data",
						...(options as object),
					} as PaginateOptions),
				PaginationInputError,
			);
		});
	}
});
