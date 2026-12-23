#!/usr/bin/env node
/**
 * Runs every check `.github/workflows/ci.yml` runs, in parallel: `pnpm verify`.
 *
 * GitHub runs CI on `develop` only after a merge, so this is the check that comes before one. The
 * pre-push hook calls it with `--pre-push`. When you add a check to ci.yml, add it here as well.
 *
 * Every check runs even after one fails, so a single run reports everything that is broken.
 */

import { execFileSync, spawn } from "node:child_process";
import { readFileSync } from "node:fs";

/** Checks in a lane run in order; lanes run at the same time. */
const LANES = [
	[
		["build", "pnpm build"],
		// Reads the chunk membership the build just wrote.
		["check-bundle", "pnpm check-bundle"],
		["check-types", "pnpm check-types"],
	],
	[
		["lint", "pnpm lint"],
		["check-pkgs", "pnpm check-pkgs"],
		["test auth", "pnpm --filter @mcmec/auth test:run"],
		["test lib", "pnpm --filter @mcmec/lib test:run"],
		["test schemas", "pnpm --filter @mcmec/schemas test:run"],
		["test central", "pnpm --filter central test:run"],
	],
	[
		["test database", "docker compose up -d --wait postgres-test"],
		["test api", "pnpm --filter api test:run"],
	],
];

const env = {
	...process.env,
	// Placeholders, as in ci.yml: the build only needs them to be present.
	API_URL: "http://localhost:3543",
	VITE_API_URL: "http://localhost:3543",
	VITE_CLOUDFLARE_TURNSTILE_SITEKEY: "placeholder",
	// Node sizes its default heap from the memory it sees, and the dev VM starts small and grows.
	NODE_OPTIONS: "--max-old-space-size=2048",
};

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();

function refuse(message) {
	console.error(
		`\n✗ ${message}\n  To push without verifying: git push --no-verify\n`,
	);
	process.exit(1);
}

/** Nothing under these can change the result of a check. */
const isDocs = (path) => path.startsWith("docs/") || path.endsWith(".md");

/**
 * Decides whether this push needs verifying, from the `<local ref> <local sha> <remote ref>
 * <remote sha>` lines git gives the hook. Exits when it does not.
 */
function checkPush() {
	const pushed = readFileSync(0, "utf8")
		.split("\n")
		.filter(Boolean)
		.map((line) => line.split(" "))
		.filter(
			([, sha, remoteRef]) =>
				!/^0+$/.test(sha) && // a branch deletion
				remoteRef.startsWith("refs/heads/") &&
				// `pnpm run stage` and `pnpm release` push here; GitHub checks both.
				remoteRef !== "refs/heads/develop",
		)
		.map(([, sha]) => sha);
	if (pushed.length === 0) process.exit(0);

	const changed = pushed.flatMap((sha) =>
		git("diff", "--name-only", `origin/develop...${sha}`)
			.split("\n")
			.filter(Boolean),
	);
	if (changed.every(isDocs)) {
		console.log("✓ Only docs changed; nothing to verify.");
		process.exit(0);
	}

	// The checks read the working tree, so it has to be exactly what is being pushed.
	const head = git("rev-parse", "HEAD");
	if (pushed.some((sha) => sha !== head)) {
		refuse("You are pushing a commit that is not checked out.");
	}
	if (git("status", "--porcelain")) {
		refuse("Commit or stash your changes first, so what is tested is pushed.");
	}
}

/** Runs one check with its output held back, and prints that output only if it fails. */
function check(name, command) {
	return new Promise((resolve) => {
		const started = Date.now();
		const child = spawn(command, {
			env,
			shell: true,
			stdio: ["ignore", "pipe", "pipe"],
		});
		const output = [];
		child.stdout.on("data", (chunk) => output.push(chunk));
		child.stderr.on("data", (chunk) => output.push(chunk));
		child.on("close", (code) => {
			const seconds = ((Date.now() - started) / 1000).toFixed(0);
			if (code !== 0) {
				console.log(`\n── ${command}\n${Buffer.concat(output)}`);
			}
			console.log(`${code === 0 ? "✓" : "✗"} ${name} (${seconds}s)`);
			resolve(code === 0 ? [] : [name]);
		});
	});
}

if (process.argv.includes("--pre-push")) checkPush();

const started = Date.now();
console.log("Verifying…");

// First and alone: it fails on a stale lockfile, and every other check reads node_modules.
let failed = await check("install", "pnpm install --frozen-lockfile");
if (failed.length === 0) {
	const lanes = LANES.map(async (lane) => {
		const failures = [];
		for (const [name, command] of lane) {
			failures.push(...(await check(name, command)));
		}
		return failures;
	});
	failed = (await Promise.all(lanes)).flat();
}

const total = ((Date.now() - started) / 1000).toFixed(0);
if (failed.length > 0) {
	console.error(`\n✗ Failed after ${total}s: ${failed.join(", ")}\n`);
	process.exit(1);
}
console.log(`\n✓ Everything passed in ${total}s\n`);
