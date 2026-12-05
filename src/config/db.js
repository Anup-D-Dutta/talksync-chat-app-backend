import { PrismaPg } from "@prisma/adapter-pg";
import prismaPkg from "../generated/prisma/index.js";

const { PrismaClient, Prisma } = prismaPkg;

/**
 * One shared Prisma client for the whole app (Prisma 7 + node-postgres adapter).
 * Connection string comes from DATABASE_URL in .env, e.g.
 * postgresql://postgres:password@localhost:5432/talksync
 */
const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });

export const prisma = new PrismaClient({ adapter });

export { Prisma };

const connectDB = async () => {
    try {
        await prisma.$queryRaw`SELECT 1`;
        console.log("✅ PostgreSQL connected");
    } catch (error) {
        console.error("❌ PostgreSQL connection failed:", error.message);
        console.error("   Check DATABASE_URL in .env and that PostgreSQL is running.");
        process.exit(1);
    }
};

export default connectDB;
