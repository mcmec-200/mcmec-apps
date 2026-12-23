import { createServer, type Server } from "node:http";
import { MAIL_PORT } from "./target";

export type Mail = {
	from: string;
	html: string;
	subject: string;
	to: string[];
};

/** Stands in for Resend: takes what the local api sends, and keeps it. */
export class Inbox {
	readonly mail: Mail[] = [];
	readonly #server: Server = createServer(async (req, res) => {
		let body = "";
		for await (const chunk of req) body += chunk;
		const accepted = req.method === "POST" && req.url === "/emails";
		if (accepted) this.mail.push(JSON.parse(body));
		res.writeHead(accepted ? 200 : 404, { "content-type": "application/json" });
		res.end(JSON.stringify(accepted ? { id: "e2e" } : {}));
	});

	open(): Promise<void> {
		return new Promise((resolve, reject) => {
			this.#server.once("error", reject);
			this.#server.listen(MAIL_PORT, "localhost", resolve);
		});
	}

	close(): Promise<void> {
		return new Promise((resolve) => {
			this.#server.close(() => resolve());
			this.#server.closeAllConnections();
		});
	}
}
