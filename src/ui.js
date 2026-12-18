/**
 * Управление DOM-интерфейсом приложения: стартовый экран, HUD AR-режима,
 * строка состояния, карточка реакции, кнопки управления и окно ошибки.
 */
export class AppUI {
  constructor({ reactions, handlers }) {
    this.handlers = handlers;
    this.el = {
      startScreen: document.getElementById("start-screen"),
      arScreen: document.getElementById("ar-screen"),
      reactionList: document.getElementById("reaction-list"),
      btnStart: document.getElementById("btn-start"),
      status: document.getElementById("status"),
      statusText: document.getElementById("status-text"),
      reactionCard: document.getElementById("reaction-card"),
      reactionCardTitle: document.getElementById("reaction-card-title"),
      reactionCardEquation: document.getElementById("reaction-card-equation"),
      playbackControls: document.getElementById("playback-controls"),
      btnPause: document.getElementById("btn-pause"),
      btnPauseLabel: document.getElementById("btn-pause-label"),
      iconPause: document.getElementById("icon-pause"),
      iconPlay: document.getElementById("icon-play"),
      btnReplay: document.getElementById("btn-replay"),
      btnExit: document.getElementById("btn-exit"),
      errorOverlay: document.getElementById("error-overlay"),
      errorTitle: document.getElementById("error-title"),
      errorMessage: document.getElementById("error-message"),
      btnErrorRetry: document.getElementById("btn-error-retry"),
      btnErrorClose: document.getElementById("btn-error-close"),
    };

    this.errorHandlers = { retry: null, close: null };
    this.renderReactionList(reactions);
    this.bindEvents();
  }

  renderReactionList(reactions) {
    const fragment = document.createDocumentFragment();
    reactions.forEach((reaction, index) => {
      const item = document.createElement("li");
      item.className = "reaction-list__item";

      const badge = document.createElement("span");
      badge.className = "reaction-list__index";
      badge.textContent = String(index + 1);

      const body = document.createElement("div");
      body.className = "reaction-list__body";

      const title = document.createElement("p");
      title.className = "reaction-list__title";
      title.textContent = reaction.title;

      const equation = document.createElement("p");
      equation.className = "reaction-list__equation";
      equation.textContent = reaction.equation;

      const description = document.createElement("p");
      description.className = "reaction-list__description";
      description.textContent = reaction.description;

      body.append(title, equation, description);
      item.append(badge, body);
      fragment.append(item);
    });
    this.el.reactionList.replaceChildren(fragment);
  }

  bindEvents() {
    this.el.btnStart.addEventListener("click", () => this.handlers.onStart());
    this.el.btnPause.addEventListener("click", () => this.handlers.onPauseToggle());
    this.el.btnReplay.addEventListener("click", () => this.handlers.onReplay());
    this.el.btnExit.addEventListener("click", () => this.handlers.onExit());
    this.el.btnErrorRetry.addEventListener("click", () => this.errorHandlers.retry?.());
    this.el.btnErrorClose.addEventListener("click", () => this.errorHandlers.close?.());
  }

  showStart() {
    this.el.startScreen.hidden = false;
    this.el.arScreen.hidden = true;
    this.el.btnStart.disabled = false;
  }

  showAR() {
    this.el.startScreen.hidden = true;
    this.el.arScreen.hidden = false;
  }

  setStatus({ type = "scanning", text = "" }) {
    this.el.status.dataset.type = type;
    this.el.statusText.textContent = text;
  }

  setReaction(reaction) {
    if (!reaction) {
      this.el.reactionCard.hidden = true;
      return;
    }
    this.el.reactionCard.hidden = false;
    this.el.reactionCardTitle.textContent = reaction.title;
    this.el.reactionCardEquation.textContent = reaction.equation;
  }

  setPlaybackState(state) {
    const visible = ["loading", "playing", "paused", "finished", "error"].includes(state);
    this.el.playbackControls.hidden = !visible;
    if (!visible) return;

    const canPause = state === "playing" || state === "paused";
    const canReplay = state === "playing" || state === "paused" || state === "finished";
    this.el.btnPause.disabled = !canPause;
    this.el.btnReplay.disabled = !canReplay;

    const isPaused = state === "paused";
    this.el.btnPauseLabel.textContent = isPaused ? "Продолжить" : "Пауза";
    this.el.btnPause.setAttribute("aria-label", isPaused ? "Продолжить воспроизведение" : "Пауза");
    this.el.btnPause.title = isPaused ? "Продолжить" : "Пауза";
    this.el.iconPause.hidden = isPaused;
    this.el.iconPlay.hidden = !isPaused;
  }

  showError({ title, message, retryLabel = "Попробовать снова", closeLabel = "На главный экран", onRetry = null, onClose = null }) {
    this.el.errorTitle.textContent = title;
    this.el.errorMessage.textContent = message;
    this.errorHandlers.retry = onRetry;
    this.errorHandlers.close = onClose;
    this.el.btnErrorRetry.hidden = !onRetry;
    this.el.btnErrorRetry.textContent = retryLabel;
    this.el.btnErrorClose.textContent = closeLabel;
    this.el.errorOverlay.hidden = false;
  }

  hideError() {
    this.el.errorOverlay.hidden = true;
  }
}
