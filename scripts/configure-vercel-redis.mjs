import { createHash, randomUUID } from "node:crypto";

const redisKeys = ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"];
const kvKeys = ["KV_REST_API_URL", "KV_REST_API_TOKEN"];
const upstashApi = "https://api.upstash.com/v2/redis";

function requiredEnv(name) {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing ${name}. See the deployment setup in README.md.`);
  }
  return value;
}

async function requestJson(label, url, authorization, body) {
  const hasBody = body !== undefined;
  const headers = { Authorization: authorization };
  if (hasBody) {
    headers["Content-Type"] = "application/json";
  }

  const response = await fetch(url, {
    method: hasBody ? "POST" : "GET",
    headers,
    body: hasBody ? JSON.stringify(body) : undefined,
    redirect: "error",
    signal: AbortSignal.timeout(30_000),
  }).catch(() => {
    throw new Error(`${label} failed to connect or timed out.`);
  });
  if (!response.ok) {
    throw new Error(`${label} failed (HTTP ${response.status}).`);
  }
  return response.json().catch(() => {
    throw new Error(`${label} returned an invalid response.`);
  });
}

async function provisionRedis(projectId) {
  const email = requiredEnv("UPSTASH_EMAIL");
  const apiKey = requiredEnv("UPSTASH_API_KEY");
  const auth = `Basic ${Buffer.from(`${email}:${apiKey}`, "utf8").toString("base64")}`;
  const suffix = createHash("sha256").update(projectId).digest("hex").slice(0, 12);
  const databaseName = `astro-guilds-${suffix}`;
  const databases = await requestJson("List Upstash databases", `${upstashApi}/databases`, auth);
  if (!Array.isArray(databases)) {
    throw new Error("The Upstash database list has an unexpected format.");
  }
  const matches = databases.filter((database) => database.database_name === databaseName);
  if (matches.length > 1) {
    throw new Error("Multiple matching Upstash databases exist. Select one with the existing Redis mode.");
  }

  const database = matches[0] ?? await requestJson("Create Upstash database", `${upstashApi}/database`, auth, {
    database_name: databaseName,
    platform: "aws",
    primary_region: process.env.UPSTASH_REDIS_REGION?.trim() || "us-east-1",
    plan: "free",
    eviction: false,
    tls: true,
  });
  const { endpoint, rest_token: token } = database;
  if (!endpoint || !token) {
    throw new Error("Upstash did not return Redis REST credentials. Use the existing Redis mode with a read/write token.");
  }
  const hostname = endpoint.includes(".") ? endpoint : `${endpoint}.upstash.io`;
  console.log(matches.length ? "Found the existing Upstash database." : "Created a free Upstash database.");
  return [`https://${hostname}`, token];
}

async function verifyRedis(value, token) {
  const url = URL.parse(value);
  if (url?.protocol !== "https:" || !url.hostname.endsWith(".upstash.io") ||
      url.username || url.password || url.port || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("Use the HTTPS Redis REST URL from Upstash.");
  }
  if (/[\r\n]/.test(token)) {
    throw new Error("The Redis REST token contains unexpected line breaks.");
  }
  if (process.env.GITHUB_ACTIONS === "true") {
    console.log(`::add-mask::${token}`);
  }
  const result = await requestJson("Write a temporary Redis key", url, `Bearer ${token}`, [
    "EVAL", "return redis.call('SET', KEYS[1], ARGV[1], 'EX', 30)", 1,
    `astro-guilds:deploy-check:${randomUUID()}`, "ok",
  ]);
  if (result?.result !== "OK") {
    throw new Error("Redis rejected the write test. Use a read/write Redis REST token.");
  }
  return url.origin;
}

function verifyLinkedRedis(envs) {
  if (!Array.isArray(envs)) {
    throw new Error("The Vercel environment variable list has an unexpected format.");
  }
  const keys = new Set(envs.filter(({ target }) => target?.includes("production")).map(({ key }) => key));
  const upstashKeysPresent = redisKeys.some((key) => keys.has(key));
  if (!(upstashKeysPresent ? redisKeys : kvKeys).every((key) => keys.has(key))) {
    throw new Error("Add a complete Redis credential pair to Vercel Production or run in existing or provision mode.");
  }
}

async function main() {
  const mode = process.env.REDIS_MODE || "linked";
  if (!["linked", "existing", "provision"].includes(mode)) {
    throw new Error("Redis mode must be linked, existing, or provision.");
  }
  const projectId = requiredEnv("VERCEL_PROJECT_ID");
  const orgId = requiredEnv("VERCEL_ORG_ID");
  const auth = `Bearer ${requiredEnv("VERCEL_TOKEN")}`;
  const envUrl = new URL(`https://api.vercel.com/v10/projects/${encodeURIComponent(projectId)}/env`);
  if (orgId.startsWith("team_")) {
    envUrl.searchParams.set("teamId", orgId);
  }
  const project = await requestJson("Read the Vercel project environment", envUrl, auth);
  if (mode === "linked") {
    verifyLinkedRedis(project.envs);
    console.log("Found Redis credentials in Vercel Production.");
    return;
  }

  const [url, token] = mode === "existing"
    ? redisKeys.map(requiredEnv)
    : await provisionRedis(projectId);
  const values = [await verifyRedis(url, token), token];
  envUrl.searchParams.set("upsert", "true");
  const { created, failed } = await requestJson("Save Vercel Production Redis credentials", envUrl, auth,
    redisKeys.map((key, index) => ({
      key,
      value: values[index],
      type: "sensitive",
      target: ["production"],
    })));
  if (failed?.length || created?.length !== redisKeys.length) {
    throw new Error("Vercel did not save both Redis credentials. Check permissions and existing variable settings.");
  }
  console.log("Verified Redis write access and saved its credentials in Vercel Production.");
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : "Redis configuration failed.");
  process.exitCode = 1;
}
