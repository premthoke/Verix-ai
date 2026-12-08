import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_THEME,
  THEME_STORAGE_KEY,
  applyThemeToDocument,
  normalizeTheme,
  persistTheme,
  readStoredTheme,
} from "./theme.js";

function createMemoryStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
  };
}

test("normalizeTheme accepts dark and light and defaults invalid values to light", () => {
  assert.equal(DEFAULT_THEME, "light");
  assert.equal(normalizeTheme("dark"), "dark");
  assert.equal(normalizeTheme("light"), "light");
  assert.equal(normalizeTheme(null), DEFAULT_THEME);
  assert.equal(normalizeTheme(undefined), DEFAULT_THEME);
  assert.equal(normalizeTheme("neon"), DEFAULT_THEME);
});

test("readStoredTheme defaults to light for first-time visitors and handles storage errors", () => {
  assert.equal(readStoredTheme(createMemoryStorage()), "light");
  assert.equal(
    readStoredTheme(createMemoryStorage({ [THEME_STORAGE_KEY]: "dark" })),
    "dark"
  );
  assert.equal(
    readStoredTheme(createMemoryStorage({ [THEME_STORAGE_KEY]: "invalid" })),
    "light"
  );

  const throwingStorage = {
    getItem() {
      throw new Error("Blocked");
    },
  };
  assert.equal(readStoredTheme(throwingStorage), "light");
});

test("persistTheme stores normalized theme and ignores storage errors", () => {
  const storage = createMemoryStorage();
  assert.equal(persistTheme("dark", storage), "dark");
  assert.equal(storage.getItem(THEME_STORAGE_KEY), "dark");

  assert.equal(persistTheme("bogus", storage), "light");
  assert.equal(storage.getItem(THEME_STORAGE_KEY), "light");

  const throwingStorage = {
    setItem() {
      throw new Error("QuotaExceeded");
    },
  };
  assert.equal(persistTheme("dark", throwingStorage), "dark");
});

test("applyThemeToDocument sets dataset.theme and colorScheme", () => {
  const fakeRoot = { dataset: {}, style: {} };
  applyThemeToDocument("light", fakeRoot);
  assert.equal(fakeRoot.dataset.theme, "light");
  assert.equal(fakeRoot.style.colorScheme, "light");

  applyThemeToDocument("dark", fakeRoot);
  assert.equal(fakeRoot.dataset.theme, "dark");
  assert.equal(fakeRoot.style.colorScheme, "dark");
});
