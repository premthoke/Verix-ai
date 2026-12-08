import React from "react";
import Navbar from "./Navbar.jsx";

/**
 * Shared application layout providing the sticky global header and consistent
 * responsive content container across all routes.
 *
 * layout:
 * - "default"  : standard 1200px container
 * - "wide"     : 1280px container for data/analysis workspace views
 * - "narrow"   : 760px container for focused single-column views
 * - "centered" : vertically centered container for auth and public verify cards
 */
const AppShell = ({ layout = "default", className = "", children }) => {
  const mainClasses = [
    "verix-main",
    layout === "wide" ? "verix-main-wide" : "",
    layout === "narrow" ? "verix-main-narrow" : "",
    layout === "centered" ? "verix-main-centered" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className="verix-shell">
      <Navbar />
      <main className={mainClasses}>{children}</main>
    </div>
  );
};

export default AppShell;
