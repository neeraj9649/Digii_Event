import "dotenv/config";
import { createOrganisation } from "../src/server/bootstrap";
import { db } from "../src/server/db";

try {
  if (process.env.NODE_ENV === "production" && !process.env.APP_URL?.startsWith("https://")) {
    throw new Error("Set APP_URL to the public HTTPS origin before bootstrapping.");
  }
  const result = await createOrganisation({
    slug: process.env.BOOTSTRAP_ORG_SLUG ?? "", name: process.env.BOOTSTRAP_ORG_NAME ?? "",
    email: process.env.BOOTSTRAP_ADMIN_EMAIL ?? "", admin: process.env.BOOTSTRAP_ADMIN_NAME ?? "",
    password: process.env.BOOTSTRAP_ADMIN_PASSWORD ?? "",
  });
  console.log("Organisation created. Enrol the administrator with this authenticator setup key:", result.secret);
} catch (error) {
  console.error(error instanceof Error ? error.message : "Bootstrap failed.");
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
