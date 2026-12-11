import Plyr from "plyr";
import "plyr/dist/plyr.css";

const video = document.querySelector<HTMLVideoElement>("#player");
const hint = document.getElementById("hint");
const error = document.getElementById("error");

function setHint(text: string): void {
  if (hint) hint.textContent = text;
}

function setError(text: string): void {
  if (error) error.textContent = text;
}

if (video) {
  video.volume = 1;
  video.muted = false;

  const player = new Plyr(video, {
    controls: [
      "play-large",
      "play",
      "progress",
      "current-time",
      "duration",
      "mute",
      "volume",
      "settings",
      "pip",
      "fullscreen",
    ],
    settings: ["speed"],
    autoplay: true,
    clickToPlay: true,
    hideControls: true,
    resetOnEnd: false,
    keyboard: { focused: true, global: false },
  });

  void player.play()?.catch(() => {
    setHint("浏览器阻止了自动播放，请点击播放按钮。");
  });

  video.addEventListener("loadedmetadata", () => {
    if (video.videoWidth === 0) setHint("此文件仅包含音频。");
  });

  video.addEventListener("error", () => {
    setError(`无法播放此媒体（错误码 ${video.error?.code ?? "?"}）。`);
  });

  // Chromium exposes decoded audio bytes; 0 while playing means the audio
  // track never decoded (unsupported codec or a silent file).
  window.setTimeout(() => {
    const media = video as HTMLVideoElement & { webkitAudioDecodedByteCount?: number };
    if (!video.paused && media.webkitAudioDecodedByteCount === 0) {
      setHint("正在播放，但没有解码到音频数据（可能是不支持的音频编码）。");
    }
  }, 5000);
}
