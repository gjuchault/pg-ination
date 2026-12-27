import type {
	ColumnType,
	PaginateOptions,
	PaginateResult,
} from "../paginate.ts";
import { baseAdapter } from "./base/index.ts";
import type { AdapterResult } from "./index.ts";

export function sqliteAdapter(
	_options: PaginateOptions,
	result: PaginateResult,
): AdapterResult<string> {
	return baseAdapter(
		{
			nulls: "smallest",
			toText,
			toJsonArray: (expressions) => `json_array(${expressions.join(", ")})`,
			toLiteral: (value, { type }) => toLiteral(value, type),
		},
		result,
	);
}

/**
 * Any sqlite column can hold values of any type, which never equal each other, and computed columns do not convert
 * what they are compared to. Hence cursors keep the type of values, as a prefix: `~i` for integers, `~r` for reals,
 * `~x` for blobs. Texts are left as is, unless they would be ambiguous (`~t`) or can not be in a literal (`~u`).
 */
function toText(column: string): string {
	// unlike a cast, quote() keeps enough digits for a real to equal its own cursor
	return `case typeof(${column})
		when 'integer' then '~i' || ${column}
		when 'real' then '~r' || quote(${column})
		when 'blob' then '~x' || hex(${column})
		when 'text' then case
			when instr(${column}, char(0)) > 0 then '~u' || hex(${column})
			when ${column} = '' or substr(${column}, 1, 1) = '~' then '~t' || ${column}
			else ${column}
		end
	end`;
}

function toLiteral(value: string, type: ColumnType): string {
	const content = value.slice(2);

	// cursors come from the user: anything unexpected is only a text
	switch (value.slice(0, 2)) {
		case "~i":
			if (/^-?\d+$/.test(content)) return content;
			break;
		case "~r":
			if (/^-?\d+\.\d+(e[+-]\d+)?$/.test(content)) return content;
			break;
		case "~x":
			if (/^([\dA-F]{2})*$/.test(content)) return `x'${content}'`;
			break;
		case "~u":
			// the unary plus drops the affinity of the cast, so that the one of the column prevails
			if (/^([\dA-F]{2})+$/.test(content))
				return `+cast(x'${content}' as text)`;
			break;
		case "~t":
			return quote(content);
	}

	// cursors of version 3.0.0 had no type
	return type === "numeric"
		? `+cast(${quote(value)} as numeric)`
		: quote(value);
}

function quote(value: string): string {
	return `'${value.replaceAll("'", "''")}'`;
}
