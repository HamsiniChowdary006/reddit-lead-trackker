import { createClient } from "@supabase/supabase-js";
import {
  addSubredditToList,
  SubredditInputError,
} from "./subreddit.js";
import {
  countLeadStatuses,
  filterLeads,
  LEAD_STATUSES,
  paginateLeads,
} from "./lead-feed.js";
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
    status: "new",
    notes: "",
    created_utc: "2026-12-03T15:00:00.000Z",
  },
  {
    post_id: "demo-lead-2",
    subreddit: "entrepreneur",
    title: "How do you keep up with customer support requests?",
    service: "customer_support",
    region: "UK",
    intent_score: 8,
    reason: "The author is seeking a way to manage a growing volume of support requests.",
    url: "https://www.reddit.com/r/Entrepreneur/",
    status: "replied",
    notes: "Follow up next week.",
    created_utc: "2026-12-03T13:00:00.000Z",
  },
  {
    post_id: "demo-lead-3",
    subreddit: "automation",
    title: "Need help connecting our lead forms to our CRM",
    service: "custom_automation",
    region: "CA",
    intent_score: 6,
    reason: "The business needs help automating a workflow between its lead forms and CRM.",
    url: "https://www.reddit.com/r/automation/",
    status: "new",
    notes: "",
    created_utc: "2026-12-03T11:00:00.000Z",
  },
  {
    post_id: "demo-lead-4",
    subreddit: "smallbusiness",
    title: "Can automation help us recover missed calls?",
    service: "voice_calling",
    region: "US",
    intent_score: 9,
    reason: "The author describes lost business from missed inbound calls.",
    url: "https://www.reddit.com/r/smallbusiness/",
    status: "won",
    notes: "Discovery call booked.",
    created_utc: "2026-12-02T18:00:00.000Z",
  },
  {
    post_id: "demo-lead-5",
    subreddit: "startups",
    title: "Looking for a simple way to track sales follow-ups",
    service: "scheduling_followup",
    region: "AU",
    intent_score: 5,
    reason: "The author wants a more reliable process for sales follow-ups.",
    url: "https://www.reddit.com/r/startups/",
    status: "ignored",
    notes: "Not a fit right now.",
    created_utc: "2026-12-02T12:00:00.000Z",
  },
  {
    post_id: "demo-lead-6",
    subreddit: "operations",
    title: "Need a better weekly operations reporting process",
    service: "operations_reporting",
    region: "unknown",
    intent_score: 7,
    reason: "The author is looking for help preparing recurring operations reports.",
    url: "https://www.reddit.com/r/operations/",
    status: "new",
    notes: "",
    created_utc: "2026-12-01T12:00:00.000Z",
  },
];

const mockPollRunFixtures = [
  {
    id: 104,
    started_at: "2026-12-03T15:00:00.000Z",
    completed_at: "2026-12-03T15:00:19.000Z",
    status: "completed",
    subs_checked: 4,
    posts_seen: 31,
    leads_added: 2,
    llm_calls: 5,
    scoring_skipped: 0,
    errors: [],
  },
  {
    id: 103,
    started_at: "2026-12-03T14:45:00.000Z",
    completed_at: "2026-12-03T14:45:08.000Z",
    status: "completed_with_errors",
    subs_checked: 4,
    posts_seen: 16,
    leads_added: 1,
    llm_calls: 3,
    scoring_skipped: 0,
    errors: [{ subreddit: "automation", stage: "fetch", status: 429 }],
  },
  {
    id: 102,
    started_at: "2026-12-03T14:30:00.000Z",
    completed_at: "2026-12-03T14:30:00.000Z",
    status: "paused",
    subs_checked: 0,
    posts_seen: 0,
    leads_added: 0,
    llm_calls: 0,
    scoring_skipped: 0,
    errors: [],
  },
];

const SERVICES = [
  ["sales_retention", "Sales retention"],
  ["voice_calling", "Voice calling"],
  ["custom_automation", "Custom automation"],
  ["scheduling_followup", "Scheduling and follow-up"],
  ["customer_support", "Customer support"],
  ["operations_reporting", "Operations reporting"],
  ["lead_gen_qualification", "Lead generation and qualification"],
  ["multi_agent", "Multi-agent systems"],
];
const REGIONS = [
  ["US", "United States"],
  ["UK", "United Kingdom"],
  ["CA", "Canada"],
  ["AU", "Australia"],
  ["unknown", "Unknown"],
];
const PAGE_SIZE = 5;

const state = {
  user: null,
  allowed: false,
  subreddits: [],
  leads: [],
  busy: false,
  notice: "",
  noticeType: "info",
  pageError: "",
  feedNotice: "",
  feedNoticeType: "success",
  feedFilters: {
    service: "",
    region: "",
    status: "",
    minIntent: "",
    subreddit: "",
  },
  minIntentDraft: "",
  feedPage: 1,
  pollingEnabled: true,
  pollRuns: [],
  operationsNotice: "",
  operationsNoticeType: "info",
  operationsBusy: false,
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
        state.pollingEnabled = true;
        state.pollRuns = mockPollRunFixtures;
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

  const workflow = element("div", "lead-workflow");
  const statusLabel = element("label", "lead-control");
  const statusTitle = element("span", "field-label", "Status");
  const statusSelect = element("select", "select-input");
  statusSelect.setAttribute("aria-label", `Status for ${lead.title || "lead"}`);
  const currentStatus = LEAD_STATUSES.includes(lead.status) ? lead.status : "new";
  for (const status of LEAD_STATUSES) {
    const option = element("option", "", status[0].toUpperCase() + status.slice(1));
    option.value = status;
    option.selected = status === currentStatus;
    statusSelect.append(option);
  }
  statusSelect.addEventListener("change", () => {
    void updateLead(lead.post_id, { status: statusSelect.value }, statusSelect);
  });
  statusLabel.append(statusTitle, statusSelect);

  const notesLabel = element("label", "lead-control lead-notes-control");
  notesLabel.append(element("span", "field-label", "Notes"));
  const notesInput = element("textarea", "notes-input");
  notesInput.rows = 2;
  notesInput.maxLength = 5000;
  notesInput.value = lead.notes ?? "";
  notesInput.setAttribute("aria-label", `Notes for ${lead.title || "lead"}`);
  notesLabel.append(notesInput);
  const saveNotesButton = makeButton("Save note", "button button-quiet", () => {
    void updateLead(lead.post_id, { notes: notesInput.value }, saveNotesButton);
  });
  workflow.append(statusLabel, notesLabel, saveNotesButton);
  card.append(workflow);
  return card;
}

function makeFilterSelect(labelText, id, value, options, onChange) {
  const label = element("label", "feed-filter");
  label.htmlFor = id;
  label.append(element("span", "field-label", labelText));
  const select = element("select", "select-input");
  select.id = id;
  for (const [optionValue, optionLabel] of options) {
    const option = element("option", "", optionLabel);
    option.value = optionValue;
    option.selected = optionValue === value;
    select.append(option);
  }
  select.addEventListener("change", () => onChange(select.value));
  label.append(select);
  return label;
}

function updateFeedFilter(name, value) {
  state.feedFilters[name] = value;
  if (name === "minIntent") state.minIntentDraft = value;
  state.feedPage = 1;
  state.feedNotice = "";
  renderDashboard();
}

function clearFeedFilters() {
  state.feedFilters = {
    service: "",
    region: "",
    status: "",
    minIntent: "",
    subreddit: "",
  };
  state.minIntentDraft = "";
  state.feedPage = 1;
  state.feedNotice = "";
  renderDashboard();
}

function renderFeedFilters() {
  const filters = element("div", "feed-filters");
  filters.append(
    makeFilterSelect(
      "Service",
      "filter-service",
      state.feedFilters.service,
      [["", "All services"], ...SERVICES],
      (value) => updateFeedFilter("service", value),
    ),
    makeFilterSelect(
      "Region",
      "filter-region",
      state.feedFilters.region,
      [["", "All regions"], ...REGIONS],
      (value) => updateFeedFilter("region", value),
    ),
    makeFilterSelect(
      "Status",
      "filter-status",
      state.feedFilters.status,
      [["", "All statuses"], ...LEAD_STATUSES.map((status) => [status, status[0].toUpperCase() + status.slice(1)])],
      (value) => updateFeedFilter("status", value),
    ),
    makeFilterSelect(
      "Subreddit",
      "filter-subreddit",
      state.feedFilters.subreddit,
      [
        ["", "All subreddits"],
        ...[...new Set(state.leads.map((lead) => lead.subreddit).filter(Boolean))]
          .sort((left, right) => left.localeCompare(right))
          .map((name) => [name, `r/${name}`]),
      ],
      (value) => updateFeedFilter("subreddit", value),
    ),
  );

  const minimumLabel = element("div", "feed-filter");
  const minimumTitle = element("label", "field-label", "Minimum intent");
  minimumTitle.htmlFor = "filter-min-intent";
  minimumLabel.append(minimumTitle);
  const minimumInput = element("input", "text-input");
  minimumInput.id = "filter-min-intent";
  minimumInput.type = "number";
  minimumInput.min = "0";
  minimumInput.max = "10";
  minimumInput.step = "1";
  minimumInput.placeholder = "Any score";
  minimumInput.value = state.minIntentDraft;
  minimumInput.addEventListener("input", () => {
    state.minIntentDraft = minimumInput.value;
  });
  const minimumRow = element("div", "minimum-intent-row");
  const applyMinimum = makeButton("Apply", "button button-quiet", () => {
    const parsed = state.minIntentDraft === "" ? "" : Number(state.minIntentDraft);
    const value = Number.isFinite(parsed)
      ? String(Math.floor(Math.max(0, Math.min(10, parsed))))
      : "";
    updateFeedFilter("minIntent", value);
  });
  applyMinimum.setAttribute("aria-label", "Apply minimum intent");
  minimumRow.append(minimumInput, applyMinimum);
  minimumLabel.append(minimumRow);
  filters.append(minimumLabel);
  if (Object.values(state.feedFilters).some((value) => value !== "")) {
    filters.append(
      makeButton("Clear filters", "button button-quiet", clearFeedFilters),
    );
  }
  return filters;
}

function renderLeadSummary() {
  const counts = countLeadStatuses(state.leads);
  const summary = element("div", "feed-summary");
  summary.setAttribute("aria-label", "Lead counts by status");
  for (const [label, value] of [
    ["Total", counts.total],
    ["New", counts.new],
    ["Replied", counts.replied],
    ["Won", counts.won],
    ["Ignored", counts.ignored],
  ]) {
    const item = element("div", "summary-item");
    item.append(
      element("span", "summary-label", label),
      element("strong", "summary-count", value),
    );
    summary.append(item);
  }
  return summary;
}

function renderLeadPanel() {
  const section = element("section", "panel");
  const heading = element("div", "section-heading");
  heading.append(
    element("div", "", "INBOX"),
    element("h2", "", `Lead feed${mockMode ? " · Demo fixtures" : ""}`),
  );
  section.append(heading);

  section.append(renderLeadSummary(), renderFeedFilters());
  if (state.feedNotice) {
    section.append(makeNotice(state.feedNotice, state.feedNoticeType));
  }

  const filtered = filterLeads(state.leads, state.feedFilters);
  const page = paginateLeads(filtered, state.feedPage, PAGE_SIZE);
  state.feedPage = page.page;
  if (page.total === 0) {
    const empty = element("div", "empty-state");
    empty.append(
      element("span", "empty-icon", "—"),
      element("h3", "", state.leads.length ? "No leads match these filters" : "No leads yet"),
      element(
        "p",
        "muted",
        state.leads.length
          ? "Try changing or clearing the selected filters."
          : "Your feed is ready. New leads will appear here when the poller is configured.",
      ),
    );
    section.append(empty);
    return section;
  }

  const list = element("div", "lead-list");
  for (const lead of page.items) list.append(renderLead(lead));
  section.append(list);

  const pagination = element("nav", "pagination");
  pagination.setAttribute("aria-label", "Lead pages");
  const previous = makeButton("Previous", "button button-quiet", () => {
    state.feedPage -= 1;
    renderDashboard();
  });
  previous.disabled = page.page <= 1;
  const pageLabel = element("span", "page-label", `Page ${page.page} of ${page.pageCount} · ${page.total} leads`);
  const next = makeButton("Next", "button button-quiet", () => {
    state.feedPage += 1;
    renderDashboard();
  });
  next.disabled = page.page >= page.pageCount;
  pagination.append(previous, pageLabel, next);
  section.append(pagination);
  return section;
}

function formatRunTime(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Unknown" : date.toLocaleString();
}

function renderPollRun(run) {
  const row = element("tr");
  const errors = Array.isArray(run.errors) ? run.errors : [];
  for (const value of [
    formatRunTime(run.started_at),
    run.status || "unknown",
    `${run.subs_checked ?? 0} / ${run.posts_seen ?? 0}`,
    run.leads_added ?? 0,
    run.llm_calls ?? 0,
    run.scoring_skipped ?? 0,
  ]) {
    row.append(element("td", "", value));
  }

  const errorCell = element("td");
  if (errors.length === 0) {
    errorCell.textContent = "0";
  } else {
    const details = element("details", "run-errors");
    details.append(element("summary", "", String(errors.length)));
    const list = element("ul");
    for (const error of errors) {
      const label = [
        error?.stage || "operation",
        error?.subreddit ? `r/${error.subreddit}` : "",
        error?.status ? `HTTP ${error.status}` : "",
      ].filter(Boolean).join(" · ");
      list.append(element("li", "", label));
    }
    details.append(list);
    errorCell.append(details);
  }
  row.append(errorCell);
  return row;
}

function renderOperationsPanel() {
  const panel = element("section", "panel operations-panel");
  const heading = element("div", "section-heading");
  heading.append(
    element("div", "", "OPERATIONS"),
    element("h2", "", "Polling and recent runs"),
  );
  panel.append(heading);

  const control = element("div", "poll-control");
  const status = element(
    "p",
    state.pollingEnabled ? "poll-state poll-state-enabled" : "poll-state poll-state-paused",
    state.pollingEnabled
      ? "Polling is enabled. The scheduled job checks every 15 minutes."
      : "Polling is paused. Scheduled invocations are logged without fetching posts.",
  );
  const toggle = makeButton(
    state.pollingEnabled ? "Pause polling" : "Resume polling",
    state.pollingEnabled ? "button button-secondary" : "button button-primary",
    () => void setPollingEnabled(!state.pollingEnabled),
  );
  toggle.disabled = state.operationsBusy;
  toggle.setAttribute("aria-pressed", String(state.pollingEnabled));
  const refresh = makeButton(
    "Refresh runs",
    "button button-quiet",
    () => void refreshOperations(),
  );
  refresh.disabled = state.operationsBusy || mockMode;
  control.append(status, toggle, refresh);
  panel.append(control);

  if (state.operationsNotice) {
    panel.append(makeNotice(state.operationsNotice, state.operationsNoticeType));
  }

  if (state.pollRuns.length === 0) {
    panel.append(element("p", "empty-inline", "No poll runs have been recorded."));
    return panel;
  }

  const tableWrap = element("div", "run-log-table-wrap");
  const table = element("table", "run-log-table");
  const header = element("thead");
  const headerRow = element("tr");
  for (const label of ["Started", "Status", "Subs / posts", "Leads", "LLM calls", "Skipped", "Errors"]) {
    const cell = element("th", "", label);
    cell.scope = "col";
    headerRow.append(cell);
  }
  header.append(headerRow);
  const body = element("tbody");
  for (const run of state.pollRuns) body.append(renderPollRun(run));
  table.append(header, body);
  tableWrap.append(table);
  panel.append(tableWrap);
  return panel;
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
  feedColumn.append(renderLeadPanel(), renderOperationsPanel());
  grid.append(manageColumn, feedColumn);

  main.append(welcome, grid);
  shell.append(main);
  app.append(shell);
}

async function setPollingEnabled(enabled) {
  state.operationsBusy = true;
  state.operationsNotice = "";
  try {
    if (!mockMode) {
      const { data, error } = await supabase.rpc("set_polling_enabled", {
        p_enabled: enabled,
      });
      if (error) throw error;
      if (data !== enabled) {
        throw new Error("The polling setting did not return the requested state.");
      }
    }
    state.pollingEnabled = enabled;
    state.operationsNotice = enabled ? "Polling resumed." : "Polling paused.";
    state.operationsNoticeType = "success";
  } catch (error) {
    state.operationsNotice = error?.message || "Could not update the polling setting.";
    state.operationsNoticeType = "error";
  } finally {
    state.operationsBusy = false;
    renderDashboard();
  }
}

async function refreshOperations() {
  state.operationsBusy = true;
  state.operationsNotice = "";
  try {
    if (!mockMode) {
      await Promise.all([loadPollRuns(), loadPollingState()]);
    }
    state.operationsNotice = "Poll run history refreshed.";
    state.operationsNoticeType = "success";
  } catch (error) {
    state.operationsNotice = error?.message || "Could not refresh poll runs.";
    state.operationsNoticeType = "error";
  } finally {
    state.operationsBusy = false;
    renderDashboard();
  }
}

async function loadPollRuns() {
  const { data, error } = await supabase
    .from("poll_runs")
    .select("id, started_at, completed_at, status, subs_checked, posts_seen, leads_added, llm_calls, scoring_skipped, errors")
    .order("started_at", { ascending: false })
    .limit(20);
  if (error) throw error;
  state.pollRuns = data ?? [];
}

async function loadPollingState() {
  const { data, error } = await supabase.rpc("get_polling_enabled");
  if (error) throw error;
  if (typeof data !== "boolean") {
    throw new Error("The polling setting returned an invalid value.");
  }
  state.pollingEnabled = data;
}

async function updateLead(postId, changes, trigger) {
  trigger.disabled = true;
  state.feedNotice = "";
  try {
    if (!mockMode) {
      const { data, error } = await supabase
        .from("leads")
        .update(changes)
        .eq("post_id", postId)
        .select("post_id")
        .maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("That lead could not be found.");
    }
    state.leads = state.leads.map((lead) =>
      lead.post_id === postId ? { ...lead, ...changes } : lead,
    );
    state.feedNotice = Object.hasOwn(changes, "status")
      ? "Lead status saved."
      : "Note saved.";
    state.feedNoticeType = "success";
  } catch (error) {
    state.feedNotice = error?.message || "Could not save this lead.";
    state.feedNoticeType = "error";
  } finally {
    renderDashboard();
  }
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

    const [subredditsResult, leads, pollingResult, pollRunsResult] = await Promise.all([
      supabase.from("subreddits").select("name, active, added_at").order("added_at"),
      loadAllLeads(),
      supabase.rpc("get_polling_enabled"),
      supabase
        .from("poll_runs")
        .select("id, started_at, completed_at, status, subs_checked, posts_seen, leads_added, llm_calls, scoring_skipped, errors")
        .order("started_at", { ascending: false })
        .limit(20),
    ]);
    if (subredditsResult.error) throw subredditsResult.error;
    if (pollingResult.error) throw pollingResult.error;
    if (typeof pollingResult.data !== "boolean") {
      throw new Error("The polling setting returned an invalid value.");
    }
    if (pollRunsResult.error) throw pollRunsResult.error;

    state.allowed = true;
    state.subreddits = subredditsResult.data ?? [];
    state.leads = leads;
    state.pollingEnabled = pollingResult.data;
    state.pollRuns = pollRunsResult.data ?? [];
    renderDashboard();
  } catch (error) {
    state.pageError = error?.message || "Could not load the dashboard.";
    renderCurrentPage();
  }
}

async function loadAllLeads() {
  const batchSize = 500;
  const leads = [];
  for (let offset = 0; ; offset += batchSize) {
    const { data, error } = await supabase
      .from("leads")
      .select("post_id, subreddit, title, url, service, region, intent_score, reason, status, notes, created_utc, found_at")
      .order("created_utc", { ascending: false })
      .range(offset, offset + batchSize - 1);
    if (error) throw error;
    leads.push(...(data ?? []));
    if (!data || data.length < batchSize) return leads;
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
