import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createRateLimiter } from "../middleware/rateLimit.js";
import securityHeaders from "../middleware/securityHeaders.js";

function makeReqRes(ip = "203.0.113.10", secure = false) {
  const headers = {};
  let statusCode = 200;
  let body = null;
  let nextCalled = false;

  const req = { ip, secure, headers: {} };
  const res = {
    setHeader(k, v) { headers[k] = v; },
    status(code) { statusCode = code; return this; },
    json(data) { body = data; return this; },
  };
  const next = () => { nextCalled = true; };

  return { req, res, next, getState: () => ({ statusCode, body, headers, nextCalled }) };
}

describe("rateLimit & securityHeaders middlewares", () => {
  it("enforces route window limit, emits RateLimit/Retry-After headers, and isolates keys", () => {
    const limiter = createRateLimiter({
      windowMs: 60_000,
      max: 2,
      message: "Custom rate limit hit",
    });

    const r1 = makeReqRes("198.51.100.1");
    limiter(r1.req, r1.res, r1.next);
    assert.equal(r1.getState().nextCalled, true);
    assert.equal(r1.getState().headers["RateLimit-Limit"], "2");
    assert.equal(r1.getState().headers["RateLimit-Remaining"], "1");

    const r2 = makeReqRes("198.51.100.1");
    limiter(r2.req, r2.res, r2.next);
    assert.equal(r2.getState().nextCalled, true);
    assert.equal(r2.getState().headers["RateLimit-Remaining"], "0");

    const r3 = makeReqRes("198.51.100.1");
    limiter(r3.req, r3.res, r3.next);
    assert.equal(r3.getState().nextCalled, false);
    assert.equal(r3.getState().statusCode, 429);
    assert.equal(r3.getState().body.error, "Custom rate limit hit");
    assert.ok(Number(r3.getState().headers["Retry-After"]) >= 1);

    // Separate IP still allowed
    const rOther = makeReqRes("198.51.100.2");
    limiter(rOther.req, rOther.res, rOther.next);
    assert.equal(rOther.getState().nextCalled, true);
  });

  it("sets compatible security headers and enables HSTS only on HTTPS", () => {
    const httpCall = makeReqRes("198.51.100.1", false);
    securityHeaders(httpCall.req, httpCall.res, httpCall.next);
    const httpHeaders = httpCall.getState().headers;
    assert.equal(httpCall.getState().nextCalled, true);
    assert.equal(httpHeaders["X-Content-Type-Options"], "nosniff");
    assert.equal(httpHeaders["X-Frame-Options"], "DENY");
    assert.equal(httpHeaders["Cross-Origin-Resource-Policy"], "cross-origin");
    assert.equal(httpHeaders["Strict-Transport-Security"], undefined);

    const httpsCall = makeReqRes("198.51.100.1", true);
    securityHeaders(httpsCall.req, httpsCall.res, httpsCall.next);
    assert.ok(httpsCall.getState().headers["Strict-Transport-Security"].includes("max-age="));
  });
});
