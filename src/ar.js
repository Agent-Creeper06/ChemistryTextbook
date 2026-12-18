import * as THREE from "three";
import { MindARThree } from "mind-ar/dist/mindar-image-three.prod.js";
import { ReactionModelStore } from "./models.js";

const STATUS = {
  scanning: "Наведите камеру на маркер реакции",
  paused: "Воспроизведение приостановлено",
  resumed: "Воспроизведение продолжено",
  finished: "Реакция завершена. Нажмите «Повтор», чтобы воспроизвести снова.",
};

/**
 * AR-сессия: запускает камеру и отслеживание маркеров MindAR,
 * связывает распознанный маркер с моделью реакции и управляет
 * воспроизведением анимации.
 */
export class ARSession {
  constructor({ container, reactions, markerSrc, callbacks = {} }) {
    this.container = container;
    this.reactions = reactions;
    this.markerSrc = markerSrc;
    this.callbacks = callbacks;

    this.mindar = null;
    this.anchors = new Map();
    this.active = null;
    this.playbackState = "idle";
    this.stopping = false;
    this.clock = new THREE.Clock();

    this.store = new ReactionModelStore({
      onClipFinished: (entry) => {
        if (this.active?.id !== entry.reaction.id) return;
        this.setPlaybackState("finished");
        this.emit("onStatus", { type: "finished", text: STATUS.finished });
      },
    });

    this.tick = this.tick.bind(this);
  }

  async start() {
    await this.checkTargetsFile();
    if (this.stopping) return;

    const mindar = new MindARThree({
      container: this.container,
      imageTargetSrc: this.markerSrc,
      uiLoading: "no",
      uiScanning: "no",
      uiError: "no",
      maxTrack: 1,
      missTolerance: 6,
      warmupTolerance: 3,
    });
    this.mindar = mindar;

    const { scene, renderer } = mindar;
    scene.add(new THREE.HemisphereLight(0xffffff, 0x334155, 2.2));
    const keyLight = new THREE.DirectionalLight(0xffffff, 2.4);
    keyLight.position.set(1, 2, 2);
    scene.add(keyLight);
    const fillLight = new THREE.DirectionalLight(0xbfdbfe, 0.9);
    fillLight.position.set(-1.5, -0.5, 1);
    scene.add(fillLight);

    for (const reaction of this.reactions) {
      const anchor = mindar.addAnchor(reaction.targetIndex);
      anchor.onTargetFound = () => this.handleTargetFound(reaction);
      anchor.onTargetLost = () => this.handleTargetLost(reaction);
      this.anchors.set(reaction.id, anchor);
    }

    renderer.setAnimationLoop(this.tick);

    try {
      await mindar.start();
    } catch (error) {
      this.disposePartial();
      throw error;
    }
    if (this.stopping) return;
    this.emit("onStatus", { type: "scanning", text: STATUS.scanning });
  }

  async checkTargetsFile() {
    let response;
    try {
      response = await fetch(this.markerSrc, { cache: "no-store" });
    } catch (cause) {
      const error = new Error("Файл маркеров недоступен");
      error.code = "TARGETS_UNAVAILABLE";
      error.cause = cause;
      throw error;
    }
    const contentType = response.headers.get("content-type") ?? "";
    if (!response.ok || contentType.includes("text/html")) {
      const error = new Error("Файл маркеров не найден");
      error.code = "TARGETS_UNAVAILABLE";
      throw error;
    }
  }

  async handleTargetFound(reaction) {
    if (this.stopping) return;
    this.active = reaction;
    this.emit("onReactionChange", reaction);

    const cached = this.store.get(reaction.id);
    if (cached?.ready) {
      this.startPlayback(cached);
      return;
    }

    this.setPlaybackState("loading");
    this.emit("onStatus", {
      type: "loading",
      text: `Загрузка сцены «${reaction.title}»…`,
    });

    try {
      const entry = await this.store.load(reaction);
      if (this.stopping) return;
      const anchor = this.anchors.get(reaction.id);
      this.store.attach(entry, anchor.group);
      if (this.active?.id !== reaction.id) return;
      this.startPlayback(entry);
    } catch (error) {
      if (this.active?.id !== reaction.id) return;
      this.setPlaybackState("error");
      this.emit("onStatus", {
        type: "error",
        text: "Не удалось загрузить анимацию реакции",
      });
      this.emit("onError", { error, reaction });
    }
  }

  handleTargetLost(reaction) {
    if (this.active?.id !== reaction.id) return;
    this.active = null;
    const entry = this.store.get(reaction.id);
    if (entry?.ready) this.store.pause(entry);
    this.setPlaybackState("idle");
    this.emit("onReactionChange", null);
    this.emit("onStatus", { type: "scanning", text: STATUS.scanning });
  }

  startPlayback(entry) {
    this.store.play(entry);
    this.setPlaybackState("playing");
    this.emit("onStatus", {
      type: "found",
      text: `${entry.reaction.title} — реакция запущена`,
    });
  }

  togglePause() {
    if (!this.active) return;
    const entry = this.store.get(this.active.id);
    if (!entry?.ready) return;

    if (this.playbackState === "playing") {
      this.store.pause(entry);
      this.setPlaybackState("paused");
      this.emit("onStatus", { type: "paused", text: STATUS.paused });
    } else if (this.playbackState === "paused") {
      this.store.resume(entry);
      this.setPlaybackState("playing");
      this.emit("onStatus", { type: "found", text: STATUS.resumed });
    }
  }

  replay() {
    if (!this.active) return;
    const entry = this.store.get(this.active.id);
    if (!entry?.ready) return;
    this.startPlayback(entry);
  }

  retry() {
    if (!this.active) return;
    this.handleTargetFound(this.active);
  }

  setPlaybackState(state) {
    this.playbackState = state;
    this.emit("onPlaybackChange", state);
  }

  emit(name, payload) {
    this.callbacks[name]?.(payload);
  }

  tick() {
    const delta = Math.min(this.clock.getDelta(), 0.1);
    this.store.update(delta);
    if (this.mindar) {
      this.mindar.renderer.render(this.mindar.scene, this.mindar.camera);
    }
  }

  disposePartial() {
    if (this.mindar) {
      try {
        this.mindar.renderer.setAnimationLoop(null);
      } catch {
        /* рендерер ещё не инициализирован */
      }
      try {
        this.mindar.stop();
      } catch {
        /* видеопоток ещё не запущен */
      }
    }
    this.container.replaceChildren();
    this.mindar = null;
  }

  stop() {
    this.stopping = true;
    this.disposePartial();
    this.store.dispose();
    this.anchors.clear();
    this.active = null;
    this.playbackState = "idle";
  }
}
