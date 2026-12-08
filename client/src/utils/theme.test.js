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

test("normalizeTheme accepts dark and light and defaults invalid values to dark", () => {
  assert.equal(normalizeTheme("dark"), "dark");
  assert.equal(normalizeTheme("light"), "light");
  assert.equal(normalizeTheme(null), DEFAULT_THEME);
  assert.equal(normalizeTheme(undefined), DEFAULT_THEME);
  assert.equal(normalizeTheme("neon"), DEFAULT_THEME);
});

test("readStoredTheme defaults to dark for first-time visitors and handles storage errors", () => {
  assert.equal(readStoredTheme(createMemoryStorage()), "dark");
  assert.equal(
    readStoredTheme(createMemoryStorage({ [THEME_STORAGE_KEY]: "light" })),
    "light"
  );
  assert.equal(
    readStoredTheme(createMemoryStorage({ [THEME_STORAGE_KEY]: "invalid" })),
    "dark"
  );

  const throwingStorage = {
    getItem() {
      throw new Error("Blocked");
    },
  };
  assert.equal(readStoredTheme(throwingStorage), "dark");
});

test("persistTheme stores normalized theme and ignores storage errors", () => {
  const storage = createMemoryStorage();
  assert.equal(persistTheme("light", storage), "light");
  assert.equal(storage.getItem(THEME_STORAGE_KEY), "light");

  assert.equal(persistTheme("bogus", storage), "dark");
  assert.equal(storage.getItem(THEME_STORAGE_KEY), "dark");

  const throwingStorage = {
    setItem() {
      throw new Error("QuotaExceeded");
    },
  };
  assert.equal(persistTheme("light", throwingStorage), "light");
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
