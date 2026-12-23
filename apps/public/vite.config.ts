import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig, esmExternalRequirePlugin } from "vite";
import tsConfigPaths from "vite-tsconfig-paths";

export default defineConfig({
	environments: {
		ssr: {
			build: {
				rolldownOptions: {
					// Table and its store reach the server build through `@mcmec/ui`, so they are
					// bundled while React stays external, and a CommonJS helper inside them does
					// `require("react")`. Vite 8 leaves that as a runtime `require`, which loads a
					// second React beside the one Nitro bundles: every page with a table then fails
					// to render on the server, still answering 200. This turns the `require` into
					// an `import`, so there is one React.
					plugins: [
						esmExternalRequirePlugin({ external: ["react", "react-dom"] }),
					],
				},
			},
		},
	},
	plugins: [
		tailwindcss(),
		tsConfigPaths({
			projects: ["./tsconfig.json"],
		}),
		tanstackStart(),
		nitro({
			// Registered explicitly rather than by directory convention: Nitro only scans a
			// `server/` directory when `serverDir` is set, and TanStack Start does not set it.
			handlers: [
				{ handler: "./server/routes/robots.txt.ts", route: "/robots.txt" },
				{ handler: "./server/routes/sitemap.xml.ts", route: "/sitemap.xml" },
			],
			plugins: ["./server/plugins/csp.ts", "./server/plugins/robots.ts"],
		}),
		viteReact(),
	],
	server: {
		port: 3548,
		strictPort: true,
		// Browse via https://localhost:3448 (Caddy) — see the repo-root Caddyfile.
		hmr: { clientPort: 3448, protocol: "wss" },
	},
});
