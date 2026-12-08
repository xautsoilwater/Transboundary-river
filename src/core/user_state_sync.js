/**
 * @file user_state_sync.js
 * @description 用户全操作云端实时持久化同步网关 (WEFEUserStateSync)
 * 确保用户登录后的所有配置、样式、图层开关、底图、DEM配色、地图视野与推演参数均永久保存至服务器，下次任何设备登录 100% 精准还原。
 */

class UserStateSyncService {
  constructor() {
    this._state = {};
    this._pendingPatch = {};
    this._timer = null;
    this._loaded = false;
    this._setupUnloadFlush();
  }

  /**
   * 页面初始化时从服务器加载当前登录用户的完整云端状态
   * @returns {Promise<Object>}
   */
  async loadFromServer() {
    try {
      const resp = await fetch('/api/user_state', { cache: 'no-store' });
      if (!resp.ok) return {};
      const data = await resp.json();
      if (data && data.state && typeof data.state === 'object') {
        this._state = data.state;
        this._loaded = true;
        console.log('[UserStateSync] ✅ 已从云端恢复当前账号工作台全状态');
        return this._state;
      }
    } catch (err) {
      console.warn('[UserStateSync] 拉取云端用户状态失败:', err);
    }
    this._loaded = true;
    return {};
  }

  getState() {
    return this._state || {};
  }

  /**
   * 深合并增量补丁到内存状态，并防抖同步到服务端
   * @param {Object} patch 增量配置对象
   * @param {number} delayMs 防抖毫秒数
   */
  scheduleSave(patch, delayMs = 350) {
    if (!patch || typeof patch !== 'object') return;
    this._deepMerge(this._state, patch);
    this._deepMerge(this._pendingPatch, patch);

    clearTimeout(this._timer);
    this._timer = setTimeout(() => {
      this.flushNow();
    }, delayMs);
  }

  /**
   * 立即把待保存的增量补丁提交至服务器 (支持 keepalive 防关闭丢失)
   */
  async flushNow(useKeepalive = false) {
    clearTimeout(this._timer);
    const payload = this._pendingPatch;
    if (!payload || Object.keys(payload).length === 0) return;
    this._pendingPatch = {};

    try {
      await fetch('/api/user_state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ state: payload }),
        keepalive: useKeepalive
      });
    } catch (err) {
      // 若本次网络瞬断，重新合回待发送队列
      this._deepMerge(this._pendingPatch, payload);
      console.warn('[UserStateSync] 云端状态保存暂缓，将在下次操作重试:', err);
    }
  }

  _setupUnloadFlush() {
    if (typeof window === 'undefined') return;
    window.addEventListener('pagehide', () => this.flushNow(true));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        this.flushNow(true);
      }
    });
  }

  _deepMerge(target, src) {
    for (const k of Object.keys(src)) {
      const v = src[k];
      if (v && typeof v === 'object' && !Array.isArray(v) && target[k] && typeof target[k] === 'object' && !Array.isArray(target[k])) {
        this._deepMerge(target[k], v);
      } else {
        target[k] = v;
      }
    }
    return target;
  }
}

export const userStateSync = new UserStateSyncService();
if (typeof window !== 'undefined') {
  window.WEFEUserStateSync = userStateSync;
}
