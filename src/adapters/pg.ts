import type { PaginateOptions, PaginateResult } from "../paginate.ts";
import { basePgAdapter } from "./base/postgres.ts";
import type { AdapterResult } from "./index.ts";

export function pgAdapter(
	_options: PaginateOptions,
	result: PaginateResult,
): AdapterResult<string> {
	return basePgAdapter(result);
}
