import { useState, type FormEvent } from "react";
import "./SupportWriter.css";

const apiBaseUrl = (import.meta.env.VITE_OPENROUTER_API_URL ?? "").replace(/\/$/, "");

type DraftResponse = { draft?: string; error?: string };

export default function SupportWriter() {
  const [notes, setNotes] = useState("");
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  async function createDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError("");
    setDraft("");
    setCopied(false);
    try {
      const result = await fetch(`${apiBaseUrl}/api/draft-support-message`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notes }),
      });
      const data = await result.json() as DraftResponse;
      if (!result.ok) throw new Error(data.error ?? "Could not prepare a draft. Please try again.");
      if (!data.draft) throw new Error("The writing helper returned an empty draft. Please try again.");
      setDraft(data.draft);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The writing helper is unavailable. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  async function copyDraft() {
    try {
      await navigator.clipboard.writeText(draft);
      setCopied(true);
    } catch {
      setError("Copying did not work. You can select the draft text and copy it manually.");
    }
  }

  return (
    <section className="support-writer" aria-labelledby="support-writer-title">
      <div className="support-writer-intro">
        <p className="support-writer-eyebrow">A place to start</p>
        <h2 id="support-writer-title">Need help finding the words?</h2>
        <p>Write what you’re comfortable sharing. The writing helper can shape your notes into a message for someone you choose.</p>
      </div>
      <form onSubmit={createDraft}>
        <label htmlFor="support-notes">What would you like them to understand?</label>
        <textarea
          id="support-notes"
          data-clarity-mask="true"
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          minLength={10}
          maxLength={3000}
          required
          placeholder="You could start with: ‘I’m reaching out because…’"
        />
        <div className="support-writer-actions">
          <span>{notes.length}/3,000 characters</span>
          <button type="submit" disabled={loading || notes.trim().length < 10}>
            {loading ? "Preparing draft…" : "Help me write"}
          </button>
        </div>
      </form>
      <p className="support-writer-privacy">Your notes are sent to OpenRouter to prepare a draft. Avoid names and identifying details. Nothing is submitted or sent to a contact, and you decide what to share.</p>
      {error && <p className="support-writer-error" role="alert">{error}</p>}
      {draft && (
        <div className="support-writer-result" aria-live="polite" data-clarity-mask="true">
          <div className="support-writer-result-heading">
            <h3>Your draft</h3>
            <button type="button" className="support-writer-copy" onClick={copyDraft}>{copied ? "Copied" : "Copy"}</button>
          </div>
          <p>{draft}</p>
          <small>Edit anything you want before sharing it.</small>
        </div>
      )}
    </section>
  );
}
