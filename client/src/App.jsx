import React, { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import Upload from "./components/Upload";
import AnalysisResults from "./components/AnalysisResults";
import AppShell from "./components/AppShell";
import Dashboard from "./pages/Dashboard";
import HeroSection from "./components/home/HeroSection";
import CapabilitiesSection from "./components/home/CapabilitiesSection";
import HowItWorksSection from "./components/home/HowItWorksSection";
import TrustSection from "./components/home/TrustSection";
import LandingFooter from "./components/home/LandingFooter";
import { useAuth } from "./context/AuthContext";
import { SectionHeader } from "./components/ui";
import { formatConfidencePercent } from "./utils/verifications";
import { buildPdfReportMetadata } from "./utils/workspace";
import "./App.css";
import "./styles/Home.css";
import "./styles/Workspace.css";
import { jsPDF } from "jspdf";
import QRCode from "qrcode";

function App() {
  const { isLoggedIn } = useAuth();
  const location = useLocation();
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [result, setResult] = useState(null);
  const [verifyResult, setVerifyResult] = useState(null);
  const [verifyError, setVerifyError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [verifying, setVerifying] = useState(false);

  useEffect(() => {
    if (location.hash) {
      const target = document.getElementById(location.hash.slice(1));
      if (target) {
        target.scrollIntoView();
      }
    }
  }, [location.hash]);

  const downloadPDF = async () => {
    if (!result) return;

    const doc = new jsPDF();

    doc.setFontSize(18);
    doc.text("Verix AI Verification Report", 20, 20);

    doc.setFontSize(12);
    const pdfConfidence = formatConfidencePercent(result.ai?.confidence);
    const reportLines = buildPdfReportMetadata(result, verifyResult, pdfConfidence);
    doc.text(reportLines.resultText, 20, 40);
    doc.text(reportLines.scoreText, 20, 50);
    doc.text(reportLines.blockchainText, 20, 60);
    doc.text(reportLines.hashText, 20, 70);

    doc.text(
      `Generated: ${new Date().toLocaleString()}`,
      20,
      80
    );

    // QR encodes the permanent public verification URL.
    // window.location.origin works for localhost, Vercel, and any deployment.
    // result.verificationId is the UUID from Brick 4/5 — the stable public ID.
    const verificationUrl = `${window.location.origin}/verify/${result.verificationId}`;
    const qrImage = await QRCode.toDataURL(verificationUrl);

    doc.addImage(qrImage, "PNG", 140, 40, 50, 50);

    doc.save("verix-report.pdf");
  };

  return (
    <AppShell layout="wide">
      <div className="verix-home">
        {isLoggedIn ? (
          <Dashboard refreshTrigger={result?.verificationId || null} />
        ) : (
          <HeroSection />
        )}

        <section id="workspace" className="verix-section" aria-label="Media verification workspace">
          <SectionHeader
            eyebrow="Live Workspace"
            title="Analyze & Verify Media"
            subtitle="Upload an image (up to 20 MB) to run AI detection, compute its original-file SHA-256 hash, verify on-chain, and export a PDF certificate."
            size="lg"
          />

          <div className="verix-workspace-grid">
            <Upload
              file={file}
              preview={preview}
              setFile={setFile}
              setPreview={setPreview}
              setResult={setResult}
              loading={loading}
              setLoading={setLoading}
              setVerifyResult={setVerifyResult}
              verifying={verifying}
              setVerifying={setVerifying}
              setVerifyError={setVerifyError}
            />

            <AnalysisResults
              file={file}
              preview={preview}
              result={result}
              verifyResult={verifyResult}
              verifyError={verifyError}
              loading={loading}
              verifying={verifying}
              onDownloadPDF={downloadPDF}
            />
          </div>
        </section>

        <CapabilitiesSection />

        <HowItWorksSection />

        <TrustSection />

        <LandingFooter />
      </div>
    </AppShell>
  );
}

export default App;
