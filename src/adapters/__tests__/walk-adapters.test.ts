import { after, describe, it } from "node:test";
import { sql as drizzleSql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Client } from "pg";
import postgres from "postgres";
import { createPool, sql as slonikSql } from "slonik";
import { paginate } from "../../paginate.ts";
import { drizzleAdapter } from "../drizzle.ts";
import { postgresAdapter } from "../postgres.ts";
import { slonikAdapter } from "../slonik.ts";
import { adapterCases, type WalkRow, walk } from "./walk.ts";

// biome-ignore lint/complexity/useLiteralKeys: noPropertyAccessFromIndexSignature
const dbUrl = process.env["DB_URL"];

if (dbUrl === undefined) {
	throw new Error("DB_URL is not set");
}

const client = new Client({ connectionString: dbUrl });
await client.connect();
const postgresClient = postgres(dbUrl);
const slonikPool = await createPool(dbUrl);
const drizzleClient = drizzle(client);

type FetchPage = Parameters<typeof walk>[0]["fetchPage"];

const fetchPageByAdapter: Record<string, FetchPage> = {
	async postgres(options, limit) {
		const fragments = postgresAdapter(options, paginate(options));
		return await postgresClient<WalkRow[]>`
			select
				"id",
				${fragments.cursor} as "cursor",
				${fragments.hasNextPage} as "hasNextPage",
				${fragments.hasPreviousPage} as "hasPreviousPage"
			from ${postgresClient(options.tableName)}
			where ${fragments.filter}
			order by ${fragments.order}
			limit ${limit}
		`;
	},
	async slonik(options, limit) {
		const fragments = slonikAdapter(options, paginate(options));
		const rows = await slonikPool.any(slonikSql.unsafe`
			select
				"id",
				${fragments.cursor} as "cursor",
				${fragments.hasNextPage} as "hasNextPage",
				${fragments.hasPreviousPage} as "hasPreviousPage"
			from ${slonikSql.identifier([options.tableName])}
			where ${fragments.filter}
			order by ${fragments.order}
			limit ${limit}
		`);
		return [...rows];
	},
	async drizzle(options, limit) {
		const fragments = drizzleAdapter(options, paginate(options));
		const { rows } = await drizzleClient.execute(drizzleSql`
			select
				"id",
				${fragments.cursor} as "cursor",
				${fragments.hasNextPage} as "hasNextPage",
				${fragments.hasPreviousPage} as "hasPreviousPage"
			from ${drizzleSql.identifier(options.tableName)}
			where ${fragments.filter}
			order by ${fragments.order}
			limit ${limit}
		`);
		return rows as unknown as WalkRow[];
	},
};

await describe("walking whole tables with each driver", async () => {
	after(async () => {
		await Promise.all([client.end(), postgresClient.end(), slonikPool.end()]);
	});

	for (const [adapter, fetchPage] of Object.entries(fetchPageByAdapter)) {
		for (const testCase of adapterCases) {
			for (const order of ["asc", "desc"] as const) {
				await it(`${adapter}: ${testCase.name}, ${order}`, async () => {
					await walk({
						dialect: "postgres",
						tableName: `walk-${adapter}`,
						testCase,
						order,
						limit: 2,
						execute: async (query) => (await client.query(query)).rows,
						fetchPage,
					});
				});
			}
		}
	}
});
