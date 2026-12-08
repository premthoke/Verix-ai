import React, { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import ThemeToggle from "./ThemeToggle.jsx";
import Button from "./ui/Button.jsx";

const BrandShieldIcon = () => (
  <svg
    width="18"
    height="18"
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
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </svg>
  ) : (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M4 6h16" />
      <path d="M4 12h16" />
      <path d="M4 18h16" />
    </svg>
  );

const Navbar = () => {
  const { isLoggedIn, user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);

  // Close mobile menu when route changes
  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  // Close mobile menu on Escape key
  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [menuOpen]);

  const handleLogout = () => {
    setMenuOpen(false);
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
                <span className="verix-brand-tag">V2</span>
              </span>
            </Link>

            <nav className="verix-desktop-nav" aria-label="Primary navigation">
              <Link
                to="/"
                className={navLinkClass("/")}
                aria-current={isActive("/") ? "page" : undefined}
              >
                Dashboard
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
            <span className="verix-status-pill" title="Verification engine status">
              <span className="verix-status-dot" aria-hidden="true" />
              System Online
            </span>

            <ThemeToggle />

            <div className="verix-desktop-auth">
              {isLoggedIn ? (
                <>
                  <span className="verix-user-chip" title={user?.email || user?.name}>
                    <span className="verix-user-avatar" aria-hidden="true">
                      {userInitial}
                    </span>
                    <span>{user?.name || "Account"}</span>
                  </span>
                  <Button variant="ghost" size="sm" onClick={handleLogout}>
                    Logout
                  </Button>
                </>
              ) : (
                <>
                  <Link
                    to="/login"
                    className={navLinkClass("/login")}
                    aria-current={isActive("/login") ? "page" : undefined}
                  >
                    Login
                  </Link>
                  <Link
                    to="/register"
                    className={`verix-btn verix-btn-sm ${
                      isActive("/register") ? "verix-btn-outline" : "verix-btn-primary"
                    }`}
                    aria-current={isActive("/register") ? "page" : undefined}
                  >
                    Register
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
              Dashboard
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
              <>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "var(--space-2)" }}>
                  <span className="verix-user-chip">
                    <span className="verix-user-avatar" aria-hidden="true">
                      {userInitial}
                    </span>
                    <span>{user?.name || "Account"}</span>
                  </span>
                  <Button variant="danger" size="sm" onClick={handleLogout}>
                    Logout
                  </Button>
                </div>
              </>
            ) : (
              <div style={{ display: "flex", gap: "var(--space-2)" }}>
                <Link
                  to="/login"
                  className={`verix-btn verix-btn-secondary verix-btn-sm verix-btn-block`}
                  aria-current={isActive("/login") ? "page" : undefined}
                >
                  Login
                </Link>
                <Link
                  to="/register"
                  className={`verix-btn verix-btn-primary verix-btn-sm verix-btn-block`}
                  aria-current={isActive("/register") ? "page" : undefined}
                >
                  Register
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
