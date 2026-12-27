import { randomUUID } from "node:crypto";
import { Client } from "pg";

/**
 * Creates a database for a single test file, as tests create and drop tables: they must never touch existing ones
 */
export async function createTestDatabase(): Promise<{
	url: string;
	drop: () => Promise<void>;
}> {
	// biome-ignore lint/complexity/useLiteralKeys: noPropertyAccessFromIndexSignature
	const serverUrl = process.env["DB_URL"];

	if (serverUrl === undefined) {
		throw new Error("DB_URL is not set");
	}

	const name = `pgination_test_${randomUUID().replaceAll("-", "")}`;
	const run = async (query: string): Promise<void> => {
		const client = new Client({ connectionString: serverUrl });
		await client.connect();
		try {
			await client.query(query);
		} finally {
			await client.end();
		}
	};

	await run(`create database "${name}"`);

	const url = new URL(serverUrl);
	url.pathname = `/${name}`;

	return {
		url: url.toString(),
		drop: () => run(`drop database "${name}" with (force)`),
	};
}
