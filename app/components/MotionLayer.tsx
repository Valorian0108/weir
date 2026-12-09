"use client";

import { useEffect } from "react";
import Lenis from "lenis";
import "lenis/dist/lenis.css";

export function MotionLayer() {
  useEffect(() => {
    const root = document.documentElement;
    const params = new URLSearchParams(window.location.search);
    const off =
      params.get("motion") !== "on" &&
      (params.get("motion") === "light" ||
        params.get("motion") === "off" ||
        window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    const force = params.get("motion") === "on";

    if (off) {
      root.classList.add("motion-off");
      return () => root.classList.remove("motion-off");
    }

    if (force) {
      root.classList.add("motion-on");
    }

    const lenis = new Lenis({
      lerp: 0.09,
      smoothWheel: true,
      anchors: true,
      autoRaf: true,
      respectReducedMotion: !force,
    });

    const finePointer = window.matchMedia("(pointer: fine)").matches;
    let targetX = 0;
    let targetY = 0;
    let x = 0;
    let y = 0;
    let targetShift = 0;
    let shift = 0;
    let raf = 0;

    const onPointer = (event: PointerEvent) => {
      targetX = (event.clientX / window.innerWidth - 0.5) * 44;
      targetY = (event.clientY / window.innerHeight - 0.5) * 30;
    };

    const onLenisScroll = () => {
      targetShift = Math.max(-42, Math.min(42, -lenis.scroll * 0.03));
    };

    const tick = () => {
      x += (targetX - x) * 0.06;
      y += (targetY - y) * 0.06;
      shift += (targetShift - shift) * 0.08;
      root.style.setProperty("--field-x", `${x.toFixed(2)}px`);
      root.style.setProperty("--field-y", `${y.toFixed(2)}px`);
      root.style.setProperty("--scroll-shift", `${shift.toFixed(2)}px`);
      raf = requestAnimationFrame(tick);
    };

    if (finePointer) {
      window.addEventListener("pointermove", onPointer, { passive: true });
    }
    lenis.on("scroll", onLenisScroll);
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onPointer);
      lenis.destroy();
      root.classList.remove("lenis", "lenis-smooth", "lenis-scrolling", "lenis-stopped");
      root.classList.remove("motion-on");
      root.style.removeProperty("--field-x");
      root.style.removeProperty("--field-y");
      root.style.removeProperty("--scroll-shift");
    };
  }, []);

  return <div className="field-glow" aria-hidden="true" />;
}