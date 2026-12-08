import React from "react";
import { SectionHeader } from "../ui";

const PILLARS = [
  {
    label: "AI Detection",
    title: "Probabilistic Signal Analysis",
    description:
      "AI outputs provide analytical evidence with a score rather than absolute certainty.",
  },
  {
    label: "Integrity",
    title: "Original-File Hashing",
    description:
      "Hashing happens on raw uploaded bytes so re-verifying an untouched file always matches.",
  },
  {
    label: "Transparency",
    title: "Explicit Lifecycle States",
    description:
      "Confirmed, pending, failed, and legacy blockchain states are tracked separately from AI verdicts.",
  },
];

const TrustSection = () => {
  return (
    <section className="verix-section verix-section-lined" aria-labelledby="verix-trust-title">
      <SectionHeader
        eyebrow="Architecture"
        title="Clear separation between AI, database, and blockchain"
        headingId="verix-trust-title"
        size="md"
      />

      <div className="verix-grid-3">
        {PILLARS.map((pillar) => (
          <div key={pillar.title} className="verix-editorial-item">
            <span className="verix-step-num">{pillar.label}</span>
            <h3 className="verix-card-title">{pillar.title}</h3>
            <p className="verix-card-copy">{pillar.description}</p>
          </div>
        ))}
      </div>
    </section>
  );
};

export default TrustSection;
