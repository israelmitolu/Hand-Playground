"use client";

import { useEffect, type RefObject } from "react";
import { fitTransform } from "@/lib/hands/mapping";

/**
 * Positions and sizes the <video> with the same fitTransform the overlay and
 * particles use, so pixels and landmarks agree. Independent of the skeleton
 * overlay: hiding the skeleton must not leave the video unsized.
 */
export function useVideoFit(videoRef: RefObject<HTMLVideoElement | null>, boxRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const video = videoRef.current;
    const box = boxRef.current;
    if (!video || !box) return;
    const apply = () => {
      const t = fitTransform(video.videoWidth, video.videoHeight, box.clientWidth, box.clientHeight);
      if (!video.videoWidth) return;
      Object.assign(video.style, {
        left: `${t.offsetX}px`,
        top: `${t.offsetY}px`,
        width: `${video.videoWidth * t.scale}px`,
        height: `${video.videoHeight * t.scale}px`,
      });
    };
    const ro = new ResizeObserver(apply);
    ro.observe(box);
    // "resize" fires when the stream's dimensions become known or change (e.g. phone rotation).
    video.addEventListener("resize", apply);
    video.addEventListener("loadedmetadata", apply);
    return () => {
      ro.disconnect();
      video.removeEventListener("resize", apply);
      video.removeEventListener("loadedmetadata", apply);
    };
  }, [videoRef, boxRef]);
}
