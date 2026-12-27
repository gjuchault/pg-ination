// Checks what gets published, through the package's own exports: run `npm run build` first.
import { equal, match, ok } from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { describe, it } from "node:test";
import { promisify } from "node:util";
import { sql as drizzleSql, is, SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import postgres from "postgres";
import { sql as slonikSql } from "slonik";

import packageJson from "../package.json" with { type: "json" };

const options = {
	tableName: "users",
	orderBy: { column: "name", order: "asc" },
	pagination: { after: '["John", "1"]' },
};
const expectedFilter =
	/^where \(\("users"\."name", "users"\."id"\) > \('John', '1'\)/;

await describe("the built package", async () => {
	const { paginate, toSorted, PaginationInputError } = await import(
		"pg-ination"
	);
	const result = paginate(options);

	await it("exposes its entry point", () => {
		equal(typeof toSorted, "function");
		ok(new PaginationInputError("") instanceof Error);
	});

	await it("gives fragments the postgres driver recognizes", async () => {
		const { postgresAdapter } = await import("pg-ination/adapters/postgres");
		const { filter } = postgresAdapter(options, result);

		// the driver relies on instanceof: any other object is sent as a parameter
		equal(filter.constructor, postgres("").unsafe("").constructor);
	});

	await it("gives fragments slonik can compose", async () => {
		const { slonikAdapter } = await import("pg-ination/adapters/slonik");
		const { filter } = slonikAdapter(options, result);

		match(slonikSql.fragment`where ${filter}`.sql, expectedFilter);
	});

	await it("gives fragments drizzle can compose", async () => {
		const { drizzleAdapter } = await import("pg-ination/adapters/drizzle");
		const { filter } = drizzleAdapter(options, result);

		ok(is(filter, SQL));
		match(
			new PgDialect().sqlToQuery(drizzleSql`where ${filter}`).sql,
			expectedFilter,
		);
	});

	for (const adapter of ["pg", "sqlite"]) {
		await it(`gives plain strings with ${adapter}`, async () => {
			const module = await import(`pg-ination/adapters/${adapter}`);
			const { filter } = module[`${adapter}Adapter`](options, result);

			match(
				`where ${filter}`,
				/^where \(?\("users"\."name", "users"\."id"\) >/,
			);
		});
	}

	await it("leaves the drivers out of the adapters", async () => {
		for (const [adapter, driver] of [
			["bun", "bun"],
			["drizzle", "drizzle-orm"],
			["postgres", "postgres"],
			["slonik", "slonik"],
		]) {
			const source = await fs.readFile(`build/adapters/${adapter}.js`, "utf-8");
			ok(source.includes(`from "${driver}"`), adapter);
		}
	});

	await it("has working types for every entry point", async () => {
		const adapters = Object.keys(packageJson.exports)
			.filter((entryPoint) => entryPoint !== ".")
			.map((entryPoint) => path.basename(entryPoint));
		const directory = await fs.mkdtemp(path.join("build", "types-"));
		const file = path.join(directory, "consumer.ts");

		try {
			await fs.writeFile(
				file,
				`import { paginate, toSorted, type PaginateOptions } from "pg-ination";
				${adapters.map((name) => `import { ${name}Adapter } from "pg-ination/adapters/${name}";`).join("\n")}
				type IsAny<T> = 0 extends 1 & T ? true : false;
				const options: PaginateOptions = { tableName: "users", pagination: { before: "1" } };
				const withoutPagination = { tableName: "users" };
				toSorted([], withoutPagination);
				export const rows: { id: string }[] = toSorted([{ id: "1" }], options);
				// @ts-expect-error either after or before
				export const both: PaginateOptions = { tableName: "users", pagination: { after: "1", before: "1" } };
				${adapters
					.map(
						(
							name,
						) => `const ${name} = ${name}Adapter(options, paginate(options));
				export const ${name}IsAny: IsAny<typeof ${name}> = false;
				export const ${name}CursorIsAny: IsAny<typeof ${name}.cursor> = false;`,
					)
					.join("\n")}`,
			);
			const settings =
				"--noEmit --strict --skipLibCheck --target esnext --module nodenext --types node,bun";
			await promisify(execFile)("node_modules/.bin/tsc", [
				...settings.split(" "),
				file,
			]).catch(({ stdout }) => {
				throw new Error(stdout);
			});
		} finally {
			await fs.rm(directory, { recursive: true });
		}
	});
});
