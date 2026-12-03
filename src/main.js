import { createClient } from "@supabase/supabase-js";
import {
  addSubredditToList,
  SubredditInputError,
} from "./subreddit.js";
import "./styles.css";

const app = document.querySelector("#app");
const mockMode = import.meta.env.VITE_MOCK !== "false";
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim() ?? "";
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() ?? "";
const supabase =
  !mockMode && supabaseUrl && supabaseAnonKey
    ? createClient(supabaseUrl, supabaseAnonKey)
    : null;

const mockFixtures = [
  {
    post_id: "demo-lead-1",
    subreddit: "smallbusiness",
    title: "Looking for a better way to follow up with new enquiries",
    service: "scheduling_followup",
    region: "US",
    intent_score: 7,
    reason: "The business is looking for help automating customer follow-ups.",
    url: "https://www.reddit.com/r/smallbusiness/",
  },
];

const state = {
  user: null,
  allowed: false,
  subreddits: [],
  leads: [],
  busy: false,
  notice: "",
  noticeType: "info",
  pageError: "",
  theme: window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light",
};

function element(tag, className = "", text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = String(text);
  return node;
}

function setTheme() {
  document.documentElement.dataset.theme = state.theme;
}

function makeButton(label, className, onClick) {
  const button = element("button", className, label);
  button.type = "button";
  button.addEventListener("click", onClick);
  return button;
}

function makeHeader(user = null) {
  const header = element("header", "app-header");
  const brand = element("div", "brand");
  const brandMark = element("span", "brand-mark", "RL");
  brandMark.setAttribute("aria-hidden", "true");
  const brandName = element("div", "brand-copy");
  brandName.append(
    element("strong", "", "Reddit Lead Tracker"),
    element("span", "brand-caption", "Private team workspace"),
  );
  brand.append(brandMark, brandName);

  const actions = element("div", "header-actions");
  if (user) {
    const identity = element("span", "user-identity", user.email ?? "Signed in");
    actions.append(identity);
  }
  if (mockMode) {
    actions.append(element("span", "mode-badge", "Mock mode"));
  }
  const themeButton = makeButton(
    state.theme === "dark" ? "Light mode" : "Dark mode",
    "button button-quiet",
    () => {
      state.theme = state.theme === "dark" ? "light" : "dark";
      setTheme();
      renderCurrentPage();
    },
  );
  themeButton.setAttribute("aria-pressed", String(state.theme === "dark"));
  actions.append(themeButton);
  header.append(brand, actions);
  return header;
}

function makeNotice(message, type = "info") {
  if (!message) return null;
  const notice = element("p", `notice notice-${type}`, message);
  notice.setAttribute("role", type === "error" ? "alert" : "status");
  return notice;
}

function renderLogin() {
  app.replaceChildren();
  const shell = element("div", "page-shell");
  shell.append(makeHeader());

  const main = element("main", "auth-main");
  const card = element("section", "panel auth-card");
  card.setAttribute("aria-labelledby", "login-title");
  const title = element("h1", "auth-title", "Find the conversations that matter.");
  title.id = "login-title";
  card.append(
    element("span", "eyebrow", "TEAM ACCESS"),
    title,
    element(
      "p",
      "muted",
      "Sign in with an approved Google account to manage tracked subreddits and view leads.",
    ),
  );

  const errorNotice = makeNotice(state.pageError, "error");
  if (errorNotice) card.append(errorNotice);

  if (mockMode) {
    card.append(
      makeButton("Continue as demo team member", "button button-primary button-wide", () => {
        state.user = { email: "demo.member@example.test" };
        state.allowed = true;
        state.subreddits = mockSubreddits;
        state.leads = mockFixtures;
        state.pageError = "";
        renderDashboard();
      }),
      makeButton("Preview the blocked-account screen", "button button-secondary button-wide", () => {
        state.user = { email: "visitor@example.test" };
        state.allowed = false;
        renderBlocked();
      }),
      element("p", "fine-print", "Demo data stays in memory and is never sent to Supabase."),
    );
  } else {
    card.append(
      makeButton("Continue with Google", "button button-primary button-wide", signInWithGoogle),
    );
  }

  main.append(card);
  shell.append(main);
  app.append(shell);
}

function renderBlocked() {
  app.replaceChildren();
  const shell = element("div", "page-shell");
  shell.append(makeHeader());

  const main = element("main", "auth-main");
  const card = element("section", "panel auth-card");
  card.setAttribute("aria-labelledby", "blocked-title");
  const title = element("h1", "auth-title", "This account isn’t on the allowed list");
  title.id = "blocked-title";
  card.append(
    element("span", "status-icon status-icon-warning", "!"),
    title,
    element(
      "p",
      "muted",
      "Your account cannot access this private dashboard. Ask a project administrator to add your Google email to the allowlist.",
    ),
  );
  if (state.user?.email) {
    const email = element("p", "account-label", state.user.email);
    card.append(email);
  }
  const errorNotice = makeNotice(state.pageError, "error");
  if (errorNotice) card.append(errorNotice);

  card.append(
    makeButton("Sign out", "button button-secondary button-wide", signOut),
  );
  main.append(card);
  shell.append(main);
  app.append(shell);
}

function renderLoading(message) {
  app.replaceChildren();
  const shell = element("div", "page-shell");
  shell.append(makeHeader(state.user));
  const main = element("main", "auth-main");
  main.append(element("section", "panel loading-panel", message));
  shell.append(main);
  app.append(shell);
}

function safeHttpUrl(value) {
  if (typeof value !== "string") return "";
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";
  } catch {
    return "";
  }
}

function renderSubredditPanel() {
  const panel = element("section", "panel");
  const heading = element("div", "section-heading");
  heading.append(
    element("div", "", "TRACKING"),
    element("h2", "", `Subreddits (${state.subreddits.length}/15)`),
  );
  panel.append(heading);

  const form = element("form", "subreddit-form");
  const label = element("label", "field-label", "Add a subreddit");
  label.htmlFor = "subreddit-input";
  const row = element("div", "form-row");
  const input = element("input", "text-input");
  input.id = "subreddit-input";
  input.name = "subreddit";
  input.type = "text";
  input.autocomplete = "off";
  input.placeholder = "r/smallbusiness or Reddit URL";
  input.maxLength = 256;
  input.required = true;
  const addButton = element("button", "button button-primary", "Add");
  addButton.type = "submit";
  addButton.disabled = state.busy;
  row.append(input, addButton);
  form.append(label, row);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void addSubreddit(input.value);
  });
  panel.append(form);

  const help = element(
    "p",
    "helper-text",
    "Use r/name or a Reddit subreddit URL. Names must be 2–21 letters, numbers, or underscores.",
  );
  panel.append(help);

  const notice = makeNotice(state.notice, state.noticeType);
  if (notice) panel.append(notice);

  if (state.subreddits.length === 0) {
    panel.append(element("p", "empty-inline", "No subreddits tracked yet."));
    return panel;
  }

  const list = element("ul", "subreddit-list");
  for (const subreddit of state.subreddits) {
    const item = element("li", "subreddit-item");
    const name = element("span", "subreddit-name", `r/${subreddit.name}`);
    const removeButton = makeButton(
      "Remove",
      "button button-danger-quiet",
      () => void deleteSubreddit(subreddit.name),
    );
    removeButton.disabled = state.busy;
    removeButton.setAttribute("aria-label", `Remove r/${subreddit.name}`);
    item.append(name, removeButton);
    list.append(item);
  }
  panel.append(list);
  return panel;
}

function renderLead(lead) {
  const card = element("article", "lead-card");
  const meta = element("div", "lead-meta");
  meta.append(
    element("span", "chip", `r/${lead.subreddit || "unknown"}`),
    element("span", "chip", lead.service || "Uncategorized"),
    element("span", "chip", lead.region || "Region unknown"),
  );
  card.append(meta);

  const title = element("h3", "lead-title");
  const href = safeHttpUrl(lead.url);
  if (href) {
    const link = element("a", "", lead.title || "Untitled lead");
    link.href = href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    title.append(link);
  } else {
    title.textContent = lead.title || "Untitled lead";
  }
  card.append(
    title,
    element("p", "lead-reason", lead.reason || "No summary available."),
  );
  return card;
}

function renderLeadPanel() {
  const section = element("section", "panel");
  const heading = element("div", "section-heading");
  heading.append(
    element("div", "", "INBOX"),
    element("h2", "", `Lead feed${mockMode ? " · Demo fixtures" : ""}`),
  );
  section.append(heading);

  if (state.leads.length === 0) {
    const empty = element("div", "empty-state");
    empty.append(
      element("span", "empty-icon", "—"),
      element("h3", "", "No leads yet"),
      element(
        "p",
        "muted",
        "Your feed is ready. New leads will appear here when the poller is configured.",
      ),
    );
    section.append(empty);
    return section;
  }

  const list = element("div", "lead-list");
  for (const lead of state.leads) list.append(renderLead(lead));
  section.append(list);
  return section;
}

function renderDashboard() {
  state.allowed = true;
  app.replaceChildren();
  const shell = element("div", "page-shell");
  shell.append(makeHeader(state.user));

  const main = element("main", "dashboard-main");
  const welcome = element("section", "welcome-row");
  const welcomeCopy = element("div", "");
  welcomeCopy.append(
    element("span", "eyebrow", "WORKSPACE"),
    element("h1", "", "Your Reddit leads"),
    element("p", "muted", "Track communities and keep relevant conversations in view."),
  );
  const signOutButton = makeButton("Sign out", "button button-secondary", signOut);
  welcome.append(welcomeCopy, signOutButton);

  const grid = element("div", "dashboard-grid");
  const manageColumn = element("div", "manage-column");
  manageColumn.append(renderSubredditPanel());
  const feedColumn = element("div", "feed-column");
  feedColumn.append(renderLeadPanel());
  grid.append(manageColumn, feedColumn);

  main.append(welcome, grid);
  shell.append(main);
  app.append(shell);
}

function renderCurrentPage() {
  setTheme();
  if (state.user && state.allowed) {
    renderDashboard();
  } else if (state.user && state.allowed === false) {
    renderBlocked();
  } else {
    renderLogin();
  }
}

function setNotice(message, type = "info") {
  state.notice = message;
  state.noticeType = type;
}

function messageForSubredditError(error) {
  if (error instanceof SubredditInputError) return error.message;
  if (error?.code === "23505") return "That subreddit is already being tracked.";
  if (error?.code === "23514" || /maximum of 15|limit of 15/i.test(error?.message ?? "")) {
    return "You can track up to 15 subreddits.";
  }
  return error?.message || "Could not update subreddits. Please try again.";
}

async function addSubreddit(input) {
  try {
    const nextList = addSubredditToList(state.subreddits, input);
    const added = nextList[nextList.length - 1];
    if (mockMode) {
      mockSubreddits = nextList;
      state.subreddits = mockSubreddits;
    } else {
      state.busy = true;
      renderDashboard();
      const { error } = await supabase.from("subreddits").insert({ name: added.name });
      if (error) throw error;
      await refreshSubreddits();
    }
    setNotice(`Added r/${added.name}.`, "success");
  } catch (error) {
    setNotice(messageForSubredditError(error), "error");
  } finally {
    state.busy = false;
    renderDashboard();
  }
}

async function deleteSubreddit(name) {
  state.busy = true;
  setNotice("");
  renderDashboard();
  try {
    if (mockMode) {
      mockSubreddits = mockSubreddits.filter((subreddit) => subreddit.name !== name);
      state.subreddits = mockSubreddits;
    } else {
      const { error } = await supabase.from("subreddits").delete().eq("name", name);
      if (error) throw error;
      await refreshSubreddits();
    }
    setNotice(`Removed r/${name}.`, "success");
  } catch (error) {
    setNotice(error?.message || "Could not remove that subreddit.", "error");
  } finally {
    state.busy = false;
    renderDashboard();
  }
}

async function refreshSubreddits() {
  const { data, error } = await supabase
    .from("subreddits")
    .select("name, active, added_at")
    .order("added_at", { ascending: true });
  if (error) throw error;
  state.subreddits = data ?? [];
}

async function signInWithGoogle() {
  state.pageError = "";
  try {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: window.location.origin },
    });
    if (error) throw error;
  } catch (error) {
    state.pageError = error?.message || "Google sign-in could not be started.";
    renderLogin();
  }
}

async function signOut() {
  if (mockMode) {
    state.user = null;
    state.allowed = false;
    state.pageError = "";
    renderLogin();
    return;
  }

  const { error } = await supabase.auth.signOut();
  if (error) {
    state.pageError = error.message;
    renderCurrentPage();
  }
}

async function loadAuthenticatedDashboard(session) {
  state.user = session.user;
  state.allowed = null;
  state.pageError = "";
  renderLoading("Checking account access…");
  try {
    const { data: isMember, error: membershipError } = await supabase.rpc("is_member");
    if (membershipError) throw membershipError;
    if (!isMember) {
      state.allowed = false;
      renderBlocked();
      return;
    }

    const [subredditsResult, leadsResult] = await Promise.all([
      supabase.from("subreddits").select("name, active, added_at").order("added_at"),
      supabase
        .from("leads")
        .select("post_id, subreddit, title, url, service, region, intent_score, reason")
        .order("created_utc", { ascending: false })
        .limit(100),
    ]);
    if (subredditsResult.error) throw subredditsResult.error;
    if (leadsResult.error) throw leadsResult.error;

    state.allowed = true;
    state.subreddits = subredditsResult.data ?? [];
    state.leads = leadsResult.data ?? [];
    renderDashboard();
  } catch (error) {
    state.pageError = error?.message || "Could not load the dashboard.";
    renderCurrentPage();
  }
}

let mockSubreddits = [];

async function start() {
  setTheme();
  if (mockMode) {
    renderLogin();
    return;
  }
  if (!supabase) {
    state.pageError =
      "Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY, or enable VITE_MOCK.";
    renderLogin();
    return;
  }

  supabase.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_OUT") {
      state.user = null;
      state.allowed = false;
      state.pageError = "";
      renderLogin();
    } else if (session && ["SIGNED_IN", "TOKEN_REFRESHED", "USER_UPDATED"].includes(event)) {
      void loadAuthenticatedDashboard(session);
    }
  });

  const { data, error } = await supabase.auth.getSession();
  if (error) {
    state.pageError = error.message;
    renderLogin();
  } else if (!data.session) {
    renderLogin();
  } else {
    await loadAuthenticatedDashboard(data.session);
  }
}

start();
