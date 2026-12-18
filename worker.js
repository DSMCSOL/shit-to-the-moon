
const GOAL = 238855 * 5280;
const FEET_PER_TAP = 1000;
const COOLDOWN = 1000;

function json(data, status = 200) {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store"
    }
  });
}

async function getProgress(env) {
  const row = await env.DB.prepare(
    "SELECT total_turds FROM global_progress WHERE id = 1"
  ).first();

  const total = Number(row?.total_turds || 0);
  const height = Math.min(total * FEET_PER_TAP, GOAL);

  return {
    total_turds: total,
    height_feet: height,
    height_miles: height / 5280,
    remaining_miles: (GOAL - height) / 5280,
    progress: (height / GOAL) * 100,
    complete: height >= GOAL
  };
}

async function visitorKey(request) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";

  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(ip)
  );

  return Array.from(new Uint8Array(bytes))
    .map(b => b.toString(16).padStart(2, "0"))
    .join("");
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    try {
      if (url.pathname === "/api/status") {
        return json(await getProgress(env));
      }

      if (url.pathname === "/api/tap") {
        if (request.method !== "POST") {
          return json({ error: "Method not allowed" }, 405);
        }

        const origin = request.headers.get("Origin");

        if (origin !== url.origin) {
          return json({ error: "Forbidden" }, 403);
        }

        const visitor = await visitorKey(request);
        const now = Date.now();

        const results = await env.DB.batch([
          env.DB.prepare(`
            INSERT INTO tap_limits (visitor_id, last_tap)
            VALUES (?, ?)
            ON CONFLICT(visitor_id) DO UPDATE
            SET last_tap = excluded.last_tap
            WHERE tap_limits.last_tap <= ?
          `).bind(visitor, now, now - COOLDOWN),

          env.DB.prepare(`
            UPDATE global_progress
            SET total_turds = total_turds + 1,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = 1
              AND changes() = 1
              AND total_turds < ?
          `).bind(Math.ceil(GOAL / FEET_PER_TAP))
        ]);

        const progress = await getProgress(env);
        const accepted = results[1].meta.changes > 0;

        return json({
          ...progress,
          accepted,
          cooldown_ms: COOLDOWN,
          message: accepted
            ? "SHIT ADDED!"
            : progress.complete
              ? "MISSION COMPLETE!"
              : "WAIT FOR THE NEXT SHIT!"
        }, accepted || progress.complete ? 200 : 429);
      }

      if (url.pathname === "/share") {
        const base = url.origin;

        return new Response(`<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<title>SHIT TO THE MOON</title>
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="SHIT TO THE MOON">
<meta name="twitter:description" content="One global mission. 238,855 miles of dog shit.">
<meta name="twitter:image" content="${base}/card.png">
<meta property="og:title" content="SHIT TO THE MOON">
<meta property="og:description" content="Help us build the biggest pile of dog shit in history.">
<meta property="og:image" content="${base}/card.png">
<meta property="og:url" content="${base}/share">
<meta http-equiv="refresh" content="0;url=/">
</head>
<body>
<a href="/">ADD SHIT</a>
</body>
</html>`, {
          headers: {
            "Content-Type": "text/html; charset=UTF-8"
          }
        });
      }

      const allowed = [
        "/",
        "/index.html",
        "/space.png",
        "/earth.png",
        "/moon.png",
        "/dog.png",
        "/shit.png",
        "/card.png"
      ];

      if (!allowed.includes(url.pathname)) {
        return new Response("Not found", { status: 404 });
      }

      return env.ASSETS.fetch(request);

    } catch (error) {
      console.error(error);

      return json({
        error: "MISSION CONTROL ERROR"
      }, 500);
    }
  }
};
