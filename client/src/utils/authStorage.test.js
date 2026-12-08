import test from "node:test";
import assert from "node:assert/strict";
import {
  TOKEN_KEY,
  USER_KEY,
  clearAuthSession,
  isValidUserId,
  persistAuthSession,
  readStoredToken,
  readStoredUser,
} from "./authStorage.js";

function createMemoryStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
  };
}

test("isValidUserId accepts positive finite integers and non-empty strings, rejecting zero and negative IDs", () => {
  assert.equal(isValidUserId(1), true);
  assert.equal(isValidUserId(42), true);
  assert.equal(isValidUserId("user-123"), true);

  assert.equal(isValidUserId(0), false);
  assert.equal(isValidUserId(-1), false);
  assert.equal(isValidUserId(-42), false);
  assert.equal(isValidUserId(""), false);
  assert.equal(isValidUserId("   "), false);
  assert.equal(isValidUserId(1.5), false);
  assert.equal(isValidUserId(NaN), false);
  assert.equal(isValidUserId(Infinity), false);
  assert.equal(isValidUserId(-Infinity), false);
  assert.equal(isValidUserId(null), false);
  assert.equal(isValidUserId(undefined), false);
  assert.equal(isValidUserId({}), false);
});

test("readStoredUser preserves numeric PostgreSQL IDs and string IDs across refresh", () => {
  const numericStorage = createMemoryStorage();
  persistAuthSession("jwt-token", { id: 7, name: "Prem", email: "p@example.com" }, numericStorage);
  assert.equal(readStoredToken(numericStorage), "jwt-token");
  assert.deepEqual(readStoredUser(numericStorage), {
    id: 7,
    name: "Prem",
    email: "p@example.com",
  });

  const stringStorage = createMemoryStorage();
  persistAuthSession("jwt-token-2", { id: "abc-123", name: "Alice" }, stringStorage);
  assert.deepEqual(readStoredUser(stringStorage), { id: "abc-123", name: "Alice" });

  clearAuthSession(numericStorage);
  assert.equal(readStoredToken(numericStorage), null);
  assert.equal(readStoredUser(numericStorage), null);
});

test("readStoredUser rejects missing ID, invalid ID, and malformed JSON safely", () => {
  const missingId = createMemoryStorage({
    [USER_KEY]: JSON.stringify({ name: "No ID" }),
  });
  assert.equal(readStoredUser(missingId), null);

  const floatId = createMemoryStorage({
    [USER_KEY]: JSON.stringify({ id: 3.14, name: "Float" }),
  });
  assert.equal(readStoredUser(floatId), null);

  const zeroId = createMemoryStorage({
    [USER_KEY]: JSON.stringify({ id: 0, name: "Zero" }),
  });
  assert.equal(readStoredUser(zeroId), null);

  const negativeId = createMemoryStorage({
    [USER_KEY]: JSON.stringify({ id: -7, name: "Negative" }),
  });
  assert.equal(readStoredUser(negativeId), null);

  const emptyId = createMemoryStorage({
    [USER_KEY]: JSON.stringify({ id: "   ", name: "Blank" }),
  });
  assert.equal(readStoredUser(emptyId), null);

  const arrayUser = createMemoryStorage({
    [USER_KEY]: JSON.stringify([{ id: 1 }]),
  });
  assert.equal(readStoredUser(arrayUser), null);

  const malformedJson = createMemoryStorage({
    [USER_KEY]: "{bad-json",
  });
  assert.equal(readStoredUser(malformedJson), null);

  const whitespaceToken = createMemoryStorage({
    [TOKEN_KEY]: "   ",
  });
  assert.equal(readStoredToken(whitespaceToken), null);

  const throwingStorage = {
    getItem() {
      throw new Error("Blocked");
    },
  };
  assert.equal(readStoredToken(throwingStorage), null);
  assert.equal(readStoredUser(throwingStorage), null);
});
