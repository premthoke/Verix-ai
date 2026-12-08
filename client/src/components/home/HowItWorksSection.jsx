import React from "react";
import { Card, SectionHeader } from "../ui";

const STEPS = [
  {
    step: "01",
    title: "Upload Media",
    description: "Select or drop an image file (up to 20 MB) in the verification workspace.",
  },
  {
    step: "02",
    title: "Analyze with AI",
    description: "Authenticated uploads are evaluated by the AI detection service for manipulation signals.",
  },
  {
    step: "03",
    title: "Hash Original File",
    description: "A SHA-256 cryptographic fingerprint is generated from the original uploaded file.",
  },
  {
    step: "04",
    title: "Anchor on Blockchain",
    description: "The file hash and verification outcome are submitted to the smart contract registry.",
  },
  {
    step: "05",
    title: "Verify Publicly",
    description: "Confirm records anytime by re-verifying a file or visiting /verify/:verificationId.",
  },
];

const HowItWorksSection = () => {
  return (
    <section id="how-it-works" className="verix-section" aria-labelledby="verix-how-title">
      <SectionHeader
        eyebrow="Workflow"
        title="How Verix AI Works"
        subtitle="End-to-end flow from media upload to public cryptographic verification."
        headingId="verix-how-title"
        size="lg"
      />

      <div className="verix-grid-5">
        {STEPS.map((item) => (
          <Card key={item.step} variant="subtle" padding="md" className="verix-feature-card">
            <span className="verix-step-num">STEP {item.step}</span>
            <h3 className="verix-card-title">{item.title}</h3>
            <p className="verix-card-copy">{item.description}</p>
          </Card>
        ))}
      </div>
    </section>
  );
};

export default HowItWorksSection;
