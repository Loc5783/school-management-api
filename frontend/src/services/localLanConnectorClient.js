/**
 * @fileoverview Trình điều phối giao tiếp giữa Trình duyệt (trên Cloud Domain bất kỳ) và
 * `Bộ kết nối máy chấm công nội bộ (http://127.0.0.1:18686)` chạy ngay trên máy tính tại Phân hiệu.
 *
 * Đặc điểm kiến trúc:
 * - Tự động truyền `window.location.origin` lên Server để nhận khóa chữ ký `Ed25519` (`X-Connector-Grant`).
 *   Khi đổi tên miền trong tương lai, không bao giờ phải sửa code hay cài lại Connector dưới trường.
 * - Mọi thao tác Quét LAN, Kéo khuôn mặt & lượt quẹt về Web, Đẩy khuôn mặt từ Web xuống máy, Giải phóng bộ nhớ,
 *   Mở cửa từ xa và Cập nhật địa chỉ Webhook mới đều đi qua `127.0.0.1:18686` với khóa cứng `deviceSerial` gắn chặt `campus_id`.
 */

import {
  issueConnectorGrant,
  enrichConnectorScan,
  prepareConnectorDeviceAction,
  ingestConnectorDevicePull,
  completeConnectorDevicePush,
  configureTimekeepingDeviceWebhook
} from '../api/timekeeping';
import { beginTrackedActionNetworkCall } from '../utils/actionProgressGuard';
import {
  parseSubnetScanTargets,
  buildCrossSubnetFallbackPrefixes,
  mergeMultiSubnetScanPayloads
} from '../utils/crossSubnetScanHelper';

export const LOCAL_CONNECTOR_BASE_URL = 'http://127.0.0.1:18686';
const LOCAL_CONNECTOR_CANDIDATE_URLS = [
  'http://127.0.0.1:18686',
  'http://localhost:18686'
];
let activeConnectorBaseUrl = LOCAL_CONNECTOR_BASE_URL;
export const RECOMMENDED_CONNECTOR_VERSION = '2.3.0';

// Giới hạn mỗi gói tin tải lên máy chủ Web dưới 700 KB để vượt qua 100% giới hạn 1 MB mặc định của Nginx / Reverse Proxy
const MAX_UPLOAD_CHUNK_USERS = 12;
const MAX_UPLOAD_CHUNK_BYTES = 680 * 1024;
const MAX_UPLOAD_CHUNK_EVENTS = 60;

function isSemverOlderThan(currentVer, targetVer) {
  const cur = String(currentVer || '0.0.0').split('.').map((n) => Number(n) || 0);
  const tgt = String(targetVer || '0.0.0').split('.').map((n) => Number(n) || 0);
  for (let i = 0; i < 3; i += 1) {
    if ((cur[i] || 0) < (tgt[i] || 0)) return true;
    if ((cur[i] || 0) > (tgt[i] || 0)) return false;
  }
  return false;
}

/**
 * Chia danh sách hồ sơ kéo từ máy (kèm ảnh Base64) thành các lô nhỏ < 680 KB
 * để không bao giờ chạm ngưỡng 413 Payload Too Large hoặc 504 Timeout trên tên miền Internet.
 */
function splitUsersIntoSafeUploadChunks(users = []) {
  const safeList = Array.isArray(users) ? users : [];
  if (safeList.length === 0) return [[]];

  const chunks = [];
  let current = [];
  let currentBytes = 0;

  for (const user of safeList) {
    const itemBytes = JSON.stringify(user || {}).length + 64;
    if (
      current.length > 0 &&
      (current.length >= MAX_UPLOAD_CHUNK_USERS || currentBytes + itemBytes > MAX_UPLOAD_CHUNK_BYTES)
    ) {
      chunks.push(current);
      current = [];
      currentBytes = 0;
    }
    current.push(user);
    currentBytes += itemBytes;
  }

  if (current.length > 0) {
    chunks.push(current);
  }
  return chunks;
}

function splitEventsIntoChunks(events = []) {
  const safeEvents = Array.isArray(events) ? events : [];
  if (safeEvents.length === 0) return [];
  const batches = [];
  for (let i = 0; i < safeEvents.length; i += MAX_UPLOAD_CHUNK_EVENTS) {
    batches.push(safeEvents.slice(i, i + MAX_UPLOAD_CHUNK_EVENTS));
  }
  return batches;
}

let cachedGrant = null;

async function fetchWithTimeout(url, options = {}, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  const finishProgress = beginTrackedActionNetworkCall({
    url,
    method: options.method || 'GET'
  });
  try {
    const fetchOpts = {
      ...options,
      mode: options.mode || 'cors',
      signal: controller.signal
    };
    let res;
    try {
      // Khai báo chuẩn Chrome Local Network Access cho cổng loopback 127.0.0.1
      res = await window.fetch(url, { ...fetchOpts, targetAddressSpace: 'loopback' });
    } catch (innerErr) {
      if (innerErr?.name === 'TypeError' && String(innerErr?.message || '').toLowerCase().includes('targetaddressspace')) {
        res = await window.fetch(url, fetchOpts);
      } else {
        throw innerErr;
      }
    }
    return res;
  } catch (err) {
    const isTimeoutAbort =
      err?.name === 'AbortError' || String(err?.message || '').toLowerCase().includes('aborted');
    const wrapped = new Error(
      isTimeoutAbort
        ? 'Máy chấm công đang bận hoặc phản hồi chậm quá thời gian chờ. Bạn hãy kiểm tra dây mạng của máy chấm công rồi bấm thử lại nhé.'
        : err?.message || 'Connector unreachable'
    );
    wrapped.code = isTimeoutAbort ? 'DEVICE_TIMEOUT' : 'CONNECTOR_NOT_RUNNING';
    wrapped.isLocalConnectorError = true;
    throw wrapped;
  } finally {
    finishProgress();
    window.clearTimeout(timer);
  }
}

/**
 * Kiểm tra xem máy tính hiện tại của Admin Phân hiệu / Kỹ thuật viên đã bật `127.0.0.1:18686` chưa.
 * - Tăng thời gian chờ lên 4.5 giây để đủ thời gian xử lý hộp thoại xin quyền Local Network Access của Chrome.
 * - Tự động thử cả `127.0.0.1:18686` và `localhost:18686` phòng trường hợp extension/proxy chặn 1 trong 2 địa chỉ.
 */
export async function probeLocalConnectorHealth() {
  const orderedBases = [
    activeConnectorBaseUrl,
    ...LOCAL_CONNECTOR_CANDIDATE_URLS.filter((u) => u !== activeConnectorBaseUrl)
  ];

  for (const baseUrl of orderedBases) {
    try {
      const res = await fetchWithTimeout(`${baseUrl}/health`, { method: 'GET' }, 4500);
      if (!res.ok) continue;
      const json = await res.json();
      if (!json?.success) continue;
      activeConnectorBaseUrl = baseUrl;
      const version = json?.version || '2.0.0';
      return {
        online: true,
        version,
        needsUpdate: isSemverOlderThan(version, RECOMMENDED_CONNECTOR_VERSION),
        lanIps: Array.isArray(json?.lanIps) ? json.lanIps : [],
        message: json?.message || 'Bộ kết nối nội bộ đang sẵn sàng.'
      };
    } catch {
      // Thử địa chỉ dự phòng tiếp theo
    }
  }
  return { online: false, version: '', needsUpdate: false, lanIps: [] };
}

/**
 * Lấy `grantToken` đã ký Ed25519 từ Server theo đúng `window.location.origin` động hiện tại.
 */
export async function ensureValidConnectorGrant(forceRefresh = false) {
  const currentOrigin = window.location.origin;
  if (
    !forceRefresh &&
    cachedGrant &&
    cachedGrant.origin === currentOrigin &&
    cachedGrant.expiresAtMs - Date.now() > 60 * 1000
  ) {
    return cachedGrant;
  }

  const res = await issueConnectorGrant(currentOrigin);
  const data = res.data?.data || {};
  cachedGrant = {
    grantToken: data.grantToken,
    origin: currentOrigin,
    webhookUrl: data.webhookUrl || '',
    expiresAtMs: data.expiresAt ? new Date(data.expiresAt).getTime() : Date.now() + 10 * 60 * 1000
  };
  return cachedGrant;
}

async function callLocalConnectorPost(endpointPath, bodyPayload = {}, timeoutMs = 45000) {
  let grant = await ensureValidConnectorGrant(false);
  let res = await fetchWithTimeout(
    `${activeConnectorBaseUrl}${endpointPath}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Connector-Grant': grant.grantToken
      },
      body: JSON.stringify(bodyPayload)
    },
    timeoutMs
  );

  // Nếu vừa thêm máy mới hoặc khóa phiên vừa hết hạn -> xin lại khóa mới 1 lần tự động
  if (res.status === 401) {
    grant = await ensureValidConnectorGrant(true);
    res = await fetchWithTimeout(
      `${activeConnectorBaseUrl}${endpointPath}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Connector-Grant': grant.grantToken
        },
        body: JSON.stringify(bodyPayload)
      },
      timeoutMs
    );
  }

  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.success === false) {
    const err = new Error(
      json.message || 'Chưa thực hiện được thao tác với máy chấm công qua Bộ kết nối nội bộ.'
    );
    err.code = json.code || 'CONNECTOR_ERROR';
    err.statusCode = res.status;
    throw err;
  }
  return json.data;
}

/**
 * Quét tìm máy chấm công Hikvision ngay trên mạng LAN của máy tính tại Phân hiệu qua `127.0.0.1:18686`.
 * - Quét hoàn toàn KHÔNG cần nhập mật khẩu trước.
 * - Tương thích ngược thông minh: Nếu máy tính đang chạy bản Connector cũ `2.0.0` (chưa cập nhật lên `2.1.0`),
 *   tự động chia dải mạng thành từng cụm nhỏ 10 địa chỉ để không làm nghẽn kết nối TCP trên Windows!
 */
export async function discoverLanViaLocalConnector({
  subnetPrefix = '',
  knownDeviceHosts = [],
  autoExpandCrossSubnets = true,
  probeUsername = 'admin',
  probePassword = '',
  onProgress = null
} = {}) {
  if (typeof onProgress === 'function') {
    onProgress(8, 'Đang kiểm tra kết nối cầu nối mạng nội bộ trên máy tính...');
  }
  const health = await probeLocalConnectorHealth();
  const cleanInput = String(subnetPrefix || '').trim();
  const isLegacyV20 = health.online && String(health.version || '2.0.0') === '2.0.0';

  let mergedSubnets = [];
  let mergedDevices = [];

  const parsedTargets = parseSubnetScanTargets(cleanInput);
  const isMultiTargetScan = parsedTargets.isMultiAll || parsedTargets.targets.length > 1;
  const effectiveSingleInput =
    !isMultiTargetScan && parsedTargets.targets.length === 1 ? parsedTargets.targets[0] : '';

  const isSingleIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(effectiveSingleInput);
  const isExplicitRange = /-/.test(effectiveSingleInput);

  if (isMultiTargetScan) {
    // Quét danh sách nhiều dải mạng khác nhau (VD: "192.168.1, 192.168.0" hoặc chế độ Quét đa dải mạng)
    const payloads = [];
    const targets = parsedTargets.targets;
    for (let idx = 0; idx < targets.length; idx += 1) {
      const targetPref = targets[idx];
      if (typeof onProgress === 'function') {
        const pct = Math.min(91, Math.round(14 + ((idx + 0.5) / targets.length) * 76));
        const foundSoFar = payloads.reduce((acc, p) => acc + (p?.discoveredDevices?.length || 0), 0);
        onProgress(
          pct,
          `Đang dò xuyên dải mạng ${idx + 1}/${targets.length} (${targetPref}.x)${foundSoFar > 0 ? ` · Đã thấy ${foundSoFar} máy` : ''}...`
        );
      }
      const subRes = await callLocalConnectorPost(
        '/lan/discover',
        { subnetPrefix: targetPref, probeUsername, probePassword },
        35000
      ).catch(() => null);
      if (subRes) payloads.push(subRes);
    }
    const combined = mergeMultiSubnetScanPayloads(payloads);
    mergedSubnets = combined.scannedSubnets;
    mergedDevices = combined.discoveredDevices;
  } else if (isLegacyV20 && !isSingleIp && !isExplicitRange) {
    // Chia nhỏ thành từng chặng 10 IP cho bản Connector 2.0.0 đang chạy nền để bắt 100% thiết bị Hikvision trên Windows
    const basePrefixes = [];
    const cleanedPrefix = effectiveSingleInput.replace(/\.\d+\/\d+$/, '').replace(/\.\*$/, '').replace(/\.$/, '');
    if (/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(cleanedPrefix)) {
      basePrefixes.push(cleanedPrefix);
    } else {
      for (const ip of health.lanIps || []) {
        if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip)) {
          const p = ip.split('.');
          const pref = `${p[0]}.${p[1]}.${p[2]}`;
          if (!basePrefixes.includes(pref)) basePrefixes.push(pref);
        }
      }
      if (basePrefixes.length === 0) basePrefixes.push('192.168.1');
    }

    const seenHosts = new Set();
    for (const pref of basePrefixes) {
      mergedSubnets.push(`${pref}.1 - ${pref}.254`);
      const windows = [];
      for (let start = 1; start <= 254; start += 10) {
        const end = Math.min(254, start + 9);
        windows.push(`${pref}.${start}-${end}`);
      }
      for (let w = 0; w < windows.length; w += 2) {
        const pair = windows.slice(w, w + 2);
        if (typeof onProgress === 'function') {
          const pct = Math.min(92, Math.round(12 + ((w + 2) / windows.length) * 78));
          onProgress(
            pct,
            `Đang rà quét dải mạng ${pair[0]}${mergedDevices.length > 0 ? ` · Đã phát hiện ${mergedDevices.length} máy` : ''}...`
          );
        }
        const results = await Promise.all(
          pair.map((rangeStr) =>
            callLocalConnectorPost(
              '/lan/discover',
              { subnetPrefix: rangeStr, probeUsername, probePassword },
              12000
            ).catch(() => null)
          )
        );
        for (const r of results) {
          for (const d of r?.discoveredDevices || []) {
            const key = `${d.host}:${d.port}`;
            if (!seenHosts.has(key)) {
              seenHosts.add(key);
              mergedDevices.push(d);
            }
          }
        }
      }
    }
  } else {
    if (typeof onProgress === 'function') {
      const targetHint =
        effectiveSingleInput ||
        (health.lanIps?.[0] ? `${health.lanIps[0].split('.').slice(0, 3).join('.')}.1 - 254` : 'mạng nội bộ');
      onProgress(24, `Đang dò tìm máy chấm công trực tuyến trên dải ${targetHint}...`);
    }
    const localData = await callLocalConnectorPost(
      '/lan/discover',
      { subnetPrefix: effectiveSingleInput, probeUsername, probePassword },
      45000
    );
    mergedSubnets = localData?.scannedSubnets || [];
    mergedDevices = localData?.discoveredDevices || [];

    // Bước tự động mở rộng xuyên dải mạng (Cross-Subnet Auto-Fallback):
    // Khi quét mặc định (không khóa cứng 1 dải) mà dải hiện tại của Wi-Fi/PC trả về 0 máy,
    // tự động dò tiếp sang các dải Modem gốc / VLAN phổ biến (192.168.1.x, 192.168.0.x, 192.168.10.x...)
    if (!effectiveSingleInput && autoExpandCrossSubnets && mergedDevices.length === 0) {
      const fallbackPrefixes = buildCrossSubnetFallbackPrefixes({
        localLanIps: health.lanIps || [],
        alreadyScannedSubnets: mergedSubnets,
        knownDeviceHosts,
        maxFallbackSubnets: 3
      });

      const extraPayloads = [{ scannedSubnets: mergedSubnets, discoveredDevices: mergedDevices }];
      for (let i = 0; i < fallbackPrefixes.length; i += 1) {
        const nextPref = fallbackPrefixes[i];
        if (typeof onProgress === 'function') {
          const pct = Math.min(91, Math.round(52 + ((i + 1) / (fallbackPrefixes.length + 0.4)) * 38));
          onProgress(
            pct,
            `Chưa thấy trên dải hiện tại — đang tự động mở rộng dò sang lớp mạng khác (${nextPref}.1 - 254)...`
          );
        }
        const crossRes = await callLocalConnectorPost(
          '/lan/discover',
          { subnetPrefix: nextPref, probeUsername, probePassword },
          30000
        ).catch(() => null);

        if (crossRes) {
          extraPayloads.push(crossRes);
          // Nếu đã tìm thấy máy chấm công ở lớp mạng Modem gốc thì dừng quét mở rộng ngay để trả kết quả tức thì
          if ((crossRes.discoveredDevices?.length || 0) > 0) {
            break;
          }
        }
      }
      const combined = mergeMultiSubnetScanPayloads(extraPayloads);
      mergedSubnets = combined.scannedSubnets;
      mergedDevices = combined.discoveredDevices;
    }
  }

  if (typeof onProgress === 'function') {
    onProgress(95, 'Đang đối chiếu trạng thái khóa bảo mật theo phân hiệu...');
  }
  const enrichRes = await enrichConnectorScan({
    scannedSubnets: mergedSubnets,
    discoveredDevices: mergedDevices
  });
  if (typeof onProgress === 'function') {
    onProgress(100, 'Hoàn tất quét mạng nội bộ!');
  }
  return {
    data: enrichRes.data?.data || { scannedSubnets: mergedSubnets, discoveredDevices: mergedDevices },
    message: enrichRes.data?.message || 'Đã quét xong mạng nội bộ tại trường!'
  };
}

/**
 * Xác thực mật khẩu quản trị và đọc trực tiếp Model, Serial phần cứng, Dung lượng bộ nhớ từ máy vừa tìm thấy trong LAN
 * (gọi ở Bước 2 sau khi người dùng chọn máy và nhập mật khẩu).
 */
export async function verifyDiscoveredDeviceCredentialsViaConnector({
  host,
  port = 80,
  transportScheme = 'http',
  username = 'admin',
  password = ''
}) {
  return callLocalConnectorPost(
    '/device/inspect',
    {
      device: {
        host,
        port,
        transportScheme,
        username: String(username || 'admin').trim() || 'admin',
        password: String(password || '')
      }
    },
    12000
  );
}

/**
 * Kiểm tra trạng thái và dung lượng bộ nhớ máy chấm công qua `127.0.0.1:18686` (có kiểm tra khóa `deviceSerial`).
 */
export async function checkCapacityViaLocalConnector(deviceId) {
  const prepRes = await prepareConnectorDeviceAction(deviceId, {
    action: 'INSPECT',
    clientOrigin: window.location.origin
  });
  const task = prepRes.data?.data;
  const info = await callLocalConnectorPost('/device/inspect', task, 15000);
  // Đồng bộ thông tin thiết bị (model, serialNumber, dung lượng) lên Server mà KHÔNG xóa bản chụp hồ sơ trên máy
  const syncRes = await ingestConnectorDevicePull(deviceId, {
    deviceInfo: info,
    users: [],
    events: [],
    overwriteExistingFaces: false,
    inspectOnly: true
  }).catch(() => null);

  return {
    deviceInfo: info,
    message:
      syncRes?.data?.message ||
      `Máy "${task.device?.name}" đang kết nối tốt trong mạng trường: bộ nhớ hiện lưu ${info.currentStoredUsers}/${info.maxUserCapacity || 500} hồ sơ.`
  };
}

/**
 * Kéo danh sách người dùng + ảnh khuôn mặt (<200KB) + lượt điểm danh từ máy Hikvision trong LAN về Web.
 * Tự động chia nhỏ gói dữ liệu (< 680 KB / lượt) khi tải lên máy chủ Cloud để hoạt động mượt mà với 100–500 hồ sơ qua Nginx/HTTPS.
 */
export async function pullDeviceUsersViaLocalConnector(
  deviceId,
  overwriteExistingFaces = true,
  syncNamesFromDevice = true
) {
  const prepRes = await prepareConnectorDeviceAction(deviceId, {
    action: 'PULL',
    clientOrigin: window.location.origin
  });
  const task = prepRes.data?.data;
  const pulled = await callLocalConnectorPost('/device/pull', task, 120000);

  const allUsers = Array.isArray(pulled?.users) ? pulled.users : [];
  const allEvents = Array.isArray(pulled?.events) ? pulled.events : [];
  const allActiveExternalIds = allUsers
    .map((u) => String(u?.employeeNo || u?.externalPersonId || '').trim())
    .filter(Boolean);
  const totalFacesOnDevice = allUsers.filter(
    (u) => Number(u?.numOfFace) > 0 || Boolean(u?.faceDataUrl)
  ).length;

  const userChunks = splitUsersIntoSafeUploadChunks(allUsers);
  const eventChunks = splitEventsIntoChunks(allEvents);
  const totalPackets = Math.max(userChunks.length, eventChunks.length, 1);

  let aggMatched = 0;
  let aggPulledFaces = 0;
  let aggUpdatedNames = 0;
  let aggEventsIngested = 0;
  let aggEventsDuplicate = 0;
  let aggEventsUnmapped = 0;
  const aggSyncedPeople = [];
  const aggUnmatched = [];
  let lastEnvelope = null;

  for (let idx = 0; idx < totalPackets; idx += 1) {
    const isFinalChunk = idx === totalPackets - 1;
    const chunkUsers = idx < userChunks.length ? userChunks[idx] : [];
    const chunkEvents = idx < eventChunks.length ? eventChunks[idx] : [];

    const ingestRes = await ingestConnectorDevicePull(deviceId, {
      deviceInfo: idx === 0 || isFinalChunk ? pulled.deviceInfo : {},
      users: chunkUsers,
      events: chunkEvents,
      overwriteExistingFaces,
      syncNamesFromDevice,
      chunkMode: totalPackets > 1,
      isFinalChunk,
      pruneMissing: isFinalChunk,
      allActiveExternalIds: isFinalChunk ? allActiveExternalIds : undefined,
      totalUsersOnDevice: allUsers.length,
      totalFacesOnDevice
    });

    lastEnvelope = ingestRes.data;
    const d = ingestRes.data?.data || {};
    aggMatched += Number(d.matchedCount || 0);
    aggPulledFaces += Number(d.pulledFaceCount || 0);
    aggUpdatedNames += Number(d.updatedNamesCount || 0);
    aggEventsIngested += Number(d.eventsIngested || 0);
    aggEventsDuplicate += Number(d.eventsDuplicate || 0);
    aggEventsUnmapped += Number(d.eventsUnmapped || 0);
    if (Array.isArray(d.syncedPeople)) {
      for (const sp of d.syncedPeople) {
        if (aggSyncedPeople.length < 40) aggSyncedPeople.push(sp);
      }
    }
    if (Array.isArray(d.unmatchedOnDevice)) {
      for (const um of d.unmatchedOnDevice) {
        if (aggUnmatched.length < 100) aggUnmatched.push(um);
      }
    }
  }

  const deviceName = lastEnvelope?.data?.deviceName || task?.device?.name || 'Máy chấm công';
  let finalMessage = lastEnvelope?.message || '';
  if (totalPackets > 1) {
    if (allUsers.length === 0) {
      finalMessage = `Đã kết nối máy "${deviceName}": bộ nhớ máy hiện đang trống (0 hồ sơ).`;
    } else if (aggUnmatched.length > 0 && aggMatched === 0) {
      finalMessage = `Đã đọc thành công ${allUsers.length} hồ sơ (${totalFacesOnDevice} ảnh khuôn mặt) đang lưu trong máy "${deviceName}"! Bạn có thể xem danh sách ngay bên dưới và bấm "Lấy Ảnh & Tên về Web".`;
    } else if (aggUnmatched.length > 0) {
      finalMessage = `Đã đọc ${allUsers.length} hồ sơ từ máy "${deviceName}": cập nhật ${aggMatched} hồ sơ đã khớp (${aggPulledFaces} ảnh mặt) và phát hiện ${aggUnmatched.length} hồ sơ mới trên máy chờ lấy về Web.`;
    } else {
      finalMessage = `Đã kéo thành công từ máy "${deviceName}": cập nhật ${aggMatched} hồ sơ, lưu ${aggPulledFaces} ảnh khuôn mặt${aggUpdatedNames > 0 ? `, đồng bộ ${aggUpdatedNames} tên` : ''}${aggEventsIngested > 0 ? ` và ${aggEventsIngested} lượt điểm danh mới` : ''}!`;
    }
  }

  return {
    ...(lastEnvelope || { success: true }),
    message: finalMessage,
    data: {
      ...(lastEnvelope?.data || {}),
      totalOnDevice: allUsers.length,
      totalFacesOnDevice,
      matchedCount: aggMatched,
      pulledFaceCount: aggPulledFaces,
      updatedNamesCount: aggUpdatedNames,
      eventsIngested: aggEventsIngested,
      eventsDuplicate: aggEventsDuplicate,
      eventsUnmapped: aggEventsUnmapped,
      syncedPeople: aggSyncedPeople,
      unmatchedOnDevice: aggUnmatched,
      message: finalMessage
    }
  };
}

/**
 * Đọc riêng lịch sử lượt quẹt chấm công / điểm danh (`AcsEvent`) từ máy Hikvision qua `127.0.0.1:18686`.
 * Tương thích ngược hoàn toàn: ưu tiên `/device/pull-events` trên bản Connector v2.3+, tự động chuyển sang `/device/pull` nếu máy đang chạy bản v2.0–v2.2.
 */
export async function pullDeviceEventsOnlyViaLocalConnector(deviceId) {
  const prepRes = await prepareConnectorDeviceAction(deviceId, {
    action: 'PULL_EVENTS',
    clientOrigin: window.location.origin
  });
  const task = prepRes.data?.data;

  let pulled;
  try {
    pulled = await callLocalConnectorPost('/device/pull-events', task, 45000);
  } catch (err) {
    if (err?.statusCode === 404 || String(err?.code || '') === 'NOT_FOUND' || String(err?.code || '') === 'CONNECTOR_ERROR') {
      pulled = await callLocalConnectorPost('/device/pull', task, 90000);
    } else {
      throw err;
    }
  }

  const allEvents = Array.isArray(pulled?.events) ? pulled.events : [];
  const eventChunks = splitEventsIntoChunks(allEvents);
  const batches = eventChunks.length > 0 ? eventChunks : [[]];

  let ingested = 0;
  let duplicate = 0;
  let unmapped = 0;
  let lastEnvelope = null;

  for (let i = 0; i < batches.length; i += 1) {
    const ingestRes = await ingestConnectorDevicePull(deviceId, {
      deviceInfo: i === 0 ? pulled?.deviceInfo || {} : {},
      users: [],
      events: batches[i],
      overwriteExistingFaces: false,
      syncNamesFromDevice: false,
      eventsOnly: true,
      pruneMissing: false
    });
    lastEnvelope = ingestRes.data;
    const d = ingestRes.data?.data || {};
    ingested += Number(d.eventsIngested || 0);
    duplicate += Number(d.eventsDuplicate || 0);
    unmapped += Number(d.eventsUnmapped || 0);
  }

  return {
    success: true,
    summary: {
      totalFetched: allEvents.length,
      ingested,
      duplicate,
      unmapped
    },
    message:
      lastEnvelope?.message ||
      `Đã đọc ${allEvents.length} lượt quét từ "${task?.device?.name || 'máy chấm công'}": ghi nhận ${ingested} lượt điểm danh mới, ${duplicate} lượt đã có sẵn, ${unmapped} lượt chưa gắn mã.`
  };
}

/**
 * Đẩy danh sách Nhân sự / Học sinh + Ảnh khuôn mặt (<200KB) từ Web xuống đúng máy Hikvision đã khóa `deviceSerial` trong LAN.
 */
export async function pushRosterViaLocalConnector(
  deviceId,
  { fastDelta = true, forceFullSync = false, subjectType = null, subjectId = null } = {}
) {
  const prepRes = await prepareConnectorDeviceAction(deviceId, {
    action: subjectType && subjectId ? 'PUSH_SINGLE' : 'PUSH',
    fastDelta,
    forceFullSync,
    subjectType,
    subjectId,
    clientOrigin: window.location.origin
  });
  const task = prepRes.data?.data;
  const pushed = await callLocalConnectorPost(
    '/device/push',
    {
      device: task.device,
      expectedSerial: task.expectedSerial,
      encryptedDeviceAuth: task.encryptedDeviceAuth,
      targets: task.targets || [],
      fastDelta: task.fastDelta
    },
    120000
  );
  const completeRes = await completeConnectorDevicePush(deviceId, pushed);
  return completeRes.data;
}

/**
 * 1 chạm cập nhật địa chỉ HTTP Listening Webhook theo Tên miền hiện tại (`window.location.origin`) xuống máy Hikvision!
 */
export async function updateWebhookDomainViaLocalConnector(deviceId) {
  const prepRes = await prepareConnectorDeviceAction(deviceId, {
    action: 'WEBHOOK',
    clientOrigin: window.location.origin
  });
  const task = prepRes.data?.data;
  const connectorVerifiedResult = await callLocalConnectorPost(
    '/device/configure-webhook',
    {
      device: task.device,
      expectedSerial: task.expectedSerial,
      encryptedDeviceAuth: task.encryptedDeviceAuth,
      webhookUrl: task.webhookUrl
    },
    20000
  );
  const saveRes = await configureTimekeepingDeviceWebhook(deviceId, {
    clientOrigin: window.location.origin,
    connectorVerifiedResult
  });
  return saveRes.data;
}

/**
 * Giải phóng bộ nhớ người đã nghỉ việc / thôi học qua `127.0.0.1:18686`.
 */
export async function pruneInactiveViaLocalConnector(deviceId) {
  const prepRes = await prepareConnectorDeviceAction(deviceId, {
    action: 'PRUNE',
    clientOrigin: window.location.origin
  });
  const task = prepRes.data?.data;
  const pruned = await callLocalConnectorPost(
    '/device/prune-users',
    {
      device: task.device,
      expectedSerial: task.expectedSerial,
      encryptedDeviceAuth: task.encryptedDeviceAuth,
      personCodes: task.personCodes || []
    },
    35000
  );
  return {
    removedCount: pruned.removedCount || 0,
    message:
      pruned.removedCount > 0
        ? `Đã dọn dẹp ${pruned.removedCount} hồ sơ nghỉ việc/thôi học khỏi bộ nhớ máy "${task.device?.name}"!`
        : `Bộ nhớ máy "${task.device?.name}" đã gọn sạch, không có hồ sơ nghỉ nào cần xóa.`
  };
}

/**
 * Xóa toàn bộ hồ sơ người dùng & khuôn mặt đang lưu trong bộ nhớ phần cứng máy chấm công qua `127.0.0.1:18686`.
 * - Không bao giờ xóa dữ liệu trên Web (học sinh, nhân sự, lịch sử điểm danh trên Web giữ nguyên 100%).
 * - Tự động cập nhật lại bảng chụp `DeviceStoredPerson` về 0 hồ sơ ngay sau khi xóa xong.
 */
export async function wipeAllUsersViaLocalConnector(deviceId, onProgress = null) {
  if (typeof onProgress === 'function') {
    onProgress(15, 'Đang lấy danh sách hồ sơ đang lưu trong máy chấm công...');
  }
  const prepRes = await prepareConnectorDeviceAction(deviceId, {
    action: 'WIPE_ALL',
    clientOrigin: window.location.origin
  });
  const task = prepRes.data?.data;
  let personCodes = Array.isArray(task?.personCodes) ? task.personCodes.filter(Boolean) : [];

  // Nếu Web chưa có bản chụp hồ sơ trong máy -> đọc nhanh trực tiếp từ phần cứng trước khi xóa
  if (personCodes.length === 0) {
    if (typeof onProgress === 'function') {
      onProgress(30, 'Đang đọc trực tiếp danh sách mã đang lưu trên máy chấm công...');
    }
    const livePulled = await callLocalConnectorPost(
      '/device/pull',
      {
        device: task.device,
        expectedSerial: task.expectedSerial,
        encryptedDeviceAuth: task.encryptedDeviceAuth
      },
      60000
    );
    personCodes = Array.from(
      new Set((livePulled?.users || []).map((u) => String(u?.externalPersonId || '').trim()).filter(Boolean))
    );
  }

  if (personCodes.length === 0) {
    await ingestConnectorDevicePull(deviceId, {
      deviceInfo: { currentStoredUsers: 0, currentStoredFaces: 0 },
      users: [],
      events: [],
      eventsOnly: false,
      pruneMissing: true
    });
    return {
      removedCount: 0,
      message: `Bộ nhớ máy "${task.device?.name}" hiện đã trống (0 hồ sơ).`
    };
  }

  if (typeof onProgress === 'function') {
    onProgress(55, `Đang xóa ${personCodes.length} hồ sơ khỏi bộ nhớ máy chấm công...`);
  }
  const pruned = await callLocalConnectorPost(
    '/device/prune-users',
    {
      device: task.device,
      expectedSerial: task.expectedSerial,
      encryptedDeviceAuth: task.encryptedDeviceAuth,
      personCodes
    },
    120000
  );

  if (typeof onProgress === 'function') {
    onProgress(88, 'Đang làm mới trạng thái bộ nhớ máy trên Web...');
  }
  await ingestConnectorDevicePull(deviceId, {
    deviceInfo: {
      currentStoredUsers: pruned?.currentStoredUsers ?? 0,
      currentStoredFaces: 0
    },
    users: [],
    events: [],
    eventsOnly: false,
    pruneMissing: true
  });

  if (typeof onProgress === 'function') {
    onProgress(100, 'Đã xóa sạch bộ nhớ máy chấm công.');
  }

  return {
    removedCount: pruned?.removedCount ?? personCodes.length,
    message: `Đã xóa sạch ${pruned?.removedCount ?? personCodes.length} hồ sơ khỏi bộ nhớ máy "${task.device?.name}"! Bạn có thể bấm "Đồng bộ từ Web xuống máy" để nạp danh sách mới của trường.`
  };
}

/**
 * Mở khóa cửa từ xa qua `127.0.0.1:18686`.
 */
export async function unlockDoorViaLocalConnector(deviceId, doorNo = 1) {
  const prepRes = await prepareConnectorDeviceAction(deviceId, {
    action: 'UNLOCK_DOOR',
    clientOrigin: window.location.origin
  });
  const task = prepRes.data?.data;
  await callLocalConnectorPost(
    '/device/unlock-door',
    {
      device: task.device,
      expectedSerial: task.expectedSerial,
      encryptedDeviceAuth: task.encryptedDeviceAuth,
      doorNo
    },
    12000
  );
  return {
    message: `Đã mở chốt cửa số ${doorNo} tại "${task.device?.name}" thành công!`
  };
}