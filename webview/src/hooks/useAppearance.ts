import { useEffect } from "react";
import { setLanguage } from "../../../shared/i18n";
import type { AppSettings } from "../../../shared/protocol";
import { applyBackground } from "../background";
import { installDomI18n } from "../i18nDom";

/**
 * Applies the visual and language settings: theme, player backdrop,
 * subtitle appearance and the runtime UI translation.
 */
export function useAppearance(settings: AppSettings): void {
  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme;
  }, [settings.theme]);

  useEffect(() => {
    applyBackground(settings);
  }, [
    settings.backgroundType,
    settings.backgroundColor,
    settings.backgroundImageUrl,
    settings.backgroundOpacity,
    settings.backgroundFit,
    settings.backgroundPositionX,
    settings.backgroundPositionY,
    settings.backgroundZoom,
  ]);

  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--subtitle-color", settings.subtitleColor);
    if (settings.subtitleHighlightColor) {
      root.style.setProperty("--subtitle-highlight-color", settings.subtitleHighlightColor);
    } else {
      root.style.removeProperty("--subtitle-highlight-color");
    }
    root.style.setProperty("--subtitle-font-size", `${settings.subtitleFontSize}px`);
    root.style.setProperty(
      "--subtitle-text-opacity",
      String(Math.min(100, Math.max(0, settings.subtitleTextOpacity)) / 100),
    );
    root.style.setProperty(
      "--subtitle-bg-opacity",
      String(
        Math.min(
          100,
          Math.max(
            0,
            settings.subtitleBackgroundSync
              ? settings.backgroundOpacity
              : settings.subtitleBackgroundOpacity,
          ),
        ) / 100,
      ),
    );
  }, [
    settings.subtitleColor,
    settings.subtitleHighlightColor,
    settings.subtitleFontSize,
    settings.subtitleTextOpacity,
    settings.subtitleBackgroundOpacity,
    settings.subtitleBackgroundSync,
    settings.backgroundOpacity,
  ]);

  useEffect(() => {
    setLanguage(settings.language);
    return installDomI18n(document.body, settings.language);
  }, [settings.language]);
}
