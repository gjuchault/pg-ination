/**
 * Thrown when `paginate()` or `toSorted()` receives invalid input, such as a malformed cursor.
 * These usually come from the end user, so an HTTP API can answer them with a 400.
 */
export class PaginationInputError extends Error {
	override name = "PaginationInputError";
}
