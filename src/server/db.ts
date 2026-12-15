import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

const cache = globalThis as unknown as { schoolbridgeDb?: PrismaClient };
const connectionString = process.env.DATABASE_URL;
export const db = cache.schoolbridgeDb ?? new PrismaClient({
  adapter: new PrismaPg({
    connectionString: connectionString || "postgresql://localhost:5432/schoolbridge",
    max: Number(process.env.DB_POOL_SIZE ?? 10),
    connectionTimeoutMillis: 5000,
  }),
});
if (process.env.NODE_ENV !== "production") cache.schoolbridgeDb = db;
