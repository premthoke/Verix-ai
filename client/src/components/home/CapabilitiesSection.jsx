import React from "react";
import { Card, SectionHeader } from "../ui";

const CAPABILITIES = [
  {
    title: "AI-Powered Media Analysis",
    description:
      "Evaluates uploaded images using integrated AI detection to report classification outcomes and model confidence.",
    violet: false,
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 2v4" />
        <path d="M12 18v4" />
        <path d="m4.93 4.93 2.83 2.83" />
        <path d="m16.24 16.24 2.83 2.83" />
        <path d="M2 12h4" />
        <path d="M18 12h4" />
        <circle cx="12" cy="12" r="4" />
      </svg>
    ),
  },
  {
    title: "SHA-256 Fingerprinting",
    description:
      "Computes a deterministic SHA-256 digest from the original uploaded file bytes for exact file-integrity matching.",
    violet: true,
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4" />
        <path d="M14 13.12c0 2.38 0 6.38-1 8.88" />
        <path d="M17.29 21.02c.12-.6.43-2.3.5-3.02" />
        <path d="M2 12a10 10 0 0 1 18-6" />
        <path d="M2 16h.01" />
        <path d="M21.8 16c.2-2 .131-5.354 0-6" />
        <path d="M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2" />
        <path d="M8.65 22c.21-.66.45-1.32.57-2" />
        <path d="M9 6.8a6 6 0 0 1 9 5.2v2" />
      </svg>
    ),
  },
  {
    title: "Blockchain Records",
    description:
      "Anchors the file hash and verification verdict on-chain so recorded provenance cannot be silently modified.",
    violet: false,
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect width="7" height="7" x="3" y="3" rx="1" />
        <rect width="7" height="7" x="14" y="3" rx="1" />
        <rect width="7" height="7" x="14" y="14" rx="1" />
        <rect width="7" height="7" x="3" y="14" rx="1" />
      </svg>
    ),
  },
  {
    title: "Independent Verification",
    description:
      "Share a permanent verification URL, scannable QR code, or PDF report so anyone can check the record publicly.",
    violet: true,
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 2 4 5.5v6.2c0 5.1 3.4 9.7 8 11.3 4.6-1.6 8-6.2 8-11.3V5.5L12 2Z" />
        <path d="m9 12 2 2 4-4" />
      </svg>
    ),
  },
];

const CapabilitiesSection = () => {
  return (
    <section className="verix-section" aria-labelledby="verix-capabilities-title">
      <SectionHeader
        eyebrow="Core Capabilities"
        title="Forensic Pipeline Built for Verifiable Media"
        subtitle="Each stage contributes a distinct signal to help evaluate and preserve media provenance."
        headingId="verix-capabilities-title"
        size="lg"
      />

      <div className="verix-grid-4">
        {CAPABILITIES.map((item) => (
          <Card key={item.title} padding="md" className="verix-feature-card">
            <div className={`verix-icon-box ${item.violet ? "verix-icon-box-violet" : ""}`}>
              {item.icon}
            </div>
            <h3 className="verix-card-title">{item.title}</h3>
            <p className="verix-card-copy">{item.description}</p>
          </Card>
        ))}
      </div>
    </section>
  );
};

export default CapabilitiesSection;
