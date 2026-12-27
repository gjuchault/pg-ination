import type {
	Operator,
	OrderDirection,
	PaginateResult,
	SortKey,
} from "../../paginate.ts";
import type { AdapterResult } from "../index.ts";

/**
 * What differs from one database to another
 */
export interface Dialect {
	/** where the database sorts nulls by default, compared to any other value */
	nulls: "largest" | "smallest";
	/** the text of a column, which must give the same value back once compared to the column */
	toText: (column: string) => string;
	toJsonArray: (expressions: string[]) => string;
	/** a cursor value, to be compared natively to its column */
	toLiteral: (value: string, key: SortKey) => string;
}

export function escapeIdentifier(identifier: string): string {
	return `"${identifier.replaceAll('"', '""')}"`;
}

export function baseAdapter(
	dialect: Dialect,
	{
		tableName,
		keys,
		filter,
		order,
		hasNextPage,
		hasPreviousPage,
	}: PaginateResult,
): AdapterResult<string> {
	const table = tableName.split(".").map(escapeIdentifier).join(".");
	const columns = keys.map(
		({ column }) => `${table}.${escapeIdentifier(column)}`,
	);
	const id = columns.at(-1);
	const texts = columns.map(dialect.toText);
	const nullable = keys.length === 2 && keys[0].nullable;

	const orderBy = (direction: OrderDirection): string =>
		columns.map((column) => `${column} ${direction}`).join(", ");

	// ids being unique, some row is beyond the current one unless it is the very last in that direction.
	// Unlike looking for such a row, this does not depend on the current row: it is only computed once
	const isAnyRowBeyond = (operator: Operator): string =>
		`(${id} <> (select ${id} from ${table} order by ${orderBy(operator === ">" ? "desc" : "asc")} limit 1))`;

	return {
		cursor: texts.length === 1 ? texts.join() : dialect.toJsonArray(texts),
		filter:
			filter === undefined
				? "true"
				: anyOf(
						compareToValues({
							dialect,
							operator: filter.operator,
							columns,
							keys,
							values: filter.values,
							nullable,
						}),
					),
		order: orderBy(order),
		hasNextPage: isAnyRowBeyond(hasNextPage.operator),
		hasPreviousPage: isAnyRowBeyond(hasPreviousPage.operator),
	};
}

function anyOf(conditions: string[]): string {
	return conditions.length === 1
		? conditions.join()
		: `(${conditions.join(" or ")})`;
}

function areNullsBeyond(dialect: Dialect, operator: Operator): boolean {
	return (operator === ">") === (dialect.nulls === "largest");
}

/**
 * Compares the keys of a row to known values, sorting nulls like the database does.
 * A tuple comparison alone never matches when the first key is null on any side.
 */
function compareToValues({
	dialect,
	operator,
	columns,
	keys,
	values,
	nullable,
}: {
	dialect: Dialect;
	operator: Operator;
	columns: string[];
	keys: SortKey[];
	values: (string | null)[];
	nullable: boolean;
}): string[] {
	const [column] = columns;
	const literals = keys.flatMap((key, index) => {
		const value = values[index];
		return value === null || value === undefined
			? []
			: [dialect.toLiteral(value, key)];
	});

	if (literals.length === columns.length) {
		const comparison = `(${columns.join(", ")}) ${operator} (${literals.join(", ")})`;

		return nullable && areNullsBeyond(dialect, operator)
			? [comparison, `${column} is null`]
			: [comparison];
	}

	const sameNull = `(${column} is null and ${columns.at(-1)} ${operator} ${literals.at(-1)})`;

	return areNullsBeyond(dialect, operator)
		? [sameNull]
		: [`${column} is not null`, sameNull];
}
