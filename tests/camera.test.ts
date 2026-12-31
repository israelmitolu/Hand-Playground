import { afterEach, describe, expect, it, vi } from "vitest";
import { cameraConstraints, otherCamera } from "@/lib/hands/camera";
import { worthPreloading } from "@/lib/hands/trackerFiles";

const cams = [{ deviceId: "a" }, { deviceId: "b" }, { deviceId: "c" }];

describe("otherCamera", () => {
  it("has nothing to offer with one camera", () => {
    expect(otherCamera({ deviceId: "a", facingMode: "user" }, cams.slice(0, 1))).toBeNull();
  });
  it("goes by direction on phones, whatever lenses they list", () => {
    expect(otherCamera({ deviceId: "a", facingMode: "user" }, cams)).toEqual({ facing: "back" });
    expect(otherCamera({ deviceId: "b", facingMode: "environment" }, cams)).toEqual({ facing: "front" });
  });
  it("goes round the webcams that have no direction", () => {
    expect(otherCamera({ deviceId: "a" }, cams)).toEqual({ deviceId: "b" });
    expect(otherCamera({ deviceId: "c" }, cams)).toEqual({ deviceId: "a" });
  });
  it("asks for a direction without insisting, so a laptop still opens something", () => {
    expect(cameraConstraints({ facing: "back" }).facingMode).toEqual({ ideal: "environment" });
  });
});

describe("worthPreloading", () => {
  const nav = (connection?: object, kinds = ["videoinput"]) =>
    ({ connection, mediaDevices: { enumerateDevices: async () => kinds.map((kind) => ({ kind })) } }) as unknown as Navigator;

  it("downloads ahead for visitors with a camera", async () => {
    expect(await worthPreloading(nav())).toBe(true);
    expect(await worthPreloading(nav({ effectiveType: "4g" }))).toBe(true);
  });
  it("leaves it for the click with no camera, a data saver or a very slow connection", async () => {
    expect(await worthPreloading(nav(undefined, ["audioinput"]))).toBe(false);
    expect(await worthPreloading(nav({ saveData: true }))).toBe(false);
    expect(await worthPreloading(nav({ effectiveType: "slow-2g" }))).toBe(false);
  });
});

describe("loadTrackerFiles", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("downloads once however many ask, and again after a failure", async () => {
    vi.resetModules();
    const { loadTrackerFiles } = await import("@/lib/hands/trackerFiles");
    const fetchMock = vi.fn(async () => new Response("gone", { status: 500 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(loadTrackerFiles()).rejects.toThrow("500");
    fetchMock.mockImplementation(async () => new Response("1234"));
    const seen: number[] = [];
    const [a, b] = await Promise.all([loadTrackerFiles(), loadTrackerFiles((n) => seen.push(n))]);
    expect(a).toBe(b);
    expect(fetchMock).toHaveBeenCalledTimes(4); // two files, twice
    expect(seen.at(-1)).toBe(8);
    // Someone who joins late hears where it stands straight away.
    const late: number[] = [];
    await loadTrackerFiles((n) => late.push(n));
    expect(late).toEqual([8]);
  });
});
