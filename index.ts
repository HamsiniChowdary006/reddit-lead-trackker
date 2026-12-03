import { createClient } from "npm:@supabase/supabase-js@2";
const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const KW = /missed call|after.hours|receptionist|no.?show|follow.?up|qualif|leads?\b|churn|retention|support ticket|chatbot|automat|manual|spreadsheet|report|looking for someone|hire|zapier|workflow|appointment|booking/i;
const BAD = /\b(we offer|dm me|for hire|i'?m a developer looking|hiring full.?time)\b/i;
const UA = "web:agentsforyou-tracker:v1 (read-only lead research)";

async function redditToken() {
  const r = await fetch("https://www.reddit.com/api/v1/access_token", {
    method: "POST",
    headers: { Authorization: "Basic " + btoa(`${Deno.env.get("REDDIT_CLIENT_ID")}:${Deno.env.get("REDDIT_CLIENT_SECRET")}`),
      "Content-Type": "application/x-www-form-urlencoded", "User-Agent": UA },
    body: "grant_type=client_credentials",
  });
  return (await r.json()).access_token as string;
}

async function score(p: any) {
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": Deno.env.get("ANTHROPIC_API_KEY")!, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({
      model: "claude-haiku-5-5", max_tokens: 300,
      system: `You screen Reddit posts for a small agency that builds custom AI agents. Services: sales_retention, voice_calling, custom_automation, scheduling_followup, customer_support, operations_reporting, lead_gen_qualification, multi_agent. Target clients are businesses in US/UK/Canada/Australia. Return ONLY JSON: {"buyer":true|false,"service":"<one service or none>","region":"US|UK|CA|AU|unknown","intent":0-10,"reason":"<one sentence>"}. buyer=false for developers seeking work, competitors, advertisers, hobbyists, or posts with no real need.`,
      messages: [{ role: "user", content: `r/${p.subreddit}\nTitle: ${p.title}\n\n${(p.selftext || "").slice(0, 1500)}` }],
    }),
  });
  const t = (await r.json()).content?.[0]?.text ?? "{}";
  try { return JSON.parse(t.replace(/```json|```/g, "").trim()); } catch { return null; }
}

Deno.serve(async (req) => {
  if (req.headers.get("x-cron-secret") !== Deno.env.get("CRON_SECRET")) return new Response("no", { status: 401 });
  const { data: subs } = await sb.from("subreddits").select("name").eq("active", true);
  const token = await redditToken();
  let added = 0;
  for (const { name } of subs ?? []) {
    const res = await fetch(`https://oauth.reddit.com/r/${name}/new?limit=50`, { headers: { Authorization: `bearer ${token}`, "User-Agent": UA } });
    if (!res.ok) continue;
    const posts = (await res.json()).data.children.map((c: any) => c.data)
      .filter((p: any) => KW.test(p.title + " " + p.selftext) && !BAD.test(p.title + " " + p.selftext));
    const { data: seen } = await sb.from("leads").select("post_id").in("post_id", posts.map((p: any) => p.id));
    const seenIds = new Set((seen ?? []).map((s) => s.post_id));
    for (const p of posts.filter((p: any) => !seenIds.has(p.id))) {
      const s = await score(p);
      if (!s?.buyer || s.intent < 5) continue;
      await sb.from("leads").insert({
        post_id: p.id, subreddit: name, title: p.title, body: (p.selftext || "").slice(0, 2000),
        url: "https://reddit.com" + p.permalink, author: p.author, created_utc: new Date(p.created_utc * 1000).toISOString(),
        service: s.service, region: s.region, intent_score: s.intent, reason: s.reason,
      });
      added++;
    }
  }
  return new Response(JSON.stringify({ added }));
});
