/**
 * @file storage_service.js
 * @description 统一的数据持久化网关 (StorageService)，支持单要素增量 Patch (/api/patch_feature)、Gzip 压缩全量落盘与本地 IndexedDB 版本同步。
 */

export class StorageService {
  /**
   * 对大型 JSON 请求体启用浏览器原生 Gzip 流式压缩上传 (25MB -> ~5MB，提速 5 倍)
   */
  static async postJsonFast(url, payloadOrStr, useKeepalive = false) {
    const jsonStr = typeof payloadOrStr === 'string' ? payloadOrStr : JSON.stringify(payloadOrStr);
    const headers = { 'Content-Type': 'application/json' };
    let body = jsonStr;

    if (!useKeepalive && jsonStr.length > 65536 && typeof CompressionStream !== 'undefined') {
      try {
        const stream = new Blob([jsonStr]).stream().pipeThrough(new CompressionStream('gzip'));
        body = await new Response(stream).arrayBuffer();
        headers['Content-Encoding'] = 'gzip';
      } catch (e) {
        body = jsonStr;
      }
    }

    const resp = await fetch(url, {
      method: 'POST',
      headers,
      body,
      keepalive: useKeepalive
    });
    if (!resp.ok) return null;
    const res = await resp.json();
    if (res && res.bundle_version) {
      await StorageService.syncLocalBundleCacheVersion(res.bundle_version);
    }
    return res;
  }

  /**
   * 当后端文件写入生成新 version 时，同步刷新客户端 IndexedDB 缓存对象，防止下次刷新重复下载
   */
  static async syncLocalBundleCacheVersion(newVersion) {
    try {
      if (typeof window !== 'undefined' && window.WefeLocalDB && window.BASIN_GEODATA_BUNDLE && newVersion) {
        await window.WefeLocalDB.set('wefe_geodata_bundle_v2', {
          version: newVersion,
          bundle: window.BASIN_GEODATA_BUNDLE
        });
      }
    } catch (e) {}
  }

  /**
   * 增量更新单个要素属性或几何至后端磁盘 (毫秒级响应，无需传输 26MB 全量 JSON)
   */
  static async patchFeatureOnServer(layer, featureId, propertiesPatch = null, geometryPatch = null) {
    if (!featureId) return false;
    try {
      const res = await StorageService.postJsonFast('/api/patch_feature', {
        layer,
        id: featureId,
        properties: propertiesPatch,
        geometry: geometryPatch
      });
      return !!(res && (res.status === 'success' || res.status === 'ok'));
    } catch (err) {
      console.warn('[StorageService] patchFeatureOnServer failed:', err);
      return false;
    }
  }

  /**
   * 全量保存水系 GeoJSON 至后端 (自动 Gzip 压缩上传)
   */
  static async saveRiversToServer(riversGeoJSON) {
    try {
      const res = await StorageService.postJsonFast('/api/save_rivers', riversGeoJSON);
      return !!(res && (res.status === 'success' || res.status === 'ok'));
    } catch (err) {
      console.warn('[StorageService] saveRiversToServer failed:', err);
      return false;
    }
  }

  /**
   * 全量保存湖泊 GeoJSON 至后端 (自动 Gzip 压缩上传)
   */
  static async saveLakesToServer(lakesGeoJSON) {
    try {
      const res = await StorageService.postJsonFast('/api/save_lakes', lakesGeoJSON);
      return !!(res && (res.status === 'success' || res.status === 'ok'));
    } catch (err) {
      console.warn('[StorageService] saveLakesToServer failed:', err);
      return false;
    }
  }
}

if (typeof window !== 'undefined') {
  window.WEFEStorageService = StorageService;
}
