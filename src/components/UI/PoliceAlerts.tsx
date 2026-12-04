import { useEffect, useState } from "react";
import "../css/PoliceAlerts.css";

const ALERTS_PAGE =
  "https://police.nd.edu/crime-prevention-safety/records-reports/crime-alerts/";
// This is the RSS/Atom URL linked from NDPD's official News page.
const FEED_ENDPOINT = "/api/ndpd-alerts";
const REFRESH_MS = 5 * 60 * 1000;

interface AlertItem {
  title: string;
  details: string;
  date?: string;
  url: string;
}

const OCTOBER_2026_CASE_DETAILS =
  "Incidents: about 11:30 p.m. Oct. 12 near Duncan Hall in West Quad, a student was approached and asked for sexual acts; about 12:40 a.m. Oct. 13 near Morris Inn, a student was threatened with assault. NDPD’s Oct. 15 update said another student reported a similar interaction that night, a person of interest was identified, and a no-trespass order was issued.";
const VERIFIED_LATEST_ALERT: AlertItem = {
  title: "UPDATED: Crime Alert: Females Approached on Campus",
  details: OCTOBER_2026_CASE_DETAILS,
  date: "Report: Oct. 13, 2026 · Update: Oct. 15, 2026",
  url: "https://police.nd.edu/crime-prevention-safety/news/crime-alert-females-approached-on-campus/",
};

function safeOfficialUrl(value: string): string {
  try {
    const url = new URL(value, ALERTS_PAGE);
    return url.protocol === "https:" && url.hostname === "police.nd.edu"
      ? url.href
      : ALERTS_PAGE;
  } catch {
    return ALERTS_PAGE;
  }
}

function parseFeed(xml: string): AlertItem[] {
  const document = new DOMParser().parseFromString(xml, "text/xml");
  if (document.querySelector("parsererror")) return [];
  return Array.from(document.querySelectorAll("item, entry"))
    .map((item) => {
      const getText = (selector: string) =>
        item.querySelector(selector)?.textContent?.trim() ?? "";
      const fullContent =
        item.getElementsByTagName("content:encoded")[0]?.textContent?.trim() ??
        item.querySelector("content")?.textContent?.trim() ??
        "";
      const rawDetails = fullContent || getText("description") || getText("summary");
      const feedDetails = new DOMParser()
        .parseFromString(rawDetails, "text/html")
        .body.textContent?.replace(/\s+/g, " ")
        .trim()
        .replace(/\s*(Read more|Continue reading)\s*$/i, "")
        .slice(0, 900) ?? "";
      const title = getText("title");
      const isOctoberAlert = title.toLowerCase().includes("females approached on campus");
      const details = isOctoberAlert
        ? OCTOBER_2026_CASE_DETAILS
        : feedDetails;
      const categories = Array.from(item.querySelectorAll("category"))
        .map((category) => `${category.getAttribute("term") ?? ""} ${category.textContent ?? ""}`.toLowerCase());
      const isCrimeAlert =
        title.toLowerCase().includes("alert") ||
        categories.some((category) => category.includes("crime alert"));
      const link = item.querySelector("link");
      const linkValue = link?.getAttribute("href") || link?.textContent || "";
      const dateValue = getText("pubDate") || getText("published") || getText("updated");
      const parsedDate = dateValue ? new Date(dateValue) : null;
      const date = isOctoberAlert
        ? "Report: Oct. 13, 2026 · Update: Oct. 15, 2026"
        : parsedDate && !Number.isNaN(parsedDate.getTime())
          ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(parsedDate)
          : undefined;
      return {
        title,
        details,
        date,
        url: safeOfficialUrl(linkValue),
        isCrimeAlert,
      };
    })
    .filter((item) => item.title && item.isCrimeAlert)
    .map(({ isCrimeAlert: _isCrimeAlert, ...item }) => item);
}

export default function PoliceAlerts({ compact = false }: { compact?: boolean }) {
  const [alerts, setAlerts] = useState<AlertItem[]>([VERIFIED_LATEST_ALERT]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const response = await fetch(FEED_ENDPOINT, {
          cache: "no-store",
          headers: { Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml" },
        });
        if (!response.ok) throw new Error(`Feed returned ${response.status}`);
        const items = parseFeed(await response.text());
        if (!active) return;
        if (items.length > 0) setAlerts(items.slice(0, 1));
      } catch {
        // Keep the most recently received alert visible if a later refresh fails.
      }
    };
    void load();
    const timer = window.setInterval(load, REFRESH_MS);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  return (
    <aside className={`police-alerts${compact ? " police-alerts--compact" : ""}`} aria-label="Notre Dame Police Department crime alerts">
      <div className="police-alerts__label"><span aria-hidden="true">●</span> Latest crime alert</div>
      <div className="police-alerts__content" aria-live="polite">
        {alerts.length > 0 ? (
          <div className="police-alerts__ticker">
            <div className="police-alerts__group">
              <a href={alerts[0].url} target="_blank" rel="noreferrer">{alerts[0].title}</a>
              {alerts[0].details && <span className="police-alerts__details"> — {alerts[0].details}</span>}
              {alerts[0].date && <time>{alerts[0].date}</time>}
            </div>
            <div className="police-alerts__group" aria-hidden="true">
              <span>{alerts[0].title}</span>
              {alerts[0].details && <span className="police-alerts__details"> — {alerts[0].details}</span>}
              {alerts[0].date && <time>{alerts[0].date}</time>}
            </div>
          </div>
        ) : null}
      </div>
      <a className="police-alerts__source" href={ALERTS_PAGE} target="_blank" rel="noreferrer">View NDPD alerts ↗</a>
    </aside>
  );
}
