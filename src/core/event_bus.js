/**
 * @file event_bus.js
 * @description 轻量级发布-订阅事件总线 (EventBus)，用于解耦数字地图微内核与前端 UI 业务面板。
 */

export class EventBus {
  constructor() {
    /** @type {Map<string, Set<Function>>} */
    this.listeners = new Map();
  }

  /**
   * 订阅事件
   * @param {string} eventName 事件名称
   * @param {Function} handler 回调函数
   * @returns {Function} 取消订阅函数
   */
  on(eventName, handler) {
    if (!this.listeners.has(eventName)) {
      this.listeners.set(eventName, new Set());
    }
    this.listeners.get(eventName).add(handler);
    return () => this.off(eventName, handler);
  }

  /**
   * 一次性订阅事件
   * @param {string} eventName 事件名称
   * @param {Function} handler 回调函数
   */
  once(eventName, handler) {
    const wrapper = (payload) => {
      this.off(eventName, wrapper);
      handler(payload);
    };
    this.on(eventName, wrapper);
  }

  /**
   * 取消订阅事件
   * @param {string} eventName 事件名称
   * @param {Function} handler 回调函数
   */
  off(eventName, handler) {
    const set = this.listeners.get(eventName);
    if (set) {
      set.delete(handler);
      if (set.size === 0) {
        this.listeners.delete(eventName);
      }
    }
  }

  /**
   * 派发事件
   * @param {string} eventName 事件名称
   * @param {*} payload 事件载荷
   */
  emit(eventName, payload) {
    const set = this.listeners.get(eventName);
    if (!set) return;
    set.forEach((handler) => {
      try {
        handler(payload);
      } catch (err) {
        console.error(`[EventBus] Error in listener for "${eventName}":`, err);
      }
    });
  }
}

export const globalEventBus = new EventBus();
if (typeof window !== 'undefined') {
  window.wefeEventBus = globalEventBus;
}
