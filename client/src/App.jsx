import React, { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import Upload from "./components/Upload";
import AnalysisResults from "./components/AnalysisResults";
import AppShell from "./components/AppShell";
import AuthGateModal from "./components/AuthGateModal";
import Dashboard from "./pages/Dashboard";
import HeroSection from "./components/home/HeroSection";
import CapabilitiesSection from "./components/home/CapabilitiesSection";
import HowItWorksSection from "./components/home/HowItWorksSection";
import TrustSection from "./components/home/TrustSection";
import LandingFooter from "./components/home/LandingFooter";
import { useAuth } from "./context/AuthContext";
import { getReportAPI, saveGuestReportAPI } from "./services/api";
import { Alert, SectionHeader } from "./components/ui";
import { formatConfidencePercent } from "./utils/verifications";
import {
  clearPendingGuestSession,
  continueAuthenticatedAction,
  generateVerificationPdf,
  readPendingGuestSession,
  savePendingGuestSession,
} from "./utils/workspace";
import "./App.css";
import "./styles/Home.css";
import "./styles/Workspace.css";
import { jsPDF } from "jspdf";
import QRCode from "qrcode";

function App() {
  const { isLoggedIn, token } = useAuth();
  const location = useLocation();
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [result, setResult] = useState(null);
  const [verifyResult, setVerifyResult] = useState(null);
  const [verifyError, setVerifyError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [savingReport, setSavingReport] = useState(false);
  const [gateAction, setGateAction] = useState(null); // "download_pdf" | "save_history" | null
  const [continuationError, setContinuationError] = useState(null);
  const resumingGuestRef = useRef(false);

  useEffect(() => {
    if (location.hash) {
      const target = document.getElementById(location.hash.slice(1));
      if (target) {
        target.scrollIntoView();
      }
    }
  }, [location.hash]);

  const generatePdfForResult = useCallback(
    async (targetResult, activeToken) => {
      if (!targetResult || !activeToken) return;

      let reportSource = targetResult;
      if (targetResult.verificationId) {
        try {
          const ownedRes = await getReportAPI(targetResult.verificationId, activeToken);
          if (ownedRes?.data?.verificationId) {
            reportSource = {
              ...targetResult,
              blockchainStatus: ownedRes.data.blockchainStatus ?? targetResult.blockchainStatus,
              txHash: ownedRes.data.txHash ?? targetResult.txHash,
            };
          }
        } catch {
          // Use already-verified upload payload when newly promoted or during transient read errors
        }
      }

      const pdfConfidence = formatConfidencePercent(reportSource.ai?.confidence);
      await generateVerificationPdf({
        report: reportSource,
        verifyResult,
        confidencePct: pdfConfidence,
        timestampText: `Generated: ${new Date().toLocaleString()}`,
        origin: window.location.origin,
        jsPDF,
        QRCode,
      });
    },
    [verifyResult]
  );

  const runContinuation = useCallback(
    async ({
      pendingAction,
      targetResult,
      activeToken,
      fallbackMessage,
      includePdfCallback = true,
    }) => {
      if (!targetResult || !activeToken || resumingGuestRef.current) {
        return;
      }

      resumingGuestRef.current = true;
      clearPendingGuestSession();
      setSavingReport(true);
      setContinuationError(null);

      try {
        await continueAuthenticatedAction({
          pendingAction,
          result: targetResult,
          token: activeToken,
          saveReportFn: saveGuestReportAPI,
          onSavedResult: (saved) => setResult(saved),
          onDownloadPdf: includePdfCallback
            ? (saved) => generatePdfForResult(saved, activeToken)
            : undefined,
        });
      } catch (err) {
        setContinuationError(
          err.response?.data?.error || err.message || fallbackMessage
        );
      } finally {
        resumingGuestRef.current = false;
        setSavingReport(false);
      }
    },
    [generatePdfForResult]
  );

  // If a guest authenticated via /login or /register and navigated back to /,
  // restore preserved guest analysis context and continue their intended action cleanly.
  useEffect(() => {
    const pending = readPendingGuestSession();
    if (!pending) return;

    setResult((prev) => prev || pending.result);

    if (isLoggedIn && token && pending.result && !resumingGuestRef.current) {
      runContinuation({
        pendingAction: pending.action,
        targetResult: pending.result,
        activeToken: token,
        fallbackMessage: "Could not save your guest analysis automatically.",
      });
    }
  }, [isLoggedIn, token, runContinuation]);

  const openAuthGate = (action) => {
    setContinuationError(null);
    savePendingGuestSession({ result, action });
    setGateAction(action);
  };

  const handleCloseAuthGate = useCallback(() => {
    clearPendingGuestSession();
    setGateAction(null);
  }, []);

  const handleDownloadClick = async () => {
    if (!result || savingReport) return;
    if (!isLoggedIn || !token) {
      openAuthGate("download_pdf");
      return;
    }

    if (result.guest && result.guestToken && !result.verificationId) {
      await runContinuation({
        pendingAction: "download_pdf",
        targetResult: result,
        activeToken: token,
        fallbackMessage: "Could not prepare PDF report.",
      });
      return;
    }

    setSavingReport(true);
    setContinuationError(null);
    try {
      await generatePdfForResult(result, token);
    } catch (err) {
      setContinuationError(
        err.response?.data?.error || err.message || "Could not prepare PDF report."
      );
    } finally {
      setSavingReport(false);
    }
  };

  const handleSaveToHistoryClick = async () => {
    if (!result || savingReport) return;
    if (!isLoggedIn || !token) {
      openAuthGate("save_history");
      return;
    }
    if (result.guest && result.guestToken && !result.verificationId) {
      await runContinuation({
        pendingAction: "save_history",
        targetResult: result,
        activeToken: token,
        fallbackMessage: "Could not save analysis.",
        includePdfCallback: false,
      });
    }
  };

  const handleModalAuthenticated = async (freshToken) => {
    const intended = gateAction || "save_history";
    setGateAction(null);
    if (!result) {
      clearPendingGuestSession();
      return;
    }

    await runContinuation({
      pendingAction: intended,
      targetResult: result,
      activeToken: freshToken,
      fallbackMessage: "Failed to save analysis.",
    });
  };

  return (
    <AppShell layout="wide">
      <div className="verix-home">
        {!isLoggedIn && <HeroSection />}

        <section id="workspace" className="verix-section" aria-label="Media verification workspace">
          <SectionHeader
            eyebrow="Verification Workspace"
            title="Analyze & Verify Media"
            subtitle={
              isLoggedIn
                ? "Upload an image to run AI inspection, anchor its SHA-256 hash on-chain, and download a PDF certificate."
                : "Upload an image for instant guest AI analysis and SHA-256 hashing. Sign in anytime to save reports and history."
            }
            size="lg"
          />

          {continuationError && (
            <Alert variant="danger" title="Report Action Error" style={{ marginBottom: "var(--space-4)" }}>
              {continuationError}
            </Alert>
          )}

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
              savingReport={savingReport}
              isAuthenticated={isLoggedIn}
              onDownloadPDF={handleDownloadClick}
              onSaveToHistory={handleSaveToHistoryClick}
            />
          </div>
        </section>

        {isLoggedIn && (
          <div className="verix-section-lined">
            <Dashboard refreshTrigger={result?.verificationId || null} />
          </div>
        )}

        {!isLoggedIn && (
          <>
            <CapabilitiesSection />
            <HowItWorksSection />
            <TrustSection />
          </>
        )}

        <LandingFooter />
      </div>

      <AuthGateModal
        open={Boolean(gateAction)}
        pendingAction={gateAction || "save_history"}
        guestResult={result}
        onClose={handleCloseAuthGate}
        onAuthenticated={handleModalAuthenticated}
      />
    </AppShell>
  );
}

export default App;
