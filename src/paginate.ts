import { decodeCursor } from "./cursor.ts";
import { PaginationInputError } from "./errors.ts";

export type OrderDirection = "asc" | "desc";
export type ColumnType = "numeric" | "timestamp" | "text";

/**
 * the user cursor input, can be either after or before
 */
export type Pagination =
	| { after: string; before?: undefined }
	| { before: string; after?: undefined };

export interface OrderBy {
	column: string;
	order: OrderDirection;
	/**
	 * the kind of values the column holds
	 * @deprecated it is not needed anymore, as values are compared with the type of the column
	 */
	type?: ColumnType | undefined;
	/**
	 * set it to `false` when the column can not be null, so that an index on `(column, id)` can be fully used.
	 * Rows having a null would be skipped. Defaults to `true`
	 */
	nullable?: boolean | undefined;
}

export interface PaginateOptions {
	/**
	 * the table where your data lives
	 */
	tableName: string;
	/**
	 * the user cursor input, can be either after, before or undefined
	 */
	pagination?: Pagination | undefined;
	/**
	 * the user ordering input, can be either column and order or undefined
	 */
	orderBy?: OrderBy | undefined;
}

/**
 * A column rows are sorted by
 */
export interface SortKey {
	column: string;
	type: ColumnType;
	nullable: boolean;
}

export type Operator = ">" | "<";

export interface PaginateResult {
	tableName: string;
	/**
	 * the columns rows are sorted by, the last one always being the id
	 */
	keys: [id: SortKey] | [column: SortKey, id: SortKey];
	/**
	 * compares the keys of each row with the values of the cursor. Values are never identifiers
	 */
	filter: { operator: Operator; values: (string | null)[] } | undefined;
	/**
	 * the order to apply on every key. It is reversed when going backwards
	 */
	order: OrderDirection;
	/**
	 * there is a next page if any row compares this way to the current row
	 */
	hasNextPage: { operator: Operator };
	/**
	 * there is a previous page if any row compares this way to the current row
	 */
	hasPreviousPage: { operator: Operator };
}

/**
 * Create fragments to be used in a SQL query to paginate a table with cursor based pagination.
 * @param payload - The pagination settings.
 * @returns A `PaginateResult` object, to be given to an adapter to get SQL fragments.
 */
export function paginate({
	tableName,
	pagination,
	orderBy,
}: PaginateOptions): PaginateResult {
	assertName(tableName, "tableName");

	if (tableName.split(".").includes("")) {
		throw new PaginationInputError("tableName must not have empty parts");
	}

	assertPagination(pagination);
	assertOrderBy(orderBy);

	const id: SortKey = { column: "id", type: "text", nullable: false };
	const keys: PaginateResult["keys"] =
		orderBy === undefined
			? [id]
			: [
					{
						column: orderBy.column,
						type: orderBy.type ?? "text",
						nullable: orderBy.nullable ?? true,
					},
					id,
				];

	const requestedOrder = orderBy?.order ?? "desc";
	const next: Operator = requestedOrder === "asc" ? ">" : "<";
	const previous: Operator = requestedOrder === "asc" ? "<" : ">";

	let filter: PaginateResult["filter"];
	let order = requestedOrder;

	if (pagination?.after !== undefined) {
		filter = {
			operator: next,
			values: decodeCursor(pagination.after, keys.length),
		};
	} else if (pagination?.before !== undefined) {
		filter = {
			operator: previous,
			values: decodeCursor(pagination.before, keys.length),
		};
		order = requestedOrder === "asc" ? "desc" : "asc";
	}

	return {
		tableName,
		keys,
		filter,
		order,
		hasNextPage: { operator: next },
		hasPreviousPage: { operator: previous },
	};
}

function assertNonEmptyString(value: unknown, name: string): void {
	if (typeof value !== "string" || value === "") {
		throw new PaginationInputError(`${name} must be a non-empty string`);
	}
}

function assertName(value: unknown, name: string): void {
	assertNonEmptyString(value, name);

	if (String(value).includes("\0")) {
		throw new PaginationInputError(`${name} must not have null bytes`);
	}
}

export function assertObject(value: unknown, name: string): void {
	if (typeof value !== "object" || value === null) {
		throw new PaginationInputError(`${name} must be an object`);
	}
}

export function assertPagination(pagination: Pagination | undefined): void {
	if (pagination === undefined) {
		return;
	}

	assertObject(pagination, "pagination");

	const { after, before } = pagination;

	if ((after === undefined) === (before === undefined)) {
		throw new PaginationInputError(
			"pagination must have either an after or a before cursor",
		);
	}

	assertNonEmptyString(after ?? before, "cursor");
}

function assertOrderBy(orderBy: OrderBy | undefined): void {
	if (orderBy === undefined) {
		return;
	}

	assertObject(orderBy, "orderBy");
	assertName(orderBy.column, "orderBy.column");

	if (orderBy.order !== "asc" && orderBy.order !== "desc") {
		throw new PaginationInputError('orderBy.order must be "asc" or "desc"');
	}

	if (
		orderBy.type !== undefined &&
		!["numeric", "timestamp", "text"].includes(orderBy.type)
	) {
		throw new PaginationInputError(
			'orderBy.type must be "numeric", "timestamp" or "text"',
		);
	}

	if (orderBy.nullable !== undefined && typeof orderBy.nullable !== "boolean") {
		throw new PaginationInputError("orderBy.nullable must be a boolean");
	}
}
