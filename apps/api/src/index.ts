import { serve } from "@hono/node-server";
import { app } from "./app";

// Railway injects PORT, so the fallback only ever applies to a local run with no `.env`.
// It matches the Caddyfile's upstream for https://localhost:3443.
const port = Number(process.env.PORT ?? 3543);
serve({ fetch: app.fetch, port }, (info) => {
	console.log(`api listening on :${info.port}`);
});
