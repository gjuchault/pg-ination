import { deepEqual, notEqual, throws } from "node:assert/strict";
import { describe, it } from "node:test";

import { PaginationInputError } from "../errors.ts";
import { type SortOptions, toSorted } from "../sort.ts";

await describe("toSorted()", async () => {
	const items = [{ name: "b" }, { name: "A" }, { name: "10" }, { name: "9" }];

	await it("keeps the order of the database on the first page", () => {
		const result = toSorted(items, { pagination: undefined });

		deepEqual(result, items);
		notEqual(result, items);
	});

	await it("keeps the order of the database when going forwards", () => {
		deepEqual(toSorted(items, { pagination: { after: "1" } }), items);
	});

	await it("reverses the rows when going backwards, without mutating them", () => {
		const copy = [...items];

		deepEqual(toSorted(items, { pagination: { before: "1" } }), [
			{ name: "9" },
			{ name: "10" },
			{ name: "A" },
			{ name: "b" },
		]);
		deepEqual(items, copy);
	});

	await it("accepts options without pagination", () => {
		const options = { tableName: "users" };

		deepEqual(toSorted(items, options), items);
	});

	await it("rejects the orderBy version 2 expected", () => {
		const orderBy = { column: "name", order: "asc" } as unknown as SortOptions;

		throws(() => toSorted(items, orderBy), PaginationInputError);
	});
});
