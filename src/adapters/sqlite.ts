import type { PaginateOptions, PaginateResult } from "../paginate.ts";
import { baseAdapter } from "./base/index.ts";
import type { AdapterResult } from "./index.ts";

export function sqliteAdapter(
	_options: PaginateOptions,
	result: PaginateResult,
): AdapterResult<string> {
	return baseAdapter(
		{
			nulls: "smallest",
			// unlike a cast, quote() keeps enough digits for a real to equal its own cursor
			toText: (column) =>
				`case typeof(${column}) when 'real' then quote(${column}) else cast(${column} as text) end`,
			toJsonArray: (expressions) => `json_array(${expressions.join(", ")})`,
			toLiteral: (value, { type }) => {
				const literal = `'${value.replaceAll("'", "''")}'`;

				// the unary plus drops the affinity of the cast, so that the one of the column prevails
				return type === "numeric" ? `+cast(${literal} as numeric)` : literal;
			},
		},
		result,
	);
}
