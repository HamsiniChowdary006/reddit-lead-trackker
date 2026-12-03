export const REDDIT_USER_AGENT =
  "web:agentsforyou-reddit-lead-tracker:v1.0 (read-only lead research)";

export class RedditApiError extends Error {
  constructor(operation, status = null, reason = "http") {
    const message =
      reason === "network"
        ? `Reddit ${operation} request failed due to a network error.`
        : reason === "invalid_json"
          ? `Reddit ${operation} response was not valid JSON.`
          : `Reddit ${operation} request failed with HTTP ${status}.`;
    super(message);
    this.name = "RedditApiError";
    this.operation = operation;
    this.status = status;
  }
}

async function requestJson(fetchImpl, url, init, operation) {
  let response;
  try {
    response = await fetchImpl(url, init);
  } catch {
    throw new RedditApiError(operation, null, "network");
  }

  if (!response.ok) {
    throw new RedditApiError(operation, response.status);
  }

  try {
    return await response.json();
  } catch {
    throw new RedditApiError(operation, response.status, "invalid_json");
  }
}

export function createRedditClient({
  clientId,
  clientSecret,
  fetchImpl = fetch,
  userAgent = REDDIT_USER_AGENT,
}) {
  if (!clientId || !clientSecret) {
    throw new Error("Reddit client credentials are required.");
  }

  return {
    async getAppOnlyToken() {
      const credentials = btoa(`${clientId}:${clientSecret}`);
      const token = await requestJson(
        fetchImpl,
        "https://www.reddit.com/api/v1/access_token",
        {
          method: "POST",
          headers: {
            Authorization: `Basic ${credentials}`,
            "Content-Type": "application/x-www-form-urlencoded",
            "User-Agent": userAgent,
          },
          body: "grant_type=client_credentials",
        },
        "app-only token",
      );

      if (typeof token.access_token !== "string" || !token.access_token) {
        throw new RedditApiError("app-only token", 200, "invalid_json");
      }
      return token.access_token;
    },

    async fetchNewestPosts(subreddit, limit, accessToken) {
      if (!/^[A-Za-z0-9_]{2,21}$/.test(subreddit)) {
        throw new Error("Invalid subreddit name in the active-sub list.");
      }
      if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
        throw new Error("Reddit listing limit must be between 1 and 50.");
      }
      if (!accessToken) {
        throw new Error("A Reddit app-only access token is required.");
      }

      const url = new URL(
        `https://oauth.reddit.com/r/${encodeURIComponent(subreddit)}/new`,
      );
      url.searchParams.set("limit", String(limit));

      const listing = await requestJson(
        fetchImpl,
        url,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "User-Agent": userAgent,
          },
        },
        `new posts for r/${subreddit}`,
      );

      if (!Array.isArray(listing?.data?.children)) {
        throw new RedditApiError(
          `new posts for r/${subreddit}`,
          200,
          "invalid_json",
        );
      }
      return listing.data.children.slice(0, limit).map((child) => child?.data);
    },
  };
}
