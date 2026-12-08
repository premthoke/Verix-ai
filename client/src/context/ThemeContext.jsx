import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import {
  applyThemeToDocument,
  normalizeTheme,
  persistTheme,
  readStoredTheme,
} from "../utils/theme.js";

const ThemeContext = createContext(null);

/**
 * ThemeProvider — manages Dark / Light theme state across the application.
 * Defaults to "dark" for first-time visitors and persists changes in localStorage.
 */
export const ThemeProvider = ({ children }) => {
  const [theme, setThemeState] = useState(() => readStoredTheme());

  useEffect(() => {
    applyThemeToDocument(theme);
    persistTheme(theme);
  }, [theme]);

  const setTheme = useCallback((nextTheme) => {
    setThemeState((current) => {
      const resolved = typeof nextTheme === "function" ? nextTheme(current) : nextTheme;
      return normalizeTheme(resolved);
    });
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((current) => (current === "dark" ? "light" : "dark"));
  }, []);

  const value = {
    theme,
    isDark: theme === "dark",
    isLight: theme === "light",
    setTheme,
    toggleTheme,
  };

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

/**
 * useTheme — consume the active theme and switcher controls.
 */
export const useTheme = () => {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error("useTheme must be used inside <ThemeProvider>");
  }
  return ctx;
};

export default ThemeContext;
