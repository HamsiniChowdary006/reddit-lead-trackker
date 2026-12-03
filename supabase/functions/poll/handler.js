import { normalizeClaudeScore } from "./claude.js";

const KEYWORD_PATTERN =
  /missed call|after.hours|receptionist|no.?show|follow.?up|qualif|leads?\b|churn|retention|support ticket|chatbot|automat|manual|spreadsheet|report|looking for someone|hire|zapier|workflow|appointment|booking/i;
const SPAM_PATTERN =
  /\b(we offer|dm me|for hire|i'?m a developer looking|hiring full.?time)\b/i;
const MAX_POST_BODY_LENGTH = 2000;

function response(body, status) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

function uniquePosts(posts) {
  const seen = new Set();
  const result = [];
  for (const post of posts) {
    if (!post || typeof post.id !== "string" || !post.id) {
      throw new Error("Reddit returned a post without an id.");
    }
    if (typeof post.title !== "string") {
      throw new Error(`Reddit post ${post.id} did not include a title.`);
    }
    if (!seen.has(post.id)) {
      seen.add(post.id);
      result.push(post);
    }
  }
  return result;
}

function isCandidate(post) {
  const text = `${post.title} ${typeof post.selftext === "string" ? post.selftext : ""}`;
  return KEYWORD_PATTERN.test(text) && !SPAM_PATTERN.test(text);
}

function toLead(post, subreddit) {
  const permalink =
    typeof post.permalink === "string" &&
    post.permalink.startsWith("/") &&
    !post.permalink.startsWith("//")
      ? post.permalink
      : null;
  const createdUtc = Number(post.created_utc);
  const createdAt =
    Number.isFinite(createdUtc) && createdUtc > 0
      ? new Date(createdUtc * 1000).toISOString()
      : null;

  return {
    post_id: post.id,
    subreddit,
    title: post.title,
    body:
      typeof post.selftext === "string"
        ? post.selftext.slice(0, MAX_POST_BODY_LENGTH)
        : "",
    url: permalink ? `https://www.reddit.com${permalink}` : null,
    author: typeof post.author === "string" ? post.author : null,
    created_utc: createdAt,
    status: "new",
  };
}

function errorRecord(subreddit, stage, error) {
  return {
    subreddit,
    stage,
    status: Number.isInteger(error?.status) ? error.status : null,
    message: error instanceof Error ? error.message : "Unexpected poll error.",
  };
}

function scoreErrorRecord(subreddit, postId, error) {
  return {
    ...errorRecord(subreddit, "score", error),
    post_id: postId,
  };
}

function readSetting(settings, key, fallback, minimum, maximum) {
  const value = settings[key];
  if (value === undefined || value === null) return fallback;
  const number = typeof value === "string" && value.trim() ? Number(value) : value;
  if (!Number.isInteger(number) || number < minimum || number > maximum) {
    throw new Error(
      `Setting ${key} must be an integer between ${minimum} and ${maximum}.`,
    );
  }
  return number;
}

function parseScoringSettings(settings) {
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) {
    throw new Error("Scoring settings must be an object.");
  }
  return {
    intentThreshold: readSetting(settings, "intent_threshold", 5, 0, 10),
    maxLlmCalls: readSetting(settings, "max_llm_calls_per_run", 40, 0, 1000),
  };
}

function timestamp(clock) {
  return clock().toISOString();
}

export function createPollHandler({
  reddit,
  claude,
  db,
  cronSecret,
  logger = console,
  clock = () => new Date(),
}) {
  if (!reddit || !claude || !db || typeof cronSecret !== "string") {
    throw new Error(
      "Poll handler requires Reddit, Claude, database, and cron-secret dependencies.",
    );
  }

  return async function handlePoll(request) {
    if (request.method !== "POST") {
      return response({ error: "Method not allowed." }, 405);
    }
    if (!cronSecret || request.headers.get("x-cron-secret") !== cronSecret) {
      return response({ error: "Unauthorized." }, 401);
    }

    const summary = {
      status: "running",
      subs_checked: 0,
      posts_seen: 0,
      leads_added: 0,
      llm_calls: 0,
      scoring_skipped: 0,
      errors: [],
    };
    const startedAt = timestamp(clock);

    let runId;
    try {
      runId = await db.createPollRun({
        started_at: startedAt,
        status: summary.status,
        subs_checked: 0,
        posts_seen: 0,
        leads_added: 0,
        llm_calls: 0,
        scoring_skipped: 0,
        errors: [],
      });
    } catch (error) {
      logger.error("Could not create poll run log.", errorRecord(null, "run_log", error));
      return response({ error: "Could not create poll run log." }, 500);
    }

    try {
      const subreddits = await db.getActiveSubreddits();
      const scoringSettings = parseScoringSettings(await db.getScoringSettings());
      if (subreddits.length > 0) {
        const accessToken = await reddit.getAppOnlyToken();
        for (const { name } of subreddits) {
          summary.subs_checked += 1;
          let stage = "fetch";
          try {
            const posts = await reddit.fetchNewestPosts(name, 50, accessToken);
            summary.posts_seen += posts.length;

            stage = "prefilter";
            const candidates = uniquePosts(posts).filter(isCandidate);
            if (candidates.length === 0) continue;

            stage = "dedupe";
            const seenIds = new Set(
              await db.getSeenPostIds(candidates.map((post) => post.id)),
            );
            const unseenPosts = candidates.filter((post) => !seenIds.has(post.id));
            if (unseenPosts.length === 0) continue;

            const scoredLeads = [];
            for (const post of unseenPosts) {
              if (summary.llm_calls >= scoringSettings.maxLlmCalls) {
                summary.scoring_skipped += 1;
                continue;
              }

              summary.llm_calls += 1;
              try {
                const score = normalizeClaudeScore(
                  await claude.scorePost({
                    subreddit: name,
                    title: post.title,
                    body:
                      typeof post.selftext === "string"
                        ? post.selftext.slice(0, 1500)
                        : "",
                  }),
                );
                if (!score.buyer || score.intent < scoringSettings.intentThreshold) {
                  continue;
                }
                scoredLeads.push({
                  ...toLead(post, name),
                  service: score.service === "none" ? null : score.service,
                  region: score.region,
                  intent_score: score.intent,
                  reason: score.reason,
                });
              } catch (error) {
                const entry = scoreErrorRecord(name, post.id, error);
                summary.errors.push(entry);
                logger.error(`Claude scoring failed for ${post.id}.`, entry);
              }
            }

            if (scoredLeads.length > 0) {
              stage = "insert";
              const insertedCount = await db.insertLeads(scoredLeads);
              summary.leads_added += insertedCount;
            }
          } catch (error) {
            const entry = errorRecord(name, stage, error);
            summary.errors.push(entry);
            logger.error(`Poll failed for r/${name}.`, entry);
          }
        }
      }

      summary.status = summary.errors.length
        ? "completed_with_errors"
        : "completed";
      await db.completePollRun(runId, {
        ...summary,
        completed_at: timestamp(clock),
      });
      return response({ run_id: runId, ...summary }, 200);
    } catch (error) {
      const entry = errorRecord(null, "run", error);
      summary.status = "failed";
      summary.errors.push(entry);
      logger.error("Poll run failed.", entry);
      try {
        await db.completePollRun(runId, {
          ...summary,
          completed_at: timestamp(clock),
        });
      } catch (logError) {
        logger.error(
          "Could not finalize poll run log.",
          errorRecord(null, "run_log", logError),
        );
      }
      return response({ run_id: runId, ...summary }, 502);
    }
  };
}
