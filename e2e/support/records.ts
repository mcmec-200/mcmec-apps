import { randomUUID } from "node:crypto";
import { type APIRequestContext, request } from "@playwright/test";
import { isLocal, proxy, type Role, sessionFile, target } from "./target";

/** Starts the name of every record the suite writes, so a leftover is recognised and removed. */
export const PREFIX = "[e2e]";

type Row = Record<string, string | null>;

/** The tables the suite writes: how to delete a row, who may, and which column names it. */
const TABLES = {
	holidays: {
		deleteWith: "employees.deleteHoliday",
		label: "name",
		role: "hr",
	},
	meetings: {
		deleteWith: "website.deleteMeeting",
		label: "name",
		role: "website",
	},
	spray_schedules: {
		deleteWith: "website.deleteSprayMission",
		label: "area_description",
		role: "website",
	},
	staff_events: {
		deleteWith: "employees.deleteStaffEvent",
		label: "title",
		role: "hr",
	},
} as const satisfies Record<
	string,
	{ deleteWith: string; label: string; role: Role }
>;

export type WrittenTable = keyof typeof TABLES;

/** Reads and writes records through the api as the signed-in Users, without a browser. */
export class Records {
	readonly #created: { id: string; table: WrittenTable }[] = [];
	readonly #contexts = new Map<Role, Promise<APIRequestContext>>();

	#as(role: Role): Promise<APIRequestContext> {
		const open =
			this.#contexts.get(role) ??
			request.newContext({
				baseURL: target.api,
				ignoreHTTPSErrors: isLocal,
				proxy,
				storageState: sessionFile(role),
			});
		this.#contexts.set(role, open);
		return open;
	}

	async #send(
		role: Role,
		intent: string,
		id: string,
		fields: Record<string, unknown> = {},
		tolerate?: number,
	): Promise<void> {
		const context = await this.#as(role);
		const res = await context.post("/api/commands", {
			data: { ...fields, id, intents: [intent] },
		});
		if (!res.ok() && res.status() !== tolerate) {
			throw new Error(`${intent}: ${res.status()} ${await res.text()}`);
		}
	}

	/** Creates a record that is deleted when the test ends. Returns its id. */
	async create(
		table: WrittenTable,
		intent: string,
		fields: Record<string, unknown>,
	): Promise<string> {
		const id = randomUUID();
		await this.#send(TABLES[table].role, intent, id, fields);
		this.#created.push({ id, table });
		return id;
	}

	/** Sends a command that takes no fields: a cancel, a delay. */
	async act(table: WrittenTable, intent: string, id: string): Promise<void> {
		await this.#send(TABLES[table].role, intent, id);
	}

	/** Every row of a table as it is now: its shape, followed until it is up to date. */
	async rows(table: string, role: Role): Promise<Row[]> {
		const context = await this.#as(role);
		const rows = new Map<string, Row>();
		let cursor: Record<string, string> = { offset: "-1" };
		for (;;) {
			const res = await context.get(`/api/shapes/${table}`, { params: cursor });
			if (!res.ok()) throw new Error(`${table} shape: ${res.status()}`);
			for (const { headers, key, value } of await res.json()) {
				if (headers.operation === "delete") rows.delete(key);
				else if (headers.operation) {
					rows.set(key, { ...rows.get(key), ...value });
				}
			}
			const next = res.headers();
			if ("electric-up-to-date" in next) return [...rows.values()];
			cursor = {
				handle: next["electric-handle"] ?? "",
				offset: next["electric-offset"] ?? "",
			};
		}
	}

	/** Deletes every record any run left behind. */
	async sweep(): Promise<void> {
		for (const [table, { deleteWith, label, role }] of Object.entries(TABLES)) {
			for (const row of await this.rows(table, role)) {
				if (row.id && row[label]?.startsWith(PREFIX)) {
					await this.#send(role, deleteWith, row.id, {}, 404);
				}
			}
		}
	}

	async dispose(): Promise<void> {
		for (const { id, table } of this.#created.reverse()) {
			const { deleteWith, role } = TABLES[table];
			// 404: the test deleted it itself.
			await this.#send(role, deleteWith, id, {}, 404);
		}
		for (const context of this.#contexts.values()) {
			await (await context).dispose();
		}
	}
}
