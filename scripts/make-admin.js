/**
 * Give (or remove) admin rights from the command line.
 *
 *   npm run make-admin -- someone@example.com
 *   npm run make-admin -- someone@example.com --remove
 *
 * This is the only way to create the FIRST admin. After that,
 * admins can promote other users from the Admin dashboard.
 */
import "dotenv/config";

const email = process.argv[2]?.trim().toLowerCase();
const remove = process.argv.includes("--remove");

if (!email || !email.includes("@")) {
    console.error("Usage: npm run make-admin -- user@example.com [--remove]");
    process.exit(1);
}

if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL is missing in .env");
    process.exit(1);
}

const { prisma } = await import("../src/config/db.js");

try {
    const user = await prisma.user.findUnique({ where: { email } });

    if (!user) {
        console.error(`❌ No user found with email ${email}. Register first, then run this again.`);
        process.exitCode = 1;
    } else {
        const updated = await prisma.user.update({
            where: { email },
            data: remove ? { role: "USER" } : { role: "ADMIN", isBanned: false, bannedAt: null },
        });
        console.log(`✅ ${updated.name} (@${updated.username}) is now ${updated.role === "ADMIN" ? "an ADMIN" : "a regular USER"}.`);
        console.log("   They should refresh the app (or log in again) to see the change.");
    }
} catch (err) {
    console.error("❌ Failed:", err.message);
    process.exitCode = 1;
} finally {
    await prisma.$disconnect();
}
