import React, { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { useTheme } from "../context/ThemeContext.jsx";
import ThemeToggle from "./ThemeToggle.jsx";
import Button from "./ui/Button.jsx";

const BrandShieldIcon = () => (
  <svg
    width="15"
    height="15"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.1"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M12 2 4 5.5v6.2c0 5.1 3.4 9.7 8 11.3 4.6-1.6 8-6.2 8-11.3V5.5L12 2Z" />
    <path d="m9 12 2 2 4-4" />
  </svg>
);

const MenuIcon = ({ open }) =>
  open ? (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true">
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </svg>
  ) : (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true">
      <path d="M4 7h16" />
      <path d="M4 12h16" />
      <path d="M4 17h16" />
    </svg>
  );

const ChevronDownIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m6 9 6 6 6-6" />
  </svg>
);

const Navbar = () => {
  const { isLoggedIn, user, logout } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const accountRef = useRef(null);

  useEffect(() => {
    setMenuOpen(false);
    setAccountOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!menuOpen && !accountOpen) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        setMenuOpen(false);
        setAccountOpen(false);
      }
    };
    const onPointerDown = (e) => {
      if (accountRef.current && !accountRef.current.contains(e.target)) {
        setAccountOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mousedown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mousedown", onPointerDown);
    };
  }, [menuOpen, accountOpen]);

  const handleLogout = () => {
    setMenuOpen(false);
    setAccountOpen(false);
    logout();
    navigate("/login");
  };

  const isActive = (path) => location.pathname === path;
  const navLinkClass = (path) =>
    `verix-nav-link ${isActive(path) ? "active" : ""}`.trim();

  const userInitial = user?.name?.trim()?.charAt(0) || "U";

  return (
    <div className="verix-header-wrap">
      <div className="verix-header-inner">
        <header className="verix-navbar">
          <div className="verix-navbar-left">
            <Link to="/" className="verix-brand" aria-label="Verix AI home">
              <span className="verix-brand-mark">
                <BrandShieldIcon />
              </span>
              <span className="verix-brand-wordmark">
                <span className="verix-brand-name">Verix AI</span>
                <span className="verix-brand-version">v2</span>
              </span>
            </Link>

            <nav className="verix-desktop-nav" aria-label="Primary navigation">
              <Link
                to="/"
                className={navLinkClass("/")}
                aria-current={isActive("/") ? "page" : undefined}
              >
                Workspace
              </Link>
              {isLoggedIn && (
                <Link
                  to="/history"
                  className={navLinkClass("/history")}
                  aria-current={isActive("/history") ? "page" : undefined}
                >
                  History
                </Link>
              )}
            </nav>
          </div>

          <div className="verix-navbar-right">
            <ThemeToggle />

            <div className="verix-desktop-auth">
              {isLoggedIn ? (
                <div className="verix-menu-anchor" ref={accountRef}>
                  <button
                    type="button"
                    className="verix-user-trigger"
                    onClick={() => setAccountOpen((prev) => !prev)}
                    aria-expanded={accountOpen}
                    aria-haspopup="menu"
                    aria-label="Account and settings menu"
                  >
                    <span className="verix-user-avatar" aria-hidden="true">
                      {userInitial}
                    </span>
                    <span>{user?.name || "Account"}</span>
                    <ChevronDownIcon />
                  </button>

                  {accountOpen && (
                    <div className="verix-popover" role="menu" aria-label="Account settings">
                      <div className="verix-popover-head">
                        <div className="verix-popover-name">{user?.name || "Account"}</div>
                        {user?.email && <div className="verix-popover-sub">{user.email}</div>}
                      </div>

                      <div className="verix-popover-section">
                        <div className="verix-popover-label">Navigation</div>
                        <Link to="/" className="verix-popover-item" role="menuitem">
                          <span>Workspace &amp; Overview</span>
                        </Link>
                        <Link to="/history" className="verix-popover-item" role="menuitem">
                          <span>Verification History</span>
                        </Link>
                      </div>

                      <div className="verix-popover-section">
                        <div className="verix-popover-label">Preferences</div>
                        <button
                          type="button"
                          className="verix-popover-item"
                          onClick={toggleTheme}
                          role="menuitem"
                        >
                          <span>Appearance</span>
                          <span style={{ fontSize: "var(--text-xs)", color: "var(--text-muted)" }}>
                            {isDark ? "Dark" : "Light"}
                          </span>
                        </button>
                      </div>

                      <div className="verix-popover-section" style={{ borderTop: "1px solid var(--border-subtle)", paddingTop: "var(--space-2)" }}>
                        <button
                          type="button"
                          className="verix-popover-item verix-popover-item-danger"
                          onClick={handleLogout}
                          role="menuitem"
                        >
                          <span>Sign out</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <Link
                    to="/login"
                    className={navLinkClass("/login")}
                    aria-current={isActive("/login") ? "page" : undefined}
                  >
                    Sign in
                  </Link>
                  <Link
                    to="/register"
                    className={`verix-btn verix-btn-sm ${
                      isActive("/register") ? "verix-btn-outline" : "verix-btn-primary"
                    }`}
                    aria-current={isActive("/register") ? "page" : undefined}
                  >
                    Get started
                  </Link>
                </>
              )}
            </div>

            <button
              type="button"
              className="verix-menu-btn"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-expanded={menuOpen}
              aria-controls="verix-mobile-menu"
              aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
              data-testid="mobile-menu-toggle"
            >
              <MenuIcon open={menuOpen} />
            </button>
          </div>
        </header>

        <div
          id="verix-mobile-menu"
          className={`verix-mobile-drawer ${menuOpen ? "open" : ""}`}
          hidden={!menuOpen}
        >
          <nav className="verix-mobile-nav-list" aria-label="Mobile navigation">
            <Link
              to="/"
              className={navLinkClass("/")}
              aria-current={isActive("/") ? "page" : undefined}
            >
              Workspace
            </Link>
            {isLoggedIn && (
              <Link
                to="/history"
                className={navLinkClass("/history")}
                aria-current={isActive("/history") ? "page" : undefined}
              >
                History
              </Link>
            )}
          </nav>

          <div className="verix-mobile-auth">
            {isLoggedIn ? (
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "var(--space-2)" }}>
                <div style={{ minWidth: 0 }}>
                  <div className="verix-popover-name">{user?.name || "Account"}</div>
                  {user?.email && <div className="verix-popover-sub">{user.email}</div>}
                </div>
                <Button variant="danger" size="sm" onClick={handleLogout}>
                  Sign out
                </Button>
              </div>
            ) : (
              <div style={{ display: "flex", gap: "var(--space-2)" }}>
                <Link
                  to="/login"
                  className="verix-btn verix-btn-secondary verix-btn-sm verix-btn-block"
                  aria-current={isActive("/login") ? "page" : undefined}
                >
                  Sign in
                </Link>
                <Link
                  to="/register"
                  className="verix-btn verix-btn-primary verix-btn-sm verix-btn-block"
                  aria-current={isActive("/register") ? "page" : undefined}
                >
                  Get started
                </Link>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default Navbar;
