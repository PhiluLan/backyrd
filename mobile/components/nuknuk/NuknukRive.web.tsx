import { createElement, useEffect, useRef, useState } from "react";
import { Asset } from "expo-asset";
import { Alignment, Fit, Layout, Rive, RuntimeLoader } from "@rive-app/canvas";
import { NuknukStill } from "./NuknukStill";
import { NUKNUK_ARTBOARD, NUKNUK_CONTROLLER, NUKNUK_REDUCE_MOTION_PROPERTY, type NuknukRiveProps } from "./types";

// Self-host the pinned runtime; no CDN tracking or request data leaves the app.
// eslint-disable-next-line @typescript-eslint/no-require-imports -- Metro asset registration.
RuntimeLoader.setWasmUrl(Asset.fromModule(require("@rive-app/canvas/rive.wasm")).uri);

/** Platform binding only: animation, timing and rig stay in the canonical .riv. */
export function NuknukRive({ height, active, reduceMotion }: NuknukRiveProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const runtime = useRef<Rive | null>(null);
  const current = useRef({ active, reduceMotion });
  current.current = { active, reduceMotion };
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!canvas.current) return;
    let disposed = false;
    const update = () => {
      const rive = runtime.current;
      const property = rive?.viewModelInstance?.boolean(NUKNUK_REDUCE_MOTION_PROPERTY);
      if (!rive || !property) { setFailed(true); return; }
      property.value = current.current.reduceMotion;
      if (current.current.active) rive.play(NUKNUK_CONTROLLER);
      else rive.pause();
    };
    const rive = new Rive({ canvas: canvas.current,
      // eslint-disable-next-line @typescript-eslint/no-require-imports -- Metro asset registration.
      src: Asset.fromModule(require("../../assets/characters/nuknuk/runtime/nuknuk.riv")).uri,
      artboard: NUKNUK_ARTBOARD, stateMachines: NUKNUK_CONTROLLER, autoplay: true,
      autoBind: true, layout: new Layout({ fit: Fit.Contain, alignment: Alignment.Center }),
      onLoad: () => { if (!disposed) { rive.resizeDrawingSurfaceToCanvas(); update(); setReady(true); } },
      onLoadError: () => { if (!disposed) setFailed(true); },
    });
    runtime.current = rive;
    return () => { disposed = true; runtime.current = null; rive.cleanup(); };
  }, []);
  useEffect(() => {
    const rive = runtime.current;
    const property = rive?.viewModelInstance?.boolean(NUKNUK_REDUCE_MOTION_PROPERTY);
    if (!rive || !property) return;
    property.value = reduceMotion;
    if (active) rive.play(NUKNUK_CONTROLLER); else rive.pause();
  }, [active, reduceMotion]);
  useEffect(() => { runtime.current?.resizeDrawingSurfaceToCanvas(); }, [height]);
  if (failed) return <NuknukStill height={height} />;
  return createElement("canvas", { ref: canvas, "aria-hidden": true, "data-testid": "nuknuk-rive-canvas", "data-ready": ready,
    width: height * .8 * 2, height: height * 2,
    style: { width: height * .8, height, pointerEvents: "none", display: "block" } });
}
