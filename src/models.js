import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const loader = new GLTFLoader();

/**
 * Загружает GLB-модели реакций, кеширует их и управляет воспроизведением
 * встроенных анимационных клипов через AnimationMixer.
 */
export class ReactionModelStore {
  constructor({ onClipFinished } = {}) {
    this.onClipFinished = onClipFinished ?? (() => {});
    this.cache = new Map();
  }

  get(reactionId) {
    return this.cache.get(reactionId) ?? null;
  }

  /**
   * Возвращает промис записи модели. Повторный вызов для той же реакции
   * не запускает повторную загрузку файла.
   */
  load(reaction) {
    const cached = this.cache.get(reaction.id);
    if (cached) return cached.promise;

    const entry = {
      reaction,
      root: null,
      mixer: null,
      action: null,
      clip: null,
      ready: false,
      promise: null,
    };

    entry.promise = loader
      .loadAsync(reaction.model)
      .then((gltf) => {
        entry.root = gltf.scene;
        this.applyPlacement(entry.root, reaction.placement);

        const clip = this.pickClip(gltf.animations, reaction.clip);
        if (!clip) {
          const error = new Error("GLB-файл не содержит анимационных клипов");
          error.code = "NO_ANIMATION";
          throw error;
        }

        entry.clip = clip;
        entry.mixer = new THREE.AnimationMixer(entry.root);
        entry.action = entry.mixer.clipAction(clip);
        entry.action.setLoop(THREE.LoopOnce, 1);
        entry.action.clampWhenFinished = true;
        entry.mixer.addEventListener("finished", () => this.onClipFinished(entry));
        entry.ready = true;
        return entry;
      })
      .catch((error) => {
        // Ошибку не кешируем: при повторном распознавании маркера
        // загрузку можно повторить.
        this.cache.delete(reaction.id);
        throw error;
      });

    this.cache.set(reaction.id, entry);
    return entry.promise;
  }

  applyPlacement(root, placement = {}) {
    const [x, y, z] = placement.position ?? [0, 0, 0];
    const [rx, ry, rz] = placement.rotation ?? [0, 0, 0];
    root.position.set(x, y, z);
    root.rotation.set(rx, ry, rz);
    root.scale.setScalar(placement.scale ?? 1);
  }

  pickClip(animations, clipName) {
    if (!animations || animations.length === 0) return null;
    if (clipName) {
      const named = animations.find((clip) => clip.name === clipName);
      if (named) return named;
    }
    return animations[0];
  }

  attach(entry, parent) {
    if (entry.root && entry.root.parent !== parent) {
      parent.add(entry.root);
    }
  }

  play(entry) {
    if (!entry?.ready) return;
    entry.action.reset();
    entry.action.paused = false;
    entry.action.play();
  }

  pause(entry) {
    if (!entry?.ready) return;
    entry.action.paused = true;
  }

  resume(entry) {
    if (!entry?.ready) return;
    entry.action.paused = false;
  }

  update(delta) {
    for (const entry of this.cache.values()) {
      if (entry.ready && entry.action.isRunning()) {
        entry.mixer.update(delta);
      }
    }
  }

  dispose() {
    for (const entry of this.cache.values()) {
      if (entry.mixer) entry.mixer.stopAllAction();
      if (entry.root) entry.root.removeFromParent();
    }
    this.cache.clear();
  }
}
