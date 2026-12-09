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

/** Opens the front camera. Video only, never audio. Throws CameraError. */
export async function openCamera(): Promise<MediaStream> {
  if (typeof window !== "undefined" && !window.isSecureContext) throw new CameraError("insecure");
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    throw new CameraError("unsupported");
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: "user",
        width: { ideal: 1280 },
        height: { ideal: 720 },
        frameRate: { ideal: 60 },
      },
    });
  } catch (err) {
    throw new CameraError(classifyCameraError(err), err);
  }
}

export function stopStream(stream: MediaStream | null): void {
  stream?.getTracks().forEach((t) => t.stop());
}
