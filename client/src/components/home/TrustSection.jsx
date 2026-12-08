import React from "react";
import { Card, SectionHeader } from "../ui";

const PILLARS = [
  {
    label: "AI Detection Layer",
    title: "Probabilistic Signal Analysis",
    description:
      "Automated image analysis flags signs associated with synthetic or manipulated content alongside a confidence score. Results serve as analytical evidence rather than absolute proof.",
  },
  {
    label: "Cryptographic Hashing",
    title: "Original-File SHA-256 Digest",
    description:
      "Hashing runs on the exact original uploaded file before any derivative preparation, ensuring any byte-level change to an image yields a distinct digest.",
  },
  {
    label: "On-Chain Provenance",
    title: "Tamper-Evident Public Lookup",
    description:
      "Smart contract records bind the SHA-256 hash to its recorded classification, while persistent verification IDs and QR codes allow third parties to inspect the record directly.",
  },
];

const TrustSection = () => {
  return (
    <section className="verix-section" aria-labelledby="verix-trust-title">
      <SectionHeader
        eyebrow="Architecture"
        title="Role of AI, Hashing & Blockchain"
        subtitle="Three complementary layers working together with clear technical boundaries."
        headingId="verix-trust-title"
        size="lg"
      />

      <div className="verix-grid-3">
        {PILLARS.map((pillar) => (
          <Card key={pillar.title} padding="md" className="verix-feature-card">
            <span className="verix-step-num">{pillar.label}</span>
            <h3 className="verix-card-title">{pillar.title}</h3>
            <p className="verix-card-copy">{pillar.description}</p>
          </Card>
        ))}
      </div>
    </section>
  );
};

export default TrustSection;
