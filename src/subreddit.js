export class SubredditInputError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "SubredditInputError";
    this.code = code;
  }
}

const SUBREDDIT_NAME = /^[A-Za-z0-9_]{2,21}$/;

export function parseSubredditInput(input) {
  if (typeof input !== "string") {
    throw new SubredditInputError("invalid", "Enter a subreddit name or Reddit URL.");
  }

  const value = input.trim();
  const shortName = value.match(/^r\/([A-Za-z0-9_]{2,21})\/?$/i);
  if (shortName) {
    return shortName[1].toLowerCase();
  }

  let url;
  try {
    url = new URL(value);
  } catch {
    throw new SubredditInputError(
      "invalid",
      "Enter a name like r/smallbusiness or a Reddit subreddit URL.",
    );
  }

  const allowedHosts = new Set(["reddit.com", "www.reddit.com", "old.reddit.com"]);
  const nameFromPath = url.pathname.match(/^\/r\/([A-Za-z0-9_]{2,21})\/?$/i);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    !allowedHosts.has(url.hostname.toLowerCase()) ||
    !nameFromPath ||
    !SUBREDDIT_NAME.test(nameFromPath[1])
  ) {
    throw new SubredditInputError(
      "invalid",
      "Enter a valid Reddit subreddit URL or a name like r/smallbusiness.",
    );
  }

  return nameFromPath[1].toLowerCase();
}

export function addSubredditToList(subreddits, input, limit = 15) {
  const name = parseSubredditInput(input);
  const exists = subreddits.some((subreddit) => {
    const currentName = typeof subreddit === "string" ? subreddit : subreddit.name;
    return currentName.toLowerCase() === name;
  });

  if (exists) {
    throw new SubredditInputError("duplicate", `r/${name} is already being tracked.`);
  }
  if (subreddits.length >= limit) {
    throw new SubredditInputError("limit", `You can track up to ${limit} subreddits.`);
  }

  return [...subreddits, { name, active: true }];
}
