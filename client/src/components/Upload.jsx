import React, { useCallback, useEffect, useRef, useState } from "react";
import { useDropzone } from "react-dropzone";
import { uploadAPI, verifyAPI } from "../services/api";
import { useAuth } from "../context/AuthContext";
import { Link, useNavigate } from "react-router-dom";
import { Alert, Button, Card, StatusBadge } from "./ui";
import {
  DROPZONE_ACCEPT,
  MAX_FILE_SIZE_BYTES,
  MAX_FILE_SIZE_LABEL,
  SUPPORTED_IMAGE_FORMATS,
  executeAnalyzeUpload,
  executeVerifyLookup,
  formatFileSize,
  validateSelectedFile,
} from "../utils/workspace";

const UploadCloudIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <polyline points="17 8 12 3 7 8" />
    <line x1="12" y1="3" x2="12" y2="15" />
  </svg>
);

const Upload = ({
  file,
  preview,
  setFile,
  setPreview,
  setResult,
  loading = false,
  setLoading,
  setVerifyResult,
  verifying = false,
  setVerifying,
  setVerifyError,
}) => {
  const { token, isLoggedIn, logout } = useAuth();
  const navigate = useNavigate();
  const [uploadError, setUploadError] = useState(null);
  const objectUrlRef = useRef(null);

  const isBusy = Boolean(loading || verifying);

  const revokeActivePreview = useCallback(() => {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => revokeActivePreview();
  }, [revokeActivePreview]);

  const handleClearFile = useCallback(() => {
    if (isBusy) return;
    revokeActivePreview();
    setFile(null);
    setPreview(null);
    setResult?.(null);
    setVerifyResult?.(null);
    setVerifyError?.(null);
    setUploadError(null);
  }, [isBusy, revokeActivePreview, setFile, setPreview, setResult, setVerifyResult, setVerifyError]);

  const onDrop = useCallback(
    (acceptedFiles) => {
      if (!acceptedFiles || acceptedFiles.length === 0) return;

      const selected = acceptedFiles[0];
      const validation = validateSelectedFile(selected);

      if (!validation.valid) {
        setUploadError(validation.error);
        return;
      }

      revokeActivePreview();
      const previewUrl = URL.createObjectURL(selected);
      objectUrlRef.current = previewUrl;

      setFile(selected);
      setPreview(previewUrl);
      setResult?.(null);
      setVerifyResult?.(null);
      setVerifyError?.(null);
      setUploadError(null);
    },
    [revokeActivePreview, setFile, setPreview, setResult, setVerifyResult, setVerifyError]
  );

  const onDropRejected = useCallback((fileRejections) => {
    const firstRejection = fileRejections?.[0];
    const rejectedFile = firstRejection?.file;

    if (rejectedFile && rejectedFile.size > MAX_FILE_SIZE_BYTES) {
      setUploadError(
        `File is too large (${formatFileSize(rejectedFile.size)}). Maximum allowed file size is ${MAX_FILE_SIZE_LABEL}.`
      );
      return;
    }

    setUploadError(
      `Unsupported file format. Accepted formats: ${SUPPORTED_IMAGE_FORMATS.join(", ")}.`
    );
  }, []);

  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    onDrop,
    onDropRejected,
    multiple: false,
    disabled: isBusy,
    accept: DROPZONE_ACCEPT,
  });

  const handleUpload = async () => {
    if (!file) {
      setUploadError("Please select an image file before starting AI analysis.");
      return;
    }

    await executeAnalyzeUpload({
      file,
      token,
      uploadFn: uploadAPI,
      setLoading,
      setResult,
      setUploadError,
      setVerifyResult,
      setVerifyError,
      onUnauthorized: () => {
        logout();
        navigate("/login", { state: { from: "/" } });
      },
    });
  };

  const handleVerify = async () => {
    if (!file) {
      setUploadError("Please select an image file before verifying on-chain.");
      return;
    }

    await executeVerifyLookup({
      file,
      verifyFn: verifyAPI,
      setVerifying,
      setUploadError,
      setVerifyResult,
      setVerifyError,
    });
  };

  return (
    <Card padding="md" className="verix-workspace-panel">
      <div className="verix-panel-head">
        <div>
          <h3 className="verix-panel-title">Upload Media</h3>
          <p className="verix-panel-desc">
            Select an image for AI analysis &amp; hashing, or verify an existing on-chain record.
          </p>
        </div>
        <StatusBadge variant="info" size="sm">
          Max {MAX_FILE_SIZE_LABEL}
        </StatusBadge>
      </div>

      <div
        {...getRootProps({
          role: "button",
          tabIndex: isBusy ? -1 : 0,
          "aria-label": "Upload image file by drag and drop or file picker",
          "aria-disabled": isBusy,
          "data-testid": "upload-dropzone",
          className: `verix-dropzone ${isDragActive ? "verix-dropzone-active" : ""} ${
            isBusy ? "verix-dropzone-disabled" : ""
          }`.trim(),
        })}
      >
        <input {...getInputProps({ "data-testid": "upload-file-input" })} />

        <div className="verix-dropzone-icon">
          <UploadCloudIcon />
        </div>

        <div>
          <p className="verix-dropzone-title">
            {isDragActive
              ? "Drop image to stage for inspection"
              : "Drag and drop an image here, or browse"}
          </p>
          <p className="verix-dropzone-hint">
            Original file bytes are hashed with SHA-256 without modification.
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isBusy}
          onClick={(e) => {
            e.stopPropagation();
            open();
          }}
        >
          Choose Image
        </Button>

        <div className="verix-format-pills" aria-label="Supported image formats">
          {SUPPORTED_IMAGE_FORMATS.map((fmt) => (
            <span key={fmt} className="verix-format-pill">
              {fmt}
            </span>
          ))}
        </div>
      </div>

      {file && (
        <div className="verix-file-card" data-testid="selected-file-card">
          <div className="verix-file-info">
            {preview && (
              <img
                src={preview}
                alt={`Selected file ${file.name}`}
                className="verix-file-thumb"
              />
            )}
            <div className="verix-file-meta">
              <span className="verix-file-name" title={file.name}>
                {file.name}
              </span>
              <span className="verix-file-sub">
                {formatFileSize(file.size)}
                {file.type ? ` · ${file.type}` : ""}
              </span>
            </div>
          </div>

          <div className="verix-file-actions">
            <Button
              variant="secondary"
              size="sm"
              disabled={isBusy}
              onClick={open}
            >
              Change
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={isBusy}
              onClick={handleClearFile}
              aria-label="Remove selected file"
            >
              Remove
            </Button>
          </div>
        </div>
      )}

      {uploadError && (
        <Alert variant="danger" title="Upload validation or request error">
          {uploadError}
        </Alert>
      )}

      <div className="verix-upload-actions">
        {isLoggedIn ? (
          <Button
            variant="primary"
            block
            disabled={isBusy}
            onClick={handleUpload}
          >
            {loading ? "Analyzing Media…" : "Analyze Media"}
          </Button>
        ) : (
          <Alert variant="info">
            <Link
              to="/login"
              style={{
                color: "var(--accent-primary-text)",
                textDecoration: "underline",
                fontWeight: 600,
              }}
            >
              Log in
            </Link>{" "}
            to run AI analysis and anchor new provenance records.
          </Alert>
        )}

        <Button
          variant="secondary"
          block
          disabled={isBusy}
          onClick={handleVerify}
        >
          {verifying ? "Verifying On-Chain…" : "Verify Authenticity"}
        </Button>
      </div>
    </Card>
  );
};

export default Upload;
