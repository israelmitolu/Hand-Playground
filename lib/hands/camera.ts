export type CameraErrorKind =
  | "denied" // user or policy blocked access
  | "not-found" // no video input device
  | "in-use" // device exists but another app holds it
  | "insecure" // page not served over HTTPS / localhost
  | "unsupported" // no mediaDevices API at all
  | "tracker" // camera fine, but the hand-tracking model or WASM failed to load
  | "unknown";

export class CameraError extends Error {
  readonly kind: CameraErrorKind;
  constructor(kind: CameraErrorKind, cause?: unknown) {
    super(`camera: ${kind}`, { cause });
    this.kind = kind;
    this.name = "CameraError";
  }
}

export function classifyCameraError(err: unknown): CameraErrorKind {
  if (err instanceof CameraError) return err.kind;
  const name = err instanceof DOMException || err instanceof Error ? err.name : "";
  switch (name) {
    case "NotAllowedError":
    case "SecurityError":
    case "PermissionDeniedError":
      return "denied";
    case "NotFoundError":
    case "DevicesNotFoundError":
    case "OverconstrainedError":
      return "not-found";
    case "NotReadableError":
    case "TrackStartError":
    case "AbortError":
      return "in-use";
    default:
      return "unknown";
  }
}

/** Which way a camera looks. Webcams that don't say count as "front": they are used like a mirror. */
export type Facing = "front" | "back";
/** A camera to open, by direction (phones) or by device (webcams, which have none). */
export type CameraPick = { facing: Facing } | { deviceId: string };

export function cameraConstraints(pick: CameraPick): MediaTrackConstraints {
  return {
    // "ideal", so a laptop asked for a back camera opens the one it has.
    ...("deviceId" in pick ? { deviceId: { exact: pick.deviceId } } : { facingMode: { ideal: pick.facing === "back" ? "environment" : "user" } }),
    width: { ideal: 1280 },
    height: { ideal: 720 },
    frameRate: { ideal: 60 },
  };
}

/** Opens a camera. Video only, never audio. Throws CameraError. */
export async function openCamera(pick: CameraPick = { facing: "front" }): Promise<MediaStream> {
  if (typeof window !== "undefined" && !window.isSecureContext) throw new CameraError("insecure");
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    throw new CameraError("unsupported");
  }
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: false, video: cameraConstraints(pick) });
  } catch (err) {
    throw new CameraError(classifyCameraError(err), err);
  }
}

type TrackInfo = Pick<MediaTrackSettings, "facingMode" | "deviceId">;

export const facingOf = (t: TrackInfo): Facing => (t.facingMode === "environment" ? "back" : "front");

/**
 * The camera to switch to from `current`, or null if there is no other. Phones
 * go by direction, because they list every lens on the back as a camera of its own.
 */
export function otherCamera(current: TrackInfo, cameras: ReadonlyArray<{ deviceId: string }>): CameraPick | null {
  if (cameras.length < 2) return null;
  if (current.facingMode) return { facing: facingOf(current) === "back" ? "front" : "back" };
  const i = cameras.findIndex((c) => c.deviceId === current.deviceId);
  return { deviceId: cameras[(i + 1) % cameras.length]!.deviceId };
}

/** Every camera. Browsers only list them all once one has been allowed. */
export async function listCameras(): Promise<MediaDeviceInfo[]> {
  const all = (await navigator.mediaDevices.enumerateDevices?.().catch(() => [])) ?? [];
  return all.filter((d) => d.kind === "videoinput");
}

export function stopStream(stream: MediaStream | null): void {
  stream?.getTracks().forEach((t) => t.stop());
}
