import postgres from "postgres";
import type { PaginateOptions, PaginateResult } from "../paginate.ts";
import { basePgAdapter } from "./base/postgres.ts";
import type { AdapterResult } from "./index.ts";

// only builds fragments: it never connects
const sql = postgres("");

export function postgresAdapter(
	_options: PaginateOptions,
	result: PaginateResult,
): AdapterResult<
	postgres.PendingQuery<(postgres.Row & Iterable<postgres.Row>)[]>
> {
	const { cursor, filter, hasNextPage, hasPreviousPage, order } =
		basePgAdapter(result);

	return {
		cursor: sql.unsafe(cursor),
		filter: filter === "true" ? sql`true` : sql.unsafe(filter),
		order: sql.unsafe(order),
		hasNextPage: sql`${sql.unsafe(hasNextPage)}::boolean`,
		hasPreviousPage: sql`${sql.unsafe(hasPreviousPage)}::boolean`,
	};
}
