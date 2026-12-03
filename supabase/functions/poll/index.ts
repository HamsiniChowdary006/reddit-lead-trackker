import { createClient } from "npm:@supabase/supabase-js@2.120.0";
import { createAlertClient } from "./alert.js";
import { createClaudeClient } from "./claude.js";
import { createPollHandler } from "./handler.js";
import { createRedditClient } from "./reddit.js";

function requiredEnv(name: string): string {
  const value = Deno.env.get(name);
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

const supabase = createClient(
  requiredEnv("SUPABASE_URL"),
  requiredEnv("SUPABASE_SERVICE_ROLE_KEY"),
);
const reddit = createRedditClient({
  clientId: requiredEnv("REDDIT_CLIENT_ID"),
  clientSecret: requiredEnv("REDDIT_CLIENT_SECRET"),
});
const claude = createClaudeClient({
  apiKey: requiredEnv("ANTHROPIC_API_KEY"),
});
const alertWebhookUrl = Deno.env.get("ALERT_WEBHOOK_URL");
const alert = alertWebhookUrl
  ? createAlertClient({ webhookUrl: alertWebhookUrl })
  : null;

const db = {
  async getPollingEnabled() {
    const { data, error } = await supabase
      .from("settings")
      .select("value")
      .eq("key", "polling_enabled")
      .maybeSingle();
    if (error) throw error;
    if (typeof data?.value !== "boolean") {
      throw new Error("Polling setting is missing or invalid.");
    }
    return data.value;
  },

  async getActiveSubreddits() {
    const { data, error } = await supabase
      .from("subreddits")
      .select("name")
      .eq("active", true)
      .order("added_at", { ascending: true });
    if (error) throw error;
    return data ?? [];
  },

  async getScoringSettings() {
    const { data, error } = await supabase
      .from("settings")
      .select("key, value")
      .in("key", ["intent_threshold", "max_llm_calls_per_run", "alerts_enabled"]);
    if (error) throw error;
    return Object.fromEntries((data ?? []).map(({ key, value }) => [key, value]));
  },

  async getSeenPostIds(postIds: string[]) {
    if (postIds.length === 0) return [];
    const { data, error } = await supabase
      .from("leads")
      .select("post_id")
      .in("post_id", postIds);
    if (error) throw error;
    return (data ?? []).map(({ post_id }) => post_id);
  },

  async insertLeads(leads: Record<string, unknown>[]) {
    if (leads.length === 0) return 0;
    const { data, error } = await supabase
      .from("leads")
      .upsert(leads, { onConflict: "post_id", ignoreDuplicates: true })
      .select("post_id");
    if (error) throw error;
    return (data ?? []).map(({ post_id }) => post_id);
  },

  async createPollRun(run: Record<string, unknown>) {
    const { data, error } = await supabase
      .from("poll_runs")
      .insert(run)
      .select("id")
      .single();
    if (error) throw error;
    return data.id;
  },

  async completePollRun(id: number, result: Record<string, unknown>) {
    const { data, error } = await supabase
      .from("poll_runs")
      .update(result)
      .eq("id", id)
      .select("id")
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new Error("Poll run log was not found during finalization.");
  },
};

Deno.serve(
  createPollHandler({
    reddit,
    claude,
    db,
    alert,
    cronSecret: requiredEnv("CRON_SECRET"),
  }),
);
