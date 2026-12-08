import { appendFileSync } from "node:fs";

function requiredEnv(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing ${name}. See README.md for deployment setup.`);
  return value;
}

async function readVercel(url, token, resource) {
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    redirect: "error",
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`Could not read the Vercel ${resource} (HTTP ${response.status}).`);
  return response.json();
}

try {
  const projectId = requiredEnv("VERCEL_PROJECT_ID");
  const orgId = requiredEnv("VERCEL_ORG_ID");
  const token = requiredEnv("VERCEL_TOKEN");
  const projectUrl = new URL(`https://api.vercel.com/v9/projects/${encodeURIComponent(projectId)}`);
  if (orgId.startsWith("team_")) projectUrl.searchParams.set("teamId", orgId);
  const project = await readVercel(projectUrl, token, "project");
  if (!/^prj_[\w-]+$/.test(project.id ?? "") || !/^[\w-]+$/.test(project.accountId ?? "")) {
    throw new Error("Vercel did not return valid project and account IDs.");
  }
  if ((orgId.startsWith("team_") || orgId.startsWith("user_")) && project.accountId !== orgId) {
    throw new Error("VERCEL_ORG_ID does not own the configured Vercel project.");
  }
  if (project.resourceConfig?.fluid === false) {
    throw new Error("Enable Fluid Compute in the Vercel project's Functions settings to deploy Colyseus WebSockets.");
  }
  if (project.autoExposeSystemEnvs === false) {
    throw new Error("Enable System Environment Variables in Vercel so production checks can identify the deployed version.");
  }
  const envUrl = new URL(`https://api.vercel.com/v10/projects/${project.id}/env`);
  if (project.accountId.startsWith("team_")) envUrl.searchParams.set("teamId", project.accountId);
  const { envs } = await readVercel(envUrl, token, "project environment");
  if (!Array.isArray(envs)) throw new Error("Vercel returned an unexpected environment variable list.");

  const keys = new Set(envs.filter(({ target }) => target?.includes("production")).map(({ key }) => key));
  const upstash = ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"];
  const kv = ["KV_REST_API_URL", "KV_REST_API_TOKEN"];
  const required = upstash.some((key) => keys.has(key)) ? upstash : kv;
  if (!required.every((key) => keys.has(key))) {
    throw new Error("Connect Upstash Redis to the Vercel Production environment before deploying.");
  }
  if (process.env.GITHUB_ENV) {
    console.log(`::add-mask::${project.id}`);
    console.log(`::add-mask::${project.accountId}`);
    appendFileSync(process.env.GITHUB_ENV, `VERCEL_PROJECT_ID=${project.id}\nVERCEL_ORG_ID=${project.accountId}\n`);
  }
  console.log("Found the linked Redis credentials in Vercel Production.");
} catch (error) {
  console.error(error instanceof Error ? error.message : "Could not verify the linked Redis.");
  process.exitCode = 1;
}
