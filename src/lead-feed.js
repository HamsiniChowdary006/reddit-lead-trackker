export const LEAD_STATUSES = Object.freeze([
  "new",
  "replied",
  "won",
  "ignored",
]);

function normalized(value) {
  return String(value ?? "").trim().toLowerCase();
}

function leadTimestamp(lead) {
  const value = lead.created_utc ?? lead.found_at;
  const timestamp = typeof value === "number" ? value : Date.parse(value ?? "");
  return Number.isFinite(timestamp) ? timestamp : 0;
}

export function filterLeads(leads, filters = {}) {
  const minIntent =
    filters.minIntent === "" || filters.minIntent == null
      ? null
      : Number(filters.minIntent);

  return leads
    .filter((lead) => {
      if (filters.service && normalized(lead.service) !== normalized(filters.service)) {
        return false;
      }
      if (filters.region && normalized(lead.region || "unknown") !== normalized(filters.region)) {
        return false;
      }
      if (filters.status && normalized(lead.status || "new") !== normalized(filters.status)) {
        return false;
      }
      if (filters.subreddit && normalized(lead.subreddit) !== normalized(filters.subreddit)) {
        return false;
      }
      if (
        Number.isFinite(minIntent) &&
        Number(lead.intent_score) < minIntent
      ) {
        return false;
      }
      return true;
    })
    .sort((left, right) => leadTimestamp(right) - leadTimestamp(left));
}

export function paginateLeads(leads, page = 1, pageSize = 10) {
  const safePageSize =
    Number.isInteger(pageSize) && pageSize > 0 ? pageSize : 10;
  const pageCount = Math.max(1, Math.ceil(leads.length / safePageSize));
  const requestedPage = Number.isFinite(Number(page)) ? Math.floor(Number(page)) : 1;
  const currentPage = Math.min(Math.max(1, requestedPage), pageCount);
  const start = (currentPage - 1) * safePageSize;

  return {
    items: leads.slice(start, start + safePageSize),
    page: currentPage,
    pageCount,
    total: leads.length,
  };
}

export function countLeadStatuses(leads) {
  const counts = {
    total: leads.length,
    new: 0,
    replied: 0,
    won: 0,
    ignored: 0,
  };

  for (const lead of leads) {
    const status = normalized(lead.status || "new");
    if (LEAD_STATUSES.includes(status)) counts[status] += 1;
  }

  return counts;
}
