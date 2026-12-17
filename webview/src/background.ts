import type { AppSettings } from "../../shared/protocol";

export type BackgroundSettings = Pick<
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

/** Applies the player backdrop CSS variables and the body class. */
export function applyBackground(settings: BackgroundSettings): void {
  const root = document.documentElement;
  root.style.setProperty(
    "--player-bg-color",
    settings.backgroundType === "color" ? settings.backgroundColor : "transparent",
  );
  root.style.setProperty(
    "--player-bg-image",
    (settings.backgroundType === "image" || settings.backgroundType === "remote") &&
      settings.backgroundImageUrl
      ? `url("${settings.backgroundImageUrl}")`
      : "none",
  );
  root.style.setProperty(
    "--player-bg-opacity",
    String(Math.min(100, Math.max(0, settings.backgroundOpacity)) / 100),
  );
  root.style.setProperty(
    "--player-bg-size",
    settings.backgroundFit === "contain"
      ? "contain"
      : settings.backgroundFit === "stretch"
        ? "100% 100%"
        : "cover",
  );
  root.style.setProperty(
    "--player-bg-position",
    `${settings.backgroundPositionX}% ${settings.backgroundPositionY}%`,
  );
  root.style.setProperty("--player-bg-zoom", String(settings.backgroundZoom));
  document.body.classList.toggle("has-custom-bg", settings.backgroundType !== "none");
}
