import React from "react";
import { SectionHeader } from "../ui";

const CAPABILITIES = [
  {
    title: "AI Forensic Detection",
    description:
      "Evaluates uploaded images to classify manipulation likelihood alongside an AI-generated confidence score.",
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v3" />
        <path d="M12 19v3" />
        <path d="M2 12h3" />
        <path d="M19 12h3" />
      </svg>
    ),
  },
  {
    title: "Exact SHA-256 Digest",
    description:
      "Hashes the exact original file bytes before any resize or compression so any modification yields a new digest.",
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="4" y="4" width="16" height="16" rx="3" />
        <path d="M9 12h6" />
        <path d="M12 9v6" />
      </svg>
    ),
  },
  {
    title: "Public On-Chain Proof",
    description:
      "Anchors verification hashes on-chain and generates shareable /verify/:id links and QR-backed PDF certificates.",
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 2 4 5.5v6.2c0 5.1 3.4 9.7 8 11.3 4.6-1.6 8-6.2 8-11.3V5.5L12 2Z" />
        <path d="m9 12 2 2 4-4" />
      </svg>
    ),
  },
];

const CapabilitiesSection = () => {
  return (
    <section className="verix-section verix-section-lined" aria-labelledby="verix-capabilities-title">
      <SectionHeader
        eyebrow="Capabilities"
        title="Built for verifiable media provenance"
        subtitle="Three independent checks work together without hiding uncertainty."
        headingId="verix-capabilities-title"
        size="md"
      />

      <div className="verix-grid-3">
        {CAPABILITIES.map((item) => (
          <div key={item.title} className="verix-editorial-item">
            <div className="verix-item-icon">{item.icon}</div>
            <h3 className="verix-card-title">{item.title}</h3>
            <p className="verix-card-copy">{item.description}</p>
          </div>
        ))}
      </div>
    </section>
  );
};

export default CapabilitiesSection;
