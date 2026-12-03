export class AlertDeliveryError extends Error {
  constructor(status) {
    super(`Alert request failed with HTTP ${status}.`);
    this.name = "AlertDeliveryError";
    this.status = status;
  }
}

export function createAlertClient({ webhookUrl, fetchImpl = fetch }) {
  let url;
  try {
    url = new URL(webhookUrl);
  } catch {
    throw new Error("Alert webhook URL must be a valid HTTPS URL.");
  }
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new Error("Alert webhook URL must be a valid HTTPS URL.");
  }
  if (typeof fetchImpl !== "function") {
    throw new Error("Alert client requires a fetch implementation.");
  }

  return {
    async sendLead(lead) {
      let response;
      try {
        response = await fetchImpl(url.href, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text: `High-intent Reddit lead (${lead.intent_score}/10): ${lead.title}\n${lead.url}`,
            lead: {
              post_id: lead.post_id,
              subreddit: lead.subreddit,
              title: lead.title,
              url: lead.url,
              service: lead.service,
              region: lead.region,
              intent_score: lead.intent_score,
              reason: lead.reason,
            },
          }),
        });
      } catch {
        throw new Error("Alert request failed before receiving a response.");
      }
      if (!response.ok) throw new AlertDeliveryError(response.status);
    },
  };
}
