export type NuknukRiveProps = {
  height: number;
  active: boolean;
  reduceMotion: boolean;
};

export const NUKNUK_ARTBOARD = "Nuknuk";
export const NUKNUK_CONTROLLER = "Nuknuk Controller";
// Motion = 1 is authored as the default Thinking state. The native runtime uses
// a bound accessibility property, because its new SDK cannot set legacy inputs.
export const NUKNUK_REDUCE_MOTION_PROPERTY = "reduceMotion";
