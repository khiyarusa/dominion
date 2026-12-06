import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { ZodError } from "zod";
import { routes } from "./routes.js";
import type { App } from "./session.js";
import { tickDueOperations } from "./war.js";
import { dailySnapshot } from "./settle.js";

const app = new Hono<App>();

app.use("*", async (c, next) => {
  const requestId = crypto.randomUUID();
  c.header("x-request-id", requestId);
  await next();
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "strict-origin-when-cross-origin");
  c.header("X-Frame-Options", "DENY");
  c.header("Permissions-Policy", "geolocation=(), microphone=(), camera=()");
  c.header("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  c.header(
    "Content-Security-Policy",
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  );
  if (c.req.path.startsWith("/api/")) c.header("Cache-Control", "no-store");
});

app.route("/", routes);

app.notFound((c) => {
  if (c.req.path.startsWith("/api/")) return c.json({ ok: false, error: "not_found" }, 404);
  return c.env.ASSETS.fetch(c.req.raw);
});

app.onError((err, c) => {
  if (err instanceof HTTPException) {
    return c.json({ ok: false, error: err.message || "error" }, err.status);
  }
  if (err instanceof ZodError) {
    return c.json({ ok: false, error: "invalid_input" }, 400);
  }
  console.error(
    JSON.stringify({
      level: "error",
      requestId: c.res.headers.get("x-request-id"),
      path: c.req.path,
      message: err instanceof Error ? err.message : String(err),
    }),
  );
  return c.json({ ok: false, error: "internal_error" }, 500);
});

async function handleCron(env: App["Bindings"], cron: string): Promise<void> {
  try {
    if (cron.startsWith("0 0") || cron === "0 0 * * *") {
      const day = new Date().toISOString().slice(0, 10);
      const n = await dailySnapshot(env.DB, day);
      console.log(JSON.stringify({ level: "info", job: "daily_settlement", day, countries: n }));
    } else {
      const n = await tickDueOperations(env.DB, 20);
      if (n > 0) console.log(JSON.stringify({ level: "info", job: "operation_ticks", ticks: n }));
    }
  } catch (err) {
    console.error(JSON.stringify({ level: "error", job: "cron", cron, message: err instanceof Error ? err.message : String(err) }));
  }
}

export default {
  fetch: (req: Request, env: App["Bindings"], ctx: ExecutionContext) => app.fetch(req, env, ctx),
  scheduled: (event: ScheduledController, env: App["Bindings"], ctx: ExecutionContext) => {
    ctx.waitUntil(handleCron(env, event.cron));
  },
};
