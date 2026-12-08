import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { network } from "hardhat";

const SAMPLE_HASH_1 = "a".repeat(64);
const SAMPLE_HASH_2 = "b".repeat(64);
const UNKNOWN_HASH = "f".repeat(64);

describe("MediaVerify smart contract (local Hardhat EDR)", async () => {
  const { ethers } = await network.create();

  async function deployFixture() {
    const [owner, nonOwner] = await ethers.getSigners();
    const Factory = await ethers.getContractFactory("MediaVerify", owner);
    const contract = await Factory.deploy(owner.address);
    await contract.waitForDeployment();
    return { contract, owner, nonOwner };
  }

  it("deploys with the expected initial owner", async () => {
    const { contract, owner } = await deployFixture();
    const address = await contract.getAddress();
    assert.ok(ethers.isAddress(address));
    assert.equal(await contract.owner(), owner.address);
  });

  it("allows owner to call storeMedia(), verifies stored result, and emits MediaStored", async () => {
    const { contract } = await deployFixture();

    const tx = await contract.storeMedia(SAMPLE_HASH_1, "Real");
    const receipt = await tx.wait();

    assert.equal(receipt.status, 1);
    assert.equal(await contract.verifyMedia(SAMPLE_HASH_1), "Real");

    const parsedEvent = receipt.logs
      .map((log) => {
        try {
          return contract.interface.parseLog(log);
        } catch {
          return null;
        }
      })
      .find((evt) => evt && evt.name === "MediaStored");

    assert.ok(parsedEvent, "MediaStored event should be emitted");
    assert.equal(parsedEvent.args.result, "Real");
    assert.ok(parsedEvent.args.timestamp > 0n);
  });

  it("overwrites mapping on duplicate hash and emits a new MediaStored event", async () => {
    const { contract } = await deployFixture();

    await (await contract.storeMedia(SAMPLE_HASH_2, "Real")).wait();
    assert.equal(await contract.verifyMedia(SAMPLE_HASH_2), "Real");

    const secondReceipt = await (await contract.storeMedia(SAMPLE_HASH_2, "Fake")).wait();
    assert.equal(await contract.verifyMedia(SAMPLE_HASH_2), "Fake");

    const events = secondReceipt.logs
      .map((log) => contract.interface.parseLog(log))
      .filter((e) => e?.name === "MediaStored");
    assert.equal(events.length, 1);
    assert.equal(events[0].args.result, "Fake");
  });

  it("rejects storeMedia() from any non-owner wallet with OwnableUnauthorizedAccount", async () => {
    const { contract, nonOwner } = await deployFixture();
    const asNonOwner = contract.connect(nonOwner);

    await assert.rejects(
      () => asNonOwner.storeMedia(SAMPLE_HASH_1, "Real"),
      (err) =>
        err?.message?.includes("OwnableUnauthorizedAccount") ||
        err?.data?.includes("118cdaa7") ||
        err?.shortMessage?.includes("reverted")
    );
  });

  it("returns empty string for unknown hashes via verifyMedia()", async () => {
    const { contract } = await deployFixture();
    const res = await contract.verifyMedia(UNKNOWN_HASH);
    assert.equal(res, "");
  });
});
