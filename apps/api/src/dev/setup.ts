/**
 * Prepares the local development backend. Run it as `pnpm dev:setup` from the repo root, which
 * starts `compose.yaml` first. Safe to re-run: it applies new migrations, and leaves existing
 * `.env` files, accounts and content alone.
 *
 * The database URL is a constant and `DATABASE_URL` is never read, so this cannot be aimed at a
 * deployed database.
 */
import { randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { APP_ROLES } from "@mcmec/lib/constants/roles";
import { hashPassword } from "better-auth/crypto";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import * as schema from "../db/schema";

const DATABASE = "localhost:3532/mcmec_dev";
const OWNER_URL = `postgresql://postgres:postgres@${DATABASE}`;
const APP_URL = `postgresql://app_rw:app_rw@${DATABASE}`;

const PASSWORD = "local-dev-password";
/**
 * One User who can open every App, then the five of docs/staff-spa-staging-check.md, which the e2e
 * suite signs in as: one per App Role, one with none, and one with no linked Employee. The last is
 * the e2e suite's alone, because it changes the password.
 */
const ACCOUNTS: {
	email: string;
	name: string;
	role: string | null;
	employee?: false;
}[] = [
	{ email: "admin@example.com", name: "Local Admin", role: APP_ROLES.join() },
	{
		email: "website@example.com",
		name: "Local Website",
		role: "manage_website",
	},
	{ email: "hr@example.com", name: "Local HR", role: "manage_employees" },
	{ email: "users@example.com", name: "Local Users", role: "manage_users" },
	{ email: "staff@example.com", name: "Local Staff", role: null },
	{
		email: "noemployee@example.com",
		employee: false,
		name: "Local NoEmployee",
		role: null,
	},
	{ email: "reset@example.com", name: "Local Reset", role: null },
];

const ENV_FILES = {
	"apps/api/.env": `DATABASE_URL=${APP_URL}
MIGRATION_DATABASE_URL=${OWNER_URL}
BETTER_AUTH_URL=http://localhost:3543
BETTER_AUTH_SECRET=${randomBytes(32).toString("hex")}
TRUSTED_ORIGINS=https://localhost:3444
AUTH_RESET_URL=https://localhost:3444/reset-password
ELECTRIC_URL=http://localhost:3530
ELECTRIC_SECRET=local-dev-electric-secret
# Cloudflare's published always-passes test secret.
CLOUDFLARE_TURNSTILE_SECRETKEY=1x0000000000000000000000000000000AA
PORT=3543
# RESEND_API_KEY and EMAIL_FROM are unset, so invite and password-reset mail is not sent.
`,
	"apps/central/.env": `VITE_API_URL=https://localhost:3443
VITE_APP_NAME=MCMEC Central
VITE_DOMAIN_NAME=localhost
VITE_ASSETS_ORIGIN=https://localhost:3443
`,
	"apps/public/.env": `# Cloudflare's published always-passes test site key.
VITE_CLOUDFLARE_TURNSTILE_SITEKEY=1x00000000000000000000AA
API_URL=http://localhost:3543
VITE_ASSETS_ORIGIN=https://localhost:3443
`,
};

const fromHere = (path: string) =>
	fileURLToPath(new URL(path, import.meta.url));

async function writeEnvFiles(): Promise<void> {
	for (const [path, contents] of Object.entries(ENV_FILES)) {
		try {
			// `wx` fails on an existing file, so a customised one is never overwritten.
			await writeFile(fromHere(`../../../../${path}`), contents, {
				flag: "wx",
			});
			console.log(`· wrote ${path}`);
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
			console.log(`· kept existing ${path}`);
		}
	}
}

/** The role and grants described, but not executed, in section 3 of `db/triggers.sql`. */
const APP_ROLE_SQL = `
do $$ begin
	if not exists (select from pg_roles where rolname = 'app_rw') then
		create role app_rw login password 'app_rw';
	end if;
end $$;
grant usage on schema public to app_rw;
grant select, insert, update, delete on all tables in schema public to app_rw;
grant usage, select on all sequences in schema public to app_rw;
revoke insert, update, delete on audit_log from app_rw;
revoke update, delete on notice_postings from app_rw;
`;

/** The date `days` from today, as `YYYY-MM-DD`. */
function day(days: number): string {
	return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

const doc = (text: string) => ({
	content: [{ content: [{ text, type: "text" }], type: "paragraph" }],
	type: "doc",
});

type Db = ReturnType<typeof drizzle<typeof schema>>;

async function seedAccounts(db: Db): Promise<void> {
	for (const { email, employee, name, role } of ACCOUNTS) {
		const [existing] = await db
			.select({ id: schema.users.id })
			.from(schema.users)
			.where(eq(schema.users.email, email));
		if (existing) continue;
		const password = await hashPassword(PASSWORD);
		await db.transaction(async (tx) => {
			const [user] = await tx
				.insert(schema.users)
				.values({ email, emailVerified: true, name, role })
				.returning({ id: schema.users.id });
			if (!user) throw new Error(`could not create ${email}`);
			await tx.insert(schema.accounts).values({
				accountId: user.id,
				password,
				providerId: "credential",
				userId: user.id,
			});
			if (employee === false) return;
			await tx
				.insert(schema.employees)
				.values({ displayName: name, email, userId: user.id });
		});
		console.log(`· created ${email}`);
	}
}

/** A little of everything the Apps list. Skipped once any municipality exists. */
async function seedContent(db: Db): Promise<void> {
	if ((await db.$count(schema.municipalities)) > 0) return;
	await db.transaction(async (tx) => {
		const towns = await tx
			.insert(schema.municipalities)
			.values([{ name: "Edison" }, { name: "New Brunswick" }])
			.returning({ id: schema.municipalities.id });
		await tx
			.insert(schema.zipCodes)
			.values({ city: "Edison", code: "08817", state: "NJ" });
		const [noticeType] = await tx
			.insert(schema.noticeTypes)
			.values({ name: "Sample Notice" })
			.returning({ id: schema.noticeTypes.id });
		const [documentType] = await tx
			.insert(schema.documentTypes)
			.values({ name: "Sample Document" })
			.returning({ id: schema.documentTypes.id });
		const [insecticide] = await tx
			.insert(schema.insecticides)
			.values({
				activeIngredient: "Sample ingredient",
				activeIngredientUrl: "https://example.com/ingredient",
				labelUrl: "https://example.com/label",
				msdsUrl: "https://example.com/sds",
				tradeName: "Sample Product",
				typeName: "Adulticide",
			})
			.returning({ id: schema.insecticides.id });
		if (!noticeType || !documentType || !insecticide) {
			throw new Error("could not create the sample lookups");
		}
		await tx.insert(schema.notices).values([
			{
				content: doc("A published sample notice."),
				isPublished: true,
				noticeDate: day(0),
				noticeTypeId: noticeType.id,
				title: "Published sample notice",
			},
			{
				content: doc("A draft the public site must not show."),
				noticeDate: day(0),
				noticeTypeId: noticeType.id,
				title: "Draft sample notice",
			},
		]);
		await tx.insert(schema.documents).values({
			documentTypeId: documentType.id,
			fiscalYear: new Date().getFullYear(),
			isPublished: true,
			url: "https://example.com/document.pdf",
		});
		await tx.insert(schema.meetings).values({
			location: "Sample meeting room",
			meetingAt: new Date(`${day(14)}T20:00:00Z`),
			name: "Sample Commission Meeting",
		});
		const [mission] = await tx
			.insert(schema.spraySchedules)
			.values({
				areaDescription: "Sample area",
				endTime: "23:00",
				insecticideId: insecticide.id,
				missionDate: day(7),
				rainDate: day(8),
				startTime: "19:00",
			})
			.returning({ id: schema.spraySchedules.id });
		if (!mission) throw new Error("could not create the sample mission");
		await tx.insert(schema.sprayScheduleMunicipalities).values(
			towns.map((town) => ({
				municipalityId: town.id,
				sprayScheduleId: mission.id,
			})),
		);
		await tx
			.insert(schema.holidays)
			.values({ name: "Sample Holiday", observedOn: day(10) });
		await tx
			.insert(schema.staffEvents)
			.values({ endsOn: day(5), startsOn: day(3), title: "Sample training" });
		await tx.insert(schema.jobPostings).values({
			content: doc("A sample opening."),
			publishedAt: new Date(),
			title: "Sample Job Posting",
		});
	});
	console.log("· added sample content");
}

function describe({ employee, role }: (typeof ACCOUNTS)[number]): string {
	if (employee === false) return "no linked Employee";
	if (role === APP_ROLES.join()) return "every App Role";
	return role ?? "no App Role";
}

await writeEnvFiles();
const pool = new Pool({ connectionString: OWNER_URL });
try {
	const db = drizzle(pool, { schema });
	await migrate(db, { migrationsFolder: fromHere("../../drizzle") });
	await pool.query(await readFile(fromHere("../db/triggers.sql"), "utf8"));
	await pool.query(APP_ROLE_SQL);
	console.log("· migrations, triggers and grants applied");
	await seedAccounts(db);
	await seedContent(db);
} finally {
	await pool.end();
}
console.log(`
Ready. Run \`caddy run\` and \`pnpm dev\` in separate terminals, then sign in at
https://localhost:3444 with password "${PASSWORD}":
${ACCOUNTS.map((a) => `  ${a.email}  ${describe(a)}`).join("\n")}`);
