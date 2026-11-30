import { Image } from "expo-image";

/** Honest visual fallback only; never substitutes a successful search result. */
export function NuknukStill({ height }: { height: number }) {
  return <Image source={require("../../assets/characters/nuknuk/rive-source/nuknuk-thinking-v1.webp")}
    accessible={false} contentFit="contain" transition={0}
    style={{ position: "absolute", left: height * .0107, top: height * .088,
      width: height * .599, height: height * .824 }} />;
}
