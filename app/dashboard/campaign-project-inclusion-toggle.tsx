"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation.js";
import { setCampaignProjectInactiveAction } from "./campaign-project-actions.js";

export function CampaignProjectInclusionToggle({ siteId, path, title, inactive, disabled }: {
  siteId: string; path: string; title: string; inactive: boolean; disabled: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  return <div className="campaign-project-row-action">
    <button type="button" role="switch" aria-checked={!inactive} aria-label={`${title}: meetellen in totalen`}
      className="campaign-project-inclusion-toggle" disabled={disabled || pending} aria-busy={pending}
      title={disabled ? "Opslag tijdelijk niet beschikbaar" : inactive ? "Opnieuw meetellen in alle totalen" : "Uitschakelen en niet meetellen in de totalen"}
      onClick={() => startTransition(async () => {
        setError("");
        try {
          const result = await setCampaignProjectInactiveAction(siteId, path, !inactive);
          if (!result.ok) { setError(result.error); return; }
          router.refresh();
        } catch { setError("De selectie kon niet worden opgeslagen. Probeer opnieuw."); }
      })}>
      <span className="campaign-project-inclusion-track" aria-hidden="true"><span /></span>
      {pending ? "Opslaan…" : inactive ? "Uit" : "Aan"}
    </button>
    {error ? <span className="campaign-project-row-error" role="alert">{error}</span> : null}
  </div>;
}
