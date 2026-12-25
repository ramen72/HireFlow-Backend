import "dotenv/config";
import bcrypt from "bcrypt";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type OrganizationRole, type Role } from "../src/generated/prisma/client.js";

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });

// Dev-only seed credentials. Keep in sync with HireFlow-Frontend/lib/seed-accounts.ts
// (the login page's "Quick sign-in" buttons use the same emails/passwords).
const SEED_PASSWORD = "HireFlow@2026";
const SEED_ORGANIZATION = { name: "HireFlow Demo", slug: "hireflow-demo" };

type SeedAccount = {
  name: string;
  email: string;
  role: Role;
  /** Organization membership role in the seeded organization (none for platform admins). */
  orgRole?: OrganizationRole;
  password?: string;
};

const superAdminEmail = process.env.SUPER_ADMIN_EMAIL ?? "superadmin@hireflow.test";
const superAdminPassword = process.env.SUPER_ADMIN_PASSWORD ?? SEED_PASSWORD;

const SEED_ACCOUNTS: SeedAccount[] = [
  { name: "Super Admin", email: superAdminEmail, role: "SUPER_ADMIN", password: superAdminPassword },
  // A second super admin so peer super-admin actions (e.g. demoting another super admin) can be tested.
  { name: "Super Admin 2", email: "superadmin2@hireflow.test", role: "SUPER_ADMIN" },
  { name: "Organization Admin", email: "orgadmin@hireflow.test", role: "ORGANIZATION_ADMIN", orgRole: "ORGANIZATION_ADMIN" },
  { name: "Recruiter", email: "recruiter@hireflow.test", role: "RECRUITER", orgRole: "RECRUITER" },
  { name: "HR Manager", email: "hr@hireflow.test", role: "HR", orgRole: "HR" },
  { name: "Hiring Manager", email: "hiringmanager@hireflow.test", role: "HIRING_MANAGER", orgRole: "HIRING_MANAGER" },
  { name: "Interviewer", email: "interviewer@hireflow.test", role: "INTERVIEWER", orgRole: "INTERVIEWER" },
  { name: "Candidate", email: "candidate@hireflow.test", role: "CANDIDATE", orgRole: "CANDIDATE" }
];

const SEED_PLANS = [
  {
    code: "FREE",
    name: "Free",
    description: "Basic recruiting for small teams",
    price: 0,
    currency: "USD",
    interval: "MONTHLY" as const,
    maxActiveJobs: 3,
    maxMembers: 5,
    features: ["Up to 3 active jobs", "Up to 5 team members", "Basic pipeline"],
    stripePriceId: null,
    isActive: true
  },
  {
    code: "PRO",
    name: "Pro",
    description: "Advanced pipelines, interviews, and analytics",
    price: 29,
    currency: "USD",
    interval: "MONTHLY" as const,
    maxActiveJobs: 25,
    maxMembers: 20,
    features: ["Up to 25 active jobs", "Up to 20 team members", "Advanced analytics"],
    stripePriceId: process.env.STRIPE_PRO_PRICE_ID ?? "price_pro_replace_with_real_id",
    isActive: true
  },
  {
    code: "ENTERPRISE",
    name: "Enterprise",
    description: "Unlimited hiring with priority support",
    price: 99,
    currency: "USD",
    interval: "MONTHLY" as const,
    maxActiveJobs: 999,
    maxMembers: 999,
    features: ["Unlimited active jobs", "Unlimited team members", "Priority support"],
    stripePriceId: process.env.STRIPE_ENTERPRISE_PRICE_ID ?? "price_enterprise_replace_with_real_id",
    isActive: true
  }
];

async function main(): Promise<void> {
  const passwordHashes = new Map<string, string>();
  async function hashFor(password: string): Promise<string> {
    let hash = passwordHashes.get(password);
    if (!hash) {
      hash = await bcrypt.hash(password, 12);
      passwordHashes.set(password, hash);
    }
    return hash;
  }

  const users = new Map<string, { id: string }>();
  for (const account of SEED_ACCOUNTS) {
    const passwordHash = await hashFor(account.password ?? SEED_PASSWORD);
    const user = await prisma.user.upsert({
      where: { email: account.email },
      // Re-running the seed restores the known dev password and active/verified state.
      update: { name: account.name, role: account.role, status: "ACTIVE", passwordHash, emailVerifiedAt: new Date() },
      create: {
        name: account.name,
        email: account.email,
        passwordHash,
        role: account.role,
        status: "ACTIVE",
        emailVerifiedAt: new Date()
      },
      select: { id: true }
    });
    users.set(account.email, user);
  }

  const orgAdmin = SEED_ACCOUNTS.find((account) => account.role === "ORGANIZATION_ADMIN");
  if (!orgAdmin) throw new Error("Seed organization admin account is missing");
  const orgAdminId = users.get(orgAdmin.email)!.id;

  const organization = await prisma.organization.upsert({
    where: { slug: SEED_ORGANIZATION.slug },
    update: { name: SEED_ORGANIZATION.name, status: "ACTIVE", deletedAt: null },
    create: {
      name: SEED_ORGANIZATION.name,
      slug: SEED_ORGANIZATION.slug,
      industry: "Recruitment Technology",
      email: "hello@hireflow.test",
      status: "ACTIVE",
      createdById: orgAdminId
    }
  });

  for (const account of SEED_ACCOUNTS) {
    if (!account.orgRole) continue;
    const userId = users.get(account.email)!.id;
    await prisma.organizationMember.upsert({
      where: { organizationId_userId: { organizationId: organization.id, userId } },
      update: { role: account.orgRole },
      create: { organizationId: organization.id, userId, role: account.orgRole }
    });
  }

  for (const plan of SEED_PLANS) {
    await prisma.plan.upsert({
      where: { code: plan.code },
      update: {
        name: plan.name,
        description: plan.description,
        price: plan.price,
        currency: plan.currency,
        interval: plan.interval,
        maxActiveJobs: plan.maxActiveJobs,
        maxMembers: plan.maxMembers,
        features: plan.features,
        stripePriceId: plan.stripePriceId,
        isActive: plan.isActive
      },
      create: plan
    });
  }

  console.log(`Seeded ${SEED_ACCOUNTS.length} accounts (organization: ${organization.name}, id: ${organization.id}):`);
  for (const account of SEED_ACCOUNTS) {
    const password = account.password ?? SEED_PASSWORD;
    console.log(`  ${account.role.padEnd(18)} ${account.email}  ${password}`);
  }

  console.log(`Seeded ${SEED_PLANS.length} billing plans:`);
  for (const plan of SEED_PLANS) {
    console.log(`  ${plan.code.padEnd(12)} $${plan.price}/${plan.interval.toLowerCase()}  (${plan.stripePriceId ?? "no stripe price"})`);
  }
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (error: unknown) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });