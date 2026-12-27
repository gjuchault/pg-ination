import type { Operator, PaginateResult, SortKey } from "../../paginate.ts";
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
	const otherTable = escapeIdentifier(getAlias(tableName));

	const columnsOf = (from: string): string[] =>
		keys.map(({ column }) => `${from}.${escapeIdentifier(column)}`);

	const columns = columnsOf(table);
	const texts = columns.map(dialect.toText);
	const nullable = keys.length === 2 && keys[0].nullable;

	// each alternative gets its own subquery, as an index can not be used through an `or`
	const exists = (operator: Operator): string =>
		anyOf(
			compareToRow({
				dialect,
				operator,
				left: columnsOf(otherTable),
				right: columns,
				nullable,
			}).map(
				(condition) =>
					`exists (select 1 from ${table} as ${otherTable} where ${condition})`,
			),
		);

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
		order: columns.map((column) => `${column} ${order}`).join(", "),
		hasNextPage: exists(hasNextPage.operator),
		hasPreviousPage: exists(hasPreviousPage.operator),
	};
}

/**
 * The alias must not hide the paginated table, as subqueries refer to its current row
 */
function getAlias(tableName: string): string {
	const name = tableName.split(".").at(-1)?.toLowerCase();

	return name === "other_rows" ? "other_rows_" : "other_rows";
}

function anyOf(conditions: string[]): string {
	return conditions.length === 1
		? conditions.join()
		: `(${conditions.join(" or ")})`;
}

function compareTuples(
	left: string[],
	operator: Operator,
	right: string[],
): string {
	return `(${left.join(", ")}) ${operator} (${right.join(", ")})`;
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
		const comparison = compareTuples(columns, operator, literals);

		return nullable && areNullsBeyond(dialect, operator)
			? [comparison, `${column} is null`]
			: [comparison];
	}

	const sameNull = `(${column} is null and ${columns.at(-1)} ${operator} ${literals.at(-1)})`;

	return areNullsBeyond(dialect, operator)
		? [sameNull]
		: [`${column} is not null`, sameNull];
}

/**
 * Same as {@link compareToValues}, but to the keys of another row
 */
function compareToRow({
	dialect,
	operator,
	left,
	right,
	nullable,
}: {
	dialect: Dialect;
	operator: Operator;
	left: string[];
	right: string[];
	nullable: boolean;
}): string[] {
	const comparison = compareTuples(left, operator, right);

	if (!nullable) {
		return [comparison];
	}

	const [beyond, other] = areNullsBeyond(dialect, operator)
		? [left[0], right[0]]
		: [right[0], left[0]];

	return [
		comparison,
		`${beyond} is null and (${other} is not null or ${left.at(-1)} ${operator} ${right.at(-1)})`,
	];
}
