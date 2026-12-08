import React from "react";
import { SectionHeader } from "../ui";

const STEPS = [
  {
    step: "01",
    title: "Upload",
    description: "Drop an image up to 20 MB into the verification workspace.",
  },
  {
    step: "02",
    title: "Inspect",
    description: "Sightengine AI evaluates manipulation signals and scores likelihood.",
  },
  {
    step: "03",
    title: "Fingerprint",
    description: "SHA-256 computes a deterministic digest of the original bytes.",
  },
  {
    step: "04",
    title: "Anchor",
    description: "The hash and verdict are submitted to the Sepolia smart contract.",
  },
  {
    step: "05",
    title: "Verify",
    description: "Share the public /verify/:id URL, QR certificate, or re-check files anytime.",
  },
];

const HowItWorksSection = () => {
  return (
    <section id="how-it-works" className="verix-section verix-section-lined" aria-labelledby="verix-how-title">
      <SectionHeader
        eyebrow="Pipeline"
        title="How Verix AI works"
        headingId="verix-how-title"
        size="md"
      />

      <div className="verix-pipeline-list">
        {STEPS.map((item) => (
          <div key={item.step} className="verix-editorial-item">
            <span className="verix-step-num">{item.step}</span>
            <h3 className="verix-card-title">{item.title}</h3>
            <p className="verix-card-copy">{item.description}</p>
          </div>
        ))}
      </div>
    </section>
  );
};

export default HowItWorksSection;
