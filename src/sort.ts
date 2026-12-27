import { PaginationInputError } from "./errors.ts";
import {
	assertObject,
	assertPagination,
	type PaginateOptions,
} from "./paginate.ts";

export interface SortOptions extends Pick<PaginateOptions, "pagination"> {}

/**
 * Puts rows back in the requested order. The database already sorted them, only backwards when using a `before`
 * cursor, so the rows must be given as returned by the query.
 */
export function toSorted<T>(
	items: readonly T[],
	// PaginateOptions is already a SortOptions, but typescript rejects it when it has no pagination at all
	options: SortOptions | PaginateOptions,
): T[] {
	assertObject(options, "options");

	// what version 2 expected: ignoring it would silently leave pages reversed
	if ("column" in options) {
		throw new PaginationInputError(
			"toSorted() expects the options given to paginate(), not orderBy",
		);
	}

	assertPagination(options.pagination);

	return options.pagination?.before === undefined
		? [...items]
		: items.toReversed();
}
