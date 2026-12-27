import { PaginationInputError } from "./errors.ts";

/**
 * Reads back the cursor built by the database: the id alone without ordering, otherwise a JSON array holding the
 * text of the ordered column (or null) and the text of the id.
 */
export function decodeCursor(
	cursor: string,
	keysCount: number,
): (string | null)[] {
	const values = keysCount === 1 ? [cursor] : parseCursor(cursor);

	// neither postgres nor sqlite can hold it in a literal
	if (values.some((value) => value?.includes("\0"))) {
		throw new PaginationInputError("Invalid cursor");
	}

	return values;
}

function parseCursor(cursor: string): [column: string | null, id: string] {
	let values: unknown;

	try {
		values = JSON.parse(cursor);
	} catch (cause) {
		throw new PaginationInputError("Invalid cursor", { cause });
	}

	if (Array.isArray(values) && values.length === 2) {
		const [column, id]: unknown[] = values;

		if (
			(column === null || typeof column === "string") &&
			typeof id === "string"
		) {
			return [column, id];
		}
	}

	throw new PaginationInputError("Invalid cursor");
}
