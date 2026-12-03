import { createClient } from "npm:@supabase/supabase-js@2.120.0";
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

const db = {
  async getActiveSubreddits() {
    const { data, error } = await supabase
      .from("subreddits")
      .select("name")
      .eq("active", true)
      .order("added_at", { ascending: true });
    if (error) throw error;
    return data ?? [];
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
    return data?.length ?? 0;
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
    db,
    cronSecret: requiredEnv("CRON_SECRET"),
  }),
);
