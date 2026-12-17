import { useEffect, useState, type CSSProperties } from "react";
import type { AppSettings } from "../../../shared/protocol";

type BackgroundSettings = Pick<
  AppSettings,
  | "backgroundType"
  | "backgroundColor"
  | "backgroundImageUrl"
  | "backgroundOpacity"
  | "backgroundFit"
  | "backgroundPositionX"
  | "backgroundPositionY"
  | "backgroundZoom"
>;

const FADE_MS = 320;

function imageStyle(settings: BackgroundSettings, active: boolean): CSSProperties {
  return {
    objectFit:
      settings.backgroundFit === "stretch"
        ? "fill"
        : settings.backgroundFit === "contain"
          ? "contain"
          : "cover",
    objectPosition: `${settings.backgroundPositionX}% ${settings.backgroundPositionY}%`,
    transform: `scale(${settings.backgroundZoom})`,
    opacity: active ? 1 : 0,
  };
}

/**
 * Renders the player backdrop as real elements: a solid colour or two
 * cross-fading image layers. Used both full-screen and as a settings preview.
 */
export function BackgroundLayer({
  settings,
  className,
}: {
  settings: BackgroundSettings;
  className?: string;
}) {
  const imageUrl = settings.backgroundType === "image" ? settings.backgroundImageUrl || "" : "";
  const [current, setCurrent] = useState(imageUrl);
  const [previous, setPrevious] = useState("");

  useEffect(() => {
    if (!imageUrl || imageUrl === current) return;
    let cancelled = false;
    const image = new Image();
    image.src = imageUrl;
    const swap = () => {
      if (cancelled) return;
      setPrevious(current);
      setCurrent(imageUrl);
    };
    if (typeof image.decode === "function") image.decode().then(swap, swap);
    else swap();
    return () => {
      cancelled = true;
    };
  }, [imageUrl, current]);

  useEffect(() => {
    if (!previous) return;
    const timer = window.setTimeout(() => setPrevious(""), FADE_MS + 60);
    return () => window.clearTimeout(timer);
  }, [previous]);

  if (settings.backgroundType === "none") return null;
  const opacity = Math.min(100, Math.max(0, settings.backgroundOpacity)) / 100;

  return (
    <div
      className={`background-layer${className ? ` ${className}` : ""}`}
      style={{ opacity }}
      aria-hidden="true"
    >
      {settings.backgroundType === "color" && (
        <div className="background-fill" style={{ background: settings.backgroundColor }} />
      )}
      {settings.backgroundType === "image" && (
        <>
          {previous && (
            <img
              className="background-image"
              src={previous}
              style={imageStyle(settings, false)}
              alt=""
            />
          )}
          {current && (
            <img
              className="background-image"
              src={current}
              style={imageStyle(settings, true)}
              alt=""
            />
          )}
        </>
      )}
    </div>
  );
}
