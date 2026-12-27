import { type FragmentSqlToken, sql } from "slonik";
import type { PaginateOptions, PaginateResult } from "../paginate.ts";
import { basePgAdapter, escapeLiteral } from "./base/postgres.ts";
import type { AdapterResult } from "./index.ts";

const fragment = sql.fragment``;
function raw(input: string): FragmentSqlToken {
	return {
		sql: input,
		type: fragment.type,
		values: [],
	};
}

/**
 * Slonik looks for its own `$slonik_1` placeholders everywhere, literals included
 */
function toLiteral(value: string): string {
	return value.includes("$")
		? ` E'${value.replaceAll("\\", "\\\\").replaceAll("'", "''").replaceAll("$", "\\x24")}'`
		: escapeLiteral(value);
}

export function slonikAdapter(
	_options: PaginateOptions,
	result: PaginateResult,
): AdapterResult<FragmentSqlToken> {
	const { cursor, filter, hasNextPage, hasPreviousPage, order } = basePgAdapter(
		result,
		toLiteral,
	);

	return {
		cursor: raw(cursor),
		filter: raw(filter),
		order: raw(order),
		hasNextPage: raw(hasNextPage),
		hasPreviousPage: raw(hasPreviousPage),
	};
}
