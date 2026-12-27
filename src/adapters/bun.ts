import { type SQLQuery, sql } from "bun";
import type { PaginateOptions, PaginateResult } from "../paginate.ts";
import { basePgAdapter } from "./base/postgres.ts";
import type { AdapterResult } from "./index.ts";

export function bunAdapter(
	_options: PaginateOptions,
	result: PaginateResult,
): AdapterResult<SQLQuery> {
	const { cursor, filter, hasNextPage, hasPreviousPage, order } =
		basePgAdapter(result);

	return {
		cursor: sql.unsafe(cursor),
		filter: sql.unsafe(filter),
		hasNextPage: sql.unsafe(hasNextPage),
		hasPreviousPage: sql.unsafe(hasPreviousPage),
		order: sql.unsafe(order),
	};
}
