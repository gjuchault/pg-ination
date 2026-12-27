import type { PaginateResult } from "../../paginate.ts";
import type { AdapterResult } from "../index.ts";
import { baseAdapter } from "./index.ts";

/**
 * Cursor values are left as untyped literals, so that postgres reads them with the type of the compared column.
 */
export function basePgAdapter(
	result: PaginateResult,
	toLiteral: (value: string) => string = escapeLiteral,
): AdapterResult<string> {
	return baseAdapter(
		{
			nulls: "largest",
			toText: (column) => `${column}::text`,
			toJsonArray: (expressions) =>
				`json_build_array(${expressions.join(", ")})::text`,
			toLiteral: (value) => toLiteral(value),
		},
		result,
	);
}

export function escapeLiteral(value: string): string {
	const escaped = value.replaceAll("'", "''");

	// the leading space prevents the E from being merged with what precedes
	return escaped.includes("\\")
		? ` E'${escaped.replaceAll("\\", "\\\\")}'`
		: `'${escaped}'`;
}
