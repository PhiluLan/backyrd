import { useEffect, useState } from "react";
import { Fit, RiveView, useRiveBoolean, useRiveFile, useViewModelInstance } from "@rive-app/react-native";
import { NuknukStill } from "./NuknukStill";
import { NUKNUK_ARTBOARD, NUKNUK_CONTROLLER, NUKNUK_REDUCE_MOTION_PROPERTY, type NuknukRiveProps } from "./types";

/** Native playback of the same .riv used on the web. Hooks own/dispose resources. */
export function NuknukRive({ height, active, reduceMotion }: NuknukRiveProps) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- Metro asset registration.
  const { riveFile, error } = useRiveFile(require("../../assets/characters/nuknuk/runtime/nuknuk.riv"));
  const { instance, error: bindingError } = useViewModelInstance(riveFile);
  const { setValue, error: propertyError } = useRiveBoolean(NUKNUK_REDUCE_MOTION_PROPERTY, instance);
  const [failed, setFailed] = useState(false);
  useEffect(() => { setValue(reduceMotion); }, [reduceMotion, setValue]);
  if (error || bindingError || propertyError || failed || !riveFile || !instance) return <NuknukStill height={height} />;
  return <RiveView file={riveFile} artboardName={NUKNUK_ARTBOARD}
    stateMachineName={NUKNUK_CONTROLLER} dataBind={instance} autoPlay paused={!active}
    fit={Fit.Contain} frameRate={{ minimum: 30, maximum: 60, preferred: 60 }}
    style={{ width: height * .8, height }} onError={() => setFailed(true)} />;
}
