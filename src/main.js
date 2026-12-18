import "./style.css";
import { ARSession } from "./ar.js";
import { AppUI } from "./ui.js";
import { MARKER_SRC, REACTIONS } from "./reactions.js";

const container = document.getElementById("ar-container");
let session = null;

const ui = new AppUI({
  reactions: REACTIONS,
  handlers: {
    onStart: () => startAR(),
    onPauseToggle: () => session?.togglePause(),
    onReplay: () => session?.replay(),
    onExit: () => exitAR(),
  },
});

function startAR() {
  ui.hideError();
  ui.showAR();
  ui.setStatus({ type: "starting", text: "Запуск камеры…" });
  ui.setPlaybackState("idle");
  ui.setReaction(null);

  session?.stop();
  session = new ARSession({
    container,
    reactions: REACTIONS,
    markerSrc: MARKER_SRC,
    callbacks: {
      onStatus: (status) => ui.setStatus(status),
      onReactionChange: (reaction) => {
        ui.setReaction(reaction);
        if (!reaction) ui.setPlaybackState("idle");
      },
      onPlaybackChange: (state) => ui.setPlaybackState(state),
      onError: ({ error, reaction }) => showModelError(error, reaction),
    },
  });

  session.start().catch(async (error) => {
    session?.stop();
    session = null;
    ui.showError({
      title: "Не удалось запустить AR",
      message: await describeCameraError(error),
      retryLabel: "Попробовать снова",
      closeLabel: "На главный экран",
      onRetry: () => {
        ui.hideError();
        startAR();
      },
      onClose: () => {
        ui.hideError();
        ui.showStart();
      },
    });
  });
}

function exitAR() {
  session?.stop();
  session = null;
  ui.hideError();
  ui.setPlaybackState("idle");
  ui.setReaction(null);
  ui.setStatus({ type: "scanning", text: "" });
  ui.showStart();
}

function showModelError(error, reaction) {
  const isNoAnimation = error?.code === "NO_ANIMATION";
  const message = isNoAnimation
    ? `Файл «${reaction.model}» загружен, но не содержит анимационных клипов. Экспортируйте сцену из Blender с включённой анимацией.`
    : `Не удалось загрузить модель «${reaction.model}». Проверьте, что файл добавлен в папку public/models и опубликован вместе с сайтом.`;

  ui.showError({
    title: "Ошибка загрузки сцены",
    message,
    retryLabel: "Повторить загрузку",
    closeLabel: "Продолжить сканирование",
    onRetry: () => {
      ui.hideError();
      session?.retry();
    },
    onClose: () => {
      ui.hideError();
      if (!session?.active) {
        ui.setPlaybackState("idle");
        ui.setReaction(null);
        ui.setStatus({ type: "scanning", text: "Наведите камеру на маркер реакции" });
      }
    },
  });
}

async function describeCameraError(error) {
  if (!window.isSecureContext) {
    return "Страница открыта без защищённого соединения. Доступ к камере в мобильных браузерах предоставляется только по HTTPS — откройте опубликованный на GitHub Pages сайт.";
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    return "Этот браузер не поддерживает доступ к камере. Откройте страницу в актуальной версии Chrome, Safari или Firefox.";
  }
  if (error?.code === "TARGETS_UNAVAILABLE") {
    return "Не удалось загрузить файл маркеров targets.mind. Убедитесь, что он находится в папке public и был опубликован вместе с сайтом.";
  }

  let permission = null;
  try {
    permission = (await navigator.permissions.query({ name: "camera" })).state;
  } catch {
    /* Permissions API может быть недоступен */
  }

  if (permission === "denied") {
    return "Доступ к камере запрещён. Разрешите использование камеры для этого сайта в настройках браузера и нажмите «Попробовать снова».";
  }
  if (permission === "prompt") {
    return "Разрешение на использование камеры не выдано. Нажмите «Попробовать снова» и выберите «Разрешить» в запросе браузера.";
  }
  return "Не удалось получить доступ к камере. Убедитесь, что устройство оснащено камерой, она не занята другим приложением, а страница открыта по HTTPS.";
}
